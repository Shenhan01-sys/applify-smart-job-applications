/**
 * supabase/functions/_shared/quota-reservation.ts : MEMESAN ("reservasi") satu slot kuota sebelum memanggil model
 * AI yang mahal, agar dua permintaan yang berjalan bersamaan tidak sama-sama lolos pada sisa kuota 1.
 *
 * PERAN FILE
 * Kuota draf dibaca dari database (lihat quota.ts), lalu BARU dipotong setelah draf selesai. Di antara dua langkah
 * itu ada jeda beberapa detik (model AI lambat). Bila pengguna menekan "Lamar dengan AI" untuk dua lowongan hampir
 * bersamaan pada sisa kuota 1, keduanya membaca "sisa 1" dan keduanya memanggil model. Reservasi menutup celah itu:
 * permintaan pertama mencatat "ada draf yang sedang dikerjakan", dan permintaan kedua menghitung sisa kuota
 * dikurangi draf yang sedang jalan.
 *
 * Ada dua jalur:
 *   - Jalur 1 (atomik): memanggil fungsi Postgres (RPC) `reserve_monthly_quota_slot` yang memakai advisory lock.
 *     Hanya jalan bila migrasi DRAFT untuk fungsi itu sudah diterapkan di database.
 *   - Jalur 2 (cadangan): memakai baris `ai_draft_inflight` di tabel `application_logs` sebagai penanda.
 *     Berlaku bila RPC tidak ada atau galat. Jalur ini dua langkah (hitung lalu sisipkan), jadi tidak sepenuhnya
 *     atomik; dua permintaan yang tepat serempak masih berpeluang lolos bersama.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini tidak mengimpor apa pun; `admin` (klien Supabase dengan service role) diberikan
 * dari luar. `crypto.randomUUID()` adalah Web Crypto API standar yang ada di Deno dan Node.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/generate-application/index.ts, yaitu `isValidUuid(jobId)` saat memvalidasi
 * masukan dan `acquireMonthlyInflightSlot(admin, {...})` sebelum memanggil model; objek hasilnya punya `release()`
 * yang dipanggil setelah selesai atau gagal. Dites oleh tests/edgeQuotaAndQuality.test.ts.
 * Analogi Laravel: seperti `Cache::lock('quota:'.$user->id)->get()` (kunci sementara), tetapi disimpan sebagai
 * baris tabel dengan masa berlaku (TTL) 120 detik.
 *
 * DAFTAR ISI
 *   - INFLIGHT_ACTION, INFLIGHT_TTL_MS : nama penanda di application_logs dan masa berlakunya (120 detik).
 *   - effectiveMonthlyRemaining : sisa kuota dikurangi draf yang sedang berjalan.
 *   - UUID_RE, isValidUuid      : validasi bentuk UUID (type guard).
 *   - MonthlySlotHandle         : bentuk objek hasil pemesanan slot.
 *   - acquireMonthlyInflightSlot: fungsi utama (dua jalur di atas).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa perlu reservasi, bukan cukup memotong kuota di awal?
 *   J: Memotong di awal berarti pengguna kehilangan kuota bila model gagal. Reservasi hanya menahan slot
 *      sementara dan dilepas (release) bila gagal; kuota dipotong terpisah setelah draf berhasil.
 *   T: Apa yang terjadi bila server mati sebelum `release()` dipanggil?
 *   J: Baris penanda hanya dihitung bila `created_at` masih dalam 120 detik (INFLIGHT_TTL_MS). Sesudah itu
 *      diabaikan, jadi slot tidak tersangkut selamanya.
 *   T: Apa yang terjadi bila tabel atau RPC galat?
 *   J: Jalur 1 menelan galat dan turun ke jalur 2. Pada jalur 2, bila penghitungan galat dianggap 0 draf
 *      berjalan, dan bila penyisipan galat pengguna tetap diizinkan (tanpa baris untuk dilepas). Artinya
 *      kegagalan infrastruktur tidak memblokir pengguna.
 */
/**
 * Reservasi slot kuota bulanan sebelum panggilan AI mahal di `generate-application` (47.5 U6-P2-09).
 *
 * Mencegah dua permintaan paralel untuk dua lowongan berbeda pada sisa kuota 1 sama-sama lolos
 * `get_quota_status` lalu memanggil model AI. Bekerja langsung memakai `application_logs` dan
 * meningkat otomatis ke RPC atomik `reserve_monthly_quota_slot` bila migrasi DRAFT sudah diterapkan.
 */

/**
 * INFLIGHT_ACTION : nilai kolom `action` pada baris penanda di application_logs.
 * INFLIGHT_TTL_MS : masa berlaku penanda, 120.000 ms = 120 detik. Baris yang lebih tua tidak dihitung sebagai
 * "sedang berjalan". Kalau diubah: TTL lebih pendek dari lama panggilan model membuat reservasi kedaluwarsa
 * sebelum selesai; TTL terlalu panjang membuat slot yang tersangkut menahan pengguna lebih lama.
 */
export const INFLIGHT_ACTION = "ai_draft_inflight";
// Umur reservasi: 120.000 ms (2 menit); reservasi yang lebih tua dianggap basi dan tidak dihitung.
export const INFLIGHT_TTL_MS = 120_000;

/**
 * effectiveMonthlyRemaining : sisa kuota "efektif" = sisa kuota dari database dikurangi jumlah draf yang sedang
 * berjalan. Kedua masukan dibersihkan: bukan angka berhingga dianggap 0, pecahan dibulatkan ke bawah, negatif
 * menjadi 0. Hasil minimal 0.
 * Contoh: sisa 1, sedang berjalan 1 -> 0 (permintaan baru ditolak). Sisa 5, berjalan 2 -> 3.
 * Kalau diubah: menghapus pengurangan `inflight` mengembalikan celah dua-permintaan-bersamaan.
 */
export function effectiveMonthlyRemaining(quotaRemaining: number, activeInflightCount: number): number {
  // Sisa kuota dari database dibersihkan: bukan angka berhingga dianggap 0, pecahan dibulatkan ke bawah, negatif jadi 0.
  const rem = Number.isFinite(quotaRemaining) ? Math.max(0, Math.floor(quotaRemaining)) : 0;
  // Jumlah draf yang sedang berjalan dibersihkan dengan cara yang sama.
  const inflight = Number.isFinite(activeInflightCount) ? Math.max(0, Math.floor(activeInflightCount)) : 0;
  /**
   * Sisa efektif = sisa kuota dikurangi draf yang sedang berjalan (belum tercatat di hitungan database), minimal 0.
   * Contoh: sisa 3 dan 2 draf sedang berjalan menghasilkan 1; sisa 1 dan 2 draf berjalan menghasilkan 0.
   */
  return Math.max(0, rem - inflight);
}

// UUID_RE : pola UUID standar. ^...$ = cocok seluruh teks; [0-9a-f]{8} = 8 karakter heksadesimal; tanda hubung
// di antaranya; urutan 8-4-4-4-12; flag `i` = huruf besar atau kecil sama saja.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * isValidUuid : type guard (`value is string`) yang benar bila `value` adalah string berbentuk UUID. Dipakai agar
 * jobId sembarang teks tidak masuk ke kueri atau RPC. `value.trim()` membuang spasi di tepi sebelum diuji.
 */
/** Validasi UUID agar jobId non-UUID ditolak sebelum masuk kueri/RPC reservasi kuota bulanan. */
export function isValidUuid(value: unknown): value is string {
  // Cocokkan teks (spasi di ujung dibuang) dengan pola UUID.
  return typeof value === "string" && UUID_RE.test(value.trim());
}

// MonthlySlotHandle : objek yang dikembalikan pemesanan. `allowed` = boleh lanjut memanggil model;
// `effectiveRemaining` = sisa kuota efektif sesudah slot ini; `release()` = fungsi pelepas slot yang harus
// dipanggil pemanggil saat selesai atau gagal (aman dipanggil berulang kali).
export interface MonthlySlotHandle {
  // Boleh lanjut memanggil model atau tidak.
  allowed: boolean;
  // Sisa kuota efektif sesudah slot ini diambil.
  effectiveRemaining: number;
  // Pelepas slot yang aman dipanggil berulang.
  release: () => Promise<void>;
}

/**
 * acquireMonthlyInflightSlot : memesan satu slot draf bulanan untuk pengguna.
 *
 * Parameter:
 *   - admin : klien Supabase ber-service-role (melewati RLS); bertipe `any` agar mudah ditiru di tes.
 *   - args  : { userId, jobId, quotaRemaining (sisa kuota dari database), now (opsional, untuk tes) }.
 * Nilai kembali : Promise<MonthlySlotHandle>.
 *
 * Langkah kerja:
 *   1. Buat `reservationId` acak (UUID) untuk menandai reservasi ini.
 *   2. Jalur 1: bila `admin.rpc` ada, panggil `reserve_monthly_quota_slot`. Jika tidak galat dan jawabannya objek,
 *      pakai `allowed` dan `remaining` dari jawaban itu, lalu selesai.
 *   3. Jalur 2: hitung baris `ai_draft_inflight` berstatus `processing` milik pengguna yang dibuat dalam 120 detik
 *      terakhir. Padanan SQL:
 *        select count(*) from application_logs
 *        where user_id = :userId and action = 'ai_draft_inflight' and status = 'processing'
 *          and created_at >= :cutoff;
 *   4. Hitung sisa efektif. Bila 0 atau kurang, kembalikan `allowed: false` tanpa menulis apa pun.
 *   5. Bila masih ada, sisipkan baris penanda (`status = 'processing'`, detail berisi job_id dan reservation_id)
 *      dan kembalikan `allowed: true` dengan sisa efektif dikurangi 1.
 *
 * Efek samping : menulis ke tabel `application_logs` (insert), dan nanti `release()` meng-update statusnya menjadi
 * 'released'. Galat pelepasan ditelan dan diabaikan.
 * Kalau diubah: mengganti `allowed: true` pada jalur 2 saat insert gagal menjadi false akan memblokir pengguna
 * ketika tabel log bermasalah. Mengubah filter `status = processing` membuat baris yang sudah dilepas ikut terhitung.
 */
/**
 * Konsep: reservasi slot (seperti kunci atau semaphore). Hitungan kuota di database baru bertambah SETELAH draf selesai, sehingga dua klik bersamaan bisa sama-sama lolos. Slot "dalam proses" menahan satu jatah selama draf dikerjakan.
 * Dua jalur: (1) RPC `reserve_monthly_quota_slot` yang atomik (memakai advisory lock Postgres) bila migrasinya sudah dijalankan; (2) cadangan pra-migrasi: hitung dan sisipkan baris `ai_draft_inflight` di `application_logs`.
 * Contoh: kuota tersisa 1, pengguna menekan "Lamar dengan AI" di dua tab bersamaan; permintaan pertama mendapat `allowed: true`, yang kedua melihat satu draf berjalan dan mendapat `allowed: false`.
 * Bila gagal: kegagalan RPC atau penghitungan tidak memblokir pengguna (fail-open); kegagalan melepas slot diabaikan (slot kedaluwarsa sendiri setelah 2 menit).
 * Kalau diubah: tanpa reservasi ini, klik ganda bisa membuat draf melebihi kuota bulanan; bila TTL dihapus, slot yang bocor (fungsi mati sebelum `release`) menahan kuota selamanya.
 */
export async function acquireMonthlyInflightSlot(
  // Klien Supabase dengan hak service-role (melewati RLS), dipakai khusus di server.
  admin: any,
  // Argumen: id pengguna, id lowongan, sisa kuota dari database, dan jam pengganti untuk tes.
  args: { userId: string; jobId: string; quotaRemaining: number; now?: Date },
): Promise<MonthlySlotHandle> { // Tipe kembalian: janji (Promise) berisi pegangan slot (boleh atau tidak, sisa efektif, fungsi `release`).
    // `args.now ?? new Date()` : `now` hanya diisi tes agar waktu bisa dikendalikan.
  const now = args.now ?? new Date();
    // Id unik per reservasi; disimpan di kolom JSON `details` supaya `release()` hanya melepas baris milik reservasi ini.
  const reservationId = crypto.randomUUID();
    // Penanda agar `release()` tidak menjalankan pembaruan dua kali.
  let released = false;

    // `typeof admin?.rpc === "function"` : `?.` aman bila `admin` kosong. RPC = memanggil fungsi Postgres lewat PostgREST.
  // Jalur 1: RPC atomik ber-advisory lock (jika migrasi DRAFT sudah dijalankan)
  if (typeof admin?.rpc === "function") {
    // Blok `try`: panggilan RPC bisa gagal bila fungsinya belum ada di database.
    try {
      // Panggil fungsi Postgres lewat RPC; mengembalikan `{ data, error }`.
      const { data, error } = await admin.rpc("reserve_monthly_quota_slot", {
        // Parameter: id pengguna.
        p_user_id: args.userId,
        // Parameter: id lowongan.
        p_job_id: args.jobId,
        // Parameter: id reservasi unik.
        p_reservation_id: reservationId,
        // Parameter: umur reservasi dalam detik (120).
        p_ttl_seconds: Math.floor(INFLIGHT_TTL_MS / 1000),
      });
            // Jawaban RPC dipakai hanya bila tidak ada galat dan berbentuk objek. Selain itu jatuh ke jalur 2 di bawah.
      if (!error && data && typeof data === "object") {
        // Ambil `allowed` dari jawaban RPC sebagai boolean.
        const allowed = Boolean((data as any).allowed);
        // Ambil sisa kuota efektif dari jawaban RPC (0 bila tidak ada).
        const eff = Number((data as any).remaining ?? 0);
        // Kembalikan pegangan slot dari jalur RPC.
        return {
          // Boleh atau tidak.
          allowed,
          // Sisa efektif yang sudah dibersihkan (bukan angka dianggap 0).
          effectiveRemaining: Number.isFinite(eff) ? Math.max(0, eff) : 0,
                    // Pelepas slot untuk jalur 1. Padanan SQL: update application_logs set status = 'released'
                    // where user_id = :userId and action = 'ai_draft_inflight' and status = 'processing'
                    // and details @> '{"reservation_id": "<id>"}'. `.contains(kolom, obj)` = operator jsonb `@>` (memuat).
          release: async () => {
            // Hanya lepas bila slot memang didapat dan belum dilepas.
            if (!allowed || released) return;
            // Tandai sudah dilepas supaya pemanggilan kedua tidak berbuat apa pun.
            released = true;
            // Blok `try`: pelepasan tidak boleh melempar galat ke penelepon.
            try {
              // Update lewat klien admin.
              await admin
                // Tabel application_logs.
                .from("application_logs")
                // Ubah status baris menjadi "released".
                .update({ status: "released" })
                // Hanya baris pengguna ini.
                .eq("user_id", args.userId)
                // Hanya baris bertindakan "ai_draft_inflight".
                .eq("action", INFLIGHT_ACTION)
                // Hanya yang masih "processing".
                .eq("status", "processing")
                // Hanya reservasi ini (kolom jsonb `details` memuat id reservasi).
                .contains("details", { reservation_id: reservationId });
            } catch { // Gagal update pelepasan: diam saja (`catch` kosong); slot kedaluwarsa sendiri setelah TTL 120 detik.
              // Abaikan kegagalan pelepasan slot
            }
          },
        };
      }
    } catch { // RPC gagal atau fungsinya belum ada di database: lanjut ke jalur 2.
      // Lanjut ke jalur cadangan berbasis application_logs di bawah.
    }
  }

  // Jalur 2: Cadangan aman pra-migrasi memakai baris `ai_draft_inflight` pada `application_logs`
  const cutoffIso = new Date(now.getTime() - INFLIGHT_TTL_MS).toISOString();
    // `{ count: "exact", head: true }` : minta hanya jumlah baris (tanpa isi baris). `count` bisa null, maka `?? 0` di bawah.
  const { count, error: cntErr } = await admin
    .from("application_logs") // Mulai query: `from(tabel)`; setelahnya `.select/.eq/.gte` disambung (query builder PostgREST).
    .select("id", { count: "exact", head: true }) // Hanya hitung (count) baris, tanpa isi. SQL: `SELECT count(id)`.
    .eq("user_id", args.userId) // Filter pengguna ini. SQL: `WHERE user_id = :userId`.
    .eq("action", INFLIGHT_ACTION) // Hanya penanda draf AI. SQL: `AND action = 'ai_draft_inflight'`.
    .eq("status", "processing") // Hanya yang masih berjalan. SQL: `AND status = 'processing'`.
    .gte("created_at", cutoffIso); // Hanya yang lebih baru dari batas TTL. SQL: `AND created_at >= :cutoff`. Baris tua dianggap bocor dan diabaikan.

    // Bila penghitungan galat (`cntErr`), draf berjalan dianggap 0 supaya galat basis data tidak memblokir pengguna.
  // CATATAN SIDANG (temuan 17): kuota di sini gagal-terbuka. Bila hitungan galat (`cntErr`) dianggap 0 draf berjalan, dan bila insert galat pengguna tetap diizinkan (`allowed: true`). Alasan kemungkinan: pengguna tidak terblokir saat database bermasalah. Konsekuensi: kuota bulanan bisa terlampaui saat DB galat. Perbaikan bila ingin gagal-tertutup: kembalikan `allowed: false` saat `cntErr` ada.
  const eff = effectiveMonthlyRemaining(args.quotaRemaining, cntErr ? 0 : (count ?? 0));
  // Tidak ada sisa efektif: tolak.
  if (eff <= 0) {
    // Kembalikan penolakan; `release` kosong karena tidak ada yang dilepas.
    return { allowed: false, effectiveRemaining: 0, release: async () => {} };
  }

    // Padanan SQL: insert into application_logs (user_id, action, status, details) values (...) returning id.
    // `.maybeSingle()` = boleh nol atau satu baris (tidak melempar galat bila kosong).
  const { data: inserted, error: insErr } = await admin
    // Tabel application_logs.
    .from("application_logs")
    // Sisipkan baris reservasi.
    .insert({
      // Pemilik reservasi.
      user_id: args.userId,
      // Jenis tindakan: draf AI sedang berjalan.
      action: INFLIGHT_ACTION,
      // Status: sedang diproses.
      status: "processing",
      // Detail: id lowongan dan id reservasi.
      details: { job_id: args.jobId, reservation_id: reservationId },
    })
    // Minta id baris yang baru dibuat.
    .select("id")
    // Boleh nol atau satu baris tanpa melempar galat.
    .maybeSingle();

    // Bila insert gagal, `rowId` null: pengguna tetap diizinkan, hanya saja tidak ada baris yang bisa dilepas nanti.
  const rowId = !insErr && inserted?.id ? String(inserted.id) : null;
  // Kembalikan pegangan slot dari jalur cadangan.
  return {
    // Diizinkan.
    allowed: true,
    // Sisa efektif dikurangi satu (slot ini).
    effectiveRemaining: Math.max(0, eff - 1),
    // Pelepas slot.
    release: async () => {
      // Lewati bila baris tidak berhasil dibuat atau sudah dilepas.
      if (!rowId || released) return;
      // Tandai sudah dilepas.
      released = true;
      // Blok `try`: kegagalan melepas diabaikan.
      try {
        // Update lewat klien admin.
        await admin
          // Tabel application_logs.
          .from("application_logs")
          // Ubah status menjadi "released".
          .update({ status: "released" })
          // Baris reservasi ini saja (berdasarkan id).
          .eq("id", rowId)
          // Dan hanya milik pengguna ini (lapis keamanan tambahan).
          .eq("user_id", args.userId);
      } catch { // Gagal update pelepasan: diam saja; slot kedaluwarsa sendiri setelah TTL.
        // Abaikan kegagalan pelepasan slot
      }
    },
  };
}

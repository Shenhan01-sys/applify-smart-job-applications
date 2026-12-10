/**
 * ====================================================================================================================
 * supabase/functions/_shared/active-application.ts : ATURAN "SATU LOWONGAN, SATU LAMARAN AKTIF"
 * ====================================================================================================================
 *
 * PERAN FILE
 * Kumpulan fungsi murni (tanpa database, tanpa jaringan) untuk satu aturan: seorang pengguna tidak boleh punya dua
 * lamaran AKTIF untuk lowongan yang sama. Fungsi-fungsi di sini hanya memutuskan "baris mana yang aktif", "baris mana
 * yang dipilih bila ada beberapa", "apakah galat database ini tanda duplikat", dan "bentuk analisis untuk balasan yang
 * memakai ulang lamaran". Pemanggilan query-nya sendiri ada di file pemanggil.
 *
 * APA ITU `_shared`
 * Folder `supabase/functions/_shared/` berisi kode bersama antar Edge Function. Awalan garis bawah menandakan folder ini
 * BUKAN sebuah fungsi yang bisa dipanggil lewat HTTP; ia hanya diimpor fungsi lain (`../_shared/x.ts`). File ini TypeScript
 * murni tanpa API Deno, jadi bisa dites dengan `node --test` di komputer biasa.
 *
 * POSISI DI ALUR APPLIFY
 * Diimpor oleh supabase/functions/generate-application/index.ts (langkah 3a: periksa lamaran aktif sebelum memanggil model
 * AI, dan langkah 7: tangani tabrakan indeks unik). Padanan sisi tampilan ada di src/lib/activeApplication.ts. Dites oleh
 * tests/activeApplication.test.ts. Tidak mengimpor file lain.
 * Analogi Laravel: seperti aturan `Rule::unique('ai_applications')->where(...)` ditambah helper `firstOrCreate`: bila baris
 * sudah ada, kembalikan yang lama, jangan buat baru.
 *
 * DAFTAR ISI
 *   - CLOSED_STATUS              : nilai status "closed" (lamaran yang ditutup pengguna).
 *   - STATUS_RANK                : peringkat kemajuan status untuk memilih satu baris.
 *   - ActiveApplicationRow       : bentuk minimal baris yang dibutuhkan fungsi di sini.
 *   - isActiveApplication(row)   : apakah satu baris aktif.
 *   - timeOf(iso)                : ubah teks tanggal ISO menjadi angka milidetik (0 bila tidak terbaca).
 *   - pickActiveApplication(rows): pilih satu lamaran aktif dari daftar, atau null.
 *   - isUniqueViolation(err)     : apakah galat database berarti pelanggaran indeks unik (kode 23505).
 *   - ACTIVE_APPLICATION_NOTE    : catatan untuk layar saat lamaran lama dikembalikan.
 *   - reusedAnalysis(app)        : objek `analysis` untuk balasan yang memakai ulang lamaran.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa aturan ini dijaga dua kali (kode dan indeks unik database)?
 *   J: Pemeriksaan di kode (langkah 3a) murah dan memberi pesan ramah, tetapi dua permintaan serentak bisa sama-sama
 *      lolos. Indeks unik di database (migrasi DRAFT_2026-11-24_ai_applications_one_active_per_job.sql) adalah jaring
 *      pengaman terakhir; kodenya lalu menangkap galat 23505 dan mengembalikan baris pemenang.
 *   T: Apa arti "aktif"?
 *   J: Status apa pun selain "closed". Status kosong atau tidak dikenal juga dianggap aktif, karena lebih aman menolak
 *      kembaran daripada membuatnya.
 *   T: Bila data lama punya beberapa lamaran aktif untuk satu lowongan, mana yang dipilih?
 *   J: Yang statusnya paling maju (draft < ready < submitted < follow_up < responded), lalu yang paling baru dibuat.
 * ====================================================================================================================
 */
// Satu lowongan, satu lamaran aktif per pengguna.
//
// Temuan uji E2E 24 November 2026: papan Lamaran Saya punya kartu "Lamaran ke-1 dari 2" dan "ke-2 dari 2" untuk lowongan
// yang sama. Data produksi (hanya dibaca) memastikan itu baris ai_applications kembar dengan user_id dan job_id yang sama
// (12 pasangan, semuanya berstatus draft atau ready), bukan salah kelompok di tampilan. Satu-satunya kode yang membuat
// baris ai_applications adalah Edge Function generate-application (backend dan worker hanya mengubah baris yang ada),
// jadi penjaganya di sana: bila pengguna sudah punya lamaran aktif untuk lowongan itu, fungsi mengembalikan lamaran
// tersebut, tidak memanggil model, dan tidak memakai kuota.
//
// "Aktif" = status apa pun selain `closed`. Lamaran yang ditutup pengguna membuka jalan untuk draf baru.
// Penjaga kedua ada di basis data (migrasi DRAFT_2026-11-24_ai_applications_one_active_per_job.sql): bila dua permintaan
// bersamaan lolos pemeriksaan, indeks unik menolak yang kedua dengan kode 23505 dan fungsi mengembalikan baris pemenang.
//
// TypeScript murni tanpa API Deno atau peramban, supaya jalan di bawah `node --test`.

/**
 * CLOSED_STATUS : satu-satunya status yang membuka jalan untuk draf baru. Disimpan sebagai konstanta supaya penulisannya
 * tidak salah ketik di banyak tempat. Kalau diubah: nilainya harus sama dengan status "closed" yang benar-benar tersimpan di
 * kolom ai_applications.status; bila berbeda, lamaran yang sudah ditutup tetap dianggap aktif dan draf baru ditolak.
 */
export const CLOSED_STATUS = "closed";

// STATUS_RANK bertipe `Record<string, number>`: kamus (objek) dengan kunci teks dan nilai angka, mirip array asosiatif PHP.
// Semakin besar angkanya semakin maju statusnya. Status yang tidak terdaftar (mis. null) dibaca 0 oleh pemanggil (`?? 0`).
/** Urutan kemajuan status; dipakai untuk memilih satu baris bila data lama sudah punya lebih dari satu yang aktif. */
const STATUS_RANK: Record<string, number> = { draft: 1, ready: 2, submitted: 3, follow_up: 4, responded: 5 };

/**
 * ActiveApplicationRow : bentuk minimal sebuah baris ai_applications yang dibaca fungsi di file ini. Tanda `?` berarti
 * properti boleh tidak ada; `| null` berarti boleh bernilai null. Baris asli punya kolom lain (cover_letter dst.); fungsi
 * generik di bawah menjaga kolom-kolom itu tetap ada pada hasil.
 */
export interface ActiveApplicationRow {
  // Id baris ai_applications.
  id?: string | null;
  // Status lamaran (draft, ready, submitted, follow_up, responded, closed).
  status?: string | null;
  // Waktu dibuat (teks ISO).
  created_at?: string | null;
}

// isActiveApplication: parameter `row` bisa null/undefined (baris tidak ada). `!!row` mengubah nilai apa pun menjadi true/false
// (false bila row kosong). Nilai balik true bila status BUKAN "closed". Contoh: { status: "draft" } -> true; { status: "closed" } -> false;
// { status: null } -> true (dianggap aktif); null -> false.
// Kalau diubah: mengganti `!==` menjadi `===` membalik arti seluruh aturan (yang tertutup jadi dianggap aktif).
/** Aktif = belum ditutup. Status kosong atau tidak dikenal dianggap aktif: lebih baik menolak kembaran daripada membuatnya. */
export function isActiveApplication(row: ActiveApplicationRow | null | undefined): boolean {
  return !!row && row.status !== CLOSED_STATUS; // `!!row` = baris ada (bukan null/undefined); aktif bila status BUKAN penutup. SQL: `status <> 'closed'`. Kalau diubah ke `===`, arti aturan terbalik.
}

/**
 * timeOf : ubah teks tanggal ISO (mis. "2026-12-01T10:00:00Z") menjadi milidetik sejak 1 Januari 1970, agar bisa dibandingkan
 * dengan pengurangan. Parameter boleh kosong. Nilai balik 0 bila kosong atau tidak terbaca (Number.isFinite false untuk NaN),
 * sehingga baris tanpa tanggal dianggap paling lama.
 */
const timeOf = (iso: string | null | undefined): number => {
  // Ubah teks ISO menjadi milidetik; bukan tanggal sah menjadi NaN.
  const t = iso ? new Date(iso).getTime() : NaN;
  // Waktu sah dipakai apa adanya, selain itu 0 (dianggap paling lama).
  return Number.isFinite(t) ? t : 0;
};

// pickActiveApplication: tanda `<T extends ActiveApplicationRow>` adalah generics TypeScript: "T adalah tipe apa saja yang
// punya minimal bentuk ActiveApplicationRow". Efeknya, hasil fungsi bertipe sama dengan elemen masukan (kolom tambahan seperti
// cover_letter tidak hilang dari tipe). `ReadonlyArray<T>` = larik yang tidak diubah fungsi ini.
// Langkah: (1) saring yang aktif; (2) bila kosong, null; (3) urutkan salinan larik: peringkat status tertinggi dulu, bila sama
// peringkatnya yang paling baru dibuat dulu; (4) ambil elemen pertama.
// Kalau diubah: membalik tanda pengurangan (b - a menjadi a - b) membuat lamaran PALING AWAL/paling rendah yang dipilih.
/**
 * Satu lamaran aktif dari daftar baris milik pengguna untuk satu lowongan, atau null bila tidak ada.
 * Bila data lama punya beberapa, dipilih yang paling maju statusnya, lalu yang paling baru dibuat.
 */
/**
 * Contoh: baris `[{ id: 1, status: "draft" }, { id: 2, status: "submitted" }, { id: 3, status: "closed" }]` menghasilkan baris id 2 (peringkat tertinggi, "closed" diabaikan); larik kosong atau semuanya closed menghasilkan null.
 */
export function pickActiveApplication<T extends ActiveApplicationRow>(rows: ReadonlyArray<T> | null | undefined): T | null {
  // `(rows ?? [])`: bila rows null/undefined pakai larik kosong, jadi tidak ada galat saat query gagal.
  const active = (rows ?? []).filter((r) => isActiveApplication(r));
  // Tidak ada lamaran aktif: null (boleh membuat draf baru).
  if (active.length === 0) return null;
  // `[...active]` menyalin larik (spread) supaya `.sort` tidak mengubah larik asli, karena sort bekerja di tempat (in place).
  // Fungsi pembanding mengembalikan angka: negatif = a duluan, positif = b duluan. Bagian `A || B`: bila selisih peringkat (A)
  // bukan 0 dipakai A, bila 0 (sama) dipakai selisih waktu (B). `STATUS_RANK[String(b.status)] ?? 0` = peringkat status, 0
  // bila tidak dikenal. `[0]` mengambil elemen teratas.
  return [...active].sort(
    // Pembanding: peringkat status tertinggi dulu; bila sama, yang dibuat paling baru.
    (a, b) => (STATUS_RANK[String(b.status)] ?? 0) - (STATUS_RANK[String(a.status)] ?? 0) || timeOf(b.created_at) - timeOf(a.created_at),
  )[0]; // `[0]` ambil teratas hasil urut; padanan SQL: `ORDER BY rank DESC, created_at DESC LIMIT 1`.
}

// isUniqueViolation: "23505" adalah kode galat standar PostgreSQL untuk unique_violation (SQLSTATE). PostgREST (lapisan HTTP
// Supabase) meneruskan kode itu di properti `code`. Parameter err bertipe `{ code?: unknown } | null | undefined` agar aman
// dipanggil dengan hasil `error` dari supabase-js yang bisa null. Nilai balik true bila err ada dan kodenya "23505".
/** PostgREST/Postgres: pelanggaran indeks unik (dua lamaran aktif untuk pengguna dan lowongan yang sama). */
export function isUniqueViolation(err: { code?: unknown } | null | undefined): boolean {
  /**
   * Cara lain yang hasilnya sama: `err?.code === "23505"`; versi di sini membuat pemeriksaan null eksplisit.
   * Kalau diubah: bila kode diganti, kegagalan indeks unik (dua klik bersamaan) tidak dikenali dan pengguna melihat galat umum, bukan lamaran yang sudah ada.
   */
  return !!err && err.code === "23505";
}

// ACTIVE_APPLICATION_NOTE: kalimat yang ditampilkan frontend (toast/catatan) saat server mengembalikan lamaran lama. Isinya
// memberi tahu cara membuat draf baru: tutup lamaran lama lewat Ubah status di Lamaran Saya.
/** Catatan untuk layar saat lamaran yang sudah ada dikembalikan sebagai ganti draf baru. */
export const ACTIVE_APPLICATION_NOTE =
  "Lowongan ini sudah punya lamaran aktif, jadi lamaran itu yang ditampilkan dan kuota tidak terpakai. Untuk membuat draf baru, tutup dulu lamaran yang lama lewat Ubah status di Lamaran Saya."; // Teks catatan untuk pengguna (bahasa Indonesia) yang ditampilkan frontend; bukan logika.

// reusedAnalysis: bentuk `analysis` pada balasan { application, reused: true, analysis, quota }. Tidak ada analisis baru
// (skillGaps dan warnings kosong), `modelUsed` diambil dari kolom model_used baris yang ada (null bila kosong atau bukan
// teks), dan `note` berisi ACTIVE_APPLICATION_NOTE. Tipe kembalian ditulis eksplisit di antara `):` dan `{` supaya
// pemanggil tahu persis bentuknya.
/** Bentuk `analysis` untuk balasan yang memakai ulang lamaran: tanpa analisis baru, label model dari baris yang ada. */
export function reusedAnalysis(app: { model_used?: unknown } | null | undefined): {
  skillGaps: string[]; // Larik skill yang belum dimiliki kandidat (celah skill).
  warnings: string[]; // Larik peringatan untuk ditampilkan ke pengguna.
  modelUsed: string | null; // Model yang dipakai, atau null bila tanpa model.
  note: string; // Catatan ringkas hasil.
} { // Akhir tipe kembalian objek.
  // `app?.model_used`: tanda `?.` (optional chaining) mengembalikan undefined bila `app` null, bukan galat. Nilai dipakai hanya
  // bila berupa teks tidak kosong; selain itu null.
  const model = typeof app?.model_used === "string" && app.model_used.trim() ? app.model_used : null;
  // Kembalikan analisis kosong dengan label model dari baris lama dan catatan penjelasan.
  return { skillGaps: [], warnings: [], modelUsed: model, note: ACTIVE_APPLICATION_NOTE };
}

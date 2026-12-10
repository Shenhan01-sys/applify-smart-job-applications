// Tes unit + pembaca-source + kontrak SQL untuk supabase/functions/_shared/quota-reservation.ts, green-assessment.ts, dan generate-application/index.ts, plus draf migrasi SQL kuota bulanan.
// Jenis tes: unit test logika kuota & kalibrasi skor AI (dengan mock query builder Supabase di memori) serta tes pembaca teks source Edge Function dan draf migrasi SQL.
// Jalankan: `node --test tests/edgeQuotaAndQuality.test.ts`. Konsep: reservasi kuota in-flight mencegah dua permintaan paralel sama-sama lolos saat sisa kuota 1 (race condition); kalibrasi bukti AI mencegah skor tinggi palsu ketika jawaban pengguna kosong/sangat pendek.
// Mock: `fakeAdmin` meniru antarmuka query builder Supabase (`from`, `select`, `eq`, `gte`, `insert`, `update`, `maybeSingle`, dan `then` sebagai objek thenable untuk `await`) di memori tanpa koneksi Postgres.
// Perbandingan Laravel (Applify tidak memakai PHP): setara PHPUnit/Pest dengan `DB::shouldReceive()` atau SQLite in-memory untuk transaksi kuota, ditambah inspeksi file migrasi SQL.
import { test } from "node:test"; // runner tes bawaan Node.js (mirip Pest/PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // modul asersi ketat tanpa koersi tipe (setara assertSame di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import { readFileSync } from "node:fs"; // membaca source Edge Function Deno dan berkas migrasi SQL untuk verifikasi urutan eksekusi & kontrak SQL
import { acquireMonthlyInflightSlot, effectiveMonthlyRemaining, isValidUuid } from "../supabase/functions/_shared/quota-reservation.ts"; // reservasi slot in-flight, kalkulasi sisa kuota efektif, dan validasi format UUID
import { calibrateScoreWithEvidence } from "../supabase/functions/_shared/green-assessment.ts"; // pengkalibrasi skor asesmen karier hijau AI berdasarkan kualitas bukti jawaban

// Menjamin: perhitungan sisa kuota efektif mengurangi jumlah reservasi aktif, dan `acquireMonthlyInflightSlot` hanya meloloskan satu permintaan paralel saat sisa kuota 1 sampai slot dilepaskan via `release()`.
// Kenapa penting: mencegah race condition ketika pengguna menekan tombol "Lamar dengan AI" dua kali bersamaan saat sisa kuota bulanan tinggal 1 sehingga tidak menembus batas paket.
// Input: `effectiveMonthlyRemaining` pada beberapa pasangan (sisa, inflight), lalu 3 panggilan `acquireMonthlyInflightSlot` ke mock `fakeAdmin` dengan `quotaRemaining: 1`.
// Harapan: permintaan ke-1 lolos, permintaan ke-2 ditolak selama slot aktif, dan sesudah `first.release()` permintaan ke-3 kembali diizinkan.
test("47.5 U6-P2-09: reservasi kuota bulanan mencegah balapan paralel saat sisa kuota 1 dan melepas di release()", async () => {
  assert.equal(effectiveMonthlyRemaining(1, 0), 1); // memastikan sisa 1 tanpa reservasi aktif tetap bernilai 1
  assert.equal(effectiveMonthlyRemaining(1, 1), 0); // memastikan 1 reservasi berjalan menghabiskan sisa kuota efektif menjadi 0
  assert.equal(effectiveMonthlyRemaining(0, 2), 0); // memastikan sisa kuota tidak pernah turun di bawah 0 (clamp ke nol)

  // Mock klien admin Supabase di memori (dipalsukan agar tes konkurensi kuota berjalan offline tanpa menyentuh tabel Postgres nyata).
  const logs: Array<Record<string, any>> = []; // tabel tiruan `application_logs` di memori
  const fakeAdmin = { // objek tiruan Supabase Admin Client yang mengimplementasikan rantai query builder
    from(table: string) { // metode awal rantai query (mirip DB::table() di Laravel; perbandingan Laravel, Applify tidak memakai PHP)
      assert.equal(table, "application_logs"); // memastikan reservasi kuota selalu menulis dan membaca tabel application_logs
      let op: "select" | "insert" | "update" = "select"; // jenis operasi SQL aktif pada rantai builder ini
      let payload: any = null; // data baris untuk insert atau patch untuk update
      let filterStatus: string | null = null; // nilai filter `.eq("status", ...)` untuk query select count
      let filterId: string | null = null; // nilai filter `.eq("id", ...)` untuk query update pelepasan slot
      const q: any = { // objek builder berantai (method chaining) yang mendukung await lewat metode `then`
        select() { return q; }, // mulai operasi baca dan kembalikan builder agar bisa dirantai
        eq(col: string, val: any) { // catat filter kesamaan kolom status dan id
          if (col === "status") filterStatus = val; // simpan filter status untuk menghitung slot inflight aktif
          if (col === "id") filterId = val; // simpan filter id baris saat melepaskan slot
          return q; // kembalikan builder untuk rantai berikutnya
        },
        gte() { return q; }, // abaikan filter batas waktu jendela pada simulasi cepat di memori
        insert(row: any) { // ubah mode builder ke insert dan simpan payload baris
          op = "insert"; // tandai operasi sebagai insert
          payload = row; // simpan objek baris reservasi
          return q; // kembalikan builder agar bisa dirantai dengan .select().maybeSingle()
        },
        update(patch: any) { // ubah mode builder ke update dan simpan patch status pelepasan
          op = "update"; // tandai operasi sebagai update
          payload = patch; // simpan kolom yang diperbarui
          return q; // kembalikan builder untuk dirantai dengan .eq()
        },
        maybeSingle: async () => { // eksekutor async untuk mengambil 1 baris hasil insert
          if (op === "insert") { // jika mode insert, tambahkan baris baru ke array logs
            const row = { id: `inflight-${logs.length + 1}`, ...payload }; // buat ID unik tiruan untuk baris reservasi
            logs.push(row); // simpan baris ke tabel memori
            return { data: row, error: null }; // kembalikan baris yang baru disisipkan
          }
          return { data: null, error: null }; // selain insert kembalikan data null
        },
        then(resolve: any) { // metode thenable membuat objek query dapat di-await langsung seperti Supabase PostgREST client
          if (op === "update") { // eksekusi update ke seluruh baris di memori yang cocok dengan filterId
            for (const row of logs) { // iterasi semua baris log tiruan
              if (!filterId || row.id === filterId) Object.assign(row, payload); // terapkan patch status (mis. dilepaskan) ke baris sasaran
            }
            return Promise.resolve({ data: [], error: null }).then(resolve); // selesaikan promise update
          }
          const count = logs.filter((r) => !filterStatus || r.status === filterStatus).length; // hitung baris yang cocok dengan status reservasi aktif
          return Promise.resolve({ count, error: null }).then(resolve); // kembalikan jumlah reservasi aktif
        },
      };
      return q; // kembalikan instance query builder baru per pemanggilan .from()
    },
  };

  const first = await acquireMonthlyInflightSlot(fakeAdmin, { userId: "u1", jobId: "j1", quotaRemaining: 1 }); // permintaan pertama mengambil 1 slot tersisa
  assert.equal(first.allowed, true); // memastikan permintaan pertama diizinkan masuk pemrosesan AI

  // Permintaan paralel untuk lowongan kedua saat sisa 1 ditolak
  const second = await acquireMonthlyInflightSlot(fakeAdmin, { userId: "u1", jobId: "j2", quotaRemaining: 1 }); // permintaan kedua datang sebelum slot pertama dilepas
  assert.equal(second.allowed, false); // memastikan permintaan kedua ditolak agar tidak melampaui kuota bulanan

  // Setelah slot pertama dilepas, permintaan berikutnya diizinkan lagi
  await first.release(); // lepaskan slot pertama (mengubah status baris di tabel memori)
  const third = await acquireMonthlyInflightSlot(fakeAdmin, { userId: "u1", jobId: "j3", quotaRemaining: 1 }); // permintaan ketiga sesudah slot dilepas
  assert.equal(third.allowed, true); // memastikan kuota kembali tersedia setelah slot sebelumnya dilepaskan
});

// Menjamin: pengkalibrasi skor AI (`calibrateScoreWithEvidence`) menurunkan skor model yang terlalu tinggi (92 -> <=45, status `needs_development`) bila jawaban pengguna kosong/asal ("ok", "-"), namun mempertahankan skor asli 92 bila jawaban memuat bukti substantif.
// Kenapa penting: model AI sering terlalu murah hati memberi nilai tinggi meski pengguna hanya mengisi "-" atau "ok"; pagar bukti menjaga integritas hasil asesmen.
// Input: hasil model AI berskor 92 (`ready`) diuji dengan 2 jawaban pendek tak bermakna vs 1 jawaban pengalaman audit energi yang substantif.
// Harapan: jawaban asal dibatasi <=45 dengan status `needs_development` dan minimal 1 gap; jawaban substantif tetap skor 92 dan status `ready`.
test("47.5 U6-P3-12: calibrateScoreWithEvidence membatasi skor jawaban kosong/sangat pendek dan menjaga jawaban bermakna", () => {
  const highModelScore = { // fixture skor tinggi dari model AI sebelum dikalibrasi bukti
    score: 92, // skor mentah sangat tinggi dari LLM
    status: "ready" as const, // status awal siap dari LLM
    feedback: { strengths: ["Klaim"], gaps: [], developmentPath: ["Lanjut"] }, // umpan balik mentah tanpa celah
  };
  const emptyResult = calibrateScoreWithEvidence(highModelScore, [ // uji dengan dua jawaban sangat pendek tanpa bukti nyata
    { id: "q1", question: "Apa pengalaman energi terbarukan?", answer: "ok" }, // jawaban asal 2 huruf
    { id: "q2", question: "Bagaimana kelola limbah?", answer: "-" }, // jawaban tanda strip
  ]);
  assert.ok(emptyResult.score <= 45); // memastikan skor AI dipangkas ke <=45 agar tidak memberi skor palsu
  assert.equal(emptyResult.status, "needs_development"); // memastikan status diturunkan menjadi needs_development
  assert.ok(emptyResult.feedback.gaps.length >= 1); // memastikan daftar celah (gaps) diisi penjelasan kurangnya bukti

  const substantive = calibrateScoreWithEvidence(highModelScore, [ // uji dengan jawaban nyata yang detail dan relevan
    {
      id: "q1", // id pertanyaan
      question: "Apa pengalaman energi terbarukan?", // teks pertanyaan
      answer: "Saya pernah melakukan audit efisiensi energi dan menghitung emisi karbon Scope 2 di pabrik.", // jawaban substantif berisi bukti konkret
    },
  ]);
  assert.equal(substantive.score, 92); // memastikan skor AI tidak dipotong keliru pada jawaban yang memang berbobot
  assert.equal(substantive.status, "ready"); // memastikan status ready dipertahankan
});

// Menjamin: Edge Function `generate-application` menandai draf AI hasil pemulihan (`parsed.salvaged`) dengan catatan "Perlu ditinjau: draf dipulihkan" dan memakai mekanisme reservasi kuota `acquireMonthlyInflightSlot`.
// Kenapa penting: ketika output JSON LLM rusak dan dipulihkan parser darurat, pengguna wajib tahu draf perlu ditinjau ekstra; sekaligus memastikan fungsi generator AI selalu dilindungi reservasi kuota.
// Input: isi teks source `supabase/functions/generate-application/index.ts`.
// Harapan: memuat pemeriksaan `parsed.salvaged`, teks peringatan `"Perlu ditinjau: draf dipulihkan"`, dan pemanggilan `acquireMonthlyInflightSlot`.
test("47.5 U6-P3-14: generate-application menandai draf salvaged agar pengguna meninjau", () => {
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // baca teks Edge Function pembuat draf lamaran AI
  assert.match(src, /parsed\.salvaged/); // memastikan kode memeriksa bendera hasil pemulihan output LLM
  assert.match(src, /Perlu ditinjau: draf dipulihkan/); // memastikan pengguna diberi tanda peringatan bila draf berasal dari pemulihan
  assert.match(src, /acquireMonthlyInflightSlot/); // memastikan generator AI selalu memesan slot kuota in-flight terlebih dahulu
});

// Menjamin: fungsi `slot.release()` bersifat idempoten (pemanggilan kedua di blok `finally` menjadi no-op tanpa query DB ulang), dan di Edge Function `slot?.release()` dipanggil tepat sesudah RPC `consume_monthly_apply` sebelum `return json(...)`.
// Kenapa penting: mencegah pemborosan query update ganda pada blok `finally` dan mencegah hitungan ganda antara slot in-flight dan catatan kuota bulanan yang sudah dikonsumsi.
// Input: mock `fakeAdmin` yang menghitung jumlah panggilan `update()`, 2 pemanggilan `slot.release()` berurutan, dan inspeksi urutan baris di `generate-application/index.ts`.
// Harapan: `updates === 1` walau `release()` dipanggil dua kali, dan urutan kode di Edge Function adalah `consume_monthly_apply` -> `slot?.release()` -> `return json(...)`.
test("task-2d: slot.release() idempoten dan pelepasan dilakukan segera setelah consume_monthly_apply serta aman dari double-count SQL", async () => {
  let updates = 0; // pencacah jumlah query update yang benar-benar dikirim ke Supabase
  // Mock klien admin ringkas khusus menghitung berapa kali update() dijalankan saat release() dipanggil berulang.
  const fakeAdmin = { // tiruan minimal Supabase Admin Client
    from(table: string) { // mulai query pada tabel target
      assert.equal(table, "application_logs"); // pastikan tabel tetap application_logs
      return { // kembalikan builder berantai ringkas
        select() { // abaikan detail kolom select
          return this; // kembalikan builder sendiri
        },
        eq() { // abaikan detail filter eq
          return this; // kembalikan builder sendiri
        },
        gte: async () => ({ count: 0, error: null }), // kembalikan 0 reservasi berjalan
        insert() { // simulasi insert baris reservasi baru
          return { // rantai .select().maybeSingle()
            select() { // lanjut ke maybeSingle
              return { maybeSingle: async () => ({ data: { id: "log-123" }, error: null }) }; // kembalikan ID baris log-123
            },
          };
        },
        update() { // catat setiap panggilan update untuk menguji idempotensi release()
          updates += 1; // tambah hitungan query update
          return { eq: () => ({ eq: async () => ({ error: null }) }) }; // rantai dua .eq() yang selalu sukses
        },
      };
    },
  };

  const slot = await acquireMonthlyInflightSlot(fakeAdmin, { userId: "u-1", jobId: "j-1", quotaRemaining: 1 }); // ambil slot reservasi
  assert.equal(slot.allowed, true); // memastikan slot berhasil diperoleh
  await slot.release(); // panggilan release pertama (segera sesudah consume kuota)
  await slot.release(); // panggilan release kedua (mensimulasikan blok finally)
  assert.equal(updates, 1, "release() kedua (dari finally) harus menjadi no-op tanpa query ulang"); // memastikan release() idempoten dan tidak mengirim query update kedua

  const edgeSrc = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // baca source Edge Function
  const consumeIdx = edgeSrc.indexOf('rpc("consume_monthly_apply"'); // cari posisi pemanggilan RPC konsumsi kuota bulanan
  const releaseAfterConsumeIdx = edgeSrc.indexOf("await slot?.release();", consumeIdx); // cari posisi pelepasan slot sesudah consume
  const returnIdx = edgeSrc.indexOf("return json({ application: app", consumeIdx); // cari posisi pengembalian respons sukses ke klien
  assert.ok(consumeIdx > 0 && releaseAfterConsumeIdx > consumeIdx && releaseAfterConsumeIdx < returnIdx); // memastikan urutan eksekusi tepat: konsumsi kuota dulu, segera lepas slot, baru kembalikan respons
});

// Menjamin: draf migrasi SQL reservasi kuota bulanan tidak kosong, memakai `NOT EXISTS` terhadap `public.ai_applications` agar tidak menghitung ganda, dan memvalidasi format UUID dengan regex sebelum melakukan cast `::uuid`.
// Kenapa penting: cast `::uuid` langsung pada kolom JSONB tanpa cek regex dapat membuat fungsi SQL Postgres crash bila ada baris log lama dengan `job_id` bukan UUID.
// Input: isi teks `../../database/migrations/DRAFT_2026-11-26_monthly_quota_reserve.sql`.
// Harapan: file tidak kosong, memuat klausa `NOT EXISTS` pada `ai_applications`, regex pola UUID, dan ekspresi `CASE ... THEN (...)::uuid ELSE NULL`.
test("task-2d: draf SQL monthly_quota_reserve memuat NOT EXISTS & cast UUID aman", () => {
  const sqlUrl = new URL("../../database/migrations/DRAFT_2026-11-26_monthly_quota_reserve.sql", import.meta.url); // arahkan ke berkas draf migrasi SQL di repo database
  const sqlDraft = readFileSync(sqlUrl, "utf8"); // baca isi file migrasi SQL
  // Jangan skip bila kosong: draf kosong berarti regresi (kontrak kuota bulanan hilang), bukan alasan melewati tes.
  assert.ok( // pastikan draf migrasi tidak kosong
    sqlDraft.trim().length > 0, // panjang teks sesudah trim harus lebih dari 0
    "DRAFT_2026-11-26_monthly_quota_reserve.sql kosong (0 byte): draf SQL harus berisi kontrak NOT EXISTS & cast UUID aman", // pesan kegagalan tegas bila kontrak SQL hilang
  );
  assert.match(sqlDraft, /NOT EXISTS\s*\(\s*SELECT 1\s+FROM public\.ai_applications/i); // memastikan SQL mengecualikan lamaran yang sudah tercetak di ai_applications agar tidak double-count
  assert.match(sqlDraft, /~[*]\s*'\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}\$'/i); // memastikan teks job_id diuji terhadap pola regex UUID standar sebelum cast
  assert.match(sqlDraft, /THEN\s*\(l\.details ->> 'job_id'\)::uuid\s+ELSE NULL/i); // memastikan cast ::uuid hanya dijalankan saat cocok pola, selain itu aman jatuh ke NULL
});

// Menjamin: `isValidUuid` memvalidasi format UUID secara ketat (termasuk memangkas spasi pinggir) dan Edge Function `generate-application` memvalidasi `jobId` sebelum memesan slot kuota.
// Kenapa penting: mencegah input `jobId` cacat mengotori tabel reservasi kuota atau memicu galat tipe UUID di Postgres sebelum waktunya.
// Input: UUID sah, UUID berspasi, string kosong, `"not-a-uuid"`, `null`, dan isi teks `generate-application/index.ts`.
// Harapan: hanya UUID sah yang mengembalikan `true`, dan posisi `isValidUuid(jobId)` di source berada lebih awal daripada `acquireMonthlyInflightSlot(`.
test("Gelombang 11 (2): isValidUuid & generate-application menolak jobId non-UUID sebelum reservasi kuota", () => {
  assert.equal(isValidUuid("11111111-1111-4111-8111-111111111111"), true); // memastikan UUID v4 standar diterima
  assert.equal(isValidUuid("  11111111-1111-4111-8111-111111111111  "), true); // memastikan UUID sah dengan spasi pinggir tetap diterima
  assert.equal(isValidUuid(""), false); // memastikan string kosong ditolak
  assert.equal(isValidUuid("not-a-uuid"), false); // memastikan teks sembarang ditolak sebelum menyentuh DB
  assert.equal(isValidUuid(null), false); // memastikan nilai null aman dan mengembalikan false

  const edgeSrc = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // baca source Edge Function
  const uuidIdx = edgeSrc.indexOf("isValidUuid(jobId)"); // cari posisi validasi UUID di awal handler
  const reserveIdx = edgeSrc.indexOf("acquireMonthlyInflightSlot("); // cari posisi pemesanan slot kuota in-flight
  assert.ok(uuidIdx > 0 && reserveIdx > uuidIdx, "validasi UUID harus sebelum reservasi kuota bulanan"); // memastikan jobId divalidasi lebih dulu agar input cacat tidak pernah memesan slot kuota
});

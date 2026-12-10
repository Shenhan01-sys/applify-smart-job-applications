// TES aturan "satu lowongan, satu lamaran aktif" (mencegah draf kembar). Jenis: unit + pembaca teks Edge Function.
// Menguji: supabase/functions/_shared/active-application.ts (aturan murni), src/lib/activeApplication.ts (teks dan tombol),
// supabase/functions/generate-application/index.ts, src/services/aiApplicationService.ts dan src/components/AIApplyModal.tsx.
// Cara jalan: `node --test tests/activeApplication.test.ts`. Edge Function berjalan di Deno, jadi dites lewat teks source.
// Padanan Laravel: unique index (user_id, job_id) plus firstOrCreate(); tes memastikan permintaan kedua mengembalikan yang lama.
import { test } from "node:test"; // `test` = satu kasus uji node:test
import assert from "node:assert/strict"; // assert strict (padanan assertSame)
import { readFileSync } from "node:fs"; // pembaca file untuk tes yang memeriksa teks source
// Aturan murni dari folder _shared milik Edge Function: status aktif, memilih lamaran aktif, deteksi indeks unik, analisis daur ulang.
import {
  ACTIVE_APPLICATION_NOTE,
  isActiveApplication,
  isUniqueViolation,
  pickActiveApplication,
  reusedAnalysis,
} from "../supabase/functions/_shared/active-application.ts";
// Teks petunjuk dan fungsi tombol dari sisi layar (frontend).
import { ACTIVE_APPLICATION_HINT, REUSED_DRAFT_NOTICE, canStartNewDraft } from "../src/lib/activeApplication.ts";

// Uji E2E 24 November 2026: lowongan yang sama tampil dua kali ("Lamaran ke-1 dari 2" dan "ke-2 dari 2"). Data produksi
// (dibaca saja): 12 pasangan baris ai_applications dengan user_id dan job_id yang sama, semuanya draft atau ready, jadi
// ini baris kembar, bukan salah kelompok di tampilan. Edge Function generate-application adalah satu-satunya yang
// membuat baris itu. Edge Function berjalan di Deno, jadi pengaitannya diperiksa lewat teks sumber dan aturannya dites langsung.
// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
// Path Edge Function generate-application yang dibaca beberapa tes.
const FN = "../supabase/functions/generate-application/index.ts";

// Yang dijamin: hanya status closed yang tidak aktif; status kosong atau tak dikenal dianggap aktif (aman: tidak membuat draf kembar).
test("isActiveApplication: hanya closed yang tidak aktif; status kosong atau tidak dikenal dianggap aktif", () => {
  for (const status of ["draft", "ready", "submitted", "follow_up", "responded"]) assert.equal(isActiveApplication({ status }), true, status); // lima status yang masih berjalan semuanya aktif
  assert.equal(isActiveApplication({ status: "closed" }), false); // closed = tidak aktif
  for (const status of [null, undefined, "", "ATS Lolos"]) assert.equal(isActiveApplication({ status }), true, String(status)); // status kosong atau tidak dikenal dianggap aktif
  assert.equal(isActiveApplication(null), false); // baris null dianggap tidak aktif (tidak ada lamaran)
  assert.equal(isActiveApplication(undefined), false); // undefined sama dengan null
});

// Yang dijamin: tanpa baris, atau semua closed, tidak ada lamaran aktif sehingga draf baru boleh dibuat.
test("pickActiveApplication: tidak ada baris atau semuanya closed -> null (draf baru boleh dibuat)", () => {
  assert.equal(pickActiveApplication([]), null); // daftar kosong menghasilkan null
  assert.equal(pickActiveApplication(null), null); // null menghasilkan null
  assert.equal(pickActiveApplication(undefined), null); // undefined menghasilkan null
  assert.equal(pickActiveApplication([{ id: "a", status: "closed" }, { id: "b", status: "closed" }]), null); // dua baris closed menghasilkan null
});

// Yang dijamin: satu baris aktif dikembalikan dan baris closed diabaikan.
test("pickActiveApplication: satu baris aktif dikembalikan, baris closed diabaikan", () => {
  const rows = [ // dua lamaran untuk lowongan yang sama: satu closed, satu draft
    { id: "lama", status: "closed", created_at: "2026-11-20T10:00:00Z" },
    { id: "aktif", status: "draft", created_at: "2026-11-21T10:00:00Z" },
  ];
  assert.equal(pickActiveApplication(rows)?.id, "aktif"); // yang terpilih adalah baris aktif
});

// Yang dijamin: data lama dengan beberapa baris aktif memilih yang statusnya paling maju, lalu yang terbaru.
// Bug yang dicegah: draf baru menimpa lamaran yang sudah terkirim. Data uji meniru pasangan baris kembar di produksi.
test("pickActiveApplication: data lama dengan beberapa baris aktif -> yang paling maju statusnya, lalu yang terbaru", () => {
  // pasangan produksi: dua ready (Datadog) dan dua draft (FIN HOMEMART)
  assert.equal( // kasus 1: dua ready
    pickActiveApplication([
      { id: "ready-baru", status: "ready", created_at: "2026-11-20T16:26:27Z" },
      { id: "ready-lama", status: "ready", created_at: "2026-11-20T16:00:16Z" },
    ])?.id,
    "ready-baru", // yang lebih baru menang
  );
  assert.equal( // kasus 2: draft, submitted, ready bercampur
    pickActiveApplication([
      { id: "draft-baru", status: "draft", created_at: "2026-11-21T06:53:44Z" },
      { id: "terkirim", status: "submitted", created_at: "2026-11-21T06:09:34Z" },
      { id: "ready", status: "ready", created_at: "2026-11-21T06:30:00Z" },
    ])?.id,
    "terkirim", // status paling maju (submitted) menang walau bukan yang terbaru
    "yang sudah terkirim tidak boleh tertimpa draf baru", // pesan bila gagal: alasan aturan ini
  );
  // tanggal tidak terbaca tidak membuat fungsi melempar
  assert.equal(pickActiveApplication([{ id: "x", status: "draft", created_at: "bukan tanggal" }, { id: "y", status: "draft" }])?.id, "x"); // tanggal rusak tidak membuat fungsi melempar error; hasil tetap yang pertama
});

// Yang dijamin: hanya kode Postgres 23505 (pelanggaran indeks unik) dianggap tabrakan lamaran kembar.
test("isUniqueViolation: hanya kode 23505", () => {
  assert.equal(isUniqueViolation({ code: "23505" }), true); // 23505 = unique_violation
  assert.equal(isUniqueViolation({ code: "23503" }), false); // 23503 = foreign key, bukan tabrakan unik
  assert.equal(isUniqueViolation({}), false); // objek kosong bukan tabrakan
  assert.equal(isUniqueViolation(null), false); // null aman
  assert.equal(isUniqueViolation(undefined), false); // undefined aman
});

// Yang dijamin: lamaran yang dipakai ulang tidak membawa analisis baru, memakai label model yang ada, dan membawa catatan untuk layar.
test("reusedAnalysis: tanpa analisis baru, label model dari baris yang ada, dan catatan untuk layar", () => {
  const a = reusedAnalysis({ model_used: "numes:model-x" }); // baris yang ada punya model_used
  assert.deepEqual({ ...a, note: undefined }, { skillGaps: [], warnings: [], modelUsed: "numes:model-x", note: undefined }); // analisis kosong, label model terbawa; catatan dibuang dulu agar bandingannya sederhana
  assert.equal(a.note, ACTIVE_APPLICATION_NOTE); // catatan layar tepat konstanta ACTIVE_APPLICATION_NOTE
  assert.equal(reusedAnalysis({ model_used: null }).modelUsed, null); // model null tetap null
  assert.equal(reusedAnalysis({ model_used: "  " }).modelUsed, null); // model hanya spasi dianggap kosong
  assert.equal(reusedAnalysis(undefined).modelUsed, null); // baris undefined aman
});

// Yang dijamin: Edge Function mengecek lamaran aktif SESUDAH kuota dibaca dan SEBELUM memanggil model; yang ada dikembalikan tanpa memotong kuota.
// Tes pembaca teks: urutan potongan teks di source diperiksa lewat indexOf (posisi huruf di dalam file).
test("Edge Function: lamaran aktif diperiksa sesudah kuota dibaca dan sebelum panggilan model; yang ada dikembalikan tanpa kuota", () => {
  const fn = read(FN); // baca source Edge Function
  assert.match(fn, /from "\.\.\/_shared\/active-application\.ts"/); // aturan diimpor dari file _shared
  const guardAt = fn.indexOf("3a) Satu lowongan, satu lamaran aktif"); // posisi penanda "3a" (penjaga lamaran aktif)
  assert.ok(guardAt > fn.indexOf("get_quota_status"), "sesudah kuota dibaca (balasan memuat kuota)"); // posisi penjaga harus setelah pembacaan kuota
  assert.ok(guardAt < fn.indexOf("// 4) Context"), "sebelum konteks dan panggilan model"); // dan sebelum penyusunan konteks dan panggilan model
  assert.ok(guardAt < fn.indexOf("consume_monthly_apply"), "sebelum kuota dipotong"); // dan sebelum kuota bulanan dipotong
  const guard = fn.slice(guardAt, fn.indexOf("// 3b) BYOK")); // ambil potongan penjaga saja (3a sampai 3b)
  assert.match(guard, /if \(mode !== "analyze"\)/, "mode analyze (pratinjau) tidak diganggu"); // mode analyze (pratinjau) tidak terkena penjaga
  assert.match(guard, /\.eq\("user_id", userId\)\.eq\("job_id", jobId\)\.neq\("status", CLOSED_STATUS\)/); // query: lamaran milik user dan job ini yang statusnya bukan closed
  assert.match(guard, /if \(activeErr\) return json\(\{[^}]*code: "active_lookup_failed"[^}]*\}, 503\)/, "gagal tertutup"); // bila query gagal, kembalikan 503 (gagal tertutup, tidak lanjut membuat draf)
  assert.match(guard, /json\(\{ application: existing, reused: true, analysis: reusedAnalysis\(existing\), quota \}\)/); // balasan memakai lamaran yang ada, reused true, dan sisa kuota
});

// Yang dijamin: dua permintaan bersamaan tidak membuat galat 500; tabrakan indeks unik mengembalikan pemenangnya.
test("Edge Function: dua permintaan bersamaan -> pelanggaran indeks unik mengembalikan pemenang, bukan galat 500", () => {
  const fn = read(FN); // baca source Edge Function
  const insertAt = fn.indexOf('.from("ai_applications")\n      .insert('); // posisi insert ke ai_applications
  assert.ok(insertAt > 0); // insert harus ditemukan
  const after = fn.slice(insertAt); // ambil bagian setelah insert
  const unique = after.slice(after.indexOf("if (isUniqueViolation(insErr))"), after.indexOf('if (insErr) return json({ error: "Failed to save draft"')); // ambil blok penanganan tabrakan unik
  assert.ok(unique.length > 0); // blok tidak kosong
  assert.match(unique, /pickActiveApplication\(winners\)/); // blok memilih pemenang lewat pickActiveApplication
  assert.match(unique, /reused: true/); // blok mengembalikan reused true
  // baris yang dibuat tetap hanya satu: insert draf tunggal, status draft
  assert.equal(fn.split('.from("ai_applications")\n      .insert(').length - 1, 1); // hanya ada satu insert ke ai_applications di fungsi ini
  // kuota dipotong sesudah insert berhasil (bukan sebelumnya), dan baris baru dibersihkan jika kuota gagal/habis
  const consumeAt = fn.indexOf('rpc("consume_monthly_apply"'); // posisi pemotongan kuota
  assert.ok(insertAt < consumeAt, "insert draf terjadi sebelum consume_monthly_apply agar duplikat/gagal insert tidak memotong kuota"); // insert harus lebih dulu: draf kembar atau gagal insert tidak memotong kuota
  const afterConsume = fn.slice(consumeAt); // ambil bagian setelah pemotongan kuota
  assert.match(afterConsume, /\.from\("ai_applications"\)\.delete\(\)\.eq\("id", app\.id\)\.eq\("user_id", userId\)/); // bila kuota gagal, baris draf yang baru dibuat dihapus (hanya milik user ini)
});

// Yang dijamin: layar menampilkan toast bila server mengembalikan lamaran yang ada; tombol draf baru hanya bila lamaran terakhir closed.
test("Layar: server mengembalikan lamaran yang ada -> toast; tombol draf baru hanya bila lamaran terakhir sudah ditutup", () => {
  assert.equal(canStartNewDraft("closed"), true); // closed boleh membuat draf baru
  for (const s of ["draft", "ready", "submitted", "follow_up", "responded", null, undefined, ""]) assert.equal(canStartNewDraft(s), false, String(s)); // status lain atau kosong tidak boleh
  assert.match(ACTIVE_APPLICATION_HINT, /satu lamaran aktif/); // petunjuk menyebut satu lamaran aktif
  assert.match(ACTIVE_APPLICATION_HINT, /Ditutup/); // petunjuk menyebut cara Ditutup
  assert.match(REUSED_DRAFT_NOTICE, /kuota tidak terpakai/); // pemberitahuan menyebut kuota tidak terpakai

  const svc = read("../src/services/aiApplicationService.ts"); // baca source service
  assert.match(svc, /reused: res\.reused === true/); // service meneruskan penanda reused dari server
  const modal = read("../src/components/AIApplyModal.tsx"); // baca source modal
  assert.match(modal, /const \{ application: app, analysis, reused \} = await aiApplicationService\.createDraftWithAnalysis/); // modal membaca reused dari hasil createDraftWithAnalysis
  assert.match(modal, /if \(reused\) toast\.info\(REUSED_DRAFT_NOTICE\)/); // bila reused, tampilkan toast info
  assert.match(modal, /\{!canStartNewDraft\(application\.status\) && \(\s*<p [^>]*>\{ACTIVE_APPLICATION_HINT\}<\/p>/); // petunjuk tampil bila lamaran belum boleh dibuat baru
  assert.match(modal, /\{canApply && canStartNewDraft\(application\.status\) && !confirmNewDraft && \(/); // tombol buat draf baru hanya bila boleh dan belum konfirmasi
  assert.match(modal, /\{canApply && canStartNewDraft\(application\.status\) && confirmNewDraft && \(/); // tombol konfirmasi hanya setelah pengguna meminta
});

// TES "bukti dari agen": pembacaan log percobaan lamaran (isian, tangkapan layar, hasil kirim) menjadi data yang aman ditampilkan.
// Menguji: src/lib/agentEvidence.ts (utama), src/lib/agentApplyStatus.ts (describeLogOutcome), src/lib/formGaps.ts, dan teks
// src/components/AgentEvidence.tsx, src/routes/applications.tsx, src/services/agentScreenshotService.ts serta service lain.
// Jenis: unit (fungsi murni + fixture) + pembaca teks (regex atas source). Cara jalan: `node --test tests/agentEvidence.test.ts`.
// Konsep: log dari worker/ekstensi adalah masukan luar yang tidak dipercaya mentah. Fungsi clean* menyaring bentuk, panjang, dan jalur file.
// Padanan Laravel: tes API Resource yang membersihkan kolom JSON dari database sebelum dikirim ke tampilan.
// Fixture: fixtures/*.json adalah baris produksi nyata; fixture tidak diubah oleh tes.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_SCREENSHOT_BUCKET,
  MAX_FILLED_FIELDS,
  MAX_FILLED_VALUE,
  SCREENSHOT_ERROR_TEXT,
  SCREENSHOT_MISSING_TEXT,
  SIGNED_URL_TTL_SECONDS,
  agentFactsByJob,
  agentLogFacts,
  cleanFilledFields,
  cleanScreenshots,
  fieldValueText,
  formatAttemptTime,
  hasAgentEvidence,
  isSafeStoragePath,
  signedUrlOutcome,
} from "../src/lib/agentEvidence.ts";
import { describeLogOutcome } from "../src/lib/agentApplyStatus.ts";
import { attemptForApplication, latestApplyAttempt } from "../src/lib/formGaps.ts";

// Pembaca file source relatif ke file tes.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// Baris log "confirmed" dari worker (contoh dari spesifikasi).
// Satu baris log berhasil dari worker, dipakai sebagai data dasar beberapa tes.
const CONFIRMED = {
  job_id: "job-1",
  status: "success",
  created_at: "2026-11-23T14:05:00Z",
  details: { // isi JSON details dari log
    note: "lamaran terkirim otomatis; halaman konfirmasi terdeteksi",
    application_status: "submitted",
    submit_clicked: true,
    submit_check: { verdict: "confirmed", confirmation_phrase: "terima kasih telah melamar", after_path: "/x/selesai" }, // hasil cek pengiriman: terkonfirmasi, dengan kalimat halaman konfirmasi
    filled_fields: [{ label: "Email", kind: "text", value: "u1@contoh.test" }], // satu isian yang diisi agen
    screenshots: { // dua tangkapan layar: sebelum kirim dan sesudah kirim
      filled: { path: "u1/q1/filled.png", url: "https://contoh.test/signed/filled" },
      after: { path: "u1/q1/after.png", url: "https://contoh.test/signed/after" },
    },
    fields_filled: 1,
    queue_job_id: "q1",
  },
};

// Yang dijamin: baris confirmed dibaca lengkap menjadi fakta terstruktur (status, isian, tangkapan layar, waktu).
test("agentLogFacts: baris confirmed dibaca lengkap", () => {
  assert.deepEqual(agentLogFacts(CONFIRMED), { // deepEqual: seluruh bentuk hasil harus sama persis, termasuk nilai default (null dan array kosong)
    log_status: "success",
    submit_check_verdict: "confirmed",
    confirmation_phrase: "terima kasih telah melamar",
    reason: null,
    submit_blocked: null,
    remaining_required: [],
    questions: [],
    fields_filled: 1,
    filled_fields: [{ label: "Email", kind: "text", value: "u1@contoh.test" }],
    screenshots: {
      filled: { path: "u1/q1/filled.png", url: "https://contoh.test/signed/filled" },
      after: { path: "u1/q1/after.png", url: "https://contoh.test/signed/after" },
    },
    logged_at: "2026-11-23T14:05:00Z",
  });
  const outcome = describeLogOutcome(agentLogFacts(CONFIRMED)); // ubah fakta menjadi hasil tampilan
  assert.equal(outcome?.label, "Terkirim"); // label Terkirim
  assert.match(outcome?.hint ?? "", /"terima kasih telah melamar"/); // petunjuk mengutip kalimat konfirmasi portal
});

// Yang dijamin: log submit_unverified, validation_failed, dan required_remaining dibaca benar.
test("agentLogFacts: baris submit_unverified, validation_failed, dan required_remaining", () => {
  const unverified = agentLogFacts({ // log kirim belum terverifikasi
    status: "submit_unverified",
    created_at: "2026-11-23T14:10:00Z",
    details: { submit_clicked: true, submit_check: { verdict: "uncertain", confirmation_phrase: null, after_path: "/x" }, fields_filled: 7 },
  });
  assert.equal(unverified.log_status, "submit_unverified"); // status log terbaca
  assert.equal(unverified.submit_check_verdict, "uncertain"); // verdict uncertain
  assert.equal(unverified.confirmation_phrase, null); // tanpa kalimat konfirmasi
  assert.equal(describeLogOutcome(unverified)?.label, "Perlu dicek: kirim belum terkonfirmasi"); // label perlu dicek

  const rejected = agentLogFacts({ status: "incomplete", created_at: "2026-11-23T14:11:00Z", details: { reason: "validation_failed", submit_check: { verdict: "validation_error" } } }); // log ditolak validasi portal
  assert.equal(rejected.reason, "validation_failed"); // alasan validation_failed
  assert.equal(describeLogOutcome(rejected)?.label, "Belum terkirim, isian ditolak situs"); // label ditolak situs

  const partial = agentLogFacts({ // log isian wajib tersisa
    status: "ready",
    created_at: "2026-11-23T14:12:00Z",
    details: { submit_blocked: "required_remaining", remaining_required: ["Phone", "Phone", "", 4, "City"] },
  });
  assert.deepEqual(partial.remaining_required, ["Phone", "City"]); // duplikat, string kosong, dan angka dibuang
  assert.equal(describeLogOutcome(partial)?.label, "Terisi sebagian, belum terkirim"); // label terisi sebagian
});

// Yang dijamin: masukan rusak atau log lama tidak melempar error dan tidak mengarang bukti.
// Input: null, angka, array, dan objek dengan bentuk salah. Hasil: tidak ada bukti, tidak ada outcome.
test("agentLogFacts: masukan rusak atau log lama tidak melempar dan tidak mengarang bukti", () => {
  for (const bad of [null, undefined, "x", 5, [], { details: "x" }, { details: [] }, { status: 3, details: { screenshots: "x", filled_fields: "x", submit_check: 4 } }]) { // daftar masukan rusak
    const f = agentLogFacts(bad); // fungsi tidak boleh melempar
    assert.equal(hasAgentEvidence(f), false); // tidak ada bukti
    assert.equal(f.screenshots ?? null, null); // tangkapan layar kosong
    assert.deepEqual(f.filled_fields ?? [], []); // isian kosong
    assert.equal(describeLogOutcome(f), null); // tidak ada outcome
  }
  assert.equal(agentLogFacts({ status: "ready", created_at: "bukan tanggal" }).logged_at, null); // tanggal rusak menjadi null
  assert.equal(hasAgentEvidence(undefined), false); // undefined bukan bukti
});

// Yang dijamin: isian disaring: label wajib, jenis tak dikenal jadi teks, nilai kosong dibuang, maksimal 40 isian.
test("cleanFilledFields: label wajib, jenis tak dikenal jadi teks, nilai kosong dibuang, paling banyak 40", () => {
  const out = cleanFilledFields([ // campuran isian baik dan buruk
    { label: " Email ", kind: "text", value: " a@b.test " }, // spasi dipangkas
    { label: "Negara", kind: "select", value: "Indonesia" },
    { label: "Setuju", kind: "check" }, // kenapa tidak ada nilai: checkbox tidak butuh nilai
    { label: "CV", kind: "upload", value: "cv.pdf" },
    { label: "Aneh", kind: "radio", value: 5 }, // jenis radio tidak dikenal, nilai angka 5
    { label: "", kind: "text", value: "tanpa label" }, // label kosong: dibuang
    { kind: "text", value: "tanpa label juga" }, // tanpa label: dibuang
    "bukan objek", // bukan objek: dibuang
    null,
  ]);
  assert.deepEqual(out, [ // hasil yang bersih
    { label: "Email", kind: "text", value: "a@b.test" },
    { label: "Negara", kind: "select", value: "Indonesia" },
    { label: "Setuju", kind: "check" },
    { label: "CV", kind: "upload", value: "cv.pdf" },
    { label: "Aneh", kind: "text", value: "5" }, // jenis tak dikenal menjadi text, nilai menjadi string "5"
  ]);
  const many = cleanFilledFields(Array.from({ length: 80 }, (_, i) => ({ label: `Isian ${i}`, kind: "text", value: "x" }))); // 80 isian masukan
  assert.equal(many.length, MAX_FILLED_FIELDS); // dipotong ke batas
  assert.equal(MAX_FILLED_FIELDS, 40); // batas tepat 40
  assert.deepEqual(cleanFilledFields("x"), []); // bukan daftar menjadi kosong
  // BL-026: batas nilai naik dari 300 ke 1500 (jawaban AI penuh); label tetap 200.
  const capped = cleanFilledFields([{ label: "L".repeat(500), kind: "text", value: "v".repeat(1900) }])[0]; // label 500 dan nilai 1900 karakter
  assert.equal(capped.value?.length, MAX_FILLED_VALUE); // nilai dipotong ke batas nilai
  assert.equal(MAX_FILLED_VALUE, 1500); // batas nilai 1500
  assert.equal(capped.label.length, 200); // label dipotong ke 200
});

// ---- BL-026: data nyata. Fixture: production run 2026-12-03 Lever Insider One, approval 45035c51. ----
// Log produksi lama hanya menyimpan label dan jenis; nilai dari known_real_values dibaca dari tangkapan layar dan jawaban
// tersimpan. Pasangan jawaban panjang dengan kolom tertentu adalah asumsi tes.
// Fixture produksi: baris asli yang hanya menyimpan label dan jenis isian (tanpa nilai) dari satu lamaran Lever nyata.
const REAL = JSON.parse(read("./fixtures/bl026-insider-one.json")); // baca fixture JSON; fixture tidak boleh diubah oleh tes
const STORED: Array<{ label: string; kind: string }> = REAL.filled_fields_as_stored; // isian seperti yang tersimpan di log lama
const LONG_AI: string = REAL.known_real_values.long_ai_text_example; // contoh jawaban AI panjang yang nyata
const TOOLS_LABEL = "Which AI assistants or AI-powered tools do you actively use?"; // label pertanyaan yang jawabannya panjang

// Yang dijamin: data lama (label dan jenis saja) tetap tampil jujur: teks "tidak dicatat", pilihan "dipilih", berkas "berkas diunggah".
test("BL-026 data lama (label dan jenis saja): teks tetap 'tidak dicatat', pilihan 'dipilih', berkas 'berkas diunggah'", () => {
  const out = cleanFilledFields(STORED); // bersihkan isian lama
  assert.equal(out.length, STORED.length); // tidak ada yang hilang
  const text = (label: string) => fieldValueText(out.find((f) => f.label === label)!); // pembantu: teks tampilan untuk satu label
  assert.equal(text("Current location"), "tidak dicatat"); // isian teks tanpa nilai
  assert.equal(text(TOOLS_LABEL), "tidak dicatat"); // pertanyaan terbuka tanpa nilai
  assert.equal(text("Which university did you graduate from?"), "dipilih"); // pilihan tanpa nilai
  assert.equal(text(STORED.find((f) => f.kind === "upload")!.label), "berkas diunggah"); // unggahan tanpa nilai
});

// Yang dijamin: data baru dengan nilai menampilkan teks pendek, jawaban AI panjang utuh berparagraf, dan pilihan apa adanya.
// Bug yang dicegah: jawaban AI dulu terpotong 300 karakter di kartu.
test("BL-026 data baru dengan nilai: teks pendek, jawaban AI panjang utuh berparagraf, dan teks pilihan tampil apa adanya", () => {
  assert.ok(LONG_AI.length > 1000 && LONG_AI.length <= MAX_FILLED_VALUE); // jawaban panjang tetap di bawah batas
  const howLabel = STORED.find((f) => f.label.startsWith("How do you use AI in your daily work?"))!.label; // cari label pertanyaan "How do you use AI..."
  const withValues = STORED.map((f) => { // tempelkan nilai ke isian yang sesuai
    if (f.label === howLabel) return { ...f, value: LONG_AI };
    if (f.label === TOOLS_LABEL) return { ...f, value: REAL.known_real_values[TOOLS_LABEL] };
    if (f.label === "Current location") return { ...f, value: REAL.known_real_values["Current location"] };
    if (f.label === "Full name") return { ...f, value: REAL.known_real_values["Full name"] };
    if (f.label === "Which university did you graduate from?") return { ...f, value: "Universitas Kristen Duta Wacana" }; // asumsi tes
    return f;
  });
  const out = cleanFilledFields(withValues); // bersihkan isian yang sudah bernilai
  const shown = (label: string) => fieldValueText(out.find((f) => f.label === label)!); // pembantu tampilan
  assert.equal(shown(howLabel), LONG_AI, "jawaban AI utuh (sebelumnya dipotong 300 karakter)"); // jawaban AI utuh
  assert.ok(shown(howLabel).includes("\n\n"), "baris kosong antarparagraf sampai ke tampilan"); // baris kosong antarparagraf terbawa
  assert.equal(shown(TOOLS_LABEL), "Claude, Google Gemini, Groq, Composio, MCP, Langfuse"); // nilai daftar alat
  assert.equal(shown("Current location"), "Yogyakarta"); // lokasi
  assert.equal(shown("Full name"), "Hans Gunawan"); // nama
  assert.equal(shown("Which university did you graduate from?"), "Universitas Kristen Duta Wacana"); // pilihan teks apa adanya
  // Kolom tanpa nilai tetap memakai keterangan jenisnya, tidak dikarang.
  assert.equal(shown("Phone"), "tidak dicatat"); // kolom tanpa nilai tetap memakai keterangan jenis
});

// Yang dijamin: kartu menjaga baris baru dan memotong kata panjang agar tidak merusak tata letak.
test("BL-026: kartu merender nilai dengan baris baru terjaga dan kata panjang terpatah", () => {
  for (const rel of ["../src/components/AgentEvidence.tsx", "../src/components/AgentManualSubmit.tsx"]) { // dua komponen yang merender nilai
    assert.match(read(rel), /whitespace-pre-line break-words/, rel); // kelas CSS whitespace-pre-line break-words harus ada; argumen terakhir = pesan bila gagal
  }
});

// Yang dijamin: hanya jalur Storage yang aman, tautan hanya http(s), dan satu tangkapan layar tetap dipakai bila yang lain rusak.
// Bug yang dicegah: tautan javascript: atau jalur ../ yang bisa menunjuk file lain.
test("cleanScreenshots: hanya jalur aman, tautan hanya http(s), satu dari dua tetap dipakai", () => {
  assert.equal(isSafeStoragePath("u1/q1/filled.png"), true); // jalur sah
  for (const bad of ["", "/abs/path.png", "../x.png", "u1/../x.png", "u1\\x.png", 5, null, "a".repeat(301)]) assert.equal(isSafeStoragePath(bad), false); // jalur kosong, absolut, naik folder, backslash, bukan string, atau terlalu panjang ditolak
  assert.deepEqual(cleanScreenshots({ filled: { path: "u1/q1/filled.png", url: "javascript:alert(1)" }, after: null }), { // tautan javascript: dibuang tetapi jalurnya dipertahankan
    filled: { path: "u1/q1/filled.png", url: null },
    after: null,
  });
  assert.deepEqual(cleanScreenshots({ filled: null, after: { path: "u1/q1/after.png" } }), { filled: null, after: { path: "u1/q1/after.png", url: null } }); // hanya jalur "after" yang ada
  assert.equal(cleanScreenshots({ filled: { path: "../x" }, after: { url: "https://x.test/a" } }), null); // jalur tidak aman dan tautan bukan http: seluruhnya null
  assert.equal(cleanScreenshots({ filled: null, after: null }), null); // dua-duanya kosong menjadi null
  assert.equal(cleanScreenshots(null), null); // null menjadi null
  assert.equal(cleanScreenshots([]), null); // bukan objek menjadi null
});

// Yang dijamin: bukti ada bila ada daftar isian atau tangkapan layar.
test("hasAgentEvidence: tangkapan layar atau daftar isian", () => {
  assert.equal(hasAgentEvidence({ filled_fields: [{ label: "A", kind: "text" }] }), true); // ada isian
  assert.equal(hasAgentEvidence({ screenshots: { filled: { path: "u/q/filled.png", url: null }, after: null } }), true); // ada tangkapan layar sebelum kirim
  assert.equal(hasAgentEvidence({ screenshots: { filled: null, after: { path: "u/q/after.png", url: null } } }), true); // ada tangkapan layar sesudah kirim
  assert.equal(hasAgentEvidence({ filled_fields: [], screenshots: null, log_status: "success" }), false); // log sukses saja tanpa isian atau gambar bukan bukti
});

// Yang dijamin: percobaan terbaru per lowongan dipilih, sama dengan yang dibaca latestApplyAttempt.
test("agentFactsByJob: percobaan terbaru per lowongan, sama dengan yang dibaca latestApplyAttempt", () => {
  const rows = [ // tiga baris log: dua untuk lowongan a (lama dan baru), satu untuk b
    { job_id: "a", status: "incomplete", created_at: "2026-11-23T10:00:00Z", details: { reason: "validation_failed", queue_job_id: "q-old" } },
    { job_id: "a", status: "submit_unverified", created_at: "2026-11-23T12:00:00Z", details: { queue_job_id: "q-new", fields_filled: 4 } },
    { job_id: "b", status: "success", created_at: "2026-11-23T11:00:00Z", details: {} },
  ];
  const facts = agentFactsByJob(rows, ["a", "b", "c", "a", "", null]); // id kosong, null, kembar, dan yang tak punya log dibuang
  assert.deepEqual(Object.keys(facts).sort(), ["a", "b"]); // hanya a dan b yang punya fakta
  assert.equal(facts.a.log_status, "submit_unverified"); // untuk a yang dipakai log paling baru
  assert.equal(facts.a.logged_at, "2026-11-23T12:00:00Z"); // waktu log paling baru
  assert.equal(latestApplyAttempt(rows, "a")?.at, facts.a.logged_at); // konsisten dengan fungsi pembaca percobaan terakhir
  assert.deepEqual(agentFactsByJob(rows, null), {}); // daftar id null aman
  assert.deepEqual(agentFactsByJob(null, ["a"]), {}); // log null aman
});

// Yang dijamin: percobaan lama tidak dibawa ke lamaran baru (bukti hanya untuk percobaan sesudah lamaran dibuat).
test("percobaan lama tidak dibawa ke lamaran baru: bukti hanya untuk percobaan sesudah lamaran dibuat", () => {
  const attempt = latestApplyAttempt([CONFIRMED], "job-1"); // percobaan terakhir untuk job-1
  assert.ok(attemptForApplication(attempt, { created_at: "2026-11-23T10:00:00Z" })); // lamaran dibuat sebelum percobaan: percobaan dipakai
  assert.equal(attemptForApplication(attempt, { created_at: "2026-11-24T10:00:00Z" }), undefined); // lamaran dibuat sesudah percobaan: percobaan tidak dipakai
  // jendela detail hanya membaca fakta bila attemptForApplication mengembalikan percobaan
  const src = read("../src/routes/applications.tsx"); // baca source halaman Lamaran Saya
  assert.match(src, /const selectedFacts = selectedApp && selectedAttempt \? perApplication\[selectedApp\.id\]\?\.facts : undefined;/); // fakta hanya dibaca bila percobaan cocok dengan lamaran
});

// Yang dijamin: URL bertanda tangan dipakai bila berhasil, cadangan dari log bila gagal, dan pesan galat singkat bila tak ada cadangan.
test("signedUrlOutcome: tautan bertanda tangan, cadangan dari log, dan pesan galat singkat", () => {
  assert.deepEqual(signedUrlOutcome({ data: { signedUrl: "https://s.test/obj?token=abc" }, error: null }, "https://old.test/x"), { url: "https://s.test/obj?token=abc", fallback: false }); // berhasil: pakai URL baru
  // gagal dibuat: pakai tautan cadangan yang ditulis worker
  assert.deepEqual(signedUrlOutcome({ data: null, error: { message: "boom" } }, "https://old.test/x"), { url: "https://old.test/x", fallback: true }); // gagal: pakai URL cadangan yang ditulis worker
  // gagal dan tanpa cadangan
  assert.deepEqual(signedUrlOutcome({ data: null, error: { message: "boom" } }, null), { error: SCREENSHOT_ERROR_TEXT }); // gagal tanpa cadangan: pesan galat umum
  assert.deepEqual(signedUrlOutcome(null, undefined), { error: SCREENSHOT_ERROR_TEXT }); // hasil null: pesan galat umum
  assert.deepEqual(signedUrlOutcome({ data: null, error: { message: "Object not found" } }, null), { error: SCREENSHOT_MISSING_TEXT }); // objek tidak ditemukan: pesan "hilang"
  // tautan bukan http(s) tidak pernah dipakai
  assert.deepEqual(signedUrlOutcome({ data: { signedUrl: "javascript:alert(1)" }, error: null }, "javascript:alert(2)"), { error: SCREENSHOT_ERROR_TEXT }); // URL bukan http(s) tidak pernah dipakai
  assert.equal(SCREENSHOT_ERROR_TEXT, "Gambar belum bisa dibuka. Coba lagi sebentar lagi."); // teks galat tepat
});

// Yang dijamin: teks nilai isian dan format waktu percobaan.
test("fieldValueText dan formatAttemptTime", () => {
  assert.equal(fieldValueText({ label: "Email", kind: "text", value: "a@b.test" }), "a@b.test"); // nilai ada: tampil apa adanya
  assert.equal(fieldValueText({ label: "Setuju", kind: "check" }), "dicentang"); // checkbox: dicentang
  assert.equal(fieldValueText({ label: "CV", kind: "upload" }), "berkas diunggah"); // unggahan: berkas diunggah
  assert.equal(fieldValueText({ label: "Negara", kind: "select" }), "dipilih"); // pilihan: dipilih
  assert.equal(fieldValueText({ label: "Nama", kind: "text" }), "tidak dicatat"); // teks tanpa nilai: tidak dicatat
  assert.match(formatAttemptTime("2026-11-23T14:05:00Z", "UTC") ?? "", /23 November 2026.*14\.05/); // format tanggal Indonesia, zona UTC
  assert.equal(formatAttemptTime("bukan tanggal"), null); // tanggal rusak: null
  assert.equal(formatAttemptTime(null), null); // null: null
  assert.equal(formatAttemptTime(undefined), null); // undefined: null
});

// Yang dijamin: komponen punya dua tombol tangkapan layar, daftar isian yang bisa dibuka, waktu percobaan, dan galat singkat.
test("AgentEvidence: dua tombol tangkapan layar, daftar isian yang bisa dibuka, waktu percobaan, galat singkat", () => {
  const src = read("../src/components/AgentEvidence.tsx"); // baca source komponen
  assert.match(src, /filled: "Lihat formulir yang diisi agen"/); // label tombol formulir
  assert.match(src, /after: "Lihat halaman setelah kirim"/); // label tombol halaman setelah kirim
  // tombol "setelah kirim" hanya bila tangkapan layar itu ada
  assert.match(src, /\(\["filled", "after"\] as const\)\.filter\(\(k\) => !!screenshots\?\.\[k\]\)/); // tombol hanya untuk tangkapan layar yang ada
  assert.match(src, /<details/); // memakai elemen details (bisa dibuka-tutup)
  assert.match(src, /"Isian yang diisi agen"\} \(\{fields\.length\}\)/); // judul daftar isian dengan jumlahnya
  assert.match(src, /formatAttemptTime\(loggedAt\)/); // waktu percobaan diformat
  assert.match(src, /Percobaan agen: \{time\}/); // teks "Percobaan agen: waktu"
  // tautan dibuat saat tombol ditekan, galat tampil sebagai pesan, gambar yang gagal dimuat juga
  assert.match(src, /await signAgentScreenshot\(ref\)/); // URL dibuat saat tombol ditekan
  assert.match(src, /role="alert"/); // galat tampil sebagai role alert
  assert.match(src, /SCREENSHOT_LOAD_FAILED_TEXT/); // ada teks bila gambar gagal dimuat
  // gambar dibuka di jendela Radix di halaman ini, dengan tautan ke tab baru yang aman
  assert.match(src, /@\/components\/ui\/dialog/); // gambar dibuka di dialog Radix
  assert.match(src, /target="_blank"\s+rel="noopener noreferrer"/); // tautan tab baru memakai noopener noreferrer
  assert.doesNotMatch(src, /fixed inset-0/); // tidak ada overlay buatan sendiri
  // tombol cukup besar untuk disentuh
  assert.match(src, /min-h-11/); // tinggi minimum 44px agar mudah disentuh
  // tanpa bukti, komponen tidak menampilkan apa-apa
  assert.match(src, /if \(shots\.length === 0 && fields\.length === 0\) return null;/); // tanpa bukti: komponen tidak merender apa pun
});

// Yang dijamin: URL tangkapan layar dibuat di peramban dengan sesi pengguna: bucket privat, berlaku 3600 detik, hanya membaca.
test("tautan tangkapan layar dibuat di peramban dengan sesi pengguna: bucket privat, berlaku 3600 detik, hanya membaca", () => {
  assert.equal(AGENT_SCREENSHOT_BUCKET, "agent-screenshots"); // nama bucket Storage
  assert.equal(SIGNED_URL_TTL_SECONDS, 3600); // masa berlaku URL 1 jam
  const svc = read("../src/services/agentScreenshotService.ts"); // baca source service
  assert.match(svc, /supabase\.storage\.from\(AGENT_SCREENSHOT_BUCKET\)\.createSignedUrl\(ref\.path, SIGNED_URL_TTL_SECONDS\)/); // pembuatan URL bertanda tangan lewat Supabase Storage (padanan SQL: bukan query; ini API file)
  assert.match(svc, /signedUrlOutcome\(res, ref\.url\)/); // hasil diolah signedUrlOutcome
  for (const rel of [ // daftar file yang tidak boleh menulis
    "../src/services/agentScreenshotService.ts",
    "../src/components/AgentEvidence.tsx",
    "../src/components/AgentApplyStatus.tsx",
    "../src/lib/agentEvidence.ts",
    "../src/lib/agentApplyStatus.ts",
    "../src/services/formGapService.ts",
    "../src/services/emailApplyService.ts",
  ]) {
    const src = read(rel).replace(/^\s*(\*|\/\/|\/\*).*$/gm, ""); // buang baris komentar dulu supaya komentar tidak memicu regex
    assert.doesNotMatch(src, /\.(insert|upsert|delete)\(|\.update\(\{/, `${rel} tidak boleh menulis`); // tidak ada insert, upsert, delete, atau update
    assert.doesNotMatch(src, /\.upload\(|\.remove\(|\.move\(|\.copy\(/, `${rel} tidak boleh menulis ke Storage`); // tidak ada upload, remove, move, atau copy ke Storage
  }
  // lib murni: hanya mengimpor formGaps.ts, formQuestions.ts, consentAutoCheck.ts (UAT-058), dan uploadRestriction.ts (UAT-027; tanpa impor)
  const imports = [...read("../src/lib/agentEvidence.ts").matchAll(/^\s*import\s.*$/gm)].map((m) => m[0]); // ambil semua baris import di lib agentEvidence
  assert.deepEqual(imports, [ // lib murni: hanya boleh mengimpor empat modul ini
    'import { newestRow } from "./formGaps.ts";',
    'import { isAutoCheckedConsentQuestion } from "./consentAutoCheck.ts";',
    'import { parseQuestions, type PendingQuestion } from "./formQuestions.ts";',
    'import { isUploadRestrictionText } from "./uploadRestriction.ts";',
  ]);
});

// Yang dijamin: Lamaran Saya menampilkan bukti pengiriman untuk lamaran terkirim, bukti agen untuk lainnya, dan penjelasan hasil.
test("Lamaran Saya: bukti pengiriman untuk lamaran terkirim, bukti dari agen untuk lainnya, penjelasan hasil menggantikan teks berhenti sebelum kirim", () => {
  const src = read("../src/routes/applications.tsx"); // baca source halaman
  assert.match(src, /import AgentEvidence from "@\/components\/AgentEvidence"/); // mengimpor komponen bukti
  assert.match(src, /const selectedSent = selectedOutcome\?\.tone === "sent";/); // penanda lamaran terkirim
  assert.match(src, /\{selectedManualSent \? "Ditandai terkirim manual" : selectedSent \? "Bukti pengiriman" : selectedStale \? selectedStale\.label : "Bukti dari agen"\}/); // judul blok bukti sesuai keadaan
  assert.match(src, /<AgentEvidence screenshots=\{selectedFacts\.screenshots\} filledFields=\{selectedFacts\.filled_fields\} loggedAt=\{selectedFacts\.logged_at\} \/>/); // komponen bukti menerima data dari fakta terpilih
  // blok bukti hanya bila lamaran punya percobaan agen yang terbaca
  assert.match(src, /\{selectedFacts && \(selectedSent \|\| hasAgentEvidence\(selectedFacts\)\) && \(/); // blok bukti hanya bila ada percobaan terbaca
  // penjelasan hasil (belum terkonfirmasi, ditolak formulir, terisi sebagian) tampil dan teks lama hanya bila tidak ada
  const detail = src.slice(src.indexOf("{selectedIssue && ("), src.indexOf("{selectedGaps && (")); // ambil bagian penjelasan hasil
  assert.match(detail, /\{selectedIssue\.label\}/); // label masalah ditampilkan
  assert.match(detail, /\{selectedIssue\.hint\}/); // petunjuk masalah ditampilkan
  assert.match(detail, /\{!selectedIssue && !selectedAwaitingCode && !selectedManualState && <p/); // teks lama hanya bila tidak ada masalah
  assert.match(detail, /berhenti sebelum tombol kirim/); // teks berhenti sebelum kirim masih ada
  // log dibaca untuk semua lamaran supaya bukti pengiriman juga ada di kolom Terkirim
  assert.match(src, /setAgentFacts\(facts\)/); // log dibaca untuk semua lamaran
});

// Yang dijamin: halaman Persetujuan dan Lamaran Saya tidak menulis ke antrean atau log (hanya membaca).
test("approvals dan Lamaran Saya tidak menulis ke automation_queue atau application_logs", () => {
  for (const rel of ["../src/routes/approvals.tsx", "../src/routes/applications.tsx", "../src/components/AgentEvidence.tsx", "../src/components/AgentApplyStatus.tsx"]) { // halaman dan komponen tampilan
    const src = read(rel); // baca source
    assert.doesNotMatch(src, /from\("(automation_queue|application_logs)"\)/, rel); // tidak ada akses langsung ke tabel antrean atau log
  }
  for (const rel of ["../src/services/emailApplyService.ts", "../src/services/formGapService.ts"]) { // service yang boleh membaca
    const src = read(rel);
    assert.doesNotMatch(src, /from\("(automation_queue|application_logs)"\)\s*\.(insert|update|upsert|delete)/, rel); // boleh membaca tetapi tidak boleh menulis
  }
});

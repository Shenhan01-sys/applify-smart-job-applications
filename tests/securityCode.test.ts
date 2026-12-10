// Menguji src/lib/securityCode.ts (normalisasi dan validasi kode keamanan, hitung mundur, pesan galat, penentu agen menunggu kode)
// serta agentEvidence.ts, agentApplyStatus.ts, dan teks sumber komponen AgentSecurityCode, halaman Persetujuan, dan Lamaran Saya.
// Jenis: unit murni dan pembaca teks (readFileSync + regex). Padanan Laravel: PHPUnit untuk validator kode OTP dan assertStringContainsString untuk Blade.
import { readFileSync } from "node:fs";  // pembaca file sumber
import { test } from "node:test";  // tes dari node:test
import assert from "node:assert/strict";  // assert mode strict
import {  // daftar dari modul kode keamanan
  AGENT_POLL_MS,  // jeda baca saat agen bekerja
  CODE_CHARS_MESSAGE,  // pesan karakter tidak sah
  CODE_EMPTY_MESSAGE,  // pesan kode kosong
  CODE_POLL_MS,  // jeda baca saat menunggu kode
  CODE_RANGE_MESSAGE,  // pesan panjang tidak sesuai
  MAX_WAIT_SECONDS,  // batas tunggu dalam detik
  awaitingCodeState,  // keadaan agen menunggu kode
  codeAccepted,  // penentu kode diterima
  codePlaceholder,  // teks petunjuk isian
  describeSecurityCodeError,  // pembaca galat dari API
  formatCountdown,  // pemformat hitung mundur
  isCodeTimeout,  // penentu kode kedaluwarsa
  normaliseCode,  // pembersih kode
  pollIntervalMs,  // penentu jeda baca
  securityCodeErrorMessage,  // pesan galat dari status
  validCodeLength,  // penentu panjang kode
  validateCode,  // validator kode
} from "../src/lib/securityCode.ts";  // sumber modul
import { agentLogFacts } from "../src/lib/agentEvidence.ts";  // pembaca fakta log agen
import { describeAgentApply, describeLogOutcome, isAgentApplyActive } from "../src/lib/agentApplyStatus.ts";  // tampilan status agen dari log

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");  // baca file relatif terhadap tes ini

const NOW = Date.parse("2026-11-23T10:00:00Z");  // waktu patokan
const inSeconds = (s: number) => new Date(NOW + s * 1000).toISOString();  // penunjuk waktu dalam detik dari patokan

// Normalisasi: spasi dan tanda hubung dibuang, huruf besar kecil dipertahankan.
test("normaliseCode: spasi dan tanda hubung dibuang, huruf besar kecil dibiarkan, bukan teks jadi kosong", () => {
  assert.equal(normaliseCode("  ab12 CD34  "), "ab12CD34");  // spasi di tepi dan tengah dibuang
  assert.equal(normaliseCode("AB12-CD34"), "AB12CD34");  // tanda hubung dibuang
  assert.equal(normaliseCode("AB12–CD34−EF"), "AB12CD34EF");  // tanda hubung unicode dibuang
  assert.equal(normaliseCode("a b​c\td\n"), "abcd");  // karakter tak terlihat dibuang
  assert.equal(normaliseCode("aBcD"), "aBcD");  // huruf besar kecil tetap
  for (const bad of [null, undefined, 12345678, {}, []]) assert.equal(normaliseCode(bad), "");  // masukan bukan string menghasilkan kosong
});

// Validasi kode: empat sampai dua belas huruf atau angka.
test("validateCode: 4 sampai 12 huruf atau angka", () => {
  assert.deepEqual(validateCode("Ab12Cd34"), { ok: true, code: "Ab12Cd34", message: "" });  // kode sah dikembalikan
  assert.equal(validateCode("1234").ok, true);  // empat karakter sah
  assert.equal(validateCode("123456789012").ok, true);  // dua belas karakter sah
  assert.deepEqual(validateCode("123"), { ok: false, code: "123", message: CODE_RANGE_MESSAGE });  // tiga karakter ditolak
  assert.equal(validateCode("1234567890123").message, CODE_RANGE_MESSAGE);  // tiga belas karakter ditolak
  assert.equal(validateCode("").message, CODE_EMPTY_MESSAGE);  // kosong ditolak
  assert.equal(validateCode("  - ").message, CODE_EMPTY_MESSAGE);  // hanya pemisah ditolak
  assert.equal(validateCode(null).ok, false);  // null ditolak
  assert.equal(validateCode("ab#12345").message, CODE_CHARS_MESSAGE);  // simbol ditolak
  assert.equal(validateCode("ab_12345").message, CODE_CHARS_MESSAGE);  // garis bawah ditolak
  assert.equal(validateCode("kodeé123").ok, false);  // huruf beraksen ditolak
  // spasi dan tanda hubung dari salinan email tidak dihitung
  assert.deepEqual(validateCode("ab12 cd34"), { ok: true, code: "ab12cd34", message: "" });  // spasi dan tanda hubung tidak dihitung
  assert.equal(CODE_RANGE_MESSAGE, "Kode harus 4 sampai 12 huruf atau angka.");  // pesan rentang baku
});

// Panjang yang diketahui harus tepat, panjang tak masuk akal diabaikan.
test("validateCode: panjang yang diketahui harus tepat; panjang tidak masuk akal diabaikan", () => {
  assert.equal(validateCode("12345678", 8).ok, true);  // delapan karakter sah
  assert.deepEqual(validateCode("1234567", 8), { ok: false, code: "1234567", message: "Kode harus 8 karakter." });  // tujuh karakter ditolak
  assert.equal(validateCode("123456789", 8).message, "Kode harus 8 karakter.");  // sembilan karakter ditolak
  assert.equal(validateCode("123456", 6).ok, true);  // enam karakter sah
  // null, 0, 3, 13, pecahan, bukan angka: panjang tidak diketahui, aturan 4..12 yang berlaku
  for (const len of [null, undefined, 0, 3, 13, 6.5, NaN, "8" as unknown as number]) {  // panjang tak dikenal diperlakukan tidak diketahui
    assert.equal(validateCode("123456", len).ok, true, String(len));  // kode sah untuk semua panjang tak dikenal
  }
  assert.equal(validCodeLength(8), 8);  // panjang delapan dikenali
  assert.equal(validCodeLength(4), 4);  // panjang empat dikenali
  assert.equal(validCodeLength(12), 12);  // panjang dua belas dikenali
  assert.equal(validCodeLength(13), null);  // panjang tiga belas tidak dikenali
  assert.equal(validCodeLength("8"), null);  // string tidak dikenali
  assert.equal(codePlaceholder(8), "8 karakter");  // teks isian untuk panjang delapan
  assert.equal(codePlaceholder(null), "Kode dari email");  // teks isian umum
  assert.equal(codePlaceholder(99), "Kode dari email");  // panjang aneh memakai teks umum
});

// Menunggu kode hanya bila log terbaru awaiting_code, tugas berjalan, dan waktu belum lewat.
test("awaitingCodeState: menunggu hanya bila log terbaru awaiting_code, batas waktu di depan, tugas belum selesai", () => {
  const base = { status: "processing", log_status: "awaiting_code", awaiting_until: inSeconds(90), code_length: 8 };  // data dasar menunggu kode
  assert.deepEqual(awaitingCodeState(base, NOW), { waiting: true, secondsLeft: 90, codeLength: 8 });  // menunggu dengan sisa detik
  // status antrean belum diketahui (halaman Lamaran Saya hanya punya log)
  assert.equal(awaitingCodeState({ log_status: "awaiting_code", awaiting_until: inSeconds(5) }, NOW).waiting, true);  // status antrean belum diketahui
  // detik dibulatkan ke atas, jadi 0,4 detik tersisa masih tampil 1 detik
  assert.equal(awaitingCodeState({ ...base, awaiting_until: new Date(NOW + 400).toISOString() }, NOW).secondsLeft, 1);  // detik dibulatkan ke atas
  // panjang kode tidak diketahui
  assert.equal(awaitingCodeState({ ...base, code_length: null }, NOW).codeLength, null);  // panjang kode tidak diketahui
  assert.equal(awaitingCodeState({ ...base, code_length: 40 }, NOW).codeLength, null);  // panjang kode tidak masuk akal
  // waktunya sudah lewat (tepat sekarang juga lewat)
  assert.deepEqual(awaitingCodeState({ ...base, awaiting_until: inSeconds(0) }, NOW), { waiting: false, secondsLeft: 0, codeLength: null });  // waktu sudah lewat
  assert.equal(awaitingCodeState({ ...base, awaiting_until: inSeconds(-30) }, NOW).waiting, false);  // tepat sekarang juga lewat
  // log terbaru bukan awaiting_code
  for (const log_status of ["ready", "success", "incomplete", "submit_unverified", "", null, undefined]) {  // log terbaru bukan awaiting_code
    assert.equal(awaitingCodeState({ ...base, log_status }, NOW).waiting, false, String(log_status));  // tidak menunggu
  }
  // tugas antrean sudah selesai, gagal, atau menunggu giliran lagi
  for (const status of ["completed", "failed", "pending", "cancelled"]) {  // tugas sudah selesai atau menunggu giliran
    assert.equal(awaitingCodeState({ ...base, status }, NOW).waiting, false, status);  // tidak menunggu
  }
  // tanggal rusak atau hilang tidak pernah menjadi "menunggu"
  for (const awaiting_until of [null, undefined, "", "bukan tanggal"]) {  // tanggal rusak atau hilang
    assert.equal(awaitingCodeState({ ...base, awaiting_until }, NOW).waiting, false, String(awaiting_until));  // tidak menunggu
  }
  assert.equal(awaitingCodeState(null, NOW).waiting, false);  // data kosong
  assert.equal(awaitingCodeState(undefined, NOW).waiting, false);  // data tidak ada
  assert.equal(awaitingCodeState(base, NaN).waiting, false);  // patokan waktu rusak
  // tanggal yang terlalu jauh dipotong
  assert.equal(awaitingCodeState({ ...base, awaiting_until: inSeconds(86400) }, NOW).secondsLeft, MAX_WAIT_SECONDS);  // tanggal terlalu jauh dipotong
});

// Kode kedaluwarsa hanya untuk log ready dengan alasan code_timeout.
test("isCodeTimeout: hanya log ready dengan reason code_timeout", () => {
  assert.equal(isCodeTimeout({ log_status: "ready", reason: "code_timeout" }), true);  // ready dengan code_timeout benar
  assert.equal(isCodeTimeout({ log_status: "incomplete", reason: "code_timeout" }), false);  // incomplete salah
  assert.equal(isCodeTimeout({ log_status: "ready", reason: "timeout" }), false);  // alasan lain salah
  assert.equal(isCodeTimeout({ log_status: "ready" }), false);  // tanpa alasan salah
  // 3 kode ditolak situs: belum terkirim, sama-sama bisa dijalankan ulang.
  assert.equal(isCodeTimeout({ log_status: "ready", reason: "code_rejected" }), true);  // kode ditolak tiga kali bukan kedaluwarsa
  assert.equal(isCodeTimeout(null), false);  // null salah
  assert.equal(isCodeTimeout(undefined), false);  // undefined salah
});

// Jeda baca: lima detik bila ada agen menunggu kode, selain itu lima belas detik.
test("pollIntervalMs: 5 detik bila ada agen menunggu kode, selain itu 15 detik", () => {
  const waiting = { status: "processing", log_status: "awaiting_code", awaiting_until: inSeconds(60) };  // baris menunggu kode
  const working = { status: "processing" };  // baris bekerja
  assert.equal(CODE_POLL_MS, 5000);  // jeda menunggu lima detik
  assert.equal(AGENT_POLL_MS, 15000);  // jeda biasa lima belas detik
  assert.equal(pollIntervalMs([working, waiting], NOW), 5000);  // ada yang menunggu memakai jeda cepat
  assert.equal(pollIntervalMs([working], NOW), 15000);  // hanya bekerja memakai jeda biasa
  assert.equal(pollIntervalMs([], NOW), 15000);  // daftar kosong memakai jeda biasa
  assert.equal(pollIntervalMs([{ ...waiting, awaiting_until: inSeconds(-1) }], NOW), 15000);  // menunggu yang sudah lewat memakai jeda biasa
});

// Hitung mundur berbentuk mm:ss dan tidak pernah negatif.
test("formatCountdown: mm:ss, tidak pernah negatif", () => {
  assert.equal(formatCountdown(600), "10:00");  // sepuluh menit
  assert.equal(formatCountdown(599), "09:59");  // satu detik kurang dari sepuluh menit
  assert.equal(formatCountdown(61), "01:01");  // satu menit satu detik
  assert.equal(formatCountdown(5), "00:05");  // lima detik
  assert.equal(formatCountdown(0), "00:00");  // nol
  assert.equal(formatCountdown(-4), "00:00");  // negatif menjadi nol
  assert.equal(formatCountdown(NaN), "00:00");  // NaN menjadi nol
  assert.equal(formatCountdown(59.9), "00:59");  // pecahan dibulatkan ke bawah
});

// Satu pesan Indonesia singkat untuk tiap kegagalan pengiriman kode.
test("securityCodeErrorMessage: satu pesan Indonesia singkat untuk tiap status dari backend", () => {
  assert.equal(securityCodeErrorMessage(409, "agent_not_waiting"), "Agen sudah tidak menunggu kode. Bila lamaran belum terkirim, jalankan agen lagi untuk meminta kode baru.");  // agen tidak menunggu
  assert.equal(securityCodeErrorMessage(429, "too_many_codes"), "Batas 3 kode untuk percobaan ini sudah tercapai.");  // terlalu banyak kode
  assert.equal(securityCodeErrorMessage(503, "feature_unavailable"), "Fitur kode keamanan belum aktif di server.");  // fitur tidak tersedia
  assert.equal(securityCodeErrorMessage(400, "invalid_code"), "Kode harus 4 sampai 12 huruf atau angka.");  // kode tidak valid
  assert.match(securityCodeErrorMessage(400, "invalid_job"), /Muat ulang halaman/);  // lowongan tidak valid meminta muat ulang
  assert.match(securityCodeErrorMessage(401), /Masuk lagi/);  // belum masuk meminta masuk lagi
  assert.match(securityCodeErrorMessage(404), /tidak ditemukan/);  // tidak ditemukan
  assert.match(securityCodeErrorMessage(429, "rate_limited"), /Terlalu sering/);  // dibatasi laju
  assert.match(securityCodeErrorMessage(500), /belum bisa dikirim/);  // galat server
  assert.match(securityCodeErrorMessage(502), /belum bisa dikirim/);  // galat gateway
  assert.match(securityCodeErrorMessage(undefined), /Server belum bisa dihubungi/);  // tanpa status
  const all = [400, 401, 404, 409, 429, 500, 503, undefined].map((s) => securityCodeErrorMessage(s as number | undefined, "x"));  // semua pesan
  for (const msg of all) {  // tiap pesan
    assert.ok(msg.length > 0 && msg.length < 140, msg);  // tidak kosong dan singkat
    assert.doesNotMatch(msg, /—|!/, msg);  // tanpa tanda pisah panjang dan tanda seru
  }
});

// Membaca status dan kode galat dari ApiError.
test("describeSecurityCodeError: membaca status dan kode galat dari ApiError tanpa menampilkan teks server", () => {
  const err = (status: number, body: string) => Object.assign(new Error(body), { status });  // pembuat galat API tiruan
  assert.equal(describeSecurityCodeError(err(409, JSON.stringify({ error: "agent_not_waiting" }))), securityCodeErrorMessage(409));  // 409 agent_not_waiting
  assert.equal(describeSecurityCodeError(err(429, JSON.stringify({ error: "too_many_codes" }))), "Batas 3 kode untuk percobaan ini sudah tercapai.");  // 429 too_many_codes
  assert.equal(describeSecurityCodeError(err(400, JSON.stringify({ error: "invalid_job" }))), securityCodeErrorMessage(400, "invalid_job"));  // 400 invalid_code
  assert.equal(describeSecurityCodeError(err(503, "<html>maintenance</html>")), "Fitur kode keamanan belum aktif di server.");  // badan bukan JSON memakai pesan status
  // teks mentah dari server tidak ikut tampil
  assert.doesNotMatch(describeSecurityCodeError(err(500, "stack trace secret=abc")), /secret|stack/);  // teks mentah dari server tidak ikut tampil
  // bukan ApiError: galat jaringan
  assert.equal(describeSecurityCodeError(new TypeError("Failed to fetch")), securityCodeErrorMessage(undefined));  // galat jaringan memakai pesan umum
  assert.equal(describeSecurityCodeError(null), securityCodeErrorMessage(undefined));  // null memakai pesan umum
  assert.equal(describeSecurityCodeError(undefined), securityCodeErrorMessage(undefined));  // undefined memakai pesan umum
  assert.equal(describeSecurityCodeError("x"), securityCodeErrorMessage(undefined));  // string memakai pesan umum
});

// Kode diterima hanya dari accepted true.
test("codeAccepted: hanya { accepted: true }", () => {
  assert.equal(codeAccepted({ accepted: true }), true);  // accepted true benar
  for (const bad of [null, undefined, {}, { accepted: false }, { accepted: "true" }, true, "accepted", []]) assert.equal(codeAccepted(bad), false);  // nilai lain salah
});

// ---- log awaiting_code dan code_timeout dari worker -> fakta, label, dan polling ----

const AWAITING_LOG = {  // log awaiting_code contoh
  job_id: "job-1",  // lowongan contoh
  status: "awaiting_code",  // status menunggu kode
  created_at: "2026-11-23T10:00:00Z",  // waktu dibuat
  details: {  // rincian log
    queue_job_id: "q1",  // id tugas antrean
    approval_request_id: "ap1",  // id persetujuan
    awaiting_until: inSeconds(600),  // batas waktu menunggu
    code_length: 8,  // panjang kode
    submit_clicked: true,  // tombol kirim sudah ditekan
  },
};

// Fakta log awaiting_code membawa batas waktu dan panjang kode.
test("agentLogFacts: log awaiting_code membawa batas waktu dan panjang kode; log lain tidak membawa kuncinya", () => {
  const facts = agentLogFacts(AWAITING_LOG);  // fakta dari log contoh
  assert.equal(facts.log_status, "awaiting_code");  // status log
  assert.equal(facts.awaiting_until, inSeconds(600));  // batas waktu
  assert.equal(facts.code_length, 8);  // panjang kode
  // kode_length tidak masuk akal atau tanggal rusak: null, tidak melempar
  const bad = agentLogFacts({ ...AWAITING_LOG, details: { awaiting_until: "besok", code_length: "8" } });  // rincian rusak
  assert.equal(bad.awaiting_until, null);  // batas waktu null
  assert.equal(bad.code_length, null);  // panjang kode null
  assert.equal(agentLogFacts({ status: "awaiting_code" }).awaiting_until, null);  // tanpa rincian tetap null
  // log selain awaiting_code tidak membawa kunci itu sama sekali
  const ready = agentLogFacts({ status: "ready", created_at: "2026-11-23T10:00:00Z", details: { awaiting_until: inSeconds(600), code_length: 8 } });  // log ready
  assert.equal("awaiting_until" in ready, false);  // tidak membawa batas waktu
  assert.equal("code_length" in ready, false);  // tidak membawa panjang kode
});

// Tugas processing dengan log awaiting_code ditampilkan sebagai menunggu kode keamanan.
test("describeAgentApply: tugas processing dengan log awaiting_code = Menunggu kode keamanan (kuning), bukan sedang mengisi", () => {
  const facts = agentLogFacts(AWAITING_LOG);  // fakta dari log
  const row = { status: "processing", ...facts };  // baris tugas berjalan
  const now = Date.parse("2026-11-23T10:01:00Z");  // waktu patokan
  const v = describeAgentApply(row, now);  // tampilan dari baris
  assert.equal(v.label, "Menunggu kode keamanan");  // label menunggu kode
  assert.equal(v.tone, "waiting");  // nada menunggu
  assert.equal(v.suggestEmail, false);  // tidak menyarankan email
  assert.equal(v.hint, "Situs lowongan mengirim kode ke emailmu. Masukkan kodenya di bawah sebelum waktunya habis.");  // petunjuk menyebut kode dikirim ke email
  // waktunya sudah lewat tetapi log penutup belum ada: kembali ke teks tugas berjalan
  const late = describeAgentApply(row, Date.parse("2026-11-23T10:20:00Z"));  // waktu sudah lewat tanpa log penutup
  assert.equal(late.label, "Agen sedang mengisi formulir");  // kembali ke teks agen mengisi
  assert.equal(late.tone, "working");  // nada bekerja
  // log awaiting_code yang tertinggal pada tugas yang sudah selesai atau gagal tidak dipakai
  assert.notEqual(describeAgentApply({ ...row, status: "failed" }, now).label, "Menunggu kode keamanan");  // tugas gagal tidak menampilkan menunggu kode
  assert.notEqual(describeAgentApply({ ...row, status: "completed" }, now).label, "Menunggu kode keamanan");  // tugas selesai tidak menampilkan menunggu kode
  assert.equal(describeAgentApply({ ...row, status: "pending" }, now).label, "Menunggu agen");  // tugas pending memakai tampilan lain
  // describeLogOutcome sendiri tidak mengklaim hasil untuk awaiting_code
  assert.equal(describeLogOutcome(facts), null);  // hasil log sendiri tidak mengklaim apa pun
});

// Log ready dengan alasan code_timeout menjadi Perlu dicek.
test("describeLogOutcome: ready dengan reason code_timeout = Perlu dicek: kode tidak dimasukkan (bukan sekadar belum terkirim)", () => {
  const timeout = agentLogFacts({  // fakta dari log ready
    job_id: "job-1",  // lowongan contoh
    status: "ready",  // status ready
    created_at: "2026-11-23T10:10:00Z",  // waktu dibuat
    details: { reason: "code_timeout", queue_job_id: "q1", submit_clicked: true },  // rincian alasan code_timeout
  });
  const v = describeLogOutcome(timeout);  // tampilan hasil log
  assert.equal(v?.label, "Perlu dicek: kode tidak dimasukkan");  // label perlu dicek
  assert.equal(  // petunjuk dibandingkan teks baku
    v?.hint,  // petunjuk
    "Situs lowongan mengirim kode keamanan ke emailmu dan kodenya tidak sampai ke agen. Buka email, masukkan kode di halaman situs lowongan lalu kirim sendiri, atau jalankan agen lagi untuk meminta kode baru.",  // teks baku
  );
  assert.doesNotMatch(v?.hint ?? "", /belum terkirim/);  // tidak menyebut belum terkirim
  assert.equal(v?.tone, "manual");  // nada manual
  const row = describeAgentApply({ status: "completed", fields_filled: 6, ...timeout });  // tampilan dari baris tugas selesai
  assert.equal(row.label, "Perlu dicek: kode tidak dimasukkan");  // label sama
  assert.equal(isCodeTimeout(timeout), true);  // penentu kode kedaluwarsa benar
  // reason lain pada log ready tidak ikut
  assert.equal(describeLogOutcome({ log_status: "ready", reason: "timeout" }), null);  // alasan lain pada log ready tidak ikut
});

// Agen tetap aktif selama menunggu kode agar halaman terus memuat.
test("isAgentApplyActive: tetap aktif selama agen menunggu kode, supaya muat ulang berkala jalan", () => {
  const waiting = { status: "processing", ...agentLogFacts({ ...AWAITING_LOG, details: { ...AWAITING_LOG.details, awaiting_until: new Date(Date.now() + 600_000).toISOString() } }) };  // baris menunggu
  assert.equal(isAgentApplyActive(waiting), true);  // aktif
  // status antrean belum diketahui tetapi log menunggu kode: aktif
  assert.equal(isAgentApplyActive({ log_status: "awaiting_code", awaiting_until: new Date(Date.now() + 60_000).toISOString() }), true);  // status antrean belum diketahui tapi log menunggu
  assert.equal(isAgentApplyActive({ status: "completed", log_status: "awaiting_code", awaiting_until: new Date(Date.now() + 60_000).toISOString() }), false);  // tugas selesai dengan log lama tidak aktif
  assert.equal(isAgentApplyActive({ status: "completed", log_status: "ready", reason: "code_timeout" }), false);  // tugas selesai dengan batas waktu lewat tidak aktif
});

// ---- bentuk kode (tanpa DOM, jadi dijaga lewat sumbernya) ----

// Pustaka murni: tanpa impor, tanpa tanda seru dan tanda pisah panjang.
test("lib murni: securityCode.ts tanpa impor, tanpa tanda seru dan em dash di teks", () => {
  const src = read("../src/lib/securityCode.ts");  // baca sumber modul
  assert.deepEqual([...src.matchAll(/^\s*import\s.*$/gm)], []);  // tidak ada baris impor
  assert.doesNotMatch(src, /—/);  // tidak ada tanda pisah panjang
  assert.doesNotMatch(src.replace(/^\s*(\*|\/\/|\/\*).*$/gm, ""), /!["'`]/);  // tidak ada tanda seru di luar komentar
});

// Klien API mengirim kode lewat POST dan memetakan mode demo.
test("automationApi.submitSecurityCode: POST /api/agent/security-code dengan queue_job_id dan code, mode demo menerima", () => {
  const api = read("../src/services/automationApi.ts");  // baca sumber klien API
  assert.match(api, /async submitSecurityCode\(queueJobId: string, code: string\)/);  // fungsi pengirim kode
  assert.match(api, /\/api\/agent\/security-code/);  // rute pengiriman
  assert.match(api, /body: JSON\.stringify\(\{ queue_job_id: queueJobId, code \}\)/);  // badan memuat id tugas dan kode
  assert.match(api, /\(\) => \(\{ accepted: true \}\)/);  // mode demo menjawab diterima
  assert.match(api, /method: 'POST', headers: await getAuthHeaders\(\), body: JSON\.stringify\(\{ queue_job_id: queueJobId/);  // metode POST dengan header otorisasi
});

// Komponen AgentSecurityCode: judul, kolom satu isian dengan atribut aman, dan hitung mundur.
test("AgentSecurityCode: judul, penjelasan, kolom satu isian dengan atribut kode sekali pakai, tombol, hitung mundur", () => {
  const src = read("../src/components/AgentSecurityCode.tsx");  // baca sumber komponen
  const lib = read("../src/lib/securityCode.ts");  // baca sumber modul
  assert.match(lib, /export const SECURITY_CODE_HEADING = "Masukkan kode keamanan";/);  // judul bagian
  assert.match(lib, /Cek kotak masuk email yang kamu pakai di Applify \(juga folder Spam\)\. Kode hanya diteruskan ke agen untuk lamaran ini, tidak dibaca AI, dan dihapus setelah dipakai\./);  // penjelasan
  assert.match(lib, /export const SECURITY_CODE_SEND_LABEL = "Kirim kode ke agen";/);  // label tombol kirim
  assert.match(lib, /export const SECURITY_CODE_FORWARDED_TEXT = "Kode diteruskan\. Agen sedang mengirim lamaran\.";/);  // teks sudah diteruskan
  assert.match(lib, /export const CODE_RERUN_LABEL = "Jalankan agen lagi";/);  // label jalankan ulang
  // satu kolom teks, bukan kotak per karakter
  assert.equal([...src.matchAll(/<input\b/g)].length, 1);  // hanya satu input
  assert.match(src, /autoComplete="one-time-code"/);  // autocomplete kode sekali pakai
  assert.match(src, /inputMode="text"/);  // mode input teks
  assert.match(src, /spellCheck=\{false\}/);  // tanpa pemeriksa ejaan
  assert.match(src, /maxLength=\{CODE_MAX_LENGTH\}/);  // panjang maksimum
  assert.match(src, /autoCapitalize="none"/);  // tanpa kapital otomatis
  assert.doesNotMatch(src, /autoCapitalize="characters"/);  // tidak memaksa huruf kapital
  assert.doesNotMatch(src, /type="password"/);  // bukan kolom sandi
  assert.match(src, /htmlFor=\{inputId\}/);  // label terhubung ke input
  assert.match(src, /placeholder=\{codePlaceholder\(codeLength\)\}/);  // placeholder dari panjang kode
  assert.match(src, /role="timer"/);  // hitung mundur dengan role timer
  assert.match(src, /formatCountdown\(secondsLeft\)/);  // hitung mundur diformat
  assert.match(src, /disabled=\{busy \|\| !check\.ok\}/);  // tombol mati bila sibuk atau kode tidak sah
  assert.match(src, /automationApi\.submitSecurityCode\(queueJobId, check\.code\)/);  // mengirim lewat klien API
  assert.match(src, /describeSecurityCodeError\(err\)/);  // galat diterjemahkan
  assert.doesNotMatch(src, /—/);  // tidak ada tanda pisah panjang
});

// Kode tidak disimpan, tidak dicatat, dan dikosongkan sesudah dikirim.
test("AgentSecurityCode: kode tidak disimpan, tidak dicatat, dikosongkan sesudah diterima", () => {
  const noComments = (t: string) => t.replace(/^\s*(\*|\/\/|\/\*).*$/gm, "");  // pembuang komentar
  const src = noComments(read("../src/components/AgentSecurityCode.tsx"));  // sumber komponen tanpa komentar
  const api = read("../src/services/automationApi.ts");  // sumber klien API
  assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|document\.cookie|navigator\.clipboard/);  // tidak ada penyimpanan browser
  assert.doesNotMatch(src, /console\.(log|info|warn|error|debug)/);  // tidak ada console
  assert.doesNotMatch(src, /\b(track|analytics|posthog|gtag|sendBeacon)\b/i);  // tidak ada pelacak
  const submit = src.slice(src.indexOf("async function submit"), src.indexOf("// Tempelan dari email"));  // potongan fungsi submit
  assert.ok(submit.indexOf("submitSecurityCode") < submit.indexOf('setValue("")'), "kolom dikosongkan sesudah backend menerima");  // pengiriman dahulu baru pengosongan
  assert.match(submit, /setValue\(""\)/);  // kolom dikosongkan
  assert.match(submit, /onSent\(\)/);  // penanda terkirim dipanggil
  // galat tidak memuat kode: pesan hanya dari pemetaan status
  assert.doesNotMatch(submit, /err\.message|String\(err\)|\$\{err/);  // galat tidak memuat kode
  const method = api.slice(api.indexOf("async submitSecurityCode"), api.indexOf("async rejectApplication"));  // potongan metode API
  assert.doesNotMatch(method, /console\.|localStorage/);  // metode tidak mencatat kode
});

// Tombol Jalankan agen lagi hanya untuk kode kedaluwarsa tanpa pertanyaan.
test("AgentSecurityCode: tombol Jalankan agen lagi hanya untuk code_timeout tanpa pertanyaan, lewat rerunApproval", () => {
  const src = read("../src/components/AgentSecurityCode.tsx");  // baca sumber komponen
  assert.match(src, /isCodeTimeout\(row\) && questionsToAnswer\(row\)\.length === 0/);  // syarat kode kedaluwarsa tanpa pertanyaan
  assert.match(src, /await rerunApproval\(approvalId\)/);  // memanggil jalankan ulang
  assert.match(src, /describeRerunError\(err\)/);  // galat jalankan ulang diterjemahkan
  assert.match(src, /onRerun\(approvalId\)/);  // memberi tahu induk
  // tombol rerun tidak muncul saat tugas berjalan
  assert.match(src, /if \(active\) return rerunStarted/);  // tidak muncul saat tugas berjalan
});

// Halaman Persetujuan: kolom kode di bawah status agen dan di atas pertanyaan dan panel email.
test("Persetujuan: kolom kode tampil di bawah status agen dan di atas pertanyaan; polling 5 detik saat menunggu kode", () => {
  const page = read("../src/routes/approvals.tsx");  // baca sumber halaman
  const status = page.indexOf("<AgentApplyStatus row={emailData.agent[request.id]}");  // posisi status agen
  const code = page.indexOf("<AgentSecurityCode approvalId={request.id} row={emailData.agent[request.id]} onRerun={handleAgentRerun} onCodeSent={handleCodeSent} />");  // posisi kolom kode
  const questions = page.indexOf("<AgentQuestions");  // posisi pertanyaan agen
  const email = page.indexOf("<EmailApplyPanel");  // posisi panel email
  assert.ok(status > 0 && code > status && questions > code && email > questions);  // urutan yang diharapkan
  assert.match(page, /\{approved && !expired && !isSent && \(\s*<AgentSecurityCode/);  // kolom hanya untuk persetujuan aktif yang belum terkirim
  assert.match(page, /pollIntervalMs\(agentRows\) === CODE_POLL_MS/);  // jeda cepat saat menunggu kode
  // UAT-024: jeda dihitung lib/approvalsRefresh.ts (5 detik saat menunggu kode atau di jendela cepat, selain itu 15 detik).
  assert.match(page, /nextRefreshDelayMs\(\{ awaitingCode: awaitingCodeRef\.current, burst: Date\.now\(\) < burstUntil\.current \}\)/);  // jeda dari fungsi penyegaran
  assert.match(read("../src/lib/approvalsRefresh.ts"), /input\.awaitingCode \|\| input\.burst \? CODE_POLL_MS : AGENT_POLL_MS/);  // jeda cepat memakai status menunggu kode
  assert.doesNotMatch(page, /15_000/);  // tidak ada jeda tetap lima belas detik
  // sesudah kode diterima: baca status agen sekarang juga
  assert.match(page, /const handleCodeSent = \(\) => \{[\s\S]*loadEmailApplyData\(history\)\.then\(applyLoadedData\)/);  // sesudah kode diterima status agen dibaca ulang
});

// Id tugas antrean ikut di baris status agen supaya kode terkirim ke tugas yang benar.
test("layanan: id tugas antrean ikut di baris status agen supaya kode bisa dikirim ke tugas yang benar", () => {
  const svc = read("../src/services/emailApplyService.ts");  // baca sumber layanan
  // baris status dibuat di lib/agentApplyRows.ts (satu id tugas per persetujuan); layanan memakainya
  assert.match(read("../src/lib/agentApplyRows.ts"), /queue_job_id: String\(row\.id\)/);  // baris status membawa id tugas
  assert.match(svc, /buildAgentApplyRows\(queueRows, workerLogs, extensionLogs\)/);  // layanan memakai pembentuk baris
  // select log tidak berubah dan tetap hanya membaca
  assert.match(svc, /\.select\("status, details, created_at"\)\s*\.eq\("action", "apply"\)/);  // pemilihan log tidak berubah dan hanya membaca
});

// Lamaran Saya menampilkan satu baris tautan ke Persetujuan saat agen menunggu kode.
test("Lamaran Saya: satu baris tautan ke Persetujuan saat agen menunggu kode, teks berhenti sebelum kirim disembunyikan", () => {
  const src = read("../src/routes/applications.tsx");  // baca sumber halaman
  assert.match(src, /import \{ awaitingCodeState \} from "@\/lib\/securityCode";/);  // mengimpor penentu menunggu kode
  assert.match(src, /const selectedAwaitingCode = awaitingCodeState\(selectedFacts\)\.waiting;/);  // menentukan keadaan menunggu untuk lamaran terpilih
  assert.match(src, /Agen menunggu kode keamanan dari emailmu\. Masukkan di halaman\{" "\}\s*<Link to="\/approvals"[^>]*>Persetujuan<\/Link>\./);  // teks tautan
  assert.match(src, /\{selectedAwaitingCode && approvalLive && \(\s*<p data-testid="agent-code-link"/);  // tautan hanya bila persetujuan berlaku
  assert.match(src, /\{!selectedIssue && !selectedAwaitingCode && !selectedManualState && <p/);  // baris lain disembunyikan saat menunggu kode
});

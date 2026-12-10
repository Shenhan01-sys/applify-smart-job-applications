// TES penerjemah galat API menjadi pesan Indonesia untuk pengguna (describeApiError, parseApiError, ApiError).
// Menguji: src/lib/apiErrors.ts; membaca teks automationApi.ts, useAutomation.ts, ApprovalReviewModal.tsx, linkedin-session.tsx dan kode backend.
// Jenis: unit + pembacaan teks (regex). Cara jalan: `node --test tests/apiErrors.test.ts`.
// Konsep: backend mengirim JSON {error, code}; frontend memilih pesan dari `code` dan status HTTP, bukan menempelkan teks server mentah.
// Padanan Laravel: tes Handler::render() yang memetakan exception ke pesan JSON; objek ApiError buatan menggantikan Http::fake().
import { test } from "node:test"; // `test` = satu kasus uji node:test
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes yang membaca source
// ApiError = galat HTTP dengan status dan header Retry-After; describeApiError = teks pengguna; parseApiError = urai badan JSON.
import { ApiError, describeApiError, parseApiError } from "../src/lib/apiErrors.ts";

// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
// Pembantu: objek menjadi string JSON (badan respons palsu).
const body = (o: unknown) => JSON.stringify(o);

// Yang dijamin: kuota habis (429) menampilkan hitungan terpakai dan tidak menyuruh membeli paket.
test("429 quota_exhausted: pesan kuota habis dengan hitungan terpakai dari field quota", () => {
  const err = new ApiError(429, body({ success: false, error: "Kuota bulanan habis", code: "quota_exhausted", quota: { quota: 10, used: 10, remaining: 0, allowed: false } })); // galat 429 dengan badan kuota 10 dari 10
  const msg = describeApiError(err, "Gagal membuat surat.");
  assert.match(msg, /Kuota draf AI bulan ini sudah habis/); // menyebut kuota draf bulan ini habis
  assert.match(msg, /10 dari 10 terpakai/); // menyebut hitungan terpakai
  // langganan disembunyikan dari UAT: pesan menjelaskan reset bulan depan, bukan menyuruh membeli paket
  assert.match(msg, /direset bulan depan/); // menjelaskan reset bulan depan
  assert.doesNotMatch(msg, /Pro|paket|upgrade/i); // tidak menyebut Pro, paket, atau upgrade
});

// Yang dijamin: kuota habis tanpa field quota tetap menghasilkan pesan jelas.
test("429 quota_exhausted tanpa field quota tetap menghasilkan pesan yang jelas", () => {
  const msg = describeApiError(new ApiError(429, body({ success: false, error: "x", code: "quota_exhausted" })));
  assert.match(msg, /sudah habis\./); // pesan berakhir "sudah habis."
  assert.doesNotMatch(msg, /undefined|NaN/); // tidak ada undefined atau NaN
});

// Yang dijamin: batas laju (429 rate_limited) menyebut waktu tunggu dari body, header Retry-After, atau teks bawaan.
test("429 rate_limited: menyebut waktu tunggu dari retryAfterSec, dari header Retry-After, atau bawaan", () => {
  const fromBody = describeApiError(new ApiError(429, body({ success: false, error: "x", code: "rate_limited", retryAfterSec: 42 }))); // waktu tunggu 42 detik dari badan
  assert.match(fromBody, /Terlalu banyak permintaan AI/);
  assert.match(fromBody, /42 detik/); // menyebut 42 detik
  const fromHeader = describeApiError(new ApiError(429, body({ success: false, error: "x", code: "rate_limited" }), 30)); // waktu tunggu dari header (argumen ketiga ApiError)
  assert.match(fromHeader, /30 detik/);
  const minutes = describeApiError(new ApiError(429, body({ code: "rate_limited", retryAfterSec: 600 }))); // 600 detik ditulis sebagai menit
  assert.match(minutes, /10 menit/);
  const none = describeApiError(new ApiError(429, body({ code: "rate_limited" }))); // tanpa waktu tunggu
  assert.match(none, /beberapa saat lagi/); // teks bawaan "beberapa saat lagi"
  // kuota habis dan batas laju harus terbaca berbeda
  assert.notEqual(fromBody, describeApiError(new ApiError(429, body({ code: "quota_exhausted" })))); // pesan batas laju berbeda dari pesan kuota habis
});

// Yang dijamin: gagal memeriksa kuota atau batas laju (503) ditolak demi keamanan, bukan "gagal" biasa.
test("503 quota_check_failed dan rate_limit_check_failed: ditolak demi keamanan, bukan 'gagal' biasa", () => {
  const q = describeApiError(new ApiError(503, body({ success: false, error: "x", code: "quota_check_failed" }))); // kode quota_check_failed
  const r = describeApiError(new ApiError(503, body({ success: false, error: "x", code: "rate_limit_check_failed" }))); // kode rate_limit_check_failed
  assert.match(q, /Kuota AI tidak dapat diperiksa/);
  assert.match(r, /Batas permintaan AI tidak dapat diperiksa/);
  assert.notEqual(q, r); // dua pesan berbeda
});

// Yang dijamin: 401 meminta pengguna masuk lagi.
test("401: meminta masuk lagi", () => {
  const msg = describeApiError(new ApiError(401, body({ success: false, error: "Unauthorized" })), "Gagal");
  assert.match(msg, /masuk lagi/i); // menyebut masuk lagi
});

// Yang dijamin: galat sesi jujur tanpa istilah teknis; sesi yang tak bisa didekripsi meminta impor ulang.
test("sesi: 503 session_encryption_not_configured jujur tanpa istilah teknis; 422 session_undecryptable meminta impor ulang", () => {
  const cfg = describeApiError(new ApiError(503, body({ error: "SESSION_ENCRYPTION_KEY belum diisi", code: "session_encryption_not_configured" })), "Gagal mengimpor"); // kunci enkripsi sesi belum dikonfigurasi di server
  assert.match(cfg, /belum tersedia untuk sementara/);
  assert.match(cfg, /bukan kesalahan pada cookie/);
  assert.doesNotMatch(cfg, /administrator|SESSION_ENCRYPTION_KEY|konfigurasi/i); // nama variabel env tidak bocor
  const dec = describeApiError(new ApiError(422, body({ error: "x", code: "session_undecryptable" })), "Gagal memverifikasi"); // cookie tersimpan tak bisa dibuka (422)
  assert.match(dec, /tidak dapat dibaca/);
  assert.match(dec, /Impor ulang/); // meminta impor ulang
  assert.notEqual(cfg, dec);
});

// Yang dijamin: approval_required (403) dijelaskan dengan bahasa sendiri tanpa menempelkan teks server.
test("approval_required (403) menjelaskan dengan bahasa sendiri, tanpa menempelkan teks server", () => {
  const msg = describeApiError(new ApiError(403, body({ error: "approval request has expired", code: "approval_required" })));
  assert.match(msg, /kedaluwarsa/); // menyebut kedaluwarsa
  assert.doesNotMatch(msg, /approval request has expired|approval_required/); // teks server dan kode tidak ikut tampil
});

// Yang dijamin: Gmail belum disiapkan menghasilkan pesan "Kirim lewat Gmail belum tersedia", dari kode maupun dari teks server lama.
test("503 Gmail belum disiapkan: pesan 'Kirim lewat Gmail belum tersedia', dari kode maupun dari teks server lama", () => {
  const byCode = describeApiError(new ApiError(503, body({ error: "x", code: "gmail_not_configured" })), "Gagal memulai koneksi Gmail."); // lewat kode gmail_not_configured
  assert.equal(byCode, "Kirim lewat Gmail belum tersedia."); // pesan persis
  const legacy = describeApiError(new ApiError(503, body({ error: "Gmail not configured (GOOGLE_CLIENT_ID missing)" })), "Gagal memulai koneksi Gmail."); // server lama tanpa kode, hanya teks Inggris
  assert.equal(legacy, "Kirim lewat Gmail belum tersedia."); // pesan sama
  assert.doesNotMatch(legacy, /GOOGLE_CLIENT_ID/); // nama variabel env tidak bocor
});

// Yang dijamin: galat tanpa kode memakai teks cadangan layar; pesan server tidak pernah tampil (hanya dicatat ke debug).
test("galat tanpa kode: teks cadangan layar; pesan server (bahasa Inggris atau nama pengaturan) tidak pernah ikut tampil", () => {
  const original = console.debug; // simpan console.debug asli
  const debugged: unknown[][] = []; // penampung panggilan debug
  console.debug = (...args: unknown[]) => { debugged.push(args); }; // mock: console.debug diganti perekam supaya tes bisa memastikan pesan server hanya masuk log
  try {
    assert.equal(describeApiError(new ApiError(400, body({ error: "boom GOOGLE_CLIENT_ID" })), "Gagal membuat surat"), "Gagal membuat surat"); // galat 400 memakai teks cadangan
    assert.equal(debugged.length, 1); // pesan server direkam sekali di debug
    assert.match(String(debugged[0][1]), /boom GOOGLE_CLIENT_ID/);
  } finally {
    console.debug = original; // kembalikan console.debug asli walau tes gagal (finally)
  }
  assert.match(describeApiError(new ApiError(500, body({ error: "boom" })), "Gagal membuat surat."), /^Gagal membuat surat\. Server sedang bermasalah/); // galat 500: cadangan ditambah "Server sedang bermasalah"
  assert.match(describeApiError(new ApiError(500, "<html>bad gateway</html>"), "Gagal membuat surat."), /^Gagal membuat surat\. Server sedang bermasalah/); // badan HTML dari gateway: perlakuan sama
  const offline = describeApiError(new TypeError("Failed to fetch"), "Gagal"); // TypeError dari fetch = jaringan putus
  assert.match(offline, /tidak dapat dihubungi/);
  assert.match(offline, /Periksa koneksi internetmu/); // saran periksa internet
  assert.equal(describeApiError(undefined, "Gagal"), "Gagal"); // undefined memakai teks cadangan
  assert.equal(describeApiError(null), "Terjadi kesalahan. Coba lagi."); // tanpa cadangan: teks umum
});

// Yang dijamin: 429 tanpa kode dikenali dari status; Error biasa berisi JSON (format lama) tetap terbaca.
test("429 tanpa kode dikenali dari status, dan Error biasa berisi JSON (kode lama) tetap terbaca", () => {
  assert.match(describeApiError(new ApiError(429, "slow down", 12)), /12 detik/); // 429 dengan Retry-After 12
  const plain = new Error(body({ success: false, error: "x", code: "quota_exhausted", quota: { quota: 5, used: 5 } })); // Error biasa yang isi pesannya JSON
  assert.match(describeApiError(plain), /5 dari 5 terpakai/); // hitungan terpakai terbaca
});

// Yang dijamin: ApiError membawa status dan header; pesan tetap teks respons agar parser lama jalan.
test("parseApiError: ApiError membawa status dan header; pesan tetap teks respons agar parser lama jalan", () => {
  const e = new ApiError(429, body({ code: "rate_limited", retryAfterSec: 9 }), 9);
  assert.equal(e.message, body({ code: "rate_limited", retryAfterSec: 9 })); // message sama dengan badan respons
  assert.deepEqual(parseApiError(e), { status: 429, code: "rate_limited", retryAfterSec: 9 }); // parseApiError menghasilkan status, kode, dan waktu tunggu
  assert.equal(e instanceof Error, true); // turunan Error
  assert.equal(e.name, "ApiError");
  // angka negatif atau teks bukan waktu tunggu
  assert.equal(parseApiError(new ApiError(429, body({ code: "rate_limited", retryAfterSec: -5 }))).retryAfterSec, undefined); // waktu tunggu negatif dibuang
});

// ---- kabel ----

// Yang dijamin: apiFetch melempar ApiError dengan status dan Retry-After; hook dan modal memakai describeApiError.
test("apiFetch melempar ApiError dengan status dan Retry-After; hook dan modal memakai describeApiError", () => {
  const api = read("../src/services/automationApi.ts");
  assert.match(api, /throw new ApiError\(res\.status, await res\.text\(\)/); // service melempar ApiError dengan status dan badan
  assert.match(api, /res\.headers\.get\('Retry-After'\)/); // service membaca header Retry-After
  const hooks = read("../src/hooks/useAutomation.ts");
  for (const text of ["Gagal membuat surat lamaran.", "Gagal menganalisis kecocokan lowongan.", "Gagal mengambil daftar skill dari lowongan.", "Gagal mengimpor sesi LinkedIn.", "Gagal memverifikasi sesi."]) { // lima pesan cadangan Indonesia
    assert.match(hooks, new RegExp(`describeApiError\\(error, '${text.replace(/\./g, "\\.")}'\\)`)); // setiap pesan lewat describeApiError
  }
  assert.doesNotMatch(hooks, /toast\.error\('Failed to (search jobs|generate cover letter|analyze job match|extract skills|import LinkedIn session|verify session|regenerate cover letter)'\)/); // toast Inggris lama sudah tidak ada
  const modal = read("../src/components/ApprovalReviewModal.tsx");
  assert.doesNotMatch(modal, /\$\{error\.message\}/); // modal tidak menempel error.message mentah
  assert.match(modal, /describeApiError\(error, 'Gagal menyetujui'\)/); // modal memakai describeApiError
});

// Yang dijamin: halaman sesi LinkedIn menampilkan galat konfigurasi dan tidak mengosongkan cookie yang gagal diimpor.
test("halaman sesi LinkedIn menampilkan galat konfigurasi di layar dan tidak mengosongkan cookie yang gagal diimpor", () => {
  const page = read("../src/routes/linkedin-session.tsx");
  assert.match(page, /sessionError &&/); // ada tampilan galat sesi
  assert.match(page, /const imported = await importSession\(parsed\.cookies\);\s*\n\s*if \(imported\) setCookiesText\(""\);/); // kolom cookie dikosongkan hanya bila impor berhasil
});

// Yang dijamin: channel_conflict (409) dijelaskan, tidak jatuh ke teks cadangan.
test("UX-P7-10: channel_conflict (409) dijelaskan, bukan jatuh ke teks cadangan layar", () => {
  const msg = describeApiError(new ApiError(409, body({ error: "Approval already has an active queue job", code: "channel_conflict" })), "Gagal menyetujui.");
  assert.match(msg, /sudah punya pengiriman yang sedang berjalan/); // sudah ada pengiriman berjalan
  assert.match(msg, /Jangan tekan Setujui dua kali/); // jangan tekan Setujui dua kali
  assert.doesNotMatch(msg, /Approval|queue|Gagal menyetujui/); // tanpa teks Inggris atau cadangan
});

// Yang dijamin: platform_limit_reached (429) menyebut batas per jam; Retry-After dipakai bila ada.
test("UX-P7-10: platform_limit_reached (429) menyebut batas per jam, bukan 'beberapa saat'; Retry-After dipakai bila ada", () => {
  const msg = describeApiError(new ApiError(429, body({ error: "Batas lamaran ke jobstreet sudah tercapai untuk saat ini.", code: "platform_limit_reached" })));
  assert.match(msg, /per jam/); // menyebut per jam
  assert.match(msg, /satu jam/);
  assert.match(msg, /situs lain/);
  assert.doesNotMatch(msg, /jobstreet|undefined|NaN/); // nama portal tidak bocor
  const withHeader = describeApiError(new ApiError(429, body({ code: "platform_limit_reached" }), 1800)); // dengan header 1800 detik
  assert.match(withHeader, /Coba lagi dalam 30 menit/); // ditulis 30 menit
  assert.notEqual(msg, describeApiError(new ApiError(429, body({ code: "rate_limited" })))); // berbeda dari pesan batas laju AI
});

// Yang dijamin: ai_consent_required (400) meminta pengguna mencentang persetujuan pemrosesan CV.
test("UX-P7-10: ai_consent_required (400) minta centang persetujuan CV", () => {
  assert.match(describeApiError(new ApiError(400, body({ success: false, code: "ai_consent_required", error: "x" }))), /Centang persetujuan pemrosesan CV/);
});

// Yang dijamin: 429 umum memakai detik dari Retry-After, atau saran tunggu yang tidak janggal.
test("UX-P7-10: 429 umum memakai detik dari Retry-After, atau saran tunggu yang tidak janggal", () => {
  assert.match(describeApiError(new ApiError(429, "slow down", 45)), /Terlalu banyak permintaan\. Coba lagi dalam 45 detik\./); // dengan header 45 detik
  const none = describeApiError(new ApiError(429, "slow down")); // tanpa header
  assert.match(none, /Terlalu banyak permintaan\. Tunggu beberapa saat lagi, lalu coba lagi\./);
  assert.doesNotMatch(none, /dalam beberapa saat lagi/); // tidak ada kalimat "dalam beberapa saat lagi"
  assert.doesNotMatch(describeApiError(new ApiError(429, body({ code: "rate_limited" }))), /dalam beberapa saat lagi/);
});

// Yang dijamin: kode galat memang dikirim backend (backend hanya dibaca, tidak diubah).
test("UX-P7-10: kode channel_conflict, platform_limit_reached, dan ai_consent_required memang dikirim backend (dibaca, tidak diubah)", () => {
  const guard = read("../../backend/services/queue-guard.ts"); // source penjaga antrean backend
  for (const c of ["channel_conflict", "platform_limit_reached"]) assert.match(guard, new RegExp(`'${c}'`)); // dua kode ada sebagai string
  assert.match(read("../../backend/api/routes/profile-import.ts"), /code: 'ai_consent_required'/); // route impor profil mengirim ai_consent_required
});

// Yang dijamin: kontrak backend yang dipakai pesan-pesan ini ada di kode backend.
test("kontrak backend yang dipakai pesan ini memang ada di kode backend (dibaca, tidak diubah)", () => {
  const ai = read("../../backend/api/routes/ai.ts"); // route AI backend
  assert.match(ai, /code: error\.code/); // route meneruskan kode galat
  assert.match(ai, /reply\.header\('Retry-After'/); // route mengirim header Retry-After
  const guard = read("../../backend/services/ai-guard.service.ts");
  for (const c of ["rate_limited", "quota_exhausted", "quota_check_failed", "rate_limit_check_failed"]) assert.match(guard, new RegExp(`'${c}'`)); // empat kode galat ada di layanan penjaga AI
  const sessions = read("../../backend/api/routes/sessions.ts");
  assert.match(sessions, /code: 'session_encryption_not_configured'/); // kode enkripsi sesi belum dikonfigurasi
  assert.match(sessions, /code: 'invalid_platform'/);
  assert.doesNotMatch(sessions, /app\.get\(\s*['"]\/:platform\/data['"]/); // tidak ada route GET yang membuka data sesi mentah
  assert.match(read("../../backend/services/session-crypto.ts"), /code = 'session_undecryptable'/);
});

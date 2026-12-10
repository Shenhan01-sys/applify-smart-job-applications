// Tes unit + pembaca-source untuk src/lib/authErrors.ts (describeAuthError, describeError, detectAuthProvider, recallAuthProvider, rememberAuthProvider, describeOAuthCallbackError) dan rute login serta auth.callback.
// Jalankan: node --test pada file tes ini. Tujuan: galat dari Supabase yang berbahasa Inggris selalu diubah menjadi pesan Indonesia yang menjelaskan cara memperbaiki, tanpa membocorkan teks mentah.
// Padanan Laravel: unit test lang/ translation untuk pesan validasi dan auth.failed, plus test handler Exception.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes yang membaca source
import {
  describeAuthError, // pembuat pesan galat login atau daftar
  describeError, // pembuat pesan galat umum
  detectAuthProvider, // pendeteksi penyedia OAuth dari teks galat
  recallAuthProvider, // ambil penyedia OAuth yang diingat
  rememberAuthProvider, // simpan penyedia OAuth sebelum berpindah halaman
} from "../src/lib/authErrors.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

const ENGLISH_LEAK = /invalid login|not confirmed|already registered|rate limit|failed to fetch|row-level|non-2xx/i; // regex kata Inggris yang tidak boleh bocor ke pesan

// Tes: galat masuk dan daftar Supabase menjadi pesan Indonesia yang menjelaskan cara memperbaiki.
test("galat masuk dan daftar Supabase menjadi pesan Indonesia yang menjelaskan cara memperbaiki", () => {
  const cases: Array<[unknown, RegExp]> = [ // daftar pasangan [galat, pola pesan yang diharapkan]
    [{ message: "Invalid login credentials", code: "invalid_credentials", status: 400 }, /Email atau kata sandi salah.*Lupa kata sandi/], // kredensial salah
    [{ message: "Email not confirmed", code: "email_not_confirmed" }, /Email belum diverifikasi.*folder spam/], // email belum diverifikasi
    [{ message: "User already registered", code: "user_already_exists" }, /sudah terdaftar/],
    [{ message: "Password should be at least 8 characters." }, /minimal 8 karakter dan berisi huruf serta angka/], // kata sandi terlalu pendek
    [{ message: "Password is known to be weak", code: "weak_password", status: 422 }, /minimal 8 karakter dan berisi huruf serta angka/],
    [{ message: "Unable to validate email address: invalid format" }, /Format email tidak valid/],
    [{ message: "email rate limit exceeded", code: "over_email_send_rate_limit", status: 429 }, /Tunggu beberapa menit/], // batas kirim email
    [{ message: "Signups not allowed for this instance" }, /Pendaftaran akun baru sedang ditutup/],
    [{ message: "Database error saving new user" }, /gangguan di server/], // kegagalan server saat membuat pengguna
    [{ message: "New password should be different from the old password.", code: "same_password" }, /harus berbeda/],
    [{ message: "Unsupported provider: provider is not enabled" }, /akun pihak ketiga belum diaktifkan/],
    [{ message: "access_denied", code: "access_denied" }, /Proses masuk dibatalkan/],
    [{ message: "Email link is invalid or has expired", code: "otp_expired" }, /kedaluwarsa/],
    [new TypeError("Failed to fetch"), /Tidak ada koneksi ke server/], // galat jaringan
  ];
  for (const [err, expected] of cases) { // tiap kasus: ubah menjadi pesan
    const msg = describeAuthError(err); // pesan sesuai harapan
    assert.match(msg, expected); // tidak ada kata Inggris yang bocor
    assert.doesNotMatch(msg, ENGLISH_LEAK);
  }
});

// Tes: galat auth tak dikenal memakai teks cadangan, bukan pesan Inggris mentah.
test("galat auth tak dikenal memakai teks cadangan, bukan pesan Inggris mentah", () => {
  assert.equal(describeAuthError({ message: "Something exotic broke" }, "Gagal masuk."), "Gagal masuk."); // galat tak dikenal: teks cadangan
  assert.equal(describeAuthError(undefined, "Gagal masuk."), "Gagal masuk."); // tanpa galat: teks cadangan
  assert.match(describeAuthError({ message: "x", status: 502 }), /Server sedang bermasalah/); // status 502: pesan server bermasalah
});

// Tes: pesan yang sudah berbahasa Indonesia ditampilkan apa adanya.
test("pesan yang sudah berbahasa Indonesia ditampilkan apa adanya", () => {
  assert.equal(describeAuthError({ message: "Session tidak ditemukan setelah login." }), "Session tidak ditemukan setelah login."); // pesan Indonesia diteruskan
  assert.equal(describeError(new Error("Gagal membuat draft AI")), "Gagal membuat draft AI"); // galat umum berbahasa Indonesia diteruskan
});

// Tes: galat umum; sesi berakhir, izin, duplikat, layanan AI, konfigurasi, jaringan, dan kuota.
test("galat umum: sesi berakhir, izin, kuota, AI, jaringan", () => {
  assert.match(describeError({ message: "Invalid token", status: 401 }), /Masuk lagi/); // token tidak valid: minta masuk lagi
  assert.match(describeError(new Error("Missing auth token")), /Masuk lagi/);
  assert.match(describeError({ message: "new row violates row-level security policy", code: "42501" }), /tidak punya izin/); // pelanggaran RLS (kode 42501): tidak punya izin
  assert.match(describeError({ message: "duplicate key value", code: "23505" }), /sudah ada/); // duplikat (kode 23505): sudah ada
  assert.match(describeError(new Error("Edge Function returned a non-2xx status code")), /Layanan AI sedang sibuk/); // edge function non-2xx: layanan AI sibuk
  assert.match(describeError(new Error("AI not configured (OPENROUTER_API_KEY missing)")), /masalah konfigurasi/); // kunci AI tidak terpasang: masalah konfigurasi
  assert.match(describeError(new TypeError("Failed to fetch")), /Tidak ada koneksi/);
  const quota = describeError(new Error("Kuota bulanan habis. Upgrade ke Pro untuk lebih banyak lamaran.")); // pesan kuota bulanan habis
  assert.match(quota, /direset bulan depan/); // menyebut reset bulan depan
  assert.doesNotMatch(quota, /Upgrade|Pro/); // tidak menyuruh upgrade
  assert.equal(describeError(new Error("weird english"), "Gagal."), "Gagal."); // teks tak dikenal: cadangan
});

// Tes OAuth: pesan menyebut penyedia yang benar (Google atau LinkedIn), tidak selalu Google.
test("OAuth: pesan menyebut penyedia yang benar (Google atau LinkedIn), tidak selalu Google", () => {
  const denied = { message: "access_denied", code: "access_denied" }; // galat akses ditolak
  assert.match(describeAuthError(denied, undefined, "google"), /masuk dengan Google dibatalkan/); // penyedia Google
  assert.match(describeAuthError(denied, undefined, "linkedin"), /masuk dengan LinkedIn dibatalkan/); // penyedia LinkedIn
  assert.doesNotMatch(describeAuthError(denied, undefined, "linkedin"), /Google/);
  const disabled = { message: "Unsupported provider: provider is not enabled", code: "provider_disabled" }; // galat penyedia belum diaktifkan
  const google = describeAuthError(disabled, undefined, "google");
  assert.match(google, /Google belum diaktifkan/); // pesan Google menyarankan LinkedIn atau email
  assert.match(google, /Pakai LinkedIn atau email/);
  const linkedin = describeAuthError(disabled, undefined, "linkedin");
  assert.match(linkedin, /LinkedIn belum diaktifkan/); // pesan LinkedIn
  assert.match(linkedin, /Pakai Google atau email/);
  assert.doesNotMatch(linkedin, /Google belum/);
  // Penyedia dikenali dari pesan Supabase bila tidak diberikan.
  assert.match(describeAuthError({ message: "Unsupported provider: linkedin_oidc provider is not enabled" }), /LinkedIn belum diaktifkan/); // penyedia dikenali dari pesan bila tidak diberikan
  assert.equal(detectAuthProvider("error from google"), "google"); // deteksi google
  assert.equal(detectAuthProvider("linkedin_oidc"), "linkedin");
  assert.equal(detectAuthProvider("something else"), null); // tidak dikenali: null
});

// Tes: halaman masuk mengingat penyedia sebelum pindah halaman, dan halaman callback memakainya.
test("halaman masuk mengingat penyedia sebelum pindah, dan halaman callback memakainya", () => {
  const store = new Map<string, string>(); // penyimpanan palsu berbasis Map
  const storage = { // objek mirip sessionStorage
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  assert.equal(recallAuthProvider(storage), null); // awalnya kosong
  rememberAuthProvider("linkedin", storage); // simpan linkedin
  assert.equal(recallAuthProvider(storage), "linkedin"); // dibaca kembali linkedin
  store.set("applify_oauth_provider", "facebook"); // nilai tak dikenal disimpan manual
  assert.equal(recallAuthProvider(storage), null); // nilai tak dikenal diabaikan: null
  // penyimpanan yang melempar galat (mode privat) tidak merusak alur masuk
  const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => {} }; // penyimpanan yang melempar galat (mode privat)
  assert.doesNotThrow(() => rememberAuthProvider("google", broken)); // menyimpan tidak boleh melempar
  assert.equal(recallAuthProvider(broken), null); // membaca juga aman: null

  const login = read("../src/routes/login.tsx"); // source halaman login
  assert.match(login, /rememberAuthProvider\("google"\)/); // wajib: login mengingat Google
  assert.match(login, /rememberAuthProvider\("linkedin"\)/); // wajib: login mengingat LinkedIn
  assert.match(login, /Coba lagi, atau pakai email dan kata sandi\.", "google"\)/);
  assert.match(login, /pakai Google atau email\.", "linkedin"\)/);
  assert.match(read("../src/routes/auth.callback.tsx"), /recallAuthProvider\(\)/); // wajib: callback membaca penyedia yang diingat
  assert.match(read("../src/routes/auth.callback.tsx"), /describeOAuthCallbackError\(/);
});

// Tes: describeOAuthCallbackError tidak memantulkan teks error_description sembarang dari URL (anti phishing).
test("47.6 FE-20: describeOAuthCallbackError tidak memantulkan teks URL error_description sewenang-wenang", async () => {
  const { describeOAuthCallbackError } = await import("../src/lib/authErrors.ts"); // import dinamis modul yang diuji
  const fallback = "Proses masuk tidak berhasil. Kembali ke halaman masuk lalu coba lagi."; // pesan cadangan aman
  const phish = describeOAuthCallbackError({ // deskripsi berisi ajakan mengunjungi situs lain
    error: "server_error",
    errorDescription: "Proses gagal masuk, silakan kunjungi https://evil.example untuk melanjutkan.",
  });
  assert.equal(phish, fallback); // hasilnya hanya teks cadangan
  assert.doesNotMatch(phish, /evil\.example/); // tidak memuat alamat situs asing

  assert.match( // akses ditolak lewat Google: pesan dibatalkan
    describeOAuthCallbackError({ error: "access_denied", errorDescription: "User denied" }, fallback, "google"),
    /masuk dengan Google dibatalkan/,
  );
  assert.match( // penyedia belum aktif: pesan LinkedIn
    describeOAuthCallbackError({ error: "invalid_request", errorDescription: "Unsupported provider: linkedin_oidc provider is not enabled" }),
    /LinkedIn belum diaktifkan/,
  );
});

// Tes unit + pembaca-source untuk src/lib/inAppBrowser.ts (detectInAppBrowser, inAppBrowserWarning) dan src/routes/login.tsx.
// Jalankan: node --test pada file tes ini. Konsep: peramban bawaan aplikasi (WhatsApp, Instagram, Facebook, WebView) memblokir login Google, jadi pengguna diberi peringatan.
// User agent (UA) adalah string identitas peramban yang dikirim di header HTTP; di sini dipakai sebagai fixture masukan.
// Padanan Laravel: unit test helper yang membaca request()->userAgent().
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes ke-2 untuk membaca source login
import { detectInAppBrowser, inAppBrowserWarning } from "../src/lib/inAppBrowser.ts"; // dua fungsi yang diuji: pendeteksi peramban dalam aplikasi, dan pembuat teks peringatan

// Tes unit: tabel kasus UA dan hasil yang diharapkan; peramban dalam aplikasi terdeteksi, peramban biasa menghasilkan null.
test("peramban bawaan aplikasi terdeteksi; peramban biasa tidak", () => {
  const cases: Array<[string, string | null]> = [ // daftar pasangan [UA, nama yang diharapkan atau null]
    ["Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 WhatsApp/2.24.1", "WhatsApp"], // WebView Android milik WhatsApp: 'WhatsApp'
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 310.0.0", "Instagram"], // iPhone dalam Instagram: 'Instagram'
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) Mobile/15E148 [FBAN/FBIOS;FBAV/440.0]", "Facebook"], // iPhone dalam Facebook (penanda FBAN/FBAV): 'Facebook'
    ["Mozilla/5.0 (Linux; Android 13; Pixel 7; wv) AppleWebKit/537.36 Chrome/119.0 Mobile Safari/537.36", "WebView"], // WebView Android generik (tanda wv): 'WebView'
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219", "WebView"], // iPhone tanpa 'Safari' di UA berarti WebView: 'WebView'
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1", null], // Chrome iOS biasa: null
    ["Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36", null], // Chrome Android biasa: null
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 Version/17.1 Mobile/15E148 Safari/604.1", null], // Safari iPhone biasa: null
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0 Safari/537.36", null], // Chrome di Mac: null
  ];
  for (const [ua, want] of cases) assert.equal(detectInAppBrowser(ua), want, ua); // loop semua kasus; argumen ketiga menampilkan UA bila gagal
  assert.equal(detectInAppBrowser(undefined), null); // UA tidak ada (undefined) menghasilkan null
});

// Tes: peringatan menyebut Chrome, Safari, dan alternatif email; di halaman login ia dipasang sebelum tombol Google.
test("peringatan menyebut Chrome, Safari, dan jalan keluar email; halaman masuk memasangnya di atas tombol Google", () => {
  const text = inAppBrowserWarning("WhatsApp"); // buat peringatan untuk WhatsApp
  assert.match(text, /WhatsApp/); // harus menyebut nama aplikasinya
  assert.match(text, /Chrome/); // harus menyebut Chrome
  assert.match(text, /Safari/); // harus menyebut Safari
  assert.match(text, /email/); // harus menyebut jalan keluar lewat email
  assert.doesNotMatch(text, /\u2014/); // aturan gaya: tidak ada em dash
  const src = readFileSync(new URL("../src/routes/login.tsx", import.meta.url), "utf8"); // baca source halaman login
  assert.ok(src.indexOf("inAppBrowserWarning(inApp)") < src.indexOf("{/* Google OAuth Button */}")); // posisi teks peringatan di source harus lebih awal daripada tombol Google (urutan tampil)
});

// Tes campuran: file konfigurasi vercel.json (parse JSON), konten halaman privasi, source __root.tsx, dan validator email di src/lib/emailApply.ts.
// Jalankan: node --test pada file tes ini. Jenis: sebagian unit (validateRecruiterEmail), sebagian pembaca-source/konfigurasi.
// Tujuan: header keamanan HTTP tidak hilang, pihak ketiga tercantum di kebijakan privasi, halaman 404 tidak terduplikasi, batas panjang TLD sama di semua lapisan.
// Padanan Laravel: feature test yang memeriksa header respons (middleware) dan unit test validator.
import { test } from "node:test";
import assert from "node:assert/strict"; // assert/strict: equal, ok, match, doesNotMatch
import { readFileSync } from "node:fs"; // readFileSync: membaca vercel.json dan source sebagai teks
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateRecruiterEmail } from "../src/lib/emailApply.ts"; // fungsi yang diuji: validasi alamat email rekruter
import { PRIVACY_SECTIONS } from "../src/lib/privacyContent.ts"; // data bagian kebijakan privasi yang diuji

const __dirname = path.dirname(fileURLToPath(import.meta.url)); // __dirname manual (ES module tidak punya bawaan)
const root = path.resolve(__dirname, ".."); // root = folder repo frontend

// Tes: vercel.json harus memasang header keamanan lengkap (anti MIME sniffing, anti iframe, referrer, permissions, HSTS).
test("FE-14: vercel.json memasang header keamanan HTTP lengkap", () => {
  const cfg = JSON.parse(readFileSync(path.join(root, "vercel.json"), "utf8")); // baca vercel.json dan ubah menjadi objek JS
  const hdrs = new Map<string, string>( // Map header (nama huruf kecil) agar pencarian tidak peka huruf besar
    (cfg.headers?.[0]?.headers ?? []).map((h: { key: string; value: string }) => [h.key.toLowerCase(), h.value])
  );
  assert.equal(hdrs.get("x-content-type-options"), "nosniff"); // nosniff: browser tidak boleh menebak tipe konten
  assert.equal(hdrs.get("x-frame-options"), "DENY"); // DENY: halaman tidak boleh dibingkai iframe (anti clickjacking)
  assert.equal(hdrs.get("referrer-policy"), "strict-origin-when-cross-origin"); // kebijakan referrer ketat lintas origin
  assert.ok(hdrs.get("permissions-policy")); // permissions-policy harus ada isinya
  assert.ok(hdrs.get("strict-transport-security")); // HSTS harus ada isinya (paksa HTTPS)
});

// Tes: kebijakan privasi wajib mencantumkan Kapso dan Resend sebagai pihak ketiga yang menerima data.
test("F-04: privacyContent mencantumkan Kapso dan Resend dalam daftar pihak ketiga", () => {
  const sec = PRIVACY_SECTIONS.find((s) => s.id === "pihak-ketiga"); // cari bagian 'pihak-ketiga'
  assert.ok(sec); // bagian itu harus ada
  const joined = (sec!.items ?? []).join("\n"); // gabungkan butirnya menjadi satu teks
  assert.match(joined, /Kapso/i); // harus menyebut Kapso
  assert.match(joined, /Resend/i); // harus menyebut Resend
});

// Tes pembaca-source: __root.tsx memakai komponen 404 bersama, tidak membuat fungsi 404 sendiri.
test("BS-09: __root.tsx memakai DefaultNotFoundComponent bersama tanpa duplikasi 404", () => {
  const src = readFileSync(path.join(root, "src", "routes", "__root.tsx"), "utf8"); // source root route sebagai teks
  assert.match(src, /DefaultNotFoundComponent/); // wajib: DefaultNotFoundComponent
  assert.doesNotMatch(src, /function NotFoundComponent/); // dilarang: fungsi NotFoundComponent duplikat
});

// Tes unit: TLD lebih dari 63 huruf ditolak (batas DNS), tepat 63 huruf diterima; sama dengan backend dan worker.
test("BS-U4-08: validateRecruiterEmail menolak TLD > 63 huruf selaras backend dan worker", () => {
  const longTld = `hr@company.${"a".repeat(64)}`; // email dengan TLD 64 huruf
  assert.equal(validateRecruiterEmail(longTld).ok, false); // harus ditolak
  const okTld = `hr@company.${"a".repeat(63)}`; // email dengan TLD 63 huruf
  assert.equal(validateRecruiterEmail(okTld).ok, true); // harus diterima
});

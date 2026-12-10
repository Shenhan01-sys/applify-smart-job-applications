// Tes pembaca-source untuk supabase/functions/generate-application/index.ts (edge function pembuat surat lamaran).
// Jalankan: node --test tests/edgeGenerateAppSecurity.test.ts. Source dibaca sebagai teks lalu dicek dengan regex, karena fungsi Deno tidak bisa diimpor di Node.
// Tujuan: menjaga dua pengaman, yaitu netralisasi tag pembungkus (anti prompt injection) dan penyamaran rahasia pada pesan galat.
// Padanan Laravel: arch test yang memeriksa isi controller; Dusk tidak relevan karena tidak ada browser.
import { test } from "node:test";
import assert from "node:assert/strict"; // assert/strict: match = harus cocok regex, doesNotMatch = tidak boleh cocok
import { readFileSync } from "node:fs"; // readFileSync membaca file sebagai teks
import path from "node:path"; // path: dipakai untuk menyusun lokasi file source
import { fileURLToPath } from "node:url"; // fileURLToPath: mengubah import.meta.url menjadi path file

const __dirname = path.dirname(fileURLToPath(import.meta.url)); // __dirname manual karena ES module tidak punya __dirname bawaan
// Baca source edge function sekali, dipakai kedua tes.
const fnSrc = readFileSync(
  path.resolve(__dirname, "..", "supabase", "functions", "generate-application", "index.ts"),
  "utf8"
);

// Tes: teks lowongan yang memuat tag penutup pembungkus tidak boleh bisa keluar dari pembungkus prompt (prompt injection).
test("BS-01: generate-application menetralkan tag penutup </job_description> pada teks lowongan", () => {
  assert.match(fnSrc, /escapeWrapperTag/); // wajib: fungsi escapeWrapperTag ada
  assert.match(fnSrc, /escapeWrapperTag\(job\.description/); // wajib: deskripsi lowongan dilewatkan ke fungsi itu
  assert.match(fnSrc, /escapeWrapperTag\(job\.title\)/); // wajib: judul lowongan juga
  assert.match(fnSrc, /escapeWrapperTag\(JSON\.stringify\(job\.requirements/); // wajib: persyaratan lowongan juga
});

// Tes: galat dari penyedia AI tidak boleh membocorkan rahasia (kunci BYOK/platform) maupun detail mentah di respons HTTP 502.
test("BS-08.3: generate-application menyamarkan env platform dan tidak mengembalikan detail upstream mentah di HTTP 502", () => {
  assert.match(fnSrc, /platformSecrets/); // wajib: daftar rahasia platform dikumpulkan
  assert.match(fnSrc, /redactSecrets\(await aiResp\.text\(\),\s*\[\.\.\.byokSecrets,\s*\.\.\.platformSecrets\]\)/); // wajib: teks galat upstream disamarkan dari semua rahasia sebelum dipakai
  assert.doesNotMatch(fnSrc, /return json\(\{ error: "AI generation failed", detail: lastDetail/); // dilarang: mengembalikan detail upstream mentah
  assert.match(fnSrc, /return json\(\{ error: "AI generation failed", reason: safeReason/); // wajib: respons hanya memuat alasan yang sudah aman
});

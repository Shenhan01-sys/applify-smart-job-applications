// Tes pembaca-source untuk src/components/AIJobScanner.tsx dan src/hooks/useAutomation.ts: input kata kunci dan lokasi, tombol Batalkan, tanpa jeda buatan.
// Jalankan: node --test pada file tes ini. Konsep: AbortController membatalkan permintaan fetch yang sedang berjalan; isian bebas dibatasi panjangnya karena ikut dikirim ke backend.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

// Tes: pemindai punya input kata kunci dan lokasi, tombol Batalkan berbasis AbortController, dan tanpa sleep buatan.
test("47.3 P3-01: AIJobScanner menyediakan input kata kunci & lokasi cepat, tombol Batalkan AbortController, dan tanpa sleep buatan", () => {
  const scanner = readFileSync(new URL("../src/components/AIJobScanner.tsx", import.meta.url), "utf8"); // source pemindai lowongan
  assert.match(scanner, /id="scanner-keywords"/); // wajib: input kata kunci
  assert.match(scanner, /id="scanner-location"/); // wajib: input lokasi
  // Isian bebas ikut ke permintaan pencarian backend: panjangnya dibatasi di input.
  assert.match(scanner, /id="scanner-keywords"[\s\S]{0,400}maxLength=\{120\}/); // wajib: kata kunci dibatasi 120 karakter
  assert.match(scanner, /id="scanner-location"[\s\S]{0,400}maxLength=\{80\}/); // wajib: lokasi dibatasi 80 karakter
  assert.match(scanner, /new AbortController\(\)/); // wajib: pembatalan lewat AbortController
  assert.match(scanner, /data-testid="cancel-scan-btn"/); // wajib: penanda testid tombol batal
  assert.match(scanner, /Batalkan/); // wajib: teks Batalkan
  assert.doesNotMatch(scanner, /\bsleep\(/); // dilarang: sleep buatan

  const hook = readFileSync(new URL("../src/hooks/useAutomation.ts", import.meta.url), "utf8"); // source hook otomasi
  assert.match(hook, /error\?\.name === 'AbortError'/); // wajib: pembatalan dikenali sebagai AbortError, bukan galat
});

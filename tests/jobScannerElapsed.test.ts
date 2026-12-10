// Menguji AIJobScanner.tsx lewat pembaca teks: pemindai menampilkan waktu berjalan saat menunggu backend, bukan persentase tebakan.
// Jenis: pembaca source (regex), tanpa DOM. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: assertStringContainsString pada isi file Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca file source sebagai teks

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Uji E2E klik 20 November 2026: selama sekitar 60 detik pertama pemindai hanya menampilkan "Mencari lowongan...".
test("pemindai lowongan menampilkan waktu berjalan selama menunggu backend, bukan persentase tebakan", () => {  // Selama menunggu, tampil "Sudah berjalan N detik", bukan bar persen palsu.
  const src = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  const scan = src.slice(src.indexOf("const startScan"), src.indexOf("return (\n"));  // ambil fungsi startScan
  // penghitung mulai tepat sebelum permintaan dan berhenti di finally, juga saat permintaan gagal
  assert.ok(scan.indexOf("setWaitingSince(Date.now())") < scan.indexOf("await searchJobs("), "mulai sebelum await");  // penghitung mulai sebelum await pencarian
  assert.match(scan, /finally \{\s*setWaitingSince\(null\)\s*\}/);  // dan dihentikan di finally walau gagal
  // progress bar tidak dinaikkan selama menunggu
  const waiting = scan.slice(scan.indexOf("setWaitingSince(Date.now())"), scan.indexOf("setWaitingSince(null)"));  // potongan kode saat menunggu
  assert.doesNotMatch(waiting, /setProgress/);  // progress bar tidak dinaikkan
  // interval dibersihkan saat menunggu selesai atau komponen dilepas
  assert.match(src, /setInterval\([\s\S]{0,120}\)[\s\S]{0,40}return \(\) => clearInterval\(timer\)/);  // interval dibersihkan saat selesai
  // teks tampil hanya selama menunggu dan menjelaskan mengapa jumlah per situs belum ada
  assert.match(src, /\{waitingSince !== null && \(/);  // teks hanya tampil selama menunggu
  assert.match(src, /Sudah berjalan \{elapsed\} detik/);  // teks detik berjalan
  assert.match(src, /jumlah lowongan per\s+situs tampil sesudah semua situs menjawab/);  // penjelasan jumlah per situs muncul setelah semua menjawab
});

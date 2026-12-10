// Tes pembaca-source untuk src/components/profile/LinkedInImportCard.tsx: kartu impor sekunder dilipat, tetapi terbuka sendiri saat membaca, galat, atau dialog tampil.
// Jalankan: node --test pada file tes ini. Kartu impor utama (bukan opsi kedua) tetap terbuka penuh.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// REQ-049 (3 Des 2026): di Profil, kartu impor PDF LinkedIn (opsi kedua di bawah kartu CV) dilipat.
// Tes: kartu sekunder dilipat, tetapi terbuka sendiri saat membaca, galat, atau fase bukan idle.
test("REQ-049: kartu impor sekunder dilipat, tetapi terbuka sendiri saat membaca, galat, atau dialog tampil", () => {
  const card = read("../src/components/profile/LinkedInImportCard.tsx"); // source kartu impor
  assert.match(card, /const showBody = !secondary \|\| expanded \|\| reading \|\| !!error \|\| phase !== "idle";/); // wajib: aturan kapan badan kartu tampil
  assert.match(card, /aria-expanded=\{showBody\}/); // wajib: atribut aria-expanded mengikuti aturan itu
  // REQ-053: aria-controls hanya menunjuk badan kartu saat badan itu ada di halaman.
  assert.match(card, /aria-controls=\{showBody \? "li-import-body" : undefined\}/); // wajib: aria-controls hanya menunjuk badan saat badan ada
  // Persetujuan AI dan input berkas hanya ada di dalam badan kartu; pesan galat dan alasan terkunci di luar lipatan.
  const body = card.slice(card.indexOf('<div id="li-import-body">'), card.indexOf("{reading && (")); // potongan badan kartu
  assert.match(body, /id="li-import-ai-consent"/); // wajib: persetujuan AI ada di dalam badan
  assert.match(body, /id="li-import-file"/); // wajib: input berkas ada di dalam badan
  const after = card.slice(card.indexOf("{reading && (")); // potongan sesudah badan
  assert.match(after, /id="li-import-error"/); // wajib: pesan galat di luar lipatan
  assert.match(after, /\{disabledReason\}/); // wajib: alasan terkunci di luar lipatan
});

// Tes: kartu impor utama tetap terbuka penuh.
test("REQ-049: kartu impor utama (bukan opsi kedua) tetap terbuka penuh", () => {
  const card = read("../src/components/profile/LinkedInImportCard.tsx"); // source kartu impor
  assert.match(card, /const showBody = !secondary/); // wajib: badan tampil bila bukan sekunder
});

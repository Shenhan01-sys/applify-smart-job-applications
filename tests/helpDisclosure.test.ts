// Tes pembaca-source untuk komponen halaman Bantuan: HelpDisclosure, HelpFaq, HelpGlossary, dan rute bantuan.
// Jalankan: node --test pada file tes ini. Aturan: glosarium dan FAQ dilipat per butir memakai elemen details bawaan HTML, tanpa state React, dan semua butir tetap ada.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// REQ-049 (3 Des 2026): glosarium dan daftar "Kenapa lamaran belum terkirim" di Bantuan dilipat per butir.
// Tes: lipatan memakai details dan summary bawaan dan isinya tetap di halaman.
test("REQ-049: lipatan Bantuan memakai <details>/<summary> bawaan dan isinya tetap di halaman", () => {
  const src = read("../src/components/help/HelpDisclosure.tsx"); // source komponen lipatan
  assert.match(src, /<details key=\{item\.title\}/); // wajib: elemen details per butir
  assert.match(src, /<summary className="[^"]*min-h-11/); // wajib: summary dengan tinggi sentuh minimal
  assert.match(src, /\{item\.body\}/); // wajib: isi butir dirender
  assert.doesNotMatch(src, /useState/, "tanpa keadaan sendiri: buka-tutup diurus peramban"); // dilarang: useState (buka-tutup diurus peramban)
});

// Tes: FAQ dan glosarium menyerahkan semua butir ke lipatan tanpa memotong daftar.
test("REQ-049: FAQ dan glosarium menyerahkan semua butir ke lipatan, tanpa memotong daftar", () => {
  const faq = read("../src/components/help/HelpFaq.tsx"); // source FAQ
  assert.match(faq, /\[\.\.\.HELP_FAQ, \.\.\.HELP_EXTRA_FAQ\]/); // wajib: gabungan FAQ dasar dan tambahan
  assert.match(faq, /title: item\.question, body: item\.answer/); // wajib: judul dan isi dipetakan dari pertanyaan dan jawaban
  const glossary = read("../src/components/help/HelpGlossary.tsx"); // source glosarium
  assert.match(glossary, /\[\.\.\.HELP_GLOSSARY, \.\.\.HELP_EXTRA_GLOSSARY\]/); // wajib: gabungan glosarium dasar dan tambahan
  assert.match(glossary, /title: item\.term, body: item\.meaning/); // wajib: judul dan isi dipetakan dari istilah dan arti
  // Langkah pasang ekstensi tetap terbuka penuh: peserta UAT mengikutinya langkah demi langkah.
  assert.match(read("../src/routes/bantuan.tsx"), /<ol data-testid="help-extension-steps"/); // langkah pasang ekstensi tetap terbuka penuh
});

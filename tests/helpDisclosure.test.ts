import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// REQ-049 (3 Des 2026): glosarium dan daftar "Kenapa lamaran belum terkirim" di Bantuan dilipat per butir.
test("REQ-049: lipatan Bantuan memakai <details>/<summary> bawaan dan isinya tetap di halaman", () => {
  const src = read("../src/components/help/HelpDisclosure.tsx");
  assert.match(src, /<details key=\{item\.title\}/);
  assert.match(src, /<summary className="[^"]*min-h-11/);
  assert.match(src, /\{item\.body\}/);
  assert.doesNotMatch(src, /useState/, "tanpa keadaan sendiri: buka-tutup diurus peramban");
});

test("REQ-049: FAQ dan glosarium menyerahkan semua butir ke lipatan, tanpa memotong daftar", () => {
  const faq = read("../src/components/help/HelpFaq.tsx");
  assert.match(faq, /\[\.\.\.HELP_FAQ, \.\.\.HELP_EXTRA_FAQ\]/);
  assert.match(faq, /title: item\.question, body: item\.answer/);
  const glossary = read("../src/components/help/HelpGlossary.tsx");
  assert.match(glossary, /\[\.\.\.HELP_GLOSSARY, \.\.\.HELP_EXTRA_GLOSSARY\]/);
  assert.match(glossary, /title: item\.term, body: item\.meaning/);
  // Langkah pasang ekstensi tetap terbuka penuh: peserta UAT mengikutinya langkah demi langkah.
  assert.match(read("../src/routes/bantuan.tsx"), /<ol data-testid="help-extension-steps"/);
});

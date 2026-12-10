// Tes unit + pembaca-source untuk supabase/functions/_shared/letter-rules.ts (letterStructureRules) dan edge function generate-application.
// Jalankan: node --test pada file tes ini. Edge function berjalan di Deno sehingga prompt-nya diperiksa lewat teks sumber, sedangkan aturan bentuk surat dites langsung.
// Aturan: surat menyebut nama posisi dan perusahaan serta minimal tiga paragraf pendek.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LETTER_MIN_PARAGRAPHS, letterStructureRules } from "../supabase/functions/_shared/letter-rules.ts"; // jumlah paragraf minimum dan pembuat aturan struktur surat

// Edge Function generate-application berjalan di Deno dan tidak bisa dijalankan di sini, jadi prompt-nya diperiksa
// lewat teks sumber dan aturan bentuk surat dites langsung. Uji klik produksi 21 November 2026, temuan 28.
// Salinan yang identik dan prompt backend dites di backend/tests/letter-language.test.ts.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const FN = "../supabase/functions/generate-application/index.ts"; // lokasi source edge function

// Tes: aturan surat menuntut nama posisi, nama perusahaan, dan minimal tiga paragraf.
test("temuan 28: aturan surat menuntut nama posisi, nama perusahaan, dan paling sedikit tiga paragraf", () => {
  assert.equal(LETTER_MIN_PARAGRAPHS, 3); // minimum tiga paragraf
  const [naming, structure] = letterStructureRules("Staf Merchandiser - Fullstack Developer", "FIN HOMEMART"); // aturan penamaan dan aturan struktur untuk lowongan contoh
  assert.match(naming, /Name the exact position "Staf Merchandiser - Fullstack Developer" and the company "FIN HOMEMART"/); // aturan penamaan menyebut posisi dan perusahaan persis
  assert.match(naming, /melamar posisi Staf Merchandiser - Fullstack Developer di FIN HOMEMART/);
  assert.match(structure, /at least 3 short paragraphs separated by one blank line/); // aturan struktur: minimal 3 paragraf pendek
  assert.match(structure, /Never output the letter as one block of text/);
});

// Tes: judul dan perusahaan dari data lowongan menjadi satu baris tanpa kutip ganda, dengan cadangan bila kosong.
test("temuan 28: judul dan perusahaan dari data lowongan menjadi satu baris tanpa kutip ganda, dengan cadangan bila kosong", () => {
  const [naming] = letterStructureRules('Staf\n"Senior"\tAnalis', "  PT   Contoh  "); // judul berisi baris baru, kutip, dan tab
  assert.ok(naming.includes(`"Staf 'Senior' Analis"`)); // kutip ganda diubah menjadi kutip tunggal dan spasi dirapikan
  assert.ok(naming.includes('"PT Contoh"'));
  assert.ok(!naming.includes("\n"));
  for (const bad of [undefined, null, 42, "", "   "]) assert.ok(letterStructureRules(bad, bad)[0].includes('"the position"')); // masukan kosong atau bukan teks memakai cadangan 'the position'
});

// Tes pembaca-source: prompt edge function memasang aturan surat dan meminta jeda paragraf pada bentuk JSON.
test("temuan 28: prompt Edge Function memasang aturan surat dan meminta jeda paragraf di bentuk JSON", () => {
  const src = read(FN); // source edge function
  assert.match(src, /import \{ letterStructureRules \} from "\.\.\/_shared\/letter-rules\.ts";/); // wajib: import aturan surat
  assert.match(src, /LETTER STRUCTURE \(strict\):\n\$\{letterStructureRules\(job\.title, job\.company\)/); // wajib: aturan surat disisipkan ke prompt
  assert.match(src, /cover letter in at least 3 short paragraphs separated by \\\\n\\\\n, naming the position title and the company/); // wajib: model diminta paragraf dipisah baris kosong
  // aturan bahasa yang sudah ada tetap: Indonesia bawaan, Inggris hanya bila lowongan jelas berbahasa Inggris atau diminta
  assert.match(src, /LANGUAGE: \$\{languageInstruction\(language\)\}/); // wajib: instruksi bahasa tetap ada
  assert.match(src, /Bahasa Indonesia by default; English only when the posting is clearly English/); // wajib: bahasa Indonesia bawaan, Inggris hanya bila lowongan jelas Inggris
});

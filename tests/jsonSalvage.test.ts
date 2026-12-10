// Tes unit untuk supabase/functions/_shared/json-salvage.ts (extractDraftJson, salvageCoverLetter, escapeControlCharsInStrings).
// Jalankan: node --test pada file tes ini. Konsep: model AI sering membalas JSON rusak (terpotong, ada baris baru mentah); salvage menyelamatkan surat tanpa memanggil model lagi.
// Keluaran model tidak boleh dipercaya mentah: modul ini mengurai dengan toleran, tetapi tetap null bila tidak ada kunci coverLetter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeControlCharsInStrings, extractDraftJson, salvageCoverLetter } from "../supabase/functions/_shared/json-salvage.ts"; // tiga fungsi yang diuji

const LETTER = "Dengan hormat,\n\nSaya ingin melamar posisi Data Scientist Intern di GoTo. Saya mahasiswa Sistem Informasi.\n\nTerima kasih."; // surat contoh dengan baris baru, dipakai ulang di semua tes

// Tes: JSON utuh diurai apa adanya, termasuk di dalam pagar kode markdown atau dengan kalimat pembuka.
test("JSON utuh tetap diurai apa adanya, termasuk di dalam pagar kode", () => {
  const body = JSON.stringify({ coverLetter: LETTER, matchScore: 80 });
  assert.deepEqual(extractDraftJson(body), { coverLetter: LETTER, matchScore: 80 }); // JSON polos
  assert.deepEqual(extractDraftJson("```json\n" + body + "\n```"), { coverLetter: LETTER, matchScore: 80 });
  assert.deepEqual(extractDraftJson("Berikut hasilnya:\n" + body + "\nSelesai."), { coverLetter: LETTER, matchScore: 80 }); // ada kalimat di depan dan belakang JSON
});

// Tes: baris baru mentah di dalam string (JSON tidak sah) tetap bisa diurai.
test("baris baru mentah di dalam string tidak lagi membuat JSON gagal diurai", () => {
  const broken = `{"coverLetter": "${LETTER}", "matchScore": 75}`; // JSON rusak: baris baru asli di dalam string
  assert.throws(() => JSON.parse(broken)); // cek: JSON.parse biasa memang melempar galat
  const v = extractDraftJson(broken);
  assert.equal(v?.coverLetter, LETTER);
  assert.equal(v?.matchScore, 75);
});

// Tes: jawaban terpotong; surat diambil dari kunci coverLetter dan ditandai salvaged.
test("jawaban terpotong: surat tetap diambil dari kunci coverLetter", () => {
  const full = JSON.stringify({ coverLetter: LETTER, matchScore: 80, tailoredSkills: ["Python", "SQL"] });
  const cut = full.slice(0, full.indexOf("tailoredSkills") + 5); // potong sesudah kunci tailoredSkills
  const v = extractDraftJson(cut); // ekstrak
  assert.equal(v?.coverLetter, LETTER);
  assert.equal(v?.salvaged, true, "JSON tidak tertutup, surat diselamatkan dari kunci coverLetter"); // cek: ditandai salvaged
  const cutInsideLetter = full.slice(0, full.indexOf("Terima") + 3); // potong di tengah surat
  const w = extractDraftJson(cutInsideLetter);
  assert.equal(w?.salvaged, true);
  assert.ok(String(w?.coverLetter).startsWith("Dengan hormat,\n\nSaya ingin melamar")); // cek: awal surat tetap utuh
});

// Tes: escape yang patah di ujung potongan dibuang, bukan membuat galat.
test("escape yang patah di ujung potongan dibuang, bukan membuat galat", () => {
  assert.equal(salvageCoverLetter('{"coverLetter": "Halo dunia\\'), "Halo dunia"); // backslash menggantung dibuang
  assert.equal(salvageCoverLetter('{"coverLetter": "Halo \\u00'), "Halo "); // \u yang tidak lengkap dibuang
});

// Tes: bukan JSON atau tanpa kunci coverLetter menghasilkan null.
test("tanpa kunci coverLetter dan bukan JSON: null", () => {
  assert.equal(extractDraftJson("Maaf, saya tidak bisa membantu."), null); // kalimat penolakan model bukan JSON
  assert.equal(salvageCoverLetter('{"matchScore": 3}'), null);
});

// Tes: pelolosan karakter kontrol hanya terjadi di dalam string, struktur JSON tidak disentuh.
test("escapeControlCharsInStrings hanya menyentuh isi string", () => {
  assert.equal(escapeControlCharsInStrings('{\n"a": "x\ny"\n}'), '{\n"a": "x\\ny"\n}'); // baris baru dalam string diubah menjadi \n
  assert.equal(escapeControlCharsInStrings('{"a": "kutip \\" tetap"}'), '{"a": "kutip \\" tetap"}');
});

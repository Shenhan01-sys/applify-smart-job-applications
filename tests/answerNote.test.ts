// TES catatan server pada kartu jawaban persetujuan (misal "angka pengalaman di surat berbeda dari profil"). Jenis: unit + satu pembacaan teks.
// Menguji: src/lib/answerReview.ts (normalizeAnswers, needsAttention) dan teks src/components/ApprovalReviewModal.tsx.
// Cara jalan: `node --test tests/answerNote.test.ts`. Konsep: catatan dari server disaring (harus teks, dipotong 600 karakter).
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk satu tes teks source
import { needsAttention, normalizeAnswers } from "../src/lib/answerReview.ts"; // pembersih jawaban dan penanda "perlu dicek"

/**
 * BL-017: server menandai kartu "Total pengalaman kerja (tahun)" dengan catatan bila surat menyebut angka berbeda dari profil
 * (persetujuan Artra: surat 16 bulan, profil 3 tahun). Catatan itu harus sampai ke kartu persetujuan.
 */
// Contoh catatan server: surat menyebut 16 bulan sedangkan profil 3 tahun.
const NOTE =
  'Surat lamaran menyebut lama pengalaman "16 months", "1 year 4 months", sedangkan profilmu mencatat 3 tahun. Periksa dan samakan angkanya sebelum menyetujui.';

// Yang dijamin: catatan server diteruskan ke kartu dan kartu perlu dicek.
test("normalizeAnswers meneruskan catatan server dan kartunya perlu dicek", () => {
  const [a] = normalizeAnswers([ // satu kartu dengan catatan
    { question: "Total pengalaman kerja (tahun)", answer: "3", confidence: 0.85, needs_review: true, source: "profile", note: NOTE },
  ]);
  assert.equal(a.note, NOTE); // catatan sampai ke kartu
  assert.equal(needsAttention(a), true); // kartu perlu dicek
});

// Yang dijamin: tanpa catatan atau catatan bukan teks tidak membuat kunci note; catatan panjang dipotong.
test("normalizeAnswers: tanpa catatan atau catatan bukan teks, tidak ada kunci note; catatan panjang dipotong", () => {
  const rows = normalizeAnswers([ // empat kartu: tanpa catatan, catatan angka, catatan spasi, catatan 2000 karakter
    { question: "A", answer: "x", confidence: 0.9, needs_review: false, source: "rule" },
    { question: "B", answer: "x", confidence: 0.9, needs_review: false, source: "rule", note: 5 },
    { question: "C", answer: "x", confidence: 0.9, needs_review: false, source: "rule", note: "   " },
    { question: "D", answer: "x", confidence: 0.9, needs_review: false, source: "rule", note: "n".repeat(2000) },
  ]);
  assert.equal("note" in rows[0], false); // kunci note tidak ada
  assert.equal("note" in rows[1], false); // catatan angka dibuang
  assert.equal("note" in rows[2], false); // catatan spasi dibuang
  assert.equal(rows[3].note?.length, 600); // catatan panjang dipotong ke 600 karakter
});

// Yang dijamin: kartu persetujuan merender catatan jawaban (penanda data-testid answer-note).
test("kartu persetujuan menampilkan catatan jawaban (data-testid answer-note)", () => {
  const src = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8"); // baca source modal persetujuan
  assert.match(src, /\{answer\.note && \(\s*<p data-testid="answer-note"/); // catatan dirender hanya bila ada
});

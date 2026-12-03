import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { needsAttention, normalizeAnswers } from "../src/lib/answerReview.ts";

/**
 * BL-017: server menandai kartu "Total pengalaman kerja (tahun)" dengan catatan bila surat menyebut angka berbeda dari profil
 * (persetujuan Artra: surat 16 bulan, profil 3 tahun). Catatan itu harus sampai ke kartu persetujuan.
 */
const NOTE =
  'Surat lamaran menyebut lama pengalaman "16 months", "1 year 4 months", sedangkan profilmu mencatat 3 tahun. Periksa dan samakan angkanya sebelum menyetujui.';

test("normalizeAnswers meneruskan catatan server dan kartunya perlu dicek", () => {
  const [a] = normalizeAnswers([
    { question: "Total pengalaman kerja (tahun)", answer: "3", confidence: 0.85, needs_review: true, source: "profile", note: NOTE },
  ]);
  assert.equal(a.note, NOTE);
  assert.equal(needsAttention(a), true);
});

test("normalizeAnswers: tanpa catatan atau catatan bukan teks, tidak ada kunci note; catatan panjang dipotong", () => {
  const rows = normalizeAnswers([
    { question: "A", answer: "x", confidence: 0.9, needs_review: false, source: "rule" },
    { question: "B", answer: "x", confidence: 0.9, needs_review: false, source: "rule", note: 5 },
    { question: "C", answer: "x", confidence: 0.9, needs_review: false, source: "rule", note: "   " },
    { question: "D", answer: "x", confidence: 0.9, needs_review: false, source: "rule", note: "n".repeat(2000) },
  ]);
  assert.equal("note" in rows[0], false);
  assert.equal("note" in rows[1], false);
  assert.equal("note" in rows[2], false);
  assert.equal(rows[3].note?.length, 600);
});

test("kartu persetujuan menampilkan catatan jawaban (data-testid answer-note)", () => {
  const src = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8");
  assert.match(src, /\{answer\.note && \(\s*<p data-testid="answer-note"/);
});

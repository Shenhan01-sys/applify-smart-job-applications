import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countNeedingAttention, needsAttention, normalizeAnswers } from "../src/lib/answerReview.ts";

/**
 * UAT-049 / REQ-057: kartu pribadi yang terikat negara ("Butuh sponsor visa?") hanya dikirim server bila relevan, dan
 * kartu yang dikirim membawa `reason`. Bentuk kartu dari respons GET /api/approvals/pending untuk lowongan Insider One
 * (Turkey) dengan pelamar Indonesia; persetujuan Artra (Indonesia, Remote) tidak punya kartu visa sama sekali.
 */
const REASON = "Ditanya karena lowongan ini di Turkey, sedangkan negaramu Indonesia.";

test("normalizeAnswers meneruskan alasan kartu dari server", () => {
  const [a] = normalizeAnswers([
    { question: "Butuh sponsor visa?", answer: "No", confidence: 0.6, needs_review: true, source: "default", reason: REASON },
  ]);
  assert.equal(a.reason, REASON);
});

test("alasan bukan peringatan: kartu berkeyakinan tinggi dengan alasan tidak perlu dicek", () => {
  const [a] = normalizeAnswers([
    { question: "Butuh sponsor visa?", answer: "No", confidence: 0.9, needs_review: false, source: "rule", reason: REASON },
  ]);
  assert.equal(needsAttention(a), false);
});

test("normalizeAnswers: tanpa alasan, alasan bukan teks atau kosong, tidak ada kunci reason; alasan panjang dipotong", () => {
  const rows = normalizeAnswers([
    { question: "A", answer: "x", confidence: 0.9, needs_review: false, source: "rule" },
    { question: "B", answer: "x", confidence: 0.9, needs_review: false, source: "rule", reason: 5 },
    { question: "C", answer: "x", confidence: 0.9, needs_review: false, source: "rule", reason: "   " },
    { question: "D", answer: "x", confidence: 0.9, needs_review: false, source: "rule", reason: "r".repeat(2000) },
  ]);
  assert.equal("reason" in rows[0], false);
  assert.equal("reason" in rows[1], false);
  assert.equal("reason" in rows[2], false);
  assert.equal(rows[3].reason?.length, 600);
});

test("penghitung kartu memakai jumlah kartu sebenarnya: 10 kartu tanpa visa menghasilkan 'X dari 10'", () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({
    question: `Kartu ${i}`,
    answer: i < 3 ? "" : "isi",
    confidence: i < 3 ? 0 : 0.9,
    needs_review: i < 3,
    source: i < 3 ? "default" : "rule",
  }));
  const answers = normalizeAnswers(ten);
  assert.equal(answers.length, 10);
  assert.equal(countNeedingAttention(answers), 3);
});

test("layar persetujuan dan modal pengajuan menghitung dari answers.length, bukan angka tetap, dan menampilkan alasan", () => {
  const review = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8");
  assert.match(review, /\{needAttention\} dari \{answers\.length\} perlu dicek/);
  assert.match(review, /\{answer\.reason && \(\s*<p data-testid="answer-reason"/);
  const apply = readFileSync(new URL("../src/components/AIApplyModal.tsx", import.meta.url), "utf8");
  assert.match(apply, /dari \$\{preparedAnswers\.length\} perlu dicek/);
  assert.match(apply, /\{a\.reason && \(\s*<span data-testid="answer-reason"/);
  for (const src of [review, apply]) assert.doesNotMatch(src, /dari 1[01]\b/);
});

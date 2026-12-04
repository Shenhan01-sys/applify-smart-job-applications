import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_ANSWER_EDIT_LENGTH,
  SOURCE_LABEL,
  answerDraftChanged,
  answerDraftError,
  applyLocalAnswerEdit,
  canEditAnswer,
  editableQuestionSet,
  needsAttention,
  normalizeAnswers,
  showsConfidence,
} from "../src/lib/answerReview.ts";

// STATUS UAT-062: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/answerEdit.test.ts) | E2E BELUM
/**
 * UAT-062: kartu "Mengapa tertarik ..." ditulis AI dan bertanda Perlu dicek, tetapi dulu tidak bisa disunting. Kartu dari baris
 * production Team Online (fixture backend, identitas diganti nilai uji), termasuk klaim berlebih "fluent in English and Indonesian".
 */
const fx = JSON.parse(readFileSync(new URL("./fixtures/uat062-team-online-answers.json", import.meta.url), "utf8"));
const INTEREST: string = fx.interestQuestion;
const FIXED = "I am interested in this QA role because it matches my background in building reliable, well-tested systems.";

test("kartu AI asli: Perlu dicek, sumber Ditulis AI, dan hanya kartu di editable_questions yang punya tombol Edit", () => {
  const cards = normalizeAnswers(fx.answers);
  const editable = editableQuestionSet([INTEREST]);
  const ai = cards.find((c) => c.question === INTEREST)!;
  assert.equal(ai.source, "ai");
  assert.equal(needsAttention(ai), true);
  assert.equal(canEditAnswer(ai, editable), true);
  assert.deepEqual(
    cards.filter((c) => canEditAnswer(c, editable)).map((c) => c.question),
    [INTEREST],
  );
});

test("tanpa editable_questions (persetujuan lama, riwayat, atau bukan pending) tidak ada tombol Edit", () => {
  const cards = normalizeAnswers(fx.answers);
  for (const raw of [undefined, null, "teks", 5, {}, []]) {
    const editable = editableQuestionSet(raw);
    assert.equal(cards.some((c) => canEditAnswer(c, editable)), false, JSON.stringify(raw));
  }
  assert.deepEqual([...editableQuestionSet([INTEREST, 3, null, "Q2"])], [INTEREST, "Q2"]);
});

test("normalizeAnswers mengenali source user dan labelnya, tanpa angka keyakinan di kartu", () => {
  const [a] = normalizeAnswers([{ question: INTEREST, answer: FIXED, confidence: 1, needs_review: false, source: "user" }]);
  assert.equal(a.source, "user");
  assert.equal(SOURCE_LABEL.user, "Ditulis olehmu");
  assert.equal(needsAttention(a), false);
  assert.equal(showsConfidence(a), false);
  assert.equal(showsConfidence({ ...a, source: "ai" }), true);
});

test("answerDraftError: kosong dan lebih dari batas ditolak, tepat di batas dan teks biasa diterima", () => {
  assert.equal(answerDraftError(""), "Jawaban tidak boleh kosong.");
  assert.equal(answerDraftError("  \n\t "), "Jawaban tidak boleh kosong.");
  assert.match(answerDraftError("x".repeat(MAX_ANSWER_EDIT_LENGTH + 1)) ?? "", /terlalu panjang/);
  assert.equal(answerDraftError("x".repeat(MAX_ANSWER_EDIT_LENGTH)), null);
  assert.equal(answerDraftError(FIXED), null);
  assert.equal(MAX_ANSWER_EDIT_LENGTH, 4000, "sama dengan batas di backend");
});

test("answerDraftChanged: spasi di tepi dan akhir baris Windows tidak dihitung sebagai perubahan", () => {
  assert.equal(answerDraftChanged("a\nb", "  a\r\nb \n"), false);
  assert.equal(answerDraftChanged("a", "b"), true);
  assert.equal(answerDraftChanged("", "x"), true);
});

test("applyLocalAnswerEdit: satu kartu jadi tulisan pengguna, kartu lain dan urutan tidak berubah, klaim berlebih hilang", () => {
  const before = normalizeAnswers(fx.answers);
  const after = applyLocalAnswerEdit(fx.answers, INTEREST, `  ${FIXED}  `);
  assert.equal(after.length, before.length);
  assert.deepEqual(after.map((c) => c.question), before.map((c) => c.question));
  const card = after.find((c) => c.question === INTEREST)!;
  assert.deepEqual([card.answer, card.source, card.needs_review, card.confidence], [FIXED, "user", false, 1]);
  assert.equal(needsAttention(card), false);
  assert.deepEqual(after.filter((c) => c.question !== INTEREST), before.filter((c) => c.question !== INTEREST));
  assert.ok(!JSON.stringify(after).includes(fx.overclaim));
});

test("applyLocalAnswerEdit: catatan lama kartu dibuang karena menjelaskan teks lama", () => {
  const raw = [{ question: INTEREST, answer: "teks lama", confidence: 0.75, needs_review: true, source: "ai", note: "Catatan lama." }];
  const [card] = applyLocalAnswerEdit(raw, INTEREST, "teks baru");
  assert.equal("note" in card, false);
  assert.equal(card.answer, "teks baru");
});

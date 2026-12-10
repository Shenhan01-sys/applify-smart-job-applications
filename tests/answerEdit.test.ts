// TES penyuntingan jawaban AI pada kartu persetujuan: siapa yang boleh mengedit, validasi teks, dan hasil suntingan lokal.
// Menguji: src/lib/answerReview.ts (normalizeAnswers, canEditAnswer, answerDraftError, applyLocalAnswerEdit, dst.). Jenis: unit.
// Cara jalan: `node --test tests/answerEdit.test.ts`. Fixture: file JSON jawaban Team Online di folder tests/fixtures (baris produksi nyata, identitas diganti nilai uji).
// Konsep: jawaban dari AI bertanda "Perlu dicek"; pengguna boleh menggantinya, lalu sumbernya berubah menjadi "user".
// Padanan Laravel: tes FormRequest + accessor untuk satu kolom JSON yang bisa diedit pengguna.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk memuat fixture JSON
// Fungsi dan konstanta kartu jawaban: batas panjang, label sumber, validator draf, pengubah lokal.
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
const fx = JSON.parse(readFileSync(new URL("./fixtures/uat062-team-online-answers.json", import.meta.url), "utf8")); // muat fixture jawaban asli dari file JSON
const INTEREST: string = fx.interestQuestion; // pertanyaan "Mengapa tertarik" dari fixture
const FIXED = "I am interested in this QA role because it matches my background in building reliable, well-tested systems."; // teks pengganti yang bersih dari klaim berlebihan

// Yang dijamin: kartu AI asli bertanda Perlu dicek, bersumber "ai", dan hanya kartu di editable_questions yang punya tombol Edit.
test("kartu AI asli: Perlu dicek, sumber Ditulis AI, dan hanya kartu di editable_questions yang punya tombol Edit", () => {
  const cards = normalizeAnswers(fx.answers); // ubah JSON server menjadi kartu bersih
  const editable = editableQuestionSet([INTEREST]); // himpunan pertanyaan yang boleh diedit
  const ai = cards.find((c) => c.question === INTEREST)!; // ambil kartu "mengapa tertarik"
  assert.equal(ai.source, "ai"); // sumbernya AI
  assert.equal(needsAttention(ai), true); // perlu perhatian
  assert.equal(canEditAnswer(ai, editable), true); // boleh diedit
  assert.deepEqual( // hanya satu kartu yang boleh diedit
    cards.filter((c) => canEditAnswer(c, editable)).map((c) => c.question),
    [INTEREST],
  );
});

// Yang dijamin: tanpa editable_questions (persetujuan lama, riwayat, bukan pending) tidak ada tombol Edit.
test("tanpa editable_questions (persetujuan lama, riwayat, atau bukan pending) tidak ada tombol Edit", () => {
  const cards = normalizeAnswers(fx.answers); // semua kartu fixture
  for (const raw of [undefined, null, "teks", 5, {}, []]) { // lima bentuk masukan yang tidak valid
    const editable = editableQuestionSet(raw); // himpunan boleh-edit
    assert.equal(cards.some((c) => canEditAnswer(c, editable)), false, JSON.stringify(raw)); // tidak ada kartu yang boleh diedit
  }
  assert.deepEqual([...editableQuestionSet([INTEREST, 3, null, "Q2"])], [INTEREST, "Q2"]); // entri bukan string dibuang dari himpunan
});

// Yang dijamin: sumber "user" dikenali dengan labelnya dan tanpa angka keyakinan di kartu.
test("normalizeAnswers mengenali source user dan labelnya, tanpa angka keyakinan di kartu", () => {
  const [a] = normalizeAnswers([{ question: INTEREST, answer: FIXED, confidence: 1, needs_review: false, source: "user" }]); // kartu hasil tulisan pengguna
  assert.equal(a.source, "user"); // sumbernya user
  assert.equal(SOURCE_LABEL.user, "Ditulis olehmu"); // label tampilan "Ditulis olehmu"
  assert.equal(needsAttention(a), false); // tidak perlu perhatian
  assert.equal(showsConfidence(a), false); // angka keyakinan tidak ditampilkan untuk tulisan pengguna
  assert.equal(showsConfidence({ ...a, source: "ai" }), true); // tetapi ditampilkan untuk kartu AI
});

// Yang dijamin: draf kosong atau di atas batas ditolak; tepat di batas dan teks biasa diterima.
test("answerDraftError: kosong dan lebih dari batas ditolak, tepat di batas dan teks biasa diterima", () => {
  assert.equal(answerDraftError(""), "Jawaban tidak boleh kosong."); // kosong ditolak
  assert.equal(answerDraftError("  \n\t "), "Jawaban tidak boleh kosong."); // hanya spasi, tab, dan baris baru ditolak
  assert.match(answerDraftError("x".repeat(MAX_ANSWER_EDIT_LENGTH + 1)) ?? "", /terlalu panjang/); // satu karakter di atas batas: terlalu panjang
  assert.equal(answerDraftError("x".repeat(MAX_ANSWER_EDIT_LENGTH)), null); // tepat di batas: diterima (null = tidak ada galat)
  assert.equal(answerDraftError(FIXED), null); // teks biasa diterima
  assert.equal(MAX_ANSWER_EDIT_LENGTH, 4000, "sama dengan batas di backend"); // batas 4000 sama dengan batas di backend
});

// Yang dijamin: spasi tepi dan akhir baris Windows tidak dihitung sebagai perubahan.
test("answerDraftChanged: spasi di tepi dan akhir baris Windows tidak dihitung sebagai perubahan", () => {
  assert.equal(answerDraftChanged("a\nb", "  a\r\nb \n"), false); // beda hanya spasi dan CRLF: tidak berubah
  assert.equal(answerDraftChanged("a", "b"), true); // isi beda: berubah
  assert.equal(answerDraftChanged("", "x"), true); // dari kosong ke isi: berubah
});

// Yang dijamin: satu kartu menjadi tulisan pengguna, kartu lain dan urutan tetap, klaim berlebihan hilang.
test("applyLocalAnswerEdit: satu kartu jadi tulisan pengguna, kartu lain dan urutan tidak berubah, klaim berlebih hilang", () => {
  const before = normalizeAnswers(fx.answers); // kartu sebelum diedit
  const after = applyLocalAnswerEdit(fx.answers, INTEREST, `  ${FIXED}  `); // edit satu kartu dengan teks berspasi tepi
  assert.equal(after.length, before.length); // jumlah kartu sama
  assert.deepEqual(after.map((c) => c.question), before.map((c) => c.question)); // urutan pertanyaan sama
  const card = after.find((c) => c.question === INTEREST)!; // kartu yang diedit
  assert.deepEqual([card.answer, card.source, card.needs_review, card.confidence], [FIXED, "user", false, 1]); // isi, sumber user, tidak perlu cek, keyakinan 1
  assert.equal(needsAttention(card), false); // tidak lagi perlu perhatian
  assert.deepEqual(after.filter((c) => c.question !== INTEREST), before.filter((c) => c.question !== INTEREST)); // kartu lain sama persis
  assert.ok(!JSON.stringify(after).includes(fx.overclaim)); // klaim berlebihan dari fixture tidak ada lagi di hasil
});

// Yang dijamin: catatan lama kartu dibuang karena menjelaskan teks lama.
test("applyLocalAnswerEdit: catatan lama kartu dibuang karena menjelaskan teks lama", () => {
  const raw = [{ question: INTEREST, answer: "teks lama", confidence: 0.75, needs_review: true, source: "ai", note: "Catatan lama." }]; // kartu AI dengan catatan
  const [card] = applyLocalAnswerEdit(raw, INTEREST, "teks baru"); // edit dengan teks baru
  assert.equal("note" in card, false); // kunci note tidak ada lagi
  assert.equal(card.answer, "teks baru"); // jawaban terganti
});

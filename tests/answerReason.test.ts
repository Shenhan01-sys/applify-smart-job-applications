// TES alasan kartu jawaban ("Ditanya karena ...") pada persetujuan, dan penghitung "X dari N perlu dicek". Jenis: unit + pembacaan teks.
// Menguji: src/lib/answerReview.ts (normalizeAnswers, needsAttention, countNeedingAttention) serta teks ApprovalReviewModal.tsx dan AIApplyModal.tsx.
// Cara jalan: `node --test tests/answerReason.test.ts`. Konsep: kartu pribadi terikat negara (misal sponsor visa) hanya dikirim server bila relevan.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source
import { countNeedingAttention, needsAttention, normalizeAnswers } from "../src/lib/answerReview.ts"; // pembersih jawaban dan penghitung

/**
 * UAT-049 / REQ-057: kartu pribadi yang terikat negara ("Butuh sponsor visa?") hanya dikirim server bila relevan, dan
 * kartu yang dikirim membawa `reason`. Bentuk kartu dari respons GET /api/approvals/pending untuk lowongan Insider One
 * (Turkey) dengan pelamar Indonesia; persetujuan Artra (Indonesia, Remote) tidak punya kartu visa sama sekali.
 */
// Contoh alasan dari server untuk lowongan di luar negara pelamar.
const REASON = "Ditanya karena lowongan ini di Turkey, sedangkan negaramu Indonesia.";

// Yang dijamin: alasan kartu dari server diteruskan ke tampilan.
test("normalizeAnswers meneruskan alasan kartu dari server", () => {
  const [a] = normalizeAnswers([ // kartu visa dengan alasan
    { question: "Butuh sponsor visa?", answer: "No", confidence: 0.6, needs_review: true, source: "default", reason: REASON },
  ]);
  assert.equal(a.reason, REASON); // alasan terbawa
});

// Yang dijamin: alasan bukan peringatan; kartu berkeyakinan tinggi dengan alasan tidak ikut dihitung perlu dicek.
test("alasan bukan peringatan: kartu berkeyakinan tinggi dengan alasan tidak perlu dicek", () => {
  const [a] = normalizeAnswers([ // keyakinan 0,9 dan needs_review false
    { question: "Butuh sponsor visa?", answer: "No", confidence: 0.9, needs_review: false, source: "rule", reason: REASON },
  ]);
  assert.equal(needsAttention(a), false); // tidak perlu perhatian
});

// Yang dijamin: tanpa alasan, alasan bukan teks atau kosong tidak membuat kunci reason; alasan panjang dipotong.
test("normalizeAnswers: tanpa alasan, alasan bukan teks atau kosong, tidak ada kunci reason; alasan panjang dipotong", () => {
  const rows = normalizeAnswers([ // empat kartu: tanpa alasan, alasan angka, alasan spasi, alasan 2000 karakter
    { question: "A", answer: "x", confidence: 0.9, needs_review: false, source: "rule" },
    { question: "B", answer: "x", confidence: 0.9, needs_review: false, source: "rule", reason: 5 },
    { question: "C", answer: "x", confidence: 0.9, needs_review: false, source: "rule", reason: "   " },
    { question: "D", answer: "x", confidence: 0.9, needs_review: false, source: "rule", reason: "r".repeat(2000) },
  ]);
  assert.equal("reason" in rows[0], false); // tanpa kunci reason
  assert.equal("reason" in rows[1], false); // alasan angka dibuang
  assert.equal("reason" in rows[2], false); // alasan spasi dibuang
  assert.equal(rows[3].reason?.length, 600); // alasan panjang dipotong ke 600
});

// Yang dijamin: penghitung memakai jumlah kartu sebenarnya: 10 kartu tanpa visa menghasilkan "X dari 10".
test("penghitung kartu memakai jumlah kartu sebenarnya: 10 kartu tanpa visa menghasilkan 'X dari 10'", () => {
  const ten = Array.from({ length: 10 }, (_, i) => ({ // buat 10 kartu; 3 pertama kosong dan bernilai rendah
    question: `Kartu ${i}`,
    answer: i < 3 ? "" : "isi",
    confidence: i < 3 ? 0 : 0.9,
    needs_review: i < 3,
    source: i < 3 ? "default" : "rule",
  }));
  const answers = normalizeAnswers(ten); // bersihkan
  assert.equal(answers.length, 10); // jumlah kartu 10
  assert.equal(countNeedingAttention(answers), 3); // 3 kartu perlu dicek
});

// Yang dijamin: layar persetujuan dan modal pengajuan menghitung dari answers.length (bukan angka tetap) dan menampilkan alasan.
test("layar persetujuan dan modal pengajuan menghitung dari answers.length, bukan angka tetap, dan menampilkan alasan", () => {
  const review = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8"); // source modal persetujuan
  assert.match(review, /\{needAttention\} dari \{answers\.length\} perlu dicek/); // teks hitungan memakai panjang daftar
  assert.match(review, /\{answer\.reason && \(\s*<p data-testid="answer-reason"/); // alasan dirender bila ada
  const apply = readFileSync(new URL("../src/components/AIApplyModal.tsx", import.meta.url), "utf8"); // source modal Lamar dengan AI
  assert.match(apply, /dari \$\{preparedAnswers\.length\} perlu dicek/); // hitungan memakai jumlah kartu yang disiapkan
  assert.match(apply, /\{a\.reason && \(\s*<span data-testid="answer-reason"/); // alasan dirender bila ada
  for (const src of [review, apply]) assert.doesNotMatch(src, /dari 1[01]\b/); // tidak ada angka tetap "dari 10" atau "dari 11"
});

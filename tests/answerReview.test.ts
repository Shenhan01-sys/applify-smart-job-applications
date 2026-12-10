// TES logika kartu jawaban pada Review Persetujuan: tingkat keyakinan, kartu yang perlu dicek, normalisasi data, dan alasan tolak.
// Menguji: src/lib/answerReview.ts (confidenceLevel, needsAttention, countNeedingAttention, normalizeAnswers, SOURCE_LABEL, rejectReasonHint)
// dan teks src/components/ApprovalReviewModal.tsx. Jenis: unit + pembacaan teks. Cara jalan: `node --test tests/answerReview.test.ts`.
// Konsep: normalizeAnswers tidak mempercayai JSON dari server mentah: angka dipotong ke 0..1, source asing dibuang, baris rusak diabaikan.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source
// Konstanta dan fungsi kartu jawaban yang diuji.
import {
  REJECT_REASON_HINT,
  rejectReasonHint,
  SOURCE_LABEL,
  confidenceLevel,
  countNeedingAttention,
  needsAttention,
  normalizeAnswers,
  type ApprovalAnswer,
} from "../src/lib/answerReview.ts";

// Pabrik kartu jawaban sah: `over` menimpa field tertentu (padanan factory()->make([...]) di Laravel).
const answer = (over: Partial<ApprovalAnswer> = {}): ApprovalAnswer => ({
  question: "Nama lengkap",
  answer: "Budi Uji",
  confidence: 0.99,
  needs_review: false,
  source: "rule",
  ...over,
});

// Yang dijamin: ambang keyakinan sama dengan backend: di atas 0,8 tinggi, 0,5 sampai 0,8 sedang, di bawah 0,5 rendah.
test("confidenceLevel: >0,8 tinggi, 0,5 sampai 0,8 sedang, <0,5 rendah (sama dengan backend)", () => {
  assert.equal(confidenceLevel(0.99), "high"); // 0,99 tinggi
  assert.equal(confidenceLevel(0.81), "high"); // 0,81 tinggi
  assert.equal(confidenceLevel(0.8), "medium"); // tepat 0,8 sedang (batas atas sedang)
  assert.equal(confidenceLevel(0.75), "medium"); // 0,75 sedang
  assert.equal(confidenceLevel(0.5), "medium"); // tepat 0,5 sedang (batas bawah sedang)
  assert.equal(confidenceLevel(0.49), "low"); // 0,49 rendah
  assert.equal(confidenceLevel(0), "low"); // 0 rendah
  assert.equal(confidenceLevel(Number.NaN), "low"); // NaN diperlakukan rendah (aman)
});

// Yang dijamin: kartu disorot bila needs_review, keyakinan tidak tinggi, atau jawaban kosong.
test("needsAttention: ditandai bila needs_review, keyakinan tidak tinggi, atau jawaban kosong", () => {
  assert.equal(needsAttention(answer()), false); // kartu default aman
  assert.equal(needsAttention(answer({ needs_review: true })), true); // ditandai server
  assert.equal(needsAttention(answer({ confidence: 0.75 })), true, "sedang tetap disorot"); // sedang tetap disorot
  assert.equal(needsAttention(answer({ confidence: 0.3 })), true); // rendah disorot
  assert.equal(needsAttention(answer({ answer: "   " })), true); // jawaban hanya spasi disorot
});

// Yang dijamin: penghitung menghitung kartu yang disorot saja.
test("countNeedingAttention menghitung yang disorot", () => {
  const list = [answer(), answer({ confidence: 0.75, needs_review: true, source: "ai" }), answer({ confidence: 0, answer: "" })]; // tiga kartu: aman, sedang+review, kosong
  assert.equal(countNeedingAttention(list), 2); // dua yang disorot
});

// Yang dijamin: normalizeAnswers menerima array, string JSON, null, dan baris lama tanpa skor.
test("normalizeAnswers: menerima array, string JSON, null, dan baris lama tanpa skor", () => {
  const raw = [{ question: "Q", answer: "A", confidence: 0.9, needs_review: false, source: "rule" }]; // data bersih
  assert.deepEqual(normalizeAnswers(raw), raw); // array dikembalikan apa adanya
  assert.deepEqual(normalizeAnswers(JSON.stringify(raw)), raw); // string JSON diurai dulu
  assert.deepEqual(normalizeAnswers(null), []); // null menjadi daftar kosong
  assert.deepEqual(normalizeAnswers("bukan json"), []); // string bukan JSON menjadi kosong
  assert.deepEqual(normalizeAnswers({ question: "Q" }), []); // objek tunggal bukan daftar menjadi kosong

  const old = normalizeAnswers([{ question: "Q lama", answer: "A" }, { nope: 1 }, null]); // baris lama tanpa skor, baris tanpa pertanyaan, dan null
  assert.equal(old.length, 1); // hanya baris lama yang valid yang tersisa
  assert.equal(old[0].confidence, 0, "tanpa skor dianggap rendah supaya dicek"); // tanpa skor dianggap rendah supaya dicek
  assert.equal(old[0].needs_review, true); // dan ditandai perlu review
  assert.equal(needsAttention(old[0]), true); // jadi perlu perhatian
});

// Yang dijamin: skor di luar 0..1 dipotong dan source asing dibuang.
test("normalizeAnswers: skor di luar 0..1 dipotong dan source asing dibuang", () => {
  const [a] = normalizeAnswers([{ question: "Q", answer: "A", confidence: 5, needs_review: false, source: "magic" }]); // skor 5 dan source "magic"
  assert.equal(a.confidence, 1); // skor dipotong menjadi 1
  assert.equal(a.source, undefined); // source asing menjadi undefined
});

// Yang dijamin: jawaban dari Profil diberi label Dari Profil.
test("SOURCE_LABEL: jawaban yang diambil backend dari Profil berlabel Dari Profil", () => {
  assert.equal(SOURCE_LABEL.profile, "Dari Profil"); // label sumber profile
});

// Yang dijamin: jawaban aturan memakai nama menu Pengaturan Agen.
test("SOURCE_LABEL: jawaban aturan memakai nama menu Pengaturan Agen", () => {
  assert.equal(SOURCE_LABEL.rule, "Dari Pengaturan Agen"); // label sumber rule
});

// Uji E2E klik 20 November 2026 (temuan 9): kolom alasan tolak ada di dasar jendela panjang tanpa petunjuk.
// Yang dijamin: petunjuk alasan wajib tampil selama formulir tolak terbuka dan alasan masih kosong.
test("temuan 9: petunjuk alasan wajib tampil selama formulir tolak terbuka dan alasan masih kosong", () => {
  assert.equal(rejectReasonHint(true, ""), REJECT_REASON_HINT); // formulir terbuka, alasan kosong: ada petunjuk
  assert.equal(rejectReasonHint(true, "   \n "), REJECT_REASON_HINT); // alasan hanya spasi: tetap petunjuk
  assert.equal(rejectReasonHint(true, "gaji terlalu rendah"), null); // alasan terisi: tidak ada petunjuk
  // formulir tolak tertutup: tidak ada petunjuk
  assert.equal(rejectReasonHint(false, ""), null); // formulir tertutup: tidak ada petunjuk
  assert.match(REJECT_REASON_HINT, /wajib diisi/); // petunjuk menyebut wajib diisi
  assert.match(REJECT_REASON_HINT, /Kenapa ditolak\?/); // menyebut pertanyaan "Kenapa ditolak?"
  assert.match(REJECT_REASON_HINT, /Konfirmasi Tolak/); // menyebut tombol Konfirmasi Tolak
});

// Yang dijamin: tombol Tolak menggulir kolom alasan ke tampilan, memberi fokus, dan petunjuk dipasang di footer.
test("temuan 9: tombol Tolak menggulir kolom alasan ke tampilan, memberi fokus, dan petunjuk dipasang di footer dekat tombol", () => {
  const src = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8"); // baca source modal persetujuan
  assert.match(src, /const rejectReasonRef = useRef<HTMLTextAreaElement>\(null\)/); // ref ke textarea alasan
  const effect = src.slice(src.indexOf("useEffect(() => {"), src.indexOf("const handleApprove")); // ambil efek yang bereaksi pada showRejectForm
  assert.match(effect, /if \(!showRejectForm\) return/); // efek berhenti bila formulir tertutup
  assert.match(effect, /field\.scrollIntoView\(\{ block: .center. \}\)/); // gulir kolom ke tengah layar
  assert.match(effect, /field\.focus\(\{ preventScroll: true \}\)/); // beri fokus tanpa menggulir lagi
  assert.match(effect, /\[showRejectForm\]/); // dependency array hanya showRejectForm
  assert.match(src, /<textarea\s+ref=\{rejectReasonRef\}/); // textarea memakai ref itu
  assert.match(src, /aria-required="true"/); // kolom ditandai wajib untuk pembaca layar
  assert.match(src, /aria-describedby=\{rejectHint \? .reject-reason-hint. : undefined\}/); // kolom menunjuk ke petunjuk lewat aria-describedby
  // petunjuk ada di footer, sebelum deretan tombol, dan hilang begitu alasan terisi
  assert.match(src, /const rejectHint = rejectReasonHint\(showRejectForm, rejectReason\)/); // petunjuk dihitung dari fungsi murni
  const footer = src.slice(src.indexOf("border-t-2 border-[#16150F]/10 px-6 py-4")); // ambil bagian footer
  assert.ok(footer.indexOf("{rejectHint &&") > -1 && footer.indexOf("{rejectHint &&") < footer.indexOf("Konfirmasi Tolak")); // petunjuk ada di footer sebelum tombol Konfirmasi Tolak
  assert.match(footer, /id="reject-reason-hint" role="status"/); // petunjuk berperan status
  // tombol konfirmasi tetap nonaktif tanpa alasan
  assert.match(src, /disabled=\{loading \|\| !rejectReason\.trim\(\)\}/); // tombol konfirmasi nonaktif bila alasan kosong
});

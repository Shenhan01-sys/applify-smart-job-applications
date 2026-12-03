import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ANSWER_SAVED_NOT_FILLED_TEXT,
  CONSENT_ANSWER_PREFIX,
  answeredButStillAsked,
  answersToRows,
  consentAnswerKey,
  fnv1a32Hex,
  isConsentAnswerLabel,
  legacyConsentAnswerKey,
  parseQuestions,
  questionKey,
  type PendingQuestion,
} from "../src/lib/formQuestions.ts";

/**
 * Uji UAT P01 (30 November 2026, Workable Amartha, persetujuan 652a1e41-...): kartu "Agen butuh jawabanmu" menulis
 * jawaban persetujuan ke bank umum (kunci biasa), sedangkan perencana ekstensi hanya membaca kunci terikat
 * `consent:<approvalId>:<kunci>`, jadi pertanyaan yang sama ditanyakan lagi tanpa akhir.
 */

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

const APPROVAL = "652a1e41-f0c3-46af-816b-34237a89c3af";
const Q1_LABEL =
  "By submitting this application, I acknowledge and consent to Amartha’s HR Team processing and using my personal data for recruitment purposes, includi";
const Q1_OPTION = "By submitting this application, I acknowledge and consent to Amartha’s HR Team processing and using my personal data for";
const Q2_LABEL =
  "*By submitting this application, I acknowledge and consent to Amartha’s HR Team processing and using my personal data for recruitment purposes, including conducting background checks as part of the Know Your Customer (KYC) process. These checks may include financial checks and digital footprint scre";

/** Nilai dari `consentAnswerKey` backend (extension-planner.ts) untuk label dan persetujuan di atas. */
const BACKEND_Q1_KEY =
  "consent:652a1e41-f0c3-46af-816b-34237a89c3af:by submitting this application i acknowledge and consent to amartha s hr team processing and using my personal data for recruitment purposes includi";
const BACKEND_Q2_KEY =
  "consent:652a1e41-f0c3-46af-816b-34237a89c3af:by submitting this application i acknowledge and consent to amartha s hr team processing and using my personal data for recruitment purposes inclu~e301b469";
const BACKEND_Q2_LEGACY_KEY =
  "consent:652a1e41-f0c3-46af-816b-34237a89c3af:by submitting this application i acknowledge and consent to amartha s hr team processing and using my personal data for recruitment purposes including cond";

const Q1: PendingQuestion = { key: questionKey(Q1_LABEL), label: Q1_LABEL, kind: "radio", options: [Q1_OPTION], required: true };
const Q2: PendingQuestion = { key: questionKey(Q2_LABEL), label: Q2_LABEL, kind: "radio", options: ["YES", "NO"], required: true };
const CITY: PendingQuestion = { key: "kota domisili", label: "Kota Domisili", kind: "text", required: true };
const RELOCATE: PendingQuestion = { key: "bersedia relokasi", label: "Bersedia relokasi?", kind: "select", options: ["Yes", "No"], required: true };

test("consentAnswerKey: sama persis dengan backend untuk label P01; yang terpotong memakai sidik, bentuk lama dipotong buta", () => {
  assert.equal(consentAnswerKey(APPROVAL, questionKey(Q1_LABEL)), BACKEND_Q1_KEY);
  assert.equal(consentAnswerKey(APPROVAL, questionKey(Q2_LABEL)), BACKEND_Q2_KEY);
  assert.equal(legacyConsentAnswerKey(APPROVAL, questionKey(Q2_LABEL)), BACKEND_Q2_LEGACY_KEY);
  assert.equal(BACKEND_Q2_KEY.length, 200);
  assert.equal(fnv1a32Hex("abc"), "1a47e90b", "vektor uji FNV-1a 32 bit baku");
  assert.ok(BACKEND_Q1_KEY.startsWith(CONSENT_ANSWER_PREFIX));
});

test("kartu: jawaban pertanyaan persetujuan ditulis dengan kunci terikat persetujuan ini, bukan ke bank umum (H1)", () => {
  const rows = answersToRows([Q1, Q2], { [Q1.key]: Q1_OPTION, [Q2.key]: "YES" }, APPROVAL);
  assert.deepEqual(rows, [
    { question_key: BACKEND_Q1_KEY, question_label: Q1_LABEL, answer: Q1_OPTION },
    { question_key: BACKEND_Q2_KEY, question_label: Q2_LABEL, answer: "YES" },
  ]);
  for (const r of rows) assert.ok(r.question_key.length <= 200);
});

test("kartu: pertanyaan biasa dan opt-in pemasaran tetap di bank umum; tanpa approvalId semuanya bank umum", () => {
  const promo: PendingQuestion = { key: "saya setuju menerima newsletter", label: "Saya setuju menerima newsletter", kind: "check" };
  const rows = answersToRows([CITY, RELOCATE, promo], { "kota domisili": "Yogyakarta", "bersedia relokasi": "No", [promo.key]: "No" }, APPROVAL);
  assert.deepEqual(
    rows.map((r) => r.question_key),
    ["kota domisili", "bersedia relokasi", "saya setuju menerima newsletter"]
  );
  assert.deepEqual(answersToRows([Q1], { [Q1.key]: Q1_OPTION }).map((r) => r.question_key), [Q1.key]);
  assert.equal(isConsentAnswerLabel(Q1_LABEL), true);
  assert.equal(isConsentAnswerLabel("Kota Domisili"), false);
  assert.equal(isConsentAnswerLabel("Saya setuju menerima newsletter"), false);
});

test("persetujuan lain mendapat kunci lain: jawaban persetujuan satu lamaran tidak ditemukan untuk lamaran lain", () => {
  const other = "0a0a0a0a-0b0b-4c0c-8d0d-0e0e0e0e0e0e";
  const [mine] = answersToRows([Q1], { [Q1.key]: Q1_OPTION }, APPROVAL);
  const [theirs] = answersToRows([Q1], { [Q1.key]: Q1_OPTION }, other);
  assert.notEqual(mine.question_key, theirs.question_key);
  assert.ok(mine.question_key.includes(APPROVAL) && theirs.question_key.includes(other));
});

// ---- penjaga pengulangan ----

const RAN_AT = "2026-11-30T10:32:46Z";
const row = (question_key: string, answer: string, updated_at: string | null) => ({ question_key, answer, updated_at });

test("answeredButStillAsked: persetujuan yang jawabannya terikat tersimpan sebelum percobaan, tetap ditanyakan, ditandai", () => {
  const out = answeredButStillAsked([Q1, Q2], [row(BACKEND_Q1_KEY, Q1_OPTION, "2026-11-30T10:26:02Z"), row(BACKEND_Q2_LEGACY_KEY, "YES", "2026-11-30T10:26:02Z")], {
    approvalId: APPROVAL,
    ranAt: RAN_AT,
  });
  assert.deepEqual([...out].sort(), [Q1.key, Q2.key].sort(), "bentuk kunci baru (Q1) dan lama yang dipotong 200 (Q2) sama-sama dikenali");
  const both = answeredButStillAsked([Q2], [row(BACKEND_Q2_KEY, "YES", "2026-11-30T10:26:02Z")], { approvalId: APPROVAL, ranAt: RAN_AT });
  assert.deepEqual([...both], [Q2.key]);
});

test("answeredButStillAsked: jawaban yang ditulis sesudah percobaan, tanpa waktu, atau tanpa waktu percobaan belum dianggap macet", () => {
  const ctx = { approvalId: APPROVAL, ranAt: RAN_AT };
  assert.equal(answeredButStillAsked([Q1], [row(BACKEND_Q1_KEY, Q1_OPTION, "2026-11-30T10:40:00Z")], ctx).size, 0, "baru dijawab, belum dijalankan ulang");
  assert.equal(answeredButStillAsked([Q1], [row(BACKEND_Q1_KEY, Q1_OPTION, null)], ctx).size, 0);
  assert.equal(answeredButStillAsked([Q1], [row(BACKEND_Q1_KEY, "   ", "2026-11-30T10:26:02Z")], ctx).size, 0);
  assert.equal(answeredButStillAsked([Q1], [row(BACKEND_Q1_KEY, Q1_OPTION, "2026-11-30T10:26:02Z")], { approvalId: APPROVAL, ranAt: null }).size, 0);
  assert.equal(answeredButStillAsked([Q1], null, ctx).size, 0);
  assert.equal(answeredButStillAsked([Q1], [], ctx).size, 0);
});

test("answeredButStillAsked: persetujuan hanya dihitung dari baris terikat persetujuan ini, bukan bank umum atau persetujuan lain", () => {
  const ctx = { approvalId: APPROVAL, ranAt: RAN_AT };
  const general = [row(Q1.key, Q1_OPTION, "2026-11-30T10:28:54Z"), row(Q2.key, "YES", "2026-11-30T10:26:17Z")];
  assert.equal(answeredButStillAsked([Q1, Q2], general, ctx).size, 0, "baris bank umum tidak membuktikan jawaban untuk persetujuan ini");
  const otherApproval = "0a0a0a0a-0b0b-4c0c-8d0d-0e0e0e0e0e0e";
  const scopedElsewhere = [row(consentAnswerKey(otherApproval, Q1.key), Q1_OPTION, "2026-11-30T10:26:02Z")];
  assert.equal(answeredButStillAsked([Q1], scopedElsewhere, ctx).size, 0);
});

test("answeredButStillAsked: pertanyaan biasa dihitung dari bank umum, pilihan harus salah satu pilihan formulir", () => {
  const ctx = { approvalId: APPROVAL, ranAt: RAN_AT };
  const saved = [row("kota domisili", "Yogyakarta", "2026-11-30T10:00:00Z"), row("bersedia relokasi", "Ya, bersedia", "2026-11-30T10:00:00Z")];
  const out = answeredButStillAsked([CITY, RELOCATE], saved, ctx);
  assert.deepEqual([...out], ["kota domisili"], "jawaban yang tidak cocok dengan pilihan perlu dikoreksi pengguna, bukan macet");
  const kinds: PendingQuestion[] = [
    { key: "kata sandi", label: "Kata sandi", kind: "secret_skip" },
    { key: "unggah cv", label: "Unggah CV secara manual", kind: "file" },
  ];
  assert.equal(answeredButStillAsked(kinds, [row("kata sandi", "x", "2026-11-30T10:00:00Z"), row("unggah cv", "x", "2026-11-30T10:00:00Z")], ctx).size, 0);
});

test("alur P01 dari log: pertanyaan dari application_logs yang dijawab sebelum percobaan terakhir muncul sebagai sudah tersimpan", () => {
  // details.questions seperti yang ditulis backend (key = questionKey(label), label dipotong 300 dan 150).
  const questions = parseQuestions({
    questions: [
      { key: Q1.key, label: Q1_LABEL, kind: "radio", options: [Q1_OPTION], required: true },
      { key: Q2.key, label: Q2_LABEL, kind: "radio", options: ["YES", "NO"], required: true },
    ],
  });
  assert.equal(questions.length, 2);
  // Pengguna menjawab di kartu, simpanan memakai answersToRows(..., approvalId) lalu agen berjalan lagi dan melaporkan hal yang sama.
  const written = answersToRows(questions, { [Q1.key]: Q1_OPTION, [Q2.key]: "YES" }, APPROVAL).map((r) => row(r.question_key, r.answer, "2026-11-30T10:28:54Z"));
  assert.equal(answeredButStillAsked(questions, written, { approvalId: APPROVAL, ranAt: "2026-11-30T10:29:49Z" }).size, 2);
  assert.equal(answeredButStillAsked(questions, written, { approvalId: APPROVAL, ranAt: "2026-11-30T10:27:00Z" }).size, 0, "percobaan lebih dulu dari jawaban: masih boleh dijawab");
});

// ---- bentuk kode ----

test("AgentQuestions: penjaga pengulangan memakai kalimat penjelasan, tanpa isian atau tombol jalankan ulang untuk pertanyaan yang sudah dijawab (UAT-055: hanya Ubah jawaban yang membuka isian lagi)", () => {
  assert.equal(
    ANSWER_SAVED_NOT_FILLED_TEXT,
    "Jawabanmu sudah tersimpan, tetapi kolom ini belum bisa diisi otomatis. Isi langsung di halaman lalu kirim."
  );
  const src = read("../src/components/AgentQuestions.tsx");
  assert.match(src, /answeredButStillAsked\(questions, saved\.rows, \{ approvalId, ranAt: row\?\.logged_at \}\)/);
  assert.match(src, /answersToRows\(questions, answers, approvalId\)/);
  assert.match(src, /data-testid="agent-answered-not-filled"/);
  assert.match(src, /\{ANSWER_SAVED_NOT_FILLED_TEXT\}/);
  // Semua pertanyaan sudah dijawab: hanya kartu penjelasan, tanpa QuestionForm dan tombol "Simpan jawaban ...".
  // UAT-055: tombol Ubah jawaban (onEdit) membuka isian lagi atas pilihan pengguna; tanpa pilihan itu tetap hanya kartu penjelasan.
  assert.match(src, /if \(open\.length === 0\) return <SelfFillCard questions=\{selfFill\} uploads=\{uploads\} answered=\{answered\} onEdit=\{startEditing\} \/>;/);
  assert.match(src, /partitionAnswered\(questions, answeredKeys, editing\)/);
  assert.doesNotMatch(src, /—/);
});

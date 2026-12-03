import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import {
  ERROR_EMPTY,
  UNLABELED_QUESTION_NOTE,
  answeredButStillAsked,
  answersToRows,
  initialAnswers,
  isUnlabeledQuestion,
  mayRerunWithoutAnswers,
  parseQuestions,
  partitionAnswered,
  questionsToAnswer,
  validateAnswers,
  type PendingQuestion,
} from "../src/lib/formQuestions.ts";

// STATUS UAT-058: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat058UnlabeledQuestion.test.ts) | E2E BELUM
//
// UAT-058 lanjutan (4 Des 2026): kartu persetujuan fe7a8dd2 (SmartRecruiters Cermati, log percobaan lama) menanyakan "Kolom wajib tanpa
// label 1" dan "2" (`reason: no_label`, kolom nama yang labelnya belum terbaca ekstensi, UAT-057). Pengguna tidak tahu kolom mana yang
// dimaksud, jadi mewajibkan jawaban adalah jalan buntu. Pertanyaan ini tetap tampil sebagai keterangan, tanpa kolom isian, tidak
// divalidasi, tidak disimpan, dan tidak menahan "Simpan jawaban dan jalankan ekstensi lagi". Jenis pertanyaan lain tidak berubah.
// Fixture: baris log asli (SELECT baca saja) tests/fixtures/uat058-smartrecruiters-cermati-log.json.

const fx = JSON.parse(
  readFileSync(
    new URL("./fixtures/uat058-smartrecruiters-cermati-log.json", import.meta.url),
    "utf8",
  ),
);
const details = fx.log.details;
const APPROVAL_ID = "fe7a8dd2-a88a-4f48-aa7d-f4fb1af2ef34";
const facts = (d: unknown) =>
  agentLogFacts({ status: fx.log.status, created_at: fx.source.created_at, details: d });
const KEY_1 = "kolom wajib tanpa label 1";
const KEY_2 = "kolom wajib tanpa label 2";
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("UAT-058 data nyata: dua kolom tanpa label tetap tampil dan ditandai no_label; persetujuan data sudah tersembunyi", () => {
  const open = questionsToAnswer(facts(details));
  assert.deepEqual(
    open.map((q) => q.key),
    [KEY_1, KEY_2],
  );
  assert.deepEqual(
    open.map((q) => q.reason),
    ["no_label", "no_label"],
  );
  assert.ok(open.every((q) => q.kind === "text" && q.required === true && isUnlabeledQuestion(q)));
});

test("UAT-058 data nyata: kartu boleh simpan dan jalankan ulang tanpa satu pun jawaban", () => {
  const open = questionsToAnswer(facts(details));
  assert.deepEqual(validateAnswers(open, initialAnswers(open, null)), { ok: true, errors: {} });
  assert.deepEqual(validateAnswers(open, {}), { ok: true, errors: {} });
  assert.deepEqual(
    answersToRows(open, initialAnswers(open, null), APPROVAL_ID),
    [],
    "tidak ada jawaban untuk disimpan",
  );
  assert.equal(
    mayRerunWithoutAnswers(open),
    true,
    "tombol langsung menjalankan ulang, bukan 'Isi minimal satu jawaban dulu'",
  );
});

test("UAT-058: sebelum perbaikan (alasan no_label tidak dikenal) kartu yang sama buntu dengan 'Lengkapi semua jawaban dulu'", () => {
  const before: PendingQuestion[] = questionsToAnswer(facts(details)).map(
    ({ reason: _reason, ...q }) => q,
  );
  const check = validateAnswers(before, {});
  assert.equal(check.ok, false);
  assert.deepEqual(check.errors, { [KEY_1]: ERROR_EMPTY, [KEY_2]: ERROR_EMPTY });
  assert.equal(mayRerunWithoutAnswers(before), false);
});

test("UAT-058: catatan keterangan menjelaskan agen membaca ulang kolomnya", () => {
  assert.match(
    UNLABELED_QUESTION_NOTE,
    /^Kolom ini tidak berlabel di halaman lowongan; agen akan membacanya ulang saat dijalankan lagi\.?$/,
  );
  assert.doesNotMatch(UNLABELED_QUESTION_NOTE, /!|—/);
});

test("UAT-058: jenis pertanyaan lain tidak berubah: kolom wajib biasa, tanpa alasan, atau beralasan lain tetap wajib dijawab", () => {
  const mk = (over: Record<string, unknown>) => ({
    key: "gaji",
    kind: "text",
    label: "Ekspektasi gaji",
    required: true,
    ...over,
  });
  const open = (qs: Array<Record<string, unknown>>) =>
    questionsToAnswer(facts({ channel: "extension", questions: qs }));

  assert.equal(validateAnswers(open([mk({})]), {}).ok, false, "pertanyaan biasa");
  assert.equal(validateAnswers(open([mk({ reason: "disabled" })]), {}).ok, false, "alasan lain");
  assert.equal(
    validateAnswers(
      open([
        mk({ reason: "consent", kind: "check", label: "I agree to the Terms and Conditions" }),
      ]),
      {},
    ).ok,
    false,
    "persetujuan syarat",
  );
  // Log lama tanpa alasan, walau labelnya berbunyi "tanpa label", tidak dianggap kolom tanpa label: tidak ada bukti dari ekstensi.
  assert.equal(
    validateAnswers(open([mk({ key: KEY_1, label: "Kolom wajib tanpa label 1" })]), {}).ok,
    false,
    "tanpa alasan",
  );
  assert.equal(mayRerunWithoutAnswers(open([mk({})])), false);
  assert.equal(
    mayRerunWithoutAnswers(
      open([mk({}), mk({ key: KEY_1, label: "Kolom wajib tanpa label 1", reason: "no_label" })]),
    ),
    false,
    "campuran",
  );
  assert.equal(mayRerunWithoutAnswers([]), false);
  assert.equal(mayRerunWithoutAnswers(null), false);
});

test("UAT-058: kartu campuran: hanya pertanyaan biasa yang wajib, kolom tanpa label tidak ikut diperiksa dan tidak disimpan", () => {
  const questions = questionsToAnswer(
    facts({
      channel: "extension",
      questions: [
        {
          key: KEY_1,
          kind: "text",
          label: "Kolom wajib tanpa label 1",
          reason: "no_label",
          required: true,
        },
        { key: "ekspektasi gaji", kind: "text", label: "Ekspektasi gaji", required: true },
      ],
    }),
  );
  assert.equal(questions.length, 2);
  assert.deepEqual(validateAnswers(questions, {}).errors, { "ekspektasi gaji": ERROR_EMPTY });
  const answers = { [KEY_1]: "tebakan", "ekspektasi gaji": "8000000" };
  assert.deepEqual(
    answersToRows(questions, answers, APPROVAL_ID).map((r) => r.question_key),
    ["ekspektasi gaji"],
    "jawaban kolom tanpa label tidak pernah masuk bank jawaban",
  );
  assert.equal(mayRerunWithoutAnswers(questions), false);
});

test("UAT-058: jawaban lama untuk kolom tanpa label tidak mengisi awal dan tidak memindahkan kolom ke 'sudah dijawab tetapi tidak terisi'", () => {
  const open = questionsToAnswer(facts(details));
  const savedRows = open.map((q) => ({
    question_key: q.key,
    answer: "Hans",
    updated_at: "2026-12-03T10:00:00Z",
  }));
  assert.deepEqual(initialAnswers(open, { [KEY_1]: "Hans", [KEY_2]: "Gunawan" }), {
    [KEY_1]: "",
    [KEY_2]: "",
  });
  const answeredKeys = answeredButStillAsked(open, savedRows, {
    approvalId: APPROVAL_ID,
    ranAt: fx.source.created_at,
  });
  assert.equal(answeredKeys.size, 0);
  const { open: stillOpen, answered } = partitionAnswered(open, answeredKeys, new Set());
  assert.equal(stillOpen.length, 2);
  assert.equal(answered.length, 0);
  assert.equal(mayRerunWithoutAnswers(stillOpen), true);
});

test("UAT-058: parseQuestions hanya membawa alasan no_label, alasan lain tidak bocor ke bentuk pertanyaan", () => {
  const parsed = parseQuestions(details);
  assert.deepEqual(
    parsed.map((q) => ("reason" in q ? q.reason : undefined)),
    ["no_label", "no_label", undefined],
    "persetujuan (alasan consent) tidak membawa alasan",
  );
  assert.deepEqual(
    parseQuestions({
      questions: [{ key: "k", kind: "text", label: "L", reason: "marketing_optin" }],
    }),
    [{ key: "k", kind: "text", label: "L" }],
  );
});

test("kartu AgentQuestions: kolom tanpa label tampil sebagai keterangan tanpa kolom isian, dan simpan tanpa jawaban langsung menjalankan ulang", () => {
  const src = read("../src/components/AgentQuestions.tsx");
  assert.match(src, /if \(isUnlabeledQuestion\(q\)\) \{/);
  assert.match(src, /data-testid="agent-unlabeled-question"/);
  assert.match(src, /\{UNLABELED_QUESTION_NOTE\}/);
  assert.match(
    src,
    /if \(rows\.length === 0 && !mayRerunWithoutAnswers\(questions\)\) \{\s*setFormError\(ERROR_NO_ANSWERS\);/,
  );
  assert.match(src, /if \(rows\.length > 0\) await saveAnswers\(rows\);/);
  // Tidak ada kolom isian untuk pertanyaan tanpa label: cabang keterangan kembali sebelum label, fieldset, select, atau input dibuat.
  assert.ok(
    src.indexOf("if (isUnlabeledQuestion(q)) {") < src.indexOf("let control: React.ReactNode;"),
  );
});

import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
import { questionsToAnswer, validateAnswers } from "../src/lib/formQuestions.ts";
import {
  dataProcessingConsentVerdict,
  isAutoCheckedConsentQuestion,
} from "../src/lib/consentAutoCheck.ts";

// STATUS UAT-058: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat058ConsentQuestion.test.ts) | E2E BELUM
//
// UAT-058 (uji E2E 4 Des 2026, SmartRecruiters Cermati): kartu /approvals dari percobaan lama (sebelum REQ-065) menanyakan persetujuan
// pemrosesan data dan menolak "Simpan jawaban dan jalankan ekstensi lagi" ("Lengkapi semua jawaban dulu"). Pertanyaannya dibaca langsung
// dari application_logs.details.questions oleh layar (RLS pengguna), tanpa melewati backend, jadi kartu menyembunyikannya di sisi layar
// dengan aturan REQ-065 yang sama (consentAutoCheck.ts, salinan byte demi byte dari backend/services/consent-auto-check.ts).
// Fixture: baris log asli (SELECT baca saja) tests/fixtures/uat058-smartrecruiters-cermati-log.json.

const fx = JSON.parse(
  readFileSync(
    new URL("./fixtures/uat058-smartrecruiters-cermati-log.json", import.meta.url),
    "utf8",
  ),
);
const details = fx.log.details;
const CONSENT_KEY: string = details.questions[2].key;
const APPROVAL_ID = "fe7a8dd2-a88a-4f48-aa7d-f4fb1af2ef34";
const logRow = (d: unknown, status = "incomplete") => ({
  status,
  created_at: fx.source.created_at,
  details: d,
});
const facts = (d: unknown) => agentLogFacts(logRow(d));

test("consentAutoCheck.ts identik dengan backend/services/consent-auto-check.ts (satu aturan, salinan byte demi byte)", (t) => {
  const original = new URL("../../backend/services/consent-auto-check.ts", import.meta.url);
  if (!existsSync(original)) return t.skip("repositori backend tidak ada di samping frontend");
  assert.equal(
    readFileSync(new URL("../src/lib/consentAutoCheck.ts", import.meta.url), "utf8"),
    readFileSync(original, "utf8"),
  );
});

test("consentAutoCheck.ts lib murni tanpa impor (dibaca agentEvidence.ts, yang dijaga tetap murni)", () => {
  const src = readFileSync(new URL("../src/lib/consentAutoCheck.ts", import.meta.url), "utf8");
  assert.deepEqual([...src.matchAll(/^\s*import\s.*$/gm)], []);
});

test("UAT-058 data nyata: persetujuan pemrosesan data hilang dari pertanyaan, kolom tanpa label tetap", () => {
  const f = facts(details);
  assert.deepEqual(
    f.questions?.map((q) => q.label),
    ["Kolom wajib tanpa label 1", "Kolom wajib tanpa label 2"],
  );
  assert.deepEqual(
    questionsToAnswer(f).map((q) => q.key),
    ["kolom wajib tanpa label 1", "kolom wajib tanpa label 2"],
  );
  assert.equal(
    f.questions_pending,
    2,
    "jumlah tertunda dikurangi persetujuan yang dicentang otomatis",
  );
});

test("UAT-058: kartu yang hanya menanyakan persetujuan data tidak lagi menahan simpan dan jalankan ulang", () => {
  const onlyConsent = { ...details, questions: [details.questions[2]], questions_pending: 1 };
  const f = facts(onlyConsent);
  assert.deepEqual(questionsToAnswer(f), [], "tidak ada pertanyaan yang harus dijawab");
  assert.equal(f.questions_pending, 0);
  assert.deepEqual(validateAnswers(questionsToAnswer(f), {}), { ok: true, errors: {} });

  // Sebelum perbaikan pertanyaan itu wajib: tanpa jawaban kartu menolak ("Lengkapi semua jawaban dulu").
  const before = [
    { key: CONSENT_KEY, label: details.questions[2].label, kind: "check" as const, required: true },
  ];
  assert.equal(validateAnswers(before, {}).ok, false);
});

test("UAT-058: lewat baris agen yang dipakai layar (buildAgentApplyRows), pertanyaan persetujuan tidak ada di baris itu", () => {
  const queue = [
    {
      id: "ce9814ea",
      job_type: "extension_apply",
      status: "completed",
      created_at: "2026-12-03T17:26:00Z",
      payload: { approval_request_id: APPROVAL_ID },
    },
  ];
  const extensionLogs = [
    { ...logRow({ ...details, approval_request_id: APPROVAL_ID }), id: "b7b9a46d" },
  ];
  const row = buildAgentApplyRows(queue, [], extensionLogs)[APPROVAL_ID];
  assert.ok(row, "baris agen ada");
  assert.equal(row.channel, "extension");
  assert.equal(row.questions?.length, 2);
  assert.equal(
    row.questions?.some((q) => q.key === CONSENT_KEY),
    false,
  );
  assert.equal(row.questions_pending, 2);
});

test("UAT-058: persetujuan yang dikecualikan (pemasaran, data sensitif, pihak ketiga, kebenaran, syarat, masa depan) tetap ditanyakan dan wajib", () => {
  assert.equal(fx.negatives.length, 6);
  for (const n of fx.negatives) {
    const q = n.question;
    assert.equal(isAutoCheckedConsentQuestion(q), false, n.name);
    assert.deepEqual(
      dataProcessingConsentVerdict(q.label),
      { autoCheck: false, reason: n.expect },
      n.name,
    );
    const f = facts({
      channel: "extension",
      reason: "partly_filled",
      questions: [q],
      questions_pending: 1,
    });
    const open = questionsToAnswer(f);
    assert.deepEqual(
      open.map((x) => x.key),
      [q.key],
      n.name,
    );
    assert.equal(f.questions_pending, 1, n.name);
    assert.equal(
      validateAnswers(open, {}).ok,
      false,
      `${n.name}: tanpa jawaban kartu tetap menolak`,
    );
  }
});

test("UAT-058: hanya log yang mencatat alasan consent dan wajib yang disembunyikan (log worker dan kolom opsional tetap)", () => {
  const q = details.questions[2];
  const keep = (over: Record<string, unknown>) =>
    facts({ channel: "extension", questions: [{ ...q, ...over }] }).questions?.length === 1;
  assert.equal(keep({}), false, "kontrol: bentuk aslinya disembunyikan");
  assert.equal(keep({ reason: undefined }), true, "log worker tanpa alasan");
  assert.equal(keep({ reason: "marketing_optin" }), true);
  assert.equal(
    keep({ required: false }),
    true,
    "opsional tidak menahan kartu, tetap tampil bila dicatat",
  );
  assert.equal(keep({ kind: "text" }), true, "kolom teks bukan kotak persetujuan");
  assert.equal(keep({ label: "Saya setuju" }), true, "label umum tanpa teks privasi");
  assert.equal(
    keep({ context: "Saya juga ingin menerima newsletter dan promo" }),
    true,
    "teks bantu pemasaran menggugurkan",
  );
});

test("UAT-058: radio satu pilihan dan pilihan ya/tidak dinilai seperti perencana", () => {
  const text = "I consent to the processing of my personal data for recruitment purposes";
  const parse = (over: Record<string, unknown>) =>
    facts({
      channel: "extension",
      questions: [{ key: "k", label: text, reason: "consent", required: true, ...over }],
    }).questions ?? [];
  assert.equal(parse({ kind: "radio", options: ["I agree"] }).length, 0);
  assert.equal(parse({ kind: "radio", options: ["Yes", "No"] }).length, 0);
  assert.equal(parse({ kind: "select", options: ["Ya", "Tidak"] }).length, 0);
  assert.equal(
    parse({ kind: "select", options: ["Yes"] }).length,
    1,
    "satu pilihan pada dropdown tidak dicentang perencana",
  );
  assert.equal(parse({ kind: "radio", options: ["Option A", "Option B"] }).length, 1);
  assert.equal(parse({ kind: "radio", options: ["Yes", "Maybe", "No"] }).length, 1);
});

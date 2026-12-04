import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
import { mayRerunWithoutAnswers, parseQuestions, questionsToAnswer, validateAnswers } from "../src/lib/formQuestions.ts";
import { isUploadRestrictionText } from "../src/lib/uploadRestriction.ts";
import { placeApproval } from "../src/lib/approvalTabs.ts";

// STATUS UAT-027: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat027UploadHelperQuestion.test.ts) | E2E BELUM
//
// UAT-027 (persetujuan Grab, SmartRecruiters, 3 Des 2026): kartu lama memuat pertanyaan wajib palsu "10MB size limit" (petunjuk unggahan
// yang dibaca ekstensi lama sebagai label kolom). "Simpan jawaban dan jalankan ekstensi lagi" menolak ("Isi jawaban ini", "Lengkapi semua
// jawaban wajib"), jadi satu-satunya jalan adalah mengarang jawaban atau menutup kartu. Perencana backend sudah berhenti menanyakannya
// (UAT-034), tetapi layar membaca log lama langsung, jadi petunjuk itu dibuang saat dibaca, seperti UAT-058 membuang persetujuan data.
// Fixture: dua baris log asli (SELECT baca saja) tests/fixtures/uat027-grab-10mb-log.json.

const fx = JSON.parse(readFileSync(new URL("./fixtures/uat027-grab-10mb-log.json", import.meta.url), "utf8"));
const realLog = (i = 0) => ({ status: fx.logs[i].status, created_at: fx.logs[i].created_at, details: fx.logs[i].details });
const facts = (details: unknown, status = "incomplete") => agentLogFacts({ status, created_at: "2026-12-03T04:44:22Z", details });

test("uploadRestriction.ts: aturan identik dengan backend (ekspresi reguler dan fungsi, teks sama persis)", (t) => {
  const original = new URL("../../backend/services/extension-file-targets.ts", import.meta.url);
  if (!existsSync(original)) return t.skip("repositori backend tidak ada di samping frontend");
  const back = readFileSync(original, "utf8");
  const front = readFileSync(new URL("../src/lib/uploadRestriction.ts", import.meta.url), "utf8");
  const regexOf = (src: string) => src.match(/const UPLOAD_RESTRICTION_RE =\s*\n?\s*(\/.*\/i)/)?.[1];
  assert.ok(regexOf(back), "ekspresi di backend terbaca");
  assert.equal(regexOf(front)?.replace(/;$/, ""), regexOf(back));
  assert.match(back, /UPLOAD_RESTRICTION_RE\.test\(String\(raw \?\? ''\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)\)/);
  assert.match(front, /UPLOAD_RESTRICTION_RE\.test\(String\(raw \?\? ""\)\.replace\(\/\\s\+\/g, " "\)\.trim\(\)\)/);
});

test("uploadRestriction.ts: lib murni tanpa impor (dibaca agentEvidence.ts, yang dijaga tetap murni)", () => {
  const src = readFileSync(new URL("../src/lib/uploadRestriction.ts", import.meta.url), "utf8");
  assert.deepEqual([...src.matchAll(/^\s*import\s.*$/gm)], []);
});

test("isUploadRestrictionText: petunjuk unggahan dikenali, pertanyaan asli tidak", () => {
  for (const hint of ["10MB size limit", "Max 5MB", "Maks. 2 MB", "(max. 5MB)", "File size limit: 10MB", "Accepted file types: pdf, doc", "  10MB   size limit "]) {
    assert.equal(isUploadRestrictionText(hint), true, hint);
  }
  for (const real of ["Resume", "City", "Phone number", "How many MB of RAM do you need", "Kolom wajib tanpa label 1", "Location", "", "Expected salary (IDR)"]) {
    assert.equal(isUploadRestrictionText(real), false, real);
  }
  assert.equal(isUploadRestrictionText(undefined as unknown as string), false);
});

test("UAT-027 data nyata: '10MB size limit' tidak lagi jadi pertanyaan, kolom tanpa label tinggal sebagai catatan", () => {
  for (const i of [0, 1]) {
    const f = facts(fx.logs[i].details);
    assert.deepEqual(
      f.questions?.map((q) => q.label),
      ["Kolom wajib tanpa label 1"],
      `log ${fx.logs[i].source.log_id_prefix}`,
    );
    assert.equal(f.questions?.[0].reason, "no_label", "label cadangan perencana dibaca sebagai kolom tanpa label walau reason lama free_text");
    assert.equal(f.questions_pending, 1, "jumlah tertunda dikurangi petunjuk yang dibuang");
    assert.deepEqual(f.remaining_required, ["Kolom wajib tanpa label 1"], "petunjuk unggahan bukan kolom wajib yang belum terisi");
  }
});

test("UAT-027: kartu lama bisa disimpan dan dijalankan ulang tanpa mengarang jawaban (sebelumnya 'Isi jawaban ini')", () => {
  const f = facts(fx.logs[0].details);
  const open = questionsToAnswer(f);
  assert.equal(open.length, 1);
  assert.equal(mayRerunWithoutAnswers(open), true);
  assert.deepEqual(validateAnswers(open, {}), { ok: true, errors: {} });

  // Sebelum perbaikan: parseQuestions apa adanya mewajibkan jawaban untuk kedua butir (fixture asli, tanpa penyaring).
  const raw = fx.logs[0].details.questions.map((q: any) => ({ key: q.key, label: q.label, kind: "text" as const, required: true }));
  const before = validateAnswers(raw, {});
  assert.equal(before.ok, false);
  assert.equal(before.errors["10mb size limit"], "Isi jawaban ini.");
});

test("UAT-027: lewat baris agen yang dipakai layar (buildAgentApplyRows) petunjuk itu tidak ada", () => {
  const approvalId = fx.logs[0].details.approval_request_id;
  const queue = [{ id: "q1", job_type: "extension_apply", status: "completed", created_at: "2026-12-03T04:40:00Z", payload: { approval_request_id: approvalId } }];
  const row = buildAgentApplyRows(queue, [], [realLog(0)])[approvalId];
  assert.ok(row);
  assert.deepEqual(row.questions?.map((q) => q.label), ["Kolom wajib tanpa label 1"]);
  assert.equal(row.questions_pending, 1);
  assert.deepEqual(row.remaining_required, ["Kolom wajib tanpa label 1"]);
});

test("UAT-027: kartu lama yang masih berlaku tetap di Menunggu dengan jalan keluar (butuh tindakan), tidak buntu", () => {
  const approvalId = fx.logs[0].details.approval_request_id;
  const queue = [{ id: "q1", job_type: "extension_apply", status: "completed", created_at: "2026-12-03T04:40:00Z", payload: { approval_request_id: approvalId } }];
  const row = buildAgentApplyRows(queue, [], [realLog(0)])[approvalId];
  const now = Date.parse("2026-12-03T05:00:00Z");
  const placed = placeApproval({ status: "approved", expires_at: "2026-12-04T04:00:00Z" }, { agent: row, agentKnown: true, now });
  assert.equal(placed.tab, "pending");
  assert.equal(placed.stage, "needs_action");
});

test("UAT-027: pertanyaan asli yang kebetulan menyebut MB tetap ditanyakan dan wajib", () => {
  const f = facts({
    channel: "extension",
    reason: "partly_filled",
    questions: [
      { key: "how many mb of ram do you need", kind: "text", label: "How many MB of RAM do you need", required: true },
      { key: "10mb size limit", kind: "text", label: "10MB size limit", required: true },
    ],
    questions_pending: 2,
    remaining_required: ["How many MB of RAM do you need", "10MB size limit", "Location"],
  });
  assert.deepEqual(f.questions?.map((q) => q.label), ["How many MB of RAM do you need"]);
  assert.equal(f.questions?.[0].reason, undefined);
  assert.equal(f.questions_pending, 1);
  assert.deepEqual(f.remaining_required, ["How many MB of RAM do you need", "Location"]);
  assert.equal(validateAnswers(questionsToAnswer(f), {}).ok, false, "pertanyaan asli tetap wajib dijawab");
});

test("UAT-027: log worker (bukan ekstensi) dan jumlah tertunda yang kosong diperlakukan sama; hitungan tidak pernah negatif", () => {
  const worker = facts({ reason: "required_questions", questions: [{ key: "10mb size limit", kind: "text", label: "10MB size limit", required: true }], questions_pending: 1 });
  assert.deepEqual(worker.questions, []);
  assert.equal(worker.questions_pending, 0);

  const noPending = facts({ channel: "extension", questions: [{ key: "10mb size limit", kind: "text", label: "10MB size limit" }] });
  assert.deepEqual(noPending.questions, []);
  assert.equal("questions_pending" in noPending, false, "tanpa jumlah tertunda di log, tidak dikarang");

  const lowCount = facts({ channel: "extension", questions: [{ key: "10mb size limit", kind: "text", label: "10MB size limit" }], questions_pending: 0 });
  assert.equal(lowCount.questions_pending, 0);
});

test("UAT-027: label cadangan 'Kolom wajib tanpa label N' dengan reason free_text dikenali; tanpa reason atau label lain tidak (keputusan UAT-058)", () => {
  const parsed = parseQuestions([
    { key: "kolom wajib tanpa label 1", kind: "text", label: "Kolom wajib tanpa label 1", reason: "free_text", required: true },
    { key: "kolom wajib tanpa label 2", kind: "text", label: "Kolom wajib tanpa label 2", required: true },
    { key: "kolom wajib tanpa label", kind: "text", label: "Kolom wajib tanpa label", required: true },
    { key: "why", kind: "text", label: "Why do you want this job?", reason: "free_text", required: true },
  ]);
  assert.deepEqual(parsed.map((q) => q.reason), ["no_label", undefined, undefined, undefined]);
});

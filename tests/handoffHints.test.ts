import { test } from "node:test";
import assert from "node:assert/strict";
import { describeAgentApply, describeLogOutcome, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { panelActions } from "../src/lib/outcomeActions.ts";

/**
 * Petunjuk kartu tidak boleh menunjuk tombol yang tidak terlihat. "Klik Lanjutkan di ekstensi" disembunyikan selama kartu
 * menampilkan formulir pertanyaan (outcomeActions.ts, hasOwnForm).
 */

const NOW = Date.parse("2026-11-29T04:30:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const URL_OK = "https://boards.greenhouse.io/binance/jobs/1";
const QUESTION = { key: "gaji", label: "Ekspektasi gaji", kind: "text" };
const FILE_Q = { key: "cv", label: "Unggah CV secara manual", kind: "file" };
const SECRET_Q = { key: "nik", label: "NIK", kind: "secret_skip" };

function row(details: Record<string, unknown>, extra: Partial<AgentApplyRow> = {}): AgentApplyRow {
  return { status: "completed", queue_job_id: "q1", job_type: "apply", ...agentLogFacts({ status: "incomplete", created_at: iso(NOW - 60_000), details }), ...extra };
}

const actionsFor = (r: AgentApplyRow, platform = "greenhouse", jobUrl: string | null = URL_OK) =>
  panelActions({ stage: "needs_action", approvalStatus: "approved", row: r, jobUrl, platform });

const CLICK_HINT = /Klik Lanjutkan di ekstensi/;
const ANSWER_FIRST = /Jawab pertanyaan di bawah, lalu lanjutkan di Ekstensi Browser/;

// ---- Item 6: petunjuk tidak menunjuk tombol yang tersembunyi -------------------------------------------

test("pengalihan umum tanpa pertanyaan: petunjuk menyuruh klik Lanjutkan di ekstensi, dan tombolnya ada", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true });
  const view = describeAgentApply(r, NOW);
  assert.match(view.hint, CLICK_HINT);
  assert.ok(actionsFor(r).includes("continue_extension"));
});

test("pengalihan umum dengan pertanyaan menunggu: petunjuk menyuruh menjawab dulu, dan tombol Lanjutkan memang tersembunyi", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true, questions: [QUESTION], questions_pending: 1 });
  const view = describeAgentApply(r, NOW);
  assert.match(view.hint, ANSWER_FIRST);
  assert.doesNotMatch(view.hint, CLICK_HINT);
  assert.ok(!actionsFor(r).includes("continue_extension"), "tombolnya tersembunyi oleh formulir pertanyaan");
});

test("unggah berkas (Google Form) dengan dan tanpa pertanyaan: dua keadaan, dua petunjuk yang cocok dengan tombolnya", () => {
  const plain = row({ reason: "file_upload_required" });
  assert.match(describeLogOutcome(plain)!.hint, CLICK_HINT);
  assert.ok(actionsFor(plain, "google_forms", "https://docs.google.com/forms/d/e/abc/viewform").includes("continue_extension"));

  const asking = row({ reason: "file_upload_required", questions: [QUESTION], questions_pending: 1 });
  const hint = describeLogOutcome(asking)!.hint;
  assert.match(hint, ANSWER_FIRST);
  assert.doesNotMatch(hint, CLICK_HINT);
  assert.match(hint, /unggah berkas/);
  assert.ok(!actionsFor(asking, "google_forms", "https://docs.google.com/forms/d/e/abc/viewform").includes("continue_extension"));
});

test("pertanyaan berkas dan kolom rahasia tidak dijawab di kartu: tidak mengubah petunjuk dan tombol Lanjutkan tetap ada", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true, questions: [FILE_Q, SECRET_Q], questions_pending: 2 });
  assert.match(describeAgentApply(r, NOW).hint, CLICK_HINT);
  assert.ok(actionsFor(r).includes("continue_extension"));
});

test("petunjuk 'Klik Lanjutkan' hanya muncul bila tombolnya muncul, di semua kombinasi pertanyaan dan alasan pengalihan", () => {
  for (const reason of ["file_upload_required", "no_fields_filled", "partly_filled", "external_redirect"]) {
    for (const questions of [[], [QUESTION], [FILE_Q], [QUESTION, FILE_Q]]) {
      const r = row({ reason, extension_handoff: true, questions, questions_pending: questions.length });
      const view = describeLogOutcome(r);
      if (!view || !CLICK_HINT.test(view.hint)) continue;
      assert.ok(actionsFor(r).includes("continue_extension"), `${reason} dengan ${questions.length} pertanyaan: petunjuk menunjuk tombol yang tidak ada`);
    }
  }
});

test("log yang sudah terkirim tidak lagi menghitung pertanyaan: petunjuk sukses dipakai apa adanya", () => {
  const sent = agentLogFacts({ status: "success", created_at: iso(NOW), details: { extension_handoff: true, questions: [QUESTION] } });
  const view = describeLogOutcome(sent)!;
  assert.equal(view.tone, "sent");
  assert.doesNotMatch(view.hint, ANSWER_FIRST);
});

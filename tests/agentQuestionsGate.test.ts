import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { buildAgentApplyRows, isMissingQueueTimingColumn } from "../src/lib/agentApplyRows.ts";
import { canShowQuestions, isAgentApplyActive, logIsNewerThanActiveJob, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts";
import { placeApproval } from "../src/lib/approvalTabs.ts";
import { urgentFieldForStage } from "../src/lib/dashboardUrgent.ts";
import { questionsToAnswer } from "../src/lib/formQuestions.ts";

/**
 * Penjaga formulir pertanyaan di kartu Persetujuan (UAT 2 Desember 2026). AgentQuestions dulu menyembunyikan formulir
 * selama ada tugas antrean pending/processing apa pun, sehingga tugas ekstensi yang macet menahan pertanyaan selamanya.
 * Sekarang formulir tampil bila tidak ada tugas yang bekerja, tugasnya basi (ekstensi tidak merespons), atau log yang
 * membawa pertanyaan lebih baru daripada awal tugas aktif.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-02T10:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const APPROVAL = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const QUESTION = { key: "why us", label: "Why do you want to work here?", kind: "textarea", required: true };

const extLog = (createdAt: number, details: Record<string, unknown> = {}) => ({
  status: "ready",
  created_at: iso(createdAt),
  details: { channel: "extension", approval_request_id: APPROVAL, fields_filled: 8, questions: [QUESTION], ...details },
});
const queueRow = (status: string, createdAt: number, extra: Record<string, unknown> = {}) => ({
  id: "q-ext",
  job_type: "extension_apply",
  status,
  error_message: null,
  created_at: iso(createdAt),
  payload: { approval_request_id: APPROVAL },
  ...extra,
});

test("AgentQuestions memakai canShowQuestions, bukan lagi isAgentApplyActive mentah", () => {
  const src = read("../src/components/AgentQuestions.tsx");
  assert.match(src, /import \{ canShowQuestions, type AgentApplyRow \} from "@\/lib\/agentApplyStatus";/);
  assert.match(src, /const active = !canShowQuestions\(row\);/);
  assert.doesNotMatch(src, /isAgentApplyActive/);
  assert.match(src, /if \(active\) return started \? <StartedNote \/> : null;/);
});

test("tanpa tugas aktif: formulir boleh tampil; tugas bekerja dengan log lama: tersembunyi", () => {
  const log = agentLogFacts(extLog(NOW - 20 * 60_000));
  assert.equal(canShowQuestions({ status: "completed", job_type: "extension_apply", ...log }, NOW), true);
  assert.equal(canShowQuestions(null, NOW), true);

  // Tugas ulang baru dibuat sesudah log berisi pertanyaan itu: ekstensi sedang menjawabnya, formulir disembunyikan.
  const rerunning = { status: "pending", job_type: "extension_apply", queue_created_at: iso(NOW - 60_000), ...log };
  assert.equal(isAgentApplyActive(rerunning), true);
  assert.equal(logIsNewerThanActiveJob(rerunning), false);
  assert.equal(canShowQuestions(rerunning, NOW), false);
  // Awal tugas tidak terbaca: log lama tidak dianggap lebih baru (pembaruan optimistis approvals.tsx menyetel null).
  assert.equal(canShowQuestions({ status: "pending", job_type: "extension_apply", queue_created_at: null, ...log }, NOW), false);
});

test("log pembawa pertanyaan lebih baru daripada awal tugas aktif: formulir tampil walau tugas masih processing", () => {
  const row: AgentApplyRow = {
    status: "processing",
    job_type: "extension_apply",
    queue_created_at: iso(NOW - 10 * 60_000),
    heartbeat_at: iso(NOW - 10_000),
    ...agentLogFacts(extLog(NOW - 2 * 60_000)),
  };
  assert.equal(logIsNewerThanActiveJob(row), true);
  assert.equal(canShowQuestions(row, NOW), true);
  assert.equal(questionsToAnswer(row).length, 1);
});

test("tugas ekstensi basi (tanpa denyut lebih dari 5 menit): formulir tampil walau log pertanyaan lebih lama daripada tugas", () => {
  const rows = buildAgentApplyRows(
    [queueRow("processing", NOW - 30 * 60_000, { heartbeat_at: iso(NOW - 12 * 60_000), updated_at: iso(NOW - 12 * 60_000) })],
    [],
    [extLog(NOW - 60 * 60_000)],
  );
  const row = rows[APPROVAL];
  assert.equal(row.status, "processing", "tugas lebih baru daripada log: baris tetap aktif");
  assert.equal(row.heartbeat_at, iso(NOW - 12 * 60_000));
  assert.equal(row.queue_created_at, iso(NOW - 30 * 60_000));
  assert.equal(canShowQuestions(row, NOW), true);

  // Denyut segar pada tugas yang sama: formulir tetap tersembunyi.
  const alive = buildAgentApplyRows([queueRow("processing", NOW - 30 * 60_000, { heartbeat_at: iso(NOW - 20_000) })], [], [extLog(NOW - 60 * 60_000)])[APPROVAL];
  assert.equal(canShowQuestions(alive, NOW), false);
});

test("kartu tugas basi dengan pertanyaan: Perlu tindakanmu dan dihitung sebagai pertanyaan menunggu di banner", () => {
  const row = buildAgentApplyRows([queueRow("processing", NOW - 30 * 60_000, { heartbeat_at: iso(NOW - 12 * 60_000) })], [], [extLog(NOW - 60 * 60_000)])[APPROVAL];
  const approval = { status: "approved", expires_at: iso(NOW + 3_600_000) };
  assert.equal(placeApproval(approval, { agentKnown: true, agent: row, now: NOW }).stage, "needs_action");
  assert.equal(urgentFieldForStage("needs_action", row, NOW), "pendingQuestionsCount");

  const alive = buildAgentApplyRows([queueRow("processing", NOW - 30 * 60_000, { heartbeat_at: iso(NOW - 20_000) })], [], [extLog(NOW - 60 * 60_000)])[APPROVAL];
  assert.equal(urgentFieldForStage("needs_action", alive, NOW), "otherActionCount");
});

test("heartbeat_at dan updated_at kosong atau rusak tidak masuk baris; kueri antrean membaca ulang tanpa kolom yang belum ada", () => {
  const row = buildAgentApplyRows([queueRow("processing", NOW - 60_000, { heartbeat_at: null, updated_at: 12 })], [], [])[APPROVAL];
  assert.equal("heartbeat_at" in row, false);
  assert.equal("queue_updated_at" in row, false);

  assert.equal(isMissingQueueTimingColumn({ code: "42703", message: "column automation_queue.heartbeat_at does not exist" }), true);
  assert.equal(isMissingQueueTimingColumn({ code: "PGRST204", message: "x" }), true);
  assert.equal(isMissingQueueTimingColumn({ message: "Could not find the 'heartbeat_at' column of 'automation_queue' in the schema cache" }), true);
  assert.equal(isMissingQueueTimingColumn({ code: "PGRST301", message: "JWT expired" }), false);
  assert.equal(isMissingQueueTimingColumn(null), false);

  const service = read("../src/services/emailApplyService.ts");
  assert.match(service, /const QUEUE_TIMING_COLUMNS = "updated_at, heartbeat_at";/);
  assert.match(service, /isMissingQueueTimingColumn\(queueFirst\.error\) \? await queueQuery\(QUEUE_COLUMNS\)/);
});

test("pembaruan optimistis sesudah jawaban dikirim menyetel awal tugas ke null, supaya formulir tidak muncul lagi", () => {
  const page = read("../src/routes/approvals.tsx");
  assert.match(page, /status: 'pending', error_message: null, queue_created_at: null, heartbeat_at: null, queue_updated_at: null/);
});

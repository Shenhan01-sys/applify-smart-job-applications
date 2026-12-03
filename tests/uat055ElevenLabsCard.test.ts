import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
import {
  AGENT_LOADING_LABEL,
  AGENT_PARTIAL_LABEL,
  AGENT_UNREAD_LABEL,
  describeAgentApply,
  describeLoadingAgent,
  describeUnreadAgent,
  type AgentApplyRow,
} from "../src/lib/agentApplyStatus.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { STAGE_LABEL, STATUS_LOADING_LABEL, placeApproval, placementContextFromData, splitApprovalTabs } from "../src/lib/approvalTabs.ts";
import { agentRunCardView, formGapLabels, type AgentRunRow } from "../src/lib/agentRunCard.ts";
import { answeredButStillAsked, partitionAnswered, questionsToAnswer, EDIT_ANSWER_LABEL } from "../src/lib/formQuestions.ts";
import { panelActions } from "../src/lib/outcomeActions.ts";
import { canFinishByHand, cardActions } from "../src/lib/selfFillActions.ts";
import { keepAgentRowsWhenUnreadable } from "../src/lib/agentApplyRows.ts";

// UAT-055: kartu /approvals ElevenLabs (Ashby, persetujuan 2c0f1d4e). Semua data dari baris production
// (tests/fixtures/uat055-elevenlabs-ashby.json): antrean, log percobaan, jalan agen ekstensi, dan jawaban tersimpan.
const fx = JSON.parse(readFileSync(new URL("./fixtures/uat055-elevenlabs-ashby.json", import.meta.url), "utf8"));
const APPROVAL_ID: string = fx.approval.id;
const JOB_URL: string = fx.job_url;
// Sebelum masa berlaku habis (4 Des 15.42 UTC) dan sesudah percobaan terakhir (3 Des 15.56 UTC).
const NOW = Date.parse("2026-12-03T17:00:00Z");

const extensionLogs = fx.logs.filter((l: any) => l.details?.channel === "extension");
const workerLogs = fx.logs.filter((l: any) => typeof l.details?.queue_job_id === "string" && l.details?.channel !== "extension");
const rows = buildAgentApplyRows(fx.queue, workerLogs, extensionLogs);
const row: AgentApplyRow = rows[APPROVAL_ID];
const latestRun = fx.agent_runs[fx.agent_runs.length - 1] as AgentRunRow;
const runWith = (over: Partial<AgentRunRow> = {}): AgentRunRow => ({ ...latestRun, ...over });

test("UAT-055 data nyata: log terbaru (cab828c1) dipilih, bukan log ready lama dengan isi serupa", () => {
  assert.ok(row, "baris agen ada untuk persetujuan ini");
  assert.equal(row.log_status, "incomplete");
  assert.equal(row.reason, "partly_filled");
  assert.equal(row.channel, "extension");
  assert.deepEqual(row.remaining_required, ["Location"]);
  assert.equal(row.logged_at, "2026-12-03T15:56:31.522898+00:00");
  assert.equal(row.job_type, "extension_apply");
});

test("UAT-055 status terbaca benar: Perlu tindakanmu, Terisi sebagian, tidak ada klaim lengkap", () => {
  const view = describeAgentApply(row, NOW);
  assert.equal(view.label, AGENT_PARTIAL_LABEL);
  assert.equal(view.tone, "manual");
  assert.match(view.hint, /Isian wajib yang belum terisi: Location/);
  assert.doesNotMatch(view.hint, /sudah lengkap|siap dikirim/);
  const placed = placeApproval(fx.approval, { agent: row, agentKnown: true, now: NOW });
  assert.equal(placed.stage, "needs_action");
  assert.equal(placed.label, "Perlu tindakanmu");
  assert.equal(placed.tab, "pending");
});

test("UAT-055 kartu jalan agen: ringkasan model 'sudah lengkap' tidak tampil bila log isian mencatat Location kosong", () => {
  const run = runWith();
  assert.match(run.summary ?? "", /sudah lengkap dan siap dikirim/, "bahan tes: ringkasan model memang mengklaim lengkap");
  const gaps = formGapLabels(row);
  assert.deepEqual(gaps, ["Location"]);
  const view = agentRunCardView(run, row)!;
  assert.equal(view.tone, "warning");
  assert.notEqual(view.title, "Agen selesai melengkapi formulir");
  assert.match(view.title, /belum/i);
  assert.match(view.body, /Location/);
  assert.equal(view.agentMessage, null, "teks model yang bertentangan dengan log tidak ditampilkan");
  for (const text of [view.title, view.body, view.agentMessage ?? ""]) assert.doesNotMatch(text, /sudah lengkap|siap dikirim|menunggu persetujuanmu/);
  assert.equal(view.canContinue, false);
  assert.equal(view.needsInput, false);
});

test("UAT-055 semua jalan agen sukses pada approval ini diberi peringatan yang sama bila log terbaru menyebut kolom kosong", () => {
  for (const run of fx.agent_runs as AgentRunRow[]) {
    const view = agentRunCardView(run, row)!;
    assert.equal(view.tone, "warning", run.id);
    assert.doesNotMatch(view.body, /sudah lengkap|siap dikirim/, run.id);
  }
});

test("UAT-055 kartu jalan agen tetap sukses bila log isian tidak menyebut kolom kosong atau tidak ada", () => {
  const clean = agentLogFacts({ status: "ready", created_at: "2026-12-03T15:57:00Z", details: { channel: "extension", remaining_required: [], questions: [] } });
  const ok = agentRunCardView(runWith(), clean)!;
  assert.equal(ok.tone, "success");
  assert.equal(ok.title, "Agen selesai melengkapi formulir");
  assert.match(ok.body, /menunggu persetujuanmu/);
  const none = agentRunCardView(runWith())!;
  assert.equal(none.tone, "success", "tanpa data log (kompatibel dengan pemanggil lama)");
  // Pertanyaan opsional tidak dihitung kekurangan; log worker/kirim sukses tidak menahan.
  const optional = agentLogFacts({ status: "incomplete", created_at: "2026-12-03T15:57:00Z", details: { channel: "extension", reason: "partly_filled", questions: [{ key: "x", label: "If other", kind: "text", required: false }] } });
  assert.deepEqual(formGapLabels(optional), []);
  const sent = agentLogFacts({ status: "success", created_at: "2026-12-03T15:57:00Z", details: { channel: "extension", remaining_required: ["Location"] } });
  assert.deepEqual(formGapLabels(sent), []);
});

test("UAT-055 log isian yang lebih lama daripada jalan agen tidak membantah jalan agen yang lebih baru", () => {
  const older = agentLogFacts({ status: "incomplete", created_at: "2026-12-03T15:30:00Z", details: { channel: "extension", reason: "partly_filled", remaining_required: ["Location"] } });
  const view = agentRunCardView(runWith({ updated_at: "2026-12-03T15:56:29.132+00:00" }), older)!;
  assert.equal(view.tone, "success", "log 26 menit lebih tua dari jalan itu: bukan bukti tentang jalan ini");
  const sameAttempt = agentRunCardView(runWith({ updated_at: "2026-12-03T15:56:29.132+00:00" }), row)!;
  assert.equal(sameAttempt.tone, "warning", "log ditulis 2 detik sesudah jalan selesai: percobaan yang sama");
});

test("UAT-055 'Status belum terbaca' bukan label saat data masih dimuat; gagal baca tetap berlabel belum terbaca", () => {
  const loading = placeApproval(fx.approval, { agentKnown: false, agentLoading: true, now: NOW });
  assert.equal(loading.stage, "checking");
  assert.equal(loading.label, STATUS_LOADING_LABEL);
  assert.notEqual(loading.label, STAGE_LABEL.checking);
  const failed = placeApproval(fx.approval, { agentKnown: false, now: NOW });
  assert.equal(failed.stage, "checking");
  assert.equal(failed.label, "Status belum terbaca");
  // Data sudah terbaca: baris ada, label benar walau agentLoading masih terbawa.
  assert.equal(placeApproval(fx.approval, { agent: row, agentKnown: true, agentLoading: true, now: NOW }).stage, "needs_action");
  const data = { agent: {}, used: new Set<string>(), jobs: {}, testMode: new Set<string>(), agentKnown: false, agentLoading: true, notQueued: {} };
  const ctx = placementContextFromData(data, APPROVAL_ID);
  assert.equal(ctx.agentLoading, true);
  const tabs = splitApprovalTabs([fx.approval], () => ctx, NOW);
  assert.equal(tabs.pending[0].placement.label, STATUS_LOADING_LABEL);
  assert.equal(describeLoadingAgent().label, AGENT_LOADING_LABEL);
  assert.doesNotMatch(describeLoadingAgent().hint, /Muat ulang status/);
  assert.equal(describeUnreadAgent().label, AGENT_UNREAD_LABEL);
});

test("UAT-055 jawaban Location tersimpan sebelum percobaan: kartu menandainya 'sudah dijawab', bukan membuka kolom", () => {
  const questions = questionsToAnswer(row);
  assert.deepEqual(questions.map((q) => q.key), ["location"]);
  const answered = answeredButStillAsked(questions, fx.saved_answers, { approvalId: APPROVAL_ID, ranAt: row.logged_at });
  assert.deepEqual([...answered], ["location"]);
});

test("UAT-055 tindakan kartu: Coba lagi, Lanjutkan di ekstensi, Sudah terkirim, Tutup, dan Buka formulir semuanya ada", () => {
  const questions = questionsToAnswer(row);
  const answered = answeredButStillAsked(questions, fx.saved_answers, { approvalId: APPROVAL_ID, ranAt: row.logged_at });
  const input = { stage: "needs_action" as const, approvalStatus: "approved", row, jobUrl: JOB_URL, platform: "ashby", now: NOW, answeredKeys: answered };
  // Penyebab UAT-055: panel biasa tidak memberi Sudah terkirim di keadaan ini.
  assert.ok(!panelActions(input).includes("confirm_sent"), "bahan tes: panel dasar tidak punya Sudah terkirim");
  const actions = cardActions(input);
  for (const id of ["rerun", "continue_extension", "confirm_sent", "close", "open_form"] as const) assert.ok(actions.includes(id), `${id} ada: ${actions.join(",")}`);
  assert.ok(actions.indexOf("confirm_sent") < actions.indexOf("close"), "Sudah terkirim sebelum Tutup");
  assert.equal(canFinishByHand(input), true);
  // Sebelum jawaban tersimpan terbaca (answeredKeys kosong), kartu tetap punya Sudah terkirim dan Tutup.
  const before = cardActions({ ...input, answeredKeys: null });
  assert.ok(before.includes("confirm_sent") && before.includes("close"));
});

test("UAT-055 tindakan Sudah terkirim tidak ditawarkan saat agen bekerja atau lamaran bukan lewat ekstensi", () => {
  const active: AgentApplyRow = { ...row, status: "processing", queue_created_at: "2026-12-03T16:59:00Z", heartbeat_at: "2026-12-03T16:59:30Z" };
  assert.equal(canFinishByHand({ stage: "needs_action", approvalStatus: "approved", row: active, now: NOW }), false);
  assert.equal(canFinishByHand({ stage: "needs_action", approvalStatus: "pending", row, now: NOW }), false);
  assert.equal(canFinishByHand({ stage: "needs_action", approvalStatus: "approved", row: { ...row, channel: undefined }, now: NOW }), false);
  assert.equal(canFinishByHand({ stage: "filled_not_sent", approvalStatus: "approved", row, now: NOW }), false);
});

test("UAT-055 jawaban tersimpan yang keliru bisa diubah: pertanyaan dikembalikan ke formulir hanya bila pengguna memilih Ubah jawaban", () => {
  const questions = questionsToAnswer(row);
  const answeredKeys = answeredButStillAsked(questions, fx.saved_answers, { approvalId: APPROVAL_ID, ranAt: row.logged_at });
  const initial = partitionAnswered(questions, answeredKeys, new Set());
  assert.deepEqual(initial.open.map((q) => q.key), []);
  assert.deepEqual(initial.answered.map((q) => q.key), ["location"]);
  const editing = partitionAnswered(questions, answeredKeys, new Set(["location"]));
  assert.deepEqual(editing.open.map((q) => q.key), ["location"]);
  assert.deepEqual(editing.answered, []);
  assert.equal(EDIT_ANSWER_LABEL, "Ubah jawaban");
  // Kunci tak dikenal pada editing diabaikan.
  assert.deepEqual(partitionAnswered(questions, answeredKeys, new Set(["lain"])).open, []);
});

test("UAT-055 data awal halaman berstatus memuat; hasil bacaan (berhasil atau gagal) mengakhiri status memuat", () => {
  const initial = { agent: {}, agentKnown: false, agentLoading: true };
  const failedRead = { agent: {}, agentKnown: false, agentLoading: false };
  assert.equal(keepAgentRowsWhenUnreadable(initial, failedRead).agentLoading, false, "bacaan pertama gagal: jujur 'belum terbaca'");
  const okRead = { agent: { [APPROVAL_ID]: row }, agentKnown: true, agentLoading: false };
  const merged = keepAgentRowsWhenUnreadable(initial, okRead);
  assert.equal(merged.agentLoading, false);
  assert.equal(merged.agent[APPROVAL_ID], row);
  const service = readFileSync(new URL("../src/services/emailApplyService.ts", import.meta.url), "utf8");
  assert.match(service, /notQueued: \{\}, agentKnown: false, agentLoading: true \}\);/, "data awal = memuat");
  assert.match(service, /const data = \{ \.\.\.emptyEmailApplyData\(\), agentLoading: false \};/, "hasil loadEmailApplyData = tidak memuat lagi");
});

test("UAT-055 pemasangan di kartu: ringkasan agen dicek terhadap log isian, tombol memakai cardActions, memuat tidak berlabel belum terbaca", () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
  const route = read("../src/routes/approvals.tsx");
  assert.match(route, /<AgentRunCard approvalId=\{request\.id\} formFacts=\{emailData\.agent\[request\.id\] \?\? null\} \/>/);
  assert.match(route, /placement\.stage !== 'checking' && <AgentRunCard/);
  assert.match(route, /agentLoading=\{statusLoading\}/);
  assert.match(route, /\{!statusLoading && <OutcomeActions/);
  const actions = read("../src/components/OutcomeActions.tsx");
  assert.match(actions, /import \{ cardActions \} from "@\/lib\/selfFillActions";/);
  assert.match(actions, /const actions = cardActions\(\{ stage, approvalStatus, row, jobUrl, platform, answeredKeys \}\);/);
  assert.doesNotMatch(actions, /panelActions\(/);
  const runCard = read("../src/components/AgentRunCard.tsx");
  assert.match(runCard, /agentRunCardView\(row, formFacts\)/);
});

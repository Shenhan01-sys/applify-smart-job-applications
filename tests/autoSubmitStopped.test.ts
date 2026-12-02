import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTO_SUBMIT_STOPPED_REASON, agentLogFacts } from "../src/lib/agentEvidence.ts";
import {
  AGENT_AUTO_SUBMIT_STOPPED_FALLBACK,
  AGENT_AUTO_SUBMIT_STOPPED_LABEL,
  autoSubmitStoppedHint,
  describeAgentApply,
  describeLogOutcome,
} from "../src/lib/agentApplyStatus.ts";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
import { placeApproval } from "../src/lib/approvalTabs.ts";
import { ACTION_LABEL, panelActions } from "../src/lib/outcomeActions.ts";
import { questionsToAnswer } from "../src/lib/formQuestions.ts";

// -------------------------------------------------------------------------------------------------------------
// Ekstensi Browser melapor kirim otomatisnya berhenti sesudah pengisian `ready` (log ready, details.reason =
// auto_submit_stopped). Kartu menyebut alasannya, bukan kalimat umum "berhenti sebelum kirim", dengan tahap dan tombol sama.
// -------------------------------------------------------------------------------------------------------------

const NOW = Date.parse("2026-12-01T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const APPROVAL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const MESSAGE = "Masih ada kolom wajib yang belum terisi di halaman. Lengkapi dulu, lalu klik Kirim Sekarang di panel.";

const readyLog = (createdAt: number, details: Record<string, unknown> = {}) => ({
  status: "ready",
  created_at: iso(createdAt),
  details: { channel: "extension", approval_request_id: APPROVAL, fields_filled: 16, ...details },
});
const stoppedLog = (createdAt: number, over: Record<string, unknown> = {}) =>
  readyLog(createdAt, {
    reason: AUTO_SUBMIT_STOPPED_REASON,
    auto_submit_code: "missing_required_fields",
    auto_submit_message: MESSAGE,
    ...over,
  });

test("agentLogFacts: pesan dan kode alasan hanya dibaca dari log ekstensi dengan reason auto_submit_stopped", () => {
  const facts = agentLogFacts(stoppedLog(NOW));
  assert.equal(facts.log_status, "ready");
  assert.equal(facts.reason, "auto_submit_stopped");
  assert.equal(facts.channel, "extension");
  assert.equal(facts.auto_submit_code, "missing_required_fields");
  assert.equal(facts.auto_submit_message, MESSAGE);
  assert.equal(facts.fields_filled, 16, "isian dari log ready sebelumnya ikut terbaca");

  // Log worker (tanpa channel extension) atau reason lain: tidak ada pesan.
  assert.equal(agentLogFacts(stoppedLog(NOW, { channel: "worker" })).auto_submit_message, undefined);
  assert.equal(agentLogFacts(readyLog(NOW, { reason: "code_timeout", auto_submit_message: MESSAGE })).auto_submit_message, undefined);
  // Pesan kosong atau bukan teks: tidak ada pesan (kartu memakai kalimat cadangan).
  assert.equal(agentLogFacts(stoppedLog(NOW, { auto_submit_message: "   " })).auto_submit_message, undefined);
  assert.equal(agentLogFacts(stoppedLog(NOW, { auto_submit_message: { x: 1 } })).auto_submit_message, undefined);
  // Teks bebas dipotong.
  assert.equal(agentLogFacts(stoppedLog(NOW, { auto_submit_message: "a".repeat(900) })).auto_submit_message?.length, 300);
});

test("describeLogOutcome: log ready auto_submit_stopped menampilkan pesan ekstensi, bukan teks umum, dengan nada ready", () => {
  const view = describeLogOutcome(agentLogFacts(stoppedLog(NOW)));
  assert.ok(view);
  assert.equal(view.label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);
  assert.equal(view.tone, "ready");
  assert.equal(view.suggestEmail, false);
  assert.ok(view.hint.includes(MESSAGE), view.hint);
  assert.match(view.hint, /Sudah terkirim/, "UAT 2 Des 2026: arahkan pengguna yang mengirim sendiri ke Sudah terkirim");
  assert.doesNotMatch(view.hint, /tekan Coba lagi/, "tombol Coba lagi tidak ada saat kartu menampilkan pertanyaan");
  assert.doesNotMatch(view.hint, /berhenti sebelum kirim/i, "tidak lagi kalimat umum");

  // Tanpa pesan: kalimat cadangan, tetap bukan null.
  const bare = describeLogOutcome(agentLogFacts(stoppedLog(NOW, { auto_submit_message: undefined })));
  assert.equal(bare?.label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);
  assert.ok(bare?.hint.includes(AGENT_AUTO_SUBMIT_STOPPED_FALLBACK));

  // Log ready biasa dan log worker dengan reason yang sama tetap tidak punya hasil khusus.
  assert.equal(describeLogOutcome(agentLogFacts(readyLog(NOW))), null);
  assert.equal(describeLogOutcome(agentLogFacts(stoppedLog(NOW, { channel: "worker" }))), null);
});

test("autoSubmitStoppedHint: pesan tanpa tanda baca akhir diberi titik, pesan kosong memakai kalimat cadangan", () => {
  assert.match(autoSubmitStoppedHint("Tab hilang"), /Tab hilang\. Periksa/);
  assert.match(autoSubmitStoppedHint("Tab hilang."), /Tab hilang\. Periksa/);
  assert.ok(autoSubmitStoppedHint(null).includes(AGENT_AUTO_SUBMIT_STOPPED_FALLBACK));
});

test("kartu: log berhenti yang lebih baru menggantikan log ready lama; label dan alasan tampil, tahap Terisi belum terkirim dengan Coba lagi dan Tutup", () => {
  const queue = [{ id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: iso(NOW - 120_000), payload: { approval_request_id: APPROVAL } }];
  // Log terbaru lebih dulu (kueri halaman mengurutkan menurun): berhenti (NOW) lalu ready (NOW - 60 detik).
  const rows = buildAgentApplyRows(queue, [], [stoppedLog(NOW), readyLog(NOW - 60_000, { queue_job_id: "q-ext" })]);
  const row = rows[APPROVAL];
  assert.equal(row.auto_submit_message, MESSAGE);
  assert.equal(row.status, "completed");

  const view = describeAgentApply(row, NOW);
  assert.equal(view.label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);
  assert.ok(view.hint.includes(MESSAGE));
  assert.equal(view.tone, "ready");

  const approval = { status: "approved", expires_at: iso(NOW + 3_600_000) };
  const placement = placeApproval(approval, { agentKnown: true, agent: row, now: NOW });
  assert.equal(placement.stage, "filled_not_sent");
  const actions = panelActions({ stage: placement.stage, approvalStatus: "approved", row, jobUrl: "https://apply.workable.com/acme/j/1/" });
  assert.ok(actions.includes("rerun"), `Coba lagi: ${actions.join(",")}`);
  assert.ok(actions.includes("close"), `Tutup: ${actions.join(",")}`);
  // Pengguna yang mengirim sendiri sesudah ekstensi berhenti perlu menandainya terkirim (UAT 2 Desember 2026, Workable).
  assert.ok(actions.includes("confirm_sent"), `Sudah terkirim: ${actions.join(",")}`);
  assert.equal(ACTION_LABEL.rerun, "Coba lagi");
  assert.equal(ACTION_LABEL.confirm_sent, "Sudah terkirim");
});

test("kartu: log berhenti yang membawa pertanyaan tetap tampil sebagai formulir pertanyaan (Perlu tindakanmu), bukan Terisi belum terkirim", () => {
  const question = { key: "why us", label: "Why do you want to work here?", kind: "textarea", required: true };
  const queue = [{ id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: iso(NOW - 120_000), payload: { approval_request_id: APPROVAL } }];
  const rows = buildAgentApplyRows(queue, [], [stoppedLog(NOW, { questions: [question] }), readyLog(NOW - 60_000, { queue_job_id: "q-ext" })]);
  const row = rows[APPROVAL];
  assert.equal(row.reason, AUTO_SUBMIT_STOPPED_REASON);
  assert.equal(row.log_status, "ready");
  assert.equal(questionsToAnswer(row).length, 1, "formulir pertanyaan terbaca dari log berhenti terbaru");
  assert.equal(describeAgentApply(row, NOW).label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);
  const placement = placeApproval({ status: "approved", expires_at: iso(NOW + 3_600_000) }, { agentKnown: true, agent: row, now: NOW });
  assert.equal(placement.stage, "needs_action");
});

test("kartu: tanpa log berhenti, log ready ekstensi tetap memakai teks umum seperti sebelumnya", () => {
  const queue = [{ id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: iso(NOW - 120_000), payload: { approval_request_id: APPROVAL } }];
  const rows = buildAgentApplyRows(queue, [], [readyLog(NOW - 60_000, { queue_job_id: "q-ext" })]);
  const view = describeAgentApply(rows[APPROVAL], NOW);
  assert.notEqual(view.label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);
  assert.match(view.label, /berhenti sebelum kirim/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_WORKER_FAILED_HANDOFF_LABEL,
  AGENT_WORKER_FAILED_NOT_CONNECTED_HINT,
  AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL,
  describeHandoffReason,
  describeLogOutcome,
  type AgentApplyRow,
} from "../src/lib/agentApplyStatus.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { panelActions } from "../src/lib/outcomeActions.ts";
import { canFinishByHand, cardActions } from "../src/lib/selfFillActions.ts";
import { NO_EXTENSION_SEEN_AFTER_MS } from "../src/lib/extensionWaitReason.ts";

// STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
// Kartu /approvals untuk peralihan worker -> ekstensi (REQ-056). Bentuk details sama dengan yang ditulis worker
// (worker/src/handlers/apply.ts dan lib/extensionFallback.ts).

const NOW = Date.parse("2026-12-05T10:00:00Z");
const URL_TT = "https://sdg.teamtailor.com/jobs/8819526-hse-officer";

function row(details: Record<string, unknown>, status = "incomplete", extra: Partial<AgentApplyRow> = {}): AgentApplyRow {
  return {
    status: "completed",
    queue_job_id: "q1",
    job_type: "apply",
    ...agentLogFacts({ status, created_at: new Date(NOW - 60_000).toISOString(), details: { submit_clicked: false, reason: "partly_filled", ...details } }),
    ...extra,
  };
}
const input = (r: AgentApplyRow, over: Record<string, unknown> = {}) => ({ stage: "needs_action", approvalStatus: "approved", row: r, jobUrl: URL_TT, platform: "off_portal", now: NOW, ...over }) as const;

const NOT_CONNECTED = { extension_handoff: false, extension_queued: false, handoff_reason: "worker_failed", handoff_skipped: "extension_not_connected" };
const HANDED_OFF = { extension_handoff: true, extension_queued: true, handoff_reason: "worker_failed" };

test("handoff_skipped dan handoff_reason terbaca dari log worker", () => {
  const facts = agentLogFacts({ status: "incomplete", created_at: new Date(NOW).toISOString(), details: NOT_CONNECTED });
  assert.equal(facts.handoff_skipped, "extension_not_connected");
  assert.equal(facts.handoff_reason, "worker_failed");
  assert.equal(facts.extension_handoff, undefined);
});

test("extension_not_connected: label dan hint menjelaskan, nada manual (bukan status buntu atau 'gagal' tanpa jalan keluar)", () => {
  for (const status of ["incomplete", "ready"]) {
    const view = describeLogOutcome(row(NOT_CONNECTED, status));
    assert.equal(view?.label, AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL);
    assert.equal(view?.hint, AGENT_WORKER_FAILED_NOT_CONNECTED_HINT);
    assert.equal(view?.tone, "manual");
  }
  assert.match(AGENT_WORKER_FAILED_NOT_CONNECTED_HINT, /Lanjutkan di ekstensi/);
  assert.match(AGENT_WORKER_FAILED_NOT_CONNECTED_HINT, /Sudah terkirim/);
});

test("extension_not_connected: kartu menawarkan Lanjutkan di ekstensi, Sudah terkirim, Buka formulir, dan Tutup", () => {
  const r = row(NOT_CONNECTED);
  const got = cardActions(input(r));
  for (const id of ["continue_extension", "confirm_sent", "open_form", "close"] as const) assert.ok(got.includes(id), `${id} hilang: ${JSON.stringify(got)}`);
  assert.ok(got.indexOf("confirm_sent") < got.indexOf("close"));
  assert.equal(canFinishByHand(input(r)), true);
  // panelActions sendiri (blok beku UAT-009) tidak diubah: Sudah terkirim datang dari cardActions
  assert.ok(panelActions(input(r)).includes("continue_extension"));
});

test("extension_not_connected: tugas masih berjalan atau persetujuan belum disetujui -> tidak ada tindakan kirim", () => {
  const busy = row(NOT_CONNECTED, "incomplete", { status: "processing" });
  assert.equal(canFinishByHand(input(busy)), false);
  assert.equal(canFinishByHand(input(row(NOT_CONNECTED), { approvalStatus: "pending" })), false);
});

test("dialihkan otomatis (tugas ekstensi diantrekan): label menenangkan, kalimat alasan 'agen server tidak berhasil'", () => {
  const view = describeLogOutcome(row(HANDED_OFF));
  assert.equal(view?.label, AGENT_WORKER_FAILED_HANDOFF_LABEL);
  assert.equal(view?.tone, "waiting");
  assert.match(describeHandoffReason("worker_failed"), /agen server tidak berhasil/);
  assert.equal(describeHandoffReason("captcha"), "halaman menampilkan CAPTCHA");
});

test("log lama tanpa worker_failed tidak berubah: CAPTCHA, Google Form, dan partly_filled tetap pada teksnya", () => {
  const captcha = describeLogOutcome(row({ reason: "captcha_blocked", extension_handoff: true, handoff_reason: "captcha" }));
  assert.match(captcha?.label ?? "", /CAPTCHA/);
  const notQueued = describeLogOutcome(row({ reason: "captcha_blocked", handoff_skipped: "not_queued" }));
  assert.match(notQueued?.label ?? "", /CAPTCHA/);
  assert.notEqual(describeLogOutcome(row({}))?.label, AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL);
  assert.equal(canFinishByHand(input(row({ handoff_skipped: "not_queued" }))), false);
});

test("ambang 'ekstensi belum terlihat' frontend = 60 detik, sama dengan backend (services/extension-wait-reason.ts)", () => {
  assert.equal(NO_EXTENSION_SEEN_AFTER_MS, 60_000);
});

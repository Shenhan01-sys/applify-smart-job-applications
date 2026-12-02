import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOutcomeLocally } from "../src/lib/outcomeLocal.ts";
import { placementContextFromData, splitApprovalTabs } from "../src/lib/approvalTabs.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import type { AgentApplyRow } from "../src/lib/agentApplyStatus.ts";

// UAT-012 (laporan Hans, 3 Des 2026): "Sudah terkirim" berhasil tetapi kartu tetap di Menunggu sampai data log yang lambat
// selesai dimuat. Bentuk baris diambil dari kartu BitHealth production (2 Des): ekstensi melapor submit_unverified, lalu
// pengguna mengonfirmasi.

const NOW = Date.parse("2026-12-03T00:10:00Z");
const FUTURE = "2026-12-03T16:46:00Z";

const unverifiedRow = (): AgentApplyRow => ({
  status: "completed",
  queue_job_id: "q1",
  job_type: "extension_apply",
  ...agentLogFacts({
    status: "submit_unverified",
    created_at: "2026-12-02T16:38:36Z",
    details: { channel: "extension", submit_clicked: true, submit_check: { verdict: "uncertain", confirmation_phrase: null } },
  }),
});

const baseData = (row: AgentApplyRow) => ({
  gmail: null, gmailEmail: null, used: new Set<string>(), jobs: {}, suggestions: {}, agent: { a1: row },
  manual: new Set<string>(), sentAction: {}, jobUrls: {}, testMode: new Set<string>(), attachmentPlans: {},
  sentAttachments: {}, notQueued: {}, agentKnown: true,
}) as any;

const tabOf = (data: any) =>
  splitApprovalTabs([{ id: "a1", status: "approved", expires_at: FUTURE }], (a) => placementContextFromData(data, a.id), NOW);

test("UAT-012: kartu submit_unverified ada di Menunggu sebelum konfirmasi", () => {
  const tabs = tabOf(baseData(unverifiedRow()));
  assert.equal(tabs.pending.length, 1);
  assert.equal(tabs.history.length, 0);
});

test("UAT-012: sesudah Sudah terkirim, kartu langsung pindah ke Riwayat berlabel konfirmasi pengguna", () => {
  const data = applyOutcomeLocally(baseData(unverifiedRow()), "a1", "confirm_sent");
  const tabs = tabOf(data);
  assert.equal(tabs.pending.length, 0);
  assert.equal(tabs.history.length, 1);
  assert.equal(tabs.history[0].placement.stage, "sent");
  assert.ok(data.manual.has("a1"));
});

test("UAT-012: sesudah Tutup, kartu langsung pindah ke Riwayat berstatus Ditutup", () => {
  const tabs = tabOf(applyOutcomeLocally(baseData(unverifiedRow()), "a1", "close"));
  assert.equal(tabs.history.length, 1);
  assert.equal(tabs.history[0].placement.stage, "closed");
});

test("UAT-012: tindakan lain dan persetujuan lain tidak diubah; data asal tidak dimutasi", () => {
  const data = baseData(unverifiedRow());
  assert.equal(applyOutcomeLocally(data, "a1", "rerun"), data);
  const other = applyOutcomeLocally(data, "zzz", "close");
  assert.equal(other, data);
  applyOutcomeLocally(data, "a1", "confirm_sent");
  assert.equal(data.used.has("a1"), false);
});

test("UAT-012: halaman Persetujuan memakai applyOutcomeLocally sebelum memuat ulang", () => {
  const src = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8");
  const handler = src.slice(src.indexOf("const handleOutcomeChanged"), src.indexOf("const handleRejected"));
  assert.match(handler, /setEmailData\(\(d\) => applyOutcomeLocally\(d, approvalId, change\)\)/);
  assert.ok(handler.indexOf("applyOutcomeLocally") < handler.indexOf("loadData"));
});

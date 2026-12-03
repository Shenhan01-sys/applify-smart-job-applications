import test from "node:test";
import assert from "node:assert/strict";
import { TAKEOVER_INSTRUCTION, agentRunCardView, shouldPollAgentRun, tokenText, type AgentRunRow } from "../src/lib/agentRunCard.ts";

// REQ-048 kartu jalan agen di /approvals: bentuk baris sama dengan kolom migrasi DRAFT extension_agent_runs.
const base: AgentRunRow = {
  id: "run-1",
  status: "running",
  outcome: null,
  reason: null,
  summary: null,
  ask_kind: null,
  ask_message: null,
  user_replied_at: null,
  input_tokens: 4000,
  output_tokens: 160,
  token_budget: 200_000,
};

test("REQ-048 kartu: takeover password menyuruh mengetik sendiri di tab lalu Lanjutkan", () => {
  const v = agentRunCardView({ ...base, status: "awaiting_user", ask_kind: "takeover", ask_message: "Isi Password dan Confirm Password di tab Dealls." })!;
  assert.equal(v.title, "Agen menunggu kamu di tab lowongan");
  assert.equal(v.body, TAKEOVER_INSTRUCTION);
  assert.match(v.body, /tidak pernah mengetik atau menyimpan password/);
  assert.equal(v.canContinue, true);
  assert.equal(v.needsInput, false);
  const after = agentRunCardView({ ...base, status: "awaiting_user", ask_kind: "takeover", user_replied_at: "2026-12-03T12:05:00Z" })!;
  assert.equal(after.canContinue, false, "tidak bisa menekan dua kali");
});

test("REQ-048 kartu: fakta pribadi meminta jawaban; kosong tidak bisa dikirim (dicek di komponen)", () => {
  const v = agentRunCardView({ ...base, status: "awaiting_user", ask_kind: "input", ask_message: "Berapa ekspektasi gaji?" })!;
  assert.equal(v.needsInput, true);
  assert.equal(v.agentMessage, "Berapa ekspektasi gaji?");
});

test("REQ-048 kartu: berhenti karena token 200k atau penjaga dijelaskan, bukan buntu", () => {
  const t = agentRunCardView({ ...base, status: "finished", outcome: "handoff", reason: "token_budget", summary: "Anggaran token habis (199500 dari 200000)." })!;
  assert.equal(t.tone, "warning");
  assert.match(t.body, /200\.000 token/);
  assert.match(t.body, /Lengkapi sisanya sendiri/);
  for (const reason of ["stalled", "no_effect", "errors", "off_site", "user_timeout", "budget", "queue_time_limit", "cancelled", "driver_limit"]) {
    assert.ok(agentRunCardView({ ...base, status: "finished", outcome: "handoff", reason })!.body.length > 60, reason);
  }
  const ok = agentRunCardView({ ...base, status: "finished", outcome: "success", summary: "Formulir lengkap." })!;
  assert.match(ok.body, /menunggu persetujuanmu/);
});

test("REQ-048 kartu: token per jalan tampil; polling hanya selama jalan aktif", () => {
  assert.equal(tokenText(base), "Token terpakai 4.160 dari 200.000");
  assert.equal(shouldPollAgentRun(base), true);
  assert.equal(shouldPollAgentRun({ ...base, status: "finished" }), false);
  assert.equal(agentRunCardView(null), null);
});

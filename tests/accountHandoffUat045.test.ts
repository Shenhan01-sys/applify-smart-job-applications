import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_AWAITING_LOGIN_LABEL,
  AGENT_AWAITING_PROFILE_LABEL,
  AGENT_AWAITING_SIGNUP_LABEL,
  AGENT_OFF_JOB_PAGE_LABEL,
  LOGIN_TAB_INSTRUCTION,
  PROFILE_TAB_INSTRUCTION,
  SIGNUP_TAB_INSTRUCTION,
  describeAgentApply,
  loginTabInstruction,
} from "../src/lib/agentApplyStatus.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";

// UAT-045 / REQ-040 Fase 1 (Dealls, responden tanpa akun, 3 Des 2026). Bentuk `details` mengikuti baris produksi
// application_logs 09:17:09 UTC (awaiting_login), 09:19:20 (incomplete auth_required), dan 09:23 (beranda), ditambah
// `handoff_kind` baru dari ekstensi.
const NOW = Date.parse("2026-12-03T09:18:00Z");
const JOB_URL = "https://dealls.com/loker/partner-manager-business-development-bali~the-ten-list";

const waitingRow = (handoffKind?: string) => ({
  status: "processing",
  job_type: "extension_apply" as const,
  ...agentLogFacts({
    status: "awaiting_login",
    created_at: "2026-12-03T09:17:09.709Z",
    details: {
      channel: "extension",
      reason: "awaiting_login",
      run_id: "88bd8991-089c-43a9-8395-a00490bee84a",
      final_url: JOB_URL,
      login_url: JOB_URL,
      awaiting_until: "2026-12-03T09:31:34.178Z",
      approval_request_id: "3db02ca9-c7ba-471f-afb9-e2b6605397f2",
      fields_filled: 0,
      ...(handoffKind ? { handoff_kind: handoffKind } : {}),
    },
  }),
});

test("UAT-045 kartu menunggu: daftar akun menyuruh mengetik password sendiri di tab, bukan masuk ke akun", () => {
  const view = describeAgentApply(waitingRow("signup") as any, NOW);
  assert.equal(view.label, AGENT_AWAITING_SIGNUP_LABEL);
  assert.equal(view.tone, "waiting");
  assert.match(view.hint, /Ketik password sendiri/);
  assert.match(view.hint, /tidak pernah mengetik atau menyimpan password/);
  assert.match(view.hint, /tab yang sama/);
  assert.equal(loginTabInstruction("signup"), SIGNUP_TAB_INSTRUCTION);
  assert.match(SIGNUP_TAB_INSTRUCTION, /kolom yang disorot/);
});

test("UAT-045 kartu menunggu: lengkapi profil punya status jelas; login lama tetap", () => {
  const profile = describeAgentApply(waitingRow("profile") as any, NOW);
  assert.equal(profile.label, AGENT_AWAITING_PROFILE_LABEL);
  assert.match(profile.hint, /belum tersedia/);
  assert.equal(loginTabInstruction("profile"), PROFILE_TAB_INSTRUCTION);

  const legacy = describeAgentApply(waitingRow() as any, NOW);
  assert.equal(legacy.label, AGENT_AWAITING_LOGIN_LABEL);
  assert.equal(loginTabInstruction(null), LOGIN_TAB_INSTRUCTION);
  // Nilai asing di details tidak dibaca.
  assert.equal(agentLogFacts({ status: "awaiting_login", details: { channel: "extension", handoff_kind: "x" } }).handoff_kind, undefined);
});

test("UAT-045 incomplete auth_required dari ekstensi: tidak lagi menyuruh membuka Chrome dan menjalankan ekstensi", () => {
  const facts = agentLogFacts({
    status: "incomplete",
    created_at: "2026-12-03T09:19:20.027Z",
    details: { channel: "extension", reason: "auth_required", final_url: JOB_URL, fields_filled: 0, handoff_kind: "signup" },
  });
  const view = describeAgentApply({ status: "completed", job_type: "extension_apply", ...facts } as any, NOW);
  assert.equal(view.label, "Portal meminta akun baru");
  assert.doesNotMatch(view.hint, /Chrome\/Edge/);
  assert.match(view.hint, /kolom yang disorot/);
});

test("UAT-045 beranda portal dan halaman profil punya label sendiri", () => {
  const home = describeAgentApply(
    { status: "completed", job_type: "extension_apply", ...agentLogFacts({ status: "incomplete", details: { channel: "extension", reason: "off_job_page", final_url: "https://dealls.com/" } }) } as any,
    NOW
  );
  assert.equal(home.label, AGENT_OFF_JOB_PAGE_LABEL);
  assert.match(home.hint, /tanpa mengisi atau mengirim/);
  const profile = describeAgentApply(
    { status: "completed", job_type: "extension_apply", ...agentLogFacts({ status: "incomplete", details: { channel: "extension", reason: "profile_incomplete" } }) } as any,
    NOW
  );
  assert.equal(profile.label, AGENT_AWAITING_PROFILE_LABEL);
});

test("UAT-045 komponen kartu memakai petunjuk tab sesuai jenis langkah", () => {
  const card = readFileSync(new URL("../src/components/AgentApplyStatus.tsx", import.meta.url), "utf8");
  assert.match(card, /loginTabInstruction\(row\?\.handoff_kind\)/);
});

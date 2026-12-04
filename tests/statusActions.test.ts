import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTION_LABEL,
  ALWAYS_ACTION,
  STAGE_ACTIONS,
  allStagesHaveAction,
  describeOutcomeError,
  offersOutcomeChoice,
  outcomeIntroKind,
  panelActions,
  terminalExplanation,
  type StatusActionId,
} from "../src/lib/outcomeActions.ts";
import {
  STAGE_LABEL,
  emptyPlacementData,
  pendingBreakdown,
  placeApproval,
  placementContextFromData,
  splitApprovalTabs,
  SENT_BY_USER_LABEL,
  type ApprovalPlacementContext,
  type ApprovalStage,
  type PlacementSourceData,
} from "../src/lib/approvalTabs.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { answeredButStillAsked, consentAnswerKey, questionKey, questionsToAnswer } from "../src/lib/formQuestions.ts";
import { ApiError } from "../src/lib/apiErrors.ts";
import { AGENT_CLOSED_LABEL, AGENT_USER_CONFIRMED_LABEL, describeAgentApply, describeLogOutcome, describeSentApproval, SENT_VIA_EMAIL_LABEL, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts";
import { manualSentRow } from "../src/lib/manualSubmit.ts";
import { attemptsForApplications } from "../src/lib/applicationAttempts.ts";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
import {
  BACKGROUND_STAGES,
  EMPTY_URGENT_SUMMARY,
  URGENT_LINES,
  summarizeUrgentActions,
  urgentFieldForStage,
  urgentLines,
  type UrgentCountField,
} from "../src/lib/dashboardUrgent.ts";
import { EMAIL_TEST_MODE_LABEL } from "../src/lib/emailTestMode.ts";
import { STATUS_TERM } from "../src/lib/statusVocabulary.ts";
import { liveApprovalIds } from "../src/lib/approvalExpiry.ts";

/**
 * Penjaga "tidak ada status buntu" (keputusan Hans, 26 November 2026): setiap tahap kartu persetujuan yang dirender wajib
 * punya paling sedikit satu tindakan, dengan data sekecil apa pun. Contoh nyata dari production dipasang sebagai kasus.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const NOW = Date.parse("2026-11-26T15:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const FUTURE = iso(NOW + 3_600_000);
const PAST = iso(NOW - 3 * 86_400_000);
const URL_OK = "https://boards.greenhouse.io/binance/jobs/1";

const approved = (over: Record<string, unknown> = {}) => ({ status: "approved", expires_at: FUTURE, ...over });
const place = (approval: Parameters<typeof placeApproval>[0], ctx: ApprovalPlacementContext = {}) => placeApproval(approval, { agentKnown: true, ...ctx, now: NOW });

function agentRow(status: string, log?: { status: string; details?: Record<string, unknown> }, extra: Partial<AgentApplyRow> = {}): AgentApplyRow {
  return { status, queue_job_id: "q1", job_type: "apply", ...(log ? agentLogFacts({ status: log.status, created_at: iso(NOW - 60_000), details: log.details ?? {} }) : {}), ...extra };
}

// ---- registri: setiap tahap punya tindakan ------------------------------------------------------------

test("setiap tahap kartu punya tindakan yang selalu ada, dan terdaftar di STAGE_ACTIONS", () => {
  const stages = Object.keys(STAGE_LABEL) as ApprovalStage[];
  assert.deepEqual(Object.keys(STAGE_ACTIONS).sort(), [...stages].sort());
  assert.deepEqual(Object.keys(ALWAYS_ACTION).sort(), [...stages].sort());
  for (const stage of stages) {
    assert.ok(STAGE_ACTIONS[stage].length >= 1, stage);
    assert.ok(STAGE_ACTIONS[stage].includes(ALWAYS_ACTION[stage]), `${stage}: tindakan wajib ${ALWAYS_ACTION[stage]} harus terdaftar`);
    for (const id of STAGE_ACTIONS[stage]) assert.ok(ACTION_LABEL[id as StatusActionId], `${stage}: label ${id}`);
  }
  assert.equal(allStagesHaveAction(), true);
});

test("tanpa data apa pun (tanpa tautan, tanpa baris agen) setiap tahap tetap punya tindakan yang digambar", () => {
  for (const stage of Object.keys(STAGE_LABEL) as ApprovalStage[]) {
    const got = panelActions({ stage, approvalStatus: "approved" });
    if (stage === "review") {
      assert.deepEqual(got, [], "review: tombol Periksa digambar komponen lain");
      continue;
    }
    assert.ok(got.length >= 1, `${stage} buntu: ${JSON.stringify(got)}`);
    for (const id of got) assert.ok(STAGE_ACTIONS[stage].includes(id), `${stage}: ${id} tidak terdaftar`);
  }
  // persetujuan yang tidak pernah disetujui (kedaluwarsa atau ditolak): tetap ada jalan
  assert.deepEqual(panelActions({ stage: "expired", approvalStatus: "pending" }), ["reapply"]);
  assert.deepEqual(panelActions({ stage: "rejected", approvalStatus: "rejected" }), ["reapply"]);
});

test("tahap yang digambar dari data sungguhan: setiap contoh di setiap tahap punya tindakan", () => {
  const examples: Array<[string, ReturnType<typeof placeApproval>, AgentApplyRow | undefined, string]> = [
    ["review", place({ status: "pending", expires_at: FUTURE }), undefined, "pending"],
    ["checking", place(approved(), { agentKnown: false }), undefined, "approved"],
    ["not_started", place(approved()), undefined, "approved"],
    ["fill_yourself", place(approved(), { notQueued: "manual" }), undefined, "approved"],
    ["send_by_email", place(approved(), { notQueued: "email_direct" }), undefined, "approved"],
    ["processing", place(approved(), { agent: agentRow("processing") }), agentRow("processing"), "approved"],
    ["needs_action:consent", place(approved(), { consentRequired: true }), undefined, "approved"],
    ["filled_not_sent", place(approved(), { agent: agentRow("completed", { status: "ready" }) }), agentRow("completed", { status: "ready" }), "approved"],
    ["unverified", place(approved(), { agent: agentRow("completed", { status: "submit_unverified" }) }), agentRow("completed", { status: "submit_unverified" }), "approved"],
    ["test_mode", place(approved(), { testMode: true }), undefined, "approved"],
    ["failed_retry", place(approved(), { agent: agentRow("failed") }), agentRow("failed"), "approved"],
    ["sent", place(approved(), { sent: true }), undefined, "approved"],
    ["rejected", place({ status: "rejected" }), undefined, "rejected"],
    ["expired", place({ status: "expired" }), undefined, "expired"],
    ["replaced", place(approved(), { agent: agentRow("completed", undefined, { claim_state: "abandoned" }) }), undefined, "approved"],
    ["closed", place(approved(), { agent: agentRow("completed", undefined, { claim_state: "closed" }) }), undefined, "approved"],
  ];
  for (const [name, placement, row, status] of examples) {
    if (placement.stage === "review") continue;
    const got = panelActions({ stage: placement.stage, approvalStatus: status, row: row ?? null, jobUrl: URL_OK, platform: "greenhouse" });
    assert.ok(got.length >= 1, `${name} (${placement.stage}) buntu`);
  }
});

// ---- tiga tindakan untuk hasil kirim yang tidak pasti ---------------------------------------------------

test("kirim belum terkonfirmasi (submit_unverified): sudah terkirim, belum terkirim ulangi, buka formulir, tutup", () => {
  const row = agentRow("completed", { status: "submit_unverified" });
  assert.equal(place(approved(), { agent: row }).stage, "unverified");
  assert.equal(offersOutcomeChoice({ stage: "unverified", approvalStatus: "approved", row }), true);
  assert.deepEqual(panelActions({ stage: "unverified", approvalStatus: "approved", row, jobUrl: URL_OK }), ["confirm_sent", "retry_fresh", "open_form", "close"]);
  assert.equal(outcomeIntroKind("unverified", row), "unverified");
});

test("kasus Binance 23 November: kedaluwarsa dan kirim belum terkonfirmasi tetap di Menunggu dengan semua tindakan", () => {
  const row = agentRow("completed", { status: "submit_unverified" });
  const placed = place({ status: "approved", expires_at: PAST }, { agent: row });
  assert.equal(placed.tab, "pending");
  assert.equal(placed.stage, "unverified");
  const got = panelActions({ stage: placed.stage, approvalStatus: "approved", row, jobUrl: URL_OK });
  for (const id of ["confirm_sent", "retry_fresh", "close", "open_form"] as const) assert.ok(got.includes(id), id);
});

test("kode keamanan tidak masuk (code_timeout) dan ditolak (code_rejected): tiga tindakan, bukan hanya jalankan agen lagi", () => {
  for (const reason of ["code_timeout", "code_rejected"]) {
    const row = agentRow("completed", { status: "ready", details: { reason } });
    const placed = place(approved(), { agent: row });
    assert.equal(placed.stage, "needs_action", reason);
    assert.equal(offersOutcomeChoice({ stage: placed.stage, approvalStatus: "approved", row }), true, reason);
    assert.deepEqual(panelActions({ stage: placed.stage, approvalStatus: "approved", row, jobUrl: URL_OK }), ["confirm_sent", "retry_fresh", "open_form", "close"], reason);
    assert.equal(outcomeIntroKind(placed.stage, row), "needs_code");
  }
});

test("persetujuan disetujui lalu kedaluwarsa tanpa tugas agen: Riwayat dengan tiga tindakan; tidak disetujui: hanya ajukan lagi", () => {
  const placed = place({ status: "approved", expires_at: PAST }, { notQueued: "manual" });
  assert.equal(placed.tab, "history");
  assert.equal(placed.stage, "expired");
  assert.deepEqual(panelActions({ stage: "expired", approvalStatus: "approved", jobUrl: URL_OK }), ["confirm_sent", "retry_fresh", "open_form", "close"]);
  assert.deepEqual(panelActions({ stage: "expired", approvalStatus: "expired", jobUrl: URL_OK }), ["reapply"]);
  assert.match(terminalExplanation("expired", "expired") ?? "", /tidak kamu setujui sebelum masa berlakunya \(24 jam\) habis/);
  assert.match(terminalExplanation("rejected", "rejected") ?? "", /menolak/);
  assert.equal(terminalExplanation("expired", "approved"), null);
});

test("tiga tindakan tidak ditawarkan saat agen bekerja, atau untuk persetujuan yang belum disetujui", () => {
  const working = agentRow("processing");
  assert.equal(offersOutcomeChoice({ stage: "unverified", approvalStatus: "approved", row: working }), false);
  assert.equal(offersOutcomeChoice({ stage: "unverified", approvalStatus: "pending" }), false);
  assert.equal(offersOutcomeChoice({ stage: "sent", approvalStatus: "approved" }), false);
  assert.ok(!panelActions({ stage: "unverified", approvalStatus: "approved", row: working }).includes("confirm_sent"));
});

test("lowongan yang hanya bisa dilamar sendiri (LinkedIn) dan email langsung: sudah terkirim, buka lowongan, tutup", () => {
  assert.deepEqual(panelActions({ stage: "fill_yourself", approvalStatus: "approved", jobUrl: "https://www.linkedin.com/jobs/view/1" }), ["confirm_sent", "open_form", "close"]);
  assert.deepEqual(panelActions({ stage: "send_by_email", approvalStatus: "approved" }), ["confirm_sent", "close"]);
});

// ---- status gagal: coba lagi, buka formulir, lanjutkan di ekstensi ------------------------------------

test("gagal (failed_retry): coba lagi, buka formulir, lanjutkan di ekstensi bila situs didukung, tutup", () => {
  const row = agentRow("failed");
  assert.equal(place(approved(), { agent: row }).stage, "failed_retry");
  const onPortal = panelActions({ stage: "failed_retry", approvalStatus: "approved", row, jobUrl: "https://dealls.com/jobs/1", platform: "dealls" });
  assert.deepEqual(onPortal, ["rerun", "continue_extension", "open_form", "close"]);
  const plain = panelActions({ stage: "failed_retry", approvalStatus: "approved", row, jobUrl: "https://contoh.co.id/karier/1", platform: "web" });
  assert.deepEqual(plain, ["rerun", "open_form", "close"]);
});

test("diblokir (login, CAPTCHA, alihkan, validasi, lowongan tutup, AI dilarang): selalu ada jalan, tidak ada coba lagi yang sia-sia", () => {
  const reasons = ["auth_required", "captcha_blocked", "login_timeout", "external_redirect", "validation_failed", "closed_posting", "ai_prohibited", "no_fields_filled", "file_upload_required", "google_forms_missing_required", "already_applied"];
  for (const reason of reasons) {
    const row = agentRow("completed", { status: "incomplete", details: { reason } });
    const placed = place(approved(), { agent: row });
    assert.equal(placed.tab, "pending", reason);
    const got = panelActions({ stage: placed.stage, approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse" });
    assert.ok(got.length >= 1, `${reason} (${placed.stage}) buntu`);
    if (reason === "closed_posting" || reason === "ai_prohibited" || reason === "already_applied") assert.ok(!got.includes("rerun"), `${reason}: coba lagi tidak ada gunanya`);
  }
});

test("menunggu giliran, sedang diproses, status belum terbaca: muat ulang status selalu ada", () => {
  for (const stage of ["checking", "not_started", "processing"] as const) {
    assert.ok(panelActions({ stage, approvalStatus: "approved" }).includes("refresh"), stage);
  }
});

test("pertanyaan dan kode punya formulirnya sendiri: panel tidak menawarkan coba lagi di atasnya", () => {
  const code = agentRow("processing", { status: "awaiting_code", details: { awaiting_until: iso(NOW + 300_000), code_length: 8 } });
  const got = panelActions({ stage: "needs_action", approvalStatus: "approved", row: code });
  assert.deepEqual(got, ["refresh"]);
});

// ---- kartu ekstensi lama (sebelum 0.1.8): pertanyaan sudah dijawab tetapi tidak bisa diisi, tidak boleh buntu ------

const PRIVACY_LABEL = "I confirm that I have read and acknowledged Recruitment Privacy Notice (https://contoh.co/privacy)";

/** Log ekstensi `ready` (terisi, berhenti sebelum kirim) dengan satu radio persetujuan yang tidak bisa diisi ekstensi. */
function staleExtensionReadyRow(over: { channel?: "extension" | null; jobType?: string } = {}): AgentApplyRow {
  const channel = over.channel === null ? {} : { channel: "extension" };
  return agentRow(
    "completed",
    {
      status: "ready",
      details: {
        ...channel,
        submit_clicked: false,
        questions: [{ key: "i confirm that i have read", label: PRIVACY_LABEL, kind: "radio", options: ["I confirm"], required: true }],
      },
    },
    { job_type: over.jobType ?? "extension_apply" },
  );
}

test("kartu ekstensi lama (ready, satu radio sudah dijawab tetapi tidak terisi): Lanjutkan di ekstensi dan Tutup, tidak buntu", () => {
  const row = staleExtensionReadyRow();
  const placed = place(approved(), { agent: row });
  assert.equal(placed.tab, "pending");
  assert.equal(placed.stage, "needs_action", "pertanyaan tertunda mengalahkan label 'ready' (waitingForUser)");
  const key = row.questions![0].key;
  const input = { stage: placed.stage, approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse" } as const;

  // Sebelum jawaban tersimpan diketahui: kolom jawaban miliknya sendiri, panel tidak menimpanya.
  const unknown = panelActions(input);
  // UAT 2 Des 2026: pertanyaan terbuka tetap memberi Sudah terkirim dan Tutup (pengguna bisa mengirim sendiri di situs).
  assert.ok(!unknown.includes("continue_extension"), `tanpa data jawaban: ${JSON.stringify(unknown)}`);
  assert.ok(unknown.includes("confirm_sent") && unknown.includes("close"), `jalan keluar hilang: ${JSON.stringify(unknown)}`);

  // Jawaban sudah tersimpan sebelum percobaan itu: tidak ada kolom lagi, jadi ada jalan keluar.
  const got = panelActions({ ...input, answeredKeys: new Set([key]) });
  assert.ok(got.includes("continue_extension"), `Lanjutkan di ekstensi hilang: ${JSON.stringify(got)}`);
  assert.ok(got.includes("close"), `Tutup hilang: ${JSON.stringify(got)}`);
  assert.ok(got.includes("open_form"));
  for (const id of got) assert.ok(STAGE_ACTIONS.needs_action.includes(id), `${id} tidak terdaftar`);
});

test("kartu ekstensi lama: syarat Lanjutkan di ekstensi tetap berlaku (situs didukung, disetujui, tidak aktif, belum dijawab sebagian)", () => {
  const row = staleExtensionReadyRow();
  const key = row.questions![0].key;
  const base = { stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse", answeredKeys: new Set([key]) } as const;
  // situs yang tidak didukung ekstensi: tidak ada Lanjutkan, Tutup tetap ada
  const plain = panelActions({ ...base, jobUrl: "https://contoh.co.id/karier/1", platform: "web" });
  assert.ok(!plain.includes("continue_extension"));
  assert.ok(plain.includes("close"));
  // tugas masih berjalan: tidak ada Lanjutkan dan Tutup
  const running = { ...row, status: "processing" };
  const busy = panelActions({ ...base, row: running });
  assert.ok(!busy.includes("continue_extension") && !busy.includes("close"));
  // belum disetujui: tidak ada tindakan persetujuan
  const unapproved = panelActions({ ...base, approvalStatus: "pending" });
  assert.ok(!unapproved.includes("continue_extension") && !unapproved.includes("close"));
  // satu pertanyaan lain belum dijawab: kolomnya tampil, panel tidak menimpanya
  const two: AgentApplyRow = {
    ...row,
    questions: [...row.questions!, { key: "kota domisili", label: "Kota domisili", kind: "text", required: true }],
  };
  const stillOpen = panelActions({ ...base, row: two });
  assert.ok(!stillOpen.includes("continue_extension"));
  assert.ok(stillOpen.includes("confirm_sent") && stillOpen.includes("close"), "UAT 2 Des 2026: tetap ada jalan keluar");
});

test("kartu ekstensi lama: jawaban persetujuan tersimpan (kunci terikat persetujuan) -> answeredButStillAsked -> ada jalan keluar", () => {
  const row = staleExtensionReadyRow();
  const approvalId = "ap-1";
  const saved = [{ question_key: consentAnswerKey(approvalId, questionKey(PRIVACY_LABEL)), answer: "I confirm", updated_at: iso(NOW - 3_600_000) }];
  const answeredKeys = answeredButStillAsked(questionsToAnswer(row), saved, { approvalId, ranAt: row.logged_at });
  assert.deepEqual([...answeredKeys], [row.questions![0].key]);
  const got = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse", answeredKeys });
  assert.ok(got.includes("continue_extension") && got.includes("close"), JSON.stringify(got));
  // jawaban belum tersimpan: kolom jawaban masih ada, jadi tidak ada jalan pintas
  const none = answeredButStillAsked(questionsToAnswer(row), [], { approvalId, ranAt: row.logged_at });
  const stuck = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse", answeredKeys: none });
  assert.ok(!stuck.includes("continue_extension"), JSON.stringify(stuck));
  assert.ok(stuck.includes("confirm_sent") && stuck.includes("close"), `UAT 2 Des 2026: ${JSON.stringify(stuck)}`);
});

// STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts, tests/statusActions.test.ts) | E2E BELUM
// Dulu tes ini mengunci perilaku keliru: log worker dengan semua pertanyaan sudah terjawab (kartu "Isi sendiri di halaman lowongan",
// tanpa kolom jawaban) tetap menahan hasOwnForm sehingga "Lanjutkan di ekstensi" dan "Coba lagi" hilang (UAT-067). Sekarang answeredKeys
// berlaku untuk kedua kanal; tanpa answeredKeys (jawaban belum tersimpan) aturan lama tetap: kolom jawaban miliknya sendiri.
test("kartu worker dengan jawaban tersimpan: answeredKeys menutup pertanyaan, jadi Lanjutkan di ekstensi dan Coba lagi muncul (UAT-067)", () => {
  const row = staleExtensionReadyRow({ channel: null, jobType: "apply" });
  const key = row.questions![0].key;
  const got = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse", answeredKeys: new Set([key]) });
  assert.ok(got.includes("continue_extension") && got.includes("rerun"), JSON.stringify(got));
  assert.ok(got.includes("close"), `Tutup hilang: ${JSON.stringify(got)}`);
  const unknown = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse" });
  assert.ok(!unknown.includes("continue_extension") && !unknown.includes("rerun"), `tanpa answeredKeys aturan lama: ${JSON.stringify(unknown)}`);
  assert.ok(unknown.includes("confirm_sent") && unknown.includes("close"), `UAT 2 Des 2026: ${JSON.stringify(unknown)}`);
});

// ---- Riwayat: terkirim, diganti, ditutup ------------------------------------------------------------

test("Riwayat: terkirim, diganti, dan ditutup punya tindakan sendiri", () => {
  assert.deepEqual(panelActions({ stage: "sent", approvalStatus: "approved" }), ["view_application"]);
  assert.deepEqual(panelActions({ stage: "replaced", approvalStatus: "approved" }), ["view_new_approval"]);
  assert.deepEqual(panelActions({ stage: "closed", approvalStatus: "approved" }), ["reapply"]);
});

test("ditutup pengguna: tahap closed di Riwayat, mengalahkan kirim yang belum terkonfirmasi, tetapi tidak mengalahkan success", () => {
  const unverified = agentRow("completed", { status: "submit_unverified" }, { claim_state: "closed" });
  const placed = place(approved(), { agent: unverified });
  assert.equal(placed.stage, "closed");
  assert.equal(placed.tab, "history");
  assert.equal(placed.label, STAGE_LABEL.closed);
  assert.equal(describeAgentApply(unverified).label, AGENT_CLOSED_LABEL);
  assert.equal(place(approved(), { agent: agentRow("completed", { status: "success" }, { claim_state: "closed" }) }).stage, "sent");
  // diganti persetujuan baru, juga bila agen sempat mencatat kirim belum terkonfirmasi
  assert.equal(place(approved(), { agent: agentRow("completed", { status: "submit_unverified" }, { claim_state: "abandoned" }) }).stage, "replaced");
});

test("terkirim atas konfirmasi pengguna: label dan tahap membedakannya dari konfirmasi sistem", () => {
  const log = agentLogFacts({ status: "success", created_at: iso(NOW), details: { manual: true, confirmed_by: "user", reason: "manual_submit" } });
  assert.equal(log.manual, true);
  assert.equal(log.confirmed_by, "user");
  assert.equal(describeLogOutcome(log)?.label, AGENT_USER_CONFIRMED_LABEL);
  // log lama tanpa confirmed_by tetap memakai label lama
  assert.notEqual(describeLogOutcome(agentLogFacts({ status: "success", created_at: iso(NOW), details: { manual: true } }))?.label, AGENT_USER_CONFIRMED_LABEL);
  const row = manualSentRow(undefined, iso(NOW), "user");
  assert.equal(row.confirmed_by, "user");
  const placed = place(approved(), { sent: true, agent: row });
  assert.equal(placed.stage, "sent");
  assert.equal(placed.label, SENT_BY_USER_LABEL);
  assert.equal(place(approved(), { sent: true, agent: manualSentRow(undefined, iso(NOW)) }).label, STAGE_LABEL.sent);
});

// ---- kasus audit Gemini 26 November 2026 -----------------------------------------------------------------

test("GoToGroup: email terkirim sesudah percobaan ekstensi yang berhenti: tetap Terkirim, teks percobaan lama diganti", () => {
  const stale = agentRow("completed", { status: "incomplete", details: { reason: "partly_filled", channel: "extension", questions_pending: 2 } });
  assert.equal(place(approved({ expires_at: PAST }), { sent: true, agent: stale }).stage, "sent");
  const view = describeSentApproval(stale, "email");
  assert.equal(view?.label, SENT_VIA_EMAIL_LABEL);
  assert.equal(view?.tone, "sent");
  assert.match(view?.hint ?? "", /tidak perlu dikerjakan/);
  assert.equal(describeSentApproval(stale, "agent")?.tone, "sent");
  // percobaan terbaru memang terkirim: tidak ada penggantian
  assert.equal(describeSentApproval(agentRow("completed", { status: "success" }), "agent"), null);
});

test("kartu persetujuan memasang tindakan di semua tahap, memakai sentVia, dan tidak menampilkan formulir lama pada yang terkirim", () => {
  const page = read("../src/routes/approvals.tsx");
  assert.match(page, /<OutcomeActions[^>]*approvalId=\{request\.id\}/);
  assert.match(page, /stage=\{placement\.stage\}/);
  assert.match(page, /sentVia=\{sentVia\}/);
  assert.match(page, /const isSent = placement\.stage === 'sent'/);
  assert.match(page, /closed:\s+\{ icon: XCircle/);
  // tombol Muat ulang tidak menampilkan layar Memuat penuh
  assert.match(page, /loadData\(\{ quiet: true \}\)/);
});

/** Data pembaca halaman Persetujuan untuk satu kumpulan baris agen, bentuknya sama dengan hasil loadEmailApplyData. */
const sourceData = (agent: Record<string, AgentApplyRow>, over: Partial<PlacementSourceData> = {}): PlacementSourceData => ({
  ...emptyPlacementData(),
  agentKnown: true,
  agent,
  ...over,
});

test("dashboard: kode dan pertanyaan milik persetujuan kedaluwarsa tidak dihitung (banner menunjuk halaman yang tidak menampilkannya)", () => {
  const queueRows = [
    { id: "q-exp", job_type: "extension_apply", status: "completed", created_at: iso(NOW - 100_000), payload: { approval_request_id: "apr-expired" } },
    { id: "q-live", job_type: "extension_apply", status: "completed", created_at: iso(NOW - 90_000), payload: { approval_request_id: "apr-live" } },
  ];
  const question = { key: "gaji", label: "Berapa ekspektasi gajimu?", kind: "text", required: true };
  const applyLogs = ["apr-expired", "apr-live"].map((id, i) => ({
    status: "incomplete",
    created_at: iso(NOW - 80_000 + i),
    details: { channel: "extension", approval_request_id: id, reason: "partly_filled", questions: [question], questions_pending: 1 },
  }));
  const history = [
    { id: "apr-expired", status: "approved", expires_at: PAST },
    { id: "apr-live", status: "approved", expires_at: FUTURE },
  ];
  const data = sourceData(buildAgentApplyRows(queueRows, [], applyLogs));
  const after = summarizeUrgentActions({ history, data, now: NOW });
  assert.equal(after.pendingQuestionsCount, 1);
  assert.equal(after.total, 1);
  const none = summarizeUrgentActions({ history: [history[0]], data, now: NOW });
  assert.equal(none.total, 0);
  // Status agen belum terbaca (pemuat gagal): kartu disetujui tidak dihitung, sama dengan halaman Persetujuan.
  assert.equal(summarizeUrgentActions({ history, now: NOW }).total, 0);
  assert.deepEqual([...liveApprovalIds([{ id: "a", status: "approved", expires_at: FUTURE }, { id: "b", status: "rejected", expires_at: FUTURE }, { id: "c", status: "approved" }, null, "x"], NOW)], ["a"]);
});

// ---- banner Beranda sama dengan tab Menunggu (audit production 26 November 2026, 23.20 WIB) -----------

const UNVERIFIED = agentRow("completed", { status: "submit_unverified" });

test("banner Beranda: kartu Binance 'kirim belum terkonfirmasi' (kedaluwarsa, tetap di Menunggu) dihitung terpisah dari draf pending", () => {
  // Persis isi tab Menunggu di production: satu draf pending yang masih berlaku, satu kartu Binance perlu dicek.
  const pendingApprovals = [{ id: "apr-uji", status: "pending", expires_at: FUTURE }];
  const history = [{ id: "apr-bin", status: "approved", expires_at: PAST }];
  const data = sourceData({ "apr-bin": UNVERIFIED });
  const summary = summarizeUrgentActions({ pendingApprovals, history, data, now: NOW });
  assert.deepEqual(summary, { ...EMPTY_URGENT_SUMMARY, pendingApprovalsCount: 1, unverifiedCount: 1, total: 2 });
  // Sebelum perbaikan banner hanya melihat draf pending: tanpa data agen, kartu Binance tidak ikut (agen belum terbaca).
  assert.equal(summarizeUrgentActions({ pendingApprovals, history, now: NOW }).unverifiedCount, 0);
});

test("banner Beranda: kartu yang tidak ada di Menunggu tidak dihitung (kedaluwarsa, sudah terkirim, ditutup, diganti, lazy-kedaluwarsa)", () => {
  const history = [
    { id: "apr-bin", status: "approved", expires_at: PAST },
    { id: "apr-sent", status: "approved", expires_at: PAST },
    { id: "apr-closed", status: "approved", expires_at: PAST },
    { id: "apr-abandoned", status: "approved", expires_at: PAST },
    { id: "apr-rejected", status: "rejected", expires_at: FUTURE },
  ];
  const pendingApprovals = [{ id: "apr-lazy", status: "pending", expires_at: PAST }];
  const agent = {
    "apr-bin": UNVERIFIED,
    "apr-sent": UNVERIFIED,
    "apr-closed": { ...UNVERIFIED, claim_state: "closed" as const },
    "apr-abandoned": { ...UNVERIFIED, claim_state: "abandoned" as const },
  };
  // Hanya apr-bin yang masih di Menunggu. apr-sent punya log success, jadi pindah ke Riwayat.
  const data = sourceData(agent, { used: new Set(["apr-sent"]) });
  const summary = summarizeUrgentActions({ pendingApprovals, history, data, now: NOW });
  assert.equal(summary.unverifiedCount, 1);
  assert.equal(summary.pendingApprovalsCount, 0, "draf pending yang kedaluwarsa ada di Riwayat");
  assert.equal(summary.total, 1);
});

test("banner Beranda: persetujuan pending yang kedaluwarsa dan tidak tampil di Menunggu tetap tidak dihitung", () => {
  const summary = summarizeUrgentActions({ pendingApprovals: [{ id: "a", status: "pending", expires_at: PAST }, { id: "b", status: "pending", expires_at: FUTURE }], now: NOW });
  assert.equal(summary.pendingApprovalsCount, 1);
  assert.equal(summary.total, 1);
});

test("banner Beranda: setiap hitungan sama dengan jumlah kartu tahap itu di tab Menunggu (satu aturan penempatan)", () => {
  const code = agentRow("processing", { status: "awaiting_code", details: { awaiting_until: iso(NOW + 600_000), code_length: 6 } });
  const ask = agentRow("completed", { status: "incomplete", details: { reason: "partly_filled", questions: [{ key: "gaji", label: "Berapa ekspektasi gajimu?", kind: "text" }], questions_pending: 1 } });
  const pendingApprovals = [
    { id: "p1", status: "pending", expires_at: FUTURE },
    { id: "p2", status: "pending", expires_at: FUTURE },
  ];
  const history = [
    { id: "code", status: "approved", expires_at: FUTURE },
    { id: "ask", status: "approved", expires_at: FUTURE },
    { id: "unv-live", status: "approved", expires_at: FUTURE },
    { id: "unv-old", status: "approved", expires_at: PAST },
    { id: "run", status: "approved", expires_at: FUTURE },
    { id: "wait", status: "approved", expires_at: FUTURE },
    { id: "old-ask", status: "approved", expires_at: PAST },
  ];
  const data = sourceData({
    code,
    ask,
    "unv-live": UNVERIFIED,
    "unv-old": UNVERIFIED,
    run: agentRow("processing"),
    "old-ask": ask,
  });
  const summary = summarizeUrgentActions({ pendingApprovals, history, data, now: NOW });
  assert.deepEqual(
    { review: summary.pendingApprovalsCount, code: summary.awaitingCodeCount, ask: summary.pendingQuestionsCount, unverified: summary.unverifiedCount },
    { review: 2, code: 1, ask: 1, unverified: 2 },
  );
  assert.equal(summary.total, 6);

  // Aturan yang sama dengan halaman Persetujuan: cocokkan dengan hasil splitApprovalTabs pada data yang sama.
  const tabs = splitApprovalTabs([...pendingApprovals, ...history], (a) => placementContextFromData(data, a.id), NOW);
  const inMenunggu = (stage: ApprovalStage) => tabs.pending.filter((p) => p.placement.stage === stage).length;
  assert.equal(summary.pendingApprovalsCount, pendingBreakdown(tabs).review);
  assert.equal(summary.unverifiedCount, inMenunggu("unverified"));
  assert.equal(summary.awaitingCodeCount + summary.pendingQuestionsCount, inMenunggu("needs_action"));
  // Kartu yang berjalan (processing) dan yang belum punya tugas (not_started) bukan tindakan pengguna.
  assert.equal(inMenunggu("processing"), 1);
  assert.equal(inMenunggu("not_started"), 1);
});

// ---- banner Beranda menghitung setiap tahap Menunggu yang butuh tindakan (keputusan Hans, 27 November 2026) ----------

interface StageCase {
  name: string;
  stage: ApprovalStage;
  /** Kelompok banner; null = kartu Menunggu yang tidak dihitung (BACKGROUND_STAGES). */
  field: UrgentCountField | null;
  /** Teks baris banner untuk satu kartu. */
  text?: string;
  pending?: boolean;
  data: (id: string) => PlacementSourceData;
}

const READY_STOP = agentRow("completed", { status: "ready" });
const waitingForLogin = () => agentRow("processing", { status: "awaiting_login", details: { awaiting_until: iso(NOW + 600_000) } });
const waitingForCode = () => agentRow("processing", { status: "awaiting_code", details: { awaiting_until: iso(NOW + 600_000), code_length: 6 } });
const withQuestion = () =>
  agentRow("completed", { status: "incomplete", details: { reason: "partly_filled", questions: [{ key: "gaji", label: "Berapa ekspektasi gajimu?", kind: "text" }], questions_pending: 1 } });

const STAGE_CASES: StageCase[] = [
  { name: "draf menunggu persetujuan", stage: "review", field: "pendingApprovalsCount", text: "1 draf menunggu persetujuanmu.", pending: true, data: () => sourceData({}) },
  { name: "kode keamanan ditunggu agen", stage: "needs_action", field: "awaitingCodeCount", text: "1 lamaran menunggu kode keamanan dari emailmu.", data: (id) => sourceData({ [id]: waitingForCode() }) },
  { name: "pertanyaan formulir", stage: "needs_action", field: "pendingQuestionsCount", text: "1 lamaran menunggu jawaban pertanyaan formulir untuk agen.", data: (id) => sourceData({ [id]: withQuestion() }) },
  { name: "kode tidak dimasukkan (code_timeout)", stage: "needs_action", field: "codeFailedCount", text: "1 lamaran perlu dicek: kode keamanan tidak dimasukkan atau ditolak.", data: (id) => sourceData({ [id]: agentRow("completed", { status: "ready", details: { reason: "code_timeout" } }) }) },
  { name: "kode ditolak (code_rejected)", stage: "needs_action", field: "codeFailedCount", text: "1 lamaran perlu dicek: kode keamanan tidak dimasukkan atau ditolak.", data: (id) => sourceData({ [id]: agentRow("completed", { status: "ready", details: { reason: "code_rejected" } }) }) },
  { name: "CAPTCHA menahan agen", stage: "needs_action", field: "otherActionCount", text: "1 lamaran berhenti dan perlu tindakanmu (login, CAPTCHA, atau isian wajib).", data: (id) => sourceData({ [id]: agentRow("completed", { status: "incomplete", details: { reason: "captcha_blocked" } }) }) },
  { name: "agen menunggu login", stage: "needs_action", field: "otherActionCount", text: "1 lamaran berhenti dan perlu tindakanmu (login, CAPTCHA, atau isian wajib).", data: (id) => sourceData({ [id]: waitingForLogin() }) },
  { name: "kirim belum terkonfirmasi", stage: "unverified", field: "unverifiedCount", text: "1 lamaran perlu dicek: kirim belum terkonfirmasi.", data: (id) => sourceData({ [id]: UNVERIFIED }) },
  { name: "perlu diisi sendiri (LinkedIn)", stage: "fill_yourself", field: "fillYourselfCount", text: "1 lamaran perlu diisi sendiri.", data: (id) => sourceData({}, { notQueued: { [id]: "manual" } }) },
  { name: "kirim lewat panel Email", stage: "send_by_email", field: "sendByEmailCount", text: "1 lamaran perlu dikirim lewat panel Email.", data: (id) => sourceData({}, { notQueued: { [id]: "email_direct" } }) },
  { name: "terisi, belum terkirim", stage: "filled_not_sent", field: "filledNotSentCount", text: "1 lamaran terisi, belum terkirim.", data: (id) => sourceData({ [id]: READY_STOP }) },
  { name: "belum terkirim, bisa dicoba lagi (agen gagal)", stage: "failed_retry", field: "failedRetryCount", text: "1 lamaran belum terkirim, bisa dicoba lagi.", data: (id) => sourceData({ [id]: agentRow("failed") }) },
  { name: "belum terkirim, bisa dicoba lagi (email gagal)", stage: "failed_retry", field: "failedRetryCount", text: "1 lamaran belum terkirim, bisa dicoba lagi.", data: (id) => sourceData({}, { jobs: { [id]: { status: "failed", error_message: "smtp" } } }) },
  { name: "email tidak dikirim karena mode uji", stage: "test_mode", field: "testModeCount", text: "1 lamaran belum dikirim (mode uji).", data: (id) => sourceData({}, { testMode: new Set([id]), jobs: { [id]: { status: "completed" } } }) },
  // Kartu Menunggu yang tidak dihitung: tidak ada keputusan yang bisa diambil pengguna.
  { name: "sedang diproses agen", stage: "processing", field: null, data: (id) => sourceData({ [id]: agentRow("processing") }) },
  { name: "email sedang diproses", stage: "processing", field: null, data: (id) => sourceData({}, { jobs: { [id]: { status: "pending" } } }) },
  { name: "menunggu giliran", stage: "not_started", field: null, data: () => sourceData({}) },
  { name: "status belum terbaca", stage: "checking", field: null, data: () => ({ ...emptyPlacementData(), agentKnown: false }) },
];

const caseApproval = (c: StageCase, id: string) =>
  c.pending ? { pendingApprovals: [{ id, status: "pending", expires_at: FUTURE }], history: [] } : { pendingApprovals: [], history: [{ id, status: "approved", expires_at: FUTURE }] };

for (const c of STAGE_CASES) {
  test(`banner Beranda, tahap ${c.stage} (${c.name}): ${c.field ? `satu baris "${c.text}"` : "tidak dihitung"}`, () => {
    const id = "apr-case";
    const data = c.data(id);
    const input = { ...caseApproval(c, id), data, now: NOW };
    // Kartu ada di Menunggu pada tahap yang diharapkan (aturan penempatan yang sama dengan halaman Persetujuan).
    const tabs = splitApprovalTabs([...input.pendingApprovals, ...input.history], (a) => placementContextFromData(data, a.id), NOW);
    assert.equal(tabs.pending.length, 1, c.name);
    assert.equal(tabs.pending[0].placement.stage, c.stage, c.name);

    const summary = summarizeUrgentActions(input);
    if (c.field === null) {
      assert.deepEqual(summary, EMPTY_URGENT_SUMMARY, c.name);
      assert.deepEqual(urgentLines(summary), []);
      return;
    }
    assert.deepEqual(summary, { ...EMPTY_URGENT_SUMMARY, [c.field]: 1, total: 1 }, c.name);
    assert.deepEqual(urgentLines(summary), [{ field: c.field, text: c.text }]);
  });
}

test("banner Beranda: setiap tahap tab Menunggu terwakili satu kasus, dan tahap Riwayat tidak pernah dihitung", () => {
  const history: ApprovalStage[] = ["sent", "rejected", "expired", "replaced", "closed"];
  const pendingStages = (Object.keys(STAGE_LABEL) as ApprovalStage[]).filter((s) => !history.includes(s));
  assert.deepEqual([...new Set(STAGE_CASES.map((c) => c.stage))].sort(), [...pendingStages].sort());
  for (const stage of pendingStages) {
    const counted = urgentFieldForStage(stage, undefined, NOW) !== null;
    assert.equal(counted, !BACKGROUND_STAGES.has(stage), `${stage}: dihitung atau tidak harus cocok dengan BACKGROUND_STAGES`);
  }
  assert.deepEqual([...BACKGROUND_STAGES].sort(), ["checking", "not_started", "processing"]);
  for (const stage of history) assert.equal(urgentFieldForStage(stage, undefined, NOW), null, stage);
});

test("banner Beranda: total sama dengan jumlah kartu Menunggu yang butuh tindakan, semua tahap bercampur", () => {
  const ids = STAGE_CASES.map((_, i) => `apr-${i}`);
  let data = sourceData({});
  const merge = (next: PlacementSourceData): PlacementSourceData => ({
    ...data,
    agent: { ...data.agent, ...next.agent },
    jobs: { ...data.jobs, ...next.jobs },
    notQueued: { ...data.notQueued, ...next.notQueued },
    testMode: new Set([...data.testMode, ...next.testMode]),
  });
  STAGE_CASES.forEach((c, i) => {
    // "Status belum terbaca" membutuhkan agentKnown false untuk seluruh data; dicakup tes per tahap di atas.
    if (c.stage === "checking") return;
    data = merge(c.data(ids[i]));
  });
  const active = STAGE_CASES.map((c, i) => ({ c, id: ids[i] })).filter(({ c }) => c.stage !== "checking");
  const pendingApprovals = active.filter(({ c }) => c.pending).map(({ id }) => ({ id, status: "pending", expires_at: FUTURE }));
  const history = active.filter(({ c }) => !c.pending).map(({ id }) => ({ id, status: "approved", expires_at: FUTURE }));
  const summary = summarizeUrgentActions({ pendingApprovals, history, data, now: NOW });

  const tabs = splitApprovalTabs([...pendingApprovals, ...history], (a) => placementContextFromData(data, a.id), NOW);
  assert.equal(tabs.history.length, 0);
  const needsUser = tabs.pending.filter((p) => !BACKGROUND_STAGES.has(p.placement.stage)).length;
  assert.equal(summary.total, needsUser);
  assert.equal(summary.total, tabs.pending.length - tabs.pending.filter((p) => BACKGROUND_STAGES.has(p.placement.stage)).length);
  assert.equal(summary.total, active.filter(({ c }) => c.field !== null).length);
  assert.deepEqual(
    { ...summary },
    {
      pendingApprovalsCount: 1,
      awaitingCodeCount: 1,
      pendingQuestionsCount: 1,
      codeFailedCount: 2,
      otherActionCount: 2,
      unverifiedCount: 1,
      fillYourselfCount: 1,
      sendByEmailCount: 1,
      filledNotSentCount: 1,
      failedRetryCount: 2,
      testModeCount: 1,
      total: 14,
    },
  );
  assert.equal(urgentLines(summary).length, URGENT_LINES.length, "setiap kelompok punya satu baris");
});

test("banner Beranda: kartu terisi, gagal, LinkedIn, atau email yang kedaluwarsa tanpa tugas aktif pindah ke Riwayat dan tidak dihitung", () => {
  // Hanya kartu terisi yang masih berlaku yang ada di Menunggu.
  const history = [
    { id: "filled-old", status: "approved", expires_at: PAST },
    { id: "failed-old", status: "approved", expires_at: PAST },
    { id: "manual-old", status: "approved", expires_at: PAST },
    { id: "email-old", status: "approved", expires_at: PAST },
    { id: "filled-live", status: "approved", expires_at: FUTURE },
  ];
  const data = sourceData(
    { "filled-old": READY_STOP, "failed-old": agentRow("failed"), "filled-live": READY_STOP },
    { notQueued: { "manual-old": "manual", "email-old": "email_direct" } },
  );
  const summary = summarizeUrgentActions({ history, data, now: NOW });
  assert.deepEqual(summary, { ...EMPTY_URGENT_SUMMARY, filledNotSentCount: 1, total: 1 });
});

test("banner Beranda: kata di tiap baris sama dengan label kartu tahap itu di tab Menunggu", () => {
  const text = (field: UrgentCountField) => URGENT_LINES.find((l) => l.field === field)!.text(1).toLowerCase();
  assert.ok(text("fillYourselfCount").includes(STATUS_TERM.fillYourself.toLowerCase()));
  assert.ok(text("sendByEmailCount").includes(STATUS_TERM.sendByEmail.toLowerCase()));
  assert.ok(text("filledNotSentCount").includes(STAGE_LABEL.filled_not_sent.toLowerCase()));
  assert.ok(text("failedRetryCount").includes(STATUS_TERM.retryable.toLowerCase()));
  assert.ok(text("testModeCount").includes(EMAIL_TEST_MODE_LABEL.toLowerCase()));
  assert.ok(text("unverifiedCount").includes("kirim belum terkonfirmasi"));
  assert.ok(text("pendingApprovalsCount").includes("menunggu persetujuanmu"));
  assert.equal(new Set(URGENT_LINES.map((l) => l.field)).size, URGENT_LINES.length, "satu baris per kelompok");
  // Tidak memakai label lama atau kata antre untuk tahap yang tidak punya giliran.
  for (const l of URGENT_LINES) assert.doesNotMatch(l.text(1), /giliran|antre|\{|undefined/i, l.field);
});

test("banner Beranda: tidak ada aturan penempatan sendiri, dan angkanya memakai batas Riwayat yang sama dengan halaman Persetujuan", () => {
  const lib = read("../src/lib/dashboardUrgent.ts");
  assert.match(lib, /splitApprovalTabs\(/);
  assert.match(lib, /placementContextFromData\(/);
  assert.doesNotMatch(lib, /liveApprovalIds|effectiveApprovalStatus|Date\.parse/, "kedaluwarsa ditentukan placeApproval, bukan banner");
  const dash = read("../src/routes/dashboard.tsx");
  const page = read("../src/routes/approvals.tsx");
  assert.match(dash, /getApprovalHistory\(\{ limit: APPROVAL_HISTORY_LIMIT \}\)/);
  assert.match(page, /getApprovalHistory\(\{ limit: APPROVAL_HISTORY_LIMIT \}\)/);
  assert.match(dash, /loadEmailApplyData\(/);
  assert.match(page, /placementContextFromData\(emailData, a\.id/);
});

test("Datadog yang Ditutup tidak memakai bukti lamaran lain untuk lowongan yang sama (percobaan dibatasi per lamaran)", () => {
  const apps = [
    { id: "app-tutup", job_id: "job-dd", created_at: "2026-11-20T16:00:00Z" },
    { id: "app-baru", job_id: "job-dd", created_at: "2026-11-20T16:27:00Z" },
    { id: "app-lain", job_id: "job-x", created_at: "2026-11-20T10:00:00Z" },
  ];
  const rows = {
    "job-dd": [
      { job_id: "job-dd", status: "success", created_at: "2026-11-25T14:24:00Z", details: { approval_request_id: "apr-baru" } },
      { job_id: "job-dd", status: "ready", created_at: "2026-11-20T16:46:00Z", details: { approval_request_id: "apr-baru-1" } },
      { job_id: "job-dd", status: "ready", created_at: "2026-11-20T16:02:00Z", details: { approval_request_id: "apr-tutup" } },
    ],
  };
  const got = attemptsForApplications(apps, rows);
  assert.equal(got["app-tutup"].facts?.log_status, "ready", "lamaran Ditutup hanya melihat percobaannya sendiri");
  assert.equal(got["app-tutup"].facts?.approval_request_id, "apr-tutup");
  assert.equal(got["app-baru"].facts?.log_status, "success", "lamaran terbaru mendapat semua percobaan sesudah dibuat");
  assert.equal(got["app-lain"], undefined, "tanpa percobaan: tanpa isian");
  assert.deepEqual(attemptsForApplications(null, rows), {});
  assert.deepEqual(attemptsForApplications(apps, null), {});
  assert.deepEqual(attemptsForApplications([{ id: "z", job_id: "job-dd", created_at: "bukan tanggal" }], rows), {});
});

test("jendela detail lamaran: IDEKU dengan persetujuan kedaluwarsa tidak diarahkan ke Persetujuan; teks uji coba lama hilang", () => {
  const src = read("../src/routes/applications.tsx");
  assert.match(src, /liveApprovalIds\(list\)/);
  assert.match(src, /\{selectedQuestionCount > 0 && approvalLive && \(/);
  assert.match(src, /\{selectedAwaitingCode && approvalLive && \(/);
  assert.match(src, /data-testid="agent-stale-approval"/);
  assert.doesNotMatch(src, /selama uji coba, pengiriman dimatikan/);
  assert.match(src, /<OutcomeActions[^>]*approvalId=\{selectedApprovalId\}/);
});

// ---- galat tindakan ------------------------------------------------------------------------------------------

test("galat tindakan: 409 already_resolved dan already_sent berarti sudah beres, lainnya pesan yang bisa dipahami", () => {
  const e = (status: number, code: string) => new ApiError(status, JSON.stringify({ error: "x", code }));
  assert.equal(describeOutcomeError(e(409, "already_resolved"), "f").alreadyDone, true);
  assert.equal(describeOutcomeError(e(409, "already_sent"), "f").alreadyDone, true);
  const busy = describeOutcomeError(e(409, "agent_working"), "f");
  assert.equal(busy.alreadyDone, false);
  assert.match(busy.message, /masih mengerjakan/);
  assert.match(describeOutcomeError(e(409, "pending_exists"), "f").message, /tab Menunggu/);
  assert.match(describeOutcomeError(e(500, "mark_failed"), "Gagal.").message, /^Gagal\./);
});

test("tahap dipecah ke tab: closed ada di Riwayat, dan yang lain tidak ikut ke sana", () => {
  const rows = [
    { id: "a", status: "approved", expires_at: FUTURE },
    { id: "b", status: "approved", expires_at: FUTURE },
  ];
  const tabs = splitApprovalTabs(rows, (r) => ({ agentKnown: true, agent: r.id === "b" ? agentRow("completed", undefined, { claim_state: "closed" }) : undefined }), NOW);
  assert.deepEqual(tabs.history.map((p) => p.item.id), ["b"]);
  assert.deepEqual(tabs.pending.map((p) => p.item.id), ["a"]);
});

// ---- UAT 2 Desember 2026: Workable lewat Ekstensi Browser ---------------------------------------------------

test("terisi, belum terkirim: Sudah terkirim terdaftar dan digambar, supaya pengguna yang mengirim sendiri bisa mengonfirmasi", () => {
  assert.ok(STAGE_ACTIONS.filled_not_sent.includes("confirm_sent"));
  assert.equal(allStagesHaveAction(), true);
  const ready = agentRow("completed", { status: "ready" });
  const got = panelActions({ stage: "filled_not_sent", approvalStatus: "approved", row: ready, jobUrl: URL_OK });
  for (const id of ["rerun", "confirm_sent", "close"] as StatusActionId[]) assert.ok(got.includes(id), `${id}: ${got.join(",")}`);
  // Pola sama dengan stage lain yang punya Sudah terkirim: tidak saat agen bekerja atau persetujuan belum disetujui.
  assert.ok(!panelActions({ stage: "filled_not_sent", approvalStatus: "approved", row: agentRow("processing"), jobUrl: URL_OK }).includes("confirm_sent"));
  assert.ok(!panelActions({ stage: "filled_not_sent", approvalStatus: "pending", row: ready, jobUrl: URL_OK }).includes("confirm_sent"));
  // Tanpa data apa pun tetap ada Sudah terkirim.
  assert.ok(panelActions({ stage: "filled_not_sent", approvalStatus: "approved" }).includes("confirm_sent"));
});

test("CAPTCHA pada log ekstensi: kartu Perlu tindakanmu menawarkan Sudah terkirim dan Tutup", () => {
  const row: AgentApplyRow = {
    status: "completed",
    job_type: "extension_apply",
    ...agentLogFacts({ status: "incomplete", created_at: iso(NOW - 60_000), details: { channel: "extension", approval_request_id: "a1", reason: "captcha_blocked" } }),
  };
  const placement = place(approved(), { agent: row });
  assert.equal(placement.stage, "needs_action");
  const got = panelActions({ stage: placement.stage, approvalStatus: "approved", row, jobUrl: "https://apply.workable.com/acme/j/1/", platform: "workable" });
  for (const id of ["rerun", "confirm_sent", "close", "open_form"] as StatusActionId[]) assert.ok(got.includes(id), `${id}: ${got.join(",")}`);
});

const staleExtensionRow = (over: Partial<AgentApplyRow> = {}) =>
  agentRow("processing", undefined, { job_type: "extension_apply", queue_created_at: iso(NOW - 30 * 60_000), heartbeat_at: iso(NOW - 10 * 60_000), ...over });

test("tugas ekstensi tidak merespons: Perlu tindakanmu dengan Coba lagi, Sudah terkirim, dan Tutup (tidak buntu di biru)", () => {
  const row = staleExtensionRow();
  const placement = place(approved(), { agent: row });
  assert.equal(placement.stage, "needs_action");
  assert.equal(describeAgentApply(row, NOW).label, "Ekstensi tidak merespons");
  const got = panelActions({ stage: placement.stage, approvalStatus: "approved", row, jobUrl: URL_OK, platform: "workable", now: NOW });
  for (const id of ["rerun", "confirm_sent", "close"] as StatusActionId[]) assert.ok(got.includes(id), `${id}: ${got.join(",")}`);

  // Denyut segar: tetap Sedang diproses dan tanpa tombol yang memotong kerja ekstensi.
  const fresh = staleExtensionRow({ heartbeat_at: iso(NOW - 30_000) });
  const freshPlacement = place(approved(), { agent: fresh });
  assert.equal(freshPlacement.stage, "processing");
  const freshActions = panelActions({ stage: freshPlacement.stage, approvalStatus: "approved", row: fresh, jobUrl: URL_OK, now: NOW });
  assert.ok(!freshActions.includes("confirm_sent") && !freshActions.includes("close"));
  assert.equal(urgentFieldForStage("needs_action", row, NOW), "otherActionCount");
});

test("tugas ekstensi tidak merespons dengan persetujuan kedaluwarsa: pindah ke Riwayat dengan tiga tindakan", () => {
  const row = staleExtensionRow();
  const placement = place(approved({ expires_at: iso(NOW - 60_000) }), { agent: row });
  assert.equal(placement.stage, "expired");
  const got = panelActions({ stage: placement.stage, approvalStatus: "approved", row, jobUrl: URL_OK, now: NOW });
  for (const id of ["confirm_sent", "retry_fresh", "close"] as StatusActionId[]) assert.ok(got.includes(id), `${id}: ${got.join(",")}`);
});

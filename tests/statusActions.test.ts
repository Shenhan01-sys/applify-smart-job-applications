// Menguji "tidak ada status buntu" pada kartu Persetujuan: tiap tahap kartu wajib punya minimal satu tindakan (outcomeActions.ts),
// penempatan kartu ke tab (approvalTabs.ts), teks status agen (agentApplyStatus.ts), dan hitungan banner Beranda (dashboardUrgent.ts).
// Jenis: unit dengan data buatan yang meniru baris produksi + pembaca teks (approvals.tsx, applications.tsx, dashboard.tsx). Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit dengan factory untuk model + assertStringContainsString untuk view Blade. Mock di sini berupa objek biasa (fixture dalam file), bukan jaringan.
import { readFileSync } from "node:fs";  // baca file source sebagai teks
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import {
  ACTION_LABEL,  // label tindakan, tindakan wajib per tahap, daftar tindakan per tahap
  ALWAYS_ACTION,
  STAGE_ACTIONS,
  allStagesHaveAction,
  describeOutcomeError,  // penjelas galat tindakan
  offersOutcomeChoice,  // apakah tiga pilihan hasil ditawarkan
  outcomeIntroKind,
  panelActions,
  terminalExplanation,  // penjelasan tahap akhir (kedaluwarsa, ditolak)
  type StatusActionId,
} from "../src/lib/outcomeActions.ts";
import {
  STAGE_LABEL,  // label tiap tahap kartu
  emptyPlacementData,
  pendingBreakdown,  // hitung rincian tab Menunggu
  placeApproval,  // tentukan tab dan tahap satu kartu
  placementContextFromData,
  splitApprovalTabs,  // pisahkan kartu ke tab Menunggu dan Riwayat
  SENT_BY_USER_LABEL,
  type ApprovalPlacementContext,
  type ApprovalStage,
  type PlacementSourceData,
} from "../src/lib/approvalTabs.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";  // ekstrak fakta dari log agen
import { answeredButStillAsked, consentAnswerKey, questionKey, questionsToAnswer } from "../src/lib/formQuestions.ts";  // fungsi pembantu pertanyaan formulir
import { ApiError } from "../src/lib/apiErrors.ts";  // kelas galat API
import { AGENT_CLOSED_LABEL, AGENT_USER_CONFIRMED_LABEL, describeAgentApply, describeLogOutcome, describeSentApproval, SENT_VIA_EMAIL_LABEL, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts";  // label dan penjelas status agen
import { manualSentRow } from "../src/lib/manualSubmit.ts";  // baris "terkirim manual"
import { attemptsForApplications } from "../src/lib/applicationAttempts.ts";  // percobaan per lamaran
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";  // penyusun baris agen dari antrean dan log
import {  // bagian banner Beranda
  BACKGROUND_STAGES,
  EMPTY_URGENT_SUMMARY,
  URGENT_LINES,
  summarizeUrgentActions,
  urgentFieldForStage,
  urgentLines,
  type UrgentCountField,
} from "../src/lib/dashboardUrgent.ts";
import { EMAIL_TEST_MODE_LABEL } from "../src/lib/emailTestMode.ts";  // label mode uji email
import { STATUS_TERM } from "../src/lib/statusVocabulary.ts";  // istilah status baku
import { liveApprovalIds } from "../src/lib/approvalExpiry.ts";  // id persetujuan yang masih hidup

/**
 * Penjaga "tidak ada status buntu" (keputusan Hans, 26 November 2026): setiap tahap kartu persetujuan yang dirender wajib
 * punya paling sedikit satu tindakan, dengan data sekecil apa pun. Contoh nyata dari production dipasang sebagai kasus.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");  // helper baca file relatif
const NOW = Date.parse("2026-11-26T15:00:00Z");  // waktu patokan: 26 November 2026 15.00 UTC
const iso = (ms: number) => new Date(ms).toISOString();  // helper: ubah milidetik ke teks ISO
const FUTURE = iso(NOW + 3_600_000);  // satu jam ke depan (belum kedaluwarsa)
const PAST = iso(NOW - 3 * 86_400_000);  // tiga hari lalu (kedaluwarsa)
const URL_OK = "https://boards.greenhouse.io/binance/jobs/1";  // alamat lowongan contoh yang didukung

const approved = (over: Record<string, unknown> = {}) => ({ status: "approved", expires_at: FUTURE, ...over });  // helper: persetujuan berstatus approved
const place = (approval: Parameters<typeof placeApproval>[0], ctx: ApprovalPlacementContext = {}) => placeApproval(approval, { agentKnown: true, ...ctx, now: NOW });  // helper: tempatkan persetujuan dengan konteks bawaan

function agentRow(status: string, log?: { status: string; details?: Record<string, unknown> }, extra: Partial<AgentApplyRow> = {}): AgentApplyRow {  // helper: buat baris agen palsu dengan status dan log opsional
  return { status, queue_job_id: "q1", job_type: "apply", ...(log ? agentLogFacts({ status: log.status, created_at: iso(NOW - 60_000), details: log.details ?? {} }) : {}), ...extra };
}

// ---- registri: setiap tahap punya tindakan ----
// ---- registri: setiap tahap punya tindakan ------------------------------------------------------------

// Setiap tahap kartu punya tindakan wajib, terdaftar di STAGE_ACTIONS dan punya label.
test("setiap tahap kartu punya tindakan yang selalu ada, dan terdaftar di STAGE_ACTIONS", () => {
  const stages = Object.keys(STAGE_LABEL) as ApprovalStage[];  // semua nama tahap
  assert.deepEqual(Object.keys(STAGE_ACTIONS).sort(), [...stages].sort());  // daftar tindakan mencakup semua tahap
  assert.deepEqual(Object.keys(ALWAYS_ACTION).sort(), [...stages].sort());  // tindakan wajib mencakup semua tahap
  for (const stage of stages) {
    assert.ok(STAGE_ACTIONS[stage].length >= 1, stage);  // minimal satu tindakan
    assert.ok(STAGE_ACTIONS[stage].includes(ALWAYS_ACTION[stage]), `${stage}: tindakan wajib ${ALWAYS_ACTION[stage]} harus terdaftar`);  // tindakan wajib ikut terdaftar
    for (const id of STAGE_ACTIONS[stage]) assert.ok(ACTION_LABEL[id as StatusActionId], `${stage}: label ${id}`);  // tiap tindakan punya label
  }
  assert.equal(allStagesHaveAction(), true);  // fungsi pengecek global bernilai true
});

// Tanpa data apa pun, tiap tahap tetap punya tindakan yang digambar (tidak buntu).
test("tanpa data apa pun (tanpa tautan, tanpa baris agen) setiap tahap tetap punya tindakan yang digambar", () => {
  for (const stage of Object.keys(STAGE_LABEL) as ApprovalStage[]) {
    const got = panelActions({ stage, approvalStatus: "approved" });  // hitung tombol untuk tahap ini
    if (stage === "review") {
      assert.deepEqual(got, [], "review: tombol Periksa digambar komponen lain");  // tahap review: tombolnya digambar komponen lain
      continue;
    }
    assert.ok(got.length >= 1, `${stage} buntu: ${JSON.stringify(got)}`);  // tidak boleh kosong
    for (const id of got) assert.ok(STAGE_ACTIONS[stage].includes(id), `${stage}: ${id} tidak terdaftar`);  // semua tindakan terdaftar untuk tahap itu
  }
  // persetujuan yang tidak pernah disetujui (kedaluwarsa atau ditolak): tetap ada jalan
  assert.deepEqual(panelActions({ stage: "expired", approvalStatus: "pending" }), ["reapply"]);  // kedaluwarsa yang belum disetujui: hanya ajukan lagi
  assert.deepEqual(panelActions({ stage: "rejected", approvalStatus: "rejected" }), ["reapply"]);  // ditolak: hanya ajukan lagi
});

// Satu contoh nyata per tahap; semua harus punya tindakan.
test("tahap yang digambar dari data sungguhan: setiap contoh di setiap tahap punya tindakan", () => {
  const examples: Array<[string, ReturnType<typeof placeApproval>, AgentApplyRow | undefined, string]> = [  // tabel contoh: nama, hasil penempatan, baris agen, status persetujuan
    ["review", place({ status: "pending", expires_at: FUTURE }), undefined, "pending"],  // draf menunggu
    ["checking", place(approved(), { agentKnown: false }), undefined, "approved"],  // status agen belum terbaca
    ["not_started", place(approved()), undefined, "approved"],  // belum ada tugas
    ["fill_yourself", place(approved(), { notQueued: "manual" }), undefined, "approved"],  // isi sendiri (LinkedIn)
    ["send_by_email", place(approved(), { notQueued: "email_direct" }), undefined, "approved"],  // kirim lewat email
    ["processing", place(approved(), { agent: agentRow("processing") }), agentRow("processing"), "approved"],  // sedang diproses
    ["needs_action:consent", place(approved(), { consentRequired: true }), undefined, "approved"],  // butuh persetujuan syarat
    ["filled_not_sent", place(approved(), { agent: agentRow("completed", { status: "ready" }) }), agentRow("completed", { status: "ready" }), "approved"],
    ["unverified", place(approved(), { agent: agentRow("completed", { status: "submit_unverified" }) }), agentRow("completed", { status: "submit_unverified" }), "approved"],
    ["test_mode", place(approved(), { testMode: true }), undefined, "approved"],
    ["failed_retry", place(approved(), { agent: agentRow("failed") }), agentRow("failed"), "approved"],
    ["sent", place(approved(), { sent: true }), undefined, "approved"],
    ["rejected", place({ status: "rejected" }), undefined, "rejected"],
    ["expired", place({ status: "expired" }), undefined, "expired"],
    ["replaced", place(approved(), { agent: agentRow("completed", undefined, { claim_state: "abandoned" }) }), undefined, "approved"],  // diganti persetujuan baru
    ["closed", place(approved(), { agent: agentRow("completed", undefined, { claim_state: "closed" }) }), undefined, "approved"],  // ditutup pengguna
  ];
  for (const [name, placement, row, status] of examples) {  // ulangi tiap contoh
    if (placement.stage === "review") continue;  // review dilewati (tombol dari komponen lain)
    const got = panelActions({ stage: placement.stage, approvalStatus: status, row: row ?? null, jobUrl: URL_OK, platform: "greenhouse" });  // hitung tindakan
    assert.ok(got.length >= 1, `${name} (${placement.stage}) buntu`);  // tidak boleh buntu
  }
});

// ---- tiga tindakan untuk hasil kirim yang tidak pasti ----
// ---- tiga tindakan untuk hasil kirim yang tidak pasti ---------------------------------------------------

// Kirim belum terkonfirmasi: tersedia Sudah terkirim, ulangi, buka formulir, dan Tutup.
test("kirim belum terkonfirmasi (submit_unverified): sudah terkirim, belum terkirim ulangi, buka formulir, tutup", () => {
  const row = agentRow("completed", { status: "submit_unverified" });  // log selesai dengan submit_unverified
  assert.equal(place(approved(), { agent: row }).stage, "unverified");  // tahap unverified
  assert.equal(offersOutcomeChoice({ stage: "unverified", approvalStatus: "approved", row }), true);  // tiga pilihan ditawarkan
  assert.deepEqual(panelActions({ stage: "unverified", approvalStatus: "approved", row, jobUrl: URL_OK }), ["confirm_sent", "retry_fresh", "open_form", "close"]);  // urutan tombol persis
  assert.equal(outcomeIntroKind("unverified", row), "unverified");  // jenis pengantar unverified
});

// Kasus kartu Binance yang kedaluwarsa tetapi tetap di Menunggu dengan semua tindakan.
test("kasus Binance 23 November: kedaluwarsa dan kirim belum terkonfirmasi tetap di Menunggu dengan semua tindakan", () => {
  const row = agentRow("completed", { status: "submit_unverified" });  // log submit_unverified
  const placed = place({ status: "approved", expires_at: PAST }, { agent: row });  // persetujuan kedaluwarsa
  assert.equal(placed.tab, "pending");  // tetap di tab Menunggu
  assert.equal(placed.stage, "unverified");  // tahap unverified
  const got = panelActions({ stage: placed.stage, approvalStatus: "approved", row, jobUrl: URL_OK });  // hitung tombol
  for (const id of ["confirm_sent", "retry_fresh", "close", "open_form"] as const) assert.ok(got.includes(id), id);  // empat tindakan wajib ada
});

// Kode keamanan tidak masuk atau ditolak: tiga tindakan, bukan hanya jalankan agen lagi.
test("kode keamanan tidak masuk (code_timeout) dan ditolak (code_rejected): tiga tindakan, bukan hanya jalankan agen lagi", () => {
  for (const reason of ["code_timeout", "code_rejected"]) {  // dua alasan
    const row = agentRow("completed", { status: "ready", details: { reason } });  // log ready dengan alasan kode
    const placed = place(approved(), { agent: row });  // penempatan
    assert.equal(placed.stage, "needs_action", reason);  // tahap needs_action
    assert.equal(offersOutcomeChoice({ stage: placed.stage, approvalStatus: "approved", row }), true, reason);  // tiga pilihan ditawarkan
    assert.deepEqual(panelActions({ stage: placed.stage, approvalStatus: "approved", row, jobUrl: URL_OK }), ["confirm_sent", "retry_fresh", "open_form", "close"], reason);
    assert.equal(outcomeIntroKind(placed.stage, row), "needs_code");  // pengantar needs_code
  }
});

// Persetujuan disetujui lalu kedaluwarsa tanpa tugas agen masuk Riwayat dengan tiga tindakan.
test("persetujuan disetujui lalu kedaluwarsa tanpa tugas agen: Riwayat dengan tiga tindakan; tidak disetujui: hanya ajukan lagi", () => {
  const placed = place({ status: "approved", expires_at: PAST }, { notQueued: "manual" });  // disetujui tapi lewat tenggat
  assert.equal(placed.tab, "history");  // tab Riwayat
  assert.equal(placed.stage, "expired");  // tahap expired
  assert.deepEqual(panelActions({ stage: "expired", approvalStatus: "approved", jobUrl: URL_OK }), ["confirm_sent", "retry_fresh", "open_form", "close"]);  // tiga tindakan + buka formulir
  assert.deepEqual(panelActions({ stage: "expired", approvalStatus: "expired", jobUrl: URL_OK }), ["reapply"]);  // tidak disetujui: hanya ajukan lagi
  assert.match(terminalExplanation("expired", "expired") ?? "", /tidak kamu setujui sebelum masa berlakunya \(24 jam\) habis/);  // penjelasan kedaluwarsa
  assert.match(terminalExplanation("rejected", "rejected") ?? "", /menolak/);  // penjelasan ditolak
  assert.equal(terminalExplanation("expired", "approved"), null);  // disetujui: tanpa penjelasan
});

// Tiga tindakan tidak ditawarkan saat agen bekerja atau bila belum disetujui.
test("tiga tindakan tidak ditawarkan saat agen bekerja, atau untuk persetujuan yang belum disetujui", () => {
  const working = agentRow("processing");  // agen sedang memproses
  assert.equal(offersOutcomeChoice({ stage: "unverified", approvalStatus: "approved", row: working }), false);  // sedang diproses: tidak ditawarkan
  assert.equal(offersOutcomeChoice({ stage: "unverified", approvalStatus: "pending" }), false);  // belum disetujui: tidak ditawarkan
  assert.equal(offersOutcomeChoice({ stage: "sent", approvalStatus: "approved" }), false);  // sudah terkirim: tidak ditawarkan
  assert.ok(!panelActions({ stage: "unverified", approvalStatus: "approved", row: working }).includes("confirm_sent"));  // tombol Sudah terkirim tidak ada
});

// Lowongan yang hanya bisa dilamar sendiri dan email langsung: Sudah terkirim, buka lowongan, tutup.
test("lowongan yang hanya bisa dilamar sendiri (LinkedIn) dan email langsung: sudah terkirim, buka lowongan, tutup", () => {
  assert.deepEqual(panelActions({ stage: "fill_yourself", approvalStatus: "approved", jobUrl: "https://www.linkedin.com/jobs/view/1" }), ["confirm_sent", "open_form", "close"]);  // LinkedIn
  assert.deepEqual(panelActions({ stage: "send_by_email", approvalStatus: "approved" }), ["confirm_sent", "close"]);  // email langsung
});

// ---- status gagal ----
// ---- status gagal: coba lagi, buka formulir, lanjutkan di ekstensi ------------------------------------

// Gagal: coba lagi, buka formulir, lanjutkan di ekstensi bila situs didukung, tutup.
test("gagal (failed_retry): coba lagi, buka formulir, lanjutkan di ekstensi bila situs didukung, tutup", () => {
  const row = agentRow("failed");  // baris agen gagal
  assert.equal(place(approved(), { agent: row }).stage, "failed_retry");  // tahap failed_retry
  const onPortal = panelActions({ stage: "failed_retry", approvalStatus: "approved", row, jobUrl: "https://dealls.com/jobs/1", platform: "dealls" });  // situs didukung ekstensi
  assert.deepEqual(onPortal, ["rerun", "continue_extension", "open_form", "close"]);  // empat tombol urut
  const plain = panelActions({ stage: "failed_retry", approvalStatus: "approved", row, jobUrl: "https://contoh.co.id/karier/1", platform: "web" });  // situs biasa
  assert.deepEqual(plain, ["rerun", "open_form", "close"]);  // tanpa lanjutkan di ekstensi
});

// Diblokir (login, CAPTCHA, alih, validasi, tutup, AI dilarang): selalu ada jalan, tanpa coba lagi yang sia-sia.
test("diblokir (login, CAPTCHA, alihkan, validasi, lowongan tutup, AI dilarang): selalu ada jalan, tidak ada coba lagi yang sia-sia", () => {
  const reasons = ["auth_required", "captcha_blocked", "login_timeout", "external_redirect", "validation_failed", "closed_posting", "ai_prohibited", "no_fields_filled", "file_upload_required", "google_forms_missing_required", "already_applied"];  // daftar alasan
  for (const reason of reasons) {  // tiap alasan
    const row = agentRow("completed", { status: "incomplete", details: { reason } });  // log incomplete dengan alasan
    const placed = place(approved(), { agent: row });  // penempatan
    assert.equal(placed.tab, "pending", reason);  // tetap di Menunggu
    const got = panelActions({ stage: placed.stage, approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse" });  // hitung tombol
    assert.ok(got.length >= 1, `${reason} (${placed.stage}) buntu`);  // tidak buntu
    if (reason === "closed_posting" || reason === "ai_prohibited" || reason === "already_applied") assert.ok(!got.includes("rerun"), `${reason}: coba lagi tidak ada gunanya`);  // alasan yang tak bisa dicoba ulang: tombol rerun tidak ada
  }
});

// Menunggu giliran, diproses, atau status belum terbaca: muat ulang selalu ada.
test("menunggu giliran, sedang diproses, status belum terbaca: muat ulang status selalu ada", () => {
  for (const stage of ["checking", "not_started", "processing"] as const) {  // tiga tahap
    assert.ok(panelActions({ stage, approvalStatus: "approved" }).includes("refresh"), stage);  // tombol refresh ada
  }
});

// Pertanyaan dan kode punya formulir sendiri: panel tidak menawarkan coba lagi di atasnya.
test("pertanyaan dan kode punya formulirnya sendiri: panel tidak menawarkan coba lagi di atasnya", () => {
  const code = agentRow("processing", { status: "awaiting_code", details: { awaiting_until: iso(NOW + 300_000), code_length: 8 } });  // log menunggu kode 8 digit
  const got = panelActions({ stage: "needs_action", approvalStatus: "approved", row: code });  // hitung tombol
  assert.deepEqual(got, ["refresh"]);  // hanya refresh
});

// ---- kartu ekstensi lama: pertanyaan sudah dijawab tapi tidak bisa diisi, tidak boleh buntu ----
// ---- kartu ekstensi lama (sebelum 0.1.8): pertanyaan sudah dijawab tetapi tidak bisa diisi, tidak boleh buntu ------

const PRIVACY_LABEL = "I confirm that I have read and acknowledged Recruitment Privacy Notice (https://contoh.co/privacy)";  // label persetujuan privasi contoh

/** Log ekstensi `ready` (terisi, berhenti sebelum kirim) dengan satu radio persetujuan yang tidak bisa diisi ekstensi. */
function staleExtensionReadyRow(over: { channel?: "extension" | null; jobType?: string } = {}): AgentApplyRow {  // baris log ekstensi siap tapi ada radio persetujuan yang tak terisi
  const channel = over.channel === null ? {} : { channel: "extension" };  // kanal ekstensi bila tidak null
  return agentRow(  // susun baris agen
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

// Kartu ekstensi lama: satu radio sudah dijawab tapi tidak terisi; ada Lanjutkan di ekstensi dan Tutup.
test("kartu ekstensi lama (ready, satu radio sudah dijawab tetapi tidak terisi): Lanjutkan di ekstensi dan Tutup, tidak buntu", () => {
  const row = staleExtensionReadyRow();  // baris ekstensi lama
  const placed = place(approved(), { agent: row });  // penempatan
  assert.equal(placed.tab, "pending");  // tab Menunggu
  assert.equal(placed.stage, "needs_action", "pertanyaan tertunda mengalahkan label 'ready' (waitingForUser)");  // pertanyaan tertunda mengalahkan label ready
  const key = row.questions![0].key;  // kunci pertanyaan pertama
  const input = { stage: placed.stage, approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse" } as const;  // input dasar untuk panelActions

  // Sebelum jawaban tersimpan diketahui: kolom jawaban miliknya sendiri, panel tidak menimpanya.
  const unknown = panelActions(input);  // sebelum jawaban tersimpan diketahui
  // UAT 2 Des 2026: pertanyaan terbuka tetap memberi Sudah terkirim dan Tutup (pengguna bisa mengirim sendiri di situs).
  assert.ok(!unknown.includes("continue_extension"), `tanpa data jawaban: ${JSON.stringify(unknown)}`);  // tidak ada Lanjutkan tanpa data jawaban
  assert.ok(unknown.includes("confirm_sent") && unknown.includes("close"), `jalan keluar hilang: ${JSON.stringify(unknown)}`);  // jalan keluar tetap ada

  // Jawaban sudah tersimpan sebelum percobaan itu: tidak ada kolom lagi, jadi ada jalan keluar.
  const got = panelActions({ ...input, answeredKeys: new Set([key]) });  // jawaban sudah tersimpan
  assert.ok(got.includes("continue_extension"), `Lanjutkan di ekstensi hilang: ${JSON.stringify(got)}`);  // Lanjutkan di ekstensi muncul
  assert.ok(got.includes("close"), `Tutup hilang: ${JSON.stringify(got)}`);  // Tutup ada
  assert.ok(got.includes("open_form"));  // buka formulir ada
  for (const id of got) assert.ok(STAGE_ACTIONS.needs_action.includes(id), `${id} tidak terdaftar`);  // tiap tindakan terdaftar
});

// Syarat Lanjutkan di ekstensi tetap berlaku: situs didukung, disetujui, tidak berjalan, tidak ada pertanyaan lain.
test("kartu ekstensi lama: syarat Lanjutkan di ekstensi tetap berlaku (situs didukung, disetujui, tidak aktif, belum dijawab sebagian)", () => {
  const row = staleExtensionReadyRow();  // baris ekstensi lama
  const key = row.questions![0].key;  // kunci pertanyaan
  const base = { stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse", answeredKeys: new Set([key]) } as const;  // input dasar
  // situs yang tidak didukung ekstensi: tidak ada Lanjutkan, Tutup tetap ada
  const plain = panelActions({ ...base, jobUrl: "https://contoh.co.id/karier/1", platform: "web" });  // situs tak didukung
  assert.ok(!plain.includes("continue_extension"));  // tanpa Lanjutkan
  assert.ok(plain.includes("close"));  // Tutup tetap ada
  // tugas masih berjalan: tidak ada Lanjutkan dan Tutup
  const running = { ...row, status: "processing" };  // tugas masih berjalan
  const busy = panelActions({ ...base, row: running });  // hitung
  assert.ok(!busy.includes("continue_extension") && !busy.includes("close"));  // tanpa Lanjutkan dan Tutup
  // belum disetujui: tidak ada tindakan persetujuan
  const unapproved = panelActions({ ...base, approvalStatus: "pending" });  // belum disetujui
  assert.ok(!unapproved.includes("continue_extension") && !unapproved.includes("close"));  // tanpa tindakan persetujuan
  // satu pertanyaan lain belum dijawab: kolomnya tampil, panel tidak menimpanya
  const two: AgentApplyRow = {  // tambah pertanyaan lain
    ...row,
    questions: [...row.questions!, { key: "kota domisili", label: "Kota domisili", kind: "text", required: true }],
  };
  const stillOpen = panelActions({ ...base, row: two });  // hitung
  assert.ok(!stillOpen.includes("continue_extension"));  // tanpa Lanjutkan
  assert.ok(stillOpen.includes("confirm_sent") && stillOpen.includes("close"), "UAT 2 Des 2026: tetap ada jalan keluar");  // jalan keluar tetap ada
});

// Jawaban persetujuan tersimpan dengan kunci terikat persetujuan: answeredButStillAsked memberi jalan keluar.
test("kartu ekstensi lama: jawaban persetujuan tersimpan (kunci terikat persetujuan) -> answeredButStillAsked -> ada jalan keluar", () => {
  const row = staleExtensionReadyRow();  // baris ekstensi lama
  const approvalId = "ap-1";  // id persetujuan contoh
  const saved = [{ question_key: consentAnswerKey(approvalId, questionKey(PRIVACY_LABEL)), answer: "I confirm", updated_at: iso(NOW - 3_600_000) }];  // jawaban tersimpan
  const answeredKeys = answeredButStillAsked(questionsToAnswer(row), saved, { approvalId, ranAt: row.logged_at });  // hitung kunci yang sudah dijawab
  assert.deepEqual([...answeredKeys], [row.questions![0].key]);  // sama dengan pertanyaan pertama
  const got = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse", answeredKeys });  // hitung tombol
  assert.ok(got.includes("continue_extension") && got.includes("close"), JSON.stringify(got));  // Lanjutkan dan Tutup ada
  // jawaban belum tersimpan: kolom jawaban masih ada, jadi tidak ada jalan pintas
  const none = answeredButStillAsked(questionsToAnswer(row), [], { approvalId, ranAt: row.logged_at });  // tanpa jawaban tersimpan
  const stuck = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse", answeredKeys: none });
  assert.ok(!stuck.includes("continue_extension"), JSON.stringify(stuck));  // tanpa Lanjutkan
  assert.ok(stuck.includes("confirm_sent") && stuck.includes("close"), `UAT 2 Des 2026: ${JSON.stringify(stuck)}`);  // jalan keluar tetap ada
});

// STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts, tests/statusActions.test.ts) | E2E BELUM
// Dulu tes ini mengunci perilaku keliru: log worker dengan semua pertanyaan sudah terjawab (kartu "Isi sendiri di halaman lowongan",
// tanpa kolom jawaban) tetap menahan hasOwnForm sehingga "Lanjutkan di ekstensi" dan "Coba lagi" hilang (UAT-067). Sekarang answeredKeys
// berlaku untuk kedua kanal; tanpa answeredKeys (jawaban belum tersimpan) aturan lama tetap: kolom jawaban miliknya sendiri.
test("kartu worker dengan jawaban tersimpan: answeredKeys menutup pertanyaan, jadi Lanjutkan di ekstensi dan Coba lagi muncul (UAT-067)", () => {  // log worker dengan jawaban tersimpan
  const row = staleExtensionReadyRow({ channel: null, jobType: "apply" });  // baris worker
  const key = row.questions![0].key;  // kunci pertanyaan
  const got = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse", answeredKeys: new Set([key]) });  // hitung tombol dengan answeredKeys
  assert.ok(got.includes("continue_extension") && got.includes("rerun"), JSON.stringify(got));  // Lanjutkan di ekstensi dan Coba lagi
  assert.ok(got.includes("close"), `Tutup hilang: ${JSON.stringify(got)}`);  // Tutup ada
  const unknown = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_OK, platform: "greenhouse" });  // tanpa answeredKeys aturan lama
  assert.ok(!unknown.includes("continue_extension") && !unknown.includes("rerun"), `tanpa answeredKeys aturan lama: ${JSON.stringify(unknown)}`);  // tidak ada Lanjutkan dan Coba lagi
  assert.ok(unknown.includes("confirm_sent") && unknown.includes("close"), `UAT 2 Des 2026: ${JSON.stringify(unknown)}`);  // jalan keluar tetap ada
});

// ---- Riwayat: terkirim, diganti, ditutup ----
// ---- Riwayat: terkirim, diganti, ditutup ------------------------------------------------------------

// Riwayat: terkirim, diganti, dan ditutup punya tindakan sendiri.
test("Riwayat: terkirim, diganti, dan ditutup punya tindakan sendiri", () => {
  assert.deepEqual(panelActions({ stage: "sent", approvalStatus: "approved" }), ["view_application"]);  // terkirim: lihat lamaran
  assert.deepEqual(panelActions({ stage: "replaced", approvalStatus: "approved" }), ["view_new_approval"]);  // diganti: lihat persetujuan baru
  assert.deepEqual(panelActions({ stage: "closed", approvalStatus: "approved" }), ["reapply"]);  // ditutup: ajukan lagi
});

// Ditutup pengguna masuk Riwayat dan mengalahkan kirim belum terkonfirmasi, tetapi tidak mengalahkan sukses.
test("ditutup pengguna: tahap closed di Riwayat, mengalahkan kirim yang belum terkonfirmasi, tetapi tidak mengalahkan success", () => {
  const unverified = agentRow("completed", { status: "submit_unverified" }, { claim_state: "closed" });  // log unverified dengan klaim closed
  const placed = place(approved(), { agent: unverified });  // penempatan
  assert.equal(placed.stage, "closed");  // tahap closed
  assert.equal(placed.tab, "history");  // tab Riwayat
  assert.equal(placed.label, STAGE_LABEL.closed);  // label tahap closed
  assert.equal(describeAgentApply(unverified).label, AGENT_CLOSED_LABEL);  // label agen ditutup
  assert.equal(place(approved(), { agent: agentRow("completed", { status: "success" }, { claim_state: "closed" }) }).stage, "sent");  // sukses tetap sent
  // diganti persetujuan baru, juga bila agen sempat mencatat kirim belum terkonfirmasi
  assert.equal(place(approved(), { agent: agentRow("completed", { status: "submit_unverified" }, { claim_state: "abandoned" }) }).stage, "replaced");
});

// Terkirim atas konfirmasi pengguna dibedakan dari konfirmasi sistem.
test("terkirim atas konfirmasi pengguna: label dan tahap membedakannya dari konfirmasi sistem", () => {
  const log = agentLogFacts({ status: "success", created_at: iso(NOW), details: { manual: true, confirmed_by: "user", reason: "manual_submit" } });  // log sukses manual oleh pengguna
  assert.equal(log.manual, true);  // manual true
  assert.equal(log.confirmed_by, "user");  // dikonfirmasi pengguna
  assert.equal(describeLogOutcome(log)?.label, AGENT_USER_CONFIRMED_LABEL);  // label konfirmasi pengguna
  // log lama tanpa confirmed_by tetap memakai label lama
  assert.notEqual(describeLogOutcome(agentLogFacts({ status: "success", created_at: iso(NOW), details: { manual: true } }))?.label, AGENT_USER_CONFIRMED_LABEL);  // log lama tanpa confirmed_by
  const row = manualSentRow(undefined, iso(NOW), "user");  // baris terkirim manual
  assert.equal(row.confirmed_by, "user");  // confirmed_by user
  const placed = place(approved(), { sent: true, agent: row });  // penempatan sent
  assert.equal(placed.stage, "sent");  // tahap sent
  assert.equal(placed.label, SENT_BY_USER_LABEL);  // label terkirim oleh pengguna
  assert.equal(place(approved(), { sent: true, agent: manualSentRow(undefined, iso(NOW)) }).label, STAGE_LABEL.sent);  // tanpa user: label biasa
});

// ---- kasus audit: email terkirim sesudah percobaan ekstensi berhenti ----
// ---- kasus audit Gemini 26 November 2026 -----------------------------------------------------------------

// Email terkirim sesudah ekstensi berhenti: tetap Terkirim, teks percobaan lama diganti.
test("GoToGroup: email terkirim sesudah percobaan ekstensi yang berhenti: tetap Terkirim, teks percobaan lama diganti", () => {
  const stale = agentRow("completed", { status: "incomplete", details: { reason: "partly_filled", channel: "extension", questions_pending: 2 } });  // percobaan lama belum lengkap
  assert.equal(place(approved({ expires_at: PAST }), { sent: true, agent: stale }).stage, "sent");  // tahap sent walau kedaluwarsa
  const view = describeSentApproval(stale, "email");  // jelaskan terkirim lewat email
  assert.equal(view?.label, SENT_VIA_EMAIL_LABEL);  // label lewat email
  assert.equal(view?.tone, "sent");  // nada sent
  assert.match(view?.hint ?? "", /tidak perlu dikerjakan/);  // petunjuk tidak perlu dikerjakan
  assert.equal(describeSentApproval(stale, "agent")?.tone, "sent");  // via agen tetap sent
  // percobaan terbaru memang terkirim: tidak ada penggantian
  assert.equal(describeSentApproval(agentRow("completed", { status: "success" }), "agent"), null);  // percobaan terbaru memang terkirim: tanpa penggantian
});

// Tes pembaca teks: kartu persetujuan memasang tindakan di semua tahap dan memakai sentVia.
test("kartu persetujuan memasang tindakan di semua tahap, memakai sentVia, dan tidak menampilkan formulir lama pada yang terkirim", () => {
  const page = read("../src/routes/approvals.tsx");  // baca source halaman
  assert.match(page, /<OutcomeActions[^>]*approvalId=\{request\.id\}/);  // komponen tindakan dipasang
  assert.match(page, /stage=\{placement\.stage\}/);  // mengirim tahap
  assert.match(page, /sentVia=\{sentVia\}/);  // mengirim sentVia
  assert.match(page, /const isSent = placement\.stage === 'sent'/);  // isSent dari tahap
  assert.match(page, /closed:\s+\{ icon: XCircle/);  // ikon tahap closed
  // tombol Muat ulang tidak menampilkan layar Memuat penuh
  assert.match(page, /loadData\(\{ quiet: true \}\)/);  // muat ulang tanpa layar penuh
});

// Data pembaca halaman Persetujuan untuk satu kumpulan baris agen.
/** Data pembaca halaman Persetujuan untuk satu kumpulan baris agen, bentuknya sama dengan hasil loadEmailApplyData. */
const sourceData = (agent: Record<string, AgentApplyRow>, over: Partial<PlacementSourceData> = {}): PlacementSourceData => ({  // buat PlacementSourceData
  ...emptyPlacementData(),  // dasar kosong
  agentKnown: true,  // status agen terbaca
  agent,
  ...over,
});

// Dashboard: kode dan pertanyaan dari persetujuan kedaluwarsa tidak dihitung.
test("dashboard: kode dan pertanyaan milik persetujuan kedaluwarsa tidak dihitung (banner menunjuk halaman yang tidak menampilkannya)", () => {
  const queueRows = [  // dua baris antrean
    { id: "q-exp", job_type: "extension_apply", status: "completed", created_at: iso(NOW - 100_000), payload: { approval_request_id: "apr-expired" } },
    { id: "q-live", job_type: "extension_apply", status: "completed", created_at: iso(NOW - 90_000), payload: { approval_request_id: "apr-live" } },
  ];
  const question = { key: "gaji", label: "Berapa ekspektasi gajimu?", kind: "text", required: true };
  const applyLogs = ["apr-expired", "apr-live"].map((id, i) => ({  // dua log incomplete
    status: "incomplete",
    created_at: iso(NOW - 80_000 + i),
    details: { channel: "extension", approval_request_id: id, reason: "partly_filled", questions: [question], questions_pending: 1 },
  }));
  const history = [  // riwayat: satu kedaluwarsa, satu hidup
    { id: "apr-expired", status: "approved", expires_at: PAST },
    { id: "apr-live", status: "approved", expires_at: FUTURE },
  ];
  const data = sourceData(buildAgentApplyRows(queueRows, [], applyLogs));  // data sumber dari baris agen
  const after = summarizeUrgentActions({ history, data, now: NOW });  // ringkasan
  assert.equal(after.pendingQuestionsCount, 1);  // hanya satu pertanyaan
  assert.equal(after.total, 1);  // total satu
  const none = summarizeUrgentActions({ history: [history[0]], data, now: NOW });  // hanya yang kedaluwarsa
  assert.equal(none.total, 0);  // total 0
  // Status agen belum terbaca (pemuat gagal): kartu disetujui tidak dihitung, sama dengan halaman Persetujuan.
  assert.equal(summarizeUrgentActions({ history, now: NOW }).total, 0);  // status agen tak terbaca: tidak dihitung
  assert.deepEqual([...liveApprovalIds([{ id: "a", status: "approved", expires_at: FUTURE }, { id: "b", status: "rejected", expires_at: FUTURE }, { id: "c", status: "approved" }, null, "x"], NOW)], ["a"]);
});

// ---- banner Beranda sama dengan tab Menunggu (audit production 26 November 2026, 23.20 WIB) -----------

const UNVERIFIED = agentRow("completed", { status: "submit_unverified" });  // contoh log submit_unverified

// Banner Beranda: kartu Binance kirim belum terkonfirmasi dihitung terpisah dari draf pending.
test("banner Beranda: kartu Binance 'kirim belum terkonfirmasi' (kedaluwarsa, tetap di Menunggu) dihitung terpisah dari draf pending", () => {
  // Persis isi tab Menunggu di production: satu draf pending yang masih berlaku, satu kartu Binance perlu dicek.
  const pendingApprovals = [{ id: "apr-uji", status: "pending", expires_at: FUTURE }];  // satu draf pending
  const history = [{ id: "apr-bin", status: "approved", expires_at: PAST }];  // satu kartu Binance
  const data = sourceData({ "apr-bin": UNVERIFIED });  // data agen
  const summary = summarizeUrgentActions({ pendingApprovals, history, data, now: NOW });  // hitung
  assert.deepEqual(summary, { ...EMPTY_URGENT_SUMMARY, pendingApprovalsCount: 1, unverifiedCount: 1, total: 2 });  // satu draf dan satu perlu dicek
  // Sebelum perbaikan banner hanya melihat draf pending: tanpa data agen, kartu Binance tidak ikut (agen belum terbaca).
  assert.equal(summarizeUrgentActions({ pendingApprovals, history, now: NOW }).unverifiedCount, 0);  // tanpa data agen: tidak dihitung
});

// Kartu yang tidak ada di Menunggu tidak dihitung.
test("banner Beranda: kartu yang tidak ada di Menunggu tidak dihitung (kedaluwarsa, sudah terkirim, ditutup, diganti, lazy-kedaluwarsa)", () => {
  const history = [  // lima kartu di riwayat
    { id: "apr-bin", status: "approved", expires_at: PAST },
    { id: "apr-sent", status: "approved", expires_at: PAST },
    { id: "apr-closed", status: "approved", expires_at: PAST },
    { id: "apr-abandoned", status: "approved", expires_at: PAST },
    { id: "apr-rejected", status: "rejected", expires_at: FUTURE },
  ];
  const pendingApprovals = [{ id: "apr-lazy", status: "pending", expires_at: PAST }];  // draf lama kedaluwarsa
  const agent = {  // data agen per kartu
    "apr-bin": UNVERIFIED,
    "apr-sent": UNVERIFIED,
    "apr-closed": { ...UNVERIFIED, claim_state: "closed" as const },
    "apr-abandoned": { ...UNVERIFIED, claim_state: "abandoned" as const },
  };
  // Hanya apr-bin yang masih di Menunggu. apr-sent punya log success, jadi pindah ke Riwayat.
  const data = sourceData(agent, { used: new Set(["apr-sent"]) });  // apr-sent punya log sukses
  const summary = summarizeUrgentActions({ pendingApprovals, history, data, now: NOW });  // hitung
  assert.equal(summary.unverifiedCount, 1);  // satu perlu dicek
  assert.equal(summary.pendingApprovalsCount, 0, "draf pending yang kedaluwarsa ada di Riwayat");  // draf kedaluwarsa tidak dihitung
  assert.equal(summary.total, 1);  // total satu
});

// Pending yang kedaluwarsa dan tidak tampil di Menunggu tetap tidak dihitung.
test("banner Beranda: persetujuan pending yang kedaluwarsa dan tidak tampil di Menunggu tetap tidak dihitung", () => {
  const summary = summarizeUrgentActions({ pendingApprovals: [{ id: "a", status: "pending", expires_at: PAST }, { id: "b", status: "pending", expires_at: FUTURE }], now: NOW });  // dua draf, satu kedaluwarsa
  assert.equal(summary.pendingApprovalsCount, 1);  // hanya satu
  assert.equal(summary.total, 1);  // total satu
});

// Tiap hitungan banner sama dengan jumlah kartu tahap itu di tab Menunggu (satu aturan penempatan).
test("banner Beranda: setiap hitungan sama dengan jumlah kartu tahap itu di tab Menunggu (satu aturan penempatan)", () => {
  const code = agentRow("processing", { status: "awaiting_code", details: { awaiting_until: iso(NOW + 600_000), code_length: 6 } });  // log menunggu kode
  const ask = agentRow("completed", { status: "incomplete", details: { reason: "partly_filled", questions: [{ key: "gaji", label: "Berapa ekspektasi gajimu?", kind: "text" }], questions_pending: 1 } });  // log pertanyaan
  const pendingApprovals = [  // dua draf
    { id: "p1", status: "pending", expires_at: FUTURE },
    { id: "p2", status: "pending", expires_at: FUTURE },
  ];
  const history = [  // riwayat tujuh kartu
    { id: "code", status: "approved", expires_at: FUTURE },
    { id: "ask", status: "approved", expires_at: FUTURE },
    { id: "unv-live", status: "approved", expires_at: FUTURE },
    { id: "unv-old", status: "approved", expires_at: PAST },
    { id: "run", status: "approved", expires_at: FUTURE },
    { id: "wait", status: "approved", expires_at: FUTURE },
    { id: "old-ask", status: "approved", expires_at: PAST },
  ];
  const data = sourceData({  // data agen
    code,
    ask,
    "unv-live": UNVERIFIED,
    "unv-old": UNVERIFIED,
    run: agentRow("processing"),
    "old-ask": ask,
  });
  const summary = summarizeUrgentActions({ pendingApprovals, history, data, now: NOW });  // hitung banner
  assert.deepEqual(  // hitungan per kelompok
    { review: summary.pendingApprovalsCount, code: summary.awaitingCodeCount, ask: summary.pendingQuestionsCount, unverified: summary.unverifiedCount },
    { review: 2, code: 1, ask: 1, unverified: 2 },  // hasil yang diharapkan
  );
  assert.equal(summary.total, 6);  // total enam

  // Aturan yang sama dengan halaman Persetujuan: cocokkan dengan hasil splitApprovalTabs pada data yang sama.
  const tabs = splitApprovalTabs([...pendingApprovals, ...history], (a) => placementContextFromData(data, a.id), NOW);  // bandingkan dengan pembagian tab asli
  const inMenunggu = (stage: ApprovalStage) => tabs.pending.filter((p) => p.placement.stage === stage).length;  // helper hitung kartu per tahap
  assert.equal(summary.pendingApprovalsCount, pendingBreakdown(tabs).review);  // draf = review
  assert.equal(summary.unverifiedCount, inMenunggu("unverified"));  // perlu dicek = unverified
  assert.equal(summary.awaitingCodeCount + summary.pendingQuestionsCount, inMenunggu("needs_action"));  // kode + pertanyaan = needs_action
  // Kartu yang berjalan (processing) dan yang belum punya tugas (not_started) bukan tindakan pengguna.
  assert.equal(inMenunggu("processing"), 1);  // sedang diproses tidak dihitung
  assert.equal(inMenunggu("not_started"), 1);  // belum ada tugas tidak dihitung
});

// ---- banner Beranda menghitung setiap tahap Menunggu yang butuh tindakan (keputusan Hans, 27 November 2026) ----------

// Satu kasus uji per tahap Menunggu (tabel kasus).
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

const READY_STOP = agentRow("completed", { status: "ready" });  // log siap berhenti sebelum kirim
const waitingForLogin = () => agentRow("processing", { status: "awaiting_login", details: { awaiting_until: iso(NOW + 600_000) } });  // log menunggu login
const waitingForCode = () => agentRow("processing", { status: "awaiting_code", details: { awaiting_until: iso(NOW + 600_000), code_length: 6 } });  // log menunggu kode
const withQuestion = () =>  // log dengan pertanyaan
  agentRow("completed", { status: "incomplete", details: { reason: "partly_filled", questions: [{ key: "gaji", label: "Berapa ekspektasi gajimu?", kind: "text" }], questions_pending: 1 } });

const STAGE_CASES: StageCase[] = [  // daftar kasus per tahap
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

const caseApproval = (c: StageCase, id: string) =>  // bentuk persetujuan sesuai kasus
  c.pending ? { pendingApprovals: [{ id, status: "pending", expires_at: FUTURE }], history: [] } : { pendingApprovals: [], history: [{ id, status: "approved", expires_at: FUTURE }] };

for (const c of STAGE_CASES) {  // satu test dibuat per kasus
  test(`banner Beranda, tahap ${c.stage} (${c.name}): ${c.field ? `satu baris "${c.text}"` : "tidak dihitung"}`, () => {
    const id = "apr-case";  // id contoh
    const data = c.data(id);  // data kasus
    const input = { ...caseApproval(c, id), data, now: NOW };  // input hitungan
    // Kartu ada di Menunggu pada tahap yang diharapkan (aturan penempatan yang sama dengan halaman Persetujuan).
    const tabs = splitApprovalTabs([...input.pendingApprovals, ...input.history], (a) => placementContextFromData(data, a.id), NOW);  // pisahkan tab
    assert.equal(tabs.pending.length, 1, c.name);  // satu kartu di Menunggu
    assert.equal(tabs.pending[0].placement.stage, c.stage, c.name);  // tahap sesuai harapan

    const summary = summarizeUrgentActions(input);  // hitung banner
    if (c.field === null) {  // tahap latar tidak dihitung
      assert.deepEqual(summary, EMPTY_URGENT_SUMMARY, c.name);  // ringkasan kosong
      assert.deepEqual(urgentLines(summary), []);  // tanpa baris
      return;
    }
    assert.deepEqual(summary, { ...EMPTY_URGENT_SUMMARY, [c.field]: 1, total: 1 }, c.name);  // hanya kelompok kasus terisi satu
    assert.deepEqual(urgentLines(summary), [{ field: c.field, text: c.text }]);  // satu baris teks
  });
}

// Setiap tahap tab Menunggu terwakili satu kasus; tahap Riwayat tidak dihitung.
test("banner Beranda: setiap tahap tab Menunggu terwakili satu kasus, dan tahap Riwayat tidak pernah dihitung", () => {
  const history: ApprovalStage[] = ["sent", "rejected", "expired", "replaced", "closed"];  // tahap Riwayat
  const pendingStages = (Object.keys(STAGE_LABEL) as ApprovalStage[]).filter((s) => !history.includes(s));  // tahap Menunggu
  assert.deepEqual([...new Set(STAGE_CASES.map((c) => c.stage))].sort(), [...pendingStages].sort());  // kasus mencakup semua tahap Menunggu
  for (const stage of pendingStages) {  // tiap tahap
    const counted = urgentFieldForStage(stage, undefined, NOW) !== null;  // apakah tahap dihitung
    assert.equal(counted, !BACKGROUND_STAGES.has(stage), `${stage}: dihitung atau tidak harus cocok dengan BACKGROUND_STAGES`);  // sesuai daftar tahap latar
  }
  assert.deepEqual([...BACKGROUND_STAGES].sort(), ["checking", "not_started", "processing"]);  // tahap latar persis tiga
  for (const stage of history) assert.equal(urgentFieldForStage(stage, undefined, NOW), null, stage);  // tahap Riwayat -> null
});

// Total banner sama dengan jumlah kartu Menunggu yang butuh tindakan, semua tahap bercampur.
test("banner Beranda: total sama dengan jumlah kartu Menunggu yang butuh tindakan, semua tahap bercampur", () => {
  const ids = STAGE_CASES.map((_, i) => `apr-${i}`);  // id tiap kasus
  let data = sourceData({});  // data awal kosong
  const merge = (next: PlacementSourceData): PlacementSourceData => ({  // fungsi gabung dua data
    ...data,
    agent: { ...data.agent, ...next.agent },
    jobs: { ...data.jobs, ...next.jobs },
    notQueued: { ...data.notQueued, ...next.notQueued },
    testMode: new Set([...data.testMode, ...next.testMode]),
  });
  STAGE_CASES.forEach((c, i) => {  // gabungkan data semua kasus
    // "Status belum terbaca" membutuhkan agentKnown false untuk seluruh data; dicakup tes per tahap di atas.
    if (c.stage === "checking") return;  // lewati status belum terbaca
    data = merge(c.data(ids[i]));
  });
  const active = STAGE_CASES.map((c, i) => ({ c, id: ids[i] })).filter(({ c }) => c.stage !== "checking");  // kasus aktif
  const pendingApprovals = active.filter(({ c }) => c.pending).map(({ id }) => ({ id, status: "pending", expires_at: FUTURE }));
  const history = active.filter(({ c }) => !c.pending).map(({ id }) => ({ id, status: "approved", expires_at: FUTURE }));
  const summary = summarizeUrgentActions({ pendingApprovals, history, data, now: NOW });  // hitung banner

  const tabs = splitApprovalTabs([...pendingApprovals, ...history], (a) => placementContextFromData(data, a.id), NOW);  // pisahkan tab
  assert.equal(tabs.history.length, 0);  // Riwayat kosong
  const needsUser = tabs.pending.filter((p) => !BACKGROUND_STAGES.has(p.placement.stage)).length;  // kartu yang butuh pengguna
  assert.equal(summary.total, needsUser);  // total sama
  assert.equal(summary.total, tabs.pending.length - tabs.pending.filter((p) => BACKGROUND_STAGES.has(p.placement.stage)).length);
  assert.equal(summary.total, active.filter(({ c }) => c.field !== null).length);  // total sama jumlah kasus berbidang
  assert.deepEqual(  // hitungan lengkap per kelompok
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
  assert.equal(urgentLines(summary).length, URGENT_LINES.length, "setiap kelompok punya satu baris");  // satu baris per kelompok
});

// Kartu terisi, gagal, LinkedIn, atau email yang kedaluwarsa tanpa tugas aktif pindah ke Riwayat dan tidak dihitung.
test("banner Beranda: kartu terisi, gagal, LinkedIn, atau email yang kedaluwarsa tanpa tugas aktif pindah ke Riwayat dan tidak dihitung", () => {
  // Hanya kartu terisi yang masih berlaku yang ada di Menunggu.
  const history = [  // lima kartu
    { id: "filled-old", status: "approved", expires_at: PAST },
    { id: "failed-old", status: "approved", expires_at: PAST },
    { id: "manual-old", status: "approved", expires_at: PAST },
    { id: "email-old", status: "approved", expires_at: PAST },
    { id: "filled-live", status: "approved", expires_at: FUTURE },
  ];
  const data = sourceData(  // data agen dan notQueued
    { "filled-old": READY_STOP, "failed-old": agentRow("failed"), "filled-live": READY_STOP },
    { notQueued: { "manual-old": "manual", "email-old": "email_direct" } },
  );
  const summary = summarizeUrgentActions({ history, data, now: NOW });  // hitung
  assert.deepEqual(summary, { ...EMPTY_URGENT_SUMMARY, filledNotSentCount: 1, total: 1 });  // hanya satu terisi dan masih hidup
});

// Kata di tiap baris banner sama dengan label kartu tahap itu.
test("banner Beranda: kata di tiap baris sama dengan label kartu tahap itu di tab Menunggu", () => {
  const text = (field: UrgentCountField) => URGENT_LINES.find((l) => l.field === field)!.text(1).toLowerCase();  // helper teks baris kelompok
  assert.ok(text("fillYourselfCount").includes(STATUS_TERM.fillYourself.toLowerCase()));  // isi LinkedIn
  assert.ok(text("sendByEmailCount").includes(STATUS_TERM.sendByEmail.toLowerCase()));  // isi email
  assert.ok(text("filledNotSentCount").includes(STAGE_LABEL.filled_not_sent.toLowerCase()));  // terisi belum terkirim
  assert.ok(text("failedRetryCount").includes(STATUS_TERM.retryable.toLowerCase()));  // bisa dicoba lagi
  assert.ok(text("testModeCount").includes(EMAIL_TEST_MODE_LABEL.toLowerCase()));  // mode uji
  assert.ok(text("unverifiedCount").includes("kirim belum terkonfirmasi"));  // kirim belum terkonfirmasi
  assert.ok(text("pendingApprovalsCount").includes("menunggu persetujuanmu"));  // menunggu persetujuan
  assert.equal(new Set(URGENT_LINES.map((l) => l.field)).size, URGENT_LINES.length, "satu baris per kelompok");  // satu baris per kelompok
  // Tidak memakai label lama atau kata antre untuk tahap yang tidak punya giliran.
  for (const l of URGENT_LINES) assert.doesNotMatch(l.text(1), /giliran|antre|\{|undefined/i, l.field);  // tidak memakai kata antre
});

// Banner tidak punya aturan penempatan sendiri; batas Riwayat sama dengan halaman Persetujuan.
test("banner Beranda: tidak ada aturan penempatan sendiri, dan angkanya memakai batas Riwayat yang sama dengan halaman Persetujuan", () => {
  const lib = read("../src/lib/dashboardUrgent.ts");  // baca source lib
  assert.match(lib, /splitApprovalTabs\(/);  // memakai splitApprovalTabs
  assert.match(lib, /placementContextFromData\(/);  // memakai placementContextFromData
  assert.doesNotMatch(lib, /liveApprovalIds|effectiveApprovalStatus|Date\.parse/, "kedaluwarsa ditentukan placeApproval, bukan banner");  // tanpa aturan kedaluwarsa sendiri
  const dash = read("../src/routes/dashboard.tsx");  // source Beranda
  const page = read("../src/routes/approvals.tsx");  // source Persetujuan
  assert.match(dash, /getApprovalHistory\(\{ limit: APPROVAL_HISTORY_LIMIT \}\)/);  // Beranda memuat riwayat dengan batas yang sama
  assert.match(page, /getApprovalHistory\(\{ limit: APPROVAL_HISTORY_LIMIT \}\)/);  // Persetujuan sama
  assert.match(dash, /loadEmailApplyData\(/);  // Beranda memuat data agen
  assert.match(page, /placementContextFromData\(emailData, a\.id/);  // Persetujuan memakai konteks penempatan
});

// Lamaran Ditutup tidak memakai bukti lamaran lain untuk lowongan yang sama (percobaan dibatasi per lamaran).
test("Datadog yang Ditutup tidak memakai bukti lamaran lain untuk lowongan yang sama (percobaan dibatasi per lamaran)", () => {
  const apps = [  // tiga lamaran
    { id: "app-tutup", job_id: "job-dd", created_at: "2026-11-20T16:00:00Z" },
    { id: "app-baru", job_id: "job-dd", created_at: "2026-11-20T16:27:00Z" },
    { id: "app-lain", job_id: "job-x", created_at: "2026-11-20T10:00:00Z" },
  ];
  const rows = {  // log per lowongan
    "job-dd": [
      { job_id: "job-dd", status: "success", created_at: "2026-11-25T14:24:00Z", details: { approval_request_id: "apr-baru" } },
      { job_id: "job-dd", status: "ready", created_at: "2026-11-20T16:46:00Z", details: { approval_request_id: "apr-baru-1" } },
      { job_id: "job-dd", status: "ready", created_at: "2026-11-20T16:02:00Z", details: { approval_request_id: "apr-tutup" } },
    ],
  };
  const got = attemptsForApplications(apps, rows);  // hitung percobaan
  assert.equal(got["app-tutup"].facts?.log_status, "ready", "lamaran Ditutup hanya melihat percobaannya sendiri");  // lamaran Ditutup hanya melihat miliknya
  assert.equal(got["app-tutup"].facts?.approval_request_id, "apr-tutup");  // id persetujuan miliknya
  assert.equal(got["app-baru"].facts?.log_status, "success", "lamaran terbaru mendapat semua percobaan sesudah dibuat");  // lamaran terbaru melihat semua sesudahnya
  assert.equal(got["app-lain"], undefined, "tanpa percobaan: tanpa isian");  // tanpa percobaan: tidak ada isian
  assert.deepEqual(attemptsForApplications(null, rows), {});  // data lamaran null
  assert.deepEqual(attemptsForApplications(apps, null), {});  // data log null
  assert.deepEqual(attemptsForApplications([{ id: "z", job_id: "job-dd", created_at: "bukan tanggal" }], rows), {});  // tanggal rusak
});

// Detail lamaran: persetujuan kedaluwarsa tidak diarahkan ke Persetujuan; teks uji coba lama hilang.
test("jendela detail lamaran: IDEKU dengan persetujuan kedaluwarsa tidak diarahkan ke Persetujuan; teks uji coba lama hilang", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman Lamaran Saya
  assert.match(src, /liveApprovalIds\(list\)/);  // memakai liveApprovalIds
  assert.match(src, /\{selectedQuestionCount > 0 && approvalLive && \(/);  // pertanyaan hanya bila persetujuan hidup
  assert.match(src, /\{selectedAwaitingCode && approvalLive && \(/);  // kode hanya bila persetujuan hidup
  assert.match(src, /data-testid="agent-stale-approval"/);  // penanda persetujuan basi
  assert.doesNotMatch(src, /selama uji coba, pengiriman dimatikan/);  // teks lama hilang
  assert.match(src, /<OutcomeActions[^>]*approvalId=\{selectedApprovalId\}/);  // komponen tindakan dipasang
});

// ---- galat tindakan ----
// ---- galat tindakan ------------------------------------------------------------------------------------------

// Galat 409 already_resolved dan already_sent berarti sudah beres; lainnya pesan yang bisa dipahami.
test("galat tindakan: 409 already_resolved dan already_sent berarti sudah beres, lainnya pesan yang bisa dipahami", () => {
  const e = (status: number, code: string) => new ApiError(status, JSON.stringify({ error: "x", code }));  // helper buat ApiError
  assert.equal(describeOutcomeError(e(409, "already_resolved"), "f").alreadyDone, true);  // sudah selesai
  assert.equal(describeOutcomeError(e(409, "already_sent"), "f").alreadyDone, true);  // sudah terkirim
  const busy = describeOutcomeError(e(409, "agent_working"), "f");  // agen sedang bekerja
  assert.equal(busy.alreadyDone, false);  // belum selesai
  assert.match(busy.message, /masih mengerjakan/);  // pesan menyebut masih mengerjakan
  assert.match(describeOutcomeError(e(409, "pending_exists"), "f").message, /tab Menunggu/);  // ada persetujuan menunggu
  assert.match(describeOutcomeError(e(500, "mark_failed"), "Gagal.").message, /^Gagal\./);  // galat server memakai pesan cadangan
});

// Tahap dipecah ke tab: closed di Riwayat; yang lain tidak ikut.
test("tahap dipecah ke tab: closed ada di Riwayat, dan yang lain tidak ikut ke sana", () => {
  const rows = [  // dua persetujuan
    { id: "a", status: "approved", expires_at: FUTURE },
    { id: "b", status: "approved", expires_at: FUTURE },
  ];
  const tabs = splitApprovalTabs(rows, (r) => ({ agentKnown: true, agent: r.id === "b" ? agentRow("completed", undefined, { claim_state: "closed" }) : undefined }), NOW);  // pisahkan tab
  assert.deepEqual(tabs.history.map((p) => p.item.id), ["b"]);  // b di Riwayat
  assert.deepEqual(tabs.pending.map((p) => p.item.id), ["a"]);  // a di Menunggu
});

// ---- Workable lewat Ekstensi Browser ----
// ---- UAT 2 Desember 2026: Workable lewat Ekstensi Browser ---------------------------------------------------

// Terisi, belum terkirim: Sudah terkirim terdaftar dan digambar.
test("terisi, belum terkirim: Sudah terkirim terdaftar dan digambar, supaya pengguna yang mengirim sendiri bisa mengonfirmasi", () => {
  assert.ok(STAGE_ACTIONS.filled_not_sent.includes("confirm_sent"));  // terdaftar
  assert.equal(allStagesHaveAction(), true);  // semua tahap punya tindakan
  const ready = agentRow("completed", { status: "ready" });  // log ready
  const got = panelActions({ stage: "filled_not_sent", approvalStatus: "approved", row: ready, jobUrl: URL_OK });  // hitung tombol
  for (const id of ["rerun", "confirm_sent", "close"] as StatusActionId[]) assert.ok(got.includes(id), `${id}: ${got.join(",")}`);  // tiga tindakan ada
  // Pola sama dengan stage lain yang punya Sudah terkirim: tidak saat agen bekerja atau persetujuan belum disetujui.
  assert.ok(!panelActions({ stage: "filled_not_sent", approvalStatus: "approved", row: agentRow("processing"), jobUrl: URL_OK }).includes("confirm_sent"));  // tak ada saat agen bekerja
  assert.ok(!panelActions({ stage: "filled_not_sent", approvalStatus: "pending", row: ready, jobUrl: URL_OK }).includes("confirm_sent"));  // tak ada saat belum disetujui
  // Tanpa data apa pun tetap ada Sudah terkirim.
  assert.ok(panelActions({ stage: "filled_not_sent", approvalStatus: "approved" }).includes("confirm_sent"));  // tanpa data tetap ada
});

// CAPTCHA pada log ekstensi: kartu Perlu tindakan menawarkan Sudah terkirim dan Tutup.
test("CAPTCHA pada log ekstensi: kartu Perlu tindakanmu menawarkan Sudah terkirim dan Tutup", () => {
  const row: AgentApplyRow = {  // baris ekstensi
    status: "completed",
    job_type: "extension_apply",
    ...agentLogFacts({ status: "incomplete", created_at: iso(NOW - 60_000), details: { channel: "extension", approval_request_id: "a1", reason: "captcha_blocked" } }),
  };
  const placement = place(approved(), { agent: row });  // penempatan
  assert.equal(placement.stage, "needs_action");  // tahap needs_action
  const got = panelActions({ stage: placement.stage, approvalStatus: "approved", row, jobUrl: "https://apply.workable.com/acme/j/1/", platform: "workable" });  // hitung tombol Workable
  for (const id of ["rerun", "confirm_sent", "close", "open_form"] as StatusActionId[]) assert.ok(got.includes(id), `${id}: ${got.join(",")}`);  // empat tindakan ada
});

const staleExtensionRow = (over: Partial<AgentApplyRow> = {}) =>  // baris ekstensi basi (antrean 30 menit, tanpa denyut)
  agentRow("processing", undefined, { job_type: "extension_apply", queue_created_at: iso(NOW - 30 * 60_000), heartbeat_at: iso(NOW - 10 * 60_000), ...over });

// Tugas ekstensi tidak merespons: Coba lagi, Sudah terkirim, Tutup (tidak buntu di biru).
test("tugas ekstensi tidak merespons: Perlu tindakanmu dengan Coba lagi, Sudah terkirim, dan Tutup (tidak buntu di biru)", () => {
  const row = staleExtensionRow();  // baris basi
  const placement = place(approved(), { agent: row });  // penempatan
  assert.equal(placement.stage, "needs_action");  // tahap needs_action
  assert.equal(describeAgentApply(row, NOW).label, "Ekstensi tidak merespons");  // label tidak merespons
  const got = panelActions({ stage: placement.stage, approvalStatus: "approved", row, jobUrl: URL_OK, platform: "workable", now: NOW });  // hitung tombol
  for (const id of ["rerun", "confirm_sent", "close"] as StatusActionId[]) assert.ok(got.includes(id), `${id}: ${got.join(",")}`);  // tiga tindakan ada

  // Denyut segar: tetap Sedang diproses dan tanpa tombol yang memotong kerja ekstensi.
  const fresh = staleExtensionRow({ heartbeat_at: iso(NOW - 30_000) });  // denyut segar
  const freshPlacement = place(approved(), { agent: fresh });  // penempatan
  assert.equal(freshPlacement.stage, "processing");  // tahap processing
  const freshActions = panelActions({ stage: freshPlacement.stage, approvalStatus: "approved", row: fresh, jobUrl: URL_OK, now: NOW });  // hitung tombol
  assert.ok(!freshActions.includes("confirm_sent") && !freshActions.includes("close"));  // tanpa Sudah terkirim dan Tutup
  assert.equal(urgentFieldForStage("needs_action", row, NOW), "otherActionCount");  // hitungan banner tetap otherActionCount
});

test("tugas ekstensi tidak merespons dengan persetujuan kedaluwarsa: pindah ke Riwayat dengan tiga tindakan", () => {
  const row = staleExtensionRow();
  const placement = place(approved({ expires_at: iso(NOW - 60_000) }), { agent: row });
  assert.equal(placement.stage, "expired");
  const got = panelActions({ stage: placement.stage, approvalStatus: "approved", row, jobUrl: URL_OK, now: NOW });
  for (const id of ["confirm_sent", "retry_fresh", "close"] as StatusActionId[]) assert.ok(got.includes(id), `${id}: ${got.join(",")}`);
});

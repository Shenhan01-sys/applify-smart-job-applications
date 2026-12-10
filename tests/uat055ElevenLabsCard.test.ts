// Tes unit + pembaca-source untuk kartu persetujuan lowongan Ashby: src/lib/agentApplyRows.ts, agentApplyStatus.ts, agentEvidence.ts, approvalTabs.ts, agentRunCard.ts, formQuestions.ts, selfFillActions.ts.
// Datanya fixture JSON dari baris production (antrean, log percobaan, jalan agen ekstensi, jawaban tersimpan). Fixture = data contoh tetap yang dimuat tes, jadi hasilnya selalu sama.
// Yang dijaga: kartu tidak boleh menulis 'sudah lengkap' bila log isian mencatat kolom wajib kosong, dan tombol Sudah terkirim serta Tutup selalu ada.
// Jalankan: node --test pada file tes ini. node:test adalah test runner bawaan Node, assert/strict adalah pembanding ketat.
// Padanan Laravel: feature test PHPUnit/Pest dengan fixture JSON, lalu assertSee dan assertDontSee pada view kartu.
import { readFileSync } from "node:fs";
import test from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat (setara === bukan ==)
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
const fx = JSON.parse(readFileSync(new URL("./fixtures/uat055-elevenlabs-ashby.json", import.meta.url), "utf8")); // fixture JSON dibaca satu kali dari disk
const APPROVAL_ID: string = fx.approval.id; // id persetujuan di fixture
const JOB_URL: string = fx.job_url;
// Sebelum masa berlaku habis (4 Des 15.42 UTC) dan sesudah percobaan terakhir (3 Des 15.56 UTC).
const NOW = Date.parse("2026-12-03T17:00:00Z"); // waktu tetap agar hasil tes deterministik

const extensionLogs = fx.logs.filter((l: any) => l.details?.channel === "extension"); // log yang ditulis ekstensi browser
const workerLogs = fx.logs.filter((l: any) => typeof l.details?.queue_job_id === "string" && l.details?.channel !== "extension"); // log yang ditulis worker server
const rows = buildAgentApplyRows(fx.queue, workerLogs, extensionLogs); // baris agen gabungan per persetujuan
const row: AgentApplyRow = rows[APPROVAL_ID];
const latestRun = fx.agent_runs[fx.agent_runs.length - 1] as AgentRunRow; // jalan agen terakhir di fixture
const runWith = (over: Partial<AgentRunRow> = {}): AgentRunRow => ({ ...latestRun, ...over }); // salinan jalan agen dengan sebagian kolom diganti

// Memastikan penggabung baris agen memilih log terbaru, bukan log ready lama yang isinya mirip.
test("UAT-055 data nyata: log terbaru (cab828c1) dipilih, bukan log ready lama dengan isi serupa", () => {
  assert.ok(row, "baris agen ada untuk persetujuan ini"); // baris agen harus ada
  assert.equal(row.log_status, "incomplete"); // log terbaru berstatus belum lengkap
  assert.equal(row.reason, "partly_filled");
  assert.equal(row.channel, "extension");
  assert.deepEqual(row.remaining_required, ["Location"]); // kolom wajib yang kosong hanya Location
  assert.equal(row.logged_at, "2026-12-03T15:56:31.522898+00:00");
  assert.equal(row.job_type, "extension_apply"); // jenis antrean dari ekstensi
});

// Label dan penempatan kartu harus jujur: Perlu tindakanmu dan Terisi sebagian, tanpa klaim lengkap.
test("UAT-055 status terbaca benar: Perlu tindakanmu, Terisi sebagian, tidak ada klaim lengkap", () => {
  const view = describeAgentApply(row, NOW);
  assert.equal(view.label, AGENT_PARTIAL_LABEL); // label sama dengan konstanta label terisi sebagian
  assert.equal(view.tone, "manual");
  assert.match(view.hint, /Isian wajib yang belum terisi: Location/); // petunjuk menyebut kolom Location
  assert.doesNotMatch(view.hint, /sudah lengkap|siap dikirim/); // petunjuk tidak boleh mengklaim lengkap
  const placed = placeApproval(fx.approval, { agent: row, agentKnown: true, now: NOW });
  assert.equal(placed.stage, "needs_action"); // tahap kartu: perlu tindakan
  assert.equal(placed.label, "Perlu tindakanmu");
  assert.equal(placed.tab, "pending"); // tab yang menampung: pending
});

// Ringkasan model mengklaim lengkap, tetapi log isian mencatat Location kosong. Kartu harus mengikuti log.
test("UAT-055 kartu jalan agen: ringkasan model 'sudah lengkap' tidak tampil bila log isian mencatat Location kosong", () => {
  const run = runWith(); // jalan agen terakhir apa adanya
  assert.match(run.summary ?? "", /sudah lengkap dan siap dikirim/, "bahan tes: ringkasan model memang mengklaim lengkap");
  const gaps = formGapLabels(row); // celah isian dibaca dari log
  assert.deepEqual(gaps, ["Location"]);
  const view = agentRunCardView(run, row)!; // tampilan kartu yang akan dirender
  assert.equal(view.tone, "warning"); // nada peringatan, bukan sukses
  assert.notEqual(view.title, "Agen selesai melengkapi formulir");
  assert.match(view.title, /belum/i);
  assert.match(view.body, /Location/);
  assert.equal(view.agentMessage, null, "teks model yang bertentangan dengan log tidak ditampilkan"); // teks model yang bertentangan disembunyikan
  for (const text of [view.title, view.body, view.agentMessage ?? ""]) assert.doesNotMatch(text, /sudah lengkap|siap dikirim|menunggu persetujuanmu/); // tidak satu pun teks boleh mengklaim lengkap
  assert.equal(view.canContinue, false); // tombol Lanjut tidak ditawarkan
  assert.equal(view.needsInput, false); // tidak meminta input pengguna
});

// Semua jalan agen sukses pada persetujuan ini diberi peringatan yang sama, selama log terbaru menyebut kolom kosong.
test("UAT-055 semua jalan agen sukses pada approval ini diberi peringatan yang sama bila log terbaru menyebut kolom kosong", () => {
  for (const run of fx.agent_runs as AgentRunRow[]) { // ulangi untuk tiap jalan agen
    const view = agentRunCardView(run, row)!; // nada selalu peringatan
    assert.equal(view.tone, "warning", run.id);
    assert.doesNotMatch(view.body, /sudah lengkap|siap dikirim/, run.id);
  }
});

// Kebalikannya: bila log bersih atau tidak ada, kartu tetap sukses (tidak ada peringatan palsu).
test("UAT-055 kartu jalan agen tetap sukses bila log isian tidak menyebut kolom kosong atau tidak ada", () => {
  const clean = agentLogFacts({ status: "ready", created_at: "2026-12-03T15:57:00Z", details: { channel: "extension", remaining_required: [], questions: [] } }); // log bersih tanpa kolom wajib kosong
  const ok = agentRunCardView(runWith(), clean)!;
  assert.equal(ok.tone, "success"); // nada sukses
  assert.equal(ok.title, "Agen selesai melengkapi formulir");
  assert.match(ok.body, /menunggu persetujuanmu/);
  const none = agentRunCardView(runWith())!; // tanpa log sama sekali (pemanggil lama)
  assert.equal(none.tone, "success", "tanpa data log (kompatibel dengan pemanggil lama)");
  // Pertanyaan opsional tidak dihitung kekurangan; log worker/kirim sukses tidak menahan.
  const optional = agentLogFacts({ status: "incomplete", created_at: "2026-12-03T15:57:00Z", details: { channel: "extension", reason: "partly_filled", questions: [{ key: "x", label: "If other", kind: "text", required: false }] } }); // log hanya punya pertanyaan opsional
  assert.deepEqual(formGapLabels(optional), []); // opsional tidak dihitung kekurangan
  const sent = agentLogFacts({ status: "success", created_at: "2026-12-03T15:57:00Z", details: { channel: "extension", remaining_required: ["Location"] } }); // log kirim sukses
  assert.deepEqual(formGapLabels(sent), []); // log kirim sukses tidak menahan kartu
});

// Log yang lebih tua daripada jalan agen bukan bukti tentang jalan itu. Log yang ditulis sesudahnya dianggap percobaan yang sama.
test("UAT-055 log isian yang lebih lama daripada jalan agen tidak membantah jalan agen yang lebih baru", () => {
  const older = agentLogFacts({ status: "incomplete", created_at: "2026-12-03T15:30:00Z", details: { channel: "extension", reason: "partly_filled", remaining_required: ["Location"] } }); // log 26 menit lebih lama
  const view = agentRunCardView(runWith({ updated_at: "2026-12-03T15:56:29.132+00:00" }), older)!;
  assert.equal(view.tone, "success", "log 26 menit lebih tua dari jalan itu: bukan bukti tentang jalan ini"); // log lama tidak membantah jalan baru
  const sameAttempt = agentRunCardView(runWith({ updated_at: "2026-12-03T15:56:29.132+00:00" }), row)!;
  assert.equal(sameAttempt.tone, "warning", "log ditulis 2 detik sesudah jalan selesai: percobaan yang sama"); // log 2 detik sesudahnya tetap berlaku
});

// Saat data masih dimuat, label bukan Status belum terbaca. Bila bacaan gagal, label belum terbaca tetap dipakai.
test("UAT-055 'Status belum terbaca' bukan label saat data masih dimuat; gagal baca tetap berlabel belum terbaca", () => {
  const loading = placeApproval(fx.approval, { agentKnown: false, agentLoading: true, now: NOW }); // agentLoading menyala: data sedang dimuat
  assert.equal(loading.stage, "checking"); // tahap checking
  assert.equal(loading.label, STATUS_LOADING_LABEL); // label khusus memuat
  assert.notEqual(loading.label, STAGE_LABEL.checking);
  const failed = placeApproval(fx.approval, { agentKnown: false, now: NOW }); // bacaan gagal, tidak sedang memuat
  assert.equal(failed.stage, "checking");
  assert.equal(failed.label, "Status belum terbaca"); // label jujur: belum terbaca
  // Data sudah terbaca: baris ada, label benar walau agentLoading masih terbawa.
  assert.equal(placeApproval(fx.approval, { agent: row, agentKnown: true, agentLoading: true, now: NOW }).stage, "needs_action"); // data sudah terbaca: tahap benar walau agentLoading terbawa
  const data = { agent: {}, used: new Set<string>(), jobs: {}, testMode: new Set<string>(), agentKnown: false, agentLoading: true, notQueued: {} }; // data kosong awal dari service
  const ctx = placementContextFromData(data, APPROVAL_ID); // konteks penempatan dari data service
  assert.equal(ctx.agentLoading, true);
  const tabs = splitApprovalTabs([fx.approval], () => ctx, NOW); // pecah persetujuan ke tab pending dan lainnya
  assert.equal(tabs.pending[0].placement.label, STATUS_LOADING_LABEL); // label memuat tampil di tab pending
  assert.equal(describeLoadingAgent().label, AGENT_LOADING_LABEL);
  assert.doesNotMatch(describeLoadingAgent().hint, /Muat ulang status/); // petunjuk memuat tidak menyuruh muat ulang
  assert.equal(describeUnreadAgent().label, AGENT_UNREAD_LABEL);
});

// Jawaban Location sudah tersimpan sebelum percobaan. Kartu menandainya sudah dijawab dan tidak membuka kolom lagi.
test("UAT-055 jawaban Location tersimpan sebelum percobaan: kartu menandainya 'sudah dijawab', bukan membuka kolom", () => {
  const questions = questionsToAnswer(row); // pertanyaan yang masih diminta agen
  assert.deepEqual(questions.map((q) => q.key), ["location"]);
  const answered = answeredButStillAsked(questions, fx.saved_answers, { approvalId: APPROVAL_ID, ranAt: row.logged_at }); // cocokkan dengan jawaban tersimpan dan waktu percobaan
  assert.deepEqual([...answered], ["location"]); // hasilnya Set berisi location
});

// Tombol kartu: Coba lagi, Lanjutkan di ekstensi, Sudah terkirim, Tutup, dan Buka formulir semuanya ada.
test("UAT-055 tindakan kartu: Coba lagi, Lanjutkan di ekstensi, Sudah terkirim, Tutup, dan Buka formulir semuanya ada", () => {
  const questions = questionsToAnswer(row);
  const answered = answeredButStillAsked(questions, fx.saved_answers, { approvalId: APPROVAL_ID, ranAt: row.logged_at });
  const input = { stage: "needs_action" as const, approvalStatus: "approved", row, jobUrl: JOB_URL, platform: "ashby", now: NOW, answeredKeys: answered }; // masukan seragam untuk dua fungsi penghitung tombol
  // Penyebab UAT-055: panel biasa tidak memberi Sudah terkirim di keadaan ini.
  assert.ok(!panelActions(input).includes("confirm_sent"), "bahan tes: panel dasar tidak punya Sudah terkirim"); // panel biasa tidak punya Sudah terkirim
  const actions = cardActions(input); // tombol kartu (versi lengkap)
  for (const id of ["rerun", "continue_extension", "confirm_sent", "close", "open_form"] as const) assert.ok(actions.includes(id), `${id} ada: ${actions.join(",")}`);
  assert.ok(actions.indexOf("confirm_sent") < actions.indexOf("close"), "Sudah terkirim sebelum Tutup"); // Sudah terkirim muncul sebelum Tutup
  assert.equal(canFinishByHand(input), true); // bisa diselesaikan manual
  // Sebelum jawaban tersimpan terbaca (answeredKeys kosong), kartu tetap punya Sudah terkirim dan Tutup.
  const before = cardActions({ ...input, answeredKeys: null }); // jawaban tersimpan belum terbaca
  assert.ok(before.includes("confirm_sent") && before.includes("close")); // Sudah terkirim dan Tutup tetap ada
});

// Sudah terkirim tidak ditawarkan saat agen bekerja, saat persetujuan belum disetujui, atau saat lamaran bukan lewat ekstensi.
test("UAT-055 tindakan Sudah terkirim tidak ditawarkan saat agen bekerja atau lamaran bukan lewat ekstensi", () => {
  const active: AgentApplyRow = { ...row, status: "processing", queue_created_at: "2026-12-03T16:59:00Z", heartbeat_at: "2026-12-03T16:59:30Z" }; // baris agen sedang diproses dan detaknya segar
  assert.equal(canFinishByHand({ stage: "needs_action", approvalStatus: "approved", row: active, now: NOW }), false); // agen aktif: tidak boleh selesai manual
  assert.equal(canFinishByHand({ stage: "needs_action", approvalStatus: "pending", row, now: NOW }), false); // persetujuan masih pending: tidak boleh
  assert.equal(canFinishByHand({ stage: "needs_action", approvalStatus: "approved", row: { ...row, channel: undefined }, now: NOW }), false); // bukan lewat ekstensi: tidak boleh
  assert.equal(canFinishByHand({ stage: "filled_not_sent", approvalStatus: "approved", row, now: NOW }), false); // tahap sudah terisi tetapi belum terkirim: tidak boleh
});

// Jawaban tersimpan yang keliru bisa diubah: pertanyaan kembali ke formulir hanya bila pengguna memilih Ubah jawaban.
test("UAT-055 jawaban tersimpan yang keliru bisa diubah: pertanyaan dikembalikan ke formulir hanya bila pengguna memilih Ubah jawaban", () => {
  const questions = questionsToAnswer(row);
  const answeredKeys = answeredButStillAsked(questions, fx.saved_answers, { approvalId: APPROVAL_ID, ranAt: row.logged_at });
  const initial = partitionAnswered(questions, answeredKeys, new Set()); // belum ada kunci yang sedang diedit
  assert.deepEqual(initial.open.map((q) => q.key), []); // tidak ada pertanyaan terbuka
  assert.deepEqual(initial.answered.map((q) => q.key), ["location"]); // location masuk daftar sudah dijawab
  const editing = partitionAnswered(questions, answeredKeys, new Set(["location"])); // pengguna menekan Ubah jawaban untuk location
  assert.deepEqual(editing.open.map((q) => q.key), ["location"]); // location kembali menjadi terbuka
  assert.deepEqual(editing.answered, []);
  assert.equal(EDIT_ANSWER_LABEL, "Ubah jawaban"); // label tombol tetap Ubah jawaban
  // Kunci tak dikenal pada editing diabaikan.
  assert.deepEqual(partitionAnswered(questions, answeredKeys, new Set(["lain"])).open, []);
});

// Status memuat dimulai dari data awal. Hasil bacaan, berhasil atau gagal, mengakhiri status memuat.
test("UAT-055 data awal halaman berstatus memuat; hasil bacaan (berhasil atau gagal) mengakhiri status memuat", () => {
  const initial = { agent: {}, agentKnown: false, agentLoading: true }; // data awal: sedang memuat
  const failedRead = { agent: {}, agentKnown: false, agentLoading: false };
  assert.equal(keepAgentRowsWhenUnreadable(initial, failedRead).agentLoading, false, "bacaan pertama gagal: jujur 'belum terbaca'"); // bacaan pertama gagal: berhenti memuat
  const okRead = { agent: { [APPROVAL_ID]: row }, agentKnown: true, agentLoading: false };
  const merged = keepAgentRowsWhenUnreadable(initial, okRead); // gabungan data awal dan bacaan sukses
  assert.equal(merged.agentLoading, false);
  assert.equal(merged.agent[APPROVAL_ID], row); // baris agen dipertahankan
  const service = readFileSync(new URL("../src/services/emailApplyService.ts", import.meta.url), "utf8"); // baca source service sebagai teks
  assert.match(service, /notQueued: \{\}, agentKnown: false, agentLoading: true \}\);/, "data awal = memuat"); // regex: data awal bernilai agentLoading true
  assert.match(service, /const data = \{ \.\.\.emptyEmailApplyData\(\), agentLoading: false \};/, "hasil loadEmailApplyData = tidak memuat lagi"); // regex: hasil load bernilai agentLoading false
});

// Tes pembaca-source: pasang kartu di route dan komponen dengan regex pada teks source, karena komponen React tidak dirender di sini.
test("UAT-055 pemasangan di kartu: ringkasan agen dicek terhadap log isian, tombol memakai cardActions, memuat tidak berlabel belum terbaca", () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper baca file relatif
  const route = read("../src/routes/approvals.tsx"); // source route /approvals
  assert.match(route, /<AgentRunCard approvalId=\{request\.id\} formFacts=\{emailData\.agent\[request\.id\] \?\? null\} \/>/); // regex: kartu agen menerima fakta isian untuk tiap persetujuan
  assert.match(route, /placement\.stage !== 'checking' && <AgentRunCard/); // regex: kartu tidak tampil saat tahap checking
  assert.match(route, /agentLoading=\{statusLoading\}/); // regex: status memuat diteruskan ke kartu
  assert.match(route, /\{!statusLoading && <OutcomeActions/); // regex: tombol hasil tidak tampil saat memuat
  const actions = read("../src/components/OutcomeActions.tsx"); // source komponen tombol
  assert.match(actions, /import \{ cardActions \} from "@\/lib\/selfFillActions";/); // regex: impor cardActions
  assert.match(actions, /const actions = cardActions\(\{ stage, approvalStatus, row, jobUrl, platform, answeredKeys \}\);/); // regex: tombol dihitung oleh cardActions
  assert.doesNotMatch(actions, /panelActions\(/); // panelActions tidak dipakai lagi
  const runCard = read("../src/components/AgentRunCard.tsx"); // source komponen kartu jalan agen
  assert.match(runCard, /agentRunCardView\(row, formFacts\)/); // regex: ringkasan dicek terhadap log isian
});

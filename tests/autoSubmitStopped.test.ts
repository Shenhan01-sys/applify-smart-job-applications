// Menguji alasan "kirim otomatis ekstensi berhenti" pada kartu Persetujuan: pembaca log (agentEvidence.ts), teks hasil (agentApplyStatus.ts),
// penyusun baris (agentApplyRows.ts), penempatan (approvalTabs.ts), tindakan (outcomeActions.ts), dan pertanyaan formulir (formQuestions.ts).
// Jenis: unit dengan log buatan. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit dengan factory log + assertSame pada hasil accessor.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { AUTO_SUBMIT_STOPPED_REASON, agentLogFacts } from "../src/lib/agentEvidence.ts";  // alasan berhenti dan pembaca fakta log
import {  // teks label, cadangan, petunjuk, dan penjelas hasil
  AGENT_AUTO_SUBMIT_STOPPED_FALLBACK,
  AGENT_AUTO_SUBMIT_STOPPED_LABEL,
  autoSubmitStoppedHint,
  describeAgentApply,
  describeLogOutcome,
} from "../src/lib/agentApplyStatus.ts";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";  // penyusun baris agen
import { placeApproval } from "../src/lib/approvalTabs.ts";  // penempatan kartu
import { ACTION_LABEL, panelActions } from "../src/lib/outcomeActions.ts";  // label dan tindakan panel
import { questionsToAnswer } from "../src/lib/formQuestions.ts";  // pertanyaan yang perlu dijawab

// -------------------------------------------------------------------------------------------------------------
// Ekstensi Browser melapor kirim otomatisnya berhenti sesudah pengisian `ready` (log ready, details.reason =
// auto_submit_stopped). Kartu menyebut alasannya, bukan kalimat umum "berhenti sebelum kirim", dengan tahap dan tombol sama.
// -------------------------------------------------------------------------------------------------------------

const NOW = Date.parse("2026-12-01T12:00:00Z");  // waktu patokan 1 Desember 2026
const iso = (ms: number) => new Date(ms).toISOString();  // helper ISO
const APPROVAL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";  // id persetujuan contoh
const MESSAGE = "Masih ada kolom wajib yang belum terisi di halaman. Lengkapi dulu, lalu klik Kirim Sekarang di panel.";  // pesan contoh dari ekstensi

const readyLog = (createdAt: number, details: Record<string, unknown> = {}) => ({  // helper: log ready dari ekstensi
  status: "ready",
  created_at: iso(createdAt),
  details: { channel: "extension", approval_request_id: APPROVAL, fields_filled: 16, ...details },
});
const stoppedLog = (createdAt: number, over: Record<string, unknown> = {}) =>  // helper: log berhenti dengan alasan, kode, dan pesan
  readyLog(createdAt, {
    reason: AUTO_SUBMIT_STOPPED_REASON,
    auto_submit_code: "missing_required_fields",
    auto_submit_message: MESSAGE,
    ...over,
  });

// Pesan dan kode alasan hanya dibaca dari log ekstensi dengan alasan auto_submit_stopped.
test("agentLogFacts: pesan dan kode alasan hanya dibaca dari log ekstensi dengan reason auto_submit_stopped", () => {
  const facts = agentLogFacts(stoppedLog(NOW));  // fakta dari log berhenti
  assert.equal(facts.log_status, "ready");  // status log ready
  assert.equal(facts.reason, "auto_submit_stopped");  // alasan berhenti
  assert.equal(facts.channel, "extension");  // kanal ekstensi
  assert.equal(facts.auto_submit_code, "missing_required_fields");  // kode alasan
  assert.equal(facts.auto_submit_message, MESSAGE);  // pesan alasan
  assert.equal(facts.fields_filled, 16, "isian dari log ready sebelumnya ikut terbaca");  // isian dari log sebelumnya ikut terbaca

  // Log worker (tanpa channel extension) atau reason lain: tidak ada pesan.
  assert.equal(agentLogFacts(stoppedLog(NOW, { channel: "worker" })).auto_submit_message, undefined);  // log worker: tanpa pesan
  assert.equal(agentLogFacts(readyLog(NOW, { reason: "code_timeout", auto_submit_message: MESSAGE })).auto_submit_message, undefined);  // alasan lain: tanpa pesan
  // Pesan kosong atau bukan teks: tidak ada pesan (kartu memakai kalimat cadangan).
  assert.equal(agentLogFacts(stoppedLog(NOW, { auto_submit_message: "   " })).auto_submit_message, undefined);  // pesan kosong: tanpa pesan
  assert.equal(agentLogFacts(stoppedLog(NOW, { auto_submit_message: { x: 1 } })).auto_submit_message, undefined);  // pesan bukan teks: tanpa pesan
  // Teks bebas dipotong.
  assert.equal(agentLogFacts(stoppedLog(NOW, { auto_submit_message: "a".repeat(900) })).auto_submit_message?.length, 300);  // teks panjang dipotong
});

// Log ready auto_submit_stopped menampilkan pesan ekstensi, bukan teks umum.
test("describeLogOutcome: log ready auto_submit_stopped menampilkan pesan ekstensi, bukan teks umum, dengan nada ready", () => {
  const view = describeLogOutcome(agentLogFacts(stoppedLog(NOW)));  // tampilan hasil log
  assert.ok(view);  // tampilan ada
  assert.equal(view.label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);  // label khusus
  assert.equal(view.tone, "ready");  // nada ready
  assert.equal(view.suggestEmail, false);  // tanpa saran email
  assert.ok(view.hint.includes(MESSAGE), view.hint);  // petunjuk memuat pesan
  assert.match(view.hint, /Sudah terkirim/, "UAT 2 Des 2026: arahkan pengguna yang mengirim sendiri ke Sudah terkirim");  // petunjuk menyebut Sudah terkirim
  assert.doesNotMatch(view.hint, /tekan Coba lagi/, "tombol Coba lagi tidak ada saat kartu menampilkan pertanyaan");  // tanpa tombol Coba lagi
  assert.doesNotMatch(view.hint, /berhenti sebelum kirim/i, "tidak lagi kalimat umum");  // tanpa kalimat umum

  // Tanpa pesan: kalimat cadangan, tetap bukan null.
  const bare = describeLogOutcome(agentLogFacts(stoppedLog(NOW, { auto_submit_message: undefined })));  // tanpa pesan: kalimat cadangan
  assert.equal(bare?.label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);  // label tetap
  assert.ok(bare?.hint.includes(AGENT_AUTO_SUBMIT_STOPPED_FALLBACK));  // petunjuk memuat cadangan

  // Log ready biasa dan log worker dengan reason yang sama tetap tidak punya hasil khusus.
  assert.equal(describeLogOutcome(agentLogFacts(readyLog(NOW))), null);  // log ready biasa: tanpa hasil khusus
  assert.equal(describeLogOutcome(agentLogFacts(stoppedLog(NOW, { channel: "worker" }))), null);  // log worker: tanpa hasil khusus
});

// Petunjuk: pesan tanpa tanda baca akhir diberi titik; pesan kosong memakai cadangan.
test("autoSubmitStoppedHint: pesan tanpa tanda baca akhir diberi titik, pesan kosong memakai kalimat cadangan", () => {
  assert.match(autoSubmitStoppedHint("Tab hilang"), /Tab hilang\. Periksa/);  // tanpa titik
  assert.match(autoSubmitStoppedHint("Tab hilang."), /Tab hilang\. Periksa/);  // dengan titik
  assert.ok(autoSubmitStoppedHint(null).includes(AGENT_AUTO_SUBMIT_STOPPED_FALLBACK));  // kosong: cadangan
});

// Kartu: log berhenti yang lebih baru menggantikan log ready lama.
test("kartu: log berhenti yang lebih baru menggantikan log ready lama; label dan alasan tampil, tahap Terisi belum terkirim dengan Coba lagi dan Tutup", () => {
  const queue = [{ id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: iso(NOW - 120_000), payload: { approval_request_id: APPROVAL } }];  // antrean ekstensi selesai
  // Log terbaru lebih dulu (kueri halaman mengurutkan menurun): berhenti (NOW) lalu ready (NOW - 60 detik).
  const rows = buildAgentApplyRows(queue, [], [stoppedLog(NOW), readyLog(NOW - 60_000, { queue_job_id: "q-ext" })]);  // susun baris dari log terbaru dan lama
  const row = rows[APPROVAL];  // baris persetujuan
  assert.equal(row.auto_submit_message, MESSAGE);  // pesan terbaca
  assert.equal(row.status, "completed");  // status selesai

  const view = describeAgentApply(row, NOW);  // tampilan kartu
  assert.equal(view.label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);  // label khusus
  assert.ok(view.hint.includes(MESSAGE));  // petunjuk memuat pesan
  assert.equal(view.tone, "ready");  // nada ready

  const approval = { status: "approved", expires_at: iso(NOW + 3_600_000) };  // persetujuan berlaku
  const placement = placeApproval(approval, { agentKnown: true, agent: row, now: NOW });  // penempatan
  assert.equal(placement.stage, "filled_not_sent");  // tahap terisi belum terkirim
  const actions = panelActions({ stage: placement.stage, approvalStatus: "approved", row, jobUrl: "https://apply.workable.com/acme/j/1/" });  // tombol panel
  assert.ok(actions.includes("rerun"), `Coba lagi: ${actions.join(",")}`);  // ada Coba lagi
  assert.ok(actions.includes("close"), `Tutup: ${actions.join(",")}`);  // ada Tutup
  // Pengguna yang mengirim sendiri sesudah ekstensi berhenti perlu menandainya terkirim (UAT 2 Desember 2026, Workable).
  assert.ok(actions.includes("confirm_sent"), `Sudah terkirim: ${actions.join(",")}`);  // ada Sudah terkirim
  assert.equal(ACTION_LABEL.rerun, "Coba lagi");  // label Coba lagi
  assert.equal(ACTION_LABEL.confirm_sent, "Sudah terkirim");  // label Sudah terkirim
});

// Kartu: log berhenti yang membawa pertanyaan tetap tampil sebagai formulir pertanyaan.
test("kartu: log berhenti yang membawa pertanyaan tetap tampil sebagai formulir pertanyaan (Perlu tindakanmu), bukan Terisi belum terkirim", () => {
  const question = { key: "why us", label: "Why do you want to work here?", kind: "textarea", required: true };  // satu pertanyaan contoh
  const queue = [{ id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: iso(NOW - 120_000), payload: { approval_request_id: APPROVAL } }];  // antrean ekstensi
  const rows = buildAgentApplyRows(queue, [], [stoppedLog(NOW, { questions: [question] }), readyLog(NOW - 60_000, { queue_job_id: "q-ext" })]);  // susun baris
  const row = rows[APPROVAL];  // baris persetujuan
  assert.equal(row.reason, AUTO_SUBMIT_STOPPED_REASON);  // alasan berhenti
  assert.equal(row.log_status, "ready");  // status ready
  assert.equal(questionsToAnswer(row).length, 1, "formulir pertanyaan terbaca dari log berhenti terbaru");  // pertanyaan terbaca dari log berhenti
  assert.equal(describeAgentApply(row, NOW).label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);  // label khusus tetap
  const placement = placeApproval({ status: "approved", expires_at: iso(NOW + 3_600_000) }, { agentKnown: true, agent: row, now: NOW });  // penempatan
  assert.equal(placement.stage, "needs_action");  // tahap perlu tindakan
});

// Tanpa log berhenti, log ready ekstensi tetap memakai teks umum.
test("kartu: tanpa log berhenti, log ready ekstensi tetap memakai teks umum seperti sebelumnya", () => {
  const queue = [{ id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: iso(NOW - 120_000), payload: { approval_request_id: APPROVAL } }];  // antrean ekstensi
  const rows = buildAgentApplyRows(queue, [], [readyLog(NOW - 60_000, { queue_job_id: "q-ext" })]);  // susun baris dari log ready saja
  const view = describeAgentApply(rows[APPROVAL], NOW);  // tampilan kartu
  assert.notEqual(view.label, AGENT_AUTO_SUBMIT_STOPPED_LABEL);  // bukan label berhenti
  assert.match(view.label, /berhenti sebelum kirim/);  // label umum berhenti sebelum kirim
});

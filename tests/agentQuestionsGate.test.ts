// TES penjaga formulir pertanyaan di kartu Persetujuan: kapan pertanyaan agen boleh tampil dan kapan disembunyikan.
// Menguji: src/lib/agentApplyStatus.ts (canShowQuestions, logIsNewerThanActiveJob), src/lib/agentApplyRows.ts (buildAgentApplyRows),
// src/lib/approvalTabs.ts, src/lib/dashboardUrgent.ts, src/lib/formQuestions.ts, serta teks AgentQuestions.tsx, emailApplyService.ts, approvals.tsx.
// Jenis: unit + pembaca teks. Cara jalan: `node --test tests/agentQuestionsGate.test.ts`.
// Konsep: tugas ekstensi yang macet tidak boleh menahan pertanyaan selamanya; "basi" ditentukan dari denyut (heartbeat) terakhir.
// Padanan Laravel: tes policy/gate yang memeriksa kapan sebuah form boleh dirender, dengan data antrean dan log buatan.
import { readFileSync } from "node:fs"; // pembaca file source
import { test } from "node:test"; // `test` = satu kasus uji node:test
import assert from "node:assert/strict"; // assert strict
// agentLogFacts: log mentah -> fakta; buildAgentApplyRows: antrean+log -> satu baris per persetujuan.
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { buildAgentApplyRows, isMissingQueueTimingColumn } from "../src/lib/agentApplyRows.ts";
// Aturan murni: apakah formulir pertanyaan boleh tampil, dan apakah log lebih baru dari tugas aktif.
import { canShowQuestions, isAgentApplyActive, logIsNewerThanActiveJob, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts";
// placeApproval: menaruh kartu ke tahap (needs_action, dst.); urgentFieldForStage: kolom hitungan banner mendesak.
import { placeApproval } from "../src/lib/approvalTabs.ts";
import { urgentFieldForStage } from "../src/lib/dashboardUrgent.ts";
// questionsToAnswer: daftar pertanyaan yang masih harus dijawab pengguna.
import { questionsToAnswer } from "../src/lib/formQuestions.ts";

/**
 * Penjaga formulir pertanyaan di kartu Persetujuan (UAT 2 Desember 2026). AgentQuestions dulu menyembunyikan formulir
 * selama ada tugas antrean pending/processing apa pun, sehingga tugas ekstensi yang macet menahan pertanyaan selamanya.
 * Sekarang formulir tampil bila tidak ada tugas yang bekerja, tugasnya basi (ekstensi tidak merespons), atau log yang
 * membawa pertanyaan lebih baru daripada awal tugas aktif.
 */

// Pembaca file source relatif ke file tes.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
// Waktu "sekarang" tetap agar tes deterministik.
const NOW = Date.parse("2026-12-02T10:00:00Z");
// Pembantu: milidetik menjadi string ISO.
const iso = (ms: number) => new Date(ms).toISOString();
// Id persetujuan palsu yang menghubungkan antrean dan log.
const APPROVAL = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
// Satu pertanyaan contoh yang diajukan agen.
const QUESTION = { key: "why us", label: "Why do you want to work here?", kind: "textarea", required: true };

// Pembuat log ekstensi status ready yang membawa pertanyaan; `details` bisa menimpa bawaan.
const extLog = (createdAt: number, details: Record<string, unknown> = {}) => ({
  status: "ready",
  created_at: iso(createdAt),
  details: { channel: "extension", approval_request_id: APPROVAL, fields_filled: 8, questions: [QUESTION], ...details },
});
// Pembuat baris antrean ekstensi; `extra` menambah kolom (heartbeat, dll).
const queueRow = (status: string, createdAt: number, extra: Record<string, unknown> = {}) => ({
  id: "q-ext",
  job_type: "extension_apply",
  status,
  error_message: null,
  created_at: iso(createdAt),
  payload: { approval_request_id: APPROVAL },
  ...extra,
});

// Yang dijamin: komponen AgentQuestions memakai canShowQuestions, bukan lagi isAgentApplyActive mentah.
// Bug yang dicegah: tugas ekstensi yang macet menahan formulir pertanyaan selamanya.
test("AgentQuestions memakai canShowQuestions, bukan lagi isAgentApplyActive mentah", () => {
  const src = read("../src/components/AgentQuestions.tsx"); // baca source komponen
  assert.match(src, /import \{ canShowQuestions, type AgentApplyRow \} from "@\/lib\/agentApplyStatus";/); // komponen mengimpor penjaga baru
  assert.match(src, /const active = !canShowQuestions\(row\);/); // nilai active diturunkan dari penjaga baru
  assert.doesNotMatch(src, /isAgentApplyActive/); // penjaga lama tidak dipakai lagi
  assert.match(src, /if \(active\) return started \? <StartedNote \/> : null;/); // bila aktif: tampilkan catatan "sudah dimulai" atau tidak apa-apa
});

// Yang dijamin: tanpa tugas aktif formulir boleh tampil; tugas bekerja dengan log lama menyembunyikannya.
test("tanpa tugas aktif: formulir boleh tampil; tugas bekerja dengan log lama: tersembunyi", () => {
  const log = agentLogFacts(extLog(NOW - 20 * 60_000)); // log pertanyaan 20 menit lalu
  assert.equal(canShowQuestions({ status: "completed", job_type: "extension_apply", ...log }, NOW), true); // tugas selesai: formulir boleh tampil
  assert.equal(canShowQuestions(null, NOW), true); // tanpa baris sama sekali: boleh tampil

  // Tugas ulang baru dibuat sesudah log berisi pertanyaan itu: ekstensi sedang menjawabnya, formulir disembunyikan.
  const rerunning = { status: "pending", job_type: "extension_apply", queue_created_at: iso(NOW - 60_000), ...log }; // tugas ulang pending yang dibuat sesudah log
  assert.equal(isAgentApplyActive(rerunning), true); // tugas masih aktif
  assert.equal(logIsNewerThanActiveJob(rerunning), false); // log tidak lebih baru dari tugas
  assert.equal(canShowQuestions(rerunning, NOW), false); // formulir disembunyikan (ekstensi sedang menjawab)
  // Awal tugas tidak terbaca: log lama tidak dianggap lebih baru (pembaruan optimistis approvals.tsx menyetel null).
  assert.equal(canShowQuestions({ status: "pending", job_type: "extension_apply", queue_created_at: null, ...log }, NOW), false); // awal tugas tidak terbaca: log lama tidak dianggap lebih baru
});

// Yang dijamin: log pembawa pertanyaan lebih baru dari awal tugas aktif menampilkan formulir walau tugas masih processing.
test("log pembawa pertanyaan lebih baru daripada awal tugas aktif: formulir tampil walau tugas masih processing", () => {
  const row: AgentApplyRow = { // baris processing dengan denyut segar
    status: "processing", // status processing
    job_type: "extension_apply", // tugas ekstensi
    queue_created_at: iso(NOW - 10 * 60_000), // tugas dimulai 10 menit lalu
    heartbeat_at: iso(NOW - 10_000), // denyut 10 detik lalu (masih hidup)
    ...agentLogFacts(extLog(NOW - 2 * 60_000)), // log pertanyaan 2 menit lalu (lebih baru dari awal tugas)
  };
  assert.equal(logIsNewerThanActiveJob(row), true); // log lebih baru dari tugas
  assert.equal(canShowQuestions(row, NOW), true); // formulir tampil
  assert.equal(questionsToAnswer(row).length, 1); // satu pertanyaan harus dijawab
});

// Yang dijamin: tugas ekstensi basi (tanpa denyut lebih dari 5 menit) menampilkan formulir walau log lebih lama dari tugas.
test("tugas ekstensi basi (tanpa denyut lebih dari 5 menit): formulir tampil walau log pertanyaan lebih lama daripada tugas", () => {
  const rows = buildAgentApplyRows( // gabungkan antrean dan log
    [queueRow("processing", NOW - 30 * 60_000, { heartbeat_at: iso(NOW - 12 * 60_000), updated_at: iso(NOW - 12 * 60_000) })], // tugas processing dengan denyut 12 menit lalu
    [],
    [extLog(NOW - 60 * 60_000)], // log pertanyaan 1 jam lalu
  );
  const row = rows[APPROVAL]; // baris untuk persetujuan ini
  assert.equal(row.status, "processing", "tugas lebih baru daripada log: baris tetap aktif"); // tugas lebih baru daripada log: baris tetap aktif
  assert.equal(row.heartbeat_at, iso(NOW - 12 * 60_000)); // denyut terbawa ke baris
  assert.equal(row.queue_created_at, iso(NOW - 30 * 60_000)); // awal tugas terbawa ke baris
  assert.equal(canShowQuestions(row, NOW), true); // tetapi karena basi, formulir tampil

  // Denyut segar pada tugas yang sama: formulir tetap tersembunyi.
  const alive = buildAgentApplyRows([queueRow("processing", NOW - 30 * 60_000, { heartbeat_at: iso(NOW - 20_000) })], [], [extLog(NOW - 60 * 60_000)])[APPROVAL]; // denyut 20 detik lalu
  assert.equal(canShowQuestions(alive, NOW), false); // formulir tersembunyi
});

// Yang dijamin: kartu tugas basi dengan pertanyaan masuk Perlu tindakanmu dan dihitung sebagai pertanyaan menunggu di banner.
test("kartu tugas basi dengan pertanyaan: Perlu tindakanmu dan dihitung sebagai pertanyaan menunggu di banner", () => {
  const row = buildAgentApplyRows([queueRow("processing", NOW - 30 * 60_000, { heartbeat_at: iso(NOW - 12 * 60_000) })], [], [extLog(NOW - 60 * 60_000)])[APPROVAL]; // baris dari tugas basi dengan pertanyaan
  const approval = { status: "approved", expires_at: iso(NOW + 3_600_000) }; // persetujuan yang sudah disetujui dan belum kedaluwarsa
  assert.equal(placeApproval(approval, { agentKnown: true, agent: row, now: NOW }).stage, "needs_action"); // kartu ditempatkan di tahap needs_action
  assert.equal(urgentFieldForStage("needs_action", row, NOW), "pendingQuestionsCount"); // banner mendesak menghitungnya sebagai pertanyaan menunggu

  const alive = buildAgentApplyRows([queueRow("processing", NOW - 30 * 60_000, { heartbeat_at: iso(NOW - 20_000) })], [], [extLog(NOW - 60 * 60_000)])[APPROVAL]; // tugas hidup (denyut 20 detik lalu)
  assert.equal(urgentFieldForStage("needs_action", alive, NOW), "otherActionCount"); // dihitung sebagai tindakan lain, bukan pertanyaan
});

// Yang dijamin: kolom denyut atau updated_at kosong atau rusak tidak masuk baris; query antrean jatuh balik bila kolom belum ada.
test("heartbeat_at dan updated_at kosong atau rusak tidak masuk baris; kueri antrean membaca ulang tanpa kolom yang belum ada", () => {
  const row = buildAgentApplyRows([queueRow("processing", NOW - 60_000, { heartbeat_at: null, updated_at: 12 })], [], [])[APPROVAL]; // denyut null dan updated_at berupa angka (rusak)
  assert.equal("heartbeat_at" in row, false); // kolom denyut tidak dibuat
  assert.equal("queue_updated_at" in row, false); // kolom updated_at tidak dibuat

  assert.equal(isMissingQueueTimingColumn({ code: "42703", message: "column automation_queue.heartbeat_at does not exist" }), true); // kode Postgres 42703: kolom tidak ada
  assert.equal(isMissingQueueTimingColumn({ code: "PGRST204", message: "x" }), true); // kode PostgREST PGRST204: kolom tidak ada di cache skema
  assert.equal(isMissingQueueTimingColumn({ message: "Could not find the 'heartbeat_at' column of 'automation_queue' in the schema cache" }), true); // pesan teks "Could not find the column": juga dikenali
  assert.equal(isMissingQueueTimingColumn({ code: "PGRST301", message: "JWT expired" }), false); // error lain (JWT kedaluwarsa) bukan kolom hilang
  assert.equal(isMissingQueueTimingColumn(null), false); // null bukan kolom hilang

  const service = read("../src/services/emailApplyService.ts"); // baca source service
  assert.match(service, /const QUEUE_TIMING_COLUMNS = "heartbeat_at";/); // konstanta nama kolom pewaktu
  assert.match(service, /isMissingQueueTimingColumn\(queueFirst\.error\) \? await queueQuery\(QUEUE_COLUMNS\)/); // query pertama gagal karena kolom hilang: ulangi tanpa kolom itu
});

// Yang dijamin: setelah jawaban dikirim, awal tugas disetel null supaya formulir tidak muncul lagi (pembaruan optimistis).
test("pembaruan optimistis sesudah jawaban dikirim menyetel awal tugas ke null, supaya formulir tidak muncul lagi", () => {
  const page = read("../src/routes/approvals.tsx"); // baca source halaman Persetujuan
  assert.match(page, /status: 'pending', error_message: null, queue_created_at: null, heartbeat_at: null, queue_updated_at: null/); // pembaruan optimistis menyetel tugas pending dan kolom pewaktu null
});

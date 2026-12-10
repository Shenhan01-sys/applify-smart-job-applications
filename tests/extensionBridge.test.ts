// Tes unit + pembaca-source untuk jembatan Ekstensi Browser di sisi frontend: src/lib/agentApplyRows.ts (memilih log terbaru dari worker atau ekstensi), agentEvidence.ts (fakta log), agentApplyStatus.ts, dan formQuestions.ts (pertanyaan rahasia, berkas, dan opsional).
// Bentuk log ekstensi mengikuti laporan jalan ekstensi di backend. Fungsi murni diuji dengan data log buatan di tes ini, sedangkan komponen dijaga lewat teks source dan regex.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test query scope yang memilih catatan terbaru dari dua sumber, dan feature test untuk view status.
import { readFileSync } from "node:fs"; // baca berkas dari disk
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import { buildAgentApplyRows, latestQueueJobIds } from "../src/lib/agentApplyRows.ts";
import { agentLogFacts, cleanDocumentsAttached, describeDocumentsAttached } from "../src/lib/agentEvidence.ts";
import { describeAgentApply } from "../src/lib/agentApplyStatus.ts";
import {
  ERROR_EMPTY,
  EXTENSION_ANSWERS_SAVED_TEXT,
  SELF_FILL_LABEL,
  answersToRows,
  fileUploadInstruction,
  initialAnswers,
  isRequiredQuestion,
  parseQuestions,
  questionsToAnswer,
  questionsToSelfFill,
  questionsToUpload,
  validateAnswers,
  type PendingQuestion,
} from "../src/lib/formQuestions.ts";

/**
 * Jembatan Ekstensi Browser di sisi frontend (fase 1): status agen dari log ekstensi, kartu pertanyaan tanpa
 * rerun worker, kolom rahasia (`secret_skip`), dan ringkasan berkas terpasang. Bentuk log ekstensi mengikuti
 * `reportExtensionRun` di backend/services/extension-runner.ts.
 */

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

const T = (min: number) => new Date(Date.UTC(2026, 10, 24, 3, min, 0)).toISOString(); // pembantu: waktu tetap dengan menit yang bisa diatur

const queue = (id: string, approvalId: string, status: string, min = 0, over: Record<string, unknown> = {}) => ({ // pembantu: baris antrean tugas contoh
  id,
  status,
  error_message: null,
  created_at: T(min),
  payload: { approval_request_id: approvalId },
  ...over,
});

const workerLog = (queueId: string, approvalId: string, status: string, min: number, details: Record<string, unknown> = {}) => ({ // pembantu: log percobaan worker contoh
  status,
  created_at: T(min),
  details: { queue_job_id: queueId, approval_request_id: approvalId, fields_filled: 3, ...details },
});

const extLog = (approvalId: string, status: string, min: number, details: Record<string, unknown> = {}) => ({
  status,
  created_at: T(min),
  details: { channel: "extension", run_id: `run-${min}`, approval_request_id: approvalId, fields_filled: 5, ...details },
});

const Q_TEXT = { key: "why us", label: "Why do you want to work here?", kind: "textarea", required: true }; // pertanyaan wajib isian panjang
const Q_OPT = { key: "linkedin profile", label: "LinkedIn profile", kind: "text", required: false }; // pertanyaan opsional
const Q_SECRET = { key: "account password", label: "Account password", kind: "secret_skip", required: true }; // kolom rahasia yang diisi pengguna sendiri
const Q_FILE = { key: "unggah cv secara manual", label: "Unggah CV secara manual", kind: "file", required: true };

// ---- pemilihan log terbaru: worker atau ekstensi ----

// Hanya ada log worker: perilaku lama dipertahankan (status tugas, id tugas, fakta log).
test("hanya log worker: perilaku lama (status tugas, id tugas, fakta log)", () => {
  const rows = buildAgentApplyRows([queue("q1", "a1", "completed")], [workerLog("q1", "a1", "ready", 5, { reason: null })], []); // satu tugas dan satu log worker
  assert.deepEqual(Object.keys(rows), ["a1"]); // satu baris untuk persetujuan a1
  assert.equal(rows.a1.status, "completed"); // status dari tugas
  assert.equal(rows.a1.queue_job_id, "q1");
  assert.equal(rows.a1.log_status, "ready"); // status log
  assert.equal(rows.a1.fields_filled, 3);
  assert.equal(rows.a1.channel, undefined); // tanpa penanda kanal
});

// Tugas tanpa log tetap punya baris dengan fields_filled null.
test("tugas tanpa log tetap punya baris dengan fields_filled null", () => {
  const rows = buildAgentApplyRows([queue("q1", "a1", "pending")], [], []); // tugas pending tanpa log
  assert.deepEqual(rows.a1, { status: "pending", error_message: null, fields_filled: null, queue_job_id: "q1", queue_created_at: T(0) });
});

// Log ekstensi lebih baru daripada log worker: fakta diambil dari ekstensi, tanpa id tugas, dan status completed.
test("log ekstensi lebih baru daripada log worker: fakta dari ekstensi, tanpa id tugas, status completed", () => {
  const rows = buildAgentApplyRows(
    [queue("q1", "a1", "failed", 0, { error_message: "timeout" })],
    [workerLog("q1", "a1", "incomplete", 5)],
    [extLog("a1", "ready", 9, { questions: [Q_TEXT], documents_attached: { resume: true, cover_letter: true } })],
  );
  const row = rows.a1; // baris hasil gabungan
  assert.equal(row.channel, "extension"); // kanal ekstensi
  assert.equal(row.log_status, "ready");
  assert.equal(row.fields_filled, 5); // jumlah kolom dari ekstensi
  assert.equal(row.status, "completed");
  assert.equal(row.error_message, null);
  assert.equal(row.queue_job_id, undefined); // tanpa id tugas worker
  assert.equal(row.logged_at, T(9)); // waktu log ekstensi
  assert.deepEqual(row.documents_attached, { resume: true, cover_letter: true });
  assert.equal(questionsToAnswer(row).length, 1); // pertanyaan dari log ekstensi
  // status tugas "failed" milik percobaan lama tidak lagi menimpa hasil ekstensi
  assert.notEqual(describeAgentApply(row).label, "Agen gagal");
});

// Log worker lebih baru daripada log ekstensi: log worker dipakai.
test("log worker lebih baru daripada log ekstensi: log worker dipakai", () => {
  const rows = buildAgentApplyRows(
    [queue("q1", "a1", "completed")],
    [workerLog("q1", "a1", "ready", 12, { questions: [{ key: "k", label: "Pertanyaan worker", kind: "text" }] })], // log worker pada menit 12
    [extLog("a1", "ready", 9, { questions: [Q_TEXT] })], // log ekstensi pada menit 9
  );
  assert.equal(rows.a1.channel, undefined); // tanpa penanda kanal
  assert.equal(rows.a1.queue_job_id, "q1");
  assert.equal(rows.a1.logged_at, T(12));
  assert.equal(rows.a1.questions?.[0].label, "Pertanyaan worker"); // pertanyaan dari worker
});

// Waktu sama: log worker menang karena membawa id tugas.
test("waktu sama: log worker menang (membawa id tugas)", () => {
  const rows = buildAgentApplyRows([queue("q1", "a1", "completed")], [workerLog("q1", "a1", "ready", 7)], [extLog("a1", "ready", 7)]); // log worker dan ekstensi pada menit 7
  assert.equal(rows.a1.channel, undefined);
  assert.equal(rows.a1.queue_job_id, "q1"); // id tugas ikut
});

// Urutan baris masukan tidak menentukan: yang terbaru menurut created_at menang.
test("urutan baris masukan tidak menentukan: yang terbaru menurut created_at menang", () => {
  const exts = [extLog("a1", "ready", 3), extLog("a1", "success", 20), extLog("a1", "incomplete", 10)];
  assert.equal(buildAgentApplyRows([], [], exts).a1.log_status, "success"); // yang menit 20 menang
  assert.equal(buildAgentApplyRows([], [], [...exts].reverse()).a1.log_status, "success"); // urutan dibalik: hasil sama
  const workers = [workerLog("q1", "a1", "incomplete", 4), workerLog("q1", "a1", "ready", 8), workerLog("q1", "a1", "awaiting_code", 2)]; // tiga log worker acak urutan
  assert.equal(buildAgentApplyRows([queue("q1", "a1", "completed")], workers, []).a1.log_status, "ready");
});

// Persetujuan yang hanya punya log ekstensi (tanpa tugas worker) tetap punya baris.
test("persetujuan hanya dengan log ekstensi (tanpa tugas worker) tetap punya baris", () => {
  const rows = buildAgentApplyRows([], [], [extLog("a9", "ready", 4)]); // hanya log ekstensi
  assert.deepEqual(Object.keys(rows), ["a9"]);
  assert.equal(rows.a9.status, "completed"); // status completed
  assert.equal(rows.a9.channel, "extension"); // kanal ekstensi
  assert.equal(rows.a9.approval_request_id, "a9");
  assert.equal(describeAgentApply(rows.a9).tone, "ready");
});

// Tugas worker yang masih berjalan dan dibuat sesudah log ekstensi tetap tampil sebagai berjalan.
test("tugas worker yang masih berjalan dan dibuat sesudah log ekstensi tetap tampil sebagai berjalan", () => {
  const rows = buildAgentApplyRows([queue("q2", "a1", "pending", 15)], [], [extLog("a1", "ready", 9)]); // tugas pending menit 15, log ekstensi menit 9
  assert.equal(rows.a1.status, "pending"); // status pending
  assert.equal(rows.a1.queue_job_id, "q2"); // id tugas baru
  assert.equal(rows.a1.channel, "extension");
});

// Tugas worker yang masih berjalan tetapi dibuat sebelum log ekstensi tidak menyembunyikan hasil ekstensi.
test("tugas worker yang masih berjalan tetapi dibuat sebelum log ekstensi tidak menyembunyikan hasil ekstensi", () => {
  const rows = buildAgentApplyRows([queue("q2", "a1", "pending", 2)], [], [extLog("a1", "ready", 9)]);
  assert.equal(rows.a1.status, "completed"); // status completed
  assert.equal(rows.a1.queue_job_id, undefined);
});

// Hanya log worker milik tugas terbaru yang dibaca, dan log tugas lama diabaikan.
test("hanya log worker milik tugas terbaru yang dibaca; log tugas lama diabaikan", () => {
  const rows = buildAgentApplyRows(
    [queue("q-old", "a1", "completed", 1), queue("q-new", "a1", "completed", 10)], // dua tugas, lama dan baru
    [workerLog("q-old", "a1", "success", 30), workerLog("q-new", "a1", "ready", 11)], // log tugas lama dan baru
    [],
  );
  assert.equal(rows.a1.queue_job_id, "q-new");
  assert.equal(rows.a1.log_status, "ready"); // log tugas baru dipakai
  assert.deepEqual(latestQueueJobIds([queue("q-old", "a1", "completed", 1), queue("q-new", "a1", "completed", 10), queue("q-b", "b", "pending", 3)]).sort(), ["q-b", "q-new"]);
});

// Log tanpa channel ekstensi atau tanpa approval_request_id tidak masuk jalur ekstensi.
test("log tanpa channel ekstensi atau tanpa approval_request_id tidak masuk jalur ekstensi", () => {
  const noChannel = { status: "ready", created_at: T(9), details: { approval_request_id: "a1", fields_filled: 1 } }; // tanpa kanal
  const noApproval = { status: "ready", created_at: T(9), details: { channel: "extension" } }; // tanpa id persetujuan
  assert.deepEqual(buildAgentApplyRows([], [], [noChannel, noApproval]), {});
});

// Masukan rusak tidak melempar galat.
test("masukan rusak tidak melempar galat", () => {
  for (const bad of [null, undefined, "x", 3, {}, [null, 1, "x", { details: 1 }, { details: { channel: "extension" } }]]) { // berbagai bentuk rusak
    assert.deepEqual(buildAgentApplyRows(bad, bad, bad), {}); // hasil kosong
  }
  assert.deepEqual(latestQueueJobIds(null), []); // null: daftar kosong
});

// ---- fakta log ekstensi ----

// agentLogFacts: log ekstensi bertanda kanal dan membawa documents_attached tanpa nama berkas.
test("agentLogFacts: log ekstensi bertanda channel dan membawa documents_attached tanpa nama berkas", () => {
  const facts = agentLogFacts(
    extLog("a1", "ready", 9, { documents_attached: { resume: "/Users/hans/Documents/cv-hans.pdf", cover_letter: true, transcript: false, portfolio: "", lain: true } }),
  );
  assert.equal(facts.channel, "extension"); // kanal ekstensi
  assert.deepEqual(facts.documents_attached, { resume: true, cover_letter: true, transcript: false, portfolio: false }); // hanya penanda ada atau tidak per jenis dokumen
  assert.equal(JSON.stringify(facts).includes("cv-hans"), false); // nama berkas tidak ikut
  assert.equal(JSON.stringify(facts).includes("/Users"), false);
});

// agentLogFacts: log worker tidak punya kanal dan documents_attached-nya tidak dibaca.
test("agentLogFacts: log worker tidak punya channel dan documents_attached-nya tidak dibaca", () => {
  const facts = agentLogFacts({ status: "ready", created_at: T(1), details: { queue_job_id: "q", documents_attached: { transcript: true, portfolio: false } } }); // log worker dengan documents_attached
  assert.equal("channel" in facts, false); // tanpa kanal
  assert.equal("documents_attached" in facts, false); // tanpa documents_attached
});

// Log ekstensi tanpa documents_attached atau dengan bentuk tak dikenal tidak membuat kunci itu.
test("agentLogFacts: log ekstensi tanpa documents_attached atau dengan bentuk tak dikenal tidak membuat kunci itu", () => {
  assert.equal("documents_attached" in agentLogFacts(extLog("a1", "ready", 1)), false);
  for (const bad of [null, "ya", 5, [], {}, { passport: true }]) { // bentuk tak dikenal
    assert.equal("documents_attached" in agentLogFacts(extLog("a1", "ready", 1, { documents_attached: bad })), false); // tetap tanpa kunci
  }
  assert.equal(cleanDocumentsAttached({ resume: true })?.resume, true); // bentuk benar dibersihkan
});

// Ringkasan berkas terpasang: hanya jenis, urutan tetap, tanpa path.
test("ringkasan berkas terpasang: jenis saja, urutan tetap, tanpa path", () => {
  assert.equal(describeDocumentsAttached({ resume: true, cover_letter: true }), "Ekstensi Browser memasang berkas: CV, surat lamaran.");
  assert.equal( // urutan dibuat tetap walau masukan acak
    describeDocumentsAttached({ portfolio: true, transcript: true, cover_letter: false, resume: true }),
    "Ekstensi Browser memasang berkas: CV, transkrip, portofolio.",
  );
  assert.equal(describeDocumentsAttached({ resume: false, cover_letter: false }), "Ekstensi Browser tidak memasang berkas apa pun."); // tidak ada berkas terpasang
  assert.equal(describeDocumentsAttached(null), null); // null: tanpa ringkasan
  assert.equal(describeDocumentsAttached(undefined), null);
  const text = describeDocumentsAttached(cleanDocumentsAttached({ resume: "C:\\Users\\hans\\cv.pdf", transcript: "transkrip.pdf" })) ?? ""; // path dibersihkan sebelum diringkas
  assert.equal(/[\\/]|\.pdf/.test(text), false); // tidak ada garis miring atau ekstensi berkas
  assert.match(text, /CV, transkrip/); // regex: hanya jenis dokumen
});

// ---- pertanyaan: secret_skip dan required ----

// parseQuestions membaca secret_skip dan required, dan required hanya berlaku bila boolean.
test("parseQuestions: secret_skip dan required dibaca; required hanya bila boolean", () => {
  const parsed = parseQuestions([
    Q_TEXT,
    Q_OPT,
    Q_SECRET,
    { key: "a", label: "Tanpa penanda", kind: "text" },
    { key: "b", label: "Penanda salah", kind: "text", required: "ya" },
    { key: "c", label: "Pilihan rahasia", kind: "secret_skip", options: ["x"] },
  ]);
  assert.deepEqual(parsed, [ // hasil: penanda salah dibuang
    { key: "why us", label: "Why do you want to work here?", kind: "textarea", required: true },
    { key: "linkedin profile", label: "LinkedIn profile", kind: "text", required: false },
    { key: "account password", label: "Account password", kind: "secret_skip", required: true },
    { key: "a", label: "Tanpa penanda", kind: "text" },
    { key: "b", label: "Penanda salah", kind: "text" },
    { key: "c", label: "Pilihan rahasia", kind: "secret_skip" },
  ]);
});

// questionsToAnswer tidak memuat kolom rahasia. questionsToSelfFill membaca details.questions maupun details.secret_skipped.
test("questionsToAnswer tidak memuat kolom rahasia; questionsToSelfFill membaca details.questions maupun details.secret_skipped", () => {
  const facts = agentLogFacts(extLog("a1", "ready", 9, { questions: [Q_TEXT, Q_SECRET] })); // log dengan satu pertanyaan biasa dan satu kolom rahasia
  assert.deepEqual(questionsToAnswer(facts).map((q) => q.key), ["why us"]); // hanya pertanyaan biasa
  assert.deepEqual(questionsToSelfFill(facts).map((q) => q.key), ["account password"]);
  const splitFacts = agentLogFacts( // log dengan kolom rahasia di daftar terpisah
    extLog("a1", "incomplete", 9, {
      reason: "partly_filled",
      remaining_required: ["Account password"],
      questions: [Q_TEXT],
      secret_skipped: [{ key: "account password", label: "Account password", required: true }],
    }),
  );
  assert.deepEqual(questionsToAnswer(splitFacts).map((q) => q.key), ["why us"]); // pertanyaan biasa
  assert.deepEqual(questionsToSelfFill(splitFacts).map((q) => q.key), ["account password"]); // kolom rahasia
  // sudah terkirim atau kirim belum terkonfirmasi: tidak ada yang perlu dijawab atau diisi lagi
  for (const status of ["success", "submit_unverified"]) {
    const sent = { ...facts, log_status: status }; // salinan fakta dengan status itu
    assert.deepEqual(questionsToAnswer(sent), []); // tidak ada pertanyaan
    assert.deepEqual(questionsToSelfFill(sent), []); // tidak ada kolom rahasia
  }
  assert.deepEqual(questionsToSelfFill(undefined), []);
  assert.deepEqual(questionsToSelfFill({ questions: "bukan daftar" as any }), []); // bukan daftar: kosong
});

// Kolom rahasia tidak pernah diisi dari jawaban tersimpan, tidak divalidasi, dan tidak masuk baris simpan.
test("kolom rahasia tidak pernah diisi dari jawaban tersimpan, tidak divalidasi, dan tidak masuk baris simpan", () => {
  const qs = parseQuestions([Q_TEXT, Q_SECRET]) as PendingQuestion[]; // satu pertanyaan biasa dan satu kolom rahasia
  const saved = { "why us": "Karena produknya bagus.", "account password": "rahasia-123" }; // jawaban tersimpan berisi nilai rahasia
  assert.deepEqual(initialAnswers(qs, saved), { "why us": "Karena produknya bagus.", "account password": "" });
  assert.deepEqual(validateAnswers(qs, { "why us": "Karena produknya bagus." }), { ok: true, errors: {} }); // validasi tidak menuntut kolom rahasia
  const rows = answersToRows(qs, { "why us": "Karena produknya bagus.", "account password": "rahasia-123" }); // baris simpan
  assert.deepEqual(rows.map((r) => r.question_key), ["why us"]); // hanya pertanyaan biasa
  assert.equal(JSON.stringify(rows).includes("rahasia-123"), false);
});

// Pertanyaan opsional boleh kosong tetapi bila diisi tetap divalidasi, dan tanpa penanda dianggap wajib.
test("pertanyaan opsional boleh kosong tetapi bila diisi tetap divalidasi; tanpa penanda dianggap wajib", () => {
  const qs = parseQuestions([Q_TEXT, Q_OPT, { key: "plain", label: "Tanpa penanda", kind: "text" }]) as PendingQuestion[]; // tiga pertanyaan: wajib, opsional, tanpa penanda
  assert.deepEqual(qs.map(isRequiredQuestion), [true, false, true]); // wajib, opsional, wajib
  const empty = validateAnswers(qs, { "why us": "Jawaban." }); // hanya yang wajib dan kosong yang galat
  assert.deepEqual(empty.errors, { plain: ERROR_EMPTY });
  assert.deepEqual(validateAnswers(qs, { "why us": "Jawaban.", plain: "ok" }), { ok: true, errors: {} }); // semua terisi: lolos
  const optSelect = parseQuestions([{ key: "opt", label: "Pilihan opsional", kind: "select", options: ["A", "B"], required: false }]) as PendingQuestion[]; // pilihan opsional
  assert.equal(validateAnswers(optSelect, { opt: "" }).ok, true); // kosong boleh
  assert.equal(validateAnswers(optSelect, { opt: "C" }).ok, false);
  assert.deepEqual(answersToRows(optSelect, { opt: "" }), []); // kosong tidak jadi baris simpan
});

// ---- pertanyaan berkas (kind file): petunjuk unggah manual, bukan isian ----

// parseQuestions: jenis file dipertahankan, bukan menjadi teks, dan tidak membawa pilihan.
test("parseQuestions: kind file dipertahankan (bukan menjadi teks) dan tidak membawa pilihan", () => {
  assert.deepEqual(parseQuestions([Q_FILE, { ...Q_FILE, key: "x", label: "Unggah surat lamaran secara manual", options: ["a.pdf"], required: false }]), [ // pilihan pada pertanyaan berkas dibuang
    Q_FILE,
    { key: "x", label: "Unggah surat lamaran secara manual", kind: "file", required: false },
  ]);
});

// questionsToAnswer tidak memuat berkas, sedangkan questionsToUpload hanya berkas, dengan gerbang status yang sama.
test("questionsToAnswer tidak memuat berkas; questionsToUpload hanya berkas, dengan gerbang yang sama", () => {
  const facts = agentLogFacts(extLog("a1", "ready", 9, { questions: [Q_TEXT, Q_SECRET, Q_FILE] })); // tiga jenis pertanyaan dalam satu log
  assert.deepEqual(questionsToAnswer(facts).map((q) => q.key), ["why us"]);
  assert.deepEqual(questionsToSelfFill(facts).map((q) => q.key), ["account password"]); // kolom rahasia
  assert.deepEqual(questionsToUpload(facts).map((q) => q.key), ["unggah cv secara manual"]); // pertanyaan berkas
  for (const status of ["success", "submit_unverified"]) { // sudah terkirim atau belum terkonfirmasi
    assert.deepEqual(questionsToUpload({ ...facts, log_status: status }), []);
  }
  assert.deepEqual(questionsToUpload(undefined), []); // undefined: kosong
  assert.deepEqual(questionsToUpload({ questions: "bukan daftar" as any }), []); // bukan daftar: kosong
});

// Berkas tidak pernah diisi dari jawaban tersimpan, tidak divalidasi walau wajib, dan tidak masuk baris simpan.
test("berkas tidak pernah diisi dari jawaban tersimpan, tidak divalidasi (walau wajib), dan tidak masuk baris simpan", () => {
  const qs = parseQuestions([Q_TEXT, Q_FILE]) as PendingQuestion[]; // satu pertanyaan biasa dan satu berkas
  const saved = { "why us": "Karena produknya bagus.", "unggah cv secara manual": "cv-saya.pdf" };
  assert.deepEqual(initialAnswers(qs, saved), { "why us": "Karena produknya bagus.", "unggah cv secara manual": "" }); // isian awal: berkas tetap kosong
  assert.deepEqual(validateAnswers(qs, { "why us": "Karena produknya bagus." }), { ok: true, errors: {} }); // validasi tidak menuntut berkas
  const rows = answersToRows(qs, saved); // baris simpan
  assert.deepEqual(rows.map((r) => r.question_key), ["why us"]);
  assert.equal(JSON.stringify(rows).includes("cv-saya.pdf"), false); // nama berkas tidak masuk baris
});

// fileUploadInstruction: awalan Unggah dan akhiran secara manual dibuang, label lain dipakai apa adanya, dan kosong memakai kata berkas.
test("fileUploadInstruction: awalan Unggah dan akhiran secara manual dibuang; label lain dipakai apa adanya; kosong menjadi berkas", () => {
  assert.equal(fileUploadInstruction("Unggah CV secara manual"), "Unggah CV sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana."); // label baku
  assert.equal(
    fileUploadInstruction("  Unggah   surat lamaran  secara manual "), // spasi berlebih dirapikan
    "Unggah surat lamaran sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana.",
  );
  assert.equal(fileUploadInstruction("Resume"), "Unggah Resume sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana.");
  assert.equal(fileUploadInstruction(""), "Unggah berkas sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana."); // label kosong: kata berkas
});

// ---- kabel (tanpa DOM, dijaga lewat sumbernya) ----

// Teks jawaban tersimpan untuk ekstensi dan label isi sendiri harus persis seperti yang dijanjikan di layar.
test("teks: jawaban tersimpan untuk ekstensi dan label isi sendiri persis seperti yang dijanjikan", () => {
  assert.equal(
    EXTENSION_ANSWERS_SAVED_TEXT,
    "Jawaban tersimpan. Kembali ke tab lowongan lalu klik Simpan jawaban dan isi ulang di panel Applify.",
  );
  assert.equal(SELF_FILL_LABEL, "Isi sendiri di halaman lowongan"); // label tombol isi sendiri
});

// Pembaca-source AgentQuestions: log worker maupun ekstensi menyimpan jawaban lalu memanggil rerunApproval dan onStarted.
test("AgentQuestions: baik log worker maupun ekstensi menyimpan jawaban lalu memanggil rerunApproval dan onStarted", () => {
  const src = read("../src/components/AgentQuestions.tsx"); // teks komponen kartu pertanyaan
  assert.match(src, /const extension = row\?\.channel === "extension";/);
  assert.match(src, /EXTENSION_RERUN_FALLBACK_TEXT/); // regex: teks cadangan bila jalan ulang ekstensi gagal
  const submit = src.slice(src.indexOf("async function submit")); // potong fungsi submit
  const validate = submit.indexOf("validateAnswers("); // posisi validasi
  const save = submit.indexOf("saveAnswers(");
  const rerun = submit.indexOf("rerunApproval("); // posisi jalankan ulang
  const started = submit.indexOf("onStarted()"); // posisi pemberitahuan mulai
  assert.ok(validate > 0 && validate < save && save < rerun && rerun < started, "validasi, simpan, rerunApproval, lalu onStarted"); // urutan: validasi, simpan, jalankan ulang, mulai
  // kolom rahasia: tanpa isian, hanya keterangan
  assert.match(src, /questionsToSelfFill\(row\)/);
  assert.match(src, /data-testid="agent-self-fill"/); // regex: penanda elemen isi sendiri
  assert.doesNotMatch(src, /type="password"/); // regex: tidak ada isian password
  assert.doesNotMatch(src, /—/); // regex: tanpa em dash
  // berkas (`file`): petunjuk tanpa isian, dipasang di kartu hanya-isi-sendiri maupun di formulir
  assert.match(src, /questionsToUpload\(row\)/);
  assert.match(src, /data-testid="agent-file-upload"/); // regex: penanda elemen unggah berkas
  assert.match(src, /fileUploadInstruction\(q\.label\)/); // regex: petunjuk unggah dari label
  assert.equal(src.match(/<UploadList questions=\{(?:uploads)\} \/>/g)?.length, 2); // regex: daftar upload dipasang di dua tempat
  const uploadList = src.slice(src.indexOf("function UploadList"), src.indexOf("function StartedNote"));
  assert.doesNotMatch(uploadList, /<input|<textarea|<select/); // regex: tanpa isian di daftar upload
});

// describeAgentApply: log ekstensi incomplete dengan partly_filled dan remaining_required tampil sebagai Terisi sebagian, belum terkirim.
test("describeAgentApply: log ekstensi incomplete + partly_filled dengan remaining_required tampil sebagai Terisi sebagian, bukan berhenti sebelum kirim", () => {
  const view = describeAgentApply({ // tampilan dari log ekstensi belum lengkap
    status: "completed",
    job_type: "extension_apply",
    ...agentLogFacts(
      extLog("a1", "incomplete", 10, {
        reason: "partly_filled",
        remaining_required: ["Passport Country", "Are you over the age of 18?"],
      }),
    ),
  });
  assert.equal(view.tone, "manual"); // nada perlu tindakan
  assert.equal(view.label, "Terisi sebagian, belum terkirim");
  assert.match(view.hint, /Passport Country/); // petunjuk menyebut kolom pertama
  assert.match(view.hint, /Are you over the age of 18/); // petunjuk menyebut kolom kedua
});

// Kartu status agen menampilkan ringkasan berkas hanya untuk log ekstensi.
test("kartu status agen menampilkan ringkasan berkas hanya untuk log ekstensi", () => {
  const card = read("../src/components/AgentApplyStatus.tsx"); // teks komponen kartu status
  assert.match(card, /row\?\.channel === "extension" \? describeDocumentsAttached\(row\.documents_attached\) : null/);
  assert.match(card, /data-testid="agent-documents"/); // regex: penanda elemen dokumen
});

// Layanan: log ekstensi dibaca dengan sesi pengguna, dibatasi action apply, kanal ekstensi, dan id persetujuan, dan tidak pernah ditulis.
test("layanan: log ekstensi dibaca dengan sesi pengguna, dibatasi action apply, kanal ekstensi, dan id persetujuan; hanya membaca", () => {
  const svc = read("../src/services/emailApplyService.ts"); // teks service email
  assert.match(
    svc,
    /\.from\("application_logs"\)\s*\.select\("status, details, created_at"\)\s*\.eq\("action", "apply"\)\s*\.eq\("details->>channel", "extension"\)\s*\.in\("details->>approval_request_id", ids\)/,
  );
  assert.match(svc, /buildAgentApplyRows\(queueRows, workerLogs, extensionLogs\)/); // regex: gabungan tiga sumber ke baris agen
  assert.doesNotMatch(svc, /service_role|SERVICE_ROLE/i);
  assert.doesNotMatch(svc, /from\("application_logs"\)\s*\.(insert|update|upsert|delete)/); // regex: tidak ada tulis ke application_logs
  const lib = read("../src/lib/agentApplyRows.ts"); // teks library baris agen
  assert.deepEqual([...lib.matchAll(/^\s*import\s.*$/gm)].map((m) => m[0]), [ // hanya tiga impor yang diizinkan
    'import { agentLogFacts } from "./agentEvidence.ts";',
    'import { handoffLabels, type AgentApplyRow, type AgentHandoffContext } from "./agentApplyStatus.ts";',
    'import { isExtensionHandoffRow } from "./extensionConsent.ts";',
  ]);
});

// Tugas ekstensi berstatus awaiting_login tetap aktif walau log ditulis sesudah antrean dibuat.
test("buildAgentApplyRows: tugas extension_apply berstatus awaiting_login tetap aktif walau log ditulis sesudah antrean dibuat", () => {
  const future = new Date(Date.now() + 10 * 60_000).toISOString();
  const qExt = { id: "q-ext-1", job_type: "extension_apply", status: "processing", error_message: null, created_at: T(5), payload: { approval_request_id: "a-login" } }; // tugas ekstensi sedang diproses
  const logLogin = extLog("a-login", "awaiting_login", 8, { // log menunggu login
    queue_job_id: "q-ext-1",
    awaiting_until: future,
    login_url: "https://www.kalibrr.com/login",
  });
  const rows = buildAgentApplyRows([qExt], [], [logLogin]); // baris agen
  assert.equal(rows["a-login"].status, "processing");
  assert.equal(rows["a-login"].job_type, "extension_apply"); // jenis tugas ekstensi
  assert.equal(rows["a-login"].log_status, "awaiting_login"); // status log menunggu login
  assert.equal(rows["a-login"].login_url, "https://www.kalibrr.com/login"); // alamat login ikut
  assert.equal(rows["a-login"].awaiting_until, future);
});

// Tes unit + pembaca-source untuk jembatan Ekstensi Browser di sisi frontend: src/lib/agentApplyRows.ts (memilih log terbaru dari worker atau ekstensi), agentEvidence.ts (fakta log & ringkasan dokumen tanpa path lokal), agentApplyStatus.ts, dan formQuestions.ts (pertanyaan rahasia, berkas unggahan, dan opsional).
// Jenis tes: unit test fungsi murni memakai fixture baris antrean dan log sintetis di memori, ditambah tes pembaca teks source pada komponen React dan layanan Supabase (`emailApplyService.ts`).
// Jalankan: `node --test tests/extensionBridge.test.ts`. Bentuk log ekstensi mengikuti laporan jalan ekstensi di backend (`reportExtensionRun`).
// Perbandingan Laravel (Applify tidak memakai PHP): setara unit test PHPUnit/Pest pada service penggabung status antrean/log (mirip query scope terbaru dari dua sumber) ditambah feature/arch test pada view Blade dan kebijakan akses read-only.
import { readFileSync } from "node:fs"; // baca file komponen React dan service dari disk untuk tes wiring
import { test } from "node:test"; // runner tes bawaan Node.js (mirip Pest/PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // modul asersi ketat tanpa koersi tipe (setara assertSame di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import { buildAgentApplyRows, latestQueueJobIds } from "../src/lib/agentApplyRows.ts"; // penggabung baris antrean, log worker, dan log ekstensi per persetujuan
import { agentLogFacts, cleanDocumentsAttached, describeDocumentsAttached } from "../src/lib/agentEvidence.ts"; // pengekstrak fakta log dan pembersih/peringkas jenis dokumen terpasang
import { describeAgentApply } from "../src/lib/agentApplyStatus.ts"; // penyusun label, nada visual, dan petunjuk kartu status agen
import {
  ERROR_EMPTY, // pesan galat baku saat jawaban pertanyaan wajib dikosongkan
  EXTENSION_ANSWERS_SAVED_TEXT, // teks notifikasi sesudah jawaban untuk ekstensi disimpan
  SELF_FILL_LABEL, // label khusus bagian kolom rahasia yang wajib diisi pengguna sendiri
  answersToRows, // pengubah peta jawaban pengguna menjadi baris siap simpan DB (menyaring kolom rahasia & berkas)
  fileUploadInstruction, // pembentuk kalimat petunjuk unggah berkas manual di tab ekstensi
  initialAnswers, // pengisi nilai awal form pertanyaan dari jawaban tersimpan (tanpa pernah mengisi rahasia/berkas)
  isRequiredQuestion, // pemeriksa apakah sebuah pertanyaan bersifat wajib
  parseQuestions, // parser defensif daftar pertanyaan mentah dari JSON log
  questionsToAnswer, // penyaring pertanyaan yang perlu dijawab di kartu Applify (mengecualikan rahasia & berkas)
  questionsToSelfFill, // penyaring kolom rahasia (seperti kata sandi) yang harus diisi sendiri di portal
  questionsToUpload, // penyaring kolom unggah berkas manual
  validateAnswers, // validator jawaban pertanyaan wajib dan pilihan select sebelum disimpan
  type PendingQuestion, // tipe data satu pertanyaan tertunda pada kartu persetujuan
} from "../src/lib/formQuestions.ts"; // modul pengelolaan pertanyaan formulir lamaran

/**
 * Jembatan Ekstensi Browser di sisi frontend (fase 1): status agen dari log ekstensi, kartu pertanyaan tanpa
 * rerun worker, kolom rahasia (`secret_skip`), dan ringkasan berkas terpasang. Bentuk log ekstensi mengikuti
 * `reportExtensionRun` di backend/services/extension-runner.ts.
 */

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper baca isi file source relatif terhadap direktori tes

// Kelompok pabrik fixture di memori (dipalsukan agar tes tidak membutuhkan tabel antrean/log Supabase maupun ekstensi Chrome aktif).
const T = (min: number) => new Date(Date.UTC(2026, 10, 24, 3, min, 0)).toISOString(); // pembuat cap waktu ISO tetap dengan offset menit agar perbandingan kronologis deterministik

const queue = (id: string, approvalId: string, status: string, min = 0, over: Record<string, unknown> = {}) => ({ // pabrik fixture baris tabel antrean tugas worker
  id, // ID unik baris antrean
  status, // status antrean (pending, processing, completed, failed)
  error_message: null, // pesan error bawaan null
  created_at: T(min), // waktu pembuatan tugas
  payload: { approval_request_id: approvalId }, // kaitan ke ID persetujuan
  ...over, // timpa kolom sesuai skenario
});

const workerLog = (queueId: string, approvalId: string, status: string, min: number, details: Record<string, unknown> = {}) => ({ // pabrik fixture baris log eksekusi worker server
  status, // status log (ready, incomplete, success, awaiting_code)
  created_at: T(min), // waktu pencatatan log
  details: { queue_job_id: queueId, approval_request_id: approvalId, fields_filled: 3, ...details }, // detail log bertautan dengan queue_job_id
});

const extLog = (approvalId: string, status: string, min: number, details: Record<string, unknown> = {}) => ({ // pabrik fixture baris log eksekusi Ekstensi Browser
  status, // status hasil pengisian ekstensi
  created_at: T(min), // waktu laporan ekstensi
  details: { channel: "extension", run_id: `run-${min}`, approval_request_id: approvalId, fields_filled: 5, ...details }, // detail khas ekstensi membawa channel "extension" dan run_id
});

const Q_TEXT = { key: "why us", label: "Why do you want to work here?", kind: "textarea", required: true }; // fixture pertanyaan esai wajib
const Q_OPT = { key: "linkedin profile", label: "LinkedIn profile", kind: "text", required: false }; // fixture pertanyaan teks opsional
const Q_SECRET = { key: "account password", label: "Account password", kind: "secret_skip", required: true }; // fixture kolom rahasia yang tidak boleh disimpan Applify
const Q_FILE = { key: "unggah cv secara manual", label: "Unggah CV secara manual", kind: "file", required: true }; // fixture kolom unggah berkas manual

// ---- pemilihan log terbaru: worker atau ekstensi ----

// Menjamin: ketika hanya ada tugas dan log worker (tanpa log ekstensi), perilaku lama `buildAgentApplyRows` tetap utuh membawa status tugas, `queue_job_id`, dan fakta log tanpa `channel`.
// Kenapa penting: menjaga kompatibilitas mundur seluruh alur agen server saat jembatan ekstensi ditambahkan.
// Input: 1 baris antrean `completed` dan 1 log worker `ready` pada menit ke-5, tanpa log ekstensi.
// Harapan: peta hasil memuat 1 kunci `a1` dengan `queue_job_id: "q1"`, `log_status: "ready"`, `fields_filled: 3`, dan `channel: undefined`.
test("hanya log worker: perilaku lama (status tugas, id tugas, fakta log)", () => {
  const rows = buildAgentApplyRows([queue("q1", "a1", "completed")], [workerLog("q1", "a1", "ready", 5, { reason: null })], []); // bangun baris agen dari data worker saja
  assert.deepEqual(Object.keys(rows), ["a1"]); // memastikan tepat satu baris dihasilkan untuk persetujuan a1
  assert.equal(rows.a1.status, "completed"); // memastikan status antrean diambil dari baris tugas
  assert.equal(rows.a1.queue_job_id, "q1"); // memastikan tautan ke ID tugas worker dipertahankan
  assert.equal(rows.a1.log_status, "ready"); // memastikan status log terbaru terbaca sebagai ready
  assert.equal(rows.a1.fields_filled, 3); // memastikan jumlah kolom terisi diambil dari log worker
  assert.equal(rows.a1.channel, undefined); // memastikan log worker tidak diberi penanda channel ekstensi
});

// Menjamin: tugas antrean yang belum memiliki log apa pun tetap menghasilkan baris agen dengan `fields_filled: null`.
// Kenapa penting: kartu persetujuan yang baru masuk antrean (`pending`) harus langsung tampil di UI sebelum worker menulis log pertama.
// Input: 1 baris antrean `pending` tanpa log worker maupun ekstensi.
// Harapan: objek baris memuat status `pending`, `fields_filled: null`, `queue_job_id: "q1"`, dan `queue_created_at`.
test("tugas tanpa log tetap punya baris dengan fields_filled null", () => {
  const rows = buildAgentApplyRows([queue("q1", "a1", "pending")], [], []); // bangun baris untuk tugas baru tanpa log
  assert.deepEqual(rows.a1, { status: "pending", error_message: null, fields_filled: null, queue_job_id: "q1", queue_created_at: T(0) }); // memastikan struktur baris awal lengkap dan fields_filled bernilai null
});

// Menjamin: bila log ekstensi lebih baru daripada log worker lama yang gagal, fakta kartu diambil dari log ekstensi, `queue_job_id` dikosongkan, status menjadi `completed`, dan galat lama worker tidak menimpa label kartu.
// Kenapa penting: mencegah kartu tetap menampilkan "Agen gagal" padahal pengguna sudah berhasil melanjutkannya lewat Ekstensi Browser.
// Input: tugas worker `failed` (timeout) + log worker menit ke-5 vs log ekstensi `ready` menit ke-9 dengan pertanyaan dan dokumen terpasang.
// Harapan: `channel: "extension"`, `status: "completed"`, `error_message: null`, `queue_job_id: undefined`, dokumen & pertanyaan terbawa, dan label bukan "Agen gagal".
test("log ekstensi lebih baru daripada log worker: fakta dari ekstensi, tanpa id tugas, status completed", () => {
  const rows = buildAgentApplyRows( // gabungkan antrean gagal lama dengan log ekstensi lebih baru
    [queue("q1", "a1", "failed", 0, { error_message: "timeout" })], // tugas worker lama yang timeout
    [workerLog("q1", "a1", "incomplete", 5)], // log worker lama di menit 5
    [extLog("a1", "ready", 9, { questions: [Q_TEXT], documents_attached: { resume: true, cover_letter: true } })], // log ekstensi lebih baru di menit 9
  );
  const row = rows.a1; // ambil baris hasil gabungan untuk a1
  assert.equal(row.channel, "extension"); // memastikan sumber aktif dikenali sebagai ekstensi
  assert.equal(row.log_status, "ready"); // memastikan status log diambil dari laporan ekstensi terbaru
  assert.equal(row.fields_filled, 5); // memastikan jumlah kolom terisi diambil dari ekstensi (5), bukan worker lama (3)
  assert.equal(row.status, "completed"); // memastikan status tugas berubah menjadi completed agar error lama terhapus
  assert.equal(row.error_message, null); // memastikan pesan timeout worker lama dibersihkan
  assert.equal(row.queue_job_id, undefined); // memastikan ID tugas worker dilepas agar UI tahu ini milik ekstensi
  assert.equal(row.logged_at, T(9)); // memastikan cap waktu log mengikuti waktu laporan ekstensi
  assert.deepEqual(row.documents_attached, { resume: true, cover_letter: true }); // memastikan ringkasan dokumen terpasang dari ekstensi ikut terbawa
  assert.equal(questionsToAnswer(row).length, 1); // memastikan pertanyaan tertunda dari ekstensi muncul di kartu
  // status tugas "failed" milik percobaan lama tidak lagi menimpa hasil ekstensi
  assert.notEqual(describeAgentApply(row).label, "Agen gagal"); // memastikan tampilan status kartu tidak lagi melabeli "Agen gagal"
});

// Menjamin: bila log worker lebih baru daripada log ekstensi, baris memakai log worker beserta `queue_job_id` dan pertanyaannya.
// Kenapa penting: ketika pengguna menjalankan ulang agen server sesudah percobaan ekstensi, status terbaru dari worker harus tampil.
// Input: log worker pada menit ke-12 vs log ekstensi pada menit ke-9.
// Harapan: `channel` undefined, `queue_job_id: "q1"`, `logged_at: T(12)`, dan label pertanyaan berasal dari worker.
test("log worker lebih baru daripada log ekstensi: log worker dipakai", () => {
  const rows = buildAgentApplyRows( // bandingkan log worker lebih baru melawan log ekstensi lebih lama
    [queue("q1", "a1", "completed")], // tugas worker
    [workerLog("q1", "a1", "ready", 12, { questions: [{ key: "k", label: "Pertanyaan worker", kind: "text" }] })], // log worker terbaru (menit 12)
    [extLog("a1", "ready", 9, { questions: [Q_TEXT] })], // log ekstensi lebih lama (menit 9)
  );
  assert.equal(rows.a1.channel, undefined); // memastikan penanda ekstensi tidak dipakai saat worker lebih baru
  assert.equal(rows.a1.queue_job_id, "q1"); // memastikan ID tugas worker aktif kembali
  assert.equal(rows.a1.logged_at, T(12)); // memastikan cap waktu mengikuti log worker menit ke-12
  assert.equal(rows.a1.questions?.[0].label, "Pertanyaan worker"); // memastikan daftar pertanyaan berasal dari log worker terbaru
});

// Menjamin: saat log worker dan log ekstensi memiliki cap waktu `created_at` persis sama, log worker menang karena membawa `queue_job_id`.
// Kenapa penting: aturan tie-breaker deterministik mencegah status kartu berubah-ubah acak ketika dua log tercatat pada detik yang sama.
// Input: log worker dan log ekstensi sama-sama pada menit ke-7.
// Harapan: `channel` undefined dan `queue_job_id` adalah `"q1"`.
test("waktu sama: log worker menang (membawa id tugas)", () => {
  const rows = buildAgentApplyRows([queue("q1", "a1", "completed")], [workerLog("q1", "a1", "ready", 7)], [extLog("a1", "ready", 7)]); // dua log berbeda pada timestamp persis sama
  assert.equal(rows.a1.channel, undefined); // memastikan tie-breaker memilih worker
  assert.equal(rows.a1.queue_job_id, "q1"); // memastikan ID tugas worker tetap terbawa
});

// Menjamin: urutan array masukan log (menaik, menurun, atau acak) tidak memengaruhi hasil karena pemilihan selalu memakai `created_at` terbaru.
// Kenapa penting: query database bisa mengembalikan urutan baris berbeda bila tidak di-order ketat; logika frontend tetap harus deterministik.
// Input: 3 log ekstensi tak terurut dan versi kebalikannya, plus 3 log worker tak terurut.
// Harapan: log dengan menit tertinggi (`success` menit 20 untuk ekstensi, `ready` menit 8 untuk worker) selalu terpilih.
test("urutan baris masukan tidak menentukan: yang terbaru menurut created_at menang", () => {
  const exts = [extLog("a1", "ready", 3), extLog("a1", "success", 20), extLog("a1", "incomplete", 10)]; // daftar log ekstensi tidak berurutan waktu
  assert.equal(buildAgentApplyRows([], [], exts).a1.log_status, "success"); // memastikan log menit 20 menang meski berada di tengah array
  assert.equal(buildAgentApplyRows([], [], [...exts].reverse()).a1.log_status, "success"); // memastikan membalik urutan array tetap memilih log menit 20
  const workers = [workerLog("q1", "a1", "incomplete", 4), workerLog("q1", "a1", "ready", 8), workerLog("q1", "a1", "awaiting_code", 2)]; // tiga log worker acak urutan
  assert.equal(buildAgentApplyRows([queue("q1", "a1", "completed")], workers, []).a1.log_status, "ready"); // memastikan log worker menit 8 terpilih sebagai terbaru
});

// Menjamin: persetujuan yang hanya dijalankan lewat Ekstensi Browser (tanpa baris antrean worker sama sekali) tetap menghasilkan baris status kartu yang utuh.
// Kenapa penting: portal kerja yang khusus ekstensi (seperti JobStreet/Dealls) tidak selalu punya tugas worker; kartunya tetap wajib menampilkan status dari ekstensi.
// Input: antrean kosong, log worker kosong, dan 1 log ekstensi `ready` untuk `a9`.
// Harapan: baris `a9` terbentuk dengan `status: "completed"`, `channel: "extension"`, `approval_request_id: "a9"`, dan nada tampilan `"ready"`.
test("persetujuan hanya dengan log ekstensi (tanpa tugas worker) tetap punya baris", () => {
  const rows = buildAgentApplyRows([], [], [extLog("a9", "ready", 4)]); // hanya log ekstensi tanpa antrean worker
  assert.deepEqual(Object.keys(rows), ["a9"]); // memastikan kunci a9 tetap muncul di peta status
  assert.equal(rows.a9.status, "completed"); // memastikan status sintetis adalah completed
  assert.equal(rows.a9.channel, "extension"); // memastikan kanal ditandai extension
  assert.equal(rows.a9.approval_request_id, "a9"); // memastikan ID persetujuan ikut terbawa
  assert.equal(describeAgentApply(rows.a9).tone, "ready"); // memastikan kartu merender nada visual ready
});

// Menjamin: bila tugas worker baru dibuat sesudah log ekstensi dan masih berjalan (`pending`), kartu menampilkan status `pending` dengan `queue_job_id` tugas baru tersebut.
// Kenapa penting: ketika pengguna memicu rerun sesudah percobaan ekstensi, UI harus menampilkan indikator berjalan daripada status lama.
// Input: tugas antrean `q2` (`pending`, menit 15) bersama log ekstensi lebih lama (menit 9).
// Harapan: `status: "pending"`, `queue_job_id: "q2"`, dan fakta kanal terakhir tetap terpantau.
test("tugas worker yang masih berjalan dan dibuat sesudah log ekstensi tetap tampil sebagai berjalan", () => {
  const rows = buildAgentApplyRows([queue("q2", "a1", "pending", 15)], [], [extLog("a1", "ready", 9)]); // tugas baru menit 15 setelah log ekstensi menit 9
  assert.equal(rows.a1.status, "pending"); // memastikan status aktif menjadi pending (sedang antre)
  assert.equal(rows.a1.queue_job_id, "q2"); // memastikan ID tugas baru q2 terpasang
  assert.equal(rows.a1.channel, "extension"); // memastikan info kanal terakhir masih terbaca hingga log baru hadir
});

// Menjamin: tugas worker `pending` yang dibuat SEBELUM log ekstensi tidak menutupi hasil ekstensi yang sudah selesai sesudahnya.
// Kenapa penting: mencegah tugas lama yang macet di antrean membuat kartu tampak terus berputar padahal ekstensi sudah selesai mengisi formulir.
// Input: tugas `q2` (`pending`, menit 2) dan log ekstensi `ready` (menit 9).
// Harapan: `status: "completed"` dan `queue_job_id: undefined`.
test("tugas worker yang masih berjalan tetapi dibuat sebelum log ekstensi tidak menyembunyikan hasil ekstensi", () => {
  const rows = buildAgentApplyRows([queue("q2", "a1", "pending", 2)], [], [extLog("a1", "ready", 9)]); // tugas lama menit 2 sebelum log ekstensi menit 9
  assert.equal(rows.a1.status, "completed"); // memastikan status tetap completed mengikuti hasil ekstensi yang lebih baru
  assert.equal(rows.a1.queue_job_id, undefined); // memastikan tugas antrean lama tidak mengambil alih baris
});

// Menjamin: hanya log worker milik baris antrean terbaru yang dibaca, sedangkan log milik tugas lama (meski timestamp-nya lebih besar) diabaikan, dan `latestQueueJobIds` hanya mengembalikan ID terbaru per persetujuan.
// Kenapa penting: mencegah log terlambat dari percobaan lama yang gagal/usang menimpa status percobaan rerun terbaru.
// Input: dua tugas `q-old` (menit 1) dan `q-new` (menit 10) beserta log masing-masing (`q-old` di menit 30, `q-new` di menit 11).
// Harapan: `queue_job_id: "q-new"`, `log_status: "ready"`, dan `latestQueueJobIds` mengembalikan `["q-b", "q-new"]`.
test("hanya log worker milik tugas terbaru yang dibaca; log tugas lama diabaikan", () => {
  const rows = buildAgentApplyRows( // cocokkan log hanya terhadap queue_job_id terbaru per approval
    [queue("q-old", "a1", "completed", 1), queue("q-new", "a1", "completed", 10)], // dua tugas untuk a1: lama dan baru
    [workerLog("q-old", "a1", "success", 30), workerLog("q-new", "a1", "ready", 11)], // log tugas lama terlambat di menit 30 vs log tugas baru di menit 11
    [], // tanpa log ekstensi
  );
  assert.equal(rows.a1.queue_job_id, "q-new"); // memastikan hanya tugas terbaru q-new yang menjadi acuan
  assert.equal(rows.a1.log_status, "ready"); // memastikan log q-old yang terlambat tidak menimpa status q-new
  assert.deepEqual(latestQueueJobIds([queue("q-old", "a1", "completed", 1), queue("q-new", "a1", "completed", 10), queue("q-b", "b", "pending", 3)]).sort(), ["q-b", "q-new"]); // memastikan helper hanya mengembalikan ID tugas terbaru per approval_request_id
});

// Menjamin: log ekstensi yang tidak membawa `details.channel: "extension"` atau tidak punya `details.approval_request_id` diabaikan oleh penggabung.
// Kenapa penting: menjaga agar log lain di tabel `application_logs` tidak salah terbaca sebagai laporan ekstensi.
// Input: dua baris log yang masing-masing kehilangan `channel` atau `approval_request_id`.
// Harapan: hasil `buildAgentApplyRows` berupa objek kosong `{}`.
test("log tanpa channel ekstensi atau tanpa approval_request_id tidak masuk jalur ekstensi", () => {
  const noChannel = { status: "ready", created_at: T(9), details: { approval_request_id: "a1", fields_filled: 1 } }; // log tanpa penanda channel extension
  const noApproval = { status: "ready", created_at: T(9), details: { channel: "extension" } }; // log tanpa ID persetujuan
  assert.deepEqual(buildAgentApplyRows([], [], [noChannel, noApproval]), {}); // memastikan kedua log tidak valid dibuang bersih
});

// Menjamin: berbagai masukan rusak (`null`, `undefined`, primitif, objek non-array, atau array berisi elemen cacat) ditangani defensif tanpa melempar error.
// Kenapa penting: respons API/DB yang terpotong atau tidak terduga tidak boleh meruntuhkan halaman Persetujuan.
// Input: 6 variasi masukan rusak untuk `buildAgentApplyRows` dan `null` untuk `latestQueueJobIds`.
// Harapan: selalu mengembalikan `{}` dan `[]` tanpa exception.
test("masukan rusak tidak melempar galat", () => {
  for (const bad of [null, undefined, "x", 3, {}, [null, 1, "x", { details: 1 }, { details: { channel: "extension" } }]]) { // uji tiap bentuk masukan cacat
    assert.deepEqual(buildAgentApplyRows(bad, bad, bad), {}); // memastikan parser defensif mengembalikan objek kosong tanpa crash
  }
  assert.deepEqual(latestQueueJobIds(null), []); // memastikan input null aman dan menghasilkan array kosong
});

// ---- fakta log ekstensi ----

// Menjamin: `agentLogFacts` menandai log ekstensi dengan `channel: "extension"` dan menyaring `documents_attached` menjadi boolean per jenis dokumen baku tanpa membocorkan path atau nama berkas lokal pengguna.
// Kenapa penting: melindungi privasi pengguna agar nama file/path disk komputer (seperti `/Users/hans/.../cv-hans.pdf`) tidak pernah bocor ke tampilan UI atau serialisasi status.
// Input: log ekstensi berisi `documents_attached` dengan path file, boolean, string kosong, dan kunci asing `lain`.
// Harapan: hanya 4 kunci dokumen baku bernilai boolean, dan serialisasi JSON tidak mengandung `cv-hans` maupun `/Users`.
test("agentLogFacts: log ekstensi bertanda channel dan membawa documents_attached tanpa nama berkas", () => {
  const facts = agentLogFacts( // ekstrak fakta log ekstensi
    extLog("a1", "ready", 9, { documents_attached: { resume: "/Users/hans/Documents/cv-hans.pdf", cover_letter: true, transcript: false, portfolio: "", lain: true } }), // dokumen terpasang mencampur path lokal, boolean, dan kunci asing
  );
  assert.equal(facts.channel, "extension"); // memastikan penanda kanal ekstensi terbaca
  assert.deepEqual(facts.documents_attached, { resume: true, cover_letter: true, transcript: false, portfolio: false }); // memastikan seluruh nilai dibersihkan menjadi boolean 4 jenis dokumen resmi dan kunci asing dibuang
  assert.equal(JSON.stringify(facts).includes("cv-hans"), false); // memastikan nama berkas pribadi tidak terbawa ke fakta
  assert.equal(JSON.stringify(facts).includes("/Users"), false); // memastikan path direktori komputer tidak bocor
});

// Menjamin: log worker biasa tidak diberi properti `channel` maupun `documents_attached` meski field tersebut ada di `details`.
// Kenapa penting: ringkasan berkas ekstensi hanya berlaku untuk jalur Ekstensi Browser, bukan worker server.
// Input: log worker (berisi `queue_job_id`, tanpa `channel: "extension"`) yang memuat `documents_attached`.
// Harapan: properti `channel` dan `documents_attached` tidak ada pada hasil `agentLogFacts`.
test("agentLogFacts: log worker tidak punya channel dan documents_attached-nya tidak dibaca", () => {
  const facts = agentLogFacts({ status: "ready", created_at: T(1), details: { queue_job_id: "q", documents_attached: { transcript: true, portfolio: false } } }); // log worker dengan properti documents_attached
  assert.equal("channel" in facts, false); // memastikan log worker tidak diberi properti channel
  assert.equal("documents_attached" in facts, false); // memastikan documents_attached diabaikan pada log worker
});

// Menjamin: log ekstensi tanpa `documents_attached` atau dengan bentuk tidak dikenal (null, string, angka, array, objek kosong, kunci asing) tidak membuat properti `documents_attached`.
// Kenapa penting: mencegah UI merender baris ringkasan dokumen kosong/aneh ketika ekstensi tidak melaporkan dokumen.
// Input: log ekstensi tanpa `documents_attached`, 6 nilai cacat, dan satu objek sah `{ resume: true }`.
// Harapan: seluruh kasus cacat tidak memiliki kunci `documents_attached`, sementara `{ resume: true }` dibersihkan akurat.
test("agentLogFacts: log ekstensi tanpa documents_attached atau dengan bentuk tak dikenal tidak membuat kunci itu", () => {
  assert.equal("documents_attached" in agentLogFacts(extLog("a1", "ready", 1)), false); // memastikan tanpa field dokumen, properti tidak dibuat
  for (const bad of [null, "ya", 5, [], {}, { passport: true }]) { // uji enam bentuk nilai dokumen yang tidak valid
    assert.equal("documents_attached" in agentLogFacts(extLog("a1", "ready", 1, { documents_attached: bad })), false); // memastikan seluruh nilai tidak valid diabaikan
  }
  assert.equal(cleanDocumentsAttached({ resume: true })?.resume, true); // memastikan objek sah minimal satu jenis baku tetap dipertahankan
});

// Menjamin: `describeDocumentsAttached` memformat ringkasan dokumen terpasang dalam bahasa Indonesia dengan urutan tetap (CV, surat lamaran, transkrip, portofolio), menangani kondisi tanpa berkas/null, dan tidak pernah memuat path atau `.pdf`.
// Kenapa penting: memberi laporan berkas yang konsisten dan aman dari kebocoran path disk Windows/macOS.
// Input: berbagai kombinasi boolean dokumen, `null`/`undefined`, dan hasil `cleanDocumentsAttached` dari input ber-path file.
// Harapan: urutan kalimat konsisten, input kosong/null mengembalikan teks kosong/null sesuai kontrak, dan tidak ada karakter `/` `\` atau `.pdf`.
test("ringkasan berkas terpasang: jenis saja, urutan tetap, tanpa path", () => {
  assert.equal(describeDocumentsAttached({ resume: true, cover_letter: true }), "Ekstensi Browser memasang berkas: CV, surat lamaran."); // memastikan format dua jenis dokumen baku tepat
  assert.equal( // uji pengurutan tetap meski kunci objek masuk secara acak
    describeDocumentsAttached({ portfolio: true, transcript: true, cover_letter: false, resume: true }), // kunci objek acak
    "Ekstensi Browser memasang berkas: CV, transkrip, portofolio.", // memastikan urutan selalu CV -> transkrip -> portofolio
  );
  assert.equal(describeDocumentsAttached({ resume: false, cover_letter: false }), "Ekstensi Browser tidak memasang berkas apa pun."); // memastikan semua false menghasilkan kalimat tidak memasang berkas
  assert.equal(describeDocumentsAttached(null), null); // memastikan null menghasilkan null agar UI menyembunyikan baris ringkasan
  assert.equal(describeDocumentsAttached(undefined), null); // memastikan undefined juga menghasilkan null
  const text = describeDocumentsAttached(cleanDocumentsAttached({ resume: "C:\\Users\\hans\\cv.pdf", transcript: "transkrip.pdf" })) ?? ""; // bersihkan path file sebelum diringkas ke teks UI
  assert.equal(/[\\/]|\.pdf/.test(text), false); // memastikan tidak ada garis miring path maupun ekstensi .pdf yang bocor ke teks
  assert.match(text, /CV, transkrip/); // memastikan yang tampil hanya nama jenis dokumen berbahasa Indonesia
});

// ---- pertanyaan: secret_skip dan required ----

// Menjamin: `parseQuestions` membaca jenis `secret_skip` dan flag boolean `required`, membuang flag `required` non-boolean (seperti `"ya"`), dan membuang `options` pada pertanyaan `secret_skip`.
// Kenapa penting: menjaga kontrak tipe pertanyaan yang diterima dari log worker/ekstensi agar form kartu persetujuan selalu valid.
// Input: 6 objek pertanyaan campuran (wajib, opsional, rahasia, tanpa penanda, `required: "ya"`, dan rahasia dengan `options`).
// Harapan: hanya properti valid yang dipertahankan sesuai struktur baku `PendingQuestion`.
test("parseQuestions: secret_skip dan required dibaca; required hanya bila boolean", () => {
  const parsed = parseQuestions([ // parse 6 variasi bentuk pertanyaan mentah
    Q_TEXT, // pertanyaan textarea wajib
    Q_OPT, // pertanyaan teks opsional
    Q_SECRET, // kolom rahasia wajib
    { key: "a", label: "Tanpa penanda", kind: "text" }, // tanpa properti required
    { key: "b", label: "Penanda salah", kind: "text", required: "ya" }, // required bertipe string (tidak sah, harus dibuang)
    { key: "c", label: "Pilihan rahasia", kind: "secret_skip", options: ["x"] }, // secret_skip tidak boleh membawa options
  ]);
  assert.deepEqual(parsed, [ // memastikan hasil parsing membersihkan properti tidak sah secara presisi
    { key: "why us", label: "Why do you want to work here?", kind: "textarea", required: true }, // textarea wajib utuh
    { key: "linkedin profile", label: "LinkedIn profile", kind: "text", required: false }, // teks opsional utuh
    { key: "account password", label: "Account password", kind: "secret_skip", required: true }, // secret_skip wajib utuh
    { key: "a", label: "Tanpa penanda", kind: "text" }, // tanpa required tetap tanpa kunci required
    { key: "b", label: "Penanda salah", kind: "text" }, // required:"ya" dibuang
    { key: "c", label: "Pilihan rahasia", kind: "secret_skip" }, // options pada secret_skip dibuang
  ]);
});

// Menjamin: `questionsToAnswer` mengecualikan kolom rahasia (`secret_skip`), `questionsToSelfFill` mengambil kolom rahasia baik dari `details.questions` maupun `details.secret_skipped`, dan keduanya mengembalikan kosong saat lamaran sudah terkirim (`success`/`submit_unverified`).
// Kenapa penting: mencegah Applify meminta kata sandi/PIN pengguna di form web atau menampilkan pertanyaan ulang pada lamaran yang sudah terkirim.
// Input: log gabungan pertanyaan biasa + rahasia, log dengan `secret_skipped` terpisah, salinan berstatus `success`/`submit_unverified`, serta input `undefined`/bukan array.
// Harapan: pertanyaan biasa dan rahasia terpisah rapi, status terkirim mengembalikan `[]`, dan input rusak mengembalikan `[]`.
test("questionsToAnswer tidak memuat kolom rahasia; questionsToSelfFill membaca details.questions maupun details.secret_skipped", () => {
  const facts = agentLogFacts(extLog("a1", "ready", 9, { questions: [Q_TEXT, Q_SECRET] })); // log memuat pertanyaan biasa dan kolom rahasia di satu array
  assert.deepEqual(questionsToAnswer(facts).map((q) => q.key), ["why us"]); // memastikan form jawaban hanya memuat pertanyaan biasa
  assert.deepEqual(questionsToSelfFill(facts).map((q) => q.key), ["account password"]); // memastikan kolom rahasia dipindah ke daftar isi-sendiri
  const splitFacts = agentLogFacts( // log ekstensi yang memisahkan kolom rahasia ke field secret_skipped
    extLog("a1", "incomplete", 9, { // status belum lengkap sebagian terisi
      reason: "partly_filled", // alasan: terisi sebagian
      remaining_required: ["Account password"], // sisa kolom wajib
      questions: [Q_TEXT], // pertanyaan biasa
      secret_skipped: [{ key: "account password", label: "Account password", required: true }], // daftar kolom rahasia terpisah
    }),
  );
  assert.deepEqual(questionsToAnswer(splitFacts).map((q) => q.key), ["why us"]); // memastikan pertanyaan biasa tetap terbaca
  assert.deepEqual(questionsToSelfFill(splitFacts).map((q) => q.key), ["account password"]); // memastikan secret_skipped juga tergabung ke daftar isi-sendiri
  // sudah terkirim atau kirim belum terkonfirmasi: tidak ada yang perlu dijawab atau diisi lagi
  for (const status of ["success", "submit_unverified"]) { // gerbang status terminal lamaran
    const sent = { ...facts, log_status: status }; // ubah status log menjadi sudah dikirim
    assert.deepEqual(questionsToAnswer(sent), []); // memastikan pertanyaan tidak lagi muncul setelah terkirim
    assert.deepEqual(questionsToSelfFill(sent), []); // memastikan daftar isi-sendiri juga hilang setelah terkirim
  }
  assert.deepEqual(questionsToSelfFill(undefined), []); // memastikan input undefined aman menghasilkan array kosong
  assert.deepEqual(questionsToSelfFill({ questions: "bukan daftar" as any }), []); // memastikan struktur questions rusak aman menghasilkan array kosong
});

// Menjamin: kolom rahasia (`secret_skip`) tidak pernah diisi otomatis dari jawaban tersimpan, tidak memicu error validasi wajib, dan tidak pernah ditulis ke baris penyimpanan database.
// Kenapa penting: menjamin kebijakan keamanan bahwa kata sandi/rahasia pengguna tidak pernah direkam atau disirkulasikan oleh database Applify.
// Input: daftar pertanyaan `[Q_TEXT, Q_SECRET]` dan objek jawaban tersimpan yang mencoba menyelipkan `"account password": "rahasia-123"`.
// Harapan: `initialAnswers` mengosongkan kolom rahasia, `validateAnswers` lulus tanpa kolom rahasia, dan `answersToRows` tidak menyertakan kunci maupun nilai `"rahasia-123"`.
test("kolom rahasia tidak pernah diisi dari jawaban tersimpan, tidak divalidasi, dan tidak masuk baris simpan", () => {
  const qs = parseQuestions([Q_TEXT, Q_SECRET]) as PendingQuestion[]; // daftar pertanyaan berisi satu biasa dan satu rahasia
  const saved = { "why us": "Karena produknya bagus.", "account password": "rahasia-123" }; // simulasi jawaban tersimpan yang memuat nilai rahasia
  assert.deepEqual(initialAnswers(qs, saved), { "why us": "Karena produknya bagus.", "account password": "" }); // memastikan kolom rahasia selalu diinisialisasi string kosong
  assert.deepEqual(validateAnswers(qs, { "why us": "Karena produknya bagus." }), { ok: true, errors: {} }); // memastikan validator tidak mewajibkan pengisian kolom rahasia di Applify
  const rows = answersToRows(qs, { "why us": "Karena produknya bagus.", "account password": "rahasia-123" }); // konversi jawaban menjadi baris CRUD simpan DB
  assert.deepEqual(rows.map((r) => r.question_key), ["why us"]); // memastikan hanya pertanyaan biasa yang menjadi baris simpan
  assert.equal(JSON.stringify(rows).includes("rahasia-123"), false); // memastikan nilai rahasia tidak pernah bocor ke payload penyimpanan
});

// Menjamin: pertanyaan opsional (`required: false`) boleh dibiarkan kosong dan tidak disimpan bila kosong, tetapi bila diisi nilai pilihan `select` tetap divalidasi; pertanyaan tanpa flag `required` dianggap wajib.
// Kenapa penting: memberi fleksibilitas melewati pertanyaan opsional sambil tetap menjaga keabsahan pilihan bila pengguna memilih mengisinya.
// Input: 3 pertanyaan (wajib, opsional, tanpa flag) dan 1 pertanyaan `select` opsional dengan pilihan `["A", "B"]`.
// Harapan: pertanyaan tanpa flag ditolak saat kosong (`ERROR_EMPTY`), `select` opsional lolos saat kosong tetapi ditolak untuk `"C"`, dan jawaban kosong tidak menjadi baris simpan.
test("pertanyaan opsional boleh kosong tetapi bila diisi tetap divalidasi; tanpa penanda dianggap wajib", () => {
  const qs = parseQuestions([Q_TEXT, Q_OPT, { key: "plain", label: "Tanpa penanda", kind: "text" }]) as PendingQuestion[]; // kombinasi wajib, opsional, dan tanpa flag
  assert.deepEqual(qs.map(isRequiredQuestion), [true, false, true]); // memastikan pertanyaan tanpa penanda aman dianggap wajib secara bawaan
  const empty = validateAnswers(qs, { "why us": "Jawaban." }); // validasi saat opsional dan plain sama-sama kosong
  assert.deepEqual(empty.errors, { plain: ERROR_EMPTY }); // memastikan hanya plain yang error, sedangkan opsional lolos
  assert.deepEqual(validateAnswers(qs, { "why us": "Jawaban.", plain: "ok" }), { ok: true, errors: {} }); // memastikan form lulus saat semua wajib terisi meski opsional kosong
  const optSelect = parseQuestions([{ key: "opt", label: "Pilihan opsional", kind: "select", options: ["A", "B"], required: false }]) as PendingQuestion[]; // pertanyaan dropdown opsional
  assert.equal(validateAnswers(optSelect, { opt: "" }).ok, true); // memastikan dropdown opsional boleh dibiarkan kosong
  assert.equal(validateAnswers(optSelect, { opt: "C" }).ok, false); // memastikan nilai di luar daftar opsi tetap ditolak bila pengguna mengisinya
  assert.deepEqual(answersToRows(optSelect, { opt: "" }), []); // memastikan pertanyaan opsional kosong tidak membuat baris sampah di DB
});

// ---- pertanyaan berkas (kind file): petunjuk unggah manual, bukan isian ----

// Menjamin: `parseQuestions` mempertahankan jenis `file` (tidak diubah jadi `text`) dan membuang properti `options` yang tidak relevan pada pertanyaan unggah berkas.
// Kenapa penting: menjaga agar input file portal dirender sebagai panduan unggah manual di tab browser, bukan kotak input teks biasa.
// Input: `Q_FILE` dan satu pertanyaan file opsional yang membawa `options: ["a.pdf"]`.
// Harapan: keduanya tetap `kind: "file"` dan properti `options` terhapus.
test("parseQuestions: kind file dipertahankan (bukan menjadi teks) dan tidak membawa pilihan", () => {
  assert.deepEqual(parseQuestions([Q_FILE, { ...Q_FILE, key: "x", label: "Unggah surat lamaran secara manual", options: ["a.pdf"], required: false }]), [ // uji pelestarian kind file dan pembersihan options
    Q_FILE, // pertanyaan file wajib tetap utuh
    { key: "x", label: "Unggah surat lamaran secara manual", kind: "file", required: false }, // options dibuang, kind file & required:false tetap terjaga
  ]);
});

// Menjamin: `questionsToUpload` hanya mengambil pertanyaan berjenis `file`, terpisah dari `questionsToAnswer` dan `questionsToSelfFill`, serta tunduk pada gerbang status terkirim (`success`/`submit_unverified`).
// Kenapa penting: memisahkan UI tiga jenis tindakan pengguna (jawab teks, isi rahasia di portal, unggah berkas di tab ekstensi) secara tegas.
// Input: log ekstensi berisi `[Q_TEXT, Q_SECRET, Q_FILE]`, variasi status terkirim, `undefined`, dan objek rusak.
// Harapan: tiap helper hanya mengambil kategorinya masing-masing dan mengembalikan `[]` pada status terkirim atau input rusak.
test("questionsToAnswer tidak memuat berkas; questionsToUpload hanya berkas, dengan gerbang yang sama", () => {
  const facts = agentLogFacts(extLog("a1", "ready", 9, { questions: [Q_TEXT, Q_SECRET, Q_FILE] })); // log memuat ketiga kategori pertanyaan sekaligus
  assert.deepEqual(questionsToAnswer(facts).map((q) => q.key), ["why us"]); // memastikan form jawaban hanya mengambil pertanyaan teks
  assert.deepEqual(questionsToSelfFill(facts).map((q) => q.key), ["account password"]); // memastikan daftar rahasia hanya mengambil secret_skip
  assert.deepEqual(questionsToUpload(facts).map((q) => q.key), ["unggah cv secara manual"]); // memastikan daftar unggah hanya mengambil kind file
  for (const status of ["success", "submit_unverified"]) { // cek gerbang status terkirim
    assert.deepEqual(questionsToUpload({ ...facts, log_status: status }), []); // memastikan instruksi unggah hilang setelah lamaran dikirim
  }
  assert.deepEqual(questionsToUpload(undefined), []); // memastikan input undefined aman menghasilkan []
  assert.deepEqual(questionsToUpload({ questions: "bukan daftar" as any }), []); // memastikan field questions rusak aman menghasilkan []
});

// Menjamin: pertanyaan unggah berkas (`kind: "file"`) tidak pernah diisi dari jawaban tersimpan, tidak divalidasi sebagai isian teks meski `required: true`, dan tidak masuk baris simpan DB.
// Kenapa penting: nama file lokal yang tersimpan sebagai teks tidak bisa mengunggah berkas di browser dan tidak seharusnya disimpan sebagai jawaban teks.
// Input: `[Q_TEXT, Q_FILE]` dan objek `saved` yang berisi nama file `"cv-saya.pdf"`.
// Harapan: nilai awal berkas kosong `""`, validasi lulus, dan `answersToRows` tidak memuat `"cv-saya.pdf"`.
test("berkas tidak pernah diisi dari jawaban tersimpan, tidak divalidasi (walau wajib), dan tidak masuk baris simpan", () => {
  const qs = parseQuestions([Q_TEXT, Q_FILE]) as PendingQuestion[]; // kombinasi pertanyaan teks dan pertanyaan unggah berkas
  const saved = { "why us": "Karena produknya bagus.", "unggah cv secara manual": "cv-saya.pdf" }; // jawaban tersimpan berisi nama berkas
  assert.deepEqual(initialAnswers(qs, saved), { "why us": "Karena produknya bagus.", "unggah cv secara manual": "" }); // memastikan kolom file selalu diinisialisasi kosong
  assert.deepEqual(validateAnswers(qs, { "why us": "Karena produknya bagus." }), { ok: true, errors: {} }); // memastikan validasi tidak menuntut teks pada pertanyaan berkas
  const rows = answersToRows(qs, saved); // ubah menjadi baris simpan DB
  assert.deepEqual(rows.map((r) => r.question_key), ["why us"]); // memastikan hanya pertanyaan teks yang disimpan
  assert.equal(JSON.stringify(rows).includes("cv-saya.pdf"), false); // memastikan nama file lokal tidak pernah ikut tersimpan
});

// Menjamin: `fileUploadInstruction` membersihkan awalan "Unggah" dan akhiran "secara manual" agar kalimat tidak berulang, merapikan spasi, mempertahankan label singkat seperti "Resume", dan memakai kata "berkas" bila label kosong.
// Kenapa penting: menghasilkan petunjuk unggah yang natural dibaca pengguna tanpa duplikasi kata seperti "Unggah Unggah CV secara manual sendiri".
// Input: 4 variasi label (`"Unggah CV secara manual"`, spasi acak, `"Resume"`, dan `""`).
// Harapan: keempatnya menghasilkan kalimat instruksi Indonesia yang rapi dan konsisten.
test("fileUploadInstruction: awalan Unggah dan akhiran secara manual dibuang; label lain dipakai apa adanya; kosong menjadi berkas", () => {
  assert.equal(fileUploadInstruction("Unggah CV secara manual"), "Unggah CV sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana."); // memastikan kata berulang "Unggah" dan "secara manual" dikupas bersih
  assert.equal( // uji perapian spasi ganda dan pinggir
    fileUploadInstruction("  Unggah   surat lamaran  secara manual "), // label dengan spasi tidak rapi
    "Unggah surat lamaran sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana.", // memastikan spasi dirapikan menjadi satu spasi
  );
  assert.equal(fileUploadInstruction("Resume"), "Unggah Resume sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana."); // memastikan label ringkas tanpa awalan "Unggah" dipakai apa adanya
  assert.equal(fileUploadInstruction(""), "Unggah berkas sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana."); // memastikan label kosong memakai fallback kata "berkas"
});

// ---- kabel (tanpa DOM, dijaga lewat sumbernya) ----

// Menjamin: konstanta teks notifikasi jawaban ekstensi dan label kolom isi sendiri persis sesuai kontrak tampilan.
// Kenapa penting: menjaga konsistensi arahan antara halaman web Applify dan nama tombol di panel Ekstensi Browser.
// Input: konstanta `EXTENSION_ANSWERS_SAVED_TEXT` dan `SELF_FILL_LABEL`.
// Harapan: kedua teks cocok persis kata per kata.
test("teks: jawaban tersimpan untuk ekstensi dan label isi sendiri persis seperti yang dijanjikan", () => {
  assert.equal( // cek salinan notifikasi penyimpanan jawaban ekstensi
    EXTENSION_ANSWERS_SAVED_TEXT, // teks konstanta
    "Jawaban tersimpan. Kembali ke tab lowongan lalu klik Simpan jawaban dan isi ulang di panel Applify.", // memastikan nama tombol ekstensi tepat disebut
  );
  assert.equal(SELF_FILL_LABEL, "Isi sendiri di halaman lowongan"); // memastikan label bagian kolom rahasia tepat
});

// Menjamin: komponen `AgentQuestions.tsx` membedakan jalur ekstensi, menjalankan urutan `validateAnswers -> saveAnswers -> rerunApproval -> onStarted`, merender bagian rahasia tanpa `<input type="password">`, serta memasang `UploadList` tanpa elemen input form.
// Kenapa penting: mencegah regresi alur penyimpanan jawaban atau kebocoran input kata sandi di UI kartu pertanyaan.
// Input: isi teks source `src/components/AgentQuestions.tsx`.
// Harapan: urutan fungsi submit benar, semua testid/helper terpasang, tanpa `type="password"`, tanpa em dash, dan `UploadList` bebas tag input.
test("AgentQuestions: baik log worker maupun ekstensi menyimpan jawaban lalu memanggil rerunApproval dan onStarted", () => {
  const src = read("../src/components/AgentQuestions.tsx"); // baca source komponen kartu pertanyaan agen
  assert.match(src, /const extension = row\?\.channel === "extension";/); // memastikan komponen mendeteksi apakah baris berasal dari ekstensi
  assert.match(src, /EXTENSION_RERUN_FALLBACK_TEXT/); // memastikan teks cadangan tersedia jika pemicu isi ulang ekstensi gagal
  const submit = src.slice(src.indexOf("async function submit")); // isolasi isi fungsi submit async
  const validate = submit.indexOf("validateAnswers("); // posisi langkah 1: validasi jawaban
  const save = submit.indexOf("saveAnswers("); // posisi langkah 2: simpan jawaban ke DB
  const rerun = submit.indexOf("rerunApproval("); // posisi langkah 3: jadwalkan jalankan ulang
  const started = submit.indexOf("onStarted()"); // posisi langkah 4: beritahu komponen induk agar menyegarkan status
  assert.ok(validate > 0 && validate < save && save < rerun && rerun < started, "validasi, simpan, rerunApproval, lalu onStarted"); // memastikan urutan 4 langkah submit tidak tertukar
  // kolom rahasia: tanpa isian, hanya keterangan
  assert.match(src, /questionsToSelfFill\(row\)/); // memastikan daftar kolom rahasia diambil lewat helper resmi
  assert.match(src, /data-testid="agent-self-fill"/); // memastikan elemen keterangan kolom rahasia punya testid E2E
  assert.doesNotMatch(src, /type="password"/); // memastikan komponen tidak pernah merender input kata sandi
  assert.doesNotMatch(src, /—/); // memastikan salinan komponen bebas em dash
  // berkas (`file`): petunjuk tanpa isian, dipasang di kartu hanya-isi-sendiri maupun di formulir
  assert.match(src, /questionsToUpload\(row\)/); // memastikan daftar unggah berkas diambil lewat helper resmi
  assert.match(src, /data-testid="agent-file-upload"/); // memastikan blok instruksi unggah punya testid E2E
  assert.match(src, /fileUploadInstruction\(q\.label\)/); // memastikan instruksi tiap berkas diformat oleh helper baku
  assert.equal(src.match(/<UploadList questions=\{(?:uploads)\} \/>/g)?.length, 2); // memastikan UploadList dipasang baik di mode formulir maupun mode hanya-isi-sendiri
  const uploadList = src.slice(src.indexOf("function UploadList"), src.indexOf("function StartedNote")); // isolasi komponen UploadList
  assert.doesNotMatch(uploadList, /<input|<textarea|<select/); // memastikan UploadList murni petunjuk tanpa elemen isian form
});

// Menjamin: `describeAgentApply` menampilkan label "Terisi sebagian, belum terkirim" bernada `"manual"` beserta daftar `remaining_required` untuk log ekstensi `incomplete` dengan alasan `partly_filled`.
// Kenapa penting: memberi tahu pengguna kolom wajib mana yang masih perlu dilengkapi di tab ekstensi sebelum menekan Kirim.
// Input: baris `extension_apply` yang membawa log ekstensi `incomplete` (`partly_filled`) dengan 2 kolom tersisa.
// Harapan: `tone: "manual"`, `label: "Terisi sebagian, belum terkirim"`, dan `hint` menyebut kedua nama kolom.
test("describeAgentApply: log ekstensi incomplete + partly_filled dengan remaining_required tampil sebagai Terisi sebagian, bukan berhenti sebelum kirim", () => {
  const view = describeAgentApply({ // hasilkan model tampilan kartu untuk log ekstensi terisi sebagian
    status: "completed", // tugas selesai di sisi ekstensi
    job_type: "extension_apply", // jenis tugas ekstensi
    ...agentLogFacts( // gabungkan fakta dari log ekstensi
      extLog("a1", "incomplete", 10, { // log belum lengkap karena sisa kolom wajib
        reason: "partly_filled", // alasan spesifik: terisi sebagian
        remaining_required: ["Passport Country", "Are you over the age of 18?"], // dua kolom wajib yang belum terisi
      }),
    ),
  });
  assert.equal(view.tone, "manual"); // memastikan nada visual menandakan butuh tindakan manual pengguna
  assert.equal(view.label, "Terisi sebagian, belum terkirim"); // memastikan label akurat menyatakan terisi sebagian, bukan error umum
  assert.match(view.hint, /Passport Country/); // memastikan petunjuk mencantumkan kolom wajib pertama
  assert.match(view.hint, /Are you over the age of 18/); // memastikan petunjuk mencantumkan kolom wajib kedua
});

// Menjamin: komponen `AgentApplyStatus.tsx` hanya menampilkan ringkasan dokumen terpasang (`data-testid="agent-documents"`) bila baris berasal dari kanal ekstensi.
// Kenapa penting: memastikan status agen worker tidak memunculkan keterangan dokumen ekstensi yang menyesatkan.
// Input: isi teks source `src/components/AgentApplyStatus.tsx`.
// Harapan: memuat pemeriksaan `row?.channel === "extension" ? describeDocumentsAttached(...) : null` dan testid `agent-documents`.
test("kartu status agen menampilkan ringkasan berkas hanya untuk log ekstensi", () => {
  const card = read("../src/components/AgentApplyStatus.tsx"); // baca source kartu status agen
  assert.match(card, /row\?\.channel === "extension" \? describeDocumentsAttached\(row\.documents_attached\) : null/); // memastikan ringkasan dokumen dijaga syarat channel === "extension"
  assert.match(card, /data-testid="agent-documents"/); // memastikan elemen ringkasan dokumen memiliki testid stabil
});

// Menjamin: `emailApplyService.ts` membaca `application_logs` memakai sesi pengguna (bukan `service_role`), memfilter `action=apply`, `channel=extension`, dan daftar `approval_request_id`, tidak pernah menulis ke `application_logs`, serta `agentApplyRows.ts` tetap murni hanya dengan 3 impor pustaka lokal.
// Kenapa penting: menegakkan keamanan RLS Supabase (frontend tidak boleh menyentuh kunci admin atau memodifikasi log audit) dan menjaga `agentApplyRows.ts` tetap ringan serta mudah diuji unit.
// Input: isi teks source `src/services/emailApplyService.ts` dan `src/lib/agentApplyRows.ts`.
// Harapan: rantai query select tepat, tidak ada `service_role` atau insert/update/delete ke `application_logs`, dan daftar impor `agentApplyRows.ts` persis 3 baris.
test("layanan: log ekstensi dibaca dengan sesi pengguna, dibatasi action apply, kanal ekstensi, dan id persetujuan; hanya membaca", () => {
  const svc = read("../src/services/emailApplyService.ts"); // baca source service pembaca status agen/email
  assert.match( // pastikan query Supabase menyaring tepat action, channel, dan approval_request_id
    svc, // teks source service
    /\.from\("application_logs"\)\s*\.select\("status, details, created_at"\)\s*\.eq\("action", "apply"\)\s*\.eq\("details->>channel", "extension"\)\s*\.in\("details->>approval_request_id", ids\)/, // rantai query read-only yang diizinkan
  );
  assert.match(svc, /buildAgentApplyRows\(queueRows, workerLogs, extensionLogs\)/); // memastikan ketiga sumber data digabung lewat fungsi murni yang teruji
  assert.doesNotMatch(svc, /service_role|SERVICE_ROLE/i); // memastikan frontend tidak pernah menyinggung kunci admin service_role
  assert.doesNotMatch(svc, /from\("application_logs"\)\s*\.(insert|update|upsert|delete)/); // memastikan frontend hanya membaca log dan tidak pernah menulis/menghapus log audit
  const lib = read("../src/lib/agentApplyRows.ts"); // baca source library murni penggabung baris
  assert.deepEqual([...lib.matchAll(/^\s*import\s.*$/gm)].map((m) => m[0]), [ // memastikan modul murni tetap bebas dependensi React/Supabase
    'import { agentLogFacts } from "./agentEvidence.ts";', // impor helper fakta log
    'import { handoffLabels, type AgentApplyRow, type AgentHandoffContext } from "./agentApplyStatus.ts";', // impor tipe dan label handoff
    'import { isExtensionHandoffRow } from "./extensionConsent.ts";', // impor pemeriksa handoff ekstensi
  ]);
});

// Menjamin: tugas `extension_apply` yang masih `processing` dan memiliki log `awaiting_login` (batas waktu di masa depan) tetap berstatus `processing` beserta `login_url` dan `awaiting_until`, bukan langsung dianggap `completed`.
// Kenapa penting: ketika portal meminta pengguna login dulu di tab ekstensi, kartu harus tetap menampilkan status menunggu login dan tautan loginnya sampai pengguna selesai masuk.
// Input: antrean `extension_apply` (`processing`, menit 5) dan log ekstensi `awaiting_login` (menit 8) dengan `awaiting_until` 10 menit ke depan dan `login_url` Kalibrr.
// Harapan: `status: "processing"`, `job_type: "extension_apply"`, `log_status: "awaiting_login"`, serta `login_url` dan `awaiting_until` ikut terbawa.
test("buildAgentApplyRows: tugas extension_apply berstatus awaiting_login tetap aktif walau log ditulis sesudah antrean dibuat", () => {
  const future = new Date(Date.now() + 10 * 60_000).toISOString(); // batas tunggu 10 menit ke depan agar status menunggu login masih aktif
  const qExt = { id: "q-ext-1", job_type: "extension_apply", status: "processing", error_message: null, created_at: T(5), payload: { approval_request_id: "a-login" } }; // tugas ekstensi sedang berjalan
  const logLogin = extLog("a-login", "awaiting_login", 8, { // log ekstensi meminta pengguna login ke portal
    queue_job_id: "q-ext-1", // terkait dengan tugas antrean q-ext-1
    awaiting_until: future, // batas waktu tunggu login
    login_url: "https://www.kalibrr.com/login", // URL halaman login portal tujuan
  });
  const rows = buildAgentApplyRows([qExt], [], [logLogin]); // bangun peta baris agen
  assert.equal(rows["a-login"].status, "processing"); // memastikan status tugas tetap processing selama menunggu login
  assert.equal(rows["a-login"].job_type, "extension_apply"); // memastikan jenis tugas tetap dikenali sebagai extension_apply
  assert.equal(rows["a-login"].log_status, "awaiting_login"); // memastikan status log menunggu login terbaca di kartu
  assert.equal(rows["a-login"].login_url, "https://www.kalibrr.com/login"); // memastikan tautan login diteruskan untuk tombol bantu login
  assert.equal(rows["a-login"].awaiting_until, future); // memastikan cap waktu batas tunggu ikut terbawa untuk countdown UI
});

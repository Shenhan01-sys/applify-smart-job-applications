// Tes unit + pembaca-source untuk src/lib/nextStepsGuide.ts, agentEvidence.ts, agentApplyStatus.ts, formQuestions.ts, serta komponen AgentApplyStatus, AgentNextSteps, dan rute approvals.
// Jalankan: node --test pada file tes ini. Konsep: saat ekstensi berhenti sebelum kirim, kartu Persetujuan menampilkan daftar langkah berikutnya yang bernomor, bukan satu kalimat umum.
// Padanan Laravel: unit test pembuat daftar petunjuk (view model) dan arch test pada Blade/komponen.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts, cleanNextSteps } from "../src/lib/agentEvidence.ts"; // pembaca fakta log dan pembersih daftar next_steps
import { AGENT_EXPIRED_LABEL, describeAgentApply, describeExpiredApproval, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts"; // label kedaluwarsa, deskripsi status agen, dan tipe baris agen
import { parseQuestions, questionsToAnswer, questionsToUpload } from "../src/lib/formQuestions.ts"; // pembaca dan pemilah pertanyaan formulir
import { FINAL_STEP_LABEL, GENERIC_NEXT_PAGE_LABEL, buildNextStepGuide, nextStepGuideFor, nextStepItemText } from "../src/lib/nextStepsGuide.ts"; // pembuat daftar langkah bernomor dan teksnya

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Uji live 26 November 2026 (JobStreet, QA Tester Intern): ekstensi mengisi 12 isian di editor Riwayat karier lalu
// berhenti tanpa tombol kirim akhir. Kartu Persetujuan menunjukkan langkah berikutnya, bukan satu kalimat umum.

// Fixture: log ekstensi yang berhenti di tengah (12 isian terisi, dua langkah berikutnya).
const JOBSTREET_LOG = {
  status: "incomplete", // status log belum selesai
  created_at: "2026-11-26T04:00:00Z",
  details: {
    channel: "extension", // kanal ekstensi
    reason: "partly_filled", // berhenti sebagian terisi
    fields_filled: 12, // jumlah isian terisi
    approval_request_id: "4b5b7c44",
    next_steps: [ // langkah berikutnya yang dilaporkan ekstensi
      { kind: "subform_save", label: "Simpan jabatan" }, // simpan subformulir jabatan
      { kind: "next_page", label: "Review dan kirim" }, // lanjut ke halaman berikutnya
    ],
  },
};

// Helper: baris agen berkanal ekstensi dari log.
const extensionRow = (log = JOBSTREET_LOG): AgentApplyRow => ({ status: "completed", job_type: "extension_apply", ...agentLogFacts(log) });

// Tes: next_steps dari log ekstensi dibaca; log tanpa kunci itu atau berdaftar kosong tidak membawanya.
test("agentLogFacts: next_steps log ekstensi dibaca; log worker dan log tanpa kunci itu tidak membawanya", () => {
  assert.deepEqual(agentLogFacts(JOBSTREET_LOG).next_steps, [ // langkah dibaca apa adanya
    { kind: "subform_save", label: "Simpan jabatan" },
    { kind: "next_page", label: "Review dan kirim" },
  ]);
  assert.equal("next_steps" in agentLogFacts({ ...JOBSTREET_LOG, details: { ...JOBSTREET_LOG.details, next_steps: [] } }), false); // daftar kosong: kuncinya tidak ada
  assert.equal("next_steps" in agentLogFacts({ ...JOBSTREET_LOG, details: { ...JOBSTREET_LOG.details, channel: undefined } }), false); // bukan log ekstensi: kuncinya tidak ada
});

// Tes: pembersih membuang jenis tak dikenal, label kosong, duplikat, dan masukan bukan larik; maksimal 6 langkah.
test("cleanNextSteps: jenis tak dikenal, label kosong, duplikat, dan bukan larik dibuang", () => {
  assert.deepEqual(cleanNextSteps("bukan larik"), []); // bukan larik: hasil kosong
  assert.deepEqual(
    cleanNextSteps([ // campuran masukan kotor
      { kind: "upload_file", label: " Unggah CV secara manual " },
      { kind: "upload_file", label: "Unggah CV secara manual" },
      { kind: "hack", label: "x" },
      { kind: "next_page", label: "   " },
      "teks",
      null,
    ]),
    [{ kind: "upload_file", label: "Unggah CV secara manual" }],
  );
  assert.equal(cleanNextSteps(Array.from({ length: 12 }, (_, i) => ({ kind: "next_page", label: `Langkah ${i}` }))).length, 6); // 12 langkah dipotong jadi 6
});

// Tes: contoh JobStreet menjadi empat langkah bernomor, dari buka tab sampai Kirim Sekarang.
test("buildNextStepGuide: JobStreet Riwayat karier menjadi empat langkah bernomor, dari buka tab sampai Kirim Sekarang", () => {
  const items = buildNextStepGuide(agentLogFacts(JOBSTREET_LOG).next_steps)!; // bangun daftar dari langkah log
  assert.deepEqual(items.map(nextStepItemText), [ // teks tiap langkah persis seperti ini
    "Buka tab lowongan yang dibuka ekstensi.",
    "Klik Simpan jabatan untuk menyimpan isian yang sedang terbuka di halaman itu.",
    "Klik Review dan kirim untuk lanjut ke halaman berikutnya.",
    "Tekan Kirim Sekarang di panel ekstensi setelah kamu memeriksa isiannya.",
  ]);
  assert.equal(items[0].openTab, true); // langkah pertama punya tautan buka tab
  assert.equal(items[items.length - 1].label, FINAL_STEP_LABEL); // langkah terakhir adalah langkah akhir tetap
});

// Tes: langkah berkas, jawaban, dan halaman umum ditulis dalam bahasa Indonesia tanpa em dash.
test("buildNextStepGuide: berkas, jawaban, dan langkah halaman umum ditulis dalam bahasa Indonesia tanpa em dash", () => {
  const items = buildNextStepGuide([ // daftar campuran empat jenis langkah
    { kind: "answer_required", label: "Jawab: Lokasi" },
    { kind: "upload_file", label: "Unggah CV secara manual" },
    { kind: "subform_save", label: "Simpan jabatan" },
    { kind: "next_page", label: GENERIC_NEXT_PAGE_LABEL },
  ])!;
  const texts = items.map(nextStepItemText); // ubah menjadi teks
  assert.ok(texts.includes("Jawab: Lokasi. Kolom jawabannya ada di kartu ini."), JSON.stringify(texts)); // jawaban: kolomnya ada di kartu
  assert.ok(texts.includes("Unggah CV sendiri di tab lowongan."), JSON.stringify(texts)); // berkas: unggah CV sendiri
  assert.ok(texts.includes("Lanjut ke halaman berikutnya sampai tiba di halaman terakhir sebelum kirim."), JSON.stringify(texts)); // halaman umum: lanjut sampai halaman terakhir
  assert.ok(!texts.join(" ").includes("—"), "tanpa em dash"); // tidak boleh ada em dash
});

// Tes: tanpa langkah, atau hanya login, tidak menghasilkan daftar.
test("buildNextStepGuide: tanpa langkah, atau hanya login, tidak menghasilkan daftar", () => {
  assert.equal(buildNextStepGuide(undefined), null); // undefined: null
  assert.equal(buildNextStepGuide([]), null); // kosong: null
  assert.equal(buildNextStepGuide([{ kind: "login", label: "Masuk ke akunmu di tab lowongan" }]), null); // hanya login: null
});

// Tes kartu agen: log ekstensi berhenti sebelum kirim dengan next_steps menampilkan daftar; tanpa next_steps kembali ke kalimat lama.
test("kartu agen: log ekstensi berhenti sebelum kirim dengan next_steps menampilkan daftar; tanpa next_steps tetap kalimat lama", () => {
  const row = extensionRow(); // baris agen dari fixture
  const view = describeAgentApply(row); // deskripsi tampilan kartu
  assert.equal(view.tone, "ready"); // nada 'ready'
  assert.match(view.label, /12 isian/);
  const guide = nextStepGuideFor(row, view.tone); // daftar langkah untuk kartu
  assert.ok(guide && guide.length === 4); // daftar ada dan berisi 4 langkah

  const old = extensionRow({ ...JOBSTREET_LOG, details: { ...JOBSTREET_LOG.details, next_steps: undefined } } as typeof JOBSTREET_LOG); // varian lama: next_steps dihapus
  assert.equal(nextStepGuideFor(old, describeAgentApply(old).tone), null); // tanpa next_steps tidak ada daftar
  assert.match(describeAgentApply(old).hint, /Kirim Sekarang/, "kalimat lama menjadi cadangan"); // petunjuk lama dipakai sebagai cadangan
  // log worker tidak pernah memakai daftar ini
  assert.equal(nextStepGuideFor({ ...row, channel: undefined }, "ready"), null); // log worker (tanpa kanal) tidak pernah memakai daftar
});

// Tes: persetujuan kedaluwarsa memakai label tetap dan penjelasan tanpa langkah lanjutan.
test("persetujuan kedaluwarsa: label Persetujuan kedaluwarsa dan penjelasan tanpa langkah lanjutan", () => {
  const view = describeExpiredApproval(); // tampilan kedaluwarsa
  assert.equal(view.label, AGENT_EXPIRED_LABEL); // label sama dengan konstanta
  assert.equal(view.label, "Persetujuan kedaluwarsa");
  assert.doesNotMatch(view.hint, /Lanjutkan di ekstensi|Perlu tindakanmu/); // tidak boleh menyuruh melanjutkan di ekstensi
  assert.ok(!view.hint.includes("—"));
});

// Tes: log lama File PDF (pilihan) menjadi petunjuk unggah, dan IDN (kode negara) tidak ditanyakan.
test("parseQuestions: log lama File PDF (pilihan) menjadi petunjuk unggah, dan IDN (kode negara) tidak ditanyakan (Dealls)", () => {
  const questions = parseQuestions([ // pertanyaan contoh dari portal Dealls
    { key: "file pdf", label: "File PDF (opsional)", kind: "select", options: ["File PDF"], required: false },
    { key: "idn", label: "IDN (opsional)", kind: "select", options: ["Singapura (+65)", "Indonesia (+62)", "Malaysia (+60)"], required: false },
    { key: "lokasi", label: "Lokasi (wajib)", kind: "text", required: true },
    { key: "pendidikan", label: "Pendidikan terakhir", kind: "select", options: ["SMA", "S1"], required: true },
  ]);
  assert.deepEqual( // hasil: file pdf menjadi jenis file, IDN dibuang
    questions.map((q) => [q.key, q.kind]),
    [
      ["file pdf", "file"],
      ["lokasi", "text"],
      ["pendidikan", "select"],
    ],
  );
  assert.equal("options" in questions[0], false); // jenis file tidak punya opsi
  const facts = { log_status: "incomplete", questions }; // fakta log dengan pertanyaan tersisa
  assert.deepEqual(questionsToUpload(facts).map((q) => q.key), ["file pdf"]); // yang perlu diunggah: file pdf
  assert.deepEqual(questionsToAnswer(facts).map((q) => q.key), ["lokasi", "pendidikan"]); // yang perlu dijawab: lokasi dan pendidikan
});

// Tes pembaca-source: kartu Persetujuan memakai daftar langkah, gerbang kedaluwarsa, dan tidak mengklik apa pun.
test("kartu Persetujuan memakai daftar langkah, gerbang kedaluwarsa, dan tidak mengklik apa pun", () => {
  const status = read("../src/components/AgentApplyStatus.tsx"); // source komponen status agen
  assert.match(status, /nextStepGuideFor\(row, view\.tone\)/); // wajib: daftar langkah dari baris dan nada
  assert.match(status, /<AgentNextSteps items=\{nextSteps\}/);
  assert.match(status, /expired \? describeExpiredApproval\(\)/); // wajib: pesan kedaluwarsa menggantikan hint biasa
  const steps = read("../src/components/AgentNextSteps.tsx"); // source komponen daftar langkah
  assert.match(steps, /Langkah berikutnya|NEXT_STEPS_TITLE/);
  assert.doesNotMatch(steps, /onClick|<button/, "daftar hanya petunjuk dan tautan buka tab"); // dilarang: tombol atau onClick (hanya petunjuk dan tautan)
  const page = read("../src/routes/approvals.tsx"); // source halaman persetujuan
  assert.match(page, /const expired = approved && placement\.stage === 'expired'/); // wajib: variabel expired dari status disetujui dan tahap kedaluwarsa
  assert.match(page, /\{approved && !expired && !isSent && \(\s*<AgentQuestions/); // wajib: pertanyaan hanya tampil bila disetujui, belum kedaluwarsa, belum terkirim
  assert.match(page, /\{approved && !expired && !isSent && \(\s*<AgentSecurityCode/);
  assert.match(page, /\{approved && !expired && !isSent && \(\s*<AgentManualSubmit/);
  assert.match(page, /expired=\{expired\}/); // wajib: prop expired diteruskan
});

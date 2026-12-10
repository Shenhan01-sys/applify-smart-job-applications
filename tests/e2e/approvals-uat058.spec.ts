// Spec e2e Playwright untuk halaman /approvals: kartu SmartRecruiters Cermati dari log percobaan lama (persetujuan data tersembunyi, kolom tanpa label tampil sebagai keterangan, jalankan ulang tanpa jawaban).
// Konsep: browser sungguhan membuka aplikasi dev; backend dan Supabase dipalsukan (MockBackend), kode aplikasi asli yang berjalan. Padanan Laravel: Laravel Dusk dengan Http::fake() untuk layanan luar.
// Data fixture diambil dari baris log nyata (hanya dibaca), disimpan sebagai JSON di folder tests/fixtures.
import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test"; // expect dan test dari helper proyek (fixture app dan backend)
import { approvedApproval, isoAgo, jobRow } from "./helpers/fixtures"; // pembuat data persetujuan, waktu relatif, dan lowongan palsu

/**
 * UAT-058: kartu /approvals SmartRecruiters Cermati dari log percobaan lama (sebelum REQ-065 dan UAT-057). Data dari baris production
 * (tests/fixtures/uat058-smartrecruiters-cermati-log.json): persetujuan pemrosesan data, "Kolom wajib tanpa label 1" dan "2".
 * Persetujuan data disembunyikan (dicentang otomatis perencana), dua kolom tanpa label tampil sebagai keterangan, dan kartu boleh
 * simpan dan jalankan ulang tanpa satu pun jawaban. Backend dan Supabase dipalsukan, kode aplikasi asli yang berjalan.
 */
const fx = JSON.parse(readFileSync(new URL("../fixtures/uat058-smartrecruiters-cermati-log.json", import.meta.url), "utf8"));
const APR = "apr-cermati"; // id persetujuan contoh
const JOB = `job-${APR}`;
const MIN = 60_000; // satu menit dalam milidetik
const SAVE_BUTTON = "Simpan jawaban dan jalankan ekstensi lagi"; // teks tombol simpan dan jalankan ulang
const NOTE = "Kolom ini tidak berlabel di halaman lowongan; agen akan membacanya ulang saat dijalankan lagi"; // keterangan kolom tanpa label yang dicari di layar
const CONSENT_TEXT = /Please be informed that your application to this job offer/; // teks persetujuan data yang seharusnya tersembunyi

// Helper: isi state tiruan backend dengan persetujuan, lowongan, antrean, dan log; 'questions' bisa diganti per tes.
function seed(backend: import("./helpers/mockBackend").MockBackend, questions: unknown[] = fx.log.details.questions) {
  backend.state.history = [approvedApproval(APR, { job_id: JOB, job_title: "Software Engineer In Test", company: "Cermati", platform: "smartrecruiters" })]; // riwayat: satu persetujuan yang sudah disetujui
  backend.state.jobs = [ // lowongan SmartRecruiters
    jobRow(JOB, { title: "Software Engineer In Test", company: "Cermati", platform_source: "smartrecruiters", external_url: "https://jobs.smartrecruiters.com/Cermaticom/1" }),
  ];
  backend.state.queue = [ // antrean: satu tugas ekstensi selesai
    { id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: isoAgo(3 * MIN), payload: { approval_request_id: APR, job_id: JOB } },
  ];
  backend.state.logs = [ // log agen berstatus belum selesai dengan pertanyaan dari fixture
    {
      action: "apply",
      status: fx.log.status,
      job_id: JOB,
      created_at: isoAgo(MIN),
      details: { ...fx.log.details, questions, questions_pending: questions.length, approval_request_id: APR, screenshots: { after: null, filled: null } },
    },
  ];
  backend.state.answers = []; // belum ada jawaban tersimpan di bank jawaban
}

// Kelompok tes kartu Cermati dari log lama.
test.describe("Persetujuan: kartu Cermati SmartRecruiters dari log lama (UAT-058)", () => {
  // Tes: persetujuan data tersembunyi, kolom tanpa label menjadi keterangan, dan jalankan ulang tanpa satu pun jawaban.
  test("persetujuan data tersembunyi, kolom tanpa label jadi keterangan, dan jalankan ulang tanpa jawaban", async ({ app, backend }) => {
    seed(backend); // isi data tiruan
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Agen butuh jawabanmu")).toBeVisible(); // kartu menampilkan bahwa agen butuh jawaban
    await expect(app.getByText(CONSENT_TEXT)).toHaveCount(0); // teks persetujuan data tidak tampil
    const notes = app.getByTestId("agent-unlabeled-question"); // keterangan kolom tanpa label
    await expect(notes).toHaveCount(2); // ada dua keterangan
    await expect(notes.nth(0)).toContainText("Kolom wajib tanpa label 1"); // keterangan pertama
    await expect(notes.nth(1)).toContainText("Kolom wajib tanpa label 2");
    await expect(notes.nth(0)).toContainText(NOTE); // keterangan menjelaskan agen membaca ulang
    await expect(app.getByRole("textbox", { name: /Kolom wajib tanpa label/ })).toHaveCount(0); // tidak ada kotak isian untuk kolom tanpa label

    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click(); // klik tombol simpan dan jalankan ulang

    await expect(app.getByText("Lengkapi semua jawaban dulu")).toHaveCount(0); // tidak ada galat 'lengkapi semua jawaban'
    await expect(app.getByText("Isi minimal satu jawaban dulu.")).toHaveCount(0);
    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible(); // pesan sukses: agen berjalan lagi
    expect(backend.restWrites.filter((w) => w.path === "/rest/v1/user_form_answers")).toHaveLength(0); // tidak ada tulis ke tabel jawaban
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1); // tepat satu panggilan jalankan ulang ke backend
  });

  // Tes: pertanyaan biasa di kartu yang sama tetap wajib dijawab, dan kolom tanpa label tidak disimpan.
  test("pertanyaan biasa di kartu yang sama tetap wajib dijawab dan kolom tanpa label tidak disimpan", async ({ app, backend }) => {
    seed(backend, [ // dua kolom tanpa label ditambah pertanyaan gaji
      ...fx.log.details.questions.slice(0, 2),
      { key: "ekspektasi gaji", kind: "text", label: "Ekspektasi gaji", required: true },
    ]);
    await app.goto("/approvals"); // buka halaman

    await expect(app.getByTestId("agent-unlabeled-question")).toHaveCount(2); // dua keterangan tanpa label
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click(); // klik simpan tanpa mengisi gaji
    await expect(app.getByText("Lengkapi semua jawaban dulu")).toBeVisible(); // galat: lengkapi semua jawaban dulu
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(0); // belum ada panggilan jalankan ulang

    await app.getByLabel("Ekspektasi gaji").fill("8000000"); // isi jawaban gaji
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click(); // klik simpan lagi
    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible();
    const writes = backend.restWrites.filter((w) => w.path === "/rest/v1/user_form_answers"); // tersimpan satu penulisan jawaban
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toEqual([expect.objectContaining({ question_key: "ekspektasi gaji", answer: "8000000" })]); // hanya jawaban gaji yang disimpan
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1); // jalankan ulang dipanggil sekali
  });
});

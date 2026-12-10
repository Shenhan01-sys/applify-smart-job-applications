// Tes e2e Playwright untuk jendela detail halaman Lamaran Saya (src/routes/applications.tsx). Backend ditiru oleh MockBackend
// lewat page.route, jadi tidak ada jaringan nyata. Fokus: agen berhenti sebelum tombol kirim, petunjuk jalan keluar, dan bukti percobaan agen.
// Padanan Laravel: Laravel Dusk (browser test) dengan Http::fake untuk API, dan factory untuk data lamaran.
import type { Page } from "@playwright/test";  // tipe halaman dari Playwright
import { expect, test } from "./helpers/test";  // expect dan test dari fixture proyek
import type { MockBackend } from "./helpers/mockBackend";  // tipe backend tiruan
import { applicationRow, applyLog, approval, approvedApproval, awaitingCodeLog, extensionLog, extensionQuestionsLog, isoAgo, jobRow, questionsLog, stoppedLog } from "./helpers/fixtures";  // pabrik data tiruan untuk lamaran, log, dan persetujuan

/**
 * Halaman Lamaran Saya (src/routes/applications.tsx), jendela detail: yang ditawarkan ke pengguna saat agen
 * berhenti sebelum tombol kirim (log apply berstatus "ready"). Kode aplikasi asli; backend dan Supabase palsu.
 *
 * Satu lamaran "Siap dikirim" (app-1, lowongan job-a, persetujuan apr-1) dengan satu log percobaan agen.
 */

const APP_ID = "app-1";  // id lamaran contoh
const JOB_ID = "job-a";  // id lowongan contoh
const APPROVAL_ID = "apr-1";  // id persetujuan contoh
const FORM_URL = "https://jobs.example.test/job-a";  // alamat formulir pada domain uji

// Menyiapkan satu lamaran Siap dikirim beserta log percobaan agen.
function seed(backend: MockBackend, log: Record<string, any>) {
  backend.state.applications = [applicationRow(APP_ID, JOB_ID, { jobs: jobRow(JOB_ID, { title: "Backend Engineer", company: "PT Contoh", external_url: FORM_URL }) })];  // satu lamaran berstatus siap dikirim
  backend.state.logs = [{ ...log, job_id: JOB_ID }];  // log percobaan agen terkait lowongan itu
  backend.state.approvalDetail[APPROVAL_ID] = approval(APPROVAL_ID, { cover_letter: "Surat yang disetujui untuk PT Contoh." });  // detail persetujuan yang dimuat oleh jendela
  // Persetujuan yang masih berlaku (disetujui, belum lewat expires_at). Jendela detail hanya menautkan pertanyaan, kode,
  // dan tombol jalankan ulang ke persetujuan seperti ini; yang sudah kedaluwarsa dibahas di tes "persetujuan kedaluwarsa".
  backend.state.history = [approvedApproval(APPROVAL_ID, { job_id: JOB_ID, application_id: APP_ID })];  // riwayat persetujuan yang masih berlaku
}

// Membuka halaman Lamaran dan jendela detail kartu.
async function openDetail(app: Page) {
  await app.goto("/applications");  // buka halaman Lamaran
  // Kartu papan juga berperan tombol (dnd-kit) dan namanya memuat "Lihat detail": exact memilih tombol di dalamnya.
  await app.getByRole("button", { name: "Lihat detail", exact: true }).click();  // klik tombol Lihat detail pada kartu
  const dialog = app.getByRole("dialog");  // ambil dialog
  await expect(dialog.getByRole("heading", { name: "Backend Engineer" })).toBeVisible();  // tunggu judul lowongan tampil
  return dialog;  // kembalikan dialog untuk tes
}

/** Tombol ini sudah dihapus dari layar; tes memastikan ia tidak muncul lagi. */
const MARK_LABEL = "Saya sudah mengirimnya sendiri";  // label tombol lama yang harus tetap tidak ada
const RERUN_LABEL = "Coba kirim otomatis lagi";  // label tombol jalankan ulang

// Kelompok tes: agen berhenti sebelum kirim.
test.describe("Lamaran: agen berhenti sebelum kirim", () => {
  // Situs belum diizinkan: pengguna diberi jalan kirim sendiri tanpa aksi otomatis.
  test("situs belum diizinkan (not_allowed): buka formulir, salin isian, dan coba kirim otomatis lagi, tanpa tombol tandai terkirim", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "not_allowed"));  // log berhenti karena situs belum diizinkan
    const dialog = await openDetail(app);  // buka jendela detail

    const manual = dialog.getByRole("region", { name: "Kirim sendiri di situs lowongan" });  // panel kirim sendiri
    await expect(manual).toBeVisible();  // panel tampil
    await expect(manual.getByText(/belum didukung untuk kirim otomatis/)).toBeVisible();  // penjelasan situs belum didukung
    const open = manual.getByRole("link", { name: /Buka formulir lowongan/ });  // tautan formulir lowongan
    await expect(open).toHaveAttribute("href", FORM_URL);  // tautan menuju alamat formulir
    await expect(open).toHaveAttribute("target", "_blank");  // tautan terbuka di tab baru
    await expect(open).toHaveAttribute("rel", /noopener/);  // tautan tanpa membocorkan jendela asal
    await expect(dialog.getByRole("button", { name: MARK_LABEL })).toHaveCount(0);  // tombol tandai sudah kirim tidak ada
    await expect(dialog.getByText(MARK_LABEL)).toHaveCount(0);  // teks tombol lama tidak muncul
    await expect(manual.getByRole("button", { name: RERUN_LABEL })).toBeVisible();  // tombol jalankan ulang tampil
    // Cover letter disetujui dimuat dari GET /api/approvals/:id, jadi tombol salinnya muncul.
    await expect(manual.getByRole("button", { name: "Salin cover letter" })).toBeVisible();  // tombol salin cover letter tampil
    // Isian yang diisi agen bisa disalin satu per satu.
    await expect(manual.getByText("Salin isian agen (1)")).toBeVisible();  // isian agen bisa disalin

    // Membuka layar ini tidak memanggil aksi apa pun.
    expect(backend.callsTo("POST", `/api/approvals/${APPROVAL_ID}/rerun`)).toHaveLength(0);  // tidak ada panggilan POST rerun
    expect(backend.callsTo("POST", `/api/approvals/${APPROVAL_ID}/mark-sent`)).toHaveLength(0);  // tidak ada panggilan POST mark-sent
  });

  // Jalankan ulang memanggil POST rerun satu kali saja.
  test("Coba kirim otomatis lagi memanggil POST rerun tepat sekali dan tidak menandai terkirim", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "not_allowed"));  // log berhenti karena situs belum diizinkan
    const dialog = await openDetail(app);  // buka jendela detail

    await dialog.getByRole("button", { name: RERUN_LABEL }).click();  // klik tombol jalankan ulang
    await expect(dialog.getByText(/Agen berjalan lagi/)).toBeVisible();  // pesan agen berjalan lagi tampil

    const reruns = backend.callsTo("POST", `/api/approvals/${APPROVAL_ID}/rerun`);  // ambil panggilan POST rerun
    expect(reruns).toHaveLength(1);  // tepat satu panggilan
    expect(reruns[0].body).toEqual({});  // badan permintaan kosong
    expect(backend.callsTo("POST", `/api/approvals/${APPROVAL_ID}/mark-sent`)).toHaveLength(0);  // tidak ada panggilan mark-sent
    // Tombolnya dikunci sesudah berhasil, jadi klik kedua tidak bisa mengantrekan ulang.
    await expect(dialog.getByRole("button", { name: RERUN_LABEL })).toBeDisabled();  // tombol terkunci sesudah berhasil
    expect(backend.callsTo("POST", `/api/approvals/${APPROVAL_ID}/rerun`)).toHaveLength(1);  // tetap satu panggilan sesudah itu
  });

  // Isian wajib kosong: panel tampil tanpa tombol tandai dan tanpa jalankan ulang.
  test("isian wajib kosong (required_remaining): panel tampil tanpa tombol tandai, coba otomatis lagi tidak ada", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "required_remaining"));  // log berhenti karena isian wajib kosong
    const dialog = await openDetail(app);  // buka jendela detail

    const manual = dialog.getByRole("region", { name: "Kirim sendiri di situs lowongan" });  // panel kirim sendiri
    await expect(manual.getByText(/masih ada isian wajib yang kosong/)).toBeVisible();  // teks isian wajib kosong
    await expect(manual.getByRole("button", { name: MARK_LABEL })).toHaveCount(0);  // tombol tandai tidak ada
    // Menjalankan ulang tidak mengisi isian yang kosong, jadi tombolnya tidak ditawarkan.
    await expect(manual.getByRole("button", { name: RERUN_LABEL })).toHaveCount(0);  // tombol jalankan ulang tidak ada
    await expect(dialog.getByText("Isian wajib yang masih kosong saat agen berhenti:")).toBeVisible();  // daftar isian wajib yang kosong tampil
    await expect(dialog.getByRole("listitem").filter({ hasText: "Nomor telepon" })).toBeVisible();  // satu isian disebut namanya
  });

  // Berhenti tanpa alasan khusus: hanya panel umum tanpa tombol aksi.
  test("berhenti tanpa alasan khusus: panel tanpa tombol tandai dan tanpa coba otomatis lagi", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, null));  // log berhenti tanpa alasan
    const dialog = await openDetail(app);  // buka jendela detail

    const manual = dialog.getByRole("region", { name: "Kirim sendiri di situs lowongan" });  // panel kirim sendiri
    await expect(manual.getByText("Agen berhenti sebelum tombol kirim. Lamaran belum terkirim.")).toBeVisible();  // teks umum agen berhenti
    await expect(manual.getByRole("button", { name: MARK_LABEL })).toHaveCount(0);  // tombol tandai tidak ada
    await expect(manual.getByRole("button", { name: RERUN_LABEL })).toHaveCount(0);  // tombol jalankan ulang tidak ada
  });

  // Tanpa alamat lowongan yang aman: tidak ada tautan, hanya penjelasan.
  test("tanpa alamat lowongan tersimpan, tidak ada tautan formulir dan ada penjelasannya", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "not_allowed"));  // log berhenti karena situs belum diizinkan
    backend.state.applications[0].jobs.external_url = "javascript:alert(1)";  // alamat lowongan memakai skema berbahaya
    const dialog = await openDetail(app);  // buka jendela detail

    const manual = dialog.getByRole("region", { name: "Kirim sendiri di situs lowongan" });  // panel kirim sendiri
    await expect(manual.getByRole("link", { name: /Buka formulir lowongan/ })).toHaveCount(0);  // tautan formulir tidak muncul
    await expect(manual.getByText(/Alamat lowongan tidak tersimpan/)).toBeVisible();  // pesan alamat tidak tersimpan tampil
  });
});

// Alasan berhenti lain tidak menawarkan jalan kirim sendiri.
test.describe("Lamaran: berhenti karena alasan lain tidak menawarkan jalan keluar manual", () => {
  // Pertanyaan menunggu jawaban: tautan ke Persetujuan tanpa tombol aksi.
  test("pertanyaan menunggu jawaban: tautan ke Persetujuan, tanpa tombol aksi", async ({ app, backend }) => {
    seed(backend, questionsLog("queue-1", APPROVAL_ID));  // log pertanyaan menunggu
    const dialog = await openDetail(app);  // buka jendela detail

    const link = dialog.getByTestId("agent-questions-link");  // tautan pertanyaan agen
    await expect(link).toContainText("Agen butuh jawabanmu untuk 3 pertanyaan");  // teks jumlah pertanyaan
    await expect(link.getByRole("link", { name: "Persetujuan" })).toHaveAttribute("href", "/approvals");  // tautan menuju halaman Persetujuan
    await expect(dialog.getByRole("button", { name: MARK_LABEL })).toHaveCount(0);  // tombol tandai tidak ada
    await expect(dialog.getByRole("button", { name: RERUN_LABEL })).toHaveCount(0);  // tombol jalankan ulang tidak ada
    expect(backend.apiCalls.filter((c) => c.method === "POST")).toEqual([]);  // tidak ada permintaan POST sama sekali
  });

  // Log ekstensi tanpa id antrean: pertanyaan yang bisa dijawab tetap dihitung.
  test("log ekstensi tanpa queue_job_id: pertanyaan yang bisa dijawab dihitung, kolom rahasia tidak", async ({ app, backend }) => {
    seed(backend, extensionQuestionsLog(APPROVAL_ID));  // log ekstensi dengan pertanyaan
    const dialog = await openDetail(app);  // buka jendela detail

    const link = dialog.getByTestId("agent-questions-link");  // tautan pertanyaan agen
    await expect(link).toContainText("Agen butuh jawabanmu untuk 2 pertanyaan");  // teks jumlah pertanyaan
    await expect(link.getByRole("link", { name: "Persetujuan" })).toHaveAttribute("href", "/approvals");  // tautan menuju Persetujuan
    await expect(dialog.getByRole("button", { name: RERUN_LABEL })).toHaveCount(0);  // tombol jalankan ulang tidak ada
    expect(backend.apiCalls.filter((c) => c.method === "POST")).toEqual([]);  // tidak ada permintaan POST
  });

  // Agen menunggu kode keamanan: tautan ke Persetujuan tanpa tombol aksi.
  test("agen menunggu kode keamanan: tautan ke Persetujuan, tanpa tombol aksi", async ({ app, backend }) => {
    seed(backend, awaitingCodeLog("queue-1", APPROVAL_ID));  // log menunggu kode
    const dialog = await openDetail(app);  // buka jendela detail

    await expect(dialog.getByTestId("agent-code-link")).toContainText("Agen menunggu kode keamanan");  // tautan kode agen
    await expect(dialog.getByRole("button", { name: MARK_LABEL })).toHaveCount(0);  // tombol tandai tidak ada
    await expect(dialog.getByRole("button", { name: RERUN_LABEL })).toHaveCount(0);  // tombol jalankan ulang tidak ada
    await expect(dialog.getByLabel("Kode dari email")).toHaveCount(0);  // kolom kode tidak ditampilkan di sini
  });

  // Kirim sebelumnya belum terkonfirmasi: peringatan tanpa tombol aksi.
  test("kirim sebelumnya belum terkonfirmasi (prior_unverified): peringatan cek dulu, tanpa tombol tandai atau coba lagi", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "prior_unverified"));  // log berhenti karena kirim sebelumnya belum terkonfirmasi
    const dialog = await openDetail(app);  // buka jendela detail

    await expect(dialog.getByTestId("agent-outcome")).toContainText("Perlu dicek: kirim sebelumnya belum terkonfirmasi");  // hasil agen memuat perlu dicek
    await expect(dialog.getByRole("button", { name: MARK_LABEL })).toHaveCount(0);  // tombol tandai tidak ada
    await expect(dialog.getByRole("button", { name: RERUN_LABEL })).toHaveCount(0);  // tombol jalankan ulang tidak ada
  });

  // Kode tidak dimasukkan tepat waktu: hasil dijelaskan, tombol tidak ditawarkan.
  test("kode tidak dimasukkan tepat waktu: hasilnya dijelaskan, tombol jalankan ulang ada di halaman Persetujuan", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, null, { reason: "code_timeout" }));  // log berhenti karena kode tidak dimasukkan
    const dialog = await openDetail(app);  // buka jendela detail

    await expect(dialog.getByTestId("agent-outcome")).toContainText("Perlu dicek: kode tidak dimasukkan");  // hasil agen memuat perlu dicek
    await expect(dialog.getByRole("button", { name: MARK_LABEL })).toHaveCount(0);  // tombol tandai tidak ada
    await expect(dialog.getByRole("button", { name: RERUN_LABEL })).toHaveCount(0);  // tombol jalankan ulang tidak ada
  });

  // Kode tidak sampai ke agen: kartu pindah ke kolom Perlu tindak lanjut.
  test("kode keamanan tidak sampai ke agen: kartu Perlu dicek di kolom Perlu tindak lanjut, status tetap ready, langkah email-portal-kirim sendiri", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, null, { reason: "code_timeout" }));  // log berhenti karena kode tidak sampai
    await app.goto("/applications");  // buka halaman Lamaran

    // Papan: kartu pindah tampilan ke Perlu tindak lanjut dengan lencana Perlu dicek; Siap dikirim kosong.
    const followUp = app.getByRole("group", { name: "Kolom Perlu tindak lanjut, 1 lamaran" });  // kolom Perlu tindak lanjut
    await expect(followUp).toBeVisible();  // kolom tampil
    await expect(followUp.getByTestId("needs-check-badge")).toContainText("Perlu dicek");  // lencana perlu dicek tampil
    await expect(followUp.getByText("Backend Engineer")).toBeVisible();  // kartu lowongan ada di kolom itu
    await expect(app.getByRole("group", { name: "Kolom Siap dikirim, 0 lamaran" })).toBeVisible();  // kolom Siap dikirim kosong

    // Jendela detail: langkah berikutnya jelas, tautan formulir aman, dan tidak ada tombol Sudah terkirim.
    await followUp.getByRole("button", { name: "Lihat detail", exact: true }).click();  // buka detail dari kolom itu
    const dialog = app.getByRole("dialog");  // ambil dialog
    const panel = dialog.getByTestId("needs-check-panel");  // panel perlu dicek
    await expect(panel).toContainText("Perlu dicek: kode keamanan dari situs lowongan");  // judul panel memuat kode keamanan
    await expect(panel.getByRole("listitem")).toHaveCount(3);  // tiga langkah di daftar
    await expect(panel.getByRole("listitem").nth(0)).toContainText("Buka emailmu");  // langkah pertama
    await expect(panel.getByRole("listitem").nth(1)).toContainText("masukkan kodenya di halaman situs");  // langkah kedua
    const open = panel.getByRole("link", { name: "Buka formulir lowongan" });  // tautan formulir lowongan
    await expect(open).toHaveAttribute("href", FORM_URL);  // tautan menuju alamat formulir
    await expect(open).toHaveAttribute("target", "_blank");  // tautan terbuka di tab baru
    await expect(open).toHaveAttribute("rel", /noopener/);  // tautan tanpa membocorkan jendela asal
    await expect(panel.getByRole("link", { name: "Buka Persetujuan" })).toHaveAttribute("href", "/approvals");  // tautan menuju Persetujuan
    await expect(dialog.getByRole("button", { name: MARK_LABEL })).toHaveCount(0);  // tombol tandai tidak ada
    // Status asli tetap Siap dikirim: "Perlu tindak lanjut" tidak bisa dipilih untuk kartu ini dan tidak dihitung terkirim.
    const statusSelect = dialog.getByLabel("Ubah status");  // pilihan ubah status
    // Playwright tidak membaca atribut disabled pada <option>, jadi atributnya diperiksa langsung.
    await expect(statusSelect.locator("option[value=follow_up]")).toHaveAttribute("disabled", "");  // opsi follow_up tidak bisa dipilih manual
    await expect(statusSelect).toHaveValue("ready");  // status asli tetap siap dikirim
    expect(backend.apiCalls.filter((c) => c.method === "POST")).toEqual([]);  // tidak ada permintaan POST
  });

  // Draf yang sudah menunggu persetujuan baru: hanya tautan Buka Persetujuan.
  test("draf yang sudah menunggu persetujuan: hanya tautan Buka Persetujuan, tanpa panel kirim sendiri", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "not_allowed"));  // log berhenti karena situs belum diizinkan
    backend.state.pending = [approval("apr-2", { application_id: APP_ID, job_id: JOB_ID })];  // persetujuan baru yang menunggu untuk lamaran yang sama
    const dialog = await openDetail(app);  // buka jendela detail

    await expect(dialog.getByRole("link", { name: "Buka Persetujuan" })).toHaveAttribute("href", "/approvals");  // tautan Buka Persetujuan tampil
    await expect(dialog.getByRole("region", { name: "Kirim sendiri di situs lowongan" })).toHaveCount(0);  // panel kirim sendiri tidak tampil
    // Masa berlaku persetujuan di server 24 jam (APPROVAL_TTL_MS); teks tidak boleh lagi menulis "1 jam" (temuan Gemini 26 November 2026).
    await expect(dialog.getByText(/berlaku 24 jam/)).toBeVisible();  // masa berlaku 24 jam tampil
    await expect(dialog.getByText(/berlaku 1 jam/)).toHaveCount(0);  // teks 1 jam tidak muncul
  });

  // Percobaan agen yang lebih tua daripada lamarannya diabaikan.
  test("percobaan agen lebih tua daripada lamarannya diabaikan: tidak ada panel kirim sendiri", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "not_allowed", {}, { created_at: isoAgo(120 * 60_000) }));  // log lama dengan waktu sebelum lamaran
    const dialog = await openDetail(app);  // buka jendela detail

    await expect(dialog.getByRole("region", { name: "Kirim sendiri di situs lowongan" })).toHaveCount(0);  // panel kirim sendiri tidak tampil
    await expect(dialog.getByText(/Draf ini ditandai siap dikirim/)).toBeVisible();  // teks draf siap dikirim tampil
  });
});

// Antrean Agen untuk email yang tidak dikirim pada mode uji.
test.describe("Lamaran: Antrean Agen untuk email yang tidak dikirim (mode uji)", () => {
  // Tugas email_apply yang selesai dengan log skipped tampil Belum dikirim.
  test("tugas email_apply selesai dengan log skipped tampil Belum dikirim (mode uji), bukan Selesai", async ({ app, backend }) => {
    backend.state.applications = [applicationRow("app-m", "job-m", { jobs: jobRow("job-m", { title: "Staf Admin", company: "PT Surat" }) })];  // lamaran untuk lowongan surel
    backend.state.queue = [  // antrean berisi satu tugas
      {  // tugas email
        id: "queue-mail",  // id antrean
        job_type: "email_apply",  // jenis tugas surel
        status: "completed",  // status selesai
        error_message: null,  // tanpa galat
        created_at: new Date(Date.now() - 120_000).toISOString(),  // dibuat dua menit lalu
        completed_at: new Date(Date.now() - 60_000).toISOString(),  // selesai satu menit lalu
        payload: { job_id: "job-m", approval_request_id: "apr-m" },  // payload menunjuk lowongan dan persetujuan
      },
    ];
    backend.state.logs = [  // log berisi satu entri
      {  // entri log
        action: "email_apply",  // aksi surel
        status: "skipped",  // status dilewati
        job_id: "job-m",  // lowongan terkait
        created_at: new Date(Date.now() - 60_000).toISOString(),  // waktu satu menit lalu
        details: { to: "hrd@perusahaan.test", approval_request_id: "apr-m", reason: "real_submit_off" },  // rincian alamat tujuan dan persetujuan
      },
    ];
    await app.goto("/applications");  // buka halaman Lamaran
    const panel = app.getByRole("region", { name: "Antrean Agen" });  // panel Antrean Agen
    await expect(panel.getByText("Belum dikirim (mode uji)")).toBeVisible();  // teks Belum dikirim tampil
    await expect(panel.getByText("Selesai", { exact: true })).toHaveCount(0);  // teks Selesai tidak tampil
    await expect(panel.getByText(/tidak dikirim ke rekruter/)).toBeVisible();  // teks tidak dikirim ke rekruter tampil
  });
});

// ---- percobaan agen lama pada lamaran yang terkirim lewat jalur lain (kasus GoToGroup, 26 November 2026) ----------

const MINUTE = 60_000;  // satu menit dalam milidetik
const TEN_FIELDS = Array.from({ length: 10 }, (_, i) => ({ label: `Isian ${i + 1}`, kind: "text", value: `Nilai ${i + 1}` }));  // sepuluh isian contoh

/** Lamaran terkirim (kolom Terkirim) dengan satu log percobaan agen terbaru; persetujuannya masih berlaku. */
// Menyiapkan lamaran berstatus terkirim dengan satu log percobaan agen.
function seedSent(backend: MockBackend, log: Record<string, any>) {
  seed(backend, log);  // siapkan data dasar
  backend.state.applications = [  // ganti lamaran menjadi terkirim
    applicationRow(APP_ID, JOB_ID, {  // lamaran terkirim
      status: "submitted",  // status terkirim
      submitted_at: isoAgo(10 * MINUTE),  // dikirim sepuluh menit lalu
      jobs: jobRow(JOB_ID, { title: "Backend Engineer", company: "PT Contoh", external_url: FORM_URL }),  // data lowongan
    }),
  ];
}

// Percobaan agen lama pada lamaran yang terkirim lewat jalur lain.
test.describe("Lamaran: percobaan agen lama pada lamaran terkirim lewat jalur lain", () => {
  // Terkirim lewat email: percobaan ekstensi lama tidak dibaca sebagai bukti kirim.
  test("GoToGroup: terkirim lewat email, percobaan ekstensi berhenti sebelum kirim -> 'Percobaan agen sebelumnya (tidak dikirim)', isian di balik toggle", async ({ app, backend }) => {
    seedSent(backend, extensionLog(APPROVAL_ID, "incomplete", { reason: "partly_filled", fields_filled: 10, filled_fields: TEN_FIELDS }, { created_at: isoAgo(30 * MINUTE), job_id: JOB_ID }));  // log percobaan ekstensi yang berhenti
    // Email terkirim sesudah percobaan itu (log email_apply, bukan log apply).
    backend.state.logs.push({ action: "email_apply", status: "success", job_id: JOB_ID, created_at: isoAgo(10 * MINUTE), details: { approval_request_id: APPROVAL_ID, to: "hrd@perusahaan.test" } });  // log email terkirim sesudah percobaan itu
    const dialog = await openDetail(app);  // buka jendela detail

    const proof = dialog.getByTestId("agent-proof");  // bagian bukti agen
    await expect(proof.getByRole("heading", { name: "Percobaan agen sebelumnya (tidak dikirim)" })).toBeVisible();  // judul percobaan agen sebelumnya
    await expect(proof.getByTestId("agent-proof-stale")).toContainText("tidak berlaku lagi");  // penjelasan percobaan lama
    // Tidak ada yang terbaca sebagai bukti kirim oleh agen.
    await expect(dialog.getByText("Bukti dari agen")).toHaveCount(0);  // teks bukti dari agen tidak ada
    await expect(dialog.getByText("Bukti pengiriman")).toHaveCount(0);  // teks bukti pengiriman tidak ada
    await expect(proof.getByText("Isian 1", { exact: true })).toBeHidden();  // isian tersembunyi sebelum dibuka

    // Isian tersedia bila pengguna membuka toggle, dan berlabel percobaan lama.
    await proof.getByText("Lihat catatan percobaan lama").click();  // buka catatan percobaan lama
    await expect(proof.getByText("Catatan percobaan lama", { exact: true })).toBeVisible();  // label catatan percobaan lama tampil
    await proof.getByText("Isian percobaan lama (10)").click();  // buka daftar isian lama
    await expect(proof.getByText("Isian 10", { exact: true })).toBeVisible();  // isian terakhir terlihat
    await expect(dialog.getByText("Isian yang diisi agen")).toHaveCount(0);  // label isian agen biasa tidak ada

    // Hanya membaca: membuka jendela tidak memanggil aksi apa pun.
    expect(backend.apiCalls.filter((c) => c.method === "POST")).toEqual([]);  // tidak ada permintaan POST
  });

  // Percobaan agen yang memang mengirim tetap tampil sebagai bukti pengiriman.
  test("percobaan agen yang memang mengirim tetap 'Bukti pengiriman' tanpa label percobaan lama", async ({ app, backend }) => {
    seedSent(backend, applyLog("queue-1", APPROVAL_ID, "success", { submit_clicked: true, confirmation_detected: true, filled_fields: TEN_FIELDS }, { job_id: JOB_ID }));  // log agen berhasil kirim
    const dialog = await openDetail(app);  // buka jendela detail

    const proof = dialog.getByTestId("agent-proof");  // bagian bukti agen
    await expect(proof.getByRole("heading", { name: "Bukti pengiriman" })).toBeVisible();  // judul bukti pengiriman
    await expect(dialog.getByTestId("agent-proof-stale")).toHaveCount(0);  // tanda percobaan lama tidak ada
    await expect(dialog.getByText("Percobaan agen sebelumnya")).toHaveCount(0);  // teks percobaan sebelumnya tidak ada
  });

  // Lamaran belum terkirim dengan persetujuan berlaku: percobaan agen tidak ditandai lama.
  test("lamaran belum terkirim dengan persetujuan berlaku: percobaan agen terbaru tetap 'Bukti dari agen'", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "not_allowed"));  // log berhenti karena situs belum diizinkan
    const dialog = await openDetail(app);  // buka jendela detail

    await expect(dialog.getByTestId("agent-proof").getByRole("heading", { name: "Bukti dari agen" })).toBeVisible();  // judul bukti tidak memakai label percobaan lama
    await expect(dialog.getByText("Percobaan agen sebelumnya")).toHaveCount(0);  // teks percobaan sebelumnya tidak ada
  });

  // Persetujuan sudah kedaluwarsa: percobaan yang berhenti ditandai lama.
  test("persetujuan percobaan sudah kedaluwarsa: percobaan yang berhenti sebelum kirim diberi label percobaan sebelumnya", async ({ app, backend }) => {
    seed(backend, stoppedLog("queue-1", APPROVAL_ID, "not_allowed"));  // log berhenti karena situs belum diizinkan
    backend.state.history = [approvedApproval(APPROVAL_ID, { job_id: JOB_ID, application_id: APP_ID, expires_at: isoAgo(2 * 3600_000) })];  // riwayat persetujuan sudah lewat masa berlaku
    const dialog = await openDetail(app);  // buka jendela detail

    const proof = dialog.getByTestId("agent-proof");  // bagian bukti agen
    await expect(proof.getByRole("heading", { name: "Percobaan agen sebelumnya (tidak dikirim)" })).toBeVisible();  // judul percobaan agen sebelumnya
    await expect(proof.getByTestId("agent-proof-stale")).toContainText("kedaluwarsa atau ditutup");  // tanda percobaan lama menyebut kedaluwarsa
    await expect(dialog.getByText("Bukti dari agen")).toHaveCount(0);  // teks bukti dari agen tidak ada
  });
});

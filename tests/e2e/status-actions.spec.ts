// Spec e2e Playwright untuk aturan tidak ada status buntu: setiap status di halaman Persetujuan, Lamaran Saya, dan banner Beranda punya sedikitnya satu tindakan (Sudah terkirim, Belum terkirim ulangi, Tutup, dan tindakan lain).
// Hanya jaringan yang dipalsukan lewat MockBackend (backend dan Supabase palsu), sedangkan kode aplikasi berjalan sungguhan. Browser tidak boleh menulis langsung ke tabel, jadi backend.restWrites harus tetap kosong.
// Padanan Laravel: Laravel Dusk dengan Http::fake(). getByTestId mencari elemen dari atribut data-testid, dan expect.poll mengulang pengecekan sampai nilainya cocok.
import type { Locator, Page } from "@playwright/test"; // tipe Playwright untuk elemen dan halaman
import { expect, test } from "./helpers/test"; // expect dan test dari helper proyek yang sudah memasang fixture app dan backend palsu
import type { MockBackend } from "./helpers/mockBackend"; // tipe backend palsu
import { // pembuat data contoh untuk antrean, log, persetujuan, dan lowongan
  applicationRow,
  applyLog,
  approvedApproval,
  approval,
  isoAgo,
  jobRow,
  queueRow,
  questionsLog,
  stoppedLog,
} from "./helpers/fixtures";

/**
 * Tidak ada status buntu (keputusan Hans, 26 November 2026): setiap status yang tampil di Persetujuan, Lamaran Saya,
 * dan banner Beranda punya sedikitnya satu tindakan. Daftar statusnya ada di docs/status-actions.md dan di
 * STAGE_ACTIONS (src/lib/outcomeActions.ts). Kode aplikasi asli yang berjalan; backend dan Supabase dipalsukan.
 *
 * Tiga tindakan untuk hasil yang tidak pasti (kirim belum terkonfirmasi, kode tidak sampai, kedaluwarsa tanpa bukti):
 *   Sudah terkirim            POST /api/approvals/:id/mark-sent  (konfirmasi pengguna, bukan konfirmasi sistem)
 *   Belum terkirim, ulangi    POST /api/approvals/:id/not-sent   (persetujuan baru)
 *   Tutup                     POST /api/approvals/:id/close
 * Semua tulis ke approval_requests, application_logs, dan automation_queue lewat backend; browser tidak menulis langsung.
 */

const DAY = 24 * 3600_000; // satu hari dalam milidetik
const HOUR = 3600_000; // satu jam dalam milidetik

/** Kartu persetujuan berdasarkan judulnya (pola yang sama dengan approvals.spec.ts). */
const cardOf = (app: Page, title: string): Locator => // pencari kartu persetujuan dari judulnya
  app.getByRole("heading", { name: title }).locator("xpath=ancestor::div[contains(@class,'group')][1]"); // naik dari judul ke pembungkus kartu

/** Binance: disetujui 23 November, masa berlaku habis, agen menekan kirim tetapi halaman konfirmasi tidak terbaca. */
function seedBinance(backend: MockBackend, id = "apr-bin") { // data contoh: lamaran yang kedaluwarsa dan kirimnya belum terkonfirmasi
  backend.state.history = [ // riwayat persetujuan
    approvedApproval(id, {
      job_title: "Operations Analyst",
      company: "Binance",
      created_at: isoAgo(3 * DAY),
      reviewed_at: isoAgo(3 * DAY),
      expires_at: isoAgo(2 * DAY),
    }),
  ];
  backend.state.jobs = [jobRow(`job-${id}`, { external_url: "https://jobs.example.test/binance" })]; // lowongan terkait
  backend.state.queue = [queueRow("queue-bin", id, "completed", { created_at: isoAgo(3 * DAY) })]; // antrean tugas yang sudah selesai
  backend.state.logs = [applyLog("queue-bin", id, "submit_unverified", {}, { created_at: isoAgo(3 * DAY) })]; // log percobaan agen: kirim belum terkonfirmasi
}

// Kelompok tes untuk hasil yang tidak pasti: kirim belum terkonfirmasi, kode tidak sampai, dan kedaluwarsa tanpa bukti.
test.describe("Persetujuan: tiga tindakan untuk hasil yang tidak pasti", () => {
  // Kartu tetap di Menunggu dan menawarkan tiga tindakan, bukan kartu mati.
  test("Binance (kirim belum terkonfirmasi, kedaluwarsa): tetap di Menunggu dan menawarkan tiga tindakan, bukan kartu mati", async ({ app, backend }) => {
    seedBinance(backend); // isi data contoh
    await app.goto("/approvals"); // buka halaman Persetujuan

    const card = cardOf(app, "Operations Analyst"); // kartu yang diuji
    await expect(card.getByText("Perlu dicek, kirim belum terkonfirmasi")).toBeVisible(); // status perlu dicek tampil
    await expect(card.getByTestId("outcome-intro")).toBeVisible(); // pengantar hasil tampil
    await expect(card.getByTestId("action-confirm_sent")).toHaveText(/Sudah terkirim/); // tombol Sudah terkirim
    await expect(card.getByTestId("action-retry_fresh")).toHaveText(/Belum terkirim, ulangi/); // tombol Belum terkirim, ulangi
    await expect(card.getByTestId("action-close")).toHaveText(/Tutup/); // tombol Tutup
    await expect(card.getByTestId("action-open_form")).toHaveAttribute("href", "https://jobs.example.test/binance"); // tautan Buka formulir

    // Membuka layar tidak menjalankan tindakan apa pun.
    expect(backend.apiCalls.filter((c) => c.method === "POST" && !c.path.endsWith("/claim-statuses"))).toEqual([]); // membuka layar tidak memanggil POST apa pun
  });

  // Sudah terkirim: satu konfirmasi, satu POST mark-sent, dan kartu pindah ke Riwayat sebagai dikonfirmasi pengguna.
  test("Sudah terkirim: satu konfirmasi, POST mark-sent sekali, kartu pindah ke Riwayat sebagai dikonfirmasi pengguna", async ({ app, backend }) => {
    seedBinance(backend);
    await app.goto("/approvals");
    const card = cardOf(app, "Operations Analyst");

    await card.getByTestId("action-confirm_sent").click(); // klik Sudah terkirim
    // Belum ada panggilan sebelum pengguna menjawab konfirmasi.
    await expect(card.getByTestId("outcome-confirm")).toBeVisible(); // kotak konfirmasi tampil
    expect(backend.callsTo("POST", "/api/approvals/apr-bin/mark-sent")).toHaveLength(0); // belum ada panggilan sebelum pengguna menjawab
    await card.getByTestId("outcome-confirm-yes").click(); // pengguna menjawab ya

    await expect(app.getByRole("heading", { name: "Semua sudah diperiksa" })).toBeVisible(); // halaman bersih dari kartu menunggu
    expect(backend.callsTo("POST", "/api/approvals/apr-bin/mark-sent")).toHaveLength(1); // tepat satu POST mark-sent
    expect(backend.restWrites).toEqual([]); // tidak ada tulis langsung ke tabel

    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka tab Riwayat
    const sent = cardOf(app, "Operations Analyst"); // kartu yang sama di Riwayat
    // Lencana halaman dan label kartu agen sama-sama menyebut siapa yang mengonfirmasi.
    await expect(sent.getByText("Terkirim (dikonfirmasi kamu)").first()).toBeVisible(); // label menyebut pengguna yang mengonfirmasi
    await expect(sent.getByTestId("action-view_application")).toBeVisible(); // tombol lihat lamaran
  });

  // Batal di konfirmasi tidak memanggil backend.
  test("Batal di konfirmasi tidak memanggil backend", async ({ app, backend }) => {
    seedBinance(backend);
    await app.goto("/approvals");
    const card = cardOf(app, "Operations Analyst");

    await card.getByTestId("action-retry_fresh").click(); // klik Belum terkirim, ulangi
    await expect(card.getByTestId("outcome-confirm")).toBeVisible(); // kotak konfirmasi tampil
    await card.getByTestId("outcome-confirm-cancel").click(); // pengguna membatalkan
    await expect(card.getByTestId("outcome-confirm")).toHaveCount(0); // kotak konfirmasi hilang
    await expect(card.getByTestId("action-retry_fresh")).toBeVisible(); // tombol tetap ada
    expect(backend.apiCalls.filter((c) => c.method === "POST" && !c.path.endsWith("/claim-statuses"))).toEqual([]); // tidak ada POST
  });

  // Belum terkirim, ulangi: satu POST not-sent, persetujuan lama diganti, dan persetujuan baru menunggu keputusan.
  test("Belum terkirim, ulangi: POST not-sent sekali, persetujuan lama Diganti, persetujuan baru menunggu keputusan", async ({ app, backend }) => {
    seedBinance(backend);
    await app.goto("/approvals");
    const card = cardOf(app, "Operations Analyst");

    await card.getByTestId("action-retry_fresh").click(); // klik tombol
    await card.getByTestId("outcome-confirm-yes").click(); // konfirmasi ya

    // Persetujuan baru ada di Menunggu dengan tombol Periksa; yang lama pindah ke Riwayat.
    await expect(app.getByRole("button", { name: /Periksa/ })).toHaveCount(1); // persetujuan baru ada di Menunggu dengan tombol Periksa
    expect(backend.callsTo("POST", "/api/approvals/apr-bin/not-sent")).toHaveLength(1); // tepat satu POST not-sent
    expect(backend.restWrites).toEqual([]);
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka Riwayat
    await expect(cardOf(app, "Operations Analyst").getByText("Diganti persetujuan baru")).toBeVisible(); // yang lama berstatus Diganti
  });

  // Tutup: tanpa konfirmasi tambahan, satu POST close, dan kartu pindah ke Riwayat sebagai Ditutup yang bisa diajukan lagi.
  test("Tutup: tanpa konfirmasi tambahan, POST close sekali, kartu pindah ke Riwayat sebagai Ditutup dan bisa diajukan lagi", async ({ app, backend }) => {
    seedBinance(backend);
    await app.goto("/approvals");

    await cardOf(app, "Operations Analyst").getByTestId("action-close").click(); // klik Tutup
    await expect(app.getByRole("heading", { name: "Semua sudah diperiksa" })).toBeVisible(); // halaman bersih
    expect(backend.callsTo("POST", "/api/approvals/apr-bin/close")).toHaveLength(1); // tepat satu POST close
    expect(backend.callsTo("POST", "/api/approvals/apr-bin/mark-sent")).toHaveLength(0); // tidak ada mark-sent
    expect(backend.restWrites).toEqual([]); // tidak ada tulis langsung

    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka Riwayat
    const closed = cardOf(app, "Operations Analyst");
    await expect(closed.getByText("Ditutup", { exact: true }).first()).toBeVisible(); // status Ditutup
    await expect(closed.getByTestId("action-reapply")).toBeVisible(); // tombol Ajukan lagi
  });

  // Galat dari backend (409 already_sent) ditampilkan jujur, dan kartu tidak diam.
  test("galat dari backend (409 already_sent) ditampilkan jujur, kartu tidak diam", async ({ app, backend }) => {
    seedBinance(backend);
    backend.override("POST /api/approvals/apr-bin/mark-sent", { status: 409, body: { error: "Agent already confirmed sending", code: "already_sent" } }); // backend palsu menjawab 409
    await app.goto("/approvals");
    const card = cardOf(app, "Operations Analyst");

    await card.getByTestId("action-confirm_sent").click(); // klik Sudah terkirim
    await card.getByTestId("outcome-confirm-yes").click(); // konfirmasi ya
    // Sudah dikonfirmasi agen di tempat lain: halaman memuat ulang datanya dan pengguna melihat hasil sebenarnya.
    await expect.poll(() => backend.callsTo("POST", "/api/approvals/apr-bin/mark-sent").length).toBe(1); // tunggu sampai satu panggilan tercatat
    await expect(app.getByRole("heading", { name: "Operations Analyst" })).toBeVisible(); // halaman memuat ulang dan kartu tetap tampil
  });

  // Kode tidak dimasukkan tepat waktu: tiga tindakan di samping Jalankan agen lagi.
  test("kode tidak dimasukkan tepat waktu (code_timeout): tiga tindakan di samping Jalankan agen lagi", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-t", { job_title: "Kode Terlambat" })]; // persetujuan disetujui
    backend.state.queue = [queueRow("queue-t", "apr-t", "completed")]; // tugas selesai
    backend.state.logs = [stoppedLog("queue-t", "apr-t", null, { reason: "code_timeout" })]; // log berhenti karena kode tidak dimasukkan
    await app.goto("/approvals"); // buka halaman Persetujuan

    const card = cardOf(app, "Kode Terlambat");
    await expect(card.getByText("Perlu dicek: kode tidak dimasukkan")).toBeVisible(); // teks perlu dicek karena kode
    await expect(card.getByTestId("action-confirm_sent")).toBeVisible(); // tombol Sudah terkirim
    await expect(card.getByTestId("action-retry_fresh")).toBeVisible(); // tombol Belum terkirim, ulangi
    await expect(card.getByTestId("action-close")).toBeVisible(); // tombol Tutup
    await expect(card.getByRole("button", { name: "Jalankan agen lagi" })).toBeVisible(); // tombol Jalankan agen lagi
  });

  // Disetujui, masa berlaku habis, tanpa tugas agen: Riwayat dengan penjelasan dan tiga tindakan.
  test("disetujui, masa berlaku habis, tanpa tugas agen: Riwayat dengan penjelasan dan tiga tindakan", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-old", { job_title: "Tanpa Tugas", platform: "web", expires_at: isoAgo(2 * HOUR) })]; // persetujuan kedaluwarsa tanpa tugas
    backend.state.jobs = [jobRow("job-apr-old", { platform_source: "web", external_url: "https://karier.example.test/old" })]; // lowongan terkait
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByRole("heading", { name: "Semua sudah diperiksa" })).toBeVisible(); // tab Menunggu bersih
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka Riwayat
    const card = cardOf(app, "Tanpa Tugas"); // kartu yang diuji
    await expect(card.getByText("Kedaluwarsa, belum terkirim")).toBeVisible(); // teks kedaluwarsa belum terkirim
    await expect(card.getByTestId("action-confirm_sent")).toBeVisible(); // tombol Sudah terkirim
    await expect(card.getByTestId("action-retry_fresh")).toBeVisible(); // tombol Belum terkirim, ulangi
    await expect(card.getByTestId("action-close")).toBeVisible(); // tombol Tutup
    await expect(card.getByTestId("action-open_form")).toHaveAttribute("href", "https://karier.example.test/old"); // tautan formulir
    // Penjelasan kenapa kartu ini ada di Riwayat, jujur bahwa Applify tidak punya bukti terkirim.
    await expect(card.getByTestId("outcome-intro")).toContainText("tidak punya bukti"); // pengantar jujur bahwa tidak ada bukti terkirim
  });

  // Kedaluwarsa yang tidak pernah disetujui: penjelasan dan Ajukan lagi, tanpa tombol konfirmasi.
  test("Kedaluwarsa yang tidak pernah disetujui: penjelasan dan Ajukan lagi, tanpa tombol konfirmasi", async ({ app, backend }) => {
    backend.state.history = [approval("apr-x", { job_title: "Tidak Pernah Disetujui", status: "expired", expires_at: isoAgo(HOUR) })]; // persetujuan kedaluwarsa tanpa pernah disetujui
    await app.goto("/approvals"); // buka halaman Persetujuan
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka Riwayat

    const card = cardOf(app, "Tidak Pernah Disetujui");
    await expect(card.getByTestId("status-explanation")).toBeVisible(); // penjelasan status
    await expect(card.getByTestId("action-reapply")).toBeVisible(); // tombol Ajukan lagi
    await expect(card.getByTestId("action-confirm_sent")).toHaveCount(0); // tanpa tombol Sudah terkirim
    await expect(card.getByTestId("action-close")).toHaveCount(0); // tanpa tombol Tutup
  });

  // GoToGroup: email terkirim dan percobaan agen lama yang berhenti, jadi kartu Terkirim tanpa teks lama tentang agen berhenti.
  test("GoToGroup: email terkirim dan percobaan agen lama yang berhenti: Terkirim tanpa teks lama 'berhenti sebelum kirim' atau 'butuh jawabanmu'", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-g", { job_title: "Staf Operasional", company: "GoToGroup", expires_at: isoAgo(HOUR) })]; // persetujuan dengan agen lama
    backend.state.queue = [queueRow("queue-g", "apr-g", "completed", { created_at: isoAgo(2 * DAY) })]; // antrean agen lama
    backend.state.logs = [ // log: percobaan lama dan email sukses
      questionsLog("queue-g", "apr-g", {}), // log percobaan lama dengan pertanyaan
      {
        action: "email_apply", // log email sukses
        status: "success",
        job_id: "job-apr-g",
        created_at: isoAgo(30 * 60_000),
        details: { approval_request_id: "apr-g", to: "hrd@gotogroup.test" },
      },
    ];
    backend.state.logs[0].created_at = isoAgo(2 * DAY); // log lama diberi waktu dua hari lalu
    await app.goto("/approvals"); // buka halaman Persetujuan

    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka Riwayat
    const card = cardOf(app, "Staf Operasional"); // kartu yang diuji
    await expect(card.getByText("Terkirim", { exact: true })).toBeVisible(); // status Terkirim
    await expect(card.getByText(/Agen butuh jawabanmu/)).toHaveCount(0); // teks pertanyaan agen hilang
    await expect(card.getByText(/Agen berhenti sebelum kirim/)).toHaveCount(0); // teks berhenti sebelum kirim hilang
    // Yang tampil hanya catatan bahwa percobaan lama tidak berlaku lagi.
    await expect(card.getByText(/tidak berlaku lagi/)).toBeVisible(); // catatan percobaan lama tidak berlaku
    await expect(card.getByTestId("action-view_application")).toBeVisible(); // tombol lihat lamaran
  });

  // Klaim ditutup dan diganti: Ditutup dan Diganti persetujuan baru masing-masing punya tindakan.
  test("klaim ditutup dan diganti: Ditutup dan Diganti persetujuan baru masing-masing punya tindakan", async ({ app, backend }) => {
    backend.state.history = [ // dua persetujuan
      approvedApproval("apr-c", { job_title: "Sudah Ditutup" }),
      approvedApproval("apr-r", { job_title: "Sudah Diganti" }),
    ];
    backend.state.claims = { // klaim status per persetujuan
      "apr-c": { approvalId: "apr-c", state: "closed", channel: null },
      "apr-r": { approvalId: "apr-r", state: "abandoned", channel: null },
    };
    await app.goto("/approvals"); // buka halaman Persetujuan
    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka Riwayat

    await expect(cardOf(app, "Sudah Ditutup").getByText("Ditutup", { exact: true }).first()).toBeVisible(); // status Ditutup
    await expect(cardOf(app, "Sudah Ditutup").getByTestId("action-reapply")).toBeVisible(); // tombol Ajukan lagi
    await expect(cardOf(app, "Sudah Diganti").getByText("Diganti persetujuan baru")).toBeVisible(); // status Diganti
    await expect(cardOf(app, "Sudah Diganti").getByTestId("action-view_new_approval")).toBeVisible(); // tombol lihat persetujuan baru
  });
});

// Penjaga: setiap kartu di kedua tab punya sedikitnya satu tombol atau tautan yang bisa dipakai.
test.describe("Persetujuan: penjaga, setiap kartu punya sedikitnya satu tindakan", () => {
  test("semua status di kedua tab punya tombol atau tautan yang bisa dipakai", async ({ app, backend }) => { // semua status di kedua tab
    const live = (id: string, over: Record<string, unknown> = {}) => approvedApproval(id, { job_title: `Judul ${id}`, platform: "web", ...over }); // pembuat persetujuan aktif untuk tiap id
    backend.state.pending = [approval("p-review", { job_title: "Judul p-review" })]; // satu persetujuan menunggu tinjauan
    backend.state.history = [ // riwayat berisi semua status lain
      live("g-wait"),
      live("g-run"),
      live("g-ask"),
      live("g-unv", { expires_at: isoAgo(2 * DAY) }),
      live("g-filled"),
      live("g-failed"),
      live("g-sent"),
      live("g-expired", { expires_at: isoAgo(2 * HOUR) }),
      live("g-closed"),
      live("g-replaced"),
      approval("g-rejected", { job_title: "Judul g-rejected", status: "rejected", reviewed_at: isoAgo(HOUR) }),
      approval("g-lapsed", { job_title: "Judul g-lapsed", status: "expired", expires_at: isoAgo(HOUR) }),
    ];
    backend.state.jobs = ["g-wait", "g-run", "g-ask", "g-unv", "g-filled", "g-failed", "g-sent", "g-expired", "g-closed", "g-replaced"].map((id) => // lowongan untuk tiap persetujuan
      jobRow(`job-${id}`, { platform_source: "web", external_url: `https://karier.example.test/${id}` }),
    );
    backend.state.queue = [ // antrean untuk status yang punya tugas
      queueRow("q-run", "g-run", "processing"),
      queueRow("q-ask", "g-ask", "completed"),
      queueRow("q-unv", "g-unv", "completed"),
      queueRow("q-filled", "g-filled", "completed"),
      queueRow("q-failed", "g-failed", "failed", { error_message: "Timeout membuka formulir" }),
      queueRow("q-sent", "g-sent", "completed"),
    ];
    backend.state.logs = [ // log untuk status yang punya log
      questionsLog("q-ask", "g-ask"),
      applyLog("q-unv", "g-unv", "submit_unverified"),
      stoppedLog("q-filled", "g-filled", "not_allowed"),
      applyLog("q-sent", "g-sent", "success", { submit_clicked: true, confirmation_detected: true }),
    ];
    backend.state.claims = { // klaim ditutup dan diganti
      "g-closed": { approvalId: "g-closed", state: "closed", channel: null },
      "g-replaced": { approvalId: "g-replaced", state: "abandoned", channel: null },
    };
    await app.goto("/approvals"); // buka halaman Persetujuan

    const usable = async (title: string) => { // pemeriksa: kartu tampil dan punya kontrol yang bisa dipakai
      const card = cardOf(app, title); // kartu
      await expect(card, `kartu ${title} tampil`).toBeVisible(); // kartu tampil
      const controls = card.locator("button:not([disabled]), a[href]"); // tombol aktif atau tautan
      expect(await controls.count(), `kartu ${title} punya tombol atau tautan`).toBeGreaterThan(0); // minimal satu kontrol
    };

    for (const id of ["p-review", "g-wait", "g-run", "g-ask", "g-unv", "g-filled", "g-failed"]) await usable(`Judul ${id}`); // tab Menunggu

    await app.getByRole("button", { name: /Riwayat/ }).click(); // buka Riwayat
    for (const id of ["g-sent", "g-expired", "g-closed", "g-replaced", "g-rejected", "g-lapsed"]) await usable(`Judul ${id}`); // tab Riwayat
  });
});

// Kelompok tes untuk halaman Lamaran Saya: status dan teks yang tidak menyesatkan.
test.describe("Lamaran Saya: status dan teks yang tidak menyesatkan", () => {
  const APP_ID = "app-ideku"; // id lamaran contoh
  const JOB_ID = "job-ideku"; // id lowongan contoh
  const APPROVAL_ID = "apr-ideku"; // id persetujuan contoh

  function seedApplication(backend: MockBackend, approvalOver: Record<string, unknown> = {}) { // pembuat data contoh: lamaran dan persetujuan
    backend.state.applications = [ // lamaran dengan lowongan
      applicationRow(APP_ID, JOB_ID, { jobs: jobRow(JOB_ID, { title: "Staf IDEKU", company: "IDEKU", external_url: "https://jobs.example.test/ideku" }) }),
    ];
    backend.state.approvalDetail[APPROVAL_ID] = approval(APPROVAL_ID, { cover_letter: "Surat untuk IDEKU." }); // detail persetujuan
    backend.state.history = [approvedApproval(APPROVAL_ID, { job_id: JOB_ID, application_id: APP_ID, ...approvalOver })]; // riwayat persetujuan
  }

  async function openDetail(app: Page) { // pembantu: buka jendela detail lamaran
    await app.goto("/applications"); // buka halaman Lamaran Saya
    await app.getByRole("button", { name: "Lihat detail", exact: true }).first().click(); // klik Lihat detail
    const dialog = app.getByRole("dialog"); // jendela detail
    await expect(dialog.getByRole("heading", { name: "Staf IDEKU" })).toBeVisible(); // judul lowongan tampil
    return dialog; // kembalikan jendela
  }

  // Persetujuan yang kedaluwarsa tidak menautkan ke Persetujuan dan tidak menawarkan jawaban atau kode.
  test("IDEKU: persetujuan kedaluwarsa tidak menautkan ke Persetujuan dan tidak menawarkan jawaban atau kode", async ({ app, backend }) => {
    seedApplication(backend, { expires_at: isoAgo(2 * DAY) }); // persetujuan kedaluwarsa dua hari lalu
    backend.state.logs = [{ ...questionsLog("queue-1", APPROVAL_ID), job_id: JOB_ID }]; // log berisi pertanyaan agen
    const dialog = await openDetail(app); // buka jendela detail

    await expect(dialog.getByTestId("agent-stale-approval")).toBeVisible(); // penanda persetujuan kedaluwarsa
    await expect(dialog.getByTestId("agent-questions-link")).toHaveCount(0); // tanpa tautan pertanyaan
    await expect(dialog.getByRole("link", { name: "Buka Persetujuan" })).toHaveCount(0); // tanpa tautan Buka Persetujuan
    await expect(dialog.getByText(/Agen butuh jawabanmu/)).toHaveCount(0); // tanpa teks agen butuh jawaban
  });

  // Persetujuan yang masih berlaku tetap menautkan pertanyaan ke Persetujuan.
  test("IDEKU: persetujuan yang masih berlaku tetap menautkan pertanyaan ke Persetujuan", async ({ app, backend }) => {
    seedApplication(backend); // persetujuan aktif
    backend.state.logs = [{ ...questionsLog("queue-1", APPROVAL_ID), job_id: JOB_ID }]; // log berisi pertanyaan agen
    const dialog = await openDetail(app); // buka jendela detail

    await expect(dialog.getByTestId("agent-stale-approval")).toHaveCount(0); // tanpa penanda kedaluwarsa
    await expect(dialog.getByTestId("agent-questions-link").getByRole("link", { name: "Persetujuan" })).toHaveAttribute("href", "/approvals"); // tautan ke Persetujuan ada
  });

  // Agen berhenti sebelum kirim: tanpa teks lama tentang pengiriman dimatikan selama uji coba.
  test("agen berhenti sebelum kirim: tanpa teks lama 'selama uji coba, pengiriman dimatikan'", async ({ app, backend }) => {
    seedApplication(backend); // persetujuan aktif
    backend.state.logs = [{ ...stoppedLog("queue-1", APPROVAL_ID, null), job_id: JOB_ID }]; // log agen berhenti
    const dialog = await openDetail(app); // buka jendela detail

    await expect(dialog.getByText(/selama uji coba/i)).toHaveCount(0); // tanpa teks uji coba
    await expect(dialog.getByText(/pengiriman dimatikan/i)).toHaveCount(0); // tanpa teks pengiriman dimatikan
  });

  // Kirim belum terkonfirmasi: jendela detail menawarkan tiga tindakan dan tautan formulir.
  test("kirim belum terkonfirmasi: jendela detail menawarkan tiga tindakan dan tautan formulir", async ({ app, backend }) => {
    seedApplication(backend); // persetujuan aktif
    backend.state.logs = [{ ...applyLog("queue-1", APPROVAL_ID, "submit_unverified"), job_id: JOB_ID }]; // log kirim belum terkonfirmasi
    const dialog = await openDetail(app); // buka jendela detail

    const actions = dialog.getByTestId("status-actions"); // blok tindakan status
    await expect(actions.getByTestId("action-confirm_sent")).toBeVisible(); // tombol Sudah terkirim
    await expect(actions.getByTestId("action-retry_fresh")).toBeVisible(); // tombol Belum terkirim, ulangi
    await expect(actions.getByTestId("action-close")).toBeVisible(); // tombol Tutup
    await expect(actions.getByTestId("action-open_form")).toHaveAttribute("href", "https://jobs.example.test/ideku"); // tautan Buka formulir
  });

  // Lamaran Ditutup tidak memakai bukti pengiriman milik lamaran lain untuk lowongan yang sama.
  test("Datadog: lamaran Ditutup tidak memakai bukti pengiriman milik lamaran lain untuk lowongan yang sama", async ({ app, backend }) => {
    const job = jobRow("job-dd", { title: "Data Engineer", company: "Datadog" }); // satu lowongan untuk dua lamaran
    backend.state.applications = [ // lamaran lama (ditutup) dan lamaran baru (terkirim)
      applicationRow("app-dd-old", "job-dd", { status: "closed", created_at: isoAgo(6 * DAY), updated_at: isoAgo(5 * DAY), jobs: job }),
      applicationRow("app-dd-new", "job-dd", { status: "submitted", submitted_at: isoAgo(HOUR), created_at: isoAgo(2 * DAY), updated_at: isoAgo(HOUR), jobs: job }),
    ];
    backend.state.logs = [{ ...applyLog("queue-dd", "apr-dd", "success", { submit_clicked: true, confirmation_detected: true }, { created_at: isoAgo(HOUR) }), job_id: "job-dd" }]; // log kirim sukses milik lamaran baru
    await app.goto("/applications"); // buka halaman Lamaran Saya

    const closedColumn = app.getByRole("group", { name: /Kolom Ditutup/ }); // kolom Ditutup
    await closedColumn.getByRole("button", { name: "Lihat detail", exact: true }).first().click(); // buka detail lamaran yang ditutup
    const dialog = app.getByRole("dialog"); // jendela detail
    await expect(dialog.getByRole("heading", { name: "Data Engineer" })).toBeVisible(); // judul lowongan tampil
    await expect(dialog.getByTestId("agent-proof")).toHaveCount(0); // tanpa bukti pengiriman milik lamaran lain
    await expect(dialog.getByText("Bukti pengiriman")).toHaveCount(0); // tanpa tulisan Bukti pengiriman
  });
});

// ---- pengalihan ke ekstensi (temuan E2E production 27 November 2026) ----------------------------------------------------

const FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform"; // tautan formulir Google Form contoh

/**
 * Google Form "Uji Applify (Peneliti)": worker mengisi formulir lalu berhenti karena pertanyaan wajib "Posisi yang
 * dilamar" tanpa jawaban (details.reason google_forms_missing_required) dan mengalihkan ke Ekstensi Browser.
 * `extensionJob` = status tugas extension_apply yang diantrekan sesudahnya (null: pengalihan belum diantre).
 */
// Pembantu: data contoh Google Form yang worker alihkan ke Ekstensi Browser karena ada pertanyaan wajib tanpa jawaban.
function seedGoogleFormHandoff(backend: MockBackend, extensionJob: string | null, id = "apr-gf") {
  backend.state.history = [approvedApproval(id, { job_title: "Uji Applify (Peneliti)", company: "Applify", platform: "web" })]; // riwayat persetujuan
  backend.state.jobs = [jobRow(`job-${id}`, { platform_source: "web", external_url: FORM_URL })]; // lowongan terkait
  backend.state.queue = [queueRow("q-apply", id, "completed", { created_at: isoAgo(10 * 60_000) })]; // tugas apply worker yang sudah selesai
  if (extensionJob) backend.state.queue.unshift(queueRow("q-ext", id, extensionJob, { job_type: "extension_apply", created_at: isoAgo(9 * 60_000) })); // tugas ekstensi bila pengalihan sudah diantrekan
  backend.state.logs = [ // log worker: belum lengkap, dialihkan ke ekstensi
    applyLog("q-apply", id, "incomplete", {
      reason: "google_forms_missing_required",
      extension_handoff: true,
      handoff_reason: "missing_required",
      remaining_required: ["Posisi yang dilamar"],
      questions: [{ key: "posisi yang dilamar", label: "Posisi yang dilamar", kind: "text" }],
      questions_pending: 1,
      fields_filled: 3,
      note: "formulir Google Form memiliki pertanyaan wajib yang belum punya jawaban; agen berhenti dan mengalihkan ke Ekstensi Browser",
    }),
  ];
}

// Kelompok tes untuk Google Form yang dialihkan ke Ekstensi Browser.
test.describe("Persetujuan: Google Form yang dialihkan ke Ekstensi Browser", () => {
  // Tugas ekstensi antre: tetap Menunggu Ekstensi Browser, menyebut pertanyaan yang kosong, dan tidak berganti ke Agen belum dijalankan.
  test("tugas ekstensi antre: tetap Menunggu Ekstensi Browser, menyebut pertanyaan yang kosong, dan tidak berganti ke Agen belum dijalankan", async ({ app, backend }) => {
    seedGoogleFormHandoff(backend, "pending"); // tugas ekstensi berstatus pending
    await app.goto("/approvals"); // buka halaman Persetujuan

    const card = cardOf(app, "Uji Applify (Peneliti)"); // kartu yang diuji
    await expect(card.getByText("Menunggu Ekstensi Browser")).toBeVisible(); // status menunggu ekstensi
    const list = card.getByTestId("handoff-questions"); // daftar pertanyaan pengalihan
    await expect(list).toContainText("formulir punya pertanyaan wajib yang belum terjawab"); // alasan pengalihan
    await expect(list.getByRole("listitem")).toHaveText(["Posisi yang dilamar"]); // satu pertanyaan kosong
    await expect(card.getByText("Agen belum dijalankan")).toHaveCount(0); // tanpa teks agen belum dijalankan
    await expect(card.getByTestId("action-open_form")).toHaveAttribute("href", FORM_URL); // tautan Buka formulir
    // Teks lama yang menyalahkan daftar situs tidak tampil: alasannya pertanyaan wajib, bukan host.
    await expect(app.getByText(/daftar situs yang boleh dikirim otomatis/)).toHaveCount(0); // tanpa teks lama tentang daftar situs
  });

  // Muat ulang status yang gagal membaca antrean tidak mengganti kartu ke Agen belum dijalankan.
  test("Muat ulang status yang gagal membaca antrean tidak mengganti kartu ke Agen belum dijalankan", async ({ app, backend }) => {
    seedGoogleFormHandoff(backend, "pending"); // tugas ekstensi berstatus pending
    await app.goto("/approvals"); // buka halaman Persetujuan
    const card = cardOf(app, "Uji Applify (Peneliti)"); // kartu yang diuji
    await expect(card.getByText("Menunggu Ekstensi Browser")).toBeVisible(); // status awal benar

    // Kueri antrean gagal (misalnya batas waktu database): baris agen yang sudah terbaca dipertahankan.
    backend.override("GET /rest/v1/automation_queue", { status: 500, body: { message: "canceling statement due to statement timeout" } }); // kueri antrean gagal dengan 500
    for (let i = 1; i <= 2; i++) { // dua kali muat ulang
      const failedRead = app.waitForResponse((r) => r.url().includes("/rest/v1/automation_queue") && r.status() === 500); // tunggu respons gagal
      await card.getByTestId("action-refresh").click(); // klik Muat ulang status
      await failedRead; // respons gagal sudah datang
      await expect(card.getByText("Menunggu Ekstensi Browser")).toBeVisible(); // status ekstensi tetap
      await expect(card.getByTestId("handoff-questions")).toBeVisible(); // daftar pertanyaan tetap
      await expect(app.getByText("Agen belum dijalankan")).toHaveCount(0); // tanpa teks agen belum dijalankan
    }
  });

  // Pemuatan pertama yang gagal membaca antrean membuat kartu berkata status belum terbaca, bukan Agen belum dijalankan.
  test("pemuatan pertama gagal membaca antrean: kartu berkata status belum terbaca, bukan Agen belum dijalankan", async ({ app, backend }) => {
    seedGoogleFormHandoff(backend, "pending"); // tugas ekstensi berstatus pending
    backend.override("GET /rest/v1/automation_queue", { status: 500, body: { message: "statement timeout" } }); // kueri antrean gagal sejak awal
    await app.goto("/approvals"); // buka halaman Persetujuan

    const card = cardOf(app, "Uji Applify (Peneliti)"); // kartu yang diuji
    await expect(card.getByText("Status agen belum terbaca")).toBeVisible(); // status belum terbaca
    await expect(card.getByText("Agen belum dijalankan")).toHaveCount(0); // tanpa teks agen belum dijalankan
    await expect(card.getByTestId("action-refresh")).toBeVisible(); // tombol Muat ulang status
  });

  // Pengalihan belum diantre: alasan dan pertanyaan tampil, dengan Buka formulir, Sudah terkirim, dan Tutup, tanpa blok izin ekstensi.
  test("pengalihan belum diantre: alasan dan pertanyaan tampil, dengan Buka formulir, Sudah terkirim, dan Tutup tanpa blok izin", async ({ app, backend }) => {
    seedGoogleFormHandoff(backend, null); // tanpa tugas ekstensi
    await app.goto("/approvals"); // buka halaman Persetujuan

    const card = cardOf(app, "Uji Applify (Peneliti)"); // kartu yang diuji
    await expect(card.getByText("Formulir punya pertanyaan wajib yang belum terjawab", { exact: true })).toBeVisible(); // alasan pengalihan tampil
    await expect(card.getByText(/pertanyaan wajib yang belum terjawab: Posisi yang dilamar\./)).toBeVisible(); // daftar pertanyaan tampil
    await expect(card.getByText("Posisi yang dilamar").first()).toBeVisible(); // nama pertanyaan tampil
    await expect(card.getByText(/belum ada di daftar situs/)).toHaveCount(0); // tanpa teks lama tentang daftar situs
    await expect(card.getByTestId("extension-consent")).toHaveCount(0); // tanpa blok izin ekstensi
    await expect(card.getByTestId("action-open_form")).toHaveAttribute("href", FORM_URL); // tautan Buka formulir
    await expect(card.getByTestId("action-confirm_sent")).toHaveText(/Sudah terkirim/); // tombol Sudah terkirim
    await expect(card.getByTestId("action-close")).toHaveText(/Tutup/); // tombol Tutup

    // Tutup memindahkan kartu ke Riwayat lewat backend.
    await card.getByTestId("action-close").click(); // klik Tutup
    await expect.poll(() => backend.callsTo("POST", "/api/approvals/apr-gf/close").length).toBe(1); // tepat satu POST close
    expect(backend.restWrites).toEqual([]); // tidak ada tulis langsung
  });
});

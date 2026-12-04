import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { approval, approvedApproval, isoAgo, jobRow, queueRow } from "./helpers/fixtures";
import type { MockBackend } from "./helpers/mockBackend";

/**
 * Gelombang 1, kelompok G2 (REQ-071): jalan buntu dan keadaan membingungkan di /approvals. Backend dan Supabase dipalsukan, kode aplikasi asli
 * yang berjalan. Data kartu dari baris production asli (SELECT baca saja): tests/fixtures/uat016-unverified-cards.json (UAT-016c) dan
 * tests/fixtures/uat027-grab-10mb-log.json (UAT-027).
 *   UAT-016c  empat kartu kirim-belum-terkonfirmasi yang lama pindah ke Riwayat dengan tiga tindakan.
 *   UAT-027   "10MB size limit" tidak lagi jadi pertanyaan wajib, kartu bisa dijalankan ulang tanpa mengarang jawaban.
 *   BL-023    selama status dimuat: satu baris "Memuat status...", tanpa tebakan "Status belum terbaca" dan tanpa layar kosong.
 *   UAT-024   kartu baru dan perubahan status tampil sendiri tanpa muat ulang halaman.
 */
const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const unverified = read("../fixtures/uat016-unverified-cards.json");
const grab = read("../fixtures/uat027-grab-10mb-log.json");

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const cardOf = (app: Page, title: string): Locator =>
  app.getByRole("heading", { name: title }).locator("xpath=ancestor::div[contains(@class,'group')][1]");
const tab = (app: Page, name: RegExp) => app.getByRole("button", { name });

// ---- UAT-016c ---------------------------------------------------------------------------------------------

function seedUnverified(backend: MockBackend) {
  backend.state.history = unverified.cards.map((c: any) => approvedApproval(c.approval.id, { ...c.approval, job_id: `job-${c.approval.id}`, reviewed_at: c.approval.created_at }));
  backend.state.jobs = unverified.cards.map((c: any) => jobRow(`job-${c.approval.id}`, { ...c.job, title: c.approval.job_title, company: c.approval.company }));
  backend.state.queue = unverified.cards.flatMap((c: any) =>
    c.queue.map((q: any) => ({ id: q.id, job_type: q.job_type, status: q.status, error_message: q.error_message, created_at: q.created_at, heartbeat_at: q.heartbeat_at, payload: { approval_request_id: c.approval.id, job_id: `job-${c.approval.id}` } })),
  );
  backend.state.logs = unverified.cards.flatMap((c: any) =>
    c.logs.map((l: any) => ({ action: "apply", status: l.status, job_id: `job-${c.approval.id}`, created_at: l.created_at, details: l.details })),
  );
  backend.state.claims = Object.fromEntries(unverified.cards.map((c: any) => [c.approval.id, { approvalId: c.approval.id, state: c.claim.state, channel: c.claim.channel }]));
}

test.describe("UAT-016c: kartu kirim-belum-terkonfirmasi yang lama (empat kartu production)", () => {
  test("keempatnya pindah ke Riwayat berlabel jujur, dengan tiga tindakan dan tautan portal, tanpa ajakan ajukan ulang", async ({ app, backend }) => {
    seedUnverified(backend);
    await app.goto("/approvals");

    // Menunggu kosong (tidak ada lagi 4 kartu "perlu dicek"), Riwayat berisi keempatnya.
    await expect(tab(app, /Menunggu/)).toContainText("0");
    await expect(tab(app, /Riwayat/)).toContainText("4");
    await tab(app, /Riwayat/).click();

    for (const c of unverified.cards) {
      const card = cardOf(app, c.approval.job_title);
      await expect(card).toBeVisible();
      await expect(card.getByText("Kedaluwarsa, kirim belum terkonfirmasi", { exact: true })).toBeVisible();
      await expect(card.getByTestId("approval-expiry-note")).toContainText("Masa berlaku habis");
      await expect(card.getByText("Berlaku sampai")).toHaveCount(0);
      await expect(card.getByTestId("action-confirm_sent")).toHaveText(/Sudah terkirim/);
      await expect(card.getByTestId("action-retry_fresh")).toHaveText(/Belum terkirim, ulangi/);
      await expect(card.getByTestId("action-close")).toHaveText(/Tutup/);
      await expect(card.getByTestId("action-open_form")).toHaveAttribute("href", c.job.external_url);
      await expect(card.getByTestId("outcome-intro")).toContainText("mungkin sudah terkirim, mungkin juga belum");
      // Bukan kartu "agen tidak mengirim apa pun": tanpa ajakan ajukan lagi dari Lowongan (risiko kirim ganda).
      await expect(card.getByTestId("expired-reapply")).toHaveCount(0);
      await expect(card.getByTestId("action-reapply")).toHaveCount(0);
    }

    // Ajaib (CAPTCHA sesudah kirim) menjelaskan verifikasinya tanpa menebak hasilnya.
    const ajaib = cardOf(app, "Backend Engineer - Money");
    await expect(ajaib.getByText(/verifikasi keamanan \(CAPTCHA\)/).first()).toBeVisible();
    await expect(ajaib.getByText(/kemungkinan besar belum/)).toHaveCount(0);

    // Membuka layar tidak menjalankan tindakan apa pun.
    expect(backend.apiCalls.filter((c) => c.method === "POST" && !c.path.endsWith("/claim-statuses"))).toEqual([]);
    expect(backend.restWrites).toEqual([]);
  });

  test("Sudah terkirim dari kartu lama: satu konfirmasi, satu panggilan mark-sent", async ({ app, backend }) => {
    seedUnverified(backend);
    await app.goto("/approvals");
    await tab(app, /Riwayat/).click();
    const card = cardOf(app, "Senior Product Designer");

    await card.getByTestId("action-confirm_sent").click();
    await expect(card.getByTestId("outcome-confirm")).toBeVisible();
    expect(backend.callsTo("POST", `/api/approvals/${unverified.cards[3].approval.id}/mark-sent`)).toHaveLength(0);
    await card.getByTestId("outcome-confirm-yes").click();
    await expect.poll(() => backend.callsTo("POST", `/api/approvals/${unverified.cards[3].approval.id}/mark-sent`).length).toBe(1);
  });
});

// ---- UAT-027 ------------------------------------------------------------------------------------------------

test.describe("UAT-027: kartu Grab lama dengan pertanyaan palsu '10MB size limit'", () => {
  const APR = "apr-grab";
  const JOB = `job-${APR}`;
  const SAVE_BUTTON = "Simpan jawaban dan jalankan ekstensi lagi";

  function seedGrab(backend: MockBackend) {
    backend.state.history = [approvedApproval(APR, { job_id: JOB, job_title: "Grab Intern [GIP] - Tech Engineering", company: "Grab", platform: "smartrecruiters" })];
    backend.state.jobs = [jobRow(JOB, { title: "Grab Intern [GIP] - Tech Engineering", company: "Grab", platform_source: "smartrecruiters", external_url: "https://jobs.smartrecruiters.com/Grab/1" })];
    backend.state.queue = [queueRow("q-ext", APR, "completed", { job_type: "extension_apply", created_at: isoAgo(3 * MIN) })];
    backend.state.logs = [{ action: "apply", status: grab.logs[0].status, job_id: JOB, created_at: isoAgo(MIN), details: { ...grab.logs[0].details, approval_request_id: APR, screenshots: { after: null, filled: null } } }];
    backend.state.answers = [];
  }

  test("'10MB size limit' tidak muncul, 'Simpan jawaban dan jalankan ekstensi lagi' jalan tanpa mengarang jawaban", async ({ app, backend }) => {
    seedGrab(backend);
    await app.goto("/approvals");

    await expect(app.getByText("Agen butuh jawabanmu")).toBeVisible();
    await expect(app.getByText(/10\s?MB size limit/i)).toHaveCount(0);
    const notes = app.getByTestId("agent-unlabeled-question");
    await expect(notes).toHaveCount(1);
    await expect(notes.first()).toContainText("Kolom wajib tanpa label 1");
    await expect(app.getByRole("textbox", { name: /Kolom wajib tanpa label/ })).toHaveCount(0);

    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click();
    await expect(app.getByText("Isi jawaban ini")).toHaveCount(0);
    await expect(app.getByText("Lengkapi semua jawaban")).toHaveCount(0);
    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible();
    expect(backend.restWrites.filter((w) => w.path === "/rest/v1/user_form_answers")).toHaveLength(0);
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1);
  });
});

// ---- BL-023 -------------------------------------------------------------------------------------------------

test.describe("BL-023: selama status agen dimuat", () => {
  test("satu baris 'Memuat status...', draf tampil seketika, kartu selesai tidak tampil di tab yang salah, tanpa layar kosong", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-draf", { job_title: "Draf Baru Menunggu" })];
    backend.state.history = [approvedApproval("apr-esb", { job_title: "Kartu ESB Selesai", company: "ESB", platform: "linkedin" })];
    backend.state.jobs = [jobRow("job-apr-esb", { external_url: "https://jobs.example.test/esb" })];
    backend.state.logs = [{ action: "apply", status: "success", job_id: "job-apr-esb", created_at: isoAgo(DAY / 24), details: { approval_request_id: "apr-esb", queue_job_id: "q-esb", confirmation_phrase: "terkirim" } }];
    backend.state.queue = [queueRow("q-esb", "apr-esb", "completed", { created_at: isoAgo(2 * MIN) })];
    // Tahan bacaan antrean 2,5 detik (bacaan pertama halaman); mock di bawahnya menjawab sesudah itu.
    await app.route(/\/rest\/v1\/automation_queue/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.fallback();
    });
    await app.goto("/approvals");

    const loading = app.getByTestId("approvals-status-loading");
    await expect(loading).toBeVisible();
    await expect(loading.getByText("Memuat status...", { exact: true })).toBeVisible();
    await expect(app.getByText("Status belum terbaca")).toHaveCount(0);
    await expect(app.getByText("Semua sudah diperiksa")).toHaveCount(0);
    // Draf yang menunggu keputusan tampil seketika, kartu yang statusnya belum ada belum ditempatkan, angka tab belum dihitung.
    await expect(app.getByRole("heading", { name: "Draf Baru Menunggu" })).toBeVisible();
    await expect(app.getByRole("heading", { name: "Kartu ESB Selesai" })).toHaveCount(0);
    await expect(tab(app, /Menunggu/)).toContainText("…");
    await expect(tab(app, /Riwayat/)).toContainText("…");

    // Sesudah bacaan tiba: baris hilang, kartu selesai di Riwayat sebagai Terkirim, angka nyata.
    await expect(loading).toHaveCount(0);
    await expect(tab(app, /Menunggu/)).toContainText("1");
    await expect(tab(app, /Riwayat/)).toContainText("1");
    await tab(app, /Riwayat/).click();
    await expect(cardOf(app, "Kartu ESB Selesai").getByText("Terkirim", { exact: true }).first()).toBeVisible();
  });

  test("hanya riwayat disetujui dan status dimuat: tab Menunggu tidak sempat menulis 'Semua sudah diperiksa'", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-esb", { job_title: "Kartu ESB Selesai", company: "ESB", platform: "linkedin" })];
    backend.state.jobs = [jobRow("job-apr-esb", { external_url: "https://jobs.example.test/esb" })];
    backend.state.logs = [{ action: "apply", status: "success", job_id: "job-apr-esb", created_at: isoAgo(MIN), details: { approval_request_id: "apr-esb", queue_job_id: "q-esb" } }];
    backend.state.queue = [queueRow("q-esb", "apr-esb", "completed")];
    await app.route(/\/rest\/v1\/automation_queue/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.fallback();
    });
    await app.goto("/approvals");

    await expect(app.getByTestId("approvals-status-loading")).toBeVisible();
    await expect(app.getByTestId("pending-empty-title")).toHaveCount(0);
    await expect(app.getByTestId("approvals-status-loading")).toHaveCount(0);
    await expect(app.getByTestId("pending-empty-title")).toHaveText("Semua sudah diperiksa");
  });
});

// ---- UAT-024 ------------------------------------------------------------------------------------------------

test.describe("UAT-024: halaman segar sendiri tanpa muat ulang", () => {
  test("(a) kartu baru dari Ajukan ke Persetujuan muncul sendiri sesudah halaman terbuka", async ({ app, backend }) => {
    backend.state.pending = [];
    backend.state.history = [];
    await app.goto("/approvals");
    await expect(app.getByTestId("pending-empty-title")).toBeVisible();
    const gets = () => backend.apiCalls.filter((c) => c.method === "GET" && c.path === "/api/approvals/pending").length;
    const before = gets();

    // Draf baru dibuat di tempat lain (halaman Lowongan) sesudah halaman ini terbuka.
    backend.state.pending = [approval("apr-baru", { job_title: "QA Intern Baru Diajukan" })];
    await expect(app.getByRole("heading", { name: "QA Intern Baru Diajukan" })).toBeVisible({ timeout: 15_000 });
    await expect(app.getByTestId("pending-empty-title")).toHaveCount(0);
    expect(gets()).toBeGreaterThan(before);
  });

  test("(b) status kartu berubah sendiri: Menunggu giliran, lalu Sedang diproses, tanpa muat ulang", async ({ app, backend }) => {
    backend.state.history = [approvedApproval("apr-p", { job_title: "Kartu Dipantau", company: "PT Pantau", platform: "linkedin" })];
    backend.state.jobs = [jobRow("job-apr-p", { external_url: "https://jobs.example.test/pantau" })];
    backend.state.queue = [];
    backend.state.logs = [];
    await app.goto("/approvals");
    const card = cardOf(app, "Kartu Dipantau");
    await expect(card.getByText("Menunggu giliran", { exact: true }).first()).toBeVisible();

    // Antrean mulai dikerjakan di tempat lain.
    backend.state.queue = [queueRow("q-p", "apr-p", "processing", { created_at: isoAgo(MIN) })];
    await expect(card.getByText("Sedang diproses", { exact: true }).first()).toBeVisible({ timeout: 15_000 });

    // Selesai dikirim: kartu pindah ke Riwayat sendiri.
    backend.state.logs = [{ action: "apply", status: "success", job_id: "job-apr-p", created_at: isoAgo(5_000), details: { approval_request_id: "apr-p", queue_job_id: "q-p", confirmation_phrase: "terkirim" } }];
    backend.state.queue = [queueRow("q-p", "apr-p", "completed", { created_at: isoAgo(MIN) })];
    await expect(tab(app, /Riwayat/)).toContainText("1", { timeout: 15_000 });
    await expect(tab(app, /Menunggu/)).toContainText("0");
  });

  test("tidak ada panggilan tulis dari penyegaran latar (hanya baca)", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1", { job_title: "Draf Satu" })];
    await app.goto("/approvals");
    await expect(app.getByRole("heading", { name: "Draf Satu" })).toBeVisible();
    await app.waitForTimeout(6_000);
    expect(backend.apiCalls.filter((c) => c.method !== "GET" && !c.path.endsWith("/claim-statuses"))).toEqual([]);
    expect(backend.restWrites).toEqual([]);
  });
});

// Tes e2e Playwright halaman Persetujuan: kartu kirim-belum-terkonfirmasi yang lama pindah ke Riwayat, kartu dengan pertanyaan palsu bisa dilanjutkan, status dimuat tanpa tebakan,
// dan halaman menyegarkan diri tanpa muat ulang. Data kartu dari baris produksi (fixture JSON). Hanya API dan Supabase yang dipalsukan. Padanan Laravel: Dusk + seeder dari fixture.
import { readFileSync } from "node:fs";  // baca fixture JSON
import type { Locator, Page } from "@playwright/test";  // tipe Locator dan Page
import { expect, test } from "./helpers/test";  // test dan expect dengan backend palsu
import { approval, approvedApproval, isoAgo, jobRow, queueRow } from "./helpers/fixtures";  // pembuat persetujuan, antrean, dan lowongan palsu
import type { MockBackend } from "./helpers/mockBackend";  // tipe backend palsu

/**
 * Gelombang 1, kelompok G2 (REQ-071): jalan buntu dan keadaan membingungkan di /approvals. Backend dan Supabase dipalsukan, kode aplikasi asli
 * yang berjalan. Data kartu dari baris production asli (SELECT baca saja): tests/fixtures/uat016-unverified-cards.json (UAT-016c) dan
 * tests/fixtures/uat027-grab-10mb-log.json (UAT-027).
 *   UAT-016c  empat kartu kirim-belum-terkonfirmasi yang lama pindah ke Riwayat dengan tiga tindakan.
 *   UAT-027   "10MB size limit" tidak lagi jadi pertanyaan wajib, kartu bisa dijalankan ulang tanpa mengarang jawaban.
 *   BL-023    selama status dimuat: satu baris "Memuat status...", tanpa tebakan "Status belum terbaca" dan tanpa layar kosong.
 *   UAT-024   kartu baru dan perubahan status tampil sendiri tanpa muat ulang halaman.
 */
const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));  // helper baca fixture JSON
const unverified = read("../fixtures/uat016-unverified-cards.json");  // fixture kartu kirim belum terkonfirmasi
const grab = read("../fixtures/uat027-grab-10mb-log.json");  // fixture log Grab

const MIN = 60_000;  // satu menit
const DAY = 24 * 60 * MIN;  // satu hari
const cardOf = (app: Page, title: string): Locator =>  // helper: cari kartu menurut judul
  app.getByRole("heading", { name: title }).locator("xpath=ancestor::div[contains(@class,'group')][1]");
const tab = (app: Page, name: RegExp) => app.getByRole("button", { name });  // helper: tombol tab menurut nama

// ---- UAT-016c ---------------------------------------------------------------------------------------------

function seedUnverified(backend: MockBackend) {  // isi data empat kartu lama
  backend.state.history = unverified.cards.map((c: any) => approvedApproval(c.approval.id, { ...c.approval, job_id: `job-${c.approval.id}`, reviewed_at: c.approval.created_at }));  // riwayat persetujuan
  backend.state.jobs = unverified.cards.map((c: any) => jobRow(`job-${c.approval.id}`, { ...c.job, title: c.approval.job_title, company: c.approval.company }));  // lowongan
  backend.state.queue = unverified.cards.flatMap((c: any) =>  // antrean
    c.queue.map((q: any) => ({ id: q.id, job_type: q.job_type, status: q.status, error_message: q.error_message, created_at: q.created_at, heartbeat_at: q.heartbeat_at, payload: { approval_request_id: c.approval.id, job_id: `job-${c.approval.id}` } })),
  );
  backend.state.logs = unverified.cards.flatMap((c: any) =>  // log
    c.logs.map((l: any) => ({ action: "apply", status: l.status, job_id: `job-${c.approval.id}`, created_at: l.created_at, details: l.details })),
  );
  backend.state.claims = Object.fromEntries(unverified.cards.map((c: any) => [c.approval.id, { approvalId: c.approval.id, state: c.claim.state, channel: c.claim.channel }]));  // klaim agen
}

test.describe("UAT-016c: kartu kirim-belum-terkonfirmasi yang lama (empat kartu production)", () => {  // kelompok kartu kirim belum terkonfirmasi lama
  test("keempatnya pindah ke Riwayat berlabel jujur, dengan tiga tindakan dan tautan portal, tanpa ajakan ajukan ulang", async ({ app, backend }) => {  // kasus: keempatnya pindah ke Riwayat dengan label jujur, tiga tindakan, dan tanpa tebakan
    seedUnverified(backend);  // isi data
    await app.goto("/approvals");  // buka halaman Persetujuan

    // Menunggu kosong (tidak ada lagi 4 kartu "perlu dicek"), Riwayat berisi keempatnya.
    await expect(tab(app, /Menunggu/)).toContainText("0");  // tab Menunggu kosong
    await expect(tab(app, /Riwayat/)).toContainText("4");  // tab Riwayat berisi empat
    await tab(app, /Riwayat/).click();  // buka Riwayat

    for (const c of unverified.cards) {  // tiap kartu
      const card = cardOf(app, c.approval.job_title);  // ambil kartu
      await expect(card).toBeVisible();  // kartu tampil
      await expect(card.getByText("Kedaluwarsa, kirim belum terkonfirmasi", { exact: true })).toBeVisible();  // label Kedaluwarsa kirim belum terkonfirmasi
      await expect(card.getByTestId("approval-expiry-note")).toContainText("Masa berlaku habis");  // catatan masa berlaku
      await expect(card.getByText("Berlaku sampai")).toHaveCount(0);  // bukan Berlaku sampai
      await expect(card.getByTestId("action-confirm_sent")).toHaveText(/Sudah terkirim/);  // tombol Sudah terkirim
      await expect(card.getByTestId("action-retry_fresh")).toHaveText(/Belum terkirim, ulangi/);  // tombol ulangi
      await expect(card.getByTestId("action-close")).toHaveText(/Tutup/);  // tombol Tutup
      await expect(card.getByTestId("action-open_form")).toHaveAttribute("href", c.job.external_url);  // tombol buka formulir
      await expect(card.getByTestId("outcome-intro")).toContainText("mungkin sudah terkirim, mungkin juga belum");  // pengantar jujur
      // Bukan kartu "agen tidak mengirim apa pun": tanpa ajakan ajukan lagi dari Lowongan (risiko kirim ganda).
      await expect(card.getByTestId("expired-reapply")).toHaveCount(0);  // tanpa ajakan ajukan lagi
      await expect(card.getByTestId("action-reapply")).toHaveCount(0);  // tanpa tombol ajukan ulang
    }

    // Ajaib (CAPTCHA sesudah kirim) menjelaskan verifikasinya tanpa menebak hasilnya.
    const ajaib = cardOf(app, "Backend Engineer - Money");  // kartu Ajaib
    await expect(ajaib.getByText(/verifikasi keamanan \(CAPTCHA\)/).first()).toBeVisible();  // menjelaskan CAPTCHA
    await expect(ajaib.getByText(/kemungkinan besar belum/)).toHaveCount(0);  // tanpa tebakan belum terkirim

    // Membuka layar tidak menjalankan tindakan apa pun.
    expect(backend.apiCalls.filter((c) => c.method === "POST" && !c.path.endsWith("/claim-statuses"))).toEqual([]);  // membuka layar tidak menjalankan tindakan
    expect(backend.restWrites).toEqual([]);  // tanpa tulis ke basis data
  });

  test("Sudah terkirim dari kartu lama: satu konfirmasi, satu panggilan mark-sent", async ({ app, backend }) => {  // kasus: Sudah terkirim dari kartu lama: satu konfirmasi, satu panggilan
    seedUnverified(backend);  // isi data
    await app.goto("/approvals");  // buka halaman
    await tab(app, /Riwayat/).click();  // buka Riwayat
    const card = cardOf(app, "Senior Product Designer");  // kartu keempat

    await card.getByTestId("action-confirm_sent").click();  // klik Sudah terkirim
    await expect(card.getByTestId("outcome-confirm")).toBeVisible();  // kotak konfirmasi tampil
    expect(backend.callsTo("POST", `/api/approvals/${unverified.cards[3].approval.id}/mark-sent`)).toHaveLength(0);  // belum ada panggilan sebelum konfirmasi
    await card.getByTestId("outcome-confirm-yes").click();  // klik Ya
    await expect.poll(() => backend.callsTo("POST", `/api/approvals/${unverified.cards[3].approval.id}/mark-sent`).length).toBe(1);  // satu panggilan mark-sent
  });
});

// ---- UAT-027 ------------------------------------------------------------------------------------------------

test.describe("UAT-027: kartu Grab lama dengan pertanyaan palsu '10MB size limit'", () => {  // kelompok kartu Grab lama dengan pertanyaan palsu
  const APR = "apr-grab";  // id persetujuan
  const JOB = `job-${APR}`;  // id lowongan
  const SAVE_BUTTON = "Simpan jawaban dan jalankan ekstensi lagi";  // teks tombol simpan

  function seedGrab(backend: MockBackend) {  // isi data kartu Grab
    backend.state.history = [approvedApproval(APR, { job_id: JOB, job_title: "Grab Intern [GIP] - Tech Engineering", company: "Grab", platform: "smartrecruiters" })];  // riwayat
    backend.state.jobs = [jobRow(JOB, { title: "Grab Intern [GIP] - Tech Engineering", company: "Grab", platform_source: "smartrecruiters", external_url: "https://jobs.smartrecruiters.com/Grab/1" })];  // lowongan
    backend.state.queue = [queueRow("q-ext", APR, "completed", { job_type: "extension_apply", created_at: isoAgo(3 * MIN) })];  // antrean
    backend.state.logs = [{ action: "apply", status: grab.logs[0].status, job_id: JOB, created_at: isoAgo(MIN), details: { ...grab.logs[0].details, approval_request_id: APR, screenshots: { after: null, filled: null } } }];  // log
    backend.state.answers = [];  // tanpa jawaban tersimpan
  }

  test("'10MB size limit' tidak muncul, 'Simpan jawaban dan jalankan ekstensi lagi' jalan tanpa mengarang jawaban", async ({ app, backend }) => {  // kasus: pertanyaan palsu tidak muncul; tombol simpan jawaban dan jalankan ekstensi lagi
    seedGrab(backend);  // isi data
    await app.goto("/approvals");  // buka halaman

    await expect(app.getByText("Agen butuh jawabanmu")).toBeVisible();  // agen butuh jawaban
    await expect(app.getByText(/10\s?MB size limit/i)).toHaveCount(0);  // teks 10MB tidak ada
    const notes = app.getByTestId("agent-unlabeled-question");  // catatan kolom tanpa label
    await expect(notes).toHaveCount(1);  // satu catatan
    await expect(notes.first()).toContainText("Kolom wajib tanpa label 1");  // teks catatan
    await expect(app.getByRole("textbox", { name: /Kolom wajib tanpa label/ })).toHaveCount(0);  // kolom tanpa label tidak jadi kolom isian

    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click();  // klik simpan dan jalankan lagi
    await expect(app.getByText("Isi jawaban ini")).toHaveCount(0);  // tanpa pesan isi jawaban
    await expect(app.getByText("Lengkapi semua jawaban")).toHaveCount(0);  // tanpa pesan lengkapi
    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible();  // pesan agen berjalan lagi
    expect(backend.restWrites.filter((w) => w.path === "/rest/v1/user_form_answers")).toHaveLength(0);  // jawaban tersimpan ke basis data
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1);  // satu panggilan rerun
  });
});

// ---- BL-023 -------------------------------------------------------------------------------------------------

test.describe("BL-023: selama status agen dimuat", () => {  // kelompok status dimuat
  test("satu baris 'Memuat status...', draf tampil seketika, kartu selesai tidak tampil di tab yang salah, tanpa layar kosong", async ({ app, backend }) => {  // kasus: satu baris Memuat status, draf tampil seketika, kartu selesai tidak salah label
    backend.state.pending = [approval("apr-draf", { job_title: "Draf Baru Menunggu" })];  // draf menunggu
    backend.state.history = [approvedApproval("apr-esb", { job_title: "Kartu ESB Selesai", company: "ESB", platform: "linkedin" })];  // kartu selesai
    backend.state.jobs = [jobRow("job-apr-esb", { external_url: "https://jobs.example.test/esb" })];  // lowongan
    backend.state.logs = [{ action: "apply", status: "success", job_id: "job-apr-esb", created_at: isoAgo(DAY / 24), details: { approval_request_id: "apr-esb", queue_job_id: "q-esb", confirmation_phrase: "terkirim" } }];  // log sukses
    backend.state.queue = [queueRow("q-esb", "apr-esb", "completed", { created_at: isoAgo(2 * MIN) })];  // antrean selesai
    // Tahan bacaan antrean 2,5 detik (bacaan pertama halaman); mock di bawahnya menjawab sesudah itu.
    await app.route(/\/rest\/v1\/automation_queue/, async (route) => {  // tahan bacaan antrean 2,5 detik
      await new Promise((resolve) => setTimeout(resolve, 2500));  // tunggu
      await route.fallback();  // lanjutkan ke tiruan
    });
    await app.goto("/approvals");  // buka halaman

    const loading = app.getByTestId("approvals-status-loading");  // baris memuat
    await expect(loading).toBeVisible();  // terlihat
    await expect(loading.getByText("Memuat status...", { exact: true })).toBeVisible();  // teks Memuat status
    await expect(app.getByText("Status belum terbaca")).toHaveCount(0);  // tanpa teks status belum terbaca
    await expect(app.getByText("Semua sudah diperiksa")).toHaveCount(0);  // tanpa teks semua sudah diperiksa
    // Draf yang menunggu keputusan tampil seketika, kartu yang statusnya belum ada belum ditempatkan, angka tab belum dihitung.
    await expect(app.getByRole("heading", { name: "Draf Baru Menunggu" })).toBeVisible();  // draf tampil seketika
    await expect(app.getByRole("heading", { name: "Kartu ESB Selesai" })).toHaveCount(0);  // kartu selesai tidak tampil dulu
    await expect(tab(app, /Menunggu/)).toContainText("…");  // jumlah tab belum diketahui
    await expect(tab(app, /Riwayat/)).toContainText("…");  // jumlah Riwayat belum diketahui

    // Sesudah bacaan tiba: baris hilang, kartu selesai di Riwayat sebagai Terkirim, angka nyata.
    await expect(loading).toHaveCount(0);  // setelah bacaan tiba: baris hilang
    await expect(tab(app, /Menunggu/)).toContainText("1");  // Menunggu 1
    await expect(tab(app, /Riwayat/)).toContainText("1");  // Riwayat 1
    await tab(app, /Riwayat/).click();  // buka Riwayat
    await expect(cardOf(app, "Kartu ESB Selesai").getByText("Terkirim", { exact: true }).first()).toBeVisible();  // kartu selesai berlabel Terkirim
  });

  test("hanya riwayat disetujui dan status dimuat: tab Menunggu tidak sempat menulis 'Semua sudah diperiksa'", async ({ app, backend }) => {  // kasus: hanya riwayat disetujui dan status dimuat: Menunggu tidak sempat menyatakan kosong
    backend.state.history = [approvedApproval("apr-esb", { job_title: "Kartu ESB Selesai", company: "ESB", platform: "linkedin" })];  // riwayat kartu
    backend.state.jobs = [jobRow("job-apr-esb", { external_url: "https://jobs.example.test/esb" })];  // lowongan
    backend.state.logs = [{ action: "apply", status: "success", job_id: "job-apr-esb", created_at: isoAgo(MIN), details: { approval_request_id: "apr-esb", queue_job_id: "q-esb" } }];  // log sukses
    backend.state.queue = [queueRow("q-esb", "apr-esb", "completed")];  // antrean selesai
    await app.route(/\/rest\/v1\/automation_queue/, async (route) => {  // tahan bacaan antrean 2 detik
      await new Promise((resolve) => setTimeout(resolve, 2000));  // tunggu
      await route.fallback();  // lanjutkan
    });
    await app.goto("/approvals");  // buka halaman

    await expect(app.getByTestId("approvals-status-loading")).toBeVisible();  // baris memuat tampil
    await expect(app.getByTestId("pending-empty-title")).toHaveCount(0);  // teks kosong belum tampil
    await expect(app.getByTestId("approvals-status-loading")).toHaveCount(0);  // baris memuat hilang
    await expect(app.getByTestId("pending-empty-title")).toHaveText("Semua sudah diperiksa");  // teks semua sudah diperiksa
  });
});

// ---- UAT-024 ------------------------------------------------------------------------------------------------

test.describe("UAT-024: halaman segar sendiri tanpa muat ulang", () => {  // kelompok halaman segar sendiri
  test("(a) kartu baru dari Ajukan ke Persetujuan muncul sendiri sesudah halaman terbuka", async ({ app, backend }) => {  // kasus (a): kartu baru muncul sendiri sesudah halaman terbuka
    backend.state.pending = [];  // tanpa draf
    backend.state.history = [];  // tanpa riwayat
    await app.goto("/approvals");  // buka halaman
    await expect(app.getByTestId("pending-empty-title")).toBeVisible();  // keadaan kosong
    const gets = () => backend.apiCalls.filter((c) => c.method === "GET" && c.path === "/api/approvals/pending").length;  // helper hitung panggilan GET
    const before = gets();  // jumlah sebelum

    // Draf baru dibuat di tempat lain (halaman Lowongan) sesudah halaman ini terbuka.
    backend.state.pending = [approval("apr-baru", { job_title: "QA Intern Baru Diajukan" })];  // draf baru dibuat di tempat lain
    await expect(app.getByRole("heading", { name: "QA Intern Baru Diajukan" })).toBeVisible({ timeout: 15_000 });  // kartu muncul tanpa muat ulang
    await expect(app.getByTestId("pending-empty-title")).toHaveCount(0);  // keadaan kosong hilang
    expect(gets()).toBeGreaterThan(before);  // ada panggilan GET baru
  });

  test("(b) status kartu berubah sendiri: Menunggu giliran, lalu Sedang diproses, tanpa muat ulang", async ({ app, backend }) => {  // kasus (b): status kartu berubah sendiri
    backend.state.history = [approvedApproval("apr-p", { job_title: "Kartu Dipantau", company: "PT Pantau", platform: "linkedin" })];  // riwayat kartu
    backend.state.jobs = [jobRow("job-apr-p", { external_url: "https://jobs.example.test/pantau" })];  // lowongan
    backend.state.queue = [];  // antrean kosong
    backend.state.logs = [];  // log kosong
    await app.goto("/approvals");  // buka halaman
    const card = cardOf(app, "Kartu Dipantau");  // kartu dipantau
    await expect(card.getByText("Menunggu giliran", { exact: true }).first()).toBeVisible();  // Menunggu giliran

    // Antrean mulai dikerjakan di tempat lain.
    backend.state.queue = [queueRow("q-p", "apr-p", "processing", { created_at: isoAgo(MIN) })];  // antrean mulai dikerjakan
    await expect(card.getByText("Sedang diproses", { exact: true }).first()).toBeVisible({ timeout: 15_000 });  // Sedang diproses

    // Selesai dikirim: kartu pindah ke Riwayat sendiri.
    backend.state.logs = [{ action: "apply", status: "success", job_id: "job-apr-p", created_at: isoAgo(5_000), details: { approval_request_id: "apr-p", queue_job_id: "q-p", confirmation_phrase: "terkirim" } }];  // selesai dikirim
    backend.state.queue = [queueRow("q-p", "apr-p", "completed", { created_at: isoAgo(MIN) })];  // antrean selesai
    await expect(tab(app, /Riwayat/)).toContainText("1", { timeout: 15_000 });  // kartu pindah ke Riwayat
    await expect(tab(app, /Menunggu/)).toContainText("0");  // Menunggu 0
  });

  test("tidak ada panggilan tulis dari penyegaran latar (hanya baca)", async ({ app, backend }) => {  // kasus: penyegaran latar hanya membaca
    backend.state.pending = [approval("apr-1", { job_title: "Draf Satu" })];  // satu draf
    await app.goto("/approvals");  // buka halaman
    await expect(app.getByRole("heading", { name: "Draf Satu" })).toBeVisible();  // draf tampil
    await app.waitForTimeout(6_000);  // tunggu 6 detik
    expect(backend.apiCalls.filter((c) => c.method !== "GET" && !c.path.endsWith("/claim-statuses"))).toEqual([]);  // tanpa panggilan non-GET
    expect(backend.restWrites).toEqual([]);  // tanpa tulis ke basis data
  });
});

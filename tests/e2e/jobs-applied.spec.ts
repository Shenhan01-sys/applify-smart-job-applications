// Spec e2e Playwright untuk halaman /jobs: penanda lowongan yang sudah dilamar, perusahaan yang sudah dilamar, dan lamaran yang sedang berjalan.
// Konsep: e2e membuka browser sungguhan ke aplikasi dev; semua API dan Supabase dijawab tiruan (MockBackend), jadi tes cepat dan aman. Padanan Laravel: Laravel Dusk ($browser->visit('/jobs')->assertSee(...)).
// expect(locator) di Playwright mengulang pemeriksaan sampai lolos atau batas waktu (auto-retry), berbeda dari assert biasa yang langsung gagal.
import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test"; // expect dan test dari helper proyek (sudah memuat fixture app, backend, guard)
import { jobRow } from "./helpers/fixtures"; // pembuat baris lowongan palsu

/**
 * UAT-023 / REQ-038: kartu di /jobs menandai lowongan yang sudah dilamar, perusahaan yang sudah dilamar, dan lamaran yang
 * sedang berjalan. Jawaban server di tests/fixtures/applied-status-response.json dihasilkan backend dari baris production
 * yang disamarkan (Insider One, Cermati.com, amarbank, gitlab, GoTo Group). Satu panggilan untuk seluruh daftar.
 */
const fx = JSON.parse(readFileSync(new URL("../fixtures/applied-status-response.json", import.meta.url), "utf8")) as { // muat jawaban server contoh dari fixture JSON
  statuses: Record<string, unknown>;
};
const J = (n: string) => `10000000-0000-4000-8000-${n.padStart(12, "0")}`; // pembuat id lowongan tetap dari angka pendek

const JOBS = [ // enam lowongan uji (nama perusahaan dan judul)
  { n: "6", company: "Insider One", title: "Software Engineer - (AI Native)" },
  { n: "5", company: "Cermati", title: "Backend Engineer" },
  { n: "2", company: "amarbank", title: "Senior Product Owner - Amar Bank Digital" },
  { n: "9", company: "gitlab", title: "Engineering Manager, Tenant Scale: Gitaly" },
  { n: "c", company: "GoTo", title: "Product Analyst" },
  { n: "f", company: "Kong", title: "Software Engineer" },
];

// Mengisi state tiruan backend dengan lowongan dan status 'sudah dilamar' dari fixture.
function seed(backend: { state: { jobs: any[]; appliedStatuses: any } }) {
  backend.state.jobs = JOBS.map((j) => // ubah tiap data lowongan menjadi baris tabel jobs palsu
    jobRow(J(j.n), { // jobRow membuat baris lengkap dengan nilai bawaan
      title: j.title,
      company: j.company,
      location: "Jakarta",
      status: "active",
      platform_source: "greenhouse",
      external_url: `https://boards.greenhouse.io/${j.company.toLowerCase()}/jobs/${j.n}`,
      created_at: new Date().toISOString(),
    }),
  );
  backend.state.appliedStatuses = fx.statuses; // jawaban endpoint status lamaran diambil dari fixture
}

// Helper: cari kartu lowongan di daftar berdasarkan judulnya.
const card = (app: import("@playwright/test").Page, title: string) =>
  app
    .getByRole("list", { name: "Daftar lowongan" }) // daftar lowongan berperan list dengan nama 'Daftar lowongan'
    .getByRole("listitem")
    .filter({ has: app.getByRole("heading", { name: title, exact: true }) }) // kartu yang memuat heading dengan judul persis
    .first();

// Kelompok tes untuk penanda sudah dilamar.
test.describe("Lowongan: penanda sudah dilamar", () => {
  // Tes: lowongan yang sama sudah terkirim; lencana bertanggal dan tombol nonaktif dengan alasan.
  test("lowongan yang sama sudah terkirim: lencana dengan tanggal, tombol nonaktif dengan alasan", async ({ app, backend }) => {
    seed(backend); // isi data tiruan
    await app.goto("/jobs"); // buka halaman Lowongan
    const c = card(app, "Software Engineer - (AI Native)"); // ambil kartu yang dimaksud
    await expect(c.getByTestId("applied-badge-sent")).toContainText("Sudah dilamar pada 3 Desember 2026"); // lencana 'sudah dilamar' memuat tanggal
    const button = c.getByTestId("job-apply-button");
    await expect(button).toBeDisabled(); // tombol lamar harus nonaktif
    await expect(button).toHaveText("Sudah dilamar");
    await expect(c.getByTestId("apply-disabled-reason")).toContainText("tidak mengirim dua kali ke lowongan yang sama"); // alasan penonaktifan terlihat
  });

  // Tes: perusahaan sama posisi berbeda; lencana info tampil dan tombol tetap aktif.
  test("perusahaan sama posisi berbeda (UAT-065, Cermati vs Cermati.com): lencana info tampil, tombol tetap aktif", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/jobs");
    const c = card(app, "Backend Engineer"); // kartu lowongan Backend Engineer
    await expect(c.getByTestId("applied-badge-company")).toContainText("Sudah melamar ke Cermati pada 4 Desember 2026"); // lencana perusahaan menyebut tanggal lamaran sebelumnya
    await expect(c.getByTestId("applied-badge-company")).toContainText("Lowongan yang dilamar: Software Engineer In Test Automation Testing (junior- senior level) di Cermati.com.");
    await expect(c.getByTestId("applied-warning")).toContainText("Selama posisinya berbeda, kamu tetap boleh melamar"); // peringatan: posisi berbeda masih boleh dilamar
    await expect(c.getByTestId("job-apply-button")).toBeEnabled(); // tombol aktif
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lamar dengan AI");
  });

  // Tes: persetujuan menunggu di perusahaan yang sama; ada tautan ke /approvals dan tombol berubah menjadi Lanjutkan lamaran.
  test("persetujuan menunggu di perusahaan sama posisi berbeda (UAT-065): tautan status ke /approvals, tombol aktif Lanjutkan lamaran", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/jobs");
    const c = card(app, "Senior Product Owner - Amar Bank Digital"); // kartu lowongan Amar Bank
    await expect(c.getByTestId("applied-badge-company")).toContainText("Sudah melamar ke amarbank pada 29 November 2026"); // lencana perusahaan
    await expect(c.getByTestId("applied-badge-progress")).toContainText("Menunggu persetujuanmu");
    await expect(c.getByTestId("applied-link-progress")).toHaveAttribute("href", "/approvals"); // tautan status mengarah ke halaman persetujuan
    await expect(c.getByTestId("job-apply-button")).toBeEnabled();
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lanjutkan lamaran"); // teks tombol: Lanjutkan lamaran
  });

  // Tes: hanya draf; lencana menaut ke Lamaran Saya dan tombol berganti menjadi Lanjutkan lamaran.
  test("hanya draf: lencana dengan tautan ke Lamaran Saya, tombol tetap aktif dan berganti jadi Lanjutkan lamaran", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/jobs");
    const c = card(app, "Engineering Manager, Tenant Scale: Gitaly"); // kartu lowongan GitLab
    await expect(c.getByTestId("applied-badge-progress")).toContainText("Draf sudah dibuat, belum diajukan"); // lencana: draf sudah dibuat
    await expect(c.getByTestId("applied-link-progress")).toHaveAttribute("href", "/applications"); // tautan ke /applications
    await expect(c.getByTestId("job-apply-button")).toBeEnabled();
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lanjutkan lamaran");
  });

  // Tes: kanal manual; penanda tampil sebagai info posisi lain, tombol tetap aktif.
  test("kanal manual: penanda tampil sebagai info posisi lain, tombol tetap aktif", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/jobs");
    const c = card(app, "Product Analyst"); // kartu lowongan GoTo
    await expect(c.getByTestId("applied-badge-company")).toContainText("Sudah melamar ke GoTo pada 29 November 2026"); // lencana perusahaan manual
    await expect(c.getByTestId("applied-warning")).toContainText("Selama posisinya berbeda, kamu tetap boleh melamar");
    await expect(c.getByTestId("job-apply-button")).toBeEnabled(); // tombol aktif
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lamar dengan AI");
  });

  // Tes: lowongan tanpa riwayat tampil biasa, dan seluruh daftar dicek dalam satu panggilan jaringan.
  test("lowongan tanpa riwayat tampil biasa; seluruh daftar dicek dalam satu panggilan", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/jobs");
    const c = card(app, "Software Engineer"); // kartu lowongan Kong tanpa riwayat
    await expect(app.getByTestId("applied-badge-sent")).toHaveCount(1); // hanya satu lencana terkirim di seluruh halaman
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lamar dengan AI");
    await expect(c.getByTestId("applied-markers")).toHaveCount(0); // tidak ada penanda sama sekali pada kartu ini
    expect(backend.state.appliedStatusCalls).toHaveLength(1); // endpoint status hanya dipanggil sekali
    expect([...backend.state.appliedStatusCalls[0]].sort()).toEqual(JOBS.map((j) => J(j.n)).sort()); // daftar id yang dikirim sama dengan keenam lowongan
  });

  // Tes: penanda gagal dimuat; pengguna diberi tahu, lowongan tidak dianggap belum dilamar, dan bisa mencoba lagi.
  test("penanda gagal dimuat: pengguna diberi tahu, tidak dianggap belum dilamar, dan bisa mencoba lagi", async ({ app, backend }) => {
    seed(backend);
    backend.state.appliedStatusFail = true; // paksa endpoint status gagal
    await app.goto("/jobs"); // buka halaman
    const banner = app.getByTestId("applied-load-error"); // spanduk galat
    await expect(banner).toContainText("belum tentu belum dilamar"); // spanduk menjelaskan 'belum tentu belum dilamar'
    await expect(card(app, "Software Engineer - (AI Native)").getByTestId("applied-markers")).toHaveCount(0);

    backend.state.appliedStatusFail = false; // perbaiki tiruan agar berhasil
    await banner.getByRole("button", { name: "Coba lagi" }).click(); // klik Coba lagi
    await expect(banner).toHaveCount(0); // spanduk hilang
    await expect(card(app, "Software Engineer - (AI Native)").getByTestId("applied-badge-sent")).toBeVisible(); // lencana terkirim muncul setelah pemuatan ulang
  });
});

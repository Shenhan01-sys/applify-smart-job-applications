// Spec e2e Playwright untuk halaman /jobs (src/routes/jobs.tsx & komponen penanda status lamaran): penanda lowongan yang sudah dilamar, perusahaan yang sudah dilamar, dan lamaran yang sedang berjalan.
// Jenis tes: end-to-end (E2E) browser memakai Playwright dengan backend dan Supabase tiruan (`MockBackend`), sehingga tampilan React sungguhan dirender di browser tanpa menyentuh server produksi.
// Jalankan: `npx playwright test tests/e2e/jobs-applied.spec.ts`. Konsep: `expect(locator)` di Playwright mengulang pemeriksaan otomatis sampai lolos atau timeout (auto-retry), berbeda dari `assert` sinkron yang langsung gagal.
// Perbandingan Laravel (Applify tidak memakai PHP): setara Laravel Dusk (`$browser->visit('/jobs')->assertSee(...)`) dengan mock HTTP/database dan fixture JSON respons server.
import { readFileSync } from "node:fs"; // membaca file fixture JSON respons backend dari disk
import { expect, test } from "./helpers/test"; // expect dan test kustom Playwright yang sudah menyuntikkan fixture app, backend tiruan, dan guard
import { jobRow } from "./helpers/fixtures"; // pembuat objek baris tabel jobs sintetis dengan nilai kolom bawaan lengkap

/**
 * UAT-023 / REQ-038: kartu di /jobs menandai lowongan yang sudah dilamar, perusahaan yang sudah dilamar, dan lamaran yang
 * sedang berjalan. Jawaban server di tests/fixtures/applied-status-response.json dihasilkan backend dari baris production
 * yang disamarkan (Insider One, Cermati.com, amarbank, gitlab, GoTo Group). Satu panggilan untuk seluruh daftar.
 */
// Fixture respons status lamaran dari file JSON lokal (dipalsukan agar tes E2E deterministik dan tidak bergantung pada isi DB produksi).
const fx = JSON.parse(readFileSync(new URL("../fixtures/applied-status-response.json", import.meta.url), "utf8")) as { // muat jawaban endpoint status lamaran dari fixture JSON
  statuses: Record<string, unknown>; // peta job_id ke objek status lamaran yang dikembalikan backend
};
const J = (n: string) => `10000000-0000-4000-8000-${n.padStart(12, "0")}`; // pembuat UUID lowongan deterministik agar cocok dengan kunci di fixture JSON

// Daftar 6 lowongan uji yang merepresentasikan 6 skenario berbeda pada kartu /jobs.
const JOBS = [ // enam pasangan nomor UUID, nama perusahaan, dan judul posisi
  { n: "6", company: "Insider One", title: "Software Engineer - (AI Native)" }, // skenario 1: lowongan yang sama sudah terkirim
  { n: "5", company: "Cermati", title: "Backend Engineer" }, // skenario 2: perusahaan sama, posisi berbeda
  { n: "2", company: "amarbank", title: "Senior Product Owner - Amar Bank Digital" }, // skenario 3: ada persetujuan menunggu di perusahaan sama
  { n: "9", company: "gitlab", title: "Engineering Manager, Tenant Scale: Gitaly" }, // skenario 4: baru berupa draf lamaran
  { n: "c", company: "GoTo", title: "Product Analyst" }, // skenario 5: riwayat kanal manual di perusahaan sama
  { n: "f", company: "Kong", title: "Software Engineer" }, // skenario 6: belum pernah ada riwayat lamaran sama sekali
];

// Helper pengisi state MockBackend sebelum tiap halaman /jobs dibuka (mencegah panggilan jaringan nyata ke Supabase/backend).
function seed(backend: { state: { jobs: any[]; appliedStatuses: any } }) {
  backend.state.jobs = JOBS.map((j) => // petakan tiap item JOBS menjadi baris tabel jobs lengkap memakai Array.map
    jobRow(J(j.n), { // susun objek baris lowongan dengan UUID tetap
      title: j.title, // judul posisi lowongan
      company: j.company, // nama perusahaan
      location: "Jakarta", // lokasi standar uji
      status: "active", // status lowongan aktif agar tampil di /jobs
      platform_source: "greenhouse", // sumber portal contoh
      external_url: `https://boards.greenhouse.io/${j.company.toLowerCase()}/jobs/${j.n}`, // tautan eksternal sintetis
      created_at: new Date().toISOString(), // cap waktu pembuatan lowongan
    }),
  );
  backend.state.appliedStatuses = fx.statuses; // suntikkan peta status lamaran dari fixture JSON ke mock backend
}

// Helper locator Playwright: memilih kartu lowongan tertentu di dalam daftar berdasarkan judul heading yang persis sama.
const card = (app: import("@playwright/test").Page, title: string) =>
  app
    .getByRole("list", { name: "Daftar lowongan" }) // cari kontainer daftar lowongan memakai peran ARIA list
    .getByRole("listitem") // ambil seluruh elemen kartu listitem di dalamnya
    .filter({ has: app.getByRole("heading", { name: title, exact: true }) }) // saring hanya kartu yang memiliki heading judul persis
    .first(); // ambil kecocokan pertama sebagai locator kartu target

// Menjamin: seluruh skenario penanda riwayat lamaran di halaman `/jobs` (terkirim, perusahaan sama beda posisi, menunggu persetujuan, draf, manual, tanpa riwayat, dan gagal muat + coba lagi) tampil akurat untuk pengguna.
// Kenapa penting: mencegah pelamar mengirim lamaran ganda ke lowongan yang sama, memberi konteks bila sudah pernah melamar posisi lain di perusahaan yang sama, dan menghindari klaim palsu "belum dilamar" saat endpoint status error.
test.describe("Lowongan: penanda sudah dilamar", () => {
  // Menjamin: lowongan yang persis sama dan sudah terkirim menampilkan lencana bertanggal, menonaktifkan tombol lamar ("Sudah dilamar"), dan menampilkan alasan penonaktifan.
  // Kenapa penting: mencegah pengiriman ganda ke posisi yang sama persis.
  // Input: state `seed(backend)` lalu navigasi ke `/jobs` dan inspeksi kartu `Software Engineer - (AI Native)`.
  // Harapan: lencana tanggal 3 Desember 2026 tampil, tombol nonaktif bertuliskan "Sudah dilamar", dan alasan menolak kirim dua kali terlihat.
  test("lowongan yang sama sudah terkirim: lencana dengan tanggal, tombol nonaktif dengan alasan", async ({ app, backend }) => {
    seed(backend); // isi data lowongan dan status lamaran ke mock backend
    await app.goto("/jobs"); // buka halaman Lowongan di browser Playwright
    const c = card(app, "Software Engineer - (AI Native)"); // ambil locator kartu lowongan target
    await expect(c.getByTestId("applied-badge-sent")).toContainText("Sudah dilamar pada 3 Desember 2026"); // memastikan lencana terkirim menampilkan tanggal pengiriman yang benar
    const button = c.getByTestId("job-apply-button"); // ambil locator tombol lamar di kartu tersebut
    await expect(button).toBeDisabled(); // memastikan tombol lamar dikunci agar tidak bisa dikirim dua kali
    await expect(button).toHaveText("Sudah dilamar"); // memastikan teks tombol berubah menjadi "Sudah dilamar"
    await expect(c.getByTestId("apply-disabled-reason")).toContainText("tidak mengirim dua kali ke lowongan yang sama"); // memastikan alasan penonaktifan ditampilkan jelas di bawah tombol
  });

  // Menjamin: ketika pengguna sudah melamar posisi lain di perusahaan yang sama (termasuk beda variasi nama seperti Cermati vs Cermati.com), lencana info dan peringatan tampil namun tombol "Lamar dengan AI" tetap aktif.
  // Kenapa penting: aturan produk mengizinkan melamar posisi berbeda di perusahaan yang sama sambil tetap memberi konteks riwayat lamaran sebelumnya.
  // Input: state `seed(backend)`, buka `/jobs`, periksa kartu `Backend Engineer` di Cermati.
  // Harapan: lencana menyebut tanggal & posisi sebelumnya di Cermati.com, peringatan menyatakan masih boleh melamar, dan tombol "Lamar dengan AI" tetap aktif.
  test("perusahaan sama posisi berbeda (UAT-065, Cermati vs Cermati.com): lencana info tampil, tombol tetap aktif", async ({ app, backend }) => {
    seed(backend); // isi mock backend dengan fixture status perusahaan sama
    await app.goto("/jobs"); // buka halaman Lowongan
    const c = card(app, "Backend Engineer"); // ambil kartu posisi baru di Cermati
    await expect(c.getByTestId("applied-badge-company")).toContainText("Sudah melamar ke Cermati pada 4 Desember 2026"); // memastikan lencana perusahaan menampilkan tanggal lamaran sebelumnya
    await expect(c.getByTestId("applied-badge-company")).toContainText("Lowongan yang dilamar: Software Engineer In Test Automation Testing (junior- senior level) di Cermati.com."); // memastikan judul posisi lama ikut disebut agar pengguna bisa membedakan
    await expect(c.getByTestId("applied-warning")).toContainText("Selama posisinya berbeda, kamu tetap boleh melamar"); // memastikan teks peringatan memperjelas bahwa posisi berbeda diizinkan
    await expect(c.getByTestId("job-apply-button")).toBeEnabled(); // memastikan tombol lamar tidak ikut dikunci
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lamar dengan AI"); // memastikan teks tombol tetap "Lamar dengan AI"
  });

  // Menjamin: lowongan yang sudah memiliki persetujuan menunggu (di perusahaan yang sama) menampilkan lencana progres dengan tautan ke `/approvals` dan mengubah tombol menjadi "Lanjutkan lamaran".
  // Kenapa penting: mengarahkan pengguna langsung menyelesaikan persetujuan yang tertunda daripada membuat draf duplikat.
  // Input: state `seed(backend)`, buka `/jobs`, periksa kartu `Senior Product Owner - Amar Bank Digital`.
  // Harapan: lencana perusahaan dan progres "Menunggu persetujuanmu" tampil, tautan mengarah ke `/approvals`, dan tombol aktif bertuliskan "Lanjutkan lamaran".
  test("persetujuan menunggu di perusahaan sama posisi berbeda (UAT-065): tautan status ke /approvals, tombol aktif Lanjutkan lamaran", async ({ app, backend }) => {
    seed(backend); // isi mock backend
    await app.goto("/jobs"); // buka halaman Lowongan
    const c = card(app, "Senior Product Owner - Amar Bank Digital"); // ambil kartu Amar Bank
    await expect(c.getByTestId("applied-badge-company")).toContainText("Sudah melamar ke amarbank pada 29 November 2026"); // memastikan riwayat perusahaan tetap terlihat
    await expect(c.getByTestId("applied-badge-progress")).toContainText("Menunggu persetujuanmu"); // memastikan status persetujuan tertunda tampil di kartu
    await expect(c.getByTestId("applied-link-progress")).toHaveAttribute("href", "/approvals"); // memastikan tautan status mengarahkan pengguna ke halaman /approvals
    await expect(c.getByTestId("job-apply-button")).toBeEnabled(); // memastikan tombol aksi tetap aktif
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lanjutkan lamaran"); // memastikan label tombol berubah menjadi "Lanjutkan lamaran"
  });

  // Menjamin: lowongan yang baru dibuat drafnya (belum diajukan) menampilkan lencana progres dengan tautan ke `/applications` dan tombol aktif "Lanjutkan lamaran".
  // Kenapa penting: memudahkan pelamar melanjutkan draf yang belum selesai tanpa bingung di mana draf tersebut tersimpan.
  // Input: state `seed(backend)`, buka `/jobs`, periksa kartu `Engineering Manager, Tenant Scale: Gitaly`.
  // Harapan: lencana menyebut "Draf sudah dibuat, belum diajukan", tautan mengarah ke `/applications`, dan tombol aktif bertuliskan "Lanjutkan lamaran".
  test("hanya draf: lencana dengan tautan ke Lamaran Saya, tombol tetap aktif dan berganti jadi Lanjutkan lamaran", async ({ app, backend }) => {
    seed(backend); // isi mock backend
    await app.goto("/jobs"); // buka halaman Lowongan
    const c = card(app, "Engineering Manager, Tenant Scale: Gitaly"); // ambil kartu GitLab yang baru berupa draf
    await expect(c.getByTestId("applied-badge-progress")).toContainText("Draf sudah dibuat, belum diajukan"); // memastikan status draf belum diajukan tampil jelas
    await expect(c.getByTestId("applied-link-progress")).toHaveAttribute("href", "/applications"); // memastikan tautan langsung menuju halaman Lamaran Saya (/applications)
    await expect(c.getByTestId("job-apply-button")).toBeEnabled(); // memastikan tombol aksi tetap bisa diklik
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lanjutkan lamaran"); // memastikan tombol mengajak pengguna melanjutkan draf
  });

  // Menjamin: riwayat lamaran kanal manual di perusahaan sama tampil sebagai info posisi lain dengan tombol "Lamar dengan AI" tetap aktif.
  // Kenapa penting: memastikan pencatatan lamaran manual tidak keliru memblokir lowongan posisi lain di perusahaan yang sama.
  // Input: state `seed(backend)`, buka `/jobs`, periksa kartu `Product Analyst` di GoTo.
  // Harapan: lencana perusahaan dan peringatan posisi berbeda tampil, serta tombol "Lamar dengan AI" tetap aktif.
  test("kanal manual: penanda tampil sebagai info posisi lain, tombol tetap aktif", async ({ app, backend }) => {
    seed(backend); // isi mock backend
    await app.goto("/jobs"); // buka halaman Lowongan
    const c = card(app, "Product Analyst"); // ambil kartu GoTo
    await expect(c.getByTestId("applied-badge-company")).toContainText("Sudah melamar ke GoTo pada 29 November 2026"); // memastikan riwayat lamaran manual ke GoTo tetap terdeteksi
    await expect(c.getByTestId("applied-warning")).toContainText("Selama posisinya berbeda, kamu tetap boleh melamar"); // memastikan info bahwa posisi berbeda tetap boleh dilamar tampil
    await expect(c.getByTestId("job-apply-button")).toBeEnabled(); // memastikan tombol lamar tetap aktif
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lamar dengan AI"); // memastikan teks tombol tetap standar "Lamar dengan AI"
  });

  // Menjamin: lowongan tanpa riwayat tampil bersih tanpa penanda, dan halaman `/jobs` mengirim seluruh daftar ID lowongan dalam satu panggilan batch (bukan N+1 request per kartu).
  // Kenapa penting: menjaga performa halaman Lowongan agar tidak membanjiri backend dengan puluhan request terpisah saat merender banyak kartu.
  // Input: state `seed(backend)` berisi 6 lowongan, buka `/jobs`, inspeksi kartu `Software Engineer` (Kong) dan log panggilan `backend.state.appliedStatusCalls`.
  // Harapan: kartu Kong tanpa `applied-markers`, hanya 1 panggilan endpoint status, dan daftar ID yang dikirim persis 6 ID lowongan.
  test("lowongan tanpa riwayat tampil biasa; seluruh daftar dicek dalam satu panggilan", async ({ app, backend }) => {
    seed(backend); // isi 6 lowongan ke mock backend
    await app.goto("/jobs"); // buka halaman Lowongan
    const c = card(app, "Software Engineer"); // ambil kartu Kong yang tidak punya riwayat
    await expect(app.getByTestId("applied-badge-sent")).toHaveCount(1); // memastikan hanya ada 1 kartu berstatus terkirim di seluruh halaman
    await expect(c.getByTestId("job-apply-button")).toHaveText("Lamar dengan AI"); // memastikan tombol kartu tanpa riwayat berlabel standar
    await expect(c.getByTestId("applied-markers")).toHaveCount(0); // memastikan tidak ada elemen penanda riwayat pada kartu ini
    expect(backend.state.appliedStatusCalls).toHaveLength(1); // memastikan seluruh daftar dicek dalam tepat 1 panggilan batch (mencegah N+1 query)
    expect([...backend.state.appliedStatusCalls[0]].sort()).toEqual(JOBS.map((j) => J(j.n)).sort()); // memastikan seluruh 6 UUID lowongan terkirim dalam panggilan batch tunggal tersebut
  });

  // Menjamin: bila endpoint status lamaran gagal, muncul banner peringatan jujur ("belum tentu belum dilamar"), penanda tidak dipalsukan, dan tombol "Coba lagi" memuat ulang status sampai lencana tampil.
  // Kenapa penting: kegagalan jaringan tidak boleh disamarkan seolah pengguna belum pernah melamar (berisiko kirim ganda); pengguna harus diberi tahu dan bisa mencoba ulang tanpa refresh penuh.
  // Input: `appliedStatusFail = true` saat buka `/jobs`, lalu ubah ke `false` dan klik tombol "Coba lagi" di banner.
  // Harapan: banner galat muncul dan penanda kosong saat gagal; sesudah klik "Coba lagi", banner hilang dan lencana terkirim muncul.
  test("penanda gagal dimuat: pengguna diberi tahu, tidak dianggap belum dilamar, dan bisa mencoba lagi", async ({ app, backend }) => {
    seed(backend); // isi data lowongan di mock backend
    backend.state.appliedStatusFail = true; // simulasikan kegagalan endpoint status lamaran
    await app.goto("/jobs"); // buka halaman Lowongan dalam kondisi endpoint gagal
    const banner = app.getByTestId("applied-load-error"); // ambil locator spanduk peringatan galat
    await expect(banner).toContainText("belum tentu belum dilamar"); // memastikan pesan jujur mengingatkan bahwa status belum terverifikasi
    await expect(card(app, "Software Engineer - (AI Native)").getByTestId("applied-markers")).toHaveCount(0); // memastikan tidak ada penanda palsu saat data gagal dimuat

    backend.state.appliedStatusFail = false; // pulihkan mock backend agar percobaan ulang berhasil
    await banner.getByRole("button", { name: "Coba lagi" }).click(); // klik tombol Coba lagi di spanduk galat
    await expect(banner).toHaveCount(0); // memastikan spanduk galat lenyap setelah pemuatan ulang sukses
    await expect(card(app, "Software Engineer - (AI Native)").getByTestId("applied-badge-sent")).toBeVisible(); // memastikan lencana sudah dilamar langsung muncul kembali
  });
});

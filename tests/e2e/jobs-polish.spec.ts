// Spec e2e Playwright untuk /jobs: chip 'Semua' harus melepas penyaring tempat kerja, dan layar tidak tampak macet di keadaan kosong penyaring sebelumnya.
// Konsep: browser sungguhan membuka aplikasi dev, API dipalsukan. Padanan Laravel: Laravel Dusk. aria-pressed menandai tombol yang sedang aktif.
import { expect, test } from "./helpers/test";
import { jobRow } from "./helpers/fixtures"; // pembuat baris lowongan palsu

/**
 * Polesan halaman Lowongan dari uji E2E production 26 November 2026 (Gemini di Brave): chip "Semua" harus melepas
 * penyaring tempat kerja (di sini "Di kantor", yang memakai saringan server yang sama dengan "Remote" dan "Hybrid"),
 * dan layar tidak boleh tampak macet di keadaan kosong milik penyaring sebelumnya sementara jawaban baru belum datang.
 */

// Sumber Greenhouse: sejak 1 Des 2026 halaman Lowongan hanya menampilkan enam portal tanpa login (jobFilters.ts).
// Kelompok tes penyaring tempat kerja.
test.describe("Lowongan: penyaring tempat kerja", () => {
  // Tes: klik Semua melepas penyaring tempat kerja; tombolnya tidak lagi aktif dan daftar kembali.
  test("klik Semua melepas penyaring tempat kerja: tombolnya tidak lagi aktif dan daftar lowongan kembali", async ({ app, backend }) => {
    backend.state.jobs = [ // dua lowongan: satu di kantor, satu remote
      jobRow("job-a", { title: "Staff Finance", company: "PT Alfa", location: "Surabaya", workplace_type: "on-site", status: "active", platform_source: "greenhouse", external_url: "https://job-boards.greenhouse.io/alfa/jobs/1001" }),
      jobRow("job-b", { title: "Remote Engineer", company: "PT Beta", location: "Remote", workplace_type: "remote", status: "active", platform_source: "greenhouse", external_url: "https://job-boards.greenhouse.io/beta/jobs/1002" }),
    ];
    await app.goto("/jobs"); // buka halaman Lowongan
    const group = app.getByRole("group", { name: "Saring lowongan" }); // kelompok tombol saringan
    const onsite = group.getByRole("button", { name: "Di kantor", exact: true }); // tombol 'Di kantor'
    const all = group.getByRole("button", { name: "Semua", exact: true }); // tombol 'Semua'

    await onsite.click(); // klik 'Di kantor'
    await expect(onsite).toHaveAttribute("aria-pressed", "true"); // tombol itu aktif
    await expect(all).toHaveAttribute("aria-pressed", "false"); // 'Semua' tidak aktif

    await all.click(); // klik 'Semua'
    await expect(all).toHaveAttribute("aria-pressed", "true"); // 'Semua' aktif kembali
    await expect(onsite).toHaveAttribute("aria-pressed", "false"); // 'Di kantor' tidak aktif lagi
    // Sesudah jawaban baru datang, kedua lowongan tampil lagi.
    await expect(app.getByRole("list", { name: "Daftar lowongan" })).toBeVisible(); // daftar lowongan tampil
    await expect(app.getByText("Staff Finance")).toBeVisible(); // lowongan pertama tampil lagi
    await expect(app.getByText("Remote Engineer")).toBeVisible(); // lowongan kedua tampil lagi
  });
});

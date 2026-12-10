// Spec e2e Playwright untuk bilah 'Langkah berikutnya' di atas halaman aplikasi: tampil untuk akun baru, bisa disembunyikan, dan tidak tampil di Beranda.
// Konsep: browser sungguhan membuka aplikasi dev, API dipalsukan. Padanan Laravel: Laravel Dusk.
import { expect, test } from "./helpers/test";
 // expect dan test dari helper proyek
// REQ-051 Fase 1 (3 Des 2026): bilah Langkah berikutnya di atas halaman aplikasi.
// Kelompok tes bilah Langkah berikutnya.
test.describe("Bilah Langkah berikutnya", () => {
  // Tes: akun baru; Pengaturan menunjuk ke langkah 1 dengan tombol ke Profil, dan bisa disembunyikan.
  test("akun baru: Pengaturan menunjuk ke langkah 1 dengan tombol ke Profil, dan bisa disembunyikan", async ({ app }) => {
    await app.goto("/settings"); // buka halaman Pengaturan
    const bar = app.getByRole("region", { name: "Langkah berikutnya" }); // bilah berperan region
    await expect(bar).toContainText("Langkah 1 dari 5: Lengkapi profil"); // bilah menyebut langkah 1 dari 5
    await expect(bar.getByRole("link", { name: "Lengkapi profil" })).toHaveAttribute("href", "/profile"); // tautan menuju Profil
    await bar.getByRole("button", { name: "Sembunyikan langkah berikutnya" }).click(); // sembunyikan bilah
    await expect(bar).toHaveCount(0); // bilah hilang
    // Tetap tersembunyi saat pindah halaman dalam sesi yang sama.
    await app.goto("/approvals"); // pindah halaman dalam sesi yang sama
    await expect(app.getByRole("heading", { name: "Persetujuan Lamaran", level: 1 })).toBeVisible(); // halaman Persetujuan terbuka
    await expect(app.getByTestId("next-step-bar")).toHaveCount(0); // bilah tetap tersembunyi
  });

  // Tes: di halaman tujuan langkahnya hanya teks, dan Beranda tidak menampilkan bilah.
  test("di halaman tujuan langkahnya hanya teks, dan Beranda tidak menampilkan bilah", async ({ app }) => {
    await app.goto("/profile"); // buka halaman Profil
    const bar = app.getByTestId("next-step-bar"); // bilah di Profil
    await expect(bar).toContainText("Lengkapi profil"); // langkah ditampilkan sebagai teks
    await expect(bar.getByRole("link")).toHaveCount(0); // tidak ada tautan
    await app.goto("/dashboard"); // buka Beranda
    await expect(app.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(app.getByTestId("next-step-bar")).toHaveCount(0); // Beranda tanpa bilah
  });
});

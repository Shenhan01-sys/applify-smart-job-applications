import { expect, test } from "./helpers/test";

// REQ-051 Fase 1 (3 Des 2026): bilah Langkah berikutnya di atas halaman aplikasi.
test.describe("Bilah Langkah berikutnya", () => {
  test("akun baru: Pengaturan menunjuk ke langkah 1 dengan tombol ke Profil, dan bisa disembunyikan", async ({ app }) => {
    await app.goto("/settings");
    const bar = app.getByRole("region", { name: "Langkah berikutnya" });
    await expect(bar).toContainText("Langkah 1 dari 5: Lengkapi profil");
    await expect(bar.getByRole("link", { name: "Lengkapi profil" })).toHaveAttribute("href", "/profile");
    await bar.getByRole("button", { name: "Sembunyikan langkah berikutnya" }).click();
    await expect(bar).toHaveCount(0);
    // Tetap tersembunyi saat pindah halaman dalam sesi yang sama.
    await app.goto("/approvals");
    await expect(app.getByRole("heading", { name: "Persetujuan Lamaran", level: 1 })).toBeVisible();
    await expect(app.getByTestId("next-step-bar")).toHaveCount(0);
  });

  test("di halaman tujuan langkahnya hanya teks, dan Beranda tidak menampilkan bilah", async ({ app }) => {
    await app.goto("/profile");
    const bar = app.getByTestId("next-step-bar");
    await expect(bar).toContainText("Lengkapi profil");
    await expect(bar.getByRole("link")).toHaveCount(0);
    await app.goto("/dashboard");
    await expect(app.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(app.getByTestId("next-step-bar")).toHaveCount(0);
  });
});

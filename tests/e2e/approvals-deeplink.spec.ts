// Spec e2e Playwright untuk /approvals?periksa=id: tautan langsung membuka layar periksa persetujuan tanpa menyetujuinya.
// Konsep: browser sungguhan membuka aplikasi dev, API dipalsukan. Padanan Laravel: Laravel Dusk. expect.poll mengulang sampai nilainya cocok.
import { expect, test } from "./helpers/test";
import { approval, approvedApproval } from "./helpers/fixtures"; // expect dan test dari helper proyek

// REQ-051 Fase 1 (3 Des 2026): /approvals?periksa=<id> dari tombol "Periksa sekarang" di modal Lamar.
// Kelompok tes tautan langsung ke layar periksa.
test.describe("Persetujuan: tautan langsung ke layar periksa", () => {
  // Tes: membuka layar periksa persetujuan yang diminta, tanpa menyetujui, lalu membersihkan alamat.
  test("membuka layar periksa persetujuan yang diminta, tanpa menyetujui, lalu membersihkan alamat", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1"), approval("apr-2")]; // dua persetujuan menunggu di data tiruan
    await app.goto("/approvals?periksa=apr-2"); // buka dengan parameter periksa
    const dialog = app.getByRole("dialog"); // dialog layar periksa
    await expect(dialog).toBeVisible(); // dialog tampil
    await expect(dialog).toContainText("Frontend Engineer apr-2"); // dialog memuat judul persetujuan yang diminta
    await expect.poll(() => new URL(app.url()).search).toBe(""); // parameter periksa dihapus dari alamat
    // Membuka layar periksa tidak pernah menyetujui apa pun.
    expect(backend.apiCalls.filter((c) => c.method === "POST" && /\/approve$/.test(c.path))).toEqual([]); // membuka layar periksa tidak pernah memanggil endpoint approve
  });

  // Tes: id yang tidak ada atau sudah disetujui menampilkan daftar biasa tanpa dialog.
  test("id yang tidak ada atau sudah disetujui: daftar biasa tanpa dialog", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1")]; // satu persetujuan menunggu
    backend.state.history = [approvedApproval("apr-9")]; // id yang diminta sudah disetujui
    await app.goto("/approvals?periksa=apr-9"); // buka halaman
    await expect(app.getByRole("heading", { name: "Persetujuan Lamaran", level: 1 })).toBeVisible(); // judul halaman tampil
    await expect.poll(() => new URL(app.url()).search).toBe(""); // alamat dibersihkan
    await expect(app.getByRole("dialog")).toHaveCount(0); // tidak ada dialog
  });
});

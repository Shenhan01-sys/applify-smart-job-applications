import { expect, test } from "./helpers/test";
import { approval, approvedApproval } from "./helpers/fixtures";

// REQ-051 Fase 1 (3 Des 2026): /approvals?periksa=<id> dari tombol "Periksa sekarang" di modal Lamar.
test.describe("Persetujuan: tautan langsung ke layar periksa", () => {
  test("membuka layar periksa persetujuan yang diminta, tanpa menyetujui, lalu membersihkan alamat", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1"), approval("apr-2")];
    await app.goto("/approvals?periksa=apr-2");
    const dialog = app.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Frontend Engineer apr-2");
    await expect.poll(() => new URL(app.url()).search).toBe("");
    // Membuka layar periksa tidak pernah menyetujui apa pun.
    expect(backend.apiCalls.filter((c) => c.method === "POST" && /\/approve$/.test(c.path))).toEqual([]);
  });

  test("id yang tidak ada atau sudah disetujui: daftar biasa tanpa dialog", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1")];
    backend.state.history = [approvedApproval("apr-9")];
    await app.goto("/approvals?periksa=apr-9");
    await expect(app.getByRole("heading", { name: "Persetujuan Lamaran", level: 1 })).toBeVisible();
    await expect.poll(() => new URL(app.url()).search).toBe("");
    await expect(app.getByRole("dialog")).toHaveCount(0);
  });
});

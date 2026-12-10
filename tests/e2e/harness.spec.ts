// Tes e2e Playwright untuk "harness" (alat bantu tes) itu sendiri: penjaga lalu lintas keluar dan backend palsu.
// Yang diuji: pelanggaran memang terdeteksi, jadi tes lain tidak lulus tanpa bukti. Source: tests/e2e/helpers/test.ts, mockBackend.ts, offlineGuard.ts.
// Padanan Laravel: Dusk, dengan Http::preventStrayRequests() (tolak permintaan HTTP yang tidak di-fake). Playwright tidak dijalankan di tahap komentar.
import { expect, test } from "./helpers/test";  // expect dan test versi harness: sudah memasang backend palsu dan penjaga

/**
 * Tes untuk harness itu sendiri: bila penjaga lalu lintas atau tiruan tidak bekerja, semua tes lain bisa lulus
 * tanpa bukti. Di sini ditunjukkan bahwa pelanggaran memang terdeteksi.
 */

test.describe("harness", () => {  // describe: kelompok tes harness
  // Permintaan ke host luar harus dibatalkan di browser dan dicatat sebagai pelanggaran (mencegah tes diam-diam memanggil internet).
  test("permintaan ke host luar dibatalkan di peramban dan tercatat sebagai pelanggaran", async ({ app, guard }) => {
    await app.goto("/approvals");  // buka halaman Persetujuan
    const outcome = await app.evaluate(() =>  // jalankan fetch di dalam halaman ke host luar
      fetch("https://api.example.test/leak", { method: "POST", body: "x" }).then(  // POST ke alamat yang tidak diizinkan
        () => "lolos",  // bila lolos, kembalikan teks lolos
        () => "dibatalkan",  // bila dibatalkan penjaga, kembalikan teks dibatalkan
      ),
    );
    expect(outcome).toBe("dibatalkan");  // hasil harus dibatalkan
    expect(guard.blocked).toEqual(["POST https://api.example.test/leak"]);  // pelanggaran tercatat tepat satu
    // Pelanggaran ini disengaja: dikosongkan supaya pemeriksaan penutup fixture tidak ikut gagal.
    guard.blocked.length = 0;  // kosongkan catatan agar pemeriksaan penutup fixture tidak gagal
  });

  // Hanya CSS dan font Google Fonts yang ditoleransi (index.html memuatnya).
  test("hanya CSS dan berkas font dari Google Fonts (perilaku index.html) yang ditoleransi", async ({ app, guard }) => {
    await app.goto("/approvals");  // buka halaman
    expect(guard.blocked).toEqual([]);  // tidak ada pelanggaran
    for (const url of guard.tolerated) expect(new URL(url).hostname).toMatch(/^fonts\.(googleapis|gstatic)\.com$/);  // tiap host yang ditoleransi harus fonts.googleapis atau fonts.gstatic
  });

  // Endpoint API yang belum ditiru dijawab 501 dan dicatat, bukan dijawab kosong diam-diam.
  test("panggilan API yang tidak ditiru dijawab 501 dan dicatat, bukan dijawab diam-diam", async ({ app, backend }) => {
    await app.goto("/approvals");  // buka halaman
    const status = await app.evaluate(() => fetch("/mock-api/api/tidak-ada").then((r) => r.status));  // panggil endpoint yang tidak ada
    expect(status).toBe(501);  // status 501 (Not Implemented)
    expect(backend.unmocked).toEqual(["API GET /api/tidak-ada"]);  // tercatat di daftar unmocked
    backend.unmocked.length = 0;  // kosongkan catatan
  });

  // Endpoint khusus ekstensi tidak boleh dipanggil aplikasi web; bila dipanggil, tercatat sebagai kebocoran.
  test("endpoint ekstensi (/api/extension/*) tidak ditiru: aplikasi web tidak boleh memanggilnya, dan bila memanggil tercatat", async ({ app, backend }) => {
    await app.goto("/approvals");  // buka halaman
    const statuses = await app.evaluate(() =>  // panggil dua endpoint ekstensi sekaligus
      Promise.all([
        fetch("/mock-api/api/extension/answers", { method: "POST", body: "{}" }).then((r) => r.status),  // POST jawaban ekstensi
        fetch("/mock-api/api/extension/documents/apr-1/resume").then((r) => r.status),  // GET dokumen resume ekstensi
      ]),
    );
    expect(statuses).toEqual([501, 501]);  // keduanya 501
    expect(backend.unmocked).toEqual(["API POST /api/extension/answers", "API GET /api/extension/documents/apr-1/resume"]);  // keduanya tercatat
    backend.unmocked.length = 0;  // kosongkan catatan
  });

  // Operator PostgREST (neq) yang belum ditiru harus ditolak dan dicatat, jangan dijawab kosong.
  test("bacaan PostgREST dengan operator yang belum ditiru ditolak dan dicatat, bukan dijawab kosong", async ({ app, backend }) => {
    await app.goto("/approvals");  // buka halaman
    const status = await app.evaluate(() => fetch("/mock-supabase/rest/v1/application_logs?status=neq.success").then((r) => r.status));  // minta log dengan filter neq ke Supabase palsu
    expect(status).toBe(501);  // status 501
    expect(backend.unmocked).toEqual(["SUPABASE GET application_logs: Operator PostgREST belum ditiru: status=neq.success"]);  // pesan catatan menyebut operator yang belum didukung
    backend.unmocked.length = 0;  // kosongkan catatan
  });

  // Tanpa sesi login, Persetujuan dialihkan ke /login: membuktikan sesi palsu yang membuka halaman.
  test("tanpa sesi login, halaman Persetujuan mengalihkan ke /login (sesi palsu memang yang membuka halamannya)", async ({ app }) => {
    // Skrip awal dijalankan berurutan: yang ini mengosongkan sesi yang ditanam fixture.
    await app.addInitScript(() => window.localStorage.clear());  // hapus sesi yang ditanam fixture sebelum halaman dimuat
    await app.goto("/approvals");  // buka halaman terlindungi
    await expect(app).toHaveURL(/\/login\?redirect=%2Fapprovals$/);  // URL berubah ke login dengan parameter redirect
  });
});

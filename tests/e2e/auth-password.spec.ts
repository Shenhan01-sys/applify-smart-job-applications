// Tes e2e Playwright aturan kata sandi baru (src/lib/passwordPolicy.ts) di halaman daftar, masuk, dan reset sandi. Supabase Auth dipalsukan.
// Padanan Laravel: Dusk untuk form registrasi + Http::fake untuk panggilan ke penyedia auth. Playwright tidak dijalankan di tahap komentar.
import type { Page } from "@playwright/test";  // tipe halaman Playwright
import { expect, test } from "./helpers/test";  // expect dan test dengan backend palsu

/**
 * Aturan kata sandi baru (src/lib/passwordPolicy.ts): minimal 8 karakter, berisi huruf dan angka, selaras dengan
 * pengaturan Supabase Auth. Berlaku untuk daftar dan reset sandi. Masuk dengan sandi lama (6 karakter) tidak boleh
 * diblokir di klien. Kode aplikasi asli; Supabase Auth dipalsukan (tests/e2e/helpers).
 */

const POLICY = "Kata sandi minimal 8 karakter dan berisi huruf serta angka.";  // pesan aturan sandi yang diharapkan

const policyAlert = (page: Page) => page.getByRole("alert").filter({ hasText: POLICY });  // helper: cari peringatan dengan pesan aturan

/** Catat panggilan ke endpoint kata sandi Supabase Auth (daftar, masuk, ganti sandi). */
// Helper: catat panggilan ke endpoint kata sandi Supabase Auth (bukan GET).
function watchAuthCalls(page: Page): string[] {
  const calls: string[] = [];  // daftar panggilan
  page.on("request", (r) => {  // dengarkan setiap permintaan
    const { pathname } = new URL(r.url());  // ambil path
    if (/\/auth\/v1\/(signup|token|user)$/.test(pathname) && r.method() !== "GET") calls.push(`${r.method()} ${pathname.replace(/^.*\/auth\/v1/, "/auth/v1")}`);  // simpan bila endpoint sandi dan bukan GET
  });
  return calls;  // kembalikan daftar yang terus bertambah
}

test.describe("Aturan kata sandi baru", () => {  // kelompok tes aturan sandi
  test("daftar: sandi terlalu pendek, tanpa angka, atau tanpa huruf ditolak sebelum dikirim", async ({ app }) => {  // daftar: sandi lemah ditolak sebelum dikirim
    // Halaman daftar dibuka tanpa sesi: skrip ini dijalankan sesudah skrip fixture dan mengosongkan sesi palsunya.
    await app.addInitScript(() => window.localStorage.clear());  // kosongkan sesi palsu agar halaman daftar terbuka
    const calls = watchAuthCalls(app);  // pasang pencatat
    await app.goto("/login?mode=daftar");  // buka mode daftar
    await app.locator("#login-email").fill("baru@example.test");  // isi email

    for (const weak of ["abc12", "abcdefgh", "12345678"]) {  // tiga sandi lemah
      await app.locator("#login-password").fill(weak);  // isi sandi
      await app.getByRole("button", { name: "Daftar Sekarang" }).click();  // klik Daftar
      await expect(policyAlert(app)).toBeVisible();  // peringatan aturan tampil
    }
    await expect(app.locator("#login-password-hint")).toContainText("Minimal 8 karakter");  // petunjuk minimal 8 karakter
    expect(calls, "tidak boleh ada permintaan ke Supabase Auth").toEqual([]);  // tidak ada permintaan ke Supabase
  });

  test("daftar: sandi memenuhi aturan dikirim ke Supabase, dan galat weak_password dari server memakai pesan yang sama", async ({ app, backend }) => {  // daftar: sandi sah dikirim; weak_password dari server memakai pesan yang sama
    await app.addInitScript(() => window.localStorage.clear());  // kosongkan sesi
    backend.override("POST /auth/v1/signup", {  // server menolak dengan weak_password
      status: 422,
      body: { code: 422, error_code: "weak_password", msg: "Password is known to be weak and easy to guess", weak_password: { reasons: ["characters"] } },
    });
    const calls = watchAuthCalls(app);  // pasang pencatat
    await app.goto("/login?mode=daftar");
    await app.locator("#login-email").fill("baru@example.test");
    await app.locator("#login-password").fill("abcdefg1");  // isi sandi sah
    await app.getByRole("button", { name: "Daftar Sekarang" }).click();  // klik Daftar

    await expect(policyAlert(app)).toBeVisible();  // peringatan aturan tampil
    expect(calls).toEqual(["POST /auth/v1/signup"]);  // permintaan signup terkirim
  });

  test("masuk: sandi lama 6 karakter tidak divalidasi aturan baru dan tetap dikirim ke Supabase", async ({ app, backend }) => {  // masuk: sandi lama 6 karakter tidak diblokir aturan baru
    await app.addInitScript(() => window.localStorage.clear());  // kosongkan sesi
    backend.override("POST /auth/v1/token", {  // server menolak kredensial
      status: 400,
      body: { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" },
    });
    const calls = watchAuthCalls(app);  // pasang pencatat
    await app.goto("/login");
    await app.locator("#login-email").fill("lama@example.test");
    await app.locator("#login-password").fill("abc123");  // isi sandi lama
    await expect(app.locator("#login-password-hint")).toHaveCount(0);  // tanpa petunjuk sandi
    await app.getByRole("button", { name: "Masuk", exact: true }).click();  // klik Masuk

    // Jawaban server yang diterjemahkan, bukan pesan aturan sandi baru.
    await expect(app.getByRole("alert").filter({ hasText: "Email atau kata sandi salah" })).toBeVisible();  // galat server diterjemahkan
    await expect(policyAlert(app)).toHaveCount(0);  // bukan pesan aturan sandi baru
    expect(calls).toEqual(["POST /auth/v1/token"]);  // permintaan token terkirim
  });

  test("reset sandi: aturan yang sama sebelum dikirim, dan weak_password dari server dipetakan ke pesan itu", async ({ app, backend }) => {  // reset sandi: aturan sama sebelum dikirim
    backend.override("PUT /auth/v1/user", {  // server menolak PUT user
      status: 422,
      body: { code: 422, error_code: "weak_password", msg: "Password should contain letters and digits", weak_password: { reasons: ["characters"] } },
    });
    const calls = watchAuthCalls(app);  // pasang pencatat
    await app.goto("/reset-password?type=recovery");  // buka halaman reset
    const submit = app.getByRole("button", { name: "Simpan kata sandi baru" });  // tombol simpan
    await expect(submit).toBeVisible();  // tombol terlihat

    await app.locator("#new-password").fill("abc12");  // isi sandi lemah
    await app.locator("#confirm-password").fill("abc12");  // konfirmasi sama
    await submit.click();  // klik simpan
    await expect(policyAlert(app)).toBeVisible();  // peringatan aturan tampil
    expect(calls, "sandi yang melanggar aturan tidak dikirim").toEqual([]);  // tidak ada permintaan

    // Memenuhi aturan klien tetapi ditolak server: pesan yang sama, bukan teks Inggris mentah.
    await app.locator("#new-password").fill("abcdefg1");  // isi sandi sah
    await app.locator("#confirm-password").fill("abcdefg1");
    await submit.click();  // klik simpan
    await expect(policyAlert(app)).toBeVisible();  // peringatan dari pemetaan weak_password
    expect(calls).toEqual(["PUT /auth/v1/user"]);  // permintaan PUT terkirim
  });
});

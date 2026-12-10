// Helper e2e Playwright: membuat 'test' khusus proyek dengan fixture app (halaman sudah login palsu), backend (tiruan API) dan guard (penjaga jaringan luar).
// Konsep: fixture Playwright (test.extend) adalah penyiapan per tes yang disuntikkan lewat parameter, mirip setUp() atau factory di Laravel Dusk; setelah tes selesai bagian sesudah use() dijalankan sebagai pemeriksaan wajib.
// Tidak ada server sungguhan: semua permintaan jaringan dicegat dan dijawab data palsu, jadi tes aman dijalankan tanpa menyentuh produksi.
import { expect, test as base, type Page } from "@playwright/test";
import { SUPABASE_STORAGE_KEY, TEST_USER_EMAIL, TEST_USER_ID } from "./constants"; // expect dan test dasar dari Playwright, plus tipe Page (halaman browser)
import { MockBackend, authUser } from "./mockBackend"; // konstanta pengguna dan kunci sesi palsu
import { OfflineGuard } from "./offlineGuard"; // tiruan backend dan pembuat objek pengguna Supabase palsu
 // penjaga yang memblokir permintaan ke luar mesin uji
/** JWT palsu (tanpa tanda tangan sungguhan) supaya supabase-js bisa membacanya. */
function fakeJwt(expSeconds: number): string { // membuat JWT palsu agar supabase-js bisa membaca isinya (tanpa tanda tangan sungguhan)
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url"); // pembantu base64url untuk bagian header dan payload
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: TEST_USER_ID, role: "authenticated", email: TEST_USER_EMAIL, exp: expSeconds })}.fake-signature`; // susun header.payload.signature palsu
}

export const TEST_ACCESS_TOKEN = fakeJwt(Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600); // token akses palsu berumur sepuluh tahun

function sessionJson(): string { // sesi login palsu dalam bentuk JSON seperti yang disimpan supabase-js
  const expiresAt = Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600; // waktu kedaluwarsa sepuluh tahun lagi
  return JSON.stringify({ // susunan sesi
    access_token: TEST_ACCESS_TOKEN, // token akses palsu
    token_type: "bearer",
    expires_in: 10 * 365 * 24 * 3600,
    expires_at: expiresAt,
    refresh_token: "fake-refresh-token",
    user: authUser(), // objek pengguna Supabase palsu
  });
}

interface Fixtures { // tipe fixture yang tersedia di setiap tes
  backend: MockBackend; // tiruan backend: menjawab semua panggilan API dan Supabase
  guard: OfflineGuard; // penjaga jaringan: mencatat permintaan keluar yang diblokir dan galat halaman
  /** Halaman dengan sesi login palsu di localStorage, tiruan backend, dan penjaga luring terpasang. */
  app: Page; // halaman browser siap pakai: sudah punya sesi login palsu
}

export const test = base.extend<Fixtures>({ // memperluas test dasar dengan fixture proyek
  backend: async ({}, use) => { // fixture backend: satu tiruan baru per tes
    await use(new MockBackend()); // use() menyerahkan nilai ke tes
  },
  guard: async ({}, use) => { // fixture guard: satu penjaga baru per tes
    await use(new OfflineGuard()); // buat penjaga
  },
  app: async ({ page, context, backend, guard }, use) => { // fixture app menggabungkan page, backend, dan guard
    await guard.install(context, page); // pasang penjaga di konteks dan halaman
    await backend.install(page); // pasang tiruan backend (mencegat permintaan)
    await page.addInitScript( // skrip yang dijalankan sebelum halaman apa pun dimuat
      ([key, value]) => { // isi localStorage dengan sesi palsu agar aplikasi menganggap pengguna sudah login
        try {
          window.localStorage.setItem(key, value); // tulis sesi ke localStorage
        } catch {
          /* halaman tanpa localStorage: tes akan gagal dengan sendirinya */
        }
      },
      [SUPABASE_STORAGE_KEY, sessionJson()] as const, // argumen skrip: kunci dan nilai sesi
    );

    await use(page); // serahkan halaman ke tes

    // Pemeriksaan wajib di setiap tes: tidak ada permintaan ke luar 127.0.0.1, tidak ada panggilan yang tidak
    // ditiru, dan tidak ada galat JavaScript yang tak tertangkap.
    expect(guard.blocked, "permintaan ke host selain 127.0.0.1 (dibatalkan)").toEqual([]); // cek wajib: tidak ada permintaan ke host luar
    expect(backend.unmocked, "panggilan API atau Supabase yang tidak ditiru").toEqual([]); // cek wajib: tidak ada panggilan API yang lupa ditiru
    expect(guard.pageErrors, "galat JavaScript yang tak tertangkap").toEqual([]); // cek wajib: tidak ada galat JavaScript yang lolos
  },
});

export { expect }; // ekspor ulang expect agar spec cukup mengimpor dari satu tempat

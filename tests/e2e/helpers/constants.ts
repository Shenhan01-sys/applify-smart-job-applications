// Helper e2e Playwright: konstanta bersama antara playwright.config.ts dan semua helper (alamat aplikasi uji, awalan API palsu, identitas pengguna palsu).
// Padanan Laravel Dusk: nilai di .env.dusk dan konstanta seperti user factory tetap. Semua nilai di sini palsu, tidak ada kunci atau akun sungguhan.
/** Nilai bersama antara playwright.config.ts dan helper. Semuanya palsu dan hanya hidup di 127.0.0.1. */

// E2E_PORT: beberapa worktree bisa menjalankan e2e bersamaan tanpa berebut port (REQ-049, 3 Des 2026).
export const APP_PORT = Number(process.env.E2E_PORT ?? 5199); // port aplikasi uji; bisa diganti lewat variabel lingkungan agar beberapa worktree tidak berebut port
export const APP_URL = `http://127.0.0.1:${APP_PORT}`; // alamat dasar aplikasi yang dibuka browser uji

/** Awalan jalur yang dicegat page.route. Tidak ada server di belakangnya. */
export const API_PREFIX = "/mock-api"; // jalur API backend palsu yang dicegat Playwright (page.route)
export const SUPABASE_PREFIX = "/mock-supabase"; // jalur Supabase palsu yang dicegat

export const API_URL = `${APP_URL}${API_PREFIX}`;
export const SUPABASE_URL = `${APP_URL}${SUPABASE_PREFIX}`; // alamat lengkap Supabase palsu

/** Bukan kunci sungguhan. supabase-js hanya membutuhkan string. */
export const SUPABASE_ANON_KEY = "test-anon-key-not-a-secret";

export const TEST_USER_ID = "11111111-1111-4111-8111-111111111111"; // id pengguna uji tetap
export const TEST_USER_EMAIL = "penguji@example.test";

/** supabase-js menyimpan sesi di localStorage dengan kunci `sb-<label pertama hostname>-auth-token`. */
export const SUPABASE_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`; // kunci localStorage tempat supabase-js menyimpan sesi, diturunkan dari host Supabase palsu

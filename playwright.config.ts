import { existsSync, readdirSync } from "node:fs"; // fungsi sistem berkas (cek keberadaan dan baca isi folder)
import { homedir } from "node:os"; // folder rumah pengguna
import { join } from "node:path"; // penyambung jalur file
import { defineConfig } from "@playwright/test"; // fungsi pembantu agar editor memberi petunjuk tipe konfigurasi
import { API_URL, APP_PORT, APP_URL, SUPABASE_ANON_KEY, SUPABASE_URL } from "./tests/e2e/helpers/constants"; // konstanta alamat dan kunci palsu yang dipakai bersama semua tes E2E

/**
 * Smoke tests untuk halaman Persetujuan dan Lamaran Saya. Backend dan Supabase dipalsukan seluruhnya lewat
 * page.route (tests/e2e/helpers): tidak ada lalu lintas ke luar 127.0.0.1.
 *
 * Playwright 1.60 mencari Chromium revisi 1223 yang tidak terpasang di mesin ini (dan `playwright install`
 * mengunduh dari jaringan), jadi peramban dipilih sendiri: PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, lalu Google
 * Chrome di macOS, lalu Chromium dari cache ms-playwright, lalu jalur Chromium di Linux.
 */
function findChromiumInCache(): string | undefined { // cari Chromium di folder cache Playwright (khusus macOS)
  const cache = join(homedir(), "Library", "Caches", "ms-playwright"); // jalur folder cache Playwright
  if (!existsSync(cache)) return undefined; // tidak ada cache: tidak ketemu
  const dirs = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse(); // ambil folder bernama chromium-<angka>, urut dari revisi terbaru
  for (const dir of dirs) { // telusuri tiap revisi
    for (const rel of [ // telusuri jalur biner yang mungkin
      "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium", // jalur biner Chromium macOS ARM
      "chrome-mac/Chromium.app/Contents/MacOS/Chromium", // jalur biner Chromium macOS lama
      "chrome-mac-x64/Chromium.app/Contents/MacOS/Chromium", // jalur biner Chromium macOS Intel
      "chrome-linux/chrome", // jalur biner Chromium Linux
    ]) {
      const candidate = join(cache, dir, rel); // jalur lengkap kandidat
      if (existsSync(candidate)) return candidate; // ada di disk: pakai
    }
  }
  return undefined; // tidak ketemu
}

function resolveExecutable(): string | undefined { // pilih peramban untuk tes E2E sesuai urutan prioritas
  const fromEnv = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH; // variabel lingkungan bila diisi
  if (fromEnv) return fromEnv; // dipakai bila ada
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; // jalur Google Chrome di macOS
  if (existsSync(chrome)) return chrome; // dipakai bila terpasang
  const cached = findChromiumInCache(); // Chromium dari cache Playwright
  if (cached) return cached; // dipakai bila ada
  return ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"].find((p) => existsSync(p)); // terakhir coba jalur peramban di Linux; undefined bila tidak ada
}

export default defineConfig({ // konfigurasi Playwright
  testDir: "./tests/e2e", // folder tes E2E
  // Pola nama berkas tes: semua berkas berakhiran .spec.ts di folder mana pun.
  testMatch: "**/*.spec.ts",
  outputDir: "./test-results", // folder hasil (tangkapan layar saat gagal)
  workers: 1, // satu worker: tes berjalan berurutan
  retries: 0, // tidak mengulang tes yang gagal
  timeout: 45_000, // batas waktu satu tes: 45 detik
  expect: { timeout: 10_000 }, // batas waktu tiap pemeriksaan expect: 10 detik
  reporter: [["list"]], // laporan berupa daftar di terminal
  fullyParallel: false, // file tes tidak dijalankan paralel
  use: { // pengaturan peramban
    baseURL: APP_URL, // alamat dasar aplikasi
    headless: true, // tanpa jendela
    locale: "id-ID", // bahasa peramban Indonesia
    timezoneId: "Asia/Jakarta", // zona waktu WIB
    trace: "off", // tanpa jejak
    screenshot: "only-on-failure", // simpan tangkapan layar hanya bila tes gagal
    launchOptions: { // opsi saat meluncurkan peramban
      executablePath: resolveExecutable(), // jalur peramban yang dipilih fungsi di atas
      // Tes berjalan di dalam sandbox-exec macOS: Chrome tidak bisa membuat sandbox-nya sendiri di sana.
      args: ["--no-sandbox", "--disable-background-networking", "--disable-component-update", "--no-first-run"], // argumen peluncuran: tanpa sandbox Chrome, tanpa jaringan latar, tanpa pembaruan komponen, tanpa layar sambutan
    },
  },
  webServer: { // server yang dihidupkan sebelum tes
    command: `npx vite dev --host 127.0.0.1 --port ${APP_PORT} --strictPort`, // jalankan Vite dev di 127.0.0.1 pada port tes; --strictPort gagal bila port dipakai
    url: APP_URL, // tes menunggu sampai alamat ini bisa dibuka
    reuseExistingServer: false, // selalu mulai server baru
    timeout: 120_000, // batas waktu menunggu server: 120 detik
    stdout: "ignore", // keluaran standar server disembunyikan
    stderr: "pipe", // kesalahan server tetap ditampilkan
    env: { // variabel lingkungan untuk server tes
      // Alamat backend dan Supabase menunjuk ke asal 127.0.0.1 yang sama dengan aplikasi; page.route mencegatnya.
      VITE_API_URL: API_URL, // alamat backend palsu
      VITE_SUPABASE_URL: SUPABASE_URL, // alamat Supabase palsu
      VITE_SUPABASE_ANON_KEY: SUPABASE_ANON_KEY, // kunci anon Supabase palsu
      // Jalur kode sungguhan, bukan mode demo aplikasi.
      VITE_MOCK_MODE: "false", // matikan mode demo aplikasi
      VITE_ENABLE_BILLING: "false", // matikan fitur penagihan
    },
  },
});

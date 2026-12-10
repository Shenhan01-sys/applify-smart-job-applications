/**
 * appConfig.ts : pembaca konfigurasi build frontend (variabel lingkungan Vite) dan saklar fitur.
 *
 * PERAN
 * Frontend Applify dibangun oleh Vite. Nilai yang diatur saat build lewat berkas `.env` atau pengaturan hosting
 * (variabel berawalan `VITE_`) dibaca di sini lewat `import.meta.env`, lalu dibungkus menjadi fungsi kecil yang
 * mudah dipakai dan mudah diuji: alamat server otomasi, mode demo, saklar tagihan, dan saklar fitur kunci API sendiri (BYOK).
 *
 * POSISI DI ALUR APPLIFY
 * - `getApiBaseUrl()` dipanggil `src/services/automationApi.ts` (dan service lain) sebagai awalan semua URL ke backend Fastify.
 * - `isMockMode()` dipanggil banyak service dan hook (mis. `useSubscription.ts`, `formAnswerService.ts`) untuk memilih data
 *   contoh alih-alih server (mode demo).
 * - `isBillingEnabled()` dipakai `src/routes/settings.tsx`, `src/routes/index.tsx`, `src/routes/subscription.tsx`
 *   untuk menyembunyikan langganan dan pembayaran.
 * - `isByokUiEnabled()` dipakai `src/routes/settings.tsx` dan `src/components/help/helpContent.ts`.
 * - `ApiConfigError` ditangkap oleh `describeApiError` di `src/lib/apiErrors.ts` yang menampilkan pesannya apa adanya.
 * - File ini tidak mengimpor modul lain. Contoh nama variabel ada di `.env.example` di akar folder frontend.
 *
 * ANALOGI LARAVEL / MYSQL
 * Padanan `config/app.php` + fungsi `env('APP_URL')` + berkas `.env` di Laravel. Perbedaan penting: variabel Vite
 * "dibakar" ke dalam file JavaScript saat build, jadi nilainya tidak bisa diganti di server tanpa build ulang,
 * dan siapa pun bisa membacanya di browser. Karena itu jangan simpan rahasia (kata sandi, kunci privat) di variabel `VITE_`.
 *
 * DAFTAR ISI
 * - `AppEnv`             : tipe objek variabel lingkungan yang dikenali.
 * - `DEV_API_URL`        : alamat bawaan server saat pengembangan lokal.
 * - `ApiConfigError`     : galat bila build produksi tidak punya alamat server.
 * - `flagOn`             : mengubah teks "true" menjadi boolean.
 * - `resolveApiBaseUrl`  : logika murni memilih alamat server dari `env`.
 * - `readEnv`            : pembungkus pembaca `import.meta.env` (aman di Node).
 * - `isMockMode`, `isBillingEnabled`, `byokUiEnabled`, `isByokUiEnabled`, `getApiBaseUrl` : fungsi yang dipakai pemanggil.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa `resolveApiBaseUrl` menerima parameter `env`, padahal bisa langsung membaca `import.meta.env`?"
 *    Jawab: supaya bisa diuji. `node --test` tidak punya `import.meta.env`, jadi tes cukup memberikan objek `env`
 *    buatan. Pembungkus `readEnv()` baru membaca `import.meta.env` ketika fungsinya dipanggil.
 * 2. "Apa yang terjadi di produksi bila `VITE_API_URL` kosong?"
 *    Jawab: `resolveApiBaseUrl` mengembalikan `null` (karena `DEV` bernilai false), lalu `getApiBaseUrl` melempar
 *    `ApiConfigError`. Aplikasi tidak diam-diam memanggil `localhost:4000` di komputer pengguna.
 * 3. "Kenapa saklar hanya aktif bila nilainya tepat teks true?"
 *    Jawab: variabel lingkungan selalu berupa teks. Menerima hanya teks true mencegah nilai seperti `"false"`,
 *    `"0"`, atau kosong dianggap menyala. Nilai tak dikenal berarti mati.
 */

/**
 * Konfigurasi build yang dibaca dari variabel lingkungan Vite.
 *
 * Fungsi murni (`resolveApiBaseUrl`, `flagOn`) menerima objek `env` supaya bisa dites dengan `node --test`,
 * yang tidak punya `import.meta.env`. Pembungkus di bawahnya membaca `import.meta.env` saat dipanggil,
 * bukan saat modul dimuat.
 */

/**
 * Bentuk objek variabel lingkungan yang dikenali file ini. Semua opsional (`?`): variabel yang tidak diatur bernilai `undefined`.
 * Nilai saklar selalu teks ("true" untuk menyala).
 */
export interface AppEnv {
  VITE_API_URL?: string; // alamat dasar API backend
  VITE_MOCK_MODE?: string; // "true" berarti mode demo (data contoh)
  VITE_ENABLE_BILLING?: string; // "true" berarti fitur tagihan tampil
  /** Kunci API sendiri (BYOK) di antarmuka. Bawaan mati sejak REQ-049 (3 Des 2026). */
  VITE_ENABLE_BYOK_UI?: string;
  /** true hanya pada `vite dev`; false pada build produksi */
  DEV?: boolean;
}

// Dugaan: port 4000 adalah port server backend Fastify yang dijalankan lokal saat pengembangan (angkanya tidak dijelaskan di komentar lama).
// Kalau diubah: harus sama dengan port backend lokal, atau `vite dev` tidak bisa menghubungi server.
/** Alamat server otomasi bawaan, hanya dipakai saat pengembangan lokal. */
export const DEV_API_URL = "http://localhost:4000";

/**
 * Galat konfigurasi: dilempar `getApiBaseUrl()` saat build produksi tidak punya `VITE_API_URL`.
 * `extends Error` = kelas galat turunan. Properti `code = "api_not_configured"` adalah penanda yang dicek `describeApiError`
 * (`src/lib/apiErrors.ts`) supaya pesan Indonesia di bawah ditampilkan apa adanya.
 * Kalau diubah: mengganti nilai `code` membuat `describeApiError` tidak lagi mengenalinya.
 */
/** Dilempar saat build produksi tidak punya VITE_API_URL. Pesannya dibaca pengguna, jadi berbahasa Indonesia. */
export class ApiConfigError extends Error {
  // Kode tetap "api_not_configured" supaya describeApiError mengenalinya.
  code = "api_not_configured";
  // Konstruktor tanpa parameter: pesannya tetap.
  constructor() {
    // Teruskan pesan ke kelas induk Error.
    super(
      "Alamat server Applify belum diatur pada versi aplikasi ini (VITE_API_URL kosong), jadi fitur yang butuh server tidak bisa dipakai. " + // kalimat pertama: VITE_API_URL kosong, fitur server tidak jalan
        "Ini masalah konfigurasi, bukan kesalahanmu. Hubungi pengelola aplikasi.", // kalimat kedua: ini masalah konfigurasi, bukan salah pengguna
    );
    // Nama kelas untuk pemeriksaan galat.
    this.name = "ApiConfigError";
  }
}

/**
 * Mengubah nilai variabel lingkungan (teks atau `undefined`) menjadi boolean. Hanya teks persis "true" yang bernilai true.
 * Kalau diubah: menerima mis. "1" atau "yes" mengubah semua saklar di file ini sekaligus.
 */
export const flagOn = (value: string | undefined): boolean => value === "true";

/**
 * Logika murni: memilih alamat dasar server dari objek `env`.
 *
 * Parameter: `env` (bentuk `AppEnv`). Nilai kembali: alamat tanpa garis miring di ujung, atau `null`.
 * Langkah: (1) bila `VITE_API_URL` terisi (setelah dipangkas spasinya) pakai itu; (2) bila tidak dan `DEV` true
 * (mode `vite dev`) pakai `DEV_API_URL`; (3) selain itu `null` agar pemanggil melempar galat konfigurasi.
 * Kalau diubah: menghapus cabang `DEV` membuat pengembangan lokal wajib mengisi `VITE_API_URL`; mengubah
 * cabang terakhir menjadi `return DEV_API_URL` membuat produksi yang lupa konfigurasi memanggil komputer pengguna sendiri.
 */
/**
 * Alamat dasar server otomasi. VITE_API_URL yang diisi selalu menang. Tanpa itu, localhost:4000 hanya
 * dipakai saat `vite dev`; di build produksi hasilnya null supaya pemanggil menampilkan galat konfigurasi
 * dan tidak diam-diam memanggil komputer pengguna.
 */
export function resolveApiBaseUrl(env: AppEnv): string | null {
  // `?.` = hanya jalankan `.trim()` bila `VITE_API_URL` ada (bukan undefined). `trim()` membuang spasi di awal dan akhir.
  const fromEnv = env.VITE_API_URL?.trim();
  // Regex `/\/+$/`: `\/` = satu karakter garis miring, `+` = satu atau lebih berturut-turut, `$` = di akhir teks.
  // Jadi "https://api.contoh.com///" menjadi "https://api.contoh.com". Mencegah URL ganda `//api/...` saat digabung dengan jalur.
  // String kosong dianggap falsy, jadi variabel yang diisi spasi saja jatuh ke cabang berikutnya.
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  // `DEV` bernilai true hanya saat `vite dev`; pada build produksi bernilai false.
  if (env.DEV) return DEV_API_URL;
  // Tanpa alamat dan bukan mode dev: null (alamat tidak ditebak).
  return null;
}

/**
 * Membaca `import.meta.env` (objek variabel lingkungan yang disuntikkan Vite saat build) pada saat dipanggil.
 * Nilai kembali: objek `AppEnv`, atau `{}` bila `import.meta.env` tidak ada (mis. saat tes di Node).
 */
function readEnv(): AppEnv {
  // `as unknown as X` = dua kali type assertion: dipaksa lewat `unknown` karena TypeScript tidak mau mengubah tipe
  // `ImportMeta` langsung ke tipe lain. `?? {}` memberi objek kosong bila `env` undefined. Hasil akhir dipaksa jadi `AppEnv`.
  // `import.meta.env` tidak ada di Node (tes), jadi dijaga agar modul tetap bisa diimpor di sana.
  return ((import.meta as unknown as { env?: AppEnv }).env ?? {}) as AppEnv;
}

/**
 * Mode demo: true bila `VITE_MOCK_MODE` bernilai "true". Service yang mendukungnya mengembalikan data contoh
 * (`src/mocks/`) dan tidak memanggil server. Kalau diubah: bila mode demo menyala di build produksi, pengguna melihat data palsu.
 */
export const isMockMode = (): boolean => flagOn(readEnv().VITE_MOCK_MODE);

// (Komentar lama tepat di bawah menjelaskan alasan saklar ini.) Fungsi dipanggil tiap render komponen yang memakainya; nilainya tetap selama aplikasi berjalan.
/** Langganan dan pembayaran disembunyikan kecuali VITE_ENABLE_BILLING bernilai "true". */
export const isBillingEnabled = (): boolean => flagOn(readEnv().VITE_ENABLE_BILLING);

/**
 * Saklar fitur kunci API sendiri (BYOK). `byokUiEnabled(env)` adalah versi murni (mudah dites dengan objek `env`
 * buatan), `isByokUiEnabled()` membacakan `env` asli. Penjelasan keputusan produk ada di komentar lama tepat di bawah.
 */
// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/byokHidden.test.ts) | E2E BELUM
/**
 * Fitur kunci API sendiri (BYOK) disembunyikan dari antarmuka kecuali VITE_ENABLE_BYOK_UI bernilai "true"
 * (REQ-049, keputusan Hans 3 Des 2026). Kode backend, rute /api/llm-keys, dan data tidak diubah; untuk
 * menampilkannya lagi cukup set variabel ini saat build.
 */
export const byokUiEnabled = (env: AppEnv): boolean => flagOn(env.VITE_ENABLE_BYOK_UI);
export const isByokUiEnabled = (): boolean => byokUiEnabled(readEnv()); // versi tanpa argumen: baca env aktif lalu cek

/**
 * Alamat dasar server otomasi untuk dipakai membangun URL, mis. `${getApiBaseUrl()}/api/automation/search`.
 * Nilai kembali: alamat (`string`). Melempar `ApiConfigError` bila alamat tidak ada (build produksi tanpa `VITE_API_URL`).
 * Kalau diubah: mengembalikan teks kosong alih-alih melempar membuat permintaan jatuh ke alamat relatif (halaman frontend sendiri).
 */
/** Alamat dasar server otomasi, atau lempar ApiConfigError bila build produksi tidak mengaturnya. */
export function getApiBaseUrl(): string {
  // Cari alamat dasar dari env aktif.
  const url = resolveApiBaseUrl(readEnv());
  // Tanpa alamat: lempar ApiConfigError (pesan jelas, bukan fetch ke alamat yang salah).
  if (!url) throw new ApiConfigError();
  // Kembalikan alamat.
  return url;
}

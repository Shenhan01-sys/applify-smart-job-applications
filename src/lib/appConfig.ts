/**
 * Konfigurasi build yang dibaca dari variabel lingkungan Vite.
 *
 * Fungsi murni (`resolveApiBaseUrl`, `flagOn`) menerima objek `env` supaya bisa dites dengan `node --test`,
 * yang tidak punya `import.meta.env`. Pembungkus di bawahnya membaca `import.meta.env` saat dipanggil,
 * bukan saat modul dimuat.
 */

export interface AppEnv {
  VITE_API_URL?: string;
  VITE_MOCK_MODE?: string;
  VITE_ENABLE_BILLING?: string;
  /** Kunci API sendiri (BYOK) di antarmuka. Bawaan mati sejak REQ-049 (3 Des 2026). */
  VITE_ENABLE_BYOK_UI?: string;
  /** true hanya pada `vite dev`; false pada build produksi */
  DEV?: boolean;
}

/** Alamat server otomasi bawaan, hanya dipakai saat pengembangan lokal. */
export const DEV_API_URL = "http://localhost:4000";

/** Dilempar saat build produksi tidak punya VITE_API_URL. Pesannya dibaca pengguna, jadi berbahasa Indonesia. */
export class ApiConfigError extends Error {
  code = "api_not_configured";
  constructor() {
    super(
      "Alamat server Applify belum diatur pada versi aplikasi ini (VITE_API_URL kosong), jadi fitur yang butuh server tidak bisa dipakai. " +
        "Ini masalah konfigurasi, bukan kesalahanmu. Hubungi pengelola aplikasi.",
    );
    this.name = "ApiConfigError";
  }
}

export const flagOn = (value: string | undefined): boolean => value === "true";

/**
 * Alamat dasar server otomasi. VITE_API_URL yang diisi selalu menang. Tanpa itu, localhost:4000 hanya
 * dipakai saat `vite dev`; di build produksi hasilnya null supaya pemanggil menampilkan galat konfigurasi
 * dan tidak diam-diam memanggil komputer pengguna.
 */
export function resolveApiBaseUrl(env: AppEnv): string | null {
  const fromEnv = env.VITE_API_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  if (env.DEV) return DEV_API_URL;
  return null;
}

function readEnv(): AppEnv {
  // `import.meta.env` tidak ada di Node (tes), jadi dijaga agar modul tetap bisa diimpor di sana.
  return ((import.meta as unknown as { env?: AppEnv }).env ?? {}) as AppEnv;
}

export const isMockMode = (): boolean => flagOn(readEnv().VITE_MOCK_MODE);

/** Langganan dan pembayaran disembunyikan kecuali VITE_ENABLE_BILLING bernilai "true". */
export const isBillingEnabled = (): boolean => flagOn(readEnv().VITE_ENABLE_BILLING);

// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/byokHidden.test.ts) | E2E BELUM
/**
 * Fitur kunci API sendiri (BYOK) disembunyikan dari antarmuka kecuali VITE_ENABLE_BYOK_UI bernilai "true"
 * (REQ-049, keputusan Hans 3 Des 2026). Kode backend, rute /api/llm-keys, dan data tidak diubah; untuk
 * menampilkannya lagi cukup set variabel ini saat build.
 */
export const byokUiEnabled = (env: AppEnv): boolean => flagOn(env.VITE_ENABLE_BYOK_UI);
export const isByokUiEnabled = (): boolean => byokUiEnabled(readEnv());

/** Alamat dasar server otomasi, atau lempar ApiConfigError bila build produksi tidak mengaturnya. */
export function getApiBaseUrl(): string {
  const url = resolveApiBaseUrl(readEnv());
  if (!url) throw new ApiConfigError();
  return url;
}

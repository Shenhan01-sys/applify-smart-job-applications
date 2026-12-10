/**
 * supabase/functions/_shared/byok-providers.ts : DAFTAR PRESET penyedia model AI untuk fitur BYOK ("Bring Your Own
 * Key", pengguna memakai kunci API miliknya sendiri) di sisi Edge Function.
 *
 * PERAN FILE
 * Menyimpan, untuk tiap penyedia (OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek, Moonshot, MiMo, Numes,
 * CrowLLM, dst.): id, format API, URL endpoint chat, dan model bawaan. Aturan keamanan utamanya: URL ditulis TETAP
 * di kode ini dan tidak pernah berasal dari pengguna atau database. Kalau pengguna boleh menentukan URL, server
 * bisa disuruh memanggil alamat internal (serangan SSRF, Server-Side Request Forgery). Hanya `https://` yang diterima.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini TypeScript murni tanpa impor.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/_shared/byok.ts (menyusun rantai model dari kunci milik pengguna), yang
 * dipakai supabase/functions/generate-application/index.ts. Salinan di backend: backend/services/byok-providers.ts
 * (id, format, dan `verified` harus sama; dijaga tests/byokEdge.test.ts dan tests/llmKeys.test.ts di frontend).
 * Analogi Laravel: seperti file `config/services.php` berisi daftar layanan eksternal beserta URL dasarnya, tetapi
 * ditulis sebagai konstanta TypeScript.
 *
 * DAFTAR ISI
 *   - ByokFormat, ByokPreset : tipe untuk format API dan bentuk satu preset.
 *   - ANTHROPIC_VERSION      : nilai header `anthropic-version`.
 *   - BYOK_PRESETS           : daftar semua preset.
 *   - BYOK_PROVIDER_IDS      : daftar id saja.
 *   - byokPreset             : mengambil satu preset yang aman dipakai (atau null).
 *   - MODEL_NAME_RE          : regex pembatas nama model dari pengguna.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa URL tidak boleh diisi pengguna?
 *   J: Supaya server tidak bisa diarahkan ke alamat internal (SSRF). Pengguna hanya memilih id penyedia dari daftar.
 *   T: Apa arti `verified: false`?
 *   J: Base URL atau cara autentikasinya belum terlihat di dokumen resmi. `byokPreset` mengembalikan null untuk
 *      penyedia itu, sehingga dilewati walau barisnya ada (zhipu dan qwen).
 *   T: Apa bedanya format "openai" dan "anthropic"?
 *   J: "openai" = endpoint chat completions gaya OpenAI (header Authorization: Bearer). "anthropic" = Messages API
 *      Anthropic (header x-api-key dan anthropic-version).
 */
// Daftar preset penyedia BYOK untuk Edge Function. Base URL TETAP di sini dan tidak pernah datang dari
// pengguna atau database, sehingga server tidak bisa diarahkan ke alamat internal (SSRF). Hanya https.
//
// Dua format adapter:
//   "anthropic" -> Anthropic Messages API (POST <url>, header x-api-key + anthropic-version)
//   "openai"    -> OpenAI Chat Completions atau endpoint yang kompatibel (POST <url>, Authorization: Bearer)
//
// `verified: false` berarti base URL atau autentikasinya belum terlihat di dokumen resmi. Penyedia itu ditolak
// backend saat menyimpan key, dan dilewati di sini walau barisnya ada.
// Salinan backend: backend/services/byok-providers.ts (id, format, dan verified harus sama; dicek tes).
// Sumber dan tanggal akses: Applify-Obsidian/NextRoadMap/19 - Rancangan BYOK (2026-11-23).md

// ByokFormat : dua format API yang didukung. Tipe gabungan string literal ("openai" atau "anthropic"), jadi
// kompiler menolak nilai lain.
export type ByokFormat = "openai" | "anthropic";

// ByokPreset : bentuk satu preset. `url` = endpoint chat lengkap, `defaultModels` = model bawaan (kosong berarti
// pengguna wajib mengisi nama model), `verified` = sudah terlihat di dokumen resmi penyedia.
export interface ByokPreset {
  // Id preset, dipakai sebagai nama penyedia di tabel key pengguna.
  id: string;
  // Format API yang dipakai.
  format: ByokFormat;
  /** Endpoint chat lengkap. */
  // Alamat endpoint tetap (tidak pernah berasal dari pengguna).
  url: string;
  /** Model bawaan bila pengguna tidak memilih model. Kosong berarti pengguna wajib mengisi model. */
  defaultModels: string[];
  // Sudah terlihat di dokumen resmi penyedia atau belum; yang belum dilewati.
  verified: boolean;
}

// Nilai header `anthropic-version` yang diwajibkan Messages API Anthropic.
// Versi API Anthropic yang dikirim di header `anthropic-version`.
export const ANTHROPIC_VERSION = "2023-06-01";

// BYOK_PRESETS : sumber data tunggal daftar penyedia. Menambah penyedia baru cukup menambah satu objek di sini
// (dan menyamakan salinan backend, kalau tidak tes paritas gagal).
export const BYOK_PRESETS: ByokPreset[] = [
  // Preset OpenAI: format OpenAI, pengguna mengisi nama modelnya sendiri.
  { // awal satu objek preset
    id: "openai", // nama penyedia (openai) yang dipilih pengguna dan disimpan di tabel kunci
    format: "openai", // format API: gaya OpenAI chat completions (Authorization Bearer)
    url: "https://api.openai.com/v1/chat/completions", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    // Belum ada model OpenAI yang diuji Applify, jadi pengguna mengisi nama model sendiri.
    defaultModels: [], // kosong: pengguna wajib mengisi nama model sendiri
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
  // Preset Anthropic: Messages API (format sendiri) dengan dua model Claude bawaan.
  { // awal satu objek preset
    id: "anthropic", // nama penyedia (anthropic) yang dipilih pengguna dan disimpan di tabel kunci
    format: "anthropic", // format API: Messages API Anthropic (header x-api-key dan anthropic-version)
    url: "https://api.anthropic.com/v1/messages", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    defaultModels: ["claude-sonnet-5-5", "claude-haiku-5-5"], // daftar model bawaan bila pengguna tidak memilih
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
  // Preset Google Gemini lewat endpoint yang kompatibel OpenAI.
  { // awal satu objek preset
    id: "gemini", // nama penyedia (gemini) yang dipilih pengguna dan disimpan di tabel kunci
    format: "openai", // format API: gaya OpenAI chat completions (Authorization Bearer)
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    defaultModels: ["gemini-3.5-flash-lite", "gemini-4-hydrogen"], // daftar model bawaan bila pengguna tidak memilih
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
  // Preset OpenRouter: gerbang ke banyak model.
  { // awal satu objek preset
    id: "openrouter", // nama penyedia (openrouter) yang dipilih pengguna dan disimpan di tabel kunci
    format: "openai", // format API: gaya OpenAI chat completions (Authorization Bearer)
    url: "https://openrouter.ai/api/v1/chat/completions", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    defaultModels: ["deepseek/deepseek-v4-pro", "google/gemma-4-31b-it:free"], // daftar model bawaan bila pengguna tidak memilih
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
  // Penyedia pihak ketiga yang kompatibel OpenAI (Hans, 23 Nov 2026). Endpoint internasional dicek di dokumen
  // resmi masing-masing pada 2026-11-23. Model bawaan diambil dari daftar model di dokumen itu, belum diuji
  // dengan prompt generate-application sungguhan.
  // Preset DeepSeek.
  { // awal satu objek preset
    id: "deepseek", // nama penyedia (deepseek) yang dipilih pengguna dan disimpan di tabel kunci
    format: "openai", // format API: gaya OpenAI chat completions (Authorization Bearer)
    url: "https://api.deepseek.com/chat/completions", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    defaultModels: ["deepseek-v4-pro", "deepseek-flash"], // daftar model bawaan bila pengguna tidak memilih
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
  // Preset Moonshot (model Kimi).
  { // awal satu objek preset
    id: "moonshot", // nama penyedia (moonshot) yang dipilih pengguna dan disimpan di tabel kunci
    format: "openai", // format API: gaya OpenAI chat completions (Authorization Bearer)
    url: "https://api.moonshot.ai/v1/chat/completions", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    defaultModels: ["kimi-k3.1-pro", "kimi-k3"], // daftar model bawaan bila pengguna tidak memilih
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
  // GLM dan Qwen belum punya cara murah yang terdokumentasi untuk memvalidasi key, jadi belum dibuka. Modelnya
  // bisa dipakai lewat Numes, CrowLLM, atau OpenRouter.
  // Preset Zhipu (GLM): belum dibuka (`verified: false`, URL kosong), dilewati walau barisnya ada.
  { id: "zhipu", format: "openai", url: "", defaultModels: [], verified: false },
  // Preset Qwen: belum dibuka, alasan sama.
  { id: "qwen", format: "openai", url: "", defaultModels: [], verified: false },
  // Preset MiMo (endpoint api.xiaomimimo.com).
  { // awal satu objek preset
    id: "mimo", // nama penyedia (mimo) yang dipilih pengguna dan disimpan di tabel kunci
    format: "openai", // format API: gaya OpenAI chat completions (Authorization Bearer)
    url: "https://api.xiaomimimo.com/v1/chat/completions", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    defaultModels: ["mimo-v2.6-flash", "mimo-v2.6-pro"], // daftar model bawaan bila pengguna tidak memilih
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
  // Preset Numes (pasar model) dengan dua model gratis.
  { // awal satu objek preset
    id: "numes", // nama penyedia (numes) yang dipilih pengguna dan disimpan di tabel kunci
    format: "openai", // format API: gaya OpenAI chat completions (Authorization Bearer)
    url: "https://api.numes.ai/api/v1/chat/completions", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    // Dua model gratis yang sudah dipakai rantai Free Applify (providers.ts).
    defaultModels: ["z-ai/glm-5.3-flash:free", "deepseek/deepseek-v4.1-flash:free"], // daftar model bawaan bila pengguna tidak memilih
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
  // Preset CrowLLM: katalog besar, pengguna memilih modelnya.
  { // awal satu objek preset
    id: "crowllm", // nama penyedia (crowllm) yang dipilih pengguna dan disimpan di tabel kunci
    format: "openai", // format API: gaya OpenAI chat completions (Authorization Bearer)
    url: "https://crowllm.com/v1/chat/completions", // endpoint chat tetap (https), tidak pernah berasal dari pengguna
    // Katalognya besar dan berubah, jadi pengguna memilih model sendiri.
    defaultModels: [], // kosong: pengguna wajib mengisi nama model sendiri
    verified: true, // sudah terlihat di dokumen resmi: boleh dipakai
  },
];

// Hanya id, dipakai untuk memeriksa apakah id dari pengguna dikenal. `.map((p) => p.id)` mengambil satu kolom
// dari tiap objek, seperti `pluck('id')` di Laravel.
export const BYOK_PROVIDER_IDS = BYOK_PRESETS.map((p) => p.id);

/**
 * byokPreset : mengambil preset penyedia yang aman dipakai.
 * Parameter : `id` (id penyedia dari pengguna). Nilai kembali : objek ByokPreset, atau null.
 * Langkah: (1) cari preset dengan id itu; (2) kembalikan hanya bila `verified` true DAN URL-nya diawali "https://".
 * Kasus tepi : id tidak dikenal, penyedia belum terverifikasi, atau URL kosong -> null.
 * Kalau diubah: menghapus syarat `startsWith("https://")` membuka kemungkinan URL non-HTTPS; menghapus `verified`
 * membuat penyedia yang belum dicek (URL kosong) ikut dipakai.
 */
export function byokPreset(id: string): ByokPreset | null {
  // Cari preset dengan id yang diminta.
  const p = BYOK_PRESETS.find((x) => x.id === id);
  /**
   * Preset dipakai hanya bila sudah terverifikasi dan URL-nya HTTPS; selain itu null.
   * Konsep SSRF (Server-Side Request Forgery): server tidak boleh disuruh memanggil alamat sembarang dari input pengguna; karena itu daftar URL di file ini bersifat tetap.
   * Kalau diubah: bila `verified` atau `https://` tidak dicek, preset yang belum siap atau alamat tidak aman bisa terpakai.
   */
  return p && p.verified && p.url.startsWith("https://") ? p : null;
}

// MODEL_NAME_RE : nama model dari pengguna hanya boleh 1 sampai 100 karakter dari himpunan huruf, angka, titik,
// garis bawah, titik dua, garis miring, atau tanda hubung. `^...$` = cocok seluruh teks; `{1,100}` = panjang 1-100.
// Alasan pastinya tidak tercatat di kode; kemungkinan tujuannya mencegah karakter aneh masuk ke badan permintaan.
export const MODEL_NAME_RE = /^[A-Za-z0-9._:/-]{1,100}$/;

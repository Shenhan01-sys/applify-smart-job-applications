/**
 * supabase/functions/_shared/providers.ts : DAFTAR dan ATURAN pemakaian penyedia model AI (OpenRouter, Gemini,
 * Anthropic, Numes, OpenAI) untuk Edge Function. File ini menjawab empat pertanyaan: model apa saja yang dicoba
 * dan dalam urutan apa (rantai model), ke URL mana tiap model dipanggil dan dengan header apa, bagaimana satu
 * panggilan chat dikirim (`postChat`), dan berapa lama tiap panggilan boleh berlangsung (anggaran waktu).
 *
 * PERAN FILE
 * Setiap entri rantai ditulis "<penyedia>:<model>" atau langsung slug OpenRouter. `resolveModel` mengubah satu
 * entri menjadi tujuan panggilan (URL, header, nama model) bila kunci penyedianya tersedia; entri tanpa kunci
 * dilewati supaya rantai tetap jalan walau hanya sebagian kunci terpasang. Semua penyedia memakai format "chat
 * completions" yang sama, jadi pemanggil cukup mengganti URL, kunci, dan nama model. File ini BEKU (sudah lolos
 * uji), jadi hanya komentar yang boleh ditambah.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini TypeScript murni tanpa API Deno (kunci diberikan dari luar), sehingga bisa
 * dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/generate-application/index.ts (membangun rantai Free dan Pro, memanggil
 * `postChat` dan `chatBody`, memakai konstanta batas waktu), supabase/functions/green-career-assessment/index.ts
 * lewat supabase/functions/_shared/chat-chain.ts, dan supabase/functions/_shared/byok.ts (`chatBody`,
 * `CLAUDE_MIN_MAX_TOKENS`, tipe `ResolvedModel`). Memanggil: numes-keys.ts (kolam kunci Numes dan anggaran waktunya).
 * Dites oleh tests/aiProviders.test.ts dan tests/numesKeys.test.ts.
 * Analogi Laravel: seperti `config/services.php` yang digabung dengan service class `LlmClient` (memilih driver,
 * menyusun header, mengirim request, dan menghitung timeout).
 *
 * DAFTAR ISI
 *   - ProviderName, ProviderKeys, ResolvedModel : tipe penyedia, kunci, dan satu tujuan panggilan.
 *   - numesKeysFromEnv      : membaca kunci Numes dari secret.
 *   - ENDPOINTS, NUMES_MODELS, DEFAULT_FREE_MODELS, PRO_CLAUDE_MODELS, DEFAULT_PRO_MODELS : konstanta rantai dan URL.
 *   - parseModelList        : mengubah teks "a,b,c" menjadi array.
 *   - resolveModel, resolveChain : mengubah entri menjadi tujuan panggilan.
 *   - anthropicLast, platformChain, anthropicFirst, proPlatformChain : urutan rantai Free dan Pro.
 *   - PostableTarget, PostChatOptions, postChat : mengirim satu permintaan chat (termasuk jalur Numes).
 *   - CLAUDE_MIN_MAX_TOKENS, chatBody : badan permintaan per penyedia.
 *   - DEFAULT_AI_CALL_TIMEOUT_MS, DEFAULT_AI_TOTAL_BUDGET_MS, MIN_AI_CALL_MS, nextCallTimeoutMs,
 *     DEFAULT_AI_RESERVE_MS, budgetForCandidate, positiveMs : anggaran waktu rantai.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa ada banyak model dalam satu rantai?
 *   J: Model gratis sering lambat atau dibatasi. Bila model pertama gagal, model berikutnya dicoba otomatis,
 *      sehingga pengguna tetap mendapat draf. Urutan dan daftar bisa diganti lewat secret FREE_MODELS dan PRO_MODELS.
 *   T: Kenapa Anthropic (Claude) ditaruh paling akhir untuk paket Free, tetapi paling depan untuk Pro?
 *   J: Claude berbayar. Untuk paket Free pemilik ingin menghemat kredit Anthropic, jadi Claude cadangan terakhir.
 *      Untuk paket Pro (sejak 2 Des 2026) Claude Sonnet lalu Haiku dipakai lebih dulu.
 *   T: Apa yang terjadi bila kunci sebuah penyedia tidak ada?
 *   J: `resolveModel` mengembalikan null dan `resolveChain` membuangnya; rantai lanjut ke entri berikutnya.
 *   T: Kenapa ada anggaran waktu total?
 *   J: Dulu empat model lambat bisa menahan pengguna lebih dari 50 detik tanpa jawaban. Sekarang seluruh rantai
 *      berbagi satu anggaran (34 detik bawaan) dan sebagian dicadangkan untuk Claude di akhir rantai.
 */
// BEKU sejak 2026-12-02 (fitur numes-first-chain): sudah lolos uji. Jangan ubah kecuali tugas menyebut file ini.
// Tes penjaga: tests/numesKeys.test.ts, tests/aiProviders.test.ts. Daftar beku: project/tests-registry.json bagian "frozen"; buka sementara lewat project/frozen-unlock.txt.
// Penyedia model AI untuk Edge Function generate-application. TypeScript murni tanpa API Deno atau browser,
// supaya bisa dites dengan node:test.
//
// Setiap entri rantai model ditulis sebagai "<penyedia>:<model>" atau langsung slug OpenRouter:
//   gemini:gemini-3.5-flash-lite      -> Google AI Studio, endpoint kompatibel OpenAI, kunci GEMINI_API_KEY
//   anthropic:claude-haiku-5-5        -> Anthropic, endpoint kompatibel OpenAI, kunci ANTHROPIC_API_KEY
//   numes:z-ai/glm-5.3-flash:free     -> Numes (pasar model), endpoint kompatibel OpenAI, kunci NUMES_API_KEY,
//                                        NUMES_API_KEY_2, NUMES_API_KEY_3 atau NUMES_API_KEYS (kolam kunci, numes-keys.ts)
//   google/gemma-4-31b-it:free        -> OpenRouter (tanpa awalan), kunci OPENROUTER_API_KEY
//   openai:<model>                    -> OpenAI, hanya dipakai dengan key milik pengguna (BYOK, _shared/byok.ts);
//                                        Applify sendiri tidak punya OPENAI_API_KEY
// Semuanya menerima format chat completions yang sama, jadi pemanggil cukup mengganti URL, kunci, dan nama model.
// Hanya awalan pertama yang menjadi penyedia: nama model Numes sendiri memuat "/" dan ":" (author/model:free).
// Entri yang kuncinya tidak ada dilewati, sehingga rantai tetap jalan walau hanya sebagian kunci terpasang.
//
// Urutan paket Free: entri "anthropic:" selalu dijalankan paling akhir, apa pun urutan di FREE_MODELS (platformChain),
// untuk menghemat kredit Anthropic (keputusan 24 Nov 2026). Paket Pro sejak 2 Des 2026: Claude Sonnet 5.5 lalu Haiku 5.5
// selalu paling depan, model gratis menjadi cadangan (proPlatformChain; keputusan Hans agar responden UAT memakai Sonnet). Key Anthropic
// milik pengguna sendiri (BYOK) tidak terpengaruh: rantai BYOK dibuat terpisah di byok.ts dan tetap berjalan lebih dulu.
// Dari numes-keys.ts: `parseNumesKeys` (membaca kunci dari env), `numesPoolFor` (membuat kolam kunci), `runWithNumesKeys`
// (mencoba kunci berurutan dengan aturan cooldown), `numesErrorType` (membaca jenis galat dari badan respons), dan tipe
// `NumesBudget` serta `NumesKeyPool`.
import { numesErrorType, numesPoolFor, parseNumesKeys, runWithNumesKeys, type NumesBudget, type NumesKeyPool } from "./numes-keys.ts";

// ProviderName : gabungan literal nama penyedia yang dikenal. Kompiler menolak nama lain.
export type ProviderName = "openrouter" | "gemini" | "anthropic" | "numes" | "openai";

// ProviderKeys : kunci API per penyedia (semua opsional). Numes boleh satu string atau daftar kunci.
export interface ProviderKeys {
  // Kunci OpenRouter (agregator banyak model; dipakai untuk slug tanpa awalan).
  openrouter?: string;
  // Kunci Google AI Studio untuk model Gemini.
  gemini?: string;
  // Kunci Anthropic untuk model Claude.
  anthropic?: string;
  /** Kunci platform Numes: satu string, atau daftar (satu sampai tiga) untuk kolam kunci. */
  numes?: string | readonly string[];
  // Kunci OpenAI; hanya terisi dari kunci milik pengguna (BYOK), Applify sendiri tidak punya.
  openai?: string;
}

/**
 * numesKeysFromEnv : membaca kunci platform Numes dari secret lewat fungsi pembaca `get` (di Edge Function:
 * `(n) => Deno.env.get(n)`). Parameter pembaca membuat fungsi ini bisa dites tanpa Deno.
 * Mengumpulkan NUMES_API_KEY, NUMES_API_KEY_2 sampai _5, dan NUMES_API_KEYS ke satu objek, lalu menyerahkannya ke
 * `parseNumesKeys` yang membuang duplikat dan kosong. Nilai kembali: array kunci. Tidak menulis atau memanggil apa pun.
 */
/** Kunci platform Numes dari secret (NUMES_API_KEY, _2, _3, NUMES_API_KEYS), mis. `numesKeysFromEnv((n) => Deno.env.get(n))`. */
export function numesKeysFromEnv(get: (name: string) => string | undefined | null): string[] {
  // Wadah nilai env yang akan diteruskan ke `parseNumesKeys`; kunci = nama secret, nilai = isinya (bisa kosong).
  const env: Record<string, string | undefined> = {};
  // Baca keenam nama secret Numes lewat fungsi `get` yang diberikan penelepon (di Edge Function: `Deno.env.get`); `?? undefined` mengubah null menjadi undefined.
  for (const name of ["NUMES_API_KEY", "NUMES_API_KEY_2", "NUMES_API_KEY_3", "NUMES_API_KEY_4", "NUMES_API_KEY_5", "NUMES_API_KEYS"]) env[name] = get(name) ?? undefined;
  // Ubah isi env menjadi daftar kunci (aturan penguraian ada di numes-keys.ts).
  return parseNumesKeys(env);
}

// ResolvedModel : satu tujuan panggilan siap pakai (penyedia, entri asli, nama model, URL, header, dan kolam kunci
// untuk Numes). Header Numes sengaja tanpa Authorization karena kunci dipasang per percobaan oleh kolam kunci.
export interface ResolvedModel {
  // Nama penyedia hasil penguraian entri.
  provider: ProviderName;
  /** Entri asli di rantai, dipakai untuk log dan pesan galat. */
  entry: string;
  /** Nama model yang dikirim ke penyedia. */
  model: string;
  // Alamat endpoint chat completions penyedia.
  url: string;
  /** Untuk Numes tanpa Authorization: kuncinya dipasang per percobaan oleh kolam kunci (postChat). */
  headers: Record<string, string>;
  /** Hanya Numes: kolam kunci platform. */
  pool?: NumesKeyPool;
}

// ENDPOINTS : URL chat completions tiap penyedia. `Record<ProviderName, string>` memaksa semua penyedia punya URL.
const ENDPOINTS: Record<ProviderName, string> = {
  // OpenRouter: gerbang satu-kunci untuk banyak model (termasuk yang gratis).
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  // Gemini: endpoint Google AI Studio yang kompatibel format OpenAI.
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  // Anthropic: endpoint kompatibel OpenAI milik Anthropic untuk Claude.
  anthropic: "https://api.anthropic.com/v1/chat/completions",
  // Numes: pasar model pihak ketiga dengan format kompatibel OpenAI.
  numes: "https://api.numes.ai/api/v1/chat/completions",
  // OpenAI: hanya dipakai dengan kunci milik pengguna.
  openai: "https://api.openai.com/v1/chat/completions",
};

// NUMES_MODELS : dua id model Numes bawaan (gratis, akhiran `:free`) dipisah koma, dipakai di rantai Free dan Pro.
// Model Numes bawaan. Dokumen Numes (numes.ai/docs/models, dibaca 24 Nov 2026) tidak mendaftar id model selain contoh,
// karena katalognya dinamis (GET /api/v1/models dengan kunci, atau numes.ai/models). Dua id ini dipilih Hans 23 Nov 2026
// untuk preset Numes (Applify-Obsidian/NextRoadMap/19) dan sama dengan backend dan worker. Akhiran `:free` berarti hanya
// endpoint berharga nol: tidak pernah ditagih dan tidak pernah jatuh ke endpoint berbayar. Id tanpa `:free` butuh saldo
// (402 insufficient_credits bila kosong). Paket Pro memakai dua id yang sama karena tidak ada id yang lebih kuat yang
// bisa diverifikasi dari dokumen; setelah mengecek katalog dan saldo, taruh id berbayar di secret PRO_MODELS.
const NUMES_MODELS = "numes:z-ai/glm-5.3-flash:free,numes:deepseek/deepseek-v4.1-flash:free";

// DEFAULT_FREE_MODELS : teks daftar model rantai Free (dipisah koma) bila secret FREE_MODELS kosong. Urutan:
// Numes, Gemini, model gratis OpenRouter, Claude Haiku. Template literal `${...}` menyisipkan NUMES_MODELS.
/** Rantai bawaan bila secret FREE_MODELS / PRO_MODELS tidak diisi. */
// Free: Numes dulu (GLM 5.3 Flash lalu DeepSeek V4.1 Flash, gratis), lalu Gemini, lalu model gratis OpenRouter, dan
// Claude Haiku 5.5 paling akhir. Sebelum 24 Nov 2026 Claude Sonnet dan Haiku di depan; pemilik ingin menghemat kredit
// Anthropic. Entri yang kuncinya tidak ada dilewati (NUMES_API_KEY..., GEMINI_API_KEY, OPENROUTER_API_KEY, ANTHROPIC_API_KEY).
export const DEFAULT_FREE_MODELS =
  `${NUMES_MODELS},gemini:gemini-3.5-flash-lite,google/gemma-4-31b-it:free,openrouter/free,anthropic:claude-haiku-5-5`;
// PRO_CLAUDE_MODELS : dua entri Claude yang SELALU paling depan di paket Pro. `as const` membuat tipenya tuple
// literal read-only, bukan string[] biasa. DEFAULT_PRO_MODELS : daftar bawaan paket Pro (Claude lalu cadangan gratis).
// Pro: Claude Sonnet 5.5 lalu Haiku 5.5 dulu (keputusan Hans 2 Des 2026), lalu cadangan gratis: Numes, Gemini 4
// (menggantikan DeepSeek V4, keputusan 19 Nov 2026), dan model gratis OpenRouter. Uji coba 19 Nov: gemini-4-argon menolak
// dengan 429 (kuota free tier 0, butuh billing), gemini-4-hydrogen 503 karena permintaan tinggi.
export const PRO_CLAUDE_MODELS = ["anthropic:claude-sonnet-5-5", "anthropic:claude-haiku-5-5"] as const;
// Daftar bawaan paket Pro: dua Claude di depan, lalu cadangan gratis (Numes, Gemini, OpenRouter).
export const DEFAULT_PRO_MODELS =
  `${PRO_CLAUDE_MODELS.join(",")},${NUMES_MODELS},gemini:gemini-4-hydrogen,gemini:gemini-4-argon,google/gemma-4-31b-it:free,openrouter/free`;

/**
 * parseModelList : mengubah teks "a, b, c" menjadi array ["a","b","c"].
 * Parameter : `raw` (nilai secret, boleh kosong) dan `fallback` (daftar bawaan). Bila `raw` kosong atau hanya
 * spasi dipakai `fallback`. Tiap bagian di-`trim`, bagian kosong dibuang (`filter(Boolean)`).
 */
export function parseModelList(raw: string | undefined, fallback: string): string[] {
  /**
   * Pecah daftar model dari secret (teks dipisah koma) menjadi larik entri; spasi dibuang dan entri kosong dihapus; bila secret kosong pakai `fallback`.
   * Contoh: `parseModelList("gemini:a, numes:b", "x")` menghasilkan `["gemini:a", "numes:b"]`; `parseModelList("", "x,y")` menghasilkan `["x", "y"]`.
   * Kalau diubah: bila `.filter(Boolean)` dihapus, koma ganda di secret menghasilkan entri kosong yang lalu dilewati diam-diam atau menimbulkan panggilan gagal.
   */
  return (raw && raw.trim() ? raw : fallback).split(",").map((m) => m.trim()).filter(Boolean);
}

/**
 * resolveModel : mengubah satu entri rantai menjadi ResolvedModel, atau null bila kunci penyedianya tidak ada.
 * Langkah: (1) regex menentukan penyedia; (2) Numes: kumpulkan kunci (string atau daftar) ke kolam, tanpa kunci
 * kembalikan null; (3) penyedia lain: ambil `keys[provider]`, tanpa kunci kembalikan null; (4) susun header
 * `Authorization: Bearer <kunci>` dan `Content-Type`; (5) OpenRouter ditambah `HTTP-Referer` dan `X-Title`.
 * Kalau diubah: mengganti default `openrouter` mengubah ke mana slug tanpa awalan dikirim.
 */
/** Ubah satu entri rantai menjadi tujuan panggilan, atau null bila kunci penyedianya tidak ada. */
/**
 * Konsep: satu entri rantai (teks) diubah menjadi tujuan panggilan HTTP lengkap (URL, header, nama model). Entri tanpa kunci dilewati supaya rantai tetap jalan walau hanya sebagian kunci terpasang.
 * Contoh: "gemini:gemini-3.5-flash-lite" dengan `keys.gemini` terisi menghasilkan penyedia "gemini", model "gemini-3.5-flash-lite", URL Google AI Studio, dan header `Authorization: Bearer <kunci>`; tanpa `keys.gemini` hasilnya null.
 * Kalau diubah: bila entri yang kuncinya hilang tidak dikembalikan sebagai null, panggilan dikirim tanpa autentikasi dan selalu gagal 401.
 */
export function resolveModel(entry: string, keys: ProviderKeys): ResolvedModel | null {
    // Regex /^(gemini|anthropic|numes|openai):(.+)$/ : awal teks, salah satu dari empat nama penyedia, titik dua, lalu
    // sisa teks (nama model) sampai akhir. Hanya awalan pertama dihitung, karena nama model Numes sendiri memuat ":" dan "/".
    // Slug tanpa awalan yang dikenal (mis. "google/gemma-4-31b-it:free") tidak cocok, sehingga dianggap milik OpenRouter.
  const m = /^(gemini|anthropic|numes|openai):(.+)$/.exec(entry);
  // Penyedia diambil dari awalan entri; tanpa awalan yang dikenal dianggap slug OpenRouter.
  const provider: ProviderName = m ? (m[1] as ProviderName) : "openrouter";
  // Nama model: sisa teks sesudah awalan, atau seluruh entri bila tanpa awalan.
  const model = m ? m[2] : entry;
  // Numes ditangani terpisah karena memakai kolam beberapa kunci.
  if (provider === "numes") {
        // Kunci Numes bisa string tunggal atau array; `?? []` menangani undefined. Setelah di-trim, kunci kosong dibuang.
    const list = typeof keys.numes === "string" ? [keys.numes] : [...(keys.numes ?? [])];
    // Rapikan: buang spasi di tiap kunci dan hapus yang kosong.
    const pool = list.map((k) => k.trim()).filter(Boolean);
    // Tidak ada kunci Numes sama sekali: entri dilewati.
    if (pool.length === 0) return null;
    // Tujuan Numes: header tanpa Authorization (kunci dipasang per percobaan oleh kolam) dan `pool` berisi kunci.
    return { provider, entry, model, url: ENDPOINTS.numes, headers: { "Content-Type": "application/json" }, pool: numesPoolFor(pool) };
  }
  // Ambil kunci penyedia ini dari `keys`.
  const key = keys[provider];
  // Kunci tidak ada: entri dilewati (null).
  if (!key) return null;
  // Header standar: kunci pembawa (Bearer) dan tipe isi JSON.
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  // Khusus OpenRouter.
  if (provider === "openrouter") {
    // Header opsional OpenRouter yang menyebut situs pemanggil.
    headers["HTTP-Referer"] = "https://applify.id";
    // Header opsional OpenRouter yang menyebut nama aplikasi.
    headers["X-Title"] = "Applify";
  }
  // Kembalikan tujuan panggilan siap pakai.
  return { provider, entry, model, url: ENDPOINTS[provider], headers };
}

// resolveChain : memetakan semua entri ke ResolvedModel lalu membuang yang null. Predikat `(r): r is ResolvedModel`
// adalah type guard yang meyakinkan kompiler bahwa hasil filter bebas null. Urutan entri dipertahankan.
/** Rantai yang benar-benar bisa dipanggil dengan kunci yang terpasang, urutan dipertahankan. */
export function resolveChain(entries: string[], keys: ProviderKeys): ResolvedModel[] {
  /**
   * Petakan tiap entri ke tujuan panggilan, buang yang null (kunci tidak ada), pertahankan urutan.
   * Contoh: entri `["gemini:a", "numes:b", "anthropic:c"]` dengan hanya kunci Gemini terpasang menghasilkan satu tujuan (Gemini).
   */
  return entries.map((e) => resolveModel(e, keys)).filter((r): r is ResolvedModel => r !== null);
}

// anthropicLast : memindahkan entri berawalan "anthropic:" ke belakang tanpa mengubah urutan lainnya.
/** Entri "anthropic:" dipindah ke belakang, urutan lainnya dipertahankan. */
export function anthropicLast(entries: string[]): string[] {
  /**
   * Konsep: paket Free menaruh Claude (berbayar) paling akhir agar kredit hemat; model gratis dicoba dulu.
   * Contoh: `["anthropic:c", "gemini:g", "numes:n"]` menjadi `["gemini:g", "numes:n", "anthropic:c"]`.
   * Kalau diubah: bila `anthropicLast` dilewati, Claude berbayar dipanggil untuk setiap permintaan paket Free dan kredit Anthropic cepat habis.
   */
  return [...entries.filter((e) => !e.startsWith("anthropic:")), ...entries.filter((e) => e.startsWith("anthropic:"))];
}

// platformChain (di bawah): rantai kunci platform untuk paket Free; Claude selalu terakhir.
/**
 * Rantai Applify (kunci platform) untuk satu paket: resolveChain dengan Anthropic selalu paling belakang, apa pun urutan
 * di FREE_MODELS / PRO_MODELS (cadangan terakhir, lihat catatan di atas file). Dipakai generate-application dan
 * green-career-assessment. Rantai BYOK (key pengguna) dibuat terpisah di byok.ts.
 */
export function platformChain(entries: string[], keys: ProviderKeys): ResolvedModel[] {
  // Rantai Free: urutkan Claude ke belakang lalu ubah menjadi tujuan panggilan.
  return resolveChain(anthropicLast(entries), keys);
}

// anthropicFirst : kebalikan anthropicLast, memindahkan entri "anthropic:" ke depan.
/** Entri "anthropic:" dipindah ke depan, urutan lainnya dipertahankan. */
export function anthropicFirst(entries: string[]): string[] {
  /**
   * Kebalikan `anthropicLast`: entri Claude ke depan.
   * Contoh: `["gemini:g", "anthropic:c"]` menjadi `["anthropic:c", "gemini:g"]`.
   */
  return [...entries.filter((e) => e.startsWith("anthropic:")), ...entries.filter((e) => !e.startsWith("anthropic:"))];
}

// proPlatformChain (di bawah): `new Set([...PRO_CLAUDE_MODELS, ...entries])` menaruh Sonnet dan Haiku di depan dan
// membuang duplikat (Set menyimpan kemunculan pertama), lalu anthropicFirst dan resolveChain menyelesaikan urutannya.
/**
 * Rantai Applify untuk paket Pro: Claude Sonnet lalu Haiku selalu ada dan paling depan, walau secret PRO_MODELS tidak
 * menyebutnya, lalu entri lain dari PRO_MODELS sebagai cadangan. Tanpa ANTHROPIC_API_KEY entri Claude dilewati.
 */
export function proPlatformChain(entries: string[], keys: ProviderKeys): ResolvedModel[] {
  /**
   * Rantai Pro: `Set` menaruh dua Claude di depan dan membuang duplikat; `anthropicFirst` memastikan semua entri Claude di depan; `resolveChain` membuang yang tanpa kunci.
   * Kalau diubah: bila `PRO_CLAUDE_MODELS` dikeluarkan, pengguna Pro tidak lagi mendapat Claude lebih dulu dan kualitas draf turun ke model gratis.
   */
  return resolveChain(anthropicFirst([...new Set([...PRO_CLAUDE_MODELS, ...entries])]), keys);
}

// ---- satu panggilan chat, dengan kolam kunci untuk Numes ------------------------------------------------------

// PostableTarget : bagian ResolvedModel yang dibutuhkan postChat (entri untuk log, URL, header, kolam kunci Numes).
export interface PostableTarget {
  // Nama entri asli (untuk log dan pesan galat).
  entry: string;
  // Alamat endpoint.
  url: string;
  // Header permintaan.
  headers: Record<string, string>;
  // Kolam kunci Numes (hanya untuk Numes).
  pool?: NumesKeyPool;
}

// PostChatOptions : pengaturan satu panggilan: badan JSON, fungsi batas waktu (`timeoutMs` berupa fungsi supaya dihitung
// ulang tiap percobaan), batas khusus Numes, `canRetry`, mode redirect ("manual" untuk key milik pengguna agar tidak
// mengikuti pengalihan ke host lain), `fetchFn` pengganti fetch untuk tes, dan `log`.
export interface PostChatOptions {
  /** Badan permintaan (JSON). */
  body: string;
  /** Batas waktu (ms) satu percobaan, dihitung ulang tiap percobaan. 0 = waktu habis: tidak ada percobaan tambahan. */
  timeoutMs: () => number;
  /** Hanya Numes: batas waktu satu percobaan (ms). Bawaan 12 detik (DEFAULT_NUMES_CALL_TIMEOUT_MS), env NUMES_TIMEOUT_MS. */
  numesTimeoutMs?: number;
  /** Hanya Numes: anggaran waktu bersama semua entri Numes dalam satu permintaan (buat satu per permintaan). */
  numesBudget?: NumesBudget;
  /** Boleh mencoba kunci berikutnya? Bawaan: masih ada waktu (timeoutMs() > 0). */
  canRetry?: () => boolean;
  /** "manual" untuk key milik pengguna (jangan ikuti redirect ke host lain). Bawaan "follow". */
  redirect?: "follow" | "manual";
  // Pengganti `fetch` untuk tes tanpa jaringan.
  fetchFn?: typeof fetch;
  /** Bawaan: console.warn. Hanya memuat nomor kunci, tidak pernah nilainya. */
  log?: (line: string) => void;
}

// postChat (di bawah) dipakai oleh generate-application dan chat-chain.ts. Hasil Response dikembalikan apa adanya
// sehingga pemanggil menangani status HTTP.
/**
 * Kirim satu permintaan chat. Target biasa: satu fetch dengan headers-nya. Target Numes (ada `pool`): kunci dicoba
 * berurutan lewat kolam kunci (numes-keys.ts); hanya 401/402/403/429 yang berganti ke kunci berikutnya untuk model
 * yang sama. Batas waktu atau galat sambungan melepas modelnya saat itu juga (modelnya yang lambat, bukan kuncinya),
 * dan batas waktu mendinginkan model 5 menit. Tiap percobaan Numes dibatasi `numesTimeoutMs` dan `numesBudget`.
 * Mengembalikan Response terakhir (2xx bila ada kunci yang berhasil) agar pemanggil memperlakukannya seperti
 * penyedia lain, melempar galat jaringan terakhir, atau 503 buatan bila Numes dilewati tanpa percobaan.
 */
/**
 * Konsep: satu panggilan HTTP POST ke penyedia AI (chat completions). Kembalinya objek `Response` apa adanya; status HTTP ditangani penelepon.
 * Contoh badan (`opts.body`): `{"model":"...","messages":[{"role":"system","content":"..."},{"role":"user","content":"..."}],"temperature":0.2,"max_tokens":1500}`; respons sukses 200 berisi `choices[0].message.content`.
 * Bila gagal: timeout melempar galat bernama `TimeoutError`; 401, 402, 403, dan 429 untuk Numes memicu kunci berikutnya; semua kunci habis menghasilkan Response 503 buatan.
 * Kalau diubah: bila `signal` timeout dihapus, penyedia yang menggantung menahan pengguna sampai fungsi Edge dimatikan platform.
 */
export async function postChat(target: PostableTarget, opts: PostChatOptions): Promise<Response> {
  // Pakai `fetch` pengganti bila ada (tes), selain itu `fetch` bawaan.
  const doFetch = opts.fetchFn ?? fetch;
    // `send` : mengirim satu POST ke target.url. Headers bisa diganti per percobaan (kunci Numes berbeda).
  const send = (headers: Record<string, string>, timeoutMs?: number) =>
    // Kirim permintaan HTTP ke URL penyedia.
    doFetch(target.url, {
      // Metode POST (chat completions memakai POST).
      method: "POST",
      // Header (kunci API ada di sini; tidak pernah ditulis ke log).
      headers,
            // AbortSignal.timeout(ms) membatalkan fetch bila melewati batas waktu (galat bernama TimeoutError). `Math.max(1, ...)`
            // memastikan nilainya tidak 0 atau negatif.
      signal: AbortSignal.timeout(Math.max(1, timeoutMs ?? opts.timeoutMs())),
      // Mode redirect: "manual" untuk kunci milik pengguna agar kunci tidak ikut terkirim ke host lain; bawaan mengikuti pengalihan.
      redirect: opts.redirect ?? "follow",
      // Badan permintaan JSON dari penelepon.
      body: opts.body,
    });
    // Jalur biasa (bukan Numes): satu panggilan langsung.
  if (!target.pool) return await send(target.headers);
    // Jalur Numes: kolam kunci menjalankan percobaan berurutan. Hanya galat 401, 402, 403, dan 429 pindah ke kunci
    // berikutnya; batas waktu dan galat sambungan menghentikan percobaan ke model itu.
  const run = await runWithNumesKeys(
    // Kolam kunci Numes yang akan dicoba berurutan.
    target.pool,
    // Fungsi yang dijalankan per kunci: menerima kunci, nomor urut, dan batas waktu percobaan.
    async (key, _index, timeoutMs) => {
      // Kirim dengan header yang ditambah `Authorization` kunci ini.
      const resp = await send({ ...target.headers, Authorization: `Bearer ${key}` }, timeoutMs);
            // Jawaban 2xx dikembalikan langsung. Selain itu, jenis galat dibaca dari salinan badan (`resp.clone()` supaya
            // badan asli tetap bisa dibaca pemanggil).
      if (resp.ok) return { status: resp.status, resp };
      // Jenis galat dari badan respons (misalnya "insufficient_credits"); null bila tidak terbaca.
      let errorType: string | null = null;
      // Blok `try`: badan galat bisa bukan JSON.
      try {
        // Baca jenis galat dari salinan badan (`clone()` agar badan asli tetap bisa dibaca penelepon).
        errorType = numesErrorType(await resp.clone().json());
      } catch {
        /* badan bukan JSON */
      }
      return { status: resp.status, retryAfter: resp.headers.get("retry-after"), errorType, resp };
    },
    // Opsi untuk pelaksana kolam kunci.
    {
      // Label untuk log: nama entri.
      label: target.entry,
      // Boleh lanjut ke kunci berikutnya selama masih ada waktu.
      canContinue: opts.canRetry ?? (() => opts.timeoutMs() > 0),
      // Fungsi log; bawaan `console.warn`, hanya memuat nomor kunci, tidak pernah nilainya.
      log: opts.log ?? ((line) => console.warn(line)),
      // Batas waktu satu percobaan Numes.
      callTimeoutMs: opts.numesTimeoutMs,
      // Batas waktu keseluruhan.
      limitMs: opts.timeoutMs,
      // Anggaran bersama semua entri Numes.
      budget: opts.numesBudget,
    },
  );
    // Hasil: Response sukses, atau lempar galat jaringan terakhir, atau (di bawah) 503 buatan bila tak ada percobaan.
  if (run.reply) return run.reply.resp;
  // Ada galat jaringan terakhir (bukan respons HTTP): lempar agar penelepon mencatat alasannya.
  if (run.error) throw run.error;
  // Tidak ada percobaan (semua kunci didinginkan, model sedang didinginkan karena lambat, atau anggaran Numes habis):
  // jawaban 503 buatan, supaya dicatat seperti galat penyedia lain dan rantai lanjut ke penyedia berikutnya.
  const reason = run.skipped === "model_cooling" ? "numes_model_cooling" : run.skipped === "budget" ? "numes_budget_spent" : "no_numes_key_available";
  // Respons 503 buatan berisi kode alasan agar dicatat seperti galat penyedia lain.
  return new Response(JSON.stringify({ error: reason }), { status: 503, headers: { "Content-Type": "application/json" } });
}

// CLAUDE_MIN_MAX_TOKENS : batas bawah max_tokens untuk Claude dan model penalaran OpenAI, karena penalaran tersembunyi
// ikut memakai jatah ini. Menurunkannya berisiko jawaban terpotong sebelum JSON ditutup.
/** Batas bawah max_tokens untuk Claude, karena penalaran tersembunyinya ikut memakai jatah ini. */
export const CLAUDE_MIN_MAX_TOKENS = 8000;

// chatBody (di bawah): Claude dan OpenAI mendapat batas token yang dinaikkan dan tanpa temperature (Claude) atau
// dengan `max_completion_tokens` (OpenAI); penyedia lain memakai temperature dan max_tokens biasa.
/**
 * Badan permintaan chat per penyedia. Claude menolak `temperature` dengan HTTP 400
 * ("`temperature` is deprecated for this model"), dan penalaran tersembunyinya memakai jatah
 * `max_tokens`, sehingga jawaban bisa kosong bila jatahnya pas-pasan. Untuk Claude, `temperature`
 * dihilangkan dan `max_tokens` dinaikkan minimal 8.000 (2.400 terlalu kecil: draf lowongan GoTo 23 November 2026
 * terpotong sebelum JSON ditutup, lalu ditolak sebagai not_a_letter).
 */
export function chatBody(
  target: Pick<ResolvedModel, "provider" | "model">,
  messages: { role: string; content: string }[],
  opts: { temperature: number; maxTokens: number },
): Record<string, unknown> {
  /**
   * Konsep: tiap penyedia punya aturan parameter sendiri; fungsi ini menyusun badan JSON yang sesuai.
   * Contoh Claude: `{ model, messages, max_tokens: 8000 }` (tanpa temperature); contoh Gemini atau OpenRouter: `{ model, messages, temperature: 0.2, max_tokens: 1500 }`.
   * Kalau diubah: mengirim `temperature` atau `max_tokens` yang tidak didukung ke OpenAI penalaran membuat panggilan ditolak (HTTP 400).
   */
  if (target.provider === "anthropic") {
    // Claude: tanpa temperature, batas token dinaikkan minimal ke 8000 karena penalaran tersembunyinya memakai jatah yang sama.
    return { model: target.model, messages, max_tokens: Math.max(opts.maxTokens, CLAUDE_MIN_MAX_TOKENS) };
  }
  // OpenAI (BYOK): model penalaran OpenAI menolak `max_tokens` dan `temperature` selain bawaan, sedangkan
  // `max_completion_tokens` diterima semua model chat completions. Jatahnya dinaikkan seperti Claude karena
  // penalaran tersembunyi ikut memakainya. Belum diuji dengan key OpenAI sungguhan (23 November 2026).
  if (target.provider === "openai") {
    // OpenAI: pakai `max_completion_tokens` (diterima semua model chat) dan tanpa temperature.
    return { model: target.model, messages, max_completion_tokens: Math.max(opts.maxTokens, CLAUDE_MIN_MAX_TOKENS) };
  }
  // Penyedia lain: format chat completions biasa.
  return { model: target.model, messages, temperature: opts.temperature, max_tokens: opts.maxTokens };
}

// ---- Anggaran waktu: dua batas bekerja bersamaan. Per panggilan (DEFAULT_AI_CALL_TIMEOUT_MS) dan total seluruh rantai
// (DEFAULT_AI_TOTAL_BUDGET_MS). Bila sisa anggaran < MIN_AI_CALL_MS, panggilan berikutnya tidak dilakukan.
// ---- batas waktu rantai ------------------------------------------------------------------------------------
// Dulu tiap panggilan punya batas sendiri (40 detik) dan rantai tidak punya batas total, jadi empat model yang
// lambat bisa menahan pengguna lebih dari 50 detik tanpa jawaban (uji E2E klik 20 November 2026, temuan 13).
// Kini seluruh rantai berbagi satu anggaran waktu yang dihitung sejak permintaan masuk, dan klien menyerah
// sedikit sesudahnya (src/lib/draftProgress.ts DRAFT_CLIENT_TIMEOUT_MS), jadi galat dari server tiba lebih dulu.

// Numes (model gratis, sering lambat) punya jatah sendiri di numes-keys.ts: 12 detik per percobaan (secret NUMES_TIMEOUT_MS),
// dan seluruh entri Numes dalam satu permintaan paling banyak 40% anggaran total atau 15 detik, mana yang lebih kecil
// (NumesBudget). Insiden 25 Nov 2026: Numes menghabiskan seluruh anggaran 34 detik, Gemini tidak pernah dipanggil, balasan 502.

/** Batas satu panggilan model bila secret AI_CALL_TIMEOUT_MS tidak diisi. */
export const DEFAULT_AI_CALL_TIMEOUT_MS = 20_000;
/** Anggaran total untuk semua panggilan model dalam satu permintaan, dihitung sejak permintaan masuk. */
export const DEFAULT_AI_TOTAL_BUDGET_MS = 34_000;
/** Sisa anggaran yang lebih kecil dari ini tidak cukup untuk satu panggilan model, jadi rantai berhenti. */
export const MIN_AI_CALL_MS = 4_000;

// nextCallTimeoutMs (di bawah): `remaining` = anggaran dikurangi waktu terpakai. Bila `remaining` kurang dari minimum (4 detik
// bawaan) atau bukan angka (`!(x >= y)` juga menangkap NaN), hasilnya 0 (berhenti). Selain itu `min(perCallMs, remaining)`.
/**
 * Batas waktu untuk panggilan model berikutnya: `perCallMs`, tetapi tidak melebihi sisa anggaran.
 * 0 berarti sisa anggaran terlalu sedikit dan rantai harus berhenti.
 */
export function nextCallTimeoutMs(input: { perCallMs: number; totalBudgetMs: number; elapsedMs: number; minCallMs?: number }): number {
  // Sisa anggaran waktu total.
  const remaining = input.totalBudgetMs - input.elapsedMs;
  // Sisa kurang dari minimum satu panggilan (atau bukan angka): kembalikan 0, artinya berhenti mencoba.
  if (!(remaining >= (input.minCallMs ?? MIN_AI_CALL_MS))) return 0;
  /**
   * Batas waktu panggilan berikutnya: yang lebih kecil antara batas per panggilan dan sisa anggaran.
   * Contoh: perCallMs 20000, totalBudgetMs 34000, elapsedMs 25000 menghasilkan sisa 9000 sehingga hasil 9000; elapsedMs 31000 menghasilkan sisa 3000 (di bawah 4000) sehingga hasil 0.
   */
  return Math.max(0, Math.min(input.perCallMs, remaining));
}

// DEFAULT_AI_RESERVE_MS (di bawah): bagian anggaran (20 detik) yang dicadangkan untuk kandidat Claude terakhir.
/** Cadangan waktu untuk kandidat Anthropic (berbayar, paling andal) di akhir rantai. */
// 20 detik dari 34: uji 25 Nov 2026 menunjukkan Claude Haiku habis waktu pada 12 detik saat menulis surat lengkap.
// Model gratis tinggal 14 detik; anggaran total tetap 34 detik supaya pesan gagal muncul sekitar 40 detik.
export const DEFAULT_AI_RESERVE_MS = 20_000;

// budgetForCandidate (di bawah): bila ada kandidat bercadangan (`firstReservedIndex >= 0`) dan kandidat ini sebelumnya
// (`index < firstReservedIndex`), anggarannya dikurangi cadangan (34 - 20 = 14 detik bawaan) dan `reserveAhead` true.
// Kandidat lain memakai seluruh anggaran.
/**
 * Anggaran total untuk kandidat ke-`index`. Insiden 25 November 2026: model gratis (Numes, Gemini, Gemma, OpenRouter)
 * menghabiskan 34 detik, lalu Anthropic di akhir rantai dilewati dengan "time_budget 0ms" dan pengguna melihat
 * "Layanan AI sedang sibuk". Kandidat sebelum Anthropic pertama hanya boleh memakai anggaran dikurangi cadangan.
 */
export function budgetForCandidate(input: { index: number; firstReservedIndex: number; totalBudgetMs: number; reserveMs: number }): {
  budgetMs: number;
  reserveAhead: boolean;
} {
  // Cadangan berlaku bila ada kandidat bercadangan dan kandidat ini berada sebelumnya.
  const reserveAhead = input.firstReservedIndex >= 0 && input.index < input.firstReservedIndex;
  /**
   * Anggaran kandidat: bila cadangan berlaku, total dikurangi cadangan; selain itu seluruh anggaran.
   * Contoh: total 34000, cadangan 20000; kandidat gratis di depan Claude mendapat 14000, Claude sendiri mendapat 34000.
   */
  return { budgetMs: reserveAhead ? Math.max(0, input.totalBudgetMs - input.reserveMs) : input.totalBudgetMs, reserveAhead };
}

// positiveMs (di bawah): membaca angka dari secret (string). Bila kosong, bukan angka berhingga, atau tidak positif,
// dipakai nilai bawaan `fallback`.
/** Angka dari secret (string) atau bawaan bila kosong, bukan angka, atau tidak positif. */
export function positiveMs(raw: string | undefined | null, fallback: number): number {
  // Ubah teks secret menjadi angka (NaN bila bukan angka).
  const n = Number(raw);
  // Pakai angka bila ada, berhingga, dan positif; selain itu nilai bawaan. Contoh: `positiveMs("15000", 20000)` menghasilkan 15000, `positiveMs("abc", 20000)` menghasilkan 20000.
  return raw && Number.isFinite(n) && n > 0 ? n : fallback;
}

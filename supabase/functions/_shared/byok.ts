/**
 * supabase/functions/_shared/byok.ts : BYOK ("Bring Your Own Key") di sisi Edge Function. Pengguna boleh menyimpan
 * API key miliknya sendiri (OpenAI, Anthropic, Gemini, dst.) supaya draf dibuat dengan kunci itu, bukan kunci Applify.
 * File ini mendekripsi key, menyusun rantai model dari key itu, menyusun badan permintaan per format API,
 * membaca balasan, membatasi laju, dan menyamarkan key di log.
 *
 * PERAN FILE
 * Key pengguna disimpan terenkripsi di tabel `user_llm_keys`, dienkripsi oleh backend Fastify
 * dengan AES-256-GCM. Edge Function membacanya sebagai ciphertext lalu mendekripsinya DI SINI, sesaat sebelum dipakai.
 *   - kunci enkripsi = SHA-256 dari secret BYOK_ENCRYPTION_KEY;
 *   - format simpan  = base64( iv[12 byte] | tag[16 byte] | ciphertext );
 *   - AAD (data tambahan terautentikasi) = "applify-byok:v1:<user_id>:<provider>", yang mengikat ciphertext ke
 *     pemilik dan penyedianya: ciphertext pengguna lain atau penyedia lain GAGAL didekripsi.
 * WebCrypto (API enkripsi bawaan browser, Deno, dan Node) meminta tag di BELAKANG ciphertext, sehingga urutannya ditukar.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini memakai `globalThis.crypto.subtle` yang ada di Deno dan Node, jadi bisa dites
 * dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/generate-application/index.ts (membaca saklar `byokEnabled`, memuat dan
 * mendekripsi key lewat `loadByokKeys`, menyusun rantai lewat `byokChain` dan `combinedChain`, membaca balasan
 * lewat `readCompletion`, dan memakai `redactSecrets`, `isAuthFailure`, `byokRateDecision`). Memanggil:
 * providers.ts (`chatBody`, `CLAUDE_MIN_MAX_TOKENS`, tipe `ResolvedModel`), numes-keys.ts (tipe `NumesKeyPool`),
 * byok-providers.ts (daftar preset). Pasangannya di backend: backend/services/byok-crypto.ts (yang mengenkripsi).
 * Analogi Laravel: seperti `Crypt::decryptString()` dengan kunci aplikasi, ditambah service class yang memilih
 * driver (OpenAI atau Anthropic) berdasarkan pengaturan pengguna.
 *
 * DAFTAR ISI
 *   - BYOK_MIN_SECRET_LENGTH, DEFAULT_BYOK_RATE_LIMIT_PER_HOUR : konstanta batas.
 *   - byokEnabled        : saklar fitur dari secret.
 *   - b64ToBytes, byokAad, decryptByokKey : dekripsi satu key.
 *   - ByokRow, ByokCredential, loadByokKeys : memuat dan mendekripsi semua key pengguna.
 *   - ChainTarget, byokChain, combinedChain : menyusun rantai model.
 *   - requestBody, readCompletion : badan permintaan dan pembacaan balasan per format.
 *   - byokRateDecision   : batas draf per jam.
 *   - isAuthFailure, redactSecrets : penanganan galat dan kerahasiaan key.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa key pengguna disimpan terenkripsi, bukan teks biasa?
 *   J: Bila database bocor, key pengguna tidak ikut terbaca. Hanya pemegang secret BYOK_ENCRYPTION_KEY (backend
 *      dan Edge Function) yang bisa mendekripsi.
 *   T: Apa fungsi AAD?
 *   J: AAD mengikat ciphertext ke `user_id` dan penyedia. Salinan ciphertext yang dipindah ke baris pengguna lain
 *      gagal didekripsi karena AAD-nya berbeda.
 *   T: Apakah draf BYOK memotong kuota Applify atau bisa jatuh ke key Applify?
 *   J: Rantai BYOK hanya memakai key pengguna, jadi tidak tertagih ke Applify. Rantai Applify ditambahkan di
 *      belakangnya hanya bila kuota bulanan masih ada (atau mode "analyze" yang tidak memotong kuota).
 *   T: Kenapa hanya status 401 yang menandai key tidak valid?
 *   J: 403 juga dipakai OpenAI dan Anthropic untuk model yang tidak boleh diakses; model pilihan yang salah tidak
 *      boleh mematikan key yang sebenarnya sah.
 */
// Bring Your Own Key (BYOK) untuk Edge Function generate-application. TypeScript murni dengan WebCrypto
// (globalThis.crypto.subtle ada di Deno dan Node), supaya bisa dites dengan node:test.
//
// Backend (backend/services/byok-crypto.ts) mengenkripsi API key pengguna dengan AES-256-GCM:
//   kunci   = SHA-256(BYOK_ENCRYPTION_KEY)
//   simpan  = base64(iv[12] | tag[16] | ciphertext)
//   AAD     = "applify-byok:v1:<user_id>:<provider>"
// WebCrypto meminta tag di BELAKANG ciphertext, jadi urutannya ditukar sebelum didekripsi.
// AAD mengikat ciphertext ke baris pemiliknya: ciphertext milik pengguna lain atau penyedia lain gagal didekripsi.
//
// Rancangan lengkap: Applify-Obsidian/NextRoadMap/19 - Rancangan BYOK (2026-11-23).md

// Dari providers.ts: `chatBody` (badan permintaan gaya OpenAI), `CLAUDE_MIN_MAX_TOKENS` (batas bawah max_tokens),
// tipe `ResolvedModel` (satu kandidat model dari kunci Applify). `type` = hanya tipe, dibuang saat kompilasi.
import { chatBody, CLAUDE_MIN_MAX_TOKENS, type ResolvedModel } from "./providers.ts";
// Tipe kolam kunci Numes (kunci platform Applify), hanya untuk anotasi tipe pada ChainTarget.
import type { NumesKeyPool } from "./numes-keys.ts";
// Dari byok-providers.ts: versi API Anthropic, daftar preset, pencari preset aman, regex nama model, tipe format.
import { ANTHROPIC_VERSION, BYOK_PRESETS, byokPreset, MODEL_NAME_RE, type ByokFormat } from "./byok-providers.ts";

// Panjang minimal secret enkripsi. Secret lebih pendek ditolak di decryptByokKey (galat "byok_secret_missing").
export const BYOK_MIN_SECRET_LENGTH = 32;

// (Bawaan batas draf per jam untuk pengguna BYOK; bisa diganti lewat secret BYOK_RATE_LIMIT_PER_HOUR.)
/** Batas draf per jam untuk pengguna BYOK bila secret BYOK_RATE_LIMIT_PER_HOUR tidak diisi. */
export const DEFAULT_BYOK_RATE_LIMIT_PER_HOUR = 30;

/**
 * byokEnabled : saklar fitur BYOK. Benar HANYA bila nilai secret tepat teks "true". Nilai lain ("TRUE", "1",
 * kosong, undefined) berarti fitur mati dan perilaku lama dipertahankan.
 */
export function byokEnabled(raw: string | undefined | null): boolean {
  /**
   * Fitur BYOK (kunci API milik pengguna) hanya aktif bila nilai env persis "true".
   * Contoh: "true" menghasilkan true; "TRUE", "1", "", null, dan undefined semuanya false.
   * Kalau diubah: melonggarkan perbandingan (misalnya menerima "1") membuat fitur menyala tanpa sengaja; mematikan fitur cukup dengan mengosongkan env.
   */
  return raw === "true";
}

/**
 * b64ToBytes : mengubah teks base64 menjadi byte. `atob` memberi string biner (satu karakter = satu byte);
 * loop menyalin kode tiap karakter ke `Uint8Array`.
 */
function b64ToBytes(b64: string): Uint8Array {
  // Dekode teks base64 menjadi string biner (satu karakter per byte).
  const bin = atob(b64);
  // Siapkan larik byte kosong sepanjang hasil dekode.
  const out = new Uint8Array(bin.length);
  // Salin kode tiap karakter (0 sampai 255) ke larik byte.
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  // Kembalikan byte hasil dekode.
  return out;
}

/**
 * byokAad : menyusun AAD "applify-byok:v1:<userId>:<provider>" sebagai byte (UTF-8). Harus sama persis dengan
 * yang dipakai backend saat mengenkripsi, jika tidak dekripsi gagal.
 */
export function byokAad(userId: string, provider: string): Uint8Array {
  /**
   * AAD (Additional Authenticated Data) = data tambahan yang ikut dilindungi tag GCM tetapi tidak dienkripsi: mengikat ciphertext ke pemilik dan penyedianya.
   * Contoh: `applify-byok:v1:3f2a...:openai`. Ciphertext milik pengguna lain atau penyedia lain gagal didekripsi karena AAD-nya berbeda.
   */
  return new TextEncoder().encode(`applify-byok:v1:${userId}:${provider}`);
}

/**
 * decryptByokKey : mendekripsi satu key pengguna.
 * Parameter : `b64` (ciphertext base64 dari database), `secret` (BYOK_ENCRYPTION_KEY), `ctx` ({ userId, provider }).
 * Nilai kembali : teks key asli. Melempar Error bila secret kurang dari 32 karakter ("byok_secret_missing"),
 * data terlalu pendek ("byok_ciphertext_short"), atau tag/AAD tidak cocok (galat dari WebCrypto).
 *
 * Langkah kerja:
 *   1. Periksa secret dan panjang data (minimal 12 + 16 + 1 byte).
 *   2. Potong byte: iv = 12 byte pertama, tag = 16 berikutnya, ciphertext = sisanya.
 *   3. WebCrypto menginginkan ciphertext lalu tag, maka keduanya disambung dalam urutan itu (`ctTag`).
 *   4. Kunci AES = SHA-256(secret), diimpor sebagai kunci AES-GCM yang tidak bisa diekspor (`false`) dan hanya
 *      untuk dekripsi.
 *   5. `subtle.decrypt` dengan iv, AAD, dan panjang tag 128 bit; hasilnya didekode UTF-8.
 *
 * Efek samping : tidak ada. Kalau diubah: mengubah urutan iv/tag/ciphertext atau rumus kunci membuat semua key
 * lama gagal didekripsi karena tidak lagi cocok dengan cara backend mengenkripsi.
 */
/** Dekripsi satu key. Melempar galat bila secret kurang, data rusak, atau AAD tidak cocok. */
export async function decryptByokKey(
  // Teks base64 dari kolom key_encrypted: gabungan iv (12 byte), tag (16 byte), dan ciphertext.
  b64: string,
  // Secret enkripsi dari env (sama dengan yang dipakai backend saat mengenkripsi).
  secret: string,
  // Id pengguna dan penyedia pemilik baris; dipakai untuk menyusun AAD.
  ctx: { userId: string; provider: string },
): Promise<string> { // Tipe kembalian: janji (Promise) berisi teks kunci API asli (plaintext) setelah didekripsi.
  /**
   * Konsep: AES-256-GCM = enkripsi simetris yang sekaligus memeriksa keaslian data lewat tag; data yang diubah satu bit pun gagal didekripsi.
   * Bila gagal: melempar `byok_secret_missing` (secret kosong atau kurang dari 32 karakter), `byok_ciphertext_short` (data terlalu pendek), atau galat WebCrypto (secret salah, data diubah, atau AAD tidak cocok).
   * Kalau diubah: mengganti `additionalData` atau urutan iv|tag|ciphertext membuat semua kunci lama tidak bisa didekripsi; menurunkan batas panjang secret melemahkan keamanan.
   */
  if (!secret || secret.length < BYOK_MIN_SECRET_LENGTH) throw new Error("byok_secret_missing");
  // Ubah base64 menjadi byte.
  const buf = b64ToBytes(b64);
  // Terlalu pendek untuk memuat iv, tag, dan setidaknya satu byte ciphertext.
  if (buf.length < 12 + 16 + 1) throw new Error("byok_ciphertext_short");
  // 12 byte pertama = vektor inisialisasi (iv).
  const iv = buf.subarray(0, 12);
  // 16 byte berikutnya = tag autentikasi GCM.
  const tag = buf.subarray(12, 28);
  // Sisanya = ciphertext.
  const ct = buf.subarray(28);
  // WebCrypto meminta tag di BELAKANG ciphertext: siapkan larik gabungan.
  const ctTag = new Uint8Array(ct.length + tag.length);
  // Salin ciphertext ke awal larik.
  ctTag.set(ct, 0);
  // Salin tag sesudahnya.
  ctTag.set(tag, ct.length);
  // Akses WebCrypto yang ada di Deno dan Node.
  const subtle = globalThis.crypto.subtle;
  // Turunkan kunci 256-bit dari secret dengan hash SHA-256.
  const raw = await subtle.digest("SHA-256", new TextEncoder().encode(secret));
  // Impor byte hasil hash sebagai kunci AES-GCM yang hanya bisa mendekripsi.
  const key = await subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["decrypt"]);
  // Dekripsi dengan iv, AAD, dan panjang tag 128 bit.
  const plain = await subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: byokAad(ctx.userId, ctx.provider), tagLength: 128 }, // Parameter AES-GCM: `iv` (nonce 12 byte), AAD = pengikat konteks (userId+provider) agar ciphertext tidak bisa ditukar antar baris, panjang tag 128 bit.
    key, // Kunci AES-256 hasil turunan secret.
    ctTag, // Ciphertext+tag dari database. Bila salah satu bagian (secret/iv/AAD/data) berubah, `decrypt` melempar galat (tanda dirusak atau salah secret).
  );
  // Ubah byte hasil dekripsi menjadi teks (kunci API).
  return new TextDecoder().decode(plain);
}

// ByokRow : satu baris tabel key milik pengguna: penyedia, ciphertext, status ("valid" atau lainnya), model pilihan.
export interface ByokRow {
  // Nama penyedia (misalnya "openai").
  provider: string;
  // Ciphertext base64 dari kolom key_encrypted.
  key_encrypted: string;
  // Status key: "valid" atau lainnya (misalnya "invalid"); kosong dianggap valid.
  status?: string | null;
  // Model pilihan pengguna; kosong berarti memakai model bawaan preset.
  model?: string | null;
}

// ByokCredential : key SUDAH didekripsi (`key`), siap dipakai. `keyEncrypted` disimpan agar saat key ditandai invalid
// hanya baris dengan ciphertext yang sama yang diubah (tidak menimpa key pengganti).
export interface ByokCredential {
  // Nama penyedia.
  provider: string;
  // Kunci API yang sudah didekripsi (hanya hidup di memori, tidak boleh dicatat).
  key: string;
  // Model pilihan pengguna yang sudah lolos validasi nama.
  model?: string;
  /** Ciphertext baris asal, dipakai sebagai syarat saat menandai key invalid (hindari menimpa key pengganti). */
  keyEncrypted?: string;
}

/**
 * loadByokKeys : mendekripsi semua key pengguna yang layak dipakai.
 * Parameter : `rows` (baris dari database, boleh null), `secret`, `userId`.
 * Nilai kembali : `{ creds, failed }`. `creds` = key siap pakai, `failed` = nama penyedia yang gagal didekripsi
 * (nama saja, tanpa isi key).
 *
 * Langkah kerja:
 *   1. Lewati baris kosong, penyedia yang bukan preset terverifikasi, dan baris yang `status`-nya bukan "valid".
 *   2. Dekripsi; hasil kosong dilewati; galat dekripsi dicatat di `failed` dan loop lanjut.
 *   3. Model pilihan pengguna dipakai hanya bila lolos regex MODEL_NAME_RE.
 *   4. Urutkan menurut urutan preset di BYOK_PRESETS.
 * Efek samping : tidak ada. Kalau diubah: menghapus `try/catch` membuat satu key rusak menggagalkan seluruh draf.
 */
/**
 * Dekripsi semua key pengguna yang statusnya valid dan penyedianya preset terverifikasi. Baris yang gagal
 * didekripsi dilewati dan dicatat di `failed` (nama penyedia saja, tanpa isi), supaya draf tetap bisa jalan
 * dengan key Applify. Urutan hasil mengikuti urutan preset (OpenAI dan Anthropic lebih dulu).
 */
/**
 * Konsep: mendekripsi semua key pengguna; key yang gagal tidak menjatuhkan permintaan, namanya dicatat di `failed` supaya penelepon bisa memberi tahu pengguna.
 * Contoh masukan: `[{ provider: "openai", key_encrypted: "<base64>", status: "valid", model: "gpt-x" }]`; keluaran: `{ creds: [{ provider: "openai", key: "sk-...", model: "gpt-x", keyEncrypted: "<base64>" }], failed: [] }`.
 * Kalau diubah: bila `status` tidak dicek, key yang sudah ditandai invalid dicoba lagi tiap permintaan dan menimbulkan 401 berulang.
 */
export async function loadByokKeys(
  rows: ByokRow[] | null | undefined, // Baris BYOK dari tabel (bisa null/undefined bila query kosong); SQL: `SELECT provider, key_encrypted, status, model FROM user_llm_keys WHERE user_id = ...`.
  secret: string, // Secret enkripsi dari env; tidak pernah ditulis di log.
  userId: string, // Id pengguna pemilik baris (dipakai untuk AAD).
): Promise<{ creds: ByokCredential[]; failed: string[] }> { // Hasil: `creds` (kunci siap pakai) dan `failed` (nama penyedia yang gagal didekripsi, tanpa isi kunci).
  // Penampung key yang berhasil didekripsi.
  const creds: ByokCredential[] = [];
  // Penampung nama penyedia yang gagal didekripsi.
  const failed: string[] = [];
  // Telusuri tiap baris key; `?? []` aman bila `rows` null.
  for (const row of rows ?? []) {
    // Lewati baris kosong atau penyedia yang tidak dikenal atau belum terverifikasi.
    if (!row || !byokPreset(row.provider)) continue;
    // Lewati key yang sudah ditandai tidak valid.
    if (row.status && row.status !== "valid") continue;
    // Blok `try`: dekripsi bisa melempar galat.
    try {
      // Dekripsi key dengan secret dan konteks pemilik.
      const key = await decryptByokKey(row.key_encrypted, secret, { userId, provider: row.provider });
      // Hasil kosong dilewati.
      if (!key) continue;
      // Model pilihan dipakai hanya bila namanya lolos pola aman (`MODEL_NAME_RE`); selain itu undefined.
      const model = row.model && MODEL_NAME_RE.test(row.model) ? row.model : undefined;
      // Simpan key beserta ciphertext asalnya.
      creds.push({ provider: row.provider, key, model, keyEncrypted: row.key_encrypted });
    } catch { // Dekripsi gagal (secret berubah, data rusak, AAD tidak cocok): penyedia dicatat gagal, kunci lain tetap dicoba.
      // Dekripsi gagal: catat penyedianya (tanpa isi) di daftar gagal.
      failed.push(row.provider);
    }
  }
    // `findIndex` memberi posisi preset di daftar BYOK_PRESETS. `sort` memakai selisih posisi: yang lebih dulu di daftar
    // (OpenAI, Anthropic) tampil lebih awal.
  const order = (p: string) => BYOK_PRESETS.findIndex((x) => x.id === p);
  // Urutkan sesuai urutan preset (OpenAI dan Anthropic lebih awal).
  creds.sort((a, b) => order(a.provider) - order(b.provider));
  // Kembalikan key yang berhasil dan penyedia yang gagal.
  return { creds, failed };
}

// ChainTarget : satu tujuan panggilan dalam rantai. `source` membedakan key pengguna ("byok") dari key Applify
// ("applify", yang memotong kuota bulanan). `format` menentukan bentuk badan permintaan dan cara baca balasan.
export interface ChainTarget {
  /** Penyedia: nama penyedia Applify (providers.ts) atau id preset BYOK. */
  provider: string;
  // Nama entri untuk log dan pesan galat.
  entry: string;
  // Nama model yang dikirim.
  model: string;
  // Alamat endpoint.
  url: string;
  // Header permintaan (memuat kunci pembawa; tidak boleh dicatat).
  headers: Record<string, string>;
  // Format API: "openai" atau "anthropic".
  format: ByokFormat;
  /** "byok" bila memakai key pengguna, "applify" bila memakai key Applify (memotong kuota bulanan). */
  source: "byok" | "applify";
  /** Hanya untuk BYOK: ciphertext baris key asal. */
  keyEncrypted?: string;
  /** Hanya key Applify untuk Numes: kolam kunci platform (postChat di providers.ts memakainya). */
  pool?: NumesKeyPool;
}

/**
 * byokChain : menyusun rantai tujuan dari key pengguna. Hanya key pengguna yang dipakai; key Applify tidak pernah ikut.
 * Untuk tiap key: model pilihan pengguna dulu, lalu model bawaan preset (tanpa duplikat lewat `new Set`). Untuk tiap
 * model dibuat header sesuai format: "anthropic" memakai `x-api-key` dan `anthropic-version`; lainnya memakai
 * `Authorization: Bearer`. OpenRouter juga menerima header `HTTP-Referer` dan `X-Title`.
 * Entri diberi nama `byok:<id>:<model>` untuk log dan pesan galat.
 */
/**
 * Rantai BYOK: untuk tiap key pengguna, model pilihan pengguna dulu lalu model bawaan preset. Hanya key
 * pengguna yang dipakai (key Applify tidak pernah ikut), jadi panggilan BYOK tidak pernah tertagih ke Applify.
 */
/**
 * Konsep: ubah tiap key pengguna menjadi satu atau lebih tujuan panggilan; model pilihan pengguna dicoba dulu, lalu model bawaan preset.
 * Contoh: key Anthropic tanpa model pilihan menghasilkan dua target (claude-sonnet-5-5 dan claude-haiku-5-5) dengan header `x-api-key` dan `anthropic-version`; key OpenAI dengan model "gpt-x" menghasilkan satu target dengan header `Authorization: Bearer ...`.
 * Kalau diubah: bila URL berasal dari input pengguna, server bisa diarahkan ke alamat internal (SSRF); karena itu URL selalu diambil dari preset tetap.
 */
export function byokChain(creds: ByokCredential[]): ChainTarget[] {
  // Penampung semua tujuan.
  const out: ChainTarget[] = [];
  // Telusuri tiap key.
  for (const c of creds) {
    // Cari preset penyedia (tetap, aman).
    const preset = byokPreset(c.provider);
    // Lewati bila preset tidak ada atau key kosong.
    if (!preset || !c.key) continue;
        // Spread bersyarat: `[...(c.model ? [c.model] : [])]` menyisipkan model pilihan hanya bila ada; `new Set` membuang duplikat.
    const models = [...new Set([...(c.model ? [c.model] : []), ...preset.defaultModels])];
    // Satu target untuk tiap model.
    for (const model of models) {
      // Header dasar: tipe isi JSON.
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      // Anthropic memakai autentikasi sendiri.
      if (preset.format === "anthropic") {
        // Header `x-api-key` berisi kunci.
        headers["x-api-key"] = c.key;
        // Header `anthropic-version` wajib dari Anthropic.
        headers["anthropic-version"] = ANTHROPIC_VERSION;
      } else { // Selain Anthropic (OpenAI, Groq, dst.): memakai format OpenAI-compatible dengan header Authorization.
        // Penyedia lain: kunci pembawa standar.
        headers.Authorization = `Bearer ${c.key}`;
      }
      // Khusus OpenRouter.
      if (preset.id === "openrouter") {
        // Header opsional: situs pemanggil.
        headers["HTTP-Referer"] = "https://applify.id";
        // Header opsional: nama aplikasi.
        headers["X-Title"] = "Applify";
      }
      // Tambahkan target; `source: "byok"` menandai bahwa ini key pengguna (tidak memotong kuota bulanan Applify).
      out.push({ provider: preset.id, entry: `byok:${preset.id}:${model}`, model, url: preset.url, headers, format: preset.format, source: "byok", keyEncrypted: c.keyEncrypted });
    }
  }
  return out; // Kembalikan daftar target BYOK siap dipakai rantai model.
}

/**
 * combinedChain : menggabungkan rantai BYOK dan rantai Applify untuk satu permintaan. BYOK selalu di depan. Rantai
 * Applify ditambahkan hanya bila mode "analyze" (tidak memotong kuota) atau sisa kuota bulanan lebih dari 0.
 * Akibatnya pengguna BYOK yang kuotanya habis masih bisa membuat draf, tetapi bila semua key-nya gagal permintaan
 * tidak jatuh ke key Applify.
 */
/**
 * Gabungan rantai satu permintaan: rantai BYOK dulu, lalu rantai Applify hanya bila kuota bulanan masih ada
 * (atau mode analyze yang memang tidak memotong kuota). Pengguna BYOK yang kuotanya habis tetap bisa membuat
 * draf, tetapi bila semua key-nya gagal, permintaannya tidak jatuh ke key Applify.
 */
/**
 * Konsep: gabungkan key pengguna (BYOK) dan model Applify menjadi satu rantai; BYOK selalu lebih dulu.
 * Model Applify hanya ikut bila mode "analyze" atau kuota bulanan masih ada; pengguna tanpa kuota tetapi punya key sendiri tetap bisa membuat draf.
 * Kalau diubah: bila urutan dibalik, key pengguna tidak dipakai lebih dulu dan kuota Applify terpotong tanpa perlu.
 */
export function combinedChain(input: {
  byok: ChainTarget[]; // Target BYOK milik pengguna (dipakai lebih dulu).
  applify: ResolvedModel[]; // Model Applify sebagai cadangan.
  quotaRemaining: number; // Sisa kuota bulanan Applify.
  mode: string; // Mode: "analyze" tidak memakai kuota, selain itu mengikuti kuota.
}): ChainTarget[] { // Hasil: rantai gabungan berurutan (urutan = urutan dicoba).
    // `as const` mempersempit tipe menjadi literal ("openai", "applify") agar cocok dengan tipe ChainTarget.
  const applifyAllowed = input.mode === "analyze" || input.quotaRemaining > 0;
  // Rantai Applify kosong bila tidak diizinkan.
  const applify: ChainTarget[] = applifyAllowed
    // Tandai target Applify: format "openai" dan sumber "applify".
    ? input.applify.map((t) => ({ ...t, format: "openai" as const, source: "applify" as const }))
    : []; // Tidak diizinkan: tanpa model Applify (hanya key pengguna).
  // Gabungkan: key pengguna dulu, lalu Applify.
  return [...input.byok, ...applify];
}

/**
 * requestBody : menyusun badan JSON permintaan sesuai format. Format "anthropic" (Messages API): pesan bertipe
 * system digabung (dipisah baris kosong) ke field `system`, sisanya masuk `messages`, dan `max_tokens` wajib
 * (minimal CLAUDE_MIN_MAX_TOKENS). Format lain diserahkan ke `chatBody` di providers.ts.
 * `...(system ? { system } : {})` = spread bersyarat: field `system` hanya ada bila ada isinya.
 */
/**
 * Badan permintaan per format. Format OpenAI memakai chatBody (aturan khusus Claude lewat endpoint kompatibel
 * dan OpenAI tetap berlaku). Format Anthropic Messages memisahkan pesan system dan mewajibkan max_tokens.
 */
/**
 * Konsep: Anthropic Messages API berbeda dari format OpenAI: pesan "system" dipisah ke bidang `system` dan `max_tokens` wajib.
 * Contoh Anthropic: `{ model, max_tokens: 8000, system: "...", messages: [{role:"user",...}] }`; format lain memakai `chatBody` dari providers.ts.
 */
export function requestBody(
  target: Pick<ChainTarget, "provider" | "model" | "format">, // Target: penyedia, model, dan format balasannya.
  messages: { role: string; content: string }[], // Pesan percakapan (system/user) yang akan dikirim.
  opts: { temperature: number; maxTokens: number }, // Opsi: temperature (kreativitas model) dan batas token keluaran.
): Record<string, unknown> { // Hasil: objek JSON badan permintaan sesuai format penyedia.
  // Format Anthropic.
  if (target.format === "anthropic") {
    // Gabungkan semua pesan role "system" menjadi satu teks.
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    // Sisa pesan (user dan assistant).
    const rest = messages.filter((m) => m.role !== "system");
    // Badan permintaan Anthropic.
    return {
      // Nama model.
      model: target.model,
      // Batas token dinaikkan minimal ke batas bawah Claude.
      max_tokens: Math.max(opts.maxTokens, CLAUDE_MIN_MAX_TOKENS),
      // Bidang `system` hanya bila ada pesan system.
      ...(system ? { system } : {}),
      // Pesan selain system.
      messages: rest,
    };
  }
  // Format lain: badan chat completions biasa.
  return chatBody(target as Pick<ResolvedModel, "provider" | "model">, messages, opts);
}

/**
 * readCompletion : membaca balasan dari kedua format menjadi satu bentuk { text, model, finish }.
 * "anthropic": gabungkan semua blok `content` bertipe "text"; `finish` dari `stop_reason`.
 * Lainnya (OpenAI): `choices[0].message.content`, `finish` dari `finish_reason`. `?.` dan `?? ""` membuat
 * balasan yang bentuknya aneh menghasilkan teks kosong, bukan galat.
 */
/** Teks jawaban, nama model, dan alasan berhenti dari balasan kedua format. */
/**
 * Konsep: dua format balasan berbeda; fungsi ini menyeragamkan menjadi teks jawaban, nama model, dan alasan berhenti.
 * Contoh Anthropic: `{ content: [{ type: "text", text: "..." }], stop_reason: "end_turn" }`; contoh OpenAI: `{ choices: [{ message: { content: "..." }, finish_reason: "stop" }] }`.
 */
export function readCompletion(format: ByokFormat, json: any): { text: string; model?: string; finish?: string } {
  if (format === "anthropic") { // Format Anthropic: balasan berbentuk blok teks, bukan `choices`.
    // Anthropic: isi jawaban berupa larik blok; `[]` bila bentuknya tidak sesuai.
    const blocks = Array.isArray(json?.content) ? json.content : [];
    // Ambil hanya blok bertipe "text" lalu gabungkan.
    const text = blocks.filter((b: any) => b?.type === "text").map((b: any) => String(b.text ?? "")).join("");
    // Kembalikan teks, nama model, dan alasan berhenti.
    return { text, model: json?.model, finish: json?.stop_reason };
  }
  // OpenAI: ambil teks dari choices[0].message.content.
  return {
    // Teks jawaban (string kosong bila tidak ada).
    text: json?.choices?.[0]?.message?.content ?? "",
    // Nama model dari balasan.
    model: json?.model,
    // Alasan berhenti (misalnya "stop" atau "length").
    finish: json?.choices?.[0]?.finish_reason,
  };
}

/**
 * byokRateDecision : memutuskan apakah pengguna BYOK masih boleh membuat draf pada jam ini.
 * `recentCount` = jumlah draf dalam satu jam terakhir; `limitPerHour` = batas. Bila jumlah (angka berhingga)
 * kurang dari batas -> `{ allowed: true }`, selain itu -> `{ allowed: false, retryAfterSec: 3600 }`. Nilai yang
 * bukan angka berhingga ikut ditolak (gagal aman).
 */
/** Keputusan batas laju draf BYOK. `recentCount` = jumlah draf pengguna dalam satu jam terakhir. */
/**
 * Konsep: pembatas laju (rate limit) draf BYOK per jam supaya key pengguna tidak terkuras oleh klik berulang atau skrip.
 * Contoh: batas 30 per jam; `recentCount` 12 diizinkan; `recentCount` 30 ditolak dengan `retryAfterSec: 3600`.
 * Kalau diubah: `<` menjadi `<=` menambah satu draf per jam; mengganti `retryAfterSec` hanya mengubah petunjuk tunggu yang dikirim ke klien.
 */
export function byokRateDecision(input: { recentCount: number | null | undefined; limitPerHour: number }):
  { allowed: true } | { allowed: false; retryAfterSec: number } { // Hasil: diizinkan, atau ditolak dengan saran detik tunggu (`retryAfterSec`).
  // Ubah hitungan menjadi angka; null atau undefined dianggap 0.
  const count = Number(input.recentCount ?? 0);
  // Di bawah batas dan angkanya sah: izinkan.
  if (Number.isFinite(count) && count < input.limitPerHour) return { allowed: true };
  // Selain itu tolak dan sarankan menunggu satu jam.
  return { allowed: false, retryAfterSec: 3600 };
}

// (Catatan: hanya 401 yang berarti key ditolak. Lihat penjelasan 403 pada komentar lama di bawah.)
/**
 * Hanya 401 yang berarti key pengguna ditolak, jadi barisnya ditandai invalid. 403 tidak: OpenAI dan Anthropic
 * juga memakai 403 untuk model yang tidak boleh diakses, sehingga model pilihan yang salah tidak boleh
 * mematikan key yang sebenarnya sah.
 */
export function isAuthFailure(status: number): boolean {
  // Hanya status 401 yang berarti key ditolak penyedia; 403 dan lainnya bisa berarti hal lain (misalnya wilayah atau kuota).
  return status === 401;
}

/**
 * redactSecrets : menyamarkan key dari teks galat sebelum masuk log atau balasan. Untuk tiap key yang panjangnya
 * minimal 8 karakter, tiga potongan diganti "[disamarkan]": key utuh, 8 karakter pertama, dan 8 karakter terakhir.
 * Penggantian memakai `split(piece).join(...)` (ganti semua kemunculan tanpa regex, aman terhadap karakter khusus).
 */
/**
 * Hapus key dari teks galat penyedia sebelum teks itu masuk log atau balasan. Sebagian penyedia mengulang
 * potongan key di pesan 401. Potongan 8 karakter di awal dan akhir key juga disamarkan.
 */
/**
 * Konsep: kunci pengguna tidak boleh muncul di log atau pesan galat; fungsi ini menyamarkan kunci utuh, 8 karakter awal, dan 8 karakter akhirnya.
 * Contoh: `redactSecrets("401 invalid key sk-abcdef123456", ["sk-abcdef123456"])` menghasilkan `"401 invalid key [disamarkan]"`.
 * Kalau diubah: bila potongan 8 karakter dihapus, penyedia yang memantulkan sebagian kunci dalam pesan galat bisa membocorkannya.
 */
export function redactSecrets(text: string, secrets: (string | undefined)[]): string {
  // Salinan teks yang akan disamarkan.
  let out = text;
  // Telusuri tiap rahasia.
  for (const s of secrets) {
    // Lewati rahasia kosong atau kurang dari 8 karakter (terlalu pendek untuk dicocokkan dengan aman).
    if (!s || s.length < 8) continue;
    // Samarkan kunci utuh, 8 karakter awal, dan 8 karakter akhir.
    for (const piece of [s, s.slice(0, 8), s.slice(-8)]) {
      // `split(piece).join(...)` mengganti semua kemunculan potongan itu (tanpa regex, aman dari karakter khusus).
      out = out.split(piece).join("[disamarkan]");
    }
  }
  // Kembalikan teks yang sudah disamarkan.
  return out;
}

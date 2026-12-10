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
  return raw === "true";
}

/**
 * b64ToBytes : mengubah teks base64 menjadi byte. `atob` memberi string biner (satu karakter = satu byte);
 * loop menyalin kode tiap karakter ke `Uint8Array`.
 */
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * byokAad : menyusun AAD "applify-byok:v1:<userId>:<provider>" sebagai byte (UTF-8). Harus sama persis dengan
 * yang dipakai backend saat mengenkripsi, jika tidak dekripsi gagal.
 */
export function byokAad(userId: string, provider: string): Uint8Array {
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
  b64: string,
  secret: string,
  ctx: { userId: string; provider: string },
): Promise<string> {
  if (!secret || secret.length < BYOK_MIN_SECRET_LENGTH) throw new Error("byok_secret_missing");
  const buf = b64ToBytes(b64);
  if (buf.length < 12 + 16 + 1) throw new Error("byok_ciphertext_short");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ct = buf.subarray(28);
  const ctTag = new Uint8Array(ct.length + tag.length);
  ctTag.set(ct, 0);
  ctTag.set(tag, ct.length);
  const subtle = globalThis.crypto.subtle;
  const raw = await subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const key = await subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: byokAad(ctx.userId, ctx.provider), tagLength: 128 },
    key,
    ctTag,
  );
  return new TextDecoder().decode(plain);
}

// ByokRow : satu baris tabel key milik pengguna: penyedia, ciphertext, status ("valid" atau lainnya), model pilihan.
export interface ByokRow {
  provider: string;
  key_encrypted: string;
  status?: string | null;
  model?: string | null;
}

// ByokCredential : key SUDAH didekripsi (`key`), siap dipakai. `keyEncrypted` disimpan agar saat key ditandai invalid
// hanya baris dengan ciphertext yang sama yang diubah (tidak menimpa key pengganti).
export interface ByokCredential {
  provider: string;
  key: string;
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
export async function loadByokKeys(
  rows: ByokRow[] | null | undefined,
  secret: string,
  userId: string,
): Promise<{ creds: ByokCredential[]; failed: string[] }> {
  const creds: ByokCredential[] = [];
  const failed: string[] = [];
  for (const row of rows ?? []) {
    if (!row || !byokPreset(row.provider)) continue;
    if (row.status && row.status !== "valid") continue;
    try {
      const key = await decryptByokKey(row.key_encrypted, secret, { userId, provider: row.provider });
      if (!key) continue;
      const model = row.model && MODEL_NAME_RE.test(row.model) ? row.model : undefined;
      creds.push({ provider: row.provider, key, model, keyEncrypted: row.key_encrypted });
    } catch {
      failed.push(row.provider);
    }
  }
    // `findIndex` memberi posisi preset di daftar BYOK_PRESETS. `sort` memakai selisih posisi: yang lebih dulu di daftar
    // (OpenAI, Anthropic) tampil lebih awal.
  const order = (p: string) => BYOK_PRESETS.findIndex((x) => x.id === p);
  creds.sort((a, b) => order(a.provider) - order(b.provider));
  return { creds, failed };
}

// ChainTarget : satu tujuan panggilan dalam rantai. `source` membedakan key pengguna ("byok") dari key Applify
// ("applify", yang memotong kuota bulanan). `format` menentukan bentuk badan permintaan dan cara baca balasan.
export interface ChainTarget {
  /** Penyedia: nama penyedia Applify (providers.ts) atau id preset BYOK. */
  provider: string;
  entry: string;
  model: string;
  url: string;
  headers: Record<string, string>;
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
export function byokChain(creds: ByokCredential[]): ChainTarget[] {
  const out: ChainTarget[] = [];
  for (const c of creds) {
    const preset = byokPreset(c.provider);
    if (!preset || !c.key) continue;
        // Spread bersyarat: `[...(c.model ? [c.model] : [])]` menyisipkan model pilihan hanya bila ada; `new Set` membuang duplikat.
    const models = [...new Set([...(c.model ? [c.model] : []), ...preset.defaultModels])];
    for (const model of models) {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (preset.format === "anthropic") {
        headers["x-api-key"] = c.key;
        headers["anthropic-version"] = ANTHROPIC_VERSION;
      } else {
        headers.Authorization = `Bearer ${c.key}`;
      }
      if (preset.id === "openrouter") {
        headers["HTTP-Referer"] = "https://applify.id";
        headers["X-Title"] = "Applify";
      }
      out.push({ provider: preset.id, entry: `byok:${preset.id}:${model}`, model, url: preset.url, headers, format: preset.format, source: "byok", keyEncrypted: c.keyEncrypted });
    }
  }
  return out;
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
export function combinedChain(input: {
  byok: ChainTarget[];
  applify: ResolvedModel[];
  quotaRemaining: number;
  mode: string;
}): ChainTarget[] {
    // `as const` mempersempit tipe menjadi literal ("openai", "applify") agar cocok dengan tipe ChainTarget.
  const applifyAllowed = input.mode === "analyze" || input.quotaRemaining > 0;
  const applify: ChainTarget[] = applifyAllowed
    ? input.applify.map((t) => ({ ...t, format: "openai" as const, source: "applify" as const }))
    : [];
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
export function requestBody(
  target: Pick<ChainTarget, "provider" | "model" | "format">,
  messages: { role: string; content: string }[],
  opts: { temperature: number; maxTokens: number },
): Record<string, unknown> {
  if (target.format === "anthropic") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const rest = messages.filter((m) => m.role !== "system");
    return {
      model: target.model,
      max_tokens: Math.max(opts.maxTokens, CLAUDE_MIN_MAX_TOKENS),
      ...(system ? { system } : {}),
      messages: rest,
    };
  }
  return chatBody(target as Pick<ResolvedModel, "provider" | "model">, messages, opts);
}

/**
 * readCompletion : membaca balasan dari kedua format menjadi satu bentuk { text, model, finish }.
 * "anthropic": gabungkan semua blok `content` bertipe "text"; `finish` dari `stop_reason`.
 * Lainnya (OpenAI): `choices[0].message.content`, `finish` dari `finish_reason`. `?.` dan `?? ""` membuat
 * balasan yang bentuknya aneh menghasilkan teks kosong, bukan galat.
 */
/** Teks jawaban, nama model, dan alasan berhenti dari balasan kedua format. */
export function readCompletion(format: ByokFormat, json: any): { text: string; model?: string; finish?: string } {
  if (format === "anthropic") {
    const blocks = Array.isArray(json?.content) ? json.content : [];
    const text = blocks.filter((b: any) => b?.type === "text").map((b: any) => String(b.text ?? "")).join("");
    return { text, model: json?.model, finish: json?.stop_reason };
  }
  return {
    text: json?.choices?.[0]?.message?.content ?? "",
    model: json?.model,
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
export function byokRateDecision(input: { recentCount: number | null | undefined; limitPerHour: number }):
  { allowed: true } | { allowed: false; retryAfterSec: number } {
  const count = Number(input.recentCount ?? 0);
  if (Number.isFinite(count) && count < input.limitPerHour) return { allowed: true };
  return { allowed: false, retryAfterSec: 3600 };
}

// (Catatan: hanya 401 yang berarti key ditolak. Lihat penjelasan 403 pada komentar lama di bawah.)
/**
 * Hanya 401 yang berarti key pengguna ditolak, jadi barisnya ditandai invalid. 403 tidak: OpenAI dan Anthropic
 * juga memakai 403 untuk model yang tidak boleh diakses, sehingga model pilihan yang salah tidak boleh
 * mematikan key yang sebenarnya sah.
 */
export function isAuthFailure(status: number): boolean {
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
export function redactSecrets(text: string, secrets: (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) {
    if (!s || s.length < 8) continue;
    for (const piece of [s, s.slice(0, 8), s.slice(-8)]) {
      out = out.split(piece).join("[disamarkan]");
    }
  }
  return out;
}

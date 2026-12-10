/**
 * Data contoh untuk Kunci API Sendiri (BYOK) di mode demo (VITE_MOCK_MODE=true), tanpa server.
 *
 * Fungsi murni: mereka menerima daftar kunci dan mengembalikan daftar yang baru. Kunci utuh tidak pernah
 * disimpan atau dikembalikan; yang dibawa hanya 4 karakter terakhirnya, sama seperti server sungguhan.
 */
// Impor dari src/lib/llmKeys.ts: daftar id penyedia, fungsi menyisipkan dan menghapus kunci, dan tipe data.
import {
  LLM_PROVIDER_IDS, // daftar semua id penyedia yang didukung
  removeKey, // removeKey: membuang kunci milik satu penyedia dari daftar
  upsertKey, // upsertKey: menyisipkan atau mengganti kunci (insert or update) di dalam daftar
  type LlmKeyRow, // tipe satu baris kunci
  type LlmKeysResponse, // tipe balasan daftar kunci dari server
  type LlmProvider, // tipe nama penyedia
  type LlmTestResponse, // tipe balasan uji kunci
} from "../lib/llmKeys.ts";

/** Mode demo menyalakan fiturnya supaya tampilannya bisa dicoba. */
// Fungsi murni: tidak menyentuh jaringan; mengembalikan salinan daftar baru (tidak mengubah daftar masukan).
export function mockLlmKeysResponse(rows: readonly LlmKeyRow[]): LlmKeysResponse { // mode demo: fitur dinyalakan; semua penyedia ditawarkan; kunci disalin dari daftar masukan
  return { enabled: true, providers: [...LLM_PROVIDER_IDS], keys: [...rows] }; // objek balasan: enabled true, daftar penyedia, daftar kunci
}

/** Simpan kunci contoh: dianggap valid, hanya 4 karakter terakhir yang dibawa. Model pilihan ikut tersimpan (boleh kosong). */
// Parameter: daftar kunci saat ini, penyedia, kunci mentah, model pilihan (opsional), dan jam (bisa diganti di tes).
export function mockSaveKey( // simpan satu kunci contoh
  rows: readonly LlmKeyRow[], // daftar kunci yang ada (hanya baca)
  provider: LlmProvider, // penyedia yang dipilih
  apiKey: string, // kunci mentah dari kolom isian; hanya 4 karakter terakhir yang disimpan
  model: string | null = null, // model pilihan, null bila tidak diisi
  now: Date = new Date(), // jam sekarang sebagai parameter supaya tes bisa membekukan waktu
): { rows: LlmKeyRow[]; key: LlmKeyRow } { // tipe kembalian: daftar baru dan baris kunci yang disimpan
  const iso = now.toISOString(); // waktu dalam format ISO
  const key: LlmKeyRow = { provider, last4: apiKey.trim().slice(-4), status: "valid", lastValidatedAt: iso, updatedAt: iso, model }; // baris kunci: penyedia, 4 karakter terakhir, status valid (contoh), waktu uji dan ubah, model
  return { rows: upsertKey(rows, key), key }; // sisipkan atau ganti kunci di daftar; kembalikan daftar baru dan kunci itu
}

/** Uji ulang kunci contoh: selalu valid. Null bila penyedia ini belum punya kunci (server membalas 404 not_found). */
// Parameter: daftar kunci, penyedia, dan jam.
export function mockTestKey( // uji ulang kunci contoh
  rows: readonly LlmKeyRow[], // daftar kunci yang ada
  provider: LlmProvider, // penyedia yang diuji
  now: Date = new Date(), // jam sekarang
): { rows: LlmKeyRow[]; response: LlmTestResponse } | null { // tipe kembalian: daftar baru dan balasan uji, atau null bila kunci tidak ada
  const current = rows.find((r) => r.provider === provider); // cari kunci milik penyedia ini
  if (!current) return null; // tidak ada kunci: kembalikan null (server asli membalas 404 not_found)
  const key: LlmKeyRow = { ...current, status: "valid", lastValidatedAt: now.toISOString() }; // salin baris, tetapkan status valid, dan perbarui waktu uji
  return { rows: upsertKey(rows, key), response: { result: "valid", key } }; // simpan kunci yang diperbarui; balasan hasil uji valid beserta kunci
}

/** Hapus kunci contoh. */
// Hapus satu kunci dari daftar contoh.
export function mockDeleteKey(rows: readonly LlmKeyRow[], provider: LlmProvider): { rows: LlmKeyRow[]; deleted: boolean } { // tanda tangan: daftar kunci dan penyedia; kembalian daftar baru dan penanda terhapus
  return { rows: removeKey(rows, provider), deleted: rows.some((r) => r.provider === provider) }; // removeKey membuat daftar tanpa penyedia itu; deleted true bila sebelumnya ada kunci penyedia tersebut
}

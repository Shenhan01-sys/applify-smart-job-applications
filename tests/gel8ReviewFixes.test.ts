// Tes pembaca-source untuk src/services/approvalService.ts (syncPendingApprovalCoverLetter) dan src/components/AIApplyModal.tsx.
// Jalankan: node --test pada file tes ini. Aturan: gagal menyinkronkan surat ke persetujuan tidak boleh membuat penyimpanan draf tampak gagal; pengguna hanya diberi peringatan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

/**
 * Perbaikan hasil review Gelombang 8 untuk sinkron surat ke persetujuan. Seperti tes Gelombang 8 lain, tes ini membaca
 * kode sumber karena modal dan service bergantung pada supabase-js dan alias "@/".
 */
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: kegagalan sinkron surat menjadi hasil 'failed' (bukan melempar galat), surat kosong dilewati, dan modal memberi toast sesuai hasil.
test("E2E-04: gagal menyinkronkan surat ke persetujuan tidak membuat penyimpanan draf tampak gagal", () => {
  const service = read("../src/services/approvalService.ts"); // source layanan persetujuan
  const modal = read("../src/components/AIApplyModal.tsx"); // source modal Lamar

  assert.match(service, /export type CoverLetterSyncResult = "synced" \| "skipped" \| "failed"/); // wajib: tipe hasil sinkron tiga nilai
  const fn = service.slice(service.indexOf("export async function syncPendingApprovalCoverLetter")); // ambil fungsi sinkron sampai akhir blok
  const body = fn.slice(0, fn.indexOf("\n}\n")); // potong sampai penutup fungsi
  // Galat API ditangkap dan menjadi "failed"; surat kosong dilewati, tidak dilempar.
  assert.match(body, /catch \(err\)[\s\S]*return "failed"/); // wajib: galat ditangkap dan menjadi 'failed'
  assert.doesNotMatch(body, /throw /); // dilarang: melempar galat ke pemanggil
  assert.match(body, /if \(!trimmed\) return "skipped"/); // wajib: surat kosong menghasilkan 'skipped'

  // Kedua jalur (sunting dan tulis ulang) memberi peringatan, dan state surat tetap diperbarui sebelum peringatan.
  assert.equal((modal.match(/else if \(synced === "failed"\) toast\.warning\(APPROVAL_COVER_SYNC_FAILED\)/g) ?? []).length, 2); // dua jalur (sunting dan tulis ulang) memberi peringatan saat gagal
  assert.equal((modal.match(/if \(synced === "synced"\) toast\.success/g) ?? []).length, 2); // dan toast sukses saat berhasil
});

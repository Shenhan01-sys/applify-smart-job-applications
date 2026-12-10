/*
 * =====================================================================================================
 * agentScreenshotService.ts : membuat tautan bertanda tangan untuk tangkapan layar agen
 * =====================================================================================================
 *
 * PERAN FILE
 * Worker/ekstensi menyimpan tangkapan layar pengisian formulir di bucket Supabase Storage `agent-screenshots` yang PRIVAT. Agar
 * pengguna bisa melihatnya, frontend meminta "signed URL" (tautan sementara bertanda tangan) dengan sesi pengguna sendiri.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh komponen bukti di kartu persetujuan (src/components/AgentEvidence.tsx).
 *   - Memanggil: supabase.storage (src/lib/supabase.ts) dan helper di src/lib/agentEvidence.ts (nama bucket, masa berlaku tautan,
 *     signedUrlOutcome yang menyusun hasil).
 *   - Tes: tests/agentEvidence.test.ts.
 *
 * ANALOGI LARAVEL
 * Seperti `Storage::disk('s3')->temporaryUrl($path, now()->addHour())`: tautan sementara untuk berkas privat.
 *
 * DAFTAR ISI
 *   - signAgentScreenshot : fungsi satu-satunya.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak membuat bucket publik saja?
 *   J: Tangkapan layar formulir lamaran memuat data pribadi. Bucket privat dan tautan bertanda tangan (satu jam) membatasi akses,
 *      dan kebijakan RLS storage hanya mengizinkan pengguna membaca folder `<user_id>/` miliknya.
 *   T: Apa yang terjadi bila pembuatan tautan gagal?
 *   J: Fungsi tidak melempar galat. Ia mengembalikan hasil dari signedUrlOutcome: tautan cadangan yang ditulis worker (`ref.url`, berlaku 7 hari)
 *      bila ada, atau objek { error } berisi pesan singkat.
 */

// Klien Supabase untuk browser; `supabase.storage` = modul penyimpanan berkas.
import { supabase } from "@/lib/supabase";
// AGENT_SCREENSHOT_BUCKET = nama bucket; SIGNED_URL_TTL_SECONDS = masa berlaku tautan; signedUrlOutcome = merangkai hasil (tautan, cadangan, atau galat);
// `type AgentScreenshotRef` = tipe rujukan tangkapan layar ({ path, url, ... }).
import {
  AGENT_SCREENSHOT_BUCKET, // nama bucket penyimpanan tangkapan layar agen
  SIGNED_URL_TTL_SECONDS, // masa berlaku URL bertanda tangan (detik)
  signedUrlOutcome, // menilai hasil permintaan URL: pakai URL bertanda tangan, cadangan, atau galat
  type AgentScreenshotRef, // tipe rujukan tangkapan layar
} from "@/lib/agentEvidence";

// Langkah: (1) createSignedUrl(path, TTL) meminta tautan; (2) signedUrlOutcome(res, ref.url) menyusun hasil dari jawaban Supabase dan tautan cadangan;
// (3) bila createSignedUrl sendiri melempar galat (misal jaringan), console.warn lalu signedUrlOutcome dipanggil dengan data null dan pesan galat.
// Tanda `async` membuat fungsi mengembalikan Promise; tipe kembalian `{ url; fallback } | { error }` adalah union: salah satu dari dua bentuk.
// Kalau diubah: menghapus try/catch membuat galat jaringan melempar ke pemanggil dan merusak tampilan bukti.
/**
 * Tautan bertanda tangan untuk satu tangkapan layar agen. Bucket `agent-screenshots` privat; kebijakan RLS
 * storage mengizinkan pengguna yang masuk membaca objek di folder `<user_id>/` miliknya sendiri, jadi tautan
 * dibuat di sini dengan sesi pengguna dan berlaku satu jam. Tautan yang ditulis worker di log kedaluwarsa
 * setelah 7 hari dan hanya dipakai sebagai cadangan. Hanya membaca: tidak menulis ke Storage maupun tabel.
 * Tidak melempar galat; hasilnya tautan atau pesan galat singkat.
 */
export async function signAgentScreenshot(ref: AgentScreenshotRef): Promise<{ url: string; fallback: boolean } | { error: string }> {
  try { // permintaan URL bisa gagal
    const res = await supabase.storage.from(AGENT_SCREENSHOT_BUCKET).createSignedUrl(ref.path, SIGNED_URL_TTL_SECONDS); // minta URL bertanda tangan sementara untuk berkas privat di bucket
    return signedUrlOutcome(res, ref.url); // nilai hasilnya; ref.url dipakai sebagai cadangan
  } catch (err) { // galat tak terduga
    console.warn("[agentEvidence] signed URL failed:", err); // catat peringatan di konsol
    return signedUrlOutcome({ data: null, error: { message: err instanceof Error ? err.message : "" } }, ref.url); // perlakukan sebagai hasil galat, dengan URL cadangan
  }
}

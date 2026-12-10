/**
 * =====================================================================================================
 * claimResolution.ts : memilah galat "pulihkan klaim terkunci" dan memutuskan kapan banner pemulihan tampil
 * =====================================================================================================
 *
 * PERAN FILE
 * Lamaran yang disetujui pengguna "diklaim" lebih dulu (tabel `approval_submit_claims`) oleh worker atau
 * ekstensi supaya tidak terkirim dua kali. Kalau pengirim berhenti di tengah jalan, klaim itu bisa macet
 * ("locked_stuck"). Banner `LockedClaimBanner` menawarkan pemulihan aman lewat persetujuan baru. File ini
 * punya dua fungsi murni untuk banner itu:
 *   1. shouldShowLockedClaimBanner : kapan banner boleh tampil.
 *   2. classifyClaimResolveError   : mengelompokkan galat saat tombol pemulihan ditekan menjadi tiga jenis.
 *
 * POSISI DI ALUR APPLIFY
 *   src/components/LockedClaimBanner.tsx -> memanggil kedua fungsi ini
 *     -> automationApi.resolveLockedClaim -> POST /api/approvals/:id/resolve-claim (backend,
 *        approval-claim-recovery.ts) -> menjawab 409 pada tiga keadaan yang bukan galat biasa.
 *   File ini memanggil src/lib/apiErrors.ts (membaca status/kode galat dan menyusun pesan).
 *   Tes: tests/notificationHardening.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip `Handler::render()` / blok `catch` di Laravel yang membedakan `ConflictHttpException` (409) menjadi
 * beberapa perlakuan, dan accessor kecil yang menjawab "perlu menampilkan alert atau tidak".
 *
 * DAFTAR ISI
 *   ClaimResolveFailureKind, ClaimResolveFailure : tipe hasil pemilahan
 *   ALREADY_DONE_CODES                           : kode galat 409 yang berarti "sudah selesai"
 *   classifyClaimResolveError()                  : pemilah galat
 *   shouldShowLockedClaimBanner()                : aturan tampil banner
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tiga jenis galat dibedakan, tidak cukup satu pesan galat?"
 *    Jawab: "claim_in_progress" artinya pengiriman masih berjalan (tidak boleh dipulihkan agar tidak ada lamaran
 *    ganda), "already_*" artinya sudah beres (tidak perlu pesan menakutkan), sisanya baru galat sungguhan.
 * 2. "Kapan banner pemulihan tampil?"
 *    Jawab: hanya bila `claim_state` = "locked_stuck" DAN log kirim belum "success" atau "submit_unverified".
 *    Bila lamaran sudah terkirim (atau terkirim tapi belum terverifikasi), banner disembunyikan supaya tidak
 *    mendorong pengguna membuat persetujuan baru yang berisiko mengirim dua kali.
 */
// Import dengan akhiran `.ts` eksplisit: dibutuhkan agar file ini bisa dijalankan langsung oleh `node --test`
// (Node tidak menebak ekstensi seperti bundler Vite). parseApiError membaca status HTTP dan kode galat dari
// objek galat, describeApiError menyusun pesan Indonesia untuk pengguna dari galat yang sama.
import { describeApiError, parseApiError } from "./apiErrors.ts";

/**
 * Jawaban gagal dari `POST /api/approvals/:id/resolve-claim`, dipilah untuk `LockedClaimBanner`.
 *
 * Backend (approval-claim-recovery.ts) menjawab 409 untuk tiga keadaan yang bukan galat biasa:
 *   - `claim_in_progress`: worker atau ekstensi masih mengirim (atau statusnya belum bisa dipastikan). Pemulihan
 *     ditolak supaya tidak ada lamaran ganda. Banner cukup memuat ulang status.
 *   - `already_resolved` / `already_logged` / `claim_not_found`: klaim sudah selesai (klik ganda, tab lain, atau
 *     status sudah berubah). Banner disembunyikan dan status dimuat ulang, tanpa pesan galat yang menakutkan.
 *
 * Plain TypeScript tanpa impor selain apiErrors, supaya jalan di `node --test`.
 */
export type ClaimResolveFailureKind = "in_progress" | "already_done" | "other";

/**
 * ClaimResolveFailure: hasil pemilahan galat. `kind` menentukan perilaku banner (lihat LockedClaimBanner.tsx):
 *  - "in_progress"  : tampil peringatan dan muat ulang status; jangan tawarkan pemulihan.
 *  - "already_done" : banner disembunyikan, status dimuat ulang, pesan ramah.
 *  - "other"        : tampil galat di dalam banner agar pengguna bisa mencoba lagi.
 * `message` sudah berbahasa Indonesia dan siap tampil.
 */
export interface ClaimResolveFailure {
  kind: ClaimResolveFailureKind; // jenis kegagalan
  message: string; // pesan untuk pengguna
}

/**
 * Kode galat 409 yang berarti klaim sudah selesai (klik ganda, tab lain, atau status berubah). `Set` dipakai
 * agar pengecekan `.has()` ringkas. Kalau diubah: menambah kode di sini membuat kode itu diperlakukan sebagai
 * "sudah selesai" (banner hilang), jadi pastikan benar-benar bukan galat sungguhan.
 */
const ALREADY_DONE_CODES = new Set(["already_resolved", "already_logged", "claim_not_found"]);

/**
 * Mengelompokkan galat dari panggilan pemulihan klaim.
 *
 * Parameter:
 *  - err: galat apa pun yang ditangkap `catch` (tipe `unknown`).
 *  - fallback: pesan cadangan bila galat tidak dikenali, ditulis pemanggil agar sesuai layar.
 * Nilai kembali: ClaimResolveFailure.
 *
 * Langkah:
 *  1. parseApiError(err) membaca `status` dan `code` dari galat (aman terhadap bentuk aneh).
 *  2. Bila status 409 DAN kode "claim_in_progress": jenis "in_progress".
 *  3. Bila status 409 DAN kode termasuk ALREADY_DONE_CODES: jenis "already_done".
 *  4. Selain itu: jenis "other". Pesan selalu disusun describeApiError(err, fallback).
 * Efek samping: tidak ada. Kalau diubah: tanpa pemeriksaan `status === 409`, kode yang sama dari status lain
 * ikut terpilah salah; bila "claim_in_progress" dipindah ke "already_done", banner akan disembunyikan padahal
 * pengiriman masih berjalan sehingga pengguna bisa membuat lamaran ganda.
 */
export function classifyClaimResolveError(err: unknown, fallback: string): ClaimResolveFailure {
  // Bongkar galat menjadi status, code, dan lainnya.
  const parsed = parseApiError(err);
  // 409 Conflict: server menolak karena keadaan klaim, bukan karena galat teknis.
  if (parsed.status === 409) {
    // Kode claim_in_progress: pengiriman masih berjalan.
    if (parsed.code === "claim_in_progress") return { kind: "in_progress", message: describeApiError(err, fallback) };
    // `parsed.code &&` memastikan code bukan undefined sebelum dipakai di `.has()` (kebutuhan tipe TypeScript).
    if (parsed.code && ALREADY_DONE_CODES.has(parsed.code)) {
      return { kind: "already_done", message: describeApiError(err, fallback) }; // kode yang berarti klaim sudah selesai sebelumnya
    }
  }
  // Selain itu: galat umum.
  return { kind: "other", message: describeApiError(err, fallback) };
}

/**
 * Aturan tampil banner pemulihan.
 *
 * Parameter: claimState (status klaim dari baris agen), logStatus (status log kirim terakhir). Keduanya
 * boleh null atau undefined (`string | null | undefined`).
 * Nilai kembali: true bila banner harus tampil.
 * Langkah: (1) bila claimState bukan "locked_stuck", false; (2) selain itu true hanya bila logStatus BUKAN
 * "success" dan BUKAN "submit_unverified".
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus pengecualian log "success" membuat banner pemulihan muncul pada lamaran yang sudah
 * terkirim, dan klik tombolnya bisa memicu kiriman ganda.
 */
/** Keadaan banner sesudah dua status klaim: hanya `locked_stuck` tanpa log kirim yang menampilkan tombol pemulihan. */
export function shouldShowLockedClaimBanner(
  claimState: string | null | undefined, // status klaim
  logStatus: string | null | undefined, // status log agen terbaru
): boolean { // hasil true bila banner tampil
  // Hanya klaim terkunci macet (locked_stuck) yang memunculkan banner.
  if (claimState !== "locked_stuck") return false;
  // Tidak tampil bila log sudah sukses atau kirim belum terkonfirmasi (keduanya punya tampilan sendiri).
  return logStatus !== "success" && logStatus !== "submit_unverified";
}

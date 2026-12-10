/*
 * ===========================================================================
 * staleAttempt.ts : menandai catatan percobaan agen yang sudah "basi"
 * ===========================================================================
 *
 * PERAN FILE
 * Agen Applify (worker dengan Playwright) mencatat tiap percobaan mengisi formulir lamaran di tabel application_logs.
 * Kadang percobaan lama berhenti di tengah jalan, lalu lamaran akhirnya terkirim lewat jalur lain (email, atau pengguna
 * sendiri) atau persetujuannya kedaluwarsa. Bila jendela detail tetap menampilkan "Bukti dari agen" berisi isian lama,
 * pengguna bisa mengira agen yang mengirim. File ini memutuskan kapan catatan percobaan harus diberi label "percobaan
 * lama (tidak dikirim)" beserta penjelasannya.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil src/routes/applications.tsx (halaman Lamaran Saya, jendela detail): staleAttemptNote({ applicationSent,
 *     approvalLive, facts }). Hasilnya mengganti judul blok "Bukti dari agen", menampilkan penjelasan, dan tombol
 *     "Lihat catatan percobaan lama" (STALE_ATTEMPT_TOGGLE_LABEL).
 *   - `facts` berasal dari src/lib/agentEvidence.ts (tipe AgentLogFacts, diturunkan dari baris application_logs).
 *   - Kalimat penjelasan untuk lamaran terkirim dipakai bersama dengan halaman Persetujuan lewat
 *     SENT_STALE_ATTEMPT_HINT di src/lib/agentApplyStatus.ts, agar dua halaman bicara sama.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti accessor/scope di model yang memutuskan apakah sebuah baris log masih "aktif" atau sudah "arsip" berdasar
 * dua kolom lain; di sini hasilnya berupa label dan teks untuk tampilan, bukan query.
 *
 * DAFTAR ISI
 *   STALE_ATTEMPT_LABEL, STALE_ATTEMPT_EXPIRED_HINT, STALE_ATTEMPT_TOGGLE_LABEL : teks tetap
 *   StaleAttemptNote : bentuk hasil { label, hint }
 *   staleAttemptNote : fungsi penentu
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kapan percobaan agen dianggap basi?
 * J: Dua kasus. (1) Lamaran sudah tercatat terkirim tetapi log terbaru bukan "success" (yang mengirim jalur lain).
 *    (2) Persetujuan untuk percobaan itu sudah kedaluwarsa atau ditutup (approvalLive === false).
 * T: Kenapa log "success" dan "submit_unverified" tidak pernah diberi label basi?
 * J: "success" adalah bukti kirim yang sah. "submit_unverified" berarti agen sempat menekan kirim dan hasilnya belum pasti,
 *    jadi menyebutnya "tidak dikirim" bisa salah; itu urusan teks "kirim belum terkonfirmasi" di tempat lain.
 * T: Kalau approvalLive belum diketahui (null), apa yang terjadi?
 * J: Hanya `false` yang memicu label. null atau undefined dianggap berlaku/belum diketahui, jadi tidak diberi label.
 */

// Import bertipe saja (`import type`): hanya dipakai untuk pengecekan tipe dan dihapus saat dikompilasi, tidak ikut ke
// hasil JavaScript. AgentLogFacts = ringkasan fakta dari satu log percobaan agen (di antaranya `log_status`).
import type { AgentLogFacts } from "./agentEvidence.ts";
// Teks penjelasan bersama untuk lamaran terkirim yang masih punya percobaan agen lama; dipakai juga halaman Persetujuan.
// Ekstensi ".ts" ditulis eksplisit agar file bisa dijalankan langsung oleh `node --test`.
import { SENT_STALE_ATTEMPT_HINT } from "./agentApplyStatus.ts";

/**
 * Percobaan agen yang bukan sumber lamaran terkirim, di jendela detail Lamaran Saya.
 *
 * Kasus GoToGroup (Data Scientist Intern, 26 November 2026): lamaran terkirim lewat email, tetapi jendela detail masih
 * menampilkan blok "Bukti dari agen" berisi 10 isian dari percobaan agen yang berhenti sebelum kirim, sehingga pengguna
 * bisa mengira agen yang mengirim. Halaman Persetujuan sudah memakai aturan yang sama untuk kartu Terkirim
 * (describeSentApproval, SENT_STALE_ATTEMPT_HINT): percobaan lama yang berhenti sebelum kirim tidak berlaku lagi.
 *
 * Percobaan dianggap tidak berlaku (bukan bukti kirim) bila:
 *   1. lamaran tercatat terkirim, tetapi percobaan terbaru bukan log success (jalur lain yang mengirim: email, atau
 *      pengguna sendiri), atau
 *   2. persetujuan percobaan itu sudah kedaluwarsa atau ditutup, jadi tidak bisa dilanjutkan lagi.
 * Log success tetap bukti pengiriman. Log submit_unverified tidak diberi label "tidak dikirim": agen sempat menekan
 * kirim dan hasilnya belum pasti, itu urusan teks "kirim belum terkonfirmasi".
 */

// STALE_ATTEMPT_LABEL: judul pengganti blok "Bukti dari agen" untuk percobaan basi.
// STALE_ATTEMPT_EXPIRED_HINT: penjelasan khusus bila penyebabnya persetujuan sudah kedaluwarsa atau ditutup
//   (kasus lain memakai SENT_STALE_ATTEMPT_HINT dari agentApplyStatus.ts).
// STALE_ATTEMPT_TOGGLE_LABEL: teks tombol yang membuka isian lama (isinya ditutup secara bawaan).
// Kalau diubah: hanya teks tampilan; tests/staleAttempt.test.ts memeriksa label dan hint, jadi tes ikut disesuaikan.
export const STALE_ATTEMPT_LABEL = "Percobaan agen sebelumnya (tidak dikirim)";
// Kalimat bila persetujuan kedaluwarsa atau ditutup tetapi catatan percobaan lama masih ada.
export const STALE_ATTEMPT_EXPIRED_HINT =
  "Persetujuan untuk percobaan ini sudah kedaluwarsa atau ditutup. Isian di bawah hanya catatan percobaan lama yang berhenti sebelum kirim, dan tidak dikirim."; // isi kalimat
export const STALE_ATTEMPT_TOGGLE_LABEL = "Lihat catatan percobaan lama"; // label tombol buka catatan percobaan lama

/** Hasil penilaian: judul blok (`label`) dan kalimat penjelasan di bawahnya (`hint`). */
export interface StaleAttemptNote {
  label: string; // judul catatan
  hint: string; // kalimat penjelasan
}

/*
 * staleAttemptNote
 * Tujuan: memutuskan apakah catatan percobaan agen harus diberi label "percobaan lama".
 * Parameter (satu objek `input`):
 *   applicationSent : true bila status lamaran menyatakan terkirim (pemanggil memakai isApplicationSent).
 *   approvalLive    : false = persetujuan percobaan itu sudah tidak berlaku; true/null/undefined = berlaku atau belum tahu.
 *   facts           : fakta log percobaan terbaru. `Pick<AgentLogFacts, "log_status">` = hanya butuh field log_status
 *                     (Pick = ambil sebagian field dari sebuah tipe); boleh null/undefined bila tidak ada log.
 * Nilai kembali: { label, hint } bila basi, atau null (tampilkan "Bukti dari agen" seperti biasa).
 * Langkah (urutan menentukan hasil):
 *   1. Tanpa facts, atau log_status "success" atau "submit_unverified" -> null.
 *   2. applicationSent true -> label basi + SENT_STALE_ATTEMPT_HINT.
 *   3. approvalLive === false -> label basi + STALE_ATTEMPT_EXPIRED_HINT.
 *   4. Selain itu null.
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: menghapus pengecualian "success" di langkah 1 membuat bukti kirim yang sah ikut diberi label "tidak
 *   dikirim" (salah). Mengubah `=== false` menjadi `!approvalLive` membuat nilai null (belum diketahui) ikut dianggap basi.
 */
export function staleAttemptNote(input: {
  /** isApplicationSent(lamaran): status lamaran menyatakan terkirim. */
  applicationSent: boolean;
  /** false = persetujuan percobaan itu sudah tidak berlaku. null atau true = berlaku atau belum diketahui. */
  approvalLive?: boolean | null;
  facts: Pick<AgentLogFacts, "log_status"> | null | undefined; // fakta log percobaan terakhir
}): StaleAttemptNote | null { // hasil: catatan, atau null bila tidak perlu
  // `input.facts?.log_status`: tanda tanya titik = bila facts null/undefined hasilnya undefined (tanpa galat).
  const status = input.facts?.log_status;
  // Tidak ada log, atau log yang MEMANG bukti kirim / hasil belum pasti: bukan percobaan basi.
  if (!input.facts || status === "success" || status === "submit_unverified") return null;
  // Lamaran tercatat terkirim sementara log terbaru bukan success: yang mengirim jalur lain (email atau pengguna).
  if (input.applicationSent) return { label: STALE_ATTEMPT_LABEL, hint: SENT_STALE_ATTEMPT_HINT };
  // `=== false` (bukan `!approvalLive`): hanya false eksplisit yang berarti "sudah tidak berlaku"; null = belum diketahui.
  if (input.approvalLive === false) return { label: STALE_ATTEMPT_LABEL, hint: STALE_ATTEMPT_EXPIRED_HINT };
  return null; // tidak perlu catatan
}

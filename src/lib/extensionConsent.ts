/*
 * =====================================================================================================
 * extensionConsent.ts : alur "Lanjutkan di ekstensi": mengenali pengalihan ke ekstensi dan menerjemahkan galatnya
 * =====================================================================================================
 *
 * PERAN FILE
 * Sebagian lowongan tidak bisa diisi worker di server (butuh login, CAPTCHA, unggah berkas, atau Google Form dengan
 * pertanyaan wajib). Untuk itu ada jalur lain: Ekstensi Browser di laptop pengguna mengisi formulir di tab lowongan.
 * File ini berisi tiga hal kecil yang menopang jalur itu di layar: (1) menentukan apakah percobaan terakhir agen berhenti
 * karena perlu dialihkan ke ekstensi (isExtensionHandoffRow), (2) mengubah galat dari endpoint
 * POST /api/approvals/:id/extension-consent menjadi pesan untuk pengguna (describeConsentError), dan (3) membaca jawaban
 * POST /approve untuk tahu apakah izin ekstensi masih diperlukan (consentRequiredFrom). Fungsi murni tanpa React/Supabase.
 * Penjelasan alurnya (kapan tugas masuk antrean, kapan ekstensi berhenti) ada di komentar lama di bawah.
 * Lamaran tidak terkirim tanpa persetujuan pengguna di /approvals; tombol "Lanjutkan di ekstensi" hanya jalan sesudah itu.
 *
 * POSISI DI ALUR APPLIFY
 *   - src/components/OutcomeActions.tsx     : tombol "Lanjutkan di ekstensi" memanggil grantExtensionConsent (src/services/automationApi.ts);
 *                                             bila gagal, describeConsentError menyusun pesannya.
 *   - src/components/ApprovalReviewModal.tsx : sesudah Setujui, memanggil consentRequiredFrom(jawabanApprove).
 *   - src/lib/approveOutcome.ts              : memakai EXTENSION_CONSENT_REQUIRED_TOAST untuk teks toast.
 *   - src/lib/outcomeActions.ts              : memakai isExtensionHandoffRow untuk menentukan tombol di kartu.
 *   - Sisi server: backend/api/routes/approval.ts (POST /:id/extension-consent) dan backend/services/extension-consent.ts.
 *   Tes: tests/extensionConsent.test.ts, tests/approveOutcome.test.ts, tests/handoffCard.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * describeConsentError mirip handler pengecualian (app/Exceptions/Handler.php) yang mengubah kode status HTTP
 * (404, 409, 410) menjadi pesan ramah pengguna. consentRequiredFrom mirip membaca satu flag boolean dari JSON response API.
 *
 * DAFTAR ISI
 *   - EXTENSION_CONSENT_ALREADY_RUNNING_TEXT, EXTENSION_CONSENT_REQUIRED_TOAST, EXTENSION_CONSENT_EXPIRED_TEXT : teks tetap.
 *   - isExtensionHandoffRow : percobaan terakhir butuh dialihkan ke ekstensi?
 *   - ConsentFailure        : tipe hasil describeConsentError.
 *   - describeConsentError  : galat HTTP -> pesan pengguna.
 *   - consentRequiredFrom   : membaca flag extension_consent_required dari jawaban approve.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa galat 409 tidak ditampilkan sebagai galat?
 *   J: 409 berarti tugas ekstensi untuk lamaran itu SUDAH aktif (mis. pengguna menekan dua kali). Itu bukan kegagalan,
 *      jadi alreadyActive bernilai true dan layar cukup dimuat ulang (OutcomeActions menampilkan toast info).
 *   T: Kenapa pesan server tidak ditampilkan langsung ke pengguna?
 *   J: Pesan server bisa teknis atau bocor detail. Tes memastikan teks seperti "boom SECRET" tidak muncul; yang tampil
 *      pesan buatan frontend (lewat describeApiError dengan teks cadangan).
 *   T: Apa maksud 410 dan "approval_expired"?
 *   J: Persetujuan punya masa berlaku; bila lewat, server membalas 410 (Gone) atau kode approval_expired dan pengguna
 *      diminta mengajukan ulang dari halaman Lowongan.
 */

/**
 * Pengalihan ke Ekstensi Browser untuk mengisi formulir lowongan yang perlu login.
 *
 * Sesudah pengguna menekan Setujui, backend langsung mengantre tugas ekstensi (tidak ada lagi kartu "Izinkan" atau saklar
 * "Pakai ekstensi otomatis"; `extension_auto_use` tidak dibaca lagi). Ekstensi mengisi formulir lalu menekan tombol kirim situs
 * sendiri dan memeriksa hasilnya. Ekstensi hanya berhenti bila ada CAPTCHA, kolom wajib belum terjawab, perlu login, atau
 * cek kirim gagal; pengguna lalu menekan Kirim Sekarang di panel ekstensi. "Lanjutkan di ekstensi" di kartu persetujuan memakai
 * POST /api/approvals/:id/extension-consent (tugas extension_apply masuk antrean; 409 bila sudah aktif).
 *
 * Fungsi murni tanpa React atau Supabase, supaya bisa dites dengan `node --test`.
 */

// parseApiError(err)         : membongkar galat dari panggilan API menjadi { status, code, serverMessage, ... }
//                              (status = kode HTTP seperti 409, code = kode galat dari backend).
// describeApiError(err, teks) : membuat kalimat untuk pengguna dari galat; `teks` dipakai bila galat tidak dikenali.
// Akhiran ".ts" ditulis lengkap karena file ini dijalankan juga oleh `node --test` tanpa alias "@/".
import { describeApiError, parseApiError } from "./apiErrors.ts";
// describeApiError dan parseApiError dari apiErrors.ts.
// Impor khusus tipe (modifier `type` di dalam kurung): AgentApplyRow = bentuk satu baris hasil percobaan agen
// (status, extension_handoff, reason, dst.). Hanya dipakai untuk anotasi tipe parameter isExtensionHandoffRow.
import { type AgentApplyRow } from "./agentApplyStatus.ts";
// AgentApplyRow: tipe baris agen (agentApplyStatus.ts).

// Tiga pesan tetap. Dipisah jadi konstanta supaya layar dan tes memakai teks yang persis sama. Tes tests/extensionConsent.test.ts
// juga memindai teks semua konstanta berawalan EXTENSION_CONSENT_ di file ini dan menolak kata teknis di dalamnya,
// jadi teks untuk pengguna tidak boleh memuat istilah pengembang.
// Dipakai saat galat 409 (tugas ekstensi untuk lamaran ini sudah aktif).
export const EXTENSION_CONSENT_ALREADY_RUNNING_TEXT = "Ekstensi sudah berjalan untuk lamaran ini.";
// Toast sesudah Setujui bila jawaban approve meminta izin ekstensi (lihat consentRequiredFrom); dibaca src/lib/approveOutcome.ts.
export const EXTENSION_CONSENT_REQUIRED_TOAST = "Disetujui. Izinkan ekstensi browser untuk mengisi formulirnya di tab Menunggu.";
// Dipakai saat galat 410 atau kode approval_expired.
export const EXTENSION_CONSENT_EXPIRED_TEXT = "Persetujuan ini sudah kedaluwarsa. Ajukan lagi dari halaman Lowongan.";

/**
 * Percobaan agen terbaru berhenti karena pengisian harus dialihkan ke Ekstensi Browser (Google Form dengan pertanyaan
 * wajib atau unggah berkas, login, CAPTCHA). Dipakai tindakan di kartu Persetujuan.
 */
/*
 * isExtensionHandoffRow (komentar lama di atasnya menjelaskan tujuannya).
 * Parameter: row = baris percobaan agen; tipenya `Pick<AgentApplyRow, "extension_handoff" | "reason">` = hanya dua
 *   field itu dari AgentApplyRow (Pick = ambil sebagian properti dari sebuah tipe). Boleh null/undefined.
 * Nilai kembali: true bila salah satu terpenuhi: (a) extension_handoff persis true, (b) reason = "file_upload_required"
 *   (formulir butuh unggah berkas), (c) reason = "google_forms_missing_required" (Google Form punya pertanyaan wajib
 *   yang belum terjawab). Selain itu false.
 * `row?.x`: bila row null/undefined hasilnya undefined sehingga semua perbandingan salah dan fungsi mengembalikan false.
 * Efek samping: tidak ada. Kalau diubah: menambah alasan baru di sini membuat kartu menampilkan jalur ekstensi untuk alasan itu.
 */
export function isExtensionHandoffRow(row: Pick<AgentApplyRow, "extension_handoff" | "reason"> | null | undefined): boolean {
  // Pengalihan ke ekstensi bila extension_handoff true.
  return (
    // Atau alasan file_upload_required.
    row?.extension_handoff === true || row?.reason === "file_upload_required" || row?.reason === "google_forms_missing_required"
  // Atau alasan google_forms_missing_required.
  );
}

/**
 * Hasil penerjemahan galat izin ekstensi.
 * - alreadyActive : true bila galatnya 409 (tugas sudah aktif; bukan kegagalan, layar cukup dimuat ulang).
 * - message       : kalimat untuk pengguna (selalu terisi).
 */
export interface ConsentFailure {
  /** 409: tugas ekstensi sudah aktif. Bukan galat bagi pengguna, tampilan cukup dimuat ulang. */
  alreadyActive: boolean;
  message: string; // pesan untuk pengguna
}

/*
 * describeConsentError (komentar lama di bawahnya: galat POST /extension-consent menjadi pesan pengguna).
 * Parameter: err = galat apa pun yang dilempar saat memanggil endpoint (biasanya ApiError dengan status dan badan JSON).
 * Nilai kembali: ConsentFailure.
 * Urutan pemeriksaan (yang pertama cocok menang):
 *   1. code "not_extension_channel"   -> situs belum didukung ekstensi, saran melamar manual.
 *   2. status 409                     -> alreadyActive true, pesan "Ekstensi sudah berjalan...".
 *   3. status 410 atau code "approval_expired" -> persetujuan kedaluwarsa, ajukan lagi.
 *   4. status 404                     -> izin tidak bisa diberikan, muat ulang halaman.
 *   5. lainnya                        -> describeApiError(err, teks cadangan). Teks dari server TIDAK ditampilkan mentah.
 * Efek samping: tidak ada. Tidak pernah melempar (parseApiError aman untuk input apa pun).
 * Kalau diubah: mengubah alreadyActive menjadi true untuk kasus lain membuat galat sungguhan tersembunyi dari pengguna
 *   (OutcomeActions hanya menampilkan toast info dan memuat ulang, tanpa pesan galat merah).
 */
/** Galat POST /extension-consent -> pesan untuk pengguna (teks server tidak ditampilkan). */
export function describeConsentError(err: unknown): ConsentFailure {
  // Bongkar galat.
  const e = parseApiError(err);
  // Kode not_extension_channel: situs belum didukung ekstensi.
  if (e.code === "not_extension_channel") {
    return {
      alreadyActive: false, // bukan galat teknis
      message: "Situs lowongan ini belum didukung Ekstensi Browser. Buka situsnya dan lamar manual.", // pesan: lamar manual
    };
  }
  // Status 409: tugas ekstensi sudah aktif.
  if (e.status === 409) {
    return { alreadyActive: true, message: EXTENSION_CONSENT_ALREADY_RUNNING_TEXT }; // bukan galat bagi pengguna; tampilan cukup dimuat ulang
  }
  // Status 410 atau kode approval_expired: persetujuan kedaluwarsa.
  if (e.status === 410 || e.code === "approval_expired") {
    return { alreadyActive: false, message: EXTENSION_CONSENT_EXPIRED_TEXT }; // pesan kedaluwarsa
  }
  // Status 404: persetujuan tidak ditemukan.
  if (e.status === 404) {
    return { alreadyActive: false, message: "Izin belum bisa diberikan untuk persetujuan ini. Muat ulang halaman, lalu coba lagi." }; // pesan: muat ulang halaman
  }
  // Galat lain: pesan umum.
  return { alreadyActive: false, message: describeApiError(err, "Izin belum bisa diberikan. Coba lagi.") };
}

/*
 * consentRequiredFrom (komentar lama di bawah: jawaban POST /approve, lamaran belum diantre).
 * Parameter: approveResponse = badan JSON jawaban endpoint approve (tipe unknown karena datang dari jaringan).
 * Nilai kembali: true hanya bila jawabannya objek dan field extension_consent_required bernilai persis boolean true.
 *   Nilai teks "true", angka 1, null, undefined, atau objek tanpa field itu -> false (ada tesnya).
 * Langkah: (1) cek tipe objek dan bukan null; (2) cast ke `{ extension_consent_required?: unknown }` hanya untuk
 *   membaca satu kunci tanpa error tipe; (3) bandingkan ketat `=== true`.
 * Efek samping: tidak ada. Kalau diubah: memakai pemeriksaan longgar (truthy) membuat "false" sebagai teks dianggap true.
 */
/** Jawaban POST /approve: lamaran belum diantre, pengguna harus mengizinkan ekstensi lebih dulu. */
export function consentRequiredFrom(approveResponse: unknown): boolean {
  // Bentuk respons: objek tidak null.
  return (
    typeof approveResponse === "object" && // bentuk respons: objek
    approveResponse !== null && // bukan null
    (approveResponse as { extension_consent_required?: unknown }).extension_consent_required === true // dan extension_consent_required persis true
  );
}

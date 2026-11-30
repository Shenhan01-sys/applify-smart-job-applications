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

import { describeApiError, parseApiError } from "./apiErrors.ts";
import { type AgentApplyRow } from "./agentApplyStatus.ts";

export const EXTENSION_CONSENT_ALREADY_RUNNING_TEXT = "Ekstensi sudah berjalan untuk lamaran ini.";
export const EXTENSION_CONSENT_REQUIRED_TOAST = "Disetujui. Izinkan ekstensi browser untuk mengisi formulirnya di tab Menunggu.";
export const EXTENSION_CONSENT_EXPIRED_TEXT = "Persetujuan ini sudah kedaluwarsa. Ajukan lagi dari halaman Lowongan.";

/**
 * Percobaan agen terbaru berhenti karena pengisian harus dialihkan ke Ekstensi Browser (Google Form dengan pertanyaan
 * wajib atau unggah berkas, login, CAPTCHA). Dipakai tindakan di kartu Persetujuan.
 */
export function isExtensionHandoffRow(row: Pick<AgentApplyRow, "extension_handoff" | "reason"> | null | undefined): boolean {
  return (
    row?.extension_handoff === true || row?.reason === "file_upload_required" || row?.reason === "google_forms_missing_required"
  );
}

export interface ConsentFailure {
  /** 409: tugas ekstensi sudah aktif. Bukan galat bagi pengguna, tampilan cukup dimuat ulang. */
  alreadyActive: boolean;
  message: string;
}

/** Galat POST /extension-consent -> pesan untuk pengguna (teks server tidak ditampilkan). */
export function describeConsentError(err: unknown): ConsentFailure {
  const e = parseApiError(err);
  if (e.code === "not_extension_channel") {
    return {
      alreadyActive: false,
      message: "Situs lowongan ini belum didukung Ekstensi Browser. Buka situsnya dan lamar manual.",
    };
  }
  if (e.status === 409) {
    return { alreadyActive: true, message: EXTENSION_CONSENT_ALREADY_RUNNING_TEXT };
  }
  if (e.status === 410 || e.code === "approval_expired") {
    return { alreadyActive: false, message: EXTENSION_CONSENT_EXPIRED_TEXT };
  }
  if (e.status === 404) {
    return { alreadyActive: false, message: "Izin belum bisa diberikan untuk persetujuan ini. Muat ulang halaman, lalu coba lagi." };
  }
  return { alreadyActive: false, message: describeApiError(err, "Izin belum bisa diberikan. Coba lagi.") };
}

/** Jawaban POST /approve: lamaran belum diantre, pengguna harus mengizinkan ekstensi lebih dulu. */
export function consentRequiredFrom(approveResponse: unknown): boolean {
  return (
    typeof approveResponse === "object" &&
    approveResponse !== null &&
    (approveResponse as { extension_consent_required?: unknown }).extension_consent_required === true
  );
}

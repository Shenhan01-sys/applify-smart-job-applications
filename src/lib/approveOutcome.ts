/**
 * Apa yang terjadi sesudah pengguna menekan Setujui, menurut jalur kirim lowongan (ON-02, catatan 41).
 *
 * Audit onboarding menemukan teks yang tampak bertentangan: modal Persetujuan berkata lamaran "benar-benar dikirim",
 * sedangkan teks ekstensi saat itu berkata "berhenti sebelum kirim". Sejak keputusan produk 30 Nov 2026 kedua jalur sama-sama
 * mengirim sendiri, tetapi pengguna tetap tidak tahu jalur mana yang dipakai lowongannya. Fungsi ini memilih satu
 * penjelasan dari `platform` persetujuan, sama seperti pembagian di lib/applyChannel.ts:
 *   1. ATS publik (Greenhouse, Workable, Breezy, dan sejenisnya): agen server mengisi dan menekan kirim sendiri.
 *   1b. ATS rawan CAPTCHA (Ashby, Lever, SmartRecruiters; REQ-061, keputusan Hans 3 Des 2026): ekstensi langsung, tanpa
 *      percobaan agen server lebih dulu.
 *   2. Portal berakun yang didukung ekstensi (JobStreet, Glints, Kalibrr, Dealls): ekstensi di laptop mengisi lalu
 *      menekan kirim sendiri sesudah Setujui. Ekstensi baru berhenti bila situs menampilkan CAPTCHA, ada kolom wajib
 *      yang belum terjawab, perlu login, atau cek kirim gagal; pengguna lalu menekan Kirim Sekarang di panel ekstensi.
 *      Login hanya disebut bersyarat: Dealls dan sesi yang sudah masuk tidak perlu menunggu (OTO-11).
 *   3. Lainnya: penjelasan umum yang tetap benar (lamaran bisa terkirim sungguhan, tidak bisa ditarik).
 */

import { EXTENSION_FIRST_ATS, approvalDispatchTarget, classifyJobChannel, isExtensionFirstUrl, type JobChannelInput } from "./applyChannel.ts";
import { EXTENSION_CONSENT_REQUIRED_TOAST, consentRequiredFrom } from "./extensionConsent.ts";

export type ApproveRoute = "server_agent" | "extension" | "extension_first" | "other";

// STATUS REQ-059: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/req059PortalTerbuka.test.ts) | E2E BELUM
const SERVER_AGENT_PLATFORMS = new Set(["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "recruitee", "breezy", "teamtailor", "manatal", "applify-uji"]);
const EXTENSION_PLATFORMS = new Set(["jobstreet", "glints", "kalibrr", "dealls"]);
const EXTENSION_FIRST_PLATFORMS = new Set(EXTENSION_FIRST_ATS.map((ats) => ats.platform));

/** Petunjuk tambahan dari baris persetujuan: kanal yang sudah tercatat (apply_channel) dan tautan lowongannya. */
export interface ApproveRouteHints {
  applyChannel?: unknown;
  jobUrl?: unknown;
}

// STATUS REQ-061: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionFirstAts.test.ts) | E2E BELUM
/**
 * Jalur kirim untuk teks sesudah Setujui. Ashby, Lever, dan SmartRecruiters langsung ke ekstensi: dikenali dari host tautan
 * lowongan bila ada (label `platform` seperti `off_portal_caption` tidak memberi tahu hostnya), selain itu dari labelnya.
 * `apply_channel = "extension"` pada baris persetujuan juga berarti ekstensi (BL-018, REQ-061); nilai "worker" tidak dipercaya
 * karena itu nilai bawaan kolom untuk baris pending lama.
 */
export function approveRouteFor(platform: unknown, hints: ApproveRouteHints = {}): ApproveRoute {
  const p = typeof platform === "string" ? platform.trim().toLowerCase() : "";
  const url = typeof hints.jobUrl === "string" ? hints.jobUrl.trim() : "";
  if (url ? isExtensionFirstUrl(url) : EXTENSION_FIRST_PLATFORMS.has(p)) return "extension_first";
  if (hints.applyChannel === "extension") return "extension";
  if (SERVER_AGENT_PLATFORMS.has(p)) return "server_agent";
  if (EXTENSION_PLATFORMS.has(p)) return "extension";
  return "other";
}

export const AFTER_APPROVE_TEXT: Record<ApproveRoute, string> = {
  server_agent:
    "Setelah kamu setujui, agen Applify membuka formulir lowongan ini di server, mengisinya, lalu menekan kirim. Lamaran benar-benar terkirim ke perusahaan atas namamu dan tidak bisa ditarik. Bila agen butuh jawabanmu, kartunya muncul lagi di halaman ini. Bila situsnya pernah menahan agen dengan CAPTCHA, persetujuan berikutnya dikerjakan Ekstensi Browser Applify di laptopmu.",
  extension:
    "Setelah kamu setujui, Ekstensi Browser Applify di laptopmu (Chrome atau Edge) membuka situs ini lalu mengisi formulir dan mengirimnya. Bila situs meminta kamu masuk ke akun pelamar dan kamu belum masuk, ekstensi menunggu sampai kamu masuk. Bila situs menampilkan CAPTCHA atau ada kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi.",
  extension_first:
    "Setelah kamu setujui, Ekstensi Browser Applify di laptopmu (Chrome atau Edge) membuka situs lowongan ini, mengisi formulir, lalu mengirimnya. Situs seperti ini sering menampilkan CAPTCHA ke agen server, jadi lamaran ini tidak dicoba lewat server lebih dulu. Bila CAPTCHA atau kolom wajib yang belum terjawab muncul, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Ekstensi harus terpasang dan tersambung; bila belum, kartunya di halaman Persetujuan menunjukkan langkah berikutnya. Lamaran yang sudah terkirim tidak bisa ditarik.",
  other:
    "Setujui berarti lamaran ini boleh dikirim ke perusahaan atas namamu, dan lamaran yang sudah terkirim tidak bisa ditarik. Tekan Tolak bila kamu tidak ingin melamar.",
};

export function afterApproveText(platform: unknown, hints: ApproveRouteHints = {}): string {
  return AFTER_APPROVE_TEXT[approveRouteFor(platform, hints)];
}

/**
 * Persetujuan yang sengaja tidak diantre ke agen atau ekstensi (POST /approve menjawab queued false):
 *   - "manual": lowongan hanya bisa dilamar sendiri (LinkedIn), jawaban memuat manual_only true;
 *   - "email_direct": lamaran dikirim lewat panel Email di kartu persetujuan.
 */
export type NotQueuedRoute = "manual" | "email_direct";

export const QUEUED_APPROVED_TOAST = "Disetujui. Lamaran masuk antrean agen.";
export const MANUAL_APPROVED_TOAST = "Disetujui. Lamar sendiri di situs lowongan.";
export const EMAIL_APPROVED_TOAST = "Disetujui. Kirim lewat panel Email.";
export const UNQUEUED_APPROVED_TOAST = "Disetujui. Lamaran belum masuk antrean agen.";

export const NOT_QUEUED_HEADING: Record<NotQueuedRoute, string> = {
  manual: "Lamar sendiri di situs lowongan",
  email_direct: "Dilamar lewat email rekruter",
};
export const NOT_QUEUED_TEXT: Record<NotQueuedRoute, string> = {
  manual:
    "Lowongan ini hanya bisa dilamar sendiri di situsnya. Agen dan ekstensi tidak dipakai, jadi Applify tidak mengirim apa pun. Kartu ini pindah ke Riwayat saat masa berlaku persetujuan habis.",
  email_direct:
    "Lowongan ini meminta lamaran lewat email rekruter. Agen dan ekstensi tidak dipakai. Kirim lewat panel Email di bawah, lalu kartu ini pindah ke Riwayat setelah emailnya terkirim.",
};
export const NOT_QUEUED_OPEN_LABEL = "Buka lowongan";

/** Jalur tanpa antrean menurut jawaban POST /approve; null bila lamaran diantre atau jawabannya tidak dikenal. */
export function notQueuedRouteFrom(approveResponse: unknown): NotQueuedRoute | null {
  if (typeof approveResponse !== "object" || approveResponse === null) return null;
  const r = approveResponse as { apply_channel?: unknown; manual_only?: unknown };
  if (r.manual_only === true || r.apply_channel === "manual") return "manual";
  if (r.apply_channel === "email_direct") return "email_direct";
  return null;
}

/** Teks toast sesudah Setujui: hanya menyebut antrean agen bila lamaran memang masuk antrean. */
export function approvedToast(approveResponse: unknown): string {
  if (consentRequiredFrom(approveResponse)) return EXTENSION_CONSENT_REQUIRED_TOAST;
  const route = notQueuedRouteFrom(approveResponse);
  if (route === "manual") return MANUAL_APPROVED_TOAST;
  if (route === "email_direct") return EMAIL_APPROVED_TOAST;
  const queued = typeof approveResponse === "object" && approveResponse !== null ? (approveResponse as { queued?: unknown }).queued : undefined;
  return queued === false ? UNQUEUED_APPROVED_TOAST : QUEUED_APPROVED_TOAST;
}

/**
 * Jalur tanpa antrean untuk lowongan yang sudah disetujui, dibaca dari data lowongan (sama dengan pembagian
 * approvalDispatchTarget di backend/services/apply-channel.ts: manualOnly dulu, lalu email langsung). Dipakai saat halaman
 * dimuat ulang, ketika jawaban POST /approve sudah tidak ada.
 */
export function notQueuedRouteForJob(job: JobChannelInput): NotQueuedRoute | null {
  const target = approvalDispatchTarget(classifyJobChannel(job));
  return target === "manual" || target === "email_direct" ? target : null;
}

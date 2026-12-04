import {
  NO_FIELDS_FILLED_TEXT,
  QUEUE_NEEDS_MANUAL_LABEL,
  isQueueNeedsManual,
  isQueueSkipped,
  queueStatusHint,
} from "./statusLabels.ts";
import { AUTO_SUBMIT_STOPPED_REASON, type AgentLogFacts } from "./agentEvidence.ts";
import { describeExtensionWait, type ExtensionWaitReason } from "./extensionWaitReason.ts";
import { questionsToAnswer } from "./formQuestions.ts";
import { safeJobUrl } from "./manualSubmit.ts";
import { awaitingCodeState } from "./securityCode.ts";
import { STATUS_TERM } from "./statusVocabulary.ts";

/** Host penyedia auth/OAuth eksternal yang butuh parameter OAuth baru dari halaman lowongan agar berfungsi. */
const EXTERNAL_OAUTH_HOSTS = new Set(["login.seek.com", "auth.seek.com", "accounts.google.com", "login.microsoftonline.com"]);

function isExternalOauthUrl(raw: string | null | undefined): boolean {
  const safe = safeJobUrl(raw);
  if (!safe) return false;
  try {
    return EXTERNAL_OAUTH_HOSTS.has(new URL(safe).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Hasil tugas `apply` (agen pengisi formulir) untuk satu persetujuan, dibaca dari automation_queue
 * (payload.approval_request_id) dan log percobaannya (application_logs: status dan details).
 * Kartu persetujuan yang sudah disetujui memakainya agar pengguna melihat apa yang dikerjakan agen sesudah Setujui,
 * bukan hanya tombol email (temuan uji klik 23 November 2026). Status antrean hanya bilang tugasnya
 * selesai; apakah lamaran terkirim dibaca dari log (`log_status`, `submit_check_verdict`, dan seterusnya).
 */
export interface AgentApplyRow extends AgentLogFacts {
  status?: string | null;
  error_message?: string | null;
  /** automation_queue.job_type: apply (worker) atau extension_apply (Ekstensi Browser). */
  job_type?: string | null;
  /** automation_queue.id tugas apply ini; dikirim ke backend bersama kode keamanan. */
  queue_job_id?: string | null;
  /** automation_queue.scheduled_at: jatuh tempo yang terlewat jauh pada tugas ekstensi berarti tidak ada ekstensi aktif. */
  scheduled_at?: string | null;
  /** automation_queue.created_at: awal tugas ini. Log yang lebih baru daripada ini milik percobaan ini, bukan sisa percobaan lama. */
  queue_created_at?: string | null;
  /** automation_queue.heartbeat_at: denyut terakhir Ekstensi Browser pada tugas processing. Kolomnya baru ada setelah migrasi lease; sebelum itu null. */
  heartbeat_at?: string | null;
  /** automation_queue.updated_at: cadangan penanda aktivitas terakhir bila heartbeat_at kosong. */
  queue_updated_at?: string | null;
  /** Status penguncian atomik `approval_submit_claims` bila worker/ekstensi berhenti sesudah klaim. */
  claim_state?: "none" | "in_progress" | "submitted" | "abandoned" | "closed" | "locked_stuck";
  claim_channel?: "worker" | "extension" | null;
  /**
   * Alasan percobaan worker sebelumnya berhenti dan mengalihkan pengisian ke Ekstensi Browser. Hanya ada pada baris
   * yang tugas terbarunya `extension_apply` yang masih aktif: log percobaan worker itu tidak lagi menjadi baris
   * utama, tetapi kartu tetap harus menjelaskan pertanyaan mana yang belum terjawab (agentApplyRows.ts).
   */
  handoff_context?: AgentHandoffContext;
}

export interface AgentHandoffContext {
  /** details.reason percobaan worker, misalnya google_forms_missing_required. */
  reason: string | null;
  /** details.handoff_reason: google_login | file_upload | captcha | missing_required. */
  handoff_reason: string | null;
  /** Label pertanyaan atau isian wajib yang belum terjawab, apa adanya dari formulir. */
  labels: string[];
}

const MAX_HANDOFF_LABELS = 10;

/** Label isian wajib yang belum terjawab pada log: remaining_required dulu, lalu label pertanyaan. Tanpa duplikat. */
export function handoffLabels(facts: Pick<AgentLogFacts, "remaining_required" | "questions"> | null | undefined): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    const t = typeof v === "string" ? v.trim() : "";
    if (t && !out.includes(t) && out.length < MAX_HANDOFF_LABELS) out.push(t);
  };
  for (const l of facts?.remaining_required ?? []) add(l);
  if (Array.isArray(facts?.questions)) for (const q of facts.questions) add(q?.label);
  return out;
}

/** Kalimat alasan agen mengalihkan pengisian ke ekstensi, menurut details.handoff_reason. */
export function describeHandoffReason(reason: string | null | undefined): string {
  switch (reason) {
    case "missing_required":
      return "formulir punya pertanyaan wajib yang belum terjawab";
    case "file_upload":
      return "formulir meminta unggah berkas";
    case "google_login":
      return "formulir meminta masuk dengan akun Google";
    case "captcha":
      return "halaman menampilkan CAPTCHA";
    // STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
    case "worker_failed":
      return "agen server tidak berhasil menyelesaikan formulir";
    default:
      return "formulir perlu dilanjutkan di Ekstensi Browser";
  }
}

export type AgentApplyTone = "waiting" | "working" | "ready" | "sent" | "unverified" | "manual" | "failed" | "none";

export interface AgentApplyView {
  label: string;
  hint: string;
  tone: AgentApplyTone;
  /** Agen tidak berhasil (gagal, dilewati, atau tanpa isian): jalur email layak ditawarkan sebagai cadangan. */
  suggestEmail: boolean;
  /** Alasan tugas ekstensi tertahan (izin situs belum diberikan, atau tidak ada ekstensi aktif); kartu memberi hint-nya sorotan. */
  waitReason?: ExtensionWaitReason;
}

export const AGENT_NOT_STARTED_HINT =
  "Persetujuan ini belum punya tugas pengisian formulir oleh agen. Bila lowongan meminta lamaran lewat email, pakai opsi email di bawah.";

export const AGENT_SENT_LABEL = "Terkirim";
export const AGENT_SENT_HINT = "Agen menekan kirim dan halaman konfirmasi terdeteksi.";
export const AGENT_SENT_EMAIL_NOTE = "Cek juga kotak masuk emailmu: portal lowongan biasanya mengirim email konfirmasi.";

/**
 * Log success dengan details.manual: pengguna sendiri yang mengirim lamaran di situs lowongan, lalu menandainya di
 * Applify. Agen tidak menekan kirim, jadi tidak ada halaman konfirmasi atau tangkapan layar yang bisa dijadikan bukti.
 */
export const AGENT_MANUAL_SENT_LABEL = "Terkirim (dikirim sendiri)";
export const AGENT_MANUAL_SENT_HINT =
  "Kamu menandai lamaran ini sudah terkirim setelah mengirimnya sendiri di situs lowongan. Agen tidak menekan kirim dan tidak akan mengirimnya lagi. Applify tidak punya bukti dari situs lowongan untuk lamaran ini, jadi cek emailmu atau akunmu di situs itu bila perlu.";

/**
 * Log success yang ditulis backend atas pernyataan pengguna sesudah memeriksa email atau portal (details.manual dan
 * details.confirmed_by "user"). Bukan konfirmasi sistem: tidak ada halaman konfirmasi atau tangkapan layar.
 */
export const AGENT_USER_CONFIRMED_LABEL = "Terkirim (dikonfirmasi kamu)";
export const AGENT_USER_CONFIRMED_HINT =
  "Kamu mengonfirmasi lamaran ini sudah terkirim setelah memeriksa email atau portal lowongan. Ini pernyataanmu, bukan konfirmasi dari situs lowongan, jadi Applify tidak punya bukti pengiriman. Agen tidak akan mengirimnya lagi.";

export const AGENT_UNVERIFIED_LABEL = "Perlu dicek: kirim belum terkonfirmasi";
export const AGENT_UNVERIFIED_HINT =
  "Agen sudah menekan tombol kirim, tetapi halaman konfirmasi tidak terlihat. Lamaranmu mungkin sudah terkirim, mungkin juga belum. Cek kotak masuk emailmu atau akunmu di situs lowongan sebelum melamar lagi. Jangan ajukan ulang tanpa mengecek, supaya lamaran tidak terkirim dua kali.";

// STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
/**
 * Kirim belum terkonfirmasi karena portal menampilkan verifikasi keamanan (CAPTCHA) sesudah tombol kirim ditekan
 * (`submit_check.verdict` = captcha_blocked, kartu Ajaib Workable). Applify tidak bisa membuktikan lamarannya diterima atau
 * tertahan di verifikasi itu (catatan worker menulis "mungkin sudah terkirim"), jadi kalimatnya tidak menebak. Yang ditambahkan
 * hanya jalan keluarnya: pengguna yang menemukan lamarannya belum terkirim bisa menyelesaikan verifikasinya sendiri di situs.
 */
export const AGENT_UNVERIFIED_CAPTCHA_HINT =
  "Agen sudah menekan tombol kirim, lalu portal menampilkan verifikasi keamanan (CAPTCHA). Lamaranmu bisa saja sudah terkirim, bisa juga tertahan di verifikasi itu, dan Applify tidak bisa memastikannya. Cek kotak masuk emailmu atau akunmu di situs lowongan dulu. Bila belum terkirim, buka formulir lowongan dan kirim sendiri (verifikasinya kamu selesaikan sendiri), atau pilih Belum terkirim, ulangi.";

export const AGENT_PRIOR_UNVERIFIED_LABEL = "Perlu dicek: kirim sebelumnya belum terkonfirmasi";
export const AGENT_PRIOR_UNVERIFIED_HINT =
  "Percobaan kirim sebelumnya belum terkonfirmasi, jadi agen tidak menekan kirim lagi. Cek kotak masuk emailmu atau akunmu di situs lowongan. Bila lamaran belum terkirim, kirim sendiri di situs lowongan.";

export const AGENT_VALIDATION_LABEL = STATUS_TERM.rejectedByForm;
export const AGENT_VALIDATION_HINT =
  "Formulir menolak pengiriman dan menampilkan pesan validasi. Tidak ada lamaran yang terkirim. Lengkapi data profilmu, lalu ajukan lagi.";

export const AGENT_PARTIAL_LABEL = STATUS_TERM.partlyFilled;

/**
 * Persetujuan yang masa berlakunya habis: agen dan ekstensi tidak akan mengisi atau mengirimnya lagi, jadi pertanyaan,
 * unggahan, dan langkah lama di kartu tidak ada gunanya. Hanya ada satu jalan: ajukan lowongan itu lagi.
 */
export const AGENT_EXPIRED_LABEL = "Persetujuan kedaluwarsa";
export const AGENT_EXPIRED_HINT =
  "Masa berlaku persetujuan ini sudah habis, jadi agen dan ekstensi tidak lagi mengisi atau mengirimnya. Pertanyaan dan langkah lama tidak perlu dikerjakan. Bila lowongan ini masih kamu minati, ajukan lagi dari halaman Lowongan.";
export const AGENT_EXPIRED_ACTION_LABEL = "Ajukan lagi dari Lowongan";

export function describeExpiredApproval(): AgentApplyView {
  return { label: AGENT_EXPIRED_LABEL, hint: AGENT_EXPIRED_HINT, tone: "manual", suggestEmail: false };
}

export const AGENT_AWAITING_CODE_LABEL = "Menunggu kode keamanan";
export const AGENT_AWAITING_CODE_HINT =
  "Situs lowongan mengirim kode ke emailmu. Masukkan kodenya di bawah sebelum waktunya habis.";

export const AGENT_AWAITING_LOGIN_LABEL = "Menunggu login di tab browser";
export const AGENT_AWAITING_LOGIN_HINT =
  "Ekstensi Browser membuka situs lowongan dan menunggu kamu masuk ke akun pelamar (maks. 15 menit). Selesai login, ekstensi lanjut mengisi formulir lalu mengirimnya sesuai persetujuanmu.";

/** Petunjuk saat ekstensi menunggu login: tab-nya dibuka ekstensi di latar belakang, bukan tab baru dari Applify. */
export const LOGIN_TAB_INSTRUCTION =
  "Ekstensi sudah membuka situs lowongan di tab baru dalam grup tab Applify. Pindah ke tab itu, lalu masuk ke akunmu di sana.";

// STATUS UAT-045: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/accountHandoffUat045.test.ts) | E2E BELUM
// Tembok akun portal dibedakan per langkah (REQ-040 Fase 1). Responden tanpa akun Dealls dulu hanya disuruh "masuk ke
// akunmu", padahal portal meminta pembuatan akun baru, lalu meminta profil dilengkapi.
export const AGENT_AWAITING_SIGNUP_LABEL = "Menunggu kamu membuat akun di portal";
export const AGENT_AWAITING_SIGNUP_HINT =
  "Portal lowongan meminta akun baru sebelum lamaran lanjut. Ekstensi sudah menyorot kolom password di tab lowongan. Ketik password sendiri di sana (Applify tidak pernah mengetik atau menyimpan password), lalu tekan tombol daftar di halaman itu. Ekstensi melanjutkan isian di tab yang sama (maks. 15 menit).";
export const SIGNUP_TAB_INSTRUCTION =
  "Pindah ke tab lowongan dalam grup tab Applify. Ketik password sendiri di kolom yang disorot, lalu tekan tombol daftar di halaman itu.";
export const AGENT_AWAITING_PROFILE_LABEL = "Portal meminta profil dilengkapi";
export const AGENT_AWAITING_PROFILE_HINT =
  "Sesudah akun dibuat, portal meminta profilmu dilengkapi (misalnya nomor WhatsApp, pengalaman, pendidikan) sebelum lamaran lanjut. Lengkapi sendiri di tab lowongan lalu kembali ke halaman lowongan; ekstensi melanjutkan isian di tab yang sama (maks. 15 menit). Pengisian profil portal secara otomatis belum tersedia.";
export const PROFILE_TAB_INSTRUCTION =
  "Pindah ke tab lowongan dalam grup tab Applify, lengkapi profil yang diminta portal, lalu buka lagi halaman lowongannya.";
export const AGENT_OFF_JOB_PAGE_LABEL = "Tab berpindah dari halaman lowongan";
export const AGENT_OFF_JOB_PAGE_HINT =
  "Ekstensi menemukan tab berada di beranda portal, bukan di halaman lowongan, dan berhenti tanpa mengisi atau mengirim apa pun. Buka lagi halaman lowongannya, lalu jalankan ulang dari Applify.";

/** Petunjuk kotak kuning saat ekstensi menunggu pengguna di tab lowongan, sesuai langkah akun yang diminta portal. */
export function loginTabInstruction(kind: string | null | undefined): string {
  if (kind === "signup") return SIGNUP_TAB_INSTRUCTION;
  if (kind === "profile") return PROFILE_TAB_INSTRUCTION;
  return LOGIN_TAB_INSTRUCTION;
}
export const OPEN_JOB_PAGE_HINT = "Tab itu tidak ketemu? Buka halaman lowongannya sendiri:";
export const OPEN_JOB_PAGE_LABEL = "Buka halaman lowongan";

export const AGENT_LOGIN_TIMEOUT_LABEL = "Batas waktu login habis (belum terkirim)";
export const AGENT_LOGIN_TIMEOUT_HINT =
  "Ekstensi Browser menunggu selama 15 menit tanpa login selesai. Masuk ke akunmu di situs lowongan lalu jalankan ulang.";

export function awaitingLoginState(row: AgentApplyRow | null | undefined, now: number = Date.now()): { waiting: boolean; untilMs: number | null } {
  if (!row || row.log_status !== "awaiting_login") return { waiting: false, untilMs: null };
  if (row.status && row.status !== "pending" && row.status !== "processing") return { waiting: false, untilMs: null };
  if (!row.awaiting_until) return { waiting: true, untilMs: null };
  const ms = Date.parse(row.awaiting_until);
  if (Number.isNaN(ms)) return { waiting: true, untilMs: null };
  return { waiting: ms > now, untilMs: ms };
}

/**
 * Tautan aman untuk tombol cadangan "Buka halaman lowongan". Bila login_url berada di host OAuth eksternal (mis. login.seek.com),
 * utamakan halaman lowongan asal (`jobUrl`) karena membuka URL OAuth tanpa state/nonce baru akan gagal di provider.
 */
export function resolveLoginTabUrl(row: AgentApplyRow | null | undefined, jobUrl?: string | null): string | null {
  const safeLogin = safeJobUrl(row?.login_url);
  const safeFallback = safeJobUrl(jobUrl);
  if (safeLogin && isExternalOauthUrl(safeLogin)) {
    return safeFallback ?? safeLogin;
  }
  return safeLogin ?? safeFallback ?? null;
}

// Keputusan Hans 26 November 2026: situs yang meminta kode keamanan berarti "Perlu dicek", bukan sekadar "belum terkirim"
// (lib/needsCheck.ts). Pelamar bisa membuka email, memasukkan kode di halaman situs lowongan, lalu mengirim sendiri.
export const AGENT_CODE_TIMEOUT_LABEL = "Perlu dicek: kode tidak dimasukkan";
export const AGENT_CODE_TIMEOUT_HINT =
  "Situs lowongan mengirim kode keamanan ke emailmu dan kodenya tidak sampai ke agen. Buka email, masukkan kode di halaman situs lowongan lalu kirim sendiri, atau jalankan agen lagi untuk meminta kode baru.";
/** Worker menulis reason "code_rejected" sesudah 3 kode tidak diterima situs lowongan. */
export const AGENT_CODE_REJECTED_LABEL = "Perlu dicek: kode ditolak";
export const AGENT_CODE_REJECTED_HINT =
  "Situs lowongan tidak menerima kode yang dimasukkan ke agen. Buka email untuk kode terbaru, masukkan di halaman situs lowongan lalu kirim sendiri, atau jalankan agen lagi untuk meminta kode baru.";

/**
 * Worker berhenti di Google Form karena ada pertanyaan wajib tanpa jawaban dan mengalihkannya ke Ekstensi Browser
 * (reason google_forms_missing_required). Alasannya bukan situs yang belum diizinkan kirim otomatis: teks ini menyebut
 * pertanyaan yang kosong apa adanya, supaya pengguna tahu apa yang harus dijawab.
 */
export const GOOGLE_FORMS_MISSING_LABEL = "Formulir punya pertanyaan wajib yang belum terjawab";

/**
 * Ekstensi mengisi formulir sampai siap tetapi kirim otomatisnya berhenti sebelum klik, dan ia menyebut alasannya
 * (log ready dengan reason auto_submit_stopped). Teks dari ekstensi dipakai apa adanya; tanpa teks, kalimat umum.
 */
export const AGENT_AUTO_SUBMIT_STOPPED_LABEL = "Terisi, kirim otomatis berhenti";
export const AGENT_AUTO_SUBMIT_STOPPED_FALLBACK = "Ekstensi Browser tidak mengeklik kirim sendiri.";
export function autoSubmitStoppedHint(message: string | null | undefined): string {
  const text = typeof message === "string" && message.trim() ? message.trim() : AGENT_AUTO_SUBMIT_STOPPED_FALLBACK;
  const reason = /[.!?]$/.test(text) ? text : `${text}.`;
  // UAT 2 Des 2026: "atau tekan Coba lagi" menunjuk tombol yang tidak ada saat kartu menampilkan pertanyaan. Pengguna yang
  // mengirim sendiri di situs lowongan perlu diarahkan ke Sudah terkirim.
  return `Formulir sudah terisi, tetapi lamaran belum terkirim. ${reason} Periksa formulirnya di tab lowongan lalu klik Kirim Sekarang di panel ekstensi. Bila kamu mengirimnya sendiri di situs lowongan, tekan Sudah terkirim.`;
}

const MAX_HINT_LABELS = 3;
const MAX_HINT_LABEL_LENGTH = 70;

function clip(label: string, max: number): string {
  const text = label.trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function googleFormsMissingHint(labels: readonly string[]): string {
  const shown = labels.slice(0, MAX_HINT_LABELS).map((l) => clip(l, MAX_HINT_LABEL_LENGTH)).join("; ");
  const more = labels.length - MAX_HINT_LABELS;
  const list = labels.length > 0 ? `: ${shown}${more > 0 ? `; dan ${more} pertanyaan lain` : ""}` : "";
  return `Agen berhenti sebelum kirim karena formulir punya pertanyaan wajib yang belum terjawab${list}. Lamaran belum terkirim. Jawab pertanyaannya di halaman Persetujuan, atau lanjutkan di Ekstensi Browser lalu kirim sendiri.`;
}

function extensionPartialHint(remaining: readonly string[] | undefined): string {
  const list = (remaining ?? []).filter((l) => typeof l === "string" && l.trim());
  const shown = list.slice(0, MAX_HINT_LABELS).map((l) => clip(l, MAX_HINT_LABEL_LENGTH)).join("; ");
  const more = list.length - MAX_HINT_LABELS;
  return `Isian wajib yang belum terisi: ${shown}${more > 0 ? `; dan ${more} isian lain` : ""}. Jawab di kartu ini bila tersedia, atau lengkapi langsung di tab lowongan sebelum menekan kirim.`;
}
function partialHint(remaining: readonly string[] | undefined): string {
  const list = (remaining ?? []).filter((l) => typeof l === "string" && l.trim());
  if (list.length === 0) {
    return "Agen hanya mengisi sebagian formulir, dan masih ada isian wajib yang kosong. Lamaran belum terkirim. Lengkapi datanya di Profil Saya atau Pengaturan Agen, lalu ajukan lagi.";
  }
  const shown = list.slice(0, MAX_HINT_LABELS).map((l) => clip(l, MAX_HINT_LABEL_LENGTH)).join("; ");
  const more = list.length - MAX_HINT_LABELS;
  return `Isian wajib yang belum terisi: ${shown}${more > 0 ? `; dan ${more} isian lain` : ""}. Lamaran belum terkirim. Lengkapi datanya di Profil Saya atau Pengaturan Agen, lalu ajukan lagi.`;
}

/**
 * Langkah menuju ekstensi untuk hint pengalihan. Tombol "Lanjutkan di ekstensi" disembunyikan selama kartu menampilkan
 * formulir pertanyaan (outcomeActions.ts, hasOwnForm), jadi bila masih ada pertanyaan yang harus dijawab, hint menyuruh
 * menjawabnya dulu dan tidak menunjuk tombol yang tidak terlihat. Pertanyaan dibaca dari fakta percobaan itu sendiri
 * (`questions` dan `log_status`), aturan yang sama dengan formulir pertanyaannya (questionsToAnswer).
 */
function continueInExtensionStep(facts: AgentLogFacts): string {
  return questionsToAnswer(facts).length > 0 ? "Jawab pertanyaan di bawah, lalu lanjutkan di Ekstensi Browser" : "Klik Lanjutkan di ekstensi di bawah";
}

// STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
export const AGENT_WORKER_FAILED_HANDOFF_LABEL = "Dialihkan otomatis ke Ekstensi Browser";
export const AGENT_WORKER_FAILED_HANDOFF_HINT =
  "Agen server tidak berhasil menyelesaikan formulir, jadi lamaran yang sudah kamu setujui dilanjutkan otomatis di Ekstensi Browser yang sedang tersambung. Biarkan browser tetap terbuka; tidak perlu klik apa pun.";
export const AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL = "Agen server gagal, Ekstensi Browser belum tersambung";
export const AGENT_WORKER_FAILED_NOT_CONNECTED_HINT =
  "Agen server tidak berhasil menyelesaikan formulir, dan Ekstensi Browser kamu tidak terlihat tersambung, jadi lamaran belum terkirim. Buka browser dengan Ekstensi Applify lalu klik Lanjutkan di ekstensi, atau isi sendiri di halaman lowongan lalu tekan Sudah terkirim.";

/**
 * CAPTCHA menahan agen dan tugas ekstensi tidak diantre (worker hanya menandai `extension_handoff` bila tugasnya benar-benar
 * masuk antrean). Tidak ada tab ekstensi yang menunggu, jadi kalimat ini menyebut dua jalan yang selalu bisa ditempuh. Kartu
 * menyediakan Buka formulir lowongan, Lanjutkan di ekstensi (bila situsnya didukung), Sudah terkirim, dan Tutup (outcomeActions.ts).
 */
export const CAPTCHA_NOT_QUEUED_HINT =
  "Agen berhenti karena halaman menampilkan tantangan anti-bot, dan lamaran belum terkirim. Buka lowongan di browser kamu dan lamar lewat Ekstensi Browser Applify, atau kirim sendiri di situsnya lalu tekan Sudah terkirim.";

/**
 * CAPTCHA atau verifikasi Cloudflare menahan Ekstensi Browser (log ekstensi, reason captcha_blocked). Tab lowongan dibuka
 * ekstensi sendiri, jadi pengguna tidak perlu melamar lewat ekstensi lagi: cukup menyelesaikan verifikasinya di tab itu
 * (UAT 2 Desember 2026, Workable). Kartu menyediakan Sudah terkirim bila pengguna mengirim sendiri (outcomeActions.ts).
 */
export const CAPTCHA_EXTENSION_HINT =
  "Portal memasang verifikasi manusia (misalnya Cloudflare) dan lamaran belum terkirim. Selesaikan verifikasinya di tab lowongan yang terbuka, lalu klik Kirim Sekarang di panel ekstensi. Bila kamu mengirim sendiri, tekan Sudah terkirim.";

/**
 * Hasil percobaan agen menurut log, bila log menjelaskan sesuatu yang lebih spesifik daripada "formulir
 * diisi, berhenti sebelum kirim". null berarti log tidak punya hasil khusus (log lama, atau berhenti karena
 * pengiriman otomatis belum diizinkan). Dasarnya kolom terstruktur (status, reason, submit_blocked), bukan
 * pencocokan teks pesan. Dipakai kartu Persetujuan dan jendela detail Lamaran Saya.
 */
export function describeLogOutcome(facts: AgentLogFacts | null | undefined): AgentApplyView | null {
  if (!facts) return null;
  const { log_status: status, reason, submit_blocked: blocked } = facts;
  // STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
  // Agen server gagal menyelesaikan formulir yang sudah disetujui (REQ-056). Dialihkan otomatis ke ekstensi bila tersambung; bila tidak,
  // kartu menjelaskan dan tetap menawarkan Lanjutkan di ekstensi dan Sudah terkirim (tanpa status buntu).
  if ((status === "incomplete" || status === "ready") && facts.handoff_reason === "worker_failed") {
    if (facts.handoff_skipped === "extension_not_connected") {
      return {
        label: AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL,
        hint: AGENT_WORKER_FAILED_NOT_CONNECTED_HINT,
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (facts.extension_handoff === true) {
      return { label: AGENT_WORKER_FAILED_HANDOFF_LABEL, hint: AGENT_WORKER_FAILED_HANDOFF_HINT, tone: "waiting", suggestEmail: false };
    }
  }
  if (status === "success" && facts.manual === true && facts.confirmed_by === "user") {
    return { label: AGENT_USER_CONFIRMED_LABEL, hint: AGENT_USER_CONFIRMED_HINT, tone: "sent", suggestEmail: false };
  }
  if (status === "success" && facts.manual === true) {
    return { label: AGENT_MANUAL_SENT_LABEL, hint: AGENT_MANUAL_SENT_HINT, tone: "sent", suggestEmail: false };
  }
  if (status === "success") {
    const phrase = facts.confirmation_phrase?.trim();
    const parts = [AGENT_SENT_HINT];
    if (phrase) parts.push(`Tulisan di halaman itu: "${phrase}".`);
    parts.push(AGENT_SENT_EMAIL_NOTE);
    return { label: AGENT_SENT_LABEL, hint: parts.join(" "), tone: "sent", suggestEmail: false };
  }
  if (status === "submit_unverified") {
    const hint = facts.submit_check_verdict === "captcha_blocked" ? AGENT_UNVERIFIED_CAPTCHA_HINT : AGENT_UNVERIFIED_HINT;
    return { label: AGENT_UNVERIFIED_LABEL, hint, tone: "unverified", suggestEmail: false };
  }
  if (status === "incomplete" && (reason === "validation_failed" || facts.submit_check_verdict === "validation_error")) {
    return { label: AGENT_VALIDATION_LABEL, hint: AGENT_VALIDATION_HINT, tone: "manual", suggestEmail: true };
  }
  if (status === "incomplete") {
    if (reason === "auth_required") {
      // Log ekstensi: tab lowongan sudah terbuka di grup tab Applify, jadi "buka di Chrome lalu jalankan ekstensi" menyesatkan.
      if (facts.channel === "extension" && facts.handoff_kind === "signup") {
        return { label: "Portal meminta akun baru", hint: `${SIGNUP_TAB_INSTRUCTION} Sesudah itu jalankan ulang dari Applify.`, tone: "manual", suggestEmail: false };
      }
      if (facts.channel === "extension") {
        return {
          label: "Portal meminta masuk (login) pelamar",
          hint: "Masuk ke akunmu di tab lowongan dalam grup tab Applify (ketik password sendiri; Applify tidak pernah mengetik atau menyimpannya), lalu jalankan ulang dari Applify.",
          tone: "manual",
          suggestEmail: false,
        };
      }
      return {
        label: "Portal meminta masuk (login) pelamar",
        hint: "Situs ini mewajibkan akun pelamar. Buka lowongan di Chrome/Edge, masuk ke akunmu, lalu jalankan Ekstensi Browser Applify.",
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "profile_incomplete") {
      return { label: AGENT_AWAITING_PROFILE_LABEL, hint: `${PROFILE_TAB_INSTRUCTION} Sesudah itu jalankan ulang dari Applify.`, tone: "manual", suggestEmail: false };
    }
    if (reason === "off_job_page") {
      return { label: AGENT_OFF_JOB_PAGE_LABEL, hint: AGENT_OFF_JOB_PAGE_HINT, tone: "manual", suggestEmail: false };
    }
    if (reason === "captcha_blocked") {
      // Log Ekstensi Browser: tab lowongan sudah dibuka ekstensi, jadi "lamar lewat ekstensi" menyesatkan.
      if (facts.channel === "extension") {
        return {
          label: "Tertahan CAPTCHA / verifikasi manusia",
          hint: CAPTCHA_EXTENSION_HINT,
          tone: "manual",
          suggestEmail: false,
        };
      }
      if (facts.extension_handoff === true) {
        return {
          label: "Tertahan CAPTCHA, dialihkan ke Ekstensi",
          hint: "Formulir tertahan tantangan anti-bot dan langsung dialihkan ke Ekstensi Browser. Buka tab lowongan yang dibuka ekstensi, selesaikan CAPTCHA-nya, lalu klik Kirim Sekarang.",
          tone: "manual",
          suggestEmail: false,
        };
      }
      // Tugas ekstensi TIDAK diantre (extension_handoff bukan true): tidak ada tab yang menunggu, jadi pengguna yang memulai.
      return {
        label: "Tertahan CAPTCHA / verifikasi manusia",
        hint: CAPTCHA_NOT_QUEUED_HINT,
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "ai_prohibited") {
      return {
        label: "Situs melarang penggunaan AI",
        hint: "Formulir mewajibkan lamaran ditulis murni tanpa AI. Isi dan kirim langsung secara manual.",
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "already_applied") {
      return {
        label: "Sudah pernah dilamar, tidak dikirim lagi",
        hint: "Kamu sudah mengirim lamaran ke perusahaan atau lowongan ini sebelumnya, jadi agen tidak mengirim lagi agar tidak dobel. Klik Tutup untuk menyelesaikan persetujuan ini, lalu cek lamaran sebelumnya di halaman Lamaran.",
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "login_timeout") {
      return {
        label: AGENT_LOGIN_TIMEOUT_LABEL,
        hint: AGENT_LOGIN_TIMEOUT_HINT,
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "closed_posting") {
      return {
        label: "Lowongan sudah ditutup di situs asal",
        hint: "Halaman asal menyatakan posisi ini sudah ditutup atau tidak lagi menerima lamaran.",
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "page_mismatch") {
      // Contoh nyata 25 November 2026: papan Greenhouse Datadog mengalihkan formulir ke situs perusahaan.
      return {
        label: "Halaman berpindah, berhenti sebelum kirim",
        hint: "Sebelum menekan kirim, halaman lowongan berpindah ke situs lain, jadi agen berhenti demi keamanan. Lamaran belum terkirim. Tekan Coba kirim otomatis lagi di bawah; bila terulang, situs ini perlu dicek.",
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "external_redirect") {
      return {
        label: "Dialihkan ke domain eksternal tak dikenal",
        hint: "Demi keamanan, agen berhenti sebelum melompat ke domain lain yang belum terverifikasi. Periksa tautan atau pakai Ekstensi Browser.",
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "file_upload_required") {
      return {
        label: "Formulir meminta unggah berkas (lanjutkan di ekstensi)",
        hint: `Google Form meminta unggah berkas yang memerlukan login akun Google. Agen tidak mengirim lamaran. ${continueInExtensionStep(facts)} untuk menyelesaikannya di browser kamu.`,
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "google_forms_missing_required") {
      return {
        label: GOOGLE_FORMS_MISSING_LABEL,
        hint: googleFormsMissingHint(handoffLabels(facts)),
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (facts.extension_handoff === true) {
      return {
        label: "Perlu dilanjutkan di Ekstensi Browser",
        hint: `Agen berhenti sebelum mengirim dan mengalihkan formulir ke Ekstensi Browser. ${continueInExtensionStep(facts)}.`,
        tone: "manual",
        suggestEmail: false,
      };
    }
    if (reason === "partly_filled" && Array.isArray(facts.remaining_required) && facts.remaining_required.length > 0) {
      return {
        label: AGENT_PARTIAL_LABEL,
        hint: extensionPartialHint(facts.remaining_required),
        tone: "manual",
        suggestEmail: false,
      };
    }
  }
  // Ekstensi mengisi formulir sampai `ready` tetapi tidak mengeklik kirim sendiri dan menyebut alasannya (auto_submit_stopped).
  // Nadanya tetap "ready" (Terisi, belum terkirim) supaya tahap dan tombolnya (Coba lagi, Tutup) sama dengan kartu umum.
  if (status === "ready" && reason === AUTO_SUBMIT_STOPPED_REASON && facts.channel === "extension") {
    return { label: AGENT_AUTO_SUBMIT_STOPPED_LABEL, hint: autoSubmitStoppedHint(facts.auto_submit_message), tone: "ready", suggestEmail: false };
  }
  if (status === "ready" && reason === "code_timeout") {
    return { label: AGENT_CODE_TIMEOUT_LABEL, hint: AGENT_CODE_TIMEOUT_HINT, tone: "manual", suggestEmail: false };
  }
  if (status === "ready" && reason === "code_rejected") {
    return { label: AGENT_CODE_REJECTED_LABEL, hint: AGENT_CODE_REJECTED_HINT, tone: "manual", suggestEmail: false };
  }
  if (status === "ready" && blocked === "prior_unverified") {
    return { label: AGENT_PRIOR_UNVERIFIED_LABEL, hint: AGENT_PRIOR_UNVERIFIED_HINT, tone: "unverified", suggestEmail: false };
  }
  if (status === "ready" && blocked === "required_remaining") {
    return { label: AGENT_PARTIAL_LABEL, hint: partialHint(facts.remaining_required), tone: "manual", suggestEmail: true };
  }
  return null;
}

/** Tugas selesai tetapi tidak satu isian pun terisi: dari jumlah isian (0) atau alasan no_fields_filled pada log. */
function effectiveQueueJobType(row: AgentApplyRow): string {
  return row.job_type === "extension_apply" ? "extension_apply" : "apply";
}

function filledNothing(row: AgentApplyRow): boolean {
  return isQueueNeedsManual(row.status, effectiveQueueJobType(row), row.fields_filled) || (row.log_status === "incomplete" && row.reason === "no_fields_filled");
}

/**
 * Persetujuan yang sudah tercatat terkirim (log success, termasuk email) tetapi percobaan agen terbarunya berhenti
 * sebelum kirim atau masih menunggu jawaban. Contoh nyata: GoToGroup 23 November 2026, email terkirim 24 November 08.12
 * sesudah tiga percobaan ekstensi yang terisi sebagian. Status terkirimnya benar; teks percobaan lama yang masih ada di
 * kartu (isian terisi, "Agen butuh jawabanmu") menyesatkan, jadi diganti penjelasan ini.
 */
export type SentVia = "email" | "agent" | "manual";
export const SENT_VIA_EMAIL_LABEL = "Terkirim lewat email";
export const SENT_VIA_EMAIL_HINT =
  "Lamaran ini terkirim lewat email (Gmail). Percobaan agen atau ekstensi yang lebih lama berhenti sebelum kirim dan tidak berlaku lagi, jadi pertanyaan dan langkah lamanya tidak perlu dikerjakan. Cek juga folder Terkirim di Gmail.";
export const SENT_STALE_ATTEMPT_HINT =
  "Applify mencatat lamaran ini terkirim. Percobaan agen yang lebih lama dan berhenti sebelum kirim tidak berlaku lagi, jadi pertanyaan dan langkah lamanya tidak perlu dikerjakan.";

/** Tampilan untuk persetujuan terkirim; null bila percobaan terbaru memang hasil terkirim (describeAgentApply sudah benar). */
export function describeSentApproval(row: AgentApplyRow | null | undefined, via: SentVia): AgentApplyView | null {
  if (describeAgentApply(row).tone === "sent") return null;
  if (via === "email") return { label: SENT_VIA_EMAIL_LABEL, hint: SENT_VIA_EMAIL_HINT, tone: "sent", suggestEmail: false };
  return { label: AGENT_SENT_LABEL, hint: SENT_STALE_ATTEMPT_HINT, tone: "sent", suggestEmail: false };
}

export const AGENT_ABANDONED_LABEL = "Klaim dilepas: persetujuan baru sudah dibuat";
export const AGENT_ABANDONED_HINT =
  "Kamu memilih membuat persetujuan baru untuk lowongan ini, jadi pengiriman lama tidak dilanjutkan. Tinjau dan setujui permintaan baru di tab Menunggu.";

export const AGENT_CLOSED_LABEL = "Ditutup";
export const AGENT_CLOSED_HINT =
  "Kamu menutup persetujuan ini tanpa mengirim lamaran, jadi agen tidak akan menjalankannya lagi. Bila lowongan ini masih kamu minati, ajukan lagi dari halaman Lowongan.";

/**
 * Status agen belum terbaca dari database (kueri antrean gagal atau belum selesai). Bukan "belum dijalankan": tugasnya
 * bisa saja sudah ada, hanya tidak terbaca saat ini.
 */
export const AGENT_UNREAD_LABEL = "Status agen belum terbaca";
export const AGENT_UNREAD_HINT =
  "Status agen belum bisa dibaca saat ini, jadi belum jelas apakah agen sudah berjalan. Tekan Muat ulang status. Tidak ada yang berubah pada lamaranmu.";
export function describeUnreadAgent(): AgentApplyView {
  return { label: AGENT_UNREAD_LABEL, hint: AGENT_UNREAD_HINT, tone: "none", suggestEmail: false };
}

// STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
/**
 * Status agen sedang dibaca untuk pertama kali sesudah halaman terbuka (kueri antrean, log, dan klaim belum kembali).
 * Bukan gagal baca: tanpa pembeda ini setiap kartu disetujui menulis "Status belum terbaca" dan menyuruh Muat ulang
 * status selama beberapa detik, sementara kartu jalan agen sudah menulis "sudah lengkap" dari datanya sendiri.
 */
export const AGENT_LOADING_LABEL = "Memuat status agen...";
export const AGENT_LOADING_HINT = "Status agen sedang dibaca. Kartu ini diperbarui sendiri begitu selesai.";
export function describeLoadingAgent(): AgentApplyView {
  return { label: AGENT_LOADING_LABEL, hint: AGENT_LOADING_HINT, tone: "none", suggestEmail: false };
}

export function describeAgentApply(row: AgentApplyRow | null | undefined, now: number = Date.now()): AgentApplyView {
  // Pernyataan pengguna mengalahkan kirim yang belum terkonfirmasi; hanya log success yang lebih kuat.
  if (row?.claim_state === "abandoned" && row.log_status !== "success") {
    return { label: AGENT_ABANDONED_LABEL, hint: AGENT_ABANDONED_HINT, tone: "manual", suggestEmail: false };
  }
  if (row?.claim_state === "closed" && row.log_status !== "success") {
    return { label: AGENT_CLOSED_LABEL, hint: AGENT_CLOSED_HINT, tone: "manual", suggestEmail: false };
  }
  if (row?.claim_state === "locked_stuck" && row.log_status !== "success" && row.log_status !== "submit_unverified") {
    const channelLabel = row.claim_channel === "extension" ? "Ekstensi Browser" : "Agen";
    return {
      label: "Pengiriman terkunci — perlu pemeriksaan manual",
      hint: `${channelLabel} berhenti sesudah mengunci persetujuan ini sebelum hasil kirim tercatat. Periksa email konfirmasi atau portal lowongan sebelum memutuskan langkah pemulihan di bawah.`,
      tone: "unverified",
      suggestEmail: false,
    };
  }
  if (!row || !row.status) {
    return { label: "Agen belum dijalankan", hint: AGENT_NOT_STARTED_HINT, tone: "none", suggestEmail: true };
  }
  const { status, error_message: err } = row;
  const jobType = effectiveQueueJobType(row);
  const filled = row.fields_filled;
  if (isQueueSkipped(status, err)) {
    return { label: "Dilewati", hint: queueStatusHint(status, jobType, err, filled), tone: "manual", suggestEmail: true };
  }
  switch (status) {
    case "pending": {
      const wait = describeExtensionWait({ ...row, job_type: jobType, status, error_message: err }, now);
      return {
        label: jobType === "extension_apply" ? "Menunggu Ekstensi Browser" : "Menunggu agen",
        // STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionWaitReason.test.ts) | E2E BELUM
        // Tanpa scheduled_at, awal tugas (created_at) jadi patokan satu menit, sama dengan describeExtensionWait di atas.
        hint: queueStatusHint(status, jobType, err, filled, null, { scheduledAt: row.scheduled_at ?? row.queue_created_at, now }),
        tone: "waiting",
        suggestEmail: false,
        ...(wait.extension_wait_reason ? { waitReason: wait.extension_wait_reason } : {}),
      };
    }
    case "processing":
      if (row.log_status === "awaiting_login") {
        if (awaitingLoginState(row, now).waiting) {
          if (row.handoff_kind === "signup") {
            return { label: AGENT_AWAITING_SIGNUP_LABEL, hint: AGENT_AWAITING_SIGNUP_HINT, tone: "waiting", suggestEmail: false };
          }
          if (row.handoff_kind === "profile") {
            return { label: AGENT_AWAITING_PROFILE_LABEL, hint: AGENT_AWAITING_PROFILE_HINT, tone: "waiting", suggestEmail: false };
          }
          return { label: AGENT_AWAITING_LOGIN_LABEL, hint: AGENT_AWAITING_LOGIN_HINT, tone: "waiting", suggestEmail: false };
        }
        return { label: AGENT_LOGIN_TIMEOUT_LABEL, hint: AGENT_LOGIN_TIMEOUT_HINT, tone: "manual", suggestEmail: false };
      }
      // Tombol kirim sudah ditekan dan situs meminta kode dari email: agen menunggu pengguna (log awaiting_code).
      if (awaitingCodeState(row, now).waiting) {
        return { label: AGENT_AWAITING_CODE_LABEL, hint: AGENT_AWAITING_CODE_HINT, tone: "waiting", suggestEmail: false };
      }
      // Tugas ekstensi processing tanpa denyut lebih dari 5 menit: ekstensi mati atau tabnya tertutup. Tanpa cabang ini
      // kartu biru "sedang mengisi" selamanya dan pengguna tidak punya tindakan (UAT 2 Desember 2026).
      if (isExtensionJobStale(row, now)) {
        return { label: AGENT_EXTENSION_STALE_LABEL, hint: AGENT_EXTENSION_STALE_HINT, tone: "manual", suggestEmail: false };
      }
      return {
        label: jobType === "extension_apply" ? "Ekstensi Browser sedang mengisi formulir" : "Agen sedang mengisi formulir",
        hint: queueStatusHint(status, jobType, err, filled),
        tone: "working",
        suggestEmail: false,
      };
    case "completed": {
      const outcome = describeLogOutcome(row);
      if (outcome) return outcome;
      if (filledNothing(row)) {
        return { label: QUEUE_NEEDS_MANUAL_LABEL, hint: NO_FIELDS_FILLED_TEXT, tone: "manual", suggestEmail: true };
      }
      return {
        label: typeof filled === "number" && filled > 0
          ? `Formulir terisi (${filled} isian), berhenti sebelum kirim`
          : "Formulir diisi, berhenti sebelum kirim",
        hint: queueStatusHint(status, jobType, err, filled),
        tone: "ready",
        suggestEmail: false,
      };
    }
    case "failed": {
      // Tombol kirim sudah ditekan sebelum tugas berakhir gagal: lognya lebih jujur daripada "Agen gagal".
      if (row.log_status === "success" || row.log_status === "submit_unverified") {
        const outcome = describeLogOutcome(row);
        if (outcome) return outcome;
      }
      return { label: "Agen gagal", hint: queueStatusHint(status, jobType, err, filled), tone: "failed", suggestEmail: true };
    }
    default:
      return { label: status, hint: "", tone: "none", suggestEmail: true };
  }
}

/**
 * Tugas agen yang masih berjalan: halaman Persetujuan memuat ulang statusnya secara berkala. Agen yang
 * menunggu kode keamanan atau login ekstensi juga aktif (tugasnya masih processing), supaya muat ulang terus
 * jalan sampai lamaran terkirim atau waktunya habis.
 */
export const isAgentApplyActive = (row: AgentApplyRow | null | undefined) =>
  row?.status === "pending" || row?.status === "processing" || awaitingCodeState(row).waiting || awaitingLoginState(row).waiting;

/** Tugas ekstensi `processing` tanpa denyut lebih lama daripada ini dianggap tidak merespons (sama dengan sapuan backend: heartbeat basi > 5 menit). */
export const EXTENSION_STALE_AFTER_MS = 5 * 60 * 1000;

export const AGENT_EXTENSION_STALE_LABEL = "Ekstensi tidak merespons";
export const AGENT_EXTENSION_STALE_HINT =
  "Ekstensi Browser tidak melapor lebih dari 5 menit, jadi pengisian mungkin sudah berhenti. Buka ekstensi atau buka ulang tab lowongan yang dibuka ekstensi. Bila tidak berjalan, tekan Coba lagi. Bila kamu sudah mengirim sendiri, tekan Sudah terkirim. Untuk menyelesaikan persetujuan ini tanpa mengirim, tekan Tutup.";

/**
 * Tugas Ekstensi Browser berstatus `processing` yang penanda aktivitas terakhirnya (heartbeat_at, atau updated_at bila
 * heartbeat kosong; yang terbaru dipakai) lebih tua dari 5 menit. Tanpa penanda terbaca: false, jadi tidak ada tuduhan
 * tanpa bukti. Tugas worker tidak dihitung (tidak mengirim heartbeat), begitu pula agen yang menunggu login atau kode
 * keamanan, yang memang boleh diam.
 */
export function isExtensionJobStale(row: AgentApplyRow | null | undefined, now: number = Date.now()): boolean {
  if (!row || row.status !== "processing" || row.job_type !== "extension_apply") return false;
  if (awaitingLoginState(row, now).waiting || awaitingCodeState(row, now).waiting) return false;
  const times = [row.heartbeat_at, row.queue_updated_at].map((v) => (typeof v === "string" ? Date.parse(v) : NaN)).filter((t) => Number.isFinite(t));
  if (times.length === 0) return false;
  return now - Math.max(...times) > EXTENSION_STALE_AFTER_MS;
}

/** Agen atau ekstensi benar-benar sedang bekerja: tugas aktif dan tidak basi. Tugas basi tetap diperiksa polling, tetapi pengguna boleh bertindak. */
export const isAgentApplyBusy = (row: AgentApplyRow | null | undefined, now: number = Date.now()) =>
  isAgentApplyActive(row) && !isExtensionJobStale(row, now);

/** Log percobaan lebih baru daripada awal tugas antrean aktif: log itu hasil tugas yang sedang berjalan, bukan sisa percobaan lama. */
export function logIsNewerThanActiveJob(row: AgentApplyRow | null | undefined): boolean {
  const log = Date.parse(row?.logged_at ?? "");
  const start = Date.parse(row?.queue_created_at ?? "");
  return Number.isFinite(log) && Number.isFinite(start) && log > start;
}

/**
 * Formulir pertanyaan boleh tampil. Selama tugas bekerja, pertanyaan dari percobaan lama disembunyikan karena tugas
 * ulang sedang menjawabnya. Pertanyaan tetap tampil bila tidak ada tugas bekerja, bila tugasnya basi (ekstensi tidak
 * merespons), atau bila log yang membawa pertanyaan lebih baru daripada awal tugas aktif.
 */
export function canShowQuestions(row: AgentApplyRow | null | undefined, now: number = Date.now()): boolean {
  return !isAgentApplyBusy(row, now) || logIsNewerThanActiveJob(row);
}

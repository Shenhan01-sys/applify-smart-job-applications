import { newestRow } from "./formGaps.ts";
import { isAutoCheckedConsentQuestion } from "./consentAutoCheck.ts";
import { parseQuestions, type PendingQuestion } from "./formQuestions.ts";
import { isUploadRestrictionText } from "./uploadRestriction.ts";

/**
 * Bukti dari agen pengisi formulir: isian yang diisi, tangkapan layar, hasil pemeriksaan tombol kirim.
 * Semuanya dibaca dari satu baris application_logs (action "apply") yang ditulis worker. Fungsi di sini murni
 * (tanpa React dan tanpa Supabase) supaya bisa dites dengan `node --test`. Masukan dari database tidak
 * dipercaya: bentuk yang rusak diabaikan dan tidak pernah melempar galat.
 */

/** Bucket Supabase Storage privat tempat worker menyimpan tangkapan layar: `<user_id>/<queue_job_id>/{filled,after}.png`. */
export const AGENT_SCREENSHOT_BUCKET = "agent-screenshots";
/** Masa berlaku tautan bertanda tangan yang dibuat di peramban pengguna (detik). */
export const SIGNED_URL_TTL_SECONDS = 3600;
export const MAX_FILLED_FIELDS = 40;

export type FilledFieldKind = "text" | "select" | "check" | "upload";

/** Jenis berkas yang dipasang Ekstensi Browser ke formulir lowongan. */
export type DocumentKind = "resume" | "cover_letter" | "transcript" | "portfolio";
export const DOCUMENT_KINDS: readonly DocumentKind[] = ["resume", "cover_letter", "transcript", "portfolio"];
export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  resume: "CV",
  cover_letter: "surat lamaran",
  transcript: "transkrip",
  portfolio: "portofolio",
};
/** details.documents_attached: jenis berkas -> terpasang atau tidak. Hanya jenis yang tercatat; tanpa nama atau jalur berkas. */
export type AgentDocumentsAttached = Partial<Record<DocumentKind, boolean>>;

/** Jenis langkah berikutnya yang dilaporkan Ekstensi Browser saat berhenti sebelum tombol kirim akhir (`details.next_steps`). */
export type AgentNextStepKind = "subform_save" | "next_page" | "upload_file" | "answer_required" | "login";

export interface AgentNextStep {
  kind: AgentNextStepKind;
  label: string;
}

export interface AgentFilledField {
  label: string;
  kind: FilledFieldKind;
  value?: string;
}

// STATUS REQ-065: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
/**
 * Satu persetujuan pemrosesan data pribadi wajib yang dicentang otomatis (`details.auto_consents`, ditulis backend dari laporan
 * Ekstensi Browser). Hanya label kotak dan jenis; tidak ada nilai.
 */
export interface AgentAutoConsent {
  label: string;
  kind: "data_processing";
}

export interface AgentScreenshotRef {
  /** Jalur objek di bucket agent-screenshots. Dasar pembuatan tautan bertanda tangan. */
  path: string;
  /** Tautan bertanda tangan yang ditulis worker; kedaluwarsa setelah 7 hari, hanya cadangan. */
  url: string | null;
}

export interface AgentScreenshots {
  filled: AgentScreenshotRef | null;
  after: AgentScreenshotRef | null;
}

/** Fakta hasil percobaan agen yang dibaca dari log: dipakai kartu Persetujuan dan jendela detail Lamaran Saya. */
export type AgentHandoffKind = "signup" | "login" | "profile";
const HANDOFF_KINDS: readonly string[] = ["signup", "login", "profile"];
const cleanHandoffKind = (v: unknown): AgentHandoffKind | null =>
  typeof v === "string" && HANDOFF_KINDS.includes(v) ? (v as AgentHandoffKind) : null;

export interface AgentLogFacts {
  /** application_logs.status: success, ready, incomplete, submit_unverified, awaiting_code, atau nilai lain dari worker. */
  log_status?: string | null;
  /** details.submit_check.verdict: confirmed, validation_error, atau uncertain. */
  submit_check_verdict?: string | null;
  /** details.submit_check.confirmation_phrase: tulisan di halaman konfirmasi yang dikenali worker. */
  confirmation_phrase?: string | null;
  /** details.reason, misalnya validation_failed, no_fields_filled, atau code_timeout (kode keamanan tidak dimasukkan tepat waktu). */
  reason?: string | null;
  /** details.submit_blocked: required_remaining, nothing_filled, prior_unverified, not_allowed, atau null. */
  submit_blocked?: string | null;
  /** details.remaining_required: label isian wajib yang belum terisi. */
  remaining_required?: string[];
  /**
   * details.questions: pertanyaan wajib yang tidak bisa dijawab agen dari profil, untuk dijawab pengguna.
   * Hanya bermakna bila percobaan itu belum terkirim; lihat questionsToAnswer di formQuestions.ts.
   */
  questions?: PendingQuestion[];
  /** details.questions_pending: jumlah pertanyaan wajib tertunda dari log worker/ekstensi. */
  questions_pending?: number | null;
  /**
   * details.awaiting_until (ISO): batas waktu agen menunggu kode keamanan dari email. Hanya dibaca pada log
   * berstatus awaiting_code; log lain tidak membawa kunci ini.
   */
  awaiting_until?: string | null;
  /** details.login_url (tanpa query/hash): alamat portal login saat status awaiting_login. */
  login_url?: string | null;
  // STATUS UAT-045: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/accountHandoffUat045.test.ts) | E2E BELUM
  /**
   * details.handoff_kind dari Ekstensi Browser: langkah akun portal yang diserahkan ke pengguna. `signup` = buat password
   * akun baru, `login` = masuk, `profile` = lengkapi profil portal. Hanya tiga nilai ini yang dibaca.
   */
  handoff_kind?: AgentHandoffKind | null;
  /** details.code_length: panjang kode yang diharapkan (null bila tidak diketahui). Hanya pada log awaiting_code. */
  code_length?: number | null;
  /** null atau undefined = log percobaan belum ada atau tidak terbaca */
  fields_filled?: number | null;
  filled_fields?: AgentFilledField[];
  screenshots?: AgentScreenshots | null;
  /** application_logs.created_at */
  logged_at?: string | null;
  /**
   * details.manual === true: log lama, pengguna menandai sendiri bahwa lamaran sudah terkirim (POST /api/approvals/:id/mark-sent; tombolnya sudah dihapus dari layar).
   * Agen tidak menekan kirim, jadi tidak ada tangkapan layar halaman konfirmasi. Kunci ini hanya ada bila true.
   */
  manual?: boolean;
  /**
   * details.confirmed_by === "user": log success yang ditulis backend atas pernyataan pengguna (POST /mark-sent), bukan
   * konfirmasi sistem. Kunci ini hanya ada bila nilainya "user".
   */
  confirmed_by?: "user";
  /** details.approval_request_id: persetujuan yang dipakai percobaan ini. Kunci ini hanya ada bila log memuatnya. */
  approval_request_id?: string | null;
  /**
   * details.channel === "extension": percobaan ini dikerjakan Ekstensi Browser di perangkat pengguna, bukan worker.
   * Log ekstensi tidak punya queue_job_id, jadi jawaban atas pertanyaannya tidak menjalankan ulang tugas worker.
   * Kunci ini hanya ada pada log ekstensi.
   */
  channel?: "extension";
  /** details.documents_attached pada log ekstensi: berkas yang terpasang ke formulir. Hanya ada bila log memuatnya. */
  documents_attached?: AgentDocumentsAttached;
  // STATUS REQ-065: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
  /**
   * details.auto_consents pada log ekstensi: persetujuan pemrosesan data pribadi wajib yang dicentang otomatis atas keputusan
   * pemilik akun. Hanya ada bila log memuatnya; kartu Persetujuan menampilkannya sebagai catatan hanya-baca.
   */
  auto_consents?: AgentAutoConsent[];
  /**
   * details.next_steps pada log ekstensi: langkah yang masih harus dilakukan pengguna sebelum tombol kirim akhir
   * (simpan sub-formulir, halaman berikutnya, unggah berkas, jawab pertanyaan, login). Hanya ada bila log memuatnya.
   */
  next_steps?: AgentNextStep[];
  /** details.extension_handoff === true: worker berhenti dan mengalihkan pengisian (mis. Google Forms) ke Ekstensi Browser. */
  extension_handoff?: boolean;
  /** details.handoff_reason: google_login | file_upload | captcha | missing_required | worker_failed. */
  handoff_reason?: string | null;
  // STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
  /** details.handoff_skipped: approval_invalid | not_queued | extension_not_connected (worker gagal, ekstensi tidak terlihat). */
  handoff_skipped?: string | null;
  /**
   * details.auto_submit_code pada log ekstensi dengan reason auto_submit_stopped: kode alasan Ekstensi Browser tidak mengeklik kirim
   * sendiri sesudah mengisi formulir (mis. missing_required_fields, origin_mismatch, switch_off). Kunci ini hanya ada pada log itu.
   */
  auto_submit_code?: string;
  /** details.auto_submit_message: kalimat singkat berbahasa Indonesia dari ekstensi yang menjelaskan alasannya. Hanya pada log itu. */
  auto_submit_message?: string;
}

/** details.reason pada log `ready` yang ditulis backend saat ekstensi memberi tahu kirim otomatisnya berhenti. */
export const AUTO_SUBMIT_STOPPED_REASON = "auto_submit_stopped";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text.slice(0, max) : null;
}

function cleanCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

/** Waktu ISO yang terbaca Date.parse, apa adanya; selain itu null. */
function cleanIso(value: unknown): string | null {
  return typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value)) ? value : null;
}

const KINDS: ReadonlySet<string> = new Set(["text", "select", "check", "upload"]);

/** Batas nilai satu isian yang ditampilkan: jawaban esai AI penuh harus muat (sama dengan batas ekstensi dan backend). */
export const MAX_FILLED_VALUE = 1500;

// STATUS BL-026: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/agentEvidence.test.ts) | E2E BELUM
/** Daftar isian yang diisi agen (paling banyak 40). Baris tanpa label dibuang; jenis tak dikenal dianggap teks. */
export function cleanFilledFields(value: unknown): AgentFilledField[] {
  if (!Array.isArray(value)) return [];
  const out: AgentFilledField[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const label = cleanText(item.label, 200);
    if (!label) continue;
    const kind = typeof item.kind === "string" && KINDS.has(item.kind) ? (item.kind as FilledFieldKind) : "text";
    const raw = typeof item.value === "number" && Number.isFinite(item.value) ? String(item.value) : item.value;
    const val = cleanText(raw, MAX_FILLED_VALUE);
    out.push(val ? { label, kind, value: val } : { label, kind });
    if (out.length >= MAX_FILLED_FIELDS) break;
  }
  return out;
}

/** Jalur objek yang aman: relatif, tanpa "..", tanpa garis miring terbalik. */
export function isSafeStoragePath(path: unknown): path is string {
  return typeof path === "string" && path.length > 0 && path.length <= 300 && !path.startsWith("/") && !path.includes("..") && !path.includes("\\");
}

/** Hanya tautan http(s): tautan lain (misalnya javascript:) tidak pernah dipakai sebagai href atau src. */
function cleanHttpUrl(value: unknown): string | null {
  return typeof value === "string" && value.length <= 2000 && /^https?:\/\//i.test(value) ? value : null;
}

function cleanShot(value: unknown): AgentScreenshotRef | null {
  if (!isRecord(value) || !isSafeStoragePath(value.path)) return null;
  return { path: value.path, url: cleanHttpUrl(value.url) };
}

/** details.screenshots -> jalur dan tautan cadangan; null bila tidak ada satu pun tangkapan layar yang terbaca. */
export function cleanScreenshots(value: unknown): AgentScreenshots | null {
  if (!isRecord(value)) return null;
  const filled = cleanShot(value.filled);
  const after = cleanShot(value.after);
  return filled || after ? { filled, after } : null;
}

/**
 * `details.documents_attached` -> jenis berkas yang dikenal dan apakah terpasang. Nilai `true` atau teks tidak
 * kosong berarti terpasang; teksnya (nama atau jalur berkas) dibuang dan tidak pernah ditampilkan. Selain itu
 * dianggap tidak terpasang. Tanpa satu pun jenis yang dikenal: null.
 */
export function cleanDocumentsAttached(value: unknown): AgentDocumentsAttached | null {
  if (!isRecord(value)) return null;
  const out: AgentDocumentsAttached = {};
  let any = false;
  for (const kind of DOCUMENT_KINDS) {
    if (!Object.prototype.hasOwnProperty.call(value, kind)) continue;
    const v = value[kind];
    out[kind] = v === true || (typeof v === "string" && v.trim().length > 0);
    any = true;
  }
  return any ? out : null;
}

/** Ringkasan satu kalimat berkas yang dipasang ekstensi, atau null bila log tidak mencatatnya. Tanpa nama dan jalur berkas. */
export function describeDocumentsAttached(docs: AgentDocumentsAttached | null | undefined): string | null {
  if (!docs) return null;
  const attached = DOCUMENT_KINDS.filter((k) => docs[k] === true).map((k) => DOCUMENT_LABELS[k]);
  return attached.length > 0 ? `Ekstensi Browser memasang berkas: ${attached.join(", ")}.` : "Ekstensi Browser tidak memasang berkas apa pun.";
}

const NEXT_STEP_KINDS: ReadonlySet<string> = new Set(["subform_save", "next_page", "upload_file", "answer_required", "login"]);
export const MAX_NEXT_STEPS = 6;

/** `details.next_steps` -> langkah dengan jenis dikenal dan label tidak kosong (paling banyak 6, tanpa duplikat). Selain itu dibuang. */
export function cleanNextSteps(value: unknown): AgentNextStep[] {
  if (!Array.isArray(value)) return [];
  const out: AgentNextStep[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.kind !== "string" || !NEXT_STEP_KINDS.has(item.kind)) continue;
    const label = cleanText(item.label, 120);
    if (!label || out.some((s) => s.kind === item.kind && s.label === label)) continue;
    out.push({ kind: item.kind as AgentNextStepKind, label });
    if (out.length >= MAX_NEXT_STEPS) break;
  }
  return out;
}

/** Batas daftar (sama dengan backend) dan panjang label yang ditampilkan di kartu. */
export const MAX_AUTO_CONSENTS = 20;
export const AUTO_CONSENT_LABEL_SHOWN = 120;
/** Paling banyak label yang ditulis di kartu; sisanya diringkas "dan N lainnya". */
export const AUTO_CONSENT_LABELS_SHOWN = 3;
export const AUTO_CONSENT_HEADLINE = "Dicentang otomatis: persetujuan pemrosesan data pribadi";

// STATUS REQ-065: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
/**
 * `details.auto_consents` -> persetujuan dengan jenis `data_processing` dan label tidak kosong (paling banyak 20, tanpa label kembar).
 * Jenis lain, baris rusak, dan kunci tambahan dibuang. Tidak melempar.
 */
export function cleanAutoConsents(value: unknown): AgentAutoConsent[] {
  if (!Array.isArray(value)) return [];
  const out: AgentAutoConsent[] = [];
  for (const item of value) {
    if (out.length >= MAX_AUTO_CONSENTS) break;
    if (!isRecord(item) || item.kind !== "data_processing") continue;
    const label = cleanText(typeof item.label === "string" ? item.label.replace(/\s+/g, " ") : item.label, 300);
    if (!label || out.some((c) => c.label === label)) continue;
    out.push({ label, kind: "data_processing" });
  }
  return out;
}

/**
 * Catatan satu baris untuk kartu: apa yang dicentang otomatis, dengan label kotaknya (dipotong 120 karakter, paling banyak tiga).
 * Null bila tidak ada. Hanya membaca; tidak ada tombol atau pengaturan di sini.
 */
export function describeAutoConsents(consents: AgentAutoConsent[] | null | undefined): { headline: string; labels: string[] } | null {
  if (!Array.isArray(consents) || consents.length === 0) return null;
  const shown = consents.slice(0, AUTO_CONSENT_LABELS_SHOWN).map((c) =>
    c.label.length > AUTO_CONSENT_LABEL_SHOWN ? `${c.label.slice(0, AUTO_CONSENT_LABEL_SHOWN).trimEnd()}...` : c.label
  );
  const rest = consents.length - shown.length;
  return { headline: `${AUTO_CONSENT_HEADLINE}.`, labels: rest > 0 ? [...shown, `dan ${rest} lainnya`] : shown };
}

function cleanRemaining(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const label = cleanText(item, 400);
    // STATUS UAT-027: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat027UploadHelperQuestion.test.ts) | E2E BELUM
    // Petunjuk batas unggahan ("10MB size limit") bukan kolom wajib: log lama mencatatnya di remaining_required juga.
    if (!label || seen.has(label) || isUploadRestrictionText(label)) continue;
    seen.add(label);
    out.push(label);
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * Gabungkan `details.secret_skipped` (kolom rahasia yang dilaporkan backend ekstensi terpisah dari `details.questions`)
 * supaya komponen "Isi sendiri di halaman lowongan" di `/approvals` benar-benar menampilkannya, tanpa duplikat.
 */
function mergeSecretSkips(questions: PendingQuestion[], rawSecret: unknown): PendingQuestion[] {
  if (!Array.isArray(rawSecret) || rawSecret.length === 0) return questions;
  const seen = new Set(questions.map((q) => q.key));
  const extra = parseQuestions(rawSecret.map((item) => (isRecord(item) ? { ...item, kind: "secret_skip" } : item))).filter((q) => !seen.has(q.key));
  return extra.length > 0 ? [...questions, ...extra] : questions;
}

/**
 * Satu baris application_logs ({ status, details, created_at }) -> fakta percobaan agen. Tidak melempar:
 * baris yang bukan objek atau tanpa details menghasilkan fakta kosong (log lama).
 */
export function agentLogFacts(row: unknown): AgentLogFacts {
  if (!isRecord(row)) return {};
  const details = isRecord(row.details) ? row.details : {};
  const check = isRecord(details.submit_check) ? details.submit_check : null;
  const fromExtension = details.channel === "extension";
  const documents = fromExtension ? cleanDocumentsAttached(details.documents_attached) : null;
  const nextSteps = fromExtension ? cleanNextSteps(details.next_steps) : [];
  const autoConsents = fromExtension ? cleanAutoConsents(details.auto_consents) : [];
  // STATUS UAT-058: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
  // Log percobaan LAMA (sebelum REQ-065) masih memuat pertanyaan persetujuan pemrosesan data yang kini dicentang otomatis oleh perencana
  // backend, dan pertanyaan itu menahan kartu Persetujuan ("Lengkapi semua jawaban dulu"). Pertanyaan yang pasti dicentang perencana
  // (aturan sama: consent-auto-check.ts) tidak masuk fakta, dan jumlah tertunda dikurangi. Pemasaran, pihak ketiga, pernyataan kebenaran,
  // syarat dan ketentuan, dan data sensitif tetap ada.
  const rawQuestions = Array.isArray(details.questions) ? details.questions : null;
  const shownQuestions = rawQuestions ? rawQuestions.filter((q) => !isAutoCheckedConsentQuestion(q)) : details.questions;
  const hiddenConsents = rawQuestions ? rawQuestions.length - (shownQuestions as unknown[]).length : 0;
  const rawPending = cleanCount(details.questions_pending);
  const questionsPending = rawPending === null ? null : Math.max(0, rawPending - hiddenConsents);
  const parsedQuestions = mergeSecretSkips(parseQuestions(shownQuestions), fromExtension ? details.secret_skipped : null);
  // STATUS UAT-027: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat027UploadHelperQuestion.test.ts) | E2E BELUM
  // Log percobaan LAMA masih memuat petunjuk batas unggahan ("10MB size limit") sebagai pertanyaan wajib, dan kartu menolak jalan ulang
  // sampai pengguna mengarang jawabannya. Teks itu dibuang saat dibaca (aturan sama dengan perencana backend: uploadRestriction.ts),
  // dan jumlah tertunda dikurangi sebanyak itu. Pertanyaan asli tidak tersentuh.
  const answerableQuestions = parsedQuestions.filter((q) => !isUploadRestrictionText(q.label));
  const hiddenUploadHints = parsedQuestions.length - answerableQuestions.length;
  const pendingAfterHints = questionsPending === null ? null : Math.max(0, questionsPending - hiddenUploadHints);
  return {
    log_status: cleanText(row.status, 40),
    submit_check_verdict: check ? cleanText(check.verdict, 40) : null,
    confirmation_phrase: check ? cleanText(check.confirmation_phrase, 160) : null,
    reason: cleanText(details.reason, 40),
    ...(row.status === "awaiting_code"
      ? { awaiting_until: cleanIso(details.awaiting_until), code_length: cleanCount(details.code_length) }
      : {}),
    ...(row.status === "awaiting_login"
      ? { awaiting_until: cleanIso(details.awaiting_until), login_url: cleanHttpUrl(details.login_url) }
      : {}),
    ...(fromExtension && cleanHandoffKind(details.handoff_kind) ? { handoff_kind: cleanHandoffKind(details.handoff_kind) } : {}),
    submit_blocked: cleanText(details.submit_blocked, 40),
    remaining_required: cleanRemaining(details.remaining_required),
    questions: answerableQuestions,
    ...(pendingAfterHints !== null ? { questions_pending: pendingAfterHints } : {}),
    fields_filled: cleanCount(details.fields_filled),
    filled_fields: cleanFilledFields(details.filled_fields),
    screenshots: cleanScreenshots(details.screenshots),
    logged_at: typeof row.created_at === "string" && !Number.isNaN(Date.parse(row.created_at)) ? row.created_at : null,
    ...(details.manual === true ? { manual: true } : {}),
    ...(details.confirmed_by === "user" ? { confirmed_by: "user" as const } : {}),
    ...(cleanText(details.approval_request_id, 64) ? { approval_request_id: cleanText(details.approval_request_id, 64) } : {}),
    ...(fromExtension ? { channel: "extension" as const } : {}),
    ...(documents ? { documents_attached: documents } : {}),
    ...(autoConsents.length > 0 ? { auto_consents: autoConsents } : {}),
    ...(nextSteps.length > 0 ? { next_steps: nextSteps } : {}),
    ...(details.extension_handoff === true ? { extension_handoff: true } : {}),
    ...(cleanText(details.handoff_reason, 40) ? { handoff_reason: cleanText(details.handoff_reason, 40) } : {}),
    ...(cleanText(details.handoff_skipped, 40) ? { handoff_skipped: cleanText(details.handoff_skipped, 40) } : {}),
    // Hanya dari log ekstensi yang berhenti sebelum klik kirim: teks bebas dari ekstensi, dipotong dan hanya dibaca bila reason cocok.
    ...(fromExtension && details.reason === AUTO_SUBMIT_STOPPED_REASON && cleanText(details.auto_submit_message, 300)
      ? {
          auto_submit_message: cleanText(details.auto_submit_message, 300) as string,
          ...(cleanText(details.auto_submit_code, 60) ? { auto_submit_code: cleanText(details.auto_submit_code, 60) as string } : {}),
        }
      : {}),
  };
}

/** Percobaan agen terbaru per lowongan (kunci: jobs.id) sebagai fakta; lowongan tanpa log tidak ikut. */
export function agentFactsByJob(rows: unknown, jobIds: unknown): Record<string, AgentLogFacts> {
  if (!Array.isArray(jobIds)) return {};
  const out: Record<string, AgentLogFacts> = {};
  for (const id of jobIds) {
    if (typeof id !== "string" || !id || out[id]) continue;
    const newest = newestRow(rows, id);
    if (newest) out[id] = agentLogFacts(newest);
  }
  return out;
}

/** True bila ada sesuatu yang bisa diperlihatkan sebagai bukti: tangkapan layar atau daftar isian. */
export function hasAgentEvidence(facts: AgentLogFacts | null | undefined): boolean {
  if (!facts) return false;
  return (facts.filled_fields?.length ?? 0) > 0 || !!facts.screenshots?.filled || !!facts.screenshots?.after;
}

export const SCREENSHOT_ERROR_TEXT = "Gambar belum bisa dibuka. Coba lagi sebentar lagi.";
export const SCREENSHOT_MISSING_TEXT = "Gambar tidak ditemukan. Mungkin sudah dihapus.";
export const SCREENSHOT_LOAD_FAILED_TEXT = "Gambar tidak bisa dimuat. Tautannya mungkin sudah kedaluwarsa.";

/**
 * Hasil `createSignedUrl` -> tautan yang dipakai, atau pesan galat singkat. Bila tautan bertanda tangan gagal
 * dibuat tetapi worker menyimpan tautan cadangan, tautan itu dipakai (bisa sudah kedaluwarsa; gambar yang gagal
 * dimuat ditangani tampilan).
 */
export function signedUrlOutcome(
  res: { data?: { signedUrl?: string | null } | null; error?: { message?: string } | null } | null | undefined,
  fallbackUrl?: string | null,
): { url: string; fallback: boolean } | { error: string } {
  const signed = cleanHttpUrl(res?.data?.signedUrl);
  if (signed && !res?.error) return { url: signed, fallback: false };
  const backup = cleanHttpUrl(fallbackUrl);
  if (backup) return { url: backup, fallback: true };
  const message = res?.error?.message ?? "";
  return { error: /not.?found|404/i.test(message) ? SCREENSHOT_MISSING_TEXT : SCREENSHOT_ERROR_TEXT };
}

/** Nilai satu isian untuk ditampilkan. Isian tanpa nilai dijelaskan lewat jenisnya, bukan dikarang. */
export function fieldValueText(field: AgentFilledField): string {
  if (field.value) return field.value;
  switch (field.kind) {
    case "check":
      return "dicentang";
    case "upload":
      return "berkas diunggah";
    case "select":
      return "dipilih";
    default:
      return "tidak dicatat";
  }
}

/** "23 November 2026, 14.05" untuk waktu percobaan; null bila tanggalnya tidak terbaca. */
export function formatAttemptTime(iso: string | null | undefined, timeZone?: string): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(t));
}

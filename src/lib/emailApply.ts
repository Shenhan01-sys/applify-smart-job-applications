/**
 * emailApply.ts : aturan tombol "Kirim lewat Email" untuk persetujuan yang sudah disetujui, validasi alamat email rekruter, dan penyusun isi permintaan ke antrean.
 *
 * PERAN
 * Sebagian lowongan melamar lewat email, bukan formulir. Setelah pengguna menyetujui draf, panel Email menawarkan tombol kirim; worker lalu mengirim surat lamaran yang SUDAH disetujui lewat Gmail pengguna.
 * File ini memutuskan (1) apakah tombol tampil dan aktif, dan bila mati, kenapa (`getEmailApplyState`); (2) apakah alamat tujuan aman (`validateRecruiterEmail`), dan menggali alamat saran dari teks lowongan
 * (`extractRecruiterEmails`); (3) membentuk isi `POST /api/automation/queue` (`buildEmailApplyRequest`); (4) menerjemahkan galat antrean ke kalimat Indonesia (`describeQueueError`).
 * Seluruh fungsi murni (tanpa efek samping). Komentar lama di bagian atas file berbahasa Inggris dan menjelaskan kontraknya.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/components/EmailApplyPanel.tsx` (panel di halaman Persetujuan), `src/services/emailApplyService.ts` (membangun permintaan dan menyarankan alamat), `src/services/automationApi.ts`,
 *   `src/lib/jobSafety.ts` (menyaring alamat saran).
 * - Kontrak server: `backend/api/routes/automation.ts` dan `backend/services/queue-guard.ts` (backend menguji bahwa persetujuan milik pengguna, berstatus approved, dan belum kedaluwarsa),
 *   lalu `worker/src/handlers/emailApply.ts` yang benar-benar mengirim.
 * - Memakai `describeApiError`, `parseApiError` dari `src/lib/apiErrors.ts` dan `APPROVAL_VALID_TEXT` dari `src/lib/approvalExpiry.ts`.
 * - Tes penjaga: `tests/emailApply.test.ts`, `tests/emailApplyParity.test.ts` (daftar alamat sistem sama dengan backend), `tests/statusLabels.test.ts`, `tests/approvalExpiry.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * `getEmailApplyState` seperti Policy/Gate (`$user->can('sendEmail', $approval)`) yang juga mengembalikan ALASAN penolakan. `validateRecruiterEmail` seperti aturan `email:rfc,dns` yang diperketat. `buildEmailApplyRequest`
 * seperti membuat payload job untuk `dispatch(new SendApplicationEmail(...))`: hanya id persetujuan dan alamat, sisanya diambil server dari tabel `approval_requests`.
 *
 * DAFTAR ISI
 * - `EMAIL_APPLY_JOB_TYPE`, `EMAIL_APPLY_EXPLANATION` : jenis tugas antrean dan teks penjelasan.
 * - `validateRecruiterEmail`, `LOCAL_RE`, `LABEL_RE`      : validasi alamat.
 * - `IGNORED_RECRUITER_*`, `isIgnoredRecruiterEmail`, `extractRecruiterEmails` : saran alamat dari teks lowongan.
 * - `isCvAttachmentFailure`, `EMAIL_CV_RETRY_*`, `canRetryWithCv`, `isEmailApplyActive` : bantuan coba ulang dan status.
 * - `ApprovalLike`, `EmailQueueRow`, `EmailApplyContext`, `EmailApplyBlock`, `EmailApplyState`, `getEmailApplyState` : keputusan tombol.
 * - `EmailApplyRequest`, `buildEmailApplyRequest`, `describeQueueError` : permintaan ke antrean dan galatnya.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa alamat tujuan diperiksa seketat itu?"
 *    Jawab: worker memasang string itu ke header `To:` email apa adanya. Spasi, koma, titik koma, tanda kurung sudut, tanda kutip, atau baris baru bisa menyelipkan penerima atau header lain (header injection),
 *    jadi semuanya ditolak. Hanya satu alamat polos yang diterima.
 * 2. "Kenapa payload tidak berisi `approved`?"
 *    Jawab: server mengisi sendiri dari baris persetujuan dan membuang nilai kiriman klien. Klien tidak boleh menyatakan dirinya sudah disetujui.
 * 3. "Kenapa urutan pengecekan di `getEmailApplyState` penting?"
 *    Jawab: pengecekan dijalankan dari yang paling mendasar (persetujuan ada dan approved, belum kedaluwarsa, ada lowongan, ada surat, belum dipakai, tidak terkunci agen, belum antre, Gmail terhubung, alamat valid);
 *    alasan pertama yang gagal menjadi pesan yang ditampilkan.
 * 4. "Apa yang mencegah email terkirim ganda?"
 *    Jawab: satu persetujuan hanya berlaku untuk satu pengiriman (`used`); bila agen masih terkunci atau belum terkonfirmasi (`agentBlockedReason`), pengiriman email ditahan; tugas yang masih antre juga memblokir.
 */
/**
 * Enabling logic and request building for the "Kirim lewat Email" action on an approved application.
 *
 * Contract (read only, from backend/api/routes/automation.ts + backend/services/queue-guard.ts and
 * worker/src/handlers/emailApply.ts):
 *   POST /api/automation/queue  { job_type: "email_apply", payload: { approval_request_id, apply_email } }
 * The backend fills job_id and application_id from the approval row itself, ignores a client-sent `approved`,
 * verifies that `approval_request_id` belongs to the user, has
 * status "approved" and has not expired (otherwise 403 { code: "approval_required" }), and the worker sends
 * the approved cover letter verbatim through the user's Gmail. One approval is good for one sent
 * submission. The UI only shows the action for an approval that exists and is approved.
 *
 * Plain TypeScript (only one relative import, with its extension), so it runs under `node --test` without a bundler.
 */

// Dua impor relatif dari berkas murni lain (ekstensi `.ts` eksplisit supaya jalan di bawah `node --test`):
// - `describeApiError`, `parseApiError` (apiErrors.ts): mengubah galat panggilan API menjadi pesan Indonesia, dan membaca kode galatnya.
// - `APPROVAL_VALID_TEXT` (approvalExpiry.ts): teks masa berlaku persetujuan ("24 jam"), supaya angkanya tidak diketik ulang.
import { describeApiError, parseApiError } from "./apiErrors.ts";
// APPROVAL_VALID_TEXT = teks masa berlaku persetujuan ("24 jam"), dari approvalExpiry.ts.
import { APPROVAL_VALID_TEXT } from "./approvalExpiry.ts";

/**
 * Nilai `job_type` di tabel antrean `automation_queue` untuk tugas kirim email. Worker memilih penangan berdasarkan nilai ini.
 */
export const EMAIL_APPLY_JOB_TYPE = "email_apply";

/**
 * Teks penjelasan di samping tombol: isi email adalah surat yang sudah disetujui (tidak ditulis ulang AI), dikirim dari Gmail pengguna dengan lampiran CV dan surat PDF, transkrip/portofolio hanya bila diminta lowongan,
 * dan satu persetujuan berlaku untuk satu pengiriman. Operator `+` menyambung string agar tidak satu baris sangat panjang.
 */
/** Shown next to the action: what is sent and under which conditions. */
export const EMAIL_APPLY_EXPLANATION =
  "Isi email adalah surat lamaran yang sudah kamu setujui, dikirim apa adanya tanpa diubah atau ditulis ulang AI. " + // kalimat 1: isi email = surat yang sudah disetujui, tanpa diubah AI
  "Email dikirim dari akun Gmail yang kamu hubungkan, dengan subjek yang dibuat otomatis dan lampiran CV serta surat lamaran (PDF). " + // kalimat 2: dikirim dari Gmail pengguna, subjek otomatis, lampiran CV dan surat
  "Transkrip nilai atau portofolio dilampirkan hanya bila lowongan memintanya dan berkasnya sudah ada di Profil. " + // kalimat 3: transkrip atau portofolio hanya bila diminta lowongan dan ada di Profil
  "Satu persetujuan hanya berlaku untuk satu pengiriman dan hanya selama masa berlakunya."; // kalimat 4: satu persetujuan untuk satu pengiriman dalam masa berlakunya

// ---------------------------------------------------------------------------------------------
// Recruiter email
// ---------------------------------------------------------------------------------------------

/**
 * Hasil validasi alamat: `{ ok: true, email }` atau `{ ok: false, error }`. Union ber-penanda: periksa `ok` dulu supaya TypeScript tahu bidang mana yang ada.
 */
export type EmailCheck = { ok: true; email: string } | { ok: false; error: string };

// Regex bagian sebelum "@": /^[A-Za-z0-9._%+-]{1,64}$/ = 1 sampai 64 karakter huruf, angka, titik, garis bawah, persen, plus, atau strip (batas 64 mengikuti standar email).
// LABEL_RE = satu ruas domain: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/ = diawali dan diakhiri huruf/angka, strip boleh di tengah, panjang paling banyak 63.
const LOCAL_RE = /^[A-Za-z0-9._%+-]{1,64}$/;
const LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/; // pola satu label domain: 1 sampai 63 karakter huruf atau angka, tanda hubung hanya di tengah

/**
 * Memvalidasi SATU alamat email tujuan.
 *
 * Parameter: `raw` (`unknown`). Nilai kembali: `EmailCheck`.
 * Langkah (gagal pada langkah pertama yang tidak lolos):
 * 1. Bukan string atau kosong setelah `trim` -> "wajib diisi". Lebih dari 254 karakter -> terlalu panjang.
 * 2. Regex `/[\s,;<>"'()[\]\\\u0000-\u001f\u007f]/` menolak: spasi/whitespace (`\s`), koma, titik koma, `<`, `>`, tanda kutip ganda dan tunggal, tanda kurung `(` `)`, kurung siku `[` `]`, garis miring terbalik,
 *    dan karakter kontrol (kode 0 sampai 31 dan 127). Ini mencegah penyelipan penerima atau header.
 * 3. `split("@")` harus menghasilkan tepat dua bagian.
 * 4. Bagian lokal: harus lolos `LOCAL_RE`, tidak diawali atau diakhiri titik, tidak memuat `..`.
 * 5. Domain: minimal dua ruas, tiap ruas lolos `LABEL_RE`, dan ruas terakhir (TLD) berupa 2 sampai 63 huruf. `labels.every(...)` = semua elemen harus memenuhi.
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan langkah 2 membuka celah header injection ke Gmail pengguna; memperketat langkah 5 bisa menolak alamat sah.
 */
/**
 * One plain address. The worker puts this string into the `To:` header unchanged, so anything that could add
 * a second recipient or header (space, comma, semicolon, angle brackets, quotes, line breaks) is refused here.
 */
export function validateRecruiterEmail(raw: unknown): EmailCheck {
  // Alamat di-trim (kosong bila bukan teks).
  const email = typeof raw === "string" ? raw.trim() : "";
  // Kosong: wajib diisi.
  if (!email) return { ok: false, error: "Alamat email tujuan wajib diisi." };
  // Lebih dari 254 karakter (batas email): ditolak.
  if (email.length > 254) return { ok: false, error: "Alamat email terlalu panjang." };
  // Tolak spasi, koma, titik koma, tanda kurung, kutip, backslash, dan karakter kontrol: satu alamat saja, mencegah injeksi header email.
  if (/[\s,;<>"'()[\]\\\u0000-\u001f\u007f]/.test(email)) return { ok: false, error: "Isi satu alamat email saja, tanpa spasi atau tanda lain." };
  // Pecah pada "@".
  const parts = email.split("@");
  // Harus tepat satu "@".
  if (parts.length !== 2) return { ok: false, error: "Alamat email harus berbentuk nama@domain.com." };
  // Destructuring: bagian lokal dan domain.
  const [local, domain] = parts;
  // Bagian lokal: pola yang diizinkan, tidak diawali atau diakhiri titik, tanpa dua titik berurutan.
  if (!LOCAL_RE.test(local) || local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return { ok: false, error: "Bagian sebelum @ tidak valid." }; // pesan galat bagian lokal
  }
  // Pecah domain pada titik.
  const labels = domain.split(".");
  // Domain minimal dua label, setiap label sah, dan label terakhir (TLD) 2 sampai 63 huruf.
  if (labels.length < 2 || !labels.every((l) => LABEL_RE.test(l)) || !/^[A-Za-z]{2,63}$/.test(labels[labels.length - 1])) {
    return { ok: false, error: "Domain email tidak valid." }; // pesan galat domain
  }
  // Lolos: alamat dipakai apa adanya.
  return { ok: true, email };
}

// Regex akhiran gambar: /\.(png|jpe?g|gif|svg|webp)$/i. `jpe?g` = "jpg" atau "jpeg". Dipakai membuang kecocokan palsu seperti "icon@2x.png" yang bentuknya mirip alamat email.
const IMAGE_SUFFIX = /\.(png|jpe?g|gif|svg|webp)$/i;

/**
 * Bagian lokal alamat sistem yang bukan rekruter (noreply, support, privacy, dst.). `new Set([...])` = himpunan untuk pencarian cepat (`.has(x)`). Disamakan dengan `backend/services/apply-channel.ts` (P1-07, J5-09);
 * tes `emailApplyParity.test.ts` memeriksa kesamaannya. Kalau diubah: ubah juga di backend.
 */
/** Daftar penolakan alamat email sistem/contoh — disamakan dengan backend/services/apply-channel.ts (P1-07, J5-09). */
export const IGNORED_RECRUITER_LOCAL_PARTS = new Set([
  "noreply", // nama lokal sistem: noreply
  "no-reply", // no-reply
  "donotreply", // donotreply
  "do-not-reply", // do-not-reply
  "mailer-daemon", // mailer-daemon
  "notification", // notification
  "notifications", // notifications
  "support", // support
  "privacy", // privacy
  "security", // security
  "abuse", // abuse
]);

/**
 * Domain contoh/sistem yang diabaikan (example.com, sentry.io, w3.org, dst.). Disamakan dengan backend. `readonly string[]` = array hanya-baca.
 */
export const IGNORED_RECRUITER_DOMAINS: readonly string[] = [
  "example.com", // domain contoh
  "example.org", // domain contoh
  "example.net", // domain contoh
  "sentry.io", // layanan pelacak galat
  "wixpress.com", // layanan hosting situs
  "w3.org", // standar web
  "schema.org", // standar web
];

/**
 * True bila alamat termasuk alamat sistem/contoh. Langkah: pecah `local@domain` (huruf kecil); bila salah satu kosong dianggap diabaikan; bagian lokal ada di `IGNORED_RECRUITER_LOCAL_PARTS`; atau domain sama dengan
 * atau subdomain dari `IGNORED_RECRUITER_DOMAINS` (`domain.endsWith(`.${d}`)`).
 */
function isIgnoredRecruiterEmail(email: string): boolean {
  // Pecah alamat menjadi bagian lokal dan domain.
  const [local, domain] = email.toLowerCase().split("@");
  // Tidak lengkap: abaikan.
  if (!local || !domain) return true;
  // Bagian lokal alamat sistem: abaikan.
  if (IGNORED_RECRUITER_LOCAL_PARTS.has(local)) return true;
  // Domain contoh atau pelacak (termasuk subdomain): abaikan.
  return IGNORED_RECRUITER_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * Menggali alamat email dari teks lowongan sebagai SARAN (tidak pernah diisi otomatis).
 *
 * Parameter: `text` (`unknown`), `max` (batas hasil; bawaan 5). Nilai kembali: array alamat unik dalam urutan kemunculan.
 * Regex `/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g`: bagian lokal, `@`, satu ruas domain, lalu satu atau lebih ruas titik-lalu-ruas; flag `g` = semua kemunculan lewat `text.match`. `?? []` bila tak ada yang cocok.
 * Langkah per kandidat: buang yang berakhiran gambar; buang yang gagal `validateRecruiterEmail`; buang alamat sistem; buang duplikat (kunci huruf kecil dalam `Set`); berhenti setelah `max`.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus penyaringan membuat alamat seperti noreply@... disarankan ke pengguna.
 */
/** Addresses written in a job posting, offered as suggestions (never filled in automatically). */
export function extractRecruiterEmails(text: unknown, max = 5): string[] {
  // Bukan teks atau kosong: tidak ada email.
  if (typeof text !== "string" || !text) return [];
  // Cari semua pola alamat email di teks.
  const found = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g) ?? [];
  // Himpunan alamat yang sudah muncul (huruf kecil).
  const seen = new Set<string>();
  // Wadah hasil.
  const out: string[] = [];
  // Telusuri tiap kandidat.
  for (const candidate of found) {
    // Lewati nama berkas gambar yang mirip email (misalnya ikon@2x.png).
    if (IMAGE_SUFFIX.test(candidate)) continue;
    // Validasi bentuk alamat.
    const c = validateRecruiterEmail(candidate);
    // Tidak valid: lewati.
    if (!c.ok) continue;
    // Alamat sistem atau contoh: lewati.
    if (isIgnoredRecruiterEmail(c.email)) continue;
    // Kunci pembanding huruf kecil.
    const key = c.email.toLowerCase();
    // Sudah ada: lewati.
    if (seen.has(key)) continue;
    // Catat.
    seen.add(key);
    // Simpan.
    out.push(c.email);
    // Berhenti bila sudah mencapai batas `max`.
    if (out.length >= max) break;
  }
  // Kembalikan daftar.
  return out;
}

// ---------------------------------------------------------------------------------------------
// Enabling logic
// ---------------------------------------------------------------------------------------------

/**
 * Bagian baris `approval_requests` yang dibutuhkan: id, status, platform, `expires_at`, `job_id`, `application_id`, `cover_letter`, `resume_url` (tautan CV bertanda tangan dari server, sumber CV yang sama dengan agen formulir).
 */
export interface ApprovalLike {
  id: string; // id persetujuan
  status?: string | null; // status
  /** approval_requests.platform; cadangan bila lowongan tidak punya platform_source. */
  platform?: string | null;
  expires_at?: string | null; // batas waktu
  job_id?: string | null; // id lowongan
  application_id?: string | null; // id lamaran
  cover_letter?: string | null; // surat lamaran
  /** Tautan CV bertanda tangan yang ditulis server saat draf diajukan (sumber CV yang sama dengan agen pengisi formulir). */
  resume_url?: string | null;
}

/**
 * Bagian baris `automation_queue` untuk tugas email: `status` dan `error_message`.
 */
export interface EmailQueueRow {
  status?: string | null; // status tugas antrean
  error_message?: string | null; // pesan galat tugas
}

/**
 * True bila percobaan kirim terakhir gagal karena berkas CV tidak bisa diunduh atau dilampirkan: status `failed` dan pesan galat cocok `/gagal diunduh|gagal dilampirkan|cv_attachment_unavailable/i`.
 * Kalau diubah: bila pesan galat di worker diganti tanpa mengubah regex ini, tombol "coba kirim ulang dengan CV" tidak muncul.
 */
/** True bila percobaan kirim terakhir gagal karena berkas CV pada persetujuan tidak bisa diunduh/dilampirkan. */
export function isCvAttachmentFailure(job?: EmailQueueRow | null): boolean {
  // Hanya tugas yang gagal yang dicek.
  if (job?.status !== "failed") return false;
  // Pesan galat menyebut CV gagal diunduh atau dilampirkan.
  return /gagal diunduh|gagal dilampirkan|cv_attachment_unavailable/i.test(job.error_message ?? "");
}

/**
 * Teks tombol coba ulang yang tetap mewajibkan CV: tidak mengirim `allow_without_cv`, jadi tidak pernah mengirim email tanpa CV (BS-U4-03).
 */
/** Tombol coba ulang yang tetap mewajibkan CV: tidak mengirim `allow_without_cv`, jadi tidak pernah mengirim email tanpa CV (BS-U4-03). */
export const EMAIL_CV_RETRY_LABEL = "Coba kirim ulang (tetap wajib CV)";
// Teks petunjuk kirim ulang dengan CV.
export const EMAIL_CV_RETRY_HINT =
  "Kirim ulang dengan CV yang sama. Bila berkas CV masih gagal diunduh, email tidak dikirim dan kamu bisa mencoba lagi nanti."; // isi petunjuk

/**
 * True bila persetujuan punya CV (`planNoCv` salah) tetapi percobaan terakhir gagal mengunduhnya (gangguan sementara). Ekspresi `!input.planNoCv && input.lastFailedCvDownload`.
 */
/**
 * True bila persetujuan punya CV (`planNoCv` salah) tetapi percobaan terakhir gagal mengunduhnya: gangguan sementara
 * yang cukup diulang. Pengguna tidak perlu dipaksa memilih kirim tanpa CV hanya untuk mencoba lagi.
 */
export function canRetryWithCv(input: { planNoCv: boolean; lastFailedCvDownload: boolean }): boolean {
  // Boleh coba ulang bila rencana tidak tanpa CV dan kegagalan terakhir karena unduh CV.
  return !input.planNoCv && input.lastFailedCvDownload;
}

/**
 * True bila tugas email masih `pending` atau `processing` (halaman Persetujuan perlu polling). Catatan: di `src` tidak ditemukan pemanggilnya selain tes; pengecekan status serupa ditulis langsung di `getEmailApplyState`.
 */
/** True bila tugas email_apply masih menunggu atau sedang diproses worker sehingga /approvals perlu polling. */
export function isEmailApplyActive(job?: EmailQueueRow | null): boolean {
  // Aktif bila tugas antre atau sedang diproses.
  return job?.status === "pending" || job?.status === "processing";
}

/**
 * Konteks keputusan tombol: `now` (untuk tes), `used` (sudah ada log sukses yang memakai persetujuan ini), `job` (baris antrean email terakhir), `gmailConnected` (`null` = status tidak bisa diperiksa),
 * `applyEmail` (yang diketik pengguna), `agentBlockedReason` (agen sebelumnya terkunci atau pengirimannya belum terkonfirmasi: email ditahan untuk mencegah kirim ganda).
 */
export interface EmailApplyContext {
  now?: Date; // waktu acuan
  /** A successful application_logs row already consumed this approval (the worker refuses a second use). */
  used: boolean;
  /** Latest email_apply queue row for this approval, if there is one. */
  job?: EmailQueueRow | null;
  /** null = the status request failed, so it is unknown. */
  gmailConnected: boolean | null;
  /** What the user typed. */
  applyEmail: string;
  /** Locked claim or unverified previous attempt on the agent side: hold email apply to prevent double submission. */
  agentBlockedReason?: "locked_stuck" | "submit_unverified" | null;
}

/**
 * Alasan tombol mati: `expired` (kedaluwarsa), `no_job`, `no_letter`, `used`, `agent_review`, `queued`, `do_not_resend`, `gmail_off`, `gmail_unknown`, `bad_email`.
 */
export type EmailApplyBlock =
  | "expired" // batas: masa berlaku habis
  | "no_job" // batas: tanpa lowongan
  | "no_letter" // batas: surat kosong
  | "used" // batas: sudah dipakai
  | "agent_review" // batas: percobaan agen perlu ditinjau
  | "queued" // batas: sudah di antrean
  | "do_not_resend" // batas: jangan kirim ulang
  | "gmail_off" // batas: Gmail belum terhubung
  | "gmail_unknown" // batas: status Gmail tidak diketahui
  | "bad_email"; // batas: alamat email tidak valid

/**
 * Hasil keputusan: `visible` (tombol tampil), `enabled` (bisa ditekan), `block` (kode alasan), `message` (pesan), `emailError` (galat untuk kolom alamat, hanya bila ada yang diketik).
 */
export interface EmailApplyState {
  /** Show the action at all. Only an approval that exists and is "approved" gets it. */
  visible: boolean;
  /** The button can be pressed. */
  enabled: boolean;
  block?: EmailApplyBlock; // alasan blok bila ada
  /** Why the button is off (or a note when it is on). */
  message?: string;
  /** Inline error for the email field (only when something was typed). */
  emailError?: string;
}

// Keadaan "tombol disembunyikan" yang dipakai bersama (objek konstan).
const HIDDEN: EmailApplyState = { visible: false, enabled: false };

/**
 * Menentukan tampil dan aktifnya tombol "Kirim lewat Email".
 *
 * Parameter: `approval` (boleh null), `ctx` (`EmailApplyContext`). Nilai kembali: `EmailApplyState`.
 * Urutan keputusan (alasan pertama yang gagal menang):
 * 1. Tidak ada persetujuan atau status bukan "approved" -> tombol disembunyikan sepenuhnya.
 * 2. Kedaluwarsa: `expires_at` tidak terbaca (`Number.isFinite`) atau sudah lewat -> `expired`.
 * 3. Tanpa `job_id` -> `no_job`. Tanpa isi surat lamaran -> `no_letter` (email tidak dibuat dari AI).
 * 4. `ctx.used` -> `used` (satu persetujuan satu pengiriman).
 * 5. Agen terkunci atau belum terkonfirmasi -> `agent_review`.
 * 6. Tugas email `pending`/`processing` -> `queued`. Tugas gagal dengan pesan "jangan kirim ulang" -> `do_not_resend`.
 * 7. Gmail belum terhubung -> `gmail_off`; status Gmail tidak diketahui (null) -> `gmail_unknown`.
 * 8. Alamat kosong atau tidak valid -> `bad_email` (galat kolom hanya bila sesuatu sudah diketik).
 * 9. Lolos semua: aktif. Bila tugas sebelumnya gagal, hanya diberi catatan (pengguna boleh mencoba lagi).
 * Fungsi pembantu `off(block, message, extra)` membangun hasil "terlihat tetapi mati"; `...extra` menggabungkan bidang tambahan.
 * Efek samping: tidak ada.
 * Kalau diubah: mengubah urutan mengubah pesan yang tampil; memindahkan pengecekan `used` atau `agent_review` ke bawah dapat membuka jalan email terkirim ganda.
 */
export function getEmailApplyState(approval: ApprovalLike | null | undefined, ctx: EmailApplyContext): EmailApplyState {
  // Tanpa persetujuan atau belum disetujui: tombol disembunyikan.
  if (!approval || approval.status !== "approved") return HIDDEN;

  // Waktu acuan dalam milidetik.
  const now = (ctx.now ?? new Date()).getTime();
  // Batas waktu persetujuan dalam milidetik (NaN bila kosong).
  const expires = approval.expires_at ? new Date(approval.expires_at).getTime() : NaN;
  // Fungsi kecil `off`: susun keadaan tombol mati beserta alasannya.
  const off = (block: EmailApplyBlock, message: string, extra: Partial<EmailApplyState> = {}): EmailApplyState => ({
    visible: true, // tombol tampil
    enabled: false, // tetapi tidak bisa ditekan
    block, // kode alasan
    message, // pesan alasan
    ...extra, // tambahan (misalnya galat kolom email)
  });

  // Masa berlaku habis (atau tanggal tidak valid): tombol mati.
  if (!Number.isFinite(expires) || expires <= now) {
    return off("expired", `Persetujuanmu tetap tercatat, tetapi masa berlakunya (${APPROVAL_VALID_TEXT}) sudah kedaluwarsa, jadi email tidak bisa dikirim dari persetujuan ini. Ajukan draf lagi dari halaman Lowongan untuk mendapat persetujuan baru.`); // pesan: persetujuan tetap tercatat tetapi sudah kedaluwarsa
  }
  // Persetujuan tanpa lowongan: tombol mati.
  if (!approval.job_id) return off("no_job", "Persetujuan ini tidak terhubung ke lowongan, jadi email tidak bisa dikirim.");
  // Surat kosong: tombol mati.
  if (typeof approval.cover_letter !== "string" || approval.cover_letter.trim() === "") {
    return off("no_letter", "Surat lamaran pada persetujuan ini kosong. Email tidak dibuat dari AI, jadi tidak ada yang bisa dikirim."); // pesan: surat kosong
  }
  // Persetujuan sudah dipakai: tombol mati.
  if (ctx.used) return off("used", "Persetujuan ini sudah dipakai untuk satu pengiriman. Satu persetujuan hanya berlaku untuk satu pengiriman.");
  // Percobaan agen terkunci atau belum terkonfirmasi: periksa dulu.
  if (ctx.agentBlockedReason === "locked_stuck" || ctx.agentBlockedReason === "submit_unverified") {
    // Tombol mati dengan alasan agent_review.
    return off(
      "agent_review", // kode alasan
      "Percobaan kirim agen sebelumnya masih terkunci atau belum terkonfirmasi. Cek email dan statusnya di atas sebelum mengirim lewat email agar tidak terkirim ganda." // pesan: cek email dan status sebelum kirim lewat email
    );
  }

  // Tugas email terakhir.
  const job = ctx.job;
  // Masih antre atau diproses: tombol mati.
  if (job && (job.status === "pending" || job.status === "processing")) {
    return off("queued", job.status === "processing" ? "Email sedang diproses agen." : "Email sudah masuk antrean dan menunggu agen."); // pesan: sedang diproses atau sudah di antrean
  }
  // Tugas gagal dan pesannya menyatakan jangan kirim ulang (email mungkin sudah terkirim).
  if (job?.status === "failed" && /jangan kirim ulang/i.test(job.error_message ?? "")) {
    return off("do_not_resend", job.error_message ?? "Email sudah terkirim; jangan kirim ulang."); // pesan: jangan kirim ulang
  }

  // Gmail jelas belum terhubung: tombol mati.
  if (ctx.gmailConnected === false) return off("gmail_off", "Gmail belum terhubung. Hubungkan Gmail dulu agar email bisa dikirim dari akunmu.");
  // Status Gmail tidak diketahui (gagal dicek): tombol mati.
  if (ctx.gmailConnected === null) return off("gmail_unknown", "Status Gmail tidak dapat diperiksa. Muat ulang halaman ini.");

  // Alamat yang diketik pengguna.
  const typed = (ctx.applyEmail ?? "").trim();
  // Validasi alamat.
  const check = validateRecruiterEmail(typed);
  // Tidak valid:
  if (!check.ok) {
    return off("bad_email", typed === "" ? "Isi alamat email rekruter dulu." : check.error, typed === "" ? {} : { emailError: check.error }); // pesan: kosong atau galat validasi; galat kolom hanya bila ada isian
  }

  // On: a failed earlier job is only a note, the user may try again.
  // Percobaan gagal sebelumnya hanya catatan; pengguna boleh mencoba lagi.
  if (job?.status === "failed") {
    return { visible: true, enabled: true, message: `Percobaan sebelumnya gagal: ${job.error_message ?? "tanpa keterangan"}` }; // tombol aktif disertai catatan percobaan sebelumnya
  }
  // Semua syarat terpenuhi: tombol aktif.
  return { visible: true, enabled: true };
}

// ---------------------------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------------------------

/**
 * Bentuk isi `POST /api/automation/queue` untuk email: `job_type` tetap "email_apply" (`typeof EMAIL_APPLY_JOB_TYPE` = tipe nilai konstanta itu), `payload` berisi id persetujuan, alamat, dan opsional `allow_without_cv` yang hanya boleh `true`.
 */
export interface EmailApplyRequest {
  job_type: typeof EMAIL_APPLY_JOB_TYPE; // jenis tugas: selalu email_apply
  payload: { approval_request_id: string; apply_email: string; allow_without_cv?: true }; // isi tugas: id persetujuan, alamat tujuan, dan izin tanpa CV (opsional)
}

/**
 * Menyusun isi permintaan ke antrean.
 *
 * Parameter: `approval`, `applyEmail` (diketik pengguna), `options.allowWithoutCv` (opsional). Nilai kembali: `EmailApplyRequest`, atau `null` bila masukan tidak cukup.
 * Langkah: validasi alamat; bila gagal atau persetujuan tanpa `id`/`job_id` -> null; selain itu payload hanya memuat id persetujuan dan alamat yang sudah dibersihkan, plus `allow_without_cv: true` HANYA bila `allowWithoutCv === true`.
 * Tidak ada kunci `approved` dan tidak ada `job_id` di payload: server mengambilnya dari baris persetujuan.
 * Sintaks: `...(kondisi ? { a: true as const } : {})` = spread objek bersyarat (menambah kunci hanya bila kondisi benar); `as const` membuat tipe `true` literal, bukan `boolean`.
 * Efek samping: tidak ada (pemanggil yang mengirim).
 * Kalau diubah: menambahkan `approved: true` dari klien tidak ada gunanya karena server membuangnya, tetapi menunjukkan salah paham tentang siapa yang menentukan persetujuan.
 */
/**
 * Body of POST /api/automation/queue. Only the approval id and the address: the job and application come from
 * the approval row on the server, and there is no `approved` key on purpose (the server sets it only after it
 * has read that row and drops any value a client sends). Returns null when the input is not enough.
 */
export function buildEmailApplyRequest(approval: ApprovalLike, applyEmail: string, options: { allowWithoutCv?: boolean } = {}): EmailApplyRequest | null {
  // Validasi alamat tujuan.
  const check = validateRecruiterEmail(applyEmail);
  // Tidak valid atau tanpa id persetujuan atau lowongan: tidak ada permintaan (null).
  if (!check.ok || !approval.id || !approval.job_id) return null;
  // Susun permintaan antrean email_apply.
  return {
    job_type: EMAIL_APPLY_JOB_TYPE, // jenis tugas
    payload: { // isi tugas
      approval_request_id: approval.id, // id persetujuan
      apply_email: check.email, // alamat tujuan yang sudah divalidasi
      ...(options.allowWithoutCv === true ? { allow_without_cv: true as const } : {}), // tambahkan allow_without_cv hanya bila pengguna mengonfirmasi (spread kondisional)
    },
  };
}

/**
 * Mengubah galat yang dilempar `apiFetch` menjadi kalimat Indonesia (teks bawaan server tidak pernah ditampilkan).
 *
 * Langkah: bila kode galat `missing_cv_unconfirmed` -> pesan khusus soal CV belum terlampir; selain itu `describeApiError(err, cadangan)`.
 * Efek samping: tidak ada.
 */
/** Turn what apiFetch throws into a message for the user (the server's own text is never shown). */
export function describeQueueError(err: unknown): string {
  // Kode galat missing_cv_unconfirmed: CV belum dilampirkan.
  if (parseApiError(err).code === "missing_cv_unconfirmed") {
    return "CV belum dilampirkan. Unggah CV di Profil atau centang konfirmasi kirim tanpa CV sebelum mengirim."; // pesan: unggah CV atau konfirmasi tanpa CV
  }
  // Selain itu: pesan umum dari describeApiError.
  return describeApiError(
    err, // galat asli
    "Lamaran belum bisa masuk ke antrean. Periksa koneksi internetmu lalu coba kirim ulang. Surat dan persetujuanmu tidak hilang.", // pesan cadangan
  );
}

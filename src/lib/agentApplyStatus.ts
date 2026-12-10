/**
 * agentApplyStatus.ts : menerjemahkan keadaan teknis tugas pengisian formulir menjadi kartu status yang dibaca pengguna: judul (`label`), kalimat penjelas (`hint`), nada (`tone`), dan apakah email layak ditawarkan sebagai cadangan.
 *
 * PERAN
 * Setelah pengguna menekan Setujui, formulir lowongan diisi oleh agen server (worker Playwright) atau Ekstensi Browser, bukan oleh pengguna. Keadaan mereka tersebar di tiga sumber: baris antrean `automation_queue` (status tugas pending, processing, completed, failed), log percobaan
 * `application_logs` (status seperti success, ready, incomplete, submit_unverified, awaiting_login, awaiting_code, ditambah `details` berisi reason dan sebagainya), dan klaim penguncian `approval_submit_claims` (kolom `claim_state`).
 * Satu baris data hasil rakitan (`AgentApplyRow`) dimasukkan ke `describeAgentApply`, yang memutuskan teks dan nada yang tampil. Status antrean "completed" hanya berarti tugasnya selesai, bukan lamaran terkirim; terkirim atau tidak dibaca dari log. Semua fungsi murni:
 * tidak menyentuh database, jaringan, atau tampilan. Waktu sekarang (`now`) dimasukkan sebagai parameter supaya bisa dites.
 *
 * POSISI DI ALUR APPLIFY
 * - Baris data dirakit oleh `src/lib/agentApplyRows.ts` dari kueri Supabase, lalu dibaca di sini.
 * - Dipakai oleh `src/components/AgentApplyStatus.tsx` (kartu status), `AgentQuestions.tsx`, `AgentSecurityCode.tsx`, `AgentManualSubmit.tsx`, `AgentNextSteps.tsx`, `OutcomeActions.tsx`, `LockedClaimBanner.tsx`, dan modul `outcomeActions.ts`, `staleAttempt.ts`, `dashboardUrgent.ts`,
 *   `extensionConsent.ts`, `approvalTabs.ts`, `nextStepsGuide.ts`, `manualSubmit.ts`.
 * - Memakai `statusLabels.ts` (teks status antrean), `agentEvidence.ts` (tipe fakta log), `extensionWaitReason.ts` (alasan ekstensi tertahan), `formQuestions.ts`, `manualSubmit.ts` (`safeJobUrl`), `securityCode.ts`, dan `statusVocabulary.ts`.
 * - Tes penjaga: `tests/agentApplyStatus.test.ts`, `uat016UnverifiedCards.test.ts`, `uat055ElevenLabsCard.test.ts`, `req056WorkerFallback.test.ts`, `accountHandoffUat045.test.ts`, `autoSubmitStopped.test.ts`, `handoffCard.test.ts`, `cycleHardeningV2.test.ts`, `approveOutcome.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip accessor atau presenter di model Laravel, misalnya `getStatusLabelAttribute()`, yang mengubah kombinasi kolom (`status`, `reason`, `claim_state`) menjadi teks tampilan lewat `match(true) { ... }` atau rangkaian `if` berurutan. Urutan pemeriksaan adalah urutan prioritas: kondisi yang lebih atas menang.
 *
 * DAFTAR ISI
 * - Bentuk data: `AgentApplyRow`, `AgentHandoffContext`, `AgentApplyView`, `AgentApplyTone`.
 * - Teks dan konstanta: kelompok `AGENT_*_LABEL` / `AGENT_*_HINT` (terkirim, belum terkonfirmasi, kedaluwarsa, menunggu kode atau login, dst.).
 * - Pembantu kecil: `isExternalOauthUrl`, `handoffLabels`, `describeHandoffReason`, `clip`, pembuat hint, `awaitingLoginState`, `resolveLoginTabUrl`, `loginTabInstruction`.
 * - Keputusan inti: `describeLogOutcome` (dari log), `describeAgentApply` (urutan penuh), `describeSentApproval`, `describeExpiredApproval`, `describeLoadingAgent`, `describeUnreadAgent`.
 * - Keaktifan dan kebasian: `isAgentApplyActive`, `isExtensionJobStale`, `isAgentApplyBusy`, `logIsNewerThanActiveJob`, `canShowQuestions`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Dari mana aplikasi tahu lamaran benar-benar terkirim?"
 *    Jawab: bukan dari status antrean. Log `success` (halaman konfirmasi terdeteksi) menghasilkan "Terkirim"; log `submit_unverified` (tombol kirim ditekan, konfirmasi tidak terlihat) menghasilkan "Perlu dicek"; pernyataan pengguna diberi label sendiri yang menyebut ia bukan bukti dari situs.
 * 2. "Kenapa ada banyak sekali label yang mirip?"
 *    Jawab: tiap alasan berhenti menuntut langkah pengguna yang berbeda (selesaikan CAPTCHA, masukkan kode, lengkapi profil portal, kirim sendiri). Teks tidak menebak hasil yang tidak bisa dibuktikan.
 * 3. "Apa urutan prioritasnya?"
 *    Jawab: klaim dilepas atau ditutup atau terkunci, lalu tidak ada tugas, lalu tugas dilewati, lalu status antrean. Pada status completed, hasil dari log didahulukan, baru "tidak ada isian terisi", baru teks "berhenti sebelum kirim".
 * 4. "Bagaimana ekstensi yang macet dikenali?"
 *    Jawab: tugas ekstensi processing yang denyutnya (heartbeat) lebih tua dari 5 menit dianggap tidak merespons, sehingga kartu memberi tindakan, bukan menunggu selamanya.
 */
// Impor dari statusLabels.ts: teks dan pemeriksa status antrean (`QUEUE_NEEDS_MANUAL_LABEL`, `NO_FIELDS_FILLED_TEXT`, `isQueueNeedsManual`, `isQueueSkipped`, `queueStatusHint`). Ekstensi `.ts` ditulis eksplisit supaya modul bisa dijalankan `node --test`.
import {
  NO_FIELDS_FILLED_TEXT, // teks pengganti bila tidak ada isian yang terisi
  QUEUE_NEEDS_MANUAL_LABEL, // label untuk tugas antrean yang butuh pengguna mengerjakan sendiri
  isQueueNeedsManual, // fungsi: apakah tugas antrean berstatus "butuh manual"
  isQueueSkipped, // fungsi: apakah tugas antrean dilewati
  queueStatusHint, // fungsi: petunjuk teks dari status tugas antrean
} from "./statusLabels.ts"; // asal impor di atas: statusLabels.ts
// Dari agentEvidence.ts: penanda alasan "kirim otomatis berhenti" dan tipe `AgentLogFacts` (fakta terstruktur dari satu baris log; `type` di dalam kurung kurawal = impor tipe saja, hilang saat kompilasi).
import { AUTO_SUBMIT_STOPPED_REASON, type AgentLogFacts } from "./agentEvidence.ts";
// Dari extensionWaitReason.ts: alasan tugas ekstensi tertahan (izin situs belum diberikan, tidak ada ekstensi aktif).
import { describeExtensionWait, type ExtensionWaitReason } from "./extensionWaitReason.ts";
// Dari formQuestions.ts: pertanyaan wajib yang masih harus dijawab pengguna di kartu.
import { questionsToAnswer } from "./formQuestions.ts";
// Dari manualSubmit.ts: hanya mengizinkan alamat http(s) sebagai tautan (menolak `javascript:` dan sejenisnya).
import { safeJobUrl } from "./manualSubmit.ts";
// Dari securityCode.ts: apakah agen sedang menunggu kode keamanan dari email dan berapa detik tersisa.
import { awaitingCodeState } from "./securityCode.ts";
// Dari statusVocabulary.ts: istilah status baku yang dipakai bersama di seluruh layar.
import { STATUS_TERM } from "./statusVocabulary.ts";

// `new Set([...])` = kumpulan nilai unik dengan pencarian cepat lewat `has`. Host-host ini adalah halaman masuk milik pihak ketiga; membukanya langsung tanpa parameter OAuth baru dari halaman lowongan akan ditolak penyedianya.
/** Host penyedia auth/OAuth eksternal yang butuh parameter OAuth baru dari halaman lowongan agar berfungsi. */
const EXTERNAL_OAUTH_HOSTS = new Set(["login.seek.com", "auth.seek.com", "accounts.google.com", "login.microsoftonline.com"]);

/**
 * True bila alamat (setelah dibersihkan `safeJobUrl`) berhost penyedia login eksternal. Langkah: bersihkan alamat; kosong -> false; ambil `hostname` huruf kecil lewat `new URL(...)` di dalam try/catch (alamat rusak melempar galat -> false); cek ke himpunan host.
 * Efek samping: tidak ada.
 */
function isExternalOauthUrl(raw: string | null | undefined): boolean {
  // URL lowongan yang aman (hanya http atau https) lewat safeJobUrl.
  const safe = safeJobUrl(raw);
  // Tidak aman atau kosong: bukan URL login eksternal.
  if (!safe) return false;
  try { // new URL() melempar galat bila teks bukan URL yang valid
    // Cek apakah nama host (huruf kecil) ada di daftar host login eksternal.
    return EXTERNAL_OAUTH_HOSTS.has(new URL(safe).hostname.toLowerCase());
  } catch { // URL tidak valid
    // Anggap bukan URL login eksternal.
    return false;
  }
}

/**
 * Satu baris data status agen untuk satu persetujuan: gabungan kolom antrean (status, job_type, jadwal, heartbeat), fakta log percobaan terbaru (diwarisi dari `AgentLogFacts` lewat `extends`: log_status, reason, questions, awaiting_until, dan seterusnya), serta keadaan klaim penguncian.
 * Semua bidang opsional karena data dari database tidak dijamin lengkap; `AgentApplyRow` dirakit di agentApplyRows.ts. Padanan Laravel: DTO/resource gabungan dari tiga model.
 */
/**
 * Hasil tugas `apply` (agen pengisi formulir) untuk satu persetujuan, dibaca dari automation_queue
 * (payload.approval_request_id) dan log percobaannya (application_logs: status dan details).
 * Kartu persetujuan yang sudah disetujui memakainya agar pengguna melihat apa yang dikerjakan agen sesudah Setujui,
 * bukan hanya tombol email (temuan uji klik 23 November 2026). Status antrean hanya bilang tugasnya
 * selesai; apakah lamaran terkirim dibaca dari log (`log_status`, `submit_check_verdict`, dan seterusnya).
 */
export interface AgentApplyRow extends AgentLogFacts {
  // automation_queue.status: pending, processing, completed, atau failed (nilai lain dibaca apa adanya).
  status?: string | null;
  // automation_queue.error_message: pesan galat tugas; juga dipakai mengenali tugas yang dilewati (`isQueueSkipped`).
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
  claim_channel?: "worker" | "extension" | null; // jalur yang memegang klaim: worker atau extension
  /**
   * Alasan percobaan worker sebelumnya berhenti dan mengalihkan pengisian ke Ekstensi Browser. Hanya ada pada baris
   * yang tugas terbarunya `extension_apply` yang masih aktif: log percobaan worker itu tidak lagi menjadi baris
   * utama, tetapi kartu tetap harus menjelaskan pertanyaan mana yang belum terjawab (agentApplyRows.ts).
   */
  handoff_context?: AgentHandoffContext;
}

/**
 * Konteks pengalihan dari worker ke Ekstensi Browser (alasan berhenti dan label isian yang belum terjawab), supaya kartu tetap bisa menjelaskan pertanyaan yang belum terjawab walau log utama sudah milik tugas ekstensi.
 */
export interface AgentHandoffContext {
  /** details.reason percobaan worker, misalnya google_forms_missing_required. */
  reason: string | null;
  /** details.handoff_reason: google_login | file_upload | captcha | missing_required. */
  handoff_reason: string | null;
  /** Label pertanyaan atau isian wajib yang belum terjawab, apa adanya dari formulir. */
  labels: string[];
}

// Paling banyak 10 label dibawa, supaya kartu tidak kebanjiran daftar panjang.
const MAX_HANDOFF_LABELS = 10;

/**
 * Daftar label isian wajib yang belum terjawab, tanpa duplikat, maksimal 10.
 *
 * Langkah: fungsi kecil `add` (closure: fungsi di dalam fungsi yang mengakses `out`) hanya menerima teks tidak kosong yang belum ada dan selama daftar belum penuh; label dari `remaining_required` dimasukkan dulu, lalu label dari `questions` bila berupa array.
 * Tanda `?.` dan `??` mengamankan data yang null atau hilang. Efek samping: tidak ada.
 */
/** Label isian wajib yang belum terjawab pada log: remaining_required dulu, lalu label pertanyaan. Tanpa duplikat. */
export function handoffLabels(facts: Pick<AgentLogFacts, "remaining_required" | "questions"> | null | undefined): string[] {
  // Daftar label hasil.
  const out: string[] = [];
  // Fungsi kecil `add`: tambah label bila teks tidak kosong, belum ada, dan belum mencapai batas.
  const add = (v: unknown) => {
    // Ubah nilai ke teks yang di-trim; bukan teks menjadi string kosong.
    const t = typeof v === "string" ? v.trim() : "";
    // Tambah hanya bila lolos tiga syarat: tidak kosong, belum ada di daftar (includes), dan jumlahnya masih di bawah batas.
    if (t && !out.includes(t) && out.length < MAX_HANDOFF_LABELS) out.push(t);
  };
  // Tambahkan isian wajib yang tersisa (remaining_required); kosong bila tidak ada.
  for (const l of facts?.remaining_required ?? []) add(l);
  // Bila ada daftar pertanyaan, tambahkan label tiap pertanyaan.
  if (Array.isArray(facts?.questions)) for (const q of facts.questions) add(q?.label);
  // Kembalikan daftar label.
  return out;
}

/**
 * Kalimat alasan agen mengalihkan pengisian ke ekstensi, dari `details.handoff_reason`. `switch/case` = pilih satu cabang menurut nilai; `default` untuk nilai tak dikenal (kalimat umum), jadi alasan baru dari worker tidak membuat layar kosong.
 */
/** Kalimat alasan agen mengalihkan pengisian ke ekstensi, menurut details.handoff_reason. */
export function describeHandoffReason(reason: string | null | undefined): string {
  // Pilih kalimat menurut kode alasan pengalihan ke Ekstensi Browser.
  switch (reason) {
    case "missing_required": // alasan: isian wajib belum terjawab
      return "formulir punya pertanyaan wajib yang belum terjawab"; // kalimat untuk pengguna
    case "file_upload": // alasan: formulir meminta unggah berkas
      return "formulir meminta unggah berkas"; // kalimat untuk pengguna
    case "google_login": // alasan: formulir meminta masuk dengan Google
      return "formulir meminta masuk dengan akun Google"; // kalimat untuk pengguna
    case "captcha": // alasan: halaman menampilkan CAPTCHA
      return "halaman menampilkan CAPTCHA"; // kalimat untuk pengguna
    // STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
    case "worker_failed":
      return "agen server tidak berhasil menyelesaikan formulir"; // kalimat untuk pengguna
    default: // alasan lain yang tidak dikenal
      return "formulir perlu dilanjutkan di Ekstensi Browser"; // kalimat bawaan
  }
}

/**
 * Nada kartu: "waiting" (menunggu), "working" (sedang bekerja), "ready" (terisi, belum terkirim), "sent" (terkirim), "unverified" (perlu dicek), "manual" (butuh tindakan pengguna), "failed" (gagal), "none" (netral). Komponen kartu memetakannya ke warna dan ikon (lihat `TONE` dan `ToneIcon` di AgentApplyStatus.tsx).
 * Tipe gabungan literal: hanya salah satu dari delapan string itu yang sah.
 */
export type AgentApplyTone = "waiting" | "working" | "ready" | "sent" | "unverified" | "manual" | "failed" | "none";

/**
 * Hasil akhir yang digambar kartu: `label` (judul pendek), `hint` (kalimat penjelas dan langkah berikutnya), `tone`, `suggestEmail` (tawarkan jalur email), dan `waitReason` opsional (alasan ekstensi tertahan).
 */
export interface AgentApplyView {
  label: string; // teks status singkat (judul kartu)
  hint: string; // kalimat penjelas untuk pengguna
  tone: AgentApplyTone; // nada tampilan kartu (warna dan ikon)
  /** Agen tidak berhasil (gagal, dilewati, atau tanpa isian): jalur email layak ditawarkan sebagai cadangan. */
  suggestEmail: boolean;
  /** Alasan tugas ekstensi tertahan (izin situs belum diberikan, atau tidak ada ekstensi aktif); kartu memberi hint-nya sorotan. */
  waitReason?: ExtensionWaitReason;
}

// Teks untuk persetujuan yang belum punya tugas pengisian formulir; arahkan ke opsi email bila lowongan memintanya.
export const AGENT_NOT_STARTED_HINT =
  "Persetujuan ini belum punya tugas pengisian formulir oleh agen. Bila lowongan meminta lamaran lewat email, pakai opsi email di bawah."; // kalimat: persetujuan belum punya tugas agen; sarankan opsi email

// Kelompok teks hasil "terkirim". Teks hanya menyatakan yang bisa dibuktikan: halaman konfirmasi terdeteksi, atau pengguna yang menyatakan. Kalimat tentang email konfirmasi hanya saran memeriksa kotak masuk.
export const AGENT_SENT_LABEL = "Terkirim";
export const AGENT_SENT_HINT = "Agen menekan kirim dan halaman konfirmasi terdeteksi."; // kalimat penjelas hasil terkirim
export const AGENT_SENT_EMAIL_NOTE = "Cek juga kotak masuk emailmu: portal lowongan biasanya mengirim email konfirmasi."; // catatan: cek juga kotak masuk email

/**
 * Log success dengan details.manual: pengguna sendiri yang mengirim lamaran di situs lowongan, lalu menandainya di
 * Applify. Agen tidak menekan kirim, jadi tidak ada halaman konfirmasi atau tangkapan layar yang bisa dijadikan bukti.
 */
export const AGENT_MANUAL_SENT_LABEL = "Terkirim (dikirim sendiri)";
// Teks petunjuk untuk lamaran yang ditandai terkirim oleh pengguna sendiri.
export const AGENT_MANUAL_SENT_HINT =
  "Kamu menandai lamaran ini sudah terkirim setelah mengirimnya sendiri di situs lowongan. Agen tidak menekan kirim dan tidak akan mengirimnya lagi. Applify tidak punya bukti dari situs lowongan untuk lamaran ini, jadi cek emailmu atau akunmu di situs itu bila perlu."; // isi petunjuk: pengguna mengirim sendiri; Applify tidak punya bukti dari situs lowongan

/**
 * Log success yang ditulis backend atas pernyataan pengguna sesudah memeriksa email atau portal (details.manual dan
 * details.confirmed_by "user"). Bukan konfirmasi sistem: tidak ada halaman konfirmasi atau tangkapan layar.
 */
export const AGENT_USER_CONFIRMED_LABEL = "Terkirim (dikonfirmasi kamu)";
// Teks petunjuk untuk lamaran yang pengguna konfirmasi terkirim.
export const AGENT_USER_CONFIRMED_HINT =
  "Kamu mengonfirmasi lamaran ini sudah terkirim setelah memeriksa email atau portal lowongan. Ini pernyataanmu, bukan konfirmasi dari situs lowongan, jadi Applify tidak punya bukti pengiriman. Agen tidak akan mengirimnya lagi."; // isi petunjuk: pernyataan pengguna, bukan konfirmasi dari situs lowongan

// Kirim belum terkonfirmasi: tombol kirim sudah ditekan tetapi halaman konfirmasi tidak terlihat. Hint sengaja tidak menebak terkirim atau belum, dan melarang mengajukan ulang tanpa cek supaya lamaran tidak terkirim dua kali.
export const AGENT_UNVERIFIED_LABEL = "Perlu dicek: kirim belum terkonfirmasi";
// Teks petunjuk untuk kirim belum terkonfirmasi.
export const AGENT_UNVERIFIED_HINT =
  "Agen sudah menekan tombol kirim, tetapi halaman konfirmasi tidak terlihat. Lamaranmu mungkin sudah terkirim, mungkin juga belum. Cek kotak masuk emailmu atau akunmu di situs lowongan sebelum melamar lagi. Jangan ajukan ulang tanpa mengecek, supaya lamaran tidak terkirim dua kali."; // isi petunjuk: halaman konfirmasi tidak terlihat; cek email atau akun sebelum melamar lagi

// STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
/**
 * Kirim belum terkonfirmasi karena portal menampilkan verifikasi keamanan (CAPTCHA) sesudah tombol kirim ditekan
 * (`submit_check.verdict` = captcha_blocked, kartu Ajaib Workable). Applify tidak bisa membuktikan lamarannya diterima atau
 * tertahan di verifikasi itu (catatan worker menulis "mungkin sudah terkirim"), jadi kalimatnya tidak menebak. Yang ditambahkan
 * hanya jalan keluarnya: pengguna yang menemukan lamarannya belum terkirim bisa menyelesaikan verifikasinya sendiri di situs.
 */
export const AGENT_UNVERIFIED_CAPTCHA_HINT =
  "Agen sudah menekan tombol kirim, lalu portal menampilkan verifikasi keamanan (CAPTCHA). Lamaranmu bisa saja sudah terkirim, bisa juga tertahan di verifikasi itu, dan Applify tidak bisa memastikannya. Cek kotak masuk emailmu atau akunmu di situs lowongan dulu. Bila belum terkirim, buka formulir lowongan dan kirim sendiri (verifikasinya kamu selesaikan sendiri), atau pilih Belum terkirim, ulangi."; // isi petunjuk: portal menampilkan CAPTCHA sesudah kirim; hasil tidak bisa dipastikan

// Percobaan sebelumnya belum terkonfirmasi, jadi agen sengaja tidak menekan kirim lagi (pengaman dobel kirim); lihat `submit_blocked: "prior_unverified"` di describeLogOutcome.
export const AGENT_PRIOR_UNVERIFIED_LABEL = "Perlu dicek: kirim sebelumnya belum terkonfirmasi";
// Teks petunjuk bila percobaan sebelumnya belum terkonfirmasi.
export const AGENT_PRIOR_UNVERIFIED_HINT =
  "Percobaan kirim sebelumnya belum terkonfirmasi, jadi agen tidak menekan kirim lagi. Cek kotak masuk emailmu atau akunmu di situs lowongan. Bila lamaran belum terkirim, kirim sendiri di situs lowongan."; // isi petunjuk: agen tidak menekan kirim lagi; cek email atau akun

// Formulir menolak pengiriman karena validasi (isian kurang atau salah). Tidak ada lamaran terkirim. Label memakai istilah baku `STATUS_TERM.rejectedByForm`.
export const AGENT_VALIDATION_LABEL = STATUS_TERM.rejectedByForm;
// Teks petunjuk bila formulir menolak karena validasi.
export const AGENT_VALIDATION_HINT =
  "Formulir menolak pengiriman dan menampilkan pesan validasi. Tidak ada lamaran yang terkirim. Lengkapi data profilmu, lalu ajukan lagi."; // isi petunjuk: tidak ada lamaran terkirim; lengkapi profil lalu ajukan lagi

// Isian wajib sebagian belum terisi; label memakai istilah baku `STATUS_TERM.partlyFilled`.
export const AGENT_PARTIAL_LABEL = STATUS_TERM.partlyFilled;

/**
 * Persetujuan yang masa berlakunya habis: agen dan ekstensi tidak akan mengisi atau mengirimnya lagi, jadi pertanyaan,
 * unggahan, dan langkah lama di kartu tidak ada gunanya. Hanya ada satu jalan: ajukan lowongan itu lagi.
 */
export const AGENT_EXPIRED_LABEL = "Persetujuan kedaluwarsa";
// Teks petunjuk bila persetujuan kedaluwarsa.
export const AGENT_EXPIRED_HINT =
  "Masa berlaku persetujuan ini sudah habis, jadi agen dan ekstensi tidak lagi mengisi atau mengirimnya. Pertanyaan dan langkah lama tidak perlu dikerjakan. Bila lowongan ini masih kamu minati, ajukan lagi dari halaman Lowongan."; // isi petunjuk: agen dan ekstensi tidak lagi mengisi atau mengirim; ajukan lagi bila masih berminat
export const AGENT_EXPIRED_ACTION_LABEL = "Ajukan lagi dari Lowongan"; // label tombol untuk mengajukan lagi dari halaman Lowongan

/**
 * Tampilan untuk persetujuan yang kedaluwarsa. Nada "manual" karena satu-satunya jalan adalah mengajukan lowongan itu lagi.
 */
export function describeExpiredApproval(): AgentApplyView {
  // Pandangan siap tampil untuk persetujuan kedaluwarsa: nada "manual", tidak menyarankan email.
  return { label: AGENT_EXPIRED_LABEL, hint: AGENT_EXPIRED_HINT, tone: "manual", suggestEmail: false };
}

// Agen menunggu kode keamanan dari email. Kartu menampilkan kolom kode (AgentSecurityCode.tsx) dengan hitung mundur dari `awaitingCodeState`.
export const AGENT_AWAITING_CODE_LABEL = "Menunggu kode keamanan";
// Teks petunjuk saat agen menunggu kode keamanan.
export const AGENT_AWAITING_CODE_HINT =
  "Situs lowongan mengirim kode ke emailmu. Masukkan kodenya di bawah sebelum waktunya habis."; // isi petunjuk: masukkan kode dari email sebelum waktunya habis

// Ekstensi menunggu pengguna masuk (login) di tab lowongan; batas tunggu 15 menit. Teks dijaga tes: harus menyebut ekstensi lanjut mengisi dan mengirim sesuai persetujuan.
export const AGENT_AWAITING_LOGIN_LABEL = "Menunggu login di tab browser";
// Teks petunjuk saat ekstensi menunggu login.
export const AGENT_AWAITING_LOGIN_HINT =
  "Ekstensi Browser membuka situs lowongan dan menunggu kamu masuk ke akun pelamar (maks. 15 menit). Selesai login, ekstensi lanjut mengisi formulir lalu mengirimnya sesuai persetujuanmu."; // isi petunjuk: ekstensi menunggu pengguna masuk (maksimal 15 menit), lalu melanjutkan

/** Petunjuk saat ekstensi menunggu login: tab-nya dibuka ekstensi di latar belakang, bukan tab baru dari Applify. */
export const LOGIN_TAB_INSTRUCTION =
  "Ekstensi sudah membuka situs lowongan di tab baru dalam grup tab Applify. Pindah ke tab itu, lalu masuk ke akunmu di sana."; // instruksi: pindah ke tab lowongan lalu masuk ke akun

// STATUS UAT-045: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/accountHandoffUat045.test.ts) | E2E BELUM
// Tembok akun portal dibedakan per langkah (REQ-040 Fase 1). Responden tanpa akun Dealls dulu hanya disuruh "masuk ke
// akunmu", padahal portal meminta pembuatan akun baru, lalu meminta profil dilengkapi.
export const AGENT_AWAITING_SIGNUP_LABEL = "Menunggu kamu membuat akun di portal";
export const AGENT_AWAITING_SIGNUP_HINT = // label dan petunjuk menunggu pembuatan akun (baris berikut)
  "Portal lowongan meminta akun baru sebelum lamaran lanjut. Ekstensi sudah menyorot kolom password di tab lowongan. Ketik password sendiri di sana (Applify tidak pernah mengetik atau menyimpan password), lalu tekan tombol daftar di halaman itu. Ekstensi melanjutkan isian di tab yang sama (maks. 15 menit)."; // isi petunjuk: portal meminta akun baru; password diketik pengguna sendiri, tidak pernah oleh Applify
// Instruksi tab untuk kasus pembuatan akun.
export const SIGNUP_TAB_INSTRUCTION =
  "Pindah ke tab lowongan dalam grup tab Applify. Ketik password sendiri di kolom yang disorot, lalu tekan tombol daftar di halaman itu."; // instruksi: ketik password sendiri lalu tekan tombol daftar
// Label untuk kasus portal meminta profil dilengkapi.
export const AGENT_AWAITING_PROFILE_LABEL = "Portal meminta profil dilengkapi";
// Teks petunjuk untuk kasus portal meminta profil dilengkapi.
export const AGENT_AWAITING_PROFILE_HINT =
  "Sesudah akun dibuat, portal meminta profilmu dilengkapi (misalnya nomor WhatsApp, pengalaman, pendidikan) sebelum lamaran lanjut. Lengkapi sendiri di tab lowongan lalu kembali ke halaman lowongan; ekstensi melanjutkan isian di tab yang sama (maks. 15 menit). Pengisian profil portal secara otomatis belum tersedia."; // isi petunjuk: lengkapi profil di tab lowongan; ekstensi melanjutkan sesudahnya
// Instruksi tab untuk kasus profil.
export const PROFILE_TAB_INSTRUCTION =
  "Pindah ke tab lowongan dalam grup tab Applify, lengkapi profil yang diminta portal, lalu buka lagi halaman lowongannya."; // instruksi: lengkapi profil yang diminta portal lalu buka lagi halaman lowongan
// Label untuk kasus tab berpindah dari halaman lowongan.
export const AGENT_OFF_JOB_PAGE_LABEL = "Tab berpindah dari halaman lowongan";
// Teks petunjuk untuk kasus tab berpindah.
export const AGENT_OFF_JOB_PAGE_HINT =
  "Ekstensi menemukan tab berada di beranda portal, bukan di halaman lowongan, dan berhenti tanpa mengisi atau mengirim apa pun. Buka lagi halaman lowongannya, lalu jalankan ulang dari Applify."; // isi petunjuk: ekstensi berhenti tanpa mengisi atau mengirim; buka lagi halaman lowongan

/**
 * Petunjuk kotak kuning sesuai langkah akun yang diminta portal: `signup` (buat akun), `profile` (lengkapi profil), selain itu masuk (login). Nilai tak dikenal jatuh ke petunjuk login.
 */
/** Petunjuk kotak kuning saat ekstensi menunggu pengguna di tab lowongan, sesuai langkah akun yang diminta portal. */
export function loginTabInstruction(kind: string | null | undefined): string {
  // Jenis "signup": instruksi pembuatan akun.
  if (kind === "signup") return SIGNUP_TAB_INSTRUCTION;
  // Jenis "profile": instruksi melengkapi profil.
  if (kind === "profile") return PROFILE_TAB_INSTRUCTION;
  // Selain itu: instruksi login biasa.
  return LOGIN_TAB_INSTRUCTION;
}
// Teks tombol cadangan bila tab yang dibuka ekstensi tidak ketemu; pengguna bisa membuka halaman lowongan sendiri.
export const OPEN_JOB_PAGE_HINT = "Tab itu tidak ketemu? Buka halaman lowongannya sendiri:";
export const OPEN_JOB_PAGE_LABEL = "Buka halaman lowongan"; // label tautan cadangan ke halaman lowongan

// Batas waktu tunggu login (15 menit) habis. Nadanya "manual": pengguna masuk ke akunnya lalu menjalankan ulang.
export const AGENT_LOGIN_TIMEOUT_LABEL = "Batas waktu login habis (belum terkirim)";
// Teks petunjuk bila batas waktu login habis.
export const AGENT_LOGIN_TIMEOUT_HINT =
  "Ekstensi Browser menunggu selama 15 menit tanpa login selesai. Masuk ke akunmu di situs lowongan lalu jalankan ulang."; // isi petunjuk: ekstensi menunggu 15 menit tanpa login selesai

/**
 * Apakah agen masih menunggu login pengguna.
 *
 * Langkah: tanpa baris atau log bukan `awaiting_login` -> tidak menunggu; bila status antrean sudah bukan pending/processing -> tidak menunggu (tugas sudah berakhir); tanpa `awaiting_until` -> menunggu tanpa batas diketahui; tanggal tidak terbaca (`Date.parse` menghasilkan NaN) -> menunggu tanpa batas; selain itu menunggu selama batasnya belum lewat.
 * Nilai kembali: `{ waiting, untilMs }`. Parameter `now` bisa diisi tes. Efek samping: tidak ada.
 */
export function awaitingLoginState(row: AgentApplyRow | null | undefined, now: number = Date.now()): { waiting: boolean; untilMs: number | null } {
  // Bukan log awaiting_login: tidak sedang menunggu.
  if (!row || row.log_status !== "awaiting_login") return { waiting: false, untilMs: null };
  // Tugas sudah selesai atau gagal (status bukan pending atau processing): tidak menunggu lagi.
  if (row.status && row.status !== "pending" && row.status !== "processing") return { waiting: false, untilMs: null };
  // Tanpa batas waktu: tetap menunggu tanpa batas yang diketahui.
  if (!row.awaiting_until) return { waiting: true, untilMs: null };
  // Ubah batas waktu menjadi milidetik.
  const ms = Date.parse(row.awaiting_until);
  // Batas waktu tidak valid: tetap dianggap menunggu.
  if (Number.isNaN(ms)) return { waiting: true, untilMs: null };
  // Menunggu hanya bila batas waktu belum lewat (ms lebih besar dari now); kembalikan juga batasnya.
  return { waiting: ms > now, untilMs: ms };
}

/**
 * Memilih tautan tombol cadangan "Buka halaman lowongan".
 *
 * Langkah: bersihkan `login_url` dan alamat lowongan dengan `safeJobUrl`; bila login_url berada di host OAuth eksternal, utamakan halaman lowongan asal (sebab membuka URL OAuth tanpa state/nonce baru gagal di penyedia), dengan cadangan login_url; selain itu login_url, lalu alamat lowongan, lalu null.
 * Operator `??` memilih nilai berikutnya hanya bila yang sebelumnya null atau undefined.
 */
/**
 * Tautan aman untuk tombol cadangan "Buka halaman lowongan". Bila login_url berada di host OAuth eksternal (mis. login.seek.com),
 * utamakan halaman lowongan asal (`jobUrl`) karena membuka URL OAuth tanpa state/nonce baru akan gagal di provider.
 */
export function resolveLoginTabUrl(row: AgentApplyRow | null | undefined, jobUrl?: string | null): string | null {
  // URL login dari log (hanya yang aman).
  const safeLogin = safeJobUrl(row?.login_url);
  // URL lowongan cadangan (hanya yang aman).
  const safeFallback = safeJobUrl(jobUrl);
  // Bila URL login mengarah ke penyedia login eksternal (Google, Microsoft, SEEK):
  if (safeLogin && isExternalOauthUrl(safeLogin)) {
    // Pakai URL lowongan bila ada; bila tidak, tetap URL login.
    return safeFallback ?? safeLogin;
  }
  // Selain itu: URL login, lalu URL lowongan, lalu null.
  return safeLogin ?? safeFallback ?? null;
}

// Keputusan 26 November 2026: situs yang meminta kode keamanan dan kodenya tidak sampai ke agen disebut "Perlu dicek", bukan sekadar "belum terkirim". Kode ditolak tiga kali memakai label terpisah (`code_rejected`).
// Keputusan Hans 26 November 2026: situs yang meminta kode keamanan berarti "Perlu dicek", bukan sekadar "belum terkirim"
// (lib/needsCheck.ts). Pelamar bisa membuka email, memasukkan kode di halaman situs lowongan, lalu mengirim sendiri.
export const AGENT_CODE_TIMEOUT_LABEL = "Perlu dicek: kode tidak dimasukkan";
// Teks petunjuk bila kode keamanan tidak dimasukkan.
export const AGENT_CODE_TIMEOUT_HINT =
  "Situs lowongan mengirim kode keamanan ke emailmu dan kodenya tidak sampai ke agen. Buka email, masukkan kode di halaman situs lowongan lalu kirim sendiri, atau jalankan agen lagi untuk meminta kode baru."; // isi petunjuk: kode tidak sampai ke agen; masukkan kode di situs lowongan atau jalankan agen lagi
/** Worker menulis reason "code_rejected" sesudah 3 kode tidak diterima situs lowongan. */
export const AGENT_CODE_REJECTED_LABEL = "Perlu dicek: kode ditolak";
// Teks petunjuk bila kode ditolak.
export const AGENT_CODE_REJECTED_HINT =
  "Situs lowongan tidak menerima kode yang dimasukkan ke agen. Buka email untuk kode terbaru, masukkan di halaman situs lowongan lalu kirim sendiri, atau jalankan agen lagi untuk meminta kode baru."; // isi petunjuk: situs tidak menerima kode; ambil kode terbaru dari email

// Label Google Form dengan pertanyaan wajib tanpa jawaban (reason `google_forms_missing_required`). Hint-nya menyebut pertanyaan yang kosong apa adanya lewat `googleFormsMissingHint`.
/**
 * Worker berhenti di Google Form karena ada pertanyaan wajib tanpa jawaban dan mengalihkannya ke Ekstensi Browser
 * (reason google_forms_missing_required). Alasannya bukan situs yang belum diizinkan kirim otomatis: teks ini menyebut
 * pertanyaan yang kosong apa adanya, supaya pengguna tahu apa yang harus dijawab.
 */
export const GOOGLE_FORMS_MISSING_LABEL = "Formulir punya pertanyaan wajib yang belum terjawab";

// Kirim otomatis ekstensi berhenti sebelum klik; teks alasan dari ekstensi dipakai apa adanya, dengan kalimat cadangan di bawah bila kosong.
/**
 * Ekstensi mengisi formulir sampai siap tetapi kirim otomatisnya berhenti sebelum klik, dan ia menyebut alasannya
 * (log ready dengan reason auto_submit_stopped). Teks dari ekstensi dipakai apa adanya; tanpa teks, kalimat umum.
 */
export const AGENT_AUTO_SUBMIT_STOPPED_LABEL = "Terisi, kirim otomatis berhenti";
export const AGENT_AUTO_SUBMIT_STOPPED_FALLBACK = "Ekstensi Browser tidak mengeklik kirim sendiri."; // kalimat cadangan bila ekstensi tidak memberi pesan
/**
 * Hint "kirim otomatis berhenti". Langkah: ambil `message` bila berupa teks tidak kosong (setelah `trim`), kalau tidak pakai kalimat cadangan; tambahkan titik bila belum berakhir tanda baca (regex `/[.!?]$/`: salah satu dari . ! ? di akhir teks); rangkai dengan petunjuk periksa formulir lalu klik Kirim Sekarang atau Sudah terkirim.
 * Template string memakai backtick dan `${...}`. Efek samping: tidak ada.
 */
export function autoSubmitStoppedHint(message: string | null | undefined): string {
  // Teks alasan dari pesan ekstensi (di-trim); bila kosong pakai kalimat cadangan.
  const text = typeof message === "string" && message.trim() ? message.trim() : AGENT_AUTO_SUBMIT_STOPPED_FALLBACK;
  // Pastikan alasan diakhiri tanda baca; bila belum, tambahkan titik.
  const reason = /[.!?]$/.test(text) ? text : `${text}.`;
  // UAT 2 Des 2026: "atau tekan Coba lagi" menunjuk tombol yang tidak ada saat kartu menampilkan pertanyaan. Pengguna yang
  // mengirim sendiri di situs lowongan perlu diarahkan ke Sudah terkirim.
  return `Formulir sudah terisi, tetapi lamaran belum terkirim. ${reason} Periksa formulirnya di tab lowongan lalu klik Kirim Sekarang di panel ekstensi. Bila kamu mengirimnya sendiri di situs lowongan, tekan Sudah terkirim.`;
}

// Batas tampilan daftar label di hint: paling banyak 3 label, tiap label dipotong 70 karakter; sisanya diringkas "dan N lain".
const MAX_HINT_LABELS = 3;
const MAX_HINT_LABEL_LENGTH = 70; // panjang maksimal tiap label di petunjuk: 70 karakter

/**
 * Memotong label panjang: bila lebih dari `max`, ambil `max - 1` karakter, buang spasi ekor (`trimEnd`), tambah "…". Label pendek dikembalikan apa adanya.
 */
function clip(label: string, max: number): string {
  // Rapikan label: buang spasi di tepi.
  const text = label.trim();
  // Bila label lebih panjang dari batas: potong, buang spasi akhir, tambah "…"; selain itu pakai apa adanya.
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Kalimat hint untuk Google Form: daftar paling banyak 3 label dipisah "; ", ditambah "dan N pertanyaan lain" bila lebih; tanpa label, daftar dihilangkan. Selalu menyatakan lamaran belum terkirim.
 */
function googleFormsMissingHint(labels: readonly string[]): string {
  // Ambil paling banyak 3 label pertama, potong tiap label, lalu gabung dengan "; ".
  const shown = labels.slice(0, MAX_HINT_LABELS).map((l) => clip(l, MAX_HINT_LABEL_LENGTH)).join("; ");
  // Jumlah label yang tidak ikut ditampilkan.
  const more = labels.length - MAX_HINT_LABELS;
  // Bila ada label: ": a; b; c" ditambah "; dan N pertanyaan lain" bila masih ada sisa; bila tidak ada label: string kosong.
  const list = labels.length > 0 ? `: ${shown}${more > 0 ? `; dan ${more} pertanyaan lain` : ""}` : "";
  return `Agen berhenti sebelum kirim karena formulir punya pertanyaan wajib yang belum terjawab${list}. Lamaran belum terkirim. Jawab pertanyaannya di halaman Persetujuan, atau lanjutkan di Ekstensi Browser lalu kirim sendiri.`; // kalimat petunjuk: agen berhenti karena pertanyaan wajib belum terjawab; lamaran belum terkirim
}

/**
 * Hint untuk isian wajib yang belum terisi pada log ekstensi: menyaring label berupa teks tidak kosong (`filter`), tampilkan paling banyak 3, dan arahkan menjawab di kartu atau melengkapi di tab lowongan.
 */
function extensionPartialHint(remaining: readonly string[] | undefined): string {
  // Saring daftar: hanya elemen berupa teks yang tidak kosong.
  const list = (remaining ?? []).filter((l) => typeof l === "string" && l.trim());
  // Ambil 3 pertama, potong, gabung dengan "; ".
  const shown = list.slice(0, MAX_HINT_LABELS).map((l) => clip(l, MAX_HINT_LABEL_LENGTH)).join("; ");
  // Jumlah isian yang tidak ikut ditampilkan.
  const more = list.length - MAX_HINT_LABELS;
  return `Isian wajib yang belum terisi: ${shown}${more > 0 ? `; dan ${more} isian lain` : ""}. Jawab di kartu ini bila tersedia, atau lengkapi langsung di tab lowongan sebelum menekan kirim.`; // kalimat petunjuk: daftar isian wajib yang belum terisi dan cara melengkapinya
}
/**
 * Hint untuk isian wajib yang kosong pada log worker. Tanpa daftar label: kalimat umum. Dengan daftar: label (maks. 3) dan arahan melengkapi data di Profil Saya atau Pengaturan Agen lalu mengajukan lagi.
 */
function partialHint(remaining: readonly string[] | undefined): string {
  // Saring daftar: hanya elemen berupa teks yang tidak kosong.
  const list = (remaining ?? []).filter((l) => typeof l === "string" && l.trim());
  // Daftar kosong:
  if (list.length === 0) {
    return "Agen hanya mengisi sebagian formulir, dan masih ada isian wajib yang kosong. Lamaran belum terkirim. Lengkapi datanya di Profil Saya atau Pengaturan Agen, lalu ajukan lagi."; // kalimat umum tanpa nama isian
  }
  // Ambil 3 pertama, potong, gabung dengan "; ".
  const shown = list.slice(0, MAX_HINT_LABELS).map((l) => clip(l, MAX_HINT_LABEL_LENGTH)).join("; ");
  // Jumlah isian yang tidak ikut ditampilkan.
  const more = list.length - MAX_HINT_LABELS;
  return `Isian wajib yang belum terisi: ${shown}${more > 0 ? `; dan ${more} isian lain` : ""}. Lamaran belum terkirim. Lengkapi datanya di Profil Saya atau Pengaturan Agen, lalu ajukan lagi.`; // kalimat petunjuk: daftar isian wajib yang kosong, lengkapi di Profil atau Pengaturan Agen lalu ajukan lagi
}

/**
 * Langkah menuju ekstensi untuk hint pengalihan. Nilai kembali: kalimat awal hint, "Jawab pertanyaan di bawah, lalu lanjutkan di Ekstensi Browser" bila masih ada pertanyaan (`questionsToAnswer` tidak kosong), kalau tidak "Klik Lanjutkan di ekstensi di bawah".
 * Kalau diubah: menunjuk tombol yang tidak terlihat membuat pengguna bingung.
 */
/**
 * Langkah menuju ekstensi untuk hint pengalihan. Tombol "Lanjutkan di ekstensi" disembunyikan selama kartu menampilkan
 * formulir pertanyaan (outcomeActions.ts, hasOwnForm), jadi bila masih ada pertanyaan yang harus dijawab, hint menyuruh
 * menjawabnya dulu dan tidak menunjuk tombol yang tidak terlihat. Pertanyaan dibaca dari fakta percobaan itu sendiri
 * (`questions` dan `log_status`), aturan yang sama dengan formulir pertanyaannya (questionsToAnswer).
 */
function continueInExtensionStep(facts: AgentLogFacts): string {
  return questionsToAnswer(facts).length > 0 ? "Jawab pertanyaan di bawah, lalu lanjutkan di Ekstensi Browser" : "Klik Lanjutkan di ekstensi di bawah"; // bila ada pertanyaan yang harus dijawab: suruh jawab dulu; selain itu cukup klik Lanjutkan di ekstensi
}

// REQ-056: agen server gagal menyelesaikan formulir yang sudah disetujui. Dua keadaan: dialihkan otomatis ke ekstensi yang tersambung, atau ekstensi tidak tersambung sehingga pengguna diarahkan membuka browser ber-ekstensi atau mengisi sendiri.
// STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
export const AGENT_WORKER_FAILED_HANDOFF_LABEL = "Dialihkan otomatis ke Ekstensi Browser";
// Teks petunjuk bila agen server gagal dan formulir dialihkan otomatis ke ekstensi.
export const AGENT_WORKER_FAILED_HANDOFF_HINT =
  "Agen server tidak berhasil menyelesaikan formulir, jadi lamaran yang sudah kamu setujui dilanjutkan otomatis di Ekstensi Browser yang sedang tersambung. Biarkan browser tetap terbuka; tidak perlu klik apa pun."; // isi petunjuk: biarkan browser tetap terbuka
export const AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL = "Agen server gagal, Ekstensi Browser belum tersambung"; // label: agen server gagal dan ekstensi belum tersambung
// Teks petunjuk bila agen server gagal dan ekstensi tidak tersambung.
export const AGENT_WORKER_FAILED_NOT_CONNECTED_HINT =
  "Agen server tidak berhasil menyelesaikan formulir, dan Ekstensi Browser kamu tidak terlihat tersambung, jadi lamaran belum terkirim. Buka browser dengan Ekstensi Applify lalu klik Lanjutkan di ekstensi, atau isi sendiri di halaman lowongan lalu tekan Sudah terkirim."; // isi petunjuk: buka browser berekstensi Applify lalu lanjutkan

// Tiga teks CAPTCHA: (1) agen server tertahan dan tugas ekstensi tidak diantre, (2) ekstensi sendiri tertahan CAPTCHA (di bawah), (3) tertahan tetapi dialihkan ke ekstensi (inline di describeLogOutcome).
/**
 * CAPTCHA menahan agen dan tugas ekstensi tidak diantre (worker hanya menandai `extension_handoff` bila tugasnya benar-benar
 * masuk antrean). Tidak ada tab ekstensi yang menunggu, jadi kalimat ini menyebut dua jalan yang selalu bisa ditempuh. Kartu
 * menyediakan Buka formulir lowongan, Lanjutkan di ekstensi (bila situsnya didukung), Sudah terkirim, dan Tutup (outcomeActions.ts).
 */
export const CAPTCHA_NOT_QUEUED_HINT =
  "Agen berhenti karena halaman menampilkan tantangan anti-bot, dan lamaran belum terkirim. Buka lowongan di browser kamu dan lamar lewat Ekstensi Browser Applify, atau kirim sendiri di situsnya lalu tekan Sudah terkirim."; // isi petunjuk: agen berhenti karena anti-bot; lamar lewat ekstensi atau kirim sendiri

/**
 * CAPTCHA atau verifikasi Cloudflare menahan Ekstensi Browser (log ekstensi, reason captcha_blocked). Tab lowongan dibuka
 * ekstensi sendiri, jadi pengguna tidak perlu melamar lewat ekstensi lagi: cukup menyelesaikan verifikasinya di tab itu
 * (UAT 2 Desember 2026, Workable). Kartu menyediakan Sudah terkirim bila pengguna mengirim sendiri (outcomeActions.ts).
 */
export const CAPTCHA_EXTENSION_HINT =
  "Portal memasang verifikasi manusia (misalnya Cloudflare) dan lamaran belum terkirim. Selesaikan verifikasinya di tab lowongan yang terbuka, lalu klik Kirim Sekarang di panel ekstensi. Bila kamu mengirim sendiri, tekan Sudah terkirim."; // isi petunjuk: selesaikan verifikasi di tab lowongan lalu klik Kirim Sekarang

/**
 * Hasil percobaan agen menurut log, bila log lebih spesifik daripada "formulir diisi, berhenti sebelum kirim". Nilai kembali: `AgentApplyView` atau null (log tidak punya hasil khusus; pemanggil memakai teks bawaan).
 *
 * Langkah (urutan prioritas):
 * 1. Ambil `log_status` sebagai `status`, `reason`, dan `submit_blocked` sebagai `blocked` (destrukturisasi dengan penggantian nama `{ a: b }`).
 * 2. Worker gagal dan dialihkan (REQ-056): "tidak tersambung" atau "dialihkan otomatis".
 * 3. `success`: dikonfirmasi pengguna, ditandai manual, atau terkirim sungguhan (halaman konfirmasi terdeteksi, boleh memuat kutipan tulisan di halaman itu).
 * 4. `submit_unverified`: perlu dicek (hint khusus bila verifikasi CAPTCHA).
 * 5. `incomplete`: tiap `reason` (auth_required, profile_incomplete, captcha_blocked, ai_prohibited, already_applied, login_timeout, closed_posting, page_mismatch, external_redirect, file_upload_required, google_forms_missing_required), lalu pengalihan ke ekstensi, lalu isian sebagian.
 * 6. `ready`: kirim otomatis berhenti, kode tidak dimasukkan atau ditolak, percobaan sebelumnya belum terkonfirmasi, isian wajib tersisa.
 * Dasarnya kolom terstruktur, bukan pencocokan teks pesan. Efek samping: tidak ada.
 * Kalau diubah: urutan bukan kosmetik; memindah satu cabang ke atas dapat menutupi cabang lain.
 */
/**
 * Hasil percobaan agen menurut log, bila log menjelaskan sesuatu yang lebih spesifik daripada "formulir
 * diisi, berhenti sebelum kirim". null berarti log tidak punya hasil khusus (log lama, atau berhenti karena
 * pengiriman otomatis belum diizinkan). Dasarnya kolom terstruktur (status, reason, submit_blocked), bukan
 * pencocokan teks pesan. Dipakai kartu Persetujuan dan jendela detail Lamaran Saya.
 */
export function describeLogOutcome(facts: AgentLogFacts | null | undefined): AgentApplyView | null {
  if (!facts) return null; // tanpa fakta log: tidak ada pandangan (null)
  // Destrukturisasi dengan alias: `log_status` jadi variabel `status`, `submit_blocked` jadi `blocked`.
  const { log_status: status, reason, submit_blocked: blocked } = facts;
  // STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
  // Agen server gagal menyelesaikan formulir yang sudah disetujui (REQ-056). Dialihkan otomatis ke ekstensi bila tersambung; bila tidak,
  // kartu menjelaskan dan tetap menawarkan Lanjutkan di ekstensi dan Sudah terkirim (tanpa status buntu).
  if ((status === "incomplete" || status === "ready") && facts.handoff_reason === "worker_failed") {
    // Pengalihan ke ekstensi dilewati karena ekstensi tidak tersambung.
    if (facts.handoff_skipped === "extension_not_connected") {
      return {
        label: AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL, // judul kartu
        hint: AGENT_WORKER_FAILED_NOT_CONNECTED_HINT, // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Formulir sudah dialihkan otomatis ke ekstensi (extension_handoff).
    if (facts.extension_handoff === true) {
      return { label: AGENT_WORKER_FAILED_HANDOFF_LABEL, hint: AGENT_WORKER_FAILED_HANDOFF_HINT, tone: "waiting", suggestEmail: false }; // pandangan: dialihkan ke ekstensi, nada menunggu
    }
  }
  // Terkirim menurut pernyataan pengguna (ditulis backend setelah pengguna memeriksa email atau portal). Dicek sebelum "ditandai manual" karena lebih spesifik. Bukan konfirmasi sistem, jadi labelnya jujur soal itu.
  if (status === "success" && facts.manual === true && facts.confirmed_by === "user") {
    return { label: AGENT_USER_CONFIRMED_LABEL, hint: AGENT_USER_CONFIRMED_HINT, tone: "sent", suggestEmail: false }; // pandangan: terkirim, dikonfirmasi pengguna sendiri
  }
  // Log lama: pengguna menandai sendiri sudah terkirim; agen tidak menekan kirim, jadi tidak ada bukti dari situs.
  if (status === "success" && facts.manual === true) {
    return { label: AGENT_MANUAL_SENT_LABEL, hint: AGENT_MANUAL_SENT_HINT, tone: "sent", suggestEmail: false }; // pandangan: terkirim, ditandai pengguna sendiri
  }
  // Terkirim sungguhan menurut agen: tombol kirim ditekan dan halaman konfirmasi terdeteksi. Kutipan tulisan halaman (bila ada) ditambahkan ke hint.
  if (status === "success") {
    const phrase = facts.confirmation_phrase?.trim(); // frasa konfirmasi dari halaman situs (bila ada), di-trim
    const parts = [AGENT_SENT_HINT]; // mulai dari kalimat utama
    if (phrase) parts.push(`Tulisan di halaman itu: "${phrase}".`); // bila ada frasa, tambahkan kutipan tulisan di halaman konfirmasi
    parts.push(AGENT_SENT_EMAIL_NOTE); // tambahkan catatan agar mengecek email
    return { label: AGENT_SENT_LABEL, hint: parts.join(" "), tone: "sent", suggestEmail: false }; // pandangan: terkirim menurut agen; kalimat digabung dengan spasi
  }
  // Tombol kirim ditekan tetapi konfirmasi tidak terlihat. Bila penyebabnya verifikasi CAPTCHA (`submit_check_verdict` = captcha_blocked) dipakai hint yang menyebut jalan keluarnya.
  if (status === "submit_unverified") {
    const hint = facts.submit_check_verdict === "captcha_blocked" ? AGENT_UNVERIFIED_CAPTCHA_HINT : AGENT_UNVERIFIED_HINT; // hint khusus bila terhalang CAPTCHA; selain itu hint umum
    return { label: AGENT_UNVERIFIED_LABEL, hint, tone: "unverified", suggestEmail: false }; // pandangan: kirim belum terkonfirmasi
  }
  // Formulir menolak pengiriman dengan pesan validasi: tidak ada lamaran terkirim; email ditawarkan sebagai cadangan.
  if (status === "incomplete" && (reason === "validation_failed" || facts.submit_check_verdict === "validation_error")) {
    return { label: AGENT_VALIDATION_LABEL, hint: AGENT_VALIDATION_HINT, tone: "manual", suggestEmail: true }; // pandangan: validasi formulir gagal; sarankan jalur email
  }
  // Percobaan berhenti sebelum kirim. Tiap `reason` di bawah punya teks sendiri karena langkah pengguna berbeda; urutan cabang = urutan prioritas.
  if (status === "incomplete") {
    // Portal mewajibkan akun pelamar. Teks dibedakan: ekstensi membuka tab di grup tab Applify (langkah buat akun atau masuk), sedangkan agen server menyuruh membuka lowongan di browser sendiri lalu menjalankan ekstensi.
    if (reason === "auth_required") {
      // Log ekstensi: tab lowongan sudah terbuka di grup tab Applify, jadi "buka di Chrome lalu jalankan ekstensi" menyesatkan.
      if (facts.channel === "extension" && facts.handoff_kind === "signup") {
        return { label: "Portal meminta akun baru", hint: `${SIGNUP_TAB_INSTRUCTION} Sesudah itu jalankan ulang dari Applify.`, tone: "manual", suggestEmail: false }; // pandangan: portal meminta pembuatan akun baru
      }
      // Log dari ekstensi: tab lowongan sudah terbuka di grup tab Applify.
      if (facts.channel === "extension") {
        return {
          label: "Portal meminta masuk (login) pelamar", // judul kartu
          hint: "Masuk ke akunmu di tab lowongan dalam grup tab Applify (ketik password sendiri; Applify tidak pernah mengetik atau menyimpannya), lalu jalankan ulang dari Applify.", // penjelasan untuk pengguna
          tone: "manual", // nada manual: pengguna perlu bertindak
          suggestEmail: false, // tidak menyarankan jalur email
        };
      }
      return {
        label: "Portal meminta masuk (login) pelamar", // judul kartu
        hint: "Situs ini mewajibkan akun pelamar. Buka lowongan di Chrome/Edge, masuk ke akunmu, lalu jalankan Ekstensi Browser Applify.", // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Alasan: profil di portal belum lengkap.
    if (reason === "profile_incomplete") {
      return { label: AGENT_AWAITING_PROFILE_LABEL, hint: `${PROFILE_TAB_INSTRUCTION} Sesudah itu jalankan ulang dari Applify.`, tone: "manual", suggestEmail: false }; // pandangan: lengkapi profil di tab lowongan
    }
    // Alasan: tab berpindah dari halaman lowongan.
    if (reason === "off_job_page") {
      return { label: AGENT_OFF_JOB_PAGE_LABEL, hint: AGENT_OFF_JOB_PAGE_HINT, tone: "manual", suggestEmail: false }; // pandangan: tab berpindah, ekstensi berhenti
    }
    // Tertahan CAPTCHA: tiga keadaan. Log ekstensi (selesaikan di tab yang terbuka), agen server dengan tugas ekstensi sudah diantre (`extension_handoff` true), dan agen server tanpa tugas ekstensi (pengguna harus memulai sendiri).
    if (reason === "captcha_blocked") {
      // Log Ekstensi Browser: tab lowongan sudah dibuka ekstensi, jadi "lamar lewat ekstensi" menyesatkan.
      if (facts.channel === "extension") {
        return {
          label: "Tertahan CAPTCHA / verifikasi manusia", // judul kartu
          hint: CAPTCHA_EXTENSION_HINT, // penjelasan untuk pengguna
          tone: "manual", // nada manual: pengguna perlu bertindak
          suggestEmail: false, // tidak menyarankan jalur email
        };
      }
      // Agen server mengalihkan ke ekstensi (extension_handoff).
      if (facts.extension_handoff === true) {
        return {
          label: "Tertahan CAPTCHA, dialihkan ke Ekstensi", // judul kartu
          hint: "Formulir tertahan tantangan anti-bot dan langsung dialihkan ke Ekstensi Browser. Buka tab lowongan yang dibuka ekstensi, selesaikan CAPTCHA-nya, lalu klik Kirim Sekarang.", // penjelasan untuk pengguna
          tone: "manual", // nada manual: pengguna perlu bertindak
          suggestEmail: false, // tidak menyarankan jalur email
        };
      }
      // Tugas ekstensi TIDAK diantre (extension_handoff bukan true): tidak ada tab yang menunggu, jadi pengguna yang memulai.
      return {
        label: "Tertahan CAPTCHA / verifikasi manusia", // judul kartu
        hint: CAPTCHA_NOT_QUEUED_HINT, // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Alasan: situs melarang penggunaan AI.
    if (reason === "ai_prohibited") {
      return {
        label: "Situs melarang penggunaan AI", // judul kartu
        hint: "Formulir mewajibkan lamaran ditulis murni tanpa AI. Isi dan kirim langsung secara manual.", // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Perlindungan dobel kirim: lowongan atau perusahaan ini sudah pernah dilamar, jadi agen sengaja tidak mengirim lagi; pengguna menutup persetujuan dan memeriksa halaman Lamaran.
    if (reason === "already_applied") {
      return {
        label: "Sudah pernah dilamar, tidak dikirim lagi", // judul kartu
        hint: "Kamu sudah mengirim lamaran ke perusahaan atau lowongan ini sebelumnya, jadi agen tidak mengirim lagi agar tidak dobel. Klik Tutup untuk menyelesaikan persetujuan ini, lalu cek lamaran sebelumnya di halaman Lamaran.", // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Alasan: batas waktu login habis.
    if (reason === "login_timeout") {
      return {
        label: AGENT_LOGIN_TIMEOUT_LABEL, // judul kartu
        hint: AGENT_LOGIN_TIMEOUT_HINT, // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Alasan: lowongan sudah ditutup di situs asal.
    if (reason === "closed_posting") {
      return {
        label: "Lowongan sudah ditutup di situs asal", // judul kartu
        hint: "Halaman asal menyatakan posisi ini sudah ditutup atau tidak lagi menerima lamaran.", // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Halaman berpindah ke situs lain sebelum kirim; agen berhenti demi keamanan. Pengguna dapat mencoba lagi.
    if (reason === "page_mismatch") {
      // Contoh nyata 25 November 2026: papan Greenhouse Datadog mengalihkan formulir ke situs perusahaan.
      return {
        label: "Halaman berpindah, berhenti sebelum kirim", // judul kartu
        hint: "Sebelum menekan kirim, halaman lowongan berpindah ke situs lain, jadi agen berhenti demi keamanan. Lamaran belum terkirim. Tekan Coba kirim otomatis lagi di bawah; bila terulang, situs ini perlu dicek.", // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Alasan: dialihkan ke domain eksternal yang belum dikenal.
    if (reason === "external_redirect") {
      return {
        label: "Dialihkan ke domain eksternal tak dikenal", // judul kartu
        hint: "Demi keamanan, agen berhenti sebelum melompat ke domain lain yang belum terverifikasi. Periksa tautan atau pakai Ekstensi Browser.", // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Google Form meminta unggah berkas (perlu login akun Google); hanya bisa diselesaikan di ekstensi di browser pengguna. Langkahnya memakai `continueInExtensionStep`.
    if (reason === "file_upload_required") {
      return {
        label: "Formulir meminta unggah berkas (lanjutkan di ekstensi)", // judul kartu
        hint: `Google Form meminta unggah berkas yang memerlukan login akun Google. Agen tidak mengirim lamaran. ${continueInExtensionStep(facts)} untuk menyelesaikannya di browser kamu.`, // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Alasan: Google Form punya pertanyaan wajib yang belum terjawab.
    if (reason === "google_forms_missing_required") {
      return {
        label: GOOGLE_FORMS_MISSING_LABEL, // judul kartu
        hint: googleFormsMissingHint(handoffLabels(facts)), // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Agen server berhenti dan memindahkan formulir ke Ekstensi Browser (tugas ekstensi sudah diantre). Dicek setelah semua `reason` spesifik di atas.
    if (facts.extension_handoff === true) {
      return {
        label: "Perlu dilanjutkan di Ekstensi Browser", // judul kartu
        hint: `Agen berhenti sebelum mengirim dan mengalihkan formulir ke Ekstensi Browser. ${continueInExtensionStep(facts)}.`, // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Ekstensi mengisi sebagian formulir; hint menyebut isian wajib yang masih kosong. `Array.isArray` memastikan daftar benar-benar array sebelum dibaca.
    if (reason === "partly_filled" && Array.isArray(facts.remaining_required) && facts.remaining_required.length > 0) {
      return {
        label: AGENT_PARTIAL_LABEL, // judul kartu
        hint: extensionPartialHint(facts.remaining_required), // penjelasan untuk pengguna
        tone: "manual", // nada manual: pengguna perlu bertindak
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
  }
  // Cabang status `ready` (formulir terisi, belum dikirim). Bila ekstensi menyebut alasan kirim otomatis berhenti, tampilkan alasannya.
  // Ekstensi mengisi formulir sampai `ready` tetapi tidak mengeklik kirim sendiri dan menyebut alasannya (auto_submit_stopped).
  // Nadanya tetap "ready" (Terisi, belum terkirim) supaya tahap dan tombolnya (Coba lagi, Tutup) sama dengan kartu umum.
  if (status === "ready" && reason === AUTO_SUBMIT_STOPPED_REASON && facts.channel === "extension") {
    return { label: AGENT_AUTO_SUBMIT_STOPPED_LABEL, hint: autoSubmitStoppedHint(facts.auto_submit_message), tone: "ready", suggestEmail: false }; // pandangan: formulir terisi, kirim otomatis berhenti
  }
  // Status ready dengan alasan code_timeout: kode keamanan tidak dimasukkan.
  if (status === "ready" && reason === "code_timeout") {
    return { label: AGENT_CODE_TIMEOUT_LABEL, hint: AGENT_CODE_TIMEOUT_HINT, tone: "manual", suggestEmail: false }; // pandangan: kode tidak dimasukkan
  }
  // Status ready dengan alasan code_rejected: kode ditolak situs.
  if (status === "ready" && reason === "code_rejected") {
    return { label: AGENT_CODE_REJECTED_LABEL, hint: AGENT_CODE_REJECTED_HINT, tone: "manual", suggestEmail: false }; // pandangan: kode ditolak
  }
  // Status ready dan terhalang percobaan sebelumnya yang belum terkonfirmasi (prior_unverified).
  if (status === "ready" && blocked === "prior_unverified") {
    return { label: AGENT_PRIOR_UNVERIFIED_LABEL, hint: AGENT_PRIOR_UNVERIFIED_HINT, tone: "unverified", suggestEmail: false }; // pandangan: kirim sebelumnya belum terkonfirmasi
  }
  // Status ready dan masih ada isian wajib kosong (required_remaining).
  if (status === "ready" && blocked === "required_remaining") {
    return { label: AGENT_PARTIAL_LABEL, hint: partialHint(facts.remaining_required), tone: "manual", suggestEmail: true }; // pandangan: isian wajib kosong; sarankan jalur email
  }
  // Tidak ada pola log yang dikenal: kembalikan null (pemanggil memakai status antrean).
  return null;
}

/** Tugas selesai tetapi tidak satu isian pun terisi: dari jumlah isian (0) atau alasan no_fields_filled pada log. */
/**
 * Jenis tugas yang dipakai teks: hanya "extension_apply" yang dibedakan, semua selain itu dianggap "apply" (tugas worker).
 */
function effectiveQueueJobType(row: AgentApplyRow): string {
  // Tugas ekstensi tetap "extension_apply"; selain itu dianggap tugas worker "apply".
  return row.job_type === "extension_apply" ? "extension_apply" : "apply";
}

/**
 * True bila tugas selesai tetapi tidak satu isian pun terisi: dari status antrean dan jumlah isian (`isQueueNeedsManual`), atau dari log berstatus incomplete dengan reason `no_fields_filled`. Komentar satu baris di atas `effectiveQueueJobType` (dari penulis sebelumnya) sebenarnya menjelaskan fungsi ini; letaknya tertukar di kode dan komentar lama tidak diubah.
 */
function filledNothing(row: AgentApplyRow): boolean {
  // Tidak ada isian yang terisi: menurut status antrean (via isQueueNeedsManual) atau menurut log "incomplete" dengan alasan no_fields_filled.
  return isQueueNeedsManual(row.status, effectiveQueueJobType(row), row.fields_filled) || (row.log_status === "incomplete" && row.reason === "no_fields_filled");
}

/**
 * Persetujuan yang sudah tercatat terkirim (log success, termasuk email) tetapi percobaan agen terbarunya berhenti
 * sebelum kirim atau masih menunggu jawaban. Contoh nyata: GoToGroup 23 November 2026, email terkirim 24 November 08.12
 * sesudah tiga percobaan ekstensi yang terisi sebagian. Status terkirimnya benar; teks percobaan lama yang masih ada di
 * kartu (isian terisi, "Agen butuh jawabanmu") menyesatkan, jadi diganti penjelasan ini.
 */
/**
 * Cara lamaran terkirim: "email", "agent", atau "manual". Komentar panjang di atas ini menjelaskan alasan adanya `describeSentApproval`: status terkirimnya benar, tetapi teks percobaan lama yang menyesatkan harus diganti.
 */
export type SentVia = "email" | "agent" | "manual";
export const SENT_VIA_EMAIL_LABEL = "Terkirim lewat email"; // label: terkirim lewat email
// Teks petunjuk untuk lamaran terkirim lewat email.
export const SENT_VIA_EMAIL_HINT =
  "Lamaran ini terkirim lewat email (Gmail). Percobaan agen atau ekstensi yang lebih lama berhenti sebelum kirim dan tidak berlaku lagi, jadi pertanyaan dan langkah lamanya tidak perlu dikerjakan. Cek juga folder Terkirim di Gmail."; // isi petunjuk: percobaan lama tidak berlaku lagi
// Teks petunjuk untuk lamaran terkirim yang masih punya percobaan lama.
export const SENT_STALE_ATTEMPT_HINT =
  "Applify mencatat lamaran ini terkirim. Percobaan agen yang lebih lama dan berhenti sebelum kirim tidak berlaku lagi, jadi pertanyaan dan langkah lamanya tidak perlu dikerjakan."; // isi petunjuk: percobaan lama berhenti sebelum kirim, tidak perlu dikerjakan

/**
 * Tampilan untuk persetujuan yang sudah tercatat terkirim tetapi percobaan terbarunya berhenti sebelum kirim atau menunggu jawaban.
 * Langkah: bila `describeAgentApply` sudah bernada "sent", kembalikan null (tidak perlu ditimpa); bila terkirim lewat email, "Terkirim lewat email"; selain itu "Terkirim" dengan catatan percobaan lama tidak berlaku.
 */
/** Tampilan untuk persetujuan terkirim; null bila percobaan terbaru memang hasil terkirim (describeAgentApply sudah benar). */
export function describeSentApproval(row: AgentApplyRow | null | undefined, via: SentVia): AgentApplyView | null {
  // Bila agen sendiri sudah menunjukkan "terkirim", tidak perlu pandangan tambahan: null.
  if (describeAgentApply(row).tone === "sent") return null;
  if (via === "email") return { label: SENT_VIA_EMAIL_LABEL, hint: SENT_VIA_EMAIL_HINT, tone: "sent", suggestEmail: false }; // terkirim lewat email
  return { label: AGENT_SENT_LABEL, hint: SENT_STALE_ATTEMPT_HINT, tone: "sent", suggestEmail: false }; // terkirim menurut catatan Applify (jalur lain)
}

// Klaim penguncian dilepas karena pengguna membuat persetujuan baru untuk lowongan yang sama, sehingga pengiriman lama tidak dilanjutkan.
export const AGENT_ABANDONED_LABEL = "Klaim dilepas: persetujuan baru sudah dibuat";
// Teks petunjuk bila klaim lama dilepas.
export const AGENT_ABANDONED_HINT =
  "Kamu memilih membuat persetujuan baru untuk lowongan ini, jadi pengiriman lama tidak dilanjutkan. Tinjau dan setujui permintaan baru di tab Menunggu."; // isi petunjuk: tinjau dan setujui permintaan baru di tab Menunggu

// Pengguna menutup persetujuan tanpa mengirim; agen tidak menjalankannya lagi.
export const AGENT_CLOSED_LABEL = "Ditutup";
// Teks petunjuk bila pengguna menutup persetujuan.
export const AGENT_CLOSED_HINT =
  "Kamu menutup persetujuan ini tanpa mengirim lamaran, jadi agen tidak akan menjalankannya lagi. Bila lowongan ini masih kamu minati, ajukan lagi dari halaman Lowongan."; // isi petunjuk: agen tidak menjalankannya lagi

/**
 * Status agen belum terbaca dari database (kueri antrean gagal atau belum selesai). Bukan "belum dijalankan": tugasnya
 * bisa saja sudah ada, hanya tidak terbaca saat ini.
 */
export const AGENT_UNREAD_LABEL = "Status agen belum terbaca";
// Teks petunjuk bila status agen belum terbaca.
export const AGENT_UNREAD_HINT =
  "Status agen belum bisa dibaca saat ini, jadi belum jelas apakah agen sudah berjalan. Tekan Muat ulang status. Tidak ada yang berubah pada lamaranmu."; // isi petunjuk: tekan Muat ulang status; tidak ada yang berubah pada lamaran
/**
 * Tampilan saat status agen gagal dibaca (kueri gagal). Bukan "belum dijalankan"; tugas mungkin sudah ada. Nada netral dan tidak ada perubahan pada lamaran.
 */
export function describeUnreadAgent(): AgentApplyView {
  return { label: AGENT_UNREAD_LABEL, hint: AGENT_UNREAD_HINT, tone: "none", suggestEmail: false }; // pandangan: status agen belum terbaca
}

// STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
/**
 * Status agen sedang dibaca untuk pertama kali sesudah halaman terbuka (kueri antrean, log, dan klaim belum kembali).
 * Bukan gagal baca: tanpa pembeda ini setiap kartu disetujui menulis "Status belum terbaca" dan menyuruh Muat ulang
 * status selama beberapa detik, sementara kartu jalan agen sudah menulis "sudah lengkap" dari datanya sendiri.
 */
export const AGENT_LOADING_LABEL = "Memuat status agen...";
export const AGENT_LOADING_HINT = "Status agen sedang dibaca. Kartu ini diperbarui sendiri begitu selesai."; // petunjuk: status sedang dibaca
/**
 * Tampilan saat status agen baru dibaca pertama kali sesudah halaman terbuka (UAT-055). Membedakannya dari gagal baca mencegah kartu menulis "Status belum terbaca" selama beberapa detik pertama.
 */
export function describeLoadingAgent(): AgentApplyView {
  return { label: AGENT_LOADING_LABEL, hint: AGENT_LOADING_HINT, tone: "none", suggestEmail: false }; // pandangan: status agen sedang dimuat
}

/**
 * Keputusan utama: dari satu `AgentApplyRow` menjadi tampilan kartu.
 *
 * Langkah (urutan prioritas):
 * 1. Klaim penguncian: `abandoned` (dilepas karena persetujuan baru), `closed` (ditutup), `locked_stuck` (pengiriman terkunci, perlu pemeriksaan manual). Ketiganya kalah dari log `success`, dan `locked_stuck` juga kalah dari `submit_unverified`, karena log hasil lebih jujur.
 * 2. Tanpa baris atau tanpa status antrean: "Agen belum dijalankan" (email ditawarkan).
 * 3. Tugas dilewati (`isQueueSkipped`): "Dilewati".
 * 4. Menurut status antrean: pending (menunggu agen atau ekstensi, dengan alasan tertahan), processing (menunggu login, menunggu kode, ekstensi tidak merespons, atau sedang mengisi), completed (hasil dari log, lalu "tidak ada isian terisi", lalu "berhenti sebelum kirim"), failed ("Agen gagal", kecuali log sudah mencatat tombol kirim ditekan), status lain apa adanya.
 * Parameter `now` bisa diisi tes. Efek samping: tidak ada.
 * Kalau diubah: urutan cabang menentukan siapa yang menang; ubah dengan hati-hati dan jalankan tests/agentApplyStatus.test.ts.
 */
export function describeAgentApply(row: AgentApplyRow | null | undefined, now: number = Date.now()): AgentApplyView {
  // Klaim penguncian dicek paling awal karena menyangkut dobel kirim dan pernyataan pengguna. `row?.claim_state` aman bila `row` null.
  // Pernyataan pengguna mengalahkan kirim yang belum terkonfirmasi; hanya log success yang lebih kuat.
  if (row?.claim_state === "abandoned" && row.log_status !== "success") {
    return { label: AGENT_ABANDONED_LABEL, hint: AGENT_ABANDONED_HINT, tone: "manual", suggestEmail: false }; // pandangan: klaim lama dilepas karena persetujuan baru
  }
  // Klaim ditutup pengguna (dan belum ada log success).
  if (row?.claim_state === "closed" && row.log_status !== "success") {
    return { label: AGENT_CLOSED_LABEL, hint: AGENT_CLOSED_HINT, tone: "manual", suggestEmail: false }; // pandangan: ditutup pengguna
  }
  // Klaim terkunci: agen atau ekstensi berhenti sesudah mengunci persetujuan sebelum hasil kirim tercatat. Tidak boleh dikirim ulang tanpa pemeriksaan manual (risiko dobel kirim); nada "unverified". Saluran (`claim_channel`) menentukan sebutan "Ekstensi Browser" atau "Agen".
  if (row?.claim_state === "locked_stuck" && row.log_status !== "success" && row.log_status !== "submit_unverified") {
    // Nama jalur yang mengunci: "Ekstensi Browser" atau "Agen".
    const channelLabel = row.claim_channel === "extension" ? "Ekstensi Browser" : "Agen";
    // Susun pandangan: pengiriman terkunci, perlu pemeriksaan manual.
    return {
      label: "Pengiriman terkunci — perlu pemeriksaan manual", // judul kartu
      hint: `${channelLabel} berhenti sesudah mengunci persetujuan ini sebelum hasil kirim tercatat. Periksa email konfirmasi atau portal lowongan sebelum memutuskan langkah pemulihan di bawah.`, // penjelasan untuk pengguna
      tone: "unverified", // nada belum terkonfirmasi
      suggestEmail: false, // tidak menyarankan jalur email
    };
  }
  // Belum ada tugas antrean untuk persetujuan ini.
  if (!row || !row.status) {
    return { label: "Agen belum dijalankan", hint: AGENT_NOT_STARTED_HINT, tone: "none", suggestEmail: true }; // pandangan: agen belum dijalankan; sarankan opsi email
  }
  // Setelah pemeriksaan di atas, `row` pasti ada dan `status` berisi teks.
  const { status, error_message: err } = row;
  // Jenis tugas efektif: extension_apply atau apply.
  const jobType = effectiveQueueJobType(row);
  // Jumlah isian yang terisi menurut antrean (bisa null).
  const filled = row.fields_filled;
  // Tugas "dilewati": status failed dengan pesan galat "tidak punya tautan" (lowongan tanpa alamat formulir). Bagi pengguna itu bukan kegagalan agen; teksnya dari `queueStatusHint`.
  if (isQueueSkipped(status, err)) {
    return { label: "Dilewati", hint: queueStatusHint(status, jobType, err, filled), tone: "manual", suggestEmail: true }; // pandangan: tugas dilewati; sarankan jalur email
  }
  // Cabang menurut status antrean. Variabel `jobType` membedakan tugas worker dan ekstensi di teksnya.
  switch (status) {
    // Tugas menunggu giliran. Untuk tugas ekstensi, `describeExtensionWait` menambahkan alasan tertahan (izin situs belum diberikan, ekstensi tidak aktif) lewat `waitReason`; operator spread `...(kondisi ? {...} : {})` menambahkan kunci hanya bila ada alasan.
    case "pending": {
      // Alasan tugas ekstensi tertahan, bila ada (describeExtensionWait di extensionWaitReason.ts).
      const wait = describeExtensionWait({ ...row, job_type: jobType, status, error_message: err }, now);
      // Susun pandangan: menunggu giliran.
      return {
        label: jobType === "extension_apply" ? "Menunggu Ekstensi Browser" : "Menunggu agen", // judul kartu
        // STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionWaitReason.test.ts) | E2E BELUM
        // Tanpa scheduled_at, awal tugas (created_at) jadi patokan satu menit, sama dengan describeExtensionWait di atas.
        hint: queueStatusHint(status, jobType, err, filled, null, { scheduledAt: row.scheduled_at ?? row.queue_created_at, now }),
        tone: "waiting", // nada menunggu
        suggestEmail: false, // tidak menyarankan jalur email
        ...(wait.extension_wait_reason ? { waitReason: wait.extension_wait_reason } : {}), // tambahkan waitReason hanya bila ada alasan tertahan (spread kondisional)
      };
    }
    // Tugas sedang berjalan. Urutan: menunggu login (cabang bergantung `handoff_kind` signup/profile/login, atau habis waktu), menunggu kode keamanan, ekstensi tidak merespons (denyut basi), dan terakhir "sedang mengisi".
    case "processing":
      // Log menunggu login:
      if (row.log_status === "awaiting_login") {
        // Masih dalam batas waktu tunggu login:
        if (awaitingLoginState(row, now).waiting) {
          // Jenis login "signup": menunggu pembuatan akun.
          if (row.handoff_kind === "signup") {
            return { label: AGENT_AWAITING_SIGNUP_LABEL, hint: AGENT_AWAITING_SIGNUP_HINT, tone: "waiting", suggestEmail: false }; // pandangan: menunggu pembuatan akun
          }
          // Jenis login "profile": menunggu profil dilengkapi.
          if (row.handoff_kind === "profile") {
            return { label: AGENT_AWAITING_PROFILE_LABEL, hint: AGENT_AWAITING_PROFILE_HINT, tone: "waiting", suggestEmail: false }; // pandangan: menunggu profil dilengkapi
          }
          return { label: AGENT_AWAITING_LOGIN_LABEL, hint: AGENT_AWAITING_LOGIN_HINT, tone: "waiting", suggestEmail: false }; // pandangan: menunggu login biasa
        }
        return { label: AGENT_LOGIN_TIMEOUT_LABEL, hint: AGENT_LOGIN_TIMEOUT_HINT, tone: "manual", suggestEmail: false }; // pandangan: batas waktu login habis
      }
      // Tombol kirim sudah ditekan dan situs meminta kode dari email: agen menunggu pengguna (log awaiting_code).
      if (awaitingCodeState(row, now).waiting) {
        return { label: AGENT_AWAITING_CODE_LABEL, hint: AGENT_AWAITING_CODE_HINT, tone: "waiting", suggestEmail: false }; // pandangan: menunggu kode keamanan dari email
      }
      // Tugas ekstensi processing tanpa denyut lebih dari 5 menit: ekstensi mati atau tabnya tertutup. Tanpa cabang ini
      // kartu biru "sedang mengisi" selamanya dan pengguna tidak punya tindakan (UAT 2 Desember 2026).
      if (isExtensionJobStale(row, now)) {
        return { label: AGENT_EXTENSION_STALE_LABEL, hint: AGENT_EXTENSION_STALE_HINT, tone: "manual", suggestEmail: false }; // pandangan: ekstensi tidak merespons lebih dari 5 menit
      }
      // Tidak ada keadaan khusus: tugas sedang berjalan biasa.
      return {
        label: jobType === "extension_apply" ? "Ekstensi Browser sedang mengisi formulir" : "Agen sedang mengisi formulir", // judul kartu
        hint: queueStatusHint(status, jobType, err, filled), // penjelasan untuk pengguna
        tone: "working", // nada sedang bekerja
        suggestEmail: false, // tidak menyarankan jalur email
      };
    // Tugas selesai. Hasil dari log didahulukan; bila tak ada dan tidak satu isian pun terisi, "perlu manual"; selain itu "berhenti sebelum kirim" dengan jumlah isian bila diketahui.
    case "completed": {
      // Hasil dari log percobaan (bisa null).
      const outcome = describeLogOutcome(row);
      // Bila log punya hasil yang dikenal, pakai itu.
      if (outcome) return outcome;
      // Tidak ada isian yang terisi sama sekali:
      if (filledNothing(row)) {
        return { label: QUEUE_NEEDS_MANUAL_LABEL, hint: NO_FIELDS_FILLED_TEXT, tone: "manual", suggestEmail: true }; // pandangan: butuh pengisian manual; sarankan jalur email
      }
      // Selain itu: formulir terisi, berhenti sebelum kirim.
      return {
        label: typeof filled === "number" && filled > 0 // judul kartu
          ? `Formulir terisi (${filled} isian), berhenti sebelum kirim` // dengan jumlah isian bila ada (lebih dari 0)
          : "Formulir diisi, berhenti sebelum kirim", // tanpa jumlah bila tidak diketahui
        hint: queueStatusHint(status, jobType, err, filled), // penjelasan untuk pengguna
        tone: "ready", // nada siap: formulir terisi, belum dikirim
        suggestEmail: false, // tidak menyarankan jalur email
      };
    }
    // Tugas gagal. Pengecualian: bila log mencatat tombol kirim sudah ditekan, log lebih jujur daripada "Agen gagal".
    case "failed": {
      // Tombol kirim sudah ditekan sebelum tugas berakhir gagal: lognya lebih jujur daripada "Agen gagal".
      if (row.log_status === "success" || row.log_status === "submit_unverified") {
        // Hasil dari log percobaan.
        const outcome = describeLogOutcome(row);
        // Bila log punya hasil yang dikenal, pakai itu.
        if (outcome) return outcome;
      }
      return { label: "Agen gagal", hint: queueStatusHint(status, jobType, err, filled), tone: "failed", suggestEmail: true }; // pandangan: agen gagal; sarankan jalur email
    }
    // Status antrean tak dikenal ditampilkan apa adanya sebagai judul, tanpa hint.
    default:
      return { label: status, hint: "", tone: "none", suggestEmail: true }; // status antrean tak dikenal: tampilkan apa adanya
  }
}

/**
 * Apakah tugas agen masih berjalan: status antrean pending atau processing, atau agen sedang menunggu kode atau login. Dipakai halaman Persetujuan untuk terus memuat ulang status (polling) sampai selesai. Fungsi panah dengan `?.` aman untuk baris yang kosong.
 */
/**
 * Tugas agen yang masih berjalan: halaman Persetujuan memuat ulang statusnya secara berkala. Agen yang
 * menunggu kode keamanan atau login ekstensi juga aktif (tugasnya masih processing), supaya muat ulang terus
 * jalan sampai lamaran terkirim atau waktunya habis.
 */
export const isAgentApplyActive = (row: AgentApplyRow | null | undefined) =>
  row?.status === "pending" || row?.status === "processing" || awaitingCodeState(row).waiting || awaitingLoginState(row).waiting; // aktif bila pending, processing, menunggu kode, atau menunggu login

// 5 menit dalam milidetik (`5 * 60 * 1000`); sama dengan sapuan backend untuk heartbeat basi.
/** Tugas ekstensi `processing` tanpa denyut lebih lama daripada ini dianggap tidak merespons (sama dengan sapuan backend: heartbeat basi > 5 menit). */
export const EXTENSION_STALE_AFTER_MS = 5 * 60 * 1000;

// Teks saat ekstensi tidak melapor lebih dari 5 menit: arahkan membuka ulang tab, mencoba lagi, menandai terkirim, atau menutup persetujuan.
export const AGENT_EXTENSION_STALE_LABEL = "Ekstensi tidak merespons";
export const AGENT_EXTENSION_STALE_HINT =
  "Ekstensi Browser tidak melapor lebih dari 5 menit, jadi pengisian mungkin sudah berhenti. Buka ekstensi atau buka ulang tab lowongan yang dibuka ekstensi. Bila tidak berjalan, tekan Coba lagi. Bila kamu sudah mengirim sendiri, tekan Sudah terkirim. Untuk menyelesaikan persetujuan ini tanpa mengirim, tekan Tutup.";

/**
 * Apakah tugas ekstensi `processing` tidak merespons.
 *
 * Langkah: bukan tugas ekstensi yang processing -> false; sedang menunggu login atau kode (boleh diam) -> false; ambil `heartbeat_at` dan `queue_updated_at`, ubah ke milidetik (`Date.parse`, NaN bila bukan teks), buang yang bukan angka (`Number.isFinite`); tanpa penanda -> false (tidak menuduh tanpa bukti); selain itu true bila yang terbaru (`Math.max(...times)`, spread memecah array jadi argumen) lebih tua dari 5 menit.
 * Efek samping: tidak ada.
 */
/**
 * Tugas Ekstensi Browser berstatus `processing` yang penanda aktivitas terakhirnya (heartbeat_at, atau updated_at bila
 * heartbeat kosong; yang terbaru dipakai) lebih tua dari 5 menit. Tanpa penanda terbaca: false, jadi tidak ada tuduhan
 * tanpa bukti. Tugas worker tidak dihitung (tidak mengirim heartbeat), begitu pula agen yang menunggu login atau kode
 * keamanan, yang memang boleh diam.
 */
export function isExtensionJobStale(row: AgentApplyRow | null | undefined, now: number = Date.now()): boolean {
  // Bukan tugas ekstensi yang sedang processing: tidak basi.
  if (!row || row.status !== "processing" || row.job_type !== "extension_apply") return false;
  // Sedang menunggu login atau kode keamanan: menunggu pengguna, bukan basi.
  if (awaitingLoginState(row, now).waiting || awaitingCodeState(row, now).waiting) return false;
  // Kumpulkan waktu heartbeat_at dan queue_updated_at sebagai milidetik; yang bukan teks atau tidak valid dibuang.
  const times = [row.heartbeat_at, row.queue_updated_at].map((v) => (typeof v === "string" ? Date.parse(v) : NaN)).filter((t) => Number.isFinite(t));
  // Tanpa waktu sama sekali: tidak bisa dinilai, anggap tidak basi.
  if (times.length === 0) return false;
  // Basi bila waktu aktivitas terakhir paling baru sudah lebih dari 5 menit.
  return now - Math.max(...times) > EXTENSION_STALE_AFTER_MS;
}

/**
 * Agen atau ekstensi benar-benar sedang bekerja: aktif dan tidak basi. Tugas basi tetap diperiksa polling, tetapi pengguna boleh bertindak.
 */
/** Agen atau ekstensi benar-benar sedang bekerja: tugas aktif dan tidak basi. Tugas basi tetap diperiksa polling, tetapi pengguna boleh bertindak. */
export const isAgentApplyBusy = (row: AgentApplyRow | null | undefined, now: number = Date.now()) =>
  isAgentApplyActive(row) && !isExtensionJobStale(row, now); // sibuk = aktif dan tidak basi

/**
 * True bila log lebih baru daripada awal tugas antrean aktif (`logged_at` > `queue_created_at`); tanggal tak terbaca atau tidak ada -> false. Artinya log itu hasil tugas yang sedang berjalan.
 */
/** Log percobaan lebih baru daripada awal tugas antrean aktif: log itu hasil tugas yang sedang berjalan, bukan sisa percobaan lama. */
export function logIsNewerThanActiveJob(row: AgentApplyRow | null | undefined): boolean {
  // Waktu log dalam milidetik (NaN bila kosong).
  const log = Date.parse(row?.logged_at ?? "");
  // Waktu tugas antrean dibuat dalam milidetik.
  const start = Date.parse(row?.queue_created_at ?? "");
  // Log lebih baru hanya bila kedua waktu valid dan log sesudah tugas dimulai.
  return Number.isFinite(log) && Number.isFinite(start) && log > start;
}

/**
 * Apakah formulir pertanyaan boleh tampil. True bila agen tidak sibuk (tugas tidak berjalan atau basi) atau log yang membawa pertanyaan lebih baru daripada tugas aktif; selama tugas ulang sedang menjawab, pertanyaan dari percobaan lama disembunyikan.
 */
/**
 * Formulir pertanyaan boleh tampil. Selama tugas bekerja, pertanyaan dari percobaan lama disembunyikan karena tugas
 * ulang sedang menjawabnya. Pertanyaan tetap tampil bila tidak ada tugas bekerja, bila tugasnya basi (ekstensi tidak
 * merespons), atau bila log yang membawa pertanyaan lebih baru daripada awal tugas aktif.
 */
export function canShowQuestions(row: AgentApplyRow | null | undefined, now: number = Date.now()): boolean {
  return !isAgentApplyBusy(row, now) || logIsNewerThanActiveJob(row); // pertanyaan boleh tampil bila agen tidak sibuk, atau lognya lebih baru dari tugas aktif
}

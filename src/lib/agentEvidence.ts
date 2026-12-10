/**
 * agentEvidence.ts: membersihkan dan memformat "bukti" hasil kerja agen pengisi formulir yang tersimpan di log.
 *
 * PERAN
 * Setiap kali agen (worker Playwright atau Ekstensi Browser) mengisi formulir lowongan, hasilnya ditulis sebagai
 * satu baris tabel `application_logs` (kolom `status`, `details` bertipe JSON, `created_at`). Isi `details` bebas
 * bentuk dan bisa berbeda antar versi worker/ekstensi. File ini mengubah baris mentah itu menjadi objek
 * `AgentLogFacts` yang rapi dan aman dipakai tampilan: daftar isian yang diisi, tangkapan layar, hasil pemeriksaan
 * tombol kirim, pertanyaan yang menunggu jawaban, langkah berikutnya, dan seterusnya. Semua fungsi `clean*`
 * bersifat defensif: data rusak dibuang diam-diam, tidak pernah melempar galat.
 *
 * POSISI DI ALUR APPLIFY
 * - Sumber data: worker (`worker/`) dan backend (`backend/`) menulis baris `application_logs`; frontend membacanya
 *   lewat Supabase (RLS membatasi ke baris milik sendiri).
 * - Pemanggil: `src/lib/agentApplyRows.ts` (`agentLogFacts`), `src/lib/applicationAttempts.ts` (`agentFactsByJob`),
 *   `src/services/agentScreenshotService.ts` (`signedUrlOutcome`, bucket, TTL), serta komponen
 *   `src/components/AgentEvidence.tsx` dan `src/components/AgentApplyStatus.tsx` (`describe*`, `hasAgentEvidence`,
 *   `fieldValueText`, `formatAttemptTime`). Tipe `AgentLogFacts` juga dipinjam `agentApplyStatus.ts`,
 *   `staleAttempt.ts`, dan `agentRunCard.ts`.
 * - Memanggil: `newestRow` (`src/lib/formGaps.ts`), `isAutoCheckedConsentQuestion` (`src/lib/consentAutoCheck.ts`),
 *   `parseQuestions` (`src/lib/formQuestions.ts`), `isUploadRestrictionText` (`src/lib/uploadRestriction.ts`).
 * - Tes: `tests/agentEvidence.test.ts` dan beberapa tes UAT.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip kelas `Resource`/`Transformer` (API Resource) yang mengubah satu baris Eloquent berkolom JSON menjadi array
 * respons yang bersih, plus beberapa accessor. `application_logs.details` setara kolom `JSON` di MySQL; di sini isinya
 * dianggap tidak dipercaya (seperti input `$request`) sehingga setiap kunci disaring satu per satu.
 *
 * DAFTAR ISI
 * - Konstanta: `AGENT_SCREENSHOT_BUCKET`, `SIGNED_URL_TTL_SECONDS`, `MAX_FILLED_FIELDS`, `MAX_FILLED_VALUE`,
 *   `MAX_NEXT_STEPS`, `MAX_AUTO_CONSENTS`, `AUTO_CONSENT_*`, `SCREENSHOT_*_TEXT`, `AUTO_SUBMIT_STOPPED_REASON`.
 * - Tipe: `AgentLogFacts` (hasil utama), `AgentFilledField`, `AgentScreenshots`, `AgentNextStep`, `AgentAutoConsent`,
 *   `DocumentKind`, dan lain-lain.
 * - Pembersih: `isRecord`, `cleanText`, `cleanCount`, `cleanIso`, `cleanHttpUrl`, `isSafeStoragePath`,
 *   `cleanFilledFields`, `cleanScreenshots`, `cleanDocumentsAttached`, `cleanNextSteps`, `cleanAutoConsents`,
 *   `cleanRemaining`, `mergeSecretSkips`.
 * - Fungsi utama: `agentLogFacts` (satu baris log -> fakta), `agentFactsByJob` (fakta terbaru per lowongan).
 * - Pemformat: `describeDocumentsAttached`, `describeAutoConsents`, `fieldValueText`, `formatAttemptTime`,
 *   `signedUrlOutcome`, `hasAgentEvidence`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa setiap kunci `details` diperiksa satu per satu, tidak langsung dipakai?"
 *    Kolom JSON tidak punya skema yang dijamin database, dan ditulis oleh beberapa pihak (worker, ekstensi, backend)
 *    dengan versi berbeda. Tanpa penyaringan, satu baris rusak bisa membuat halaman Persetujuan error. Di sini semua
 *    nilai dipaksa ke tipe yang dikenal, dipotong ke panjang maksimum, atau dibuang.
 * 2. "Apa risiko tautan dari log dipakai sebagai `href` atau `src`?"
 *    Tautan seperti `javascript:...` bisa menjalankan skrip (XSS). `cleanHttpUrl` hanya meloloskan `http://` dan
 *    `https://`. `isSafeStoragePath` menolak jalur dengan `..` atau garis miring depan agar tidak keluar dari bucket.
 * 3. "Kenapa log lama masih dibersihkan pertanyaannya (persetujuan data, petunjuk batas unggahan)?"
 *    Log yang ditulis sebelum perbaikan tertentu masih memuat pertanyaan yang kini tidak perlu dijawab pengguna dan
 *    menahan kartu Persetujuan. Penyaringan di sisi baca membuat log lama ikut benar tanpa mengubah database
 *    (lihat penanda STATUS UAT-058 dan UAT-027 di dalam `agentLogFacts`).
 * 4. "Mengapa banyak properti hanya ada bila nilainya bermakna (`...(cond ? {...} : {})`)?"
 *    Supaya pemanggil bisa membedakan "kunci tidak ada" dari "kunci ada tetapi kosong". Kode seperti
 *    `facts.manual === true` bergantung pada itu.
 */

// newestRow = dari daftar baris log mentah, ambil baris terbaru untuk satu lowongan (padanan SQL:
// ORDER BY created_at DESC LIMIT 1 per job_id, tetapi dikerjakan di memori).
import { newestRow } from "./formGaps.ts";
// isAutoCheckedConsentQuestion = apakah sebuah pertanyaan adalah persetujuan pemrosesan data pribadi yang sudah
// dicentang otomatis oleh perencana backend (aturannya dibagi dengan backend dan worker).
import { isAutoCheckedConsentQuestion } from "./consentAutoCheck.ts";
// parseQuestions = membersihkan daftar pertanyaan dari `details`; PendingQuestion = tipe satu pertanyaan.
// `type` di depan PendingQuestion = hanya impor tipe, hilang saat kompilasi. Ekstensi `.ts` ditulis eksplisit supaya
// file ini juga bisa dijalankan langsung oleh `node --test` tanpa Vite.
import { parseQuestions, type PendingQuestion } from "./formQuestions.ts";
// isUploadRestrictionText = apakah teks hanya petunjuk batas unggahan ("10MB size limit"), bukan pertanyaan nyata.
import { isUploadRestrictionText } from "./uploadRestriction.ts";

/**
 * Bukti dari agen pengisi formulir: isian yang diisi, tangkapan layar, hasil pemeriksaan tombol kirim.
 * Semuanya dibaca dari satu baris application_logs (action "apply") yang ditulis worker. Fungsi di sini murni
 * (tanpa React dan tanpa Supabase) supaya bisa dites dengan `node --test`. Masukan dari database tidak
 * dipercaya: bentuk yang rusak diabaikan dan tidak pernah melempar galat.
 */

/** Bucket Supabase Storage privat tempat worker menyimpan tangkapan layar: `<user_id>/<queue_job_id>/{filled,after}.png`. */
/*
 * Rincian konstanta: nama bucket Storage harus sama dengan bucket yang dibuat di Supabase dan yang ditulisi worker;
 * salah nama membuat semua tangkapan layar "tidak ditemukan". Tautan bertanda tangan (signed URL) = tautan sementara
 * yang dibuat `supabase.storage.from(bucket).createSignedUrl(path, detik)` agar berkas privat bisa dilihat pengguna
 * pemilik tanpa membuka bucket ke publik (dipakai di `src/services/agentScreenshotService.ts`).
 */
export const AGENT_SCREENSHOT_BUCKET = "agent-screenshots";
/** Masa berlaku tautan bertanda tangan yang dibuat di peramban pengguna (detik). */
export const SIGNED_URL_TTL_SECONDS = 3600;
// Batas jumlah isian yang dibaca per percobaan (lihat `cleanFilledFields`). Kalau dinaikkan, kartu bukti menampilkan
// lebih banyak baris; kalau diturunkan, isian sesudah urutan ke-40 tidak muncul.
export const MAX_FILLED_FIELDS = 40;

// Jenis kolom yang diisi agen: teks biasa, pilihan (select/radio), kotak centang, atau unggah berkas.
export type FilledFieldKind = "text" | "select" | "check" | "upload";

/** Jenis berkas yang dipasang Ekstensi Browser ke formulir lowongan. */
export type DocumentKind = "resume" | "cover_letter" | "transcript" | "portfolio";
// `readonly DocumentKind[]` = daftar yang tidak boleh diubah isinya. `Record<DocumentKind, string>` di bawah =
// objek yang WAJIB punya satu entri untuk setiap jenis berkas (kompilator menolak bila ada yang terlewat).
export const DOCUMENT_KINDS: readonly DocumentKind[] = ["resume", "cover_letter", "transcript", "portfolio"];
export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  resume: "CV",
  cover_letter: "surat lamaran",
  transcript: "transkrip",
  portfolio: "portofolio",
};
/** details.documents_attached: jenis berkas -> terpasang atau tidak. Hanya jenis yang tercatat; tanpa nama atau jalur berkas. */
// `Partial<T>` = semua properti T menjadi opsional. Jadi objek ini boleh hanya memuat sebagian jenis berkas,
// misalnya { resume: true } tanpa kunci lain.
export type AgentDocumentsAttached = Partial<Record<DocumentKind, boolean>>;

/** Jenis langkah berikutnya yang dilaporkan Ekstensi Browser saat berhenti sebelum tombol kirim akhir (`details.next_steps`). */
export type AgentNextStepKind = "subform_save" | "next_page" | "upload_file" | "answer_required" | "login";

// Satu langkah yang masih harus dilakukan pengguna: `kind` = jenisnya, `label` = teks yang tampil (dipotong 120 karakter).
export interface AgentNextStep {
  kind: AgentNextStepKind;
  label: string;
}

// Satu isian yang diisi agen. `value` opsional: kolom unggah/centang/pilih kadang tidak punya nilai teks.
export interface AgentFilledField {
  label: string;
  kind: FilledFieldKind;
  value?: string;
}

/*
 * Rincian AgentAutoConsent (komentar tambahan; penanda STATUS dan penjelasan aslinya ada tepat di bawah).
 * `kind: "data_processing"` = tipe literal tunggal: hanya satu jenis persetujuan yang dicatat. Tidak ada nilai
 * jawaban, hanya label kotak yang dicentang, supaya kartu Persetujuan bisa menampilkannya sebagai catatan.
 */
// STATUS REQ-065: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
/**
 * Satu persetujuan pemrosesan data pribadi wajib yang dicentang otomatis (`details.auto_consents`, ditulis backend dari laporan
 * Ekstensi Browser). Hanya label kotak dan jenis; tidak ada nilai.
 */
export interface AgentAutoConsent {
  label: string;
  kind: "data_processing";
}

// Rujukan ke satu tangkapan layar: `path` (jalur di bucket, dasar pembuatan tautan bertanda tangan) dan `url` cadangan.
export interface AgentScreenshotRef {
  /** Jalur objek di bucket agent-screenshots. Dasar pembuatan tautan bertanda tangan. */
  path: string;
  /** Tautan bertanda tangan yang ditulis worker; kedaluwarsa setelah 7 hari, hanya cadangan. */
  url: string | null;
}

// Dua tangkapan layar per percobaan: `filled` (sesudah diisi, sebelum kirim) dan `after` (sesudah kirim). Masing-masing
// boleh null bila tidak tersedia.
export interface AgentScreenshots {
  filled: AgentScreenshotRef | null;
  after: AgentScreenshotRef | null;
}

/** Fakta hasil percobaan agen yang dibaca dari log: dipakai kartu Persetujuan dan jendela detail Lamaran Saya. */
export type AgentHandoffKind = "signup" | "login" | "profile";
// Daftar nilai sah `handoff_kind`, disimpan sebagai `string[]` supaya `.includes(v)` menerima string biasa.
const HANDOFF_KINDS: readonly string[] = ["signup", "login", "profile"];
// Pembersih `details.handoff_kind`: bila nilainya salah satu dari tiga kata di atas, kembalikan; selain itu null.
// `(v as AgentHandoffKind)` = casting: aman karena pengecekan `.includes` sudah memastikan nilainya sah.
const cleanHandoffKind = (v: unknown): AgentHandoffKind | null =>
  typeof v === "string" && HANDOFF_KINDS.includes(v) ? (v as AgentHandoffKind) : null;

/*
 * Rincian AgentLogFacts: ini hasil utama file ini, "fakta" satu percobaan agen. Hampir semua properti opsional (`?`)
 * dan sebagian besar HANYA ada bila log memuatnya (lihat komentar tiap properti di bawah). Karena itu pemanggil
 * memakai `?.` dan `??`. Catatan: komentar lama "Fakta hasil percobaan agen yang dibaca dari log..." di atas
 * `AgentHandoffKind` sebenarnya menerangkan antarmuka ini; posisinya bergeser saat tipe `AgentHandoffKind` disisipkan.
 * Kalau diubah: menambah properti di sini harus diikuti pengisiannya di `agentLogFacts`, kalau tidak nilainya selalu
 * undefined.
 */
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

/*
 * `isRecord`: type guard (predikat tipe) "apakah ini objek biasa". `v is Record<string, unknown>` pada tipe kembalian
 * memberi tahu TypeScript: bila fungsi mengembalikan true, `v` boleh diperlakukan sebagai objek berkunci teks.
 * Tiga syarat: bertipe "object", bukan null (karena `typeof null === "object"`), dan bukan array.
 */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/*
 * `cleanText`: bersihkan nilai menjadi teks pendek. Parameter: `value` (apa saja), `max` (panjang maksimum).
 * Langkah: bukan string -> null; `trim` membuang spasi di ujung; kosong -> null; selain itu dipotong `max` karakter.
 * Kalau diubah: batas `max` yang terlalu besar membiarkan teks panjang dari log memenuhi kartu.
 */
function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text ? text.slice(0, max) : null;
}

/*
 * `cleanCount`: hanya menerima angka berhingga >= 0, dibulatkan ke bawah (`Math.floor`). Selain itu null (NaN,
 * Infinity, negatif, teks). Dipakai untuk jumlah isian, jumlah pertanyaan tertunda, dan panjang kode.
 */
function cleanCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

/** Waktu ISO yang terbaca Date.parse, apa adanya; selain itu null. */
function cleanIso(value: unknown): string | null {
  // Batas panjang 40 karakter mencegah teks aneh yang panjang; `Date.parse` menghasilkan NaN bila bukan tanggal.
  return typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value)) ? value : null;
}

// Himpunan (Set) nilai `kind` yang sah untuk isian. `Set.has(x)` lebih cepat dan lebih ringkas daripada array.
const KINDS: ReadonlySet<string> = new Set(["text", "select", "check", "upload"]);

/** Batas nilai satu isian yang ditampilkan: jawaban esai AI penuh harus muat (sama dengan batas ekstensi dan backend). */
export const MAX_FILLED_VALUE = 1500;

/*
 * Rincian cleanFilledFields (penanda STATUS dan ringkasan aslinya ada tepat di bawah).
 * Parameter: `value` = nilai mentah `details.filled_fields` (seharusnya array objek { label, kind, value }).
 * Nilai kembali: array `AgentFilledField` bersih, urutan asli terjaga, paling banyak `MAX_FILLED_FIELDS` butir.
 * Langkah per butir: (1) bukan objek -> lewati; (2) label dibersihkan (maks 200 karakter), kosong -> lewati;
 * (3) `kind` dipakai bila salah satu dari empat jenis sah, kalau tidak dianggap "text"; (4) nilai angka diubah
 * ke teks, lalu dibersihkan (maks `MAX_FILLED_VALUE`); (5) butir dimasukkan, dengan properti `value` hanya bila ada.
 * Kasus tepi: masukan bukan array -> []. Efek samping: tidak ada. Tidak melempar.
 * Kalau diubah: menghapus `if (out.length >= MAX_FILLED_FIELDS) break;` membiarkan daftar tak terbatas; mengganti
 * `"text"` pada jenis tak dikenal mengubah cara isian aneh ditampilkan (lihat `fieldValueText`).
 */
// STATUS BL-026: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/agentEvidence.test.ts) | E2E BELUM
/** Daftar isian yang diisi agen (paling banyak 40). Baris tanpa label dibuang; jenis tak dikenal dianggap teks. */
export function cleanFilledFields(value: unknown): AgentFilledField[] {
  if (!Array.isArray(value)) return [];
  const out: AgentFilledField[] = [];
  for (const item of value) {
    // Butir yang bukan objek (null, angka, teks) dibuang diam-diam.
    if (!isRecord(item)) continue;
    const label = cleanText(item.label, 200);
    // Isian tanpa label tidak bisa ditampilkan bermakna, jadi dibuang.
    if (!label) continue;
    // Jenis tak dikenal dianggap "text". `as FilledFieldKind` aman karena `KINDS.has` sudah memeriksanya.
    const kind = typeof item.kind === "string" && KINDS.has(item.kind) ? (item.kind as FilledFieldKind) : "text";
    // Nilai angka (mis. 3 tahun pengalaman) diubah menjadi teks; tipe lain dibiarkan untuk disaring `cleanText`.
    const raw = typeof item.value === "number" && Number.isFinite(item.value) ? String(item.value) : item.value;
    const val = cleanText(raw, MAX_FILLED_VALUE);
    // Properti `value` hanya disertakan bila ada nilainya (isian centang/unggah sering tanpa nilai).
    out.push(val ? { label, kind, value: val } : { label, kind });
    if (out.length >= MAX_FILLED_FIELDS) break;
  }
  return out;
}

/** Jalur objek yang aman: relatif, tanpa "..", tanpa garis miring terbalik. */
/*
 * Rincian isSafeStoragePath. Parameter: `path` = jalur objek dari log. Nilai kembali: true bila aman dipakai sebagai
 * jalur di bucket. `path is string` = type predicate (sekalian mempersempit tipe menjadi string).
 * Syarat: string, tidak kosong, paling panjang 300, tidak diawali "/", tidak memuat "..", tidak memuat garis miring
 * terbalik. Tujuannya mencegah path traversal (mis. "../user-lain/foto.png") dan jalur absolut.
 * Kalau diubah: menghapus pengecekan ".." membuka kemungkinan jalur keluar dari folder pengguna (RLS Storage tetap
 * lapisan pertahanan utama, tetapi pemeriksaan ini lapisan tambahan).
 */
export function isSafeStoragePath(path: unknown): path is string {
  return typeof path === "string" && path.length > 0 && path.length <= 300 && !path.startsWith("/") && !path.includes("..") && !path.includes("\\");
}

/** Hanya tautan http(s): tautan lain (misalnya javascript:) tidak pernah dipakai sebagai href atau src. */
/*
 * Rincian cleanHttpUrl. Regex `/^https?:\/\//i`: `^` = awal teks; `http`; `s?` = huruf s opsional (http atau https);
 * `:` lalu dua garis miring (masing-masing diberi garis miring terbalik agar tidak dianggap penutup regex);
 * flag `i` = tidak peka huruf besar-kecil. Artinya "harus diawali http:// atau https://". Skema lain
 * (`javascript:`, `data:`, `file:`) ditolak. Batas panjang 2000 karakter.
 * Kalau diubah: melonggarkan regex memungkinkan tautan berbahaya masuk ke atribut `href`/`src` (risiko XSS).
 */
function cleanHttpUrl(value: unknown): string | null {
  return typeof value === "string" && value.length <= 2000 && /^https?:\/\//i.test(value) ? value : null;
}

// `cleanShot`: satu rujukan tangkapan layar valid hanya bila `path`-nya aman; `url` cadangan boleh null.
function cleanShot(value: unknown): AgentScreenshotRef | null {
  if (!isRecord(value) || !isSafeStoragePath(value.path)) return null;
  return { path: value.path, url: cleanHttpUrl(value.url) };
}

/** details.screenshots -> jalur dan tautan cadangan; null bila tidak ada satu pun tangkapan layar yang terbaca. */
export function cleanScreenshots(value: unknown): AgentScreenshots | null {
  if (!isRecord(value)) return null;
  const filled = cleanShot(value.filled);
  const after = cleanShot(value.after);
  // Bila keduanya tidak terbaca, kembalikan null (bukan objek berisi dua null) supaya pemanggil cukup cek satu nilai.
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
  // Hanya empat jenis berkas yang dikenal yang dibaca; kunci lain di `value` diabaikan.
  for (const kind of DOCUMENT_KINDS) {
    // hasOwnProperty: apakah kunci itu benar-benar ada di objek (bukan warisan prototipe).
    if (!Object.prototype.hasOwnProperty.call(value, kind)) continue;
    const v = value[kind];
    // Terpasang bila `true` atau teks tidak kosong. Teksnya (nama/jalur berkas) langsung dibuang: yang disimpan hanya boolean.
    out[kind] = v === true || (typeof v === "string" && v.trim().length > 0);
    any = true;
  }
  // Tak satu pun jenis dikenal -> null (bedakan "tidak dicatat" dari "tidak terpasang").
  return any ? out : null;
}

/** Ringkasan satu kalimat berkas yang dipasang ekstensi, atau null bila log tidak mencatatnya. Tanpa nama dan jalur berkas. */
/*
 * Rincian describeDocumentsAttached. Parameter: `docs` = hasil `cleanDocumentsAttached`. Nilai kembali: satu kalimat
 * seperti "Ekstensi Browser memasang berkas: CV, surat lamaran." atau "...tidak memasang berkas apa pun.", atau null bila
 * log tidak mencatat berkas. `.filter` memilih jenis yang `true`, `.map` menerjemahkan ke label Indonesia
 * (`DOCUMENT_LABELS`), `.join(", ")` menyambungnya. Tidak pernah memuat nama atau jalur berkas.
 */
export function describeDocumentsAttached(docs: AgentDocumentsAttached | null | undefined): string | null {
  if (!docs) return null;
  const attached = DOCUMENT_KINDS.filter((k) => docs[k] === true).map((k) => DOCUMENT_LABELS[k]);
  return attached.length > 0 ? `Ekstensi Browser memasang berkas: ${attached.join(", ")}.` : "Ekstensi Browser tidak memasang berkas apa pun.";
}

// Jenis langkah yang sah (harus sama dengan `AgentNextStepKind`) dan batas jumlah langkah yang ditampilkan.
const NEXT_STEP_KINDS: ReadonlySet<string> = new Set(["subform_save", "next_page", "upload_file", "answer_required", "login"]);
export const MAX_NEXT_STEPS = 6;

/** `details.next_steps` -> langkah dengan jenis dikenal dan label tidak kosong (paling banyak 6, tanpa duplikat). Selain itu dibuang. */
export function cleanNextSteps(value: unknown): AgentNextStep[] {
  if (!Array.isArray(value)) return [];
  const out: AgentNextStep[] = [];
  for (const item of value) {
    // Lewati butir yang bukan objek atau jenisnya tidak dikenal.
    if (!isRecord(item) || typeof item.kind !== "string" || !NEXT_STEP_KINDS.has(item.kind)) continue;
    const label = cleanText(item.label, 120);
    // Buang label kosong dan duplikat (pasangan jenis + label yang sama sudah ada di `out`).
    if (!label || out.some((s) => s.kind === item.kind && s.label === label)) continue;
    out.push({ kind: item.kind as AgentNextStepKind, label });
    if (out.length >= MAX_NEXT_STEPS) break;
  }
  return out;
}

// Konstanta persetujuan otomatis: batas jumlah disimpan (sama dengan backend), panjang label di kartu (dipotong 120),
// jumlah label yang ditulis (3, sisanya "dan N lainnya"), dan judul kartu.
/** Batas daftar (sama dengan backend) dan panjang label yang ditampilkan di kartu. */
export const MAX_AUTO_CONSENTS = 20;
export const AUTO_CONSENT_LABEL_SHOWN = 120;
/** Paling banyak label yang ditulis di kartu; sisanya diringkas "dan N lainnya". */
export const AUTO_CONSENT_LABELS_SHOWN = 3;
export const AUTO_CONSENT_HEADLINE = "Dicentang otomatis: persetujuan pemrosesan data pribadi";

/*
 * Rincian cleanAutoConsents (penanda STATUS dan ringkasan aslinya ada tepat di bawah).
 * Parameter: `value` = nilai mentah `details.auto_consents`. Nilai kembali: array `AgentAutoConsent` bersih.
 * Langkah per butir: (1) berhenti bila sudah 20; (2) bukan objek atau `kind` bukan "data_processing" -> lewati;
 * (3) rapikan label (spasi/baris baru beruntun menjadi satu spasi, maks 300 karakter); (4) kosong atau kembar
 * -> lewati; (5) masukkan. Efek samping: tidak ada. Tidak melempar.
 * Kalau diubah: menghapus pengecekan kembar membuat label yang sama tampil berulang.
 */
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
/*
 * Rincian describeAutoConsents. Parameter: `consents` = hasil `cleanAutoConsents`. Nilai kembali:
 * `{ headline, labels }` untuk kartu, atau null bila tidak ada. `labels` berisi paling banyak 3 label (dipotong 120
 * karakter dan diberi "..."), ditambah satu butir "dan N lainnya" bila masih ada sisa.
 * Efek samping: tidak ada. Kalau diubah: mengganti `AUTO_CONSENT_LABELS_SHOWN` mengubah berapa label yang ditulis.
 */
export function describeAutoConsents(consents: AgentAutoConsent[] | null | undefined): { headline: string; labels: string[] } | null {
  if (!Array.isArray(consents) || consents.length === 0) return null;
  const shown = consents.slice(0, AUTO_CONSENT_LABELS_SHOWN).map((c) =>
    c.label.length > AUTO_CONSENT_LABEL_SHOWN ? `${c.label.slice(0, AUTO_CONSENT_LABEL_SHOWN).trimEnd()}...` : c.label
  );
  const rest = consents.length - shown.length;
  return { headline: `${AUTO_CONSENT_HEADLINE}.`, labels: rest > 0 ? [...shown, `dan ${rest} lainnya`] : shown };
}

/*
 * Rincian cleanRemaining. Parameter: `value` = `details.remaining_required` (label isian wajib yang belum terisi).
 * Nilai kembali: daftar label bersih, tanpa duplikat, paling banyak 20. Petunjuk batas unggahan dibuang (lihat penanda
 * STATUS UAT-027 di dalam loop). `Set<string>` bernama `seen` mengingat label yang sudah masuk.
 */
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
  // Tidak ada kolom rahasia yang dilaporkan -> kembalikan daftar pertanyaan apa adanya.
  if (!Array.isArray(rawSecret) || rawSecret.length === 0) return questions;
  // Kunci pertanyaan yang sudah ada, supaya kolom rahasia yang sama tidak ditambahkan dua kali.
  const seen = new Set(questions.map((q) => q.key));
  // Tiap butir diberi `kind: "secret_skip"` (spread `{ ...item, kind }` menyalin properti lalu menimpa `kind`),
  // dibersihkan `parseQuestions`, lalu yang kuncinya sudah ada dibuang.
  const extra = parseQuestions(rawSecret.map((item) => (isRecord(item) ? { ...item, kind: "secret_skip" } : item))).filter((q) => !seen.has(q.key));
  return extra.length > 0 ? [...questions, ...extra] : questions;
}

/**
 * Satu baris application_logs ({ status, details, created_at }) -> fakta percobaan agen. Tidak melempar:
 * baris yang bukan objek atau tanpa details menghasilkan fakta kosong (log lama).
 */
/*
 * Rincian agentLogFacts: fungsi inti file ini.
 * Parameter: `row` = satu baris `application_logs` (bentuk `{ status, details, created_at }`, tipe `unknown` karena
 * tidak dipercaya). Nilai kembali: `AgentLogFacts`. Tidak pernah melempar; baris rusak -> `{}`.
 * Langkah kerja:
 * 1. Pastikan `row` objek; ambil `details` (objek, atau `{}` bila tidak ada) dan `submit_check` (objek atau null).
 * 2. `fromExtension` true bila log ditulis Ekstensi Browser (`details.channel === "extension"`). Hanya log ekstensi
 *    yang membaca `documents_attached`, `next_steps`, `auto_consents`, `secret_skipped`, `handoff_kind`.
 * 3. Saring pertanyaan: buang persetujuan data yang dicentang otomatis (UAT-058) dan petunjuk batas unggahan
 *    (UAT-027), lalu kurangi `questions_pending` sebanyak yang dibuang (tidak pernah kurang dari 0).
 * 4. Susun objek hasil. Properti inti selalu ada (`log_status`, `reason`, `questions`, `fields_filled`, dst.);
 *    properti khusus dipasang hanya bila relevan dengan pola `...(kondisi ? { kunci: nilai } : {})`.
 *    Menyebar (`...`) objek kosong `{}` tidak menambah apa pun, jadi kuncinya benar-benar tidak ada.
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: menghapus penyaringan UAT-058/UAT-027 membuat log lama kembali menahan kartu Persetujuan dengan
 * pertanyaan yang tidak bisa dijawab. Mengganti `cleanText(row.status, 40)` dengan `row.status` mentah membuat
 * tampilan menerima nilai yang tidak dibersihkan.
 */
export function agentLogFacts(row: unknown): AgentLogFacts {
  if (!isRecord(row)) return {};
  // `details` kolom JSON. Bila tidak berupa objek, dianggap `{}` supaya baris-baris di bawah tidak error.
  const details = isRecord(row.details) ? row.details : {};
  const check = isRecord(details.submit_check) ? details.submit_check : null;
  const fromExtension = details.channel === "extension";
  const documents = fromExtension ? cleanDocumentsAttached(details.documents_attached) : null;
  const nextSteps = fromExtension ? cleanNextSteps(details.next_steps) : [];
  const autoConsents = fromExtension ? cleanAutoConsents(details.auto_consents) : [];
  // Dua blok bertanda STATUS di bawah (UAT-058 dan UAT-027) menyaring pertanyaan dari log lama; jangan dipisahkan
  // dari kodenya. `questions_pending` dikurangi sebanyak pertanyaan yang disembunyikan agar hitungan tetap sinkron.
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
  // Objek hasil. Properti di bawah dibersihkan satu per satu; yang memakai `...(kondisi ? {...} : {})` hanya ada
  // bila kondisinya benar (lihat penjelasan langkah 4 di atas).
  return {
    log_status: cleanText(row.status, 40),
    // Hasil pemeriksaan tombol kirim oleh worker: confirmed / validation_error / uncertain, plus frasa konfirmasi.
    submit_check_verdict: check ? cleanText(check.verdict, 40) : null,
    confirmation_phrase: check ? cleanText(check.confirmation_phrase, 160) : null,
    reason: cleanText(details.reason, 40),
    // Hanya log yang menunggu kode: batas waktu menunggu dan panjang kode.
    ...(row.status === "awaiting_code"
      ? { awaiting_until: cleanIso(details.awaiting_until), code_length: cleanCount(details.code_length) }
      : {}),
    // Hanya log yang menunggu login pengguna: batas waktu dan alamat login (hanya http/https).
    ...(row.status === "awaiting_login"
      ? { awaiting_until: cleanIso(details.awaiting_until), login_url: cleanHttpUrl(details.login_url) }
      : {}),
    // Jenis langkah akun portal yang diserahkan ke pengguna (hanya dari ekstensi, hanya tiga nilai sah).
    ...(fromExtension && cleanHandoffKind(details.handoff_kind) ? { handoff_kind: cleanHandoffKind(details.handoff_kind) } : {}),
    submit_blocked: cleanText(details.submit_blocked, 40),
    remaining_required: cleanRemaining(details.remaining_required),
    // Pertanyaan yang benar-benar bisa dijawab pengguna (sesudah penyaringan UAT-058 dan UAT-027).
    questions: answerableQuestions,
    // Jumlah tertunda hanya ditulis bila log memuatnya (null = tidak diketahui, kunci dihilangkan).
    ...(pendingAfterHints !== null ? { questions_pending: pendingAfterHints } : {}),
    fields_filled: cleanCount(details.fields_filled),
    filled_fields: cleanFilledFields(details.filled_fields),
    screenshots: cleanScreenshots(details.screenshots),
    // Waktu log: dipakai hanya bila teks tanggal valid (bukan NaN).
    logged_at: typeof row.created_at === "string" && !Number.isNaN(Date.parse(row.created_at)) ? row.created_at : null,
    // Log lama: pengguna menandai sendiri "sudah terkirim". `"user" as const` menjaga tipenya literal "user".
    ...(details.manual === true ? { manual: true } : {}),
    ...(details.confirmed_by === "user" ? { confirmed_by: "user" as const } : {}),
    ...(cleanText(details.approval_request_id, 64) ? { approval_request_id: cleanText(details.approval_request_id, 64) } : {}),
    // Penanda bahwa percobaan dikerjakan Ekstensi Browser, bukan worker.
    ...(fromExtension ? { channel: "extension" as const } : {}),
    ...(documents ? { documents_attached: documents } : {}),
    ...(autoConsents.length > 0 ? { auto_consents: autoConsents } : {}),
    ...(nextSteps.length > 0 ? { next_steps: nextSteps } : {}),
    // Worker berhenti dan mengalihkan pengisian ke ekstensi (mis. Google Forms); alasan dan kegagalannya menyusul.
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
/*
 * Rincian agentFactsByJob. Parameter: `rows` = baris `application_logs` mentah (banyak lowongan); `jobIds` = daftar id
 * lowongan yang diminta. Nilai kembali: kamus `{ [job_id]: AgentLogFacts }` untuk percobaan TERBARU tiap lowongan;
 * lowongan tanpa log tidak muncul.
 * Langkah: untuk tiap id (lewati bukan-teks, kosong, atau yang sudah diproses), cari baris terbaru dengan `newestRow`,
 * lalu ubah dengan `agentLogFacts`. Padanan SQL: `SELECT ... WHERE job_id IN (...) ORDER BY created_at DESC` lalu ambil
 * baris pertama per job_id. Efek samping: tidak ada.
 * Kalau diubah: menghapus `|| out[id]` membuat id kembar diproses ulang tanpa guna (hasil tetap sama).
 */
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
  // `?.length ?? 0`: bila `filled_fields` tidak ada, anggap 0 butir. `!!x` mengubah nilai apa pun menjadi true/false.
  return (facts.filled_fields?.length ?? 0) > 0 || !!facts.screenshots?.filled || !!facts.screenshots?.after;
}

// Tiga pesan galat tampilan tangkapan layar: gagal dibuka (umum), berkas tidak ada, dan gambar gagal dimuat.
export const SCREENSHOT_ERROR_TEXT = "Gambar belum bisa dibuka. Coba lagi sebentar lagi.";
export const SCREENSHOT_MISSING_TEXT = "Gambar tidak ditemukan. Mungkin sudah dihapus.";
export const SCREENSHOT_LOAD_FAILED_TEXT = "Gambar tidak bisa dimuat. Tautannya mungkin sudah kedaluwarsa.";

/**
 * Hasil `createSignedUrl` -> tautan yang dipakai, atau pesan galat singkat. Bila tautan bertanda tangan gagal
 * dibuat tetapi worker menyimpan tautan cadangan, tautan itu dipakai (bisa sudah kedaluwarsa; gambar yang gagal
 * dimuat ditangani tampilan).
 */
/*
 * Rincian signedUrlOutcome. Parameter: `res` = hasil `createSignedUrl` dari Supabase (`{ data, error }`);
 * `fallbackUrl` = tautan cadangan dari worker. Nilai kembali: `{ url, fallback }` bila ada tautan yang bisa dipakai,
 * atau `{ error }` berisi pesan. Tipe kembalian `A | B` = salah satu dari dua bentuk; pemanggil membedakannya dengan
 * memeriksa `"url" in hasil` atau `"error" in hasil`.
 * Langkah: (1) tautan bertanda tangan valid dan tidak ada galat -> pakai; (2) bila gagal, pakai tautan cadangan
 * (bisa sudah kedaluwarsa); (3) bila tidak ada keduanya, pilih pesan: regex `/not.?found|404/i` (kata "not found"
 * dengan satu karakter bebas di antaranya, atau "404", tidak peka huruf besar-kecil) -> "Gambar tidak ditemukan",
 * selain itu pesan umum. Efek samping: tidak ada.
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
  // Tanpa nilai teks, jelaskan lewat jenis isian (tidak mengarang nilai).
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
  // `Intl.DateTimeFormat("id-ID", ...)` = pemformat tanggal bahasa Indonesia bawaan JavaScript. Bulan ditulis
  // lengkap ("long"), jam dua digit. `...(timeZone ? { timeZone } : {})` menyisipkan zona waktu hanya bila diberikan
  // (dipakai tes agar hasil tidak bergantung pada zona komputer; bila kosong dipakai zona waktu peramban).
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(t));
}

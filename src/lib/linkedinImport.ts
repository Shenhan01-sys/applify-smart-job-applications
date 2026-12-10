/**
 * linkedinImport.ts : logika murni fitur "Isi profil dari PDF" (PDF profil LinkedIn atau PDF CV): membaca pratinjau dari server, menyusun rencana impor, menyimpan pilihan centang pengguna, lalu menulis hanya yang dipilih.
 *
 * PERAN
 * Backend membaca PDF (dengan AI atau aturan) dan hanya mengembalikan PRATINJAU. Tidak ada yang ditulis ke profil sebelum pengguna mencentang item dan menekan "Tambahkan ke profil". Berkas ini memuat semua logika di antaranya, tanpa React dan tanpa pemanggilan jaringan, sehingga bisa dites dengan `node --test`:
 *
 *   respons server -> parseImportPreview -> buildImportPlan (cek duplikat + validasi) -> pilihan pengguna -> selectionFromPlan -> applyImport (tulis lewat `ImportWriter`)
 *
 * Aturan validasi memakai validator yang sama dengan editor Profil (profileForms.ts), jadi baris hasil impor tidak berbeda dari yang diketik manual. Data yang sudah ada tidak pernah ditimpa: duplikat dilewati, dan hanya kolom kosong yang boleh dilengkapi.
 *
 * POSISI DI ALUR APPLIFY
 * - Halaman Profil (`src/routes/profile.tsx`) dan kartu `src/components/profile/LinkedInImportCard.tsx` memanggil fungsi di sini.
 * - `src/services/automationApi.ts` mengirim PDF ke backend (`POST /api/profile/import/linkedin-pdf`, rute `backend/api/routes/profile-import.ts`); `src/services/linkedinImportService.ts` menyediakan penulis ke Supabase (dan penulis tiruan untuk mode demo) yang diberikan ke `applyImport`.
 * - Memakai `profileForms.ts` (validator dan baris tulis), `apiErrors.ts` (membaca galat API), dan `resumeUpload.ts` (batas ukuran unggahan).
 * - Tes penjaga: `tests/linkedinImport.test.ts`, `linkedinImportEducation.test.ts`, `linkedinImportSkills.test.ts`, `linkedinImportAchievements.test.ts`, `linkedinImportFill.test.ts`, `linkedinImportWiring.test.ts`, `linkedinImportCvUpload.test.ts`, `achievementEditor.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti wizard impor CSV: unggah, pratinjau (dry run) dengan validasi per baris, pengguna memilih baris, baru commit. Penulisan profil dasar memakai upsert (`INSERT ... ON DUPLICATE KEY UPDATE` di MySQL, `updateOrCreate` di Eloquent). `ImportWriter` berperan seperti interface/contract Laravel yang punya dua implementasi: Supabase asli dan tiruan demo.
 *
 * DAFTAR ISI
 * - Teks antarmuka dan pemeriksaan berkas: `LINKEDIN_PDF_*`, `CV_IMPORT_*`, `validateLinkedInPdfFile`, `cvImportEligibility`, `hasPdfMagic`, `describeLinkedInImportError`.
 * - Bentuk pratinjau dan pembacanya: `Preview*`, `ImportPreview`, `parseImportPreview`.
 * - Rencana impor: `ImportItem`, `ImportPlan`, `normKey` dkk., `validateCertification`, `achievementFill`, `buildImportPlan`.
 * - Pilihan: `SECTION_KEYS`, `defaultSelection`, `toggleItem`, `setSectionSelection`, `selectionFromPlan`, `applyProfilePatch`.
 * - Penulisan: `ImportWriter`, `runLimited`, `applyImport`, `summarizeCommit`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa ada pratinjau, tidak langsung disimpan?"
 *    Jawab: hasil bacaan AI bisa salah. Pengguna memeriksa dan memilih (prinsip human-in-the-loop). Persetujuan pemrosesan AI juga dicentang per aksi dan tidak disimpan di penyimpanan browser.
 * 2. "Bagaimana duplikat dikenali?"
 *    Jawab: lewat kunci ternormalkan (`normKey`: huruf kecil, tanpa aksen, tanda baca jadi spasi) per pasangan perusahaan dan posisi, institusi dan jenjang, nama sertifikasi, judul penghargaan, dan `skillKey` untuk skill. Daftar "sudah ada" bertambah tiap item baru, jadi duplikat di dalam PDF yang sama pun tertangkap.
 * 3. "Kalau satu item gagal ditulis?"
 *    Jawab: `applyImport` menjalankan penulisan dengan batas paralel (`runLimited`, bawaan 4), galat ditangkap per item dan dilaporkan di `failed`; item lain tetap tersimpan, dan impor ulang aman karena yang sudah masuk terdeteksi sebagai "Sudah ada".
 * 4. "Kenapa validator-nya dipakai ulang dari editor Profil?"
 *    Jawab: supaya satu sumber aturan; baris impor dan baris ketikan manual lolos syarat yang sama.
 */
/**
 * Impor profil dari PDF LinkedIn, sisi frontend. Server (POST /api/profile/import/linkedin-pdf, lihat
 * backend/api/routes/profile-import.ts) hanya mengembalikan PRATINJAU; tidak ada yang ditulis ke database sebelum
 * pengguna mencentang item dan menekan "Tambahkan ke profil". Berkas ini memuat logika murni di antara keduanya:
 *
 *   respons server -> parseImportPreview -> buildImportPlan (cek duplikat + validasi) -> pilihan pengguna
 *   -> selectionFromPlan -> applyImport (tulis lewat profileService yang sudah ada)
 *
 * Aturan validasi memakai validator yang sama dengan editor Profil (profileForms.ts), jadi baris yang masuk
 * tidak berbeda dari yang diketik manual. Duplikat dilewati dan ditampilkan sebagai "Sudah ada": profil yang
 * sudah terisi tidak pernah ditimpa. Tanpa impor selain berkas lib lain, supaya bisa dites dengan `node --test`.
 */
// Dari profileForms.ts: batas panjang penghargaan, daftar kategori skill dan tingkat kemahiran, pembangun baris profil, pemformat bulan-tahun, validator tiap seksi, dan tipe baris tulis (`type` = hanya tipe, hilang saat kompilasi). Ekstensi `.ts` eksplisit supaya jalan di bawah `node --test`.
import {
  ACHIEVEMENT_DESCRIPTION_MAX,
  ACHIEVEMENT_ISSUER_MAX,
  PROFICIENCY_LEVELS,
  SKILL_CATEGORIES,
  buildProfileRow,
  formatMonthYear,
  toMonthInput,
  validateAchievement,
  validateEducation,
  validateExperience,
  validateSkill,
  type AchievementRow,
  type EducationRow,
  type ExperienceRow,
  type ProfileFormData,
  type SkillRow,
} from "./profileForms.ts";
// Dari apiErrors.ts: membaca galat API (kode, status HTTP, pesan server) menjadi bentuk seragam.
import { parseApiError } from "./apiErrors.ts";
// Dari resumeUpload.ts: batas ukuran unggahan CV, dipakai ulang sebagai batas PDF impor.
import { RESUME_MAX_BYTES } from "./resumeUpload.ts";

// ---------------------------------------------------------------------------------------------
// Teks antarmuka dan unggahan
// ---------------------------------------------------------------------------------------------

// Kelompok teks antarmuka kartu impor: petunjuk, catatan privasi, teks persetujuan AI, dan pesan untuk jalur "isi profil dari CV" (dialog, sedang membaca, dilewati). Semuanya jujur soal satu hal: belum ada yang ditambahkan sampai pengguna menekan Tambahkan ke profil.
/** Petunjuk satu baris di kartu impor. */
export const LINKEDIN_PDF_HINT = "Unggah PDF profil LinkedIn (buka profilmu, pilih Lainnya (More), lalu Simpan ke PDF (Save to PDF)) atau PDF CV biasa yang berisi teks, bukan hasil pindai.";
export const LINKEDIN_PDF_PRIVACY = "PDF dikirim ke server untuk membuat pratinjau profil. Belum ada yang ditambahkan sampai kamu memilih item dan menekan Tambahkan ke profil.";
/** Consent is per action and intentionally never remembered in browser storage. */
export const AI_CV_CONSENT_TEXT = "Saya setuju isi CV, termasuk PDF/gambar yang perlu OCR, diproses layanan AI untuk membuat pratinjau profil.";
/**
 * Header HTTP persetujuan pemrosesan AI. Bila `consented` true, kirim `x-ai-consent: true`; selain itu header kosong. Backend menolak permintaan tanpa header ini dengan kode `ai_consent_required`. Persetujuan dikirim per aksi, tidak disimpan. `Record<string, string>` = objek dengan kunci dan nilai teks.
 */
export function aiCvConsentHeaders(consented: boolean): Record<string, string> {
  return consented ? { "x-ai-consent": "true" } : {};
}
/** Satu unggahan melakukan dua hal: kartu ini menjelaskannya, supaya pengguna tidak mengunggah dua kali. */
export const LINKEDIN_PDF_CV_NOTE = "Tidak perlu mengunggah dua kali: PDF yang kamu unggah di kartu CV untuk Dilampirkan otomatis dibaca juga di sini.";
/** Tambahan petunjuk di kartu CV untuk Dilampirkan. */
export const RESUME_IMPORT_HINT = "PDF bisa diproses layanan AI setelah kamu mencentang persetujuan. Kamu memeriksa pratinjau sebelum menambahkan data; CV tetap dilampirkan jika proses AI dilewati.";
export const CV_IMPORT_DIALOG_TITLE = "Isi profil dari CV ini?";
export const CV_IMPORT_DIALOG_HINT = "CV kamu sudah tersimpan. Centang data yang mau ditambahkan ke profil. Data yang sudah ada tidak ditimpa, dan belum ada yang tersimpan sampai kamu menekan Tambahkan ke profil.";
export const CV_IMPORT_READING = "CV tersimpan. Isinya sedang dibaca untuk mengisi profil...";
export const CV_IMPORT_SKIPPED_NOT_PDF = "CV tersimpan. Isi profil otomatis hanya untuk berkas PDF; isi profilmu manual atau unggah versi PDF.";
export const CV_IMPORT_SKIPPED_BLOCKED = "CV tersimpan. Isi profil otomatis dilewati karena profilmu belum termuat penuh. Muat ulang halaman, lalu unggah PDF di kartu Impor.";
export const CV_IMPORT_SKIPPED_BUSY = "CV tersimpan. Impor lain sedang berjalan, jadi isi profil otomatis dilewati.";
/** Awalan pesan bila CV sudah tersimpan tetapi isinya gagal dibaca. */
export const CV_IMPORT_FAILED_PREFIX = "CV tersimpan, tetapi isinya belum bisa dibaca untuk mengisi profil.";

/**
 * Menyusun pesan bila CV sudah tersimpan tetapi isinya gagal dibaca: awalan tetap + alasan, lalu `trim`. Unggahan tidak dibatalkan; pengguna tahu CV-nya aman.
 */
/** Pesan pendek untuk CV yang tersimpan tetapi impornya gagal: unggahan tidak dibatalkan, alasannya ikut ditulis. */
export const describeCvImportFailure = (reason: string): string => `${CV_IMPORT_FAILED_PREFIX} ${reason}`.trim();

/**
 * Menentukan apakah CV yang baru diunggah boleh dibaca otomatis. Nilai kembali: `{ eligible: true }` atau `{ eligible: false, message }` (tipe gabungan, dibedakan dari nilai `eligible`).
 *
 * Langkah: ambil tipe MIME tanpa parameter (`split(";")[0]`, mis. buang "; charset=..."), `trim`, huruf kecil; cek nama berakhiran ".pdf" (regex `/\.pdf$/i`: titik literal lalu pdf di akhir, tanpa membedakan huruf besar kecil). Dianggap PDF bila MIME application/pdf, atau MIME kosong/octet-stream tetapi namanya .pdf (beberapa sistem tidak memberi MIME yang benar).
 */
/**
 * Apakah CV yang baru diunggah boleh dibaca otomatis? Hanya PDF (aturan yang sama dengan kartu impor). DOC dan DOCX
 * tersimpan sebagai CV lampiran tetapi tidak dibaca.
 */
export function cvImportEligibility(file: PdfFileInfo): { eligible: true } | { eligible: false; message: string } {
  const mime = String(file?.type ?? "").split(";")[0].trim().toLowerCase();
  const byName = /\.pdf$/i.test(String(file?.name ?? "").trim());
  const isPdf = mime === "application/pdf" || ((mime === "" || mime === "application/octet-stream") && byName);
  if (!isPdf) return { eligible: false, message: CV_IMPORT_SKIPPED_NOT_PDF };
  return { eligible: true };
}
// Disimpan di kolom database; mengubah nilainya membuat skill hasil impor lama dan baru tampak berbeda sumber.
/** Nilai kolom `user_skills.source` untuk skill dari PDF (skill yang diketik di UI memakai "manual"). */
export const IMPORTED_SKILL_SOURCE = "linkedin_pdf";
// Batas ukuran PDF impor sama dengan batas unggah CV (5 MB), diambil dari resumeUpload.ts supaya keduanya tidak berbeda.
export const LINKEDIN_PDF_MAX_BYTES = RESUME_MAX_BYTES;
// 120_000 = 120.000 milidetik (2 menit); garis bawah hanya pemisah angka agar mudah dibaca. Dipakai `AbortSignal.timeout` di service.
/** Batas tunggu jawaban server (ms). Server berhenti menunggu AI setelah 40 detik dan OCR setelah 45 detik. */
export const LINKEDIN_IMPORT_TIMEOUT_MS = 120_000;

/**
 * Bentuk minimal berkas (nama, ukuran, tipe) yang diperiksa. Dibuat sendiri, bukan tipe `File` browser, supaya fungsi pemeriksa bisa dites di Node tanpa browser.
 */
export interface PdfFileInfo {
  name: string;
  size: number;
  type: string;
}

/**
 * Hasil pemeriksaan: `{ ok: true }` atau `{ ok: false, reason }`. Tipe gabungan yang dibedakan oleh `ok`: setelah `if (r.ok)`, TypeScript tahu `reason` ada di cabang lain.
 */
export type PdfCheck = { ok: true } | { ok: false; reason: string };

/**
 * Pemeriksaan cepat di browser sebelum PDF dikirim; server memeriksa ulang.
 *
 * Langkah: ukuran harus angka terbatas dan lebih dari 0 (`Number.isFinite`); tipe harus PDF (aturan MIME/nama yang sama dengan `cvImportEligibility`); ukuran tidak boleh melebihi batas. Setiap penolakan membawa alasan siap tampil.
 * Efek samping: tidak ada.
 */
/** Pemeriksaan cepat di browser sebelum PDF dikirim. Server memeriksa ulang (penanda %PDF, ukuran). */
export function validateLinkedInPdfFile(file: PdfFileInfo): PdfCheck {
  const size = Number(file?.size);
  if (!Number.isFinite(size) || size <= 0) return { ok: false, reason: "Berkas kosong. Pilih PDF lain." };
  const mime = String(file?.type ?? "").split(";")[0].trim().toLowerCase();
  const byName = /\.pdf$/i.test(String(file?.name ?? "").trim());
  const isPdf = mime === "application/pdf" || ((mime === "" || mime === "application/octet-stream") && byName);
  if (!isPdf) return { ok: false, reason: "Berkas harus PDF. Pakai PDF profil LinkedIn (Lainnya, Simpan ke PDF) atau PDF CV biasa." };
  if (size > LINKEDIN_PDF_MAX_BYTES) return { ok: false, reason: "Ukuran PDF terlalu besar, maksimal 5 MB." };
  return { ok: true };
}

/**
 * True bila teks awal berkas diawali "%PDF", penanda tetap di awal setiap PDF (disebut magic bytes). Komentar lama menyebut "lima byte"; yang diperiksa adalah empat karakter "%PDF".
 */
/** Lima byte pertama berkas sebagai teks. PDF sungguhan selalu diawali "%PDF". */
export const hasPdfMagic = (head: string): boolean => typeof head === "string" && head.startsWith("%PDF");

/**
 * Mengubah detik tunggu menjadi teks: kosong atau nol -> "beberapa saat lagi"; di bawah 90 detik -> "N detik"; selain itu menit (dibulatkan ke atas dengan `Math.ceil`). Dipakai pesan batas laju (`rate_limited`).
 */
const waitText = (sec: number | undefined): string => {
  if (!sec || sec <= 0) return "beberapa saat lagi";
  if (sec < 90) return `${Math.ceil(sec)} detik`;
  return `${Math.ceil(sec / 60)} menit`;
};

/**
 * Mengubah galat impor menjadi pesan untuk pengguna.
 *
 * Urutan: (1) timeout atau abort -> "Server terlalu lama"; (2) galat berkode `api_not_configured` -> pesan aslinya; (3) kode dari server lewat `switch (e.code)` (persetujuan AI, bukan PDF, kosong, terlalu besar, tidak terbaca, terlalu panjang, OCR tidak tersedia, tanpa teks, tak ada data, batas laju, dan seterusnya); (4) status HTTP 401 dan 413; (5) galat jaringan (regex pada teks galat); (6) status 5xx; (7) pesan server; (8) teks `fallback`.
 * Parameter `fallback` punya nilai bawaan. Efek samping: tidak ada. Tes memeriksa tiap `case "<kode>"` ada di sini dan di backend.
 */
/** Pesan untuk pengguna dari kode galat server (lihat daftar kode di backend/api/routes/profile-import.ts). */
export function describeLinkedInImportError(err: unknown, fallback = "PDF belum bisa diimpor. Coba lagi."): string {
  const name = (err as { name?: unknown } | null)?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return "Server terlalu lama menjawab. PDF yang panjang butuh waktu; coba lagi sebentar lagi.";
  }
  if (err instanceof Error && (err as { code?: unknown }).code === "api_not_configured") return err.message;
  const e = parseApiError(err);
  switch (e.code) {
    case "ai_consent_required":
      return "Centang persetujuan pemrosesan CV oleh layanan AI sebelum memulai impor.";
    case "not_pdf":
      return "Berkas ini bukan PDF. Pakai PDF profil LinkedIn (Lainnya, Simpan ke PDF) atau PDF CV biasa.";
    case "empty_file":
      return "Berkas kosong. Pilih PDF lain.";
    case "file_too_large":
      return "Ukuran PDF terlalu besar, maksimal 5 MB.";
    case "pdf_unreadable":
      return "PDF tidak bisa dibaca. PDF yang rusak atau dikunci kata sandi tidak didukung.";
    case "pdf_too_long":
      return "PDF terlalu panjang untuk CV atau profil LinkedIn. Pastikan itu PDF CV atau profilmu.";
    case "ocr_unavailable":
      return "PDF ini berupa gambar, dan pembaca teks gambar (OCR) sedang tidak tersedia. Coba lagi beberapa menit lagi. Bila tetap gagal, unduh ulang CV dari Canva sebagai PDF Standar tanpa opsi Ratakan PDF.";
    case "pdf_no_text":
      return "Teks di PDF ini tidak bisa dibaca karena isinya berupa gambar (hasil pindai, atau CV Canva yang diunduh dengan opsi Ratakan PDF). Unduh ulang dari Canva sebagai PDF Standar tanpa Ratakan PDF, atau dari LinkedIn: Lainnya, Simpan ke PDF.";
    case "nothing_found":
      return "Tidak ada data profil yang bisa dibaca dari PDF ini. Pastikan itu PDF CV atau PDF profil LinkedIn, dan bukan hasil pindai.";
    case "rate_limited":
      return `Terlalu banyak impor dalam waktu singkat. Coba lagi dalam ${waitText(e.retryAfterSec)}.`;
    case "rate_limit_check_failed":
      return "Batas impor tidak dapat diperiksa saat ini. Coba lagi nanti.";
    case "bad_response":
      return "Jawaban server tidak dikenali. Coba lagi, atau isi profil secara manual.";
  }
  if (e.status === 401) return "Sesi login berakhir atau belum masuk. Masuk lagi, lalu ulangi.";
  if (e.status === 413) return "Ukuran PDF terlalu besar, maksimal 5 MB.";
  if (e.rawText && /failed to fetch|networkerror|load failed|network request failed/i.test(e.rawText)) {
    return "Server Applify tidak dapat dihubungi. Periksa koneksi internetmu, lalu coba lagi.";
  }
  if (e.status !== undefined && e.status >= 500) return `${fallback} Server sedang bermasalah. Coba lagi beberapa saat lagi.`;
  if (e.serverMessage) return `${fallback} (${e.serverMessage})`;
  return fallback;
}

// ---------------------------------------------------------------------------------------------
// Bentuk pratinjau dari server
// ---------------------------------------------------------------------------------------------

/**
 * Kolom profil dasar yang bisa diisi dari PDF: nama lengkap, posisi terakhir, lokasi, alamat LinkedIn.
 */
export type BasicField = "full_name" | "current_title" | "location" | "linkedin_url";

/**
 * Bagian profil dasar dari pratinjau server; semua bisa null bila PDF tidak memuatnya.
 */
export interface PreviewProfile {
  full_name: string | null;
  current_title: string | null;
  location: string | null;
  linkedin_url: string | null;
}

/**
 * Satu pengalaman kerja dari pratinjau. `start_date` dan `end_date` berupa teks tanggal; `notes` catatan dari server (mis. bulan yang tidak tercantum).
 */
export interface PreviewExperience {
  company_name: string;
  role_title: string;
  employment_type: string;
  location_type: string;
  start_date: string;
  end_date: string | null;
  is_current: boolean;
  description: string | null;
  notes: string[];
}

/**
 * Satu riwayat pendidikan dari pratinjau (tahun mulai wajib angka; IPK dan skala opsional).
 */
export interface PreviewEducation {
  institution: string;
  degree: string;
  field_of_study: string | null;
  start_year: number;
  end_year: number | null;
  is_current: boolean;
  /** IPK dan skalanya dari CV; null bila CV tidak mencantumkannya (atau server lama belum mengirim). */
  gpa: number | null;
  max_gpa: number | null;
  notes: string[];
}

/**
 * Satu sertifikasi dari pratinjau (nama dan penerbit).
 */
export interface PreviewCertification {
  name: string;
  issuer: string;
}

/**
 * Kategori penghargaan yang diterima impor: hanya "award" dan "publication". Kategori "other" khusus editor Profil. Teks tipe ini dijaga tes dan harus sama dengan backend.
 */
/** Nilai kolom `achievements.category`: seksi "Honors-Awards" PDF = award, seksi "Publications" = publication. */
export type AchievementCategory = "award" | "publication";

/**
 * Satu penghargaan atau publikasi dari pratinjau. `url` opsional (`?`) karena server lama belum mengirimnya.
 */
export interface PreviewAchievement {
  title: string;
  category: AchievementCategory;
  issuer: string | null;
  /** `YYYY-MM-DD` (selalu tanggal 1), null bila PDF tidak mencantumkan tanggal */
  achievement_date: string | null;
  description: string | null;
  /** tautan http(s) yang tertulis di PDF; null bila tidak ada atau server lama belum mengirim */
  url?: string | null;
  notes: string[];
}

/**
 * Satu skill dari pratinjau: nama, kategori, dan tingkat kemahiran 1 sampai 5.
 */
export interface PreviewSkill {
  name: string;
  category: string;
  proficiency_level: number;
}

/**
 * Pratinjau lengkap dari server setelah dibersihkan: profil dasar, lima daftar seksi, `meta` (metode "ai" atau "rules", model, jumlah halaman, terpotong atau tidak, jumlah item yang dibuang server), dan `warnings`.
 */
export interface ImportPreview {
  profile: PreviewProfile;
  experiences: PreviewExperience[];
  education: PreviewEducation[];
  certifications: PreviewCertification[];
  achievements: PreviewAchievement[];
  skills: PreviewSkill[];
  meta: { method: "ai" | "rules"; model: string | null; pages: number; truncated: boolean; dropped: number };
  warnings: string[];
}

// Enam pembaca kecil untuk data yang tidak dipercaya (JSON dari server bertipe `unknown`). `obj`: objek biasa atau null. `list`: array atau array kosong. `text`: teks yang di-`trim` atau "". `textOrNull`: teks tidak kosong atau null. `numberOrNull`: angka terbatas atau null. `strings`: hanya teks tidak kosong (type guard `x is string`).
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const textOrNull = (v: unknown): string | null => text(v) || null;
const numberOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strings = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === "string" && x.trim() !== "");

/**
 * Membaca jawaban server `{ success, preview }` menjadi `ImportPreview`, atau null bila bentuknya tidak dikenal.
 *
 * Langkah: pastikan `success === true` dan `preview` objek; ambil profil, meta, dan jumlah item yang dibuang server per seksi (dijumlahkan dengan `reduce`); untuk tiap seksi, lewati (`continue`) item cacat (tanpa kolom wajib) dan salin sisanya dengan nilai bawaan bila kolom opsional kosong (jenis pekerjaan "full-time", tempat kerja "on-site", kategori skill "technical", kemahiran 3).
 * Parameter `raw` bertipe `unknown` supaya pemanggil tidak bisa lupa memeriksa. Efek samping: tidak ada. Kalau diubah: item cacat yang lolos baru ketahuan di `buildImportPlan` (validasi kedua).
 */
/**
 * Membaca jawaban server `{ success, preview }`. Bentuk yang tidak dikenal menghasilkan null; item yang cacat
 * dibuang satu per satu, sisanya tetap dipakai. Isi tetap divalidasi lagi oleh buildImportPlan.
 */
export function parseImportPreview(raw: unknown): ImportPreview | null {
  const body = obj(raw);
  const p = obj(body?.preview);
  if (!body || body.success !== true || !p) return null;

  const profile = obj(p.profile) ?? {};
  const meta = obj(p.meta) ?? {};
  const dropped = obj(meta.dropped) ?? {};
  // Menjumlahkan jumlah item yang dibuang server dari kelima seksi. `Number(x) || 0` mengubah nilai tak terbaca menjadi 0.
  const droppedTotal = ["experiences", "education", "certifications", "achievements", "skills"].reduce((n, k) => n + (Number(dropped[k]) || 0), 0);

  const experiences: PreviewExperience[] = [];
  for (const item of list(p.experiences)) {
    const e = obj(item);
    if (!e || !text(e.company_name) || !text(e.role_title) || !text(e.start_date)) continue;
    experiences.push({
      company_name: text(e.company_name),
      role_title: text(e.role_title),
      employment_type: text(e.employment_type) || "full-time",
      location_type: text(e.location_type) || "on-site",
      start_date: text(e.start_date),
      end_date: textOrNull(e.end_date),
      is_current: e.is_current === true,
      description: textOrNull(e.description),
      notes: strings(e.notes),
    });
  }

  const education: PreviewEducation[] = [];
  for (const item of list(p.education)) {
    const e = obj(item);
    if (!e || !text(e.institution) || !text(e.degree) || typeof e.start_year !== "number") continue;
    // IPK dan skalanya hanya dipakai berpasangan, sama seperti kolom `education.gpa` dan `max_gpa`.
    const gpa = numberOrNull(e.gpa);
    const maxGpa = numberOrNull(e.max_gpa);
    education.push({
      institution: text(e.institution),
      degree: text(e.degree),
      field_of_study: textOrNull(e.field_of_study),
      start_year: e.start_year,
      end_year: typeof e.end_year === "number" ? e.end_year : null,
      is_current: e.is_current === true,
      gpa: gpa !== null && maxGpa !== null ? gpa : null,
      max_gpa: gpa !== null && maxGpa !== null ? maxGpa : null,
      notes: strings(e.notes),
    });
  }

  // Sertifikasi: nama wajib, penerbit boleh kosong (jadi teks kosong).
  const certifications: PreviewCertification[] = [];
  for (const item of list(p.certifications)) {
    const c = obj(item);
    if (!c || !text(c.name)) continue;
    certifications.push({ name: text(c.name), issuer: text(c.issuer) });
  }

  // Penghargaan: judul wajib dan kategori harus tepat "award" atau "publication"; selain itu item dibuang.
  const achievements: PreviewAchievement[] = [];
  for (const item of list(p.achievements)) {
    const a = obj(item);
    if (!a || !text(a.title) || (a.category !== "award" && a.category !== "publication")) continue;
    achievements.push({
      title: text(a.title),
      category: a.category,
      issuer: textOrNull(a.issuer),
      achievement_date: textOrNull(a.achievement_date),
      description: textOrNull(a.description),
      url: textOrNull(a.url),
      notes: strings(a.notes),
    });
  }

  // Skill: nama wajib; kategori kosong -> "technical"; kemahiran bukan angka -> 3.
  const skills: PreviewSkill[] = [];
  for (const item of list(p.skills)) {
    const s = obj(item);
    if (!s || !text(s.name)) continue;
    skills.push({ name: text(s.name), category: text(s.category) || "technical", proficiency_level: Number(s.proficiency_level) || 3 });
  }

  return {
    profile: {
      full_name: textOrNull(profile.full_name),
      current_title: textOrNull(profile.current_title),
      location: textOrNull(profile.location),
      linkedin_url: textOrNull(profile.linkedin_url),
    },
    experiences,
    education,
    certifications,
    achievements,
    skills,
    // Metode diperlakukan "rules" hanya bila tepat bernilai itu, selain itu "ai"; `dropped` sudah berupa total.
    meta: {
      method: meta.method === "rules" ? "rules" : "ai",
      model: textOrNull(meta.model),
      pages: Number(meta.pages) || 0,
      truncated: meta.truncated === true,
      dropped: droppedTotal,
    },
    warnings: strings(p.warnings),
  };
}

// ---------------------------------------------------------------------------------------------
// Rencana impor: duplikat, validasi, label
// ---------------------------------------------------------------------------------------------

/**
 * Baris `certifications` yang ditulis; `user_id` ditambahkan layanan profil saat menyimpan, `is_verified` selalu false untuk data impor.
 */
/** Baris `certifications` yang ditulis (kolom lain dibiarkan kosong, user_id ditambahkan layanan). */
export interface CertificationRow {
  name: string;
  issuer: string;
  is_verified: boolean;
}

// Batas panjang nama sertifikasi (200) dan penerbit (120) pada kolom database.
export const CERT_NAME_MAX = 200;
export const CERT_ISSUER_MAX = 120;

// Ekspor ulang (`export { ... } from`): konstanta dan validator penghargaan didefinisikan di profileForms.ts, dan modul ini hanya meneruskannya agar pemakai impor tidak perlu tahu letaknya. Validator tidak boleh ditulis dua kali (dijaga tes). `export type { ... }` meneruskan tipe saja.
// Aturan, batas, dan tipe baris penghargaan dan publikasi ada di profileForms.ts, satu sumber untuk editor Profil
// dan impor ini. Diekspor ulang di sini supaya pemakai impor tidak perlu tahu letaknya.
export { ACHIEVEMENT_DESCRIPTION_MAX, ACHIEVEMENT_ISSUER_MAX, ACHIEVEMENT_TITLE_MAX, validateAchievement } from "./profileForms.ts";
export type { AchievementRow } from "./profileForms.ts";

// Label tampilan kategori untuk baris detail di pratinjau.
const ACHIEVEMENT_LABELS: Record<AchievementCategory, string> = { award: "Penghargaan", publication: "Publikasi" };

/**
 * Status satu item di rencana impor: "new" (lolos dan belum ada), "update" (sudah ada tetapi ada kolom kosong yang bisa dilengkapi), "duplicate" (sudah ada, dilewati), "invalid" (tidak lolos validator, dilewati).
 */
export type ItemStatus = "new" | "update" | "duplicate" | "invalid";

/**
 * Kolom penghargaan yang masih kosong di profil dan bisa diisi dari PDF. Hanya kolom kosong yang masuk ke sini:
 * yang sudah terisi tidak pernah ditimpa.
 */
export interface AchievementPatch {
  description?: string;
  issuer?: string;
  achievement_date?: string;
  url?: string;
}

/** Pembaruan satu baris `achievements` yang sudah ada (judul sama). */
export interface AchievementFill {
  id: string;
  patch: AchievementPatch;
}

// Nama kolom penghargaan dalam bahasa Indonesia untuk teks "Melengkapi deskripsi, tanggal". `Record<keyof AchievementPatch, string>` memaksa semua kolom punya label.
const ACHIEVEMENT_PATCH_LABELS: Record<keyof AchievementPatch, string> = {
  description: "deskripsi",
  issuer: "penyelenggara",
  achievement_date: "tanggal",
  url: "tautan",
};

/**
 * Satu baris di layar pratinjau. Tipe generik `Row` = bentuk baris yang akan ditulis untuk seksi itu (pengalaman, pendidikan, dst.); `row` null bila item tidak akan ditulis (duplikat, tidak valid, atau pembaruan yang memakai `fill`).
 */
export interface ImportItem<Row> {
  /** unik di seluruh rencana, dipakai sebagai kunci pilihan */
  key: string;
  status: ItemStatus;
  title: string;
  detail: string;
  /** catatan dari server atau validator, mis. bulan yang tidak tercantum di PDF */
  notes: string[];
  /** alasan bila status bukan "new" */
  reason: string;
  /** baris siap tulis; null bila status bukan "new" */
  row: Row | null;
  /** hanya status "update": kolom kosong di baris yang sudah ada yang akan diisi */
  fill?: AchievementFill;
}

/** Baris `achievements` dari impor: baris editor Profil ditambah `url` (kolom ada di database, editor tidak memakainya). */
export type ImportedAchievementRow = AchievementRow & { url?: string };

/**
 * Satu kolom profil dasar yang akan diisi: nama kolom dan nilainya.
 */
export interface BasicPatchItem {
  field: BasicField;
  value: string;
}

/**
 * Rencana impor lengkap: satu daftar `ImportItem` per seksi. `Array<X>` sama dengan `X[]`.
 */
export interface ImportPlan {
  basic: Array<ImportItem<BasicPatchItem>>;
  experiences: Array<ImportItem<ExperienceRow>>;
  education: Array<ImportItem<EducationRow>>;
  certifications: Array<ImportItem<CertificationRow>>;
  achievements: Array<ImportItem<ImportedAchievementRow>>;
  skills: Array<ImportItem<SkillRow>>;
}

// `Partial<Record<BasicField, unknown>>` = objek dengan sebagian kolom profil dasar, nilainya bebas. Semua bidang bertipe longgar (`unknown`) karena baris dari database dan state halaman sama-sama dipakai sebagai masukan.
/** Isi profil yang sudah ada, untuk mendeteksi duplikat. Bentuknya longgar: baris database dan state halaman sama-sama cocok. */
export interface ExistingProfile {
  basic: Partial<Record<BasicField, unknown>>;
  experiences: Array<{ company_name?: unknown; role_title?: unknown }>;
  education: Array<{ institution?: unknown; degree?: unknown }>;
  certifications: Array<{ name?: unknown }>;
  /** `id` dan kolom isi dipakai untuk melengkapi kolom kosong (bukan menambah baris) saat judulnya sama. */
  achievements: Array<{ id?: unknown; title?: unknown; description?: unknown; issuer?: unknown; achievement_date?: unknown; url?: unknown }>;
  skills: Array<{ name?: unknown }>;
}

// Profil kosong, nilai bawaan `buildImportPlan` (semua item dianggap belum ada).
export const EMPTY_EXISTING: ExistingProfile = { basic: {}, experiences: [], education: [], certifications: [], achievements: [], skills: [] };

/**
 * Kunci perbandingan nama: huruf kecil, tanpa aksen, tanda baca menjadi spasi, spasi berlebih dirapikan; `+` dan `#` dipertahankan.
 *
 * Langkah: `normalize("NFKD")` memecah huruf beraksen jadi huruf dasar dan tanda; `replace(/\p{M}+/gu, "")` membuang tanda itu (`\p{M}` = karakter tanda Unicode, flag `u` mengaktifkan properti Unicode, flag `g` semua kemunculan); `toLowerCase`; `replace(/[^\p{L}\p{N}+#]+/gu, " ")` mengganti segala deretan selain huruf, angka, `+`, `#` dengan satu spasi; `trim`.
 * Contoh: "Universitas Gadjah Mada!" menjadi "universitas gadjah mada". Nilai bukan teks menjadi "".
 */
/**
 * Kunci perbandingan nama: huruf kecil, tanpa aksen, tanda baca jadi spasi, tetapi `+` dan `#` dipertahankan
 * supaya "C++ Developer" dan "C# Developer" tidak dianggap sama.
 */
export function normKey(s: unknown): string {
  return String(typeof s === "string" ? s : "")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();
}

/** Nama skill dibandingkan seperti validateSkill: huruf kecil, spasi dirapikan, tanda baca TETAP ("C++" bukan "C#"). */
export const skillKey = (s: unknown): string => String(typeof s === "string" ? s : "").trim().replace(/\s+/g, " ").toLowerCase();

// Kunci pasangan "perusahaan|posisi" dan "institusi|jenjang" untuk mendeteksi duplikat; garis tegak sebagai pemisah supaya "ab|c" tidak sama dengan "a|bc".
export const experienceKey = (company: unknown, title: unknown): string => `${normKey(company)}|${normKey(title)}`;
export const educationKey = (institution: unknown, degree: unknown): string => `${normKey(institution)}|${normKey(degree)}`;

// Label tampil dan urutan tampil kolom profil dasar.
const BASIC_LABELS: Record<BasicField, string> = {
  full_name: "Nama lengkap",
  current_title: "Posisi atau jabatan terakhir",
  location: "Lokasi",
  linkedin_url: "Alamat LinkedIn",
};
const BASIC_ORDER: BasicField[] = ["full_name", "current_title", "location", "linkedin_url"];

// Tiga pembantu kecil: pesan galat pertama yang tidak kosong dari objek galat validator (`Object.values(...).find`); nama tampil kategori skill; nama tampil tingkat kemahiran (cadangan: nilai aslinya).
const firstError = (errors: Record<string, string | undefined>): string => Object.values(errors).find((m) => !!m) ?? "Data tidak valid.";
const categoryLabel = (v: string) => SKILL_CATEGORIES.find((c) => c.value === v)?.label ?? v;
const levelLabel = (v: number) => PROFICIENCY_LEVELS.find((l) => l.value === v)?.label ?? String(v);

/**
 * Memvalidasi satu sertifikasi: nama wajib dan maksimal 200 karakter, penerbit maksimal 120. Nilai kembali: `{ ok: true, row }` atau `{ ok: false, reason }`.
 */
export function validateCertification(c: { name: unknown; issuer: unknown }): { ok: true; row: CertificationRow } | { ok: false; reason: string } {
  const name = text(c.name);
  const issuer = text(c.issuer);
  if (!name) return { ok: false, reason: "Nama sertifikasi kosong." };
  if (name.length > CERT_NAME_MAX) return { ok: false, reason: `Nama sertifikasi maksimal ${CERT_NAME_MAX} karakter.` };
  if (issuer.length > CERT_ISSUER_MAX) return { ok: false, reason: `Penerbit maksimal ${CERT_ISSUER_MAX} karakter.` };
  return { ok: true, row: { name, issuer, is_verified: false } };
}

// True bila nilai bukan teks atau hanya spasi.
const isBlank = (v: unknown): boolean => typeof v !== "string" || v.trim() === "";

/**
 * Mencari kolom kosong pada penghargaan yang sudah ada (judul sama) yang bisa diisi dari PDF.
 *
 * Parameter: `a` item pratinjau, `rows` baris yang sudah ada dengan judul itu, `used` id baris yang sudah dipakai item lain di impor ini, `now` tanggal acuan (bisa diisi tes).
 * Langkah: (1) susun `want`, kolom dari PDF yang valid: deskripsi dan penyelenggara tidak melebihi batas, tanggal lolos validator penghargaan editor Profil (jadi tanggal masa depan tertolak), tautan http(s) tanpa spasi dan maksimal 500 karakter; (2) untuk tiap baris yang punya id dan belum dipakai, kumpulkan kolom `want` yang di baris itu masih kosong; (3) baris pertama yang punya kolom untuk diisi dikembalikan sebagai `{ id, patch }`.
 * Nilai kembali null bila tidak ada yang bisa diisi (duplikat murni). `Object.keys(want) as Array<keyof AchievementPatch>` = penegasan tipe, karena `Object.keys` mengembalikan `string[]`.
 */
/**
 * Kolom kosong di baris yang sudah ada (judul sama) yang bisa diisi dari PDF. Baris pertama yang punya kolom kosong
 * dan belum dipakai item lain di impor ini yang dipilih; tidak ada yang punya kolom kosong untuk diisi = null (duplikat).
 * Nilai dari PDF dicek dengan validator yang sama dengan editor Profil, jadi tanggal masa depan dan teks terlalu
 * panjang tidak pernah ikut.
 */
function achievementFill(a: PreviewAchievement, rows: ExistingProfile["achievements"], used: ReadonlySet<string>, now: Date): AchievementFill | null {
  const want: AchievementPatch = {};
  const description = text(a.description);
  if (description && description.length <= ACHIEVEMENT_DESCRIPTION_MAX) want.description = description;
  const issuer = text(a.issuer);
  if (issuer && issuer.length <= ACHIEVEMENT_ISSUER_MAX) want.issuer = issuer;
  if (a.achievement_date) {
    const date = validateAchievement({ title: a.title, category: a.category, issuer: null, achievement_date: a.achievement_date, description: null }, now);
    if (date.ok && date.row.achievement_date) want.achievement_date = date.row.achievement_date;
  }
  const url = text(a.url);
  if (/^https?:\/\/\S+$/i.test(url) && url.length <= 500) want.url = url;
  for (const row of rows) {
    const id = typeof row.id === "string" ? row.id : "";
    if (!id || used.has(id)) continue;
    const patch: AchievementPatch = {};
    for (const field of Object.keys(want) as Array<keyof AchievementPatch>) {
      if (isBlank(row[field])) patch[field] = want[field];
    }
    if (Object.keys(patch).length > 0) return { id, patch };
  }
  return null;
}

/**
 * Menyusun rencana impor dari pratinjau dan isi profil yang sudah ada.
 *
 * Parameter: `preview` hasil `parseImportPreview`; `existing` isi profil sekarang (bawaan kosong); `now` tanggal acuan validasi (bawaan sekarang, bisa diisi tes). Nilai kembali: `ImportPlan` dengan kunci item `basic:<kolom>`, `exp:<n>`, `edu:<n>`, `cert:<n>`, `ach:<n>`, `skill:<n>`.
 * Tiap seksi dikerjakan dengan pola sama: hitung kunci perbandingan; bila sudah ada -> "duplicate"; susun masukan validator editor Profil; bila gagal -> "invalid" dengan alasan; bila lolos -> tambahkan kuncinya ke daftar "sudah ada" dan tandai "new". Karena daftar "sudah ada" ikut bertambah, duplikat di dalam PDF yang sama dan batas jumlah skill ikut tertangkap.
 * Efek samping: tidak ada (tidak menulis apa pun).
 * Kalau diubah: bagian ini memutuskan apa yang boleh masuk ke profil pengguna; jaga agar data yang sudah ada tidak pernah ditimpa.
 */
/**
 * Susun rencana impor dari pratinjau server dan isi profil yang sudah ada. Setiap item mendapat status:
 *   new       lolos validator editor Profil dan belum ada
 *   update    penghargaan atau publikasi dengan judul yang sama sudah ada, tetapi deskripsi, penyelenggara, tanggal, atau
 *             tautannya masih kosong dan PDF memuatnya; hanya kolom kosong itu yang diisi (tidak ada baris baru)
 *   duplicate sudah ada di profil (atau muncul dua kali di PDF); dilewati
 *   invalid   tidak lolos validator (mis. tanggal di masa depan) atau melewati batas jumlah skill; dilewati
 */
export function buildImportPlan(preview: ImportPreview, existing: ExistingProfile = EMPTY_EXISTING, now: Date = new Date()): ImportPlan {
  const plan: ImportPlan = { basic: [], experiences: [], education: [], certifications: [], achievements: [], skills: [] };

  // --- profil dasar: hanya mengisi kolom yang masih kosong, tidak pernah menimpa
  for (const field of BASIC_ORDER) {
    const value = text(preview.profile[field]);
    if (!value) continue;
    const current = text(existing.basic[field]);
    const key = `basic:${field}`;
    const base = { key, title: BASIC_LABELS[field], detail: value, notes: [] as string[] };
    if (current) {
      plan.basic.push({ ...base, status: "duplicate", reason: "Sudah terisi di profilmu.", row: null });
      continue;
    }
    // Akal untuk memakai validator editor Profil pada satu kolom saja: buat formulir tiruan berisi kolom kosong, isi hanya kolom yang diuji lewat nama kolom dinamis (`[field]: value`, computed property), lalu jalankan `buildProfileRow`. Nama lengkap diberi "x" bila belum ada supaya aturan "nama wajib" tidak ikut gagal.
    const probe: ProfileFormData = {
      full_name: text(existing.basic.full_name) || "x",
      current_title: "",
      location: "",
      experience_years: 0,
      phone: "",
      linkedin_url: "",
      portfolio_url: "",
      [field]: value,
    };
    // Hanya galat milik kolom yang diuji yang dipakai (`errors[field]`); galat kolom lain diabaikan.
    const built = buildProfileRow(probe);
    const problem = !built.ok ? (built.errors as Record<string, string | undefined>)[field] : undefined;
    plan.basic.push(problem ? { ...base, status: "invalid", reason: problem, row: null } : { ...base, status: "new", reason: "", row: { field, value } });
  }

  // Himpunan kunci "perusahaan|posisi" yang sudah ada; bertambah tiap item baru yang lolos.
  // --- pengalaman kerja
  const seenExp = new Set(existing.experiences.map((e) => experienceKey(e.company_name, e.role_title)));
  // `entries()` menghasilkan pasangan [indeks, item]; indeks dipakai membuat kunci `exp:<n>`. Masukan validator memakai format bulan untuk tanggal (`toMonthInput`) dan mengosongkan tanggal akhir bila masih bekerja.
  for (const [i, e] of preview.experiences.entries()) {
    const key = `exp:${i}`;
    const range = `${formatMonthYear(e.start_date)} - ${e.is_current ? "Sekarang" : formatMonthYear(e.end_date) || "?"}`;
    const base = { key, title: e.role_title, detail: `${e.company_name} · ${range}`, notes: e.notes };
    const k = experienceKey(e.company_name, e.role_title);
    if (seenExp.has(k)) {
      plan.experiences.push({ ...base, status: "duplicate", reason: "Posisi ini di perusahaan yang sama sudah ada.", row: null });
      continue;
    }
    const v = validateExperience(
      {
        company_name: e.company_name,
        role_title: e.role_title,
        employment_type: e.employment_type,
        location_type: e.location_type,
        start_date: toMonthInput(e.start_date),
        end_date: e.is_current ? "" : toMonthInput(e.end_date),
        is_current: e.is_current,
        description: e.description ?? "",
        achievements: "",
        skills_used: "",
      },
      now,
    );
    if (!v.ok) {
      plan.experiences.push({ ...base, status: "invalid", reason: firstError(v.errors), row: null });
      continue;
    }
    seenExp.add(k);
    // Catatan dari server digabung jadi satu teks lalu disimpan di kolom `notes` baris pengalaman (bila ada).
    const notesText = e.notes.map((n) => n.trim()).filter(Boolean).join(" ");
    const expRow: ExperienceRow = notesText ? { ...v.row, notes: notesText } : v.row;
    plan.experiences.push({ ...base, status: "new", reason: "", row: expRow });
  }

  // Himpunan kunci "institusi|jenjang" yang sudah ada.
  // --- pendidikan
  const seenEdu = new Set(existing.education.map((e) => educationKey(e.institution, e.degree)));
  for (const [i, e] of preview.education.entries()) {
    const key = `edu:${i}`;
    const years = `${e.start_year} - ${e.is_current ? "Sekarang" : (e.end_year ?? "?")}`;
    // IPK hanya dipakai bila IPK dan skalanya sama-sama angka. Teks tampil memakai koma desimal (`replace(".", ",")`) sesuai kebiasaan Indonesia.
    const hasGpa = typeof e.gpa === "number" && typeof e.max_gpa === "number";
    const gpaText = hasGpa ? ` · IPK ${String(e.gpa).replace(".", ",")}/${String(e.max_gpa).replace(".", ",")}` : "";
    const base = { key, title: e.institution, detail: `${[e.degree, e.field_of_study].filter(Boolean).join(", ")} · ${years}${gpaText}`, notes: e.notes };
    const k = educationKey(e.institution, e.degree);
    if (seenEdu.has(k)) {
      plan.education.push({ ...base, status: "duplicate", reason: "Jenjang ini di institusi yang sama sudah ada.", row: null });
      continue;
    }
    // Masukan validator pendidikan berupa teks semua (seperti isian formulir): tahun jadi `String(...)`, skala bawaan 4.
    const form = {
      institution: e.institution,
      degree: e.degree,
      field_of_study: e.field_of_study ?? "",
      start_year: String(e.start_year),
      end_year: e.is_current || e.end_year === null ? "" : String(e.end_year),
      is_current: e.is_current,
      gpa: hasGpa ? String(e.gpa) : "",
      max_gpa: hasGpa ? String(e.max_gpa) : "4",
      description: "",
    };
    let v = validateEducation(form, now);
    // IPK yang tidak sah tidak boleh menghilangkan pendidikannya: ulangi tanpa IPK dan beri catatan.
    if (!v.ok && form.gpa !== "" && (v.errors.gpa || v.errors.max_gpa) && Object.keys(v.errors).every((f) => f === "gpa" || f === "max_gpa")) {
      v = validateEducation({ ...form, gpa: "", max_gpa: "4" }, now);
      if (v.ok) base.notes = [...base.notes, "IPK di PDF tidak dimasukkan karena angkanya tidak sah. Tambahkan manual bila perlu."];
    }
    if (!v.ok) {
      plan.education.push({ ...base, status: "invalid", reason: firstError(v.errors), row: null });
      continue;
    }
    seenEdu.add(k);
    plan.education.push({ ...base, status: "new", reason: "", row: v.row });
  }

  // Himpunan kunci nama sertifikasi yang sudah ada.
  // --- sertifikasi
  const seenCert = new Set(existing.certifications.map((c) => normKey(c.name)));
  for (const [i, c] of preview.certifications.entries()) {
    const key = `cert:${i}`;
    const base = { key, title: c.name, detail: c.issuer || "Penerbit tidak tercantum di PDF", notes: [] as string[] };
    const k = normKey(c.name);
    if (seenCert.has(k)) {
      plan.certifications.push({ ...base, status: "duplicate", reason: "Sertifikasi ini sudah ada.", row: null });
      continue;
    }
    const v = validateCertification(c);
    if (!v.ok) {
      plan.certifications.push({ ...base, status: "invalid", reason: v.reason, row: null });
      continue;
    }
    seenCert.add(k);
    plan.certifications.push({ ...base, status: "new", reason: "", row: v.row });
  }

  // Peta judul ternormalkan -> daftar baris penghargaan dengan judul itu (bisa lebih dari satu), supaya bisa dicari kolom kosongnya.
  // --- penghargaan dan publikasi (achievements): judul yang sama = sudah ada. Bila baris yang ada masih punya kolom
  // kosong (deskripsi, penyelenggara, tanggal, tautan) yang PDF isi, statusnya "update": hanya kolom kosong itu diisi.
  // Daftar "ada" bertambah tiap item baru, jadi judul ganda di dalam PDF yang sama juga tertangkap.
  const knownAch = new Map<string, ExistingProfile["achievements"]>();
  for (const a of existing.achievements) {
    const k = normKey(a.title);
    knownAch.set(k, [...(knownAch.get(k) ?? []), a]);
  }
  // Id baris yang sudah dipilih untuk dilengkapi oleh item lain di impor ini, supaya satu baris tidak diisi dua kali.
  const filledIds = new Set<string>();
  for (const [i, a] of preview.achievements.entries()) {
    const key = `ach:${i}`;
    const date = formatMonthYear(a.achievement_date);
    const base = { key, title: a.title, detail: [ACHIEVEMENT_LABELS[a.category], a.issuer, date].filter(Boolean).join(" · "), notes: a.notes };
    const k = normKey(a.title);
    // Bila judulnya sudah ada: coba lengkapi kolom kosongnya ("update"); bila tak ada yang bisa dilengkapi, "duplicate".
    const sameTitle = knownAch.get(k);
    if (sameTitle) {
      const fill = achievementFill(a, sameTitle, filledIds, now);
      if (fill) {
        filledIds.add(fill.id);
        const labels = (Object.keys(fill.patch) as Array<keyof AchievementPatch>).map((f) => ACHIEVEMENT_PATCH_LABELS[f]);
        plan.achievements.push({
          ...base,
          detail: `Melengkapi ${labels.join(", ")} dari PDF · ${base.detail}`,
          status: "update",
          reason: "",
          row: null,
          fill,
        });
      } else {
        plan.achievements.push({ ...base, status: "duplicate", reason: "Penghargaan atau publikasi dengan judul ini sudah ada.", row: null });
      }
      continue;
    }
    const v = validateAchievement(a, now);
    if (!v.ok) {
      plan.achievements.push({ ...base, status: "invalid", reason: v.reason, row: null });
      continue;
    }
    // Item baru dicatat sebagai sudah ada (tanpa id), sehingga judul ganda di PDF yang sama tertangkap.
    knownAch.set(k, [{ title: a.title }]);
    plan.achievements.push({ ...base, status: "new", reason: "", row: a.url ? { ...v.row, url: a.url } : v.row });
  }

  // Daftar skill yang sudah ada, bertambah tiap skill baru yang lolos; juga dipakai validator untuk batas jumlah skill.
  // --- skill dan bahasa (user_skills). Daftar "ada" bertambah tiap item baru, jadi duplikat di PDF dan batas 50 ikut tertangkap.
  const knownSkills: Array<{ id?: string; name?: string }> = existing.skills.map((s) => ({ name: typeof s.name === "string" ? s.name : "" }));
  for (const [i, s] of preview.skills.entries()) {
    const key = `skill:${i}`;
    // Kategori tak dikenal diganti "technical"; kemahiran di luar bilangan bulat 1 sampai 5 diganti 3.
    const category = SKILL_CATEGORIES.some((c) => c.value === s.category) ? s.category : "technical";
    const level = Number.isInteger(s.proficiency_level) && s.proficiency_level >= 1 && s.proficiency_level <= 5 ? s.proficiency_level : 3;
    const base = { key, title: s.name, detail: `${categoryLabel(category)} · ${levelLabel(level)}`, notes: [] as string[] };
    if (knownSkills.some((k) => skillKey(k.name) === skillKey(s.name))) {
      plan.skills.push({ ...base, status: "duplicate", reason: "Skill ini sudah ada di daftarmu.", row: null });
      continue;
    }
    // Validator skill editor Profil (termasuk cek duplikat dan batas jumlah). Skill baru diberi sumber `IMPORTED_SKILL_SOURCE`.
    const v = validateSkill({ name: s.name, category, proficiency_level: String(level), years_experience: "" }, { existing: knownSkills });
    if (!v.ok) {
      plan.skills.push({ ...base, status: "invalid", reason: firstError(v.errors), row: null });
      continue;
    }
    knownSkills.push({ name: v.row.name });
    plan.skills.push({ ...base, status: "new", reason: "", row: { ...v.row, source: IMPORTED_SKILL_SOURCE } });
  }

  return plan;
}

/**
 * Urutan seksi di rencana. `as const` membuat array hanya-baca dengan tipe literal.
 */
export const SECTION_KEYS = ["basic", "experiences", "education", "certifications", "achievements", "skills"] as const;
/**
 * Salah satu nama seksi. `(typeof SECTION_KEYS)[number]` = tipe elemen array itu (gabungan literal), jadi tidak perlu menulis ulang daftarnya.
 */
export type SectionKey = (typeof SECTION_KEYS)[number];

/**
 * Semua item dari semua seksi dalam satu daftar (`flatMap` = map lalu ratakan satu tingkat).
 */
export const allItems = (plan: ImportPlan): Array<ImportItem<unknown>> => SECTION_KEYS.flatMap((k) => plan[k] as Array<ImportItem<unknown>>);

/** Item baru dan item yang melengkapi kolom kosong bisa dicentang; duplikat dan tidak valid tidak. */
export const isSelectable = (item: ImportItem<unknown>): boolean => item.status === "new" || item.status === "update";

/**
 * Himpunan kunci yang tercentang bawaan: semua item yang bisa dicentang (`new` dan `update`). `Set` = kumpulan nilai unik.
 */
/** Item yang bisa dicentang sudah tercentang bawaan. */
export function defaultSelection(plan: ImportPlan): Set<string> {
  return new Set(allItems(plan).filter(isSelectable).map((i) => i.key));
}

/**
 * Jumlah item yang bisa dicentang dan memang tercentang.
 */
export const countSelected = (plan: ImportPlan, selected: ReadonlySet<string>): number =>
  allItems(plan).filter((i) => isSelectable(i) && selected.has(i.key)).length;

/**
 * Mencentang atau mengosongkan semua item yang bisa dicentang di satu seksi. Mengembalikan himpunan baru (himpunan lama tidak diubah), supaya state React terdeteksi berubah.
 */
/** Centang atau kosongkan semua item baru di satu seksi. */
export function setSectionSelection(plan: ImportPlan, section: SectionKey, selected: ReadonlySet<string>, on: boolean): Set<string> {
  const next = new Set(selected);
  for (const item of plan[section] as Array<ImportItem<unknown>>) {
    if (!isSelectable(item)) continue;
    if (on) next.add(item.key);
    else next.delete(item.key);
  }
  return next;
}

/**
 * Membalik centang satu item. Kunci yang tidak ada atau item yang tidak bisa dicentang membuat himpunan dikembalikan tanpa perubahan (salinan baru).
 */
export function toggleItem(plan: ImportPlan, key: string, selected: ReadonlySet<string>): Set<string> {
  const next = new Set(selected);
  const item = allItems(plan).find((i) => i.key === key);
  if (!item || !isSelectable(item)) return next;
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

// ---------------------------------------------------------------------------------------------
// Pilihan -> baris yang ditulis
// ---------------------------------------------------------------------------------------------

/**
 * Baris yang siap ditulis, per seksi, hasil pilihan pengguna; `achievementFills` untuk melengkapi kolom kosong penghargaan yang sudah ada.
 */
export interface ImportSelection {
  /** hanya kolom `profiles` yang masih kosong dan dicentang */
  profilePatch: Partial<Record<BasicField, string>>;
  experiences: ExperienceRow[];
  education: EducationRow[];
  certifications: CertificationRow[];
  achievements: ImportedAchievementRow[];
  /** kolom kosong di penghargaan yang sudah ada yang dicentang untuk diisi (tidak menambah baris) */
  achievementFills: AchievementFill[];
  skills: SkillRow[];
}

/**
 * Mengubah centang pengguna menjadi baris tulis. Hanya item berstatus "new" dengan `row` terisi dan kuncinya tercentang yang ikut; item "update" ikut sebagai `achievementFills`. Duplikat dan tidak valid tidak pernah ikut, sekalipun kuncinya ada di `selected`.
 * Fungsi dalam `pick<R>` bersifat generik (`R` mengikuti jenis seksi).
 */
/** Ambil hanya item baru yang dicentang. Duplikat dan item tidak valid tidak pernah ikut, walau kuncinya ada di `selected`. */
export function selectionFromPlan(plan: ImportPlan, selected: ReadonlySet<string>): ImportSelection {
  const pick = <R>(items: Array<ImportItem<R>>): R[] =>
    items.filter((i) => i.status === "new" && i.row !== null && selected.has(i.key)).map((i) => i.row as R);
  const profilePatch: Partial<Record<BasicField, string>> = {};
  for (const p of pick(plan.basic)) profilePatch[p.field] = p.value;
  return {
    profilePatch,
    experiences: pick(plan.experiences),
    education: pick(plan.education),
    certifications: pick(plan.certifications),
    achievements: pick(plan.achievements),
    achievementFills: plan.achievements.filter((i) => i.status === "update" && i.fill && selected.has(i.key)).map((i) => i.fill as AchievementFill),
    skills: pick(plan.skills),
  };
}

/**
 * Jumlah seluruh item yang akan ditulis (untuk menonaktifkan tombol bila nol).
 */
export const selectionSize = (s: ImportSelection): number =>
  Object.keys(s.profilePatch).length + s.experiences.length + s.education.length + s.certifications.length + s.achievements.length + s.achievementFills.length + s.skills.length;

/**
 * Mengisi formulir profil di layar hanya pada kolom yang masih kosong; yang sudah terisi atau sedang diketik tidak disentuh. Tipe generik `T extends Record<string, any>` mempertahankan tipe formulir pemanggil; `Object.entries` menelusuri pasangan kolom-nilai. Efek samping: tidak ada (mengembalikan salinan).
 */
/** Isi hanya kolom formulir profil yang masih kosong; yang sudah terisi (atau sedang diketik) dibiarkan. */
export function applyProfilePatch<T extends Record<string, any>>(prev: T, patch: Partial<Record<BasicField, string>>): T {
  const next: Record<string, any> = { ...prev };
  for (const [field, value] of Object.entries(patch)) {
    if (!String(next[field] ?? "").trim() && value) next[field] = value;
  }
  return next as T;
}

// ---------------------------------------------------------------------------------------------
// Penulisan
// ---------------------------------------------------------------------------------------------

// Pola ketergantungan terbalik: logika di sini tidak tahu Supabase. Pemanggil memberi objek "penulis" berisi fungsi simpan; di produksi penulis Supabase, di mode demo dan tes penulis tiruan. Padanan Laravel: interface/contract dengan dua implementasi.
/** Pintu tulis. Aslinya profileService + upsert profiles (lihat services/linkedinImportService.ts); di tes diganti tiruan. */
export interface ImportWriter {
  upsertProfile(patch: Partial<Record<BasicField, string>>): Promise<void>;
  createExperience(row: ExperienceRow): Promise<unknown>;
  createEducation(row: EducationRow): Promise<unknown>;
  createCertification(row: CertificationRow): Promise<unknown>;
  createAchievement(row: ImportedAchievementRow): Promise<unknown>;
  /** Mengisi kolom kosong baris yang sudah ada. Hanya kolom di `patch` yang disentuh. */
  updateAchievement(id: string, patch: AchievementPatch): Promise<unknown>;
  createSkill(row: SkillRow): Promise<unknown>;
}

/**
 * Satu kegagalan menulis: seksi, label item, dan pesan galat.
 */
export interface CommitFailure {
  section: "profil" | "pengalaman" | "pendidikan" | "sertifikasi" | "penghargaan" | "skill";
  label: string;
  message: string;
}

/**
 * Hasil penulisan: kolom profil yang tersimpan, jumlah yang ditambahkan per seksi, baris yang dikembalikan database, penghargaan yang berhasil dilengkapi, dan daftar kegagalan.
 */
export interface CommitResult {
  /** kolom profil yang benar-benar tersimpan */
  profilePatch: Partial<Record<BasicField, string>>;
  added: { basic: number; experiences: number; education: number; certifications: number; achievements: number; skills: number };
  /** baris yang dikembalikan database, untuk mode demo atau pembaruan lokal */
  created: { experiences: unknown[]; education: unknown[]; certifications: unknown[]; achievements: unknown[]; skills: unknown[] };
  /** penghargaan yang sudah ada dan kolom kosongnya berhasil diisi */
  filled: { achievements: AchievementFill[] };
  failed: CommitFailure[];
}

/**
 * Hasil kosong: titik awal yang diisi `applyImport`. Fungsi (bukan konstanta) supaya tiap pemanggilan mendapat objek baru yang tidak dipakai bersama.
 */
export const emptyCommit = (): CommitResult => ({
  profilePatch: {},
  added: { basic: 0, experiences: 0, education: 0, certifications: 0, achievements: 0, skills: 0 },
  created: { experiences: [], education: [], certifications: [], achievements: [], skills: [] },
  filled: { achievements: [] },
  failed: [],
});

// Mengambil pesan dari galat: pesan `Error`, atau teks galat, atau pesan umum yang menyarankan menyimpan lagi.
const messageOf = (e: unknown): string => (e instanceof Error && e.message ? e.message : typeof e === "string" && e ? e : "Sebagian data impor belum tersimpan. Coba simpan lagi, lalu cek koneksi internetmu.");

/**
 * Menjalankan `fn` untuk setiap item dengan paling banyak `limit` yang berjalan bersamaan (pola "kolam pekerja").
 *
 * Cara kerja: sejumlah `worker` (paling banyak `limit`, paling sedikit 1, tidak lebih dari jumlah item) berbagi satu penghitung `next`. Tiap worker mengambil indeks berikutnya (`next++`), menjalankan `fn`, mengulang sampai item habis. JavaScript satu utas, jadi `next++` tidak berbalapan. `Promise.all` menunggu semua worker selesai.
 * Hasil tersusun menurut urutan `items`; galat satu item ditangkap (`try/catch`) dan tidak menghentikan item lain. Nilai kembali: array `{ ok: true, value }` atau `{ ok: false, error }`.
 * Padanan Laravel: `Bus::batch` atau pool dengan konkurensi terbatas.
 */
/** Jalankan `fn` untuk tiap item dengan paling banyak `limit` yang berjalan bersamaan. Hasil urut seperti `items`; galat tidak menghentikan item lain. */
export async function runLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<Array<{ ok: true; value: R } | { ok: false; error: unknown }>> {
  const out: Array<{ ok: true; value: R } | { ok: false; error: unknown }> = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { ok: true, value: await fn(items[i]) };
      } catch (error) {
        out[i] = { ok: false, error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return out;
}

/**
 * Menulis pilihan pengguna ke profil.
 *
 * Langkah: (1) profil dasar lewat `upsertProfile` (bila ada); (2) pengalaman, pendidikan, sertifikasi, penghargaan baru lewat pembantu `run`; (3) pelengkapan kolom kosong penghargaan lama lewat `updateAchievement`; (4) skill. Tiap penulisan memakai `runLimited` dengan paralel `concurrency` (bawaan 4).
 * Satu item yang gagal tidak menghentikan yang lain; kegagalannya dicatat di `failed`. Impor ulang PDF yang sama aman. Efek samping: memanggil fungsi tulis milik `writer` (database di produksi).
 */
/**
 * Tulis pilihan pengguna. Profil dasar dulu (upsert, jadi pengguna tanpa baris `profiles` mendapat satu), lalu
 * pengalaman, pendidikan, sertifikasi, penghargaan dan publikasi, skill. Satu item yang gagal tidak menghentikan yang lain; yang gagal
 * dilaporkan. Impor ulang PDF yang sama aman: item yang sudah masuk terdeteksi sebagai "Sudah ada".
 */
export async function applyImport(sel: ImportSelection, writer: ImportWriter, concurrency = 4): Promise<CommitResult> {
  const result = emptyCommit();

  const patchKeys = Object.keys(sel.profilePatch);
  if (patchKeys.length > 0) {
    try {
      await writer.upsertProfile(sel.profilePatch);
      result.profilePatch = { ...sel.profilePatch };
      result.added.basic = patchKeys.length;
    } catch (e) {
      result.failed.push({ section: "profil", label: "Profil dasar", message: messageOf(e) });
    }
  }

  // Pembantu generik untuk satu seksi: jalankan `create` untuk semua baris dengan batas paralel, simpan hasil sukses ke `bucket`, catat gagal ke `result.failed`, dan kembalikan jumlah yang sukses.
  const run = async <Row>(
    rows: Row[],
    section: CommitFailure["section"],
    label: (r: Row) => string,
    create: (r: Row) => Promise<unknown>,
    bucket: unknown[],
  ): Promise<number> => {
    const outcomes = await runLimited(rows, concurrency, create);
    let ok = 0;
    outcomes.forEach((o, i) => {
      if (o.ok) {
        ok++;
        bucket.push(o.value);
      } else result.failed.push({ section, label: label(rows[i]), message: messageOf(o.error) });
    });
    return ok;
  };

  // Urutan penulisan: pengalaman, pendidikan, sertifikasi, penghargaan, pelengkapan penghargaan, lalu skill. Label tiap item (mis. "posisi di perusahaan") dipakai di pesan kegagalan.
  result.added.experiences = await run(sel.experiences, "pengalaman", (r) => `${r.role_title} di ${r.company_name}`, (r) => writer.createExperience(r), result.created.experiences);
  result.added.education = await run(sel.education, "pendidikan", (r) => `${r.degree} di ${r.institution}`, (r) => writer.createEducation(r), result.created.education);
  result.added.certifications = await run(sel.certifications, "sertifikasi", (r) => r.name, (r) => writer.createCertification(r), result.created.certifications);
  result.added.achievements = await run(sel.achievements, "penghargaan", (r) => r.title, (r) => writer.createAchievement(r), result.created.achievements);
  const filled = await runLimited(sel.achievementFills, concurrency, (f) => writer.updateAchievement(f.id, f.patch));
  filled.forEach((o, i) => {
    const f = sel.achievementFills[i];
    if (o.ok) result.filled.achievements.push(f);
    else result.failed.push({ section: "penghargaan", label: `Melengkapi ${Object.keys(f.patch).map((k) => ACHIEVEMENT_PATCH_LABELS[k as keyof AchievementPatch]).join(", ")}`, message: messageOf(o.error) });
  });
  result.added.skills = await run(sel.skills, "skill", (r) => r.name, (r) => writer.createSkill(r), result.created.skills);
  return result;
}

/**
 * Total item yang berhasil ditambahkan atau dilengkapi (jumlah semua nilai `added` ditambah penghargaan yang dilengkapi).
 */
export const addedTotal = (r: CommitResult): number => Object.values(r.added).reduce((a, b) => a + b, 0) + r.filled.achievements.length;

/**
 * Ringkasan satu kalimat untuk toast sesudah menulis. Nilai kembali: `kind` "success" (tanpa kegagalan), "partial" (sebagian tersimpan, sisanya diminta diulang), atau "failed" (tidak ada yang tersimpan, memakai pesan kegagalan pertama), plus teks.
 */
/** Ringkasan satu kalimat untuk toast sesudah menulis. */
export function summarizeCommit(r: CommitResult): { kind: "success" | "partial" | "failed"; message: string } {
  const parts: string[] = [];
  if (r.added.basic) parts.push(`${r.added.basic} data profil dasar`);
  if (r.added.experiences) parts.push(`${r.added.experiences} pengalaman`);
  if (r.added.education) parts.push(`${r.added.education} pendidikan`);
  if (r.added.certifications) parts.push(`${r.added.certifications} sertifikasi`);
  if (r.added.achievements) parts.push(`${r.added.achievements} penghargaan dan publikasi`);
  if (r.filled.achievements.length) parts.push(`${r.filled.achievements.length} penghargaan dilengkapi`);
  if (r.added.skills) parts.push(`${r.added.skills} skill`);
  const added = parts.join(", ");
  if (r.failed.length === 0) return { kind: "success", message: added ? `Ditambahkan ke profil: ${added}.` : "Tidak ada yang ditambahkan." };
  if (!added) return { kind: "failed", message: `Belum ada yang tersimpan. ${r.failed[0].message}` };
  return {
    kind: "partial",
    message: `Ditambahkan: ${added}. ${r.failed.length} item belum tersimpan. Impor PDF yang sama sekali lagi; item yang sudah masuk akan dilewati.`,
  };
}

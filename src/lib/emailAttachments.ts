/**
 * emailAttachments.ts : merencanakan dan menjelaskan lampiran email lamaran (CV, surat lamaran PDF, transkrip, portofolio).
 *
 * PERAN
 * Pada jalur "Kirim lewat Email", worker mengirim email lamaran lewat Gmail milik pengguna. File ini punya dua tugas: (1) PRATINJAU sebelum kirim: lampiran apa yang akan dikirim dan peringatan bila ada yang kurang
 * (`planEmailAttachments`); (2) MEMBACA CATATAN sesudah kirim: lampiran apa yang benar-benar terlampir dan mana yang tidak (`parseSentAttachments`, `describeSentAttachments`, `describeNotAttached`).
 * Pratinjau hanya informasi; worker tetap penentu karena ia membaca ulang lowongan dan berkas saat mengirim. Aturan kata kunci dan penamaan berkas adalah CERMIN kode worker, jadi dua tempat itu harus diubah bersama.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh `src/services/emailApplyService.ts` (menyusun rencana lampiran dan membaca log) dan `src/components/EmailApplyPanel.tsx` (menampilkan ringkasannya).
 * - Memakai tipe `DocumentKind` dari `src/lib/profileDocuments.ts`.
 * - Cermin worker: `worker/src/lib/emailAttachments.ts`, `documentKeywords.ts`, `fileNames.ts`, `resumeFile.ts`, `coverLetterFile.ts`. Vektor tes kata kunci dijaga identik di `tests/emailAttachments.test.ts`
 *   (frontend) dan `tests/document-keywords.test.ts` (worker).
 * - Log yang dibaca: `application_logs.details.attachments` dan `details.dropped` pada baris `email_apply` (ditulis worker).
 *
 * ANALOGI LARAVEL / MYSQL
 * `planEmailAttachments` seperti method `Mailable::build()` yang memilih `->attach()` apa saja, dijalankan dulu sebagai "dry run" untuk ditampilkan. Log pasca-kirim seperti baca kolom JSON `details` dari tabel log
 * (`SELECT details FROM application_logs WHERE ...`) lalu menyaring isinya.
 *
 * DAFTAR ISI
 * - Tipe: `AttachmentKind`, `PlannedAttachment`, `AttachmentWarning(Code)`, `AttachmentPlan`, `PlanInput`, `SentAttachment(s)`, `NotSentAttachment`.
 * - Kata kunci lowongan: `TRANSCRIPT_TERMS`, `PORTFOLIO_TERMS`, `PORTFOLIO_OTHER_SENSE`, `postingText`, `jobPostingText`, `documentsAskedFor`.
 * - Nama berkas: `applicantSlug`, `cvFileName`, `coverLetterFileName`, `documentFileName`, `resumeExtFromUrl`.
 * - Perencanaan: `planEmailAttachments`.
 * - Catatan pasca kirim: `parseSentAttachments`, `describeSentAttachments`, `describeNotAttached`, `safeName`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kapan transkrip atau portofolio dilampirkan?"
 *    Jawab: hanya bila teks lowongan memintanya (deteksi kata kunci) DAN berkasnya ada di profil. Bila diminta tetapi belum diunggah, muncul peringatan `document_missing`.
 * 2. "Kenapa 'Portfolio Manager' tidak dianggap meminta berkas portofolio?"
 *    Jawab: `PORTFOLIO_OTHER_SENSE` membuang frasa bermakna keuangan (investment portfolio, portfolio manager, manajemen portofolio) dari teks sebelum dicocokkan.
 * 3. "Kenapa pratinjau tidak dijadikan pegangan?"
 *    Jawab: worker membaca ulang lowongan dan berkas saat mengirim, jadi hasil pratinjau bisa berbeda dari kenyataan; yang dipercaya adalah log pasca kirim.
 */
/**
 * Lampiran email "Kirim lewat Email": apa yang akan dikirim worker, dan apa yang tercatat sudah terkirim.
 *
 * Fungsi `planEmailAttachments` adalah cermin dari worker (worker/src/lib/emailAttachments.ts dan documentKeywords.ts):
 *   - CV: selalu bila persetujuan punya `resume_url` (tautan bertanda tangan yang ditulis server saat draf diajukan);
 *   - surat lamaran: selalu, sebagai PDF dari teks yang disetujui;
 *   - transkrip nilai atau portofolio: hanya bila teks lowongan memintanya DAN berkasnya ada di profil.
 * Pratinjau ini hanya informasi. Worker tetap penentu: ia membaca ulang lowongan dan berkasnya saat mengirim, dan log
 * `details.attachments` / `details.dropped` pada baris email_apply mencatat apa yang benar-benar terlampir.
 * Daftar kata kunci dan penamaan berkas sama dengan worker, dan kedua repo menjalankan vektor tes yang sama
 * (tests/emailAttachments.test.ts di sini, tests/document-keywords.test.ts di worker). Ubah satu, ubah keduanya.
 *
 * TypeScript polos (hanya impor tipe), jalan di bawah `node --test` tanpa bundler.
 */

// `import type` = impor khusus tipe (hilang saat kompilasi). `DocumentKind` = "transcript" | "portfolio". Ekstensi `.ts` eksplisit supaya bisa dites dengan `node --test`.
import type { DocumentKind } from "./profileDocuments.ts";

/**
 * Jenis lampiran: CV, surat lamaran, atau dokumen opsional (transkrip/portofolio). Union type yang menggabungkan teks literal dan `DocumentKind`.
 */
export type AttachmentKind = "cv" | "cover_letter" | DocumentKind;

/**
 * Satu lampiran yang direncanakan: jenis, label untuk pengguna, dan nama berkas yang dilihat rekruter.
 */
export interface PlannedAttachment {
  kind: AttachmentKind; // jenis lampiran
  /** Teks untuk pengguna, mis. "CV (CV-Budi-Uji.pdf)" atau "Cover letter (PDF)". */
  label: string;
  /** Nama berkas yang dilihat rekruter. */
  filename: string;
}

/**
 * Kode peringatan: `no_cv` (belum ada CV), `cv_not_on_approval` (CV ada di profil tetapi belum ikut di persetujuan ini), `document_missing` (dokumen diminta lowongan tetapi belum diunggah).
 */
export type AttachmentWarningCode = "no_cv" | "cv_not_on_approval" | "document_missing";

/**
 * Satu peringatan: kode, jenis lampiran yang bermasalah, dan pesan untuk pengguna.
 */
export interface AttachmentWarning {
  code: AttachmentWarningCode; // kode peringatan
  kind: AttachmentKind; // jenis lampiran terkait
  message: string; // pesan peringatan
}

/**
 * Hasil perencanaan: `items` (lampiran yang akan dikirim), `warnings`, dan `noCv` (email akan terkirim tanpa CV).
 */
export interface AttachmentPlan {
  items: PlannedAttachment[]; // lampiran yang akan dikirim
  warnings: AttachmentWarning[]; // peringatan (misalnya CV tidak ada)
  /** Email akan terkirim tanpa CV. */
  noCv: boolean;
}

// ---------------------------------------------------------------------------------------------
// Kata kunci lowongan (cermin worker/src/lib/documentKeywords.ts)
// ---------------------------------------------------------------------------------------------

// `String.raw` = template tag yang membiarkan garis miring terbalik apa adanya (tidak perlu digandakan di regex). Pola kata kunci transkrip, dipisah `|` (atau):
// `transcripts?(?![a-z])` kata "transcript(s)" yang TIDAK diikuti huruf (negative lookahead `(?!...)`, mencegah "transcription"); `transkrip(?![a-z])`; `academic\s+records?`; `grade\s+reports?`;
// `rekap(?:itulasi)?\s+nilai`; `kartu\s+hasil\s+studi`; `\bkhs\b` (KHS = Kartu Hasil Studi). `\s+` = satu atau lebih spasi; `?` = opsional; `(?:...)` = kelompok tanpa penangkapan.
const TRANSCRIPT_TERMS =
  String.raw`transcripts?(?![a-z])|transkrip(?![a-z])|academic\s+records?|grade\s+reports?|rekap(?:itulasi)?\s+nilai|kartu\s+hasil\s+studi|\bkhs\b`; // istilah transkrip (regex dalam teks mentah)
// Pola kata kunci portofolio: `porto?folio` (cocok "portfolio" dan "portofolio" karena `o?` = huruf o opsional), `work\s+samples?`, `contoh\s+karya`.
const PORTFOLIO_TERMS = String.raw`porto?folio|work\s+samples?|contoh\s+karya`;
/**
 * "Portfolio Manager", "investment portfolio", "manajemen portofolio": bukan permintaan berkas portofolio pelamar.
 *
 * Tiga cabang (digabung `+`, dipisah `|`): (1) kata keuangan/proyek di depan ("investment", "project", "loan", "fund", dst.) + portfolio; (2) portfolio + kata di belakang ("manager", "analysis", "risk", dst.);
 * (3) "manajemen/manajer/analis/pengelola" + portofolio. Flag `g` (semua kemunculan) dan `i` (abaikan huruf besar kecil). Dipakai untuk MENGHAPUS frasa itu dari teks sebelum dicari kata portofolio.
 * Kalau diubah: menghapus pola ini membuat lowongan "Portfolio Manager" salah memicu permintaan berkas portofolio.
 */
/** "Portfolio Manager", "investment portfolio", "manajemen portofolio": bukan permintaan berkas portofolio pelamar. */
const PORTFOLIO_OTHER_SENSE = new RegExp(
  String.raw`(?:investment|project|product|loan|credit|client|fund|asset|equity|risk|bond|insurance)\s+porto?folios?` + // pola istilah portofolio dalam arti lain (investasi, proyek, dan lainnya)
    String.raw`|porto?folios?\s+(?:manage\w*|analy\w+|compan\w+|risk|construction|optimi\w+|holdings?)` + // portofolio diikuti kata manajemen atau analisis
    String.raw`|(?:manajemen|manajer|analis|pengelola)\s+porto?folio`, // manajer atau analis portofolio
  "gi" // flag: g = semua kecocokan, i = tidak peka huruf besar-kecil
);
// Dua regex siap pakai dari pola di atas, tanpa membedakan huruf besar kecil (flag `i`). `new RegExp(string, flag)` membuat regex dari teks. Tidak memakai flag `g` supaya `.test()` tidak menyimpan posisi antar pemanggilan.
const TRANSCRIPT_RE = new RegExp(TRANSCRIPT_TERMS, "i");
const PORTFOLIO_RE = new RegExp(PORTFOLIO_TERMS, "i"); // regex portofolio (tanpa arti lain)
// Batas 30.000 karakter teks lowongan yang dicocokkan (`30_000` = pemisah angka agar terbaca), melindungi dari teks sangat panjang yang memperlambat regex.
const MAX_TEXT_CHARS = 30_000;

/**
 * Menggabungkan teks lowongan dari sumber apa saja (string, array, objek bersarang) menjadi satu string.
 *
 * Parameter: `...parts` (rest parameter = jumlah argumen bebas, dikumpulkan ke array). Nilai kembali: string tergabung per baris, dipotong 30.000 karakter.
 * Langkah: fungsi dalam `visit(v, depth)` menelusuri nilai secara rekursif: null atau kedalaman > 3 dilewati; string dikumpulkan; array diulang elemennya; objek diulang nilainya (`Object.values`).
 * Batas kedalaman 3 mencegah rekursi tak berujung pada data aneh.
 * Efek samping: tidak ada.
 * Kalau diubah: menaikkan batas kedalaman memungkinkan teks tersembunyi di struktur dalam ikut dipindai, dengan risiko lebih lambat.
 */
/** Teks satu baris lowongan (string, larik, atau objek) digabung untuk dicocokkan. */
export function postingText(...parts: unknown[]): string {
  // Wadah potongan teks.
  const out: string[] = [];
  // Fungsi kecil `visit`: kunjungi nilai secara rekursif sampai kedalaman 3.
  const visit = (v: unknown, depth: number) => {
    // Kosong atau terlalu dalam: berhenti.
    if (v == null || depth > 3) return;
    // Teks: tambahkan.
    if (typeof v === "string") out.push(v);
    // Array: kunjungi tiap elemen.
    else if (Array.isArray(v)) v.forEach((x) => visit(x, depth + 1));
    // Objek: kunjungi tiap nilainya.
    else if (typeof v === "object") Object.values(v as Record<string, unknown>).forEach((x) => visit(x, depth + 1));
  };
  // Mulai dari tiap argumen.
  parts.forEach((p) => visit(p, 0));
  // Gabung dengan baris baru dan batasi panjang total.
  return out.join("\n").slice(0, MAX_TEXT_CHARS);
}

/**
 * Teks lowongan untuk dicocokkan: judul, deskripsi, persyaratan, tanggung jawab (`job?.title` dst.; `?.` aman bila job null).
 */
/** Judul, deskripsi, persyaratan, dan tanggung jawab lowongan. */
export function jobPostingText(job: Record<string, unknown> | null | undefined): string {
  // Gabungkan judul, deskripsi, persyaratan, dan tanggung jawab lowongan.
  return postingText(job?.title, job?.description, job?.requirements, job?.responsibilities);
}

/**
 * Dokumen opsional yang diminta teks lowongan, urutan tetap: transkrip lalu portofolio.
 *
 * Langkah: potong teks ke batas; bila `TRANSCRIPT_RE` cocok tambahkan "transcript"; hapus frasa bermakna keuangan lewat `replace(PORTFOLIO_OTHER_SENSE, " ")`, lalu bila `PORTFOLIO_RE` cocok tambahkan "portfolio".
 * Nilai kembali: array `DocumentKind` (boleh kosong). Efek samping: tidak ada.
 * Kalau diubah: urutan push menentukan urutan lampiran di pesan dan harus sama dengan worker.
 */
/** Dokumen opsional yang diminta teks lowongan, urutan tetap: transkrip, portofolio. */
export function documentsAskedFor(text: unknown): DocumentKind[] {
  // Batasi panjang teks.
  const t = typeof text === "string" ? text.slice(0, MAX_TEXT_CHARS) : "";
  // Wadah hasil.
  const asked: DocumentKind[] = [];
  // Ada istilah transkrip: transkrip diminta.
  if (TRANSCRIPT_RE.test(t)) asked.push("transcript");
  // Ada istilah portofolio (setelah arti lain dibuang): portofolio diminta.
  if (PORTFOLIO_RE.test(t.replace(PORTFOLIO_OTHER_SENSE, " "))) asked.push("portfolio");
  // Kembalikan daftar dokumen yang diminta.
  return asked;
}

// ---------------------------------------------------------------------------------------------
// Nama berkas (cermin worker/src/lib/fileNames.ts, resumeFile.ts, coverLetterFile.ts, profileDocuments.ts)
// ---------------------------------------------------------------------------------------------

/**
 * Membuat potongan nama berkas dari nama pelamar: "Budi Santoso" menjadi "Budi-Santoso".
 *
 * Langkah berantai (method chaining): `String(name ?? "")` -> `normalize("NFKD")` (memecah huruf beraksen menjadi huruf dasar + tanda aksen terpisah) -> buang tanda aksen
 * (rentang karakter U+0300 sampai U+036F) -> ganti deretan karakter selain huruf/angka ASCII menjadi satu "-" -> buang "-" di awal dan akhir -> potong 40 karakter -> buang "-" di akhir lagi (pemotongan bisa meninggalkan "-").
 * Nilai kembali: slug (bisa kosong bila tak ada karakter terpakai). Efek samping: tidak ada.
 * Kalau diubah: harus sama dengan `fileNames.ts` di worker, karena nama berkas yang dipratinjau harus sama dengan yang dibuat worker.
 */
/** "Budi Santoso" -> "Budi-Santoso": hanya huruf dan angka ASCII, paling banyak 40 karakter. Kosong bila tak ada yang terpakai. */
export function applicantSlug(name: unknown): string {
  // Ubah ke teks.
  return String(name ?? "")
    // Pisahkan huruf dan tanda aksen (normalisasi NFKD).
    .normalize("NFKD")
    // Buang tanda aksen.
    .replace(/[̀-ͯ]/g, "")
    // Ganti karakter selain huruf dan angka dengan tanda hubung.
    .replace(/[^A-Za-z0-9]+/g, "-")
    // Buang tanda hubung di awal dan akhir.
    .replace(/^-+|-+$/g, "")
    // Batasi 40 karakter.
    .slice(0, 40)
    // Buang tanda hubung sisa di akhir.
    .replace(/-+$/g, "");
}

// Tiga pembentuk nama berkas, mencerminkan worker: CV = `CV-<slug>.<ext>` (atau `CV.<ext>` bila nama kosong); surat = `<slug>-Cover-Letter.pdf`; dokumen = `<slug>-Transcript|Portfolio.<ext>`.
// Template literal bersarang: `${ ... ? `...` : "..." }` memilih bentuk dengan atau tanpa slug.
export const cvFileName = (name: unknown, ext: string): string => `${applicantSlug(name) ? `CV-${applicantSlug(name)}` : "CV"}.${ext.toLowerCase()}`;
export const coverLetterFileName = (name: unknown): string => (applicantSlug(name) ? `${applicantSlug(name)}-Cover-Letter.pdf` : "Cover-Letter.pdf"); // nama berkas surat: <slug>-Cover-Letter.pdf, atau Cover-Letter.pdf bila nama kosong
// Nama berkas dokumen tambahan: <slug>-Transcript atau Portfolio plus ekstensi.
export const documentFileName = (kind: DocumentKind, name: unknown, ext: string): string =>
  `${applicantSlug(name) ? `${applicantSlug(name)}-` : ""}${kind === "transcript" ? "Transcript" : "Portfolio"}.${ext.toLowerCase()}`; // gabungan slug, jenis, dan ekstensi huruf kecil

/**
 * Ekstensi CV dari tautan bertanda tangan.
 *
 * Parameter: `url` (`unknown`). Nilai kembali: "pdf", "doc", atau "docx" (huruf kecil); "pdf" bila tautan tidak menyebut ekstensi (worker memakai tipe isi berkas); `null` bila bukan tautan `https`.
 * Langkah: bukan string atau kosong -> null; `new URL(...)` di dalam try/catch (URL tidak sah melempar galat -> null); protokol harus `https:`; regex `/\.(pdf|docx?)$/i` pada `pathname` (`docx?` = "doc" atau "docx"; `$` = di akhir) lalu `?.[1].toLowerCase() ?? "pdf"`.
 * Efek samping: tidak ada.
 * Kalau diubah: mengizinkan `http:` membuka tautan tak terenkripsi untuk dokumen pribadi.
 */
/** Ekstensi CV dari tautan bertanda tangan; "pdf" bila tautan tak menyebutnya (worker memakai tipe isi berkas). Null: bukan tautan https. */
export function resumeExtFromUrl(url: unknown): string | null {
  // Bukan teks atau kosong: tidak ada ekstensi.
  if (typeof url !== "string" || url.trim() === "") return null;
  // Variabel hasil parse.
  let parsed: URL;
  try { // new URL melempar galat bila URL tidak valid
    // Parse URL.
    parsed = new URL(url.trim());
  } catch { // URL tidak valid
    // null.
    return null;
  }
  // Hanya https yang dipakai.
  if (parsed.protocol !== "https:") return null;
  // Ambil ekstensi pdf, doc, atau docx dari jalur; bila tidak ada, anggap pdf.
  return /\.(pdf|docx?)$/i.exec(parsed.pathname)?.[1].toLowerCase() ?? "pdf";
}

// Tiga tabel teks: kata benda (dalam kalimat), label pendek (judul), dan label lengkap per jenis lampiran.
const DOC_NOUN: Record<DocumentKind, string> = { transcript: "transkrip nilai", portfolio: "portofolio" };
const DOC_LABEL: Record<DocumentKind, string> = { transcript: "Transkrip nilai", portfolio: "Portofolio" }; // label pendek per jenis dokumen
const KIND_LABEL: Record<AttachmentKind, string> = { cv: "CV", cover_letter: "Cover letter (PDF)", transcript: DOC_LABEL.transcript, portfolio: DOC_LABEL.portfolio }; // label lengkap per jenis lampiran

// Dua pesan peringatan CV. Yang kedua dipakai bila CV ada di profil tetapi diunggah SESUDAH draf diajukan, jadi tidak ikut di persetujuan ini.
export const NO_CV_WARNING = "Kamu belum mengunggah CV; email terkirim tanpa CV.";
// Peringatan: CV ada di profil tetapi belum ikut di persetujuan.
export const CV_NOT_ON_APPROVAL_WARNING =
  "CV di profilmu belum ikut di persetujuan ini (diunggah sesudah draf diajukan), jadi email terkirim tanpa CV. Ajukan draf lagi dari halaman Lowongan agar CV terlampir.";

// Label satu lampiran: surat lamaran tanpa nama berkas ("Cover letter (PDF)"), jenis lain memuat nama berkas ("CV (CV-Budi.pdf)").
const labelOf = (kind: AttachmentKind, filename: string): string => (kind === "cover_letter" ? KIND_LABEL.cover_letter : `${KIND_LABEL[kind]} (${filename})`);

/**
 * Masukan perencanaan: `resumeUrl` (tautan bertanda tangan dari `approval_requests.resume_url`), `profileHasCv` (hanya untuk memilih pesan peringatan), `coverLetter` (teks surat yang disetujui),
 * `applicantName`, `jobText` (hasil `jobPostingText`), `documents` (ekstensi dokumen profil tersimpan; `Partial<Record<...>>` = objek yang boleh tidak punya salah satu kunci).
 */
export interface PlanInput {
  /** `approval_requests.resume_url` (tautan bertanda tangan). Kosong: persetujuan tidak punya CV. */
  resumeUrl?: string | null; // tautan CV di persetujuan
  /** Profil punya CV (`profiles.resume_url` sah). Dipakai hanya untuk memilih pesan peringatan. */
  profileHasCv?: boolean; // profil punya CV
  /** Surat yang disetujui: tanpa isi, tidak ada email (worker menolak), jadi tidak ada PDF surat. */
  coverLetter?: string | null; // surat yang disetujui
  applicantName?: string | null; // nama pelamar untuk nama berkas
  /** Judul, deskripsi, dan persyaratan lowongan (jobPostingText). */
  jobText: string; // teks lowongan
  /** Ekstensi dokumen profil yang tersimpan (pdf, doc, docx), atau null bila tidak ada. */
  documents: Partial<Record<DocumentKind, string | null>>; // ekstensi dokumen tersimpan
}

/**
 * Merencanakan lampiran untuk satu persetujuan (cermin perilaku worker).
 *
 * Parameter: `input` (`PlanInput`). Nilai kembali: `AttachmentPlan` (`items`, `warnings`, `noCv`).
 * Langkah:
 * 1. CV: bila `resumeUrl` valid (`resumeExtFromUrl`), masukkan "cv". Bila tidak: peringatan `cv_not_on_approval` (profil punya CV) atau `no_cv`.
 * 2. Surat lamaran: bila teks surat tidak kosong, masukkan "cover_letter" sebagai PDF.
 * 3. Untuk tiap dokumen yang diminta lowongan (`documentsAskedFor`): bila ada ekstensinya di profil, masukkan; bila tidak, peringatan `document_missing`.
 * 4. `noCv` = tidak ada ekstensi CV yang sah.
 * Urutan item sama dengan pesan email: CV, surat, transkrip, portofolio.
 * Efek samping: tidak ada.
 * Kalau diubah: bila aturan "hanya bila diminta DAN ada" diubah, pratinjau menyimpang dari worker dan pengguna melihat daftar lampiran yang salah.
 */
/** Daftar lampiran yang direncanakan untuk satu persetujuan, urutan sama dengan pesan: CV, surat, transkrip, portofolio. */
export function planEmailAttachments(input: PlanInput): AttachmentPlan {
  // Daftar lampiran.
  const items: PlannedAttachment[] = [];
  // Daftar peringatan.
  const warnings: AttachmentWarning[] = [];

  // Ekstensi CV dari tautan persetujuan.
  const cvExt = resumeExtFromUrl(input.resumeUrl);
  // Ada CV di persetujuan:
  if (cvExt) {
    // Nama berkas CV.
    const filename = cvFileName(input.applicantName, cvExt);
    // Tambahkan CV.
    items.push({ kind: "cv", filename, label: labelOf("cv", filename) });
  // Tidak ada CV di persetujuan tetapi ada di profil:
  } else if (input.profileHasCv) {
    // Peringatan: CV belum ikut persetujuan.
    warnings.push({ code: "cv_not_on_approval", kind: "cv", message: CV_NOT_ON_APPROVAL_WARNING });
  // Tidak ada CV sama sekali:
  } else {
    // Peringatan: belum mengunggah CV.
    warnings.push({ code: "no_cv", kind: "cv", message: NO_CV_WARNING });
  }

  // Ada surat yang disetujui: ikut sebagai PDF.
  if (typeof input.coverLetter === "string" && input.coverLetter.trim() !== "") {
    // Nama berkas surat.
    const filename = coverLetterFileName(input.applicantName);
    // Tambahkan surat.
    items.push({ kind: "cover_letter", filename, label: labelOf("cover_letter", filename) });
  }

  // Untuk tiap dokumen yang diminta lowongan:
  for (const kind of documentsAskedFor(input.jobText)) {
    // Ekstensi dokumen di profil.
    const ext = input.documents[kind];
    // Ada: tambahkan lampiran.
    if (ext) {
      // Nama berkas dokumen.
      const filename = documentFileName(kind, input.applicantName, ext);
      // Tambahkan.
      items.push({ kind, filename, label: labelOf(kind, filename) });
    // Tidak ada: peringatan.
    } else {
      // Peringatan dokumen belum ada.
      warnings.push({
        code: "document_missing", // kode peringatan
        kind, // jenis dokumen
        message: `Lowongan ini tampaknya meminta ${DOC_NOUN[kind]}, tetapi belum ada di profilmu; email terkirim tanpa ${DOC_NOUN[kind]}.`, // pesan peringatan
      });
    }
  }

  // Kembalikan rencana; noCv true bila tidak ada CV.
  return { items, warnings, noCv: !cvExt };
}

// ---------------------------------------------------------------------------------------------
// Yang tercatat sesudah kirim (application_logs.details.attachments / dropped, ditulis worker)
// ---------------------------------------------------------------------------------------------

/**
 * Satu lampiran yang tercatat benar-benar terlampir: jenis dan nama berkas.
 */
export interface SentAttachment {
  kind: AttachmentKind; // jenis lampiran
  filename: string; // nama berkas
}

/**
 * Satu lampiran yang tidak terlampir, beserta alasan: `no_cv` (belum diunggah), `unavailable` (tidak bisa diambil), `size_cap` (melebihi batas ukuran).
 */
export interface NotSentAttachment {
  kind: AttachmentKind; // jenis lampiran
  reason: "no_cv" | "unavailable" | "size_cap"; // alasan tidak terlampir
}

/**
 * Ringkasan pasca kirim: `attached` (terlampir) dan `notAttached` (tidak terlampir).
 */
export interface SentAttachments {
  attached: SentAttachment[]; // lampiran yang terkirim
  notAttached: NotSentAttachment[]; // lampiran yang tidak terkirim
}

// Daftar jenis dan alasan yang sah, untuk memeriksa data log (yang bisa rusak atau berasal dari versi worker lama). `NotSentAttachment["reason"]` = tipe bidang `reason` dari antarmuka itu (indexed access type).
const KINDS: readonly AttachmentKind[] = ["cv", "cover_letter", "transcript", "portfolio"];
const REASONS: readonly NotSentAttachment["reason"][] = ["no_cv", "unavailable", "size_cap"]; // alasan sah: CV tidak ada

/**
 * Membersihkan nama berkas dari log sebelum ditampilkan sebagai teks: karakter kontrol diganti spasi, dipangkas, dan dipotong 120 karakter.
 * Regex `[\u0000-\u001f\u007f-\u009f]` = karakter kontrol C0 dan C1 (kode 0 sampai 31, dan 127 sampai 159).
 */
/** Nama berkas dari log ditampilkan sebagai teks: karakter kontrol dibuang, panjang dibatasi. */
// Nama berkas dibersihkan (karakter kontrol dibuang).
const safeName = (v: unknown): string => String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim().slice(0, 120);

/**
 * Membaca `details` baris log `email_apply` yang sukses.
 *
 * Parameter: `details` (`unknown`, kolom JSON dari `application_logs`). Nilai kembali: `SentAttachments`, atau `null` bila log tidak memuat daftar lampiran (email lama, sebelum fitur lampiran).
 * Langkah: pastikan `details` objek dengan `attachments` berupa array; saring tiap elemen (`kind` harus sah dan `filename` tidak kosong setelah `safeName`); bila ada `dropped` (array), saring (`kind` dan `reason` harus sah).
 * Isi yang bentuknya salah diabaikan dan fungsi tidak pernah melempar galat. `(a as any)?.kind` = akses aman pada nilai bertipe tak dikenal (`any` mematikan pemeriksaan tipe di titik itu karena data berasal dari JSON).
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus penyaringan membuat data log yang rusak tampil mentah di layar.
 */
/**
 * Membaca `details` baris log email_apply yang sukses. Null bila log tidak memuat daftar lampiran (email lama,
 * sebelum fitur lampiran). Isi yang bentuknya salah diabaikan, tidak pernah melempar.
 */
export function parseSentAttachments(details: unknown): SentAttachments | null {
  // Ambil details sebagai objek bila berupa objek.
  const d = details && typeof details === "object" ? (details as Record<string, unknown>) : null;
  // Tanpa daftar attachments: null.
  if (!d || !Array.isArray(d.attachments)) return null;
  // Wadah lampiran terkirim.
  const attached: SentAttachment[] = [];
  // Telusuri tiap butir.
  for (const a of d.attachments) {
    // Jenis lampiran.
    const kind = (a as any)?.kind;
    // Nama berkas yang sudah dibersihkan.
    const filename = safeName((a as any)?.filename);
    // Simpan hanya jenis sah dengan nama tidak kosong.
    if (KINDS.includes(kind) && filename) attached.push({ kind, filename });
  }
  // Wadah lampiran yang tidak terkirim.
  const notAttached: NotSentAttachment[] = [];
  // Ada daftar dropped:
  if (Array.isArray(d.dropped)) {
    // Telusuri tiap butir.
    for (const x of d.dropped) {
      // Jenis.
      const kind = (x as any)?.kind;
      // Alasan.
      const reason = (x as any)?.reason;
      // Simpan hanya jenis dan alasan yang sah.
      if (KINDS.includes(kind) && REASONS.includes(reason)) notAttached.push({ kind, reason });
    }
  }
  // Kembalikan keduanya.
  return { attached, notAttached };
}

/**
 * Teks satu baris untuk lampiran yang terlampir: "CV (CV-Budi-Uji.pdf), Cover letter (PDF), ...". `.map(...).join(", ")` mengubah tiap lampiran menjadi label lalu menggabungnya dengan koma.
 */
/** "CV (CV-Budi-Uji.pdf), Cover letter (PDF), ..." untuk satu baris status. */
export function describeSentAttachments(sent: SentAttachments): string {
  // Gabungkan label tiap lampiran dengan koma.
  return sent.attached.map((a) => labelOf(a.kind, a.filename)).join(", ");
}

// Kata untuk tiap alasan tidak terlampir. `Record<NotSentAttachment["reason"], string>` memaksa semua alasan punya teks (kalau ada alasan baru, TypeScript menegur).
const REASON_TEXT: Record<NotSentAttachment["reason"], string> = {
  no_cv: "belum diunggah", // alasan: CV belum diunggah
  unavailable: "tidak bisa diambil", // alasan: tidak bisa diambil
  size_cap: "terlalu besar", // alasan: terlalu besar
};

const SHORT_LABEL: Record<AttachmentKind, string> = { cv: "CV", cover_letter: "Cover letter", transcript: DOC_LABEL.transcript, portfolio: DOC_LABEL.portfolio }; // label pendek per jenis

/**
 * Teks satu baris untuk lampiran yang tidak terlampir: "CV (belum diunggah), Transkrip nilai (tidak bisa diambil)". Kosong bila semuanya terlampir.
 */
/** "CV (belum diunggah), Transkrip nilai (tidak bisa diambil)". Kosong bila semuanya terlampir. */
export function describeNotAttached(sent: SentAttachments): string {
  // Gabungkan "label (alasan)" tiap lampiran yang tidak terkirim.
  return sent.notAttached.map((n) => `${SHORT_LABEL[n.kind]} (${REASON_TEXT[n.reason]})`).join(", ");
}

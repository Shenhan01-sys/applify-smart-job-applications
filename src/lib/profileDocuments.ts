/**
 * profileDocuments.ts : aturan murni untuk dokumen tambahan opsional di Profil Saya (transkrip nilai dan berkas portofolio).
 *
 * PERAN
 * Selain CV, pengguna boleh mengunggah transkrip dan portofolio berupa berkas. Berkasnya disimpan di bucket privat `resumes` (sama dengan CV) dalam folder pengguna sendiri,
 * dan path objeknya dicatat di kolom `profiles.transcript_url` dan `profiles.portfolio_file_url`. File ini berisi aturannya: jenis dokumen, kolom tujuan, validasi berkas di browser
 * (ukuran, tipe, "magic bytes" isi berkas), bentuk nama objek, cara membaca path dengan aman, dan cara mengenali galat "kolom belum ada" (bila migrasi belum dijalankan).
 * Seluruh fungsi murni (tanpa impor).
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/services/profileDocumentService.ts` (alur unggah, baca, hapus dokumen), `src/components/profile/ProfileDocumentsCard.tsx` (kartu di halaman Profil),
 *   `src/lib/emailAttachments.ts` (menentukan lampiran email), dan `src/services/emailApplyService.ts`.
 * - Aturan berkasnya sengaja sama dengan CV (`src/lib/resumeUpload.ts`) dan dengan worker yang mengunggahnya ke formulir (`worker/src/lib/profileDocuments.ts`).
 *   Angka 5 MB diperiksa tes silang repo di backend.
 * - Tes penjaga: `tests/profileDocuments.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti FormRequest dengan aturan `mimes:pdf,doc,docx|max:5120` untuk dua kolom upload di tabel `profiles`, ditambah pemeriksaan isi berkas yang tidak bawaan Laravel.
 * Kolom `transcript_url` dan `portfolio_file_url` sepadan dengan dua kolom varchar di MySQL yang menyimpan path berkas.
 *
 * DAFTAR ISI
 * - `DocumentKind`, `DOCUMENT_KINDS`, `DOCUMENT_COLUMN`, `DOCUMENT_LABEL`, `DOCUMENT_NOUN` : jenis dokumen dan petanya.
 * - `DOCUMENT_MAX_BYTES`, `DOCUMENT_TYPES`, `DOCUMENT_ACCEPT`                           : batas ukuran dan tipe yang diterima.
 * - `documentReason*`                      : empat pembuat pesan penolakan.
 * - `hasDocumentMagicBytes(bytes, ext)`     : pemeriksaan isi berkas.
 * - `validateDocumentFile(kind, file)`      : pemeriksaan ukuran dan tipe.
 * - `documentObjectPath`, `fileNamePattern`, `parseDocumentPath`, `documentFileLabel` : nama objek, membaca path, label.
 * - `isMissingDocumentColumn(error)`        : mengenali galat kolom belum ada.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apa itu magic bytes dan kenapa dipakai?"
 *    Jawab: byte-byte awal yang khas pada tiap format berkas (PDF `%PDF-`, DOCX `PK` + 03 04, DOC `D0 CF 11 E0 A1 B1 1A E1`). Ekstensi dan MIME bisa dipalsukan, byte isi jauh lebih sulit.
 * 2. "Kenapa PDF boleh punya `%PDF-` hingga 1024 byte pertama, bukan tepat di byte 0?"
 *    Jawab: spesifikasi PDF mengizinkan sedikit data sebelum header, dan sebagian program ekspor memang menaruhnya. Pemindaian dibatasi 1024 byte supaya tetap murah.
 * 3. "Kenapa ada `isMissingDocumentColumn`?"
 *    Jawab: kolom dokumen datang dari migrasi. Selama migrasi belum dijalankan, membaca atau menulis kolom itu gagal dengan kode Postgres 42703 atau PostgREST PGRST204;
 *    aplikasi lalu menampilkan "Dokumen tambahan belum tersedia" alih-alih galat teknis.
 */
/**
 * Dokumen tambahan opsional di Profil Saya: transkrip nilai dan berkas portofolio.
 * Berkasnya disimpan di bucket privat `resumes` yang sama dengan CV, di folder pengguna sendiri, dan path objeknya
 * di `profiles.transcript_url` dan `profiles.portfolio_file_url` (migrasi 2026-11-23_profile_optional_documents.sql).
 * Aturan berkasnya sengaja sama dengan CV (5 MB; PDF, DOC, DOCX) dan dengan worker yang mengunggahnya ke formulir.
 * Tanpa impor, supaya bisa dites dengan `node --test`.
 */

/**
 * Dua jenis dokumen: "transcript" dan "portfolio" (union type).
 */
export type DocumentKind = "transcript" | "portfolio";

// `readonly DocumentKind[]` = array hanya-baca; berguna untuk mengulang (loop) semua jenis dokumen.
export const DOCUMENT_KINDS: readonly DocumentKind[] = ["transcript", "portfolio"];

/**
 * Batas ukuran dokumen: 5 * 1024 * 1024 = 5.242.880 byte (5 MB), sama dengan CV dan worker. Kalau diubah: harus diubah juga di worker, kalau tidak berkas yang lolos di browser bisa ditolak worker.
 */
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

/** MIME yang diterima bucket `resumes`, dipetakan ke ekstensi berkas. */
export const DOCUMENT_TYPES: Record<string, string> = {
  "application/pdf": "pdf", // PDF
  "application/msword": "doc", // Word lama (.doc)
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", // Word modern (.docx)
};

/** Nilai atribut `accept` untuk input berkas dokumen tambahan. */
export const DOCUMENT_ACCEPT = ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// Pemetaan jenis -> nama kolom `profiles`. Tipe nilainya dibatasi ke dua teks persis (`"transcript_url" | "portfolio_file_url"`), jadi salah ketik nama kolom ditolak TypeScript.
/** Kolom `profiles` yang menyimpan path objek tiap jenis dokumen. */
export const DOCUMENT_COLUMN: Record<DocumentKind, "transcript_url" | "portfolio_file_url"> = {
  transcript: "transcript_url", // dokumen transkrip disimpan di kolom profiles.transcript_url
  portfolio: "portfolio_file_url", // dokumen portofolio disimpan di kolom profiles.portfolio_file_url
};

/** Nama slot di halaman profil. */
export const DOCUMENT_LABEL: Record<DocumentKind, string> = {
  transcript: "Transkrip nilai", // label slot transkrip
  portfolio: "Portofolio (berkas)", // label slot portofolio
};

// Kata benda pendek ("transkrip", "portofolio") untuk disisipkan ke pesan galat.
/** Sebutan pendek di tengah kalimat galat. */
const DOCUMENT_NOUN: Record<DocumentKind, string> = {
  transcript: "transkrip", // kata untuk pesan galat transkrip
  portfolio: "portofolio", // kata untuk pesan galat portofolio
};

// Pesan yang dipakai saat kolom dokumen belum ada di database (migrasi belum dijalankan). Dipasangkan dengan `isMissingDocumentColumn`.
/** Pesan saat kolom baru belum ada di database (migrasi belum dijalankan). */
export const DOCUMENTS_UNAVAILABLE = "Dokumen tambahan belum tersedia.";

// Regex /\.(pdf|doc|docx)$/ : titik harfiah lalu salah satu ekstensi, di akhir nama. Membedakan huruf besar kecil; pemanggil mengubah nama ke huruf kecil dulu.
const FILE_EXT = /\.(pdf|doc|docx)$/;

// Dari ekstensi ke tipe MIME, dipakai bila browser tidak mengisi MIME berkas.
const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  pdf: "application/pdf", // ekstensi pdf menjadi MIME application/pdf
  doc: "application/msword", // ekstensi doc menjadi MIME Word lama
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // ekstensi docx menjadi MIME Word modern
};

/**
 * Bagian minimal objek `File` yang dibutuhkan validasi (nama, ukuran, tipe MIME).
 */
export interface DocumentFileInfo {
  name: string; // nama berkas asli
  size: number; // ukuran dalam byte
  type: string; // tipe MIME menurut browser (bisa kosong)
}

/**
 * Hasil validasi: sukses (`ok: true`, dengan `ext` dan `contentType`) atau gagal (`ok: false`, dengan `reason`). Cek `ok` dulu supaya TypeScript tahu bidang mana yang tersedia.
 */
export type DocumentValidation = { ok: true; ext: string; contentType: string } | { ok: false; reason: string };

/**
 * Hasil membaca path dokumen dari kolom `profiles`: path objek dan nama berkas.
 */
export interface DocumentRef {
  /** Path objek di bucket: `<user_id>/<jenis>-<waktu>.<ekstensi>`. */
  path: string;
  fileName: string; // nama berkas (bagian path setelah tanda "/")
}

// Empat pembuat pesan penolakan (berkas kosong, format salah, terlalu besar, isi tidak sesuai format). Fungsi panah dengan template literal: `${...}` menyisipkan nilai ke teks.
// Pesan menyebut jenis dokumen lewat `DOCUMENT_NOUN` supaya jelas berkas mana yang bermasalah.
export const documentReasonEmpty = (kind: DocumentKind): string => `Berkas ${DOCUMENT_NOUN[kind]} kosong. Pilih berkas lain.`;
export const documentReasonType = (kind: DocumentKind): string => `Format ${DOCUMENT_NOUN[kind]} harus PDF, DOC, atau DOCX.`; // pesan bila formatnya bukan PDF/DOC/DOCX
export const documentReasonSize = (kind: DocumentKind): string => `Ukuran ${DOCUMENT_NOUN[kind]} terlalu besar, maksimal 5 MB.`; // pesan bila ukuran melebihi 5 MB
export const documentReasonCorrupt = (kind: DocumentKind, ext: string): string => // pesan bila isi berkas tidak cocok dengan ekstensinya (rusak atau diganti namanya)
  `Isi berkas ${DOCUMENT_NOUN[kind]} tidak sesuai format ${ext.toUpperCase()} atau rusak. Pilih berkas ${ext.toUpperCase()} yang asli.`; // ext.toUpperCase() menampilkan ekstensi dengan huruf besar di pesan

/**
 * Memeriksa isi berkas dari byte awalnya (audit 48.1 BS-U1-04).
 *
 * Parameter: `bytes` (`Uint8Array`, byte awal berkas), `ext` ("pdf", "doc", "docx"; titik di depan dan huruf besar dimaklumi lewat `replace(/^\./, "")` dan `toLowerCase()`).
 * Nilai kembali: boolean.
 * Aturan: kurang dari 4 byte -> false. PDF: cari urutan `25 50 44 46 2D` ("%PDF-") di dalam 1024 byte pertama (loop `i <= limit - 5` agar tidak melewati ujung array).
 * DOCX (format zip): 50 4B 03 04 ("PK" + 03 04). DOC (format OLE lama): delapan byte D0 CF 11 E0 A1 B1 1A E1. Ekstensi lain -> false.
 * Awalan `0x` = angka heksadesimal (0x25 = 37 desimal).
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan pemeriksaan membuat berkas palsu (mis. teks biasa bernama .pdf) lolos ke Storage.
 */
/**
 * Validasi magic bytes dokumen di browser sebelum dikirim ke Storage (audit 48.1 BS-U1-04).
 * PDF mengizinkan header `%PDF-` dalam 1024 byte pertama; DOCX = `PK\x03\x04`; DOC = `D0 CF 11 E0 A1 B1 1A E1`.
 */
export function hasDocumentMagicBytes(bytes: Uint8Array, ext: string): boolean {
  // Tanpa byte atau kurang dari 4 byte: pasti bukan berkas dokumen yang sah.
  if (!bytes || bytes.length < 4) return false;
  // Rapikan ekstensi: buang titik di depan, jadikan huruf kecil.
  const clean = String(ext ?? "").replace(/^\./, "").toLowerCase();
  // PDF: penanda "%PDF-" harus ada di awal berkas.
  if (clean === "pdf") {
    // Periksa paling banyak 1024 byte pertama (PDF boleh didahului sedikit sampah).
    const limit = Math.min(bytes.length, 1024);
    // Geser satu byte demi satu sampai posisi yang masih menyisakan 5 byte.
    for (let i = 0; i <= limit - 5; i++) {
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) { // cocokkan lima byte 0x25 0x50 0x44 0x46 0x2d = karakter "%PDF-"
        return true; // penanda ditemukan: berkas benar-benar PDF
      }
    }
    // Penanda tidak ada di 1 KB pertama: bukan PDF.
    return false;
  }
  // DOCX adalah arsip ZIP, jadi harus diawali "PK" lalu 0x03 0x04.
  if (clean === "docx") {
    return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04; // cocokkan empat byte pertama 0x50 0x4b 0x03 0x04
  }
  // DOC lama memakai format OLE2 dengan tanda tangan 8 byte (D0 CF 11 E0 A1 B1 1A E1).
  if (clean === "doc") {
    // Syarat: minimal 8 byte dan setiap byte sama dengan tanda tangan.
    return (
      bytes.length >= 8 && // panjang minimal 8 byte
      bytes[0] === 0xd0 && // byte 1 = 0xd0
      bytes[1] === 0xcf && // byte 2 = 0xcf
      bytes[2] === 0x11 && // byte 3 = 0x11
      bytes[3] === 0xe0 && // byte 4 = 0xe0
      bytes[4] === 0xa1 && // byte 5 = 0xa1
      bytes[5] === 0xb1 && // byte 6 = 0xb1
      bytes[6] === 0x1a && // byte 7 = 0x1a
      bytes[7] === 0xe1 // byte 8 = 0xe1
    );
  }
  // Ekstensi lain tidak dikenal: tolak.
  return false;
}

/**
 * Memeriksa berkas pilihan pengguna (ukuran dan jenis). Sama dengan `validateResumeFile` di `resumeUpload.ts`, hanya pesan penolakannya menyebut jenis dokumen.
 *
 * Parameter: `kind`, `file` (`DocumentFileInfo`). Nilai kembali: `DocumentValidation`.
 * Langkah: ukuran > 0 dan berupa angka hingga; MIME dinormalkan (`split(";")[0].trim().toLowerCase()`); diterima bila ada di `DOCUMENT_TYPES` (dicek `hasOwnProperty.call` agar kunci bawaan objek seperti
 * "constructor" tidak lolos), atau bila MIME kosong/`application/octet-stream` dan nama berakhiran .pdf/.doc/.docx; lalu ukuran <= 5 MB.
 * Efek samping: tidak ada.
 * Kalau diubah: pemeriksaan isi (magic bytes) dilakukan terpisah oleh pemanggil setelah fungsi ini lolos.
 */
/**
 * Memeriksa berkas pilihan pengguna. Berkas diterima bila MIME-nya salah satu dari DOCUMENT_TYPES, atau bila MIME
 * kosong atau `application/octet-stream` (sebagian browser dan sistem operasi tidak mengisinya) tetapi nama
 * berkasnya berakhiran .pdf, .doc, atau .docx tanpa membedakan huruf besar dan kecil.
 */
export function validateDocumentFile(kind: DocumentKind, file: DocumentFileInfo): DocumentValidation {
  // Ukuran berkas sebagai angka; `file?.size` aman bila file null.
  const size = Number(file?.size);
  // Ukuran bukan angka terhingga atau 0 atau kurang: berkas kosong, tolak.
  if (!Number.isFinite(size) || size <= 0) return { ok: false, reason: documentReasonEmpty(kind) };

  // MIME dari browser: ambil bagian sebelum ";" (buang parameter seperti charset), trim, huruf kecil.
  const mime = String(file?.type ?? "").split(";")[0].trim().toLowerCase();
  let ext = ""; // ekstensi hasil; kosong artinya belum dikenali
  let contentType = ""; // MIME hasil; kosong artinya belum dikenali
  // MIME ada di tabel DOCUMENT_TYPES (hasOwnProperty menghindari kunci bawaan objek seperti "constructor").
  if (Object.prototype.hasOwnProperty.call(DOCUMENT_TYPES, mime)) {
    ext = DOCUMENT_TYPES[mime]; // ekstensi diambil dari tabel
    contentType = mime; // MIME dipakai apa adanya
  // MIME kosong atau umum (octet-stream) berarti browser tidak tahu jenisnya: tebak dari nama berkas.
  } else if (mime === "" || mime === "application/octet-stream") {
    // Cocokkan nama berkas (trim, huruf kecil) dengan regex FILE_EXT.
    const fromName = FILE_EXT.exec(String(file?.name ?? "").trim().toLowerCase());
    // Ada yang cocok:
    if (fromName) {
      ext = fromName[1]; // ekstensi = grup tangkapan pertama regex (pdf, doc, atau docx)
      contentType = CONTENT_TYPE_BY_EXT[ext]; // MIME diambil dari tabel ekstensi ke MIME
    }
  }
  // Ekstensi tidak dikenali: tolak karena format.
  if (!ext) return { ok: false, reason: documentReasonType(kind) };
  // Lebih dari 5 MB: tolak karena ukuran.
  if (size > DOCUMENT_MAX_BYTES) return { ok: false, reason: documentReasonSize(kind) };
  // Lolos semua pemeriksaan: kembalikan ok beserta ekstensi dan MIME.
  return { ok: true, ext, contentType };
}

/**
 * Nama objek untuk dokumen baru: `<userId>/<jenis>-<waktu>.<ekstensi>`.
 *
 * `stamp = Math.max(0, Math.trunc(Number(now)) || 0)`: ubah ke angka, buang pecahan, `|| 0` mengganti NaN dengan 0, dan angka negatif dijadikan 0.
 * Kalau diubah: format ini dicocokkan oleh `fileNamePattern` dan aturan worker; mengubahnya sepihak membuat dokumen lama tidak terbaca.
 */
/** Path objek untuk dokumen baru. Nama memuat waktu unggah, jadi berkas baru tidak menimpa yang lama sebelum penggantian berhasil. */
export function documentObjectPath(kind: DocumentKind, userId: string, ext: string, now: number): string {
  // Stempel waktu bilangan bulat: trunc membuang desimal, `|| 0` mengubah NaN menjadi 0, Math.max menjaga tidak negatif.
  const stamp = Math.max(0, Math.trunc(Number(now)) || 0);
  // Bentuk path: <userId>/<jenis>-<stempel>.<ekstensi huruf kecil>.
  return `${userId}/${kind}-${stamp}.${String(ext).toLowerCase()}`;
}

/**
 * Membuat regex nama berkas sah untuk satu jenis: `^<jenis>-<angka 1-16 digit>.<pdf|doc|docx>$`.
 *
 * `new RegExp(`...`)` membuat regex dari string; `\\d` di dalam template menjadi `\d` (digit), `\\.` menjadi `\.` (titik harfiah), `(?:...)` = kelompok tanpa penangkapan.
 * Kalau diubah: batas 16 digit cukup untuk waktu dalam milidetik.
 */
/** Nama berkas yang sah untuk satu jenis: `transcript-<waktu>.<pdf|doc|docx>` atau `portfolio-<waktu>.<pdf|doc|docx>`. */
const fileNamePattern = (kind: DocumentKind): RegExp => new RegExp(`^${kind}-\\d{1,16}\\.(?:pdf|doc|docx)$`);

/**
 * Membaca nilai kolom dokumen `profiles` dengan aman.
 *
 * Parameter: `kind`, `value` (`unknown`), `userId`. Nilai kembali: `{ path, fileName }` atau `null`.
 * Syarat sah (sama dengan worker): string; tepat dua segmen dipisah `/`; segmen pertama sama dengan `userId`; nama berkas cocok `fileNamePattern(kind)`. Jenis dokumen lain (misal path
 * transkrip dibaca sebagai portofolio) ditolak karena pola nama memuat jenisnya.
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan syarat folder membuka akses ke berkas pengguna lain.
 */
/**
 * Mengurai nilai kolom dokumen. Aturannya sama dengan worker: tepat dua segmen, segmen pertama adalah id pengguna,
 * nama berkas berbentuk `<jenis>-<waktu>.<ekstensi>` untuk jenis yang diminta. Nilai lain (URL, subfolder, milik
 * pengguna lain, jenis lain, kosong) menghasilkan null.
 */
export function parseDocumentPath(kind: DocumentKind, value: unknown, userId: string): DocumentRef | null {
  // Bukan teks atau userId kosong: tidak valid.
  if (typeof value !== "string" || !userId) return null;
  // Pecah path pada "/".
  const parts = value.split("/");
  // Harus tepat dua bagian: folder dan nama berkas.
  if (parts.length !== 2) return null;
  // Destructuring array: bagian pertama jadi `folder`, kedua jadi `fileName`.
  const [folder, fileName] = parts;
  // Folder harus sama dengan id pengguna ini; path milik orang lain ditolak.
  if (folder !== userId) return null;
  // Nama berkas harus cocok pola <jenis>-<angka>.<ekstensi>.
  if (!fileNamePattern(kind).test(fileName)) return null;
  // Valid: kembalikan path utuh dan nama berkas.
  return { path: value, fileName };
}

/**
 * Nama berkas untuk ditampilkan: segmen terakhir path. Bukan string -> "".
 */
/** Nama berkas untuk ditampilkan: segmen terakhir path. */
export function documentFileLabel(path: string): string {
  // Bukan teks: label kosong.
  if (typeof path !== "string") return "";
  // Pecah path pada "/".
  const parts = path.split("/");
  // Ambil elemen terakhir (nama berkas); `?? ""` sebagai cadangan.
  return parts[parts.length - 1] ?? "";
}

/**
 * Mengenali galat Supabase "kolom dokumen belum ada di database".
 *
 * Parameter: `error` (`unknown`). Nilai kembali: true bila (a) kode `42703` (Postgres undefined column, saat membaca) atau `PGRST204` (PostgREST kolom tidak ada di skema, saat menulis); atau
 * (b) pesan menyebut `transcript_url`/`portfolio_file_url` DAN salah satu frasa "does not exist", "schema cache", "could not find".
 * `\b` = batas kata; `(?:...)` = kelompok tanpa penangkapan; flag `i` = abaikan huruf besar kecil.
 * Efek samping: tidak ada.
 * Kalau diubah: kegagalan mengenali galat ini membuat pengguna melihat galat teknis, bukan "Dokumen tambahan belum tersedia".
 */
/**
 * Apakah galat Supabase berarti kolom dokumen belum ada di database: Postgres 42703 (undefined column, saat membaca)
 * atau PostgREST PGRST204 (kolom tidak ada di skema, saat menulis). Pesan yang menyebut kolomnya juga dikenali.
 */
export function isMissingDocumentColumn(error: unknown): boolean {
  // Galat bukan objek (null atau tipe sederhana): bukan galat kolom hilang.
  if (error === null || typeof error !== "object") return false;
  // Ambil kode galat sebagai teks (42703 = undefined_column di Postgres, PGRST204 = kolom tak ada di schema cache PostgREST).
  const code = String((error as { code?: unknown }).code ?? "");
  // Salah satu kode itu berarti kolom dokumen memang belum ada.
  if (code === "42703" || code === "PGRST204") return true;
  // Ambil pesan galat sebagai teks.
  const message = String((error as { message?: unknown }).message ?? "");
  // Pesan harus menyebut nama kolom dokumen dan frasa seperti "does not exist", "schema cache", atau "could not find".
  return /\b(?:transcript_url|portfolio_file_url)\b/.test(message) && /does not exist|schema cache|could not find/i.test(message);
}

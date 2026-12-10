/**
 * resumeUpload.ts : aturan unggah CV di browser (ukuran, jenis berkas, isi PDF) dan bentuk path berkas di Storage Supabase.
 *
 * PERAN
 * Sebelum CV diunggah ke bucket Storage `resumes`, browser memeriksa: tidak kosong, tipe PDF/DOC/DOCX, ukuran maksimal 5 MB, dan khusus PDF isinya benar-benar PDF
 * (diawali tanda `%PDF-`). File ini juga menentukan nama objek baru (`<user_id>/cv-<waktu>.<ext>`) dan membaca kembali nilai kolom `profiles.resume_url` secara aman.
 * Aturannya sengaja sama dengan backend dan worker. Seluruh fungsi murni (tanpa impor).
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/services/resumeService.ts` (alur unggah dan ganti CV), `src/routes/profile.tsx` (atribut `accept` input berkas dan label nama berkas),
 *   `src/services/emailApplyService.ts`, dan `src/lib/linkedinImport.ts`.
 * - Aturan 5 MB dan format path dijaga tes silang repo (`backend/tests/gel7-cross-repo-contracts.test.ts` memeriksa angka `5 * 1024 * 1024` di file ini).
 * - Tes penjaga: `tests/resumeUpload.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti aturan validasi `'cv' => 'required|file|mimes:pdf,doc,docx|max:5120'` di FormRequest, ditambah pemeriksaan "magic bytes" yang tidak ada di aturan bawaan Laravel.
 * Path `<user_id>/<nama>` seperti `Storage::disk('resumes')->put($userId.'/cv-'.time().'.pdf')`.
 *
 * DAFTAR ISI
 * - `RESUME_MAX_BYTES`, `RESUME_TYPES`, `RESUME_ACCEPT` : batas ukuran, tipe MIME yang diterima, nilai atribut `accept`.
 * - `FILE_NAME`, `FILE_EXT`, `CONTENT_TYPE_BY_EXT`        : pola nama berkas dan pemetaan ekstensi.
 * - `validateResumeFile(file)`    : pemeriksaan ukuran dan tipe.
 * - `hasPdfSignature(head)`, `validateResumeContent(ext, head)` : pemeriksaan isi PDF.
 * - `resumeObjectPath(userId, ext, now)` : nama objek baru.
 * - `parseResumePath(value, userId)`     : membaca `resume_url` dengan aman.
 * - `resumeFileLabel(path)`               : nama berkas untuk tampilan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa memeriksa isi berkas, bukan hanya ekstensi?"
 *    Jawab: ekstensi dan MIME bisa dipalsukan (mis. DOCX yang diganti nama menjadi .pdf). PDF yang sah selalu diawali `%PDF-`, jadi lima byte awal dibaca dan dicocokkan sebelum apa pun diunggah,
 *    supaya CV lama tidak tergantikan berkas rusak.
 * 2. "Kenapa nama berkas memuat waktu (`cv-<now>`)?"
 *    Jawab: CV baru tidak menimpa CV lama sebelum penggantian berhasil.
 * 3. "Kenapa `parseResumePath` menolak path dengan `..` atau subfolder?"
 *    Jawab: mencegah path traversal dan akses ke berkas pengguna lain. Hanya bentuk `<id-pengguna-ini>/<nama-sah>` yang diterima, sama dengan aturan backend.
 */
/**
 * Aturan unggah CV: validasi berkas di browser dan bentuk path objek di bucket Storage `resumes`.
 * Aturannya sengaja sama dengan backend dan worker (5 MB; PDF, DOC, DOCX; path `<user_id>/<nama-berkas>`),
 * supaya berkas yang lolos di sini juga diterima saat draf diajukan dan saat worker mengunggahnya ke formulir.
 * Tanpa impor, supaya bisa dites dengan `node --test`.
 */

/**
 * Batas ukuran CV: 5 * 1024 * 1024 = 5.242.880 byte (5 MB). Harus sama dengan backend dan worker (dijaga tes silang repo).
 * Kalau diubah: harus diubah juga di backend dan worker, kalau tidak berkas yang lolos di browser bisa ditolak saat draf diajukan.
 */
export const RESUME_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Tipe MIME yang diterima bucket `resumes`, dipetakan ke ekstensi. `Record<string, string>` = objek kunci teks, nilai teks.
 */
/** MIME yang diterima bucket `resumes`, dipetakan ke ekstensi berkas. */
export const RESUME_TYPES: Record<string, string> = {
  "application/pdf": "pdf", // tipe MIME untuk PDF
  "application/msword": "doc", // tipe MIME untuk DOC
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", // tipe MIME untuk DOCX
};

/**
 * Nilai atribut HTML `accept` untuk `<input type="file">`: menyaring pilihan berkas di dialog sistem operasi. Hanya bantuan antarmuka; pemeriksaan sesungguhnya ada di `validateResumeFile`.
 */
/** Nilai atribut `accept` untuk input berkas CV. */
export const RESUME_ACCEPT = ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// Regex nama berkas /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/ : `^` awal teks; `[A-Za-z0-9]` karakter pertama huruf atau angka; `[A-Za-z0-9._-]{0,119}` 0 sampai 119 karakter berikutnya
// berupa huruf, angka, titik, garis bawah, atau strip; `$` akhir teks. Jadi total 1 sampai 120 karakter.
/** Nama berkas yang diterima backend: huruf atau angka di depan, lalu huruf, angka, titik, garis bawah, strip; maksimal 120 karakter. */
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
// Regex ekstensi /\.(pdf|doc|docx)$/ : titik harfiah (`\.`), lalu salah satu dari pdf, doc, docx (urutan `doc|docx` aman karena `$` mengikat akhir teks), di akhir nama.
// Pola ini membedakan huruf besar kecil; pemanggil di `validateResumeFile` mengubah nama ke huruf kecil dulu.
const FILE_EXT = /\.(pdf|doc|docx)$/;

// Kebalikan `RESUME_TYPES`: dari ekstensi ke tipe MIME. Dipakai bila browser tidak mengisi MIME berkas tetapi namanya berakhiran .pdf/.doc/.docx.
const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  pdf: "application/pdf", // PDF
  doc: "application/msword", // DOC
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // DOCX
};

/**
 * Bagian minimal objek `File` yang dibutuhkan validasi: nama, ukuran, tipe MIME. Memudahkan tes dengan objek biasa.
 */
export interface ResumeFileInfo {
  name: string; // nama berkas
  size: number; // ukuran dalam byte
  type: string; // tipe MIME dari browser
}

/**
 * Hasil validasi: sukses (`ok: true` dengan `ext` dan `contentType`) atau gagal (`ok: false` dengan `reason`). Union ber-penanda (discriminated union): cek `ok` dulu, TypeScript lalu tahu bidang mana yang ada.
 */
export type ResumeValidation = { ok: true; ext: string; contentType: string } | { ok: false; reason: string };

/**
 * Hasil membaca `resume_url`: path objek dan nama berkas.
 */
export interface ResumeRef {
  /** Path objek di bucket: `<user_id>/<nama-berkas>`. */
  path: string;
  fileName: string; // nama berkas
}

// Tiga alasan penolakan untuk ditampilkan ke pengguna: berkas kosong, format salah, ukuran terlalu besar.
export const RESUME_REASON_EMPTY = "Berkas CV kosong. Pilih berkas lain.";
export const RESUME_REASON_TYPE = "Format CV harus PDF, DOC, atau DOCX."; // alasan: format salah
export const RESUME_REASON_SIZE = "Ukuran CV terlalu besar, maksimal 5 MB."; // alasan: ukuran terlalu besar

/**
 * Memeriksa berkas pilihan pengguna (ukuran dan jenis).
 *
 * Parameter: `file` (`ResumeFileInfo`). Nilai kembali: `{ ok: true, ext, contentType }` atau `{ ok: false, reason }`.
 * Langkah:
 * 1. Ukuran: `Number(file?.size)`; bila bukan angka hingga atau <= 0 -> "Berkas CV kosong".
 * 2. MIME: `String(file?.type ?? "").split(";")[0].trim().toLowerCase()` membuang parameter seperti `; charset=...`, spasi, dan huruf besar.
 * 3. Bila MIME ada di `RESUME_TYPES` (dicek dengan `Object.prototype.hasOwnProperty.call` agar kunci bawaan objek seperti "constructor" tidak dianggap tipe sah), ambil ekstensinya.
 * 4. Bila MIME kosong atau `application/octet-stream` (sebagian browser/OS tidak mengisinya), coba tebak dari ekstensi nama berkas lewat `FILE_EXT.exec(...)` (`fromName[1]` = isi kurung regex).
 * 5. Tanpa ekstensi sah -> "Format CV harus PDF, DOC, atau DOCX". Ukuran > 5 MB -> "Ukuran CV terlalu besar".
 * Efek samping: tidak ada.
 * Kalau diubah: urutan 5 penting (jenis dicek sebelum ukuran); menghapus penjaga MIME kosong membuat berkas dari sebagian sistem operasi tertolak.
 */
/**
 * Memeriksa berkas pilihan pengguna. Berkas diterima bila MIME-nya salah satu dari RESUME_TYPES, atau bila MIME
 * kosong atau `application/octet-stream` (sebagian browser dan sistem operasi tidak mengisinya) tetapi nama
 * berkasnya berakhiran .pdf, .doc, atau .docx tanpa membedakan huruf besar dan kecil.
 */
export function validateResumeFile(file: ResumeFileInfo): ResumeValidation {
  const size = Number(file?.size); // ukuran berkas
  if (!Number.isFinite(size) || size <= 0) return { ok: false, reason: RESUME_REASON_EMPTY }; // kosong atau bukan angka: tolak

  const mime = String(file?.type ?? "").split(";")[0].trim().toLowerCase(); // tipe MIME tanpa parameter tambahan
  let ext = ""; // ekstensi hasil
  let contentType = ""; // tipe konten hasil
  if (Object.prototype.hasOwnProperty.call(RESUME_TYPES, mime)) { // tipe MIME dikenal:
    ext = RESUME_TYPES[mime]; // ekstensi dari kamus
    contentType = mime; // tipe konten dari browser
  } else if (mime === "" || mime === "application/octet-stream") { // tipe kosong atau umum: andalkan nama berkas
    const fromName = FILE_EXT.exec(String(file?.name ?? "").trim().toLowerCase()); // baca ekstensi dari nama berkas
    if (fromName) { // ada ekstensi sah:
      ext = fromName[1]; // ambil ekstensi
      contentType = CONTENT_TYPE_BY_EXT[ext]; // tipe konten dari kamus ekstensi
    }
  }
  if (!ext) return { ok: false, reason: RESUME_REASON_TYPE }; // format tidak dikenali: tolak
  if (size > RESUME_MAX_BYTES) return { ok: false, reason: RESUME_REASON_SIZE }; // terlalu besar: tolak
  return { ok: true, ext, contentType }; // lolos
}

/**
 * Banyak byte awal berkas yang dibaca untuk memeriksa tanda pengenal isinya (5 byte = panjang "%PDF-").
 */
/** Banyak byte awal berkas yang dibaca untuk memeriksa tanda pengenal isinya. */
export const RESUME_HEAD_BYTES = 5;

// Dua alasan penolakan tambahan untuk pemeriksaan isi. Tanda `+` menyambung dua string panjang agar tidak satu baris sangat panjang.
export const RESUME_REASON_NOT_PDF =
  "Isi berkas ini bukan PDF yang sah (tidak diawali tanda %PDF-), jadi tidak diunggah dan CV yang sudah tersimpan tidak diubah. " + // alasan: isi bukan PDF sah (bagian 1)
  "Pilih berkas PDF lain, atau ekspor ulang CV dari aplikasi tempat kamu membuatnya."; // alasan: isi bukan PDF sah (bagian 2)
export const RESUME_REASON_UNREADABLE = "Berkas CV tidak bisa dibaca. Pilih berkas lain atau coba lagi."; // alasan: berkas tidak terbaca

// Kode byte ASCII (heksadesimal): 0x25 = "%", 0x50 = "P", 0x44 = "D", 0x46 = "F", 0x2d = "-". Setiap PDF sah diawali urutan ini.
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/**
 * True bila lima byte awal sama dengan `%PDF-`. `head` boleh larik byte apa saja (`ArrayLike<number>`) atau kosong. `.every((byte, i) => head[i] === byte)` memeriksa tiap posisi.
 * Kalau diubah: kalau tanda diperlonggar, berkas bukan PDF bisa ikut diunggah sebagai CV.
 */
/** True bila byte awal berkas adalah `%PDF-`. */
export function hasPdfSignature(head: ArrayLike<number> | null | undefined): boolean {
  if (!head || head.length < PDF_SIGNATURE.length) return false; // terlalu sedikit byte: bukan PDF
  return PDF_SIGNATURE.every((byte, i) => head[i] === byte); // lima byte awal harus %PDF-
}

/**
 * Memeriksa isi berkas dari byte awalnya (setelah `validateResumeFile` lolos, sebelum unggah).
 *
 * Parameter: `ext` (ekstensi dari validasi), `head` (byte awal). Nilai kembali: `{ ok: true }` atau `{ ok: false, reason: RESUME_REASON_NOT_PDF }`.
 * Hanya PDF yang diperiksa isinya; DOC dan DOCX langsung lolos. Efek samping: tidak ada.
 * Kalau diubah: bila pemeriksaan ini dilewati, DOCX yang diganti nama menjadi .pdf dapat menimpa CV yang sah.
 */
/**
 * Memeriksa isi berkas dari byte awalnya, setelah `validateResumeFile` lolos dan sebelum apa pun diunggah. Berkas berekstensi
 * atau bertipe PDF yang isinya bukan PDF (rusak, atau DOCX yang diganti nama) ditolak di sini, jadi CV lama tidak
 * tergantikan berkas yang tidak sah. DOC dan DOCX tidak diperiksa isinya.
 */
export function validateResumeContent(ext: string, head: ArrayLike<number> | null | undefined): { ok: true } | { ok: false; reason: string } {
  if (String(ext).toLowerCase() !== "pdf") return { ok: true }; // bukan PDF: tidak perlu cek isi
  return hasPdfSignature(head) ? { ok: true } : { ok: false, reason: RESUME_REASON_NOT_PDF }; // PDF: cek tanda tangan berkas
}

/**
 * Nama objek untuk CV baru: `<userId>/cv-<now>.<ext>`. `now` = waktu dalam milidetik (diberikan pemanggil agar mudah dites). Ekstensi diubah ke huruf kecil.
 * Kalau diubah: format ini juga dibaca `parseResumePath` dan backend; mengubahnya sepihak membuat CV tidak terbaca.
 */
/** Path objek untuk CV baru. Nama memuat waktu unggah, jadi CV baru tidak menimpa yang lama sebelum penggantian berhasil. */
export function resumeObjectPath(userId: string, ext: string, now: number): string {
  return `${userId}/cv-${now}.${ext.toLowerCase()}`; // jalur: id pengguna/cv-waktu.ekstensi
}

/**
 * Membaca nilai kolom `profiles.resume_url` dengan aman.
 *
 * Parameter: `value` (`unknown`), `userId`. Nilai kembali: `{ path, fileName }` atau `null`.
 * Syarat sah (sama dengan backend): string; tepat dua segmen dipisah `/`; segmen pertama sama dengan `userId` (berkas milik pengguna ini); nama berkas lolos `FILE_NAME`, tidak memuat `..`,
 * dan berakhiran pdf/doc/docx. Nilai lain (URL penuh, subfolder, milik pengguna lain, kosong) menghasilkan `null`.
 * Destructuring `const [folder, fileName] = parts` mengambil dua elemen array.
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan syarat `folder !== userId` membuka akses ke berkas pengguna lain.
 */
/**
 * Mengurai nilai `profiles.resume_url`. Aturannya sama dengan backend: tepat dua segmen, segmen pertama adalah
 * id pengguna, nama berkas lolos pola di atas tanpa "..", dan ekstensinya pdf, doc, atau docx.
 * Nilai lain (URL, subfolder, milik pengguna lain, kosong) menghasilkan null.
 */
export function parseResumePath(value: unknown, userId: string): ResumeRef | null {
  if (typeof value !== "string" || !userId) return null; // bukan teks atau tanpa id pengguna: tidak sah
  const parts = value.split("/"); // pecah jalur menjadi folder dan nama berkas
  if (parts.length !== 2) return null; // harus tepat dua bagian
  const [folder, fileName] = parts; // folder dan nama berkas
  if (folder !== userId) return null; // folder harus milik pengguna ini
  if (!FILE_NAME.test(fileName) || fileName.includes("..") || !FILE_EXT.test(fileName)) return null; // nama berkas harus pola aman tanpa "..", dan berakhiran pdf, doc, atau docx
  return { path: value, fileName }; // jalur sah
}

/**
 * Nama berkas untuk ditampilkan: segmen terakhir path (`cv-1733.pdf` dari `<id>/cv-1733.pdf`). Bukan string -> "". `parts[parts.length - 1] ?? ""` mengambil elemen terakhir.
 */
/** Nama berkas untuk ditampilkan: segmen terakhir path. */
export function resumeFileLabel(path: string): string {
  if (typeof path !== "string") return ""; // bukan teks: kosong
  const parts = path.split("/"); // pecah jalur
  return parts[parts.length - 1] ?? ""; // nama berkas terakhir
}

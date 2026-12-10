/**
 * =====================================================================================================
 * uploadRestriction.ts : mengenali teks "petunjuk batas unggahan" yang salah terbaca sebagai pertanyaan formulir
 * =====================================================================================================
 *
 * PERAN FILE
 * Beberapa formulir lowongan (mis. SmartRecruiters) menaruh teks seperti "10MB size limit" atau "Accepted file
 * types: pdf" di dekat kotak unggah. Ekstensi versi lama membacanya sebagai label kolom wajib, sehingga kartu
 * persetujuan menanyakan "10MB size limit" kepada pengguna. Pengguna terpaksa mengarang jawaban. File ini berisi
 * satu fungsi untuk mengenali teks seperti itu agar dibuang saat log percobaan agen dibaca.
 *
 * POSISI DI ALUR APPLIFY
 *   Ekstensi/worker menulis `application_logs.details.questions` dan `details.remaining_required` (log lama
 *   masih memuat teks batas unggahan)
 *     -> src/lib/agentEvidence.ts : memanggil isUploadRestrictionText() untuk menyaring label dan pertanyaan
 *     -> kartu persetujuan tidak lagi menanyakan batas unggahan.
 *   Di backend, aturan yang sama ada di services/extension-file-targets.ts (UPLOAD_RESTRICTION_RE dan
 *   isUploadRestrictionText); perencana backend sudah berhenti menanyakannya, tetapi log lama masih bocor.
 *   Tes: tests/uat027UploadHelperQuestion.test.ts dan tests/agentEvidence.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip aturan validasi `regex:/.../i` pada FormRequest, tetapi dipakai sebagai penyaring: "apakah teks ini
 * hanya catatan, bukan pertanyaan?". Hasilnya true atau false.
 *
 * DAFTAR ISI
 *   UPLOAD_RESTRICTION_RE        : regex pengenal (penjelasan per bagian di komentar di atas konstantanya)
 *   isUploadRestrictionText()    : fungsi yang dipanggil agentEvidence.ts
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa kode regex disalin dari backend, tidak diimpor?"
 *    Jawab: frontend dan backend adalah paket terpisah. Menurut catatan lama, sebuah tes penjaga memeriksa bahwa teks
 *    kedua regex sama persis. File ini juga sengaja tanpa import agar agentEvidence.ts tetap murni (bisa dites).
 * 2. "Bagaimana pertanyaan asli tidak ikut terbuang?"
 *    Jawab: pola hanya cocok bila SELURUH teks berbentuk batas unggahan (diawali angka+satuan atau kata
 *    Accepted/Supported/Allowed). Pertanyaan seperti "How many MB of RAM do you need" tidak cocok.
 * 3. "Kenapa log lama masih perlu disaring padahal perencana backend sudah diperbaiki?"
 *    Jawab: layar membaca baris `application_logs` lama langsung dari database, dan baris lama itu masih memuat teks tersebut.
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

// STATUS UAT-027: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat027UploadHelperQuestion.test.ts) | E2E BELUM
/**
 * Petunjuk batas unggahan ("10MB size limit", "Max 5MB", "Accepted file types: pdf") yang bocor ke daftar pertanyaan kartu Persetujuan.
 *
 * Dropzone SmartRecruiters menaruh teks itu di `aria-describedby` kontrol berkas, dan ekstensi lama membacanya sebagai label kolom wajib.
 * Perencana backend sudah berhenti menanyakannya (`isUploadRestrictionText`, services/extension-file-targets.ts, UAT-034), tetapi log
 * percobaan LAMA di `application_logs.details.questions` dan `details.remaining_required` masih memuatnya, dan layar membaca log itu
 * langsung. Akibatnya kartu lama menanyakan "10MB size limit" sebagai pertanyaan wajib, dan "Simpan jawaban dan jalankan ekstensi lagi"
 * menolak jalan sampai pengguna mengarang jawaban (UAT-027, persetujuan Grab, 3 Des 2026). Fungsi ini membuang teks seperti itu saat
 * log dibaca (agentEvidence.ts), dengan aturan yang sama dengan backend.
 *
 * Aturannya disalin dari backend: ekspresi reguler dan fungsinya identik dengan `UPLOAD_RESTRICTION_RE` dan `isUploadRestrictionText`
 * di backend/services/extension-file-targets.ts (tes penjaga memeriksa kesamaan teksnya). Berkas ini murni dan tanpa impor, karena
 * dibaca agentEvidence.ts yang dijaga tetap murni.
 */
// BEDAH REGEX UPLOAD_RESTRICTION_RE. Ada dua pola alternatif yang dipisah tanda `|` (atau); cocok bila SALAH SATU cocok.
// Flag `i` di akhir = tidak peka huruf besar/kecil. Tanda `^` dan `$` mewajibkan SELURUH teks cocok, bukan sepotong.
//
// Pola A (batas ukuran, mis. "10MB size limit", "Max 5MB", "(Maks. 2 MB)"):
//   ^                                   awal teks
//   \(?                                 kurung buka opsional (tanda `?` = nol atau satu kali)
//   \s*                                 spasi opsional
//   (?:(?:max(?:imum)?|maks(?:imal)?)\.?\s*)?   awalan opsional: max, maximum, maks, atau maksimal,
//                                       boleh diikuti titik dan spasi. `(?:...)` = grup tanpa penangkapan
//   (?:file\s+)?                        kata "file" + spasi, opsional
//   (?:size\s+)?                        kata "size" + spasi, opsional
//   (?:limit\s*:?\s*)?                  kata "limit", titik dua opsional, spasi opsional
//   \d+(?:[.,]\d+)?                     angka, dengan desimal opsional (titik atau koma), mis. 2,5
//   \s*(?:kb|mb|gb)\b                   satuan KB/MB/GB; `\b` = batas kata, supaya "mbps" atau "mbit" tidak lolos
//   (?:\s+(?:size\s+)?(?:limit|max(?:imum)?))?   akhiran opsional: " size limit", " limit", " max", " maximum"
//   \s*\)?\.?                           spasi opsional, kurung tutup opsional, titik opsional
//   $                                   akhir teks
// Pola B (daftar jenis berkas, mis. "Accepted file types: pdf"):
//   ^(?:accepted|supported|allowed)\s+(?:file\s+)?(?:types?|formats?)\b
//   artinya: diawali accepted/supported/allowed, spasi, "file" opsional, lalu type(s) atau format(s). Sisa teks bebas.
// Kalau diubah: pola terlalu longgar (mis. membuang `^` atau `$`) membuang pertanyaan asli yang kebetulan memuat
// angka dan "MB"; pola terlalu ketat membuat petunjuk unggahan kembali bocor ke kartu persetujuan.
const UPLOAD_RESTRICTION_RE =
  /^\(?\s*(?:(?:max(?:imum)?|maks(?:imal)?)\.?\s*)?(?:file\s+)?(?:size\s+)?(?:limit\s*:?\s*)?\d+(?:[.,]\d+)?\s*(?:kb|mb|gb)\b(?:\s+(?:size\s+)?(?:limit|max(?:imum)?))?\s*\)?\.?$|^(?:accepted|supported|allowed)\s+(?:file\s+)?(?:types?|formats?)\b/i; // dua pola: batas ukuran berkas, atau daftar jenis berkas yang diterima

/**
 * Menentukan apakah sebuah label hanyalah petunjuk batas unggahan (bukan pertanyaan).
 *
 * Parameter: raw, teks label atau pertanyaan dari log agen.
 * Nilai kembali: true bila seluruh teks berbentuk batas unggahan; false bila tidak.
 * Langkah: (1) `String(raw ?? "")` memaksa menjadi teks (null atau undefined menjadi ""); (2) regex `/\s+/g`
 * mengganti spasi/tab/baris-baru berurutan menjadi satu spasi; (3) `.trim()`; (4) `.test()` pada UPLOAD_RESTRICTION_RE.
 * Efek samping: tidak ada.
 * Kalau diubah: bila normalisasi spasi dibuang, teks "10MB   size limit" (spasi ganda) tidak lagi terdeteksi.
 */
/** Teks yang hanya petunjuk batas unggahan: bukan pertanyaan dan bukan kolom wajib. Pertanyaan asli ("How many MB of RAM do you need") tidak cocok. */
export function isUploadRestrictionText(raw: string): boolean {
  return UPLOAD_RESTRICTION_RE.test(String(raw ?? "").replace(/\s+/g, " ").trim()); // rapikan spasi lalu cocokkan pola batas ukuran
}

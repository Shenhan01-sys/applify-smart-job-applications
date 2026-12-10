/**
 * ============================================================================
 * emailTestMode.ts : mengenali email lamaran yang "selesai" tetapi sebenarnya TIDAK dikirim
 * ============================================================================
 *
 * PERAN FILE
 * Worker (server pengirim email) punya saklar `ALLOW_REAL_SUBMIT`. Kalau saklar itu mati, worker tetap
 * menyelesaikan tugas email di antrean, tetapi email tidak benar-benar keluar. Dari sisi antrean tugasnya
 * berstatus `completed`, jadi layar bisa salah menulis "Selesai". File ini berisi tiga konstanta teks
 * (label, penjelasan, kode alasan) dan satu fungsi pengecek yang membaca satu baris log dan menjawab
 * "apakah log ini berarti email tidak dikirim karena mode uji?". Tidak ada impor, tidak ada akses
 * database; fungsinya murni (input sama, hasil sama), jadi mudah dites.
 *
 * POSISI DI ALUR APPLIFY
 * - Penulis log: worker/src/handlers/emailApply.ts menulis baris `application_logs` dengan action
 *   `email_apply`, status `skipped`, dan `details.reason = "real_submit_off"`.
 * - Pembaca log yang memanggil `isRealSubmitOffLog`: src/services/emailApplyService.ts (halaman
 *   Persetujuan, mengisi himpunan `testMode`) dan src/services/automationQueue.ts (daftar antrean,
 *   menambahkan penanda `email_test_mode`).
 * - Pemakai teks: src/lib/statusLabels.ts (label dan hint antrean), src/lib/approvalTabs.ts (label tahap
 *   kartu), dan src/components/EmailApplyPanel.tsx (panel email).
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip kita punya flag `MAIL_MAILER=log` di `.env` Laravel: job pengirim email "berhasil" dijalankan,
 * tetapi surat hanya ditulis ke file log dan tidak sampai ke penerima. Di sini, fungsi
 * `isRealSubmitOffLog` ibarat accessor kecil di model yang menjawab "baris log ini termasuk kasus
 * mailer=log atau bukan". Tabel `application_logs` mirip tabel log aktivitas; kolom `details` bertipe
 * JSON (jsonb di Postgres, setara kolom JSON di MySQL).
 *
 * DAFTAR ISI
 * - EMAIL_TEST_MODE_LABEL   : judul singkat di kartu ("Belum dikirim (mode uji)").
 * - EMAIL_TEST_MODE_HINT    : penjelasan satu kalimat untuk pengguna awam.
 * - EMAIL_TEST_MODE_REASON  : nilai `details.reason` yang ditulis worker ("real_submit_off").
 * - isRecord                : type guard kecil (pembantu internal, tidak diekspor).
 * - isRealSubmitOffLog      : fungsi utama, true bila log berarti "tidak dikirim karena mode uji".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak cukup membaca status antrean `completed`?"
 *    Jawab: status antrean hanya menyatakan tugas worker selesai dijalankan. Pada mode uji worker
 *    sengaja melewati pengiriman, jadi `completed` menyesatkan. Penentunya log `skipped` dengan alasan
 *    yang terstruktur.
 * 2. "Kenapa ada dua cara mengenali (reason dan teks catatan)?"
 *    Jawab: worker versi lama belum menulis `details.reason`, hanya catatan teks yang menyebut
 *    ALLOW_REAL_SUBMIT=false. Log lama di database tetap ada, jadi dua-duanya dikenali.
 * 3. "Apa yang terjadi kalau log berstatus skipped karena kuota harian habis?"
 *    Jawab: bukan mode uji. Fungsi mengembalikan false karena `reason` bukan `real_submit_off` dan
 *    catatannya tidak memuat teks ALLOW_REAL_SUBMIT=false (diuji di tests/emailTestMode.test.ts).
 * 4. "Kenapa file ini tidak mengimpor apa pun?"
 *    Jawab: supaya bisa dijalankan langsung oleh `node --test` tanpa bundler dan tanpa alias path.
 */

/**
 * Email yang tidak dikirim karena pengiriman nyata sedang dimatikan (mode uji).
 *
 * Worker email (worker/src/handlers/emailApply.ts) menulis log `email_apply` berstatus `skipped` lalu menyelesaikan
 * tugasnya, jadi antrean menampilkan "Selesai" padahal tidak ada email yang keluar. Log itu memuat
 * `details.reason = "real_submit_off"`; worker lama hanya menulis catatan teks yang menyebut ALLOW_REAL_SUBMIT=false,
 * dan keduanya dikenali. Murni dan tanpa impor, supaya bisa dites dengan `node --test`.
 */

/**
 * Judul singkat yang tampil di kartu persetujuan dan di daftar antrean menggantikan kata "Selesai".
 * Kalau diubah: hanya teks tampilan yang berubah. Ada tes (tests/emailTestMode.test.ts) yang mengunci
 * nilai persisnya dan memastikan teks ini tidak memuat istilah teknis seperti ALLOW_REAL_SUBMIT.
 */
export const EMAIL_TEST_MODE_LABEL = "Belum dikirim (mode uji)";
/**
 * Penjelasan satu kalimat untuk pengguna awam: email tidak dikirim ke rekruter, lamaran belum terkirim.
 * Sengaja tanpa jargon (tidak menyebut worker atau env) karena dibaca pengguna akhir.
 */
export const EMAIL_TEST_MODE_HINT =
  "Pengiriman email sedang dalam mode uji, jadi email ini tidak dikirim ke rekruter. Lamaranmu belum terkirim."; // isi petunjuk: email tidak dikirim ke rekruter, lamaran belum terkirim
/**
 * Kode alasan terstruktur yang ditulis worker ke `application_logs.details.reason`. Nilainya harus sama
 * persis dengan yang dipakai worker/src/handlers/emailApply.ts.
 * Kalau diubah (hanya di sisi frontend): log baru dari worker tidak lagi dikenali sebagai mode uji lewat
 * jalur reason, dan email yang tidak terkirim akan kembali tampil "Selesai" (kecuali lewat jalur catatan lama).
 */
export const EMAIL_TEST_MODE_REASON = "real_submit_off";

/**
 * Type guard: memastikan `v` adalah objek biasa (bukan null, bukan array).
 * Sintaks `v is Record<string, unknown>` adalah "type predicate" TypeScript: bila fungsi mengembalikan
 * true, kompiler menganggap `v` bertipe objek berkunci string sesudah pemeriksaan itu, jadi kita boleh
 * membaca `v.reason` tanpa error tipe. Perlu karena kolom `details` dari database bertipe `unknown`.
 */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Menentukan apakah satu baris log `email_apply` berarti "email tidak dikirim karena mode uji".
 *
 * Parameter:
 * - `log`: objek dengan `status` dan `details` (bentuk baris `application_logs` yang diminta lewat
 *   `select("status, details")`), atau null/undefined bila baris tidak ada. Tipe field-nya `unknown`
 *   karena data dari database tidak dipercaya.
 *
 * Nilai kembali: true hanya untuk kasus mode uji; false untuk semua yang lain.
 *
 * Langkah kerja:
 * 1. Log kosong atau statusnya bukan `skipped` -> false (gagal, sukses, diblokir bukan mode uji).
 * 2. Ambil `details` bila berupa objek; kalau bukan (null, string, array), pakai objek kosong supaya
 *    pembacaan berikutnya tidak melempar error.
 * 3. `details.reason` sama dengan "real_submit_off" -> true (log dari worker versi baru).
 * 4. Cadangan untuk log lama: `details.note` berupa teks yang memuat "ALLOW_REAL_SUBMIT=false" -> true.
 * 5. Selain itu false (misalnya skipped karena kuota harian habis).
 *
 * Efek samping: tidak ada (fungsi murni). Tidak melempar error untuk masukan rusak.
 *
 * Kalau diubah: bila syarat `status !== "skipped"` dihapus, log `success` yang kebetulan memuat reason itu
 * ikut dianggap mode uji (salah). Bila cabang catatan lama dihapus, email yang tidak terkirim dari worker
 * lama akan tampil "Selesai".
 */
/** Log email_apply yang berarti "tidak dikirim karena mode uji". Status lain (gagal, diblokir, kuota habis) bukan mode uji. */
export function isRealSubmitOffLog(log: { status?: unknown; details?: unknown } | null | undefined): boolean {
  // `!log` menangkap null dan undefined sekaligus.
  if (!log || log.status !== "skipped") return false;
  // Operator ternary: pakai details bila objek, kalau tidak pakai {} agar akses properti di bawah aman.
  const details = isRecord(log.details) ? log.details : {};
  // Alasan log sama dengan penanda mode uji: true.
  if (details.reason === EMAIL_TEST_MODE_REASON) return true;
  // Log lama: alasan hanya ada di catatan teks.
  // `typeof ... === "string"` dulu karena `note` bertipe unknown; `includes` baru boleh dipanggil pada string.
  return typeof details.note === "string" && details.note.includes("ALLOW_REAL_SUBMIT=false");
}

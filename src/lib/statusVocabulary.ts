/**
 * statusVocabulary.ts : kamus tunggal kata yang dipakai untuk menyebut keadaan sebuah lamaran di layar.
 *
 * PERAN
 * Satu lamaran bisa terlihat di banyak halaman (Persetujuan, Antrean Agen, Lamaran Saya, Beranda). Dulu tiap halaman menulis katanya
 * sendiri sehingga keadaan yang sama muncul dengan tiga kata berbeda. File ini menyimpan kata-kata resminya dalam satu objek, dan
 * daftar label lama yang dilarang tampil lagi. Kode status di database tidak berubah; hanya teks tampilannya.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/lib/statusLabels.ts`, `src/lib/agentApplyStatus.ts`, `src/lib/approvalTabs.ts`, `src/lib/dashboardStats.ts`,
 *   `src/lib/dashboardUrgent.ts`, dan komponen `src/components/HitlTrack.tsx`.
 * - Tes penjaga: `tests/statusVocabulary.test.ts` (memastikan semua halaman memakai kata yang sama, dan label lama tidak muncul lagi di
 *   kode layar).
 * - Tidak mengimpor apa pun.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti file bahasa `resources/lang/id/status.php` yang berisi pasangan kunci dan teks, dipanggil dengan `__('status.waitingTurn')`.
 * Kolom `status` di MySQL tetap berisi kode Inggris; terjemahan tampilannya dipisah.
 *
 * DAFTAR ISI
 * - `STATUS_TERM`           : objek kata resmi per keadaan.
 * - `RETIRED_STATUS_LABELS` : daftar label lama yang tidak boleh tampil lagi.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa kamus dipisah dari tempat label dipakai?"
 *    Jawab: supaya satu keadaan hanya punya satu kata. Mengubah teks di satu tempat langsung berlaku di semua halaman, dan tes
 *    memastikan halaman-halaman itu mengambil teks dari kamus ini.
 * 2. "Apa guna `RETIRED_STATUS_LABELS`?"
 *    Jawab: tes memindai kode di `src` (komentar dibuang) dan gagal bila ada label lama yang masih diketik langsung. Daftar ini
 *    menjaga agar label lama tidak kembali lewat salin-tempel.
 * 3. "Apa arti `as const`?"
 *    Jawab: TypeScript memperlakukan objek sebagai hanya-baca dan tiap nilai bertipe teks persis (literal), bukan sekadar `string`.
 */
/**
 * Objek kata resmi tiap keadaan lamaran. Dipakai dengan `STATUS_TERM.waitingTurn` dan sebagainya.
 *
 * `as const` (const assertion) membuat objek hanya-baca dan tipe tiap nilai menjadi teks literalnya (mis. "Menunggu giliran"),
 * sehingga TypeScript bisa menangkap salah ketik nama kunci dan teks yang dibandingkan.
 * Kalau diubah: mengganti teks di sini mengubah label di semua halaman sekaligus; tes `tests/statusVocabulary.test.ts` akan
 * gagal bila ada halaman yang masih memakai teks lain. Teks juga tidak boleh memuat tanda pisah panjang atau tanda seru (tes)
 */
/**
 * Kamus status tunggal (ON-10, catatan 41 dan usulan Gemini di NextRoadMap 42, 25 November 2026).
 *
 * Audit onboarding menemukan satu lamaran bisa tampil dengan tiga kata berbeda di tiga halaman: Persetujuan
 * ("Disetujui, belum terkirim"), Antrean Agen ("Sedang dikerjakan agen"), dan kartu lamaran ("Isi sendiri di situs").
 * Semua label keadaan yang sama sekarang diambil dari sini, supaya Persetujuan, Antrean Agen, Lamaran Saya, dan
 * Beranda memakai kata yang sama. Arti status dan kolom Kanban tidak berubah.
 */
export const STATUS_TERM = {
  /** Sudah disetujui, tugas agen atau email belum mulai (antre). */
  waitingTurn: "Menunggu giliran",
  /** Tugas agen atau email sedang berjalan. */
  processing: "Sedang diproses",
  /** Agen tidak bisa mengisi formulir situs ini; pengguna membuka tautan dan mengirim sendiri. */
  fillYourself: "Perlu diisi sendiri",
  /** Disetujui, tetapi tidak diantre ke agen atau ekstensi: lowongan email langsung, pengguna mengirim lewat panel Email. */
  sendByEmail: "Kirim lewat panel Email",
  /** Formulir terisi sebagian, tombol kirim tidak ditekan. */
  partlyFilled: "Terisi sebagian, belum terkirim",
  /** Situs menolak isian (validasi); tidak ada yang terkirim. */
  rejectedByForm: "Belum terkirim, isian ditolak situs",
  /** Percobaan gagal, masa berlaku persetujuan masih ada. */
  retryable: "Belum terkirim, bisa dicoba lagi",
  /** Masa berlaku persetujuan habis sebelum terkirim. */
  expiredNotSent: "Kedaluwarsa, belum terkirim",
  /** ai_applications follow_up dan responded: sama di Kanban dan Beranda. */
  followUp: "Perlu tindak lanjut",
  responded: "Sudah dibalas", // istilah baku: sudah dibalas
} as const; // as const: nilai dibaca sebagai konstanta

/** Label lama yang tidak boleh tampil lagi di layar (dijaga tes). */
/**
 * Daftar label lama yang sudah diganti dan tidak boleh muncul lagi di kode layar.
 *
 * Tes memindai file di `src` (setelah komentar dibuang, dan file kamus ini dikecualikan) dan gagal bila menemukan salah satunya.
 * Kalau diubah: menambah teks ke daftar ini berarti melarang teks itu muncul di kode layar; menghapusnya membuka kembali peluang
 * label lama kembali tanpa terdeteksi.
 */
export const RETIRED_STATUS_LABELS = [
  "Disetujui, belum terkirim", // status: disetujui, belum terkirim
  "Sedang dikerjakan agen", // status: sedang dikerjakan agen
  "Isi sendiri di situs", // status: isi sendiri di situs
  "Terisi sebagian, belum dikirim", // status: terisi sebagian
  "Ditolak formulir (tidak terkirim)", // status: ditolak formulir
  "Gagal, bisa dicoba lagi", // status: gagal, bisa dicoba lagi
  "Gagal, masa berlaku habis", // status: gagal karena masa berlaku habis
  "Perlu follow-up", // status: perlu tindak lanjut
] as const; // as const: nilai dibaca sebagai konstanta

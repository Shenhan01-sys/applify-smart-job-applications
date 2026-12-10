/**
 * statusLabels.ts : kamus label Indonesia untuk kode status di database, plus aturan menampilkan status antrean agen.
 *
 * PERAN
 * Database menyimpan status sebagai kode Inggris (`pending`, `approved`, `follow_up`, ...). File ini mengubah kode itu menjadi kata yang dibaca pengguna,
 * untuk tiga tabel: `approval_requests` (persetujuan), `ai_applications` (lamaran di papan Kanban), dan `automation_queue` (antrean tugas agen). Ada juga fungsi
 * yang mengubah keadaan campuran (status + jenis tugas + isi log) menjadi label dan petunjuk satu kalimat yang jujur, mis. tugas "completed" yang tidak mengisi
 * satu pun isian tidak boleh dilabeli "Selesai".
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/components/QueuePanel.tsx` (Antrean Agen), `src/lib/approvalTabs.ts` (tab halaman Persetujuan), `src/lib/agentApplyStatus.ts` (status agen
 *   di kartu), `src/lib/boardDnd.ts` (nama kolom Kanban), `src/routes/applications.tsx`, dan `src/components/AIApplyModal.tsx`.
 * - Kata resmi yang dipakai berasal dari `src/lib/statusVocabulary.ts` (`STATUS_TERM`), sehingga satu keadaan punya satu kata di semua halaman.
 * - Memanggil `src/lib/emailTestMode.ts` (label mode uji email) dan `src/lib/extensionWaitReason.ts` (alasan tugas ekstensi menunggu).
 * - Tes penjaga: `tests/statusLabels.test.ts`, `tests/statusVocabulary.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti trait atau helper `statusLabel($status)` untuk model Eloquent, atau `resources/lang/id/status.php`. Tabel yang dimaksud (`approval_requests`,
 * `ai_applications`, `automation_queue`) adalah tabel Postgres; kolom `status`-nya sepadan dengan kolom enum di MySQL.
 *
 * DAFTAR ISI
 * - `APPROVAL_STATUS_LABEL`, `effectiveApprovalStatus`, `approvalStatusLabel` : label dan status efektif persetujuan.
 * - `APPLICATION_STATUS_LABEL`, `applicationStatusLabel`                      : label status lamaran.
 * - `QUEUE_STATUS_LABEL`, `QUEUE_TYPE_LABEL`, `queueStatusLabel`, `queueTypeLabel` : label antrean agen.
 * - `pick`                                                                    : pencari label dengan cadangan.
 * - `isQueueSkipped`, `isQueueNeedsManual`, `isEmailTestMode`                 : tiga keadaan khusus antrean.
 * - `queueDisplayLabel`, `queueStatusHint`                                    : label dan petunjuk akhir yang ditampilkan.
 * - teks tetap `QUEUE_NEEDS_MANUAL_LABEL`, `FILL_YOURSELF_LABEL`, `AGENT_STOPPED_BEFORE_SUBMIT_TEXT`, `NO_FIELDS_FILLED_TEXT`, `EXTENSION_STOPPED_BEFORE_SUBMIT_TEXT`.
 * - `isQueueActive`, `applyJobFinished`                                       : antrean yang masih berjalan dan deteksi tugas baru selesai.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa label disimpan di frontend, bukan di database?"
 *    Jawab: kode di database tetap stabil (dipakai backend, worker, dan kebijakan keamanan); kata untuk pengguna bisa diubah tanpa migrasi database.
 * 2. "Kenapa status `completed` bisa tampil sebagai 'Perlu diisi sendiri'?"
 *    Jawab: bagi worker tugasnya selesai, tetapi bila log mencatat `fields_filled = 0` tidak ada isian yang terisi dan lamaran belum terkirim. Label hijau "Selesai"
 *    akan menyesatkan (`isQueueNeedsManual`).
 * 3. "Kenapa persetujuan `pending` yang lewat `expires_at` tampil 'Kedaluwarsa', tetapi yang `approved` tidak?"
 *    Jawab: database tidak mengubah status sendiri saat waktu habis. Hanya yang belum diputuskan yang dianggap kedaluwarsa; keputusan pengguna (disetujui atau ditolak) tidak boleh
 *    hilang karena waktu (`effectiveApprovalStatus`).
 */
/**
 * Label berbahasa Indonesia untuk status yang tersimpan sebagai kode bahasa Inggris di database.
 * Kode di database tidak diubah; hanya tampilannya. Hanya mengimpor berkas murni lain (dengan ekstensi .ts),
 * supaya bisa dites dengan `node --test`.
 */

// Tiga impor dari berkas murni lain di folder ini (ekstensi `.ts` eksplisit supaya bisa dites dengan `node --test`):
// - `EMAIL_TEST_MODE_LABEL` dan `EMAIL_TEST_MODE_HINT`: label dan petunjuk bila email tidak benar-benar dikirim (mode uji).
// - `describeExtensionWait` dan `extensionWaitHint`: menjelaskan mengapa tugas ekstensi masih menunggu (ekstensi tidak aktif, izin situs, dll.).
// - `STATUS_TERM`: kamus kata resmi, supaya kata untuk keadaan yang sama sama di semua halaman.
import { EMAIL_TEST_MODE_HINT, EMAIL_TEST_MODE_LABEL } from "./emailTestMode.ts";
import { describeExtensionWait, extensionWaitHint } from "./extensionWaitReason.ts"; // dua fungsi penjelas alasan tugas Ekstensi belum jalan
import { STATUS_TERM } from "./statusVocabulary.ts"; // istilah status baku agar teks tombol dan kartu seragam

/**
 * Label kolom `approval_requests.status`. `Record<string, string>` = objek dengan kunci teks dan nilai teks. Kalau diubah: mengganti teks mengubah tampilan di
 * tab halaman Persetujuan.
 */
/** approval_requests.status */
export const APPROVAL_STATUS_LABEL: Record<string, string> = {
  pending: "Menunggu persetujuan", // status approval pending
  approved: "Disetujui", // status approval approved
  rejected: "Ditolak", // status approval rejected
  expired: "Kedaluwarsa", // status approval expired (status turunan, tidak disimpan di database)
};

/**
 * Status yang DITAMPILKAN untuk satu persetujuan (bukan yang tersimpan).
 *
 * Parameter: `status` (nilai kolom), `expiresAt` (kolom `expires_at`, boleh null), `now` (milidetik; bawaan `Date.now()`).
 * Nilai kembali: `"expired"` bila status `pending` dan `expiresAt` sudah lewat; selain itu `status` apa adanya.
 * Langkah: hanya untuk `pending`, ubah `expiresAt` menjadi milidetik dengan `new Date(...).getTime()`; bila angka sah (`Number.isFinite`) dan `<= now` kembalikan "expired".
 * Efek samping: tidak ada (database tidak diubah).
 * Kalau diubah: bila syarat `status === "pending"` dihapus, persetujuan yang sudah disetujui ikut tertulis "Kedaluwarsa" (temuan 22 uji klik 21 November 2026).
 */
/**
 * Status yang ditampilkan untuk satu permintaan persetujuan. Kolom status di database tidak berubah sendiri
 * saat masa berlaku habis. Hanya permintaan yang belum diputuskan (`pending`) dan sudah lewat `expires_at`
 * yang ditampilkan `expired`. Baris yang sudah diputuskan tetap "Disetujui" atau "Ditolak": keputusan pengguna
 * tidak hilang karena waktu (uji klik produksi 21 November 2026, temuan 22: lima dari tujuh baris riwayat,
 * termasuk yang sudah disetujui, tertulis "Kedaluwarsa"). Bahwa masa berlaku 24 jam untuk pengiriman email sudah
 * lewat dijelaskan terpisah oleh panel email (lib/emailApply.ts).
 */
export function effectiveApprovalStatus(status: string, expiresAt: string | null | undefined, now: number = Date.now()): string {
  if (status === "pending" && expiresAt) { // hanya approval pending yang punya batas waktu
    const t = new Date(expiresAt).getTime(); // batas waktu dalam milidetik
    if (Number.isFinite(t) && t <= now) return "expired"; // batas sudah lewat: tampil sebagai expired
  }
  return status; // selain itu: status apa adanya
}

/**
 * Label kolom `ai_applications.status` (juga nama kolom papan Kanban). `follow_up` dan `responded` memakai kata dari `STATUS_TERM` supaya sama di
 * Kanban dan Beranda.
 */
/** ai_applications.status */
export const APPLICATION_STATUS_LABEL: Record<string, string> = {
  draft: "Draf", // aplikasi masih draf
  ready: "Siap dikirim", // aplikasi siap dikirim
  submitted: "Terkirim", // aplikasi sudah terkirim
  follow_up: STATUS_TERM.followUp, // istilah baku tindak lanjut
  responded: STATUS_TERM.responded, // istilah baku sudah dibalas
  closed: "Ditutup", // aplikasi ditutup
};

/**
 * Label kolom `automation_queue.status`. `pending` dan `processing` memakai kata dari `STATUS_TERM` (sama dengan Persetujuan dan Lamaran Saya).
 */
/** automation_queue.status */
export const QUEUE_STATUS_LABEL: Record<string, string> = {
  pending: STATUS_TERM.waitingTurn, // antrean menunggu giliran
  processing: STATUS_TERM.processing, // antrean sedang diproses
  completed: "Selesai", // antrean selesai
  failed: "Gagal", // antrean gagal
};

/**
 * Label kolom `automation_queue.job_type` (jenis tugas agen): `apply` (agen server mengisi formulir), `extension_apply` (lewat Ekstensi Browser), `email_apply`
 * (kirim email), `search`, `company_insight`.
 */
/** automation_queue.job_type */
export const QUEUE_TYPE_LABEL: Record<string, string> = {
  apply: "Isi formulir lowongan", // tugas isi formulir oleh agen server
  extension_apply: "Isi formulir via Ekstensi Browser", // tugas isi formulir oleh Ekstensi Browser
  email_apply: "Kirim lamaran lewat email", // tugas kirim lewat email
  search: "Cari lowongan", // tugas cari lowongan
  company_insight: "Analisis perusahaan", // tugas analisis perusahaan
};

/**
 * Mencari label di sebuah kamus dengan cadangan.
 *
 * Parameter: `map` (kamus), `key` (kode status, boleh kosong), `unknown` (teks bila tidak ada).
 * Nilai kembali: label; bila `key` kosong -> `unknown`; bila kode tidak dikenal -> `unknown (kode)` lewat template literal, jadi kode asing tetap terlihat saat debugging.
 * `map[key] ?? ...` : `??` memakai kanan hanya bila kiri `null`/`undefined`.
 * Kalau diubah: menghapus `(${key})` menyembunyikan kode status baru yang belum didaftarkan.
 */
function pick(map: Record<string, string>, key: string | null | undefined, unknown: string): string {
  if (!key) return unknown; // kunci kosong: pakai teks bawaan
  return map[key] ?? `${unknown} (${key})`; // kunci tidak dikenal: tampilkan teks bawaan beserta kuncinya
}

// Empat pembungkus `pick` untuk tiap kamus. Fungsi panah satu baris: `(s?: string | null) => ...` menerima nilai yang boleh kosong. Teks cadangan "Status tidak diketahui" untuk
// status, dan "Tugas agen" untuk jenis tugas.
export const approvalStatusLabel = (s?: string | null) => pick(APPROVAL_STATUS_LABEL, s, "Status tidak diketahui");
export const applicationStatusLabel = (s?: string | null) => pick(APPLICATION_STATUS_LABEL, s, "Status tidak diketahui"); // label status approval
export const queueStatusLabel = (s?: string | null) => pick(QUEUE_STATUS_LABEL, s, "Status tidak diketahui"); // label status aplikasi
export const queueTypeLabel = (s?: string | null) => pick(QUEUE_TYPE_LABEL, s, "Tugas agen"); // label status antrean

/**
 * True bila tugas gagal karena lowongan tidak punya tautan (pesan dari worker `NonRetryableError`). Bagi pengguna itu bukan kegagalan agen, jadi dilabeli "Dilewati".
 *
 * Parameter: `status`, `errorMessage`. Nilai kembali: boolean. Regex `/tidak punya tautan/i` mencari frasa itu tanpa membedakan huruf besar kecil; `errorMessage ?? ""` mencegah galat bila pesan null.
 * Kalau diubah: bila pesan di worker diubah tanpa mengubah regex ini, tugas tampil "Gagal" lagi.
 */
/**
 * Worker menandai job apply tanpa tautan lowongan sebagai failed dengan pesan ini (NonRetryableError).
 * Bagi pengguna itu bukan kegagalan agen, jadi tampil sebagai Dilewati.
 */
export function isQueueSkipped(status?: string | null, errorMessage?: string | null): boolean {
  return status === "failed" && /tidak punya tautan/i.test(errorMessage ?? ""); // gagal dan pesan galat menyebut tidak punya tautan
}

/**
 * True bila tugas apply `completed` tetapi agen tidak mengisi satu isian pun (`details.fields_filled === 0` pada log percobaan).
 *
 * Parameter: `status`, `jobType`, `fieldsFilled` (null/undefined = belum diketahui). Nilai kembali: boolean.
 * Dasarnya kolom terstruktur `fields_filled`, bukan pencocokan teks pesan (temuan 25 uji klik 21 November 2026). `fieldsFilled === 0` memakai tiga sama dengan, sehingga null
 * dan undefined TIDAK dihitung nol.
 * Kalau diubah: mengganti `=== 0` menjadi `!fieldsFilled` membuat data yang belum diketahui ikut dianggap gagal.
 */
/**
 * True bila tugas apply berstatus completed tetapi agen tidak mengisi satu isian pun (log percobaan untuk tugas
 * itu mencatat details.fields_filled = 0). Bagi worker tugasnya memang selesai, tetapi bagi pengguna hasilnya
 * belum berhasil: lamaran belum terkirim dan formulirnya harus diisi sendiri. Label hijau "Selesai" untuk kasus
 * ini menyesatkan (uji klik 21 November 2026, temuan 25). Dasarnya kolom terstruktur fields_filled, bukan
 * pencocokan teks pesan. null atau undefined berarti belum diketahui, jadi label tetap "Selesai".
 */
export function isQueueNeedsManual(status?: string | null, jobType?: string | null, fieldsFilled?: number | null): boolean {
  return status === "completed" && (jobType === "apply" || jobType === "extension_apply") && fieldsFilled === 0; // selesai, jenis isi formulir, dan tidak ada kolom terisi
}

// Label bila tugas apply selesai tanpa mengisi apa pun. Kata resmi "Perlu diisi sendiri" dari `STATUS_TERM`; sengaja bukan "Selesai".
/** Label untuk tugas apply yang selesai tanpa mengisi apa pun; bukan keadaan sukses, jadi tidak memakai "Selesai". */
export const QUEUE_NEEDS_MANUAL_LABEL = STATUS_TERM.fillYourself;

/**
 * True bila tugas `email_apply` selesai tetapi tidak ada email yang keluar karena pengiriman nyata dimatikan (mode uji). `emailTestMode` berasal dari log
 * (`src/lib/emailTestMode.ts`), bukan dari status antrean. Nilai kembali boolean; `emailTestMode === true` ketat sehingga null tidak dihitung.
 */
/**
 * Tugas email_apply yang selesai tetapi log-nya `skipped` karena pengiriman nyata dimatikan (mode uji): tidak ada
 * email yang keluar, jadi bukan "Selesai". `emailTestMode` datang dari log (lib/emailTestMode.ts), bukan dari status antrean.
 */
export function isEmailTestMode(status?: string | null, jobType?: string | null, emailTestMode?: boolean | null): boolean {
  return status === "completed" && jobType === "email_apply" && emailTestMode === true; // selesai, jenis email, dan mode uji email aktif
}

/**
 * Label akhir yang ditampilkan di kartu antrean.
 *
 * Parameter: `status`, `errorMessage`, `jobType`, `fieldsFilled`, `emailTestMode` (semua boleh kosong). Nilai kembali: string label.
 * Urutan keputusan: mode uji email -> label mode uji; selesai tanpa isian -> "Perlu diisi sendiri"; dilewati -> "Dilewati"; selain itu label status biasa.
 * Efek samping: tidak ada.
 * Kalau diubah: urutan penting; bila pengecekan "mode uji" dipindah ke bawah, tugas email yang tidak mengirim apa pun bisa tampil "Selesai".
 */
export function queueDisplayLabel(
  status?: string | null, // status antrean
  errorMessage?: string | null, // pesan galat dari worker
  jobType?: string | null, // jenis tugas
  fieldsFilled?: number | null, // jumlah kolom yang terisi
  emailTestMode?: boolean | null, // penanda mode uji email
): string { // hasil: label teks
  if (isEmailTestMode(status, jobType, emailTestMode)) return EMAIL_TEST_MODE_LABEL; // mode uji email: label khusus
  if (isQueueNeedsManual(status, jobType, fieldsFilled)) return QUEUE_NEEDS_MANUAL_LABEL; // tidak ada kolom terisi: label isi sendiri
  return isQueueSkipped(status, errorMessage) ? "Dilewati" : queueStatusLabel(status); // tugas dilewati atau label status biasa
}

// Label yang sama (kata resmi `STATUS_TERM.fillYourself`) dipakai dalam konteks log: agen tidak berhasil mengisi satu isian pun (`application_logs.details.reason` "no_fields_filled").
// Catatan: komentar lama di atasnya (dan di atas `EXTENSION_STOPPED_BEFORE_SUBMIT_TEXT`) tampaknya bergeser tempat dari penjelasan `NO_FIELDS_FILLED_TEXT` dan `queueStatusHint`;
// isi komentar lama itu dibiarkan tidak diubah.
/**
 * Label dan penjelasan bila agen tidak berhasil mengisi satu isian pun (application_logs.details.reason
 * "no_fields_filled"): lamaran tidak berubah status dan belum terkirim, pengguna perlu mengisi sendiri.
 */
export const FILL_YOURSELF_LABEL = STATUS_TERM.fillYourself;
/**
 * Teks bila tugas apply selesai dan formulir terisi tetapi agen server tidak menekan kirim (formulir ada di peramban server yang tidak bisa dibuka pengguna). Penyebab ditulis "paling umum",
 * bukan satu-satunya.
 */
/**
 * Tugas apply yang selesai dan mengisi formulir, tetapi tidak menekan kirim. Formulir itu ada di peramban server,
 * jadi pengguna tidak bisa menekan kirim di sana; teks ini tidak menyuruhnya (temuan uji klik 23 November 2026).
 * Kalimatnya tetap benar saat ALLOW_REAL_SUBMIT dinyalakan, karena host yang tidak diizinkan juga berhenti di sini.
 * Teks ini hanya dipakai bila log percobaan tidak menyebut alasan yang lebih spesifik (describeLogOutcome), jadi penyebabnya
 * ditulis sebagai yang paling umum, bukan satu-satunya (temuan 27 November 2026: Google Form dengan pertanyaan wajib).
 */
export const AGENT_STOPPED_BEFORE_SUBMIT_TEXT =
  "Agen sudah mengisi formulir di peramban server, lalu berhenti sebelum tombol kirim. Penyebab yang paling umum: situs lowongan ini belum ada di daftar situs yang boleh dikirim otomatis, atau ada isian wajib yang masih kosong. Lamaran tidak terkirim dan ada di kolom Siap dikirim."; // isi teks: agen berhenti sebelum tombol kirim, kemungkinan penyebabnya

/**
 * Teks bila agen tidak berhasil mengisi satu isian pun: lamaran belum terkirim, pengguna mengisi sendiri di situs lowongan atau mengajukan lagi.
 */
export const NO_FIELDS_FILLED_TEXT =
  "Agen belum berhasil mengisi formulir lowongan ini (halaman mungkin meminta masuk dulu). Lamaran belum terkirim. Isi formulirnya sendiri di situs lowongan, atau ajukan lagi."; // isi teks: belum ada kolom terisi, lamaran belum terkirim

/**
 * Teks bila Ekstensi Browser sudah mengisi formulir tetapi berhenti sebelum mengirim (ada CAPTCHA, pertanyaan wajib, atau cek kirim yang gagal). Pengguna menyelesaikannya di tab Ekstensi.
 */
/**
 * Penjelasan satu kalimat untuk pengguna awam: apa artinya status antrean ini dan apa yang perlu dilakukan.
 * `fieldsFilled` (dari log percobaan agen untuk tugas itu) membedakan tugas apply yang selesai tanpa mengisi
 * apa pun (0) dari yang mengisi sebagian atau seluruhnya; null atau kosong berarti belum diketahui.
 */
export const EXTENSION_STOPPED_BEFORE_SUBMIT_TEXT =
  "Ekstensi Browser sudah mengisi formulir tetapi berhenti sebelum mengirim karena ada yang perlu kamu tangani, yaitu CAPTCHA, pertanyaan wajib, atau cek kirim yang gagal. Buka tab Ekstensi, selesaikan, lalu klik Kirim Sekarang."; // isi teks: Ekstensi berhenti karena ada yang perlu ditangani pengguna

/**
 * Penjelasan satu kalimat untuk pengguna awam: apa artinya status antrean ini dan apa yang perlu dilakukan.
 *
 * Parameter: `status`, `jobType`, `errorMessage`, `fieldsFilled`, `emailTestMode`, `wait` (opsional: `scheduledAt` dan `now`, hanya untuk mengenali ekstensi yang tidak aktif).
 * Nilai kembali: string kalimat petunjuk, atau string kosong untuk status tak dikenal.
 * Langkah: mode uji email -> petunjuk khusus; tugas dilewati -> penjelasan tanpa tautan; selain itu `switch (status)`: `pending` (bila tugas ekstensi, coba sebut alasan menunggu dari
 * `describeExtensionWait`; kalau tidak ada, kalimat umum), `processing`, `completed` (selesai tanpa isian / berhenti sebelum kirim, beda untuk ekstensi dan agen server), `failed`.
 * `switch`/`case` = rangkaian `if` pada satu nilai; `default` = selain yang terdaftar.
 * Efek samping: tidak ada.
 * Kalau diubah: kalimat `completed` untuk `apply` sengaja menyebut agen berhenti sebelum tombol kirim; mengganti dengan "Tugas selesai." membuat pengguna mengira lamaran terkirim.
 */
export function queueStatusHint(
  status: string | null | undefined, // status antrean
  jobType?: string | null, // jenis tugas
  errorMessage?: string | null, // pesan galat dari worker
  fieldsFilled?: number | null, // jumlah kolom yang terisi
  emailTestMode?: boolean | null, // penanda mode uji email
  /** `scheduled_at` baris antrean dan jam sekarang: hanya dipakai untuk mengenali ekstensi yang tidak aktif. */
  wait?: { scheduledAt?: string | null; now?: number },
): string { // hasil: kalimat petunjuk
  if (isEmailTestMode(status, jobType, emailTestMode)) return EMAIL_TEST_MODE_HINT; // mode uji email: petunjuk khusus
  if (isQueueSkipped(status, errorMessage)) { // tugas dilewati karena tidak ada tautan:
    return "Dilewati: lowongan ini tidak punya tautan untuk dilamar. Pilih lowongan lain di halaman Lowongan."; // isi petunjuk: pilih lowongan lain
  }
  const isExt = jobType === "extension_apply"; // apakah tugas lewat Ekstensi Browser
  switch (status) { // petunjuk menurut status antrean
    case "pending": { // menunggu giliran:
      if (isExt) { // tugas Ekstensi:
        // Ekstensi sudah mencoba tetapi tertahan (izin situs), atau tidak ada ekstensi aktif: sebut penyebabnya.
        const reason = extensionWaitHint(
          describeExtensionWait({ job_type: jobType, status, error_message: errorMessage, scheduled_at: wait?.scheduledAt }, wait?.now), // tanya penjelas alasan tugas Ekstensi belum jalan
        );
        if (reason) return reason; // ada alasan khusus: pakai alasan itu
      }
      return isExt // tanpa alasan khusus: petunjuk antrean Ekstensi atau agen
        ? "Tugas sudah masuk antrean Ekstensi Browser. Ekstensi akan membuka tab baru di browser kamu dan mengisi formulir di sana. Kamu bisa melihat prosesnya." // isi petunjuk antrean Ekstensi
        : "Tugas sudah masuk antrean. Agen akan mengerjakannya begitu gilirannya tiba; kamu tidak perlu melakukan apa-apa."; // isi petunjuk antrean agen
    }
    case "processing": // sedang diproses
      return isExt // petunjuk Ekstensi atau agen
        ? "Ekstensi Browser sedang membuka atau mengisi formulir lamaran di tab perambanmu." // isi petunjuk Ekstensi
        : "Agen sedang mengerjakan tugas ini. Halaman ini bisa ditinggalkan; hasilnya muncul di sini."; // isi petunjuk agen
    case "completed": // selesai
      if (isQueueNeedsManual(status, jobType, fieldsFilled)) return NO_FIELDS_FILLED_TEXT; // tidak ada kolom terisi: teks isi sendiri
      if (isExt) return EXTENSION_STOPPED_BEFORE_SUBMIT_TEXT; // tugas Ekstensi: teks berhenti sebelum kirim
      return jobType === "apply" // tugas agen server: teks berhenti sebelum kirim
        ? AGENT_STOPPED_BEFORE_SUBMIT_TEXT // teks agen berhenti sebelum kirim
        : "Tugas selesai."; // jenis tugas lain: selesai biasa
    case "failed": // gagal
      return "Tugas tidak berhasil. Kamu bisa mencoba lagi dari halaman Lowongan."; // isi petunjuk gagal
    default: // status lain
      return ""; // tanpa petunjuk
  }
}

/**
 * Antrean masih berjalan (`pending` atau `processing`). Dipakai untuk lencana dan muat ulang berkala di `QueuePanel`.
 */
/** Antrean yang masih berjalan (belum selesai atau gagal): dipakai untuk lencana dan muat ulang berkala. */
export const isQueueActive = (status?: string | null) => status === "pending" || status === "processing";

/**
 * True bila ada tugas apply yang tadi masih berjalan dan kini selesai atau gagal (di `QueuePanel` hasilnya memicu callback `finishedRef` yang diberikan induk komponen).
 *
 * Parameter: `before` (peta id -> status dari pemuatan sebelumnya; `ReadonlyMap` = hanya-baca), `items` (daftar tugas sekarang).
 * Nilai kembali: boolean. Langkah: `items.some(...)` (true bila SATU saja memenuhi): jenis `apply` atau `extension_apply`, status sekarang tidak aktif, dan status sebelumnya aktif.
 * Tugas yang belum pernah terlihat (`before.get(id)` undefined -> `isQueueActive(undefined)` false) tidak dihitung.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus syarat status sebelumnya membuat pemuatan pertama dianggap "baru selesai" untuk semua tugas lama.
 */
/**
 * True bila ada tugas apply yang tadi masih berjalan (pending atau processing) dan kini selesai atau gagal.
 * `before` adalah status per id dari pemuatan sebelumnya; tugas yang belum pernah terlihat tidak dihitung
 * (pemuatan pertama sudah memuat data terbaru, dan status akhirnya tidak berarti baru saja berubah).
 */
export function applyJobFinished(
  before: ReadonlyMap<string, string>, // status antrean sebelum polling
  items: ReadonlyArray<{ id: string; status: string; job_type?: string | null }>, // antrean sekarang
): boolean { // hasil: ada tugas lamaran yang baru selesai
  return items.some( // cari satu tugas lamaran
    (i) => (i.job_type === "apply" || i.job_type === "extension_apply") && !isQueueActive(i.status) && isQueueActive(before.get(i.id)), // tugas lamaran, kini tidak aktif, dan sebelumnya aktif
  );
}

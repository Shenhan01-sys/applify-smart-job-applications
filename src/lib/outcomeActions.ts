/**
 * ============================================================================
 * outcomeActions.ts : aturan "tombol apa yang boleh muncul" di kartu Persetujuan (tidak boleh buntu)
 * ============================================================================
 *
 * PERAN FILE
 * Halaman Persetujuan (/approvals) menampilkan satu kartu per lamaran. Kartu itu berada di salah satu TAHAP
 * (`ApprovalStage`, mis. "sedang diproses", "perlu tindakanmu", "terkirim"). File ini memutuskan, untuk setiap tahap
 * dan keadaan data, tindakan (tombol) apa yang ditampilkan: Periksa, Coba lagi, Lanjutkan di ekstensi, Sudah terkirim,
 * Belum terkirim ulangi, Tutup, Buka formulir lowongan, Muat ulang status, dan seterusnya. Aturan utamanya (keputusan
 * pemilik proyek 26 November 2026, tertulis di komentar lama): TIDAK BOLEH ADA STATUS BUNTU. Setiap tahap wajib punya
 * minimal satu tindakan yang SELALU ada (`ALWAYS_ACTION`), apa pun datanya. Selain itu file ini menyimpan teks
 * tombol, teks pengantar, notifikasi, dan penerjemah galat API untuk tiga tindakan "hasil tidak pasti".
 *
 * Semua fungsi di sini murni (input sama, output sama, tanpa efek samping), tanpa React dan tanpa akses database.
 *
 * POSISI DI ALUR APPLIFY
 * Pengguna menyetujui lamaran -> agen mengerjakan -> kartu di /approvals menampilkan status -> komponen
 * src/components/OutcomeActions.tsx memanggil `cardActions()` (src/lib/selfFillActions.ts, yang membungkus
 * `panelActions` di file ini) untuk tahu tombol apa yang digambar, lalu memakai `ACTION_LABEL`, `OUTCOME_INTRO`,
 * `CONFIRM_*`, `OUTCOME_TOAST`, dan `describeOutcomeError` dari file ini. Tombol yang berefek ke server memanggil backend
 * (POST /api/approvals/:id/mark-sent, /not-sent, /close); browser tidak menulis tabel secara langsung.
 * - File ini memanggil: agentApplyStatus.ts, applyChannel.ts, apiErrors.ts, approvalExpiry.ts, approvalTabs.ts (tipe),
 *   extensionConsent.ts, formQuestions.ts, manualSubmit.ts, securityCode.ts.
 * - Dokumen pendamping: docs/status-actions.md (tabel status dan tindakan). Tes penjaga: tests/statusActions.test.ts
 *   dan tests/e2e/status-actions.spec.ts. Tes manualSubmit.test.ts membaca file ini sebagai teks dan memastikan tidak
 *   ada penulisan tabel langsung dari browser; karena itu komentar di file ini sengaja menghindari kata-kata itu.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip kelas `Policy` Laravel (`$user->can('update', $post)`), tetapi hasilnya bukan boolean tunggal melainkan DAFTAR
 * tindakan yang diizinkan untuk satu kartu. `STAGE_ACTIONS` setara tabel izin per peran; `panelActions` setara method
 * policy yang memeriksa kolom status (approved, aktif, punya tautan) sebelum mengizinkan. `ApprovalStage` seperti kolom
 * enum `status` pada tabel di MySQL, tetapi di sini dihitung dari beberapa tabel (persetujuan, antrean, log).
 *
 * DAFTAR ISI
 * - StatusActionId / ACTION_LABEL        : id tindakan dan teks tombolnya.
 * - STAGE_ACTIONS / ALWAYS_ACTION        : tindakan yang mungkin per tahap; satu tindakan wajib per tahap.
 * - PanelInput                           : masukan fungsi penentu tombol.
 * - questionsWithOwnForm                 : pertanyaan yang masih punya kolom jawaban di kartu.
 * - NO_RERUN_REASONS / extensionCanContinue : pembantu aturan "Coba lagi" dan "Lanjutkan di ekstensi".
 * - offersOutcomeChoice                  : apakah kartu menawarkan tiga pilihan hasil tidak pasti.
 * - panelActions                         : FUNGSI UTAMA, urutan tombol per kartu.
 * - allStagesHaveAction                  : pemeriksa bahwa tidak ada tahap buntu (dipakai tes).
 * - OUTCOME_INTRO / outcomeIntroKind     : kalimat pengantar tiga pilihan dan pemilihnya.
 * - EXPIRED_UNAPPROVED_TEXT / REJECTED_TEXT / terminalExplanation : penjelasan tahap riwayat.
 * - CONFIRM_SENT_NOTE ... OUTCOME_TOAST  : teks konfirmasi, label tombol ya/batal, dan notifikasi.
 * - OutcomeFailure / describeOutcomeError: menerjemahkan galat API menjadi pesan untuk pengguna.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apa maksud 'tidak boleh ada status buntu'?"
 *    Jawab: kartu yang menampilkan status tanpa satu pun tombol membuat pengguna terjebak (tidak tahu harus apa).
 *    Karena itu setiap tahap punya `ALWAYS_ACTION`; tes menjaga bahwa `STAGE_ACTIONS[tahap]` memuatnya.
 * 2. "Kenapa 'Sudah terkirim' memerlukan konfirmasi dan ditandai konfirmasi pengguna?"
 *    Jawab: Applify tidak punya bukti dari situs lowongan untuk lamaran yang dikirim di luar sistem. Status Terkirim
 *    dari pernyataan pengguna ditandai terpisah (`confirmed_by: "user"`) supaya data penelitian membedakannya dari
 *    konfirmasi sistem.
 * 3. "Kenapa tombol tidak muncul saat agen sedang bekerja (`active`)?"
 *    Jawab: menekan Tutup atau Coba lagi saat agen masih berjalan berisiko mengirim dua kali atau bentrok dengan tugas
 *    yang sedang diproses. Hanya Muat ulang status dan Buka formulir yang aman.
 * 4. "Kalau saya ubah urutan `add(...)` apa yang berubah?"
 *    Jawab: hanya urutan tombol di kartu (array `out` mengikuti urutan pemanggilan `add`), bukan izinnya.
 */

// Dari agentApplyStatus.ts: `isAgentApplyBusy` (agen/ekstensi benar-benar sedang bekerja), `isExtensionJobStale`
// (tugas ekstensi tanpa denyut > 5 menit), dan tipe `AgentApplyRow` (baris status agen per persetujuan).
import { isAgentApplyBusy, isExtensionJobStale, type AgentApplyRow } from "./agentApplyStatus.ts";
// `classifyJobChannel` mengklasifikasi lowongan (portal berakun, ATS, email, LinkedIn) untuk menentukan apakah
// Ekstensi Browser mendukung situs itu.
import { classifyJobChannel } from "./applyChannel.ts";
// `parseApiError` mengurai galat dari klien API menjadi { status, code, ... }; `describeApiError` membuat pesan
// ramah pengguna dari galat itu.
import { describeApiError, parseApiError } from "./apiErrors.ts";
// Teks masa berlaku persetujuan (mis. "7 hari") yang disisipkan ke kalimat penjelasan kedaluwarsa.
import { APPROVAL_VALID_TEXT } from "./approvalExpiry.ts";
// Hanya TIPE: union nama tahap kartu (review, checking, not_started, ... closed). `import type` hilang saat kompilasi.
import type { ApprovalStage } from "./approvalTabs.ts";
// `isExtensionHandoffRow`: apakah percobaan terakhir berhenti karena pengisian dialihkan ke Ekstensi Browser.
import { isExtensionHandoffRow } from "./extensionConsent.ts";
// `questionsToAnswer`: daftar pertanyaan wajib yang masih menunggu jawaban pengguna pada satu baris agen.
import { questionsToAnswer } from "./formQuestions.ts";
// `manualSubmitState`: perlukah panel "Kirim sendiri" tampil; `safeJobUrl`: tautan http(s) yang aman atau null.
import { manualSubmitState, safeJobUrl } from "./manualSubmit.ts";
// `awaitingCodeState`: agen sedang menunggu kode keamanan dari email; `isCodeTimeout`: kode tidak masuk atau ditolak.
import { awaitingCodeState, isCodeTimeout } from "./securityCode.ts";

/**
 * Tindakan di kartu persetujuan: tidak boleh ada status buntu (keputusan Hans, 26 November 2026).
 *
 * Setiap tahap (ApprovalStage) wajib punya paling sedikit satu tindakan yang selalu ada, apa pun datanya
 * (`ALWAYS_ACTION`). Tindakan lain muncul bila datanya ada (tautan lowongan, ekstensi yang mendukung situs itu, dan seterusnya).
 * Komponen OutcomeActions menggambar persis daftar dari `panelActions`; tes tests/statusActions.test.ts menjaga bahwa
 * setiap tahap, dengan data sekecil apa pun, tetap punya tindakan.
 *
 * Hasil kirim yang tidak pasti (kirim belum terkonfirmasi, kode keamanan tidak masuk, persetujuan kedaluwarsa tanpa
 * kejelasan, lamaran yang dikirim di luar Applify) punya tiga tindakan yang dikerjakan backend, bukan browser:
 *   Sudah terkirim            POST /api/approvals/:id/mark-sent   -> Terkirim, ditandai konfirmasi pengguna
 *   Belum terkirim, ulangi    POST /api/approvals/:id/not-sent    -> persetujuan baru (pending)
 *   Tutup                     POST /api/approvals/:id/close       -> Riwayat, Ditutup
 *
 * Fungsi murni tanpa React dan tanpa Supabase, supaya bisa dites dengan `node --test`.
 */

/**
 * Pengenal setiap tindakan (tombol) yang bisa muncul di kartu. Ini "string literal union": hanya dua belas teks di
 * bawah yang sah, jadi salah ketik langsung ditolak kompiler. Makna tiap nilai:
 * - review            : tombol Periksa (draf menunggu keputusan pengguna).
 * - confirm_sent      : "Sudah terkirim" (pengguna menyatakan lamaran sudah terkirim; POST mark-sent).
 * - retry_fresh       : "Belum terkirim, ulangi" (membuat persetujuan baru; POST not-sent).
 * - open_form         : membuka formulir lowongan di tab baru.
 * - close             : "Tutup" (memindahkan kartu ke Riwayat; POST close).
 * - rerun             : "Coba lagi" (menjalankan agen lagi).
 * - continue_extension: "Lanjutkan di ekstensi" (melanjutkan pengisian lewat Ekstensi Browser).
 * - refresh           : "Muat ulang status".
 * - email_panel       : tombol/panel kirim lewat Email.
 * - view_application  : membuka halaman Lamaran Saya.
 * - reapply           : "Ajukan lagi dari Lowongan".
 * - view_new_approval : melihat persetujuan pengganti.
 */
export type StatusActionId =
  | "review" // tombol periksa persetujuan
  | "confirm_sent" // tombol konfirmasi sudah terkirim sendiri
  | "retry_fresh" // tombol ulangi dari awal
  | "open_form" // tombol buka formulir lowongan
  | "close" // tombol tutup
  | "rerun" // tombol coba agen lagi
  | "continue_extension" // tombol lanjutkan di Ekstensi
  | "refresh" // tombol muat ulang status
  | "email_panel" // tombol buka panel email
  | "view_application" // tombol lihat di Lamaran Saya
  | "reapply" // tombol ajukan lagi
  | "view_new_approval"; // tombol lihat persetujuan baru

/**
 * Teks tombol untuk setiap tindakan. `Record<StatusActionId, string>` = objek yang WAJIB punya satu entri untuk tiap
 * nilai `StatusActionId`; menambah id baru tanpa menambah label di sini membuat kompilasi gagal (jaring pengaman).
 * Kalau diubah: hanya teks tombol di layar yang berubah; tes e2e dan dokumen docs/status-actions.md memakai kata yang sama.
 */
export const ACTION_LABEL: Record<StatusActionId, string> = {
  review: "Periksa", // teks tombol periksa
  confirm_sent: "Sudah terkirim", // teks tombol konfirmasi terkirim
  retry_fresh: "Belum terkirim, ulangi", // teks tombol ulangi
  open_form: "Buka formulir lowongan", // teks tombol buka formulir
  close: "Tutup", // teks tombol tutup
  rerun: "Coba lagi", // teks tombol coba lagi
  continue_extension: "Lanjutkan di ekstensi", // teks tombol lanjut di Ekstensi
  refresh: "Muat ulang status", // teks tombol muat ulang
  email_panel: "Kirim lewat panel Email", // teks tombol panel email
  view_application: "Lihat di Lamaran Saya", // teks tombol lihat lamaran
  reapply: "Ajukan lagi dari Lowongan", // teks tombol ajukan lagi
  view_new_approval: "Lihat persetujuan baru", // teks tombol lihat persetujuan baru
};

/**
 * Peta tahap -> semua tindakan yang MUNGKIN pada tahap itu (batas atas). `panelActions` memilih sebagian daftar ini
 * menurut data. Enam belas tahap: sebelas di tab Menunggu (review sampai failed_retry) dan lima di tab Riwayat
 * (sent, rejected, expired, replaced, closed). `readonly StatusActionId[]` = array yang tidak boleh diubah.
 * Kalau diubah: menghapus tindakan dari daftar membuat tes statusActions.test.ts gagal bila tindakan itu termasuk
 * `ALWAYS_ACTION`; menambah tindakan di `panelActions` tanpa mendaftarkannya di sini juga membuat tes gagal.
 */
/** Semua tindakan yang mungkin pada tiap tahap kartu. Daftar ini dokumentasi sekaligus bahan tes penjaga. */
export const STAGE_ACTIONS: Record<ApprovalStage, readonly StatusActionId[]> = {
  review: ["review"], // tahap review: hanya periksa
  checking: ["refresh", "open_form"], // sedang dicek: muat ulang atau buka formulir
  not_started: ["rerun", "refresh", "open_form"], // belum mulai: coba lagi, muat ulang, buka formulir
  fill_yourself: ["confirm_sent", "open_form", "close"], // isi sendiri: konfirmasi, buka formulir, tutup
  send_by_email: ["email_panel", "confirm_sent", "open_form", "close"], // kirim lewat email: panel email, konfirmasi, buka, tutup
  processing: ["refresh", "open_form"], // sedang diproses: muat ulang atau buka formulir
  needs_action: ["rerun", "continue_extension", "confirm_sent", "retry_fresh", "open_form", "close", "refresh"], // butuh tindakan: daftar aksi terlengkap
  filled_not_sent: ["rerun", "confirm_sent", "open_form", "close"], // terisi tetapi belum terkirim
  unverified: ["confirm_sent", "retry_fresh", "open_form", "close"], // terkirim belum terverifikasi
  test_mode: ["email_panel", "open_form", "close"], // mode uji email
  failed_retry: ["rerun", "continue_extension", "open_form", "close"], // gagal tetapi bisa dicoba lagi
  sent: ["view_application"], // sudah terkirim: lihat di Lamaran Saya
  rejected: ["reapply"], // ditolak: ajukan lagi
  expired: ["confirm_sent", "retry_fresh", "open_form", "close", "reapply"], // kedaluwarsa: pilihan hasil dan ajukan lagi
  replaced: ["view_new_approval"], // diganti: lihat persetujuan baru
  closed: ["reapply"], // ditutup: ajukan lagi
};

/**
 * Tindakan yang selalu ada pada tahap itu, tanpa syarat data: tidak butuh tautan lowongan, ekstensi, atau baris agen.
 * `review` dan `email_panel` dipenuhi komponen lain (tombol Periksa dan panel Email); sisanya digambar OutcomeActions.
 */
// Satu tindakan jaminan per tahap. Pola yang terlihat dari datanya: tahap yang masih berjalan atau belum terbaca
// dijamin "Muat ulang status"; tahap yang menunggu keputusan pengguna dijamin "Tutup" atau "Sudah terkirim"; tahap
// riwayat dijamin tautan lanjutan ("Lihat di Lamaran Saya", "Ajukan lagi", "Lihat persetujuan baru").
// Kalau diubah: tindakan jaminan HARUS ada di `STAGE_ACTIONS[tahap]` (diperiksa `allStagesHaveAction`).
export const ALWAYS_ACTION: Record<ApprovalStage, StatusActionId> = {
  review: "review", // tahap review
  checking: "refresh", // sedang dicek
  not_started: "refresh", // belum mulai
  fill_yourself: "close", // isi sendiri
  send_by_email: "close", // kirim lewat email
  processing: "refresh", // sedang diproses
  needs_action: "refresh", // butuh tindakan
  filled_not_sent: "close", // terisi tetapi belum terkirim
  unverified: "confirm_sent", // terkirim belum terverifikasi
  test_mode: "close", // mode uji email
  failed_retry: "close", // gagal tetapi bisa dicoba lagi
  sent: "view_application", // sudah terkirim
  rejected: "reapply", // ditolak
  expired: "reapply", // kedaluwarsa
  replaced: "view_new_approval", // diganti
  closed: "reapply", // ditutup
};

/**
 * Masukan untuk `panelActions`, `offersOutcomeChoice`, dan `cardActions`: semua bahan keputusan tombol. Properti
 * bertanda `?` bersifat opsional (boleh tidak diisi); `ReadonlySet<string>` = himpunan baca-saja berisi teks.
 */
export interface PanelInput {
  stage: ApprovalStage; // tahap kartu
  /** approval_requests.status. Hanya persetujuan yang disetujui bisa dikonfirmasi, diulang, atau ditutup. */
  approvalStatus?: string | null;
  row?: AgentApplyRow | null; // baris agen terakhir
  /** Waktu pembanding untuk tugas ekstensi yang macet (isExtensionJobStale); bawaannya Date.now(). */
  now?: number;
  /** jobs.external_url; hanya http(s) yang dipakai. */
  jobUrl?: string | null;
  platform?: string | null; // platform lowongan
  /**
   * Kunci pertanyaan yang jawabannya sudah tersimpan sebelum percobaan terbaru tetapi tetap dilaporkan belum terjawab
   * (`answeredButStillAsked`). Hanya dibaca untuk log Ekstensi Browser; null atau kosong berarti belum diketahui.
   */
  answeredKeys?: ReadonlySet<string> | null;
}

// STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts) | E2E BELUM
/**
 * Pertanyaan yang masih punya kolom jawaban di kartu: pertanyaan yang jawabannya sudah tersimpan tetapi tetap tidak
 * terisi (AgentQuestions menampilkannya sebagai "Isi sendiri di halaman lowongan", tanpa kolom; AgentQuestions.tsx
 * `partitionAnswered`) tidak dihitung: kartu tidak lagi menunggu jawaban, jadi panel wajib memberi jalan keluar.
 * Berlaku untuk log Ekstensi Browser MAUPUN log worker, sama dengan formulirnya (UAT-067: dulu hanya ekstensi, sehingga log worker
 * dengan semua pertanyaan terjawab tetap menahan hasOwnForm dan menyembunyikan "Lanjutkan di ekstensi" dan "Coba lagi").
 */
/**
 * (Penjelasan tambahan untuk fungsi di bawah; teks asli penulis ada di blok-blok di atas ini.)
 * Menghitung pertanyaan yang MASIH punya kolom jawaban di kartu.
 * Parameter: `row` baris status agen; `answeredKeys` himpunan kunci pertanyaan yang jawabannya sudah tersimpan
 * (dari hook penyimpan jawaban di halaman; boleh kosong atau null). Kembali: array pertanyaan (tipe `PendingQuestion`).
 * Langkah: 1) `questionsToAnswer(row)` = semua pertanyaan terbuka; 2) bila `answeredKeys` kosong atau null, kembalikan
 * semuanya; 3) selain itu buang pertanyaan yang kuncinya ada di `answeredKeys` (`.filter` + `.has`).
 * Efek samping: tidak ada. Kalau diubah: bila filter dibuang, kartu yang pertanyaannya sudah dijawab tetapi tetap tidak
 * terisi akan dianggap masih punya formulir, sehingga tombol "Lanjutkan di ekstensi" dan "Coba lagi" disembunyikan (jalan buntu).
 */
export function questionsWithOwnForm(row: AgentApplyRow | null | undefined, answeredKeys?: ReadonlySet<string> | null) {
  const all = questionsToAnswer(row); // semua soal yang harus dijawab
  if (!answeredKeys || answeredKeys.size === 0) return all; // tanpa daftar yang sudah dijawab: semuanya
  return all.filter((q) => !answeredKeys.has(q.key)); // buang yang sudah dijawab
}

/**
 * Himpunan nilai `reason` (alasan agen berhenti) yang tidak masuk akal dijalankan ulang: lowongan sudah ditutup,
 * situs melarang AI, atau lamaran sudah pernah dikirim. Dipakai untuk menyembunyikan "Coba lagi" dan
 * "Lanjutkan di ekstensi". Kalau diubah: menghapus anggota membuat tombol Coba lagi muncul untuk kasus yang pasti gagal lagi.
 */
/** Alasan berhenti yang tidak ada gunanya dijalankan ulang: situs menutup lowongan atau melarang AI. */
const NO_RERUN_REASONS: ReadonlySet<string> = new Set(["closed_posting", "ai_prohibited", "already_applied"]);

/**
 * Apakah Ekstensi Browser bisa melanjutkan pengisian untuk lowongan ini?
 * Parameter: `platform` nama platform lowongan; `jobUrl` alamat lowongan (boleh null). Kembali: boolean.
 * Langkah: `classifyJobChannel` mengklasifikasi lowongan; ekstensi dianggap bisa bila `extensionSupported` true DAN
 * bukan `manualOnly` (lowongan yang hanya boleh dilamar manual, mis. LinkedIn, ditolak).
 * Kalau diubah: bila `!c.manualOnly` dihapus, tombol "Lanjutkan di ekstensi" bisa muncul untuk LinkedIn yang sengaja dinonaktifkan demi keamanan akun.
 */
/** Ekstensi mendukung situs lowongan ini (portal berakun atau ATS yang dikenal), dan bukan hanya bisa dilamar sendiri. */
export function extensionCanContinue(platform: string | null | undefined, jobUrl: string | null | undefined): boolean {
  const c = classifyJobChannel({ platform, external_url: jobUrl }); // klasifikasi kanal lamaran lowongan
  return c.extensionSupported && !c.manualOnly; // bisa lewat Ekstensi dan tidak khusus manual
}

/**
 * Kartu dengan hasil kirim yang tidak pasti memberi tiga pilihan. Disetujui, agen tidak sedang bekerja, dan salah satu:
 * kirim belum terkonfirmasi, kode keamanan tidak masuk atau ditolak, kedaluwarsa tanpa kejelasan, atau lowongan yang
 * hanya bisa dilamar di luar Applify (LinkedIn, email langsung).
 */
/**
 * Apakah kartu ini menawarkan TIGA PILIHAN untuk hasil kirim yang tidak pasti (Sudah terkirim / Belum terkirim ulangi / Tutup)?
 *
 * Parameter: `input` hanya empat properti dari PanelInput. `Pick<PanelInput, "stage" | ...>` = tipe turunan yang
 * hanya mengambil properti tertentu dari tipe lain (tidak perlu menulis ulang).
 * Nilai kembali: boolean. Langkah: 1) persetujuan harus berstatus "approved"; 2) agen tidak boleh sedang bekerja
 * (`isAgentApplyBusy`); 3) tahap harus salah satu: unverified, fill_yourself, send_by_email, expired (selalu true),
 * atau needs_action (true hanya bila berhenti karena kode keamanan tidak masuk/ditolak, `isCodeTimeout`). Selain itu false.
 * Efek samping: tidak ada. Kalau diubah: menambah tahap ke daftar `true` membuat tahap itu menampilkan tombol konfirmasi
 * "Sudah terkirim" meski belum ada ketidakpastian hasil kirim, dan itu bisa menipu data status.
 */
export function offersOutcomeChoice(input: Pick<PanelInput, "stage" | "approvalStatus" | "row" | "now">): boolean {
  if (input.approvalStatus !== "approved") return false; // hanya persetujuan yang sudah disetujui
  if (isAgentApplyBusy(input.row, input.now)) return false; // agen sedang sibuk: tidak ditawarkan
  switch (input.stage) { // tergantung tahap
    case "unverified": // terkirim belum terverifikasi
    case "fill_yourself": // isi sendiri
    case "send_by_email": // kirim lewat email
    case "expired": // kedaluwarsa
      return true; // boleh memilih hasil
    case "needs_action": // butuh tindakan
      return isCodeTimeout(input.row); // hanya bila kode keamanan kedaluwarsa
    default: // tahap lain
      return false; // tidak ditawarkan
  }
}

/**
 * FUNGSI UTAMA: daftar tombol (urut) yang digambar komponen OutcomeActions untuk satu kartu.
 *
 * Parameter: `input` (PanelInput): tahap kartu, status persetujuan, baris status agen, waktu pembanding, tautan lowongan,
 * platform, dan kunci pertanyaan yang sudah dijawab.
 * Nilai kembali: array `StatusActionId` berurutan; array kosong untuk tahap "review" (kartu itu punya komponen
 * sendiri, tombol Periksa).
 * Langkah kerja:
 * 1. Hitung bahan keputusan: `approved` (persetujuan sudah disetujui), `stale` (tugas ekstensi macet), `active`
 *    (agen benar-benar bekerja), `url` (tautan http(s) aman atau null).
 * 2. Siapkan array `out` dan fungsi `add(id, when)` yang menambah tindakan hanya bila syarat `when` true dan belum ada.
 * 3. `switch (stage)`: tiap tahap memanggil `add` menurut aturannya (dibaca dari atas ke bawah = urutan tombol).
 * 4. Tahap-tahap yang masih menunggu (unverified, fill_yourself, test_mode, dan lainnya) menambah "Muat ulang status"
 *    sebagai cadangan bila tidak ada tombol lain atau agen sedang aktif, supaya kartu tidak buntu.
 * Pola penting: tombol yang berefek ke persetujuan (Sudah terkirim, Tutup, Coba lagi) hanya muncul bila
 * `approved && !active`: persetujuan harus sudah disetujui dan agen tidak boleh sedang bekerja.
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: urutan pemanggilan `add` menentukan urutan tombol di layar; menghapus syarat `!active` membuat tombol
 * bisa ditekan saat agen masih mengisi formulir (risiko lamaran terkirim ganda atau tugas bentrok).
 */
/** Urutan tindakan yang digambar OutcomeActions pada satu kartu. Kosong berarti kartu ini punya komponen sendiri (Periksa). */
export function panelActions(input: PanelInput): StatusActionId[] {
  const { stage, row } = input; // tahap dan baris agen
  // Hanya persetujuan yang sudah disetujui yang boleh dikonfirmasi, diulang, atau ditutup.
  const approved = input.approvalStatus === "approved";
  // Tugas ekstensi yang tidak merespons lebih dari 5 menit tidak dihitung bekerja: pengguna harus punya tindakan.
  const stale = isExtensionJobStale(row, input.now);
  // `active` = agen atau ekstensi benar-benar sedang bekerja (tugas aktif DAN tidak basi).
  const active = isAgentApplyBusy(row, input.now);
  // `safeJobUrl` mengembalikan URL http(s) yang aman, atau null; `!!url` di bawah mengubahnya jadi true/false.
  const url = safeJobUrl(input.jobUrl);
  const out: StatusActionId[] = []; // wadah daftar aksi hasil
  // `add` = fungsi dalam (closure): memakai `out` di luarnya. Parameter `when = true` adalah nilai bawaan (bila tidak
  // diberikan dianggap true). `out.includes(id)` mencegah tombol yang sama masuk dua kali.
  const add = (id: StatusActionId, when = true) => {
    if (when && !out.includes(id)) out.push(id); // tambah aksi bila syarat terpenuhi dan belum ada
  };

  switch (stage) { // aksi menurut tahap
    // Draf menunggu keputusan pengguna: kartu memakai tombol Periksa dari komponen lain, jadi panel kosong.
    case "review":
      return []; // tahap review: tanpa aksi
    // Tahap riwayat (sent, rejected, closed, replaced) hanya punya satu tautan lanjutan.
    case "sent":
      add("view_application"); // sudah terkirim: lihat di Lamaran Saya
      return out; // kembalikan daftar
    case "rejected": // ditolak
    case "closed": // atau ditutup
      add("reapply"); // ajukan lagi
      return out; // kembalikan daftar
    case "replaced": // diganti
      add("view_new_approval"); // lihat persetujuan baru
      return out; // kembalikan daftar
    // Kedaluwarsa: bila disetujui dan hasilnya tidak pasti, beri tiga pilihan (+ buka formulir); selain itu hanya "Ajukan lagi".
    case "expired":
      if (offersOutcomeChoice(input)) { // pengguna boleh memilih hasil:
        add("confirm_sent"); // sudah terkirim
        add("retry_fresh"); // belum terkirim, ulangi
        add("open_form", !!url); // buka formulir bila ada tautan
        add("close"); // tutup
      } else { // selain itu
        add("reapply"); // ajukan lagi
      }
      return out; // kembalikan daftar
    // Kirim belum terkonfirmasi: tiga pilihan hanya saat disetujui dan agen tidak bekerja; "Muat ulang" bila kosong atau agen aktif.
    case "unverified":
      add("confirm_sent", approved && !active); // konfirmasi terkirim bila disetujui dan agen tidak sibuk
      add("retry_fresh", approved && !active); // ulangi dari awal bila disetujui dan agen tidak sibuk
      add("open_form", !!url); // buka formulir bila ada tautan
      add("close", approved && !active); // tutup bila disetujui dan agen tidak sibuk
      add("refresh", out.length === 0 || active); // muat ulang bila belum ada aksi atau agen sibuk
      return out; // kembalikan daftar
    // Harus dilamar sendiri (LinkedIn, dll.) atau lewat email: pengguna menandai terkirim, membuka formulir, atau menutup.
    case "fill_yourself":
    case "send_by_email":
      add("confirm_sent", approved && !active); // konfirmasi terkirim bila disetujui dan agen tidak sibuk
      add("open_form", !!url); // buka formulir bila ada tautan
      add("close", approved && !active); // tutup bila disetujui dan agen tidak sibuk
      add("refresh", out.length === 0 || active); // muat ulang bila belum ada aksi atau agen sibuk
      return out; // kembalikan daftar
    // Status belum terbaca / sedang diproses: aman hanya muat ulang dan buka formulir.
    case "checking":
    case "processing":
      add("refresh"); // muat ulang
      add("open_form", !!url); // buka formulir bila ada tautan
      return out; // kembalikan daftar
    // Menunggu giliran: "Coba lagi" bila disetujui dan agen tidak bekerja.
    case "not_started":
      add("rerun", approved && !active); // coba lagi bila disetujui dan agen tidak sibuk
      add("refresh"); // muat ulang
      add("open_form", !!url); // buka formulir bila ada tautan
      return out; // kembalikan daftar
    // Email tidak dikirim karena mode uji: buka formulir atau tutup (panel Email dipasang komponen lain).
    case "test_mode":
      add("open_form", !!url); // buka formulir bila ada tautan
      add("close", approved && !active); // tutup bila disetujui dan agen tidak sibuk
      add("refresh", out.length === 0 || active); // muat ulang bila belum ada aksi atau agen sibuk
      return out; // kembalikan daftar
    case "filled_not_sent": {
      // AgentManualSubmit sudah memberi buka formulir dan coba lagi bila ia tampil; panel hanya menambah yang kurang.
      const manual = manualSubmitState(row);
      // Tanda tanya-titik `manual?.canRerun` = optional chaining (undefined bila `manual` null). Sintaks `row?.reason ?? ""`
      // memberi teks kosong bila tidak ada alasan, supaya `.has(...)` selalu menerima teks.
      add("rerun", approved && !active && !manual?.canRerun && !NO_RERUN_REASONS.has(row?.reason ?? ""));
      add("open_form", !!url && !manual); // buka formulir bila ada tautan dan bukan jalur kirim manual
      // Pengguna yang mengirim sendiri di situs lowongan perlu menandainya terkirim (UAT 2 Desember 2026, Workable).
      add("confirm_sent", approved && !active);
      add("close", approved && !active); // tutup bila disetujui dan agen tidak sibuk
      add("refresh", out.length === 0); // muat ulang bila belum ada aksi
      return out; // kembalikan daftar
    }
    case "failed_retry": { // gagal tetapi bisa dicoba lagi:
      const noRerun = NO_RERUN_REASONS.has(row?.reason ?? ""); // alasan gagal yang tidak boleh diulang
      add("rerun", approved && !active && !noRerun); // coba lagi bila diizinkan
      add("continue_extension", approved && !active && !noRerun && extensionCanContinue(input.platform, url)); // lanjutkan di Ekstensi bila diizinkan dan platform mendukung
      add("open_form", !!url); // buka formulir bila ada tautan
      add("close", approved && !active); // tutup bila disetujui dan agen tidak sibuk
      add("refresh", out.length === 0); // muat ulang bila belum ada aksi
      return out; // kembalikan daftar
    }
    // Perlu tindakan pengguna (pertanyaan, kode keamanan, login, CAPTCHA, pengalihan ke ekstensi, dan lain-lain).
    // Ini tahap paling rumit; sebagian blok di dalamnya berstatus BEKU (lihat penanda di bawah), jadi hanya dibaca.
    case "needs_action": {
      if (offersOutcomeChoice(input)) { // pengguna boleh memilih hasil:
        add("confirm_sent"); // sudah terkirim
        add("retry_fresh"); // belum terkirim, ulangi
        add("open_form", !!url); // buka formulir bila ada tautan
        add("close"); // tutup
        return out; // kembalikan daftar
      }
      // Kode keamanan dan pertanyaan punya formulirnya sendiri; panel tidak menimpanya dengan tombol lain.
      // Log ekstensi lama yang pertanyaannya sudah dijawab tetapi tidak bisa diisi tidak punya formulir lagi: "Lanjutkan di
      // ekstensi" dan "Tutup" muncul (sebelum itu kartunya hanya punya "Buka formulir lowongan").
      // `hasOwnForm` = kartu ini sudah punya formulir sendiri (kolom kode keamanan ATAU kolom jawaban pertanyaan).
      const hasOwnForm = awaitingCodeState(row).waiting || questionsWithOwnForm(row, input.answeredKeys).length > 0;
      // `manual`: hasil `manualSubmitState` (panel "Kirim sendiri"); null bila panel itu tidak tampil.
      const manual = manualSubmitState(row);
      // `reason` = alasan berhenti dari log (teks kosong bila tidak ada).
      const reason = row?.reason ?? "";
      // "Coba lagi" hanya bila: disetujui, agen tidak bekerja, tidak ada formulir sendiri, panel Kirim sendiri tidak
      // sudah menawarkannya, dan alasannya bukan salah satu yang pasti gagal lagi.
      const rerunnable = approved && !active && !hasOwnForm && !manual?.canRerun && !NO_RERUN_REASONS.has(reason);
      // Lamaran yang sudah pernah dikirim: "Lanjutkan di ekstensi" disembunyikan (mengirim lagi = dobel).
      const alreadyApplied = reason === "already_applied";
      // Agen mengalihkan pengisian ke ekstensi (Google Form dengan pertanyaan wajib, unggah berkas, login): "Lanjutkan di
      // ekstensi" dan jawaban ada di blok sendiri, tetapi pengguna yang memilih mengirim sendiri tetap perlu "Sudah
      // terkirim" dan "Tutup" (temuan production 27 November 2026: kartu tanpa jalan keluar selain Muat ulang).
      // CAPTCHA tanpa tugas ekstensi (extension_handoff bukan true) sama: hint-nya menyuruh melamar lewat ekstensi atau
      // kirim sendiri lalu tekan Sudah terkirim, jadi tombol itu wajib ada, dan tidak boleh berhenti di Coba lagi saja.
      // Ekstensi tidak merespons (tugas processing tanpa denyut): hint-nya menyebut Sudah terkirim dan Tutup juga.
      const handoff = approved && !active && (isExtensionHandoffRow(row) || reason === "captcha_blocked" || stale);
      // BEKU sejak 2026-12-02 (UAT-009): terbukti di production (kartu ESB menampilkan Sudah terkirim dan Tutup).
      // Tes penjaga: tests/statusActions.test.ts, tests/autoSubmitStopped.test.ts.
      // UAT 2 Des 2026 (Dealls ESB): kartu dengan formulir pertanyaan hanya punya "Simpan jawaban dan jalankan ekstensi
      // lagi". Pengguna yang menjawab dan mengirim langsung di situs lowongan tidak bisa menandai Sudah terkirim atau Tutup,
      // jadi status tidak pernah menjadi terkirim. Pertanyaan terbuka kini tetap memberi kedua tombol itu.
      const questionsOpen = approved && !active && questionsWithOwnForm(row, input.answeredKeys).length > 0;
      // Menyusun tombol tahap needs_action (urutan = urutan tampil):
      // Coba lagi -> Lanjutkan di ekstensi -> Buka formulir -> Sudah terkirim -> Tutup -> Muat ulang (cadangan).
      add("rerun", rerunnable);
      add("continue_extension", approved && !active && !hasOwnForm && !alreadyApplied && extensionCanContinue(input.platform, url)); // lanjutkan di Ekstensi bila boleh dan tanpa formulir sendiri
      add("open_form", !!url && !manual); // buka formulir bila ada tautan dan bukan jalur kirim manual
      add("confirm_sent", handoff || questionsOpen); // konfirmasi terkirim bila isi sendiri atau ada soal terbuka
      add("close", approved && !active && (!hasOwnForm || handoff || questionsOpen)); // tutup bila disetujui dan layak ditutup
      add("refresh", out.length === 0 || active); // muat ulang bila belum ada aksi atau agen sibuk
      return out; // kembalikan daftar
    }
  }
}

/**
 * Pemeriksa konsistensi: apakah SETIAP tahap punya tindakan jaminannya di daftar `STAGE_ACTIONS`? Dipakai tes penjaga
 * (dan dokumen docs/status-actions.md). Kembali: true bila semua tahap aman, false bila ada tahap buntu.
 * Sintaks: `Object.keys(STAGE_ACTIONS) as ApprovalStage[]` mengambil semua nama tahap sebagai array teks lalu
 * menegaskan tipenya (`as`); `.every(...)` true bila semua elemen lolos syarat; `.includes(...)` cek keanggotaan array.
 * Kalau diubah: tidak mempengaruhi tampilan; hanya melemahkan jaring pengaman bila syaratnya dilonggarkan.
 */
/** Semua tahap punya tindakan: dipakai tes penjaga dan dokumen docs/status-actions.md. */
export function allStagesHaveAction(): boolean {
  return (Object.keys(STAGE_ACTIONS) as ApprovalStage[]).every((s) => STAGE_ACTIONS[s].includes(ALWAYS_ACTION[s])); // tiap tahap harus memuat aksi utamanya
}

/**
 * Kalimat pengantar tiga pilihan. Enam varian menurut keadaan:
 * - unverified         : kirim belum terkonfirmasi (halaman konfirmasi tidak terlihat).
 * - unverified_captcha : kirim belum terkonfirmasi karena CAPTCHA muncul sesudah tombol kirim.
 * - unverified_old     : kirim belum terkonfirmasi dan persetujuan sudah kedaluwarsa.
 * - needs_code         : kode keamanan tidak sampai ke agen.
 * - expired            : persetujuan kedaluwarsa tanpa bukti terkirim.
 * - outside            : lowongan dilamar di luar Applify (LinkedIn, email langsung).
 * Tipe kunci ditulis sebagai union literal supaya `keyof typeof OUTCOME_INTRO` di `outcomeIntroKind` tepat enam nilai.
 */
/** Teks pengantar tiga pilihan, menurut keadaannya. */
export const OUTCOME_INTRO: Record<"unverified" | "unverified_captcha" | "unverified_old" | "needs_code" | "expired" | "outside", string> = {
  unverified: "Agen menekan tombol kirim, tetapi halaman konfirmasi tidak terlihat. Cek emailmu atau akunmu di situs lowongan, lalu pilih.", // teks: percobaan menekan kirim tetapi konfirmasi tidak terlihat
  // STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
  unverified_captcha: "Agen menekan tombol kirim, lalu portal menampilkan verifikasi keamanan (CAPTCHA). Lamaranmu bisa saja sudah terkirim, bisa juga tertahan di verifikasi itu. Cek emailmu atau akunmu di situs lowongan, lalu pilih. Bila belum terkirim, buka formulir lowongan dan kirim sendiri, atau pilih Belum terkirim, ulangi.",
  unverified_old: "Masa berlaku persetujuan ini sudah habis. Agen sempat menekan tombol kirim, tetapi halaman konfirmasi tidak terlihat, jadi lamaranmu mungkin sudah terkirim, mungkin juga belum. Cek emailmu atau akunmu di situs lowongan, lalu pilih supaya kartu ini selesai.", // teks: persetujuan sudah kedaluwarsa dan konfirmasi tidak terlihat
  needs_code: "Situs meminta kode keamanan dan kodenya tidak sampai ke agen. Cek emailmu atau akunmu di situs lowongan, lalu pilih.", // teks: situs meminta kode keamanan
  expired: "Masa berlaku persetujuan ini habis dan Applify tidak punya bukti lamaran terkirim. Cek emailmu atau akunmu di situs lowongan, lalu pilih.", // teks: persetujuan kedaluwarsa tanpa bukti terkirim
  outside: "Lowongan ini dilamar di luar Applify, jadi Applify tidak bisa melihat hasilnya. Setelah kamu melamar, beri tahu Applify.", // teks: lowongan dilamar di luar Applify
};

/**
 * Memilih kunci kalimat pengantar (salah satu dari enam di `OUTCOME_INTRO`) menurut tahap dan baris agen.
 *
 * Parameter: `stage` tahap kartu; `row` baris status agen (boleh null). Nilai kembali: `keyof typeof OUTCOME_INTRO`
 * = salah satu kunci objek `OUTCOME_INTRO` (union literal enam nilai), jadi pemanggil bisa langsung memakai
 * `OUTCOME_INTRO[hasil]` tanpa risiko kunci salah.
 * Langkah (urutan penting, cabang pertama yang cocok menang): 1) tahap unverified: varian captcha bila
 * `submit_check_verdict` = "captcha_blocked", selain itu varian umum; 2) tahap expired dengan log submit_unverified ->
 * "unverified_old"; 3) needs_action karena kode keamanan -> "needs_code"; 4) expired lainnya -> "expired";
 * 5) sisanya (LinkedIn/email langsung) -> "outside".
 * Kalau diubah: memindah cabang "unverified_old" di bawah cabang "expired" membuatnya tidak pernah terpilih.
 */
export function outcomeIntroKind(stage: ApprovalStage, row: AgentApplyRow | null | undefined): keyof typeof OUTCOME_INTRO {
  if (stage === "unverified") return row?.submit_check_verdict === "captcha_blocked" ? "unverified_captcha" : "unverified"; // tahap belum terverifikasi: captcha atau biasa
  // Kartu kirim-belum-terkonfirmasi yang sudah kedaluwarsa lama (approvalTabs.ts, UNVERIFIED_AGE_OUT_MS): hasilnya tetap tidak pasti.
  if (stage === "expired" && row?.log_status === "submit_unverified") return "unverified_old";
  if (stage === "needs_action" && isCodeTimeout(row)) return "needs_code"; // butuh tindakan karena kode keamanan kedaluwarsa
  if (stage === "expired") return "expired"; // kedaluwarsa
  return "outside"; // selain itu: dilamar di luar
}

// Dua penjelasan untuk persetujuan yang TIDAK pernah menjadi lamaran. `EXPIRED_UNAPPROVED_TEXT` memakai template literal
// (tanda `...` dengan `${...}`) untuk menyisipkan teks masa berlaku dari approvalExpiry.ts, sehingga ikut berubah
// bila masa berlaku persetujuan diubah di sana. Kalau diubah: hanya teks tampilan.
export const EXPIRED_UNAPPROVED_TEXT = `Persetujuan ini tidak kamu setujui sebelum masa berlakunya (${APPROVAL_VALID_TEXT}) habis, jadi tidak ada lamaran yang dikirim. Bila lowongan ini masih kamu minati, ajukan lagi dari halaman Lowongan.`;
export const REJECTED_TEXT = "Kamu menolak persetujuan ini, jadi tidak ada lamaran yang dikirim. Bila berubah pikiran, ajukan lagi dari halaman Lowongan."; // teks: persetujuan ditolak

/**
 * Pilih penjelasan satu kalimat untuk tahap riwayat tanpa komponen status agen.
 * Parameter: `stage` tahap kartu; `approvalStatus` nilai `approval_requests.status`. Kembali: teks, atau null bila
 * tidak ada penjelasan khusus. Langkah: expired + tidak pernah disetujui -> `EXPIRED_UNAPPROVED_TEXT`;
 * rejected -> `REJECTED_TEXT`; selain itu null. Kalau diubah: syarat `!== "approved"` yang dibuang membuat persetujuan
 * kedaluwarsa yang sebenarnya sudah disetujui ikut diberi penjelasan "tidak kamu setujui" (salah).
 */
/** Penjelasan satu kalimat untuk tahap riwayat yang tidak punya komponen status agen (persetujuan yang tidak pernah disetujui). */
export function terminalExplanation(stage: ApprovalStage, approvalStatus: string | null | undefined): string | null {
  if (stage === "expired" && approvalStatus !== "approved") return EXPIRED_UNAPPROVED_TEXT; // kedaluwarsa tanpa disetujui: teks khusus
  if (stage === "rejected") return REJECTED_TEXT; // ditolak: teks khusus
  return null; // tahap lain: tanpa teks
}

// Catatan di kotak konfirmasi dua tindakan yang berefek. `CONFIRM_SENT_NOTE` menegaskan bahwa ini pernyataan
// pengguna, bukan bukti dari situs lowongan. `RETRY_FRESH_NOTE` memperingatkan risiko lamaran terkirim dua kali bila
// lamaran lama sebenarnya sudah terkirim. Kalau diubah: hanya teks; jangan hilangkan peringatan "terkirim dua kali".
export const CONFIRM_SENT_NOTE =
  "Applify mencatat ini sebagai konfirmasi darimu, bukan konfirmasi dari situs lowongan. Lamaran pindah ke Terkirim dan agen tidak akan mengirimnya lagi."; // isi teks: konfirmasi berasal dari pengguna
export const RETRY_FRESH_NOTE =
  "Applify membuat persetujuan baru untuk lowongan ini dan memindahkan yang lama ke Riwayat. Agen baru jalan setelah kamu menyetujuinya. Pastikan lamaran lama memang belum terkirim, supaya tidak terkirim dua kali."; // isi teks: persetujuan baru dibuat
// Label tombol "ya" pada kotak konfirmasi, hanya untuk dua tindakan yang meminta konfirmasi (Tutup tidak meminta).
export const CONFIRM_YES_LABEL: Record<"confirm_sent" | "retry_fresh", string> = {
  confirm_sent: "Ya, sudah terkirim", // label konfirmasi sudah terkirim
  retry_fresh: "Ya, buat persetujuan baru", // label konfirmasi buat persetujuan baru
};
export const CONFIRM_CANCEL_LABEL = "Batal"; // label tombol batal
// Teks tombol saat permintaan ke backend sedang berjalan (mencegah klik ganda).
export const OUTCOME_BUSY_LABEL = "Memproses...";

// Pesan notifikasi (toast) sesudah backend menerima tindakan. Tiga kunci = tiga tindakan yang dikerjakan backend.
export const OUTCOME_TOAST: Record<"confirm_sent" | "retry_fresh" | "close", string> = {
  confirm_sent: "Tercatat terkirim, atas konfirmasimu. Kartu ada di Riwayat.", // pesan sesudah konfirmasi terkirim
  retry_fresh: "Persetujuan baru dibuat di tab Menunggu. Periksa dan setujui untuk mengulang.", // pesan sesudah buat persetujuan baru
  close: "Persetujuan ditutup dan dipindah ke Riwayat.", // pesan sesudah tutup
};

/**
 * Hasil terjemahan galat tindakan hasil: `alreadyDone` true berarti tindakan itu ternyata sudah selesai di tempat lain
 * (klik ganda atau tab lain), jadi bukan galat sungguhan dan cukup memuat ulang; `message` teks untuk pengguna.
 */
export interface OutcomeFailure {
  /** Sudah selesai di tempat lain (klik ganda, tab lain): bukan galat, cukup memuat ulang. */
  alreadyDone: boolean;
  message: string; // pesan untuk pengguna
}

/**
 * Menerjemahkan galat dari tiga tindakan backend (mark-sent, not-sent, close) menjadi pesan untuk pengguna.
 *
 * Parameter: `err` galat apa pun yang dilempar klien API (tipe unknown); `fallback` pesan cadangan bila galat tidak
 * dikenali. Nilai kembali: `OutcomeFailure`. Langkah: 1) `parseApiError` mengurai galat menjadi status HTTP dan kode;
 * 2) tandai `alreadyDone` bila status 409 (Conflict) dengan kode `already_resolved` atau `already_sent`; 3) `message`
 * dari `describeApiError(err, fallback)`.
 * Efek samping: tidak ada. Kalau diubah: bila 409 tidak dikenali sebagai "sudah beres", klik ganda "Tutup" menampilkan
 * pesan galat merah padahal tindakannya berhasil.
 */
/** Galat mark-sent, not-sent, atau close -> pesan untuk pengguna. 409 already_resolved dan already_sent berarti sudah beres. */
export function describeOutcomeError(err: unknown, fallback: string): OutcomeFailure {
  const parsed = parseApiError(err); // urai galat API
  const done = parsed.status === 409 && (parsed.code === "already_resolved" || parsed.code === "already_sent"); // sudah selesai bila 409 dengan kode sudah diputuskan atau sudah terkirim
  return { alreadyDone: done, message: describeApiError(err, fallback) }; // hasil dengan pesan galat
}

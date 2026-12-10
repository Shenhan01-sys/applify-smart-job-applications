/**
 * ============================================================================================================
 * approvalTabs.ts  (src/lib/approvalTabs.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * "Otak" halaman /approvals (Persetujuan). Untuk SETIAP permintaan persetujuan lamaran, fungsi utama placeApproval() memutuskan
 * tiga hal: masuk tab mana (Menunggu atau Riwayat), berada di tahap apa (mis. "Sedang diproses", "Perlu tindakanmu",
 * "Terkirim"), dan label lencana apa yang tampil di kartu. Keputusannya berupa pohon pemeriksaan berurutan yang membaca
 * status persetujuan, hasil kerja agen (worker atau ekstensi), tugas email, dan masa berlaku. Tidak ada React, tidak ada
 * Supabase, tidak ada panggilan jaringan: hanya fungsi murni, sehingga bisa dites cepat dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Alurnya: draf AI -> diajukan (approval_requests berstatus pending) -> pengguna menyetujui di /approvals -> backend mengantrekan
 * tugas ke agen (worker Playwright atau ekstensi Chrome) -> agen mengisi formulir -> hasilnya dicatat di log. Kartu persetujuan
 * harus mencerminkan keadaan terbaru itu. Pemanggil:
 *  - src/routes/approvals.tsx          : splitApprovalTabs() membagi daftar kartu ke dua tab, pendingBreakdown() untuk angka rincian,
 *                                        isAgedUnverified() dan placementContextFromData() untuk tiap kartu;
 *  - src/routes/dashboard.tsx dan src/lib/dashboardUrgent.ts : memakai fungsi yang sama agar banner Beranda dan tab Menunggu
 *                                        tidak berbeda hitungan (APPROVAL_HISTORY_LIMIT, placeApproval);
 *  - src/services/emailApplyService.ts : menyediakan data yang dibentuk menjadi PlacementSourceData;
 *  - src/components/OutcomeActions.tsx dan src/lib/outcomeActions.ts : memakai tipe ApprovalStage.
 * File ini memanggil agentApplyStatus.ts (membaca baris agen), securityCode.ts (menunggu kode), formQuestions.ts (pertanyaan
 * yang belum dijawab), statusLabels.ts, statusVocabulary.ts, emailApply.ts (tipe), emailTestMode.ts, approveOutcome.ts (tipe).
 * Tes: tests/statusActions.test.ts, tests/handoffCard.test.ts, tests/uat016UnverifiedCards.test.ts,
 * tests/uat055ElevenLabsCard.test.ts, tests/uat027UploadHelperQuestion.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Setara accessor Eloquent `getDisplayStageAttribute()` pada model ApprovalRequest, yang menyimpulkan "status tampilan" dari
 * beberapa tabel sekaligus (approval_requests + antrean tugas + log percobaan) memakai rangkaian `if` berurutan. Dalam bahasa
 * rekayasa perangkat lunak ini disebut mesin status (state machine) berbasis aturan: urutan `if` = prioritas; yang pertama
 * cocok menang. splitApprovalTabs() mirip `$collection->partition(...)` pada Laravel Collection.
 *
 * DAFTAR ISI
 * - Tipe: ApprovalTab, ApprovalStage, ApprovalPlacement, ApprovalPlacementInput, ApprovalPlacementContext,
 *         PlacementSourceData, PlacedApproval, ApprovalTabs, PendingBreakdown.
 * - Konstanta: STAGE_LABEL, SENT_BY_USER_LABEL, FAILED_CLOSED_LABEL, EXPIRED_NOT_SENT_LABEL, STATUS_LOADING_LABEL,
 *              EXPIRED_UNKNOWN_LABEL, UNVERIFIED_AGE_OUT_MS, EXPIRED_UNVERIFIED_LABEL, APPROVAL_HISTORY_LIMIT, HISTORY_STAGES.
 * - emptyPlacementData(), placementContextFromData(data, id, local) : menyiapkan konteks satu kartu.
 * - place(), isExpiredByTime(), isEmailJobActive()                  : pembantu pribadi.
 * - placeApproval(approval, ctx)   : INTI, pohon keputusan tab, tahap, dan label.
 * - isAgedUnverified(placement, row): kartu Riwayat "kirim belum terkonfirmasi" yang sudah lama?
 * - pendingBreakdown(tabs)          : rincian jumlah tab Menunggu.
 * - splitApprovalTabs(items, contextFor, now): bagi daftar kartu ke dua tab.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa "Disetujui" tidak langsung masuk Riwayat?
 * J: Agen berjalan di peramban tanpa layar di server, jadi pengguna tidak bisa menekan kirim sendiri. Disetujui baru berarti
 *    "izin diberikan". Kartu masuk Riwayat hanya bila lamaran benar-benar terkirim atau sudah ditutup. Selama masih antre,
 *    diproses, menunggu kode atau jawaban, kartu tetap di Menunggu.
 * T: Kenapa urutan `if` di placeApproval penting? Apa yang terjadi bila urutannya ditukar?
 * J: Yang pertama cocok menang. Contoh: pemeriksaan "sudah terkirim" (log success) sengaja paling atas karena lebih kuat daripada
 *    status lain; bila ditukar dengan "menunggu kode", lamaran yang sudah terkirim bisa tampak masih menunggu. Pernyataan pengguna
 *    ("Belum terkirim, ulangi" atau "Tutup") juga mengalahkan "kirim belum terkonfirmasi".
 * T: Kenapa tab Menunggu dan banner Beranda tidak boleh berbeda angka?
 * J: Keduanya memakai fungsi yang sama (placeApproval lewat placementContextFromData), sehingga pengguna tidak melihat dua angka
 *    berbeda untuk hal yang sama.
 * T: Apa itu kartu "kirim belum terkonfirmasi" dan kenapa ada batas 3 hari?
 * J: Agen sudah menekan kirim tetapi halaman konfirmasi tidak terdeteksi, jadi lamaran mungkin sudah terkirim. Kartu dibiarkan di
 *    Menunggu agar pengguna memutuskan. Bila persetujuannya sudah kedaluwarsa lebih dari 3 hari (UNVERIFIED_AGE_OUT_MS), kartu
 *    dipindah ke Riwayat supaya tidak menumpuk, dengan tindakan yang sama.
 */

/**
 * Tab mana yang memuat satu persetujuan di halaman Persetujuan, dan label statusnya.
 *
 * Agen pengisi formulir berjalan di peramban tanpa layar di server, jadi pengguna tidak bisa menekan kirim
 * di sana. Karena itu "Disetujui" bukan akhir cerita. Tab Riwayat hanya memuat persetujuan yang sudah
 * selesai: lamaran yang benar-benar terkirim, atau yang ditutup (ditolak, kedaluwarsa, diganti persetujuan
 * baru). Semua yang sudah disetujui tetapi belum terkirim (masih antre, sedang diproses, formulir terisi tetapi
 * belum dikirim, menunggu jawaban atau kode, gagal dan masih bisa dicoba lagi) tetap di tab Menunggu.
 *
 * Fungsi murni tanpa React dan tanpa Supabase, supaya bisa dites dengan `node --test`. Masukan dari database
 * tidak dipercaya: bentuk yang rusak tidak pernah melempar galat.
 */

// Semua impor memakai akhiran ".ts" eksplisit supaya file ini bisa dijalankan langsung oleh `node --test` tanpa bundler.
// Dari agentApplyStatus.ts: pembaca "status agen" untuk satu persetujuan.
//  - awaitingLoginState(row, now)  : apakah agen menunggu pengguna login di portal,
//  - describeAgentApply(row, now)  : ringkasan (label, petunjuk, nada/tone) dari percobaan agen terbaru,
//  - isAgentApplyActive(row)       : tugas agen masih antre atau berjalan,
//  - isAgentApplyBusy(row, now)    : tugas agen sibuk (sedang bekerja atau baru saja),
//  - isExtensionJobStale(row, now) : tugas ekstensi tanpa denyut lebih dari 5 menit,
//  - type AgentApplyRow            : bentuk baris status agen (impor `type` hanya untuk tipe, hilang saat kompilasi).
// Dari agentApplyStatus.ts: awaitingLoginState = agen menunggu login, describeAgentApply = pandangan siap tampil dari baris agen, isAgentApplyActive/isAgentApplyBusy = agen masih bekerja, isExtensionJobStale = tugas ekstensi tanpa denyut, AgentApplyRow = tipe baris agen.
import { awaitingLoginState, describeAgentApply, isAgentApplyActive, isAgentApplyBusy, isExtensionJobStale, type AgentApplyRow } from "./agentApplyStatus.ts";
// Tipe baris antrean email (tugas email_apply). Hanya tipe, tidak ada kode yang ikut dimuat saat dijalankan.
import type { EmailQueueRow } from "./emailApply.ts";
// Teks label untuk tahap "Belum dikirim (mode uji)", yaitu email yang selesai tetapi pengiriman nyata dimatikan.
import { EMAIL_TEST_MODE_LABEL } from "./emailTestMode.ts";
// questionsToAnswer(row): daftar pertanyaan formulir yang masih menunggu jawaban pengguna (dari percobaan agen terbaru).
import { questionsToAnswer } from "./formQuestions.ts";
// Tipe dua jalur yang sengaja tidak diantrekan ke agen: "manual" (lamar sendiri, mis. LinkedIn) dan "email_direct" (kirim lewat panel Email).
import type { NotQueuedRoute } from "./approveOutcome.ts";
// awaitingCodeState(row, now): apakah agen sedang menunggu kode keamanan dari email (lihat securityCode.ts).
import { awaitingCodeState } from "./securityCode.ts";
// approvalStatusLabel(status): teks Indonesia untuk status mentah; effectiveApprovalStatus(status, expiresAt, now):
// mengubah "pending" yang sudah lewat masa berlaku menjadi "expired" (kolom di database tidak berubah sendiri).
import { approvalStatusLabel, effectiveApprovalStatus } from "./statusLabels.ts";
// STATUS_TERM: kamus istilah status yang dipakai bersama di seluruh aplikasi (mis. "Menunggu giliran", "Sedang diproses"),
// supaya kata yang sama tidak ditulis ulang di banyak file.
import { STATUS_TERM } from "./statusVocabulary.ts";

/**
 * ApprovalTab: dua tab di halaman Persetujuan. "pending" = tab Menunggu, "history" = tab Riwayat.
 */
export type ApprovalTab = "pending" | "history";

/**
 * ApprovalStage: daftar tertutup semua "tahap" yang mungkin untuk sebuah kartu (union type: nilainya hanya salah satu dari teks
 * di bawah). Sebelas tahap pertama masuk tab Menunggu, lima sisanya tab Riwayat (dipisah oleh HISTORY_STAGES).
 * Arti singkat tiap tahap:
 *  review (menunggu persetujuan pengguna), checking (status agen belum terbaca/dimuat), not_started (menunggu giliran agen),
 *  fill_yourself (jalur manual), send_by_email (jalur email langsung), processing (agen atau email sedang bekerja),
 *  needs_action (butuh tindakan pengguna: kode, login, jawaban, izin), filled_not_sent (formulir terisi, berhenti sebelum kirim),
 *  unverified (sudah ditekan kirim tetapi belum terkonfirmasi), test_mode (email tidak dikirim karena mode uji),
 *  failed_retry (gagal tetapi masih bisa dicoba lagi), sent, rejected, expired, replaced (diganti persetujuan baru), closed.
 * Kalau diubah: menambah tahap baru berarti harus menambah kunci di STAGE_LABEL (TypeScript akan menolak bila lupa) dan
 * memutuskan tab-nya (masuk HISTORY_STAGES atau tidak).
 */
export type ApprovalStage =
  // tab Menunggu
  | "review"
  | "checking" // status agen belum terbaca atau sedang dimuat
  | "not_started" // sudah disetujui, menunggu giliran agen (belum mulai)
  | "fill_yourself" // hanya bisa dilamar sendiri (tidak diantrekan ke agen)
  | "send_by_email" // lowongan email langsung, dikirim lewat panel Email
  | "processing" // agen atau tugas email sedang bekerja
  | "needs_action" // perlu tindakan pengguna (kode, login, pertanyaan, atau izin)
  | "filled_not_sent" // formulir terisi tetapi belum dikirim
  | "unverified" // kirim belum terkonfirmasi
  | "test_mode" // email tidak dikirim karena mode uji
  | "failed_retry" // gagal, bisa dicoba lagi
  // tab Riwayat
  | "sent"
  | "rejected" // ditolak pengguna
  | "expired" // kedaluwarsa
  | "replaced" // digantikan persetujuan baru
  | "closed"; // ditutup pengguna

/**
 * ApprovalPlacement: hasil keputusan untuk satu kartu: tab (Menunggu atau Riwayat), tahap, dan label lencana. Dikembalikan
 * oleh placeApproval().
 */
export interface ApprovalPlacement {
  tab: ApprovalTab; // tab: "pending" (Menunggu) atau "history" (Riwayat)
  stage: ApprovalStage; // tahap rinci kartu
  /** Label singkat untuk lencana status kartu. */
  label: string;
}

/**
 * STAGE_LABEL: label bawaan untuk tiap tahap. `Record<ApprovalStage, string>` = objek yang WAJIB punya satu entri untuk setiap
 * tahap (TypeScript memberi galat bila ada tahap yang terlewat). Beberapa label diambil dari STATUS_TERM agar kata yang sama
 * dipakai konsisten di halaman lain. Dipakai oleh place() sebagai label bawaan, dan beberapa tempat menimpanya dengan label
 * khusus (mis. SENT_BY_USER_LABEL). Kalau diubah: teks label hanya tampilan; tes tests/statusActions.test.ts memeriksa beberapa di antaranya.
 */
export const STAGE_LABEL: Record<ApprovalStage, string> = {
  review: "Menunggu persetujuan", // label tahap review
  checking: "Status belum terbaca", // label tahap checking
  not_started: STATUS_TERM.waitingTurn, // istilah bersama untuk "menunggu giliran"
  fill_yourself: STATUS_TERM.fillYourself, // istilah bersama untuk "isi sendiri"
  send_by_email: STATUS_TERM.sendByEmail, // istilah bersama untuk "kirim lewat email"
  processing: STATUS_TERM.processing, // istilah bersama untuk "sedang diproses"
  needs_action: "Perlu tindakanmu", // label tahap needs_action
  filled_not_sent: "Terisi, belum terkirim", // label tahap filled_not_sent
  unverified: "Perlu dicek, kirim belum terkonfirmasi", // label tahap unverified
  test_mode: EMAIL_TEST_MODE_LABEL, // label mode uji dari emailTestMode.ts
  failed_retry: STATUS_TERM.retryable, // istilah bersama untuk "bisa dicoba lagi"
  sent: "Terkirim", // label tahap sent
  rejected: "Ditolak", // label tahap rejected
  expired: "Kedaluwarsa", // label tahap expired
  replaced: "Diganti persetujuan baru", // label tahap replaced
  closed: "Ditutup", // label tahap closed
};

// SENT_BY_USER_LABEL dipakai di placeApproval bila baris agen punya `confirmed_by === "user"` (pengguna menandai sendiri).
// Membedakan "terkirim menurut sistem" dan "terkirim menurut pengguna" penting untuk kejujuran data uji.
/** Terkirim menurut pernyataan pengguna (POST /mark-sent), bukan konfirmasi sistem. Data skripsi membedakannya. */
export const SENT_BY_USER_LABEL = "Terkirim (dikonfirmasi kamu)";

// FAILED_CLOSED_LABEL dan EXPIRED_NOT_SENT_LABEL sama-sama menunjuk STATUS_TERM.expiredNotSent (teks yang sama). Dua nama
// dipakai agar maksud di titik pemakaian jelas (gagal vs. tidak terkirim); isi tekstualnya identik.
/** Persetujuan yang gagal dan masa berlakunya habis: tidak bisa dicoba lagi, jadi ditutup (tahap expired). */
export const FAILED_CLOSED_LABEL = STATUS_TERM.expiredNotSent;
export const EXPIRED_NOT_SENT_LABEL = STATUS_TERM.expiredNotSent; // sama dengan FAILED_CLOSED_LABEL (STATUS_TERM.expiredNotSent)
/** Bacaan status agen yang pertama masih berjalan (UAT-055): bukan gagal baca, jadi bukan "Status belum terbaca". */
export const STATUS_LOADING_LABEL = "Memuat status...";
/** Masa berlaku habis dan status agen tidak terbaca: ditutup dari Menunggu, tetapi tidak diklaim "belum terkirim". */
export const EXPIRED_UNKNOWN_LABEL = "Masa berlaku habis, status belum terbaca";

// UNVERIFIED_AGE_OUT_MS = 3 * 24 * 60 * 60 * 1000 = 259.200.000 milidetik = 3 hari (3 hari x 24 jam x 60 menit x 60 detik x 1000 ms).
// Dipakai di placeApproval: selisih (sekarang - expires_at) harus LEBIH BESAR dari angka ini agar kartu "kirim belum terkonfirmasi"
// dipindah ke Riwayat. Kalau diubah: angka lebih kecil memindahkan kartu lebih cepat (bisa menutup kartu yang masih ingin dicek
// pengguna); angka lebih besar membiarkan kartu menumpuk lebih lama di Menunggu dan di banner Beranda.
// STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
/**
 * Kirim belum terkonfirmasi yang sudah lama (persetujuannya kedaluwarsa lebih dari 3 hari, bukan tepat 3 hari). Kartu seperti ini sengaja tidak langsung
 * ditutup saat kedaluwarsa (Hans, 26 November 2026: kartu Binance tetap di Menunggu dengan tiga tindakan, karena lamarannya mungkin
 * sudah terkirim dan pengguna yang memutuskan). Tetapi kartu yang tidak pernah diputuskan tidak boleh menumpuk selamanya sebagai
 * "perlu dicek" di Menunggu dan di banner Beranda (UAT-016: empat kartu Workable dan Lever dari 29 November masih di sana pada
 * 4 Desember). Sesudah batas ini kartu pindah ke Riwayat dengan tiga tindakan yang sama (Sudah terkirim, Belum terkirim ulangi,
 * Buka formulir lowongan, Tutup), tanpa teks "agen tidak mengirim apa pun": hasilnya tetap tidak pasti.
 */
export const UNVERIFIED_AGE_OUT_MS = 3 * 24 * 60 * 60 * 1000;
export const EXPIRED_UNVERIFIED_LABEL = "Kedaluwarsa, kirim belum terkonfirmasi"; // label untuk kedaluwarsa yang kirimnya belum terkonfirmasi

// HISTORY_STAGES: himpunan tahap yang masuk tab Riwayat. `ReadonlySet<ApprovalStage>` = Set yang tidak boleh diubah isinya
// dan hanya menerima nilai tahap yang sah. place() memakainya (`.has(stage)`): tahap di himpunan ini masuk "history",
// selain itu "pending". Kalau diubah: memasukkan "failed_retry" ke sini memindahkan kartu gagal ke Riwayat dan menyembunyikan
// tombol coba lagi dari tab Menunggu.
/** Tahap yang masuk tab Riwayat. Selain ini, persetujuan ada di tab Menunggu. */
const HISTORY_STAGES: ReadonlySet<ApprovalStage> = new Set(["sent", "rejected", "expired", "replaced", "closed"]);

// ApprovalPlacementInput: hanya dua kolom approval_requests yang dibaca file ini (status dan expires_at). Dengan tipe sekecil ini,
// placeApproval bisa dipanggil dari mana saja (mis. objek kartu apa pun yang punya dua properti itu).
/** Bagian persetujuan (approval_requests) yang dibutuhkan. */
export interface ApprovalPlacementInput {
  status?: string | null; // status persetujuan (kolom approval_requests.status)
  expires_at?: string | null; // batas waktu persetujuan (kolom approval_requests.expires_at)
}

// ApprovalPlacementContext: "bukti tambahan" di luar baris persetujuan. Semua properti opsional; yang tidak diisi dianggap tidak
// diketahui. Perhatikan beda `agentKnown` (apakah status agen sudah dibaca) dan `agent` (isi status agen).
/** Hasil kerja agen dan email untuk persetujuan itu, dibaca dari log dan antrean (services/emailApplyService.ts). */
export interface ApprovalPlacementContext {
  /** Percobaan agen terbaru (antrean apply atau log ekstensi). */
  agent?: AgentApplyRow | null;
  /** Ada log success untuk persetujuan ini (agen atau email sudah benar-benar mengirim). */
  sent?: boolean;
  /** Tugas email_apply terbaru. */
  emailJob?: EmailQueueRow | null;
  /** Tugas email selesai tetapi tidak mengirim karena pengiriman nyata dimatikan. */
  testMode?: boolean;
  /** false = status agen belum terbaca (belum dimuat, atau gagal). */
  agentKnown?: boolean;
  // STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
  /**
   * true = bacaan status agen yang pertama masih berjalan (belum kembali, belum gagal). Kartu berlabel "Memuat status..."
   * dan bukan "Status belum terbaca", yang hanya untuk bacaan yang gagal.
   */
  agentLoading?: boolean;
  // consentRequired: izin situs untuk Ekstensi Browser belum diberikan. Di placeApproval ini membuat kartu berstatus "Perlu tindakanmu".
  /** Pengguna masih harus mengizinkan Ekstensi Browser sebelum lamaran diantre. */
  consentRequired?: boolean;
  /**
   * Persetujuan ini sengaja tidak diantre ke agen atau ekstensi (backend: queued false). "manual" = lowongan hanya bisa
   * dilamar sendiri (LinkedIn), "email_direct" = dikirim lewat panel Email. Tanpa tugas apa pun, kartunya tidak boleh
   * berlabel "Menunggu giliran", karena tidak ada giliran yang ditunggu.
   */
  notQueued?: NotQueuedRoute | null;
  // now: waktu pembanding dalam milidetik (epoch). Bila tidak diisi, placeApproval memakai Date.now(). Dijadikan properti agar tes
  // bisa memberi waktu palsu dan agar satu daftar kartu dinilai dengan "sekarang" yang sama (lihat splitApprovalTabs).
  now?: number;
}

// APPROVAL_HISTORY_LIMIT = 50: banyaknya baris Riwayat yang diminta dari database, dibagi bersama oleh halaman Persetujuan dan
// banner Beranda. Kalau diubah: harus diubah di satu tempat ini saja; kedua pemakai ikut berubah.
/**
 * Jumlah persetujuan Riwayat yang dimuat. Halaman Persetujuan dan banner Beranda memakai angka yang sama: kalau tidak,
 * persetujuan di luar batas ikut atau tidak ikut terhitung, dan angka banner berbeda dari jumlah kartu Menunggu.
 */
export const APPROVAL_HISTORY_LIMIT = 50;

/**
 * Bagian hasil `loadEmailApplyData` (services/emailApplyService.ts) yang dibaca `placeApproval`. Bentuk struktural supaya
 * berkas ini tetap murni, tanpa Supabase.
 */
// Peta-peta di bawah berkunci id persetujuan (`Record<string, ...>` = objek seperti array asosiatif PHP: kunci teks -> nilai).
//  agent: id -> percobaan agen terbaru; used: himpunan id yang punya log success; jobs: id -> tugas email terbaru;
//  testMode: himpunan id yang email-nya tidak dikirim karena mode uji; notQueued: id -> jalur yang sengaja tidak diantre.
export interface PlacementSourceData {
  agent: Record<string, AgentApplyRow>; // peta id persetujuan ke baris status agen
  used: ReadonlySet<string>; // himpunan id persetujuan yang sudah punya log success (sudah terkirim)
  jobs: Record<string, EmailQueueRow>; // peta id persetujuan ke tugas email_apply terbaru
  testMode: ReadonlySet<string>; // himpunan id yang tugas emailnya tidak mengirim karena mode uji
  agentKnown: boolean; // true bila status agen sudah berhasil dibaca
  /** true = bacaan pertama masih berjalan (UAT-055). Boleh kosong: dibaca sebagai false. */
  agentLoading?: boolean;
  notQueued: Record<string, NotQueuedRoute>; // peta id persetujuan ke jalur yang tidak diantrekan ("manual" atau "email_direct")
}

// Fungsi panah yang mengembalikan data kosong. Dibuat sebagai fungsi (bukan objek tetap) agar tiap pemanggil mendapat objek, Set,
// dan peta BARU, bukan objek bersama yang bisa saling mengotori bila salah satu pemanggil mengubahnya.
/** Data kosong: status agen belum terbaca (agentKnown false), jadi tidak ada yang dianggap "tanpa tugas". */
export const emptyPlacementData = (): PlacementSourceData => ({ agent: {}, used: new Set(), jobs: {}, testMode: new Set(), agentKnown: false, notQueued: {} });

/**
 * Konteks penempatan satu persetujuan, dari data yang sama dengan yang dipakai halaman Persetujuan. Satu-satunya tempat
 * yang menerjemahkan data itu ke `ApprovalPlacementContext`, jadi halaman Persetujuan dan banner Beranda tidak bisa
 * berbeda pendapat tentang tab sebuah kartu. `local` adalah ingatan halaman Persetujuan saja (izin ekstensi dan jalur
 * tanpa antrean dari jawaban approve barusan); Beranda tidak punya dan memakai data lowongan.
 */
export function placementContextFromData(
  data: PlacementSourceData,
  id: string,
  local: { consentRequired?: boolean; notQueued?: NotQueuedRoute | null } = {},
): ApprovalPlacementContext {
  // Mengambil bagian milik satu persetujuan (id) dari peta-peta data. `data.used.has(id)` = apakah id ada di himpunan (true/false).
  // `=== true` memastikan hasilnya benar-benar boolean walau nilainya kosong atau undefined.
  // `??` berantai: pakai `local.notQueued` bila ada; kalau tidak, `data.notQueued[id]`; kalau tidak, null.
  return {
    agent: data.agent[id], // baris agen milik persetujuan ini (bisa undefined)
    sent: data.used.has(id), // true bila id ada di himpunan `used` (sudah ada log success)
    emailJob: data.jobs[id], // tugas email milik persetujuan ini
    testMode: data.testMode.has(id), // true bila email tidak terkirim karena mode uji
    agentKnown: data.agentKnown, // salinan penanda agentKnown
    agentLoading: data.agentLoading === true, // true hanya bila agentLoading persis true (undefined dibaca false)
    consentRequired: local.consentRequired === true, // true hanya bila consentRequired persis true
    notQueued: local.notQueued ?? data.notQueued[id] ?? null, // nilai lokal diutamakan, lalu nilai dari data, lalu null (`??` berantai)
  };
}

/**
 * place: pembuat hasil ApprovalPlacement (fungsi pembantu pribadi).
 * Parameter: stage (tahap), label (opsional; bila tidak diisi dipakai STAGE_LABEL[stage] lewat parameter bernilai bawaan yang
 * merujuk parameter sebelumnya). Nilai kembali: `{ tab, stage, label }`, dengan tab "history" bila tahapnya ada di HISTORY_STAGES,
 * selain itu "pending". Tanda kurung di sekitar `{ ... }` setelah `=>` membuat fungsi panah mengembalikan objek.
 * Efek samping: tidak ada. Kalau diubah: tab selalu ditentukan oleh tahap, bukan oleh label, jadi label khusus tidak memindahkan tab.
 */
const place = (stage: ApprovalStage, label: string = STAGE_LABEL[stage]): ApprovalPlacement => ({
  tab: HISTORY_STAGES.has(stage) ? "history" : "pending", // tahap yang ada di HISTORY_STAGES masuk "history", selain itu "pending"
  stage, // tahap (penulisan singkat `stage: stage`)
  label, // label tampilan
});

/**
 * isExpiredByTime: apakah masa berlaku (expires_at, teks tanggal ISO) sudah lewat dibanding `now` (milidetik)?
 * Kosong -> false. Date.parse menghasilkan NaN bila teks tidak sah, dan NaN lolos dari Number.isFinite sehingga hasilnya false
 * (tanggal rusak dianggap belum kedaluwarsa). `t <= now`: tepat pada batas dihitung sudah lewat. Efek samping: tidak ada.
 */
function isExpiredByTime(expiresAt: string | null | undefined, now: number): boolean {
  // Tanpa expiresAt dianggap belum kedaluwarsa.
  if (!expiresAt) return false;
  // Ubah teks tanggal menjadi milidetik.
  const t = Date.parse(expiresAt);
  // Kedaluwarsa bila tanggal valid dan sudah lewat (t kurang dari atau sama dengan now).
  return Number.isFinite(t) && t <= now;
}

// isEmailJobActive: tugas email masih antre ("pending") atau berjalan ("processing"). `job?.status` = aman bila job kosong.
const isEmailJobActive = (job: EmailQueueRow | null | undefined) => job?.status === "pending" || job?.status === "processing";

/**
 * Tempat dan label satu persetujuan.
 *
 * approval_requests.status:
 *   pending, belum lewat expires_at -> Menunggu, "Menunggu persetujuan"
 *   pending, lewat expires_at       -> Riwayat, "Kedaluwarsa"
 *   rejected                        -> Riwayat, "Ditolak"
 *   expired                         -> Riwayat, "Kedaluwarsa"
 *   approved                        -> tergantung hasil kerja agen dan email, urutan pemeriksaan:
 *     1. ada log success                                       -> Riwayat, "Terkirim"
 *     2. klaim kirim dilepas atau pengguna memilih "Belum terkirim, ulangi" (persetujuan baru sudah dibuat)
 *                                                               -> Riwayat, "Diganti persetujuan baru"
 *        pengguna memilih "Tutup"                               -> Riwayat, "Ditutup"
 *     3. status agen belum terbaca                              -> Menunggu, "Status belum terbaca";
 *        masa berlaku sudah habis                               -> Riwayat, "Masa berlaku habis, status belum terbaca"
 *     3b. masa berlaku habis, agen tidak bekerja, kirim sudah  -> Riwayat, "Kedaluwarsa, belum terkirim"
 *         terkonfirmasi atau tidak ada percobaan terbuka (pertanyaan tertunda ikut ditutup)
 *     4. menunggu kode, login, jawaban, atau izin               -> Menunggu, "Perlu tindakanmu"
 *     5. tugas agen atau email masih antre atau berjalan        -> Menunggu, "Sedang diproses"
 *     6. kirim belum terkonfirmasi atau klaim terkunci          -> Menunggu, "Perlu dicek, kirim belum terkonfirmasi";
 *        log submit_unverified dan masa berlaku habis > 3 hari     -> Riwayat, "Kedaluwarsa, kirim belum terkonfirmasi" (tiga tindakan tetap)
 *     7. agen berhenti dan butuh tindakan (login, CAPTCHA, isian wajib kosong, dilewati, dan sejenisnya)
 *                                                               -> Menunggu, "Perlu tindakanmu"
 *     8. email tidak terkirim karena mode uji                   -> Menunggu, "Belum dikirim (mode uji)"
 *     9. formulir terisi, berhenti sebelum kirim                -> Menunggu, "Terisi, belum terkirim"
 *    10. tugas agen atau email gagal, masa berlaku masih ada    -> Menunggu, "Gagal, bisa dicoba lagi"
 *        tugas gagal, masa berlaku habis (tidak bisa dicoba)    -> Riwayat, "Gagal, masa berlaku habis"
 *    11. belum ada tugas, tidak diantre (LinkedIn atau email)   -> Menunggu, "Perlu diisi sendiri" atau "Kirim lewat panel Email";
 *        masa berlaku habis                                     -> Riwayat, "Kedaluwarsa, belum terkirim"
 *    12. belum ada tugas agen                                   -> Menunggu, "Menunggu giliran"
 *   status lain yang tidak dikenal                              -> Riwayat, label statusnya
 */
export function placeApproval(approval: ApprovalPlacementInput | null | undefined, ctx: ApprovalPlacementContext = {}): ApprovalPlacement {
  // Waktu acuan: dari konteks (dipakai tes) atau jam sekarang.
  const now = ctx.now ?? Date.now();
  // Status efektif: status di database, tetapi status yang masih berlaku dan sudah lewat expires_at dianggap "expired" (effectiveApprovalStatus di statusLabels.ts).
  const status = effectiveApprovalStatus(String(approval?.status ?? ""), approval?.expires_at, now);
  // Urutan `if` di fungsi ini penting: aturan pertama yang cocok menentukan hasil. Masih menunggu keputusan pengguna: tahap review.
  if (status === "pending") return place("review");
  // Ditolak pengguna: Riwayat.
  if (status === "rejected") return place("rejected");
  // Kedaluwarsa: Riwayat.
  if (status === "expired") return place("expired");
  // Status lain yang bukan "approved" (tidak dikenal): Riwayat sebagai expired dengan label statusnya.
  if (status !== "approved") return place("expired", approvalStatusLabel(status));

  // Mulai di sini persetujuan sudah disetujui. Ambil baris agen terbaru (atau null).
  const row = ctx.agent ?? null;
  // Terjemahkan baris agen menjadi pandangan siap tampil: tone (sent, failed, ready, manual, unverified) dan alasan menunggu.
  const view = describeAgentApply(row, now);

  // Terkirim bila ada log success atau tone "sent"; labelnya khusus bila pengguna sendiri yang mengonfirmasi.
  if (ctx.sent === true || view.tone === "sent") return place("sent", row?.confirmed_by === "user" ? SENT_BY_USER_LABEL : STAGE_LABEL.sent);
  // Pernyataan pengguna ("Belum terkirim, ulangi" atau "Tutup") menutup persetujuan ini, juga bila agen sempat mencatat
  // kirim yang belum terkonfirmasi. Hanya log success yang lebih kuat (cabang di atas).
  if (row?.claim_state === "abandoned") return place("replaced");
  // Pengguna menutup kartu ini: tahap closed.
  if (row?.claim_state === "closed") return place("closed");
  // Status agen belum terbaca dan belum ada baris agen:
  if (ctx.agentKnown === false && !row) {
    // Persetujuan yang masa berlakunya sudah habis tidak bisa dijawab, diunggah, atau dilanjutkan lagi, jadi status
    // agen yang tidak terbaca tidak boleh menahannya di Menunggu (uji E2E production 26 November 2026: tab Menunggu
    // menunjukkan 18 sementara Beranda menghitung 2 tindakan, sebagian besar kartu kedaluwarsa berlabel
    // "Status belum terbaca"). Labelnya tidak menyebut "belum terkirim": tanpa status agen, belum pasti lamarannya tidak terkirim.
    if (isExpiredByTime(approval?.expires_at, now)) return place("expired", EXPIRED_UNKNOWN_LABEL);
    // STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
    return ctx.agentLoading === true ? place("checking", STATUS_LOADING_LABEL) : place("checking");
  }

  // Masa berlaku habis dan agen tidak sedang bekerja: tidak ada lagi yang bisa dijawab, diunggah, atau dilanjutkan di
  // ekstensi, jadi kartu pindah ke Riwayat walau masih ada pertanyaan tertunda (Hans, 26 November 2026: kartu Dealls
  // lama masih berlabel "Perlu tindakanmu" dan menanyakan kolom). Tugas yang masih berjalan dan kirim yang belum
  // terkonfirmasi tetap di Menunggu. Tanpa tugas apa pun, persetujuan yang tidak diantre (LinkedIn, email langsung)
  // juga ditutup saat masa berlakunya habis, karena tidak ada percobaan agen yang akan datang dan tidak ada tombol
  // untuk menandainya terkirim.
  const idleNotQueued = !!ctx.notQueued && !ctx.emailJob && ctx.testMode !== true;
  // Tanpa tugas agen sama sekali (status agen terbaca dan kosong) juga ditutup saat masa berlakunya habis: tidak ada
  // giliran yang ditunggu. Hasil kirimnya tidak diketahui, jadi kartu di Riwayat memberi tiga tindakan.
  const noTaskAtAll = !row && ctx.agentKnown === true && !ctx.emailJob && ctx.testMode !== true;
  // Tutup sebagai kedaluwarsa bila semua syarat di bawah benar.
  if (
    (row || idleNotQueued || noTaskAtAll) && // ada baris agen, atau memang tidak diantrekan, atau memang tidak ada tugas
    isExpiredByTime(approval?.expires_at, now) && // masa berlaku sudah lewat
    view.tone !== "unverified" && // kirim belum terkonfirmasi tidak ikut ditutup di sini
    !isAgentApplyBusy(row, now) && // agen tidak sedang sibuk
    !isEmailJobActive(ctx.emailJob) // tugas email tidak sedang aktif
  ) {
    // Gagal: label "ditutup karena gagal"; selain itu label "kedaluwarsa tidak terkirim" (keduanya menunjuk STATUS_TERM.expiredNotSent).
    return view.tone === "failed" || ctx.emailJob?.status === "failed" ? place("expired", FAILED_CLOSED_LABEL) : place("expired", EXPIRED_NOT_SENT_LABEL);
  }

  // STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
  // Kirim belum terkonfirmasi yang persetujuannya sudah kedaluwarsa lebih dari UNVERIFIED_AGE_OUT_MS: pindah ke Riwayat, tindakan tetap.
  // Klaim terkunci (locked_stuck) punya jalan pulih sendiri di LockedClaimBanner dan tidak ikut.
  const expiresMs = approval?.expires_at ? Date.parse(approval.expires_at) : NaN;
  // Kirim belum terkonfirmasi yang sudah lama ditutup sebagai kedaluwarsa bila semua syarat benar.
  if (
    row?.log_status === "submit_unverified" && // log terakhir submit_unverified
    view.tone === "unverified" && // dan tone unverified
    row.claim_state !== "locked_stuck" && // dan tidak terkunci macet (locked_stuck)
    Number.isFinite(expiresMs) && // dan tanggal kedaluwarsa valid
    now - expiresMs > UNVERIFIED_AGE_OUT_MS && // dan sudah lewat lebih dari UNVERIFIED_AGE_OUT_MS (3 hari) sejak batas waktu
    !isAgentApplyBusy(row, now) && // dan agen tidak sibuk
    !isEmailJobActive(ctx.emailJob) // dan tugas email tidak aktif
  ) {
    // Tutup dengan label "Kedaluwarsa, kirim belum terkonfirmasi".
    return place("expired", EXPIRED_UNVERIFIED_LABEL);
  }

  // waitingForUser: true bila ada alasan yang membutuhkan pengguna.
  const waitingForUser =
    ctx.consentRequired === true || // izin situs untuk ekstensi belum diberikan
    awaitingCodeState(row, now).waiting || // atau agen menunggu kode keamanan
    awaitingLoginState(row, now).waiting || // atau agen menunggu login
    questionsToAnswer(row).length > 0 || // atau ada pertanyaan formulir yang belum dijawab
    // Tugas ekstensi tanpa denyut lebih dari 5 menit: bukan "Sedang diproses", pengguna perlu bertindak (isExtensionJobStale).
    isExtensionJobStale(row, now) ||
    !!view.waitReason; // atau pandangan agen punya alasan menunggu (waitReason)
  // Butuh pengguna: tahap needs_action.
  if (waitingForUser) return place("needs_action");
  // Agen atau email masih bekerja: tahap processing.
  if (isAgentApplyActive(row) || isEmailJobActive(ctx.emailJob)) return place("processing");
  // Kirim belum terkonfirmasi: tahap unverified.
  if (view.tone === "unverified") return place("unverified");
  // Tone manual: needs_action.
  if (view.tone === "manual") return place("needs_action");
  // Email tidak dikirim karena mode uji: test_mode.
  if (ctx.testMode === true) return place("test_mode");
  // Formulir terisi, belum dikirim: filled_not_sent.
  if (view.tone === "ready") return place("filled_not_sent");
  // Agen atau email gagal:
  if (view.tone === "failed" || ctx.emailJob?.status === "failed") {
    // Sudah lewat masa berlaku: ditutup sebagai kedaluwarsa; kalau belum: bisa dicoba lagi (failed_retry).
    return isExpiredByTime(approval?.expires_at, now) ? place("expired", FAILED_CLOSED_LABEL) : place("failed_retry");
  }
  // Jalur manual (LinkedIn dan sejenisnya): fill_yourself.
  if (ctx.notQueued === "manual") return place("fill_yourself");
  // Lowongan email langsung: send_by_email.
  if (ctx.notQueued === "email_direct") return place("send_by_email");
  // Tidak ada tanda lain: belum mulai (menunggu giliran agen).
  return place("not_started");
}

/** Kartu Riwayat "Kedaluwarsa, kirim belum terkonfirmasi": hasil kirimnya tidak pasti, jadi bukan kartu "agen tidak mengirim apa pun". */
export function isAgedUnverified(placement: ApprovalPlacement, row: { log_status?: string | null } | null | undefined): boolean {
  // True hanya untuk tahap expired berlabel EXPIRED_UNVERIFIED_LABEL dengan log submit_unverified.
  return placement.stage === "expired" && placement.label === EXPIRED_UNVERIFIED_LABEL && row?.log_status === "submit_unverified";
}

// Satu persetujuan beserta penempatannya (generic T = tipe item apa pun).
export interface PlacedApproval<T> {
  item: T; // data asli persetujuan
  placement: ApprovalPlacement; // hasil placeApproval untuk item itu
}

// Hasil pembagian ke dua tab.
export interface ApprovalTabs<T> {
  pending: PlacedApproval<T>[]; // kartu tab Menunggu (review dulu, lalu sisanya)
  history: PlacedApproval<T>[]; // kartu tab Riwayat
}

// Rincian jumlah isi tab Menunggu.
export interface PendingBreakdown {
  /** Menunggu keputusanmu: belum disetujui atau ditolak, dan belum kedaluwarsa. Sama dengan hitungan Beranda. */
  review: number;
  /** Sudah disetujui, tetapi belum selesai (antre, diproses, perlu tindakanmu, terisi belum terkirim, dan sejenisnya). */
  inProgress: number;
  total: number; // jumlah semua kartu di tab Menunggu
}

/** Rincian isi tab Menunggu, supaya angkanya bisa dibandingkan dengan hitungan "tindakan" di Beranda. */
export function pendingBreakdown<T>(tabs: ApprovalTabs<T>): PendingBreakdown {
  // Hitung kartu yang tahapnya review (menunggu keputusan).
  const review = tabs.pending.filter((p) => p.placement.stage === "review").length;
  // Sisanya (total dikurangi review) = kartu disetujui yang masih berjalan.
  return { review, inProgress: tabs.pending.length - review, total: tabs.pending.length };
}

/**
 * Bagi daftar persetujuan ke dua tab. Urutan masukan dipertahankan di dalam tiap tab, kecuali di Menunggu:
 * persetujuan yang masih menunggu keputusan pengguna (review) diletakkan di atas yang sudah disetujui.
 */
export function splitApprovalTabs<T extends ApprovalPlacementInput>(
  items: readonly T[], // daftar persetujuan
  contextFor: (item: T) => ApprovalPlacementContext, // fungsi pengambil konteks (bukti agen dan email) untuk tiap item
  now: number = Date.now(), // waktu acuan; bawaannya jam sekarang
): ApprovalTabs<T> { // hasil dua tab
  // Kartu review: menunggu keputusan, ditaruh paling atas.
  const review: PlacedApproval<T>[] = [];
  // Kartu Menunggu lainnya (sudah disetujui, sedang berjalan).
  const rest: PlacedApproval<T>[] = [];
  // Kartu Riwayat.
  const history: PlacedApproval<T>[] = [];
  // Untuk tiap item:
  for (const item of items) {
    // Tentukan penempatan memakai konteks item ditambah waktu acuan (spread objek).
    const placement = placeApproval(item, { ...contextFor(item), now });
    // Bungkus item bersama penempatannya.
    const entry = { item, placement };
    // Tab Riwayat: ke history.
    if (placement.tab === "history") history.push(entry);
    // Tahap review: ke review.
    else if (placement.stage === "review") review.push(entry);
    // Selain itu: ke rest.
    else rest.push(entry);
  }
  // Tab Menunggu = review dulu lalu sisanya (spread); Riwayat terpisah.
  return { pending: [...review, ...rest], history };
}

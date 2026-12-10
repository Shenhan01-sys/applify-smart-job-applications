/**
 * ============================================================================
 * manualSubmit.ts : jalan keluar "kirim sendiri" saat agen berhenti sebelum tombol kirim
 * ============================================================================
 *
 * PERAN FILE
 * Kadang agen (worker atau ekstensi) sudah mengisi formulir lowongan tetapi berhenti SEBELUM menekan tombol kirim
 * (log berstatus "ready"). Sesi browser agen ada di server, jadi pengguna tidak bisa menekan kirim di sana. File ini
 * menjawab dua pertanyaan untuk layar: (1) apakah kasusnya perlu panel "Kirim sendiri di situs lowongan", dan
 * jenisnya apa (`manualSubmitState`); (2) bagaimana menyiapkan bahan yang bisa disalin pengguna: daftar isian yang
 * diisi agen dan cover letter (`copyableFields`, `cleanCoverLetter`, `copyText`). Ada juga `safeJobUrl` (penyaring
 * tautan aman) dan `manualSentRow` (baris status untuk lamaran yang ditandai terkirim oleh pengguna).
 * Semua fungsi murni tanpa React dan tanpa Supabase, dan data dari database tidak dipercaya (bentuk rusak diabaikan).
 *
 * POSISI DI ALUR APPLIFY
 * Alurnya: persetujuan disetujui -> worker mengisi formulir -> berhenti sebelum kirim (log "ready") -> halaman
 * Persetujuan memanggil `manualSubmitState(row)` untuk memutuskan menampilkan panel kirim sendiri.
 * - Pemakai di komponen: src/components/AgentManualSubmit.tsx (panel; memakai hampir semua fungsi salin),
 *   src/components/AgentApplyStatus.tsx, src/components/OutcomeActions.tsx, NotQueuedNotice.tsx, AgentNextSteps.tsx.
 * - Pemakai di lib/halaman/service: src/lib/outcomeActions.ts (`manualSubmitState`, `safeJobUrl`),
 *   src/lib/agentApplyStatus.ts (`safeJobUrl`), src/routes/applications.tsx, src/routes/green-career.tsx,
 *   src/services/emailApplyService.ts (`manualSentRow`), src/services/manualSubmitService.ts (`cleanCoverLetter`).
 * - Memanggil: agentEvidence.ts, agentApplyStatus.ts, formQuestions.ts, securityCode.ts (lihat komentar impor).
 * - Tes: tests/manualSubmit.test.ts (juga memeriksa isi file ini sebagai teks; lihat catatan di bawah).
 *
 * ANALOGI LARAVEL / MYSQL
 * `manualSubmitState` mirip method `Policy` atau accessor di model yang menjawab "boleh atau perlu tampilkan apa"
 * berdasarkan beberapa kolom status (log_status, reason, submit_blocked). `copyText` setara helper JavaScript yang
 * memanggil `navigator.clipboard`, tidak ada padanan langsung di Laravel karena ini berjalan di browser pengguna.
 *
 * DAFTAR ISI
 * - ManualSubmitKind / ManualSubmitState : jenis kasus dan bentuk hasil `manualSubmitState`.
 * - MANUAL_*_TEXT, *_LABEL, *_TEXT       : kumpulan teks tampilan (bahasa Indonesia) untuk panel.
 * - OTHER_FLOW_BLOCKS                    : alasan blokir yang punya alur tampilan sendiri.
 * - manualSubmitState                    : fungsi utama penentu panel kirim sendiri.
 * - isManualSent / manualSentRow         : status "ditandai terkirim oleh pengguna".
 * - safeJobUrl                           : hanya tautan http(s) yang dipakai.
 * - KIND_LABEL / CopyableField / copyableFields : daftar isian yang bisa disalin satu per satu.
 * - cleanCoverLetter                     : cover letter bersih atau null.
 * - CopyResult / ClipboardHost / copyText: menyalin ke papan klip dengan galat yang jujur.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa agen berhenti sebelum kirim dan bukan langsung menekan kirim?"
 *    Jawab: penyebab paling sering `submit_blocked = "not_allowed"`: situs lowongan belum masuk daftar kirim otomatis
 *    di server, atau `ALLOW_REAL_SUBMIT` mati. Lamaran tidak boleh terkirim tanpa izin yang jelas (human-in-the-loop).
 * 2. "Kenapa `canRerun` hanya true untuk not_allowed dan page_mismatch?"
 *    Jawab: daftar situs yang diizinkan dan alamat lowongan bisa berubah di server, jadi mencoba ulang masuk akal.
 *    Isian wajib yang kosong tidak berubah dengan sendirinya, jadi mencoba ulang percuma.
 * 3. "Kenapa `copyText` mengembalikan objek `{ ok, error }`, bukan melempar error?"
 *    Jawab: peramban bisa menolak izin papan klip. Hasil bertipe union memaksa pemanggil menangani kegagalan dan
 *    menampilkan pesan jujur, sementara teks tetap bisa dipilih dan disalin manual.
 * 4. "File ini dan agentApplyStatus.ts saling mengimpor. Apakah itu masalah?"
 *    Jawab: itu impor melingkar (circular import). Aman karena kedua file hanya memakai fungsi satu sama lain DI DALAM
 *    badan fungsi (dipanggil sesudah semua modul selesai dimuat), bukan saat modul pertama kali dievaluasi.
 *
 * CATATAN UNTUK PENGEDIT: tests/manualSubmit.test.ts membaca file ini sebagai teks dan memastikan kata-kata lama
 * (tombol penandaan umum yang sudah dihapus) tidak muncul lagi. Jangan menulis kata-kata itu di komentar.
 */

// Dari agentEvidence.ts: `fieldValueText` (nilai satu isian untuk ditampilkan) dan tiga tipe. Awalan `type` pada
// impor berarti hanya tipe (hilang saat dikompilasi). AgentFilledField = satu isian yang diisi agen,
// AgentLogFacts = fakta terstruktur dari satu log, FilledFieldKind = jenis isian (text/select/check/upload).
import { fieldValueText, type AgentFilledField, type AgentLogFacts, type FilledFieldKind } from "./agentEvidence.ts";
// Dari agentApplyStatus.ts: `isAgentApplyActive` (apakah tugas agen masih berjalan) dan tipe `AgentApplyRow`
// (satu baris status agen per persetujuan, dirakit oleh agentApplyRows.ts). Ada impor melingkar dengan file itu
// (agentApplyStatus.ts mengimpor `safeJobUrl` dari sini); aman karena hanya dipakai di dalam fungsi.
import { isAgentApplyActive, type AgentApplyRow } from "./agentApplyStatus.ts";
// Dari formQuestions.ts: `questionsToAnswer` menghitung pertanyaan wajib yang masih perlu dijawab pengguna.
import { questionsToAnswer } from "./formQuestions.ts";
// Dari securityCode.ts: `isCodeTimeout` benar bila agen berhenti karena kode keamanan email tidak masuk atau ditolak.
import { isCodeTimeout } from "./securityCode.ts";

/**
 * Jalan keluar saat agen berhenti sebelum tombol kirim (log apply berstatus "ready").
 *
 * Penyebab paling sering: `details.submit_blocked` = "not_allowed", yaitu situs lowongan belum masuk daftar
 * kirim otomatis di server, atau ALLOW_REAL_SUBMIT mati. Sesi browser agen ada di server dan tidak bisa dijangkau
 * pengguna, jadi pengguna tidak bisa menekan kirim di sana. Layar memberi dua hal: buka formulir lowongan di tab
 * baru, dan salin isian serta cover letter yang disiapkan agen. Tombol "Coba kirim otomatis lagi" memakai endpoint
 * rerun yang sudah ada. Pernyataan pengguna ("Sudah terkirim", "Belum terkirim, ulangi", "Tutup") hanya ada untuk
 * hasil kirim yang tidak pasti dan lewat backend (lib/outcomeActions.ts); status Terkirim dari pernyataan itu selalu
 * ditandai konfirmasi pengguna, bukan konfirmasi sistem.
 *
 * Fungsi murni tanpa React dan tanpa Supabase, supaya bisa dites dengan `node --test`. Masukan dari database
 * tidak dipercaya: bentuk yang rusak diabaikan dan tidak pernah melempar galat.
 */

/**
 * Jenis alasan agen berhenti sebelum kirim. Ini "string literal union": variabel bertipe ini hanya boleh bernilai
 * salah satu dari empat teks di bawah (kompiler menolak nilai lain), mirip enum di PHP 8.1.
 * - not_allowed        : situs lowongan belum diizinkan kirim otomatis.
 * - required_remaining : masih ada isian wajib yang kosong.
 * - page_mismatch      : halaman lowongan berpindah ke situs lain sebelum kirim.
 * - other              : alasan lain; agen berhenti sebelum tombol kirim.
 */
export type ManualSubmitKind = "not_allowed" | "required_remaining" | "page_mismatch" | "other";

/**
 * Hasil `manualSubmitState` bila panel kirim sendiri perlu tampil: jenis kasus, teks penjelasan, dan apakah tombol
 * "Coba kirim otomatis lagi" masuk akal.
 */
export interface ManualSubmitState {
  kind: ManualSubmitKind; // jenis alasan agen berhenti
  /** Penjelasan singkat dan jujur untuk pengguna. Selalu menyebut bahwa lamaran belum terkirim. */
  text: string;
  /** "Coba kirim otomatis lagi" hanya masuk akal bila situs belum diizinkan: ia bisa berubah, isian wajib tidak. */
  canRerun: boolean;
}

/** Judul panel kirim sendiri. Hanya teks tampilan. */
export const MANUAL_HEADING = "Kirim sendiri di situs lowongan";

// Empat teks penjelasan, satu per `ManualSubmitKind`. Semuanya sengaja menyebut "Lamaran belum terkirim" supaya
// pengguna tidak mengira lamarannya sudah sampai. Kalau diubah: hanya tampilan; tes mengecek kata "belum terkirim".
export const MANUAL_NOT_ALLOWED_TEXT =
  "Situs lowongan ini belum didukung untuk kirim otomatis, jadi agen berhenti sebelum tombol kirim. Lamaran belum terkirim."; // isi teks: situs belum didukung kirim otomatis
export const MANUAL_REQUIRED_REMAINING_TEXT =
  "Agen berhenti karena masih ada isian wajib yang kosong. Lamaran belum terkirim. Kamu bisa melengkapinya dan mengirimnya sendiri di situs lowongan."; // isi teks: ada isian wajib kosong
export const MANUAL_PAGE_MISMATCH_TEXT =
  "Halaman lowongan berpindah ke situs lain sebelum tombol kirim, jadi agen berhenti demi keamanan. Lamaran belum terkirim."; // isi teks: halaman pindah ke situs lain
export const MANUAL_OTHER_TEXT = "Agen berhenti sebelum tombol kirim. Lamaran belum terkirim."; // isi teks: alasan lain
// Teks langkah dan tombol di panel kirim sendiri: langkah singkat, label tombol buka formulir, dan pesan bila
// alamat lowongan tidak tersimpan. Hanya tampilan.
export const MANUAL_STEPS_TEXT = "Buka formulirnya, lalu tempel isian dan cover letter dari agen bila kamu ingin mengirimnya sendiri.";

export const OPEN_FORM_LABEL = "Buka formulir lowongan"; // label tombol buka formulir
export const NO_JOB_URL_TEXT = "Alamat lowongan tidak tersimpan. Buka lowongannya dari halaman Lowongan."; // teks bila alamat lowongan tidak tersimpan

// Teks tombol salin dan status penyalinan, serta pesan saat cover letter sedang dimuat atau tidak bisa dimuat.
// `COPY_UNAVAILABLE_TEXT` dipakai `copyText` bila peramban tidak punya Clipboard API atau menolak izin.
export const COPY_PANEL_LABEL = "Salin isian agen";
export const COPY_LETTER_LABEL = "Salin cover letter"; // label tombol salin cover letter
export const COPIED_TEXT = "Tersalin"; // teks setelah berhasil menyalin
export const COPY_UNAVAILABLE_TEXT =
  "Peramban ini tidak mengizinkan menyalin otomatis. Pilih teksnya dengan kursor, lalu salin sendiri."; // isi teks: peramban menolak salin otomatis
export const LETTER_LOADING_TEXT = "Memuat surat lamaran..."; // teks saat surat dimuat
export const LETTER_UNAVAILABLE_TEXT = "Cover letter yang disetujui belum bisa dimuat."; // teks bila surat tidak bisa dimuat

// Teks tombol "Coba kirim otomatis lagi": label normal, label saat berjalan, dan catatan sesudah diklik.
// Tombolnya memakai endpoint rerun yang sudah ada di backend (bukan endpoint baru).
export const RERUN_LABEL = "Coba kirim otomatis lagi";
export const RERUN_BUSY_LABEL = "Menjalankan agen..."; // label saat agen berjalan
export const RERUN_NOTE_TEXT =
  "Agen berjalan lagi. Bila situs ini masih belum diizinkan, agen akan berhenti lagi sebelum tombol kirim."; // isi teks: catatan setelah agen dijalankan ulang

/**
 * Daftar nilai `submit_blocked` yang tidak ditangani panel ini karena punya tampilan sendiri di tempat lain (atau
 * memang tidak ada isiannya). `ReadonlySet<string>`: himpunan baca-saja berisi teks; dicek lewat `.has(...)`.
 * - prior_unverified : kirim sebelumnya belum terkonfirmasi (kartu "Perlu dicek").
 * - already_claimed / claim_failed : urusan penguncian klaim pengiriman.
 * - nothing_filled   : agen tidak mengisi apa pun, jadi tidak ada isian untuk disalin.
 * Kalau diubah: menghapus anggota membuat panel kirim sendiri ikut tampil di kasus itu dan bertabrakan dengan kartu lain.
 */
/** submit_blocked yang punya alur sendiri (kode keamanan, kirim sebelumnya belum terkonfirmasi, klaim) atau tidak ada isiannya. */
const OTHER_FLOW_BLOCKS: ReadonlySet<string> = new Set(["prior_unverified", "already_claimed", "claim_failed", "nothing_filled"]);

/**
 * Fungsi penentu: perlukah panel "Kirim sendiri di situs lowongan" tampil, dan jenisnya apa?
 *
 * Parameter: `row` satu `AgentApplyRow` (baris status agen per persetujuan) atau null/undefined.
 * Nilai kembali: `ManualSubmitState` bila panel perlu tampil, atau `null` bila tidak.
 * Langkah kerja (urutan syarat penting, dipakai sebagai "gerbang" dari yang paling umum):
 * 1. Tidak ada baris, atau lamaran sudah ditandai terkirim manual (`row.manual === true`) -> null.
 * 2. Tentukan dua kasus `incomplete` yang juga dianggap perlu panel: `pageMismatch` (halaman berpindah) dan
 *    `notAllowedEarly` (diblokir not_allowed sebelum isian terisi).
 * 3. Bila log BUKAN "ready" dan bukan kedua kasus tadi -> null.
 * 4. Agen masih bekerja (`isAgentApplyActive`) -> null.
 * 5. Status tugas ada dan bukan "completed" (gagal atau dilewati) -> null; tugas itu punya penjelasan sendiri.
 * 6. Masih ada pertanyaan untuk dijawab (`questionsToAnswer`), atau berhenti karena kode keamanan
 *    (`isCodeTimeout`), atau `submit_blocked` termasuk `OTHER_FLOW_BLOCKS` -> null (alur lain lebih tepat).
 * 7. Pilih hasil: page_mismatch (canRerun true), not_allowed (canRerun true), required_remaining (canRerun false),
 *    selain itu "other" (canRerun false).
 * Efek samping: tidak ada. Tidak pernah melempar error untuk data rusak.
 * Kalau diubah: urutan syarat bukan sekadar gaya. Contoh: bila langkah 4 dipindah ke bawah pemeriksaan lain, panel
 * bisa muncul saat agen sebenarnya masih mengisi formulir. Bila `canRerun` untuk required_remaining diganti true,
 * pengguna ditawari "coba lagi" yang pasti gagal karena isian wajibnya tetap kosong.
 */
/**
 * Apakah percobaan terbaru (log "ready") berhenti sebelum kirim dan pengguna perlu jalan keluar? null bila tidak:
 * log bukan "ready", agen masih bekerja, ini sudah ditandai terkirim, atau ada alur lain yang lebih tepat
 * (pertanyaan untuk dijawab, kode keamanan, kode tidak dimasukkan, kirim sebelumnya belum terkonfirmasi, klaim).
 */
export function manualSubmitState(row: AgentApplyRow | null | undefined): ManualSubmitState | null {
  if (!row || row.manual === true) return null; // tidak ada baris atau sudah kirim manual: tanpa panel
  // Log "incomplete" page_mismatch (25 November 2026, Datadog): halaman berpindah sebelum kirim. Alamat lowongan bisa
  // diperbaiki di server, jadi pengguna perlu tombol coba lagi; sebelumnya kartu hanya berkata "coba ajukan lagi".
  const pageMismatch = row.log_status === "incomplete" && row.reason === "page_mismatch";
  // Log "incomplete" dengan submit_blocked not_allowed (contoh: iframe dari host yang belum diizinkan, sebelum isian
  // terisi). Daftar izin di server bisa berubah, jadi tombol coba lagi tetap ditawarkan.
  const notAllowedEarly = row.log_status === "incomplete" && row.submit_blocked === "not_allowed";
  // Gerbang 3 (lihat daftar langkah di atas): hanya log "ready" yang normal; dua kasus `incomplete` di atas ikut lolos.
  if (row.log_status !== "ready" && !pageMismatch && !notAllowedEarly) return null;
  // Gerbang 4: agen masih bekerja (pending/processing, menunggu kode, menunggu login) -> belum saatnya kirim sendiri.
  if (isAgentApplyActive(row)) return null;
  // Tugas yang gagal atau dilewati setelah log itu punya penjelasan sendiri. Fakta tanpa status tugas (jendela detail) lolos.
  if (row.status && row.status !== "completed") return null;
  // Gerbang 6: pertanyaan yang masih menunggu jawaban pengguna punya formulir sendiri di kartu.
  if (questionsToAnswer(row).length > 0) return null;
  if (isCodeTimeout(row)) return null; // kode keamanan kedaluwarsa: ditangani panel lain
  // `?? null`: `submit_blocked` bisa undefined; diseragamkan jadi null supaya pembandingan di bawah sederhana.
  const blocked = row.submit_blocked ?? null;
  if (blocked !== null && OTHER_FLOW_BLOCKS.has(blocked)) return null; // penyebab lain punya alur sendiri: tanpa panel
  // Gerbang 7: pilih jenis hasilnya. page_mismatch dicek paling awal karena kasus itu juga `incomplete`, bukan "ready".
  if (pageMismatch) return { kind: "page_mismatch", text: MANUAL_PAGE_MISMATCH_TEXT, canRerun: true };
  if (blocked === "not_allowed") return { kind: "not_allowed", text: MANUAL_NOT_ALLOWED_TEXT, canRerun: true }; // situs belum didukung: boleh dijalankan ulang
  if (blocked === "required_remaining") return { kind: "required_remaining", text: MANUAL_REQUIRED_REMAINING_TEXT, canRerun: false }; // isian wajib kosong: tidak boleh ulang
  return { kind: "other", text: MANUAL_OTHER_TEXT, canRerun: false }; // alasan lain: tanpa ulang
}

/**
 * Apakah fakta log ini berarti "lamaran ditandai terkirim oleh pengguna sendiri"?
 * Parameter: `row` fakta log (`AgentLogFacts`, juga cocok dengan `AgentApplyRow`) atau null. Kembali: boolean.
 * `!!row &&` memastikan hasilnya true/false murni (bukan null). Kalau diubah: bila `manual === true` dilepas,
 * log success dari agen yang sungguhan menekan kirim ikut dianggap kiriman manual.
 */
/** Lamaran ini ditandai terkirim oleh pengguna (log success dengan details.manual), dari tombol "Sudah terkirim" atau log lama. */
export function isManualSent(row: AgentLogFacts | null | undefined): boolean {
  return !!row && row.log_status === "success" && row.manual === true; // sukses dan ditandai manual
}

/**
 * Membuat baris status agen untuk persetujuan yang ditandai terkirim oleh pengguna.
 *
 * Parameter: `previous` baris status lama (bila ada tugas antrean sebelumnya); `loggedAt` waktu log (dari
 * `application_logs.created_at`, bertipe unknown karena dari database); `confirmedBy` bila bernilai "user"
 * berarti backend mencatat ini atas pernyataan pengguna (bukan konfirmasi situs).
 * Nilai kembali: `AgentApplyRow` baru. Dipakai emailApplyService.ts saat memuat data persetujuan.
 * Langkah: salin `previous` (spread), tambahkan `confirmed_by: "user"` bila relevan, lalu timpa kolom status dengan
 * hasil "success manual": status tugas dipertahankan (atau "completed" bila belum ada), tanpa blokir, tanpa pertanyaan,
 * reason "manual_submit", dan `logged_at` dari argumen atau dari baris lama.
 * Sintaks: `"user" as const` mengunci tipe literal "user" (bukan string umum); `previous?.status ?? "completed"` =
 * optional chaining + nilai bawaan. Efek samping: tidak ada (objek baru, `previous` tidak diubah).
 * Kalau diubah: isian dan tangkapan layar dari percobaan agen lama ikut terbawa karena `...previous`; bila spread itu
 * dibuang, bukti isian agen hilang dari kartu lamaran yang ditandai manual.
 */
/**
 * Baris status agen untuk persetujuan yang ditandai terkirim oleh pengguna. Log manual tidak punya queue_job_id,
 * jadi tidak terhubung ke tugas antrean; barisnya dibuat dari tugas terakhir (bila ada) dengan hasil log success
 * manual. Isian dan tangkapan layar dari percobaan agen sebelumnya ikut terbawa (keduanya memang dibuat agen).
 */
export function manualSentRow(previous: AgentApplyRow | undefined, loggedAt: unknown, confirmedBy?: unknown): AgentApplyRow {
  return { // baris baru berisi data lama
    ...previous, // salin semua kolom baris sebelumnya
    ...(confirmedBy === "user" ? { confirmed_by: "user" as const } : {}), // catat konfirmasi pengguna bila ada
    status: previous?.status ?? "completed", // status antrean tetap, bawaan completed
    log_status: "success", // log berstatus success
    manual: true, // tandai kirim manual
    submit_blocked: null, // hapus penanda kirim terblokir
    reason: "manual_submit", // alasan: kirim manual
    questions: [], // kosongkan pertanyaan
    logged_at: typeof loggedAt === "string" ? loggedAt : (previous?.logged_at ?? null), // waktu dari server bila berupa teks, kalau tidak waktu lama
  };
}

/**
 * Mengembalikan alamat lowongan yang aman sebagai tautan, atau null.
 * Parameter: `value` nilai mentah (mis. `jobs.external_url`). Kembali: URL ternormalisasi bila http/https, selain
 * itu null. Langkah: bukan teks -> null; `trim`; kosong atau lebih dari 2000 karakter -> null; `new URL(text)` (melempar
 * error bila bukan URL, ditangkap `catch`); lolos hanya bila `protocol` http: atau https:.
 * Dipakai di banyak tempat (kartu, panel, halaman Karier Hijau). Isinya sama persis dengan `safeExternalHref` di
 * jobCardData.ts. Kalau diubah: melonggarkan protokol membuka celah `javascript:` pada tautan "Buka formulir lowongan".
 */
/** Hanya alamat http(s) yang dipakai sebagai tautan; selain itu (javascript:, data:, kosong) null. */
export function safeJobUrl(value: unknown): string | null {
  if (typeof value !== "string") return null; // bukan teks: tidak ada tautan
  const text = value.trim(); // buang spasi di tepi
  if (!text || text.length > 2000) return null; // kosong atau terlalu panjang: tidak sah
  try { // coba bentuk objek URL
    const url = new URL(text); // URL sah dibuat dari teks
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null; // hanya http atau https yang diterima
  } catch { // bentuk URL gagal
    return null; // tidak ada tautan
  }
}

/**
 * Kamus nama jenis isian (kode dari ekstensi/worker) -> teks Indonesia untuk pengguna.
 * `Record<FilledFieldKind, string>` = objek yang WAJIB punya satu entri untuk setiap anggota union FilledFieldKind;
 * kompiler memberi error bila ada jenis yang terlewat.
 */
const KIND_LABEL: Record<FilledFieldKind, string> = {
  text: "Teks", // jenis teks
  select: "Pilihan", // jenis pilihan
  check: "Kotak centang", // jenis kotak centang
  upload: "Berkas", // jenis berkas
};

/** Satu baris isian agen yang siap ditampilkan dan disalin di panel kirim sendiri. */
export interface CopyableField {
  key: string; // kunci unik baris
  label: string; // nama kolom di formulir
  /** Jenis isian dalam bahasa Indonesia. */
  kind: string;
  /** Yang tampil: nilainya, atau penjelasan jenisnya bila nilai tidak dicatat. */
  shown: string;
  /** Teks yang disalin; null bila isian tidak punya nilai yang bisa ditempel (kotak centang tanpa nilai, dan sejenisnya). */
  copy: string | null;
}

/**
 * Mengubah daftar isian yang diisi agen menjadi baris yang bisa disalin satu per satu.
 *
 * Parameter: `fields` dari `row.filled_fields` (array `AgentFilledField` atau null/undefined).
 * Nilai kembali: array `CopyableField`; array kosong bila `fields` bukan array.
 * Langkah: untuk tiap isian ke-`i`, buat objek dengan `key` unik `"<i>-<label>"` (indeks dipakai karena label bisa
 * kembar), `label`, `kind` (diterjemahkan lewat `KIND_LABEL`, bawaan "Teks" bila jenis tak dikenal), `shown`
 * (dari `fieldValueText`: nilai, atau "dicentang"/"berkas diunggah"/"dipilih"/"tidak dicatat"), dan `copy` (nilai
 * yang sudah di-`trim`, atau null bila kosong).
 * Efek samping: tidak ada. Kalau diubah: `copy: value || null` memastikan tombol salin tidak menyalin teks kosong.
 */
/** Isian yang diisi agen -> baris yang bisa disalin satu per satu. Berkas ditampilkan dengan nama berkasnya. */
export function copyableFields(fields: readonly AgentFilledField[] | null | undefined): CopyableField[] {
  if (!Array.isArray(fields)) return []; // bukan array: kosong
  // `readonly AgentFilledField[]` = array yang hanya boleh dibaca. Dugaan (alasan pastinya tidak tercatat di kode):
  // `Array.isArray` pada tipe baca-saja kadang membuat TypeScript mempersempit tipenya secara kurang tepat, sehingga
  // baris di bawah menegaskan kembali tipe baca-saja yang benar untuk `list`.
  const list: readonly AgentFilledField[] = fields;
  return list.map((f, i) => { // bentuk satu baris per kolom
    const value = typeof f.value === "string" ? f.value.trim() : ""; // nilai isian tanpa spasi tepi
    return { // objek hasil
      // Template literal: `${i}-${f.label}` menyisipkan indeks dan label ke dalam teks.
      key: `${i}-${f.label}`,
      label: f.label, // nama kolom
      // `??` memberi cadangan "Teks" bila `f.kind` bukan salah satu kunci KIND_LABEL (data tak dipercaya).
      kind: KIND_LABEL[f.kind] ?? KIND_LABEL.text,
      shown: fieldValueText(f), // teks isian untuk tampilan
      copy: value || null, // nilai untuk disalin, null bila kosong
    };
  });
}

/**
 * Membersihkan cover letter yang disetujui. Parameter: `value` isi `cover_letter` persetujuan (dari GET /api/approvals/:id, unknown).
 * Kembali: teks yang sudah di-`trim`, atau null bila bukan teks atau kosong. Dipakai manualSubmitService.ts dan panel.
 * (`text ? text : null` setara `text || null`.) Kalau diubah: tanpa `trim`, surat yang hanya berisi spasi dianggap ada.
 */
/** Cover letter yang disetujui, atau null bila kosong atau bukan teks. */
export function cleanCoverLetter(value: unknown): string | null {
  if (typeof value !== "string") return null; // bukan teks: tidak ada
  const text = value.trim(); // buang spasi di tepi
  return text ? text : null; // kosong menjadi null
}

/**
 * Hasil penyalinan sebagai "discriminated union": bila `ok` true tidak ada pesan; bila `ok` false ada `error`.
 * Pemanggil memeriksa `result.ok` dulu, lalu kompiler tahu properti mana yang boleh dibaca.
 */
export type CopyResult = { ok: true } | { ok: false; error: string };

/** Subset navigator yang dipakai, supaya bisa dites tanpa peramban. */
export interface ClipboardHost {
  clipboard?: { writeText?: (text: string) => Promise<void> } | null; // objek browser yang memuat clipboard
}

/**
 * Menyalin teks ke papan klip peramban.
 *
 * Parameter: `text` teks yang disalin; `host` biasanya objek `navigator` (di tes boleh tiruan). Nilai kembali:
 * `Promise<CopyResult>`. `async` berarti fungsi mengembalikan Promise; `await` menunggu `writeText` selesai.
 * Langkah: 1) ambil `host.clipboard.writeText` (optional chaining `?.` aman bila ada yang null); 2) bukan fungsi ->
 * `{ ok: false }`; 3) panggil `write.call(host!.clipboard, text)` di dalam try (`.call` menjaga `this` tetap
 * objek clipboard; tanda seru `!` menegaskan bahwa clipboard pasti ada di titik ini); 4) sukses -> `{ ok: true }`;
 * penolakan izin -> `catch` -> `{ ok: false, error }`.
 * Efek samping: menulis ke papan klip pengguna. Kalau diubah: bila `try/catch` dibuang, penolakan izin menjadi
 * Promise ditolak yang tidak tertangani dan tombol salin tidak memberi umpan balik.
 */
/**
 * Salin teks ke papan klip. Gagal dengan pesan jujur bila peramban tidak punya Clipboard API (halaman non-HTTPS,
 * peramban lama) atau menolak izin; teksnya tetap bisa dipilih dan disalin pengguna sendiri.
 */
export async function copyText(text: string, host: ClipboardHost | null | undefined): Promise<CopyResult> {
  const write = host?.clipboard?.writeText; // fungsi tulis ke clipboard bila ada
  if (typeof write !== "function") return { ok: false, error: COPY_UNAVAILABLE_TEXT }; // tidak ada fungsi tulis: gagal dengan pesan
  try { // coba tulis ke clipboard
    await write.call(host!.clipboard, text); // tulis teks ke clipboard
    return { ok: true }; // berhasil
  } catch { // ditolak peramban
    return { ok: false, error: COPY_UNAVAILABLE_TEXT }; // gagal dengan pesan
  }
}

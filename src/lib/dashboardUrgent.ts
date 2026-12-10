/**
 * dashboardUrgent.ts: menghitung banner "Tindakan mendesak" di Beranda.
 *
 * PERAN
 * Di halaman Persetujuan (/approvals) setiap lamaran ditempatkan pada sebuah "tahap" (menunggu keputusan, menunggu
 * kode keamanan, perlu diisi sendiri, gagal bisa dicoba lagi, dan seterusnya). File ini memakai penempatan yang SAMA
 * untuk menghitung berapa kartu per kelompok yang butuh tindakan pengguna, lalu menyusun kalimat banner. Dengan
 * satu sumber penempatan, angka di Beranda tidak mungkin berbeda dengan kartu yang ditemui pengguna sesudah
 * menekan "Tinjau di Persetujuan". Fungsinya murni: tidak membaca database dan tidak memakai React.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh `src/routes/dashboard.tsx` di dalam `useEffect`: halaman itu mengambil persetujuan pending dan
 *   riwayat dari backend (`GET /api/approvals/pending`, `GET /api/approvals/history`), memuat status agen lewat
 *   `loadEmailApplyData(...)` (`src/services/emailApplyService.ts`), lalu memanggil `summarizeUrgentActions`. Hasilnya
 *   masuk state dan `urgentLines` mengubahnya menjadi baris teks.
 * - Memanggil: `splitApprovalTabs`, `placementContextFromData`, `emptyPlacementData` (`src/lib/approvalTabs.ts`),
 *   `canShowQuestions` (`src/lib/agentApplyStatus.ts`), `questionsToAnswer` (`src/lib/formQuestions.ts`),
 *   `awaitingCodeState` dan `isCodeTimeout` (`src/lib/securityCode.ts`).
 * - Tes: `tests/statusActions.test.ts`, `tests/agentQuestionsGate.test.ts`, `tests/uat016UnverifiedCards.test.ts`,
 *   `tests/gel8DashboardAndProfileSync.test.ts`.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip query dashboard `SELECT stage, COUNT(*) FROM approvals GROUP BY stage` + view composer yang menyusun kalimat
 * peringatan. Bedanya, "stage" di sini bukan kolom database: ia diturunkan dari beberapa tabel (persetujuan, log agen,
 * antrean tugas) oleh fungsi penempatan, lalu dihitung di JavaScript.
 *
 * DAFTAR ISI
 * - `UrgentActionsSummary`, `UrgentCountField` : bentuk hasil hitungan.
 * - `EMPTY_URGENT_SUMMARY`   : ringkasan kosong (semua 0).
 * - `URGENT_LINES`, `urgentLines` : teks banner per kelompok dan penyaring kelompok yang jumlahnya > 0.
 * - `BACKGROUND_STAGES`      : tahap yang tidak dihitung banner.
 * - `AgentRow`, `needsActionField` : memecah tahap "Perlu tindakanmu" menurut sebabnya.
 * - `urgentFieldForStage`    : memetakan tahap kartu ke kelompok banner.
 * - `asList`                 : pembantu penyaring daftar mentah.
 * - `summarizeUrgentActions` : fungsi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak menghitung langsung dengan query ke tabel `approval_requests`?"
 *    Tahap sebuah kartu bergantung pada banyak sumber (log agen, antrean email, mode uji, kedaluwarsa). Menghitung
 *    ulang dengan aturan terpisah berisiko menghasilkan angka yang berbeda dari halaman Persetujuan. Karena itu
 *    memakai fungsi penempatan yang sama (`splitApprovalTabs`).
 * 2. "Apa fungsi `const unreachable: never = stage` di `urgentFieldForStage`?"
 *    Pemeriksaan kelengkapan saat kompilasi. Bila ada anggota baru di `ApprovalStage` yang belum ditangani `switch`,
 *    `stage` tidak lagi bertipe `never` dan TypeScript menolak kodenya, sehingga penulis terpaksa memutuskan
 *    kartu tahap baru itu dihitung atau tidak.
 * 3. "Kenapa tahap 'processing' tidak dihitung?"
 *    Pengguna tidak punya keputusan yang bisa diambil (agen sedang bekerja). Alasan lengkap ada di komentar
 *    `BACKGROUND_STAGES`.
 */

// canShowQuestions = apakah formulir pertanyaan agen boleh ditampilkan (sembunyikan pertanyaan lama bila ada tugas
// ulang yang sedang berjalan).
// canShowQuestions(row, now) = apakah pertanyaan formulir boleh ditampilkan untuk baris agen ini (file agentApplyStatus.ts).
import { canShowQuestions } from "./agentApplyStatus.ts";
// Dari approvalTabs.ts (aturan penempatan kartu Persetujuan, dipakai bersama halaman Persetujuan):
//  - emptyPlacementData        : data penempatan kosong (status agen dianggap belum terbaca);
//  - placementContextFromData  : mengubah data agen/email/lowongan menjadi konteks untuk satu persetujuan;
//  - splitApprovalTabs         : membagi persetujuan ke tab Menunggu dan Riwayat sambil menentukan tahap tiap kartu;
//  - ApprovalStage, PlacementSourceData : hanya tipe (kata `type`), hilang saat kompilasi.
import {
  emptyPlacementData, // fungsi: data penempatan kosong (nilai awal sebelum data agen dimuat)
  placementContextFromData, // fungsi: ambil konteks penempatan satu persetujuan dari data agen
  splitApprovalTabs, // fungsi: membagi persetujuan menjadi tab Menunggu dan Riwayat beserta tahapnya
  type ApprovalStage, // tipe: nama tahap sebuah kartu (review, needs_action, sent, dan seterusnya)
  type PlacementSourceData, // tipe: bentuk data sumber penempatan; salah satu isinya peta `agent`
} from "./approvalTabs.ts"; // asal impor di atas: approvalTabs.ts
// questionsToAnswer = daftar pertanyaan formulir yang masih menunggu jawaban pengguna (tanpa kolom rahasia/berkas).
import { questionsToAnswer } from "./formQuestions.ts";
// awaitingCodeState = apakah agen sedang menunggu kode keamanan dari email; isCodeTimeout = apakah percobaan
// terbaru berakhir karena kode tidak masuk tepat waktu atau ditolak.
import { awaitingCodeState, isCodeTimeout } from "./securityCode.ts";

/*
 * Hitungan kartu per kelompok banner. Setiap properti `...Count` punya komentar sendiri di bawah (komentar lama);
 * `total` = jumlah semuanya. Nilainya selalu bilangan bulat >= 0.
 */
export interface UrgentActionsSummary {
  /** Draf yang menunggu keputusanmu (tahap "Menunggu persetujuan"). */
  pendingApprovalsCount: number;
  /** Tahap "Perlu tindakanmu": agen menunggu kode keamanan dari email. */
  awaitingCodeCount: number;
  /** Tahap "Perlu tindakanmu": agen berhenti dan menunggu jawaban pertanyaan formulir. */
  pendingQuestionsCount: number;
  /** Tahap "Perlu tindakanmu": kode keamanan tidak dimasukkan tepat waktu atau ditolak (`code_timeout`, `code_rejected`). */
  codeFailedCount: number;
  /** Tahap "Perlu tindakanmu" yang lain: login, CAPTCHA, isian wajib kosong, dialihkan, dan sejenisnya. */
  otherActionCount: number;
  /** Kartu Menunggu berlabel "Perlu dicek, kirim belum terkonfirmasi": hasil kirimnya tidak pasti, pengguna harus memutuskan. */
  unverifiedCount: number;
  /** Tahap "Perlu diisi sendiri": lowongan yang hanya bisa dilamar sendiri (LinkedIn dan sejenisnya). */
  fillYourselfCount: number;
  /** Tahap "Kirim lewat panel Email": lowongan email langsung yang belum dikirim. */
  sendByEmailCount: number;
  /** Tahap "Terisi, belum terkirim": agen mengisi formulir lalu berhenti sebelum tombol kirim. */
  filledNotSentCount: number;
  /** Tahap "Belum terkirim, bisa dicoba lagi": tugas agen atau email gagal dan persetujuan masih berlaku. */
  failedRetryCount: number;
  /** Tahap "Belum dikirim (mode uji)": email tidak dikirim karena pengiriman nyata dimatikan. */
  testModeCount: number;
  total: number; // jumlah semua kelompok di atas (dihitung di summarizeUrgentActions)
}

// `keyof X` = gabungan nama semua properti X; `Exclude<A, B>` = buang anggota B dari gabungan A. Hasilnya: semua nama
// kelompok hitungan KECUALI "total". Jadi bila properti baru ditambah ke `UrgentActionsSummary`, tipe ini ikut.
export type UrgentCountField = Exclude<keyof UrgentActionsSummary, "total">;

// Nilai awal/cadangan: semua kelompok 0. Dipakai Beranda saat data belum dimuat atau gagal dimuat (banner kosong).
export const EMPTY_URGENT_SUMMARY: UrgentActionsSummary = {
  pendingApprovalsCount: 0, // draf menunggu persetujuan
  awaitingCodeCount: 0, // menunggu kode keamanan dari email
  pendingQuestionsCount: 0, // menunggu jawaban pertanyaan formulir
  codeFailedCount: 0, // kode keamanan tidak dimasukkan atau ditolak
  otherActionCount: 0, // berhenti karena sebab lain (login, CAPTCHA, isian wajib)
  unverifiedCount: 0, // kirim belum terkonfirmasi
  fillYourselfCount: 0, // harus diisi sendiri oleh pengguna
  sendByEmailCount: 0, // harus dikirim lewat panel Email
  filledNotSentCount: 0, // terisi tetapi belum terkirim
  failedRetryCount: 0, // gagal tetapi bisa dicoba lagi
  testModeCount: 0, // belum dikirim karena mode uji
  total: 0, // total semua kelompok
};

/**
 * Baris banner per kelompok, dalam urutan tampil. Satu baris pendek per kelompok, memakai kata yang sama dengan label
 * kartu di tab Menunggu (STATUS_TERM dan STAGE_LABEL), supaya pengguna mengenali kartunya setelah menekan
 * "Tinjau di Persetujuan". Bahasa Indonesia tidak membedakan tunggal dan jamak, jadi satu fungsi teks per kelompok cukup.
 */
/*
 * Rincian URGENT_LINES. Tipe elemen: `{ field, text }`. `field` = nama kelompok hitungan; `text` = FUNGSI yang menerima
 * jumlah `n` dan mengembalikan kalimat (arrow function; backtick = template string, `${n}` menyisipkan angka).
 * Urutan array = urutan baris di banner. `ReadonlyArray` = tidak boleh diubah saat jalan.
 * Kalau diubah: mengganti urutan mengubah urutan baris; mengganti teks mengubah kalimat banner (dan mungkin tes);
 * menambah kelompok baru perlu menambah properti di `UrgentActionsSummary`, `EMPTY_URGENT_SUMMARY`, `counts` di
 * `summarizeUrgentActions`, dan satu entri di sini.
 */
export const URGENT_LINES: ReadonlyArray<{ field: UrgentCountField; text: (n: number) => string }> = [
  { field: "pendingApprovalsCount", text: (n) => `${n} draf menunggu persetujuanmu.` }, // banner draf menunggu persetujuan
  { field: "awaitingCodeCount", text: (n) => `${n} lamaran menunggu kode keamanan dari emailmu.` }, // banner menunggu kode keamanan
  { field: "pendingQuestionsCount", text: (n) => `${n} lamaran menunggu jawaban pertanyaan formulir untuk agen.` }, // banner menunggu jawaban pertanyaan formulir
  { field: "codeFailedCount", text: (n) => `${n} lamaran perlu dicek: kode keamanan tidak dimasukkan atau ditolak.` }, // banner kode keamanan bermasalah
  { field: "otherActionCount", text: (n) => `${n} lamaran berhenti dan perlu tindakanmu (login, CAPTCHA, atau isian wajib).` }, // banner agen berhenti dan perlu tindakan
  { field: "unverifiedCount", text: (n) => `${n} lamaran perlu dicek: kirim belum terkonfirmasi.` }, // banner kirim belum terkonfirmasi
  { field: "fillYourselfCount", text: (n) => `${n} lamaran perlu diisi sendiri.` }, // banner perlu diisi sendiri
  { field: "sendByEmailCount", text: (n) => `${n} lamaran perlu dikirim lewat panel Email.` }, // banner perlu dikirim lewat panel Email
  { field: "filledNotSentCount", text: (n) => `${n} lamaran terisi, belum terkirim.` }, // banner terisi, belum terkirim
  { field: "failedRetryCount", text: (n) => `${n} lamaran belum terkirim, bisa dicoba lagi.` }, // banner belum terkirim, bisa dicoba lagi
  { field: "testModeCount", text: (n) => `${n} lamaran belum dikirim (mode uji).` }, // banner belum dikirim (mode uji)
];

/** Baris banner yang perlu tampil: hanya kelompok yang jumlahnya lebih dari nol. */
/*
 * Rincian urgentLines. Parameter: `summary` = hasil `summarizeUrgentActions`. Nilai kembali: daftar `{ field, text }`
 * hanya untuk kelompok yang jumlahnya > 0, sesuai urutan `URGENT_LINES`.
 * Langkah: (1) `.filter` menyisakan kelompok yang jumlahnya lebih dari 0 (`summary[l.field]` = ambil properti
 * berdasarkan nama yang disimpan di variabel); (2) `.map` memanggil `l.text(jumlah)` untuk membuat kalimat.
 * Tanda kurung di `=> ({ ... })` diperlukan agar JavaScript membaca `{ ... }` sebagai objek, bukan blok fungsi.
 * Efek samping: tidak ada. Kalau diubah: menghapus `.filter` membuat banner menampilkan baris "0 draf ..." untuk
 * semua kelompok.
 */
export function urgentLines(summary: UrgentActionsSummary): { field: UrgentCountField; text: string }[] {
  // filter menyisakan kelompok yang jumlahnya lebih dari 0, lalu map menyusun { field, text } dengan memanggil fungsi `text` memakai jumlah kelompok itu.
  return URGENT_LINES.filter((l) => summary[l.field] > 0).map((l) => ({ field: l.field, text: l.text(summary[l.field]) }));
}

/**
 * Tahap tab Menunggu yang tidak dihitung banner: tidak ada keputusan yang bisa diambil pengguna.
 *   processing   agen atau email sedang bekerja; hasilnya datang sendiri.
 *   not_started  tugas menunggu giliran di antrean agen; tidak ada yang bisa dijawab atau dikirim pengguna.
 *   checking     status agen belum terbaca (belum dimuat atau gagal); bukan hasil kerja, hanya data yang belum ada.
 * Ketiganya tetap punya tombol di kartu (Muat ulang status, Coba lagi, Buka formulir lowongan), tetapi itu jalan keluar
 * bila macet, bukan tindakan yang harus segera dikerjakan. Persetujuan yang macet di sana kedaluwarsa dan pindah ke
 * Riwayat dengan tiga tindakan. Setiap tahap Menunggu lain dihitung.
 */
export const BACKGROUND_STAGES: ReadonlySet<ApprovalStage> = new Set<ApprovalStage>(["processing", "not_started", "checking"]);

// Alias tipe: "tipe nilai milik kamus `agent` di PlacementSourceData" (indexed access type) ditambah `undefined`
// (id tanpa baris agen). Intinya: satu baris status agen untuk sebuah persetujuan, atau tidak ada.
type AgentRow = PlacementSourceData["agent"][string] | undefined;

/** Pecah tahap "Perlu tindakanmu" menurut sebabnya, dari baris agen yang sama dengan yang dipakai kartu. */
/*
 * Rincian needsActionField. Parameter: `row` = baris status agen untuk satu kartu; `now` = waktu saat ini (ms) agar
 * hasilnya bisa dites dengan jam palsu. Nilai kembali: nama kelompok hitungan.
 * Urutan pemeriksaan (yang pertama cocok menang):
 * 1. tanpa baris agen -> "otherActionCount" (kelompok sisa).
 * 2. agen menunggu kode keamanan dan batas waktunya belum lewat -> "awaitingCodeCount".
 * 3. log bukan success/submit_unverified, formulir pertanyaan boleh tampil, dan ada pertanyaan yang belum dijawab
 *    (dari daftar `questionsToAnswer` ATAU hitungan `questions_pending` > 0) -> "pendingQuestionsCount".
 * 4. percobaan terbaru berhenti karena kode tidak masuk/ditolak -> "codeFailedCount".
 * 5. selebihnya (login, CAPTCHA, isian wajib, dialihkan) -> "otherActionCount".
 * Efek samping: tidak ada. Kalau diubah: urutan 2 sebelum 3 berarti kartu yang menunggu kode tidak pernah dihitung
 * sebagai pertanyaan; menukar urutan mengubah kelompok kartu dan teks banner.
 */
function needsActionField(row: AgentRow, now: number): UrgentCountField {
  // Tanpa baris status agen penyebabnya tidak diketahui: masuk kelompok "lain-lain".
  if (!row) return "otherActionCount";
  // Agen sedang menunggu kode keamanan dari email: masuk kelompok kode.
  if (awaitingCodeState(row, now).waiting) return "awaitingCodeCount";
  // Pertanyaan formulir menunggu bila keempat syarat berikut sekaligus benar.
  if (
    row.log_status !== "success" && // percobaan belum berstatus "success"
    row.log_status !== "submit_unverified" && // dan bukan "submit_unverified" (kirim belum terkonfirmasi)
    canShowQuestions(row, now) && // dan pertanyaan boleh ditampilkan (canShowQuestions)
    (questionsToAnswer(row).length > 0 || (row.questions_pending ?? 0) > 0) // dan ada pertanyaan belum terjawab: dari questionsToAnswer atau penghitung questions_pending (`?? 0` bila kosong)
  ) {
    // Penyebabnya pertanyaan formulir yang belum dijawab.
    return "pendingQuestionsCount";
  }
  // Kode keamanan kedaluwarsa atau gagal: kelompok "kode bermasalah".
  if (isCodeTimeout(row)) return "codeFailedCount";
  // Selain semua di atas: login, CAPTCHA, isian wajib, atau dialihkan.
  return "otherActionCount";
}

/**
 * Kelompok banner untuk satu kartu tab Menunggu, atau null bila kartu itu tidak dihitung (BACKGROUND_STAGES, dan tahap
 * Riwayat yang tidak pernah ada di Menunggu). Switch ini lengkap: tahap baru di `ApprovalStage` membuat tipe tidak
 * lolos sampai penulisnya memutuskan dihitung atau tidak.
 */
/*
 * Rincian urgentFieldForStage. Parameter: `stage` = tahap penempatan kartu; `row` = status agen kartu itu (hanya
 * dipakai untuk "needs_action"); `now` = waktu saat ini (ms). Nilai kembali: kelompok banner, atau `null` bila
 * kartu tidak dihitung.
 * Ringkas pemetaan: review -> pendingApprovals; needs_action -> dipecah `needsActionField`; unverified, fill_yourself,
 * send_by_email, filled_not_sent, failed_retry, test_mode -> kelompok bernama serupa; processing, not_started,
 * checking (BACKGROUND_STAGES) dan semua tahap Riwayat (sent, rejected, expired, replaced, closed) -> null.
 * Cabang `default` berisi pemeriksaan kelengkapan: tipe `never` artinya "tidak mungkin ada nilai"; jika ada
 * `ApprovalStage` baru yang belum ditulis di atas, kode ini gagal dikompilasi.
 * Efek samping: tidak ada. Kalau diubah: memindahkan sebuah tahap dari `null` ke kelompok mengubah total banner;
 * menghapus cabang `default` membuat TypeScript tidak lagi memberi peringatan saat tahap baru ditambahkan.
 */
export function urgentFieldForStage(stage: ApprovalStage, row: AgentRow, now: number): UrgentCountField | null {
  // Pilih kelompok banner menurut tahap kartu.
  switch (stage) {
    case "review": // tahap review: draf menunggu keputusan pengguna
      return "pendingApprovalsCount"; // masuk kelompok draf menunggu persetujuan
    case "needs_action": // tahap needs_action: agen berhenti dan butuh pengguna
      return needsActionField(row, now); // sebabnya dipecah lebih lanjut oleh needsActionField
    case "unverified": // tahap unverified: kirim belum terkonfirmasi
      return "unverifiedCount"; // masuk kelompok kirim belum terkonfirmasi
    case "fill_yourself": // tahap fill_yourself: hanya bisa dilamar sendiri
      return "fillYourselfCount"; // masuk kelompok perlu diisi sendiri
    case "send_by_email": // tahap send_by_email: lowongan email langsung
      return "sendByEmailCount"; // masuk kelompok kirim lewat panel Email
    case "filled_not_sent": // tahap filled_not_sent: agen berhenti sebelum tombol kirim
      return "filledNotSentCount"; // masuk kelompok terisi belum terkirim
    case "failed_retry": // tahap failed_retry: gagal tetapi bisa dicoba lagi
      return "failedRetryCount"; // masuk kelompok bisa dicoba lagi
    case "test_mode": // tahap test_mode: pengiriman nyata dimatikan
      return "testModeCount"; // masuk kelompok mode uji
    case "processing": // agen sedang bekerja (latar belakang)
    case "not_started": // belum dimulai (latar belakang)
    case "checking": // status agen sedang diperiksa (latar belakang)
    case "sent": // sudah terkirim (Riwayat)
    case "rejected": // ditolak pengguna (Riwayat)
    case "expired": // kedaluwarsa (Riwayat)
    case "replaced": // sudah diganti draf lain (Riwayat)
    case "closed": // ditutup (Riwayat)
      return null; // delapan tahap di atas tidak butuh tindakan, jadi tidak masuk hitungan banner (null)
    default: {
      const unreachable: never = stage; // pemeriksaan kelengkapan: bila ada tahap baru yang belum ditangani, TypeScript menolak kompilasi karena tipe `never`
      return unreachable; // tidak pernah tercapai selama semua tahap sudah ditangani di atas
    }
  }
}

/*
 * `asList`: penyaring pertahanan untuk data dari backend yang tipenya `unknown` (belum dipastikan). Bila `value`
 * bukan array -> `[]`. Bila array, simpan hanya elemen yang berupa objek dengan `id` bertipe teks.
 * Sintaks `(x): x is Record<string, unknown> => ...` = type guard (predikat tipe): fungsi yang selain mengembalikan
 * true/false juga memberi tahu TypeScript bahwa elemen yang lolos bertipe `Record<string, unknown>` (objek bebas).
 * `!!x` memastikan bukan null/undefined/0/"" sebelum `typeof x === "object"` (karena `typeof null` juga "object").
 * Kalau diubah: tanpa penyaring ini, respons backend yang rusak (mis. berisi null) bisa melempar galat saat
 * `splitApprovalTabs` membaca `item.id`.
 */
const asList = (value: unknown): Record<string, unknown>[] => // penyaring tipe; menerima nilai apa pun (unknown)
  Array.isArray(value) // kalau berupa array
    ? value.filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string") // simpan hanya elemen objek yang punya `id` bertipe string (type guard `x is ...`)
    : []; // kalau bukan array: kembalikan array kosong

/**
 * Merangkum tindakan mendesak di Beranda (E2E-06) dari kartu yang sama dengan tab Menunggu di halaman Persetujuan.
 *
 * Tidak ada aturan penempatan sendiri di sini: setiap persetujuan ditempatkan oleh `splitApprovalTabs` dengan konteks
 * dari `placementContextFromData`, persis seperti halaman Persetujuan. Banner menghitung setiap kartu Menunggu yang
 * butuh tindakan pengguna menurut tahapnya, jadi angkanya tidak bisa berbeda dari kartu yang ditemukan pengguna setelah
 * menekan "Tinjau di Persetujuan": total = jumlah kartu Menunggu dikurangi kartu BACKGROUND_STAGES (sedang diproses,
 * menunggu giliran, status belum terbaca). Persetujuan kedaluwarsa dan yang sudah ditutup ada di Riwayat dan tidak dihitung.
 */
/*
 * Rincian summarizeUrgentActions.
 * Parameter (objek tunggal, semua opsional): `pendingApprovals` = daftar persetujuan pending dari backend;
 * `history` = riwayat; `data` = status agen/email/lowongan (tanpa `data`, status agen dianggap belum terbaca,
 * sehingga hanya draf yang menunggu keputusan yang terhitung); `now` = waktu (ms) untuk tes.
 * Nilai kembali: `UrgentActionsSummary` (hitungan per kelompok + `total`).
 * Langkah kerja:
 * 1. Tentukan `now` dan `data` (`??` = pakai cadangan bila undefined/null).
 * 2. Gabungkan persetujuan pending dan riwayat (setelah disaring `asList`) lalu minta `splitApprovalTabs` menaruh
 *    tiap kartu ke tab Menunggu atau Riwayat sambil menentukan tahapnya. Fungsi `(a) => placementContextFromData(...)`
 *    memberi konteks (status agen, jalur email, dst.) tiap persetujuan menurut id-nya.
 * 3. Siapkan penghitung `counts` (semua 0). `Record<UrgentCountField, number>` = objek yang wajib memuat semua nama
 *    kelompok.
 * 4. Untuk setiap kartu di tab Menunggu (`tabs.pending`; destructuring `{ item, placement }` mengambil dua properti
 *    sekaligus), tentukan kelompoknya; bila bukan null, tambahkan 1.
 * 5. Kembalikan `{ ...counts, total }`; total = jumlah semua nilai (`Object.values(...).reduce` menjumlahkan).
 * Kasus tepi: input kosong -> semua 0. Persetujuan kedaluwarsa/ditutup ada di tab Riwayat dan tidak dihitung.
 * Efek samping: tidak ada (fungsi murni; tidak memanggil jaringan).
 * Kalau diubah: mengganti `tabs.pending` menjadi `tabs.history` menghitung riwayat, bukan yang menunggu. Membuang
 * `asList` membuat data rusak dari backend berisiko memicu galat. Mengganti `counts[field] += 1` merusak total.
 */
export function summarizeUrgentActions(input: {
  /** Persetujuan pending dari backend (GET /api/approvals/pending). */
  pendingApprovals?: unknown;
  /** Riwayat dari backend (GET /api/approvals/history, `APPROVAL_HISTORY_LIMIT` baris). */
  history?: unknown;
  /** Hasil `loadEmailApplyData(history, { placementOnly: true })`. Tanpanya, status agen dianggap belum terbaca. */
  data?: PlacementSourceData;
  now?: number; // waktu acuan dalam milidetik (untuk tes); bila kosong dipakai Date.now()
}): UrgentActionsSummary { // hasilnya satu objek ringkasan
  // Waktu acuan: dari input (dipakai tes) atau jam sekarang.
  const now = input.now ?? Date.now();
  // Data penempatan: dari input, atau kosong bila belum dimuat.
  const data = input.data ?? emptyPlacementData();
  // Spread `[...a, ...b]` menggabungkan dua array menjadi satu. `as {...}[]` meyakinkan TypeScript bahwa elemennya
  // punya `id` (sudah dijamin `asList`) serta `status` dan `expires_at` yang opsional.
  const tabs = splitApprovalTabs(
    [...asList(input.pendingApprovals), ...asList(input.history)] as { id: string; status?: string | null; expires_at?: string | null }[], // gabungan persetujuan pending dan riwayat menjadi satu array (spread), dipaksa bertipe daftar yang punya id, status, expires_at
    (a) => placementContextFromData(data, a.id), // fungsi yang mengambil konteks penempatan tiap persetujuan menurut id-nya
    now, // waktu acuan untuk menentukan kedaluwarsa
  );

  // Wadah hitungan per kelompok, semua mulai 0 (tanpa `total`).
  const counts: Record<UrgentCountField, number> = {
    pendingApprovalsCount: 0, // draf menunggu persetujuan
    awaitingCodeCount: 0, // menunggu kode keamanan
    pendingQuestionsCount: 0, // menunggu jawaban pertanyaan
    codeFailedCount: 0, // kode keamanan bermasalah
    otherActionCount: 0, // berhenti karena sebab lain
    unverifiedCount: 0, // kirim belum terkonfirmasi
    fillYourselfCount: 0, // harus diisi sendiri
    sendByEmailCount: 0, // kirim lewat panel Email
    filledNotSentCount: 0, // terisi belum terkirim
    failedRetryCount: 0, // bisa dicoba lagi
    testModeCount: 0, // mode uji
  };
  // Hanya tab "Menunggu" yang dihitung. `data.agent[item.id]` = baris status agen untuk persetujuan ini (bisa undefined).
  for (const { item, placement } of tabs.pending) {
    // Tentukan kelompok banner untuk kartu ini dari tahapnya dan baris agennya.
    const field = urgentFieldForStage(placement.stage, data.agent[item.id], now);
    // `null` = tahap latar belakang yang tidak dihitung, jadi dilewati.
    if (field) counts[field] += 1;
  }
  // Kembalikan semua hitungan ditambah total; reduce menjumlahkan seluruh nilai mulai dari 0.
  return { ...counts, total: Object.values(counts).reduce((sum, n) => sum + n, 0) };
}

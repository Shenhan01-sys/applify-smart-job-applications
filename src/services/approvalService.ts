/**
 * src/services/approvalService.ts : mengajukan draf lamaran ke antrean Persetujuan (human-in-the-loop).
 *
 * PERAN FILE
 * Applify tidak pernah mengirim lamaran tanpa persetujuan pengguna. Draf lamaran (baris tabel `ai_applications`) harus
 * lebih dulu "diajukan" menjadi baris `approval_requests` berstatus pending, lalu pengguna menyetujuinya di halaman
 * /approvals. File ini adalah jalur pengajuan itu di sisi browser: ia memeriksa apakah draf sudah punya persetujuan pending,
 * membuat yang baru bila belum, dan menyelaraskan isi surat lamaran antara draf dan persetujuan. Semua panggilan ke
 * server lewat src/services/automationApi.ts (backend Fastify); aturan murni ada di src/lib/draftApproval.ts.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh:
 *   - src/components/AIApplyModal.tsx : tombol "Ajukan ke Persetujuan" dan sinkron surat saat disunting atau ditulis ulang.
 *   - src/routes/applications.tsx     : detail draf di halaman Lamaran Saya (tombol ajukan, tautan Buka Persetujuan).
 * Memanggil:
 *   - src/services/automationApi.ts : getPendingApprovals (GET /api/approvals/pending), createApproval (POST /api/approvals),
 *                                     updateApprovalCoverLetter (PATCH /api/approvals/:id/cover-letter).
 *   - src/lib/draftApproval.ts      : buildApprovalPayload, findPendingApproval, syncReturnedPendingCover (fungsi murni).
 *   - src/lib/apiErrors.ts          : describeApiError (galat backend -> kalimat Indonesia).
 * Sesudah ini: pengguna menyetujui di /approvals, lalu backend memasukkan tugas ke antrean untuk worker atau ekstensi.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip pola "approval workflow": `$application->approvalRequests()->firstOrCreate([...pending...])` lalu menunggu admin menekan
 * Approve. requestApprovalForDraft ibarat `firstOrCreate` yang idempoten (mengulang tidak membuat baris ganda).
 *
 * DAFTAR ISI
 *   - DraftApprovalInput             : bentuk masukan pengajuan.
 *   - DraftNotSendableError          : draf tidak bisa diajukan (lowongan hilang, surat kosong).
 *   - CoverLetterSyncResult          : hasil sinkron surat ("synced" | "skipped" | "failed").
 *   - syncPendingApprovalCoverLetter : PATCH surat ke persetujuan pending, galat dijadikan "failed".
 *   - APPROVAL_COVER_SYNC_FAILED     : pesan untuk pengguna bila sinkron gagal.
 *   - describeApprovalError          : galat pengajuan -> pesan pengguna.
 *   - getPendingApprovalFor          : persetujuan pending milik satu draf, atau null.
 *   - requestApprovalForDraft        : pengajuan draf (idempoten).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa memeriksa daftar pending dulu sebelum membuat persetujuan baru?
 *   J: Supaya klik ganda atau dua layar yang terbuka bersamaan tidak membuat dua persetujuan untuk draf yang sama
 *      (menurut komentar di lib/draftApproval.ts, POST /api/approvals tidak sepenuhnya mencegah hal itu).
 *   T: Kenapa kegagalan sinkron surat tidak dilempar sebagai galat?
 *   J: Surat di draf sudah tersimpan lebih dulu. Menampilkan "gagal menyimpan" padahal draf sudah tersimpan akan
 *      menyesatkan, jadi hasilnya "failed" dan pemanggil memberi tahu pengguna agar mengecek surat di halaman Persetujuan.
 *   T: Kenapa ada dua panggilan syncReturnedPendingCover?
 *   J: Dua jalur menghasilkan baris pending: (1) ditemukan di daftar pending (created false), (2) dikembalikan POST yang idempoten
 *      (bisa berupa baris lama bersurat beda). Keduanya diselaraskan agar surat yang disetujui sama dengan hasil sunting terakhir.
 */
// automationApi = kumpulan fungsi pemanggil backend Fastify (fetch + token login). Di sini dipakai untuk tiga route
// persetujuan: pending (GET), buat (POST), dan ubah surat (PATCH). Mirip kelas HTTP client untuk route api.php sendiri.
import { automationApi } from "@/services/automationApi";
// describeApiError(err, fallback) = ubah galat backend (status HTTP + kode seperti quota_exhausted) menjadi kalimat Indonesia.
import { describeApiError } from "@/lib/apiErrors";
// Fungsi dan tipe murni dari src/lib/draftApproval.ts (tanpa efek samping, mudah dites):
//   buildApprovalPayload     = validasi masukan dan susun isi POST /api/approvals, hasilnya { ok, payload } atau { ok: false, reason };
//   findPendingApproval      = cari persetujuan pending yang belum kedaluwarsa untuk satu draf di dalam daftar dari backend;
//   syncReturnedPendingCover = bila surat di persetujuan berbeda dari surat terbaru, panggil fungsi PATCH lalu laporkan hasilnya;
//   PendingApproval          = tipe satu baris persetujuan (`type` di depannya: impor tipe saja, hilang saat build).
import {
  buildApprovalPayload, // menyusun muatan permintaan persetujuan dari draf; hasil { ok, payload } atau { ok: false, reason }
  findPendingApproval, // mencari persetujuan berstatus pending untuk satu lamaran di daftar
  syncReturnedPendingCover, // menyelaraskan surat pada persetujuan pending yang sudah ada dengan surat draf terbaru
  type PendingApproval, // tipe satu persetujuan pending
} from "@/lib/draftApproval";

/**
 * DraftApprovalInput : data yang dibutuhkan untuk mengajukan satu draf.
 *   - applicationId : id draf (ai_applications.id), wajib.
 *   - jobId         : id lowongan (jobs.id); backend mewajibkannya.
 *   - jobTitle, company, platform, coverLetter : bertipe `unknown` karena berasal dari join basis data yang bisa null;
 *     buildApprovalPayload yang memeriksanya satu per satu.
 */
export interface DraftApprovalInput {
  applicationId: string; // id lamaran AI (ai_applications) yang diajukan
  jobId?: string | null; // id lowongan; bertipe opsional tetapi buildApprovalPayload menolak draf tanpa id lowongan
  jobTitle?: unknown; // judul lowongan (unknown karena datang dari baris database yang bentuknya longgar)
  company?: unknown; // nama perusahaan
  platform?: unknown; // platform asal lowongan
  coverLetter?: unknown; // surat lamaran dari draf
}

/**
 * DraftNotSendableError : draf itu sendiri tidak bisa dikirim (lowongan sudah hilang, surat kosong, id kosong).
 *
 * Pesannya berbahasa Indonesia dan siap tampil (alasan dari buildApprovalPayload). describeApprovalError mengenalinya lewat
 * `instanceof` dan memakai pesan itu apa adanya. Dilempar sebelum ada panggilan jaringan, jadi tidak ada efek ke server.
 */
/** The draft itself cannot be sent (job gone, empty letter). The message is written for the user. */
export class DraftNotSendableError extends Error {
  constructor(message: string) { // constructor menerima alasan penolakan
    super(message); // teruskan pesan ke Error bawaan
    this.name = "DraftNotSendableError"; // nama kelas supaya bisa dikenali lewat instanceof
  }
}

// Union literal: nilainya hanya salah satu dari tiga teks itu. TypeScript menolak nilai lain saat build.
/** Hasil sinkron surat: "synced" terkirim, "skipped" tidak ada yang perlu disinkron, "failed" server menolak atau tidak terjangkau. */
export type CoverLetterSyncResult = "synced" | "skipped" | "failed";

/**
 * syncPendingApprovalCoverLetter : kirim surat terbaru ke persetujuan pending lewat backend.
 *
 * Parameter: approvalId (boleh null/undefined atau "pending" = penampung, bukan id sungguhan); coverLetter = surat terbaru.
 * Nilai kembali: Promise<CoverLetterSyncResult>:
 *   "skipped" = tidak ada yang perlu disinkron (tidak ada id sungguhan, atau surat kosong),
 *   "synced"  = PATCH berhasil, "failed" = server menolak atau tidak terjangkau.
 * Langkah: (1) id kosong atau "pending" -> "skipped"; (2) trim surat, kosong -> "skipped" (server menolak surat kosong dan
 * persetujuan tetap memakai surat lama); (3) PATCH /api/approvals/:id/cover-letter; (4) berhasil -> "synced"; galat apa pun ->
 * dicatat console.warn lalu "failed".
 * Efek samping: satu panggilan jaringan; memperbarui kolom cover_letter persetujuan pending di server.
 * Catatan perilaku: fungsi ini TIDAK PERNAH melempar galat, dan ia juga dipakai sebagai fungsi patchCover untuk
 * syncReturnedPendingCover di requestApprovalForDraft, sehingga hasil "failed" di jalur itu tidak sampai ke pemanggil.
 *
 * Kalau diubah: bila catch dibuang, kegagalan jaringan akan membuat penyimpanan draf tampak gagal padahal draf sudah tersimpan.
 */
/**
 * E2E-04: sinkronkan perubahan surat lamaran ke antrean persetujuan yang masih tertunda.
 * Surat di draf (ai_applications) sudah tersimpan lebih dulu, jadi kegagalan di sini (persetujuan sudah diproses,
 * kedaluwarsa, atau jaringan putus) tidak boleh membuat penyimpanan draf tampak gagal: hasilnya "failed" dan
 * pemanggil memberi tahu pengguna. Surat kosong tidak dikirim, karena server menolaknya dan persetujuan tetap
 * memakai surat sebelumnya.
 */
export async function syncPendingApprovalCoverLetter(approvalId: string | null | undefined, coverLetter: string): Promise<CoverLetterSyncResult> {
  // `!approvalId` menangkap null, undefined, dan teks kosong. "pending" adalah id penampung di UI sebelum persetujuan benar-benar ada.
  if (!approvalId || approvalId === "pending") return "skipped";
  // trim() membuang spasi dan baris kosong di tepi supaya surat yang hanya berisi spasi dianggap kosong.
  const trimmed = coverLetter.trim();
  if (!trimmed) return "skipped"; // surat kosong tidak perlu disinkronkan
  try { // pemanggilan API bisa gagal; galat ditangkap di catch
    await automationApi.updateApprovalCoverLetter(approvalId, trimmed); // PATCH surat ke persetujuan lewat automationApi.updateApprovalCoverLetter (src/services/automationApi.ts)
    return "synced"; // berhasil
  } catch (err) {
    // Galat dicatat di konsol browser saja (untuk debugging); pengguna diberi tahu lewat hasil "failed" yang diterjemahkan pemanggil.
    console.warn("[approval] surat belum tersinkron ke antrean Persetujuan:", err);
    return "failed"; // gagal: dilaporkan sebagai "failed"; pemanggil menampilkan APPROVAL_COVER_SYNC_FAILED
  }
}

// Pesan Indonesia untuk pengguna bila sinkron gagal. Ditampilkan sebagai toast.warning di AIApplyModal.
/** Pesan untuk pengguna bila sinkron surat ke antrean Persetujuan gagal sementara surat di draf sudah tersimpan. */
export const APPROVAL_COVER_SYNC_FAILED = "Surat tersimpan di draf, tetapi antrean Persetujuan belum ikut diperbarui. Buka halaman Persetujuan dan cek suratnya sebelum menyetujui.";

/**
 * describeApprovalError : ubah galat pengajuan menjadi pesan pengguna.
 *
 * Parameter: err = galat yang tertangkap; fallback = pesan cadangan (bawaan "Draf belum bisa diajukan."). Nilai kembali: string.
 * Aturan: DraftNotSendableError memakai pesannya sendiri; selain itu serahkan ke describeApiError (menerjemahkan 401, 403, 409,
 * 429, dan kode backend lainnya). `fallback = "..."` pada parameter = nilai bawaan bila argumen tidak diberikan.
 * Efek samping: tidak ada.
 */
/** Message for a failed approval request: the draft's own reason, else what the server answered. */
export function describeApprovalError(err: unknown, fallback = "Draf belum bisa diajukan."): string {
  return err instanceof DraftNotSendableError ? err.message : describeApiError(err, fallback); // galat milik file ini dipakai pesannya langsung; galat lain diterjemahkan describeApiError
}

/**
 * getPendingApprovalFor : persetujuan pending milik satu draf, atau null bila tidak ada.
 *
 * Parameter: applicationId = ai_applications.id. Nilai kembali: PendingApproval atau null.
 * Langkah: GET /api/approvals/pending (semua persetujuan pending milik pengguna), lalu findPendingApproval menyaring yang
 * application_id-nya cocok, berstatus pending, dan belum kedaluwarsa.
 * Kasus tepi: galat jaringan atau server DILEMPAR ke pemanggil (tidak ditelan); pemanggil memutuskan tampilannya.
 * Efek samping: hanya membaca.
 */
/** The approval this draft is already waiting on, or null. Throws when the pending list cannot be read. */
export async function getPendingApprovalFor(applicationId: string): Promise<PendingApproval | null> {
  return findPendingApproval(await automationApi.getPendingApprovals(), applicationId); // ambil semua persetujuan pending dari backend lalu cari yang cocok dengan lamaran ini
}

/**
 * requestApprovalForDraft : ajukan draf ke antrean Persetujuan, idempoten (aman diulang).
 *
 * Parameter: input = DraftApprovalInput. Nilai kembali: { approval, created }; created false berarti memakai persetujuan
 * pending yang sudah ada, true berarti baru dibuat sekarang.
 * Langkah kerja:
 *   1. buildApprovalPayload memvalidasi dan menyusun isi permintaan. Gagal -> DraftNotSendableError (tanpa panggilan jaringan).
 *   2. Cek daftar pending untuk draf ini. Bila sudah ada: sinkronkan suratnya bila berbeda, lalu kembalikan yang ada
 *      dengan created false. Tidak ada persetujuan baru.
 *   3. Bila belum ada: POST /api/approvals untuk membuat baris pending baru.
 *   4. Server bisa mengembalikan baris pending LAMA milik (user_id, job_id) yang sama dengan surat berbeda; selaraskan lewat
 *      PATCH agar surat yang akan disetujui sama dengan hasil sunting terakhir.
 * Efek samping: bisa membuat baris approval_requests dan/atau mengubah surat di server. Tidak mengirim lamaran apa pun:
 * pengiriman baru terjadi setelah pengguna menyetujui di /approvals.
 * Kasus tepi: galat backend (kuota, 401, 409, dll.) dilempar apa adanya; gunakan describeApprovalError untuk pesannya.
 *
 * Kalau diubah: menghapus pengecekan pending membuat klik ganda menumpuk persetujuan; menghapus penyelarasan surat membuat
 * pengguna yang menyunting surat lalu mengajukan ulang menyetujui surat lama.
 */
/**
 * Send a saved draft to the approval queue (the same call as the "Ajukan ke Persetujuan" button of the AI Apply
 * modal). If the draft already has a pending approval nothing is created: that one is returned with
 * `created: false`, so a second click or a second screen does not queue the same draft twice. When the pending row
 * (found in the list or returned by the idempotent POST) holds a different cover letter than the one being sent,
 * it is aligned once through PATCH /api/approvals/:id/cover-letter before returning.
 * Throws DraftNotSendableError when the draft cannot be sent, and the API error when a call fails.
 */
// KONSEP: inilah pintu masuk human-in-the-loop dari sisi draf. Draf AI belum boleh dikirim; fungsi ini mengubahnya menjadi permintaan persetujuan berstatus pending yang tampil di halaman /approvals. Pengguna lalu menyetujui (approveApplication), baru setelah itu worker atau ekstensi bekerja.
// Contoh input: { applicationId: "a1", jobId: "j1", jobTitle: "Frontend Engineer", company: "PT Contoh", platform: "linkedin", coverLetter: "Yth. ..." }. Contoh output: { approval: { id: "ap9", status: "pending", cover_letter: "..." }, created: true }. Bila sudah ada persetujuan pending untuk lamaran yang sama: created false (tidak membuat kembar).
// Bila gagal: draf tidak layak kirim (mis. surat atau lowongan kosong) -> DraftNotSendableError dengan alasan; API gagal -> ApiError (401, 409, 429, dst.) yang diterjemahkan describeApprovalError. Tidak ada lamaran terkirim pada semua kasus galat.
// Kalau diubah: bila pengecekan existing dihapus, tiap klik "Lamar dengan AI" membuat persetujuan kembar; bila buildApprovalPayload dilewati, draf kosong bisa masuk antrean persetujuan.
export async function requestApprovalForDraft(input: DraftApprovalInput): Promise<{ approval: PendingApproval; created: boolean }> {
  // `built` = { ok: true, payload } atau { ok: false, reason } (union terdiskriminasi: cek `ok` dulu sebelum memakai isinya).
  const built = buildApprovalPayload(input);
  // Gagal validasi: hentikan di sini dengan pesan Indonesia dari reason; tidak ada panggilan jaringan yang dilakukan.
  if (!built.ok) throw new DraftNotSendableError(built.reason);
  // Sudah ada persetujuan pending untuk draf ini? Bila ya, jangan buat lagi.
  const existing = await getPendingApprovalFor(input.applicationId);
  if (existing) { // sudah ada persetujuan pending untuk lamaran ini: jangan buat baru
    // Argumen ke-3 = fungsi PATCH yang disuntikkan (dependency injection) agar fungsi murni itu mudah dites. Argumen ke-4 true
    // = persetujuan ini sudah ada sebelum klik sekarang, jadi created tetap false.
    const synced = await syncReturnedPendingCover(existing, built.payload.cover_letter, syncPendingApprovalCoverLetter, true);
    // Salin surat hasil penyelarasan ke objek `existing` agar layar menampilkan surat terbaru (objek itu dimutasi langsung).
    existing.cover_letter = synced.approval.cover_letter;
    return { approval: existing, created: false }; // kembalikan yang sudah ada dengan penanda created false
  }
  // `as PendingApproval` = pernyataan tipe: jawaban backend dianggap berbentuk PendingApproval (apiFetch bertipe longgar).
  const approval = (await automationApi.createApproval(built.payload)) as PendingApproval;
  // Bila server POST /api/approvals mengembalikan baris pending lama milik (user_id, job_id) dengan
  // surat berbeda dari hasil sunting terbaru di modal, selaraskan via PATCH sebelum selesai.
  return await syncReturnedPendingCover(approval, built.payload.cover_letter, syncPendingApprovalCoverLetter, false);
}

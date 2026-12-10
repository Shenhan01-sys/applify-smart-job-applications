/**
 * ============================================================================================================
 * draftApproval.ts  (src/lib/draftApproval.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Logika murni di sekitar langkah "Ajukan ke Persetujuan": mengubah draf lamaran yang sudah tersimpan (baris tabel
 * ai_applications) menjadi permintaan persetujuan (tabel approval_requests), tanpa membuat dobel. Berisi pemeriksaan
 * "boleh diajukan atau tidak", penyusun isi permintaan (payload) untuk backend, pencari persetujuan pending yang sudah ada,
 * sinkronisasi surat lamaran yang baru disunting, dan pengubah baris draf menjadi bentuk yang dipakai layar draf.
 * Tidak ada panggilan jaringan di file ini; pemanggilan backend dilakukan service yang memakainya.
 *
 * POSISI DI ALUR APPLIFY
 * Ini inti dari prinsip human-in-the-loop: draf AI TIDAK langsung dikirim, ia harus diajukan ke antrean persetujuan dulu
 * (halaman /approvals), baru pengguna menyetujuinya.
 *  - src/components/AIApplyModal.tsx   : canRequestApproval() untuk menampilkan tombol, draftToGenerated() untuk menampilkan draf lama.
 *  - src/routes/applications.tsx       : canRequestApproval() di panel detail Lamaran Saya.
 *  - src/services/approvalService.ts   : requestApprovalForDraft() memakai buildApprovalPayload, findPendingApproval,
 *                                        syncReturnedPendingCover (memanggil backend POST /api/approvals dan
 *                                        PATCH /api/approvals/:id/cover-letter lewat src/services/automationApi.ts).
 * Tes: tests/draftApproval.test.ts dan tests/gel8ApprovalCoverSync.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Setara FormRequest + Service class di Laravel: buildApprovalPayload mirip aturan validasi (`required`) yang mengembalikan pesan
 * error per aturan; findPendingApproval mirip `ApprovalRequest::where('application_id', $id)->where('status','pending')
 * ->where('expires_at','>', now())->first()`, hanya saja dikerjakan pada array yang sudah diunduh dari endpoint
 * GET /api/approvals/pending.
 *
 * DAFTAR ISI
 * - canRequestApproval(status)           : draf boleh diajukan?
 * - PendingApproval                      : bentuk satu baris persetujuan pending.
 * - needsPendingCoverLetterSync(a, text) : surat di server berbeda dari surat terbaru?
 * - syncReturnedPendingCover(...)        : selaraskan surat pada persetujuan pending bila perlu.
 * - findPendingApproval(list, appId, now): cari persetujuan pending yang masih berlaku untuk draf ini.
 * - ApprovalPayload, PayloadResult       : bentuk isi permintaan dan hasil validasinya.
 * - buildApprovalPayload(input)          : validasi dan susun isi POST /api/approvals.
 * - GeneratedView, draftToGenerated(...) : baris draf tersimpan -> bentuk tampilan layar draf.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa frontend memeriksa daftar pending dulu, bukan menyerahkan semuanya ke backend?
 * J: Menurut komentar lama di file ini, POST /api/approvals tidak mencegah dua persetujuan pending untuk draf yang sama
 *    (pada kondisi tertentu), jadi klien memeriksa daftar pending lebih dulu agar klik ganda atau layar kedua tidak membuat dobel.
 * T: Mengapa job_id wajib ada?
 * J: Backend mewajibkannya (galat 400 job_id_required) dan memakainya mencegah persetujuan ganda untuk (user, lowongan) yang sama.
 * T: Apa arti `ok: true | false` pada PayloadResult?
 * J: Pola "hasil beruang dua": bila ok true, payload siap kirim; bila ok false, ada `reason` berupa kalimat Indonesia yang bisa
 *    langsung ditampilkan. Tidak ada exception, jadi pemanggil wajib memeriksa `ok`.
 */

/**
 * Helpers for taking a saved draft (`ai_applications` row) to the approval queue, and for showing a draft that
 * already exists. Used by the AI Apply modal and by the draft detail on the Lamaran Saya page.
 *
 * The approval queue (backend POST /api/approvals) does not stop two pending approvals for the same draft, so the
 * client checks the pending list first.
 *
 * Plain TypeScript with relative imports only, so it runs under `node --test` without a bundler.
 */
// highlightedSkills (dari matchScore.ts) = penyaring daftar skill: hanya skill yang benar-benar ada di profil pengguna yang
// ditampilkan sebagai "skill yang disorot" pada draf (dipakai di draftToGenerated). Akhiran ".ts" eksplisit supaya file ini
// bisa dijalankan langsung oleh `node --test` tanpa bundler.
import { highlightedSkills } from "./matchScore.ts";

/**
 * canRequestApproval: apakah draf dengan status ini boleh diajukan ke persetujuan?
 *
 * Parameter: status bertipe `unknown` (nilai kolom ai_applications.status; belum tentu teks). Nilai kembali: boolean.
 * Aturan: hanya status "draft" atau "ready" (belum terkirim). Status lain (submitted, follow_up, responded, closed), kosong, dan
 * nilai bukan teks semuanya false. Efek samping: tidak ada.
 * Kalau diubah: menambahkan status "submitted" ke daftar akan memunculkan tombol ajukan untuk lamaran yang sudah terkirim,
 * membuka jalan bagi pengiriman ganda. Dipakai AIApplyModal.tsx dan applications.tsx sebagai syarat menampilkan tombolnya.
 */
/** A draft can go to approval while it has not been sent: "draft" or "ready". */
export function canRequestApproval(status: unknown): boolean {
  // Draf boleh diajukan hanya bila statusnya draft atau ready.
  return status === "draft" || status === "ready";
}

/**
 * PendingApproval: bentuk (sebagian) satu baris approval_requests yang dikembalikan backend. Hanya `id` yang wajib; sisanya
 * opsional (`?`) karena backend bisa tidak mengirimnya. `answers` bertipe unknown karena bentuknya tidak dipakai di file ini.
 * - application_id : id draf (ai_applications.id) yang diajukan.
 * - status         : "pending", "approved", "rejected", atau "expired" (di sini hanya "pending" yang penting).
 * - expires_at     : batas waktu persetujuan (teks tanggal ISO); lewat dari ini dianggap kedaluwarsa.
 * - cover_letter   : surat lamaran yang tersimpan pada persetujuan itu.
 */
export interface PendingApproval {
  id: string; // id persetujuan
  application_id?: string | null; // id lamaran terkait
  status?: string; // status persetujuan
  expires_at?: string; // batas waktu persetujuan
  answers?: unknown; // jawaban formulir
  cover_letter?: string | null; // teks surat lamaran
}

/**
 * needsPendingCoverLetterSync: perlukah surat pada persetujuan pending diselaraskan dengan surat terbaru yang disunting pengguna?
 *
 * Parameter: approval (persetujuan pending dari server; boleh null/undefined), wantedLetter (surat yang diinginkan, dari modal).
 * Nilai kembali: boolean. true hanya bila persetujuan punya id sungguhan, server mengirim field cover_letter, dan isinya
 * (setelah di-trim) berbeda dari wantedLetter (setelah di-trim).
 * Kasus tepi: approval kosong, id "pending", atau tanpa field cover_letter -> false. Efek samping: tidak ada.
 * Kalau diubah: bila baris `in` dilepas, persetujuan tanpa field cover_letter dianggap "berbeda" dari surat baru dan terus
 * di-PATCH tanpa perlu.
 */
/**
 * Periksa apakah persetujuan `pending` yang dikembalikan server (dari daftar pending maupun POST idempoten)
 * membawa `cover_letter` berbeda dari surat yang baru disunting di modal.
 */
export function needsPendingCoverLetterSync(approval: PendingApproval | null | undefined, wantedLetter: string): boolean {
  // `approval?.id` = bila approval null/undefined, hasilnya undefined (tanpa galat) sehingga `!undefined` bernilai true -> berhenti.
  // id "pending" adalah nilai penampung, bukan id sungguhan (alasan pastinya tidak tercatat di kode; kemungkinan
  // baris sementara sebelum server membalas), jadi tidak ada yang bisa di-PATCH.
  if (!approval?.id || approval.id === "pending") return false;
  // Operator `in` memeriksa apakah kuncinya ADA di objek. Bila server tidak mengirim field cover_letter sama sekali, kita
  // tidak tahu isinya, jadi tidak menimpa apa pun.
  if (!("cover_letter" in approval)) return false;
  // `?? ""` mengubah null/undefined menjadi teks kosong; String(...) memastikan tipenya teks; trim() membuang spasi tepi
  // agar perbedaan spasi saja tidak memicu sinkronisasi.
  return String(approval.cover_letter ?? "").trim() !== wantedLetter.trim();
}

/**
 * syncReturnedPendingCover: menyelaraskan surat lamaran pada persetujuan pending (bila perlu), lalu melaporkan apakah
 * persetujuan itu baru dibuat atau sudah ada.
 *
 * Parameter
 * - approval       : persetujuan pending dari server (dari daftar pending, atau jawaban POST yang idempoten).
 * - wantedLetter   : surat terbaru dari modal.
 * - patchCover     : FUNGSI yang menerima (id, surat) dan melakukan PATCH ke backend. Fungsi dikirim sebagai argumen
 *                    (dependency injection) agar file ini tetap murni dan mudah dites dengan fungsi palsu.
 * - alreadyPending : true bila persetujuan ini sudah ada sebelum klik sekarang (ditemukan di daftar pending).
 * Nilai kembali: Promise dari `{ approval, created }`. `created` true hanya bila persetujuan benar-benar baru dibuat oleh klik ini.
 *
 * Langkah kerja
 * 1. Rapikan surat terbaru (trim).
 * 2. Bila surat di server berbeda (needsPendingCoverLetterSync): panggil patchCover(id, surat) dan tunggu; kembalikan
 *    persetujuan dengan surat yang sudah diperbarui (`{ ...approval, cover_letter }` = salin objek lalu timpa satu field)
 *    dan created false (yang dikembalikan server adalah baris lama, bukan baru).
 * 3. Bila tidak berbeda: kembalikan persetujuan apa adanya dengan created = !alreadyPending.
 *
 * Kasus tepi: galat dari patchCover tidak ditangkap di sini, jadi menjalar ke pemanggil. Efek samping: satu PATCH ke backend
 * (lewat patchCover) bila surat berbeda.
 * Kalau diubah: bila PATCH dilewati, pengguna yang menyunting surat lalu mengajukan ulang akan mengirim surat LAMA.
 */
/** Alur pengajuan draf murni (dapat diuji langsung tanpa bundler); dipakai `approvalService.ts`. */
export async function syncReturnedPendingCover(
  approval: PendingApproval, // persetujuan yang dikembalikan server
  wantedLetter: string, // surat yang diinginkan pengguna
  patchCover: (id: string, coverLetter: string) => Promise<unknown>, // fungsi untuk memperbarui surat di server
  alreadyPending: boolean, // apakah sudah ada persetujuan yang menunggu sebelumnya
): Promise<{ approval: PendingApproval; created: boolean }> { // hasil: persetujuan dan penanda baru dibuat atau tidak
  // Surat yang diinginkan (di-trim).
  const trimmed = wantedLetter.trim();
  // Surat di persetujuan berbeda dari yang diinginkan:
  if (needsPendingCoverLetterSync(approval, trimmed)) {
    // Perbarui surat di server.
    await patchCover(approval.id, trimmed);
    // Kembalikan persetujuan dengan surat baru; bukan persetujuan baru (created false).
    return { approval: { ...approval, cover_letter: trimmed }, created: false };
  }
  // Tidak perlu sinkron: kembalikan apa adanya; created true bila sebelumnya belum ada yang menunggu.
  return { approval, created: !alreadyPending };
}

/**
 * findPendingApproval: mencari persetujuan pending yang MASIH BERLAKU untuk satu draf di dalam daftar dari backend.
 * Padanan SQL (kalau dikerjakan di MySQL):
 *   SELECT * FROM approval_requests WHERE application_id = :id AND status = 'pending' AND expires_at > NOW() LIMIT 1
 *
 * Parameter
 * - approvals    : data mentah GET /api/approvals/pending (bertipe unknown karena belum divalidasi).
 * - applicationId: id draf yang dicari.
 * - now          : waktu pembanding dalam milidetik; bawaan Date.now(). Dijadikan parameter agar tes bisa memberi waktu palsu.
 * Nilai kembali: baris PendingApproval pertama yang cocok, atau null.
 *
 * Langkah kerja: bukan array atau applicationId kosong -> null. Lalu, untuk tiap elemen, LEWATI (continue) bila: (a) bukan objek,
 * (b) tidak punya id teks yang tidak kosong, (c) application_id berbeda, (d) status ada tetapi bukan "pending", (e) expires_at ada
 * tetapi tidak bisa dibaca sebagai tanggal atau sudah lewat (`t <= now`). Elemen pertama yang lolos dikembalikan.
 * Kasus tepi: bila `status` atau `expires_at` tidak dikirim (undefined), pemeriksaan itu dilewati dan baris dianggap lolos.
 * Efek samping: tidak ada. Kalau diubah: bila pemeriksaan expires_at dibuang, persetujuan yang sudah kedaluwarsa dianggap masih
 * berlaku, sehingga pengguna tidak bisa mengajukan draf baru dan tidak ada yang bisa disetujui.
 */
/**
 * The still-valid pending approval of this draft, from the backend's pending list (GET /api/approvals/pending).
 * Anything else (approved, rejected, expired, another draft, malformed rows) is not a match.
 */
export function findPendingApproval(approvals: unknown, applicationId: string, now: number = Date.now()): PendingApproval | null {
  // Array.isArray juga berfungsi sebagai type guard: sesudahnya `approvals` dikenali TypeScript sebagai array.
  if (!Array.isArray(approvals) || !applicationId) return null;
  // Telusuri tiap persetujuan.
  for (const a of approvals) {
    // `continue` = lompat ke elemen berikutnya. Setiap blok if di bawah menyaring satu jenis baris yang tidak cocok.
    if (!a || typeof a !== "object") continue;
    // Anggap sebagai PendingApproval.
    const row = a as PendingApproval;
    // Lewati yang tanpa id.
    if (typeof row.id !== "string" || !row.id) continue;
    // Lewati yang bukan milik lamaran ini.
    if (row.application_id !== applicationId) continue;
    // Lewati yang statusnya bukan pending.
    if (row.status !== undefined && row.status !== "pending") continue;
    if (row.expires_at !== undefined) {
      // Date.parse mengubah teks tanggal (mis. "2026-12-10T08:00:00Z") menjadi milidetik sejak 1970, atau NaN bila tidak sah.
      const t = Date.parse(row.expires_at);
      // Lewati yang tanggalnya tidak valid atau sudah lewat.
      if (!Number.isFinite(t) || t <= now) continue;
    }
    // Ditemukan: kembalikan.
    return row;
  }
  // Tidak ada: null.
  return null;
}

/**
 * ApprovalPayload: isi (body) permintaan POST /api/approvals. Nama field memakai snake_case karena mengikuti kolom basis data
 * (approval_requests). `platform` boleh null (portal tidak diketahui); lima field lain wajib berisi teks.
 */
export interface ApprovalPayload {
  job_id: string; // id lowongan
  application_id: string; // id lamaran
  job_title: string; // judul lowongan
  company: string; // nama perusahaan
  platform: string | null; // platform (boleh null)
  cover_letter: string; // teks surat lamaran
}

/**
 * PayloadResult: tipe "union terdiskriminasi" (discriminated union). Hasilnya SALAH SATU dari dua bentuk, dibedakan oleh
 * field `ok`: `{ ok: true, payload }` bila validasi lolos, atau `{ ok: false, reason }` bila gagal. Setelah pemanggil
 * memeriksa `if (!built.ok)`, TypeScript otomatis tahu bahwa di cabang lain objeknya punya `payload`.
 */
export type PayloadResult = { ok: true; payload: ApprovalPayload } | { ok: false; reason: string };

/**
 * buildApprovalPayload: memvalidasi masukan dan menyusun isi POST /api/approvals dari sebuah draf dan lowongannya.
 *
 * Parameter: satu objek `input` dengan applicationId (wajib), jobId, jobTitle, company, platform, coverLetter (semua boleh kosong
 * atau bukan teks; bertipe unknown karena datang dari join basis data yang bisa null).
 * Nilai kembali: PayloadResult (lihat di atas).
 *
 * Langkah kerja (urutan pemeriksaan menentukan pesan yang muncul lebih dulu)
 * 1. Rapikan judul dan perusahaan (trim bila teks, selain itu ""); surat dibiarkan apa adanya.
 * 2. applicationId kosong -> gagal "Draf ini belum punya id".
 * 3. Judul atau perusahaan kosong -> gagal "Lowongan untuk draf ini sudah tidak ada" (kolom approval_requests.job_title dan
 *    company bersifat NOT NULL, jadi tanpa keduanya tidak bisa disimpan).
 * 4. Surat kosong atau hanya spasi -> gagal "Surat lamaran draf ini kosong".
 * 5. jobId kosong -> gagal dengan pesan yang sama seperti langkah 3 (backend menolak tanpa job_id).
 * 6. Lolos -> `{ ok: true, payload }`; platform dijadikan null bila kosong atau bukan teks.
 *
 * Efek samping: tidak ada. Kalau diubah: urutan langkah 3 dan 5 memakai pesan identik, jadi menukar urutannya tidak mengubah
 * pesan; tetapi melepas langkah 5 membuat backend menjawab 400 job_id_required dengan pesan teknis.
 */
/**
 * Body for POST /api/approvals from a draft and its job. approval_requests.job_title and company are NOT NULL, so a
 * draft whose job is gone (deleted, or not joined) cannot be sent, and the reason says so.
 */
export function buildApprovalPayload(input: {
  applicationId: string; // id lamaran
  jobId?: string | null; // id lowongan
  jobTitle?: unknown; // judul lowongan
  company?: unknown; // nama perusahaan
  platform?: unknown; // platform
  coverLetter?: unknown; // surat lamaran
}): PayloadResult { // hasil: payload siap kirim atau alasan penolakan
  // Judul lowongan (di-trim).
  const jobTitle = typeof input.jobTitle === "string" ? input.jobTitle.trim() : "";
  // Perusahaan (di-trim).
  const company = typeof input.company === "string" ? input.company.trim() : "";
  // Surat (apa adanya).
  const coverLetter = typeof input.coverLetter === "string" ? input.coverLetter : "";
  // Tanpa id lamaran: belum bisa diajukan.
  if (!input.applicationId) return { ok: false, reason: "Draf ini belum punya id, jadi belum bisa diajukan." };
  // Tanpa judul atau perusahaan: lowongan sudah tidak ada.
  if (!jobTitle || !company) return { ok: false, reason: "Lowongan untuk draf ini sudah tidak ada, jadi draf belum bisa diajukan." };
  // Surat kosong: belum bisa diajukan.
  if (!coverLetter.trim()) return { ok: false, reason: "Surat lamaran draf ini kosong. Isi suratnya dulu sebelum diajukan." };
  // E2E-05: backend mewajibkan job_id (400 job_id_required) dan memakainya untuk mencegah persetujuan ganda.
  const jobId = typeof input.jobId === "string" ? input.jobId.trim() : "";
  // Tanpa job_id: belum bisa diajukan.
  if (!jobId) return { ok: false, reason: "Lowongan untuk draf ini sudah tidak ada, jadi draf belum bisa diajukan." };
  // Semua valid: kembalikan payload.
  return {
    ok: true, // lolos validasi
    payload: { // isi yang dikirim ke backend
      job_id: jobId, // id lowongan
      application_id: input.applicationId, // id lamaran
      job_title: jobTitle, // judul lowongan
      company, // perusahaan
      platform: typeof input.platform === "string" && input.platform ? input.platform : null, // platform bila berupa teks tidak kosong, selain itu null
      cover_letter: coverLetter, // surat lamaran
    },
  };
}

/**
 * GeneratedView: bentuk data yang dipakai layar draf untuk menampilkan draf (baik baru dibuat AI maupun yang sudah tersimpan).
 * Nama field memakai camelCase (gaya JavaScript), berbeda dari kolom basis data yang snake_case.
 * `Record<string, any>` = objek dengan kunci teks dan nilai bebas (di sini isi CV hasil optimasi).
 */
export interface GeneratedView {
  coverLetter: string; // teks surat
  optimizedCV: Record<string, any>; // CV hasil optimasi (objek)
  tailoredSkills: string[]; // skill yang disorot
  aiNotes: string; // catatan AI
}

/**
 * draftToGenerated: mengubah baris draf tersimpan (ai_applications) menjadi GeneratedView untuk layar draf.
 *
 * Parameter: app (baris dengan kolom cover_letter, optimized_cv, tailored_skills, ai_notes; semuanya bertipe unknown karena
 * bisa null atau berbentuk salah), profileSkills (daftar skill profil pengguna, atau null bila belum dimuat).
 * Nilai kembali: GeneratedView. Kolom yang kosong atau salah bentuk menjadi nilai kosong ("" , {} , []), bukan galat.
 * Langkah kerja: (1) optimized_cv dipakai hanya bila objek biasa (bukan null, bukan array), selain itu `{}`; (2) surat dan catatan
 * dipakai hanya bila teks; (3) tailoredSkills disaring lewat highlightedSkills sehingga hanya skill yang ada di profil yang tampil.
 * Efek samping: tidak ada. Kalau diubah: bila penyaringan skill dilepas, skill karangan AI yang tidak dimiliki pengguna ikut
 * tampil di layar draf (pelanggaran aturan "tidak ada klaim karangan").
 */
/** What the draft screen shows for a draft that is already saved. Missing or badly shaped columns become empty, not errors. */
export function draftToGenerated(
  app: { cover_letter?: unknown; optimized_cv?: unknown; tailored_skills?: unknown; ai_notes?: unknown }, // baris lamaran dari database
  profileSkills: readonly string[] | null = null, // skill profil sebagai pembanding
): GeneratedView { // hasil: tampilan draf
  // Rantai kondisi: objek ada DAN bertipe object DAN bukan array (array juga bertipe "object" di JavaScript, makanya
  // Array.isArray perlu diperiksa terpisah). `as Record<string, any>` = type assertion agar TypeScript menerima bentuknya.
  const cv = app.optimized_cv && typeof app.optimized_cv === "object" && !Array.isArray(app.optimized_cv) ? (app.optimized_cv as Record<string, any>) : {};
  // Susun tampilan draf.
  return {
    coverLetter: typeof app.cover_letter === "string" ? app.cover_letter : "", // surat bila berupa teks, selain itu kosong
    optimizedCV: cv, // CV hasil optimasi (objek)
    // Hanya skill profil, lewat jalur yang sama dengan jendela draf dan Lamaran Saya (temuan 24 dan 34).
    tailoredSkills: highlightedSkills(app.tailored_skills, profileSkills),
    aiNotes: typeof app.ai_notes === "string" ? app.ai_notes : "", // catatan AI bila berupa teks, selain itu kosong
  };
}

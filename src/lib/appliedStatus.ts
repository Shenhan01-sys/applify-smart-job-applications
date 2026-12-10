// STATUS UAT-065: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/appliedStatus.test.ts, tests/e2e/jobs-applied.spec.ts) | E2E BELUM
// Sebelumnya UAT-023 BEKU; dibuka atas izin Hans 4 Des 2026 (REQ-072): posisi berbeda di perusahaan sama tampil sebagai info tanpa memblokir tombol Lamar.
/**
 * Penanda "sudah dilamar" di daftar lowongan (UAT-023, REQ-038, diperbarui UAT-065/REQ-072).
 *
 * Server (POST /api/jobs/applied-status, backend services/applied-status.ts) memakai aturan yang sama dengan penjaga
 * lamaran ganda saat Setujui (409 already_applied): satu lowongan/posisi satu lamaran; posisi berbeda di perusahaan
 * yang sama tetap diperbolehkan (`blocks_apply: false`, tampil sebagai info saja). Berkas ini hanya mengubah jawaban
 * server menjadi teks dan keadaan tombol. Tidak ada aturan perusahaan di sini, supaya tidak ada aturan kedua yang bisa
 * berbeda dari penjaga.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `node --test`. Masukan dari server tidak dipercaya: bentuk yang
 * rusak tidak pernah melempar galat, hanya tidak menghasilkan penanda.
 */

/*
 * ===========================================================================
 * appliedStatus.ts : lencana "sudah dilamar" dan keadaan tombol "Lamar dengan AI"
 * ===========================================================================
 *
 * PERAN FILE
 * Server Applify menjawab pertanyaan "dari daftar lowongan ini, mana yang sudah pernah dilamar atau sedang diproses?".
 * File ini mengubah jawaban mentah (JSON) itu menjadi dua hal yang siap dipakai layar:
 *   (1) teks lencana (badge) yang tampil di kartu lowongan, dan
 *   (2) keadaan tombol "Lamar dengan AI" (aktif atau nonaktif, teksnya apa, alasannya apa).
 * Semua fungsi di sini murni (pure function): masukan yang sama selalu memberi keluaran yang sama, tanpa jaringan,
 * tanpa DOM, tanpa Supabase. Itu sebabnya file ini bisa diuji dengan `node --test` tanpa browser
 * (lihat tests/appliedStatus.test.ts).
 *
 * POSISI DI ALUR APPLIFY
 *   1. src/routes/jobs.tsx (halaman /jobs) memuat daftar lowongan lalu memanggil automationApi.getAppliedStatus().
 *   2. src/services/automationApi.ts memecah daftar id lowongan per APPLIED_STATUS_CHUNK (300 id), mengirim
 *      POST /api/jobs/applied-status ke backend (backend/services/applied-status.ts), lalu membersihkan
 *      jawabannya dengan parseAppliedStatuses() dari file ini.
 *   3. Peta hasilnya (id lowongan -> JobAppliedStatus) diturunkan ke src/components/JobCard.tsx dan
 *      src/components/AIApplyModal.tsx. Keduanya memanggil appliedView() untuk mendapat lencana + keadaan tombol.
 *   4. src/components/AppliedMarkers.tsx hanya menggambar AppliedView yang dihasilkan di sini.
 * Aturan "boleh melamar atau tidak" TIDAK diputuskan di file ini, tetapi di server (sama dengan penjaga 409
 * already_applied saat Setujui di /approvals). Di sini hanya menerjemahkan jawaban server.
 *
 * ANALOGI LARAVEL/MYSQL
 * Backend = controller yang menjalankan query lalu membalas JSON. File ini = lapisan "presenter" di sisi tampilan,
 * mirip accessor Eloquent atau API Resource yang mengubah data mentah jadi teks siap tampil. Fungsi parse* mirip
 * `$request->validate()` tetapi versi longgar: data rusak dibuang dan tidak melempar galat.
 *
 * DAFTAR ISI
 *   AppliedSentMarker, AppliedProgressMarker, JobAppliedStatus, AppliedStatusMap : tipe jawaban server
 *   parseSent, parseProgress, parseAppliedStatuses : membersihkan JSON server yang tidak dipercaya
 *   AppliedBadge, AppliedView, EMPTY_APPLIED_VIEW : tipe dan nilai keluaran untuk tampilan
 *   sentJobText, sentCompanyText, priorDetail : pembuat kalimat lencana
 *   APPLIED_STAGE_TEXT, PROGRESS_LINK, SAME_JOB_REASON, SAME_COMPANY_REASON, SAME_COMPANY_WARNING,
 *     CONTINUE_APPLICATION_LABEL : teks tetap
 *   appliedView : fungsi utama, status satu lowongan -> AppliedView
 *   APPLIED_LOAD_ERROR, APPLIED_STATUS_CHUNK : pesan galat dan ukuran potongan permintaan
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa aturan "sudah dilamar" tidak dihitung di frontend saja?
 * J: Frontend hanya melihat sebagian data dan bisa kedaluwarsa. Penjaga di server (yang memutuskan saat Setujui)
 *    adalah satu-satunya sumber kebenaran. Kalau frontend punya aturan sendiri, dua aturan bisa berbeda: tombol aktif
 *    tetapi lamarannya ditolak, atau sebaliknya. Berkas ini hanya menerjemahkan jawaban server.
 * T: Apa yang terjadi bila server membalas JSON yang bentuknya salah?
 * J: Tidak ada galat. parseAppliedStatuses mengembalikan peta kosong atau melewati entri rusak, sehingga kartu tampil
 *    tanpa lencana (tombol Lamar bawaan). Kalau yang gagal adalah jaringan atau server, pemanggil (routes/jobs.tsx)
 *    menampilkan APPLIED_LOAD_ERROR supaya "tanpa lencana" tidak disalahartikan sebagai "belum dilamar".
 * T: Beda `sent` dan `in_progress` apa?
 * J: `sent` = lamaran sudah terkirim (di tabel applications, status submitted). `in_progress` = ada draf atau
 *    persetujuan yang belum terkirim (tahap pending_approval, ready, atau draft). Keduanya bisa ada bersamaan.
 * T: Boleh melamar posisi lain di perusahaan yang sudah pernah dilamar?
 * J: Boleh (keputusan 4 Des 2026). Server mengirim `blocks_apply: false` untuk kasus itu, jadi appliedView hanya
 *    menampilkan lencana kuning dan peringatan, tombol Lamar tetap aktif. Yang diblokir hanya lowongan yang sama.
 */

/**
 * Penanda bahwa lamaran sudah TERKIRIM. Bentuknya sama dengan objek `sent` di jawaban server.
 *
 * - kind "same_job": lowongan/posisi ini sendiri sudah dilamar.
 * - kind "same_company": lowongan lain di perusahaan yang sama sudah dilamar (hanya info, tidak memblokir).
 *
 * `interface` di TypeScript hanya bentuk data saat kompilasi (mirip definisi kolom di migration); tidak ada
 * kodenya yang ikut berjalan di browser.
 */
export interface AppliedSentMarker {
  kind: "same_job" | "same_company"; // jenis penanda: lowongan sama atau perusahaan sama
  submitted_at: string | null; // waktu kirim (teks ISO)
  /** Tanggal WIB berbahasa Indonesia dari server ("29 November 2026"); kosong bila tanggal tidak terbaca. */
  date_label: string;
  /** Nama perusahaan seperti yang dilihat pengguna pada kartu ini. */
  company: string;
  /** Hanya same_company: lowongan yang sudah dilamar. */
  prior_company: string | null;
  prior_title: string | null; // judul lowongan yang sudah dilamar
  application_id: string; // id lamaran yang sudah terkirim
}

/**
 * Tahap lamaran yang belum terkirim (union type: nilainya hanya boleh salah satu dari tiga string ini).
 * - pending_approval: menunggu pengguna menekan Setujui di /approvals.
 * - ready: sudah disetujui, siap dikirim tetapi belum terkirim.
 * - draft: draf sudah dibuat tetapi belum diajukan ke antrean persetujuan.
 */
export type AppliedStage = "pending_approval" | "ready" | "draft";

/**
 * Penanda lamaran yang SEDANG berjalan (belum terkirim). `application_id` dan `approval_id` bisa null karena
 * server tidak selalu punya keduanya (misalnya draf belum punya approval). `expires_at` = batas waktu persetujuan.
 */
export interface AppliedProgressMarker {
  stage: AppliedStage; // tahap lamaran yang sedang berjalan
  application_id: string | null; // id lamaran
  approval_id: string | null; // id persetujuan
  expires_at: string | null; // batas waktu persetujuan
}

/**
 * Status satu lowongan sesuai jawaban server (satu "baris" hasil, jika dibayangkan sebagai tabel).
 * Dibentuk oleh parseAppliedStatuses dan dibaca oleh appliedView.
 * Catatan: `guard_applies` ikut dibaca dari server tetapi appliedView di file ini tidak memakainya
 * (pembacaan nilainya dibuktikan oleh tests/appliedStatus.test.ts).
 */
export interface JobAppliedStatus {
  sent: AppliedSentMarker | null; // penanda sudah terkirim (atau null)
  in_progress: AppliedProgressMarker | null; // penanda sedang berjalan (atau null)
  /** Tombol "Lamar dengan AI" sebaiknya dinonaktifkan: drafnya pasti ditolak saat Setujui. */
  blocks_apply: boolean;
  /** Penjaga kirim berlaku di kanal lowongan ini (worker atau ekstensi). */
  guard_applies: boolean;
}

/**
 * Peta id lowongan -> status. `Record<string, X>` artinya objek dengan kunci string bebas dan nilai bertipe X
 * (mirip array asosiatif PHP: `[$jobId => $status]`). Lowongan tanpa penanda tidak ada di peta ini.
 */
export type AppliedStatusMap = Record<string, JobAppliedStatus>;

// Tiga helper kecil untuk "membersihkan" nilai yang tipenya tidak dipercaya (`unknown` = tipe paling aman di
// TypeScript: nilainya apa saja, tetapi harus dicek dulu sebelum dipakai). Padanan di PHP: is_string(), trim(), is_array().
// - str: kembalikan string aslinya, atau "" bila bukan string.
// - strOrNull: kembalikan string hanya bila bukan kosong/spasi saja; selain itu null.
// - isRecord: type guard (`v is Record<...>`): bila true, TypeScript menganggap v objek biasa sehingga propertinya
//   boleh dibaca. Array sengaja ditolak karena di JavaScript array juga bertipe "object".
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null); // teks tidak kosong atau null
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v); // pemeriksa objek biasa (bukan array dan bukan null)

/**
 * Membersihkan satu objek `sent` dari server menjadi AppliedSentMarker yang tipenya pasti benar.
 *
 * Parameter: raw = nilai apa pun (tidak dipercaya).
 * Nilai kembali: AppliedSentMarker, atau null bila bukan objek atau `kind`-nya bukan nilai yang dikenal.
 * Langkah: (1) tolak yang bukan objek, (2) validasi `kind`, (3) susun objek dengan tiap field dibersihkan
 * lewat str/strOrNull sehingga field yang hilang menjadi "" atau null, bukan undefined.
 * Efek samping: tidak ada. Tidak pernah melempar galat.
 * Kalau diubah: bila validasi `kind` dilonggarkan, nilai asing dari server akan lolos sampai ke appliedView dan
 * lencananya tidak tergambar (cabang `if (sent?.kind === ...)` di sana tidak cocok dengan keduanya).
 */
function parseSent(raw: unknown): AppliedSentMarker | null {
  // Bukan objek: null.
  if (!isRecord(raw)) return null;
  // Operator ternary `kondisi ? a : b`. Setelah dua perbandingan `===` di sisi kiri, TypeScript menyempitkan
  // tipe `raw.kind` menjadi union literal "same_job" | "same_company", jadi `kind` bertipe benar tanpa casting.
  const kind = raw.kind === "same_job" || raw.kind === "same_company" ? raw.kind : null;
  // Jenis tidak dikenal: null.
  if (!kind) return null;
  // Susun penanda terkirim dari data mentah.
  return {
    kind, // jenis penanda
    submitted_at: strOrNull(raw.submitted_at), // waktu kirim
    date_label: str(raw.date_label), // label tanggal dari server
    company: str(raw.company), // nama perusahaan
    prior_company: strOrNull(raw.prior_company), // perusahaan lowongan lama
    prior_title: strOrNull(raw.prior_title), // judul lowongan lama
    application_id: str(raw.application_id), // id lamaran
  };
}

/**
 * Sama seperti parseSent, tetapi untuk objek `in_progress` (lamaran yang belum terkirim).
 * Mengembalikan null bila bukan objek atau `stage`-nya bukan salah satu dari tiga tahap yang dikenal.
 * Kalau diubah: menambah tahap baru di server berarti harus menambahkannya juga di AppliedStage,
 * APPLIED_STAGE_TEXT, dan PROGRESS_LINK; kalau tidak, tahap itu dianggap rusak dan lencananya hilang.
 */
function parseProgress(raw: unknown): AppliedProgressMarker | null {
  // Bukan objek: null.
  if (!isRecord(raw)) return null;
  // Tahap hanya boleh salah satu dari tiga nilai sah.
  const stage = raw.stage === "pending_approval" || raw.stage === "ready" || raw.stage === "draft" ? raw.stage : null;
  // Tahap tidak sah: null.
  if (!stage) return null;
  // Susun penanda berjalan.
  return {
    stage, // tahap
    application_id: strOrNull(raw.application_id), // id lamaran
    approval_id: strOrNull(raw.approval_id), // id persetujuan
    expires_at: strOrNull(raw.expires_at), // batas waktu persetujuan
  };
}

/*
 * Penjelasan tambahan parseAppliedStatuses.
 * Tujuan: pintu masuk tunggal untuk jawaban mentah server. Dipanggil di automationApi.getAppliedStatus() untuk
 * setiap potongan (300 id) jawaban, hasilnya digabung dengan Object.assign.
 * Parameter: raw = JSON hasil parse, bentuk yang diharapkan { statuses: { <id lowongan>: { sent, in_progress,
 *   blocks_apply, guard_applies } } }.
 * Nilai kembali: AppliedStatusMap. Bentuk salah total = {} (peta kosong), bukan galat.
 * Langkah: (1) pastikan raw.statuses objek, (2) untuk tiap pasangan [id, nilai], bersihkan sent dan in_progress,
 * (3) lewati lowongan yang dua-duanya kosong, (4) isi blocks_apply dan guard_applies dengan default yang aman.
 * Kalau diubah: menghapus baris `if (!sent && !inProgress) continue;` membuat setiap lowongan dari server masuk ke
 * peta walau tanpa penanda (appliedView tetap membalas tampilan kosong, jadi tidak rusak, hanya peta lebih besar).
 */
/** Jawaban POST /api/jobs/applied-status ({ statuses }) menjadi peta per id lowongan. Bentuk salah = peta kosong. */
export function parseAppliedStatuses(raw: unknown): AppliedStatusMap {
  // `a && b ? x : y`: dua type guard berurutan. Bila lolos keduanya, raw.statuses dijamin objek.
  const statuses = isRecord(raw) && isRecord(raw.statuses) ? raw.statuses : null;
  // Tanpa objek statuses: peta kosong.
  if (!statuses) return {};
  // Wadah hasil.
  const out: AppliedStatusMap = {};
  // Object.entries(obj) = daftar pasangan [kunci, nilai], seperti foreach ($arr as $jobId => $value) di PHP.
  // `[jobId, value]` adalah destructuring: memecah pasangan itu langsung ke dua variabel.
  for (const [jobId, value] of Object.entries(statuses)) {
    // Lewati nilai yang bukan objek.
    if (!isRecord(value)) continue;
    // Penanda terkirim.
    const sent = parseSent(value.sent);
    // Penanda berjalan.
    const inProgress = parseProgress(value.in_progress);
    // Lowongan tanpa penanda sama sekali tidak perlu disimpan di peta.
    if (!sent && !inProgress) continue;
    // Simpan penanda untuk lowongan ini.
    out[jobId] = {
      sent, // penanda terkirim
      in_progress: inProgress, // penanda berjalan
      // `=== true`: hanya boolean true yang memblokir. Nilai lain (hilang, null, "true" string) dianggap tidak
      // memblokir. Itu pilihan aman: tombol tetap aktif, dan server tetap menolak lamaran ganda saat Setujui.
      blocks_apply: value.blocks_apply === true,
      // `!== false`: kebalikannya. Hanya false eksplisit yang berarti "penjaga tidak berlaku"; kalau kosong atau
      // null (server memberi null bila belum ada lamaran terkirim) dianggap penjaga berlaku.
      guard_applies: value.guard_applies !== false,
    };
  }
  // Kembalikan peta hasil.
  return out;
}

/**
 * Jenis warna lencana. AppliedMarkers.tsx memetakannya ke kelas CSS: sent = hijau, company = kuning,
 * progress = biru. (Ini hanya nama nada; warna sebenarnya ditentukan di komponen.)
 */
export type AppliedTone = "sent" | "company" | "progress";

/** Satu lencana yang siap digambar: nada, teks utama, kalimat tambahan, dan tautan opsional. */
export interface AppliedBadge {
  tone: AppliedTone; // nada lencana
  /** Teks lencana, mis. "Sudah dilamar pada 3 Desember 2026". */
  text: string;
  /** Kalimat tambahan di bawah lencana (lowongan yang sebelumnya dilamar), bila ada. */
  detail: string | null;
  /** Tautan status, hanya untuk lamaran yang sedang berjalan. */
  link: { to: "/approvals" | "/applications"; label: string } | null;
}

/**
 * Hasil akhir yang dikonsumsi layar untuk SATU lowongan: daftar lencana + keadaan tombol "Lamar dengan AI".
 * JobCard dan AIApplyModal tinggal membaca field-nya tanpa perlu tahu aturan di baliknya.
 */
export interface AppliedView {
  badges: AppliedBadge[]; // lencana yang akan digambar
  /** Mengganti teks tombol "Lamar dengan AI". null = teks bawaan. */
  applyLabel: string | null;
  /** Tombol dinonaktifkan: drafnya pasti ditolak saat Setujui, jadi kuota AI tidak dipakai. */
  applyDisabled: boolean;
  /** Alasan tombol dinonaktifkan, tampil di dekat tombol. */
  applyReason: string | null;
  /** Peringatan yang tidak memblokir (kanal email atau manual: penjaga tidak dipasang di sana). */
  warning: string | null;
}

/**
 * Tampilan "tidak ada penanda": tanpa lencana, tombol Lamar bawaan dan aktif.
 * Dipakai ulang (satu objek yang sama) untuk setiap lowongan tanpa penanda, supaya tidak membuat objek baru
 * berkali-kali; tes memeriksa identitasnya dengan assert.equal terhadap EMPTY_APPLIED_VIEW.
 */
export const EMPTY_APPLIED_VIEW: AppliedView = { badges: [], applyLabel: null, applyDisabled: false, applyReason: null, warning: null };

/*
 * sentJobText: teks lencana hijau untuk lowongan yang sama. Parameter `Pick<AppliedSentMarker, "date_label">`
 * artinya "objek yang cukup punya field date_label saja" (Pick = ambil sebagian field dari sebuah tipe), sehingga
 * pemanggil boleh mengoper objek penuh maupun objek mini.
 * Kalau diubah: kalimat persis ini dicek oleh tests/appliedStatus.test.ts, jadi tes unit akan gagal bila teksnya berubah.
 */
/** "Sudah dilamar pada 3 Desember 2026"; tanpa tanggal: "Sudah dilamar". */
export function sentJobText(sent: Pick<AppliedSentMarker, "date_label">): string {
  // Dengan tanggal: "Sudah dilamar pada <tanggal>"; tanpa tanggal: "Sudah dilamar".
  return sent.date_label ? `Sudah dilamar pada ${sent.date_label}` : "Sudah dilamar";
}

/** "Sudah melamar ke Cermati pada 4 Desember 2026"; tanpa tanggal: "Sudah melamar ke Cermati sebelumnya". */
export function sentCompanyText(sent: Pick<AppliedSentMarker, "company" | "date_label">): string {
  // `a || b`: kalau nama perusahaan kosong (string kosong dianggap salah), pakai kata pengganti "perusahaan ini".
  const name = sent.company.trim() || "perusahaan ini";
  // Nama perusahaan (cadangan "perusahaan ini"); kalimat dengan atau tanpa tanggal.
  return sent.date_label ? `Sudah melamar ke ${name} pada ${sent.date_label}` : `Sudah melamar ke ${name} sebelumnya`;
}

/*
 * priorDetail: kalimat kecil di bawah lencana kuning ("Lowongan yang dilamar: ...").
 * Langkah: (1) tanpa judul lowongan lama -> null (tidak ada yang bisa ditulis); (2) bandingkan nama perusahaan lama
 * dengan nama perusahaan kartu ini tanpa membedakan huruf besar/kecil; (3) bila sama atau kosong, cukup tulis judulnya,
 * bila beda (mis. nama perusahaan di dua sumber ditulis berbeda) tambahkan "di <perusahaan>".
 * `?.` (optional chaining) = bila prior_title null, hasilnya undefined alih-alih galat.
 * Kalau diubah: mengganti `toLowerCase()` membuat "Dexa Group" dan "DEXA GROUP" dianggap berbeda dan nama
 * perusahaan tertulis dobel di kalimat.
 */
/** Lowongan yang dulu dilamar, bila penulisannya membantu pengguna mengenalinya. */
function priorDetail(sent: AppliedSentMarker): string | null {
  // Judul lowongan lama.
  const title = sent.prior_title?.trim();
  // Tanpa judul: tidak ada detail.
  if (!title) return null;
  // Perusahaan lowongan lama.
  const prior = sent.prior_company?.trim();
  // Dianggap nama sama bila kosong atau sama dengan perusahaan di kartu.
  const sameName = !prior || prior.toLowerCase() === sent.company.trim().toLowerCase();
  // Detail dengan atau tanpa nama perusahaan.
  return sameName ? `Lowongan yang dilamar: ${title}.` : `Lowongan yang dilamar: ${title} di ${prior}.`;
}

/**
 * Teks lencana biru menurut tahap lamaran yang sedang berjalan. `Record<AppliedStage, string>` memaksa
 * kamus ini punya TEPAT tiga kunci (pending_approval, ready, draft); kalau AppliedStage ditambah satu nilai
 * dan kamus ini lupa diisi, TypeScript langsung menolak saat kompilasi.
 */
export const APPLIED_STAGE_TEXT: Record<AppliedStage, string> = {
  pending_approval: "Menunggu persetujuanmu", // teks tahap menunggu persetujuan
  ready: "Lamaran siap dikirim, belum terkirim", // teks tahap siap dikirim
  draft: "Draf sudah dibuat, belum diajukan", // teks tahap draf
};

/**
 * Tautan di lencana biru: ke mana pengguna diarahkan menurut tahap. Persetujuan (menunggu atau siap) di
 * /approvals; draf yang belum diajukan di /applications ("Lamaran Saya"). Tidak diekspor: hanya appliedView
 * yang memakainya. Tipe `to` dibatasi ke dua rute ini agar tidak ada typo path.
 */
const PROGRESS_LINK: Record<AppliedStage, { to: "/approvals" | "/applications"; label: string }> = {
  pending_approval: { to: "/approvals", label: "Buka Persetujuan" }, // tautan ke halaman Persetujuan
  ready: { to: "/approvals", label: "Lihat di Persetujuan" }, // tautan ke halaman Persetujuan
  draft: { to: "/applications", label: "Lihat draf di Lamaran Saya" }, // tautan ke halaman Lamaran Saya
};

/*
 * Teks alasan di dekat tombol Lamar yang dinonaktifkan.
 * - SAME_JOB_REASON: dipakai saat lowongan yang sama sudah terkirim (kasus utama sejak REQ-072).
 * - SAME_COMPANY_REASON: dipakai appliedView hanya bila `sent.kind === "same_company"` DAN `blocks_apply === true`.
 *   Server saat ini hanya mengirim blocks_apply true untuk same_job (backend/services/applied-status.ts), jadi
 *   cabang ini praktis tidak terjangkau dari server terbaru. Tes unit menyebutnya "fallback server lama": bila ada
 *   server versi lama yang masih memblokir same_company, alasannya tetap tersedia. Kalimatnya ("satu lamaran per
 *   perusahaan") bertentangan dengan aturan baru, jadi sebaiknya dibaca sebagai peninggalan.
 */
export const SAME_JOB_REASON =
  "Lamaran ke lowongan ini sudah terkirim. Applify tidak mengirim dua kali ke lowongan yang sama, jadi kuota AI tidak dipakai."; // isi alasan: tidak mengirim dua kali ke lowongan yang sama
// Alasan tombol dinonaktifkan untuk perusahaan yang sama.
export const SAME_COMPANY_REASON =
  "Applify hanya mengirim satu lamaran per perusahaan agar tidak dobel. Draf untuk lowongan ini akan ditolak saat disetujui, jadi kuota AI tidak dipakai."; // isi alasan: satu lamaran per perusahaan
// SAME_COMPANY_WARNING (dijelaskan di atas penanda STATUS agar penanda tetap menempel di kodenya): kalimat peringatan
// kuning yang TIDAK memblokir. Tampil saat perusahaan sama pernah dilamar tetapi posisinya berbeda (blocks_apply false).
// Kalau diubah: hanya mengubah teks; perilaku tombol ditentukan di appliedView.
// STATUS UAT-065: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/appliedStatus.test.ts, tests/e2e/jobs-applied.spec.ts) | E2E BELUM
export const SAME_COMPANY_WARNING =
  "Kamu sudah pernah melamar posisi lain di perusahaan ini. Selama posisinya berbeda, kamu tetap boleh melamar."; // isi peringatan: posisi berbeda tetap boleh dilamar
/** Teks tombol saat sudah ada draf atau persetujuan berjalan: pengguna melanjutkan, bukan membuat draf baru. */
export const CONTINUE_APPLICATION_LABEL = "Lanjutkan lamaran";

/*
 * appliedView : fungsi utama file ini.
 *
 * Tujuan: dari status satu lowongan, tentukan lencana apa yang tampil dan bagaimana tombol "Lamar dengan AI".
 * Parameter: status = JobAppliedStatus dari peta server, atau null/undefined bila lowongan itu tidak ada di peta
 *   (artinya tidak ada penanda).
 * Nilai kembali: AppliedView. Tanpa status atau tanpa sent dan in_progress = EMPTY_APPLIED_VIEW (objek yang sama).
 * Langkah:
 *   1. Tidak ada penanda -> tampilan kosong.
 *   2. Lencana: `sent` same_job -> hijau "Sudah dilamar pada ..."; same_company -> kuning "Sudah melamar ke ...";
 *      `in_progress` -> biru sesuai tahap, dengan tautan ke /approvals atau /applications.
 *   3. Keadaan tombol: bila sudah terkirim DAN blocks_apply -> tombol nonaktif + alasan + label ("Sudah dilamar"
 *      atau "Perusahaan sudah dilamar"). Bila same_company tanpa blokir -> hanya peringatan, tombol tetap aktif.
 *   4. Bila ada draf/persetujuan berjalan dan tombol tidak nonaktif -> label menjadi "Lanjutkan lamaran".
 * Kasus tepi: sent dan in_progress bisa ada bersamaan (dua lencana). Tombol nonaktif menang atas label "Lanjutkan".
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: bila `status.blocks_apply` dihapus dari kondisi pemblokiran, semua lowongan same_company ikut
 *   terblokir dan melanggar keputusan REQ-072 (posisi lain di perusahaan sama harus boleh).
 */
/** Tampilan penanda untuk satu lowongan. Tanpa status = tampilan kosong (tombol Lamar bawaan). */
export function appliedView(status: JobAppliedStatus | null | undefined): AppliedView {
  // Dua keadaan "tidak ada apa-apa": status tidak ada, atau ada tetapi dua penandanya kosong.
  if (!status || (!status.sent && !status.in_progress)) return EMPTY_APPLIED_VIEW;

  // Wadah lencana.
  const badges: AppliedBadge[] = [];
  // Destructuring dengan ganti nama: ambil `sent` apa adanya, dan `in_progress` ditampung sebagai variabel `progress`.
  const { sent, in_progress: progress } = status;

  // `sent?.kind`: tanda tanya titik = jika sent null, hasilnya undefined (tidak melempar galat), jadi dua cabang di
  // bawah otomatis dilewati.
  if (sent?.kind === "same_job") {
    badges.push({ tone: "sent", text: sentJobText(sent), detail: null, link: null }); // lencana: sudah dilamar ke lowongan ini
  } else if (sent?.kind === "same_company") { // perusahaan sama
    badges.push({ tone: "company", text: sentCompanyText(sent), detail: priorDetail(sent), link: null }); // lencana: sudah melamar ke perusahaan ini
  }
  // Ada lamaran berjalan: tambahkan lencana progres.
  if (progress) {
    // Kurung siku pada objek kamus = mencari nilai berdasar kunci, seperti $arr[$stage] di PHP.
    badges.push({ tone: "progress", text: APPLIED_STAGE_TEXT[progress.stage], detail: null, link: PROGRESS_LINK[progress.stage] });
  }

  // `let` karena nilainya bisa diganti di percabangan di bawah; defaultnya = tombol bawaan yang aktif.
  let applyLabel: string | null = null;
  let applyDisabled = false; // tombol aktif di awal
  let applyReason: string | null = null; // tanpa alasan di awal
  let warning: string | null = null; // tanpa peringatan di awal

  // Sudah terkirim dan server menyatakan tombol harus diblokir: matikan tombol.
  if (sent && status.blocks_apply) {
    // Server menyatakan draf baru PASTI ditolak saat Setujui, jadi nonaktifkan tombol agar kuota AI tidak terbuang.
    applyDisabled = true;
    applyLabel = sent.kind === "same_job" ? "Sudah dilamar" : "Perusahaan sudah dilamar"; // label tombol sesuai jenis penanda
    applyReason = sent.kind === "same_job" ? SAME_JOB_REASON : SAME_COMPANY_REASON; // alasan sesuai jenis penanda
  } else if (sent?.kind === "same_company") { // perusahaan sama tetapi tidak memblokir: cukup peringatan
    // Perusahaan sama tetapi posisi lain: tidak memblokir, cukup diberi peringatan.
    warning = SAME_COMPANY_WARNING;
  }
  // Draf atau persetujuan yang sudah ada dibuka kembali (jendela menampilkan draf yang ada tanpa memakai kuota).
  if (!applyDisabled && progress) applyLabel = CONTINUE_APPLICATION_LABEL;

  // Kembalikan tampilan lengkap.
  return { badges, applyLabel, applyDisabled, applyReason, warning };
}

/** Pesan saat penanda gagal dimuat: tidak adanya penanda tidak boleh dibaca sebagai "belum dilamar". */
export const APPLIED_LOAD_ERROR =
  "Penanda lowongan yang sudah dilamar belum bisa dimuat, jadi lowongan tanpa penanda belum tentu belum dilamar. Server tetap menolak lamaran ganda saat Setujui."; // isi pesan: tidak ada penanda tidak berarti belum dilamar

// APPLIED_LOAD_ERROR dipakai routes/jobs.tsx (fungsi loadApplied, blok catch) saat getAppliedStatus melempar galat.
// Penanda lama tetap dipertahankan di layar; pesan ini hanya memperingatkan bahwa daftar mungkin belum lengkap.

/** Bagi daftar id menjadi potongan yang muat satu permintaan (batas server 300 id). */
// Dipakai automationApi.getAppliedStatus dalam loop `for (i = 0; i < ids.length; i += APPLIED_STATUS_CHUNK)`: tiap
// iterasi mengirim ids.slice(i, i + 300). Kalau diubah menjadi lebih besar dari batas server (300), permintaan
// kemungkinan ditolak server; kalau diperkecil, hanya jumlah permintaan yang bertambah.
export const APPLIED_STATUS_CHUNK = 300;

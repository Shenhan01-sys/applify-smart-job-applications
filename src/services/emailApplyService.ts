/*
 * =====================================================================================================
 * emailApplyService.ts : membaca semua data untuk kartu Persetujuan (email, agen, ekstensi) dan mengantre lamaran email
 * =====================================================================================================
 *
 * PERAN FILE
 * Dua fungsi publik. loadEmailApplyData(approvals) membaca, dengan sesi pengguna sendiri, semua bahan yang dibutuhkan halaman /approvals untuk setiap persetujuan
 * yang sudah disetujui: status Gmail, persetujuan yang sudah "terpakai" (terkirim), tugas antrean email terakhir, hasil percobaan agen pengisi formulir atau ekstensi,
 * status klaim kirim, alamat email rekruter yang tertulis di lowongan, alamat halaman lowongan, jalur "tidak diantre" (LinkedIn atau email langsung), mode uji
 * (email sengaja tidak dikirim), dan pratinjau lampiran. enqueueEmailApply(...) memasukkan tugas kirim email ke antrean lewat backend.
 * Hampir semuanya HANYA membaca; satu-satunya penulisan lewat backend (addToQueue). Pembaca hanya mengubah isi tombol di layar; worker tetap pihak yang berwenang.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/approvals.tsx (loadEmailApplyData, memuat dan memuat ulang berkala), src/components/EmailApplyPanel.tsx (enqueueEmailApply),
 *     dan banner Beranda (placementOnly) yang hanya menempatkan kartu ke tab.
 *   - Memanggil: klien Supabase (tabel application_logs, automation_queue, jobs, profiles; semua dibatasi RLS milik pengguna), automationApi (src/services/automationApi.ts:
 *     status Gmail, status klaim, antrean) dan banyak fungsi murni di src/lib: emailApply, agentApplyRows, agentApplyStatus, manualSubmit, approveOutcome,
 *     emailTestMode, emailAttachments, profileDocuments, resumeUpload.
 *   - Tes: banyak tes membaca file ini sebagai teks (emailApply, emailAttachments, emailTestMode, agentApplyStatus, manualSubmit, extensionBridge, dan lainnya).
 *     Karena itu bentuk tulisan kuerinya dijaga. Jangan menyisipkan komentar di tengah rantai pemanggilan select, eq, in.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti sebuah Service yang di satu method menjalankan sekitar delapan kueri Eloquent paralel (Promise.all ~ concurrency, bukan satu per satu), lalu merakit satu objek
 * "view model" (EmailApplyData) untuk Blade. Operator `details->>approval_request_id` = operator JSON PostgreSQL `->>` (ambil nilai kunci JSON sebagai teks), setara
 * `where('details->approval_request_id', ...)` di Eloquent untuk kolom JSON. RLS = global scope otomatis per pengguna.
 *
 * DAFTAR ISI
 *   - isMockMode                  : penanda mode demo.
 *   - EmailApplyData              : bentuk objek hasil (gmail, used, jobs, suggestions, agent, manual, sentAction, jobUrls, testMode, attachmentPlans, ...).
 *   - emptyEmailApplyData         : nilai awal (agentLoading true).
 *   - QUEUE_COLUMNS, QUEUE_TIMING_COLUMNS : kolom yang dibaca dari automation_queue.
 *   - loadAgentApplyRows          : percobaan agen (antrean + log pekerja + log ekstensi) per persetujuan.
 *   - AttachmentProfile, loadAttachmentProfile : profil untuk pratinjau lampiran.
 *   - loadEmailApplyData          : pintu masuk utama pembaca.
 *   - enqueueEmailApply           : memasukkan tugas kirim email ke antrean.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa frontend boleh membaca tabel antrean dan log langsung dari browser?
 *   J: Karena kebijakan RLS (Row Level Security) Postgres hanya mengizinkan pengguna membaca baris miliknya, dan fungsi di file ini tidak menulis. Penulisan antrean
 *      dilakukan backend setelah memeriksa persetujuan; frontend tidak mengirim penanda "sudah disetujui" sendiri.
 *   T: Apa arti `agentKnown` dan `agentLoading`?
 *   J: agentKnown false = status agen belum terbaca (gagal atau belum dimuat), jadi "tidak ada tugas" tidak boleh dianggap benar. agentLoading true = bacaan pertama belum
 *      kembali (layar menulis "Memuat status"), false = sudah kembali atau gagal (layar menulis "Status belum terbaca").
 *   T: Mengapa ada kueri cadangan tanpa kolom heartbeat_at?
 *   J: Kolom heartbeat_at baru ada setelah migrasi. Bila kueri pertama gagal karena kolom itu belum ada (isMissingQueueTimingColumn), kueri diulang tanpa kolom itu
 *      agar status agen tetap terbaca.
 *   T: Apa fungsi placementOnly?
 *   J: Pembaca yang hanya menempatkan kartu ke tab (banner Beranda) tidak butuh status Gmail dan profil, jadi dua bacaan itu dilewati (diganti Promise.resolve(null)).
 */

// Klien Supabase untuk browser: `supabase.from("tabel")` memulai kueri ke Postgres lewat REST; `supabase.auth` = autentikasi.
import { supabase } from "@/lib/supabase";
// Klien HTTP ke backend Fastify: status Gmail, status klaim persetujuan, dan memasukkan tugas ke antrean.
import { automationApi } from "@/services/automationApi";
// Dari src/lib/emailApply.ts: buildEmailApplyRequest (membuat permintaan antrean dari persetujuan dan alamat email), extractRecruiterEmails (mengambil alamat email dari teks lowongan),
// tipe ApprovalLike (bentuk minimal persetujuan) dan EmailQueueRow (bentuk baris antrean email). `type` = hanya tipe, hilang saat build.
import {
  buildEmailApplyRequest, // menyusun permintaan antrean email_apply dari persetujuan dan alamat tujuan
  extractRecruiterEmails, // mengambil alamat email perekrut dari teks deskripsi lowongan
  type ApprovalLike, // tipe bentuk minimal sebuah persetujuan
  type EmailQueueRow, // tipe baris antrean untuk tugas email
// Akhir impor dari lib/emailApply: fungsi bantu dan tipe data apply lewat email.
} from "@/lib/emailApply";
// Tipe satu baris status "agen mengisi formulir" untuk satu persetujuan.
import type { AgentApplyRow } from "@/lib/agentApplyStatus";
// buildAgentApplyRows = menggabungkan tugas antrean, log pekerja, dan log ekstensi menjadi satu baris per persetujuan; isMissingQueueTimingColumn = mengenali galat kolom heartbeat_at belum ada;
// latestQueueJobIds = id tugas antrean terbaru.
import { buildAgentApplyRows, isMissingQueueTimingColumn, latestQueueJobIds } from "@/lib/agentApplyRows";
// manualSentRow = baris status untuk lamaran yang ditandai terkirim oleh pengguna; safeJobUrl = hanya tautan http(s) yang aman, selain itu null.
import { manualSentRow, safeJobUrl } from "@/lib/manualSubmit";
// notQueuedRouteForJob = memutuskan apakah lowongan tidak diantre ke agen ("manual" untuk LinkedIn, "email" untuk lowongan email langsung); `type NotQueuedRoute` = tipenya.
import { notQueuedRouteForJob, type NotQueuedRoute } from "@/lib/approveOutcome";
// Mengenali log email yang dilewati karena pengiriman nyata dimatikan (mode uji).
import { isRealSubmitOffLog } from "@/lib/emailTestMode";
// jobPostingText = menggabungkan teks lowongan; parseSentAttachments = membaca daftar lampiran dari log email terkirim; planEmailAttachments = merencanakan lampiran yang akan dikirim; tipe AttachmentPlan, SentAttachments.
import { jobPostingText, parseSentAttachments, planEmailAttachments, type AttachmentPlan, type SentAttachments } from "@/lib/emailAttachments";
// Pembantu dokumen opsional profil (transkrip, portofolio): nama kolom, daftar jenis, pengenal galat kolom belum ada, dan pembaca path dokumen.
import { DOCUMENT_COLUMN, DOCUMENT_KINDS, isMissingDocumentColumn, parseDocumentPath, type DocumentKind } from "@/lib/profileDocuments";
// Membaca path CV di penyimpanan dari kolom resume_url.
import { parseResumePath } from "@/lib/resumeUpload";

// true bila env VITE_MOCK_MODE persis "true" (env Vite berupa teks).
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Bentuk objek hasil loadEmailApplyData. Semua kunci bertipe `Record<string, X>` = kamus: kunci = id persetujuan (approval id), nilai = X. `Set<string>` = himpunan id unik.
 * Catatan arti: gmail null = status tidak bisa dicek; used = persetujuan yang sudah dikonsumsi pengiriman sukses; jobs = tugas email terbaru per persetujuan; suggestions =
 * saran alamat rekruter (hanya saran); agent = hasil agen terbaru; manual = ditandai terkirim oleh pengguna; testMode = email selesai tanpa kirim karena pengiriman nyata mati.
 */
export interface EmailApplyData {
  /** null = status could not be checked */
  gmail: boolean | null;
  /** Email sender address returned by the connected Gmail status endpoint; never inferred from the login account. */
  gmailEmail: string | null;
  /** approval ids that a successful submission already consumed */
  used: Set<string>;
  /** latest email_apply queue row per approval id */
  jobs: Record<string, EmailQueueRow>;
  /** recruiter addresses found in the job posting, per approval id (suggestions only) */
  suggestions: Record<string, string[]>;
  /** latest apply (form-filling agent) queue row per approval id, with fields filled from its attempt log */
  agent: Record<string, AgentApplyRow>;
  /** approval ids the user marked as sent themselves (application_logs success with details.manual) */
  manual: Set<string>;
  /** application_logs.action of the success row per approval id: "email_apply" (Gmail) or "apply" (agent, extension, or user). */
  sentAction: Record<string, string>;
  /** job posting address (jobs.external_url, http or https only), per approval id: "Buka formulir lowongan" */
  jobUrls: Record<string, string>;
  /** approval ids whose email job finished without sending because real sending is off (test mode, application_logs skipped) */
  testMode: Set<string>;
  /** Lampiran yang akan dikirim, per id persetujuan. Kosong bila profil atau lowongan tidak terbaca (pratinjau saja, bukan syarat kirim). */
  attachmentPlans: Record<string, AttachmentPlan>;
  /** Lampiran yang tercatat pada email yang sudah terkirim (log email_apply success), per id persetujuan. */
  sentAttachments: Record<string, SentAttachments>;
  /** Persetujuan yang tidak diantre ke agen atau ekstensi (LinkedIn, email langsung), dibaca dari data lowongan. */
  notQueued: Record<string, NotQueuedRoute>;
  /** Status agen sudah terbaca dari database. false = belum dimuat atau gagal, jadi "tidak ada tugas" belum berarti apa-apa. */
  agentKnown: boolean;
  /**
   * true = bacaan pertama belum kembali (data awal halaman), false = sudah kembali atau gagal. Dengan agentKnown false,
   * pembeda antara "Memuat status..." dan "Status belum terbaca" (UAT-055). Kosong dibaca false.
   */
  agentLoading?: boolean;
}

/*
 * emptyEmailApplyData(): nilai awal berisi semua kunci kosong dan agentLoading true (halaman menampilkan "memuat" sampai bacaan pertama kembali).
 * Bentuk `() => ({...})` = fungsi panah yang langsung mengembalikan objek (kurung kurawal di dalam kurung biasa = objek, bukan blok kode).
 * Kalau diubah: mengganti agentLoading menjadi false membuat layar sempat menulis "Status belum terbaca" sebelum data tiba.
 */
export const emptyEmailApplyData = (): EmailApplyData => ({ gmail: null, gmailEmail: null, used: new Set(), jobs: {}, suggestions: {}, agent: {}, manual: new Set(), sentAction: {}, jobUrls: {}, testMode: new Set(), attachmentPlans: {}, sentAttachments: {}, notQueued: {}, agentKnown: false, agentLoading: true });

/**
 * What the form-filling agent did for each approval: the latest `apply` job (payload.approval_request_id)
 * and, when its attempt log exists, the outcome the worker recorded (log status, submit check, fields
 * filled, screenshots). The Browser Extension writes its own attempt logs (details.channel = "extension",
 * no queue job); when an approval has both a worker log and an extension log, the newest one wins
 * (buildAgentApplyRows). Read with the user's own session (RLS owner policies). Best effort: an unreadable
 * log only leaves the outcome unknown. Read only: nothing here writes to automation_queue or application_logs.
 */
// QUEUE_COLUMNS = kolom dasar automation_queue yang dibaca; QUEUE_TIMING_COLUMNS (di bawahnya) = kolom penanda tugas macet (heartbeat_at). Dokumentasi di atas menjelaskan fungsi loadAgentApplyRows.
const QUEUE_COLUMNS = "id, job_type, status, error_message, scheduled_at, created_at, payload";
const QUEUE_TIMING_COLUMNS = "heartbeat_at"; // automation_queue production tidak punya updated_at (dicek 2 Des 2026)

/*
 * loadAgentApplyRows(ids): hasil percobaan agen untuk daftar id persetujuan.
 * Nilai kembali: { rows (kamus id -> AgentApplyRow), complete (false bila antrean tidak terbaca) }.
 * Langkah kerja:
 *   1. Dua bacaan paralel: (a) tugas antrean job_type apply atau extension_apply untuk persetujuan itu, terbaru dulu (kolom heartbeat_at ikut dibaca);
 *      (b) log percobaan ekstensi: SELECT status, details, created_at FROM application_logs WHERE action = 'apply' AND details->>'channel' = 'extension'
 *      AND details->>'approval_request_id' IN (ids) ORDER BY created_at DESC LIMIT 500.
 *   2. Bila bacaan (a) gagal karena kolom heartbeat_at belum ada, ulangi tanpa kolom itu.
 *   3. Galat bacaan hanya dicatat (console.warn); data dianggap kosong, tidak dilempar (best effort).
 *   4. Ambil id tugas terbaru lalu baca log pekerja untuk tugas-tugas itu (details->>'queue_job_id' IN (...)).
 *   5. buildAgentApplyRows menggabungkan ketiganya; log yang lebih baru menang bila ada log pekerja dan log ekstensi untuk persetujuan yang sama.
 * `queueQuery(columns)` = fungsi kecil yang membangun kueri dengan kolom berbeda supaya bisa diulang. `payload->>approval_request_id` = nilai kunci JSON di kolom payload.
 * Kalau diubah: mengubah `complete` menjadi selalu true membuat "tidak ada tugas" dianggap benar padahal antrean gagal dibaca (blok izin ekstensi bisa menebak salah).
 */
async function loadAgentApplyRows(ids: string[]): Promise<{ rows: Record<string, AgentApplyRow>; complete: boolean }> {
  // Pembuat query antrean (fungsi supaya bisa dipanggil dua kali dengan daftar kolom berbeda). Padanan SQL: SELECT <kolom> FROM automation_queue WHERE job_type IN ('apply','extension_apply') AND payload->>'approval_request_id' IN (:ids) ORDER BY created_at DESC. Operator ->> membaca field teks dari kolom JSON payload. Kalau diubah: tanpa filter job_type, tugas email ikut terbaca sebagai tugas agen.
  const queueQuery = (columns: string) =>
    // Kueri antrean tugas agen (tabel automation_queue).
    supabase
      // Tabel antrean tugas otomatis.
      .from("automation_queue")
      // Kolom yang dipilih sesuai argumen (dua variasi, lihat catatan di atas).
      .select(columns)
      // Hanya tugas apply dan apply lewat ekstensi.
      // Hanya tugas milik persetujuan di daftar ids.
      .in("job_type", ["apply", "extension_apply"])
      .in("payload->>approval_request_id", ids)
      // Urutkan dari yang terbaru.
      .order("created_at", { ascending: false });
  // Dua query berjalan paralel lewat Promise.all: (1) antrean tugas agen (dengan kolom heartbeat_at; bila kolom itu tidak ada di database, diulang tanpa kolom itu di baris 180), (2) log aksi apply lewat kanal ekstensi. Padanan SQL query 2: SELECT status, details, created_at FROM application_logs WHERE action = 'apply' AND details->>'channel' = 'extension' AND details->>'approval_request_id' IN (:ids) ORDER BY created_at DESC LIMIT 500.
  const [queueFirst, extension] = await Promise.all([
    // heartbeat_at dan updated_at menandai tugas ekstensi yang macet (agentApplyStatus.ts, isExtensionJobStale).
    queueQuery(`${QUEUE_COLUMNS}, ${QUEUE_TIMING_COLUMNS}`),
    // Kueri kedua: log aksi apply lewat ekstensi (tabel application_logs).
    supabase
      // Tabel log aplikasi.
      // Kolom status, rincian, dan waktu yang diambil.
      // Hanya log aksi apply.
      // Hanya log yang dikirim lewat kanal ekstensi.
      // Hanya log milik persetujuan di daftar ids.
      .from("application_logs")
      .select("status, details, created_at")
      .eq("action", "apply")
      .eq("details->>channel", "extension")
      .in("details->>approval_request_id", ids)
      // Urutkan dari yang terbaru.
      .order("created_at", { ascending: false })
      // Batasi 500 baris agar hasil tidak terlalu besar.
      .limit(500),
  ]);
  // Fallback: `queueFirst.error && isMissingQueueTimingColumn(...)` = hanya bila ada galat DAN galat itu karena kolom belum ada. Operator `a ? b : c` memilih hasil ulang atau hasil pertama.
  // Kolom heartbeat_at baru ada setelah migrasi lease: bila belum ada, baca ulang tanpa kolom penanda supaya status agen tetap terbaca.
  const queue = queueFirst.error && isMissingQueueTimingColumn(queueFirst.error) ? await queueQuery(QUEUE_COLUMNS) : queueFirst;
  // Kuerinya gagal bukan berarti halaman gagal: galat hanya dicatat, lalu `queue.error ? [] : (queue.data ?? [])` memakai larik kosong. `??` = nilai cadangan bila null.
  if (queue.error) console.warn("[agentApply] queue lookup skipped:", queue.error.message);
  if (extension.error) console.warn("[agentApply] extension log lookup skipped:", extension.error.message); // galat log ekstensi hanya dicatat (peringatan), halaman tetap jalan
  const queueRows = queue.error ? [] : (queue.data ?? []); // bila query antrean gagal pakai daftar kosong, selain itu datanya (?? [] bila null)
  const extensionLogs = extension.error ? [] : (extension.data ?? []); // sama untuk log ekstensi

  const queueIds = latestQueueJobIds(queueRows); // ambil id tugas antrean terbaru per persetujuan
  let workerLogs: unknown[] = []; // log percobaan worker; mulai kosong
  if (queueIds.length > 0) { // hanya bila ada tugas antrean yang perlu dicari lognya
    // Padanan SQL: SELECT status, details, created_at FROM application_logs WHERE action = 'apply' AND details->>'queue_job_id' IN (:queueIds) ORDER BY created_at DESC. Log ini berisi hasil percobaan worker (terisi, terkirim, gagal) untuk tugas antrean di atas.
    // Kueri log percobaan worker (tabel application_logs).
    // Kolom status, rincian, dan waktu yang diambil.
    // Hanya log aksi apply.
    // Hanya log untuk id tugas antrean terbaru.
    // Urutkan dari yang terbaru.
    const logs = await supabase
      .from("application_logs")
      .select("status, details, created_at")
      .eq("action", "apply")
      .in("details->>queue_job_id", queueIds)
      .order("created_at", { ascending: false });
    if (logs.error) console.warn("[agentApply] attempt log lookup skipped:", logs.error.message); // galat log hanya dicatat, status tetap ditampilkan dari antrean
    else workerLogs = logs.data ?? []; // tanpa galat: simpan log percobaan worker
  }
  // Nilai `complete` = !queue.error: hanya jujur bila antrean berhasil dibaca.
  // Tugas antrean tidak terbaca: "tidak ada tugas" tidak boleh dianggap benar (blok izin ekstensi tidak boleh ikut menebak).
  return { rows: buildAgentApplyRows(queueRows, workerLogs, extensionLogs), complete: !queue.error };
}

// Bentuk profil ringkas untuk pratinjau lampiran: nama, apakah ada CV, dan ekstensi dokumen opsional (pdf/doc/docx) per jenis (transkrip, portofolio).
interface AttachmentProfile {
  name: string | null; // nama lengkap pelamar (untuk surat dan lampiran)
  hasCv: boolean; // true bila pengguna sudah mengunggah CV
  /** Ekstensi dokumen opsional yang tersimpan di profil, null bila tidak ada. */
  documents: Record<DocumentKind, string | null>;
}

/*
 * loadAttachmentProfile(): membaca nama, CV, dan dokumen opsional profil pengguna yang masuk.
 * Langkah: (1) ambil pengguna login (bila tidak ada, null); (2) SELECT full_name, resume_url, transcript_url, portfolio_file_url FROM profiles WHERE id = :uid LIMIT 1
 * (maybeSingle: satu baris atau null); (3) bila kolom dokumen belum ada di database (migrasi belum jalan), ulangi hanya dengan nama dan CV; (4) bila tetap galat, null;
 * (5) untuk tiap jenis dokumen, parseDocumentPath memeriksa path milik pengguna dan regex mengambil ekstensi.
 * Regex `/\.(pdf|docx?)$/` : titik literal, lalu pdf atau doc atau docx (`x?` = x boleh ada), di akhir nama file. `exec(...)?.[1] ?? null` = grup tangkapan pertama atau null.
 * Nilai kembali: objek AttachmentProfile atau null (pratinjau lampiran dilewati). Tidak melempar galat: ada try/catch dan hasil null.
 */
/**
 * Nama, CV, dan dokumen opsional profil pengguna yang masuk, untuk pratinjau lampiran. Kolom dokumen yang belum ada di
 * database (migrasi belum jalan) berarti tidak ada dokumen. Null bila profil tidak terbaca: pratinjau lampiran dilewati.
 */
async function loadAttachmentProfile(): Promise<AttachmentProfile | null> {
  try { // pratinjau lampiran bisa gagal tanpa menggagalkan halaman
    const { data: auth } = await supabase.auth.getUser(); // pengguna login dari sesi
    const userId = auth?.user?.id; // id pengguna; ?. aman bila sesi kosong
    if (!userId) return null; // tanpa login: tidak ada profil
    // Padanan SQL: SELECT full_name, resume_url, transcript_url, portfolio_file_url FROM profiles WHERE id = :userId LIMIT 1. maybeSingle = nol baris menghasilkan null, bukan galat.
    let res: { data: unknown; error: unknown } = await supabase
      // Tabel profil pengguna.
      .from("profiles")
      // Kolom nama dan berkas dokumen yang dibutuhkan.
      .select("full_name, resume_url, transcript_url, portfolio_file_url")
      // Hanya baris profil milik pengguna ini.
      .eq("id", userId)
      // Satu baris profil; nol baris menghasilkan null, bukan galat.
      .maybeSingle();
    if (res.error && isMissingDocumentColumn(res.error)) { // kolom dokumen tambahan belum ada di database (migrasi belum jalan)?
      res = await supabase.from("profiles").select("full_name, resume_url").eq("id", userId).maybeSingle(); // ulangi query tanpa kolom dokumen tambahan (cadangan)
    }
    if (res.error) return null; // galat lain: tidak ada pratinjau
    const row = (res.data ?? {}) as Record<string, unknown>; // baris profil (?? {} bila null)
    const documents = { transcript: null, portfolio: null } as Record<DocumentKind, string | null>; // mulai dengan dokumen kosong
    for (const kind of DOCUMENT_KINDS) { // telusuri tiap jenis dokumen
      const ref = parseDocumentPath(kind, row[DOCUMENT_COLUMN[kind]], userId); // ubah path tersimpan menjadi rujukan sah milik pengguna ini
      documents[kind] = ref ? (/\.(pdf|docx?)$/.exec(ref.fileName)?.[1] ?? null) : null; // simpan hanya ekstensi (pdf, doc, docx) atau null
    }
    return { // kembalikan ringkasan untuk perencana lampiran
      name: typeof row.full_name === "string" ? row.full_name : null, // nama pelamar bila berupa teks
      hasCv: parseResumePath(row.resume_url, userId) !== null, // true bila path CV sah
      documents, // jenis dokumen tambahan
    };
  } catch (err) { // galat apa pun ditangkap
    console.warn("[emailApply] attachment preview skipped:", err); // catat peringatan saja
    return null; // tanpa pratinjau lampiran
  }
}

/*
 * loadEmailApplyData(approvals, options): pintu masuk utama.
 * Parameter: approvals = daftar persetujuan (bentuk minimal ApprovalLike); options.placementOnly = true untuk melewati status Gmail dan profil.
 * Nilai kembali: Promise<EmailApplyData>; kegagalan satu sumber dicatat dan dilewati, tidak dilempar.
 * Langkah kerja:
 *   1. Saring hanya persetujuan berstatus approved; bila kosong atau mode demo, kembalikan data awal (mode demo: Gmail dianggap tersambung).
 *   2. Kumpulkan id persetujuan dan id lowongan unik (`[...new Set(...)]` membuang duplikat; `filter((x): x is string => !!x)` = type guard yang membuang nilai kosong).
 *   3. Delapan bacaan paralel lewat Promise.all (urutan hasil = urutan elemen): status Gmail; log sukses (persetujuan yang sudah terpakai); tugas email terakhir; data lowongan;
 *      hasil agen; status klaim; log email yang dilewati (mode uji); profil untuk lampiran.
 *   4. Isi data: Gmail, email pengirim, status klaim (menimpa atau melengkapi baris agen), persetujuan terpakai beserta aksi dan lampiran terkirim, tanda "ditandai terkirim sendiri",
 *      tugas email, tanda mode uji, saran alamat rekruter, alamat halaman lowongan, jalur tidak diantre, dan rencana lampiran.
 * Padanan SQL singkat:
 *   - log sukses: SELECT action, details, created_at FROM application_logs WHERE status = 'success' AND details->>'approval_request_id' IN (ids).
 *   - tugas email: SELECT status, error_message, created_at, payload FROM automation_queue WHERE job_type = 'email_apply' AND payload->>'approval_request_id' IN (ids) ORDER BY created_at DESC.
 *   - lowongan: SELECT id, title, description, requirements, responsibilities, external_url, platform_source FROM jobs WHERE id IN (jobIds).
 *   - dilewati: SELECT status, details FROM application_logs WHERE action = 'email_apply' AND status = 'skipped' AND details->>'approval_request_id' IN (ids).
 * Kalau diubah: menghapus penyaringan `status === "approved"` membuat persetujuan yang belum disetujui ikut dicek dan memunculkan tombol kirim.
 */
/**
 * Everything the email action needs for a list of approvals, read with the user's own session (RLS owner
 * policies on application_logs and automation_queue; jobs is readable by any signed-in user):
 * Gmail status, which approvals are already used, the latest email_apply job of each, and addresses
 * written in the posting. The worker stays the authority: a stale answer here only changes what the button
 * says, never what the worker accepts.
 *
 * placementOnly: pembaca yang hanya menempatkan kartu ke tab (banner Beranda) tidak butuh status Gmail dan profil untuk
 * pratinjau lampiran, jadi dua bacaan itu dilewati. Data yang dipakai `placementContextFromData` tetap sama persis.
 */
// KONSEP: satu fungsi mengumpulkan SEMUA data yang dibutuhkan kartu persetujuan yang sudah disetujui: status Gmail, log kirim, antrean email, data lowongan, status agen, klaim terkunci, log "dilewati" (mode uji), dan profil untuk rencana lampiran. Delapan query berjalan paralel agar halaman cepat. Tiap query toleran: bila gagal hanya dicatat dan bagian itu kosong, halaman tidak ikut mati.
// Contoh output: { gmail: true, gmailEmail: "a@x.com", used: Set{"ap1"}, jobs: { ap2: { status: "completed" } }, suggestions: { ap3: ["hr@perusahaan.co.id"] }, agent: {...}, attachmentPlans: {...}, ... } (bentuk lengkap ada di EmailApplyData di atas).
// Bila gagal: query individual yang gagal menghasilkan bagian kosong dan agentKnown false (UI menampilkan status agen "belum diketahui", bukan salah). Kalau diubah: bila Promise.all diganti await berurutan hasilnya sama tetapi halaman lebih lambat (delapan kali tunggu); bila satu query dibiarkan melempar, seluruh halaman Persetujuan gagal dimuat.
export async function loadEmailApplyData(approvals: ApprovalLike[], options: { placementOnly?: boolean } = {}): Promise<EmailApplyData> {
  const approved = approvals.filter((a) => a.status === "approved"); // hanya persetujuan yang sudah disetujui yang punya data kirim
  const data = { ...emptyEmailApplyData(), agentLoading: false }; // mulai dari data kosong; sebar objek lalu timpa agentLoading
  if (approved.length === 0) return data; // tanpa persetujuan approved tidak ada yang perlu dimuat
  if (isMockMode()) return { ...data, gmail: true, agentKnown: true }; // mode demo: Gmail dianggap terhubung

  const ids = approved.map((a) => a.id); // daftar id persetujuan
  const jobIds = [...new Set(approved.map((a) => a.job_id).filter((x): x is string => !!x))]; // daftar id lowongan unik; filter dengan type guard (x): x is string membuang null

  // agentKnown dikendalikan oleh bacaan agen di dalam Promise.all (diubah dari dalam .then dan .catch di bawah). `let` karena nilainya berganti.
  let agentKnown = true;
  // Urutan hasil Promise.all mengikuti urutan elemen: [gmail, logs, queue, jobs, agent, claimRes, skippedLogs, profile]. Padanan SQL tiap query: logs = SELECT action, details, created_at FROM application_logs WHERE status = 'success' AND details->>'approval_request_id' IN (:ids); queue = SELECT status, error_message, created_at, payload FROM automation_queue WHERE job_type = 'email_apply' AND payload->>'approval_request_id' IN (:ids) ORDER BY created_at DESC; jobs = SELECT id, title, description, ... FROM jobs WHERE id IN (:jobIds); skippedLogs = SELECT status, details FROM application_logs WHERE action = 'email_apply' AND status = 'skipped' AND details->>'approval_request_id' IN (:ids).
  const [gmail, logs, queue, jobs, agent, claimRes, skippedLogs, profile] = await Promise.all([
    // 1) status Gmail (dilewati bila placementOnly).
    options.placementOnly ? Promise.resolve(null) : automationApi.getGmailStatus(),
    // 2) log sukses per persetujuan: penanda "terpakai", aksi apa yang sukses, lampiran yang terkirim, dan tanda ditandai terkirim sendiri.
    supabase.from("application_logs").select("action, details, created_at").eq("status", "success").in("details->>approval_request_id", ids),
    // 3) tugas email_apply terbaru per persetujuan (rantai kueri: select kolom, filter job_type, filter payload, urut terbaru dulu).
    supabase
      // Tabel antrean tugas (kueri ketiga).
      .from("automation_queue")
      // Kolom status, pesan galat, waktu, dan payload.
      .select("status, error_message, created_at, payload")
      // Hanya tugas email_apply.
      .eq("job_type", "email_apply")
      // Hanya tugas milik persetujuan di daftar ids.
      .in("payload->>approval_request_id", ids)
      // Urutkan dari yang terbaru.
      .order("created_at", { ascending: false }),
    // 4) data lowongan untuk saran email, alamat halaman, jalur tidak diantre, dan pratinjau lampiran. Bila tidak ada id lowongan, diganti hasil kosong dengan data larik kosong dan error null (`as any` memaksa tipe agar cocok).
    jobIds.length > 0 ? supabase.from("jobs").select("id, title, description, requirements, responsibilities, external_url, platform_source").in("id", jobIds) : Promise.resolve({ data: [], error: null } as any),
    // 5) hasil agen. .then menyimpan `complete` ke agentKnown dan mengembalikan baris; .catch mencatat galat, menyetel agentKnown false, dan mengembalikan objek kosong.
    loadAgentApplyRows(ids)
      // Berhasil: simpan status lengkap dan kembalikan baris.
      .then((res) => {
        // Tandai apakah data agen lengkap.
        agentKnown = res.complete;
        // Kembalikan baris agen.
        return res.rows;
      })
      // Gagal: data agen dianggap tidak diketahui; halaman tetap jalan.
      // Catat peringatan untuk pemeriksaan.
      .catch((err) => {
        console.warn("[agentApply] status unavailable:", err);
        // Tandai status agen tidak diketahui.
        agentKnown = false;
        // Kembalikan objek kosong sebagai cadangan.
        return {} as Record<string, AgentApplyRow>;
      }),
    // 6) status klaim kirim per persetujuan lewat backend; gagal dianggap tidak ada klaim.
    automationApi.getApprovalClaimStatuses(ids).catch(() => ({ claims: {} })),
    // Email yang tidak dikirim karena mode uji: log email_apply berstatus skipped. Hanya pelengkap tampilan.
    supabase
      // Kueri log email yang dilewati (tabel application_logs).
      .from("application_logs")
      // Kolom status dan rincian.
      .select("status, details")
      // Hanya log aksi email_apply.
      // Hanya yang berstatus skipped.
      .eq("action", "email_apply")
      .eq("status", "skipped")
      // Hanya log milik persetujuan di daftar ids.
      .in("details->>approval_request_id", ids),
    // 8) profil untuk pratinjau lampiran (dilewati bila placementOnly). Elemen ke-7 (log email yang dilewati) ada di atas, dengan komentarnya sendiri.
    options.placementOnly ? Promise.resolve(null) : loadAttachmentProfile(),
  ]);

  // Alamat pengirim Gmail hanya dari jawaban status Gmail (tidak ditebak dari akun login). `typeof ... === "string" && .trim()` memastikan teks tidak kosong.
  data.gmail = gmail ? gmail.gmail === true : null;
  data.gmailEmail = typeof gmail?.email === "string" && gmail.email.trim() ? gmail.email.trim() : null; // alamat Gmail hanya bila berupa teks tak kosong
  // Gabungkan status klaim ke baris agen: `Object.entries` mengubah kamus menjadi pasangan [kunci, nilai]; `claimRes?.claims ?? {}` aman bila kosong. Klaim bernilai "none" dilewati.
  for (const [aid, info] of Object.entries(claimRes?.claims ?? {})) {
    if (!info || info.state === "none") continue; // lewati persetujuan tanpa klaim
    const base = agent[aid] ?? { status: "completed", fields_filled: null }; // baris agen yang sudah ada, atau baris bawaan "completed"
    agent[aid] = { ...base, claim_state: info.state, claim_channel: info.channel }; // tambahkan keadaan klaim dan kanalnya ke baris agen
  }
  data.agent = agent; // simpan peta status agen
  data.agentKnown = agentKnown; // simpan apakah status agen lengkap diketahui

  // Loop atas log sukses: `(row as any)` = pemaksaan tipe (isi kolom JSON details tidak diketahui TypeScript). `details->>approval_request_id` dibaca sebagai details.approval_request_id.
  if (logs.error) console.warn("[emailApply] used-check skipped:", logs.error.message);
  for (const row of logs.data ?? []) { // telusuri log sukses
    const id = (row as any)?.details?.approval_request_id; // id persetujuan di dalam rincian log
    if (typeof id !== "string") continue; // lewati log tanpa id yang sah
    data.used.add(id); // tandai persetujuan ini sudah dipakai (sudah terkirim)
    if (typeof (row as any)?.action === "string" && !data.sentAction[id]) data.sentAction[id] = (row as any).action; // catat aksi pengirim (mis. email_apply) sebagai teks
    // Lampiran yang tercatat worker pada email yang terkirim (baris log email_apply; email lama tidak punya daftarnya).
    if ((row as any)?.action === "email_apply" && !data.sentAttachments[id]) {
      const sent = parseSentAttachments((row as any)?.details); // baca lampiran yang tercatat pada log kirim email
      if (sent) data.sentAttachments[id] = sent; // simpan bila ada
    }
    // Ditandai terkirim oleh pengguna sendiri: kartu menampilkannya sebagai hasil percobaan terbaru, bukan kiriman agen.
    if ((row as any)?.details?.manual === true) {
      data.manual.add(id); // kirim ditandai manual (dikonfirmasi pengguna)
      data.agent[id] = manualSentRow(data.agent[id], (row as any).created_at, (row as any)?.details?.confirmed_by); // ganti baris agen dengan baris "terkirim manual"
    }
  }

  // Tugas email terbaru per persetujuan: hanya baris PERTAMA per id yang disimpan (urutan sudah terbaru dulu).
  if (queue.error) console.warn("[emailApply] queue lookup skipped:", queue.error.message);
  for (const row of queue.data ?? []) { // telusuri baris antrean email
    const id = (row as any)?.payload?.approval_request_id; // id persetujuan di dalam muatan tugas
    if (typeof id === "string" && !data.jobs[id]) data.jobs[id] = { status: (row as any).status, error_message: (row as any).error_message }; // simpan hanya tugas terbaru per persetujuan (baris terbaru sudah di atas karena ORDER BY created_at DESC)
  }

  // Penanda mode uji: log email berstatus skipped.
  if (skippedLogs.error) console.warn("[emailApply] test-mode check skipped:", skippedLogs.error.message);
  for (const row of skippedLogs.data ?? []) { // telusuri log dilewati
    const id = (row as any)?.details?.approval_request_id; // id persetujuan di dalam rincian log
    // Hanya bila tugas emailnya terakhir selesai dan belum ada kiriman sukses: kiriman nyata sesudahnya menghapus tandanya.
    if (typeof id === "string" && isRealSubmitOffLog(row as any) && !data.used.has(id) && data.jobs[id]?.status === "completed") data.testMode.add(id); // mode uji: kirim sungguhan dimatikan, tugas selesai tetapi tidak ada log sukses
  }

  // Empat Map (kamus dengan kunci id lowongan) disiapkan agar pencarian per persetujuan cepat: deskripsi, teks lowongan gabungan, alamat halaman aman, dan baris lowongan utuh.
  const descriptionByJob = new Map<string, string>();
  const textByJob = new Map<string, string>(); // teks lowongan untuk perencana lampiran
  const urlByJob = new Map<string, string>(); // URL aman per lowongan
  const jobById = new Map<string, Record<string, unknown>>(); // baris lowongan per id
  for (const j of jobs.data ?? []) { // telusuri lowongan
    jobById.set((j as any).id, j as Record<string, unknown>); // simpan baris lowongan
    descriptionByJob.set((j as any).id, String((j as any).description ?? "")); // simpan deskripsi
    textByJob.set((j as any).id, jobPostingText(j as Record<string, unknown>)); // simpan teks lowongan gabungan
    const url = safeJobUrl((j as any).external_url); // tautan lowongan disaring (hanya http dan https)
    if (url) urlByJob.set((j as any).id, url); // simpan bila ada
  }
  // Loop terakhir menyusun data per persetujuan: saran email rekruter dari deskripsi, alamat halaman, jalur tidak diantre (platform_source lowongan lebih dulu, baru platform di persetujuan),
  // dan rencana lampiran (hanya bila profil dan teks lowongan ada).
  for (const a of approved) {
    const found = a.job_id ? extractRecruiterEmails(descriptionByJob.get(a.job_id)) : []; // alamat email perekrut dari deskripsi; kosong bila tidak ada lowongan
    if (found.length > 0) data.suggestions[a.id] = found; // simpan saran alamat bila ada
    const url = a.job_id ? urlByJob.get(a.job_id) : undefined; // tautan lowongan untuk persetujuan ini
    if (url) data.jobUrls[a.id] = url; // simpan bila ada
    const job = a.job_id ? jobById.get(a.job_id) : undefined; // data lowongan untuk persetujuan ini
    if (job) { // bila lowongan ada
      // Tentukan apakah lowongan hanya bisa dilamar di luar Applify (route "tidak diantre"); platform diambil dari lowongan, atau dari persetujuan bila kosong.
      const route = notQueuedRouteForJob({
        // Platform: dari lowongan bila ada, selain itu dari persetujuan.
        platform: typeof job.platform_source === "string" && job.platform_source ? job.platform_source : a.platform,
        // URL eksternal lowongan, bila ada.
        external_url: job.external_url as string | null | undefined,
        // Deskripsi lowongan, bila ada.
        description: job.description as string | null | undefined,
      });
      if (route) data.notQueued[a.id] = route; // simpan rute bila ada
    }
    // Pratinjau lampiran: butuh profil dan teks lowongan; tanpa salah satunya, panel tidak menampilkan daftar.
    if (profile && a.job_id && textByJob.has(a.job_id)) {
      // Rencana lampiran email (CV, dokumen tambahan, surat) untuk persetujuan ini; hanya bila profil terbaca dan teks lowongan ada.
      data.attachmentPlans[a.id] = planEmailAttachments({
        // URL CV dari persetujuan.
        resumeUrl: a.resume_url,
        // Apakah profil punya CV.
        profileHasCv: profile.hasCv,
        // Surat lamaran dari persetujuan.
        coverLetter: a.cover_letter,
        // Nama pelamar untuk pratinjau.
        applicantName: profile.name,
        // Teks lowongan; kosong bila tidak ditemukan.
        jobText: textByJob.get(a.job_id) ?? "",
        // Dokumen tambahan dari profil.
        documents: profile.documents,
      });
    }
  }
  return data; // kembalikan semua data terkumpul
}

// enqueueEmailApply(approval, applyEmail, options): memasukkan tugas kirim email ke antrean lewat backend (POST /api/automation/queue).
// Parameter: approval (ApprovalLike), applyEmail (alamat tujuan), options.allowWithoutCv (izinkan tanpa CV). Nilai kembali: Promise dari backend.
// Langkah: (1) buildEmailApplyRequest merakit permintaan dan mengembalikan null bila data belum lengkap atau alamat salah; (2) bila null, lempar Error berpesan Indonesia;
// (3) automationApi.addToQueue mengirim jenis tugas dan muatan. Backend memeriksa persetujuannya; fungsi ini tidak pernah mengirim penanda persetujuan sendiri.
// Kalau diubah: memasukkan penanda persetujuan dari klien akan membuka celah memalsukan persetujuan, karena itu keputusan hanya di backend.
/**
 * Put an email_apply job on the queue through the backend (POST /api/automation/queue). The backend checks
 * the approval; this function never sends an `approved` flag.
 */
export async function enqueueEmailApply(approval: ApprovalLike, applyEmail: string, options: { allowWithoutCv?: boolean } = {}): Promise<unknown> {
  const req = buildEmailApplyRequest(approval, applyEmail, options); // bentuk permintaan antrean; null bila persetujuan atau alamat belum lengkap
  if (!req) throw new Error("Persetujuan atau alamat email belum lengkap."); // gagal dini dengan pesan Indonesia
  return automationApi.addToQueue(req.job_type, req.payload); // masukkan tugas email_apply ke antrean lewat backend (automationApi.addToQueue di src/services/automationApi.ts)
}

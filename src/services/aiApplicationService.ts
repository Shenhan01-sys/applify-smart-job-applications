/*
 * =====================================================================================================
 * aiApplicationService.ts : akses data "lamaran AI" (draf surat lamaran) dan pembuatan draf lewat Edge Function
 * =====================================================================================================
 *
 * PERAN FILE
 * Satu objek layanan (aiApplicationService) berisi semua operasi atas tabel `ai_applications`: membuat draf lamaran dengan AI (memanggil Supabase Edge Function
 * `generate-application`), membaca daftar atau satu lamaran, mengubah surat lamaran, mengubah status (papan Kanban), mencatat hasil akhir, menandai tindak lanjut,
 * dan mengambil pratinjau analisis AI. Di mode demo (VITE_MOCK_MODE) semua operasi memakai larik di memori, tanpa database.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/AIApplyModal.tsx (createDraftWithAnalysis, getDraftForJob, getJobInsights, updateCoverLetter), halaman Lamaran Saya
 *     src/routes/applications.tsx (getApplications, updateStatus, markFollowUpSent, updateCompanyResponse), dan halaman lain yang membaca lamaran.
 *   - Memanggil: klien Supabase (tabel ai_applications dan Edge Function), automationApi.notifyApplicationStatus (backend Fastify, mengumumkan perubahan status),
 *     dan fungsi murni di src/lib (followUp, boardDnd, jobCardData, modelLabel, quotaStatus, draftProgress).
 *   - Edge Function `generate-application` (supabase/functions/generate-application/index.ts) memeriksa kuota bulanan, memilih rantai model menurut paket,
 *     memanggil penyedia model dengan kunci yang disimpan di server, dan menyimpan draf. Frontend tidak pernah memegang kunci model itu.
 *   - Tes: tests/activeApplication.test.ts, boardDnd.test.ts, draftProgress.test.ts, followUp.test.ts, jobFeed.test.ts, modelLabel.test.ts, dan lainnya.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti kelas Service/Repository `ApplicationService` yang membungkus model Eloquent `AiApplication`: `supabase.from("ai_applications").select(...).eq(...)` ~
 * `AiApplication::where(...)->get()`; `.update({...}).eq("id", $id)` ~ `AiApplication::where('id', $id)->update([...])`; `.single()` ~ `->firstOrFail()`;
 * `supabase.functions.invoke("generate-application")` ~ memanggil endpoint controller khusus lewat HTTP. Row Level Security (RLS) Postgres memastikan tiap pengguna
 * hanya melihat barisnya sendiri, mirip global scope `where user_id = auth()->id()`.
 *
 * DAFTAR ISI
 *   - isMockMode, mockAppStore    : penanda mode demo dan penyimpanan tiruan di memori.
 *   - AIApplicationData           : bentuk satu baris ai_applications.
 *   - APPLICATION_STATUSES, ApplicationStatus : enam status resmi lamaran.
 *   - announceStatus              : mengumumkan status ke backend (best effort).
 *   - DraftAnalysis, AIApplicationInput : tipe hasil analisis dan masukan pembuatan draf.
 *   - invokeGenerate              : pembungkus pemanggil Edge Function dengan batas waktu.
 *   - aiApplicationService        : objek berisi semua operasi (createDraft, createDraftWithAnalysis, getApplications, getDraftForJob, getApplication,
 *                                   updateCoverLetter, submitApplication, updateStatus, updateCompanyResponse, scheduleFollowUp, markFollowUpSent,
 *                                   deleteApplication, getJobInsights).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa pembuatan draf lewat Edge Function, bukan langsung dari browser ke penyedia model?
 *   J: Kunci penyedia model dan pemeriksaan kuota harus ada di server. Browser hanya mengirim jobId, mode, dan tone; token akses pengguna dilampirkan otomatis.
 *   T: Kenapa updateStatus menolak status "submitted"?
 *   J: Status Terkirim hanya boleh berasal dari bukti pengiriman agen atau email resmi. assertClientStatusChangeAllowed (src/lib/boardDnd.ts) melempar galat bila
 *      klien mencoba menyetelnya sendiri, supaya data lamaran bisa dipercaya.
 *   T: Apa arti `reused` pada hasil createDraftWithAnalysis?
 *   J: Pengguna sudah punya lamaran aktif untuk lowongan itu; server mengembalikannya tanpa membuat draf baru dan tanpa memakai kuota.
 *   T: Kenapa markFollowUpSent memakai dua pembaruan?
 *   J: Pertama menandai follow_up_sent. Kedua hanya mengubah baris yang statusnya masih follow_up menjadi submitted (dengan filter status), supaya kartu keluar dari
 *      hitungan "perlu tindak lanjut" tanpa mengubah tahap lanjut seperti responded atau closed.
 */

// Klien Supabase untuk browser. Dipakai untuk tabel (supabase.from), autentikasi (supabase.auth), dan Edge Function (supabase.functions).
import { supabase } from "@/lib/supabase";
// Data tiruan untuk mode demo: daftar lamaran, hasil analisis AI palsu, dan id pengguna demo.
import { mockAIApplications, mockAiAnalysis, MOCK_USER_ID } from "@/mocks/mockData";
// Klien HTTP ke backend Fastify; di sini dipakai untuk mengumumkan perubahan status.
import { automationApi } from "@/services/automationApi";
// followUpDueAt() = waktu saran tindak lanjut (sekarang ditambah FOLLOW_UP_DAYS hari, bawaan 4 hari) dalam teks ISO.
import { followUpDueAt } from "@/lib/followUp";
// Penjaga: melempar galat bila klien mencoba menyetel status "submitted" secara langsung.
import { assertClientStatusChangeAllowed } from "@/lib/boardDnd";
// Merapikan larik teks dari jawaban server (membuang nilai bukan teks/kosong) supaya aman ditampilkan.
import { cleanStringList } from "@/lib/jobCardData";
// Mengambil nama model ("penyedia:model") dari jawaban server, atau null bila tidak ada.
import { rawModelUsed } from "@/lib/modelLabel";
// quotaFromEdgeResponse = mengubah bagian kuota di jawaban Edge Function menjadi QuotaSummary (atau null); `type QuotaSummary` = bentuknya (hanya tipe).
import { quotaFromEdgeResponse, type QuotaSummary } from "@/lib/quotaStatus";
// Pembungkus pemanggilan Edge Function dengan batas waktu sisi browser dan pesan galat Indonesia.
import { invokeWithDraftTimeout } from "@/lib/draftProgress";

// true bila variabel env VITE_MOCK_MODE persis "true" (env Vite berupa teks). Dipanggil sebagai fungsi agar dibaca saat dibutuhkan.
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

// mockAppStore: salinan (spread `[...x]`) daftar lamaran tiruan; `let` karena operasi demo mengganti isinya dengan larik baru (map/filter). Hilang saat halaman dimuat ulang.
// In-memory mock store for mock mode
let mockAppStore = [...mockAIApplications];

/**
 * Bentuk satu baris tabel ai_applications. Kolom bertanda `?` boleh kosong. `Record<string, any>` = objek kunci teks bebas (CV hasil optimasi).
 * status = salah satu dari enam nilai (union type): draft, ready, submitted, follow_up, responded, closed.
 */
export interface AIApplicationData {
  id: string; // id lamaran AI (kunci utama ai_applications)
  user_id: string; // id pemilik lamaran (pengguna)
  job_id: string; // id lowongan yang dilamar
  optimized_cv: Record<string, any>; // CV hasil optimasi AI (objek JSON bebas)
  cover_letter: string; // surat lamaran
  tailored_skills: string[]; // skill yang disesuaikan untuk lowongan ini
  ai_notes: string; // catatan AI
  status: "draft" | "ready" | "submitted" | "follow_up" | "responded" | "closed"; // status lamaran: draft, ready, submitted, follow_up, responded, atau closed
  submitted_at?: string; // waktu ditandai terkirim
  follow_up_scheduled?: string; // jadwal tindak lanjut
  follow_up_sent: boolean; // true bila tindak lanjut sudah dilakukan
  company_response?: string; // balasan perusahaan (teks)
  response_received_at?: string; // waktu balasan diterima
  /** Model yang menulis draf (penyedia:model). Null untuk draf sebelum kolom ini ada. */
  model_used?: string | null;
  created_at: string; // waktu baris dibuat
  updated_at: string; // waktu baris terakhir diubah
}

// `as const` membuat larik baca-saja bertipe literal; `(typeof APPLICATION_STATUSES)[number]` = gabungan semua nilainya. Urutan ini juga dipakai papan Kanban.
export const APPLICATION_STATUSES = ["draft", "ready", "submitted", "follow_up", "responded", "closed"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number]; // tipe gabungan string dari daftar di atas; (typeof X)[number] = "semua elemen array"

// announceStatus(id): meminta backend mengumumkan status tersimpan (Telegram/kanal pengguna). Tidak melakukan apa-apa di mode demo. Panggilan sengaja tidak di-await
// dan galat hanya dicatat (console.warn) karena pengumuman bersifat best effort: gagalnya notifikasi tidak boleh menggagalkan penyimpanan status.
/** Tell the backend to announce the saved status on Telegram. Never throws: notification is best effort. */
function announceStatus(id: string) {
  if (isMockMode()) return; // mode demo: tidak ada backend untuk dihubungi
  automationApi.notifyApplicationStatus(id).catch((err) => { // beri tahu backend (tanpa await: berjalan di latar belakang); .catch menangkap galat agar tidak menjadi unhandled rejection
    console.warn("[aiApplicationService] status notification skipped:", err?.message ?? err); // hanya catat peringatan: notifikasi gagal tidak boleh menggagalkan perubahan status
  });
}

// DraftAnalysis: tambahan dari Edge Function di samping draf yang tersimpan (tidak disimpan, hanya tampil di layar): kesenjangan skill, peringatan penjaga mutu,
// nama model, dan kuota bulanan terbaru.
/** What the Edge Function returns next to the saved draft (it is not stored; only the screen shows it). */
export interface DraftAnalysis {
  /** Skills the posting asks for that the profile does not list. An empty list means the model reported none. */
  skillGaps: string[];
  /** Warnings from the quality guard (wrong language, numbers the profile does not support). */
  warnings: string[];
  /** `analysis.modelUsed` as sent ("<provider>:<model>"); null when the response named none. Shown via lib/modelLabel.ts. */
  modelUsed: string | null;
  /** Monthly quota after this draft, as the Edge Function reports it; null when the response had none. */
  quota: QuotaSummary | null;
}

// Masukan pembuatan draf: jobId wajib; tone (nada surat: professional, casual, enthusiastic), highlightStrengths, dan additionalNotes opsional.
export interface AIApplicationInput {
  jobId: string; // id lowongan
  tone?: "professional" | "casual" | "enthusiastic"; // nada surat: professional, casual, atau enthusiastic
  highlightStrengths?: string[]; // kekuatan yang ingin ditonjolkan
  additionalNotes?: string; // catatan tambahan dari pengguna
}

// invokeGenerate(jobId, mode, tone): panggil Edge Function `generate-application`. Parameter: mode "generate" (buat dan simpan draf, memakai 1 kuota bulanan) atau
// "analyze" (hanya pratinjau, tanpa kuota). Nilai bawaan tone = "professional". Nilai kembali: jawaban server bertipe any. Galat (batas waktu, galat server,
// jaringan) dilempar sebagai Error berpesan Indonesia.
/**
 * Calls the server-side `generate-application` Edge Function which enforces the
 * monthly quota, picks the model chain by tier (see lib/planInfo.ts PLAN_MODELS),
 * calls the providers with the keys kept server-side, and (for mode "generate")
 * persists the draft. The user's access token is attached automatically.
 */
// KONSEP: Edge Function = fungsi server kecil milik Supabase yang dipanggil browser lewat supabase.functions.invoke (mirip endpoint API Laravel, tetapi berjalan di Deno milik Supabase). Fungsi generate-application menyusun prompt dari profil dan lowongan, memanggil model AI (rantai model menurut paket), memeriksa kuota bulanan, dan pada mode generate menyimpan draf. Browser tidak pernah memegang kunci AI.
// Contoh input: invokeGenerate("j1", "generate", "professional") mengirim body { jobId: "j1", mode: "generate", tone: "professional" }. Contoh output mode generate: { application: {baris ai_applications}, analysis: { skillGaps, warnings, modelUsed, quota }, reused: false }. Mode analyze: hanya analisis (tanpa menyimpan draf) dan jawabannya memuat analysis dengan coverLetter, matchScore, dan sebagainya.
// Bila gagal: model terlalu lama = Edge Function berhenti sendiri dan browser menyerah sedikit sesudahnya (lib/draftProgress.ts); error server atau jaringan juga berakhir sebagai Error dengan pesan yang bisa ditampilkan modal. Tidak ada draf tersimpan pada kasus galat.
// Kalau diubah: bila nama "generate-application" salah ketik, panggilan gagal (fungsi tidak ditemukan). Bila mode analyze diganti generate, tombol analisis ikut menyimpan draf dan memakai kuota.
async function invokeGenerate(
  jobId: string, // id lowongan yang dibuatkan draf
  mode: "generate" | "analyze", // mode: generate (buat dan simpan draf) atau analyze (hanya analisis)
  tone = "professional" // nada surat; bawaan professional
) {
  // The Edge Function stops its model chain after its own time budget; the browser gives up a little later
  // (lib/draftProgress.ts), so a stuck request ends with the retry message instead of waiting on every model.
  // A timeout, a server error and a network error all end as an Error with a message the modal can show
  // (invokeWithDraftTimeout in lib/draftProgress.ts, covered by tests/draftProgress.test.ts).
  // Tanda `(timeout) => ...` = fungsi yang menerima batas waktu dari pembungkus lalu meneruskannya ke supabase.functions.invoke bersama body { jobId, mode, tone }.
  // Panggil Edge Function generate-application dengan body { jobId, mode, tone }; timeout berasal dari pembungkus invokeWithDraftTimeout (src/lib/draftProgress.ts).
  const data = await invokeWithDraftTimeout((timeout) =>
    supabase.functions.invoke("generate-application", { body: { jobId, mode, tone }, timeout }),
  );
  return data as any; // kembalikan jawaban apa adanya (as any = bentuk jawaban fleksibel)
}

/*
 * Objek layanan: kumpulan method. Karena method createDraft memakai `this.createDraftWithAnalysis`, method harus dipanggil sebagai aiApplicationService.method(...)
 * agar `this` menunjuk objek ini. Semua method berstatus async: mengembalikan Promise, jadi dipanggil dengan await atau .then.
 */
export const aiApplicationService = {
  /**
   * createDraft(input): pintasan yang hanya mengembalikan bagian `application` dari createDraftWithAnalysis. Memakai 1 kuota bulanan (di server).
   * Sepanjang pencarian di src/, tidak ada pemanggil luar untuk method ini (yang dipakai modal adalah createDraftWithAnalysis).
   */
  // Create AI application draft (real AI via Edge Function; consumes 1 monthly quota)
  // CATATAN SIDANG: kode mati. Pencarian src/ (10 Des 2026) tidak menemukan pemanggil method ini; modal memakai createDraftWithAnalysis.
  async createDraft(input: AIApplicationInput): Promise<AIApplicationData> {
    return (await this.createDraftWithAnalysis(input)).application; // ambil hanya bagian application dari hasil lengkap (await di dalam kurung agar properti dibaca setelah Promise selesai)
  },

  /**
   * createDraftWithAnalysis(input): membuat draf lamaran lewat Edge Function.
   * Nilai kembali: { application (baris yang tersimpan), analysis (kesenjangan skill, peringatan, model, kuota), reused }.
   * Langkah: (1) mode demo: tunggu 1,5 detik lalu buat lamaran tiruan di memori; (2) panggil invokeGenerate mode "generate"; (3) bila tidak ada `application`
   * dalam jawaban, lempar Error (pesan dari server atau cadangan); (4) bersihkan tiap bagian analisis; (5) `reused` true hanya bila server menjawab persis true.
   * Efek samping: server memakai 1 kuota bulanan bila draf baru dibuat dan menyimpan baris ke ai_applications. Kalau diubah: menghapus pemeriksaan
   * `res?.application` membuat layar menerima undefined dan error di tempat lain.
   */
  // Same as createDraft, plus the analysis the Edge Function returns next to the draft (skill gaps, warnings).
  // `reused` = true: pengguna sudah punya lamaran aktif untuk lowongan ini, server mengembalikannya dan tidak membuat
  // draf baru (tanpa panggilan model, tanpa kuota). Lihat lib/activeApplication.ts.
  async createDraftWithAnalysis(input: AIApplicationInput): Promise<{ application: AIApplicationData; analysis: DraftAnalysis; reused: boolean }> {
    if (isMockMode()) { // mode demo: buat draf tiruan, tanpa AI sungguhan
      // Menunda 1,5 detik agar mode demo terasa seperti memanggil AI sungguhan (Promise yang selesai setelah setTimeout).
      await new Promise(r => setTimeout(r, 1500));
      const newApp = { // objek draf tiruan
        id: `app-${Date.now()}`, // id tiruan dari waktu
        user_id: MOCK_USER_ID, // pengguna tiruan
        job_id: input.jobId, // lowongan yang diminta
        optimized_cv: mockAiAnalysis.optimizedCV, // CV tiruan
        cover_letter: mockAiAnalysis.coverLetter, // surat tiruan
        tailored_skills: mockAiAnalysis.tailoredSkills, // skill tiruan
        ai_notes: mockAiAnalysis.aiNotes, // catatan AI tiruan
        status: "draft" as const, // status awal draft; as const menjaga tipe literal
        submitted_at: undefined, // belum terkirim
        follow_up_scheduled: undefined, // belum ada jadwal tindak lanjut
        follow_up_sent: false, // tindak lanjut belum dikirim
        company_response: undefined, // belum ada balasan
        response_received_at: undefined, // belum ada waktu balasan
        created_at: new Date().toISOString(), // waktu dibuat sekarang
        updated_at: new Date().toISOString(), // waktu diubah sekarang
        jobs: { title: "New Job", company: "Company" }, // data lowongan tiruan
      };
      mockAppStore = [newApp as any, ...mockAppStore]; // taruh draf baru di depan daftar tiruan (spread menyalin daftar lama)
      return { application: newApp as AIApplicationData, analysis: { skillGaps: [], warnings: [], modelUsed: null, quota: null }, reused: false }; // kembalikan draf tiruan, analisis kosong, reused false
    }

    // `input.tone || "professional"` = pakai nada bawaan bila tone kosong. `res?.error` = optional chaining: aman bila res null.
    const res = await invokeGenerate(input.jobId, "generate", input.tone || "professional"); // panggil Edge Function mode generate; nada bawaan professional
    if (!res?.application) throw new Error(res?.error || "Draf AI belum bisa dibuat. Cek sisa kuota draf dan kelengkapan profilmu, lalu coba lagi."); // jawaban tanpa application = gagal: lempar pesan dari server atau pesan umum (?. dan || sebagai cadangan)
    return { // kembalikan tiga bagian: draf, analisis, penanda reused
      application: res.application as AIApplicationData, // baris draf tersimpan dari server
      analysis: { // bagian analisis dari jawaban
        skillGaps: cleanStringList(res.analysis?.skillGaps), // daftar kesenjangan skill, dibersihkan jadi array string
        warnings: cleanStringList(res.analysis?.warnings), // daftar peringatan, dibersihkan jadi array string
        modelUsed: rawModelUsed(res.analysis?.modelUsed), // nama model dalam bentuk mentah (untuk label di UI)
        quota: quotaFromEdgeResponse(res.quota), // ringkasan kuota dari jawaban server
      },
      reused: res.reused === true, // reused true hanya bila server menjawab persis true
    };
  },

  /**
   * getApplications(): daftar semua lamaran milik pengguna, terbaru dulu, beserta data lowongannya.
   * Padanan SQL: SELECT ai_applications.*, jobs.* FROM ai_applications LEFT JOIN jobs ON jobs.id = ai_applications.job_id WHERE user_id = :uid ORDER BY created_at DESC.
   * Sintaks `select("*, jobs(*)")` = "ambil semua kolom plus relasi jobs" (join otomatis lewat foreign key PostgREST).
   * Kasus tepi: pengguna belum login melempar Error; `data || []` memberi larik kosong bila data null. Hanya membaca.
   */
  // Get all AI applications for user
  async getApplications(): Promise<AIApplicationData[]> {
    if (isMockMode()) { // mode demo
      return mockAppStore as unknown as AIApplicationData[]; // kembalikan daftar tiruan; as unknown as = paksa tipe karena data tiruan bentuknya tidak persis sama
    }

    // Ambil pengguna login. Destructuring bertingkat `{ data: { user } }` mengambil properti data.user dari hasil.
    const { data: { user } } = await supabase.auth.getUser(); // pengguna yang login dari sesi Supabase
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh membaca: lempar galat

    // Padanan SQL: SELECT ai_applications.*, jobs.* FROM ai_applications LEFT JOIN jobs ON jobs.id = ai_applications.job_id WHERE ai_applications.user_id = :userId ORDER BY ai_applications.created_at DESC. select("*, jobs(*)") = embed PostgREST: Supabase otomatis mengikuti foreign key dan menaruh baris lowongan di properti jobs. Padanan Eloquent: AiApplication::with('job')->where('user_id', $id)->latest()->get().
    // Cara lain yang hasilnya sama: dua query terpisah (ai_applications lalu jobs .in("id", ...)) dan digabung di JavaScript (lebih banyak kode, dua kali jalan). Kalau diubah: tanpa .eq("user_id", ...) kode bergantung pada RLS saja; tanpa jobs(*) kartu tidak punya judul dan perusahaan; ascending true membalik urutan.
    const { data, error } = await supabase // kirim query; destructuring { data, error } = pola Supabase (tidak melempar sendiri, galat ada di properti error)
      // Padanan SQL: FROM ai_applications (tabel lamaran AI).
      .from("ai_applications")
      // Padanan SQL: SELECT ai_applications.*, jobs.* (join lewat foreign key).
      .select("*, jobs(*)")
      // Padanan SQL: WHERE user_id = uid; RLS juga membatasi baris.
      .eq("user_id", user.id)
      // Padanan SQL: ORDER BY created_at DESC (terbaru dulu).
      .order("created_at", { ascending: false });

    if (error) throw error; // bila ada galat, lempar agar pemanggil menampilkan keadaan galat
    return data || []; // data null dianggap daftar kosong
  },

  /**
   * getDraftForJob(jobId): draf tersimpan terbaru milik pengguna untuk satu lowongan, atau null bila belum ada.
   * Dipakai jendela Lamar dengan AI agar menampilkan draf yang ada alih-alih membuat baru (satu draf baru memakai satu kuota bulanan).
   * Padanan SQL: SELECT * FROM ai_applications WHERE user_id = :uid AND job_id = :jobId ORDER BY created_at DESC LIMIT 1.
   * Galat kueri dilempar, karena "tidak ada draf" tidak boleh berupa tebakan. `data?.[0]` = elemen pertama bila data ada; `?? null` = null bila tidak ada.
   */
  // The newest saved draft of this user for a job, or null. The AI Apply modal shows it instead of making a new one
  // (a new draft uses one monthly quota). Throws when the lookup fails: "no draft" must never be a guess.
  async getDraftForJob(jobId: string): Promise<AIApplicationData | null> {
    if (isMockMode()) { // mode demo
      return (mockAppStore.find(a => (a as any).job_id === jobId) as unknown as AIApplicationData) ?? null; // cari draf tiruan untuk lowongan ini; ?? null bila tidak ada
    }
    const { data: { user } } = await supabase.auth.getUser(); // pengguna yang login
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh membaca
    // Padanan SQL: SELECT * FROM ai_applications WHERE user_id = :userId AND job_id = :jobId ORDER BY created_at DESC LIMIT 1. Memakai .limit(1) lalu data?.[0] (bukan .single()) supaya nol baris menghasilkan null, bukan galat. Cara lain yang hasilnya sama: .maybeSingle() (nol baris = null, lebih dari satu baris = galat). Kalau diubah: .single() akan melempar galat PGRST116 bila belum ada draf.
    const { data, error } = await supabase // kirim query (lihat padanan SQL di atas)
      // Padanan SQL: FROM ai_applications.
      .from("ai_applications")
      // Padanan SQL: SELECT * (tanpa data lowongan).
      .select("*")
      // Padanan SQL: WHERE user_id = uid.
      .eq("user_id", user.id)
      // Padanan SQL: AND job_id = jobId.
      .eq("job_id", jobId)
      // Padanan SQL: ORDER BY created_at DESC.
      .order("created_at", { ascending: false })
      // Padanan SQL: LIMIT 1, satu baris saja.
      .limit(1);
    if (error) throw error; // bila ada galat, lempar
    return (data?.[0] as AIApplicationData | undefined) ?? null; // ambil baris pertama bila ada, selain itu null
  },

  /**
   * getApplication(id): satu lamaran beserta lowongannya (`job`). `.single()` = harus tepat satu baris, selain itu galat. Tidak ada pemanggil luar yang ditemukan di src/.
   * Mode demo: bila id tidak ditemukan, memakai lamaran pertama sebagai cadangan.
   */
  // Get single application
  // CATATAN SIDANG: kode mati. Tidak ada pemanggil di src/ (pencarian 10 Des 2026); daftar Lamaran memakai getApplications.
  async getApplication(id: string): Promise<AIApplicationData & { job: any }> {
    if (isMockMode()) { // mode demo
      const app = mockAppStore.find(a => a.id === id) || mockAppStore[0]; // cari lamaran tiruan menurut id; bila tidak ada pakai yang pertama
      return { ...app, job: (app as any).jobs } as any; // sebar baris dan tambahkan properti job dari jobs
    }

    // Padanan SQL: SELECT ai_applications.*, jobs.* FROM ai_applications LEFT JOIN jobs ON ... WHERE ai_applications.id = :id (tepat satu baris). .single() melempar galat bila hasilnya bukan tepat satu baris. Padanan Eloquent: AiApplication::with('job')->findOrFail($id).
    const { data, error } = await supabase // kirim query (lihat padanan SQL di atas)
      // Padanan SQL: FROM ai_applications.
      .from("ai_applications")
      // Padanan SQL: SELECT ai_applications.*, jobs.* (dengan join lowongan).
      .select("*, jobs(*)")
      // Padanan SQL: WHERE id = id.
      .eq("id", id)
      // Harus tepat satu baris; nol atau lebih dari satu menjadi galat (mirip firstOrFail).
      .single();

    if (error) throw error; // bila ada galat (termasuk baris tidak ditemukan), lempar
    return data as any; // kembalikan baris tunggal; as any = bentuk gabungan tidak dimodelkan
  },

  /**
   * updateCoverLetter(id, coverLetter): menyimpan surat lamaran yang disunting ke baris lamaran.
   * Padanan SQL: UPDATE ai_applications SET cover_letter = ?, updated_at = now() WHERE id = ? RETURNING *. `.select().single()` sesudah update meminta baris hasil dikembalikan.
   * Kalau diubah: menghapus `.eq("id", id)` membuat pembaruan mengenai semua baris yang boleh diubah RLS (bukan hanya satu lamaran).
   */
  // Update cover letter
  async updateCoverLetter(id: string, coverLetter: string) {
    if (isMockMode()) { // mode demo
      mockAppStore = mockAppStore.map(a => // ganti isi surat pada lamaran yang cocok; map membuat array baru (state tidak diubah langsung)
        a.id === id ? { ...a, cover_letter: coverLetter, updated_at: new Date().toISOString() } : a // baris yang id-nya cocok diganti salinan dengan surat baru; lainnya dibiarkan
      );
      return mockAppStore.find(a => a.id === id); // kembalikan lamaran yang sudah diubah
    }

    // Padanan SQL: UPDATE ai_applications SET cover_letter = :coverLetter, updated_at = now() WHERE id = :id RETURNING *. .select().single() = RETURNING * dan minta tepat satu baris. Padanan Eloquent: AiApplication::findOrFail($id)->update([...]). Kalau diubah: tanpa .eq("id", id) UPDATE mengenai semua baris yang boleh diubah pengguna; tanpa .select().single() hasilnya tidak berisi baris terbaru.
    const { data, error } = await supabase // kirim UPDATE (lihat padanan SQL di atas)
      // Padanan SQL: UPDATE ai_applications.
      .from("ai_applications")
      // Padanan SQL: SET cover_letter = surat baru, updated_at = sekarang.
      .update({ cover_letter: coverLetter, updated_at: new Date().toISOString() })
      // Padanan SQL: WHERE id = id (hanya lamaran ini).
      .eq("id", id)
      // Padanan SQL: RETURNING * (baris hasil dikembalikan).
      .select()
      // Tepat satu baris hasil; galat bila tidak ada.
      .single();

    if (error) throw error; // bila ada galat, lempar
    return data; // kembalikan baris terbaru
  },

  /**
   * submitApplication(id): menandai lamaran Terkirim, mengisi submitted_at, menjadwalkan saran tindak lanjut (followUpDueAt), dan mereset follow_up_sent.
   * Setelah tersimpan, announceStatus memberi tahu backend. Di alur utama Applify, status Terkirim berasal dari bukti pengiriman (agen atau email), bukan klik pengguna;
   * pemanggil luar yang ditemukan hanya satu (cari di src/ sebelum memakai method ini).
   */
  // Submit application (mark as submitted + schedule follow-up + mark job applied)
  // CATATAN SIDANG: kode mati. Tidak ada pemanggil di src/. Komentar di atas yang menyebut satu pemanggil tidak cocok dengan pencarian ini.
  async submitApplication(id: string) {
    if (isMockMode()) { // mode demo
      mockAppStore = mockAppStore.map(a => // tandai lamaran tiruan sebagai terkirim
        a.id === id // hanya baris dengan id yang cocok
          ? { // baris yang cocok diganti salinan
              ...a, // salin semua kolom lama
              status: "submitted", // status baru submitted
              submitted_at: new Date().toISOString(), // catat waktu kirim
              follow_up_scheduled: followUpDueAt(), // jadwalkan tindak lanjut
            }
          : a // baris lain dibiarkan
      );
      return mockAppStore.find(a => a.id === id); // kembalikan lamaran tiruan yang sudah diubah
    }

    // Fungsi ini HANYA mengubah baris ai_applications di database; ia tidak menghubungi portal lowongan (pengiriman sungguhan dikerjakan worker atau ekstensi sesudah persetujuan). Padanan SQL: UPDATE ai_applications SET status = 'submitted', submitted_at = now(), follow_up_scheduled = :tanggalTindakLanjut, follow_up_sent = false WHERE id = :id RETURNING *.
    // Kalau diubah: bila follow_up_sent: false dihapus, lamaran yang pernah ditandai tindak lanjut tetap tampak sudah ditindaklanjuti; bila announceStatus dihapus, notifikasi status tidak terkirim (perubahan status tetap tersimpan).
    const { data, error } = await supabase // kirim UPDATE (lihat padanan SQL di atas)
      // Padanan SQL: UPDATE ai_applications.
      .from("ai_applications")
      // Padanan SQL: SET status, submitted_at, follow_up_scheduled, follow_up_sent.
      .update({
        // Kolom status menjadi submitted.
        status: "submitted",
        // Kolom submitted_at diisi waktu sekarang.
        submitted_at: new Date().toISOString(),
        // Jadwal tindak lanjut dihitung oleh followUpDueAt().
        follow_up_scheduled: followUpDueAt(),
        // Tindak lanjut belum dikirim (reset ke false).
        follow_up_sent: false,
      })
      // Padanan SQL: WHERE id = id.
      .eq("id", id)
      // Padanan SQL: RETURNING *.
      .select()
      // Tepat satu baris hasil; galat bila tidak ditemukan.
      .single();

    if (error) throw error; // bila ada galat, lempar
    announceStatus(id); // minta backend mengirim notifikasi status (tidak ditunggu, galat ditelan)
    return data; // kembalikan baris terbaru
  },

  /**
   * updateStatus(id, status): memindahkan lamaran ke status lain (seret kartu di papan, pembaruan manual).
   * Langkah: (1) tolak status di luar enam nilai resmi; (2) assertClientStatusChangeAllowed menolak "submitted"; (3) mode demo ubah di memori; (4) UPDATE status dan updated_at
   * lalu announceStatus. Padanan SQL: UPDATE ai_applications SET status = ?, updated_at = now() WHERE id = ?.
   * Kalau diubah: menghapus penjaga FE-05 membuat browser bisa menulis status Terkirim tanpa bukti pengiriman.
   */
  // Move an application to another status (board drag, manual updates) and announce it on Telegram.
  // Penjaga tingkat layanan (FE-05): status `submitted` tidak pernah boleh disetel langsung oleh klien browser.
  async updateStatus(id: string, status: ApplicationStatus) {
    if (!APPLICATION_STATUSES.includes(status)) throw new Error(`Status tidak dikenal: ${status}`); // tolak status di luar daftar (jaga dari nilai salah ketik)
    assertClientStatusChangeAllowed(status); // penjaga sisi klien: status tertentu tidak boleh diubah dari browser (lib/boardDnd.ts)
    if (isMockMode()) { // mode demo
      mockAppStore = mockAppStore.map(a => (a.id === id ? ({ ...a, status, updated_at: new Date().toISOString() } as any) : a)); // ubah status lamaran tiruan
      return mockAppStore.find(a => a.id === id); // kembalikan lamaran tiruan yang sudah diubah
    }

    // patch = objek kolom yang akan diubah (hanya status dan updated_at). `Record<string, any>` = objek kunci teks nilai bebas.
    const patch: Record<string, any> = { status, updated_at: new Date().toISOString() }; // isi kolom yang diubah: status dan waktu ubah

    // Padanan SQL: UPDATE ai_applications SET status = :status, updated_at = now() WHERE id = :id RETURNING *. Cara lain yang hasilnya sama: memanggil endpoint backend yang melakukan UPDATE yang sama (aturan transisi status bisa dipusatkan di server). Kalau diubah: bila assertClientStatusChangeAllowed dihapus, papan kanban bisa memindahkan kartu ke status yang seharusnya hanya diubah backend.
    const { data, error } = await supabase // kirim UPDATE (lihat padanan SQL di atas)
      // Padanan SQL: UPDATE ai_applications.
      .from("ai_applications")
      // Padanan SQL: SET status, updated_at (isi dari objek patch).
      .update(patch)
      // Padanan SQL: WHERE id = id.
      .eq("id", id)
      // Padanan SQL: RETURNING *.
      .select()
      // Tepat satu baris hasil.
      .single();

    if (error) throw error; // bila ada galat, lempar
    announceStatus(id); // kirim notifikasi status ke backend (tidak ditunggu)
    return data; // kembalikan baris terbaru
  },

  /**
   * updateCompanyResponse(id, companyResponse): menyimpan hasil akhir (Wawancara, Tawaran, Ditolak) atau catatan bebas di kolom company_response.
   * Teks dirapikan (trim); teks kosong menjadi null, dan response_received_at ikut dikosongkan. Teks berisi mengisi response_received_at dengan waktu sekarang.
   */
  // Simpan hasil akhir (Wawancara/Tawaran/Ditolak) dan catatan bebas pengguna di kolom company_response (UX-P7-04, UX-P7-06).
  async updateCompanyResponse(id: string, companyResponse: string | null) {
    const clean = companyResponse?.trim() ? companyResponse.trim() : null; // teks balasan dipangkas; kosong menjadi null
    const now = new Date().toISOString(); // waktu sekarang dipakai bersama
    if (isMockMode()) { // mode demo
      mockAppStore = mockAppStore.map((a) => // ubah balasan pada lamaran tiruan
        a.id === id // hanya baris dengan id yang cocok
          ? ({ ...a, company_response: clean ?? undefined, response_received_at: clean ? now : undefined, updated_at: now } as any) // isi balasan dan waktu terima (undefined bila dihapus)
          : a // baris lain dibiarkan
      );
      return mockAppStore.find((a) => a.id === id); // kembalikan lamaran tiruan yang sudah diubah
    }
    // Padanan SQL: UPDATE ai_applications SET company_response = :clean, response_received_at = (:clean IS NULL ? NULL : now), updated_at = now WHERE id = :id RETURNING *. Mengosongkan balasan juga mengosongkan waktu terima.
    const { data, error } = await supabase // kirim UPDATE (lihat padanan SQL di atas)
      // Padanan SQL: UPDATE ai_applications.
      .from("ai_applications")
      // Padanan SQL: SET company_response, response_received_at, updated_at.
      .update({
        // Teks balasan yang sudah dirapikan, atau null.
        company_response: clean,
        // Waktu terima hanya bila ada balasan; kosong menjadi null.
        response_received_at: clean ? now : null,
        // Waktu ubah baris ini.
        updated_at: now,
      })
      // Padanan SQL: WHERE id = id.
      .eq("id", id)
      // Padanan SQL: RETURNING *.
      .select()
      // Tepat satu baris hasil.
      .single();
    if (error) throw error; // bila ada galat, lempar
    return data; // kembalikan baris terbaru
  },

  /**
   * scheduleFollowUp(id, date): mengisi follow_up_scheduled dengan tanggal pilihan. Tidak ada cabang mode demo dan tidak ada pemanggil luar yang ditemukan di src/.
   */
  // Schedule follow-up
  // CATATAN SIDANG: kode mati. Tidak ada pemanggil di src/ (pencarian 10 Des 2026).
  async scheduleFollowUp(id: string, date: string) {
    // Padanan SQL: UPDATE ai_applications SET follow_up_scheduled = :date WHERE id = :id RETURNING *.
    const { data, error } = await supabase // kirim UPDATE (lihat padanan SQL di atas)
      // Padanan SQL: UPDATE ai_applications.
      .from("ai_applications")
      // Padanan SQL: SET follow_up_scheduled = tanggal.
      .update({ follow_up_scheduled: date })
      // Padanan SQL: WHERE id = id.
      .eq("id", id)
      // Padanan SQL: RETURNING *.
      .select()
      // Tepat satu baris hasil.
      .single();

    if (error) throw error; // bila ada galat, lempar
    return data; // kembalikan baris terbaru
  },

  /**
   * markFollowUpSent(id): pengguna menandai ia sendiri sudah menindaklanjuti (Applify tidak mengirim email follow-up).
   * Langkah: (1) tandai follow_up_sent = true; (2) bila galat, lempar; (3) pembaruan kedua mengubah status menjadi submitted HANYA untuk baris yang masih berstatus
   * follow_up (filter .eq pada status), memakai maybeSingle (satu baris atau null); (4) kembalikan baris yang dipindah, atau data pembaruan pertama bila tidak ada yang dipindah.
   * Kalau diubah: menghapus filter status membuat lamaran di tahap responded atau closed ikut diturunkan ke submitted.
   */
  // Pengguna menandai bahwa ia sendiri sudah menindaklanjuti (Applify tidak mengirim email follow-up).
  // Kolom `follow_up` berarti "Perlu tindak lanjut" (UX-P7-02), sehingga status `submitted` dibiarkan tetap
  // `submitted`, sedangkan kartu yang sebelumnya berada di `follow_up` dikembalikan ke `submitted` agar keluar
  // dari hitungan perlu tindak lanjut. Tahap lanjut (`responded`, `closed`) tidak diubah.
  async markFollowUpSent(id: string) {
    const now = new Date().toISOString(); // waktu sekarang dipakai bersama
    // Dua UPDATE berurutan. (1) Menandai follow_up_sent = true: UPDATE ai_applications SET follow_up_sent = true, updated_at = :now WHERE id = :id RETURNING *. (2) Memindahkan status follow_up kembali ke submitted: UPDATE ... SET status = 'submitted' WHERE id = :id AND status = 'follow_up'. Syarat AND status = 'follow_up' membuat langkah 2 aman: baris yang statusnya lain tidak disentuh, dan maybeSingle() menerima nol baris (hasil null).
    const { data, error } = await supabase // kirim UPDATE pertama
      // Padanan SQL: UPDATE ai_applications (langkah 1).
      .from("ai_applications")
      // Padanan SQL: SET follow_up_sent = true, updated_at = sekarang.
      .update({ follow_up_sent: true, updated_at: now })
      // Padanan SQL: WHERE id = id.
      .eq("id", id)
      // Padanan SQL: RETURNING *.
      .select()
      // Tepat satu baris; galat dilempar.
      .single();

    if (error) throw error; // bila ada galat pada langkah pertama, lempar
    const { data: moved } = await supabase // UPDATE kedua: hanya baris berstatus follow_up (galatnya diabaikan; hasil moved bisa null)
      // Padanan SQL: UPDATE ai_applications (langkah 2).
      .from("ai_applications")
      // Padanan SQL: SET status = submitted, updated_at = sekarang.
      .update({ status: "submitted", updated_at: now })
      // Padanan SQL: WHERE id = id.
      .eq("id", id)
      // Padanan SQL: AND status = follow_up, hanya baris yang masih perlu tindak lanjut.
      .eq("status", "follow_up")
      // Padanan SQL: RETURNING *.
      .select()
      // Nol atau satu baris; nol baris menghasilkan null, bukan galat (berbeda dari single).
      .maybeSingle();
    return moved ?? data; // kembalikan baris yang dipindahkan, atau baris langkah pertama bila tidak ada yang berubah
  },

  /**
   * deleteApplication(id): menghapus satu lamaran. Padanan SQL: DELETE FROM ai_applications WHERE id = ?. Mode demo: membuang dari larik memori.
   * Tidak ada pemanggil luar yang ditemukan di src/. Kalau diubah: tanpa .eq("id", id) penghapusan bisa mengenai banyak baris (dibatasi RLS).
   */
  // Delete application
  // CATATAN SIDANG: kode mati. Tidak ada pemanggil di src/ (pencarian 10 Des 2026).
  async deleteApplication(id: string) {
    if (isMockMode()) { // mode demo
      mockAppStore = mockAppStore.filter(a => a.id !== id); // buang lamaran dari daftar tiruan dengan filter
      return; // selesai
    }
    // Padanan SQL: DELETE FROM ai_applications WHERE id = :id. Padanan Eloquent: AiApplication::findOrFail($id)->delete(). Kalau diubah: tanpa .eq("id", id) semua baris yang boleh dihapus pengguna ikut terhapus.
    const { error } = await supabase.from("ai_applications").delete().eq("id", id);
    if (error) throw error; // bila ada galat, lempar
  },

  /**
   * getJobInsights(jobId): pratinjau analisis AI untuk satu lowongan TANPA memakai kuota bulanan (mode "analyze", tidak menyimpan draf).
   * Nilai kembali: surat, CV yang dioptimalkan, skill yang disesuaikan, catatan AI, skor kecocokan, potensi diterima, kesenjangan skill, model, kuota.
   * Nilai kosong dipulihkan lewat `??` (nilai cadangan bila null/undefined): surat "", objek {}, daftar [], skor 0.
   */
  // Get AI insights for a job (preview — does NOT consume monthly quota)
  async getJobInsights(jobId: string) {
    if (isMockMode()) { // mode demo
      return { // kembalikan wawasan tiruan
        coverLetter: mockAiAnalysis.coverLetter, // surat tiruan
        optimizedCV: mockAiAnalysis.optimizedCV, // CV tiruan
        tailoredSkills: mockAiAnalysis.tailoredSkills, // skill tiruan
        aiNotes: mockAiAnalysis.aiNotes, // catatan AI tiruan
        matchScore: 85, // skor kecocokan contoh
        acceptancePotential: 78, // potensi diterima contoh
        skillGaps: [] as string[], // tidak ada kesenjangan skill
        modelUsed: null as string | null, // model tidak diketahui
        quota: null as QuotaSummary | null, // kuota tidak diketahui
      };
    }

    // Mode "analyze": server hanya menganalisis dan tidak menyimpan.
    const res = await invokeGenerate(jobId, "analyze");
    const a = res?.analysis ?? {}; // ambil bagian analysis; ?? {} bila tidak ada
    return { // kembalikan wawasan dari analisis
      coverLetter: a.coverLetter ?? "", // surat; ?? "" sebagai cadangan
      optimizedCV: a.optimizedCV ?? {}, // CV hasil optimasi; ?? {} sebagai cadangan
      tailoredSkills: a.tailoredSkills ?? [], // skill; ?? [] sebagai cadangan
      aiNotes: a.aiNotes ?? "", // catatan AI
      matchScore: a.matchScore ?? 0, // skor kecocokan; 0 bila tidak ada
      acceptancePotential: a.acceptancePotential ?? 0, // potensi diterima; 0 bila tidak ada
      skillGaps: cleanStringList(a.skillGaps), // kesenjangan skill, dibersihkan jadi array string
      modelUsed: rawModelUsed(a.modelUsed), // nama model mentah
      quota: quotaFromEdgeResponse(res?.quota), // ringkasan kuota dari jawaban server
    };
  },
};

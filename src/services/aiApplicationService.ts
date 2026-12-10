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
  id: string;
  user_id: string;
  job_id: string;
  optimized_cv: Record<string, any>;
  cover_letter: string;
  tailored_skills: string[];
  ai_notes: string;
  status: "draft" | "ready" | "submitted" | "follow_up" | "responded" | "closed";
  submitted_at?: string;
  follow_up_scheduled?: string;
  follow_up_sent: boolean;
  company_response?: string;
  response_received_at?: string;
  /** Model yang menulis draf (penyedia:model). Null untuk draf sebelum kolom ini ada. */
  model_used?: string | null;
  created_at: string;
  updated_at: string;
}

// `as const` membuat larik baca-saja bertipe literal; `(typeof APPLICATION_STATUSES)[number]` = gabungan semua nilainya. Urutan ini juga dipakai papan Kanban.
export const APPLICATION_STATUSES = ["draft", "ready", "submitted", "follow_up", "responded", "closed"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

// announceStatus(id): meminta backend mengumumkan status tersimpan (Telegram/kanal pengguna). Tidak melakukan apa-apa di mode demo. Panggilan sengaja tidak di-await
// dan galat hanya dicatat (console.warn) karena pengumuman bersifat best effort: gagalnya notifikasi tidak boleh menggagalkan penyimpanan status.
/** Tell the backend to announce the saved status on Telegram. Never throws: notification is best effort. */
function announceStatus(id: string) {
  if (isMockMode()) return;
  automationApi.notifyApplicationStatus(id).catch((err) => {
    console.warn("[aiApplicationService] status notification skipped:", err?.message ?? err);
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
  jobId: string;
  tone?: "professional" | "casual" | "enthusiastic";
  highlightStrengths?: string[];
  additionalNotes?: string;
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
async function invokeGenerate(
  jobId: string,
  mode: "generate" | "analyze",
  tone = "professional"
) {
  // The Edge Function stops its model chain after its own time budget; the browser gives up a little later
  // (lib/draftProgress.ts), so a stuck request ends with the retry message instead of waiting on every model.
  // A timeout, a server error and a network error all end as an Error with a message the modal can show
  // (invokeWithDraftTimeout in lib/draftProgress.ts, covered by tests/draftProgress.test.ts).
  // Tanda `(timeout) => ...` = fungsi yang menerima batas waktu dari pembungkus lalu meneruskannya ke supabase.functions.invoke bersama body { jobId, mode, tone }.
  const data = await invokeWithDraftTimeout((timeout) =>
    supabase.functions.invoke("generate-application", { body: { jobId, mode, tone }, timeout }),
  );
  return data as any;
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
  async createDraft(input: AIApplicationInput): Promise<AIApplicationData> {
    return (await this.createDraftWithAnalysis(input)).application;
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
    if (isMockMode()) {
      // Menunda 1,5 detik agar mode demo terasa seperti memanggil AI sungguhan (Promise yang selesai setelah setTimeout).
      await new Promise(r => setTimeout(r, 1500));
      const newApp = {
        id: `app-${Date.now()}`,
        user_id: MOCK_USER_ID,
        job_id: input.jobId,
        optimized_cv: mockAiAnalysis.optimizedCV,
        cover_letter: mockAiAnalysis.coverLetter,
        tailored_skills: mockAiAnalysis.tailoredSkills,
        ai_notes: mockAiAnalysis.aiNotes,
        status: "draft" as const,
        submitted_at: undefined,
        follow_up_scheduled: undefined,
        follow_up_sent: false,
        company_response: undefined,
        response_received_at: undefined,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        jobs: { title: "New Job", company: "Company" },
      };
      mockAppStore = [newApp as any, ...mockAppStore];
      return { application: newApp as AIApplicationData, analysis: { skillGaps: [], warnings: [], modelUsed: null, quota: null }, reused: false };
    }

    // `input.tone || "professional"` = pakai nada bawaan bila tone kosong. `res?.error` = optional chaining: aman bila res null.
    const res = await invokeGenerate(input.jobId, "generate", input.tone || "professional");
    if (!res?.application) throw new Error(res?.error || "Draf AI belum bisa dibuat. Cek sisa kuota draf dan kelengkapan profilmu, lalu coba lagi.");
    return {
      application: res.application as AIApplicationData,
      analysis: {
        skillGaps: cleanStringList(res.analysis?.skillGaps),
        warnings: cleanStringList(res.analysis?.warnings),
        modelUsed: rawModelUsed(res.analysis?.modelUsed),
        quota: quotaFromEdgeResponse(res.quota),
      },
      reused: res.reused === true,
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
    if (isMockMode()) {
      return mockAppStore as unknown as AIApplicationData[];
    }

    // Ambil pengguna login. Destructuring bertingkat `{ data: { user } }` mengambil properti data.user dari hasil.
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");

    const { data, error } = await supabase
      .from("ai_applications")
      .select("*, jobs(*)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return data || [];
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
    if (isMockMode()) {
      return (mockAppStore.find(a => (a as any).job_id === jobId) as unknown as AIApplicationData) ?? null;
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated");
    const { data, error } = await supabase
      .from("ai_applications")
      .select("*")
      .eq("user_id", user.id)
      .eq("job_id", jobId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw error;
    return (data?.[0] as AIApplicationData | undefined) ?? null;
  },

  /**
   * getApplication(id): satu lamaran beserta lowongannya (`job`). `.single()` = harus tepat satu baris, selain itu galat. Tidak ada pemanggil luar yang ditemukan di src/.
   * Mode demo: bila id tidak ditemukan, memakai lamaran pertama sebagai cadangan.
   */
  // Get single application
  async getApplication(id: string): Promise<AIApplicationData & { job: any }> {
    if (isMockMode()) {
      const app = mockAppStore.find(a => a.id === id) || mockAppStore[0];
      return { ...app, job: (app as any).jobs } as any;
    }

    const { data, error } = await supabase
      .from("ai_applications")
      .select("*, jobs(*)")
      .eq("id", id)
      .single();

    if (error) throw error;
    return data as any;
  },

  /**
   * updateCoverLetter(id, coverLetter): menyimpan surat lamaran yang disunting ke baris lamaran.
   * Padanan SQL: UPDATE ai_applications SET cover_letter = ?, updated_at = now() WHERE id = ? RETURNING *. `.select().single()` sesudah update meminta baris hasil dikembalikan.
   * Kalau diubah: menghapus `.eq("id", id)` membuat pembaruan mengenai semua baris yang boleh diubah RLS (bukan hanya satu lamaran).
   */
  // Update cover letter
  async updateCoverLetter(id: string, coverLetter: string) {
    if (isMockMode()) {
      mockAppStore = mockAppStore.map(a =>
        a.id === id ? { ...a, cover_letter: coverLetter, updated_at: new Date().toISOString() } : a
      );
      return mockAppStore.find(a => a.id === id);
    }

    const { data, error } = await supabase
      .from("ai_applications")
      .update({ cover_letter: coverLetter, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  /**
   * submitApplication(id): menandai lamaran Terkirim, mengisi submitted_at, menjadwalkan saran tindak lanjut (followUpDueAt), dan mereset follow_up_sent.
   * Setelah tersimpan, announceStatus memberi tahu backend. Di alur utama Applify, status Terkirim berasal dari bukti pengiriman (agen atau email), bukan klik pengguna;
   * pemanggil luar yang ditemukan hanya satu (cari di src/ sebelum memakai method ini).
   */
  // Submit application (mark as submitted + schedule follow-up + mark job applied)
  async submitApplication(id: string) {
    if (isMockMode()) {
      mockAppStore = mockAppStore.map(a =>
        a.id === id
          ? {
              ...a,
              status: "submitted",
              submitted_at: new Date().toISOString(),
              follow_up_scheduled: followUpDueAt(),
            }
          : a
      );
      return mockAppStore.find(a => a.id === id);
    }

    const { data, error } = await supabase
      .from("ai_applications")
      .update({
        status: "submitted",
        submitted_at: new Date().toISOString(),
        follow_up_scheduled: followUpDueAt(),
        follow_up_sent: false,
      })
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    announceStatus(id);
    return data;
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
    if (!APPLICATION_STATUSES.includes(status)) throw new Error(`Status tidak dikenal: ${status}`);
    assertClientStatusChangeAllowed(status);
    if (isMockMode()) {
      mockAppStore = mockAppStore.map(a => (a.id === id ? ({ ...a, status, updated_at: new Date().toISOString() } as any) : a));
      return mockAppStore.find(a => a.id === id);
    }

    // patch = objek kolom yang akan diubah (hanya status dan updated_at). `Record<string, any>` = objek kunci teks nilai bebas.
    const patch: Record<string, any> = { status, updated_at: new Date().toISOString() };

    const { data, error } = await supabase
      .from("ai_applications")
      .update(patch)
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    announceStatus(id);
    return data;
  },

  /**
   * updateCompanyResponse(id, companyResponse): menyimpan hasil akhir (Wawancara, Tawaran, Ditolak) atau catatan bebas di kolom company_response.
   * Teks dirapikan (trim); teks kosong menjadi null, dan response_received_at ikut dikosongkan. Teks berisi mengisi response_received_at dengan waktu sekarang.
   */
  // Simpan hasil akhir (Wawancara/Tawaran/Ditolak) dan catatan bebas pengguna di kolom company_response (UX-P7-04, UX-P7-06).
  async updateCompanyResponse(id: string, companyResponse: string | null) {
    const clean = companyResponse?.trim() ? companyResponse.trim() : null;
    const now = new Date().toISOString();
    if (isMockMode()) {
      mockAppStore = mockAppStore.map((a) =>
        a.id === id
          ? ({ ...a, company_response: clean ?? undefined, response_received_at: clean ? now : undefined, updated_at: now } as any)
          : a
      );
      return mockAppStore.find((a) => a.id === id);
    }
    const { data, error } = await supabase
      .from("ai_applications")
      .update({
        company_response: clean,
        response_received_at: clean ? now : null,
        updated_at: now,
      })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  /**
   * scheduleFollowUp(id, date): mengisi follow_up_scheduled dengan tanggal pilihan. Tidak ada cabang mode demo dan tidak ada pemanggil luar yang ditemukan di src/.
   */
  // Schedule follow-up
  async scheduleFollowUp(id: string, date: string) {
    const { data, error } = await supabase
      .from("ai_applications")
      .update({ follow_up_scheduled: date })
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    return data;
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
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("ai_applications")
      .update({ follow_up_sent: true, updated_at: now })
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    const { data: moved } = await supabase
      .from("ai_applications")
      .update({ status: "submitted", updated_at: now })
      .eq("id", id)
      .eq("status", "follow_up")
      .select()
      .maybeSingle();
    return moved ?? data;
  },

  /**
   * deleteApplication(id): menghapus satu lamaran. Padanan SQL: DELETE FROM ai_applications WHERE id = ?. Mode demo: membuang dari larik memori.
   * Tidak ada pemanggil luar yang ditemukan di src/. Kalau diubah: tanpa .eq("id", id) penghapusan bisa mengenai banyak baris (dibatasi RLS).
   */
  // Delete application
  async deleteApplication(id: string) {
    if (isMockMode()) {
      mockAppStore = mockAppStore.filter(a => a.id !== id);
      return;
    }
    const { error } = await supabase.from("ai_applications").delete().eq("id", id);
    if (error) throw error;
  },

  /**
   * getJobInsights(jobId): pratinjau analisis AI untuk satu lowongan TANPA memakai kuota bulanan (mode "analyze", tidak menyimpan draf).
   * Nilai kembali: surat, CV yang dioptimalkan, skill yang disesuaikan, catatan AI, skor kecocokan, potensi diterima, kesenjangan skill, model, kuota.
   * Nilai kosong dipulihkan lewat `??` (nilai cadangan bila null/undefined): surat "", objek {}, daftar [], skor 0.
   */
  // Get AI insights for a job (preview — does NOT consume monthly quota)
  async getJobInsights(jobId: string) {
    if (isMockMode()) {
      return {
        coverLetter: mockAiAnalysis.coverLetter,
        optimizedCV: mockAiAnalysis.optimizedCV,
        tailoredSkills: mockAiAnalysis.tailoredSkills,
        aiNotes: mockAiAnalysis.aiNotes,
        matchScore: 85,
        acceptancePotential: 78,
        skillGaps: [] as string[],
        modelUsed: null as string | null,
        quota: null as QuotaSummary | null,
      };
    }

    // Mode "analyze": server hanya menganalisis dan tidak menyimpan.
    const res = await invokeGenerate(jobId, "analyze");
    const a = res?.analysis ?? {};
    return {
      coverLetter: a.coverLetter ?? "",
      optimizedCV: a.optimizedCV ?? {},
      tailoredSkills: a.tailoredSkills ?? [],
      aiNotes: a.aiNotes ?? "",
      matchScore: a.matchScore ?? 0,
      acceptancePotential: a.acceptancePotential ?? 0,
      skillGaps: cleanStringList(a.skillGaps),
      modelUsed: rawModelUsed(a.modelUsed),
      quota: quotaFromEdgeResponse(res?.quota),
    };
  },
};

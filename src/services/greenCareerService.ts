/**
 * src/services/greenCareerService.ts : pintu data untuk halaman Karier Hijau (lowongan hijau + asesmen kesiapan).
 *
 * PERAN FILE
 * Halaman Karier Hijau menampilkan lowongan di bidang lingkungan, lalu pengguna bisa mengikuti asesmen singkat
 * (soal pilihan ganda dan esai) untuk menilai kesiapannya. File ini punya empat tugas: (1) mengambil daftar lowongan
 * hijau dari tabel `jobs`, (2) meminta soal asesmen, (3) mengirim jawaban untuk dinilai, dan (4) memuat hasil asesmen
 * lama supaya lencana skor tidak hilang saat halaman dimuat ulang. Pembuatan soal dan penilaian TIDAK dilakukan di
 * browser: keduanya dikerjakan Supabase Edge Function `green-career-assessment` (supabase/functions/green-career-assessment/
 * index.ts) yang memanggil model AI dan menulis ke tabel `green_career_assessments`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: src/routes/green-career.tsx (halaman /green-career): load() memanggil listCompletedAssessments dan
 * listGreenJobs bersamaan; startAssessment dan submitAssessment dipanggil saat pengguna memulai dan mengirim asesmen.
 * Memanggil: src/lib/supabase.ts (klien Supabase), src/lib/greenEvidence.ts (hasGreenEvidence, penyaring bukti hijau),
 * dan Edge Function di atas lewat `supabase.functions.invoke`.
 * Tidak ada hubungan dengan backend Fastify atau worker: asesmen berjalan sepenuhnya di Supabase.
 *
 * ANALOGI LARAVEL / MYSQL
 * Edge Function ~ satu controller/route yang berdiri sendiri di server (di Laravel: POST /green-career-assessment
 * dengan `mode` generate atau score). `supabase.functions.invoke(...)` ~ `Http::post(...)` ke route itu dengan
 * token login. Objek `greenCareerService` ~ kelas Service dengan tiga method publik. Tabel `green_career_assessments`
 * ~ tabel riwayat asesmen: satu baris per percobaan, status `interviewing` lalu `ready` atau `needs_development`.
 *
 * DAFTAR ISI
 *   - isMockMode               : penanda mode demo (membaca env VITE_MOCK_MODE).
 *   - GreenJob, AssessmentQuestion, AssessmentResult : tipe data yang dipakai halaman.
 *   - invoke                   : pembantu internal pemanggil Edge Function + pembaca pesan galatnya.
 *   - MOCK_QUESTIONS           : tiga soal contoh untuk mode demo.
 *   - greenCareerService.listGreenJobs            : daftar lowongan hijau (disaring bukti hijau).
 *   - greenCareerService.startAssessment          : minta soal (mode "generate").
 *   - greenCareerService.submitAssessment         : kirim jawaban dan terima skor (mode "score").
 *   - greenCareerService.listCompletedAssessments : hasil asesmen selesai milik pengguna, per lowongan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa penilaian asesmen tidak dihitung di browser saja?
 *   J: Kunci API model AI harus rahasia dan hanya boleh ada di server. Edge Function juga menegakkan batas laju,
 *      memeriksa jawaban terhadap soal yang tersimpan, dan menulis skor memakai service role, jadi pengguna tidak bisa
 *      memalsukan skornya dari browser.
 *   T: Kenapa daftar lowongan hijau masih disaring lagi di browser padahal sudah ada kolom is_green?
 *   J: Kolom is_green lama diisi dari tebakan model atas nama perusahaan, sehingga peran seperti Frontend Engineer ikut
 *      terpenuhi. hasGreenEvidence menuntut judul atau deskripsi lowongan itu sendiri memuat istilah lingkungan.
 *      Datanya tidak diubah, hanya tidak ditampilkan.
 *   T: Apa yang terjadi bila membaca hasil lama gagal?
 *   J: listCompletedAssessments menelan galat dan mengembalikan peta kosong, jadi daftar lowongan tetap tampil tanpa
 *      lencana skor (degradasi tenang, bukan layar galat).
 */
// supabase = klien Supabase JS: query tabel (supabase.from), baca pengguna login (supabase.auth), dan panggil Edge Function
// (supabase.functions.invoke). Mirip gabungan facade DB:: dan Auth:: di Laravel.
import { supabase } from "@/lib/supabase";
// hasGreenEvidence(title, description) = fungsi murni: true bila judul atau deskripsi lowongan memuat istilah lingkungan
// (mis. "energi terbarukan", "carbon footprint"). Dipakai menyaring baris jobs yang ditandai is_green secara keliru.
import { hasGreenEvidence } from "@/lib/greenEvidence";

// Mode demo: bila build memakai VITE_MOCK_MODE=true, semua method di bawah mengembalikan data contoh tanpa menyentuh Supabase.
// `import.meta.env` = cara Vite membaca variabel env saat build (mirip env() di Laravel). Fungsi yang sama juga ada di
// src/lib/appConfig.ts; alasan pastinya file ini punya salinan sendiri tidak tercatat di kode; kemungkinan karena file ini
// ditulis lebih dulu daripada appConfig.
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * GreenJob : bentuk satu lowongan hijau yang dibaca dari tabel `jobs`.
 *
 * Tanda `?` = properti opsional (boleh tidak ada). `any` di `requirements` = tipe bebas (isinya JSON dari kolom jsonb,
 * bentuknya tidak dijamin). `company_insight` berisi hasil analisis perusahaan: green_score (0-100), ringkasan, dan
 * daftar bendera ESG; `| null` berarti kolomnya bisa kosong.
 */
export interface GreenJob {
  id: string; // id lowongan
  title: string; // judul lowongan
  company: string; // nama perusahaan
  location?: string; // lokasi
  description?: string; // deskripsi lowongan
  requirements?: any; // persyaratan (bentuk bebas, any)
  company_insight?: { green_score?: number; summary?: string; esg_flags?: string[] } | null; // wawasan perusahaan: skor hijau, ringkasan, dan penanda ESG
  external_url?: string | null; // tautan lowongan asli
  /** Kolom global untuk semua pengguna; tidak ditampilkan sebagai kecocokan (lihat lib/greenMatch.ts). */
  match_score?: number | null;
}
/**
 * AssessmentQuestion : satu soal asesmen dari Edge Function. `type` hanya boleh "mcq" (pilihan ganda, memakai `options`)
 * atau "text" (esai). `"mcq" | "text"` = union literal: TypeScript menolak nilai lain.
 */
export interface AssessmentQuestion {
  id: string; // id pertanyaan
  type: "mcq" | "text"; // jenis: pilihan ganda (mcq) atau esai singkat (text)
  question: string; // teks pertanyaan
  options?: string[]; // pilihan jawaban (hanya untuk mcq)
}
/**
 * AssessmentResult : hasil penilaian satu asesmen.
 *   - readinessScore: skor kesiapan 0-100.
 *   - status        : "ready" bila skor mencapai ambang kesiapan (70 menurut komentar di Edge Function), selain itu
 *                     "needs_development". Tidak ada status "ditolak": skor rendah mendapat jalur pengembangan.
 *   - feedback      : kekuatan (strengths), celah (gaps), dan saran langkah pengembangan (developmentPath).
 */
export interface AssessmentResult {
  readinessScore: number; // skor kesiapan 0 sampai 100
  status: "ready" | "needs_development"; // status: ready atau needs_development
  feedback: { strengths: string[]; gaps: string[]; developmentPath: string[] }; // umpan balik: kekuatan, celah, dan jalur pengembangan
}

/**
 * invoke : panggil Edge Function `green-career-assessment` dan ambil pesan galat yang benar bila gagal.
 *
 * Parameter: mode = "generate" (buat soal) atau "score" (nilai jawaban); payload = data tambahan (jobId, atau
 * assessmentId + answers). Nilai kembali: isi balasan JSON dari fungsi (tipe `any` karena bentuknya tergantung mode).
 * Langkah kerja:
 *   1. `supabase.functions.invoke(nama, { body })` mengirim POST ke fungsi; supabase-js otomatis menyertakan token login
 *      pengguna di header Authorization. Body-nya `{ mode, ...payload }` (spread menggabungkan keduanya jadi satu objek).
 *   2. Bila ada `error`, pesan bawaannya berbunyi generik ("Edge Function returned a non-2xx status code"). Karena itu
 *      isi balasan galat (`error.context`, objek Response) dibaca sebagai JSON; bila ada field `error`, itulah yang dipakai.
 *   3. Gagal membaca isi balasan diabaikan (try/catch kosong) dan pesan bawaan tetap dipakai.
 * Kasus tepi: batas laju terlampaui, token tidak sah, AI gagal (Edge Function membalas 502 berpesan Indonesia).
 * Efek samping: panggilan jaringan; Edge Function menulis ke tabel green_career_assessments.
 *
 * Kalau diubah: bila blok yang membaca `error.context` dihapus, pengguna hanya melihat pesan generik dan tidak tahu
 * penyebab sebenarnya (mis. "sudah dinilai" atau "terlalu sering mencoba").
 */
// KONSEP: panggilan ke Edge Function green-career-assessment (fungsi server Supabase) dengan dua mode: "generate" (AI menyusun soal asesmen dari lowongan) dan "score" (AI menilai jawaban). Browser tidak memegang kunci AI. Contoh input mode generate: invoke("generate", { jobId: "g1" }); contoh output: { assessmentId, job, questions: [{ id, type, question, options? }] }. Contoh mode score: invoke("score", { assessmentId, answers }) dengan hasil { readinessScore, status, feedback }.
// Bila gagal: supabase-js membungkus galat server sebagai FunctionsHttpError dengan pesan generik; kode di bawah mencoba membaca isi JSON galat (ctx.error) agar pesan yang tampil ke pengguna lebih jelas. Kalau diubah: tanpa blok try/catch itu pengguna hanya melihat "Edge Function returned a non-2xx status code".
async function invoke(mode: string, payload: Record<string, any>): Promise<any> {
  const { data, error } = await supabase.functions.invoke("green-career-assessment", { body: { mode, ...payload } }); // panggil Edge Function; body = mode digabung payload (spread)
  if (error) { // ada galat dari fungsi
    let msg = error.message; // pesan galat bawaan supabase-js
    try { // membaca isi galat bisa gagal sendiri
      // `as any` mematikan pemeriksaan tipe karena `context` tidak dideklarasikan di tipe galat. `?.` (optional chaining)
      // membuat baris ini aman bila context atau json() tidak ada: hasilnya undefined, bukan crash.
      const ctx = await (error as any).context?.json?.();
      if (ctx?.error) msg = ctx.error; // pakai pesan galat dari server bila ada
    } catch { /* ignore */ } // gagal membaca isi: tetap pakai pesan bawaan
    throw new Error(msg); // lempar Error agar pemanggil menampilkan pesan
  }
  return data; // kembalikan data jawaban fungsi
}

// Tiga soal contoh (dua pilihan ganda, satu esai) yang dikembalikan startAssessment di mode demo. Tidak dipakai di mode nyata.
const MOCK_QUESTIONS: AssessmentQuestion[] = [
  { id: "q1", type: "mcq", question: "Apa prinsip utama pelaporan ESG?", options: ["Transparansi & materialitas", "Maksimasi profit", "Rahasia dagang", "Tidak relevan"] }, // soal pilihan ganda contoh (mode demo)
  { id: "q2", type: "text", question: "Ceritakan pengalaman/ketertarikanmu pada keberlanjutan & bagaimana kamu menerapkannya." }, // soal esai contoh (mode demo)
  { id: "q3", type: "mcq", question: "PLTS singkatan dari?", options: ["Pembangkit Listrik Tenaga Surya", "Pusat Logistik Terpadu", "Program Lingkungan", "Tidak tahu"] }, // soal pilihan ganda contoh (mode demo)
];

/**
 * greenCareerService : kumpulan method pengakses data Karier Hijau (objek biasa berisi fungsi, bukan kelas).
 * Pola ini setara kelas Service dengan method statis di Laravel. Dipakai sebagai `greenCareerService.listGreenJobs()` dst.
 */
export const greenCareerService = {
  /**
     * listGreenJobs : daftar lowongan aktif yang ditandai hijau DAN punya bukti hijau di isinya.
     *
     * Nilai kembali: array GreenJob (terbaru dulu). Mode demo: dua lowongan contoh.
     * Langkah kerja:
     *   1. Query Supabase. Padanan SQL: SELECT * FROM jobs WHERE is_green = true AND status = 'active'
     *      ORDER BY created_at DESC. Tabel jobs berisi lowongan untuk semua pengguna (tidak ada filter user_id).
     *   2. Bila ada galat, dilempar (`throw error`) supaya halaman menampilkan layar galat dengan tombol Coba lagi.
     *   3. Saring di browser dengan hasGreenEvidence (judul/deskripsi harus memuat istilah lingkungan).
     * Kasus tepi: kolom data kosong -> `data ?? []` memakai array kosong. Efek samping: hanya membaca.
     *
     * Kalau diubah: menghapus `.filter(...)` mengembalikan lowongan tidak relevan (mis. Frontend Engineer di perusahaan
     * besar) ke daftar hijau; menghapus `.eq("status", "active")` menampilkan lowongan yang sudah ditutup.
     */
  async listGreenJobs(): Promise<GreenJob[]> {
    if (isMockMode()) { // mode demo
      return [ // kembalikan dua lowongan hijau contoh
        { id: "g1", title: "Sustainability Analyst", company: "Xurya Daya Indonesia", location: "Jakarta", company_insight: { green_score: 92, summary: "Energi terbarukan (solar)." }, match_score: 82 }, // lowongan contoh 1
        { id: "g2", title: "Renewable Energy Engineer", company: "PLN Icon Plus", location: "Bandung", company_insight: { green_score: 88, summary: "Transisi energi (EBT)." }, match_score: 79 }, // lowongan contoh 2
      ];
    }
    // STATUS BL-006: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/bl006GlobalJobScore.test.ts, tests/edgeClaimGuard.test.ts) | E2E BELUM
    // Padanan SQL: SELECT * FROM jobs WHERE is_green = true AND status = 'active' ORDER BY created_at DESC. Padanan Eloquent: Job::where('is_green', true)->where('status', 'active')->latest()->get(). Hasil masih disaring di JavaScript (hasGreenEvidence) agar lowongan yang hanya ditandai hijau tanpa bukti di judul atau deskripsi tidak tampil. Kalau diubah: menghapus filter terakhir menampilkan lowongan berlabel hijau tanpa bukti.
    const { data, error } = await supabase
      .from("jobs")
      .select("*")
      // Hanya baris yang penandanya hijau; tanda ini belum cukup (lihat penyaring bukti di bawah).
      .eq("is_green", true)
      .eq("status", "active")
      .order("created_at", { ascending: false });
    if (error) throw error; // bila ada galat, lempar
    // `as GreenJob[]` = pernyataan tipe: anggap baris dari database berbentuk GreenJob (select("*") bertipe longgar).
    // `.filter(...)` membuang baris yang lolos is_green tetapi judul dan deskripsinya tidak memuat istilah lingkungan.
    // Penandaan is_green lama berasal dari tebakan model atas nama perusahaan (temuan 26, 21 November 2026): peran
    // yang judul dan deskripsinya tidak memuat istilah lingkungan tidak ditampilkan di sini (lib/greenEvidence.ts).
    return ((data ?? []) as GreenJob[]).filter((j) => hasGreenEvidence(j.title, j.description));
  },

  /**
     * startAssessment : minta soal asesmen untuk satu lowongan hijau.
     *
     * Parameter: jobId = jobs.id. Nilai kembali: { assessmentId, job, questions }. assessmentId adalah id baris baru di
     * green_career_assessments (status "interviewing") dan wajib dikirim lagi saat submitAssessment.
     * Langkah: mode demo menunggu 1,2 detik lalu mengembalikan MOCK_QUESTIONS; mode nyata memanggil invoke("generate", { jobId }).
     * Kasus tepi: Edge Function menolak bila batas laju per jam atau per hari terlampaui, atau semua penyedia AI gagal;
     * galatnya dilempar sebagai Error berpesan Indonesia. Efek samping: membuat satu baris asesmen di database.
     *
     * Kalau diubah: mengganti nama mode "generate" membuat Edge Function menjawab "Unknown mode"; jeda 1,2 detik di mode demo
     * hanya meniru lamanya AI berpikir.
     */
  async startAssessment(jobId: string): Promise<{ assessmentId: string; job: any; questions: AssessmentQuestion[] }> {
    if (isMockMode()) { // mode demo
      // Pola "tidur" asinkron: bungkus setTimeout dalam Promise lalu `await`. Meniru waktu tunggu AI agar animasi pemuatan terlihat.
      await new Promise((r) => setTimeout(r, 1200));
      return { assessmentId: `asmt-${Date.now()}`, job: { id: jobId }, questions: MOCK_QUESTIONS }; // kembalikan asesmen tiruan: id, lowongan, dan tiga soal contoh
    }
    return invoke("generate", { jobId }); // mode nyata: minta Edge Function menyusun soal untuk lowongan ini
  },

  /**
     * submitAssessment : kirim jawaban asesmen dan terima penilaiannya.
     *
     * Parameter: assessmentId (dari startAssessment); answers = array { id, question, answer } satu per soal.
     * Nilai kembali: AssessmentResult (skor, status, umpan balik). Mode demo: skor tetap 78 dengan status "ready".
     * Langkah: mode nyata memanggil invoke("score", { assessmentId, answers }). Di Edge Function jawaban dicocokkan dengan
     * soal yang tersimpan, model AI menilai, skor dikalibrasi dengan bukti jawaban, lalu hasilnya ditulis ke baris asesmen.
     * Kasus tepi: asesmen sudah pernah dinilai (409), jawaban tidak cocok dengan soal (400), semua penyedia AI gagal (502).
     * Efek samping: mengubah baris green_career_assessments (status, readiness_score, feedback).
     *
     * Kalau diubah: mengirim answers tanpa id yang cocok dengan soal akan ditolak Edge Function sebagai jawaban tidak sah.
     */
  async submitAssessment(
    assessmentId: string, // id asesmen yang dijawab
    answers: { id: string; question: string; answer: string }[] // daftar jawaban: id soal, teks soal, dan jawaban pengguna
  ): Promise<AssessmentResult> { // hasil penilaian
    if (isMockMode()) { // mode demo
      await new Promise((r) => setTimeout(r, 1500)); // jeda tiruan 1500 ms
      return { // kembalikan hasil penilaian tiruan
        readinessScore: 78, // skor contoh 78
        status: "ready", // status contoh ready
        feedback: { // umpan balik contoh
          strengths: ["Pemahaman ESG dasar baik", "Motivasi keberlanjutan jelas"], // kekuatan contoh
          gaps: ["Pengalaman proyek EBT langsung masih terbatas"], // celah contoh
          developmentPath: ["Ikuti kursus dasar energi terbarukan", "Bangun 1 proyek portofolio terkait"], // jalur pengembangan contoh
        },
      };
    }
    return invoke("score", { assessmentId, answers }); // mode nyata: kirim jawaban ke Edge Function untuk dinilai AI
  },

  /**
     * listCompletedAssessments : hasil asesmen yang sudah selesai milik pengguna ini, dikelompokkan per lowongan.
     *
     * Nilai kembali: Map (kamus) dengan kunci job_id dan nilai AssessmentResult; hanya hasil TERBARU tiap lowongan. Selalu
     * mengembalikan Map, tidak pernah melempar: gagal baca berarti Map kosong.
     * Langkah kerja:
     *   1. Mode demo atau belum login: Map kosong.
     *   2. Query. Padanan SQL: SELECT job_id, status, readiness_score, feedback, updated_at FROM green_career_assessments
     *      WHERE user_id = :me AND status IN ('ready', 'needs_development') ORDER BY updated_at DESC LIMIT 100.
     *   3. Telusuri baris dari yang terbaru; lewati baris tanpa job_id, lowongan yang sudah ada di Map (berarti ada hasil
     *      yang lebih baru), dan skor yang bukan angka.
     *   4. Bentuk AssessmentResult: skor dibulatkan lalu dijepit ke 0..100, umpan balik dipaksa berupa array.
     * Efek samping: hanya membaca. Alasan keberadaannya: lencana skor tetap tampil sesudah halaman dimuat ulang (BS-07 di komentar lama).
     *
     * Kalau diubah: bila baris `map.has(jobId)` dihapus, hasil lama menimpa yang baru untuk lowongan yang sama.
     */
  /**
   * Muat hasil asesmen yang sudah selesai milik pengguna saat ini (audit 48.3 BS-07),
   * supaya lencana skor tetap tampil sesudah muat ulang halaman. Gagal baca / kolom belum ada -> peta kosong.
   */
  async listCompletedAssessments(): Promise<Map<string, AssessmentResult>> {
    // Map = kamus JavaScript yang kuncinya boleh tipe apa saja dan urutan masuknya terjaga. Di sini kunci = job_id.
    const map = new Map<string, AssessmentResult>();
    if (isMockMode()) return map; // mode demo: tidak ada riwayat
    try { // baca riwayat bisa gagal; galat ditangkap di catch
      // Destructuring bersarang: ambil data.user dari jawaban. user = null bila tidak ada sesi login.
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return map; // tanpa login: kembalikan peta kosong
      // Padanan SQL: SELECT job_id, status, readiness_score, feedback, updated_at FROM green_career_assessments WHERE user_id = :userId AND status IN ('ready', 'needs_development') ORDER BY updated_at DESC LIMIT 100. Baris terbaru per lowongan dipakai (baris berikutnya untuk lowongan yang sama dilewati lewat map.has).
      const { data, error } = await supabase
        .from("green_career_assessments")
        // `feedback` adalah kolom hasil penilaian yang ditulis Edge Function (bukan `assessment`, yang hanya memuat soal).
        .select("job_id, status, readiness_score, feedback, updated_at")
        .eq("user_id", user.id)
        .in("status", ["ready", "needs_development"])
        .order("updated_at", { ascending: false })
        .limit(100);
      // Galat atau bentuk data tak terduga: diam-diam kembalikan Map kosong (degradasi tenang), jangan bikin halaman gagal.
      if (error || !Array.isArray(data)) return map;
      // `as any[]` = lepaskan pemeriksaan tipe karena bentuk baris diperiksa manual di bawah dengan `typeof` dan `Array.isArray`.
      for (const row of data as any[]) {
        // `row?.job_id` aman bila row null. Bukan string -> "" lalu baris dilewati oleh baris berikutnya.
        const jobId = typeof row?.job_id === "string" ? row.job_id : "";
        // Baris datang terbaru dulu, jadi kemunculan pertama tiap job_id adalah hasil terbaru. Yang berikutnya dilewati.
        if (!jobId || map.has(jobId)) continue;
        // Number(...) memaksa jadi angka. Catatan: Number(null) = 0, tetapi baris berstatus selesai selalu ditulis bersama skornya
        // oleh Edge Function, jadi kasus itu tidak terjadi pada data normal.
        const score = Number(row?.readiness_score);
        // NaN atau Infinity (mis. teks bukan angka) -> lewati baris ini.
        if (!Number.isFinite(score)) continue;
        // `?? {}` : bila kolom feedback kosong pakai objek kosong, sehingga akses fb.strengths di bawah tidak crash.
        const fb = row?.feedback ?? {};
        map.set(jobId, { // simpan hasil per lowongan
          // Bulatkan lalu jepit ke rentang 0..100 (min dengan 100, max dengan 0) supaya angka liar tidak merusak lencana.
          readinessScore: Math.max(0, Math.min(100, Math.round(score))),
          // Hanya dua status yang dikenal; nilai selain "ready" dianggap perlu pengembangan.
          status: row.status === "ready" ? "ready" : "needs_development",
          feedback: { // umpan balik dari kolom JSON feedback
            // Tiga daftar umpan balik: bila bukan array (data rusak) diganti array kosong agar komponen tidak error saat .map().
            strengths: Array.isArray(fb.strengths) ? fb.strengths : [],
            gaps: Array.isArray(fb.gaps) ? fb.gaps : [], // celah; array kosong bila bukan array
            developmentPath: Array.isArray(fb.developmentPath) ? fb.developmentPath : [], // jalur pengembangan; array kosong bila bukan array
          },
        });
      }
    } catch { // galat: kembalikan peta kosong, halaman tetap jalan
      // degradasi tenang bila skema belum lengkap
    }
    return map; // kembalikan peta lowongan -> hasil asesmen
  },
};

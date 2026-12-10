/**
 * ====================================================================================================================
 * supabase/functions/green-career-assessment/index.ts : EDGE FUNCTION ASESMEN KESIAPAN "KARIER HIJAU"
 * ====================================================================================================================
 *
 * APA ITU EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang dijalankan hanya saat ada permintaan HTTP (serverless). Ia
 * berjalan di Deno, runtime TypeScript seperti Node.js tetapi tanpa node_modules: library diimpor lewat URL
 * ("https://esm.sh/..."), file lokal diimpor dengan ekstensi ".ts", variabel lingkungan dibaca lewat
 * `Deno.env.get("NAMA")`, dan server dimulai dengan `Deno.serve(handler)`. Analogi Laravel: satu Controller dengan dua
 * aksi (generate dan score) yang dipilih lewat field `mode`, tetapi dihosting oleh Supabase, bukan oleh server Fastify.
 *
 * PERAN FILE
 * Melayani fitur Green Career (halaman /green-career): untuk lowongan bertanda `is_green` milik ekosistem ekonomi hijau,
 * model AI membuat beberapa soal asesmen kesiapan yang disesuaikan dengan perusahaan dan peran, lalu menilai jawaban
 * pengguna menjadi skor kesiapan 0 sampai 100 beserta umpan balik. Skor 70 ke atas berstatus "ready"; di bawah itu
 * "needs_development" dan pengguna mendapat jalur pengembangan, bukan penolakan.
 * Dua mode lewat field `mode` pada body JSON:
 *   - "generate" (bawaan): buat soal, simpan satu baris asesmen berstatus "interviewing", kembalikan soal.
 *   - "score"           : terima jawaban, nilai, simpan skor dan umpan balik, kembalikan hasil.
 * Logika murninya (membaca JSON jawaban model, merapikan soal, kalibrasi skor, batas laju) ada di
 * ../_shared/green-assessment.ts; file ini hanya "kabel": autentikasi, database, pemanggilan model.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari browser: src/routes/green-career.tsx -> src/services/greenCareerService.ts (fungsi `invoke`, yaitu
 * supabase.functions.invoke("green-career-assessment", { body: { mode, ...payload } })). `startAssessment(jobId)`
 * mengirim mode "generate"; `submitAssessment(assessmentId, answers)` mengirim mode "score". Halaman itu dibuka dari
 * tautan "Green Career" di src/routes/index.tsx dan src/routes/dashboard.tsx. Fungsi ini memanggil: tabel
 * green_career_assessments, jobs, profiles, user_skills (lewat service role), rantai model platform yang sama dengan
 * generate-application (../_shared/providers.ts), dan loop rantai ../_shared/chat-chain.ts.
 * Fungsi ini TIDAK memakai kuota draf bulanan dan tidak mengenal BYOK; pembatasnya adalah batas laju per jam dan per hari.
 *
 * KENAPA ADA DI EDGE FUNCTION
 * Alasan pastinya tidak tercatat di kode. Yang terbukti: kunci model hanya ada di secret server, dan batas laju dan
 * pengikatan soal ke jawaban dipaksa server. Dugaan: sama dengan generate-application, fungsi ini berasal dari masa
 * frontend + Supabase sebelum backend Fastify (lihat komentar header generate-application/index.ts).
 *
 * RAHASIA DAN HAK AKSES
 * Kunci model dari secret Supabase (OPENROUTER_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY, NUMES_API_KEY dan sejenisnya).
 * Klien `admin` memakai service role dan melewati RLS, jadi setiap query WAJIB menyaring `user_id` sendiri.
 *
 * DAFTAR ISI
 *   - TAG, cors, SUPABASE_URL, SERVICE_ROLE, PROVIDER_KEYS, MODELS : konfigurasi.
 *   - AI_CALL_TIMEOUT_MS, AI_CHAIN_BUDGET_MS, NUMES_TIMEOUT_MS      : batas waktu.
 *   - json()                                                       : pembuat Response JSON.
 *   - Deno.serve(handler)                                          : autentikasi, cabang mode "generate" dan "score".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa jawaban pengguna dicocokkan lagi dengan soal yang tersimpan di database?
 *   J: Supaya klien tidak bisa mengganti teks soal atau menyelipkan muatan besar. validateAndBindAnswers memakai soal
 *      asli dari kolom assessment sebagai sumber kebenaran.
 *   T: Apa yang mencegah satu asesmen dinilai dua kali?
 *   J: Pemeriksaan status (harus "interviewing", bila tidak dijawab 409) dan klausa `.eq("status", "interviewing")` pada
 *      UPDATE, sehingga hanya satu penilaian yang berhasil menulis.
 *   T: Kenapa skor bisa dibatasi walau model memberi nilai tinggi?
 *   J: calibrateScoreWithEvidence membatasi skor maksimal 45 bila jawaban terlalu singkat, agar halusinasi atau
 *      injeksi prompt di teks jawaban tidak menghasilkan status "ready".
 *   T: Bagaimana mencegah penyalahgunaan (pemanggilan berulang yang memakai biaya model)?
 *   J: Batas laju per pengguna: maksimal 5 asesmen per jam dan 15 per hari, dihitung dari tabel green_career_assessments.
 *
 * Dijaga oleh tes: edgeGreenCareer, edgeGreenCareerSecurity, greenCareerProfileSkills (folder tests/ repo frontend).
 * ====================================================================================================================
 */
// Applify — green-career-assessment Edge Function
// mode "generate": buat soal asesmen kesiapan yang disesuaikan konteks perusahaan green.
// mode "score":    nilai jawaban -> readiness_score + feedback (strengths/gaps/development path).
// Threshold ready = 70. Tidak ada vonis "ditolak": <70 dapat jalur pengembangan.
//
// Model AI: rantai penyedia yang sama dengan generate-application (../_shared/providers.ts). Secret: setidaknya
// satu dari OPENROUTER_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY, NUMES_API_KEY (atau NUMES_API_KEY_2, NUMES_API_KEY_3,
// NUMES_API_KEYS untuk kolam kunci Numes); opsional FREE_MODELS (atau FREE_MODEL lama). Urutan bawaan: Numes, Gemini, OpenRouter,
// Anthropic paling akhir.
// Dulu fungsi ini memanggil satu model OpenRouter gratis tanpa cadangan dan membalas 500 tanpa baris log saat model
// itu berhenti menjawab. Kini tiap kegagalan penyedia dan galat database dicatat lewat console.error (kode alasan
// dan nama model saja, tanpa data pengguna), dan bila semua penyedia gagal balasannya 502 dengan pesan Indonesia.
// ---- IMPOR -----------------------------------------------------------------------------------------------------
// supabase-js lewat CDN esm.sh (cara Deno mengimpor paket npm; versi dikunci 2.49.0). `createClient` membuat klien database
// dan Auth Supabase. Padanan Laravel: DB::connection(), tetapi memanggil PostgREST lewat HTTP.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.0";
// providers.ts: DEFAULT_FREE_MODELS (daftar model bawaan), numesKeysFromEnv (baca kunci Numes dari secret), parseModelList
// (pecah teks "a,b,c" menjadi larik), platformChain (ubah daftar nama jadi rantai yang bisa dipanggil, buang yang kuncinya
// tidak ada, Anthropic paling akhir).
import { DEFAULT_FREE_MODELS, numesKeysFromEnv, parseModelList, platformChain } from "../_shared/providers.ts";
// runChain: loop rantai model (coba model pertama, bila gagal atau ditolak coba berikutnya), _shared/chat-chain.ts.
import { runChain } from "../_shared/chat-chain.ts";
// Batas waktu bawaan satu panggilan Numes (12 detik), _shared/numes-keys.ts.
import { DEFAULT_NUMES_CALL_TIMEOUT_MS } from "../_shared/numes-keys.ts";
// _shared/green-assessment.ts: pesan galat berbahasa Indonesia (MSG_*), pembuat prompt (buildGeneratePrompts,
// buildScorePrompts), pembaca jawaban model (parseQuestionsReply, parseScoreReply), kalibrasi skor
// (calibrateScoreWithEvidence), batas laju (checkAssessmentRateLimit), dan validasi jawaban (validateAndBindAnswers).
import {
  // Pesan: asesmen sudah pernah dinilai (409).
  MSG_ALREADY_SCORED,
  // Pesan: soal tidak bisa dibuat (502).
  MSG_GENERATE_FAILED,
  // Pesan: hasil tidak bisa disimpan (500).
  MSG_SAVE_FAILED,
  // Pesan: jawaban tidak bisa dinilai (502).
  MSG_SCORE_FAILED,
  // Pesan: galat server umum (503 atau 500).
  MSG_SERVER_ERROR,
  // Fungsi pembuat prompt sistem dan pengguna untuk mode generate.
  buildGeneratePrompts,
  // Fungsi pembuat prompt untuk mode score.
  buildScorePrompts,
  // Pagar kalibrasi skor terhadap jawaban yang terlalu singkat.
  calibrateScoreWithEvidence,
  // Pemeriksa batas laju per jam dan per hari.
  checkAssessmentRateLimit,
  // Pembaca jawaban model untuk mode generate (soal atau null).
  parseQuestionsReply,
  // Pembaca jawaban model untuk mode score (skor atau null).
  parseScoreReply,
  // Validator yang mengikat jawaban klien ke soal asli di database.
  validateAndBindAnswers,
} from "../_shared/green-assessment.ts"; // Semua nama di atas berasal dari `_shared/green-assessment.ts` (prompt, validasi jawaban, batas laju, penilaian).

// Awalan setiap baris log supaya mudah dicari di tab Logs Edge Function: log di dashboard Supabase bisa disaring dengan teks ini.
const TAG = "[green-career-assessment]";
// Header CORS untuk semua balasan, sama dengan generate-application (lihat penjelasan CORS di sana): izinkan semua asal,
// header authorization/apikey/content-type, dan method POST/OPTIONS.
const cors = {
  // Boleh dipanggil dari asal (origin) mana pun.
  "Access-Control-Allow-Origin": "*",
  // Header yang boleh dikirim peramban dalam permintaan lintas-asal.
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  // Metode HTTP yang diizinkan.
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// Disuntik otomatis oleh Supabase. `!` = non-null assertion (TypeScript diberi tahu nilainya pasti ada). SERVICE_ROLE melewati
// RLS dan tidak boleh keluar dari server.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
// Kunci service-role (melewati RLS); hanya ada di server, tidak boleh keluar.
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// PROVIDER_KEYS: kunci semua penyedia platform dari secret. `?? ""` = string kosong bila secret tidak diatur (penyedia
// itu dilewati). `numes` adalah larik (kolam kunci).
const PROVIDER_KEYS = {
  // Kunci OpenRouter dari secret (string kosong bila tidak ada, sehingga entrinya dilewati).
  openrouter: Deno.env.get("OPENROUTER_API_KEY") ?? "",
  // Kunci Gemini dari secret.
  gemini: Deno.env.get("GEMINI_API_KEY") ?? "",
  // Kunci Anthropic dari secret.
  anthropic: Deno.env.get("ANTHROPIC_API_KEY") ?? "",
  // Kunci Numes dari beberapa secret (hasilnya larik untuk kolam kunci).
  numes: numesKeysFromEnv((name) => Deno.env.get(name)),
};
// MODELS: rantai model paket Free (fungsi ini tidak membedakan Free/Pro). Dihitung sekali saat modul dimuat (cold start).
// Secret FREE_MODELS (atau FREE_MODEL lama) menimpa daftar bawaan.
const MODELS = platformChain(
  parseModelList(Deno.env.get("FREE_MODELS") ?? Deno.env.get("FREE_MODEL"), DEFAULT_FREE_MODELS), // Daftar model dari secret FREE_MODELS, atau FREE_MODEL lama, atau bawaan bila keduanya kosong (`??` = pakai kanan bila kiri null/undefined).
  // Kunci penyedia untuk memfilter entri yang tidak punya kunci.
  PROVIDER_KEYS,
);
// Konstanta waktu (milidetik). AI_CALL_TIMEOUT_MS bawaan 30000 = 30 detik per panggilan; AI_CHAIN_BUDGET_MS bawaan 100000
// = 100 detik untuk seluruh rantai. Berbeda dengan generate-application, pembacaan di sini langsung Number(...): bila
// secret berisi teks yang bukan angka, hasilnya NaN dan panggilan model bisa langsung gagal.
// Satu penyedia yang lambat tidak boleh menghabiskan seluruh permintaan: tiap panggilan punya batas waktu sendiri,
// dan rantai berhenti mencoba model berikutnya bila total waktunya sudah lewat batas Edge Function.
const AI_CALL_TIMEOUT_MS = Number(Deno.env.get("AI_CALL_TIMEOUT_MS") ?? 30000);
// Anggaran total seluruh rantai: bawaan 100 detik.
const AI_CHAIN_BUDGET_MS = Number(Deno.env.get("AI_CHAIN_BUDGET_MS") ?? 100000);
// NUMES_TIMEOUT_MS: ternary. Bila secret NUMES_TIMEOUT_MS berupa angka positif dipakai itu, jika tidak dipakai bawaan 12 detik.
// Numes (model gratis) sering lambat: satu percobaan paling lama NUMES_TIMEOUT_MS (12 detik), dan semua entri Numes
// dalam satu permintaan berbagi jatah paling banyak 40% AI_CHAIN_BUDGET_MS atau 15 detik (NumesBudget di runChain).
const NUMES_TIMEOUT_MS = Number(Deno.env.get("NUMES_TIMEOUT_MS")) > 0 ? Number(Deno.env.get("NUMES_TIMEOUT_MS")) : DEFAULT_NUMES_CALL_TIMEOUT_MS;

/**
 * json : membuat Response JSON dengan header CORS.
 * Parameter: body = isi JSON; status = kode HTTP (bawaan 200); extraHeaders = header tambahan opsional (dipakai untuk
 * "Retry-After" pada balasan 429). Nilai balik: objek Response. `...(extraHeaders ?? {})` = spread: menyalin header
 * tambahan bila ada, atau tidak menambah apa-apa bila undefined.
 */
function json(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  // Badan respons berupa JSON.
  return new Response(JSON.stringify(body), {
    // Kode status HTTP.
    status,
    // Header: CORS, tipe JSON, dan header tambahan bila ada.
    headers: { ...cors, "Content-Type": "application/json", ...(extraHeaders ?? {}) },
  });
}

/**
 * Handler utama (dijalankan sekali per permintaan HTTP).
 * Urutan: (0) preflight CORS dan method POST, (1) token JWT dan verifikasi pengguna, (2) baca body dan pilih `mode`,
 * (3) cabang "generate" atau "score", (4) mode tidak dikenal -> 400.
 * Kode status: 200 sukses, 400 masukan salah, 401 token salah, 404 lowongan/asesmen tidak ada, 405 method salah,
 * 409 sudah dinilai, 429 batas laju, 500 galat server, 502 semua model gagal, 503 AI tidak dikonfigurasi atau cek laju gagal.
 * Efek samping: INSERT dan UPDATE tabel green_career_assessments, panggilan HTTP ke penyedia model.
 */
/**
 * Titik masuk Edge Function (Deno): setiap permintaan HTTP ke fungsi ini masuk ke callback ini (mirip method controller yang menerima `Request`).
 * Contoh permintaan generate: `POST /functions/v1/green-career-assessment` dengan header `Authorization: Bearer <jwt>` dan badan `{ "mode": "generate", "jobId": "<uuid>" }`; balasan sukses: `{ "assessmentId": "...", "job": {...}, "questions": [...] }`.
 * Contoh permintaan score: badan `{ "mode": "score", "assessmentId": "...", "answers": [{ "id": "q1", "question": "...", "answer": "..." }] }`; balasan: `{ "readinessScore": 82, "status": "ready", "feedback": {...} }`.
 * Bila gagal: 401 (token), 400 (masukan), 404 (lowongan atau asesmen), 409 (sudah dinilai), 429 (batas laju), 502 (semua penyedia AI gagal), 500 (galat tak terduga).
 */
Deno.serve(async (req: Request) => {
  // Preflight CORS: browser bertanya "boleh?" sebelum POST lintas-asal; jawab "ok" dengan header cors.
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  // Selain POST ditolak 405 Method Not Allowed.
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  // Semua logika di dalam try; exception tak terduga ditangkap `catch` paling bawah dan dibalas 500 dengan pesan umum.
  try {
    // Token = JWT login pengguna, dikirim otomatis supabase-js sebagai "Authorization: Bearer <jwt>". Tanpa token -> 401.
    /**
     * Ambil JWT dari header `Authorization: Bearer <jwt>`: `?? ""` aman bila header tidak ada, `replace` membuang awalan, `trim` membuang spasi.
     */
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "").trim();
    // Tanpa token: tolak 401.
    if (!token) return json({ error: "Missing auth token" }, 401);
    // Tidak ada kunci model terpasang sama sekali (rantai kosong) -> 503 dan dicatat di log.
    if (MODELS.length === 0) {
      // Catat penyebab ke log Edge Function.
      console.error(`${TAG} not_configured no provider key set`);
      return json({ error: "AI not configured (no provider key set)" }, 503); // Kode 503 = layanan tidak tersedia; pesan Inggris singkat untuk klien, rinciannya hanya di log server.
    }

    // `admin` = klien dengan service role (melewati RLS). `persistSession: false` karena ini server.
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    // Verifikasi JWT ke Supabase Auth. ID dari sini satu-satunya identitas yang dipercaya (analogi Auth::user() di Laravel).
    const { data: userData, error: uErr } = await admin.auth.getUser(token);
    // Token tidak valid atau pengguna tidak ada: tolak 401.
    if (uErr || !userData?.user) return json({ error: "Invalid token" }, 401);
    /**
     * Id pengguna HANYA diambil dari token yang sudah diverifikasi, tidak dari badan permintaan.
     * Kalau diubah: bila `userId` dibaca dari `body`, pengguna bisa meniru pengguna lain (IDOR) dan membaca atau menimpa asesmen mereka.
     */
    const userId = userData.user.id;

    // `await req.json().catch(() => ({}))`: body yang bukan JSON menjadi {} (tidak melempar). `body?.mode ?? "generate"`:
    // bila `mode` tidak dikirim, bawaannya "generate".
    const body = await req.json().catch(() => ({}));
    // Mode permintaan; bawaan "generate" bila tidak dikirim.
    const mode = body?.mode ?? "generate";

    // ---- MODE "generate": buat soal asesmen ----------------------------------------------------------------------
    // Cabang pembuatan soal.
    if (mode === "generate") {
      // jobId wajib. Tidak divalidasi sebagai UUID di sini; bila bentuknya salah, query lowongan berikut mengembalikan
      // tidak ada/galat dan dijawab 404.
      const jobId = body?.jobId;
      // Tanpa `jobId`: tolak 400.
      if (!jobId) return json({ error: "jobId required" }, 400);

      // Padanan SQL (dijalankan dua kali, paralel lewat Promise.all):
      //   SELECT COUNT(*) FROM green_career_assessments WHERE user_id = :userId AND created_at >= :satuJamLalu;
      //   SELECT COUNT(*) FROM green_career_assessments WHERE user_id = :userId AND created_at >= :satuHariLalu;
      // `{ count: "exact", head: true }` = minta hanya jumlah baris (tanpa isi), hemat data. 3_600_000 ms = 1 jam,
      // 86_400_000 ms = 1 hari (garis bawah hanya pemisah digit). `[hourRes, dayRes]` = destructuring hasil Promise.all.
      // Batas laju per pengguna pada tabel green_career_assessments (UX-P7-03): mencegah pemanggilan tanpa batas.
      const nowMs = Date.now();
      const hourAgo = new Date(nowMs - 3_600_000).toISOString(); // Batas waktu satu jam lalu dalam format ISO (untuk filter `created_at`).
      const dayAgo = new Date(nowMs - 86_400_000).toISOString(); // Batas waktu satu hari lalu dalam format ISO.
      /**
       * Dua hitungan paralel: jumlah asesmen pengguna dalam satu jam dan satu hari terakhir (kolom created_at).
       * Kalau diubah: bila batas dihapus, satu pengguna bisa menguras kuota panggilan model dengan memanggil fungsi berulang-ulang.
       */
      const [hourRes, dayRes] = await Promise.all([
        admin.from("green_career_assessments").select("id", { count: "exact", head: true }) // Hitung asesmen pengguna ini (hanya jumlah). SQL: `SELECT count(id) FROM green_career_assessments`.
          .eq("user_id", userId).gte("created_at", hourAgo), // Filter `WHERE user_id = :userId AND created_at >= :satu_jam_lalu`.
        admin.from("green_career_assessments").select("id", { count: "exact", head: true }) // Hitungan kedua, versi satu hari.
          .eq("user_id", userId).gte("created_at", dayAgo), // Filter `WHERE user_id = :userId AND created_at >= :satu_hari_lalu`.
      ]);
      // Gagal gagal-tertutup (fail closed): bila hitungan tidak terbaca, permintaan ditolak 503, bukan diloloskan tanpa batas.
      if (hourRes.error || dayRes.error) {
        console.error(`${TAG} rate_limit_failed code=${hourRes.error?.code ?? dayRes.error?.code ?? "none"}`); // Catat kode galat (bukan isi data) ke log server.
        return json({ error: MSG_SERVER_ERROR }, 503); // Jawab 503 dengan pesan umum; detail galat tidak dibocorkan ke klien.
      }
      // checkAssessmentRateLimit: maksimal 5 per jam dan 15 per hari. Bila terlampaui -> 429 dengan header Retry-After
      // (detik sampai boleh mencoba lagi). `?? 0` = hitungan null dianggap 0.
      const limitCheck = checkAssessmentRateLimit(hourRes.count ?? 0, dayRes.count ?? 0);
      if (!limitCheck.allowed) { // Batas terlampaui: jawab 429 (Too Many Requests) di bawah.
        // Penolakan batas laju: badan berisi pesan, kode "rate_limited", dan detik tunggu.
        return json(
          // Badan JSON.
          { error: limitCheck.message, code: "rate_limited", retryAfterSec: limitCheck.retryAfterSec },
          // Status 429 (Too Many Requests).
          429,
          // Header `Retry-After` memberi tahu klien berapa detik harus menunggu.
          { "Retry-After": String(limitCheck.retryAfterSec) },
        );
      }

      // Padanan SQL: SELECT * FROM jobs WHERE id = :jobId LIMIT 1;
      /**
       * Ambil lowongan dengan klien admin (melewati RLS); `.maybeSingle()` mengembalikan null bila tidak ada.
       * Padanan Eloquent: `Job::find($jobId)`.
       */
      const { data: job } = await admin.from("jobs").select("*").eq("id", jobId).maybeSingle();
      // Lowongan tidak ada: 404.
      if (!job) return json({ error: "Job not found" }, 404);
      // Lowongan privat hanya boleh dibuka pemiliknya. Klien admin melewati RLS, jadi aturan ini dicek manual di sini.
      // Lowongan privat hanya untuk pemiliknya: klien admin melewati RLS. Sebelum migrasi kolomnya belum ada (publik).
      // Lowongan privat milik orang lain dijawab 404 (bukan 403) agar keberadaannya tidak bocor.
      if (job.visibility === "private" && job.created_by !== userId) return json({ error: "Job not found" }, 404);
      // Hanya lowongan bertanda is_green (Karier Hijau) yang boleh diasesmen; selain itu -> 400.
      // Hanya lowongan Karier Hijau: selain itu 400.
      if (!job.is_green) return json({ error: "Job bukan Green Career role" }, 400);

      // Dua query paralel (Promise.all). Padanan SQL:
      // UX-P7-11: tabel `profiles` tidak memiliki kolom `skills`; skill kandidat disimpan di tabel `user_skills`.
      const [profileRes, skillsRes] = await Promise.all([
        // SELECT full_name, current_title, experience_years FROM profiles WHERE id = :userId LIMIT 1;
        admin.from("profiles").select("full_name, current_title, experience_years").eq("id", userId).maybeSingle(),
        // SELECT name FROM user_skills WHERE user_id = :userId LIMIT 50;
        admin.from("user_skills").select("name").eq("user_id", userId).limit(50),
      ]);
      // Galat baca profil/skill hanya dicatat (kode galatnya saja, tanpa data pengguna); asesmen tetap dibuat dengan data yang ada.
      // Galat baca profil: catat kodenya saja; asesmen tetap berjalan dengan profil kosong.
      if (profileRes.error) {
        console.error(`${TAG} profile_read_failed code=${profileRes.error.code ?? "none"}`); // Galat membaca profil dicatat (hanya kode galat), alur tetap lanjut tanpa profil.
      }
      // Galat baca skill: catat kodenya saja.
      if (skillsRes.error) {
        console.error(`${TAG} user_skills_read_failed code=${skillsRes.error.code ?? "none"}`); // Galat membaca skill dicatat (hanya kode galat), alur tetap lanjut tanpa skill.
      }
      // Ubah baris skill menjadi larik nama: `r?.name` aman bila baris null; `typeof ... === "string" ? trim : ""` memastikan
      // string; `.filter(Boolean)` membuang nama kosong.
      const skillNames = (skillsRes.data ?? [])
        // Ambil nama skill (teks yang dipangkas, selain itu kosong).
        .map((r: { name?: unknown }) => (typeof r?.name === "string" ? r.name.trim() : ""))
        // Buang nama kosong.
        .filter(Boolean);
      // Gabungkan profil dan skill menjadi satu objek untuk prompt. Tiga kasus (ternary bersarang): profil ada -> sebar
      // (spread) kolom profil lalu tambah `skills`; profil tidak ada tetapi ada skill -> objek minimal; keduanya kosong -> null.
      const profileWithSkills = profileRes.data
        // Profil ada: gabungkan dengan daftar skill.
        ? { ...profileRes.data, skills: skillNames }
        : skillNames.length > 0 // Profil tidak ada: bila ada skill, buat objek minimal.
          // Profil tidak ada tetapi ada skill: objek mini berisi skill saja.
          ? { full_name: null, current_title: null, experience_years: 0, skills: skillNames }
          // Tidak ada keduanya: null.
          : null;

      // Prompt dibuat fungsi murni (_shared/green-assessment.ts). `{ sys, user }` = destructuring: pesan sistem dan pesan pengguna.
      const { sys, user } = buildGeneratePrompts(job, profileWithSkills);

      // runChain(models, opsi) memanggil model satu per satu sampai jawabannya lolos fungsi `accept`:
      //   - temperature 0.4 (agak deterministik) dan maxTokens 1400 untuk soal;
      //   - timeoutMs = batas satu panggilan, budgetMs = batas total rantai, numesTimeoutMs = batas khusus Numes;
      //   - accept: parseQuestionsReply, yaitu fungsi yang mengembalikan soal atau null (null = jawaban ditolak, coba model lain).
      // Hasil `made` berbentuk { ok: true, value, model, attempts } atau { ok: false, attempts }.
      /**
       * Konsep: rantai model (fallback). `runChain` mencoba model satu per satu; jawaban hanya diterima bila lolos `accept` (`parseQuestionsReply`).
       * Contoh: model 1 timeout, model 2 menjawab JSON soal valid; hasil `{ ok: true, value: [soal...], model: "...", attempts: [2 catatan] }`.
       * Kalau diubah: menaikkan `temperature` membuat soal lebih bervariasi tetapi JSON lebih sering rusak; menurunkan `maxTokens` memotong JSON di tengah.
       */
      const made = await runChain(MODELS, {
        // Awalan log.
        tag: TAG,
        // Pesan system (aturan) lalu user (data lowongan dan kandidat).
        messages: [{ role: "system", content: sys }, { role: "user", content: user }],
        // Suhu 0.4: sedikit variasi soal, tetap cukup konsisten.
        temperature: 0.4,
        // Batas token jawaban untuk soal.
        maxTokens: 1400,
        // Batas waktu per panggilan.
        timeoutMs: AI_CALL_TIMEOUT_MS,
        // Batas waktu total rantai.
        budgetMs: AI_CHAIN_BUDGET_MS,
        // Batas waktu khusus percobaan Numes.
        numesTimeoutMs: NUMES_TIMEOUT_MS,
        // Fungsi penerima jawaban: soal atau null.
        accept: parseQuestionsReply,
      });
      // Semua penyedia gagal -> 502 (hanya jumlah percobaan yang dicatat, tanpa isi), pesan Indonesia untuk pengguna.
      if (!made.ok) {
        // Catat jumlah percobaan (tanpa isi).
        console.error(`${TAG} generate_failed all_providers_failed tried=${made.attempts.length}`);
        // Balas 502 dengan pesan Indonesia.
        return json({ error: MSG_GENERATE_FAILED }, 502);
      }
      // `made.value` bertipe daftar soal (sudah dirapikan oleh parseQuestionsReply/normalizeQuestions).
      const questions = made.value;

      // Padanan SQL:
      //   INSERT INTO green_career_assessments (user_id, job_id, status, assessment)
      //   VALUES (:userId, :jobId, 'interviewing', '{"questions": [...]}') RETURNING id;
      // Soal disimpan di kolom JSON `assessment` supaya nanti jawaban dicocokkan ke soal ASLI. Catatan: kolom `assessment`,
      // `transcript`, dan status "interviewing" diselaraskan oleh migrasi database/migrations/DRAFT_2026-11-26_schema_recovery_and_hardening.sql;
      // database/schema.sql masih mendefinisikan kolom lama (questions, answers). `.select("id").single()` mengembalikan id baris baru.
      const { data: row, error: insErr } = await admin.from("green_career_assessments")
        // Sisipkan baris asesmen: pemilik, lowongan, status "interviewing", dan soal asli di kolom JSON.
        .insert({ user_id: userId, job_id: jobId, status: "interviewing", assessment: { questions } })
        // Minta id baris baru kembali.
        .select("id").single();
      // Gagal simpan -> 500 (hanya kode galat Postgres yang dicatat).
      if (insErr || !row) {
        // Catat kode galat Postgres (tanpa data pengguna).
        console.error(`${TAG} insert_failed table=green_career_assessments code=${insErr?.code ?? "none"}`);
        // Balas 500.
        return json({ error: MSG_SAVE_FAILED }, 500);
      }

      // Balasan: id asesmen (dipakai klien untuk mengirim jawaban), ringkasan lowongan, dan soal.
      return json({ assessmentId: row.id, job: { id: job.id, title: job.title, company: job.company }, questions });
    }

    // ---- MODE "score": nilai jawaban --------------------------------------------------------------------------------
    if (mode === "score") {
      // Wajib: assessmentId dan `answers` berupa larik (Array.isArray).
      // Id asesmen dari klien.
      const assessmentId = body?.assessmentId;
      // Larik jawaban dari klien (bentuknya belum dipercaya).
      const rawAnswers = body?.answers;
      if (!assessmentId || !Array.isArray(rawAnswers)) return json({ error: "assessmentId & answers required" }, 400); // Validasi masukan: tanpa id asesmen atau jawaban bukan larik, jawab 400 (Bad Request).
      // Padanan SQL: SELECT g.*, jobs.* FROM green_career_assessments g LEFT JOIN jobs ON jobs.id = g.job_id
      //              WHERE g.id = :assessmentId AND g.user_id = :userId LIMIT 1;
      // Saringan `.eq("user_id", userId)` WAJIB: klien admin melewati RLS, jadi tanpa ini pengguna bisa menilai asesmen
      // milik orang lain (pola IDOR: akses data lewat id yang ditebak).
      const { data: asmt } = await admin.from("green_career_assessments")
        .select("*, jobs(*)").eq("id", assessmentId).eq("user_id", userId).maybeSingle(); // Ambil asesmen beserta lowongannya (join), hanya milik pengguna ini; `maybeSingle()` = nol atau satu baris tanpa galat.
      // Asesmen tidak ditemukan atau bukan milik pengguna: 404.
      if (!asmt) return json({ error: "Assessment not found" }, 404);
      // Hanya asesmen berstatus "interviewing" yang boleh dinilai. Yang sudah dinilai -> 409 Conflict.
      if (asmt.status !== "interviewing") {
        // Sudah dinilai: 409 dengan kode "already_scored".
        return json({ error: MSG_ALREADY_SCORED, code: "already_scored" }, 409);
      }
      // validateAndBindAnswers: membatasi jumlah dan panjang jawaban, lalu mengikat tiap jawaban ke soal ASLI yang tersimpan
      // di database (teks soal dari klien diabaikan). `bound.ok === false` -> 400 dengan kode dan pesan.
      const bound = validateAndBindAnswers(rawAnswers, asmt.assessment?.questions);
      // Validasi gagal.
      if (!bound.ok) {
        // Balas 400 dengan pesan dan kode dari validator.
        return json({ error: bound.error, code: bound.code }, 400);
      }
      // Jawaban yang sudah terikat ke soal asli.
      const answers = bound.answers;
      // `asmt.jobs ?? {}`: baris lowongan hasil join; objek kosong bila lowongannya sudah dihapus (job_id dibuat null).
      const job = asmt.jobs ?? {};

      // Prompt penilaian dibuat fungsi murni; jawaban pengguna dibungkus tag sebagai data tidak tepercaya (anti prompt injection).
      const { sys, user } = buildScorePrompts(job, answers);

      // Sama seperti mode generate, tetapi maxTokens 900 dan accept: parseScoreReply (null bila tidak ada skor yang terbaca,
      // sehingga model berikutnya dicoba, bukan diam-diam menjadi skor 0).
      const scored = await runChain(MODELS, {
        // Awalan log.
        tag: TAG,
        // Pesan system dan user.
        messages: [{ role: "system", content: sys }, { role: "user", content: user }],
        // Suhu 0.4.
        temperature: 0.4,
        // Batas token jawaban penilaian.
        maxTokens: 900,
        // Batas waktu per panggilan.
        timeoutMs: AI_CALL_TIMEOUT_MS,
        // Batas waktu total rantai.
        budgetMs: AI_CHAIN_BUDGET_MS,
        // Batas waktu khusus Numes.
        numesTimeoutMs: NUMES_TIMEOUT_MS,
        // Fungsi penerima: skor atau null.
        accept: parseScoreReply,
      });
      // Semua penyedia gagal -> 502. Jawaban pengguna belum disimpan, jadi pesan memberi tahu bahwa jawabannya masih di layar.
      if (!scored.ok) {
        // Catat jumlah percobaan.
        console.error(`${TAG} score_failed all_providers_failed tried=${scored.attempts.length}`);
        // Balas 502.
        return json({ error: MSG_SCORE_FAILED }, 502);
      }
      // calibrateScoreWithEvidence: bila jawaban terlalu singkat (kurang dari 15 karakter bermakna atau kurang dari 3 kata)
      // skor dipotong ke 45 agar tidak "ready". `{ score, status, feedback }` = destructuring objek hasil.
      const { score, status, feedback } = calibrateScoreWithEvidence(scored.value, answers);

      // Padanan SQL:
      //   UPDATE green_career_assessments
      //      SET status = :status, readiness_score = :score, transcript = :answers, feedback = :feedback, updated_at = now()
      //    WHERE id = :assessmentId AND user_id = :userId AND status = 'interviewing';
      // Klausa terakhir (status = 'interviewing') bertindak sebagai kunci optimistik: bila dua permintaan menilai bersamaan,
      // hanya yang pertama mengubah baris; yang kedua mengubah nol baris.
      const { error: updErr } = await admin.from("green_career_assessments")
        // Nilai yang disimpan: status, skor, jawaban, umpan balik, dan waktu ubah.
        .update({ status, readiness_score: score, transcript: answers, feedback, updated_at: new Date().toISOString() })
        // Berdasarkan id asesmen.
        .eq("id", assessmentId)
        // Hanya milik pengguna ini.
        .eq("user_id", userId)
        // Hanya bila masih "interviewing" (kunci optimistik).
        .eq("status", "interviewing");
      // Galat simpan tidak membatalkan balasan: skor sudah dihitung, jadi pengguna tetap menerimanya.
      // Skor sudah dihitung, jadi pengguna tetap menerimanya; hanya penyimpanannya yang dicatat gagal.
      if (updErr) console.error(`${TAG} update_failed table=green_career_assessments code=${updErr.code ?? "none"}`);

      // Balasan: skor, status ("ready" atau "needs_development"), dan umpan balik (kekuatan, kesenjangan, jalur pengembangan).
      return json({ readinessScore: score, status, feedback });
    }

    // Mode selain "generate" dan "score" -> 400.
    return json({ error: "Unknown mode" }, 400);
  // Penangkap terakhir: hanya nama galat dan 160 karakter pertama pesannya yang dicatat; pengguna menerima pesan umum.
  } catch (e: any) {
    // Catat hanya nama galat dan 160 karakter pertama pesannya.
    console.error(`${TAG} unhandled ${String(e?.name ?? "Error")}: ${String(e?.message ?? e).slice(0, 160)}`);
    // Balas 500 dengan pesan umum.
    return json({ error: MSG_SERVER_ERROR }, 500);
  }
});

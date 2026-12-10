/**
 * src/services/automationQueue.ts : akses antrean tugas agen (tabel `automation_queue`) dari browser.
 *
 * PERAN FILE
 * Antrean agen adalah daftar tugas yang dikerjakan worker di server, misalnya `apply` (isi formulir lamaran),
 * `email_apply` (kirim lamaran lewat email), atau `search` (cari lowongan). File ini melakukan tiga hal: (1) memasukkan
 * tugas "Isi Formulir Saja" lewat backend (enqueueAutoApply), (2) membaca antrean milik pengguna untuk panel "Antrean
 * Agen" (getQueue), dan (3) mencari tugas terbaru untuk satu lowongan (getStatusForJob). Menulis ke antrean TIDAK
 * dilakukan langsung dari browser: pemasukan tugas selalu lewat backend supaya validasi payload, pemeriksaan
 * persetujuan, dan batas laju per situs berjalan di server.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh:
 *   - src/components/AIApplyModal.tsx : tombol "Isi Formulir Saja" memanggil enqueueAutoApply (tanpa persetujuan;
 *                                       worker hanya mengisi dan berhenti sebelum tombol kirim).
 *   - src/components/QueuePanel.tsx   : panel Antrean Agen (halaman Lamaran Saya) memanggil getQueue(10) dan memuat
 *                                       ulang berkala selama masih ada tugas aktif.
 * Memanggil:
 *   - src/lib/supabase.ts         : sesi login (token) dan query tabel automation_queue, jobs, application_logs.
 *   - src/lib/appConfig.ts        : getApiBaseUrl() untuk alamat backend Fastify.
 *   - src/lib/emailTestMode.ts    : isRealSubmitOffLog, penanda email yang sengaja tidak dikirim karena mode uji.
 *   - Backend: POST /api/queue/apply (backend/api/routes/queue.ts) lalu worker membaca antreannya.
 *
 * ANALOGI LARAVEL / MYSQL
 * automation_queue ~ tabel `jobs` bawaan queue database Laravel (kolom status pending/processing/completed/failed,
 * payload JSON). enqueueAutoApply ~ memanggil route POST yang menjalankan `ApplyJob::dispatch($payload)`. getQueue ~
 * `AutomationQueue::where('user_id', auth()->id())->latest()->limit($n)->get()` ditambah dua `with()` manual untuk
 * judul lowongan dan penanda mode uji email.
 *
 * DAFTAR ISI
 *   - isMockMode          : penanda mode demo.
 *   - QueueEntry          : bentuk satu baris antrean.
 *   - QueueItem           : QueueEntry + judul lowongan + penanda email mode uji.
 *   - QUEUE_COLUMNS       : kolom yang dipilih dari tabel.
 *   - automationQueue.enqueueAutoApply  : masukkan tugas isi formulir lewat backend.
 *   - automationQueue.getQueue          : daftar antrean milik pengguna, dilengkapi judul lowongan.
 *   - automationQueue.getStatusForJob   : tugas antrean terbaru untuk satu lowongan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa enqueueAutoApply memakai fetch ke backend, bukan insert langsung ke tabel lewat Supabase?
 *   J: Insert langsung dari browser melewati validasi server. Backend memeriksa bentuk payload, memverifikasi
 *      persetujuan, dan menegakkan batas lamaran per jam per situs. Tes menjaga agar file ini tidak pernah
 *      memanggil insert ke automation_queue dari browser.
 *   T: Kenapa getQueue melempar galat, bukan mengembalikan array kosong?
 *   J: Array kosong berarti "antrean memang kosong". Bila galat ditelan, pengguna salah mengira tidak ada tugas.
 *      Dengan galat dilempar, QueuePanel bisa menampilkan pesan dan tombol Coba lagi.
 *   T: Kenapa status `completed` pada tugas email bisa menyesatkan?
 *   J: Pada mode uji (ALLOW_REAL_SUBMIT mati) worker menyelesaikan tugas tanpa benar-benar mengirim email dan
 *      menulis log `skipped`. getQueue membaca log itu dan menambahkan email_test_mode supaya layar tidak menulis "Terkirim".
 *   T: Apa yang terjadi bila pengambilan judul lowongan gagal?
 *   J: Tidak ada galat. Judul hanya pelengkap tampilan; entri antrean tetap tampil tanpa judul.
 */
// supabase = klien Supabase JS bersama. Di file ini dipakai untuk: mengambil token login (supabase.auth.getSession),
// mengambil pengguna (supabase.auth.getUser), dan query SELECT ke automation_queue, jobs, dan application_logs.
import { supabase } from "@/lib/supabase";
// getApiBaseUrl() = alamat dasar backend Fastify dari env VITE_API_URL (di mode dev bawaannya http://localhost:4000).
// Melempar ApiConfigError bila build produksi tidak punya VITE_API_URL, supaya tidak diam-diam memanggil alamat salah.
import { getApiBaseUrl } from "@/lib/appConfig";
// isRealSubmitOffLog(log) = fungsi murni: true bila baris application_logs berarti "email tidak dikirim karena pengiriman
// nyata dimatikan (mode uji)". Dipakai di getQueue untuk memberi penanda email_test_mode.
import { isRealSubmitOffLog } from "@/lib/emailTestMode";

// Mode demo: build dengan VITE_MOCK_MODE=true tidak memanggil backend maupun Supabase; method di bawah mengembalikan
// nilai tiruan. `import.meta.env` = variabel env yang dibaca Vite saat build (mirip env() di Laravel).
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * QueueEntry : satu baris tabel automation_queue seperti yang dibaca browser.
 *   - id            : uuid tugas.
 *   - status        : pending (menunggu worker) | processing (sedang dikerjakan) | completed | failed.
 *   - job_type      : jenis tugas: apply | email_apply | search | company_insight (opsional di tipe, bisa tidak ada).
 *   - error_message : alasan gagal, null bila tidak ada.
 *   - created_at / completed_at : waktu masuk dan selesai (ISO string; completed_at null selama belum selesai).
 *   - payload       : JSON isi tugas. Hanya dua kunci yang dibaca di sini: job_id (lowongan) dan approval_request_id.
 */
export interface QueueEntry {
  id: string; // id baris antrean
  /** pending | processing | completed | failed */
  status: string;
  /** apply | email_apply | search | company_insight */
  job_type?: string;
  error_message: string | null; // pesan galat bila tugas gagal (null bila tidak ada)
  created_at: string; // waktu tugas dibuat
  completed_at: string | null; // waktu tugas selesai (null bila belum)
  payload: { job_id?: string; approval_request_id?: string } | null; // muatan tugas: id lowongan dan id persetujuan yang terkait
}

// QueueItem = QueueEntry ditambah dua pelengkap tampilan. `extends` = mewarisi semua properti QueueEntry.
/** Entri antrean milik pengguna, dilengkapi judul lowongan bila payload menyebut job_id. */
export interface QueueItem extends QueueEntry {
  job: { title: string; company: string } | null; // data lowongan yang ditempel (judul, perusahaan) agar kartu antrean bisa menampilkannya
  /** Tugas email yang selesai tetapi emailnya tidak dikirim karena mode uji (log skipped). Hanya terisi bila log terbaca. */
  email_test_mode?: boolean;
}

// Daftar kolom yang diminta ke database (string untuk .select()). Satu konstanta dipakai dua query agar selalu sama dengan
// bentuk QueueEntry. Setara SELECT id, job_type, status, error_message, created_at, completed_at, payload.
const QUEUE_COLUMNS = "id, job_type, status, error_message, created_at, completed_at, payload";

/**
 * automationQueue : objek berisi method akses antrean agen (pola kelas Service). Dipakai `automationQueue.getQueue(10)` dst.
 */
export const automationQueue = {
  // enqueueAutoApply:
  // Tujuan : masukkan tugas `apply` tanpa persetujuan (mode "Isi Formulir Saja": worker mengisi formulir lowongan lalu
  //          BERHENTI sebelum tombol kirim; backend tidak mengizinkan pengiriman untuk tugas tanpa persetujuan).
  // Parameter: jobId = jobs.id. Nilai kembali: { id } = id tugas antrean baru.
  // Langkah : (1) mode demo: tunggu 0,6 detik lalu kembalikan id tiruan; (2) ambil token login dari sesi tersimpan;
  //           (3) POST {API}/api/queue/apply dengan header Authorization: Bearer <token> dan body {"job_id": jobId};
  //           (4) bila status bukan 2xx, ubah jawaban galat menjadi Error berpesan jelas yang membawa `status` HTTP;
  //           (5) baca id tugas dari jawaban sukses.
  // Kasus tepi : tidak ada token -> Error "Not authenticated"; 400/403/409/429 dari backend dilempar dengan pesan server;
  //              jawaban sukses tanpa id -> Error "Server tidak mengembalikan id tugas antrean".
  // Efek samping: menambah satu baris di automation_queue (lewat backend); worker akan mengambilnya.
  // Kalau diubah: mengganti ke insert langsung via Supabase melewati validasi dan batas laju di server (tes keamanan
  //   melarang ini); mengubah nama field body dari job_id merusak kontrak dengan backend.
  /**
   * Enqueue a background auto-apply job via the authenticated backend API (`POST /api/queue/apply`)
   * so payload validation, approval checks, and platform rate limits always run server-side
   * instead of direct browser INSERT into `automation_queue` (audit 47.6 FE-04, 48.1 BS-U4-02).
   */
  async enqueueAutoApply(jobId: string): Promise<{ id: string }> {
    if (isMockMode()) { // mode demo: tidak ada backend
      // Jeda buatan 0,6 detik (setTimeout dibungkus Promise lalu di-await) agar tombol terlihat "bekerja" di mode demo.
      await new Promise((r) => setTimeout(r, 600));
      return { id: `q-${Date.now()}` }; // kembalikan id tugas tiruan
    }
    // getSession() membaca sesi yang tersimpan di browser (tanpa panggilan jaringan). Dari sesi itu diambil access_token
    // (JWT) untuk header Authorization. Tanda `?.` di bawah aman bila session null (belum login).
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token; // token akses sesi login; ?. aman bila sesi kosong
    // Tanpa token backend pasti menjawab 401; gagal lebih awal dengan pesan sendiri. Teks ini Inggris dan bukan untuk
    // ditampilkan mentah; pemanggil menerjemahkan lewat describeError.
    if (!token) throw new Error("Not authenticated");

    // fetch = API bawaan browser untuk HTTP. Template string `${...}` menyusun URL: alamat backend + path route.
    // Header Authorization memakai skema "Bearer": backend membaca JWT dari header ini untuk mengetahui siapa penggunanya
    // (middleware auth di Fastify). Hanya job_id yang dikirim sebagai body (tanpa approval_request_id, jadi ini jalur "isi
    // formulir saja"). Backend (guardQueuePayload) juga selalu membuang field `approved` kiriman klien, jadi persetujuan tidak
    // bisa dipalsukan dari browser.
    const resp = await fetch(`${getApiBaseUrl()}/api/queue/apply`, {
      method: "POST", // POST karena membuat tugas baru di server
      headers: { // header permintaan
        "Content-Type": "application/json", // badan berupa JSON
        Authorization: `Bearer ${token}`, // token login dikirim sebagai Bearer; backend memeriksanya di middleware auth
      },
      body: JSON.stringify({ job_id: jobId }), // badan: hanya id lowongan; selebihnya (profil, surat) dibaca backend dari database
    });
    // resp.ok = status 200..299. Di luar itu backend mengirim JSON {"error": "...", "code": "..."}.
    if (!resp.ok) {
      // Baca badan sebagai teks dulu (bukan langsung .json()) karena galat bisa berupa teks biasa atau HTML dari proxy.
      // `.catch(() => "")` = bila membaca badan gagal, pakai teks kosong dan jangan lempar galat kedua.
      // Backend menjawab {"error": "...", "code": "..."}; tampilkan pesannya saja, bukan JSON mentah, dan bawa status HTTP.
      const text = await resp.text().catch(() => "");
      let message = ""; // pesan galat yang akan dilempar; mulai kosong
      try { // jawaban galat biasanya JSON { error: "..." }, jadi coba diurai
        // Coba urai sebagai JSON; bila bukan JSON, JSON.parse melempar dan blok catch di bawah mengabaikannya.
        // `as { error?: unknown }` = anggap objek ber-field error opsional (tipe dipaksa, isinya diperiksa di baris berikut).
        const parsed = JSON.parse(text) as { error?: unknown };
        // Hanya pesan string yang dipakai, supaya objek aneh tidak tampil sebagai "[object Object]".
        if (typeof parsed?.error === "string") message = parsed.error;
      } catch { // teks bukan JSON: pesan tetap kosong, nanti dipakai teks mentah
        // bukan JSON: pakai teks apa adanya
      }
      // Urutan pesan: pesan dari JSON server, lalu teks mentah, lalu "HTTP <kode>". Object.assign menempelkan properti `status`
      // ke objek Error supaya pemanggil bisa memilih tindakan menurut kode HTTP (mis. 429 = batas per jam tercapai).
      throw Object.assign(new Error(message || text || `HTTP ${resp.status}`), { status: resp.status });
    }
    // Backend menjawab { success: true, jobId }. `as {...}` menyatakan bentuk yang diharapkan; field `id` ikut diterima
    // sebagai cadangan bila format jawaban berubah.
    const body = (await resp.json()) as { jobId?: string; id?: string };
    // `a ?? b` = pakai a bila bukan null/undefined, kalau tidak b.
    const id = body.jobId ?? body.id;
    if (!id) throw new Error("Server tidak mengembalikan id tugas antrean"); // backend harus mengembalikan id; tanpa id tugas tidak bisa dilacak
    return { id }; // kembalikan id tugas antrean
  },

  // getQueue:
  // Tujuan : ambil antrean tugas agen milik pengguna login beserta judul lowongan, untuk panel Antrean Agen.
  // Parameter: limit = jumlah maksimum baris (bawaan 20; QueuePanel memakai 10). Nilai kembali: array QueueItem, terbaru dulu.
  // Langkah : (1) mode demo: array kosong; (2) pengguna login (tanpa itu: Error "Not authenticated");
  //           (3) SELECT kolom antrean WHERE user_id = :me ORDER BY created_at DESC LIMIT :limit;
  //           (4) kumpulkan job_id unik lalu SELECT id, title, company FROM jobs WHERE id IN (...);
  //           (5) untuk tugas email_apply berstatus completed, cari log `skipped` mode uji di application_logs;
  //           (6) gabungkan jadi QueueItem.
  // Kasus tepi : galat query antrean dilempar (disengaja, supaya UI bisa menampilkan "Coba lagi"); galat pencarian judul
  //              dan log mode uji TIDAK dilempar karena hanya pelengkap tampilan.
  // Efek samping: hanya membaca database. Dipanggil berkala oleh QueuePanel selama ada tugas aktif.
  // Kalau diubah: menghapus filter user_id tidak berbahaya untuk keamanan (RLS tetap membatasi) tetapi mengandalkan RLS
  //   sepenuhnya; menghapus `.limit` membaca seluruh riwayat antrean.
  /**
   * Antrean tugas agen milik pengguna yang sedang masuk (terbaru dulu). Galat dilempar, bukan ditelan,
   * supaya halaman bisa menampilkan "Coba lagi" dan tidak berpura-pura antreannya kosong.
   */
  async getQueue(limit = 20): Promise<QueueItem[]> {
    if (isMockMode()) return []; // mode demo: antrean kosong
    // Destructuring bersarang: ambil data.user dari jawaban. user = null bila tidak ada sesi login.
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh membaca antrean

    // KONSEP: query langsung dari browser ke tabel automation_queue lewat Supabase; keamanan baris dijaga RLS (pengguna hanya melihat tugas miliknya), dan .eq("user_id", ...) mempertegas maksud kode.
    // Padanan SQL: SELECT id, job_type, status, error_message, created_at, completed_at, payload FROM automation_queue WHERE user_id = :userId ORDER BY created_at DESC LIMIT :limit. Padanan Eloquent: AutomationQueue::where('user_id', $user->id)->latest()->limit($limit)->get(['id', ...]).
    // Cara lain yang hasilnya sama: memanggil endpoint backend GET /api/automation/queue (lewat automationApi.getQueue) yang menjalankan SQL yang sama di server; lebih lambat satu lompatan jaringan tetapi aturan akses bisa dipusatkan. Kalau diubah: tanpa .limit() seluruh riwayat tugas ikut diunduh; tanpa .order() urutannya tidak terjamin; mengganti ascending ke true menaruh tugas terlama di atas.
    const { data, error } = await supabase // kirim query; destructuring { data, error } = pola standar Supabase (tidak melempar sendiri)
      .from("automation_queue") // dari tabel antrean otomasi
      .select(QUEUE_COLUMNS) // hanya kolom yang dipakai kartu (QUEUE_COLUMNS)
      .eq("user_id", user.id) // hanya baris milik pengguna ini
      .order("created_at", { ascending: false }) // terbaru dulu
      .limit(limit); // batasi jumlah baris
    if (error) throw error; // bila ada galat, lempar agar pemanggil (React Query) menampilkan keadaan galat

    // `as unknown as QueueEntry[]` = pernyataan tipe dua langkah: lepas tipe asli ke `unknown` dulu, lalu paksa ke QueueEntry[].
    // Dipakai karena tipe hasil select() bertipe longgar dan tidak otomatis cocok dengan QueueEntry.
    const rows = (data ?? []) as unknown as QueueEntry[];
    // Kumpulkan job_id dari payload: map mengambilnya (bisa undefined), filter dengan type guard `(v): v is string` membuang
    // yang bukan string, `new Set` membuang duplikat, `Array.from` mengubah Set kembali menjadi array.
    const jobIds = Array.from(new Set(rows.map((r) => r.payload?.job_id).filter((v): v is string => typeof v === "string")));
    // Kamus job_id -> { title, company } untuk menempelkan judul lowongan ke tiap entri antrean.
    const titles = new Map<string, { title: string; company: string }>();
    if (jobIds.length > 0) { // hanya bila ada id lowongan di muatan tugas
      // SELECT id, title, company FROM jobs WHERE id IN (:jobIds). `error` sengaja tidak dibaca: bila gagal, `jobs`
      // undefined lalu `jobs ?? []` di baris berikut membuat daftar kosong dan entri tampil tanpa judul.
      // Judul hanya pelengkap tampilan: bila gagal, entri tetap tampil tanpa judul.
      const { data: jobs } = await supabase.from("jobs").select("id, title, company").in("id", jobIds);
      for (const j of (jobs ?? []) as Array<{ id: string; title: string; company: string }>) titles.set(j.id, { title: j.title, company: j.company }); // isi peta id -> { judul, perusahaan }; for...of dengan cast tipe karena data dari Supabase bertipe longgar
    }
    // Himpunan approval_request_id dari tugas email yang "selesai" tetapi sebenarnya tidak terkirim (mode uji).
    // Email yang selesai tanpa terkirim (mode uji) tercatat di log, bukan di status antrean. Hanya pelengkap tampilan:
    // bila log tidak terbaca, tugasnya tetap tampil dengan status antreannya.
    const testMode = new Set<string>();
    // Hanya tugas email_apply yang sudah completed dan punya approval_request_id yang perlu dicek. `r.payload!.` = tanda
    // seru adalah non-null assertion: filter di atasnya sudah memastikan payload ada, jadi TypeScript diminta percaya.
    const emailApprovalIds = Array.from(new Set(
      rows // mulai dari seluruh baris antrean
        .filter((r) => r.job_type === "email_apply" && r.status === "completed" && typeof r.payload?.approval_request_id === "string") // pilih tugas email_apply yang selesai dan punya id persetujuan (kandidat penanda mode uji)
        .map((r) => r.payload!.approval_request_id as string), // ambil id persetujuannya (! = yakin tidak null karena sudah disaring di atas)
    ));
    // Tanpa tugas email yang selesai, lewati query log sama sekali.
    if (emailApprovalIds.length > 0) {
      // Padanan SQL: SELECT status, details FROM application_logs WHERE action = 'email_apply' AND status = 'skipped'
      // AND details->>'approval_request_id' IN (:ids). Operator `->>` = ambil field JSON sebagai teks (Postgres).
      // Rantai .eq/.in di bawah ini dijaga tes agar tidak disisipi baris lain.
      const { data: logs, error: logError } = await supabase
        .from("application_logs") // dari tabel log lamaran
        .select("status, details") // hanya kolom status dan rincian; dua baris berikutnya menyaring aksi email_apply berstatus skipped
        .eq("action", "email_apply")
        .eq("status", "skipped")
        .in("details->>approval_request_id", emailApprovalIds); // operator ->> membaca field teks di dalam kolom JSON details; Padanan SQL: WHERE details->>'approval_request_id' IN (...)
      // Galat dicatat ke konsol browser saja; tidak dilempar karena penanda mode uji hanya pelengkap tampilan.
      if (logError) console.warn("[queue] email log lookup skipped:", logError.message);
      for (const log of (logs ?? []) as Array<{ status?: string; details?: { approval_request_id?: unknown } }>) { // telusuri log yang ketemu
        const id = log.details?.approval_request_id; // id persetujuan di dalam rincian log
        // Log dihitung mode uji hanya bila isRealSubmitOffLog membenarkannya (alasan real_submit_off, bukan skipped karena sebab lain).
        if (typeof id === "string" && isRealSubmitOffLog(log)) testMode.add(id);
      }
    }
    // Bentuk akhir: salin semua kolom baris (`...r`), tambahkan `job` (judul/perusahaan atau null), dan sisipkan
    // email_test_mode: true hanya bila tugas ini termasuk mode uji. `...(kondisi ? {a: 1} : {})` = spread bersyarat:
    // menyebar objek berisi penanda atau objek kosong, jadi properti itu tidak ada sama sekali bila tidak berlaku.
    // String(...) di baris itu dipakai agar Set.has menerima undefined sebagai teks "undefined" yang tidak pernah cocok.
    return rows.map((r) => ({
      ...r, // salin semua kolom antrean
      job: (r.payload?.job_id && titles.get(r.payload.job_id)) || null, // tempelkan judul dan perusahaan lowongan bila ada, selain itu null
      ...(testMode.has(String(r.payload?.approval_request_id)) ? { email_test_mode: true } : {}), // tandai email_test_mode bila persetujuan ini dilewati karena kirim sungguhan sedang dimatikan; sebar objek kosong bila tidak
    }));
  },

  // getStatusForJob:
  // Tujuan : tugas antrean TERBARU milik pengguna untuk satu lowongan (untuk label "antre / diproses / selesai").
  // Parameter: jobId = jobs.id. Nilai kembali: QueueEntry atau null (mode demo, belum login, atau tidak ketemu).
  // Langkah : ambil 30 tugas terbaru milik pengguna, lalu cari di memori yang payload.job_id-nya sama dengan jobId.
  // Kasus tepi : kolom job_id ada di dalam JSON payload sehingga tidak difilter di SQL; bila tugas lowongan itu lebih tua
  //              dari 30 tugas terbaru, hasilnya null. Galat query tidak dilempar (tidak membaca `error`), jadi gagal baca
  //              sama dengan "tidak ada tugas".
  // Catatan : pencarian di seluruh src menunjukkan method ini tidak dipanggil komponen mana pun; hanya tes yang memeriksa
  //           keberadaannya. Kemungkinan sisa fitur lama.
  /** Latest queue entry for a given job (for showing "queued / processing / done"). */
  async getStatusForJob(jobId: string): Promise<QueueEntry | null> {
    if (isMockMode()) return null; // mode demo: tidak ada status
    const { data: { user } } = await supabase.auth.getUser(); // pengguna yang login
    if (!user) return null; // tanpa login: tidak ada status (tidak melempar galat)

    const { data } = await supabase // query antrean pengguna (padanan SQL: SELECT ... FROM automation_queue WHERE user_id = :userId ORDER BY created_at DESC LIMIT 30)
      .from("automation_queue") // dari tabel antrean otomasi
      .select(QUEUE_COLUMNS) // kolom yang dipakai kartu
      .eq("user_id", user.id) // hanya baris milik pengguna ini
      .order("created_at", { ascending: false }) // terbaru dulu
      // Hanya 30 tugas terbaru yang dibaca; sisanya tidak dicari.
      .limit(30);

    // `.find(...)` mengembalikan elemen pertama yang cocok. Karena urutan terbaru dulu, yang pertama = tugas terbaru. `?? null`
    // mengganti undefined (tidak ketemu) menjadi null.
    return ((data || []) as unknown as QueueEntry[]).find((q) => q.payload?.job_id === jobId) ?? null;
  },
};

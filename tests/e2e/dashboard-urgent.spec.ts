// Tes e2e Playwright untuk banner Tindakan mendesak di Beranda (src/routes/dashboard.tsx). Backend dan Supabase ditiru oleh MockBackend
// lewat page.route, jadi tidak ada jaringan nyata. Fokus: setiap tahap kartu Menunggu yang butuh tindakan ikut dihitung, banner hanya membaca, tidak polling.
// Padanan Laravel: Laravel Dusk (browser test) dengan Http::fake untuk API dan factory untuk data persetujuan, antrean, dan log.
import { expect, test } from "./helpers/test";  // fixture test dan expect yang memasang penjaga offline
import type { MockBackend } from "./helpers/mockBackend";  // tipe backend tiruan
import { applicationRow, applyLog, approval, approvedApproval, awaitingCodeLog, isoAgo, jobRow, queueRow, questionsLog, stoppedLog } from "./helpers/fixtures";  // pabrik data tiruan untuk persetujuan, antrean, dan log

/**
 * Banner "Tindakan mendesak" di Beranda (src/routes/dashboard.tsx, E2E-06). Kode aplikasi asli; backend dan Supabase
 * palsu (tests/e2e/helpers). Yang dijaga: banner menghitung setiap kartu tab Menunggu yang butuh tindakan pengguna
 * (draf, kode, pertanyaan, kode gagal, kirim belum terkonfirmasi, perlu diisi sendiri, panel Email, terisi belum
 * terkirim, gagal bisa dicoba lagi, mode uji, dan berhenti karena login atau CAPTCHA), angkanya sama dengan kartu di tab
 * Menunggu halaman Persetujuan, kartu yang sedang diproses atau menunggu giliran tidak dihitung, hanya membaca (tidak
 * ada tulis ke tabel yang dikunci RLS), tidak polling, dan tidak membuat Beranda menunggu backend.
 */

const DAY = 24 * 3600_000;  // satu hari dalam milidetik

// Kelompok tes banner Tindakan mendesak.
test.describe("Beranda: banner Tindakan mendesak", () => {
  // Persetujuan pending, kode keamanan, dan pertanyaan agen dihitung dan banner hanya membaca.
  test("persetujuan pending, kode keamanan, dan pertanyaan agen dihitung dan mengarah ke Persetujuan", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1"), approval("apr-2")];  // dua persetujuan menunggu
    // Kode dan pertanyaan agen hanya dihitung untuk persetujuan yang masih berlaku (disetujui dan belum kedaluwarsa).
    backend.state.history = [approvedApproval("apr-otp"), approvedApproval("apr-ask")];  // persetujuan yang sudah disetujui untuk kode dan pertanyaan
    backend.state.queue = [  // dua tugas antrean
      queueRow("queue-otp", "apr-otp", "processing"),  // tugas yang sedang diproses
      queueRow("queue-ask", "apr-ask", "completed"),  // tugas yang sudah selesai
    ];
    backend.state.logs = [  // log untuk antrean itu
      awaitingCodeLog("queue-otp", "apr-otp"),  // log agen menunggu kode
      applyLog("queue-ask", "apr-ask", "ready", {  // log siap dengan pertanyaan
        questions: [{ key: "gaji", label: "Ekspektasi gaji?", kind: "text", required: true }],  // satu pertanyaan tentang gaji
      }),
    ];

    await app.goto("/dashboard");  // buka Beranda
    const banner = app.getByTestId("dashboard-urgent-actions");  // banner tindakan mendesak
    await expect(banner).toBeVisible();  // banner tampil
    await expect(banner).toContainText("2 draf menunggu persetujuanmu");  // teks dua draf menunggu persetujuan
    await expect(banner).toContainText("1 lamaran menunggu kode keamanan");  // teks satu lamaran menunggu kode
    await expect(banner).toContainText("1 lamaran menunggu jawaban pertanyaan formulir");  // teks satu lamaran menunggu jawaban
    await expect(banner.getByRole("link", { name: /Tinjau di Persetujuan/ })).toHaveAttribute("href", "/approvals");  // tautan menuju halaman Persetujuan

    // Hanya membaca: tidak ada tulis ke PostgREST. Data kartu dibaca oleh pemuat yang sama dengan halaman Persetujuan.
    expect(backend.restWrites).toEqual([]);  // tidak ada tulis ke PostgREST
    const tables = new Set(backend.restReads.map((r) => r.path.split("/").pop()));  // nama tabel yang dibaca
    expect(tables.has("automation_queue")).toBe(true);  // tabel antrean dibaca
    expect(tables.has("application_logs")).toBe(true);  // tabel log dibaca
  });

  // Kartu perlu dicek karena kirim belum terkonfirmasi ikut dihitung dan terbawa ke Persetujuan.
  test("kartu Binance 'perlu dicek: kirim belum terkonfirmasi' (kedaluwarsa, tetap di Menunggu) disebut banner dan angkanya sama dengan tab Menunggu", async ({ app, backend }) => {
    // Temuan production 26 November 2026, 23.20 WIB: Menunggu berisi 2 kartu (draf Uji Applify dan Binance), banner hanya
    // menyebut 1 draf. Kartu Binance masa berlakunya lewat tetapi sengaja tetap di Menunggu dengan tiga tindakan.
    backend.state.pending = [approval("apr-uji", { job_title: "Uji Applify (Peneliti)" })];  // satu draf uji menunggu
    backend.state.history = [  // riwayat berisi persetujuan Binance
      approvedApproval("apr-bin", { job_title: "Operations Analyst", company: "Binance", created_at: isoAgo(3 * DAY), reviewed_at: isoAgo(3 * DAY), expires_at: isoAgo(2 * DAY) }),
    ];
    backend.state.jobs = [jobRow("job-apr-bin", { external_url: "https://jobs.example.test/binance" })];  // lowongan dengan alamat luar
    backend.state.queue = [queueRow("queue-bin", "apr-bin", "completed", { created_at: isoAgo(3 * DAY) })];  // antrean selesai
    backend.state.logs = [applyLog("queue-bin", "apr-bin", "submit_unverified", {}, { created_at: isoAgo(3 * DAY) })];  // log kirim belum terkonfirmasi

    await app.goto("/dashboard");  // buka Beranda
    const banner = app.getByTestId("dashboard-urgent-actions");  // banner tindakan mendesak
    await expect(banner).toContainText("Ada 2 tindakan");  // dua tindakan
    await expect(banner).toContainText("1 draf menunggu persetujuanmu");  // satu draf menunggu persetujuan
    await expect(banner).toContainText("1 lamaran perlu dicek: kirim belum terkonfirmasi");  // satu lamaran perlu dicek
    expect(backend.restWrites).toEqual([]);  // tidak ada tulis

    // Tautan banner membawa ke tab Menunggu yang berisi tepat 2 kartu itu.
    await banner.getByRole("link", { name: /Tinjau di Persetujuan/ }).click();  // klik tautan banner
    await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText("2");  // tab Menunggu aktif
    await expect(app.getByRole("heading", { name: "Uji Applify (Peneliti)" })).toBeVisible();  // kartu draf uji ada
    await expect(app.getByRole("heading", { name: "Operations Analyst" })).toBeVisible();  // kartu Binance ada
    await expect(app.getByText("Perlu dicek, kirim belum terkonfirmasi")).toBeVisible();  // teks perlu dicek tampil
  });

  // Kartu perlu dicek yang sudah ditutup atau terkirim tidak ikut dihitung.
  test("kartu 'perlu dicek' yang sudah ditutup atau terkirim tidak dihitung banner, dan draf pending kedaluwarsa juga tidak", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-lazy", { expires_at: isoAgo(2 * 3600_000) })];  // satu draf menunggu
    backend.state.history = [  // riwayat dengan dua persetujuan
      approvedApproval("apr-closed", { expires_at: isoAgo(2 * DAY) }),  // persetujuan yang sudah ditutup
      approvedApproval("apr-sent", { expires_at: isoAgo(2 * DAY) }),  // persetujuan yang sudah terkirim
    ];
    backend.state.queue = [queueRow("queue-closed", "apr-closed", "completed"), queueRow("queue-sent", "apr-sent", "completed")];  // antrean untuk keduanya
    backend.state.logs = [  // log kirim belum terkonfirmasi
      applyLog("queue-closed", "apr-closed", "submit_unverified"),  // log untuk yang ditutup
      applyLog("queue-sent", "apr-sent", "submit_unverified"),  // log untuk yang terkirim
      { action: "apply", status: "success", job_id: "job-apr-sent", created_at: isoAgo(1 * 60_000), details: { approval_request_id: "apr-sent", manual: true, confirmed_by: "user" } },  // log kirim sukses untuk lowongan itu
    ];
    backend.state.claims = { "apr-closed": { approvalId: "apr-closed", state: "closed", channel: null } };  // klaim yang menutup persetujuan

    await app.goto("/dashboard");  // buka Beranda
    await expect(app.getByRole("heading", { level: 1 }).first()).toBeVisible();  // judul Beranda tampil
    await expect(app.getByTestId("dashboard-urgent-actions")).toHaveCount(0);  // banner tidak ditampilkan
  });

  // Pertanyaan dan kode dari persetujuan kedaluwarsa tidak dihitung.
  test("pertanyaan dan kode dari persetujuan kedaluwarsa tidak dihitung: banner tidak menautkan ke kartu yang tidak ada di Menunggu", async ({ app, backend }) => {
    // Temuan Gemini 26 November 2026: banner menghitung pertanyaan agen, tetapi /approvals tidak menampilkannya karena
    // persetujuannya sudah kedaluwarsa dan kartunya ada di Riwayat. Hanya persetujuan yang masih berlaku yang dihitung.
    backend.state.history = [approvedApproval("apr-old-otp", { expires_at: isoAgo(2 * 3600_000) }), approvedApproval("apr-old-ask", { expires_at: isoAgo(2 * 3600_000) })];  // persetujuan lama yang sudah kedaluwarsa
    // Percobaan sudah selesai (sisa log awaiting_code dari percobaan lama): tidak ada agen yang menunggu, kartunya ada di Riwayat.
    backend.state.queue = [queueRow("queue-otp", "apr-old-otp", "completed"), queueRow("queue-ask", "apr-old-ask", "completed")];  // tugas yang sudah selesai
    backend.state.logs = [  // log lama
      awaitingCodeLog("queue-otp", "apr-old-otp"),  // log menunggu kode dari percobaan lama
      applyLog("queue-ask", "apr-old-ask", "ready", {  // log pertanyaan dari percobaan lama
        questions: [{ key: "gaji", label: "Ekspektasi gaji?", kind: "text", required: true }],
      }),
    ];

    await app.goto("/dashboard");  // buka Beranda
    await expect(app.getByRole("heading", { level: 1 }).first()).toBeVisible();  // judul Beranda tampil
    await expect(app.getByTestId("dashboard-urgent-actions")).toHaveCount(0);  // banner tidak ditampilkan
  });

  // Agen masih menunggu kode walau masa berlaku habis: kartu dan banner tetap ada.
  test("agen masih menunggu kode walau masa berlaku habis: kartunya tetap di Menunggu, jadi banner menghitungnya", async ({ app, backend }) => {
    // Tugas yang masih berjalan tidak ikut ditutup saat masa berlakunya habis (approvalTabs.placeApproval), jadi halaman
    // Persetujuan menampilkan kolom kodenya. Banner memakai penempatan yang sama dan harus menyebutnya.
    backend.state.history = [approvedApproval("apr-otp", { job_title: "Data Analyst", expires_at: isoAgo(5 * 60_000) })];  // persetujuan lewat masa berlaku
    backend.state.queue = [queueRow("queue-otp", "apr-otp", "processing")];  // tugas masih berjalan
    backend.state.logs = [awaitingCodeLog("queue-otp", "apr-otp")];  // log menunggu kode

    await app.goto("/dashboard");  // buka Beranda
    await expect(app.getByTestId("dashboard-urgent-actions")).toContainText("1 lamaran menunggu kode keamanan");  // banner tampil
    await app.getByTestId("dashboard-urgent-actions").getByRole("link", { name: /Tinjau di Persetujuan/ }).click();  // klik tautan banner
    await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText("1");  // tab Menunggu aktif
    await expect(app.getByRole("heading", { name: "Data Analyst" })).toBeVisible();  // kartu lowongan ada
  });

  // Tanpa tindakan mendesak banner tidak muncul.
  test("tanpa tindakan mendesak banner tidak muncul", async ({ app, backend }) => {
    await app.goto("/dashboard");  // buka Beranda
    await expect(app.getByRole("heading", { level: 1 }).first()).toBeVisible();  // judul Beranda tampil
    await expect(app.getByTestId("dashboard-urgent-actions")).toHaveCount(0);  // banner tidak ada
  });

  // Tidak polling: waktu tunggu tidak menambah panggilan.
  test("tidak polling: waktu tunggu tidak menambah panggilan persetujuan atau antrean", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1")];  // satu persetujuan menunggu
    await app.goto("/dashboard");  // buka Beranda
    await expect(app.getByTestId("dashboard-urgent-actions")).toBeVisible();  // banner tampil
    const count = () =>  // hitung panggilan persetujuan dan pembacaan antrean
      backend.apiCalls.filter((c) => c.path === "/api/approvals/pending").length +
      backend.restReads.filter((r) => r.path.endsWith("/automation_queue")).length;
    const before = count();  // hitungan sebelum menunggu
    await app.waitForTimeout(3000);  // tunggu tiga detik
    expect(count()).toBe(before);  // hitungan tidak berubah
  });

  // Backend persetujuan lambat: Beranda tampil lebih dulu, banner menyusul.
  test("backend persetujuan lambat: Beranda tampil lebih dulu, banner menyusul sesudah backend menjawab", async ({ app, backend }) => {
    backend.state.pending = [approval("apr-1")];  // satu persetujuan menunggu
    let release!: () => void;  // pemicu untuk melepas rute
    const gate = new Promise<void>((resolve) => {  // gerbang berupa promise
      release = resolve;  // simpan fungsi pelepas
    });
    // Rute yang dipasang belakangan dicoba lebih dulu; fallback() meneruskan ke tiruan backend setelah gerbang dibuka.
    await app.route("**/mock-api/api/approvals/pending", async (route) => {  // rute persetujuan ditahan
      await gate;  // tunggu gerbang dibuka
      await route.fallback();  // lanjutkan ke backend tiruan
    });
    await app.goto("/dashboard");  // buka Beranda
    await expect(app.getByRole("heading", { level: 1 }).first()).toBeVisible();  // judul Beranda tampil lebih dulu
    await expect(app.getByTestId("dashboard-urgent-actions")).toHaveCount(0);  // banner belum ada
    release();  // lepas gerbang
    await expect(app.getByTestId("dashboard-urgent-actions")).toContainText("1 draf menunggu persetujuanmu");  // banner tampil sesudahnya
  });

  // Backend persetujuan gagal: Beranda tetap tampil dan banner tidak muncul.
  test("backend persetujuan gagal: Beranda tetap tampil dan banner tidak muncul", async ({ app, backend }) => {
    backend.override("GET /api/approvals/pending", { status: 500, body: { error: "boom" } });  // paksa respons galat server
    await app.goto("/dashboard");  // buka Beranda
    await expect(app.getByRole("heading", { level: 1 }).first()).toBeVisible();  // judul Beranda tampil
    await expect(app.getByTestId("dashboard-urgent-actions")).toHaveCount(0);  // banner tidak ada
    await expect(app.getByText("Data belum bisa dimuat")).toHaveCount(0);  // pesan data belum bisa dimuat tampil
  });
});

// ---- setiap tahap Menunggu yang butuh tindakan ikut dihitung (keputusan Hans, 27 November 2026) -----------------------

const LINKEDIN_URL = "https://www.linkedin.com/jobs/view/999";  // alamat LinkedIn contoh
const MAIL_JOB = { platform_source: "jooble", external_url: "https://jooble.example.test/em", description: "Kirim CV ke hr@perusahaan-contoh.co.id" };  // data lowongan untuk jalur email

interface UrgentStage {  // bentuk satu tahap kartu Menunggu
  name: string;  // nama tahap
  /** Teks baris banner, dan data-testid barisnya. null = kartu Menunggu yang tidak dihitung. */
  line: { field: string; text: string } | null;  // teks baris banner dan penanda uji barisnya
  /** Label kartu di tab Menunggu. */
  cardLabel: string | RegExp;  // label kartu di tab Menunggu
  seed: (backend: MockBackend, id: string) => void;  // penyiap data tahap
}

const live = (id: string, over: Record<string, unknown> = {}) => approvedApproval(id, { job_title: `Judul ${id}`, platform: "web", ...over });  // pembuat persetujuan berlaku untuk tahap
const webJob = (id: string, over: Record<string, unknown> = {}) => jobRow(`job-${id}`, { platform_source: "web", external_url: `https://karier.example.test/${id}`, ...over });  // pembuat lowongan web

const URGENT_STAGES: UrgentStage[] = [  // daftar semua tahap
  {  // tahap draf menunggu persetujuan
    name: "draf menunggu persetujuan",  // nama tahap
    line: { field: "pendingApprovalsCount", text: "1 draf menunggu persetujuanmu." },  // baris banner jumlah draf
    cardLabel: "Menunggu persetujuan",  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.pending.push(approval(id, { job_title: `Judul ${id}` }));  // tambah persetujuan pending
    },
  },
  {  // tahap perlu diisi sendiri
    name: "perlu diisi sendiri (LinkedIn)",  // nama tahap
    line: { field: "fillYourselfCount", text: "1 lamaran perlu diisi sendiri." },  // baris banner perlu diisi sendiri
    cardLabel: "Perlu diisi sendiri",  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id, { platform: "linkedin" }));  // persetujuan berlaku untuk LinkedIn
      b.state.jobs.push(webJob(id, { platform_source: "linkedin", external_url: LINKEDIN_URL }));  // lowongan LinkedIn
    },
  },
  {  // tahap kirim lewat panel Email
    name: "kirim lewat panel Email",  // nama tahap
    line: { field: "sendByEmailCount", text: "1 lamaran perlu dikirim lewat panel Email." },  // baris banner kirim lewat email
    cardLabel: "Kirim lewat panel Email",  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id, { platform: "jooble" }));  // persetujuan berlaku untuk Jooble
      b.state.jobs.push(webJob(id, MAIL_JOB));  // lowongan jalur email
    },
  },
  {  // tahap kode tidak dimasukkan
    name: "kode tidak dimasukkan (code_timeout)",  // nama tahap
    line: { field: "codeFailedCount", text: "1 lamaran perlu dicek: kode keamanan tidak dimasukkan atau ditolak." },  // baris banner kode gagal
    cardLabel: "Perlu dicek: kode tidak dimasukkan",  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id));  // persetujuan berlaku
      b.state.queue.push(queueRow(`q-${id}`, id, "completed"));  // tugas selesai
      b.state.logs.push(stoppedLog(`q-${id}`, id, null, { reason: "code_timeout" }));  // log berhenti karena kode tidak dimasukkan
    },
  },
  {  // tahap kode ditolak
    name: "kode ditolak (code_rejected)",  // nama tahap
    line: { field: "codeFailedCount", text: "1 lamaran perlu dicek: kode keamanan tidak dimasukkan atau ditolak." },  // baris banner kode gagal
    cardLabel: /Perlu dicek: kode/,  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id));  // persetujuan berlaku
      b.state.queue.push(queueRow(`q-${id}`, id, "completed"));  // tugas selesai
      b.state.logs.push(stoppedLog(`q-${id}`, id, null, { reason: "code_rejected" }));  // log berhenti karena kode ditolak
    },
  },
  {  // tahap CAPTCHA menahan agen
    name: "CAPTCHA menahan agen",  // nama tahap
    line: { field: "otherActionCount", text: "1 lamaran berhenti dan perlu tindakanmu (login, CAPTCHA, atau isian wajib)." },  // baris banner tindakan lain
    cardLabel: /CAPTCHA/,  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id));  // persetujuan berlaku
      b.state.queue.push(queueRow(`q-${id}`, id, "completed"));  // tugas selesai
      b.state.logs.push(applyLog(`q-${id}`, id, "incomplete", { reason: "captcha_blocked" }));  // log tidak lengkap karena CAPTCHA
    },
  },
  {  // tahap kirim belum terkonfirmasi
    name: "kirim belum terkonfirmasi",  // nama tahap
    line: { field: "unverifiedCount", text: "1 lamaran perlu dicek: kirim belum terkonfirmasi." },  // baris banner belum terkonfirmasi
    cardLabel: "Perlu dicek, kirim belum terkonfirmasi",  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id, { expires_at: isoAgo(2 * DAY) }));  // persetujuan yang masa berlakunya sudah lewat
      b.state.queue.push(queueRow(`q-${id}`, id, "completed", { created_at: isoAgo(3 * DAY) }));  // tugas selesai
      b.state.logs.push(applyLog(`q-${id}`, id, "submit_unverified", {}, { created_at: isoAgo(3 * DAY) }));  // log kirim belum terkonfirmasi
    },
  },
  {  // tahap terisi belum terkirim
    name: "terisi, belum terkirim",  // nama tahap
    line: { field: "filledNotSentCount", text: "1 lamaran terisi, belum terkirim." },  // baris banner terisi belum terkirim
    cardLabel: /Terisi|Formulir terisi|Formulir diisi/,  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id));  // persetujuan berlaku
      b.state.queue.push(queueRow(`q-${id}`, id, "completed"));  // tugas selesai
      b.state.logs.push(stoppedLog(`q-${id}`, id, "not_allowed"));  // log berhenti karena situs belum diizinkan
    },
  },
  {  // tahap belum terkirim bisa dicoba lagi
    name: "belum terkirim, bisa dicoba lagi",  // nama tahap
    line: { field: "failedRetryCount", text: "1 lamaran belum terkirim, bisa dicoba lagi." },  // baris banner bisa dicoba lagi
    cardLabel: /Belum terkirim, bisa dicoba lagi/,  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id));  // persetujuan berlaku
      b.state.queue.push(queueRow(`q-${id}`, id, "failed", { error_message: "Timeout membuka formulir" }));  // tugas gagal
    },
  },
  {  // tahap email tidak dikirim karena mode uji
    name: "email tidak dikirim karena mode uji",  // nama tahap
    line: { field: "testModeCount", text: "1 lamaran belum dikirim (mode uji)." },  // baris banner mode uji
    cardLabel: "Belum dikirim (mode uji)",  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id));  // persetujuan berlaku
      b.state.queue.push({ ...queueRow(`q-${id}`, id, "completed"), job_type: "email_apply" });  // tugas email selesai
      b.state.logs.push({  // log email dilewati
        action: "email_apply",  // aksi email
        status: "skipped",  // status dilewati
        job_id: `job-${id}`,  // lowongan terkait
        created_at: isoAgo(60_000),  // waktu satu menit lalu
        details: { to: "hrd@perusahaan.test", approval_request_id: id, reason: "real_submit_off", note: "email tidak dikirim" },  // rincian alamat tujuan
      });
    },
  },
  // Kartu Menunggu yang tidak dihitung: agen bekerja atau belum ada yang bisa dilakukan pengguna.
  {  // tahap sedang diproses
    name: "sedang diproses",  // nama tahap
    line: null,  // tidak punya baris banner
    cardLabel: "Sedang diproses",  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id));  // persetujuan berlaku
      b.state.queue.push(queueRow(`q-${id}`, id, "processing"));  // tugas sedang diproses
    },
  },
  {  // tahap menunggu giliran
    name: "menunggu giliran",  // nama tahap
    line: null,  // tidak punya baris banner
    cardLabel: "Menunggu giliran",  // label kartu
    seed: (b, id) => {  // penyiap data
      b.state.history.push(live(id));  // persetujuan berlaku
      b.state.jobs.push(webJob(id));  // lowongan web
    },
  },
];

// Banner menghitung setiap tahap Menunggu dan angkanya sama dengan kartu di tab Menunggu.
test.describe("Beranda: banner menghitung setiap tahap Menunggu yang butuh tindakan", () => {
  for (const stage of URGENT_STAGES) {  // satu tes per tahap
    // Satu tes per tahap: banner sesuai bila tahap dihitung, kartu tetap ada di Menunggu.
    test(`${stage.name}: ${stage.line ? "satu baris banner, angkanya sama dengan satu kartu di Menunggu" : "kartu ada di Menunggu tetapi tidak dihitung banner"}`, async ({ app, backend }) => {
      const id = "apr-stage";  // id persetujuan tahap
      stage.seed(backend, id);  // isi data tahap
      await app.goto("/dashboard");  // buka Beranda

      const banner = app.getByTestId("dashboard-urgent-actions");  // banner tindakan mendesak
      if (stage.line) {  // tahap yang dihitung
        await expect(banner).toContainText("Ada 1 tindakan");  // satu tindakan
        await expect(banner.getByTestId(`urgent-${stage.line.field}`)).toHaveText(stage.line.text);  // baris banner sesuai
        await expect(banner.getByRole("listitem")).toHaveCount(1);  // hanya satu baris
        await expect(banner.getByRole("link", { name: /Tinjau di Persetujuan/ })).toHaveAttribute("href", "/approvals");  // tautan menuju Persetujuan
        await banner.getByRole("link", { name: /Tinjau di Persetujuan/ }).click();  // klik tautan banner
      } else {
        // Tunggu Beranda selesai memuat banner: bila kartunya dihitung, banner akan muncul sebelum pemeriksaan ini lewat.
        await expect(app.getByRole("heading", { level: 1 }).first()).toBeVisible();  // judul Beranda tampil
        await app.waitForLoadState("networkidle");  // tunggu jaringan tenang
        await expect(banner).toHaveCount(0);  // banner tidak ada
        await app.goto("/approvals");  // buka halaman Persetujuan langsung
      }

      // Kartunya ada di Menunggu, dengan label yang sama dengan yang dituju banner.
      await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText("1");  // tab Menunggu aktif
      await expect(app.getByRole("heading", { name: `Judul ${id}` })).toBeVisible();  // kartu tahap tampil
      await expect(app.getByText(stage.cardLabel).first()).toBeVisible();  // label kartu sesuai
      expect(backend.restWrites).toEqual([]);  // tidak ada tulis
    });
  }

  // Semua tahap sekaligus: total banner sama dengan jumlah kartu Menunggu yang dihitung.
  test("semua tahap sekaligus: total banner = kartu Menunggu dikurangi kartu yang sedang diproses atau menunggu giliran", async ({ app, backend }) => {
    URGENT_STAGES.forEach((stage, i) => stage.seed(backend, `apr-${i}`));  // siapkan semua tahap
    // Kartu "pertanyaan formulir" dan "kode keamanan" dari agen yang sedang menunggu pengguna.
    backend.state.history.push(live("apr-ask"), live("apr-otp"));  // tambah persetujuan untuk pertanyaan dan kode
    backend.state.queue.push(queueRow("q-ask", "apr-ask", "completed"), queueRow("q-otp", "apr-otp", "processing"));  // antrean untuk keduanya
    backend.state.logs.push(questionsLog("q-ask", "apr-ask"), awaitingCodeLog("q-otp", "apr-otp"));  // log pertanyaan dan menunggu kode

    const notCounted = URGENT_STAGES.filter((s) => s.line === null).length;  // tahap yang tidak dihitung
    const counted = URGENT_STAGES.length - notCounted + 2;  // total yang diharapkan di banner
    await app.goto("/dashboard");  // buka Beranda

    const banner = app.getByTestId("dashboard-urgent-actions");  // banner tindakan mendesak
    await expect(banner).toContainText(`Ada ${counted} tindakan`);  // jumlah tindakan sesuai hitungan
    // Dua baris untuk kode dan pertanyaan, dan satu baris per kelompok lain (kode gagal dan lainnya terisi dua kartu).
    await expect(banner.getByTestId("urgent-awaitingCodeCount")).toHaveText("1 lamaran menunggu kode keamanan dari emailmu.");  // baris kode keamanan
    await expect(banner.getByTestId("urgent-pendingQuestionsCount")).toHaveText("1 lamaran menunggu jawaban pertanyaan formulir untuk agen.");  // baris pertanyaan
    await expect(banner.getByTestId("urgent-codeFailedCount")).toHaveText("2 lamaran perlu dicek: kode keamanan tidak dimasukkan atau ditolak.");  // baris kode gagal
    await expect(banner.getByRole("listitem")).toHaveCount(11);  // sebelas baris di banner

    await banner.getByRole("link", { name: /Tinjau di Persetujuan/ }).click();  // klik tautan banner
    await expect(app.getByRole("button", { name: /Menunggu/ })).toContainText(String(counted + notCounted));  // tab Menunggu aktif
    await expect(app.getByText("Sedang diproses").first()).toBeVisible();  // kartu sedang diproses tampil
    await expect(app.getByText("Menunggu giliran").first()).toBeVisible();  // kartu menunggu giliran tampil
    expect(backend.restWrites).toEqual([]);  // tidak ada tulis
  });
});

// Chip Siap dikirim di Beranda.
test.describe("Beranda: chip Siap dikirim", () => {
  // Chip menghitung lamaran di kolom Siap dikirim, bukan persetujuan.
  test("menghitung lamaran di kolom Siap dikirim, bukan persetujuan Menunggu, dan labelnya menyebut kolom itu", async ({ app, backend }) => {
    // Temuan E2E production 27 November 2026: chip menunjukkan 3 sementara tab Menunggu berisi 1 kartu.
    backend.state.applications = ["a1", "a2", "a3"].map((id) => applicationRow(id, `job-${id}`, { status: "ready" }));  // tiga lamaran siap dikirim
    backend.state.history = [approvedApproval("apr-a1", { application_id: "a1", job_id: "job-a1" })];  // riwayat persetujuan untuk satu lamaran
    backend.state.queue = [queueRow("q-a1", "apr-a1", "processing")];  // antrean tugas diproses
    await app.goto("/dashboard");  // buka Beranda

    const chip = app.getByTestId("dashboard-ready-chip");  // chip Siap dikirim
    await expect(chip).toHaveText("3 lamaran belum terkirim di kolom Siap dikirim");  // teks tiga lamaran belum terkirim
    await expect(chip).toHaveAttribute("href", "/applications");  // chip menuju halaman Lamaran
    await expect(chip).toHaveAttribute("title", /bisa berbeda dari tab Menunggu/);  // judul chip menjelaskan beda dengan jumlah lain
    await expect(app.getByText(/lamaran siap dikirim/)).toHaveCount(0);  // teks lama siap dikirim tidak ada
  });
});

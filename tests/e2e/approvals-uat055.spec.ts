// Spec e2e Playwright untuk /approvals: kartu ElevenLabs lewat Ashby (kanal ekstensi) dengan data dari baris log nyata (fixture JSON); waktu digeser ke 'baru saja' agar persetujuan belum kedaluwarsa.
// Konsep: browser sungguhan membuka aplikasi dev; backend dan Supabase dipalsukan (MockBackend), kode aplikasi asli yang berjalan. Padanan Laravel: Laravel Dusk dengan Http::fake().
import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test"; // expect dan test dari helper proyek
import { approvedApproval, isoAgo, jobRow } from "./helpers/fixtures"; // pembuat persetujuan, waktu relatif, dan lowongan palsu

/**
 * UAT-055: kartu /approvals ElevenLabs (Ashby, kanal ekstensi). Data diambil dari baris production
 * (tests/fixtures/uat055-elevenlabs-ashby.json); waktu digeser ke "baru saja" supaya persetujuannya belum kedaluwarsa.
 * Backend dan Supabase dipalsukan, kode aplikasi asli yang berjalan.
 */
const fx = JSON.parse(readFileSync(new URL("../fixtures/uat055-elevenlabs-ashby.json", import.meta.url), "utf8")); // baca fixture log nyata
const APR = "apr-eleven"; // id persetujuan contoh
const JOB = `job-${APR}`;
const MIN = 60_000; // satu menit dalam milidetik
const DAY = 24 * 60 * MIN;
const SAVE_BUTTON = "Simpan jawaban dan jalankan ekstensi lagi"; // teks tombol simpan dan jalankan ulang

// Helper: isi state tiruan backend dari fixture (persetujuan, lowongan, antrean, log, jawaban, riwayat agen).
function seed(backend: import("./helpers/mockBackend").MockBackend) {
  const latestLog = fx.logs[fx.logs.length - 1]; // log terakhir dari fixture
  backend.state.history = [ // riwayat: persetujuan yang sudah disetujui
    approvedApproval(APR, { job_id: JOB, job_title: fx.approval.job_title, company: fx.approval.company, platform: "ashby" }),
  ];
  backend.state.jobs = [jobRow(JOB, { title: fx.approval.job_title, company: fx.approval.company, platform_source: "ashby", external_url: fx.job_url })]; // lowongan dari fixture
  backend.state.queue = [ // antrean: tugas ekstensi selesai
    { id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: isoAgo(3 * MIN), payload: { approval_request_id: APR, job_id: JOB } },
  ];
  backend.state.logs = [ // log agen terbaru dengan screenshot kosong
    {
      action: "apply",
      status: latestLog.status,
      job_id: JOB,
      created_at: isoAgo(MIN),
      details: { ...latestLog.details, approval_request_id: APR, screenshots: { after: null, filled: null } },
    },
  ];
  // Jawaban `location` disimpan 3 hari sebelum percobaan (dari lowongan lain): tidak cocok dengan kolom negara di Ashby.
  backend.state.answers = fx.saved_answers // jawaban lokasi disimpan tiga hari sebelum percobaan: tidak cocok dengan kolom negara di Ashby
    .filter((a: any) => a.question_key === "location")
    .map((a: any) => ({ id: "ans-location", ...a, updated_at: isoAgo(3 * DAY) }));
  backend.state.agentRuns = [{ ...fx.agent_runs[fx.agent_runs.length - 1], approval_id: APR, updated_at: isoAgo(MIN + 2000) }]; // catatan terakhir agen dari fixture
}

// Kelompok tes kartu ElevenLabs Ashby.
test.describe("Persetujuan: kartu ElevenLabs Ashby (UAT-055)", () => {
  // Tes: status terbaca benar, ringkasan agen tidak mengklaim lengkap, dan semua langkah berikutnya ada.
  test("status terbaca benar, ringkasan agen tidak mengklaim lengkap, dan semua langkah berikutnya ada", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/approvals"); // buka halaman Persetujuan

    await expect(app.getByText("Perlu tindakanmu", { exact: true })).toBeVisible(); // status 'Perlu tindakanmu'
    await expect(app.getByText("Status belum terbaca")).toHaveCount(0);
    await expect(app.getByText("Terisi sebagian, belum terkirim", { exact: true })).toBeVisible(); // tidak ada 'Status belum terbaca'
    await expect(app.getByText(/Isian wajib yang belum terisi: Location/)).toBeVisible(); // terisi sebagian, belum terkirim

    const runCard = app.getByTestId("agent-run-card"); // kartu ringkasan agen
    await expect(runCard).toContainText("Agen belum selesai melengkapi formulir"); // menyebut agen belum selesai
    await expect(runCard).toContainText("Location");
    await expect(app.getByText(/sudah lengkap dan siap dikirim/)).toHaveCount(0); // tidak mengklaim formulir lengkap dan siap kirim
    await expect(app.getByText("Agen selesai melengkapi formulir")).toHaveCount(0);

    for (const id of ["rerun", "continue_extension", "confirm_sent", "close", "open_form"]) { // lima tombol aksi tampil
      await expect(app.getByTestId(`action-${id}`), id).toBeVisible();
    }
    await expect(app.getByTestId("action-rerun")).toHaveText("Coba lagi"); // tombol Coba lagi
    await expect(app.getByTestId("action-confirm_sent")).toHaveText("Sudah terkirim");
    await expect(app.getByTestId("action-refresh")).toHaveCount(0); // tombol muat ulang tidak ada
  });

  // Tes: Ubah jawaban membuka kolom Location lagi, menyimpan jawaban baru, lalu menjalankan ekstensi lagi.
  test("Ubah jawaban membuka kolom Location lagi, menyimpan jawaban baru, lalu menjalankan ekstensi lagi", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/approvals");

    const note = app.getByTestId("agent-answered-not-filled"); // catatan jawaban tersimpan tetapi tak terisi
    await expect(note).toContainText("Location"); // menyebut kolom Location
    await expect(note).toContainText("Jawabanmu sudah tersimpan, tetapi kolom ini belum bisa diisi otomatis.");
    await expect(app.getByRole("button", { name: SAVE_BUTTON })).toHaveCount(0); // tombol simpan belum tampil

    await app.getByTestId("agent-answer-edit").click(); // klik Ubah jawaban
    const field = app.getByLabel("Location");
    await expect(field).toHaveValue("Yogyakarta, Indonesia"); // nilai awal dari bank jawaban
    await field.fill("Indonesia");
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click(); // klik simpan dan jalankan ulang

    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible(); // pesan agen berjalan lagi
    const writes = backend.restWrites.filter((w) => w.path === "/rest/v1/user_form_answers"); // penulisan ke tabel jawaban
    expect(writes).toHaveLength(1); // tepat satu penulisan
    expect(writes[0].body).toEqual([expect.objectContaining({ question_key: "location", answer: "Indonesia" })]); // isi penulisan: kunci location dan jawaban baru
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1); // satu panggilan jalankan ulang
    expect(backend.callsTo("POST", `/api/approvals/${APR}/mark-sent`)).toHaveLength(0); // tidak ada panggilan tandai terkirim
  });

  // Tes: Sudah terkirim memanggil mark-sent sesudah satu konfirmasi.
  test("Sudah terkirim di kartu ini memanggil mark-sent sesudah satu konfirmasi", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/approvals"); // buka halaman

    await app.getByTestId("action-confirm_sent").click(); // klik Sudah terkirim
    await expect(app.getByTestId("outcome-confirm")).toBeVisible(); // dialog konfirmasi tampil
    expect(backend.callsTo("POST", `/api/approvals/${APR}/mark-sent`)).toHaveLength(0); // belum ada panggilan mark-sent
    await app.getByTestId("outcome-confirm-yes").click(); // klik Ya
    await expect.poll(() => backend.callsTo("POST", `/api/approvals/${APR}/mark-sent`).length).toBe(1); // tepat satu panggilan mark-sent
  });

  // Tes: selama status agen dimuat tampil 'Memuat status...', tanpa ringkasan agen dan tanpa tombol.
  test("selama status agen dimuat: 'Memuat status...', tanpa 'Status belum terbaca', tanpa ringkasan agen dan tanpa tombol", async ({ app, backend }) => {
    seed(backend);
    // Tahan bacaan antrean 2,5 detik (bacaan pertama halaman); mock di bawahnya menjawab sesudah itu.
    await app.route(/\/rest\/v1\/automation_queue/, async (route) => { // tahan bacaan antrean 2,5 detik
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.fallback();
    });
    await app.goto("/approvals"); // buka halaman

    await expect(app.getByText("Memuat status...", { exact: true })).toBeVisible(); // teks memuat status tampil
    await expect(app.getByText("Status belum terbaca")).toHaveCount(0);
    await expect(app.getByTestId("agent-run-card")).toHaveCount(0); // ringkasan agen belum ada
    await expect(app.getByTestId("status-actions")).toHaveCount(0);
    await expect(app.getByText(/sudah lengkap dan siap dikirim/)).toHaveCount(0);

    await expect(app.getByText("Perlu tindakanmu", { exact: true })).toBeVisible(); // sesudah dimuat: status perlu tindakan
    await expect(app.getByText("Memuat status...")).toHaveCount(0);
    await expect(app.getByTestId("action-confirm_sent")).toBeVisible(); // tombol Sudah terkirim muncul
  });

  // Tes: bacaan status gagal; tetap jujur 'Status belum terbaca', tanpa ringkasan agen, dengan tombol muat ulang.
  test("bacaan status gagal: tetap jujur 'Status belum terbaca', tanpa ringkasan agen, dengan Muat ulang status", async ({ app, backend }) => {
    seed(backend);
    backend.state.logs = []; // log kosong
    backend.override("GET /rest/v1/automation_queue", { status: 500, body: { message: "boom" } }); // bacaan antrean dipaksa galat 500
    await app.goto("/approvals");

    await expect(app.getByText("Status belum terbaca", { exact: true })).toBeVisible(); // pesan status belum terbaca
    await expect(app.getByText("Memuat status...")).toHaveCount(0);
    await expect(app.getByTestId("agent-run-card")).toHaveCount(0);
    await expect(app.getByTestId("action-refresh")).toBeVisible(); // tombol muat ulang status tampil
  });
});

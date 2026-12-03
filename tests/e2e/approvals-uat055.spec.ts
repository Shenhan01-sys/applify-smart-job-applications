import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test";
import { approvedApproval, isoAgo, jobRow } from "./helpers/fixtures";

/**
 * UAT-055: kartu /approvals ElevenLabs (Ashby, kanal ekstensi). Data diambil dari baris production
 * (tests/fixtures/uat055-elevenlabs-ashby.json); waktu digeser ke "baru saja" supaya persetujuannya belum kedaluwarsa.
 * Backend dan Supabase dipalsukan, kode aplikasi asli yang berjalan.
 */
const fx = JSON.parse(readFileSync(new URL("../fixtures/uat055-elevenlabs-ashby.json", import.meta.url), "utf8"));
const APR = "apr-eleven";
const JOB = `job-${APR}`;
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const SAVE_BUTTON = "Simpan jawaban dan jalankan ekstensi lagi";

function seed(backend: import("./helpers/mockBackend").MockBackend) {
  const latestLog = fx.logs[fx.logs.length - 1];
  backend.state.history = [
    approvedApproval(APR, { job_id: JOB, job_title: fx.approval.job_title, company: fx.approval.company, platform: "ashby" }),
  ];
  backend.state.jobs = [jobRow(JOB, { title: fx.approval.job_title, company: fx.approval.company, platform_source: "ashby", external_url: fx.job_url })];
  backend.state.queue = [
    { id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: isoAgo(3 * MIN), payload: { approval_request_id: APR, job_id: JOB } },
  ];
  backend.state.logs = [
    {
      action: "apply",
      status: latestLog.status,
      job_id: JOB,
      created_at: isoAgo(MIN),
      details: { ...latestLog.details, approval_request_id: APR, screenshots: { after: null, filled: null } },
    },
  ];
  // Jawaban `location` disimpan 3 hari sebelum percobaan (dari lowongan lain): tidak cocok dengan kolom negara di Ashby.
  backend.state.answers = fx.saved_answers
    .filter((a: any) => a.question_key === "location")
    .map((a: any) => ({ id: "ans-location", ...a, updated_at: isoAgo(3 * DAY) }));
  backend.state.agentRuns = [{ ...fx.agent_runs[fx.agent_runs.length - 1], approval_id: APR, updated_at: isoAgo(MIN + 2000) }];
}

test.describe("Persetujuan: kartu ElevenLabs Ashby (UAT-055)", () => {
  test("status terbaca benar, ringkasan agen tidak mengklaim lengkap, dan semua langkah berikutnya ada", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/approvals");

    await expect(app.getByText("Perlu tindakanmu", { exact: true })).toBeVisible();
    await expect(app.getByText("Status belum terbaca")).toHaveCount(0);
    await expect(app.getByText("Terisi sebagian, belum terkirim", { exact: true })).toBeVisible();
    await expect(app.getByText(/Isian wajib yang belum terisi: Location/)).toBeVisible();

    const runCard = app.getByTestId("agent-run-card");
    await expect(runCard).toContainText("Agen belum selesai melengkapi formulir");
    await expect(runCard).toContainText("Location");
    await expect(app.getByText(/sudah lengkap dan siap dikirim/)).toHaveCount(0);
    await expect(app.getByText("Agen selesai melengkapi formulir")).toHaveCount(0);

    for (const id of ["rerun", "continue_extension", "confirm_sent", "close", "open_form"]) {
      await expect(app.getByTestId(`action-${id}`), id).toBeVisible();
    }
    await expect(app.getByTestId("action-rerun")).toHaveText("Coba lagi");
    await expect(app.getByTestId("action-confirm_sent")).toHaveText("Sudah terkirim");
    await expect(app.getByTestId("action-refresh")).toHaveCount(0);
  });

  test("Ubah jawaban membuka kolom Location lagi, menyimpan jawaban baru, lalu menjalankan ekstensi lagi", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/approvals");

    const note = app.getByTestId("agent-answered-not-filled");
    await expect(note).toContainText("Location");
    await expect(note).toContainText("Jawabanmu sudah tersimpan, tetapi kolom ini belum bisa diisi otomatis.");
    await expect(app.getByRole("button", { name: SAVE_BUTTON })).toHaveCount(0);

    await app.getByTestId("agent-answer-edit").click();
    const field = app.getByLabel("Location");
    await expect(field).toHaveValue("Yogyakarta, Indonesia");
    await field.fill("Indonesia");
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click();

    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible();
    const writes = backend.restWrites.filter((w) => w.path === "/rest/v1/user_form_answers");
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toEqual([expect.objectContaining({ question_key: "location", answer: "Indonesia" })]);
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1);
    expect(backend.callsTo("POST", `/api/approvals/${APR}/mark-sent`)).toHaveLength(0);
  });

  test("Sudah terkirim di kartu ini memanggil mark-sent sesudah satu konfirmasi", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/approvals");

    await app.getByTestId("action-confirm_sent").click();
    await expect(app.getByTestId("outcome-confirm")).toBeVisible();
    expect(backend.callsTo("POST", `/api/approvals/${APR}/mark-sent`)).toHaveLength(0);
    await app.getByTestId("outcome-confirm-yes").click();
    await expect.poll(() => backend.callsTo("POST", `/api/approvals/${APR}/mark-sent`).length).toBe(1);
  });

  test("selama status agen dimuat: 'Memuat status...', tanpa 'Status belum terbaca', tanpa ringkasan agen dan tanpa tombol", async ({ app, backend }) => {
    seed(backend);
    // Tahan bacaan antrean 2,5 detik (bacaan pertama halaman); mock di bawahnya menjawab sesudah itu.
    await app.route(/\/rest\/v1\/automation_queue/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.fallback();
    });
    await app.goto("/approvals");

    await expect(app.getByText("Memuat status...", { exact: true })).toBeVisible();
    await expect(app.getByText("Status belum terbaca")).toHaveCount(0);
    await expect(app.getByTestId("agent-run-card")).toHaveCount(0);
    await expect(app.getByTestId("status-actions")).toHaveCount(0);
    await expect(app.getByText(/sudah lengkap dan siap dikirim/)).toHaveCount(0);

    await expect(app.getByText("Perlu tindakanmu", { exact: true })).toBeVisible();
    await expect(app.getByText("Memuat status...")).toHaveCount(0);
    await expect(app.getByTestId("action-confirm_sent")).toBeVisible();
  });

  test("bacaan status gagal: tetap jujur 'Status belum terbaca', tanpa ringkasan agen, dengan Muat ulang status", async ({ app, backend }) => {
    seed(backend);
    backend.state.logs = [];
    backend.override("GET /rest/v1/automation_queue", { status: 500, body: { message: "boom" } });
    await app.goto("/approvals");

    await expect(app.getByText("Status belum terbaca", { exact: true })).toBeVisible();
    await expect(app.getByText("Memuat status...")).toHaveCount(0);
    await expect(app.getByTestId("agent-run-card")).toHaveCount(0);
    await expect(app.getByTestId("action-refresh")).toBeVisible();
  });
});

import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test";
import { approvedApproval, isoAgo, jobRow } from "./helpers/fixtures";

/**
 * UAT-058: kartu /approvals SmartRecruiters Cermati dari log percobaan lama (sebelum REQ-065 dan UAT-057). Data dari baris production
 * (tests/fixtures/uat058-smartrecruiters-cermati-log.json): persetujuan pemrosesan data, "Kolom wajib tanpa label 1" dan "2".
 * Persetujuan data disembunyikan (dicentang otomatis perencana), dua kolom tanpa label tampil sebagai keterangan, dan kartu boleh
 * simpan dan jalankan ulang tanpa satu pun jawaban. Backend dan Supabase dipalsukan, kode aplikasi asli yang berjalan.
 */
const fx = JSON.parse(readFileSync(new URL("../fixtures/uat058-smartrecruiters-cermati-log.json", import.meta.url), "utf8"));
const APR = "apr-cermati";
const JOB = `job-${APR}`;
const MIN = 60_000;
const SAVE_BUTTON = "Simpan jawaban dan jalankan ekstensi lagi";
const NOTE = "Kolom ini tidak berlabel di halaman lowongan; agen akan membacanya ulang saat dijalankan lagi";
const CONSENT_TEXT = /Please be informed that your application to this job offer/;

function seed(backend: import("./helpers/mockBackend").MockBackend, questions: unknown[] = fx.log.details.questions) {
  backend.state.history = [approvedApproval(APR, { job_id: JOB, job_title: "Software Engineer In Test", company: "Cermati", platform: "smartrecruiters" })];
  backend.state.jobs = [
    jobRow(JOB, { title: "Software Engineer In Test", company: "Cermati", platform_source: "smartrecruiters", external_url: "https://jobs.smartrecruiters.com/Cermaticom/1" }),
  ];
  backend.state.queue = [
    { id: "q-ext", job_type: "extension_apply", status: "completed", error_message: null, created_at: isoAgo(3 * MIN), payload: { approval_request_id: APR, job_id: JOB } },
  ];
  backend.state.logs = [
    {
      action: "apply",
      status: fx.log.status,
      job_id: JOB,
      created_at: isoAgo(MIN),
      details: { ...fx.log.details, questions, questions_pending: questions.length, approval_request_id: APR, screenshots: { after: null, filled: null } },
    },
  ];
  backend.state.answers = [];
}

test.describe("Persetujuan: kartu Cermati SmartRecruiters dari log lama (UAT-058)", () => {
  test("persetujuan data tersembunyi, kolom tanpa label jadi keterangan, dan jalankan ulang tanpa jawaban", async ({ app, backend }) => {
    seed(backend);
    await app.goto("/approvals");

    await expect(app.getByText("Agen butuh jawabanmu")).toBeVisible();
    await expect(app.getByText(CONSENT_TEXT)).toHaveCount(0);
    const notes = app.getByTestId("agent-unlabeled-question");
    await expect(notes).toHaveCount(2);
    await expect(notes.nth(0)).toContainText("Kolom wajib tanpa label 1");
    await expect(notes.nth(1)).toContainText("Kolom wajib tanpa label 2");
    await expect(notes.nth(0)).toContainText(NOTE);
    await expect(app.getByRole("textbox", { name: /Kolom wajib tanpa label/ })).toHaveCount(0);

    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click();

    await expect(app.getByText("Lengkapi semua jawaban dulu")).toHaveCount(0);
    await expect(app.getByText("Isi minimal satu jawaban dulu.")).toHaveCount(0);
    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible();
    expect(backend.restWrites.filter((w) => w.path === "/rest/v1/user_form_answers")).toHaveLength(0);
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1);
  });

  test("pertanyaan biasa di kartu yang sama tetap wajib dijawab dan kolom tanpa label tidak disimpan", async ({ app, backend }) => {
    seed(backend, [
      ...fx.log.details.questions.slice(0, 2),
      { key: "ekspektasi gaji", kind: "text", label: "Ekspektasi gaji", required: true },
    ]);
    await app.goto("/approvals");

    await expect(app.getByTestId("agent-unlabeled-question")).toHaveCount(2);
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click();
    await expect(app.getByText("Lengkapi semua jawaban dulu")).toBeVisible();
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(0);

    await app.getByLabel("Ekspektasi gaji").fill("8000000");
    await app.getByRole("button", { name: SAVE_BUTTON, exact: true }).click();
    await expect(app.getByText("Agen berjalan lagi dengan jawabanmu.")).toBeVisible();
    const writes = backend.restWrites.filter((w) => w.path === "/rest/v1/user_form_answers");
    expect(writes).toHaveLength(1);
    expect(writes[0].body).toEqual([expect.objectContaining({ question_key: "ekspektasi gaji", answer: "8000000" })]);
    expect(backend.callsTo("POST", `/api/approvals/${APR}/rerun`)).toHaveLength(1);
  });
});

import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test";
import { approval } from "./helpers/fixtures";

// STATUS UAT-062: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/e2e/approvals-uat062.spec.ts, tests/answerEdit.test.ts) | E2E BELUM
/**
 * UAT-062: kartu "Menunggu persetujuan" menampilkan "Jawaban formulir". Jawaban "Mengapa tertarik ..." ditulis AI, bertanda
 * Perlu dicek, dan memuat klaim berlebih "fluent in English and Indonesian", tetapi dulu tidak punya cara untuk dibetulkan.
 * Data dari baris production Team Online (tests/fixtures/uat062-team-online-answers.json, identitas diganti nilai uji).
 * Backend dan Supabase dipalsukan, kode aplikasi asli yang berjalan.
 */
const fx = JSON.parse(readFileSync(new URL("../fixtures/uat062-team-online-answers.json", import.meta.url), "utf8"));
const APR = "apr-teamonline";
const INTEREST: string = fx.interestQuestion;
const FIXED = "I am interested in this QA role because it matches my background in building reliable, well-tested systems.";

function seed(backend: import("./helpers/mockBackend").MockBackend, over: Record<string, unknown> = {}) {
  backend.state.pending = [
    approval(APR, {
      job_title: fx.approval.job_title,
      company: fx.approval.company,
      platform: fx.approval.platform,
      answers: structuredClone(fx.answers),
      editable_questions: [INTEREST],
      ...over,
    }),
  ];
}

async function openModal(app: import("@playwright/test").Page) {
  await app.goto("/approvals");
  await app.getByRole("button", { name: /Periksa/ }).click();
  const dialog = app.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Persetujuan Lamaran" })).toBeVisible();
  return dialog;
}

const answerCard = (dialog: import("@playwright/test").Locator, question: string) =>
  dialog.locator('[data-confidence]').filter({ hasText: question });

test.describe("Persetujuan: sunting jawaban formulir buatan AI (UAT-062)", () => {
  test("kartu AI punya tombol Edit; kartu dari Pengaturan dan Profil tidak", async ({ app, backend }) => {
    seed(backend);
    const dialog = await openModal(app);

    await expect(dialog.getByTestId("answer-edit-button")).toHaveCount(1);
    await expect(answerCard(dialog, INTEREST).getByTestId("answer-edit-button")).toBeVisible();
    await expect(answerCard(dialog, INTEREST)).toContainText("Perlu dicek");
    await expect(answerCard(dialog, INTEREST)).toContainText("Ditulis AI");
    await expect(answerCard(dialog, INTEREST)).toContainText("fluent in English and Indonesian");
    await expect(answerCard(dialog, "Ekspektasi gaji").getByTestId("answer-edit-button")).toHaveCount(0);
    await expect(answerCard(dialog, "Nama lengkap").getByTestId("answer-edit-button")).toHaveCount(0);
  });

  test("membetulkan klaim berlebih: simpan mengirim PATCH, kartu jadi Ditulis olehmu tanpa Perlu dicek, dan Setujui kembali aktif", async ({ app, backend }) => {
    seed(backend);
    const dialog = await openModal(app);
    const card = answerCard(dialog, INTEREST);

    await card.getByTestId("answer-edit-button").click();
    const input = card.getByTestId("answer-edit-input");
    await expect(input).toHaveValue(new RegExp("fluent in English and Indonesian"));
    await input.fill(FIXED);
    // Suntingan belum disimpan: Setujui ditahan supaya yang disetujui sama dengan yang di layar.
    await expect(dialog.getByTestId("answer-edit-unsaved-hint")).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Setujui/ })).toBeDisabled();

    await card.getByTestId("answer-edit-save").click();

    await expect(card.getByTestId("answer-edit-form")).toHaveCount(0);
    await expect(card).toContainText(FIXED);
    await expect(card).not.toContainText("fluent in English and Indonesian");
    await expect(card).not.toContainText("Perlu dicek");
    await expect(card).toContainText("Ditulis olehmu");
    await expect(card).not.toContainText("Keyakinan");
    await expect(dialog.getByTestId("answer-edit-unsaved-hint")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: /Setujui/ })).toBeEnabled();

    const calls = backend.callsTo("PATCH", `/api/approvals/${APR}/answers`);
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ question: INTEREST, answer: FIXED });
    expect(backend.callsTo("POST", `/api/approvals/${APR}/approve`)).toHaveLength(0);
    // Kartu tetap bisa disunting lagi.
    await expect(card.getByTestId("answer-edit-button")).toBeVisible();
  });

  test("teks tersimpan tampil lagi sesudah modal ditutup dan dibuka ulang", async ({ app, backend }) => {
    seed(backend);
    const dialog = await openModal(app);
    const card = answerCard(dialog, INTEREST);
    await card.getByTestId("answer-edit-button").click();
    await card.getByTestId("answer-edit-input").fill(FIXED);
    await card.getByTestId("answer-edit-save").click();
    await expect(card).toContainText("Ditulis olehmu");

    await app.keyboard.press("Escape");
    await expect(app.getByRole("dialog")).toHaveCount(0);
    await app.getByRole("button", { name: /Periksa/ }).click();
    const reopened = answerCard(app.getByRole("dialog"), INTEREST);
    await expect(reopened).toContainText(FIXED);
    await expect(reopened).toContainText("Ditulis olehmu");
    await expect(reopened).not.toContainText("fluent in English and Indonesian");
  });

  test("Batal membuang suntingan; jawaban kosong ditolak di layar tanpa memanggil server", async ({ app, backend }) => {
    seed(backend);
    const dialog = await openModal(app);
    const card = answerCard(dialog, INTEREST);

    await card.getByTestId("answer-edit-button").click();
    await card.getByTestId("answer-edit-input").fill("   ");
    await expect(card.getByTestId("answer-edit-save")).toBeDisabled();
    await card.getByTestId("answer-edit-input").fill("Teks sementara");
    await card.getByTestId("answer-edit-cancel").click();
    await expect(card.getByTestId("answer-edit-form")).toHaveCount(0);
    await expect(card).toContainText("fluent in English and Indonesian");
    await expect(dialog.getByRole("button", { name: /Setujui/ })).toBeEnabled();
    expect(backend.callsTo("PATCH", `/api/approvals/${APR}/answers`)).toHaveLength(0);
  });

  test("server menolak (409 sudah diproses): pesan galat tampil, kartu tetap di mode sunting dan teks tidak hilang", async ({ app, backend }) => {
    seed(backend);
    backend.override(`PATCH /api/approvals/${APR}/answers`, { status: 409, body: { error: "Approval request was already processed", code: "already_processed" } });
    const dialog = await openModal(app);
    const card = answerCard(dialog, INTEREST);

    await card.getByTestId("answer-edit-button").click();
    await card.getByTestId("answer-edit-input").fill(FIXED);
    await card.getByTestId("answer-edit-save").click();

    await expect(card.getByTestId("answer-edit-error")).toBeVisible();
    await expect(card.getByTestId("answer-edit-input")).toHaveValue(FIXED);
    await expect(card).toContainText("Simpan jawaban");
  });

  test("persetujuan tanpa editable_questions (data lama): tidak ada tombol Edit", async ({ app, backend }) => {
    seed(backend, { editable_questions: undefined });
    const dialog = await openModal(app);
    await expect(dialog.getByTestId("answer-edit-button")).toHaveCount(0);
    await expect(answerCard(dialog, INTEREST)).toContainText("Perlu dicek");
  });
});

// Spec e2e Playwright untuk modal Periksa di /approvals: sunting jawaban formulir buatan AI (tombol Edit, simpan lewat PATCH, batal, galat server).
// Konsep: browser sungguhan membuka aplikasi dev; backend dan Supabase dipalsukan (MockBackend), kode aplikasi asli yang berjalan. Padanan Laravel: Laravel Dusk dengan Http::fake().
// Fixture: baris jawaban nyata dari satu persetujuan (identitas diganti nilai uji), dibaca dari JSON di folder tests/fixtures.
import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test"; // expect dan test dari helper proyek
import { approval } from "./helpers/fixtures"; // pembuat persetujuan palsu

// STATUS UAT-062: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/e2e/approvals-uat062.spec.ts, tests/answerEdit.test.ts) | E2E BELUM
/**
 * UAT-062: kartu "Menunggu persetujuan" menampilkan "Jawaban formulir". Jawaban "Mengapa tertarik ..." ditulis AI, bertanda
 * Perlu dicek, dan memuat klaim berlebih "fluent in English and Indonesian", tetapi dulu tidak punya cara untuk dibetulkan.
 * Data dari baris production Team Online (tests/fixtures/uat062-team-online-answers.json, identitas diganti nilai uji).
 * Backend dan Supabase dipalsukan, kode aplikasi asli yang berjalan.
 */
const fx = JSON.parse(readFileSync(new URL("../fixtures/uat062-team-online-answers.json", import.meta.url), "utf8")); // baca fixture jawaban nyata
const APR = "apr-teamonline"; // id persetujuan contoh
const INTEREST: string = fx.interestQuestion; // pertanyaan 'Mengapa tertarik' yang boleh disunting
const FIXED = "I am interested in this QA role because it matches my background in building reliable, well-tested systems."; // teks pengganti tanpa klaim berlebih

// Helper: isi daftar persetujuan menunggu dengan jawaban dari fixture; hanya satu pertanyaan yang boleh disunting.
function seed(backend: import("./helpers/mockBackend").MockBackend, over: Record<string, unknown> = {}) {
  backend.state.pending = [ // persetujuan menunggu
    approval(APR, { // persetujuan dari fixture
      job_title: fx.approval.job_title,
      company: fx.approval.company,
      platform: fx.approval.platform,
      answers: structuredClone(fx.answers), // salinan dalam jawaban agar tes tidak saling memengaruhi
      editable_questions: [INTEREST], // daftar pertanyaan yang boleh disunting
      ...over,
    }),
  ];
}

// Helper: buka halaman Persetujuan dan modal Periksa, kembalikan dialognya.
async function openModal(app: import("@playwright/test").Page) {
  await app.goto("/approvals"); // buka halaman
  await app.getByRole("button", { name: /Periksa/ }).click(); // klik tombol Periksa
  const dialog = app.getByRole("dialog"); // dialog modal
  await expect(dialog.getByRole("heading", { name: "Persetujuan Lamaran" })).toBeVisible(); // judul modal tampil
  return dialog;
}

// Helper: kartu jawaban tertentu di dalam dialog, dicari dari teks pertanyaannya.
const answerCard = (dialog: import("@playwright/test").Locator, question: string) =>
  dialog.locator('[data-confidence]').filter({ hasText: question });

// Kelompok tes sunting jawaban formulir buatan AI.
test.describe("Persetujuan: sunting jawaban formulir buatan AI (UAT-062)", () => {
  // Tes: kartu AI punya tombol Edit; kartu dari Pengaturan dan Profil tidak.
  test("kartu AI punya tombol Edit; kartu dari Pengaturan dan Profil tidak", async ({ app, backend }) => {
    seed(backend); // isi data tiruan
    const dialog = await openModal(app); // buka modal

    await expect(dialog.getByTestId("answer-edit-button")).toHaveCount(1); // hanya satu tombol Edit di seluruh modal
    await expect(answerCard(dialog, INTEREST).getByTestId("answer-edit-button")).toBeVisible(); // tombol Edit ada di kartu pertanyaan AI
    await expect(answerCard(dialog, INTEREST)).toContainText("Perlu dicek"); // kartu bertanda Perlu dicek
    await expect(answerCard(dialog, INTEREST)).toContainText("Ditulis AI");
    await expect(answerCard(dialog, INTEREST)).toContainText("fluent in English and Indonesian"); // isi jawaban memuat klaim berlebih
    await expect(answerCard(dialog, "Ekspektasi gaji").getByTestId("answer-edit-button")).toHaveCount(0); // kartu gaji dari Pengaturan: tanpa Edit
    await expect(answerCard(dialog, "Nama lengkap").getByTestId("answer-edit-button")).toHaveCount(0); // kartu nama dari Profil: tanpa Edit
  });

  // Tes: membetulkan klaim berlebih; simpan mengirim PATCH, kartu menjadi Ditulis olehmu tanpa Perlu dicek, dan Setujui aktif lagi.
  test("membetulkan klaim berlebih: simpan mengirim PATCH, kartu jadi Ditulis olehmu tanpa Perlu dicek, dan Setujui kembali aktif", async ({ app, backend }) => {
    seed(backend); // isi data tiruan
    const dialog = await openModal(app); // buka modal
    const card = answerCard(dialog, INTEREST); // kartu pertanyaan AI

    await card.getByTestId("answer-edit-button").click(); // klik Edit
    const input = card.getByTestId("answer-edit-input"); // kolom sunting
    await expect(input).toHaveValue(new RegExp("fluent in English and Indonesian")); // berisi teks asli AI
    await input.fill(FIXED); // ganti dengan teks yang dibetulkan
    // Suntingan belum disimpan: Setujui ditahan supaya yang disetujui sama dengan yang di layar.
    await expect(dialog.getByTestId("answer-edit-unsaved-hint")).toBeVisible(); // petunjuk belum disimpan tampil
    await expect(dialog.getByRole("button", { name: /Setujui/ })).toBeDisabled(); // Setujui ditahan agar yang disetujui sama dengan yang di layar

    await card.getByTestId("answer-edit-save").click(); // klik simpan

    await expect(card.getByTestId("answer-edit-form")).toHaveCount(0); // formulir sunting tertutup
    await expect(card).toContainText(FIXED); // kartu menampilkan teks baru
    await expect(card).not.toContainText("fluent in English and Indonesian"); // teks lama hilang
    await expect(card).not.toContainText("Perlu dicek"); // tanda Perlu dicek hilang
    await expect(card).toContainText("Ditulis olehmu"); // kartu bertanda Ditulis olehmu
    await expect(card).not.toContainText("Keyakinan");
    await expect(dialog.getByTestId("answer-edit-unsaved-hint")).toHaveCount(0); // petunjuk belum disimpan hilang
    await expect(dialog.getByRole("button", { name: /Setujui/ })).toBeEnabled(); // Setujui aktif lagi

    const calls = backend.callsTo("PATCH", `/api/approvals/${APR}/answers`); // panggilan PATCH ke backend
    expect(calls).toHaveLength(1); // tepat satu panggilan
    expect(calls[0].body).toEqual({ question: INTEREST, answer: FIXED }); // isi panggilan: pertanyaan dan jawaban baru
    expect(backend.callsTo("POST", `/api/approvals/${APR}/approve`)).toHaveLength(0); // belum ada panggilan approve
    // Kartu tetap bisa disunting lagi.
    await expect(card.getByTestId("answer-edit-button")).toBeVisible(); // kartu tetap bisa disunting lagi
  });

  // Tes: teks tersimpan tampil lagi sesudah modal ditutup dan dibuka ulang.
  test("teks tersimpan tampil lagi sesudah modal ditutup dan dibuka ulang", async ({ app, backend }) => {
    seed(backend);
    const dialog = await openModal(app); // buka modal
    const card = answerCard(dialog, INTEREST);
    await card.getByTestId("answer-edit-button").click(); // klik Edit
    await card.getByTestId("answer-edit-input").fill(FIXED); // isi teks baru
    await card.getByTestId("answer-edit-save").click(); // klik simpan
    await expect(card).toContainText("Ditulis olehmu"); // kartu Ditulis olehmu

    await app.keyboard.press("Escape"); // tekan Escape menutup modal
    await expect(app.getByRole("dialog")).toHaveCount(0); // tidak ada dialog
    await app.getByRole("button", { name: /Periksa/ }).click(); // buka modal lagi
    const reopened = answerCard(app.getByRole("dialog"), INTEREST); // kartu yang sama
    await expect(reopened).toContainText(FIXED); // teks tersimpan tampil
    await expect(reopened).toContainText("Ditulis olehmu");
    await expect(reopened).not.toContainText("fluent in English and Indonesian"); // teks lama tidak kembali
  });

  // Tes: Batal membuang suntingan; jawaban kosong ditolak di layar tanpa memanggil server.
  test("Batal membuang suntingan; jawaban kosong ditolak di layar tanpa memanggil server", async ({ app, backend }) => {
    seed(backend);
    const dialog = await openModal(app);
    const card = answerCard(dialog, INTEREST); // kartu pertanyaan AI

    await card.getByTestId("answer-edit-button").click(); // klik Edit
    await card.getByTestId("answer-edit-input").fill("   "); // isi spasi saja
    await expect(card.getByTestId("answer-edit-save")).toBeDisabled(); // tombol simpan nonaktif
    await card.getByTestId("answer-edit-input").fill("Teks sementara"); // isi teks sementara
    await card.getByTestId("answer-edit-cancel").click(); // klik Batal
    await expect(card.getByTestId("answer-edit-form")).toHaveCount(0); // formulir tertutup
    await expect(card).toContainText("fluent in English and Indonesian"); // teks asli tetap
    await expect(dialog.getByRole("button", { name: /Setujui/ })).toBeEnabled(); // Setujui tetap aktif
    expect(backend.callsTo("PATCH", `/api/approvals/${APR}/answers`)).toHaveLength(0); // tidak ada panggilan PATCH
  });

  // Tes: server menolak (409 sudah diproses); pesan galat tampil, kartu tetap di mode sunting, teks tidak hilang.
  test("server menolak (409 sudah diproses): pesan galat tampil, kartu tetap di mode sunting dan teks tidak hilang", async ({ app, backend }) => {
    seed(backend);
    backend.override(`PATCH /api/approvals/${APR}/answers`, { status: 409, body: { error: "Approval request was already processed", code: "already_processed" } }); // paksa jawaban 409 pada PATCH
    const dialog = await openModal(app); // buka modal
    const card = answerCard(dialog, INTEREST);

    await card.getByTestId("answer-edit-button").click(); // klik Edit
    await card.getByTestId("answer-edit-input").fill(FIXED); // isi teks baru
    await card.getByTestId("answer-edit-save").click(); // klik simpan

    await expect(card.getByTestId("answer-edit-error")).toBeVisible(); // pesan galat tampil
    await expect(card.getByTestId("answer-edit-input")).toHaveValue(FIXED); // teks yang diketik tidak hilang
    await expect(card).toContainText("Simpan jawaban"); // tombol Simpan jawaban masih ada
  });

  // Tes: persetujuan tanpa editable_questions (data lama) tidak punya tombol Edit.
  test("persetujuan tanpa editable_questions (data lama): tidak ada tombol Edit", async ({ app, backend }) => {
    seed(backend, { editable_questions: undefined }); // editable_questions dikosongkan
    const dialog = await openModal(app);
    await expect(dialog.getByTestId("answer-edit-button")).toHaveCount(0); // tidak ada tombol Edit
    await expect(answerCard(dialog, INTEREST)).toContainText("Perlu dicek"); // tanda Perlu dicek tetap tampil
  });
});

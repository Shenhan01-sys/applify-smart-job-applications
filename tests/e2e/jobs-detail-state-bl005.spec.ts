// Spec e2e Playwright untuk halaman /jobs: kartu lowongan menampilkan 'Skor menunggu detail' sampai detail diambil, lalu menunjukkan skor yang benar.
// Konsep: Playwright membuka aplikasi di browser sungguhan; page.route mencegat permintaan jaringan dan menjawab data palsu dari fixture (padanan Http::fake di Laravel Dusk).
// Fixture berisi dua lowongan nyata (ringkasan dan detail) dari portal Dealls.
import { readFileSync } from "node:fs";
import { expect, test } from "./helpers/test"; // expect dan test dari helper proyek
import type { Page } from "@playwright/test"; // tipe halaman Playwright

const fixture = JSON.parse(readFileSync(new URL("../fixtures/dealls-detail-state-bl005.json", import.meta.url), "utf8")) as // muat fixture JSON dua lowongan
  typeof import("../fixtures/dealls-detail-state-bl005.json");
const [dexa, bitHealth] = fixture.jobs; // dua lowongan dari fixture
const skills = ["PHP", "JavaScript", "MySQL", "Java", "SQL", "PostgreSQL"]; // skill contoh pengguna
const cards = (app: Page) => app.getByRole("list", { name: "Daftar lowongan" }).getByRole("listitem"); // helper: semua kartu pada daftar lowongan
const cardFor = (app: Page, title: string) => cards(app).filter({ has: app.getByRole("heading", { name: title, exact: true }) }); // helper: kartu dengan judul tertentu

// Helper: layani daftar lowongan palsu untuk permintaan GET tabel jobs.
async function serveJobs(app: Page, jobs: object[]) {
  await app.route("**/mock-supabase/rest/v1/jobs?*", async (route) => { // cegat permintaan REST ke tabel jobs
    if (route.request().method() !== "GET") return route.fallback(); // selain GET diteruskan ke penangan lain
    // Skema lama hanya boleh menerima select("*"), tanpa nama kolom baru dalam kueri.
    const url = new URL(route.request().url()); // baca alamat permintaan
    expect(url.searchParams.get("select")).toBe("*"); // skema lama: select harus '*' saja
    expect(url.searchParams.has("detail_state")).toBe(false); // kolom baru tidak boleh diminta
    await route.fulfill({ json: jobs }); // jawab dengan daftar lowongan palsu
  });
}

// Tes: kedua kartu menunggu detail lalu menunjukkan skor setelah detail diterima.
test("BL-005: kedua kartu menunggu detail lalu menunjukkan skor setelah detail diterima", async ({ app, backend }) => {
  backend.state.userSkills = skills.map((name) => ({ name })); // isi skill pengguna di tiruan backend
  await serveJobs(app, fixture.jobs.map(({ summary }) => ({ ...summary, detail_state: "pending" }))); // lowongan awalnya berstatus pending

  for (const { summary, detail } of fixture.jobs) { // tiap lowongan: tiru endpoint enrich yang mengembalikan detail lengkap
    await app.route(`**/mock-api/api/jobs/${summary.id}/enrich`, (route) => // cegat endpoint enrich
      route.fulfill({ json: { job: { ...summary, ...detail, detail_state: "complete" }, enriched: true } }),
    );
    await app.route(`**/mock-api/api/jobs/${summary.id}/salary-benchmark`, (route) => route.fulfill({ json: null })); // endpoint benchmark gaji dijawab kosong
  }

  await app.goto("/jobs"); // buka halaman Lowongan
  await expect(cards(app)).toHaveCount(2); // ada dua kartu
  for (const [entry, score, caption] of [[dexa, "80%", "4 dari 5 skill cocok"], [bitHealth, "29%", "2 dari 7 skill cocok"]] as const) { // pasangan [lowongan, skor, keterangan] yang diharapkan
    const card = cardFor(app, entry.summary.title); // ambil kartunya
    await expect(card.getByRole("status").filter({ hasText: "Skor menunggu detail" })).toBeVisible(); // awalnya tampil 'Skor menunggu detail'
    await expect(card.getByText(/^(0%|—|Cocok)$/)).toHaveCount(0);
    await card.getByRole("button", { name: "Lihat detail", exact: true }).click(); // klik Lihat detail
    await expect(card.getByText(score, { exact: true })).toBeVisible(); // skor tampil
    await expect(card.getByText(caption, { exact: true })).toBeVisible(); // keterangan skill cocok tampil
    await expect(card.getByText("Skor menunggu detail", { exact: true })).toHaveCount(0);
  }
});

// Tes: skema lama dan status unavailable memakai tampilan lama.
test("BL-005: skema lama dan status unavailable memakai tampilan lama", async ({ app, backend }) => {
  backend.state.userSkills = skills.map((name) => ({ name })); // isi skill pengguna
  await serveJobs(app, [dexa.summary, { ...bitHealth.summary, detail_state: "pending" }]); // satu lowongan tanpa kolom baru, satu pending
  await app.route(`**/mock-api/api/jobs/${bitHealth.summary.id}/enrich`, (route) => // enrich mengembalikan unavailable
    route.fulfill({ json: { job: { ...bitHealth.summary, detail_state: "unavailable" }, enriched: false, reason: "detail tidak ditemukan" } }),
  );
  await app.route(`**/mock-api/api/jobs/${bitHealth.summary.id}/salary-benchmark`, (route) => route.fulfill({ json: null }));
  await app.goto("/jobs"); // buka halaman
  await expect(cards(app)).toHaveCount(2); // dua kartu
  await expect(cardFor(app, dexa.summary.title).getByText("0%", { exact: true })).toBeVisible(); // lowongan tanpa kolom detail_state: skor 0%
  const analyst = cardFor(app, bitHealth.summary.title);
  await expect(analyst.getByText("Skor menunggu detail")).toBeVisible(); // lowongan pending masih menunggu
  await analyst.getByRole("button", { name: "Lihat detail", exact: true }).click(); // buka detail
  await expect(analyst.getByText("—", { exact: true })).toBeVisible(); // skor tidak diketahui ditandai strip
  await expect(analyst.getByText("Skill yang diminta lowongan ini belum terbaca")).toBeVisible();
  await expect(app.getByText("Skor menunggu detail", { exact: true })).toHaveCount(0); // tidak ada lagi 'Skor menunggu detail'
});

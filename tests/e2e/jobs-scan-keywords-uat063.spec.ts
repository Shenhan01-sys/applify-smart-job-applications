import type { Page, Route } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { jobRow } from "./helpers/fixtures";

/**
 * UAT-063 (4 Desember 2026): "Cari lowongan baru" dengan kolom kata kunci kosong memakai kata kunci turunan profil, tetapi layar
 * tidak menyebutnya, jadi hasil Golang, Footwear, dan PHP tidak bisa dijelaskan. Backend menjawab `query` (objek
 * { keywords, location, platforms }); panel pencarian kini menampilkan `query.keywords` dan asalnya.
 * Kueri turunan profil di bawah adalah keluaran deriveKeywordsFromProfile backend yang dijalankan sungguhan.
 * Hanya jaringan yang dipalsukan; kodenya kode sungguhan.
 */
const PROFILE_KEYWORDS = "Quality Assurance Intern Selenium SQL Golang";

const gh = (company: string, id: string) => ({ apply: `https://job-boards.greenhouse.io/embed/job_app?for=${company}&token=${id}`, url: `https://job-boards.greenhouse.io/${company}/jobs/${id}` });
const POSTINGS = [
  { title: "QA Engineer Intern", company: "kredivo", id: "6301" },
  { title: "Backend Engineer Golang", company: "tokopedia", id: "6302" },
];

/** Bentuk jawaban POST /api/automation/search. `query` memakai bentuk backend; null = jawaban tanpa query (backend lama). */
function searchBody(over: { keywords?: string | null; postings?: typeof POSTINGS } = {}) {
  const postings = over.postings ?? POSTINGS;
  const jobs = postings.map((p) => ({ title: p.title, company: p.company, platform: "greenhouse", location: "Jakarta, Indonesia", apply_url: gh(p.company, p.id).apply, url: gh(p.company, p.id).url }));
  const results = [{ platform: "greenhouse", jobs, errors: [] as string[] }];
  const stats = [{ platform: "greenhouse", displayName: "Greenhouse", kind: "ats", boards: [], fetched: jobs.length, afterFilter: jobs.length, errors: [], ms: 5 }];
  const body: Record<string, unknown> = { jobs, total: jobs.length, results, total_jobs: jobs.length, stats, hints: [], ingest: null, durationMs: 900 };
  if (over.keywords !== null) body.query = { keywords: over.keywords ?? PROFILE_KEYWORDS, location: "Indonesia, Remote", platforms: ["greenhouse"] };
  return body;
}

function dbRows() {
  return POSTINGS.map((p, i) =>
    jobRow(`u63-${i}`, { title: p.title, company: p.company, platform_source: "greenhouse", status: "active", external_url: gh(p.company, p.id).apply, location: "Jakarta, Indonesia", description: `Deskripsi ${p.title}` }),
  );
}

function installSearch(page: Page, steps: Array<{ status?: number; body: unknown }>, seen: Array<Record<string, unknown>> = []) {
  let call = 0;
  return page.route("**/mock-api/api/automation/search", async (route: Route) => {
    seen.push(route.request().postDataJSON() as Record<string, unknown>);
    const step = steps[Math.min(call++, steps.length - 1)];
    await route.fulfill({ status: step.status ?? 200, contentType: "application/json", body: JSON.stringify(step.body) });
  });
}

async function openScanner(app: Page) {
  await app.goto("/jobs");
  await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
}

test.describe("Lowongan: kata kunci yang dipakai pencarian (UAT-063)", () => {
  test("kolom kosong, tanpa kata kunci tersimpan: kata kunci turunan profil tampil, permintaan tidak membawa kata kunci", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    const seen: Array<Record<string, unknown>> = [];
    await installSearch(app, [{ body: searchBody() }], seen);

    await openScanner(app);
    await expect(app.getByTestId("scan-keywords")).toHaveCount(0);
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible();
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toHaveProperty("keywords");
    const line = app.locator("#panel-pemindai").getByTestId("scan-keywords");
    await expect(line).toHaveText(`Kata kunci dari profilmu: ${PROFILE_KEYWORDS}`);
    await expect(app.getByTestId("scan-keywords-note")).toHaveText("Isi kolom kata kunci di atas bila hasilnya kurang cocok.");
  });

  test("kolom diisi pengguna: 'Kata kunci: ...' tanpa saran, dan mengubah kolom sesudahnya tidak mengubah barisnya", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    const seen: Array<Record<string, unknown>> = [];
    await installSearch(app, [{ body: searchBody({ keywords: "QA intern" }) }], seen);

    await openScanner(app);
    await app.locator("#scanner-keywords").fill("QA intern");
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible();
    expect(seen[0].keywords).toBe("QA intern");
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci: QA intern");
    await expect(app.getByTestId("scan-keywords-note")).toHaveCount(0);

    // Kolom dikosongkan sesudah pencarian selesai: baris tetap menggambarkan pencarian yang sudah jalan.
    await app.locator("#scanner-keywords").fill("");
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci: QA intern");
    await expect(app.getByTestId("scan-keywords-note")).toHaveCount(0);
  });

  test("kolom kosong dan Pengaturan Agen punya kata kunci tersimpan: asalnya disebut Pengaturan Agen, bukan profil", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    backend.state.settings = { search_keywords: ["Golang", "PHP"] };
    await installSearch(app, [{ body: searchBody({ keywords: "Golang PHP" }) }]);

    await openScanner(app);
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible();
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci dari Pengaturan Agen: Golang PHP");
    await expect(app.getByTestId("scan-keywords-note")).toBeVisible();
  });

  test("pencarian tanpa hasil tetap menyebut kata kunci; pencarian berikutnya menggantinya dengan kata kunci baru", async ({ app, backend }) => {
    backend.state.jobs = [];
    await installSearch(app, [{ body: searchBody({ postings: [], keywords: "Footwear Designer Golang" }) }, { body: searchBody({ keywords: "QA intern" }) }]);

    await openScanner(app);
    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByText(/Pencarian selesai, tetapi tidak ada lowongan yang cocok/)).toBeVisible();
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci dari profilmu: Footwear Designer Golang");

    await app.locator("#scanner-keywords").fill("QA intern");
    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible();
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci: QA intern");
    await expect(app.getByTestId("scan-keywords")).toHaveCount(1);
  });

  test("kata kunci tampil sebagai teks polos: tanda kurung sudut tidak menjadi elemen", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    const hostile = `<img src=x onerror="window.__u63=1"> <b>QA</b> & "intern"`;
    await installSearch(app, [{ body: searchBody({ keywords: hostile }) }]);

    await openScanner(app);
    await app.locator("#scanner-keywords").fill(hostile);
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible();
    const line = app.getByTestId("scan-keywords");
    await expect(line).toHaveText(`Kata kunci: ${hostile}`);
    await expect(line.locator("img, b")).toHaveCount(0);
    expect(await app.evaluate(() => (window as unknown as { __u63?: number }).__u63)).toBeUndefined();
  });

  test("tanpa query dari backend (jawaban lama) dan pada pencarian gagal: baris tidak tampil", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    await installSearch(app, [{ body: searchBody({ keywords: null }) }, { status: 500, body: { error: "Search failed" } }, { body: searchBody({ keywords: "" }) }]);

    await openScanner(app);
    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible();
    await expect(app.getByTestId("scan-keywords")).toHaveCount(0);
    await expect(app.getByTestId("scan-keywords-note")).toHaveCount(0);

    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByRole("progressbar", { name: "Kemajuan pencarian" })).toHaveAttribute("aria-valuenow", "0");
    await expect(app.getByTestId("scan-keywords")).toHaveCount(0);

    // query.keywords kosong: tidak ada baris "Kata kunci dari profilmu:" tanpa isi.
    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible();
    await expect(app.getByTestId("scan-keywords")).toHaveCount(0);
  });
});

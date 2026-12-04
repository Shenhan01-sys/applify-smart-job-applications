import { readFileSync } from "node:fs";
import type { Page, Route } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { jobRow } from "./helpers/fixtures";

/**
 * UAT-022 (4 Desember 2026): pencarian "QA intern" di /jobs menampilkan lowongan lain di atas hasilnya, dan hasil kosong
 * karena lokasi tidak menyebut sebabnya. Backend sudah mengurutkan menurut kata kunci dan mengirim `hints` bila hasil sedikit.
 * Pesan `hints` di bawah adalah keluaran buildSearchHints backend yang dijalankan sungguhan (tests/fixtures/search-hints-backend-g6.json).
 * Hanya jaringan yang dipalsukan; kodenya kode sungguhan.
 */
type Hint = { code: string; message: string; count: number; samples?: string[] };
const hints = JSON.parse(readFileSync(new URL("../fixtures/search-hints-backend-g6.json", import.meta.url), "utf8")) as Record<string, Hint[]>;

const gh = (company: string, id: string) => ({ apply: `https://job-boards.greenhouse.io/embed/job_app?for=${company}&token=${id}`, url: `https://job-boards.greenhouse.io/${company}/jobs/${id}` });

interface Posting {
  title: string;
  company: string;
  id: string;
  location: string;
  eligible?: boolean | null;
}

// Urutan jawaban backend untuk "QA intern": judul memuat QA lebih dulu (Kredivo, Stripe), lalu sisanya.
const QA_ORDER: Posting[] = [
  { title: "QA Engineer Intern", company: "kredivo", id: "9101", location: "Jakarta, Indonesia", eligible: true },
  { title: "Software Quality Assurance Engineer", company: "stripe", id: "9102", location: "Taipei,Taiwan", eligible: false },
  { title: "Data Engineer", company: "gojek", id: "9103", location: "Jakarta, Indonesia", eligible: true },
  { title: "Backend Engineer", company: "tokopedia", id: "9104", location: "Remote", eligible: null },
  { title: "Product Analyst", company: "bukalapak", id: "9105", location: "Jakarta, Indonesia", eligible: true },
];

/** Bentuk jawaban POST /api/automation/search: jobs berurutan, results per sumber, stats, hints. */
function searchBody(postings: Posting[], over: { hints?: Hint[]; location?: string; withEligible?: boolean } = {}) {
  const jobs = postings.map((p) => {
    const u = gh(p.company, p.id);
    return {
      title: p.title,
      company: p.company,
      platform: "greenhouse",
      location: p.location,
      apply_url: u.apply,
      url: u.url,
      ...(over.withEligible ? { location_eligible: p.eligible ?? null } : {}),
    };
  });
  const results = [{ platform: "greenhouse", jobs, errors: [] as string[] }];
  const stats = [{ platform: "greenhouse", displayName: "Greenhouse", kind: "ats", boards: [], fetched: Math.max(jobs.length, 12), afterFilter: jobs.length, errors: [], ms: 5 }];
  return { jobs, total: jobs.length, results, total_jobs: jobs.length, stats, hints: over.hints ?? [], ingest: null, query: { keywords: "QA intern", location: over.location ?? "any", platforms: ["greenhouse"] } };
}

/** Baris tabel jobs dengan urutan masuk tertentu (urutan di database tidak sama dengan urutan backend). */
function dbRows(postings: Posting[]) {
  const skills: Record<string, string> = { "Data Engineer": "Requirements: Python, SQL", "Backend Engineer": "Requirements: Python", "Product Analyst": "Requirements: SQL" };
  return postings.map((p, i) =>
    jobRow(`g6-${i}`, {
      title: p.title,
      company: p.company,
      platform_source: "greenhouse",
      status: "active",
      external_url: gh(p.company, p.id).apply,
      location: p.location,
      description: skills[p.title] ?? "Membantu tim menyiapkan dan menjalankan pengujian aplikasi.",
    }),
  );
}

function installSearch(page: Page, body: unknown, seen: Array<Record<string, unknown>> = []) {
  return page.route("**/mock-api/api/automation/search", async (route: Route) => {
    seen.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
}

const titles = (page: Page) => page.getByRole("list", { name: "Daftar lowongan" }).locator("h3").allInnerTexts();

test.describe("Lowongan: petunjuk pencarian dan urutan backend (UAT-022)", () => {
  test("QA intern: kartu mengikuti urutan backend walau skill profil cocok dengan lowongan lain; daftar biasa kembali ke skor skill", async ({ app, backend }) => {
    backend.state.userSkills = [{ name: "Python" }, { name: "SQL" }];
    // Urutan di database (dan di daftar biasa) dibalik dari urutan backend.
    const byDb = [QA_ORDER[2], QA_ORDER[3], QA_ORDER[4], QA_ORDER[1], QA_ORDER[0]];
    backend.state.jobs = dbRows(byDb);
    const seen: Array<Record<string, unknown>> = [];
    await installSearch(app, searchBody(QA_ORDER, { location: "Indonesia, Remote" }), seen);

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
    await app.locator("#scanner-keywords").fill("QA intern");
    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByText("Menampilkan 5 lowongan dari pencarian terakhir.")).toBeVisible();

    // Urutan backend, bukan skor skill (Data, Backend, dan Product Analyst cocok dengan skill; QA tidak punya skill terbaca).
    expect(seen).toHaveLength(1);
    expect(seen[0].keywords).toBe("QA intern");
    expect(await titles(app)).toEqual(QA_ORDER.map((p) => p.title));
    // Tidak ada petunjuk: hasilnya cukup banyak.
    await expect(app.getByTestId("search-hint")).toHaveCount(0);

    // Penyaring tidak mengubah urutan, hanya mengurangi.
    await app.getByRole("button", { name: "Magang", exact: true }).click();
    await expect.poll(async () => (await titles(app)).includes("QA Engineer Intern")).toBe(true);
    await app.getByRole("button", { name: "Semua", exact: true }).click();
    await expect.poll(async () => (await titles(app)).length).toBe(5);
    expect(await titles(app)).toEqual(QA_ORDER.map((p) => p.title));

    // Kembali ke daftar biasa: urutan lama (skor skill), lowongan QA tanpa skill terbaca tidak di atas.
    await app.getByTestId("show-all-jobs").click();
    await expect.poll(async () => (await titles(app)).length).toBe(5);
    const plain = await titles(app);
    expect(plain[0]).not.toBe("QA Engineer Intern");
    expect(plain.indexOf("QA Engineer Intern")).toBeGreaterThan(plain.indexOf("Data Engineer"));
  });

  test("pencarian Remote tanpa hasil: petunjuk backend tampil di panel pencarian dan di keadaan kosong, saran lokasi lama tidak ikut", async ({ app, backend }) => {
    backend.state.jobs = dbRows(QA_ORDER);
    const seen: Array<Record<string, unknown>> = [];
    await installSearch(app, { ...searchBody([], { hints: hints.remoteLocation, location: "Remote" }) }, seen);

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
    await app.locator("#scanner-keywords").fill("QA intern");
    await app.locator("#scanner-location").fill("Remote");
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByRole("heading", { name: "Pencarian terakhir tidak menemukan lowongan" })).toBeVisible();
    expect(seen[0]).toMatchObject({ keywords: "QA intern", location: "Remote" });
    const message = hints.remoteLocation[0].message;
    // Panel pencarian (log tahap) dan keadaan kosong di bawahnya memakai pesan backend yang sama.
    const panel = app.locator("#panel-pemindai");
    await expect(panel.getByTestId("search-hint")).toHaveCount(1);
    await expect(panel.getByTestId("search-hint")).toHaveText(message);
    const empty = app.getByTestId("jobs-empty-state");
    await expect(empty.getByTestId("search-hint")).toHaveCount(1);
    await expect(empty.getByTestId("search-hint")).toHaveText(message);
    // Saran lokasi bawaan (Pencarian tadi dibatasi ke lokasi) dan "kosongkan kota" digantikan petunjuk backend.
    await expect(app.getByText(/Pencarian tadi dibatasi ke lokasi/)).toHaveCount(0);
    await expect(app.getByText(/kosongkan kota/)).toHaveCount(0);
    await expect(app.getByText(/Pencarian selesai, tetapi tidak ada lowongan yang cocok\. Coba pilih lebih banyak situs lowongan\./)).toBeVisible();
    await expect(app.getByRole("progressbar", { name: "Kemajuan pencarian" })).toHaveAttribute("aria-valuenow", "100");

    // Pencarian berikutnya mengosongkan petunjuk lama sebelum jawaban datang.
    await installSearch(app, searchBody(QA_ORDER));
    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByText("Menampilkan 5 lowongan dari pencarian terakhir.")).toBeVisible();
    await expect(app.getByTestId("search-hint")).toHaveCount(0);
  });

  test("tanpa petunjuk dari backend: saran lokasi lama dipakai di log dan teks keadaan kosong lama tetap", async ({ app, backend }) => {
    backend.state.jobs = [];
    await installSearch(app, searchBody([], { location: "Remote" }));

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
    await app.locator("#scanner-location").fill("Remote");
    await app.locator("#scanner-keywords").fill("QA intern");
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText(/Pencarian tadi dibatasi ke lokasi: Remote\. Ketik any di kolom lokasi untuk melihat semua lokasi\./)).toBeVisible();
    await expect(app.getByTestId("search-hint")).toHaveCount(0);
    await expect(app.getByText(/Coba kata kunci lain, ubah atau kosongkan kota/)).toBeVisible();
  });

  test("hasil sedikit (1 lowongan) disertai petunjuk: kartu tampil, petunjuk di panel pencarian, bukan keadaan kosong", async ({ app, backend }) => {
    const one = [QA_ORDER[0]];
    backend.state.jobs = dbRows(one);
    await installSearch(app, searchBody(one, { hints: hints.jakartaLocation, location: "Jakarta" }));

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
    await app.locator("#scanner-keywords").fill("QA Engineer");
    await app.locator("#scanner-location").fill("Jakarta");
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText("Menampilkan 1 lowongan dari pencarian terakhir.")).toBeVisible();
    await expect(app.getByRole("list", { name: "Daftar lowongan" }).getByRole("listitem")).toHaveCount(1);
    await expect(app.getByTestId("jobs-empty-state")).toHaveCount(0);
    await expect(app.getByTestId("search-hint")).toHaveCount(1);
    await expect(app.getByTestId("search-hint")).toHaveText(hints.jakartaLocation[0].message);
    await expect(app.getByTestId("search-hint")).toHaveAttribute("data-hint-code", "location_filtered");
  });

  test("hint keywords_no_title_match juga tampil apa adanya", async ({ app, backend }) => {
    backend.state.jobs = [];
    await installSearch(app, searchBody([], { hints: hints.noTitleMatch }));

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
    await app.locator("#scanner-keywords").fill("QA intern");
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByTestId("jobs-empty-state").getByTestId("search-hint")).toHaveText(hints.noTitleMatch[0].message);
    await expect(app.locator("#panel-pemindai").getByTestId("search-hint")).toHaveText(hints.noTitleMatch[0].message);
  });

  test('lokasi "any": lowongan di luar Indonesia bertanda "Di luar Indonesia", yang lain tidak', async ({ app, backend }) => {
    backend.state.jobs = dbRows(QA_ORDER);
    await installSearch(app, searchBody(QA_ORDER, { withEligible: true }));

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
    await app.locator("#scanner-keywords").fill("QA intern");
    await app.locator("#scanner-location").fill("any");
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    const list = app.getByRole("list", { name: "Daftar lowongan" });
    await expect(list.getByRole("listitem")).toHaveCount(5);
    await expect(list.getByTestId("outside-indonesia-badge")).toHaveCount(1);
    await expect(list.getByRole("listitem").filter({ hasText: "Software Quality Assurance Engineer" }).getByTestId("outside-indonesia-badge")).toHaveText("Di luar Indonesia");
    await expect(list.getByRole("listitem").filter({ hasText: "QA Engineer Intern" }).getByTestId("outside-indonesia-badge")).toHaveCount(0);
  });
});

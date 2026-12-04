import { expect, test } from "./helpers/test";
import { jobRow } from "./helpers/fixtures";

/**
 * UAT-037: daftar /jobs punya penyaring Situs (portal sumber). Pilihannya hanya sumber yang ada di lowongan yang termuat,
 * dengan jumlahnya, dan berlaku bersama chip penyaring dan kotak cari. Tiruan backend tidak menjalankan saringan server,
 * jadi yang diuji di sini penyaringan di klien atas daftar yang termuat.
 */
const J = (n: string) => `20000000-0000-4000-8000-${n.padStart(12, "0")}`;

const SEED = [
  { n: "1", title: "Backend Engineer", company: "PT Alfa", source: "greenhouse", host: "boards.greenhouse.io", location: "Jakarta", workplace: "on-site" },
  { n: "2", title: "Frontend Engineer", company: "PT Beta", source: "greenhouse", host: "boards.greenhouse.io", location: "Remote", workplace: "remote" },
  { n: "3", title: "Data Analyst", company: "PT Gamma", source: "greenhouse", host: "boards.greenhouse.io", location: "Bandung", workplace: "on-site" },
  { n: "4", title: "Platform Engineer", company: "PT Delta", source: "lever", host: "jobs.lever.co", location: "Remote", workplace: "remote" },
  { n: "5", title: "Product Designer", company: "PT Epsilon", source: "lever", host: "jobs.lever.co", location: "Jakarta", workplace: "hybrid" },
  { n: "6", title: "QA Engineer Intern", company: "PT Zeta", source: "dealls", host: "dealls.com", location: "Jakarta", workplace: "on-site" },
  { n: "7", title: "Customer Success", company: "PT Eta", source: "teamtailor", host: "career.teamtailor.com", location: "Remote", workplace: "remote" },
];

function seed(backend: { state: { jobs: any[] } }) {
  backend.state.jobs = SEED.map((j) =>
    jobRow(J(j.n), {
      title: j.title,
      company: j.company,
      location: j.location,
      workplace_type: j.workplace,
      status: "active",
      platform_source: j.source,
      external_url: `https://${j.host}/${j.company.replace(/\W+/g, "").toLowerCase()}/jobs/${j.n}`,
      created_at: new Date().toISOString(),
    }),
  );
}

/**
 * Tiruan backend belum meniru `ilike` dan `and(...)` milik saringan server (kotak cari, Remote, Hybrid). Jawaban daftar
 * lowongan dipasang di sini: semua baris yang ada. Penyaring server yang sebenarnya diwakili penyaring klien
 * (matchesJobSearch, matchesWorkplaceFilter), yang memang dipasang sebagai pemeriksa akhir di halaman.
 */
async function serveJobList(app: import("@playwright/test").Page, backend: { state: { jobs: any[] } }) {
  await app.route("**/mock-supabase/rest/v1/jobs?*", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET" || url.searchParams.get("select") !== "*") return route.fallback();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(backend.state.jobs) });
  });
}

const cards = (app: import("@playwright/test").Page) => app.getByRole("list", { name: "Daftar lowongan" }).getByRole("listitem");
const optionTexts = (app: import("@playwright/test").Page) => app.getByTestId("filter-source").locator("option");

test.describe("Lowongan: penyaring Situs (UAT-037)", () => {
  test("pilihan Situs berlabel dan hanya memuat sumber yang ada, dengan jumlahnya", async ({ app, backend }) => {
    seed(backend);
    await serveJobList(app, backend);
    await app.goto("/jobs");
    await expect(cards(app)).toHaveCount(7);

    const select = app.getByLabel("Situs", { exact: true });
    await expect(select).toBeVisible();
    await expect(select).toHaveAttribute("data-testid", "filter-source");
    await expect(select).toHaveValue("all");
    // Terbanyak dulu, lalu menurut nama; Ashby, Workable, dan lain-lain tidak ada karena tidak ada di data.
    await expect(optionTexts(app)).toHaveText(["Semua situs (7)", "Greenhouse (3)", "Lever (2)", "Dealls (1)", "Teamtailor (1)"]);
  });

  test("memilih satu situs hanya menampilkan kartu dari situs itu, dan Semua situs mengembalikan daftar", async ({ app, backend }) => {
    seed(backend);
    await serveJobList(app, backend);
    await app.goto("/jobs");
    await expect(cards(app)).toHaveCount(7);

    const select = app.getByTestId("filter-source");
    await select.selectOption("lever");
    await expect(cards(app)).toHaveCount(2);
    await expect(app.getByRole("heading", { name: "Platform Engineer", exact: true })).toBeVisible();
    await expect(app.getByRole("heading", { name: "Product Designer", exact: true })).toBeVisible();
    await expect(app.getByRole("heading", { name: "Backend Engineer", exact: true })).toHaveCount(0);
    await expect(app.getByText("Menampilkan 2 dari 7 lowongan yang dimuat.")).toBeVisible();

    await select.selectOption("all");
    await expect(cards(app)).toHaveCount(7);
  });

  test("bisa dijangkau dengan papan ketik: Tab dari chip terakhir ke pilihan Situs, ketikan mengganti pilihan", async ({ app, backend }) => {
    seed(backend);
    await serveJobList(app, backend);
    await app.goto("/jobs");
    await expect(cards(app)).toHaveCount(7);

    const group = app.getByRole("group", { name: "Saring lowongan" });
    await group.getByRole("button", { name: "Tersimpan", exact: true }).focus();
    await app.keyboard.press("Tab");
    const select = app.getByTestId("filter-source");
    await expect(select).toBeFocused();
    // Mengetik awal nama pilihan memilihnya tanpa tetikus ("Gr" = Greenhouse).
    await app.keyboard.type("Gr");
    await expect(select).toHaveValue("greenhouse");
    await expect(cards(app)).toHaveCount(3);
  });

  test("digabung dengan chip penyaring dan kotak cari: jumlah di pilihan Situs mengikuti penyaring lain", async ({ app, backend }) => {
    seed(backend);
    await serveJobList(app, backend);
    await app.goto("/jobs");
    await expect(cards(app)).toHaveCount(7);
    const group = app.getByRole("group", { name: "Saring lowongan" });

    // Chip Remote: hanya 3 lowongan remote, satu per situs.
    await group.getByRole("button", { name: "Remote", exact: true }).click();
    await expect(cards(app)).toHaveCount(3);
    await expect(optionTexts(app)).toHaveText(["Semua situs (3)", "Greenhouse (1)", "Lever (1)", "Teamtailor (1)"]);
    await app.getByTestId("filter-source").selectOption("greenhouse");
    await expect(cards(app)).toHaveCount(1);
    await expect(app.getByRole("heading", { name: "Frontend Engineer", exact: true })).toBeVisible();

    // Kembali ke Semua chip, lalu kotak cari "engineer": Situs Greenhouse tetap terpilih dan hanya dua kartu Greenhouse yang cocok.
    await group.getByRole("button", { name: "Semua", exact: true }).click();
    await app.getByLabel("Cari posisi, perusahaan, atau lokasi").fill("engineer");
    await expect(optionTexts(app)).toHaveText(["Semua situs (4)", "Greenhouse (2)", "Dealls (1)", "Lever (1)"]);
    await expect(app.getByTestId("filter-source")).toHaveValue("greenhouse");
    await expect(cards(app)).toHaveCount(2);
    await expect(app.getByRole("heading", { name: "Backend Engineer", exact: true })).toBeVisible();
    await expect(app.getByRole("heading", { name: "Frontend Engineer", exact: true })).toBeVisible();
  });

  test("situs terpilih tanpa lowongan untuk pencarian ini: teks kosong menyebut situsnya, dan pilihannya tetap bisa dilepas", async ({ app, backend }) => {
    seed(backend);
    await serveJobList(app, backend);
    await app.goto("/jobs");
    await expect(cards(app)).toHaveCount(7);

    await app.getByTestId("filter-source").selectOption("lever");
    await expect(cards(app)).toHaveCount(2);
    // "backend" hanya ada di lowongan Greenhouse.
    await app.getByLabel("Cari posisi, perusahaan, atau lokasi").fill("backend");
    await expect(app.getByTestId("jobs-empty-state")).toBeVisible();
    await expect(app.getByRole("heading", { name: "Belum ada lowongan dari Lever" })).toBeVisible();
    await expect(app.getByTestId("jobs-empty-state")).toContainText('Pilih "Semua situs"');
    await expect(optionTexts(app)).toHaveText(["Semua situs (1)", "Greenhouse (1)", "Lever (0)"]);

    await app.getByTestId("filter-source").selectOption("all");
    await expect(cards(app)).toHaveCount(1);
    await expect(app.getByRole("heading", { name: "Backend Engineer", exact: true })).toBeVisible();
  });
});

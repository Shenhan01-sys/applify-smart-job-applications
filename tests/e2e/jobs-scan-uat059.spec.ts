import type { Page, Route } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { jobRow } from "./helpers/fixtures";

/**
 * UAT-059 dan BL-016 (4 Desember 2026), halaman Lowongan, "Cari lowongan baru": kartu pencarian sebelumnya tidak boleh
 * tampil selama pencarian baru berjalan, bilah kemajuan penuh saat pencarian selesai (juga tanpa hasil), jumlah di
 * subjudul sama dengan jumlah kartu, dan lowongan kembar (Instacart di Greenhouse) hanya tampil sekali.
 * Hanya jaringan yang dipalsukan; kodenya kode sungguhan.
 */

const url = (host: string, path: string) => `https://${host}/${path}`;

const breezyA = { title: "Machine Learning Engineer", company: "Kredivo Group", apply: url("kredivo-group.breezy.hr", "p/f2c6755dea7b-machine-learning-engineer/apply") };
const breezyB = { title: "Data Governance Engineer", company: "Kredivo Group", apply: url("kredivo-group.breezy.hr", "p/a8407de2dabd-data-governance-engineer/apply") };
const teamtailorA = { title: "Civil Engineering Drafter Intern", company: "Bobobox", apply: url("bobobox.teamtailor.com", "jobs/8475609-civil-engineering-drafter-intern/applications/new") };

const INSTACART = "Senior Software Engineer II, Ads Data Solutions Engineering";
const instacartDescription = "Instacart is hiring a Senior Software Engineer II for the Ads Data Solutions Engineering team.";

function dbRow(id: string, platform: string, j: { title: string; company: string; apply: string }, over: Record<string, unknown> = {}) {
  return jobRow(id, { title: j.title, company: j.company, platform_source: platform, status: "active", external_url: j.apply, location: "Jakarta", description: `Deskripsi ${j.title}`, ...over });
}

/** Bentuk jawaban POST /api/automation/search: kelompok per situs, lowongan dengan apply_url dan url. */
function scanBody(groups: Array<{ platform: string; jobs: Array<{ title: string; company: string; apply: string }> }>) {
  const results = groups.map((g) => ({
    platform: g.platform,
    jobs: g.jobs.map((j) => ({ title: j.title, company: j.company, platform: g.platform, apply_url: j.apply, url: j.apply.replace(/\/(apply|applications\/new)$/, "") })),
    errors: [] as string[],
  }));
  const jobs = results.flatMap((r) => r.jobs);
  const stats = results.map((r) => ({ platform: r.platform, displayName: r.platform, kind: "ats", boards: [], fetched: r.jobs.length, afterFilter: r.jobs.length, errors: [], ms: 5 }));
  return { jobs, total: jobs.length, results, total_jobs: jobs.length, stats, ingest: null };
}

/** Jawaban pencarian berurutan; jawaban yang diberi `gate` menunggu sampai tes memanggil gate.release(). */
function installSearch(page: Page, steps: Array<{ body: unknown; gate?: { promise: Promise<void> } }>) {
  let call = 0;
  return page.route("**/mock-api/api/automation/search", async (route: Route) => {
    const step = steps[Math.min(call++, steps.length - 1)];
    if (step.gate) await step.gate.promise;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(step.body) });
  });
}

function makeGate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test.describe("Lowongan: Cari lowongan baru (UAT-059, BL-016)", () => {
  test("kartu pencarian lama disembunyikan selama pencarian baru, bilah penuh, jumlah sama dengan kartu, kembar tampil sekali", async ({ app, backend }) => {
    const instacartA = { title: INSTACART, company: "Instacart", apply: url("job-boards.greenhouse.io", "embed/job_app?for=instacart&token=8439829") };
    const instacartB = { title: INSTACART, company: "Instacart", apply: url("job-boards.greenhouse.io", "embed/job_app?for=instacart&token=8281965") };
    const ghC = { title: "Staff Data Engineer", company: "Datadog", apply: url("job-boards.greenhouse.io", "embed/job_app?for=datadog&token=7463727") };
    const wkA = { title: "Backend Engineer", company: "Amartha", apply: url("apply.workable.com", "amartha/j/3B3CF2F4DF/apply") };

    backend.state.jobs = [
      dbRow("old-1", "breezy", breezyA),
      dbRow("old-2", "breezy", breezyB),
      dbRow("old-3", "teamtailor", teamtailorA),
      dbRow("new-1", "greenhouse", instacartA, { location: "United States - Remote", description: instacartDescription }),
      dbRow("new-2", "greenhouse", instacartB, { location: "United States - Remote", description: instacartDescription }),
      dbRow("new-3", "greenhouse", ghC),
      dbRow("new-4", "workable", wkA),
    ];

    const oldBody = scanBody([
      { platform: "breezy", jobs: [breezyA, breezyB] },
      { platform: "teamtailor", jobs: [teamtailorA] },
    ]);
    // Pemindai menemukan 4 alamat berbeda, dua di antaranya (Instacart) kembar isinya: 3 kartu dari 4 lowongan.
    const newBody = scanBody([
      { platform: "greenhouse", jobs: [instacartA, instacartB, ghC] },
      { platform: "workable", jobs: [wkA] },
    ]);
    const gate = makeGate();
    const emptyBody = scanBody([]);
    await installSearch(app, [{ body: oldBody }, { body: newBody, gate }, { body: emptyBody }]);

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
    const run = app.getByRole("button", { name: "Cari Sekarang" });
    const list = app.getByRole("list", { name: "Daftar lowongan" });
    const bar = app.getByRole("progressbar", { name: "Kemajuan pencarian" });

    // Pencarian pertama: tiga kartu dari dua situs, label kartu sama dengan penghitung situs.
    await run.click();
    await expect(app.getByText("Menampilkan 3 lowongan dari pencarian terakhir.")).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await expect(list.getByText("Sumber: Breezy HR")).toHaveCount(2);
    await expect(list.getByText("Sumber: Teamtailor")).toHaveCount(1);
    await expect(bar).toHaveAttribute("aria-valuenow", "100");

    // Pencarian kedua dimulai: kartu pencarian pertama hilang, keadaan "mencari" tampil, jawaban belum datang.
    await run.click();
    await expect(app.getByTestId("jobs-scanning-state")).toBeVisible();
    await expect(app.getByText("Mencari lowongan baru. Hasil pencarian sebelumnya disembunyikan")).toBeVisible();
    await expect(list).toHaveCount(0);
    await expect(app.getByText("Machine Learning Engineer")).toHaveCount(0);
    await expect(app.getByText("Civil Engineering Drafter Intern")).toHaveCount(0);

    // Jawaban datang: empat lowongan ditemukan, Instacart kembar tampil sekali, jadi tiga kartu dan subjudul jujur.
    gate.release();
    await expect(app.getByTestId("jobs-scanning-state")).toHaveCount(0);
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await expect(list.getByText(INSTACART)).toHaveCount(1);
    await expect(app.getByText(/^Menampilkan 3 dari 4 lowongan pencarian terakhir\./)).toBeVisible();
    await expect(bar).toHaveAttribute("aria-valuenow", "100");
    // Tidak ada kartu pencarian pertama yang tersisa.
    await expect(app.getByText("Machine Learning Engineer")).toHaveCount(0);

    // Pencarian ketiga tanpa hasil: teks "Pencarian selesai" disertai bilah penuh (dulu tertahan 60%), daftar kosong.
    await run.click();
    await expect(app.getByText(/Pencarian selesai, tetapi tidak ada lowongan yang cocok\./)).toBeVisible();
    await expect(bar).toHaveAttribute("aria-valuenow", "100");
    await expect(list).toHaveCount(0);
    await expect(app.getByRole("heading", { name: "Pencarian terakhir tidak menemukan lowongan" })).toBeVisible();
  });

  test("daftar biasa: subjudul memakai jumlah kartu yang tampil, bukan jumlah baris termuat", async ({ app, backend }) => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      dbRow(`row-${i}`, "greenhouse", { title: `Engineer ${i}`, company: `PT ${i}`, apply: url("job-boards.greenhouse.io", `embed/job_app?for=pt${i}&token=${i}`) }),
    );
    // Satu baris kembar (alamat dan id berbeda, isi sama): tidak boleh ikut terhitung.
    rows.push({ ...rows[0], id: "row-dup", external_url: url("job-boards.greenhouse.io", "embed/job_app?for=pt0&token=999") });
    backend.state.jobs = rows;

    await app.goto("/jobs");
    const list = app.getByRole("list", { name: "Daftar lowongan" });
    await expect(list.getByRole("listitem")).toHaveCount(5);
    await expect(app.getByText("5 lowongan ditemukan dari sumber yang didukung")).toBeVisible();
  });
});

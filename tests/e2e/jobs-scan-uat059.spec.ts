// Tes e2e Playwright halaman Lowongan, tombol "Cari lowongan baru": kartu pencarian lama disembunyikan saat pencarian berjalan, bilah kemajuan penuh saat selesai,
// subjudul sama dengan jumlah kartu, dan lowongan kembar hanya tampil sekali. Hanya API pencarian yang dipalsukan lewat page.route; kode frontend asli.
// Padanan Laravel: Dusk + Http::fake untuk API pencarian. Playwright tidak dijalankan di tahap komentar.
import type { Page, Route } from "@playwright/test";  // tipe halaman dan rute Playwright
import { expect, test } from "./helpers/test";  // test dan expect dengan backend palsu
import { jobRow } from "./helpers/fixtures";  // pembuat baris tabel jobs palsu

/**
 * UAT-059 dan BL-016 (4 Desember 2026), halaman Lowongan, "Cari lowongan baru": kartu pencarian sebelumnya tidak boleh
 * tampil selama pencarian baru berjalan, bilah kemajuan penuh saat pencarian selesai (juga tanpa hasil), jumlah di
 * subjudul sama dengan jumlah kartu, dan lowongan kembar (Instacart di Greenhouse) hanya tampil sekali.
 * Hanya jaringan yang dipalsukan; kodenya kode sungguhan.
 */

const url = (host: string, path: string) => `https://${host}/${path}`;  // helper: susun alamat https dari host dan path

const breezyA = { title: "Machine Learning Engineer", company: "Kredivo Group", apply: url("kredivo-group.breezy.hr", "p/f2c6755dea7b-machine-learning-engineer/apply") };  // dua lowongan Breezy
const breezyB = { title: "Data Governance Engineer", company: "Kredivo Group", apply: url("kredivo-group.breezy.hr", "p/a8407de2dabd-data-governance-engineer/apply") };
const teamtailorA = { title: "Civil Engineering Drafter Intern", company: "Bobobox", apply: url("bobobox.teamtailor.com", "jobs/8475609-civil-engineering-drafter-intern/applications/new") };  // satu lowongan Teamtailor

const INSTACART = "Senior Software Engineer II, Ads Data Solutions Engineering";  // judul lowongan kembar contoh
const instacartDescription = "Instacart is hiring a Senior Software Engineer II for the Ads Data Solutions Engineering team.";

function dbRow(id: string, platform: string, j: { title: string; company: string; apply: string }, over: Record<string, unknown> = {}) {  // helper: baris tabel jobs untuk satu lowongan
  return jobRow(id, { title: j.title, company: j.company, platform_source: platform, status: "active", external_url: j.apply, location: "Jakarta", description: `Deskripsi ${j.title}`, ...over });
}

// Bentuk jawaban POST /api/automation/search: kelompok per situs dengan alamat lamar dan statistik.
/** Bentuk jawaban POST /api/automation/search: kelompok per situs, lowongan dengan apply_url dan url. */
function scanBody(groups: Array<{ platform: string; jobs: Array<{ title: string; company: string; apply: string }> }>) {
  const results = groups.map((g) => ({  // satu kelompok per situs
    platform: g.platform,  // nama situs
    jobs: g.jobs.map((j) => ({ title: j.title, company: j.company, platform: g.platform, apply_url: j.apply, url: j.apply.replace(/\/(apply|applications\/new)$/, "") })),  // daftar lowongan dengan alamat lamar
    errors: [] as string[],  // tanpa galat
  }));
  const jobs = results.flatMap((r) => r.jobs);  // gabungan semua lowongan
  const stats = results.map((r) => ({ platform: r.platform, displayName: r.platform, kind: "ats", boards: [], fetched: r.jobs.length, afterFilter: r.jobs.length, errors: [], ms: 5 }));  // statistik per situs
  return { jobs, total: jobs.length, results, total_jobs: jobs.length, stats, ingest: null };  // jawaban lengkap
}

/** Jawaban pencarian berurutan; jawaban yang diberi `gate` menunggu sampai tes memanggil gate.release(). */
// Memasang jawaban pencarian berurutan; jawaban ber-gate menunggu sampai tes membukanya.
function installSearch(page: Page, steps: Array<{ body: unknown; gate?: { promise: Promise<void> } }>) {
  let call = 0;  // hitung panggilan ke-berapa
  return page.route("**/mock-api/api/automation/search", async (route: Route) => {  // cegat endpoint pencarian
    const step = steps[Math.min(call++, steps.length - 1)];  // pilih langkah (yang terakhir diulang)
    if (step.gate) await step.gate.promise;  // tunggu gerbang bila ada
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(step.body) });  // balas JSON
  });
}

// Gerbang buatan: janji yang baru selesai saat release dipanggil.
function makeGate() {
  let release!: () => void;  // penyelesai janji
  const promise = new Promise<void>((resolve) => {  // buat janji
    release = resolve;  // simpan penyelesai
  });
  return { promise, release };
}

// Satu kelompok tes untuk pencarian baru.
test.describe("Lowongan: Cari lowongan baru (UAT-059, BL-016)", () => {
  test("kartu pencarian lama disembunyikan selama pencarian baru, bilah penuh, jumlah sama dengan kartu, kembar tampil sekali", async ({ app, backend }) => {  // kasus: kartu lama disembunyikan, bilah penuh, jumlah sama, kembar tampil sekali
    const instacartA = { title: INSTACART, company: "Instacart", apply: url("job-boards.greenhouse.io", "embed/job_app?for=instacart&token=8439829") };
    const instacartB = { title: INSTACART, company: "Instacart", apply: url("job-boards.greenhouse.io", "embed/job_app?for=instacart&token=8281965") };
    const ghC = { title: "Staff Data Engineer", company: "Datadog", apply: url("job-boards.greenhouse.io", "embed/job_app?for=datadog&token=7463727") };
    const wkA = { title: "Backend Engineer", company: "Amartha", apply: url("apply.workable.com", "amartha/j/3B3CF2F4DF/apply") };

    backend.state.jobs = [  // data lowongan di basis data palsu
      dbRow("old-1", "breezy", breezyA),  // dua kartu lama
      dbRow("old-2", "breezy", breezyB),
      dbRow("old-3", "teamtailor", teamtailorA),  // tiga kartu lama
      dbRow("new-1", "greenhouse", instacartA, { location: "United States - Remote", description: instacartDescription }),  // Instacart kembar
      dbRow("new-2", "greenhouse", instacartB, { location: "United States - Remote", description: instacartDescription }),
      dbRow("new-3", "greenhouse", ghC),
      dbRow("new-4", "workable", wkA),  // Datadog
    ];  // Workable

    const oldBody = scanBody([
      { platform: "breezy", jobs: [breezyA, breezyB] },  // jawaban pencarian pertama
      { platform: "teamtailor", jobs: [teamtailorA] },
    ]);
    // Pemindai menemukan 4 alamat berbeda, dua di antaranya (Instacart) kembar isinya: 3 kartu dari 4 lowongan.
    const newBody = scanBody([  // jawaban pencarian kedua: empat alamat, dua kembar
      { platform: "greenhouse", jobs: [instacartA, instacartB, ghC] },
      { platform: "workable", jobs: [wkA] },
    ]);
    const gate = makeGate();  // gerbang untuk pencarian kedua
    const emptyBody = scanBody([]);  // jawaban kosong untuk pencarian ketiga
    await installSearch(app, [{ body: oldBody }, { body: newBody, gate }, { body: emptyBody }]);  // pasang tiga jawaban berurutan

    await app.goto("/jobs");  // buka halaman Lowongan
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();  // buka panel pencarian baru
    const run = app.getByRole("button", { name: "Cari Sekarang" });  // tombol Cari Sekarang
    const list = app.getByRole("list", { name: "Daftar lowongan" });  // daftar kartu
    const bar = app.getByRole("progressbar", { name: "Kemajuan pencarian" });  // bilah kemajuan

    // Pencarian pertama: tiga kartu dari dua situs, label kartu sama dengan penghitung situs.
    await run.click();  // pencarian pertama
    await expect(app.getByText("Menampilkan 3 lowongan dari pencarian terakhir.")).toBeVisible();  // subjudul 3 lowongan
    await expect(list.getByRole("listitem")).toHaveCount(3);  // tiga kartu
    await expect(list.getByText("Sumber: Breezy HR")).toHaveCount(2);  // dua dari Breezy
    await expect(list.getByText("Sumber: Teamtailor")).toHaveCount(1);
    await expect(bar).toHaveAttribute("aria-valuenow", "100");  // bilah penuh

    // Pencarian kedua dimulai: kartu pencarian pertama hilang, keadaan "mencari" tampil, jawaban belum datang.
    await run.click();  // pencarian kedua dimulai
    await expect(app.getByTestId("jobs-scanning-state")).toBeVisible();  // keadaan mencari tampil
    await expect(app.getByText("Mencari lowongan baru. Hasil pencarian sebelumnya disembunyikan")).toBeVisible();  // pesan kartu lama disembunyikan
    await expect(list).toHaveCount(0);  // daftar hilang
    await expect(app.getByText("Machine Learning Engineer")).toHaveCount(0);  // kartu lama tidak ada
    await expect(app.getByText("Civil Engineering Drafter Intern")).toHaveCount(0);

    // Jawaban datang: empat lowongan ditemukan, Instacart kembar tampil sekali, jadi tiga kartu dan subjudul jujur.
    gate.release();  // jawaban datang
    await expect(app.getByTestId("jobs-scanning-state")).toHaveCount(0);  // keadaan mencari hilang
    await expect(list.getByRole("listitem")).toHaveCount(3);  // tiga kartu
    await expect(list.getByText(INSTACART)).toHaveCount(1);  // kembar tampil sekali
    await expect(app.getByText(/^Menampilkan 3 dari 4 lowongan pencarian terakhir\./)).toBeVisible();  // subjudul 3 dari 4
    await expect(bar).toHaveAttribute("aria-valuenow", "100");  // bilah penuh
    // Tidak ada kartu pencarian pertama yang tersisa.
    await expect(app.getByText("Machine Learning Engineer")).toHaveCount(0);  // kartu pencarian pertama tidak tersisa

    // Pencarian ketiga tanpa hasil: teks "Pencarian selesai" disertai bilah penuh (dulu tertahan 60%), daftar kosong.
    await run.click();  // pencarian ketiga tanpa hasil
    await expect(app.getByText(/Pencarian selesai, tetapi tidak ada lowongan yang cocok\./)).toBeVisible();  // teks pencarian selesai
    await expect(bar).toHaveAttribute("aria-valuenow", "100");  // bilah penuh
    await expect(list).toHaveCount(0);  // daftar kosong
    await expect(app.getByRole("heading", { name: "Pencarian terakhir tidak menemukan lowongan" })).toBeVisible();  // judul keadaan kosong
  });

  test("daftar biasa: subjudul memakai jumlah kartu yang tampil, bukan jumlah baris termuat", async ({ app, backend }) => {  // kasus: subjudul memakai jumlah kartu tampil, bukan baris termuat
    const rows = Array.from({ length: 5 }, (_, i) =>  // lima baris
      dbRow(`row-${i}`, "greenhouse", { title: `Engineer ${i}`, company: `PT ${i}`, apply: url("job-boards.greenhouse.io", `embed/job_app?for=pt${i}&token=${i}`) }),  // baris contoh
    );
    // Satu baris kembar (alamat dan id berbeda, isi sama): tidak boleh ikut terhitung.
    rows.push({ ...rows[0], id: "row-dup", external_url: url("job-boards.greenhouse.io", "embed/job_app?for=pt0&token=999") });  // satu baris kembar tidak ikut dihitung
    backend.state.jobs = rows;  // isi basis data palsu

    await app.goto("/jobs");  // buka halaman
    const list = app.getByRole("list", { name: "Daftar lowongan" });  // daftar kartu
    await expect(list.getByRole("listitem")).toHaveCount(5);  // lima kartu
    await expect(app.getByText("5 lowongan ditemukan dari sumber yang didukung")).toBeVisible();  // subjudul lima lowongan
  });
});

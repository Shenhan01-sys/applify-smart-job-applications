// Tes e2e Playwright penyaring Situs pada daftar Lowongan: pilihan hanya sumber yang ada dengan jumlahnya, berlaku bersama chip dan kotak cari.
// Penyaringan terjadi di klien atas daftar yang termuat; hanya Supabase REST yang dipalsukan. Padanan Laravel: Dusk untuk filter daftar + seeder data contoh.
import { expect, test } from "./helpers/test";  // test dan expect dengan backend palsu
import { jobRow } from "./helpers/fixtures";  // pembuat baris tabel jobs palsu

/**
 * UAT-037: daftar /jobs punya penyaring Situs (portal sumber). Pilihannya hanya sumber yang ada di lowongan yang termuat,
 * dengan jumlahnya, dan berlaku bersama chip penyaring dan kotak cari. Tiruan backend tidak menjalankan saringan server,
 * jadi yang diuji di sini penyaringan di klien atas daftar yang termuat.
 */
const J = (n: string) => `20000000-0000-4000-8000-${n.padStart(12, "0")}`;  // helper id lowongan dari nomor

const SEED = [  // tujuh lowongan contoh dari beberapa sumber
  { n: "1", title: "Backend Engineer", company: "PT Alfa", source: "greenhouse", host: "boards.greenhouse.io", location: "Jakarta", workplace: "on-site" },
  { n: "2", title: "Frontend Engineer", company: "PT Beta", source: "greenhouse", host: "boards.greenhouse.io", location: "Remote", workplace: "remote" },
  { n: "3", title: "Data Analyst", company: "PT Gamma", source: "greenhouse", host: "boards.greenhouse.io", location: "Bandung", workplace: "on-site" },
  { n: "4", title: "Platform Engineer", company: "PT Delta", source: "lever", host: "jobs.lever.co", location: "Remote", workplace: "remote" },
  { n: "5", title: "Product Designer", company: "PT Epsilon", source: "lever", host: "jobs.lever.co", location: "Jakarta", workplace: "hybrid" },
  { n: "6", title: "QA Engineer Intern", company: "PT Zeta", source: "dealls", host: "dealls.com", location: "Jakarta", workplace: "on-site" },
  { n: "7", title: "Customer Success", company: "PT Eta", source: "teamtailor", host: "career.teamtailor.com", location: "Remote", workplace: "remote" },
];

function seed(backend: { state: { jobs: any[] } }) {  // helper: isi basis data palsu dengan data contoh
  backend.state.jobs = SEED.map((j) =>  // satu baris tiap lowongan
    jobRow(J(j.n), {  // baris jobs
      title: j.title,
      company: j.company,
      location: j.location,
      workplace_type: j.workplace,
      status: "active",  // status aktif
      platform_source: j.source,  // sumber lowongan
      external_url: `https://${j.host}/${j.company.replace(/\W+/g, "").toLowerCase()}/jobs/${j.n}`,  // alamat luar dari host sumber
      created_at: new Date().toISOString(),  // waktu dibuat sekarang
    }),
  );
}

/**
 * Tiruan backend belum meniru `ilike` dan `and(...)` milik saringan server (kotak cari, Remote, Hybrid). Jawaban daftar
 * lowongan dipasang di sini: semua baris yang ada. Penyaring server yang sebenarnya diwakili penyaring klien
 * (matchesJobSearch, matchesWorkplaceFilter), yang memang dipasang sebagai pemeriksa akhir di halaman.
 */
// Tiruan backend belum meniru ilike dan and milik saringan server; pemeriksa akhir saringan klien yang dipakai.
async function serveJobList(app: import("@playwright/test").Page, backend: { state: { jobs: any[] } }) {  // helper: layani daftar lowongan apa adanya
  await app.route("**/mock-supabase/rest/v1/jobs?*", async (route) => {  // cegat permintaan daftar jobs
    const url = new URL(route.request().url());  // baca alamat
    if (route.request().method() !== "GET" || url.searchParams.get("select") !== "*") return route.fallback();  // lewati permintaan lain
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(backend.state.jobs) });  // jawab dengan semua baris
  });
}

const cards = (app: import("@playwright/test").Page) => app.getByRole("list", { name: "Daftar lowongan" }).getByRole("listitem");  // helper: daftar kartu lowongan
const optionTexts = (app: import("@playwright/test").Page) => app.getByTestId("filter-source").locator("option");  // helper: teks pilihan Situs

test.describe("Lowongan: penyaring Situs (UAT-037)", () => {  // kelompok tes penyaring Situs
  test("pilihan Situs berlabel dan hanya memuat sumber yang ada, dengan jumlahnya", async ({ app, backend }) => {  // kasus: pilihan berlabel dan hanya sumber yang ada, dengan jumlah
    seed(backend);  // isi data
    await serveJobList(app, backend);  // pasang layanan daftar
    await app.goto("/jobs");  // buka halaman
    await expect(cards(app)).toHaveCount(7);  // tujuh kartu

    const select = app.getByLabel("Situs", { exact: true });  // pilihan Situs berlabel
    await expect(select).toBeVisible();  // terlihat
    await expect(select).toHaveAttribute("data-testid", "filter-source");  // penanda tes
    await expect(select).toHaveValue("all");  // nilai awal Semua
    // Terbanyak dulu, lalu menurut nama; Ashby, Workable, dan lain-lain tidak ada karena tidak ada di data.
    await expect(optionTexts(app)).toHaveText(["Semua situs (7)", "Greenhouse (3)", "Lever (2)", "Dealls (1)", "Teamtailor (1)"]);  // terbanyak dulu, lalu nama
  });

  test("memilih satu situs hanya menampilkan kartu dari situs itu, dan Semua situs mengembalikan daftar", async ({ app, backend }) => {  // kasus: memilih satu situs hanya menampilkan kartu dari situs itu
    seed(backend);  // isi data
    await serveJobList(app, backend);  // pasang layanan daftar
    await app.goto("/jobs");  // buka halaman
    await expect(cards(app)).toHaveCount(7);  // tujuh kartu

    const select = app.getByTestId("filter-source");  // pilihan Situs
    await select.selectOption("lever");  // pilih Lever
    await expect(cards(app)).toHaveCount(2);  // dua kartu
    await expect(app.getByRole("heading", { name: "Platform Engineer", exact: true })).toBeVisible();  // Platform Engineer tampil
    await expect(app.getByRole("heading", { name: "Product Designer", exact: true })).toBeVisible();  // Product Designer tampil
    await expect(app.getByRole("heading", { name: "Backend Engineer", exact: true })).toHaveCount(0);  // Backend Engineer tidak ada
    await expect(app.getByText("Menampilkan 2 dari 7 lowongan yang dimuat.")).toBeVisible();  // subjudul 2 dari 7

    await select.selectOption("all");  // kembali ke Semua
    await expect(cards(app)).toHaveCount(7);  // tujuh kartu lagi
  });

  test("bisa dijangkau dengan papan ketik: Tab dari chip terakhir ke pilihan Situs, ketikan mengganti pilihan", async ({ app, backend }) => {  // kasus: bisa dijangkau dengan papan ketik
    seed(backend);  // isi data
    await serveJobList(app, backend);  // pasang layanan daftar
    await app.goto("/jobs");  // buka halaman
    await expect(cards(app)).toHaveCount(7);  // tujuh kartu

    const group = app.getByRole("group", { name: "Saring lowongan" });  // grup chip penyaring
    await group.getByRole("button", { name: "Tersimpan", exact: true }).focus();  // fokus ke chip terakhir
    await app.keyboard.press("Tab");  // tekan Tab
    const select = app.getByTestId("filter-source");  // pilihan Situs
    await expect(select).toBeFocused();  // terfokus
    // Mengetik awal nama pilihan memilihnya tanpa tetikus ("Gr" = Greenhouse).
    await app.keyboard.type("Gr");  // ketik Gr
    await expect(select).toHaveValue("greenhouse");  // Greenhouse terpilih
    await expect(cards(app)).toHaveCount(3);  // tiga kartu
  });

  test("digabung dengan chip penyaring dan kotak cari: jumlah di pilihan Situs mengikuti penyaring lain", async ({ app, backend }) => {  // kasus: digabung dengan chip dan kotak cari; jumlah mengikuti penyaring lain
    seed(backend);  // isi data
    await serveJobList(app, backend);  // pasang layanan daftar
    await app.goto("/jobs");  // buka halaman
    await expect(cards(app)).toHaveCount(7);  // tujuh kartu
    const group = app.getByRole("group", { name: "Saring lowongan" });  // grup chip

    // Chip Remote: hanya 3 lowongan remote, satu per situs.
    await group.getByRole("button", { name: "Remote", exact: true }).click();  // klik Remote
    await expect(cards(app)).toHaveCount(3);  // tiga kartu remote
    await expect(optionTexts(app)).toHaveText(["Semua situs (3)", "Greenhouse (1)", "Lever (1)", "Teamtailor (1)"]);  // jumlah pilihan mengikuti
    await app.getByTestId("filter-source").selectOption("greenhouse");  // pilih Greenhouse
    await expect(cards(app)).toHaveCount(1);  // satu kartu
    await expect(app.getByRole("heading", { name: "Frontend Engineer", exact: true })).toBeVisible();  // Frontend Engineer tampil

    // Kembali ke Semua chip, lalu kotak cari "engineer": Situs Greenhouse tetap terpilih dan hanya dua kartu Greenhouse yang cocok.
    await group.getByRole("button", { name: "Semua", exact: true }).click();  // kembali ke Semua chip
    await app.getByLabel("Cari posisi, perusahaan, atau lokasi").fill("engineer");  // cari kata engineer
    await expect(optionTexts(app)).toHaveText(["Semua situs (4)", "Greenhouse (2)", "Dealls (1)", "Lever (1)"]);  // jumlah pilihan mengikuti pencarian
    await expect(app.getByTestId("filter-source")).toHaveValue("greenhouse");  // Greenhouse tetap terpilih
    await expect(cards(app)).toHaveCount(2);  // dua kartu
    await expect(app.getByRole("heading", { name: "Backend Engineer", exact: true })).toBeVisible();
    await expect(app.getByRole("heading", { name: "Frontend Engineer", exact: true })).toBeVisible();
  });

  test("situs terpilih tanpa lowongan untuk pencarian ini: teks kosong menyebut situsnya, dan pilihannya tetap bisa dilepas", async ({ app, backend }) => {  // kasus: situs terpilih tanpa hasil: teks kosong menyebut situsnya
    seed(backend);  // isi data
    await serveJobList(app, backend);  // pasang layanan daftar
    await app.goto("/jobs");  // buka halaman
    await expect(cards(app)).toHaveCount(7);  // tujuh kartu

    await app.getByTestId("filter-source").selectOption("lever");  // pilih Lever
    await expect(cards(app)).toHaveCount(2);  // dua kartu
    // "backend" hanya ada di lowongan Greenhouse.
    await app.getByLabel("Cari posisi, perusahaan, atau lokasi").fill("backend");  // cari backend
    await expect(app.getByTestId("jobs-empty-state")).toBeVisible();  // keadaan kosong tampil
    await expect(app.getByRole("heading", { name: "Belum ada lowongan dari Lever" })).toBeVisible();  // judul menyebut Lever
    await expect(app.getByTestId("jobs-empty-state")).toContainText('Pilih "Semua situs"');  // teks menyarankan Semua situs
    await expect(optionTexts(app)).toHaveText(["Semua situs (1)", "Greenhouse (1)", "Lever (0)"]);  // jumlah pilihan

    await app.getByTestId("filter-source").selectOption("all");  // kembali ke Semua situs
    await expect(cards(app)).toHaveCount(1);  // satu kartu
    await expect(app.getByRole("heading", { name: "Backend Engineer", exact: true })).toBeVisible();  // Backend Engineer tampil
  });
});

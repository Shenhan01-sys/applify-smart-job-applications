// Spec e2e Playwright untuk panel pemindai di /jobs: bila kolom kata kunci kosong, backend memakai kata kunci turunan profil, dan layar kini menampilkan kata kunci itu beserta asalnya.
// Konsep: hanya jaringan yang dipalsukan (page.route), kode aplikasi sungguhan; tiap tes menentukan jawaban backend lewat helper. Padanan Laravel: Laravel Dusk dengan Http::fake().
// Bentuk jawaban mengikuti backend: objek query berisi keywords, location, platforms.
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
const PROFILE_KEYWORDS = "Quality Assurance Intern Selenium SQL Golang"; // kata kunci turunan profil contoh

const gh = (company: string, id: string) => ({ apply: `https://job-boards.greenhouse.io/embed/job_app?for=${company}&token=${id}`, url: `https://job-boards.greenhouse.io/${company}/jobs/${id}` }); // pembuat URL formulir dan halaman Greenhouse palsu
const POSTINGS = [ // dua lowongan hasil pencarian contoh
  { title: "QA Engineer Intern", company: "kredivo", id: "6301" },
  { title: "Backend Engineer Golang", company: "tokopedia", id: "6302" },
];

/** Bentuk jawaban POST /api/automation/search. `query` memakai bentuk backend; null = jawaban tanpa query (backend lama). */
function searchBody(over: { keywords?: string | null; postings?: typeof POSTINGS } = {}) { // Helper: bentuk jawaban POST pencarian; query null berarti jawaban tanpa query (backend lama).
  const postings = over.postings ?? POSTINGS; // pakai lowongan bawaan bila tidak diberi
  const jobs = postings.map((p) => ({ title: p.title, company: p.company, platform: "greenhouse", location: "Jakarta, Indonesia", apply_url: gh(p.company, p.id).apply, url: gh(p.company, p.id).url }));
  const results = [{ platform: "greenhouse", jobs, errors: [] as string[] }];
  const stats = [{ platform: "greenhouse", displayName: "Greenhouse", kind: "ats", boards: [], fetched: jobs.length, afterFilter: jobs.length, errors: [], ms: 5 }];
  const body: Record<string, unknown> = { jobs, total: jobs.length, results, total_jobs: jobs.length, stats, hints: [], ingest: null, durationMs: 900 }; // hasil per platform
  if (over.keywords !== null) body.query = { keywords: over.keywords ?? PROFILE_KEYWORDS, location: "Indonesia, Remote", platforms: ["greenhouse"] }; // statistik per platform
  return body; // badan jawaban lengkap
}

function dbRows() { // Helper: baris tabel jobs untuk daftar di halaman.
  return POSTINGS.map((p, i) =>
    jobRow(`u63-${i}`, { title: p.title, company: p.company, platform_source: "greenhouse", status: "active", external_url: gh(p.company, p.id).apply, location: "Jakarta, Indonesia", description: `Deskripsi ${p.title}` }),
  );
}

function installSearch(page: Page, steps: Array<{ status?: number; body: unknown }>, seen: Array<Record<string, unknown>> = []) { // Helper: cegat endpoint pencarian dan jawab bertahap menurut urutan panggilan.
  let call = 0; // penghitung panggilan
  return page.route("**/mock-api/api/automation/search", async (route: Route) => { // cegat panggilan pencarian
    seen.push(route.request().postDataJSON() as Record<string, unknown>); // catat badan permintaan yang dikirim aplikasi
    const step = steps[Math.min(call++, steps.length - 1)]; // ambil langkah jawaban berikutnya
    await route.fulfill({ status: step.status ?? 200, contentType: "application/json", body: JSON.stringify(step.body) }); // jawab dengan status dan badan palsu
  });
}

async function openScanner(app: Page) { // Helper: buka halaman Lowongan dan panel pemindai.
  await app.goto("/jobs");
  await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();
}

// Kelompok tes kata kunci yang dipakai pencarian.
test.describe("Lowongan: kata kunci yang dipakai pencarian (UAT-063)", () => {
  // Tes: kolom kosong tanpa kata kunci tersimpan; kata kunci turunan profil tampil dan permintaan tidak membawa kata kunci.
  test("kolom kosong, tanpa kata kunci tersimpan: kata kunci turunan profil tampil, permintaan tidak membawa kata kunci", async ({ app, backend }) => {
    backend.state.jobs = dbRows(); // daftar lowongan di database tiruan
    const seen: Array<Record<string, unknown>> = []; // catatan permintaan yang dikirim
    await installSearch(app, [{ body: searchBody() }], seen); // jawaban pencarian dengan kata kunci profil

    await openScanner(app); // buka panel pemindai
    await expect(app.getByTestId("scan-keywords")).toHaveCount(0); // sebelum mencari belum ada baris kata kunci
    await app.getByRole("button", { name: "Cari Sekarang" }).click(); // klik Cari Sekarang

    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible(); // pesan selesai dengan dua lowongan
    expect(seen).toHaveLength(1); // satu permintaan terkirim
    expect(seen[0]).not.toHaveProperty("keywords"); // permintaan tidak memuat kolom keywords
    const line = app.locator("#panel-pemindai").getByTestId("scan-keywords"); // baris kata kunci di panel pemindai
    await expect(line).toHaveText(`Kata kunci dari profilmu: ${PROFILE_KEYWORDS}`); // isinya: Kata kunci dari profilmu
    await expect(app.getByTestId("scan-keywords-note")).toHaveText("Isi kolom kata kunci di atas bila hasilnya kurang cocok."); // catatan saran mengisi kolom kata kunci
  });

  // Tes: kolom diisi pengguna; tampil 'Kata kunci: ...' tanpa saran, dan mengubah kolom sesudahnya tidak mengubah baris.
  test("kolom diisi pengguna: 'Kata kunci: ...' tanpa saran, dan mengubah kolom sesudahnya tidak mengubah barisnya", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    const seen: Array<Record<string, unknown>> = []; // jawaban memakai kata kunci pengguna
    await installSearch(app, [{ body: searchBody({ keywords: "QA intern" }) }], seen); // buka panel

    await openScanner(app);
    await app.locator("#scanner-keywords").fill("QA intern"); // isi kolom kata kunci
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible(); // pesan selesai
    expect(seen[0].keywords).toBe("QA intern"); // permintaan membawa kata kunci pengguna
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci: QA intern"); // baris tanpa kata 'dari profilmu'
    await expect(app.getByTestId("scan-keywords-note")).toHaveCount(0);

    // Kolom dikosongkan sesudah pencarian selesai: baris tetap menggambarkan pencarian yang sudah jalan.
    await app.locator("#scanner-keywords").fill(""); // kosongkan kolom sesudah pencarian
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci: QA intern"); // baris tetap menggambarkan pencarian yang sudah jalan
    await expect(app.getByTestId("scan-keywords-note")).toHaveCount(0);
  });

  // Tes: kolom kosong dan Pengaturan Agen punya kata kunci tersimpan; asal disebut Pengaturan Agen.
  test("kolom kosong dan Pengaturan Agen punya kata kunci tersimpan: asalnya disebut Pengaturan Agen, bukan profil", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    backend.state.settings = { search_keywords: ["Golang", "PHP"] }; // pengaturan agen berisi dua kata kunci
    await installSearch(app, [{ body: searchBody({ keywords: "Golang PHP" }) }]); // jawaban memakai kata kunci itu

    await openScanner(app);
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible(); // pesan selesai
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci dari Pengaturan Agen: Golang PHP"); // baris menyebut Pengaturan Agen
    await expect(app.getByTestId("scan-keywords-note")).toBeVisible(); // catatan saran tampil
  });

  // Tes: pencarian tanpa hasil tetap menyebut kata kunci; pencarian berikutnya menggantinya dengan kata kunci baru.
  test("pencarian tanpa hasil tetap menyebut kata kunci; pencarian berikutnya menggantinya dengan kata kunci baru", async ({ app, backend }) => {
    backend.state.jobs = []; // database kosong
    await installSearch(app, [{ body: searchBody({ postings: [], keywords: "Footwear Designer Golang" }) }, { body: searchBody({ keywords: "QA intern" }) }]); // dua jawaban berurutan: tanpa hasil, lalu dua lowongan

    await openScanner(app);
    await app.getByRole("button", { name: "Cari Sekarang" }).click(); // cari pertama
    await expect(app.getByText(/Pencarian selesai, tetapi tidak ada lowongan yang cocok/)).toBeVisible(); // pesan tidak ada lowongan cocok
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci dari profilmu: Footwear Designer Golang"); // baris menyebut kata kunci turunan profil

    await app.locator("#scanner-keywords").fill("QA intern"); // isi kata kunci baru
    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible(); // pesan selesai
    await expect(app.getByTestId("scan-keywords")).toHaveText("Kata kunci: QA intern"); // baris diganti kata kunci baru
    await expect(app.getByTestId("scan-keywords")).toHaveCount(1); // hanya satu baris
  });

  // Tes: kata kunci tampil sebagai teks polos; tanda kurung sudut tidak menjadi elemen (anti XSS).
  test("kata kunci tampil sebagai teks polos: tanda kurung sudut tidak menjadi elemen", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    const hostile = `<img src=x onerror="window.__u63=1"> <b>QA</b> & "intern"`; // kata kunci berisi tag img dan b
    await installSearch(app, [{ body: searchBody({ keywords: hostile }) }]); // jawaban membawa kata kunci berbahaya

    await openScanner(app);
    await app.locator("#scanner-keywords").fill(hostile); // isi kolom dengan teks yang sama
    await app.getByRole("button", { name: "Cari Sekarang" }).click();

    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible(); // pesan selesai
    const line = app.getByTestId("scan-keywords"); // baris kata kunci
    await expect(line).toHaveText(`Kata kunci: ${hostile}`); // teksnya persis apa adanya
    await expect(line.locator("img, b")).toHaveCount(0); // tidak ada elemen img atau b di dalamnya
    expect(await app.evaluate(() => (window as unknown as { __u63?: number }).__u63)).toBeUndefined(); // skrip tidak pernah berjalan
  });

  // Tes: tanpa query dari backend (jawaban lama) dan pada pencarian gagal, baris tidak tampil.
  test("tanpa query dari backend (jawaban lama) dan pada pencarian gagal: baris tidak tampil", async ({ app, backend }) => {
    backend.state.jobs = dbRows();
    await installSearch(app, [{ body: searchBody({ keywords: null }) }, { status: 500, body: { error: "Search failed" } }, { body: searchBody({ keywords: "" }) }]); // tiga jawaban berurutan: tanpa query, galat 500, query kosong

    await openScanner(app);
    await app.getByRole("button", { name: "Cari Sekarang" }).click(); // cari pertama
    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible(); // pesan selesai
    await expect(app.getByTestId("scan-keywords")).toHaveCount(0); // baris tidak ada
    await expect(app.getByTestId("scan-keywords-note")).toHaveCount(0); // catatan tidak ada

    await app.getByRole("button", { name: "Cari Sekarang" }).click();
    await expect(app.getByRole("progressbar", { name: "Kemajuan pencarian" })).toHaveAttribute("aria-valuenow", "0"); // cari kedua (galat server)
    await expect(app.getByTestId("scan-keywords")).toHaveCount(0); // kemajuan kembali ke nol

    // query.keywords kosong: tidak ada baris "Kata kunci dari profilmu:" tanpa isi.
    await app.getByRole("button", { name: "Cari Sekarang" }).click(); // cari ketiga: query.keywords kosong
    await expect(app.getByText(/Selesai\. 2 lowongan ditemukan/)).toBeVisible(); // pesan selesai
    await expect(app.getByTestId("scan-keywords")).toHaveCount(0); // baris tidak ada
  });
});

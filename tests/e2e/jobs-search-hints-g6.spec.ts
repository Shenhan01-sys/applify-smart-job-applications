// Tes e2e Playwright petunjuk pencarian dan urutan hasil backend di halaman Lowongan: kartu mengikuti urutan jawaban backend, petunjuk tampil bila hasil sedikit atau kosong,
// dan lowongan di luar Indonesia diberi lencana. Hanya API pencarian dan basis data yang dipalsukan; fixture petunjuk dari jawaban backend asli.
// Padanan Laravel: Dusk + Http::fake untuk API pencarian. Playwright tidak dijalankan di tahap komentar.
import { readFileSync } from "node:fs";  // baca fixture JSON dari disk
import type { Page, Route } from "@playwright/test";  // tipe halaman dan rute Playwright
import { expect, test } from "./helpers/test";  // test dan expect dengan backend palsu
import { jobRow } from "./helpers/fixtures";  // pembuat baris tabel jobs palsu

/**
 * UAT-022 (4 Desember 2026): pencarian "QA intern" di /jobs menampilkan lowongan lain di atas hasilnya, dan hasil kosong
 * karena lokasi tidak menyebut sebabnya. Backend sudah mengurutkan menurut kata kunci dan mengirim `hints` bila hasil sedikit.
 * Pesan `hints` di bawah adalah keluaran buildSearchHints backend yang dijalankan sungguhan (tests/fixtures/search-hints-backend-g6.json).
 * Hanya jaringan yang dipalsukan; kodenya kode sungguhan.
 */
type Hint = { code: string; message: string; count: number; samples?: string[] };  // bentuk satu petunjuk dari backend
const hints = JSON.parse(readFileSync(new URL("../fixtures/search-hints-backend-g6.json", import.meta.url), "utf8")) as Record<string, Hint[]>;  // petunjuk nyata dari fixture

const gh = (company: string, id: string) => ({ apply: `https://job-boards.greenhouse.io/embed/job_app?for=${company}&token=${id}`, url: `https://job-boards.greenhouse.io/${company}/jobs/${id}` });  // helper: alamat lamar dan alamat biasa Greenhouse

interface Posting {  // bentuk satu lowongan contoh
  title: string;
  company: string;
  id: string;
  location: string;
  eligible?: boolean | null;
}

// Urutan jawaban backend untuk "QA intern": judul memuat QA lebih dulu (Kredivo, Stripe), lalu sisanya.
const QA_ORDER: Posting[] = [  // daftar lima lowongan berurutan
  { title: "QA Engineer Intern", company: "kredivo", id: "9101", location: "Jakarta, Indonesia", eligible: true },
  { title: "Software Quality Assurance Engineer", company: "stripe", id: "9102", location: "Taipei,Taiwan", eligible: false },
  { title: "Data Engineer", company: "gojek", id: "9103", location: "Jakarta, Indonesia", eligible: true },
  { title: "Backend Engineer", company: "tokopedia", id: "9104", location: "Remote", eligible: null },
  { title: "Product Analyst", company: "bukalapak", id: "9105", location: "Jakarta, Indonesia", eligible: true },
];

/** Bentuk jawaban POST /api/automation/search: jobs berurutan, results per sumber, stats, hints. */
function searchBody(postings: Posting[], over: { hints?: Hint[]; location?: string; withEligible?: boolean } = {}) {
  const jobs = postings.map((p) => {  // susun jawaban pencarian
    const u = gh(p.company, p.id);  // ubah tiap lowongan ke bentuk jawaban
    return {  // alamat dua bentuk
      title: p.title,
      company: p.company,
      platform: "greenhouse",
      location: p.location,
      apply_url: u.apply,
      url: u.url,
      ...(over.withEligible ? { location_eligible: p.eligible ?? null } : {}),  // tandai kelayakan lokasi bila diminta
    };
  });
  const results = [{ platform: "greenhouse", jobs, errors: [] as string[] }];  // hasil per situs
  const stats = [{ platform: "greenhouse", displayName: "Greenhouse", kind: "ats", boards: [], fetched: Math.max(jobs.length, 12), afterFilter: jobs.length, errors: [], ms: 5 }];  // statistik situs
  return { jobs, total: jobs.length, results, total_jobs: jobs.length, stats, hints: over.hints ?? [], ingest: null, query: { keywords: "QA intern", location: over.location ?? "any", platforms: ["greenhouse"] } };  // jawaban lengkap
}

// Baris tabel jobs dengan urutan masuk tertentu (urutan di basis data tidak sama dengan urutan backend).
/** Baris tabel jobs dengan urutan masuk tertentu (urutan di database tidak sama dengan urutan backend). */
function dbRows(postings: Posting[]) {  // susun baris basis data palsu
  const skills: Record<string, string> = { "Data Engineer": "Requirements: Python, SQL", "Backend Engineer": "Requirements: Python", "Product Analyst": "Requirements: SQL" };  // deskripsi berisi skill untuk dua judul
  return postings.map((p, i) =>  // satu baris per lowongan
    jobRow(`g6-${i}`, {
      title: p.title,
      company: p.company,
      platform_source: "greenhouse",
      status: "active",
      external_url: gh(p.company, p.id).apply,
      location: p.location,
      description: skills[p.title] ?? "Membantu tim menyiapkan dan menjalankan pengujian aplikasi.",  // alamat lamar sebagai external_url
    }),
  );
}

function installSearch(page: Page, body: unknown, seen: Array<Record<string, unknown>> = []) {  // pasang jawaban pencarian dan catat isi permintaan
  return page.route("**/mock-api/api/automation/search", async (route: Route) => {  // cegat endpoint pencarian
    seen.push(route.request().postDataJSON() as Record<string, unknown>);  // catat isi permintaan
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });  // balas JSON
  });
}

const titles = (page: Page) => page.getByRole("list", { name: "Daftar lowongan" }).locator("h3").allInnerTexts();  // helper: daftar judul kartu yang tampil

test.describe("Lowongan: petunjuk pencarian dan urutan backend (UAT-022)", () => {  // kelompok tes petunjuk pencarian
  test("QA intern: kartu mengikuti urutan backend walau skill profil cocok dengan lowongan lain; daftar biasa kembali ke skor skill", async ({ app, backend }) => {  // kasus: kartu mengikuti urutan backend walau skill profil cocok dengan lowongan lain
    backend.state.userSkills = [{ name: "Python" }, { name: "SQL" }];  // skill profil Python dan SQL
    // Urutan di database (dan di daftar biasa) dibalik dari urutan backend.
    const byDb = [QA_ORDER[2], QA_ORDER[3], QA_ORDER[4], QA_ORDER[1], QA_ORDER[0]];  // urutan di basis data dibalik dari urutan backend
    backend.state.jobs = dbRows(byDb);  // isi basis data
    const seen: Array<Record<string, unknown>> = [];  // catatan permintaan
    await installSearch(app, searchBody(QA_ORDER, { location: "Indonesia, Remote" }), seen);  // pasang jawaban dengan urutan backend

    await app.goto("/jobs");  // buka halaman Lowongan
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();  // buka panel pencarian baru
    await app.locator("#scanner-keywords").fill("QA intern");  // isi kata kunci
    await app.getByRole("button", { name: "Cari Sekarang" }).click();  // klik Cari Sekarang
    await expect(app.getByText("Menampilkan 5 lowongan dari pencarian terakhir.")).toBeVisible();  // subjudul 5 lowongan

    // Urutan backend, bukan skor skill (Data, Backend, dan Product Analyst cocok dengan skill; QA tidak punya skill terbaca).
    expect(seen).toHaveLength(1);  // permintaan terkirim sekali
    expect(seen[0].keywords).toBe("QA intern");  // kata kunci dikirim
    expect(await titles(app)).toEqual(QA_ORDER.map((p) => p.title));  // judul kartu = urutan backend
    // Tidak ada petunjuk: hasilnya cukup banyak.
    await expect(app.getByTestId("search-hint")).toHaveCount(0);  // tanpa petunjuk bila hasil cukup banyak

    // Penyaring tidak mengubah urutan, hanya mengurangi.
    await app.getByRole("button", { name: "Magang", exact: true }).click();  // penyaring Magang
    await expect.poll(async () => (await titles(app)).includes("QA Engineer Intern")).toBe(true);  // QA Intern masih ada
    await app.getByRole("button", { name: "Semua", exact: true }).click();  // kembali ke Semua
    await expect.poll(async () => (await titles(app)).length).toBe(5);  // lima kartu lagi
    expect(await titles(app)).toEqual(QA_ORDER.map((p) => p.title));  // urutan tetap urutan backend

    // Kembali ke daftar biasa: urutan lama (skor skill), lowongan QA tanpa skill terbaca tidak di atas.
    await app.getByTestId("show-all-jobs").click();  // kembali ke daftar biasa
    await expect.poll(async () => (await titles(app)).length).toBe(5);  // lima kartu
    const plain = await titles(app);  // urutan lama (skor skill)
    expect(plain[0]).not.toBe("QA Engineer Intern");  // QA Intern bukan yang pertama
    expect(plain.indexOf("QA Engineer Intern")).toBeGreaterThan(plain.indexOf("Data Engineer"));  // QA Intern di bawah lowongan yang cocok skill
  });

  test("pencarian Remote tanpa hasil: petunjuk backend tampil di panel pencarian dan di keadaan kosong, saran lokasi lama tidak ikut", async ({ app, backend }) => {  // kasus: pencarian Remote tanpa hasil menampilkan petunjuk backend
    backend.state.jobs = dbRows(QA_ORDER);  // isi basis data
    const seen: Array<Record<string, unknown>> = [];  // catatan permintaan
    await installSearch(app, { ...searchBody([], { hints: hints.remoteLocation, location: "Remote" }) }, seen);  // jawaban kosong dengan petunjuk Remote

    await app.goto("/jobs");  // buka halaman
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();  // buka panel
    await app.locator("#scanner-keywords").fill("QA intern");  // kata kunci
    await app.locator("#scanner-location").fill("Remote");  // lokasi Remote
    await app.getByRole("button", { name: "Cari Sekarang" }).click();  // klik Cari

    await expect(app.getByRole("heading", { name: "Pencarian terakhir tidak menemukan lowongan" })).toBeVisible();  // keadaan kosong tampil
    expect(seen[0]).toMatchObject({ keywords: "QA intern", location: "Remote" });  // lokasi dikirim ke backend
    const message = hints.remoteLocation[0].message;  // pesan petunjuk
    // Panel pencarian (log tahap) dan keadaan kosong di bawahnya memakai pesan backend yang sama.
    const panel = app.locator("#panel-pemindai");  // panel pemindai
    await expect(panel.getByTestId("search-hint")).toHaveCount(1);  // satu petunjuk di panel
    await expect(panel.getByTestId("search-hint")).toHaveText(message);  // teks sama dengan pesan backend
    const empty = app.getByTestId("jobs-empty-state");  // keadaan kosong
    await expect(empty.getByTestId("search-hint")).toHaveCount(1);  // satu petunjuk di keadaan kosong
    await expect(empty.getByTestId("search-hint")).toHaveText(message);  // teks sama
    // Saran lokasi bawaan (Pencarian tadi dibatasi ke lokasi) dan "kosongkan kota" digantikan petunjuk backend.
    await expect(app.getByText(/Pencarian tadi dibatasi ke lokasi/)).toHaveCount(0);  // saran lokasi bawaan tampil
    await expect(app.getByText(/kosongkan kota/)).toHaveCount(0);  // saran lama tidak tampil
    await expect(app.getByText(/Pencarian selesai, tetapi tidak ada lowongan yang cocok\. Coba pilih lebih banyak situs lowongan\./)).toBeVisible();  // log memuat pesan selesai
    await expect(app.getByRole("progressbar", { name: "Kemajuan pencarian" })).toHaveAttribute("aria-valuenow", "100");  // bilah kemajuan penuh

    // Pencarian berikutnya mengosongkan petunjuk lama sebelum jawaban datang.
    await installSearch(app, searchBody(QA_ORDER));  // pencarian berikutnya mengosongkan petunjuk lama
    await app.getByRole("button", { name: "Cari Sekarang" }).click();  // pasang jawaban baru
    await expect(app.getByText("Menampilkan 5 lowongan dari pencarian terakhir.")).toBeVisible();  // klik Cari lagi
    await expect(app.getByTestId("search-hint")).toHaveCount(0);  // lima lowongan tampil
  });  // petunjuk hilang

  test("tanpa petunjuk dari backend: saran lokasi lama dipakai di log dan teks keadaan kosong lama tetap", async ({ app, backend }) => {
    backend.state.jobs = [];  // kasus: tanpa petunjuk dari backend, saran lokasi lama dipakai
    await installSearch(app, searchBody([], { location: "Remote" }));  // tanpa data

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();  // buka panel
    await app.locator("#scanner-location").fill("Remote");  // lokasi Remote
    await app.locator("#scanner-keywords").fill("QA intern");  // kata kunci
    await app.getByRole("button", { name: "Cari Sekarang" }).click();  // klik Cari

    await expect(app.getByText(/Pencarian tadi dibatasi ke lokasi: Remote\. Ketik any di kolom lokasi untuk melihat semua lokasi\./)).toBeVisible();  // saran lokasi lama tampil
    await expect(app.getByTestId("search-hint")).toHaveCount(0);  // tanpa petunjuk backend
    await expect(app.getByText(/Coba kata kunci lain, ubah atau kosongkan kota/)).toBeVisible();  // saran lama di keadaan kosong
  });

  test("hasil sedikit (1 lowongan) disertai petunjuk: kartu tampil, petunjuk di panel pencarian, bukan keadaan kosong", async ({ app, backend }) => {
    const one = [QA_ORDER[0]];  // kasus: hasil sedikit disertai petunjuk: kartu tampil, petunjuk tetap muncul
    backend.state.jobs = dbRows(one);  // satu lowongan
    await installSearch(app, searchBody(one, { hints: hints.jakartaLocation, location: "Jakarta" }));  // isi basis data

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();  // buka halaman
    await app.locator("#scanner-keywords").fill("QA Engineer");  // buka panel
    await app.locator("#scanner-location").fill("Jakarta");  // kata kunci
    await app.getByRole("button", { name: "Cari Sekarang" }).click();  // lokasi Jakarta

    await expect(app.getByText("Menampilkan 1 lowongan dari pencarian terakhir.")).toBeVisible();
    await expect(app.getByRole("list", { name: "Daftar lowongan" }).getByRole("listitem")).toHaveCount(1);  // subjudul satu lowongan
    await expect(app.getByTestId("jobs-empty-state")).toHaveCount(0);  // kartu tampil
    await expect(app.getByTestId("search-hint")).toHaveCount(1);  // tanpa keadaan kosong
    await expect(app.getByTestId("search-hint")).toHaveText(hints.jakartaLocation[0].message);  // satu petunjuk
    await expect(app.getByTestId("search-hint")).toHaveAttribute("data-hint-code", "location_filtered");  // teks petunjuk dari fixture
  });  // atribut jumlah petunjuk

  test("hint keywords_no_title_match juga tampil apa adanya", async ({ app, backend }) => {
    backend.state.jobs = [];  // kasus: petunjuk keywords_no_title_match tampil apa adanya
    await installSearch(app, searchBody([], { hints: hints.noTitleMatch }));  // tanpa data

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();  // buka halaman
    await app.locator("#scanner-keywords").fill("QA intern");  // buka panel
    await app.getByRole("button", { name: "Cari Sekarang" }).click();  // kata kunci

    await expect(app.getByTestId("jobs-empty-state").getByTestId("search-hint")).toHaveText(hints.noTitleMatch[0].message);  // petunjuk tampil di keadaan kosong
    await expect(app.locator("#panel-pemindai").getByTestId("search-hint")).toHaveText(hints.noTitleMatch[0].message);  // petunjuk tampil di panel
  });

  test('lokasi "any": lowongan di luar Indonesia bertanda "Di luar Indonesia", yang lain tidak', async ({ app, backend }) => {
    backend.state.jobs = dbRows(QA_ORDER);  // kasus: lokasi any menandai lowongan luar Indonesia
    await installSearch(app, searchBody(QA_ORDER, { withEligible: true }));  // isi basis data

    await app.goto("/jobs");
    await app.getByRole("button", { name: "Cari lowongan baru dari banyak situs" }).click();  // buka halaman
    await app.locator("#scanner-keywords").fill("QA intern");  // buka panel
    await app.locator("#scanner-location").fill("any");  // kata kunci
    await app.getByRole("button", { name: "Cari Sekarang" }).click();  // lokasi any

    const list = app.getByRole("list", { name: "Daftar lowongan" });
    await expect(list.getByRole("listitem")).toHaveCount(5);  // daftar kartu
    await expect(list.getByTestId("outside-indonesia-badge")).toHaveCount(1);  // lima kartu
    await expect(list.getByRole("listitem").filter({ hasText: "Software Quality Assurance Engineer" }).getByTestId("outside-indonesia-badge")).toHaveText("Di luar Indonesia");  // satu lencana luar Indonesia
    await expect(list.getByRole("listitem").filter({ hasText: "QA Engineer Intern" }).getByTestId("outside-indonesia-badge")).toHaveCount(0);  // kartu Stripe berlencana
  });  // kartu lain tidak berlencana
});

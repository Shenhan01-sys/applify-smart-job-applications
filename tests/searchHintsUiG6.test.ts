import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeSearchHints, type SearchHint } from "../src/lib/searchHints.ts";
import { jobsEmptyState, scanOutsideIndonesiaUrls, scanResultOrder, scanResultUrls, type JobsEmptyInput } from "../src/lib/jobFilters.ts";
import { sortByMatch, sortByScanOrder } from "../src/lib/matchScore.ts";
import { noResultLocationTip } from "../src/lib/searchLocation.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// UAT-022 (4 Desember 2026): pencarian "QA intern" menampilkan lowongan lain di /jobs. Backend sudah mengurutkan menurut kata
// kunci dan mengirim `hints` bila hasil sedikit; halaman Lowongan dulu mengurutkan ulang menurut skill profil dan membuang hints.
// Pesan di fixture adalah keluaran buildSearchHints backend yang dijalankan sungguhan (bukan ketikan tangan).
const fx = JSON.parse(read("./fixtures/search-hints-backend-g6.json")) as Record<string, SearchHint[]> & { _sumber: unknown };

test("normalizeSearchHints: bentuk hints backend (location_filtered dan keywords_no_title_match) diteruskan apa adanya", () => {
  assert.deepEqual(normalizeSearchHints(fx.defaultLocation), fx.defaultLocation);
  assert.deepEqual(normalizeSearchHints(fx.jakartaLocation), fx.jakartaLocation);
  assert.deepEqual(normalizeSearchHints(fx.remoteLocation), fx.remoteLocation);
  assert.deepEqual(normalizeSearchHints(fx.noTitleMatch), fx.noTitleMatch);
  // Dari jawaban POST /api/automation/search utuh: hints ada di tingkat atas, di samping jobs, results, dan stats.
  const response = { jobs: [], total: 0, results: [], stats: [], hints: fx.defaultLocation, ingest: null };
  assert.equal(normalizeSearchHints(response.hints)[0].code, "location_filtered");
  assert.match(normalizeSearchHints(response.hints)[0].message, /Ketik any di kolom lokasi untuk melihat semuanya\.$/);
});

test("normalizeSearchHints: jawaban lama tanpa hints, bentuk salah, dan entri tanpa pesan menghasilkan daftar kosong atau dilewati", () => {
  for (const raw of [undefined, null, "teks", 5, {}, []]) assert.deepEqual(normalizeSearchHints(raw), []);
  const out = normalizeSearchHints([
    null,
    "teks",
    { code: "location_filtered", message: "   ", count: 2 },
    { code: "location_filtered", count: 2 },
    { code: "keywords_no_title_match", message: " Coba kata jabatan yang lebih umum. ", count: "x", samples: ["a", 3, " "] },
    { code: "kode_baru_di_backend", message: "Pesan dari kode yang belum dikenal tetap tampil.", count: 1 },
  ]);
  assert.deepEqual(out, [
    { code: "keywords_no_title_match", message: "Coba kata jabatan yang lebih umum.", count: 0, samples: ["a"] },
    { code: "kode_baru_di_backend", message: "Pesan dari kode yang belum dikenal tetap tampil.", count: 1 },
  ]);
});

// Hasil "QA intern" menurut urutan backend: kecocokan kata kunci lebih dulu. Dua lowongan pertama memuat QA di judul.
const url = (company: string, id: string) => `https://job-boards.greenhouse.io/${company}/jobs/${id}`;
const backendJobs = [
  { title: "QA Engineer Intern", company: "kredivo", apply_url: `${url("kredivo", "1")}#app`, url: url("kredivo", "1"), location_eligible: true },
  { title: "Software Quality Assurance Engineer", company: "stripe", apply_url: `${url("stripe", "2")}#app`, url: url("stripe", "2"), location_eligible: false },
  { title: "Data Engineer", company: "gojek", apply_url: `${url("gojek", "3")}#app`, url: url("gojek", "3"), location_eligible: true },
  { title: "Backend Engineer", company: "tokopedia", url: url("tokopedia", "4"), location_eligible: null },
  { title: "Judul tanpa alamat", company: "x" },
];

test("scanResultOrder: posisi mengikuti urutan jawaban backend, kedua alamat tiap lowongan memakai posisi yang sama", () => {
  const order = scanResultOrder(backendJobs);
  assert.equal(order.get(backendJobs[0].apply_url!), 0);
  assert.equal(order.get(backendJobs[0].url), 0);
  assert.equal(order.get(backendJobs[1].url), 1);
  assert.equal(order.get(backendJobs[2].url), 2);
  assert.equal(order.get(backendJobs[3].url), 3, "tanpa apply_url: alamat url saja");
  assert.equal(order.size, 7, "lowongan tanpa alamat tidak masuk peta");
  // Alamat yang muncul dua kali: posisi terkecil (paling atas) menang.
  const twice = scanResultOrder([{ url: "https://a.example/1" }, { url: "https://a.example/2" }, { url: "https://a.example/1" }]);
  assert.equal(twice.get("https://a.example/1"), 0);
  // Bukan http(s) diabaikan, sama seperti scanResultUrls.
  assert.equal(scanResultOrder([{ url: "javascript:alert(1)" }, { apply_url: 7 }]).size, 0);
  assert.deepEqual(scanResultOrder([]), new Map());
});

test("scanResultUrls dari daftar berurutan: batas SCAN_URL_MAX memotong lowongan paling bawah, bukan sumber paling belakang", () => {
  const jobs = Array.from({ length: 130 }, (_, i) => ({ apply_url: `https://x.example/a/${i}`, url: `https://x.example/u/${i}` }));
  const urls = scanResultUrls([{ jobs }]);
  assert.equal(urls.length, 200);
  // Alamat yang disimpan backend untuk semua 130 lowongan didahulukan, jadi 70 alamat cadangan paling atas yang ikut.
  assert.ok(urls.includes("https://x.example/a/129"));
  assert.ok(urls.includes("https://x.example/u/69"));
  assert.ok(!urls.includes("https://x.example/u/70"));
});

test("scanOutsideIndonesiaUrls: hanya location_eligible === false (bukan null atau true)", () => {
  const out = scanOutsideIndonesiaUrls(backendJobs);
  assert.deepEqual([...out].sort(), [backendJobs[1].apply_url, backendJobs[1].url].sort());
});

// Lowongan yang termuat dari database tidak berurutan seperti jawaban backend (kueri .in() per potongan alamat).
const loaded = [
  { id: "data", title: "Data Engineer", external_url: backendJobs[2].apply_url ?? backendJobs[2].url, skill: 90 },
  { id: "backend", title: "Backend Engineer", external_url: backendJobs[3].url, skill: 95 },
  { id: "sqa", title: "Software Quality Assurance Engineer", external_url: backendJobs[1].apply_url, skill: 20 },
  { id: "qa", title: "QA Engineer Intern", external_url: backendJobs[0].apply_url, skill: null as number | null },
  { id: "lama", title: "Lowongan lama di luar jawaban", external_url: "https://old.example/1", skill: 50 },
];

test("UAT-022: sortByMatch lama menaruh lowongan QA di bawah (skor skill kosong); sortByScanOrder mengikuti backend", () => {
  const bySkill = sortByMatch(loaded, (j) => j.skill).map((j) => j.id);
  assert.deepEqual(bySkill, ["backend", "data", "lama", "sqa", "qa"], "perilaku lama: QA intern paling bawah");
  const order = scanResultOrder(backendJobs);
  const byBackend = sortByScanOrder(loaded, (j) => order.get(j.external_url ?? ""), (j) => j.skill).map((j) => j.id);
  assert.deepEqual(byBackend, ["qa", "sqa", "data", "backend", "lama"], "urutan backend, yang tak ada di jawaban di belakang");
});

test("sortByScanOrder: yang tak punya posisi diurutkan seperti biasa (skor skill), posisi sama menjaga urutan masuk", () => {
  const rows = [
    { id: "a", pos: undefined, s: 10 },
    { id: "b", pos: 4, s: 0 },
    { id: "c", pos: undefined, s: 80 },
    { id: "d", pos: 4, s: 99 },
    { id: "e", pos: 1, s: null as number | null },
  ];
  assert.deepEqual(sortByScanOrder(rows, (r) => r.pos, (r) => r.s).map((r) => r.id), ["e", "b", "d", "c", "a"]);
  assert.deepEqual(sortByScanOrder([], () => undefined, () => null), []);
});

const emptyBase: JobsEmptyInput = {
  scanFoundNothing: true,
  filter: "all",
  searchQuery: "",
  loadedCount: 0,
  savedCount: 0,
  savedLoadFailed: false,
  profileHasSkills: true,
  skillsError: "",
  scoredCount: 0,
  topScore: null,
};

test("jobsEmptyState: pencarian tanpa hasil memakai petunjuk backend dan tidak lagi menyuruh mengosongkan kota", () => {
  const withHint = jobsEmptyState({ ...emptyBase, scanHints: fx.remoteLocation });
  assert.equal(withHint.title, "Pencarian terakhir tidak menemukan lowongan");
  assert.deepEqual(withHint.hints, fx.remoteLocation);
  assert.doesNotMatch(withHint.text, /kosongkan kota/);
  assert.match(withHint.text, /Tampilkan semua lowongan/);
  assert.equal(withHint.action, null);
});

test("jobsEmptyState: tanpa petunjuk teks lama dipakai persis dan kunci hints tidak ada", () => {
  const legacy = {
    title: "Pencarian terakhir tidak menemukan lowongan",
    text: `Coba kata kunci lain, ubah atau kosongkan kota, atau pilih lebih banyak situs lowongan. Pilih "Tampilkan semua lowongan" untuk kembali ke daftar biasa.`,
    action: null,
  };
  assert.deepEqual(jobsEmptyState(emptyBase), legacy);
  assert.deepEqual(jobsEmptyState({ ...emptyBase, scanHints: [] }), legacy);
  // Petunjuk hanya berlaku untuk pencarian tanpa hasil: bukan saat daftar punya lowongan, atau bukan hasil pencarian.
  assert.equal("hints" in jobsEmptyState({ ...emptyBase, scanFoundNothing: false, scanHints: fx.remoteLocation }), false);
  assert.equal("hints" in jobsEmptyState({ ...emptyBase, loadedCount: 3, scanHints: fx.remoteLocation }), false);
});

test("saran lokasi bawaan (noResultLocationTip) tetap ada sebagai cadangan dan tidak ikut saat backend mengirim petunjuk", () => {
  assert.match(noResultLocationTip("Remote", ""), /dibatasi ke lokasi: Remote/);
  const scanner = read("../src/components/AIJobScanner.tsx");
  assert.match(scanner, /\(searchHints\.length > 0 \? '' : noResultLocationTip\(loc, savedLocation\)\)/);
});

test("useJobSearch.searchJobs meneruskan hints dan daftar lowongan berurutan, juga pada jawaban gagal dan dibatalkan", () => {
  const hook = read("../src/hooks/useAutomation.ts");
  assert.match(hook, /import \{ normalizeSearchHints, type SearchHint \} from '@\/lib\/searchHints'/);
  assert.match(hook, /const hints = normalizeSearchHints\(data\?\.hints\)/);
  // UAT-063 (4 Des 2026): return jawaban sukses kini berakhir `stats: sourceStats, query }`; `query` dites di tests/scanKeywordsUat063.test.ts.
  assert.match(hook, /return \{ groups, jobs: jobs\.length > 0 \? jobs : groups\.flatMap\(\(g\) => g\.jobs\), hints, total, stats: sourceStats(?:, query)? \}/);
  assert.equal((hook.match(/jobs: \[\], hints: \[\]/g) ?? []).length, 2, "dibatalkan dan gagal");
});

test("AIJobScanner: hints dikosongkan saat mulai, ditampilkan dengan data-testid search-hint, dan dibawa ke halaman Lowongan", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");
  assert.match(scanner, /setStages\(\[\]\)\s*\n\s*setHints\(\[\]\)/);
  assert.match(scanner, /const \{ groups: searchResults, jobs: orderedJobs, hints: searchHints, total, stats, failed \} = searched\s*\n\s*setHints\(searchHints\)/);
  assert.match(scanner, /hints\.map\(\(hint, i\) => \(\s*<p key=\{`\$\{hint\.code\}-\$\{i\}`\} data-testid="search-hint"[\s\S]{0,80}\{hint\.message\}/);
  assert.match(scanner, /onComplete\(\{\s*urls: scanResultUrls\(\[\{ jobs: orderedJobs \}\]\),\s*total,\s*order: scanResultOrder\(orderedJobs\),\s*outsideUrls: scanOutsideIndonesiaUrls\(orderedJobs\),\s*hints: searchHints,\s*\}\)/);
});

test("Lowongan: kartu hasil pencarian mengikuti urutan backend, daftar biasa tetap sortByMatch, dan petunjuk tampil di keadaan kosong", () => {
  const jobs = read("../src/routes/jobs.tsx");
  assert.match(jobs, /const scanOrder = scanResult\?\.order;\s*\n\s*const shownJobs =\s*\n\s*scanOrder && scanOrder\.size > 0\s*\n\s*\? sortByScanOrder\(filteredJobs, \(job\) => scanOrder\.get\(String\(job\.external_url \?\? ""\)\), orderScoreOf\)\s*\n\s*: sortByMatch\(filteredJobs, orderScoreOf\);/);
  assert.match(jobs, /scanHints: scanResult\?\.hints,/);
  assert.match(jobs, /emptyState\.hints && emptyState\.hints\.length > 0 && \([\s\S]{0,400}data-testid="search-hint"[\s\S]{0,120}\{hint\.message\}/);
  assert.match(jobs, /outsideIndonesia=\{Boolean\(scanResult\?\.outsideUrls\?\.has\(String\(job\.external_url \?\? ""\)\)\)\}/);
  const card = read("../src/components/JobCard.tsx");
  assert.match(card, /\{outsideIndonesia && \(\s*<span data-testid="outside-indonesia-badge"[\s\S]{0,200}Di luar Indonesia/);
});

test("jawaban lengkap backend (fixture) cocok dengan tipe yang dibaca klien: kode dan pesan Indonesia siap tampil", () => {
  for (const key of ["defaultLocation", "jakartaLocation", "remoteLocation", "noTitleMatch"]) {
    for (const hint of fx[key]) {
      assert.ok(["location_filtered", "keywords_no_title_match"].includes(hint.code), key);
      assert.ok(hint.message.length > 20 && /[.]$/.test(hint.message), `${key}: kalimat utuh`);
    }
  }
});

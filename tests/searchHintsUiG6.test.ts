// Menguji petunjuk pencarian dari backend dan urutan hasil pemindaian di halaman Lowongan: searchHints.ts, jobFilters.ts (urutan, URL, keadaan kosong), matchScore.ts (sortByScanOrder),
// searchLocation.ts, plus teks useAutomation.ts, AIJobScanner.tsx, jobs.tsx, JobCard.tsx dan fixture JSON dari jawaban backend asli. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit dengan fixture JSON respons API + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { normalizeSearchHints, type SearchHint } from "../src/lib/searchHints.ts";  // normalisasi petunjuk dan tipe
import { jobsEmptyState, scanOutsideIndonesiaUrls, scanResultOrder, scanResultUrls, type JobsEmptyInput } from "../src/lib/jobFilters.ts";  // keadaan kosong, URL luar Indonesia, urutan hasil
import { sortByMatch, sortByScanOrder } from "../src/lib/matchScore.ts";  // pengurut skill dan pengurut urutan pemindaian
import { noResultLocationTip } from "../src/lib/searchLocation.ts";  // tip lokasi saat hasil kosong

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// UAT-022 (4 Desember 2026): pencarian "QA intern" menampilkan lowongan lain di /jobs. Backend sudah mengurutkan menurut kata
// kunci dan mengirim `hints` bila hasil sedikit; halaman Lowongan dulu mengurutkan ulang menurut skill profil dan membuang hints.
// Pesan di fixture adalah keluaran buildSearchHints backend yang dijalankan sungguhan (bukan ketikan tangan).
const fx = JSON.parse(read("./fixtures/search-hints-backend-g6.json")) as Record<string, SearchHint[]> & { _sumber: unknown };  // fixture keluaran backend yang dijalankan sungguhan

// Bentuk hints backend (location_filtered dan keywords_no_title_match) dibaca apa adanya.
test("normalizeSearchHints: bentuk hints backend (location_filtered dan keywords_no_title_match) diteruskan apa adanya", () => {
  assert.deepEqual(normalizeSearchHints(fx.defaultLocation), fx.defaultLocation);  // lokasi bawaan
  assert.deepEqual(normalizeSearchHints(fx.jakartaLocation), fx.jakartaLocation);  // lokasi Jakarta
  assert.deepEqual(normalizeSearchHints(fx.remoteLocation), fx.remoteLocation);  // lokasi remote
  assert.deepEqual(normalizeSearchHints(fx.noTitleMatch), fx.noTitleMatch);  // tanpa kecocokan judul
  // Dari jawaban POST /api/automation/search utuh: hints ada di tingkat atas, di samping jobs, results, dan stats.
  const response = { jobs: [], total: 0, results: [], stats: [], hints: fx.defaultLocation, ingest: null };  // dari jawaban POST utuh
  assert.equal(normalizeSearchHints(response.hints)[0].code, "location_filtered");  // petunjuk pertama
  assert.match(normalizeSearchHints(response.hints)[0].message, /Ketik any di kolom lokasi untuk melihat semuanya\.$/);  // pesan menyuruh ketik any
});

// Jawaban lama tanpa hints, bentuk salah, dan entri tanpa pesan dibuang.
test("normalizeSearchHints: jawaban lama tanpa hints, bentuk salah, dan entri tanpa pesan menghasilkan daftar kosong atau dilewati", () => {
  for (const raw of [undefined, null, "teks", 5, {}, []]) assert.deepEqual(normalizeSearchHints(raw), []);  // semua nilai salah: kosong
  const out = normalizeSearchHints([  // campuran entri
    null,
    "teks",
    { code: "location_filtered", message: "   ", count: 2 },
    { code: "location_filtered", count: 2 },
    { code: "keywords_no_title_match", message: " Coba kata jabatan yang lebih umum. ", count: "x", samples: ["a", 3, " "] },
    { code: "kode_baru_di_backend", message: "Pesan dari kode yang belum dikenal tetap tampil.", count: 1 },
  ]);
  assert.deepEqual(out, [  // hanya entri valid tersisa
    { code: "keywords_no_title_match", message: "Coba kata jabatan yang lebih umum.", count: 0, samples: ["a"] },
    { code: "kode_baru_di_backend", message: "Pesan dari kode yang belum dikenal tetap tampil.", count: 1 },
  ]);
});

// Hasil QA intern menurut urutan backend: kecocokan kata kunci lebih dulu.
// Hasil "QA intern" menurut urutan backend: kecocokan kata kunci lebih dulu. Dua lowongan pertama memuat QA di judul.
const url = (company: string, id: string) => `https://job-boards.greenhouse.io/${company}/jobs/${id}`;  // helper alamat Greenhouse
const backendJobs = [  // daftar lowongan dari backend
  { title: "QA Engineer Intern", company: "kredivo", apply_url: `${url("kredivo", "1")}#app`, url: url("kredivo", "1"), location_eligible: true },
  { title: "Software Quality Assurance Engineer", company: "stripe", apply_url: `${url("stripe", "2")}#app`, url: url("stripe", "2"), location_eligible: false },
  { title: "Data Engineer", company: "gojek", apply_url: `${url("gojek", "3")}#app`, url: url("gojek", "3"), location_eligible: true },
  { title: "Backend Engineer", company: "tokopedia", url: url("tokopedia", "4"), location_eligible: null },
  { title: "Judul tanpa alamat", company: "x" },
];

// Urutan posisi mengikuti jawaban backend; kedua alamat tiap lowongan dipetakan.
test("scanResultOrder: posisi mengikuti urutan jawaban backend, kedua alamat tiap lowongan memakai posisi yang sama", () => {
  const order = scanResultOrder(backendJobs);  // peta posisi
  assert.equal(order.get(backendJobs[0].apply_url!), 0);  // apply_url posisi 0
  assert.equal(order.get(backendJobs[0].url), 0);  // url posisi 0
  assert.equal(order.get(backendJobs[1].url), 1);  // lowongan kedua posisi 1
  assert.equal(order.get(backendJobs[2].url), 2);  // ketiga posisi 2
  assert.equal(order.get(backendJobs[3].url), 3, "tanpa apply_url: alamat url saja");  // tanpa apply_url: pakai url
  assert.equal(order.size, 7, "lowongan tanpa alamat tidak masuk peta");  // lowongan tanpa alamat tidak masuk
  // Alamat yang muncul dua kali: posisi terkecil (paling atas) menang.
  const twice = scanResultOrder([{ url: "https://a.example/1" }, { url: "https://a.example/2" }, { url: "https://a.example/1" }]);  // alamat dua kali: posisi terkecil menang
  assert.equal(twice.get("https://a.example/1"), 0);  // posisi 0
  // Bukan http(s) diabaikan, sama seperti scanResultUrls.
  assert.equal(scanResultOrder([{ url: "javascript:alert(1)" }, { apply_url: 7 }]).size, 0);  // bukan http dan https diabaikan
  assert.deepEqual(scanResultOrder([]), new Map());  // daftar kosong: peta kosong
});

// Daftar URL dari daftar berurutan: batas SCAN_URL_MAX memotong lowongan paling akhir.
test("scanResultUrls dari daftar berurutan: batas SCAN_URL_MAX memotong lowongan paling bawah, bukan sumber paling belakang", () => {
  const jobs = Array.from({ length: 130 }, (_, i) => ({ apply_url: `https://x.example/a/${i}`, url: `https://x.example/u/${i}` }));  // 130 lowongan
  const urls = scanResultUrls([{ jobs }]);  // kumpulkan
  assert.equal(urls.length, 200);  // batas 200
  // Alamat yang disimpan backend untuk semua 130 lowongan didahulukan, jadi 70 alamat cadangan paling atas yang ikut.
  assert.ok(urls.includes("https://x.example/a/129"));  // alamat backend didahulukan
  assert.ok(urls.includes("https://x.example/u/69"));  // lowongan ke-130 ada
  assert.ok(!urls.includes("https://x.example/u/70"));  // cadangan ke-70 ada
});  // cadangan ke-71 terpotong

test("scanOutsideIndonesiaUrls: hanya location_eligible === false (bukan null atau true)", () => {
  // Hanya location_eligible false yang ditandai luar Indonesia.
  const out = scanOutsideIndonesiaUrls(backendJobs);
  assert.deepEqual([...out].sort(), [backendJobs[1].apply_url, backendJobs[1].url].sort());  // dua alamat lowongan kedua
});

// Lowongan yang termuat dari database tidak berurutan seperti jawaban backend (kueri .in() per potongan alamat).
const loaded = [  // data termuat dari basis data (urutan acak)
  { id: "data", title: "Data Engineer", external_url: backendJobs[2].apply_url ?? backendJobs[2].url, skill: 90 },
  { id: "backend", title: "Backend Engineer", external_url: backendJobs[3].url, skill: 95 },
  { id: "sqa", title: "Software Quality Assurance Engineer", external_url: backendJobs[1].apply_url, skill: 20 },
  { id: "qa", title: "QA Engineer Intern", external_url: backendJobs[0].apply_url, skill: null as number | null },
  { id: "lama", title: "Lowongan lama di luar jawaban", external_url: "https://old.example/1", skill: 50 },
];

// Pengurut lama menaruh lowongan QA di bawah; pengurut urutan backend menaruhnya di atas.
test("UAT-022: sortByMatch lama menaruh lowongan QA di bawah (skor skill kosong); sortByScanOrder mengikuti backend", () => {
  const bySkill = sortByMatch(loaded, (j) => j.skill).map((j) => j.id);  // urut menurut skill
  assert.deepEqual(bySkill, ["backend", "data", "lama", "sqa", "qa"], "perilaku lama: QA intern paling bawah");  // urutan lama
  const order = scanResultOrder(backendJobs);  // peta posisi
  const byBackend = sortByScanOrder(loaded, (j) => order.get(j.external_url ?? ""), (j) => j.skill).map((j) => j.id);  // urut menurut backend
  assert.deepEqual(byBackend, ["qa", "sqa", "data", "backend", "lama"], "urutan backend, yang tak ada di jawaban di belakang");  // urutan baru
});

// Yang tak punya posisi diurutkan seperti biasa (skor skill), yang berposisi sama dibedakan skor.
test("sortByScanOrder: yang tak punya posisi diurutkan seperti biasa (skor skill), posisi sama menjaga urutan masuk", () => {
  const rows = [  // data contoh
    { id: "a", pos: undefined, s: 10 },
    { id: "b", pos: 4, s: 0 },
    { id: "c", pos: undefined, s: 80 },
    { id: "d", pos: 4, s: 99 },
    { id: "e", pos: 1, s: null as number | null },
  ];
  assert.deepEqual(sortByScanOrder(rows, (r) => r.pos, (r) => r.s).map((r) => r.id), ["e", "b", "d", "c", "a"]);  // hasil urutan
  assert.deepEqual(sortByScanOrder([], () => undefined, () => null), []);  // daftar kosong
});

const emptyBase: JobsEmptyInput = {  // dasar keadaan kosong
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

// Keadaan kosong: pencarian tanpa hasil memakai petunjuk backend dan tidak menyuruh mengosongkan kota.
test("jobsEmptyState: pencarian tanpa hasil memakai petunjuk backend dan tidak lagi menyuruh mengosongkan kota", () => {
  const withHint = jobsEmptyState({ ...emptyBase, scanHints: fx.remoteLocation });  // dengan petunjuk
  assert.equal(withHint.title, "Pencarian terakhir tidak menemukan lowongan");  // judul
  assert.deepEqual(withHint.hints, fx.remoteLocation);  // petunjuk terbawa
  assert.doesNotMatch(withHint.text, /kosongkan kota/);  // tanpa saran lama
  assert.match(withHint.text, /Tampilkan semua lowongan/);  // menyebut tampilkan semua
  assert.equal(withHint.action, null);  // tanpa tombol aksi
});

// Tanpa petunjuk, teks lama dipakai persis dan kunci hints tidak muncul.
test("jobsEmptyState: tanpa petunjuk teks lama dipakai persis dan kunci hints tidak ada", () => {
  const legacy = {  // bentuk lama
    title: "Pencarian terakhir tidak menemukan lowongan",
    text: `Coba kata kunci lain, ubah atau kosongkan kota, atau pilih lebih banyak situs lowongan. Pilih "Tampilkan semua lowongan" untuk kembali ke daftar biasa.`,
    action: null,
  };
  assert.deepEqual(jobsEmptyState(emptyBase), legacy);  // tanpa petunjuk
  assert.deepEqual(jobsEmptyState({ ...emptyBase, scanHints: [] }), legacy);  // petunjuk kosong
  // Petunjuk hanya berlaku untuk pencarian tanpa hasil: bukan saat daftar punya lowongan, atau bukan hasil pencarian.
  assert.equal("hints" in jobsEmptyState({ ...emptyBase, scanFoundNothing: false, scanHints: fx.remoteLocation }), false);  // hints tidak ada bila daftar punya isi
  assert.equal("hints" in jobsEmptyState({ ...emptyBase, loadedCount: 3, scanHints: fx.remoteLocation }), false);
});

// Saran lokasi bawaan tetap ada sebagai cadangan dan hanya dipakai bila backend tak mengirim petunjuk.
test("saran lokasi bawaan (noResultLocationTip) tetap ada sebagai cadangan dan tidak ikut saat backend mengirim petunjuk", () => {
  assert.match(noResultLocationTip("Remote", ""), /dibatasi ke lokasi: Remote/);  // tip lokasi
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(scanner, /\(searchHints\.length > 0 \? '' : noResultLocationTip\(loc, savedLocation\)\)/);  // cadangan hanya tanpa petunjuk
});

// Hook pencarian meneruskan hints dan daftar lowongan berurutan; jawaban gagal membawa daftar kosong.
test("useJobSearch.searchJobs meneruskan hints dan daftar lowongan berurutan, juga pada jawaban gagal dan dibatalkan", () => {
  const hook = read("../src/hooks/useAutomation.ts");  // baca hook
  assert.match(hook, /import \{ normalizeSearchHints, type SearchHint \} from '@\/lib\/searchHints'/);  // impor normalisasi
  assert.match(hook, /const hints = normalizeSearchHints\(data\?\.hints\)/);  // hints dinormalkan
  // UAT-063 (4 Des 2026): return jawaban sukses kini berakhir `stats: sourceStats, query }`; `query` dites di tests/scanKeywordsUat063.test.ts.
  assert.match(hook, /return \{ groups, jobs: jobs\.length > 0 \? jobs : groups\.flatMap\(\(g\) => g\.jobs\), hints, total, stats: sourceStats(?:, query)? \}/);  // hasil memuat hints dan jobs
  assert.equal((hook.match(/jobs: \[\], hints: \[\]/g) ?? []).length, 2, "dibatalkan dan gagal");  // dua jalur gagal
});

// Pemindai: hints dikosongkan saat mulai, ditampilkan dengan data-testid, dan diteruskan ke halaman.
test("AIJobScanner: hints dikosongkan saat mulai, ditampilkan dengan data-testid search-hint, dan dibawa ke halaman Lowongan", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(scanner, /setStages\(\[\]\)\s*\n\s*setHints\(\[\]\)/);  // dikosongkan saat mulai
  assert.match(scanner, /const \{ groups: searchResults, jobs: orderedJobs, hints: searchHints, total, stats, failed \} = searched\s*\n\s*setHints\(searchHints\)/);  // jawaban memuat petunjuk
  assert.match(scanner, /hints\.map\(\(hint, i\) => \(\s*<p key=\{`\$\{hint\.code\}-\$\{i\}`\} data-testid="search-hint"[\s\S]{0,80}\{hint\.message\}/);  // petunjuk dirender
  assert.match(scanner, /onComplete\(\{\s*urls: scanResultUrls\(\[\{ jobs: orderedJobs \}\]\),\s*total,\s*order: scanResultOrder\(orderedJobs\),\s*outsideUrls: scanOutsideIndonesiaUrls\(orderedJobs\),\s*hints: searchHints,\s*\}\)/);  // callback membawa petunjuk
});

// Lowongan: kartu hasil pencarian mengikuti urutan backend; daftar biasa tetap.
test("Lowongan: kartu hasil pencarian mengikuti urutan backend, daftar biasa tetap sortByMatch, dan petunjuk tampil di keadaan kosong", () => {
  const jobs = read("../src/routes/jobs.tsx");  // baca source halaman
  assert.match(jobs, /const scanOrder = scanResult\?\.order;\s*\n\s*const shownJobs =\s*\n\s*scanOrder && scanOrder\.size > 0\s*\n\s*\? sortByScanOrder\(filteredJobs, \(job\) => scanOrder\.get\(String\(job\.external_url \?\? ""\)\), orderScoreOf\)\s*\n\s*: sortByMatch\(filteredJobs, orderScoreOf\);/);  // urutan dari hasil pemindaian
  assert.match(jobs, /scanHints: scanResult\?\.hints,/);  // petunjuk diteruskan
  assert.match(jobs, /emptyState\.hints && emptyState\.hints\.length > 0 && \([\s\S]{0,400}data-testid="search-hint"[\s\S]{0,120}\{hint\.message\}/);  // petunjuk dirender di keadaan kosong
  assert.match(jobs, /outsideIndonesia=\{Boolean\(scanResult\?\.outsideUrls\?\.has\(String\(job\.external_url \?\? ""\)\)\)\}/);  // tanda luar Indonesia
  const card = read("../src/components/JobCard.tsx");  // baca source kartu
  assert.match(card, /\{outsideIndonesia && \(\s*<span data-testid="outside-indonesia-badge"[\s\S]{0,200}Di luar Indonesia/);  // lencana luar Indonesia
});

// Jawaban lengkap backend (fixture) cocok dengan tipe yang dibaca klien.
test("jawaban lengkap backend (fixture) cocok dengan tipe yang dibaca klien: kode dan pesan Indonesia siap tampil", () => {
  for (const key of ["defaultLocation", "jakartaLocation", "remoteLocation", "noTitleMatch"]) {  // tiap kunci fixture
    for (const hint of fx[key]) {  // tiap petunjuk
      assert.ok(["location_filtered", "keywords_no_title_match"].includes(hint.code), key);  // kode dikenal
      assert.ok(hint.message.length > 20 && /[.]$/.test(hint.message), `${key}: kalimat utuh`);  // pesan cukup panjang dan berakhir titik
    }
  }
});

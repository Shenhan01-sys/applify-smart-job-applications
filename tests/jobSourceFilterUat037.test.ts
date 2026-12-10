// Menguji penyaring "Situs" pada daftar Lowongan di src/lib/jobFilters.ts (pilihan sumber, jumlah, filter, teks kosong) dan platformLabel di platforms.ts,
// plus teks jobs.tsx. Jenis: unit dengan data buatan + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk scope query where platform_source + groupBy count.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // konstanta, daftar sumber, pencocok, teks kosong, penyaring tampil
  SOURCE_FILTER_ALL,
  SUPPORTED_PORTAL_SOURCES,
  jobSourceOptions,
  matchesSourceFilter,
  sourceFilterEmptyState,
  visibleJobs,
} from "../src/lib/jobFilters.ts";
import { platformLabel } from "../src/lib/platforms.ts";  // label sumber yang sama dengan kartu

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// UAT-037 (4 Desember 2026): daftar /jobs berisi sekitar 200 kartu tanpa penyaring situs sumber. Pengguna harus menggulir dan
// membaca label "Sumber" tiap kartu. Penyaring Situs mencantumkan hanya sumber yang ada di data yang termuat, dengan jumlahnya.

// Sebaran sumber lowongan yang boleh tampil di /jobs, dari baris production (SELECT jobs.platform_source, 4 Desember 2026):
// dealls 1171, greenhouse 443, workable 316, smartrecruiters 252, ashby 251, lever 158, off_portal_caption 65, manatal 39,
// breezy 15, teamtailor 5. Di sini versi kecil dengan perbandingan serupa.
const row = (platform_source: unknown, n: number) => ({ id: `${String(platform_source)}-${n}`, platform_source });  // helper: baris lowongan dengan sumber dan nomor
const LOADED = [  // data contoh: 5 Dealls, 3 Greenhouse, 2 Lever, 1 Teamtailor, 1 Caption
  ...Array.from({ length: 5 }, (_, n) => row("dealls", n)),
  ...Array.from({ length: 3 }, (_, n) => row("greenhouse", n)),
  ...Array.from({ length: 2 }, (_, n) => row("lever", n)),
  row("teamtailor", 0),
  row("off_portal_caption", 0),
];

// Pilihan hanya sumber yang ada di data, dengan jumlah, terbanyak dulu, label sama dengan kartu.
test("jobSourceOptions: hanya sumber yang ada di data, dengan jumlah, terbanyak dulu, label sama dengan kartu", () => {
  const options = jobSourceOptions(LOADED);  // hitung pilihan sumber
  assert.deepEqual(  // bentuk: sumber, label, jumlah
    options.map((o) => [o.source, o.label, o.count]),
    [
      ["dealls", "Dealls", 5],  // Dealls 5
      ["greenhouse", "Greenhouse", 3],  // Greenhouse 3
      ["lever", "Lever", 2],  // Lever 2
      ["off_portal_caption", "Caption Pribadi", 1],  // Caption Pribadi 1
      ["teamtailor", "Teamtailor", 1],  // Teamtailor 1
    ],
  );
  // Sumber yang tidak ada di data (Ashby, Workable, ...) tidak punya pilihan.
  assert.equal(options.some((o) => o.source === "ashby"), false);  // sumber yang tidak ada tidak punya pilihan
  // Label pilihan sama persis dengan label "Sumber" di kartu.
  for (const o of options) assert.equal(o.label, platformLabel(o.source));  // label sama dengan label di kartu
  assert.equal(options.reduce((sum, o) => sum + o.count, 0), LOADED.length);  // jumlah semua = jumlah data
});

// Nama sama jumlah sama diurutkan menurut nama; huruf besar dan spasi disatukan.
test("jobSourceOptions: nama sama jumlah sama diurutkan menurut nama; huruf besar dan spasi disatukan; tanpa sumber diabaikan", () => {
  const options = jobSourceOptions([row("Lever ", 1), row("lever", 2), row("ashby", 1), row("ASHBY", 2), row("", 1), row(null, 1), row(undefined, 1), row(42, 1)]);  // sumber kembar dengan variasi tulisan
  assert.deepEqual(  // hasil dikelompokkan
    options.map((o) => [o.source, o.count]),
    [
      ["ashby", 2],  // ashby dua
      ["lever", 2],  // lever dua
    ],
  );
  assert.deepEqual(jobSourceOptions([]), []);  // data kosong: tanpa pilihan
});

// Sumber terpilih yang hilang dari data tetap ada dengan jumlah 0, supaya bisa dilepas.
test("jobSourceOptions: sumber terpilih yang hilang dari data tetap ada dengan jumlah 0, supaya bisa dilepas", () => {
  const options = jobSourceOptions([row("dealls", 1)], "lever");  // lever dipilih, tidak ada di data
  assert.deepEqual(
    options.map((o) => [o.source, o.count]),
    [
      ["dealls", 1],  // dealls 1
      ["lever", 0],  // lever 0
    ],
  );
  // "Semua situs" tidak menambah pilihan.
  assert.deepEqual(jobSourceOptions([row("dealls", 1)], SOURCE_FILTER_ALL).map((o) => o.source), ["dealls"]);  // Semua situs tidak menambah pilihan
});

// Pencocok: semua meloloskan semuanya; sumber tertentu hanya yang sama.
test("matchesSourceFilter: semua meloloskan semuanya, sumber tertentu hanya yang sama", () => {
  assert.equal(matchesSourceFilter(row("lever", 1), SOURCE_FILTER_ALL), true);  // semua: lolos
  assert.equal(matchesSourceFilter(row(null, 1), SOURCE_FILTER_ALL), true);  // semua: lolos walau tanpa sumber
  assert.equal(matchesSourceFilter(row("lever", 1), "lever"), true);  // sumber sama: lolos
  assert.equal(matchesSourceFilter(row("Lever ", 1), "lever"), true);  // spasi dan huruf besar disatukan
  assert.equal(matchesSourceFilter(row("ashby", 1), "lever"), false);  // sumber lain: tidak
  assert.equal(matchesSourceFilter(row(null, 1), "lever"), false);  // tanpa sumber saat memilih: tidak
  assert.deepEqual(LOADED.filter((j) => matchesSourceFilter(j, "greenhouse")).map((j) => j.id), ["greenhouse-0", "greenhouse-1", "greenhouse-2"]);  // saring greenhouse dari data contoh
});

// Pilihan Situs mengikuti sumber yang boleh tampil di Lowongan.
test("pilihan Situs mengikuti sumber yang boleh tampil di /jobs (setiap portal yang didukung punya label)", () => {
  for (const source of SUPPORTED_PORTAL_SOURCES) assert.notEqual(platformLabel(source), source, `${source} belum punya nama tampilan`);  // tiap portal didukung punya label ramah
  // Baris uji e2e tidak ikut dihitung karena visibleJobs membuangnya sebelum pilihan dibentuk.
  const pool = visibleJobs([  // data campuran
    { status: "active", platform_source: "e2e-mock", external_url: "https://example.com/a" },
    { status: "active", platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" },
    { status: "active", platform_source: "jobstreet", external_url: "https://id.jobstreet.com/job/1" },
  ]);
  assert.deepEqual(jobSourceOptions(pool).map((o) => o.source), ["greenhouse"]);  // hanya greenhouse
});

// Teks khusus hanya bila penyaring Situs yang mengosongkan daftar.
test("sourceFilterEmptyState: teks khusus hanya bila penyaring Situs yang mengosongkan daftar", () => {
  assert.equal(sourceFilterEmptyState({ source: SOURCE_FILTER_ALL, candidateCount: 10, shownCount: 0 }), null);  // semua situs: tanpa teks khusus
  assert.equal(sourceFilterEmptyState({ source: "lever", candidateCount: 10, shownCount: 4 }), null);  // ada hasil: tanpa teks khusus
  // Daftar sudah kosong sebelum penyaring Situs: itu urusan penyaring lain, teks bawaan yang dipakai.
  assert.equal(sourceFilterEmptyState({ source: "lever", candidateCount: 0, shownCount: 0 }), null);  // sudah kosong sebelum penyaring Situs: tanpa teks khusus
  const empty = sourceFilterEmptyState({ source: "lever", candidateCount: 10, shownCount: 0 });  // penyaring Situs mengosongkan daftar
  assert.ok(empty);  // teks ada
  assert.equal(empty.title, "Belum ada lowongan dari Lever");  // judul menyebut Lever
  assert.match(empty.text, /Dari 10 lowongan yang cocok dengan penyaring dan pencarian lain, tidak ada yang bersumber dari Lever\./);  // penjelasan menyebut jumlah lowongan
  assert.match(empty.text, /Pilih "Semua situs"/);  // anjuran memilih Semua situs
});

// Halaman Lowongan: pilihan Situs berlabel, ada data-testid, digabung dengan penyaring lain.
test("halaman Lowongan: pilihan Situs berlabel, data-testid filter-source, digabung dengan penyaring lain, dan tertanda STATUS", () => {
  const page = read("../src/routes/jobs.tsx");  // baca source halaman
  assert.match(page, /<label htmlFor="filter-source"[^>]*>\s*Situs\s*<\/label>/);  // label Situs terhubung ke pilihan
  assert.match(page, /<select\s+id="filter-source"\s+data-testid="filter-source"/);  // elemen pilihan dengan penanda tes
  assert.match(page, /Semua situs \(\$\{preSourceJobs\.length\}\)/);  // pilihan Semua situs memuat jumlah
  // Penyaring situs berlaku sesudah semua penyaring dan pencarian lain; jumlah pilihan dihitung dari hasil sebelumnya.
  assert.match(page, /const sourceOptions = jobSourceOptions\(preSourceJobs, sourceFilter\);/);  // pilihan dihitung dari daftar sebelum penyaring situs
  assert.match(page, /const filteredJobs = preSourceJobs\.filter\(\(job\) => matchesSourceFilter\(job, sourceFilter\)\);/);  // daftar akhir disaring pencocok
  // Setiap blok yang diubah ditandai (impor tidak perlu): state, penyaringan, teks kosong, tampilan.
  // Penanda boleh berstatus DIPERBAIKI atau SELESAI (dinaikkan sesudah E2E 4 Des 2026).
  assert.equal((page.match(/STATUS UAT-037: (?:DIPERBAIKI 2026-12-04|SELESAI) \| unit\+integrasi LOLOS/g) ?? []).length, 4);  // penanda status tetap ada
  // Blok beku sebelumnya (UAT-023 dan dua blok UAT-022) tetap utuh; sesudah E2E 4 Des 2026, BL-005 dan UAT-037 ikut BEKU.
  assert.ok((page.match(/BEKU: jangan ubah/g) ?? []).length >= 3);  // blok beku tetap utuh
});

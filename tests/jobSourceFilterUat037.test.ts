import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SOURCE_FILTER_ALL,
  SUPPORTED_PORTAL_SOURCES,
  jobSourceOptions,
  matchesSourceFilter,
  sourceFilterEmptyState,
  visibleJobs,
} from "../src/lib/jobFilters.ts";
import { platformLabel } from "../src/lib/platforms.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// UAT-037 (4 Desember 2026): daftar /jobs berisi sekitar 200 kartu tanpa penyaring situs sumber. Pengguna harus menggulir dan
// membaca label "Sumber" tiap kartu. Penyaring Situs mencantumkan hanya sumber yang ada di data yang termuat, dengan jumlahnya.

// Sebaran sumber lowongan yang boleh tampil di /jobs, dari baris production (SELECT jobs.platform_source, 4 Desember 2026):
// dealls 1171, greenhouse 443, workable 316, smartrecruiters 252, ashby 251, lever 158, off_portal_caption 65, manatal 39,
// breezy 15, teamtailor 5. Di sini versi kecil dengan perbandingan serupa.
const row = (platform_source: unknown, n: number) => ({ id: `${String(platform_source)}-${n}`, platform_source });
const LOADED = [
  ...Array.from({ length: 5 }, (_, n) => row("dealls", n)),
  ...Array.from({ length: 3 }, (_, n) => row("greenhouse", n)),
  ...Array.from({ length: 2 }, (_, n) => row("lever", n)),
  row("teamtailor", 0),
  row("off_portal_caption", 0),
];

test("jobSourceOptions: hanya sumber yang ada di data, dengan jumlah, terbanyak dulu, label sama dengan kartu", () => {
  const options = jobSourceOptions(LOADED);
  assert.deepEqual(
    options.map((o) => [o.source, o.label, o.count]),
    [
      ["dealls", "Dealls", 5],
      ["greenhouse", "Greenhouse", 3],
      ["lever", "Lever", 2],
      ["off_portal_caption", "Caption Pribadi", 1],
      ["teamtailor", "Teamtailor", 1],
    ],
  );
  // Sumber yang tidak ada di data (Ashby, Workable, ...) tidak punya pilihan.
  assert.equal(options.some((o) => o.source === "ashby"), false);
  // Label pilihan sama persis dengan label "Sumber" di kartu.
  for (const o of options) assert.equal(o.label, platformLabel(o.source));
  assert.equal(options.reduce((sum, o) => sum + o.count, 0), LOADED.length);
});

test("jobSourceOptions: nama sama jumlah sama diurutkan menurut nama; huruf besar dan spasi disatukan; tanpa sumber diabaikan", () => {
  const options = jobSourceOptions([row("Lever ", 1), row("lever", 2), row("ashby", 1), row("ASHBY", 2), row("", 1), row(null, 1), row(undefined, 1), row(42, 1)]);
  assert.deepEqual(
    options.map((o) => [o.source, o.count]),
    [
      ["ashby", 2],
      ["lever", 2],
    ],
  );
  assert.deepEqual(jobSourceOptions([]), []);
});

test("jobSourceOptions: sumber terpilih yang hilang dari data tetap ada dengan jumlah 0, supaya bisa dilepas", () => {
  const options = jobSourceOptions([row("dealls", 1)], "lever");
  assert.deepEqual(
    options.map((o) => [o.source, o.count]),
    [
      ["dealls", 1],
      ["lever", 0],
    ],
  );
  // "Semua situs" tidak menambah pilihan.
  assert.deepEqual(jobSourceOptions([row("dealls", 1)], SOURCE_FILTER_ALL).map((o) => o.source), ["dealls"]);
});

test("matchesSourceFilter: semua meloloskan semuanya, sumber tertentu hanya yang sama", () => {
  assert.equal(matchesSourceFilter(row("lever", 1), SOURCE_FILTER_ALL), true);
  assert.equal(matchesSourceFilter(row(null, 1), SOURCE_FILTER_ALL), true);
  assert.equal(matchesSourceFilter(row("lever", 1), "lever"), true);
  assert.equal(matchesSourceFilter(row("Lever ", 1), "lever"), true);
  assert.equal(matchesSourceFilter(row("ashby", 1), "lever"), false);
  assert.equal(matchesSourceFilter(row(null, 1), "lever"), false);
  assert.deepEqual(LOADED.filter((j) => matchesSourceFilter(j, "greenhouse")).map((j) => j.id), ["greenhouse-0", "greenhouse-1", "greenhouse-2"]);
});

test("pilihan Situs mengikuti sumber yang boleh tampil di /jobs (setiap portal yang didukung punya label)", () => {
  for (const source of SUPPORTED_PORTAL_SOURCES) assert.notEqual(platformLabel(source), source, `${source} belum punya nama tampilan`);
  // Baris uji e2e tidak ikut dihitung karena visibleJobs membuangnya sebelum pilihan dibentuk.
  const pool = visibleJobs([
    { status: "active", platform_source: "e2e-mock", external_url: "https://example.com/a" },
    { status: "active", platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" },
    { status: "active", platform_source: "jobstreet", external_url: "https://id.jobstreet.com/job/1" },
  ]);
  assert.deepEqual(jobSourceOptions(pool).map((o) => o.source), ["greenhouse"]);
});

test("sourceFilterEmptyState: teks khusus hanya bila penyaring Situs yang mengosongkan daftar", () => {
  assert.equal(sourceFilterEmptyState({ source: SOURCE_FILTER_ALL, candidateCount: 10, shownCount: 0 }), null);
  assert.equal(sourceFilterEmptyState({ source: "lever", candidateCount: 10, shownCount: 4 }), null);
  // Daftar sudah kosong sebelum penyaring Situs: itu urusan penyaring lain, teks bawaan yang dipakai.
  assert.equal(sourceFilterEmptyState({ source: "lever", candidateCount: 0, shownCount: 0 }), null);
  const empty = sourceFilterEmptyState({ source: "lever", candidateCount: 10, shownCount: 0 });
  assert.ok(empty);
  assert.equal(empty.title, "Belum ada lowongan dari Lever");
  assert.match(empty.text, /Dari 10 lowongan yang cocok dengan penyaring dan pencarian lain, tidak ada yang bersumber dari Lever\./);
  assert.match(empty.text, /Pilih "Semua situs"/);
});

test("halaman Lowongan: pilihan Situs berlabel, data-testid filter-source, digabung dengan penyaring lain, dan tertanda STATUS", () => {
  const page = read("../src/routes/jobs.tsx");
  assert.match(page, /<label htmlFor="filter-source"[^>]*>\s*Situs\s*<\/label>/);
  assert.match(page, /<select\s+id="filter-source"\s+data-testid="filter-source"/);
  assert.match(page, /Semua situs \(\$\{preSourceJobs\.length\}\)/);
  // Penyaring situs berlaku sesudah semua penyaring dan pencarian lain; jumlah pilihan dihitung dari hasil sebelumnya.
  assert.match(page, /const sourceOptions = jobSourceOptions\(preSourceJobs, sourceFilter\);/);
  assert.match(page, /const filteredJobs = preSourceJobs\.filter\(\(job\) => matchesSourceFilter\(job, sourceFilter\)\);/);
  // Setiap blok yang diubah ditandai (impor tidak perlu): state, penyaringan, teks kosong, tampilan.
  // Penanda boleh berstatus DIPERBAIKI atau SELESAI (dinaikkan sesudah E2E 4 Des 2026).
  assert.equal((page.match(/STATUS UAT-037: (?:DIPERBAIKI 2026-12-04|SELESAI) \| unit\+integrasi LOLOS/g) ?? []).length, 4);
  // Blok beku sebelumnya (UAT-023 dan dua blok UAT-022) tetap utuh; sesudah E2E 4 Des 2026, BL-005 dan UAT-037 ikut BEKU.
  assert.ok((page.match(/BEKU: jangan ubah/g) ?? []).length >= 3);
});

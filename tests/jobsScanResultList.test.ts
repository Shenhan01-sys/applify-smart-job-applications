import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scanResultUrls, chunkList, scanResultSubtitle, jobsEmptyState, SCAN_URL_MAX, SCAN_URL_CHUNK } from "../src/lib/jobFilters.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Laporan Hans 2 Desember 2026: pemindai menulis 6 lowongan ditemukan, tetapi kartu di bawahnya
// adalah 200 lowongan terbaru semua pengguna, bukan hasil pencarian itu.

test("scanResultUrls: ambil apply_url dan url http(s) apa adanya, tanpa duplikat", () => {
  const urls = scanResultUrls([
    { jobs: [{ apply_url: "https://boards.greenhouse.io/a/jobs/1#app", url: "https://boards.greenhouse.io/a/jobs/1" }] },
    { jobs: [{ url: "https://dealls.com/loker/x" }, { url: "https://dealls.com/loker/x" }] },
    { jobs: [{ url: "javascript:alert(1)" }, { url: "" }, { apply_url: null }, { url: 42 }] },
    { jobs: null },
  ]);
  // Sejak UAT-059 alamat yang disimpan backend (apply_url || url) didahulukan, alamat cadangan di belakangnya.
  assert.deepEqual(urls, [
    "https://boards.greenhouse.io/a/jobs/1#app",
    "https://dealls.com/loker/x",
    "https://boards.greenhouse.io/a/jobs/1",
  ]);
});

test("scanResultUrls: dibatasi SCAN_URL_MAX", () => {
  const jobs = Array.from({ length: SCAN_URL_MAX + 50 }, (_, i) => ({ url: `https://jobs.example.org/${i}` }));
  assert.equal(scanResultUrls([{ jobs }]).length, SCAN_URL_MAX);
});

test("chunkList: potong per SCAN_URL_CHUNK tanpa kehilangan elemen", () => {
  const list = Array.from({ length: 95 }, (_, i) => i);
  const parts = chunkList(list, SCAN_URL_CHUNK);
  assert.deepEqual(parts.map((p) => p.length), [40, 40, 15]);
  assert.deepEqual(parts.flat(), list);
  assert.deepEqual(chunkList([], 40), []);
});

test("scanResultSubtitle: jujur bila tidak semua hasil tampil", () => {
  assert.equal(scanResultSubtitle(6, 6), "Menampilkan 6 lowongan dari pencarian terakhir.");
  assert.match(scanResultSubtitle(4, 6), /^Menampilkan 4 dari 6 lowongan pencarian terakhir\./);
});

test("Lowongan: daftar sesudah Cari Sekarang hanya memuat hasil pencarian itu, dan bisa kembali ke semua", () => {
  const jobs = read("../src/routes/jobs.tsx");
  assert.match(jobs, /useState<ScanFound \| null>\(null\)/);
  assert.match(jobs, /chunkList\(scanUrls, SCAN_URL_CHUNK\)\.map\(\(urls\) => buildQuery\(\)\.in\("external_url", urls\)/);
  // Mode biasa tetap memakai saringan umur tayang dan batas 200.
  assert.match(jobs, /buildQuery\(\)\.or\(freshJobsFilter\(\)\)\.order\("created_at", \{ ascending: false \}\)\.limit\(JOBS_PAGE_LIMIT\)/);
  assert.match(jobs, /\}, \[searchQuery, activeFilter, scanResult\]\);/);
  assert.match(jobs, /scanTotal: scanResult \? scanResult\.total : null,\s*loadedCount: jobs\.length,\s*shownCount: shownJobs\.length/);
  assert.match(jobs, /onClick=\{\(\) => setScanResult\(null\)\}[\s\S]{0,200}Tampilkan semua lowongan/);
  const scanner = read("../src/components/AIJobScanner.tsx");
  // UAT-022 (4 Des 2026): onComplete kini juga membawa urutan backend, alamat luar Indonesia, dan petunjuk; alamatnya diambil
  // dari daftar berurutan jawaban backend (orderedJobs), bukan per kelompok sumber.
  assert.match(scanner, /onComplete\(\{\s*urls: scanResultUrls\(\[\{ jobs: orderedJobs \}\]\),\s*total,/);
  assert.match(scanner, /Daftar di bawah kini hanya memuat hasil pencarian ini\./);
  assert.doesNotMatch(scanner, /Daftar di bawah sudah diperbarui\./);
});

// UAT-039 (3 Desember 2026): pencarian "Backend" tanpa hasil meninggalkan 6 kartu lama di daftar, karena pemindai berhenti
// sebelum memberi tahu halaman Lowongan, sehingga daftar tidak pernah dikosongkan.

test("UAT-039: pencarian tanpa hasil memberi tahu halaman Lowongan (total 0) dan daftar dikosongkan, bukan dibiarkan", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");
  assert.match(
    scanner,
    // UAT-022: pencarian tanpa hasil ikut membawa petunjuk backend (hints) ke halaman Lowongan.
    /if \(total === 0\) \{[\s\S]{0,700}onComplete\(\{ urls: \[\], total: 0, hints: searchHints \}\)[\s\S]{0,160}return/,
  );
  // Pencarian yang gagal (galat jaringan atau kata kunci kosong) tidak mengosongkan daftar.
  assert.match(scanner, /if \(failed\) \{[\s\S]{0,500}return\s*\}[\s\S]{0,200}if \(total === 0\)/);
  const jobs = read("../src/routes/jobs.tsx");
  assert.match(jobs, /if \(found\.urls\.length > 0 \|\| found\.total === 0\) setScanResult\(found\);/);
  assert.match(jobs, /scanFoundNothing: scanResult\?\.total === 0,/);
  // Daftar kosong dibangun dari URL hasil yang kosong: tidak ada kueri, tidak ada kartu.
  assert.deepEqual(chunkList([], SCAN_URL_CHUNK), []);
});

test("UAT-039: teks subjudul dan keadaan kosong menyebut pencarian terakhir tanpa hasil", () => {
  assert.equal(scanResultSubtitle(0, 0), "Pencarian terakhir tidak menemukan lowongan.");
  assert.equal(scanResultSubtitle(6, 6), "Menampilkan 6 lowongan dari pencarian terakhir."); // jalur biasa tidak berubah
  const base = { filter: "all", searchQuery: "", loadedCount: 0, savedCount: 0, savedLoadFailed: false, profileHasSkills: true, skillsError: "", scoredCount: 0, topScore: null };
  const nothing = jobsEmptyState({ ...base, scanFoundNothing: true });
  assert.equal(nothing.title, "Pencarian terakhir tidak menemukan lowongan");
  assert.match(nothing.text, /Tampilkan semua lowongan/);
  assert.equal(nothing.action, null);
  // Tanpa penanda, keadaan kosong lama tetap sama.
  assert.equal(jobsEmptyState(base).title, "Belum ada lowongan");
  assert.equal(jobsEmptyState({ ...base, scanFoundNothing: false }).title, "Belum ada lowongan");
  // Penanda tidak menyembunyikan daftar yang tidak kosong.
  assert.notEqual(jobsEmptyState({ ...base, scanFoundNothing: true, loadedCount: 3 }).title, "Pencarian terakhir tidak menemukan lowongan");
});

test("backend: external_url yang dicocokkan halaman = apply_url || url hasil pencarian", () => {
  const ingest = read("../../backend/services/job-ingest.service.ts");
  assert.match(ingest, /external_url: job\.apply_url \|\| job\.url \|\| null/);
});

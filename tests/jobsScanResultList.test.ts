import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scanResultUrls, chunkList, scanResultSubtitle, SCAN_URL_MAX, SCAN_URL_CHUNK } from "../src/lib/jobFilters.ts";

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
  assert.deepEqual(urls, [
    "https://boards.greenhouse.io/a/jobs/1#app",
    "https://boards.greenhouse.io/a/jobs/1",
    "https://dealls.com/loker/x",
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
  assert.match(jobs, /scanResultSubtitle\(jobs\.length, scanResult\.total\)/);
  assert.match(jobs, /onClick=\{\(\) => setScanResult\(null\)\}[\s\S]{0,200}Tampilkan semua lowongan/);
  const scanner = read("../src/components/AIJobScanner.tsx");
  assert.match(scanner, /onComplete\(\{ urls: scanResultUrls\(searchResults\), total \}\)/);
  assert.match(scanner, /Daftar di bawah kini hanya memuat hasil pencarian ini\./);
  assert.doesNotMatch(scanner, /Daftar di bawah sudah diperbarui\./);
});

test("backend: external_url yang dicocokkan halaman = apply_url || url hasil pencarian", () => {
  const ingest = read("../../backend/services/job-ingest.service.ts");
  assert.match(ingest, /external_url: job\.apply_url \|\| job\.url \|\| null/);
});

// Menguji src/lib/scanStages.ts (baris kemajuan pemindai lowongan), src/lib/applyChannel.ts (label Eksperimental untuk ATS korporat),
// helpContent.ts, serta teks AIJobScanner.tsx dan routes/jobs.tsx. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk service class + assertStringContainsString untuk file Blade.
import test from "node:test";  // test (impor bawaan)
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca file sebagai teks
import { MAX_SCAN_PROGRESS_LINES, appendScanStage, settleScanStages, type ScanStage } from "../src/lib/scanStages.ts";  // batas baris kemajuan, tambah tahap, selesaikan tahap
import { classifyJobChannel, CORPORATE_COMPLEX_ATS_DOMAINS } from "../src/lib/applyChannel.ts";  // klasifikasi saluran lamaran dan daftar domain ATS korporat
import { HELP_EXTRA_FAQ } from "../src/components/help/helpContent.ts";  // FAQ bantuan tambahan

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Sesudah Selesai, baris kemajuan sementara hilang dan hanya kalimat hasil yang tersisa.
test("E2E 26 Nov pemindai: sesudah Selesai, baris kemajuan 'Menghubungi 9 situs lowongan...' tidak tampil lagi", () => {
  let stages: ScanStage[] = [];  // mulai dari daftar kosong
  stages = appendScanStage(stages, "Menghubungi 9 situs lowongan...", "info");  // tambah tahap pertama
  stages = appendScanStage(stages, "Mencari lowongan...", "info");  // tahap kedua
  stages = appendScanStage(stages, "Menyaring lokasi dan menghapus duplikat dari 4 sumber...", "analysis");  // tahap ketiga
  stages = appendScanStage(stages, "Mengurutkan berdasarkan kecocokan...", "analysis");  // tahap keempat
  assert.equal(stages.length, 4);  // ada empat tahap
  assert.equal(stages[0].message, "Menghubungi 9 situs lowongan...");  // tahap pertama berisi pesan awal

  const done = settleScanStages(stages, "Selesai. 28 lowongan ditemukan dan diurutkan. Daftar di bawah sudah diperbarui.", "success");  // selesaikan dengan pesan sukses
  assert.deepEqual(done, [{ message: "Selesai. 28 lowongan ditemukan dan diurutkan. Daftar di bawah sudah diperbarui.", type: "success" }]);  // hanya satu baris sukses tersisa
  assert.equal(done.some((s) => /Menghubungi/.test(s.message)), false);  // tidak ada sisa baris Menghubungi
});

// Galat per situs tetap tampil di bawah kalimat hasil; hasil galat membuang baris kemajuan.
test("pemindai: galat per situs tetap tampil sesudah selesai, di bawah kalimat hasil; hasil galat membuang baris kemajuan", () => {
  let stages: ScanStage[] = [];  // daftar kosong
  stages = appendScanStage(stages, "Menghubungi 9 situs lowongan...", "info");  // tahap kemajuan
  stages = appendScanStage(stages, "Situs yang tidak merespons: kalibrr", "error");  // galat satu situs
  stages = appendScanStage(stages, "Mencari lowongan...", "info");  // tahap kemajuan lagi

  const ok = settleScanStages(stages, "Selesai. 3 lowongan ditemukan dan diurutkan.", "success");  // selesai sukses
  assert.deepEqual(ok.map((s) => s.type), ["success", "error"]);  // urutan: sukses lalu galat
  assert.equal(ok[1].message, "Situs yang tidak merespons: kalibrr");  // pesan galat dipertahankan

  const none = settleScanStages(stages, "Pencarian selesai, tetapi tidak ada lowongan yang cocok.", "error");  // selesai tanpa hasil
  assert.deepEqual(none.map((s) => s.type), ["error", "error"]);  // dua baris galat
  assert.equal(none.some((s) => /Menghubungi|Mencari lowongan/.test(s.message)), false);  // tidak ada baris kemajuan

  const cancelled = settleScanStages(stages, "Pencarian dibatalkan.", "info");  // dibatalkan
  assert.deepEqual(cancelled.map((s) => s.message), ["Pencarian dibatalkan.", "Situs yang tidak merespons: kalibrr"]);  // pesan batal lalu galat tetap
});

// Paling banyak lima baris kemajuan; galat tidak ikut terpotong.
test("appendScanStage: paling banyak lima baris kemajuan, galat tidak ikut terpotong", () => {
  let stages: ScanStage[] = [{ message: "galat", type: "error" }];  // mulai dengan satu galat
  for (let i = 0; i < 9; i++) stages = appendScanStage(stages, `langkah ${i}`, "info");  // tambah sembilan langkah
  assert.equal(stages.filter((s) => s.type !== "error").length, MAX_SCAN_PROGRESS_LINES);  // baris non-galat dibatasi
  assert.equal(stages.filter((s) => s.type === "error").length, 1);  // galat tetap satu
  assert.equal(stages[0].message, "langkah 4");  // yang bertahan langkah terakhir
});

// Tes pembaca teks: pemindai memakai settleStage di semua jalur akhir; halaman Lowongan menandai memperbarui saat filter berubah.
test("kabel: pemindai memakai settleStage di semua jalur akhir, dan halaman Lowongan menandai 'memperbarui' seketika saat penyaring berubah", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(scanner, /settleStage\(`Selesai\. \$\{total\} lowongan ditemukan/);  // selesai memakai settleStage
  assert.match(scanner, /settleStage\('Pencarian dibatalkan\.'/);  // batal memakai settleStage
  assert.match(scanner, /settleStage\('Pencarian selesai, tetapi tidak ada lowongan yang cocok/);  // tanpa hasil memakai settleStage
  assert.doesNotMatch(scanner, /addStage\(`Selesai/);  // tidak ada addStage lama

  const jobs = read("../src/routes/jobs.tsx");  // baca source halaman Lowongan
  const effect = jobs.slice(jobs.indexOf("// Pencarian dan penyaring tempat kerja"), jobs.indexOf("// Skill dari user_skills"));  // ambil potongan efek pencarian
  assert.match(effect, /setFetching\(true\);/);  // menyetel fetching true seketika
  assert.match(effect, /fetchSeq\.current \+= 1;/);  // menaikkan nomor permintaan
  assert.match(effect, /\[searchQuery, activeFilter, scanResult\]/);  // dependency efek
  // "Semua" hanya menyetel penyaring ke all, tanpa sisa penyaring lain yang menempel.
  assert.match(jobs, /onClick=\{\(\) => setActiveFilter\(filter\.key\)\}/);  // tombol filter hanya menyetel satu filter
  assert.match(jobs, /\{ key: "all", label: "Semua" \}/);  // opsi Semua
});

// Label Eksperimental hanya untuk ATS korporat; lima ATS publik didukung penuh dan tidak berlabel.
test("E2E-07 label Eksperimental: hanya ATS korporat (Workday, iCIMS, Taleo, SuccessFactors), bukan lima sumber ATS publik di pemindai", () => {
  // Lima tombol sumber di pemindai (Greenhouse, Lever, Ashby, SmartRecruiters, Workable) adalah ATS publik yang
  // didukung penuh agen dan ekstensi. Label Eksperimental memang tidak boleh ada di sana.
  for (const url of [  // lima alamat ATS publik
    "https://boards.greenhouse.io/acme/jobs/1",
    "https://jobs.lever.co/acme/1",
    "https://jobs.ashbyhq.com/acme/1",
    "https://jobs.smartrecruiters.com/acme/1",
    "https://apply.workable.com/acme/j/1",
  ]) {
    const res = classifyJobChannel({ external_url: url });  // klasifikasikan saluran
    assert.equal(res.experimentalExtension, undefined, url);  // tidak eksperimental
    assert.doesNotMatch(res.badgeLabel, /Eksperimental/, url);  // label tidak memuat Eksperimental
  }
  // Domain korporat tepat sama dengan daftar backend, dan kartu lowongan mereka berlabel Eksperimental.
  assert.deepEqual([...CORPORATE_COMPLEX_ATS_DOMAINS], ["myworkdayjobs.com", "workday.com", "icims.com", "taleo.net", "successfactors.com", "successfactors.eu"]);  // domain korporat persis sama dengan daftar backend
  for (const url of [  // lima alamat ATS korporat
    "https://acme.wd3.myworkdayjobs.com/en-US/External/job/Jakarta/Analyst_R1",
    "https://careers-acme.icims.com/jobs/1/analyst/job",
    "https://acme.taleo.net/careersection/2/jobdetail.ftl?job=1",
    "https://career2.successfactors.com/career?company=acme",
    "https://career5.successfactors.eu/career?company=acme",
  ]) {
    const res = classifyJobChannel({ external_url: url });  // klasifikasikan saluran
    assert.equal(res.experimentalExtension, true, url);  // eksperimental true
    assert.match(res.badgeLabel, /\(Eksperimental\)$/, url);  // label diakhiri (Eksperimental)
  }
  // Penjelasan label ada di Bantuan.
  assert.ok(HELP_EXTRA_FAQ.some((f) => /Eksperimental/.test(f.question) && /Workday/.test(f.answer)));  // FAQ Bantuan menjelaskan label
});

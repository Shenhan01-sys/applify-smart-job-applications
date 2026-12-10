// Tes unit + pembaca-source untuk src/lib/jobFilters.ts (detectCareerLevels, matchesCareerLevelFilter, jobsEmptyState), halaman jobs, dan AIJobScanner.
// Jalankan: node --test pada file tes ini. Konsep: lowongan diberi tingkat karier (Magang, Fresh Grad, SMA/SMK) dari judul, tipe, dan deskripsi; chip filter di /jobs memakainya.
// Padanan Laravel: unit test scope query/filter pada koleksi, plus arch test daftar platform bawaan pemindai.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { detectCareerLevels, jobsEmptyState, matchesCareerLevelFilter } from "../src/lib/jobFilters.ts"; // pendeteksi tingkat karier, pencocok filter, dan teks keadaan kosong

// Tes unit: tingkat karier terdeteksi dan filter mencocokkannya.
test("P2-06 / GAP-09: detectCareerLevels & matchesCareerLevelFilter mengenali Magang, Fresh Grad, dan SMA/SMK", () => {
  const intern = { title: "Software Engineer Intern (MSIB)", type: "internship", description: "Terbuka untuk mahasiswa akhir." }; // lowongan magang MSIB
  assert.deepEqual(detectCareerLevels(intern), ["internship"]); // terdeteksi hanya 'internship'
  assert.equal(matchesCareerLevelFilter(intern, "internship"), true); // cocok dengan filter magang
  assert.equal(matchesCareerLevelFilter(intern, "sma-smk"), false);

  const fg = { title: "Junior Backend Developer", description: "Terbuka untuk fresh graduate 0-1 tahun pengalaman." }; // lowongan fresh graduate
  assert.deepEqual(detectCareerLevels(fg), ["fresh-grad"]); // terdeteksi 'fresh-grad'
  assert.equal(matchesCareerLevelFilter(fg, "fresh-grad"), true);

  const smk = { title: "Operator Produksi", description: "Minimal SMA/SMK sederajat, tanpa pengalaman dipersilakan melamar." };
  assert.deepEqual(detectCareerLevels(smk), ["fresh-grad", "sma-smk"]); // SMA/SMK tanpa pengalaman terdeteksi fresh-grad dan sma-smk
  assert.equal(matchesCareerLevelFilter(smk, "sma-smk"), true); // cocok dengan filter sma-smk
  assert.equal(matchesCareerLevelFilter(smk, "fresh-grad"), true);

  const senior = { title: "Staff Engineer", description: "Minimal 7 tahun pengalaman membangun sistem terdistribusi." }; // lowongan senior (7 tahun)
  assert.deepEqual(detectCareerLevels(senior), []); // tidak ada tingkat entry: daftar kosong

  const empty = jobsEmptyState({ // keadaan kosong saat filter sma-smk aktif
    filter: "sma-smk",
    searchQuery: "",
    loadedCount: 10,
    savedCount: 0,
    savedLoadFailed: false,
    profileHasSkills: true,
    skillsError: "",
    scoredCount: 5,
    topScore: 70,
  });
  assert.match(empty.title, /SMA\/SMK/); // judul keadaan kosong menyebut SMA/SMK
});

// Tes pembaca-source: /jobs menyediakan chip Magang, Fresh Grad, SMA/SMK, dan pemindai memasukkan Workable secara bawaan.
test("P2-06 & P2-01 wiring: /jobs menyediakan chip Magang/Fresh Grad/SMA-SMK dan AIJobScanner menyertakan Workable secara default", () => {
  const jobs = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8"); // source halaman Lowongan
  assert.match(jobs, /key: "internship", label: "Magang"/); // wajib: chip Magang
  assert.match(jobs, /key: "fresh-grad", label: "Fresh Grad"/); // wajib: chip Fresh Grad
  assert.match(jobs, /key: "sma-smk", label: "SMA\/SMK"/);
  assert.match(jobs, /matchesCareerLevelFilter\(job, activeFilter\)/); // wajib: filter lowongan memakai pencocok tingkat karier

  const scanner = readFileSync(new URL("../src/components/AIJobScanner.tsx", import.meta.url), "utf8"); // source pemindai lowongan
  assert.match(scanner, /DEFAULT_PLATFORMS = \[[^\]]*'workable'/); // wajib: Workable ada di platform bawaan
  assert.doesNotMatch(scanner, /workable:\s*'Perlu papan perusahaan'/);
  // Keputusan Hans 1 Des 2026: hanya portal tanpa login; Breezy ditambahkan lewat REQ-059.
  for (const id of ['jobstreet', 'glints', 'kalibrr', 'linkedin']) assert.doesNotMatch(scanner, new RegExp(`id: '${id}'`)); // portal yang memerlukan login tidak boleh ada di pilihan
  assert.match(scanner, /DEFAULT_PLATFORMS = \['dealls', 'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'breezy', 'teamtailor', 'manatal'\]/); // daftar platform bawaan persis seperti ini
});

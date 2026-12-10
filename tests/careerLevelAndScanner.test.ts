// ============================================================================
// PENGUJIAN: Deteksi tingkat karier lowongan (Magang, Fresh Grad, SMA/SMK), keadaan kosong filter, & daftar platform bawaan pemindai lowongan
// Menguji source:
//   - src/lib/jobFilters.ts (detectCareerLevels, matchesCareerLevelFilter, jobsEmptyState)
//   - src/routes/jobs.tsx & src/components/AIJobScanner.tsx (diuji lewat pembacaan teks sumber)
// Jenis tes: unit test fungsi murni + tes pembaca-source halaman Lowongan dan komponen pemindai (regex).
// Cara menjalankan: node --test tests/careerLevelAndScanner.test.ts
// Konsep pengujian:
//   - node:test (test): menguji klasifikasi tingkat karier dan keterhubungan UI filter + konfigurasi platform pemindai.
//   - node:assert/strict (assert.equal, deepEqual, match, doesNotMatch): memeriksa tag karier hasil deteksi, teks empty state, chip `/jobs`, dan daftar portal tanpa login.
//   - Tes pembaca-source (readFileSync + regex): menjamin portal ber-login (`jobstreet`, `glints`, `kalibrr`, `linkedin`) tidak masuk kembali ke `AIJobScanner` sementara 9 portal ATS publik tetap lengkap.
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit unit test pada query scope/filter koleksi ditambah architecture test untuk konfigurasi daftar penyedia.
// ============================================================================

// Tes unit + pembaca-source untuk src/lib/jobFilters.ts (detectCareerLevels, matchesCareerLevelFilter, jobsEmptyState), halaman jobs, dan AIJobScanner.
// Jalankan: node --test pada file tes ini. Konsep: lowongan diberi tingkat karier (Magang, Fresh Grad, SMA/SMK) dari judul, tipe, dan deskripsi; chip filter di /jobs memakainya.
// Padanan Laravel (Applify tidak memakai PHP): unit test scope query/filter pada koleksi, plus arch test daftar platform bawaan pemindai.
// Impor runner tes bawaan Node.js.
import test from "node:test";
// Impor modul asersi ketat bawaan Node.js.
import assert from "node:assert/strict";
// Impor pembaca berkas sinkron untuk mengaudit wiring UI pada `jobs.tsx` dan `AIJobScanner.tsx`.
import { readFileSync } from "node:fs";
import { detectCareerLevels, jobsEmptyState, matchesCareerLevelFilter } from "../src/lib/jobFilters.ts"; // pendeteksi tingkat karier, pencocok filter, dan teks keadaan kosong

// Menjamin: `detectCareerLevels` dan `matchesCareerLevelFilter` mengelompokkan lowongan Magang/MSIB, Fresh Graduate, dan SMA/SMK tanpa pengalaman dengan tepat, tidak melabeli posisi Senior sebagai tingkat awal, serta `jobsEmptyState` menyebut SMA/SMK saat filter `sma-smk` kosong.
// Kenapa penting: memudahkan mahasiswa, lulusan baru, dan pelamar SMA/SMK menyaring lowongan yang relevan di halaman `/jobs` tanpa tertimbun lowongan senior 7+ tahun pengalaman.
// Input: 4 fixture lowongan (Intern MSIB, Junior Fresh Grad, Operator SMA/SMK tanpa pengalaman, dan Staff Engineer 7 tahun) serta argumen `jobsEmptyState` untuk filter `sma-smk`.
// Harapan: tiap lowongan mendapat array tingkat karier yang tepat (`["internship"]`, `["fresh-grad"]`, `["fresh-grad", "sma-smk"]`, `[]`) dan judul empty state menyebut `SMA/SMK`.
test("P2-06 / GAP-09: detectCareerLevels & matchesCareerLevelFilter mengenali Magang, Fresh Grad, dan SMA/SMK", () => {
  const intern = { title: "Software Engineer Intern (MSIB)", type: "internship", description: "Terbuka untuk mahasiswa akhir." }; // lowongan magang MSIB
  assert.deepEqual(detectCareerLevels(intern), ["internship"]); // Arti: lowongan MSIB diklasifikasikan khusus sebagai magang (`internship`).
  assert.equal(matchesCareerLevelFilter(intern, "internship"), true); // Arti: muncul saat pengguna mengaktifkan chip Magang.
  assert.equal(matchesCareerLevelFilter(intern, "sma-smk"), false); // Arti: tidak bocor ke hasil chip SMA/SMK.

  const fg = { title: "Junior Backend Developer", description: "Terbuka untuk fresh graduate 0-1 tahun pengalaman." }; // lowongan fresh graduate
  assert.deepEqual(detectCareerLevels(fg), ["fresh-grad"]); // Arti: frasa fresh graduate 0–1 tahun memicu label `fresh-grad`.
  assert.equal(matchesCareerLevelFilter(fg, "fresh-grad"), true); // Arti: cocok saat pengguna memilih chip Fresh Grad.

  const smk = { title: "Operator Produksi", description: "Minimal SMA/SMK sederajat, tanpa pengalaman dipersilakan melamar." }; // lowongan SMA/SMK tanpa syarat pengalaman
  assert.deepEqual(detectCareerLevels(smk), ["fresh-grad", "sma-smk"]); // Arti: lowongan SMA/SMK tanpa pengalaman tampil baik di filter `sma-smk` maupun `fresh-grad`.
  assert.equal(matchesCareerLevelFilter(smk, "sma-smk"), true); // Arti: cocok dengan chip SMA/SMK.
  assert.equal(matchesCareerLevelFilter(smk, "fresh-grad"), true); // Arti: juga cocok dengan chip Fresh Grad karena terbuka tanpa pengalaman.

  const senior = { title: "Staff Engineer", description: "Minimal 7 tahun pengalaman membangun sistem terdistribusi." }; // lowongan senior (7 tahun)
  assert.deepEqual(detectCareerLevels(senior), []); // Arti: posisi senior tidak diberi label tingkat awal apa pun agar tidak mencemari filter pemula.

  const empty = jobsEmptyState({ // keadaan kosong saat filter sma-smk aktif namun 0 lowongan cocok
    filter: "sma-smk", // filter aktif SMA/SMK
    searchQuery: "", // tanpa kata kunci pencarian
    loadedCount: 10, // ada 10 lowongan termuat tetapi tidak ada yang SMA/SMK
    savedCount: 0, // belum ada lowongan tersimpan
    savedLoadFailed: false, // daftar tersimpan normal
    profileHasSkills: true, // profil sudah punya skill
    skillsError: "", // tanpa error skill
    scoredCount: 5, // sebagian lowongan punya skor
    topScore: 70, // skor tertinggi 70
  });
  assert.match(empty.title, /SMA\/SMK/); // Arti: pesan empty state menjelaskan spesifik bahwa lowongan kategori SMA/SMK yang belum ditemukan.
});

// Menjamin: secara statis pada kode sumber, halaman `/jobs` memasang ketiga chip tingkat karier (`Magang`, `Fresh Grad`, `SMA/SMK`) dan memanggil `matchesCareerLevelFilter`, sedangkan `AIJobScanner` menyertakan tepat 9 portal publik tanpa login (termasuk Workable dan Breezy) dan tidak menampilkan 4 portal ber-login (`jobstreet`, `glints`, `kalibrr`, `linkedin`).
// Kenapa penting: menjaga keputusan produk bahwa pemindai otomatis hanya menjalankan portal ATS publik tanpa dinding login agar pengguna tidak mengalami kegagalan pemindaian massal.
// Input: isi teks mentah `src/routes/jobs.tsx` dan `src/components/AIJobScanner.tsx`.
// Harapan: seluruh chip + pemanggil filter ada di `jobs.tsx`, daftar `DEFAULT_PLATFORMS` tepat 9 portal publik, peringatan lama Workable hilang, dan 4 portal ber-login tidak muncul.
test("P2-06 & P2-01 wiring: /jobs menyediakan chip Magang/Fresh Grad/SMA-SMK dan AIJobScanner menyertakan Workable secara default", () => {
  const jobs = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8"); // source halaman Lowongan
  assert.match(jobs, /key: "internship", label: "Magang"/); // Arti: chip filter Magang terpasang di halaman `/jobs`.
  assert.match(jobs, /key: "fresh-grad", label: "Fresh Grad"/); // Arti: chip filter Fresh Grad terpasang di halaman `/jobs`.
  assert.match(jobs, /key: "sma-smk", label: "SMA\/SMK"/); // Arti: chip filter SMA/SMK terpasang di halaman `/jobs`.
  assert.match(jobs, /matchesCareerLevelFilter\(job, activeFilter\)/); // Arti: logika penyaringan kartu lowongan benar-benar memanggil fungsi pencocok tingkat karier.

  const scanner = readFileSync(new URL("../src/components/AIJobScanner.tsx", import.meta.url), "utf8"); // source pemindai lowongan
  assert.match(scanner, /DEFAULT_PLATFORMS = \[[^\]]*'workable'/); // Arti: Workable aktif sebagai portal bawaan pemindai.
  assert.doesNotMatch(scanner, /workable:\s*'Perlu papan perusahaan'/); // Arti: catatan hambatan lama Workable sudah dibersihkan.
  // Keputusan Hans 1 Des 2026: hanya portal tanpa login; Breezy ditambahkan lewat REQ-059.
  for (const id of ['jobstreet', 'glints', 'kalibrr', 'linkedin']) assert.doesNotMatch(scanner, new RegExp(`id: '${id}'`)); // Arti: portal yang mewajibkan login tidak ditawarkan di pemindai otomatis.
  assert.match(scanner, /DEFAULT_PLATFORMS = \['dealls', 'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'breezy', 'teamtailor', 'manatal'\]/); // Arti: tepat 9 portal ATS publik yang aktif secara bawaan.
});

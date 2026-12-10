// Menguji perilaku daftar Lowongan saat pencarian baru: src/lib/jobFilters.ts (dedupeJobs, jobsPageSubtitle, jobsListView, scanResultUrls), scanStages.ts (bilah kemajuan),
// platforms.ts, serta teks AIJobScanner.tsx, jobs.tsx, dan JobCard.tsx. Jenis: unit dengan baris produksi nyata + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk collection unique() + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";  // baca file dan isi folder
import {  // fungsi dan konstanta halaman Lowongan
  dedupeJobs,
  jobsListView,
  jobsPageSubtitle,
  scanResultUrls,
  SCAN_URL_MAX,
  JOBS_PAGE_LIMIT,
  type JobsSubtitleInput,
} from "../src/lib/jobFilters.ts";
import { finalScanProgress, SCAN_PROGRESS_SEARCHED, SCAN_PROGRESS_STARTED, settleScanStages } from "../src/lib/scanStages.ts";  // bilah kemajuan akhir pencarian
import { platformLabel } from "../src/lib/platforms.ts";  // label sumber lowongan

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// UAT-059 (4 Desember 2026): "Cari lowongan baru" di /jobs. Kartu pencarian sebelumnya tetap tampil selama pencarian baru
// berjalan, bilah kemajuan tertahan 60% padahal teks sudah "Pencarian selesai", dan ada salah ketik. BL-016: subjudul
// menulis 100 lowongan padahal 97 kartu yang tampil. Lowongan Instacart di Greenhouse tampil dua kali.

// Bentuk baris production (SELECT 4 Desember 2026): dua baris `jobs` dengan id dan external_url berbeda (token Greenhouse
// 8281965 dan 8439829) tetapi judul, perusahaan, lokasi, dan deskripsi identik (md5 deskripsi sama). Deskripsi di sini
// teks perwakilan yang sama untuk kedua baris.
const INSTACART_DESCRIPTION = "About the role. Instacart is hiring a Senior Software Engineer II for the Ads Data Solutions Engineering team.\n\nYou will build data pipelines.";  // teks deskripsi lowongan Instacart nyata
const instacartA = {  // baris pertama Instacart
  id: "185571bd-7579-4a79-b0fd-c03844b61bf4",
  title: "Senior Software Engineer II, Ads Data Solutions Engineering",
  company: "Instacart",
  location: "United States - Remote",
  platform_source: "greenhouse",
  external_url: "https://job-boards.greenhouse.io/embed/job_app?for=instacart&token=8439829",
  description: INSTACART_DESCRIPTION,
};
const instacartB = {  // baris kedua: id dan alamat berbeda, isi sama
  ...instacartA,
  id: "9aac9312-65d1-47c4-895a-c5d11ea56a52",
  external_url: "https://job-boards.greenhouse.io/embed/job_app?for=instacart&token=8281965",
};

// dedupeJobs: dua baris Instacart dengan id dan alamat berbeda tetapi isi identik dibuang satu.
test("dedupeJobs: dua baris Instacart dengan id dan alamat berbeda tetapi isi identik tampil sekali (UAT-059)", () => {
  const out = dedupeJobs([instacartA, instacartB]);  // buang kembar
  assert.equal(out.length, 1);  // tersisa satu
  assert.equal(out[0].id, instacartA.id, "yang pertama dipertahankan");  // yang pertama dipertahankan
});

// dedupeJobs: id sama atau alamat sama (tanpa fragmen dan garis miring penutup) juga dibuang.
test("dedupeJobs: id sama atau alamat sama (tanpa fragmen dan garis miring penutup) dibuang", () => {
  const base = { company: "PT Alfa", title: "Staff Finance", location: "Surabaya", description: "Deskripsi A" };  // data dasar
  assert.equal(dedupeJobs([{ ...base, id: "1", external_url: "https://a.example/jobs/1" }, { ...base, id: "1", external_url: "https://a.example/jobs/9" }]).length, 1);  // id sama
  const sameUrl = [  // tiga baris dengan alamat setara
    { id: "1", title: "A", external_url: "https://boards.greenhouse.io/a/jobs/1" },
    { id: "2", title: "B", external_url: "https://boards.greenhouse.io/a/jobs/1#app" },
    { id: "3", title: "C", external_url: " https://boards.greenhouse.io/a/jobs/1/ " },
  ];
  assert.deepEqual(dedupeJobs(sameUrl).map((j) => j.id), ["1"]);  // hanya baris pertama
});

// dedupeJobs: lowongan yang benar-benar berbeda tidak dibuang.
test("dedupeJobs: lowongan yang benar-benar berbeda tidak dibuang", () => {
  // Token Greenhouse berbeda saja belum cukup untuk membuang: lokasi atau deskripsi harus sama persis juga.
  assert.equal(dedupeJobs([instacartA, { ...instacartB, location: "Canada - Remote" }]).length, 2);  // lokasi berbeda: dua
  assert.equal(dedupeJobs([instacartA, { ...instacartB, description: `${INSTACART_DESCRIPTION}\nTim lain.` }]).length, 2);  // deskripsi berbeda: dua
  // Tanpa deskripsi, dua baris tidak bisa dibuktikan sama (kunci isi tidak dibuat), jadi dua-duanya dipertahankan.
  assert.equal(dedupeJobs([{ ...instacartA, description: "" }, { ...instacartB, description: "" }]).length, 2);  // tanpa deskripsi: tidak bisa dibuktikan sama
  assert.equal(dedupeJobs([{ ...instacartA, description: null }, { ...instacartB, description: undefined }]).length, 2);  // deskripsi null: sama
  // Perusahaan atau judul kosong tidak membentuk kunci isi.
  assert.equal(dedupeJobs([{ ...instacartA, company: "" }, { ...instacartB, company: "" }]).length, 2);  // perusahaan kosong: tidak ada kunci isi
});

// dedupeJobs: urutan dan jumlah lainnya tidak berubah; spasi dan huruf besar disatukan.
test("dedupeJobs: urutan dan jumlah lainnya tidak berubah, spasi dan huruf besar tidak membedakan isi", () => {
  const jobs = Array.from({ length: 97 }, (_, i) => ({  // 97 lowongan berbeda
    id: `job-${i}`,
    title: `Engineer ${i}`,
    company: `PT ${i}`,
    location: "Jakarta",
    description: `Deskripsi ${i}`,
    external_url: `https://jobs.example.org/${i}`,
  }));
  assert.deepEqual(dedupeJobs(jobs).map((j) => j.id), jobs.map((j) => j.id));  // urutan dan jumlah sama
  const shouty = { ...instacartB, title: `  ${instacartB.title.toUpperCase()}  `, description: INSTACART_DESCRIPTION.replace(/\n\n/g, "\n \n") };  // judul huruf besar dan spasi
  assert.equal(dedupeJobs([instacartA, shouty]).length, 1);  // dianggap kembar
  assert.deepEqual(dedupeJobs([]), []);  // kosong tetap kosong
});

// BL-016: subjudul menulis "Menampilkan 100 lowongan" padahal 97 kartu yang tampil.
const subtitleBase: JobsSubtitleInput = { loading: false, scanning: false, scanTotal: null, loadedCount: 0, shownCount: 0, pageFull: false, searchQuery: "" };  // dasar masukan subjudul

// jobsPageSubtitle: angka selalu jumlah kartu yang tampil, bukan jumlah baris termuat.
test("jobsPageSubtitle: angka selalu jumlah kartu yang tampil, bukan jumlah baris termuat (BL-016)", () => {
  // Hasil pencarian: 100 ditemukan, 97 tampil.
  const scan = jobsPageSubtitle({ ...subtitleBase, scanTotal: 100, loadedCount: 100, shownCount: 97 });  // hasil pencarian: 100 ditemukan, 97 tampil
  assert.match(scan, /^Menampilkan 97 dari 100 lowongan pencarian terakhir\./);  // teks 97 dari 100
  assert.doesNotMatch(scan, /Menampilkan 100/);  // bukan 100
  // Daftar biasa, satu halaman penuh, penyaring klien menyisakan 97.
  const page = jobsPageSubtitle({ ...subtitleBase, loadedCount: 100, shownCount: 97, pageFull: true });  // daftar biasa, penyaring klien menyisakan 97
  assert.match(page, /^Menampilkan 97 dari 100 lowongan terbaru yang dimuat\./);  // teks 97 dari 100 dimuat
  // Penyaring 80% menyisakan 3 dari 100: bukan "100 lowongan ditemukan".
  assert.equal(jobsPageSubtitle({ ...subtitleBase, loadedCount: 100, shownCount: 3 }), "Menampilkan 3 dari 100 lowongan yang dimuat.");  // penyaring menyisakan 3
  // Semua kartu tampil: kalimat lama tetap.
  assert.equal(jobsPageSubtitle({ ...subtitleBase, loadedCount: 12, shownCount: 12 }), "12 lowongan ditemukan dari sumber yang didukung");  // semua tampil: kalimat lama
  assert.equal(  // halaman penuh
    jobsPageSubtitle({ ...subtitleBase, loadedCount: JOBS_PAGE_LIMIT, shownCount: JOBS_PAGE_LIMIT, pageFull: true }),
    `Menampilkan ${JOBS_PAGE_LIMIT} lowongan terbaru. Pakai kotak cari untuk menemukan yang lain.`,
  );
  // Semua tersaring: tidak ada angka "ditemukan" yang menyesatkan.
  assert.match(jobsPageSubtitle({ ...subtitleBase, loadedCount: 100, shownCount: 0 }), /^Tidak ada lowongan yang cocok dengan penyaring dari 100 lowongan yang dimuat\.$/);  // semua tersaring
});

// jobsPageSubtitle: memuat, mencari, dan hasil pencarian tanpa lowongan.
test("jobsPageSubtitle: memuat, mencari, dan hasil pencarian tanpa lowongan", () => {
  assert.equal(jobsPageSubtitle({ ...subtitleBase, loading: true, loadedCount: 5, shownCount: 5 }), "Memuat lowongan...");  // memuat
  assert.match(jobsPageSubtitle({ ...subtitleBase, scanning: true, scanTotal: 6, loadedCount: 6, shownCount: 6 }), /^Mencari lowongan baru\./);  // mencari
  assert.equal(jobsPageSubtitle({ ...subtitleBase, scanTotal: 0 }), "Pencarian terakhir tidak menemukan lowongan.");  // hasil nol
  assert.equal(jobsPageSubtitle({ ...subtitleBase, scanTotal: 6, loadedCount: 6, shownCount: 6 }), "Menampilkan 6 lowongan dari pencarian terakhir.");  // hasil sama dengan termuat
});

// jobsListView: selama pencarian baru berjalan kartu lama tidak tampil.
test("jobsListView: selama pencarian baru berjalan kartu lama tidak tampil, yang tampil keadaan mencari (UAT-059)", () => {
  const base = { loading: false, scanning: false, fetching: false, hasError: false, shownCount: 12 };  // keadaan dasar
  assert.equal(jobsListView(base), "list");  // daftar
  assert.equal(jobsListView({ ...base, scanning: true }), "scanning", "12 kartu lama ada, tetapi disembunyikan");  // mencari
  assert.equal(jobsListView({ ...base, scanning: true, loading: true }), "scanning");  // mencari menang atas memuat
  assert.equal(jobsListView({ ...base, scanning: true, hasError: true, shownCount: 0 }), "scanning");  // mencari menang atas galat
  // Sesudah pencarian berakhir: kembali ke aturan biasa.
  assert.equal(jobsListView({ ...base, loading: true }), "loading");  // sesudah pencarian: aturan biasa
  assert.equal(jobsListView({ ...base, fetching: true, shownCount: 0 }), "loading");  // memuat
  assert.equal(jobsListView({ ...base, fetching: true }), "list", "memperbarui di atas kartu yang ada");  // memperbarui tanpa kartu
  assert.equal(jobsListView({ ...base, hasError: true, shownCount: 0 }), "error");  // memperbarui dengan kartu: daftar
  assert.equal(jobsListView({ ...base, shownCount: 0 }), "empty");  // galat
});  // kosong

// finalScanProgress: pencarian selesai penuh 100 persen, termasuk tanpa hasil.
test("finalScanProgress: pencarian selesai penuh 100%, termasuk tanpa hasil; gagal, batal, dan galat kosong (UAT-059)", () => {
  assert.equal(finalScanProgress("found"), 100);  // ditemukan 100
  assert.equal(finalScanProgress("empty"), 100, "dulu tertahan di SCAN_PROGRESS_SEARCHED padahal teks 'Pencarian selesai'");  // kosong 100
  assert.notEqual(finalScanProgress("empty"), SCAN_PROGRESS_SEARCHED);  // bukan angka tertahan
  for (const o of ["failed", "cancelled", "error"] as const) assert.equal(finalScanProgress(o), 0);  // gagal, batal, galat: bukan 100
  assert.ok(SCAN_PROGRESS_STARTED < SCAN_PROGRESS_SEARCHED && SCAN_PROGRESS_SEARCHED < 100);  // urutan konstanta kemajuan
  // Kalimat hasil tanpa lowongan tetap berjenis galat (tampil merah) dan menggantikan baris kemajuan.
  const stages = settleScanStages([{ message: "Mencari lowongan...", type: "info" }], "Pencarian selesai, tetapi tidak ada lowongan yang cocok.", "error");  // hasil tanpa lowongan tetap berjenis galat
  assert.deepEqual(stages, [{ message: "Pencarian selesai, tetapi tidak ada lowongan yang cocok.", type: "error" }]);  // hanya satu baris
});

// AIJobScanner: tiap akhir pencarian mengatur bilah lewat finalScanProgress.
test("AIJobScanner: tiap akhir pencarian mengatur bilah lewat finalScanProgress dan memberi tahu halaman lewat onScanningChange", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  // Tanpa hasil: kalimat "Pencarian selesai" disertai bilah penuh.
  assert.match(scanner, /Pencarian selesai, tetapi tidak ada lowongan yang cocok[\s\S]{0,200}setProgress\(finalScanProgress\('empty'\)\)/);  // pesan selesai tanpa hasil
  assert.match(scanner, /setProgress\(finalScanProgress\('found'\)\)/);  // ditemukan
  assert.match(scanner, /setProgress\(finalScanProgress\('cancelled'\)\)/);  // dibatalkan
  assert.match(scanner, /setProgress\(finalScanProgress\('failed'\)\)/);  // gagal
  assert.match(scanner, /setProgress\(finalScanProgress\('error'\)\)/);  // galat
  // Tidak ada lagi angka persen mentah yang bisa tertinggal (setProgress(0) hanya saat pencarian dimulai).
  assert.doesNotMatch(scanner, /setProgress\((?!0\))\d+\)/);  // tanpa angka persen mentah
  // Mulai di sesudah setIsScanning(true); selesai di finally, jadi berlaku untuk selesai, gagal, dan dibatalkan.
  assert.match(scanner, /setIsScanning\(true\)\s*\n\s*onScanningChange\?\.\(true\)/);  // mulai sesudah setIsScanning
  assert.match(scanner, /\} finally \{[\s\S]{0,200}onScanningChange\?\.\(false\)/);  // selesai di finally
});

// Lowongan: kartu lama disembunyikan selama pencarian, tombol panel dikunci.
test("Lowongan: kartu lama disembunyikan selama pencarian, tombol panel dikunci, dan hasil lama dikosongkan sebelum hasil baru dimuat", () => {
  const jobs = read("../src/routes/jobs.tsx");  // baca source halaman
  assert.match(jobs, /const \[scanning, setScanning\] = useState\(false\);/);  // state memindai
  assert.match(jobs, /<AIJobScanner\s+onScanningChange=\{setScanning\}/);  // pemindai melapor
  // Hanya bila ada hasil pencarian sebelumnya: daftar biasa tetap tampil selama pencarian pertama.
  assert.match(jobs, /const hideStaleList = scanning && scanResult !== null;/);  // sembunyikan daftar lama
  assert.match(jobs, /listView === "scanning" \? \(/);  // tampilan memindai
  assert.match(jobs, /data-testid="jobs-scanning-state"/);  // penanda tes
  assert.match(jobs, /Mencari lowongan baru\.\.\./);  // teks mencari
  // Kartu hanya tergambar saat listView === "list": tidak ada jalur lain yang memetakan shownJobs.
  assert.equal((jobs.match(/shownJobs\.map\(/g) ?? []).length, 1);  // kartu hanya tergambar sekali
  // Jendela 2400 karakter: sesudah gabungan UAT-023 (4 Des 2026) banner galat penanda "sudah dilamar" ikut berada di cabang ini.
  assert.match(jobs, /listView === "list" \? \(\s*<>[\s\S]{0,2400}shownJobs\.map\(/);  // daftar tampil hanya di mode list
  // Sesudah pencarian selesai, daftar lama dikosongkan dan ditandai memuat sebelum setScanResult.
  assert.match(jobs, /onComplete=\{\(found\) => \{[\s\S]{0,700}setJobs\(\[\]\);\s*\n\s*setFetching\(true\);[\s\S]{0,900}setScanResult\(found\)/);  // daftar lama dikosongkan
  assert.match(jobs, /disabled=\{scanning\}/);  // tombol dikunci saat memindai
});

// Lowongan: lowongan kembar dibuang di satu tempat sebelum daftar disimpan.
test("Lowongan: lowongan kembar dibuang di satu tempat sebelum daftar disimpan", () => {
  const jobs = read("../src/routes/jobs.tsx");  // baca source halaman
  assert.match(jobs, /setJobs\(dedupeJobs\(visibleJobs\(\(data \?\? \[\]\) as JobData\[\]\)\)\)/);  // dedupe sebelum simpan
  assert.match(jobs, /setPageFull\(!scanUrls && \(data\?\.length \?\? 0\) >= JOBS_PAGE_LIMIT\)/);  // halaman penuh dihitung
});

// Penghitung situs "Breezy HR +12, Teamtailor +3" dibandingkan label kartu "Sumber: Breezy HR" (UAT-059).
// Label kartu dibaca dari platform_source; baris Breezy dan Teamtailor produksi tampil benar.
test("label kartu dibaca dari platform_source, dan baris production Breezy dan Teamtailor berlabel sesuai host alamatnya", () => {
  // Baris production (SELECT 4 Desember 2026): 15 baris breezy di *.breezy.hr dan 3 baris teamtailor di *.teamtailor.com.
  const rows = [  // baris produksi
    { platform_source: "breezy", external_url: "https://kredivo-group.breezy.hr/p/1009d4bdd023-software-engineer-in-test-seit-data-team/apply" },
    { platform_source: "breezy", external_url: "https://inallmedia-llc.breezy.hr/p/54c2e6cf3215-fullstack-software-engineer-node-react-apac/apply" },
    { platform_source: "teamtailor", external_url: "https://bobobox.teamtailor.com/jobs/8627200-engineering-staff-bobocabin-kawah-ijen-banyuwangi/applications/new" },
  ];
  const expectedLabel = (url: string) => (new URL(url).hostname.endsWith("breezy.hr") ? "Breezy HR" : "Teamtailor");  // label yang diharapkan dari alamat
  for (const row of rows) assert.equal(platformLabel(row.platform_source), expectedLabel(row.external_url));  // tiap baris
  const jobCard = read("../src/components/JobCard.tsx");  // baca source kartu
  assert.match(jobCard, /\{JOB_LABELS\.card\.sourcePrefix\} \{platformLabel\(job\.platform_source\)\}/);  // kartu memakai label sumber
  // Penghitung per situs di panel pencarian: jumlah lowongan kelompok backend dengan id situs yang sama.
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(scanner, /results\.find\(\(r\) => r\.platform === platform\.id\)/);  // penghitung per situs memakai kelompok backend
  assert.match(scanner, /\+\{platformResult\.jobs\.length\}/);  // jumlah lowongan kelompok
});

// scanResultUrls: alamat yang disimpan backend untuk semua lowongan didahulukan.
test("scanResultUrls: alamat yang disimpan backend untuk semua lowongan didahulukan, jadi batas tidak memotong sumber paling belakang", () => {
  // 150 lowongan Greenhouse dan 12 lowongan Breezy, masing-masing dengan apply_url dan url berbeda (dua alamat per lowongan).
  const gh = Array.from({ length: 150 }, (_, i) => ({ apply_url: `https://job-boards.greenhouse.io/embed/job_app?for=co${i}&token=${i}`, url: `https://job-boards.greenhouse.io/co${i}/jobs/${i}` }));  // 150 Greenhouse
  const breezy = Array.from({ length: 12 }, (_, i) => ({ apply_url: `https://kredivo-group.breezy.hr/p/${i}-role/apply`, url: `https://kredivo-group.breezy.hr/p/${i}-role` }));  // 12 Breezy
  const urls = scanResultUrls([{ jobs: gh }, { jobs: breezy }]);  // kumpulkan
  assert.equal(urls.length, SCAN_URL_MAX);  // sama dengan batas
  // Dulu 200 alamat habis di 100 lowongan Greenhouse pertama, jadi ke-12 Breezy hilang dari daftar kartu.
  for (const j of [...gh, ...breezy]) assert.ok(urls.includes(j.apply_url), j.apply_url);  // tiap lowongan ada
  // Hanya sisa kapasitas yang diisi alamat cadangan.
  assert.equal(urls.filter((u) => u.includes("/jobs/")).length, SCAN_URL_MAX - gh.length - breezy.length);  // sisa kapasitas untuk cadangan
});

// Tidak ada salah ketik di kode aplikasi.
test("tidak ada salah ketik 'meiliat' di kode aplikasi (UAT-059, seharusnya 'melihat')", () => {
  const srcDir = new URL("../src", import.meta.url);  // folder src
  const files = readdirSync(srcDir, { recursive: true, encoding: "utf8" }).filter((f) => /\.(ts|tsx)$/.test(f));  // semua berkas
  assert.ok(files.length > 50);  // lebih dari 50 berkas
  const bad = files.filter((f) => /meiliat/i.test(readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")));  // berkas yang salah
  assert.deepEqual(bad, []);  // tidak ada
});

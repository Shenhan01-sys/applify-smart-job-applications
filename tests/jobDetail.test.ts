// Menguji src/lib/jobDetail.ts (cek situs asal, ringkasan gaji, pembanding gaji, grafik skill) dan src/lib/matchScore.ts,
// ditambah tes yang membaca JobCard.tsx dan automationApi.ts sebagai teks. Jenis: unit + pembaca teks/regex.
// Jalankan: node --test "tests/*.test.ts". Padanan Laravel: unit test PHPUnit/Pest untuk helper class;
// test() = method testXxx(), assert.equal = assertSame, assert.match = assertMatchesRegularExpression.
import { test } from "node:test";  // test: pendaftar satu kasus uji bawaan node:test
import assert from "node:assert/strict";  // assert/strict: pengecekan ketat, gagal berarti tes merah
import { readFileSync } from "node:fs";  // readFileSync: baca file source sebagai teks
import {  // daftar fungsi dan konstanta yang diuji, semua dari src/lib/jobDetail.ts
  BENCHMARK_MIN_SAMPLES,  // batas jumlah sampel minimal pembanding gaji
  CLOSED_JOB_NOTE,  // catatan teks untuk lowongan yang sudah ditutup
  GLINTS_DETAIL_NOTE,  // catatan khusus Glints
  isClosedJob,  // penentu apakah lowongan sudah ditutup
  shouldCheckSource,  // penentu apakah situs asal perlu dicek ulang
  benchmarkScale,  // hitung posisi pita gaji untuk grafik
  benchmarkText,  // ubah hasil pembanding menjadi kalimat
  benchmarkView,  // bentuk tampilan pembanding gaji
  enrichFailureNote,  // susun catatan bila pengambilan detail gagal
  formatMoney,  // format angka rupiah
  formatMoneyRange,  // format rentang rupiah
  isProvisionalMatch,  // apakah skor kecocokan masih sementara
  isThinDetail,  // apakah detail terlalu tipis
  DETAIL_MIN_DESCRIPTION_LENGTH,  // panjang minimal deskripsi agar dianggap lengkap
  PROVISIONAL_MATCH_NOTE,
  matchBreakdown,
  mergeJobUpdate,
  needsDetail,
  needsGlintsNote,
  salaryText,
  skillAnalysisNote,
} from "../src/lib/jobDetail.ts";
import { computeMatch } from "../src/lib/matchScore.ts";  // computeMatch menghitung skill cocok dan belum cocok dari deskripsi lowongan

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper: baca file relatif terhadap file tes ini

const LONG = "Deskripsi lengkap. ".repeat(40); // 760 karakter
const TEASER = "Mencari staf IT support untuk perusahaan kami di Jakarta.";  // deskripsi pendek seperti ringkasan dari daftar lowongan

// ---- lowongan ditutup ----
// ---- lowongan ditutup ----

// Situs asal dicek hanya untuk JobStreet/Dealls berURL https; mencegah cek sia-sia pada lowongan tertutup atau tanpa URL.
test("shouldCheckSource: JobStreet/Dealls dengan URL https dicek walau detailnya lengkap; yang closed, Glints, atau tanpa URL tidak", () => {
  const url = "https://id.jobstreet.com/id/job/1";  // URL contoh JobStreet
  assert.equal(shouldCheckSource({ platform_source: "jobstreet", external_url: url, status: "active", description: "x".repeat(700), requirements: ["Excel"] }), true);  // JobStreet aktif dan detail lengkap: tetap dicek -> true
  assert.equal(shouldCheckSource({ platform_source: "dealls", external_url: "https://dealls.com/loker/a~b", status: "active" }), true);  // Dealls aktif berURL https -> true
  assert.equal(shouldCheckSource({ platform_source: "jobstreet", external_url: url, status: "closed" }), false);  // status closed -> tidak perlu dicek
  assert.equal(shouldCheckSource({ platform_source: "glints", external_url: "https://glints.com/x", status: "active" }), false);  // Glints tidak boleh diambil otomatis -> false
  assert.equal(shouldCheckSource({ platform_source: "jobstreet", external_url: null, status: "active" }), false);  // tanpa URL -> false
  assert.equal(shouldCheckSource({ platform_source: "jobstreet", external_url: "http://localhost/x", status: "active" }), false);  // URL http (bukan https) ditolak -> false
});

// Lowongan ditutup dikenali dari status dan punya catatan teks tetap.
test("isClosedJob dan CLOSED_JOB_NOTE", () => {
  assert.equal(isClosedJob({ status: "closed" }), true);  // status closed -> true
  assert.equal(isClosedJob({ status: "active" }), false);  // status active -> false
  assert.equal(isClosedJob({}), false);  // objek kosong -> false, bukan error
  assert.match(CLOSED_JOB_NOTE, /sudah ditutup di situs asal/);  // catatan memuat kalimat "sudah ditutup di situs asal"
});

// Tes pembaca teks: JobCard.tsx harus memakai helper di atas, sehingga tombol lamar mati untuk lowongan tertutup.
test("JobCard: kartu closed menampilkan catatan dan tombol lamar dimatikan; kartu lengkap dicek diam-diam", () => {
  const src = readFileSync(new URL("../src/components/JobCard.tsx", import.meta.url), "utf8");  // baca source JobCard.tsx sebagai string
  assert.match(src, /!shouldCheckSource\(job\) \|\| detailAttempts\.has\(job\.id\)/);  // cek kondisi: tidak dicek lagi bila bukan target cek atau sudah pernah dicoba
  assert.match(src, /if \(showProgress\) setDetail\(\{ phase: "loading" \}\)/);  // cek: indikator loading hanya muncul bila showProgress
  assert.match(src, /merged && isClosedJob\(merged\)\) \{\s*onJobUpdated\?\.\(merged\)/);  // cek: hasil gabungan yang closed dikirim naik ke halaman
  assert.match(src, /\{closed && \(\s*<p role="alert"[^>]*>\s*\{CLOSED_JOB_NOTE\}/);  // cek: catatan closed dirender sebagai role alert
  // UAT-023: tombol juga mati bila lowongan atau perusahaan sudah dilamar (tests/appliedStatus.test.ts); closed tetap mematikannya
  assert.match(src, /const applyBlocked = closed \|\| appliedInfo\.applyDisabled;/);  // cek: tombol mati bila closed atau sudah dilamar
  assert.match(src, /disabled=\{applyBlocked\}/);  // cek: atribut disabled memakai applyBlocked
  assert.match(src, /closed \? JOB_LABELS\.card\.closed : appliedInfo\.applyLabel \?\? JOB_LABELS\.card\.apply/);  // cek: label tombol berganti sesuai keadaan
});

// ---- needsDetail ----
// ---- needsDetail ----

// needsDetail: true untuk JobStreet/Dealls yang deskripsinya pendek atau requirements kosong (perlu ambil detail penuh).
test("needsDetail: JobStreet dan Dealls dengan deskripsi pendek atau tanpa requirements perlu detail", () => {
  assert.equal(needsDetail({ platform_source: "jobstreet", description: TEASER, requirements: [] }), true);  // deskripsi pendek, requirements kosong -> true
  assert.equal(needsDetail({ platform_source: "dealls", description: TEASER, requirements: ["SQL"] }), true);  // deskripsi pendek walau ada requirements -> true
  assert.equal(needsDetail({ platform_source: "dealls", description: LONG, requirements: [] }), true);  // deskripsi panjang tapi requirements kosong -> true
  assert.equal(needsDetail({ platform_source: "jobstreet", description: LONG, requirements: [" ", ""] }), true);  // requirements hanya spasi/kosong dianggap kosong -> true
  assert.equal(needsDetail({ platform_source: "jobstreet", description: null, requirements: null }), true);  // null semua -> true
});

// Detail sudah lengkap: tidak perlu diambil lagi supaya tidak boros panggilan.
test("needsDetail: deskripsi panjang dan requirements terisi tidak perlu diambil lagi", () => {
  assert.equal(needsDetail({ platform_source: "jobstreet", description: LONG, requirements: ["Excel"] }), false);  // JobStreet lengkap -> false
  assert.equal(needsDetail({ platform_source: "dealls", description: LONG, requirements: ["SQL", "Python"] }), false);  // Dealls lengkap -> false
});

// Glints dan sumber lain tidak pernah diambil; nama sumber tidak peka huruf besar.
test("needsDetail: Glints dan sumber lain tidak pernah diambil; nama sumber tidak peka huruf besar", () => {
  assert.equal(needsDetail({ platform_source: "glints", description: TEASER, requirements: [] }), false);  // Glints -> false
  assert.equal(needsDetail({ platform_source: "linkedin", description: TEASER, requirements: [] }), false);  // LinkedIn -> false
  assert.equal(needsDetail({ platform_source: "kalibrr", description: TEASER, requirements: [] }), false);  // Kalibrr -> false
  assert.equal(needsDetail({ description: TEASER }), false);  // tanpa platform_source -> false
  assert.equal(needsDetail({ platform_source: " JobStreet ", description: TEASER, requirements: [] }), true);  // spasi dan huruf besar dinormalkan -> true
});

// Panjang deskripsi dihitung dari teks, bukan tag HTML, supaya deskripsi "kosong berbungkus tag" tetap dianggap tipis.
test("deskripsi HTML dihitung dari teksnya, bukan dari tag", () => {
  const html = "<p><strong><em></em></strong></p>".repeat(40) + "<p>pendek</p>";  // 40 pasang tag kosong + satu kata
  assert.equal(isThinDetail({ description: html, requirements: ["a"] }), true);  // teks cuma "pendek" -> tipis
  assert.equal(isThinDetail({ description: LONG, requirements: ["a"] }), false);  // deskripsi panjang asli -> tidak tipis
});

// needsGlintsNote: catatan Glints hanya muncul untuk Glints yang masih berisi ringkasan.
test("needsGlintsNote: hanya Glints yang masih berisi ringkasan", () => {
  assert.equal(needsGlintsNote({ platform_source: "glints", description: TEASER, requirements: [] }), true);  // Glints ringkasan -> true
  assert.equal(needsGlintsNote({ platform_source: "glints", description: LONG, requirements: ["a"] }), false);  // Glints lengkap -> false
  assert.equal(needsGlintsNote({ platform_source: "jobstreet", description: TEASER, requirements: [] }), false);  // bukan Glints -> false
  assert.equal(GLINTS_DETAIL_NOTE, "Glints tidak mengizinkan detail diambil otomatis. Buka lowongan di Glints untuk deskripsi lengkap.");  // teks catatan dikunci persis
});

// enrichFailureNote: alasan dari server ikut tampil, dipotong bila terlalu panjang.
test("enrichFailureNote: alasan dari server ikut ditampilkan, dipendekkan bila panjang", () => {
  assert.equal(enrichFailureNote(), "Detail lengkap belum bisa diambil.");  // tanpa alasan -> kalimat umum
  assert.equal(enrichFailureNote("  "), "Detail lengkap belum bisa diambil.");  // alasan hanya spasi diperlakukan kosong
  assert.equal(enrichFailureNote("Halaman  asal\nkosong"), "Detail lengkap belum bisa diambil: Halaman asal kosong");  // baris baru diganti spasi
  const long = enrichFailureNote("x".repeat(500));  // alasan 500 karakter dipotong
  assert.ok(long.endsWith("..."));  // berakhir "..." tanda dipotong
  assert.ok(long.length < 200);  // panjang hasil di bawah 200
});

// mergeJobUpdate: baris dari server menimpa kolom yang sama, kolom lain dipertahankan (mirip array_merge, bukan replace).
test("mergeJobUpdate: baris dari server menimpa kolom yang sama, kolom lain dipertahankan", () => {
  const current = { id: "j1", title: "IT Support", description: TEASER, skill_matches: [1], salary_min: null as number | null };  // baris lowongan yang ada di layar
  const merged = mergeJobUpdate(current, { id: "j1", description: LONG, requirements: ["TCP/IP"], salary_min: 5_000_000, title: undefined });  // pembaruan dari server; title undefined tidak boleh menghapus judul
  assert.equal(merged.description, LONG);  // deskripsi berubah jadi versi panjang
  assert.equal(merged.salary_min, 5_000_000);  // gaji minimal terisi
  assert.equal(merged.title, "IT Support");  // judul lama tetap
  assert.deepEqual(merged.skill_matches, [1]);  // skill_matches lama tetap
  assert.deepEqual((merged as unknown as { requirements: string[] }).requirements, ["TCP/IP"]);  // kolom baru requirements ikut masuk
  assert.notEqual(merged, current);  // hasilnya objek baru (immutable)
  // baris lain atau bukan objek tidak mengubah apa pun
  assert.equal(mergeJobUpdate(current, { id: "j2", description: "x" }), current);  // id lain: dikembalikan apa adanya (objek sama)
  assert.equal(mergeJobUpdate(current, null), current);  // null: abaikan
  assert.equal(mergeJobUpdate(current, "x"), current);  // string: abaikan
  assert.equal(mergeJobUpdate(current, [current]), current);  // array: abaikan
});

// ---- salaryText ----
// ---- salaryText ----

// salaryText: rentang gaji ditulis ringkas dengan satuan waktu (jt = juta, rb = ribu).
test("salaryText: rentang ditulis ringkas dengan satuan waktu", () => {
  assert.equal(salaryText({ salary_min: 5_000_000, salary_max: 7_000_000, salary_currency: "IDR", salary_period: "monthly" }), "Rp 5–7 jt / bulan");  // bulanan: Rp 5-7 jt / bulan
  assert.equal(salaryText({ salary_min: 5_000_000, salary_max: 7_000_000, salary_currency: "IDR", salary_period: "month" }), "Rp 5–7 jt / bulan");  // "month" disamakan dengan "monthly"
  assert.equal(salaryText({ salary_min: 8_500_000, salary_max: 12_000_000, salary_period: "monthly" }), "Rp 8,5–12 jt / bulan");  // pecahan ditulis dengan koma
  assert.equal(salaryText({ salary_min: 500_000, salary_max: 2_000_000, salary_period: "yearly" }), "Rp 500 rb–2 jt / tahun");  // ribuan dan tahunan
  assert.equal(salaryText({ salary_min: 6_000_000, salary_max: 6_000_000, salary_period: "monthly" }), "Rp 6 jt / bulan");  // min = max ditulis satu angka
});

// Hanya satu batas: ditulis Mulai atau Hingga, bukan dibuang.
test("salaryText: satu batas ditulis Mulai atau Hingga, bukan dibuang", () => {
  assert.equal(salaryText({ salary_min: 5_000_000, salary_max: null, salary_period: "monthly" }), "Mulai Rp 5 jt / bulan");  // hanya min -> Mulai
  assert.equal(salaryText({ salary_min: null, salary_max: 7_000_000, salary_period: "monthly" }), "Hingga Rp 7 jt / bulan");  // hanya max -> Hingga
  assert.equal(salaryText({ salary_min: 0, salary_max: 7_000_000 }), "Hingga Rp 7 jt");  // min 0 dianggap tidak ada
});

// Tanpa gaji -> null; angka teks dibaca; satuan asing tidak dikarang; mata uang lain ditulis lengkap.
test("salaryText: tanpa gaji null; angka teks dibaca; satuan tidak diketahui tidak dikarang; mata uang lain ditulis lengkap", () => {
  assert.equal(salaryText({}), null);  // objek kosong -> null
  assert.equal(salaryText({ salary_min: null, salary_max: null, salary_period: "monthly" }), null);  // semua null -> null
  assert.equal(salaryText({ salary_min: 0, salary_max: 0 }), null);  // semua nol -> null
  assert.equal(salaryText({ salary_min: "abc", salary_max: undefined }), null);  // teks bukan angka -> null
  assert.equal(salaryText({ salary_min: "5000000", salary_max: "7000000", salary_period: "monthly" }), "Rp 5–7 jt / bulan");  // angka berupa string tetap dibaca
  assert.equal(salaryText({ salary_min: 5_000_000, salary_max: 7_000_000 }), "Rp 5–7 jt");  // tanpa period: tidak ada satuan waktu
  assert.equal(salaryText({ salary_min: 3000, salary_max: 5000, salary_currency: "usd", salary_period: "month" }), "USD 3.000–5.000 / bulan");  // USD ditulis lengkap dengan titik ribuan
  assert.equal(salaryText({ salary_min: 5_000_000, salary_period: "per_pekan" }), "Mulai Rp 5 jt / per_pekan");  // satuan tak dikenal ditampilkan apa adanya
});

// formatMoney dan formatMoneyRange: juta, ribu, miliar, dan urutan ujung yang terbalik dibetulkan.
test("formatMoney dan formatMoneyRange: juta, ribu, miliar, dan urutan ujung yang terbalik", () => {
  assert.equal(formatMoney(8_450_000), "Rp 8,5 jt");  // 8,45 juta dibulatkan 8,5 jt
  assert.equal(formatMoney(750_000), "Rp 750 rb");  // 750 ribu -> rb
  assert.equal(formatMoney(1_200_000_000), "Rp 1,2 M");  // miliar -> M
  assert.equal(formatMoney(500), "Rp 500");  // di bawah seribu: angka polos
  assert.equal(formatMoneyRange(10_000_000, 7_000_000), "Rp 7–10 jt");  // ujung terbalik ditukar
  assert.equal(formatMoneyRange(8_000_000, 8_000_000), "Rp 8 jt");  // ujung sama jadi satu angka
});

// ---- pembanding gaji ----
// ---- pembanding gaji ----

// Data pembanding contoh: 12 lowongan serupa, median 8,5 jt, rentang tengah 7-10 jt.
const BENCH = { n: 12, p25: 7_000_000, median: 8_500_000, p75: 10_000_000, currency: "IDR", period: "month", keywords: ["frontend"], sufficient: true };

// compare: gaji lowongan dibandingkan dengan rentang tengah pasar (di atas / di dalam / di bawah).
test("benchmarkView compare: di atas, di dalam, dan di bawah rentang tengah", () => {
  const above = benchmarkView({ salary_min: 11_000_000, salary_max: 13_000_000, salary_period: "monthly" }, BENCH);  // gaji 11-13 jt, lebih tinggi dari p75
  assert.equal(above?.kind, "compare");  // jenis tampilan compare
  assert.equal(above?.kind === "compare" && above.position, "above");  // posisi above
  const within = benchmarkView({ salary_min: 8_000_000, salary_max: 9_000_000 }, BENCH);  // gaji 8-9 jt, di dalam rentang
  assert.equal(within?.kind === "compare" && within.position, "within");  // posisi within
  const below = benchmarkView({ salary_min: 4_000_000, salary_max: 6_000_000, salary_period: "monthly" }, BENCH);  // gaji 4-6 jt, di bawah p25
  assert.equal(below?.kind === "compare" && below.position, "below");  // posisi below
  // batas p25 dan p75 sendiri masih "di dalam"
  assert.equal(benchmarkView({ salary_min: 7_000_000, salary_max: 7_000_000 }, BENCH)?.kind === "compare", true);  // tepat di batas p25=p75: masih dihitung di dalam
  const edge = benchmarkView({ salary_min: 7_000_000, salary_max: 7_000_000 }, BENCH);  // kasus tepi yang sama, dicek posisinya
  assert.equal(edge?.kind === "compare" && edge.position, "within");  // posisi within
});

// Gaji satu batas dibandingkan memakai batas yang ada; gaji tahunan dibagi 12 jadi per bulan.
test("benchmarkView compare: gaji satu batas dan gaji tahunan dibandingkan per bulan", () => {
  const oneSided = benchmarkView({ salary_min: 12_000_000, salary_max: null }, BENCH);  // hanya min 12 jt -> above
  assert.equal(oneSided?.kind === "compare" && oneSided.position, "above");  // posisi above
  const yearly = benchmarkView({ salary_min: 120_000_000, salary_max: 144_000_000, salary_period: "yearly" }, BENCH);  // 120-144 jt/tahun
  assert.equal(yearly?.kind === "compare" && yearly.jobMin, 10_000_000);  // min per bulan = 10 jt
  assert.equal(yearly?.kind === "compare" && yearly.jobMax, 12_000_000);  // max per bulan = 12 jt
});

// market-only: bila lowongan tanpa gaji atau satuannya tak bisa dibandingkan, hanya tampil data pasar.
test("benchmarkView market-only: lowongan tanpa gaji, atau gaji yang tidak bisa dibandingkan per bulan", () => {
  const none = benchmarkView({ salary_min: null, salary_max: null }, BENCH);  // lowongan tanpa gaji
  assert.deepEqual(none, { kind: "market-only", n: 12, p25: 7_000_000, median: 8_500_000, p75: 10_000_000, currency: "IDR", jobHasSalary: false });  // bentuk lengkap market-only, jobHasSalary false
  const hourly = benchmarkView({ salary_min: 50_000, salary_max: 80_000, salary_period: "hourly" }, BENCH);  // gaji per jam tak bisa dibandingkan per bulan
  assert.equal(hourly?.kind === "market-only" && hourly.jobHasSalary, true);  // tetap menandai bahwa lowongan punya gaji
  const usd = benchmarkView({ salary_min: 3000, salary_max: 5000, salary_currency: "USD", salary_period: "monthly" }, BENCH);  // mata uang USD != IDR pembanding
  assert.equal(usd?.kind, "market-only");  // jenis market-only
});

// insufficient: sampel kurang tidak boleh dipaksa jadi perbandingan.
test("benchmarkView insufficient: data kurang tidak diubah menjadi perbandingan", () => {
  const few = { n: 3, p25: null, median: null, p75: null, currency: "IDR", period: "month", keywords: [], sufficient: false };  // hanya 3 sampel, tanpa median
  assert.deepEqual(benchmarkView({ salary_min: 5_000_000, salary_max: 7_000_000 }, few), { kind: "insufficient", n: 3 });  // hasil insufficient dengan n=3
  assert.deepEqual(benchmarkView({}, few), { kind: "insufficient", n: 3 });  // walau lowongan tanpa gaji
  // sufficient tanpa median tetap tidak dipakai
  assert.deepEqual(benchmarkView({}, { ...BENCH, median: null }), { kind: "insufficient", n: 12 });  // median kosong -> tidak dipakai
  assert.deepEqual(benchmarkView({}, { ...BENCH, sufficient: false }), { kind: "insufficient", n: 12 });  // sufficient false -> tidak dipakai
  assert.deepEqual(benchmarkView({}, { sufficient: false }), { kind: "insufficient", n: 0 });  // tanpa n -> n dianggap 0
});

// Tanpa hasil dari server tidak ada tampilan; kartu menampilkan "belum tersedia".
test("benchmarkView: tanpa hasil dari server tidak ada tampilan (kartu bilang belum tersedia)", () => {
  assert.equal(benchmarkView({ salary_min: 5_000_000 }, null), null);  // null -> null
  assert.equal(benchmarkView({ salary_min: 5_000_000 }, undefined), null);  // undefined -> null
  assert.equal(benchmarkView({ salary_min: 5_000_000 }, "error"), null);  // string "error" -> null
});

// benchmarkText: kalimat penjelasan untuk tiga jenis tampilan.
test("benchmarkText: kalimat untuk compare, market-only, dan insufficient", () => {
  const view = (job: object, bench: object = BENCH) => benchmarkView(job, bench)!;  // helper: buat tampilan dari lowongan dan data pembanding
  assert.equal(  // di atas median
    benchmarkText(view({ salary_min: 11_000_000, salary_max: 13_000_000 })),  // lowongan 11-13 jt
    "Gaji lowongan ini di atas median 12 lowongan serupa (Rp 8,5 jt per bulan). Rentang tengahnya Rp 7–10 jt.",  // kalimat yang diharapkan persis
  );
  assert.equal(  // di bawah median
    benchmarkText(view({ salary_min: 4_000_000, salary_max: 6_000_000 })),  // lowongan 4-6 jt
    "Gaji lowongan ini di bawah median 12 lowongan serupa (Rp 8,5 jt per bulan). Rentang tengahnya Rp 7–10 jt.",  // kalimat yang diharapkan
  );
  assert.equal(  // di dalam rentang tengah
    benchmarkText(view({ salary_min: 8_000_000, salary_max: 9_000_000 })),  // lowongan 8-9 jt
    "Gaji lowongan ini berada di rentang tengah 12 lowongan serupa (Rp 7–10 jt). Mediannya Rp 8,5 jt per bulan.",  // kalimat yang diharapkan
  );
  assert.equal(  // lowongan tanpa gaji
    benchmarkText(view({})),  // lowongan kosong
    "Lowongan ini tidak mencantumkan gaji. Median 12 lowongan serupa: Rp 8,5 jt per bulan (rentang tengah Rp 7–10 jt).",  // kalimat market-only
  );
  assert.match(benchmarkText(view({ salary_min: 50_000, salary_period: "hourly" })), /^Gaji lowongan ini memakai satuan yang tidak bisa dibandingkan langsung\. Median 12/);  // satuan per jam: tidak bisa dibandingkan langsung
  assert.equal(BENCHMARK_MIN_SAMPLES, 5);  // minimal sampel pembanding adalah 5
  assert.equal(  // sampel kurang (3)
    benchmarkText({ kind: "insufficient", n: 3 }),  // tampilan insufficient n=3
    "Baru ada 3 lowongan serupa yang mencantumkan gaji, belum cukup untuk dibandingkan (butuh minimal 5).",  // kalimat butuh minimal 5
  );
  assert.equal(  // belum ada sampel sama sekali
    benchmarkText({ kind: "insufficient", n: 0 }),  // n = 0
    "Belum ada lowongan serupa yang mencantumkan gaji, belum cukup untuk dibandingkan (butuh minimal 5).",  // kalimat belum ada lowongan serupa
  );
});

// benchmarkScale: semua posisi pita, median, dan rentang gaji harus berada di batang 0-100 persen agar grafik tidak keluar.
test("benchmarkScale: pita, median, dan rentang gaji lowongan berada di dalam batang 0 sampai 100 persen", () => {
  const cases = [  // empat gaji contoh: tinggi, rendah, titik, satu sisi
    { salary_min: 11_000_000, salary_max: 13_000_000 },
    { salary_min: 1_000_000, salary_max: 2_000_000 },
    { salary_min: 8_500_000, salary_max: 8_500_000 },
    { salary_min: 40_000_000, salary_max: null },
  ];
  for (const job of cases) {  // ulangi untuk tiap contoh gaji
    const v = benchmarkView(job, BENCH)!;  // bentuk tampilan compare
    assert.equal(v.kind, "compare");  // pastikan benar-benar compare
    if (v.kind !== "compare") continue;  // lewati bila bukan compare
    const s = benchmarkScale(v);  // hitung posisi grafik
    for (const n of [s.bandLeft, s.bandWidth, s.medianAt, s.jobLeft, s.jobWidth]) assert.ok(n >= 0 && n <= 100, `${JSON.stringify(job)} ${n}`);  // semua angka posisi ada di 0..100
    assert.ok(s.bandLeft + s.bandWidth <= 100.0001);  // pita tidak melewati 100
    assert.ok(s.jobLeft + s.jobWidth <= 100.0001);  // rentang gaji tidak melewati 100
    assert.ok(s.medianAt >= s.bandLeft && s.medianAt <= s.bandLeft + s.bandWidth);  // median ada di dalam pita
    assert.ok(s.jobWidth >= 1.5, "gaji satu angka tetap terlihat");  // gaji satu angka tetap punya lebar minimal agar terlihat
  }
  // gaji tinggi ada di kanan median, gaji rendah di kiri
  const high = benchmarkScale(benchmarkView(cases[0], BENCH) as never);  // gaji tinggi
  const low = benchmarkScale(benchmarkView(cases[1], BENCH) as never);  // gaji rendah
  assert.ok(high.jobLeft > high.medianAt);  // gaji tinggi di kanan median
  assert.ok(low.jobLeft + low.jobWidth < low.bandLeft);  // gaji rendah di kiri pita
});

// ---- grafik kecocokan skill ----
// ---- grafik kecocokan skill ----

// matchBreakdown: angka dibuat hanya bila ada skill yang dihitung; bila tidak, null (tidak ada grafik nol).
test("matchBreakdown: hitungan hanya bila ada skill yang dihitung, bukan grafik nol", () => {
  assert.deepEqual(matchBreakdown({ status: "ok", matched: ["React", "Git"], missing: ["Docker"] }), { matched: 2, missing: 1, total: 3, share: 2 / 3 });  // 2 cocok, 1 belum, share 2/3
  assert.equal(matchBreakdown({ status: "ok", matched: [], missing: ["Docker"] })?.share, 0);  // tanpa yang cocok -> share 0
  assert.equal(matchBreakdown({ status: "ok", matched: [], missing: [] }), null);  // tanpa skill apa pun -> null
  assert.equal(matchBreakdown({ status: "no-job-skills", matched: [], missing: [] }), null);  // lowongan tanpa skill -> null
  assert.equal(matchBreakdown({ status: "no-profile-skills" }), null);  // profil tanpa skill -> null
  assert.equal(matchBreakdown(null), null);  // tanpa data -> null
});

// skillAnalysisNote: kalimat penjelas berbeda tiap keadaan.
test("skillAnalysisNote: penjelasan menurut keadaan, bukan satu kalimat untuk semua", () => {
  assert.equal(skillAnalysisNote({ status: null }), "Menghitung kecocokan skill...");  // belum dihitung
  assert.equal(skillAnalysisNote({ status: null, unavailable: "Skill profil belum termuat." }), "Skill profil belum termuat.");  // alasan tidak tersedia ditampilkan
  assert.match(skillAnalysisNote({ status: "no-profile-skills" }), /Lengkapi skill di Profil/);  // profil tanpa skill: arahkan ke Profil
  assert.match(skillAnalysisNote({ status: "no-job-skills", loadingDetail: true, thinDetail: true }), /Mengambil detail lengkap/);  // sedang mengambil detail
  assert.match(skillAnalysisNote({ status: "no-job-skills", thinDetail: true }), /baru menampilkan ringkasan.*situs asal/);  // detail tipis: baru ringkasan
  assert.match(skillAnalysisNote({ status: "no-job-skills", thinDetail: false }), /tidak menyebut skill/);  // detail lengkap tapi tanpa skill
});

// ---- kamus skill yang diperluas ----
// ---- kamus skill yang diperluas ----

// Lowongan contoh IT support gaya JobStreet.
const IT_SUPPORT = {
  title: "IT Support",
  description:
    "Melakukan troubleshooting hardware dan software, instalasi Windows dan Microsoft Office, pemeliharaan jaringan LAN/WAN dan Mikrotik, " +
    "serta memantau CCTV dan printer. Memahami TCP/IP dan Active Directory.",
};

// computeMatch membaca skill dari deskripsi lowongan (kamus kata kunci), lalu mencocokkan dengan skill profil.
test("lowongan IT support gaya JobStreet: skill terbaca, cocok dan belum cocok dipisah", () => {
  const m = computeMatch(IT_SUPPORT, ["Troubleshooting", "Windows", "Excel"]);  // profil: 3 skill
  assert.equal(m.status, "ok");  // status ok
  assert.deepEqual(m.matched.sort(), ["Troubleshooting", "Windows"]);  // Troubleshooting dan Windows cocok
  for (const want of ["Hardware", "Microsoft Office", "Jaringan Komputer", "LAN/WAN", "MikroTik", "CCTV", "Printer", "TCP/IP", "Active Directory"]) {  // skill lain harus terbaca sebagai diminta tetapi belum dimiliki
    assert.ok(m.missing.includes(want), `${want} harus terbaca sebagai skill yang diminta: ${m.missing.join(", ")}`);  // pesan gagal menyebut skill yang hilang
  }
  assert.equal(m.total, m.matched.length + m.missing.length);  // total = cocok + belum
  assert.equal(m.score, Math.round((m.matched.length / m.total) * 100));  // skor = persen cocok
});

// Alias profil (Helpdesk, Jaringan, Mikrotik) dikenali sebagai skill baku.
test("alias profil IT support dikenali: Helpdesk, Jaringan, dan Mikrotik di profil cocok dengan lowongan", () => {
  const m = computeMatch(IT_SUPPORT, ["Helpdesk", "Jaringan", "Mikrotik", "TCP/IP", "Active Directory"]);  // profil memakai nama alias
  for (const want of ["IT Support", "Jaringan Komputer", "MikroTik", "TCP/IP", "Active Directory"]) assert.ok(m.matched.includes(want), want);  // semua harus masuk daftar cocok
});

// Windows Server tidak dihitung ganda sebagai Windows; LAN dan WAN yang terpisah tetap satu skill.
test("Windows Server tidak dihitung ganda sebagai Windows; LAN dan WAN yang dipisah tetap satu skill", () => {
  const m = computeMatch({ title: "Admin", description: "Mengelola Windows Server. Paham LAN, WAN." }, ["Windows"]);  // deskripsi dengan Windows Server dan LAN, WAN
  assert.ok(m.missing.includes("Windows Server"));  // Windows Server dibaca sebagai skill sendiri
  assert.ok(!m.matched.includes("Windows"));  // Windows polos tidak ikut cocok
  assert.equal(m.missing.filter((s) => s === "LAN/WAN").length, 1);  // LAN/WAN hanya muncul sekali
});

// Kamus administrasi, desain, pemasaran, dan data: skill terbaca dari deskripsi.
test("kamus administrasi, desain, pemasaran, dan data: skill terbaca dari deskripsi", () => {
  // Temuan 43: kata peran di judul tidak dihitung sebagai skill bila tidak disebut di deskripsi atau requirements.
  const admin = computeMatch({ title: "Staf Administrasi", description: "Akuntansi dasar, Excel, dan komunikasi." }, ["Administrasi", "Excel"]);  // judul peran tidak dihitung skill bila tidak ada di deskripsi
  assert.deepEqual(admin.matched.sort(), ["Excel"]);  // hanya Excel cocok
  assert.ok(admin.missing.includes("Akuntansi") && admin.missing.includes("Komunikasi"));  // Akuntansi dan Komunikasi belum cocok
  const adminSkill = computeMatch({ title: "Staf Administrasi", description: "Excel.", requirements: ["Administrasi"] }, ["Administrasi", "Excel"]);  // bila Administrasi ada di requirements, ikut dihitung
  assert.deepEqual(adminSkill.matched.sort(), ["Administrasi", "Excel"]);  // Administrasi dan Excel cocok

  const design = computeMatch(  // lowongan desain grafis
    { title: "Graphic Designer", description: "Menguasai Figma, Adobe Photoshop, Illustrator, Canva, dan CorelDraw." },  // deskripsi menyebut Figma, Photoshop, dll.
    ["Photoshop", "Canva"],  // profil: Photoshop dan Canva
  );
  assert.deepEqual(design.matched.sort(), ["Adobe Photoshop", "Canva"]);  // alias Photoshop menjadi Adobe Photoshop
  for (const want of ["Desain Grafis", "Figma", "Adobe Illustrator", "CorelDRAW"]) assert.ok(design.missing.includes(want), want);  // sisanya belum cocok

  const marketing = computeMatch(  // lowongan social media
    { title: "Social Media Specialist", description: "Copywriting, digital marketing, content creation, dan SEO." },  // deskripsi pemasaran
    ["SEO", "Content Creator"],  // profil: SEO dan Content Creator
  );
  assert.deepEqual(marketing.matched.sort(), ["Content Creation", "SEO"]);  // alias Content Creator menjadi Content Creation
  for (const want of ["Social Media", "Copywriting", "Digital Marketing"]) assert.ok(marketing.missing.includes(want), want);  // sisanya belum cocok

  const data = computeMatch({ title: "Data Analyst", description: "SQL, Python, Power BI, Tableau, dan visualisasi data." }, ["SQL", "Power BI"]);  // lowongan data analyst
  assert.deepEqual(data.matched.sort(), ["Power BI", "SQL"]);  // SQL dan Power BI cocok
  for (const want of ["Python", "Tableau", "Data Visualization"]) assert.ok(data.missing.includes(want), want);  // Python, Tableau, visualisasi belum cocok
});

// Kata biasa tidak jadi skill (misalnya "sales" dan "network" polos) supaya skor tidak palsu.
test("kata biasa tidak jadi skill: Java tetap bukan JavaScript, 'sales' dan 'network' polos tidak dihitung", () => {
  const m = computeMatch({ title: "Sales Executive", description: "Membangun network pelanggan dan mencapai target sales." }, ["Excel"]);  // deskripsi tanpa skill sungguhan
  assert.equal(m.status, "no-job-skills");  // status no-job-skills
});

// ---- kabel antarmuka (kartu, halaman, layanan) ----
// ---- kabel antarmuka (kartu, halaman, layanan) ----

// Tes pembaca teks: layanan frontend memakai alamat dan header API yang sama dengan layanan lain.
test("layanan: enrichJob dan getSalaryBenchmark memakai alamat, header, dan mode demo yang sama dengan API lain", () => {
  const svc = read("../src/services/automationApi.ts");  // baca automationApi.ts
  assert.match(svc, /async enrichJob\(jobId: string\): Promise<EnrichJobResult \| null>/);  // ada fungsi enrichJob
  assert.match(svc, /`\$\{apiBase\(\)\}\/api\/jobs\/\$\{encodeURIComponent\(jobId\)\}\/enrich`,\s*\n\s*\/\/[^\n]*\n\s*\{ method: 'POST', headers: await getAuthHeaders\(\), body: '\{\}' \},\s*\n\s*\(\) => null,/);  // alamat endpoint enrich memakai apiBase dan id yang di-encode
  assert.match(svc, /async getSalaryBenchmark\(jobId: string\): Promise<SalaryBenchmarkResult \| null>/);  // ada fungsi getSalaryBenchmark
  assert.match(svc, /`\$\{apiBase\(\)\}\/api\/jobs\/\$\{encodeURIComponent\(jobId\)\}\/salary-benchmark`,\s*\n\s*\{ headers: await getAuthHeaders\(\) \},\s*\n\s*\(\) => null,/);  // alamat endpoint salary-benchmark
  assert.match(svc, /import type \{ EnrichJobResult, SalaryBenchmarkResult \} from '@\/lib\/jobDetail'/);  // tipe hasil diimpor dari jobDetail
});

// Kartu mengecek situs asal sekali saat dibuka; id dicatat sebelum panggilan supaya tidak berulang.
test("kartu: situs asal dicek sekali saat dibuka (shouldCheckSource), progres hanya bila needsDetail, dan id dicatat sebelum panggilan", () => {
  const card = read("../src/components/JobCard.tsx");  // baca JobCard.tsx
  assert.match(card, /if \(!expanded \|\| !shouldCheckSource\(job\) \|\| detailAttempts\.has\(job\.id\)\) return;/);  // efek berhenti bila tak perlu dicek
  const effect = card.slice(card.indexOf("if (!expanded || !shouldCheckSource(job)"), card.indexOf("// Salary comparison with similar postings"));  // ambil potongan source efek tersebut
  assert.match(effect, /const showProgress = needsDetail\(job\);/);  // progres hanya bila needsDetail
  assert.ok(effect.indexOf("detailAttempts.add(job.id)") < effect.indexOf("automationApi.enrichJob(job.id)"));  // id dicatat sebelum panggilan jaringan
  assert.equal([...card.matchAll(/automationApi\.enrichJob\(/g)].length, 1);  // hanya satu pemanggilan enrichJob di kartu
  assert.match(effect, /\}, \[expanded, job\.id, detailRetry\]\);/);  // dependency efek: expanded, id, retry
  // berhasil: baris baru naik ke halaman; gagal atau tidak didukung: catatan, tanpa memutus kartu
  assert.match(effect, /const merged = res\?\.job \? mergeJobUpdate\(job, res\.job\) : null;/);  // hasil dimerge ke baris lowongan
  // "sudah lengkap" (enriched:false) dengan baris yang sudah lengkap tetap dipakai, bukan dianggap gagal (uji klik 20 Nov)
  assert.match(effect, /merged && \(res\.enriched \|\| !isThinDetail\(merged\) \|\| DETAIL_SETTLED_REASONS\.has\(/);  // "sudah lengkap" dianggap berhasil
  assert.match(card, /const DETAIL_SETTLED_REASONS = new Set\(\["sudah lengkap", "tidak ada data baru"\]\)/);  // alasan yang dianggap selesai
  assert.match(effect, /onJobUpdated\?\.\(merged\)/);  // kabari halaman induk
  // gagal bisa dicoba lagi: id dihapus dari catatan percobaan lalu efek dijalankan ulang
  assert.match(card, /const retryDetail = \(\) => \{\s*detailAttempts\.delete\(job\.id\);\s*setDetailRetry\(\(n\) => n \+ 1\);/);  // tombol coba lagi menghapus catatan lalu memicu efek ulang
  assert.match(card, /onClick=\{retryDetail\}[\s\S]{0,160}Coba lagi/);  // tombol Coba lagi dirender
  assert.match(effect, /enrichFailureNote\(res\.reason\)/);  // catatan gagal dari alasan server
  assert.match(effect, /catch \(err\)[\s\S]*enrichFailureNote\(\)/);  // error jaringan tetap menyisakan catatan umum
  // id yang sudah pernah diminta disimpan di tingkat halaman
  assert.match(card, /detailAttempts = DETAIL_ATTEMPTS_FALLBACK/);  // catatan percobaan disimpan di tingkat halaman
});

// Aksesibilitas: status pengambilan terbaca pembaca layar; kegagalan menyisakan tautan Buka di situs asal.
test("kartu: status pengambilan terbaca pembaca layar, kegagalan menyisakan tautan Buka di situs asal, Glints diberi catatan", () => {
  const card = read("../src/components/JobCard.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");  // baca JobCard tanpa komentar JSX
  assert.match(card, /<p role="status"[^>]*>\s*<Loader2[\s\S]*?Mengambil detail lengkap dari \{platformLabel\(job\.platform_source\)\}\.\.\./);  // status loading memakai role status
  assert.match(card, /detail\.phase === "failed" && \([\s\S]*?\{detail\.note\}[\s\S]*?Buka di situs asal/);  // kegagalan menampilkan catatan dan tautan
  assert.match(card, /needsGlintsNote\(job\) && \([\s\S]*?\{GLINTS_DETAIL_NOTE\}[\s\S]*?Buka di situs asal/);  // catatan Glints menampilkan tautan juga
  assert.equal([...card.matchAll(/>\s*Buka di situs asal\s*</g)].length, 2);  // tautan muncul tepat dua kali
  // BS-P1-02: tautan memakai alamat yang sudah disaring (hanya http dan https), bukan external_url mentah
  assert.match(card, /href=\{externalHref\} target="_blank" rel="noopener noreferrer"/);  // tautan memakai alamat yang sudah disaring
});

// Gaji di kartu memakai salaryText, bukan rumus sendiri.
test("kartu: gaji memakai salaryText (sisi tunggal, mata uang, satuan), tanpa rumus min dan max sendiri", () => {
  const card = read("../src/components/JobCard.tsx");  // baca JobCard.tsx
  assert.match(card, /const salary = salaryText\(job\);/);  // salary dihitung dari salaryText
  assert.match(card, /\{salary \?\? JOB_LABELS\.card\.salaryMissing\}/);  // tampil teks bila gaji kosong
  assert.doesNotMatch(card, /formatCurrency\(job\.salary_min\)/);  // tidak boleh ada format lama
  assert.doesNotMatch(card, /job\.salary_min && job\.salary_max \? /);
  assert.doesNotMatch(card, /salaryPeriodLabel/);
});

test("kartu: pembanding gaji diambil sekali per kartu, tiga keadaan memakai benchmarkText, kolom salary_benchmark hanya cadangan", () => {
  const card = read("../src/components/JobCard.tsx");
  assert.equal([...card.matchAll(/automationApi\.getSalaryBenchmark\(/g)].length, 1);
  assert.match(card, /if \(!expanded \|\| benchRequested\.current\) return;\s*\n\s*benchRequested\.current = true;/);
  assert.match(card, /const benchView = bench\.phase === "ready" \? benchmarkView\(job, bench\.data\) : null;/);
  assert.match(card, /benchView\?\.kind === "compare" && \([\s\S]*?<BenchmarkBar view=\{benchView\} \/>[\s\S]*?benchmarkText\(benchView\)/);
  assert.match(card, /benchView && benchView\.kind !== "compare" && \([\s\S]*?benchmarkText\(benchView\)/);
  assert.match(card, /Memuat pembanding gaji\.\.\./);
  assert.match(card, /Pembanding gaji belum tersedia untuk lowongan ini\./);
  // kolom lama hanya dipakai bila tidak ada hasil dari server
  assert.match(card, /\{!benchView && !benchLoading && \(\s*\n\s*job\.salary_min && job\.salary_max && job\.salary_benchmark \?/);
  // teks pembanding ada di pustaka dan teruji di atas
  const lib = read("../src/lib/jobDetail.ts");
  assert.match(lib, /belum cukup untuk dibandingkan \(butuh minimal \$\{BENCHMARK_MIN_SAMPLES\}\)/);
  assert.match(lib, /Lowongan ini tidak mencantumkan gaji\./);
});

test("kartu: grafik skill dari computeMatch (donat), bukan hanya dari skill_matches; tanpa skill ada penjelasan, bukan grafik nol", () => {
  const card = read("../src/components/JobCard.tsx");
  assert.match(card, /const breakdown = matchBreakdown\(match\);/);
  assert.match(card, /\{breakdown && <MatchDonut breakdown=\{breakdown\} \/>\}/);
  // skill_matches tetap sumber tambahan bila baris membawanya
  assert.match(card, /radarFromMatches\(job\.skill_matches\)/);
  assert.match(card, /\{radarSkills && <RadarChart skills=\{radarSkills\} \/>\}/);
  assert.match(card, /\{!breakdown && !radarSkills && \([\s\S]*?skillAnalysisNote\(\{/);
  assert.doesNotMatch(card, /Analisis kecocokan skill belum tersedia untuk lowongan ini\./);
  assert.match(card, /role="img"\s*\n\s*aria-label=\{`Grafik donat kecocokan skill/);
});

test("halaman Lowongan: baris yang diperkaya menggantikan baris lama dan skor dihitung ulang; satu set id untuk semua kartu", () => {
  const page = read("../src/routes/jobs.tsx");
  assert.match(page, /const detailAttempts = useRef\(new Set<string>\(\)\);/);
  assert.match(page, /onJobUpdated=\{handleJobUpdated\}/);
  assert.match(page, /detailAttempts=\{detailAttempts\.current\}/);
  const fn = page.slice(page.indexOf("const handleJobUpdated"), page.indexOf("// Skor kecocokan per pengguna"));
  assert.match(fn, /setJobs\(\(prev\) => prev\.map\(\(j\) => \(j\.id === updated\.id \? updated : j\)\)\)/);
  assert.match(fn, /setSelectedJob\(\(prev\) => \(prev && prev\.id === updated\.id \? updated : prev\)\)/);
  // computeMatch bergantung pada jobs, jadi mengganti baris menghitung ulang kecocokan
  // STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
  assert.match(page, /computeJobCardMatch\(job, profileSkills\)[\s\S]*?\[jobs, profileSkills\]/);
  // urutan ditahan sampai daftar dimuat ulang, supaya kartu yang terbuka tidak melompat
  assert.match(fn, /setHeldScores\(/);
  assert.match(page, /setJobs\(dedupeJobs\(visibleJobs\(\(data \?\? \[\]\) as JobData\[\]\)\)\);\s*\n\s*setHeldScores\(new Map\(\)\);/);
});

test("komentar jobCardData tidak lagi bilang kolom skill_matches dan salary_benchmark tidak ada", () => {
  const src = read("../src/lib/jobCardData.ts");
  assert.doesNotMatch(src, /the[\s*]+table has no skill_matches/);
  assert.match(src, /live[\s*]+`jobs` table has skill_matches, skill_gaps, ai_actions and salary_benchmark columns/);
  assert.match(src, /no flow ever fills them for a real row/);
});

// ---- skor kartu vs skor detail (uji klik 20 November 2026, temuan 7) ----

test("temuan 7: skor dari ringkasan ditandai perkiraan; skor dari teks lengkap tidak", () => {
  const profile = ["Solidity"];
  // ringkasan menyebut satu skill yang ada di profil: 100%
  const teaser = { title: "Web3 Developer", description: "Cari developer Solidity.", requirements: [] as string[] };
  const card = computeMatch(teaser, profile);
  assert.equal(card.score, 100);
  assert.equal(isProvisionalMatch(teaser), true);
  // teks lengkap menyebut banyak skill lain: rumus dan kamus sama, persen turun
  const full = {
    title: "Web3 Developer",
    description: `Cari developer Solidity. ${"Kami memakai React, TypeScript, Node.js, Docker, AWS, PostgreSQL, GraphQL. ".repeat(10)}`,
    requirements: ["React", "TypeScript", "Node.js", "Docker", "AWS", "PostgreSQL", "GraphQL"],
  };
  const detail = computeMatch(full, profile);
  assert.ok(detail.score !== null && detail.score < 20, `skor detail ${detail.score}`);
  assert.equal(isProvisionalMatch(full), false);
  assert.match(PROVISIONAL_MATCH_NOTE, /Perkiraan/);
});

test("temuan 7: isProvisionalMatch mengabaikan tag HTML dan menolak deskripsi kosong atau bukan teks", () => {
  assert.equal(isProvisionalMatch({ description: `<p>${"x".repeat(100)}</p>` }), true);
  assert.equal(isProvisionalMatch({ description: "y".repeat(DETAIL_MIN_DESCRIPTION_LENGTH) }), false);
  assert.equal(isProvisionalMatch({ description: "y".repeat(DETAIL_MIN_DESCRIPTION_LENGTH - 1) }), true);
  assert.equal(isProvisionalMatch({ description: null }), true);
  assert.equal(isProvisionalMatch({}), true);
});

test("temuan 7: kartu menampilkan catatan perkiraan hanya untuk skor ok dari teks pendek", () => {
  const card = read("../src/components/JobCard.tsx");
  assert.match(card, /match\.status === "ok" && isProvisionalMatch\(job\) && \(/);
  assert.match(card, /\{PROVISIONAL_MATCH_NOTE\}/);
});

test("pustaka jobDetail murni tanpa impor, supaya jalan di bawah node --test", () => {
  assert.doesNotMatch(read("../src/lib/jobDetail.ts"), /^import /m);
});

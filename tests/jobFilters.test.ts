// Tes unit dan pembacaan source untuk saringan, pencarian, dan keadaan kosong halaman Lowongan (src/lib/jobFilters.ts dan src/routes/jobs.tsx).
// Dijalankan dengan npm test (node:test). assert menghentikan kasus bila hasil berbeda dari harapan.
// Sebagian besar fungsi di sini fungsi murni (tanpa database), jadi bisa diuji langsung dengan data contoh.
// Perbandingan Laravel, Applify tidak memakai PHP: mirip unit test PHPUnit atas query scope dan helper tampilan.
import { test } from "node:test";
// Mode strict: equal memakai perbandingan ketat.
import assert from "node:assert/strict";
// readFileSync dipakai untuk memeriksa teks source halaman tanpa merender React.
import { readFileSync } from "node:fs";
// Impor semua fungsi dan teks konstan yang diuji; type hanya dipakai TypeScript.
import { isRealJobUrl, isSupportedJobSource, SUPPORTED_PORTAL_SOURCES, isTestSource, isVisibleJob, visibleJobs, jobSearchFilters, matchesJobSearch, searchTerms, JOBS_PAGE_LIMIT, TEST_LISTING_QUERY, isTestListingQuery, JOB_MAX_AGE_DAYS, freshSinceDate, freshJobsFilter, savedFilterEmpty, SAVED_EMPTY_TITLE, SAVED_EMPTY_TEXT, workplaceKind, matchesWorkplaceFilter, workplaceQueryFilter, jobsEmptyState, jobsEmptySubtitle, jobsListView, jobsPageSubtitle, SCANNER_BUTTON_LABEL, GENERIC_EMPTY_TITLE, GENERIC_EMPTY_TEXT, type JobsEmptyInput } from "../src/lib/jobFilters.ts";

// Menjamin: batas umur lowongan 30 hari dihitung dalam UTC.
// Kenapa penting: lowongan lama sudah tidak relevan, tetapi baris tanpa tanggal tidak boleh hilang.
// Input: tanggal tetap yang disuntikkan sebagai "sekarang".
// Harapan: tanggal batas dan teks saringan PostgREST sesuai.
test("freshSinceDate/freshJobsFilter: 30 hari ke belakang (UTC), baris tanpa posted_at tetap dimuat", () => {
  // Konstanta umur maksimum.
  assert.equal(JOB_MAX_AGE_DAYS, 30);
  // Tanggal tetap supaya hasil tes tidak berubah tiap hari.
  const now = new Date("2026-11-20T08:00:00.000Z");
  // 20 November dikurangi 30 hari.
  assert.equal(freshSinceDate(now), "2026-10-21");
  // Artinya: posted_at >= batas ATAU posted_at kosong (mirip WHERE ... OR ... IS NULL di SQL).
  assert.equal(freshJobsFilter(now), "posted_at.gte.2026-10-21,posted_at.is.null");
  // Uji pergantian bulan melewati Februari.
  assert.equal(freshSinceDate(new Date("2026-03-01T00:30:00.000Z")), "2026-01-30");
});

// Menjamin: halaman benar-benar memakai saringan umur saat membaca database.
// Kenapa penting: ini bagian Read pada CRUD lowongan.
// Input: teks source jobs.tsx.
// Harapan: kueri memfilter status aktif dan umur.
test("halaman Lowongan memasang saringan umur di kueri server", () => {
  // Baca file halaman sebagai teks.
  const src = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8");
  // eq = WHERE status = 'active'.
  assert.match(src, /\.eq\("status", "active"\)/);
  // or = tambahan syarat umur.
  assert.match(src, /\.or\(freshJobsFilter\(\)\)/);
});

// Fungsi bantu membaca file relatif terhadap file tes ini.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Menjamin: alamat lowongan yang wajar diterima.
// Kenapa penting: tombol lamar harus membuka halaman sungguhan.
// Input: alamat https, http, dan alamat dengan spasi.
// Harapan: semuanya true.
test("alamat lowongan asli: http dan https dengan host sungguhan", () => {
  // Alamat https biasa.
  assert.equal(isRealJobUrl("https://www.jobstreet.co.id/id/job/12345"), true);
  // Alamat http dengan parameter kueri.
  assert.equal(isRealJobUrl("http://careers.example-corp.com/apply?id=7"), true);
  // Spasi di ujung dipangkas.
  assert.equal(isRealJobUrl("  https://boards.greenhouse.io/acme/jobs/1  "), true);
});

// Menjamin: alamat lingkungan uji ditolak.
// Kenapa penting: data uji tidak boleh muncul ke pengguna.
// Input: daftar alamat loopback dan layanan tiruan.
// Harapan: semuanya false.
test("alamat uji dibuang: localhost, 127.0.0.1, httpbin, dan sejenisnya", () => {
  // for...of mengulang satu assert untuk tiap alamat.
  for (const u of [
    "http://127.0.0.1:3000/job/1",
    "http://127.1.2.3/job",
    "http://localhost:5173/jobs/2",
    "https://app.localhost/x",
    "https://httpbin.org/forms/post",
    "http://httpbin.local/get",
    "https://eu.httpbin.org/anything",
    "http://[::1]:8080/a",
    "http://0.0.0.0/a",
    "https://mock.test/job",
  ]) {
    // Argumen ketiga (u) muncul di pesan galat supaya tahu alamat mana yang lolos.
    assert.equal(isRealJobUrl(u), false, u);
  }
});

// Menjamin: nilai kosong, bukan teks, atau protokol lain ditolak.
// Kenapa penting: protokol seperti javascript: bisa menjalankan kode berbahaya (XSS) bila dijadikan tautan.
// Input: undefined, null, angka, teks rusak, ftp, mailto, dan lainnya.
// Harapan: semuanya false.
test("alamat kosong, rusak, atau bukan http(s) dibuang", () => {
  // Daftar nilai tidak sah dalam satu larik.
  for (const u of [undefined, null, "", "   ", 42, "bukan url", "/jobs/1", "ftp://files.example.com/a", "javascript:alert(1)", "mailto:hr@acme.com", "https://"]) {
    // String(u) agar nilai apa pun bisa dicetak.
    assert.equal(isRealJobUrl(u), false, String(u));
  }
});

// Menjamin: pemeriksaan memakai nama host, bukan sekadar potongan teks.
// Kenapa penting: menghindari penolakan salah dan tipuan alamat.
// Input: host yang mirip kata uji dan alamat dengan userinfo.
// Harapan: host asli menentukan hasil.
test("host asli yang namanya mirip tetap lolos (tidak asal mencocokkan potongan teks)", () => {
  // Hanya mirip nama, tetap sah.
  assert.equal(isRealJobUrl("https://localhost-careers.com/a"), true);
  // Angka 127 sebagai bagian nama domain tetap sah.
  assert.equal(isRealJobUrl("https://www.127hours.com/a"), true);
  // userinfo tidak boleh menipu pemeriksaan host
  // Teks sebelum tanda @ bukan host.
  assert.equal(isRealJobUrl("http://localhost@acme.com/a"), true);
  // Host setelah @ adalah host uji, jadi ditolak.
  assert.equal(isRealJobUrl("http://acme.com@localhost/a"), false);
});

// Menjamin: label sumber uji dikenali apa pun huruf dan spasinya.
// Kenapa penting: lowongan tiruan tidak boleh dihitung.
// Input: variasi nama sumber uji dan sumber biasa.
// Harapan: true hanya untuk sumber uji.
test("sumber uji dibuang: e2e-mock dan httpbin, tanpa membedakan huruf", () => {
  // Bentuk dasar.
  assert.equal(isTestSource("e2e-mock"), true);
  // Huruf besar tidak berpengaruh.
  assert.equal(isTestSource("E2E-Mock"), true);
  // Sumber uji kedua.
  assert.equal(isTestSource("httpbin"), true);
  // Spasi dipangkas.
  assert.equal(isTestSource(" httpbin "), true);
  // Sumber asli dan nilai aneh bukan sumber uji.
  for (const s of ["linkedin", "jobstreet", "glints", "web", "", null, undefined, 3]) assert.equal(isTestSource(s), false, String(s));
});

// Menjamin: lowongan tampil hanya bila semua syarat terpenuhi.
// Kenapa penting: ini filter utama daftar yang dilihat pengguna.
// Input: satu baris baik dan beberapa baris yang masing-masing melanggar satu syarat.
// Harapan: hanya baris baik yang tersisa.
test("lowongan terlihat hanya bila aktif, beralamat asli, dan bukan dari sumber uji", () => {
  // Baris contoh yang valid.
  const ok = { id: "ok", status: "active", external_url: "https://jobs.lever.co/acme/1", platform_source: "lever" };
  // Daftar baris seperti hasil SELECT tabel jobs.
  const rows = [
    ok,
    // Spread menyalin objek lalu menimpa satu kolom: status tidak aktif.
    { ...ok, id: "tak-aktif", status: "closed" },
    // Tanpa alamat.
    { ...ok, id: "tanpa-url", external_url: null },
    // Alamat uji.
    { ...ok, id: "host-uji", external_url: "http://127.0.0.1:4010/job" },
    // Host layanan tiruan.
    { ...ok, id: "httpbin", external_url: "https://httpbin.org/post" },
    // Sumber uji.
    { ...ok, id: "sumber-uji", platform_source: "e2e-mock" },
    // Sumber uji kedua.
    { ...ok, id: "sumber-httpbin", platform_source: "httpbin" },
  ];
  // filter lalu map: ambil id baris yang lolos.
  assert.deepEqual(visibleJobs(rows).map((r) => r.id), ["ok"]);
  // Baris baik dinyatakan terlihat.
  assert.equal(isVisibleJob(ok), true);
  // Status kosong dianggap tidak aktif.
  assert.equal(isVisibleJob({ ...ok, status: undefined }), false);
  // hitungan "N lowongan tersimpan" mengikuti hasil saringan, bukan jumlah baris di database
  // Jumlah mengikuti hasil saringan.
  assert.equal(visibleJobs(rows).length, 1);
});

// Menjamin: halaman memakai saringan ini dan tidak mengubah data.
// Kenapa penting: penyaringan tampilan tidak boleh menghapus data di database.
// Input: source jobs.tsx.
// Harapan: saringan dipakai, tidak ada tulis ke tabel jobs.
test("halaman Lowongan menyaring hasil database dan hitungannya mengikuti hasil saringan", () => {
  // Baca source halaman.
  const page = read("../src/routes/jobs.tsx");
  // Fungsi diimpor dari pustaka.
  assert.match(page, /from "@\/lib\/jobFilters"/);
  // Hasil kueri disaring lalu diduplikat-hilangkan sebelum disimpan ke state.
  assert.match(page, /setJobs\(dedupeJobs\(visibleJobs\(\(data \?\? \[\]\) as JobData\[\]\)\)\)/);
  // data uji di database tidak diubah: tidak ada tulis/hapus ke tabel jobs dari halaman
  // Halaman tidak melakukan Update, Delete, atau Create pada tabel jobs.
  assert.doesNotMatch(page, /from\("jobs"\)\s*\.(delete|update|insert|upsert)/);
  // hitungan header memakai daftar yang sudah disaring dan tergambar (BL-016: jumlah kartu, bukan jumlah baris termuat)
  // Jumlah di header = jumlah kartu yang tampil.
  assert.match(page, /shownCount: shownJobs\.length/);
  // Pola lama sudah tidak ada.
  assert.doesNotMatch(page, /\$\{jobs\.length\} lowongan ditemukan/);
});

// Menjamin: tiap kata pencarian wajib cocok di judul, perusahaan, atau lokasi.
// Kenapa penting: hasil cari harus relevan dan input pengguna tidak boleh merusak sintaks kueri.
// Input: teks kosong, karakter khusus, beberapa kata.
// Harapan: saringan per kata dan karakter sintaks dibuang.
test("pencarian lowongan: per kata, setiap kata wajib ada, karakter sintaks dibuang", () => {
  // Hanya spasi: tidak ada saringan.
  assert.deepEqual(jobSearchFilters("  "), []);
  // Karakter wildcard dan pemisah dibersihkan.
  assert.deepEqual(jobSearchFilters("%*,()"), []);
  // Koma dipecah menjadi kata terpisah.
  assert.deepEqual(searchTerms("Frontend Engineer, Ads"), ["Frontend", "Engineer", "Ads"]);
  // Satu saringan OR per kata; antar saringan digabung AND.
  assert.deepEqual(jobSearchFilters("Frontend Ads"), [
    // ilike = LIKE yang tidak peduli huruf besar kecil; * sebagai wildcard.
    "title.ilike.*Frontend*,company.ilike.*Frontend*,location.ilike.*Frontend*",
    "title.ilike.*Ads*,company.ilike.*Ads*,location.ilike.*Ads*",
  ]);
  // Paling banyak lima kata.
  assert.equal(searchTerms("a b c d e f g").length, 5);
  // Muatan halaman minimal 100 baris.
  assert.ok(JOBS_PAGE_LIMIT >= 100);
  // Lowongan contoh.
  const job = { title: "Frontend Engineer, Ads", company: "reddit", location: "Remote - United States" };
  // Teks persis judul cocok.
  assert.equal(matchesJobSearch(job, "Frontend Engineer, Ads"), true);
  // Kata boleh dari kolom berbeda.
  assert.equal(matchesJobSearch(job, "frontend reddit"), true);
  // Satu kata tidak ada, jadi gagal.
  assert.equal(matchesJobSearch(job, "frontend gojek"), false);
  // Pencarian kosong meloloskan semua.
  assert.equal(matchesJobSearch(job, ""), true);
});

// Menjamin: singkatan kota Indonesia dikenali dua arah.
// Kenapa penting: pengguna sering mengetik Jogja, Jaksel, atau Sby.
// Input: pasangan kata cari dan lokasi lowongan.
// Harapan: cocok di klien dan di saringan server.
test("pencarian lokasi memperluas alias kota Indonesia di kueri server dan pencocokan klien", () => {
  // Tabel kasus: [kata cari, lokasi].
  const cases = [
    // Yogyakarta.
    ["Jogja", "DI Yogyakarta"], ["Yogyakarta", "Jogja"], ["DIY", "Yogyakarta"],
    // Jakarta Selatan.
    ["Jaksel", "Jakarta Selatan"], ["Jakarta Selatan", "Jaksel"],
    // Wilayah Jakarta lainnya.
    ["Jakpus", "Jakarta Pusat"], ["Jakbar", "Jakarta Barat"], ["Jaktim", "Jakarta Timur"], ["Jakut", "Jakarta Utara"],
    // Jabodetabek sebagai payung.
    ["Jabodetabek", "Bekasi"], ["Jakarta", "Jabodetabek"], ["Bogor", "Jabodetabek"],
    ["Depok", "Jabodetabek"], ["Tangerang", "Jabodetabek"],
    // Surabaya dan Bandung.
    ["Sby", "Surabaya"], ["Surabaya", "Sby"], ["Bdg", "Bandung"], ["Bandung", "Bdg"],
    // Semarang dan Solo.
    ["Smg", "Semarang"], ["Semarang", "Smg"], ["Solo", "Surakarta"], ["Surakarta", "Solo"],
  // as const membuat larik hanya-baca bertipe literal.
  ] as const;
  // Destructuring tiap pasangan.
  for (const [query, location] of cases) {
    // Pencocokan klien harus true.
    assert.equal(matchesJobSearch({ title: "Staff", company: "Acme", location }, query), true, `${query} -> ${location}`);
    // Saringan server untuk kata yang sama.
    const filters = jobSearchFilters(query);
    // Satu kata menghasilkan satu saringan.
    assert.equal(filters.length, 1, query);
    // Saringan mencakup kolom lokasi.
    assert.match(filters[0], /location\.ilike\./, query);
  }
  // Kota yang tidak berhubungan tidak cocok.
  assert.equal(matchesJobSearch({ title: "Staff", company: "Acme", location: "Bandung" }, "Jaksel"), false);
  // Payung satu arah: kota anggota tidak saling menarik (review 25 Nov 2026).
  // Anggota payung tidak menarik anggota lain.
  assert.equal(matchesJobSearch({ title: "Staff", company: "Acme", location: "Jakarta" }, "Bogor"), false);
  // Contoh kedua dari aturan yang sama.
  assert.equal(matchesJobSearch({ title: "Staff", company: "Acme", location: "Bekasi" }, "Depok"), false);
  // Gabungan posisi dan singkatan lokasi.
  assert.equal(matchesJobSearch({ title: "Frontend", company: "Acme", location: "Jakarta Selatan" }, "Frontend Jaksel"), true);
});

// Menjamin: pencarian dikirim ke server.
// Kenapa penting: mencari hanya di data yang sudah dimuat akan melewatkan lowongan lama.
// Input: source jobs.tsx.
// Harapan: kueri memakai saringan pencarian dan tidak dibatasi 100.
test("halaman Lowongan mencari di server, bukan hanya di 100 baris terbaru", () => {
  // Baca source.
  const src = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8");
  // Saringan dibuat dari teks cari.
  assert.match(src, /jobSearchFilters\(search\)/);
  // Ditambahkan ke kueri.
  assert.match(src, /query = query\.or\(filter\)/);
  // Jumlah termuat diteruskan untuk teks keadaan kosong.
  assert.match(src, /loadedCount: jobs\.length/);
  // Batas lama tidak ada.
  assert.doesNotMatch(src, /\.limit\(100\)/);
});

// Uji E2E klik 20 November 2026 (temuan 17): saringan "Tersimpan" yang kosong memakai teks umum.
// Menjamin: daftar Tersimpan kosong punya petunjuk sendiri.
// Kenapa penting: pengguna baru perlu tahu cara menyimpan.
// Input: saringan saved tanpa simpanan.
// Harapan: judul dan teks khusus.
test("temuan 17: saringan Tersimpan tanpa lowongan tersimpan punya teks sendiri dengan petunjuk menyimpan", () => {
  // Panggil fungsi dengan objek keadaan.
  const copy = savedFilterEmpty({ filter: "saved", savedCount: 0, loadFailed: false });
  // Bandingkan seluruh isi objek.
  assert.deepEqual(copy, { title: SAVED_EMPTY_TITLE, text: SAVED_EMPTY_TEXT });
  // ?. mencegah galat bila nilainya null; teks lengkap diperiksa.
  assert.equal(`${copy?.title}. ${copy?.text}`, "Belum ada lowongan tersimpan. Tekan ikon simpan pada kartu lowongan untuk menyimpannya.");
});

// Menjamin: teks khusus hanya muncul di situasi yang tepat.
// Kenapa penting: pesan yang salah menyesatkan pengguna.
// Input: ada simpanan, gagal muat, atau saringan lain.
// Harapan: null (pakai teks umum).
test("saringan Tersimpan: teks umum tetap dipakai bila ada lowongan tersimpan, daftar gagal dimuat, atau saringan lain", () => {
  // ada yang tersimpan, kosongnya karena pencarian
  // Ada simpanan.
  assert.equal(savedFilterEmpty({ filter: "saved", savedCount: 3, loadFailed: false }), null);
  // gagal memuat: kosong belum tentu berarti belum menyimpan
  // Gagal memuat.
  assert.equal(savedFilterEmpty({ filter: "saved", savedCount: 0, loadFailed: true }), null);
  // Loop semua saringan selain saved.
  for (const filter of ["all", "remote", "hybrid", "onsite", "high-match"]) {
    // Semuanya null.
    assert.equal(savedFilterEmpty({ filter, savedCount: 0, loadFailed: false }), null, filter);
  }
});

// Menjamin: halaman merender keadaan kosong dari satu fungsi.
// Kenapa penting: satu sumber logika memudahkan perawatan.
// Input: source halaman dan pustaka.
// Harapan: judul, teks, tombol aksi, dan penanganan gagal muat ada.
test("halaman Lowongan memakai teks kosong Tersimpan, tanpa membuang teks umum dan keadaan belum ada lowongan", () => {
  // Baca source halaman.
  const src = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8");
  // keadaan kosong dibangun satu fungsi (jobsEmptyState), yang memanggil savedFilterEmpty dan menyimpan teks umum
  // Fungsi dipanggil dengan state halaman.
  assert.match(src, /jobsEmptyState\(\{[\s\S]*?filter: activeFilter,[\s\S]*?savedCount: savedJobs\.size,[\s\S]*?savedLoadFailed,/);
  // Judul dirender.
  assert.match(src, /\{emptyState\.title\}/);
  // Teks dirender.
  assert.match(src, /\{emptyState\.text\}/);
  // Tombol pemindai bersyarat.
  assert.match(src, /emptyState\.action === "scanner"/);
  // Tombol ke profil bersyarat.
  assert.match(src, /emptyState\.action === "profile"/);
  // Fungsi gabungan memanggil savedFilterEmpty.
  assert.match(readFileSync(new URL("../src/lib/jobFilters.ts", import.meta.url), "utf8"), /savedFilterEmpty\(\{ filter: input\.filter/);
  // kegagalan memuat daftar tersimpan dicatat, dan dibersihkan lagi saat berhasil
  // Gagal memuat ditandai.
  assert.match(src, /setSavedLoadFailed\(true\)/);
  // Tanda dihapus saat sukses.
  assert.match(src, /setSavedLoadFailed\(false\)/);
});

// Uji E2E klik 20 November 2026 (temuan 7): penyaring Remote dan 80% memberi teks umum tanpa petunjuk.
// Data dasar keadaan kosong; tiap tes menimpa sebagian dengan spread.
const emptyBase: JobsEmptyInput = {
  // Saringan yang aktif.
  filter: "all",
  searchQuery: "",
  // 200 lowongan termuat.
  loadedCount: 200,
  savedCount: 0,
  savedLoadFailed: false,
  // Profil punya skill.
  profileHasSkills: true,
  skillsError: "",
  // Jumlah lowongan yang punya skor.
  scoredCount: 120,
  // Skor tertinggi.
  topScore: 67,
};

// Menjamin: jenis tempat kerja dibaca dari kolom, atau ditebak hanya dari kata yang jelas.
// Kenapa penting: label salah membuat pelamar melamar pekerjaan yang tidak sesuai.
// Input: variasi penulisan kolom, lokasi, dan judul.
// Harapan: remote, on-site, hybrid, atau null.
test("temuan 7: workplaceKind membaca workplace_type seperti label kartu, dan hanya kata jelas bila kolom kosong", () => {
  // Nilai baku.
  assert.equal(workplaceKind({ workplace_type: "remote" }), "remote");
  // Spasi dan huruf besar dinormalkan.
  assert.equal(workplaceKind({ workplace_type: " Remote " }), "remote");
  // Penulisan On-Site.
  assert.equal(workplaceKind({ workplace_type: "On-Site" }), "on-site");
  // Tanpa tanda hubung.
  assert.equal(workplaceKind({ workplace_type: "onsite" }), "on-site");
  // Dengan garis bawah.
  assert.equal(workplaceKind({ workplace_type: "on_site" }), "on-site");
  // Hybrid.
  assert.equal(workplaceKind({ workplace_type: "hybrid" }), "hybrid");
  // nilai asing tidak ditebak, walau lokasinya menyebut remote
  // Nilai tak dikenal menghasilkan null.
  assert.equal(workplaceKind({ workplace_type: "flexible", location: "Remote" }), null);
  // kolom kosong: kata yang jelas di lokasi atau judul
  // Dari teks lokasi.
  assert.equal(workplaceKind({ workplace_type: null, location: "Remote - Indonesia" }), "remote");
  // WFH di judul berarti remote.
  assert.equal(workplaceKind({ workplace_type: "", title: "Customer Support (WFH)" }), "remote");
  // Hybrid dari lokasi.
  assert.equal(workplaceKind({ location: "Jakarta (Hybrid)" }), "hybrid");
  // Tidak ada petunjuk.
  assert.equal(workplaceKind({ location: "Jakarta", title: "Accountant" }), null);
  // kolom terisi mengalahkan teks lokasi
  // Kolom lebih dipercaya daripada teks.
  assert.equal(workplaceKind({ workplace_type: "on-site", location: "Remote" }), "on-site");
  // Tipe salah (angka) tidak membuat galat.
  assert.equal(workplaceKind({ workplace_type: 5 as unknown as string }), null);
});

// Menjamin: kunci saringan halaman dipetakan ke jenis tempat kerja.
// Kenapa penting: kunci "onsite" berbeda tulisan dengan nilai "on-site".
// Input: pasangan lowongan dan kunci saringan.
// Harapan: true hanya bila jenisnya sama.
test("temuan 7: matchesWorkplaceFilter memetakan kunci penyaring halaman, kunci lain tidak pernah lolos", () => {
  // Remote.
  assert.equal(matchesWorkplaceFilter({ workplace_type: "remote" }, "remote"), true);
  // Hybrid.
  assert.equal(matchesWorkplaceFilter({ workplace_type: "hybrid" }, "hybrid"), true);
  // onsite cocok dengan on-site.
  assert.equal(matchesWorkplaceFilter({ workplace_type: "on-site" }, "onsite"), true);
  // Huruf besar juga.
  assert.equal(matchesWorkplaceFilter({ workplace_type: "On-Site" }, "onsite"), true);
  // Jenis berbeda ditolak.
  assert.equal(matchesWorkplaceFilter({ workplace_type: "on-site" }, "remote"), false);
  // Kunci bukan tempat kerja selalu false.
  for (const key of ["all", "high-match", "saved", ""]) assert.equal(matchesWorkplaceFilter({ workplace_type: "remote" }, key), false, key);
});

// Tindak lanjut temuan 7: penyaring tempat kerja dijalankan di server, seperti kotak cari.
// Menjamin: saringan tempat kerja dibuat sebagai syarat kueri server.
// Kenapa penting: penyaringan di database mencakup semua lowongan, bukan hanya yang dimuat.
// Input: kunci saringan.
// Harapan: teks or PostgREST yang tepat, atau null.
test("temuan 7: workplaceQueryFilter membuat saringan or PostgREST per penyaring, null untuk yang bukan tempat kerja", () => {
  // Hanya mencocokkan kolom.
  assert.equal(workplaceQueryFilter("onsite"), "workplace_type.eq.on-site");
  // Remote juga menebak dari lokasi atau judul bila kolom kosong.
  assert.equal(
    workplaceQueryFilter("remote"),
    "workplace_type.eq.remote,and(workplace_type.is.null,or(location.ilike.*remote*,title.ilike.*remote*,location.ilike.*wfh*,title.ilike.*wfh*,location.ilike.*work from home*,title.ilike.*work from home*))",
  );
  // Pola yang sama untuk hybrid.
  assert.equal(
    workplaceQueryFilter("hybrid"),
    "workplace_type.eq.hybrid,and(workplace_type.is.null,or(location.ilike.*hybrid*,title.ilike.*hybrid*))",
  );
  // Kunci lain tidak menambah syarat.
  for (const key of ["all", "high-match", "saved", "", "Remote", "on-site"]) assert.equal(workplaceQueryFilter(key), null, key);
});

// Menjamin: hasil server tidak kehilangan baris yang diterima klien.
// Kenapa penting: dua lapis saringan harus konsisten.
// Input: baris contoh dan evaluator kecil atas teks saringan.
// Harapan: baris klien termasuk hasil server dan jumlahnya sesuai.
test("temuan 7: saringan server mencakup yang dipilih penyaring klien (nilai kolom persis, atau kolom kosong dengan kata di lokasi atau judul)", () => {
  // Evaluasi sederhana atas string saringan: setiap suku `kolom.operator.nilai` pada baris contoh.
  // Baris contoh dengan berbagai kombinasi kolom.
  const rows = [
    { workplace_type: "remote", location: "Jakarta", title: "Accountant" },
    { workplace_type: null, location: "Remote - Indonesia", title: "Engineer" },
    { workplace_type: null, location: "Jakarta", title: "Support (WFH)" },
    { workplace_type: null, location: "Bandung", title: "Hybrid Designer" },
    { workplace_type: "hybrid", location: "Jakarta", title: "PM" },
    { workplace_type: "on-site", location: "Remote", title: "Teller" },
    { workplace_type: "on-site", location: "Jakarta", title: "Teller" },
    { workplace_type: null, location: "Jakarta", title: "Admin" },
  ];
  // term mengevaluasi satu syarat kolom.operator.nilai (tiruan WHERE).
  const term = (row: Record<string, unknown>, t: string): boolean => {
    // Regex memecah menjadi kolom, operator, nilai.
    const m = t.match(/^(\w+)\.(eq|is|ilike)\.(.*)$/)!;
    // Ambil nilai kolom.
    const v = row[m[1]];
    // is null.
    if (m[2] === "is") return v === null;
    // eq = sama persis.
    if (m[2] === "eq") return v === m[3];
    // Buang tanda * untuk meniru ilike.
    const needle = m[3].replace(/\*/g, "").toLowerCase();
    // includes mencari potongan teks tanpa peduli huruf.
    return typeof v === "string" && v.toLowerCase().includes(needle);
  };
  // some = logika OR.
  const evalOr = (row: Record<string, unknown>, expr: string): boolean => splitTop(expr).some((p) => evalPart(row, p));
  // Evaluasi satu bagian ekspresi.
  const evalPart = (row: Record<string, unknown>, p: string): boolean =>
    // every = logika AND; fungsi ini rekursif untuk and() dan or() bersarang.
    p.startsWith("and(") ? splitTop(p.slice(4, -1)).every((q) => evalPart(row, q)) : p.startsWith("or(") ? evalOr(row, p.slice(3, -1)) : term(row, p);
  // splitTop memecah pada koma tingkat teratas saja.
  function splitTop(expr: string): string[] {
    // Tempat hasil pecahan.
    const out: string[] = [];
    // Penghitung kedalaman kurung dan posisi awal.
    let depth = 0, start = 0;
    // Telusuri tiap karakter.
    for (let i = 0; i < expr.length; i++) {
      // Kurung buka menambah kedalaman.
      if (expr[i] === "(") depth++;
      // Kurung tutup menguranginya.
      else if (expr[i] === ")") depth--;
      // Koma di luar kurung menjadi titik potong.
      else if (expr[i] === "," && depth === 0) { out.push(expr.slice(start, i)); start = i + 1; }
    }
    // Potongan terakhir.
    out.push(expr.slice(start));
    // Kembalikan daftar suku.
    return out;
  }
  // Uji tiga saringan.
  for (const key of ["remote", "hybrid", "onsite"]) {
    // Baris menurut server.
    const server = rows.filter((r) => evalOr(r, workplaceQueryFilter(key)!));
    // Baris menurut klien.
    const client = rows.filter((r) => matchesWorkplaceFilter(r, key));
    // Tiap baris klien harus ada di hasil server.
    for (const r of client) assert.ok(server.includes(r), `${key}: baris klien hilang di server: ${JSON.stringify(r)}`);
  }
  // Tiga baris remote.
  assert.equal(rows.filter((r) => evalOr(r, workplaceQueryFilter("remote")!)).length, 3);
  // Dua baris hybrid.
  assert.equal(rows.filter((r) => evalOr(r, workplaceQueryFilter("hybrid")!)).length, 2);
  // Dua baris di kantor.
  assert.equal(rows.filter((r) => evalOr(r, workplaceQueryFilter("onsite")!)).length, 2);
});

// Menjamin: pesan kosong menyebut jenis yang dicari.
// Kenapa penting: pengguna tahu mengapa kosong dan apa yang bisa dicoba.
// Input: saringan remote, hybrid, onsite tanpa hasil.
// Harapan: judul dan teks khusus, tanpa tombol pemindai.
test("temuan 7: keadaan kosong Remote, Hybrid, dan Di kantor (hasil server kosong) menyebut apa yang dicari dan apa yang dicoba", () => {
  // Remote dengan nol baris.
  const re = jobsEmptyState({ ...emptyBase, filter: "remote", loadedCount: 0 });
  // Judul khusus.
  assert.equal(re.title, "Belum ada lowongan remote");
  // Teks menjelaskan cakupan pencarian.
  assert.equal(re.text, 'Penyaring ini mencari di semua lowongan aktif, dan tidak ada yang berlabel Remote. Coba pilih "Semua".');
  // Bukan teks umum.
  assert.notEqual(re.title, GENERIC_EMPTY_TITLE);
  // action null berarti tanpa tombol.
  assert.equal(re.action, null, "bukan keadaan belum ada lowongan sama sekali, jadi tanpa tombol pemindai");
  // Hybrid dengan kata cari.
  const hy = jobsEmptyState({ ...emptyBase, filter: "hybrid", searchQuery: " web3 ", loadedCount: 0 });
  // Judul hybrid.
  assert.equal(hy.title, "Belum ada lowongan hybrid");
  // Kata cari dikutip setelah dipangkas.
  assert.equal(hy.text, 'Penyaring ini mencari di semua lowongan aktif, dan tidak ada yang berlabel Hybrid untuk pencarian "web3". Coba pilih "Semua" atau ganti kata kunci.');
  // Di kantor.
  const on = jobsEmptyState({ ...emptyBase, filter: "onsite", loadedCount: 0 });
  // Judulnya.
  assert.equal(on.title, "Belum ada lowongan di kantor");
  // Label yang dipakai.
  assert.match(on.text, /berlabel Di kantor\./);
  // ada lowongan termuat tetapi semuanya tersaring klien: teks umum, bukan klaim "tidak ada"
  // Bila ada baris termuat, tidak mengklaim "tidak ada".
  assert.deepEqual(jobsEmptyState({ ...emptyBase, filter: "remote", loadedCount: 5 }), { title: GENERIC_EMPTY_TITLE, text: GENERIC_EMPTY_TEXT, action: null });
});

// Menjamin: pesan saringan kecocokan 80% jujur soal data yang dihitung.
// Kenapa penting: pengguna tidak salah mengira seluruh database sudah diperiksa.
// Input: jumlah termuat, jumlah berskor, skor tertinggi.
// Harapan: angka muncul di teks dan catatan batas hanya bila penuh.
test("temuan 7: keadaan kosong 80% ke atas menyebut jumlah yang dihitung, skor tertinggi, dan batas muatan", () => {
  // Keadaan dengan 200 baris termuat.
  const s = jobsEmptyState({ ...emptyBase, filter: "high-match" });
  // Judul.
  assert.equal(s.title, "Belum ada kecocokan 80% ke atas");
  // Angka ditulis dalam teks.
  assert.match(s.text, /Dari 200 lowongan yang dimuat, 120 punya skor kecocokan dan yang tertinggi 67%\./);
  // Disebut batas muatan.
  assert.match(s.text, /hanya menghitung lowongan yang dimuat di layar \(paling banyak 200 yang terbaru\)\./);
  // Saran tindakan.
  assert.match(s.text, /cari nama skill atau posisi di kotak cari, atau lengkapi skill di Profil\./);
  // di bawah batas muatan, tidak ada catatan batas
  // Muatan kecil dengan kata cari.
  const small = jobsEmptyState({ ...emptyBase, filter: "high-match", loadedCount: 12, scoredCount: 5, topScore: 40, searchQuery: "web3" });
  // Kata cari ikut disebut.
  assert.match(small.text, /Dari 12 lowongan yang dimuat untuk pencarian "web3", 5 punya skor kecocokan dan yang tertinggi 40%\./);
  // Tanpa catatan batas.
  assert.doesNotMatch(small.text, /paling banyak/);
  // tidak ada skor sama sekali
  // Tanpa skor.
  const none = jobsEmptyState({ ...emptyBase, filter: "high-match", scoredCount: 0, topScore: null });
  // Teks khusus untuk tanpa skor.
  assert.match(none.text, /belum ada yang skor kecocokannya bisa dihitung/);
});

// Menjamin: penyebab tidak adanya skor dijelaskan.
// Kenapa penting: pengguna diarahkan memperbaiki hal yang tepat.
// Input: profil tanpa skill atau gagal memuat skill.
// Harapan: teks dan aksi sesuai.
test("temuan 7: 80% tanpa skill profil atau gagal memuat skill menunjuk ke penyebabnya, bukan teks umum", () => {
  // Tanpa skill.
  const noSkills = jobsEmptyState({ ...emptyBase, filter: "high-match", profileHasSkills: false });
  // Ajakan melengkapi skill.
  assert.equal(noSkills.text, "Lengkapi skill di Profil untuk melihat kecocokan.");
  // Aksi membuka profil.
  assert.equal(noSkills.action, "profile");
  // Gagal memuat skill.
  const failed = jobsEmptyState({ ...emptyBase, filter: "high-match", profileHasSkills: null, skillsError: "Kecocokan belum bisa dihitung. Skill di profilmu belum bisa dimuat." });
  // Pesan galat diteruskan apa adanya.
  assert.equal(failed.text, "Kecocokan belum bisa dihitung. Skill di profilmu belum bisa dimuat.");
  // Tanpa tombol.
  assert.equal(failed.action, null);
});

// Menjamin: keadaan kosong lain tetap benar.
// Kenapa penting: perubahan satu cabang tidak boleh merusak cabang lain.
// Input: tanpa lowongan, pencarian nihil, Tersimpan, Semua.
// Harapan: masing-masing teks yang sesuai.
test("temuan 7: keadaan kosong tanpa lowongan, pencarian tanpa hasil, Tersimpan, dan penyaring Semua tetap benar", () => {
  // Database kosong.
  const none = jobsEmptyState({ ...emptyBase, loadedCount: 0, scoredCount: 0, topScore: null });
  // Judul.
  assert.equal(none.title, "Belum ada lowongan");
  // Tombol pemindai muncul.
  assert.equal(none.action, "scanner");
  // Pencarian tanpa hasil.
  const noHit = jobsEmptyState({ ...emptyBase, loadedCount: 0, searchQuery: "zzzz", filter: "all" });
  // Judul umum.
  assert.equal(noHit.title, GENERIC_EMPTY_TITLE);
  // Kata cari disebut.
  assert.match(noHit.text, /Tidak ada lowongan untuk pencarian "zzzz"\./);
  // Tanpa tombol.
  assert.equal(noHit.action, null);
  // Tersimpan kosong.
  const saved = jobsEmptyState({ ...emptyBase, filter: "saved" });
  // Teks khusus.
  assert.deepEqual(saved, { title: SAVED_EMPTY_TITLE, text: SAVED_EMPTY_TEXT, action: null });
  // ada yang tersimpan tetapi pencarian menyaringnya: teks umum
  // Ada simpanan.
  assert.deepEqual(jobsEmptyState({ ...emptyBase, filter: "saved", savedCount: 2 }), { title: GENERIC_EMPTY_TITLE, text: GENERIC_EMPTY_TEXT, action: null });
  // Saringan Semua.
  assert.deepEqual(jobsEmptyState({ ...emptyBase, filter: "all" }), { title: GENERIC_EMPTY_TITLE, text: GENERIC_EMPTY_TEXT, action: null });
});

// Menjamin: halaman menyaring di server, memuat ulang, dan mengabaikan jawaban usang.
// Kenapa penting: ini inti alur async Read: tanpa penjaga urutan, hasil lama bisa menimpa hasil baru (race condition).
// Input: source jobs.tsx dan fungsi jobsListView.
// Harapan: pola kueri, dependency useEffect, nomor urut, dan spinner sesuai.
test("temuan 7: halaman memasang penyaring tempat kerja di kueri server, memuat ulang saat penyaring berubah, dan menjaga 80% di klien", () => {
  // Baca source.
  const src = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8");
  // di kueri, setelah saringan pencarian, sebagai saringan or tambahan (DAN dengan yang lain)
  // slice memotong hanya isi fungsi fetchJobs.
  const fn = src.slice(src.indexOf("const fetchJobs = async"), src.indexOf("const fetchSavedJobs"));
  // Saringan pencarian lalu saringan tempat kerja ditambahkan ke kueri.
  assert.match(fn, /for \(const filter of jobSearchFilters\(search\)\) query = query\.or\(filter\);\s*\n[^\n]*\n\s*const workplaceFilter = workplaceQueryFilter\(activeFilter\);\s*\n\s*if \(workplaceFilter\) query = query\.or\(workplaceFilter\);/);
  // Batas jumlah baris (LIMIT).
  assert.match(fn, /\.limit\(JOBS_PAGE_LIMIT\)/);
  // muat ulang saat kata kunci atau penyaring berubah
  // Dependency useEffect: berubah berarti muat ulang.
  assert.match(src, /\}, \[searchQuery, activeFilter, scanResult\]\);/);
  // jawaban kueri lama tidak menimpa yang baru
  // Nomor urut permintaan dinaikkan.
  assert.match(fn, /const seq = \+\+fetchSeq\.current;/);
  // Jawaban lama diabaikan, lalu galat dilempar ke try/catch.
  assert.match(fn, /if \(seq !== fetchSeq\.current\) return;\s*\n\s*if \(error\) throw error;/);
  // penyaring klien tetap dipakai sebagai pemeriksa akhir, tanpa perbandingan string mentah
  // Penyaring klien memakai fungsi yang sama.
  assert.match(src, /matchesWorkplaceFilter\(job, activeFilter\)/);
  // Perbandingan mentah tidak ada.
  assert.doesNotMatch(src, /job\.workplace_type === /);
  // 80% tetap di klien, dihitung dari skor per pengguna
  // Saringan 80% di klien memakai skor pengguna.
  assert.match(src, /\(activeFilter === "high-match" && \(scoreOf\(job\) \?\? -1\) >= HIGH_MATCH_THRESHOLD\)/);
  // Kueri server tidak menyaring skor.
  assert.doesNotMatch(fn, /high-match|scoreOf\(|\.eq\("match_score"|\.gte\("match_score"/);
  // sementara kueri berjalan dan belum ada kartu, spinner dipakai, bukan keadaan kosong
  // (sejak UAT-059 pilihan tampilan ada di jobsListView, yang juga menahan kartu lama selama pencarian baru berjalan)
  // Pilihan tampilan dihitung satu fungsi.
  assert.match(src, /jobsListView\(\{ loading, scanning: hideStaleList, fetching, hasError: Boolean\(loadError\), shownCount: shownJobs\.length \}\)/);
  // Spinner saat loading.
  assert.match(src, /listView === "loading" \? \(/);
  // Sedang mengambil dan belum ada kartu: loading.
  assert.equal(jobsListView({ loading: false, scanning: false, fetching: true, hasError: false, shownCount: 0 }), "loading");
  // Muat awal: loading.
  assert.equal(jobsListView({ loading: true, scanning: false, fetching: false, hasError: false, shownCount: 4 }), "loading");
});

// Menjamin: catatan batas muatan tetap ada.
// Kenapa penting: menjaga kejujuran angka yang ditampilkan.
// Input: data dasar saringan 80%.
// Harapan: teks menyebut hanya yang dimuat.
test("temuan 7: keadaan kosong 80% tetap menyebut hanya lowongan yang dimuat", () => {
  // Buat keadaan.
  const s = jobsEmptyState({ ...emptyBase, filter: "high-match" });
  // Periksa kalimatnya.
  assert.match(s.text, /Penyaring ini hanya menghitung lowongan yang dimuat di layar/);
});

// Uji klik 21 November 2026, temuan 27: subjudul menulis tombol cari ada "di bawah" padahal ada di atas kotak cari.
// Menjamin: subjudul menyebut tombol dengan namanya.
// Kenapa penting: petunjuk arah yang salah membingungkan.
// Input: kata cari kosong, spasi, dan terisi.
// Harapan: teks benar tanpa "di atas" atau "di bawah".
test("temuan 27: subjudul kosong menyebut tombol dengan namanya, tanpa kata letak yang salah", () => {
  // Label tombol.
  assert.equal(SCANNER_BUTTON_LABEL, "Cari lowongan baru dari banyak situs");
  // Tanpa kata cari.
  assert.equal(jobsEmptySubtitle(""), 'Mulai dengan menekan "Cari lowongan baru dari banyak situs".');
  // Spasi saja sama dengan kosong.
  assert.equal(jobsEmptySubtitle("   "), jobsEmptySubtitle(""));
  // Dengan kata cari.
  assert.equal(
    // Spasi dipangkas.
    jobsEmptySubtitle(" Blockchain "),
    'Tidak ada lowongan untuk pencarian "Blockchain". Coba kata kunci lain, atau tekan "Cari lowongan baru dari banyak situs".',
  );
  // Regex memastikan tidak ada kata letak.
  for (const q of ["", "Blockchain"]) assert.doesNotMatch(jobsEmptySubtitle(q), /di bawah|di atas/);
});

// Menjamin: halaman memakai teks dari pustaka yang sama.
// Kenapa penting: label tombol dan petunjuk tidak bisa berbeda.
// Input: source halaman.
// Harapan: fungsi subjudul dan konstanta label dipakai.
test("temuan 27: halaman Lowongan memakai subjudul dan label tombol dari pustaka yang sama", () => {
  // Baca source.
  const src = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8");
  // (sejak BL-016 subjudul dirakit jobsPageSubtitle, yang memakai jobsEmptySubtitle untuk daftar kosong)
  // Subjudul dirakit satu fungsi.
  assert.match(src, /jobsPageSubtitle\(\{/);
  // Dua kasus kata cari.
  for (const q of ["", "Blockchain"]) {
    // Saat daftar kosong hasilnya sama dengan jobsEmptySubtitle.
    assert.equal(jobsPageSubtitle({ loading: false, scanning: false, scanTotal: null, loadedCount: 0, shownCount: 0, pageFull: false, searchQuery: q }), jobsEmptySubtitle(q));
  }
  // Label tombol dari konstanta.
  assert.match(src, /: SCANNER_BUTTON_LABEL\}/);
  // Teks lama tidak ada.
  assert.doesNotMatch(src, /tombol cari lowongan di bawah/);
});

// Menjamin: pencarian UJI mengenali judul bertanda [UJI], tetapi lowongan sumber uji tetap tersembunyi.
// Kenapa penting: data uji tidak boleh tercampur dengan lowongan asli.
// Input: tiga baris contoh dan variasi kata cari.
// Harapan: dua baris uji cocok dan sumber applify-uji tidak terlihat.
test("pencarian UJI dan [UJI] menemukan lowongan uji, baik di saringan server maupun di klien", () => {
  // Baris contoh.
  const rows = [
    { title: "[UJI] Staf Uji Coba (bukan lowongan sungguhan)", company: "Applify", location: "Yogyakarta" },
    { title: "[UJI] Staf Uji Coba 2 (bukan lowongan sungguhan)", company: "Applify", location: "Yogyakarta" },
    { title: "Frontend Engineer", company: "Acme", location: "Jakarta" },
  ];
  // Variasi tulisan UJI.
  for (const q of ["UJI", "uji", "[UJI]", " [uji] "]) {
    // filter menghitung baris yang cocok.
    assert.deepEqual(rows.filter((r) => matchesJobSearch(r, q)).length, 2, q);
    // Satu saringan server.
    assert.equal(jobSearchFilters(q).length, 1, q);
  }
  // Kurung siku dipertahankan sebagai bagian kata.
  assert.deepEqual(searchTerms("[UJI]"), ["[UJI]"]);
  // Saringan server mencari pada judul.
  assert.match(jobSearchFilters(TEST_LISTING_QUERY)[0], /^title\.ilike\.\*\[UJI\]\*,company\.ilike/);
  // Keputusan Hans 1 Des 2026: lowongan uji [UJI] (Portal Uji Applify) tidak lagi tampil di halaman Lowongan.
  // Portal uji tidak ditampilkan.
  assert.equal(isVisibleJob({ status: "active", external_url: "https://applify-smart-job-applications.vercel.app/uji-portal", platform_source: "applify-uji" }), false);
  // Dikenali sebagai pencarian lowongan uji.
  assert.equal(isTestListingQuery("UJI"), true);
  // Dengan kurung juga.
  assert.equal(isTestListingQuery("[UJI]"), true);
  // Kata lain bukan.
  assert.equal(isTestListingQuery("frontend"), false);
  // Kata yang hanya diawali uji juga bukan.
  assert.equal(isTestListingQuery("ujian"), false);
});

// Menjamin: banner ekstensi muncul untuk portal yang membutuhkannya dan bisa ditutup.
// Kenapa penting: pengguna HP harus tahu ekstensi hanya untuk laptop.
// Input: source halaman.
// Harapan: teks dan perilaku banner ada, jargon lama hilang.
test("halaman Lowongan menampilkan banner ekstensi khusus laptop yang bisa ditutup, tanpa tombol [UJI] atau jargon ATS publik", () => {
  // Baca source.
  const src = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8");
  // Tombol uji tidak ada.
  assert.doesNotMatch(src, /Tampilkan lowongan \[UJI\]/);
  // Jargon tidak ada.
  assert.doesNotMatch(src, /ATS publik/);
  // Label portal.
  assert.match(src, /Portal · Butuh Ekstensi/);
  // Peringatan khusus laptop.
  assert.match(src, /khusus laptop \(Chrome atau Edge\)/);
  // Tidak untuk HP.
  assert.match(src, /tidak bisa dipasang di HP/);
  // Bahasa yang mudah dipahami.
  assert.match(src, /situs karier perusahaan/);
  // Syarat banner tampil.
  assert.match(src, /hasPortalJobs && !extensionBannerDismissed/);
  // Fungsi menutup banner.
  assert.match(src, /dismissExtensionBanner\(\)/);
  // Link route ke halaman pengaturan, bagian ekstensi.
  assert.match(src, /to="\/settings"[\s\S]*?hash="ekstensi"/);
  // Tautan panduan.
  assert.match(src, /href=\{EXTENSION_GUIDE_HREF\}/);
});

// Menjamin: pesan kosong menyebut nama tombol.
// Kenapa penting: warna saja bukan petunjuk yang jelas.
// Input: keadaan tanpa lowongan.
// Harapan: nama tombol disebut.
test("empty state belum ada lowongan menyebut nama tombol pemindai, bukan tombol biru di atas", () => {
  // Bangun keadaan kosong.
  const none = jobsEmptyState({ ...emptyBase, loadedCount: 0, scoredCount: 0, topScore: null });
  // Tidak menyebut warna.
  assert.doesNotMatch(none.text, /tombol biru/i);
  // new RegExp membuat pola dari konstanta.
  assert.match(none.text, new RegExp(SCANNER_BUTTON_LABEL));
});


// Menjamin: hanya sumber yang didukung dan lowongan milik pengguna yang tampil.
// Kenapa penting: portal yang butuh login tidak bisa diisi otomatis.
// Input: daftar sumber didukung, tidak didukung, dan off-portal.
// Harapan: true hanya untuk yang didukung.
test("halaman Lowongan hanya menampilkan portal tanpa login yang didukung dan lowongan off-portal milik pengguna", () => {
  // Alamat contoh.
  const url = "https://boards.greenhouse.io/acme/jobs/1";
  // Sumber yang didukung.
  for (const src of ["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "dealls", "breezy"]) {
    // Terlihat.
    assert.equal(isVisibleJob({ status: "active", external_url: url, platform_source: src }), true, src);
  }
  // Sumber yang tidak didukung.
  for (const src of ["jobstreet", "glints", "kalibrr", "linkedin", "indeed", "applify-uji", null]) {
    // Tersembunyi.
    assert.equal(isVisibleJob({ status: "active", external_url: url, platform_source: src }), false, String(src));
  }
  // Lowongan dari caption tanpa alamat tetap tampil bila berasal dari off-portal.
  assert.equal(isVisibleJob({ status: "active", external_url: null, platform_source: "off_portal_caption", description: "Kirim CV ke hr@contoh.co.id" }), true);
  // Spasi dan huruf besar dinormalkan.
  assert.equal(isSupportedJobSource(" Lever "), true);
  // sort agar urutan tidak memengaruhi perbandingan daftar.
  assert.deepEqual([...SUPPORTED_PORTAL_SOURCES].sort(), ["ashby", "breezy", "dealls", "greenhouse", "lever", "manatal", "smartrecruiters", "teamtailor", "workable"]); // REQ-059: + breezy, teamtailor, manatal
});

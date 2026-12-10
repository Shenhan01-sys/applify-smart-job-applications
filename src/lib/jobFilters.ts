/**
 * jobFilters.ts : aturan murni untuk halaman Lowongan: lowongan mana yang boleh tampil, cara mencari, penyaring, pembuang kembaran, dan teks keadaan kosong.
 *
 * PERAN
 * Tabel `jobs` berisi banyak baris: lowongan nyata, baris buatan tes end-to-end, dan portal yang tidak lagi didukung. Halaman Lowongan tidak boleh menampilkan semuanya. File ini memuat daftar putih portal yang didukung, pengecek alamat lowongan nyata,
 * pembuang lowongan kembar, pembuat saringan pencarian untuk server (PostgREST) dan padanannya di klien, penyaring tempat kerja (remote/hybrid/di kantor), penyaring jenjang karier (magang/fresh grad/SMA-SMK), penyaring situs sumber, serta penyusun subjudul
 * dan teks "tidak ada hasil". Data di database tidak diubah; baris hanya disembunyikan dari tampilan. Seluruh fungsi murni.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/routes/jobs.tsx` (halaman Lowongan) dan `src/components/AIJobScanner.tsx` (pemindai "Cari lowongan baru").
 * - Memakai `HIGH_MATCH_THRESHOLD` dan `NO_PROFILE_SKILLS_TEXT` dari `src/lib/matchScore.ts`, tipe `SearchHint` dari `src/lib/searchHints.ts`, dan `platformLabel` dari `src/lib/platforms.ts`.
 * - Saringan server dikirim ke PostgREST (API otomatis Supabase) lewat `.or(...)` dan `.in(...)` di layanan lowongan. Penyaring klien dipasang sebagai pemeriksa akhir.
 * - Tes penjaga: `tests/jobFilters.test.ts`, `tests/jobsScanResultList.test.ts`, `tests/jobsSearchUiUat059.test.ts`, `tests/jobSourceFilterUat037.test.ts`, `tests/req059PortalTerbuka.test.ts`, `tests/careerLevelAndScanner.test.ts`, `tests/searchHintsUiG6.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip query scope pada model `Job` (`scopeVisible`, `scopeSearch`, `scopeWorkplace`) yang menyusun `WHERE status='active' AND (title LIKE '%x%' OR company LIKE '%x%' OR location LIKE '%x%')`. `jobSearchFilters` menghasilkan potongan filter itu dalam sintaks PostgREST
 * (`title.ilike.*x*`, `ilike` = LIKE tanpa membedakan huruf besar kecil); `matchesJobSearch` melakukan hal yang sama di JavaScript.
 *
 * DAFTAR ISI
 * - Visibilitas: `isTestHost`, `isRealJobUrl`, `isTestSource`, `isOffPortalSource`, `SUPPORTED_PORTAL_SOURCES`, `isSupportedJobSource`, `isVisibleJob`, `visibleJobs`.
 * - Masa tayang dan hasil pindai: `JOBS_PAGE_LIMIT`, `JOB_MAX_AGE_DAYS`, `freshSinceDate`, `freshJobsFilter`, `scanResultUrls`, `scanResultOrder`, `scanOutsideIndonesiaUrls`, `chunkList`.
 * - Kembaran: `dedupeJobs` (+ `normalizedJobUrl`, `textFingerprint`, `jobContentKey`).
 * - Pencarian: `searchTerms`, `LOCATION_ALIAS_GROUPS`, `LOCATION_UMBRELLAS`, `jobSearchGroups`, `jobSearchFilters`, `matchesJobSearch`.
 * - Tempat kerja dan jenjang: `workplaceKind`, `matchesWorkplaceFilter`, `workplaceQueryFilter`, `detectCareerLevels`, `matchesCareerLevelFilter`.
 * - Situs sumber: `jobSourceOptions`, `matchesSourceFilter`, `sourceFilterEmptyState`.
 * - Teks: `jobsPageSubtitle`, `jobsListView`, `jobsEmptySubtitle`, `jobsEmptyState`, `savedFilterEmpty`, `scanResultSubtitle`.
 * - Banner ekstensi: `isExtensionBannerDismissed`, `dismissExtensionBanner`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa lowongan uji disaring di klien dan tidak dihapus dari database?"
 *    Jawab: baris tes harus tetap ada untuk pengujian. Yang dijaga adalah tampilan: alamat localhost/httpbin atau sumber `e2e*` mengarah ke server uji, bukan perusahaan.
 * 2. "Bagaimana kata kunci pengguna dicegah merusak kueri server?"
 *    Jawab: `searchTerms` membuang karakter yang berarti dalam sintaks `or` PostgREST (koma, kurung, titik dua, tanda kutip, garis miring terbalik) dan wildcard (`%`, `*`), memotong ke 5 kata dan 40 karakter per kata.
 * 3. "Bagaimana lowongan kembar dikenali?"
 *    Jawab: id sama, alamat (`external_url`) sama setelah fragmen dan garis miring penutup dibuang, atau isi sama persis (perusahaan, judul, lokasi, sidik jari deskripsi). Yang pertama dipertahankan.
 * 4. "Kenapa 'Jabodetabek' mencakup Bogor tetapi 'Bogor' tidak mencakup Jakarta?"
 *    Jawab: payung itu satu arah (`LOCATION_UMBRELLAS`), supaya mencari kota tertentu tidak menampilkan kota lain.
 */
/**
 * Which rows of the `jobs` table the Lowongan page may show.
 *
 * The table also holds rows made by end-to-end tests: a URL on localhost, 127.0.0.1 or httpbin, or a source
 * such as `e2e-mock`. Applying to one of those opens a test server, not a company. The page drops them
 * on the client; the rows themselves stay in the database.
 *
 * Plain TypeScript with only relative imports, so it runs under `node --test` without a bundler.
 */

// Tiga impor relatif (ekstensi `.ts` eksplisit supaya jalan di bawah `node --test`): `HIGH_MATCH_THRESHOLD` (ambang 80 persen) dan `NO_PROFILE_SKILLS_TEXT` dari matchScore.ts; `type SearchHint` (hanya tipe, hilang saat kompilasi) dari searchHints.ts; `platformLabel` (kode sumber ke nama tampilan) dari platforms.ts.
import { HIGH_MATCH_THRESHOLD, NO_PROFILE_SKILLS_TEXT } from "./matchScore.ts";
import type { SearchHint } from "./searchHints.ts"; // tipe petunjuk pencarian
import { platformLabel } from "./platforms.ts"; // nama tampilan platform

/**
 * True bila nama host mengarah ke mesin lokal atau uji. Langkah: huruf kecil dan buang kurung siku IPv6 (`/^\[|\]$/g`: "[" di awal atau "]" di akhir); lalu cocok bila `localhost`, berakhiran `.localhost` atau `.test`, `0.0.0.0`, `::1`, pola IPv4 loopback `/^127\.\d+\.\d+\.\d+$/`, atau memuat "httpbin".
 */
/** Hostnames that point at a test or local machine rather than a company. */
function isTestHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, ""); // nama host huruf kecil tanpa tanda kurung siku
  return ( // host dianggap uji bila salah satu berikut:
    h === "localhost" || // localhost
    h.endsWith(".localhost") || // subdomain localhost
    h.endsWith(".test") || // domain .test
    h === "0.0.0.0" || // alamat kosong 0.0.0.0
    h === "::1" || // alamat loopback IPv6
    /^127\.\d+\.\d+\.\d+$/.test(h) || // alamat 127.x.x.x
    h.includes("httpbin") // mengandung httpbin
  );
}

/**
 * True bila alamat adalah http(s) ke host nyata. Langkah: bukan string atau kosong -> false; `new URL(...)` di try/catch (alamat rusak melempar galat -> false); skema selain http dan https -> false; host kosong -> false; host uji -> false.
 * Efek samping: tidak ada. Kalau diubah: melonggarkan pemeriksaan skema atau host membuat lowongan ke server uji tampil ke pengguna.
 */
/** True for an http(s) address of a real host. Missing, malformed, other schemes and test hosts are false. */
export function isRealJobUrl(url: unknown): boolean {
  if (typeof url !== "string" || !url.trim()) return false; // bukan teks atau kosong: bukan tautan asli
  let parsed: URL; // objek URL hasil baca
  try { // coba baca tautan
    parsed = new URL(url.trim()); // bentuk objek URL
  } catch { // tautan tidak sah
    return false; // bukan tautan asli
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false; // hanya http atau https
  if (!parsed.hostname) return false; // tanpa host: tidak sah
  return !isTestHost(parsed.hostname); // asli bila bukan host uji
}

/**
 * True untuk sumber yang ditulis tes e2e: nilai yang diawali "e2e" atau "httpbin" (regex `/^(e2e|httpbin)/` setelah `trim` dan huruf kecil).
 */
/** True for the sources the end-to-end tests write: `e2e-mock`, `e2e`, `httpbin`. */
export function isTestSource(source: unknown): boolean {
  if (typeof source !== "string") return false; // bukan teks: bukan sumber uji
  return /^(e2e|httpbin)/.test(source.trim().toLowerCase()); // sumber diawali e2e atau httpbin
}

/**
 * True untuk sumber lowongan pribadi off-portal: `off_portal_link`, `off_portal_poster`, `off_portal_caption` (impor tautan, poster, atau caption).
 */
/** True untuk sumber lowongan pribadi off-portal (tautan, poster, atau caption). */
export function isOffPortalSource(source: unknown): boolean {
  if (typeof source !== "string") return false; // bukan teks: bukan sumber pribadi
  const s = source.trim().toLowerCase(); // sumber huruf kecil
  return s === "off_portal_link" || s === "off_portal_poster" || s === "off_portal_caption"; // salah satu dari tiga sumber off-portal
}

/**
 * Daftar putih portal yang tampil di halaman Lowongan (keputusan Hans 1 Desember 2026, ditambah Breezy, Teamtailor, Manatal pada REQ-059): lowongannya bisa dilamar tanpa login di situs asal. `as const` membuat array hanya-baca dengan tipe literal.
 * Kalau diubah: menambah portal di sini langsung menampilkannya; harus sejalan dengan kemampuan agen. Data portal lain di database tidak diubah, hanya disembunyikan.
 */
/**
 * Portal yang didukung halaman Lowongan: enam portal keputusan Hans 1 Desember 2026 (sama dengan panduan peserta UAT)
 * ditambah Breezy, Teamtailor, dan Manatal (REQ-059). Lowongannya bisa dilamar tanpa login di situs asal. JobStreet, Glints, Kalibrr, LinkedIn,
 * dan lowongan uji [UJI] tidak ditampilkan lagi; datanya di database tidak diubah. Lowongan pribadi off-portal (impor
 * poster, tautan, caption) tetap tampil karena milik pengguna sendiri.
 */
// STATUS REQ-059: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/jobFilters.test.ts, tests/req059PortalTerbuka.test.ts) | E2E BELUM
// REQ-059: Breezy, Teamtailor, dan Manatal ditambahkan (formulir publik tanpa login).
export const SUPPORTED_PORTAL_SOURCES = ["greenhouse", "lever", "ashby", "smartrecruiters", "workable", "dealls", "breezy", "teamtailor", "manatal"] as const;
// Tiga sumber off-portal (lowongan pribadi pengguna), selalu boleh tampil karena milik pengguna sendiri.
export const OFF_PORTAL_SOURCES = ["off_portal_link", "off_portal_poster", "off_portal_caption"] as const;

/**
 * True bila sumber termasuk portal yang didukung atau off-portal. `(SUPPORTED_PORTAL_SOURCES as readonly string[]).includes(s)`: `as readonly string[]` melebarkan tipe literal supaya `includes` menerima teks sembarang.
 */
/** Sumber yang boleh tampil di halaman Lowongan: portal yang didukung atau lowongan off-portal milik pengguna. */
export function isSupportedJobSource(source: unknown): boolean {
  if (typeof source !== "string") return false; // bukan teks: tidak didukung
  const s = source.trim().toLowerCase(); // sumber huruf kecil
  return (SUPPORTED_PORTAL_SOURCES as readonly string[]).includes(s) || isOffPortalSource(s); // sumber portal yang didukung, atau sumber off-portal
}

/**
 * Bagian baris `jobs` yang dibaca penyaring: `status`, `external_url`, `platform_source`, `description` (semua `unknown` karena data tidak dipercaya).
 */
export interface JobFilterFields {
  status?: unknown; // status lowongan
  external_url?: unknown; // tautan lowongan
  platform_source?: unknown; // sumber platform
  description?: unknown; // deskripsi lowongan
}

// Regex alamat email di deskripsi: bagian lokal, "@", ruas domain, satu atau lebih ruas titik-ruas (`(?:\.[...]+)+`). Dipakai mengenali lowongan off-portal yang bisa dilamar lewat email.
const OFF_PORTAL_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;

/**
 * Apakah satu lowongan boleh tampil.
 *
 * Aturan berurutan: harus berstatus "active" dan bukan sumber tes; sumber harus didukung; true bila punya alamat lowongan nyata; atau, untuk off-portal, bila deskripsinya memuat email HR (lowongan email). Selain itu false.
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan salah satu syarat membuat lowongan uji, tidak aktif, atau portal yang ditinggalkan muncul di layar.
 */
/** An active job with a real posting address (or private off-portal job with HR email) that no test wrote. */
export function isVisibleJob(job: JobFilterFields): boolean {
  if (job.status !== "active" || isTestSource(job.platform_source)) return false; // harus berstatus active dan bukan sumber uji
  if (!isSupportedJobSource(job.platform_source)) return false; // sumber harus didukung
  if (isRealJobUrl(job.external_url)) return true; // tautan asli: tampil
  if (isOffPortalSource(job.platform_source) && typeof job.description === "string" && OFF_PORTAL_EMAIL_RE.test(job.description)) { // lowongan pribadi tanpa tautan tetapi ada email melamar di deskripsi
    return true; // tampil
  }
  return false; // selain itu disembunyikan
}

/**
 * Menyaring daftar lowongan dengan `isVisibleJob`. Tipe generik `T extends JobFilterFields` = tipe baris apa pun yang punya bidang-bidang itu; tipe hasil sama dengan masukan.
 */
export function visibleJobs<T extends JobFilterFields>(jobs: readonly T[]): T[] {
  return jobs.filter(isVisibleJob); // ambil hanya lowongan yang tampil
}

// Batas 200 baris per muatan halaman Lowongan (pagar agar halaman tidak memuat ribuan baris).
/** Batas baris per muatan halaman Lowongan. */
export const JOBS_PAGE_LIMIT = 200;

// Umur maksimal lowongan 30 hari sejak `posted_at` (iklan JobStreet berakhir 30 hari setelah tayang menurut komentar lama). Data di database tidak dihapus.
/**
 * Lowongan yang tanggal tayangnya (posted_at) lebih lama dari ini tidak dimuat di halaman Lowongan. Iklan JobStreet
 * berakhir 30 hari setelah tayang (expiresAt di halaman asli, dicek 20 November 2026). Datanya di database tidak diubah.
 */
export const JOB_MAX_AGE_DAYS = 30;

/**
 * Tanggal paling awal (YYYY-MM-DD, UTC) yang masih dimuat: sekarang dikurangi 30 hari (`30 * 86_400_000` milidetik; `_` pemisah angka), `toISOString().slice(0, 10)` mengambil bagian tanggal. `now` bisa diberikan untuk tes.
 */
/** Tanggal paling awal (YYYY-MM-DD, UTC) yang masih dimuat. */
export function freshSinceDate(now: Date = new Date()): string {
  return new Date(now.getTime() - JOB_MAX_AGE_DAYS * 86_400_000).toISOString().slice(0, 10); // batas tanggal terbit: sekarang dikurangi 30 hari, bentuk yyyy-mm-dd
}

// Dua batas untuk kueri hasil pindai: paling banyak 200 alamat, dan 40 alamat per kueri `.in()` supaya panjang URL permintaan PostgREST tetap aman.
/**
 * Hasil "Cari Sekarang" disimpan backend ke `jobs.external_url` dengan nilai `apply_url || url` apa adanya
 * (job-ingest.service.ts). Halaman Lowongan memakai URL ini untuk menampilkan hanya lowongan dari pencarian
 * terakhir: dulu daftar dimuat ulang dengan 200 lowongan terbaru semua pengguna, sehingga 6 hasil pencarian
 * tercampur dengan lowongan lain (laporan Hans, 2 Desember 2026).
 */
export const SCAN_URL_MAX = 200;
/** URL per kueri `.in()` supaya panjang URL permintaan PostgREST tetap aman. */
export const SCAN_URL_CHUNK = 40;

/**
 * Satu lowongan hasil pindai dari backend: `apply_url`, `url`, dan `location_eligible` (false = di luar Indonesia dan bukan remote yang bisa diambil dari Indonesia; hanya terisi bila lokasi pencarian "any").
 */
export interface ScanResultJob {
  apply_url?: unknown; // tautan melamar
  url?: unknown; // tautan lowongan
  /** Hanya terisi bila lokasi pencarian "any": false = di luar Indonesia dan bukan remote yang bisa diambil dari Indonesia. */
  location_eligible?: unknown;
}

/**
 * Daftar alamat hasil pindai terakhir, untuk menampilkan hanya lowongan dari pencarian itu.
 *
 * Langkah: tiap lowongan punya dua alamat (yang disimpan backend `apply_url || url`, dan cadangannya). Type guard `isHttp(u): u is string` menyaring alamat http(s). Alamat utama semua lowongan didahulukan (`primary`), baru cadangannya (`fallback`); digabung dengan `Set` (tanpa duplikat) lalu dipotong ke `SCAN_URL_MAX`.
 * Alasan urutan: dulu tiap lowongan memakai dua alamat berurutan, sehingga batas 200 terpotong di tengah daftar dan sumber di urutan belakang (Breezy, Teamtailor, Manatal) hilang (UAT-059).
 * Efek samping: tidak ada. Kalau diubah: menukar urutan utama/cadangan mengembalikan bug itu.
 */
// STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
// Alamat yang disimpan backend (`apply_url || url`) didahulukan untuk semua lowongan, baru alamat cadangannya.
// Dulu tiap lowongan memakai dua alamat, sehingga batas SCAN_URL_MAX terpotong di tengah daftar dan kartu
// sumber yang urutannya paling belakang (Breezy, Teamtailor, Manatal) hilang lebih dulu dari hitungan di kartu situs.
export function scanResultUrls(groups: ReadonlyArray<{ jobs?: ReadonlyArray<ScanResultJob> | null }>): string[] {
  const isHttp = (u: unknown): u is string => typeof u === "string" && /^https?:\/\//i.test(u);
  const primary = new Set<string>(); // tautan utama (yang tersimpan)
  const fallback = new Set<string>(); // tautan cadangan
  for (const group of groups) { // tiap kelompok hasil
    for (const job of group.jobs ?? []) { // tiap lowongan
      const stored = typeof job.apply_url === "string" && job.apply_url ? job.apply_url : job.url; // tautan tersimpan: apply_url, kalau kosong url
      const other = stored === job.apply_url ? job.url : job.apply_url; // tautan lain sebagai cadangan
      if (isHttp(stored)) primary.add(stored); // simpan tautan utama bila sah
      if (isHttp(other)) fallback.add(other); // simpan tautan cadangan bila sah
    }
  }
  return [...new Set([...primary, ...fallback])].slice(0, SCAN_URL_MAX); // utama dulu lalu cadangan, tanpa duplikat, dibatasi jumlahnya
}

/**
 * Urutan hasil pencarian dari backend: peta alamat -> posisi (0 = paling atas). Kedua alamat tiap lowongan dipetakan ke posisi yang sama; alamat yang sudah punya posisi tidak ditimpa. Dipakai agar halaman Lowongan mengikuti urutan kata kunci dari backend, bukan mengurutkan ulang menurut skill (UAT-022). Kode BEKU.
 */
// STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
/**
 * Urutan hasil pencarian dari backend: alamat lowongan -> posisi (0 = paling atas). `jobs` harus berurutan seperti jawaban
 * backend (`data.jobs`, sudah diurutkan menurut kecocokan kata kunci), bukan per kelompok sumber. Kedua alamat tiap lowongan
 * (yang disimpan backend dan cadangannya) dipetakan ke posisi yang sama. Dulu hasilnya hanya himpunan alamat, sehingga halaman
 * Lowongan mengurutkan ulang menurut skill profil dan mengabaikan kata kunci yang diketik ("QA intern", UAT-022).
 */
export function scanResultOrder(jobs: ReadonlyArray<ScanResultJob>): Map<string, number> {
  const order = new Map<string, number>(); // peta tautan ke urutan lowongan
  jobs.forEach((job, i) => { // tiap lowongan beserta urutannya
    for (const u of [job.apply_url, job.url]) { // kedua tautan lowongan
      if (typeof u === "string" && /^https?:\/\//i.test(u) && !order.has(u)) order.set(u, i);
    }
  });
  return order; // kembalikan peta
}

/**
 * Himpunan alamat lowongan di luar Indonesia (`location_eligible === false`), untuk lencana "Di luar Indonesia" di kartu. Kode BEKU (UAT-022).
 */
// STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
/** Alamat lowongan yang berlokasi di luar Indonesia (location_eligible === false), untuk lencana "Di luar Indonesia" di kartu. */
export function scanOutsideIndonesiaUrls(jobs: ReadonlyArray<ScanResultJob>): Set<string> {
  const out = new Set<string>(); // himpunan tautan hasil
  for (const job of jobs) { // tiap lowongan
    if (job.location_eligible !== false) continue; // hanya lowongan di luar Indonesia
    for (const u of [job.apply_url, job.url]) { // kedua tautan lowongan
      if (typeof u === "string" && /^https?:\/\//i.test(u)) out.add(u);
    }
  }
  return out; // kembalikan himpunan
}

/**
 * Memecah daftar menjadi potongan berukuran `size` (minimal 1): loop melompat sebesar `size` dan `slice(i, i + size)`. Dipakai agar kueri `.in()` tidak terlalu panjang. Nilai kembali: array potongan.
 */
export function chunkList<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []; // wadah potongan
  for (let i = 0; i < list.length; i += Math.max(1, size)) out.push(list.slice(i, i + Math.max(1, size))); // potong daftar tiap size elemen (minimal 1)
  return out; // kembalikan potongan
}

/**
 * Subjudul saat daftar hanya memuat hasil pencarian terakhir: tanpa hasil, semua tampil, atau sebagian (sisanya tersaring, kembar, tidak aktif, atau gagal disimpan).
 */
/** Subjudul halaman Lowongan saat daftar hanya memuat hasil pencarian terakhir. */
export function scanResultSubtitle(shown: number, total: number): string {
  if (total === 0) return "Pencarian terakhir tidak menemukan lowongan."; // tanpa hasil: pesan tidak ditemukan
  if (shown >= total) return `Menampilkan ${shown} lowongan dari pencarian terakhir.`; // semua tampil: pesan jumlah
  return `Menampilkan ${shown} dari ${total} lowongan pencarian terakhir. Sisanya tersaring oleh penyaring aktif, kembar dengan lowongan lain, sudah tidak aktif, atau gagal disimpan.`; // sebagian tersaring: pesan jumlah dan alasan
}

/**
 * Bidang yang dipakai mengenali kartu kembar (id, alamat, perusahaan, judul, lokasi, deskripsi); semua opsional agar baris sebagian aman.
 */
/** Bidang lowongan yang dipakai untuk mengenali kartu kembar. Semuanya opsional supaya baris sebagian tetap aman. */
export interface DedupeJobFields {
  id?: unknown; // id lowongan
  external_url?: unknown; // tautan lowongan
  company?: unknown; // perusahaan
  title?: unknown; // judul
  location?: unknown; // lokasi
  description?: unknown; // deskripsi
}

// Merapikan teks pembanding: huruf kecil, spasi berulang jadi satu, `trim`; bukan teks -> "".
const squash = (v: unknown): string => (typeof v === "string" ? v.toLowerCase().replace(/\s+/g, " ").trim() : "");

/**
 * Alamat tanpa spasi tepi, tanpa fragmen (`/#.*$/`: "#" sampai akhir) dan tanpa garis miring penutup (`/\/+$/`). Parameter kueri dipertahankan karena token Greenhouse membedakan lowongan.
 */
/** Alamat tanpa spasi tepi, tanpa fragmen (#app) dan tanpa garis miring penutup. Parameter kueri dipertahankan: token Greenhouse membedakan lowongan. */
function normalizedJobUrl(url: unknown): string {
  if (typeof url !== "string") return ""; // bukan teks: kosong
  return url.trim().replace(/#.*$/, "").replace(/\/+$/, ""); // buang bagian # dan garis miring di akhir
}

/**
 * Sidik jari teks: hash FNV-1a 32 bit (mulai `0x811c9dc5`; tiap karakter XOR lalu kali `0x01000193` dengan `Math.imul`, `>>> 0` menjadikannya tak bertanda) digabung panjang teks, "panjang:hash-heksa". Supaya kunci kembaran tidak memuat seluruh deskripsi.
 */
/** Sidik jari teks (FNV-1a 32 bit + panjang) supaya kunci tidak memuat seluruh deskripsi. */
function textFingerprint(text: string): string {
  let h = 0x811c9dc5; // nilai awal FNV-1a 32 bit
  for (let i = 0; i < text.length; i++) { // tiap karakter
    h ^= text.charCodeAt(i); // XOR kode karakter ke dalam hash
    h = Math.imul(h, 0x01000193) >>> 0; // kalikan bilangan prima FNV, tetap 32 bit tanpa tanda
  }
  return `${text.length}:${h.toString(16)}`; // panjang teks dan hash heksadesimal
}

/**
 * Kunci isi: perusahaan | judul | lokasi | sidik jari deskripsi. Perusahaan seperti Instacart memasang satu lowongan di Greenhouse dengan beberapa token berbeda (alamat dan id berbeda, kartu sama persis). Tanpa deskripsi, kunci tidak dibuat (null): dua lowongan tanpa isi tidak bisa dibuktikan sama.
 */
/**
 * Kunci isi: perusahaan, judul, lokasi, dan deskripsi yang sama persis. Perusahaan seperti Instacart memasang satu
 * lowongan di Greenhouse dengan beberapa token (requisition) berbeda, jadi alamat dan id berbeda tetapi kartunya sama
 * persis. Tanpa deskripsi kuncinya tidak dibuat, karena dua lowongan tanpa isi tidak bisa dibuktikan sama.
 */
function jobContentKey(job: DedupeJobFields): string | null {
  const company = squash(job.company); // perusahaan dirapikan
  const title = squash(job.title); // judul dirapikan
  const description = squash(job.description); // deskripsi dirapikan
  if (!company || !title || !description) return null; // salah satu kosong: tanpa kunci isi
  return `${company}|${title}|${squash(job.location)}|${textFingerprint(description)}`; // kunci gabungan perusahaan, judul, lokasi, dan sidik jari deskripsi
}

/**
 * Membuang lowongan kembar dari daftar yang akan digambar.
 *
 * Langkah: tiga himpunan (`ids`, `urls`, `contents`); satu baris dibuang bila id, alamat ternormalkan, atau kunci isinya sudah pernah terlihat; yang pertama dipertahankan dan urutan tidak berubah. Tipe generik `T extends DedupeJobFields` mempertahankan tipe baris asli.
 * Efek samping: tidak ada. Kalau diubah: menghapus satu dari tiga pemeriksaan membuat satu jenis kembaran muncul dua kali.
 */
/**
 * Buang lowongan kembar dari daftar yang akan digambar: id yang sama, alamat (external_url) yang sama, atau isi yang
 * sama persis (lihat jobContentKey). Yang pertama dipertahankan dan urutan tidak berubah.
 */
// STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
export function dedupeJobs<T extends DedupeJobFields>(jobs: readonly T[]): T[] {
  const ids = new Set<string>(); // himpunan id
  const urls = new Set<string>(); // himpunan tautan
  const contents = new Set<string>(); // himpunan kunci isi
  const out: T[] = []; // wadah hasil
  for (const job of jobs) { // tiap lowongan
    const id = typeof job.id === "string" || typeof job.id === "number" ? String(job.id) : ""; // id sebagai teks
    const url = normalizedJobUrl(job.external_url); // tautan dinormalkan
    const content = jobContentKey(job); // kunci isi
    if ((id && ids.has(id)) || (url && urls.has(url)) || (content && contents.has(content))) continue; // id, tautan, atau isi sudah ada: lewati sebagai duplikat
    if (id) ids.add(id); // catat id
    if (url) urls.add(url); // catat tautan
    if (content) contents.add(content); // catat kunci isi
    out.push(job); // simpan lowongan
  }
  return out; // kembalikan hasil
}

/**
 * Masukan penyusun subjudul: status memuat, sedang memindai, jumlah hasil pindai, jumlah termuat, jumlah tergambar, halaman penuh atau tidak, dan kata cari.
 */
export interface JobsSubtitleInput {
  loading: boolean; // sedang memuat
  /** Pencarian "Cari lowongan baru" sedang berjalan. */
  scanning: boolean;
  /** Jumlah lowongan yang ditemukan pencarian terakhir. null = daftar biasa, bukan hasil pencarian. */
  scanTotal: number | null;
  /** Lowongan yang termuat dari server sesudah lowongan kembar dibuang. */
  loadedCount: number;
  /** Kartu yang benar-benar tergambar, sesudah penyaring dan kotak cari di klien. */
  shownCount: number;
  /** Server mengembalikan satu halaman penuh (JOBS_PAGE_LIMIT baris), jadi mungkin masih ada lowongan lain. */
  pageFull: boolean;
  searchQuery: string; // kata pencarian
}

/**
 * Subjudul halaman Lowongan. Angkanya selalu jumlah KARTU yang tergambar (`shownCount`), bukan jumlah baris termuat (dulu menulis 100 lowongan padahal 97 kartu, BL-016).
 * Urutan keputusan: memuat; memindai; hasil pindai; daftar kosong (jobsEmptySubtitle); penyaring mengosongkan; lalu empat variasi bergantung halaman penuh dan sebagian disaring. Frasa "lowongan ditemukan dari sumber yang didukung" dijaga tes.
 * Efek samping: tidak ada.
 */
/**
 * Subjudul halaman Lowongan. Angkanya selalu jumlah kartu yang tergambar (shownCount), bukan jumlah baris yang
 * termuat: dulu subjudul menulis 100 lowongan padahal 97 kartu yang tampil (BL-016).
 */
// STATUS BL-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
export function jobsPageSubtitle(i: JobsSubtitleInput): string {
  if (i.loading) return "Memuat lowongan..."; // memuat
  if (i.scanning) return "Mencari lowongan baru. Hasil pencarian sebelumnya disembunyikan sampai pencarian ini selesai."; // sedang mencari
  if (i.scanTotal !== null) return scanResultSubtitle(i.shownCount, i.scanTotal); // ada hasil pencarian terakhir
  if (i.loadedCount === 0) return jobsEmptySubtitle(i.searchQuery); // tanpa lowongan dimuat
  if (i.shownCount === 0) return `Tidak ada lowongan yang cocok dengan penyaring dari ${i.loadedCount} lowongan yang dimuat.`; // ada lowongan tetapi tersaring semua
  const partial = i.shownCount < i.loadedCount; // sebagian tampil
  if (i.pageFull) { // halaman penuh (ada batas jumlah)
    return partial // sebagian tersaring
      ? `Menampilkan ${i.shownCount} dari ${i.loadedCount} lowongan terbaru yang dimuat. Pakai kotak cari untuk menemukan yang lain.` // kalimat sebagian dari yang dimuat
      : `Menampilkan ${i.shownCount} lowongan terbaru. Pakai kotak cari untuk menemukan yang lain.`; // kalimat semua yang dimuat
  }
  return partial // bukan halaman penuh: sebagian atau semua
    ? `Menampilkan ${i.shownCount} dari ${i.loadedCount} lowongan yang dimuat.` // kalimat sebagian
    : `${i.shownCount} lowongan ditemukan dari sumber yang didukung`; // kalimat semua
}

/**
 * Isi area daftar: "scanning", "loading", "error", "list", "empty".
 */
export type JobsListView = "scanning" | "loading" | "error" | "list" | "empty";

/**
 * Memilih isi area daftar. Selama pencarian baru berjalan tampil keadaan "mencari", bukan kartu lama yang terlihat seperti hasil pencarian ini (UAT-059). Urutan: memindai; memuat (atau mengambil ulang tanpa kartu); galat; ada kartu = "list", selain itu "empty".
 */
/**
 * Isi area daftar halaman Lowongan. Selama pencarian baru berjalan, kartu hasil pencarian sebelumnya tidak boleh
 * tampil (UAT-059): yang tampil keadaan "mencari", bukan daftar lama yang terlihat seperti hasil pencarian ini.
 */
// STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
export function jobsListView(i: { loading: boolean; scanning: boolean; fetching: boolean; hasError: boolean; shownCount: number }): JobsListView {
  if (i.scanning) return "scanning"; // sedang mencari
  if (i.loading || (i.fetching && i.shownCount === 0)) return "loading"; // sedang memuat
  if (i.hasError) return "error"; // galat
  return i.shownCount > 0 ? "list" : "empty"; // ada lowongan: daftar, selain itu kosong
}

/**
 * Saringan `or` PostgREST: `posted_at.gte.<tanggal>,posted_at.is.null` = tayang sejak tanggal batas, ATAU tanpa tanggal tayang (tidak dibuang hanya karena tanpa tanggal). Koma di dalam `or` berarti OR.
 */
/** Saringan `or` PostgREST: tayang sejak freshSinceDate, atau tanpa tanggal tayang (tidak dibuang hanya karena itu). */
export function freshJobsFilter(now: Date = new Date()): string {
  return `posted_at.gte.${freshSinceDate(now)},posted_at.is.null`; // filter tanggal terbit: sejak batas atau tanpa tanggal
}

/**
 * Memecah kata kunci pencarian.
 *
 * Langkah: buang karakter berarti sintaks PostgREST dan wildcard dengan regex `/[,():"'\\%*]/g` (koma, kurung, titik dua, tanda kutip, garis miring terbalik, %, *) diganti spasi; pecah per spasi (`/\s+/`); `trim`; `filter(Boolean)` membuang kosong; ambil 5 kata; tiap kata dipotong 40 karakter.
 * Efek samping: tidak ada. Kalau diubah: bila karakter itu tidak dibuang, ketikan pengguna bisa mengubah bentuk kueri server (injeksi saringan).
 */
/**
 * Kata kunci pencarian Lowongan, dipecah per kata. Karakter yang punya arti dalam sintaks `or` PostgREST
 * (koma, kurung, titik dua, tanda kutip, garis miring terbalik) dan wildcard (`%`, `*`) dibuang, supaya ketikan
 * pengguna tidak bisa mengubah bentuk kueri. Paling banyak 5 kata.
 */
export function searchTerms(raw: string): string[] {
  return raw.replace(/[,():"'\\%*]/g, " ").split(/\s+/).map((t) => t.trim()).filter(Boolean).slice(0, 5).map((t) => t.slice(0, 40)); // buang tanda yang berbahaya untuk kueri, pecah di spasi, maksimal 5 kata masing-masing 40 karakter
}

// Alias lokasi umum di Indonesia: anggota satu grup dianggap setara saat mencari (mis. jogja, yogyakarta, diy). Tipe `readonly (readonly string[])[]` = array hanya-baca berisi array hanya-baca.
/** Alias lokasi umum di Indonesia; seluruh anggota satu grup dianggap setara saat mencari. */
export const LOCATION_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ["jogja", "yogyakarta", "diy", "daerah istimewa yogyakarta"], // Yogyakarta dan singkatannya
  ["jaksel", "jakarta selatan"], // Jakarta Selatan
  ["jakpus", "jakarta pusat"], // Jakarta Pusat
  ["jakbar", "jakarta barat"], // Jakarta Barat
  ["jaktim", "jakarta timur"], // Jakarta Timur
  ["jakut", "jakarta utara"], // Jakarta Utara
  ["sby", "surabaya"], // Surabaya
  ["bdg", "bandung"], // Bandung
  ["smg", "semarang"], // Semarang
  ["solo", "surakarta"], // Solo dan Surakarta
];

/**
 * Menormalkan frasa lokasi: `normalize("NFD")` memecah huruf beraksen, `/[\u0300-\u036f]/g` membuang tanda aksen, huruf kecil, karakter selain a-z 0-9 jadi spasi, `trim`, spasi berulang jadi satu.
 */
const normalizeLocationPhrase = (value: string): string => value
  .normalize("NFD") // pisahkan huruf dan tanda aksen
  .replace(/[\u0300-\u036f]/g, "") // buang tanda aksen
  .toLowerCase() // huruf kecil
  .replace(/[^a-z0-9]+/g, " ") // selain huruf dan angka menjadi spasi
  .trim() // buang spasi di tepi
  .replace(/\s+/g, " "); // spasi ganda menjadi satu

// Peta frasa ternormalkan -> grup alias, dibangun dari `LOCATION_ALIAS_GROUPS` (tiap anggota menunjuk ke grupnya).
const locationAliasByPhrase = new Map<string, readonly string[]>();
for (const group of LOCATION_ALIAS_GROUPS) { // tiap kelompok alias
  for (const phrase of group) locationAliasByPhrase.set(normalizeLocationPhrase(phrase), group); // tiap frasa menunjuk ke kelompoknya
}
/**
 * Istilah payung satu arah: "jabodetabek" mencakup kelima kota, tetapi mencari "Bogor" tidak ikut menampilkan lowongan Jakarta atau Bekasi (review 25 November 2026). Kota anggota hanya diperluas ke payungnya (lowongan berlokasi "Jabodetabek"), tidak ke kota anggota lain; lihat loop di bawah.
 */
/**
 * Istilah payung satu arah: "jabodetabek" mencakup kelima kota, tetapi mencari "Bogor" tidak ikut menampilkan
 * lowongan Jakarta atau Bekasi (review 25 November 2026).
 */
export const LOCATION_UMBRELLAS: Readonly<Record<string, readonly string[]>> = {
  jabodetabek: ["jabodetabek", "jakarta", "bogor", "depok", "tangerang", "bekasi"], // Jabodetabek mencakup kota-kota ini
};
for (const [umbrella, cities] of Object.entries(LOCATION_UMBRELLAS)) { // tiap payung wilayah
  locationAliasByPhrase.set(umbrella, cities); // daftarkan payung beserta kotanya
  // Kota anggota hanya diperluas ke payungnya (lowongan berlokasi "Jabodetabek"), tidak ke kota anggota lain.
  for (const city of cities) if (city !== umbrella && !locationAliasByPhrase.has(city)) locationAliasByPhrase.set(city, [city, umbrella]);
}

/**
 * Satu syarat pencarian: daftar kata yang bermakna OR (`terms`) dan apakah ini syarat lokasi (`locationOnly`).
 */
interface SearchGroup { terms: string[]; locationOnly: boolean }

/**
 * Memecah kata cari menjadi syarat AND; frasa alias lokasi terpanjang menjadi satu syarat lokasi dengan beberapa pilihan OR.
 *
 * Langkah: `searchTerms` memecah kata; alias diurutkan menurut jumlah kata (terpanjang dulu, `sort((a, b) => ...)`); untuk tiap posisi kata coba cocokkan frasa alias (`terms.slice(index, index + n)` dinormalkan dan digabung); bila cocok, satu grup lokasi (`locationOnly: true`) berisi semua anggota alias dan indeks melompat sebanyak kata frasa;
 * selain itu grup berisi satu kata. Loop `for (let index = 0; index < terms.length;)` memajukan `index` di dalam badan loop.
 * Efek samping: tidak ada. Kalau diubah: bila alias terpendek dicek dulu, "jakarta selatan" terbaca "jakarta" + "selatan".
 */
/** Pecah query menjadi syarat AND; frasa alias terpanjang menjadi satu syarat lokasi dengan beberapa pilihan OR. */
function jobSearchGroups(raw: string): SearchGroup[] {
  const terms = searchTerms(raw); // kata pencarian
  const aliases = [...locationAliasByPhrase.entries()].sort((a, b) => b[0].split(" ").length - a[0].split(" ").length); // alias, frasa terpanjang lebih dulu
  const groups: SearchGroup[] = []; // wadah kelompok kata
  for (let index = 0; index < terms.length;) { // telusuri kata satu per satu
    let matched: { length: number; group: readonly string[] } | undefined; // alias yang cocok
    for (const [phrase, group] of aliases) { // tiap alias
      const phraseTerms = phrase.split(" "); // kata penyusun frasa
      const candidate = terms.slice(index, index + phraseTerms.length).map(normalizeLocationPhrase).join(" "); // potongan kata dari posisi ini
      if (candidate === phrase) { matched = { length: phraseTerms.length, group }; break; } // cocok: catat dan berhenti
    }
    if (matched) { // ada alias yang cocok:
      groups.push({ terms: [...matched.group], locationOnly: true }); // kelompok kata khusus lokasi
      index += matched.length; // lompat sepanjang frasa
    } else { // tidak cocok:
      groups.push({ terms: [terms[index]], locationOnly: false }); // kelompok kata biasa
      index += 1; // maju satu kata
    }
  }
  return groups; // kembalikan kelompok
}

/**
 * Saringan PostgREST untuk pencarian di server. Mengembalikan array string, satu per syarat: setiap kata harus muncul di judul, perusahaan, atau lokasi (`title.ilike.*x*,company.ilike.*x*,location.ilike.*x*`, koma = OR di dalam satu saringan); syarat lokasi mencocokkan semua alias di kolom lokasi saja.
 * Pemanggil memasang tiap string dengan `.or()` terpisah, jadi antar syarat berlaku AND. Pencocokan per kata dipakai karena frasa utuh gagal untuk "Frontend Engineer, Ads" (koma dibuang sehingga frasa tak sama dengan judul; uji klik 19 November 2026).
 * Padanan SQL: `WHERE (title ILIKE '%x%' OR company ILIKE '%x%' OR location ILIKE '%x%') AND (...)`.
 */
/**
 * Saringan PostgREST untuk pencarian Lowongan di server. Satu saringan `or` per kata: setiap kata harus muncul
 * di judul, perusahaan, atau lokasi. Memanggil `.or()` beberapa kali berarti DAN di antara saringan.
 * Pencocokan per kata dipakai karena pencocokan frasa utuh gagal untuk "Frontend Engineer, Ads"
 * (koma dibuang sehingga frasa tidak lagi sama dengan judul; uji klik 19 November 2026).
 */
export function jobSearchFilters(raw: string): string[] {
  return jobSearchGroups(raw).map(({ terms, locationOnly }) => { // ubah tiap kelompok menjadi syarat kueri
    if (locationOnly) return terms.map((term) => `location.ilike.*${term}*`).join(","); // kelompok lokasi: cocokkan di kolom lokasi
    const term = terms[0]; // kata biasa
    return ["title", "company", "location"].map((col) => `${col}.ilike.*${term}*`).join(","); // cocokkan di judul, perusahaan, atau lokasi
  });
}

/**
 * Pencocokan yang sama di klien: setiap kata ada di judul, perusahaan, atau lokasi (tanpa membedakan huruf besar). Untuk syarat lokasi, salah satu alias harus cocok sebagai kata utuh (dibungkus spasi). `every`/`some` = semua/minimal satu elemen memenuhi.
 */
/** Pencocokan yang sama di klien: setiap kata ada di judul, perusahaan, atau lokasi (tanpa membedakan huruf besar). */
export function matchesJobSearch(job: { title?: string | null; company?: string | null; location?: string | null }, raw: string): boolean {
  const hay = normalizeLocationPhrase(`${job.title ?? ""} ${job.company ?? ""} ${job.location ?? ""}`); // teks gabungan judul, perusahaan, dan lokasi
  const location = ` ${normalizeLocationPhrase(job.location ?? "")} `; // lokasi dengan spasi di kedua sisi
  return jobSearchGroups(raw).every(({ terms, locationOnly }) => { // semua kelompok harus cocok
    if (!locationOnly) return hay.includes(normalizeLocationPhrase(terms[0])); // kata biasa: harus ada di teks gabungan
    return terms.some((term) => location.includes(` ${normalizeLocationPhrase(term)} `)); // kata lokasi: salah satunya ada di lokasi
  });
}

// Kata cari "[UJI]" untuk lowongan uji Applify (diisi agen tanpa Ekstensi Browser).
/** Kata cari untuk lowongan uji Applify ("[UJI] Staf Uji Coba"). Diisi agen tanpa Ekstensi Browser. */
export const TEST_LISTING_QUERY = "[UJI]";

// Kunci penyimpanan lokal (localStorage) agar banner panduan ekstensi di halaman Lowongan bisa ditutup permanen. `BannerStorageLike` = bentuk minimal penyimpanan (method opsional) supaya bisa dites dengan penyimpanan palsu.
/** Kunci penyimpanan lokal agar banner panduan ekstensi di halaman Lowongan bisa ditutup permanen oleh pengguna. */
export const EXTENSION_BANNER_DISMISSED_KEY = "applify_jobs_extension_banner_dismissed";

export interface BannerStorageLike { // bentuk penyimpanan browser yang dibutuhkan
  getItem?: (key: string) => string | null; // baca nilai
  setItem?: (key: string, value: string) => void; // tulis nilai
}

/**
 * Mengambil penyimpanan lokal browser dengan aman: `globalThis.localStorage ?? null` di dalam try/catch (mengakses penyimpanan yang diblokir bisa melempar galat). Di Node (tes) hasilnya null.
 */
function getBrowserBannerStorage(): BannerStorageLike | null {
  try { // coba ambil penyimpanan lokal
    const host = globalThis as { localStorage?: BannerStorageLike }; // objek global
    return host.localStorage ?? null; // kembalikan penyimpanan, atau null
  } catch { // penyimpanan diblokir
    return null; // tanpa penyimpanan
  }
}

/**
 * True bila pengguna sudah menutup banner (nilai tersimpan tepat "1"). Dibungkus try/catch supaya aman di mode privat; parameter bawaan memakai penyimpanan browser.
 */
/** Baca status tutup banner panduan ekstensi dari localStorage dengan try/catch agar aman di mode privat. */
export function isExtensionBannerDismissed(storage: BannerStorageLike | null | undefined = getBrowserBannerStorage()): boolean {
  try { // coba baca penanda
    return storage?.getItem?.(EXTENSION_BANNER_DISMISSED_KEY) === "1"; // true bila penanda berisi 1
  } catch { // penyimpanan diblokir
    return false; // anggap belum ditutup
  }
}

/**
 * Menyimpan penanda tutup banner. Nilai kembali: true bila berhasil menulis, false bila penyimpanan tidak ada atau galat. Efek samping: menulis ke penyimpanan lokal.
 */
/** Simpan status tutup banner panduan ekstensi ke localStorage dengan try/catch. */
export function dismissExtensionBanner(storage: BannerStorageLike | null | undefined = getBrowserBannerStorage()): boolean {
  try { // coba simpan penanda
    if (typeof storage?.setItem !== "function") return false; // tanpa fungsi simpan: gagal
    storage.setItem(EXTENSION_BANNER_DISMISSED_KEY, "1"); // simpan penanda tutup
    return true; // berhasil
  } catch { // penyimpanan diblokir
    return false; // gagal
  }
}

/**
 * True bila kotak cari memuat penanda lowongan uji ("uji" atau "[uji]", tanpa membedakan huruf). `replace(/[[\]]/g, "")` membuang tanda kurung siku.
 */
/** True bila kotak cari sudah memuat penanda lowongan uji ("uji" atau "[uji]", tanpa membedakan huruf). */
export function isTestListingQuery(raw: string): boolean {
  return searchTerms(raw).some((t) => t.replace(/[[\]]/g, "").toLowerCase() === "uji"); // ada kata pencarian uji
}

// Judul dan teks keadaan kosong saringan "Tersimpan".
export const SAVED_EMPTY_TITLE = "Belum ada lowongan tersimpan";
export const SAVED_EMPTY_TEXT = "Tekan ikon simpan pada kartu lowongan untuk menyimpannya."; // isi teks: ajakan menyimpan lowongan

/**
 * Teks keadaan kosong untuk saringan "Tersimpan". null bila teks umum yang benar: ada lowongan tersimpan (kosongnya karena pencarian), atau daftar tersimpan gagal dimuat (kosongnya belum tentu berarti belum menyimpan apa pun), atau saringan bukan "saved".
 */
/**
 * Teks keadaan kosong untuk saringan "Tersimpan". null bila teks umum ("Tidak ada lowongan yang cocok") yang
 * benar: ada lowongan tersimpan (jadi kosongnya karena pencarian), atau daftar tersimpan gagal dimuat
 * (kosongnya belum tentu berarti pengguna belum menyimpan apa pun).
 */
export function savedFilterEmpty(input: { filter: string; savedCount: number; loadFailed: boolean }): { title: string; text: string } | null {
  if (input.filter !== "saved" || input.loadFailed || input.savedCount > 0) return null; // hanya filter tersimpan, tidak gagal memuat, dan belum ada yang disimpan
  return { title: SAVED_EMPTY_TITLE, text: SAVED_EMPTY_TEXT }; // kartu kosong khusus
}

// ---- Penyaring tempat kerja dan keadaan kosong halaman Lowongan (uji klik 20 November 2026, temuan 7) --------------

/**
 * Jenis tempat kerja: "remote", "hybrid", "on-site".
 */
export type WorkplaceKind = "remote" | "hybrid" | "on-site";

interface WorkplaceFields { // kolom yang dibaca
  workplace_type?: unknown; // jenis tempat kerja
  location?: unknown; // lokasi
  title?: unknown; // judul
}

// Kunci penyaring halaman ("remote", "hybrid", "onsite") ke jenis tempat kerja.
const WORKPLACE_FILTER_KIND: Record<string, WorkplaceKind> = { remote: "remote", hybrid: "hybrid", onsite: "on-site" };

/**
 * Jenis tempat kerja sebuah lowongan.
 *
 * Langkah: nilai kolom `workplace_type` dinormalkan (huruf kecil; spasi/garis bawah jadi strip, regex `/[\s_]+/g`); "remote", "hybrid", "on-site"/"onsite" dikenali; nilai lain yang tidak kosong tidak ditebak (null). Bila kolom kosong, hanya kata jelas di lokasi atau judul yang dipakai ("hybrid"; "remote", "wfh", "work from home").
 * Efek samping: tidak ada.
 */
/**
 * Jenis tempat kerja sebuah lowongan. `jobs.workplace_type` dibaca dengan normalisasi yang sama seperti label kartu
 * ("On-Site", "onsite", "on_site" sama dengan "on-site"), supaya kartu berlabel "Di kantor" juga lolos penyaring
 * "Di kantor". Bila kolomnya kosong, hanya kata yang jelas di lokasi atau judul yang dipakai ("Remote", "WFH", "Hybrid").
 * Nilai yang tidak dikenal tidak ditebak.
 */
export function workplaceKind(job: WorkplaceFields): WorkplaceKind | null {
  const raw = typeof job.workplace_type === "string" ? job.workplace_type.trim().toLowerCase().replace(/[\s_]+/g, "-") : ""; // nilai workplace_type yang dirapikan
  if (raw === "remote" || raw === "hybrid") return raw; // remote atau hybrid
  if (raw === "on-site" || raw === "onsite") return "on-site"; // on-site
  if (raw) return null; // nilai lain: tidak cocok
  const text = `${typeof job.location === "string" ? job.location : ""} ${typeof job.title === "string" ? job.title : ""}`.toLowerCase(); // tanpa nilai: tebak dari lokasi dan judul
  if (/\bhybrid\b/.test(text)) return "hybrid"; // kata hybrid
  if (/\b(remote|wfh|work from home)\b/.test(text)) return "remote"; // kata remote, wfh, atau work from home
  return null; // tidak diketahui
}

/**
 * True bila lowongan cocok dengan kunci penyaring tempat kerja; kunci lain selalu false. Dipakai sebagai pemeriksa akhir di klien.
 */
/** Kunci penyaring halaman ("remote", "hybrid", "onsite") terhadap lowongan; kunci lain selalu false. */
export function matchesWorkplaceFilter(job: WorkplaceFields, filter: string): boolean {
  const wanted = WORKPLACE_FILTER_KIND[filter]; // jenis tempat kerja yang diminta
  return wanted !== undefined && workplaceKind(job) === wanted; // cocok bila jenisnya sama
}

// Kata di lokasi/judul yang dibaca `workplaceKind` bila kolom `workplace_type` kosong; dipakai juga di kueri server.
/** Kata di lokasi atau judul yang dibaca workplaceKind bila kolom workplace_type kosong; dipakai juga di kueri server. */
const TEXT_HINTS: Record<"remote" | "hybrid", readonly string[]> = { remote: ["remote", "wfh", "work from home"], hybrid: ["hybrid"] };

/**
 * Saringan `or` PostgREST untuk penyaring tempat kerja, supaya dijalankan di server (bukan hanya pada 200 lowongan yang sudah termuat; di produksi lowongan remote dan hybrid ada ratusan tetapi hampir semuanya di luar 200 terbaru).
 * Lolos bila `workplace_type` sama persis, ATAU kolomnya kosong dan lokasi/judulnya menyebut kata yang jelas: `workplace_type.eq.remote,and(workplace_type.is.null,or(location.ilike.*remote*,...))`. Untuk "on-site" hanya `eq`. Kunci lain (all, high-match, saved): null (tidak ada saringan server).
 * Efek samping: tidak ada.
 */
/**
 * Saringan `or` PostgREST untuk penyaring tempat kerja ("remote", "hybrid", "onsite"), supaya penyaringnya
 * dijalankan di server seperti kotak cari, bukan hanya pada JOBS_PAGE_LIMIT lowongan yang sudah termuat
 * (di produksi remote dan hybrid ada ratusan, tetapi hampir semuanya di luar 200 terbaru). Lowongan lolos bila
 * `workplace_type` sama persis, atau kolomnya kosong dan lokasi atau judulnya menyebut kata yang jelas, sama
 * dengan workplaceKind. Penyaring klien (matchesWorkplaceFilter) tetap dipasang sebagai pemeriksa akhir.
 * null untuk kunci lain (all, high-match, saved): tidak ada saringan di server.
 */
export function workplaceQueryFilter(filter: string): string | null {
  const kind = WORKPLACE_FILTER_KIND[filter]; // jenis tempat kerja untuk filter
  if (!kind) return null; // filter lain: tidak ada syarat
  const exact = `workplace_type.eq.${kind}`; // syarat kolom workplace_type
  if (kind === "on-site") return exact; // on-site cukup kolom itu
  const hints = TEXT_HINTS[kind].flatMap((w) => [`location.ilike.*${w}*`, `title.ilike.*${w}*`]); // petunjuk teks di lokasi dan judul
  return `${exact},and(workplace_type.is.null,or(${hints.join(",")}))`; // kolom cocok, atau kolom kosong dengan petunjuk teks
}

/**
 * Masukan penyusun teks keadaan kosong: apakah pindai terakhir tanpa hasil, petunjuk backend, kunci penyaring aktif, kata cari, jumlah termuat dan tersimpan, status skill profil, skor tertinggi.
 */
export interface JobsEmptyInput {
  /** True bila "Cari Sekarang" terakhir selesai tanpa satu pun lowongan (UAT-039). Daftar kosong karena itu, bukan karena penyaring. */
  scanFoundNothing?: boolean;
  /** Petunjuk dari backend untuk pencarian terakhir (hints). Bila ada, dipakai menggantikan saran lokasi bawaan di bawah. */
  scanHints?: readonly SearchHint[];
  /** Kunci penyaring aktif: all, remote, hybrid, onsite, high-match, saved. */
  filter: string;
  searchQuery: string; // kata pencarian
  /** Jumlah lowongan yang termuat untuk pencarian ini (sebelum penyaring klien). */
  loadedCount: number;
  savedCount: number; // jumlah lowongan tersimpan
  savedLoadFailed: boolean; // gagal memuat lowongan tersimpan
  /** null = skill profil belum dimuat atau gagal. */
  profileHasSkills: boolean | null;
  skillsError: string; // galat pemuatan skill
  /** Lowongan yang punya skor kecocokan, dan skor tertinggi di antaranya. */
  scoredCount: number;
  topScore: number | null; // skor tertinggi
}

/**
 * Hasil: `title`, `text`, `action` ("profile", "scanner", atau null; tombol di bawah teks), dan `hints` (petunjuk backend, hanya pada pencarian tanpa hasil).
 */
export interface JobsEmptyState {
  title: string; // judul kartu kosong
  text: string; // isi kartu kosong
  /** Tombol di bawah teks: ke Profil, atau membuka pemindai lowongan. */
  action: "profile" | "scanner" | null;
  /** Petunjuk backend yang ditampilkan di bawah teks (hanya ada pada pencarian tanpa hasil). Kunci ini tidak ada bila kosong. */
  hints?: SearchHint[];
}

// Judul dan label per penyaring tempat kerja untuk teks kosong.
const WORKPLACE_COPY: Record<string, { title: string; label: string }> = {
  remote: { title: "Belum ada lowongan remote", label: "Remote" }, // judul dan label kerja jarak jauh
  hybrid: { title: "Belum ada lowongan hybrid", label: "Hybrid" }, // judul dan label hybrid
  onsite: { title: "Belum ada lowongan di kantor", label: "Di kantor" }, // judul dan label di kantor
};

// ---- Penyaring jenjang karier: Magang, Fresh Grad, SMA/SMK (47.3 P2-06, GAP-09) -------------------------------

/**
 * Jenjang karier: "internship" (magang), "fresh-grad", "sma-smk". `CareerLevelFields` = kolom yang dibaca (type, title, description, requirements).
 */
export type CareerLevelKey = "internship" | "fresh-grad" | "sma-smk";

export interface CareerLevelFields {
  type?: unknown; // jenis pekerjaan
  title?: unknown; // judul
  description?: unknown; // deskripsi
  requirements?: unknown; // daftar syarat
}

// Tiga regex pendeteksi jenjang dari teks (`\b...\b` kata utuh, `|` atau, flag `i` abaikan huruf besar kecil): magang (magang, intern, kerja praktik, pkl, kampus merdeka, msib); fresh grad (fresh graduate, lulusan baru, entry level, junior, "0-2 tahun", tanpa pengalaman, ...); SMA/SMK (sma/smk, lulusan sma, sederajat, slta, ...).
// `\s*` = spasi opsional; `[-–]` = tanda hubung biasa atau en dash; `(?:...)` = kelompok tanpa penangkapan.
const INTERNSHIP_RE = /\b(magang|intern|internship|kerja\s+praktik|pkl|kampus\s+merdeka|msib)\b/i;
// Regex fresh graduate: lulusan baru, entry level, junior, 0 sampai 2 tahun, tanpa pengalaman.
const FRESH_GRAD_RE =
  /\b(fresh\s*grad(?:uate)?|lulusan\s+baru|entry[\s-]*level|junior|0\s*[-–]\s*[12]\s*tahun|tanpa\s+pengalaman|pengalaman\s+minimal\s+0|open\s+for\s+fresh|terbuka\s+untuk\s+fresh)\b/i;
// Regex SMA atau SMK: lulusan atau minimal SMA atau SMK, sederajat, SLTA.
const SMA_SMK_RE =
  /\b(sma\s*\/?\s*smk|smk\s*\/?\s*sma|lulusan\s+sma|lulusan\s+smk|minimal\s+sma|minimal\s+smk|sederajat|slta|diploma\s*\/?\s*sma)\b/i;

/**
 * Menggabungkan judul, deskripsi, dan requirements (yang berupa teks) menjadi satu string untuk dicocokkan. `filter((x): x is string => ...)` memakai type guard sehingga hasilnya `string[]`.
 */
function careerLevelText(job: CareerLevelFields): string {
  const req = Array.isArray(job.requirements) // syarat digabung menjadi satu teks
    ? job.requirements.filter((x): x is string => typeof x === "string").join(" ") // ambil hanya syarat berupa teks
    : ""; // tanpa syarat: kosong
  return `${typeof job.title === "string" ? job.title : ""} ${typeof job.description === "string" ? job.description : ""} ${req}`; // teks gabungan judul, deskripsi, dan syarat
}

/**
 * Deteksi deterministik jenjang karier dari kolom `type`, judul, deskripsi, dan syarat (tanpa kolom database baru). Nilai kembali: daftar jenjang yang cocok (bisa lebih dari satu). Magang juga cocok bila `type === "internship"`. Efek samping: tidak ada.
 */
/** Deteksi deterministik jenjang karier dari kolom `type`, judul, deskripsi, dan syarat (tanpa kolom DB baru). */
export function detectCareerLevels(job: CareerLevelFields): CareerLevelKey[] {
  const levels: CareerLevelKey[] = []; // wadah jenjang
  const text = careerLevelText(job); // teks gabungan lowongan
  const jobType = typeof job.type === "string" ? job.type.trim().toLowerCase() : ""; // jenis pekerjaan huruf kecil
  if (jobType === "internship" || INTERNSHIP_RE.test(text)) levels.push("internship"); // magang bila jenis internship atau teks cocok
  if (FRESH_GRAD_RE.test(text)) levels.push("fresh-grad"); // fresh graduate
  if (SMA_SMK_RE.test(text)) levels.push("sma-smk"); // SMA atau SMK
  return levels; // kembalikan jenjang
}

/**
 * True bila lowongan cocok dengan kunci penyaring jenjang ("internship", "fresh-grad", "sma-smk"); kunci lain false.
 */
/** True bila lowongan cocok dengan kunci penyaring jenjang karier (`internship`, `fresh-grad`, `sma-smk`). */
export function matchesCareerLevelFilter(job: CareerLevelFields, filter: string): boolean {
  if (filter !== "internship" && filter !== "fresh-grad" && filter !== "sma-smk") return false; // hanya tiga jenjang yang dikenal
  return detectCareerLevels(job).includes(filter); // cocok bila jenjang terdeteksi
}

// Judul dan label per jenjang untuk teks keadaan kosong.
const CAREER_LEVEL_COPY: Record<CareerLevelKey, { title: string; label: string }> = {
  internship: { title: "Belum ada lowongan Magang", label: "Magang" }, // judul dan label magang
  "fresh-grad": { title: "Belum ada lowongan Fresh Grad", label: "Fresh Grad" }, // judul dan label fresh graduate
  "sma-smk": { title: "Belum ada lowongan SMA/SMK", label: "SMA/SMK" }, // judul dan label SMA atau SMK
};

// Label tombol pemindai di halaman Lowongan. Teks lain menyebutnya dengan nama ini, bukan dengan letaknya.
/** Label tombol pemindai di halaman Lowongan; teks lain menyebutnya dengan nama ini, bukan dengan letaknya. */
export const SCANNER_BUTTON_LABEL = "Cari lowongan baru dari banyak situs";

/**
 * Subjudul saat tidak ada lowongan yang tampil: dengan kata cari -> saran ganti kata kunci atau tekan tombol pemindai; tanpa kata cari -> ajakan menekan tombol pemindai.
 */
/**
 * Subjudul halaman Lowongan saat tidak ada lowongan yang tampil. Tombol pemindai ada di atas kotak cari, bukan di
 * bawah, dan keadaan kosong di bawahnya tidak punya tombol itu (uji klik 21 November 2026, temuan 27), jadi teks
 * menyebut tombolnya dengan nama dan tanpa kata letak.
 */
export function jobsEmptySubtitle(searchQuery: string): string {
  const q = searchQuery.trim(); // kata pencarian tanpa spasi tepi
  return q // ada kata pencarian:
    ? `Tidak ada lowongan untuk pencarian "${q}". Coba kata kunci lain, atau tekan "${SCANNER_BUTTON_LABEL}".` // saran kata kunci lain atau tombol pencarian
    : `Mulai dengan menekan "${SCANNER_BUTTON_LABEL}".`; // tanpa kata: ajakan menekan tombol pencarian
}

// Teks keadaan kosong umum.
export const GENERIC_EMPTY_TITLE = "Tidak ada lowongan yang cocok";
export const GENERIC_EMPTY_TEXT = "Coba ubah penyaring atau kata kunci pencarian."; // isi teks umum bila hasil kosong

/**
 * Teks keadaan kosong halaman Lowongan. Tiap penyaring menyebut apa yang dicari (bukan teks umum) dan memberi langkah berikutnya.
 *
 * Urutan keputusan: pindai terakhir tanpa hasil (dengan petunjuk backend bila ada); penyaring tempat kerja tanpa hasil (dijalankan di server, jadi kosong berarti memang tidak ada); belum ada lowongan dan tanpa kata cari (ajak memindai); saringan "Tersimpan" kosong; pencarian tanpa hasil;
 * penyaring "high-match" (80 persen; skor per pengguna sehingga dihitung di klien, hanya dari lowongan yang termuat, dengan catatan skill profil kosong atau galat); penyaring jenjang karier; terakhir teks umum.
 * Beberapa baris di dalam fungsi memuat penanda STATUS; jangan dipisahkan dari kode di bawahnya. Efek samping: tidak ada.
 */
/**
 * Teks keadaan kosong halaman Lowongan. Tiap penyaring menyebut apa yang dicari, bukan teks umum, dan memberi
 * langkah berikutnya. Penyaring tempat kerja dijalankan di server (workplaceQueryFilter), jadi kosongnya berarti
 * tidak ada lowongan seperti itu untuk pencarian ini. Penyaring 80% tetap di klien karena skornya per pengguna:
 * ia hanya melihat lowongan yang termuat (paling banyak JOBS_PAGE_LIMIT yang terbaru).
 */
export function jobsEmptyState(input: JobsEmptyInput): JobsEmptyState {
  // STATUS UAT-039: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/jobsScanResultList.test.ts) | E2E BELUM
  if (input.scanFoundNothing && input.loadedCount === 0) {
    // STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
    // Petunjuk backend menyebut sebabnya (mis. lowongan cocok tetapi di luar Indonesia) dan saran lokasinya, jadi saran
    // "ubah atau kosongkan kota" di bawah tidak dipakai: mengosongkan kota hanya mengembalikan bawaan Indonesia dan remote.
    const hints = [...(input.scanHints ?? [])];
    if (hints.length > 0) { // ada petunjuk pencarian:
      return { // kartu kosong dengan petunjuk
        title: "Pencarian terakhir tidak menemukan lowongan", // judul
        text: `Coba kata kunci lain atau pilih lebih banyak situs lowongan. Pilih "Tampilkan semua lowongan" untuk kembali ke daftar biasa.`, // isi
        action: null, // tanpa aksi
        hints, // petunjuk dari pencarian
      };
    }
    return { // kartu kosong tanpa petunjuk
      title: "Pencarian terakhir tidak menemukan lowongan", // judul
      text: `Coba kata kunci lain, ubah atau kosongkan kota, atau pilih lebih banyak situs lowongan. Pilih "Tampilkan semua lowongan" untuk kembali ke daftar biasa.`, // isi
      action: null, // tanpa aksi
    };
  }
  const query = input.searchQuery.trim(); // kata pencarian
  const among = `${input.loadedCount} lowongan yang dimuat${query ? ` untuk pencarian "${query}"` : ""}`; // kalimat jumlah lowongan yang dimuat

  const wp = WORKPLACE_COPY[input.filter]; // salinan kartu menurut filter tempat kerja
  if (wp && input.loadedCount === 0) { // filter tempat kerja tanpa lowongan dimuat
    return { // kartu kosong tempat kerja
      title: wp.title, // judul
      text: `Penyaring ini mencari di semua lowongan aktif, dan tidak ada yang berlabel ${wp.label}${query ? ` untuk pencarian "${query}"` : ""}. Coba pilih "Semua"${query ? " atau ganti kata kunci" : ""}.`, // isi
      action: null, // tanpa aksi
    };
  }

  if (input.loadedCount === 0 && !query) { // belum ada lowongan dan tanpa pencarian
    return { // kartu ajakan mencari
      title: "Belum ada lowongan", // judul
      text: `Tekan "${SCANNER_BUTTON_LABEL}" untuk mencari lowongan dari JobStreet, Glints, Kalibrr, Dealls, dan situs karier perusahaan.`, // isi
      action: "scanner", // aksi: buka pencari
    };
  }
  const saved = savedFilterEmpty({ filter: input.filter, savedCount: input.savedCount, loadFailed: input.savedLoadFailed }); // filter tersimpan kosong
  if (saved) return { ...saved, action: null }; // kartu filter tersimpan

  if (input.loadedCount === 0) { // pencarian tanpa hasil
    return { // kartu pencarian kosong
      title: GENERIC_EMPTY_TITLE, // judul
      text: `Tidak ada lowongan untuk pencarian "${query}". Coba kata kunci yang lebih umum, misalnya nama posisi atau kota, atau hapus pencarian.`, // isi
      action: null, // tanpa aksi
    };
  }

  if (input.filter === "high-match") { // filter kecocokan tinggi
    if (input.profileHasSkills === false) return { title: "Skill di profilmu belum terisi", text: `${NO_PROFILE_SKILLS_TEXT}.`, action: "profile" }; // profil tanpa skill
    if (input.skillsError) return { title: GENERIC_EMPTY_TITLE, text: input.skillsError, action: null }; // galat memuat skill
    const limitNote = input.loadedCount >= JOBS_PAGE_LIMIT ? ` (paling banyak ${JOBS_PAGE_LIMIT} yang terbaru)` : ""; // catatan batas jumlah halaman
    const basis = // dasar perhitungan
      input.scoredCount === 0 || input.topScore === null // tidak ada skor yang bisa dihitung
        ? `Dari ${among}, belum ada yang skor kecocokannya bisa dihitung karena lowongannya tidak menyebut skill yang terbaca.` // kalimat tidak ada skor
        : `Dari ${among}, ${input.scoredCount} punya skor kecocokan dan yang tertinggi ${input.topScore}%.`; // kalimat ada skor dan skor tertinggi
    return { // kartu kecocokan tinggi kosong
      title: `Belum ada kecocokan ${HIGH_MATCH_THRESHOLD}% ke atas`, // judul dengan ambang
      text: `${basis} Penyaring ini hanya menghitung lowongan yang dimuat di layar${limitNote}. Coba cari nama skill atau posisi di kotak cari, atau lengkapi skill di Profil.`, // isi
      action: null, // tanpa aksi
    };
  }

  const levelCopy = CAREER_LEVEL_COPY[input.filter as CareerLevelKey]; // salinan kartu menurut jenjang karier
  if (levelCopy) { // ada salinan:
    return { // kartu jenjang kosong
      title: levelCopy.title, // judul
      text: `Dari ${among}, belum ada yang menyebut kategori ${levelCopy.label}. Coba pilih "Semua", cari kata kunci seperti "${levelCopy.label}", atau pindai lowongan baru.`, // isi
      action: null, // tanpa aksi
    };
  }

  return { title: GENERIC_EMPTY_TITLE, text: GENERIC_EMPTY_TEXT, action: null }; // kartu kosong umum
}

// ---- Penyaring situs sumber (UAT-037) --------------------------------------------------------------------------------

/**
 * Nilai pilihan "Semua situs" pada penyaring Situs di halaman Lowongan. Kode BEKU (UAT-037).
 */
// STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah
/** Nilai pilihan "Semua situs" pada penyaring Situs di halaman Lowongan. */
export const SOURCE_FILTER_ALL = "all";

/**
 * Satu pilihan penyaring Situs: kode sumber (huruf kecil), nama tampilan (sama dengan label "Sumber" di kartu), dan jumlah lowongan.
 */
export interface SourceOption { // opsi sumber
  /** Nilai `jobs.platform_source`, huruf kecil. */
  source: string; // kunci sumber
  /** Nama tampilan, sama dengan label "Sumber" di kartu (lib/platforms.ts). */
  label: string; // label tampilan
  count: number; // jumlah lowongan dari sumber ini
}

// Kode sumber ternormalkan (huruf kecil, tanpa spasi tepi); bukan teks -> "".
const sourceKey = (value: unknown): string => (typeof value === "string" ? value.trim().toLowerCase() : "");

/**
 * Pilihan penyaring Situs: hanya sumber yang ada di `jobs`, dengan jumlahnya.
 *
 * Langkah: hitung per sumber dalam `Map` (`counts.get(key) ?? 0` + 1); bila `selected` tidak ada di data, tetap dimuat dengan jumlah 0 supaya pilihan pengguna terlihat dan bisa dilepas; urut terbanyak dulu lalu menurut nama (`localeCompare(..., "id")`).
 * Lowongan tanpa sumber tidak punya pilihan sendiri. Efek samping: tidak ada.
 */
/**
 * Pilihan penyaring Situs: hanya sumber yang ada di `jobs` yang diberikan, dengan jumlahnya. Urutan: terbanyak dulu,
 * lalu menurut nama. `selected` yang tidak ada di `jobs` (mis. pencarian diganti) tetap dimuat dengan jumlah 0, supaya
 * pilihan pengguna tetap terlihat dan bisa dilepas lewat "Semua situs". Lowongan tanpa sumber tidak punya pilihan sendiri.
 */
export function jobSourceOptions(jobs: ReadonlyArray<{ platform_source?: unknown }>, selected: string = SOURCE_FILTER_ALL): SourceOption[] {
  const counts = new Map<string, number>(); // hitungan per sumber
  for (const job of jobs) { // tiap lowongan
    const key = sourceKey(job.platform_source); // kunci sumber
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1); // tambah hitungan
  }
  if (selected !== SOURCE_FILTER_ALL && !counts.has(selected)) counts.set(selected, 0); // sumber terpilih tanpa lowongan tetap tampil dengan hitungan 0
  return [...counts] // ubah menjadi daftar opsi
    .map(([source, count]) => ({ source, label: platformLabel(source), count })) // tiap opsi punya label
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "id")); // urut jumlah terbanyak lalu nama
}

/**
 * True bila lowongan berasal dari situs yang dipilih. "all" meloloskan semuanya, termasuk yang tanpa sumber.
 */
/** Apakah lowongan ini berasal dari situs yang dipilih. "all" meloloskan semuanya, termasuk yang tanpa sumber. */
export function matchesSourceFilter(job: { platform_source?: unknown }, source: string): boolean {
  return source === SOURCE_FILTER_ALL || sourceKey(job.platform_source) === source; // semua sumber, atau sumber yang sama
}

/**
 * Teks keadaan kosong bila penyaring Situs yang mengosongkan daftar: ada lowongan yang lolos penyaring dan pencarian lain (`candidateCount`) tetapi tidak satu pun dari situs yang dipilih. null = bukan karena penyaring Situs.
 */
/**
 * Teks keadaan kosong bila penyaring Situs-lah yang mengosongkan daftar: ada lowongan yang lolos penyaring dan
 * pencarian lain (`candidateCount`), tetapi tidak satu pun dari situs yang dipilih. null = bukan karena penyaring Situs.
 */
export function sourceFilterEmptyState(input: { source: string; candidateCount: number; shownCount: number }): { title: string; text: string } | null {
  if (input.source === SOURCE_FILTER_ALL || input.candidateCount === 0 || input.shownCount > 0) return null; // bukan filter sumber, tanpa kandidat, atau ada yang tampil: tanpa kartu
  const label = platformLabel(input.source); // label sumber
  return { // kartu kosong sumber
    title: `Belum ada lowongan dari ${label}`, // judul
    text: `Dari ${input.candidateCount} lowongan yang cocok dengan penyaring dan pencarian lain, tidak ada yang bersumber dari ${label}. Pilih "Semua situs" pada penyaring Situs untuk melihat semuanya.`, // isi
  };
}

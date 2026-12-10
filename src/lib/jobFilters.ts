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
import type { SearchHint } from "./searchHints.ts";
import { platformLabel } from "./platforms.ts";

/**
 * True bila nama host mengarah ke mesin lokal atau uji. Langkah: huruf kecil dan buang kurung siku IPv6 (`/^\[|\]$/g`: "[" di awal atau "]" di akhir); lalu cocok bila `localhost`, berakhiran `.localhost` atau `.test`, `0.0.0.0`, `::1`, pola IPv4 loopback `/^127\.\d+\.\d+\.\d+$/`, atau memuat "httpbin".
 */
/** Hostnames that point at a test or local machine rather than a company. */
function isTestHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".test") ||
    h === "0.0.0.0" ||
    h === "::1" ||
    /^127\.\d+\.\d+\.\d+$/.test(h) ||
    h.includes("httpbin")
  );
}

/**
 * True bila alamat adalah http(s) ke host nyata. Langkah: bukan string atau kosong -> false; `new URL(...)` di try/catch (alamat rusak melempar galat -> false); skema selain http dan https -> false; host kosong -> false; host uji -> false.
 * Efek samping: tidak ada. Kalau diubah: melonggarkan pemeriksaan skema atau host membuat lowongan ke server uji tampil ke pengguna.
 */
/** True for an http(s) address of a real host. Missing, malformed, other schemes and test hosts are false. */
export function isRealJobUrl(url: unknown): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (!parsed.hostname) return false;
  return !isTestHost(parsed.hostname);
}

/**
 * True untuk sumber yang ditulis tes e2e: nilai yang diawali "e2e" atau "httpbin" (regex `/^(e2e|httpbin)/` setelah `trim` dan huruf kecil).
 */
/** True for the sources the end-to-end tests write: `e2e-mock`, `e2e`, `httpbin`. */
export function isTestSource(source: unknown): boolean {
  if (typeof source !== "string") return false;
  return /^(e2e|httpbin)/.test(source.trim().toLowerCase());
}

/**
 * True untuk sumber lowongan pribadi off-portal: `off_portal_link`, `off_portal_poster`, `off_portal_caption` (impor tautan, poster, atau caption).
 */
/** True untuk sumber lowongan pribadi off-portal (tautan, poster, atau caption). */
export function isOffPortalSource(source: unknown): boolean {
  if (typeof source !== "string") return false;
  const s = source.trim().toLowerCase();
  return s === "off_portal_link" || s === "off_portal_poster" || s === "off_portal_caption";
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
  if (typeof source !== "string") return false;
  const s = source.trim().toLowerCase();
  return (SUPPORTED_PORTAL_SOURCES as readonly string[]).includes(s) || isOffPortalSource(s);
}

/**
 * Bagian baris `jobs` yang dibaca penyaring: `status`, `external_url`, `platform_source`, `description` (semua `unknown` karena data tidak dipercaya).
 */
export interface JobFilterFields {
  status?: unknown;
  external_url?: unknown;
  platform_source?: unknown;
  description?: unknown;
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
  if (job.status !== "active" || isTestSource(job.platform_source)) return false;
  if (!isSupportedJobSource(job.platform_source)) return false;
  if (isRealJobUrl(job.external_url)) return true;
  if (isOffPortalSource(job.platform_source) && typeof job.description === "string" && OFF_PORTAL_EMAIL_RE.test(job.description)) {
    return true;
  }
  return false;
}

/**
 * Menyaring daftar lowongan dengan `isVisibleJob`. Tipe generik `T extends JobFilterFields` = tipe baris apa pun yang punya bidang-bidang itu; tipe hasil sama dengan masukan.
 */
export function visibleJobs<T extends JobFilterFields>(jobs: readonly T[]): T[] {
  return jobs.filter(isVisibleJob);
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
  return new Date(now.getTime() - JOB_MAX_AGE_DAYS * 86_400_000).toISOString().slice(0, 10);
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
  apply_url?: unknown;
  url?: unknown;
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
  const primary = new Set<string>();
  const fallback = new Set<string>();
  for (const group of groups) {
    for (const job of group.jobs ?? []) {
      const stored = typeof job.apply_url === "string" && job.apply_url ? job.apply_url : job.url;
      const other = stored === job.apply_url ? job.url : job.apply_url;
      if (isHttp(stored)) primary.add(stored);
      if (isHttp(other)) fallback.add(other);
    }
  }
  return [...new Set([...primary, ...fallback])].slice(0, SCAN_URL_MAX);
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
  const order = new Map<string, number>();
  jobs.forEach((job, i) => {
    for (const u of [job.apply_url, job.url]) {
      if (typeof u === "string" && /^https?:\/\//i.test(u) && !order.has(u)) order.set(u, i);
    }
  });
  return order;
}

/**
 * Himpunan alamat lowongan di luar Indonesia (`location_eligible === false`), untuk lencana "Di luar Indonesia" di kartu. Kode BEKU (UAT-022).
 */
// STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
/** Alamat lowongan yang berlokasi di luar Indonesia (location_eligible === false), untuk lencana "Di luar Indonesia" di kartu. */
export function scanOutsideIndonesiaUrls(jobs: ReadonlyArray<ScanResultJob>): Set<string> {
  const out = new Set<string>();
  for (const job of jobs) {
    if (job.location_eligible !== false) continue;
    for (const u of [job.apply_url, job.url]) {
      if (typeof u === "string" && /^https?:\/\//i.test(u)) out.add(u);
    }
  }
  return out;
}

/**
 * Memecah daftar menjadi potongan berukuran `size` (minimal 1): loop melompat sebesar `size` dan `slice(i, i + size)`. Dipakai agar kueri `.in()` tidak terlalu panjang. Nilai kembali: array potongan.
 */
export function chunkList<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += Math.max(1, size)) out.push(list.slice(i, i + Math.max(1, size)));
  return out;
}

/**
 * Subjudul saat daftar hanya memuat hasil pencarian terakhir: tanpa hasil, semua tampil, atau sebagian (sisanya tersaring, kembar, tidak aktif, atau gagal disimpan).
 */
/** Subjudul halaman Lowongan saat daftar hanya memuat hasil pencarian terakhir. */
export function scanResultSubtitle(shown: number, total: number): string {
  if (total === 0) return "Pencarian terakhir tidak menemukan lowongan.";
  if (shown >= total) return `Menampilkan ${shown} lowongan dari pencarian terakhir.`;
  return `Menampilkan ${shown} dari ${total} lowongan pencarian terakhir. Sisanya tersaring oleh penyaring aktif, kembar dengan lowongan lain, sudah tidak aktif, atau gagal disimpan.`;
}

/**
 * Bidang yang dipakai mengenali kartu kembar (id, alamat, perusahaan, judul, lokasi, deskripsi); semua opsional agar baris sebagian aman.
 */
/** Bidang lowongan yang dipakai untuk mengenali kartu kembar. Semuanya opsional supaya baris sebagian tetap aman. */
export interface DedupeJobFields {
  id?: unknown;
  external_url?: unknown;
  company?: unknown;
  title?: unknown;
  location?: unknown;
  description?: unknown;
}

// Merapikan teks pembanding: huruf kecil, spasi berulang jadi satu, `trim`; bukan teks -> "".
const squash = (v: unknown): string => (typeof v === "string" ? v.toLowerCase().replace(/\s+/g, " ").trim() : "");

/**
 * Alamat tanpa spasi tepi, tanpa fragmen (`/#.*$/`: "#" sampai akhir) dan tanpa garis miring penutup (`/\/+$/`). Parameter kueri dipertahankan karena token Greenhouse membedakan lowongan.
 */
/** Alamat tanpa spasi tepi, tanpa fragmen (#app) dan tanpa garis miring penutup. Parameter kueri dipertahankan: token Greenhouse membedakan lowongan. */
function normalizedJobUrl(url: unknown): string {
  if (typeof url !== "string") return "";
  return url.trim().replace(/#.*$/, "").replace(/\/+$/, "");
}

/**
 * Sidik jari teks: hash FNV-1a 32 bit (mulai `0x811c9dc5`; tiap karakter XOR lalu kali `0x01000193` dengan `Math.imul`, `>>> 0` menjadikannya tak bertanda) digabung panjang teks, "panjang:hash-heksa". Supaya kunci kembaran tidak memuat seluruh deskripsi.
 */
/** Sidik jari teks (FNV-1a 32 bit + panjang) supaya kunci tidak memuat seluruh deskripsi. */
function textFingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length}:${h.toString(16)}`;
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
  const company = squash(job.company);
  const title = squash(job.title);
  const description = squash(job.description);
  if (!company || !title || !description) return null;
  return `${company}|${title}|${squash(job.location)}|${textFingerprint(description)}`;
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
  const ids = new Set<string>();
  const urls = new Set<string>();
  const contents = new Set<string>();
  const out: T[] = [];
  for (const job of jobs) {
    const id = typeof job.id === "string" || typeof job.id === "number" ? String(job.id) : "";
    const url = normalizedJobUrl(job.external_url);
    const content = jobContentKey(job);
    if ((id && ids.has(id)) || (url && urls.has(url)) || (content && contents.has(content))) continue;
    if (id) ids.add(id);
    if (url) urls.add(url);
    if (content) contents.add(content);
    out.push(job);
  }
  return out;
}

/**
 * Masukan penyusun subjudul: status memuat, sedang memindai, jumlah hasil pindai, jumlah termuat, jumlah tergambar, halaman penuh atau tidak, dan kata cari.
 */
export interface JobsSubtitleInput {
  loading: boolean;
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
  searchQuery: string;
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
  if (i.loading) return "Memuat lowongan...";
  if (i.scanning) return "Mencari lowongan baru. Hasil pencarian sebelumnya disembunyikan sampai pencarian ini selesai.";
  if (i.scanTotal !== null) return scanResultSubtitle(i.shownCount, i.scanTotal);
  if (i.loadedCount === 0) return jobsEmptySubtitle(i.searchQuery);
  if (i.shownCount === 0) return `Tidak ada lowongan yang cocok dengan penyaring dari ${i.loadedCount} lowongan yang dimuat.`;
  const partial = i.shownCount < i.loadedCount;
  if (i.pageFull) {
    return partial
      ? `Menampilkan ${i.shownCount} dari ${i.loadedCount} lowongan terbaru yang dimuat. Pakai kotak cari untuk menemukan yang lain.`
      : `Menampilkan ${i.shownCount} lowongan terbaru. Pakai kotak cari untuk menemukan yang lain.`;
  }
  return partial
    ? `Menampilkan ${i.shownCount} dari ${i.loadedCount} lowongan yang dimuat.`
    : `${i.shownCount} lowongan ditemukan dari sumber yang didukung`;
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
  if (i.scanning) return "scanning";
  if (i.loading || (i.fetching && i.shownCount === 0)) return "loading";
  if (i.hasError) return "error";
  return i.shownCount > 0 ? "list" : "empty";
}

/**
 * Saringan `or` PostgREST: `posted_at.gte.<tanggal>,posted_at.is.null` = tayang sejak tanggal batas, ATAU tanpa tanggal tayang (tidak dibuang hanya karena tanpa tanggal). Koma di dalam `or` berarti OR.
 */
/** Saringan `or` PostgREST: tayang sejak freshSinceDate, atau tanpa tanggal tayang (tidak dibuang hanya karena itu). */
export function freshJobsFilter(now: Date = new Date()): string {
  return `posted_at.gte.${freshSinceDate(now)},posted_at.is.null`;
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
  return raw.replace(/[,():"'\\%*]/g, " ").split(/\s+/).map((t) => t.trim()).filter(Boolean).slice(0, 5).map((t) => t.slice(0, 40));
}

// Alias lokasi umum di Indonesia: anggota satu grup dianggap setara saat mencari (mis. jogja, yogyakarta, diy). Tipe `readonly (readonly string[])[]` = array hanya-baca berisi array hanya-baca.
/** Alias lokasi umum di Indonesia; seluruh anggota satu grup dianggap setara saat mencari. */
export const LOCATION_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ["jogja", "yogyakarta", "diy", "daerah istimewa yogyakarta"],
  ["jaksel", "jakarta selatan"],
  ["jakpus", "jakarta pusat"],
  ["jakbar", "jakarta barat"],
  ["jaktim", "jakarta timur"],
  ["jakut", "jakarta utara"],
  ["sby", "surabaya"],
  ["bdg", "bandung"],
  ["smg", "semarang"],
  ["solo", "surakarta"],
];

/**
 * Menormalkan frasa lokasi: `normalize("NFD")` memecah huruf beraksen, `/[\u0300-\u036f]/g` membuang tanda aksen, huruf kecil, karakter selain a-z 0-9 jadi spasi, `trim`, spasi berulang jadi satu.
 */
const normalizeLocationPhrase = (value: string): string => value
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, " ")
  .trim()
  .replace(/\s+/g, " ");

// Peta frasa ternormalkan -> grup alias, dibangun dari `LOCATION_ALIAS_GROUPS` (tiap anggota menunjuk ke grupnya).
const locationAliasByPhrase = new Map<string, readonly string[]>();
for (const group of LOCATION_ALIAS_GROUPS) {
  for (const phrase of group) locationAliasByPhrase.set(normalizeLocationPhrase(phrase), group);
}
/**
 * Istilah payung satu arah: "jabodetabek" mencakup kelima kota, tetapi mencari "Bogor" tidak ikut menampilkan lowongan Jakarta atau Bekasi (review 25 November 2026). Kota anggota hanya diperluas ke payungnya (lowongan berlokasi "Jabodetabek"), tidak ke kota anggota lain; lihat loop di bawah.
 */
/**
 * Istilah payung satu arah: "jabodetabek" mencakup kelima kota, tetapi mencari "Bogor" tidak ikut menampilkan
 * lowongan Jakarta atau Bekasi (review 25 November 2026).
 */
export const LOCATION_UMBRELLAS: Readonly<Record<string, readonly string[]>> = {
  jabodetabek: ["jabodetabek", "jakarta", "bogor", "depok", "tangerang", "bekasi"],
};
for (const [umbrella, cities] of Object.entries(LOCATION_UMBRELLAS)) {
  locationAliasByPhrase.set(umbrella, cities);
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
  const terms = searchTerms(raw);
  const aliases = [...locationAliasByPhrase.entries()].sort((a, b) => b[0].split(" ").length - a[0].split(" ").length);
  const groups: SearchGroup[] = [];
  for (let index = 0; index < terms.length;) {
    let matched: { length: number; group: readonly string[] } | undefined;
    for (const [phrase, group] of aliases) {
      const phraseTerms = phrase.split(" ");
      const candidate = terms.slice(index, index + phraseTerms.length).map(normalizeLocationPhrase).join(" ");
      if (candidate === phrase) { matched = { length: phraseTerms.length, group }; break; }
    }
    if (matched) {
      groups.push({ terms: [...matched.group], locationOnly: true });
      index += matched.length;
    } else {
      groups.push({ terms: [terms[index]], locationOnly: false });
      index += 1;
    }
  }
  return groups;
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
  return jobSearchGroups(raw).map(({ terms, locationOnly }) => {
    if (locationOnly) return terms.map((term) => `location.ilike.*${term}*`).join(",");
    const term = terms[0];
    return ["title", "company", "location"].map((col) => `${col}.ilike.*${term}*`).join(",");
  });
}

/**
 * Pencocokan yang sama di klien: setiap kata ada di judul, perusahaan, atau lokasi (tanpa membedakan huruf besar). Untuk syarat lokasi, salah satu alias harus cocok sebagai kata utuh (dibungkus spasi). `every`/`some` = semua/minimal satu elemen memenuhi.
 */
/** Pencocokan yang sama di klien: setiap kata ada di judul, perusahaan, atau lokasi (tanpa membedakan huruf besar). */
export function matchesJobSearch(job: { title?: string | null; company?: string | null; location?: string | null }, raw: string): boolean {
  const hay = normalizeLocationPhrase(`${job.title ?? ""} ${job.company ?? ""} ${job.location ?? ""}`);
  const location = ` ${normalizeLocationPhrase(job.location ?? "")} `;
  return jobSearchGroups(raw).every(({ terms, locationOnly }) => {
    if (!locationOnly) return hay.includes(normalizeLocationPhrase(terms[0]));
    return terms.some((term) => location.includes(` ${normalizeLocationPhrase(term)} `));
  });
}

// Kata cari "[UJI]" untuk lowongan uji Applify (diisi agen tanpa Ekstensi Browser).
/** Kata cari untuk lowongan uji Applify ("[UJI] Staf Uji Coba"). Diisi agen tanpa Ekstensi Browser. */
export const TEST_LISTING_QUERY = "[UJI]";

// Kunci penyimpanan lokal (localStorage) agar banner panduan ekstensi di halaman Lowongan bisa ditutup permanen. `BannerStorageLike` = bentuk minimal penyimpanan (method opsional) supaya bisa dites dengan penyimpanan palsu.
/** Kunci penyimpanan lokal agar banner panduan ekstensi di halaman Lowongan bisa ditutup permanen oleh pengguna. */
export const EXTENSION_BANNER_DISMISSED_KEY = "applify_jobs_extension_banner_dismissed";

export interface BannerStorageLike {
  getItem?: (key: string) => string | null;
  setItem?: (key: string, value: string) => void;
}

/**
 * Mengambil penyimpanan lokal browser dengan aman: `globalThis.localStorage ?? null` di dalam try/catch (mengakses penyimpanan yang diblokir bisa melempar galat). Di Node (tes) hasilnya null.
 */
function getBrowserBannerStorage(): BannerStorageLike | null {
  try {
    const host = globalThis as { localStorage?: BannerStorageLike };
    return host.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * True bila pengguna sudah menutup banner (nilai tersimpan tepat "1"). Dibungkus try/catch supaya aman di mode privat; parameter bawaan memakai penyimpanan browser.
 */
/** Baca status tutup banner panduan ekstensi dari localStorage dengan try/catch agar aman di mode privat. */
export function isExtensionBannerDismissed(storage: BannerStorageLike | null | undefined = getBrowserBannerStorage()): boolean {
  try {
    return storage?.getItem?.(EXTENSION_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Menyimpan penanda tutup banner. Nilai kembali: true bila berhasil menulis, false bila penyimpanan tidak ada atau galat. Efek samping: menulis ke penyimpanan lokal.
 */
/** Simpan status tutup banner panduan ekstensi ke localStorage dengan try/catch. */
export function dismissExtensionBanner(storage: BannerStorageLike | null | undefined = getBrowserBannerStorage()): boolean {
  try {
    if (typeof storage?.setItem !== "function") return false;
    storage.setItem(EXTENSION_BANNER_DISMISSED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/**
 * True bila kotak cari memuat penanda lowongan uji ("uji" atau "[uji]", tanpa membedakan huruf). `replace(/[[\]]/g, "")` membuang tanda kurung siku.
 */
/** True bila kotak cari sudah memuat penanda lowongan uji ("uji" atau "[uji]", tanpa membedakan huruf). */
export function isTestListingQuery(raw: string): boolean {
  return searchTerms(raw).some((t) => t.replace(/[[\]]/g, "").toLowerCase() === "uji");
}

// Judul dan teks keadaan kosong saringan "Tersimpan".
export const SAVED_EMPTY_TITLE = "Belum ada lowongan tersimpan";
export const SAVED_EMPTY_TEXT = "Tekan ikon simpan pada kartu lowongan untuk menyimpannya.";

/**
 * Teks keadaan kosong untuk saringan "Tersimpan". null bila teks umum yang benar: ada lowongan tersimpan (kosongnya karena pencarian), atau daftar tersimpan gagal dimuat (kosongnya belum tentu berarti belum menyimpan apa pun), atau saringan bukan "saved".
 */
/**
 * Teks keadaan kosong untuk saringan "Tersimpan". null bila teks umum ("Tidak ada lowongan yang cocok") yang
 * benar: ada lowongan tersimpan (jadi kosongnya karena pencarian), atau daftar tersimpan gagal dimuat
 * (kosongnya belum tentu berarti pengguna belum menyimpan apa pun).
 */
export function savedFilterEmpty(input: { filter: string; savedCount: number; loadFailed: boolean }): { title: string; text: string } | null {
  if (input.filter !== "saved" || input.loadFailed || input.savedCount > 0) return null;
  return { title: SAVED_EMPTY_TITLE, text: SAVED_EMPTY_TEXT };
}

// ---- Penyaring tempat kerja dan keadaan kosong halaman Lowongan (uji klik 20 November 2026, temuan 7) --------------

/**
 * Jenis tempat kerja: "remote", "hybrid", "on-site".
 */
export type WorkplaceKind = "remote" | "hybrid" | "on-site";

interface WorkplaceFields {
  workplace_type?: unknown;
  location?: unknown;
  title?: unknown;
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
  const raw = typeof job.workplace_type === "string" ? job.workplace_type.trim().toLowerCase().replace(/[\s_]+/g, "-") : "";
  if (raw === "remote" || raw === "hybrid") return raw;
  if (raw === "on-site" || raw === "onsite") return "on-site";
  if (raw) return null;
  const text = `${typeof job.location === "string" ? job.location : ""} ${typeof job.title === "string" ? job.title : ""}`.toLowerCase();
  if (/\bhybrid\b/.test(text)) return "hybrid";
  if (/\b(remote|wfh|work from home)\b/.test(text)) return "remote";
  return null;
}

/**
 * True bila lowongan cocok dengan kunci penyaring tempat kerja; kunci lain selalu false. Dipakai sebagai pemeriksa akhir di klien.
 */
/** Kunci penyaring halaman ("remote", "hybrid", "onsite") terhadap lowongan; kunci lain selalu false. */
export function matchesWorkplaceFilter(job: WorkplaceFields, filter: string): boolean {
  const wanted = WORKPLACE_FILTER_KIND[filter];
  return wanted !== undefined && workplaceKind(job) === wanted;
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
  const kind = WORKPLACE_FILTER_KIND[filter];
  if (!kind) return null;
  const exact = `workplace_type.eq.${kind}`;
  if (kind === "on-site") return exact;
  const hints = TEXT_HINTS[kind].flatMap((w) => [`location.ilike.*${w}*`, `title.ilike.*${w}*`]);
  return `${exact},and(workplace_type.is.null,or(${hints.join(",")}))`;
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
  searchQuery: string;
  /** Jumlah lowongan yang termuat untuk pencarian ini (sebelum penyaring klien). */
  loadedCount: number;
  savedCount: number;
  savedLoadFailed: boolean;
  /** null = skill profil belum dimuat atau gagal. */
  profileHasSkills: boolean | null;
  skillsError: string;
  /** Lowongan yang punya skor kecocokan, dan skor tertinggi di antaranya. */
  scoredCount: number;
  topScore: number | null;
}

/**
 * Hasil: `title`, `text`, `action` ("profile", "scanner", atau null; tombol di bawah teks), dan `hints` (petunjuk backend, hanya pada pencarian tanpa hasil).
 */
export interface JobsEmptyState {
  title: string;
  text: string;
  /** Tombol di bawah teks: ke Profil, atau membuka pemindai lowongan. */
  action: "profile" | "scanner" | null;
  /** Petunjuk backend yang ditampilkan di bawah teks (hanya ada pada pencarian tanpa hasil). Kunci ini tidak ada bila kosong. */
  hints?: SearchHint[];
}

// Judul dan label per penyaring tempat kerja untuk teks kosong.
const WORKPLACE_COPY: Record<string, { title: string; label: string }> = {
  remote: { title: "Belum ada lowongan remote", label: "Remote" },
  hybrid: { title: "Belum ada lowongan hybrid", label: "Hybrid" },
  onsite: { title: "Belum ada lowongan di kantor", label: "Di kantor" },
};

// ---- Penyaring jenjang karier: Magang, Fresh Grad, SMA/SMK (47.3 P2-06, GAP-09) -------------------------------

/**
 * Jenjang karier: "internship" (magang), "fresh-grad", "sma-smk". `CareerLevelFields` = kolom yang dibaca (type, title, description, requirements).
 */
export type CareerLevelKey = "internship" | "fresh-grad" | "sma-smk";

export interface CareerLevelFields {
  type?: unknown;
  title?: unknown;
  description?: unknown;
  requirements?: unknown;
}

// Tiga regex pendeteksi jenjang dari teks (`\b...\b` kata utuh, `|` atau, flag `i` abaikan huruf besar kecil): magang (magang, intern, kerja praktik, pkl, kampus merdeka, msib); fresh grad (fresh graduate, lulusan baru, entry level, junior, "0-2 tahun", tanpa pengalaman, ...); SMA/SMK (sma/smk, lulusan sma, sederajat, slta, ...).
// `\s*` = spasi opsional; `[-–]` = tanda hubung biasa atau en dash; `(?:...)` = kelompok tanpa penangkapan.
const INTERNSHIP_RE = /\b(magang|intern|internship|kerja\s+praktik|pkl|kampus\s+merdeka|msib)\b/i;
const FRESH_GRAD_RE =
  /\b(fresh\s*grad(?:uate)?|lulusan\s+baru|entry[\s-]*level|junior|0\s*[-–]\s*[12]\s*tahun|tanpa\s+pengalaman|pengalaman\s+minimal\s+0|open\s+for\s+fresh|terbuka\s+untuk\s+fresh)\b/i;
const SMA_SMK_RE =
  /\b(sma\s*\/?\s*smk|smk\s*\/?\s*sma|lulusan\s+sma|lulusan\s+smk|minimal\s+sma|minimal\s+smk|sederajat|slta|diploma\s*\/?\s*sma)\b/i;

/**
 * Menggabungkan judul, deskripsi, dan requirements (yang berupa teks) menjadi satu string untuk dicocokkan. `filter((x): x is string => ...)` memakai type guard sehingga hasilnya `string[]`.
 */
function careerLevelText(job: CareerLevelFields): string {
  const req = Array.isArray(job.requirements)
    ? job.requirements.filter((x): x is string => typeof x === "string").join(" ")
    : "";
  return `${typeof job.title === "string" ? job.title : ""} ${typeof job.description === "string" ? job.description : ""} ${req}`;
}

/**
 * Deteksi deterministik jenjang karier dari kolom `type`, judul, deskripsi, dan syarat (tanpa kolom database baru). Nilai kembali: daftar jenjang yang cocok (bisa lebih dari satu). Magang juga cocok bila `type === "internship"`. Efek samping: tidak ada.
 */
/** Deteksi deterministik jenjang karier dari kolom `type`, judul, deskripsi, dan syarat (tanpa kolom DB baru). */
export function detectCareerLevels(job: CareerLevelFields): CareerLevelKey[] {
  const levels: CareerLevelKey[] = [];
  const text = careerLevelText(job);
  const jobType = typeof job.type === "string" ? job.type.trim().toLowerCase() : "";
  if (jobType === "internship" || INTERNSHIP_RE.test(text)) levels.push("internship");
  if (FRESH_GRAD_RE.test(text)) levels.push("fresh-grad");
  if (SMA_SMK_RE.test(text)) levels.push("sma-smk");
  return levels;
}

/**
 * True bila lowongan cocok dengan kunci penyaring jenjang ("internship", "fresh-grad", "sma-smk"); kunci lain false.
 */
/** True bila lowongan cocok dengan kunci penyaring jenjang karier (`internship`, `fresh-grad`, `sma-smk`). */
export function matchesCareerLevelFilter(job: CareerLevelFields, filter: string): boolean {
  if (filter !== "internship" && filter !== "fresh-grad" && filter !== "sma-smk") return false;
  return detectCareerLevels(job).includes(filter);
}

// Judul dan label per jenjang untuk teks keadaan kosong.
const CAREER_LEVEL_COPY: Record<CareerLevelKey, { title: string; label: string }> = {
  internship: { title: "Belum ada lowongan Magang", label: "Magang" },
  "fresh-grad": { title: "Belum ada lowongan Fresh Grad", label: "Fresh Grad" },
  "sma-smk": { title: "Belum ada lowongan SMA/SMK", label: "SMA/SMK" },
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
  const q = searchQuery.trim();
  return q
    ? `Tidak ada lowongan untuk pencarian "${q}". Coba kata kunci lain, atau tekan "${SCANNER_BUTTON_LABEL}".`
    : `Mulai dengan menekan "${SCANNER_BUTTON_LABEL}".`;
}

// Teks keadaan kosong umum.
export const GENERIC_EMPTY_TITLE = "Tidak ada lowongan yang cocok";
export const GENERIC_EMPTY_TEXT = "Coba ubah penyaring atau kata kunci pencarian.";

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
    if (hints.length > 0) {
      return {
        title: "Pencarian terakhir tidak menemukan lowongan",
        text: `Coba kata kunci lain atau pilih lebih banyak situs lowongan. Pilih "Tampilkan semua lowongan" untuk kembali ke daftar biasa.`,
        action: null,
        hints,
      };
    }
    return {
      title: "Pencarian terakhir tidak menemukan lowongan",
      text: `Coba kata kunci lain, ubah atau kosongkan kota, atau pilih lebih banyak situs lowongan. Pilih "Tampilkan semua lowongan" untuk kembali ke daftar biasa.`,
      action: null,
    };
  }
  const query = input.searchQuery.trim();
  const among = `${input.loadedCount} lowongan yang dimuat${query ? ` untuk pencarian "${query}"` : ""}`;

  const wp = WORKPLACE_COPY[input.filter];
  if (wp && input.loadedCount === 0) {
    return {
      title: wp.title,
      text: `Penyaring ini mencari di semua lowongan aktif, dan tidak ada yang berlabel ${wp.label}${query ? ` untuk pencarian "${query}"` : ""}. Coba pilih "Semua"${query ? " atau ganti kata kunci" : ""}.`,
      action: null,
    };
  }

  if (input.loadedCount === 0 && !query) {
    return {
      title: "Belum ada lowongan",
      text: `Tekan "${SCANNER_BUTTON_LABEL}" untuk mencari lowongan dari JobStreet, Glints, Kalibrr, Dealls, dan situs karier perusahaan.`,
      action: "scanner",
    };
  }
  const saved = savedFilterEmpty({ filter: input.filter, savedCount: input.savedCount, loadFailed: input.savedLoadFailed });
  if (saved) return { ...saved, action: null };

  if (input.loadedCount === 0) {
    return {
      title: GENERIC_EMPTY_TITLE,
      text: `Tidak ada lowongan untuk pencarian "${query}". Coba kata kunci yang lebih umum, misalnya nama posisi atau kota, atau hapus pencarian.`,
      action: null,
    };
  }

  if (input.filter === "high-match") {
    if (input.profileHasSkills === false) return { title: "Skill di profilmu belum terisi", text: `${NO_PROFILE_SKILLS_TEXT}.`, action: "profile" };
    if (input.skillsError) return { title: GENERIC_EMPTY_TITLE, text: input.skillsError, action: null };
    const limitNote = input.loadedCount >= JOBS_PAGE_LIMIT ? ` (paling banyak ${JOBS_PAGE_LIMIT} yang terbaru)` : "";
    const basis =
      input.scoredCount === 0 || input.topScore === null
        ? `Dari ${among}, belum ada yang skor kecocokannya bisa dihitung karena lowongannya tidak menyebut skill yang terbaca.`
        : `Dari ${among}, ${input.scoredCount} punya skor kecocokan dan yang tertinggi ${input.topScore}%.`;
    return {
      title: `Belum ada kecocokan ${HIGH_MATCH_THRESHOLD}% ke atas`,
      text: `${basis} Penyaring ini hanya menghitung lowongan yang dimuat di layar${limitNote}. Coba cari nama skill atau posisi di kotak cari, atau lengkapi skill di Profil.`,
      action: null,
    };
  }

  const levelCopy = CAREER_LEVEL_COPY[input.filter as CareerLevelKey];
  if (levelCopy) {
    return {
      title: levelCopy.title,
      text: `Dari ${among}, belum ada yang menyebut kategori ${levelCopy.label}. Coba pilih "Semua", cari kata kunci seperti "${levelCopy.label}", atau pindai lowongan baru.`,
      action: null,
    };
  }

  return { title: GENERIC_EMPTY_TITLE, text: GENERIC_EMPTY_TEXT, action: null };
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
export interface SourceOption {
  /** Nilai `jobs.platform_source`, huruf kecil. */
  source: string;
  /** Nama tampilan, sama dengan label "Sumber" di kartu (lib/platforms.ts). */
  label: string;
  count: number;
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
  const counts = new Map<string, number>();
  for (const job of jobs) {
    const key = sourceKey(job.platform_source);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (selected !== SOURCE_FILTER_ALL && !counts.has(selected)) counts.set(selected, 0);
  return [...counts]
    .map(([source, count]) => ({ source, label: platformLabel(source), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "id"));
}

/**
 * True bila lowongan berasal dari situs yang dipilih. "all" meloloskan semuanya, termasuk yang tanpa sumber.
 */
/** Apakah lowongan ini berasal dari situs yang dipilih. "all" meloloskan semuanya, termasuk yang tanpa sumber. */
export function matchesSourceFilter(job: { platform_source?: unknown }, source: string): boolean {
  return source === SOURCE_FILTER_ALL || sourceKey(job.platform_source) === source;
}

/**
 * Teks keadaan kosong bila penyaring Situs yang mengosongkan daftar: ada lowongan yang lolos penyaring dan pencarian lain (`candidateCount`) tetapi tidak satu pun dari situs yang dipilih. null = bukan karena penyaring Situs.
 */
/**
 * Teks keadaan kosong bila penyaring Situs-lah yang mengosongkan daftar: ada lowongan yang lolos penyaring dan
 * pencarian lain (`candidateCount`), tetapi tidak satu pun dari situs yang dipilih. null = bukan karena penyaring Situs.
 */
export function sourceFilterEmptyState(input: { source: string; candidateCount: number; shownCount: number }): { title: string; text: string } | null {
  if (input.source === SOURCE_FILTER_ALL || input.candidateCount === 0 || input.shownCount > 0) return null;
  const label = platformLabel(input.source);
  return {
    title: `Belum ada lowongan dari ${label}`,
    text: `Dari ${input.candidateCount} lowongan yang cocok dengan penyaring dan pencarian lain, tidak ada yang bersumber dari ${label}. Pilih "Semua situs" pada penyaring Situs untuk melihat semuanya.`,
  };
}

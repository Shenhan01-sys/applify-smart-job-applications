/**
 * jobDetail.ts : logika murni untuk kartu lowongan: kapan detail lengkap perlu diambil, cara menulis gaji, pembanding gaji, dan analisis kecocokan skill.
 *
 * PERAN
 * Lowongan dari JobStreet, Glints, dan Dealls di daftar hanya membawa ringkasan. Server punya dua endpoint untuk melengkapinya: `POST /api/jobs/:id/enrich` (mengambil deskripsi, requirements, gaji dari situs asal) dan
 * `GET /api/jobs/:id/salary-benchmark` (median gaji lowongan serupa). File ini berisi semua keputusan di sekitar kedua endpoint itu, tanpa memanggil jaringan: apakah sebuah kartu "tipis" dan perlu dilengkapi, apakah lowongan sudah ditutup,
 * bagaimana angka gaji ditulis ("Rp 5-7 jt / bulan"), bagaimana gaji dibandingkan dengan median, dan teks penjelasnya. Prinsipnya: tidak ada angka karangan; bila data tidak cukup, hasilnya "tidak cukup".
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/components/JobCard.tsx` (hampir semua fungsi), `src/lib/matchScore.ts` (`isPendingDetail`), `src/lib/savedJob.ts` dan `src/routes/automation-settings.tsx` (`salaryText`), `src/services/automationApi.ts`.
 * - Backend: `POST /api/jobs/:id/enrich` dan `GET /api/jobs/:id/salary-benchmark`; batas jumlah sampel pembanding (`BENCHMARK_MIN_SAMPLES`) sama dengan server.
 * - Tes penjaga: `tests/jobDetail.test.ts`, `tests/jobDetailStateBl005.test.ts`, `tests/jobLabels.test.ts`. Salah satu tes memastikan file ini tidak punya impor (murni).
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti kumpulan helper/accessor pada model `Job` (`getSalaryTextAttribute`, `isThin()`), ditambah perhitungan persentil seperti `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY salary) ...` yang di sini dikerjakan server dan hasilnya hanya
 * dibaca. `jobs.detail_state` ("pending", "complete", "unavailable") sepadan kolom enum status pengambilan detail.
 *
 * DAFTAR ISI
 * - Detail: `DETAIL_PLATFORMS`, `DETAIL_MIN_DESCRIPTION_LENGTH`, `JobDetailState`, `isClosedJob`, `isThinDetail`, `isProvisionalMatch`, `isPendingDetail`, `needsDetail`, `shouldCheckSource`, `needsGlintsNote`, `enrichFailureNote`, `mergeJobUpdate`.
 * - Gaji: `positive`, `currencyOf`, `decimal`, `group`, `compactRupiah`, `formatMoney`, `formatMoneyRange`, `PERIOD_LABELS`, `periodKey`, `salaryText`.
 * - Pembanding: `BENCHMARK_MIN_SAMPLES`, `BenchmarkView`, `monthlyFactor`, `benchmarkView`, `benchmarkText`, `benchmarkScale`.
 * - Skill: `matchBreakdown`, `skillAnalysisNote`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa Glints tidak diambil detailnya?"
 *    Jawab: halaman Glints dijaga captcha, jadi server tidak bisa mengambilnya otomatis. Pengguna diarahkan ke situs asal (`GLINTS_DETAIL_NOTE`).
 * 2. "Kenapa skor kecocokan di daftar bisa berubah setelah detail dibuka?"
 *    Jawab: skor dihitung dari teks yang ada. Ringkasan pendek memuat sedikit skill, jadi skor di daftar hanya perkiraan (`isProvisionalMatch`). Rumus dan kamus skill sama; yang berbeda hanya teks yang dibaca (uji klik 20 November 2026: 100 persen di daftar, 13 persen sesudah detail).
 * 3. "Bagaimana gaji dibandingkan dengan pasar?"
 *    Jawab: titik tengah gaji lowongan dibandingkan dengan p25 dan p75 median lowongan serupa (`benchmarkView`): di bawah p25 = "below", di atas p75 = "above", selain itu "within". Hanya bila satuannya bulanan atau tahunan dan mata uangnya sama; selain itu hanya median pasar yang ditampilkan.
 * 4. "Kenapa lowongan yang detailnya lengkap tetap dicek ke situs asal?"
 *    Jawab: hanya halaman aslinya yang tahu apakah lowongan masih dibuka (JobStreet tetap menampilkan halaman lowongan yang sudah Expired). Lihat `shouldCheckSource`.
 */
/**
 * Detail lowongan di kartu: kapan detail lengkap perlu diambil, bagaimana gaji ditulis, dan bagaimana gaji
 * lowongan dibandingkan dengan lowongan serupa.
 *
 * Baris lowongan dari JobStreet, Glints, dan Dealls hanya membawa ringkasan (deskripsi pendek, tanpa
 * requirements, sering tanpa gaji). Server punya dua endpoint untuk melengkapinya:
 *   POST /api/jobs/:id/enrich           mengambil deskripsi, requirements, dan gaji dari situs asal
 *   GET  /api/jobs/:id/salary-benchmark median gaji lowongan serupa yang mencantumkan gaji
 * Berkas ini hanya berisi logika murni di sekitar kedua endpoint itu. Tidak ada angka karangan: bila data
 * tidak cukup, hasilnya "tidak cukup", bukan perkiraan.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `node --test`.
 */

// ---- kapan detail perlu diambil ---------------------------------------------------------------------

/**
 * Sumber yang detailnya bisa diambil server: "jobstreet" dan "dealls". `as const` membuat array hanya-baca dengan tipe literal. Glints tidak ada karena dijaga captcha.
 * Kalau diubah: menambah sumber di sini membuat kartu mencoba mengambil detail dari sumber itu; server harus mendukungnya juga.
 */
/** Sumber yang detailnya bisa diambil server. Glints tidak: halamannya dijaga captcha. */
export const DETAIL_PLATFORMS = ["jobstreet", "dealls"] as const;

/**
 * Batas panjang deskripsi: kurang dari 600 karakter dianggap ringkasan. Kalau diubah: angka lebih besar membuat lebih banyak kartu dianggap tipis (lebih banyak permintaan enrich); lebih kecil membuat perkiraan skor dianggap pasti terlalu dini.
 */
/** Deskripsi yang lebih pendek dari ini dianggap ringkasan, bukan deskripsi lengkap. */
export const DETAIL_MIN_DESCRIPTION_LENGTH = 600;

// Catatan untuk lowongan Glints yang tipis.
export const GLINTS_DETAIL_NOTE = "Glints tidak mengizinkan detail diambil otomatis. Buka lowongan di Glints untuk deskripsi lengkap.";

/**
 * Status pengambilan detail yang ditulis server di `jobs.detail_state`: "pending" (belum lengkap), "complete", "unavailable" (tidak bisa diambil). Union type.
 */
// STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
export type JobDetailState = "pending" | "complete" | "unavailable";

/**
 * Bagian baris `jobs` yang dibutuhkan fungsi di file ini. Semua bidang opsional dan sebagian `unknown` karena data dari database tidak dipercaya; tiap fungsi memeriksa tipenya sendiri.
 */
export interface JobDetailInput {
  detail_state?: JobDetailState | null; // status pengambilan detail
  platform_source?: unknown; // sumber platform
  description?: unknown; // deskripsi lowongan
  requirements?: unknown; // daftar syarat
  external_url?: unknown; // tautan lowongan di situs asal
  status?: unknown; // status lowongan (open atau closed)
}

// Nilai `jobs.status` yang ditulis server saat situs asal menyatakan lowongan sudah ditutup, dan catatan untuk pengguna.
/** Nilai jobs.status yang ditulis server saat situs asal menyatakan lowongan sudah ditutup. */
export const CLOSED_JOB_STATUS = "closed";
export const CLOSED_JOB_NOTE = "Lowongan ini sudah ditutup di situs asal, jadi tidak bisa dilamar lagi."; // kalimat penjelasan lowongan ditutup

/**
 * True bila lowongan sudah ditandai ditutup (`status === "closed"`).
 */
export function isClosedJob(job: JobDetailInput): boolean {
  return job.status === CLOSED_JOB_STATUS; // true bila status lowongan closed
}

/**
 * Nama platform yang dinormalkan (huruf kecil, tanpa spasi tepi) dari `platform_source`; string kosong bila bukan teks.
 */
const platformOf = (job: JobDetailInput): string => (typeof job.platform_source === "string" ? job.platform_source.trim().toLowerCase() : "");

/**
 * Panjang deskripsi tanpa tag HTML. Regex `/<[^>]*>/g` = tanda `<`, lalu karakter apa saja selain `>` (`[^>]*`), lalu `>`; tiap tag diganti spasi, lalu `trim`. Bukan string -> 0.
 */
/** Panjang deskripsi tanpa tag HTML dan spasi di tepi. */
function descriptionLength(description: unknown): number {
  return typeof description === "string" ? description.replace(/<[^>]*>/g, " ").trim().length : 0; // teks tanpa tag HTML dihitung panjangnya, selain teks nol
}

/**
 * True bila `requirements` array yang memuat minimal satu teks tidak kosong (`some(...)` = cukup satu elemen yang memenuhi).
 */
function hasRequirements(requirements: unknown): boolean {
  return Array.isArray(requirements) && requirements.some((r) => typeof r === "string" && r.trim() !== ""); // array yang punya minimal satu syarat berupa teks tidak kosong
}

/**
 * Kartu baru berisi ringkasan: deskripsi lebih pendek dari 600 karakter ATAU requirements kosong. Berlaku untuk semua sumber. Nilai kembali boolean.
 */
/** Deskripsi pendek atau requirements kosong: kartu ini baru berisi ringkasan. Berlaku untuk semua sumber. */
export function isThinDetail(job: JobDetailInput): boolean {
  return descriptionLength(job.description) < DETAIL_MIN_DESCRIPTION_LENGTH || !hasRequirements(job.requirements); // tipis bila deskripsi pendek atau tanpa syarat
}

/**
 * True bila skor kecocokan hanya perkiraan: deskripsi masih pendek. `Pick<JobDetailInput, "description">` = tipe yang hanya memuat bidang `description` (cukup untuk fungsi ini).
 */
/**
 * Skor kecocokan di kartu dihitung dari teks yang ada di baris saat itu. Baris dari daftar baru memuat ringkasan
 * (deskripsi pendek), jadi skornya perkiraan: setelah detail lengkap diambil, lebih banyak skill terbaca dan
 * persennya bisa berubah (uji klik 20 November 2026: 100% di daftar, 13% setelah detail dibuka). Rumus dan
 * kamus skill-nya sama; yang berbeda hanya teks yang dibaca.
 */
export function isProvisionalMatch(job: Pick<JobDetailInput, "description">): boolean {
  return descriptionLength(job.description) < DETAIL_MIN_DESCRIPTION_LENGTH; // deskripsi di bawah batas panjang: skor masih perkiraan
}

/**
 * Apakah detail masih menunggu dilengkapi: `detail_state` harus "pending".
 *
 * Langkah: bukan "pending" -> false. Bila skor masih perkiraan atau `requirements` bukan array -> true. Selain itu true bila TIDAK ada requirement yang "berisi" (lebih dari 30 karakter atau lebih dari 3 kata,
 * `split(/\s+/)` memecah per kata): kumpulan kata kunci singkat dianggap belum detail.
 * Efek samping: tidak ada.
 * Kalau diubah: kode berstatus BEKU (BL-005, lolos E2E); dipakai juga oleh `matchScore.ts`. Jangan ubah tanpa tugas yang menyebutnya.
 */
// STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
/** Kriteria ringkasan untuk penanda pending, selaras dengan detail yang diharapkan backend. */
export function isPendingDetail(job: JobDetailInput): boolean {
  if (job.detail_state !== "pending") return false; // bukan berstatus pending: tidak menunggu detail
  if (isProvisionalMatch(job) || !Array.isArray(job.requirements)) return true; // deskripsi pendek atau syarat bukan array: menunggu detail
  return !job.requirements.some((item) => { // menunggu bila tidak ada syarat yang terlihat sungguhan
    if (typeof item !== "string") return false; // butir bukan teks: bukan syarat
    const requirement = item.trim(); // syarat tanpa spasi tepi
    return requirement.length > 30 || requirement.split(/\s+/).length > 3; // syarat sungguhan: lebih dari 30 karakter atau lebih dari 3 kata
  });
}

// Catatan di bawah skor yang masih perkiraan.
export const PROVISIONAL_MATCH_NOTE = "Perkiraan: teks lowongan masih pendek, jadi persennya bisa berubah setelah detail lengkap dibuka.";

/**
 * True bila detail layak diambil dari server: sumbernya didukung DAN isinya masih ringkasan (tipis atau pending).
 * `(DETAIL_PLATFORMS as readonly string[]).includes(...)`: `as readonly string[]` melebarkan tipe tupel literal ke array teks biasa supaya `includes` boleh dipanggil dengan teks sembarang.
 * Efek samping: tidak ada. Kode BEKU (BL-005).
 */
// STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
/** True bila detail layak diambil dari server: sumbernya didukung dan isinya masih ringkasan. */
export function needsDetail(job: JobDetailInput): boolean {
  return (DETAIL_PLATFORMS as readonly string[]).includes(platformOf(job)) && (isThinDetail(job) || isPendingDetail(job)); // platform yang didukung dan detail masih tipis atau menunggu
}

/**
 * True bila kartu perlu dicek sekali ke situs asal saat dibuka: sumber didukung, alamat berawalan `https://`, dan belum ditandai ditutup. Kartu yang sudah lengkap juga dicek karena hanya halaman asli yang tahu lowongan masih dibuka.
 * Kalau diubah: menghapus syarat `https://` membuka kemungkinan permintaan ke alamat tidak aman atau skema aneh.
 */
/**
 * True bila kartu perlu dicek sekali ke situs asal saat dibuka: sumbernya didukung, alamatnya ada, dan belum
 * ditandai ditutup. Kartu yang detailnya sudah lengkap juga dicek, karena hanya halaman aslinya yang tahu apakah
 * lowongan masih dibuka (JobStreet tetap menampilkan halaman lowongan yang sudah Expired).
 */
export function shouldCheckSource(job: JobDetailInput): boolean {
  return (DETAIL_PLATFORMS as readonly string[]).includes(platformOf(job)) // platform yang didukung
    && typeof job.external_url === "string" && job.external_url.startsWith("https://")
    && !isClosedJob(job); // dan lowongan belum ditutup
}

/**
 * True untuk lowongan Glints yang masih tipis: detail tidak bisa diambil, pengguna diarahkan ke situs asal.
 */
/** True bila lowongan Glints masih berisi ringkasan: detailnya tidak bisa diambil, jadi pengguna diarahkan ke situs asal. */
export function needsGlintsNote(job: JobDetailInput): boolean {
  return platformOf(job) === "glints" && isThinDetail(job); // Glints dengan detail tipis
}

/**
 * Catatan saat detail gagal diambil.
 *
 * Parameter: `reason` (alasan dari server, `unknown`). Nilai kembali: kalimat tetap bila tanpa alasan; bila ada alasan, ditambahkan setelah `trim` dan perapian spasi, dipotong 157 karakter + "..." bila lebih dari 160.
 */
/** Catatan singkat saat detail tidak bisa diambil; alasan dari server ditampilkan bila ada. */
export function enrichFailureNote(reason?: unknown): string {
  const text = typeof reason === "string" ? reason.trim().replace(/\s+/g, " ") : ""; // alasan dirapikan
  if (!text) return "Detail lengkap belum bisa diambil."; // tanpa alasan: kalimat umum
  return `Detail lengkap belum bisa diambil: ${text.length > 160 ? `${text.slice(0, 157)}...` : text}`; // alasan dipotong 160 karakter agar tidak terlalu panjang
}

/**
 * Bentuk jawaban `POST /api/jobs/:id/enrich`: `job` (baris terbaru), `enriched` (berhasil dilengkapi), `reason` (alasan bila tidak).
 */
export interface EnrichJobResult {
  job?: Record<string, unknown> | null; // baris lowongan terbaru dari server
  enriched?: boolean; // apakah detail berhasil diperkaya
  reason?: string; // alasan bila gagal
}

/**
 * Menggabungkan baris lowongan terbaru dari server ke atas baris lama.
 *
 * Tipe generik `T extends { id: string }`: berlaku untuk tipe baris apa pun yang punya `id`. Parameter: `current` (baris lama), `row` (`unknown`, data server). Nilai kembali: `current` bila `row` tidak sah atau id-nya berbeda;
 * selain itu objek baru: salinan `current` ditimpa setiap kolom `row` yang bukan `undefined` (kolom yang tidak dikirim server dipertahankan).
 * Sintaks: `{ ...current }` = salin; `Object.entries(next)` = pasangan [kunci, nilai]; `merged as T` = type assertion.
 * Efek samping: tidak ada (mengembalikan objek baru).
 * Kalau diubah: tanpa pemeriksaan id, balasan untuk lowongan lain bisa menimpa kartu yang salah.
 */
/** Baris lowongan terbaru dari server di atas baris lama; kolom yang tidak dikirim server dipertahankan. */
export function mergeJobUpdate<T extends { id: string }>(current: T, row: unknown): T {
  if (!row || typeof row !== "object" || Array.isArray(row)) return current; // bukan objek: baris lama dipertahankan
  const next = row as Record<string, unknown>; // baris terbaru
  if (next.id !== current.id) return current; // id berbeda: baris lama dipertahankan
  const merged: Record<string, unknown> = { ...current }; // salin baris lama
  for (const [k, v] of Object.entries(next)) if (v !== undefined) merged[k] = v; // timpa dengan kolom baru yang tidak undefined
  return merged as T; // kembalikan hasil gabungan
}

// ---- penulisan gaji -------------------------------------------------------------------------------------

/**
 * Bagian baris `jobs` terkait gaji: `salary_min`, `salary_max`, `salary_currency`, `salary_period`.
 */
export interface SalaryInput {
  salary_min?: unknown; // gaji minimum
  salary_max?: unknown; // gaji maksimum
  salary_currency?: unknown; // mata uang
  salary_period?: unknown; // periode gaji
}

/**
 * Angka positif dari number atau teks angka; selain itu null (0, null, dan teks bukan angka berarti "tidak ada gaji"). Teks tak kosong diubah dengan `Number(v)`; hasil harus angka hingga (`Number.isFinite`) dan lebih dari 0.
 */
/** Angka positif dari number atau teks angka; selain itu null (0, null, dan teks bukan angka berarti "tidak ada"). */
function positive(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v; // teks angka diubah menjadi angka
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null; // hanya angka terhingga di atas nol
}

/**
 * Kode mata uang huruf besar ("IDR" bila tidak ada).
 */
const currencyOf = (v: unknown): string => (typeof v === "string" && v.trim() !== "" ? v.trim().toUpperCase() : "IDR");

/**
 * Satu desimal dengan koma, tanpa ",0": `Math.round(n * 10) / 10` membulatkan ke satu desimal; `.toString().replace(".", ",")` memakai koma desimal gaya Indonesia (8.5 menjadi "8,5", 8 menjadi "8").
 */
/** 8,5 (satu desimal, koma), tanpa ",0". */
function decimal(n: number): string {
  return (Math.round(n * 10) / 10).toString().replace(".", ","); // bulatkan satu desimal, koma desimal Indonesia
}

/**
 * Pemisah ribuan titik: "1234567" menjadi "1.234.567". Regex `/\B(?=(\d{3})+(?!\d))/g`: `\B` = posisi di dalam deretan angka (bukan batas kata); `(?=(\d{3})+(?!\d))` (lookahead) = dari posisi ini ke kanan tersisa kelipatan tiga digit sampai akhir angka; di posisi seperti itu disisipkan ".".
 */
function group(n: number): string {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "."); // bulatkan lalu titik pemisah ribuan
}

/**
 * Rupiah ringkas: 8.500.000 menjadi `{ num: "8,5", unit: "jt" }`. Ambang: >= 1e9 miliar ("M"), >= 1e6 juta ("jt"), >= 1e3 ribu ("rb"); di bawahnya angka utuh berpemisah titik tanpa satuan. (`1e9` = 1.000.000.000.)
 */
/** Rupiah ringkas: 8.500.000 menjadi { num: "8,5", unit: "jt" }. */
function compactRupiah(n: number): { num: string; unit: string } {
  if (n >= 1e9) return { num: decimal(n / 1e9), unit: "M" }; // miliar: singkatan M
  if (n >= 1e6) return { num: decimal(n / 1e6), unit: "jt" }; // juta: singkatan jt
  if (n >= 1e3) return { num: decimal(n / 1e3), unit: "rb" }; // ribu: singkatan rb
  return { num: group(n), unit: "" }; // di bawah ribu: angka biasa
}

/**
 * Satu jumlah uang: "Rp 8,5 jt" untuk rupiah (ringkas), mata uang lain ditulis lengkap: "USD 3.000".
 */
/** "Rp 8,5 jt" untuk rupiah; mata uang lain ditulis lengkap: "USD 3.000". */
export function formatMoney(amount: number, currency = "IDR"): string {
  if (currency !== "IDR") return `${currency} ${group(amount)}`; // bukan rupiah: kode mata uang dan angka
  const { num, unit } = compactRupiah(amount); // rupiah: bentuk ringkas
  return `Rp ${num}${unit ? ` ${unit}` : ""}`; // tulis Rp dan satuannya
}

/**
 * Rentang uang: "Rp 5–7 jt" (satuan sama ditulis sekali), "Rp 500 rb–2 jt" (satuan beda ditulis dua kali), atau satu angka bila kedua ujung sama. Urutan argumen dirapikan dengan `Math.min`/`Math.max`, jadi `a` dan `b` boleh terbalik.
 * Mata uang non-IDR: "USD 1.000–2.000".
 */
/** "Rp 5–7 jt" (satuan sama ditulis sekali), "Rp 500 rb–2 jt", atau satu angka bila kedua ujung sama. */
export function formatMoneyRange(a: number, b: number, currency = "IDR"): string {
  const lo = Math.min(a, b); // nilai terkecil
  const hi = Math.max(a, b); // nilai terbesar
  if (currency !== "IDR") return lo === hi ? formatMoney(lo, currency) : `${currency} ${group(lo)}–${group(hi)}`; // bukan rupiah: tulis kode mata uang dan rentang
  const x = compactRupiah(lo); // bentuk ringkas nilai terkecil
  const y = compactRupiah(hi); // bentuk ringkas nilai terbesar
  if (x.num === y.num && x.unit === y.unit) return formatMoney(lo, currency); // kedua nilai sama: tulis satu angka
  if (x.unit === y.unit) return `Rp ${x.num}–${y.num}${x.unit ? ` ${x.unit}` : ""}`; // satuan sama: satuan ditulis sekali di akhir
  return `Rp ${x.num}${x.unit ? ` ${x.unit}` : ""}–${y.num}${y.unit ? ` ${y.unit}` : ""}`; // satuan berbeda: tulis satuan masing-masing
}

// Peta satuan periode gaji dari bahasa Inggris (data situs) ke kata Indonesia. Beberapa kunci menunjuk kata yang sama (hourly dan hour).
const PERIOD_LABELS: Record<string, string> = {
  hourly: "jam", // per jam
  hour: "jam", // per jam
  daily: "hari", // per hari
  day: "hari", // per hari
  weekly: "minggu", // per minggu
  week: "minggu", // per minggu
  monthly: "bulan", // per bulan
  month: "bulan", // per bulan
  yearly: "tahun", // per tahun
  year: "tahun", // per tahun
  annual: "tahun", // per tahun
  annually: "tahun", // per tahun
};

/**
 * Menormalkan satuan periode: huruf kecil, lalu membuang spasi, garis bawah, dan strip (regex `/[\s_-]+/g`) supaya "Per Month" dan "per_month" menghasilkan kunci yang sama.
 */
const periodKey = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase().replace(/[\s_-]+/g, "") : "");

/**
 * Teks gaji untuk kartu: "Rp 5–7 jt / bulan", "Mulai Rp 5 jt / bulan", atau "Hingga Rp 7 jt / bulan".
 *
 * Parameter: `job` (`SalaryInput`). Nilai kembali: string, atau `null` bila lowongan tidak mencantumkan gaji sama sekali.
 * Langkah: `min`/`max` lewat `positive`; kedua kosong -> null; badan teks = rentang bila keduanya ada, "Mulai ..." bila hanya min, "Hingga ..." bila hanya max (`max as number` aman karena sudah dipastikan ada); satuan waktu dicari di `PERIOD_LABELS` (`?? raw` memakai teks asli bila tak dikenal) dan hanya ditulis bila diketahui.
 * Nilai bersarang `a ? x : b ? y : z` = if-else bertingkat.
 * Efek samping: tidak ada.
 */
/**
 * Gaji untuk kartu: "Rp 5–7 jt / bulan", "Mulai Rp 5 jt / bulan", "Hingga Rp 7 jt / bulan". null bila lowongan
 * tidak mencantumkan gaji sama sekali. Satuan waktu hanya ditulis bila diketahui.
 */
export function salaryText(job: SalaryInput): string | null {
  const min = positive(job.salary_min); // gaji minimum
  const max = positive(job.salary_max); // gaji maksimum
  if (min === null && max === null) return null; // keduanya kosong: tanpa teks gaji
  const currency = currencyOf(job.salary_currency); // mata uang
  const body = // isi teks gaji menurut data yang ada
    min !== null && max !== null // ada rentang
      ? formatMoneyRange(min, max, currency) // tulis rentang
      : min !== null // hanya minimum
        ? `Mulai ${formatMoney(min, currency)}` // tulis Mulai
        : `Hingga ${formatMoney(max as number, currency)}`; // hanya maksimum: tulis Hingga
  const raw = typeof job.salary_period === "string" ? job.salary_period.trim() : ""; // periode gaji
  const period = PERIOD_LABELS[periodKey(raw)] ?? raw; // label periode, atau teks asli
  return period ? `${body} / ${period}` : body; // gabungkan isi dan periode
}

// ---- pembanding gaji --------------------------------------------------------------------------------------

/**
 * Jumlah minimal lowongan serupa (yang mencantumkan gaji) agar median berarti: 5. Server memakai batas yang sama. Kalau diubah: harus sama dengan server, kalau tidak kartu dan server tidak sepakat kapan data "cukup".
 */
/** Jumlah lowongan serupa (yang mencantumkan gaji) minimal agar median berarti. Server memakai batas yang sama. */
export const BENCHMARK_MIN_SAMPLES = 5;

/**
 * Bentuk jawaban `GET /api/jobs/:id/salary-benchmark`: jumlah sampel `n`, persentil p25, median, p75 (null bila tidak ada), mata uang, periode, kata kunci pencarian, dan `sufficient` (cukup sampel).
 */
export interface SalaryBenchmarkResult {
  n: number; // jumlah lowongan pembanding
  p25: number | null; // persentil 25
  median: number | null; // median
  p75: number | null; // persentil 75
  currency: string; // mata uang
  period: string; // periode
  keywords: string[]; // kata kunci pencarian pembanding
  sufficient: boolean; // cukup sampel untuk dibandingkan
}

/**
 * Posisi gaji lowongan terhadap pasar: "below" (di bawah p25), "within" (di antara p25 dan p75), "above" (di atas p75).
 */
export type BenchmarkPosition = "below" | "within" | "above";

/**
 * Tampilan pembanding gaji (union ber-penanda `kind`): `compare` (gaji lowongan dibandingkan dengan pasar, memuat posisi dan rentang gaji lowongan per bulan), `market-only` (hanya median pasar, bila lowongan tanpa gaji atau satuannya tidak bisa dibandingkan), `insufficient` (sampel kurang).
 * Periksa `kind` dulu supaya TypeScript tahu bidang mana yang ada.
 */
export type BenchmarkView =
  | { // kasus: gaji lowongan dibandingkan dengan pasar
      kind: "compare"; // jenis tampilan
      /** below: di bawah p25; above: di atas p75; within: di antaranya. Dibandingkan dengan titik tengah gaji lowongan. */
      position: BenchmarkPosition;
      n: number; // jumlah lowongan pembanding
      p25: number; // persentil 25
      median: number; // median
      p75: number; // persentil 75
      currency: string; // mata uang
      /** Rentang gaji lowongan per bulan; satu angka (min = max) bila lowongan hanya menulis satu batas. */
      jobMin: number;
      jobMax: number; // gaji maksimum lowongan per bulan
    }
  | { // kasus: hanya data pasar yang ditampilkan
      kind: "market-only"; // jenis tampilan
      n: number; // jumlah lowongan pembanding
      p25: number; // persentil 25
      median: number; // median
      p75: number; // persentil 75
      currency: string; // mata uang
      /** false bila lowongan menulis gaji dalam satuan yang tidak bisa dibandingkan langsung (per jam, mata uang lain). */
      jobHasSalary: boolean;
    }
  | { kind: "insufficient"; n: number }; // kasus: sampel belum cukup

/**
 * Type guard `v is number`: true untuk angka hingga (bukan NaN atau Infinity); TypeScript lalu menganggap `v` bertipe number.
 */
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Pengali untuk mengubah gaji ke per bulan: 1 untuk kosong/bulanan, 1/12 untuk tahunan, `null` untuk satuan lain (per jam dst.) yang tidak bisa dibandingkan dengan median bulanan.
 */
/** Pengali ke gaji per bulan; null bila satuannya tidak bisa dibandingkan dengan median bulanan. */
function monthlyFactor(period: unknown): number | null {
  const key = periodKey(period); // kunci periode gaji
  if (key === "" || key === "monthly" || key === "month") return 1; // kosong atau bulanan: faktor 1
  if (key === "yearly" || key === "year" || key === "annual" || key === "annually") return 1 / 12; // tahunan: dibagi 12
  return null; // periode lain tidak bisa dikonversi
}

/**
 * Menyusun tampilan pembanding gaji dari gaji lowongan dan hasil endpoint.
 *
 * Parameter: `job` (gaji lowongan), `bench` (`unknown`, hasil endpoint). Nilai kembali: `BenchmarkView`, atau `null` bila hasil endpoint tidak ada (kartu menampilkan "belum tersedia").
 * Langkah:
 * 1. `bench` bukan objek -> null. `b.sufficient !== true` atau median tidak ada -> `insufficient`.
 * 2. p25/p75 diganti median bila tidak ada. Mata uang dari hasil endpoint.
 * 3. Lowongan tanpa gaji -> `market-only` (`jobHasSalary: false`).
 * 4. Satuan tidak bisa dibandingkan atau mata uang berbeda -> `market-only` (`jobHasSalary: true`).
 * 5. Selain itu hitung `jobMin`/`jobMax` per bulan (`min ?? max`: bila hanya satu batas, dipakai untuk keduanya), `mid` = titik tengah, lalu posisi: `mid < p25` below, `mid > p75` above, selain itu within -> `compare`.
 * Efek samping: tidak ada. `Partial<SalaryBenchmarkResult>` = semua bidang opsional.
 * Kalau diubah: membandingkan angka dalam satuan berbeda (jam vs bulan) atau mata uang berbeda menghasilkan perbandingan yang menyesatkan.
 */
/**
 * Tampilan pembanding gaji dari gaji lowongan dan hasil endpoint salary-benchmark.
 * null bila hasil endpoint tidak ada atau tidak terbaca (kartu menampilkan "belum tersedia").
 */
export function benchmarkView(job: SalaryInput, bench: unknown): BenchmarkView | null {
  if (!bench || typeof bench !== "object") return null; // bukan objek: tidak ada tampilan
  const b = bench as Partial<SalaryBenchmarkResult>; // anggap sebagai hasil benchmark
  const n = finite(b.n) && b.n > 0 ? Math.floor(b.n) : 0; // jumlah pembanding bulat positif
  if (b.sufficient !== true || !finite(b.median)) return { kind: "insufficient", n }; // sampel kurang atau tanpa median: tidak cukup

  const median = b.median; // median
  const p25 = finite(b.p25) ? b.p25 : median; // persentil 25, bila kosong pakai median
  const p75 = finite(b.p75) ? b.p75 : median; // persentil 75, bila kosong pakai median
  const currency = currencyOf(b.currency); // mata uang

  const min = positive(job.salary_min); // gaji minimum lowongan
  const max = positive(job.salary_max); // gaji maksimum lowongan
  if (min === null && max === null) return { kind: "market-only", n, p25, median, p75, currency, jobHasSalary: false }; // lowongan tanpa gaji: hanya data pasar

  const factor = monthlyFactor(job.salary_period); // faktor konversi ke per bulan
  if (factor === null || currencyOf(job.salary_currency) !== currency) { // periode tak bisa dikonversi atau mata uang berbeda:
    return { kind: "market-only", n, p25, median, p75, currency, jobHasSalary: true }; // hanya data pasar, lowongan punya gaji
  }
  const jobMin = (min ?? (max as number)) * factor; // gaji minimum per bulan
  const jobMax = (max ?? (min as number)) * factor; // gaji maksimum per bulan
  const mid = (jobMin + jobMax) / 2; // titik tengah gaji lowongan
  const position: BenchmarkPosition = mid < p25 ? "below" : mid > p75 ? "above" : "within"; // di bawah persentil 25, di atas persentil 75, atau di antaranya
  return { kind: "compare", position, n, p25, median, p75, currency, jobMin, jobMax }; // tampilan perbandingan lengkap
}

/**
 * Kalimat penjelas pembanding gaji, dipakai sebagai teks di bawah batang dan label pembaca layar. Tiga kelompok: `insufficient` (menyebut jumlah lowongan serupa dan batas minimal), `market-only` (median pasar dan rentang tengah), dan `compare` (di atas, di bawah, atau di rentang tengah).
 * Tes `jobDetail.test.ts` memeriksa frasa "belum cukup untuk dibandingkan" dan "Lowongan ini tidak mencantumkan gaji." ada di file ini.
 */
/** Kalimat penjelas pembanding gaji, dipakai sebagai teks di bawah batang dan sebagai label pembaca layar. */
export function benchmarkText(view: BenchmarkView): string {
  if (view.kind === "insufficient") { // sampel belum cukup:
    const found = view.n > 0 ? `Baru ada ${view.n} lowongan serupa` : "Belum ada lowongan serupa"; // kalimat jumlah lowongan serupa
    return `${found} yang mencantumkan gaji, belum cukup untuk dibandingkan (butuh minimal ${BENCHMARK_MIN_SAMPLES}).`; // kalimat penjelasan batas minimum
  }
  const median = formatMoney(view.median, view.currency); // median sebagai uang
  const band = formatMoneyRange(view.p25, view.p75, view.currency); // rentang tengah sebagai uang
  if (view.kind === "market-only") { // hanya data pasar:
    const lead = view.jobHasSalary // kalimat pembuka menurut ada tidaknya gaji lowongan
      ? "Gaji lowongan ini memakai satuan yang tidak bisa dibandingkan langsung." // gaji ada tetapi satuannya tidak bisa dibandingkan
      : "Lowongan ini tidak mencantumkan gaji."; // lowongan tanpa gaji
    return `${lead} Median ${view.n} lowongan serupa: ${median} per bulan (rentang tengah ${band}).`; // kalimat median dan rentang tengah
  }
  if (view.position === "above") return `Gaji lowongan ini di atas median ${view.n} lowongan serupa (${median} per bulan). Rentang tengahnya ${band}.`; // di atas median
  if (view.position === "below") return `Gaji lowongan ini di bawah median ${view.n} lowongan serupa (${median} per bulan). Rentang tengahnya ${band}.`; // di bawah median
  return `Gaji lowongan ini berada di rentang tengah ${view.n} lowongan serupa (${band}). Mediannya ${median} per bulan.`; // di dalam rentang tengah
}

/**
 * Posisi elemen batang pembanding dalam persen lebar batang (0..100): pita p25 sampai p75, garis median, dan rentang gaji lowongan.
 */
export interface BenchmarkScale {
  /** Semua nilai dalam persen lebar batang (0..100). */
  bandLeft: number;
  bandWidth: number; // lebar pita persentil 25 sampai 75
  medianAt: number; // posisi median
  jobLeft: number; // posisi kiri penanda gaji lowongan
  jobWidth: number; // lebar penanda gaji lowongan
}

/**
 * Menghitung posisi batang pembanding pada satu skala.
 *
 * Parameter: `view` (`BenchmarkView` jenis compare; `Extract<..., { kind: "compare" }>` memilih satu varian dari union). Nilai kembali: `BenchmarkScale`.
 * Langkah: `lo` dan `hi` = nilai terkecil dan terbesar dari p25, p75, median, dan rentang gaji lowongan; `pad` = 15 persen rentang (atau 10 persen `hi`, atau 1 sebagai cadangan agar tidak nol); domain skala `d0..d1` diberi bantalan; fungsi dalam `pct(v)` memetakan nilai ke persen 0 sampai 100
 * (dijepit dengan `Math.min`/`Math.max`). Lebar minimal 1,5 persen supaya satu angka gaji tetap terlihat sebagai penanda kecil; posisi kiri rentang gaji dijaga agar tidak keluar batang.
 * Efek samping: tidak ada.
 */
/** Posisi batang pembanding: pita p25–p75, garis median, dan rentang gaji lowongan pada satu skala. */
export function benchmarkScale(view: Extract<BenchmarkView, { kind: "compare" }>): BenchmarkScale {
  const lo = Math.min(view.p25, view.jobMin, view.median); // batas bawah sumbu
  const hi = Math.max(view.p75, view.jobMax, view.median); // batas atas sumbu
  const pad = (hi - lo) * 0.15 || hi * 0.1 || 1; // ruang kosong di tepi sumbu
  const d0 = Math.max(0, lo - pad); // awal sumbu (tidak di bawah nol)
  const d1 = hi + pad; // akhir sumbu
  const pct = (v: number) => Math.min(100, Math.max(0, ((v - d0) / (d1 - d0)) * 100)); // ubah nilai menjadi persen posisi pada sumbu (0 sampai 100)
  const jobLeft = pct(view.jobMin); // posisi kiri gaji lowongan
  // satu angka gaji tetap terlihat sebagai penanda kecil
  const jobWidth = Math.max(pct(view.jobMax) - jobLeft, 1.5);
  return { // hasil posisi semua penanda
    bandLeft: pct(view.p25), // tepi kiri pita
    bandWidth: Math.max(pct(view.p75) - pct(view.p25), 1.5), // lebar pita (minimal 1,5 persen agar terlihat)
    medianAt: pct(view.median), // posisi median
    jobLeft: Math.min(jobLeft, 100 - jobWidth), // penanda gaji tidak melewati tepi kanan
    jobWidth, // lebar penanda gaji
  };
}

// ---- analisis kecocokan skill -----------------------------------------------------------------------------

/**
 * Bentuk minimal hasil kecocokan skill: `status`, daftar skill `matched` dan `missing`.
 */
export interface MatchLike {
  status?: string; // status hasil kecocokan
  matched?: readonly string[]; // skill yang cocok
  missing?: readonly string[]; // skill yang belum dimiliki
}

/**
 * Hitungan untuk grafik donat: jumlah cocok, kurang, total, dan bagian cocok `share` (0..1).
 */
export interface MatchBreakdown {
  matched: number; // jumlah cocok
  missing: number; // jumlah belum ada
  total: number; // jumlah seluruhnya
  /** Bagian skill yang cocok, 0..1. */
  share: number;
}

/**
 * Hitungan untuk grafik donat. Nilai kembali: `null` bila hasil kecocokan tidak ada, status bukan "ok", atau total skill 0 (tidak ada grafik nol); selain itu `{ matched, missing, total, share }`. `match.matched?.length ?? 0` aman bila daftar tidak ada.
 */
/** Hitungan untuk grafik donat. null bila tidak ada skill yang dihitung (status bukan "ok"): tidak ada grafik nol. */
export function matchBreakdown(match: MatchLike | null | undefined): MatchBreakdown | null {
  if (!match || match.status !== "ok") return null; // tanpa hasil sah: tidak ada ringkasan
  const matched = match.matched?.length ?? 0; // jumlah cocok
  const missing = match.missing?.length ?? 0; // jumlah belum dimiliki
  const total = matched + missing; // total skill
  if (total === 0) return null; // tanpa skill: tidak ada ringkasan
  return { matched, missing, total, share: matched / total }; // kembalikan angka dan porsi cocok
}

/**
 * Penjelasan di bagian "Analisis kecocokan skill" saat belum ada grafik. Urutan prioritas: status null (masih menghitung, atau teks `unavailable` bila ada); profil tanpa skill; sedang mengambil detail; detail masih tipis; selain itu deskripsi tidak menyebut skill yang dikenali.
 */
/** Penjelasan di bagian "Analisis kecocokan skill" saat belum ada grafik. */
export function skillAnalysisNote(opts: {
  status: string | null; // status kecocokan, null bila belum dihitung
  unavailable?: string; // teks bila tidak tersedia
  loadingDetail?: boolean; // sedang mengambil detail
  thinDetail?: boolean; // detail lowongan masih tipis
}): string { // hasil: teks keterangan
  if (opts.status === null) return opts.unavailable ?? "Menghitung kecocokan skill..."; // belum dihitung: teks cadangan atau teks sedang menghitung
  if (opts.status === "no-profile-skills") return "Lengkapi skill di Profil untuk melihat analisis kecocokan."; // profil tanpa skill
  if (opts.loadingDetail) return "Mengambil detail lengkap untuk membaca skill yang diminta..."; // sedang mengambil detail lengkap
  if (opts.thinDetail) { // detail tipis:
    return "Lowongan ini baru menampilkan ringkasan, jadi skill yang diminta belum terbaca. Buka lowongan di situs asal untuk deskripsi lengkap."; // teks: lowongan hanya berupa ringkasan
  }
  return "Deskripsi lowongan ini tidak menyebut skill yang bisa dikenali."; // teks: tidak ada skill yang dikenali
}

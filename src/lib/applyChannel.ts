/**
 * applyChannel.ts : "penentu jalur lamaran" di sisi frontend. Dari data satu lowongan, file ini memutuskan
 * lamaran akan dikerjakan oleh siapa: agen server (worker), Ekstensi Browser, email, atau manual oleh pengguna.
 *
 * PERAN
 * Fungsi utamanya `classifyJobChannel(job)`. Ia membaca URL, nama platform, dan deskripsi lowongan, lalu
 * mengembalikan objek `ChannelClassification` berisi: kanal (`public_ats`, `email_direct`, `auth_portal`,
 * `external_web`), apakah worker/ekstensi/email didukung, label lencana, dan kalimat alasan untuk pengguna.
 * Semuanya fungsi murni (tanpa React dan tanpa Supabase) sehingga bisa diuji langsung dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh: `src/components/JobCard.tsx` (lencana di kartu lowongan), `src/components/AIApplyModal.tsx` (modal
 *   "Lamar dengan AI"), `src/routes/jobs.tsx`, `src/lib/approveOutcome.ts` (hasil klik Setujui), `src/lib/outcomeActions.ts`,
 *   `src/lib/offPortal.ts`.
 * - Memanggil: daftar domain di `src/lib/domainManifest.generated.ts` (file hasil generator dari `shared/domains.json`).
 * - Salinan di sisi server: `backend/services/apply-channel.ts`. Aturannya harus sama; ada tes yang membandingkan
 *   keduanya (`backend/tests/extension-first-ats.test.ts`, `tests/applyChannelDispatch.test.ts`). Backend yang
 *   menegakkan keputusan saat lamaran disetujui; frontend hanya menampilkan label yang sama lebih awal.
 * - Prinsip keamanan: LinkedIn selalu `manualOnly` (worker dan ekstensi dinonaktifkan di domain LinkedIn).
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti sebuah kelas Strategy/Resolver di Laravel: `JobChannelResolver::for($job)` yang mengembalikan "driver"
 * pengiriman (seperti memilih driver `mail`, `queue`, atau `manual`). Daftar domain di file ini setara tabel referensi kecil.
 *
 * DAFTAR ISI
 * - Tipe: `ApplyChannel`, `JobChannelInput`, `ChannelClassification`, `ApprovalDispatchTarget`.
 * - Konstanta domain/platform: `EXTENSION_HOST_DOMAINS`, `CORPORATE_COMPLEX_ATS_DOMAINS`, `AUTH_PORTAL_DOMAINS`,
 *   `AUTH_PORTAL_PLATFORMS`, `PUBLIC_ATS_PLATFORMS`, `EXTENSION_FIRST_ATS`, `EXTENSION_FIRST_HOSTS`, `WHATSAPP_HOSTS`.
 * - Pembantu URL: `hostMatchesDomain`, `sanitizeHttpUrl`, `isTestPortalUrl`, `isLinkedInUrl`, `isPublicAtsUrl`,
 *   `isExtensionUrl`, `isWhatsAppUrl`, `isGoogleFormUrl`, `extensionFirstPlatform`, `isExtensionFirstUrl`.
 * - Pembantu teks: `extractPublicAtsUrl` (cari URL ATS di deskripsi), `extractApplyEmail` (cari email rekruter).
 * - Penentu: `needsBrowserExtension`, `runsExtensionFirst`, `approvalDispatchTarget`, `classifyJobChannel`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa urutan cabang di `classifyJobChannel` penting?"
 *    Jawab: cabang pertama yang cocok langsung `return`. LinkedIn diperiksa paling awal agar tidak pernah masuk
 *    kanal otomatis; ATS publik diperiksa sebelum email, dan portal login sebelum "situs web lain". Menukar urutan
 *    mengubah kanal sebuah lowongan.
 * 2. "Kenapa memakai nama host, bukan label `platform`, untuk mengenali ATS rawan CAPTCHA?"
 *    Jawab: baris dengan label lain (mis. hasil impor caption) bisa saja berhost Ashby atau Lever. Pencocokan host
 *    yang persis lebih dapat dipercaya (lihat komentar lama di `EXTENSION_FIRST_ATS`).
 * 3. "Kenapa kode ini ada di frontend dan backend sekaligus?"
 *    Jawab: frontend perlu label dan tombol yang sesuai sebelum pengguna menyetujui, tanpa bolak-balik ke server.
 *    Backend tetap menjadi penentu akhir. Karena dua salinan bisa menyimpang, ada tes yang membandingkan keduanya.
 * 4. "Apa yang terjadi bila lowongan tidak punya URL sama sekali?"
 *    Jawab: `sanitizeHttpUrl` menghasilkan `null`; cabang terakhir mengembalikan `external_web` yang manual dengan
 *    alasan "Belum ada tautan lamaran eksternal pada lowongan ini."
 */

/**
 * Empat kanal lamaran. Union type (`"a" | "b"`) = variabel hanya boleh bernilai salah satu teks itu (seperti enum).
 * - `public_ats`  : formulir sistem rekrutmen publik (Greenhouse, Lever, dst.).
 * - `email_direct`: lamaran lewat alamat email rekruter.
 * - `auth_portal` : portal yang butuh login pelamar (JobStreet, Glints, Kalibrr, Dealls, LinkedIn, dst.).
 * - `external_web`: situs lain (situs karier perusahaan, Google Form, WhatsApp, Portal Uji).
 */
/**
 * Klasifikasi kanal lamaran murni untuk antarmuka pengguna Applify (`public_ats` | `email_direct` | `auth_portal` | `external_web`).
 *
 * Aturan konsisten dengan `backend/services/apply-channel.ts` dan kebijakan keamanan:
 *   - LinkedIn selalu `manualOnly: true` (baik worker maupun ekstensi dinonaktifkan di domain LinkedIn).
 *   - Tanpa impor React/Supabase agar bisa diuji langsung oleh `node --test`.
 */
export type ApplyChannel = "public_ats" | "email_direct" | "auth_portal" | "external_web";

/**
 * Bentuk minimal data lowongan yang dibutuhkan penentu kanal. Semua properti opsional dan boleh `null`,
 * karena baris lowongan dari berbagai sumber tidak seragam. Mirip atribut model `Job` di Laravel.
 */
export interface JobChannelInput {
  id?: string | null; // id lowongan
  platform?: string | null; // nama platform
  platform_source?: string | null; // sumber platform alternatif
  external_url?: string | null; // tautan eksternal lowongan
  url?: string | null; // tautan lowongan
  apply_url?: string | null; // tautan melamar
  apply_email?: string | null; // email melamar
  resolved_apply_url?: string | null; // tautan ATS publik hasil penelusuran sebelumnya
  apply_channel?: string | null; // kanal tersimpan di database (bila ada)
  description?: string | null; // deskripsi lowongan (teks bebas)
}

/**
 * Hasil klasifikasi satu lowongan (satu "baris keputusan").
 * - `channel`, `platform`: kanal dan nama platform.
 * - `applyUrl`, `resolvedApplyUrl`, `applyEmail`: tujuan lamaran (bisa null).
 * - `autoWorkerSupported` / `emailApplySupported` / `extensionSupported`: kemampuan tiap jalur.
 * - `manualOnly`: true bila pengguna wajib melamar sendiri (mis. LinkedIn, WhatsApp).
 * - `badgeLabel`, `badgeTone`, `reason`: teks lencana, warna lencana, dan penjelasan ke pengguna.
 */
export interface ChannelClassification {
  channel: ApplyChannel; // kanal hasil klasifikasi
  platform: string; // nama platform
  applyUrl: string | null; // tautan lamaran
  resolvedApplyUrl: string | null; // tautan ATS publik hasil penelusuran
  applyEmail: string | null; // alamat email rekruter
  autoWorkerSupported: boolean; // apakah agen server boleh mengerjakan
  emailApplySupported: boolean; // apakah bisa lewat email
  extensionSupported: boolean; // apakah bisa lewat Ekstensi Browser
  manualOnly: boolean; // apakah hanya bisa dikirim manual
  /** E2E-07: True untuk ATS korporasi kompleks (Workday/iCIMS/Taleo/SuccessFactors) yang bersifat eksperimental di ekstensi. */
  experimentalExtension?: boolean;
  /**
   * REQ-061: ATS publik rawan CAPTCHA (Ashby, Lever, SmartRecruiters) yang langsung dikerjakan Ekstensi Browser tanpa
   * percobaan agen server lebih dulu. `autoWorkerSupported` ikut false, jadi `approvalDispatchTarget` memilih "extension".
   */
  extensionFirst?: true;
  badgeLabel: string; // teks lencana
  badgeTone: "ats" | "email" | "extension" | "manual"; // nada lencana
  reason: string; // alasan yang tampil ke pengguna
}

// Daftar domain dari file hasil generator (`src/lib/domainManifest.generated.ts`, bersumber `shared/domains.json`).
// Impor ini diletakkan di tengah file, tetapi `import` selalu dieksekusi lebih dulu. Akhiran `.ts` pada nama berkas
// diizinkan oleh pengaturan `allowImportingTsExtensions` dan dibutuhkan agar `node --test` bisa memuatnya.
// - EXTENSION_LOGIN_PORTAL_DOMAINS: portal login yang didukung ekstensi (jobstreet, glints, kalibrr, dealls).
// - KNOWN_ATS_DOMAINS: semua ATS yang dikenal (didukung ekstensi).
// - OTHER_AUTH_PORTAL_DOMAINS: portal login lain yang belum didukung ekstensi (indeed, glassdoor, dst.).
// - PUBLIC_ATS_DOMAINS: ATS publik yang boleh dikerjakan agen server.
import {
  EXTENSION_LOGIN_PORTAL_DOMAINS, // domain portal login yang didukung ekstensi (dari file hasil generator)
  KNOWN_ATS_DOMAINS, // semua domain ATS yang dikenal
  OTHER_AUTH_PORTAL_DOMAINS, // domain portal login lain
  PUBLIC_ATS_DOMAINS, // domain ATS publik
} from "./domainManifest.generated.ts"; // file asal adalah hasil generator; jangan diubah dengan tangan

// Spread `[...a, ...b]` menggabungkan dua array menjadi satu array baru. `readonly string[]` = array teks yang tidak boleh diubah.
/** Host yang benar-benar diizinkan di manifest Ekstensi Browser (selaras backend/services/apply-channel.ts, J5-02). */
export const EXTENSION_HOST_DOMAINS: readonly string[] = [...EXTENSION_LOGIN_PORTAL_DOMAINS, ...KNOWN_ATS_DOMAINS];

// `as const` di akhir daftar membuat tipenya tuple literal yang `readonly` (bukan sekadar `string[]`).
/**
 * E2E-07: ATS korporasi multi-langkah / Shadow DOM tertutup yang tumpang tindih antara daftar ATS dikenal
 * dan portal autentikasi di shared/domains.json. Tetap didukung ekstensi, namun diberi label eksperimental
 * dan saran melamar manual bila formulir gagal diisi penuh.
 */
export const CORPORATE_COMPLEX_ATS_DOMAINS = [
  "myworkdayjobs.com", // domain ATS korporasi yang diberi label eksperimental
  "workday.com", // domain ATS korporasi yang diberi label eksperimental
  "icims.com", // domain ATS korporasi yang diberi label eksperimental
  "taleo.net", // domain ATS korporasi yang diberi label eksperimental
  "successfactors.com", // domain ATS korporasi yang diberi label eksperimental
  "successfactors.eu", // domain ATS korporasi yang diberi label eksperimental
] as const; // tuple tetap (as const)

/**
 * True bila `hostname` termasuk ATS korporasi kompleks (Workday, iCIMS, Taleo, SuccessFactors).
 * `Boolean(hostname) &&` menolak teks kosong lebih dulu. Dipakai untuk memberi label "Eksperimental" pada lencana ekstensi.
 */
export function isCorporateComplexAtsHost(hostname: string): boolean {
  // Host tidak kosong dan cocok salah satu domain ATS korporasi kompleks.
  return Boolean(hostname) && hostMatchesDomain(hostname, CORPORATE_COMPLEX_ATS_DOMAINS);
}

// Domain yang dianggap "portal yang butuh login": LinkedIn ditambah portal ekstensi dan portal login lain dari manifest.
const AUTH_PORTAL_DOMAINS = [
  "linkedin.com", // nama platform yang butuh login pelamar
  ...EXTENSION_LOGIN_PORTAL_DOMAINS, // sebarkan domain portal yang didukung ekstensi
  ...OTHER_AUTH_PORTAL_DOMAINS, // sebarkan domain portal login lain
] as const; // tuple tetap (as const)

// Nama platform (huruf kecil) yang dianggap portal login. `Set` = kumpulan nilai unik dengan pencarian cepat `.has(x)`.
// Dipakai sebagai cadangan bila URL tidak ada tetapi label platform dikenal.
const AUTH_PORTAL_PLATFORMS = new Set([
  "linkedin", // nama platform yang butuh login pelamar
  "jobstreet", // nama platform yang butuh login pelamar
  "kalibrr", // nama platform yang butuh login pelamar
  "glints", // nama platform yang butuh login pelamar
  "karir", // nama platform yang butuh login pelamar
  "dealls", // nama platform yang butuh login pelamar
  "techinasia", // nama platform yang butuh login pelamar
  "workday", // nama platform yang butuh login pelamar
  "indeed", // nama platform yang butuh login pelamar
  "glassdoor", // nama platform yang butuh login pelamar
]);

// Nama platform ATS publik. Dipakai bersama pemeriksaan URL pada cabang `public_ats` di `classifyJobChannel`.
const PUBLIC_ATS_PLATFORMS = new Set([
  "greenhouse", // nama platform ATS publik
  "lever", // nama platform ATS publik
  "ashby", // nama platform ATS publik
  "workable", // nama platform ATS publik
  "smartrecruiters", // nama platform ATS publik
  "recruitee", // nama platform ATS publik
  "breezy", // nama platform ATS publik
  "bamboohr", // nama platform ATS publik
  // STATUS REQ-059: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/req059PortalTerbuka.test.ts) | E2E BELUM
  "teamtailor",
  "manatal", // nama platform ATS publik
]);

// Bagian sebelum "@" yang bukan alamat rekruter (noreply, support, dll.). Alamat seperti ini dilewati saat mencari email di deskripsi.
const IGNORED_EMAIL_LOCAL = new Set([
  "noreply", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "no-reply", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "donotreply", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "do-not-reply", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "mailer-daemon", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "notification", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "notifications", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "support", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "privacy", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "security", // bagian nama sebelum @ yang diabaikan (alamat sistem)
  "abuse", // bagian nama sebelum @ yang diabaikan (alamat sistem)
]);

// Domain contoh/teknis yang bukan alamat rekruter (example.com, sentry.io, schema.org, dst.). Subdomainnya juga diabaikan.
const IGNORED_EMAIL_DOMAINS = [
  "example.com", // domain email yang diabaikan (contoh, pelacak, atau standar web)
  "example.org", // domain email yang diabaikan (contoh, pelacak, atau standar web)
  "example.net", // domain email yang diabaikan (contoh, pelacak, atau standar web)
  "sentry.io", // domain email yang diabaikan (contoh, pelacak, atau standar web)
  "wixpress.com", // domain email yang diabaikan (contoh, pelacak, atau standar web)
  "w3.org", // domain email yang diabaikan (contoh, pelacak, atau standar web)
  "schema.org", // domain email yang diabaikan (contoh, pelacak, atau standar web)
];

// Regex validasi email yang sederhana (bukan RFC penuh). Bagian-bagiannya:
//   ^                          awal teks
//   (?=.{1,254}$)              lookahead: seluruh teks panjangnya 1 sampai 254 karakter
//   (?=[^@]{1,64}@)            lookahead: bagian sebelum "@" panjangnya 1 sampai 64 karakter
//   [A-Za-z0-9_%+-]+           bagian lokal: huruf, angka, dan _ % + -
//   (?:\.[A-Za-z0-9_%+-]+)*    boleh ada titik yang dipisah segmen (tanpa titik di awal, akhir, atau dobel)
//   @                          tanda "@"
//   (?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+   satu label domain atau lebih, tiap label diawali dan diakhiri
//                              huruf/angka (boleh tanda hubung di tengah, maksimal 63 karakter) dan diakhiri titik
//   [A-Za-z]{2,63}$            domain tingkat atas (mis. com, co) berupa 2 sampai 63 huruf, lalu akhir teks
// `(?:...)` = grup tanpa menangkap; `(?=...)` = lookahead (mengintip tanpa memakan karakter).
const SIMPLE_EMAIL_RE =
  // Regex email sederhana: lookahead pertama membatasi total 254 karakter, lookahead kedua membatasi bagian sebelum @ sampai 64 karakter; lalu bagian lokal, tanda @, dan domain berlabel diakhiri TLD minimal 2 huruf.
  /^(?=.{1,254}$)(?=[^@]{1,64}@)[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

/**
 * Daftar ATS yang rawan CAPTCHA (Ashby, Lever, SmartRecruiters): lamarannya langsung dikerjakan Ekstensi Browser,
 * tanpa percobaan agen server lebih dulu. Tiap elemen: `{ platform, label, hosts }` dengan `hosts` nama host persis.
 * Salinan dari backend (`backend/services/apply-channel.ts`); keduanya dijaga sama oleh tes.
 * Kalau diubah: menambah host di sini tanpa di backend membuat label di layar dan keputusan server berbeda.
 */
// STATUS REQ-061: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionFirstAts.test.ts) | E2E BELUM
/**
 * REQ-061 (keputusan Hans, 3 Des 2026): lamaran ke ATS yang hampir selalu menampilkan CAPTCHA ke browser headless server
 * langsung dikerjakan Ekstensi Browser (browser asli pengguna). Salinan persis dari `EXTENSION_FIRST_ATS` di
 * backend/services/apply-channel.ts; backend/tests/extension-first-ats.test.ts membandingkan keduanya. Pencocokan memakai
 * nama host persis, bukan label `platform` (baris berlabel `off_portal_caption` juga berhost Ashby, Lever, SmartRecruiters).
 */
export const EXTENSION_FIRST_ATS: ReadonlyArray<{ platform: string; label: string; hosts: readonly string[] }> = [
  { platform: "ashby", label: "Ashby", hosts: ["jobs.ashbyhq.com", "jobs.board.ashbyhq.com"] }, // Ashby
  { platform: "lever", label: "Lever", hosts: ["jobs.lever.co", "jobs.eu.lever.co"] }, // Lever
  { platform: "smartrecruiters", label: "SmartRecruiters", hosts: ["jobs.smartrecruiters.com", "careers.smartrecruiters.com"] }, // SmartRecruiters
];

// `flatMap` = `map` lalu meratakan satu tingkat: dari daftar objek ATS menjadi satu daftar datar semua host.
/** Semua host di `EXTENSION_FIRST_ATS` (huruf kecil). */
export const EXTENSION_FIRST_HOSTS: readonly string[] = EXTENSION_FIRST_ATS.flatMap((ats) => ats.hosts);

/**
 * Mengenali ATS rawan CAPTCHA dari sebuah URL.
 *
 * Parameter: `rawUrl` (`unknown` = bisa apa saja, diperiksa dulu). Nilai kembali: nama platform atau `null`.
 * Langkah: (1) pastikan string tidak kosong; (2) `new URL(...)` memecah URL, hanya http/https yang diterima;
 * (3) ambil nama host huruf kecil dan buang titik di ujung (`jobs.lever.co.` sama dengan `jobs.lever.co`);
 * (4) cari ATS yang `hosts`-nya memuat host itu persis.
 * Kasus tepi: URL rusak membuat `new URL` melempar galat, yang ditangkap `catch` dan menghasilkan `null`.
 */
/** Nama platform ATS rawan CAPTCHA untuk URL lamaran ini ("ashby" | "lever" | "smartrecruiters"), atau null. */
export function extensionFirstPlatform(rawUrl: unknown): string | null {
  // URL dijadikan teks yang di-trim.
  const safe = typeof rawUrl === "string" ? rawUrl.trim() : "";
  // Kosong: null.
  if (!safe) return null;
  // Host awal kosong.
  let host = "";
  try { // new URL() melempar galat bila bukan URL valid
    // Parse URL.
    const u = new URL(safe);
    // Hanya http atau https.
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    // Nama host huruf kecil; titik di ujung dibuang.
    host = u.hostname.toLowerCase().replace(/\.+$/, "");
  } catch { // bukan URL valid
    // null.
    return null;
  }
  // Cari ATS yang daftar host-nya memuat host ini; kembalikan nama platformnya, atau null.
  return EXTENSION_FIRST_ATS.find((ats) => ats.hosts.includes(host))?.platform ?? null;
}

// Versi boolean dari `extensionFirstPlatform`: true bila URL adalah ATS rawan CAPTCHA.
export function isExtensionFirstUrl(rawUrl: unknown): boolean {
  // True bila ada platform yang cocok.
  return extensionFirstPlatform(rawUrl) !== null;
}

// Teks lencana dan alasan untuk kanal "ekstensi lebih dulu". Teks ini tampil langsung ke pengguna.
export const EXTENSION_FIRST_BADGE_LABEL = "Formulir ATS · Ekstensi";
// Alasan yang tampil untuk kanal "ekstensi lebih dulu".
export const EXTENSION_FIRST_REASON =
  "Situs lowongan ini (Ashby, Lever, atau SmartRecruiters) sering menampilkan CAPTCHA ke agen server, jadi lamarannya langsung dikerjakan Ekstensi Browser Applify di laptopmu (Chrome atau Edge; tidak bisa dipasang di HP). Ekstensi mengisi formulir lalu mengirimnya sesudah kamu menyetujui. Bila CAPTCHA atau kolom wajib yang belum terjawab muncul, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Tanpa ekstensi, buka lowongannya dan lamar sendiri di situs perusahaan."; // isi alasan: ATS ini sering menampilkan CAPTCHA ke agen server

/**
 * Apakah `hostname` termasuk salah satu `domains`, termasuk subdomainnya.
 * Contoh: "www.jobs.lever.co" cocok dengan "lever.co" karena berakhiran ".lever.co".
 * Langkah: huruf kecil, buang awalan "www.", lalu `domains.some(d => host === d || host.endsWith("." + d))`.
 * `endsWith(`.${d}`)` memakai titik di depan agar "notlever.co" TIDAK cocok dengan "lever.co".
 */
function hostMatchesDomain(hostname: string, domains: readonly string[]): boolean {
  // Host huruf kecil tanpa awalan "www.".
  const host = hostname.toLowerCase().replace(/^www\./, "");
  // Kosong: tidak cocok.
  if (!host) return false;
  // Cocok bila host sama dengan domain, atau berakhir ".domain" (subdomain).
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/**
 * Membersihkan URL: mengembalikan URL ternormalisasi hanya bila `raw` string yang berisi URL http atau https yang sah.
 * Selain itu `null` (bukan string, kosong, skema lain seperti `javascript:` atau `mailto:`, atau rusak).
 * Ini pintu masuk keamanan: semua pembantu lain memanggil fungsi ini lebih dulu sebelum memakai `new URL`.
 */
export function sanitizeHttpUrl(raw: unknown): string | null {
  // Bukan teks: null.
  if (typeof raw !== "string") return null;
  // Buang spasi di tepi.
  const trimmed = raw.trim();
  // Kosong: null.
  if (!trimmed) return null;
  try { // new URL() melempar galat bila bukan URL valid
    // Parse URL.
    const u = new URL(trimmed);
    // Hanya http atau https yang dipakai.
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    // Bentuk baku URL.
    return u.toString();
  } catch { // bukan URL valid
    // null.
    return null;
  }
}

// Alamat Portal Uji (halaman lamaran tiruan milik Applify di host frontend sendiri). Lowongan dengan URL ini dikerjakan
// agen server dan tidak pernah diteruskan ke perusahaan nyata.
/** Portal Uji Applify: halaman lamaran tiruan milik Applify untuk uji coba, tidak diteruskan ke perusahaan mana pun. */
const TEST_PORTAL_HOST = "applify-smart-job-applications.vercel.app";
const TEST_PORTAL_PATH = "/uji-portal"; // awal jalur halaman uji portal

// Cocok bila host persis sama dan jalurnya `/uji-portal` atau di bawahnya (`/uji-portal/...`).
/** True untuk alamat Portal Uji Applify. Diisi agen (worker), bukan Ekstensi Browser. */
export function isTestPortalUrl(rawUrl: unknown): boolean {
  // URL yang aman.
  const safe = sanitizeHttpUrl(rawUrl);
  // Tidak aman: false.
  if (!safe) return false;
  // Parse URL.
  const u = new URL(safe);
  // True bila host sama dengan host portal uji dan jalurnya /uji-portal atau di bawahnya.
  return u.hostname.toLowerCase() === TEST_PORTAL_HOST && (u.pathname === TEST_PORTAL_PATH || u.pathname.startsWith(`${TEST_PORTAL_PATH}/`));
}

// True bila URL berada di domain linkedin.com (termasuk subdomain). Dipakai untuk memaksa kanal manual.
export function isLinkedInUrl(rawUrl: unknown): boolean {
  // URL yang aman.
  const safe = sanitizeHttpUrl(rawUrl);
  // Tidak aman: false.
  if (!safe) return false;
  // Cocok bila host berakhir linkedin.com (termasuk subdomain).
  return hostMatchesDomain(new URL(safe).hostname, ["linkedin.com"]);
}

// True bila host URL termasuk daftar ATS publik (`PUBLIC_ATS_DOMAINS`).
export function isPublicAtsUrl(rawUrl: unknown): boolean {
  // URL yang aman.
  const safe = sanitizeHttpUrl(rawUrl);
  // Tidak aman: false.
  if (!safe) return false;
  // Cocok bila host ada di daftar ATS publik.
  return hostMatchesDomain(new URL(safe).hostname, PUBLIC_ATS_DOMAINS);
}

// (Lihat komentar lama di bawah.) Memeriksa host terhadap `EXTENSION_HOST_DOMAINS`.
/** URL lamaran http(s) yang hostnya terdaftar pada daftar host Ekstensi Browser (LinkedIn tidak pernah masuk). */
export function isExtensionUrl(rawUrl: unknown): boolean {
  // URL yang aman.
  const safe = sanitizeHttpUrl(rawUrl);
  // Tidak aman: false.
  if (!safe) return false;
  // Cocok bila host ada di daftar yang didukung ekstensi.
  return hostMatchesDomain(new URL(safe).hostname, EXTENSION_HOST_DOMAINS);
}

// Host tautan WhatsApp. `as const` membuatnya tuple `readonly`.
const WHATSAPP_HOSTS = ["wa.me", "api.whatsapp.com", "chat.whatsapp.com"] as const;

// True bila URL mengarah ke WhatsApp (wa.me dan sejenisnya). Lamaran lewat WhatsApp selalu manual.
export function isWhatsAppUrl(rawUrl: unknown): boolean {
  // URL yang aman.
  const safe = sanitizeHttpUrl(rawUrl);
  // Tidak aman: false.
  if (!safe) return false;
  // Cocok bila host WhatsApp.
  return hostMatchesDomain(new URL(safe).hostname, WHATSAPP_HOSTS);
}

// True untuk Google Form: host `forms.gle`, atau `docs.google.com` dengan jalur berawalan `/forms/` (boleh didahului `/u/<angka>/`).
// Regex `/^\/(?:u\/\d+\/)?forms\//i`: `^\/` = diawali garis miring; `(?:u\/\d+\/)?` = bagian opsional "u/<angka>/" (akun Google ke-N);
// `forms\/` = kata forms dan garis miring; `i` = tanpa membedakan huruf besar/kecil.
export function isGoogleFormUrl(rawUrl: unknown): boolean {
  // URL yang aman.
  const safe = sanitizeHttpUrl(rawUrl);
  // Tidak aman: false.
  if (!safe) return false;
  // Parse URL.
  const u = new URL(safe);
  // Host tanpa awalan www.
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  // Cocok bila forms.gle, atau docs.google.com dengan jalur /forms/ (boleh didahului /u/N/).
  return host === "forms.gle" || (host === "docs.google.com" && /^\/(?:u\/\d+\/)?forms\//i.test(u.pathname));
}

/**
 * Mencari URL ATS publik di dalam teks deskripsi lowongan. Nilai kembali: URL pertama yang cocok, atau `null`.
 * Langkah: (1) ambil semua URL http(s) dengan regex; (2) buang tanda baca di ujung; (3) kembalikan yang pertama
 * lolos `isPublicAtsUrl`.
 */
export function extractPublicAtsUrl(description: string): string | null {
  // Tanpa deskripsi: null.
  if (!description) return null;
  // Regex pengambil URL: `https?` = http atau https; `:\/\/` = "://"; `[^\s<>"'\])}`]+` = satu atau lebih karakter yang
  // BUKAN spasi, <, >, tanda kutip, ], ), }, atau backtick (tanda-tanda itu biasanya menutup URL di teks). Flag `g` = ambil semua
  // kemunculan, `i` = tanpa membedakan huruf besar/kecil. `match(...)` mengembalikan `null` bila tidak ada, maka `?? []` memberi array kosong.
  const matches = description.match(/https?:\/\/[^\s<>"'\])}`]+/gi) ?? [];
  // Telusuri tiap tautan.
  for (const m of matches) {
    // Buang tanda baca yang menempel di ujung URL, mis. "https://x.com/job)." menjadi "https://x.com/job". Regex: satu atau
    // lebih karakter dari kelas `[.,;:!?)]` tepat di akhir teks (`$`).
    const cleaned = m.replace(/[.,;:!?)]+$/, "");
    // Kembalikan tautan pertama yang host-nya ATS publik.
    if (isPublicAtsUrl(cleaned)) return sanitizeHttpUrl(cleaned);
  }
  // Tidak ada: null.
  return null;
}

/**
 * Mencari alamat email rekruter di deskripsi lowongan. Nilai kembali: email pertama yang lolos semua saringan, atau `null`.
 * Saringan: (1) bentuknya lolos `SIMPLE_EMAIL_RE`; (2) bagian lokal bukan alamat sistem (noreply dst.); (3) domainnya bukan
 * domain contoh/teknis. Alamat yang tidak lolos dilewati (`continue`), pencarian lanjut ke kandidat berikutnya.
 */
export function extractApplyEmail(description: string): string | null {
  // Tanpa deskripsi: null.
  if (!description) return null;
  // Regex kandidat email: bagian lokal `[A-Za-z0-9._%+-]+`, "@", domain `[A-Za-z0-9.-]+`, titik, lalu TLD `[A-Za-z]{2,63}`.
  // Flag `g` = ambil semua. Hasilnya baru kandidat kasar; keabsahannya diperiksa lagi oleh `SIMPLE_EMAIL_RE`.
  const matches = description.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}/g) ?? [];
  // Telusuri tiap kandidat alamat email.
  for (const raw of matches) {
    // Buang tanda baca di ujung.
    const candidate = raw.trim().replace(/[.,;:!?)]+$/, "");
    // Lewati yang bentuknya tidak valid.
    if (!SIMPLE_EMAIL_RE.test(candidate)) continue;
    // Destructuring array: memecah "nama@domain.com" menjadi `local = "nama"` dan `domain = "domain.com"`.
    const [local, domain] = candidate.toLowerCase().split("@");
    // Lewati alamat sistem (noreply, support, dan sejenisnya).
    if (IGNORED_EMAIL_LOCAL.has(local)) continue;
    // Lewati domain contoh dan pelacak.
    if (IGNORED_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) continue;
    // Alamat pertama yang lolos dikembalikan.
    return candidate;
  }
  // Tidak ada yang lolos: null.
  return null;
}

// (Lihat komentar lama di bawah.) Parameter bertipe `Pick<T, "a" | "b">` = hanya tiga properti itu dari `ChannelClassification`,
// sehingga pemanggil boleh memberikan objek yang lebih kecil dan fungsi lebih mudah diuji.
/** True bila lowongan ini hanya bisa diisi lewat Ekstensi Browser (portal login: JobStreet, Glints, Kalibrr, Dealls, dan sejenisnya). */
export function needsBrowserExtension(c: Pick<ChannelClassification, "channel" | "extensionSupported" | "manualOnly">): boolean {
  // Butuh ekstensi bila kanalnya portal login, ekstensi didukung, dan tidak khusus manual.
  return c.channel === "auth_portal" && c.extensionSupported && !c.manualOnly;
}

// (Lihat komentar lama di bawah.) Perbedaan dengan `needsBrowserExtension`: yang ini untuk ATS rawan CAPTCHA (`extensionFirst`), yang itu untuk portal login.
/** True bila lowongan ATS rawan CAPTCHA ini langsung dikerjakan Ekstensi Browser (REQ-061), bukan portal login. */
export function runsExtensionFirst(c: Pick<ChannelClassification, "extensionFirst" | "extensionSupported" | "manualOnly">): boolean {
  // Ekstensi lebih dulu bila ditandai begitu, ekstensi didukung, dan tidak khusus manual.
  return c.extensionFirst === true && c.extensionSupported && !c.manualOnly;
}

// Empat tujuan eksekusi saat lamaran disetujui: `worker` (agen server), `extension`, `email_direct`, atau `manual`.
export type ApprovalDispatchTarget = "worker" | "extension" | "email_direct" | "manual";

/**
 * Menentukan siapa yang mengerjakan lamaran setelah pengguna menekan Setujui, dari hasil `classifyJobChannel`.
 * Urutan keputusan: (1) `manualOnly` -> "manual"; (2) kanal email -> "email_direct"; (3) worker tidak didukung tetapi
 * ekstensi didukung -> "extension"; (4) selain itu -> "worker".
 * Kalau diubah: urutan ini harus tetap sama dengan backend (`backend/services/apply-channel.ts`); bila tidak, label di layar
 * dan eksekusi di server berbeda. Menukar langkah (1) dan (3) bisa membuat lowongan LinkedIn diserahkan ke ekstensi.
 */
// STATUS BL-018: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-03 oleh Claude (Dealls PT Artra Intra Teknologi, persetujuan cac42502 terkirim, bukti vault 51) | BEKU: jangan ubah
/**
 * Target eksekusi saat lamaran disetujui, dari klasifikasi yang sama dengan label di modal dan kartu. Sama persis dengan
 * `approvalDispatchTarget` di backend/services/apply-channel.ts (manualOnly dulu, lalu email langsung, lalu ekstensi untuk
 * portal atau situs yang didukung ekstensi dan tidak diisi worker, selain itu worker). Label "Portal · Butuh Ekstensi"
 * selalu berarti "extension"; tests/applyChannelDispatch.test.ts mengunci keduanya dengan baris Dealls asli (Artra).
 */
export function approvalDispatchTarget(c: Pick<ChannelClassification, "channel" | "autoWorkerSupported" | "extensionSupported" | "manualOnly">): ApprovalDispatchTarget {
  // Khusus manual: tujuan "manual".
  if (c.manualOnly) return "manual";
  // Kanal email langsung: tujuan "email_direct".
  if (c.channel === "email_direct") return "email_direct";
  // Agen server tidak mendukung tetapi ekstensi mendukung: tujuan "extension".
  if (!c.autoWorkerSupported && c.extensionSupported) return "extension";
  // Selain itu: "worker" (agen server).
  return "worker";
}

/**
 * Fungsi utama file ini: mengklasifikasi satu lowongan ke salah satu kanal lamaran.
 *
 * Parameter: `job` (`JobChannelInput`). Nilai kembali: `ChannelClassification`. Tidak melempar galat, tidak punya efek samping.
 *
 * Langkah kerja (cabang pertama yang cocok langsung `return`):
 * 1. Siapkan bahan: nama platform huruf kecil, deskripsi, URL utama, URL ATS terselesaikan, dan email lamaran.
 * 2. LinkedIn -> `auth_portal`, `manualOnly`.
 * 3. Portal Uji Applify -> `external_web`, dikerjakan agen server.
 * 4. URL ATS publik (atau platform ATS dengan URL non-portal-login) -> `public_ats`; bila host Ashby/Lever/SmartRecruiters
 *    maka `extensionFirst`; selain itu dikerjakan agen server.
 * 5. Ada email lamaran -> `email_direct`.
 * 6. Portal login (host atau nama platform dikenal) -> `auth_portal`; lewat ekstensi bila host didukung ekstensi.
 * 7. Tautan WhatsApp -> `external_web`, manual.
 * 8. Google Form -> `external_web`, dikerjakan agen server (dengan ekstensi sebagai cadangan).
 * 9. Selain itu -> `external_web`; lewat ekstensi bila host didukung, jika tidak manual.
 *
 * Kalau diubah: urutan cabang adalah logika keputusan. Contoh: memindahkan cabang email di atas cabang ATS membuat lowongan ATS
 * yang kebetulan menyebut email di deskripsi dikirim lewat email, bukan formulir.
 */
export function classifyJobChannel(job: JobChannelInput): ChannelClassification {
  // Nama platform: coba `platform`, lalu `platform_source`, lalu teks kosong. `??` = pakai nilai kanan hanya bila kiri null/undefined.
  // Lalu dipangkas spasinya dan dijadikan huruf kecil agar mudah dibandingkan.
  const platform = String(job.platform ?? job.platform_source ?? "")
    .trim() // buang spasi di tepi
    .toLowerCase(); // ubah ke huruf kecil
  // Deskripsi lowongan (teks bebas), dipakai untuk mencari URL ATS dan email yang tersembunyi di dalamnya.
  const description = String(job.description ?? "");
  // URL utama lowongan: yang pertama valid dari `external_url`, `url`, `apply_url`. `sanitizeHttpUrl` mengembalikan `null`
  // untuk yang tidak valid, dan `??` lanjut ke kandidat berikutnya.
  const primaryUrl =
    // URL utama: external_url, lalu url, lalu apply_url (hanya yang http atau https).
    sanitizeHttpUrl(job.external_url) ?? sanitizeHttpUrl(job.url) ?? sanitizeHttpUrl(job.apply_url);
  // URL ATS yang sudah pernah diselesaikan sebelumnya (disimpan di baris lowongan), dipakai hanya bila memang URL ATS publik.
  const storedAts = isPublicAtsUrl(job.resolved_apply_url) ? sanitizeHttpUrl(job.resolved_apply_url) : null;
  // URL ATS yang dipakai: (1) URL utama bila sudah ATS publik, (2) kalau tidak, yang tersimpan, (3) kalau tidak, URL ATS yang
  // ditemukan di deskripsi. Operator `a ? b : c ?? d` dibaca `a ? b : (c ?? d)` karena `??` lebih kuat mengikat daripada `? :`.
  const resolvedAtsUrl = isPublicAtsUrl(primaryUrl) ? primaryUrl : storedAts ?? extractPublicAtsUrl(description);
  // Email lamaran: pakai `apply_email` dari data bila bentuknya valid, kalau tidak cari di deskripsi.
  const applyEmail =
    typeof job.apply_email === "string" && SIMPLE_EMAIL_RE.test(job.apply_email) // apply_email dari data dipakai bila bentuknya valid
      ? job.apply_email // bila kondisi di atas benar
      : extractApplyEmail(description); // bila tidak

  // Cabang 1, LinkedIn: baik karena URL-nya LinkedIn, maupun karena platformnya "linkedin" tanpa URL. Semua jalur otomatis
  // dimatikan (`manualOnly: true`) demi keamanan akun pengguna.
  if (isLinkedInUrl(primaryUrl) || (platform === "linkedin" && !primaryUrl)) {
    // Cabang 1: LinkedIn selalu manual demi keamanan akun.
    return {
      channel: "auth_portal", // kanal lamaran
      platform: platform || "linkedin", // nama platform
      applyUrl: primaryUrl, // tautan lamaran
      resolvedApplyUrl: resolvedAtsUrl, // tautan ATS publik hasil penelusuran
      applyEmail, // alamat email rekruter
      autoWorkerSupported: false, // apakah agen server boleh mengerjakan
      emailApplySupported: false, // apakah bisa lewat email
      extensionSupported: false, // apakah bisa lewat Ekstensi Browser
      manualOnly: true, // apakah hanya bisa dikirim manual
      badgeLabel: "LinkedIn Manual", // teks lencana
      badgeTone: "manual", // nada lencana
      reason: "Lowongan LinkedIn wajib dilamar manual demi keamanan akun (agen dan ekstensi dinonaktifkan di LinkedIn).", // alasan yang tampil ke pengguna
    };
  }

  // Cabang 2, Portal Uji Applify (lihat komentar lama di bawah).
  // Portal Uji Applify diproses agen (worker), bukan ekstensi: jangan menawarkan Ekstensi Browser untuknya.
  if (isTestPortalUrl(primaryUrl)) {
    // Cabang 2: Portal Uji Applify (diisi agen server, bukan ekstensi).
    return {
      channel: "external_web", // kanal lamaran
      platform: platform || "portal-uji", // nama platform
      applyUrl: primaryUrl, // tautan lamaran
      resolvedApplyUrl: null, // tautan ATS publik hasil penelusuran
      applyEmail: null, // alamat email rekruter
      autoWorkerSupported: true, // apakah agen server boleh mengerjakan
      emailApplySupported: false, // apakah bisa lewat email
      extensionSupported: false, // apakah bisa lewat Ekstensi Browser
      manualOnly: false, // apakah hanya bisa dikirim manual
      badgeLabel: "Portal Uji Applify", // teks lencana
      badgeTone: "ats", // nada lencana
      reason: "Formulir uji milik Applify. Agen Applify yang mengisinya, tanpa Ekstensi Browser. Lamaran ini tidak diteruskan ke perusahaan mana pun.", // alasan yang tampil ke pengguna
    };
  }

  // Nama host URL utama. Aman memanggil `new URL` di sini karena `primaryUrl` sudah lolos `sanitizeHttpUrl` (atau `null`).
  // Samakan dengan backend/services/apply-channel.ts: platform ATS pada URL portal login tetap masuk kanal portal ekstensi.
  const primaryHost = primaryUrl ? new URL(primaryUrl).hostname : "";
  // True bila URL utama berada di portal login ekstensi (JobStreet, Glints, dst.). Dipakai agar lowongan di portal login yang
  // kebetulan berlabel platform ATS tidak salah dikira ATS publik.
  const primaryOnLoginPortal = Boolean(primaryHost) && hostMatchesDomain(primaryHost, EXTENSION_LOGIN_PORTAL_DOMAINS);

  // Cabang 3, ATS publik: ada URL ATS yang terselesaikan, ATAU label platform termasuk ATS publik dan ada URL yang bukan portal login.
  if (resolvedAtsUrl || (platform && PUBLIC_ATS_PLATFORMS.has(platform) && primaryUrl && !primaryOnLoginPortal)) {
    // Tujuan lamaran: URL ATS yang terselesaikan, bila tidak ada pakai URL utama.
    const targetUrl = resolvedAtsUrl ?? primaryUrl;
    // Apakah host tujuan ada di daftar yang didukung Ekstensi Browser.
    const extensionSupported = isExtensionUrl(targetUrl);
    // Sub-cabang: ATS rawan CAPTCHA (Ashby, Lever, SmartRecruiters) langsung diserahkan ke ekstensi (`autoWorkerSupported: false`).
    // STATUS REQ-061: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionFirstAts.test.ts) | E2E BELUM
    // Ashby, Lever, SmartRecruiters: ekstensi lebih dulu (EXTENSION_FIRST_ATS), sama dengan backend classifyJobChannel.
    if (extensionSupported && isExtensionFirstUrl(targetUrl)) {
      // ATS rawan CAPTCHA: ekstensi didahulukan.
      return {
        channel: "public_ats", // kanal lamaran
        // `||` = pakai nilai kanan bila kiri kosong/falsy: nama platform data, lalu platform hasil deteksi host, lalu "ats".
        platform: platform || extensionFirstPlatform(targetUrl) || "ats",
        applyUrl: targetUrl, // tautan lamaran
        resolvedApplyUrl: resolvedAtsUrl, // tautan ATS publik hasil penelusuran
        applyEmail, // alamat email rekruter
        autoWorkerSupported: false, // apakah agen server boleh mengerjakan
        emailApplySupported: Boolean(applyEmail), // apakah bisa lewat email
        extensionSupported: true, // apakah bisa lewat Ekstensi Browser
        manualOnly: false, // apakah hanya bisa dikirim manual
        extensionFirst: true, // ekstensi didahulukan untuk ATS rawan CAPTCHA
        badgeLabel: EXTENSION_FIRST_BADGE_LABEL, // teks lencana
        badgeTone: "extension", // nada lencana
        reason: EXTENSION_FIRST_REASON, // alasan yang tampil ke pengguna
      };
    }
    // Cabang 3: ATS publik biasa: agen server mengerjakan.
    return {
      channel: "public_ats", // kanal lamaran
      platform: platform || "ats", // nama platform
      applyUrl: targetUrl, // tautan lamaran
      resolvedApplyUrl: resolvedAtsUrl, // tautan ATS publik hasil penelusuran
      applyEmail, // alamat email rekruter
      // Agen server didukung selama ada tujuan URL. `Boolean(x)` mengubah nilai apa pun jadi true/false.
      autoWorkerSupported: Boolean(targetUrl),
      emailApplySupported: Boolean(applyEmail), // apakah bisa lewat email
      extensionSupported, // apakah bisa lewat Ekstensi Browser
      manualOnly: false, // apakah hanya bisa dikirim manual
      badgeLabel: "Formulir ATS · Agen", // teks lencana
      badgeTone: "ats", // nada lencana
      reason: "Situs karier perusahaan yang diizinkan. Agen server mengisi dan mengirimnya setelah kamu menekan Setujui.", // alasan yang tampil ke pengguna
    };
  }

  // Cabang 4, email langsung: tidak ada ATS, tetapi ada alamat rekruter. Lamaran dikirim lewat Gmail pengguna setelah Setujui.
  if (applyEmail) {
    // Cabang 4: ada email rekruter: lamar lewat Gmail.
    return {
      channel: "email_direct", // kanal lamaran
      platform: platform || "email", // nama platform
      applyUrl: primaryUrl, // tautan lamaran
      resolvedApplyUrl: null, // tautan ATS publik hasil penelusuran
      applyEmail, // alamat email rekruter
      autoWorkerSupported: false, // apakah agen server boleh mengerjakan
      emailApplySupported: true, // apakah bisa lewat email
      extensionSupported: isExtensionUrl(primaryUrl), // apakah bisa lewat Ekstensi Browser
      manualOnly: false, // apakah hanya bisa dikirim manual
      badgeLabel: "Email Gmail", // teks lencana
      badgeTone: "email", // nada lencana
      reason: `Alamat rekruter (${applyEmail}) tersedia. Lamaran dapat dikirim lewat Gmail kamu setelah kamu menekan Setujui.`, // alasan yang tampil ke pengguna
    };
  }

  // Apakah lowongan ini berada di portal login: host URL termasuk domain portal login, ATAU nama platformnya dikenal sebagai portal.
  const isPortal =
    (primaryHost && hostMatchesDomain(primaryHost, AUTH_PORTAL_DOMAINS)) || // host utama ada di daftar portal login
    (platform ? AUTH_PORTAL_PLATFORMS.has(platform) : false); // atau nama platformnya dikenal sebagai portal login

  // Cabang 5, portal login (JobStreet, Glints, Kalibrr, Dealls, dll.): agen server tidak dipakai karena butuh akun pelamar.
  if (isPortal) {
    // True bila host portal ini didukung Ekstensi Browser.
    const viaExtension = isExtensionUrl(primaryUrl);
    // ATS korporasi kompleks (Workday dkk.) tetap lewat ekstensi tetapi diberi label eksperimental.
    const experimentalExtension = viaExtension && isCorporateComplexAtsHost(primaryHost);
    // Cabang 5: portal yang butuh login pelamar: bergantung dukungan ekstensi.
    return {
      channel: "auth_portal", // kanal lamaran
      platform: platform || primaryHost || "portal", // nama platform
      applyUrl: primaryUrl, // tautan lamaran
      resolvedApplyUrl: null, // tautan ATS publik hasil penelusuran
      applyEmail: null, // alamat email rekruter
      autoWorkerSupported: false, // apakah agen server boleh mengerjakan
      emailApplySupported: false, // apakah bisa lewat email
      extensionSupported: viaExtension, // apakah bisa lewat Ekstensi Browser
      manualOnly: false, // apakah hanya bisa dikirim manual
      // Spread bersyarat: bila eksperimental, sisipkan properti `experimentalExtension: true`; bila tidak, sisipkan objek kosong (tidak menambah apa-apa).
      ...(experimentalExtension ? { experimentalExtension: true } : {}),
      // Ternary bersarang: eksperimental -> label eksperimental; kalau tidak, lewat ekstensi -> "Portal · Butuh Ekstensi"; kalau tidak -> "Portal · Manual".
      // Teks `reason` di bawah memakai pola percabangan yang sama.
      badgeLabel: experimentalExtension
        ? "Portal · Ekstensi (Eksperimental)" // bila kondisi di atas benar
        : viaExtension // bila tidak
          ? "Portal · Butuh Ekstensi" // bila kondisi di atas benar
          : "Portal · Manual", // bila tidak
      badgeTone: viaExtension ? "extension" : "manual", // nada lencana
      reason: experimentalExtension // alasan yang tampil ke pengguna
        ? "Portal ATS korporasi kompleks ini bersifat eksperimental untuk Ekstensi Browser (sering memiliki banyak langkah atau Shadow DOM tertutup). Bila isian kurang lengkap, disarankan melamar manual di situs perusahaannya." // bila kondisi di atas benar
        : viaExtension // bila tidak
          ? "Portal ini butuh masuk akun pelamar, jadi diisi Ekstensi Browser khusus laptop (Chrome atau Edge) dan tidak bisa dipasang di HP. Ekstensi mengisi formulir lalu mengirimnya sesudah kamu menyetujui. Bila situs menampilkan CAPTCHA atau ada kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Bila tanpa ekstensi atau memakai HP, pilih lowongan dari situs karier perusahaan." // bila kondisi di atas benar
          : "Portal ini butuh masuk akun pelamar dan belum didukung Ekstensi Browser Applify, jadi silakan lamar manual di situsnya.", // bila tidak
    };
  }

  // Cabang 6, WhatsApp: pengguna mengirim sendiri; Applify hanya menyiapkan draf.
  if (isWhatsAppUrl(primaryUrl)) {
    // Cabang 6: WhatsApp: manual.
    return {
      channel: "external_web", // kanal lamaran
      platform: "whatsapp", // nama platform
      applyUrl: primaryUrl, // tautan lamaran
      resolvedApplyUrl: null, // tautan ATS publik hasil penelusuran
      applyEmail: null, // alamat email rekruter
      autoWorkerSupported: false, // apakah agen server boleh mengerjakan
      emailApplySupported: false, // apakah bisa lewat email
      extensionSupported: false, // apakah bisa lewat Ekstensi Browser
      manualOnly: true, // apakah hanya bisa dikirim manual
      badgeLabel: "WhatsApp Manual", // teks lencana
      badgeTone: "manual", // nada lencana
      reason: "Lamaran lewat WhatsApp dikirim manual langsung oleh kamu setelah menyiapkan draf di Applify.", // alasan yang tampil ke pengguna
    };
  }

  // Dipakai oleh cabang Google Form dan cabang terakhir di bawah.
  const externalViaExtension = isExtensionUrl(primaryUrl);
  // Cabang 7, Google Form publik: dikerjakan agen server; ekstensi tersedia sebagai cadangan bila formulir minta login Google, unggah berkas, CAPTCHA, dll.
  if (isGoogleFormUrl(primaryUrl)) {
    // Cabang 7: Google Form: agen server dulu, ekstensi sebagai cadangan.
    return {
      channel: "external_web", // kanal lamaran
      platform: "google_forms", // nama platform
      applyUrl: primaryUrl, // tautan lamaran
      resolvedApplyUrl: null, // tautan ATS publik hasil penelusuran
      applyEmail: null, // alamat email rekruter
      autoWorkerSupported: true, // apakah agen server boleh mengerjakan
      emailApplySupported: false, // apakah bisa lewat email
      extensionSupported: true, // apakah bisa lewat Ekstensi Browser
      manualOnly: false, // apakah hanya bisa dikirim manual
      badgeLabel: "Google Form · Agen", // teks lencana
      badgeTone: "ats", // nada lencana
      reason: // alasan yang tampil ke pengguna
        "Formulir Google Form publik. Agen server mengisinya setelah kamu menekan Setujui, lalu beralih ke Ekstensi Browser bila formulir meminta login Google, unggah berkas, CAPTCHA, atau pertanyaan wajib tambahan.", // isi alasan Google Form
    };
  }

  // Untuk cabang terakhir: apakah situs ini ATS korporasi kompleks yang didukung ekstensi (berlabel eksperimental).
  const externalExperimental = externalViaExtension && isCorporateComplexAtsHost(primaryHost);
  // Cabang terakhir: situs web eksternal lainnya.
  return {
    channel: "external_web", // kanal lamaran
    platform: platform || primaryHost || "web", // nama platform
    applyUrl: primaryUrl, // tautan lamaran
    resolvedApplyUrl: null, // tautan ATS publik hasil penelusuran
    applyEmail: null, // alamat email rekruter
    autoWorkerSupported: false, // apakah agen server boleh mengerjakan
    emailApplySupported: false, // apakah bisa lewat email
    extensionSupported: externalViaExtension, // apakah bisa lewat Ekstensi Browser
    manualOnly: false, // apakah hanya bisa dikirim manual
    // Cabang 8 (jalan terakhir, tanpa `if`): semua lowongan yang tidak cocok kanal lain menjadi `external_web`. Didukung ekstensi bila
    // host ada di daftar; kalau tidak, manual. Spread bersyarat sama seperti cabang portal.
    ...(externalExperimental ? { experimentalExtension: true } : {}),
    badgeLabel: externalExperimental // teks lencana
      ? "Situs Web · Ekstensi (Eksperimental)" // bila kondisi di atas benar
      : externalViaExtension // bila tidak
        ? "Situs Web · Ekstensi" // bila kondisi di atas benar
        : "Situs Web · Manual", // bila tidak
    badgeTone: externalViaExtension ? "extension" : "manual", // nada lencana
    // `reason` bertingkat: tanpa URL -> "Belum ada tautan lamaran"; eksperimental -> saran manual; lewat ekstensi -> penjelasan ekstensi; selain itu -> manual.
    reason: !primaryUrl
      ? "Belum ada tautan lamaran eksternal pada lowongan ini." // bila kondisi di atas benar
      : externalExperimental // bila tidak
        ? "ATS korporasi kompleks ini bersifat eksperimental untuk Ekstensi Browser. Disarankan melamar manual di situs perusahaan bila formulir multi-langkah gagal terisi penuh." // bila kondisi di atas benar
        : externalViaExtension // bila tidak
          ? "Situs karier eksternal yang didukung Ekstensi Browser khusus laptop (Chrome atau Edge) dan tidak bisa dipasang di HP untuk pengisian terpandu." // bila kondisi di atas benar
          : "Situs karier eksternal ini belum didukung Ekstensi Browser Applify, jadi silakan lamar manual langsung di situs perusahaannya.", // bila tidak
  };
}

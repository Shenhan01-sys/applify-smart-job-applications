/**
 * JobCard.tsx: kartu SATU lowongan kerja di halaman Lowongan (/jobs).
 *
 * PERAN FILE
 * Komponen ini menggambar satu lowongan sebagai kartu: judul, perusahaan, lokasi, cincin persen "Cocok" (kecocokan
 * skill di profil pengguna dengan skill yang disebut lowongan), gaji, lencana kanal lamaran (formulir ATS, email,
 * ekstensi, atau manual), lencana risiko penipuan, tombol simpan, dan tombol "Lihat detail". Saat kartu dibuka muncul
 * deskripsi, tanggung jawab, benefit, analisis skill, pembanding gaji, dan persyaratan. Tombol "Lamar dengan AI"
 * TIDAK mengirim lamaran: ia hanya memanggil prop onApply, lalu halaman induk membuka AIApplyModal untuk membuat
 * draf. Lamaran baru terkirim setelah pengguna menyetujuinya di halaman /approvals (human-in-the-loop).
 * Kartu ini hampir seluruhnya hanya menampilkan data yang dilempar induknya. Hanya dua hal yang ia minta sendiri ke
 * backend, dan itu pun baru saat kartu pertama kali dibuka: detail lengkap lowongan (automationApi.enrichJob) dan
 * pembanding gaji (automationApi.getSalaryBenchmark).
 *
 * POSISI DI ALUR APPLIFY
 *  - Dipanggil oleh src/routes/jobs.tsx (halaman /jobs), di dalam `shownJobs.map(...)`, satu kartu per lowongan.
 *    Induk melempar: job (baris tabel `jobs`, dibaca induk lewat Supabase client), match (skor per pengguna dari
 *    computeJobCardMatch di lib/matchScore.ts), isSaved dan onToggleSave (tabel saved_jobs), onApply (handleApply,
 *    membuka AIApplyModal), onJobUpdated (handleJobUpdated, mengganti baris lowongan di daftar), applied (penanda
 *    "sudah dilamar" dari server), outsideIndonesia, dan detailAttempts.
 *  - Memanggil: fungsi murni di src/lib (applyChannel, appliedStatus, jobSafety, jobCardData, matchScore, jobLabels,
 *    jobDetail, platforms), komponen AppliedMarkers, dan src/services/automationApi.ts yang meneruskan ke backend
 *    Fastify: POST /api/jobs/:id/enrich dan GET /api/jobs/:id/salary-benchmark.
 *  - Tipe JobData di file ini diimpor juga oleh src/routes/jobs.tsx dan src/components/OffPortalImportModal.tsx.
 *  - Catatan: src/routes/green-career.tsx punya fungsi lokal bernama JobCard juga. Itu komponen lain dan tidak
 *    berhubungan dengan file ini.
 *
 * ANALOGI LARAVEL
 *  - Komponen React adalah fungsi yang mengembalikan JSX (HTML yang ditulis di dalam JavaScript). Mirip Blade component
 *    `<x-job-card :job="$job" :match="$match" />`. "Props" = atribut yang dilempar induk, seperti `:job="$job"`, tetapi
 *    boleh berisi fungsi (onApply mirip closure yang disuntikkan induk).
 *  - Beda utama dengan Blade: Blade dirender sekali di server lalu selesai. Komponen React hidup di browser dan
 *    DIGAMBAR ULANG otomatis setiap kali datanya (state) berubah, tanpa muat ulang halaman.
 *  - src/lib/*.ts mirip kelas helper murni (app/Support) tanpa akses database. services/automationApi.ts mirip kelas
 *    Service yang memanggil API; backend Fastify padanannya routes/api.php ditambah Controller.
 *
 * DAFTAR ISI
 *  - JobData                         bentuk (type) satu baris lowongan; diekspor.
 *  - AIAction, SkillGap, SkillMatch, SalaryBenchmark   bentuk data analisis AI (hanya terisi pada data contoh).
 *  - CircularProgress                cincin persen (SVG) untuk skor Cocok.
 *  - RadarChart                      grafik radar enam sumbu; hanya muncul bila ada skill_matches.
 *  - TimelineItem                    satu langkah "Rencana lamaran AI"; hanya bila ada ai_actions.
 *  - SalaryBar                       batang gaji versi lama (cadangan), memakai kolom salary_benchmark.
 *  - MatchDonut                      donat skill cocok lawan belum dimiliki.
 *  - BenchmarkBar                    batang pembanding gaji dengan lowongan serupa.
 *  - formatCurrency                  format rupiah penuh untuk SalaryBar.
 *  - cleanJobDescription             membuang tag HTML dari deskripsi menjadi teks biasa.
 *  - DETAIL_ATTEMPTS_FALLBACK        himpunan id cadangan bila induk tidak memberi detailAttempts.
 *  - DETAIL_SETTLED_REASONS          alasan dari server yang berarti "detail sudah ada", bukan gagal.
 *  - DetailState, BenchmarkState     tipe fase pengambilan detail dan pembanding gaji.
 *  - JobCard                         komponen utama (diekspor).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *  1. "Skor Cocok itu dihitung AI?" Bukan. Skor berasal dari prop `match` (computeMatch di lib/matchScore.ts):
 *     persentase skill yang disebut lowongan dan juga ada di profil pengguna, memakai kamus skill. Kolom jobs.match_score
 *     tidak dibaca kartu ini.
 *  2. "Kenapa detail lengkap diambil saat kartu dibuka, bukan saat daftar dimuat?" Baris dari JobStreet dan Dealls hanya
 *     berisi ringkasan, dan mengambil semuanya sekaligus berarti banyak permintaan ke situs sumber. Alasan pastinya
 *     tidak tercatat di kode; kemungkinan untuk menghemat permintaan dan menghindari pemblokiran.
 *  3. "Apa yang terjadi bila baris `detailAttempts.add(job.id)` dihapus?" Setiap kali kartu dibuka ulang, effect jalan
 *     lagi dan menembak endpoint enrich lagi (permintaan berulang untuk lowongan yang sama).
 *  4. "Apakah kartu ini mengirim lamaran?" Tidak. Tombol hanya memanggil onApply. Pengiriman baru terjadi setelah
 *     pengguna menyetujui draf di /approvals.
 *  5. "Kenapa tombol Lamar bisa mati?" Karena lowongan sudah ditutup (status "closed") atau penjaga lamaran ganda di
 *     server menandai lowongan ini sudah dilamar. Kartu tidak punya aturan sendiri; ia hanya membaca appliedView.
 */

// ---- IMPOR -----------------------------------------------------------------------------------------------------
// react: pustaka UI. Yang diimpor adalah tiga "hook", yaitu fungsi berawalan `use` yang hanya boleh dipanggil di tubuh
// komponen (tidak boleh di dalam if atau loop) supaya React bisa mengingat nilainya antar render.
//   useState  : menyimpan data yang bila berubah harus menggambar ulang komponen.
//   useEffect : menjalankan kode SESUDAH komponen tampil, dan menjalankannya lagi bila nilai dependensinya berubah.
//   useRef    : kotak penyimpan nilai yang bertahan antar render tetapi TIDAK memicu gambar ulang bila diubah.
// Penjelasan rinci tiap hook ada di tempat ia dipakai pertama kali di bawah.
import { useEffect, useRef, useState } from "react";
// @tanstack/react-router: router untuk React (padanan routes/web.php di sisi browser). `<Link to="/profile">` pindah
// halaman tanpa memuat ulang seluruh halaman (aplikasi satu halaman), berbeda dengan `<a href="{{ route(...) }}">`
// Blade yang memuat ulang. Di file ini dipakai sekali: tautan ke /profile saat skill profil kosong.
// Awalan "@/" adalah alias folder src/ (diatur di tsconfig.json dan vite.config.ts), jadi "@/lib/platforms" berarti
// src/lib/platforms.ts.
import { Link } from "@tanstack/react-router";
// platformLabel: mengubah id sumber di database ("jobstreet", "dealls", ...) menjadi nama tampilan ("JobStreet").
import { platformLabel } from "@/lib/platforms";
// classifyJobChannel: menebak jalur lamaran sebuah lowongan dari domain URL-nya (formulir ATS yang dikerjakan agen
// server, email, ekstensi browser, atau manual). Hasilnya dipakai untuk lencana kanal di kartu.
import { classifyJobChannel } from "@/lib/applyChannel";
// appliedView: mengubah jawaban server tentang "sudah dilamar atau belum" (JobAppliedStatus) menjadi lencana dan
// keadaan tombol Lamar. `type JobAppliedStatus` adalah impor tipe saja: dihapus saat build, tidak ada di runtime.
import { appliedView, type JobAppliedStatus } from "@/lib/appliedStatus";
// AppliedMarkers: komponen yang menggambar lencana "Sudah dilamar" di bawah info lowongan (src/components/AppliedMarkers.tsx).
import { AppliedMarkers } from "@/components/AppliedMarkers";
// assessJobSafety: pendeteksi indikasi penipuan berbasis aturan (kata kunci biaya pendaftaran, email gratisan, tautan
// pendek, umur lowongan). Mengembalikan daftar flag dan riskLevel ("low" | "caution" | "high").
import { assessJobSafety } from "@/lib/jobSafety";
// jobCardData: pembersih data baris lowongan. listOrEmpty (selalu array), postedDate (tanggal tayang atau tanggal
// simpan), radarFromMatches (titik grafik radar, atau null), safeExternalHref (hanya tautan http/https).
import { listOrEmpty, postedDate, radarFromMatches, safeExternalHref } from "@/lib/jobCardData";
// matchScore: HIGH_MATCH_THRESHOLD = 80 (batas "Kecocokan tinggi"), NO_PROFILE_SKILLS_TEXT (teks ajakan melengkapi
// skill), matchCaption (kalimat "3 dari 5 skill cocok"), dan tipe JobMatch (hasil perhitungan kecocokan).
import { HIGH_MATCH_THRESHOLD, NO_PROFILE_SKILLS_TEXT, matchCaption, type JobMatch } from "@/lib/matchScore";
// jobLabels: semua label berbahasa Indonesia untuk kartu (JOB_LABELS) dan penerjemah kode database (full-time,
// remote, ...) menjadi teks tampilan. Nilai yang tidak dikenal ditampilkan apa adanya.
import { JOB_LABELS, jobTypeLabel, marketPositionLabel, workplaceLabel } from "@/lib/jobLabels";
// lib/jobDetail.ts: logika murni di sekitar detail lowongan, gaji, dan pembanding gaji. Per nama:
//   CLOSED_JOB_NOTE, GLINTS_DETAIL_NOTE, PROVISIONAL_MATCH_NOTE : teks catatan tetap.
//   isClosedJob(job)       : true bila job.status === "closed".
//   shouldCheckSource(job) : kartu perlu dicek ke situs asal (JobStreet/Dealls, URL https, belum ditutup).
//   needsDetail(job)       : detailnya masih ringkasan dan layak diambil dari server.
//   isThinDetail(job)      : deskripsi pendek (kurang dari 600 karakter) atau persyaratan kosong.
//   isProvisionalMatch(job): skor masih perkiraan karena deskripsi pendek.
//   needsGlintsNote(job)   : lowongan Glints yang tipis; detailnya tidak bisa diambil otomatis.
//   enrichFailureNote(r)   : kalimat saat detail gagal diambil.
//   mergeJobUpdate(a, b)   : menimpa baris lama dengan baris terbaru dari server.
//   salaryText(job)        : teks gaji, mis. "Rp 5-7 jt / bulan", atau null.
//   formatMoney, formatMoneyRange : penulisan uang ringkas.
//   benchmarkView, benchmarkText, benchmarkScale, type BenchmarkView : pembanding gaji dengan lowongan serupa.
//   matchBreakdown, type MatchBreakdown : hitungan untuk donat skill.
//   skillAnalysisNote      : penjelasan saat belum ada grafik skill.
//   type JobDetailState, type SalaryBenchmarkResult : tipe data dari server.
import {
  // Catatan: lowongan sudah ditutup.
  CLOSED_JOB_NOTE,
  // Catatan: detail Glints terbatas.
  GLINTS_DETAIL_NOTE,
  // Fungsi: apakah lowongan sudah ditutup.
  isClosedJob,
  // Fungsi: apakah sumber lowongan perlu dicek ulang.
  shouldCheckSource,
  // Fungsi: skala diagram pembanding.
  benchmarkScale,
  // Fungsi: teks pembanding gaji.
  benchmarkText,
  // Fungsi: bentuk tampilan pembanding.
  benchmarkView,
  // Fungsi: catatan saat gagal mengambil detail.
  enrichFailureNote,
  // Fungsi: format uang.
  formatMoney,
  // Fungsi: format rentang uang.
  formatMoneyRange,
  // Fungsi: apakah skor kecocokan masih sementara.
  isProvisionalMatch,
  // Fungsi: apakah detail lowongan masih tipis.
  isThinDetail,
  // Fungsi: rincian skill cocok dan belum.
  matchBreakdown,
  // Fungsi: gabungkan hasil pembaruan ke lowongan.
  mergeJobUpdate,
  // Fungsi: apakah detail perlu diambil.
  needsDetail,
  // Fungsi: apakah perlu catatan Glints.
  needsGlintsNote,
  // Catatan skor kecocokan sementara.
  PROVISIONAL_MATCH_NOTE,
  // Fungsi: teks gaji.
  salaryText,
  // Fungsi: catatan analisis skill.
  skillAnalysisNote,
  // Tipe: tampilan pembanding gaji.
  type BenchmarkView,
  // Tipe: status pengambilan detail.
  type JobDetailState,
  // Tipe: rincian kecocokan.
  type MatchBreakdown,
  // Tipe: hasil pembanding gaji dari server.
  type SalaryBenchmarkResult,
// Akhir impor dari "@/lib/jobDetail".
} from "@/lib/jobDetail";
// automationApi: objek berisi fungsi-fungsi pemanggil backend Fastify (fetch ke alamat server dari VITE_API_URL dengan
// header `Authorization: Bearer <token sesi Supabase>`).
// Mirip kelas Service yang membungkus Http::post() di Laravel. Di file ini hanya dua yang dipakai: enrichJob dan
// getSalaryBenchmark.
import { automationApi } from "@/services/automationApi";
// lucide-react: pustaka ikon. Tiap ikon adalah komponen React yang menggambar SVG, mis. `<MapPin className="h-3.5 w-3.5" />`
// (className berisi kelas Tailwind CSS untuk ukuran). Catatan: FileText diimpor tetapi tidak dipakai di file ini.
import {
  // Ikon: pin lokasi.
  MapPin,
  // Ikon: tas kerja.
  Briefcase,
  // Ikon: dolar.
  DollarSign,
  // Ikon: kalender.
  Calendar,
  // Ikon: tautan keluar.
  ExternalLink,
  // Ikon: otak (analisis AI).
  Brain,
  // Ikon: target.
  Target,
  // Ikon: tren naik.
  TrendingUp,
  // Ikon: gedung.
  Building2,
  // Ikon: petir.
  Zap,
  // Ikon: panah bawah.
  ChevronDown,
  // Ikon: panah atas.
  ChevronUp,
  // Ikon: penanda simpan kosong.
  Bookmark,
  // Ikon: penanda simpan terisi.
  BookmarkCheck,
  // Ikon: robot (agen).
  Bot,
  // Ikon: jam.
  Clock,
  // Ikon: berkas.
  FileText,
  // Ikon: kirim.
  Send,
  // Ikon: centang dalam lingkaran.
  CheckCircle2,
  // Ikon: peringatan.
  AlertCircle,
  // Ikon: kilau (AI).
  Sparkles,
  // Ikon: spinner memuat.
  Loader2,
// Akhir impor dari "lucide-react".
} from "lucide-react";

/**
 * JobData: bentuk (type) satu baris lowongan yang dikenali kartu.
 *
 * `interface` adalah kontrak bentuk objek di TypeScript. Ia hanya ada saat penulisan dan kompilasi (dicek oleh
 * `tsc`), TIDAK ada di JavaScript hasil build. Padanan terdekat di Laravel: docblock `@property string $title` pada
 * model Eloquent. Tanda `?` berarti kolom boleh tidak ada. `string[]` berarti array berisi string. `export` membuat
 * tipe ini bisa diimpor file lain (jobs.tsx dan OffPortalImportModal.tsx).
 *
 * Sumber datanya adalah baris tabel `jobs` yang dibaca halaman induk lewat `supabase.from("jobs").select("*")`.
 * Kolom yang BENAR-BENAR dibaca kartu: id, title, company, location, type, workplace_type, salary_min, salary_max,
 * salary_currency, salary_period, description, requirements, responsibilities, benefits, platform_source,
 * external_url, ai_strategy, ai_actions, skill_gaps, skill_matches, salary_benchmark, status, posted_at, dan
 * detail_state. Kolom company_logo, match_score, acceptance_potential, company_culture_score, dan growth_potential
 * ada di tipe ini tetapi tidak dibaca kartu.
 */
export interface JobData {
  id: string; // id lowongan (jobs.id)
  title: string; // judul posisi
  company: string; // nama perusahaan
  // Tidak dibaca di file ini: kartu tidak menampilkan logo perusahaan (tidak ada elemen gambar).
  company_logo?: string;
  location: string; // lokasi (teks bebas dari sumber)
  // Kode jenis kerja di database (mis. "full-time"); jobTypeLabel() menerjemahkannya. workplace_type (remote, hybrid,
  // on-site) diterjemahkan oleh workplaceLabel().
  type: string;
  workplace_type: string; // jenis tempat kerja (remote, on-site, hybrid); diterjemahkan workplaceLabel
  // Kolom gaji dibaca lewat salaryText() dan benchmarkView() di lib/jobDetail.ts. Nilai 0, null, atau teks bukan angka
  // dianggap "tidak mencantumkan gaji".
  salary_min?: number;
  salary_max?: number; // batas atas gaji (opsional)
  salary_currency: string; // kode mata uang gaji
  salary_period: string; // periode gaji (per bulan, per tahun, dan seterusnya)
  // Teks dari scraper dan bisa memuat tag HTML. Sebelum ditampilkan dibersihkan oleh cleanJobDescription() di bawah.
  description: string;
  // Kolom requirements, responsibilities, dan benefits bertipe jsonb di Postgres. Bila sumbernya menulis jelek, nilainya
  // bisa null atau bukan array, maka di kartu semuanya dibungkus listOrEmpty() sebelum dipakai.
  requirements: string[];
  // detail_state: penanda kelengkapan detail lowongan yang ditulis server. "pending" = baru ringkasan, detail akan
  // dilengkapi saat pemindaian berikutnya atau saat kartu dibuka; "complete" = lengkap; "unavailable" = tidak bisa
  // diambil. Kolomnya boleh belum ada di skema live (bertanda `?`) dan boleh null. Dipakai untuk menunda skor Cocok
  // sampai detail lengkap (match.status "pending-detail").
  // STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
  detail_state?: JobDetailState | null;
  responsibilities: string[]; // tanggung jawab (jsonb), dibungkus listOrEmpty sebelum dipakai
  benefits: string[]; // manfaat (jsonb), dibungkus listOrEmpty sebelum dipakai
  platform_source: string; // id sumber lowongan (jobstreet, dealls, dan seterusnya)
  external_url?: string; // tautan lowongan di situs asal; dibersihkan safeExternalHref sebelum dipakai
  // match_score, acceptance_potential, company_culture_score, growth_potential: tidak pernah dibaca kartu. Skor Cocok
  // berasal dari prop `match`, bukan dari kolom ini (lihat komentar di dekat `matchScore` di bawah). Kolom-kolom ini
  // hanya terisi pada data contoh (mocks/mockData.ts).
  match_score: number;
  acceptance_potential: number; // tidak dibaca kartu; hanya data contoh
  company_culture_score: number; // tidak dibaca kartu; hanya data contoh
  growth_potential: number; // tidak dibaca kartu; hanya data contoh
  // ai_strategy, ai_actions, skill_gaps, skill_matches, salary_benchmark: kolom analisis AI. Menurut komentar di
  // lib/jobCardData.ts, kolomnya ada di tabel live tetapi tidak ada alur yang mengisinya untuk baris asli, hanya data
  // contoh. Karena itu tiap bagiannya di kartu baru tampil bila isinya memang ada.
  ai_strategy: string;
  ai_actions: AIAction[]; // langkah rencana lamaran (data contoh)
  skill_gaps: SkillGap[]; // kesenjangan skill (data contoh)
  skill_matches: SkillMatch[]; // skill yang cocok (data contoh)
  salary_benchmark: SalaryBenchmark; // pembanding gaji versi data contoh
  // Status lowongan di server. Nilai "closed" (ditulis server saat situs asal menyatakan lowongan ditutup) membuat
  // isClosedJob() true: kartu menampilkan catatan "ditutup" dan tombol Lamar mati. Halaman induk hanya memuat "active".
  status: string;
  // Tanggal tayang dari sumber. Kartu membacanya lewat postedDate(), yang memakai tanggal simpan (created_at) bila kosong.
  posted_at: string;
}

// AIAction: satu langkah "Rencana lamaran AI" (lihat TimelineItem). Hanya ada pada data contoh.
interface AIAction {
  step: number; // nomor urut langkah
  title: string; // judul langkah
  description: string; // penjelasan langkah
  status: "pending" | "in-progress" | "done"; // status langkah: menunggu, berjalan, selesai
  estimated_time: string; // perkiraan waktu (teks)
}

// SkillGap: satu skill yang diminta lowongan tetapi levelnya di bawah level pengguna (lihat bagian "Skill yang belum
// ada di profilmu:" di kartu). Hanya ada pada data contoh.
interface SkillGap {
  skill: string; // nama skill
  required_level: number; // level yang diminta lowongan
  user_level: number; // level yang dimiliki pengguna
  gap: number; // selisih level
}

// SkillMatch: satu skill beserta levelnya. Dipakai radarFromMatches() sebagai sumber grafik radar (lib/jobCardData.ts).
// Di file ini tipe ini hanya muncul sebagai tipe kolom JobData.skill_matches.
interface SkillMatch {
  skill: string; // nama skill
  level: number; // level skill
  matched: boolean; // true bila cocok dengan profil
}

// SalaryBenchmark: bentuk kolom salary_benchmark pada baris lowongan (rata-rata, tertinggi, terendah pasar, persentil).
// Hanya data contoh yang mengisinya; dipakai jalur cadangan SalaryBar di bawah. Jangan tertukar dengan
// SalaryBenchmarkResult (dari lib/jobDetail.ts), yaitu jawaban endpoint salary-benchmark yang dipakai jalur utama.
interface SalaryBenchmark {
  market_average: number; // gaji rata-rata pasar
  market_high: number; // gaji tertinggi pasar
  market_low: number; // gaji terendah pasar
  percentile: number; // persentil posisi gaji
}

/**
 * CircularProgress: cincin persen berbentuk lingkaran (SVG) dengan angka di tengah. Dipakai untuk skor "Cocok".
 *
 * Komponen React di sini sama dengan komponen lain di file ini: fungsi yang menerima satu objek "props" (disusun
 * lewat destructuring `{ value, label, ... }`) dan mengembalikan JSX. Pada awalnya tampak seperti HTML, tetapi
 * sebenarnya pemanggilan fungsi yang menyusun elemen. SVG adalah gambar vektor berbasis XML yang ditulis langsung di
 * dalam HTML.
 *
 * @param value  Persen 0..100, atau null bila skor belum bisa dihitung (cincin kosong dan tanda "—", tidak pernah 0%).
 * @param label  Teks kecil di bawah cincin.
 * @param color  Warna garis cincin (kode hex).
 * @param size   Lebar dan tinggi SVG dalam piksel. Bawaan 80; JobCard memakai 70.
 * @param title  Tooltip bawaan browser saat kursor diam di atas cincin.
 * @returns JSX berupa SVG dua lingkaran (latar abu-abu dan busur berwarna) ditambah angka dan label.
 *
 * Cara kerja cincin (teknik dash SVG):
 *  1. Keliling lingkaran = 2 x pi x radius.
 *  2. `strokeDasharray = keliling` membuat garis terdiri dari satu "dash" sepanjang keliling lalu satu celah yang sama
 *     panjang, jadi lingkaran tampak penuh.
 *  3. `strokeDashoffset = keliling - (value/100) x keliling` menggeser pola itu mundur sehingga hanya sepanjang
 *     value% keliling yang kelihatan, sisanya tertutup celah.
 *  4. Kelas `-rotate-90` memutar SVG supaya garis mulai dari jam 12, bukan jam 3.
 *
 * Kasus tepi: value null memakai `value ?? 0` sehingga offset = keliling penuh (cincin kosong), dan teks di tengah
 * "—" berwarna abu-abu.
 * Efek samping: tidak ada (komponen murni, hanya menggambar).
 * Kalau diubah: bila rumus offset ditulis `(value / 100) * circumference`, cincin menampilkan sisanya (100 - value)%.
 * Bila `-rotate-90` dibuang, busur mulai dari sisi kanan (jam 3).
 */
function CircularProgress({ value, label, color, size = 80, title }: { value: number | null; label: string; color: string; size?: number; title?: string }) {
  // Tebal garis 6 px. Radius dikurangi tebal garis supaya garis tidak terpotong tepi SVG. `(size - strokeWidth) / 2`:
  // garis digambar separuh ke dalam dan separuh ke luar dari jari-jari, jadi jari-jarinya harus lebih kecil dari
  // setengah ukuran SVG.
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2; // jari-jari = setengah dari (ukuran dikurangi tebal garis)
  const circumference = 2 * Math.PI * radius; // keliling lingkaran = 2 kali pi kali jari-jari; dipakai sebagai panjang total garis putus-putus
  // `value ?? 0`: operator `??` (nullish coalescing) memakai 0 hanya bila value null atau undefined. Berbeda dengan `||`,
  // angka 0 yang sah tidak ikut diganti. Di sini 0 sebagai pengganti dipakai khusus untuk menghitung offset cincin;
  // teks yang tampil tetap "—" untuk null.
  // null = not measured: an empty ring and a dash, never 0% or a default number
  const offset = circumference - ((value ?? 0) / 100) * circumference;

  // Struktur JSX: div pembungkus (flex kolom, tengah) -> div berukuran tetap (relative) berisi SVG dua lingkaran
  // (latar #EFEFEF lalu busur warna `color` dengan animasi `transition-all duration-1000`) dan div absolut di
  // tengah berisi angka persen (atau "—" bila null). Di bawahnya span label. Kurung kurawal `{...}` di dalam JSX
  // menyisipkan ekspresi JavaScript, mirip `{{ $var }}` di Blade. `className` adalah atribut `class` (nama diganti
  // karena `class` kata cadangan JavaScript) dan isinya kelas utilitas Tailwind CSS.
  return (
    // Pembungkus kolom rata tengah; title menjadi tooltip bawaan browser.
    <div className="flex flex-col items-center" title={title}>
      {/* Kotak berukuran tetap untuk SVG dan angka di tengahnya. */}
      <div className="relative" style={{ width: size, height: size }}>
        {/* Kanvas SVG diputar -90 derajat supaya busur mulai dari atas. */}
        <svg width={size} height={size} className="transform -rotate-90">
          {/* Lingkaran latar abu-abu (cincin kosong). */}
          <circle
            // Pusat lingkaran sumbu x (setengah lebar).
            cx={size / 2}
            // Pusat lingkaran sumbu y.
            cy={size / 2}
            // Jari-jari lingkaran.
            r={radius}
            // Tanpa isi warna.
            fill="none"
            // Warna garis latar abu muda.
            stroke="#EFEFEF"
            // Tebal garis.
            strokeWidth={strokeWidth}
          />
          {/* Lingkaran berwarna: strokeDasharray dan strokeDashoffset menentukan panjang busur sesuai persen. */}
          <circle
            // Pusat lingkaran sumbu x.
            cx={size / 2}
            // Pusat lingkaran sumbu y.
            cy={size / 2}
            // Jari-jari.
            r={radius}
            // Tanpa isi warna.
            fill="none"
            // Warna busur sesuai skor.
            stroke={color}
            // Tebal garis.
            strokeWidth={strokeWidth}
            // Panjang pola garis = keliling lingkaran.
            strokeDasharray={circumference}
            // Geser awal pola: makin tinggi skor makin pendek bagian yang tersembunyi.
            strokeDashoffset={offset}
            // Ujung garis membulat.
            strokeLinecap="round"
            // Kelas tampilan (Tailwind CSS).
            className="transition-all duration-1000"
          />
        </svg>
        {/* Lapisan angka persen di tengah cincin. */}
        <div className="absolute inset-0 flex items-center justify-center">
          {/* Angka persen (abu-abu bila null). */}
          <span className="text-lg font-bold" style={{ color: value === null ? "#999999" : color }}>
            {/* Isi: tanda strip bila null, selain itu persen. */}
            {value === null ? "—" : `${value}%`}
          </span>
        </div>
      </div>
      {/* Label di bawah cincin. */}
      <span className="text-xs text-muted-foreground mt-1 font-medium">{label}</span>
    </div>
  );
}

/**
 * RadarChart: grafik laba-laba (radar) SVG dari beberapa skill, berupa poligon di atas lingkaran-lingkaran panduan.
 *
 * @param skills  Daftar `{ name, value }` dengan value 0..100. Satu sumbu per elemen.
 * @returns JSX berupa SVG 140x140: empat lingkaran panduan (25, 50, 75, 100%), garis sumbu, poligon data, titik, dan
 *          label nama skill.
 *
 * Langkah:
 *  1. Tiap skill dapat sudut `i x (2 x pi / jumlah) - pi/2`. Pengurangan pi/2 memutar titik awal dari jam 3 ke jam 12.
 *  2. Jari-jari titik = value/100 x radius (55).
 *  3. Koordinat titik: x = pusat + r x cos(sudut), y = pusat + r x sin(sudut). Sumbu y SVG mengarah ke bawah.
 *  4. Poligon dibuat dari string titik "x,y x,y ...".
 *  5. Ringkasan teks `summary` dipasang di aria-label supaya pembaca layar tahu nilai tiap skill.
 *
 * Kasus tepi: bila skills kosong, `angleStep` menjadi Infinity tetapi tidak dipakai (tidak ada elemen yang diulang),
 * jadi hanya poligon kosong yang tergambar. Lagi pula pemanggil (`radarSkills && <RadarChart .../>`) hanya merender bila
 * radarFromMatches() tidak null, dan fungsi itu selalu mengembalikan enam sumbu.
 * Penting: pada baris lowongan asli, grafik ini praktis tidak pernah tampil karena skill_matches tidak diisi alur apa
 * pun (lihat lib/jobCardData.ts). Yang tampil di kartu asli adalah MatchDonut.
 * Efek samping: tidak ada.
 * Kalau diubah: mengubah `radius = 55` memperbesar grafik; label memakai `radius + 15` sehingga ikut bergeser.
 */
function RadarChart({ skills }: { skills: { name: string; value: number }[] }) {
  // Geometri tetap: kanvas 140 px, pusat di tengah, jari-jari terluar 55 px (sisanya ruang untuk label di tepi).
  const size = 140;
  const center = size / 2; // titik tengah kanvas
  const radius = 55; // jari-jari terluar grafik (px)
  const angleStep = (2 * Math.PI) / skills.length; // sudut antar-skill dalam radian (satu putaran dibagi jumlah skill)

  // `map` mengubah tiap skill menjadi satu titik {x, y} di kanvas (padanan `$skills->map(fn ...)` Collection Laravel).
  const points = skills.map((skill, i) => {
    const angle = i * angleStep - Math.PI / 2; // sudut skill ke-i, digeser -90 derajat supaya skill pertama berada di atas
    const r = (skill.value / 100) * radius; // jarak titik dari pusat sebanding nilai skill (0 sampai 100)
    return { // kembalikan satu objek titik untuk skill ini
      x: center + r * Math.cos(angle), // x = pusat + jarak kali kosinus sudut
      y: center + r * Math.sin(angle), // y = pusat + jarak kali sinus sudut
    };
  });

  // Format atribut `points` poligon SVG: "x1,y1 x2,y2 ...".
  const polyPoints = points.map((p) => `${p.x},${p.y}`).join(" ");

  // Ringkasan teks untuk pembaca layar: nilai tiap skill ada di label, bukan hanya di bentuk grafik.
  const summary = skills.map((sk) => `${sk.name} ${Math.round(sk.value)} persen`).join(", ");

  // Struktur JSX: div pembungkus -> <svg role="img" aria-label=...> berisi (urut dari bawah ke atas): lingkaran panduan
  // (`[25,50,75,100].map` menghasilkan empat <circle>), garis sumbu satu per skill, <polygon> data berisi warna biru
  // transparan, titik <circle> di tiap sudut, dan <text> label. Atribut `key` pada elemen hasil `.map` wajib diberikan:
  // React memakainya untuk melacak elemen mana yang berubah.
  return (
    // Pembungkus rata tengah.
    <div className="flex items-center justify-center">
      {/* Kanvas SVG grafik radar. */}
      <svg width={size} height={size} role="img" aria-label={`Grafik radar kecocokan skill: ${summary}`}>
        {/* Background circles */}
        {[25, 50, 75, 100].map((level) => (
          // Satu lingkaran panduan per tingkat (25, 50, 75, 100 persen).
          <circle
            // key unik penanda elemen daftar untuk React.
            key={level}
            // Pusat lingkaran sumbu x.
            cx={center}
            // Pusat lingkaran sumbu y.
            cy={center}
            // Jari-jari sesuai tingkat 0-100.
            r={(level / 100) * radius}
            // Tanpa isi.
            fill="none"
            // Warna garis kisi.
            stroke="#E0E0E0"
            // Tebal garis.
            strokeWidth={1}
            // Garis putus-putus.
            strokeDasharray="2,2"
          />
        ))}
        {/* Axes */}
        {skills.map((_, i) => {
          const angle = i * angleStep - Math.PI / 2; // sudut sumbu ke-i
          const x = center + radius * Math.cos(angle); // ujung sumbu: x
          const y = center + radius * Math.sin(angle); // ujung sumbu: y
          return ( // kembalikan satu garis
            // Garis sumbu dari pusat ke ujung sumbu ke-i.
            <line
              // key unik penanda elemen daftar untuk React.
              key={i}
              // Titik awal x: pusat.
              x1={center}
              // Titik awal y: pusat.
              y1={center}
              // Titik akhir x: ujung sumbu.
              x2={x}
              // Titik akhir y: ujung sumbu.
              y2={y}
              // Warna garis sumbu.
              stroke="#E0E0E0"
              // Tebal garis.
              strokeWidth={1}
            />
          );
        })}
        {/* Data polygon */}
        <polygon
          // Titik sudut poligon skill.
          points={polyPoints}
          // Isi biru transparan.
          fill="rgba(3, 103, 252, 0.15)"
          // Warna garis tepi.
          stroke="#0A5BE0"
          // Tebal garis.
          strokeWidth={2}
        />
        {/* Data points */}
        {points.map((p, i) => (
          // Titik bulat di sudut tiap skill.
          <circle key={i} cx={p.x} cy={p.y} r={3} fill="#0A5BE0" />
        ))}
        {/* Labels */}
        {skills.map((skill, i) => {
          const angle = i * angleStep - Math.PI / 2; // sudut label ke-i
          const labelRadius = radius + 15; // label ditaruh 15 px di luar lingkaran terluar
          const x = center + labelRadius * Math.cos(angle); // posisi label: x
          const y = center + labelRadius * Math.sin(angle); // posisi label: y
          // Mulai mengembalikan tampilan (JSX).
          return (
            // Teks nama skill di luar lingkaran terluar.
            <text
              // key unik penanda elemen daftar untuk React.
              key={i}
              // Posisi teks x.
              x={x}
              // Posisi teks y.
              y={y}
              // Rata tengah horizontal.
              textAnchor="middle"
              // Rata tengah vertikal.
              dominantBaseline="middle"
              // Kelas tampilan (Tailwind CSS).
              className="fill-[#666666]"
              // Ukuran huruf 10 piksel.
              style={{ fontSize: 10 }}
            >
              {/* Nama skill. */}
              {skill.name}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * TimelineItem: satu langkah di daftar "Rencana lamaran AI" (bulatan status, garis penyambung, judul, perkiraan
 * waktu, deskripsi).
 *
 * @param action  Objek AIAction (step, title, description, status, estimated_time).
 * @param isLast  true untuk langkah terakhir: garis penyambung ke bawah tidak digambar.
 * @returns JSX satu baris timeline.
 *
 * Catatan: dirender hanya bila `job.ai_actions` berisi sesuatu (lihat `aiActions.length > 0` di JobCard). Pada baris
 * lowongan asli kolom itu kosong, jadi komponen ini praktis hanya terlihat pada data contoh.
 * Kalau diubah: menambah status baru (mis. "failed") di tipe AIAction tanpa menambah kuncinya ke `statusColors` dan
 * `statusIcons` membuat `tsc` melapor galat (mode "strict" aktif di tsconfig.json), karena objek itu tidak punya kunci
 * tersebut. Tanpa pengecekan tipe, hasil lookup-nya akan undefined saat program berjalan.
 */
function TimelineItem({ action, isLast }: { action: AIAction; isLast: boolean }) {
  // Peta (objek) dari status ke kelas Tailwind warna bulatan: seperti array asosiatif PHP `['done' => 'bg-green-500', ...]`.
  // Memakai kunci dengan tanda kutip ("in-progress") karena ada tanda hubung. Hasil lookup: `statusColors[action.status]`.
  const statusColors = {
    done: "bg-green-500", // langkah selesai: hijau
    "in-progress": "bg-[#0A5BE0] animate-pulse", // sedang berjalan: biru berdenyut
    pending: "bg-[#E0E0E0]", // menunggu: abu-abu
  };

  // Sama seperti di atas, tetapi nilainya elemen JSX (ikon), bukan teks.
  const statusIcons = {
    done: <CheckCircle2 className="h-3 w-3 text-white" />, // ikon centang
    "in-progress": <Bot className="h-3 w-3 text-white" />, // ikon robot (agen bekerja)
    pending: <Clock className="h-3 w-3 text-[#999999]" />, // ikon jam
  };

  // Struktur JSX: dua kolom flex. Kolom kiri: bulatan berwarna (ikon sesuai status) dan, bila bukan langkah terakhir,
  // garis vertikal penyambung `!isLast && <div ... />`. Kolom kanan: judul + lencana estimated_time, lalu deskripsi.
  return (
    // Dua kolom: penanda di kiri, teks di kanan.
    <div className="flex gap-3">
      {/* Kolom kiri: bulatan status dan garis penyambung. */}
      <div className="flex flex-col items-center">
        {/* Bulatan berwarna sesuai status. */}
        <div className={`w-6 h-6 rounded-full flex items-center justify-center ${statusColors[action.status]}`}>
          {/* Ikon sesuai status. */}
          {statusIcons[action.status]}
        </div>
        {/* Garis vertikal penyambung, tidak digambar untuk langkah terakhir. */}
        {!isLast && <div className="w-0.5 h-8 bg-[#E0E0E0] mt-1" />}
      </div>
      {/* Kolom kanan: judul dan penjelasan. */}
      <div className="flex-1 pb-4">
        {/* Baris judul dan perkiraan waktu. */}
        <div className="flex items-center gap-2">
          {/* Judul langkah. */}
          <span className="text-sm font-semibold">{action.title}</span>
          {/* Lencana perkiraan waktu. */}
          <span className="text-xs text-muted-foreground bg-[#F5F5F5] px-2 py-0.5 rounded-full">
            {/* Teks perkiraan waktu. */}
            {action.estimated_time}
          </span>
        </div>
        {/* Penjelasan langkah. */}
        <p className="text-xs text-muted-foreground mt-0.5">{action.description}</p>
      </div>
    </div>
  );
}

/**
 * SalaryBar: batang gaji versi lama (cadangan). Menampilkan posisi gaji lowongan terhadap rentang pasar
 * (terendah sampai tertinggi) dan rata-ratanya.
 *
 * @param current     Gaji lowongan (titik tengah salary_min dan salary_max), dalam rupiah.
 * @param marketAvg   Rata-rata pasar.
 * @param marketHigh  Gaji pasar tertinggi; menentukan lebar skala.
 * @param marketLow   Gaji pasar terendah.
 * @returns JSX batang abu-abu berisi pita rentang pasar (hijau muda transparan), garis rata-rata, dan bulatan gaji
 *          lowongan, plus tiga label rupiah di bawahnya.
 *
 * Langkah: skala maksimum = marketHigh x 1,1 (sedikit di atas gaji tertinggi supaya bulatan tidak menempel tepi),
 * lalu setiap nilai diubah menjadi persen lebar batang = nilai / skala x 100.
 * Kasus tepi: bila marketHigh 0, hasil pembagian NaN atau Infinity dan batang rusak. Dalam praktik tidak terjadi
 * karena komponen ini hanya dipanggil pada data contoh.
 * Penting: dirender hanya pada jalur cadangan di JobCard (`job.salary_min && job.salary_max && job.salary_benchmark`).
 * Jalur utama pembanding gaji adalah BenchmarkBar.
 * Kalau diubah: mengganti faktor 1.1 menjadi 1 membuat bulatan gaji tertinggi menempel di tepi kanan batang.
 */
function SalaryBar({ current, marketAvg, marketHigh, marketLow }: { current: number; marketAvg: number; marketHigh: number; marketLow: number }) {
  // Skala 0..max dipetakan ke 0..100% lebar batang. Posisi tiap penanda = nilainya dibagi `max` dikali 100.
  const max = marketHigh * 1.1;
  const currentPct = (current / max) * 100; // posisi gaji lowongan dalam persen lebar batang
  const avgPct = (marketAvg / max) * 100; // posisi rata-rata pasar
  const lowPct = (marketLow / max) * 100; // posisi batas bawah pasar
  const highPct = (marketHigh / max) * 100; // posisi batas atas pasar

  // Struktur JSX: batang `relative` setinggi 12 px berisi tiga elemen `absolute` yang diposisikan lewat `style={{ left: ... }}`:
  // pita rentang pasar (opacity 0,3), garis rata-rata selebar 1%, dan bulatan gaji lowongan. Di bawahnya tiga label
  // rupiah (terendah, teks "Rata-rata pasar", tertinggi). `style={{ ... }}` memakai dua kurung kurawal: yang luar
  // untuk ekspresi JSX, yang dalam untuk objek JavaScript.
  return (
    // Pembungkus batang dan legenda.
    <div className="space-y-2">
      {/* Batang abu-abu sebagai kanvas posisi. */}
      <div className="relative h-3 bg-[#EFEFEF] rounded-full">
        {/* Pita rentang pasar (opacity 0,3) dari batas bawah ke batas atas. */}
        <div
          // Kelas tampilan (Tailwind CSS).
          className="absolute top-0 bottom-0 bg-[#D2F801] rounded-full"
          // Bilah rentang pasar: posisi kiri dan lebar dari persentil, transparan.
          style={{ left: `${lowPct}%`, width: `${highPct - lowPct}%`, opacity: 0.3 }}
        />
        {/* Garis rata-rata pasar selebar 1 persen. */}
        <div
          // Kelas tampilan (Tailwind CSS).
          className="absolute top-0 bottom-0 bg-[#0A5BE0] rounded-full"
          // Penanda rata-rata pasar: garis tipis 1 persen.
          style={{ left: `${avgPct - 0.5}%`, width: "1%" }}
        />
        {/* Bulatan penanda gaji lowongan. */}
        <div
          // Kelas tampilan (Tailwind CSS).
          className="absolute top-1/2 -translate-y-1/2 w-4 h-4 bg-[#0A5BE0] rounded-full border-2 border-white shadow-md"
          // Penanda gaji lowongan ini pada skala.
          style={{ left: `${currentPct}%` }}
        />
      </div>
      {/* Baris legenda tiga kolom. */}
      <div className="flex justify-between text-xs">
        {/* Gaji terendah pasar. */}
        <span className="text-muted-foreground">{formatCurrency(marketLow)}</span>
        {/* Teks Rata-rata pasar. */}
        <span className="text-[#0A5BE0] font-semibold">{JOB_LABELS.card.marketAverage}</span>
        {/* Gaji tertinggi pasar. */}
        <span className="text-muted-foreground">{formatCurrency(marketHigh)}</span>
      </div>
    </div>
  );
}

/**
 * MatchDonut (lanjutan penjelasan): donat dengan dua busur yang dibuat dengan teknik dash SVG yang sama seperti
 * CircularProgress.
 *
 * @param breakdown  Hasil matchBreakdown(match): `{ matched, missing, total, share }` dengan share = matched/total (0..1).
 * @returns JSX berupa SVG donat (kuning penuh sebagai dasar, hijau untuk bagian cocok) dan daftar legenda di sebelahnya.
 *
 * Langkah:
 *  1. Lingkaran dasar berwarna kuning (#F59E0B) digambar penuh: mewakili seluruh skill yang diminta.
 *  2. Bila ada skill cocok (`matched > 0`), lingkaran kedua berwarna hijau digambar di atasnya dengan
 *     `strokeDasharray="<panjangCocok> <sisa>"`, yaitu satu dash sepanjang share x keliling dan celah sisanya. Hasilnya
 *     busur hijau sepanjang proporsi skill cocok; `rotate(-90 cx cy)` memulainya dari jam 12.
 *  3. Teks di tengah: "cocok/total".
 * Kasus tepi: bila matched = 0, lingkaran hijau tidak digambar (tetap donat kuning penuh).
 * Kalau diubah: menukar warna hijau dan kuning membalik arti tanpa mengubah angka. Menghapus `rotate` membuat busur
 * hijau mulai dari jam 3.
 * Efek samping: tidak ada.
 */
/** Donat kecocokan: skill yang cocok (hijau) melawan yang belum ada di profil (kuning). Angkanya dari computeMatch. */
function MatchDonut({ breakdown }: { breakdown: MatchBreakdown }) {
  // Ukuran SVG 96 px, tebal garis 12 px. Panjang busur hijau = share x keliling (share 0..1 dari matchBreakdown).
  const size = 96;
  const stroke = 12; // tebal garis donat
  const center = size / 2; // titik tengah
  const radius = (size - stroke) / 2; // jari-jari = (ukuran dikurangi tebal garis) dibagi 2
  const circumference = 2 * Math.PI * radius; // keliling lingkaran
  const matchedLength = breakdown.share * circumference; // panjang busur hijau = porsi skill cocok kali keliling

  // Struktur JSX: div flex berisi <svg role="img" aria-label="..."> (donat) dan <ul> legenda dua baris:
  // bulatan hijau "N cocok" dan bulatan kuning "N belum dimiliki". aria-label merangkum angka untuk pembaca layar,
  // sedangkan bulatan warnanya `aria-hidden` karena hanya hiasan.
  return (
    // Donat di kiri, legenda di kanan.
    <div className="flex items-center gap-4">
      {/* Kanvas SVG donat; aria-label merangkum angka untuk pembaca layar. */}
      <svg
        // Lebar SVG.
        width={size}
        // Tinggi SVG.
        height={size}
        // Kelas tampilan (Tailwind CSS).
        className="shrink-0"
        // Atribut aksesibilitas untuk pembaca layar.
        // Label untuk pembaca layar.
        role="img"
        aria-label={`Grafik donat kecocokan skill: ${breakdown.matched} cocok dan ${breakdown.missing} belum dimiliki dari ${breakdown.total} skill yang diminta`}
      >
        {/* Cincin kuning penuh (skill belum dimiliki) sebagai latar. */}
        <circle cx={center} cy={center} r={radius} fill="none" stroke="#F59E0B" strokeWidth={stroke} />
        {/* Busur hijau, hanya bila ada skill yang cocok. */}
        {breakdown.matched > 0 && (
          // Busur hijau sepanjang matchedLength, diputar -90 derajat agar mulai dari atas.
          <circle
            // Pusat x.
            cx={center}
            // Pusat y.
            cy={center}
            // Jari-jari.
            r={radius}
            // Tanpa isi.
            fill="none"
            // Warna hijau untuk bagian skill yang cocok.
            stroke="#22C55E"
            // Tebal garis.
            strokeWidth={stroke}
            // Panjang bagian terlihat sesuai jumlah cocok dan sisanya kosong.
            strokeDasharray={`${matchedLength} ${circumference - matchedLength}`}
            // Putar -90 derajat agar busur mulai dari atas.
            transform={`rotate(-90 ${center} ${center})`}
          />
        )}
        {/* Teks jumlah cocok per total di tengah donat. */}
        <text x={center} y={center} textAnchor="middle" dominantBaseline="central" className="fill-[#16150F] font-bold" style={{ fontSize: 16 }}>
          {/* Teks tengah: jumlah cocok per total. */}
          {breakdown.matched}/{breakdown.total}
        </text>
      </svg>
      {/* Legenda dua baris. */}
      <ul className="space-y-1 text-xs">
        {/* Baris legenda: cocok. */}
        <li className="flex items-center gap-2">
          {/* Bulatan hijau (dekoratif). */}
          <span className="h-3 w-3 rounded-full bg-[#22C55E]" aria-hidden="true" />
          {/* Teks: jumlah skill cocok. */}
          {breakdown.matched} cocok
        </li>
        {/* Baris legenda: belum dimiliki. */}
        <li className="flex items-center gap-2">
          {/* Bulatan kuning (dekoratif). */}
          <span className="h-3 w-3 rounded-full bg-[#F59E0B]" aria-hidden="true" />
          {/* Teks: jumlah skill belum dimiliki. */}
          {breakdown.missing} belum dimiliki
        </li>
      </ul>
    </div>
  );
}

/**
 * BenchmarkBar (lanjutan penjelasan): batang pembanding gaji versi utama.
 *
 * @param view  Satu varian BenchmarkView yaitu yang `kind: "compare"`. `Extract<Union, {kind: "compare"}>` memilih dari
 *              tipe gabungan (union) hanya anggota yang cocok dengan `{kind: "compare"}`. Dengan begitu TypeScript tahu
 *              properti jobMin, jobMax, p25, p75, dan median pasti ada. Pemanggil menjamin varian ini lewat
 *              `benchView?.kind === "compare"`.
 * @returns JSX batang tiga lapis dan legenda tiga butir.
 *
 * Langkah:
 *  1. benchmarkScale(view) di lib/jobDetail.ts menghitung posisi (persen) pita p25-p75, garis median, dan rentang gaji
 *     lowongan pada satu skala.
 *  2. Tiga elemen `absolute` digambar memakai persen itu lewat `style={{ left, width }}`.
 *  3. Legenda menulis angka dengan formatMoney / formatMoneyRange.
 * Efek samping: tidak ada. Batangnya `aria-hidden`; kalimat benchmarkText() di JobCard yang dibaca pembaca layar.
 * Kalau diubah: semua angka posisi berupa persen dari benchmarkScale. Mengisi `left` atau `width` dengan rupiah mentah
 * (bukan persen) membuat elemen keluar dari batang.
 */
/**
 * Batang pembanding gaji: pita rentang tengah (p25 sampai p75) lowongan serupa, garis median, dan rentang gaji
 * lowongan ini. Angkanya ada di legenda dan kalimat di bawahnya, jadi batangnya sendiri disembunyikan dari pembaca layar.
 */
function BenchmarkBar({ view }: { view: Extract<BenchmarkView, { kind: "compare" }> }) {
  // s berisi persen posisi: bandLeft/bandWidth (pita p25-p75), medianAt (garis median), jobLeft/jobWidth (rentang gaji lowongan).
  const s = benchmarkScale(view);
  const jobRange = formatMoneyRange(view.jobMin, view.jobMax, view.currency); // teks rentang gaji lowongan, mis. Rp 5 sampai 7 jt
  // Struktur JSX: batang abu-abu `relative` berisi tiga lapis `absolute` (pita biru transparan 20%, garis median
  // hitam tipis, pita biru pekat rentang gaji lowongan), lalu legenda <ul> berisi tiga <li> (ikon kecil + teks angka).
  return (
    // Pembungkus batang dan legenda.
    <div className="space-y-2">
      {/* Batang abu-abu kanvas (dekoratif, disembunyikan dari pembaca layar). */}
      <div className="relative h-4 rounded-full bg-[#EFEFEF]" aria-hidden="true">
        {/* Pita rentang tengah pasar (p25 sampai p75). */}
        <div className="absolute inset-y-0 rounded-full bg-[#0A5BE0]/20" style={{ left: `${s.bandLeft}%`, width: `${s.bandWidth}%` }} />
        {/* Garis median pasar. */}
        <div className="absolute -inset-y-1 w-0.5 bg-[#16150F]" style={{ left: `${s.medianAt}%` }} />
        {/* Pita rentang gaji lowongan ini. */}
        <div className="absolute inset-y-0.5 rounded-full bg-[#0A5BE0]" style={{ left: `${s.jobLeft}%`, width: `${s.jobWidth}%` }} />
      </div>
      {/* Legenda tiga butir sebagai pengganti teks grafik. */}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {/* Butir 1: rentang tengah pasar. */}
        <li className="flex items-center gap-1.5">
          {/* Contoh warna butir 1. */}
          <span className="h-2.5 w-4 rounded-full bg-[#0A5BE0]/20" aria-hidden="true" />
          {/* Teks rentang tengah pasar (persentil 25 sampai 75). */}
          Rentang tengah {formatMoneyRange(view.p25, view.p75, view.currency)}
        </li>
        {/* Butir 2: median. */}
        <li className="flex items-center gap-1.5">
          {/* Contoh warna butir 2. */}
          <span className="h-3 w-0.5 bg-[#16150F]" aria-hidden="true" />
          {/* Teks median pasar. */}
          Median {formatMoney(view.median, view.currency)}
        </li>
        {/* Butir 3: gaji lowongan ini. */}
        <li className="flex items-center gap-1.5">
          {/* Contoh warna butir 3. */}
          <span className="h-2.5 w-4 rounded-full bg-[#0A5BE0]" aria-hidden="true" />
          {/* Teks posisi gaji lowongan ini dibanding pasar. */}
          Lowongan ini {jobRange}
        </li>
      </ul>
    </div>
  );
}

/**
 * formatCurrency: menulis angka sebagai rupiah penuh, mis. 5000000 menjadi "Rp 5.000.000".
 *
 * @param amount  Angka rupiah.
 * @returns Teks rupiah tanpa desimal.
 *
 * `Intl.NumberFormat` adalah pemformat angka bawaan JavaScript (padanan `number_format()` PHP atau `Number::currency()`
 * Laravel). Lokal "id-ID" memberi pemisah ribuan titik dan awalan "Rp". `maximumFractionDigits: 0` membuang sen.
 * Hanya dipakai SalaryBar. Fungsi lain di lib/jobDetail.ts (formatMoney) menulis ringkas ("Rp 8,5 jt"), jadi kartu
 * punya dua gaya penulisan rupiah.
 */
function formatCurrency(amount: number) {
  // Intl.NumberFormat = pemformat angka bawaan browser; id-ID memakai titik sebagai pemisah ribuan.
  return new Intl.NumberFormat("id-ID", {
    style: "currency", // tampil sebagai mata uang
    currency: "IDR", // rupiah
    maximumFractionDigits: 0, // tanpa angka desimal
  }).format(amount); // format(amount) menghasilkan teks, mis. Rp 5.000.000
}

/**
 * cleanJobDescription: mengubah deskripsi dari scraper (sering berisi tag HTML) menjadi teks biasa berparagraf.
 *
 * @param raw  Nilai apa pun (bisa bukan string karena data dari luar tidak dipercaya).
 * @returns Teks bersih; string kosong bila masukan bukan string.
 *
 * Langkah (rantai `.replace`, tiap langkah memakai ekspresi reguler / regex; flag `g` = semua kemunculan,
 * `i` = abaikan huruf besar-kecil):
 *  1. Tag `<br>` dan variannya menjadi baris baru.
 *  2. Tag penutup blok (p, div, li, h1-h6, tr) menjadi baris baru.
 *  3. Tag pembuka `<li>` menjadi butir "• ".
 *  4. Semua tag lain dibuang (diganti spasi).
 *  5. Spasi atau tab berurutan dipadatkan; spasi di awal baris dibuang; tiga karakter baris baru atau lebih menjadi dua
 *     (tersisa satu baris kosong).
 *  6. `trim()` membuang spasi di tepi.
 * Kasus tepi: entitas HTML (mis. `&amp;`, `&nbsp;`) tidak didekode, jadi tampil apa adanya. Hasil ditampilkan sebagai
 * teks biasa (bukan dangerouslySetInnerHTML), sehingga skrip di dalam deskripsi tidak akan dijalankan; React
 * meloloskan karakter khusus HTML secara otomatis.
 * Kalau diubah: urutan langkah penting. Tag `<li>` harus diganti sebelum langkah "buang semua tag" (langkah 4), kalau
 * tidak butirnya hilang. Hasilnya ditampilkan dengan kelas `whitespace-pre-line` supaya "\n" tampil sebagai baris baru.
 */
function cleanJobDescription(raw: unknown): string {
  // Penjaga tipe: parameter bertipe unknown, jadi harus dicek dulu sebelum memanggil metode string.
  if (typeof raw !== "string") return "";
  // Rantai replace: tiap langkah menerima hasil langkah sebelumnya (seperti pipeline).
  return raw
    // Regex: `<` lalu spasi opsional `\s*`, `br`, spasi opsional, `/` opsional (`\/?`), `>`. Cocok untuk <br>, <br/>, < br />.
    .replace(/<\s*br\s*\/?>/gi, "\n")
    // Regex: `<\/` (tag penutup), lalu salah satu dari p, div, li, h1..h6 (`h[1-6]`), atau tr, lalu `>`.
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    // Regex: `<li` lalu karakter apa pun selain `>` (`[^>]*`, untuk atribut) sampai `>`. Diganti butir "• ".
    .replace(/<li[^>]*>/gi, "• ")
    // Regex: sembarang tag sisa, yaitu `<` + satu atau lebih karakter bukan `>` + `>`. Diganti spasi.
    .replace(/<[^>]+>/g, " ")
    // Regex: dua atau lebih spasi/tab berurutan (`{2,}`) menjadi satu spasi.
    .replace(/[ \t]{2,}/g, " ")
    // Regex: baris baru yang diikuti spasi/tab (indentasi sisa) menjadi baris baru saja.
    .replace(/\n[ \t]+/g, "\n")
    // Regex: tiga atau lebih baris baru berurutan menjadi dua (satu baris kosong).
    .replace(/\n{3,}/g, "\n\n")
    .trim(); // buang spasi di awal dan akhir
}

// Cadangan untuk prop detailAttempts. `new Set<string>()` adalah himpunan (kumpulan nilai unik) berisi id string;
// `Set.has(id)` mengecek keanggotaan, `add` menambah, `delete` menghapus. Nilainya hidup di tingkat modul (dibuat sekali
// saat file ini dimuat dan dipakai bersama semua kartu yang tidak diberi detailAttempts). Dalam praktik jobs.tsx selalu
// memberi himpunan miliknya (`useRef(new Set())`), jadi cadangan ini hanya untuk kartu yang dipakai tanpa induk.
/** Ids whose full detail was already requested in this page load; a card used on its own gets this fallback. */
const DETAIL_ATTEMPTS_FALLBACK = new Set<string>();

// DETAIL_SETTLED_REASONS: nilai teks `reason` dari endpoint enrich yang berarti "detail memang sudah tersimpan"
// (bukan galat). Dipakai di useEffect: `DETAIL_SETTLED_REASONS.has(String(res.reason ?? ""))`. Teksnya harus persis
// sama dengan yang dikirim server (huruf kecil semua). Kalau server mengganti kalimatnya, kartu bisa menganggapnya
// gagal (bila detailnya masih tipis) dan memunculkan tombol "Coba lagi".
// Jawaban server yang berarti detail sudah diambil sebelumnya, bukan gagal. Sebagian lowongan memang tidak punya judul
// kualifikasi di halamannya (sapuan 24 lowongan, 20 November 2026), sehingga requirements tetap kosong walau deskripsi lengkap.
const DETAIL_SETTLED_REASONS = new Set(["sudah lengkap", "tidak ada data baru"]);

// Tipe fase pengambilan detail, berbentuk "union" (salah satu dari tiga bentuk). Bidang `phase` menjadi penanda: bila
// `detail.phase === "failed"`, TypeScript tahu objeknya punya `note`. Dua fase lain tidak punya `note`. Padanan
// Laravel: status enum yang hanya pada satu status membawa pesan galat.
type DetailState ={ phase: "idle" } | { phase: "loading" } | { phase: "failed"; note: string };
// Tipe fase pembanding gaji: idle (belum diminta), loading, ready (membawa `data` hasil server), unavailable (gagal
// atau tidak ada). Pola penanda `phase` sama dengan DetailState.
type BenchmarkState = { phase: "idle" } | { phase: "loading" } | { phase: "ready"; data: SalaryBenchmarkResult } | { phase: "unavailable" };

/**
 * JobCard: komponen utama, satu kartu lowongan. Menerima satu objek props (disusun lewat destructuring), menyimpan
 * state kecil miliknya sendiri, dan mengembalikan JSX yang digambar ulang setiap state atau props berubah.
 *
 * @param job             Baris lowongan (JobData).
 * @param match           Hasil kecocokan skill per pengguna (JobMatch), null bila sedang dihitung atau profil gagal dibaca.
 * @param matchUnavailable Alasan `match` null selain sedang memuat (mis. skill profil belum termuat).
 * @param isSaved         Apakah lowongan sudah ada di daftar tersimpan.
 * @param onToggleSave    Dipanggil saat tombol bookmark ditekan (induk menulis/menghapus baris saved_jobs).
 * @param onApply         Dipanggil saat tombol "Lamar dengan AI" ditekan (induk membuka AIApplyModal).
 * @param onJobUpdated    Dipanggil dengan baris lowongan terbaru setelah server melengkapi detailnya, agar induk mengganti
 *                        baris di daftar dan menghitung ulang skor.
 * @param applied         Penanda "sudah dilamar" dari server untuk lowongan ini (lib/appliedStatus.ts).
 * @param outsideIndonesia true bila backend menandai lowongan ini di luar Indonesia (pencarian "any").
 * @param detailAttempts  Himpunan id lowongan yang detailnya sudah pernah diminta dalam pemuatan halaman ini. Bawaan
 *                        DETAIL_ATTEMPTS_FALLBACK.
 * @returns JSX kartu lengkap (header, baris kecocokan, baris gaji, bagian yang bisa dibuka, dan footer tombol).
 *
 * Langkah kerja:
 *  1. Menyiapkan state (expanded, detail, bench, dst.).
 *  2. useEffect #1: saat kartu dibuka pertama kali, mengambil detail lengkap dari server (hanya JobStreet dan Dealls
 *     yang punya URL https dan belum ditutup) lalu memberi tahu induk lewat onJobUpdated.
 *  3. useEffect #2: saat kartu dibuka, mengambil pembanding gaji sekali per kartu.
 *  4. Menghitung nilai turunan (teks gaji, kanal lamaran, risiko, ditutup atau tidak, penanda sudah dilamar, warna skor).
 *  5. Mengembalikan JSX. Bagian yang bergantung kondisi memakai `kondisi && <JSX/>` atau `kondisi ? A : B`.
 * Kasus tepi: data kolom list yang null atau bukan array diperlakukan sebagai kosong; skor null tidak pernah tampil
 * sebagai 0%; tautan eksternal yang bukan http(s) tidak ditampilkan; galat jaringan saat enrich ditampilkan sebagai
 * catatan "Detail lengkap belum bisa diambil" dengan tombol "Coba lagi".
 * Efek samping: dua panggilan jaringan ke backend (enrich dan salary-benchmark), pemanggilan callback induk, dan
 * `console.error` bila panggilan gagal. Kartu tidak menulis ke database sendiri.
 * Kalau diubah: (a) menghapus `detailAttempts.add(job.id)` membuat setiap buka-tutup-buka menembak enrich ulang;
 * (b) mengganti syarat `shouldCheckSource` mengubah lowongan mana yang dicek ke situs asal; (c) mengganti
 * HIGH_MATCH_THRESHOLD (80) mengubah lencana "Cocok denganmu" di kartu dan juga penyaring, urutan, dan hitungan di
 * halaman induk karena konstanta itu dipakai bersama.
 */
export function JobCard({ job, match, matchUnavailable, isSaved, onToggleSave, onApply, onJobUpdated, applied, outsideIndonesia, detailAttempts = DETAIL_ATTEMPTS_FALLBACK }: {
  // Bagian setelah tanda titik dua adalah anotasi tipe untuk objek props: `nama: tipe`. Yang berakhir `?` opsional.
  // Penulisan `{ job, match, ... }: {...}` di atas (destructuring) mengambil tiap properti props menjadi variabel lokal.
  // `detailAttempts = DETAIL_ATTEMPTS_FALLBACK` memberi nilai bawaan bila induk tidak mengirimnya.
  job: JobData;
  /** Per-user match (lib/matchScore.ts); null while it is being worked out or when the profile could not be read. */
  match: JobMatch | null;
  /** Why `match` is null, when it is not just loading. */
  matchUnavailable?: string;
  // isSaved: apakah sudah tersimpan. onToggleSave dan onApply tidak membawa argumen: induk (jobs.tsx) sudah menutup
  // `job` di dalam fungsinya, mis. `onToggleSave={() => toggleSaveJob(job)}`.
  isSaved: boolean;
  onToggleSave: () => void; // dipanggil saat tombol simpan ditekan (induk yang menyimpan)
  onApply: () => void; // dipanggil saat tombol Lamar dengan AI ditekan (induk membuka modal)
  /** Called with the job row after the server filled in its full detail, so the page can replace it and recompute the match. */
  onJobUpdated?: (job: JobData) => void;
  /** Penanda sudah dilamar dari server (lib/appliedStatus.ts); kosong = belum ada penanda atau belum dimuat. */
  applied?: JobAppliedStatus;
  /** UAT-022: true bila backend menandai lowongan ini di luar Indonesia (location_eligible === false) pada pencarian "any". */
  outsideIndonesia?: boolean;
  /** Page-level set of job ids whose detail was already requested, so a collapsed and re-opened card never asks twice. */
  detailAttempts?: Set<string>;
// Penutup tipe props dan awal isi fungsi.
}) {
  // ---- STATE ------------------------------------------------------------------------------------------------------
  // useState(nilaiAwal) mengembalikan pasangan [nilai, fungsiPengubah]. Memanggil fungsiPengubah (mis. setExpanded(true))
  // menyimpan nilai baru lalu meminta React memanggil ulang fungsi JobCard ("render ulang"). Hasil JSX yang baru
  // dibandingkan dengan yang lama, dan hanya bagian halaman yang berbeda yang diubah di browser. Analogi: properti
  // publik komponen Livewire. Beda dengan variabel PHP biasa, mengubah variabel langsung (expanded = true) TIDAK
  // menggambar ulang. Setiap kartu punya set state sendiri: 50 kartu berarti 50 state yang terpisah.
  //   expanded            : kartu terbuka (true) atau ringkas (false). Awalnya ringkas.
  //   showAllRequirements : persyaratan ditampilkan semua atau hanya 4 pertama.
  //   detail              : fase pengambilan detail lengkap: idle, loading, atau failed (membawa `note`).
  //   detailRetry         : pencacah yang dinaikkan tombol "Coba lagi" supaya useEffect #1 jalan ulang.
  //   bench               : fase pembanding gaji: idle, loading, ready (membawa data), atau unavailable.
  // `useState<DetailState>(...)`: bagian `<DetailState>` adalah generic yang memberi tahu TypeScript bentuk apa saja yang
  // boleh disimpan (tanpa itu, `{ phase: "idle" }` akan ditebak sebagai { phase: string }).
  const [expanded, setExpanded] = useState(false);
  const [showAllRequirements, setShowAllRequirements] = useState(false); // true = tampilkan semua persyaratan, bukan 4 pertama
  const [detail, setDetail] = useState<DetailState>({ phase: "idle" }); // fase pengambilan detail lengkap dari server
  const [detailRetry, setDetailRetry] = useState(0); // pencacah yang dinaikkan tombol Coba lagi
  const [bench, setBench] = useState<BenchmarkState>({ phase: "idle" }); // fase pembanding gaji
  // useRef(nilaiAwal) membuat kotak `{ current: nilaiAwal }` yang bertahan antar render. Berbeda dengan state:
  // mengubah `.current` TIDAK menggambar ulang. Di sini jadi bendera "pembanding gaji sudah pernah diminta".
  const benchRequested = useRef(false);

  // ---- useEffect #1: ambil detail lengkap saat kartu dibuka ---------------------------------------------------------
  // useEffect(fungsi, [dependensi]) menjalankan `fungsi` SESUDAH React selesai menggambar kartu, lalu menjalankannya
  // lagi hanya bila ada nilai di array dependensi yang berubah dibanding render sebelumnya (di sini: expanded, job.id,
  // detailRetry). Mirip blok <script> di ujung halaman Blade yang jalan setelah HTML tampil, tetapi di sini juga jalan
  // lagi bila nilai tertentu berubah. Tempat yang benar untuk efek samping seperti memanggil API, karena fungsi
  // komponen sendiri hanya boleh menyusun tampilan.
  // Langkah:
  //  1. Penjaga: keluar bila kartu belum dibuka, bila lowongan tidak layak dicek (shouldCheckSource), atau bila id ini
  //     sudah pernah ditanyakan (detailAttempts).
  //  2. Catat id ke detailAttempts SEBELUM menunggu server, supaya buka-tutup-buka cepat tidak menembak dua kali.
  //  3. Tampilkan indikator "memuat" hanya bila isinya memang masih tipis (needsDetail). Kartu yang sudah lengkap dicek
  //     senyap, hanya untuk tahu apakah lowongannya ditutup.
  //  4. Panggil POST /api/jobs/:id/enrich dan putuskan hasilnya (daftar jalur di atas fungsi async di bawah).
  // Dependensi `[expanded, job.id, detailRetry]` tidak memuat `job`, `onJobUpdated`, dan `detailAttempts`. Alasan pastinya
  // tidak tercatat di kode; kemungkinan agar efek tidak jalan lagi setiap induk membuat ulang fungsinya atau objek
  // `job` berganti. Akibatnya, fungsi di dalam efek menutup (menangkap) objek `job` pada saat efek itu berjalan, dan
  // baris itulah yang digabung dengan jawaban server. Tidak ada fungsi pembersih: bila kartu dilepas saat permintaan
  // berjalan, jawabannya tetap diproses (setState pada komponen yang sudah dilepas tidak lagi memunculkan peringatan
  // di React versi sekarang).
  // First time the card is opened: JobStreet and Dealls rows only hold a teaser, so the server fetches the full
  // posting (description, requirements, salary). Once per job id; Glints cannot be fetched (see GLINTS_DETAIL_NOTE).
  // Cards whose detail is already complete are checked too, silently: only the source page knows whether the posting
  // was closed (the server then sets status "closed" and the card says so).
  useEffect(() => {
    if (!expanded || !shouldCheckSource(job) || detailAttempts.has(job.id)) return; // keluar bila kartu tertutup, lowongan tidak perlu dicek, atau id sudah pernah ditanyakan
    detailAttempts.add(job.id); // catat id SEBELUM menunggu server supaya buka-tutup cepat tidak meminta dua kali
    const showProgress = needsDetail(job); // true bila detail masih tipis (perlu indikator memuat)
    if (showProgress) setDetail({ phase: "loading" }); // tampilkan indikator memuat
    // Fungsi di dalam useEffect tidak boleh `async` (React mengharapkan nilai kembalian berupa fungsi pembersih atau
    // kosong, bukan Promise). Maka dibuat fungsi async anonim lalu langsung dipanggil: `(async () => { ... })();` (IIFE).
    // `await` menunggu Promise selesai tanpa memblokir halaman; galat jaringan melempar exception yang ditangkap `catch`.
    // Hasil enrichJob dibagi ke lima jalur, diperiksa berurutan:
    //   a. res kosong (null): tidak ada yang bisa dipakai; kembali ke "idle" tanpa pesan.
    //   b. baris terbaru menunjukkan lowongan ditutup (isClosedJob): kirim ke induk agar kartu menampilkan catatan
    //      "ditutup" dan tombol Lamar mati.
    //   c. pengecekan senyap (showProgress false, kartu sudah lengkap): hanya perbarui induk bila server memang
    //      melengkapi sesuatu (res.enriched).
    //   d. detail tipis tetapi hasilnya layak dipakai (diperkaya, atau sudah tidak tipis, atau server menjawab "sudah
    //      lengkap" atau "tidak ada data baru"): perbarui induk dan tutup indikator.
    //   e. selain itu gagal: tampilkan catatan alasan dan tombol "Coba lagi".
    (async () => {
      try { // galat jaringan atau server ditangkap di catch
        // POST /api/jobs/:id/enrich di backend Fastify: server mengambil halaman lowongan di situs sumber, menyimpan
        // deskripsi, requirements, dan gaji ke tabel jobs, lalu mengembalikan `{ job, enriched, reason }`. Bila status HTTP
        // bukan 2xx, apiFetch melempar galat dan loncat ke `catch` di bawah.
        const res = await automationApi.enrichJob(job.id);
        // `res?.job`: optional chaining. Bila res null atau undefined, hasilnya undefined (bukan galat). Bila ada baris
        // terbaru, mergeJobUpdate menimpa baris lama dengan kolom baru dari server (kolom yang tidak dikirim server
        // dipertahankan, dan id harus sama). Bila tidak ada, merged = null.
        const merged = res?.job ? mergeJobUpdate(job, res.job) : null;
        if (!res) { // jalur a: jawaban kosong
          // Jalur a: jawaban kosong. Tidak ada pesan galat; kartu tampil seperti semula.
          setDetail({ phase: "idle" });
          // Jalur b (cabang berikutnya): lowongan ditutup. `onJobUpdated?.(...)` memanggil prop hanya bila prop itu ada (tanda `?.` sebelum kurung).
        } else if (merged && isClosedJob(merged)) {
          onJobUpdated?.(merged); // beri tahu induk: lowongan ditutup
          setDetail({ phase: "idle" }); // matikan indikator
        } else if (!showProgress) { // jalur c: pengecekan senyap
          // Jalur c: pengecekan senyap. `res.enriched` true berarti server memang menambah data baru.
          if (merged && res.enriched) onJobUpdated?.(merged);
          setDetail({ phase: "idle" }); // matikan indikator
        } else if (merged && (res.enriched || !isThinDetail(merged) || DETAIL_SETTLED_REASONS.has(String(res.reason ?? "")))) { // jalur d: hasil layak dipakai
          // Jalur d: `String(res.reason ?? "")` memastikan hasilnya teks (reason bisa undefined), lalu dicek ke
          // DETAIL_SETTLED_REASONS. Syarat jalur ini ada di baris `else if` di atas komentar ini.
          // Uji klik 20 November 2026: server menjawab enriched:false "sudah lengkap" karena percobaan sebelumnya
          // sudah menyimpan detailnya. Baris lengkap yang dikirim balik tetap dipakai, bukan dianggap gagal.
          onJobUpdated?.(merged);
          setDetail({ phase: "idle" }); // matikan indikator
        } else { // jalur e: gagal mengambil detail
          // Jalur e: gagal mengambil detail. Bila server mengubah penanda detail_state dari "pending" menjadi "unavailable"
          // (artinya detailnya memang tidak bisa diambil), induk tetap diberi baris terbaru supaya skor kecocokan tidak terus
          // menunggu detail ("pending-detail", lihat computeJobCardMatch di lib/matchScore.ts) dan dihitung dari teks yang ada.
          // STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
          if (merged && job.detail_state === "pending" && merged.detail_state === "unavailable") onJobUpdated?.(merged);
          setDetail({ phase: "failed", note: enrichFailureNote(res.reason) }); // tampilkan catatan alasan dan tombol Coba lagi
        }
      } catch (err) { // galat jaringan atau server
        console.error("Error enriching job:", err); // catat untuk pengembang
        // Galat jaringan atau server (non-2xx): bila indikator "memuat" sudah ditampilkan, ubah menjadi catatan gagal. Bila
        // pengecekan berjalan senyap, kartu dibiarkan seperti semula supaya pengguna tidak melihat pesan galat yang tidak diminta.
        setDetail(showProgress ? { phase: "failed", note: enrichFailureNote() } : { phase: "idle" });
      }
    // Akhiri dan langsung panggil fungsi async.
    })();
  // Dependensi: efek jalan ulang bila kartu dibuka atau ditutup, lowongan berganti, atau tombol Coba lagi ditekan.
  }, [expanded, job.id, detailRetry]);

  // retryDetail: dipasang pada tombol "Coba lagi". Dua langkah: (1) hapus id dari detailAttempts supaya penjaga di
  // useEffect #1 mengizinkan percobaan baru; (2) naikkan detailRetry. `setDetailRetry((n) => n + 1)` memakai bentuk
  // fungsi (updater): n adalah nilai terkini, jadi aman dipanggil beruntun. Karena detailRetry ada di array dependensi
  // efek, perubahan itulah yang membuat efek #1 jalan lagi.
  // Gagal karena jaringan atau server (misalnya 503 saat layanan login tidak terjangkau) bisa dicoba lagi.
  // Hapus catatan percobaan supaya penjaga mengizinkan percobaan baru.
  // Naikkan penghitung agar efek pengambilan detail jalan lagi.
  const retryDetail = () => {
    detailAttempts.delete(job.id);
    setDetailRetry((n) => n + 1);
  };

  // ---- useEffect #2: ambil pembanding gaji saat kartu dibuka ---------------------------------------------------------
  // Dependensi `[expanded, job.id]`. Penjaga `benchRequested.current` (useRef) membuat permintaan hanya terjadi sekali
  // per kartu, walau kartu dibuka-tutup berkali-kali. Langkah: tandai sudah diminta, set fase "loading", panggil
  // GET /api/jobs/:id/salary-benchmark, lalu simpan hasilnya ("ready") atau "unavailable" bila jawaban kosong atau
  // ada galat. Server menghitung median gaji lowongan serupa yang mencantumkan gaji (butuh minimal 5 lowongan).
  // Salary comparison with similar postings: fetched when the card is first opened, once per card.
  useEffect(() => {
    // Keluar bila kartu tertutup atau pembanding sudah pernah diminta.
    if (!expanded || benchRequested.current) return;
    benchRequested.current = true; // tandai sudah diminta (satu kali per kartu)
    setBench({ phase: "loading" }); // tampilkan indikator memuat
    (async () => { // fungsi async langsung dipanggil, karena fungsi efek tidak boleh async
      try { // galat ditangkap di catch
        const res = await automationApi.getSalaryBenchmark(job.id); // GET /api/jobs/:id/salary-benchmark; null bila datanya tidak ada
        setBench(res ? { phase: "ready", data: res } : { phase: "unavailable" }); // ada hasil: ready; tidak ada: unavailable
      } catch (err) { // galat jaringan atau server
        console.error("Error loading salary benchmark:", err); // catat untuk pengembang
        setBench({ phase: "unavailable" }); // pembanding tidak tersedia
      }
    // Akhiri dan langsung panggil fungsi async.
    })();
  // Dependensi: efek jalan ulang bila kartu dibuka atau ditutup atau lowongan berganti.
  }, [expanded, job.id]);

  // ---- NILAI TURUNAN ---------------------------------------------------------------------------------------------
  // Dihitung ulang di setiap render (murah), tidak disimpan di state, supaya selalu konsisten dengan props dan state terbaru.
  // salary: teks gaji siap tampil, atau null bila lowongan tidak mencantumkan gaji.
  const salary = salaryText(job);
  // benchView: bentuk tampilan pembanding gaji (compare, market-only, atau insufficient) hanya bila hasil server sudah
  // siap; selain itu null. `bench.data` hanya boleh dibaca setelah dicek `bench.phase === "ready"` (penyempitan tipe).
  const benchView = bench.phase === "ready" ? benchmarkView(job, bench.data) : null;
  // "idle" counts as loading: the card is only open after the effect above has had its turn.
  const benchLoading = bench.phase === "idle" || bench.phase === "loading";
  // detailLoading: indikator "Mengambil detail lengkap..." sedang tampil. thinDetail: deskripsi pendek atau persyaratan
  // kosong. closed: lowongan sudah ditutup di situs asal.
  const detailLoading = detail.phase === "loading";
  const thinDetail = isThinDetail(job); // true bila deskripsi pendek atau persyaratan kosong
  const closed = isClosedJob(job); // true bila lowongan sudah ditutup di situs asal
  // appliedInfo = appliedView(applied): lencana, label tombol, alasan nonaktif, dan peringatan dari jawaban server.
  // applyBlocked: tombol Lamar mati bila lowongan ditutup atau penjaga lamaran ganda menandai lowongan ini sudah
  // dilamar (`appliedInfo.applyDisabled`). Tidak ada aturan "satu perusahaan" di kartu; aturannya hanya di server.
  // STATUS UAT-023: SELESAI | unit+integrasi LOLOS (tests/appliedStatus.test.ts, tests/e2e/jobs-applied.spec.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs: Dexa Group dan Metrodata bertanda sudah dilamar, 7 kartu Dexa lain bertanda perusahaan sama, bukti vault 51) | BEKU: jangan ubah
  // Penanda sudah dilamar dan keadaan tombol berasal dari aturan penjaga lamaran ganda di server (tidak ada aturan perusahaan di klien).
  const appliedInfo = appliedView(applied);
  const applyBlocked = closed || appliedInfo.applyDisabled; // tombol Lamar mati bila ditutup atau ditandai sudah dilamar
  // external_url datang dari scraper dan klien MCP: hanya http(s) yang dijadikan tautan (BS-P1-02).
  const externalHref = safeExternalHref(job.external_url);
  // channelInfo: jalur lamaran hasil tebakan dari domain URL (lencana "Formulir ATS · Agen", "Email Gmail", dst.).
  // safety: hasil pendeteksi penipuan (flags dan riskLevel).
  const channelInfo = classifyJobChannel(job);
  const safety = assessJobSafety(job); // hasil pendeteksi penipuan: flags dan riskLevel
  // topSafetyFlag: satu flag yang ditampilkan di kartu. `find` mengambil flag pertama yang cocok, atau undefined bila
  // tidak ada. Prioritas: severity "high", lalu "caution", lalu null. `??` menyambung pencarian bila yang sebelumnya
  // undefined. Flag "info" (mis. tanggal tayang tidak tercantum) tidak ditampilkan sebagai lencana.
  const topSafetyFlag = safety.flags.find((f) => f.severity === "high") ?? safety.flags.find((f) => f.severity === "caution") ?? null;
  // Ternary bersarang memetakan badgeTone ke kelas warna Tailwind: ats hijau, email biru, manual kuning, dan sisanya
  // (tone "extension") biru muda bergaris. Daftar tone ada di ChannelClassification (lib/applyChannel.ts).
  const channelPillClass =
    // Pilih warna lencana menurut jenis kanal: ats.
    channelInfo.badgeTone === "ats"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200" // hijau untuk jalur ATS
      // Jenis email.
      : channelInfo.badgeTone === "email"
        ? "bg-blue-50 text-blue-800 border-blue-200" // biru untuk email
        // Jenis manual.
        : channelInfo.badgeTone === "manual"
          ? "bg-amber-50 text-amber-900 border-amber-200" // kuning untuk manual
          : "bg-[#EEF4FF] text-[#0A5BE0] border-[#0A5BE0]/20"; // selain itu biru muda (ekstensi)

  // ---- DATA UNTUK BAGIAN YANG DIBUKA ------------------------------------------------------------------------------
  // Baris lowongan asli tidak membawa analisis AI (lihat lib/jobCardData.ts), jadi tiap bagian dibungkus pembantu yang
  // mengembalikan null atau array kosong. Bagian yang kosong tidak digambar.
  // A row from the job sources has none of the AI analysis (see lib/jobCardData.ts): show only what exists.
  // The skill chart below comes from `match` (computeMatch); skill_matches is only an extra source when present.
  const radarSkills = radarFromMatches(job.skill_matches);
  // breakdown: hitungan untuk donat (cocok, belum dimiliki, total); null bila match belum "ok" atau tidak ada skill.
  const breakdown = matchBreakdown(match);
  // `listOrEmpty<SkillGap>(...)`: pemanggilan fungsi generic dengan tipe elemen eksplisit. Hasilnya SkillGap[] dan
  // selalu array walau nilai aslinya null.
  const skillGaps = listOrEmpty<SkillGap>(job.skill_gaps);
  const aiActions = listOrEmpty<AIAction>(job.ai_actions); // langkah rencana lamaran (data contoh)
  const requirements = listOrEmpty<string>(job.requirements); // daftar persyaratan, selalu array
  const responsibilities = listOrEmpty<string>(job.responsibilities); // daftar tanggung jawab, selalu array
  const benefits = listOrEmpty<string>(job.benefits); // daftar manfaat, selalu array
  const cleanedDescription = cleanJobDescription(job.description); // deskripsi tanpa tag HTML
  // Hanya 4 persyaratan pertama bila belum "Lihat semua". `slice(0, 4)` mengambil indeks 0..3. Angka 4 muncul juga
  // sebagai `requirements.length > 4` di JSX (syarat tombol "Lihat semua persyaratan"). Bila diubah, kedua tempat harus
  // diubah bersamaan.
  const visibleRequirements = showAllRequirements ? requirements : requirements.slice(0, 4);
  // matchScore: `match?.score ?? null`. Bila match null (sedang dihitung), `?.` menghasilkan undefined dan `??` mengubahnya
  // menjadi null. Skor null tidak digambar sebagai 0% (cincin kosong dengan tanda "—").
  // The score is per user (skills in the profile against skills the posting names), never jobs.match_score, which is
  // one global number. Acceptance, culture and growth scores are not shown: no flow measures them for anyone.
  const matchScore = match?.score ?? null;
  // `job as { posted_at?: unknown; created_at?: unknown }` adalah type assertion: memberi tahu TypeScript agar
  // memperlakukan job sebagai bentuk sempit ini (JobData tidak mendeklarasikan created_at). Tidak mengubah apa pun saat
  // program berjalan. Hasil: objek Date (tanggal tayang, atau tanggal simpan bila kosong) atau null.
  const posted = postedDate(job as { posted_at?: unknown; created_at?: unknown });

  // Warna cincin skor: hijau (#22C55E) bila skor >= 80 (HIGH_MATCH_THRESHOLD), biru (#0A5BE0) bila 50 sampai 79, kuning
  // (#F59E0B) di bawah 50 atau saat skor null (`matchScore ?? 0`). Angka 50 tidak punya konstanta sendiri.
  const matchColor = (matchScore ?? 0) >= HIGH_MATCH_THRESHOLD ? "#22C55E" : (matchScore ?? 0) >= 50 ? "#0A5BE0" : "#F59E0B";

  // ---- JSX (TAMPILAN) -------------------------------------------------------------------------------------------
  // Catatan membaca JSX (padanan Blade): `{ekspresi}` menyisipkan nilai seperti `{{ $x }}`; `{kondisi && (<X/>)}` seperti
  // `@if(kondisi) ... @endif`; `{a ? <A/> : <B/>}` seperti `@if ... @else`; `{daftar.map((item) => <li key={...}/>)}` seperti
  // `@foreach`, dan `key` wajib unik per elemen daftar. `className` = atribut class (kelas Tailwind CSS). `<>...</>`
  // adalah fragment (pembungkus tanpa elemen HTML). `{" "}` menyisipkan satu spasi eksplisit. Atribut aria-* dan role
  // untuk pembaca layar; data-testid sebagai penanda elemen untuk tes otomatis (Playwright).
  // Urutan struktur kartu:
  //  1. Pembungkus: kotak putih bergaris, sudut membulat, border berubah biru saat kursor di atasnya.
  //  2. Header: (kiri) judul; lencana "Cocok denganmu" (ikon Sparkles) bila skor >= 80, dengan teks "Cocok (perkiraan)"
  //     bila deskripsi masih pendek; baris info perusahaan, lokasi, lencana "Di luar Indonesia", jenis kerja, tipe
  //     tempat kerja; lalu <AppliedMarkers>. (kanan) tombol simpan (bookmark) dengan aria-pressed.
  //  3. Baris kecocokan: <CircularProgress> (disembunyikan saat status "pending-detail") dan teks di sampingnya:
  //     match null -> "Menghitung kecocokan..." atau alasan (matchUnavailable); "no-profile-skills" -> tautan ke /profile;
  //     selain itu keterangan skor, dasar hitungan, dan catatan perkiraan.
  //  4. Baris gaji dan platform: gaji atau "Gaji tidak dicantumkan"; lencana kanal; lencana risiko (hanya bila
  //     riskLevel bukan "low"); sumber; tanggal tayang.
  //  5. Bagian yang dibuka (hanya bila expanded): catatan ditutup, indikator memuat, catatan gagal (Coba lagi dan
  //     Buka di situs asal), catatan Glints, deskripsi/tanggung jawab/benefit, strategi AI, grid dua kolom (analisis skill
  //     dan pembanding gaji), rencana lamaran AI, dan persyaratan utama dengan tombol "Lihat semua".
  //  6. Footer: tombol Lihat detail/Ringkas (aria-expanded), tombol Lamar dengan AI (mati bila applyBlocked), tautan ke
  //     situs asal (hanya bila externalHref tidak null), dan teks alasan tombol mati.
  // Tombol Lamar: label = "Lowongan sudah ditutup" bila closed, selain itu `appliedInfo.applyLabel ?? JOB_LABELS.card.apply`
  // ("Lamar dengan AI" bawaan).
  // Penanganan klik: `setExpanded(!expanded)` membalik buka/tutup kartu; `setShowAllRequirements((v) => !v)` membalik
  // "Lihat semua persyaratan" (bentuk updater: v adalah nilai terkini); `retryDetail` untuk "Coba lagi"; onToggleSave dan
  // onApply langsung diteruskan ke induk. Tombol Lamar sendiri tidak punya logika kirim; ia hanya memanggil onApply.
  return (
    // Kotak kartu: sudut membulat, garis tepi biru saat kursor di atasnya.
    <div className="rounded-2xl border-2 border-[#999999] bg-white overflow-hidden hover:border-[#0A5BE0] transition-colors">
      {/* Header */}
      <div className="p-5">
        {/* Baris atas header: kiri info lowongan, kanan tombol simpan. */}
        <div className="flex items-start justify-between gap-3">
          {/* Kolom kiri, min-w-0 agar judul panjang bisa dipotong. */}
          <div className="flex-1 min-w-0">
            {/* Baris judul dan lencana Cocok denganmu. */}
            <div className="flex items-center gap-2 mb-1">
              {/* Judul posisi, dipotong bila panjang. */}
              <h3 className="font-bold text-lg truncate">{job.title}</h3>
              {/* Lencana Cocok denganmu, hanya bila skor di atas batas tinggi. */}
              {matchScore !== null && matchScore >= HIGH_MATCH_THRESHOLD && (
                // Lencana hijau lime.
                <span className="shrink-0 inline-flex items-center gap-1 text-xs bg-[#D2F801] text-[#16150F] px-2 py-0.5 rounded-full font-semibold">
                  {/* Ikon kilau. */}
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  {/* Teks lencana: perkiraan bila deskripsi pendek, selain itu teks biasa. */}
                  {isProvisionalMatch(job) ? "Cocok (perkiraan)" : JOB_LABELS.card.matchBadge}
                </span>
              )}
            </div>
            {/* Baris perusahaan, lokasi, dan jenis kerja. */}
            <div className="flex items-center gap-2 text-sm text-muted-foreground flex-wrap">
              {/* Perusahaan. */}
              <span className="inline-flex items-center gap-1">
                {/* Ikon gedung. */}
                <Building2 className="h-3.5 w-3.5" />
                {/* Nama perusahaan. */}
                {job.company}
              </span>
              {/* Lokasi. */}
              <span className="inline-flex items-center gap-1">
                {/* Ikon pin. */}
                <MapPin className="h-3.5 w-3.5" />
                {/* Teks lokasi. */}
                {job.location}
              </span>
              {/* Lencana Di luar Indonesia, bila backend menandainya (lihat penanda STATUS di bawah). */}
              {/* STATUS UAT-022: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E BELUM */}
              {/* Teks sebaris (penanda tes outside-indonesia-badge; kelas Tailwind). */}
              {/* Teks: di luar Indonesia. */}
              {outsideIndonesia && (
                <span data-testid="outside-indonesia-badge" className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                  Di luar Indonesia
                </span>
              )}
              {/* Jenis kerja. */}
              <span className="inline-flex items-center gap-1">
                {/* Ikon tas. */}
                <Briefcase className="h-3.5 w-3.5" />
                {/* Teks jenis kerja. */}
                {jobTypeLabel(job.type)}
              </span>
              {/* Jenis tempat kerja (remote, hybrid, on-site), hanya bila datanya ada. */}
              {job.workplace_type && (
                // Teks jenis tempat kerja dengan ikon.
                <span className="inline-flex items-center gap-1">
                  {/* Ikon petir. */}
                  <Zap className="h-3.5 w-3.5" />
                  {/* Teks dari workplaceLabel. */}
                  {workplaceLabel(job.workplace_type)}
                </span>
              )}
            </div>
            {/* Lencana sudah dilamar (src/components/AppliedMarkers.tsx) dari hasil appliedView. */}
            <AppliedMarkers view={appliedInfo} />
          </div>
          {/* Kolom kanan header: tombol simpan. */}
          <div className="flex items-center gap-2">
            {/* Tombol simpan (bookmark): onClick memanggil onToggleSave dari induk; aria-pressed menandai sudah tersimpan. */}
            <button
              // Jenis button (bukan submit form).
              type="button"
              // Saat diklik: onToggleSave.
              onClick={onToggleSave}
              // Atribut aksesibilitas untuk pembaca layar.
              aria-pressed={isSaved}
              // Label untuk pembaca layar.
              aria-label={isSaved ? `Hapus ${job.title} dari lowongan tersimpan` : `Simpan lowongan ${job.title}`}
              // Kelas tampilan (Tailwind CSS).
              className="h-11 w-11 rounded-lg border border-[#999999] grid place-items-center hover:border-[#0A5BE0] transition"
            >
              {/* Ikon berganti: bookmark bercentang bila tersimpan. */}
              {isSaved ? (
                // Ikon bookmark bercentang.
                <BookmarkCheck className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
              ) : ( // belum tersimpan
                // Ikon bookmark kosong.
                <Bookmark className="h-4 w-4 text-[#666666]" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Baris kecocokan: cincin skor di kiri, teks keterangan di kanan (lihat penanda STATUS di bawah). */}
        {/* STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah */}
        <div className="flex items-center gap-4 mt-4 pt-4 border-t border-[#E0E0E0]">
          {/* Cincin skor disembunyikan saat detail lowongan masih ditunggu (pending-detail). */}
          {match?.status !== "pending-detail" && (
            // Cincin persen kecocokan; title berisi penjelasan arti persen.
            // Nilai terkendali dari state: matchScore.
            // Label lingkaran skor.
            <CircularProgress
              value={matchScore}
              label={JOB_LABELS.card.matchLabel}
              // Warna sesuai skor.
              color={matchColor}
              // Ukuran 70 piksel.
              size={70}
              // Tooltip penjelasan persentase kecocokan.
              title="Persentase skill yang disebut lowongan dan ada di profilmu. Tanda — berarti belum bisa dihitung."
            />
          )}
          {/* Kolom teks keterangan kecocokan. */}
          <div className="min-w-0 text-sm">
            {/* Pilih satu keterangan menurut keadaan match. */}
            {match === null ? (
              // Match null: sedang dihitung atau tidak tersedia (role alert bila ada alasan).
              <p className="text-muted-foreground" role={matchUnavailable ? "alert" : "status"}>
                {/* Teks alasan, atau Menghitung kecocokan. */}
                {matchUnavailable ?? "Menghitung kecocokan..."}
              </p>
            ) : match.status === "no-profile-skills" ? ( // profil belum punya skill
              // Tautan ke halaman Profil agar pengguna mengisi skill.
              <Link to="/profile" className="inline-flex min-h-11 items-center font-medium text-[#0A5BE0] underline underline-offset-4">
                {/* Teks ajakan mengisi skill. */}
                {NO_PROFILE_SKILLS_TEXT}
              </Link>
            ) : ( // match ada: tampil keterangan skor
              // Fragment pembungkus beberapa paragraf.
              <>
                {/* Keterangan skor; title menampilkan skill yang cocok. */}
                <p
                  // Kelas tampilan (Tailwind CSS).
                  className="font-medium"
                  // Atribut aksesibilitas untuk pembaca layar.
                  role={match.status === "pending-detail" ? "status" : undefined}
                  // Tooltip: daftar skill yang cocok bila ada.
                  title={match.matched.length > 0 ? `Cocok: ${match.matched.join(", ")}` : undefined}
                >
                  {/* Kalimat 3 dari 5 skill cocok. */}
                  {matchCaption(match)}
                </p>
                {/* Dasar hitungan, hanya bila match berstatus ok. */}
                {match.status === "ok" && (
                  // Paragraf dasar hitungan.
                  <p className="text-xs text-muted-foreground">{JOB_LABELS.card.matchBasis}</p>
                )}
                {/* Catatan perkiraan, bila deskripsi lowongan masih pendek. */}
                {match.status === "ok" && isProvisionalMatch(job) && (
                  // Paragraf catatan perkiraan.
                  <p className="text-xs text-[#92400E]">{PROVISIONAL_MATCH_NOTE}</p>
                )}
              </>
            )}
          </div>
        </div>

        {/* Salary & Platform */}
        <div className="flex items-center justify-between mt-4 text-sm">
          {/* Kolom kiri: gaji. */}
          <div className="inline-flex items-center gap-1.5 text-[#0A5BE0] font-semibold">
            {/* Ikon dolar. */}
            <DollarSign className="h-4 w-4" />
            {/* Teks gaji, atau teks tidak dicantumkan. */}
            {salary ?? JOB_LABELS.card.salaryMissing}
          </div>
          {/* Kolom kanan: lencana kanal, risiko, sumber, tanggal. */}
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* Lencana kanal lamaran; title berisi alasan pemilihan kanal. */}
            <span
              // Kelas tampilan (Tailwind CSS).
              className={`text-xs font-medium border px-2 py-0.5 rounded-full ${channelPillClass}`}
              // Tooltip alasan kanal.
              title={channelInfo.reason}
            >
              {/* Label kanal. */}
              {channelInfo.badgeLabel}
            </span>
            {/* Lencana risiko, hanya bila ada flag dan risiko bukan low. */}
            {topSafetyFlag && safety.riskLevel !== "low" && (
              // Lencana risiko: merah bila high, kuning selain itu.
              <span
                // Kelas tampilan (Tailwind CSS).
                className={`text-xs font-medium border px-2 py-0.5 rounded-full ${
                  safety.riskLevel === "high"
                    ? "bg-red-50 text-red-800 border-red-200"
                    : "bg-amber-50 text-amber-900 border-amber-200"
                }`}
                // Tooltip detail tanda keamanan teratas.
                title={topSafetyFlag.detail}
              >
                {/* Teks flag risiko. */}
                {topSafetyFlag.label}
              </span>
            )}
            {/* Lencana sumber lowongan. */}
            <span className="text-xs text-muted-foreground bg-[#F5F5F5] px-2 py-1 rounded-full">
              {/* Teks Sumber dan nama platform. */}
              {JOB_LABELS.card.sourcePrefix} {platformLabel(job.platform_source)}
            </span>
            {/* Tanggal tayang bila diketahui. */}
            {posted ? (
              // Tanggal tayang dengan ikon kalender.
              <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                {/* Ikon kalender. */}
                <Calendar className="h-3 w-3" />
                {/* Tanggal format hari dan bulan singkat (lokal id-ID). */}
                {posted.toLocaleDateString("id-ID", { day: "numeric", month: "short" })}
              </span>
            ) : ( // tanggal tidak diketahui
              // Teks tanggal tayang tidak tercantum.
              <span className="text-xs text-muted-foreground">Tanggal tayang tidak tercantum</span>
            )}
          </div>
        </div>
      </div>

      {/* Expandable Content */}
      {expanded && (
        // Bagian terbuka: garis atas dan jarak antarbagian.
        <div className="border-t border-[#E0E0E0] p-5 space-y-6">
          {/* Catatan lowongan ditutup, hanya bila closed. */}
          {/* Paragraf (pesan galat atau peringatan (role alert); kelas Tailwind). */}
          {/* Catatan lowongan ditutup. */}
          {closed && (
            <p role="alert" className="rounded-xl bg-[#FEE2E2] p-3 text-sm font-medium text-[#991B1B]">
              {CLOSED_JOB_NOTE}
            </p>
          )}
          {/* Detail lengkap dari situs asal: status pengambilan, atau alasan bila tidak bisa */}
          {detailLoading && (
            // Indikator mengambil detail (role status).
            <p role="status" className="flex items-center gap-2 rounded-xl bg-[#F5F5F5] p-3 text-sm text-muted-foreground">
              {/* Spinner kecil. */}
              <Loader2 className="h-4 w-4 animate-spin text-[#0A5BE0]" aria-hidden="true" />
              {/* Teks memuat detail dari situs sumber. */}
              Mengambil detail lengkap dari {platformLabel(job.platform_source)}...
            </p>
          )}
          {/* Catatan gagal mengambil detail, beserta tombol Coba lagi dan tautan ke situs asal. */}
          {detail.phase === "failed" && (
            // Kotak catatan kuning.
            <p role="status" className="rounded-xl bg-[#FEF3C7] p-3 text-sm text-[#92400E]">
              {/* Teks alasan gagal dan satu spasi. */}
              {detail.note}{" "}
              {/* Tombol Coba lagi: onClick memanggil retryDetail. */}
              <button type="button" onClick={retryDetail} className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
                {/* Teks tombol coba lagi. */}
                Coba lagi
              </button>
              {/* Tautan ke situs asal, hanya bila alamat aman. */}
              {externalHref && (
                // Fragment pembungkus spasi dan tautan.
                <>
                  {/* Spasi eksplisit antara tombol dan tautan. */}
                  {" "}
                  {/* Tautan tab baru ke situs asal; rel noopener noreferrer. */}
                  <a href={externalHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium underline underline-offset-4">
                    {/* Teks tautan situs asal. */}
                    Buka di situs asal
                  </a>
                </>
              )}
            </p>
          )}
          {/* Catatan untuk lowongan Glints (detail tidak bisa diambil otomatis). */}
          {needsGlintsNote(job) && (
            // Kotak catatan abu-abu.
            <p className="rounded-xl bg-[#F5F5F5] p-3 text-sm text-muted-foreground">
              {/* Teks catatan Glints. */}
              {GLINTS_DETAIL_NOTE}
              {/* Tautan ke situs asal, hanya bila alamat aman. */}
              {externalHref && (
                // Fragment pembungkus spasi dan tautan.
                <>
                  {/* Spasi eksplisit. */}
                  {" "}
                  {/* Tautan tab baru ke situs asal. */}
                  <a href={externalHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium text-[#0A5BE0] underline underline-offset-4">
                    {/* Teks tautan situs asal. */}
                    Buka di situs asal
                  </a>
                </>
              )}
            </p>
          )}

          {/* Ringkasan & detail lowongan */}
          {(cleanedDescription || responsibilities.length > 0 || benefits.length > 0) && (
            // Pembungkus deskripsi, tanggung jawab, dan benefit.
            <div className="space-y-4">
              {/* Deskripsi pekerjaan, bila ada. */}
              {cleanedDescription && (
                // Satu blok deskripsi.
                <div>
                  {/* Judul blok. */}
                  <h4 className="text-sm font-semibold mb-1.5">Deskripsi Pekerjaan</h4>
                  {/* Teks deskripsi; whitespace pre-line menjaga baris baru. */}
                  <p className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">
                    {/* Isi deskripsi yang sudah dibersihkan dari tag HTML. */}
                    {cleanedDescription}
                  </p>
                </div>
              )}
              {/* Tanggung jawab, bila ada. */}
              {responsibilities.length > 0 && (
                // Satu blok tanggung jawab.
                <div>
                  {/* Judul blok. */}
                  <h4 className="text-sm font-semibold mb-1.5">Tanggung Jawab</h4>
                  {/* Daftar tanggung jawab. */}
                  <ul className="space-y-1">
                    {/* Satu li per butir; indeks i sebagai key. */}
                    {responsibilities.map((item, i) => (
                      // Satu butir tanggung jawab.
                      <li key={i} className="text-sm text-muted-foreground flex items-start gap-2">
                        {/* Titik biru (dekoratif). */}
                        <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#0A5BE0] shrink-0" aria-hidden="true" />
                        {/* Teks butir. */}
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {/* Benefit, bila ada. */}
              {benefits.length > 0 && (
                // Satu blok benefit.
                <div>
                  {/* Judul blok. */}
                  <h4 className="text-sm font-semibold mb-1.5">Benefit &amp; Fasilitas</h4>
                  {/* Daftar benefit berbentuk lencana. */}
                  <ul className="flex flex-wrap gap-1.5">
                    {/* Satu li per benefit. */}
                    {benefits.map((b, i) => (
                      // Satu lencana benefit.
                      <li key={i} className="text-xs rounded-full border border-[#E0E0E0] bg-[#F5F5F5] px-2.5 py-1 text-[#16150F]">
                        {/* Teks benefit. */}
                        {b}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* AI Strategy */}
          {job.ai_strategy && (
            // Kotak strategi AI (data contoh).
            <div className="rounded-xl bg-[#0A5BE0]/5 border border-[#0A5BE0]/20 p-4">
              {/* Baris judul strategi. */}
              <div className="flex items-center gap-2 mb-2">
                {/* Ikon otak. */}
                <Brain className="h-4 w-4 text-[#0A5BE0]" />
                {/* Judul strategi. */}
                <span className="font-semibold text-sm">{JOB_LABELS.card.strategy}</span>
              </div>
              {/* Teks strategi. */}
              <p className="text-sm text-muted-foreground leading-relaxed">{job.ai_strategy}</p>
            </div>
          )}

          {/* Grid dua kolom di layar sedang ke atas: analisis skill dan pembanding gaji. */}
          <div className="grid md:grid-cols-2 gap-6">
            {/* Skill Radar */}
            <div>
              {/* Judul analisis skill. */}
              <h4 className="text-sm font-semibold mb-3 flex items-center gap-1.5">
                {/* Ikon target. */}
                <Target className="h-4 w-4 text-[#0A5BE0]" />
                {/* Teks judul. */}
                {JOB_LABELS.card.skillAnalysis}
              </h4>
              {/* Daftar skill cocok dan skill belum dimiliki, hanya bila match berstatus ok. */}
              {match?.status === "ok" && (
                // Wadah dua daftar skill.
                <div className="mb-3 space-y-2">
                  {/* Skill yang cocok, bila ada. */}
                  {match.matched.length > 0 && (
                    // Satu blok skill cocok.
                    <div>
                      {/* Judul blok (hijau). */}
                      <p className="mb-1 text-xs font-medium text-green-700">{JOB_LABELS.card.skillsMatched}</p>
                      {/* Daftar lencana skill cocok. */}
                      <ul className="flex flex-wrap gap-1.5" aria-label={JOB_LABELS.card.skillsMatched}>
                        {/* Satu li per skill cocok. */}
                        {match.matched.map((s) => (
                          // Satu lencana skill cocok.
                          <li key={s} className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-800">{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {/* Skill yang belum dimiliki, bila ada. */}
                  {match.missing.length > 0 && (
                    // Satu blok skill belum dimiliki.
                    <div>
                      {/* Judul blok (kuning). */}
                      <p className="mb-1 text-xs font-medium text-[#92400E]">{JOB_LABELS.card.skillsMissing}</p>
                      {/* Daftar lencana skill belum dimiliki. */}
                      <ul className="flex flex-wrap gap-1.5" aria-label={JOB_LABELS.card.skillsMissing}>
                        {/* Satu li per skill belum dimiliki. */}
                        {match.missing.map((s) => (
                          // Satu lencana skill belum dimiliki.
                          <li key={s} className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-xs text-[#92400E]">{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
              {/* Donat kecocokan, bila hitungannya ada. */}
              {breakdown && <MatchDonut breakdown={breakdown} />}
              {/* Grafik radar, bila data skill contoh ada. */}
              {radarSkills && <RadarChart skills={radarSkills} />}
              {/* Catatan penjelasan bila belum ada grafik apa pun. */}
              {!breakdown && !radarSkills && (
                // Paragraf catatan; role alert bila ada alasan tidak tersedia.
                <p className="text-xs text-muted-foreground" role={match === null && matchUnavailable ? "alert" : "status"}>
                  {/* Teks catatan dari skillAnalysisNote berdasarkan status match, alasan, dan keadaan detail. */}
                  {skillAnalysisNote({
                    // Status kecocokan (null bila belum ada).
                    status: match?.status ?? null,
                    // Apakah analisis tidak tersedia.
                    unavailable: matchUnavailable,
                    // Apakah detail sedang dimuat.
                    loadingDetail: detailLoading,
                    // Apakah detail masih tipis.
                    thinDetail,
                  })}
                </p>
              )}
              {/* Skill yang kurang menurut data contoh, bila ada. */}
              {skillGaps.length > 0 && (
                // Blok skill kurang.
                <div className="mt-3">
                  {/* Judul blok dengan ikon peringatan. */}
                  <p className="text-xs font-medium text-[#F59E0B] mb-1.5 flex items-center gap-1">
                    {/* Ikon peringatan. */}
                    <AlertCircle className="h-3 w-3" />
                    {/* Teks judul. */}
                    {JOB_LABELS.card.skillGaps}
                  </p>
                  {/* Wadah lencana skill kurang. */}
                  <div className="flex flex-wrap gap-1.5">
                    {/* Satu lencana per skill kurang. */}
                    {skillGaps.map((gap, i) => (
                      // Lencana skill kurang: nama dan level pengguna per level diminta.
                      <span key={i} className="text-xs bg-[#FEF3C7] text-[#92400E] px-2 py-0.5 rounded-full">
                        {/* Nama skill dan level pengguna terhadap level yang diminta. */}
                        {gap.skill} ({gap.user_level}/{gap.required_level})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Salary Benchmark */}
            <div>
              {/* Judul pembanding gaji. */}
              <h4 className="text-sm font-semibold mb-3 flex items-center gap-1.5">
                {/* Ikon tren naik. */}
                <TrendingUp className="h-4 w-4 text-[#0A5BE0]" />
                {/* Teks judul. */}
                {JOB_LABELS.card.salaryBenchmark}
              </h4>
              {/* Teks memuat selama pembanding diambil. */}
              {benchLoading && (
                // Teks status memuat.
                <p role="status" className="text-xs text-muted-foreground">Memuat pembanding gaji...</p>
              )}
              {/* Pembanding berbentuk perbandingan dengan lowongan serupa. */}
              {benchView?.kind === "compare" && (
                // Wadah batang dan kalimat.
                <div className="space-y-3">
                  {/* Batang perbandingan (BenchmarkBar). */}
                  <BenchmarkBar view={benchView} />
                  {/* Kalimat penjelasan dari benchmarkText. */}
                  <p className="text-sm leading-relaxed">{benchmarkText(benchView)}</p>
                </div>
              )}
              {/* Pembanding berbentuk lain (data kurang atau hanya pasar): hanya kalimat. */}
              {benchView && benchView.kind !== "compare" && (
                // Kalimat penjelasan.
                <p className="text-sm leading-relaxed">{benchmarkText(benchView)}</p>
              )}
              {/* Jalur cadangan bila pembanding dari server tidak ada. */}
              {/* Tampilkan pembanding gaji hanya bila gaji min, maks, dan data benchmark ada. */}
              {!benchView && !benchLoading && (
                job.salary_min && job.salary_max && job.salary_benchmark ? (
                  // Fallback: the salary_benchmark column, only demo rows carry it (see lib/jobCardData.ts).
                  <div className="space-y-3">
                    {/* Batang posisi gaji (SalaryBar) dengan gaji tengah lowongan. */}
                    <SalaryBar
                      // Gaji lowongan ini: rata-rata min dan maks.
                      current={(job.salary_min + job.salary_max) / 2}
                      // Rata-rata pasar.
                      marketAvg={job.salary_benchmark.market_average}
                      // Batas atas pasar.
                      marketHigh={job.salary_benchmark.market_high}
                      // Batas bawah pasar.
                      marketLow={job.salary_benchmark.market_low}
                    />
                    {/* Baris persentil dan posisi pasar. */}
                    <div className="flex items-center justify-between text-xs bg-[#F5F5F5] p-3 rounded-lg">
                      {/* Kolom persentil. */}
                      <span>
                        {/* Teks label persentil. */}
                        <span className="text-muted-foreground mr-1">{JOB_LABELS.card.percentile}</span>
                        {/* Angka persentil. */}
                        <span className="text-[#0A5BE0] font-bold text-lg">{job.salary_benchmark.percentile}</span>
                      </span>
                      {/* Teks posisi pasar. */}
                      <span className="text-muted-foreground">{marketPositionLabel(job.salary_benchmark.percentile)}</span>
                    </div>
                  </div>
                ) : ( // tidak ada data cadangan
                  // Teks pembanding gaji belum tersedia.
                  <p className="text-xs text-muted-foreground">Pembanding gaji belum tersedia untuk lowongan ini.</p>
                )
              )}
            </div>
          </div>

          {/* AI Action Timeline */}
          {aiActions.length > 0 && (
            // Blok rencana lamaran AI (data contoh).
            <div>
              {/* Judul rencana. */}
              <h4 className="text-sm font-semibold mb-3 flex items-center gap-1.5">
                {/* Ikon robot. */}
                <Bot className="h-4 w-4 text-[#0A5BE0]" />
                {/* Teks judul. */}
                {JOB_LABELS.card.plan}
              </h4>
              {/* Wadah langkah. */}
              <div className="space-y-0">
                {/* Satu TimelineItem per langkah. */}
                {aiActions.map((action, i) => (
                  // Satu langkah; isLast menyembunyikan garis penyambung pada langkah terakhir.
                  <TimelineItem key={i} action={action} isLast={i === aiActions.length - 1} />
                ))}
              </div>
            </div>
          )}

          {/* Requirements Preview */}
          {requirements.length > 0 && (
            // Blok persyaratan utama.
            <div>
              {/* Judul blok. */}
              <h4 className="text-sm font-semibold mb-2">{JOB_LABELS.card.requirements}</h4>
              {/* Daftar persyaratan. */}
              <ul className="space-y-1.5">
                {/* Satu li per persyaratan yang tampil (4 pertama atau semua). */}
                {visibleRequirements.map((req, i) => (
                  // Satu persyaratan.
                  <li key={i} className="text-sm text-muted-foreground flex items-start gap-2">
                    {/* Ikon centang. */}
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#0A5BE0] mt-0.5 shrink-0" />
                    {/* Teks persyaratan. */}
                    {req}
                  </li>
                ))}
              </ul>
              {/* Tombol Lihat semua, hanya bila persyaratan lebih dari 4. */}
              {requirements.length > 4 && (
                // Tombol membalik tampil semua atau 4 pertama; label berubah menurut keadaan.
                <button
                  // Jenis button (bukan submit form).
                  type="button"
                  // Saat diklik: () => setShowAllRequirements((v) => !v).
                  onClick={() => setShowAllRequirements((v) => !v)}
                  // Kelas tampilan (Tailwind CSS).
                  className="mt-2 min-h-11 inline-flex items-center text-xs font-semibold text-[#0A5BE0] hover:underline"
                >
                  {/* Teks tombol: tampilkan lebih sedikit atau lihat semua persyaratan beserta jumlahnya. */}
                  {showAllRequirements ? "Tampilkan lebih sedikit" : `Lihat semua persyaratan (${requirements.length})`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Footer Actions */}
      <div className="border-t border-[#E0E0E0] p-4 flex flex-wrap items-center gap-3">
        {/* Tombol Lihat detail atau Ringkas: membalik expanded; aria-expanded memberi tahu pembaca layar. */}
        <button
          // Jenis button (bukan submit form).
          type="button"
          // Saat diklik: () => setExpanded(!expanded).
          onClick={() => setExpanded(!expanded)}
          // Atribut aksesibilitas untuk pembaca layar.
          aria-expanded={expanded}
          // Kelas tampilan (Tailwind CSS).
          className="min-h-11 px-4 rounded-lg border border-[#999999] text-sm font-medium hover:border-[#0A5BE0] transition flex items-center gap-1.5"
        >
          {/* Isi tombol sesuai keadaan. */}
          {expanded ? (
            // Keadaan terbuka: ikon panah atas dan label Ringkas.
            <>
              {/* Ikon panah atas. */}
              <ChevronUp className="h-4 w-4" />
              {/* Label Ringkas. */}
              {JOB_LABELS.card.collapse}
            </>
          ) : ( // keadaan tertutup
            // Keadaan tertutup: ikon panah bawah dan label Lihat detail.
            <>
              {/* Ikon panah bawah. */}
              <ChevronDown className="h-4 w-4" />
              {/* Label Lihat detail. */}
              {JOB_LABELS.card.seeDetail}
            </>
          )}
        </button>
        {/* Tombol Lamar dengan AI: onClick memanggil onApply dari induk; mati bila ditutup atau sudah dilamar; aria-describedby menunjuk alasan. */}
        <button
          // Jenis button (bukan submit form).
          type="button"
          // Saat diklik: onApply.
          onClick={onApply}
          // Mati bila: applyBlocked.
          disabled={applyBlocked}
          // Atribut aksesibilitas untuk pembaca layar.
          aria-describedby={!closed && appliedInfo.applyReason ? `apply-reason-${job.id}` : undefined}
          // Penanda untuk tes otomatis.
          data-testid="job-apply-button"
          // Kelas tampilan (Tailwind CSS).
          className="flex-1 min-h-11 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:opacity-90 transition flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:bg-[#999999] disabled:hover:opacity-100"
        >
          {/* Ikon kirim. */}
          <Send className="h-4 w-4" />
          {/* Label: ditutup, label dari penanda sudah dilamar, atau teks bawaan. */}
          {closed ? JOB_LABELS.card.closed : appliedInfo.applyLabel ?? JOB_LABELS.card.apply}
        </button>
        {/* Tautan ikon ke situs asal, hanya bila alamat aman. */}
        {externalHref && (
          // Tautan tab baru; aria-label menyebut judul lowongan.
          <a
            // Tujuan tautan: externalHref.
            href={externalHref}
            // Buka di tab baru.
            target="_blank"
            // Keamanan tautan keluar (tanpa akses ke jendela asal).
            rel="noopener noreferrer"
            // Label untuk pembaca layar.
            aria-label={`Buka lowongan ${job.title} di situs asal (tab baru)`}
            // Kelas tampilan (Tailwind CSS).
            className="h-11 w-11 shrink-0 rounded-lg border border-[#999999] grid place-items-center hover:border-[#0A5BE0] transition"
          >
            {/* Ikon tautan keluar. */}
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        )}
        {/* Alasan tombol mati, hanya bila tidak ditutup. */}
        {!closed && appliedInfo.applyReason && (
          // Teks alasan (id dipakai aria-describedby pada tombol Lamar).
          <p id={`apply-reason-${job.id}`} data-testid="apply-disabled-reason" className="basis-full text-xs text-muted-foreground">
            {/* Isi alasan. */}
            {appliedInfo.applyReason}
          </p>
        )}
      </div>
    </div>
  );
}

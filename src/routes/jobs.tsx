/**
 * src/routes/jobs.tsx : halaman LOWONGAN (URL: /jobs). Tempat pengguna mencari lowongan, menyaringnya, menyimpannya,
 * dan menekan "Lamar dengan AI".
 *
 * PERAN FILE
 * Halaman ini memuat daftar lowongan dari tabel `jobs` di Supabase, menyaringnya (kotak cari, penyaring tempat kerja,
 * jenjang karier, kecocokan 80%, tersimpan, situs sumber), mengurutkannya menurut kecocokan skill pengguna, lalu
 * menggambar satu kartu <JobCard> per lowongan. Halaman ini juga menampung tiga pintu masuk lowongan: tombol "Cari
 * lowongan baru dari banyak situs" (pemindai AIJobScanner), tombol "Impor Poster / Link Off-Portal", dan tombol "Lamar
 * dengan AI" di setiap kartu. Halaman ini TIDAK PERNAH mengirim lamaran. Ia hanya membuka jendela draf; pengiriman
 * baru terjadi sesudah pengguna menekan Setujui di /approvals (human-in-the-loop).
 *
 * ROUTING
 * Nama file `jobs.tsx` otomatis menjadi URL `/jobs` (routing berbasis file TanStack Router, lihat
 * src/routes/__root.tsx). `validateSearch` memvalidasi query string `?cari=...`, dan `beforeLoad` bertindak seperti
 * middleware `auth` Laravel: tanpa sesi login, pengguna dialihkan ke /login.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: menu "Lowongan" di AppShell (src/lib/navItems.ts), ajakan "Cari lowongan" di dashboard.tsx,
 * profile.tsx, applications.tsx, approvals.tsx, green-career.tsx, dan langkah ketiga checklist onboarding
 * (src/lib/onboardingChecklist.ts).
 * Data lowongan: dibaca LANGSUNG dari tabel `jobs` Supabase oleh browser (supabase-js, fungsi fetchJobs). Tabel itu
 * diisi backend Fastify ketika pengguna menjalankan "Cari lowongan baru" atau mengimpor lowongan off-portal.
 * Memanggil:
 *   - src/components/JobCard.tsx : kartu satu lowongan. Tombol "Lamar dengan AI" di kartu memanggil prop `onApply`.
 *   - src/components/AIApplyModal.tsx : dibuka oleh handleApply. Modal ini memanggil
 *     src/services/aiApplicationService.ts, yang menjalankan `supabase.functions.invoke("generate-application")`, yaitu
 *     Supabase Edge Function (supabase/functions/generate-application/index.ts) yang memeriksa kuota bulanan, memanggil
 *     model AI, dan menyimpan draf ke tabel `ai_applications`. Sesudah draf jadi, modal mengajukannya ke antrean
 *     persetujuan lewat src/services/approvalService.ts (backend Fastify) dan pengguna menyetujuinya di /approvals.
 *   - src/components/AIJobScanner.tsx : panel "Cari lowongan baru"; memanggil backend lewat
 *     src/hooks/useAutomation.ts (useJobSearch, POST /api/automation/search) dan melaporkan hasilnya lewat `onComplete`.
 *   - src/components/OffPortalImportModal.tsx : impor lowongan dari poster, caption, atau tautan milik pengguna.
 *   - src/services/automationApi.ts (getAppliedStatus): penanda "sudah dilamar" per lowongan ke backend.
 *   - src/services/profileService.ts (getSkillSource): skill pengguna untuk skor kecocokan.
 *   - src/hooks/useSubscription.ts : sisa kuota draf AI bulan ini (lencana di kepala halaman).
 *   - Fungsi murni tanpa React: src/lib/jobFilters.ts (penyaring, pencarian, keadaan kosong), src/lib/matchScore.ts
 *     (skor kecocokan dan pengurutan), src/lib/appliedStatus.ts, src/lib/savedJob.ts, src/lib/jobSafety.ts,
 *     src/lib/applyChannel.ts. Kerangka tampilan: src/components/app/AppShell.tsx.
 *
 * ANALOGI LARAVEL/MYSQL
 * File ini gabungan `JobController@index` dan view Blade-nya, dengan satu perbedaan besar: query dijalankan di BROWSER
 * lewat supabase-js, bukan di server PHP. Keamanan datanya dipegang RLS (Row Level Security) di Postgres, mirip global
 * scope Eloquent yang dipaksa oleh database sendiri. `supabase.from("jobs").select("*").eq("status", "active")` setara
 * `Job::where('status', 'active')->get()`. "Lamar dengan AI" setara memanggil route API yang berisi satu aksi
 * controller, bedanya aksi itu hidup di Supabase Edge Function (server Deno milik Supabase), bukan di server Fastify.
 *
 * DAFTAR ISI
 *   - Route      : definisi rute /jobs (validasi query ?cari=, penjaga login, judul tab, komponen halaman).
 *   - FILTERS    : daftar tombol penyaring (Semua, Remote, Hybrid, ... Tersimpan).
 *   - JobsPage   : komponen halaman. Isinya (urut kemunculan):
 *       * state dan ref (useState, useRef, useMemo)
 *       * efek pemuatan: profil dan tersimpan (sekali), lowongan (tiap pencarian atau penyaring berubah), penanda
 *         "sudah dilamar" (tiap daftar lowongan berubah)
 *       * loadApplied, reloadApplied, loadProfileSkills, fetchJobs, fetchSavedJobs
 *       * toggleSaveJob, handleApply, handleJobUpdated
 *       * nilai turunan: matches, preSourceJobs, filteredJobs, shownJobs, emptyState, listView, strongMatches
 *       * JSX: kepala halaman, pemindai dan impor, kotak cari, tombol penyaring, banner ekstensi, daftar kartu, dua modal.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Bagaimana tombol "Lamar dengan AI" sampai ke Edge Function?
 *   J: JobCard memanggil `onApply` -> handleApply di file ini mengisi `selectedJob` dan menyalakan `showApplyModal` ->
 *      <AIApplyModal> dirender -> saat pengguna menekan buat draf, aiApplicationService.createDraftWithAnalysis memanggil
 *      `supabase.functions.invoke("generate-application", { body: { jobId, mode: "generate", tone } })`. Token login
 *      pengguna ikut otomatis, jadi Edge Function tahu siapa pemanggilnya. Kunci model AI tidak pernah ada di browser.
 *   T: Kenapa pencarian dijalankan di server (query Supabase) padahal ada juga pencarian di klien?
 *   J: Browser hanya memuat 200 lowongan terbaru (JOBS_PAGE_LIMIT). Kalau pencarian hanya di klien, kata kunci yang
 *      lowongannya ada di luar 200 itu tidak akan pernah ketemu. Maka kata kunci dan penyaring tempat kerja dikirim ke
 *      database. Pemeriksaan di klien tetap ada sebagai pemeriksa akhir, dan untuk penyaring yang bergantung pada
 *      pengguna (kecocokan 80%, Tersimpan).
 *   T: Untuk apa `fetchSeq`?
 *   J: Mencegah jawaban lama menimpa jawaban baru (race condition). Setiap permintaan baru menaikkan nomor urut; jawaban
 *      yang nomornya sudah tertinggal dibuang. Tanpa itu, mengetik cepat bisa menampilkan hasil kata kunci yang lama.
 *   T: Apa bedanya kotak cari dengan "Cari lowongan baru dari banyak situs"?
 *   J: Kotak cari menyaring lowongan yang SUDAH ada di tabel `jobs`. "Cari lowongan baru" memerintahkan backend mencari
 *      di portal karier, menyimpan hasilnya ke tabel `jobs`, lalu daftar hanya menampilkan hasil pencarian itu
 *      (dicocokkan lewat `external_url`) sampai pengguna menekan "Tampilkan semua lowongan".
 */

// TanStack Router (pustaka routing React; peran mirip routes/web.php Laravel, tetapi petanya berupa file di src/routes):
//  - createFileRoute : mendaftarkan file ini sebagai rute "/jobs".
//  - redirect        : fungsi yang LEMPAR pengalihan halaman (dipakai di beforeLoad).
//  - Link            : tautan pindah halaman tanpa memuat ulang browser (SPA), beda dengan <a href> biasa.
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
// Hook React (pustaka tampilan; komponen = fungsi yang mengembalikan JSX, yaitu HTML di dalam JavaScript):
//  - useState : variabel yang kalau diubah lewat fungsi pengubahnya membuat layar digambar ulang.
//  - useEffect: kode yang berjalan SETELAH layar tampil, dan diulang bila nilai di array dependensinya berubah.
//  - useMemo  : menyimpan hasil hitungan agar tidak dihitung ulang selama dependensinya sama.
//  - useRef   : kotak penyimpan { current } yang bertahan antar render dan TIDAK memicu gambar ulang saat diubah.
import { useState, useEffect, useMemo, useRef } from "react";
// sonner = pustaka notifikasi kecil (toast) di pojok layar; toast.success/toast.error. Toaster-nya dipasang di __root.tsx.
import { toast } from "sonner";
// Klien supabase-js tunggal (src/lib/supabase.ts): query tabel, cek sesi login. Berjalan di browser dengan kunci publik, jadi
// RLS Postgres yang membatasi data.
import { supabase } from "@/lib/supabase";
// Kerangka halaman setelah login (sidebar, header, tab bawah ponsel). Isi halaman ini dipasang sebagai `children`.
import AppShell from "@/components/app/AppShell";
// AIJobScanner = panel "Cari lowongan baru" (memanggil backend untuk mencari di banyak portal). `ScanFound` = tipe hasilnya:
// { urls, total, order?, outsideUrls?, hints? }. Impor `type` hanya tipe, hilang saat build.
import { AIJobScanner, type ScanFound } from "@/components/AIJobScanner";
// AIApplyModal = jendela "Lamar dengan AI": cek profil dan kuota, buat draf lewat Edge Function, sunting surat, ajukan persetujuan.
import { AIApplyModal } from "@/components/AIApplyModal";
// OffPortalImportModal = jendela untuk menyimpan lowongan dari poster, caption, atau tautan milik pengguna sendiri.
import { OffPortalImportModal } from "@/components/OffPortalImportModal";
// JobCard = kartu satu lowongan. `JobData` = tipe satu baris lowongan (bentuk baris tabel `jobs` beserta kolom turunan).
import { JobCard, type JobData } from "@/components/JobCard";
// ErrorState = kotak galat standar dengan tombol "Coba lagi".
import { ErrorState } from "@/components/ErrorState";
// lucide-react = pustaka ikon SVG; tiap nama (Search, Zap, Loader2 yang berputar, Brain, Target, BookmarkPlus) adalah komponen ikon.
import { Search, Zap, Loader2, Brain, Target, BookmarkPlus } from "lucide-react";
// describeError : mengubah galat teknis (Supabase, jaringan) menjadi kalimat Indonesia yang ramah (src/lib/authErrors.ts).
import { describeError } from "@/lib/authErrors";
// isMockMode : true bila VITE_MOCK_MODE="true" (mode demo dengan data contoh, tanpa server). Di production nilainya false.
import { isMockMode } from "@/lib/appConfig";
// buildSavedJobRow : membuat objek baris untuk tabel `saved_jobs` dari satu lowongan (isi kolom wajib company_name, role_title, platform).
import { buildSavedJobRow } from "@/lib/savedJob";
// Pengelompok kanal lamaran (src/lib/applyChannel.ts). classifyJobChannel menilai lowongan lewat portal login, formulir ATS, atau
// email; needsBrowserExtension dan runsExtensionFirst menandai kanal yang dikerjakan Ekstensi Browser (dipakai untuk banner panduan).
import { classifyJobChannel, needsBrowserExtension, runsExtensionFirst } from "@/lib/applyChannel";
// isHighRiskJob : true bila lowongan punya sinyal risiko tinggi (mis. pungutan biaya). Dipakai tombol "Sembunyikan indikasi berisiko".
import { isHighRiskJob } from "@/lib/jobSafety";
// Alamat halaman panduan ekstensi ("/bantuan#ekstensi") untuk tautan di banner.
import { EXTENSION_GUIDE_HREF } from "@/lib/extensionConnect";
// Fungsi murni penyaring dan pembantu daftar lowongan (src/lib/jobFilters.ts). Ringkasan tiap nama:
//  - visibleJobs / isVisibleJob : membuang baris uji (alamat localhost dan sejenisnya) dan sumber yang tidak didukung.
//  - SUPPORTED_PORTAL_SOURCES, OFF_PORTAL_SOURCES : daftar nilai platform_source yang boleh tampil (portal didukung, dan off-portal).
//  - jobSearchFilters : mengubah kata kunci menjadi filter `or` PostgREST (title/company/location ilike), satu filter per kata.
//  - matchesJobSearch : pencocokan kata kunci yang sama di sisi klien.
//  - matchesWorkplaceFilter, workplaceQueryFilter : penyaring Remote/Hybrid/Di kantor di klien dan versi server.
//  - matchesCareerLevelFilter : penyaring Magang, Fresh Grad, SMA/SMK.
//  - jobsEmptyState : teks dan tindakan untuk keadaan daftar kosong, menurut penyaring aktif.
//  - freshJobsFilter : filter `or` "tayang dalam 30 hari terakhir atau tanpa tanggal tayang".
//  - chunkList : memecah daftar menjadi potongan berukuran tetap. SCAN_URL_CHUNK = 40 URL per potongan.
//  - dedupeJobs : membuang lowongan kembar. jobsListView : memilih isi area daftar. jobsPageSubtitle : teks bawah judul.
//  - isExtensionBannerDismissed, dismissExtensionBanner : baca dan simpan "banner ekstensi sudah ditutup" di penyimpanan browser.
//  - JOBS_PAGE_LIMIT (200) : batas baris per muatan. SCANNER_BUTTON_LABEL : tulisan tombol pemindai.
//  - SOURCE_FILTER_ALL, jobSourceOptions, matchesSourceFilter, sourceFilterEmptyState : penyaring "Situs" (portal sumber).
import {
  // visibleJobs: membuang baris uji dan sumber yang tidak didukung dari daftar.
  visibleJobs,
  // SUPPORTED_PORTAL_SOURCES: daftar nilai platform_source portal yang didukung.
  SUPPORTED_PORTAL_SOURCES,
  // OFF_PORTAL_SOURCES: nilai platform_source untuk lowongan off-portal (link, poster, caption).
  OFF_PORTAL_SOURCES,
  // jobSearchFilters: mengubah kata kunci menjadi daftar filter `or` PostgREST, satu per kata.
  jobSearchFilters,
  // matchesJobSearch: pencocokan kata kunci yang sama di sisi klien.
  matchesJobSearch,
  // matchesWorkplaceFilter: penyaring Remote, Hybrid, Di kantor di klien.
  matchesWorkplaceFilter,
  // matchesCareerLevelFilter: penyaring Magang, Fresh Grad, SMA/SMK.
  matchesCareerLevelFilter,
  // workplaceQueryFilter: versi server dari penyaring tempat kerja.
  workplaceQueryFilter,
  // jobsEmptyState: teks dan tindakan untuk daftar kosong menurut penyaring aktif.
  jobsEmptyState,
  // freshJobsFilter: filter lowongan tayang 30 hari terakhir atau tanpa tanggal tayang.
  freshJobsFilter,
  // chunkList: memecah daftar menjadi potongan berukuran tetap.
  chunkList,
  // dedupeJobs: membuang lowongan kembar.
  dedupeJobs,
  // jobsListView: memilih isi area daftar (scanning, loading, error, list, empty).
  jobsListView,
  // jobsPageSubtitle: teks di bawah judul halaman.
  jobsPageSubtitle,
  // SCAN_URL_CHUNK: jumlah URL per potongan kueri (40).
  SCAN_URL_CHUNK,
  // isExtensionBannerDismissed: membaca penyimpanan browser, banner ekstensi sudah ditutup atau belum.
  isExtensionBannerDismissed,
  // dismissExtensionBanner: menyimpan bahwa banner ekstensi ditutup.
  dismissExtensionBanner,
  // JOBS_PAGE_LIMIT: batas baris per muatan (200).
  JOBS_PAGE_LIMIT,
  // SCANNER_BUTTON_LABEL: tulisan tombol pemindai.
  SCANNER_BUTTON_LABEL,
  // SOURCE_FILTER_ALL: nilai pilihan "semua situs".
  SOURCE_FILTER_ALL,
  // jobSourceOptions: pilihan penyaring Situs beserta jumlahnya.
  jobSourceOptions,
  // matchesSourceFilter: apakah satu lowongan cocok dengan situs yang dipilih.
  matchesSourceFilter,
  // sourceFilterEmptyState: teks kosong khusus bila penyaring Situs yang mengosongkan daftar.
  sourceFilterEmptyState,
// Fungsi saring dan urut lowongan di browser, dari src/lib/jobFilters.
} from "@/lib/jobFilters";
// Fungsi murni skor kecocokan (src/lib/matchScore.ts), dihitung di klien tanpa AI:
//  - HIGH_MATCH_THRESHOLD (80) : batas "Kecocokan tinggi".
//  - computeJobCardMatch : skor kartu = skill yang disebut lowongan DAN ada di profil / semua skill yang disebut lowongan.
//  - computeJobOrderScore : skor urutan gabungan (skill 65%, judul 15%, lokasi 10%, kebaruan 10%).
//  - hasUsableSkills, profileSkillList : merapikan daftar skill profil dan mengecek apakah ada yang bisa dipakai.
//  - sortByMatch : urut skor tinggi dulu. sortByScanOrder : urut mengikuti jawaban backend sesudah pencarian baru.
//  - JobMatch, ProfileRankContext : tipe hasil skor dan konteks profil (jabatan, lokasi) untuk pengurutan.
import {
  // HIGH_MATCH_THRESHOLD: batas skor "kecocokan tinggi" (80).
  HIGH_MATCH_THRESHOLD,
  // computeJobCardMatch: skor kecocokan untuk kartu.
  computeJobCardMatch,
  // computeJobOrderScore: skor gabungan untuk mengurutkan kartu.
  computeJobOrderScore,
  // hasUsableSkills: cek apakah profil punya skill yang bisa dipakai.
  hasUsableSkills,
  // profileSkillList: merapikan data skill profil menjadi daftar teks.
  profileSkillList,
  // sortByMatch: urut menurut skor tertinggi dulu.
  sortByMatch,
  // sortByScanOrder: urut mengikuti jawaban backend sesudah pencarian baru.
  sortByScanOrder,
  // JobMatch: tipe hasil skor satu lowongan (hanya tipe).
  type JobMatch,
  // ProfileRankContext: tipe konteks profil untuk pengurutan (hanya tipe).
  type ProfileRankContext,
// Fungsi hitung skor kecocokan, dari src/lib/matchScore.
} from "@/lib/matchScore";
// profileService : layanan data profil (src/services/profileService.ts). Di sini memakai getSkillSource (skill dan pengalaman pengguna).
import { profileService } from "@/services/profileService";
// automationApi : pembungkus panggilan HTTP ke backend Fastify (src/services/automationApi.ts). Di sini memakai getAppliedStatus.
import { automationApi } from "@/services/automationApi";
// APPLIED_LOAD_ERROR = pesan bila penanda "sudah dilamar" gagal dimuat. AppliedStatusMap = peta { id lowongan -> keterangan sudah dilamar }.
import { APPLIED_LOAD_ERROR, type AppliedStatusMap } from "@/lib/appliedStatus";
// useSubscription : hook yang membaca paket dan sisa kuota draf AI bulan ini dari database (src/hooks/useSubscription.ts).
import { useSubscription } from "@/hooks/useSubscription";
// Data contoh untuk mode demo saja (kedua nama dipakai hanya di cabang mode demo di efek pemuatan). Akun nyata tidak pernah
// menyentuhnya.
// Lowongan contoh dan id tersimpan hanya untuk mode demo eksplisit (VITE_MOCK_MODE=true).
import { mockJobs as mockJobsData, mockSavedJobIds } from "@/mocks/mockData";
// loginSearchWithRedirect : menyusun query `?redirect=/jobs` untuk /login dan memvalidasinya agar tidak bisa dipakai membuka
// situs lain (open redirect). Lihat src/lib/authRedirect.ts.
import { loginSearchWithRedirect } from "@/lib/authRedirect";

/**
 * Route : definisi rute "/jobs" (string ini harus sama dengan nama file; dibuat otomatis oleh generator router).
 *
 * Opsi yang dipakai:
 *   - validateSearch : memeriksa query string URL. Menerima `?cari=<teks>` dan mengembalikan objek `{ cari }` bila teksnya
 *                      string tidak kosong; selain itu `{}`. Mirip `$request->validate()` untuk query. Hasilnya diambil
 *                      halaman lewat `Route.useSearch()`. Tidak ditemukan tautan di src yang menyetel `cari`; kemungkinan
 *                      untuk tautan langsung atau penanda halaman (alasan pastinya tidak tercatat di kode).
 *   - beforeLoad     : penjaga login, jalan SEBELUM halaman digambar.
 *   - head           : judul tab browser.
 *   - component      : JobsPage.
 *
 * Kalau diubah: menghapus validateSearch membuat `?cari=` tidak dikenali (kotak cari tidak terisi dari URL); menghapus
 * beforeLoad membuat halaman terbuka tanpa login (data tetap dilindungi RLS, tetapi layar kosong).
 */
// Mendaftarkan rute /jobs. `createFileRoute(path)(opsi)`: pembuat rute dulu, lalu objek opsinya.
export const Route = createFileRoute("/jobs")({
  // Tipe kembalian `{ cari?: string }` : properti `cari` boleh tidak ada. `typeof x === "string" && x.trim()` : string yang
  // setelah dipangkas spasinya tidak kosong. Bentuk `a ? b : c` mengembalikan objek berisi cari bila lolos, atau objek kosong.
  validateSearch: (search: Record<string, unknown>): { cari?: string } =>
    // Kondisi: cari berupa string dan tidak kosong setelah dipangkas; bila ya kembalikan { cari }, kalau tidak objek kosong.
    typeof search.cari === "string" && search.cari.trim() ? { cari: search.cari } : {},
  // Async karena membaca sesi butuh `await`. Mode demo langsung lolos. Selain itu getSession() membaca sesi login yang tersimpan
  // di browser; `{ data: { session } }` = destructuring bersarang untuk mengambil data.session. Tanpa sesi, `throw redirect(...)`
  // memutus pemuatan dan membuka /login membawa `?redirect=` berisi alamat sekarang bila aman, supaya setelah login pengguna kembali.
  beforeLoad: async ({ location }) => {
    // Mode demo tidak butuh login.
    if (isMockMode()) return;
    // Baca sesi login dari klien Supabase; `{ data: { session } }` mengambil data.session.
    const { data: { session } } = await supabase.auth.getSession();
    // Tanpa sesi: lempar redirect ke /login membawa alamat asal.
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // head: judul tab browser.
  head: () => ({ meta: [{ title: "Lowongan — Applify" }] }),
  // component: fungsi penggambar halaman.
  component: JobsPage,
});

/**
 * FILTERS : daftar tombol penyaring di bawah kotak cari. `key` = nilai yang disimpan di state activeFilter dan dibaca
 * penyaring; `label` = tulisan di tombol. Penjelasan tiap kunci:
 *   - all                        : tanpa penyaring tambahan.
 *   - remote, hybrid, onsite     : tempat kerja. Dijalankan di server (workplaceQueryFilter) dan diperiksa lagi di klien.
 *   - internship, fresh-grad, sma-smk : jenjang karier, dideteksi di klien (matchesCareerLevelFilter).
 *   - high-match                 : kecocokan >= HIGH_MATCH_THRESHOLD (80), dihitung di klien karena skornya per pengguna.
 *   - saved                      : hanya lowongan yang ada di tabel saved_jobs milik pengguna.
 *
 * `as const` membuat daftar ini dibaca-saja dan setiap string menjadi tipe literal (bukan sekadar string). Itu yang
 * memungkinkan tipe `(typeof FILTERS)[number]["key"]` di bawah menjadi gabungan persis "all" | "remote" | ... | "saved".
 *
 * Kalau diubah: menambah tombol baru butuh kunci baru yang dipahami penyaring di preSourceJobs; kunci yang tidak dikenali
 * penyaring tidak meloloskan satu pun lowongan.
 */
const FILTERS = [
  // Tombol "Semua": tanpa penyaring tambahan.
  { key: "all", label: "Semua" },
  // Tombol Remote.
  { key: "remote", label: "Remote" },
  // Tombol Hybrid.
  { key: "hybrid", label: "Hybrid" },
  // Tombol Di kantor.
  { key: "onsite", label: "Di kantor" },
  // Tombol Magang.
  { key: "internship", label: "Magang" },
  // Tombol Fresh Grad.
  { key: "fresh-grad", label: "Fresh Grad" },
  // Tombol SMA/SMK.
  { key: "sma-smk", label: "SMA/SMK" },
  // Tombol kecocokan tinggi (skor 80 ke atas).
  { key: "high-match", label: "Kecocokan 80% ke atas" },
  // Tombol lowongan tersimpan.
  { key: "saved", label: "Tersimpan" },
// `as const` membuat daftar filter ini tetap dan kuncinya bertipe teks persis.
] as const;

/**
 * JobsPage : komponen halaman /jobs.
 *
 * Tanpa props. Nilai kembali: elemen React (pohon tampilan) dibungkus <AppShell>.
 *
 * STATE (variabel useState dan useRef) dan artinya:
 *   - jobs            : lowongan yang termuat dari server (maksimal 200), sesudah dibuang yang kembar dan yang baris uji.
 *   - savedJobs       : Set id lowongan yang disimpan pengguna (dari tabel saved_jobs). savedLoadFailed = gagal membacanya.
 *   - loading         : pemuatan awal. fetching: ada kueri yang sedang berjalan (pencarian atau penyaring berubah).
 *   - searchQuery     : isi kotak cari. activeFilter: tombol penyaring aktif. hideRiskyJobs: tombol "Sembunyikan indikasi berisiko".
 *   - sourceFilter    : pilihan "Situs". showScanner, scanning, scanResult: panel dan hasil "Cari lowongan baru".
 *   - pageFull        : server mengembalikan satu halaman penuh (200), jadi mungkin masih ada lowongan lain.
 *   - showOffPortalModal, showApplyModal, selectedJob : modal impor dan modal "Lamar dengan AI" beserta lowongannya.
 *   - loadError, skillsError, appliedError : pesan galat tiga sumber data berbeda (daftar lowongan, skill profil, penanda dilamar).
 *   - profileSkills, profileRankCtx : skill profil (null = belum dimuat atau gagal) dan jabatan serta lokasi untuk pengurutan.
 *   - heldScores      : skor lama yang "menahan" urutan kartu agar tidak melompat saat detail lowongan melengkapi skornya.
 *   - applied         : peta penanda "sudah dilamar" per lowongan dari backend.
 *   - ref fetchSeq, appliedSeq : nomor urut permintaan (penjaga jawaban basi). ref detailAttempts: id lowongan yang detailnya sudah diminta.
 *
 * LANGKAH KERJA
 *   1. Sekali saat halaman dibuka: muat skill profil dan daftar tersimpan (atau isi data contoh di mode demo).
 *   2. Tiap searchQuery, activeFilter, atau scanResult berubah: tunda lalu fetchJobs (kueri ke tabel jobs di server).
 *   3. Tiap daftar lowongan berubah: tanya backend penanda "sudah dilamar" untuk semua id sekaligus.
 *   4. Setiap render: hitung skor, saring di klien, urutkan, pilih isi area daftar (jobsListView), lalu gambar.
 *   5. Klik "Lamar dengan AI": buka modal; modal membuat draf dan mengajukan persetujuan; kartu diperbarui lewat callback.
 *
 * Kasus tepi: skill profil gagal dimuat -> skor tidak dihitung dan ada kotak galat "Coba lagi"; daftar lowongan gagal ->
 * ErrorState; tidak ada hasil -> teks kosong khusus penyaring aktif.
 * Efek samping: membaca tabel jobs, saved_jobs, profiles, user_skills, work_experiences; menulis (INSERT dan DELETE) ke
 * saved_jobs saat pengguna menyimpan atau melepas lowongan; memanggil backend (applied-status); TIDAK mengirim lamaran.
 *
 * Kalau diubah: mengganti 350 ms (jeda ketik) mengubah seberapa cepat kueri dikirim; menghapus pengecekan `seq` membuat
 * jawaban lama bisa menimpa jawaban baru; mengganti HIGH_MATCH_THRESHOLD mengubah isi penyaring "Kecocokan 80% ke atas"
 * dan lencana "kecocokan tinggi".
 */
function JobsPage() {
  // Route.useSearch() membaca hasil validateSearch di atas. Destructuring `{ cari }` mengambil properti cari (bisa undefined).
  const { cari } = Route.useSearch();
  // `useState<JobData[]>([])` : <...> adalah tipe generik (daftar JobData), nilai awal daftar kosong.
  const [jobs, setJobs] = useState<JobData[]>([]);
  // Set = kumpulan nilai unik; dipakai karena yang dicek hanya "id ini ada atau tidak" (`has`).
  const [savedJobs, setSavedJobs] = useState<Set<string>>(new Set());
  // Gagal memuat daftar tersimpan: filter "Tersimpan" yang kosong belum tentu berarti belum ada yang disimpan.
  const [savedLoadFailed, setSavedLoadFailed] = useState(false);
  // loading = true sampai kueri lowongan pertama selesai (sukses atau gagal). Mengatur layar "Memuat lowongan...".
  const [loading, setLoading] = useState(true);
  // Ada kueri yang sedang berjalan (pencarian atau penyaring berubah). Hasil lama tidak boleh menimpa yang lebih baru.
  const [fetching, setFetching] = useState(false);
  // fetchSeq : nomor urut permintaan lowongan. Berupa ref (bukan state) karena hanya dibandingkan di dalam fungsi async dan
  // tidak perlu menggambar ulang layar.
  const fetchSeq = useRef(0);
  // Nilai awal kotak cari diambil dari ?cari= bila ada. `cari ?? ""` : pakai cari, kecuali undefined atau null maka "".
  const [searchQuery, setSearchQuery] = useState(cari ?? "");
  // Tipe `(typeof FILTERS)[number]["key"]` = gabungan literal semua kunci FILTERS; nilai awal "all".
  const [activeFilter, setActiveFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  // hideRiskyJobs: true bila tombol "Sembunyikan indikasi berisiko" aktif.
  const [hideRiskyJobs, setHideRiskyJobs] = useState(false);
  // sourceFilter menyimpan portal sumber yang dipilih ("all" = semua) dan tidak dikirim ke server: dijalankan di klien.
  // STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah
  // Penyaring Situs (portal sumber), dijalankan di klien atas lowongan yang termuat: pilihan dan jumlahnya diambil dari data itu.
  const [sourceFilter, setSourceFilter] = useState<string>(SOURCE_FILTER_ALL);

  // Efek penyelaras: bila ?cari= berubah (mis. pengguna berpindah ke /jobs?cari=qa saat halaman sudah terbuka), kotak cari ikut.
  // Dependensi [cari]: jalan saat pertama dan tiap nilai cari berubah.
  useEffect(() => {
    // Salin cari ke kotak cari hanya bila ada (bukan undefined).
    if (cari !== undefined) setSearchQuery(cari);
  // Dependensi [cari]: bila ?cari= di URL berubah, isi kotak cari ikut diganti. Kalau array dikosongkan, hanya nilai pertama yang dipakai.
  }, [cari]);
  // showScanner : panel pemindai terlihat atau tersembunyi (tombol "Cari lowongan baru dari banyak situs").
  const [showScanner, setShowScanner] = useState(false);
  // STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
  // "Cari lowongan baru" sedang berjalan. Selama itu kartu hasil pencarian sebelumnya disembunyikan (jobsListView).
  const [scanning, setScanning] = useState(false);
  // Server mengembalikan satu halaman penuh: mungkin masih ada lowongan lain di luar yang termuat.
  const [pageFull, setPageFull] = useState(false);
  // Hasil "Cari Sekarang" terakhir. Selama terisi, daftar hanya memuat lowongan dengan external_url dari hasil itu.
  const [scanResult, setScanResult] = useState<ScanFound | null>(null);
  // Modal "Impor Poster / Link Off-Portal" terbuka atau tidak.
  const [showOffPortalModal, setShowOffPortalModal] = useState(false);
  // Inisialisasi malas: useState menerima FUNGSI `() => isExtensionBannerDismissed()` yang dipanggil sekali saat pertama dirender
  // untuk membaca penyimpanan browser (true bila banner panduan ekstensi pernah ditutup).
  const [extensionBannerDismissed, setExtensionBannerDismissed] = useState<boolean>(() => isExtensionBannerDismissed());
  // Modal AI Apply terbuka atau tidak, dan lowongan yang sedang dilamar. `JobData | null` = bisa kosong bila belum ada pilihan.
  const [showApplyModal, setShowApplyModal] = useState(false);
  // selectedJob: lowongan yang sedang dilamar di modal (null = belum ada).
  const [selectedJob, setSelectedJob] = useState<JobData | null>(null);
  // loadError: pesan galat pemuatan daftar lowongan (string kosong = tidak ada galat).
  const [loadError, setLoadError] = useState("");
  // Skill profil untuk skor kecocokan per pengguna. null = belum dimuat atau gagal (lihat skillsError).
  const [profileSkills, setProfileSkills] = useState<string[] | null>(null);
  // profileRankCtx: jabatan dan lokasi profil untuk bobot pengurutan; awalnya objek kosong.
  const [profileRankCtx, setProfileRankCtx] = useState<ProfileRankContext>({});
  // skillsError: pesan galat bila skill profil gagal dimuat.
  const [skillsError, setSkillsError] = useState("");
  // useRef(new Set()) menyimpan himpunan yang sama di semua render; JobCard menambahinya tanpa memicu gambar ulang halaman.
  // Id lowongan yang detail lengkapnya sudah diminta ke server (satu kali per lowongan), dan skor lama yang menahan urutan.
  const detailAttempts = useRef(new Set<string>());
  // heldScores: Map id lowongan ke skor yang ditahan supaya urutan kartu tidak melompat.
  const [heldScores, setHeldScores] = useState<Map<string, number | null>>(new Map());
  // Hook useSubscription mengembalikan objek; destructuring `{ quota: draftQuota, reload: reloadQuota }` mengambil dua bagiannya
  // dan menamainya ulang. reloadQuota dipanggil sesudah draf dibuat agar angka "draf AI tersisa" di kepala halaman segar.
  // Kuota draf AI bulan ini dibaca dari database (get_quota_status). null = belum diketahui, jadi tidak ditampilkan.
  const { quota: draftQuota, reload: reloadQuota } = useSubscription();
  // `applied` : peta { id lowongan -> keterangan sudah dilamar }. Awalnya kosong. appliedSeq : nomor urut penjaga jawaban basi.
  // STATUS UAT-023: SELESAI | unit+integrasi LOLOS (tests/appliedStatus.test.ts, tests/e2e/jobs-applied.spec.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs: Dexa Group dan Metrodata bertanda sudah dilamar, 7 kartu Dexa lain bertanda perusahaan sama, bukti vault 51) | BEKU: jangan ubah
  // Penanda sudah dilamar per lowongan (POST /api/jobs/applied-status, satu panggilan untuk seluruh daftar). Kunci = daftar id,
  // jadi detail yang dilengkapi server (mengganti baris dengan id sama) tidak memicu panggilan ulang.
  const [applied, setApplied] = useState<AppliedStatusMap>({});
  // appliedError: pesan galat bila penanda sudah dilamar gagal dimuat.
  const [appliedError, setAppliedError] = useState("");
  // appliedSeq: nomor urut permintaan penanda sudah dilamar (penjaga jawaban basi).
  const appliedSeq = useRef(0);
  // useMemo(fungsi, [jobs]) : menghitung "id1,id2,id3" sekali per perubahan `jobs`. String ini dipakai sebagai dependensi efek di
  // bawah, karena membandingkan teks lebih murah dan lebih stabil daripada membandingkan seluruh daftar.
  const jobIdsKey = useMemo(() => jobs.map((j) => j.id).join(","), [jobs]);

  // EFEK 1 (hanya sekali, dependensi `[]` = kosong): memuat skill profil, lalu di mode demo mengisi data contoh dan berhenti
  // (return); di mode nyata memuat daftar tersimpan. Daftar lowongan sendiri dimuat oleh EFEK 2 di bawah, bukan di sini.
  useEffect(() => {
    // Muat skill profil (fungsi didefinisikan di bawah; efek jalan sesudah halaman digambar).
    loadProfileSkills();
    // Mode demo: pakai data contoh.
    if (isMockMode()) {
      setJobs(mockJobsData as JobData[]);
      // Isi daftar tersimpan dengan id contoh.
      setSavedJobs(new Set(mockSavedJobIds));
      // Matikan layar Memuat.
      setLoading(false);
      // Berhenti di sini, tidak perlu memanggil server.
      return;
    }
    // Mode nyata: baca daftar lowongan tersimpan dari Supabase.
    fetchSavedJobs();
  // Dependensi [] = sekali saat halaman dibuka: muat skill profil dan daftar lowongan tersimpan. Seperti query awal di method controller index().
  }, []);

  // EFEK 2 (komentar lama di bawah menjelaskan alasannya): memuat lowongan dari server. Dependensi [searchQuery, activeFilter,
  // scanResult] : jalan saat pertama dibuka (itulah pemuatan awal) dan setiap kali salah satunya berubah. Isinya "debounce":
  // menunggu 350 ms sesudah ketikan terakhir sebelum bertanya ke server, supaya mengetik "frontend" tidak menembakkan delapan
  // kueri. Kembalian efek (clearTimeout) adalah fungsi pembersih: sebelum efek jalan lagi, jadwal lama dibatalkan.
  // Pencarian dan penyaring tempat kerja (Remote, Hybrid, Di kantor) dijalankan di server, bukan hanya pada lowongan
  // yang sudah termuat. Tanpa ini, mencari "frontend" kosong bila 100 lowongan terbaru kebetulan bidang lain
  // (uji klik 2026-11-19), dan Remote kosong karena hampir semua lowongan remote ada di luar 200 terbaru.
  // Penyaring 80% tetap di klien: skornya per pengguna.
  useEffect(() => {
    // Mode demo memakai data contoh dari EFEK 1, jadi tidak ada kueri ke server.
    if (isMockMode()) return;
    // Pencarian atau penyaring berubah: daftar yang tampil sudah milik penyaring sebelumnya (mis. kosong karena Remote).
    // Tandai "memperbarui" sekarang juga, jangan menunggu jeda ketik 350 ms, supaya klik "Semua" tidak tampak gagal
    // melepas Remote selama jawaban baru belum datang (uji E2E production 26 November 2026).
    setFetching(true);
    // Jawaban kueri sebelumnya yang masih di jalan tidak boleh menimpa daftar sebelum kueri baru dikirim.
    fetchSeq.current += 1;
    // setTimeout(fungsi, ms) menjadwalkan fetchJobs. Kata kunci kosong tidak ditunda (0 ms): menekan penyaring terasa langsung.
    const t = setTimeout(() => fetchJobs(searchQuery), searchQuery ? 350 : 0);
    // Pembersih: bila efek diulang atau halaman ditutup sebelum 350 ms, jadwal yang belum jalan dibatalkan.
    return () => clearTimeout(t);
  // Dependensi [searchQuery, activeFilter, scanResult]: tiap kata cari, filter, atau hasil pindai berubah, lowongan diambil ulang. setTimeout 350 ms = debounce (menunggu pengguna berhenti mengetik); `return () => clearTimeout(t)` membatalkan jadwal lama. Kalau diubah: tanpa clearTimeout setiap huruf mengirim satu query.
  }, [searchQuery, activeFilter, scanResult]);

  /**
   * loadApplied : meminta ke backend penanda "sudah dilamar" untuk sekumpulan id lowongan.
   * Parameter ids: id lowongan yang sedang tampil. Tanpa nilai kembali (hasilnya disimpan ke state applied).
   * Panggilan jaringan: automationApi.getAppliedStatus (POST /api/jobs/applied-status, satu panggilan untuk seluruh daftar).
   * Penjaga basi: nomor `seq` dibandingkan dengan appliedSeq.current setelah await; bila sudah ada permintaan lebih baru,
   * jawaban ini dibuang. Gagal: penanda lama dipertahankan dan appliedError diisi supaya pengguna tahu daftar mungkin belum lengkap.
   * Kalau diubah: menghapus pengecekan seq membuat jawaban lama bisa menimpa yang baru.
   */
  const loadApplied = async (ids: string[]) => {
    // `++appliedSeq.current` menaikkan angka dulu lalu memakai nilai barunya (awalan ++); seq tetap milik permintaan ini.
    const seq = ++appliedSeq.current;
    // try: galat jaringan atau backend ditangkap di catch di bawah.
    try {
      // await = tunggu jawaban jaringan tanpa membekukan layar.
      const map = await automationApi.getAppliedStatus(ids);
      // Bila sudah ada permintaan yang lebih baru, buang jawaban ini.
      if (seq !== appliedSeq.current) return;
      // Simpan peta penanda sudah dilamar.
      setApplied(map);
      // Hapus pesan galat lama.
      setAppliedError("");
    // Tanda sudah dilamar gagal dibaca: hanya diberi peringatan.
    } catch (err) {
      // Galat memuat tanda "sudah dilamar": daftar lowongan tetap tampil.
      // Bila sudah ada permintaan yang lebih baru, buang galat ini juga.
      if (seq !== appliedSeq.current) return;
      // Catat galat di console developer.
      console.error("Error loading applied status:", err);
      // Penanda lama dipertahankan (fakta lamaran tidak berubah), tetapi pengguna diberi tahu bahwa daftar mungkin belum lengkap.
      setAppliedError(APPLIED_LOAD_ERROR);
    }
  };
  // Dipanggil dari tombol "Coba lagi" di kotak galat dan dari callback modal. `void` membuang Promise secara sengaja (tidak ditunggu).
  const reloadApplied = () => {
    // Mode demo atau daftar kosong: tidak ada yang perlu ditanyakan.
    if (isMockMode() || jobs.length === 0) return;
    // Panggil loadApplied dengan semua id lowongan yang tampil; `void` = tidak menunggu hasilnya.
    void loadApplied(jobs.map((j) => j.id));
  };
  // EFEK 3: penanda "sudah dilamar". Dependensi [jobIdsKey]: jalan saat kumpulan id lowongan berubah. Jeda 250 ms karena mengetik di
  // kotak cari mengganti daftar berkali-kali. Bila daftar kosong, peta dikosongkan dan appliedSeq dinaikkan supaya jawaban yang
  // masih di jalan dibuang.
  useEffect(() => {
    // Mode demo atau daftar kosong: tidak ada yang perlu ditanyakan ke backend.
    if (isMockMode() || jobs.length === 0) {
      // Naikkan nomor urut supaya jawaban yang masih di jalan dibuang.
      appliedSeq.current += 1;
      // Kosongkan peta penanda.
      setApplied({});
      // Hapus pesan galat.
      setAppliedError("");
      // Selesai, jangan jadwalkan panggilan.
      return;
    }
    // Jeda pendek: mengetik di kotak cari mengganti daftar berkali-kali, panggilan yang usang tidak perlu dikirim.
    const ids = jobs.map((j) => j.id);
    // `void` di depan pemanggilan = sengaja tidak menunggu hasil Promise.
    const t = setTimeout(() => void loadApplied(ids), 250);
    // Pembersih: batalkan jadwal bila efek diulang atau halaman ditutup.
    return () => clearTimeout(t);
  // Dependensi [jobIdsKey] (gabungan id lowongan dalam satu teks): dijalankan hanya bila isi daftar benar-benar berganti, bukan setiap render.
  }, [jobIdsKey]);

  /**
   * loadProfileSkills : memuat skill profil pengguna untuk skor kecocokan, plus jabatan dan lokasi untuk pengurutan.
   *
   * Tanpa parameter dan tanpa nilai kembali; hasilnya masuk ke state profileSkills dan profileRankCtx.
   * Langkah: (1) kosongkan galat lama; (2) tentukan id pengguna (di mode demo "mock-user"; selain itu supabase.auth.getUser,
   * yang menanyakan ke server Auth, dan melempar galat bila tidak login); (3) profileService.getSkillSource membaca skill
   * dan pengalaman, lalu profileSkillList meratakannya menjadi daftar teks; (4) bukan mode demo: baca satu baris profil
   * `SELECT current_title, location FROM profiles WHERE id = :uid LIMIT 1` untuk bobot judul dan lokasi.
   * Kasus tepi: gagal membaca jabatan dan lokasi diabaikan (hanya mengurangi akurasi urutan). Gagal membaca skill ->
   * profileSkills = null dan skillsError terisi; skor tidak dihitung (bukan dianggap "tanpa skill").
   * Kalau diubah: mengganti null menjadi [] pada catch akan membuat profil yang gagal dibaca terlihat sebagai "tanpa skill".
   */
  // Skill dari user_skills dan skills_used di pengalaman. Gagal memuat bukan berarti "tanpa skill": galatnya
  // ditampilkan dan skor tidak dihitung.
  const loadProfileSkills = async () => {
    // try: galat membaca skill ditangkap di catch di bawah.
    try {
      // Hapus pesan galat lama.
      setSkillsError("");
      // Cadangan id untuk mode demo; di mode nyata ditimpa id pengguna sungguhan.
      let userId = "mock-user";
      // Mode nyata: ambil id pengguna dari server Auth.
      if (!isMockMode()) {
        // Destructuring bersarang: supabase.auth.getUser() mengembalikan { data: { user }, error }; hanya `user` yang diambil.
        const { data: { user } } = await supabase.auth.getUser();
        // Tanpa pengguna login, lempar galat (ditangkap catch di bawah).
        if (!user) throw new Error("Not authenticated");
        // Pakai id pengguna sungguhan.
        userId = user.id;
      }
      // Ambil skill dan pengalaman dari profileService, ratakan jadi daftar teks, simpan ke state.
      setProfileSkills(profileSkillList(await profileService.getSkillSource(userId)));
      // Bukan mode demo: baca jabatan dan lokasi profil.
      if (!isMockMode()) {
        // try: galat bagian opsional ini diabaikan.
        try {
          // Padanan SQL: SELECT current_title, location FROM profiles WHERE id = :uid LIMIT 1. maybeSingle = nol atau satu baris.
          // Padanan Eloquent: `Profile::where('id', $userId)->first(['current_title', 'location'])`. Kalau diubah: galat ditelan oleh try di sekitarnya, jadi kueri yang gagal hanya membuat peringkat lowongan tanpa jabatan dan lokasi (bukan error di layar).
          // SQL: SELECT current_title, location FROM profiles WHERE id = :userId LIMIT 1;
          // Eloquent: Profile::where('id', $userId)->first(['current_title','location']);
          const { data } = await supabase
            // from = nama tabel.
            .from("profiles")
            // select = kolom yang diambil.
            .select("current_title, location")
            // eq = syarat WHERE kolom = nilai.
            .eq("id", userId)
            // maybeSingle: hasilnya satu objek atau null, tidak galat bila kosong (seperti first()). Cara lain: .limit(1) lalu ambil elemen ke-0.
            .maybeSingle();
          // `?? null` : bila kolom undefined, jadikan null. Halaman tetap bisa mengurutkan lowongan tanpa data ini.
          if (data) setProfileRankCtx({ currentTitle: data.current_title ?? null, location: data.location ?? null });
        // Lokasi dan jabatan hanya pelengkap urutan, jadi galatnya diabaikan.
        } catch {
          // Abaikan bila metadata profil opsional untuk ranking gagal dimuat
        }
      }
    // Pemuatan skill profil gagal: pencarian tetap bisa dipakai tanpa skor kecocokan.
    } catch (err) {
      // Galat memuat skill profil ditangkap di sini.
      // Catat galat di console developer.
      console.error("Error loading profile skills:", err);
      // Skill dianggap belum termuat (null), bukan "tanpa skill".
      setProfileSkills(null);
      // Isi pesan galat ramah pengguna.
      setSkillsError(`Kecocokan belum bisa dihitung. ${describeError(err, "Skill di profilmu belum bisa dimuat.")}`);
    }
  };

  /**
   * fetchJobs : memuat daftar lowongan dari tabel `jobs` di Supabase sesuai kotak cari dan penyaring.
   *
   * Parameter: search (teks kotak cari, bawaan ""). Tanpa nilai kembali; hasilnya ke state jobs, pageFull, loadError.
   *
   * Dua jalur:
   *   A. Jalur biasa (scanResult kosong): satu kueri, 200 lowongan terbaru yang masih segar.
   *   B. Jalur hasil pencarian (scanResult terisi): hanya lowongan yang external_url-nya ada di hasil "Cari lowongan baru",
   *      dalam potongan 40 URL per kueri supaya alamat permintaan tidak kepanjangan, digabung dan dibuang kembarnya.
   * Padanan SQL jalur A:
   *   SELECT * FROM jobs
   *   WHERE status = 'active'
   *     AND platform_source IN (portal yang didukung ..., 'off_portal_link', 'off_portal_poster', 'off_portal_caption')
   *     AND (external_url IS NOT NULL OR platform_source IN (tiga sumber off-portal))
   *     AND (judul/perusahaan/lokasi cocok kata 1) AND (cocok kata 2) ...   -- satu .or() per kata kunci
   *     AND (filter tempat kerja)                                           -- bila Remote/Hybrid/Di kantor aktif
   *     AND (posted_at >= tanggal 30 hari lalu OR posted_at IS NULL)
   *   ORDER BY created_at DESC LIMIT 200;
   * Jalur B memakai kueri yang sama tanpa filter kesegaran dan ORDER, ditambah `AND external_url IN (...)`.
   *
   * Penjaga basi: `seq` diambil di awal. Sesudah await, bila fetchSeq.current sudah berubah (kueri lebih baru berjalan),
   * jawaban ini dibuang. Hal yang sama di catch dan di finally supaya yang basi tidak mematikan indikator "memuat" milik yang baru.
   * Kasus tepi: galat satu potongan jalur B dilempar sebagai galat seluruhnya; galat apa pun mengosongkan daftar dan mengisi loadError.
   * Efek samping: hanya membaca. Mengubah state jobs, pageFull, heldScores, loadError, loading, fetching.
   *
   * Kalau diubah: menghapus `visibleJobs` membuat baris uji (localhost dan sejenisnya) ikut tampil; menghapus dedupeJobs
   * memunculkan kartu kembar; mengganti `.in("platform_source", ...)` mengubah portal mana yang boleh tampil.
   */
  const fetchJobs = async (search = "") => {
    // Naikkan nomor urut dan simpan nomor milik permintaan ini. Jawaban dari permintaan lain yang nomornya tertinggal akan dibuang.
    const seq = ++fetchSeq.current;
    // Nyalakan penanda "sedang memperbarui".
    setFetching(true);
    // try: galat server ditangkap di catch di bawah.
    try {
      // Hapus pesan galat lama.
      setLoadError("");
      // `scanResult?.urls ?? null` : daftar alamat hasil pencarian terakhir bila ada, kalau tidak null (jalur biasa).
      const scanUrls = scanResult?.urls ?? null;
      // buildQuery membangun kueri DASAR yang sama untuk kedua jalur. Dibuat sebagai fungsi supaya jalur B bisa memanggilnya
      // berkali-kali (satu per potongan URL) dengan objek kueri yang segar.
      const buildQuery = () => {
        // PostgREST (lapisan API Supabase) menerjemahkan rantai ini menjadi query SQL: from = FROM, select("*") = SELECT *, eq = WHERE
        // kolom = nilai, in = IN (...), or("a,b") = (a OR b). Beberapa .or() dihubungkan DAN.
        // Rantai kueri lowongan. Padanan SQL gabungan: SELECT * FROM jobs WHERE status = 'active' AND platform_source IN (...) AND (external_url IS NOT NULL OR platform_source IN ('off_portal_link', 'off_portal_poster', 'off_portal_caption')). Cara lain: satu fungsi SQL (RPC) yang membungkus syarat tetap, atau menyaring di klien (boros). Kalau diubah: menghapus `.eq("status", "active")` memunculkan lowongan nonaktif; menghapus `.in("platform_source", ...)` memunculkan lowongan dari sumber yang tidak didukung; menghapus `.or("external_url.not.is.null,...")` memunculkan lowongan tanpa alamat yang tidak bisa dilamar.
        let query = supabase
          // FROM jobs.
          .from("jobs")
          // SELECT *.
          .select("*")
          // WHERE status = 'active'.
          .eq("status", "active")
          // Hanya enam portal yang didukung dan lowongan off-portal milik pengguna (lib/jobFilters.ts).
          .in("platform_source", [...SUPPORTED_PORTAL_SOURCES, ...OFF_PORTAL_SOURCES])
          // Lowongan portal butuh alamat; lowongan pribadi off-portal boleh khusus email HR (external_url null).
          .or("external_url.not.is.null,platform_source.in.(off_portal_link,off_portal_poster,off_portal_caption)");
        // Satu .or() per kata kunci; hasilnya DAN antar kata. `for ... of` meloop daftar filter, `query = query.or(...)` menambah syaratnya.
        for (const filter of jobSearchFilters(search)) query = query.or(filter);
        // Penyaring tempat kerja: saringan `or` tambahan, DAN dengan saringan lain (lib/jobFilters.ts).
        const workplaceFilter = workplaceQueryFilter(activeFilter);
        if (workplaceFilter) query = query.or(workplaceFilter);
        // Kembalikan objek kueri (belum dijalankan; baru dikirim saat di-`await`).
        return query;
      };
      // Dua variabel hasil. `JobData[] | null` = daftar atau null. `error` bertipe unknown karena bisa berupa objek galat Postgrest.
      let data: JobData[] | null;
      // error: galat dari server, awalnya null.
      let error: unknown = null;
      // Cabang: ada hasil pencarian terakhir (jalur B) atau tidak (jalur A, di bawah).
      if (scanUrls) {
        // Promise.all menjalankan semua potongan SECARA PARALEL dan menunggu semuanya. chunkList memecah daftar URL menjadi
        // potongan 40; tiap potongan menjadi satu kueri dengan syarat tambahan `external_url IN (potongan)`.
        // Hanya hasil "Cari Sekarang" terakhir, dicocokkan lewat external_url. Saringan umur tayang tidak dipakai:
        // lowongan itu baru saja ditemukan aktif di situs asal.
        // SQL gambaran query ini: SELECT * FROM jobs WHERE status = 'active' AND platform_source IN (...) AND external_url IN (:urls) LIMIT :n;
        // Eloquent: Job::where('status','active')->whereIn('platform_source',$sumber)->whereIn('external_url',$urls)->limit($n)->get();
        const parts = await Promise.all(
          // Tiap potongan URL menjadi satu kueri: `external_url IN (potongan)` dengan LIMIT 200.
          chunkList(scanUrls, SCAN_URL_CHUNK).map((urls) => buildQuery().in("external_url", urls).limit(JOBS_PAGE_LIMIT)),
        );
        // Ambil galat dari potongan pertama yang gagal (`?.error` aman bila tidak ada, `?? null` bila kosong).
        error = parts.find((p) => p.error)?.error ?? null;
        // Buang kembar: Set `seen` mencatat id yang sudah lewat. Dalam filter di bawah, `(seen.add(job.id), true)` memakai operator
        // koma: jalankan add lalu hasilkan true, sehingga id pertama lolos dan id ulang (seen.has) ditolak. flatMap meratakan
        // daftar-dalam-daftar dari semua potongan menjadi satu daftar.
        const seen = new Set<string>();
        // data: gabungan hasil semua potongan.
        data = parts
          // flatMap: ambil data tiap potongan (atau daftar kosong) lalu ratakan jadi satu daftar.
          .flatMap((p) => (p.data ?? []) as JobData[])
          // Saring: hanya id yang belum pernah terlihat yang lolos.
          // filter membuang lowongan yang id-nya sudah pernah muncul (hapus duplikat antar potongan). Setara ->unique('id') pada Collection.
          .filter((job) => (seen.has(job.id) ? false : (seen.add(job.id), true)));
      // Bukan hasil pindai: daftar biasa.
      } else {
        // Jalur A. `.or(freshJobsFilter())` menambah syarat kesegaran, `.order("created_at", { ascending: false })` = ORDER BY
        // created_at DESC (terbaru dulu), `.limit(JOBS_PAGE_LIMIT)` = LIMIT 200. Hasil disimpan ke data dan error.
        // Lowongan yang tayang lebih dari JOB_MAX_AGE_DAYS hari lalu kemungkinan besar sudah ditutup di situs asal.
        // Urutan akhir ditentukan skor per pengguna di klien (jobs.match_score hanya satu angka global untuk semua orang).
        const res = await buildQuery().or(freshJobsFilter()).order("created_at", { ascending: false }).limit(JOBS_PAGE_LIMIT);  // SQL: SELECT * FROM jobs WHERE ...syarat... ORDER BY created_at DESC LIMIT n; Eloquent: ->latest()->limit(n)->get(). Kalau order dihapus, urutan baris tidak terjamin.
        // Simpan data hasil kueri (tipe dipaksa JobData[] atau null).
        data = res.data as JobData[] | null;
        // Simpan galatnya.
        error = res.error;
      }

      // Pemeriksaan basi dipasang SEBELUM mengubah state apa pun. Sesudahnya, `if (error) throw error` meloncat ke catch di bawah
      // (error di sini objek galat dari server, bukan hanya teks).
      // Kueri yang lebih baru sudah berjalan (pencarian atau penyaring berubah): jawaban ini sudah usang.
      // Jawaban dari permintaan lama (pengguna sudah mengetik hal lain) dibuang.
      if (seq !== fetchSeq.current) return;
      if (error) throw error;
      // Langkah menyimpan hasil, urut: (1) pageFull = true bila ini jalur biasa dan jumlah baris sama dengan batas halaman;
      // (2) setJobs: visibleJobs membuang baris uji dan sumber tak didukung, lalu dedupeJobs membuang kembar; (3) heldScores
      // dikosongkan karena daftar baru berarti urutan baru. `(data ?? []) as JobData[]` : bila data null pakai daftar kosong;
      // `as` hanya meyakinkan TypeScript tentang tipenya.
      // Akun asli tidak pernah diisi data contoh: tabel kosong berarti daftar kosong. Baris uji (localhost,
      // 127.0.0.1, httpbin, sumber e2e-mock) disaring di sini; datanya di database tidak diubah.
      // STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
      // Lowongan kembar (id, alamat, atau isi yang sama persis) dibuang sebelum digambar, supaya jumlah di subjudul
      // sama dengan jumlah kartu (BL-016) dan kartu yang sama tidak muncul dua kali (Instacart di Greenhouse).
      setPageFull(!scanUrls && (data?.length ?? 0) >= JOBS_PAGE_LIMIT);
      // Simpan daftar: buang baris uji dulu, lalu buang kembar.
      // visibleJobs menyaring yang tidak layak tampil, dedupeJobs membuang kembaran, lalu disimpan ke state.
      setJobs(dedupeJobs(visibleJobs((data ?? []) as JobData[])));
      setHeldScores(new Map());
    // Gagal mengambil daftar lowongan.
    } catch (err) {
      // Galat mengambil lowongan ditangkap di sini.
      // Pengecekan basi juga di catch: galat dari permintaan yang sudah ditinggalkan tidak boleh mengosongkan daftar yang baru.
      if (seq !== fetchSeq.current) return;
      // Catat galat di console developer.
      console.error("Error fetching jobs:", err);
      // Kosongkan daftar.
      setJobs([]);
      // Simpan pesan galat ramah pengguna.
      setLoadError(describeError(err, "Lowongan belum bisa dimuat."));
    // finally: matikan penanda memuat apa pun hasilnya.
    } finally {
      // Indikator "memuat" hanya dimatikan oleh permintaan TERBARU. Bila ada permintaan lain yang masih berjalan, indikatornya tetap.
      if (seq === fetchSeq.current) {
        // Matikan layar Memuat.
        setLoading(false);
        // Matikan penanda memperbarui.
        setFetching(false);
      }
    }
  };

  /**
   * fetchSavedJobs : memuat id lowongan yang disimpan pengguna.
   * Padanan SQL: SELECT job_id FROM saved_jobs WHERE user_id = :uid. Hasilnya diubah menjadi Set untuk pengecekan cepat.
   * Gagal: Set dikosongkan, savedLoadFailed = true (supaya filter "Tersimpan" yang kosong tidak disalahartikan), dan toast galat.
   * Dipanggil sekali oleh EFEK 1. Kalau diubah: `data?.map((j) => j.job_id) || []` memakai `?.` agar aman bila data null.
   */
  const fetchSavedJobs = async () => {
    // try: galat Supabase ditangkap di catch di bawah.
    try {
      // Ambil pengguna yang login.
      const { data: { user } } = await supabase.auth.getUser();
      // Tanpa pengguna, tidak ada yang dimuat.
      if (!user) return;

      // Query: SELECT job_id FROM saved_jobs WHERE user_id = :uid.
      // Padanan Eloquent: `SavedJob::where('user_id', $uid)->pluck('job_id')`. Kalau diubah: tanpa `.eq("user_id", user.id)` pembatasan hanya dari RLS (kebijakannya tidak diperiksa di file ini); mengganti `.select("job_id")` dengan `.select("*")` mengunduh kolom yang tidak dipakai.
      // SQL: SELECT job_id FROM saved_jobs WHERE user_id = :uid;
      // Eloquent: SavedJob::where('user_id', auth()->id())->pluck('job_id');
      // Cara lain yang hasilnya sama: join langsung saat mengambil jobs.
      const { data, error } = await supabase
        // tabel saved_jobs
        .from("saved_jobs")
        // hanya kolom job_id
        .select("job_id")
        // hanya milik pengguna ini. Kalau baris ini dihapus, RLS di database tetap membatasi ke baris milik sendiri.
        .eq("user_id", user.id);

      // Ada galat: lempar ke catch.
      if (error) throw error;
      // Ubah daftar job_id menjadi Set (`?.` aman bila data null).
      setSavedJobs(new Set(data?.map((j) => j.job_id) || []));
      // Tandai pembacaan berhasil.
      // Tandai pemuatan daftar tersimpan berhasil.
      setSavedLoadFailed(false);
    // Daftar tersimpan gagal dibaca.
    } catch (err) {
      // Galat memuat daftar tersimpan.
      // Catat galat di console developer.
      console.error("Error fetching saved jobs:", err);
      // Kosongkan daftar tersimpan.
      setSavedJobs(new Set());
      // Tandai gagal supaya filter Tersimpan yang kosong tidak disalahartikan.
      setSavedLoadFailed(true);
      // Tampilkan toast galat.
      toast.error(describeError(err, "Daftar lowongan tersimpan belum bisa dimuat."));
    }
  };

  /**
   * toggleSaveJob : menyimpan atau melepas satu lowongan (tombol penanda di kartu).
   *
   * Parameter: job (lowongan). Tanpa nilai kembali.
   * Langkah: (1) mode demo hanya membalik isi Set di memori; (2) ambil pengguna; tanpa sesi tampilkan toast dan berhenti;
   * (3) bila sudah tersimpan: DELETE FROM saved_jobs WHERE user_id = :uid AND job_id = :id; bila belum: INSERT satu baris
   * yang dibuat buildSavedJobRow; (4) baru setelah database berhasil, Set di layar diperbarui dan toast sukses tampil.
   * Bukan pembaruan optimistis: gagal berarti layar tidak berubah, jadi tampilan selalu sama dengan database.
   * Efek samping: menulis ke tabel saved_jobs. Kalau diubah: memindahkan setSavedJobs sebelum await membuat layar bisa
   * menampilkan "tersimpan" padahal penyimpanan gagal.
   */
  const toggleSaveJob = async (job: JobData) => {
    // jobId: id lowongan yang disimpan atau dilepas.
    const jobId = job.id;
    // Mode demo: hanya mengubah Set di memori.
    if (isMockMode()) {
      // Pembaruan fungsional: setSavedJobs((prev) => ...) menerima nilai terbaru sebagai prev. Set baru dibuat (new Set(prev))
      // karena React hanya menggambar ulang bila objeknya berganti. Baris `has ? delete : add` = balik status.
      setSavedJobs((prev) => {
        // Salin Set lama.
        const next = new Set(prev);
        // Bila id sudah ada hapus, kalau belum tambahkan.
        next.has(jobId) ? next.delete(jobId) : next.add(jobId);
        // Kembalikan Set baru sebagai state.
        return next;
      });
      // Selesai, tidak ada panggilan server.
      return;
    }
    // Status awal disimpan sekarang karena `savedJobs` bisa berubah selama await dan teks galat bergantung padanya.
    const wasSaved = savedJobs.has(jobId);
    // try: galat Supabase ditangkap di catch di bawah.
    try {
      // Ambil pengguna yang login.
      const { data: { user } } = await supabase.auth.getUser();
      // Tanpa pengguna login:
      if (!user) {
        // Beri tahu lewat toast.
        toast.error("Sesimu sudah berakhir. Masuk lagi untuk menyimpan lowongan.");
        // Berhenti.
        return;
      }

      // Bila sudah tersimpan, lepaskan:
      if (wasSaved) {
        // `.delete().eq().eq()` = DELETE ... WHERE user_id = ? AND job_id = ?.
        // Padanan Eloquent: `SavedJob::where('user_id', $uid)->where('job_id', $jobId)->delete()`. Kalau diubah: bila `.eq("job_id", jobId)` dihapus, SEMUA lowongan tersimpan pengguna ikut terhapus; bila `.eq("user_id", ...)` dihapus, pembatasan hanya dari RLS.
        const { error } = await supabase.from("saved_jobs").delete().eq("user_id", user.id).eq("job_id", jobId);  // SQL: DELETE FROM saved_jobs WHERE user_id = :uid AND job_id = :jid; Eloquent: SavedJob::where(...)->delete(). Kalau .eq job_id dihapus, SEMUA lowongan tersimpan milik pengguna terhapus.
        // Ada galat: lempar ke catch.
        if (error) throw error;
        // Hapus id dari Set di layar sesudah database berhasil.
        setSavedJobs((prev) => {
          // Salin Set.
          const next = new Set(prev);
          // Buang id.
          next.delete(jobId);
          // Kembalikan Set baru.
          return next;
        });
        // Toast sukses.
        // Notifikasi sukses.
        toast.success("Lowongan dihapus dari daftar tersimpan.");
      // Belum tersimpan: simpan.
      } else {
        // INSERT satu baris ke saved_jobs. `new Set(prev).add(jobId)` : add mengembalikan Set itu sendiri, jadi langsung menjadi state baru.
        // Kolom company_name, role_title, dan platform wajib diisi di database; buildSavedJobRow mengisinya dari kartu.
        // Padanan Eloquent: `SavedJob::create(buildSavedJobRow($uid, $job))`. Cara lain: `.upsert(...)` supaya menyimpan dua kali tidak menghasilkan galat bila tabel punya batas unik pada pasangan user_id dan job_id (batas itu tidak diperiksa di file ini). Kalau diubah: kolom wajib (company_name, role_title, platform) yang kosong membuat database menolak baris.
        const { error } = await supabase.from("saved_jobs").insert(buildSavedJobRow(user.id, job));  // SQL: INSERT INTO saved_jobs (...) VALUES (...); Eloquent: SavedJob::create($row). Cara lain: upsert agar klik ganda tidak galat.
        // Ada galat: lempar ke catch.
        if (error) throw error;
        // Tambah id ke Set di layar (add mengembalikan Set itu sendiri).
        setSavedJobs((prev) => new Set(prev).add(jobId));
        // Toast sukses.
        // Notifikasi sukses.
        toast.success("Lowongan disimpan.");
      }
    // Menyimpan atau menghapus simpanan gagal.
    } catch (err) {
      // Galat simpan atau hapus.
      // Catat galat di console developer.
      console.error("Error toggling save:", err);
      // Status tersimpan tidak diubah di layar, jadi tampilan tetap sama dengan yang ada di database.
      toast.error(describeError(err, wasSaved ? "Lowongan belum bisa dihapus dari daftar tersimpan." : "Lowongan belum bisa disimpan."));
    }
  };

  /**
   * handleApply : dipanggil kartu lowongan saat tombol "Lamar dengan AI" ditekan (juga dari modal impor off-portal).
   * Parameter: job. Tanpa nilai kembali. Hanya MENGISI state: selectedJob = job dan showApplyModal = true, sehingga <AIApplyModal>
   * dirender di bagian bawah JSX. Belum ada panggilan jaringan di sini. Panggilan ke Edge Function terjadi di dalam modal.
   */
  const handleApply = (job: JobData) => {
    // Simpan lowongan yang dipilih.
    setSelectedJob(job);
    // Buka modal Lamar dengan AI.
    setShowApplyModal(true);
  };

  // handleJobUpdated dipanggil JobCard saat server melengkapi detail lowongan (deskripsi, requirements, gaji). Langkah: (1) catat
  // skor SEBELUM diganti ke heldScores (hanya sekali per lowongan) supaya kartu tidak berpindah urutan; (2) ganti baris di
  // daftar jobs dengan versi lengkap (`map` mengembalikan daftar baru dengan satu elemen diganti); (3) bila lowongan itu sedang
  // dibuka di modal, ganti juga selectedJob.
  // Detail lengkap dari server (deskripsi, requirements, gaji) menggantikan baris lowongan di daftar, jadi skor
  // kecocokan dihitung ulang dari teks yang lengkap. Urutan kartu ditahan: kartu yang sedang dibuka tidak
  // berpindah tempat saat skornya berubah; urutan baru berlaku saat daftar dimuat ulang.
  const handleJobUpdated = (updated: JobData) => {
    // `matches` dihitung di bawah, dan fungsi ini baru dipanggil setelah render selesai, jadi sudah terisi. `?.` mengamankan bila kosong.
    const before = matches?.get(updated.id)?.score ?? null;
    // Catat skor lama sekali saja per lowongan (bila belum ada di Map, salin Map dan tambahkan).
    setHeldScores((prev) => (prev.has(updated.id) ? prev : new Map(prev).set(updated.id, before)));
    // Ganti baris lowongan dengan versi lengkap dari server.
    setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
    // Bila lowongan itu sedang dibuka di modal, ganti juga.
    setSelectedJob((prev) => (prev && prev.id === updated.id ? updated : prev));
  };

  // `matches` : peta { id lowongan -> hasil skor } yang dihitung ulang hanya bila daftar lowongan atau skill profil berubah.
  // `jobs.map((job) => [job.id, ...] as const)` menghasilkan pasangan [kunci, nilai]; `as const` menjadikannya tuple supaya
  // `new Map(...)` memahami tipenya. computeJobCardMatch mengembalikan null bila skill profil belum dimuat.
  // STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
  // Skor kecocokan per pengguna, dengan penanda untuk ringkasan yang menunggu detail.
  const matches = useMemo(
    // Pasangan [id, hasil skor] per lowongan menjadi Map; `as const` menjadikannya tuple.
    () => new Map(jobs.map((job) => [job.id, computeJobCardMatch(job, profileSkills)] as const)),
    // Dependensi: hitung ulang hanya bila jobs atau profileSkills berubah.
    [jobs, profileSkills],
  );
  // matchOf = hasil skor lengkap satu lowongan (atau null); scoreOf = hanya angkanya. `?.` dan `??` : aman bila peta atau skor kosong.
  const matchOf = (job: JobData): JobMatch | null => matches?.get(job.id) ?? null;
  // scoreOf: angka skor saja, atau null.
  const scoreOf = (job: JobData): number | null => matchOf(job)?.score ?? null;
  // skillsReady : skill profil sudah selesai dimuat. profileHasSkills : profil punya skill yang bisa dipakai (null bila belum dimuat).
  const skillsReady = profileSkills !== null;
  // profileHasSkills: true atau false bila skill sudah dimuat, null bila belum.
  const profileHasSkills = skillsReady ? hasUsableSkills(profileSkills) : null;

  // preSourceJobs : lowongan yang lolos SEMUA penyaring klien selain "Situs". Langkah per lowongan: (1) buang yang berisiko tinggi
  // bila tombol itu aktif; (2) cocokkan kata kunci; (3) cocokkan penyaring tombol. Keduanya harus benar (&&).
  // STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah
  // Lowongan yang lolos semua penyaring dan pencarian KECUALI penyaring Situs. Jumlah per situs dihitung dari sini,
  // jadi angka di pilihan Situs sama dengan jumlah kartu yang tampil sesudah memilihnya.
  const preSourceJobs = jobs.filter((job) => {
    // Early return di dalam callback filter: false = lowongan dibuang.
    if (hideRiskyJobs && isHighRiskJob(job)) return false;
    // Apakah kata kunci cocok dengan lowongan ini.
    const matchesSearch = matchesJobSearch(job, searchQuery);

    // Penyaring aktif cocok bila: "all" ATAU tempat kerja cocok ATAU jenjang karier cocok ATAU (kecocokan tinggi: skor >= 80,
    // skor kosong dianggap -1 sehingga tidak lolos) ATAU (tersimpan: id ada di savedJobs).
    const matchesFilter =
      // Penyaring "Semua": selalu lolos.
      activeFilter === "all" ||
      // Remote, Hybrid, Di kantor: dibaca dari workplace_type dengan normalisasi yang sama seperti label kartu.
      matchesWorkplaceFilter(job, activeFilter) ||
      // Atau jenjang karier cocok.
      matchesCareerLevelFilter(job, activeFilter) ||
      // Atau kecocokan tinggi: skor (kosong dianggap -1) di atas ambang.
      (activeFilter === "high-match" && (scoreOf(job) ?? -1) >= HIGH_MATCH_THRESHOLD) ||
      // Atau tersimpan: id ada di savedJobs.
      (activeFilter === "saved" && savedJobs.has(job.id));

    // Lowongan lolos bila kata kunci dan penyaring sama-sama cocok.
    return matchesSearch && matchesFilter;
  });
  // Pilihan penyaring Situs beserta jumlahnya, dihitung dari preSourceJobs. Lalu daftar akhir = preSourceJobs yang cocok dengan situs yang dipilih.
  const sourceOptions = jobSourceOptions(preSourceJobs, sourceFilter);
  // Daftar akhir: hanya yang cocok dengan situs yang dipilih.
  const filteredJobs = preSourceJobs.filter((job) => matchesSourceFilter(job, sourceFilter));
  // heldScores : skor yang ditahan. Bila lowongan punya skor tertahan, dipakai itu agar urutan tidak melompat; selain itu skor sekarang.
  // computeJobOrderScore menggabungkan skor skill, kecocokan judul, lokasi, dan kebaruan menjadi satu angka urutan.
  // Urutan kartu menggabungkan skor skill jujur dengan sinyal judul, lokasi, dan kebaruan (47.3 P1-04);
  // lencana persen di kartu tetap menampilkan rasio irisan skill murni dari computeMatch.
  const orderScoreOf = (job: JobData): number | null => {
    // base: skor tertahan bila ada, kalau tidak skor sekarang.
    const base = heldScores.has(job.id) ? (heldScores.get(job.id) as number | null) : scoreOf(job);
    // Gabungkan base dengan sinyal judul, lokasi, dan kebaruan.
    return computeJobOrderScore(job, base, profileRankCtx);
  };
  // shownJobs : daftar akhir yang digambar. Bila ada hasil "Cari lowongan baru" beserta urutan jawaban backend (`scanOrder` peta
  // alamat -> posisi), kartu mengikuti urutan itu; selain itu diurutkan menurut skor (sortByMatch). Operator `?.` pada
  // scanResult?.order aman bila scanResult null.
  // STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah
  // Selama daftar memuat hasil "Cari lowongan baru", kartu mengikuti urutan jawaban backend (kecocokan kata kunci lebih dulu).
  // Dulu semuanya diurutkan ulang menurut skill profil sehingga "QA intern" menampilkan lowongan lain di atas. Daftar biasa
  // (scanResult kosong) tetap memakai sortByMatch.
  const scanOrder = scanResult?.order;
  const shownJobs =
    scanOrder && scanOrder.size > 0
      ? sortByScanOrder(filteredJobs, (job) => scanOrder.get(String(job.external_url ?? "")), orderScoreOf)
      : sortByMatch(filteredJobs, orderScoreOf);
  // hasPortalJobs : true bila ada lowongan yang tampil yang dikerjakan Ekstensi Browser. Dipakai menentukan banner panduan ekstensi.
  // `some` berhenti pada lowongan pertama yang cocok. Catatan: shownJobs dibuat ulang tiap render, jadi dependensi [shownJobs]
  // praktis membuat hitungan ini jalan tiap render (useMemo di sini hampir tidak menghemat apa pun).
  const hasPortalJobs = useMemo(
    // useMemo menyimpan hasil hitungan sampai shownJobs berubah.
    () =>
      // `some` berhenti pada lowongan pertama yang cocok.
      shownJobs.some((job) => {
        // Kanal lamaran lowongan ini: portal login, formulir ATS, atau email.
        const channel = classifyJobChannel(job);
        // REQ-061: ATS rawan CAPTCHA (Ashby, Lever, SmartRecruiters) juga dikerjakan ekstensi, jadi banner panduannya ikut tampil.
        return needsBrowserExtension(channel) || runsExtensionFirst(channel);
      }),
    // Dependensi useMemo: shownJobs.
    [shownJobs],
  );

  // Nilai turunan untuk daftar kosong. `filter((s): s is number => s !== null)` memakai type guard: membuang null dan memberi tahu
  // TypeScript bahwa hasilnya daftar angka. `Math.max(...loadedScores)` meratakan daftar menjadi argumen untuk mencari skor tertinggi.
  // Keadaan kosong khusus tiap penyaring: menyebut berapa lowongan yang dimuat dan dicari, lalu apa yang bisa dicoba.
  const loadedScores = jobs.map(scoreOf).filter((s): s is number => s !== null);
  // baseEmptyState: teks daftar kosong umum, dihitung dari parameter di bawah.
  const baseEmptyState = jobsEmptyState({
    // scanFoundNothing: true bila pencarian baru selesai tanpa hasil.
    scanFoundNothing: scanResult?.total === 0,
    // scanHints: petunjuk dari backend untuk pencarian tanpa hasil.
    scanHints: scanResult?.hints,
    // filter: tombol penyaring yang aktif.
    filter: activeFilter,
    // searchQuery: isi kotak cari.
    searchQuery,
    // loadedCount: jumlah lowongan yang termuat.
    loadedCount: jobs.length,
    // savedCount: jumlah lowongan tersimpan.
    savedCount: savedJobs.size,
    // savedLoadFailed: true bila daftar tersimpan gagal dimuat.
    savedLoadFailed,
    // profileHasSkills: apakah profil punya skill.
    profileHasSkills,
    // skillsError: pesan galat skill.
    skillsError,
    // scoredCount: jumlah lowongan yang punya skor.
    scoredCount: loadedScores.length,
    // topScore: skor tertinggi, atau null bila tidak ada.
    topScore: loadedScores.length > 0 ? Math.max(...loadedScores) : null,
  });
  // sourceEmpty : teks kosong khusus bila penyaring Situs-lah yang mengosongkan daftar. `{ ...baseEmptyState, ...sourceEmpty, action: null }`
  // = spread: salin baseEmptyState, timpa dengan sourceEmpty, dan matikan tombol aksinya.
  // STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah
  // Bila penyaring Situs yang mengosongkan daftar, teks kosongnya menyebut situs itu (bukan saran umum).
  const sourceEmpty = sourceFilterEmptyState({ source: sourceFilter, candidateCount: preSourceJobs.length, shownCount: shownJobs.length });
  // emptyState: bila penyaring Situs yang mengosongkan, pakai teksnya; kalau tidak teks umum.
  const emptyState = sourceEmpty ? { ...baseEmptyState, ...sourceEmpty, action: null } : baseEmptyState;
  // Kartu hanya disembunyikan bila ada hasil pencarian sebelumnya (scanResult): daftar biasa tetap bisa dibaca selama
  // pencarian pertama berjalan, seperti sebelumnya.
  const hideStaleList = scanning && scanResult !== null;
  // listView memilih satu dari lima isi area daftar: "scanning" (mencari lowongan baru), "loading", "error", "list", atau "empty".
  // Bentuk JSX di bawah memilih cabang tampilan berdasarkan nilai ini.
  const listView = jobsListView({ loading, scanning: hideStaleList, fetching, hasError: Boolean(loadError), shownCount: shownJobs.length });
  // Lowongan dengan kecocokan tinggi untuk profilmu. Ini hanya hitungan, bukan fitur Golden Window.
  const strongMatches = jobs.filter((j) => (scoreOf(j) ?? -1) >= HIGH_MATCH_THRESHOLD).length;

  // STRUKTUR TAMPILAN (JSX) JobsPage, dari atas ke bawah. (Komentar ditaruh di sini karena komentar di dalam markup JSX tidak
  // diperbolehkan.) Seluruhnya dibungkus <AppShell>.
  //  1. <header>:
  //     a. judul "Lowongan", subjudul dari jobsPageSubtitle, dan tombol "Tampilkan semua lowongan" (hanya saat ada scanResult;
  //        menekannya mengosongkan scanResult sehingga EFEK 2 memuat daftar biasa lagi);
  //     b. lencana sisa kuota draf AI (dari useSubscription) dan lencana "N kecocokan tinggi" (strongMatches);
  //     c. dua tombol: buka-tutup panel pemindai (SCANNER_BUTTON_LABEL, mati selama scanning) dan "Impor Poster / Link Off-Portal";
  //     d. <AIJobScanner> bila showScanner. Prop onScanningChange = setScanning. Prop onComplete(found) dijalankan saat pencarian
  //        selesai: daftar dikosongkan dan fetching dinyalakan agar kartu lama tidak sempat tampil; bila ada URL hasil atau
  //        totalnya 0, scanResult diisi (EFEK 2 lalu memuat hanya hasil itu); bila tidak, scanResult dikosongkan dan fetchJobs dipanggil langsung;
  //     e. kotak cari (input terhubung ke searchQuery lewat value dan onChange: komponen "terkontrol");
  //     f. tombol penyaring dari FILTERS (aria-pressed menandai yang aktif), pilihan "Situs" (<select>, jumlah dari
  //        preSourceJobs), dan tombol "Sembunyikan indikasi berisiko";
  //     g. banner panduan ekstensi bila tidak loading, tidak sedang menyembunyikan daftar lama, ada lowongan portal, dan belum
  //        ditutup. Tombol Tutup memanggil dismissExtensionBanner lalu setExtensionBannerDismissed(true).
  //  2. Area daftar: rantai kondisional menurut listView.
  //     "scanning" -> animasi "Mencari lowongan baru..."; "loading" -> "Memuat lowongan..."; "error" -> <ErrorState> dengan
  //     tombol Coba lagi (memanggil fetchJobs); "list" -> catatan "Memperbarui daftar" (bila fetching), kotak galat penanda dilamar,
  //     kotak galat skill, lalu <ul> dengan satu <JobCard> per lowongan di shownJobs; cabang terakhir "empty" -> ikon, judul dan teks dari
  //     emptyState, petunjuk pencarian, dan tombol "Buka Profil" atau pemindai.
  //     Sintaks JSX: `{kondisi && (<tag/>)}` = tampilkan tag hanya bila kondisi benar; `{daftar.map((x) => (<tag/>))}` = ulangi tag
  //     untuk tiap elemen (mirip @foreach Blade) dan `key` wajib unik. Atribut `data-testid` hanya pegangan untuk tes otomatis (Playwright).
  //     Animasi masuk kartu: `style={{ animation: ... }}` dengan jeda i * 0.05 detik, memakai @keyframes fadeInUp di src/styles.css.
  //  3. <OffPortalImportModal>: onSaved memuat ulang daftar (bukan di mode demo); onApplySavedJob = handleApply.
  //  4. <AIApplyModal> hanya dirender bila showApplyModal dan selectedJob terisi. Callback: onClose menutup dan menyegarkan penanda
  //     dilamar; onSuccess memuat ulang daftar dan kuota; onDraftCreated menyegarkan kuota dan penanda dilamar.
  // Gambar halaman.
  return (
    // Seluruh halaman dibungkus kerangka AppShell.
    <AppShell>
      {/* Kepala halaman. */}
      <header className="mb-6">
        {/* Baris judul dan lencana. */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          {/* Kolom judul. */}
          <div>
            {/* Judul halaman. */}
            <h1 className="text-2xl md:text-3xl font-bold">Lowongan</h1>
            {/* Subjudul dinamis. */}
            <p className="text-muted-foreground text-sm mt-1">
              {/* Teks subjudul dari jobsPageSubtitle (jumlah, status memuat, dan sebagainya). */}
              {jobsPageSubtitle({
                loading,
                // Sedang memindai.
                scanning: hideStaleList,
                // Jumlah hasil pindai, bila ada.
                scanTotal: scanResult ? scanResult.total : null,
                loadedCount: jobs.length,
                shownCount: shownJobs.length,
                // Apakah mencapai batas per halaman.
                pageFull,
                // Kata cari.
                searchQuery,
              })}
            </p>
            {/* Tombol "Tampilkan semua lowongan", hanya saat ada hasil pencarian. */}
            {scanResult && (
              // Tombol biasa (type button); onClick mengosongkan scanResult sehingga daftar biasa dimuat lagi; data-testid hanya untuk tes otomatis.
              // type: Bukan tombol kirim.
              // data-testid: Penanda untuk tes otomatis.
              // onClick: Klik membuang hasil pindai sehingga semua lowongan tampil lagi.
              // className: Kelas tampilan.
              <button
                type="button"
                data-testid="show-all-jobs"
                onClick={() => setScanResult(null)}
                className="mt-2 min-h-11 text-sm font-semibold text-[#0A5BE0] underline underline-offset-2 hover:text-[#16150F]"
              >
                Tampilkan semua lowongan
              </button>
            )}
          </div>
          {/* Kolom lencana kanan. */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Lencana sisa kuota draf AI, hanya bila kuota sudah diketahui. */}
            {draftQuota && (
              // Lencana kuota.
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0A5BE0]/10 text-[#0A5BE0] px-3 py-1.5 text-xs font-bold">
                {/* Ikon target. */}
                <Target className="h-3.5 w-3.5" aria-hidden="true" />
                {/* Teks kuota: sisa draf bila masih ada, selain itu pesan kuota habis. */}
                {draftQuota.remaining > 0
                  // Sisa kuota draf AI bulan ini.
                  ? `${draftQuota.remaining} draf AI tersisa bulan ini`
                  // Pesan bila kuota habis. Penegakan kuota ada di server, ini hanya informasi.
                  : "Draf AI bulan ini habis, kuota direset bulan depan"}
              </span>
            )}
            {/* Lencana kecocokan tinggi, hanya bila ada yang cocok dan daftar lama tidak sedang disembunyikan. */}
            {strongMatches > 0 && !hideStaleList && (
              // Lencana hijau.
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D2F801] text-[#16150F] px-3 py-1.5 text-xs font-bold">
                {/* Ikon petir dan jumlah kecocokan tinggi. */}
                <Zap className="h-3.5 w-3.5" aria-hidden="true" /> {strongMatches} kecocokan tinggi
              </span>
            )}
          </div>
        </div>

        {/* Pemindai lowongan & impor off-portal */}
        {/* Dua tombol: pemindai dan impor off-portal. */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Tombol buka-tutup panel pemindai: onClick membalik showScanner; disabled selama scanning; aria-expanded dan aria-controls untuk pembaca layar. */}
          {/* type: Bukan tombol kirim. */}
          {/* onClick: Klik membuka atau menutup panel pemindai. */}
          {/* disabled: Panel tidak bisa ditutup selama pencarian berjalan: tombol Batalkan ada di dalam panel. */}
          {/* aria-expanded: Memberi tahu pembaca layar apakah panel terbuka. */}
          {/* aria-controls: id panel yang dikendalikan. */}
          {/* className: Kelas tampilan. */}
          <button
            type="button"
            onClick={() => setShowScanner(!showScanner)}
            disabled={scanning}
            aria-expanded={showScanner}
            aria-controls="panel-pemindai"
            className="w-full min-h-12 rounded-xl border-2 border-[#0A5BE0] bg-[#0A5BE0]/5 text-[#0A5BE0] font-semibold text-sm hover:bg-[#0A5BE0]/10 transition flex items-center justify-center gap-2 px-4 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {/* Ikon otak. */}
            <Brain className="h-4 w-4 shrink-0" aria-hidden="true" />
            {/* Tulisan tombol berubah menurut showScanner. */}
            {showScanner ? "Tutup pencarian lowongan" : SCANNER_BUTTON_LABEL}
          </button>
          {/* Tombol impor poster atau tautan off-portal: onClick membuka modal. */}
          {/* type: Bukan tombol kirim. */}
          {/* data-testid: Penanda tes. */}
          {/* onClick: Klik membuka jendela impor lowongan dari luar portal. */}
          {/* className: Kelas tampilan. */}
          <button
            type="button"
            data-testid="open-offportal-modal"
            onClick={() => setShowOffPortalModal(true)}
            className="w-full min-h-12 rounded-xl border-2 border-[#16150F] bg-white text-[#16150F] font-semibold text-sm hover:bg-[#16150F]/5 transition flex items-center justify-center gap-2 px-4"
          >
            {/* Ikon penanda. */}
            {/* Ikon tombol. */}
            <BookmarkPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            {/* Teks tombol. */}
            Impor Poster / Link Off-Portal
          </button>
        </div>

        {/* Panel pemindai, hanya bila showScanner. */}
        {showScanner && (
          // Wadah panel (id dipakai aria-controls tombol di atas).
          <div id="panel-pemindai" className="mt-4">
            {/* AIJobScanner: onScanningChange mengubah state scanning; onComplete menerima hasil pencarian. */}
            <AIJobScanner
              onScanningChange={setScanning}
              onComplete={(found) => {
                // STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
                // Kosongkan kartu lama dan tandai "memuat" sebelum hasil baru dimuat dari database, supaya kartu pencarian
                // sebelumnya tidak sempat tampil lagi sesaat setelah pencarian selesai.
                // Kosongkan daftar lama.
                setJobs([]);
                setFetching(true);
                // STATUS UAT-039: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/jobsScanResultList.test.ts) | E2E BELUM
                // Pencarian tanpa hasil (total 0): daftar dikosongkan, bukan kartu pencarian sebelumnya.
                // Tanpa URL padahal ada hasil (semua ditolak saat disimpan): muat ulang daftar biasa.
                if (found.urls.length > 0 || found.total === 0) setScanResult(found);
                // Selain itu:
                else {
                  // Selain itu kosongkan hasil pencarian.
                  setScanResult(null);
                  // Muat daftar biasa langsung.
                  fetchJobs(searchQuery);
                }
              }}
            />
          </div>
        )}

        {/* Pencarian dan penyaring */}
        <div className="mt-5">
          {/* Label kotak cari, hanya untuk pembaca layar (kelas sr-only). */}
          <label htmlFor="cari-lowongan" className="sr-only">Cari posisi, perusahaan, atau lokasi</label>
          {/* Wadah kotak cari. */}
          <div className="relative">
            {/* Ikon kaca pembesar di dalam kotak. */}
            <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            {/* Kotak cari terkontrol: value dari searchQuery, onChange memperbarui state di setiap ketikan (memicu EFEK 2). */}
            {/* id untuk label. */}
            {/* type: Kotak jenis cari. */}
            {/* placeholder: Teks contoh. */}
            {/* value: Isi mengikuti state searchQuery. */}
            {/* onChange: Tiap ketikan disimpan ke state; useEffect di atas lalu mengambil data. Setara form GET ?q= tanpa tombol kirim. Kalau diubah: tanpa onChange kotak tidak bisa diketik. */}
            {/* className: Kelas tampilan. */}
            <input
              id="cari-lowongan"
              type="search"
              placeholder="Cari posisi, perusahaan, atau lokasi..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border-2 border-[#999999] pl-11 pr-4 h-12 text-base md:text-sm placeholder:text-muted-foreground focus:outline-none focus:border-[#0A5BE0] bg-white"
            />
          </div>
        </div>
        {/* Wadah tombol penyaring. */}
        <div role="group" aria-label="Saring lowongan" className="mt-4 flex flex-wrap gap-2">
          {/* .map menggambar satu tombol per entri FILTERS. */}
          {FILTERS.map((filter) => (
            // Tombol penyaring: onClick mengganti activeFilter; aria-pressed menandai yang aktif; kelas warna menurut aktif atau tidak.
            // key unik per tombol filter.
            // type: Bukan tombol kirim.
            // onClick: Klik mengganti filter aktif.
            // aria-pressed: Menandai filter yang aktif.
            // className: Awal kelas tampilan.
            <button
              key={filter.key}
              type="button"
              onClick={() => setActiveFilter(filter.key)}
              aria-pressed={activeFilter === filter.key}
              className={`min-h-11 text-sm px-4 py-2 rounded-full border-2 transition ${
                // Bila aktif:
                activeFilter === filter.key
                  // biru.
                  ? "bg-[#0A5BE0] text-white border-[#0A5BE0]"
                  // Bila tidak: garis abu-abu.
                  : "border-[#999999] text-muted-foreground hover:text-foreground hover:border-[#0A5BE0]"
              // Akhir template string.
              }`}
            >
              {/* Tulisan tombol. */}
              {filter.label}
            </button>
          ))}
          {/* STATUS UAT-037: SELESAI | unit+integrasi LOLOS (tests/jobSourceFilterUat037.test.ts, tests/e2e/jobs-source-filter-uat037.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (filter Situs /jobs menampilkan 8 sumber dengan jumlah 198 akurat, bukti vault 51) | BEKU: jangan ubah */}
          {/* Pembungkus pilihan Situs. */}
          <div className="inline-flex min-h-11 items-center gap-2">
            {/* Label pilihan Situs. */}
            <label htmlFor="filter-source" className="text-sm font-medium text-muted-foreground">
              Situs
            </label>
            {/* Dropdown Situs terkontrol: value dari sourceFilter, onChange memperbarui state. */}
            {/* value: Nilai terpilih dari state. */}
            {/* onChange: Memilih situs menyimpan ke state, daftar langsung tersaring. */}
            {/* className: Awal kelas tampilan. */}
            <select
              id="filter-source"
              data-testid="filter-source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className={`min-h-11 max-w-[14rem] rounded-full border-2 bg-white px-4 py-2 text-base md:text-sm transition focus:outline-none focus:border-[#0A5BE0] ${
                // Disorot biru bila saringan situs aktif.
                sourceFilter === SOURCE_FILTER_ALL ? "border-[#999999] text-foreground" : "border-[#0A5BE0] text-[#0A5BE0] font-semibold"
              // Akhir template string.
              }`}
            >
              {/* Pilihan "Semua situs" beserta jumlah lowongan. */}
              <option value={SOURCE_FILTER_ALL}>{`Semua situs (${preSourceJobs.length})`}</option>
              {/* .map menggambar satu pilihan per situs. */}
              {sourceOptions.map((option) => (
                // Satu pilihan situs.
                <option key={option.source} value={option.source}>
                  {/* Tulisan pilihan: nama situs dan jumlahnya. */}
                  {`${option.label} (${option.count})`}
                </option>
              ))}
            </select>
          </div>
          {/* Tombol "Sembunyikan indikasi berisiko": onClick membalik hideRiskyJobs; aria-pressed menandai aktif. */}
          {/* type: Bukan tombol kirim. */}
          {/* onClick: Klik membalik pilihan; (prev) => !prev memakai nilai sebelumnya. */}
          {/* aria-pressed: Menandai aktif atau tidak. */}
          {/* className: Kelas tampilan. */}
          <button
            type="button"
            onClick={() => setHideRiskyJobs((prev) => !prev)}
            aria-pressed={hideRiskyJobs}
            className={`min-h-11 text-sm px-4 py-2 rounded-full border-2 transition ${
              // Bila aktif:
              hideRiskyJobs
                // merah.
                ? "bg-red-700 text-white border-red-700"
                // Bila tidak: garis abu-abu.
                : "border-[#999999] text-muted-foreground hover:text-foreground hover:border-red-700"
            // Akhir template string.
            }`}
          >
            {/* Teks tombol: menyaring lowongan yang terindikasi penipuan. */}
            Sembunyikan indikasi berisiko
          </button>
        </div>
        {/* Panduan kontekstual: hanya tampil bila daftar menampilkan lowongan portal yang butuh ekstensi dan belum ditutup pengguna. */}
        {!loading && !hideStaleList && hasPortalJobs && !extensionBannerDismissed && (
          // Kotak banner panduan ekstensi.
          // role: Catatan untuk pembaca layar.
          // data-testid: Penanda tes.
          // className: Kelas tampilan.
          <div
            role="note"
            data-testid="jobs-extension-banner"
            className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#0A5BE0]/20 bg-[#0A5BE0]/5 px-4 py-3 text-xs text-[#16150F]"
          >
            {/* Kolom teks banner. */}
            <div className="min-w-0 flex-1 space-y-1.5 leading-relaxed">
              {/* Paragraf penjelasan label lowongan. */}
              <p>
                {/* Penjelasan lowongan yang diisi lewat ekstensi. */}
                Lowongan berlabel <strong>Portal · Butuh Ekstensi</strong> (Dealls) atau <strong>Formulir ATS · Ekstensi</strong> (Ashby, Lever, SmartRecruiters) diisi lewat Ekstensi Browser{" "}
                {/* Batasan: hanya laptop; kirim tetap sesudah disetujui. */}
                <strong>khusus laptop (Chrome atau Edge)</strong> dan tidak bisa dipasang di HP. Ekstensi mengisi formulir lalu mengirimnya sesudah kamu menyetujui. Bila ada CAPTCHA atau kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi.
              </p>
              {/* Paragraf alternatif bila tidak memakai ekstensi. */}
              <p className="text-muted-foreground">
                {/* Alternatif untuk pengguna ponsel: lowongan yang dikerjakan agen server. */}
                Memakai HP atau belum memasang ekstensi? Pilih lowongan dari <strong>situs karier perusahaan</strong> berlabel Formulir ATS · Agen (diisi dan dikirim agen server setelah kamu menekan Setujui) atau lamaran <strong>Email Gmail</strong> (dikirim lewat Gmail kamu setelah Setujui).
              </p>
              {/* Baris tautan. */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
                {/* Tautan ke /settings bagian ekstensi. */}
                {/* to: Menuju halaman Pengaturan. */}
                {/* hash: Langsung gulir ke bagian ekstensi. */}
                {/* className: Kelas tampilan. */}
                <Link
                  to="/settings"
                  hash="ekstensi"
                  className="inline-flex min-h-11 items-center font-semibold text-[#0A5BE0] underline underline-offset-2"
                >
                  {/* Teks tautan. */}
                  Pasang dan hubungkan ekstensi
                </Link>
                {/* Tautan panduan ekstensi (halaman bantuan). */}
                {/* href: Alamat panduan. */}
                {/* className: Kelas tampilan. */}
                <a
                  href={EXTENSION_GUIDE_HREF}
                  className="inline-flex min-h-11 items-center font-semibold text-[#0A5BE0] underline underline-offset-2"
                >
                  {/* Teks tautan. */}
                  Lihat panduan ekstensi
                </a>
              </div>
            </div>
            {/* Tombol Tutup: onClick menyimpan penutupan banner dan menyembunyikannya sekarang. */}
            {/* type: Bukan tombol kirim. */}
            {/* onClick: Klik menutup banner: */}
            {/* aria-label: Nama tombol untuk pembaca layar. */}
            {/* className: Kelas tampilan. */}
            <button
              type="button"
              onClick={() => {
                // ingat di penyimpanan browser,
                dismissExtensionBanner();
                // dan sembunyikan sekarang.
                setExtensionBannerDismissed(true);
              }}
              aria-label="Tutup panduan ekstensi"
              className="min-h-11 shrink-0 rounded-lg border border-[#0A5BE0]/30 bg-white px-3 text-xs font-semibold text-[#0A5BE0] transition hover:bg-[#0A5BE0]/10"
            >
              {/* Teks tombol. */}
              Tutup
            </button>
          </div>
        )}
      </header>

      {/* Daftar lowongan */}
      {listView === "scanning" ? (
        // STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
        <div role="status" data-testid="jobs-scanning-state" className="flex flex-col items-center justify-center gap-2 py-20 text-center">
          {/* Spinner berputar. */}
          <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          {/* Teks status pencarian. */}
          <p className="font-semibold">Mencari lowongan baru...</p>
          {/* Keterangan pencarian. */}
          <p className="max-w-md text-sm text-muted-foreground">
            {/* Penjelasan kenapa daftar lama disembunyikan selama memindai. */}
            Kartu hasil pencarian sebelumnya disembunyikan sampai pencarian ini selesai. Pencarian dari banyak situs bisa memakan waktu lebih dari satu menit.
          </p>
        </div>
      // Bukan sedang memindai: periksa apakah daftar masih dimuat.
      ) : listView === "loading" ? (
        // Wadah status memuat.
        <div role="status" className="flex items-center justify-center py-20">
          {/* Spinner berputar. */}
          <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
          {/* Teks "Memuat lowongan...". */}
          {/* Teks memuat. */}
          <span className="ml-3 text-muted-foreground">Memuat lowongan...</span>
        </div>
      // Pemuatan gagal: tampilkan kotak galat dengan tombol coba lagi.
      ) : listView === "error" ? (
        // ErrorState: pesan galat; onRetry menyalakan loading lalu fetchJobs lagi.
        // title: Judul kotak galat.
        // message: Pesan galat dari state.
        // onRetry: Tombol Coba lagi mengambil ulang data.
        <ErrorState
          title="Lowongan belum bisa dimuat"
          message={loadError}
          onRetry={() => { setLoading(true); fetchJobs(searchQuery); }}
        />
      // Ada lowongan untuk ditampilkan.
      ) : listView === "list" ? (
        <>
          {/* Pemberitahuan kecil saat daftar lama masih tampil sambil data baru diambil. */}
          {fetching && (
            // role status membuat pembaca layar mengumumkan pembaruan tanpa mengganggu.
            <p role="status" className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#0A5BE0]/20 bg-[#0A5BE0]/5 px-3 py-1.5 text-xs font-medium text-[#0A5BE0]">
              {/* Ikon berputar; disembunyikan dari pembaca layar. */}
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              {/* Teks selagi memperbarui di latar. */}
              Memperbarui daftar lowongan...
            </p>
          )}
          {/* Peringatan bila tanda sudah dilamar gagal dimuat. */}
          {appliedError && (
            // Disertai tombol untuk mencoba lagi, agar pengguna tidak melamar dua kali karena tanda hilang.
            <div role="alert" data-testid="applied-load-error" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              {/* Pesan galat status lamaran. */}
              <span className="min-w-0 flex-1">{appliedError}</span>
              {/* Tombol coba lagi. */}
              <button type="button" onClick={reloadApplied} className="min-h-11 rounded-lg bg-amber-600 px-4 font-semibold text-white">
                Coba lagi
              </button>
            </div>
          )}
          {/* Peringatan bila skill profil gagal dimuat. */}
          {skillsError && (
            // Tanpa skill, urutan kecocokan tidak akurat, jadi pengguna diberi tahu.
            <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border-2 border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {/* Pesan galat skill profil. */}
              <span className="min-w-0 flex-1">{skillsError}</span>
              {/* Tombol coba lagi. */}
              <button type="button" onClick={loadProfileSkills} className="min-h-11 rounded-lg bg-red-600 px-4 font-semibold text-white">
                Coba lagi
              </button>
            </div>
          )}
        {/* Daftar lowongan. */}
        <ul className="space-y-4" aria-label="Daftar lowongan">
          {/* .map menggambar satu item per lowongan di shownJobs. */}
          {shownJobs.map((job, i) => (
            // Item daftar; key = id lowongan; style animasi muncul bertahap (jeda i * 0.05 detik).
            <li key={job.id} style={{ animation: `fadeInUp 0.35s ease-out ${i * 0.05}s both` }}>
              {/* JobCard: props menurunkan lowongan, skor, status tersimpan, dan callback (simpan, lamar, detail diperbarui). */}
              {/* job: Data lowongan untuk satu kartu. */}
              {/* match: Skor kecocokan. */}
              {/* matchUnavailable: Alasan bila skor tidak bisa dihitung. */}
              {/* isSaved: Apakah sudah disimpan. */}
              {/* onToggleSave: Aksi tombol simpan. */}
              {/* onApply: Aksi tombol lamar. */}
              {/* onJobUpdated: Dipanggil bila rincian lowongan diperbarui. */}
              {/* applied: Status lamaran yang sudah ada. */}
              {/* outsideIndonesia: Penanda lowongan di luar Indonesia. */}
              {/* detailAttempts: Catatan percobaan memuat rincian, agar tidak diulang. */}
              <JobCard
                job={job}
                match={matchOf(job)}
                matchUnavailable={skillsError ? "Kecocokan belum bisa dihitung. Skill profilmu belum termuat." : undefined}
                isSaved={savedJobs.has(job.id)}
                onToggleSave={() => toggleSaveJob(job)}
                onApply={() => handleApply(job)}
                onJobUpdated={handleJobUpdated}
                applied={applied[job.id]}
                outsideIndonesia={Boolean(scanResult?.outsideUrls?.has(String(job.external_url ?? "")))}
                detailAttempts={detailAttempts.current}
              />
            </li>
          ))}
        </ul>
        </>
      // Selain itu: tidak ada lowongan yang bisa ditampilkan.
      ) : (
        // Layar daftar kosong.
        <div data-testid="jobs-empty-state" className="text-center py-16">
          {/* Ikon otak. */}
          <Brain className="h-12 w-12 mx-auto text-[#999999] mb-4" aria-hidden="true" />
          {/* Judul layar kosong. */}
          <h2 className="text-lg font-semibold mb-2">{emptyState.title}</h2>
          {/* Teks penjelas layar kosong. */}
          <p className="mx-auto max-w-md text-sm text-muted-foreground mb-6">{emptyState.text}</p>
          {/* STATUS UAT-022: SELESAI | unit+integrasi LOLOS (tests/searchHintsUiG6.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: "QA intern" Dealls 5 dari 5 kartu QA; "QA Engineer" Remote Greenhouse 0 hasil dengan petunjuk lokasi, bukti vault 51) | BEKU: jangan ubah */}
          {/* Petunjuk pencarian dari backend, hanya bila ada. */}
          {emptyState.hints && emptyState.hints.length > 0 && (
            // Kotak petunjuk.
            <div className="mx-auto mb-6 max-w-md space-y-2 rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 text-left text-sm text-amber-900">
              {/* .map menggambar satu paragraf per petunjuk. */}
              {emptyState.hints.map((hint, i) => (
                // Satu petunjuk.
                <p key={`${hint.code}-${i}`} data-testid="search-hint" data-hint-code={hint.code}>
                  {/* Pesan petunjuk dari hasil pencarian. */}
                  {hint.message}
                </p>
              ))}
            </div>
          )}
          {/* Tautan "Buka Profil" bila tindakannya profile. */}
          {emptyState.action === "profile" && (
            // Tautan ke profil bila daftar kosong karena profil belum lengkap.
            <Link to="/profile" className="inline-flex min-h-11 items-center rounded-xl bg-[#0A5BE0] px-6 text-sm font-semibold text-white hover:opacity-90 transition">
              {/* Teks tautan. */}
              Buka Profil
            </Link>
          )}
          {/* Tombol pemindai bila tindakannya scanner dan panel belum terbuka. */}
          {emptyState.action === "scanner" && !showScanner && (
            // type: Bukan tombol kirim.
            // onClick: Klik membuka panel pemindai.
            // className: Kelas tampilan.
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              className="min-h-11 px-6 rounded-xl bg-[#0A5BE0] text-white font-semibold text-sm hover:opacity-90 transition"
            >
              {/* Label tombol. */}
              {SCANNER_BUTTON_LABEL}
            </button>
          )}
        </div>
      )}

      {/* Modal Impor Lowongan Off-Portal (Poster, Caption, Link, QR) */}
      {/* OffPortalImportModal: open dan onOpenChange mengatur tampil; onSaved memuat ulang daftar; onApplySavedJob membuka modal lamar. */}
      {/* open: Jendela terbuka atau tidak. */}
      {/* onOpenChange: Dipanggil saat jendela dibuka atau ditutup. */}
      {/* onSaved: Dipanggil sesudah lowongan tersimpan: */}
      {/* onApplySavedJob: Aksi bila pengguna langsung ingin melamar. */}
      <OffPortalImportModal
        open={showOffPortalModal}
        onOpenChange={setShowOffPortalModal}
        onSaved={() => {
          // muat ulang daftar.
          if (!isMockMode()) void fetchJobs(searchQuery);
        }}
        onApplySavedJob={handleApply}
      />

      {/* Modal AI Apply */}
      {/* Modal Lamar dengan AI, hanya bila terbuka dan ada lowongan terpilih. */}
      {showApplyModal && selectedJob && (
        // AIApplyModal: props menurunkan data lowongan dan callback tutup, sukses, dan draf dibuat.
        // jobId: id lowongan yang dilamar.
        // jobTitle: Judul.
        // company: Perusahaan.
        // jobData: Data lengkap lowongan.
        // match: Skor kecocokan.
        // profileSkills: Skill profil untuk disorot.
        // applied: Status lamaran yang sudah ada.
        // onClose: Menutup jendela dan memperbarui tanda "sudah dilamar".
        // onSuccess: Sesudah sukses: muat ulang lowongan dan kuota.
        // onDraftCreated: Sesudah draf dibuat: perbarui kuota dan tanda lamaran.
        <AIApplyModal
          jobId={selectedJob.id}
          jobTitle={selectedJob.title}
          company={selectedJob.company}
          jobData={selectedJob}
          match={matchOf(selectedJob)}
          profileSkills={profileSkills}
          applied={applied[selectedJob.id]}
          onClose={() => { setShowApplyModal(false); setSelectedJob(null); reloadApplied(); }}
          onSuccess={() => { fetchJobs(searchQuery); reloadQuota(); }}
          onDraftCreated={() => { reloadQuota(); reloadApplied(); }}
        />
      )}
    </AppShell>
  );
}

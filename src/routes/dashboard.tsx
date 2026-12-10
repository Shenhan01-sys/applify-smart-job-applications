/**
 * src/routes/dashboard.tsx : halaman BERANDA setelah login (URL: /dashboard).
 *
 * PERAN FILE
 * Ini halaman pertama yang dilihat pengguna sesudah masuk. Isinya ringkasan akun: sapaan nama, sisa kuota draf AI
 * bulan ini (cincin), banner "Tindakan mendesak" (kartu di halaman Persetujuan yang menunggu pengguna), checklist
 * lima langkah untuk pengguna baru, tiga bulatan angka (Draf, Terkirim, Dibalas), enam aktivitas terbaru, dan empat
 * pintasan menu. Halaman ini HANYA MEMBACA data: tidak menulis ke database dan tidak pernah mengirim lamaran.
 *
 * ROUTING
 * Nama file `dashboard.tsx` otomatis menjadi URL `/dashboard` (routing berbasis file TanStack Router, lihat
 * src/routes/__root.tsx). `beforeLoad` di bawah berperan seperti middleware `auth` di Laravel: dijalankan SEBELUM
 * halaman digambar, dan kalau belum ada sesi login pengguna dialihkan ke /login (dengan `?redirect=` supaya setelah
 * login kembali ke sini).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: tautan menu dan logo di src/components/app/AppShell.tsx (daftar menu dari src/lib/navItems.ts);
 * tujuan sesudah login atau daftar (src/routes/login.tsx, src/routes/auth.callback.tsx, aturan di src/lib/onboarding.ts
 * fungsi postLoginTarget); tombol "Dashboard" di bilah atas beranda publik bila pengguna sudah login
 * (src/routes/index.tsx); tautan "Ke Beranda" di src/routes/profile.tsx; tujuan pengalihan di
 * src/routes/payment.success.tsx, src/routes/reset-password.tsx, dan src/routes/subscription.tsx.
 * Memanggil: Supabase langsung dari browser (src/lib/supabase.ts) untuk tabel `profiles`, `ai_applications` (di-join
 * ke `jobs`), `approval_requests`, dan fungsi database `get_quota_status`; backend Fastify lewat
 * src/services/automationApi.ts untuk daftar persetujuan (banner mendesak); src/services/emailApplyService.ts untuk
 * status agen tiap kartu; serta fungsi murni di src/lib/dashboardStats.ts, onboardingChecklist.ts, dashboardUrgent.ts,
 * quotaStatus.ts. Kerangka tampilan (sidebar, header) disediakan src/components/app/AppShell.tsx.
 *
 * ANALOGI LARAVEL/MYSQL
 * File ini gabungan `DashboardController@index` dan view Blade-nya. Bedanya, query dijalankan di BROWSER lewat
 * supabase-js, bukan di server PHP. Yang mencegah pengguna A melihat data pengguna B adalah RLS (Row Level Security)
 * di Postgres, mirip global scope `where user_id = auth()->id()` yang dipaksa oleh database sendiri. Query
 * `supabase.from("ai_applications").select("..., jobs(title, company)")` setara
 * `AiApplication::with('job:id,title,company')->where('user_id', $id)->latest()->limit(500)->get()` di Eloquent.
 *
 * DAFTAR ISI
 *   - isMockMode      : cek mode demo (VITE_MOCK_MODE=true) yang memakai data contoh, bukan data akun.
 *   - Route           : definisi rute /dashboard (penjaga login, judul tab, komponen halaman).
 *   - CountUp         : angka yang menghitung naik dari 0 (animasi), patuh pengaturan "kurangi gerak".
 *   - statusStyle     : memilih warna titik dan lencana untuk satu status lamaran.
 *   - DashboardPage   : komponen halaman: memuat data lewat dua useEffect, lalu menggambar semua bagian.
 *   - OnboardingChecklist : kartu checklist lima langkah untuk pengguna baru.
 *   - MissionControlStage : diorama ilustrasi agen + tiga bulatan angka + dua chip ringkasan.
 *   - Orb             : satu bulatan angka (ikon, angka animasi, label).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Dari mana angka Draf, Terkirim, dan Dibalas?
 *   J: Dari tabel `ai_applications` (di-join ke `jobs`) milik pengguna, maksimal 500 baris terbaru, lalu dihitung di
 *      browser oleh summarizeApplications (src/lib/dashboardStats.ts). Aturan "terkirim" ada satu tempat saja
 *      (isApplicationSent) dan juga dipakai halaman Lamaran Saya, jadi angka kedua halaman tidak bisa berbeda. Tabel
 *      lama `applications` sengaja tidak dibaca karena tidak ada alur yang mengisinya.
 *   T: Kenapa banner "Tindakan mendesak" dimuat di useEffect terpisah?
 *   J: Datanya datang dari backend Fastify (di Railway) yang bisa lambat atau tertidur. Kalau digabung ke
 *      Promise.all utama, seluruh Beranda ikut menunggu. Dengan efek sendiri, angka utama tampil dulu; kalau banner
 *      gagal dimuat ia cukup tidak tampil, bukan menjadi galat di Beranda.
 *   T: Apa yang terjadi kalau pengguna belum login lalu membuka /dashboard?
 *   J: `beforeLoad` melempar redirect ke /login sebelum komponen digambar. Kalau bagian itu dihapus, halaman tetap
 *      terbuka tetapi `user` null: tidak ada query yang jalan, layar menampilkan "Halo, Pengguna" dengan angka kosong.
 *      Data tetap aman karena RLS di Postgres menolak baca tanpa token.
 *   T: Apakah angka sisa kuota bisa diakali dengan mengubah kode di browser?
 *   J: Tidak berpengaruh pada batas sebenarnya. Angka di layar hanya tampilan hasil fungsi database
 *      `get_quota_status`; pembatasan kuota dijalankan di sisi server oleh Edge Function generate-application.
 */

// TanStack Router (pustaka routing React; peran mirip routes/web.php Laravel, tetapi petanya berupa file di src/routes):
//  - createFileRoute : mendaftarkan file ini sebagai rute "/dashboard".
//  - redirect        : fungsi yang LEMPAR pengalihan halaman (dipakai di beforeLoad).
//  - Link            : tautan pindah halaman tanpa memuat ulang browser (aplikasi satu halaman / SPA), beda dengan <a href>.
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
// Klien supabase-js tunggal untuk seluruh frontend (src/lib/supabase.ts): query tabel, panggil fungsi database (rpc), cek sesi.
import { supabase } from "@/lib/supabase";
// Kerangka halaman setelah login (sidebar + header + tab bawah di ponsel). Isi halaman ini dipasang sebagai `children`.
import AppShell from "@/components/app/AppShell";
// lucide-react = pustaka ikon SVG. Tiap nama (Bot, Zap, Send, ...) adalah komponen React kecil yang menggambar satu ikon.
import { Bot, Zap, Send, Search, Leaf, Settings, ChevronRight, CheckCircle2, FileText, AlertCircle, ShieldCheck, Circle, ArrowRight } from "lucide-react";
// Hook React. useState = variabel yang kalau diubah membuat layar digambar ulang. useEffect = kode yang berjalan SETELAH
// layar digambar, dan dijalankan lagi tiap kali nilai di array dependensinya berubah.
import { useEffect, useState } from "react";
// useAuth = hook pembaca sesi login dari AuthContext (src/contexts/AuthContext.tsx); di sini hanya butuh objek `user`.
import { useAuth } from "@/contexts/AuthContext";
// Data contoh (mockData) untuk mode demo. Dipakai hanya di cabang isMockMode() di dalam loadData; akun nyata tidak pernah
// memakainya.
// Sample data is only for the explicit demo mode (VITE_MOCK_MODE=true). A real account sees its own rows
// or an honest empty state, never sample numbers.
import { mockProfile as mockProfileData, mockSubscription, mockAIApplications } from "@/mocks/mockData";
// Layanan profil (src/services/profileService.ts). getSummary(userId) menghitung ringkasan profil (nama, jabatan, jumlah
// skill, pengalaman, pendidikan) yang dipakai untuk menilai apakah profil sudah layak.
import { profileService } from "@/services/profileService";
// needsOnboarding(ringkasan) : true bila profil belum memenuhi syarat AI Apply (src/lib/onboarding.ts). Aturan yang sama
// dipakai saat login untuk memutuskan masuk ke /profile atau /dashboard.
import { needsOnboarding } from "@/lib/onboarding";
// buildChecklist : fungsi murni yang menyusun lima langkah checklist beserta status selesai tiap langkah
// (src/lib/onboardingChecklist.ts). `type Checklist` = bentuk hasilnya (impor tipe saja, hilang saat build).
import { buildChecklist, type Checklist } from "@/lib/onboardingChecklist";
// describeError : mengubah galat teknis (Supabase, jaringan) menjadi kalimat Indonesia yang ramah (src/lib/authErrors.ts).
import { describeError } from "@/lib/authErrors";
// parseQuotaStatus : merapikan hasil fungsi database get_quota_status menjadi { quota, used, remaining, allowed }
// (aslinya di supabase/functions/_shared/quota.ts, diekspor ulang lewat src/lib/quotaStatus.ts). QuotaSummary = tipenya.
import { parseQuotaStatus, type QuotaSummary } from "@/lib/quotaStatus";
// Fungsi hitung murni untuk Beranda (src/lib/dashboardStats.ts): summarizeApplications (angka ringkasan), recentActivity
// (baris aktivitas terbaru), relativeTime ("5 mnt lalu"). DashApplication = bentuk satu baris ai_applications + jobs;
// DashStatus = gabungan nilai status yang sah (draft, ready, submitted, follow_up, responded, closed).
import { recentActivity, relativeTime, summarizeApplications, type DashApplication, type DashStatus } from "@/lib/dashboardStats";
// automationApi = pembungkus panggilan HTTP ke backend Fastify (src/services/automationApi.ts). Di file ini dipakai untuk
// membaca persetujuan pending dan riwayat persetujuan milik pengguna.
import { automationApi } from "@/services/automationApi";
// Peringkas banner "Tindakan mendesak" (src/lib/dashboardUrgent.ts). EMPTY_URGENT_SUMMARY (diberi nama pendek EMPTY_URGENT
// lewat `as`) = ringkasan kosong bernilai 0 semua; summarizeUrgentActions = menghitung kartu per kelompok;
// urgentLines = menyusun kalimat banner dari hitungan itu.
import { EMPTY_URGENT_SUMMARY as EMPTY_URGENT, summarizeUrgentActions, urgentLines, type UrgentActionsSummary } from "@/lib/dashboardUrgent";
// APPROVAL_HISTORY_LIMIT = berapa baris riwayat persetujuan yang dibaca (50). Dibuat sama dengan halaman Persetujuan supaya
// angka banner sama dengan kartu yang akan ditemui pengguna di sana.
import { APPROVAL_HISTORY_LIMIT } from "@/lib/approvalTabs";
// Tipe bentuk satu persetujuan (hanya tipe; tidak ada kode yang ikut terbawa ke hasil build).
import type { ApprovalLike } from "@/lib/emailApply";
// loadEmailApplyData : pemuat data status agen yang SAMA dengan halaman Persetujuan (src/services/emailApplyService.ts).
// Dipanggil dengan placementOnly supaya hanya data penempatan kartu yang dibaca.
import { loadEmailApplyData } from "@/services/emailApplyService";
// loginSearchWithRedirect : menyusun query `?redirect=/dashboard` untuk /login dan memvalidasinya agar tidak bisa dipakai
// untuk membuka situs lain (open redirect). Lihat src/lib/authRedirect.ts.
import { loginSearchWithRedirect } from "@/lib/authRedirect";

/**
 * isMockMode : apakah aplikasi berjalan dalam MODE DEMO.
 *
 * Nilai kembali: true bila variabel env `VITE_MOCK_MODE` persis bernilai teks "true". `import.meta.env` adalah cara Vite
 * membaca variabel env saat build, dan hanya variabel berawalan VITE_ yang sampai ke browser. Ditulis sebagai FUNGSI
 * (bukan konstanta) supaya dibaca ulang setiap dipanggil.
 *
 * Dipakai di tiga tempat: beforeLoad (mode demo tidak butuh login), loadData (isi state dengan data contoh), dan efek
 * banner mendesak (dilewati). Di production nilainya tidak "true", jadi akun nyata tidak pernah melihat angka contoh.
 *
 * Kalau diubah: mengganti perbandingan menjadi `!== undefined` akan menyalakan mode demo di production dan menampilkan
 * angka palsu ke pengguna sungguhan.
 */
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Route : definisi rute "/dashboard" (string ini harus sama dengan nama file; dibuat otomatis oleh generator router).
 *
 * Opsi yang dipakai:
 *   - beforeLoad : penjaga login. Jalan SEBELUM komponen digambar, menerima `{ location }` (alamat yang sedang dibuka).
 *   - head       : isi judul tab browser ("Beranda - Applify").
 *   - component  : DashboardPage, fungsi yang menggambar halaman.
 *
 * Kalau diubah: menghapus beforeLoad membuat halaman terbuka tanpa login (data tetap terlindung RLS, tetapi layar kosong);
 * mengganti `to: "/login"` mengubah tujuan pengguna yang belum masuk.
 */
export const Route = createFileRoute("/dashboard")({
  // Async karena membaca sesi itu butuh `await`. Langkah:
  //  1. Mode demo: langsung lolos (return tanpa melempar apa pun = lanjut menggambar halaman).
  //  2. getSession() membaca sesi login yang tersimpan di browser (umumnya dari localStorage, tanpa panggilan jaringan).
  //     `{ data: { session } }` = destructuring bersarang: ambil `data.session` langsung sebagai variabel `session`.
  //  3. Tanpa sesi: `throw redirect(...)` (dilempar, bukan di-return) memutus pemuatan dan membuka /login.
  //     `search` berisi `{ redirect: "<alamat sekarang>" }` bila alamatnya aman, sehingga login.tsx bisa mengembalikan
  //     pengguna ke sini sesudah masuk.
  beforeLoad: async ({ location }) => {
    if (isMockMode()) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // Judul tab browser. Tanda hubung panjang di string ini adalah bagian teks tampilan asli, bukan komentar.
  head: () => ({ meta: [{ title: "Beranda — Applify" }] }),
  component: DashboardPage,
});

/**
 * CountUp : angka yang "menghitung naik" dari 0 sampai nilai tujuan (dipakai di tiga bulatan angka Orb).
 *
 * Props:
 *   - to       : angka tujuan (bilangan bulat).
 *   - duration : lama animasi dalam milidetik (bawaan 1500). Sintaks `duration = 1500` di destructuring = nilai bawaan
 *                bila prop tidak diberikan.
 * Nilai kembali: elemen <span> berisi angka yang sedang tampil.
 *
 * Cara kerja:
 *   1. Tentukan apakah animasi dimatikan: pengguna meminta gerak dikurangi (media query prefers-reduced-motion) atau
 *      halaman sedang dirender statis oleh alat video Remotion (bendera window.__REMOTION_STATIC__). Bendera Remotion
 *      tidak dipasang oleh kode lain di src atau tests; dugaan: sisa dari pembuatan video demo.
 *   2. State `val` = angka yang tampil. Awalnya 0, atau langsung `to` bila animasi dimatikan.
 *   3. useEffect menjalankan loop requestAnimationFrame (browser memanggil fungsi `step` sebelum tiap gambar layar):
 *      progres p = waktu berjalan / duration (maksimal 1), dan angka = floor((1 - (1 - p)^4) * to). Rumus 1-(1-p)^4 =
 *      kurva "ease-out" (cepat di awal, melambat di akhir).
 *   4. Fungsi cleanup (yang di-return efek) membatalkan frame berikutnya saat komponen dilepas atau efek dijalankan ulang.
 *
 * Kasus tepi: `to` berubah (misalnya setelah data selesai dimuat) memulai animasi lagi dari 0. Array dependensi
 * [to, duration, remotion] menentukan kapan efek diulang.
 * Efek samping: hanya menjadwalkan animasi di browser; tidak menyentuh data.
 *
 * Kalau diubah: pangkat 4 diganti 2 membuat perlambatan lebih landai; menghapus cabang `remotion` membuat pengguna yang
 * meminta gerak dikurangi tetap melihat animasi (menyalahi aksesibilitas).
 */
function CountUp({ to, duration = 1500 }: { to: number; duration?: number }) {
  // typeof window !== "undefined" : pengaman supaya tidak error bila kode ini sempat jalan di lingkungan tanpa browser.
  // window.matchMedia("(prefers-reduced-motion: reduce)").matches = true bila sistem operasi pengguna diatur "kurangi gerak".
  // Angka langsung tampil tanpa hitung naik bila pengguna meminta gerak dikurangi (prefers-reduced-motion).
  const reduceMotion = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // `(window as any).__REMOTION_STATIC__` : `as any` mematikan pemeriksaan tipe untuk properti yang tidak dikenal TypeScript.
  // Hasil `a || b`: bendera Remotion bila ada, kalau tidak, nilai reduceMotion.
  const remotion = (typeof window !== "undefined" && (window as any).__REMOTION_STATIC__) || reduceMotion;
  // useState(nilaiAwal) mengembalikan pasangan [nilai, fungsiPengubah]. Mengubah nilai lewat setVal membuat komponen digambar ulang.
  const [val, setVal] = useState(remotion ? to : 0);
  // Efek berjalan setelah gambar pertama, dan diulang bila salah satu dari [to, duration, remotion] berubah.
  useEffect(() => {
    // Mode tanpa animasi: langsung tampilkan angka akhir, jangan jadwalkan frame apa pun (return kosong = tanpa cleanup).
    if (remotion) { setVal(to); return; }
    // raf = nomor frame terjadwal (untuk dibatalkan). start = cap waktu frame pertama; null sampai frame pertama tiba.
    let raf = 0; let start: number | null = null;
    // step dipanggil browser dengan `ts` = waktu dalam milidetik. Frame pertama menetapkan start, jadi p mulai dari 0.
    const step = (ts: number) => {
      if (start === null) start = ts;
      // Math.min(..., 1) menjaga p tidak melebihi 1 walau frame terakhir terlambat.
      const p = Math.min((ts - start) / duration, 1);
      // Rumus ease-out pangkat empat. Math.pow(x, 4) = x pangkat 4. Math.floor membuang pecahan supaya angka bulat.
      setVal(Math.floor((1 - Math.pow(1 - p, 4)) * to));
      // Selama belum sampai 100%, jadwalkan frame berikutnya (rekursi lewat browser, bukan loop biasa).
      if (p < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    // Cleanup: batalkan frame yang masih tertunda agar tidak memanggil setVal pada komponen yang sudah hilang.
    return () => cancelAnimationFrame(raf);
  }, [to, duration, remotion]);
  return <span>{val}</span>;
}

/**
 * statusStyle : memilih kelas warna Tailwind untuk satu status lamaran.
 *
 * Parameter: status (DashStatus). Nilai kembali: objek { dot, bg } berisi dua string kelas. `dot` = warna titik kecil,
 * `bg` = warna latar, bingkai, dan teks lencana status di daftar Aktivitas terbaru.
 *
 * Langkah: switch menurut status. "submitted" biru, "follow_up" kuning, "responded" hijau kebiruan; semua yang lain
 * (draft, ready, closed) abu-abu lewat `default`.
 *
 * Catatan Tailwind: nama kelas ditulis utuh di sini (bukan disusun dari potongan string) karena Tailwind memindai teks
 * kode untuk tahu kelas mana yang harus dibuat; kelas yang disusun dinamis tidak ikut terbuat di CSS.
 *
 * Kalau diubah: menambah status baru di DashStatus tanpa menambah `case` di sini membuatnya tampil abu-abu (jatuh ke default).
 */
function statusStyle(status: DashStatus): { dot: string; bg: string } {
  switch (status) {
    case "submitted": return { dot: "bg-[#0A5BE0]", bg: "bg-blue-50 border-blue-200 text-blue-700" };
    case "follow_up": return { dot: "bg-[#F59E0B]", bg: "bg-amber-50 border-amber-200 text-amber-800" };
    case "responded": return { dot: "bg-[#14B8A6]", bg: "bg-teal-50 border-teal-200 text-teal-700" };
    default: return { dot: "bg-neutral-400", bg: "bg-neutral-100 border-neutral-200 text-neutral-700" };
  }
}

/**
 * DashboardPage : komponen halaman /dashboard (di-export, tetapi hanya dipakai oleh Route di atas).
 *
 * Tanpa props. Nilai kembali: elemen React (pohon tampilan) dibungkus <AppShell>.
 *
 * STATE (variabel useState):
 *   - profile           : { full_name, resume_url } dari tabel profiles, atau null. Hanya dipakai untuk nama sapaan.
 *   - applications      : maksimal 500 lamaran terbaru (ai_applications + jobs). Sumber semua angka dan daftar aktivitas.
 *   - profileIncomplete : true = profil belum lengkap, false = lengkap, null = belum diketahui (gagal dibaca).
 *   - hasResume         : ada CV terunggah atau tidak; null = belum diketahui.
 *   - approvedCount     : jumlah persetujuan berstatus approved; null = belum diketahui.
 *   - quota             : ringkasan kuota draf bulan ini, atau null bila tidak diketahui (cincin tampil "-").
 *   - urgent            : ringkasan banner tindakan mendesak (awal: semuanya 0).
 *   - loading           : true selama data utama belum selesai; menampilkan layar "Memuat ringkasanmu...".
 *   - loadError         : pesan galat bila data utama gagal; string kosong = tidak ada galat.
 *   - reloadKey         : angka pemicu muat ulang. Tombol "Coba lagi" menaikkannya, dan karena ia ada di array
 *                         dependensi kedua useEffect, keduanya jalan lagi.
 *
 * Pola penting: nilai null dibedakan dari 0 atau false supaya layar jujur. Data yang gagal dibaca tampil "-" atau
 * "belum diketahui", bukan angka karangan.
 *
 * Kalau diubah: menggeser pemuatan banner ke Promise.all utama membuat Beranda menunggu backend persetujuan; mengubah
 * `.limit(500)` mengubah batas hitungan (teks "hingga 500 lamaran terbaru" di bawah ikut harus disesuaikan).
 */
export function DashboardPage() {
  // Objek pengguna dari sesi login. Referensinya dijaga stabil oleh AuthContext selama pengguna yang sama, jadi
  // useEffect yang bergantung padanya tidak jalan berulang saat token dibarui di latar belakang.
  const { user } = useAuth();
  // `useState<any>(null)` : angka di dalam <...> adalah tipe generik; `any` = tipe bebas (tidak ketat), awalnya null.
  const [profile, setProfile] = useState<any>(null);
  // `useState<DashApplication[]>([])` : daftar kosong yang kelak berisi baris lamaran bertipe DashApplication.
  const [applications, setApplications] = useState<DashApplication[]>([]);
  // true bila profil belum lengkap; null = belum diketahui (jangan tampilkan ajakan yang bisa salah)
  const [profileIncomplete, setProfileIncomplete] = useState<boolean | null>(null);
  // Fakta checklist pengguna baru: CV terunggah dan jumlah persetujuan yang disetujui. null = belum diketahui.
  const [hasResume, setHasResume] = useState<boolean | null>(null);
  const [approvedCount, setApprovedCount] = useState<number | null>(null);
  // null = unknown (the call failed or there is no data), so the ring shows a dash instead of a made-up number
  const [quota, setQuota] = useState<QuotaSummary | null>(null);
  const [urgent, setUrgent] = useState<UrgentActionsSummary>(EMPTY_URGENT);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  // EFEK 1: memuat data utama Beranda. Dependensi [user, reloadKey]: jalan saat pertama dirender, saat pengguna berganti
  // (login atau logout), dan saat tombol "Coba lagi" menaikkan reloadKey. Dibungkus fungsi async bernama loadData karena
  // callback useEffect sendiri tidak boleh async.
  useEffect(() => {
    async function loadData() {
      // Tanpa pengguna login: kosongkan semua state lalu berhenti. Tidak ada query yang dijalankan.
      if (!user?.id) {
        // BS-07: bersihkan state akun lama saat logout di tab lain agar tidak tertinggal di layar.
        setProfile(null);
        setApplications([]);
        setProfileIncomplete(null);
        setHasResume(null);
        setApprovedCount(null);
        setQuota(null);
        setUrgent(EMPTY_URGENT);
        setLoadError("");
        setLoading(false);
        return;
      }
      // Mulai pemuatan baru: hapus pesan galat lama (tombol "Coba lagi" juga sudah menyalakan loading).
      setLoadError("");
      // Mode demo: isi state dari data contoh lokal, tanpa menghubungi Supabase sama sekali, lalu keluar (return).
      if (isMockMode()) {
        setProfile(mockProfileData);
        setApplications(mockAIApplications as unknown as DashApplication[]);
        setProfileIncomplete(false);
        setHasResume(true);
        setApprovedCount(1);
        setUrgent(EMPTY_URGENT);
        setQuota({ quota: mockSubscription.monthly_quota, used: mockSubscription.used_quota, remaining: mockSubscription.monthly_quota - mockSubscription.used_quota, allowed: true });
        setLoading(false);
        return;
      }
      // try/catch/finally : try = langkah yang bisa gagal; catch = tangani galat; finally = SELALU jalan (mematikan loading).
      try {
        // Promise.all([...]) menjalankan lima pekerjaan SEKALIGUS (paralel) dan menunggu semuanya selesai. Hasilnya array
        // dengan urutan yang sama, diambil lewat destructuring: [p, apps, q, summary, approvedRes]. Lebih cepat daripada
        // menunggu satu per satu. Hanya kueri `apps` yang kalau gagal membatalkan seluruh pemuatan (baris `throw` di bawah).
        //   1) p    : SELECT full_name, resume_url FROM profiles WHERE id = :uid LIMIT 1. `.maybeSingle()` =
        //             hasil nol atau satu baris (null bila tidak ada, galat bila lebih dari satu).
        //   2) apps : SELECT a.id, a.status, a.submitted_at, a.created_at, j.title, j.company FROM ai_applications a
        //             LEFT JOIN jobs j ON j.id = a.job_id WHERE a.user_id = :uid ORDER BY a.created_at DESC LIMIT 500.
        //             Tulisan `jobs(title, company)` di select = "sambungkan tabel jobs lewat foreign key dan ambil dua
        //             kolom ini" (PostgREST); hasilnya objek bersarang `row.jobs.title`.
        //   3) q    : memanggil fungsi database get_quota_status(p_user_id) lewat rpc (remote procedure call).
        //   4) summary : ringkasan profil lalu `needsOnboarding`. `.then(sukses, gagal)` dengan dua argumen: bila membaca
        //             gagal, hasilnya jadi null (bukan galat), sehingga profil gagal dibaca tidak merusak Beranda.
        //   5) approvedRes : hitungan persetujuan approved (lihat komentar di dalam daftar).
        // Same sources as the rest of the app: drafts and their status live in ai_applications (joined to
        // jobs), the monthly draft quota comes from the get_quota_status function the Edge Function uses.
        const [p, apps, q, summary, approvedRes] = await Promise.all([
          supabase.from("profiles").select("full_name, resume_url").eq("id", user.id).maybeSingle(),
          // Kueri lamaran (rantai pemanggilan di bawah): from = tabel, select = kolom yang diminta (`jobs(...)` = relasi ke
          // tabel lowongan), eq = filter WHERE, order = ORDER BY (terbaru dulu), limit(500) = LIMIT. Urutan terbaru dulu
          // penting karena limit memotong sisanya, jadi yang terbuang adalah lamaran paling lama.
          supabase
            .from("ai_applications")
            .select("id, status, submitted_at, created_at, jobs(title, company)")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(500),
          // rpc("get_quota_status", { p_user_id }) : memanggil fungsi tersimpan di Postgres dengan argumen bernama.
          supabase.rpc("get_quota_status", { p_user_id: user.id }),
          // Gagal membaca ringkasan profil tidak boleh memblokir dashboard: cukup tidak menampilkan ajakan.
          profileService.getSummary(user.id).then((x) => needsOnboarding(x), () => null),
          // Kueri hitungan persetujuan, di bawah: { count: "exact", head: true } meminta hitungan baris saja
          // (SELECT COUNT(*) FROM approval_requests WHERE user_id = :uid AND status = 'approved'), tanpa mengunduh barisnya.
          // Langkah "Periksa dan setujui" di checklist: cukup jumlahnya. Galat = belum diketahui, bukan 0.
          supabase.from("approval_requests").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "approved"),
        ]);
        // Hanya galat kueri lamaran yang dianggap fatal. Kueri lain yang gagal cukup menghasilkan nilai "belum diketahui".
        if (apps.error) throw new Error(apps.error.message);
        // `?? null` : bila data undefined, pakai null. Dua cast `as unknown as X` meyakinkan TypeScript bahwa bentuk datanya
        // sesuai tipe DashApplication (hasil join bertipe longgar).
        setProfile(p.data ?? null);
        setApplications((apps.data ?? []) as unknown as DashApplication[]);
        setProfileIncomplete(summary);
        // `!!x?.resume_url` : `?.` berhenti dengan aman bila x null; `!!` mengubah teks/null menjadi true atau false.
        // Bila kueri profil gagal, hasilnya null (belum diketahui), bukan false.
        setHasResume(p.error ? null : !!(p.data as { resume_url?: string | null } | null)?.resume_url);
        // Operator berantai: `error ? null : (count ?? 0)`. Galat = belum diketahui (null); berhasil tanpa hitungan = 0.
        setApprovedCount(approvedRes.error ? null : approvedRes.count ?? 0);
        // parseQuotaStatus merapikan hasil fungsi database (aslinya larik berisi satu baris) menjadi objek QuotaSummary.
        setQuota(q.error ? null : parseQuotaStatus(q.data));
      } catch (err) {
        // Galat apa pun dari try: catat di konsol dan simpan pesan ramah untuk ditampilkan di kotak merah beserta tombol
        // "Coba lagi".
        console.error("Dashboard load failed:", err);
        setLoadError(describeError(err, "Data belum bisa dimuat."));
      } finally {
        // Selalu matikan layar "memuat", baik sukses maupun gagal.
        setLoading(false);
      }
    }
    // Panggil fungsi async di atas (hasilnya Promise yang sengaja tidak ditunggu).
    loadData();
  }, [user, reloadKey]);

  // EFEK 2 (komentar lama di bawah menjelaskan alasannya): banner "Tindakan mendesak". Dependensi [userId, reloadKey]: jalan
  // sekali per login dan sekali per "Coba lagi". Sengaja terpisah dari efek utama, tanpa polling (pengambilan data berulang),
  // dan hanya membaca. Pada `const userId = user?.id`, `?.` (optional chaining) berarti: bila `user` null hasilnya undefined,
  // bukan galat. Teks id (bukan objek user) dipakai sebagai dependensi supaya efek tidak jalan ulang hanya karena objek user
  // diganti.
  // E2E-06: banner Tindakan mendesak dimuat terpisah dari data utama. Persetujuan pending datang dari backend
  // (Railway) yang bisa lambat atau tertidur, jadi Beranda tidak boleh menunggunya. Dimuat sekali per login dan per
  // "Coba lagi", tanpa polling. Hanya membaca.
  // Angkanya harus sama dengan kartu di tab Menunggu halaman Persetujuan (audit 26 November 2026: kartu Binance
  // "Perlu dicek" ada di Menunggu, tetapi banner tidak menyebutnya). Karena itu datanya dibaca oleh pemuat yang sama
  // (loadEmailApplyData: log agen, klaim, tugas email, lowongan, dengan RLS ke baris milik sendiri), dengan batas Riwayat
  // yang sama, dan kartunya ditempatkan oleh fungsi yang sama (splitApprovalTabs lewat summarizeUrgentActions).
  const userId = user?.id;
  useEffect(() => {
    // Dilewati bila belum login atau mode demo (banner tidak ditampilkan di mode demo).
    if (!userId || isMockMode()) return;
    // Bendera `cancelled` mencegah hasil basi: bila efek dibersihkan (pengguna logout atau reload) sebelum permintaan
    // selesai, hasilnya dibuang dan tidak dituliskan ke state.
    let cancelled = false;
    // IIFE async: fungsi async tanpa nama yang langsung dipanggil `(async () => {...})()` agar bisa memakai await.
    (async () => {
      try {
        // Dua pembacaan berjalan paralel. `.catch(() => [])` mengubah kegagalan menjadi daftar kosong, jadi satu
        // kegagalan tidak membatalkan yang lain.
        const [pendingApprovals, history] = await Promise.all([
          automationApi.getPendingApprovals().catch(() => []),
          // Gagal = tanpa persetujuan yang sudah disetujui: banner hanya menghitung draf pending.
          automationApi.getApprovalHistory({ limit: APPROVAL_HISTORY_LIMIT }).catch(() => undefined),
        ]);
        // Array.isArray(history) menjadi pagar: status kartu hanya dimuat bila riwayat benar-benar berupa daftar.
        // `history as unknown as ApprovalLike[]` = penyesuaian tipe untuk TypeScript saja, tidak mengubah nilai.
        // Gagal = status agen belum terbaca, sama seperti halaman Persetujuan: tidak ada kartu disetujui yang dihitung.
        const data = Array.isArray(history)
          ? await loadEmailApplyData(history as unknown as ApprovalLike[], { placementOnly: true }).catch(() => undefined)
          : undefined;
        // Jangan menulis state kalau efek sudah dibatalkan (komponen berganti pengguna atau sudah dilepas).
        if (cancelled) return;
        // summarizeUrgentActions meletakkan tiap kartu ke tahapnya dengan aturan yang sama dengan halaman Persetujuan,
        // lalu menghitung per kelompok. Tanpa `data` status agen dianggap belum terbaca: kartu yang sudah disetujui tidak dihitung,
        // yang dihitung hanya draf yang menunggu keputusan.
        setUrgent(summarizeUrgentActions({ pendingApprovals, history, data }));
      } catch (err) {
        // Galat tak terduga: tidak mengganggu Beranda; banner dikosongkan.
        // Banner hanya pelengkap: gagal dimuat berarti tidak tampil, bukan galat di Beranda.
        console.warn("Urgent actions load skipped:", err);
        if (!cancelled) setUrgent(EMPTY_URGENT);
      }
    })();
    // Cleanup: dijalankan saat efek diulang atau komponen dilepas. Menyalakan bendera pembatal.
    return () => {
      cancelled = true;
    };
  }, [userId, reloadKey]);

  // CABANG PEMUATAN: selama loading true, tampilkan hanya layar tunggu (ikon agen berputar + teks) di dalam AppShell,
  // lalu berhenti (return) sebelum menghitung angka. role="status" membuat pembaca layar membacakan perubahannya.
  if (loading) {
    return (
      <AppShell>
        <div role="status" className="min-h-[60vh] flex flex-col items-center justify-center gap-4">
          <div className="relative w-12 h-12 flex items-center justify-center" aria-hidden="true">
            <div className="absolute inset-0 border-2 border-neutral-200 rounded-full" />
            <div className="absolute inset-0 border-2 border-[#A3E635] rounded-full border-t-transparent animate-spin" />
            <Bot className="w-5 h-5 text-neutral-400" />
          </div>
          <p className="text-sm text-neutral-600">Memuat ringkasanmu...</p>
        </div>
      </AppShell>
    );
  }

  // Nilai turunan, dihitung ulang setiap render dari state di atas (bukan state baru).
  //  - name      : nama lengkap profil; kalau kosong pakai bagian email sebelum "@"; kalau tidak ada pakai "Pengguna".
  //                Rantai `a || b || c` mengambil nilai pertama yang tidak kosong.
  const name = profile?.full_name || user?.email?.split("@")[0] || "Pengguna";
  // stats : hitungan Draf, Siap dikirim, Terkirim, Ditindaklanjuti, Dibalas dari daftar lamaran (satu sumber dengan papan
  // Lamaran Saya, lihat dashboardStats.ts).
  const stats = summarizeApplications(applications);
  // checklist : lima langkah onboarding. `profileComplete` dibalik dari profileIncomplete (null tetap null). Drafts diisi
  // stats.total (semua lamaran yang dikenali), sent dari stats.sent.
  const checklist = buildChecklist({
    profileComplete: profileIncomplete === null ? null : !profileIncomplete,
    hasResume,
    drafts: stats.total,
    approved: approvedCount,
    sent: stats.sent,
  });
  // Enam aktivitas terbaru (urut terbaru dulu) untuk kartu "Aktivitas terbaru".
  const activity = recentActivity(applications, 6);

  // Cincin kuota (lingkaran SVG): C = keliling lingkaran berjari-jari 18 = 2 x pi x 18. Garis cincin digambar dengan
  // strokeDasharray = C (satu garis panjang penuh), dan strokeDashoffset menggeser garis itu. Offset = C berarti kosong,
  // offset = 0 berarti cincin penuh.
  // ringOffset = C - (terpakai / kuota) x C, dengan rasio dijepit maksimal 1 dan pembagi minimal 1 (menghindari bagi nol).
  // Tanpa data kuota, offset = C (cincin kosong). Catatan: cincin MENGISI seiring kuota terpakai, sedangkan angka di
  // tengah menampilkan SISA kuota, jadi saat kuota baru, cincin kosong dan angka besar.
  const C = 2 * Math.PI * 18;
  const ringOffset = quota ? C - Math.min(quota.used / Math.max(quota.quota, 1), 1) * C : C;

  // STRUKTUR TAMPILAN (JSX) DashboardPage, dari atas ke bawah. (Komentar ditaruh di sini karena komentar di dalam markup
  // JSX tidak diperbolehkan.) Seluruhnya dibungkus <AppShell> (sidebar + header).
  //  1. Baris atas: lencana "Tahap uji coba", sapaan "Halo, {name}.", tanda "Mode demo: data contoh" (hanya bila mode demo),
  //     dan kartu cincin kuota "Sisa draf AI bulan ini".
  //  2. Kotak merah role="alert" bila loadError terisi, dengan tombol "Coba lagi" (menyalakan loading dan menaikkan reloadKey).
  //  3. Banner "Tindakan mendesak" (data-testid="dashboard-urgent-actions") bila urgent.total > 0 dan tidak ada galat. Isinya
  //     satu baris per kelompok dari urgentLines, plus tautan "Tinjau di Persetujuan" ke /approvals.
  //  4. <OnboardingChecklist> bila tidak ada galat dan checklist belum selesai semua (hilang sendiri saat lengkap).
  //  5. <MissionControlStage> (tiga bulatan angka) bila ada lamaran atau ada galat. Akun tanpa lamaran tidak diberi tiga
  //     bulatan 0; checklist di atas yang menunjuk langkahnya.
  //  6. Catatan "hingga 500 lamaran terbaru" bila daftar sudah menyentuh batas 500.
  //  7. Dua kolom: kiri "Aktivitas terbaru" (enam baris, status berwarna dari statusStyle, atau teks kosong yang jujur);
  //     kanan "Pintasan" ke /jobs, /approvals, /green-career, /automation-settings.
  // Sintaks JSX yang dipakai: `{kondisi && (<tag/>)}` = tampilkan tag hanya bila kondisi benar; `{daftar.map((x) => (<tag/>))}`
  // = ulangi tag untuk tiap elemen daftar (mirip @foreach di Blade), dan `key` wajib unik agar React tahu elemen mana yang sama.
  // Kelas animate-dbFadeUp, animate-dbPopIn dan sebagainya didefinisikan di src/styles.css (animasi masuk dan diorama).
  return (
    <AppShell>
      <div className="w-full max-w-6xl mx-auto flex flex-col gap-10">
        {/* Top row: greeting + quota */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6 opacity-0 animate-dbFadeUp">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-neutral-900 text-white text-xs font-bold shadow-sm">
              <Zap className="text-[#A3E635] w-3.5 h-3.5" aria-hidden="true" /> Tahap uji coba
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-neutral-900 mt-4 tracking-tight">Halo, {name}.</h1>
            <p className="font-sans text-neutral-500 mt-1.5 text-sm sm:text-base">Berikut ringkasan lamaran di akunmu.</p>
            {isMockMode() && <p className="mt-2 inline-block text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">Mode demo: data contoh</p>}
          </div>
          <div className="glass-solid rounded-2xl p-3 flex items-center gap-4 min-w-[200px] hover:shadow-md transition-shadow">
            <div className="relative w-12 h-12 shrink-0">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
                <circle cx="24" cy="24" r="18" fill="none" stroke="#f5f5f5" strokeWidth="4" />
                <circle cx="24" cy="24" r="18" fill="none" stroke="#A3E635" strokeWidth="4" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={ringOffset} className="transition-all duration-1000 ease-out" />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center font-mono font-bold text-xs text-neutral-900">{quota ? quota.remaining : "-"}</div>
            </div>
            <div>
              <p className="font-display text-sm font-bold text-neutral-900">Sisa draf AI bulan ini</p>
              <p className="font-sans text-xs text-neutral-600 mt-0.5">{quota ? `Bulan ini, terpakai ${quota.used} dari ${quota.quota}` : "Tidak diketahui"}</p>
            </div>
          </div>
        </div>

        {loadError && (
          <div role="alert" className="rounded-2xl border-2 border-red-200 bg-red-50 p-4 text-sm text-red-700 flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" /> Data lamaran belum bisa dimuat. {loadError} Angka di bawah belum tentu benar.</span>
            <button type="button" onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }} className="min-h-11 px-4 rounded-lg bg-red-600 text-white text-sm font-semibold shrink-0">Coba lagi</button>
          </div>
        )}

        {/* E2E-06: Tampilkan tindakan mendesak yang perlu segera diperiksa pengguna */}
        {!loadError && urgent.total > 0 && (
          <section
            data-testid="dashboard-urgent-actions"
            aria-label="Tindakan mendesak"
            className="rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <p className="font-display text-base font-bold text-amber-950 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                Ada {urgent.total} tindakan yang perlu segera dicek
              </p>
              <ul className="text-sm text-amber-900 space-y-0.5">
                {urgentLines(urgent).map((line) => (
                  <li key={line.field} data-testid={`urgent-${line.field}`}>
                    {line.text}
                  </li>
                ))}
              </ul>
            </div>
            <Link
              to="/approvals"
              className="min-h-11 shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-[#16150F] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 transition"
            >
              Tinjau di Persetujuan
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </section>
        )}

        {/* Pengguna baru: satu daftar langkah berurutan dengan satu ajakan utama (catatan 41, ON-01). Hilang bila semua selesai. */}
        {!loadError && !checklist.complete && <OnboardingChecklist checklist={checklist} />}

        {/* Mission Control diorama. Akun tanpa lamaran tidak diberi tiga bulatan 0 (ON-18): checklist di atas yang menunjuk langkahnya. */}
        {(stats.total > 0 || loadError) && (
          <MissionControlStage drafts={stats.drafts} ready={stats.ready} sent={stats.sent} responded={stats.responded} followUp={stats.followUp} empty={false} />
        )}
        {applications.length >= 500 && (
          <p role="status" className="text-xs text-neutral-600 text-right">
            Ringkasan menghitung hingga 500 lamaran terbaru. Buka menu Lamaran untuk melihat riwayat lengkap.
          </p>
        )}

        {/* Bottom: activity log + quick actions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 opacity-0 animate-dbFadeUp" style={{ animationDelay: "300ms" }}>
          <div className="lg:col-span-8 glass-solid rounded-3xl p-6 sm:p-8">
            <div className="flex justify-between items-center mb-6">
              <h2 className="font-display text-lg font-bold text-neutral-900">Aktivitas terbaru</h2>
              <Link to="/applications" className="min-h-11 text-sm font-bold text-[#0A5BE0] inline-flex items-center gap-1 hover:underline">Lihat semua <ChevronRight className="w-4 h-4" aria-hidden="true" /></Link>
            </div>
            {activity.length > 0 ? (
              <div className="space-y-3">
                {activity.map((a) => {
                  const st = statusStyle(a.status);
                  return (
                    <div key={a.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl border-2 border-neutral-200 bg-neutral-50/50 hover:bg-white hover:shadow-md hover:scale-[1.01] transition-all duration-300 gap-4">
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 bg-white border-2 border-neutral-300 rounded-xl flex items-center justify-center shrink-0 shadow-sm" aria-hidden="true"><Bot className="w-5 h-5 text-neutral-600" /></div>
                        <div>
                          <p className="font-display font-bold text-neutral-900 text-sm">{a.title}</p>
                          <p className="font-sans text-xs text-neutral-500 mt-0.5">{a.company}{a.company && a.at ? <span className="mx-1">•</span> : null}{relativeTime(a.at)}</p>
                        </div>
                      </div>
                      <div className={`px-3 py-1.5 rounded-lg border shadow-sm flex items-center gap-2 w-fit ${st.bg}`}>
                        <div className={`w-1.5 h-1.5 rounded-full ${st.dot}`} aria-hidden="true" />
                        <span className="text-xs font-bold">{a.label}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-10 text-sm text-muted-foreground">
                {loadError ? "Aktivitas belum bisa dimuat." : (
                  <>
                    <p>Belum ada lamaran di akunmu. Lamaran pertamamu akan muncul di sini setelah kamu membuat draf dengan AI.</p>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 flex flex-col gap-3">
            <h2 className="font-display text-lg font-bold text-neutral-900 mb-1">Pintasan</h2>
            <Link to="/jobs" className="w-full min-h-11 flex items-center gap-4 p-5 bg-[#16150F] text-white rounded-2xl transition-all duration-300 hover:-translate-y-1.5 hover:shadow-xl group">
              <div className="w-10 h-10 bg-[#A3E635] text-[#16150F] rounded-xl flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110 shadow-sm" aria-hidden="true"><Search className="w-5 h-5" /></div>
              <div className="text-left">
                <p className="font-display font-bold text-base leading-tight group-hover:text-[#A3E635] transition-colors">Cari lowongan</p>
                <p className="font-sans text-xs text-neutral-300 mt-1">Telusuri dan pilih lowongan sendiri</p>
              </div>
            </Link>
            <Link to="/approvals" className="w-full min-h-11 flex items-center gap-4 p-4 glass-solid rounded-2xl transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:border-blue-300 group">
              <div className="w-10 h-10 bg-blue-50 border-2 border-blue-200 text-[#0A5BE0] rounded-xl flex items-center justify-center shrink-0" aria-hidden="true"><ShieldCheck className="w-5 h-5" /></div>
              <div className="text-left">
                <p className="font-display font-bold text-neutral-900 text-sm">Persetujuan</p>
                <p className="font-sans text-xs text-neutral-600 mt-0.5">Periksa dan setujui draf sebelum dikirim</p>
              </div>
            </Link>
            <Link to="/green-career" className="w-full min-h-11 flex items-center gap-4 p-4 glass-solid rounded-2xl transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:border-emerald-300 group">
              <div className="w-10 h-10 bg-emerald-50 border-2 border-emerald-200 text-emerald-700 rounded-xl flex items-center justify-center shrink-0" aria-hidden="true"><Leaf className="w-5 h-5" /></div>
              <div className="text-left">
                <p className="font-display font-bold text-neutral-900 text-sm">Karier Hijau</p>
                <p className="font-sans text-xs text-neutral-600 mt-0.5">Lowongan di bidang lingkungan dan dampak sosial</p>
              </div>
            </Link>
            <Link to="/automation-settings" className="w-full min-h-11 flex items-center gap-4 p-4 glass-solid rounded-2xl transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:border-neutral-400 group">
              <div className="w-10 h-10 bg-neutral-50 border-2 border-neutral-300 text-neutral-600 rounded-xl flex items-center justify-center shrink-0" aria-hidden="true"><Settings className="w-5 h-5" /></div>
              <div className="text-left">
                <p className="font-display font-bold text-neutral-900 text-sm">Pengaturan Agen</p>
                <p className="font-sans text-xs text-neutral-600 mt-0.5">Ubah data dan preferensi pencarian</p>
              </div>
            </Link>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

/**
 * OnboardingChecklist : kartu "Mulai melamar dengan Applify", daftar lima langkah berurutan untuk pengguna baru.
 *
 * Props: checklist (bentuk Checklist dari src/lib/onboardingChecklist.ts) berisi steps, doneCount, total, next.
 * Nilai kembali: elemen <section> dengan judul, bilah kemajuan (role="progressbar", lebar = selesai / total), dan daftar
 * bernomor <ol> satu <li> per langkah.
 *
 * Aturan tampilan per langkah:
 *   - done === true  : ikon centang hijau, judul dicoret, rincian disembunyikan.
 *   - done === false : ikon lingkaran kosong dan rincian ditampilkan.
 *   - done === null  : status belum terbaca; tidak dicoret dan tidak dihitung selesai (teks tersembunyi "status belum terbaca"
 *                      untuk pembaca layar).
 *   - langkah `next` (langkah pertama yang belum selesai): diberi bingkai biru dan SATU tombol ajakan (<Link to={step.to}>)
 *     ke halaman tujuannya (/profile, /jobs, /approvals, atau /applications).
 *
 * Tidak menulis data apa pun: murni tampilan dari hasil buildChecklist. Elemen `sr-only` hanya terbaca pembaca layar.
 *
 * Kalau diubah: mengganti `next?.id === step.id` menjadi selalu true menampilkan tombol di semua langkah (hilang kesan
 * "satu ajakan utama"); `style={{ width: ... }}` memakai gaya langsung karena lebarnya dihitung saat jalan (Tailwind
 * tidak bisa membuat kelas untuk persentase dinamis).
 */
function OnboardingChecklist({ checklist }: { checklist: Checklist }) {
  // Destructuring: ambil kelima bagian dari objek checklist menjadi variabel lepas.
  const { steps, doneCount, total, next } = checklist;
  // Struktur tampilan JSX di bawah: kartu <section>, kepala (judul + "X dari Y langkah selesai"), kalimat penjelas, bilah
  // kemajuan, lalu daftar <ol> dengan satu <li> per langkah (ikon status + judul bernomor + rincian + tombol ajakan).
  return (
    <section aria-labelledby="checklist-title" className="rounded-3xl border-2 border-[#0A5BE0]/30 bg-white p-5 sm:p-7 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="checklist-title" className="font-display text-xl font-bold text-neutral-900">Mulai melamar dengan Applify</h2>
        <p className="text-sm font-semibold text-neutral-600">{doneCount} dari {total} langkah selesai</p>
      </div>
      <p className="mt-1 text-sm text-neutral-600">Ikuti langkah ini berurutan. Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui.</p>
      <div className="mt-3 h-2 w-full rounded-full bg-neutral-100" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={doneCount} aria-label="Kemajuan langkah awal">
        <div className="h-2 rounded-full bg-[#0A5BE0] transition-all" style={{ width: `${(doneCount / total) * 100}%` }} />
      </div>
      <ol className="mt-5 space-y-3">
        {steps.map((step, i) => {
          // Dipanggil sekali per langkah oleh steps.map di bawah (tiap langkah menjadi satu <li>); `i` = nomor urut mulai 0,
          // ditampilkan sebagai `i + 1`. Langkah ini adalah langkah berikutnya yang harus dikerjakan bila id-nya sama dengan
          // next (next bisa null, makanya `next?.id`).
          const isNext = next?.id === step.id;
          return (
            <li key={step.id} className={`flex items-start gap-3 rounded-2xl border-2 p-3 sm:p-4 ${isNext ? "border-[#0A5BE0] bg-[#0A5BE0]/[5%]" : "border-neutral-200"}`}>
              {step.done === true ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-700" aria-hidden="true" />
              ) : (
                <Circle className={`mt-0.5 h-5 w-5 shrink-0 ${isNext ? "text-[#0A5BE0]" : "text-neutral-400"}`} aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-bold ${step.done === true ? "text-neutral-500 line-through decoration-neutral-400" : "text-neutral-900"}`}>
                  {i + 1}. {step.title}
                  <span className="sr-only">{step.done === true ? " (selesai)" : step.done === null ? " (status belum terbaca)" : " (belum)"}</span>
                </p>
                {step.done !== true && <p className="mt-0.5 text-sm text-neutral-600">{step.detail}</p>}
                {isNext && (
                  <Link to={step.to} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A5BE0] px-5 text-sm font-semibold text-white hover:opacity-90">
                    {step.cta} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * MissionControlStage : diorama ringkasan di tengah Beranda: ilustrasi agen, garis aliran data, dan tiga bulatan angka.
 *
 * Props (semuanya angka kecuali `empty`):
 *   - drafts, sent, responded : angka untuk tiga bulatan (Draf, Terkirim, Dibalas).
 *   - ready, followUp         : angka untuk dua chip tautan di bawah bulatan (ke /applications), hanya tampil bila > 0.
 *   - empty                   : true menampilkan kalimat "Belum ada lamaran, jadi semua angka masih 0" menggantikan chip.
 *                               DashboardPage selalu memberi `empty={false}` (kondisi kosong sudah dicegah di pemanggil,
 *                               karena komponen ini tidak dirender saat tidak ada lamaran dan tidak ada galat), jadi
 *                               cabang `empty` praktis tidak pernah tercapai saat ini.
 *
 * Catatan kejujuran: ilustrasi agen bersifat dekoratif (aria-hidden) dan TIDAK menunjukkan status agen sungguhan. Angka
 * Draf dan Siap dikirim dihitung terpisah, sama seperti dua kolom di papan Lamaran Saya.
 *
 * Kalau diubah: menaikkan `ready` ke bulatan Draf akan membuat angka tidak cocok dengan kolom papan Lamaran Saya.
 */
function MissionControlStage({ drafts, ready, sent, responded, followUp, empty }: { drafts: number; ready: number; sent: number; responded: number; followUp: number; empty: boolean }) {
  // Struktur tampilan JSX: <section> relatif berisi (a) latar grid dan cahaya hijau dekoratif, (b) kotak agen berputar
  // "Agen Applify", (c) tiga garis SVG "umbilical cords" (kabel data) bergerak, (d) tiga <Orb> angka, lalu (e) kalimat
  // kosong atau dua chip tautan. Semua elemen dekoratif memakai aria-hidden agar tidak dibacakan pembaca layar.
  return (
    <section aria-label="Ringkasan lamaran" className="relative w-full flex flex-col items-center pt-8 pb-12 opacity-0 animate-dbFadeUp" style={{ animationDelay: "100ms" }}>
      <div aria-hidden="true" className="absolute inset-0 bg-tech-grid z-0 pointer-events-none" />
      <div aria-hidden="true" className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[250px] h-[250px] bg-[#A3E635]/10 rounded-full blur-[60px] z-0" />

      {/* Ilustrasi agen: dekoratif, tidak menunjukkan status agen yang sebenarnya */}
      <div aria-hidden="true" className="relative z-20 flex flex-col items-center group">
        <div className="relative animate-dbBotIdle transition-transform duration-500 group-hover:-translate-y-2">
          <div className="absolute -inset-4 border border-[#A3E635]/30 rounded-full animate-dbSpinSlow" />
          <div className="absolute -inset-8 border-2 border-neutral-300/80 rounded-full animate-dbSpinSlowRev" />
          <div className="w-20 h-20 bg-[#16150F] rounded-2xl border-2 border-neutral-800 shadow-[0_10px_30px_rgba(0,0,0,0.15)] flex items-center justify-center text-[#A3E635] relative z-10 transition-shadow duration-300 group-hover:shadow-[0_15px_40px_rgba(163,230,53,0.3)]">
            <Bot className="w-8 h-8 transition-transform duration-300 group-hover:scale-110" />
          </div>
        </div>
        <div className="mt-8 px-4 py-1.5 bg-neutral-900 text-white rounded-full text-xs font-semibold shadow-md transition-colors duration-300 group-hover:bg-[#A3E635] group-hover:text-[#16150F]">Agen Applify</div>
      </div>

      {/* umbilical cords */}
      <div aria-hidden="true" className="w-full max-w-2xl h-24 relative z-10 -mt-2 opacity-70">
        <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 100 50">
          <path d="M 50,0 C 50,30 20,20 20,50" fill="none" stroke="#0A5BE0" strokeWidth="1.5" className="path-flow animate-dbDataFlow" />
          <path d="M 50,0 L 50,50" fill="none" stroke="#A3E635" strokeWidth="2" className="path-flow animate-dbDataFlow" strokeDasharray="8 6" />
          <path d="M 50,0 C 50,30 80,20 80,50" fill="none" stroke="#14B8A6" strokeWidth="1.5" className="path-flow animate-dbDataFlow" />
        </svg>
      </div>

      {/* stat orbs */}
      <div className="relative z-30 w-full max-w-3xl px-4 flex justify-between sm:justify-center sm:gap-12 lg:gap-24 -mt-4">
        <Orb icon={FileText} value={drafts} label="Draf" accent="#999999" delay={100} />
        <Orb icon={Send} value={sent} label="Terkirim" accent="#0A5BE0" delay={200} prominent />
        <Orb icon={CheckCircle2} value={responded} label="Dibalas" accent="#14B8A6" delay={300} />
      </div>
      {empty ? (
        <p className="relative z-30 mt-6 text-sm text-neutral-600 text-center max-w-md px-4">
          Belum ada lamaran, jadi semua angka masih 0. Angka dihitung dari draf dan lamaran nyata di akunmu.
        </p>
      ) : (
        <div className="relative z-30 mt-6 flex flex-wrap items-center justify-center gap-2 px-4">
          {/* Draf dan Siap dikirim dihitung terpisah, sama seperti dua kolom di papan Lamaran Saya */}
          {ready > 0 && (
            <Link
              to="/applications"
              data-testid="dashboard-ready-chip"
              title="Lamaran yang sudah diisi agen atau ditandai siap, tetapi belum terkirim. Angkanya bisa berbeda dari tab Menunggu di Persetujuan, karena tab itu menghitung persetujuan, bukan lamaran."
              className="text-xs font-bold text-neutral-700 bg-neutral-100 border border-neutral-300 rounded-full px-3 py-1 hover:underline"
            >
              {ready} lamaran belum terkirim di kolom Siap dikirim
            </Link>
          )}
          {followUp > 0 && (
            <Link to="/applications" className="text-xs font-bold text-[#B45309] bg-amber-50 border border-amber-200 rounded-full px-3 py-1 hover:underline">
              {followUp} lamaran perlu ditindaklanjuti
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Orb : satu bulatan angka di diorama (ikon + angka animasi + label di bawahnya).
 *
 * Props:
 *   - icon      : komponen ikon lucide (diberi nama `Icon` lewat `icon: Icon` di destructuring supaya bisa dipakai sebagai tag).
 *   - value     : angka yang ditampilkan lewat <CountUp>.
 *   - label     : teks di bawah bulatan ("Draf", "Terkirim", "Dibalas").
 *   - accent    : warna heks aksen untuk garis bawah dan ikon.
 *   - delay     : jeda animasi masuk dalam milidetik (tiap bulatan masuk bergantian).
 *   - prominent : bila true (bawaan false), bulatan lebih besar dan sedikit naik; dipakai untuk "Terkirim".
 * Nilai kembali: elemen <div> bulatan. Hanya tampilan; tanpa state sendiri.
 *
 * Kalau diubah: `prominent` diberikan pada bulatan lain akan membuatnya besar dan naik. `boxShadow` memakai `${accent}26`
 * = warna aksen ditambah "26" (heks transparansi sekitar 15 persen); hanya dipakai saat prominent.
 */
function Orb({ icon: Icon, value, label, accent, delay, prominent = false }: { icon: any; value: number; label: string; accent: string; delay: number; prominent?: boolean }) {
  // Struktur JSX: pembungkus animasi (pop-in), bulatan putih berisi ikon dan <CountUp>, lalu label di bawahnya.
  return (
    <div className={`flex flex-col items-center opacity-0 animate-dbPopIn group ${prominent ? "-mt-6" : ""}`} style={{ animationDelay: `${delay}ms` }}>
      <div
        className={`bg-white rounded-full glass-solid flex flex-col items-center justify-center relative transition-all duration-300 ease-out group-hover:-translate-y-3 ${prominent ? "w-28 h-28 sm:w-32 sm:h-32" : "w-24 h-24 sm:w-28 sm:h-28"}`}
        style={{ borderBottom: `4px solid ${accent}`, boxShadow: prominent ? `0 10px 25px ${accent}26` : undefined }}
      >
        <Icon aria-hidden="true" className={`${prominent ? "w-7 h-7 sm:w-8 sm:h-8 mb-2" : "w-6 h-6 sm:w-7 sm:h-7 mb-1.5"} transition-transform duration-300 group-hover:scale-110`} style={{ color: accent }} />
        <h3 className={`font-display font-extrabold text-neutral-900 leading-none ${prominent ? "text-3xl sm:text-4xl" : "text-2xl sm:text-3xl"}`}><CountUp to={value} /></h3>
      </div>
      <p className="font-sans font-bold text-xs sm:text-sm text-neutral-600 mt-4 transition-colors">{label}</p>
    </div>
  );
}

/**
 * src/routes/linkedin-session.tsx : halaman "Sesi LinkedIn (Lanjutan)" (URL /linkedin-session).
 *
 * PERAN FILE
 * Halaman untuk menempelkan cookie LinkedIn milik pengguna (terutama cookie `li_at`) supaya agen dapat membuka
 * LinkedIn atas nama pengguna, lalu melihat status sesi dan memeriksa apakah sesi masih berlaku. Komponen ini
 * lengkap (formulir tempel, status sesi, panduan, kartu keamanan), TETAPI PADA KODE SAAT INI HALAMAN INI
 * TIDAK PERNAH TAMPIL: `beforeLoad` pada rute selalu melempar pengalihan ke /settings. Menurut komentar lama di
 * dalam file, rute disembunyikan sejak 23 November 2026 dan kodenya sengaja dibiarkan supaya mudah dihidupkan
 * lagi bila kebijakan berubah.
 *
 * ROUTING BERBASIS FILE (TanStack Router)
 * Nama file linkedin-session.tsx otomatis menjadi URL /linkedin-session (plugin TanStackRouterVite menulis daftar
 * rutenya ke src/routeTree.gen.ts). Di Laravel padanannya satu Route::get('/linkedin-session', ...) yang
 * langsung di-redirect oleh middleware sebelum controller sempat berjalan.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: tidak ada tautan menu yang mengarah ke sini lagi (komentar lama: tautan dari Pengaturan sudah
 * dihapus); satu-satunya jalan ke sini adalah mengetik alamatnya, dan hasilnya langsung dialihkan ke /settings
 * (src/routes/settings.tsx).
 * Bila rute dihidupkan lagi, halaman ini memanggil:
 *   - src/hooks/useAutomation.ts `useLinkedInSession()` (status, impor, verifikasi, galat),
 *   - src/lib/linkedinCookies.ts `parseCookieInput` (menyeragamkan teks cookie yang ditempel),
 *   - src/services/automationApi.ts, yang memanggil backend Fastify: GET /api/linkedin/status,
 *     POST /api/linkedin/import, POST /api/linkedin/verify (backend/api/routes/linkedin-session.ts). Backend
 *     menyimpan cookie terenkripsi (AES-256-GCM, lihat backend/services/session-crypto.ts) ke tabel
 *     platform_sessions lewat rute /api/sessions/linkedin.
 *   - src/mocks/mockData.ts `mockLinkedInStatus` (data palsu untuk mode demo).
 * Tes terkait: tests/linkedinSession.test.ts (pengurai cookie dan wiring).
 *
 * DAFTAR ISI
 *   - Route                  : rute /linkedin-session dengan beforeLoad yang selalu mengalihkan ke /settings.
 *   - Tab                    : tipe gabungan nama tab ("manual" atau "guide").
 *   - LinkedInSessionPage    : komponen halaman (state, efek, handler, JSX).
 *       handleImport / handleVerify / getSessionConfig : tiga fungsi pembantu di dalam komponen.
 *       infoCards / tabs     : data statis untuk kartu keamanan dan tombol tab.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa halaman selengkap ini tidak bisa dibuka?
 *   J: Karena `beforeLoad` melempar `redirect({ to: "/settings" })` tanpa syarat. Komentar lama menyebut alasannya:
 *      cookie li_at tidak dipakai pencarian maupun pengisian formulir, dan memakainya dari server berisiko akun
 *      LinkedIn pengguna dibatasi. Kode dibiarkan supaya mudah diaktifkan lagi.
 *   T: Bagaimana cookie diamankan?
 *   J: Browser mengirim cookie ke backend lewat permintaan HTTP yang membawa token login; backend mengenkripsinya
 *      (AES-256-GCM) sebelum disimpan di Postgres. Teks isian dikosongkan sesudah impor berhasil, dan nilai cookie
 *      tidak pernah dimasukkan ke pesan galat (dijaga linkedinCookies.ts).
 *   T: Apa yang terjadi bila beforeLoad dihapus?
 *   J: Halaman ini langsung tampil untuk siapa pun yang membuka alamatnya (tanpa pemeriksaan login di sisi
 *      tampilan; data tetap dijaga token di backend karena semua panggilan memakai header Authorization).
 */

// createFileRoute = pembuat definisi rute untuk file ini; redirect = pembuat objek pengalihan yang dilempar
// (throw) dari beforeLoad; Link = tautan internal SPA tanpa muat ulang halaman penuh.
import { createFileRoute, redirect, Link } from "@tanstack/react-router";
// useState = "variabel" komponen yang kalau diganti lewat setter membuat layar digambar ulang.
// useEffect = kode yang jalan SESUDAH layar digambar dan dijalankan ulang bila dependensinya berubah.
import { useState, useEffect } from "react";
// Klien Supabase. CATATAN: diimpor tetapi tidak dipakai di file ini (tidak ada pemanggilan `supabase.` di
// bawah). Tidak berbahaya; hanya sisa kode lama.
import { supabase } from "@/lib/supabase";
// Kerangka halaman aplikasi (menu navigasi + area isi). Mirip layout Blade yang di-@extends.
import AppShell from "@/components/app/AppShell";
// Hook data sesi LinkedIn: sessionStatus, sessionError, dan fungsi checkSession / importSession / verifySession
// yang memanggil backend Fastify lewat src/services/automationApi.ts.
import { useLinkedInSession } from "@/hooks/useAutomation";
// Data status palsu untuk mode demo: sesi ada, valid, terakhir dipakai hari ini, berlaku 30 hari lagi.
import { mockLinkedInStatus } from "@/mocks/mockData";
// Pengurai teks cookie yang ditempel pengguna (JSON ekstensi cookie, peta JSON, atau teks header Cookie).
import { parseCookieInput } from "@/lib/linkedinCookies";
// Pembaca flag VITE_MOCK_MODE dari src/lib/appConfig.ts (mode demo tanpa backend).
import { isMockMode } from "@/lib/appConfig";
// lucide-react = pustaka ikon SVG berupa komponen React. Ikon dipakai pada status sesi (Shield*), tombol
// periksa (RefreshCw), kartu keamanan, tab, dan peringatan.
import {
  // Ikon perisai (tiga variasi status sesi), ikon segarkan untuk tombol periksa, dan jam untuk kartu masa berlaku.
  Shield, ShieldCheck, ShieldAlert, RefreshCw, Clock,
  // Ikon centang, peringatan, spinner (Loader2), logo LinkedIn, dan buku (tab Panduan).
  CheckCircle2, AlertCircle, AlertTriangle, Loader2, Linkedin, BookOpen,
  // Ikon gembok, kunci, keluar (logout), dan panah kembali.
  Lock, KeyRound, LogOut, ArrowLeft,
// Semua ikon di atas diambil dari paket lucide-react; masing-masing dipakai sebagai tag di JSX.
} from "lucide-react";
// toast dari pustaka sonner: notifikasi kecil di pojok layar (komponen <Toaster /> dipasang di src/routes/__root.tsx).
import { toast } from "sonner";

/**
 * Route : definisi rute /linkedin-session.
 *
 * `createFileRoute("/linkedin-session")` : string path harus sama dengan nama file. Opsi yang dipakai:
 *   - beforeLoad : selalu melempar pengalihan ke /settings (halaman disembunyikan; lihat komentar lama di bawah).
 *   - head       : judul tab browser. (Tidak pernah terlihat selama beforeLoad mengalihkan.)
 *   - component  : LinkedInSessionPage (tidak pernah dirender selama pengalihan aktif).
 * Efek samping: tidak ada saat modul dimuat.
 * Kalau diubah: menghapus beforeLoad (atau menggantinya dengan pemeriksaan yang tidak melempar) menghidupkan
 * kembali seluruh halaman; kebijakan yang menyebabkan penyembunyian harus ditinjau dulu karena risiko pembatasan
 * akun LinkedIn pengguna.
 */
export const Route = createFileRoute("/linkedin-session")({
  // beforeLoad (versi sekarang): fungsi async tanpa argumen. `throw redirect({ to: "/settings" })` membatalkan
  // pemuatan halaman dan memindahkan browser ke /settings sebelum komponen digambar. Tidak ada percabangan,
  // jadi pengalihan terjadi untuk semua pengguna (login atau tidak) dan semua mode (termasuk mode demo).
  // Disembunyikan sejak 23 November 2026: cookie li_at tidak dipakai pencarian maupun pengisian formulir, dan
  // memakainya dari server berisiko akun LinkedIn pengguna dibatasi. Tautan dari Pengaturan sudah dihapus; alamat
  // langsung dialihkan ke Pengaturan. Kodenya dibiarkan agar mudah diaktifkan lagi bila kebijakan berubah.
  beforeLoad: async () => {
    /**
     * Melempar pengalihan ke /settings tanpa syarat: halaman ini tidak pernah tampil (kode di bawahnya tidak terjangkau lewat URL).
     * Kalau diubah: menghapus baris ini mengaktifkan lagi halaman impor cookie LinkedIn; fitur itu sengaja dimatikan karena memakai cookie pengguna dari server berisiko membuat akun LinkedIn dibatasi.
     */
    throw redirect({ to: "/settings" });
  },
  // head: judul tab; kembalian berupa objek yang dibaca TanStack Router.
  // Judul tab peramban (tidak pernah terlihat karena pengalihan di atas).
  head: () => ({ meta: [{ title: "Sesi LinkedIn (Lanjutan) — Applify" }] }),
  // component: fungsi yang menggambar halaman (tidak pernah tercapai selama beforeLoad mengalihkan).
  // Komponen halaman (tidak tercapai selama `beforeLoad` mengalihkan).
  component: LinkedInSessionPage,
});

/**
 * Tab : tipe gabungan literal (union): nilainya HANYA boleh teks "manual" atau "guide". Dipakai sebagai kunci
 * tab yang aktif. TypeScript menolak nilai lain saat kompilasi (mirip enum kecil).
 */
type Tab = "manual" | "guide";

/**
 * LinkedInSessionPage : komponen halaman Sesi LinkedIn.
 *
 * Tidak menerima props. Mengembalikan JSX: AppShell berisi judul, kotak peringatan risiko, kolom kiri
 * (status sesi, tab Tempel cookie / Panduan) dan kolom kanan (informasi keamanan, tips).
 *
 * Langkah kerja:
 *   1. Ambil data dan aksi dari hook useLinkedInSession.
 *   2. Siapkan state lokal (isi kotak cookie, penanda sedang mengimpor/memeriksa, tab aktif, salinan status,
 *      galat formulir).
 *   3. Dua useEffect: menyalin status dari hook ke state lokal, dan membaca status sesi sekali saat halaman dibuka.
 *   4. Handler tombol: handleImport (simpan cookie) dan handleVerify (periksa sesi).
 *   5. Hitung tampilan status (getSessionConfig) lalu gambar JSX.
 *
 * Efek samping: memanggil backend (status, impor, verifikasi), menampilkan toast. Tidak menyentuh Supabase
 * langsung dari file ini.
 * Kalau diubah: menghapus useEffect pertama membuat status di layar tidak mengikuti hasil dari hook.
 */
function LinkedInSessionPage() {
  // Menarik nilai dari hook. Sintaks `{ a, b }` = destructuring: ambil properti bernama sama dari objek yang
  // dikembalikan hook.
  // Ambil status sesi, galat, dan tiga fungsi aksi (periksa, impor, verifikasi) dari hook data sesi LinkedIn (hook memanggil backend Fastify).
  const { sessionStatus, sessionError, checkSession, importSession, verifySession } = useLinkedInSession();
  // Isi kotak teks cookie. Dikosongkan sesudah impor berhasil.
  // Teks cookie yang ditempel pengguna.
  const [cookiesText, setCookiesText] = useState("");
  // Penanda "sedang mengimpor" untuk mematikan tombol Simpan dan mengganti ikonnya dengan spinner.
  // `true` selama impor berjalan.
  const [importing, setImporting] = useState(false);
  // Penanda "sedang memeriksa sesi" untuk tombol "Periksa sesi".
  // `true` selama pemeriksaan sesi berjalan.
  const [verifying, setVerifying] = useState(false);
  // Tab aktif. Tipe generik `useState<Tab>` memastikan nilainya hanya "manual" atau "guide"; awalnya "manual".
  // Tab aktif: "manual" (tempel cookie) atau "guide" (panduan).
  const [activeTab, setActiveTab] = useState<Tab>("manual");
  // Salinan lokal status sesi. Sengaja disalin dari hook karena mode demo perlu menimpanya dengan data palsu dan
  // handleImport mode demo mengisinya sendiri. Nilai awalnya `sessionStatus` (null sampai backend menjawab).
  // Salinan lokal status sesi agar mode demo bisa menimpanya dengan data contoh.
  const [status, setStatus] = useState(sessionStatus);
  // Pesan galat validasi cookie (dari parseCookieInput), kosong bila tidak ada galat.
  // Pesan galat validasi isian cookie.
  const [formError, setFormError] = useState("");

  /*
   * Efek sinkronisasi status. Dependensi `[sessionStatus]`: jalan sesudah render pertama dan setiap kali
   * `sessionStatus` dari hook berubah (misalnya sesudah checkSession atau sesudah impor berhasil).
   * Langkah: 1. mode demo -> pakai mockLinkedInStatus lalu berhenti; 2. selain itu salin sessionStatus ke state lokal.
   * Kalau diubah: bila `[sessionStatus]` dikosongkan, status di layar tidak ikut diperbarui sesudah impor.
   */
  useEffect(() => {
    // Mode demo: pakai status sesi contoh.
    if (isMockMode()) {
      // Pasang status contoh.
      setStatus(mockLinkedInStatus);
      // Berhenti.
      return;
    }
    // Mode asli: ikuti status dari hook.
    setStatus(sessionStatus);
  // Dependensi [sessionStatus]: effect jalan sesudah render pertama dan tiap kali hook memberi status baru.
  // Kalau diubah: bila array dikosongkan, layar tidak pernah menerima status yang datang belakangan dari backend, sehingga selalu tampak "Belum ada sesi".
  // Cara lain yang hasilnya sama: tidak menyimpan salinan state, lalu membaca `isMockMode() ? mockLinkedInStatus : sessionStatus` langsung saat render.
  }, [sessionStatus]);

  /*
   * Efek pemuatan awal. Dependensi `[]` (array kosong) = jalan SEKALI saja saat halaman muncul. Di luar mode
   * demo memanggil checkSession() untuk membaca status sesi dari backend (GET /api/linkedin/status).
   * `void checkSession()` berarti "jalankan Promise-nya tetapi abaikan hasilnya" (tidak ditunggu).
   * Catatan: komentar pematikan aturan lint di bawah adalah komentar lama; ia ada karena `checkSession` tidak
   * dimasukkan ke dependensi dengan sengaja, supaya efek tidak berulang tiap fungsi dibuat ulang saat render.
   * Kalau diubah: memasukkan checkSession ke dependensi membuat efek berulang terus (fungsinya dibuat ulang tiap
   * render) dan backend dipanggil berulang.
   */
  // Status sesi hanya dibaca sekali saat halaman dibuka.
  useEffect(() => {
    // Periksa status sesi sekali saat halaman dibuka (kecuali mode demo).
    if (!isMockMode()) void checkSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * handleImport : dipanggil tombol "Simpan sesi". Mengimpor cookie yang ditempel pengguna.
   *
   * Tidak menerima parameter (membaca state `cookiesText`). Tidak mengembalikan nilai (Promise<void>).
   * Langkah:
   *   1. Kosongkan galat formulir lama.
   *   2. parseCookieInput(cookiesText): bila gagal (`ok` false), tampilkan pesan dan berhenti, tanpa panggilan
   *      jaringan. Bila sukses, `parsed.cookies` berisi peta { nama: nilai } dan li_at dipastikan ada.
   *   3. Tandai sedang mengimpor.
   *   4. Mode demo: set status palsu "ada sesi, valid" (berlaku 30 hari ke depan), tampilkan toast, kosongkan kotak.
   *      Mode nyata: `await importSession(parsed.cookies)` (POST /api/linkedin/import). Bila berhasil (hasil
   *      tidak null), kosongkan kotak; bila gagal kotak dibiarkan supaya tidak perlu menempel ulang.
   *   5. `finally` selalu mematikan penanda mengimpor, berhasil atau gagal.
   * Catatan: importSession menangkap galatnya sendiri (toast + sessionError) dan mengembalikan null, jadi blok
   * try di sini tidak punya `catch`; hanya `finally` untuk membersihkan penanda.
   * 30 * 24 * 60 * 60 * 1000 = 30 hari dalam milidetik (hari * jam * menit * detik * 1000).
   * Kalau diubah: mengosongkan kotak cookie sebelum impor selesai membuat pengguna harus menempel ulang saat gagal.
   */
  const handleImport = async () => {
    // Hapus galat validasi lama.
    setFormError("");
    // Urai teks yang ditempel (JSON ekstensi cookie, peta JSON, atau teks header Cookie).
    const parsed = parseCookieInput(cookiesText);
    // Isian tidak sah.
    if (!parsed.ok) {
      // Tampilkan pesan galat validasi.
      setFormError(parsed.message);
      // Berhenti.
      return;
    }
    // Blok `try`: impor ke backend bisa gagal.
    try {
      // Nyalakan penanda impor.
      setImporting(true);
      // Mode demo: tidak ada panggilan ke backend.
      if (isMockMode()) {
        // Pasang status sesi contoh (berlaku 30 hari).
        setStatus({ hasSession: true, isValid: true, lastUsed: new Date().toISOString(), expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() });
        // Notifikasi sukses demo.
        toast.success("Sesi berhasil diimpor (mode demo).");
        // Kosongkan kotak teks.
        setCookiesText("");
      // Cabang bukan mode demo: kirim cookie ke backend sungguhan.
      } else {
        // Isian tetap ada bila impor gagal (konfigurasi server atau sesi), supaya tidak perlu menempel ulang.
        // Kirim cookie ke backend lewat hook; hasilnya benar bila berhasil.
        const imported = await importSession(parsed.cookies);
        if (imported) setCookiesText("");  // Isian dikosongkan HANYA bila impor berhasil, supaya cookie tidak tertinggal di layar; bila gagal, teks tetap ada agar tidak perlu menempel ulang.
      }
    // Impor selesai, berhasil maupun gagal.
    } finally {
      // Matikan penanda impor.
      setImporting(false);
    }
  };

  /**
   * handleVerify : dipanggil tombol "Periksa sesi". Meminta backend memeriksa apakah sesi masih berlaku.
   *
   * Tidak menerima parameter dan tidak mengembalikan nilai.
   * Langkah: 1. tandai sedang memeriksa; 2. mode demo menunggu 1,5 detik palsu (`new Promise` + setTimeout) lalu
   * toast "Sesi valid"; mode nyata `await verifySession()` (POST /api/linkedin/verify, toast ditampilkan oleh hook);
   * 3. `catch` menampilkan toast galat umum; 4. `finally` mematikan penanda.
   * Catatan jujur: handleVerify tidak memanggil checkSession sesudahnya, jadi badge status di layar TIDAK
   * berubah oleh pemeriksaan ini; hasilnya hanya lewat toast. Selain itu verifySession di hook menangkap
   * galatnya sendiri, sehingga `catch` di sini jarang tercapai.
   * Kalau diubah: menambah `await checkSession()` sesudah verifySession akan memperbarui badge status.
   */
  const handleVerify = async () => {
    // Nyalakan penanda pemeriksaan.
    setVerifying(true);
    // Blok `try`: pemeriksaan bisa gagal.
    try {
      // Mode demo: tunggu 1,5 detik lalu anggap valid.
      if (isMockMode()) {
        // Jeda buatan 1,5 detik.
        await new Promise((r) => setTimeout(r, 1500));
        // Notifikasi sukses demo.
        toast.success("Sesi valid (mode demo).");
      // Cabang bukan mode demo: minta backend memeriksa cookie yang tersimpan.
      } else {
        // Mode asli: minta backend memeriksa apakah sesi masih valid.
        await verifySession();
      }
    // catch = menangkap galat apa pun dari blok try (misalnya jaringan putus), padanan catch (\Throwable) di PHP.
    } catch {
      // Gagal: notifikasi galat.
      toast.error("Sesi belum bisa diperiksa. Coba lagi.");
    // finally = selalu jalan, berhasil maupun gagal, persis `finally` di PHP.
    } finally {
      // Matikan penanda pemeriksaan.
      setVerifying(false);
    }
  };

  /**
   * getSessionConfig : memilih tampilan (ikon, warna, label) menurut status sesi.
   *
   * Tidak menerima parameter (membaca state `status`). Mengembalikan objek { icon, color, bg, border, badge, text }
   * berisi kelas Tailwind dan komponen ikon. `?.` (optional chaining) mencegah galat saat `status` masih null.
   * Tiga cabang: tidak ada sesi (merah, "Belum ada sesi"), ada dan valid (hijau, "Aktif"), ada tetapi tidak valid
   * (kuning, "Kedaluwarsa").
   * Kalau diubah: urutan cabang penting; memindah cabang `isValid` ke atas membuat status tanpa sesi salah
   * tampil sebagai kedaluwarsa.
   */
  const getSessionConfig = () => {
    // Belum ada sesi: tampilan merah.
    if (!status?.hasSession) {
      // Belum ada sesi: kembalikan paket tampilan merah (ikon peringatan, warna, dan teks "Belum ada sesi").
      return { icon: ShieldAlert, color: "text-red-600", bg: "bg-red-50", border: "border-red-200", badge: "bg-red-100 text-red-800 border-red-200", text: "Belum ada sesi" };
    }
    // Ada sesi dan valid: tampilan hijau.
    if (status?.isValid) {
      // Sesi ada dan masih berlaku: paket tampilan hijau bertuliskan "Aktif".
      return { icon: ShieldCheck, color: "text-green-700", bg: "bg-green-50", border: "border-green-200", badge: "bg-green-100 text-green-800 border-green-200", text: "Aktif" };
    }
    // Ada sesi tetapi tidak valid: tampilan kuning.
    return { icon: Shield, color: "text-amber-700", bg: "bg-amber-50", border: "border-amber-200", badge: "bg-amber-100 text-amber-800 border-amber-200", text: "Kedaluwarsa" };
  };

  // Hitung tampilan sekali per render. `StatusIcon` memakai huruf besar karena komponen React harus berawalan
  // huruf besar agar bisa dipakai sebagai tag <StatusIcon />.
  // Hitung tampilan status sekali per render.
  const config = getSessionConfig();
  // Komponen ikon status (huruf besar agar bisa dipakai sebagai tag JSX).
  const StatusIcon = config.icon;

  /**
   * infoCards : data statis tiga kartu "Informasi keamanan" (ikon, warna, judul, deskripsi). Digambar dengan
   * `.map()` di kolom kanan. Isinya klaim yang harus cocok dengan kode: enkripsi AES-256-GCM (benar, lihat
   * backend/services/session-crypto.ts), masa berlaku 30 hari (bawaan `expiresDays = 30` di backend), dan
   * pernyataan bahwa halaman belum punya tombol hapus sesi (benar: tidak ada handler hapus di file ini).
   */
  // Tiga kartu informasi keamanan.
  const infoCards = [
    // Kartu 1: janji penyimpanan terenkripsi. Isi array ini hanya teks tampilan, tidak diambil dari database.
    { icon: CheckCircle2, color: "text-green-700", title: "Disimpan terenkripsi", desc: "Cookie dienkripsi dengan AES-256-GCM sebelum disimpan di server Applify." },
    // Kartu 2: masa berlaku sesi 30 hari.
    { icon: Clock, color: "text-amber-700", title: "Masa berlaku", desc: "Sesi berlaku 30 hari sejak diimpor, lalu harus diimpor ulang." },
    // Kartu 3: cara mencabut akses. Jujur menyebut halaman ini belum punya tombol hapus sesi.
    { icon: LogOut, color: "text-red-700", title: "Mengakhiri akses", desc: "Keluar (logout) dari LinkedIn di browsermu. Halaman ini belum punya tombol hapus sesi." },
  ];

  // Daftar tab. Anotasi tipe `{ key: Tab; label: string; icon: typeof KeyRound }[]` = array objek dengan kunci
  // bertipe Tab, label teks, dan ikon (`typeof KeyRound` = tipe komponen ikon lucide mana pun).
  // Daftar tab.
  const tabs: { key: Tab; label: string; icon: typeof KeyRound }[] = [
    // Tab 1: formulir tempel cookie (key "manual" juga jadi nilai awal state activeTab).
    { key: "manual", label: "Tempel cookie", icon: KeyRound },
    // Tab 2: panduan cara mengambil cookie dari browser.
    { key: "guide", label: "Panduan", icon: BookOpen },
  ];

  // Susunan tampilan (JSX) di bawah. Komentar tidak boleh ditaruh di dalam JSX, jadi strukturnya dijelaskan di sini:
  //   1. <AppShell>            : kerangka navigasi aplikasi.
  //   2. <header>              : tautan "Kembali ke Pengaturan", judul "Sesi LinkedIn" dengan lencana "Lanjutan,
  //                              opsional", dan penjelasan singkat.
  //   3. Kotak role="note"     : peringatan risiko (cookie = kunci masuk akun; otomasi bisa melanggar ketentuan LinkedIn).
  //   4. Grid dua kolom (lg:grid-cols-[1fr_1fr]):
  //        KIRI  : kartu status sesi (ikon, badge, tombol "Periksa sesi" bila ada sesi, rincian "Terakhir dipakai" dan
  //                "Berlaku sampai" memakai toLocaleDateString("id-ID") atau pesan "belum ada sesi"), lalu panel
  //                berisi tab (role="tablist"), kotak galat dari backend (`sessionError`), panel "Tempel cookie"
  //                (textarea + tombol "Simpan sesi", tombol mati bila sedang mengimpor atau kotak kosong), dan panel
  //                "Panduan" (langkah mengambil cookie).
  //        KANAN : kartu "Informasi keamanan" (hasil infoCards.map) dan kartu "Tips".
  // Pola `{kondisi && <elemen />}` = gambar elemen hanya bila kondisi benar. `tabs.map(...)` dan `infoCards.map(...)`
  // membuat satu elemen per item (setiap elemen butuh prop `key` unik agar React bisa melacaknya). Atribut
  // aria-* dan role dipakai agar pembaca layar memahami tab dan pesan galat.
  return (
    // AppShell membungkus seluruh isi halaman dengan menu navigasi aplikasi.
    <AppShell>
      {/* Kepala halaman. */}
      <header className="mb-6">
        {/* Tautan kembali ke Pengaturan. */}
        <Link to="/settings" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          {/* Ikon panah kiri dan teks tautan kembali; tautannya menuju /settings tanpa memuat ulang halaman. */}
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke Pengaturan
        </Link>
        {/* Judul dengan ikon LinkedIn. */}
        <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-2">
          {/* Logo LinkedIn di depan judul halaman. */}
          <Linkedin className="h-7 w-7 text-[#0A66C2]" aria-hidden="true" /> Sesi LinkedIn
          {/* Label kecil bahwa fitur ini opsional. */}
          <span className="rounded-full border-2 border-neutral-300 px-2.5 py-0.5 text-xs font-semibold text-neutral-700">Lanjutan, opsional</span>
        </h1>
        {/* Penjelasan bahwa fitur ini opsional. */}
        <p className="text-muted-foreground text-sm mt-1">
          {/* Kalimat penjelas: aplikasi tetap bisa dipakai penuh tanpa sesi LinkedIn. */}
          Hanya diperlukan bila kamu ingin agen membuka LinkedIn atas namamu. Aplikasi tetap bisa dipakai penuh tanpa ini.
        </p>
      </header>

      {/* Kotak peringatan risiko (`role="note"`). */}
      <div role="note" className="mb-6 flex items-start gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
        {/* Ikon segitiga peringatan, dekoratif. */}
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        {/* Kolom teks peringatan. */}
        <div className="text-sm text-amber-900">
          {/* Judul kotak peringatan. */}
          <p className="font-semibold">Baca dulu risikonya</p>
          {/* Paragraf isi risiko: cookie setara kunci akun, otomasi bisa melanggar ketentuan LinkedIn. */}
          <p className="mt-1">
            Cookie LinkedIn berfungsi seperti kunci masuk ke akunmu. Siapa pun yang memegangnya bisa bertindak sebagai kamu.
            Penggunaan otomatis juga dapat bertentangan dengan ketentuan LinkedIn, sehingga akunmu berisiko dibatasi.
            Jangan lanjut kalau kamu tidak yakin.
          </p>
        </div>
      </div>

      {/* Grid dua kolom: kiri pengelolaan sesi, kanan keamanan. */}
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        {/* KIRI: pengelolaan sesi */}
        {/* Kolom kiri. */}
        <div className="space-y-5">
          {/* Kartu status sesi; warna mengikuti `config`. */}
          <div className={`rounded-2xl border-2 ${config.border} ${config.bg} p-5 transition-all duration-300`}>
            {/* Baris ikon status dan tombol periksa. */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Kelompok kiri: ikon status dan nama status. */}
              <div className="flex items-center gap-3">
                {/* Kotak ikon; warna latar dan garisnya mengikuti status (merah, hijau, atau kuning) dari objek config. */}
                <div className={`h-12 w-12 rounded-xl ${config.bg} grid place-items-center border-2 ${config.border}`}>
                  {/* Ikon perisai yang sesuai status. StatusIcon adalah variabel berisi komponen, diawali huruf besar agar bisa dipakai sebagai tag. */}
                  <StatusIcon className={`h-6 w-6 ${config.color}`} aria-hidden="true" />
                </div>
                {/* Kolom teks di samping ikon. */}
                <div>
                  {/* Label tetap "Status sesi". */}
                  <p className="text-sm font-bold">Status sesi</p>
                  {/* Lencana berwarna berisi status saat ini. */}
                  <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium border ${config.badge}`}>
                    {/* Teks status: "Belum ada sesi", "Aktif", atau teks untuk sesi kedaluwarsa (dari getSessionConfig). */}
                    {config.text}
                  </span>
                </div>
              </div>
              {/* Tombol periksa sesi hanya bila ada sesi. */}
              {status?.hasSession && (
                // Tombol periksa: memanggil `handleVerify`.
                // type="button" supaya klik tidak mengirim form.
                // onClick = fungsi yang dijalankan saat diklik. Padanan Laravel: tombol yang mengirim request AJAX ke route verifikasi.
                // disabled: Selama pemeriksaan berjalan tombol dimatikan, mencegah klik ganda.
                // className: Kelas tampilan tombol (Tailwind).
                <button
                  type="button"
                  onClick={handleVerify}
                  disabled={verifying}
                  className="min-h-11 px-4 rounded-lg border-2 border-black/[8%] bg-white text-sm font-medium hover:bg-black/[4%] transition inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {/* Ikon panah melingkar; berputar (animate-spin) selagi memeriksa. */}
                  <RefreshCw className={`h-4 w-4 ${verifying ? "animate-spin" : ""}`} aria-hidden="true" />
                  {/* Teks tombol berganti sesuai state verifying. */}
                  {verifying ? "Memeriksa..." : "Periksa sesi"}
                </button>
              )}
            </div>

            {/* Rincian sesi bila ada; selain itu pesan "belum ada sesi". */}
            {status?.hasSession ? (
              // Ada sesi: tampilkan daftar rincian (dl = daftar istilah dan nilainya).
              <dl className="mt-4 pt-4 border-t border-black/[6%] space-y-2 text-sm">
                {/* Baris pertama: kapan sesi terakhir dipakai. */}
                <div className="flex justify-between">
                  {/* Label baris. */}
                  <dt className="text-muted-foreground">Terakhir dipakai</dt>
                  {/* Tanggal diformat gaya Indonesia; bila kosong ditulis "Belum pernah". Padanan PHP: $lastUsed ? Carbon::parse($lastUsed)->format('d/m/Y') : 'Belum pernah'. */}
                  <dd className="font-medium">{status.lastUsed ? new Date(status.lastUsed).toLocaleDateString("id-ID") : "Belum pernah"}</dd>
                </div>
                {/* Baris kedua: tanggal kedaluwarsa sesi. */}
                <div className="flex justify-between">
                  {/* Label baris. */}
                  <dt className="text-muted-foreground">Berlaku sampai</dt>
                  {/* Tanggal kedaluwarsa, atau "Tidak diketahui" bila backend tidak mengirimnya. */}
                  <dd className="font-medium">{status.expiresAt ? new Date(status.expiresAt).toLocaleDateString("id-ID") : "Tidak diketahui"}</dd>
                </div>
              </dl>
            // Cabang else: belum ada sesi.
            ) : (
              // Kotak kuning berisi ajakan mengimpor sesi.
              <div className="mt-4 flex items-start gap-2 text-amber-800 bg-amber-100 p-3 rounded-xl text-sm">
                {/* Ikon info. */}
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
                {/* Ajakan menempel cookie bila memang perlu. */}
                <p>Belum ada sesi LinkedIn yang aktif. Tempel cookie di bawah bila kamu memang memerlukannya.</p>
              </div>
            )}
          </div>

          {/* Kartu tab dan isinya. */}
          <div className="glass rounded-2xl p-5">
            {/* Daftar tab (`role="tablist"`). */}
            <div role="tablist" aria-label="Cara memasukkan sesi" className="flex gap-2 mb-4">
              {/* Satu tombol untuk tiap tab. */}
              {tabs.map((tab) => {
                // Ambil komponen ikon tab ke variabel berhuruf besar agar bisa ditulis sebagai tag.
                const Icon = tab.icon;
                // Kembalikan satu tombol untuk tab ini.
                return (
                  // Tombol tab; map menggambar satu tombol per isi array tabs. Padanan Blade: @foreach($tabs as $tab).
                  // key = penanda unik tiap item daftar, supaya React tahu item mana yang berubah.
                  // type: Bukan tombol kirim form.
                  // role: Atribut aksesibilitas: dibacakan sebagai tab oleh pembaca layar.
                  // id tombol, dirujuk oleh panel lewat aria-labelledby.
                  // aria-selected: true hanya untuk tab yang sedang aktif.
                  // aria-controls: Menunjuk id panel yang dikendalikan tombol ini.
                  // onClick: Klik mengganti state activeTab; React menggambar ulang dan panel yang cocok muncul. Kalau diubah: tanpa onClick, tab Panduan tidak pernah bisa dibuka.
                  // className: Kelas tampilan: bagian awal tetap, bagian akhir dipilih sesuai aktif atau tidak.
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    id={`tab-${tab.key}`}
                    aria-selected={activeTab === tab.key}
                    aria-controls={`panel-${tab.key}`}
                    onClick={() => setActiveTab(tab.key)}
                    className={`flex min-h-11 items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 ${
                      // Operator tiga bagian (kondisi ? a : b), sama dengan ternary di PHP.
                      activeTab === tab.key
                        // Gaya tab aktif: biru dengan teks putih.
                        ? "bg-[#0A5BE0] text-white shadow-lg shadow-[#0A5BE0]/20"
                        // Gaya tab tidak aktif: abu-abu.
                        : "bg-black/[4%] text-muted-foreground border-2 border-black/[8%] hover:bg-black/[7%]"
                    }`}
                  >
                    {/* Ikon dan label tab. */}
                    <Icon className="h-4 w-4" aria-hidden="true" /> {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Kotak galat dari backend hanya bila ada. */}
            {sessionError && (
              // Kotak galat dari backend; role alert membuatnya langsung dibacakan pembaca layar.
              <div role="alert" className="mb-4 rounded-xl border-2 border-red-200 bg-red-50 p-3 text-sm text-red-700 flex gap-2">
                {/* Ikon peringatan. */}
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
                {/* Pesan galat yang dibawa objek sessionError dari hook. */}
                <span>{sessionError.message}</span>
              </div>
            )}

            {/* Panel tab "Tempel cookie". */}
            {activeTab === "manual" && (
              // Isi panel.
              // Panel tab manual: berisi kotak teks cookie dan tombol simpan.
              <div role="tabpanel" id="panel-manual" aria-labelledby="tab-manual" className="space-y-4">
                {/* Pembungkus label, kotak teks, dan pesan galat isian. */}
                <div>
                  {/* Label kotak teks cookie. */}
                  <label htmlFor="cookies-linkedin" className="text-sm font-medium text-foreground">Cookie LinkedIn</label>
                  {/* Kotak teks cookie terkontrol: `autoComplete="off"` dan `spellCheck={false}` agar cookie tidak disimpan atau dikoreksi peramban. */}
                  {/* id dipakai oleh htmlFor milik label, sehingga klik label memfokuskan kotak teks. */}
                  {/* rows: Tinggi enam baris. */}
                  {/* autoComplete: Browser dilarang menawarkan isian otomatis, karena isinya rahasia. */}
                  {/* spellCheck: Pemeriksa ejaan dimatikan agar isi cookie tidak diproses sebagai teks biasa. */}
                  {/* aria-invalid: Menandai isian tidak valid bila ada pesan galat. */}
                  {/* aria-describedby: Menghubungkan kotak teks dengan pesan galatnya untuk pembaca layar. */}
                  {/* className: Kelas tampilan kotak teks. */}
                  {/* placeholder: Teks contoh yang tampil selagi kosong; menjelaskan dua format cookie yang diterima. */}
                  {/* value = isi kotak selalu mengikuti state cookiesText (controlled input). Padanan Blade: value="{{ old('cookies') }}", tetapi di sini diperbarui langsung. */}
                  {/* onChange = tiap ketikan atau tempelan disalin ke state. Kalau diubah: tanpa baris ini kotak teks tidak bisa diisi, karena value terkunci pada state yang tidak pernah berubah. Cara lain: textarea tanpa state lalu dibaca dengan useRef saat tombol ditekan. */}
                  <textarea
                    id="cookies-linkedin"
                    rows={6}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={formError ? true : undefined}
                    aria-describedby={formError ? "cookies-error" : undefined}
                    className="mt-1.5 w-full rounded-xl bg-black/[4%] border-2 border-black/[8%] p-3 font-mono text-base md:text-sm focus:border-[#0A5BE0]/40 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 transition-all resize-y"
                    placeholder={`Tempel cookie di sini. Boleh JSON dari ekstensi cookie:\n[\n  {"name": "li_at", "value": "..."}\n]\natau teks: li_at=...; JSESSIONID=...`}
                    value={cookiesText}
                    onChange={(e) => setCookiesText(e.target.value)}
                  />
                  {/* Pesan galat validasi hanya bila ada. */}
                  {formError && <p id="cookies-error" role="alert" className="mt-1.5 text-sm text-red-700">{formError}</p>}
                </div>
                {/* Tombol "Simpan sesi": memanggil `handleImport`; dinonaktifkan selama impor atau bila kotak kosong. */}
                {/* type: Bukan submit form HTML; penyimpanan dijalankan lewat onClick. */}
                {/* onClick: Klik menjalankan handleImport (urai cookie, lalu kirim ke backend). */}
                {/* disabled: Tombol mati selagi menyimpan atau bila kotak masih kosong (trim membuang spasi). Backend tetap memeriksa lagi, karena atribut di browser bisa diakali. */}
                {/* className: Kelas tampilan tombol. */}
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={importing || !cookiesText.trim()}
                  className="min-h-11 px-5 rounded-xl bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] transition inline-flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-[#0A5BE0]/20"
                >
                  {/* Ikon spinner saat menyimpan, ikon kunci saat siap. */}
                  {importing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
                  {/* Teks tombol berganti selama proses. */}
                  {importing ? "Menyimpan..." : "Simpan sesi"}
                </button>
              </div>
            )}

            {/* Panel tab "Panduan". */}
            {activeTab === "guide" && (
              // Isi panel panduan.
              // Panel tab panduan: hanya teks langkah, tidak ada logika.
              <div role="tabpanel" id="panel-guide" aria-labelledby="tab-guide" className="space-y-3 text-sm">
                {/* Judul panduan. */}
                <h2 className="font-semibold">Cara mengambil cookie LinkedIn</h2>
                {/* Daftar bernomor langkah-langkah. */}
                <ol className="list-decimal list-inside space-y-2 text-muted-foreground">
                  {/* Langkah 1: masuk ke LinkedIn. */}
                  <li>Buka LinkedIn di browser dan masuk ke akunmu.</li>
                  {/* Langkah 2: buka alat pengembang browser. */}
                  <li>Buka Developer Tools (tombol F12, atau Ctrl+Shift+I).</li>
                  {/* Langkah 3: cari daftar cookie milik linkedin.com. */}
                  <li>Pilih tab Application, lalu Cookies, lalu https://www.linkedin.com.</li>
                  {/* Langkah 4: salin cookie li_at (wajib) dan dua cookie pendukung. */}
                  <li>Salin cookie <code>li_at</code> (wajib), serta <code>JSESSIONID</code> dan <code>bcookie</code> bila ada.</li>
                  {/* Langkah 5: tempel di tab pertama. */}
                  <li>Tempel di tab Tempel cookie.</li>
                </ol>
                {/* Catatan keamanan. */}
                <div className="mt-3 p-3 rounded-xl bg-blue-50 border-2 border-blue-200 text-blue-900">
                  {/* Judul catatan keamanan. */}
                  <p className="font-medium text-sm">Catatan keamanan</p>
                  {/* Isi catatan: enkripsi dan cara mencabut akses. */}
                  <p className="text-sm mt-1">
                    Cookie dienkripsi sebelum disimpan dan dipakai agen hanya untuk membuka LinkedIn atas namamu.
                    Untuk mengakhiri akses, keluar dari LinkedIn di browsermu.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* KANAN: keamanan */}
        {/* Kolom kanan. */}
        <div className="space-y-5">
          {/* Kartu informasi keamanan. */}
          <div className="glass rounded-2xl p-5">
            {/* Judul kartu kanan. */}
            <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
              {/* Ikon gembok dan teks judul. */}
              <Lock className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" /> Informasi keamanan
            </h2>
            {/* Daftar kartu keamanan. */}
            <ul className="space-y-4">
              {/* Satu butir untuk tiap kartu info. */}
              {infoCards.map((item) => {
                // Komponen ikon untuk kartu ini.
                const Icon = item.icon;
                // Kembalikan satu butir daftar.
                return (
                  // Satu kartu per item infoCards; key memakai judul karena unik.
                  <li key={item.title} className="flex items-start gap-3 p-3 rounded-xl bg-black/[2%] border-2 border-black/[6%]">
                    {/* Ikon dengan warna sesuai item. */}
                    <Icon className={`h-5 w-5 ${item.color} shrink-0 mt-0.5`} aria-hidden="true" />
                    {/* Kolom teks kartu. */}
                    <div>
                      {/* Judul kartu. */}
                      <p className="text-sm font-medium">{item.title}</p>
                      {/* Penjelasan kartu. */}
                      <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Kartu tips. */}
          <div className="glass rounded-2xl p-5">
            {/* Judul kartu Tips. */}
            <h2 className="text-lg font-bold mb-3 flex items-center gap-2">
              {/* Ikon dan teks judul. */}
              <AlertCircle className="h-5 w-5 text-amber-700" aria-hidden="true" /> Tips
            </h2>
            {/* Daftar tips statis. */}
            <ul className="space-y-2 text-sm text-muted-foreground list-disc pl-5">
              {/* Tips 1: cookie bersifat rahasia. */}
              <li>Jangan bagikan cookie ini kepada siapa pun.</li>
              {/* Tips 2: impor ulang bila agen gagal. */}
              <li>Impor ulang bila muncul galat saat agen bekerja.</li>
              {/* Tips 3: pastikan akun yang benar. */}
              <li>Pastikan kamu masuk dengan akun LinkedIn yang benar.</li>
              {/* Tips 4: periksa sesi berkala. */}
              <li>Periksa sesi secara berkala untuk memastikan masih berlaku.</li>
            </ul>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

// Ekspor default komponen. Route di atas sudah menunjuk komponen yang sama, jadi baris ini hanya ekspor tambahan.
export default LinkedInSessionPage;

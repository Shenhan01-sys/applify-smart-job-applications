/*
 * AppShell.tsx - kerangka tampilan (layout) untuk semua halaman Applify sesudah login.
 *
 * PERAN
 * Komponen ini membungkus isi tiap halaman dengan sidebar menu (desktop), header + laci menu (ponsel), tab bawah
 * (ponsel), lonceng notifikasi, bilah "langkah berikutnya", dan satu pembaru sambungan ekstensi yang tak terlihat.
 * Isi halaman sendiri datang lewat prop `children`. Komponen ini tidak mengambil data lowongan atau lamaran; ia
 * hanya tahu siapa yang login (useAuth) dan halaman mana yang sedang aktif (router).
 *
 * ANALOGI LARAVEL
 * Ini setara file layout Blade `resources/views/layouts/app.blade.php`: sidebar dan header ditulis sekali di sini,
 * sedangkan tiap halaman hanya mengisi bagian tengah, seperti `@extends('layouts.app')` + `@section('content')`.
 * Bedanya, di Laravel layout dirender server per request; di React layout ini dijalankan di browser dan TIDAK
 * dimuat ulang saat pindah halaman lewat <Link> (aplikasi satu halaman / SPA).
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh route halaman: src/routes/dashboard.tsx, jobs.tsx, applications.tsx, approvals.tsx, profile.tsx,
 *   settings.tsx, automation-settings.tsx, skill-radar.tsx, blind-mode.tsx, green-career.tsx, linkedin-session.tsx.
 *   Tiap halaman menulis `<AppShell>...isi halaman...</AppShell>` sendiri (AppShell TIDAK dipasang di __root.tsx).
 *   Halaman publik (landing, /bantuan, /privacy) sengaja tidak memakai AppShell.
 * - Memanggil: InAppNotificationsBell (lonceng), ExtensionKeeper (pembaru token ekstensi, tanpa tampilan),
 *   NextStepBar (checklist onboarding), serta daftar menu dari src/lib/navItems.ts.
 *
 * DAFTAR ISI FILE
 * - ICONS            : peta rute menu -> ikon lucide.
 * - AppShell         : komponen utama (default export).
 * - NavList          : daftar menu bergrup, dipakai di sidebar dan di laci ponsel.
 * - AgentNote        : kotak "Kamu yang memutuskan" + tautan Bantuan.
 * - MobileTabBar     : tab 5 menu di bagian bawah layar ponsel.
 *
 * KONSEP REACT YANG MUNCUL DI FILE INI
 * - Komponen = fungsi yang mengembalikan JSX (HTML-di-dalam-JavaScript). Mirip Blade component `<x-card>`.
 * - props = argumen komponen (mirip atribut/slot Blade yang dilempar dari induk).
 * - state (useState) = variabel lokal komponen; kalau diubah lewat setter-nya, komponen dirender ulang otomatis.
 * - render ulang = fungsi komponen dipanggil lagi; React membandingkan JSX baru dengan yang lama dan hanya
 *   memperbarui bagian DOM yang berbeda.
 * - hook = fungsi berawalan `use...` (useState, useEffect, useAuth, ...) yang hanya boleh dipanggil di tingkat
 *   atas komponen, tidak di dalam if atau loop.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa sidebar dan header ditulis dua kali (desktop dan ponsel)?"
 *    Jawab: keduanya dirender sekaligus dan dipilih lewat CSS (`hidden lg:flex` dan `lg:hidden`), bukan lewat
 *    JavaScript. Itu sebabnya InAppNotificationsBell muncul dua kali, dan karena itulah ia memakai
 *    `shareInflight` supaya request ke server tidak ganda.
 * 2. "Apa yang terjadi kalau `useEffect` yang menambah kelas `app-ui` ke <html> dihapus?"
 *    Jawab: isi halaman tetap bergaya, tetapi dialog/laci Radix (dirender di portal, di luar elemen akar
 *    `.app-ui`) kehilangan gaya aplikasi.
 * 3. "Apakah tombol Keluar menghapus sesi di server?"
 *    Jawab: `signOut` dari AuthContext (src/contexts/AuthContext.tsx) antara lain memanggil supabase.auth.signOut();
 *    setelah selesai, handleSignOut mengarahkan ke "/".
 * 4. "Prop `rightPanel` dipakai di mana?"
 *    Jawab: saat ini tidak ada route yang mengirimnya (hasil pencarian di src/ hanya menemukan definisinya);
 *    panel kanan baru muncul bila suatu halaman memberinya isi dan lebar layar >= xl.
 */

// TanStack Router = pustaka routing untuk React (peran mirip routes/web.php Laravel, tetapi petanya berupa berkas di src/routes).
// - Link        : tag tautan pintar; klik berpindah halaman tanpa memuat ulang browser (beda dengan <a href> biasa).
// - Outlet      : lubang tempat rute anak dirender (mirip `@yield` atau `{{ $slot }}` di Blade).
// - useRouterState : hook untuk membaca state router; di sini hanya untuk mengambil pathname aktif.
// - useNavigate : hook yang mengembalikan fungsi pindah halaman lewat kode (mirip `return redirect('/')` di controller).
import { Link, Outlet, useRouterState, useNavigate } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG. Tiap nama (LayoutDashboard, Briefcase, ...) adalah komponen React yang menggambar satu ikon;
// dipasangkan ke rute menu di konstanta ICONS di bawah.
import { LayoutDashboard, Briefcase, FileCheck2, Radar, EyeOff, Settings, User, LogOut, Bot, ShieldCheck, Leaf, Menu } from "lucide-react";
// Hook bawaan React.
// - useState  : membuat state lokal (di sini: laci menu ponsel terbuka atau tidak).
// - useEffect : menjalankan kode SESUDAH komponen tampil, dan bisa membersihkannya saat komponen dicopot (mirip event listener
//   yang didaftarkan lalu dilepas); kapan ia jalan lagi ditentukan array dependensi di argumen kedua.
import { useEffect, useState } from "react";
// useAuth = hook buatan proyek (src/contexts/AuthContext.tsx). Mengembalikan user yang sedang login dan fungsi signOut.
// Analoginya `Auth::user()` dan `Auth::logout()` di Laravel; sumber datanya Supabase Auth.
import { useAuth } from "@/contexts/AuthContext";
// Sheet = laci geser dari tepi layar (komponen shadcn/ui di src/components/ui/sheet.tsx, dibangun di atas Radix Dialog).
// Dipakai untuk menu ponsel. Radix menangani tombol Esc untuk menutup, penguncian fokus, dan atribut aksesibilitas dialog.
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
// Data menu dari src/lib/navItems.ts (berkas murni tanpa impor React, supaya mudah dites).
// - NAV_GROUPS       : menu dikelompokkan (judul grup + daftar rute) untuk sidebar dan laci ponsel.
// - NAV_ITEMS        : daftar rute + label menu.
// - MOBILE_TAB_ITEMS : lima tujuan di tab bawah ponsel.
// - HELP_NAV_ITEM    : tautan Bantuan (disimpan terpisah dari NAV_ITEMS).
// - isActivePath     : true bila rute menu sama dengan halaman aktif atau induk dari halaman aktif.
// - `type NavItem`   : impor khusus tipe TypeScript; hilang saat dikompilasi, tidak menambah kode JavaScript.
import { HELP_NAV_ITEM, MOBILE_TAB_ITEMS, NAV_GROUPS, NAV_ITEMS, isActivePath, type NavItem } from "@/lib/navItems";
// Lonceng notifikasi in-app (src/components/app/InAppNotificationsBell.tsx): lencana angka belum dibaca + laci daftar notifikasi.
import { InAppNotificationsBell } from "@/components/app/InAppNotificationsBell";
// Komponen tanpa tampilan (src/components/app/ExtensionKeeper.tsx): memperbarui token sambungan Ekstensi Browser di latar belakang
// selama Applify terbuka, supaya tugas antrean ekstensi tidak berhenti saat token 8 jam habis.
import { ExtensionKeeper } from "@/components/app/ExtensionKeeper";
// Bilah satu baris di atas isi halaman yang menunjuk langkah checklist onboarding berikutnya (src/components/app/NextStepBar.tsx).
import { NextStepBar } from "@/components/app/NextStepBar";

/**
 * Peta dari rute menu ke komponen ikonnya.
 *
 * Tipenya `Record<NavItem["to"], typeof Bot>`:
 * - `NavItem["to"]` = gabungan (union) semua rute yang sah di navItems.ts, jadi tiap rute WAJIB punya ikon di sini; kalau
 *   satu rute ditambah di navItems.ts tetapi lupa ditambah di sini, TypeScript menolak saat kompilasi.
 * - `typeof Bot` = "tipe dari komponen Bot"; semua ikon lucide bertipe sama, jadi cukup dipinjam dari salah satunya.
 * Analogi Laravel: array asosiatif `['/dashboard' => 'icon-home', ...]` yang diperiksa tipenya.
 *
 * Dipakai oleh: NavList (sidebar dan laci) dan MobileTabBar.
 * Kalau diubah: mengganti ikon sebuah rute hanya mengubah gambar di menu; tidak mempengaruhi routing.
 */
const ICONS: Record<NavItem["to"], typeof Bot> = {
  "/dashboard": LayoutDashboard, // ikon menu Dashboard
  "/jobs": Briefcase, // ikon menu Lowongan
  "/applications": FileCheck2, // ikon menu Lamaran Saya
  "/approvals": ShieldCheck, // ikon menu Persetujuan (perisai: lambang bahwa pengguna yang memutuskan)
  "/profile": User, // ikon menu Profil
  "/automation-settings": Bot, // ikon menu Pengaturan Otomasi
  "/skill-radar": Radar, // ikon menu Skill Radar
  "/blind-mode": EyeOff, // ikon menu Blind Mode
  "/green-career": Leaf, // ikon menu Green Career
  "/settings": Settings, // ikon menu Pengaturan
};

/**
 * Kerangka halaman aplikasi (komponen utama file ini).
 *
 * @param children   isi halaman yang dibungkus (diletakkan di kolom tengah). Bila tidak diberikan, jatuh ke <Outlet />
 *                   (rute anak router); dalam praktik semua route memberi children sendiri.
 * @param rightPanel opsional, panel kanan yang hanya tampil di layar >= xl (1280 px). Saat ini tidak ada route yang mengirimnya.
 * @returns JSX: wadah flex berisi ExtensionKeeper, skip-link, sidebar desktop, <main>, tab bawah ponsel, dan laci menu ponsel.
 *
 * Langkah kerja:
 * 1. Baca halaman aktif (`path`) dari router dan user dari AuthContext.
 * 2. Turunkan teks tampilan dari email: nama = bagian sebelum "@", inisial = dua huruf pertama.
 * 3. Pasang kelas `app-ui` di <html> selama komponen terpasang (useEffect).
 * 4. Render sidebar (desktop), header + tombol menu (ponsel), isi halaman, tab bawah, dan laci menu.
 *
 * Kasus tepi: user belum terbaca (null) -> email "" -> nama "Pengguna", inisial "AP", laci menampilkan "Belum masuk".
 * Efek samping: menambah/menghapus kelas CSS di <html>; menutup laci saat menu dipilih; memanggil signOut dan pindah ke "/".
 * State: `menuOpen` (boolean) = laci ponsel terbuka atau tidak. Mengubahnya memicu render ulang komponen ini saja.
 *
 * Kalau diubah: menghapus <ExtensionKeeper /> membuat token ekstensi tidak diperbarui otomatis; menghapus <NextStepBar> menghilangkan
 * petunjuk onboarding; menghapus `pb-28` pada kolom isi membuat konten bagian bawah tertutup tab bawah ponsel.
 */
export default function AppShell({ children, rightPanel }: { children: React.ReactNode; rightPanel?: React.ReactNode }) {
  // useRouterState({ select }) : membaca state router, dan `select` memilih potongan yang dipakai saja (pathname, mis. "/jobs",
  // tanpa query string). Dengan select, komponen hanya dirender ulang kalau pathname berubah, bukan tiap detail router berubah.
  const path = useRouterState({ select: (s) => s.location.pathname });
  // Destructuring array: useState(false) mengembalikan [nilai, setter]. `menuOpen` = laci menu ponsel sedang terbuka; false di awal.
  // Memanggil setMenuOpen(true/false) mengganti nilainya dan memicu render ulang.
  const [menuOpen, setMenuOpen] = useState(false);
  // Destructuring objek: ambil dua properti dari objek hasil useAuth(). `user` bisa null (belum login / sesi belum selesai dibaca).
  const { user, signOut } = useAuth();
  // Fungsi pindah halaman lewat kode; dipakai setelah keluar akun.
  const navigate = useNavigate();
  // `user?.email` = optional chaining: kalau user null, hasilnya undefined (tidak error). `?? ""` = nullish coalescing: kalau
  // undefined/null, pakai string kosong. Jadi `email` selalu string.
  const email = user?.email ?? "";
  // Nama tampilan = bagian email sebelum "@" (mis. "hans@x.com" -> "hans"). `||` (bukan `??`) dipakai supaya string kosong pun
  // jatuh ke "Pengguna"; `??` hanya menangani null/undefined.
  const displayName = email.split("@")[0] || "Pengguna";
  // Inisial avatar = dua huruf pertama email dalam huruf besar; "AP" (Applify) bila email kosong.
  const initials = email.slice(0, 2).toUpperCase() || "AP";

  // useEffect dengan array dependensi KOSONG `[]` = jalan sekali saat komponen terpasang (mount). Fungsi yang di-return
  // (cleanup) jalan saat komponen dicopot (unmount), jadi kelas `app-ui` otomatis dilepas bila pengguna keluar dari area
  // aplikasi (mis. ke halaman publik).
  // Kelas gaya aplikasi juga dipasang di <html> supaya dialog dan laci Radix (dirender di portal) ikut rapi.
  useEffect(() => {
    document.documentElement.classList.add("app-ui"); // tambahkan kelas app-ui ke elemen html supaya gaya khusus aplikasi berlaku di seluruh dokumen
    return () => document.documentElement.classList.remove("app-ui"); // cleanup: lepas kelas itu saat AppShell dilepas, agar halaman publik (landing) tidak ikut kena gaya aplikasi
  }, []); // dependensi kosong: jalan sekali saat AppShell tampil

  // Handler tombol Keluar (dipakai di sidebar dan di laci ponsel). Urutannya penting: tunggu signOut selesai (await) dulu,
  // baru pindah ke "/". `async/await` = menunggu Promise (pekerjaan yang selesai nanti, mis. request jaringan) tanpa
  // memblokir tampilan; mirip menunggu hasil pemanggilan API sebelum `redirect()`.
  const handleSignOut = async () => {
    await signOut(); // keluar akun lebih dulu (hapus data lokal dan sesi) lalu pindah halaman
    navigate({ to: "/" }); // arahkan ke beranda publik setelah keluar
  };

  // Struktur JSX AppShell (dari luar ke dalam). Komentar tidak boleh diselipkan di dalam markup JSX, jadi petanya ditulis di sini.
  // JSX = sintaks mirip HTML di dalam JavaScript; `{...}` menyisipkan ekspresi JS (seperti `{{ $var }}` di Blade),
  // `className` = atribut `class`, dan `onClick={fn}` memasang event handler.
  // 1. <div class="app-ui min-h-screen flex"> : pembungkus; `flex` menaruh sidebar dan <main> berdampingan.
  // 2. <ExtensionKeeper /> : tidak menggambar apa pun, hanya menjadwalkan pembaruan sambungan ekstensi.
  // 3. <a href="#konten-utama"> : tautan lewati-navigasi; tersembunyi (`sr-only`) sampai menerima fokus keyboard (Tab).
  // 4. <aside> sidebar desktop : `hidden lg:flex` = disembunyikan di layar kecil, tampil mulai lebar 1024 px. Isinya logo +
  //    lonceng, kartu pengguna, NavList, AgentNote, tombol Keluar.
  // 5. <main id="konten-utama"> : kolom isi. Berisi header ponsel (`lg:hidden`), NextStepBar, lalu `{children ?? <Outlet />}`
  //    (isi halaman), dan panel kanan opsional.
  // 6. <MobileTabBar> : tab bawah, hanya di ponsel.
  // 7. <Sheet> : laci menu ponsel yang dibuka tombol hamburger (`menuOpen`); isinya NavList, AgentNote, tombol Keluar.
  // Sintaks `{kondisi && (<tag/>)}` = tampilkan tag hanya bila kondisi benar (seperti `@if` di Blade).
  return (
    // Wadah (kelas Tailwind).
    <div className="app-ui min-h-screen flex">
      {/* ExtensionKeeper tidak menggambar apa pun; hanya memperbarui sambungan ekstensi di latar selama pengguna masuk akun. */}
      <ExtensionKeeper />
      {/* Tautan Lewati ke konten utama: tersembunyi, muncul saat difokus dengan Tab; membantu pengguna keyboard melewati menu. */}
      <a
        // Tujuan tautan: "#konten-utama".
        href="#konten-utama"
        // Kelas tampilan (Tailwind CSS).
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        {/* Teks tautan lewati. */}
        Lewati ke konten utama
      </a>

      {/* Sidebar — desktop */}
      <aside className="hidden lg:flex flex-col w-60 shrink-0 border-r border-black/[6%] bg-card/80 px-4 py-5 sticky top-0 h-screen overflow-y-auto">
        {/* Baris logo dan lonceng notifikasi di sidebar desktop. */}
        <div className="flex items-center justify-between gap-2">
          {/* Logo Applify: tautan ke Dashboard. */}
          <Link to="/dashboard" className="flex items-center gap-2 px-2 min-h-11">
            {/* Kotak logo huruf A. */}
            <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold" aria-hidden="true">A</div>
            {/* Nama aplikasi. */}
            <span className="text-lg font-bold">Applify</span>
          </Link>
          {/* Lonceng notifikasi dalam aplikasi (ambil data lewat backend). */}
          <InAppNotificationsBell />
        </div>
        {/* Kartu pengguna: inisial, nama dari bagian depan email, dan email. */}
        <div className="mt-6 glass rounded-xl p-3 flex items-center gap-3">
          {/* Lingkaran inisial dua huruf dari email. */}
          <div className="h-9 w-9 shrink-0 rounded-full gradient-primary grid place-items-center text-white text-sm font-bold" aria-hidden="true">{initials}</div>
          {/* Kolom nama dan email; min-w-0 + truncate agar email panjang dipotong. */}
          <div className="min-w-0 flex-1">
            {/* Nama tampilan (bagian email sebelum tanda @). */}
            <p className="text-sm font-semibold truncate">{displayName}</p>
            {/* Email lengkap; atribut title menampilkan email utuh saat dihover. */}
            <p className="text-xs text-muted-foreground truncate" title={email}>{email}</p>
          </div>
        </div>
        {/* Daftar menu utama (komponen NavList di bawah). */}
        <NavList path={path} />
        {/* Catatan Kamu yang memutuskan: agen tidak mengirim sebelum pengguna menyetujui. */}
        <AgentNote />
        {/* Tombol Keluar di sidebar desktop: memanggil handleSignOut. */}
        <button type="button" onClick={handleSignOut} className="mt-3 flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-destructive hover:bg-destructive/5 transition">
          {/* Ikon keluar. */}
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {/* Teks Keluar. */}
          Keluar
        </button>
      </aside>

      {/* Main */}
      <main id="konten-utama" tabIndex={-1} className="flex-1 min-w-0 flex flex-col lg:flex-row focus:outline-none">
        {/* Kolom isi halaman; pb-28 memberi ruang agar isi tidak tertutup tab bar bawah di HP. */}
        <div className="flex-1 min-w-0 px-4 md:px-8 py-6 pb-28 lg:pb-8">
          {/* Mobile header */}
          <div className="lg:hidden flex items-center justify-between mb-5">
            {/* Logo versi layar kecil: tautan ke Dashboard. */}
            <Link to="/dashboard" className="flex items-center gap-2 min-h-11">
              {/* Kotak logo huruf A. */}
              <div className="grid h-8 w-8 place-items-center rounded-lg gradient-primary text-white font-bold" aria-hidden="true">A</div>
              {/* Nama aplikasi. */}
              <span className="font-bold">Applify</span>
            </Link>
            {/* Kelompok kanan header HP: lonceng dan tombol menu. */}
            <div className="flex items-center gap-2">
              {/* Lonceng notifikasi versi HP. */}
              <InAppNotificationsBell />
              {/* Tombol hamburger: membuka laci menu (menuOpen). aria-haspopup dan aria-expanded memberi tahu pembaca layar bahwa ini membuka dialog. */}
              <button
                // Jenis button (bukan submit form).
                type="button"
                // Saat diklik: () => setMenuOpen(true).
                onClick={() => setMenuOpen(true)}
                // Label untuk pembaca layar.
                aria-label="Buka menu"
                // Atribut aksesibilitas untuk pembaca layar.
                aria-haspopup="dialog"
                // Atribut aksesibilitas untuk pembaca layar.
                aria-expanded={menuOpen}
                // Kelas tampilan (Tailwind CSS).
                className="h-11 w-11 rounded-full glass grid place-items-center"
              >
                {/* Ikon menu. */}
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
          {/* REQ-051: langkah checklist berikutnya di atas setiap halaman (kecuali Beranda). */}
          <NextStepBar path={path} />
          {children ?? <Outlet />}
        </div>
        {/* Panel kanan opsional dari halaman (rightPanel), hanya tampil di layar sangat lebar. */}
        {rightPanel && (
          // Komponen aside (kelas Tailwind).
          <aside className="hidden xl:block w-[320px] shrink-0 border-l border-black/[6%] bg-card/80 px-5 py-6">
            {/* Isi panel kanan dari halaman yang memakai AppShell. */}
            {rightPanel}
          </aside>
        )}
      </main>

      {/* Tab bar bawah untuk HP (lima tujuan utama). */}
      <MobileTabBar path={path} />

      {/* Laci menu ponsel: Radix Sheet (Esc menutup, fokus terkunci, dibaca sebagai dialog) */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        {/* Isi laci menu dari kanan; hanya untuk layar kecil (lg:hidden). Komponen Sheet dari shadcn/ui memakai Radix Dialog, jadi fokus terkunci dan Esc menutup. */}
        <SheetContent side="right" className="lg:hidden w-72 max-w-[85%] overflow-y-auto bg-[#F4F1E8] p-4">
          {/* Kepala laci: judul dan keterangan (dibaca pembaca layar). */}
          <SheetHeader className="mb-4 pr-8 text-left">
            {/* Judul laci. */}
            <SheetTitle className="font-display font-extrabold">Menu Applify</SheetTitle>
            {/* Keterangan laci: email pengguna atau Belum masuk. */}
            <SheetDescription className="truncate">{email || "Belum masuk"}</SheetDescription>
          </SheetHeader>
          {/* Daftar menu di laci; onNavigate menutup laci setelah menu dipilih. */}
          <NavList path={path} onNavigate={() => setMenuOpen(false)} />
          {/* Catatan Kamu yang memutuskan; menutup laci bila tautannya diklik. */}
          <AgentNote onNavigate={() => setMenuOpen(false)} />
          {/* Tombol Keluar di laci. */}
          <button type="button" onClick={handleSignOut} className="mt-3 flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-destructive hover:bg-destructive/5 transition">
            {/* Ikon dan teks Keluar. */}
            <LogOut className="h-4 w-4" aria-hidden="true" /> Keluar
          </button>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/**
 * Daftar menu utama bergrup. Dipakai dua kali oleh AppShell: di sidebar desktop dan di dalam laci menu ponsel.
 *
 * @param path       pathname halaman aktif, untuk menandai menu yang aktif.
 * @param onNavigate opsional; dipanggil saat sebuah menu diklik. Laci ponsel memakainya untuk menutup dirinya sendiri
 *                   (`() => setMenuOpen(false)`); sidebar desktop tidak mengirimnya.
 * @returns <nav> berisi satu blok per grup di NAV_GROUPS.
 *
 * Langkah kerja:
 * 1. Untuk tiap grup di NAV_GROUPS (`.map` = perulangan yang menghasilkan elemen JSX per item, seperti `@foreach`).
 * 2. Untuk tiap rute di grup, cari objek menu lengkapnya di NAV_ITEMS (`.find`, mirip `->first()` pada koleksi).
 * 3. Tentukan `active` lewat isActivePath, dan ambil ikon dari ICONS.
 * 4. Render <Link> dengan gaya aktif/tidak aktif; menu "/blind-mode" diberi lencana "Pratinjau".
 *
 * Kasus tepi: rute ada di grup tetapi tidak ada di NAV_ITEMS -> `return null` (tidak menggambar apa-apa). Saat ini NAV_GROUPS
 * tidak memuat "/blind-mode" (navItems.ts: Mode Anonim hanya pratinjau, tidak masuk menu), jadi lencana "Pratinjau" di bawah
 * tidak pernah tampil; alasan pastinya kodenya dibiarkan tidak tercatat, kemungkinan disiapkan bila menu itu dihidupkan lagi.
 * Kalau diubah: menukar `isActivePath` dengan `path === it.to` membuat menu induk tidak lagi menyala di sub-halaman;
 * mengubah `key` (harus unik di antara saudara) bisa membuat React salah memakai ulang elemen.
 */
function NavList({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  // Menggambar menu utama: tiap kelompok memuat judul dan daftar tautan.
  return (
    // Komponen nav (kelas Tailwind).
    <nav aria-label="Menu utama" className="mt-6 flex-1 flex flex-col gap-4">
      {/* Satu blok per kelompok menu (NAV_GROUPS); key harus unik. */}
      {NAV_GROUPS.map((group) => (
        // Wadah (key unik untuk React; kelas Tailwind).
        <div key={group.title} className="flex flex-col gap-1">
          {/* REQ-049: judul grup huruf biasa, bukan kapital berjarak (ciri tampilan templat). */}
          <p className="px-3 text-xs font-medium text-muted-foreground/80">{group.title}</p>
          {/* Satu tautan per tujuan menu dalam kelompok itu. */}
          {group.items.map((to) => {
            // `key={...}` pada elemen hasil .map wajib unik di antara saudaranya; React memakainya untuk melacak elemen mana yang berubah antar render.
            // Di sini `find` mencari satu objek {to, label}; hasilnya bisa undefined bila rute tidak terdaftar.
            const it = NAV_ITEMS.find((item) => item.to === to);
            if (!it) return null; // lewati tujuan yang tidak ditemukan di daftar menu (pengaman)
            const active = isActivePath(path, it.to); // menu aktif bila alamat saat ini sama atau berada di bawahnya
            // Huruf kapital `Icon` disengaja: di JSX, tag berawalan huruf besar dibaca sebagai komponen (variabel), bukan elemen HTML,
            // sehingga `<Icon />` menggambar ikon yang dipilih.
            const Icon = ICONS[it.to];
            // Tautan menu; aria-current page memberi tahu pembaca layar menu mana yang sedang dibuka.
            return (
              // Tautan router.
              <Link
                // key unik penanda elemen daftar untuk React.
                key={it.to}
                // Tujuan tautan: it.to.
                to={it.to}
                // Saat diklik: onNavigate.
                onClick={onNavigate}
                // Atribut aksesibilitas untuk pembaca layar.
                aria-current={active ? "page" : undefined}
                // Kelas tampilan (Tailwind CSS).
                className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${active ? "gradient-primary text-white shadow-md" : "text-muted-foreground hover:bg-black/[4%] hover:text-foreground"}`}
              >
                {/* Ikon menu. */}
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {/* Nama menu; truncate agar nama panjang dipotong. */}
                <span className="truncate">{it.label}</span>
                {/* Penanda Pratinjau hanya untuk menu Blind Mode. */}
                {it.to === "/blind-mode" && (
                  // Teks sebaris (kelas Tailwind).
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${active ? "bg-white/20 text-white" : "bg-black/[6%] text-muted-foreground"}`}>
                    {/* Teks penanda. */}
                    Pratinjau
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

// (Tambahan penjelasan.) Kotak ini murni teks + tautan, tidak punya state. Prop `onNavigate` sama fungsinya dengan di NavList:
// menutup laci ponsel saat tautan diklik. Hanya menjelaskan jaminan human-in-the-loop (lamaran tidak terkirim tanpa
// Setujui di /approvals), tidak mengendalikan perilaku agen apa pun.
// Kalau diubah: mengganti teksnya tidak mengubah logika pengiriman; jaminan itu ditegakkan di backend/worker, bukan di komponen ini.
/**
 * Pengganti sakelar "Status Agen" lama. Sakelar itu hanya menyimpan nilai di state lokal dan kembali ke
 * "aktif" tiap pindah halaman, jadi tidak mengendalikan apa pun. Teks ini menjelaskan hal yang benar-benar
 * dijamin aplikasi: lamaran tidak dikirim tanpa persetujuan pengguna.
 */
function AgentNote({ onNavigate }: { onNavigate?: () => void }) {
  // Kotak catatan prinsip human-in-the-loop yang selalu terlihat di menu.
  return (
    // Wadah (kelas Tailwind).
    <div className="mt-4 rounded-xl border border-teal/30 bg-teal/5 p-3 text-xs leading-relaxed">
      {/* Judul kotak dengan ikon perisai. */}
      <p className="flex items-center gap-1.5 font-semibold text-foreground">
        {/* Ikon perisai dan teks Kamu yang memutuskan. */}
        <ShieldCheck className="h-3.5 w-3.5 text-teal" aria-hidden="true" /> Kamu yang memutuskan
      </p>
      {/* Kalimat penjelasan: agen tidak mengirim lamaran sebelum pengguna menyetujui di halaman Persetujuan. */}
      <p className="mt-1 text-muted-foreground">
        {/* Awal kalimat; {" "} menyisipkan spasi eksplisit sebelum tautan. */}
        Agen tidak mengirim lamaran sebelum kamu menyetujuinya di{" "}
        {/* Tautan ke halaman Persetujuan; onNavigate menutup laci menu bila ada. */}
        <Link to="/approvals" onClick={onNavigate} className="font-semibold text-primary underline-offset-2 hover:underline">
          {/* Teks tautan. */}
          Persetujuan
        </Link>.
      </p>
      {/* Halaman Bantuan (cara kerja, glosarium, FAQ "kenapa belum terkirim") dari menu di semua layar. */}
      <Link to={HELP_NAV_ITEM.to} onClick={onNavigate} className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline-offset-2 hover:underline">
        {/* Tautan ke halaman Bantuan (cara kerja dan tanya jawab). */}
        {HELP_NAV_ITEM.label}: cara kerja dan tanya jawab
      </Link>
    </div>
  );
}

/**
 * Tab bar bawah untuk ponsel (tersembunyi di layar >= lg lewat `lg:hidden`).
 *
 * @param path pathname halaman aktif.
 * @returns <nav> tetap (`fixed bottom-0`) dengan satu <Link> per item MOBILE_TAB_ITEMS.
 *
 * Catatan layout: `grid-cols-5` mengasumsikan tepat lima item (sesuai MOBILE_TAB_ITEMS di navItems.ts); `pb-[max(0.5rem,env(safe-area-inset-bottom))]`
 * menambah jarak bawah supaya tidak tertutup indikator gestur (notch/home bar) di iPhone.
 * Kalau diubah: menambah item ke MOBILE_TAB_ITEMS tanpa mengubah `grid-cols-5` membuat tab turun ke baris kedua.
 */
function MobileTabBar({ path }: { path: string }) {
  // Tab bar bawah untuk HP: lima tujuan utama dari MOBILE_TAB_ITEMS.
  return (
    // Komponen nav (kelas Tailwind).
    <nav aria-label="Menu cepat" className="lg:hidden fixed bottom-0 inset-x-0 z-40 glass-strong border-t border-black/[8%] px-1 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {/* Grid lima kolom sama lebar. */}
      <div className="grid grid-cols-5 gap-1">
        {/* Satu tab per tujuan utama. */}
        {MOBILE_TAB_ITEMS.map((it) => {
          const active = isActivePath(path, it.to); // tab aktif bila alamat saat ini sama atau berada di bawahnya
          const Icon = ICONS[it.to]; // ikon tab dicari dari tabel ICONS menurut alamat
          // Tautan tab; tinggi minimal 56 px agar mudah disentuh.
          return (
            // Tautan router.
            <Link
              // key unik penanda elemen daftar untuk React.
              key={it.to}
              // Tujuan tautan: it.to.
              to={it.to}
              // Atribut aksesibilitas untuk pembaca layar.
              aria-current={active ? "page" : undefined}
              // Kelas tampilan (Tailwind CSS).
              className={`flex min-h-14 flex-col items-center justify-center rounded-lg py-1.5 ${active ? "text-primary font-semibold" : "text-muted-foreground"}`}
            >
              {/* Ikon tab. */}
              <Icon className="h-5 w-5" aria-hidden="true" />
              {/* Label tab. */}
              <span className="mt-0.5 text-xs leading-tight">{it.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

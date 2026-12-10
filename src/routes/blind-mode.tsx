/**
 * src/routes/blind-mode.tsx : halaman "Mode Anonim (pratinjau)" di URL /blind-mode.
 *
 * PERAN FILE
 * Halaman informasi satu layar yang menjelaskan fitur "Mode Anonim" (melihat CV tanpa identitas). Halaman ini
 * sengaja jujur: isinya hanya tiga kartu penjelasan bahwa fitur baru berupa pratinjau tampilan dan belum
 * memengaruhi draf atau lamaran yang dibuat agen. Tidak ada form, tidak ada panggilan ke database, dan tidak ada
 * state; yang ada hanya pemeriksaan login sebelum halaman tampil.
 *
 * ROUTING BERBASIS FILE
 * Nama file `blind-mode.tsx` otomatis menjadi URL `/blind-mode` (tanda hubung tetap tanda hubung; hanya titik yang
 * menjadi garis miring). Daftar rutenya ditulis otomatis oleh plugin TanStackRouterVite ke src/routeTree.gen.ts.
 * Analogi Laravel: Route::get('/blind-mode', ...) dengan middleware 'auth' yang menampilkan satu view Blade statis.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: tidak ada menu yang mengarah ke sini. src/lib/navItems.ts menyatakan Mode Anonim sengaja tidak
 * masuk menu karena hanya pratinjau (dijaga tests/bantuan.test.ts: "/blind-mode" tidak boleh ada di NAV_ITEMS atau
 * NAV_GROUPS). Halaman hanya bisa dibuka dengan mengetik URL-nya. Tipe NavItem["to"] di navItems.ts dan peta ikon
 * AppShell masih mencantumkan "/blind-mode", jadi rutenya sah di sisi TypeScript.
 * Memanggil: src/lib/supabase.ts (cek sesi), src/lib/appConfig.ts (isMockMode), src/components/app/AppShell.tsx
 * (kerangka halaman berlogin: sidebar, header), dan menaut ke /profile.
 *
 * DAFTAR ISI
 *   - Route         : objek rute (pemeriksaan login di beforeLoad, judul tab, komponen).
 *   - CARDS         : tiga kartu penjelasan (ikon, judul, deskripsi), konstanta `as const`.
 *   - BlindModePage : komponen yang menggambar halaman.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apakah Mode Anonim sudah menyembunyikan identitas di lamaran yang terkirim?
 *   J: Belum. Teks di halaman dan komentar lama di file ini menyatakan itu baru rencana. Kode lamaran (worker,
 *      backend, Edge Function) tidak membaca pengaturan anonim apa pun.
 *   T: Bagaimana halaman ini melindungi diri dari pengunjung yang belum login?
 *   J: Lewat `beforeLoad`: router menjalankannya sebelum komponen digambar. Bila Supabase tidak punya sesi, ia
 *      melempar `redirect({ to: "/login" })` dan pengunjung dialihkan. Ini setara middleware `auth` Laravel.
 *   T: Kenapa ada cek `isMockMode()` di `beforeLoad`?
 *   J: Mode tiruan (VITE_MOCK_MODE) dipakai untuk demo atau tes tanpa Supabase sungguhan. Di mode itu pemeriksaan
 *      sesi dilewati supaya halaman bisa dibuka tanpa akun.
 */

// createFileRoute = pembuat rute berbasis file. Link = tautan navigasi router (tanpa memuat ulang halaman).
// redirect = fungsi yang kalau di-`throw` membuat router berpindah ke halaman lain (dipakai di beforeLoad).
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
// supabase = klien supabase-js yang sudah dikonfigurasi (URL dan kunci publik proyek). Dipakai di sini hanya untuk
// membaca sesi login (`supabase.auth.getSession()`), bukan untuk query tabel.
import { supabase } from "@/lib/supabase";
// AppShell = kerangka halaman setelah login (sidebar desktop, tab bawah ponsel, header). Semua halaman berlogin
// dibungkus komponen ini.
import AppShell from "@/components/app/AppShell";
// isMockMode = saklar mode tiruan dari variabel lingkungan VITE_MOCK_MODE (lihat src/lib/appConfig.ts).
import { isMockMode } from "@/lib/appConfig";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen React. EyeOff/Eye/Database/Clock dipakai sebagai
// ikon lencana dan tiga kartu.
import { EyeOff, Eye, Database, Clock } from "lucide-react";

/**
 * Route : definisi rute /blind-mode.
 *
 * Opsi yang dipakai:
 *   - beforeLoad : fungsi async yang dijalankan router SEBELUM halaman digambar (mirip middleware di Laravel).
 *       1. Bila mode tiruan aktif, langsung selesai (halaman terbuka tanpa cek sesi).
 *       2. Bila tidak, ambil sesi dari Supabase. `const { data: { session } } = await ...` adalah destructuring
 *          bertingkat: ambil properti `data` dari hasil, lalu properti `session` dari `data`.
 *       3. Bila `session` kosong (belum login), `throw redirect({ to: "/login" })`. Perhatikan: berbeda dengan
 *          /dashboard, rute ini tidak membawa parameter `redirect` kembali, jadi setelah login pengguna tidak
 *          otomatis kembali ke /blind-mode.
 *   - head       : judul tab browser "Mode Anonim — Applify".
 *   - component  : BlindModePage.
 *
 * Efek samping: satu panggilan baca sesi ke Supabase Auth (membaca sesi dari penyimpanan lokal browser; tidak
 * mengubah data).
 *
 * Kalau diubah: menghapus baris `throw redirect(...)` membuat halaman ini terbuka untuk siapa pun tanpa login
 * (isinya tidak sensitif, tetapi AppShell mengharapkan pengguna yang login). Mengubah `to: "/login"` ke path lain
 * mengalihkan pengunjung ke tujuan itu.
 */
export const Route = createFileRoute("/blind-mode")({
  beforeLoad: async () => {
    if (isMockMode()) return;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login" });
  },
  head: () => ({ meta: [{ title: "Mode Anonim — Applify" }] }),
  component: BlindModePage,
});

/**
 * CARDS : tiga kartu penjelasan yang ditampilkan berderet di halaman.
 *
 * Bentuk tiap elemen: { icon, title, desc }. `icon` adalah komponen ikon lucide (bukan elemen JSX, jadi nanti
 * dirender sebagai <c.icon />). `as const` membuat TypeScript memperlakukan array dan isinya sebagai nilai
 * tetap (readonly) dengan tipe literal, sehingga tidak bisa diubah tidak sengaja.
 *
 * Catatan kejujuran: teks kartu pertama menyebut tombol "Mode Anonim" di pratinjau CV halaman Profil. Saat komentar
 * ini ditulis, pencarian kata anonim, samarkan, dan blind di src/routes/profile.tsx dan src/components/profile/ tidak
 * menemukan tombol itu (pratinjau CV di profile.tsx hanya punya tombol "Lihat/Sembunyikan pratinjau" untuk ponsel).
 * Jadi teks kartu itu mungkin sudah tidak cocok dengan kode Profil. Alasan pastinya tidak tercatat di kode;
 * kemungkinan tombolnya pernah ada lalu dihapus atau belum digabungkan ke cabang ini.
 *
 * Kalau diubah: menambah satu objek menambah satu kartu. Grid `md:grid-cols-3` di bawah dibuat untuk tiga kolom,
 * jadi kartu ke-4 akan turun ke baris baru.
 */
// Isi halaman ini sengaja hanya menyebut yang benar-benar ada di kode: tombol "Mode Anonim" di pratinjau CV pada
// halaman Profil menyamarkan tampilan saja (state lokal). Belum ada pengaturan tersimpan dan belum memengaruhi
// draf atau lamaran yang dibuat agen.
const CARDS = [
  { icon: Eye, title: "Pratinjau di layar", desc: "Di Profil Saya, tombol Mode Anonim menyamarkan nama dan sebagian riwayat di pratinjau CV. Kamu bisa melihat bagaimana CV terbaca tanpa identitas." },
  { icon: Database, title: "Datamu tidak berubah", desc: "Tombol itu hanya mengubah tampilan. Tidak ada pengaturan yang disimpan, dan draf lamaran yang dibuat agen belum memakainya." },
  { icon: Clock, title: "Segera hadir", desc: "Lamaran yang benar-benar menyembunyikan identitas belum tersedia. Fitur ini baru berupa rencana pengembangan." },
] as const;

/**
 * BlindModePage : komponen halaman /blind-mode.
 *
 * Parameter: tidak ada. Nilai kembali: elemen JSX. Efek samping: tidak ada (tanpa state dan tanpa hook).
 *
 * Susunan tampilan:
 *   1. AppShell membungkus semuanya (sidebar dan header dari kerangka aplikasi).
 *   2. Lencana "Mode Anonim (pratinjau)" dengan ikon EyeOff, lalu judul H1 dan paragraf pengantar.
 *   3. `<ul>` berisi tiga <li> hasil `CARDS.map(...)`. Setiap kartu memakai `key={c.title}` (kunci unik untuk React)
 *      dan animasi masuk bertahap lewat `style={{ animation: ... }}`: kartu ke-i mulai 0,15 + i x 0,1 detik, jadi
 *      kartu muncul berurutan (efek stagger). Tanda `${...}` di dalam backtick adalah template literal JS.
 *   4. Tombol tautan "Coba pratinjau di Profil Saya" ke /profile.
 * `<c.icon ... />` adalah cara JSX merender komponen yang disimpan di properti objek (huruf kecil `c.icon` boleh
 * karena ada titik, sehingga JSX menganggapnya komponen, bukan tag HTML).
 *
 * Kalau diubah: mengganti `to="/profile"` mengubah tujuan tombol. Menghapus `<AppShell>` membuat halaman tampil
 * tanpa sidebar dan header (hanya isi mentahnya).
 */
function BlindModePage() {
  return (
    <AppShell>
      <div className="max-w-3xl animate-fade-in-up">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#16150F] text-white px-3 py-1 text-xs font-bold">
          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> Mode Anonim (pratinjau)
        </span>
        <h1 className="mt-4 text-3xl md:text-4xl font-bold tracking-tight">Lihat CV-mu <span className="text-gradient-primary">tanpa identitas.</span></h1>
        <p className="mt-3 text-muted-foreground">
          Banyak orang ingin dinilai dari skill dan pencapaian lebih dulu. Mode Anonim membantumu membayangkan bagaimana CV terbaca bila nama dan latar belakang disembunyikan.
          Saat ini fitur ini baru berupa pratinjau.
        </p>
        <ul className="mt-8 grid gap-4 md:grid-cols-3">
          {CARDS.map((c, i) => (
            <li key={c.title} className="glass rounded-2xl p-5" style={{ animation: `fadeInUp 0.4s ease-out ${0.15 + i * 0.1}s both` }}>
              <c.icon className="h-6 w-6 text-violet" aria-hidden="true" />
              <h2 className="mt-3 font-semibold">{c.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{c.desc}</p>
            </li>
          ))}
        </ul>
        <Link
          to="/profile"
          className="mt-8 inline-flex min-h-11 items-center rounded-xl gradient-primary px-5 text-sm font-semibold text-white glow-primary"
        >
          Coba pratinjau di Profil Saya
        </Link>
      </div>
    </AppShell>
  );
}

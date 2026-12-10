/**
 * src/routes/index.tsx : halaman BERANDA / landing page Applify (URL: "/"). Halaman publik untuk pengunjung yang belum
 * login: memperkenalkan Applify, cara kerja, fitur, jalur pengiriman, harga, lalu mengajak pengunjung mendaftar atau
 * masuk. Halaman ini tidak membaca dan tidak menulis database; semua teks dan ilustrasinya tetap di dalam file ini.
 *
 * ROUTING BERBASIS FILE
 * Nama file `index.tsx` berarti "akar" folder src/routes, jadi URL-nya `/`. Pola yang sama berlaku untuk file lain:
 * `login.tsx` menjadi `/login`, `admin.waitinglist.tsx` menjadi `/admin/waitinglist` (titik di nama file menjadi garis
 * miring). Plugin `TanStackRouterVite` di vite.config.ts membaca folder src/routes lalu membuat src/routeTree.gen.ts.
 * Padanan Laravel: `Route::get('/', ...)` di routes/web.php, bedanya daftar rute tidak ditulis tangan. Rute ini tidak
 * punya `beforeLoad` (padanan middleware), jadi siapa pun boleh membukanya tanpa login.
 *
 * POSISI DI ALUR APPLIFY
 * Halaman pertama yang dilihat pengunjung baru, sebelum langkah Login dan seterusnya. Tombol "Daftar Gratis" dan "Masuk"
 * mengarah ke /login (dengan `?mode=daftar` untuk pendaftaran, dibaca `validateSearch` di src/routes/login.tsx).
 * Pengguna yang sudah login langsung dialihkan ke /dashboard. Tautan lain: /green-career, /terms, /privacy, /waitinglist
 * (paket Kampus dan footer), dan /subscription (paket Pro, hanya bila penagihan diaktifkan lewat `isBillingEnabled`).
 * Memakai: `useAuth` (src/contexts/AuthContext.tsx), `FREE_FEATURES`, `PRO_FEATURES`, `PLANNED_FEATURES`
 * (src/lib/planInfo.ts), `isBillingEnabled` (src/lib/appConfig.ts), `WaitinglistPopup` (src/components/WaitinglistPopup.tsx),
 * dan ikon dari lucide-react. Kelas khusus seperti `scroll-reveal`, `animate-marquee`, `glass-strong`, dan `mf-d1`
 * didefinisikan di src/styles.css; kelas lain adalah utilitas Tailwind CSS.
 * Tes yang membaca file ini sebagai teks: tests/landingHonesty.test.ts, tests/planInfo.test.ts, tests/skillRadar.test.ts,
 * tests/jobsPage.test.ts, tests/extensionFirstAts.test.ts, tests/linkedinImportWiring.test.ts, dan
 * tests/accessibility.test.ts (landing dikecualikan dari aturan ukuran teks minimal karena desain aslinya).
 * Karena itu teks klaim fitur, harga paket, dan bentuk prop `search` pada tautan daftar tidak boleh diubah sembarangan.
 *
 * ANALOGI LARAVEL
 * Satu file ini setara satu view Blade (`welcome.blade.php`) yang dipecah menjadi banyak `@include` (partial). Tiap
 * fungsi komponen di bawah (Navbar, Hero, Pricing, Footer, dan seterusnya) adalah satu partial; `Landing` adalah view
 * induk yang menyusunnya berurutan. Prop (`authLink`) setara variabel yang dikirim ke `@include('x', ['authLink' => ...])`.
 *
 * DAFTAR ISI
 *   - Route, ScrollReveal : definisi rute dan pembungkus animasi muncul saat di-scroll.
 *   - AgentMark, AgentMascot, platforms, platformMeta : logo, maskot, dan data nama situs lowongan.
 *   - Landing, Navbar, Hero : halaman induk, bilah atas, dan bagian pembuka.
 *   - HSvg, HIcons, SceneScraping, SceneWriting, SceneUploading, SceneTracking, AgentLivePanel : panel ilustrasi di hero.
 *   - PlatformMarquee, TruthBand, Manifesto, ProblemSolution : pita nama situs, tiga janji, manifesto, masalah dan solusi.
 *   - HiwUpload, HiwAgent, HiwApproval, HiwTracking, HowItWorks : empat langkah cara kerja dengan ilustrasi bergantian.
 *   - CapabilitiesBento, BentoCard, sdgs, ImpactPillars, PillarCard : kartu fitur dan bagian dampak (SDG).
 *   - GreenCareerSpotlight, SubmissionPaths, Pricing, BehindApplify, FinalCTA, Footer, MobileStickyBar : bagian bawah halaman.
 *   - StepIllo, RadarMini, pentagon : ilustrasi SVG kecil (StepIllo tidak dipakai di file ini).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa pengguna yang sudah login tidak melihat beranda?"
 *    Jawab: efek di `Landing` memanggil `navigate({ to: "/dashboard" })` begitu `user` ada dan `loading` selesai.
 * 2. "Apakah angka atau klaim di halaman ini diukur?"
 *    Jawab: tidak ada angka statistik. tests/landingHonesty.test.ts menjaga agar klaim yang tidak didukung kode tidak
 *    muncul, dan fitur yang belum jadi diberi label "Segera hadir" atau "Rencana, belum tersedia".
 * 3. "Mengapa halaman ini sepanjang itu dalam satu file?"
 *    Jawab: alasan pastinya tidak tercatat di kode; kemungkinan desain beranda diimpor utuh dari desain asli (tes
 *    accessibility menyebutnya "landing desain asli") sehingga tidak dipecah ke folder components.
 *
 * Komentar di file ini hanya penjelasan; tidak mengubah perilaku kode.
 */

// `createFileRoute`: fungsi pembuat rute berbasis file dari TanStack Router. `Link`: pengganti tag <a> untuk pindah
// halaman tanpa memuat ulang seluruh aplikasi (SPA), padanan `route()` + tag <a> di Blade. `useNavigate`: hook yang
// mengembalikan fungsi untuk pindah halaman lewat kode, padanan `redirect()->to(...)` di Laravel.
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
// Ikon SVG dari pustaka lucide-react. Tiap nama (Sparkles, Zap, Check, dan seterusnya) adalah komponen React kecil
// yang dipakai seperti tag HTML, mis. <Check className="h-4 w-4" />. Hanya ikon yang diimpor yang ikut dibundel.
import {
  // Ikon bintang, petir, otak, radar, panah, centang, dan robot.
  Sparkles, Zap, Brain, Radar, ArrowRight, Check, Bot,
  // Ikon masuk, daftar, cari, kirim, dan daun.
  LogIn, UserPlus, Search, Send, Leaf,
  // Ikon grafik, timbangan, bola dunia, lencana, tas kerja, dan topi wisuda.
  TrendingUp, Scale, Globe, BadgeCheck, Briefcase, GraduationCap,
// Semua ikon dari pustaka lucide-react.
} from "lucide-react";
// Hook React. `useEffect`: kode samping (timer, observer) yang jalan sesudah render. `useRef`: kotak penyimpan nilai
// atau elemen DOM yang bertahan antar render tanpa memicu render ulang. `useState`: nilai yang bila berubah
// menggambar ulang komponen. `type ReactNode`/`type SVGProps` hanya tipe TypeScript (hilang saat dibangun).
import { useEffect, useRef, useState, type ReactNode, type SVGProps } from "react";
// Daftar fitur per paket (Free, Pro, rencana). Sumber tunggal supaya halaman beranda, /subscription, dan tes memakai teks yang sama.
import { FREE_FEATURES, PLANNED_FEATURES, PRO_FEATURES } from "@/lib/planInfo";
// Saklar penagihan dari variabel env VITE_ENABLE_BILLING. Dipakai di Pricing untuk menyembunyikan tombol bayar selama uji coba.
import { isBillingEnabled } from "@/lib/appConfig";
// `useAuth`: hook konteks login (src/contexts/AuthContext.tsx) yang memberi `user`, `loading`, dan `signOut`.
import { useAuth } from "@/contexts/AuthContext";
// Popup ajakan daftar tunggu yang muncul beberapa saat setelah halaman dibuka (aturan tampilnya ada di komponennya sendiri).
import { WaitinglistPopup } from "@/components/WaitinglistPopup";

// `Route` wajib di-export dengan nama persis ini: generator rute mencari export `Route` di tiap file src/routes.
// `createFileRoute("/")` mengikat file ini ke URL "/". Objek konfigurasi hanya berisi `component`, tanpa
// `beforeLoad` (tanpa pengecekan login) dan tanpa `validateSearch` (tidak membaca parameter query).
export const Route = createFileRoute("/")({
  // Komponen yang digambar untuk alamat "/" (beranda).
  component: Landing,
});

/* ─────────────────────────  Motion helpers  ───────────────────────── */

/**
 * ScrollReveal : pembungkus yang memunculkan isinya dengan animasi saat bagian itu masuk layar ketika di-scroll.
 *
 * Params : `children` (isi yang dibungkus), `delay` (jeda animasi dalam milidetik, bawaan 0), `className` (kelas tambahan).
 * Return : sebuah <div> berkelas `scroll-reveal` yang awalnya transparan dan turun 40px (lihat src/styles.css baris 271).
 * Langkah: (1) simpan referensi ke <div> lewat `useRef`; (2) di `useEffect` pasang `IntersectionObserver`, yaitu API
 *   browser yang memberi tahu saat sebuah elemen terlihat di layar; (3) begitu terlihat, beri `transitionDelay`, tambahkan
 *   kelas `scroll-reveal-visible` (CSS lalu menganimasikan ke tampilan penuh), dan hentikan pengamatan; (4) saat komponen
 *   dilepas, `disconnect()` lagi lewat fungsi pembersih.
 * Edge case: bila elemen belum ada (`ref.current` kosong) efek berhenti. Animasi hanya jalan sekali per bagian (observer
 *   dilepas setelah pertama terlihat), jadi scroll naik-turun tidak mengulang animasi. Ada aturan di src/styles.css
 *   (media query prefers-reduced-motion) yang membuat bagian ini langsung tampil penuh bagi pengguna yang menonaktifkan animasi.
 * Efek samping: menambah kelas CSS dan gaya inline langsung ke elemen DOM (di luar kendali React).
 * Kalau diubah: threshold lebih besar membuat animasi baru mulai saat bagian lebih terlihat; menghapus `observer.disconnect()`
 *   di pembersih membuat observer bocor memori setelah halaman ditinggalkan; menghapus kelas `scroll-reveal` dari <div>
 *   membuat bagian tampil tanpa animasi.
 * Analogi: efek "AOS" atau "WOW.js" yang biasa dipasang di template Blade, di sini ditulis sendiri.
 */
function ScrollReveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
    // Referensi ke elemen <div> pembungkus. Generik `<HTMLDivElement>` adalah sintaks TypeScript: tipe elemen yang
    // ditunjuk. Nilai awal `null` karena elemen baru ada setelah render pertama.
  const ref = useRef<HTMLDivElement>(null);
    // Dependensi `[delay]` (baris penutup efek): efek dibuat ulang hanya bila `delay` berubah.
  useEffect(() => {
        // Ambil elemen DOM nyata dari ref.
    const el = ref.current;
    // Bila elemen belum ada, tidak ada yang diamati.
    if (!el) return;
        // `IntersectionObserver(callback, opsi)`: callback menerima daftar entri; di sini hanya dipakai entri pertama
        // (destructuring `([entry])`). `threshold: 0.1` berarti callback jalan saat 10% elemen sudah terlihat.
        // `rootMargin: "0px 0px -40px 0px"` memangkas 40px dari tepi bawah layar, jadi animasi baru mulai ketika
        // elemen sudah naik sedikit dari tepi bawah, bukan saat baru mengintip.
    const observer = new IntersectionObserver(
      // Fungsi ini dipanggil browser saat elemen masuk atau keluar layar.
      ([entry]) => {
                // `isIntersecting` bernilai true saat elemen masuk area pengamatan.
        if (entry.isIntersecting) {
          // Terapkan jeda animasi.
          el.style.transitionDelay = `${delay}ms`;
          // Tambahkan kelas CSS yang memunculkan elemen.
          el.classList.add("scroll-reveal-visible");
          // Cukup sekali: berhenti mengamati.
          observer.disconnect();
        }
      },
      // Dipicu bila 10 persen elemen terlihat.
      { threshold: 0.1, rootMargin: "0px 0px -40px 0px" }
    );
        // Mulai mengamati elemen ini.
    observer.observe(el);
        // Fungsi pembersih: React memanggilnya saat komponen dilepas atau efek dijalankan ulang.
    return () => observer.disconnect();
  // Dependensi [delay]. Pembersih di atas menghentikan pengamatan saat komponen dilepas.
  }, [delay]);

    // JSX di bawah: <div> pembungkus berkelas `scroll-reveal` (kelas dari src/styles.css) berisi `children` apa adanya.
  return (
    <div ref={ref} className={`scroll-reveal ${className}`}>
      {/* children = isi yang dibungkus, seperti slot di Blade. */}
      {children}
    </div>
  );
}

/* ─────────────────────────  Brand marks  ───────────────────────── */

/**
 * AgentMark : logo kecil Applify berupa kotak bulat berwarna hijau-lemon (#D2F801) dengan huruf "A" tebal.
 *
 * Params : `size` (sisi kotak dalam piksel, bawaan 32); ukuran huruf dihitung 60% dari `size`.
 * Return : sebuah <div> (bukan gambar), jadi tidak perlu berkas logo terpisah.
 * Dipakai di Navbar dan Footer. Kalau diubah: warna latar dan huruf ada di atribut `style`, bukan di kelas Tailwind.
 */
function AgentMark({ size = 32 }: { size?: number }) {
  return (
    // Kotak logo.
    // className: Kelas tata letak.
    // style: Ukuran logo mengikuti props size.
    <div
      className="grid place-items-center rounded-xl font-display font-extrabold"
      style={{ width: size, height: size, background: "#D2F801", color: "#16150F", fontSize: size * 0.6, lineHeight: 1 }}
    >
      {/* Huruf logo. */}
      A
    </div>
  );
}

/**
 * AgentMascot : maskot robot Applify digambar sebagai SVG inline (kepala kuning, mata, mulut, antena).
 *
 * Params : `className` (kelas ukuran, mis. "h-16 w-16 mx-auto").
 * Return : elemen <svg> dengan `viewBox="0 0 96 96"` supaya skalanya mengikuti kelas ukuran. `aria-hidden="true"` menyembunyikannya
 *   dari pembaca layar karena hanya dekorasi.
 * Dipakai di FinalCTA. Kalau diubah: koordinat angka di tiap <rect>/<circle> menentukan bentuk; mengubah satu angka saja
 *   menggeser satu bagian wajah.
 */
function AgentMascot({ className = "" }: { className?: string }) {
  return (
    // Gambar SVG hiasan.
    <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
      {/* SVG induk di atas diberi aria-hidden agar pembaca layar melewatinya (maskot hanya dekorasi). Antena: garis tegak dari kepala (y 15) ke atas (y 7); `strokeLinecap="round"` membulatkan ujung garis. */}
      <line x1="48" y1="15" x2="48" y2="7" stroke="#16150F" strokeWidth="3" strokeLinecap="round" />
      {/* Bola di ujung antena: lingkaran lime dengan garis tepi gelap. */}
      <circle cx="48" cy="5" r="4" fill="#D2F801" stroke="#16150F" strokeWidth="2" />
      {/* Kepala robot: persegi panjang bersudut membulat (rx 15), isi lime #D2F801, garis tepi #16150F setebal 3. */}
      <rect x="20" y="16" width="56" height="50" rx="15" fill="#D2F801" stroke="#16150F" strokeWidth="3" />
      {/* Telinga kiri: kotak kecil gelap. */}
      <rect x="14" y="34" width="6" height="15" rx="3" fill="#16150F" />
      {/* Telinga kanan. */}
      <rect x="76" y="34" width="6" height="15" rx="3" fill="#16150F" />
      {/* Mata kiri: kotak gelap bersudut membulat. */}
      <rect x="31" y="33" width="13" height="10" rx="3.5" fill="#16150F" />
      {/* Mata kanan. */}
      <rect x="52" y="33" width="13" height="10" rx="3.5" fill="#16150F" />
      {/* Kilau mata kiri: titik kecil lime di dalam mata agar terlihat hidup. */}
      <circle cx="35" cy="36.5" r="1.6" fill="#D2F801" />
      {/* Kilau mata kanan. */}
      <circle cx="56" cy="36.5" r="1.6" fill="#D2F801" />
      {/* Senyum: kurva Bezier kuadrat (perintah `Q`); `fill="none"` supaya hanya garisnya yang tampil. */}
      <path d="M35 51 Q48 61 61 51" stroke="#16150F" strokeWidth="3" fill="none" strokeLinecap="round" />
      {/* Leher: kotak gelap di bawah kepala. */}
      <rect x="41" y="66" width="14" height="8" rx="3" fill="#16150F" />
      {/* Badan: batang abu gelap (#4A4840) selebar 36. */}
      <rect x="30" y="74" width="36" height="6" rx="3" fill="#4A4840" />
    </svg>
  );
}

/* ─────────────────────────  Data  ───────────────────────── */

// Nama situs lowongan yang ditampilkan di pita berjalan PlatformMarquee. Ini hanya daftar teks tampilan; dukungan nyata
// tiap situs ada di kode backend dan worker, sedangkan cara pengirimannya dijelaskan di komponen SubmissionPaths.
const platforms = ["JobStreet", "Glints", "Kalibrr", "Dealls", "LinkedIn", "Greenhouse", "Lever", "Ashby", "SmartRecruiters", "Workable"];

// Tipe `Record<string, {...}>`: objek kamus dengan kunci teks (nama situs) dan nilai berupa warna teks, warna latar, dan emoji chip.
// Kunci harus sama persis dengan isi `platforms`; nama yang tidak ada di sini memakai warna cadangan di PlatformMarquee.
const platformMeta: Record<string, { color: string; bg: string; emoji: string }> = {
  // Tiap entri: `color` = warna teks nama, `bg` = warna latar lencana, `emoji` = penanda. Kunci harus persis sama dengan teks di `platforms`; kunci yang tidak ada memakai warna cadangan di PlatformMarquee (operator `??`).
  LinkedIn:          { color: "#FFFFFF", bg: "#0A66C2", emoji: "💼" },
  // JobStreet: latar merah.
  JobStreet:         { color: "#FFFFFF", bg: "#E8192C", emoji: "🔍" },
  // Glints: teks gelap di atas hijau terang agar kontras terbaca.
  Glints:            { color: "#16150F", bg: "#0BD461", emoji: "✨" },
  // Warna dan emoji untuk Kalibrr.
  Kalibrr:           { color: "#FFFFFF", bg: "#2563EB", emoji: "📋" },
  // Dealls.
  Dealls:            { color: "#FFFFFF", bg: "#6366F1", emoji: "🤝" },
  // Greenhouse: latar hijau tua.
  Greenhouse:        { color: "#FFFFFF", bg: "#2D8A57", emoji: "🌱" },
  // Lever.
  Lever:             { color: "#FFFFFF", bg: "#4A5568", emoji: "🔄" },
  // Ashby.
  Ashby:             { color: "#FFFFFF", bg: "#5B4BCE", emoji: "⚡" },
  // SmartRecruiters: latar biru.
  SmartRecruiters:   { color: "#FFFFFF", bg: "#1664A6", emoji: "🧩" },
  // Workable.
  Workable:          { color: "#FFFFFF", bg: "#1F6E5C", emoji: "🔧" },
};

/* ─────────────────────────  Page  ───────────────────────── */

/**
 * Landing : komponen halaman untuk URL "/", disambungkan ke rute lewat `component: Landing` di atas.
 *
 * Params : tidak ada (semua data dari hook).
 * Return : spinner "Memuat..." selagi status login belum diketahui; sesudah itu susunan seluruh bagian beranda.
 * Langkah: (1) baca `user` dan `loading` dari `useAuth`; (2) tentukan `authLink`: "/dashboard" bila sudah login,
 *   "/login" bila belum, lalu dioper ke bagian yang punya tombol ajakan; (3) efek mengalihkan pengguna yang sudah
 *   login ke /dashboard; (4) selama `loading` tampilkan spinner; (5) tampilkan bagian-bagian halaman berurutan dari atas.
 * Edge case: `useEffect` sengaja dipanggil SEBELUM `return` awal untuk spinner, karena aturan hook React melarang jumlah
 *   hook berbeda antar render. Pengguna yang sudah login kemungkinan hanya melihat beranda sekilas sebelum pindah
 *   (pengalihan terjadi di efek setelah render, jadi ada jeda singkat; durasinya tidak diukur).
 * Efek samping: pemanggilan `navigate` mengganti halaman. Tidak ada panggilan jaringan di sini selain yang dilakukan `useAuth`.
 * Kalau diubah: menghapus efek pengalihan membuat pengguna login tetap melihat beranda dengan tombol Dashboard dan Logout;
 *   mengubah urutan komponen di `return` mengubah urutan bagian di layar (anchor #tentang, #cara-kerja, #fitur, #dampak,
 *   #harga di Navbar bergantung pada id bagian yang bersangkutan).
 * Analogi: view induk Blade yang menyusun `@include` berurutan, ditambah middleware `redirectIfAuthenticated`
 *   (di Laravel namanya `RedirectIfAuthenticated`) tetapi dijalankan di browser setelah halaman terbuka, bukan di server.
 */
function Landing() {
    // Status login dari konteks: `user` (objek pengguna atau kosong) dan `loading` (true selagi sesi dicek).
  // Padanan Laravel: `Auth::user()` di Blade. Kalau diubah: bila `loading` tidak dibaca, beranda sempat tampil dengan tombol Masuk sebelum sesi selesai dibaca.
  const { user, loading } = useAuth();
    // Fungsi pindah halaman lewat kode.
  // Cara lain yang hasilnya sama: komponen `<Navigate to="/dashboard" />` (deklaratif), atau `redirect()` di `beforeLoad` rute supaya pengalihan terjadi sebelum halaman digambar. Rute "/" di atas tidak memakai `beforeLoad`, jadi pengalihan dilakukan di efek.
  const navigate = useNavigate();
    // Operator ternary `kondisi ? a : b`. Nilai ini dioper ke tombol ajakan: pengguna login dikirim ke dashboard, pengunjung ke login.
  // Cara lain yang hasilnya sama: `let authLink = "/login"; if (user) authLink = "/dashboard";`. Kalau diubah: menukar dua nilai ini mengirim pengunjung ke halaman yang menyuruh login lagi.
  const authLink = user ? "/dashboard" : "/login";

    // Efek pengalihan. Dependensi `[user, loading, navigate]` berarti efek diperiksa ulang tiap salah satunya berubah.
    // Syarat `user && !loading` mencegah pindah sebelum status login pasti.
  // Padanan Laravel: middleware `RedirectIfAuthenticated`, bedanya berjalan di browser sesudah halaman digambar. Kalau diubah: dependensi `[]` kosong membuat efek hanya jalan sekali saat pertama dipasang (saat itu `user` biasanya masih kosong), sehingga pengguna yang selesai dimuat tidak dialihkan.
  useEffect(() => {
    // Syarat ganda: pengguna ada DAN pemuatan sesi selesai. Kalau diubah: menghapus `!loading` membuat pengalihan jalan begitu `user` terisi, walau status pemuatan belum ditandai selesai.
    if (user && !loading) {
      // `to: "/dashboard"` bertipe aman: TanStack Router menolak path yang tidak terdaftar saat pemeriksaan tipe (tsc).
      navigate({ to: "/dashboard" });
    }
  // Dependensi [user, loading, navigate]: dijalankan saat status login selesai diketahui.
  // CATATAN SIDANG: pengguna yang sudah login sempat melihat beranda sebentar sebelum diarahkan ke /dashboard, karena useEffect baru jalan SESUDAH halaman digambar. Cara memperbaiki: alihkan di beforeLoad rute (berjalan sebelum halaman digambar, seperti middleware guest di Laravel), atau tampilkan layar memuat selama user sudah ada.
  // Kalau array dikosongkan, pemeriksaan hanya jalan saat sesi belum dimuat, sehingga pengalihan tidak pernah terjadi.
  }, [user, loading, navigate]);

    // Selama sesi masih dicek, tampilkan spinner agar beranda tidak sempat berkedip dengan tombol yang salah.
  if (loading) {
    // Selama `loading`, satu-satunya yang tampil adalah spinner di tengah layar: wadah `min-h-screen` dengan isi di tengah (flex, items-center, justify-center). Cara lain: ternary di `return` utama. Kalau diubah: tanpa blok ini beranda langsung tampil penuh lalu berkedip saat pengguna login dialihkan.
    return (
      // Layar memuat selama sesi diperiksa.
      <div className="min-h-screen flex items-center justify-center">
        {/* Spinner: lingkaran 2rem dengan `border-4` yang sisi atasnya transparan, ditambah `animate-spin` sehingga tampak berputar. */}
        <div className="animate-spin h-8 w-8 border-4 border-[#0A5BE0] border-t-transparent rounded-full" />
        {/* Teks pendamping "Memuat..." berwarna muted (abu). */}
        <span className="ml-3 text-muted-foreground">Memuat...</span>
      </div>
    );
  }

    // JSX di bawah: <div> induk dengan `overflow-x-hidden` (kemungkinan untuk mencegah geser horizontal; dugaan) berisi tiap
    // bagian halaman berurutan. `authLink` dioper hanya ke bagian yang punya tombol ajakan. `WaitinglistPopup` di akhir
    // adalah popup melayang, bukan bagian dari alur halaman.
  return (
    // Wadah seluruh beranda.
    <div className="min-h-screen overflow-x-hidden">
      {/* Navbar: bilah atas yang menempel di layar; `authLink` menentukan tujuan tombol Masuk dan Daftar. */}
      <Navbar authLink={authLink} />
      {/* Hero: judul utama, slogan, tombol ajakan, dan panel animasi ilustrasi. */}
      <Hero authLink={authLink} />
      {/* PlatformMarquee: pita nama platform yang bergeser terus. */}
      <PlatformMarquee />
      {/* TruthBand: pita gelap berisi tiga poin ringkas. */}
      <TruthBand />
      {/* Manifesto: bagian #tentang. */}
      <Manifesto />
      {/* ProblemSolution: perbandingan tanpa dan dengan Applify. */}
      <ProblemSolution />
      {/* HowItWorks: bagian #cara-kerja, empat langkah dengan ilustrasi. */}
      <HowItWorks />
      {/* CapabilitiesBento: bagian #fitur, kartu kemampuan gaya bento. */}
      <CapabilitiesBento />
      {/* ImpactPillars: bagian #dampak, pilar misi dan logo SDG. */}
      <ImpactPillars />
      {/* GreenCareerSpotlight: sorotan Green Career (terbuka untuk semua paket). */}
      <GreenCareerSpotlight authLink={authLink} />
      {/* SubmissionPaths: tiga jalur pengiriman lamaran. */}
      <SubmissionPaths />
      {/* Pricing: bagian #harga, kartu paket. */}
      <Pricing authLink={authLink} />
      {/* BehindApplify: bagian tentang tim pembuat. */}
      <BehindApplify />
      {/* FinalCTA: ajakan terakhir sebelum footer. */}
      <FinalCTA authLink={authLink} />
      {/* Footer: tautan produk, perusahaan, dan akses. */}
      <Footer />
      {/* MobileStickyBar: bilah tombol tetap di dasar layar, hanya di ponsel. */}
      <MobileStickyBar authLink={authLink} />
      {/* WaitinglistPopup: popup melayang (bukan bagian alur halaman); aturan kapan muncul ada di komponennya. */}
      <WaitinglistPopup />
    </div>
  );
}

/* ─────────────────────────  Navbar  ───────────────────────── */

/**
 * Navbar : bilah navigasi atas yang menempel (sticky) di puncak layar.
 *
 * Params : `authLink` ("/dashboard" atau "/login", dihitung di Landing).
 * Return : <header> berisi logo, lima tautan anchor (#tentang, #cara-kerja, #fitur, #dampak, #harga) yang hanya tampil
 *   di layar medium ke atas, serta tombol sesuai status login.
 * Cabang: pengguna login melihat tombol Logout (memanggil `signOut`) dan tautan Dashboard; pengunjung melihat "Masuk" dan "Daftar Gratis".
 * Edge case: pada `search={authLink === "/login" ? { mode: "daftar" } : undefined}`, parameter `?mode=daftar` hanya
 *   ditambahkan bila tujuannya /login; untuk /dashboard tidak ada parameter. Bentuk persis ekspresi ini dijaga tests/jobsPage.test.ts.
 * Kalau diubah: tautan anchor harus sama dengan atribut `id` di bagian tujuan, kalau tidak klik menu tidak menggulir ke mana pun.
 */
function Navbar({ authLink }: { authLink: string }) {
    // `signOut` dari konteks login; dipasang langsung ke `onClick` tombol Logout.
  // Navbar memanggil `useAuth` sendiri karena butuh `signOut` untuk tombol Logout. Tidak ada kueri ganda: konteks dibaca dari satu Provider. Padanan Laravel: `Auth::user()` di Blade dan form POST ke /logout.
  const { user, signOut } = useAuth();
  // Elemen akar `<header>`: `sticky top-0 z-40` menempel di atas layar saat scroll dan berada di atas konten lain; `glass-strong` memberi latar kaca kabur (src/styles.css baris 165).
  return (
    // Kepala halaman yang menempel di atas saat digulir.
    <header className="sticky top-0 z-40 glass-strong">
      {/* Wadah isi bilah: lebar maksimum 7xl (80rem), rata tengah, tinggi 4rem (h-16), logo di kiri dan tombol di kanan (justify-between). */}
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 md:px-8">
        {/* Logo: `Link` ke "/" (pindah halaman tanpa memuat ulang). `AgentMark` adalah kotak lime berhuruf A. */}
        <Link to="/" className="flex items-center gap-2.5">
          {/* Logo. */}
          <AgentMark size={32} />
          {/* Nama aplikasi. */}
          <span className="text-lg font-display font-extrabold tracking-tight">Applify</span>
        </Link>
        {/* Menu tengah: hanya tampil di layar md ke atas (`hidden md:flex`). Tautannya memakai anchor `#id` yang melompat ke bagian berid sama di halaman ini, bukan pindah rute. */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-muted-foreground">
          {/* #tentang menuju bagian Manifesto. */}
          <a href="#tentang" className="hover:text-foreground transition">Tentang</a>
          {/* #cara-kerja menuju HowItWorks. */}
          <a href="#cara-kerja" className="hover:text-foreground transition">Cara Kerja</a>
          {/* #fitur menuju CapabilitiesBento. */}
          <a href="#fitur" className="hover:text-foreground transition">Fitur</a>
          {/* #dampak menuju ImpactPillars. */}
          <a href="#dampak" className="hover:text-foreground transition">Dampak</a>
          {/* #harga menuju Pricing. */}
          <a href="#harga" className="hover:text-foreground transition">Harga</a>
        </nav>
        {/* Kelompok tombol di kanan bilah. */}
        <div className="flex items-center gap-2">
          {/* Percabangan tampilan: pengguna login melihat Logout dan Dashboard, pengunjung melihat Masuk dan Daftar Gratis. Cara lain yang hasilnya sama: dua blok terpisah `{user && (...)}` dan `{!user && (...)}`. Kalau diubah: menukar cabang menampilkan tombol yang salah untuk tiap keadaan. */}
          {user ? (
            // Sudah login: tombol keluar dan menuju dashboard.
            <>
              {/* Tombol Logout: `onClick={signOut}` memanggil fungsi dari `useAuth`. Hanya tampil di desktop (`hidden md:inline-flex`); di ponsel bilah ini tidak punya tombol Logout. */}
              <button onClick={signOut} className="hidden md:inline-flex min-h-11 items-center rounded-lg border-2 border-[color:var(--border)] bg-black/[3%] px-4 text-sm font-medium hover:bg-black/[6%] transition">
                {/* Teks tombol keluar. */}
                Logout
              </button>
              {/* Tautan ke /dashboard untuk pengguna yang sudah login. */}
              <Link to="/dashboard" className="inline-flex min-h-11 items-center rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white hover:opacity-90 transition">
                {/* Teks tautan. */}
                Dashboard
              </Link>
            </>
          ) : (
            // Belum login: tombol masuk dan daftar.
            <>
              {/* Tombol Masuk: `to={authLink}`; di cabang ini `user` kosong, jadi nilainya "/login". */}
              <Link to={authLink} className="hidden md:inline-flex min-h-11 items-center gap-1.5 px-3 text-sm font-medium text-muted-foreground hover:text-foreground">
                {/* Ikon dan teks Masuk. */}
                <LogIn className="h-3.5 w-3.5" /> Masuk
              </Link>
              {/* Tombol Daftar Gratis: `search` mengisi parameter query `?mode=daftar` hanya bila tujuannya /login, supaya halaman login langsung membuka tab daftar. Bila tujuan bukan /login, `search` bernilai undefined (tanpa parameter). */}
              {/* to: Tujuan dihitung dari status login. */}
              {/* search: Untuk pengunjung, buka formulir dalam mode daftar. */}
              {/* className: Kelas tampilan. */}
              <Link
                to={authLink}
                search={authLink === "/login" ? { mode: "daftar" } : undefined}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#16150F] px-4 text-sm font-semibold text-[#F4F1E8] hover:bg-black transition"
              >
                {/* Ikon dan teks daftar. */}
                <UserPlus className="h-3.5 w-3.5" /> Daftar Gratis
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

/* ─────────────────────────  Hero  ───────────────────────── */

/**
 * Hero : bagian pembuka halaman: judul besar, penjelasan singkat, tombol ajakan, dan panel ilustrasi di sebelah kanan.
 *
 * Params : `authLink` (tujuan tombol ajakan utama).
 * Return : <section> dua kolom (teks di kiri, `AgentLivePanel` di kanan) pada layar lebar, bertumpuk pada layar kecil.
 * Teks penting: kalimat bahwa tidak ada lamaran yang dikirim sebelum pengguna menekan Setujui di halaman Persetujuan.
 *   Kalimat ini sesuai perilaku sistem (persetujuan manusia di /approvals) dan dijaga tests/landingHonesty.test.ts.
 * Kalau diubah: jangan menambahkan janji seperti pengiriman otomatis tanpa persetujuan; tes landing akan gagal dan
 *   isinya tidak sesuai kode.
 */
function Hero({ authLink }: { authLink: string }) {
  return (
    // Bagian pembuka (hero).
    <section className="relative grid-bg">
      {/* Grid dua kolom di layar besar (lg): kolom teks 1.05fr di kiri dan panel animasi 0.95fr di kanan. Di ponsel kolomnya bertumpuk satu. */}
      <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-16 md:py-24 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 md:px-8">
        {/* Kolom kiri: isi diratakan vertikal di tengah dan masuk dengan animasi `animate-fade-up` (src/styles.css baris 67). */}
        <div className="flex flex-col justify-center animate-fade-up">
          {/* Lencana lime di atas judul. */}
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-[#D2F801] px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#16150F]">
            {/* Lencana kecil di atas judul. */}
            <Sparkles className="h-3.5 w-3.5" /> Asisten AI untuk menyiapkan lamaran
          </span>
          {/* Judul utama (H1): satu per halaman, penting untuk aksesibilitas dan SEO. `<br />` memecah baris. */}
          <h1 className="mt-6 font-display text-[2.6rem] font-extrabold leading-[0.98] tracking-tight md:text-6xl lg:text-[4.5rem]">
            {/* Baris pertama judul. */}
            Asisten AI untuk<br />
            {/* Kata yang digarisbawahi. */}
            menyiapkan <span className="relative inline-block">Lamaran Kerja
              {/* Garis lengkung hiasan. */}
              <svg className="absolute -bottom-2 left-0 w-full" height="10" viewBox="0 0 300 10" preserveAspectRatio="none" aria-hidden="true">
                {/* Bentuk garisnya. */}
                <path d="M2 7 Q150 1 298 6" stroke="#D2F801" strokeWidth="6" fill="none" strokeLinecap="round" />
              </svg>
            {/* Akhir judul. */}
            </span><br />untukmu.
          </h1>
          {/* Paragraf pengantar; kalimat bahwa tidak ada lamaran terkirim sebelum persetujuan dijaga oleh tes tests/landingHonesty.test.ts. */}
          <p className="mt-7 max-w-xl text-base md:text-lg text-muted-foreground leading-relaxed">
            {/* Paragraf utama: menegaskan tidak ada kiriman tanpa persetujuan. */}
            Applify membantu mencari lowongan dan menyiapkan draf lamaran. Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui di halaman Persetujuan. Cara pengiriman bergantung pada situs lowongan.
          </p>
          {/* Slogan berbahasa Inggris. */}
          <div className="mt-4 font-display text-lg font-semibold text-[#16150F]">
            {/* Slogan. */}
            Apply Smarter. <span className="text-[#0A5BE0]">Fairer.</span> Together.
          </div>
          {/* Terjemahan slogan dalam bahasa Indonesia. */}
          <p className="mt-1 text-xs text-muted-foreground">
            {/* Terjemahan slogan. */}
            Melamar lebih cerdas, adil, dan tetap dalam kendalimu.
          </p>
          {/* Baris tombol: Daftar Gratis (utama) dan Lihat Cara Kerja (anchor ke #cara-kerja). */}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {/* Tombol utama: pola `search` sama seperti di Navbar. */}
            {/* to: Tujuan tombol utama. */}
            {/* search: Mode daftar untuk pengunjung. */}
            {/* className: Kelas tampilan. */}
            <Link
              to={authLink}
              search={authLink === "/login" ? { mode: "daftar" } : undefined}
              className="inline-flex h-12 items-center rounded-xl bg-[#16150F] px-6 text-sm font-semibold text-[#F4F1E8] hover:bg-black transition"
            >
              {/* Teks tombol. */}
              Daftar Gratis <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
            {/* Anchor ke bagian HowItWorks. */}
            <a href="#cara-kerja" className="inline-flex h-12 items-center rounded-xl border-2 border-[color:var(--border)] bg-white px-6 text-sm font-semibold hover:bg-black/[3%] transition">
              {/* Tautan gulir ke bagian cara kerja. */}
              Lihat Cara Kerja →
            </a>
          </div>
          {/* Garis jaminan kecil dengan ikon centang. */}
          <div className="mt-9 flex items-center gap-2 text-sm text-muted-foreground">
            {/* Ikon centang dekoratif (`aria-hidden`), maknanya sudah ada di teks sebelahnya. */}
            <Check className="h-4 w-4 text-[#1C9656]" aria-hidden="true" />
            {/* Penegasan peran pengguna. */}
            Kamu meninjau dan menyetujui lamaran sebelum dikirim.
          </div>
        </div>

        {/* Kolom kanan: panel animasi AgentLivePanel (ilustrasi, bukan aktivitas nyata). */}
        <div className="relative">
          {/* Panel ilustrasi animasi di kanan. */}
          <AgentLivePanel />
        </div>
      </div>
    </section>
  );
}

// Tipe `SVGProps<SVGSVGElement>` = semua atribut yang sah untuk tag <svg>; dipakai sebagai tipe prop ikon di HIcons.
// HIcons : kumpulan ikon SVG buatan sendiri (Bot, Search, PenTool, UploadCloud, CheckCircle, MessageSquare, Briefcase,
// Sparkles, FileUp, Check, Mail, Radar) yang dipakai ilustrasi di hero dan cara kerja. Tiap ikon adalah fungsi yang
// menerima prop SVG (`p`) lalu meneruskannya ke <svg>, sehingga pemanggil bebas mengatur `className`.
/* Ilustrasi alur kerja Applify. Ini contoh tampilan, bukan aktivitas langsung. */
type HSvg = SVGProps<SVGSVGElement>;
// Objek berisi fungsi-komponen ikon SVG inline, dipakai sebagai `<HIcons.Bot />`. Tiap fungsi menerima props SVG (`p`) dan menyebarkannya ke `<svg>` lewat `{...p}`, jadi `className` dari pemanggil ikut terpasang. Alasan ikon ditulis sendiri dan bukan dari lucide tidak tercatat di kode (dugaan: ukuran dan garis diseragamkan untuk ilustrasi). Entri MessageSquare dan Mail tidak dipakai di file ini.
const HIcons = {
  // Bot: kepala robot (24px, dipakai untuk ikon agen).
  Bot: (p: HSvg) => (
    // Komponen ikon SVG kecil buatan sendiri; baris-baris berikutnya masing-masing satu ikon. {...p} meneruskan semua props (misalnya className).
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 8V4H8" /><rect width="16" height="12" x="4" y="8" rx="2" /><path d="M2 14h2" /><path d="M20 14h2" /><path d="M15 13v2" /><path d="M9 13v2" /></svg>
  ),
  // Search: kaca pembesar.
  Search: (p: HSvg) => (
    // Ikon kedua.
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
  ),
  // PenTool: pena.
  PenTool: (p: HSvg) => (
    // Ikon ketiga.
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="m12 19 7-7 3 3-7 7-3-3z" /><path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /><path d="m2 2 7.586 7.586" /><circle cx="11" cy="11" r="2" /></svg>
  ),
  // UploadCloud: awan dengan panah unggah.
  UploadCloud: (p: HSvg) => (
    // Ikon keempat.
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" /><path d="M12 12v9" /><path d="m16 16-4-4-4 4" /></svg>
  ),
  // CheckCircle: lingkaran berisi centang.
  CheckCircle: (p: HSvg) => (
    // Ikon kelima.
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><path d="m9 11 3 3L22 4" /></svg>
  ),
  // MessageSquare: balon pesan (tidak dipakai di file ini).
  MessageSquare: (p: HSvg) => (
    // Ikon keenam.
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
  ),
  // Briefcase: tas kerja.
  Briefcase: (p: HSvg) => (
    // Ikon ketujuh.
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><rect width="20" height="14" x="2" y="7" rx="2" ry="2" /><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" /></svg>
  ),
  // Sparkles: kilau.
  Sparkles: (p: HSvg) => (
    // Ikon kedelapan.
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" /></svg>
  ),
  // FileUp: berkas dengan panah naik.
  FileUp: (p: HSvg) => (
    // Ikon kesembilan.
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M12 12v6" /><path d="m15 15-3-3-3 3" /></svg>
  ),
  // Check: centang polos.
  Check: (p: HSvg) => (
    // Ikon kesepuluh (garis lebih tebal).
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" {...p}><polyline points="20 6 9 17 4 12" /></svg>
  ),
  // Mail: amplop 20px (tidak dipakai di file ini).
  Mail: (p: HSvg) => (
    // Ikon kesebelas (ukuran 20).
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></svg>
  ),
  // Radar: ikon radar 20px.
  Radar: (p: HSvg) => (
    // Ikon kedua belas.
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M19.07 4.93A10 10 0 0 0 6.99 3.34" /><path d="M4 6h.01" /><path d="M2.29 9.62A10 10 0 1 0 21.31 8.35" /><path d="M16.24 7.76A6 6 0 1 0 8.23 16.67" /><path d="M12 18h.01" /><path d="M17.99 11.66A6 6 0 0 1 15.77 16.67" /><circle cx="12" cy="12" r="2" /></svg>
  ),
};

// Adegan 1 panel hero: ilustrasi dengan teks "Mencari lowongan". Isinya teks dan bentuk tetap (animasi CSS), bukan hasil pencarian nyata.
function SceneScraping() {
  // Adegan 1 panel animasi (Cari lowongan): kartu halaman lowongan tiruan, kaca pembesar yang bergerak (`animate-magnifyMove`, src/styles.css baris 295), dan kata yang disorot bergantian (`animate-popWord1..3`, baris 296-298). Seluruhnya ilustrasi CSS, tidak ada data nyata.
  return (
    // Adegan 1: ilustrasi pencarian, hanya hiasan.
    <div className="absolute inset-0 w-full h-full p-6 flex flex-col justify-center items-center">
      {/* Baris judul adegan: label di kiri, lencana status di kanan. */}
      <div className="flex justify-between items-center w-full mb-4 opacity-80">
        {/* Label kecil kapital berwarna abu. */}
        <span className="font-sans text-xs font-bold text-neutral-500 uppercase tracking-wider">Mencari lowongan</span>
        {/* Lencana "Sedang mencari" yang berdenyut (`animate-pulseGlow`, src/styles.css baris 299). */}
        <span className="font-display text-xs font-bold text-brand-lime flex items-center gap-1 animate-pulseGlow">
          {/* Judul adegan. */}
          <HIcons.Search /> Sedang mencari
        </span>
      </div>
      {/* Kartu lowongan tiruan: putih, bergaris tipis, lebar maksimum 200px; `relative` agar kaca pembesar yang `absolute` diposisikan terhadap kartu ini. */}
      <div className="relative w-full max-w-[200px] bg-white border border-neutral-200 rounded-lg shadow-sm p-4 text-left overflow-hidden">
        {/* Batang judul abu sebagai pengganti teks. */}
        <div className="w-3/4 h-2.5 bg-neutral-200 rounded mb-4" />
        {/* Tiga baris teks tiruan dengan jarak `space-y-3.5`. */}
        <div className="space-y-3.5">
          {/* Baris tiruan 1: titik kecil dan batang pengganti teks. */}
          <div className="flex items-center gap-2">
            {/* Titik hiasan. */}
            <div className="w-1.5 h-1.5 rounded-full bg-neutral-300 flex-shrink-0" />
            {/* Batang abu-abu tiruan baris teks. */}
            <div className="h-2 bg-neutral-100 rounded w-full flex items-center relative">
              {/* Sorotan kata kunci: kotak abu yang muncul dari kiri (`animate-popWord1`, `origin-left`). */}
              <div className="absolute left-[20%] w-[35%] h-2.5 bg-neutral-200 rounded animate-popWord1 shadow-sm origin-left" />
            </div>
          </div>
          {/* Baris tiruan 2. */}
          <div className="flex items-center gap-2">
            {/* Titik. */}
            <div className="w-1.5 h-1.5 rounded-full bg-neutral-300 flex-shrink-0" />
            {/* Batang. */}
            <div className="h-2 bg-neutral-100 rounded w-[90%] flex items-center relative">
              {/* Sorotan kata kunci baris 2 (`animate-popWord2`, jeda berbeda agar tidak serempak). */}
              <div className="absolute left-[30%] w-[45%] h-2.5 bg-neutral-200 rounded animate-popWord2 shadow-sm origin-left" />
            </div>
          </div>
          {/* Baris tiruan 3. */}
          <div className="flex items-center gap-2">
            {/* Titik. */}
            <div className="w-1.5 h-1.5 rounded-full bg-neutral-300 flex-shrink-0" />
            {/* Batang. */}
            <div className="h-2 bg-neutral-100 rounded w-[75%] flex items-center relative">
              {/* Sorotan kata kunci baris 3 (`animate-popWord3`). */}
              <div className="absolute left-[10%] w-[50%] h-2.5 bg-neutral-200 rounded animate-popWord3 shadow-sm origin-left" />
            </div>
          </div>
        </div>
        {/* Kaca pembesar: lingkaran bergaris lime, latar kaca kabur, bayangan lime, bergerak lewat `animate-magnifyMove`; `pointer-events-none` agar tidak menghalangi klik. */}
        <div className="absolute top-9 left-3 w-10 h-10 border-2 border-brand-lime bg-lime-50/20 backdrop-blur-[2px] rounded-full shadow-[0_0_15px_rgba(163,230,53,0.5)] animate-magnifyMove flex items-center justify-center pointer-events-none z-10">
          {/* Titik tengah lensa. */}
          <div className="w-1 h-1 bg-brand-lime rounded-full shadow-sm" />
          {/* Garis silang vertikal tipis di dalam lensa. */}
          <div className="absolute top-2 bottom-2 w-[1px] bg-brand-lime/40" />
          {/* Garis silang horizontal tipis di dalam lensa. */}
          <div className="absolute left-2 right-2 h-[1px] bg-brand-lime/40" />
          {/* Gagang kaca pembesar: batang kecil yang dimiringkan 45 derajat (`rotate-45`) di sudut kanan bawah lensa. */}
          <div className="absolute -bottom-2 -right-2 w-3.5 h-1.5 bg-neutral-700 rotate-45 rounded-sm" />
        </div>
      </div>
    </div>
  );
}

// Adegan 2 panel hero: ilustrasi dengan teks "Menyiapkan draf lamaran" dan "Draf lamaran". Contoh tampilan tetap, tidak memanggil AI.
function SceneWriting() {
  // Adegan 2 (Siapkan draf): surat lamaran tiruan yang seolah diketik baris demi baris (`animate-typeLine`, src/styles.css baris 307) dengan potongan berwarna yang muncul (`animate-popIn`, baris 306). `animationDelay` inline mengatur urutan munculnya.
  return (
    // Adegan 2: ilustrasi penulisan draf. Semua batang di dalamnya hanya animasi, bukan data.
    <div className="absolute inset-0 w-full h-full p-6 flex flex-col justify-center items-center">
      {/* Baris judul adegan. */}
      <div className="flex justify-between items-center w-full mb-4 opacity-80">
        {/* Label adegan. */}
        <span className="font-sans text-xs font-bold text-neutral-500 uppercase tracking-wider">Menyiapkan draf lamaran</span>
        {/* Lencana "Draf untuk ditinjau": menegaskan hasilnya draf, bukan lamaran terkirim. */}
        <span className="font-display text-xs font-bold text-neutral-800 flex items-center gap-1">
          {/* Judul adegan. */}
          <HIcons.PenTool /> Draf untuk ditinjau
        </span>
      </div>
      {/* Kertas dokumen: tinggi tetap 225px, lebar maksimum 200px. */}
      <div className="w-full max-w-[200px] h-[225px] bg-white border border-neutral-200 rounded-lg shadow-sm p-4 flex flex-col relative overflow-hidden">
        {/* Pojok kanan atas kertas. */}
        <div className="absolute top-3 right-3">
          {/* Ikon kilau berdenyut di pojok kertas. */}
          <HIcons.Sparkles className="w-3.5 h-3.5 text-brand-lime animate-pulseGlow" />
        </div>
        {/* Kepala surat: avatar bulat dan dua baris nama. */}
        <div className="flex gap-2 mb-3 items-center">
          {/* Avatar pengganti: awalnya transparan (`opacity-0`), muncul oleh `animate-popIn` tanpa jeda. */}
          <div className="w-7 h-7 rounded-full bg-neutral-200 opacity-0 animate-popIn" style={{ animationDelay: "0s" }} />
          {/* Dua batang nama; lebar mulai 0 lalu memanjang (`animate-typeLine`) dengan jeda berbeda-beda. */}
          <div className="space-y-1.5 flex-grow">
            {/* Batang tiruan judul surat. */}
            <div className="w-[80%]"><div className="h-2 bg-neutral-800 rounded w-0 animate-typeLine" style={{ animationDelay: "0.1s" }} /></div>
            {/* Batang tiruan subjudul. */}
            <div className="w-[50%]"><div className="h-1.5 bg-neutral-300 rounded w-0 animate-typeLine" style={{ animationDelay: "0.2s" }} /></div>
          </div>
        </div>
        {/* Garis pemisah tipis di bawah kepala surat. */}
        <div className="w-full h-px bg-neutral-100 mb-3 opacity-0 animate-popIn" style={{ animationDelay: "0.3s" }} />
        {/* Isi surat: dua kelompok baris. */}
        <div className="flex flex-col gap-2.5">
          {/* Kelompok 1: baris isi dengan satu potongan lime di tengahnya (penanda visual saja). */}
          <div className="space-y-1.5">
            {/* Baris tiruan. */}
            <div className="flex items-center gap-1 w-full">
              {/* Batang. */}
              <div className="w-[40%]"><div className="h-1.5 bg-neutral-700 rounded w-0 animate-typeLine" style={{ animationDelay: "0.4s" }} /></div>
              {/* Potongan lime masuk setelah 0.6 detik (`animationDelay`). */}
              <div className="w-[25%] h-1.5 bg-brand-lime rounded opacity-0 animate-popIn shadow-[0_0_5px_rgba(163,230,53,0.5)]" style={{ animationDelay: "0.6s" }} />
              {/* Batang. */}
              <div className="w-[30%]"><div className="h-1.5 bg-neutral-700 rounded w-0 animate-typeLine" style={{ animationDelay: "0.7s" }} /></div>
            </div>
            {/* Batang. */}
            <div className="w-[85%]"><div className="h-1.5 bg-neutral-700 rounded w-0 animate-typeLine" style={{ animationDelay: "0.9s" }} /></div>
          </div>
          {/* Kelompok 2: baris bergaris kiri (`border-l-2`) menyerupai butir daftar. */}
          <div className="space-y-2 pl-2 border-l-2 border-neutral-100 mt-1">
            {/* Baris tiruan. */}
            <div className="flex items-center gap-1 w-full">
              {/* Potongan teal. */}
              <div className="w-[20%] h-1.5 bg-teal-400 rounded opacity-0 animate-popIn shadow-[0_0_5px_rgba(45,212,191,0.5)]" style={{ animationDelay: "1.1s" }} />
              {/* Batang. */}
              <div className="w-[40%]"><div className="h-1.5 bg-neutral-700 rounded w-0 animate-typeLine" style={{ animationDelay: "1.2s" }} /></div>
              {/* Potongan indigo. */}
              <div className="w-[15%] h-1.5 bg-indigo-400 rounded opacity-0 animate-popIn shadow-[0_0_5px_rgba(129,140,248,0.5)]" style={{ animationDelay: "1.4s" }} />
            </div>
            {/* Baris dengan kata disorot. */}
            <div className="flex items-center gap-1 w-full">
              {/* Sorotan hijau kebiruan. */}
              <div className="w-[25%] h-1.5 bg-teal-400 rounded opacity-0 animate-popIn shadow-[0_0_5px_rgba(45,212,191,0.5)]" style={{ animationDelay: "1.6s" }} />
              {/* Batang. */}
              <div className="w-[30%]"><div className="h-1.5 bg-neutral-700 rounded w-0 animate-typeLine" style={{ animationDelay: "1.7s" }} /></div>
              {/* Sorotan hijau muda. */}
              <div className="w-[25%] h-1.5 bg-brand-lime rounded opacity-0 animate-popIn" style={{ animationDelay: "1.9s" }} />
            </div>
          </div>
          {/* Deretan tiga label kecil (lime, teal, indigo) yang muncul paling akhir, seperti tag skill. */}
          <div className="flex gap-1.5 mt-1.5">
            {/* Label tiruan 1. */}
            <div className="h-4 w-10 bg-lime-100 border border-lime-400 rounded opacity-0 animate-popIn" style={{ animationDelay: "2.1s" }} />
            {/* Label tiruan 2. */}
            <div className="h-4 w-12 bg-teal-100 border border-teal-400 rounded opacity-0 animate-popIn" style={{ animationDelay: "2.2s" }} />
            {/* Label tiruan 3. */}
            <div className="h-4 w-14 bg-indigo-100 border border-indigo-400 rounded opacity-0 animate-popIn" style={{ animationDelay: "2.3s" }} />
          </div>
        </div>
        {/* Pita gelap di bawah kertas berisi "Draf lamaran" dan ikon centang; ditengahkan dengan `left-1/2` dan `-translate-x-1/2`. */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap bg-neutral-900 px-3 py-1.5 rounded-full flex items-center gap-1 shadow-lg opacity-0 animate-popIn z-20" style={{ animationDelay: "2.6s" }}>
          {/* Ikon centang. */}
          <HIcons.CheckCircle className="w-3.5 h-3.5 text-brand-lime" />
          {/* Teks "Draf lamaran". */}
          <span className="font-sans text-[10px] font-bold text-white tracking-wide uppercase">Draf lamaran</span>
        </div>
      </div>
    </div>
  );
}

// Adegan 3 panel hero: teks yang terlihat "Menunggu persetujuan" dan "Belum dikirim". Nama fungsinya (SceneUploading)
// tidak persis sama dengan isi teksnya. Tidak terhubung ke data /approvals.
// CATATAN SIDANG: nama fungsi tidak cocok dengan isinya. "Uploading" padahal yang digambar adalah keadaan menunggu persetujuan dan belum dikirim. Cara memperbaiki: ganti nama menjadi SceneWaitingApproval.
function SceneUploading() {
  // Adegan 3: jendela peramban tiruan dengan ikon unggah dan bilah kemajuan berlabel "Menunggu persetujuan" dan "Belum dikirim". Tidak ada yang diunggah; teks di bilah menegaskan belum ada yang terkirim.
  return (
    // Adegan 3: ilustrasi jendela browser yang menunggu persetujuan.
    <div className="absolute inset-0 w-full h-full p-6 flex flex-col justify-center items-center">
      {/* Jendela peramban tiruan: kartu putih bergaris. */}
      <div className="w-full bg-white rounded-xl border border-neutral-200 shadow-sm overflow-hidden flex flex-col">
        {/* Bilah judul jendela: tiga titik merah, kuning, hijau seperti tombol jendela macOS, ditambah kolom alamat tiruan. */}
        <div className="h-6 bg-neutral-100 border-b border-neutral-200 flex items-center px-2 gap-1.5">
          {/* Tombol jendela merah. */}
          <div className="w-2 h-2 rounded-full bg-red-400" />
          {/* Kuning. */}
          <div className="w-2 h-2 rounded-full bg-yellow-400" />
          {/* Hijau. */}
          <div className="w-2 h-2 rounded-full bg-green-400" />
          {/* Kolom alamat tiruan. */}
          <div className="ml-2 h-3 bg-white w-1/2 rounded border border-neutral-200" />
        </div>
        {/* Badan jendela: tinggi tetap `h-32`, `relative` untuk dokumen yang terbang. */}
        <div className="p-4 flex flex-col items-center justify-center relative h-32">
          {/* Kotak ikon awan unggah di tengah. */}
          <div className="w-12 h-12 bg-neutral-50 rounded-xl border border-neutral-100 flex items-center justify-center mb-3">
            {/* Ikon unggah. */}
            <HIcons.UploadCloud className="w-6 h-6 text-neutral-400" />
          </div>
          {/* Dokumen kecil yang melayang naik (`animate-flyUp`, src/styles.css baris 300) menuju ikon awan. */}
          <div className="absolute top-6 w-8 h-10 bg-white border border-brand-lime rounded shadow-sm animate-flyUp flex flex-col p-1 gap-0.5">
            {/* Latar batang kemajuan. */}
            <div className="h-1 bg-neutral-200 w-full rounded" />
            {/* Isi batang kemajuan. */}
            <div className="h-1 bg-brand-lime w-3/4 rounded" />
          </div>
          {/* Bilah kemajuan dengan dua label: kiri "Menunggu persetujuan", kanan "Belum dikirim". */}
          <div className="w-full max-w-[150px] space-y-1">
            {/* Baris keterangan. */}
            <div className="flex justify-between text-[9px] font-sans text-neutral-500 font-semibold">
              {/* Status kiri. */}
              <span>Menunggu persetujuan</span>
              {/* Status kanan. */}
              <span>Belum dikirim</span>
            </div>
            {/* Jalur bilah: abu dan bulat penuh. */}
            <div className="h-1.5 w-full bg-neutral-100 rounded-full overflow-hidden">
              {/* Isi bilah lime yang terisi berulang (`animate-progressFill`, src/styles.css baris 301); animasi dekoratif, bukan kemajuan nyata. */}
              <div className="h-full bg-brand-lime rounded-full animate-progressFill" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Adegan 4 panel hero: teks yang terlihat "Tinjau lamaran", "Belum dikirim", dan "Periksa draf sebelum mengirim".
// Hanya contoh tampilan, bukan data pengguna.
function SceneTracking() {
  // Adegan 4 (label langkah "Pantau status"): isinya kartu persetujuan statis, bukan tampilan pelacakan status. Markup identik dengan HiwApproval di bawah (baris 1117-1140): kode digandakan, tidak dibagi lewat komponen bersama.
  return (
    // Adegan 4: ilustrasi layar tinjau.
    <div className="absolute inset-0 flex items-center justify-center p-6">
      {/* Kartu putih membulat, lebar maksimum `max-w-sm`. */}
      <div className="w-full max-w-sm rounded-2xl border border-neutral-200 bg-white p-5 shadow-lg">
        {/* Baris judul kartu: "Tinjau lamaran" di kiri, lencana di kanan. */}
        <div className="flex items-center justify-between gap-3">
          {/* Judul. */}
          <span className="text-sm font-bold text-neutral-900">Tinjau lamaran</span>
          {/* Lencana kuning (amber) "Belum dikirim". */}
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">Belum dikirim</span>
        </div>
        {/* Pratinjau draf: satu batang judul dan tiga batang isi berwarna abu. */}
        <div className="mt-4 rounded-xl bg-neutral-50 p-4">
          {/* Baris teks tiruan. */}
          <div className="h-2 w-3/4 rounded bg-neutral-300" />
          {/* Baris tiruan. */}
          <div className="mt-3 h-2 w-full rounded bg-neutral-200" />
          {/* Baris tiruan. */}
          <div className="mt-2 h-2 w-5/6 rounded bg-neutral-200" />
          {/* Baris tiruan. */}
          <div className="mt-2 h-2 w-2/3 rounded bg-neutral-200" />
        </div>
        {/* Baris aksi: keterangan "Periksa draf sebelum mengirim" dan tombol "Setujui" tiruan. */}
        <div className="mt-4 flex items-center justify-between gap-3 text-xs text-neutral-600">
          {/* Keterangan. */}
          <span>Periksa draf sebelum mengirim</span>
          {/* Tombol "Setujui" palsu: hanya `<span>` bergaya tombol dengan ikon centang, jadi tidak bisa diklik. */}
          <span className="inline-flex items-center gap-1 rounded-lg bg-[#16150F] px-3 py-2 font-semibold text-white">
            {/* Tombol Setujui tiruan (tidak bisa diklik, hanya gambar). */}
            <HIcons.Check className="h-3 w-3" /> Setujui
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * AgentLivePanel : panel ilustrasi di kanan hero yang bergantian menampilkan empat adegan: Cari lowongan, Siapkan draf,
 * Tinjau lamaran, Pantau status. Label "Contoh tampilan" dan "ILUSTRASI" di panel menegaskan bahwa ini bukan aktivitas langsung.
 *
 * Params : tidak ada.
 * Return : kartu kaca (glass-panel) berisi adegan aktif di tengah dan indikator empat langkah di bawah.
 * Langkah: (1) `activeScene` (0 sampai 3) disimpan di state; (2) `setInterval` menaikkan nilainya tiap 4000 ms
 *   dengan `(prev + 1) % 4` sehingga kembali ke 0 setelah 3; (3) hanya adegan aktif yang dirender (`activeScene === idx`),
 *   sedangkan wadah tiap adegan tetap ada agar transisi opasitas halus; (4) langkah sebelum yang aktif diberi ikon centang.
 * Efek samping: timer berjalan selama panel terpasang; dihentikan oleh `clearInterval` di fungsi pembersih efek.
 * Kalau diubah: angka 4000 mengatur kecepatan pergantian; menghapus pembersih membuat timer terus jalan setelah pindah
 *   halaman dan memanggil `setState` pada komponen yang sudah dilepas.
 */
function AgentLivePanel() {
  // State `activeScene` (0 sampai 3) = adegan yang tampil; `useState(0)` memulai dari adegan pertama. Setiap `setActiveScene` memicu gambar ulang komponen. Cara lain yang hasilnya sama: `useReducer`. Kalau diubah: angka awal lain memulai putaran dari adegan itu.
  const [activeScene, setActiveScene] = useState(0);
  // Daftar empat langkah untuk baris penanda di bawah panel. `icon` menyimpan KOMPONEN ikon (bukan elemen) dan baru dirender nanti sebagai `<StepIcon />`. Array ini dibuat ulang tiap render, karena itu dependensi efek di bawah memakai `steps.length` (angka stabil), bukan `steps`.
  const steps = [
    // Langkah 1 pada panel.
    { id: 0, label: "Cari lowongan", icon: HIcons.Search },
    // Langkah 2.
    { id: 1, label: "Siapkan draf", icon: HIcons.PenTool },
    // Langkah 3.
    { id: 2, label: "Tinjau lamaran", icon: HIcons.CheckCircle },
    // Langkah 4.
    { id: 3, label: "Pantau status", icon: HIcons.Briefcase },
  ];

    // Efek timer pergantian adegan. `setInterval` mengembalikan id timer yang dipakai `clearInterval` di pembersih.
    // Bentuk `setActiveScene((prev) => ...)` memakai nilai terkini, bukan nilai usang dari render lama.
  useEffect(() => {
    // `setInterval(fungsi, 4000)` menjalankan fungsi tiap 4000 ms (4 detik). Kalau diubah: angka 4000 mempercepat atau memperlambat pergantian adegan.
    const interval = setInterval(() => {
      // `(prev + 1) % steps.length` menambah 1 lalu mengambil sisa bagi 4, sehingga nilainya 0, 1, 2, 3, 0, 1, dan seterusnya. Cara lain yang hasilnya sama: `prev === steps.length - 1 ? 0 : prev + 1`. Kalau diubah: tanpa `%` angka terus naik dan tidak ada adegan yang cocok.
      setActiveScene((prev) => (prev + 1) % steps.length);
    // Ganti adegan tiap 4 detik.
    }, 4000);
    // Fungsi pembersih: menghentikan timer saat komponen dilepas. Kalau diubah: tanpa ini timer yatim tetap memanggil `setActiveScene` pada komponen yang sudah hilang dan timer menumpuk tiap kali panel dipasang ulang.
    return () => clearInterval(interval);
  // Dependensi [steps.length]; pembersih clearInterval menghentikan pewaktu saat komponen dilepas. Kalau pembersih dihapus, pewaktu terus jalan sesudah pindah halaman.
  }, [steps.length]);

    // JSX di bawah: dua blob warna pada latar (dekorasi), kepala panel dengan lencana ILUSTRASI, area adegan setinggi 270px,
    // lalu baris empat penanda langkah. `[SceneScraping, ...].map((Scene, idx) => ...)` mengubah daftar komponen menjadi
    // daftar adegan; `<Scene />` memakai nama komponen dari variabel.
  // Struktur panel: dua blob dekorasi di belakang, lalu kartu kaca berisi kepala panel, area adegan, dan baris penanda langkah.
  return (
    // Wadah panel ilustrasi.
    <div className="relative w-full max-w-md mx-auto perspective-1000">
      {/* Blob lime kabur di kiri atas (dekorasi). */}
      <div className="absolute top-1/4 -left-10 w-64 h-64 bg-lime-300 rounded-full mix-blend-multiply blur-[64px] opacity-60 animate-blob" />
      {/* Blob biru kabur di kanan bawah (dekorasi). */}
      <div className="absolute bottom-1/4 -right-10 w-64 h-64 bg-blue-200 rounded-full mix-blend-multiply blur-[64px] opacity-60 animate-blob animation-delay-2000" />

      {/* Kartu panel: `glass-panel` (src/styles.css baris 283), sudut sangat bulat, bayangan besar, tata letak kolom (flex-col). */}
      <div className="relative glass-panel rounded-3xl shadow-2xl overflow-hidden flex flex-col z-10">
        {/* Kepala panel: ikon robot dan judul di kiri, lencana ILUSTRASI di kanan. */}
        <div className="flex justify-between items-center px-6 py-5 bg-white/50 border-b border-white/60">
          {/* Kelompok kiri kepala panel. */}
          <div className="flex items-center gap-3">
            {/* Kotak gelap berisi ikon Bot. */}
            <div className="p-2 bg-neutral-900 text-brand-lime rounded-xl shadow-inner animate-botIdle">
              {/* Ikon robot. */}
              <HIcons.Bot />
            </div>
            {/* Judul "Alur Applify" dan subjudul "Contoh tampilan" (menegaskan ini contoh, bukan aktivitas langsung). */}
            <div>
              {/* Judul panel. */}
              <h3 className="font-display font-bold text-sm text-neutral-900 leading-tight">Alur Applify</h3>
              {/* Label bahwa ini hanya contoh. */}
              <p className="font-sans text-[10px] text-neutral-500 uppercase tracking-widest font-semibold">Contoh tampilan</p>
            </div>
          </div>
          {/* Lencana ILUSTRASI di kanan kepala panel. */}
          <div className="flex items-center gap-1.5 px-2 py-1 bg-lime-100 border border-lime-200 rounded-full">
            {/* Titik hijau berdenyut: `animate-ping` (kelas bawaan Tailwind) menggandakan lingkaran yang membesar lalu memudar di belakang titik padat pada baris berikutnya. */}
            <span className="relative flex h-2 w-2">
              {/* Titik berdenyut. */}
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-lime-500 opacity-75" />
              {/* Titik tetap. */}
              <span className="relative inline-flex rounded-full h-2 w-2 bg-lime-600" />
            </span>
            {/* Penanda jelas bahwa panel ini ilustrasi, bukan data nyata. */}
            <span className="font-sans text-[10px] font-extrabold text-lime-800 tracking-wider">ILUSTRASI</span>
          </div>
        </div>

        {/* Area adegan setinggi 270px; tiap adegan bertumpuk memenuhi area (`absolute inset-0`). */}
        <div className="relative h-[270px] bg-neutral-50/50 w-full overflow-hidden">
          {/* Daftar komponen adegan `[SceneScraping, ...].map((Scene, idx) => ...)` mengubah daftar komponen menjadi satu pembungkus per adegan. Cara lain yang hasilnya sama: `switch` pada `activeScene` atau empat ekspresi `&&`. Kalau diubah: urutan larik menentukan urutan adegan dan harus sejalan dengan urutan `steps`. */}
          {[SceneScraping, SceneWriting, SceneUploading, SceneTracking].map((Scene, idx) => (
            // Pembungkus adegan: adegan aktif `opacity-100 scale-100 z-10`, yang lain `opacity-0 scale-95 z-0`, dengan transisi 700 ms; ini membuat pergantian tampak memudar.
            <div key={idx} className={`transition-all duration-700 ease-in-out absolute inset-0 flex items-center justify-center ${activeScene === idx ? "opacity-100 z-10 scale-100" : "opacity-0 z-0 scale-95"}`}>
              {/* Hanya adegan aktif yang dipasang (render bersyarat `&&`): adegan lain tidak ada di DOM, sehingga animasinya mulai dari awal tiap kali tampil. Cara lain: ternary `? <Scene /> : null`, atau menyembunyikan lewat CSS (animasi tetap berjalan di latar). Kalau diubah: bila semua dipasang sekaligus, empat animasi berjalan bersamaan. */}
              {activeScene === idx && <Scene />}
            </div>
          ))}
        </div>

        {/* Baris penanda empat langkah: garis penghubung abu di belakang dan empat lingkaran di depannya. */}
        <div className="bg-white px-6 py-5 flex justify-between items-center relative">
          {/* Garis horizontal abu di belakang lingkaran (`z-0`, lingkaran `z-10`). */}
          <div className="absolute top-1/2 left-10 right-10 h-0.5 bg-neutral-100 -translate-y-1/2 z-0" />
          {/* Empat penanda: tiap langkah menentukan statusnya dari perbandingan indeks dengan `activeScene`. */}
          {steps.map((step, index) => {
            // `isActive`: langkah ini sedang tampil.
            const isActive = index === activeScene;
            // `isPast`: langkah sudah terlewati (indeks lebih kecil dari yang aktif); ditandai centang dan latar gelap.
            const isPast = index < activeScene;
            // Komponen ikon disimpan ke variabel berawalan huruf besar karena JSX hanya mengenali `<Nama />` berhuruf besar sebagai komponen. Kalau diubah: huruf kecil dianggap tag HTML dan ikon tidak tampil.
            const StepIcon = step.icon;
            // Kembalikan satu bulatan langkah.
            return (
              // Satu penanda: lingkaran ikon dan label di bawahnya (`absolute -bottom-5`).
              <div key={step.id} className="relative z-10 flex flex-col items-center gap-1.5 group">
                {/* Lingkaran dengan tiga gaya lewat ternary berantai di baris berikut: aktif (lime, membesar `scale-110`), terlewati (gelap), belum (putih). Cara lain: objek pemetaan status ke kelas. */}
                <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-500 border-2 ${
                  // Gaya langkah aktif.
                  isActive ? "bg-brand-lime border-brand-lime text-neutral-900 scale-110 shadow-lg shadow-lime-500/30" :
                  // Gaya langkah yang sudah lewat atau belum.
                  isPast ? "bg-neutral-900 border-neutral-900 text-white" : "bg-white border-neutral-200 text-neutral-300"
                // Akhir template string.
                }`}>
                  {/* Langkah terlewati memakai ikon centang, selain itu memakai ikon langkahnya sendiri. */}
                  {isPast ? <HIcons.CheckCircle className="w-4 h-4" /> : <StepIcon className="w-4 h-4" />}
                </div>
                {/* Label langkah: warna menyesuaikan status (aktif paling gelap, terlewati sedang, belum paling pudar). */}
                <span className={`text-[9px] font-sans font-bold text-center absolute -bottom-5 w-20 transition-colors ${
                  // Warna label mengikuti keadaan.
                  isActive ? "text-neutral-900" : isPast ? "text-neutral-600" : "text-neutral-300"
                // Akhir template string.
                }`}>
                  {/* Nama langkah. */}
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
        {/* Ruang kosong 1.5rem (`h-6`) di dasar panel agar label langkah, yang `absolute` di bawah lingkaran, tidak terpotong. */}
        <div className="h-6 bg-white" />
      </div>
    </div>
  );
}

/* ─────────────────────────  Platform marquee  ───────────────────────── */

/**
 * PlatformMarquee : pita nama situs lowongan yang bergeser terus ke kiri (efek marquee).
 *
 * Params : tidak ada. Return : <section> berisi chip berwarna untuk tiap nama di `platforms`.
 * Cara kerja: daftar digandakan (`[...platforms, ...platforms]`); animasi `marquee` di src/styles.css menggeser wadah
 *   dari 0 ke -50% (satu daftar penuh) lalu mengulang, sehingga sambungannya tidak terlihat. Karena itu daftar harus
 *   tepat dua salinan. Warna dari `platformMeta[p]`; operator `??` memakai warna abu cadangan bila nama tidak terdaftar.
 * Aksesibilitas: aturan prefers-reduced-motion di src/styles.css mematikan animasi ini.
 * Kalau diubah: mengubah jumlah salinan atau nilai -50% membuat pita melompat saat mengulang.
 */
function PlatformMarquee() {
  // Sebar (`...`) menyalin isi larik dua kali berurutan. Daftar digandakan agar animasi geser bisa berulang mulus: saat bagian pertama habis lewat, bagian kedua sudah menggantikan. Cara lain: `platforms.concat(platforms)`. Kalau diubah: tanpa penggandaan ada celah kosong di akhir tiap putaran.
  const items = [...platforms, ...platforms];
  return (
    // Pita berjalan berisi nama sumber lowongan.
    <section className="border-y border-[color:var(--border)] bg-white py-12 overflow-hidden">
      {/* Judul kecil di atas pita. */}
      <p className="text-center text-xs uppercase tracking-[0.22em] text-muted-foreground font-semibold">Sumber lowongan yang tersedia di Applify.</p>
      {/* Pita yang bergerak: `animate-marquee` (src/styles.css baris 69: `marquee 32s linear infinite`, satu putaran 32 detik) dan `whitespace-nowrap` agar item tidak turun baris. */}
      <div className="mt-8 flex animate-marquee gap-4 whitespace-nowrap">
        {/* Satu kartu per nama platform. `key={i}` memakai indeks karena daftar digandakan (nama yang sama muncul dua kali, jadi nama tidak bisa jadi kunci unik); daftar statis dan tidak diurut ulang, jadi indeks aman. Padanan Blade: `@foreach`. */}
        {items.map((p, i) => {
          // `platformMeta[p] ?? {...}`: ambil warna dari tabel; bila nama tidak ada di tabel, pakai warna abu-biru cadangan dan emoji tautan. `??` hanya jatuh ke cadangan bila nilainya null atau undefined. Cara lain: `platformMeta[p] || {...}`, atau `if`. Kalau diubah: tanpa cadangan terjadi error saat nama baru ditambah ke `platforms` tapi tidak ke `platformMeta`.
          const meta = platformMeta[p] ?? { color: "#FFFFFF", bg: "#8B92B4", emoji: "🔗" };
          // Kembalikan satu label sumber.
          return (
            // Kartu satu platform: warna latar dari `meta.bg` lewat `style` (nilai dinamis tidak bisa jadi kelas Tailwind yang dibuat saat build).
            <div key={i} className="flex items-center gap-2.5 rounded-2xl px-5 py-3 shrink-0" style={{ background: meta.bg }}>
              {/* Emoji penanda platform. */}
              <span className="text-xl">{meta.emoji}</span>
              {/* Nama platform dengan warna teks dari `meta.color`. */}
              <span className="text-base font-bold" style={{ color: meta.color }}>{p}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ─────────────────────────  Stat band  ───────────────────────── */

/**
 * TruthBand : pita gelap tipis berisi tiga janji singkat: cari lowongan dari sumber yang didukung, siapkan draf dengan
 * bantuan AI, tinjau dan setujui sebelum dikirim. Tiga teks ada di array `points` dan dirender tiga kolom.
 * Kalau diubah: teks harus tetap sesuai kemampuan Applify yang ada di kode (aturan kejujuran halaman ini).
 */
function TruthBand() {
  // Tiga kalimat jaminan sebagai larik string.
  const points = [
    // Poin 1.
    "Cari lowongan dari sumber yang didukung",
    // Poin 2.
    "Siapkan draf dengan bantuan AI",
    // Poin 3: tinjau sebelum kirim.
    "Tinjau dan setujui sebelum dikirim",
  ];
  return (
    // Pita gelap berisi tiga poin.
    <section className="bg-[#16150F] text-[#F4F1E8]">
      {/* Grid satu kolom di ponsel dan tiga kolom mulai ukuran sm. */}
      <div className="mx-auto max-w-7xl px-4 py-8 md:px-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Satu kolom per kalimat; `key={point}` aman karena teksnya unik. Cara lain: tiga elemen ditulis manual tanpa `map`. */}
        {points.map((point) => (
          // Satu kolom per poin; teks poin jadi key.
          <div key={point} className="flex items-center justify-center gap-2 text-center md:justify-start">
            {/* Ikon centang dekoratif (`aria-hidden`). */}
            <Check className="h-4 w-4 shrink-0 text-[#D2F801]" aria-hidden="true" />
            {/* Teks poin. */}
            <p className="text-sm text-[#F4F1E8]">{point}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ─────────────────────────  Manifesto / Tentang  ───────────────────────── */

/**
 * Manifesto : bagian "Tentang" (id `tentang`, target anchor di Navbar dan Footer), tata letak kotak bergaya bento.
 * Kotak kiri berisi judul "Siapkan lamaran berdasarkan profilmu." dan tiga baris tercoret ("Bukan nama belakang.",
 * "Bukan waktu luang.", "Bukan almamater."). Kotak lain berisi kartu "Bantuan untuk proses lamaran", "Tinjau sebelum
 * kirim", "Green Ecosystem", dan ilustrasi cabang SVG yang tumbuh dari satu titik dasar dengan tujuh label nilai.
 *
 * Data lokal: `nodes` (tujuh label nilai dengan kelas posisi absolut Tailwind, kelas jeda animasi `mf-d1`..`mf-d4`, emoji,
 *   teks, dan penanda gelap atau terang); `ecoPaths` (tujuh string atribut `d` SVG, yaitu perintah gambar kurva
 *   M = pindah titik, C = kurva Bezier kubik, yang membentuk cabang dari titik 120,170); `drawDelays` (kelas jeda per cabang).
 * Catatan: `nodes`, `ecoPaths`, dan `drawDelays` masing-masing berisi tujuh elemen; urutannya dipasangkan lewat indeks.
 * Kalau diubah: koordinat posisi di `nodes` dan jalur di `ecoPaths` disetel manual untuk kanvas SVG `viewBox="0 0 240 170"`;
 *   mengubah satu angka menggeser label dari ujung cabangnya. Kelas `mf-d0`.. diatur di src/styles.css.
 */
function Manifesto() {
  // Tujuh label nilai di sekitar ilustrasi pohon jaringan: `pos` = kelas Tailwind posisi absolut, `d` = kelas jeda animasi (mf-d1 sampai mf-d4, src/styles.css baris 317 dan seterusnya), `e` = emoji, `t` = teks label, `dark` = pemilih warna tampilan.
  const nodes = [
    // Label daun 1: posisi (kelas CSS), jeda animasi, emoji, teks, dan gaya gelap. Baris-baris berikutnya berbentuk sama.
    { pos: "top-[80px] left-[20px] -translate-x-[100%] -translate-y-1/2 pr-2", d: "mf-d1", e: "♻️", t: "Nol Emisi (Net-Zero)", dark: true },
    // Label 2.
    { pos: "top-[45px] left-[45px] -translate-x-[100%] -translate-y-[100%] pr-1 pb-1", d: "mf-d2", e: "🤝", t: "Upah Adil (Fair Pay)", dark: true },
    // Label 3.
    { pos: "top-[25px] left-[75px] -translate-x-[50%] -translate-y-[100%] pb-1.5", d: "mf-d3", e: "🌿", t: "Keberlanjutan (ESG+)", dark: true },
    // Label 4.
    { pos: "top-[15px] left-[125px] -translate-x-[50%] -translate-y-[100%] pb-1.5", d: "mf-d4", e: "🔋", t: "Teknologi Bersih", dark: false },
    // Label 5.
    { pos: "top-[30px] left-[175px] -translate-x-[50%] -translate-y-[100%] pb-1.5", d: "mf-d3", e: "📉", t: "Rendah Karbon", dark: true },
    // Label 6.
    { pos: "top-[50px] left-[200px] -translate-y-[100%] pl-1 pb-1", d: "mf-d2", e: "⚖️", t: "Kesetaraan", dark: true },
    // Label 7.
    { pos: "top-[90px] left-[220px] -translate-y-[50%] pl-2", d: "mf-d1", e: "👁️", t: "Transparan", dark: true },
  ];
  // Tujuh jalur kurva SVG: `M` memindahkan titik awal, `C` menggambar kurva Bezier kubik. Semua berawal di (120,170) dasar pohon dan menyebar ke tujuh ujung; satu jalur per label di `nodes` (indeks sama).
  const ecoPaths = [
    // Koordinat cabang pohon (data gambar SVG); tujuh baris, satu per cabang.
    "M 120,170 C 105,150 115,120 90,105 C 65,90 40,110 20,80",
    // Cabang 2.
    "M 120,170 C 110,145 130,115 100,95 C 70,75 60,65 45,45",
    // Cabang 3.
    "M 120,170 C 115,140 105,110 105,90 C 105,70 90,45 75,25",
    // Cabang 4.
    "M 120,170 C 130,135 105,100 125,70 C 140,40 115,30 125,15",
    // Cabang 5.
    "M 120,170 C 125,145 135,115 135,90 C 135,65 155,50 175,30",
    // Cabang 6.
    "M 120,170 C 115,140 150,115 145,95 C 140,75 175,70 200,50",
    // Cabang 7.
    "M 120,170 C 125,150 145,120 155,105 C 165,90 195,110 220,90",
  ];
  // Kelas jeda animasi gambar untuk tiap jalur (urutan sama dengan `ecoPaths`).
  const drawDelays = ["mf-d0", "mf-d1", "mf-d2", "mf-d3", "mf-d2", "mf-d1", "mf-d0"];

    // JSX di bawah: kotak-kotak bento (teks manifesto, kartu bantuan, dan ilustrasi cabang dengan label nilai dari `nodes`).
  return (
    <ScrollReveal>
      {/* Bagian "Tentang"; id dipakai tautan menu untuk menggulir ke sini. */}
      <section id="tentang" className="mx-auto max-w-7xl px-4 py-20 md:py-24 md:px-8">
        {/* Grid 12 kolom di layar besar dengan tinggi tetap 600px (`lg:h-[600px]`). */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:h-[600px]">

          {/* Box 1: Typography */}
          <div className="lg:col-span-5 flex flex-col justify-center p-8 lg:p-10 bg-white rounded-[2rem] border border-neutral-200 shadow-sm h-full relative overflow-hidden">
            {/* Pembungkus lencana. */}
            <div className="inline-flex mb-8 self-start">
              {/* Lencana gelap "Manifesto". */}
              <span className="bg-brand-dark text-white px-3 py-1 rounded-full font-sans text-[10px] font-bold uppercase tracking-widest border border-neutral-700">
                {/* Label kecil di atas judul. */}
                Manifesto
              </span>
            </div>
            {/* Judul besar bagian Manifesto. */}
            <h2 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold text-neutral-900 leading-[1.1] tracking-tight">
              {/* Judul manifesto. */}
              Siapkan lamaran berdasarkan <span className="text-brand-lime bg-brand-dark px-2 pt-1 pb-0.5 rounded-md inline-block leading-none align-bottom">profilmu.</span>
            </h2>
            {/* Tiga baris dicoret (`line-through`) sebagai gaya retorika: hal-hal yang bukan dasar penilaian. */}
            <div className="font-display text-xl sm:text-2xl font-bold text-neutral-400 mt-6 leading-snug space-y-2">
              {/* Hal yang tidak jadi dasar penilaian (dicoret). */}
              <p className="line-through decoration-neutral-300 decoration-4">Bukan nama belakang.</p>
              {/* Dicoret. */}
              <p className="line-through decoration-neutral-300 decoration-4">Bukan waktu luang.</p>
              {/* Dicoret. */}
              <p className="line-through decoration-neutral-300 decoration-4">Bukan almamater.</p>
            </div>
            {/* Paragraf penjelas fungsi Applify. */}
            <p className="mt-8 font-sans text-base text-neutral-600 leading-relaxed font-medium">
              {/* Paragraf ringkas fungsi aplikasi. */}
              Applify membantu kamu mencari lowongan, menyiapkan draf, dan memantau lamaran.
            </p>
          </div>

          {/* Box 2: Visuals Area */}
          {/* Kolom kanan 7/12: grid dua baris kali dua kolom berisi tiga visual. */}
          <div className="lg:col-span-7 grid grid-rows-2 grid-cols-2 gap-6 h-full">

            {/* Visual A: Otonom */}
            <div className="col-span-2 row-span-1 bg-brand-paper border border-neutral-200 rounded-[2rem] p-6 shadow-inner flex overflow-hidden relative min-h-[250px]">
              {/* Latar grid siber (`bg-cyber-grid`, src/styles.css baris 310) setengah transparan di belakang isi. */}
              <div className="absolute inset-0 bg-cyber-grid opacity-50 z-0" />
              {/* Kolom teks kiri (setengah lebar). */}
              <div className="z-10 w-1/2 flex flex-col justify-between">
                {/* Judul dan deskripsi visual A. */}
                <div>
                  {/* Judul kartu bantuan. */}
                  <h3 className="font-display text-xl font-bold text-neutral-900">Bantuan untuk proses lamaran</h3>
                  {/* Keterangan bahwa isinya contoh. */}
                  <p className="font-sans text-sm text-neutral-500 mt-1 pr-4">Contoh tahapan pencarian, draf, dan persetujuan.</p>
                </div>
                {/* Kotak log tiruan dengan latar putih buram dan blur. */}
                <div className="mt-4 bg-white/80 backdrop-blur-sm border border-neutral-200 rounded-lg p-3 w-48 shadow-sm">
                  {/* Judul kotak log: titik lime berdenyut dan label. */}
                  <div className="flex items-center gap-1.5 mb-2 border-b border-neutral-100 pb-1">
                    {/* Titik hijau hiasan. */}
                    <div className="w-2 h-2 bg-brand-lime rounded-full animate-pulse" />
                    {/* Label "Contoh alur". */}
                    <span className="text-[9px] font-display font-bold text-neutral-800 uppercase tracking-widest">Contoh alur</span>
                  </div>
                  {/* Baris log bergaya monospace. */}
                  <div className="flex flex-col gap-1 text-[9px] font-mono text-neutral-500">
                    {/* Empat baris log muncul bergantian (`animate-logFade`, src/styles.css baris 332, dengan jeda mf-d1 sampai mf-d4). `&gt;` adalah karakter `>` yang ditulis sebagai entitas HTML karena `>` mentah di JSX dapat dikira penutup tag. Baris terakhir menegaskan "Belum dikirim". */}
                    <div className="animate-logFade mf-d1">&gt; Mencari lowongan...</div>
                    {/* Baris log tiruan 2. */}
                    <div className="animate-logFade mf-d2">&gt; Menyiapkan draf...</div>
                    {/* Baris log tiruan 3. */}
                    <div className="animate-logFade mf-d3">&gt; Menunggu tinjauanmu...</div>
                    {/* Baris log tiruan 4: belum dikirim. */}
                    <div className="animate-logFade mf-d4 font-bold text-brand-lime">&gt; Belum dikirim.</div>
                  </div>
                </div>
              </div>
              {/* Sisi kanan visual A: ikon robot di tengah dengan lingkaran orbit putus-putus dan tiga ikon yang mengitarinya. */}
              <div className="absolute right-12 top-1/2 -translate-y-1/2 w-48 h-48 flex items-center justify-center z-10">
                {/* Kotak robot gelap berbingkai lime. */}
                <div className="w-14 h-14 bg-brand-dark rounded-xl border-2 border-brand-lime flex items-center justify-center text-brand-lime z-20 shadow-[0_0_20px_rgba(163,230,53,0.3)]">
                  {/* Ikon robot. */}
                  <HIcons.Bot />
                </div>
                {/* Lingkaran orbit putus-putus (`border-dashed`). */}
                <div className="absolute inset-0 rounded-full border-2 border-dashed border-neutral-300 animate-spin-slow" />
                {/* Ikon pencarian mengorbit (`animate-orbit1`). */}
                <div className="absolute w-10 h-10 bg-white border border-neutral-200 rounded-full flex items-center justify-center text-neutral-600 shadow-sm z-30 animate-orbit1"><HIcons.Search /></div>
                {/* Ikon pena mengorbit (`animate-orbit2`). */}
                <div className="absolute w-10 h-10 bg-white border border-neutral-200 rounded-full flex items-center justify-center text-neutral-600 shadow-sm z-30 animate-orbit2"><HIcons.PenTool /></div>
                {/* Ikon unggah berkas mengorbit (`animate-orbit3`). */}
                <div className="absolute w-10 h-10 bg-white border border-neutral-200 rounded-full flex items-center justify-center text-neutral-600 shadow-sm z-30 animate-orbit3"><HIcons.FileUp /></div>
              </div>
            </div>

            {/* Visual B: Adil */}
            <div className="col-span-1 row-span-1 bg-white border border-neutral-200 rounded-[2rem] p-6 flex flex-col relative overflow-hidden min-h-[250px]">
              {/* Kolom teks kartu tinjau. */}
              <div className="z-10 mb-2">
                {/* Judul dan keterangan visual B. */}
                <h3 className="font-display text-lg font-bold text-neutral-900">Tinjau sebelum kirim</h3>
                {/* Penegasan pengguna memeriksa draf. */}
                <p className="font-sans text-xs text-neutral-500 mt-1">Kamu memeriksa draf sebelum menyetujuinya.</p>
              </div>
              {/* Grafik batang tiruan: tiga kolom, tiap kolom dua batang bertumpuk. Nama kelas animasi (`biasBar`, `skillBar`) menyiratkan perbandingan dua ukuran; makna pastinya tidak dicatat di kode. */}
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-48 h-[100px] flex items-end justify-center gap-5 border-b-2 border-neutral-100 pb-1">
                {/* Garis dasar lime bercahaya. */}
                <div className="absolute left-0 right-0 h-0.5 bg-brand-lime shadow-[0_0_8px_#A3E635] z-30 animate-scanner" />
                {/* Kolom batang 1. */}
                <div className="w-8 relative flex flex-col justify-end items-center">
                  {/* Batang gelap (animate-biasBar1) di belakang. */}
                  <div className="w-full bg-neutral-800 rounded-t absolute bottom-0 z-10 animate-biasBar1" />
                  {/* Batang lime (animate-skillBar1) di depan. */}
                  <div className="w-full bg-brand-lime rounded-t absolute bottom-0 z-20 shadow-[0_0_10px_rgba(163,230,53,0.5)] animate-skillBar1" />
                </div>
                {/* Kolom batang 2. */}
                <div className="w-8 relative flex flex-col justify-end items-center">
                  {/* Batang grafik hiasan. */}
                  <div className="w-full bg-neutral-800 rounded-t absolute bottom-0 z-10 animate-biasBar2" />
                  {/* Batang hijau. */}
                  <div className="w-full bg-brand-lime rounded-t absolute bottom-0 z-20 shadow-[0_0_10px_rgba(163,230,53,0.5)] animate-skillBar2" />
                </div>
                {/* Kolom batang 3. */}
                <div className="w-8 relative flex flex-col justify-end items-center">
                  {/* Batang hiasan. */}
                  <div className="w-full bg-neutral-800 rounded-t absolute bottom-0 z-10 animate-biasBar3" />
                  {/* Batang hijau. */}
                  <div className="w-full bg-brand-lime rounded-t absolute bottom-0 z-20 shadow-[0_0_10px_rgba(163,230,53,0.5)] animate-skillBar3" />
                </div>
              </div>
            </div>

            {/* Visual C: Berdampak — organic neural eco-network */}
            <div className="col-span-1 row-span-1 bg-brand-dark border-4 border-neutral-800 rounded-[2rem] p-6 flex flex-col relative overflow-hidden min-h-[250px]">
              {/* Judul dan keterangan visual C ("Green Ecosystem"). */}
              <div className="z-10 relative pointer-events-none">
                {/* Judul kartu ekosistem hijau. */}
                <h3 className="font-display text-lg font-bold text-brand-lime">Green Ecosystem</h3>
                {/* Keterangan. */}
                <p className="font-sans text-xs text-neutral-400 mt-1">Ekspansi AI ke sektor berdampak.</p>
              </div>
              {/* Wadah ilustrasi pohon berukuran 240x170. */}
              <div className="absolute bottom-1 left-1/2 -translate-x-1/2 w-[240px] h-[170px]">
                {/* SVG dengan `viewBox` 240x170 dan `overflow-visible` agar ujung gambar tidak terpotong tepi. */}
                <svg viewBox="0 0 240 170" className="w-full h-full overflow-visible drop-shadow-[0_0_10px_rgba(163,230,53,0.8)]">
                  {/* Lapisan 1: jalur tebal (garis 8) transparan 20% sebagai efek cahaya. */}
                  <g stroke="#A3E635" strokeWidth="8" fill="none" strokeLinecap="round" opacity="0.2" filter="blur(2px)">
                    {/* Satu `<path>` per jalur; `key={i}` indeks aman karena daftar tetap. */}
                    {ecoPaths.map((d, i) => <path key={i} d={d} />)}
                  </g>
                  {/* Lapisan 2: jalur tipis (garis 4) yang seolah digambar lewat animasi `animate-draw-main` (src/styles.css baris 334) dengan jeda dari `drawDelays[i]`. */}
                  <g stroke="#A3E635" strokeWidth="4" fill="none" strokeLinecap="round">
                    {/* Gambar tiap cabang pohon dari data ecoPaths. */}
                    {ecoPaths.map((d, i) => <path key={i} d={d} className={`animate-draw-main ${drawDelays[i]}`} />)}
                  </g>
                </svg>
                {/* Label nilai di ujung tiap jalur: posisi absolut dari `n.pos`, animasi muncul `animate-popUI` (src/styles.css baris 339) dengan jeda `n.d`; `key={n.t}` memakai teks label yang unik. */}
                {nodes.map((n) => (
                  // Satu label daun per data.
                  <div key={n.t} className={`absolute ${n.pos} animate-popUI ${n.d}`}>
                    {/* Kotak label kecil. */}
                    <div className={`rounded shadow-sm flex items-center gap-1.5 px-2 py-0.5 whitespace-nowrap border border-brand-lime ${n.dark ? "bg-neutral-900" : "bg-brand-lime shadow-[0_0_8px_rgba(163,230,53,0.5)]"}`}>
                      {/* Emoji label. */}
                      <span className="text-[9px]">{n.e}</span>
                      {/* Teks label kapital berukuran kecil. */}
                      <span className={`font-display font-bold text-[8px] tracking-wide uppercase ${n.dark ? "text-white" : "text-brand-dark"}`}>{n.t}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>
        </div>
      </section>
    </ScrollReveal>
  );
}

/* ─────────────────────────  Problem → Solution  ───────────────────────── */

/**
 * ProblemSolution : bagian bertema "Masalahnya nyata" dengan judul "Mencari kerja itu melelahkan & timpang." yang
 * memaparkan masalah pencari kerja dan jawaban Applify. Tidak ada data dinamis; semua teks tetap.
 * Kalau diubah: klaim solusi harus selaras dengan fitur yang benar-benar ada (lihat tests/landingHonesty.test.ts).
 */
function ProblemSolution() {
  return (
    // Bagian muncul saat digulir.
    <ScrollReveal>
      {/* Bagian dengan latar putih dan garis tepi atas-bawah. */}
      <section className="bg-white border-y border-[color:var(--border)]">
        {/* Wadah isi. */}
        <div className="mx-auto max-w-7xl px-4 py-20 md:px-8">
          {/* Judul bagian. */}
          <div className="text-center max-w-2xl mx-auto">
            {/* Label bagian masalah. */}
            <p className="text-xs uppercase tracking-[0.22em] text-[#D9741A] font-bold">Masalahnya nyata</p>
            {/* Judul masalah yang ingin diselesaikan. */}
            <h2 className="mt-3 font-display text-3xl md:text-5xl font-extrabold tracking-tight">Mencari kerja itu melelahkan & timpang.</h2>
          </div>

          {/* Dua kartu berdampingan di layar lg: masalah (kiri) dan solusi (kanan); `items-stretch` menyamakan tinggi. */}
          <div className="mt-12 grid gap-6 lg:grid-cols-2 items-stretch">
            {/* Problem */}
            {/* Kartu "Tanpa Applify": tepi putus-putus oranye. */}
            <div className="rounded-3xl border-2 border-dashed border-[#D9741A]/40 bg-[#FBF9F2] p-7">
              {/* Lencana kartu masalah. */}
              <span className="inline-flex items-center gap-2 rounded-full bg-[#D9741A]/12 px-3 py-1 text-xs font-bold text-[#A8560F] uppercase tracking-wider">
                {/* Judul kolom kiri. */}
                Tanpa Applify
              </span>
              {/* Daftar tiga masalah. */}
              <div className="mt-6 space-y-5">
                {/* Tiga masalah ditulis sebagai larik di dalam JSX lalu dipetakan. `icon` menyimpan komponen ikon lucide dan dirender `<p.icon />`; `key={p.l}` memakai teks yang unik. Cara lain: tiga blok JSX ditulis manual, atau larik didefinisikan di luar komponen. Kalau diubah: menambah satu objek ke larik otomatis menambah satu baris. */}
                {[
                  // Masalah 1.
                  { l: "Mengulang data yang sama di banyak formulir", icon: Briefcase },
                  // Masalah 2.
                  { l: "Menyesuaikan profil untuk lowongan berbeda", icon: Brain },
                  // Masalah 3.
                  { l: "Memantau lamaran dari beberapa situs", icon: Search },
                // Gambar satu baris per masalah.
                ].map((p) => (
                  // Satu baris masalah: kotak ikon di kiri, teks di kanan.
                  <div key={p.l} className="flex items-center gap-4">
                    {/* Kotak ikon. */}
                    <div className="h-12 w-12 rounded-2xl bg-white border-2 border-[color:var(--border)] grid place-items-center text-[#D9741A] shrink-0">
                      {/* Ikon masalah. */}
                      <p.icon className="h-5 w-5" />
                    </div>
                    {/* Teks masalah berwarna muted. */}
                    <p className="text-sm text-muted-foreground">{p.l}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Solution */}
            {/* Kartu "Dengan Applify": latar gelap dengan `overflow-hidden` agar cahaya dekorasi terpotong rapi. */}
            <div className="rounded-3xl bg-[#16150F] text-[#F4F1E8] p-7 relative overflow-hidden">
              {/* Cahaya lime kabur di pojok kanan atas (dekorasi). */}
              <div className="absolute -top-10 -right-10 h-40 w-40 rounded-full bg-[#D2F801]/20 blur-2xl" aria-hidden="true" />
              {/* Lencana lime "Dengan Applify". */}
              <span className="inline-flex items-center gap-2 rounded-full bg-[#D2F801] px-3 py-1 text-xs font-bold text-[#16150F] uppercase tracking-wider">
                {/* Judul kolom kanan. */}
                Dengan Applify
              </span>
              {/* Paragraf pengantar kemampuan. */}
              <p className="mt-6 text-lg font-medium text-[#ECE8DA] leading-relaxed">
                {/* Pengantar solusi. */}
                Applify membantu menyiapkan dan memantau lamaran:
              </p>
              {/* Grid dua kolom berisi empat kemampuan. */}
              <div className="mt-6 grid grid-cols-2 gap-3">
                {/* Empat kemampuan ditulis sebagai larik objek `{ icon, t }` lalu dipetakan; `key={s.t}` memakai teks yang unik. */}
                {[
                  // Langkah 1.
                  { icon: Search, t: "Cari lowongan" },
                  // Langkah 2.
                  { icon: Brain, t: "Siapkan draf lamaran" },
                  // Langkah 3: persetujuan.
                  { icon: Check, t: "Setujui sebelum dikirim" },
                  // Langkah 4.
                  { icon: Send, t: "Pantau status lamaran" },
                // Gambar satu baris per langkah.
                ].map((s) => (
                  // Kotak satu kemampuan: latar putih transparan 6% dengan garis tipis.
                  <div key={s.t} className="rounded-2xl bg-white/[6%] border border-white/10 p-4">
                    {/* Kotak ikon lime. */}
                    <div className="h-9 w-9 rounded-lg bg-[#D2F801] grid place-items-center text-[#16150F]">
                      {/* Ikon langkah. */}
                      <s.icon className="h-5 w-5" />
                    </div>
                    {/* Nama kemampuan. */}
                    <p className="mt-3 text-sm font-semibold">{s.t}</p>
                  </div>
                ))}
              </div>
              {/* Kalimat penutup: kamu tetap menentukan kapan lamaran dikirim. */}
              <p className="mt-6 font-display text-xl font-bold text-[#D2F801]">
                {/* Penegasan kendali pengguna. */}
                Kamu tetap menentukan kapan lamaran dikirim.
              </p>
            </div>
          </div>
        </div>
      </section>
    </ScrollReveal>
  );
}

/* ─────────────────────────  How it works (pipeline)  ───────────────────────── */

// HiwUpload : ilustrasi langkah 1 ("Lengkapi profil"). Teks di dalamnya (mis. "React.js", "Leadership", "AI Profile")
// adalah contoh tetap, bukan data pengguna.
function HiwUpload() {
  // Ilustrasi langkah 1 (Lengkapi profil): CV tiruan dipindai garis biru dan kartu "AI Profile" berisi radar lima sudut. Seluruhnya animasi CSS dekoratif; CV pengguna tidak dibaca di sini.
  return (
    // Adegan ilustrasi "Cara Kerja" 1; semua isinya gambar tiruan tanpa data.
    <div className="absolute inset-0 flex items-center justify-center">
      {/* Cahaya biru kabur di latar (`animate-ambientGlow`, src/styles.css baris 386). */}
      <div className="absolute w-72 h-72 bg-brand-blue/15 rounded-full blur-3xl animate-ambientGlow z-0" />
      {/* Wadah adegan: kelas `scene-viewport` (src/styles.css baris 379) menetapkan area 340x340 dan mengecilkannya di ponsel; berisi CV di kiri dan kartu profil di kanan. */}
      <div className="scene-viewport flex items-center justify-between z-10 px-4">
        {/* Kertas CV tiruan berukuran 130x180. */}
        <div className="relative w-[130px] h-[180px] bg-white border border-neutral-200 rounded-xl shadow-lg p-3 overflow-hidden flex flex-col gap-2 z-20">
          {/* Batang nama. */}
          <div className="w-3/4 h-2 bg-neutral-200 rounded" />
          {/* Garis pemisah. */}
          <div className="w-full h-px bg-neutral-100 my-1" />
          {/* Baris skill 1: tempat label "React.js" yang terbang masuk (`animate-flyTag1`, src/styles.css baris 388, `origin-left`). */}
          <div className="relative h-4 w-full bg-neutral-50 rounded border border-neutral-100 flex items-center px-1">
            {/* Kartu skill tiruan. */}
            <div className="absolute inset-0 rounded border border-neutral-200 bg-white shadow-sm flex items-center px-1.5 z-20 animate-flyTag1 origin-left">
              {/* Teks skill contoh. */}
              <span className="text-[7px] font-bold text-neutral-600 uppercase">React.js</span>
            </div>
          </div>
          {/* Baris skill 2: label "Leadership". */}
          <div className="relative h-4 w-[85%] bg-neutral-50 rounded border border-neutral-100 flex items-center px-1">
            {/* Kartu skill tiruan. */}
            <div className="absolute inset-0 rounded border border-neutral-200 bg-white shadow-sm flex items-center px-1.5 z-20 animate-flyTag2 origin-left">
              {/* Teks contoh. */}
              <span className="text-[7px] font-bold text-neutral-600 uppercase">Leadership</span>
            </div>
          </div>
          {/* Baris skill 3: label "Node.js". */}
          <div className="relative h-4 w-[90%] bg-neutral-50 rounded border border-neutral-100 flex items-center px-1">
            {/* Kartu skill tiruan. */}
            <div className="absolute inset-0 rounded border border-neutral-200 bg-white shadow-sm flex items-center px-1.5 z-20 animate-flyTag3 origin-left">
              {/* Teks contoh. */}
              <span className="text-[7px] font-bold text-neutral-600 uppercase">Node.js</span>
            </div>
          </div>
          {/* Batang abu di dasar kertas; `mt-auto` mendorongnya ke bawah. */}
          <div className="w-full h-1.5 bg-neutral-100 rounded mt-auto" />
          {/* Garis pindai biru bercahaya yang bergerak naik turun (`animate-scanDoc`, src/styles.css baris 387). */}
          <div className="absolute left-0 right-0 h-0.5 bg-brand-blue shadow-[0_0_12px_#0A5BE0] z-30 animate-scanDoc" />
        </div>
        {/* Kartu "AI Profile" 140x140 bertepi tebal. */}
        <div className="relative w-[140px] h-[140px] border-2 border-neutral-200 rounded-2xl p-2 flex items-center justify-center bg-white shadow-md z-10">
          {/* Label "AI Profile" di tepi atas kartu. */}
          <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-brand-blue text-white px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-widest shadow-sm">AI Profile</div>
          {/* Wadah gambar jaring. */}
          <div className="relative w-full h-full">
            {/* Radar lima sudut: dua pentagon abu sebagai jaring, lima garis jari-jari, dan satu pentagon biru semi transparan. */}
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100">
              {/* Pentagon luar jaring. */}
              <polygon points="50,10 90,38 75,85 25,85 10,38" fill="none" stroke="#e5e5e5" strokeWidth="1" />
              {/* Pentagon dalam jaring. */}
              <polygon points="50,25 75,45 65,75 35,75 25,45" fill="none" stroke="#e5e5e5" strokeWidth="1" />
              {/* Lima garis jari-jari dari pusat (50,50) ke tiap sudut (baris ini sampai 1039). */}
              <line x1="50" y1="50" x2="50" y2="10" stroke="#e5e5e5" strokeWidth="1" />
              {/* Garis penghubung. */}
              <line x1="50" y1="50" x2="90" y2="38" stroke="#e5e5e5" strokeWidth="1" />
              {/* Garis. */}
              <line x1="50" y1="50" x2="75" y2="85" stroke="#e5e5e5" strokeWidth="1" />
              {/* Garis. */}
              <line x1="50" y1="50" x2="25" y2="85" stroke="#e5e5e5" strokeWidth="1" />
              {/* Garis. */}
              <line x1="50" y1="50" x2="10" y2="38" stroke="#e5e5e5" strokeWidth="1" />
              {/* Pentagon data biru: bentuk tetap tulisan tangan, bukan hasil hitung dari CV. */}
              <polygon points="50,15 80,45 60,80 30,75 20,40" fill="rgba(10,91,224,0.3)" stroke="#0A5BE0" strokeWidth="2" className="animate-radarExpand" style={{ transformBox: "fill-box", transformOrigin: "center" }} />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

// HiwAgent : ilustrasi langkah 2 ("Cari lowongan dan siapkan draf"). Teks di dalamnya (mis. "Job Feed", "Senior Frontend") hanya contoh.
function HiwAgent() {
  // Ilustrasi langkah 2 (Cari lowongan dan siapkan draf): daftar lowongan di kiri, agen (ikon robot dan "tangan") di tengah, CV di kanan dengan slot yang terisi blok yang diseret. Seluruhnya animasi CSS; teks "Senior Frontend" hanya contoh.
  return (
    // Adegan 2: ilustrasi daftar lowongan dan robot.
    <div className="absolute inset-0 flex items-center justify-center">
      {/* Cahaya lime kabur di latar. */}
      <div className="absolute w-72 h-72 bg-[#D2F801]/15 rounded-full blur-3xl animate-ambientGlow z-0" />
      {/* Wadah adegan 340x340 (`scene-viewport`). */}
      <div className="scene-viewport flex items-center justify-between z-10 px-2 relative w-full">
        {/* Panel "Job Feed" di kiri berukuran 100x140. */}
        <div className="w-[100px] h-[140px] bg-white border border-neutral-200 rounded-xl p-2 shadow-md relative z-10 overflow-hidden flex flex-col">
          {/* Kepala panel Job Feed. */}
          <div className="text-[6px] font-bold text-neutral-400 mb-1 border-b border-neutral-100 pb-1 flex justify-between items-center bg-white z-20">
            {/* Judul daftar tiruan. */}
            <span>Job Feed</span>
            {/* Garis hiasan. */}
            <div className="w-3 h-1 bg-neutral-200 rounded-full" />
          </div>
          {/* Area daftar yang memotong isi di luar kotak (`overflow-hidden`). */}
          <div className="relative flex-1 w-full overflow-hidden">
            {/* Daftar yang bergulir otomatis (`animate-feedScroll`, src/styles.css baris 392). */}
            <div className="absolute w-full flex flex-col gap-2 animate-feedScroll pt-1">
              {/* Kartu lowongan 1 (abu). */}
              <div className="w-full p-2 border border-neutral-100 rounded-md bg-neutral-50">
                {/* Kotak logo tiruan. */}
                <div className="w-6 h-6 bg-neutral-200 rounded mb-1" />
                {/* Baris tiruan. */}
                <div className="w-full h-1 bg-neutral-200 rounded" />
              </div>
              {/* Kartu lowongan tengah: bertepi lebih tebal dan beranimasi (sebagai yang disorot). */}
              <div className="w-full p-2 border-2 border-neutral-100 rounded-md bg-white animate-cardHighlight">
                {/* Kartu lowongan tiruan yang disorot. */}
                <div className="flex gap-1 mb-1.5 items-center">
                  {/* Logo. */}
                  <div className="w-4 h-4 bg-blue-500 rounded-sm" />
                  {/* Judul. */}
                  <div className="w-12 h-1.5 bg-neutral-800 rounded" />
                </div>
                {/* Baris teks. */}
                <div className="w-full h-1 bg-neutral-200 rounded mb-1" />
                {/* Baris teks. */}
                <div className="w-[80%] h-1 bg-neutral-200 rounded" />
              </div>
              {/* Kartu lowongan 3 (abu). */}
              <div className="w-full p-2 border border-neutral-100 rounded-md bg-neutral-50">
                {/* Kotak. */}
                <div className="w-6 h-6 bg-neutral-200 rounded mb-1" />
                {/* Baris. */}
                <div className="w-full h-1 bg-neutral-200 rounded" />
              </div>
            </div>
          </div>
        </div>
        {/* Kolom tengah: agen. */}
        <div className="relative flex items-center justify-center w-[40px] z-20">
          {/* Kotak robot gelap. */}
          <div className="w-10 h-10 bg-brand-dark rounded-xl flex items-center justify-center text-[#D2F801] z-20 shadow-[0_0_15px_rgba(210,248,1,0.4)] border border-neutral-800">
            {/* Ikon robot. */}
            <HIcons.Bot />
          </div>
          {/* "Tangan" agen: titik lime bercahaya yang bergerak (`animate-agentHand`, src/styles.css baris 394). */}
          <div className="absolute w-3 h-3 bg-[#D2F801]/80 backdrop-blur-sm rounded-full shadow-[0_0_10px_#D2F801] z-40 animate-agentHand border border-white flex items-center justify-center">
            {/* Titik. */}
            <div className="w-1 h-1 bg-white rounded-full" />
          </div>
          {/* Blok lowongan yang diseret ke CV (`animate-blockDrag`, src/styles.css baris 395). */}
          <div className="absolute w-[60px] h-[16px] bg-[#D2F801] border border-lime-600 rounded flex items-center px-1 shadow-lg z-30 animate-blockDrag overflow-hidden">
            {/* Judul lowongan contoh. */}
            <span className="text-[5px] font-mono font-bold text-brand-dark whitespace-nowrap">Senior Frontend</span>
          </div>
        </div>
        {/* Panel CV di kanan berukuran 110px. */}
        <div className="w-[110px] bg-white border border-neutral-200 rounded-xl p-2.5 shadow-lg relative flex flex-col z-10 h-[140px]">
          {/* Kepala CV: avatar dan dua batang. */}
          <div className="flex items-center gap-2 mb-2 border-b border-neutral-100 pb-1.5">
            {/* Kotak foto tiruan. */}
            <div className="w-4 h-4 bg-neutral-200 rounded-full" />
            {/* Kolom teks. */}
            <div className="space-y-1">
              {/* Nama tiruan. */}
              <div className="h-1.5 w-12 bg-neutral-300 rounded" />
              {/* Subjudul tiruan. */}
              <div className="h-1 w-8 bg-neutral-200 rounded" />
            </div>
          </div>
          {/* Isi CV: baris abu dan satu slot putus-putus. */}
          <div className="flex flex-col gap-1.5 relative flex-1">
            {/* Baris. */}
            <div className="w-full h-1 bg-neutral-200 rounded" />
            {/* Baris. */}
            <div className="w-[80%] h-1 bg-neutral-200 rounded" />
            {/* Slot (`animate-cvSlot`, src/styles.css baris 396): kotak bergaris putus tempat blok dijatuhkan. */}
            <div className="w-full h-[18px] border border-dashed rounded mt-1 flex items-center px-1 animate-cvSlot relative overflow-hidden">
              {/* Teks petunjuk "Drop tailored role..." yang lalu menghilang (`animate-cvSlotText`). */}
              <span className="text-[4px] font-mono text-neutral-400 animate-cvSlotText absolute left-1">Drop tailored role...</span>
              {/* Teks hasil "Senior Frontend" yang muncul sesudah blok dijatuhkan (`animate-cvAssembledText`). */}
              <span className="text-[5px] font-mono font-bold text-brand-dark absolute left-1 animate-cvAssembledText whitespace-nowrap">Senior Frontend</span>
            </div>
            {/* Baris. */}
            <div className="w-[90%] h-1 bg-neutral-200 rounded mt-1" />
            {/* Baris. */}
            <div className="w-[60%] h-1 bg-neutral-200 rounded" />
          </div>
        </div>
      </div>
    </div>
  );
}

// HiwApproval : ilustrasi langkah 3 ("Tinjau dan setujui"). Teks yang terlihat: "Tinjau lamaran", "Belum dikirim", "Periksa draf sebelum mengirim".
function HiwApproval() {
  // Ilustrasi langkah 3 (Tinjau dan setujui): kartu persetujuan statis. Markup identik dengan SceneTracking (baris 592-615); digandakan tanpa komponen bersama.
  return (
    // Adegan 3: ilustrasi persetujuan.
    <div className="absolute inset-0 flex items-center justify-center p-6">
      {/* Kartu. */}
      <div className="w-full max-w-sm rounded-2xl border border-neutral-200 bg-white p-5 shadow-lg">
        {/* Baris judul kartu. */}
        <div className="flex items-center justify-between gap-3">
          {/* Judul. */}
          <span className="text-sm font-bold text-neutral-900">Tinjau lamaran</span>
          {/* Lencana kuning "Belum dikirim". */}
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">Belum dikirim</span>
        </div>
        {/* Pratinjau draf: satu batang judul dan tiga batang isi. */}
        <div className="mt-4 rounded-xl bg-neutral-50 p-4">
          {/* Baris tiruan. */}
          <div className="h-2 w-3/4 rounded bg-neutral-300" />
          {/* Baris. */}
          <div className="mt-3 h-2 w-full rounded bg-neutral-200" />
          {/* Baris. */}
          <div className="mt-2 h-2 w-5/6 rounded bg-neutral-200" />
          {/* Baris. */}
          <div className="mt-2 h-2 w-2/3 rounded bg-neutral-200" />
        </div>
        {/* Baris aksi: keterangan dan tombol "Setujui" tiruan. */}
        <div className="mt-4 flex items-center justify-between gap-3 text-xs text-neutral-600">
          {/* Keterangan. */}
          <span>Periksa draf sebelum mengirim</span>
          {/* Tombol "Setujui" palsu (`<span>`, tidak bisa diklik). */}
          <span className="inline-flex items-center gap-1 rounded-lg bg-[#16150F] px-3 py-2 font-semibold text-white">
            {/* Tombol Setujui tiruan. */}
            <HIcons.Check className="h-3 w-3" /> Setujui
          </span>
        </div>
      </div>
    </div>
  );
}

// HiwTracking : ilustrasi langkah 4: tiga baris contoh ("Lamaran A", "Lamaran B", "Lamaran C") dengan status "Draf", "Menunggu",
// dan "Terkirim". Bukan data nyata.
function HiwTracking() {
  // Ilustrasi langkah 4 (Kirim sesuai situs): radar yang menyapu dengan tiga kartu "Lamaran A", "Lamaran B", "Lamaran C" berlabel Draf, Menunggu, dan Terkirim. Contoh visual saja, bukan data lamaran.
  return (
    // Adegan 4: ilustrasi pemantauan status.
    <div className="absolute inset-0 flex items-center justify-center">
      {/* Cahaya oranye kabur di latar. */}
      <div className="absolute w-72 h-72 bg-brand-orange/10 rounded-full blur-3xl animate-ambientGlow z-0" />
      {/* Wadah adegan 340x340. */}
      <div className="scene-viewport flex items-center justify-center z-10">
        {/* Lingkaran radar 220x220. */}
        <div className="relative w-[220px] h-[220px] flex items-center justify-center">
          {/* Cincin terluar. */}
          <div className="absolute inset-0 border border-neutral-200 rounded-full" />
          {/* Cincin tengah (`inset-8`). */}
          <div className="absolute inset-8 border border-neutral-200/70 rounded-full" />
          {/* Cincin dalam (`inset-16`). */}
          <div className="absolute inset-16 border border-neutral-200/40 rounded-full" />
          {/* Kerucut sapuan radar yang berputar (`animate-radarSpin`, src/styles.css baris 404; kelas `radar-cone` baris 378 membuat gradien kerucut). */}
          <div className="absolute inset-0 rounded-full radar-cone animate-radarSpin opacity-50 z-10" />
          {/* Titik pusat: ikon radar. */}
          <div className="relative z-20 w-10 h-10 bg-brand-dark rounded-full border-2 border-brand-orange flex items-center justify-center text-brand-orange shadow-[0_0_15px_rgba(217,116,26,0.4)]">
            {/* Ikon radar. */}
            <HIcons.Radar />
          </div>
          {/* Kartu "Lamaran A" berlabel Draf (posisi kiri atas). */}
          <div className="absolute top-[5%] left-[5%] w-24 bg-white border border-neutral-200 rounded-lg p-2 shadow-sm animate-pingTopLeft z-30">
            {/* Baris lamaran contoh A. */}
            <div className="flex justify-between items-center mb-1.5">
              {/* Nama. */}
              <span className="text-[8px] font-bold text-neutral-800">Lamaran A</span>
              {/* Status draf. */}
              <span className="text-[6px] font-bold px-1 rounded bg-blue-50 text-brand-blue uppercase">Draf</span>
            </div>
            {/* Bilah kemajuan kecil kartu A (sepertiga terisi); kartu lain memakai pola sama dengan lebar berbeda. */}
            <div className="h-1 w-full bg-neutral-100 rounded overflow-hidden"><div className="h-full w-1/3 bg-brand-blue" /></div>
          </div>
          {/* Kartu "Lamaran B" berlabel Menunggu (posisi kanan tengah). */}
          <div className="absolute top-[40%] -right-[5%] w-24 bg-white border border-neutral-200 rounded-lg p-2 shadow-sm animate-pingRight z-30">
            {/* Baris contoh B. */}
            <div className="flex justify-between items-center mb-1.5">
              {/* Nama. */}
              <span className="text-[8px] font-bold text-neutral-800">Lamaran B</span>
              {/* Status menunggu. */}
              <span className="text-[6px] font-bold px-1 rounded bg-orange-50 text-brand-orange uppercase">Menunggu</span>
            </div>
            {/* Batang kemajuan. */}
            <div className="h-1 w-full bg-neutral-100 rounded overflow-hidden"><div className="h-full w-2/3 bg-brand-orange" /></div>
          </div>
          {/* Kartu "Lamaran C" berlabel Terkirim (posisi kiri bawah). */}
          <div className="absolute bottom-[5%] left-[10%] w-24 bg-white border border-neutral-200 rounded-lg p-2 shadow-sm animate-pingBottomLeft z-30">
            {/* Baris contoh C. */}
            <div className="flex justify-between items-center mb-1.5">
              {/* Nama. */}
              <span className="text-[8px] font-bold text-neutral-800">Lamaran C</span>
              {/* Status terkirim. */}
              <span className="text-[6px] font-bold px-1 rounded bg-green-50 text-brand-green uppercase">Terkirim</span>
            </div>
            {/* Batang penuh. */}
            <div className="h-1 w-full bg-neutral-100 rounded overflow-hidden"><div className="h-full w-full bg-brand-green" /></div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * HowItWorks : bagian "Cara Kerja" (id `cara-kerja`): empat langkah di kiri (daftar dapat diklik) dan ilustrasi langkah
 * aktif di kanan, lalu tiga kartu jalur pengiriman di bawahnya. Selaras dengan alur Applify: lengkapi profil, cari
 * lowongan dan siapkan draf, tinjau dan setujui di /approvals, kirim sesuai situs.
 *
 * State: `activeStep` (0 sampai 3) menentukan langkah aktif dan ilustrasi yang dirender (`HiwUpload` sampai `HiwTracking`).
 * Timer: `timerRef` menyimpan id interval agar bisa dihentikan. `startTimer` membatalkan timer lama lalu memasang yang
 *   baru yang menaikkan langkah tiap 5000 ms (berputar kembali ke 0). `handleManualClick(idx)` mengganti langkah bila
 *   yang diklik berbeda dan memulai ulang timer supaya langkah pilihan pengguna tidak langsung tergeser.
 * Efek samping: `setInterval` di `window`; dibersihkan di fungsi pembersih efek saat komponen dilepas.
 * Kalau diubah: angka 5000 mengatur kecepatan; menghapus `startTimer()` dari klik membuat langkah pilihan pengguna
 *   bisa berganti beberapa detik kemudian oleh timer lama.
 * Tiga kartu jalur pengiriman di bawah bagian ini berisi teks yang dijaga tests/landingHonesty.test.ts; periksa tes itu sebelum mengubah kalimatnya.
 */
function HowItWorks() {
  // Data empat langkah (`id`, `title`, `desc`): `id` dipakai sebagai `key`, judul dan deskripsi ditampilkan di kolom kiri. Kalimat deskripsi dijaga tes tests/landingHonesty.test.ts, jadi ubah dengan hati-hati.
  const steps = [
    // Data langkah 1 (nomor, judul, penjelasan).
    { id: "01", title: "Lengkapi profil", desc: "Unggah CV PDF atau isi profilmu. Applify membantu membaca data CV untuk mengisi profil." },
    // Langkah 2.
    { id: "02", title: "Cari lowongan dan siapkan draf", desc: "Pilih lowongan, lalu minta AI membantu menyiapkan draf lamaran untuk kamu periksa." },
    // Langkah 3.
    { id: "03", title: "Tinjau dan setujui", desc: "Periksa draf di halaman Persetujuan. Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui." },
    // Langkah 4.
    { id: "04", title: "Kirim sesuai situs", desc: "Cara pengiriman bergantung pada situs lowongan. Lihat jalur pengiriman di bawah." },
  ];
    // `useRef<number | null>`: menyimpan id timer (angka) dari `window.setInterval`; `null` berarti belum ada timer. Berbeda dari state, mengubah ref tidak menggambar ulang.
  // State `activeStep` (0 sampai 3) = langkah yang terbuka; diubah oleh timer dan oleh klik. Kalau diubah: angka awal lain membuka langkah itu lebih dulu.
  const [activeStep, setActiveStep] = useState(0);
  // `timerRef` menyimpan id timer antar render tanpa memicu gambar ulang (beda dengan state). Tipe `<number | null>`: id angka dari `window.setInterval`, atau null saat belum ada timer. Kalau diubah: bila id disimpan di `useState`, tiap set memicu gambar ulang; bila di variabel biasa, nilainya hilang tiap render.
  const timerRef = useRef<number | null>(null);

    // Mulai atau mulai ulang timer pergantian langkah (selalu bersihkan timer lama dulu supaya tidak ada dua timer sekaligus).
  const startTimer = () => {
    // Bila sudah ada timer, hentikan dulu agar tidak ada dua timer berjalan bersamaan.
    if (timerRef.current) window.clearInterval(timerRef.current);
    // Pasang timer baru 5000 ms (5 detik) dan simpan id-nya di ref. Kalau diubah: angka 5000 harus sejalan dengan durasi animasi `animate-hiwProgress` (5s, src/styles.css baris 384), kalau tidak bilah kemajuan tidak sinkron dengan pergantian langkah.
    timerRef.current = window.setInterval(() => {
      // `(prev + 1) % steps.length` memutar 0, 1, 2, 3, 0, dan seterusnya.
      setActiveStep((prev) => (prev + 1) % steps.length);
    // Ganti langkah tiap 5 detik.
    }, 5000);
  };

  // Efek yang memasang pewaktu otomatis.
  useEffect(() => {
    // Mulai timer saat komponen pertama kali dipasang.
    startTimer();
    // Pembersih: hentikan timer saat komponen dilepas. Kalau diubah: tanpa ini timer tetap berjalan setelah pengguna meninggalkan beranda.
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
        // Catatan: daftar dependensi efek ini sengaja kosong (efek hanya jalan sekali saat pertama dipasang); baris peringatan
        // lint di bawah ini meredam keluhan bahwa `startTimer` tidak tercantum di dependensi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

    // Dipanggil saat satu langkah diklik. Bila yang diklik sudah aktif, tidak melakukan apa pun.
  const handleManualClick = (idx: number) => {
    // Pindah ke langkah yang diklik lalu ulang timer dari nol agar langkah itu tampil penuh 5 detik. Cara lain yang hasilnya sama: guard `if (idx === activeStep) return;` di awal. Kalau diubah: tanpa `startTimer()` timer lama tetap berjalan dan langkah bisa berganti sesaat setelah diklik.
    if (idx !== activeStep) { setActiveStep(idx); startTimer(); }
  };

    // JSX di bawah: judul bagian, kolom langkah (langkah aktif dibuka dengan transisi tinggi baris grid), kolom ilustrasi
    // yang merender satu `Hiw*` sesuai `activeStep`, lalu tiga kartu jalur pengiriman.
  return (
    // Bagian muncul saat digulir.
    <ScrollReveal>
      {/* Bagian #cara-kerja: `id` menjadi target anchor dari menu. */}
      <section id="cara-kerja" className="w-full py-20 relative overflow-hidden bg-brand-paper">
        {/* Judul bagian. */}
        <div className="text-center max-w-2xl mx-auto mb-16 relative z-10 px-4">
          {/* Label bagian. */}
          <p className="text-xs uppercase tracking-[0.22em] text-brand-blue font-bold">Cara Kerja</p>
          {/* Judul. */}
          <h2 className="mt-3 font-display text-3xl md:text-5xl font-extrabold tracking-tight text-neutral-900">Empat langkah menyiapkan lamaran.</h2>
          {/* Pengantar. */}
          <p className="mt-4 text-neutral-500 text-sm md:text-base max-w-lg mx-auto">Applify membantu mencari lowongan dan menyiapkan draf. Kamu tetap memeriksa dan menyetujui lamaran sebelum pengiriman.</p>
        </div>

        {/* Grid 12 kolom di layar lg: kolom kiri 5 untuk daftar langkah, kolom kanan 7 untuk ilustrasi. */}
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center relative z-10 px-4 md:px-8">
          {/* Kolom kiri: daftar langkah. */}
          <div className="lg:col-span-5 flex flex-col justify-center space-y-4">
            {/* Satu kartu per langkah lewat `steps.map`. */}
            {steps.map((step, idx) => {
              // `isActive`: true bila langkah ini sedang terbuka.
              const isActive = activeStep === idx;
              // Elemen yang dikembalikan di bawah punya `onClick` tetapi tidak punya `role` atau `tabIndex`, sehingga tidak dapat difokus dengan keyboard. Kekurangan aksesibilitas ini ada di landing yang dipertahankan dengan desain aslinya.
              return (
                // key unik per langkah.
                // onClick: Klik langkah memilihnya secara manual.
                // className: Kelas kartu langkah.
                <div
                  key={step.id}
                  onClick={() => handleManualClick(idx)}
                  className={`relative group cursor-pointer p-4 rounded-2xl transition-all duration-300 ease-out border-2 ${
                    // Gaya aktif dan tidak aktif.
                    isActive ? "bg-white border-transparent shadow-[0_8px_30px_rgb(0,0,0,0.04)] scale-100" : "bg-transparent border-transparent hover:bg-neutral-100/50 scale-[0.98]"
                  // Akhir template string.
                  }`}
                >
                  {/* Penunjuk panah kecil di sisi kanan kartu aktif; render bersyarat `&&`. */}
                  {isActive && <div className="hidden lg:block absolute top-1/2 left-full w-8 h-[2px] bg-brand-blue/20 animate-lineShoot origin-left z-0" />}
                  {/* Isi kartu: nomor dan teks berdampingan. */}
                  <div className="flex items-start gap-4">
                    {/* Nomor langkah (01 sampai 04) berfont monospace. */}
                    <span className={`font-mono text-xl sm:text-2xl font-extrabold transition-colors mt-0.5 ${isActive ? "text-brand-blue" : "text-neutral-300"}`}>{step.id}.</span>
                    {/* Kolom judul dan deskripsi. */}
                    <div className="flex-1">
                      {/* Judul langkah. */}
                      <h3 className={`font-display text-lg sm:text-xl font-bold leading-tight transition-colors ${isActive ? "text-neutral-900" : "text-neutral-500"}`}>{step.title}</h3>
                      {/* Deskripsi yang membuka halus: baris grid beralih antara `grid-rows-[1fr]` (terbuka) dan `grid-rows-[0fr]` (tertutup) dengan transisi 500 ms. Cara lain: animasi `max-height`; teknik grid-rows dipilih karena tinggi isi tidak perlu diketahui lebih dulu (alasan pasti tidak tercatat di kode). */}
                      <div className={`grid transition-all duration-500 ease-in-out overflow-hidden ${isActive ? "grid-rows-[1fr] mt-2 opacity-100" : "grid-rows-[0fr] mt-0 opacity-0"}`}>
                        {/* Penjelasan langkah. */}
                        <p className="font-sans text-sm text-neutral-600 leading-relaxed pr-4 min-h-0">{step.desc}</p>
                      </div>
                    </div>
                  </div>
                  {/* Bilah kemajuan 5 detik di dasar kartu aktif. `key={`progress-${activeStep}`}` pada elemen dalamnya memaksa React membuat ulang elemen tiap langkah berganti, sehingga animasi `animate-hiwProgress` mulai dari nol. */}
                  {isActive && (
                    // Batang waktu di bawah langkah aktif.
                    <div className="absolute bottom-0 left-4 right-4 h-[2px] bg-neutral-100 rounded-full overflow-hidden">
                      {/* key berganti membuat animasi batang mulai dari nol. */}
                      <div className="h-full bg-brand-blue animate-hiwProgress origin-left" key={`progress-${activeStep}`} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Kolom kanan: bingkai ilustrasi. */}
          <div className="lg:col-span-7 relative w-full aspect-square sm:aspect-auto sm:h-[450px] flex items-center justify-center bg-white/60 border border-white backdrop-blur-md rounded-[3rem] shadow-[0_20px_60px_-15px_rgba(0,0,0,0.05)] overflow-hidden">
            {/* Lapisan isi ilustrasi. */}
            <div className="absolute inset-0 w-full h-full">
              {/* Hanya satu ilustrasi yang dipasang sesuai `activeStep`. `key` unik (scene0 sampai scene3) memaksa pemasangan ulang supaya animasi mulai dari awal. */}
              {activeStep === 0 && <HiwUpload key="scene0" />}
              {/* Adegan sesuai langkah aktif: kedua. */}
              {activeStep === 1 && <HiwAgent key="scene1" />}
              {/* Ketiga. */}
              {activeStep === 2 && <HiwApproval key="scene2" />}
              {/* Keempat. */}
              {activeStep === 3 && <HiwTracking key="scene3" />}
            </div>
          </div>
        </div>
        {/* Tiga kartu penjelas jalur pengiriman di bawah ilustrasi; kalimatnya dijaga tes tests/landingHonesty.test.ts. */}
        <div className="mx-auto mt-10 grid max-w-6xl gap-4 px-4 md:grid-cols-3 md:px-8">
          {/* Kartu jalur 1: situs karier perusahaan. */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-5">
            {/* Judul jalur 1. */}
            <h3 className="font-display font-bold text-neutral-900">Situs karier perusahaan</h3>
            {/* Penjelasan: agen server. */}
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">Untuk situs yang didukung seperti Greenhouse dan Workable, agen server mengisi dan mengirim lamaran setelah kamu menekan Setujui.</p>
          </div>
          {/* Kartu jalur 2: portal akun pelamar. */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-5">
            {/* Judul jalur 2. */}
            <h3 className="font-display font-bold text-neutral-900">Portal akun pelamar</h3>
            {/* Penjelasan: ekstensi browser. */}
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">Untuk JobStreet, Glints, Kalibrr, dan Dealls, Ekstensi Browser di laptop dengan Chrome atau Edge mengisi formulir lalu mengirimnya sesudah kamu menyetujui. Bila ada CAPTCHA atau kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Ashby, Lever, dan SmartRecruiters juga langsung dikerjakan ekstensi karena sering menampilkan CAPTCHA ke agen server.</p>
          </div>
          {/* Kartu jalur 3: lamaran lewat email. */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-5">
            {/* Judul jalur 3. */}
            <h3 className="font-display font-bold text-neutral-900">Lamaran lewat email</h3>
            {/* Penjelasan: email. */}
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">Setelah Setujui, pilih Kirim lewat Email di halaman Persetujuan, isi alamat rekruter, lalu konfirmasi. Email baru terkirim dari akun Gmail yang sudah kamu hubungkan sesudah konfirmasi itu.</p>
          </div>
        </div>
      </section>
    </ScrollReveal>
  );
}

/* ─────────────────────────  Capabilities bento  ───────────────────────── */

/**
 * CapabilitiesBento : bagian "Fitur" (id `fitur`, judul "Bukan job board biasa.") berisi kartu fitur gaya bento.
 * Memakai `BentoCard` untuk kartu kecil dan `RadarMini` untuk ilustrasi radar skill. Kartu "Golden Window Sniper" berlabel
 * "Segera hadir" dan teksnya menyebut belum tersedia (rencana, bukan fitur jalan); jangan ubah menjadi klaim tersedia.
 * Kalau diubah: tests/planInfo.test.ts dan tests/skillRadar.test.ts memeriksa teks kartu ini (mis. label rencana dan
 * kalimat bahwa peta skill memakai patokan perkiraan di bidang teknologi).
 */
function CapabilitiesBento() {
  return (
    // Bagian muncul dengan sedikit jeda.
    <ScrollReveal delay={50}>
      {/* Bagian #fitur: `id` menjadi target anchor dari menu. */}
      <section id="fitur" className="mx-auto max-w-7xl px-4 py-20 md:px-8">
        {/* Judul bagian. */}
        <div className="text-center max-w-2xl mx-auto">
          {/* Label bagian fitur. */}
          <p className="text-xs uppercase tracking-[0.22em] text-[#1C9656] font-bold">Kapabilitas</p>
          {/* Judul. */}
          <h2 className="mt-3 font-display text-3xl md:text-5xl font-extrabold tracking-tight">Bukan job board biasa.</h2>
          {/* Pengantar. */}
          <p className="mt-4 text-muted-foreground">Fitur untuk membantu kamu menyiapkan dan mengelola lamaran.</p>
        </div>

        {/* Grid empat kolom di layar md dengan tinggi baris tetap 230px (`md:auto-rows-[230px]`); kartu besar menempati 2x2 sel. */}
        <div className="mt-12 grid gap-4 md:grid-cols-4 md:auto-rows-[230px]">
          {/* Hero cell 2x2 — draf lamaran */}
          <div className="md:col-span-2 md:row-span-2 glass rounded-3xl p-7 relative overflow-hidden flex flex-col">
            {/* Lencana "Bantuan AI". */}
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#0A5BE0] px-3 py-1 text-xs font-bold text-white">
              {/* Label kartu. */}
              Bantuan AI
            </span>
            {/* Kotak ikon Brain. */}
            <div className="mt-5 h-12 w-12 rounded-xl bg-[#16150F] grid place-items-center text-[#D2F801]">
              {/* Ikon otak. */}
              <Brain className="h-6 w-6" />
            </div>
            {/* Judul kartu besar. */}
            <h3 className="mt-4 font-display text-2xl font-extrabold leading-tight">Draf lamaran berbantuan AI</h3>
            {/* Paragraf penjelasan. */}
            <p className="mt-2 text-sm text-muted-foreground leading-snug">
              {/* Isi: draf bisa ditinjau dan diubah. */}
              Gunakan profil dan informasi lowongan untuk menyiapkan draf yang bisa kamu tinjau dan ubah.
            </p>
            {/* Pratinjau draf tiruan di dasar kartu; `mt-auto` mendorongnya ke bawah. */}
            <div className="mt-auto pt-5 space-y-2.5">
              {/* Kotak pratinjau draf. */}
              <div className="rounded-xl border-2 border-[color:var(--border)] bg-[#FBF9F2] p-3">
                {/* Judul contoh draf. */}
                <p className="text-xs font-semibold text-neutral-700">Draf lamaran</p>
                {/* Baris tiruan. */}
                <div className="mt-2 h-2 w-3/4 rounded bg-neutral-300" />
                {/* Baris. */}
                <div className="mt-2 h-2 w-full rounded bg-neutral-200" />
                {/* Baris. */}
                <div className="mt-2 h-2 w-5/6 rounded bg-neutral-200" />
              </div>
              {/* Baris keterangan "Bisa ditinjau sebelum diajukan" dengan ikon centang. */}
              <div className="flex items-center gap-2 text-sm font-semibold text-[#1C9656]">
                {/* Penegasan bisa ditinjau. */}
                <Check className="h-4 w-4" aria-hidden="true" /> Bisa ditinjau sebelum diajukan
              </div>
            </div>
          </div>

          {/* Kartu kecil (komponen BentoCard): ikon, lencana, judul, deskripsi, dan warna aksen dikirim lewat props. */}
          <BentoCard icon={Check} badge="Kendali ada padamu" badgeTone="#16150F" title="Persetujuan sebelum kirim" desc="Periksa lamaran dan tekan Setujui sebelum pengiriman dimulai." accent="#1C9656" />
          {/* Kartu Golden Window Sniper ditandai segera hadir karena fiturnya belum ada di kode backend maupun worker; tes tests/planInfo.test.ts menjaga label ini dan gagal bila kata golden muncul di backend atau worker. */}
          <BentoCard icon={Zap} badge="Segera hadir" badgeTone="#0A5BE0" title="Golden Window Sniper" desc="Rencana fitur: memantau lowongan baru agar kamu bisa melamar lebih awal. Belum tersedia." accent="#D9741A" />

          {/* Wide cell 2x1 — Skill Radar with mini radar */}
          <div className="md:col-span-2 glass rounded-3xl p-6 flex items-center gap-5">
            {/* Kolom teks kartu Skill Radar. */}
            <div className="flex-1">
              {/* Label kartu Skill Radar. */}
              <span className="inline-flex items-center rounded-full bg-[#16150F] px-3 py-1 text-xs font-bold text-[#D2F801]">Profil</span>
              {/* Judul. */}
              <h3 className="mt-3 font-display text-xl font-bold">Skill Radar</h3>
              {/* Penjelasan. */}
              <p className="mt-1.5 text-sm text-muted-foreground leading-snug">Bandingkan skill profilmu dengan patokan perkiraan di enam bidang teknologi.</p>
            </div>
            {/* RadarMini: ilustrasi radar kecil dekoratif di kanan kartu. */}
            <RadarMini />
          </div>
        </div>
      </section>
    </ScrollReveal>
  );
}

/**
 * BentoCard : satu kartu fitur kecil.
 *
 * Params : `icon` (komponen ikon, dinamai ulang `Icon` agar bisa dipakai sebagai tag), `badge` (teks lencana),
 *   `badgeTone` (warna lencana), `title`, `desc`, `accent` (warna ikon). Tipe `any` pada `icon` melonggarkan pengecekan TypeScript.
 * Return : <div> kaca berisi lencana, ikon, judul, dan deskripsi.
 */
function BentoCard({ icon: Icon, badge, badgeTone, title, desc, accent }: { icon: any; badge: string; badgeTone: string; title: string; desc: string; accent: string }) {
  // Kartu kaca: naik 4px saat disorot kursor (`hover:-translate-y-1` dengan transisi).
  return (
    // Kartu fitur.
    <div className="glass rounded-3xl p-6 overflow-hidden hover:-translate-y-1 transition-transform duration-300">
      {/* Lencana: warna latar dari prop `badgeTone` lewat `style` inline. */}
      <span className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold text-white" style={{ background: badgeTone }}>{badge}</span>
      {/* Kotak ikon: warna latar dari prop `accent` lewat `style` inline. */}
      <div className="mt-3.5 h-11 w-11 rounded-xl grid place-items-center text-white" style={{ background: accent }}>
        {/* Ikon dirender dari komponen yang dikirim lewat prop `icon` (diganti nama menjadi `Icon` berhuruf besar saat destructuring). */}
        <Icon className="h-5 w-5" />
      </div>
      {/* Judul kartu dari prop `title`. */}
      <h3 className="mt-3.5 font-display text-lg font-bold leading-tight">{title}</h3>
      {/* Deskripsi kartu dari prop `desc`. */}
      <p className="mt-1.5 text-sm text-muted-foreground leading-snug">{desc}</p>
    </div>
  );
}

/* ─────────────────────────  Impact pillars + SDG  ───────────────────────── */

// Lima Tujuan Pembangunan Berkelanjutan (SDG) yang disebut di ImpactPillars: nomor (8, 10, 5, 9, 4), nama Inggris,
// dan warna kotak. Hanya daftar tampilan; mengubah isinya tidak mengubah fitur apa pun.
// Lima SDG: `n` nomor tujuan, `label` nama (bahasa Inggris), `color` warna latar kotak. Warna dan nomor ditulis tangan; kotak ini bukan gambar logo resmi PBB.
const sdgs = [
  // SDG 8: nomor, nama, dan warna resmi.
  { n: 8, label: "Decent Work & Economic Growth", color: "#A21942" },
  // SDG 10.
  { n: 10, label: "Reduced Inequalities", color: "#DD1367" },
  // SDG 5.
  { n: 5, label: "Gender Equality", color: "#FF3A21" },
  // SDG 9.
  { n: 9, label: "Industry & Innovation", color: "#FD6925" },
  // SDG 4.
  { n: 4, label: "Quality Education", color: "#C5192D" },
];

/**
 * ImpactPillars : bagian "Dampak" (id `dampak`, judul "Dibangun di atas dua pilar."): dua `PillarCard` (Pilar Ekonomi dan
 * Pilar Sosial) lalu deretan kotak SDG dari array `sdgs`. Teksnya menyebut misi Applify berkaitan dengan SDG, bukan klaim capaian terukur.
 */
function ImpactPillars() {
  return (
    // Bagian muncul saat digulir.
    <ScrollReveal>
      {/* Bagian #dampak: latar putih dengan garis tepi atas-bawah. */}
      <section id="dampak" className="bg-white border-y border-[color:var(--border)]">
        {/* Wadah isi. */}
        <div className="mx-auto max-w-7xl px-4 py-20 md:px-8">
          {/* Judul bagian. */}
          <div className="text-center max-w-2xl mx-auto">
            {/* Label bagian dampak. */}
            <p className="text-xs uppercase tracking-[0.22em] text-[#0A5BE0] font-bold">Misi & Dampak</p>
            {/* Judul. */}
            <h2 className="mt-3 font-display text-3xl md:text-5xl font-extrabold tracking-tight">Dibangun di atas dua pilar.</h2>
            {/* Pengantar. */}
            <p className="mt-4 text-muted-foreground">Keberlanjutan yang kami perjuangkan: ekonomi yang produktif dan masyarakat yang setara.</p>
          </div>

          {/* Grid dua kolom untuk dua kartu pilar. */}
          <div className="mt-12 grid gap-6 md:grid-cols-2">
            {/* Kartu pilar ekonomi: `tone` (warna), `tag` (label kecil), `title`, `points` (larik string), dan `icon` (komponen ikon). */}
            {/* tone: Warna pilar pertama. */}
            {/* tag: Label. */}
            {/* title: Judul. */}
            {/* points: Daftar poin (array). */}
            {/* icon: Ikon. */}
            <PillarCard
              tone="#0A5BE0"
              tag="Pilar Ekonomi"
              title="Produktivitas & peluang kerja"
              points={[
                // Poin 1.
                "Cari lowongan dari sumber yang tersedia di Applify.",
                // Poin 2.
                "Siapkan draf lamaran dengan bantuan AI.",
                // Poin 3.
                "Pantau status lamaran dalam satu tempat.",
              ]}
              icon={TrendingUp}
            />
            {/* Kartu pilar sosial dengan props yang sama. */}
            {/* tone: Warna pilar kedua. */}
            {/* tag: Label. */}
            {/* title: Judul. */}
            {/* points: Daftar poin. */}
            {/* icon: Ikon. */}
            <PillarCard
              tone="#D9741A"
              tag="Pilar Sosial"
              title="Kesetaraan & inklusi"
              points={[
                // Poin 1.
                "Gunakan profil dan pengalamanmu untuk menyiapkan draf.",
                // Poin 2.
                "Tinjau lamaran sebelum memberi persetujuan.",
                // Poin 3.
                "Mulai dengan fitur paket Free yang tersedia.",
              ]}
              icon={Scale}
            />
          </div>

          {/* SDG band */}
          {/* Pita gelap berisi logo SDG. */}
          <div className="mt-10 rounded-3xl bg-[#16150F] p-7 md:p-9 text-center">
            {/* Judul pita. */}
            <p className="text-xs uppercase tracking-[0.22em] text-[#D2F801] font-bold">Selaras dengan SDGs</p>
            {/* Penjelasan kaitan dengan tujuan pembangunan berkelanjutan (SDG). */}
            <p className="mt-2 text-[#C9C4B2] text-sm max-w-2xl mx-auto">Misi Applify berkaitan dengan Tujuan Pembangunan Berkelanjutan PBB.</p>
            {/* Baris logo SDG yang boleh turun baris (`flex-wrap`). */}
            <div className="mt-7 flex flex-wrap justify-center gap-4">
              {/* Satu kotak per SDG dari larik `sdgs`; `key={s.n}` memakai nomor SDG yang unik. */}
              {sdgs.map((s) => (
                // Satu kotak per SDG.
                <div key={s.n} className="group flex flex-col items-center gap-2 w-28">
                  {/* Kotak berwarna dengan nomor SDG; warna dari `s.color` lewat `style` inline. */}
                  <div className="h-16 w-16 rounded-2xl grid place-items-center text-white font-display font-extrabold text-2xl shadow-lg group-hover:scale-105 transition" style={{ background: s.color }}>
                    {/* Nomor SDG. */}
                    {s.n}
                  </div>
                  {/* Nama SDG di bawah kotak. */}
                  <p className="text-[11px] leading-tight text-[#C9C4B2]">{s.label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </ScrollReveal>
  );
}

/**
 * PillarCard : kartu pilar dampak dengan label (`tag`), judul, dan daftar poin (`points`, array teks dirender per baris).
 * Params : `tone` (warna aksen), `tag`, `title`, `points`, `icon` (komponen ikon).
 */
function PillarCard({ tone, tag, title, points, icon: Icon }: { tone: string; tag: string; title: string; points: string[]; icon: any }) {
  return (
    // Kartu pilar: tepi tebal dan latar krem.
    <div className="rounded-3xl border-2 border-[color:var(--border)] bg-[#FBF9F2] p-7">
      {/* Kepala kartu: kotak ikon dan judul berdampingan. */}
      <div className="flex items-center gap-3">
        {/* Kotak ikon: warna latar dari prop `tone` lewat `style` inline. */}
        <div className="h-12 w-12 rounded-2xl grid place-items-center text-white" style={{ background: tone }}>
          {/* Ikon pilar dari props. */}
          <Icon className="h-6 w-6" />
        </div>
        {/* Kolom teks. */}
        <div>
          {/* Label kecil kapital (prop `tag`) berwarna `tone`. */}
          <p className="text-xs uppercase tracking-wider font-bold" style={{ color: tone }}>{tag}</p>
          {/* Judul pilar. */}
          <h3 className="font-display text-xl font-bold">{title}</h3>
        </div>
      </div>
      {/* Daftar poin kartu. */}
      <ul className="mt-5 space-y-3">
        {/* Satu `<li>` per poin lewat `points.map`; `key={p}` aman karena teks poin unik dalam satu kartu. */}
        {points.map((p) => (
          // Satu butir per poin.
          <li key={p} className="flex items-start gap-2.5 text-sm">
            {/* Penanda butir berbentuk belah ketupat: kotak 2x2 yang diputar 45 derajat (`rotate-45`), warna dari `tone`; menggantikan bullet bawaan. */}
            <span className="mt-1.5 h-2 w-2 rotate-45 shrink-0" style={{ background: tone }} />
            {/* Teks poin. */}
            <span className="text-foreground/80">{p}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ─────────────────────────  Green Career spotlight  ───────────────────────── */

/**
 * GreenCareerSpotlight : kartu sorotan fitur Green Career Track (label "Terbuka untuk semua paket") dengan tombol ajakan.
 *
 * Params : `authLink`. Tombol memakai pola `search={authLink === "/login" ? { mode: "daftar" } : undefined}` seperti
 *   bagian lain: pengunjung diarahkan ke pendaftaran, pengguna login ke dashboard.
 * Kalau diubah: kalimat "Terbuka untuk semua paket" dicek tests/planInfo.test.ts; fitur Green Career sendiri ada di src/routes/green-career.tsx.
 */
function GreenCareerSpotlight({ authLink }: { authLink: string }) {
  return (
    // Bagian muncul saat digulir.
    <ScrollReveal>
      {/* Bagian Green Career: wadah dengan padding. */}
      <section className="mx-auto max-w-7xl px-4 py-20 md:px-8">
        {/* Kartu besar bertepi tebal; latar gradien hijau 135 derajat (#1C9656 ke #0F6B3D) lewat `style` inline karena nilai gradien tidak ditulis sebagai kelas Tailwind. */}
        <div className="relative overflow-hidden rounded-3xl border-2 border-[color:var(--border)] text-white p-8 md:p-12" style={{ background: "linear-gradient(135deg, #1C9656 0%, #0F6B3D 100%)" }}>
          {/* Cahaya lime kabur di pojok (dekorasi). */}
          <div className="absolute -top-16 -right-16 h-56 w-56 rounded-full bg-[#D2F801]/20 blur-3xl" aria-hidden="true" />
          {/* Grid dua kolom di layar lg: teks di kiri, kartu informasi di kanan. */}
          <div className="relative grid gap-8 lg:grid-cols-[1.1fr_0.9fr] items-center">
            {/* Kolom kiri: lencana, judul, paragraf, chip, dan tombol. */}
            <div>
              {/* Lencana "Terbuka untuk semua paket": teks ini dijaga tes tests/planInfo.test.ts agar tidak diganti dengan lencana premium. */}
              <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wider">
                {/* Label: fitur karier hijau untuk semua paket. */}
                <Leaf className="h-3.5 w-3.5" /> Terbuka untuk semua paket
              </span>
              {/* Judul bagian Green Career. */}
              <h2 className="mt-5 font-display text-3xl md:text-4xl font-extrabold leading-tight">Green Career Track</h2>
              {/* Paragraf penjelas isi Green Career. */}
              <p className="mt-4 text-white/85 leading-relaxed max-w-lg">
                {/* Penjelasan isi fitur. */}
                Lihat lowongan karier hijau, ringkasan perusahaan, dan asesmen kesiapan yang berkaitan dengan posisi.
              </p>
              {/* Baris chip fitur yang boleh turun baris. */}
              <div className="mt-7 flex flex-wrap gap-3">
                {/* Tiga chip dari larik string yang dipetakan; `key={t}` memakai teks yang unik. */}
                {["Lowongan karier hijau", "Ringkasan perusahaan", "Asesmen kesiapan"].map((t) => (
                  // Satu label per topik.
                  <span key={t} className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3.5 py-1.5 text-sm font-medium">
                    {/* Ikon centang dan teks. */}
                    <Check className="h-3.5 w-3.5 text-[#D2F801]" /> {t}
                  </span>
                ))}
              </div>
              {/* Tombol ajakan ke Green Career lewat `authLink`; pola `search` sama seperti tombol Daftar di Navbar. */}
              {/* to: Tujuan tombol. */}
              {/* search: Mode daftar untuk pengunjung. */}
              {/* className: Kelas tampilan. */}
              <Link
                to={authLink}
                search={authLink === "/login" ? { mode: "daftar" } : undefined}
                className="mt-8 inline-flex h-11 items-center rounded-xl bg-[#D2F801] px-6 text-sm font-semibold text-[#16150F] hover:opacity-90 transition"
              >
                {/* Teks tombol. */}
                Jelajahi Green Career <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </div>
            {/* Kolom kanan: kartu informasi. */}
            <div className="relative">
              {/* Kartu kaca transparan dengan blur latar. */}
              <div className="rounded-2xl bg-white/10 border border-white/15 p-5 backdrop-blur-sm">
                {/* Judul kartu samping. */}
                <p className="text-sm font-semibold">Informasi karier hijau</p>
                {/* Tiga baris informasi dari larik string; `key={label}` unik. */}
                {["Lowongan", "Profil perusahaan", "Asesmen kesiapan"].map((label) => (
                  // Satu baris informasi: kotak centang dan teks.
                  <div key={label} className="mt-4 flex items-center gap-3 rounded-xl bg-white/10 p-3">
                    {/* Kotak centang lime. */}
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#D2F801] text-[#16150F]">
                      {/* Ikon centang. */}
                      <Check className="h-4 w-4" aria-hidden="true" />
                    </span>
                    {/* Nama butir. */}
                    <span className="text-sm font-medium">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </ScrollReveal>
  );
}

/* ─────────────────────────  Jalur pengiriman  ───────────────────────── */

/**
 * SubmissionPaths : tiga kartu yang menjelaskan cara lamaran dikirim menurut jenis situs: (1) situs karier perusahaan
 * oleh agen server, (2) portal akun pelamar oleh Ekstensi Browser setelah pengguna menyetujui, (3) lamaran lewat email
 * setelah konfirmasi. Array `paths` berisi judul dan teks tiap kartu, dirender lewat `.map`.
 * Ini sama dengan perilaku di backend dan worker (persetujuan di /approvals lebih dulu, lalu jalur kirim). Teks kartu
 * dijaga ketat oleh tests/landingHonesty.test.ts dan tests/extensionFirstAts.test.ts; ubah kalimat hanya bersama tesnya.
 */
function SubmissionPaths() {
  // Tiga jalur pengiriman sebagai larik `{ title, body }`. Isi `body` dibandingkan kata demi kata oleh tes tests/landingHonesty.test.ts, jadi ubah dengan hati-hati.
  const paths = [
    {
      // Jalur 1: judul.
      title: "Situs karier perusahaan",
      // Penjelasan.
      body: "Untuk Greenhouse, Workable, dan situs yang didukung, agen server mengisi formulir lalu mengirim setelah kamu menekan Setujui.",
    },
    {
      // Jalur 2: judul.
      title: "Portal akun pelamar",
      // Penjelasan.
      body: "Untuk JobStreet, Glints, Kalibrr, dan Dealls, Ekstensi Browser di laptop dengan Chrome atau Edge mengisi formulir lalu mengirimnya sesudah kamu menyetujui. Bila ada CAPTCHA atau kolom wajib yang belum terjawab, ekstensi berhenti; kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi. Ashby, Lever, dan SmartRecruiters juga langsung dikerjakan ekstensi karena sering menampilkan CAPTCHA ke agen server.",
    },
    {
      // Jalur 3: judul.
      title: "Lamaran lewat email",
      // Penjelasan.
      body: "Setelah Setujui, pilih Kirim lewat Email di halaman Persetujuan, isi alamat rekruter, lalu konfirmasi. Email baru terkirim dari akun Gmail yang sudah kamu hubungkan sesudah konfirmasi itu.",
    },
  ];
  return (
    // Bagian muncul saat digulir.
    <ScrollReveal delay={100}>
      {/* Bagian jalur pengiriman. */}
      <section className="mx-auto max-w-7xl px-4 py-20 md:px-8">
        {/* Judul bagian. */}
        <div className="text-center max-w-2xl mx-auto">
          {/* Label. */}
          <p className="text-xs uppercase tracking-[0.22em] text-[#0A5BE0] font-bold">Kamu tetap memegang kendali</p>
          {/* Judul. */}
          <h2 className="mt-3 font-display text-3xl md:text-5xl font-extrabold tracking-tight">Cara pengiriman mengikuti situs lowongan.</h2>
          {/* Penegasan tidak ada kiriman tanpa persetujuan. */}
          <p className="mt-4 text-muted-foreground text-sm">Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui di halaman Persetujuan.</p>
        </div>
        {/* Grid tiga kolom di layar md. */}
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {/* Satu kartu per jalur lewat `paths.map`; `key={path.title}` unik. */}
          {paths.map((path) => (
            // Kartu kaca satu jalur.
            <div key={path.title} className="glass rounded-3xl p-6">
              {/* Kotak ikon gelap berisi centang lime. */}
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-[#16150F] text-[#D2F801]">
                {/* Ikon centang. */}
                <Check className="h-5 w-5" aria-hidden="true" />
              </div>
              {/* Judul jalur. */}
              <h3 className="mt-4 font-display text-lg font-bold">{path.title}</h3>
              {/* Isi penjelasan jalur. */}
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{path.body}</p>
            </div>
          ))}
        </div>
      </section>
    </ScrollReveal>
  );
}

/* ─────────────────────────  Pricing  ───────────────────────── */

/**
 * Pricing : bagian "Harga" (id `harga`): tiga kartu paket Free, Pro, dan Kampus.
 *
 * Params : `authLink`. Data: `tiers` (nama, harga, satuan, fitur, penanda populer, fitur rencana).
 * Cabang tombol per paket: Free memakai tag <a> biasa ke "/login?mode=daftar" (atau ke dashboard bila sudah login);
 *   Pro, bila `isBillingEnabled()` mati, menampilkan teks "Belum dibuka selama uji coba" tanpa tombol; selain itu
 *   (Pro dengan penagihan aktif, dan Kampus) memakai <Link>: Kampus ke /waitinglist ("Hubungi Kami"), Pro ke /subscription ("Pilih Paket").
 * Data: `FREE_FEATURES`, `PRO_FEATURES`, `PLANNED_FEATURES` dari src/lib/planInfo.ts. Harga Pro "Rp 69.000 /bulan" dan
 *   Kampus "Hubungi kami" ditulis tetap di sini dan dicocokkan tests/planInfo.test.ts dengan `PLAN_PRICE` di planInfo.ts.
 * Kalau diubah: ubah harga di dua tempat (di sini dan di planInfo.ts), kalau tidak tes gagal dan angka antar halaman berbeda.
 */
function Pricing({ authLink }: { authLink: string }) {
    // Tipe `Array<{ ...; popular?: boolean; planned?: string[] }>`: tiap elemen punya nama, harga, satuan, daftar fitur;
    // tanda `?` berarti properti itu opsional.
  const tiers: Array<{ name: string; price: string; per: string; popular?: boolean; features: string[]; planned?: string[] }> = [
    // Paket Free: fitur dari `FREE_FEATURES` (src/lib/planInfo.ts).
    { name: "Free", price: "Gratis", per: "selamanya", features: FREE_FEATURES },
    // Paket Pro: harga Rp 69.000 per bulan (tes tests/planInfo.test.ts memeriksa teks harganya); `planned` adalah daftar fitur yang belum tersedia, ditampilkan terpisah di kartu.
    // CATATAN SIDANG: harga Pro Rp 69.000 ditulis di dua tempat: di sini (beranda) dan di PLAN_PRICE pada src/lib/subscriptionStore.ts. Kalau harga berubah dan hanya satu yang diganti, dua halaman menampilkan harga berbeda. Cara memperbaiki: beranda mengambil label dari PLAN_PRICE.
    { name: "Pro", price: "Rp 69.000", per: "/bulan", popular: true, features: PRO_FEATURES, planned: PLANNED_FEATURES },
    // Paket Kampus: tanpa harga ("Hubungi kami") karena tarifnya tidak tercatat; fiturnya satu kalimat.
    { name: "Kampus", price: "Hubungi kami", per: "", features: ["Hubungi tim Applify untuk membahas kebutuhan kampus."] },
  ];
    // JSX di bawah: judul bagian, lalu `tiers.map(...)` membuat satu kartu per paket (kartu populer diberi tampilan berbeda).
    // Komentar di dalam JSX pada blok tombol sudah menjelaskan alasan tombol Free dan Pro dibedakan.
  return (
    <ScrollReveal delay={100}>
      {/* Bagian harga; id dipakai tautan menu. */}
      <section id="harga" className="mx-auto max-w-7xl px-4 py-20 md:px-8">
        {/* Judul bagian harga. */}
        <div className="text-center max-w-2xl mx-auto">
          {/* Label. */}
          <p className="text-xs uppercase tracking-[0.22em] text-[#0A5BE0] font-bold">Harga</p>
          {/* Judul. */}
          <h2 className="mt-3 font-display text-3xl md:text-5xl font-extrabold tracking-tight">Mulai gratis, upgrade saat siap.</h2>
        </div>
        {/* Grid tiga kolom; `md:items-stretch` menyamakan tinggi kartu. */}
        <div className="mt-12 grid gap-6 md:grid-cols-3 md:items-stretch">
          {/* Satu kartu per paket lewat `tiers.map`; `key={t.name}` unik. */}
          {tiers.map((t) => (
            // Kartu paket: kelas bersyarat lewat template string dan ternary; paket populer sedikit membesar di layar md dan bercincin biru.
            <div key={t.name} className={`relative glass rounded-3xl p-7 flex flex-col ${t.popular ? "md:scale-[1.04] ring-2 ring-[#0A5BE0]" : ""}`}>
              {/* Lencana PALING POPULER hanya untuk paket yang `popular` (render bersyarat `&&`). */}
              {t.popular && <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#0A5BE0] text-white text-xs font-bold px-3 py-1 rounded-full">PALING POPULER</span>}
              {/* Nama paket. */}
              <h3 className="font-display text-lg font-bold text-muted-foreground">{t.name}</h3>
              {/* Baris harga: angka besar dan satuan kecil sejajar garis dasar teks (`items-baseline`). */}
              <div className="mt-3 flex items-baseline gap-1">
                {/* Harga. */}
                <span className="font-display text-4xl font-extrabold">{t.price}</span>
                {/* Periode. */}
                <span className="text-sm text-muted-foreground">{t.per}</span>
              </div>
              {/* Daftar fitur paket; `flex-1` membuat daftar mengisi ruang sehingga tombol terdorong ke dasar kartu. */}
              <ul className="mt-6 space-y-3 flex-1">
                {/* Satu `<li>` per fitur dengan ikon centang; `key={f}` memakai teks fitur. */}
                {t.features.map((f) => (
                  // Satu baris fitur.
                  <li key={f} className="flex items-start gap-2 text-sm">
                    {/* Ikon centang. */}
                    <Check className="h-4 w-4 text-[#1C9656] mt-0.5 shrink-0" />
                    {/* Teks fitur. */}
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              {/* Kotak "Rencana, belum tersedia:" hanya tampil bila `planned` ada dan tidak kosong (guard ganda). Cara lain: `t.planned?.length`. Kalau diubah: menghapus guard memunculkan kotak kosong atau error `.length` pada paket tanpa `planned`. */}
              {t.planned && t.planned.length > 0 && (
                // Kotak fitur rencana.
                <div className="mt-5 rounded-xl bg-black/[3%] p-3 text-xs text-muted-foreground">
                  {/* Judul yang jujur: belum tersedia. */}
                  <p className="font-semibold text-foreground">Rencana, belum tersedia:</p>
                  {/* Daftar. */}
                  <ul className="mt-1 list-disc pl-4 space-y-1">
                    {/* Satu butir per rencana. */}
                    {t.planned.map((f) => <li key={f}>{f}</li>)}
                  </ul>
                </div>
              )}
              {/* Pembayaran belum dibuka saat uji coba (VITE_ENABLE_BILLING mati): /subscription hanya mengalihkan ke Beranda.
                  Mulai Gratis langsung ke pendaftaran, dan paket Pro tidak menawarkan tombol yang tidak bisa dipakai. */}
              {/* Tiga cabang tombol: (1) Free: tautan pendaftaran; (2) Pro saat penagihan mati: teks "Belum dibuka selama uji coba"; (3) selain itu: `Link` ke /waitinglist (Kampus) atau /subscription (Pro bila penagihan aktif). */}
              {t.name === "Free" ? (
                // href: Pengunjung diarahkan ke formulir daftar; pengguna login ke dashboard.
                // className: Kelas tampilan.
                <a
                  href={authLink === "/login" ? "/login?mode=daftar" : authLink}
                  className="mt-7 inline-flex justify-center items-center h-11 rounded-xl text-sm font-semibold transition border-2 border-[color:var(--border)] bg-white hover:bg-black/[3%]"
                >
                  {/* Teks tombol paket gratis. */}
                  Mulai Gratis
                </a>
              ) : t.name === "Pro" && !isBillingEnabled() ? (
                // Paket Pro saat penagihan dimatikan: teks, bukan tombol.
                <p className="mt-7 inline-flex justify-center items-center h-11 rounded-xl text-sm font-semibold border-2 border-dashed border-[color:var(--border)] text-muted-foreground">
                  {/* Keterangan. */}
                  Belum dibuka selama uji coba
                </p>
              ) : (
                // to: Kampus ke daftar tunggu, selain itu ke halaman paket.
                // className: Kelas tampilan.
                <Link
                  to={t.name === "Kampus" ? "/waitinglist" : "/subscription"}
                  className={`mt-7 inline-flex justify-center items-center h-11 rounded-xl text-sm font-semibold transition ${t.popular ? "bg-[#16150F] text-[#F4F1E8] hover:bg-black" : "border-2 border-[color:var(--border)] bg-white hover:bg-black/[3%]"}`}
                >
                  {/* Teks tombol. */}
                  {t.name === "Kampus" ? "Hubungi Kami" : "Pilih Paket"}
                </Link>
              )}
            </div>
          ))}
        </div>
        {/* Catatan harga di bawah kartu. */}
        <p className="mt-6 text-center text-xs text-muted-foreground">Harga transparan sesuai paket yang dipilih · tanpa biaya tersembunyi.</p>
      </section>
    </ScrollReveal>
  );
}

/* ─────────────────────────  Behind Applify  ───────────────────────── */

/**
 * BehindApplify : bagian "Dibalik Applify" (judul "Dibuat untuk pencari kerja Indonesia."). Teks statis, tanpa data dinamis.
 */
function BehindApplify() {
  return (
    // Bagian muncul saat digulir.
    <ScrollReveal>
      {/* Bagian "Dibalik Applify": latar putih dengan garis tepi. */}
      <section className="bg-white border-y border-[color:var(--border)]">
        {/* Wadah isi rata tengah. */}
        <div className="mx-auto max-w-5xl px-4 py-20 md:px-8 text-center">
          {/* Label. */}
          <p className="text-xs uppercase tracking-[0.22em] text-[#1C9656] font-bold">Dibalik Applify</p>
          {/* Judul. */}
          <h2 className="mt-3 font-display text-3xl md:text-4xl font-extrabold tracking-tight">Dibuat untuk pencari kerja Indonesia.</h2>
          {/* Paragraf tentang tim. */}
          <p className="mt-4 text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            {/* Isi paragraf. */}
            Applify dikembangkan oleh tim mahasiswa dengan keyakinan bahwa teknologi AI dapat membantu memperluas akses ke peluang kerja. Proyek ini lahir sebagai inisiatif kewirausahaan kampus dan terus dikembangkan menjadi produk.
          </p>
          {/* Grid tiga kolom di layar sm. */}
          <div className="mt-10 grid gap-5 sm:grid-cols-3 max-w-3xl mx-auto">
            {/* Tiga kartu ditulis sebagai larik objek `{ icon, t, d }` lalu dipetakan; `icon` menyimpan komponen ikon. */}
            {[
              // Kartu 1: ikon, judul, penjelasan.
              { icon: GraduationCap, t: "Berbasis riset kampus", d: "Lahir dari program kewirausahaan & business plan." },
              // Kartu 2.
              { icon: BadgeCheck, t: "Fitur tersedia", d: "Cari lowongan, siapkan draf, dan kelola lamaran di Applify." },
              // Kartu 3.
              { icon: Globe, t: "Fokus Indonesia", d: "Dirancang untuk pasar & platform kerja lokal." },
            // Gambar satu kartu per item.
            ].map((c) => (
              // Kartu satu keunggulan; `key={c.t}` unik.
              <div key={c.t} className="rounded-2xl border-2 border-[color:var(--border)] bg-[#FBF9F2] p-6">
                {/* Kotak ikon gelap. */}
                <div className="mx-auto h-11 w-11 rounded-xl bg-[#16150F] grid place-items-center text-[#D2F801]">
                  {/* Ikon kartu. */}
                  <c.icon className="h-5 w-5" />
                </div>
                {/* Judul keunggulan. */}
                <p className="mt-3 font-display font-bold">{c.t}</p>
                {/* Deskripsi keunggulan. */}
                <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{c.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </ScrollReveal>
  );
}

/* ─────────────────────────  Final CTA  ───────────────────────── */

/**
 * FinalCTA : ajakan penutup di kartu gelap: maskot (`AgentMascot`), judul "Sudah saatnya AI bekerja untuk kariermu.",
 * kalimat "Buat akun gratis untuk mulai melengkapi profil dan menyiapkan draf lamaran.", dan tombol daftar.
 * Params : `authLink`. Tombol memakai pola `search` ke `?mode=daftar` yang sama dengan bagian lain.
 */
function FinalCTA({ authLink }: { authLink: string }) {
  return (
    // Bagian ajakan penutup.
    <ScrollReveal delay={50}>
      {/* Bagian ajakan akhir. */}
      <section className="relative mx-auto max-w-7xl px-4 py-20 md:px-8">
        {/* Kartu gelap besar tempat ajakan berada. */}
        <div className="relative overflow-hidden rounded-3xl bg-[#16150F] p-10 md:p-16 text-center">
          {/* Cahaya biru kabur di pojok kanan atas (dekorasi). */}
          <div className="absolute -top-20 -right-20 h-64 w-64 rounded-full bg-[#0A5BE0]/25 blur-3xl" aria-hidden="true" />
          {/* Cahaya lime kabur di pojok kiri bawah (dekorasi). */}
          <div className="absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-[#D2F801]/15 blur-3xl" aria-hidden="true" />
          {/* Isi ajakan di atas cahaya (`relative`). */}
          <div className="relative">
            {/* Maskot robot AgentMascot ditengahkan. */}
            <AgentMascot className="h-16 w-16 mx-auto" />
            {/* Judul ajakan. */}
            <h2 className="mt-6 font-display text-3xl md:text-5xl font-extrabold tracking-tight max-w-2xl mx-auto text-[#F4F1E8]">
              {/* Judul ajakan. */}
              Sudah saatnya AI bekerja untuk <span className="text-[#D2F801]">kariermu.</span>
            </h2>
            {/* Paragraf pendek ajakan membuat akun gratis. */}
            <p className="mt-4 text-[#C9C4B2] max-w-xl mx-auto">Buat akun gratis untuk mulai melengkapi profil dan menyiapkan draf lamaran.</p>
            {/* Tombol ajakan akhir: pola `search` sama seperti tombol Daftar lain. */}
            {/* to: Tujuan tombol. */}
            {/* search: Mode daftar untuk pengunjung. */}
            {/* className: Kelas tampilan. */}
            <Link
              to={authLink}
              search={authLink === "/login" ? { mode: "daftar" } : undefined}
              className="mt-8 inline-flex h-14 items-center rounded-2xl bg-[#D2F801] px-8 text-base font-semibold text-[#16150F] hover:opacity-90 transition"
            >
              {/* Teks tombol. */}
              Daftar Gratis <ArrowRight className="ml-2 h-5 w-5" />
            </Link>
          </div>
        </div>
      </section>
    </ScrollReveal>
  );
}

/* ─────────────────────────  Footer  ───────────────────────── */

/**
 * Footer : kaki halaman: logo, slogan, dan tiga kolom tautan (Produk, Perusahaan, Akses).
 *
 * Params : tidak ada.
 * Cara kerja: tiga kolom didefinisikan sebagai array objek `{ h, l: [...] }` lalu dirender dengan `.map`. Tiap tautan
 *   punya salah satu dari dua bentuk: `href` (anchor ke bagian di halaman ini, mis. #fitur) atau `to` (rute aplikasi,
 *   mis. /terms), dipilih saat render dengan `"href" in x`. `as const` pada nilai `to` dan `mode` menyempitkan tipenya
 *   menjadi literal agar cocok dengan tipe rute TanStack Router. Item "Daftar Tunggu" mengarah ke /waitinglist.
 * Kalau diubah: rute baru di kolom harus ada di src/routes (kalau tidak, TypeScript menolak nilai `to` yang tidak dikenal).
 */
function Footer() {
    // JSX di bawah: <footer> dengan `pb-24` di layar kecil agar isi tidak tertutup MobileStickyBar yang melayang di bawah layar.
  return (
    // Kaki halaman.
    <footer className="border-t border-[color:var(--border)] mt-10 pb-24 md:pb-10">
      {/* Grid empat kolom di layar md: kolom 1 merek, kolom 2 sampai 4 tautan. */}
      <div className="mx-auto max-w-7xl px-4 py-12 md:px-8 grid gap-8 md:grid-cols-4">
        {/* Kolom merek. */}
        <div>
          {/* Logo dan nama. */}
          <div className="flex items-center gap-2.5">
            {/* Logo. */}
            <AgentMark size={32} />
            {/* Nama. */}
            <span className="font-display font-extrabold">Applify</span>
          </div>
          {/* Deskripsi singkat Applify. */}
          <p className="mt-3 text-sm text-muted-foreground max-w-xs">Asisten AI untuk membantu menyiapkan lamaran kerja. Apply Smarter. Fairer. Together.</p>
        </div>
        {/* Tiga kolom tautan ditulis sebagai larik objek `{ h, l }` (judul kolom dan daftar tautan). Tautan internal memakai `to` (Link router), anchor halaman memakai `href`. `as const` mempersempit string menjadi literal agar cocok dengan tipe rute TanStack; tanpa itu tsc menolak. */}
        {[
          {
            // Kolom 1: Produk.
            h: "Produk",
            // Daftar tautan.
            l: [
              // Gulir ke fitur.
              { label: "Fitur", href: "#fitur" },
              // Gulir ke cara kerja.
              { label: "Cara Kerja", href: "#cara-kerja" },
              // Gulir ke harga.
              { label: "Harga", href: "#harga" },
              // Tautan ke /green-career; `as const` supaya tipe `to` tidak melebar menjadi string biasa.
              { label: "Green Career", to: "/green-career" as const },
            ],
          },
          {
            // Kolom 2: Perusahaan.
            h: "Perusahaan",
            // Daftar tautan.
            l: [
              // Tentang.
              { label: "Tentang", href: "#tentang" },
              // Dampak.
              { label: "Dampak & SDG", href: "#dampak" },
              // `to` = halaman internal, bukan gulir.
              { label: "Ketentuan", to: "/terms" as const },
              // Kebijakan privasi.
              { label: "Kebijakan Privasi", to: "/privacy" as const },
            ],
          },
          {
            // Kolom 3: Akses.
            h: "Akses",
            // Daftar tautan.
            l: [
              // Masuk.
              { label: "Masuk", to: "/login" as const },
              // Tautan Daftar Gratis: `search: { mode: "daftar" }` menghasilkan /login?mode=daftar.
              { label: "Daftar Gratis", to: "/login" as const, search: { mode: "daftar" as const } },
              // Daftar tunggu.
              { label: "Daftar Tunggu", to: "/waitinglist" as const },
            ],
          },
        // Gambar satu kolom per kelompok.
        ].map((c) => (
          // Satu kolom tautan.
          <div key={c.h}>
            {/* Judul kolom. */}
            <p className="text-sm font-display font-bold mb-3">{c.h}</p>
            {/* Daftar tautan kolom. */}
            <ul className="space-y-2 text-sm text-muted-foreground">
              {/* Satu `<li>` per tautan lewat `c.l.map`; `key={x.label}` unik dalam satu kolom. */}
              {c.l.map((x) => (
                // Satu butir tautan.
                <li key={x.label}>
                  {/* Operator `in` menyempitkan tipe: objek yang punya `href` dirender sebagai anchor biasa, selain itu sebagai `Link` router. Cara lain: properti penanda `type` pada tiap objek. Kalau diubah: salah cabang membuat anchor `#id` dikirim ke router (tidak cocok dengan rute) atau tautan rute memuat ulang seluruh halaman. */}
                  {"href" in x ? (
                    // Punya href: tautan biasa.
                    <a className="hover:text-foreground transition" href={x.href}>{x.label}</a>
                  // Tidak punya href:
                  ) : (
                    // tautan internal lewat router.
                    <Link className="hover:text-foreground transition" to={x.to} search={"search" in x ? x.search : undefined}>{x.label}</Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {/* Hak cipta 2026 dan penanda buatan Indonesia (emoji bendera). */}
      <p className="text-center text-xs text-muted-foreground">© 2026 Applify. Dibuat di Indonesia 🇮🇩</p>
    </footer>
  );
}

/**
 * MobileStickyBar : bilah tombol yang menempel di dasar layar khusus ponsel (kelas `md:hidden` menyembunyikannya di layar
 * medium ke atas). Berisi tombol "Masuk" (ke `authLink`) dan "Daftar Gratis" (ke `authLink`, dengan `?mode=daftar` bila
 * tujuannya /login). Params : `authLink`.
 * Kalau diubah: Footer memberi ruang kosong `pb-24` agar konten tidak tertutup bilah ini; ubah keduanya bersamaan.
 */
function MobileStickyBar({ authLink }: { authLink: string }) {
  // Bilah tetap di dasar layar hanya di ponsel: `md:hidden`, `fixed bottom-0`, `z-50`. Footer memberi ruang bawah `pb-24` agar isinya tidak tertutup bilah ini.
  return (
    // Batang tombol menempel di bawah, hanya di ponsel.
    <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 glass-strong px-4 py-3 flex gap-2">
      {/* Tombol Masuk (kecil, `flex-1`). */}
      <Link to={authLink} className="flex-1 h-11 rounded-xl border-2 border-[color:var(--border)] bg-white grid place-items-center text-sm font-semibold hover:bg-black/[3%] transition">Masuk</Link>
      {/* Tombol Daftar Gratis (lebih lebar, `flex-[2]`). */}
      {/* to: Tujuan tombol. */}
      {/* search: Mode daftar. */}
      {/* className: Kelas tampilan. */}
      <Link
        to={authLink}
        search={authLink === "/login" ? { mode: "daftar" } : undefined}
        className="flex-[2] h-11 rounded-xl bg-[#16150F] grid place-items-center text-sm font-semibold text-[#F4F1E8] hover:bg-black transition"
      >
        {/* Teks tombol. */}
        Daftar Gratis
      </Link>
    </div>
  );
}

/* ─────────────────────────  Illustrations  ───────────────────────── */

/**
 * StepIllo : tiga ilustrasi SVG kecil per langkah (1, 2, atau 3). Catatan: komponen ini didefinisikan tetapi tidak
 * dipakai di file ini (tidak ada `<StepIllo` di mana pun di file; pemeriksaan di luar file ini tidak dilakukan), jadi
 * kemungkinan sisa dari versi desain sebelumnya (dugaan).
 * Params : `step` (tipe gabungan literal `1 | 2 | 3`).
 */
// CATATAN SIDANG: StepIllo tidak dipakai di mana pun di file ini (kode sisa rancangan lama). Aman dihapus; belum dihapus karena pekerjaan ini hanya menambah komentar.
function StepIllo({ step }: { step: 1 | 2 | 3 }) {
  // Ilustrasi langkah 1: kertas dokumen dengan baris teks dan panah unggah.
  if (step === 1) return (
    // Gambar langkah 1.
    <svg viewBox="0 0 120 90" className="w-32 h-24 mx-auto mb-2" aria-hidden="true">
      {/* Bayangan elips di bawah kertas. */}
      <ellipse cx="60" cy="83" rx="30" ry="5" fill="rgba(10,91,224,0.10)" />
      {/* Kertas putih bersudut membulat. */}
      <rect x="28" y="8" width="64" height="74" rx="8" fill="#FFFFFF" stroke="rgba(10,91,224,0.35)" strokeWidth="1.5" />
      {/* Lima garis teks pada nilai y yang tercantum; garis ke-3 dan ke-5 lebih pendek (x2 = 66, lainnya 82). */}
      {[24, 33, 42, 51, 60].map((y, i) => (
        // Garis teks tiruan.
        <line key={i} x1="38" y1={y} x2={i === 2 || i === 4 ? 66 : 82} y2={y} stroke="rgba(22,21,15,0.14)" strokeWidth="2" strokeLinecap="round" />
      ))}
      {/* Kepala siluet orang di pojok kanan bawah. */}
      <circle cx="95" cy="62" r="8" fill="rgba(10,91,224,0.22)" stroke="rgba(10,91,224,0.5)" strokeWidth="1.5" />
      {/* Bahu siluet orang. */}
      <path d="M89 78 Q95 70 101 78" fill="rgba(10,91,224,0.22)" stroke="rgba(10,91,224,0.5)" strokeWidth="1.5" />
      {/* Kilau biru kecil. */}
      <path d="M12 20 L13.5 16 L15 20 L19 21.5 L15 23 L13.5 27 L12 23 L8 21.5 Z" fill="#0A5BE0" opacity="0.85" />
      {/* Kilau hijau kecil. */}
      <path d="M106 55 L107 52.5 L108 55 L110.5 56 L108 57 L107 59.5 L106 57 L103.5 56 Z" fill="#1C9656" opacity="0.8" />
      {/* Batang panah unggah. */}
      <path d="M60 5 L60 0" stroke="#0A5BE0" strokeWidth="2.5" strokeLinecap="round" />
      {/* Mata panah unggah. */}
      <path d="M55 4 L60 0 L65 4" stroke="#0A5BE0" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  // Ilustrasi langkah 2: robot di tengah dikelilingi empat lingkaran huruf platform.
  if (step === 2) return (
    // Gambar langkah 2.
    <svg viewBox="0 0 120 90" className="w-32 h-24 mx-auto mb-2" aria-hidden="true">
      {/* Posisi dan huruf lingkaran platform sebagai tuple `[x, y, huruf, warna]`; `as [number, number, string, string][]` meyakinkan TypeScript bahwa tiap elemen adalah tuple empat isian. */}
      {([
        // Posisi, huruf, dan warna tiap titik.
        [12, 14, "L", "#0A5BE0"], [108, 14, "J", "#E8192C"], [8, 56, "G", "#1C9656"], [112, 56, "K", "#D9741A"], [60, 82, "D", "#16150F"],
      // Gambar satu titik per data.
      ] as [number, number, string, string][]).map(([x, y, label, color]) => (
        // Kelompok SVG.
        <g key={label}>
          {/* Lingkaran. */}
          <circle cx={x} cy={y} r="12" fill={color} fillOpacity="0.12" stroke={color} strokeWidth="1.2" strokeOpacity="0.5" />
          {/* Huruf di tengahnya. */}
          <text x={x} y={y + 4} textAnchor="middle" fontSize="9" fontWeight="bold" fill={color}>{label}</text>
        </g>
      ))}
      {/* Lima garis penghubung dari robot ke lingkaran (array `[x1, y1, x2, y2]`). */}
      {([[42, 34, 24, 22], [78, 34, 96, 22], [42, 52, 20, 54], [78, 52, 100, 54], [60, 63, 60, 70]] as [number, number, number, number][]).map(([x1, y1, x2, y2], i) => (
        // Garis penghubung.
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(22,21,15,0.12)" strokeWidth="1.5" strokeDasharray="3 2" />
      ))}
      {/* Kepala robot kecil. */}
      <rect x="40" y="26" width="40" height="38" rx="9" fill="#D2F801" stroke="#16150F" strokeWidth="1.5" />
      {/* Mata kiri robot. */}
      <rect x="48" y="35" width="9" height="7" rx="2.5" fill="#16150F" />
      {/* Mata kanan robot. */}
      <rect x="63" y="35" width="9" height="7" rx="2.5" fill="#16150F" />
      {/* Senyum robot. */}
      <path d="M50 53 Q60 59 70 53" stroke="#16150F" strokeWidth="2" fill="none" strokeLinecap="round" />
      {/* Antena robot. */}
      <line x1="60" y1="26" x2="60" y2="19" stroke="#16150F" strokeWidth="2" />
      {/* Bola antena biru. */}
      <circle cx="60" cy="17" r="3.5" fill="#0A5BE0" />
    </svg>
  );
  // Ilustrasi langkah 3 (bawaan bila step bukan 1 atau 2): kalender dengan tanda centang.
  return (
    // Gambar langkah 3.
    <svg viewBox="0 0 120 90" className="w-32 h-24 mx-auto mb-2" aria-hidden="true">
      {/* Badan kalender putih. */}
      <rect x="22" y="18" width="76" height="60" rx="9" fill="#FFFFFF" stroke="rgba(28,150,86,0.4)" strokeWidth="1.5" />
      {/* Header kalender hijau. */}
      <rect x="22" y="18" width="76" height="22" rx="9" fill="#1C9656" />
      {/* Persegi penutup supaya sudut bawah header lurus. */}
      <rect x="22" y="30" width="76" height="10" fill="#1C9656" />
      {/* Cincin penjilid kiri. */}
      <rect x="38" y="12" width="6" height="12" rx="3" fill="#D2F801" />
      {/* Cincin penjilid kanan. */}
      <rect x="76" y="12" width="6" height="12" rx="3" fill="#D2F801" />
      {/* Lingkaran tempat centang. */}
      <circle cx="60" cy="57" r="15" fill="rgba(28,150,86,0.12)" stroke="#1C9656" strokeWidth="2.2" />
      {/* Tanda centang. */}
      <path d="M52 57 L58 63 L70 51" stroke="#1C9656" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      {/* Lima titik konfeti sebagai larik `[x, y, warna]`. */}
      {([[16, 28, "#D2F801"], [104, 26, "#0A5BE0"], [14, 60, "#1C9656"], [106, 62, "#D9741A"], [20, 80, "#0A5BE0"], [100, 80, "#D9741A"]] as [number, number, string][]).map(([cx, cy, fill], i) => (
        // Titik hiasan.
        <circle key={i} cx={cx} cy={cy} r="3.5" fill={fill} opacity="0.85" />
      ))}
    </svg>
  );
}

/**
 * RadarMini : ilustrasi radar skill lima sudut (SVG 200x200) di kartu fitur. Bagian jaring memakai `pentagon(100, 100, r)`
 * untuk jari-jari 80, 60, 40, 20 (empat lapis) ditambah satu lapis putus-putus; poligon biru dan lima titik adalah bentuk tetap
 * contoh (koordinat ditulis tangan), bukan hasil hitung dari skill pengguna.
 */
function RadarMini() {
  // Kembalikan gambar radar kecil.
  return (
    // SVG 200x200: empat poligon jaring konsentris, satu poligon putus-putus, satu poligon data, dan lima titik.
    <svg viewBox="0 0 200 200" className="w-44 h-44 shrink-0">
      {/* Empat lapis jaring: jari-jari 80, 60, 40, 20 dari pusat (100,100) lewat `pentagon`. */}
      {[80, 60, 40, 20].map((r) => <polygon key={r} points={pentagon(100, 100, r)} fill="none" stroke="rgba(22,21,15,0.10)" />)}
      {/* Garis putus-putus pada jari-jari 80 sebagai tepi luar. */}
      <polygon points={pentagon(100, 100, 80)} fill="none" stroke="rgba(22,21,15,0.12)" strokeDasharray="3 3" />
      {/* Poligon data biru: lima titik tetap tulisan tangan, bukan hasil hitung dari skill pengguna. */}
      <polygon points="100,30 170,75 145,150 60,155 35,80" fill="rgba(10,91,224,0.15)" stroke="#0A5BE0" strokeWidth="2" />
      {/* Menggambar titik di tiap sudut poligon data: `p.split(",")` memecah "x,y" lalu `.map(Number)` mengubahnya menjadi angka. Kalau diubah: koordinat di sini harus sama dengan atribut `points` poligon data di atas agar titik pas di sudutnya. */}
      {["100,30", "170,75", "145,150", "60,155", "35,80"].map((p, i) => {
        // Destructuring `[cx, cy]` mengambil dua angka hasil pemecahan.
        const [cx, cy] = p.split(",").map(Number);
        // Titik pada sudut radar.
        return <circle key={i} cx={cx} cy={cy} r="3.5" fill="#0A5BE0" />;
      })}
    </svg>
  );
}

/**
 * pentagon : menghitung titik sudut segi lima beraturan untuk atribut `points` SVG.
 *
 * Params : `cx`, `cy` (pusat), `r` (jari-jari). Return : string "x,y x,y ..." lima titik dipisah spasi.
 * Langkah: `Array.from({ length: 5 }, ...)` membuat lima elemen; sudut tiap titik `a = -PI/2 + i * 2PI/5`
 *   (mulai dari atas, putar searah jarum jam dalam koordinat layar); titik = (cx + r cos a, cy + r sin a); `join(" ")` menyatukannya.
 * Edge case: sumbu y layar mengarah ke bawah, sehingga sudut awal -PI/2 menaruh titik pertama di atas pusat.
 */
function pentagon(cx: number, cy: number, r: number) {
  // `Array.from({ length: 5 }, ...)` membuat larik lima elemen; callback menerima (nilai, indeks) dan nilainya tidak dipakai (`_`).
  return Array.from({ length: 5 }, (_, i) => {
    // Sudut titik ke-i: mulai dari -90 derajat (atas) lalu tambah 72 derajat (2 pi dibagi 5) tiap titik.
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    // Rumus titik `(cx + r cos a, cy + r sin a)` ditulis sebagai teks "x,y".
    return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
  // Gabungkan semua pasangan koordinat menjadi satu teks, dipisah spasi. Setara implode(' ', $titik) di PHP.
  }).join(" ");
}

/**
 * src/routes/subscription.tsx : halaman "Pilih Paket" (Free, Pro, Kampus) di URL /subscription.
 *
 * PERAN FILE
 * Menampilkan tiga kartu paket langganan beserta harga, fitur, dan tombol pilih. Memilih paket Pro membawa pengguna ke
 * halaman /payment (simulasi pembayaran), memilih Free kembali ke /dashboard, dan memilih Kampus membuka dialog
 * informasi (paket Kampus tidak dibayar mandiri; pengguna diarahkan mengisi formulir minat di /waitinglist).
 * Halaman ini hanya tampil bila fitur penagihan dinyalakan lewat env VITE_ENABLE_BILLING=true. Selama masa uji coba
 * skripsi saklar itu mati, sehingga membuka /subscription langsung dialihkan ke /dashboard.
 *
 * ROUTING BERBASIS FILE
 * Nama file `subscription.tsx` otomatis menjadi URL `/subscription` (daftar rute ditulis otomatis plugin
 * TanStackRouterVite ke src/routeTree.gen.ts). Analogi Laravel: Route::get('/subscription', ...)->middleware('auth')
 * yang menampilkan view Blade berisi daftar paket, ditambah satu middleware tambahan "fitur billing harus menyala".
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: kartu harga di src/routes/index.tsx (tombol paket selain Kampus menuju "/subscription"),
 * tombol di src/routes/settings.tsx, src/routes/payment.tsx (tombol kembali, dan pengalihan bila paket Kampus atau
 * tanpa paket), serta src/routes/payment.success.tsx (dialihkan ke sini bila tidak ada struk simulasi).
 * Memanggil / membaca: src/lib/appConfig.ts (isBillingEnabled), src/lib/planInfo.ts (daftar fitur per paket),
 * src/lib/subscriptionStore.ts (PLAN_PRICE dan tipe PlanTier), src/hooks/useSubscription.ts (paket aktif pengguna
 * dari database), src/contexts/AuthContext.tsx (useAuth, untuk email di header), src/lib/supabase.ts (cek sesi di
 * beforeLoad). Alur penagihan lengkapnya: /subscription -> /payment (pilih metode, simulasi) -> /payment/success.
 * Penting: seluruh alur pembayaran adalah SIMULASI. Tidak ada gateway pembayaran sungguhan, dan paket pengguna di
 * database tidak berubah (lihat komentar di src/lib/subscriptionStore.ts).
 *
 * DAFTAR ISI
 *   - isMockMode       : saklar lokal mode tiruan (VITE_MOCK_MODE) di file ini.
 *   - Route            : objek rute (penjaga: billing menyala + sudah login).
 *   - TIERS            : data tiga kartu paket (id, nama, ikon, fitur, daftar rencana).
 *   - SubscriptionPage : komponen halaman (header, hero, kartu harga, strip Kampus, dialog Kampus).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kalau pengguna memilih Pro, apakah paketnya langsung berubah?
 *   J: Tidak. Tombol hanya memanggil navigate ke /payment. Di sana pembayaran disimulasikan dan hanya menulis struk
 *      demo ke localStorage browser. Paket aktif yang tampil di kartu ("PAKET AKTIF") dibaca dari tabel `subscriptions`
 *      lewat hook useSubscription, bukan dari simulasi.
 *   T: Kenapa halaman ini bisa dialihkan ke dashboard?
 *   J: `beforeLoad` memanggil isBillingEnabled(). Bila VITE_ENABLE_BILLING bukan "true", router melempar redirect
 *      ke /dashboard sebelum halaman digambar.
 *   T: Dari mana tombol Kampus tahu harus membuka dialog dan bukan ke pembayaran?
 *   J: Di onSelect ada percabangan `tier === "kampus"` yang memanggil setKampusOpen(true) lalu return. Tes
 *      tests/jobsPage.test.ts mencocokkan bentuk kode ini.
 */

// createFileRoute = pembuat rute berbasis file TanStack Router. redirect = fungsi yang kalau di-throw memindahkan
// pengunjung ke halaman lain. useNavigate = hook untuk berpindah halaman lewat kode. Link = tautan navigasi router.
import { createFileRoute, redirect, useNavigate, Link } from "@tanstack/react-router";
// isBillingEnabled = saklar fitur penagihan dari env VITE_ENABLE_BILLING (bernilai "true" = nyala).
import { isBillingEnabled } from "@/lib/appConfig";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen React (Check = centang fitur, Sparkles = ikon Pro, dst.).
import { Check, Sparkles, ArrowRight, ArrowLeft, Building2, GraduationCap, Zap, Loader2 } from "lucide-react";
// useState = hook React untuk "variabel" yang bila diubah membuat komponen digambar ulang.
import { useState } from "react";
// Dialog* = komponen dialog (modal) dari shadcn/ui yang dibangun di atas pustaka Radix UI. Dipakai untuk dialog
// informasi Paket Kampus.
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// useAuth = hook yang mengembalikan pengguna yang sedang login dari AuthContext (dipasang di src/main.tsx).
import { useAuth } from "@/contexts/AuthContext";
// FREE_FEATURES, PRO_FEATURES, PLANNED_FEATURES = daftar teks fitur tiap paket. Satu sumber kebenaran bersama
// halaman beranda dan tab pengaturan AI; tests/planInfo.test.ts mencocokkannya dengan kode.
import { FREE_FEATURES, PLANNED_FEATURES, PRO_FEATURES } from "@/lib/planInfo";
// PLAN_PRICE = harga tiap paket (angka, label, periode). PlanTier = tipe string literal "free" | "pro" | "kampus".
// `type` di depan PlanTier berarti impor tipe saja (dibuang saat dikompilasi).
import { PLAN_PRICE, type PlanTier } from "@/lib/subscriptionStore";
// useSubscription = hook yang membaca paket dan kuota pengguna dari database (tabel subscriptions + RPC get_quota_status).
import { useSubscription } from "@/hooks/useSubscription";

/**
 * isMockMode : fungsi kecil lokal; true bila env VITE_MOCK_MODE bernilai persis "true".
 *
 * Catatan: ada versi serupa yang diekspor dari src/lib/appConfig.ts (dipakai blind-mode.tsx dan useSubscription.ts).
 * Salinan lokal ini membaca `import.meta.env` langsung. Alasan pastinya tidak tercatat di kode; kemungkinan sisa dari
 * sebelum appConfig.ts ada. Perilakunya sama untuk nilai "true".
 *
 * Kalau diubah: mode tiruan dipakai untuk demo tanpa Supabase; bila dibuat selalu true, pemeriksaan login di
 * beforeLoad dilewati untuk semua pengunjung (hanya pemeriksaan sesi; saklar billing tetap berlaku).
 */
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Route : definisi rute /subscription.
 *
 * Opsi yang dipakai:
 *   - beforeLoad : dijalankan router sebelum halaman digambar (mirip middleware Laravel). Langkah:
 *       1. Bila billing tidak menyala (`!isBillingEnabled()`), lempar redirect ke /dashboard. Ini penjaga pertama,
 *          sehingga halaman tidak pernah tampil pada masa uji coba.
 *       2. Bila mode tiruan aktif, lewati pemeriksaan sesi (demo tanpa akun).
 *       3. Ambil sesi dari Supabase (`const { data: { session } } = await ...` = destructuring bertingkat).
 *          Bila tidak ada sesi, redirect ke /login.
 *   - head       : judul tab "Pilih Paket — Applify".
 *   - component  : SubscriptionPage.
 *
 * Efek samping: satu panggilan membaca sesi login (tidak mengubah data).
 *
 * Kalau diubah: urutan dua penjaga penting. Menukar urutan tidak mengubah hasil akhir, tetapi menghapus baris
 * isBillingEnabled membuat halaman harga terbuka pada masa uji coba (padahal sengaja disembunyikan).
 */
export const Route = createFileRoute("/subscription")({
  // `beforeLoad` = penjaga rute yang jalan sebelum halaman digambar (mirip middleware Laravel).
  beforeLoad: async () => {
    // Langganan dan pembayaran disembunyikan dari uji coba kecuali VITE_ENABLE_BILLING=true.
    // Lapis 1: penagihan mati, alihkan ke /dashboard.
    if (!isBillingEnabled()) throw redirect({ to: "/dashboard" });
    // Lapis 2: mode demo tidak butuh login.
    if (isMockMode()) return;
    // Baca sesi login tersimpan; destructuring bersarang mengambil `data.session`.
    const { data: { session } } = await supabase.auth.getSession();
    // Belum login: alihkan ke /login.
    if (!session) throw redirect({ to: "/login" });
  },
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Pilih Paket — Applify" }] }),
  // Komponen yang digambar bila penjaga lolos.
  component: SubscriptionPage,
});

// Catatan: impor ini ditulis SESUDAH `Route` di atas. Itu sah di JavaScript karena semua `import` diangkat
// (hoisting) dan dieksekusi lebih dulu daripada kode lain di file, jadi `supabase` sudah tersedia saat
// beforeLoad berjalan. supabase = klien supabase-js yang sudah dikonfigurasi.
import { supabase } from "@/lib/supabase";

/**
 * TIERS : data tiga kartu paket yang digambar di halaman.
 *
 * Bentuk tiap elemen: { id, name, blurb (tagline), icon (komponen ikon), popular? (tandai "Paling Populer"),
 * features (daftar fitur), planned? (rencana yang belum ada), highlight? (teks lencana) }.
 * Anotasi `Array<{...}>` di depan menjelaskan bentuk elemen; `typeof Zap` berarti "tipe dari komponen ikon Zap".
 * Tanda `?` setelah nama properti = opsional.
 *   - free   : fitur dari FREE_FEATURES.
 *   - pro    : fitur dari PRO_FEATURES, `popular: true`, plus daftar PLANNED_FEATURES (ditampilkan terpisah sebagai
 *              "Rencana, belum tersedia", bukan sebagai isi paket).
 *   - kampus : satu kalimat ajakan menghubungi tim (tidak ada harga tetap; lihat PLAN_PRICE).
 *
 * Kalau diubah: menambah satu objek menambah satu kartu; grid `md:grid-cols-3` dibuat untuk tiga kartu. `id` harus
 * salah satu PlanTier karena dipakai sebagai kunci ke PLAN_PRICE.
 */
const TIERS: Array<{
  // Id paket (free, pro, kampus).
  id: PlanTier;
  // Nama yang ditampilkan.
  name: string;
  // Kalimat pendek tentang paket.
  blurb: string;
  // Komponen ikon paket.
  icon: typeof Zap;
  // Penanda paket paling populer (opsional).
  popular?: boolean;
  // Daftar fitur yang sudah tersedia.
  features: string[];
  // Daftar fitur yang baru rencana (opsional).
  planned?: string[];
  // Teks lencana (opsional).
  highlight?: string;
}> = [
  {
    // Paket Free: tanpa biaya, fitur dari `FREE_FEATURES`.
    id: "free",
    name: "Free",
    blurb: "Mulai rasakan agen AI tanpa biaya.",
    icon: Zap,
    features: FREE_FEATURES,
  },
  {
    // Paket Pro: populer, fitur dari `PRO_FEATURES`, dan daftar rencana dari `PLANNED_FEATURES`.
    id: "pro",
    name: "Pro",
    blurb: "Untuk pencari kerja serius yang ingin hasil.",
    icon: Sparkles,
    popular: true,
    highlight: "Paling Populer",
    features: PRO_FEATURES,
    planned: PLANNED_FEATURES,
  },
  {
    // Paket Kampus: tidak dibeli mandiri; satu butir yang mengarahkan menghubungi tim.
    id: "kampus",
    name: "Kampus",
    blurb: "Untuk kampus yang ingin membahas kebutuhan kerja sama.",
    icon: GraduationCap,
    features: ["Hubungi tim Applify untuk membahas kebutuhan kampus."],
  },
];

/**
 * SubscriptionPage : komponen halaman pilih paket.
 *
 * Parameter: tidak ada. Nilai kembali: elemen JSX.
 *
 * Hook dan state (useState = variabel yang bila diubah membuat layar digambar ulang):
 *   - user       : pengguna login dari useAuth (hanya untuk menampilkan email di header; bila kosong tampil "demo@applify.id").
 *   - current    : paket aktif dari useSubscription (tier, periodEnd, dan seterusnya) dibaca dari database.
 *   - navigate   : fungsi pindah halaman.
 *   - busyTier   : paket yang sedang diproses (untuk menampilkan spinner "Memuat..." di tombolnya), null = tidak ada.
 *   - kampusOpen : true = dialog Paket Kampus terbuka.
 *
 * Susunan tampilan (JSX tidak boleh diberi komentar di antara tag, jadi diuraikan di sini):
 *   1. Header lengket (sticky): logo Applify, email pengguna, tombol Kembali (ke /dashboard bila paket Free, ke
 *      /settings bila paket berbayar).
 *   2. Hero: judul "Mulai gratis, upgrade saat siap" dan, bila paket aktif bukan Free, lencana "Paket aktif" beserta
 *      tanggal berakhir (`new Date(...).toLocaleDateString("id-ID", ...)` = format tanggal Indonesia).
 *   3. Tiga kartu harga hasil `TIERS.map(...)`. Per kartu: lencana "Paling Populer" (kartu Pro, bila bukan paket
 *      aktif) atau "PAKET AKTIF" (paket yang sedang dipakai), harga dari PLAN_PRICE, daftar fitur, kotak "Rencana,
 *      belum tersedia" (hanya bila `planned` terisi), dan tombol. Teks tombol memakai rantai ternary:
 *      sedang proses -> "Memuat..."; paket aktif -> "Paket Saat Ini"; free -> "Aktifkan Gratis"; kampus ->
 *      "Hubungi Kami"; selain itu -> "Pilih Paket".
 *   4. Strip "Paket Kampus" dengan tautan ke /waitinglist (formulir minat).
 *   5. Dialog informasi Paket Kampus (Radix Dialog), terbuka saat `kampusOpen` true.
 *
 * Kalau diubah: menghapus pemeriksaan `isCurrent` membuat paket aktif tidak lagi ditandai. Kelas
 * `md:scale-[1.04]` hanya menonjolkan kartu Pro secara visual.
 */
function SubscriptionPage() {
    // useAuth() mengembalikan objek konteks; `{ user }` = destructuring: ambil properti `user` saja.
  // Pengguna login (untuk menampilkan email).
  const { user } = useAuth();
  // Paket aktif dan masa berlaku dari database lewat hook `useSubscription`.
  const current = useSubscription();
  // Fungsi pindah halaman lewat kode.
  const navigate = useNavigate();
  // Paket yang sedang diproses (tombolnya menampilkan "Memuat"); null = tidak ada.
  const [busyTier, setBusyTier] = useState<PlanTier | null>(null);
  // Dialog informasi paket Kampus terbuka atau tertutup.
  const [kampusOpen, setKampusOpen] = useState(false);

    /**
     * onSelect : handler saat tombol sebuah kartu paket ditekan.
     *
     * Parameter: tier = paket yang dipilih ("free", "pro", atau "kampus"). Nilai kembali: Promise<void> (fungsi async,
     * tetapi tidak ada `await` di dalamnya).
     *
     * Langkah kerja:
     *   1. Bila tier sama dengan paket aktif (`tier === current.tier`), tidak melakukan apa pun.
     *   2. Bila "kampus": buka dialog informasi (setKampusOpen(true)) lalu selesai. Tidak ada pembayaran.
     *   3. Selain itu isi busyTier (tombol kartu itu menjadi spinner dan dinonaktifkan).
     *   4. Bila "free": pindah ke /dashboard (tidak ada proses pembayaran untuk paket gratis).
     *   5. Selain itu (pro): pindah ke /payment dengan query `?plan=pro&from=/subscription`.
     *
     * Catatan jujur: `busyTier` tidak pernah direset ke null, jadi spinner bertahan sampai halaman berganti (karena
     * navigate selalu dipanggil, ini wajar). Properti `from` di query tidak dibaca oleh /payment (validateSearch di
     * src/routes/payment.tsx hanya membaca `plan`), jadi `from` diabaikan. `as any` pada argumen navigate mematikan
     * pemeriksaan tipe untuk objek search; alasan pastinya tidak tercatat di kode, kemungkinan karena tipe rute
     * /payment belum mencakup `from`.
     *
     * Kalau diubah: mengganti `to: "/payment"` mengarahkan pembelian ke halaman lain. Menghapus `return` setelah
     * navigate("/dashboard") membuat kode lanjut ke navigate("/payment") sehingga paket Free ikut membuka pembayaran.
     */
  const onSelect = async (tier: PlanTier) => {
    // Paket yang diklik sama dengan paket aktif: tidak berbuat apa pun.
    if (tier === current.tier) return;
    // Paket Kampus tidak dibeli mandiri: buka dialog informasi lalu berhenti.
    if (tier === "kampus") {
      setKampusOpen(true);
      return;
    }
    // Tandai paket yang sedang diproses.
    setBusyTier(tier);
    // Paket Free: tidak perlu bayar, langsung ke /dashboard.
    if (tier === "free") {
      navigate({ to: "/dashboard" });
      return;
    }
    // Paket berbayar: pindah ke /payment dengan `?plan=<paket>`; `as any` melewati pemeriksaan tipe router yang ketat untuk parameter pencarian.
    navigate({
      to: "/payment",
      search: { plan: tier, from: "/subscription" as const },
    } as any);
  };

    // Lihat JSDoc SubscriptionPage di atas untuk uraian lengkap susunan tampilan di bawah ini.
  return (
    // Pembungkus halaman penuh.
    <div className="min-h-screen bg-[#F4F1E8]">
      {/* Top bar */}
      {/* Kepala halaman yang menempel di atas. */}
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#F4F1E8]/85 border-b border-[color:var(--border)]">
        {/* Isi kepala. */}
        <div className="max-w-6xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          {/* Logo Applify yang menautkan ke beranda. */}
          <Link to="/" className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold">A</div>
            <span className="text-lg font-bold">Applify</span>
          </Link>
          {/* Kelompok kanan: email login dan tombol kembali. */}
          <div className="flex items-center gap-3">
            {/* Teks "Login sebagai" (disembunyikan di layar kecil). */}
            <span className="hidden sm:inline text-xs text-muted-foreground">
              Login sebagai <span className="font-semibold text-foreground">{user?.email ?? "demo@applify.id"}</span>
            </span>
            {/* Tautan kembali: ke /dashboard bila paket Free, selain itu ke /settings. */}
            <Link
              to={current.tier === "free" ? "/dashboard" : "/settings"}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      {/* Bagian hero. */}
      <section className="max-w-6xl mx-auto px-4 md:px-8 pt-12 md:pt-16 pb-8 text-center">
        {/* Label kecil. */}
        <p className="text-xs uppercase tracking-[0.22em] text-[#0A5BE0] font-bold">Harga</p>
        {/* Judul halaman. */}
        <h1 className="mt-3 font-display text-3xl md:text-5xl font-extrabold tracking-tight">
          Mulai gratis, <span className="text-gradient-primary">upgrade saat siap.</span>
        </h1>
        {/* Kalimat pengantar. */}
        <p className="mt-4 text-muted-foreground max-w-2xl mx-auto">
          Pilih paket yang paling cocok. Langkah berikutnya akan ditampilkan setelah kamu memilih paket.
        </p>

        {/* Lencana paket aktif hanya bila bukan Free. */}
        {current.tier !== "free" && (
          // Lencana hijau.
          <div className="mt-6 inline-flex items-center gap-2 rounded-full border-2 border-[#1C9656]/30 bg-[#1C9656]/5 px-4 py-1.5 text-sm">
            <Sparkles className="h-3.5 w-3.5 text-[#1C9656]" />
            <span>
              Paket aktif: <span className="font-bold capitalize">{current.tier}</span>
              {/* Tanggal berlaku hanya bila ada. */}
              {current.periodEnd && (
                <span className="text-muted-foreground">
                  {" · aktif sampai "}
                  {new Date(current.periodEnd).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}
                </span>
              )}
            </span>
          </div>
        )}
      </section>

      {/* Pricing cards */}
      {/* Bagian kartu harga. */}
      <section className="max-w-6xl mx-auto px-4 md:px-8 pb-16">
        {/* Grid tiga kolom. */}
        <div className="grid gap-6 md:grid-cols-3 md:items-stretch">
          {/* Satu kartu untuk tiap paket di daftar `TIERS`. */}
          {TIERS.map((t) => {
            // Harga paket dari tabel `PLAN_PRICE`.
            const price = PLAN_PRICE[t.id];
            // Paket ini sama dengan paket aktif pengguna.
            const isCurrent = current.tier === t.id;
            return (
              // Kartu paket; paket populer diperbesar sedikit, paket aktif diberi cincin hijau.
              <div
                key={t.id}
                className={`relative glass rounded-3xl p-7 flex flex-col ${
                  t.popular ? "md:scale-[1.04] ring-2 ring-[#0A5BE0]" : ""
                } ${isCurrent ? "ring-2 ring-[#1C9656]" : ""}`}
              >
                {/* Lencana "Paling Populer" hanya bila bukan paket aktif. */}
                {t.popular && !isCurrent && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#0A5BE0] text-white text-xs font-bold px-3 py-1 rounded-full">
                    {t.highlight}
                  </span>
                )}
                {/* Lencana "PAKET AKTIF" bila ini paket aktif. */}
                {isCurrent && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-[#1C9656] text-white text-xs font-bold px-3 py-1 rounded-full">
                    PAKET AKTIF
                  </span>
                )}

                {/* Baris ikon dan nama paket. */}
                <div className="flex items-center gap-2">
                  <div className={`h-9 w-9 rounded-lg grid place-items-center ${t.popular ? "bg-[#0A5BE0] text-white" : "bg-black/[5%] text-foreground"}`}>
                    <t.icon className="h-4 w-4" />
                  </div>
                  <h3 className="font-display text-lg font-bold">{t.name}</h3>
                </div>

                {/* Kalimat pendek tentang paket. */}
                <p className="mt-3 text-sm text-muted-foreground">{t.blurb}</p>

                {/* Harga dan periode. */}
                <div className="mt-5 flex items-baseline gap-1">
                  <span className="font-display text-4xl font-extrabold">{price.label}</span>
                  <span className="text-sm text-muted-foreground">{price.period}</span>
                </div>

                {/* Daftar fitur. */}
                <ul className="mt-6 space-y-3 flex-1">
                  {/* Satu <li> untuk tiap fitur. */}
                  {t.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm">
                      <Check className="h-4 w-4 text-[#1C9656] mt-0.5 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>

                {/* Kotak "Rencana, belum tersedia" hanya bila ada fitur rencana. */}
                {t.planned && t.planned.length > 0 && (
                  <div className="mt-5 rounded-xl bg-black/[3%] p-3 text-xs text-muted-foreground">
                    <p className="font-semibold text-foreground">Rencana, belum tersedia:</p>
                    <ul className="mt-1 list-disc pl-4 space-y-1">
                      {t.planned.map((f) => <li key={f}>{f}</li>)}
                    </ul>
                  </div>
                )}

                {/* Tombol pilih paket: memanggil `onSelect`; dinonaktifkan selama paket ini diproses. */}
                <button
                  onClick={() => onSelect(t.id)}
                  disabled={busyTier === t.id}
                  className={`mt-7 inline-flex justify-center items-center h-11 rounded-xl text-sm font-semibold transition disabled:opacity-60 ${
                    isCurrent
                      ? "border-2 border-[color:var(--border)] bg-white hover:bg-black/[3%]"
                      : t.popular
                      ? "bg-[#16150F] text-[#F4F1E8] hover:bg-black"
                      : "border-2 border-[color:var(--border)] bg-white hover:bg-black/[3%]"
                  }`}
                >
                  {/* Isi tombol: pemutar saat proses, "Paket Saat Ini" bila aktif, "Aktifkan Gratis" untuk Free, "Hubungi Kami" untuk Kampus, selain itu "Pilih Paket". */}
                  {busyTier === t.id ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                      Memuat…
                    </>
                  ) : isCurrent ? (
                    "Paket Saat Ini"
                  ) : t.id === "free" ? (
                    "Aktifkan Gratis"
                  ) : t.id === "kampus" ? (
                    <>
                      <Building2 className="h-3.5 w-3.5 mr-1.5" />
                      Hubungi Kami
                    </>
                  ) : (
                    <>
                      Pilih Paket <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>

        {/* Catatan di bawah kartu. */}
        <p className="mt-8 text-center text-xs text-muted-foreground max-w-2xl mx-auto">
          Detail paket dan langkah berikutnya ditampilkan sebelum kamu melanjutkan.
        </p>
      </section>

      {/* Trust strip */}
      {/* Bagian khusus Paket Kampus. */}
      <section className="max-w-6xl mx-auto px-4 md:px-8 pb-20">
        {/* Kartu kaca. */}
        <div className="glass rounded-2xl p-5 md:p-6 flex flex-col md:flex-row items-start md:items-center gap-4 md:gap-6">
          {/* Kolom teks. */}
          <div className="flex-1">
            <p className="text-xs uppercase tracking-[0.22em] text-[#1C9656] font-bold">Paket Kampus</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Paket Kampus belum bisa dipilih melalui pembayaran mandiri. Kamu dapat mengisi formulir minat untuk memberi tahu tim Applify tentang kebutuhan kampus.
            </p>
          </div>
          {/* Tautan ke formulir minat (/waitinglist). */}
          <Link to="/waitinglist" className="inline-flex min-h-11 items-center justify-center rounded-xl border-2 border-[color:var(--border)] bg-white px-4 text-sm font-semibold hover:bg-black/[3%] transition">
            Isi formulir minat
          </Link>
        </div>
      </section>

      {/* Dialog informasi Paket Kampus (komponen shadcn/ui di atas Radix); terbuka bila `kampusOpen` benar. */}
      <Dialog open={kampusOpen} onOpenChange={setKampusOpen}>
        {/* Isi dialog. */}
        <DialogContent className="max-w-md">
          {/* Kepala dialog. */}
          <DialogHeader>
            {/* Judul dialog dengan ikon. */}
            <DialogTitle className="flex items-center gap-2">
              <GraduationCap className="h-5 w-5 text-[#0A5BE0]" aria-hidden="true" />
              Informasi Paket Kampus
            </DialogTitle>
            {/* Penjelasan dialog. */}
            <DialogDescription>
              Paket Kampus belum bisa diaktifkan melalui pembayaran mandiri. Formulir minat mencatat kebutuhan kampus dan bukan pesanan.
            </DialogDescription>
          </DialogHeader>
          {/* Kaki dialog berisi dua tombol. */}
          <DialogFooter className="gap-2 sm:gap-2">
            {/* Tombol "Tutup". */}
            <button
              type="button"
              onClick={() => setKampusOpen(false)}
              className="min-h-11 rounded-xl border-2 border-[#999999] px-4 text-sm font-semibold hover:bg-black/[4%] transition"
            >
              Tutup
            </button>
            {/* Tautan ke formulir minat. */}
            <Link
              to="/waitinglist"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#16150F] px-5 text-sm font-semibold text-[#F4F1E8] hover:bg-black transition"
            >
              Isi formulir minat
            </Link>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

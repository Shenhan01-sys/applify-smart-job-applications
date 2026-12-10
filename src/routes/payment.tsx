/**
 * src/routes/payment.tsx : halaman PEMBAYARAN SIMULASI untuk paket Pro (URL: /payment).
 *
 * PERAN FILE
 * Menampilkan alur bayar dua langkah untuk paket berbayar: (1) pengguna memilih metode (GoPay, OVO, DANA, atau QRIS),
 * (2) layar "Selesaikan pembayaran" lengkap dengan ringkasan pesanan, lalu tombol "Konfirmasi & Bayar". PENTING: ini
 * SIMULASI. Tidak ada payment gateway sungguhan dan tidak ada uang yang bergerak. Tombol konfirmasi hanya menunggu
 * 1,4 detik buatan, lalu menulis "struk demo" ke localStorage browser (fungsi `activateSimulatedCheckout`) dan
 * berpindah ke /payment/success. Paket pengguna di basis data TIDAK berubah. Kotak "Mode demo" di layar menegaskan
 * hal ini, dan kode kuncinya (src/lib/subscriptionStore.ts) memuat catatan yang sama.
 *
 * ROUTING BERBASIS FILE
 * Nama file `payment.tsx` menjadi URL `/payment`. Saudaranya `payment.success.tsx` menjadi `/payment/success` (titik di
 * nama file = garis miring di URL). Daftar rute dibuat otomatis oleh plugin TanStackRouterVite ke
 * src/routeTree.gen.ts, bukan routes/web.php manual. Rute ini punya tiga lapis penjaga di `beforeLoad` (lihat `Route`).
 *
 * POSISI DI ALUR APPLIFY
 * Alur penagihan: /subscription (pilih paket) -> /payment (file ini) -> /payment/success (struk).
 * Dipanggil dari: src/routes/subscription.tsx (tombol pilih paket Pro memanggil navigate ke /payment dengan `?plan=pro`).
 * Memanggil / membaca:
 *   - src/lib/subscriptionStore.ts : `PLAN_PRICE` (harga), `parsePlanSearch` (menyaring `?plan=`),
 *     `activateSimulatedCheckout` (menulis struk demo), tipe `PlanTier` dan `PaymentMethod`.
 *   - src/lib/appConfig.ts `isBillingEnabled` (saklar fitur penagihan, env `VITE_ENABLE_BILLING`).
 *   - src/contexts/AuthContext.tsx `useAuth` (menampilkan email pengguna di ringkasan).
 *   - src/lib/supabase.ts (hanya untuk memeriksa sesi login di `beforeLoad`).
 *   - Tujuan: /payment/success (src/routes/payment.success.tsx), /subscription, /dashboard, /login.
 *
 * ANALOGI LARAVEL
 * Mirip halaman checkout di toko Laravel (CheckoutController dengan view pilih metode), tetapi tanpa Midtrans/Xendit/
 * Cashier: "bayar" di sini hanya menyimpan data demo di browser. Penjaga `beforeLoad` setara tiga middleware berantai
 * (fitur menyala, mode demo, wajib login).
 *
 * DAFTAR ISI
 *   - isMockMode        : pembantu mode demo (env VITE_MOCK_MODE).
 *   - PaymentSearch     : tipe query string (hanya `plan`).
 *   - Route             : definisi rute dan penjaga akses.
 *   - MethodInfo        : bentuk data satu metode pembayaran.
 *   - METHODS           : daftar empat metode pembayaran dan warna mereknya.
 *   - formatRupiah      : mengubah angka menjadi teks "Rp 69.000".
 *   - PaymentPage       : komponen halaman (state, efek pengalihan, onConfirm, tampilan dua langkah).
 *   - PaymentInstructions : tampilan langkah 2 (QR atau tautan dompet digital, tombol konfirmasi).
 *   - QrPattern         : gambar SVG kotak-kotak yang MENYERUPAI kode QR (hiasan, tidak bisa dipindai).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apakah pembayaran ini sungguhan? Apa yang berubah di database setelah klik bayar?
 *   J: Bukan sungguhan. `activateSimulatedCheckout` hanya menulis `applify_subscription_v1` ke localStorage browser
 *      dan memicu peristiwa agar halaman struk membacanya. Tabel `subscriptions` di Postgres tidak disentuh. Paket
 *      sebenarnya (Free atau Pro, yang menentukan model AI dan kuota) dibaca dari basis data, bukan dari struk ini.
 *   T: Kenapa halaman ini bisa tidak terbuka sama sekali?
 *   J: `beforeLoad` pertama memeriksa `isBillingEnabled()`. Bila env `VITE_ENABLE_BILLING` tidak bernilai "true",
 *      pengguna dialihkan ke /dashboard. Tujuannya: langganan dan pembayaran disembunyikan dari uji coba (komentar di kode).
 *   T: Mengapa paket "kampus" tidak boleh dibayar di sini?
 *   J: Paket Kampus tidak punya harga tetap (lihat komentar `PLAN_PRICE.kampus`); efek di PaymentPage mengalihkan
 *      `plan === "kampus"` atau tanpa `plan` kembali ke /subscription.
 *   T: Dari mana nomor/tagihan "virtual account"?
 *   J: Tidak dari mana pun yang nyata. Variabel `vaNumber` di PaymentInstructions dibuat dengan Math.random, tetapi tidak
 *      dipakai di tampilan.
 */

// createFileRoute = pembuat rute berbasis file. redirect = pengalih halaman yang di-`throw` di `beforeLoad` (mirip
// `return redirect()` di middleware Laravel). useNavigate = hook untuk berpindah halaman lewat kode. Link = tautan internal
// tanpa muat ulang halaman.
import { createFileRoute, redirect, useNavigate, Link } from "@tanstack/react-router";
// Saklar fitur penagihan: `isBillingEnabled()` benar hanya bila env VITE_ENABLE_BILLING bernilai "true" (src/lib/appConfig.ts).
import { isBillingEnabled } from "@/lib/appConfig";
// useEffect = kode yang jalan setelah layar tergambar dan saat dependensinya berubah. useState = variabel yang bila
// berubah menggambar ulang layar.
import { useEffect, useState } from "react";
// lucide-react = pustaka ikon SVG berbentuk komponen React. Catatan: ikon `X` diimpor tetapi tidak dipakai di file ini.
import {
  // Ikon panah, dompet, ponsel, kode QR, perisai, dan gembok.
  ArrowLeft, Wallet, Smartphone, QrCode, ShieldCheck, Lock,
  // Ikon centang, spinner, salin, peringatan, bintang, dan silang.
  CheckCircle2, Loader2, Copy, AlertCircle, Sparkles, X,
// Seluruh ikon berasal dari pustaka lucide-react.
} from "lucide-react";
// Hook akses status login (src/contexts/AuthContext.tsx); di sini hanya dipakai untuk menampilkan `user.email`.
import { useAuth } from "@/contexts/AuthContext";
// Dari src/lib/subscriptionStore.ts: PLAN_PRICE = tabel harga per paket; activateSimulatedCheckout = menyimpan struk demo di
// localStorage; parsePlanSearch = menyaring nilai `?plan=` (hanya free/pro/kampus yang lolos); `type PlanTier` dan
// `type PaymentMethod` = tipe saja (`type` di depan nama berarti hanya dipakai saat kompilasi, tidak ada di hasil JavaScript).
import {
  // Tabel harga per paket (jumlah angka, label, periode).
  PLAN_PRICE,
  // CATATAN SIDANG: fungsi pembayaran SIMULASI. Hanya menulis struk ke localStorage browser, tidak memanggil gateway dan tidak mengubah database.
  activateSimulatedCheckout,
  // Pengurai ?plan= dari URL; hanya menerima free, pro, atau kampus.
  parsePlanSearch,
  // `type` di depan = yang diimpor hanya tipe (hilang saat kompilasi).
  type PlanTier,
  // Tipe pilihan metode pembayaran.
  type PaymentMethod,
// Sumbernya src/lib/subscriptionStore.ts.
} from "@/lib/subscriptionStore";

/**
 * isMockMode : benar bila env `VITE_MOCK_MODE` bernilai persis "true" (mode demo). `import.meta.env` = cara Vite membaca
 * variabel env saat build. Di mode demo penjaga login dilewati.
 * Kalau diubah: mode demo menyala lebih longgar bila pembandingan diganti, sehingga halaman terbuka tanpa login.
 */
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * PaymentSearch : bentuk query string halaman ini. `plan?` = paket yang dibeli (opsional; `?` berarti boleh tidak ada).
 * Dipakai sebagai tipe hasil `validateSearch`, sehingga `Route.useSearch()` bertipe `{ plan?: PlanTier }`.
 */
type PaymentSearch = {
  // Paket yang dipilih dari query `?plan=` (free, pro, atau kampus); opsional.
  plan?: PlanTier;
};

/**
 * Route : definisi rute `/payment`.
 *
 * Opsi yang dipakai:
 *   - validateSearch : menyaring `?plan=...`. `parsePlanSearch` mengembalikan "free", "pro", "kampus", atau undefined bila
 *                      nilainya asing (nilai asing dibuang, tidak menimbulkan galat).
 *   - beforeLoad     : penjaga yang jalan sebelum halaman tampil, tiga lapis berurutan:
 *                      1. billing mati  -> redirect /dashboard,
 *                      2. mode demo     -> lanjut tanpa cek login,
 *                      3. tanpa sesi    -> redirect /login (tanpa parameter `redirect`, jadi setelah login pengguna tidak
 *                         otomatis kembali ke sini).
 *   - head           : judul tab "Pembayaran". Catatan: tidak ditemukan `<HeadContent />` atau `document.title` di src yang
 *                      membaca opsi ini, jadi kemungkinan belum berpengaruh (dugaan dari pencarian kode).
 *   - component      : komponen halaman `PaymentPage`.
 *
 * Kalau diubah: menghapus baris pertama `beforeLoad` membuat halaman pembayaran simulasi terbuka di produksi walau fitur
 * penagihan dimatikan. Menukar urutan lapisan 1 dan 3 mengubah ke mana pengguna tak login dialihkan.
 */
export const Route = createFileRoute("/payment")({
    // `(input: Record<string, unknown>): PaymentSearch => ({ ... })` = fungsi panah yang mengembalikan objek; tanda kurung
    // di sekeliling `{ ... }` wajib agar JavaScript menganggapnya objek, bukan blok kode.
  // Saring query string mentah (`input`) menjadi objek berbentuk `PaymentSearch`; kurung di sekeliling `{...}` wajib agar dibaca sebagai objek, bukan blok kode.
  validateSearch: (input: Record<string, unknown>): PaymentSearch => ({
    // `parsePlanSearch` hanya meloloskan "free", "pro", atau "kampus"; nilai lain menjadi undefined.
    plan: parsePlanSearch(input.plan),
  }),
    // `async` karena menunggu pembacaan sesi. Melempar `redirect(...)` menghentikan pemuatan halaman dan berpindah.
  /**
   * `beforeLoad` = penjaga rute yang jalan sebelum halaman digambar (mirip middleware Laravel).
   * Kalau diubah: bila lapis `isBillingEnabled` dihapus, halaman pembayaran simulasi terbuka bagi semua pengguna walau fitur penagihan dimatikan.
   */
  beforeLoad: async () => {
    // Langganan dan pembayaran disembunyikan dari uji coba kecuali VITE_ENABLE_BILLING=true.
        // Lapis 1: fitur penagihan mati (bawaan) -> kembali ke dashboard. Efek: URL /payment tidak bisa dibuka tanpa env aktif.
    // Lapis 1: bila penagihan mati, alihkan ke /dashboard.
    if (!isBillingEnabled()) throw redirect({ to: "/dashboard" });
        // Lapis 2: mode demo tidak butuh login.
    // Lapis 2: mode demo tidak butuh login.
    if (isMockMode()) return;
        // Destructuring bersarang `{ data: { session } }` dari hasil `getSession()`; `session` null bila belum login.
    // Baca sesi login tersimpan; destructuring bersarang mengambil `data.session`.
    const { data: { session } } = await supabase.auth.getSession();
    // Belum login: alihkan ke /login.
    if (!session) throw redirect({ to: "/login" });
  },
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Pembayaran — Applify" }] }),
  // Komponen yang digambar bila semua penjaga lolos.
  component: PaymentPage,
});

// Catatan: import ini ada di tengah file (setelah `Route`). Itu sah: `import` di JavaScript "diangkat" (hoisting) dan
// dijalankan lebih dulu daripada kode lain, sehingga `supabase` sudah tersedia saat `beforeLoad` dipanggil. Gaya
// penulisannya tidak lazim; alasan pastinya tidak tercatat di kode.
import { supabase } from "@/lib/supabase";

/**
 * MethodInfo : bentuk data satu metode pembayaran.
 *   - id          : kunci metode (tipe `PaymentMethod`: "gopay", "ovo", "dana", "qris").
 *   - name        : nama tampilan. tagline : keterangan satu baris.
 *   - icon        : komponen ikon (`typeof Wallet` = "tipe sama dengan komponen Wallet").
 *   - badge?      : teks lencana opsional (misalnya "Populer"). recommended? : bila benar, lencana tampil.
 *   - brand       : kelas warna Tailwind (latar dan teks) dan teks logo sederhana untuk kotak merek.
 */
interface MethodInfo {
  // Id metode pembayaran (gopay, ovo, dana, qris).
  id: PaymentMethod;
  // Nama yang ditampilkan.
  name: string;
  // Keterangan singkat di kartu.
  tagline: string;
  // Komponen ikon metode.
  icon: typeof Wallet;
  // Lencana opsional (misalnya "Populer").
  badge?: string;
  // Metode yang direkomendasikan (menampilkan lencana).
  recommended?: boolean;
  // Warna dan teks logo merek di kartu.
  brand: { bg: string; text: string; logo: string };
}

/**
 * METHODS : daftar empat metode pembayaran yang ditawarkan (GoPay, OVO, DANA, QRIS), berurutan seperti tampil.
 *
 * Hanya data tampilan: logo adalah teks di kotak berwarna, bukan logo resmi, dan tidak ada integrasi API.
 * Kalau diubah: menambah satu objek menambah satu kartu pilihan; id baru harus ditambahkan juga ke tipe `PaymentMethod`
 * di src/lib/subscriptionStore.ts, dan ke cabang tampilan di `PaymentInstructions` (kalau tidak, panel instruksi kosong).
 */
const METHODS: MethodInfo[] = [
  // Satu objek per metode pembayaran yang ditawarkan.
  // Metode 1: GoPay.
  {
    id: "gopay",
    // Nama tampil.
    name: "GoPay",
    // Keterangan di bawah nama.
    tagline: "Bayar dari aplikasi Gojek",
    // Komponen ikon.
    icon: Smartphone,
    // Teks lencana.
    badge: "Populer",
    // true = lencana ditampilkan.
    recommended: true,
    // Warna merek untuk kotak logo (kelas Tailwind) dan teks logonya.
    brand: { bg: "bg-[#00AED6]", text: "text-white", logo: "Gopay" },
  },
  // Metode 2: OVO.
  {
    id: "ovo",
    // Nama tampil.
    name: "OVO",
    // Keterangan.
    tagline: "Saldo OVO atau OVO Premier",
    // Ikon dompet.
    icon: Wallet,
    // Warna merek ungu.
    brand: { bg: "bg-[#4F2D7F]", text: "text-white", logo: "OVO" },
  },
  // Metode 3: DANA.
  {
    id: "dana",
    // Nama tampil.
    name: "DANA",
    // Keterangan.
    tagline: "Dompet digital DANA",
    // Ikon dompet.
    icon: Wallet,
    // Warna merek biru.
    brand: { bg: "bg-[#118EEA]", text: "text-white", logo: "DANA" },
  },
  // Metode 4: QRIS.
  {
    id: "qris",
    // Nama tampil.
    name: "QRIS",
    // Keterangan.
    tagline: "Scan QR dari aplikasi bank / e-wallet",
    // Ikon kode QR.
    icon: QrCode,
    // Warna hitam dengan teks hijau muda.
    brand: { bg: "bg-[#16150F]", text: "text-[#D2F801]", logo: "QRIS" },
  },
];

/**
 * formatRupiah : mengubah angka menjadi teks mata uang rupiah, misalnya 69000 -> "Rp 69.000".
 *
 * Parameter: `amount` = jumlah dalam rupiah. Nilai kembali: string.
 * `Intl.NumberFormat("id-ID", ...)` = pemformat angka bawaan browser menurut lokal Indonesia (titik sebagai pemisah ribuan).
 * `maximumFractionDigits: 0` = tanpa sen. Kalau diubah: mengganti "id-ID" ke "en-US" mengubah pemisah dan posisi simbol.
 */
function formatRupiah(amount: number): string {
  // `Intl.NumberFormat` memformat angka sebagai rupiah (contoh: 69000 menjadi "Rp69.000") tanpa pecahan.
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(amount);
}

/**
 * PaymentPage : komponen halaman pembayaran (dua langkah: "choose" lalu "instruct").
 *
 * Props: tidak ada; data dari query string (`plan`) dan state. Nilai kembali: JSX.
 * Langkah kerja:
 *   1. Ambil `plan` dari URL; tentukan `tier` (bawaan "pro") dan `price` dari `PLAN_PRICE`.
 *   2. Efek: bila tidak ada `plan` atau plan = "kampus", pindah ke /subscription.
 *   3. Langkah "choose": pengguna menekan salah satu kartu metode (menyimpan `selected`), lalu "Lanjut ke Pembayaran".
 *   4. Langkah "instruct": tampil `PaymentInstructions` (QR atau tautan dompet digital).
 *   5. `onConfirm`: simulasi bayar, simpan struk demo, pindah ke /payment/success.
 * Efek samping: menulis localStorage (lewat `activateSimulatedCheckout`) dan berpindah halaman.
 * Kalau diubah: bila efek pengalihan dihapus, pengguna yang membuka /payment tanpa `?plan=` tetap melihat tagihan paket Pro
 * (karena `tier` bawaan "pro") dan paket Kampus tampil dengan harga 0.
 */
function PaymentPage() {
    // Dari query string yang sudah disaring `validateSearch` (undefined bila tidak ada atau tidak sah).
  // Paket dari query string yang sudah disaring `validateSearch`.
  const { plan } = Route.useSearch();
  // Fungsi pindah halaman lewat kode.
  const navigate = useNavigate();
    // Hanya `user` yang dipakai (email di ringkasan pesanan).
  // Pengguna login (dipakai menampilkan email di ringkasan).
  const { user } = useAuth();
    // State: `selected` = metode yang dipilih (null = belum), tipe generic `<PaymentMethod | null>`; `processing` = sedang
    // "memproses" (tombol nonaktif); `step` = langkah aktif, hanya "choose" atau "instruct".
  // Metode yang dipilih; null = belum memilih.
  const [selected, setSelected] = useState<PaymentMethod | null>(null);
  // `true` selama simulasi pembayaran berjalan (tombol dinonaktifkan).
  const [processing, setProcessing] = useState(false);
  // Langkah aktif: "choose" (pilih metode) atau "instruct" (petunjuk bayar).
  const [step, setStep] = useState<"choose" | "instruct">("choose");

    // `plan ?? "pro"`: operator nullish; pakai "pro" bila `plan` undefined atau null. `PLAN_PRICE[tier]` mengambil harga
    // dari tabel (Pro = 69000 rupiah per bulan).
  // Paket yang dibayar; bawaan "pro" bila tidak ada.
  const tier: PlanTier = plan ?? "pro";
  // Harga paket dari tabel `PLAN_PRICE`.
  const price = PLAN_PRICE[tier];

    // useEffect dengan dependensi `[plan, navigate]`: dijalankan setelah render pertama dan setiap `plan` berubah.
    // Layar sempat tergambar satu kali sebelum pengalihan terjadi (efek jalan sesudah render).
  /**
   * Efek penjaga: jalan setelah render dan setiap `plan` atau `navigate` berubah.
   * Kalau diubah: bila efek dihapus, URL /payment tanpa `?plan=pro` atau dengan paket kampus tetap menampilkan formulir bayar dengan harga yang salah.
   */
  useEffect(() => {
    // Paket Kampus tidak punya harga tetap dan tidak dibayar mandiri: kembali ke halaman paket.
    // Tanpa paket atau paket Kampus (tidak punya harga tetap dan tidak dibayar mandiri).
    if (!plan || plan === "kampus") {
      // Kembali ke halaman pilih paket.
      navigate({ to: "/subscription" });
    }
  // Dependensi [plan, navigate]. Kalau array dikosongkan, perubahan ?plan di URL tanpa pindah halaman tidak diperiksa lagi. Cara lain yang hasilnya sama: melakukan redirect di beforeLoad rute, seperti middleware di Laravel.
  }, [plan, navigate]);

    /**
     * onConfirm : "membayar" secara simulasi lalu menuju halaman sukses.
     *
     * Parameter: tidak ada. Nilai kembali: Promise<void>.
     * Langkah kerja:
     *   1. Keluar bila belum ada metode terpilih.
     *   2. Nyalakan `processing` (tombol menampilkan "Memproses...").
     *   3. Tunggu 1400 ms buatan (`new Promise((r) => setTimeout(r, 1400))`): hanya agar terasa seperti ada proses.
     *   4. `activateSimulatedCheckout(tier, selected)`: menulis struk (id transaksi `TRX-...`, tanggal aktif, tanggal
     *      habis) ke localStorage, lalu mengembalikan struk itu.
     *   5. Matikan `processing` dan `navigate` ke /payment/success dengan query `?txn=<id transaksi>`.
     * Efek samping: tulis localStorage `applify_subscription_v1`. TIDAK memanggil server dan tidak mengubah paket di database.
     * Kalau diubah: bila baris ke-3 dihapus, tombol langsung berpindah (tanpa jeda); bila `activateSimulatedCheckout`
     * dihapus, halaman sukses kehilangan struknya. `as any` pada argumen navigate mematikan pemeriksaan tipe path rute
     * (tipe `search` tidak cocok persis dengan definisi rute /payment/success).
     */
  const onConfirm = async () => {
    // Tanpa metode terpilih tombol tidak berbuat apa pun.
    if (!selected) return;
    // Nyalakan penanda proses.
    setProcessing(true);
    /**
     * Jeda buatan 1,4 detik (`setTimeout` dibungkus Promise) untuk meniru waktu pemrosesan gateway. Ini SIMULASI: tidak ada panggilan ke penyedia pembayaran.
     */
    await new Promise((r) => setTimeout(r, 1400));  // jeda tiruan, bukan panggilan jaringan
    // Aktifkan langganan simulasi (disimpan di localStorage lewat `subscriptionStore`); mengembalikan id transaksi tiruan.
    const result = activateSimulatedCheckout(tier, selected);
    // Matikan penanda proses.
    setProcessing(false);
    // Pindah ke halaman sukses dengan id transaksi di query `?txn=`.
    navigate({
      // CATATAN SIDANG: halaman ini simulasi. Jawab terus terang: belum ada gateway pembayaran; Midtrans atau Xendit baru rencana. Cara memperbaiki: backend membuat transaksi di gateway, lalu paket diaktifkan lewat webhook resmi gateway, bukan oleh browser.
      to: "/payment/success",
      // Bila transactionId kosong, kirim teks kosong.
      search: { txn: result.transactionId ?? "" },
    } as any);
  };

    // `find` mengembalikan elemen pertama yang cocok atau undefined; `?? null` mengubahnya menjadi null supaya tipenya
    // `MethodInfo | null`.
  // Cari data metode terpilih di daftar; `?? null` mengubah undefined menjadi null.
  const currentMethod = METHODS.find((m) => m.id === selected) ?? null;

    // STRUKTUR TAMPILAN (JSX, tidak boleh dikomentari di dalam markup):
    //   - Header lengket (`sticky top-0`): logo Applify (tautan ke /subscription) dan teks "Pembayaran aman & terenkripsi"
    //     (teks statis, bukan hasil pemeriksaan keamanan sungguhan).
    //   - Stepper tiga bulatan "Pilih Paket", "Pembayaran", "Konfirmasi": bulatan pertama selalu hijau (selesai),
    //     kedua biru (aktif). Posisi aktif ditulis tetap (`i === 1`), tidak mengikuti state `step`.
    //   - Kolom kiri: tombol kembali (teksnya berganti menurut `step`), lalu bila `step === "choose"` daftar kartu metode
    //     (`METHODS.map(...)`, kartu terpilih diberi cincin biru) dan tombol "Lanjut ke Pembayaran" (nonaktif sampai ada pilihan);
    //     bila `step === "instruct"` dan metode terpilih ada, komponen <PaymentInstructions />.
    //   - Kolom kanan (<aside>): "Ringkasan Pesanan" berisi paket, periode, metode, email login (atau demo@applify.id
    //     bila tidak ada), dan total dalam rupiah. Lencana "PCI-DSS" dan "TLS 1.3" adalah teks statis, bukan sertifikasi
    //     yang diperiksa kode ini.
    // Pola JSX: `{kondisi && (<elemen/>)}` = tampil bila benar (seperti @if di Blade); `{cond ? A : B}` = pilih salah satu;
    // `(step === "instruct" ? A : B)` di `onClick` = tombol kembali punya dua perilaku menurut langkah.
  return (
    // Pembungkus halaman penuh.
    // Wadah halaman penuh.
    <div className="min-h-screen bg-[#F4F1E8]">
      {/* Kepala halaman yang menempel di atas. */}
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#F4F1E8]/85 border-b border-[color:var(--border)]">
        {/* Isi kepala: logo di kiri dan teks keamanan di kanan. */}
        <div className="max-w-5xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          {/* Logo Applify yang menautkan ke /subscription. */}
          <Link to="/subscription" className="flex items-center gap-2">
            {/* Kotak logo huruf A. */}
            <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold">A</div>
            {/* Nama aplikasi. */}
            <span className="text-lg font-bold">Applify</span>
          </Link>
          {/* Teks statis "Pembayaran aman & terenkripsi" (bukan hasil pemeriksaan keamanan sungguhan). */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {/* Ikon gembok. */}
            <Lock className="h-3.5 w-3.5" />
            {/* CATATAN SIDANG: kalimat ini teks statis. Tidak ada pemeriksaan enkripsi di kode dan tidak ada pembayaran sungguhan. Sebaiknya diganti keterangan mode demo di semua bagian halaman. */}
            Pembayaran aman & terenkripsi
          </div>
        </div>
      </header>

      {/* Stepper */}
      {/* Stepper tiga langkah: Pilih Paket, Pembayaran, Konfirmasi. */}
      <div className="max-w-5xl mx-auto px-4 md:px-8 pt-6">
        {/* Baris penunjuk langkah (stepper). */}
        <div className="flex items-center gap-2 text-xs">
          {/* Satu bulatan untuk tiap langkah. */}
          {["Pilih Paket", "Pembayaran", "Konfirmasi"].map((label, i) => {
            // Langkah aktif ditulis tetap pada indeks 1 (Pembayaran), tidak mengikuti state.
            const active = i === 1;
            // Langkah pertama dianggap selesai.
            const done = i === 0;
            // Kembalikan satu bulatan beserta labelnya.
            return (
              // Satu langkah.
              // key memakai label karena unik.
              <div key={label} className="flex items-center gap-2">
                {/* Bulatan nomor: hijau bila selesai, biru bila aktif, abu-abu selainnya. */}
                {/* Bulatan nomor langkah. */}
                {/* className: Kelas bulatan disusun menurut status. */}
                <div
                  className={`h-6 w-6 rounded-full grid place-items-center text-xs font-bold ${
                    // Langkah yang sudah selesai:
                    done
                      // hijau.
                      ? "bg-[#1C9656] text-white"
                      // Bukan selesai; cek apakah sedang aktif:
                      : active
                      // biru.
                      ? "bg-[#0A5BE0] text-white"
                      // selain itu abu-abu.
                      : "bg-black/[8%] text-muted-foreground"
                  // Akhir template string.
                  }`}
                >
                  {/* Isi bulatan: centang bila selesai, selain itu nomor urut (i mulai dari 0, jadi ditambah 1). */}
                  {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : i + 1}
                </div>
                {/* Teks nama langkah. */}
                <span className={active ? "font-semibold text-foreground" : "text-muted-foreground"}>{label}</span>
                {/* Garis penghubung antar langkah (kecuali setelah langkah terakhir). */}
                {i < 2 && <span className="w-6 h-px bg-[color:var(--border)] mx-1" />}
              </div>
            );
          })}
        </div>
      </div>

      {/* Area isi: kolom kiri (pilih metode) dan kolom kanan 320px (ringkasan). */}
      <main className="max-w-5xl mx-auto px-4 md:px-8 py-8 grid lg:grid-cols-[1fr_320px] gap-6">
        {/* Left: method picker / instructions */}
        {/* Kolom kiri: pilih metode atau petunjuk bayar. */}
        <section>
          {/* Tombol kembali: bila di langkah petunjuk kembali ke pilihan metode, selain itu ke /subscription. */}
          {/* onClick: Perilaku tombol kembali bergantung langkah: dari instruksi balik ke pilihan metode; dari pilihan balik ke halaman paket. */}
          {/* className: Kelas tampilan. */}
          <button
            onClick={() => (step === "instruct" ? setStep("choose") : navigate({ to: "/subscription" }))}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4"
          >
            {/* Ikon panah. */}
            <ArrowLeft className="h-3.5 w-3.5" />
            {/* Teks tombol mengikuti langkah. */}
            {step === "instruct" ? "Ganti metode" : "Kembali pilih paket"}
          </button>

          {/* Langkah pilih metode. */}
          {step === "choose" && (
            // Fragment kosong <>: pembungkus tanpa elemen HTML tambahan.
            // Fragment: beberapa elemen tanpa pembungkus tambahan.
            <>
              {/* Judul langkah. */}
              <h1 className="font-display text-2xl md:text-3xl font-extrabold tracking-tight">
                {/* Judul langkah pilih metode. */}
                Pilih metode pembayaran
              </h1>
              {/* Kalimat pengantar. */}
              <p className="mt-2 text-sm text-muted-foreground">
                {/* Penjelasan singkat soal metode. */}
                Semua metode mendukung pembayaran instan. QRIS cocok kalau kamu tidak punya e-wallet spesifik.
              </p>

              {/* Grid kartu metode. */}
              <div className="mt-6 grid sm:grid-cols-2 gap-3">
                {/* Satu kartu untuk tiap metode. */}
                {METHODS.map((m) => {
                  // Kartu ini terpilih bila id sama dengan state `selected`.
                  const active = selected === m.id;
                  // Kembalikan satu kartu metode.
                  return (
                    // Kartu metode: klik memilihnya; kartu terpilih diberi cincin biru.
                    // key unik per metode.
                    // onClick: Klik menyimpan id metode ke state selected; React menggambar ulang sehingga kartu itu bercincin biru. Setara radio button pada form Laravel, tetapi nilainya hidup di state.
                    // className: Kelas tampilan kartu.
                    <button
                      key={m.id}
                      onClick={() => setSelected(m.id)}
                      className={`group text-left glass rounded-2xl p-4 transition relative ${
                        // Kartu terpilih diberi cincin biru, lainnya hanya berubah saat disorot.
                        active ? "ring-2 ring-[#0A5BE0] bg-white" : "hover:bg-white"
                      // Akhir template string.
                      }`}
                    >
                      {/* Lencana "Populer" hanya untuk metode yang direkomendasikan. */}
                      {m.recommended && (
                        // Lencana di pojok kartu.
                        <span className="absolute -top-2 right-3 inline-flex items-center gap-1 h-5 px-2 rounded-full bg-[#D2F801] text-[#16150F] text-xs font-bold uppercase tracking-wider">
                          {/* Ikon bintang dan teks lencana. */}
                          <Sparkles className="h-2.5 w-2.5" /> {m.badge}
                        </span>
                      )}
                      {/* Baris logo dan nama metode. */}
                      <div className="flex items-center gap-3">
                        {/* Kotak logo merek. */}
                        <div className={`h-12 w-12 rounded-xl grid place-items-center font-display font-extrabold ${m.brand.bg} ${m.brand.text}`}>
                          {/* Teks logo merek. */}
                          <span className="text-sm">{m.brand.logo}</span>
                        </div>
                        {/* Kolom nama dan keterangan. */}
                        <div className="flex-1 min-w-0">
                          {/* Baris nama dan tanda centang. */}
                          <div className="flex items-center gap-2">
                            {/* Nama metode. */}
                            <p className="font-bold">{m.name}</p>
                            {/* Tanda centang pada kartu terpilih. */}
                            {active && <CheckCircle2 className="h-4 w-4 text-[#0A5BE0]" />}
                          </div>
                          {/* Keterangan metode. */}
                          <p className="text-xs text-muted-foreground truncate">{m.tagline}</p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Catatan keamanan. */}
              <div className="mt-6 flex items-center gap-3 text-xs text-muted-foreground">
                {/* Ikon perisai. */}
                <ShieldCheck className="h-4 w-4 text-[#1C9656]" />
                {/* CATATAN SIDANG: klaim gateway tersertifikasi ini tidak benar untuk kondisi sekarang, karena belum ada gateway sama sekali. Jawab jujur bahwa ini teks rancangan tampilan. */}
                Transaksi diproses via payment gateway tersertifikasi. Applify tidak menyimpan data kartu / saldo.
              </div>

              {/* Tombol lanjut: pindah ke langkah petunjuk; nonaktif bila belum ada metode terpilih. */}
              {/* onClick: Klik pindah ke langkah instruksi. */}
              {/* disabled: Tombol mati sampai ada metode dipilih; `!selected` benar bila masih null. */}
              {/* className: Kelas tampilan. */}
              <button
                onClick={() => setStep("instruct")}
                disabled={!selected}
                className="mt-6 w-full h-12 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
              >
                {/* Teks tombol. */}
                Lanjut ke Pembayaran
              </button>
            </>
          )}

          {/* Langkah petunjuk bayar, hanya bila ada metode terpilih. */}
          {step === "instruct" && currentMethod && (
            // Komponen petunjuk (di bawah): menerima metode, jumlah, nama paket, penanda proses, dan dua fungsi aksi.
            // Komponen anak (didefinisikan di bawah) yang menampilkan instruksi bayar. Nilai dikirim lewat props, mirip parameter @include di Blade.
            // method: Data metode terpilih.
            // amount: Nominal dalam angka.
            // tierName: Nama paket untuk ditampilkan (diisi label harga).
            // processing: Apakah sedang diproses.
            // onConfirm: Fungsi yang dipanggil anak saat tombol bayar ditekan.
            // onCancel: Fungsi batal: kembali ke langkah pilih.
            <PaymentInstructions
              method={currentMethod}
              amount={price.amount}
              tierName={price.label}
              processing={processing}
              onConfirm={onConfirm}
              onCancel={() => setStep("choose")}
            />
          )}
        </section>

        {/* Right: order summary */}
        {/* Kolom kanan: ringkasan pesanan yang menempel saat digulir. */}
        <aside className="lg:sticky lg:top-24 h-fit">
          {/* Kartu kaca ringkasan. */}
          <div className="glass rounded-2xl p-5">
            {/* Judul ringkasan. */}
            <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold">Ringkasan Pesanan</p>
            {/* Baris ikon dan nama paket. */}
            <div className="mt-4 flex items-center gap-3">
              {/* Kotak ikon paket. */}
              <div className="h-10 w-10 rounded-lg grid place-items-center bg-[#0A5BE0] text-white">
                {/* Ikon bintang. */}
                <Sparkles className="h-4 w-4" />
              </div>
              {/* Kolom nama dan keterangan paket. */}
              <div>
                {/* Nama paket. */}
                <p className="font-bold capitalize">Paket {tier}</p>
                {/* Keterangan paket menurut tingkatnya. */}
                <p className="text-xs text-muted-foreground">
                  {/* Keterangan untuk Pro. CATATAN SIDANG: perpanjangan otomatis belum ada di kode; ini hanya teks. */}
                  {tier === "pro" && "Perpanjang otomatis tiap bulan"}
                  {/* Keterangan untuk Kampus (tidak akan tercapai karena Kampus dialihkan). */}
                  {tier === "kampus" && "Lisensi 1 semester (6 bulan)"}
                  {/* Keterangan untuk Free. */}
                  {tier === "free" && "Tanpa biaya"}
                </p>
              </div>
            </div>

            {/* Rincian pesanan: paket, periode, metode, dan email login. */}
            <div className="mt-5 space-y-2 text-sm border-t border-[color:var(--border)] pt-4">
              {/* Baris paket. */}
              <div className="flex justify-between">
                {/* Label baris paket. */}
                <span className="text-muted-foreground">Paket</span>
                {/* Nama paket. */}
                <span className="font-semibold capitalize">{tier}</span>
              </div>
              {/* Baris periode (garis miring di awal dibuang). */}
              <div className="flex justify-between">
                {/* Label baris periode. */}
                <span className="text-muted-foreground">Periode</span>
                {/* Garis miring di depan periode dibuang, misalnya "/bulan" menjadi "bulan". */}
                <span className="font-semibold">{price.period.replace("/", "")}</span>
              </div>
              {/* Baris metode (strip bila belum dipilih). */}
              <div className="flex justify-between">
                {/* Label baris metode. */}
                <span className="text-muted-foreground">Metode</span>
                {/* `?.` aman bila belum ada pilihan; `??` menampilkan tanda strip. */}
                <span className="font-semibold">{currentMethod?.name ?? "—"}</span>
              </div>
              {/* Baris email login ("demo@applify.id" bila tidak ada). */}
              <div className="flex justify-between">
                {/* Label baris akun. */}
                <span className="text-muted-foreground">Login</span>
                {/* Email pengguna login, atau email contoh pada mode demo. */}
                <span className="font-mono text-xs truncate max-w-[140px]">{user?.email ?? "demo@applify.id"}</span>
              </div>
            </div>

            {/* Baris total dalam rupiah. */}
            <div className="mt-5 border-t border-[color:var(--border)] pt-4 flex items-baseline justify-between">
              {/* Label total. */}
              <span className="text-sm text-muted-foreground">Total</span>
              {/* Nominal diformat menjadi rupiah oleh formatRupiah. Setara number_format di PHP. */}
              <span className="font-display text-2xl font-extrabold">{formatRupiah(price.amount)}</span>
            </div>

            {/* Lencana PCI-DSS dan TLS 1.3 (teks statis, bukan hasil pemeriksaan kode ini). */}
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
              {/* Lencana pertama. */}
              <div className="flex items-center gap-1.5">
                {/* CATATAN SIDANG: teks statis, bukan sertifikasi yang dimiliki atau diperiksa aplikasi. */}
                <ShieldCheck className="h-3 w-3 text-[#1C9656]" /> PCI-DSS
              </div>
              {/* Lencana kedua. */}
              <div className="flex items-center gap-1.5">
                {/* Teks statis juga. */}
                <Lock className="h-3 w-3 text-[#1C9656]" /> TLS 1.3
              </div>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}

/**
 * PaymentInstructions : tampilan langkah 2, instruksi pembayaran menurut metode.
 *
 * Props (diterima sebagai objek yang langsung di-destructure; tipenya ditulis di blok bawah):
 *   - method     : metode terpilih (`MethodInfo`).
 *   - amount     : jumlah rupiah tagihan. tierName : teks harga untuk paket (mis. "Rp 69.000").
 *   - processing : benar saat simulasi sedang "memproses" (tombol nonaktif).
 *   - onConfirm  : fungsi yang dipanggil tombol "Konfirmasi & Bayar" (isinya `onConfirm` milik PaymentPage).
 *   - onCancel   : fungsi tombol "Ganti Metode" (kembali ke langkah memilih).
 * Nilai kembali: JSX. Cabang tampilan menurut metode: QRIS menampilkan gambar kotak mirip QR; GoPay/OVO/DANA menampilkan
 * tautan `applify://pay?...` dengan tombol salin dan empat langkah; kotak biru "Mode demo" selalu tampil.
 * Efek samping: menyalin teks ke clipboard saat tombol Salin ditekan.
 * Kalau diubah: bila cabang metode baru tidak ditambahkan di rantai `? :`, panel isi kosong (`null`).
 */
function PaymentInstructions({
  // Metode yang dipilih.
  method,
  // Jumlah tagihan (rupiah).
  amount,
  // Nama paket.
  tierName,
  // `true` selama simulasi berjalan.
  processing,
  // Fungsi konfirmasi pembayaran.
  onConfirm,
  // Fungsi ganti metode.
  onCancel,
// Sesudah titik dua: tipe tiap props.
}: {
  // data metode pembayaran
  method: MethodInfo;
  // nominal angka
  amount: number;
  // nama paket
  tierName: string;
  // penanda sedang diproses
  processing: boolean;
  // fungsi tanpa argumen untuk konfirmasi
  onConfirm: () => void;
  // fungsi tanpa argumen untuk batal
  onCancel: () => void;
// Akhir daftar tipe, awal isi fungsi.
}) {
    // State kecil: `copied` = tombol Salin sedang menampilkan "Tersalin".
  // `true` sebentar setelah tautan disalin (tombol menampilkan "Tersalin").
  const [copied, setCopied] = useState(false);
    // Nomor virtual account tiruan: "8808" + angka acak 8 digit (`Math.random()` menghasilkan 0 sampai kurang dari 1).
    // Catatan: variabel ini tidak dipakai di tampilan mana pun, dan nilainya berubah tiap render karena dihitung ulang.
  // Nomor virtual account tiruan: "8808" ditambah angka acak 8 digit; tidak dipakai di tampilan dan berubah tiap render.
  const vaNumber = "8808" + Math.floor(10000000 + Math.random() * 89999999);  // CATATAN SIDANG: nomor VA palsu dari Math.random, dan variabel ini tidak pernah ditampilkan (kode sisa)
    // Tautan "deep link" tiruan ke aplikasi dompet digital; skema `applify://` tidak terdaftar di perangkat mana pun, jadi
    // tidak akan membuka aplikasi apa-apa. Template literal (tanda petik terbalik) menyisipkan nilai lewat `${...}`.
  // Tautan deep link tiruan ke aplikasi dompet digital; skema `applify://` tidak terdaftar di peramban sehingga tidak membuka aplikasi apa pun.
  const deeplink = `applify://pay?method=${method.id}&amount=${amount}`;
  // Jumlah dalam format rupiah untuk teks tombol.
  const formatted = formatRupiah(amount);

    /**
     * copy : menyalin teks ke clipboard dan menampilkan "Tersalin" selama 1,5 detik.
     * Parameter: `text` = teks yang disalin. Nilai kembali: Promise<void>.
     * `navigator.clipboard.writeText` = API browser yang butuh izin dan koneksi aman (HTTPS atau localhost); bila gagal,
     * galat sengaja ditelan oleh `catch {}` kosong, jadi pengguna tidak diberi tahu kegagalannya.
     * Kalau diubah: menghapus `setTimeout` membuat tulisan "Tersalin" menetap selamanya.
     */
  /**
   * Salin teks ke clipboard peramban.
   * Cara lain yang hasilnya sama: `document.execCommand("copy")` (cara lama); `navigator.clipboard` lebih modern tetapi hanya jalan di konteks aman (HTTPS atau localhost).
   */
  const copy = async (text: string) => {
    // Blok `try`: izin clipboard bisa ditolak.
    try {
      // Tulis teks ke clipboard.
      await navigator.clipboard.writeText(text);
      // Tampilkan "Tersalin".
      setCopied(true);
      // Kembalikan tombol ke "Salin" setelah 1,5 detik.
      setTimeout(() => setCopied(false), 1500);
    } catch {}  // galat clipboard sengaja diabaikan; tombol cukup tidak berubah
  };

    // STRUKTUR TAMPILAN (JSX): judul "Selesaikan pembayaran via <metode>"; kalimat total tagihan dan "jatuh tempo dalam
    // 15 menit" (teks statis: tidak ada pewaktu atau masa berlaku sungguhan); kartu isi dengan rantai ternary tiga cabang:
    // QRIS -> gambar <QrPattern/>, GoPay/OVO/DANA -> tautan dan langkah bernomor, lainnya -> null; kotak "Mode demo: tidak ada
    // transaksi nyata"; lalu dua tombol: "Ganti Metode" (memanggil onCancel) dan "Konfirmasi & Bayar <jumlah>" (memanggil
    // onConfirm; berubah menjadi "Memproses..." dengan pemutar saat `processing`).
  return (
    // Pembungkus petunjuk bayar.
    // Wadah instruksi.
    <div>
      {/* Judul dengan nama metode. */}
      <h1 className="font-display text-2xl md:text-3xl font-extrabold tracking-tight">
        {/* Judul memuat nama metode. */}
        Selesaikan pembayaran via {method.name}
      </h1>
      {/* Kalimat total tagihan dan teks jatuh tempo 15 menit (teks statis; tidak ada pewaktu sungguhan). */}
      <p className="mt-2 text-sm text-muted-foreground">
        {/* Keterangan tagihan; batas 15 menit hanya teks, tidak ada penghitung waktu. */}
        Total tagihan <span className="font-bold text-foreground">{tierName}</span> · jatuh tempo dalam 15 menit.
      </p>

      {/* Kartu isi petunjuk. */}
      <div className="mt-6 glass rounded-2xl p-6">
        {/* Cabang menurut metode: QRIS menampilkan gambar QR, dompet digital menampilkan tautan dan langkah, lainnya kosong. */}
        {method.id === "qris" ? (
          // Pembungkus QR dan teks.
          <div className="flex flex-col items-center text-center">
            {/* Kotak QR putih. */}
            <div className="relative h-56 w-56 rounded-2xl bg-white p-4 border-2 border-[color:var(--border)]">
              {/* Gambar QR dekoratif (tidak bisa dipindai). */}
              {/* Gambar tiruan kode QR. */}
              <QrPattern />
              {/* Logo "A" di tengah QR. */}
              <div className="absolute inset-0 grid place-items-center">
                {/* Logo kecil di tengah gambar QR. */}
                <div className="h-10 w-10 rounded-lg gradient-primary grid place-items-center text-white font-bold text-sm">A</div>
              </div>
            </div>
            {/* Teks petunjuk scan. */}
            <p className="mt-4 text-sm font-semibold">Scan QR dengan aplikasi e-wallet / bank</p>
            {/* Keterangan di bawah QR. */}
            <p className="text-xs text-muted-foreground mt-1">
              {/* Daftar aplikasi yang disebut (teks saja). */}
              GoPay, OVO, DANA, ShopeePay, LinkAja, m-banking semua support QRIS.
            </p>
          </div>
        // Cabang dompet digital: GoPay, OVO, atau DANA.
        ) : method.id === "gopay" || method.id === "ovo" || method.id === "dana" ? (
          // Pembungkus tautan dan langkah.
          <div className="space-y-4">
            {/* Baris tautan aplikasi. */}
            <div className="rounded-xl border-2 border-[color:var(--border)] bg-white p-4 flex items-center gap-3">
              {/* Kotak logo merek. */}
              <div className={`h-12 w-12 rounded-xl grid place-items-center font-display font-extrabold ${method.brand.bg} ${method.brand.text}`}>
                {/* Teks logo merek. */}
                <span className="text-sm">{method.brand.logo}</span>
              </div>
              {/* Kolom teks tautan. */}
              <div className="flex-1 min-w-0">
                {/* Petunjuk membuka aplikasi. */}
                <p className="text-xs text-muted-foreground">Buka aplikasi {method.name}</p>
                {/* Tautan aplikasi tiruan; skema applify:// tidak terdaftar di aplikasi mana pun. */}
                <p className="font-mono text-sm truncate">applify://pay?method={method.id}</p>
              </div>
              {/* Tombol salin tautan: memanggil `copy(deeplink)`. */}
              {/* onClick: Menyalin tautan lengkap ke clipboard. */}
              {/* className: Kelas tampilan. */}
              <button
                onClick={() => copy(deeplink)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-xs font-semibold hover:bg-black/[3%] transition"
              >
                {/* Ikon centang setelah tersalin, ikon salin sebelumnya. */}
                {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-[#1C9656]" /> : <Copy className="h-3.5 w-3.5" />}
                {/* Teks tombol berubah sesaat sesudah disalin. */}
                {copied ? "Tersalin" : "Salin"}
              </button>
            </div>

            {/* Daftar bernomor empat langkah pembayaran. */}
            <ol className="text-sm space-y-2 list-decimal pl-5 text-muted-foreground">
              {/* Langkah 1. */}
              <li>Tekan tombol <span className="font-semibold text-foreground">"Konfirmasi & Bayar"</span> di bawah.</li>
              {/* Langkah 2 (rancangan; tidak benar-benar membuka aplikasi). */}
              <li>Aplikasi <span className="font-semibold text-foreground">{method.name}</span> akan terbuka otomatis.</li>
              {/* Langkah 3. */}
              <li>Konfirmasi pembayaran <span className="font-semibold text-foreground">{tierName}</span> di aplikasi.</li>
              {/* Langkah 4. */}
              <li>Kamu akan kembali ke halaman konfirmasi Applify.</li>
            </ol>
          </div>
        // Metode lain: tidak menampilkan apa pun.
        ) : null}

        {/* Kotak catatan mode demo. */}
        <div className="mt-6 rounded-xl bg-[#0A5BE0]/5 border border-[#0A5BE0]/20 p-3 text-xs text-muted-foreground flex items-start gap-2">
          {/* Ikon peringatan. */}
          <AlertCircle className="h-3.5 w-3.5 text-[#0A5BE0] mt-0.5 shrink-0" />
          {/* Teks: mode demo, tidak ada transaksi nyata; untuk produksi halaman ini akan memakai Midtrans Snap atau Xendit (rencana, belum ada). */}
          <span>
            {/* Pengakuan di layar bahwa tidak ada transaksi nyata. */}
            <span className="font-semibold text-foreground">Mode demo:</span> tidak ada transaksi nyata.
            Untuk produksi, halaman ini akan di-embed dengan Midtrans Snap / Xendit.
          </span>
        </div>
      </div>

      {/* Baris dua tombol aksi. */}
      <div className="mt-6 grid sm:grid-cols-[1fr_auto] gap-3">
        {/* Tombol "Ganti Metode". */}
        {/* onClick: Klik membatalkan, memanggil fungsi dari induk. */}
        {/* disabled: Tidak bisa dibatalkan selagi memproses. */}
        {/* className: Kelas tampilan. */}
        <button
          onClick={onCancel}
          disabled={processing}
          className="h-12 px-5 rounded-xl border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition disabled:opacity-60"
        >
          {/* Teks tombol. */}
          Ganti Metode
        </button>
        {/* Tombol "Konfirmasi & Bayar": memanggil `onConfirm`; dinonaktifkan selama proses. */}
        {/* onClick: Klik memanggil onConfirm milik induk (simulasi bayar). */}
        {/* disabled: Mati selagi memproses, mencegah klik ganda. */}
        {/* className: Kelas tampilan. */}
        <button
          onClick={onConfirm}
          disabled={processing}
          className="h-12 px-6 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 inline-flex items-center justify-center gap-2 min-w-[200px]"
        >
          {/* Saat proses tampilkan pemutar dan "Memproses", selain itu "Konfirmasi & Bayar" dengan jumlah. */}
          {processing ? (
            // Fragment.
            <>
              {/* Ikon spinner. */}
              <Loader2 className="h-4 w-4 animate-spin" />
              {/* Teks saat memproses. */}
              Memproses…
            </>
          // Bila tidak memproses:
          ) : (
            // teks tombol berisi nominal rupiah.
            <>Konfirmasi & Bayar {formatted}</>
          )}
        </button>
      </div>
    </div>
  );
}

/**
 * QrPattern : gambar SVG pola kotak-kotak yang MENYERUPAI kode QR. HANYA hiasan, tidak bisa dipindai (komentar asli di
 * dalam fungsi: "Decorative mock QR pattern, not scannable").
 *
 * Props: tidak ada. Nilai kembali: elemen <svg> dengan `viewBox` 21x21 satuan (ukuran kisi QR versi 1).
 * Cara kerja:
 *   1. `filled(i, j)` menentukan sel (baris i, kolom j) terisi bila `(i*31 + j*17 + 7) % 7 < 3`, rumus deterministik
 *      buatan sehingga polanya tetap sama tiap render (bukan data nyata).
 *   2. Dua `Array.from({ length: 21 }).map` bersarang menggambar 21 x 21 sel. Sel di tiga sudut 7x7 dilewati (`return null`)
 *      karena sudut itu diisi pola "mata" QR.
 *   3. Blok terakhir menggambar tiga "mata" (kotak 7x7 gelap, kotak 5x5 terang, kotak 3x3 gelap) di sudut kiri atas, kanan
 *      atas, dan kiri bawah.
 * Kalau diubah: mengganti rumus `filled` hanya mengubah gambar; kode ini tidak menghasilkan QR sungguhan.
 */
function QrPattern() {
  // Decorative mock QR pattern — not scannable
    // Ukuran kisi: 21 x 21 sel.
  // Ukuran kisi: 21 x 21 sel.
  const cells = 21;
    // Fungsi panah: sel (i, j) terisi atau tidak, berdasarkan sisa bagi (`%` = modulo) rumus tetap; `seed < 3` terisi sekitar 3 dari 7.
  // Fungsi sel terisi: sisa bagi rumus tetap, hasilnya selalu sama (bukan acak) sehingga pola konsisten.
  const filled = (i: number, j: number) => {
    // Rumus sisa bagi 7.
    const seed = (i * 31 + j * 17 + 7) % 7;
    // Sel terisi bila sisa kurang dari 3.
    return seed < 3;
  };
  return (
    // Kanvas SVG; satu satuan viewBox per sel.
    <svg viewBox={`0 0 ${cells} ${cells}`} className="h-full w-full">
      {/* Dua perulangan bersarang: baris dan kolom. */}
      {/* Array.from membuat array kosong sepanjang cells agar bisa di-map: perulangan baris. */}
      {Array.from({ length: cells }).map((_, i) =>
        Array.from({ length: cells }).map((_, j) => {
          // Tiga sudut kisi dicadangkan untuk penanda posisi QR.
          const corner =
            // Tiga pojok dikosongkan untuk tempat kotak penanda khas QR.
            (i < 7 && j < 7) || (i < 7 && j > cells - 8) || (i > cells - 8 && j < 7);
          // Sel sudut dilewati (digambar terpisah di bawah).
          if (corner) return null;
          // Sel kosong tidak digambar.
          if (!filled(i, j)) return null;
          // Sel terisi digambar sebagai kotak hitam 1x1.
          return <rect key={`${i}-${j}`} x={j} y={i} width={1} height={1} fill="#16150F" />;
        })
      )}
      {/* Tiga penanda posisi di tiga sudut. */}
      {/* Daftar posisi tiga kotak penanda (baris, kolom). */}
      {[
        // kiri atas
        [0, 0],
        // kanan atas
        [0, cells - 7],
        // kiri bawah
        [cells - 7, 0],
      // Gambar satu kelompok per posisi.
      ].map(([y, x]) => (
        // Satu penanda: kotak hitam, kotak krem, kotak hitam kecil.
        <g key={`${x}-${y}`}>
          {/* Kotak luar gelap 7x7. */}
          <rect x={x} y={y} width={7} height={7} fill="#16150F" />
          {/* Kotak tengah terang 5x5. */}
          <rect x={x + 1} y={y + 1} width={5} height={5} fill="#F4F1E8" />
          {/* Kotak inti gelap 3x3. */}
          <rect x={x + 2} y={y + 2} width={3} height={3} fill="#16150F" />
        </g>
      ))}
    </svg>
  );
}

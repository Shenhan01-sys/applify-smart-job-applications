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
  ArrowLeft, Wallet, Smartphone, QrCode, ShieldCheck, Lock,
  CheckCircle2, Loader2, Copy, AlertCircle, Sparkles, X,
} from "lucide-react";
// Hook akses status login (src/contexts/AuthContext.tsx); di sini hanya dipakai untuk menampilkan `user.email`.
import { useAuth } from "@/contexts/AuthContext";
// Dari src/lib/subscriptionStore.ts: PLAN_PRICE = tabel harga per paket; activateSimulatedCheckout = menyimpan struk demo di
// localStorage; parsePlanSearch = menyaring nilai `?plan=` (hanya free/pro/kampus yang lolos); `type PlanTier` dan
// `type PaymentMethod` = tipe saja (`type` di depan nama berarti hanya dipakai saat kompilasi, tidak ada di hasil JavaScript).
import {
  PLAN_PRICE,
  activateSimulatedCheckout,
  parsePlanSearch,
  type PlanTier,
  type PaymentMethod,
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
  validateSearch: (input: Record<string, unknown>): PaymentSearch => ({
    plan: parsePlanSearch(input.plan),
  }),
    // `async` karena menunggu pembacaan sesi. Melempar `redirect(...)` menghentikan pemuatan halaman dan berpindah.
  beforeLoad: async () => {
    // Langganan dan pembayaran disembunyikan dari uji coba kecuali VITE_ENABLE_BILLING=true.
        // Lapis 1: fitur penagihan mati (bawaan) -> kembali ke dashboard. Efek: URL /payment tidak bisa dibuka tanpa env aktif.
    if (!isBillingEnabled()) throw redirect({ to: "/dashboard" });
        // Lapis 2: mode demo tidak butuh login.
    if (isMockMode()) return;
        // Destructuring bersarang `{ data: { session } }` dari hasil `getSession()`; `session` null bila belum login.
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw redirect({ to: "/login" });
  },
  head: () => ({ meta: [{ title: "Pembayaran — Applify" }] }),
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
  id: PaymentMethod;
  name: string;
  tagline: string;
  icon: typeof Wallet;
  badge?: string;
  recommended?: boolean;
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
  {
    id: "gopay",
    name: "GoPay",
    tagline: "Bayar dari aplikasi Gojek",
    icon: Smartphone,
    badge: "Populer",
    recommended: true,
    brand: { bg: "bg-[#00AED6]", text: "text-white", logo: "Gopay" },
  },
  {
    id: "ovo",
    name: "OVO",
    tagline: "Saldo OVO atau OVO Premier",
    icon: Wallet,
    brand: { bg: "bg-[#4F2D7F]", text: "text-white", logo: "OVO" },
  },
  {
    id: "dana",
    name: "DANA",
    tagline: "Dompet digital DANA",
    icon: Wallet,
    brand: { bg: "bg-[#118EEA]", text: "text-white", logo: "DANA" },
  },
  {
    id: "qris",
    name: "QRIS",
    tagline: "Scan QR dari aplikasi bank / e-wallet",
    icon: QrCode,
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
  const { plan } = Route.useSearch();
  const navigate = useNavigate();
    // Hanya `user` yang dipakai (email di ringkasan pesanan).
  const { user } = useAuth();
    // State: `selected` = metode yang dipilih (null = belum), tipe generic `<PaymentMethod | null>`; `processing` = sedang
    // "memproses" (tombol nonaktif); `step` = langkah aktif, hanya "choose" atau "instruct".
  const [selected, setSelected] = useState<PaymentMethod | null>(null);
  const [processing, setProcessing] = useState(false);
  const [step, setStep] = useState<"choose" | "instruct">("choose");

    // `plan ?? "pro"`: operator nullish; pakai "pro" bila `plan` undefined atau null. `PLAN_PRICE[tier]` mengambil harga
    // dari tabel (Pro = 69000 rupiah per bulan).
  const tier: PlanTier = plan ?? "pro";
  const price = PLAN_PRICE[tier];

    // useEffect dengan dependensi `[plan, navigate]`: dijalankan setelah render pertama dan setiap `plan` berubah.
    // Layar sempat tergambar satu kali sebelum pengalihan terjadi (efek jalan sesudah render).
  useEffect(() => {
    // Paket Kampus tidak punya harga tetap dan tidak dibayar mandiri: kembali ke halaman paket.
    if (!plan || plan === "kampus") {
      navigate({ to: "/subscription" });
    }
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
    if (!selected) return;
    setProcessing(true);
    await new Promise((r) => setTimeout(r, 1400));
    const result = activateSimulatedCheckout(tier, selected);
    setProcessing(false);
    navigate({
      to: "/payment/success",
      search: { txn: result.transactionId ?? "" },
    } as any);
  };

    // `find` mengembalikan elemen pertama yang cocok atau undefined; `?? null` mengubahnya menjadi null supaya tipenya
    // `MethodInfo | null`.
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
    <div className="min-h-screen bg-[#F4F1E8]">
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#F4F1E8]/85 border-b border-[color:var(--border)]">
        <div className="max-w-5xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          <Link to="/subscription" className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold">A</div>
            <span className="text-lg font-bold">Applify</span>
          </Link>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5" />
            Pembayaran aman & terenkripsi
          </div>
        </div>
      </header>

      {/* Stepper */}
      <div className="max-w-5xl mx-auto px-4 md:px-8 pt-6">
        <div className="flex items-center gap-2 text-xs">
          {["Pilih Paket", "Pembayaran", "Konfirmasi"].map((label, i) => {
            const active = i === 1;
            const done = i === 0;
            return (
              <div key={label} className="flex items-center gap-2">
                <div
                  className={`h-6 w-6 rounded-full grid place-items-center text-xs font-bold ${
                    done
                      ? "bg-[#1C9656] text-white"
                      : active
                      ? "bg-[#0A5BE0] text-white"
                      : "bg-black/[8%] text-muted-foreground"
                  }`}
                >
                  {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : i + 1}
                </div>
                <span className={active ? "font-semibold text-foreground" : "text-muted-foreground"}>{label}</span>
                {i < 2 && <span className="w-6 h-px bg-[color:var(--border)] mx-1" />}
              </div>
            );
          })}
        </div>
      </div>

      <main className="max-w-5xl mx-auto px-4 md:px-8 py-8 grid lg:grid-cols-[1fr_320px] gap-6">
        {/* Left: method picker / instructions */}
        <section>
          <button
            onClick={() => (step === "instruct" ? setStep("choose") : navigate({ to: "/subscription" }))}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {step === "instruct" ? "Ganti metode" : "Kembali pilih paket"}
          </button>

          {step === "choose" && (
            <>
              <h1 className="font-display text-2xl md:text-3xl font-extrabold tracking-tight">
                Pilih metode pembayaran
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Semua metode mendukung pembayaran instan. QRIS cocok kalau kamu tidak punya e-wallet spesifik.
              </p>

              <div className="mt-6 grid sm:grid-cols-2 gap-3">
                {METHODS.map((m) => {
                  const active = selected === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => setSelected(m.id)}
                      className={`group text-left glass rounded-2xl p-4 transition relative ${
                        active ? "ring-2 ring-[#0A5BE0] bg-white" : "hover:bg-white"
                      }`}
                    >
                      {m.recommended && (
                        <span className="absolute -top-2 right-3 inline-flex items-center gap-1 h-5 px-2 rounded-full bg-[#D2F801] text-[#16150F] text-xs font-bold uppercase tracking-wider">
                          <Sparkles className="h-2.5 w-2.5" /> {m.badge}
                        </span>
                      )}
                      <div className="flex items-center gap-3">
                        <div className={`h-12 w-12 rounded-xl grid place-items-center font-display font-extrabold ${m.brand.bg} ${m.brand.text}`}>
                          <span className="text-sm">{m.brand.logo}</span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-bold">{m.name}</p>
                            {active && <CheckCircle2 className="h-4 w-4 text-[#0A5BE0]" />}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">{m.tagline}</p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 flex items-center gap-3 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-[#1C9656]" />
                Transaksi diproses via payment gateway tersertifikasi. Applify tidak menyimpan data kartu / saldo.
              </div>

              <button
                onClick={() => setStep("instruct")}
                disabled={!selected}
                className="mt-6 w-full h-12 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
              >
                Lanjut ke Pembayaran
              </button>
            </>
          )}

          {step === "instruct" && currentMethod && (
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
        <aside className="lg:sticky lg:top-24 h-fit">
          <div className="glass rounded-2xl p-5">
            <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold">Ringkasan Pesanan</p>
            <div className="mt-4 flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg grid place-items-center bg-[#0A5BE0] text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <p className="font-bold capitalize">Paket {tier}</p>
                <p className="text-xs text-muted-foreground">
                  {tier === "pro" && "Perpanjang otomatis tiap bulan"}
                  {tier === "kampus" && "Lisensi 1 semester (6 bulan)"}
                  {tier === "free" && "Tanpa biaya"}
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-2 text-sm border-t border-[color:var(--border)] pt-4">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Paket</span>
                <span className="font-semibold capitalize">{tier}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Periode</span>
                <span className="font-semibold">{price.period.replace("/", "")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Metode</span>
                <span className="font-semibold">{currentMethod?.name ?? "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Login</span>
                <span className="font-mono text-xs truncate max-w-[140px]">{user?.email ?? "demo@applify.id"}</span>
              </div>
            </div>

            <div className="mt-5 border-t border-[color:var(--border)] pt-4 flex items-baseline justify-between">
              <span className="text-sm text-muted-foreground">Total</span>
              <span className="font-display text-2xl font-extrabold">{formatRupiah(price.amount)}</span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-3 w-3 text-[#1C9656]" /> PCI-DSS
              </div>
              <div className="flex items-center gap-1.5">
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
  method,
  amount,
  tierName,
  processing,
  onConfirm,
  onCancel,
}: {
  method: MethodInfo;
  amount: number;
  tierName: string;
  processing: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
    // State kecil: `copied` = tombol Salin sedang menampilkan "Tersalin".
  const [copied, setCopied] = useState(false);
    // Nomor virtual account tiruan: "8808" + angka acak 8 digit (`Math.random()` menghasilkan 0 sampai kurang dari 1).
    // Catatan: variabel ini tidak dipakai di tampilan mana pun, dan nilainya berubah tiap render karena dihitung ulang.
  const vaNumber = "8808" + Math.floor(10000000 + Math.random() * 89999999);
    // Tautan "deep link" tiruan ke aplikasi dompet digital; skema `applify://` tidak terdaftar di perangkat mana pun, jadi
    // tidak akan membuka aplikasi apa-apa. Template literal (tanda petik terbalik) menyisipkan nilai lewat `${...}`.
  const deeplink = `applify://pay?method=${method.id}&amount=${amount}`;
  const formatted = formatRupiah(amount);

    /**
     * copy : menyalin teks ke clipboard dan menampilkan "Tersalin" selama 1,5 detik.
     * Parameter: `text` = teks yang disalin. Nilai kembali: Promise<void>.
     * `navigator.clipboard.writeText` = API browser yang butuh izin dan koneksi aman (HTTPS atau localhost); bila gagal,
     * galat sengaja ditelan oleh `catch {}` kosong, jadi pengguna tidak diberi tahu kegagalannya.
     * Kalau diubah: menghapus `setTimeout` membuat tulisan "Tersalin" menetap selamanya.
     */
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

    // STRUKTUR TAMPILAN (JSX): judul "Selesaikan pembayaran via <metode>"; kalimat total tagihan dan "jatuh tempo dalam
    // 15 menit" (teks statis: tidak ada pewaktu atau masa berlaku sungguhan); kartu isi dengan rantai ternary tiga cabang:
    // QRIS -> gambar <QrPattern/>, GoPay/OVO/DANA -> tautan dan langkah bernomor, lainnya -> null; kotak "Mode demo: tidak ada
    // transaksi nyata"; lalu dua tombol: "Ganti Metode" (memanggil onCancel) dan "Konfirmasi & Bayar <jumlah>" (memanggil
    // onConfirm; berubah menjadi "Memproses..." dengan pemutar saat `processing`).
  return (
    <div>
      <h1 className="font-display text-2xl md:text-3xl font-extrabold tracking-tight">
        Selesaikan pembayaran via {method.name}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Total tagihan <span className="font-bold text-foreground">{tierName}</span> · jatuh tempo dalam 15 menit.
      </p>

      <div className="mt-6 glass rounded-2xl p-6">
        {method.id === "qris" ? (
          <div className="flex flex-col items-center text-center">
            <div className="relative h-56 w-56 rounded-2xl bg-white p-4 border-2 border-[color:var(--border)]">
              <QrPattern />
              <div className="absolute inset-0 grid place-items-center">
                <div className="h-10 w-10 rounded-lg gradient-primary grid place-items-center text-white font-bold text-sm">A</div>
              </div>
            </div>
            <p className="mt-4 text-sm font-semibold">Scan QR dengan aplikasi e-wallet / bank</p>
            <p className="text-xs text-muted-foreground mt-1">
              GoPay, OVO, DANA, ShopeePay, LinkAja, m-banking semua support QRIS.
            </p>
          </div>
        ) : method.id === "gopay" || method.id === "ovo" || method.id === "dana" ? (
          <div className="space-y-4">
            <div className="rounded-xl border-2 border-[color:var(--border)] bg-white p-4 flex items-center gap-3">
              <div className={`h-12 w-12 rounded-xl grid place-items-center font-display font-extrabold ${method.brand.bg} ${method.brand.text}`}>
                <span className="text-sm">{method.brand.logo}</span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-muted-foreground">Buka aplikasi {method.name}</p>
                <p className="font-mono text-sm truncate">applify://pay?method={method.id}</p>
              </div>
              <button
                onClick={() => copy(deeplink)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border-2 border-[color:var(--border)] bg-white text-xs font-semibold hover:bg-black/[3%] transition"
              >
                {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-[#1C9656]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Tersalin" : "Salin"}
              </button>
            </div>

            <ol className="text-sm space-y-2 list-decimal pl-5 text-muted-foreground">
              <li>Tekan tombol <span className="font-semibold text-foreground">"Konfirmasi & Bayar"</span> di bawah.</li>
              <li>Aplikasi <span className="font-semibold text-foreground">{method.name}</span> akan terbuka otomatis.</li>
              <li>Konfirmasi pembayaran <span className="font-semibold text-foreground">{tierName}</span> di aplikasi.</li>
              <li>Kamu akan kembali ke halaman konfirmasi Applify.</li>
            </ol>
          </div>
        ) : null}

        <div className="mt-6 rounded-xl bg-[#0A5BE0]/5 border border-[#0A5BE0]/20 p-3 text-xs text-muted-foreground flex items-start gap-2">
          <AlertCircle className="h-3.5 w-3.5 text-[#0A5BE0] mt-0.5 shrink-0" />
          <span>
            <span className="font-semibold text-foreground">Mode demo:</span> tidak ada transaksi nyata.
            Untuk produksi, halaman ini akan di-embed dengan Midtrans Snap / Xendit.
          </span>
        </div>
      </div>

      <div className="mt-6 grid sm:grid-cols-[1fr_auto] gap-3">
        <button
          onClick={onCancel}
          disabled={processing}
          className="h-12 px-5 rounded-xl border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition disabled:opacity-60"
        >
          Ganti Metode
        </button>
        <button
          onClick={onConfirm}
          disabled={processing}
          className="h-12 px-6 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 inline-flex items-center justify-center gap-2 min-w-[200px]"
        >
          {processing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Memproses…
            </>
          ) : (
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
  const cells = 21;
    // Fungsi panah: sel (i, j) terisi atau tidak, berdasarkan sisa bagi (`%` = modulo) rumus tetap; `seed < 3` terisi sekitar 3 dari 7.
  const filled = (i: number, j: number) => {
    const seed = (i * 31 + j * 17 + 7) % 7;
    return seed < 3;
  };
  return (
    <svg viewBox={`0 0 ${cells} ${cells}`} className="h-full w-full">
      {Array.from({ length: cells }).map((_, i) =>
        Array.from({ length: cells }).map((_, j) => {
          const corner =
            (i < 7 && j < 7) || (i < 7 && j > cells - 8) || (i > cells - 8 && j < 7);
          if (corner) return null;
          if (!filled(i, j)) return null;
          return <rect key={`${i}-${j}`} x={j} y={i} width={1} height={1} fill="#16150F" />;
        })
      )}
      {[
        [0, 0],
        [0, cells - 7],
        [cells - 7, 0],
      ].map(([y, x]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y} width={7} height={7} fill="#16150F" />
          <rect x={x + 1} y={y + 1} width={5} height={5} fill="#F4F1E8" />
          <rect x={x + 2} y={y + 2} width={3} height={3} fill="#16150F" />
        </g>
      ))}
    </svg>
  );
}

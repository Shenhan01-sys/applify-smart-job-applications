/**
 * src/routes/payment.success.tsx : halaman struk "Pembayaran Berhasil" di URL /payment/success.
 *
 * PERAN FILE
 * Layar terakhir alur simulasi pembayaran. Menampilkan "bukti pembayaran" (ID transaksi, tanggal aktivasi, metode,
 * masa aktif, nama paket, total) dari struk simulasi yang disimpan di localStorage browser, lalu langkah berikutnya
 * (lengkapi profil, buat draf lamaran, pantau status). Tidak ada transaksi nyata: di bagian bawah halaman tertulis
 * "Mode simulasi: tidak ada transaksi atau email bukti pembayaran yang dikirim" dan tes
 * tests/paymentSuccessHonesty.test.ts menjaga kalimat itu tetap ada.
 *
 * ROUTING BERBASIS FILE
 * Nama file `payment.success.tsx` otomatis menjadi URL `/payment/success`: titik di nama file berubah menjadi garis
 * miring di URL (plugin TanStackRouterVite menulis daftar rute ke src/routeTree.gen.ts). Analogi Laravel:
 * Route::get('/payment/success', ...)->middleware('auth') yang menampilkan view "terima kasih" dengan parameter
 * query ?txn=..., ditambah satu middleware "fitur billing harus menyala".
 *
 * POSISI DI ALUR APPLIFY
 * Alur penagihan: /subscription (pilih paket, src/routes/subscription.tsx) -> /payment (pilih metode,
 * src/routes/payment.tsx; setelah jeda buatan 1,4 detik memanggil activateSimulatedCheckout dan berpindah ke sini
 * dengan ?txn=<id transaksi>) -> /payment/success (file ini).
 * Memanggil / membaca: src/lib/subscriptionStore.ts (useSimulatedCheckout = membaca struk dari localStorage, PLAN_PRICE,
 * tipe PaymentMethod dan PlanTier), src/lib/appConfig.ts (isBillingEnabled), src/contexts/AuthContext.tsx (useAuth,
 * untuk nama sapaan dari email), dan src/lib/supabase.ts (cek sesi di beforeLoad).
 * PENTING: struk ini HANYA tampilan simulasi. activateSimulatedCheckout tidak mengubah paket pengguna di database
 * (tabel subscriptions); paket sebenarnya dibaca hook useSubscription dari database. Halaman ini tertutup kecuali
 * env VITE_ENABLE_BILLING=true.
 *
 * DAFTAR ISI
 *   - isMockMode         : saklar lokal mode tiruan.
 *   - SuccessSearch      : tipe query string halaman (txn opsional).
 *   - Route              : objek rute (validateSearch, penjaga billing + login, judul tab).
 *   - METHOD_LABEL       : peta metode pembayaran ke nama dan ikon (GoPay, OVO, DANA, QRIS).
 *   - PaymentSuccessPage : komponen halaman.
 *   - Row                : komponen kecil satu baris "label + nilai" pada kartu struk.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apakah pembayaran ini nyata?
 *   J: Tidak. Tidak ada gateway pembayaran di kode. Struk dibuat di browser oleh activateSimulatedCheckout dan hanya
 *      disimpan di localStorage (kunci applify_subscription_v1). Halaman ini sendiri menyatakan "Mode simulasi".
 *   T: Apa yang terjadi bila halaman dibuka langsung tanpa melewati /payment?
 *   J: Tidak ada struk di localStorage (`sub.activatedAt` kosong), sehingga useEffect mengalihkan ke /subscription
 *      setelah 50 milidetik. Tanpa billing menyala, beforeLoad lebih dulu mengalihkan ke /dashboard.
 *   T: Dari mana ID transaksi yang tampil?
 *   J: Dari struk (`sub.transactionId`, berbentuk TRX-<jam dalam basis 36>); bila kosong dipakai parameter ?txn di URL;
 *      bila itu juga kosong tampil tanda strip. Operator `??` (nullish coalescing) memilih nilai pertama yang bukan
 *      null atau undefined.
 */

// createFileRoute = pembuat rute berbasis file TanStack Router. Link = tautan navigasi router. useNavigate = hook
// untuk berpindah halaman lewat kode.
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
// isBillingEnabled = saklar fitur penagihan dari env VITE_ENABLE_BILLING (bernilai "true" = nyala).
import { isBillingEnabled } from "@/lib/appConfig";
// useEffect = hook React: kode yang jalan SETELAH tampilan digambar dan setiap kali dependensinya berubah.
// useState = hook React untuk "variabel" yang bila diubah membuat komponen digambar ulang.
import { useEffect, useState } from "react";
// lucide-react = pustaka ikon SVG; tiap ikon adalah komponen React. Dipakai untuk ikon sukses, salin, mahkota (paket),
// kalender, dan ikon metode pembayaran.
import {
  // Ikon centang, panah, bintang, salin, spinner, dan mahkota.
  CheckCircle2, ArrowRight, Sparkles, Copy, Loader2, Crown,
  // Ikon kalender, kartu kredit, dompet, ponsel, dan kode QR.
  Calendar, CreditCard, Wallet, Smartphone, QrCode,
// Seluruh ikon dari pustaka lucide-react.
} from "lucide-react";
// useAuth = hook yang mengembalikan pengguna yang sedang login (dari AuthContext, dipasang di src/main.tsx).
import { useAuth } from "@/contexts/AuthContext";
// useSimulatedCheckout = hook yang membaca struk simulasi dari localStorage dan memantau perubahannya.
// PLAN_PRICE = harga tiap paket. PaymentMethod dan PlanTier = tipe string literal (impor tipe saja, `type`).
import { useSimulatedCheckout, PLAN_PRICE, type PaymentMethod, type PlanTier } from "@/lib/subscriptionStore";

/**
 * isMockMode : true bila env VITE_MOCK_MODE persis "true". Salinan lokal dari yang juga ada di src/lib/appConfig.ts
 * (alasan pastinya tidak tercatat di kode; kemungkinan sisa dari sebelum appConfig.ts ada).
 *
 * Kalau diubah: bila selalu true, pemeriksaan sesi login di beforeLoad dilewati untuk semua pengunjung (saklar
 * billing tetap berlaku).
 */
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * SuccessSearch : bentuk query string halaman ini. `txn?` = ID transaksi opsional dari URL (/payment/success?txn=...).
 * Tanda `?` setelah nama properti = boleh tidak ada.
 */
type SuccessSearch = { txn?: string };

/**
 * Route : definisi rute /payment/success.
 *
 * Opsi yang dipakai:
 *   - validateSearch : memvalidasi dan membersihkan query string sebelum halaman digambar (mirip
 *       $request->validate() untuk query di Laravel). Mengambil `input.txn` sebagai string; `|| undefined` mengubah
 *       string kosong menjadi undefined supaya `txn` kosong dianggap tidak ada. `input.txn as string` = type assertion
 *       (memaksa TypeScript menganggapnya string; tidak mengubah nilai saat runtime).
 *   - beforeLoad     : penjaga sebelum halaman digambar:
 *       1. Bila billing tidak menyala, redirect ke /dashboard.
 *       2. Bila mode tiruan aktif, lewati pemeriksaan sesi.
 *       3. Ambil sesi Supabase; bila tidak ada sesi, redirect ke /login.
 *   - head           : judul tab "Pembayaran Berhasil — Applify".
 *   - component      : PaymentSuccessPage.
 *
 * Kalau diubah: menghapus baris isBillingEnabled membuat halaman struk terbuka walau billing dimatikan (halaman tetap
 * mengalihkan ke /subscription bila tidak ada struk, tetapi layar sempat berkedip).
 */
export const Route = createFileRoute("/payment/success")({
  // Saring query string mentah menjadi objek `SuccessSearch`.
  validateSearch: (input: Record<string, unknown>): SuccessSearch => ({
    // `txn` = id transaksi dari query; teks kosong atau tidak ada menjadi undefined.
    txn: (input.txn as string) || undefined,
  }),
  // `beforeLoad` = penjaga rute yang jalan sebelum halaman digambar (mirip middleware Laravel).
  beforeLoad: async () => {
    // Langganan dan pembayaran disembunyikan dari uji coba kecuali VITE_ENABLE_BILLING=true.
    // Lapis 1: penagihan mati, alihkan ke /dashboard.
    if (!isBillingEnabled()) throw redirect({ to: "/dashboard" });
    // Lapis 2: mode demo tidak butuh login.
    if (isMockMode()) return;
    // Baca sesi login tersimpan.
    const { data: { session } } = await supabase.auth.getSession();
    // Belum login: alihkan ke /login.
    if (!session) throw redirect({ to: "/login" });
  },
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Pembayaran Berhasil — Applify" }] }),
  // Komponen yang digambar bila penjaga lolos.
  component: PaymentSuccessPage,
});

// Catatan: dua impor ini ditulis SESUDAH `Route`. Itu sah di JavaScript karena semua `import` diangkat (hoisting) dan
// dijalankan lebih dulu, jadi `supabase` dan `redirect` sudah tersedia saat beforeLoad berjalan. supabase = klien
// supabase-js yang sudah dikonfigurasi; redirect dari TanStack Router sudah dijelaskan di atas.
import { supabase } from "@/lib/supabase";
// `redirect` = fungsi pengalihan yang dipakai di beforeLoad di atas. Letak import di tengah file tetap sah karena JavaScript menaikkan semua import ke atas (hoisting).
import { redirect } from "@tanstack/react-router";

/**
 * METHOD_LABEL : peta dari kode metode pembayaran ke nama tampilan dan komponen ikon.
 *
 * `Record<PaymentMethod, {...}>` = objek yang kuncinya tepat gopay, ovo, dana, qris (TypeScript menolak bila ada
 * kunci yang kurang atau berlebih). `typeof Wallet` = tipe komponen ikon. Dipakai di komponen untuk menampilkan nama
 * dan ikon metode yang dipilih pada struk.
 *
 * Kalau diubah: menambah metode baru di tipe PaymentMethod (src/lib/subscriptionStore.ts) tanpa menambah di sini
 * membuat TypeScript menolak kompilasi, sehingga tidak ada metode yang lupa diberi label.
 */
const METHOD_LABEL: Record<PaymentMethod, { name: string; icon: typeof Wallet }> = {
  // Metode GoPay: nama tampilan dan ikon ponsel.
  gopay: { name: "GoPay", icon: Smartphone },
  // Metode OVO: nama dan ikon dompet.
  ovo: { name: "OVO", icon: Wallet },
  // Metode DANA: nama dan ikon dompet.
  dana: { name: "DANA", icon: Wallet },
  // Metode QRIS: nama dan ikon QR.
  qris: { name: "QRIS", icon: QrCode },
};

/**
 * PaymentSuccessPage : komponen halaman struk simulasi.
 *
 * Parameter: tidak ada. Nilai kembali: elemen JSX.
 *
 * Data dan state:
 *   - txn      : parameter ?txn dari URL (Route.useSearch(), hasil validateSearch).
 *   - sub      : struk simulasi dari localStorage (useSimulatedCheckout): tier, paymentMethod, activatedAt, expiresAt,
 *                transactionId.
 *   - user     : pengguna login (hanya untuk sapaan: bagian email sebelum "@", atau "kamu" bila tidak ada).
 *   - copied   : true selama 1,5 detik sesudah ID transaksi disalin (ikon centang menggantikan ikon salin).
 *   - revealed : false awalnya lalu true sesudah 80 ms; dipakai untuk animasi masuk (fade + geser) tiga kartu.
 *
 * Susunan tampilan (JSX tidak boleh diberi komentar di antara tag, jadi diuraikan di sini):
 *   1. Header dengan logo Applify.
 *   2. Bagian hero: ikon centang, "Pembayaran Berhasil", sapaan, dan kalimat paket aktif.
 *   3. Kartu "Bukti Pembayaran": ID Transaksi (tombol salin), Tanggal Aktivasi, Metode Pembayaran, Aktif Sampai, Paket,
 *      Total Dibayar. Nilai kosong tampil sebagai tanda strip. Total diformat `Intl.NumberFormat("id-ID", {style: "currency",
 *      currency: "IDR", maximumFractionDigits: 0})`, yaitu format rupiah tanpa desimal.
 *   4. Kartu "Apa selanjutnya?": tiga langkah dengan tautan ke /applications dan /approvals.
 *   5. Dua tombol: "Mulai Lamaran" (ke /dashboard) dan "Lihat Tagihan" (ke /settings).
 *   6. Catatan "Mode simulasi: tidak ada transaksi atau email bukti pembayaran yang dikirim".
 *   Ketiga kartu memakai kelas `transition-all duration-500` dan kelas `opacity-0 translate-y-3` saat `revealed`
 *   masih false, lalu `opacity-100 translate-y-0` sesudah true, sehingga kartu muncul bergantian (`delay-150`,
 *   `delay-300`, `delay-500`).
 *
 * Catatan jujur: teks hero "Paket ... sudah aktif. Agen Applify siap melamar otomatis 24/7 untukmu." lebih kuat
 * daripada kenyataan. Paket di database tidak berubah oleh simulasi ini, dan lamaran tetap menunggu persetujuan
 * pengguna di /approvals. Hanya kalimat penutup halaman (mode simulasi) yang jujur tentang hal ini.
 *
 * Kalau diubah: menghapus useEffect pengalih membuat halaman struk kosong terbuka bila dibuka tanpa struk.
 */
function PaymentSuccessPage() {
    // Route.useSearch() = hook dari objek Route di atas; mengembalikan query string yang sudah divalidasi
    // validateSearch, sehingga `txn` bertipe string | undefined. `{ txn }` = destructuring.
  // Id transaksi dari query yang sudah disaring.
  const { txn } = Route.useSearch();
  // Struk simulasi dari localStorage (tier, metode, id transaksi, tanggal aktif, tanggal habis).
  const sub = useSimulatedCheckout();
  // Pengguna login (untuk nama sapaan).
  const { user } = useAuth();
  // Fungsi pindah halaman lewat kode.
  const navigate = useNavigate();
  // `true` sebentar setelah id transaksi disalin.
  const [copied, setCopied] = useState(false);
  // `true` sedikit setelah halaman tampil untuk memicu animasi masuk.
  const [revealed, setRevealed] = useState(false);

    // useEffect ini berjalan setelah render dan setiap kali `sub` atau `navigate` berubah (array dependensi
    // `[sub, navigate]`). Dua kemungkinan:
    //   a. Tidak ada struk (`!sub.activatedAt`): halaman dibuka tanpa melewati /payment, jadi kembali ke /subscription
    //      setelah 50 ms. Fungsi yang di-return (`clearTimeout`) adalah cleanup: dijalankan React sebelum efek
    //      berikutnya atau saat komponen dicopot, supaya timer tidak berjalan setelah halaman ditinggalkan.
    //   b. Ada struk: setelah 80 ms ubah `revealed` jadi true agar animasi masuk berjalan (dugaan alasan jeda 80 ms: memberi browser
    //      waktu menggambar keadaan awal opacity 0 dulu supaya transisi terlihat; alasan pastinya tidak tercatat di kode).
    // Kalau array dependensi dikosongkan, efek hanya jalan sekali saat pertama muncul dan tidak bereaksi bila struk
    // di localStorage berubah (misal dari tab lain).
  /**
   * Efek dengan dependensi `[sub, navigate]`: jalan setelah render dan setiap struk berubah.
   * Kalau diubah: bila pengalihan tanpa-struk dihapus, pengguna yang membuka /payment/success langsung (tanpa membayar) melihat halaman sukses kosong.
   */
  useEffect(() => {
    // Tidak ada struk aktivasi: halaman dibuka tanpa melewati /payment.
    if (!sub.activatedAt) {
      // Kembali ke /subscription setelah 50 ms.
      const t = setTimeout(() => navigate({ to: "/subscription" }), 50);
      // Pembersih: batalkan pewaktu bila efek dijalankan ulang atau komponen dibongkar.
      return () => clearTimeout(t);
    }
    // Ada struk: setelah 80 ms nyalakan `revealed` agar animasi masuk berjalan.
    const t = setTimeout(() => setRevealed(true), 80);
    // Pembersih pewaktu.
    return () => clearTimeout(t);
  // Dependensi [sub, navigate]: effect dijalankan ulang bila data struk berubah. `return () => clearTimeout(t)` adalah fungsi pembersih yang membatalkan timer bila halaman ditinggalkan. Kalau array dikosongkan, struk yang baru terbaca sesudah render pertama tidak ikut diperiksa.
  }, [sub, navigate]);

    // `(sub.tier as PlanTier) ?? "pro"`: `as PlanTier` hanya meyakinkan TypeScript; `?? "pro"` hanya terpakai bila tier
    // null/undefined. Karena struk default memakai "free" (bukan null), cadangan "pro" praktis tidak terpakai.
  // Paket dari struk; "pro" hanya cadangan.
  const tier = (sub.tier as PlanTier) ?? "pro";
  // Harga paket dari tabel `PLAN_PRICE`.
  const price = PLAN_PRICE[tier];
    // Metode pembayaran: bila struk punya metode, cari nama dan ikonnya di METHOD_LABEL; bila tidak, null (kolom
    // menampilkan tanda strip).
  // Cari nama dan ikon metode dari struk; null bila tidak ada.
  const method = sub.paymentMethod ? METHOD_LABEL[sub.paymentMethod] : null;
    // ID transaksi: prioritas struk, lalu parameter URL, lalu tanda strip. `??` hanya melewati null/undefined.
  // Id transaksi: dari struk, lalu query, lalu tanda strip.
  const txnId = sub.transactionId ?? txn ?? "—";

    // copy = menyalin ID transaksi ke clipboard. navigator.clipboard.writeText bersifat async dan bisa gagal (izin
    // ditolak, atau halaman bukan konteks aman/HTTPS). `catch {}` sengaja menelan galat: salinan gagal tidak
    // mengganggu halaman, hanya ikon centang yang tidak muncul. Pada sukses, `copied` true lalu dikembalikan false
    // setelah 1500 ms.
  /**
   * Salin id transaksi ke clipboard peramban.
   * Cara lain yang hasilnya sama: `document.execCommand("copy")` (cara lama); `navigator.clipboard` lebih modern tetapi hanya jalan di konteks aman.
   */
  const copy = async () => {
    // Blok `try`: izin clipboard bisa ditolak.
    try {
      // Tulis id ke clipboard.
      await navigator.clipboard.writeText(txnId);
      // Tampilkan ikon centang.
      setCopied(true);
      // Kembalikan ikon salin setelah 1,5 detik.
      setTimeout(() => setCopied(false), 1500);
    } catch {}  // galat clipboard diabaikan; ikon cukup tidak berubah
  };

    // Lihat JSDoc PaymentSuccessPage di atas untuk uraian susunan tampilan di bawah ini.
  return (
    // Pembungkus halaman penuh.
    // Wadah halaman penuh berlatar krem.
    <div className="min-h-screen bg-[#F4F1E8]">
      {/* Kepala halaman yang menempel di atas. */}
      <header className="sticky top-0 z-30 backdrop-blur-md bg-[#F4F1E8]/85 border-b border-[color:var(--border)]">
        {/* Isi kepala. */}
        <div className="max-w-3xl mx-auto px-4 md:px-8 h-16 flex items-center justify-between">
          {/* Logo Applify yang menautkan ke beranda. */}
          <Link to="/" className="flex items-center gap-2">
            {/* Kotak logo huruf A. */}
            <div className="grid h-9 w-9 place-items-center rounded-lg gradient-primary text-white font-bold">A</div>
            {/* Nama aplikasi; blok logo adalah tautan ke beranda. */}
            <span className="text-lg font-bold">Applify</span>
          </Link>
        </div>
      </header>

      {/* Area isi utama. */}
      <main className="max-w-3xl mx-auto px-4 md:px-8 py-10 md:py-16">
        {/* Hero success */}
        {/* Blok hero sukses; animasi masuk mengikuti `revealed`. */}
        {/* className: Kelas animasi muncul. */}
        <div
          className={`text-center transition-all duration-500 ${
            // Sebelum revealed true bagian ini transparan dan sedikit turun; sesudahnya naik dan terlihat.
            revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
          // Akhir template string kelas.
          }`}
        >
          {/* Lingkaran hijau tempat ikon centang. */}
          <div className="mx-auto h-20 w-20 rounded-full bg-[#1C9656] grid place-items-center text-white shadow-lg shadow-[#1C9656]/30">
            {/* Ikon centang besar tanda sukses. */}
            <CheckCircle2 className="h-10 w-10" />
          </div>
          {/* Label "Pembayaran Berhasil". */}
          <p className="mt-5 text-xs uppercase tracking-[0.22em] text-[#1C9656] font-bold">Pembayaran Berhasil</p>
          {/* Judul sapaan: bagian email sebelum tanda `@` (atau "kamu"). */}
          <h1 className="mt-2 font-display text-3xl md:text-4xl font-extrabold tracking-tight">
            {/* Sapaan memakai bagian email sebelum tanda @. `?.` aman bila user kosong, `??` memberi kata pengganti. Setara PHP: explode('@', $user->email ?? '')[0] ?: 'kamu'. */}
            Selamat, <span className="text-gradient-primary">{user?.email?.split("@")[0] ?? "kamu"}!</span>
          </h1>
          {/* Kalimat bahwa paket aktif. */}
          <p className="mt-2 text-muted-foreground max-w-md mx-auto">
            {/* Kalimat konfirmasi paket aktif. */}
            {/* CATATAN SIDANG: bagian akhir kalimat di bawah menjanjikan agen mengirim lamaran terus-menerus sendiri. Itu tidak sesuai alur sebenarnya, yang selalu menunggu persetujuan pengguna. Cara memperbaiki: ganti teksnya, dan jawab penguji bahwa pengiriman tetap lewat tombol setuju. */}
            Paket <span className="font-bold capitalize text-foreground">{tier}</span> sudah aktif. Agen Applify siap
            melamar otomatis 24/7 untukmu.
          </p>
        </div>

        {/* Receipt card */}
        {/* Kartu bukti pembayaran. */}
        {/* className: Kartu struk, muncul sedikit lebih lambat (delay-150). */}
        <div
          className={`mt-10 glass rounded-2xl p-6 md:p-8 transition-all duration-500 delay-150 ${
            // Efek muncul yang sama.
            revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
          // Akhir template string.
          }`}
        >
          {/* Baris judul kartu dan lencana paket. */}
          <div className="flex items-center justify-between">
            {/* Judul kartu struk. */}
            <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold">Bukti Pembayaran</p>
            {/* Lencana nama paket huruf kapital. */}
            <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-full bg-[#1C9656]/10 border border-[#1C9656]/30 text-xs font-bold text-[#1C9656] uppercase">
              {/* Lencana mahkota dengan nama paket huruf besar. */}
              <Crown className="h-3 w-3" /> {tier.toUpperCase()}
            </span>
          </div>

          {/* Grid dua kolom rincian struk. */}
          <div className="mt-5 grid sm:grid-cols-2 gap-x-8 gap-y-4 text-sm">
            {/* Baris id transaksi dengan tombol salin. */}
            <Row label="ID Transaksi">
              {/* Tombol salin id: memanggil `copy`. */}
              {/* onClick: Klik menyalin nomor transaksi (fungsi copy di atas). */}
              {/* className: Kelas tampilan. */}
              <button
                onClick={copy}
                className="inline-flex items-center gap-1.5 font-mono text-xs hover:text-[#0A5BE0] transition"
              >
                {/* Nomor transaksi. */}
                {txnId}
                {/* Ikon berubah menjadi centang sesaat sesudah disalin. */}
                {copied ? <CheckCircle2 className="h-3.5 w-3.5 text-[#1C9656]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </Row>
            {/* Baris tanggal aktivasi (format Indonesia; strip bila tidak ada). */}
            <Row label="Tanggal Aktivasi">
              {/* Bila ada waktu aktivasi: */}
              {sub.activatedAt
                // ubah teks ISO menjadi tanggal dan jam gaya Indonesia.
                ? new Date(sub.activatedAt).toLocaleString("id-ID", {
                    // tanggal bentuk sedang
                    dateStyle: "medium",
                    // jam bentuk pendek
                    timeStyle: "short",
                  })
                // Bila kosong tampilkan strip.
                : "—"}
            </Row>
            {/* Baris metode pembayaran (ikon dan nama; strip bila tidak ada). */}
            <Row label="Metode Pembayaran">
              {/* Bila metode diketahui: */}
              {method ? (
                // tampilkan ikon dan nama metode.
                <span className="inline-flex items-center gap-1.5">
                  {/* Ikon dari tabel METHOD_LABEL. */}
                  <method.icon className="h-3.5 w-3.5 text-[#0A5BE0]" />
                  {/* Nama metode. */}
                  {method.name}
                </span>
              // Bila tidak ada:
              ) : (
                // strip.
                "—"
              )}
            </Row>
            {/* Baris masa aktif sampai tanggal tertentu. */}
            <Row label="Aktif Sampai">
              {/* Bila ada tanggal habis: */}
              {sub.expiresAt ? (
                // tampilkan dengan ikon kalender.
                <span className="inline-flex items-center gap-1.5">
                  {/* Ikon kalender. */}
                  <Calendar className="h-3.5 w-3.5 text-[#0A5BE0]" />
                  {/* Format tanggal panjang, misalnya 9 Januari 2027. */}
                  {new Date(sub.expiresAt).toLocaleDateString("id-ID", {
                    // angka tanggal
                    day: "numeric",
                    // nama bulan lengkap
                    month: "long",
                    // tahun empat angka
                    year: "numeric",
                  })}
                </span>
              // Bila tidak ada:
              ) : (
                // strip.
                "—"
              )}
            </Row>
            {/* Baris paket dan periode. */}
            <Row label="Paket">{price.label} {price.period}</Row>
            {/* Baris total dibayar dalam rupiah. */}
            <Row label="Total Dibayar">
              {/* Angka total dengan huruf besar. */}
              <span className="font-display text-base font-extrabold">
                {/* Intl.NumberFormat = pemformat angka bawaan browser. Setara number_format ditambah "Rp" di PHP. Cara lain: toLocaleString("id-ID") lalu ditempel "Rp" manual. */}
                {new Intl.NumberFormat("id-ID", {
                  // gaya mata uang
                  style: "currency",
                  // mata uang rupiah
                  currency: "IDR",
                  // tanpa angka di belakang koma
                  maximumFractionDigits: 0,
                // Terapkan format ke nominal paket.
                }).format(price.amount)}
              </span>
            </Row>
          </div>
        </div>

        {/* What's next */}
        {/* Kartu langkah berikutnya. */}
        {/* className: Kartu langkah selanjutnya, muncul paling akhir kedua. */}
        <div
          className={`mt-6 glass rounded-2xl p-6 md:p-7 transition-all duration-500 delay-300 ${
            // Efek muncul.
            revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
          // Akhir template string.
          }`}
        >
          {/* Judul kartu. */}
          <p className="text-xs uppercase tracking-[0.22em] text-[#0A5BE0] font-bold">Apa selanjutnya?</p>
          {/* Daftar bernomor tiga langkah. */}
          <ol className="mt-3 space-y-2.5 text-sm text-muted-foreground">
            {/* Langkah 1. */}
            <li className="flex items-start gap-2.5">
              {/* Bulatan nomor. */}
              <span className="mt-0.5 h-5 w-5 rounded-full bg-[#0A5BE0] text-white text-xs font-bold grid place-items-center shrink-0">1</span>
              {/* Ajakan melengkapi profil. */}
              <span>Lengkapi <span className="font-semibold text-foreground">profil singkat</span> supaya agen bisa matching ke lowongan yang relevan.</span>
            </li>
            {/* Langkah 2. */}
            <li className="flex items-start gap-2.5">
              {/* Bulatan nomor. */}
              <span className="mt-0.5 h-5 w-5 rounded-full bg-[#0A5BE0] text-white text-xs font-bold grid place-items-center shrink-0">2</span>
              {/* Teks ini benar: agen mengisi, pengiriman menunggu persetujuan. */}
              <span>Ajukan draf lamaran dari <span className="font-semibold text-foreground">Lowongan</span>. Agen mengisi formulir, dan baru mengirim setelah kamu menyetujuinya.</span>
            </li>
            {/* Langkah 3. */}
            <li className="flex items-start gap-2.5">
              {/* Bulatan nomor. */}
              <span className="mt-0.5 h-5 w-5 rounded-full bg-[#0A5BE0] text-white text-xs font-bold grid place-items-center shrink-0">3</span>
              {/* Dua tautan internal: daftar lamaran dan halaman persetujuan. */}
              <span>Pantau status lamaran di halaman <Link to="/applications" className="font-semibold text-[#0A5BE0] hover:underline">Lamaran Saya</Link> atau tinjau pengajuan kirim di <Link to="/approvals" className="font-semibold text-[#0A5BE0] hover:underline">Persetujuan</Link>.</span>
            </li>
          </ol>
        </div>

        {/* CTAs */}
        {/* Baris tombol aksi. */}
        {/* className: Baris tombol aksi. */}
        <div
          className={`mt-8 flex flex-col sm:flex-row gap-3 transition-all duration-500 delay-500 ${
            // Efek muncul.
            revealed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
          // Akhir template string.
          }`}
        >
          {/* Tautan ke /dashboard. */}
          {/* Tombol utama menuju dashboard. */}
          {/* className: Kelas tampilan. */}
          <Link
            to="/dashboard"
            className="flex-1 h-12 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition inline-flex items-center justify-center gap-2"
          >
            {/* Teks dan ikon panah. */}
            Mulai Lamaran <ArrowRight className="h-4 w-4" />
          </Link>
          {/* Tautan ke /settings (tagihan). */}
          {/* Tombol kedua menuju pengaturan. */}
          {/* className: Kelas tampilan. */}
          <Link
            to="/settings"
            className="h-12 px-5 rounded-xl border-2 border-[color:var(--border)] bg-white text-sm font-semibold hover:bg-black/[3%] transition inline-flex items-center justify-center"
          >
            {/* Teks tombol. */}
            Lihat Tagihan
          </Link>
        </div>

        {/* Catatan: mode simulasi, tidak ada transaksi atau email bukti yang dikirim. */}
        <p className="mt-6 text-center text-xs text-muted-foreground">
          {/* CATATAN SIDANG: pengakuan jujur di layar bahwa ini simulasi. Tidak ada transaksi, tidak ada email, dan paket di database tidak berubah. Gateway (Midtrans atau Xendit) baru rencana. */}
          Mode simulasi: tidak ada transaksi atau email bukti pembayaran yang dikirim.
          Hubungi support@applify.id bila ada pertanyaan.
        </p>
      </main>
    </div>
  );
}

/**
 * Row : satu baris "label kecil + nilai tebal" pada kartu struk.
 *
 * Props (destructuring dari objek argumen): label = teks label (string); children = nilai yang ditampilkan
 * (`React.ReactNode` = tipe apa pun yang boleh ditaruh di JSX). Nilai kembali: <div> dengan label di atas dan
 * isi di bawahnya. Tanpa state dan tanpa efek samping.
 *
 * Kalau diubah: komponen ini hanya menyeragamkan tampilan enam baris struk; mengganti kelas CSS-nya mengubah semua
 * baris sekaligus.
 */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  // Mengembalikan JSX satu baris rincian.
  return (
    // Pembungkus satu baris.
    <div>
      {/* Label kecil. */}
      <p className="text-xs text-muted-foreground">{label}</p>
      {/* Nilai (anak komponen). */}
      <div className="mt-1 font-semibold">{children}</div>
    </div>
  );
}

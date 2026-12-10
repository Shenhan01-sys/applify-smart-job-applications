/**
 * src/routes/settings.tsx : halaman PENGATURAN akun (URL /settings).
 *
 * PERAN FILE
 * Halaman ini adalah "papan kartu" pengaturan akun pengguna. Isinya hanya menyusun kartu-kartu: kuota draf AI
 * bulan ini, kunci API sendiri (kunci LLM milik pengguna, disembunyikan secara bawaan), jawaban formulir tersimpan, sambungan
 * ekstensi browser, notifikasi WhatsApp/email, paket langganan, serta tautan privasi. Hampir semua logika berat
 * ada di komponen kartu masing-masing (src/components/*Card.tsx) dan di hook useSubscription; file ini hanya
 * (1) menjaga agar hanya pengguna yang sudah login yang bisa masuk, (2) membaca kuota/paket, dan
 * (3) menampilkan kabar hasil sambungan Gmail yang dikirim balik oleh backend lewat alamat halaman.
 *
 * ROUTING BERBASIS FILE (TanStack Router)
 * Nama file settings.tsx otomatis menjadi URL /settings (plugin TanStackRouterVite membuat daftar rute ke
 * src/routeTree.gen.ts). Mirip satu baris di routes/web.php Laravel, tetapi dibuat otomatis dari nama file.
 * Di Laravel padanannya: satu Route::get('/settings', ...) yang dilindungi middleware 'auth' (itu peran
 * `beforeLoad` di bawah) dan memanggil satu view Blade (itu peran komponen SettingsPage).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari:
 *   - menu samping "Pengaturan" (src/lib/navItems.ts, digambar oleh src/components/app/AppShell.tsx);
 *   - src/components/AIApplyModal.tsx (tautan ke Pengaturan, dengan ?dari=persetujuan bila berasal dari kartu
 *     persetujuan), src/components/ExtensionReconnectButton.tsx, src/routes/jobs.tsx,
 *     src/routes/subscription.tsx, src/routes/payment.success.tsx, src/routes/bantuan.tsx (dengan
 *     #ekstensi), dan src/routes/linkedin-session.tsx (rute yang disembunyikan; beforeLoad-nya selalu
 *     mengalihkan pengunjung ke /settings);
 *   - BACKEND Fastify: backend/api/routes/oauth.ts mengarahkan browser ke /settings?gmail=connected atau
 *     /settings?gmail=error&reason=<kode> sesudah pengguna selesai (atau menolak) izin Gmail di Google.
 * Memanggil: src/hooks/useSubscription.ts (membaca tabel subscriptions dan RPC get_quota_status dari
 * Supabase), src/lib/gmailCallback.ts (menerjemahkan hasil Gmail menjadi teks kabar), src/lib/returnTo.ts dan
 * src/components/ReturnLink.tsx (tautan "Kembali ke Persetujuan"), src/lib/authRedirect.ts (bangun alamat
 * login-lalu-kembali), serta komponen kartu SavedAnswers, ExtensionConnectCard, NotificationSettingsCard dan
 * LlmKeysCard. File ini sendiri TIDAK menulis ke database.
 *
 * DAFTAR ISI
 *   - isMockMode()    : pembaca flag VITE_MOCK_MODE lokal (mode demo tanpa backend).
 *   - Route           : definisi rute /settings (beforeLoad, head, validateSearch, component).
 *   - TIER_LABEL      : peta kode paket (free/pro/kampus) ke label bahasa Indonesia.
 *   - SoonButton      : tombol mati berlabel "Segera hadir" untuk fitur yang belum dibangun.
 *   - SettingsPage    : komponen halaman (hook data + efek Gmail + susunan kartu).
 *   - Card            : pembungkus satu bagian pengaturan (ikon, judul, deskripsi, panel isi).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa pemeriksaan login ada di `beforeLoad` dan bukan di dalam komponen?
 *   J: `beforeLoad` berjalan SEBELUM komponen dirender, jadi pengguna yang belum login langsung dialihkan ke
 *      /login tanpa sempat melihat kilasan halaman pengaturan. Mirip middleware 'auth' Laravel yang menjalankan
 *      redirect sebelum controller dipanggil. Perlu dicatat: ini perlindungan tampilan saja. Perlindungan data
 *      yang sebenarnya ada di sisi database (RLS) dan backend, bukan di sini.
 *   T: Angka kuota di kartu "Kuota Draf AI" bisa dipalsukan lewat browser?
 *   J: Angkanya hanya tampilan. Sumbernya RPC get_quota_status di Postgres (bukan penyimpanan lokal peramban), dan
 *      pemaksaan batas sebenarnya dijalankan di sisi server (Edge Function generate-application), jadi
 *      mengubah tampilan di browser tidak menambah jatah.
 *   T: Kenapa alamat dibersihkan (navigate dengan search kosong) setelah kabar Gmail muncul?
 *   J: Supaya kabar "Gmail terhubung" tidak muncul lagi setiap halaman dimuat ulang atau tombol Back ditekan.
 *      `replace: true` menimpa riwayat, bukan menambah entri baru.
 *   T: Kalau baris `{byok && ...}` diubah menjadi selalu tampil, apa yang terjadi?
 *   J: Kartu "Kunci API Sendiri" (LlmKeysCard) muncul untuk semua pengguna. Secara bawaan kartu itu
 *      disembunyikan oleh flag UI kunci API sendiri (nama lengkapnya ada di src/lib/appConfig.ts); komponen dan backend-nya tetap ada.
 */

// useEffect = kode yang jalan SESUDAH layar digambar dan dijalankan ulang bila dependensinya berubah.
// useState = "variabel" milik komponen; kalau nilainya diganti lewat setter, layar digambar ulang.
import { useEffect, useState } from "react";
// createFileRoute = pembuat definisi rute untuk satu file; redirect = pembuat objek pengalihan yang dilempar
// (throw) dari beforeLoad; Link = tautan internal tanpa muat ulang halaman penuh (mirip <a href> tetapi SPA);
// useNavigate = hook untuk pindah halaman lewat kode.
import { createFileRoute, redirect, Link, useNavigate } from "@tanstack/react-router";
// supabase = klien supabase-js (satu objek untuk Auth, query tabel, RPC, Edge Function). Di sini hanya dipakai
// untuk membaca sesi login di beforeLoad.
import { supabase } from "@/lib/supabase";
// Kerangka halaman aplikasi: menu navigasi (samping di laptop, menu ringkas di ponsel) dan area isi (children).
// Mirip layout Blade yang di-@extends.
import AppShell from "@/components/app/AppShell";
// Kotak galat standar dengan tombol "Coba lagi" (dipakai bila kuota gagal dimuat).
import { ErrorState } from "@/components/ErrorState";
// Hook data paket dan kuota: tier, quota {used, quota, remaining}, loading, error, reload.
import { useSubscription } from "@/hooks/useSubscription";
// Flag fitur dari variabel lingkungan Vite: pembayaran (VITE_ENABLE_BILLING) dan UI kunci API sendiri
// (nama variabelnya ada di src/lib/appConfig.ts). Dibaca saat fungsi dipanggil, bukan saat modul dimuat.
import { isBillingEnabled, isByokUiEnabled } from "@/lib/appConfig";
// Daftar harga per paket (label dan periode), dipakai pada kartu "Paket & Tagihan" bila pembayaran hidup.
import { PLAN_PRICE } from "@/lib/subscriptionStore";
// Fungsi murni penyusun kalimat ringkasan paket ("Paket Gratis, 10 draf AI per bulan.").
import { describePlanSummary } from "@/lib/planSummary";
// Komponen-komponen kartu isi. Masing-masing mengurus data dan tombolnya sendiri:
//   SavedAnswers             : daftar jawaban formulir tersimpan (tabel user_form_answers), bisa diubah/dihapus;
//   ExtensionConnectCard     : membuat token pendek untuk menyambungkan ekstensi Chrome/Edge;
//   NotificationSettingsCard : kanal notifikasi WhatsApp (verifikasi OTP) dan email;
//   LlmKeysCard              : kunci API LLM milik pengguna sendiri (Bring Your Own Key).
// Komponen daftar jawaban formulir yang tersimpan.
import SavedAnswers from "@/components/SavedAnswers";
// Kartu untuk menghubungkan ekstensi browser.
import { ExtensionConnectCard } from "@/components/ExtensionConnectCard";
// Kartu pengaturan notifikasi.
import { NotificationSettingsCard } from "@/components/NotificationSettingsCard";
// Kartu untuk menyimpan kunci API LLM milik pengguna sendiri.
import LlmKeysCard from "@/components/LlmKeysCard";
// Penerjemah hasil sambungan Gmail. validateGmailSearch = penyaring query ?gmail=...&reason=...;
// parseGmailCallback = ubah query itu menjadi objek hasil (atau null bila tidak ada); gmailBanner = ubah hasil
// menjadi {tone, text} yang siap ditampilkan; GmailBanner = tipe hasil itu (import `type` hanya ada saat
// kompilasi dan dihapus dari hasil build).
import { gmailBanner, parseGmailCallback, validateGmailSearch, type GmailBanner } from "@/lib/gmailCallback";
// loginSearchWithRedirect = bangun query ?redirect=<alamat sekarang> untuk /login, setelah divalidasi supaya
// tidak bisa dipakai untuk open redirect (dibelokkan ke situs lain).
import { loginSearchWithRedirect } from "@/lib/authRedirect";
// validateReturnSearch = penyaring query ?dari=persetujuan (daftar tujuan kembali yang tetap, bukan alamat bebas).
import { validateReturnSearch } from "@/lib/returnTo";
// Tautan "Kembali ke Persetujuan" yang hanya tampil bila ?dari=persetujuan ada.
import { ReturnLink } from "@/components/ReturnLink";
// lucide-react = pustaka ikon SVG berupa komponen React (<Chrome />, <Bell />, dst.). Dipakai di judul kartu
// dan tombol.
import { Chrome, Bell, CreditCard, Lock, Sparkles, Gauge, ChevronRight, Loader2, ClipboardList, KeyRound } from "lucide-react";

/**
 * isMockMode : apakah aplikasi berjalan dalam MODE DEMO (tanpa backend/login sungguhan).
 *
 * Nilai kembali: true bila variabel lingkungan Vite VITE_MOCK_MODE persis bernilai teks "true".
 * `import.meta.env` = objek variabel lingkungan yang disuntik Vite saat build (mirip env() Laravel, tetapi
 * nilainya ditanam ke kode browser, jadi jangan simpan rahasia di variabel berawalan VITE_).
 * Dipakai hanya oleh beforeLoad di bawah untuk melewati pemeriksaan login.
 * Catatan: src/lib/appConfig.ts sudah punya fungsi bernama sama; salinan lokal ini tampaknya hanya duplikasi
 * (alasan pastinya tidak tercatat di kode; kemungkinan ditulis sebelum appConfig dibuat). Perilakunya identik.
 * Kalau diubah: bila selalu mengembalikan false, mode demo tidak bisa lagi membuka /settings tanpa sesi.
 */
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Route : definisi rute /settings.
 *
 * `createFileRoute("/settings")` : string path harus sama dengan nama file (settings.tsx). Generator
 * routeTree.gen.ts yang menuliskannya; salah ketik di sini membuat TypeScript menolak.
 *
 * Opsi yang dipakai:
 *   - beforeLoad     : penjaga login (lihat di dalam).
 *   - head           : judul tab browser.
 *   - validateSearch : memvalidasi dan membentuk query string (?gmail=..., ?dari=...), mirip
 *                      $request->validate() tetapi untuk query URL.
 *   - component      : SettingsPage, fungsi yang menggambar halaman (gabungan controller + view).
 *
 * Efek samping saat modul dimuat: tidak ada; hanya mendaftarkan konfigurasi.
 * Kalau diubah: menghapus beforeLoad membuat halaman terbuka tanpa login (data kartu tetap dijaga RLS, tetapi
 * pengguna anonim melihat kerangka halaman dan galat); mengganti string path membuat TypeScript/generator
 * menolak karena tidak cocok dengan nama file.
 */
export const Route = createFileRoute("/settings")({
  /**
   * beforeLoad : penjaga (guard) yang jalan sebelum halaman ditampilkan.
   *
   * Parameter: `{ location }` = objek lokasi saat ini (path dan query) yang diberikan router; di-destructure
   * langsung dari argumen.
   * Langkah:
   *   1. Mode demo (VITE_MOCK_MODE=true): langsung lolos tanpa cek sesi.
   *   2. `supabase.auth.getSession()` membaca sesi login yang tersimpan di browser oleh supabase-js. Bentuk
   *      jawabannya `{ data: { session } }`; `session` null bila belum login.
   *   3. Bila tidak ada sesi: `throw redirect(...)` memutus pemuatan dan mengalihkan ke /login dengan query
   *      ?redirect=<alamat settings tadi> (disaring `loginSearchWithRedirect`), supaya sesudah login pengguna
   *      kembali ke Pengaturan, bukan ke beranda.
   * Efek samping: bisa memicu pengalihan. Tidak menulis data.
   * Kalau diubah: mengganti `to: "/login"` ke rute lain mengirim pengguna tak login ke sana; menghapus argumen
   * `search` membuat pengguna selalu mendarat di beranda sesudah login.
   */
  beforeLoad: async ({ location }) => {
    // Mode demo tidak butuh login.
    if (isMockMode()) return;
    // Baca sesi login dari klien Supabase; `{ data: { session } }` mengambil data.session.
    const { data: { session } } = await supabase.auth.getSession();
    // Tanpa sesi: lempar redirect ke /login membawa alamat asal.
    if (!session) throw redirect({ to: "/login", search: loginSearchWithRedirect(location) });
  },
  // head: judul tab browser untuk halaman ini. Kembalian berupa objek yang dibaca TanStack Router saat merender.
  head: () => ({ meta: [{ title: "Pengaturan — Applify" }] }),
  // validateSearch: terima query mentah dari URL (tipe Record<string, unknown>, artinya "objek bebas isi"),
  // buang semua nilai yang tidak dikenal, lalu gabungkan dua penyaring dengan spread `...`: hasil
  // validateGmailSearch ({gmail?, reason?}) dan hasil validateReturnSearch ({dari?}). Hasil gabungannya menjadi
  // tipe `search` yang dibaca Route.useSearch() di SettingsPage. Query lain di URL dibuang diam-diam.
  // Backend mengarahkan balik ke /settings?gmail=connected atau ?gmail=error&reason=... sesudah sambungan Gmail.
  // REQ-051: ?dari=persetujuan menampilkan tautan kembali ke Persetujuan (lib/returnTo.ts).
  validateSearch: (search: Record<string, unknown>) => ({ ...validateGmailSearch(search), ...validateReturnSearch(search) }),
  // component: SettingsPage digambar saat URL cocok dengan /settings.
  component: SettingsPage,
});

/**
 * TIER_LABEL : peta kode paket di database ke teks tampilan.
 * `as const` membuat objek ini hanya-baca dan nilainya bertipe literal ("Gratis", bukan sekadar string), sehingga
 * `TIER_LABEL[plan.tier]` dicek TypeScript: kunci selain free/pro/kampus ditolak saat kompilasi.
 * Dipakai hanya di kartu "Paket & Tagihan" (saat pembayaran hidup).
 * Kalau diubah: menambah paket baru di tipe PlanTier (src/lib/subscriptionStore.ts) tanpa menambah kunci di sini
 * membuat TypeScript menandai galat di tempat pemakaian.
 */
const TIER_LABEL = { free: "Gratis", pro: "Pro", kampus: "Kampus" } as const;

/**
 * SoonButton : tombol palsu untuk fitur yang belum dibangun.
 *
 * Props:
 *   - icon     : (opsional) komponen ikon lucide. `icon: Icon` di destructuring berarti "ambil prop `icon` dan
 *                namai variabel lokalnya `Icon`" karena komponen React harus berawalan huruf besar. Tipenya
 *                `typeof Lock` = "tipe yang sama dengan komponen ikon Lock", jadi ikon lucide apa pun diterima.
 *   - children : teks label tombol (React.ReactNode = apa pun yang bisa digambar React).
 * Mengembalikan: elemen <button> yang `disabled`, bertanda aria-disabled, ber-tooltip "Fitur ini belum
 * tersedia", dengan pil "Segera hadir". Tidak memegang state dan tidak punya handler klik.
 * Dipakai untuk "Pasang untuk Firefox" dan "Ekspor data".
 * Kalau diubah: menghapus `disabled` membuat tombol terlihat bisa ditekan padahal tidak ada aksinya.
 */
/** Tombol untuk fitur yang belum dibangun: terlihat, tetapi mati dan berlabel, bukan tombol yang diam saat ditekan. */
function SoonButton({ icon: Icon, children }: { icon?: typeof Lock; children: React.ReactNode }) {
  // Kembalikan tombol mati.
  return (
    // Tombol tanpa fungsi: disabled dan aria-disabled supaya jelas belum aktif; title jadi tooltip.
    // type: Bukan tombol kirim.
    // disabled: Selalu mati: fiturnya belum ada.
    // aria-disabled: Status mati untuk pembaca layar.
    // title: Keterangan saat disorot.
    // className: Kelas tampilan.
    <button
      type="button"
      disabled
      aria-disabled="true"
      title="Fitur ini belum tersedia"
      className="min-h-11 px-4 rounded-lg border-2 border-black/[8%] bg-black/[4%] text-sm opacity-70 cursor-not-allowed inline-flex items-center gap-2"
    >
      {/* Ikon di depan teks, bila diberikan. */}
      {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
      {/* Teks tombol dari anak komponen. */}
      {children}
      {/* Penanda "Segera hadir". */}
      <span className="rounded-full bg-black/[8%] px-2 py-0.5 text-xs font-medium">Segera hadir</span>
    </button>
  );
}

/**
 * SettingsPage : komponen halaman /settings.
 *
 * Tidak menerima props (data datang dari hook). Mengembalikan JSX: AppShell berisi judul, kabar Gmail
 * (bila ada), lalu deretan Card.
 *
 * Langkah kerja:
 *   1. Baca paket dan kuota dari useSubscription (membaca Supabase, lihat hook itu).
 *   2. Baca flag fitur (billing, byok) dan susun ringkasan paket untuk kartu "Paket Saya".
 *   3. Baca query URL yang sudah divalidasi (`Route.useSearch()`).
 *   4. useEffect: bila query membawa hasil Gmail, simpan sebagai banner lalu bersihkan alamat.
 *   5. Gambar kartu. Kartu yang bergantung flag hanya dirender bila flag hidup.
 *
 * Kasus tepi: kuota gagal dimuat -> ErrorState dengan tombol "Coba lagi" (plan.reload); kuota masih
 * memuat -> teks "Memuat kuota..."; `plan.quota` null -> "Kuota belum diketahui."
 * Efek samping: pada langkah 4 mengubah state `gmail` dan mengganti alamat (history). Tidak menulis database.
 * Kalau diubah: menukar urutan Card hanya mengubah urutan tampil; menghapus useEffect membuat banner Gmail
 * tidak pernah muncul dan query ?gmail=... tertinggal di alamat.
 */
function SettingsPage() {
  // Hook data paket/kuota. Objek `plan` berisi: tier, quota, loading, error, reload (lihat src/hooks/useSubscription.ts).
  const plan = useSubscription();
  // Dua flag fitur dari env Vite. billing=false (bawaan masa uji coba) -> kartu "Paket Saya" (hanya baca) yang
  // tampil; billing=true -> kartu "Paket & Tagihan" dengan tombol ke /subscription.
  const billing = isBillingEnabled();
  // byok: flag UI kunci API sendiri.
  const byok = isByokUiEnabled();
  // Ringkasan paket: fungsi murni. Argumen kedua `plan.quota?.quota` memakai optional chaining `?.`
  // ("ambil .quota hanya jika plan.quota tidak null/undefined, kalau tidak hasilnya undefined") agar tidak
  // error saat kuota belum terbaca. Angka dari database dipakai apa adanya; bila kosong, dipakai angka bawaan paket.
  const planSummary = describePlanSummary(plan.tier, plan.quota?.quota);
  // Route.useSearch() mengembalikan query yang SUDAH lewat validateSearch di atas (bertipe gabungan
  // {gmail?, reason?, dari?}), bukan teks mentah dari URL.
  const search = Route.useSearch();
  // useNavigate: dipakai di efek Gmail untuk mengganti alamat tanpa menekan tautan.
  const navigate = useNavigate();
  // State banner Gmail. Tipe generik `useState<GmailBanner | null>` berarti nilainya bisa objek banner atau null.
  // null = banner tidak tampil. Diisi oleh useEffect di bawah dan dikosongkan oleh tombol "Tutup".
  const [gmail, setGmail] = useState<GmailBanner | null>(null);

  /*
   * Efek "tangkap hasil Gmail dari alamat". Dependensi `[search, navigate]`: efek dijalankan sesudah render
   * pertama dan setiap kali `search` atau `navigate` berubah.
   * Langkah:
   *   1. parseGmailCallback(search) mengubah ?gmail=... menjadi objek hasil, atau null bila tidak ada.
   *   2. Bila null (kunjungan biasa): berhenti (return), tidak ada kabar.
   *   3. Bila ada: setGmail(gmailBanner(callback)) menyimpan teks kabar (hijau bila terhubung, merah bila galat).
   *   4. navigate(... replace: true) mengganti alamat menjadi /settings tanpa query. `window.location.hash`
   *      (misalnya "#ekstensi") dipertahankan: `.replace(/^#/, "")` membuang tanda # di depan (regex: ^ = awal
   *      teks, # = karakter pagar), dan `|| undefined` berarti "bila hash kosong, jangan kirim hash".
   * Mengapa tidak berputar tanpa henti: setelah navigate, `search` berganti menjadi objek kosong, efek jalan lagi,
   * parseGmailCallback mengembalikan null, dan efek berhenti di langkah 2.
   * Kalau diubah: menghapus `navigate` membuat banner Gmail muncul lagi setiap muat ulang; menghapus `search`
   * dari array dependensi membuat efek hanya jalan sekali dan melewatkan perubahan query berikutnya.
   */
  // Hasil sambungan Gmail dibaca dari alamat sekali, ditampilkan sebagai kabar di halaman, lalu alamatnya dibersihkan
  // supaya muat ulang halaman tidak mengulang kabar yang sama.
  useEffect(() => {
    // callback: hasil sambungan Gmail dari alamat (null bila tidak ada).
    const callback = parseGmailCallback(search);
    // Tanpa hasil, tidak ada yang ditampilkan.
    if (!callback) return;
    // Ubah hasil menjadi banner (nada dan teks) dan simpan di state.
    setGmail(gmailBanner(callback));
    // Ganti alamat menjadi /settings polos (hash dipertahankan, replace menimpa riwayat) supaya muat ulang tidak mengulang kabar.
    navigate({ to: "/settings", search: {}, hash: window.location.hash.replace(/^#/, "") || undefined, replace: true });
  // Dependensi [search, navigate]: dijalankan bila query di alamat berubah. Setara membaca session('status') sesudah redirect di Laravel.
  }, [search, navigate]);

  // Susunan tampilan (JSX) di bawah. Komentar tidak boleh ditaruh di dalam JSX (mengubah AST), jadi struktur
  // dijelaskan di sini:
  //   1. <AppShell>         : kerangka navigasi aplikasi (menu samping/ponsel), membungkus seluruh isi halaman.
  //   2. <header>           : judul "Pengaturan", tautan ReturnLink (hanya bila ?dari=persetujuan), subjudul.
  //   3. Banner Gmail       : tampil hanya bila state `gmail` terisi. role="alert" untuk galat dan role="status"
  //                           untuk sukses (pembaca layar membacakannya). Sukses menambah tautan ke /approvals.
  //                           Tombol "Tutup" mengosongkan state.
  //   4. Kartu "Kuota Draf AI"        : tiga keadaan memakai ternary bersarang `a ? x : b ? y : z`
  //                                     (memuat / galat / berhasil). Teks kuota: terpakai, jatah, sisa.
  //   5. Kartu "Kunci API Sendiri"   : hanya bila flag `byok` hidup. Ada penanda STATUS REQ-049 dari pekerjaan lama.
  //   6. Kartu "Jawaban formulir tersimpan" : komponen SavedAnswers.
  //   7. Kartu "Ekstensi Browser"    : id="ekstensi" sebagai jangkar (#ekstensi dari halaman bantuan), isi
  //                                     ExtensionConnectCard dan tombol mati "Pasang untuk Firefox".
  //   8. Kartu "Notifikasi WhatsApp" : komponen NotificationSettingsCard.
  //   9. Kartu paket                 : bila pembayaran mati (`!billing`) -> "Paket Saya" hanya-baca; bila hidup ->
  //                                     "Paket & Tagihan" dengan tombol ke /subscription (teks tombol berubah
  //                                     "Lihat paket" atau "Kelola paket" menurut tier).
  //   10. Kartu "Privasi & Keamanan" : tautan ke /terms dan /privacy, ditambah tombol mati "Ekspor data".
  // Pola `{kondisi && <elemen />}` di JSX berarti "gambar elemen hanya bila kondisi benar".
  // Catatan jujur: untuk paket "kampus", teks kuota menulis "model gratis" karena percabangannya hanya
  // `plan.tier === "pro"`; itu perilaku kode saat ini, bukan klaim bahwa paket kampus memakai model gratis.
  return (
    // Seluruh halaman dibungkus kerangka AppShell.
    <AppShell>
      {/* Kepala halaman. */}
      <header className="mb-6 max-w-5xl sm:mb-8">
        {/* Tautan kembali ke Persetujuan (hanya bila ?dari=persetujuan). */}
        <ReturnLink search={search} className="mb-2 -ml-0.5" />
        {/* Judul halaman. */}
        <h1 className="text-2xl font-bold sm:text-3xl">Pengaturan</h1>
        {/* Kalimat penjelas. */}
        <p className="mt-1.5 text-sm text-muted-foreground sm:text-base">Kelola kuota, notifikasi, dan privasi akunmu</p>
      </header>
      {/* Ponsel: judul bagian lalu panelnya. Layar lebar: judul dan penjelasan di kolom kiri (ikut menempel saat
          digulir), panel isian di kolom kanan, dipisah garis tipis antarbagian. */}
      {/* Wadah kartu, dipisah garis tipis. */}
      <div className="max-w-5xl divide-y divide-black/[7%]">
        {/* Banner Gmail, hanya bila state gmail terisi. */}
        {gmail && (
          // Kotak banner; role alert untuk galat, role status untuk sukses.
          // role: Galat dibacakan segera; selain itu sebagai status biasa.
          // data-testid: Penanda tes.
          // className: Hijau bila berhasil, warna lain menurut nada.
          <div
            role={gmail.tone === "error" ? "alert" : "status"}
            data-testid="gmail-banner"
            className={`mb-6 flex items-start justify-between gap-3 rounded-xl border-2 p-3 text-sm ${gmail.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}
          >
            {/* Teks banner. */}
            <span>
              {/* Teks hasil dari gmailBanner. */}
              {gmail.text}
              {/* Tautan ke Persetujuan hanya bila sukses. */}
              {gmail.tone === "success" && (
                // Tautan ke halaman Persetujuan.
                <> <Link to="/approvals" className="font-semibold underline">Buka Persetujuan</Link></>
              )}
            </span>
            {/* Tombol Tutup: onClick mengosongkan banner. */}
            <button type="button" onClick={() => setGmail(null)} aria-label="Tutup kabar Gmail" className="shrink-0 min-h-8 px-2 text-xs font-semibold underline">
              {/* Teks tombol tutup. */}
              Tutup
            </button>
          </div>
        )}
        {/* Kuota: dibaca dari database, bukan dari penyimpanan browser */}
        {/* Kartu Kuota Draf AI. */}
        {/* desc: Keterangan kartu kuota. */}
        <Card icon={Gauge} title="Kuota Draf AI"
          desc="Berapa draf lamaran yang masih bisa dibuat AI bulan ini.">
          {/* Isi kartu; aria-live memberi tahu pembaca layar saat berubah. */}
          <div className="mt-4" aria-live="polite">
            {/* Tiga keadaan: memuat, galat, atau berhasil. */}
            {plan.loading ? (
              // Teks memuat.
              <p className="inline-flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat kuota...</p>
            // Bila gagal memuat:
            ) : plan.error ? (
              // ErrorState: onRetry memanggil plan.reload.
              // kotak galat dengan tombol coba lagi.
              <ErrorState title="Kuota belum bisa dimuat" message={plan.error} onRetry={plan.reload} />
            // Bila berhasil:
            ) : (
              // Isi kuota.
              <div className="space-y-2 text-sm">
                {/* Paragraf kuota. */}
                <p>
                  {/* Teks kuota bila sudah dibaca, kalau tidak "belum diketahui". */}
                  {plan.quota
                    // Angka terpakai, batas, dan sisa. Angkanya dari database; penegakan kuota juga di server.
                    ? <>Terpakai <b>{plan.quota.used}</b> dari <b>{plan.quota.quota}</b> draf bulan ini. Sisa <b>{plan.quota.remaining}</b>.</>
                    // Bila data kuota kosong.
                    : "Kuota belum diketahui."}
                </p>
                {/* Catatan reset bulanan dan model yang dipakai (Pro atau gratis). */}
                <p className="text-muted-foreground">Kuota dihitung per bulan dan akan direset bulan depan. Model AI yang dipakai: {plan.tier === "pro" ? "model Pro" : "model gratis"}.</p>
              </div>
            )}
          </div>
        </Card>

        {/* Kunci LLM milik pengguna: dikirim hanya lewat badan permintaan, tidak disimpan di browser */}
        {/* STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/byokHidden.test.ts) | E2E BELUM */}
        {/* Disembunyikan kecuali flag kunci API sendiri hidup (REQ-049, lib/appConfig.ts); komponen dan backend tetap ada. */}
        {/* desc: Penjelasan kartu. */}
        {byok && (
          <Card icon={KeyRound} title="Kunci API Sendiri"
            desc="Pakai kunci API LLM milikmu sendiri untuk membuat draf lamaran. Pilih penyedia, tempel kuncinya, lalu simpan.">
            {/* LlmKeysCard mengelola key LLM milik pengguna. */}
            <LlmKeysCard />
          </Card>
        )}

        {/* Kartu jawaban formulir tersimpan. */}
        {/* desc: Keterangan kartu jawaban tersimpan. */}
        <Card icon={ClipboardList} title="Jawaban formulir tersimpan"
          desc="Dipakai lagi oleh agen bila pertanyaan yang sama muncul di lowongan lain.">
          {/* SavedAnswers mengelola jawaban tersimpan. */}
          <SavedAnswers />
        </Card>

        {/* Kartu Ekstensi Browser; id ekstensi dipakai tautan #ekstensi. */}
        {/* desc: Keterangan ekstensi: hanya laptop, mengirim sesudah disetujui. */}
        <Card id="ekstensi" icon={Chrome} title="Ekstensi Browser (Chrome & Edge)"
          desc="Khusus laptop (Chrome atau Edge), tidak bisa dipasang di HP. Ekstensi mengisi formulir pada portal yang butuh masuk akunmu sendiri lalu mengirimnya sesudah kamu menyetujui. Bila ada CAPTCHA atau kolom wajib yang belum terjawab, ekstensi berhenti dan kamu menekan Kirim Sekarang di panel ekstensi.">
          {/* ExtensionConnectCard membuat token untuk menyambungkan ekstensi. */}
          <ExtensionConnectCard />
          {/* Wadah tombol. */}
          <div className="mt-3">
            {/* Tombol mati untuk Firefox (belum tersedia). */}
            <SoonButton>Pasang untuk Firefox</SoonButton>
          </div>
        </Card>

        {/* Kartu notifikasi. */}
        {/* desc: Keterangan kanal notifikasi. */}
        <Card icon={Bell} title="Notifikasi WhatsApp"
          desc="Terima kabar status lamaran dan permintaan kode keamanan lewat WhatsApp terverifikasi atau email. Pengingat tindak lanjut ke akunmu belum aktif.">
          {/* NotificationSettingsCard mengelola kanal WhatsApp dan email. */}
          <NotificationSettingsCard />
        </Card>

        {/* Pembayaran mati: kartu paket hanya membaca (paket dan draf per bulan), tanpa tombol bayar atau upgrade */}
        {!billing && (
          <Card icon={CreditCard} title="Paket Saya" desc="Paket akunmu dan jumlah draf AI yang boleh dibuat tiap bulan.">
            {/* Isi kartu; data-testid untuk tes otomatis. */}
            <div className="mt-4 space-y-1.5 text-sm" data-testid="plan-readonly-card" aria-live="polite">
              {/* Tiga keadaan: memuat, galat, atau ringkasan paket. */}
              {plan.loading ? (
                // Teks memuat.
                <p className="inline-flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat paket...</p>
              // Bila gagal memuat paket:
              ) : plan.error ? (
                // Teks galat.
                // teks pengganti.
                <p className="text-muted-foreground">Status paket belum bisa dimuat saat ini. Muat ulang halaman untuk memeriksa paketmu.</p>
              // Bila berhasil:
              ) : (
                // Fragmen: pembungkus tanpa elemen HTML tambahan.
                <>
                  {/* Kalimat ringkasan paket. */}
                  <p className="font-semibold" data-testid="plan-readonly-sentence">{planSummary.sentence}</p>
                  {/* Catatan ringkasan paket. */}
                  <p className="text-muted-foreground">{planSummary.note}</p>
                </>
              )}
            </div>
          </Card>
        )}

        {/* Tagihan hanya tampil bila VITE_ENABLE_BILLING=true */}
        {/* desc: Keterangan mengikuti keadaan paket. */}
        {billing && (
          <Card icon={CreditCard} title="Paket & Tagihan"
            desc={plan.error ? "Status paket belum bisa dimuat saat ini. Muat ulang untuk memeriksa paketmu." : plan.tier === "free" ? "Kamu saat ini di paket Gratis." : `Paket ${TIER_LABEL[plan.tier]} · ${PLAN_PRICE[plan.tier].label}${PLAN_PRICE[plan.tier].period}`}>
            {/* Wadah tombol. */}
            <div className="mt-4 flex flex-wrap gap-2">
              {/* Tautan ke /subscription. */}
              <Link to="/subscription" className="inline-flex min-h-11 items-center gap-1.5 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] transition">
                {/* Ikon dan tulisan menurut paket (Lihat paket atau Kelola paket). */}
                <Sparkles className="h-4 w-4" aria-hidden="true" /> {plan.tier === "free" ? "Lihat paket" : "Kelola paket"}
              </Link>
            </div>
          </Card>
        )}

        {/* Kartu Privasi dan Keamanan. */}
        {/* desc: Keterangan kartu privasi. */}
        <Card icon={Lock} title="Privasi & Keamanan"
          desc="Lihat data apa yang disimpan dan siapa yang menerimanya.">
          {/* Wadah tautan. */}
          <div className="mt-4 flex flex-wrap gap-2">
            {/* Tautan ke /terms. */}
            <Link to="/terms" className="inline-flex min-h-11 items-center gap-1.5 px-4 rounded-lg border-2 border-black/[8%] bg-black/[4%] text-sm hover:bg-black/[7%] transition">
              {/* Teks tautan ketentuan. */}
              Baca Ketentuan &amp; Privasi <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            {/* Tautan ke /privacy. */}
            <Link to="/privacy" className="inline-flex min-h-11 items-center gap-1.5 px-4 rounded-lg border-2 border-black/[8%] bg-black/[4%] text-sm hover:bg-black/[7%] transition">
              {/* Teks tautan kebijakan privasi. */}
              Kebijakan Privasi <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            {/* Tombol mati Ekspor data (belum tersedia). */}
            <SoonButton icon={Lock}>Ekspor data</SoonButton>
          </div>
        </Card>

      </div>
    </AppShell>
  );
}

/**
 * Card : pembungkus satu bagian pengaturan.
 *
 * Props:
 *   - id       : (opsional) id HTML untuk jangkar URL, misalnya "ekstensi" supaya /settings#ekstensi menggulir ke sini.
 *   - icon     : komponen ikon lucide (`icon: Icon` di-rename menjadi `Icon` karena komponen harus berhuruf besar).
 *   - title    : judul bagian (juga dipakai sebagai aria-label <section>).
 *   - desc     : kalimat penjelasan di bawah judul.
 *   - children : (opsional) isi panel di sisi kanan.
 * Mengembalikan: <section> dua kolom pada layar lebar (judul menempel/sticky di kiri, panel kaca di kanan) dan
 * satu kolom pada ponsel. Kelas `[&>*:first-child]:mt-0` (Tailwind arbitrary variant) membuang jarak atas
 * elemen anak pertama karena panel sudah punya bantalan sendiri. Panel hanya digambar bila ada children.
 * Efek samping: tidak ada. Komponen murni tampilan.
 * Kalau diubah: mengganti `lg:grid-cols-[16rem_...]` mengubah lebar kolom judul; menghapus `lg:sticky` membuat
 * judul ikut tergulir bersama panel.
 */
function Card({ id, icon: Icon, title, desc, children }: { id?: string; icon: typeof Lock; title: string; desc: string; children?: React.ReactNode }) {
  // Kembalikan satu kartu.
  return (
    // Bagian kartu; id untuk jangkar, aria-label dari judul.
    // id dipakai tautan #ekstensi untuk menggulir ke kartu.
    // aria-label: Nama bagian untuk pembaca layar.
    // className: Kelas tampilan.
    <section
      id={id}
      aria-label={title}
      className="scroll-mt-6 py-6 first:pt-0 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10 lg:py-8 xl:grid-cols-[18rem_minmax(0,1fr)]"
    >
      {/* Kolom kiri: ikon, judul, deskripsi. */}
      <div className="flex items-start gap-3 lg:sticky lg:top-6 lg:flex-col lg:self-start">
        {/* Kotak ikon. */}
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
          {/* Ikon kartu (komponen dari props). */}
          <Icon className="h-[18px] w-[18px]" />
        </div>
        {/* Teks kartu. */}
        <div className="min-w-0 flex-1">
          {/* Judul kartu. */}
          <h2 className="text-base font-semibold leading-snug sm:text-lg">{title}</h2>
          {/* Deskripsi kartu. */}
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">{desc}</p>
        </div>
      </div>
      {/* Isi kartu: jarak atas bawaan komponen anak dihapus karena panel sudah punya bantalan sendiri. */}
      {children && <div className="glass mt-4 rounded-2xl p-4 sm:p-5 lg:mt-0 lg:self-start [&>*:first-child]:mt-0">{children}</div>}
    </section>
  );
}

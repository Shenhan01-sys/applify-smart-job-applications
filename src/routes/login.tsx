/**
 * src/routes/login.tsx : halaman MASUK dan DAFTAR (URL: /login).
 *
 * PERAN FILE
 * Satu halaman yang memegang dua formulir sekaligus: "Masuk" (email + kata sandi) dan "Daftar" (buat akun baru),
 * ditambah dua tombol masuk lewat penyedia pihak ketiga (Google dan LinkedIn). Semua urusan akun diserahkan ke
 * Supabase Auth lewat objek `supabase.auth` (signUp, signInWithPassword, signInWithOAuth, resend). Halaman ini
 * TIDAK menyimpan atau meng-hash kata sandi sendiri: kata sandi dikirim lewat HTTPS ke Supabase, dan hash-nya
 * disimpan Supabase di tabel milik layanan Auth. Setelah berhasil masuk, halaman ini memutuskan ke mana pengguna
 * diantar (Profil untuk pengguna baru, atau tujuan semula, atau Dashboard).
 *
 * ROUTING BERBASIS FILE
 * Nama file `login.tsx` otomatis menjadi URL `/login`. Daftar rute dibuat plugin TanStackRouterVite ke
 * src/routeTree.gen.ts (bukan routes/web.php seperti di Laravel). Halaman ini menerima dua parameter query
 * opsional: `?mode=daftar` (langsung buka formulir daftar) dan `?redirect=/jobs` (tujuan setelah login).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari (tautan atau pengalihan ke "/login"):
 *   - src/routes/index.tsx (beranda): tombol "Masuk" dan "Daftar Gratis" (`?mode=daftar`).
 *   - src/components/WaitinglistPopup.tsx: tombol yang mengarah ke `/login?mode=daftar`.
 *   - Rute yang butuh login (jobs, dashboard, settings, skill-radar, green-career) memanggil `redirect({ to: "/login" })`
 *     di `beforeLoad` bila tidak ada sesi, dengan parameter `redirect` berisi alamat asal (helper `loginSearchWithRedirect`
 *     di src/lib/authRedirect.ts). Rute payment, subscription, dan blind-mode juga mengalihkan ke /login, tetapi
 *     tanpa parameter `redirect`.
 *   - src/routes/auth.callback.tsx dan src/routes/forgot-password.tsx: tombol "kembali ke halaman masuk".
 * Memanggil:
 *   - src/lib/supabase.ts (klien Supabase tunggal) untuk semua operasi akun.
 *   - src/contexts/AuthContext.tsx lewat hook `useAuth` (status sesi: `user`, `loading`).
 *   - src/services/profileService.ts `resolvePostLoginTarget` (menentukan Profil atau Dashboard; aturannya di
 *     src/lib/onboarding.ts).
 *   - src/lib/authErrors.ts, authMode.ts, authRedirect.ts, passwordPolicy.ts, inAppBrowser.ts (fungsi murni pembantu).
 *   - Tujuan akhir: /profile?welcome=1, alamat dari parameter `redirect`, atau /dashboard. Tautan sampingan:
 *     /forgot-password, /terms, /privacy. Jalur OAuth kembali lewat /auth/callback (src/routes/auth.callback.tsx).
 *
 * ALUR SESI SECARA RINGKAS
 *   1. Pengguna mengisi formulir lalu `supabase.auth.signInWithPassword` dipanggil.
 *   2. Klien Supabase menyimpan sesi (token JWT) di localStorage browser. Itu perilaku bawaan `createClient`
 *      (lihat komentar src/lib/supabase.ts).
 *   3. `AuthProvider` (src/contexts/AuthContext.tsx) mendengar peristiwa `onAuthStateChange`, lalu mengisi `user`.
 *   4. Efek `useEffect` di halaman ini melihat `user` terisi dan memanggil `goAfterLogin`, yang mengantar
 *      pengguna ke halaman tujuan. Pemanggilan langsung dari `handleSubmit` dan efek ini bisa terjadi hampir
 *      bersamaan, karena itu ada penjaga `routing` (useRef) agar navigasi hanya terjadi sekali.
 *   Jalur OAuth sama, tetapi browser pergi ke Google atau LinkedIn lebih dulu dan kembali ke /auth/callback.
 *
 * ANALOGI LARAVEL
 * Gabungan halaman login.blade.php + AuthenticatedSessionController (Breeze) + Socialite untuk Google/LinkedIn.
 * Parameter `redirect` setara `redirect()->intended()`. Verifikasi email setara `MustVerifyEmail`.
 * Bedanya: tidak ada server PHP; browser bicara langsung ke Supabase, dan pengguna disimpan di skema `auth`
 * milik Supabase, bukan di tabel `users` buatan sendiri.
 *
 * DAFTAR ISI
 *   - Route          : definisi rute /login + `validateSearch` (menyaring `mode` dan `redirect`).
 *   - GoogleIcon     : ikon SVG logo Google untuk tombol.
 *   - LinkedInIcon   : ikon SVG logo LinkedIn untuk tombol.
 *   - LoginPage      : komponen halaman. Di dalamnya:
 *       handleResendVerification : kirim ulang email verifikasi.
 *       goAfterLogin             : menentukan tujuan setelah masuk.
 *       handleSubmit             : kirim formulir (daftar atau masuk).
 *       handleGoogleAuth / handleLinkedInAuth : masuk lewat OAuth.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Di mana kata sandi disimpan dan di-hash?
 *   J: Bukan di kode ini. Supabase Auth yang menyimpan hash kata sandi di basis datanya. Frontend hanya memanggil
 *      `supabase.auth.signUp` atau `signInWithPassword`, lalu menerima sesi (JWT) bila cocok.
 *   T: Kenapa aturan kata sandi (8 karakter, huruf dan angka) hanya dicek saat daftar, tidak saat masuk?
 *   J: Pengguna lama masih punya sandi 6 karakter dan harus tetap bisa masuk (lihat komentar di
 *      src/lib/passwordPolicy.ts). Server Supabase tetap penentu akhir untuk sandi baru.
 *   T: Bagaimana mencegah "open redirect" lewat `?redirect=https://situs-jahat.com`?
 *   J: Nilai `redirect` disaring dua kali oleh `safeRedirectPath` (di `validateSearch` dan lagi di
 *      `navigateArgsForRedirect`). Hanya path internal yang diawali satu garis miring yang lolos; `//host`,
 *      `/\host`, dan alamat /login atau /auth ditolak.
 *   T: Apa yang terjadi bila baris `if (routing.current) return;` dihapus?
 *   J: Efek `useEffect` dan `handleSubmit` bisa sama-sama memanggil `goAfterLogin`, sehingga navigasi dan query profil
 *      berjalan dua kali. Hasil akhirnya biasanya tetap benar, tetapi ada kerja ganda dan kemungkinan kedipan halaman.
 *   T: Kenapa tombol Google menyimpan data ke sessionStorage sebelum pindah?
 *   J: Browser meninggalkan aplikasi lalu kembali ke /auth/callback sebagai pemuatan halaman baru, sehingga state
 *      React hilang. Mode (masuk atau daftar), penyedia, dan tujuan `redirect` dititipkan ke sessionStorage supaya
 *      halaman callback bisa memakainya.
 */

// createFileRoute = fungsi pembuat rute berbasis file (path-nya harus sama dengan nama file). Link = tautan
// internal tanpa memuat ulang halaman (seperti <a href> yang tidak refresh; mirip helper route() di Blade).
// useNavigate = hook yang mengembalikan fungsi untuk berpindah halaman lewat kode (mirip `return redirect()`
// di controller).
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
// Hook bawaan React. useState = variabel yang bila diubah membuat layar digambar ulang. useEffect = kode yang
// jalan SETELAH layar tergambar dan saat dependensinya berubah. useRef = kotak penyimpan nilai yang TIDAK
// memicu gambar ulang saat diubah.
import { useState, useEffect, useRef } from "react";
// Klien Supabase tunggal milik frontend (src/lib/supabase.ts). Dipakai di sini lewat `supabase.auth.*`.
import { supabase } from "@/lib/supabase";
// Hook akses status login dari AuthProvider (src/contexts/AuthContext.tsx): mengembalikan `user`, `session`,
// `loading`, dan `signOut`.
import { useAuth } from "@/contexts/AuthContext";
// Service profil (src/services/profileService.ts). Di sini hanya dipakai `resolvePostLoginTarget`, yang
// membaca ringkasan profil dari Supabase lalu menentukan tujuan setelah login.
import { profileService } from "@/services/profileService";
// describeAuthError = mengubah galat Supabase (bahasa Inggris, teknis) menjadi pesan Indonesia untuk pengguna.
// rememberAuthProvider = mencatat penyedia OAuth yang dipilih di sessionStorage (untuk halaman /auth/callback).
import { describeAuthError, rememberAuthProvider } from "@/lib/authErrors";
// rememberAuthMode = mencatat apakah pengguna sedang di tab "masuk" atau "daftar" sebelum pindah ke Google/LinkedIn.
import { rememberAuthMode } from "@/lib/authMode";
// detectInAppBrowser = mendeteksi peramban bawaan aplikasi (WhatsApp, Instagram, dll.) dari userAgent;
// inAppBrowserWarning = teks peringatannya. Google menolak OAuth dari peramban seperti itu.
import { detectInAppBrowser, inAppBrowserWarning } from "@/lib/inAppBrowser";
// lucide-react = pustaka ikon SVG berbentuk komponen React. Mail dan Lock = ikon kolom email dan sandi,
// Eye/EyeOff = tombol tampil/sembunyi sandi, Loader2 = ikon pemutar saat memuat.
import { Mail, Lock, Eye, EyeOff, Loader2 } from "lucide-react";
// Pembantu pengalihan pasca-login (src/lib/authRedirect.ts): safeRedirectPath = menyaring tujuan agar hanya path
// internal yang aman; navigateArgsForRedirect = mengubah path itu menjadi argumen `navigate`;
// rememberPostLoginRedirect / clearPostLoginRedirect = menyimpan atau menghapus tujuan di sessionStorage.
import { clearPostLoginRedirect, navigateArgsForRedirect, rememberPostLoginRedirect, safeRedirectPath } from "@/lib/authRedirect";
// Aturan kata sandi baru (minimal 8 karakter, ada huruf dan angka). PASSWORD_POLICY_HINT = teks petunjuk di bawah kolom,
// passwordPolicyError = mengembalikan pesan galat atau null bila sandi sudah memenuhi aturan.
import { PASSWORD_POLICY_HINT, passwordPolicyError } from "@/lib/passwordPolicy";

/**
 * Route : definisi rute `/login`.
 *
 * Opsi yang dipakai:
 *   - validateSearch : menyaring parameter query (`?mode=...&redirect=...`) sebelum halaman dirender. Mirip
 *                      `$request->validate()` di Laravel, tetapi untuk query string. Hasilnya bertipe
 *                      `{ mode?: "daftar"; redirect?: string }` dan dibaca halaman lewat `Route.useSearch()`.
 *   - component      : komponen halaman (`LoginPage`).
 *
 * Kalau diubah: bila `validateSearch` dihapus, parameter `redirect` tidak disaring dan celah open redirect terbuka;
 * `Route.useSearch()` pun kehilangan tipenya. String "/login" harus sama dengan nama file (generator routeTree
 * mencocokkannya).
 */
export const Route = createFileRoute("/login")({
  // `search` = objek mentah hasil urai query string (kuncinya string, nilainya tidak diketahui tipenya, makanya
  // bertipe Record<string, unknown>). Tipe setelah titik dua adalah tipe HASIL fungsi ini.
  // `?mode=daftar` membuka formulir daftar (tombol "Daftar Gratis" di beranda); `?redirect=` mempertahankan rute tujuan UAT yang aman.
  validateSearch: (search: Record<string, unknown>): { mode?: "daftar"; redirect?: string } => {
    // Saring `redirect`: bila bukan path internal yang aman, hasilnya undefined dan parameter dibuang.
    const redirect = safeRedirectPath(search.redirect);
    // Objek hasil: hanya kunci yang lolos saringan yang ikut dikembalikan ke router.
    return {
      // Spread bersyarat: `...(kondisi ? {a} : {})` menyalin properti `a` ke objek hanya bila kondisi benar,
      // jadi kunci yang tidak valid tidak muncul sama sekali (bukan muncul dengan nilai undefined).
      // `as const` mengunci "daftar" sebagai tipe literal "daftar", bukan string biasa.
      ...(search.mode === "daftar" ? { mode: "daftar" as const } : {}),
      // Sama seperti di atas: `redirect` hanya ikut bila `safeRedirectPath` menghasilkan path internal yang aman (bukan undefined).
      ...(redirect ? { redirect } : {}),
    };
  },
  // Komponen yang digambar untuk rute /login: fungsi LoginPage di bawah (mirip menunjuk view dari sebuah route Laravel).
  component: LoginPage,
});

/**
 * GoogleIcon : logo Google berwarna (empat potongan path SVG: biru, hijau, kuning, merah).
 *
 * Tanpa props dan tanpa state; hanya menggambar. `aria-hidden="true"` menyembunyikannya dari pembaca layar
 * karena teks tombolnya sudah menjelaskan. Warna hex mengikuti panduan merek Google.
 * Kalau diubah: hanya mengubah gambar ikon, tidak memengaruhi logika masuk.
 */
function GoogleIcon() {
  // Fungsi komponen mengembalikan JSX (HTML-di-dalam-JavaScript) yang akan digambar React.
  return (
    // Kanvas SVG 24x24 satuan, diperbesar jadi 20px lewat kelas Tailwind `h-5 w-5`; `aria-hidden` menyembunyikannya dari pembaca layar karena hanya dekorasi.
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      {/* Potongan biru logo Google (bentuk digambar oleh atribut `d`, warna resmi #4285F4). */}
      {/* d: Bentuk huruf G (data koordinat SVG), bagian biru. */}
      {/* fill: Warna biru Google. */}
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      {/* Potongan hijau logo Google (#34A853). */}
      {/* d: Bagian hijau. */}
      {/* fill: Warna hijau. */}
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      {/* Potongan kuning logo Google (#FBBC05). */}
      {/* d: Bagian kuning. */}
      {/* fill: Warna kuning. */}
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      {/* Potongan merah logo Google (#EA4335). */}
      {/* d: Bagian merah. */}
      {/* fill: Warna merah. */}
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

/**
 * LinkedInIcon : logo "in" LinkedIn berwarna biru (satu path SVG). Tanpa props dan tanpa state.
 * Kalau diubah: hanya mengubah gambar ikon.
 */
function LinkedInIcon() {
  // Mengembalikan JSX ikon LinkedIn.
  return (
    // Kanvas SVG yang sama dengan ikon Google: 24x24 satuan, ditampilkan 20px, disembunyikan dari pembaca layar.
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      {/* Satu jalur gambar berisi huruf "in" LinkedIn berwarna biru resmi #0A66C2. */}
      {/* d: Bentuk logo "in" (koordinat SVG). */}
      {/* fill: Warna biru LinkedIn. */}
      <path
        d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"
        fill="#0A66C2"
      />
    </svg>
  );
}

/**
 * LoginPage : komponen halaman /login. Memegang seluruh state formulir dan semua handler masuk/daftar.
 *
 * Props: tidak ada (komponen halaman rute; datanya dari `Route.useSearch()` dan `useAuth()`).
 * Nilai kembali: JSX. Ada dua keluaran: (a) pemuat "Memuat..." selama `authLoading` benar, (b) halaman penuh
 * berisi tab Masuk/Daftar, tombol Google dan LinkedIn, formulir email, dan tautan syarat.
 *
 * Langkah kerja:
 *   1. Baca `mode` dan `redirect` dari URL, baca status login dari `useAuth`.
 *   2. Siapkan state formulir dan penanda sibuk.
 *   3. Efek pertama menyinkronkan tab dengan `?mode=`. Efek kedua mengantar pengguna yang SUDAH login langsung
 *      ke tujuan (jadi membuka /login saat sudah masuk tidak menampilkan formulir terlalu lama).
 *   4. Pengguna mengirim formulir (`handleSubmit`) atau menekan tombol OAuth; hasilnya ditangani handler masing-masing.
 *
 * Efek samping: memanggil Supabase Auth (jaringan), menulis sessionStorage (lewat remember*), dan berpindah halaman.
 * Kalau diubah: urutan pengambilan keputusan tujuan ada di `goAfterLogin`; mengubahnya mengubah ke mana pengguna
 * baru diarahkan.
 */
function LoginPage() {
  // Fungsi untuk pindah halaman lewat kode: `navigate({ to: "/dashboard" })`.
  const navigate = useNavigate();
  // Destructuring + ganti nama: ambil `mode` apa adanya dan `redirect` disimpan sebagai `redirectTo`. Nilainya
  // sudah melewati `validateSearch` di atas. Tipenya otomatis `{ mode?: "daftar"; redirect?: string }`.
  const { mode, redirect: redirectTo } = Route.useSearch();
  // `user` = pengguna yang sedang login (null bila belum). `loading` (dinamai ulang `authLoading`) = benar selama
  // AuthProvider masih memeriksa sesi tersimpan saat aplikasi dibuka.
  const { user, loading: authLoading } = useAuth();
  // useState(nilaiAwal) mengembalikan pasangan [nilai, fungsiPengubah]. `isSignUp` benar = formulir Daftar, salah =
  // formulir Masuk. Nilai awalnya diambil dari `?mode=daftar`.
  const [isSignUp, setIsSignUp] = useState(mode === "daftar");
  // Isian formulir (komponen "terkontrol": nilai input selalu berasal dari state ini) dan penanda `showPassword`
  // untuk tombol mata (tampilkan sandi). `loading` = sedang mengirim formulir email.
  const [email, setEmail] = useState("");
  // Isian kata sandi (sama seperti email: komponen terkontrol).
  const [password, setPassword] = useState("");
  // `showPassword` benar = kolom sandi tampil sebagai teks biasa, salah = tersamar titik-titik.
  const [showPassword, setShowPassword] = useState(false);
  // `loading` benar = formulir email sedang dikirim ke Supabase (tombol kirim dinonaktifkan).
  const [loading, setLoading] = useState(false);
  // Penanda sibuk untuk tombol OAuth masing-masing, supaya tidak terklik dua kali dan untuk menampilkan pemutar.
  const [googleLoading, setGoogleLoading] = useState(false);
  // Lazy initializer: `useState(() => ...)` menjalankan fungsinya SEKALI saja saat render pertama (bukan di tiap
  // render). `typeof navigator === "undefined"` menjaga agar kode tidak error bila dijalankan di server tanpa
  // browser. Hasilnya nama aplikasi (misalnya "WhatsApp") atau null untuk browser biasa; tanpa fungsi pengubah
  // karena nilainya tidak perlu berubah.
  // Peramban bawaan WhatsApp/Instagram: Google menolak OAuth dari sana, jadi beri tahu sebelum tombol ditekan.
  const [inApp] = useState(() => (typeof navigator === "undefined" ? null : detectInAppBrowser(navigator.userAgent)));
  // Penanda sibuk tombol LinkedIn, terpisah dari tombol Google.
  const [linkedInLoading, setLinkedInLoading] = useState(false);
  // `error` = pesan galat merah di atas tombol kirim. `successMsg` = pesan hijau setelah daftar berhasil.
  // `resendBusy` dan `resendNote` = status tombol "Kirim ulang email verifikasi" dan catatan hasilnya.
  const [error, setError] = useState("");
  // Pesan sukses hijau setelah daftar berhasil; string kosong = tidak ditampilkan.
  const [successMsg, setSuccessMsg] = useState("");
  // `resendBusy` benar = permintaan kirim ulang email verifikasi sedang berjalan.
  const [resendBusy, setResendBusy] = useState(false);
  // Catatan hasil kirim ulang email verifikasi (misalnya "email baru sudah dikirim").
  const [resendNote, setResendNote] = useState("");
  // useRef menyimpan objek `{ current: ... }` yang bertahan antar render dan, berbeda dengan useState, mengubah
  // `current` TIDAK menggambar ulang layar. Cocok untuk bendera "sudah mulai berpindah halaman".
  // Mencegah dua navigasi sekaligus: efek "sudah masuk" dan hasil kirim formulir bisa terjadi hampir bersamaan.
  const routing = useRef(false);

  // useEffect(fungsi, [mode]): fungsi dijalankan setelah render pertama dan setiap kali `mode` (dari URL) berubah.
  // Efek ini menyamakan tab dan menghapus pesan lama.
  // Kalau array dependensi `[mode]` diubah jadi `[]`, tab tidak akan mengikuti URL saat pengguna menekan tautan
  // "Daftar Gratis" lagi di halaman yang sama; bila dihapus total, efek jalan di setiap render dan pesan galat
  // langsung terhapus saat muncul.
  // Tombol "Daftar Gratis" membawa ?mode=daftar. Bila pengguna sudah di halaman ini lalu menekan tautan itu lagi,
  // formulir ikut berganti.
  useEffect(() => {
    // Samakan tab dengan URL: formulir daftar hanya bila `?mode=daftar`, selain itu formulir masuk.
    setIsSignUp(mode === "daftar");
    // Hapus pesan galat lama agar tidak terbawa saat pengguna berpindah tab lewat URL.
    setError("");
    // Hapus pesan sukses lama.
    setSuccessMsg("");
    // Hapus catatan hasil kirim ulang lama.
    setResendNote("");
  // Dependensi [mode]: dijalankan saat pertama tampil dan tiap kali ?mode di URL berubah. Kalau array dikosongkan, pindah dari /login ke /login?mode=daftar tanpa muat ulang tidak mengganti formulir. Cara lain yang hasilnya sama: memberi key={mode} pada komponen agar state dibuat ulang.
  }, [mode]);

  /**
   * handleResendVerification : minta Supabase mengirim ULANG email verifikasi pendaftaran.
   *
   * Parameter: tidak ada (membaca state `email`). Nilai kembali: Promise<void>.
   * Langkah kerja:
   *   1. Keluar bila sedang sibuk atau email kosong (pencegah klik ganda dan permintaan sia-sia).
   *   2. Kosongkan catatan dan galat lama, tandai sibuk.
   *   3. Panggil `supabase.auth.resend({ type: "signup", ... })`.
   *   4. Sukses: tampilkan catatan hijau. Gagal: terjemahkan galat dengan `describeAuthError`.
   *   5. Apa pun hasilnya, lepaskan penanda sibuk (blok `finally`).
   * Efek samping: memanggil API Auth Supabase, yang mengirim email. Supabase membatasi laju kirim email, jadi
   * klik berulang bisa menghasilkan pesan "terlalu banyak percobaan" (lihat MSG_RATE di src/lib/authErrors.ts).
   * Kalau diubah: mengganti `type: "signup"` ke jenis lain mengirim email jenis lain; menghapus `emailRedirectTo`
   * membuat tautan verifikasi kembali ke alamat bawaan proyek Supabase, bukan ke /auth/callback.
   */
  const handleResendVerification = async () => {
    // Penjaga: `||` berhenti di kondisi pertama yang benar. `.trim()` membuang spasi di ujung email.
    if (resendBusy || !email.trim()) return;
    // Nyalakan penanda sibuk: tombol kirim ulang dinonaktifkan sampai `finally` mematikannya.
    setResendBusy(true);
    // Kosongkan catatan lama sebelum permintaan baru.
    setResendNote("");
    // Kosongkan galat lama sebelum permintaan baru.
    setError("");
    // Blok `try`: semua panggilan yang bisa gagal diletakkan di sini, kegagalannya ditangkap oleh `catch` di bawah.
    try {
      // `const { error: err } = ...` = destructuring dengan ganti nama (`error` menjadi `err`) agar tidak bentrok
      // dengan state `error` di komponen. supabase-js TIDAK melempar galat; ia mengembalikan `{ data, error }`.
      // Panggil API Supabase Auth untuk mengirim ulang email verifikasi; `await` menunggu respons server.
      const { error: err } = await supabase.auth.resend({
        // Jenis email yang dikirim ulang: konfirmasi pendaftaran (`signup`).
        type: "signup",
        // Alamat tujuan: email yang diketik pengguna, tanpa spasi di ujung.
        email: email.trim(),
        // `emailRedirectTo` = alamat yang dibuka saat pengguna mengeklik tautan di email: halaman /auth/callback di domain aplikasi ini.
        options: { emailRedirectTo: window.location.origin + "/auth/callback" },
      });
      // Karena supabase-js hanya mengembalikan galat, kita lempar sendiri agar ditangkap `catch` di bawah (satu
      // tempat penanganan galat untuk semua kasus).
      if (err) throw err;
      // Beri tahu pengguna (hijau) bahwa email baru sudah dikirim.
      setResendNote("Email verifikasi baru sudah dikirim. Cek inbox dan folder spam.");
    // Kirim ulang gagal (misalnya terlalu sering diminta): tampilkan alasannya, jangan diam.
    } catch (err: any) {
      // `err: any` = tipe bebas, karena yang dilempar bisa objek Supabase, Error biasa, atau objek buatan.
      setError(describeAuthError(err, "Belum bisa mengirim ulang email verifikasi. Tunggu sebentar lalu coba lagi."));
    // finally jalan baik berhasil maupun gagal, seperti di PHP.
    } finally {
      // `finally` selalu jalan, baik sukses maupun gagal.
      setResendBusy(false);
    }
  };

  /**
   * goAfterLogin : memutuskan ke mana pengguna diantar SETELAH berhasil masuk atau daftar.
   *
   * Parameter: `userId` = id pengguna Supabase yang baru masuk. Nilai kembali: Promise<void>.
   * Urutan keputusan:
   *   1. Penjaga `routing`: bila sudah ada navigasi berjalan, hentikan (hanya satu navigasi per kunjungan halaman).
   *   2. Hapus tujuan yang tersimpan di sessionStorage (sisa jalur OAuth) supaya tidak terpakai lagi.
   *   3. Tanya `profileService.resolvePostLoginTarget`. Aturannya (src/lib/onboarding.ts): bila nama, jabatan, atau
   *      skill kosong, atau pengalaman DAN pendidikan sama-sama kosong, tujuannya `/profile?welcome=1`.
   *      Bila ringkasan profil gagal dibaca, hasilnya `/dashboard` (pengguna tidak boleh terkunci).
   *   4. Pengguna baru ke /profile (parameter `redirect` sengaja diabaikan untuk mereka).
   *   5. Selain itu, bila ada `?redirect=` yang aman, ke sana; kalau tidak ada, ke /dashboard.
   * Efek samping: query ke Supabase (tabel profil dan terkait), navigasi, hapus sessionStorage.
   * Catatan: `routing.current` tidak pernah dikembalikan ke false, jadi setelah dipanggil sekali halaman ini tidak
   * akan menavigasi lagi sampai dimuat ulang.
   * Kalau diubah: menukar urutan langkah 4 dan 5 membuat tujuan semula lebih diprioritaskan daripada onboarding
   * profil; mengganti "/dashboard" mengubah halaman bawaan setelah login.
   */
  // Setelah masuk: profil kosong ke /profile dengan banner sambutan, selain itu ke /dashboard.
  const goAfterLogin = async (userId: string) => {
    // Penjaga anti-ganda: efek `useEffect` dan `handleSubmit` bisa memanggil fungsi ini hampir bersamaan.
    if (routing.current) return;
    // Naikkan bendera: dari titik ini navigasi dianggap sudah berjalan, panggilan kedua akan berhenti di penjaga di atas.
    routing.current = true;
    // Tujuan di sessionStorage hanya dipakai jalur OAuth (lewat /auth/callback); di sini sudah tidak perlu.
    clearPostLoginRedirect();
    // `await` = tunggu hasil query selesai dulu sebelum lanjut (fungsi harus `async`).
    const target = await profileService.resolvePostLoginTarget(userId);
    // Cabang profil kosong: `resolvePostLoginTarget` menyuruh ke /profile.
    if (target.to === "/profile") {
      // Pindah ke /profile dengan query `?welcome=1` agar halaman profil menampilkan banner sambutan.
      navigate({ to: "/profile", search: { welcome: 1 } });
      // `return` agar kode di bawah (tujuan redirect dan /dashboard) tidak ikut dijalankan.
      return;
    }
    // Ubah string aman seperti "/jobs?q=abc" menjadi `{ to: "/jobs", search: { q: "abc" } }`; null bila tidak
    // ada atau tidak aman. `as any` dipakai karena `to` berupa string biasa, bukan salah satu path yang dikenal
    // tipe router, sehingga pemeriksaan tipe ketat router dilewati.
    const navArgs = navigateArgsForRedirect(redirectTo);
    // `navArgs` null berarti tidak ada tujuan redirect yang valid; bila ada, pakai tujuan itu.
    if (navArgs) {
      // Pindah ke tujuan redirect yang tadi diminta (misalnya halaman yang dibuka sebelum diminta login).
      navigate(navArgs as any);
      // Selesai: jangan lanjut ke /dashboard.
      return;
    }
    // Tidak ada redirect khusus: tujuan bawaan setelah login adalah /dashboard.
    navigate({ to: "/dashboard" });
  };

  // Efek "sudah login": jalan setelah render pertama dan setiap `user` atau `authLoading` berubah. Bila `user` ada dan
  // AuthProvider sudah selesai memeriksa sesi, antar pengguna ke tujuan. Ini yang membuat pengguna yang SUDAH
  // login, lalu membuka /login, langsung dialihkan; juga yang bekerja setelah OAuth selesai dan sesi terbentuk.
  // `goAfterLogin` sengaja tidak dimasukkan ke array dependensi (fungsi itu dibuat ulang tiap render; memasukkannya
  // membuat efek jalan terus). Penjaga `routing` mencegah efek ini dan `handleSubmit` menavigasi dobel.
  // Kalau `authLoading` dihapus dari kondisi, efek bisa jalan sebelum status login pasti.
  useEffect(() => {
    // Jalankan hanya bila status login sudah pasti (`authLoading` salah) dan ada pengguna: antar ke tujuan pasca-login.
    if (user && !authLoading) goAfterLogin(user.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  // Dependensi [user, authLoading]: effect jalan ulang saat data sesi selesai dimuat atau pengguna berubah. Padanan Laravel: middleware guest (RedirectIfAuthenticated) yang mengalihkan pengguna yang sudah login.
  // Kalau diubah: array dikosongkan membuat pemeriksaan hanya sekali, saat sesi belum selesai dimuat, sehingga pengguna yang sudah login tetap melihat formulir.
  }, [user, authLoading]);

  /**
   * handleSubmit : menangani kirim formulir email (daftar atau masuk, tergantung `isSignUp`).
   *
   * Parameter: `e` = peristiwa submit dari form. Nilai kembali: Promise<void>.
   * Langkah kerja:
   *   1. `e.preventDefault()`: cegah browser mengirim form dan memuat ulang halaman (perilaku bawaan <form>).
   *   2. Bersihkan pesan lama. Khusus daftar: periksa aturan kata sandi di sisi klien; bila melanggar, berhenti.
   *   3. DAFTAR: `supabase.auth.signUp`. Tiga kemungkinan hasil:
   *        a. Email sudah terdaftar (Supabase mengembalikan pengguna tanpa `identities`): dilempar galat buatan
   *           bergaris `user_already_exists`.
   *        b. Sesi langsung ada (verifikasi email tidak diwajibkan di proyek): masuk dan `goAfterLogin`.
   *        c. Sesi belum ada (menunggu verifikasi): tampilkan pesan "buka email dan klik tautan verifikasi".
   *   4. MASUK: `supabase.auth.signInWithPassword`, lalu `goAfterLogin`.
   *   5. Galat apa pun diterjemahkan `describeAuthError` (pesan cadangan bergantung mode). `finally` mematikan `loading`.
   * Efek samping: memanggil Supabase Auth; pada daftar, Supabase mengirim email verifikasi; sesi disimpan di localStorage.
   * Kalau diubah: menghapus pemeriksaan `identities` membuat email yang sudah terdaftar tampak "berhasil daftar"
   * (pengguna menunggu email yang tidak pernah datang). Menghapus `preventDefault` membuat halaman refresh dan
   * isian hilang.
   */
  const handleSubmit = async (e: React.FormEvent) => {
    // Wajib di handler form: tanpa ini browser melakukan submit biasa (muat ulang halaman).
    e.preventDefault();
    // Hapus galat lama sebelum memproses kiriman baru.
    setError("");
    // Hapus pesan sukses lama.
    setSuccessMsg("");
    // Aturan kata sandi: `passwordPolicyError` mengembalikan teks galat atau null (null = lolos).
    // Aturan sandi baru hanya untuk daftar. Masuk dengan sandi lama (6 karakter) tidak boleh diblokir di klien.
    if (isSignUp) {
      // Periksa kata sandi terhadap aturan baru (panjang, huruf, angka).
      const policyError = passwordPolicyError(password);
      // Ada pelanggaran aturan.
      if (policyError) {
        // Tampilkan pesan pelanggarannya di kotak galat.
        setError(policyError);
        // Hentikan: jangan kirim apa pun ke Supabase.
        return;
      }
    }
    // Nyalakan penanda kirim: tombol dinonaktifkan dan muncul pemutar sampai `finally` mematikannya.
    setLoading(true);

    // Blok `try`: panggilan Supabase di bawah bisa gagal; semua kegagalan ditangkap oleh `catch` di bawah.
    try {
      // Cabang DAFTAR (`isSignUp` benar).
      if (isSignUp) {
        // `const { data, error } = await ...` mengambil dua properti hasil sekaligus (destructuring). Di blok ini
        // `error` menutupi (shadow) state `error` milik komponen; itu hanya berlaku di dalam blok `if`.
        // Padanan Laravel: `User::create([...])` ditambah `event(new Registered($user))` (kirim email verifikasi) seperti scaffolding Breeze. Contoh input: `{ email, password, options: { emailRedirectTo } }`; contoh output sukses: `data.user` berisi pengguna baru, `data.session` null bila verifikasi email diwajibkan. Kalau diubah: bila `emailRedirectTo` dihapus, tautan verifikasi memakai Site URL bawaan project Supabase; alamat yang tidak ada di daftar redirect yang diizinkan ditolak Supabase.
        const { data, error } = await supabase.auth.signUp({
          // `email,` adalah penulisan singkat dari `email: email` (nama properti sama dengan nama variabel).
          email,
          // Sandi yang diketik pengguna.
          password,
          // Opsi tambahan untuk pendaftaran.
          options: {
            // Tautan verifikasi kembali lewat /auth/callback supaya pengguna baru langsung diarahkan ke Profil.
            emailRedirectTo: window.location.origin + "/auth/callback",
          },
        });
        // supabase-js tidak melempar galat sendiri: bila ada `error`, lempar agar ditangkap `catch` di bawah.
        if (error) throw error;
        // Perilaku Supabase demi keamanan (mencegah orang menebak email mana yang sudah terdaftar): untuk email yang
        // sudah ada, signUp tidak gagal, tetapi mengembalikan `user` dengan daftar `identities` kosong. `Array.isArray`
        // memastikan itu benar-benar array sebelum membaca `.length`.
        // Yang dilempar adalah objek biasa (bukan `new Error`) berbentuk `{ code, message }` supaya cocok dengan
        // cabang `user_already_exists` di describeAuthError.
        // Supabase tidak melempar galat untuk email yang sudah terdaftar; ia mengembalikan akun tanpa identitas.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          // Lempar objek berbentuk galat Supabase (`code`, `message`) supaya `describeAuthError` mengenalinya sebagai "email sudah terdaftar".
          throw { code: "user_already_exists", message: "User already registered" };
        }
        // `data.session` ada bila proyek tidak mewajibkan verifikasi email: pengguna langsung masuk. `return` di
        // dalam `try` tetap menjalankan blok `finally` (loading dimatikan).
        if (data.session && data.user) {
          // Pengguna sudah punya sesi: arahkan ke tujuan pasca-login dan tunggu sampai selesai.
          await goAfterLogin(data.user.id);
          // Keluar dari fungsi; blok `finally` tetap jalan sehingga `loading` dimatikan.
          return;
        }
        // Verifikasi email diwajibkan: belum ada sesi. Tampilkan petunjuk dan tombol kirim ulang (lihat JSX).
        // Tampilkan petunjuk sukses; formulir berganti menjadi kotak sukses dengan tombol kirim ulang.
        setSuccessMsg("Akun berhasil dibuat. Buka email dari Applify (cek juga folder spam) dan klik tautan verifikasi, lalu kamu akan langsung masuk.");
      // Cabang else: mode Masuk.
      } else {
        // Mode MASUK. Tidak ada pengecekan aturan sandi di sini (lihat catatan di src/lib/passwordPolicy.ts).
        // Padanan Laravel: `Auth::attempt(['email' => $email, 'password' => $password])`. Contoh output sukses: `{ data: { user, session }, error: null }`; salah sandi: `data.user` null dan `error` berisi pesan galat Supabase (misalnya "Invalid login credentials"). Kalau diubah: bila `if (error) throw error` dihapus, kegagalan dianggap sukses dan `data.user.id` di bawahnya memicu error baru karena `data.user` null.
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        // Cek galat dari Supabase; bila ada, lempar ke `catch`.
        if (error) throw error;
        // Masuk berhasil: antar ke tujuan pasca-login (profil kosong ke /profile, selain itu /dashboard).
        await goAfterLogin(data.user.id);
        // Selesai; `finally` tetap mematikan `loading`.
        return;
      }
    // Semua galat dari signUp maupun signIn mendarat di sini (supabase mengembalikan error, lalu dilempar dengan throw).
    } catch (err: any) {
      // Pesan cadangan (dipakai bila galatnya tidak dikenali) berbeda untuk daftar dan masuk.
      setError(describeAuthError(err, isSignUp ? "Akun belum bisa dibuat. Periksa isian, lalu coba lagi." : "Belum bisa masuk. Periksa email dan kata sandi, lalu coba lagi."));
    // Matikan spinner apa pun hasilnya.
    } finally {
      // Selalu jalan: matikan penanda kirim agar tombol aktif lagi (pada kasus sukses masuk, halaman sudah berpindah).
      setLoading(false);
    }
  };

  /**
   * handleGoogleAuth : masuk atau daftar lewat akun Google (OAuth).
   *
   * Parameter: tidak ada. Nilai kembali: Promise<void>.
   * Langkah kerja:
   *   1. Nyalakan `googleLoading`, kosongkan galat.
   *   2. Titipkan tiga hal ke sessionStorage sebelum browser pergi: penyedia (`google`), mode (masuk/daftar), dan
   *      tujuan `redirect` yang aman. Penyebabnya: setelah dari Google, browser memuat /auth/callback sebagai halaman
   *      BARU, sehingga semua state React di sini hilang.
   *   3. `supabase.auth.signInWithOAuth`: Supabase membangun alamat otorisasi Google dan browser dialihkan ke sana.
   *      Opsi `queryParams` diteruskan ke Google: `access_type: "offline"` meminta refresh token, `prompt: "consent"`
   *      memaksa layar persetujuan selalu muncul.
   *   4. Sukses: tidak ada navigasi manual (browser sudah berpindah); tombol tetap berpemutar sampai halaman ditutup.
   *   5. Gagal (misalnya penyedia belum diaktifkan di Supabase): tampilkan pesan Indonesia dan matikan pemutar.
   * Efek samping: tulis sessionStorage, ganti halaman ke Google.
   * Catatan: alamat `redirectTo` harus diizinkan di pengaturan Supabase ("Redirect URLs"); bila tidak, Supabase tidak
   * mengarahkan kembali ke alamat yang diminta (aturan sisi Supabase, bukan kode ini). Kalau diubah: mengganti `redirectTo` ke path lain membuat pengguna tidak kembali ke /auth/callback.
   */
  const handleGoogleAuth = async () => {
    // Nyalakan penanda sibuk: tombol Google dinonaktifkan dan menampilkan pemutar.
    setGoogleLoading(true);
    // Hapus galat lama.
    setError("");
    // Catatan untuk halaman /auth/callback: penyedia mana yang dipakai (untuk pesan galat yang tepat), lalu mode tab:
    // bila OAuth gagal, tombol "kembali" di /auth/callback membuka tab yang sama.
    rememberAuthProvider("google");
    rememberAuthMode(isSignUp ? "daftar" : "masuk");
    // Catat tujuan `redirect` agar tidak hilang saat berpindah ke Google.
    rememberPostLoginRedirect(redirectTo);
    // Blok `try`: pemanggilan OAuth di bawah bisa gagal.
    try {
      // OAuth = standar "masuk lewat akun lain". Supabase yang mengurus pertukaran token dengan Google.
      const { error } = await supabase.auth.signInWithOAuth({
        // Penyedia OAuth: Google.
        provider: "google",
        // Opsi pemanggilan OAuth.
        options: {
          // Alamat tujuan setelah Google menyelesaikan login: /auth/callback di domain aplikasi ini.
          redirectTo: window.location.origin + '/auth/callback',
          // Parameter tambahan yang diteruskan ke Google.
          queryParams: {
            // `access_type: "offline"` meminta Google memberi refresh token agar sesi bisa diperbarui tanpa login ulang.
            access_type: "offline",
            // `prompt: "consent"` memaksa layar persetujuan Google selalu muncul.
            prompt: "consent",
          },
        },
      });
      // Supabase hanya mengembalikan galat; lempar agar masuk `catch` yang sama.
      if (error) throw error;
      // Browser akan pindah ke Google, tidak perlu navigasi di sini.
    } catch (err: any) {
      // Ubah galat teknis menjadi pesan Indonesia; argumen ketiga "google" memilih pesan khusus untuk Google.
      setError(describeAuthError(err, "Belum bisa masuk dengan Google. Coba lagi, atau pakai email dan kata sandi.", "google"));
      // Matikan penanda sibuk karena halaman tidak jadi pindah.
      setGoogleLoading(false);
    }
  };

  /**
   * handleLinkedInAuth : masuk atau daftar lewat LinkedIn (OIDC).
   *
   * Sama seperti `handleGoogleAuth`, dengan dua perbedaan: penyedia `linkedin_oidc` (OpenID Connect) dan tidak ada
   * `queryParams` tambahan. Komentar lama di bawah menegaskan batasannya: hanya nama, email, dan foto profil yang
   * diterima; riwayat kerja dan skill tidak ikut (pengguna mengimpornya lewat PDF di halaman Profil).
   * Kalau diubah: mengganti string provider ke nama yang tidak diaktifkan di Supabase menghasilkan galat
   * `provider_disabled` (lihat describeAuthError).
   */
  // LinkedIn lewat provider OpenID Connect Supabase (linkedin_oidc). Yang diterima hanya nama,
  // alamat email, dan foto profil; riwayat kerja dan skill tidak ikut.
  const handleLinkedInAuth = async () => {
    // Nyalakan penanda sibuk tombol LinkedIn.
    setLinkedInLoading(true);
    // Hapus galat lama.
    setError("");
    // Catat bahwa penyedia yang dipakai adalah LinkedIn (untuk pesan galat di /auth/callback).
    rememberAuthProvider("linkedin");
    rememberAuthMode(isSignUp ? "daftar" : "masuk");
    // Catat tujuan `redirect` agar tidak hilang saat pindah ke LinkedIn.
    rememberPostLoginRedirect(redirectTo);
    // Blok `try`: pemanggilan OAuth di bawah bisa gagal.
    try {
      // Panggil Supabase untuk memulai OAuth; `await` menunggu sampai URL tujuan siap.
      const { error } = await supabase.auth.signInWithOAuth({
        // Nama penyedia di Supabase untuk LinkedIn versi OpenID Connect.
        provider: "linkedin_oidc",
        // Opsi pemanggilan OAuth.
        options: {
          // Alamat tujuan setelah LinkedIn menyelesaikan login: /auth/callback.
          redirectTo: window.location.origin + '/auth/callback',
        },
      });
      // Bila Supabase mengembalikan galat, lempar ke `catch`.
      if (error) throw error;
      // Browser akan pindah ke LinkedIn, tidak perlu navigasi di sini.
    } catch (err: any) {
      // Ubah galat menjadi pesan Indonesia; argumen ketiga "linkedin" memilih pesan khusus LinkedIn.
      setError(describeAuthError(err, "Belum bisa masuk dengan LinkedIn. Coba lagi, atau pakai Google atau email.", "linkedin"));
      // Matikan penanda sibuk karena halaman tidak jadi pindah.
      setLinkedInLoading(false);
    }
  };

  // Selama AuthProvider masih memeriksa sesi tersimpan, tampilkan pemuat penuh layar. Tanpa penjaga ini halaman
  // formulir sempat berkedip, lalu hilang begitu sesi ditemukan dan pengguna dialihkan. (komentar asli di bawah)
  // Tampilkan pemuat selama status masuk ditentukan (mencegah halaman kosong)
  if (authLoading) {
    // Selama sesi diperiksa, kembalikan hanya pemuat penuh layar (formulir tidak digambar).
    return (
      // Layar tunggu selama sesi diperiksa, supaya formulir tidak berkedip untuk pengguna yang sudah login.
      <div className="app-ui min-h-screen grid-bg flex items-center justify-center" role="status" aria-live="polite">
        {/* Ikon pemutar (Loader2) berputar lewat kelas `animate-spin`. */}
        {/* Spinner. */}
        <Loader2 className="h-8 w-8 animate-spin text-[#0A5BE0]" aria-hidden="true" />
        {/* Teks "Memuat..." di samping pemutar. */}
        {/* Teks untuk pembaca layar dan mata. */}
        <span className="ml-3 text-muted-foreground">Memuat...</span>
      </div>
    );
  }

  // STRUKTUR TAMPILAN (JSX, tidak boleh dikomentari di dalam markup). Dari atas ke bawah:
  //   1. Kepala: logo "A", judul (berganti "Buat Akun" atau "Masuk ke Applify" menurut `isSignUp`), subjudul.
  //   2. Kartu kaca (`glass`):
  //      - Tab Masuk/Daftar (`role="tablist"`): tombol yang mengubah `isSignUp` dan membersihkan pesan.
  //      - Peringatan peramban bawaan aplikasi: hanya tampil bila `inApp` tidak null.
  //      - Tombol Google dan LinkedIn: dinonaktifkan selama masing-masing sibuk; teksnya mengikuti mode.
  //      - Garis pemisah "atau dengan email".
  //      - Formulir email: kolom email, kolom sandi (dengan tombol mata; tautan "Lupa kata sandi?" ke
  //        /forgot-password hanya di mode Masuk; petunjuk aturan sandi hanya di mode Daftar), kotak galat,
  //        lalu SALAH SATU dari: kotak sukses (pesan + tombol kirim ulang + "Ganti email") atau tombol kirim.
  //      - Daftar tiga langkah setelah daftar: hanya di mode Daftar.
  //      - Tombol ganti mode di bawah (teks "Sudah punya akun? Masuk" atau "Belum punya akun? Daftar").
  //   3. Catatan di bawah kartu: tautan ke /terms dan /privacy.
  // Pola JSX yang dipakai: `{kondisi && (<elemen/>)}` = tampilkan bila benar (seperti @if di Blade);
  // `{a ? x : y}` = pilih salah satu; `className={`...${...}`}` = kelas CSS yang berubah menurut state (Tailwind CSS).
  // `htmlFor` pada <label> = atribut `for` di HTML (nama berbeda karena `for` adalah kata kunci JavaScript).
  // `onChange={(e) => setEmail(e.target.value)}` = tiap ketikan memperbarui state, sehingga layar selalu sinkron.
  return (
    // Pembungkus halaman penuh layar: konten ditaruh di tengah dengan latar bergaris (`grid-bg`).
    // Wadah halaman, isi diletakkan di tengah.
    <div className="app-ui min-h-screen grid-bg flex items-center justify-center px-4 py-12 sm:py-20">
      {/* Kolom tengah selebar maksimal `max-w-md` (sekitar 448px). */}
      <div className="w-full max-w-md">
        {/* Bagian kepala: logo, judul, dan kalimat pengantar. */}
        <div className="text-center mb-8">
          {/* Kotak logo huruf "A" dengan gradien; dekorasi, jadi disembunyikan dari pembaca layar. */}
          <div className="inline-grid h-14 w-14 place-items-center rounded-2xl gradient-primary text-white font-bold text-xl mb-4" aria-hidden="true">A</div>
          {/* Judul halaman: berubah menurut tab aktif. */}
          <h1 className="text-2xl font-bold">{isSignUp ? "Buat Akun" : "Masuk ke Applify"}</h1>
          {/* Kalimat pengantar di bawah judul, juga berganti menurut tab. */}
          <p className="mt-2 text-sm text-muted-foreground">
            {/* Kalimat di bawah judul berganti menurut mode (daftar atau masuk). */}
            {isSignUp ? "Daftar gratis untuk mulai memakai asisten lamaran kerja berbasis AI" : "Masuk untuk melanjutkan"}
          </p>
        </div>

        {/* Kartu kaca yang menampung seluruh bentuk autentikasi. */}
        <div className="glass rounded-3xl p-6 sm:p-8">
          {/* Pemilih tab Masuk/Daftar: dua tombol sama lebar dalam grid 2 kolom. */}
          <div role="tablist" aria-label="Pilih mode autentikasi" className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl bg-black/[5%] p-1">
            {/* Tab "Masuk": mengaktifkan formulir masuk dan membersihkan pesan lama. */}
            {/* type: Bukan tombol kirim form. */}
            {/* role: Dibaca sebagai tab oleh pembaca layar. */}
            {/* aria-selected: Tab Masuk aktif bila isSignUp false. */}
            {/* onClick: Klik: pindah ke mode Masuk dan bersihkan semua pesan lama. */}
            {/* className: Warna mengikuti tab aktif. */}
            <button
              type="button"
              role="tab"
              aria-selected={!isSignUp}
              onClick={() => { setIsSignUp(false); setError(""); setSuccessMsg(""); setResendNote(""); }}
              className={`min-h-11 rounded-lg text-sm font-semibold transition ${!isSignUp ? "bg-white text-[#16150F] shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              {/* Label tab. */}
              Masuk
            </button>
            {/* Tab "Daftar": mengaktifkan formulir daftar dan membersihkan pesan lama. */}
            {/* type: Bukan tombol kirim form. */}
            {/* role: Peran tab. */}
            {/* aria-selected: Tab Daftar aktif bila isSignUp true. */}
            {/* onClick: Klik: pindah ke mode Daftar dan bersihkan pesan. Satu komponen dipakai untuk dua form; di Laravel biasanya dua halaman Blade (login dan register). */}
            {/* className: Warna mengikuti tab aktif. */}
            <button
              type="button"
              role="tab"
              aria-selected={isSignUp}
              onClick={() => { setIsSignUp(true); setError(""); setSuccessMsg(""); setResendNote(""); }}
              className={`min-h-11 rounded-lg text-sm font-semibold transition ${isSignUp ? "bg-white text-[#16150F] shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              {/* Label tab. */}
              Daftar
            </button>
          </div>

          {/* Peringatan peramban bawaan aplikasi (WhatsApp, Instagram, dll.): hanya tampil bila `inApp` tidak null. */}
          {inApp && (
            // Peringatan bila dibuka dari browser di dalam aplikasi (Instagram, TikTok, dan sejenisnya), karena Google menolak login di sana.
            <p role="alert" className="mb-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              {/* Teks peringatan dibuat oleh src/lib sesuai nama aplikasinya. */}
              {inAppBrowserWarning(inApp)}
            </p>
          )}

          {/* Google OAuth Button */}
          {/* type: Bukan submit form email. */}
          {/* onClick: Klik memulai login Google (OAuth). */}
          {/* disabled: Mati selagi proses agar tidak diklik dua kali. */}
          {/* className: Kelas tampilan. */}
          <button
            type="button"
            onClick={handleGoogleAuth}
            disabled={googleLoading}
            className="w-full min-h-12 rounded-xl border-2 border-black/[12%] bg-white text-[#16150F] font-semibold text-sm hover:bg-black/[3%] transition disabled:opacity-60 flex items-center justify-center gap-3"
          >
            {/* Saat sibuk tampilkan pemutar, selain itu ikon Google. */}
            {googleLoading ? (
              // Spinner saat proses.
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            // Bila tidak proses:
            ) : (
              // logo Google.
              <GoogleIcon />
            )}
            {/* Teks tombol berganti menurut tab aktif. */}
            {isSignUp ? "Daftar dengan Google" : "Masuk dengan Google"}
          </button>

          {/* Tombol LinkedIn: sama dengan tombol Google tetapi memanggil `handleLinkedInAuth`. */}
          {/* type: Bukan submit. */}
          {/* onClick: Klik memulai login LinkedIn. */}
          {/* disabled: Mati selagi proses. */}
          {/* className: Kelas tampilan. */}
          <button
            type="button"
            onClick={handleLinkedInAuth}
            disabled={linkedInLoading}
            className="mt-3 w-full min-h-12 rounded-xl border-2 border-black/[12%] bg-white text-[#16150F] font-semibold text-sm hover:bg-black/[3%] transition disabled:opacity-60 flex items-center justify-center gap-3"
          >
            {/* Saat sibuk tampilkan pemutar, selain itu ikon LinkedIn. */}
            {linkedInLoading ? (
              // Spinner saat proses.
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            // Bila tidak:
            ) : (
              // logo LinkedIn.
              <LinkedInIcon />
            )}
            {/* Teks tombol berganti menurut tab aktif. */}
            {isSignUp ? "Daftar dengan LinkedIn" : "Masuk dengan LinkedIn"}
          </button>
          {/* Catatan: LinkedIn hanya memberi identitas akun; riwayat kerja diimpor lewat PDF di halaman Profil. */}
          <p className="mt-2 text-center text-xs text-muted-foreground">
            {/* Penjelasan batas data yang diambil dari LinkedIn. */}
            LinkedIn hanya mengambil identitas akun; impor pengalaman &amp; skill dilakukan lewat PDF di halaman Profil.
          </p>

          {/* Garis pemisah bertuliskan "atau dengan email" di tengahnya. */}
          <div className="relative my-6">
            {/* Pembungkus garis pemisah. */}
            <div className="absolute inset-0 flex items-center">
              {/* Garis horizontal. */}
              <div className="w-full border-t border-black/[8%]" />
            </div>
            {/* Teks di atas garis. */}
            <div className="relative flex justify-center text-xs">
              {/* Label pemisah antara login sosial dan email. */}
              <span className="bg-white px-3 text-muted-foreground">atau dengan email</span>
            </div>
          </div>

          {/* Formulir email: `onSubmit` memanggil `handleSubmit`; jarak antar bagian 20px (`space-y-5`). */}
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Bagian kolom email. */}
            <div>
              {/* Label email; `htmlFor` menunjuk ke `id` input agar mengeklik label memfokuskan kolomnya. */}
              <label htmlFor="login-email" className="block text-sm font-medium mb-1.5">Email</label>
              {/* Pembungkus relatif supaya ikon bisa diletakkan secara absolut di dalam kolom. */}
              <div className="relative">
                {/* Ikon amplop di kiri kolom email. */}
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                {/* Kolom email: komponen terkontrol (nilai dari state, setiap ketikan memperbarui state). */}
                {/* id dipasangkan dengan htmlFor pada label. */}
                {/* name: Nama field, membantu pengelola sandi. */}
                {/* type: Jenis email: browser memeriksa bentuk alamatnya. */}
                {/* autoComplete: Browser boleh mengisi otomatis dengan email tersimpan. */}
                {/* inputMode: Ponsel menampilkan papan ketik email. */}
                {/* value: Isi kotak mengikuti state email (controlled input). */}
                {/* onChange: Tiap ketikan disimpan ke state. Padanan Laravel: di Blade nilainya baru sampai ke server saat submit ($request->input('email')); di React nilainya sudah ada di memori sejak diketik. Cara lain: input tanpa state lalu dibaca dengan new FormData(e.target) saat submit. Kalau diubah: tanpa onChange kotak tidak bisa diketik. */}
                {/* placeholder: Teks contoh. */}
                {/* required: Wajib diisi, diperiksa browser sebelum onSubmit jalan. */}
                {/* className: Kelas tampilan. */}
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  required
                  className="w-full h-12 pl-10 pr-4 rounded-xl border-2 border-border bg-background text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
                />
              </div>
            </div>

            {/* Bagian kolom kata sandi. */}
            <div>
              {/* Baris label dan tautan "Lupa kata sandi?" (rata kiri dan kanan). */}
              <div className="flex items-center justify-between mb-1.5">
                {/* Label kata sandi. */}
                <label htmlFor="login-password" className="block text-sm font-medium">Kata sandi</label>
                {/* Tautan lupa kata sandi hanya di mode Masuk. */}
                {!isSignUp && (
                  // Tautan ke halaman lupa kata sandi, hanya pada mode Masuk.
                  <Link to="/forgot-password" className="text-sm text-primary hover:underline">Lupa kata sandi?</Link>
                )}
              </div>
              {/* Pembungkus relatif untuk ikon gembok dan tombol mata. */}
              <div className="relative">
                {/* Ikon gembok di kiri kolom sandi. */}
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                {/* Kolom sandi: `type` bergantian "text"/"password" menurut `showPassword`; `autoComplete` memberi tahu pengelola sandi peramban apakah ini sandi baru atau lama. */}
                {/* id untuk label. */}
                {/* name: Nama field. */}
                {/* type: Jenis berganti text atau password sesuai tombol mata. */}
                {/* autoComplete: Memberi tahu pengelola sandi apakah ini sandi baru atau sandi lama. */}
                {/* value: Isi mengikuti state password. */}
                {/* onChange: Simpan ketikan ke state. */}
                {/* placeholder: Teks contoh sesuai mode. */}
                {/* required: Wajib diisi. */}
                {/* aria-describedby: Menghubungkan petunjuk aturan sandi untuk pembaca layar. */}
                {/* className: Kelas tampilan. */}
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={isSignUp ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSignUp ? "Minimal 8 karakter" : "Masukkan kata sandi"}
                  required
                  aria-describedby={isSignUp ? "login-password-hint" : undefined}
                  className="w-full h-12 pl-10 pr-12 rounded-xl border-2 border-border bg-background text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
                />
                {/* Tombol mata: membalik `showPassword`. */}
                {/* type: Bukan submit. */}
                {/* onClick: Membalik nilai showPassword (true menjadi false dan sebaliknya). */}
                {/* aria-label: Nama tombol untuk pembaca layar. */}
                {/* aria-pressed: Status tombol hidup atau mati. */}
                {/* className: Kelas tampilan. */}
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  aria-pressed={showPassword}
                  className="absolute right-0 top-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center text-muted-foreground hover:text-foreground"
                >
                  {/* Ikon mata tercoret saat sandi tampil, ikon mata biasa saat tersamar. */}
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
              {/* Petunjuk aturan sandi hanya di mode Daftar; `id`-nya ditunjuk `aria-describedby` pada input. */}
              {isSignUp && (
                // Aturan sandi ditampilkan hanya saat mendaftar; teksnya dari src/lib bersama fungsi pemeriksanya.
                <p id="login-password-hint" className="mt-1.5 text-xs text-muted-foreground">{PASSWORD_POLICY_HINT}</p>
              )}
            </div>

            {/* Kotak galat merah: hanya tampil bila `error` tidak kosong. */}
            {error && (
              // Kotak galat berwarna merah.
              <div role="alert" className="rounded-xl bg-destructive/10 border-2 border-destructive/20 p-3 text-sm text-destructive">
                {/* Pesan dari state error. Padanan Blade: @error ... @enderror. */}
                {error}
              </div>
            )}
            {/* Kotak sukses bila `successMsg` terisi, selain itu tombol kirim formulir. */}
            {successMsg ? (
              // Kotak sukses hijau (role="status" agar pembaca layar mengumumkannya).
              <div role="status" className="rounded-xl bg-teal/10 border-2 border-teal/20 p-4 text-sm text-[#16150F] space-y-3">
                {/* Isi pesan sukses. */}
                <p>{successMsg}</p>
                {/* Catatan hasil kirim ulang: hanya tampil bila terisi. */}
                {resendNote && <p className="text-xs font-medium text-[#1C9656]">{resendNote}</p>}
                {/* Baris dua tombol aksi. */}
                <div className="flex flex-wrap gap-2">
                  {/* Tombol kirim ulang email verifikasi. */}
                  {/* type: Bukan submit. */}
                  {/* onClick: Minta Supabase mengirim ulang email verifikasi. */}
                  {/* disabled: Mati selagi mengirim. */}
                  {/* className: Kelas tampilan. */}
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={resendBusy}
                    className="min-h-11 px-4 rounded-xl bg-[#0A5BE0] text-white text-xs font-semibold hover:opacity-90 transition disabled:opacity-60 inline-flex items-center gap-1.5"
                  >
                    {/* Pemutar kecil saat permintaan kirim ulang berjalan. */}
                    {resendBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    {/* Label tombol. */}
                    Kirim ulang email verifikasi
                  </button>
                  {/* Tombol "Ganti email": menghapus pesan agar pengguna kembali ke formulir. */}
                  {/* type: Bukan submit. */}
                  {/* onClick: Bersihkan pesan sukses sehingga tombol Daftar muncul lagi. */}
                  {/* className: Kelas tampilan. */}
                  <button
                    type="button"
                    onClick={() => { setSuccessMsg(""); setResendNote(""); setError(""); }}
                    className="min-h-11 px-4 rounded-xl border-2 border-border bg-white text-xs font-semibold hover:bg-black/[3%] transition"
                  >
                    {/* Label tombol. */}
                    Ganti email
                  </button>
                </div>
              </div>
            // Bila belum ada pesan sukses: tampilkan tombol kirim formulir.
            ) : (
              // Tombol kirim formulir (`type="submit"` memicu `onSubmit` di <form>); dinonaktifkan selama `loading`.
              // type submit: menekan tombol atau Enter menjalankan handleSubmit lewat onSubmit pada form.
              // disabled: Mati selagi menunggu jawaban Supabase.
              // className: Kelas tampilan.
              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-12 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {/* Pemutar kecil bila formulir sedang dikirim. */}
                {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {/* Teks tombol berganti menurut tab aktif. */}
                {isSignUp ? "Daftar Sekarang" : "Masuk"}
              </button>
            )}
          </form>

          {/* Daftar tiga langkah setelah daftar: hanya di mode Daftar. */}
          {isSignUp && (
            // Kotak abu-abu pembungkus daftar langkah.
            <div className="mt-6 rounded-xl bg-black/[3%] p-4 text-sm text-[#16150F]">
              {/* Judul daftar langkah sesudah daftar. */}
              <p className="font-semibold">Setelah daftar, kamu akan:</p>
              {/* Daftar bernomor (<ol>) berisi tiga langkah. */}
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-muted-foreground">
                {/* Langkah 1. */}
                <li>Unggah CV atau isi profil singkatmu.</li>
                {/* Langkah 2. */}
                <li>Cari lowongan, lalu buat draf lamaran dengan AI.</li>
                {/* Langkah 3: menegaskan persetujuan manusia. */}
                <li>Periksa draf di halaman Persetujuan. Tidak ada lamaran yang dikirim sebelum kamu menyetujuinya.</li>
              </ol>
            </div>
          )}

          {/* Pembungkus tombol ganti mode di bawah formulir. */}
          <div className="mt-6 text-center">
            {/* Tombol teks yang membalik `isSignUp` (Masuk <-> Daftar) dan membersihkan pesan lama. */}
            {/* type: Bukan submit. */}
            {/* onClick: Membalik mode daftar atau masuk dan membersihkan pesan. */}
            {/* className: Kelas tampilan. */}
            <button
              type="button"
              onClick={() => { setIsSignUp(!isSignUp); setError(""); setSuccessMsg(""); setResendNote(""); }}
              className="min-h-11 px-3 text-sm text-primary hover:underline"
            >
              {/* Teks tautan sesuai mode. */}
              {isSignUp ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}
            </button>
          </div>
        </div>

        {/* Catatan di bawah kartu: persetujuan Ketentuan Layanan dan Kebijakan Privasi. */}
        <p className="mt-6 text-center text-xs text-muted-foreground">
          {/* Kalimat persetujuan. */}
          Dengan masuk atau mendaftar, kamu menyetujui{" "}
          {/* Tautan ketentuan layanan. */}
          <Link to="/terms" className="underline hover:text-foreground">Ketentuan Layanan</Link>{" "}
          {/* Tautan kebijakan privasi. */}
          dan <Link to="/privacy" className="underline hover:text-foreground">Kebijakan Privasi</Link> Applify.
        </p>
      </div>
    </div>
  );
}

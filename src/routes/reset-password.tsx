/**
 * src/routes/reset-password.tsx : halaman MEMBUAT KATA SANDI BARU setelah tautan pemulihan (URL: /reset-password).
 *
 * PERAN FILE
 * Halaman tujuan tautan di email "lupa kata sandi" (diminta lewat /forgot-password). Halaman memeriksa dulu apakah
 * pengguna benar-benar datang dari tautan pemulihan Supabase. Bila ya, ia menampilkan formulir kata sandi baru
 * (dua kolom: sandi dan ulangi sandi); bila tidak, ia menampilkan pesan "tautan pemulihan tidak berlaku" dan tombol
 * minta tautan baru. Setelah sandi tersimpan, pengguna dibawa ke /dashboard.
 *
 * ROUTING BERBASIS FILE
 * Nama file `reset-password.tsx` menjadi URL `/reset-password`. Rute ini TIDAK punya `beforeLoad` (siapa pun boleh
 * membukanya); penjagaan dilakukan di dalam komponen lewat tiga keadaan `checking`, `ready`, `invalid`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: email dari Supabase (alamat `redirectTo` yang ditentukan di src/routes/forgot-password.tsx). Tidak
 * ada tautan internal lain ke halaman ini.
 * Memanggil:
 *   - src/lib/resetPasswordGuard.ts `hasRecoveryUrlParams` (apakah URL memuat penanda pemulihan).
 *   - src/lib/passwordPolicy.ts (aturan sandi baru: minimal 8 karakter, ada huruf dan angka).
 *   - src/lib/authErrors.ts `describeAuthError` (pesan galat Indonesia).
 *   - `supabase.auth.onAuthStateChange`, `getSession`, dan `updateUser` (src/lib/supabase.ts).
 *   - Tujuan akhir /dashboard (src/routes/dashboard.tsx), atau /forgot-password bila tautan tidak berlaku.
 *
 * ANALOGI LARAVEL
 * Mirip `NewPasswordController` (rute `/reset-password/{token}`) pada Breeze: formulir sandi baru yang hanya berlaku
 * bila token benar. Bedanya, token diperiksa Supabase (bukan tabel `password_resets`), dan di sisi klien Supabase
 * membuat "sesi pemulihan" sehingga `updateUser({ password })` boleh dipanggil.
 *
 * DAFTAR ISI
 *   - Route              : definisi rute /reset-password.
 *   - ResetPasswordPage  : komponen halaman. Di dalamnya:
 *       useEffect    : menentukan keadaan `checking` -> `ready` atau `invalid`.
 *       handleSubmit : validasi sandi, lalu `updateUser`.
 *       inputClass   : string kelas CSS bersama untuk kedua kolom sandi.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apakah orang yang sudah login boleh membuka /reset-password lalu mengganti sandi tanpa tautan email?
 *   J: Tidak lewat halaman ini. Formulir hanya tampil (`ready`) bila URL memuat penanda pemulihan (type=recovery,
 *      token_hash, atau code) atau Supabase mengirim peristiwa PASSWORD_RECOVERY. Jika tidak, setelah 1,2 detik
 *      halaman menjadi `invalid`.
 *   T: Mengapa menunggu 1,2 detik sebelum memutuskan?
 *   J: Supabase memproses token di alamat secara asinkron; peristiwa PASSWORD_RECOVERY datang beberapa saat setelah
 *      halaman dimuat. Angka 1200 ms adalah jeda yang dipilih penulis kode; alasan pastinya tidak tercatat, kemungkinan
 *      hasil coba-coba.
 *   T: Siapa yang sebenarnya memverifikasi token pemulihan?
 *   J: Supabase Auth di sisi server. Kode klien ini hanya memeriksa bentuk URL dan peristiwa. Tanpa sesi pemulihan
 *      yang sah, `updateUser({ password })` ditolak server.
 *   T: Kenapa dua kolom sandi?
 *   J: Mencegah salah ketik: `password !== confirm` ditolak sebelum memanggil server.
 */

// createFileRoute = pembuat rute berbasis file. Link = tautan internal tanpa muat ulang. useNavigate = hook untuk
// berpindah halaman lewat kode (padanan `redirect()` di controller Laravel).
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
// useEffect = kode yang jalan setelah layar tergambar dan saat dependensinya berubah. useState = variabel yang bila
// diubah membuat layar digambar ulang.
import { useEffect, useState } from "react";
// Klien Supabase tunggal (src/lib/supabase.ts).
import { supabase } from "@/lib/supabase";
// Menerjemahkan galat Supabase menjadi pesan Indonesia yang ramah.
import { describeAuthError } from "@/lib/authErrors";
// Fungsi murni: benar bila URL memuat penanda pemulihan kata sandi (lihat src/lib/resetPasswordGuard.ts).
import { hasRecoveryUrlParams } from "@/lib/resetPasswordGuard";
// Aturan sandi baru: PASSWORD_POLICY_HINT = teks petunjuk; passwordPolicyError = pesan galat atau null bila sandi sah.
import { PASSWORD_POLICY_HINT, passwordPolicyError } from "@/lib/passwordPolicy";
// lucide-react = pustaka ikon SVG berbentuk komponen React. Lock = gembok, Eye/EyeOff = tampil/sembunyi sandi, Loader2 = pemutar.
import { Lock, Eye, EyeOff, Loader2 } from "lucide-react";

/**
 * Route : definisi rute `/reset-password`.
 *
 * Opsi: `head` (judul tab berbunyi Kata Sandi Baru diikuti nama Applify; catatan: tidak ditemukan `<HeadContent />` atau `document.title` di
 * src yang memakai opsi ini, jadi kemungkinan belum berpengaruh pada judul tab; dugaan dari pencarian kode, belum
 * diuji) dan `component`. Tidak ada `validateSearch` karena parameter URL dibaca langsung di efek.
 * Kalau diubah: string "/reset-password" harus sama dengan nama file dan dengan `redirectTo` di forgot-password.tsx.
 */
export const Route = createFileRoute("/reset-password")({
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Kata Sandi Baru — Applify" }] }),
  // Komponen yang digambar untuk rute /reset-password (halaman publik; pengguna datang dari tautan email pemulihan).
  component: ResetPasswordPage,
});

/**
 * ResetPasswordPage : komponen halaman sandi baru.
 *
 * Props: tidak ada. Nilai kembali: JSX berisi salah satu dari empat tampilan menurut state:
 *   - `state === "checking"` : pemutar "Memeriksa tautan pemulihan...".
 *   - `state === "invalid"`  : pesan galat merah dan tombol "Minta tautan baru" (ke /forgot-password).
 *   - `state === "ready"` dan belum `done` : formulir dua kolom sandi.
 *   - `done` benar           : pesan sukses dan tombol "Buka Dashboard sekarang".
 *
 * Efek samping: mendengarkan peristiwa Auth Supabase, mengubah sandi di Supabase, dan berpindah halaman.
 * Kalau diubah: mengubah nilai awal `state` dari "checking" menjadi "ready" membuat formulir sempat tampil tanpa
 * pemeriksaan tautan.
 */
function ResetPasswordPage() {
  // Fungsi pindah halaman lewat kode.
  const navigate = useNavigate();
  // useState dengan generic `<"checking" | "ready" | "invalid">`: TypeScript hanya mengizinkan tiga nilai itu
  // (mirip enum). Nilai awal "checking". Komentar asli di bawah menjelaskan artinya.
  // 'checking' = menunggu Supabase membaca tautan pemulihan; 'ready' = ada sesi pemulihan; 'invalid' = tautan tidak berlaku
  const [state, setState] = useState<"checking" | "ready" | "invalid">("checking");
  // Isian formulir (komponen terkontrol), tombol mata untuk dua kolom (`showPassword`, `showConfirm`), `loading`
  // (sedang kirim), `error` (pesan merah), dan `done` (sandi sudah tersimpan).
  const [password, setPassword] = useState("");
  // Isian ulangi sandi (harus sama dengan sandi baru).
  const [confirm, setConfirm] = useState("");
  // Tombol mata kolom sandi baru: true = sandi tampil sebagai teks.
  const [showPassword, setShowPassword] = useState(false);
  // Tombol mata kolom ulangi sandi.
  const [showConfirm, setShowConfirm] = useState(false);
  // `loading` benar = sandi baru sedang dikirim ke Supabase.
  const [loading, setLoading] = useState(false);
  // Pesan galat merah di atas tombol kirim.
  const [error, setError] = useState("");
  // `done` benar = sandi sudah tersimpan (tampilan berganti ke pesan sukses).
  const [done, setDone] = useState(false);

  /**
   * Efek pemeriksaan tautan pemulihan (jalan SEKALI setelah halaman tampil, karena array dependensi `[]` kosong).
   *
   * Langkah kerja:
   *   1. `urlHasRecovery`: apakah URL memuat penanda pemulihan (`hasRecoveryUrlParams`). `typeof window !== "undefined"`
   *      menjaga agar kode aman bila dijalankan tanpa browser.
   *   2. `recoveryConfirmed`: bendera lokal (variabel biasa di dalam efek, bukan state, karena perubahannya tidak perlu
   *      menggambar ulang layar). Awalnya sama dengan `urlHasRecovery`.
   *   3. Berlangganan peristiwa Auth Supabase. Peristiwa `PASSWORD_RECOVERY` = Supabase sudah memverifikasi tautan:
   *      bendera dinyalakan dan state menjadi "ready". Cabang kedua: bila URL punya penanda dan sesi ada, "ready" juga.
   *   4. Pewaktu 1200 ms (`setTimeout`): bila belum ada konfirmasi pemulihan, state menjadi "invalid". Bila ada,
   *      tanya `getSession()`: sesi ada = "ready", tidak ada = "invalid".
   *   5. Pembersih (fungsi yang dikembalikan): lepas langganan dan batalkan pewaktu saat halaman ditinggalkan.
   *
   * Kalau diubah: menghapus `clearTimeout` atau `unsubscribe` meninggalkan pewaktu atau pendengar yang tetap jalan setelah
   * halaman ditutup; mengganti `[]` dengan variabel membuat langganan dibuat ulang tiap berubah; memperbesar 1200
   * memberi koneksi lambat lebih banyak waktu, tetapi pengguna yang tautannya salah menunggu lebih lama.
   */
  /**
   * Konsep: tautan pemulihan di email membawa token di alamat (query atau hash). Supabase membacanya otomatis dan menembakkan peristiwa `PASSWORD_RECOVERY`; halaman ini menunggu peristiwa itu sebelum membuka formulir.
   * Contoh alamat: `/reset-password#access_token=...&type=recovery`; tautan yang sudah dipakai atau kedaluwarsa tidak memicu peristiwa sehingga status menjadi "invalid".
   * Kalau diubah: array dependensi `[]` diganti `[state]` membuat langganan dipasang ulang tiap status berubah; bila pembersih dihapus, langganan dan timer tetap hidup setelah halaman ditinggalkan.
   */
  useEffect(() => {
    // `a && b` pada dua baris: bernilai true hanya bila `window` ada DAN URL punya penanda pemulihan.
    // Apakah alamat memuat penanda pemulihan (cek dilakukan fungsi murni `hasRecoveryUrlParams`).
    const urlHasRecovery =
      // window hanya ada di browser; diperiksa dulu agar aman.
      typeof window !== "undefined" &&
      // Periksa apakah alamat membawa parameter pemulihan dari email (di bagian query atau sesudah tanda #).
      hasRecoveryUrlParams({ search: window.location.search, hash: window.location.hash });
    // Penanda: pemulihan sudah terkonfirmasi (dari alamat atau dari peristiwa Supabase).
    let recoveryConfirmed = urlHasRecovery;
    // `onAuthStateChange(callback)` mengembalikan `{ data: { subscription } }`; destructuring bersarang mengambil
    // `subscription` langsung. Callback dipanggil tiap kali status Auth berubah (SIGNED_IN, PASSWORD_RECOVERY, dll.).
    // Pasang pendengar perubahan status Auth; `subscription` dipakai untuk berhenti mendengarkan nanti.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Peristiwa pemulihan dari Supabase: sesi sementara untuk ganti sandi sudah siap.
      if (event === "PASSWORD_RECOVERY") {
        // Tandai pemulihan terkonfirmasi.
        recoveryConfirmed = true;
        // Buka formulir.
        setState("ready");
      // Alamatnya dari tautan pemulihan dan sesi sudah terbentuk: formulir boleh dibuka.
      } else if (urlHasRecovery && session) {
        // Buka formulir.
        setState("ready");
      }
    });
    // setTimeout(fungsi, 1200): jalankan sekali setelah 1,2 detik. Fungsinya `async` karena memanggil `getSession()`.
    // Pewaktu 1,2 detik: memberi Supabase waktu memproses token di alamat sebelum diputuskan tautan tidak valid.
    const timer = setTimeout(async () => {
      // Tidak ada konfirmasi pemulihan sama sekali.
      if (!recoveryConfirmed) {
        // Tampilkan keadaan tautan tidak valid.
        setState("invalid");
        // Berhenti.
        return;
      }
      // Baca sesi tersimpan.
      const { data: { session } } = await supabase.auth.getSession();
      // Ada sesi: formulir dibuka; tidak ada: tautan tidak valid.
      setState(session ? "ready" : "invalid");
    // Beri Supabase waktu 1,2 detik memproses tautan; bila tetap tidak ada sesi, tautan dianggap tidak berlaku.
    }, 1200);
    // Pembersih efek: dijalankan React saat komponen dibongkar.
    return () => {
      // Berhenti mendengarkan perubahan status Auth.
      subscription.unsubscribe();
      // Batalkan pewaktu yang belum jalan.
      clearTimeout(timer);
    };
  // Dependensi [] = pemeriksaan hanya sekali saat halaman dibuka; pembersih di atas membatalkan pewaktu dan pendengar. Di Laravel setara memeriksa token reset di controller sebelum menampilkan form.
  }, []);

  /**
   * handleSubmit : validasi sandi baru lalu simpan ke Supabase.
   *
   * Parameter: `e` = peristiwa submit form. Nilai kembali: Promise<void> (atau undefined pada penolakan awal).
   * Langkah kerja:
   *   1. `e.preventDefault()` agar halaman tidak dimuat ulang.
   *   2. Cek aturan sandi (`passwordPolicyError`) dan kecocokan dengan kolom ulangan; bila gagal, tampilkan pesan dan
   *      berhenti. Pola `return setError(...)` = jalankan `setError` lalu keluar dari fungsi.
   *   3. `supabase.auth.updateUser({ password })` mengubah sandi pengguna yang sedang berada di sesi pemulihan.
   *   4. Sukses: `done = true`, lalu setelah 1,8 detik berpindah ke /dashboard. Gagal: pesan Indonesia, `loading` mati.
   * Efek samping: mengubah kata sandi di Supabase Auth. Pewaktu 1800 ms tidak dibatalkan bila halaman ditinggalkan lebih dulu.
   * Kalau diubah: menghapus pemeriksaan `password !== confirm` membuat salah ketik langsung tersimpan; mengubah
   * "/dashboard" mengubah tujuan setelah sukses.
   */
  const handleSubmit = async (e: React.FormEvent) => {
    // Cegah submit bawaan form.
    // Mencegah pengiriman form bawaan peramban (yang memuat ulang halaman).
    e.preventDefault();
    // Hapus galat lama.
    setError("");
    // Periksa aturan sandi baru (panjang, huruf, angka).
    const policyError = passwordPolicyError(password);
    // Melanggar aturan: tampilkan pesan lalu berhenti (`return setError(...)` mengembalikan undefined).
    if (policyError) return setError(policyError);
    // Kedua isian harus sama; bila beda tampilkan pesan lalu berhenti.
    if (password !== confirm) return setError("Kedua isian kata sandi belum sama. Ketik ulang dengan teliti.");
    // Nyalakan penanda kirim.
    setLoading(true);
    // Blok `try`: pemanggilan Supabase Auth bisa gagal.
    try {
      // `{ error }` = destructuring hasil. `updateUser` bekerja pada pengguna dari sesi aktif; server menolak bila
      // sesi pemulihan tidak sah. supabase-js mengembalikan galat, bukan melemparnya.
      /**
       * Ganti sandi pengguna pada sesi pemulihan lewat Supabase Auth; hasilnya `{ data, error }` (galat tidak dilempar).
       * Contoh: `updateUser({ password: "SandiBaru123" })` sukses menghasilkan `error: null`; sesi pemulihan kedaluwarsa menghasilkan galat "Auth session missing" atau sejenisnya.
       * Kalau diubah: bila validasi sandi di klien dihapus, aturan hanya ditegakkan oleh server Supabase (pengaturan proyek) dan pesan galatnya lebih teknis.
       */
      const { error } = await supabase.auth.updateUser({ password });
      // Lempar sendiri supaya masuk `catch`.
      if (error) throw error;
      // Tandai sukses: tampilan berganti ke pesan sukses.
      setDone(true);
      // Beri pengguna 1,8 detik membaca pesan sukses, lalu pindah ke dashboard.
      // Setelah 1,8 detik pindah ke /dashboard (jeda agar pengguna sempat membaca pesan).
      // Beri waktu membaca pesan sukses, lalu pindah ke dashboard.
      setTimeout(() => navigate({ to: "/dashboard" }), 1800);
    // Penggantian sandi ditolak.
    } catch (err: any) {
      // Galat dari Supabase, misalnya sandi sama dengan yang lama.
      // `err: any` = tipe bebas karena bentuk galatnya bermacam-macam.
      // Ubah galat teknis menjadi pesan Indonesia dengan pesan cadangan.
      setError(describeAuthError(err, "Kata sandi belum bisa diganti. Coba lagi, atau minta tautan pemulihan baru."));
    // Selesai diproses.
    } finally {
      // finally: tombol diaktifkan lagi apa pun hasilnya.
      // Selalu jalan: tombol aktif lagi.
      // Matikan penanda kirim agar tombol aktif lagi.
      setLoading(false);
    }
  };

  // Kelas Tailwind CSS bersama untuk dua kolom sandi (disatukan agar tidak diulang). Dipakai dengan pola
  // `${inputClass} pr-12`: `pr-12` ditambahkan untuk memberi ruang bagi tombol mata di kanan. Kelas padding-kanan
  // ada dua (`pr-4` di sini, `pr-12` di pemakai); yang menang ditentukan urutan CSS yang dihasilkan Tailwind, bukan urutan
  // penulisan, dan `pr-12` memang dimaksudkan menjadi yang berlaku.
  const inputClass = "w-full h-12 pl-10 pr-4 rounded-xl border-2 border-border bg-background text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary";

  // STRUKTUR TAMPILAN (JSX, tidak boleh dikomentari di dalam markup): kepala dengan logo dan judul "Buat Kata Sandi Baru";
  // lalu kartu kaca yang isinya bergantung state. `{state === "checking" && (...)}` = tampil bila benar (seperti @if).
  // Di mode "ready" ada <form onSubmit={handleSubmit}> dengan dua kolom sandi (masing-masing punya tombol mata yang
  // membalik `showPassword` atau `showConfirm` lewat `setX((v) => !v)`, bentuk "ubah berdasarkan nilai sebelumnya").
  // `htmlFor`/`id` menghubungkan label dengan kolom (untuk aksesibilitas). Di mode "done" ada pesan sukses dan
  // tautan ke /dashboard sebagai jalan pintas bila pengguna tidak mau menunggu pewaktu.
  return (
    // Pembungkus halaman penuh layar, isi di tengah.
    <div className="app-ui min-h-screen grid-bg flex items-center justify-center px-4 py-12 sm:py-20">
      {/* Kolom tengah selebar maksimal `max-w-md`. */}
      <div className="w-full max-w-md">
        {/* Bagian kepala: logo dan judul. */}
        <div className="text-center mb-8">
          {/* Kotak logo huruf "A". */}
          <div className="inline-grid h-14 w-14 place-items-center rounded-2xl gradient-primary text-white font-bold text-xl mb-4" aria-hidden="true">A</div>
          {/* Judul halaman. */}
          <h1 className="text-2xl font-bold">Buat Kata Sandi Baru</h1>
        </div>

        {/* Kartu kaca yang isinya berganti menurut `state` dan `done`. */}
        <div className="glass rounded-3xl p-6 sm:p-8">
          {/* Keadaan "checking": menunggu Supabase memproses tautan. */}
          {state === "checking" && (
            // Pemutar dan teks tunggu (`role="status"` agar pembaca layar mengumumkan).
            <div role="status" aria-live="polite" className="flex items-center justify-center gap-3 py-6 text-muted-foreground">
              {/* Spinner dan teks selama tautan diperiksa. */}
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Memeriksa tautan pemulihan...
            </div>
          )}

          {/* Keadaan "invalid": tautan tidak berlaku. */}
          {state === "invalid" && (
            // Pesan galat dan tautan minta tautan baru (`role="alert"`).
            <div role="alert" className="space-y-4 text-sm">
              {/* Pesan bergaya galat. */}
              <p className="rounded-xl bg-destructive/10 border-2 border-destructive/20 p-3 text-destructive">
                {/* Penjelasan kenapa tautan bisa ditolak. */}
                Tautan pemulihan tidak berlaku. Mungkin sudah dipakai atau kedaluwarsa. Minta tautan baru, lalu buka tautan itu segera.
              </p>
              {/* Tautan ke /forgot-password untuk meminta tautan pemulihan baru. */}
              <Link to="/forgot-password" className="inline-flex min-h-11 items-center justify-center w-full rounded-xl gradient-primary text-white font-semibold">
                {/* Tautan untuk meminta email baru. */}
                Minta tautan baru
              </Link>
            </div>
          )}

          {/* Keadaan "ready" dan belum selesai: tampilkan formulir. */}
          {state === "ready" && !done && (
            // Formulir sandi baru: `onSubmit` memanggil `handleSubmit`.
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Bagian kolom sandi baru. */}
              <div>
                {/* Label; `htmlFor` menunjuk ke `id` input. */}
                <label htmlFor="new-password" className="block text-sm font-medium mb-1.5">Kata sandi baru</label>
                {/* Pembungkus relatif untuk ikon dan tombol mata. */}
                <div className="relative">
                  {/* Ikon gembok di kiri kolom. */}
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {/* Kolom sandi baru: `type` bergantian "text"/"password"; `autoComplete="new-password"` memberi tahu pengelola sandi peramban bahwa ini sandi baru. */}
                  {/* value dan onChange: kotak sandi baru dikendalikan state password. Kalau onChange dihapus, kotak tidak bisa diketik. */}
                  <input id="new-password" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" required aria-describedby="new-password-hint"
                    value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimal 8 karakter" className={`${inputClass} pr-12`} />
                  {/* Tombol mata: membalik `showPassword`. */}
                  {/* type: Bukan tombol kirim. */}
                  {/* onClick: Membalik tampil atau sembunyi; (v) => !v memakai nilai sebelumnya. */}
                  {/* aria-label: Nama tombol untuk pembaca layar. */}
                  {/* aria-pressed: Status tombol. */}
                  {/* className: Kelas tampilan. */}
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Sembunyikan kata sandi baru" : "Tampilkan kata sandi baru"}
                    aria-pressed={showPassword}
                    className="absolute right-0 top-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center text-muted-foreground hover:text-foreground"
                  >
                    {/* Ikon mata tercoret saat sandi tampil, ikon mata biasa saat tersamar. */}
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                {/* Petunjuk aturan sandi; `id`-nya ditunjuk `aria-describedby` pada input. */}
                <p id="new-password-hint" className="mt-1.5 text-xs text-muted-foreground">{PASSWORD_POLICY_HINT}</p>
              </div>
              {/* Bagian kolom ulangi sandi. */}
              <div>
                {/* Label kolom ulangi sandi. */}
                <label htmlFor="confirm-password" className="block text-sm font-medium mb-1.5">Ulangi kata sandi baru</label>
                {/* Pembungkus relatif untuk ikon dan tombol mata. */}
                <div className="relative">
                  {/* Ikon gembok. */}
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {/* Kolom ulangi sandi (komponen terkontrol). */}
                  {/* value: Kotak ulangan sandi, dikendalikan state confirm. Padanan aturan 'confirmed' di validasi Laravel. */}
                  <input id="confirm-password" name="confirm" type={showConfirm ? "text" : "password"} autoComplete="new-password" required
                    value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Ketik sekali lagi" className={`${inputClass} pr-12`} />
                  {/* Tombol mata kolom ulangi sandi: membalik `showConfirm`. */}
                  {/* type: Bukan tombol kirim. */}
                  {/* onClick: Tampil atau sembunyikan ulangan sandi. */}
                  {/* aria-label: Nama tombol. */}
                  {/* aria-pressed: Status tombol. */}
                  {/* className: Kelas tampilan. */}
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    aria-label={showConfirm ? "Sembunyikan ulangan kata sandi" : "Tampilkan ulangan kata sandi"}
                    aria-pressed={showConfirm}
                    className="absolute right-0 top-1/2 -translate-y-1/2 grid h-11 w-11 place-items-center text-muted-foreground hover:text-foreground"
                  >
                    {/* Ikon mata sesuai keadaan. */}
                    {showConfirm ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>
              {/* Kotak galat hanya bila `error` terisi. */}
              {error && (
                // Pesan galat (aturan sandi, ulangan tidak sama, atau dari Supabase).
                <div role="alert" className="rounded-xl bg-destructive/10 border-2 border-destructive/20 p-3 text-sm text-destructive">{error}</div>
              )}
              {/* Tombol kirim: dinonaktifkan selama `loading`. */}
              {/* className: Kelas tampilan tombol; type submit di baris atas memicu onSubmit, dan disabled mencegah klik ganda. */}
              <button type="submit" disabled={loading}
                className="w-full min-h-12 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 flex items-center justify-center gap-2">
                {/* Pemutar kecil hanya saat `loading` benar. */}
                {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {/* Teks tombol. */}
                Simpan kata sandi baru
              </button>
            </form>
          )}

          {/* Keadaan selesai: pesan sukses. */}
          {done && (
            // Pembungkus pesan sukses dan tombol pintas.
            <div className="space-y-4">
              {/* Pesan sukses hijau (`role="status"`). */}
              <p role="status" className="rounded-xl bg-teal/10 border-2 border-teal/20 p-3 text-sm text-primary">
                {/* Pesan sukses. */}
                Kata sandi sudah diganti. Kamu akan dibawa ke dashboard.
              </p>
              {/* Tautan pintas ke /dashboard bila pengguna tidak mau menunggu pewaktu. */}
              {/* to: Menuju dashboard tanpa menunggu pewaktu. */}
              {/* className: Kelas tampilan. */}
              <Link
                to="/dashboard"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition"
              >
                {/* Teks tautan. */}
                Buka Dashboard sekarang
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

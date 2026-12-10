/**
 * src/routes/forgot-password.tsx : halaman "LUPA KATA SANDI" (URL: /forgot-password).
 *
 * PERAN FILE
 * Pengguna memasukkan email, lalu halaman meminta Supabase mengirim email berisi tautan pemulihan. Tautan itu
 * membuka halaman /reset-password (src/routes/reset-password.tsx), tempat kata sandi baru dibuat. Halaman ini sendiri
 * TIDAK mengganti kata sandi dan tidak membaca token apa pun; ia hanya memicu pengiriman email.
 *
 * ROUTING BERBASIS FILE
 * Nama file `forgot-password.tsx` menjadi URL `/forgot-password` (tanda hubung ikut di URL). Daftar rute dibuat
 * otomatis oleh plugin TanStackRouterVite ke src/routeTree.gen.ts, bukan ditulis manual seperti routes/web.php.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil dari: src/routes/login.tsx (tautan "Lupa kata sandi?", hanya tampil di mode Masuk). Tidak ada tautan lain
 * di kode frontend.
 * Memanggil: `supabase.auth.resetPasswordForEmail` (src/lib/supabase.ts), `describeAuthError`
 * (src/lib/authErrors.ts) untuk pesan galat Indonesia, dan tautan balik ke /login.
 * Alur lengkap: /login -> /forgot-password -> email dari Supabase -> /reset-password -> /dashboard.
 *
 * ANALOGI LARAVEL
 * Mirip `ForgotPasswordController` + `Password::sendResetLink()` (halaman "Forgot your password?" di Breeze).
 * Bedanya, email dikirim dan token dibuat oleh Supabase Auth, bukan oleh tabel `password_resets` buatan sendiri.
 *
 * DAFTAR ISI
 *   - Route               : definisi rute /forgot-password (judul tab dan komponen).
 *   - ForgotPasswordPage  : komponen halaman, state `email`, `loading`, `error`, `sent`, dan handler `handleSubmit`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Bagaimana keamanan tautan pemulihan dijaga?
 *   J: Token dibuat, dikirim, dan diverifikasi oleh Supabase Auth. Kode ini hanya menentukan ke mana tautan
 *      mengarah (`redirectTo`). Tautan berlaku sebentar dan sekali pakai; bila kedaluwarsa, /reset-password
 *      menampilkan pesan "tautan tidak berlaku".
 *   T: Kenapa pesan sukses berbunyi "Bila email ... terdaftar"?
 *   J: Pesan sengaja bersyarat supaya halaman tidak membocorkan apakah sebuah email punya akun. Alasan pastinya tidak
 *      tercatat di kode; kemungkinan mengikuti praktik umum anti enumerasi akun.
 *   T: Apa yang terjadi bila `redirectTo` dihapus?
 *   J: Tautan di email mengarah ke alamat bawaan (Site URL) proyek Supabase, bukan ke /reset-password, sehingga
 *      pengguna tidak sampai ke formulir kata sandi baru.
 */

// createFileRoute = pembuat rute berbasis file. Link = tautan internal tanpa muat ulang halaman (seperti route() di Blade).
import { createFileRoute, Link } from "@tanstack/react-router";
// useState = variabel yang bila diubah membuat layar digambar ulang (pasangan [nilai, fungsiPengubah]).
import { useState } from "react";
// Klien Supabase tunggal (src/lib/supabase.ts); di sini dipakai `supabase.auth.resetPasswordForEmail`.
import { supabase } from "@/lib/supabase";
// Menerjemahkan galat Supabase (Inggris, teknis) menjadi pesan Indonesia yang ramah.
import { describeAuthError } from "@/lib/authErrors";
// lucide-react = pustaka ikon SVG berbentuk komponen React: Mail = ikon email, Loader2 = pemutar, ArrowLeft = panah kembali.
import { Mail, Loader2, ArrowLeft } from "lucide-react";

/**
 * Route : definisi rute `/forgot-password`.
 *
 * Opsi yang dipakai:
 *   - head      : fungsi yang mengembalikan metadata halaman; di sini judul tab berbunyi Lupa Kata Sandi diikuti nama Applify.
 *                 Catatan: dari pencarian di folder src, tidak ditemukan komponen `<HeadContent />` maupun `document.title`
 *                 yang membaca opsi ini, jadi kemungkinan judul tab sebenarnya masih judul dari index.html. Itu dugaan
 *                 dari pencarian kode, belum diuji di browser.
 *   - component : komponen halaman `ForgotPasswordPage`.
 * Kalau diubah: string "/forgot-password" harus sama dengan nama file.
 */
export const Route = createFileRoute("/forgot-password")({
  // Judul tab peramban untuk halaman ini.
  head: () => ({ meta: [{ title: "Lupa Kata Sandi — Applify" }] }),
  // Komponen yang digambar untuk rute /forgot-password (halaman publik, tanpa `beforeLoad`).
  component: ForgotPasswordPage,
});

/**
 * ForgotPasswordPage : komponen halaman permintaan tautan pemulihan.
 *
 * Props: tidak ada. Nilai kembali: JSX dengan dua tampilan, tergantung state `sent`:
 *   - `sent` salah : formulir (kolom email + tombol "Kirim tautan pemulihan").
 *   - `sent` benar : pesan bahwa tautan sudah dikirim, plus tombol "Email salah? Kirim ke alamat lain" yang
 *                    mengembalikan ke formulir.
 * Di bawah kartu selalu ada tautan "Kembali ke halaman masuk" ke /login.
 *
 * Efek samping: panggilan jaringan ke Supabase Auth saat form dikirim; Supabase mengirim email.
 * Kalau diubah: mengganti `sent` menjadi selalu salah membuat pengguna tidak pernah melihat konfirmasi.
 */
function ForgotPasswordPage() {
  // Isian email (komponen terkontrol: nilai input = state ini).
  const [email, setEmail] = useState("");
  // `loading` = sedang menunggu Supabase (tombol dimatikan, pemutar tampil). `error` = pesan galat merah.
  // `sent` = true setelah Supabase menerima permintaan (tampilan berganti ke pesan sukses).
  const [loading, setLoading] = useState(false);
  // error = pesan galat yang ditampilkan; teks kosong berarti tidak ada galat.
  const [error, setError] = useState("");
  // sent = true sesudah email terkirim, sehingga formulir diganti pesan konfirmasi. Di Laravel setara session('status') pada halaman forgot-password bawaan.
  const [sent, setSent] = useState(false);

  /**
   * handleSubmit : kirim permintaan tautan pemulihan.
   *
   * Parameter: `e` = peristiwa submit form (React.FormEvent). Nilai kembali: Promise<void>.
   * Langkah kerja:
   *   1. `e.preventDefault()` agar browser tidak memuat ulang halaman.
   *   2. Nyalakan `loading` dan kosongkan galat lama.
   *   3. `supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo })`: Supabase mengirim email berisi tautan
   *      yang, bila diklik, membawa pengguna ke `<origin>/reset-password` beserta token pemulihan.
   *   4. Sukses: `sent = true`. Gagal (misalnya terlalu sering minta, jaringan putus): terjemahkan galat dan tampilkan.
   *   5. `finally`: matikan `loading`.
   * Efek samping: email terkirim (bila akun ada); Supabase membatasi laju pengiriman email.
   * Kalau diubah: `window.location.origin` membuat tautan mengikuti domain tempat aplikasi dijalankan (lokal atau produksi);
   * menggantinya dengan alamat tetap membuat tautan selalu ke situ. Alamat tujuan juga harus diizinkan di pengaturan
   * Supabase (Redirect URLs).
   */
  const handleSubmit = async (e: React.FormEvent) => {
    // Mencegah submit bawaan <form> (yang memuat ulang halaman).
    e.preventDefault();
    // Nyalakan penanda kirim: tombol dinonaktifkan dan pemutar tampil sampai `finally`.
    setLoading(true);
    // Hapus galat lama sebelum mengirim permintaan baru.
    setError("");
    /**
     * Blok `try`: pemanggilan ke Supabase Auth bisa gagal; semua kegagalan ditangkap oleh `catch` di bawah.
     * Cara lain yang hasilnya sama: tanpa try/catch, pakai `.then(...).catch(...)` pada Promise; `await` dengan try/catch lebih mudah dibaca karena urutannya turun ke bawah.
     */
    try {
      // `const { error } = await ...` = destructuring: ambil properti `error` dari objek hasil. supabase-js tidak
      // melempar galat, melainkan mengembalikan `{ data, error }`. `email.trim()` membuang spasi di awal/akhir.
      /**
       * Konsep: reset kata sandi lewat email. Supabase Auth mengirim email berisi tautan sekali pakai; pengguna mengeklik tautan itu dan mendarat di /reset-password untuk mengetik sandi baru.
       * Contoh masukan: email "budi@contoh.com". Hasil sukses: `{ data: {}, error: null }` dan email terkirim bila akun terdaftar. Supabase tidak memberi tahu apakah email terdaftar (mencegah orang menebak email yang punya akun).
       * Bila gagal: `error` terisi (misalnya pembatas laju "email rate limit exceeded" atau jaringan putus); supabase-js mengembalikannya, tidak melemparnya, jadi dilempar sendiri di bawah.
       * Kalau diubah: bila `.trim()` dihapus, spasi di ujung email yang ditempel dari clipboard membuat permintaan ditolak atau terkirim ke alamat yang salah.
       */
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        // Tautan di email membuka halaman untuk memasang kata sandi baru.
        /**
         * `redirectTo` = alamat yang dibuka saat pengguna mengeklik tautan di email: halaman /reset-password di domain aplikasi ini; alamat ini juga harus terdaftar di daftar Redirect URLs proyek Supabase (aturan Supabase).
         * Kalau diubah: bila diganti ke alamat yang tidak terdaftar di Supabase, tautan email diarahkan ke alamat bawaan proyek, bukan ke halaman ini.
         */
        redirectTo: window.location.origin + "/reset-password",
      });
      // Lempar sendiri supaya galat masuk blok `catch` yang sama untuk semua kasus.
      /**
       * Kalau diubah: bila baris ini dihapus, galat dari Supabase diam-diam diabaikan dan pengguna melihat pesan "terkirim" padahal email tidak dikirim.
       */
      if (error) throw error;
      /**
       * Beri tahu bahwa permintaan diterima; tampilan berganti dari formulir ke kotak sukses.
       */
      setSent(true);
    // catch menangkap galat dari Supabase (misalnya terlalu sering meminta).
    } catch (err: any) {
      // `err: any` = tipe bebas, karena yang dilempar bisa objek Supabase atau Error biasa.
      /**
       * Ubah galat teknis menjadi pesan Indonesia; argumen kedua dipakai bila jenis galatnya tidak dikenali.
       */
      setError(describeAuthError(err, "Tautan pemulihan belum bisa dikirim. Periksa emailnya, lalu coba lagi."));
    // finally selalu jalan: tombol diaktifkan lagi. Kalau dipindah ke dalam try, tombol tetap berputar saat gagal.
    } finally {
      // Selalu jalan, sukses ataupun gagal.
      /**
       * Matikan penanda kirim agar tombol aktif lagi.
       */
      setLoading(false);
    }
  };

  // STRUKTUR TAMPILAN (JSX, tidak boleh dikomentari di dalam markup):
  //   - Kepala: logo "A", judul "Lupa Kata Sandi", penjelasan singkat.
  //   - Kartu kaca (`glass`): bila `sent` => pesan sukses (menampilkan email yang diketik; `break-all` agar alamat panjang
  //     tidak keluar kotak) dan tombol kembali ke formulir; bila tidak => <form onSubmit={handleSubmit}> dengan kolom
  //     email (`required` dan `type="email"` membuat browser memvalidasi bentuk email sebelum kirim), kotak galat
  //     (hanya tampil bila `error` tidak kosong), dan tombol kirim (nonaktif saat `loading`).
  //   - Tautan "Kembali ke halaman masuk" (<Link to="/login">).
  // Pola `{kondisi ? A : B}` = pilih salah satu tampilan; `{kondisi && (...)}` = tampil hanya bila benar.
  return (
    // Pembungkus halaman penuh layar, isi di tengah.
    <div className="app-ui min-h-screen grid-bg flex items-center justify-center px-4 py-12 sm:py-20">
      {/* Kolom tengah selebar maksimal `max-w-md`. */}
      <div className="w-full max-w-md">
        {/* Bagian kepala: logo, judul, dan kalimat pengantar. */}
        <div className="text-center mb-8">
          {/* Kotak logo huruf "A". */}
          <div className="inline-grid h-14 w-14 place-items-center rounded-2xl gradient-primary text-white font-bold text-xl mb-4" aria-hidden="true">A</div>
          {/* Judul halaman. */}
          <h1 className="text-2xl font-bold">Lupa Kata Sandi</h1>
          {/* Kalimat pengantar. */}
          <p className="mt-2 text-sm text-muted-foreground">
            {/* Penjelasan singkat apa yang akan terjadi. */}
            Masukkan email akunmu. Kami kirim tautan untuk membuat kata sandi baru.
          </p>
        </div>

        {/* Kartu kaca yang menampung formulir atau pesan sukses. */}
        <div className="glass rounded-3xl p-6 sm:p-8">
          {/*
            Pilih tampilan: `sent` benar menampilkan pesan sukses, selain itu formulir email.
            Cara lain yang hasilnya sama: dua blok `{sent && (...)}` dan `{!sent && (...)}`; ternary lebih ringkas karena hanya satu kondisi.
            Kalau diubah: bila kondisi dibalik, pengguna melihat formulir setelah berhasil kirim dan pesan sukses sebelum mengirim apa pun.
          */}
          {sent ? (
            // Kotak sukses; `role="status"` membuat pembaca layar mengumumkan perubahan.
            <div role="status" className="space-y-4 text-sm">
              {/* Pesan sukses hijau yang sengaja berbunyi "bila email terdaftar" agar tidak membocorkan apakah email punya akun. */}
              <p className="rounded-xl bg-teal/10 border-2 border-teal/20 p-3 text-primary">
                {/* Pesan sengaja memakai "bila terdaftar" supaya orang lain tidak bisa menebak email mana yang punya akun. */}
                Bila email <b className="break-all">{email.trim()}</b> terdaftar, tautan pemulihan sudah dikirim. Buka emailmu
                (cek juga folder spam), lalu klik tautannya. Tautan hanya berlaku sebentar.
              </p>
              {/* Tombol kembali ke formulir: `setSent(false)` memunculkan lagi formulir untuk mengetik email lain. */}
              <button type="button" onClick={() => setSent(false)} className="min-h-11 text-primary hover:underline">
                {/* Tombol kembali ke formulir untuk mengganti alamat. */}
                Email salah? Kirim ke alamat lain
              </button>
            </div>
          // Cabang sebaliknya: email belum dikirim, jadi formulir yang ditampilkan.
          ) : (
            // Formulir email: `onSubmit` memanggil `handleSubmit`.
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Bagian kolom email. */}
              <div>
                {/* Label email; `htmlFor` menunjuk ke `id` input sehingga mengeklik label memfokuskan kolomnya. */}
                <label htmlFor="forgot-email" className="block text-sm font-medium mb-1.5">Email</label>
                {/* Pembungkus relatif agar ikon bisa diletakkan secara absolut di dalam kolom. */}
                <div className="relative">
                  {/* Ikon amplop di kiri kolom. */}
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  {/* Kolom email terkontrol: nilai dari state `email`, tiap ketikan memperbarui state; `required` dan `type="email"` membuat peramban memeriksa bentuk email sebelum formulir terkirim. */}
                  {/* id dipasangkan dengan label. */}
                  {/* name: Nama field. */}
                  {/* type: Browser memeriksa bentuk alamat email. */}
                  {/* autoComplete: Boleh diisi otomatis. */}
                  {/* inputMode: Papan ketik email di ponsel. */}
                  {/* value: Isi kotak mengikuti state email. */}
                  {/* onChange: Tiap ketikan disimpan ke state. Setara $request->input('email'), tetapi nilainya sudah ada sebelum form dikirim. Kalau baris ini dihapus, kotak tidak bisa diketik. */}
                  {/* placeholder: Teks contoh. */}
                  {/* required: Wajib diisi. */}
                  {/* className: Kelas tampilan. */}
                  <input
                    id="forgot-email"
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

              {/* Kotak galat merah: hanya tampil bila `error` tidak kosong. */}
              {error && (
                // Kotak galat dengan `role="alert"` agar pembaca layar langsung membacakannya.
                <div role="alert" className="rounded-xl bg-destructive/10 border-2 border-destructive/20 p-3 text-sm text-destructive">
                  {/* Isi pesan galat. */}
                  {error}
                </div>
              )}

              {/* Tombol kirim (`type="submit"` memicu `onSubmit` di <form>); dinonaktifkan selama `loading`. */}
              {/* type submit memicu onSubmit pada form. */}
              {/* disabled: Mati selagi mengirim agar tidak terkirim dua kali. */}
              {/* className: Kelas tampilan. */}
              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-12 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {/* Pemutar kecil hanya saat `loading` benar. */}
                {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {/* Teks tombol. */}
                Kirim tautan pemulihan
              </button>
            </form>
          )}

          {/* Pembungkus tautan kembali. */}
          <div className="mt-6 text-center">
            {/* Tautan kembali ke halaman masuk (/login). */}
            <Link to="/login" className="inline-flex min-h-11 items-center gap-1.5 px-3 text-sm text-primary hover:underline">
              {/* Ikon panah dan teks tautan. */}
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke halaman masuk
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

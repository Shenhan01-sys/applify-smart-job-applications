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
  head: () => ({ meta: [{ title: "Lupa Kata Sandi — Applify" }] }),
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
  const [error, setError] = useState("");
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
    setLoading(true);
    setError("");
    try {
      // `const { error } = await ...` = destructuring: ambil properti `error` dari objek hasil. supabase-js tidak
      // melempar galat, melainkan mengembalikan `{ data, error }`. `email.trim()` membuang spasi di awal/akhir.
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        // Tautan di email membuka halaman untuk memasang kata sandi baru.
        redirectTo: window.location.origin + "/reset-password",
      });
      // Lempar sendiri supaya galat masuk blok `catch` yang sama untuk semua kasus.
      if (error) throw error;
      setSent(true);
    } catch (err: any) {
      // `err: any` = tipe bebas, karena yang dilempar bisa objek Supabase atau Error biasa.
      setError(describeAuthError(err, "Tautan pemulihan belum bisa dikirim. Periksa emailnya, lalu coba lagi."));
    } finally {
      // Selalu jalan, sukses ataupun gagal.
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
    <div className="app-ui min-h-screen grid-bg flex items-center justify-center px-4 py-12 sm:py-20">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-grid h-14 w-14 place-items-center rounded-2xl gradient-primary text-white font-bold text-xl mb-4" aria-hidden="true">A</div>
          <h1 className="text-2xl font-bold">Lupa Kata Sandi</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Masukkan email akunmu. Kami kirim tautan untuk membuat kata sandi baru.
          </p>
        </div>

        <div className="glass rounded-3xl p-6 sm:p-8">
          {sent ? (
            <div role="status" className="space-y-4 text-sm">
              <p className="rounded-xl bg-teal/10 border-2 border-teal/20 p-3 text-primary">
                Bila email <b className="break-all">{email.trim()}</b> terdaftar, tautan pemulihan sudah dikirim. Buka emailmu
                (cek juga folder spam), lalu klik tautannya. Tautan hanya berlaku sebentar.
              </p>
              <button type="button" onClick={() => setSent(false)} className="min-h-11 text-primary hover:underline">
                Email salah? Kirim ke alamat lain
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="forgot-email" className="block text-sm font-medium mb-1.5">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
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

              {error && (
                <div role="alert" className="rounded-xl bg-destructive/10 border-2 border-destructive/20 p-3 text-sm text-destructive">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-12 rounded-xl gradient-primary text-white font-semibold text-sm hover:opacity-90 transition disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Kirim tautan pemulihan
              </button>
            </form>
          )}

          <div className="mt-6 text-center">
            <Link to="/login" className="inline-flex min-h-11 items-center gap-1.5 px-3 text-sm text-primary hover:underline">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Kembali ke halaman masuk
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

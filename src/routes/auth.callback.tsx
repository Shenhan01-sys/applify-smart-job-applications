/**
 * src/routes/auth.callback.tsx : halaman TUJUAN KEMBALI setelah masuk lewat Google/LinkedIn atau setelah klik
 * tautan verifikasi email (URL: /auth/callback).
 *
 * PERAN FILE
 * Halaman ini tidak punya formulir. Ia hanya tampil sebentar (pemutar "Sedang memproses login...") sambil menunggu
 * Supabase menyelesaikan sesi dari token di alamat. Begitu sesi ada, pengguna langsung diantar ke /profile (pengguna
 * baru), ke tujuan yang disimpan sebelum OAuth, atau ke /dashboard. Bila ada yang gagal, halaman menampilkan pesan
 * galat berbahasa Indonesia dan tombol "Kembali ke halaman masuk".
 *
 * ROUTING BERBASIS FILE
 * Nama file `auth.callback.tsx` menjadi URL `/auth/callback` (titik di nama file = garis miring di URL). Jangan
 * mengubah nama file ini tanpa mengubah alamat `redirectTo` / `emailRedirectTo` di src/routes/login.tsx, karena alamat
 * itulah yang didaftarkan ke Supabase.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: browser, ketika Supabase mengarahkan kembali pengguna. Alamatnya dititipkan oleh
 * src/routes/login.tsx (`handleGoogleAuth`, `handleLinkedInAuth`, `handleResendVerification`, dan `signUp`). Tidak
 * ada tautan internal ke halaman ini.
 * Memanggil:
 *   - src/lib/authSession.ts `waitForSession` (menunggu sesi sampai 9 detik).
 *   - src/services/profileService.ts `resolvePostLoginTarget` (Profil atau Dashboard).
 *   - src/lib/authRedirect.ts `consumePostLoginRedirect` dan `navigateArgsForRedirect` (tujuan semula yang aman).
 *   - src/lib/authMode.ts dan src/lib/authErrors.ts (mode tab semula, penyedia, dan terjemahan galat).
 *   - Tombol kembali menuju /login (src/routes/login.tsx).
 * Pembacaan token di alamat dikerjakan klien Supabase sendiri (pengaturan bawaan `createClient` mendeteksi sesi di URL),
 * bukan oleh kode di file ini; file ini hanya MENUNGGU hasilnya. Setelah sesi terbentuk, AuthProvider
 * (src/contexts/AuthContext.tsx) juga ikut mengisi `user`.
 *
 * ANALOGI LARAVEL
 * Mirip rute callback Socialite (`/auth/google/callback`) yang menerima pengguna kembali dari Google, membuat sesi,
 * lalu `redirect()` ke dashboard. Bedanya, pertukaran token dilakukan Supabase di browser, bukan di controller.
 *
 * DAFTAR ISI
 *   - Route             : definisi rute /auth/callback.
 *   - AuthCallbackPage  : komponen halaman (state, satu useEffect, dua tampilan: galat dan pemuat).
 *   - export default    : komponen yang sama diekspor juga sebagai default (alasan pastinya tidak tercatat di kode;
 *                         kemungkinan untuk kemudahan impor di tes atau tempat lain).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak langsung memanggil getSession() sekali saja?
 *   J: Token di URL diproses Supabase secara asinkron. Satu pembacaan setelah jeda tetap gagal di koneksi lambat.
 *      `waitForSession` menunggu lewat peristiwa `onAuthStateChange` ditambah pembacaan berkala (tiap 400 ms),
 *      maksimal 9 detik.
 *   T: Kenapa alamat dibersihkan dengan `history.replaceState`?
 *   J: Supaya token atau kode di alamat tidak tertinggal di bilah alamat dan riwayat browser setelah dipakai.
 *   T: Apa gunanya `controller.abort()` di akhir efek?
 *   J: Bila pengguna meninggalkan halaman sebelum selesai, penantian dibatalkan dan tidak ada navigasi atau
 *      pembaruan state pada komponen yang sudah dibongkar.
 *   T: Dari mana pesan galat berasal, dan mengapa tidak menampilkan `error_description` apa adanya?
 *   J: Alamat bisa diisi siapa pun (tidak tepercaya). `describeOAuthCallbackError` hanya memetakan kode galat yang
 *      dikenal ke pesan buatan sendiri; teks dari URL tidak pernah dipantulkan ke layar.
 */

// createFileRoute = pembuat rute berbasis file. Link = tautan internal tanpa muat ulang halaman. useNavigate = hook
// pengganti `redirect()` di controller Laravel: mengembalikan fungsi untuk berpindah halaman lewat kode.
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
// useState = variabel yang bila diubah membuat layar digambar ulang. useEffect = kode yang jalan setelah layar
// tergambar dan saat dependensinya berubah.
import { useEffect, useState } from "react";
// Klien Supabase tunggal (src/lib/supabase.ts); di sini dikirim ke `waitForSession` untuk membaca sesi.
import { supabase } from "@/lib/supabase";
// Service profil; hanya `resolvePostLoginTarget` yang dipakai (menentukan Profil atau Dashboard).
import { profileService } from "@/services/profileService";
// describeAuthError = terjemah galat Supabase biasa. describeOAuthCallbackError = terjemah galat dari parameter URL
// callback (tidak tepercaya). recallAuthProvider = membaca penyedia (google/linkedin) yang dititipkan halaman login.
import { describeAuthError, describeOAuthCallbackError, recallAuthProvider } from "@/lib/authErrors";
// recallAuthMode = membaca mode tab (masuk/daftar) yang dititipkan halaman login. backSearchFor = mengubah mode itu
// menjadi parameter tombol kembali. clearAuthMode = menghapus titipan setelah login berhasil.
import { backSearchFor, clearAuthMode, recallAuthMode } from "@/lib/authMode";
// consumePostLoginRedirect = membaca SEKALI lalu menghapus tujuan yang dititipkan sebelum OAuth. navigateArgsForRedirect =
// mengubah path aman menjadi argumen `navigate` (null bila tidak aman).
import { consumePostLoginRedirect, navigateArgsForRedirect } from "@/lib/authRedirect";
// waitForSession = menunggu sesi Supabase muncul (peristiwa + pembacaan berkala + batas waktu, bisa dibatalkan).
import { waitForSession } from "@/lib/authSession";
// lucide-react = pustaka ikon SVG berbentuk komponen React. Loader2 = pemutar; AlertCircle = ikon tanda seru.
import { Loader2, AlertCircle } from "lucide-react";

/**
 * Route : definisi rute `/auth/callback`. Hanya menunjuk komponen halaman (tanpa `validateSearch`, karena query
 * string dibaca langsung lewat `window.location` di dalam efek).
 * Kalau diubah: string "/auth/callback" harus sama dengan nama file; bila tidak, generator routeTree dan alamat yang
 * didaftarkan di Supabase tidak lagi cocok.
 */
export const Route = createFileRoute("/auth/callback")({
  component: AuthCallbackPage,
});

/**
 * AuthCallbackPage : komponen halaman pemroses hasil login.
 *
 * Props: tidak ada. Nilai kembali: JSX, salah satu dari dua tampilan:
 *   - `status === 'error'` : ikon merah, judul "Belum Berhasil Masuk", teks `errorMsg`, tombol ke /login.
 *   - selain itu           : pemutar dan teks "Sedang memproses login...".
 *
 * Langkah kerja (semua di dalam satu `useEffect`):
 *   1. Baca parameter `error`, `error_code`, `error_description` dari query string. Bila ada `error`, tampilkan galat
 *      terjemahan dan berhenti.
 *   2. Bila tidak ada galat, `waitForSession` menunggu sesi (maksimal 9 detik).
 *   3. Bila sesi ada: bersihkan alamat, hapus titipan mode, ambil tujuan titipan, tanya tujuan profil, lalu `navigate`.
 *   4. Bila sesi tidak ada atau terjadi galat: tampilkan pesan Indonesia dan tombol kembali.
 *
 * Efek samping: ubah riwayat browser (replaceState), baca dan hapus sessionStorage, query Supabase, navigasi.
 * Kalau diubah: menghapus `window.history.replaceState` meninggalkan token di bilah alamat; menghapus pembersihan
 * di `return () => controller.abort()` bisa menyebabkan navigasi setelah halaman ditinggalkan.
 */
function AuthCallbackPage() {
  // Fungsi pindah halaman lewat kode.
  const navigate = useNavigate();
  // `status` hanya dua nilai: 'loading' (tampilan pemutar) atau 'error' (tampilan galat). Tipe literal pada generic
  // `useState<'loading' | 'error'>` membuat TypeScript menolak nilai lain.
  const [status, setStatus] = useState<'loading' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  // Lazy initializer `useState(() => ...)`: fungsi dijalankan sekali saat render pertama. Hasilnya `{}` atau
  // `{ mode: "daftar" }`; dipakai sebagai `search` pada tombol kembali (komentar asli di bawah).
  // Mode halaman masuk yang dipakai sebelum ke penyedia: tombol kembali memakainya agar pengguna daftar tetap di formulir daftar.
  const [backSearch] = useState(() => backSearchFor(recallAuthMode()));

  // useEffect(fungsi, [navigate]): jalan sekali setelah halaman tampil (dan lagi hanya bila fungsi `navigate` berganti,
  // yang normalnya tidak terjadi). Ini tempat proses callback karena membaca `window.location` dan memanggil
  // jaringan, yaitu hal yang tidak boleh dilakukan saat menggambar layar. Fungsi yang dikembalikan di baris
  // `return () => controller.abort()` adalah "pembersih", dijalankan saat komponen dibongkar.
  useEffect(() => {
    // `URL` = kelas bawaan browser untuk mengurai alamat. `searchParams.get('x')` mengambil nilai `?x=...` (null bila tidak ada).
    const url = new URL(window.location.href);
    const error = url.searchParams.get('error');
    const errorCode = url.searchParams.get('error_code');
    const errorDescription = url.searchParams.get('error_description');

    // Catatan: yang dibaca hanya query string (`?error=...`), bukan hash (`#error=...`). Bila Supabase menaruh galat di
    // hash untuk jenis tautan tertentu, cabang ini tidak menangkapnya; halaman baru menampilkan galat lewat cabang
    // "sesimu tidak ditemukan" setelah penantian 9 detik. Apakah itu terjadi tidak dapat dipastikan dari kode ini.
    // Supabase mengembalikan galat OAuth atau verifikasi email lewat parameter alamat.
    if (error) {
      setStatus('error');
      setErrorMsg(describeOAuthCallbackError({ error, errorCode, errorDescription }, "Proses masuk tidak berhasil. Kembali ke halaman masuk lalu coba lagi.", recallAuthProvider()));
      return;
    }

    // AbortController = pembatal standar browser. `controller.signal` diberikan ke `waitForSession`, dan `abort()`
    // di pembersih efek memanggil pembatalan itu.
    // Tunggu Supabase memproses token di alamat: lewat peristiwa sesi dan pembacaan berkala (maksimal 9 detik),
    // bukan satu pembacaan sesudah jeda tetap yang gagal di koneksi lambat.
    const controller = new AbortController();
    // IIFE async: `void (async () => { ... })()` = fungsi async yang langsung dijalankan. Perlu dibungkus karena
    // fungsi efek tidak boleh `async` (efek harus mengembalikan fungsi pembersih atau tidak apa pun). `void` menandai
    // bahwa Promise-nya sengaja tidak ditunggu.
    void (async () => {
      try {
        // Destructuring dengan ganti nama: `error` dari hasil dinamai `sessionError`. Hasil `waitForSession` berbentuk
        // `{ session, error, cancelled }`: sesi bila ada, galat dari getSession bila ada, dan penanda dibatalkan.
        const { session, error: sessionError, cancelled } = await waitForSession(supabase, { signal: controller.signal });
        // Dibatalkan (komponen ditinggalkan): tidak melakukan apa pun.
        if (cancelled) return;
        if (sessionError) {
          setStatus('error');
          setErrorMsg(describeAuthError(sessionError, "Sesi belum bisa dibaca. Kembali ke halaman masuk lalu coba lagi."));
          return;
        }
        // Sesi ada dan berisi pengguna: login berhasil.
        if (session?.user) {
          // Hapus query dan hash dari alamat (menyisakan path saja) tanpa memuat ulang halaman, agar token tidak
          // tertinggal di bilah alamat dan riwayat.
          window.history.replaceState(null, "", window.location.pathname);
          // Mode tab yang dititipkan halaman login sudah tidak diperlukan setelah berhasil.
          clearAuthMode();
          // Ambil tujuan titipan (aman) dan hapus dari sessionStorage. Dibaca SEBELUM query profil, karena bersifat sekali pakai.
          const savedRedirect = consumePostLoginRedirect();
          // (komentar lama di bawah) Alur keputusan sama dengan `goAfterLogin` di login.tsx: Profil dulu untuk
          // pengguna baru; tujuan titipan hanya dipakai bila profil sudah terisi.
          // Pengguna baru (profil masih kosong) langsung ke Profil dengan banner sambutan.
          const target = await profileService.resolvePostLoginTarget(session.user.id);
          // Setelah `await`, komponen mungkin sudah ditinggalkan; bila ya, jangan berpindah halaman.
          if (controller.signal.aborted) return;
          if (target.to === "/profile") navigate({ to: "/profile", search: { welcome: 1 } });
          // Profil sudah terisi: pakai tujuan titipan bila ada dan aman, kalau tidak ke /dashboard.
          else {
            const navArgs = navigateArgsForRedirect(savedRedirect);
            if (navArgs) navigate(navArgs as any);
            else navigate({ to: "/dashboard" });
          }
        // Penantian selesai tanpa sesi (kedaluwarsa, tautan sudah dipakai, atau koneksi terlalu lambat).
        } else {
          setStatus('error');
          setErrorMsg('Proses masuk belum selesai: sesimu tidak ditemukan. Tautan mungkin sudah dipakai atau kedaluwarsa, atau koneksimu lambat. Kembali ke halaman masuk lalu coba lagi.');
        }
      } catch (err: any) {
        // Galat tak terduga (misalnya jaringan terputus saat query profil). `err: any` = tipe bebas.
        if (controller.signal.aborted) return;
        setStatus('error');
        setErrorMsg(describeAuthError(err, 'Terjadi kesalahan saat memproses login. Kembali ke halaman masuk lalu coba lagi.'));
      }
    })();

    // Pembersih efek: batalkan penantian yang masih berjalan saat halaman dibongkar.
    return () => controller.abort();
  }, [navigate]);

  // Tampilan galat: ikon merah, judul, pesan, dan tautan "Kembali ke halaman masuk" yang membawa `backSearch`
  // (kosong atau `?mode=daftar`). `role="alert"` membuat pembaca layar langsung membacakan pesan. Pola JSX
  // `{errorMsg}` menampilkan teks state; JSX tidak boleh dikomentari di dalam markup.
  if (status === 'error') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-4">
        <div className="h-14 w-14 rounded-full bg-red-100 grid place-items-center">
          <AlertCircle className="h-7 w-7 text-red-600" aria-hidden="true" />
        </div>
        <div className="text-center max-w-md" role="alert">
          <h1 className="text-lg font-bold text-red-800">Belum Berhasil Masuk</h1>
          <p className="text-sm text-red-700 mt-2">{errorMsg}</p>
        </div>
        <Link
          to="/login"
          search={backSearch}
          className="inline-flex min-h-11 items-center px-6 rounded-xl bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] transition"
        >
          Kembali ke halaman masuk
        </Link>
      </div>
    );
  }

  // Tampilan bawaan (status 'loading'): pemutar `Loader2` dengan kelas `animate-spin` (animasi putar Tailwind) dan
  // teks "Sedang memproses login...". `role="status"` + `aria-live="polite"` memberi tahu pembaca layar.
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4" role="status" aria-live="polite">
      <Loader2 className="h-10 w-10 animate-spin text-[#0A5BE0]" aria-hidden="true" />
      <div className="text-center">
        <p className="text-sm font-medium">Sedang memproses login...</p>
        <p className="text-xs text-muted-foreground mt-1">Tunggu sebentar</p>
      </div>
    </div>
  );
}

// Ekspor default selain ekspor bernama `Route`. File rute TanStack hanya memerlukan `Route`; alasan pastinya
// tidak tercatat di kode.
export default AuthCallbackPage;

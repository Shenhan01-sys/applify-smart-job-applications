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
  // Komponen yang digambar untuk rute /auth/callback: halaman perantara tempat penyedia OAuth atau tautan email mengembalikan pengguna.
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
  // Teks pesan galat yang ditampilkan di layar galat; kosong selama status masih 'loading'.
  const [errorMsg, setErrorMsg] = useState('');
  // Lazy initializer `useState(() => ...)`: fungsi dijalankan sekali saat render pertama. Hasilnya `{}` atau
  // `{ mode: "daftar" }`; dipakai sebagai `search` pada tombol kembali (komentar asli di bawah).
  // Mode halaman masuk yang dipakai sebelum ke penyedia: tombol kembali memakainya agar pengguna daftar tetap di formulir daftar.
  const [backSearch] = useState(() => backSearchFor(recallAuthMode()));

  // useEffect(fungsi, [navigate]): jalan sekali setelah halaman tampil (dan lagi hanya bila fungsi `navigate` berganti,
  // yang normalnya tidak terjadi). Ini tempat proses callback karena membaca `window.location` dan memanggil
  // jaringan, yaitu hal yang tidak boleh dilakukan saat menggambar layar. Fungsi yang dikembalikan di baris
  // `return () => controller.abort()` adalah "pembersih", dijalankan saat komponen dibongkar.
  /**
   * Konsep: callback OAuth. Setelah pengguna menyetujui di Google atau LinkedIn, peramban dikembalikan ke halaman ini dengan token di alamat; Supabase membacanya otomatis lalu membuat sesi.
   * Contoh alamat sukses: /auth/callback#access_token=...; contoh alamat gagal: /auth/callback?error=access_denied&error_description=...
   * Cara lain yang hasilnya mirip: memindahkan logika ini ke `beforeLoad` rute (alasan memilih useEffect tidak tercatat di kode; kemungkinan karena butuh `window` dan state tampilan 'loading'/'error').
   * Kalau diubah: array dependensi `[navigate]` dihapus total membuat efek jalan di setiap render, sehingga penantian sesi dimulai berulang dan bisa menavigasi dua kali.
   */
  useEffect(() => {
    // `URL` = kelas bawaan browser untuk mengurai alamat. `searchParams.get('x')` mengambil nilai `?x=...` (null bila tidak ada).
    /**
     * `new URL(window.location.href)` mengurai alamat penuh; cara lain: `new URLSearchParams(window.location.search)` untuk query saja, hasil `get('error')` sama.
     */
    const url = new URL(window.location.href);
    // Nilai query `error` bila penyedia OAuth melaporkan kegagalan; null bila tidak ada.
    const error = url.searchParams.get('error');
    // Kode galat dari query `error_code` (dipakai untuk memilih pesan yang tepat); null bila tidak ada.
    const errorCode = url.searchParams.get('error_code');
    // Uraian galat dari query `error_description` (teks bebas dari pihak luar, tidak tepercaya); null bila tidak ada.
    const errorDescription = url.searchParams.get('error_description');

    // Catatan: yang dibaca hanya query string (`?error=...`), bukan hash (`#error=...`). Bila Supabase menaruh galat di
    // hash untuk jenis tautan tertentu, cabang ini tidak menangkapnya; halaman baru menampilkan galat lewat cabang
    // "sesimu tidak ditemukan" setelah penantian 9 detik. Apakah itu terjadi tidak dapat dipastikan dari kode ini.
    // Supabase mengembalikan galat OAuth atau verifikasi email lewat parameter alamat.
    /**
     * Kalau diubah: bila cabang `if (error)` dihapus, galat dari penyedia tidak ditampilkan; pengguna menunggu sampai batas waktu lalu melihat pesan umum "sesimu tidak ditemukan".
     */
    if (error) {
      // Ada galat di alamat: pindah ke tampilan galat.
      setStatus('error');
      // Terjemahkan galat OAuth menjadi pesan Indonesia; argumen kedua adalah pesan cadangan bila galat tidak dikenali.
      setErrorMsg(describeOAuthCallbackError({ error, errorCode, errorDescription }, "Proses masuk tidak berhasil. Kembali ke halaman masuk lalu coba lagi.", recallAuthProvider()));
      // Berhenti: tidak perlu menunggu sesi karena prosesnya sudah gagal.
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
      // Blok `try`: menunggu sesi dan membaca profil bisa gagal; kegagalan ditangkap `catch` di bawah.
      try {
        // Destructuring dengan ganti nama: `error` dari hasil dinamai `sessionError`. Hasil `waitForSession` berbentuk
        // `{ session, error, cancelled }`: sesi bila ada, galat dari getSession bila ada, dan penanda dibatalkan.
        /**
         * Konsep: Supabase membaca token dari alamat secara asinkron, jadi sesi belum ada saat halaman baru tampil; `waitForSession` menunggu sampai sesi muncul atau waktu habis.
         * Bila gagal: `sessionError` terisi (ditampilkan sebagai pesan galat), atau `session` null setelah batas waktu (cabang `else` di bawah), atau `cancelled` benar bila halaman ditinggalkan.
         * Kalau diubah: bila `{ signal: controller.signal }` tidak diberikan, penantian tetap berjalan setelah halaman ditinggalkan dan bisa menavigasi pengguna secara tak terduga.
         */
        const { session, error: sessionError, cancelled } = await waitForSession(supabase, { signal: controller.signal });
        // Dibatalkan (komponen ditinggalkan): tidak melakukan apa pun.
        if (cancelled) return;
        // Galat saat membaca sesi dari Supabase.
        if (sessionError) {
          // Pindah ke tampilan galat.
          setStatus('error');
          // Terjemahkan galat menjadi pesan Indonesia dengan pesan cadangan.
          setErrorMsg(describeAuthError(sessionError, "Sesi belum bisa dibaca. Kembali ke halaman masuk lalu coba lagi."));
          // Berhenti; tidak ada yang bisa dilanjutkan tanpa sesi.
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
          /**
           * Di dalam `resolvePostLoginTarget` (profileService): mengambil ringkasan lewat `getSummary`, padanan SQL: SELECT full_name, current_title FROM profiles WHERE id = :uid, ditambah COUNT(*) pada user_skills, work_experiences, dan education WHERE user_id = :uid.
           * Cara lain: memeriksa kolom bendera "onboarding selesai" di tabel profiles; kode ini memilih menyimpulkan dari isi profil (alasan pastinya tidak tercatat di sini).
           */
          const target = await profileService.resolvePostLoginTarget(session.user.id);
          // Setelah `await`, komponen mungkin sudah ditinggalkan; bila ya, jangan berpindah halaman.
          /**
           * Kalau diubah: bila pemeriksaan `aborted` dihapus, halaman yang sudah ditinggalkan pengguna masih memanggil `navigate` setelah query selesai.
           */
          if (controller.signal.aborted) return;
          // Profil masih kosong (pengguna baru): ke /profile dengan `?welcome=1` agar banner sambutan muncul.
          if (target.to === "/profile") navigate({ to: "/profile", search: { welcome: 1 } });
          // Profil sudah terisi: pakai tujuan titipan bila ada dan aman, kalau tidak ke /dashboard.
          else {
            // Hitung argumen navigasi dari tujuan titipan; null bila tidak ada atau tidak aman.
            const navArgs = navigateArgsForRedirect(savedRedirect);
            // Ada tujuan titipan yang aman: pindah ke sana; `as any` melewati pemeriksaan tipe router yang ketat.
            if (navArgs) navigate(navArgs as any);
            // Tidak ada tujuan titipan: pindah ke /dashboard.
            else navigate({ to: "/dashboard" });
          }
        // Penantian selesai tanpa sesi (kedaluwarsa, tautan sudah dipakai, atau koneksi terlalu lambat).
        } else {
          // Sesi tidak ditemukan sampai batas waktu: pindah ke tampilan galat.
          setStatus('error');
          // Pesan Indonesia yang menjelaskan kemungkinan penyebab (tautan sudah dipakai, kedaluwarsa, atau koneksi lambat).
          // Waktu habis atau sesi tidak terbentuk: tampilkan pesan.
          setErrorMsg('Proses masuk belum selesai: sesimu tidak ditemukan. Tautan mungkin sudah dipakai atau kedaluwarsa, atau koneksimu lambat. Kembali ke halaman masuk lalu coba lagi.');
        }
      } catch (err: any) {
        // Galat tak terduga selama pertukaran kode.
        // Galat tak terduga (misalnya jaringan terputus saat query profil). `err: any` = tipe bebas.
        if (controller.signal.aborted) return;
        // Pindah ke tampilan galat.
        setStatus('error');
        // Terjemahkan galat tak terduga menjadi pesan Indonesia dengan pesan cadangan.
        setErrorMsg(describeAuthError(err, 'Terjadi kesalahan saat memproses login. Kembali ke halaman masuk lalu coba lagi.'));
      }
    })();

    // Pembersih efek: batalkan penantian yang masih berjalan saat halaman dibongkar.
    /**
     * Kalau diubah: bila pembersih ini dihapus, penantian sesi terus berjalan di latar belakang dan bisa memicu `setState` atau navigasi pada komponen yang sudah dibongkar.
     */
    return () => controller.abort();
  // Dependensi [navigate]: efek jalan sekali saat halaman kembali dari Google atau LinkedIn. controller.abort() membatalkan proses bila halaman ditinggalkan. Setara method callback pada Laravel Socialite.
  }, [navigate]);

  // Tampilan galat: ikon merah, judul, pesan, dan tautan "Kembali ke halaman masuk" yang membawa `backSearch`
  // (kosong atau `?mode=daftar`). `role="alert"` membuat pembaca layar langsung membacakan pesan. Pola JSX
  // `{errorMsg}` menampilkan teks state; JSX tidak boleh dikomentari di dalam markup.
  if (status === 'error') {
    // Gagal: kembalikan tampilan galat lebih awal.
    return (
      // Pembungkus penuh layar, isi disusun vertikal dan di tengah.
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-4">
        {/* Lingkaran merah muda tempat ikon galat. */}
        <div className="h-14 w-14 rounded-full bg-red-100 grid place-items-center">
          {/* Ikon tanda seru dalam lingkaran (AlertCircle). */}
          <AlertCircle className="h-7 w-7 text-red-600" aria-hidden="true" />
        </div>
        {/* Blok teks galat; `role="alert"` membuat pembaca layar langsung membacakannya. */}
        <div className="text-center max-w-md" role="alert">
          {/* Judul galat. */}
          <h1 className="text-lg font-bold text-red-800">Belum Berhasil Masuk</h1>
          {/* Isi pesan galat dari state `errorMsg`. */}
          <p className="text-sm text-red-700 mt-2">{errorMsg}</p>
        </div>
        {/* Tautan kembali ke /login; `search` membawa mode tab (masuk atau daftar) yang tadi dipakai. */}
        {/* to: Kembali ke halaman login. */}
        {/* search: Bawa lagi mode dan tujuan semula. */}
        {/* className: Kelas tampilan. */}
        <Link
          to="/login"
          search={backSearch}
          className="inline-flex min-h-11 items-center px-6 rounded-xl bg-[#0A5BE0] text-white text-sm font-semibold hover:bg-[#0256d3] transition"
        >
          {/* Teks tautan. */}
          Kembali ke halaman masuk
        </Link>
      </div>
    );
  }

  // Tampilan bawaan (status 'loading'): pemutar `Loader2` dengan kelas `animate-spin` (animasi putar Tailwind) dan
  // teks "Sedang memproses login...". `role="status"` + `aria-live="polite"` memberi tahu pembaca layar.
  return (
    // Pembungkus penuh layar untuk tampilan memuat.
    <div className="min-h-screen flex flex-col items-center justify-center gap-4" role="status" aria-live="polite">
      {/* Ikon pemutar berputar. */}
      <Loader2 className="h-10 w-10 animate-spin text-[#0A5BE0]" aria-hidden="true" />
      {/* Blok teks keterangan. */}
      <div className="text-center">
        {/* Teks utama. */}
        <p className="text-sm font-medium">Sedang memproses login...</p>
        {/* Teks pendukung. */}
        <p className="text-xs text-muted-foreground mt-1">Tunggu sebentar</p>
      </div>
    </div>
  );
}

// Ekspor default selain ekspor bernama `Route`. File rute TanStack hanya memerlukan `Route`; alasan pastinya
// tidak tercatat di kode.
export default AuthCallbackPage;

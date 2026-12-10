/*
 * =====================================================================================================
 * AuthContext.tsx : penyedia data login (user, session, signOut) untuk seluruh aplikasi, lewat React Context
 * =====================================================================================================
 *
 * PERAN FILE
 * Menjawab satu pertanyaan untuk semua halaman: "siapa yang sedang login?". Saat aplikasi dibuka, file ini meminta
 * sesi tersimpan ke Supabase Auth, lalu terus mendengarkan perubahan (login, logout, token diperbarui) dan menyimpan
 * hasilnya di state React. Halaman cukup memanggil useAuth() untuk membaca `user`, `session`, `loading`, dan `signOut`.
 * Ada juga "mode mock" (VITE_MOCK_MODE=true) yang otomatis login sebagai pengguna demo tanpa menghubungi Supabase.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipasang sekali di src/main.tsx: <AuthProvider> membungkus <RouterProvider>.
 *   - Dipakai lewat useAuth() oleh sekitar 20 file, antara lain src/routes/login.tsx, dashboard.tsx, profile.tsx,
 *     payment.tsx, src/components/app/AppShell.tsx, src/hooks/useSubscription.ts, dan komponen ekstensi.
 *   - Memanggil: @/lib/supabase (klien Supabase), @/lib/stableUser (menjaga objek user tetap sama), @/lib/signOutCleanup
 *     (hapus data per-pengguna di browser saat logout), dan @/mocks/mockData (pengguna demo).
 *   - Yang BUKAN tugas file ini: halaman login/OAuth callback (src/routes/login.tsx, auth.callback.tsx) dan penjagaan
 *     halaman yang butuh login (dilakukan tiap halaman dengan memeriksa useAuth()).
 *
 * ANALOGI LARAVEL/MYSQL
 *   - AuthProvider + useAuth() ~ Auth::user() dan Auth::check() yang bisa dipanggil dari view mana pun, tetapi di sisi
 *     browser. React Context = "view composer / service container" yang membagikan satu nilai ke semua komponen di bawahnya
 *     tanpa mengoper props satu per satu.
 *   - supabase.auth.getSession() ~ membaca session Laravel yang sudah ada; onAuthStateChange ~ event listener
 *     (Login, Logout, Authenticated) yang dijalankan tiap status login berubah.
 *   - signOut ~ Auth::logout() ditambah session()->flush() (lewat clearUserBrowserState).
 *
 * KONSEP REACT YANG DIPAKAI DI SINI
 *   - Komponen = fungsi yang mengembalikan tampilan (JSX), seperti Blade component. AuthProvider adalah komponen pembungkus.
 *   - props = argumen komponen (di sini `children`, isi yang dibungkus ~ $slot di Blade).
 *   - useState = variabel yang kalau diubah (lewat setter) membuat komponen dirender ulang otomatis.
 *   - useEffect = kode yang dijalankan sesudah komponen tampil (atau saat daftar dependensi berubah). `[]` di akhir =
 *     hanya sekali saat pertama tampil. Fungsi yang di-return = kode pembersih saat komponen dilepas.
 *   - render ulang = fungsi komponen dipanggil lagi; JSX baru dibandingkan dengan yang lama dan hanya selisihnya yang berubah di layar.
 *
 * DAFTAR ISI
 *   - isMockMode      : cek apakah mode mock aktif.
 *   - AuthContextType : bentuk data yang dibagikan (user, session, loading, signOut).
 *   - AuthContext     : objek Context (tempat nilai disimpan).
 *   - AuthProvider    : komponen yang mengisi Context (state, sesi awal, pendengar perubahan, signOut).
 *   - useAuth         : hook untuk membaca Context; melempar galat bila dipakai di luar AuthProvider.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Untuk apa state `loading`, kenapa tidak cukup `user`?
 *   J: `user === null` punya dua arti: "belum selesai dicek" atau "memang belum login". Tanpa `loading`, halaman akan
 *      salah mengalihkan pengguna yang sebenarnya login ke halaman login sesaat setelah dibuka. `loading` true sampai
 *      sesi awal selesai dibaca.
 *   T: Apa fungsi flag `active` di dalam useEffect?
 *   J: Penanda "efek ini masih berlaku". Fungsi pembersih mengubahnya jadi false, sehingga hasil getSession yang
 *      datang terlambat (setelah komponen dilepas) tidak memanggil setState pada komponen yang sudah hilang.
 *   T: Kenapa setUser memakai keepUserIfUnchanged?
 *   J: Supabase mengirim event berulang dengan objek user baru walau orangnya sama; tanpa fungsi itu halaman yang
 *      bergantung pada `user` memuat ulang data dan isian form yang belum disimpan tertimpa (lihat src/lib/stableUser.ts).
 *   T: Apa yang terjadi bila blok try/finally di initSession dihapus?
 *   J: Jika getSession melempar galat, setLoading(false) tidak pernah jalan dan aplikasi macet di layar memuat.
 *      Tes tests/gel5AuthLifecycle.test.ts menjaga susunan try/finally ini.
 */

// Hook dan tipe dari React: createContext = membuat "wadah" nilai yang dibagikan ke komponen turunan; useContext = membaca
// wadah itu; useEffect = menjalankan kode sesudah tampil; useState = menyimpan state. `type ReactNode` = tipe TypeScript
// untuk "apa pun yang bisa dirender React" (teks, elemen, daftar), dipakai untuk props children. Kata `type` berarti impor
// ini hanya untuk pemeriksaan tipe dan hilang saat dikompilasi.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
// Klien Supabase tunggal untuk browser (dibuat di src/lib/supabase.ts). `supabase.auth` = modul autentikasi (login, sesi, logout).
import { supabase } from "@/lib/supabase";
// Tipe User dan Session dari Supabase. `import type` = hanya tipe, tidak ada kode yang dibawa ke hasil build.
import type { User, Session } from "@supabase/supabase-js";
// Data pengguna dan sesi palsu untuk mode mock (demo tanpa Supabase).
import { mockUser, mockSession } from "@/mocks/mockData";
// Fungsi pembanding: pakai objek user lama bila id dan updated_at sama, supaya referensi user tidak berubah sia-sia.
import { keepUserIfUnchanged } from "@/lib/stableUser";
// Menghapus draf dan penanda per-pengguna di sessionStorage/localStorage browser saat logout.
import { clearUserBrowserState } from "@/lib/signOutCleanup";

/**
 * Mengecek apakah aplikasi berjalan di mode mock.
 * Nilai kembali: true bila variabel env VITE_MOCK_MODE persis bernilai teks "true" (env Vite selalu berupa teks).
 * Efek samping: tidak ada. Dipanggil sebagai fungsi (bukan konstanta) supaya nilainya dibaca saat dibutuhkan.
 * `import.meta.env` = cara Vite membaca variabel lingkungan yang diawali VITE_ (mirip env() di Laravel, tetapi ditanam saat build).
 * Kalau diubah: mengubah pembanding menjadi truthy-check akan membuat nilai "false" (teks) ikut dianggap aktif.
 */
const isMockMode = () => import.meta.env.VITE_MOCK_MODE === "true";

/**
 * Bentuk data yang dibagikan oleh AuthContext.
 *   - user    : pengguna yang login, atau null bila belum login atau belum selesai dicek.
 *   - session : sesi Supabase (berisi access token dan masa berlaku), atau null.
 *   - loading : true selama sesi awal belum selesai dibaca.
 *   - signOut : fungsi asinkron untuk keluar akun.
 */
interface AuthContextType {
  user: User | null; // pengguna login dari Supabase Auth; null bila belum login
  session: Session | null; // sesi (token akses dan refresh) dari Supabase; null bila belum login
  loading: boolean; // true selama sesi awal belum selesai dibaca; halaman terproteksi menunggu nilai ini
  signOut: () => Promise<void>; // fungsi keluar akun; async karena memanggil Supabase
}

/**
 * Objek Context. Tipe generik `<AuthContextType | undefined>` berarti nilainya bisa data login atau undefined, dan nilai awal
 * undefined = "tidak ada penyedia". useAuth() memakai ini untuk mendeteksi pemakaian di luar AuthProvider.
 * Tidak diekspor: komponen lain tidak boleh membaca Context langsung, harus lewat useAuth().
 */
const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Komponen penyedia: menyimpan state login dan membagikannya ke semua komponen anak.
 * Props: children = pohon komponen yang dibungkus (di src/main.tsx berisi RouterProvider).
 * Nilai kembali: <AuthContext.Provider value={...}> yang membungkus children.
 * Langkah kerja:
 *   1. Siapkan tiga state (user, session, loading). Di mode mock, state awal langsung diisi pengguna demo.
 *   2. useEffect sekali saat pertama tampil: mode mock cukup mematikan loading; mode normal membaca sesi awal lewat
 *      getSession(), lalu mendaftarkan pendengar onAuthStateChange.
 *   3. Sediakan signOut().
 *   4. Render Provider dengan nilai { user, session, loading, signOut }. Setiap state berubah, semua pemakai useAuth() dirender ulang.
 * Kasus tepi: getSession gagal -> sesi dan user dikosongkan lalu loading dimatikan (blok finally). Efek dilepas
 * sebelum getSession selesai -> `active` false, hasilnya diabaikan.
 * Efek samping: memanggil Supabase Auth, mengubah URL (membuang token OAuth dari hash), menulis console.
 * Kalau diubah: menghapus `[]` dari dependensi useEffect membuat efek (dan langganan event) dibuat ulang tiap render.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  // useState<User | null>(...) : `<...>` = generics TypeScript (tipe nilai state). Argumen berbentuk fungsi `() => ...` = initializer
  // malas, hanya dijalankan sekali saat render pertama. `as unknown as User` = pemaksaan tipe: data mock bukan objek User
  // Supabase sungguhan, jadi TypeScript dipaksa menerimanya (aman karena hanya dipakai di mode demo).
  const [user, setUser] = useState<User | null>(() => isMockMode() ? (mockUser as unknown as User) : null);
  const [session, setSession] = useState<Session | null>(() => isMockMode() ? (mockSession as unknown as Session) : null); // sesi disimpan di state agar komponen ikut dirender ulang saat berubah; mode mock memakai sesi contoh
  // loading mulai true di mode normal (sesi belum dibaca) dan false di mode mock (pengguna demo sudah ada).
  const [loading, setLoading] = useState(!isMockMode());

  // Efek ini jalan sekali setelah AuthProvider pertama tampil (dependensi `[]` di akhir blok).
  useEffect(() => {
    if (isMockMode()) { // mode contoh: tidak memanggil Supabase sama sekali
      setLoading(false); // tidak perlu menunggu sesi; langsung dianggap selesai
      console.log('[Auth] Mock mode active — auto-logged in as demo user'); // log informasi untuk pengembang
      return; // hentikan efek: tidak ada langganan yang perlu dibersihkan
    }

    // `active` = penanda hidup efek ini. Diubah false oleh fungsi pembersih di bawah, agar proses async yang selesai terlambat
    // tidak mengubah state setelah komponen dilepas.
    let active = true;
    const initSession = async () => {
      try {
        // Padanan Laravel: membaca session login yang tersimpan. Supabase menyimpan sesi di localStorage browser; getSession()
        // mengembalikannya (atau null) dan menyegarkan token bila perlu. Destructuring bertingkat `{ data: { session } }` mengambil
        // langsung properti data.session dari objek hasil.
        const { data: { session } } = await supabase.auth.getSession();
        // Efek sudah dilepas selagi menunggu: jangan ubah state.
        if (!active) return;
        setSession(session); // simpan sesi dari Supabase (atau null)
        // setUser dengan fungsi (updater): React memberi nilai state sebelumnya (prev). `session?.user ?? null` = ambil user bila
        // session ada (`?.` aman bila null), kalau tidak pakai null (`??`).
        setUser((prev) => keepUserIfUnchanged(prev, session?.user ?? null));

        if (session?.user) { // bila ada sesi, catat bahwa sesi berhasil dipulihkan
          console.log('[Auth] Session recovered for user:', session.user.email); // log hanya untuk pengembang; berisi email, bukan token
        }
      } catch (err) { // galat membaca sesi (mis. jaringan putus)
        // Galat membaca sesi (misal jaringan putus): anggap belum login, jangan tampilkan galat ke pengguna.
        console.warn('[Auth] Session initialization failed:', err instanceof Error ? err.message : 'unknown');
        if (active) { // bila efek masih berlaku
          setSession(null); // anggap tidak ada sesi
          setUser(null); // anggap belum login
        }
      } finally {
        if (active) setLoading(false); // selesai memuat pada sukses maupun galat, sehingga halaman tidak macet di layar memuat
      }
    };

    // Jalankan pembacaan sesi awal. Tidak di-await karena useEffect tidak boleh async; state akan diperbarui sendiri saat selesai.
    initSession();

    // Daftarkan pendengar perubahan status login (login, logout, token diperbarui, dst.). Mirip event listener Login/Logout di
    // Laravel. Mengembalikan `subscription` yang dipakai untuk berhenti mendengar di fungsi pembersih.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session); // perbarui sesi pada setiap event: SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, USER_UPDATED
      // Event berulang (TOKEN_REFRESHED, SIGNED_IN saat tab difokuskan) untuk akun yang sama tidak mengganti
      // objek user, supaya halaman tidak memuat ulang data dan menghapus isian form yang belum disimpan.
      setUser((prev) => keepUserIfUnchanged(prev, session?.user ?? null));
      setLoading(false); // sesi sudah diketahui, jadi pemuatan selesai

      // Setelah login OAuth, token masuk lewat bagian hash URL (#access_token=...). Setelah ditangkap Supabase, hash dibuang dari
      // alamat (replaceState mengganti URL tanpa memuat ulang halaman) agar token tidak tertinggal di bilah alamat atau riwayat.
      if (event === 'SIGNED_IN' && window.location.hash.includes('access_token=')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search); // buang token OAuth dari alamat tanpa memuat ulang halaman
      }
    });

    // Fungsi pembersih useEffect: dijalankan saat AuthProvider dilepas. Menandai efek tidak aktif dan berhenti mendengar event.
    return () => {
      active = false; // tandai efek tidak berlaku lagi
      subscription.unsubscribe(); // berhenti mendengar event Supabase supaya tidak ada pendengar ganda
    };
  }, []); // dependensi kosong: langganan dibuat sekali saat AuthProvider tampil

  /**
   * Keluar akun.
   * Langkah: (1) hapus data per-pengguna di browser (clearUserBrowserState); (2) mode mock: kosongkan state saja;
   * (3) mode normal: supabase.auth.signOut() lalu pendengar onAuthStateChange mengosongkan user dan session.
   * Efek samping: menghapus sessionStorage/localStorage per-pengguna, memanggil Supabase Auth.
   * Kalau diubah: urutan clearUserBrowserState lebih dulu disengaja supaya draf akun lama tidak bocor ke akun berikutnya; tes
   * tests/authSignOutCleanup.test.ts menjaga pemanggilannya.
   */
  const signOut = async () => {
    clearUserBrowserState(); // hapus data per-pengguna di browser (draf, cache) lebih dulu supaya tidak bocor ke akun berikutnya
    if (isMockMode()) { // mode contoh: tidak ada sesi di server
      setUser(null); // kosongkan pengguna
      setSession(null); // kosongkan sesi
      return; // selesai tanpa memanggil Supabase
    }
    await supabase.auth.signOut(); // keluar akun di Supabase; setelah ini pendengar onAuthStateChange mengosongkan user dan session
  };

  // JSX di bawah: Provider membagikan objek `{ user, session, loading, signOut }` ke semua anak lewat prop `value`; `{children}`
  // = tempat isi yang dibungkus (mirip $slot di Blade). Catatan: objek `value` dibuat baru tiap render, jadi pemakai useAuth()
  // ikut dirender ulang tiap AuthProvider dirender ulang.
  return (
    <AuthContext.Provider value={{ user, session, loading, signOut }}>
      {/* Anak-anak komponen (seluruh aplikasi) dirender di dalam Provider, sehingga semuanya bisa memanggil useAuth. */}
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Hook untuk membaca data login dari komponen mana pun di bawah AuthProvider.
 * Nilai kembali: { user, session, loading, signOut }.
 * Galat: melempar Error bila dipanggil di luar AuthProvider (Context bernilai undefined), supaya salah pasang langsung ketahuan.
 * Contoh pemakaian: `const { user, loading } = useAuth();` lalu `if (loading) return <Spinner />`.
 * Kalau diubah: menghapus pemeriksaan `!ctx` membuat TypeScript memaksa kita menangani undefined di tiap pemakai.
 */
export function useAuth() {
  const ctx = useContext(AuthContext); // baca nilai Context dari Provider terdekat; undefined bila komponen berada di luar Provider
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider"); // pengaman: pemakaian di luar AuthProvider adalah kesalahan pemrograman, jadi dilempar galat yang jelas
  return ctx; // kembalikan { user, session, loading, signOut }
}

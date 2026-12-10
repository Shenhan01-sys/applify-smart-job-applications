/**
 * ============================================================================================================
 * authRedirect.ts  (src/lib/authRedirect.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Mengurus "kembali ke halaman semula setelah login" dengan aman. Contoh: pengguna yang belum login membuka /jobs,
 * dilempar ke /login?redirect=/jobs, lalu setelah login dikembalikan ke /jobs. Bagian pentingnya adalah safeRedirectPath():
 * ia memastikan alamat tujuan hanya berupa jalur DI DALAM aplikasi, supaya penyerang tidak bisa membuat tautan
 * seperti /login?redirect=//situs-jahat.com yang membawa pengguna ke situs lain sesudah login (celah yang disebut
 * open redirect). File tidak punya impor; ia hanya memakai API bawaan peramban (URL, sessionStorage).
 *
 * POSISI DI ALUR APPLIFY
 * Sisi "pintu masuk" aplikasi, bukan alur lamaran.
 *  - Rute terlindungi (src/routes/jobs.tsx, approvals.tsx, applications.tsx, dashboard.tsx, profile.tsx, settings.tsx,
 *    skill-radar.tsx) memanggil loginSearchWithRedirect(location) di `beforeLoad` bila sesi belum ada.
 *  - src/routes/login.tsx memvalidasi parameter ?redirect= lewat safeRedirectPath, menyimpannya sebelum login Google
 *    (rememberPostLoginRedirect), lalu menavigasi dengan navigateArgsForRedirect; clearPostLoginRedirect dipanggil di
 *    goAfterLogin agar sisa data lama bersih.
 *  - src/routes/auth.callback.tsx (halaman tempat Google mengembalikan pengguna) membaca tujuan tersimpan lewat
 *    consumePostLoginRedirect, lalu navigateArgsForRedirect.
 * Tes: tests/authRedirect.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Persis seperti `redirect()->intended('/dashboard')` di Laravel: middleware auth menyimpan URL yang dituju
 * (`url.intended` di session), lalu setelah login pengguna dikirim ke sana. Bedanya, di Laravel URL intended berasal dari
 * server, sedangkan di sini berasal dari query string yang bisa dipalsukan, sehingga wajib divalidasi. sessionStorage
 * di peramban berperan seperti session() Laravel, tetapi hidup di browser dan hilang saat tab ditutup.
 *
 * DAFTAR ISI
 * - NORMALIZE_BASE, AUTH_ROUTE_RE, POST_LOGIN_REDIRECT_KEY : konstanta pribadi.
 * - safeRedirectPath(raw)           : validasi ketat, kembalikan path aman atau undefined.
 * - loginSearchWithRedirect(loc)    : bangun objek search `{ redirect }` untuk pindah ke /login.
 * - navigateArgsForRedirect(raw)    : ubah path aman menjadi argumen navigate() TanStack Router.
 * - rememberPostLoginRedirect(raw)  : simpan tujuan di sessionStorage (untuk jalur OAuth Google).
 * - consumePostLoginRedirect()      : baca sekali lalu hapus tujuan tersimpan.
 * - clearPostLoginRedirect()        : hapus tujuan tersimpan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa tidak cukup memeriksa bahwa teks diawali "/"?
 * J: "//evil.com" juga diawali "/" tetapi peramban menafsirkannya sebagai alamat situs lain tanpa skema. Backslash
 *    ("/\evil.com") dan karakter kontrol seperti tab atau baris baru juga diperlakukan peramban sebagai pemisah. Selain itu
 *    "/a/..//evil.com" tampak aman, tetapi setelah titik-titik dibuang peramban menjadi "//evil.com". Maka hasil parsing
 *    `new URL` diperiksa ulang, termasuk versi yang sudah didekode.
 * T: Kenapa /login dan /auth ditolak sebagai tujuan?
 * J: Mencegah putaran tanpa akhir (login lalu kembali ke login). Tujuan semacam itu dibuang, dan pengguna jatuh ke /dashboard.
 * T: Kenapa memakai sessionStorage, bukan hanya query string?
 * J: Login Google meninggalkan aplikasi lalu kembali ke /auth/callback; parameter ?redirect= di halaman login tidak ikut
 *    kembali. sessionStorage bertahan selama tab yang sama masih terbuka, jadi tujuan bisa dibaca lagi di halaman callback.
 */

// Alamat dasar PALSU yang hanya dipakai sebagai pijakan saat mem-parse jalur relatif dengan `new URL(jalur, dasar)`.
// ".local" bukan situs sungguhan dan tidak pernah dikunjungi. Kalau hasil parsing punya origin lain, berarti jalurnya mencoba
// kabur ke situs lain, dan ditolak.
const NORMALIZE_BASE = "https://applify.local";
// Regex penanda halaman autentikasi: ^ awal teks; \/ garis miring pertama; (?:login|auth) kata "login" atau "auth" (tanda ?:
// berarti kelompok tanpa menangkap); (?:[/?#]|$) lalu salah satu dari "/", "?", "#" atau akhir teks. Flag i = abaikan
// huruf besar kecil. Cocok: /login, /login?x=1, /auth/callback. Tidak cocok: /loginx, /authors.
const AUTH_ROUTE_RE = /^\/(?:login|auth)(?:[/?#]|$)/i;
// Kunci (nama laci) di sessionStorage tempat tujuan pasca-login disimpan. Berawalan "applify:" agar tidak bentrok dengan kunci lain.
const POST_LOGIN_REDIRECT_KEY = "applify:post-login-redirect";

/**
 * safeRedirectPath: satpam alamat tujuan. Hanya meloloskan jalur internal aplikasi yang aman.
 *
 * Parameter: raw bertipe `unknown` (nilai dari query string atau sessionStorage, bisa apa saja).
 * Nilai kembali: jalur yang sudah dirapikan spasinya (mis. "/jobs?cari=qa#top") atau undefined bila ditolak.
 *
 * Langkah kerja
 * 1. Bukan teks -> tolak.
 * 2. Buang spasi di kedua ujung; wajib diawali "/".
 * 3. Tolak awalan "//" (alamat tanpa skema) dan "/\" (backslash dianggap garis miring oleh peramban).
 * 4. Tolak karakter kontrol (kode U+0000 sampai U+001F), karakter DEL (U+007F), dan backslash di mana pun.
 * 5. Tolak bila langsung menunjuk /login atau /auth (AUTH_ROUTE_RE).
 * 6. Parse dengan `new URL(trimmed, NORMALIZE_BASE)` dan dekode pathname dengan decodeURIComponent; gagal parse -> tolak.
 * 7. Origin hasil parse harus tetap NORMALIZE_BASE (tidak lompat ke situs lain).
 * 8. Periksa lagi pathname hasil parse DAN versi terdekode: tidak boleh diawali "//", tidak boleh mengandung backslash,
 *    tidak boleh menunjuk /login atau /auth.
 * 9. Lolos semua -> kembalikan teks yang sudah di-trim (bukan hasil parse), sehingga query dan hash tetap utuh.
 *
 * Kasus tepi: "/%2F/evil.com" ditolak karena versi terdekodenya diawali "//". "/%6Cogin" ditolak karena terdekode menjadi "/login".
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus langkah 6-8 membuka kembali celah dot-segment dan penyandian persen. Menghapus langkah 5 menimbulkan
 * kemungkinan loop login. Catatan: pemeriksaan "/\" di langkah 3 sebenarnya sudah tercakup langkah 4 (backslash di mana pun),
 * jadi dobel tetapi tidak berbahaya.
 */
/**
 * Validasi jalur pengalihan internal setelah login (`47.6 FE-18`).
 * Menerima hanya path relatif aplikasi (diawali `/` tunggal, bukan `//`, bukan `/\`, dan bukan `/login` atau `/auth`)
 * untuk mencegah open redirect dan loop pengalihan.
 *
 * Pemeriksaan awal hanya melihat teks mentah, padahal peramban membuang dot-segment: `/./\evil.com` atau `/a/..//evil.com`
 * berubah menjadi path `//evil.com`. Karena itu hasil normalisasi `URL` (juga bentuk yang sudah didekode) diperiksa lagi.
 */
export function safeRedirectPath(raw: unknown): string | undefined {
  // Type guard: `typeof raw !== "string"` mempersempit tipe `unknown` menjadi string untuk baris-baris berikutnya.
  if (typeof raw !== "string") return undefined;
  // Rapikan teks.
  const trimmed = raw.trim();
  // Harus diawali "/" (jalur di dalam aplikasi).
  if (!trimmed.startsWith("/")) return undefined;
  // Dua awalan berbahaya: "//" = alamat tanpa skema (//evil.com), "/\\" = di dalam kode "\\" adalah satu karakter backslash.
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return undefined;
  // Regex: [ ... ] = satu karakter dari kelompok ini: \u0000-\u001f (semua karakter kontrol: tab, baris baru, dst.), \u007f (DEL),
  // dan \\ (satu backslash). Peramban membuang tab dan baris baru dari URL, sehingga "/\t/evil.com" bisa menjadi "//evil.com".
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return undefined;
  // Jangan kembali ke halaman login atau auth (hindari putaran tanpa akhir).
  if (AUTH_ROUTE_RE.test(trimmed)) return undefined;
  // `let` tanpa nilai awal + try/catch: new URL dan decodeURIComponent bisa melempar galat (mis. "%E0%A4%A" bukan penyandian
  // sah), jadi dibungkus agar galat berubah menjadi penolakan, bukan membuat aplikasi crash.
  let normalized: URL;
  let decodedPath: string; // jalur setelah didekode
  try { // new URL dan decodeURIComponent bisa melempar galat
    // Parse jalur terhadap alamat dasar palsu.
    normalized = new URL(trimmed, NORMALIZE_BASE);
    // Dekode path (menangkap %2f dan sejenisnya).
    decodedPath = decodeURIComponent(normalized.pathname);
  } catch { // jalur rusak
    // Tolak.
    return undefined;
  }
  // Origin = skema + host + port. Kalau berbeda dari alamat dasar palsu, jalurnya mengarah ke luar aplikasi.
  if (normalized.origin !== NORMALIZE_BASE) return undefined;
  // Periksa dua bentuk path: yang sudah dinormalisasi URL (titik-titik "./" dan "../" sudah diselesaikan) dan versi
  // terdekode (%2F menjadi "/", %6C menjadi "l", dst.). `for...of` melewati keduanya satu per satu.
  for (const path of [normalized.pathname, decodedPath]) {
    // Tolak path berawalan "//", memuat "\" atau menuju halaman auth, baik versi mentah maupun terdekode.
    if (path.startsWith("//") || path.includes("\\") || AUTH_ROUTE_RE.test(path)) return undefined;
  }
  // Lolos semua pemeriksaan: kembalikan jalur asli.
  return trimmed;
}

/**
 * loginSearchWithRedirect: membuat objek query untuk berpindah ke /login sambil mengingat halaman asal.
 *
 * Parameter: location = objek lokasi dari TanStack Router (`beforeLoad({ location })`) dengan tiga properti opsional:
 * href (alamat lengkap relatif, mis. "/jobs?cari=qa"), pathname ("/jobs"), searchStr ("?cari=qa"). Tipe di-inline
 * (ditulis langsung di tanda kurung, bukan interface bernama) karena hanya dipakai di sini.
 * Nilai kembali: `{ redirect: "/jobs?cari=qa" }` bila alamat asal aman, atau `{}` bila tidak. Objek ini diteruskan sebagai
 * `search` pada `redirect({ to: "/login", search: ... })`, jadi hasilnya menjadi /login?redirect=/jobs?cari=qa.
 *
 * Langkah kerja
 * 1. Pilih kandidat: `href` bila berupa teks yang diawali "/", selain itu gabungan pathname + searchStr.
 * 2. Saring lewat safeRedirectPath.
 * 3. Lolos -> `{ redirect }`; tidak -> `{}` (halaman login tanpa tujuan, pengguna akan ke /dashboard sesudah login).
 *
 * Efek samping: tidak ada. Kalau diubah: bila safeRedirectPath dilewati, query ?redirect= dari rute terlindungi tetap
 * divalidasi lagi di login.tsx, tetapi lapisan pertama ini hilang.
 */
/** Bangun query search untuk redirect ke `/login` dari lokasi rute terlindungi. */
export function loginSearchWithRedirect(location?: {
  href?: string; // alamat lengkap (jalur dan query)
  pathname?: string; // jalur
  searchStr?: string; // bagian query
}): { redirect?: string } {
  // `?.` (optional chaining) = bila location undefined, hasilnya undefined tanpa galat. `??` mengganti undefined dengan "".
  const candidate =
    typeof location?.href === "string" && location.href.startsWith("/") // pakai href bila diawali "/"
      ? location.href // nilai href
      : `${location?.pathname ?? ""}${location?.searchStr ?? ""}`; // selain itu gabungan jalur dan query
  // Saring dengan safeRedirectPath.
  const redirect = safeRedirectPath(candidate);
  // Shorthand `{ redirect }` sama dengan `{ redirect: redirect }`.
  return redirect ? { redirect } : {};
}

/**
 * navigateArgsForRedirect: mengubah jalur aman (teks) menjadi argumen untuk `navigate()` milik TanStack Router.
 *
 * TanStack Router tidak mau menerima "/jobs?cari=qa#top" sebagai satu teks; ia minta bagian-bagiannya terpisah:
 * `{ to: "/jobs", search: { cari: "qa" }, hash: "top" }`. Fungsi ini memecahnya.
 *
 * Parameter: raw (unknown), divalidasi ulang oleh safeRedirectPath. Nilai kembali: objek argumen, atau null bila tidak aman.
 * Langkah kerja: (1) validasi, (2) parse dengan URL, (3) `to` = pathname, `search` = semua parameter query dijadikan objek
 * (hanya bila ada), `hash` = hash tanpa tanda "#" (hanya bila ada).
 * Kasus tepi: parameter query yang namanya kembar hanya menyisakan nilai terakhir (Object.fromEntries menimpa).
 * Efek samping: tidak ada. Kalau diubah: bila `hash.slice(1)` diganti `hash`, tujuan akan memuat "##top" karena router
 * menambahkan "#" sendiri.
 */
/** Ubah path internal yang aman menjadi objek navigasi TanStack Router. */
export function navigateArgsForRedirect(raw: unknown): { to: string; search?: Record<string, string>; hash?: string } | null {
  // Saring jalur dengan safeRedirectPath.
  const safeNext = safeRedirectPath(raw);
  // Tidak aman: null.
  if (!safeNext) return null;
  // Parse jalur yang sudah aman.
  const u = new URL(safeNext, "https://applify.local");
  // Spread bersyarat: `...(kondisi ? { kunci } : {})` menambahkan properti hanya bila kondisi benar. Kalau tidak ada query,
  // properti `search` tidak ada sama sekali (bukan `search: {}`).
  return {
    to: u.pathname, // jalur halaman
    ...(u.search ? { search: Object.fromEntries(u.searchParams.entries()) } : {}), // query dijadikan objek bila ada
    ...(u.hash ? { hash: u.hash.slice(1) } : {}), // hash tanpa tanda "#" bila ada
  };
}

/**
 * rememberPostLoginRedirect: menyimpan tujuan pasca-login di sessionStorage sebelum pengguna dikirim ke Google.
 *
 * Latar belakang: sessionStorage adalah penyimpanan kecil di peramban (pasangan kunci-nilai) yang hidup selama tab yang
 * sama masih terbuka. Login Google (OAuth) membawa pengguna keluar ke Google lalu kembali ke /auth/callback; nilai
 * di sessionStorage tetap ada sepanjang perjalanan itu.
 *
 * Parameter: raw = tujuan mentah (divalidasi). Nilai kembali: void (tidak ada).
 * Langkah kerja: (1) di lingkungan tanpa `window` (mis. pengujian Node) langsung keluar; (2) bila tujuan aman, simpan;
 * bila tidak aman, hapus sisa nilai lama agar tidak salah arah. (3) Seluruh blok dibungkus try/catch kosong karena
 * sessionStorage bisa melempar galat (mode privat tertentu atau penyimpanan diblokir) dan itu tidak boleh menggagalkan login.
 * Efek samping: menulis atau menghapus satu entri sessionStorage.
 * Kalau diubah: bila validasi dilepas, tujuan palsu bisa tersimpan; consumePostLoginRedirect akan memvalidasinya lagi saat dibaca.
 */
/** Simpan tujuan pasca-login di sessionStorage agar jalur OAuth (/auth/callback) ikut mempertahankannya. */
export function rememberPostLoginRedirect(raw: unknown): void {
  // `typeof window === "undefined"` aman dipakai walau `window` tidak ada: typeof tidak melempar galat untuk nama yang belum didefinisikan.
  if (typeof window === "undefined") return;
  try { // sessionStorage bisa melempar galat
    // Saring jalur.
    const safe = safeRedirectPath(raw);
    // Aman: simpan untuk dipakai setelah login.
    if (safe) window.sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, safe);
    // Tidak aman: hapus yang lama.
    else window.sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
  } catch {} // galat penyimpanan diabaikan
}

/**
 * consumePostLoginRedirect: membaca tujuan pasca-login yang disimpan sebelum OAuth, lalu langsung menghapusnya ("consume" =
 * sekali pakai). Dipakai di src/routes/auth.callback.tsx.
 *
 * Nilai kembali: jalur aman (string) atau undefined bila tidak ada, tidak aman, atau sessionStorage tidak bisa diakses.
 * Langkah kerja: (1) ambil nilai, (2) hapus entri (agar login berikutnya tidak memakai tujuan basi), (3) validasi ulang
 * dengan safeRedirectPath karena isi sessionStorage bisa diubah lewat alat pengembang.
 * Efek samping: menghapus satu entri sessionStorage. Kalau diubah: bila baris removeItem dihapus, tujuan lama bisa terpakai
 * lagi pada login berikutnya di tab yang sama.
 */
/** Baca sekali dan bersihkan tujuan pasca-login yang disimpan sebelum OAuth. */
export function consumePostLoginRedirect(): string | undefined {
  // Di server (tanpa window): tidak ada.
  if (typeof window === "undefined") return undefined;
  try { // sessionStorage bisa melempar galat
    // Baca jalur tersimpan.
    const val = window.sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
    // Hapus supaya hanya dipakai sekali.
    window.sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
    // Saring lagi sebelum dipakai.
    return safeRedirectPath(val);
  } catch { // galat akses penyimpanan
    // Tidak ada jalur.
    return undefined;
  }
}

/**
 * clearPostLoginRedirect: menghapus tujuan pasca-login tersimpan tanpa membacanya. Dipanggil di login.tsx (goAfterLogin)
 * sebelum menavigasi. Dugaan tujuannya (tidak tercatat di kode): supaya sisa tujuan dari percobaan login Google yang
 * dibatalkan tidak terbawa ke login berikutnya. Efek samping: menghapus satu entri sessionStorage. Galat penyimpanan
 * ditelan diam-diam (blok catch kosong).
 */
export function clearPostLoginRedirect(): void {
  // Di server: tidak ada yang dihapus.
  if (typeof window === "undefined") return;
  try { // sessionStorage bisa melempar galat
    // Hapus jalur tersimpan.
    window.sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
  } catch {} // galat penyimpanan diabaikan
}

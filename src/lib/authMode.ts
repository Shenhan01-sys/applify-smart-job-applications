/*
 * =====================================================================================================
 * authMode.ts : mengingat apakah pengguna tadi di formulir "masuk" atau "daftar" sebelum login OAuth
 * =====================================================================================================
 *
 * PERAN FILE
 * Login lewat Google/LinkedIn memindahkan browser ke situs penyedia, lalu kembali ke /auth/callback. Kalau terjadi
 * galat di sana, halaman galat punya tombol "kembali". Tanpa catatan, tombol itu tidak tahu pengguna tadi memilih
 * formulir Masuk atau Daftar. File ini menyimpan satu nilai kecil ("masuk" atau "daftar") di sessionStorage
 * sebelum pindah ke penyedia, membacanya saat kembali, lalu menghapusnya setelah login berhasil.
 * Tidak ada import dari React supaya bisa dites dengan `node --test` (alasan ini tertulis di komentar lama di bawah).
 *
 * POSISI DI ALUR APPLIFY
 *   - src/routes/login.tsx          : memanggil rememberAuthMode(isSignUp ? "daftar" : "masuk") sesaat sebelum
 *                                     supabase.auth.signInWithOAuth() untuk Google dan LinkedIn.
 *   - src/routes/auth.callback.tsx  : memanggil recallAuthMode() lalu backSearchFor() untuk tombol kembali, dan
 *                                     clearAuthMode() setelah sesi berhasil dibaca.
 *   Tes: tests/loginOnboarding.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * sessionStorage mirip `session()` di Laravel, tetapi disimpan di browser (bukan di server), dan hilang ketika tab
 * ditutup. Pola remember/recall/clear mirip session()->put(), session()->get(), dan session()->forget().
 * Fungsi-fungsi di sini setara dengan helper kecil yang membungkus session() agar tidak error bila sesi tidak tersedia.
 *
 * DAFTAR ISI
 *   - AuthMode           : tipe "masuk" | "daftar".
 *   - AUTH_MODE_KEY      : nama kunci di sessionStorage.
 *   - StorageLike        : bentuk minimal objek penyimpanan (agar tes bisa memakai penyimpanan palsu).
 *   - defaultStorage     : mengambil sessionStorage dengan aman.
 *   - rememberAuthMode   : simpan mode.
 *   - recallAuthMode     : baca mode (null bila tidak ada atau nilainya aneh).
 *   - clearAuthMode      : hapus mode.
 *   - backSearchFor      : ubah mode menjadi parameter URL untuk tombol kembali.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa sessionStorage, bukan localStorage atau cookie?
 *   J: sessionStorage terikat ke satu tab dan hilang saat tab ditutup, cocok untuk catatan sementara selama satu
 *      proses login. localStorage menyimpan permanen sehingga bisa membawa mode lama ke kunjungan berikutnya (itu
 *      sebabnya ada clearAuthMode). Cookie ikut terkirim ke server pada setiap request, padahal datanya hanya
 *      perlu di browser.
 *   T: Apa yang terjadi bila browser memblokir penyimpanan (mode privat)?
 *   J: Semua fungsi dibungkus try/catch. Menyimpan gagal diam-diam, membaca mengembalikan null, dan tombol kembali
 *      memakai /login biasa. Login tetap berjalan.
 *   T: Kenapa recallAuthMode memeriksa value === "masuk" || value === "daftar"?
 *   J: Isi sessionStorage bisa saja diubah pengguna atau sisa versi lama. Hanya dua nilai yang dikenal yang diterima;
 *      selain itu dianggap tidak ada.
 */

/**
 * Mode halaman masuk terakhir ("masuk" atau "daftar") saat tombol Google atau LinkedIn ditekan.
 * Disimpan di sessionStorage tab ini, supaya halaman galat /auth/callback bisa mengembalikan pengguna
 * ke formulir yang sama. Tanpa impor React, supaya bisa dites dengan `node --test`.
 */

// Union type (tipe gabungan): variabel bertipe AuthMode hanya boleh bernilai tepat salah satu dari dua teks ini.
// Seperti enum di PHP 8.1 / Laravel, tetapi hanya dicek saat kompilasi (compiler menolak teks lain).
export type AuthMode = "masuk" | "daftar";

// Kunci (key) di sessionStorage. Dipisah jadi konstanta supaya tidak salah ketik di tiga fungsi di bawah.
const AUTH_MODE_KEY = "applify_auth_mode";

// Kontrak minimal "tempat penyimpanan" yang kita butuhkan: ambil, simpan, hapus.
// sessionStorage bawaan browser cocok dengan bentuk ini. Dengan kontrak sendiri, tes bisa menyuntikkan objek palsu
// (lihat memoryStorage di tests/loginOnboarding.test.ts) tanpa browser.
// Mirip interface/kontrak di Laravel yang bisa diganti implementasinya (contoh: fake di test).
interface StorageLike {
  getItem(key: string): string | null; // baca nilai kunci
  setItem(key: string, value: string): void; // simpan nilai kunci
  removeItem(key: string): void; // hapus nilai kunci
}

/**
 * Mengambil sessionStorage browser secara aman.
 * Nilai kembali: objek sessionStorage, atau null bila tidak ada (misal dijalankan di Node saat tes, tempat
 * `sessionStorage` tidak didefinisikan) atau bila browser melempar error saat mengaksesnya (kebijakan privasi
 * tertentu membuat sekadar menyentuh `sessionStorage` melempar SecurityError).
 * `typeof sessionStorage === "undefined"` dipakai (bukan `sessionStorage === undefined`) karena `typeof` aman
 * dipakai pada variabel yang belum dideklarasikan, sedangkan membandingkan langsung akan melempar ReferenceError.
 * Kalau diubah: bila try/catch dibuang, halaman login bisa crash di browser yang memblokir penyimpanan.
 */
function defaultStorage(): StorageLike | null {
  try { // sessionStorage bisa melempar galat (mode privat)
    // Di server (tanpa sessionStorage): null; selain itu sessionStorage.
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch { // galat akses penyimpanan
    // Tidak ada penyimpanan.
    return null;
  }
}

/*
 * rememberAuthMode
 * Parameter: mode = "masuk" atau "daftar"; storage = penyimpanan pengganti (opsional, dipakai tes).
 * Nilai kembali: void (tidak ada). Efek samping: menulis satu entri di sessionStorage tab ini.
 * Langkah: (1) pilih penyimpanan: argumen `storage` bila ada, kalau tidak sessionStorage bawaan; (2) bila hasilnya
 * null, `?.` membuat pemanggilan setItem dilewati tanpa error; (3) setItem menimpa nilai lama.
 * `a ?? b` (nullish coalescing) = pakai b hanya bila a bernilai null atau undefined.
 * `x?.setItem(...)` (optional chaining) = bila x null/undefined, seluruh ekspresi menjadi undefined, tidak melempar.
 * Kalau diubah: bila AUTH_MODE_KEY diganti, nilai yang disimpan oleh versi lama tidak terbaca lagi (dan tes gagal).
 */
/** Catat mode yang dipakai sebelum browser pindah ke penyedia. Penyimpanan tertutup tidak menghentikan masuk. */
export function rememberAuthMode(mode: AuthMode, storage?: StorageLike | null): void {
  try { // penyimpanan bisa melempar galat
    // Simpan mode (storage yang diberikan, atau bawaan).
    (storage ?? defaultStorage())?.setItem(AUTH_MODE_KEY, mode);
  } catch { // penyimpanan tertutup
    /* penyimpanan tertutup (mode privat): tombol kembali nanti memakai /login biasa */
  }
}

/**
 * Membaca mode yang tadi disimpan.
 * Parameter: storage = penyimpanan pengganti (opsional, untuk tes).
 * Nilai kembali: "masuk", "daftar", atau null bila tidak ada, nilainya bukan salah satu dari dua itu, atau
 * penyimpanan tidak bisa dibaca.
 * Efek samping: tidak ada (hanya membaca).
 * Catatan TypeScript: setelah pemeriksaan `value === "masuk" || value === "daftar"`, compiler menyempit
 * (narrowing) tipe `value` menjadi AuthMode, sehingga tidak perlu casting `as AuthMode`.
 * Kalau diubah: bila pemeriksaan dua nilai itu dihapus, teks sembarang di sessionStorage ikut diterima sebagai mode.
 */
export function recallAuthMode(storage?: StorageLike | null): AuthMode | null {
  try { // penyimpanan bisa melempar galat
    // Baca mode tersimpan.
    const value = (storage ?? defaultStorage())?.getItem(AUTH_MODE_KEY);
    // Hanya "masuk" atau "daftar" yang sah; selain itu null.
    return value === "masuk" || value === "daftar" ? value : null;
  } catch { // galat akses penyimpanan
    // null.
    return null;
  }
}

/*
 * clearAuthMode : menghapus entri AUTH_MODE_KEY dari sessionStorage (efek samping). Dipanggil oleh
 * src/routes/auth.callback.tsx tepat setelah sesi Supabase berhasil terbaca. Kegagalan akses penyimpanan diabaikan.
 * Kalau diubah: bila fungsi ini tidak dipanggil lagi, mode lama menetap selama tab terbuka dan bisa memengaruhi
 * tombol kembali pada galat login berikutnya di tab yang sama.
 */
/** Hapus penanda setelah masuk berhasil, supaya kunjungan berikutnya tidak membawa mode lama. */
export function clearAuthMode(storage?: StorageLike | null): void {
  try { // penyimpanan bisa melempar galat
    // Hapus mode tersimpan.
    (storage ?? defaultStorage())?.removeItem(AUTH_MODE_KEY);
  } catch { // penyimpanan tertutup
    /* abaikan: tidak ada yang perlu dipulihkan */
  }
}

/*
 * backSearchFor : mengubah mode menjadi objek "search params" untuk komponen <Link> TanStack Router.
 * Parameter: mode = hasil recallAuthMode() (boleh null). Nilai kembali: { mode: "daftar" } atau objek kosong {}.
 * Dipakai di src/routes/auth.callback.tsx sebagai `search={backSearch}`, sehingga tautan kembali menjadi
 * /login?mode=daftar untuk pengguna yang tadi mendaftar, dan /login biasa untuk yang lain.
 * Tipe kembali `{ mode?: "daftar" }`: properti mode boleh tidak ada, dan kalau ada nilainya hanya "daftar".
 * Kalau diubah: mengembalikan { mode: "masuk" } untuk mode masuk akan menambah ?mode=masuk di URL, padahal
 * validateSearch di src/routes/login.tsx hanya menerima ?mode=daftar (nilai lain dibuang).
 */
/** Parameter pencarian untuk tombol kembali: asal daftar membawa ?mode=daftar, selain itu tanpa parameter. */
export function backSearchFor(mode: AuthMode | null): { mode?: "daftar" } {
  // Mode "daftar": kembali ke login dengan mode daftar; selain itu objek kosong.
  return mode === "daftar" ? { mode: "daftar" } : {};
}

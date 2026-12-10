/**
 * resetPasswordGuard.ts: fungsi murni pendeteksi "apakah URL ini berasal dari tautan pemulihan kata sandi".
 *
 * PERAN
 * Halaman /reset-password hanya boleh dipakai pengguna yang datang lewat tautan email "lupa kata sandi" dari
 * Supabase Auth. File ini menjawab pertanyaan itu dari bentuk URL: adakah penanda recovery di hash (`#...`) atau
 * di query string (`?...`)? Fungsinya murni (tanpa efek samping, tanpa akses jaringan), jadi mudah dites.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh `src/routes/reset-password.tsx` di dalam `useEffect` saat halaman dibuka. Hasilnya digabung dengan
 * event `PASSWORD_RECOVERY` dari `supabase.auth.onAuthStateChange` (lihat `src/lib/supabase.ts`). Bila tidak ada
 * penanda dan tidak ada event, halaman menampilkan keadaan "invalid" dan pengguna tidak bisa mengganti kata sandi.
 * Tes: `tests/gel6FrontendHardening.test.ts`.
 *
 * ANALOGI LARAVEL
 * Mirip pengecekan token pada tautan "reset password" bawaan Laravel (`password_resets`): rute reset hanya valid
 * bila URL membawa token. Bedanya, di sini yang diperiksa hanya BENTUK URL; pemeriksaan token yang sebenarnya
 * dilakukan Supabase Auth saat sesi recovery dibuat.
 *
 * DAFTAR ISI
 * - `hasRecoveryUrlParams`: true bila URL memuat penanda recovery.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Bukankah cukup dicek token saja? Kenapa ada guard ini?"
 *    Pengguna yang sudah login biasa punya sesi, lalu bisa mengetik /reset-password langsung dan mengganti kata
 *    sandi tanpa melewati alur recovery. Guard ini menolak kasus itu (sesi saja tidak cukup, harus ada penanda).
 * 2. "Apakah fungsi ini memverifikasi token-nya?"
 *    Tidak. Ia hanya mendeteksi keberadaan penanda. Keaslian token diperiksa Supabase di server; tanpa token
 *    sah, `updateUser({ password })` tetap ditolak.
 * 3. "Kenapa hash dan query dua-duanya diperiksa?"
 *    Supabase bisa mengirim data recovery lewat hash (alur implicit: `#access_token=...&type=recovery`) atau lewat
 *    query (alur PKCE: `?code=...`, atau tautan OTP: `?token_hash=...&type=recovery`). Alasan versi mana yang
 *    dipakai bergantung konfigurasi proyek Supabase dan tidak tercatat di kode.
 */

/**
 * Rincian hasRecoveryUrlParams (komentar tambahan; penjelasan singkat aslinya ada di blok tepat di bawah ini). *
 * Parameter:
 * - `hrefOrParts`: objek `{ search?, hash? }`, biasanya diisi `window.location.search` dan `window.location.hash`.
 *   Keduanya opsional; undefined dianggap string kosong.
 *
 * Nilai kembali: `true` bila ada penanda recovery, `false` bila tidak ada.
 *
 * Langkah kerja:
 * 1. Buang awalan `#` dari hash dan awalan `?` dari search, supaya nama parameter pertama tidak ikut membawa
 *    tanda itu.
 * 2. Urai keduanya menjadi `URLSearchParams` (objek bawaan browser untuk membaca `a=1&b=2`).
 * 3. `type=recovery` di hash ATAU di query langsung dianggap valid.
 * 4. Adanya parameter `token_hash` atau `code` di query juga dianggap valid.
 * 5. Selain itu `false`.
 *
 * Kasus tepi: hash `#access_token=abc&type=signup` (tautan konfirmasi pendaftaran) menghasilkan `false`
 * karena `type`-nya bukan recovery. Parameter `access_token` saja tanpa `type=recovery` juga TIDAK dihitung,
 * walau komentar lama di blok bawah menyebutnya (kode hanya memeriksa `type`, `token_hash`, dan `code`).
 *
 * Efek samping: tidak ada.
 *
 * Kalau diubah: menghapus baris `code`/`token_hash` membuat tautan alur PKCE/OTP ditolak (pengguna sah melihat
 * "tautan tidak valid"). Mengubah `return false` menjadi `true` melumpuhkan guard: siapa pun yang membuka
 * /reset-password bisa melihat formulir ganti kata sandi.
 */
/**
 * Penjaga rute /reset-password (47.6 FE-13):
 * Hanya mengizinkan pemulihan kata sandi bila ada penanda recovery di URL (hash `type=recovery` / `access_token`
 * atau query `code=` / `token_hash=` / `type=recovery`) atau event `PASSWORD_RECOVERY` dari Supabase Auth.
 * Sesi login biasa yang langsung membuka `/reset-password` tanpa tautan pemulihan ditolak agar tidak bisa
 * mengganti kata sandi tanpa melewati alur recovery.
 */
export function hasRecoveryUrlParams(hrefOrParts: { search?: string; hash?: string }): boolean {
  // `?? ""` memberi string kosong bila properti tidak diisi; `.replace(/^#/, "")` membuang SATU tanda `#` di
  // awal saja (`^` = awal teks). Hasilnya mis. "access_token=abc&type=recovery".
  const hash = (hrefOrParts.hash ?? "").replace(/^#/, "");
  // Sama untuk query string: "?code=xyz" menjadi "code=xyz".
  const search = (hrefOrParts.search ?? "").replace(/^\?/, "");
  // URLSearchParams mengurai pasangan nama=nilai yang dipisah `&`, mirip `$request->query()` di Laravel.
  const hashParams = new URLSearchParams(hash);
  const searchParams = new URLSearchParams(search); // parameter di bagian query
  // Penanda utama: type=recovery, di hash (alur implicit) atau di query (alur OTP).
  if (hashParams.get("type") === "recovery" || searchParams.get("type") === "recovery") return true;
  // Penanda lain: `token_hash` (tautan OTP) atau `code` (alur PKCE). `.has()` hanya mengecek keberadaan nama,
  // nilainya tidak diperiksa.
  if (searchParams.has("token_hash") || searchParams.has("code")) return true;
  return false; // bukan tautan pemulihan
}

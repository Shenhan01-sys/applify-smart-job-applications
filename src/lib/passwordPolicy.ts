/**
 * =====================================================================================================
 * passwordPolicy.ts : aturan kata sandi baru (minimal 8 karakter, ada huruf dan angka) di sisi browser
 * =====================================================================================================
 *
 * PERAN FILE
 * Memeriksa kata sandi SEBELUM dikirim ke Supabase Auth, agar pengguna langsung melihat pesan yang jelas.
 * Aturannya sengaja disamakan dengan pengaturan Supabase Auth. Pemeriksaan di browser hanya kenyamanan:
 * server tetap penentu akhir, jadi kata sandi lemah tetap ditolak di server walau lolos di sini.
 *
 * POSISI DI ALUR APPLIFY
 *   src/routes/login.tsx          : dipakai HANYA pada mode daftar (isSignUp), bukan saat masuk.
 *   src/routes/reset-password.tsx : dipakai saat pengguna membuat sandi baru.
 *   src/lib/authErrors.ts         : memakai PASSWORD_POLICY_MESSAGE untuk galat `weak_password` dari Supabase,
 *                                    sehingga pesan di klien dan pesan dari server memakai teks yang sama.
 *   Tes: tests/passwordPolicy.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip aturan validasi `'password' => ['required', Password::min(8)->letters()->numbers()]` pada FormRequest.
 * Bedanya validasi ini berjalan di browser (JavaScript), sedangkan versi Laravel berjalan di server.
 *
 * DAFTAR ISI
 *   PASSWORD_MIN_LENGTH, PASSWORD_POLICY_MESSAGE, PASSWORD_POLICY_HINT : konstanta aturan dan teks
 *   HAS_LETTER, HAS_DIGIT       : dua regex pemeriksa
 *   isPasswordPolicyMet()       : true bila sandi memenuhi aturan
 *   passwordPolicyError()       : pesan galat atau null
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa aturan ini tidak dipakai saat masuk (login)?"
 *    Jawab: pengguna lama masih punya sandi 6 karakter. Memblokir mereka di klien membuat mereka tidak bisa masuk.
 *    Aturan baru hanya untuk membuat atau mengganti sandi.
 * 2. "Kalau browser mengizinkan sandi lemah, apakah aman?"
 *    Jawab: ya, karena Supabase Auth menegakkan aturan yang sama di server. Pemeriksaan di sini hanya mempercepat umpan balik.
 * 3. "Kenapa huruf non-Latin (mis. é) tidak dihitung sebagai huruf?"
 *    Jawab: pola `[A-Za-z]` sengaja hanya ASCII, sama dengan himpunan karakter "Letters and digits" di Supabase.
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

/**
 * Aturan kata sandi untuk pendaftaran dan penggantian sandi, selaras dengan Supabase Auth:
 * Minimum password length 8 dan Password requirements "Letters and digits" (minimal satu huruf dan satu angka).
 * Perlindungan sandi bocor (leaked password protection) tidak tersedia di paket Free, jadi tidak dicek di sini.
 *
 * Modul murni: dipakai hanya saat pengguna MEMBUAT atau MENGGANTI sandi (daftar, reset). Jangan dipakai di
 * alur masuk: pengguna lama masih punya sandi 6 karakter dan harus tetap bisa masuk. Server tetap penentu akhir.
 */

/**
 * Panjang minimal kata sandi (8 karakter), sama dengan "Minimum password length" di Supabase Auth.
 * Kalau diubah: mengubah angka di sini saja tidak mengubah aturan di server. Ubah juga pengaturan Supabase dan
 * teks PASSWORD_POLICY_MESSAGE/PASSWORD_POLICY_HINT yang menyebut "8 karakter".
 */
export const PASSWORD_MIN_LENGTH = 8;

/** Pesan tunggal untuk pelanggaran aturan di klien dan untuk galat `weak_password` dari Supabase. */
export const PASSWORD_POLICY_MESSAGE = "Kata sandi minimal 8 karakter dan berisi huruf serta angka.";

/** Petunjuk singkat di bawah kolom sandi saat membuat sandi baru. */
export const PASSWORD_POLICY_HINT = "Minimal 8 karakter, berisi huruf dan angka.";

// Huruf ASCII dan angka ASCII, sama seperti kumpulan karakter wajib di Supabase ("Letters and digits").
// HAS_LETTER: `[A-Za-z]` = satu karakter huruf Latin besar atau kecil; tanpa `^`/`$` sehingga cukup ADA di mana saja.
// HAS_DIGIT : `[0-9]` = satu angka. Kedua regex dipakai lewat `.test(teks)` yang mengembalikan true/false.
const HAS_LETTER = /[A-Za-z]/;
const HAS_DIGIT = /[0-9]/; // minimal satu angka

/**
 * Memeriksa apakah sebuah sandi memenuhi aturan.
 *
 * Parameter: password, nilai apa pun (tipe `unknown` memaksa pemeriksaan tipe dulu).
 * Nilai kembali: true hanya bila password bertipe teks, panjang >= 8, memuat minimal satu huruf ASCII,
 * dan memuat minimal satu angka. Bukan teks = false.
 * Efek samping: tidak ada; sandi tidak disimpan atau dicatat.
 * Kalau diubah: mengganti `>=` menjadi `>` membuat sandi 8 karakter pas ditolak; menghapus salah satu
 * `.test(...)` membuat sandi tanpa angka (atau tanpa huruf) lolos di klien tetapi ditolak server.
 */
export function isPasswordPolicyMet(password: unknown): boolean {
  if (typeof password !== "string") return false; // bukan teks: tidak memenuhi
  return password.length >= PASSWORD_MIN_LENGTH && HAS_LETTER.test(password) && HAS_DIGIT.test(password); // panjang minimum, ada huruf, dan ada angka
}

/**
 * Mengubah hasil pemeriksaan menjadi pesan untuk pengguna.
 * Parameter: password (apa pun). Nilai kembali: PASSWORD_POLICY_MESSAGE bila tidak memenuhi, atau `null` bila lolos.
 * Pola "pesan atau null" memudahkan pemanggil: `const err = passwordPolicyError(p); if (err) tampilkan(err);`.
 */
/** Pesan galat bila sandi melanggar aturan, atau `null` bila sudah memenuhi. */
export function passwordPolicyError(password: unknown): string | null {
  return isPasswordPolicyMet(password) ? null : PASSWORD_POLICY_MESSAGE; // memenuhi: tanpa pesan; selain itu pesan aturan sandi
}

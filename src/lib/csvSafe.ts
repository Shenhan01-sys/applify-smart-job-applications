/**
 * csvSafe.ts : mengubah satu nilai menjadi sel CSV yang aman dibuka di Excel atau Google Sheets.
 *
 * PERAN
 * Halaman admin daftar tunggu mengekspor data yang diisi orang lewat formulir publik. Nilai seperti `=HYPERLINK(...)` bisa dijalankan
 * sebagai rumus oleh Excel (serangan "CSV injection"). Fungsi `csvCell` menetralkannya dan memberi tanda kutip bila perlu.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/routes/admin.waitinglist.tsx` (tombol ekspor CSV, tiap sel dilewatkan ke `csvCell`).
 * - Tes penjaga: `tests/csvSafe.test.ts`.
 * - Tidak mengimpor apa pun.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti fungsi `fputcsv` di PHP yang meng-escape koma dan tanda kutip, ditambah satu langkah keamanan yang tidak dilakukan `fputcsv`:
 * menetralkan awalan rumus. Tidak ada hubungan dengan MySQL.
 *
 * DAFTAR ISI
 * - `FORMULA_TRIGGER` : regex awalan yang dianggap pemicu rumus.
 * - `csvCell(value)`  : menghasilkan satu sel CSV.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa sel diawali apostrof?"
 *    Jawab: Excel dan Sheets menganggap apostrof di depan sebagai "ini teks biasa". Sel `=1+1` menjadi `'=1+1` dan tampil sebagai teks.
 *    Ini anjuran OWASP (disebut di komentar lama).
 * 2. "Kenapa urutannya netralkan rumus dulu baru beri tanda kutip?"
 *    Jawab: kalau dibalik, awalan rumus tertutup oleh tanda kutip dan pengecekan awalan jadi salah. Urutan sekarang memeriksa nilai asli.
 * 3. "Apa yang terjadi kalau nilainya `null`?"
 *    Jawab: dikembalikan string kosong (sel kosong).
 */
/**
 * Sel CSV yang aman dibuka di Excel atau Sheets. Nilai dari pengisi form publik (misalnya daftar tunggu) tidak
 * boleh dibaca sebagai rumus: sel yang diawali = + - @ tab atau CR diberi apostrof di depan (anjuran OWASP).
 * Setelah itu sel diapit tanda kutip bila memuat koma, tanda kutip, atau pemisah baris.
 */
// Penjelasan regex /^[=+\-@\t\r]/ :
// `^` = hanya di awal teks; `[...]` = salah satu karakter di dalamnya; `=` `+` `-` `@` = awalan rumus Excel; `\-` = tanda minus yang
// di-escape (di dalam kurung siku `-` bisa berarti rentang); `\t` = tab; `\r` = carriage return. Tab dan CR ikut karena sebagian
// program spreadsheet memperlakukannya sebagai awal rumus.
// Kalau diubah: menghapus satu karakter dari kurung siku membuka celah rumus lewat awalan itu.
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/**
 * Mengubah satu nilai apa pun menjadi teks sel CSV yang aman.
 *
 * Parameter: `value` (`unknown` = tipe apa saja; ketat, harus dikonversi sebelum dipakai).
 * Nilai kembali: string siap digabung dengan koma.
 * Langkah:
 * 1. `null` atau `undefined` menjadi string kosong.
 * 2. Nilai diubah ke teks dengan `String(value)`.
 * 3. Bila diawali karakter pemicu rumus, ditambah apostrof di depan.
 * 4. Bila memuat koma, tanda kutip ganda, atau pemisah baris, seluruh sel diapit tanda kutip ganda dan tanda kutip di dalamnya digandakan
 *    (`"` menjadi `""`, aturan standar CSV).
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus langkah 3 membuat isian jahat bisa dijalankan sebagai rumus; menghapus langkah 4 membuat sel yang berisi koma
 * memecah kolom.
 */
export function csvCell(value: unknown): string {
  // Kosong atau tidak ada: sel kosong.
  if (value === null || value === undefined) return "";
  // Ubah ke teks.
  let s = String(value);
  // Sel diawali karakter pemicu formula (=, +, -, @, tab, CR): awali tanda kutip tunggal supaya Excel tidak menjalankannya (pencegahan CSV injection).
  if (FORMULA_TRIGGER.test(s)) s = "'" + s;
  // Bila memuat tanda kutip, koma, atau baris baru: bungkus dengan kutip dan gandakan kutip di dalamnya.
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  // Selain itu apa adanya.
  return s;
}

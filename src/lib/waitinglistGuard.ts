/*
 * =====================================================================================================
 * waitinglistGuard.ts : penjaga "honeypot" anti-bot untuk formulir daftar tunggu (waiting list)
 * =====================================================================================================
 *
 * PERAN FILE
 * Honeypot = kolom formulir jebakan yang disembunyikan dari manusia lewat CSS/atribut. Bot pengisi formulir biasanya
 * mengisi semua kolom, termasuk yang tersembunyi, sedangkan manusia tidak melihatnya sehingga membiarkannya kosong.
 * File ini menyimpan (1) nama kolom jebakan dan (2) fungsi yang menilai apakah kolom itu terisi (berarti kemungkinan bot).
 *
 * POSISI DI ALUR APPLIFY
 *   - src/routes/waitinglist.tsx : memakai WAITLIST_HONEYPOT_NAME sebagai atribut `name` input tersembunyi
 *     (id "wl-hp-confirm", dibungkus div berkelas sr-only dan aria-hidden, tabIndex -1), dan memanggil
 *     shouldBlockHoneypot(honeypot) di awal onSubmit. Bila true, formulir
 *     berhenti dengan pesan "Permintaan tidak dapat diproses." tanpa menyimpan apa pun ke database.
 *   Tes: tests/gel6FrontendHardening.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Sama dengan paket honeypot untuk Laravel (misalnya spatie/laravel-honeypot) yang menolak request bila field
 * jebakan terisi. Di sini pemeriksaannya di sisi klien (browser) saja.
 *
 * DAFTAR ISI
 *   - WAITLIST_HONEYPOT_NAME : nama atribut input jebakan.
 *   - shouldBlockHoneypot    : true bila jebakan terisi teks non-kosong.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apakah ini cukup melindungi dari bot?
 *   J: Tidak sepenuhnya. Pemeriksaan ini hanya berjalan di browser, jadi bot yang memanggil API/Supabase langsung
 *      tidak melewatinya. Ia menyaring bot pengisi formulir sederhana. Perlindungan sisi server (RLS, batas laju)
 *      harus dicek terpisah; file ini tidak mengaturnya.
 *   T: Kenapa nama bidangnya "applify_hp_confirm", bukan "honeypot" atau "email2"?
 *   J: Komentar lama menjelaskan: nama non-standar agar pengisian otomatis browser/pengelola sandi tidak ikut
 *      mengisi kolom jebakan (yang akan membuat pengguna sungguhan terblokir).
 *   T: Kenapa nilai berisi spasi saja tidak memblokir?
 *   J: Ada `.trim()`: spasi dibuang dulu, jadi hanya teks sungguhan yang dianggap terisi.
 */

/**
 * Penjaga honeypot halaman daftar tunggu. Nama bidang memakai pengenal internal non-standar
 * agar pengisian otomatis peramban/manajer sandi tidak ikut mengisi kolom jebakan bot.
 */
export const WAITLIST_HONEYPOT_NAME = "applify_hp_confirm";

/*
 * shouldBlockHoneypot
 * Parameter: value = isi kolom jebakan saat formulir dikirim (state `honeypot` di waitinglist.tsx).
 * Nilai kembali: true = blokir pengiriman (kemungkinan bot); false = lanjut.
 * Langkah: (1) `typeof value === "string"` memastikan tipenya benar (jaga-jaga bila dipanggil dengan nilai lain
 * dari luar TypeScript); (2) `.trim()` membuang spasi di ujung; (3) panjang > 0 berarti ada isi sungguhan.
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: mengganti `> 0` menjadi `>= 0` membuat SEMUA pengguna terblokir (panjang string tidak pernah negatif);
 * menghapus `.trim()` membuat spasi saja pun dianggap bot.
 */
/** Mengembalikan true hanya jika kolom jebakan diisi teks non-kosong. */
export function shouldBlockHoneypot(value: string): boolean {
  return typeof value === "string" && value.trim().length > 0; // kolom jebakan terisi berarti pengirim kemungkinan bot
}

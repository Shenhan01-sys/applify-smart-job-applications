/*
 * =====================================================================================================
 * stableUser.ts : menjaga objek `user` tetap SAMA (referensi tidak berubah) selama akunnya tidak berubah
 * =====================================================================================================
 *
 * PERAN FILE
 * Supabase Auth sering mengirim event (TOKEN_REFRESHED, SIGNED_IN saat tab difokuskan lagi) lengkap dengan objek
 * `user` yang BARU walaupun orangnya sama. Di React, objek baru = "berubah" menurut perbandingan referensi, sehingga
 * efek (useEffect) yang bergantung pada `user` jalan ulang, memuat ulang data dari database, dan menimpa isian form
 * yang belum disimpan (contoh nyata: halaman Profil). File ini berisi satu fungsi kecil yang memilih: pakai objek lama
 * bila id dan updated_at sama, pakai objek baru bila beda. Penjelasan lengkap alasannya ada di komentar lama di bawah.
 *
 * POSISI DI ALUR APPLIFY
 *   - src/contexts/AuthContext.tsx memanggilnya dua kali: setelah supabase.auth.getSession() saat aplikasi dibuka,
 *     dan di dalam supabase.auth.onAuthStateChange(...) tiap ada event auth, lewat setUser((prev) => keepUserIfUnchanged(prev, ...)).
 *   - Semua halaman yang memanggil useAuth() menerima objek user yang sudah distabilkan itu.
 *   Tes: tests/stableUser.test.ts (juga memeriksa bahwa AuthContext benar-benar memakai fungsi ini).
 *
 * ANALOGI LARAVEL/MYSQL
 * Bukan padanan langsung. Idenya mirip membandingkan `$model->updated_at` sebelum dan sesudah refresh data: bila
 * `id` dan `updated_at` sama, data dianggap tidak berubah sehingga tidak perlu memicu proses lanjutan (misalnya
 * event/observer). Bedanya, di React yang dibandingkan adalah "alamat objek di memori" (===), bukan isi.
 *
 * DAFTAR ISI
 *   - UserLike            : bentuk minimal user (id, updated_at).
 *   - keepUserIfUnchanged : fungsi generik yang memilih objek lama atau baru.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak membandingkan semua field user (deep equal)?
 *   J: Cukup id dan updated_at: Supabase memperbarui updated_at saat data akun berubah, jadi pasangan itu cukup
 *      menandai "akun ini berubah". Alasan pastinya tidak tercatat di kode; kemungkinan karena lebih sederhana dan murah.
 *   T: Apa yang terjadi bila baris `return prev` diganti `return next`?
 *   J: Setiap event auth menghasilkan referensi user baru lagi, halaman Profil memuat ulang data dan isian yang belum
 *      disimpan tertimpa. Itu bug yang diperbaiki file ini; tes stableUser menjaganya.
 *   T: Apa arti `<T extends UserLike>`?
 *   J: Fungsi ini generik: ia menerima tipe user apa pun (misal User dari Supabase) selama punya id dan updated_at,
 *      dan mengembalikan tipe yang sama, jadi pemanggil tidak kehilangan field lain seperti email.
 */

// Supabase mengirim event auth (TOKEN_REFRESHED, SIGNED_IN saat tab kembali difokuskan) dengan objek user baru
// walaupun penggunanya sama. Halaman yang memuat data dengan efek bergantung pada `user` (misalnya Profil) lalu
// memuat ulang dari database dan menimpa isian form yang belum disimpan. Fungsi ini mempertahankan objek lama
// selama id dan waktu pembaruan akun sama, sehingga referensi `user` hanya berubah bila akunnya memang berubah.

/**
 * Bentuk minimal sebuah user untuk keperluan perbandingan: hanya id dan waktu pembaruan akun.
 * `User` dari @supabase/supabase-js memenuhi bentuk ini karena punya dua field tersebut (dan lebih banyak lagi).
 * `updated_at?` bertanda `?` karena boleh tidak ada; bila dua-duanya undefined, `===` tetap menganggap keduanya sama.
 */
export interface UserLike {
  id: string; // id pengguna
  updated_at?: string; // waktu pembaruan terakhir
}

/**
 * Memilih antara objek user lama dan baru supaya referensi hanya berubah bila akunnya benar-benar berubah.
 *
 * Parameter:
 *   - prev : objek user sebelumnya (dari state React), atau null bila belum login.
 *   - next : objek user baru dari Supabase, atau null bila logout/tidak ada sesi.
 * Nilai kembali: `prev` (objek yang persis sama, bukan salinan) bila keduanya ada, id sama, dan updated_at sama;
 *   selain itu `next` (termasuk null saat logout).
 * Langkah: (1) bila salah satu null, lewati pembandingan dan kembalikan next (login pertama = objek baru, logout = null);
 *   (2) bila id sama dan updated_at sama, kembalikan prev; (3) selain itu kembalikan next.
 * Kasus tepi: ganti akun (id beda) -> next; akun diperbarui (updated_at beda) -> next.
 * Efek samping: tidak ada (fungsi murni).
 * Catatan TypeScript: `<T extends UserLike>` = generics. T adalah "tipe sebenarnya" user dari pemanggil (batasannya:
 *   minimal punya id dan updated_at). Dengan generics, hasilnya tetap bertipe T, bukan UserLike yang sempit.
 * Kalau diubah: menghapus pengecekan updated_at membuat perubahan data akun (mis. metadata) tidak pernah sampai ke
 *   UI selama id sama; menghapus fungsi ini (selalu `return next`) mengembalikan bug isian form Profil yang tertimpa.
 */
export function keepUserIfUnchanged<T extends UserLike>(prev: T | null, next: T | null): T | null {
  // `&&` berantai: semua syarat harus benar. prev dan next tidak null (truthy) dulu, baru id dan updated_at dibandingkan.
  if (prev && next && prev.id === next.id && prev.updated_at === next.updated_at) return prev;
  return next; // ada perubahan: pakai data baru
}

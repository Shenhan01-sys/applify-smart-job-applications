/**
 * boardLayout.ts : dua string kelas Tailwind yang mengatur tinggi kolom papan Kanban "Lamaran Saya".
 *
 * PERAN
 * Papan Lamaran Saya terdiri dari beberapa kolom status. Tanpa batas tinggi, kolom yang berisi banyak kartu akan memanjang ke bawah
 * dan seluruh halaman ikut panjang. File ini menyimpan kelas CSS (Tailwind) yang membatasi tinggi kolom dengan tinggi layar dan
 * membuat hanya daftar kartunya yang bisa digulir. File ini tidak punya logika, hanya konstanta teks.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/routes/applications.tsx` (halaman Lamaran Saya, mengimpor `BOARD_COLUMN_CLASS` dan `BOARD_LIST_CLASS`).
 * - Tes penjaga: `tests/boardLayout.test.ts`.
 * - Tidak mengimpor apa pun.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti menaruh nama kelas CSS yang dipakai berulang di satu tempat (misalnya variabel di Blade atau `config/ui.php`), bukan
 * diketik ulang di tiap tampilan. Tidak ada hubungan dengan MySQL.
 *
 * DAFTAR ISI
 * - `BOARD_COLUMN_MAX_HEIGHT` : kelas tinggi maksimum kolom.
 * - `BOARD_COLUMN_CLASS`      : kelas lengkap wadah satu kolom.
 * - `BOARD_LIST_CLASS`        : kelas daftar kartu di dalam kolom (yang punya bilah gulir).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa memakai `dvh`, bukan `vh`?"
 *    Jawab: `dvh` (dynamic viewport height) ikut menghitung bilah alamat browser ponsel/tablet yang muncul dan hilang, jadi kolom
 *    tidak terpotong di perangkat itu (alasan ini juga tertulis di komentar lama di bawah).
 * 2. "Kenapa kelasnya ditulis sebagai string utuh, bukan dirakit dari potongan?"
 *    Jawab: Tailwind mencari nama kelas dengan memindai teks file. Kelas yang dirakit dari potongan string bisa tidak terdeteksi
 *    dan stylenya tidak dibuat. Di sini `max-h-[...]` ditulis utuh dalam satu literal, lalu baru disisipkan ke `BOARD_COLUMN_CLASS`.
 * 3. "Apa yang terjadi kalau `min-h-0` pada daftar kartu dihapus?"
 *    Jawab: lihat komentar `BOARD_LIST_CLASS`: anak flex tidak mau menyusut di bawah tinggi isinya, sehingga bilah gulir tidak pernah
 *    muncul dan kolom tetap memanjang.
 */
// Tentang BOARD_COLUMN_MAX_HEIGHT di bawah. Sintaks kelas Tailwind dengan nilai bebas: `max-h-[...]` berarti CSS `max-height: <isi kurung siku>`. Nilainya
// `max(20rem, calc(100dvh - 7rem))` yaitu "yang lebih besar antara 20rem dan (tinggi layar dikurangi 7rem)". 7rem diperkirakan
// ruang untuk header dan judul halaman di atas papan (angka pastinya tidak dijelaskan di kode). Kalau diubah: angka 20rem
// mengatur tinggi minimum di layar pendek, angka 7rem mengatur seberapa dekat kolom ke dasar layar.
// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/boardLayout.test.ts) | E2E BELUM
/**
 * Tata letak kolom papan Lamaran Saya (REQ-049, permintaan Hans 3 Des 2026): kolom tidak boleh memanjang ke bawah
 * mengikuti jumlah kartu. Tinggi kolom dibatasi tinggi layar (dvh, supaya bilah alamat ponsel/tablet ikut dihitung),
 * dengan batas bawah 20rem agar layar pendek tetap punya ruang lepas kartu. Kepala kolom tidak ikut digulir;
 * hanya daftar kartunya yang punya bilah gulir sendiri.
 */
export const BOARD_COLUMN_MAX_HEIGHT = "max-h-[max(20rem,calc(100dvh-7rem))]";

/**
 * Kelas wadah satu kolom papan.
 *
 * Urutan kelas: `flex ... flex-col` (kolom bertumpu vertikal agar daftar kartu bisa mengisi sisa tinggi), `min-h-[12rem]`
 * (tinggi minimum 12rem walau kosong), tinggi maksimum dari konstanta di atas, `rounded-2xl border p-2` (sudut membulat, garis tepi,
 * padding), `transition-colors` (perubahan warna halus, mis. saat kartu diseret ke atas kolom).
 * Template literal (tanda kutip balik) dengan `${...}` menyisipkan nilai konstanta ke dalam string.
 * Kalau diubah: menghapus `${BOARD_COLUMN_MAX_HEIGHT}` mengembalikan kolom yang memanjang mengikuti jumlah kartu.
 */
export const BOARD_COLUMN_CLASS = `flex min-h-[12rem] ${BOARD_COLUMN_MAX_HEIGHT} flex-col rounded-2xl border p-2 transition-colors`;

// Penjelasan kelas: `min-h-0 flex-1` daftar mengisi sisa tinggi kolom lalu boleh menyusut; `space-y-2` jarak antarkartu;
// `overflow-y-auto` bilah gulir vertikal bila isi lebih tinggi; `overscroll-contain` gulir di dalam daftar tidak "bocor" menggulir
// halaman di belakangnya; `p-0.5` padding kecil; `[scrollbar-width:thin]` (properti CSS bebas) bilah gulir tipis (Firefox).
/** min-h-0 wajib: tanpa itu anak flex tidak mau menyusut di bawah tinggi isinya dan overflow tidak pernah terjadi. */
export const BOARD_LIST_CLASS = "mt-1 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-0.5 [scrollbar-width:thin]";

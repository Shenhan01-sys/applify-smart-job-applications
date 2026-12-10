/**
 * use-mobile.tsx : hook React kecil untuk mengetahui apakah layar pengguna "sempit" (ukuran ponsel).
 *
 * PERAN
 * Mengekspor satu hook, `useIsMobile()`, yang mengembalikan `true` bila lebar jendela browser kurang dari
 * 768 piksel dan `false` bila lebih lebar. Nilainya ikut berubah sendiri saat jendela diubah ukurannya
 * (misalnya HP diputar, atau jendela desktop diseret mengecil), tanpa perlu memuat ulang halaman.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh `src/components/ui/sidebar.tsx` (komponen sidebar bergaya shadcn/ui). Di layar sempit
 *   sidebar tampil sebagai panel geser, di layar lebar tampil sebagai kolom tetap di samping.
 * - Hook ini tidak memanggil modul Applify lain. Ia hanya bergantung pada React dan API browser `window`.
 * - Nama berkas berpola kebab-case (`use-mobile`), berbeda dari hook Applify lain yang camelCase
 *   (`useAutomation.ts`). Polanya sama dengan berkas bawaan generator shadcn/ui (ini dugaan dari gaya
 *   penamaan, riwayat pembuatannya tidak tercatat di kode).
 *
 * ANALOGI LARAVEL / MYSQL
 * Tidak ada padanan langsung di Laravel karena ini murni urusan tampilan di sisi browser. Paling dekat:
 * pernyataan `@media (max-width: 767px)` di CSS, tetapi dibungkus agar bisa dibaca sebagai nilai di JavaScript
 * (seperti `@if` di Blade yang bergantung pada kondisi layar).
 *
 * DAFTAR ISI
 * - `MOBILE_BREAKPOINT` : konstanta batas lebar layar (768 px).
 * - `useIsMobile`       : hook yang mengembalikan boolean "apakah layar sempit".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa memakai hook dan bukan CSS saja?"
 *    Jawab: CSS (`@media`) cukup untuk mengubah gaya. Hook dibutuhkan bila komponen harus memilih struktur
 *    yang berbeda (mis. merender panel geser vs kolom tetap), karena CSS tidak bisa mengganti komponen.
 * 2. "Kenapa state awalnya `undefined`, bukan `false`?"
 *    Jawab: sebelum efek berjalan hook belum tahu lebar layar, jadi nilainya "belum diketahui". Hasil akhirnya
 *    dipaksa jadi boolean oleh `!!isMobile` di baris `return`, sehingga render pertama dianggap `false`
 *    (desktop). Di HP ini berarti ada satu render awal yang dianggap desktop sebelum berubah ke `true`.
 * 3. "Apa yang terjadi bila `return () => mql.removeEventListener(...)` dihapus?"
 *    Jawab: pendengar event tidak pernah dilepas. Tiap kali komponen yang memakai hook ini dipasang ulang,
 *    pendengar lama menumpuk (kebocoran memori) dan masih memanggil `setIsMobile` pada komponen yang sudah hilang.
 */

// Impor namespace: `React.useState` dan `React.useEffect` dipakai lewat awalan `React.`.
// React = pustaka UI yang dipakai seluruh frontend Applify. Hook (fungsi berawalan `use`) hanya boleh dipanggil
// di tingkat paling atas sebuah komponen atau hook lain, tidak di dalam if, loop, atau fungsi biasa.
import * as React from "react";

/**
 * Batas lebar layar dalam piksel. Lebar di bawah angka ini dianggap "mobile".
 * Angka 768 sama dengan breakpoint `md` bawaan Tailwind CSS, sehingga logika JavaScript ini sejalan dengan
 * kelas CSS seperti `md:flex` di komponen lain (kesamaan ini dugaan dari angka yang sama, tidak ada
 * komentar lama yang menyatakannya).
 * Kalau diubah: sidebar berpindah mode di lebar layar yang lain. Mengubahnya saja tidak mengubah kelas
 * Tailwind di komponen lain, jadi bisa muncul rentang lebar yang tampilannya tidak konsisten.
 */
const MOBILE_BREAKPOINT = 768;

/**
 * Hook: apakah layar saat ini sempit (lebar jendela kurang dari `MOBILE_BREAKPOINT`).
 *
 * Parameter: tidak ada.
 * Nilai kembali: `boolean`. `true` = layar sempit (mobile), `false` = layar lebar atau belum diketahui.
 *
 * Langkah kerja:
 * 1. `useState` membuat variabel state `isMobile` (awal `undefined`) dan pengubahnya `setIsMobile`.
 *    useState = "kotak ingatan" milik komponen. Saat `setIsMobile` dipanggil dengan nilai berbeda, React
 *    merender ulang komponen pemakai hook ini dengan nilai baru. Mirip variabel di sesi yang otomatis
 *    memicu halaman digambar ulang.
 * 2. `useEffect` dijalankan SESUDAH render pertama selesai (di browser, bukan di server). Array dependensi
 *    `[]` di akhir berarti "jalankan sekali saja saat komponen dipasang, bersihkan saat dilepas".
 * 3. Di dalam efek: buat `MediaQueryList` (`window.matchMedia`), pasang pendengar `change`, lalu isi state
 *    sekali langsung dengan lebar saat ini.
 * 4. Fungsi yang dikembalikan efek (`return () => ...`) adalah fungsi pembersih: React memanggilnya saat
 *    komponen dilepas, supaya pendengar tidak menumpuk.
 * 5. Baris `return !!isMobile` mengubah `undefined` menjadi `false` dan membiarkan `true`/`false` apa adanya.
 *
 * Kasus tepi:
 * - Render pertama selalu mengembalikan `false` (state masih `undefined`), lalu berganti ke nilai sebenarnya
 *   setelah efek jalan. Di HP ini bisa terlihat sebagai kedipan dari tampilan desktop ke mobile.
 * - Hook ini memakai `window`. `window` hanya disentuh di dalam `useEffect`, yang hanya berjalan di browser
 *   sesudah komponen tampil, jadi tahap render itu sendiri tidak membaca `window`.
 *
 * Efek samping: memasang dan melepas satu pendengar event di `window.matchMedia`; memanggil `setIsMobile`.
 *
 * Kalau diubah:
 * - Mengganti `<` menjadi `<=` pada pembanding lebar menggeser titik pindah satu piksel.
 * - Menghapus array `[]` membuat efek berjalan di setiap render dan memasang pendengar berulang kali.
 */
export function useIsMobile() {
  // `<boolean | undefined>` = generic TypeScript: state boleh bernilai true, false, atau undefined (belum tahu).
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined);

  React.useEffect(() => { // efek jalan sesudah komponen tampil pertama kali; array [] di akhir berarti hanya sekali
    // `matchMedia` = API browser yang mengevaluasi media query CSS dari JavaScript. Query-nya
    // "(max-width: 767px)", yaitu `MOBILE_BREAKPOINT - 1` karena batas atasnya inklusif (767 masih mobile, 768 sudah desktop).
    // `mql` ("media query list") memberi tahu lewat event `change` setiap kali hasilnya berbalik.
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    // Dipanggil browser setiap kali lebar melintasi batas 768. Nilai dibaca ulang dari `window.innerWidth`
    // (bukan dari `mql.matches`) tetapi hasilnya setara dengan query di atas.
    const onChange = () => {
      // Simpan true bila lebar layar sekarang kurang dari 768 px, selain itu false (memicu render ulang).
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    };
    // Daftarkan pendengar. Dilepas lagi lewat fungsi pembersih di baris `return` efek.
    mql.addEventListener("change", onChange);
    // Isi nilai awal. Pendengar `change` hanya terpicu saat berubah, jadi tanpa baris ini state tetap `undefined`
    // sampai pengguna kebetulan mengubah ukuran jendela.
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    // Fungsi pembersih (cleanup): dipanggil React saat komponen dilepas. Wajib melepas pendengar yang dipasang di atas.
    return () => mql.removeEventListener("change", onChange);
  }, []); // [] = tanpa dependency, jadi efek hanya jalan sekali saat komponen dipasang

  // `!!` = tanda seru ganda, trik mengubah nilai apa pun jadi boolean: `undefined` -> false, `true` -> true, `false` -> false.
  return !!isMobile;
}

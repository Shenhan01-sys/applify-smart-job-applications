/**
 * ============================================================================================================
 * utils.ts  (src/lib/utils.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Berisi satu helper kecil bernama `cn` (singkatan "class names") untuk menggabungkan nama class CSS Tailwind.
 * Pola ini bawaan shadcn/ui, kumpulan komponen UI yang disalin ke src/components/ui/. Hampir setiap komponen UI di
 * proyek memakainya (sekitar 43 file mengimpor "@/lib/utils", misalnya src/components/ui/button.tsx, card.tsx, tabs.tsx).
 *
 * POSISI DI ALUR APPLIFY
 * Tidak ikut alur bisnis (tidak menyentuh lowongan, draf, atau persetujuan). Ini murni urusan tampilan: dipanggil saat
 * sebuah komponen React merakit atribut `className` dari beberapa potongan kondisional.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip helper Blade `@class([...])` atau `Arr::toCssClasses()` di Laravel, ditambah penyelesai konflik: kalau dua class
 * Tailwind saling bertabrakan (mis. `p-2` dan `p-4`), yang dipakai adalah yang terakhir.
 *
 * DAFTAR ISI
 * - cn(...inputs): gabungkan dan rapikan class Tailwind.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa tidak cukup menyambung string dengan template literal?
 * J: Class bersyarat (`isActive && "bg-blue"`) dan class yang bentrok akan berantakan. clsx menangani syarat, tailwind-merge
 *    menangani bentrokan Tailwind sehingga override lewat prop `className` benar-benar menang.
 * T: Apa yang terjadi kalau `twMerge` dihapus dan hanya `clsx` yang dipakai?
 * J: Class bentrok tidak lagi diselesaikan. Dua class `p-2 p-4` sama-sama masuk ke elemen, dan yang menang ditentukan
 *    urutan di berkas CSS Tailwind, bukan urutan penulisan. Hasil tampilan jadi sulit ditebak.
 */

// clsx = pustaka kecil yang mengubah campuran string, objek ({ "kelas": true }), array, dan nilai falsy (false, null,
// undefined) menjadi satu string class. `type ClassValue` adalah tipe (hanya dipakai saat compile, hilang di hasil
// JavaScript) untuk semua bentuk masukan yang diterima clsx. Awalan `type` di dalam kurung kurawal menandai impor
// tipe saja.
import { clsx, type ClassValue } from "clsx";
// tailwind-merge = pustaka yang memahami nama class Tailwind dan membuang yang bentrok: "px-2 px-4" menjadi "px-4".
import { twMerge } from "tailwind-merge";

/**
 * cn: menggabungkan class CSS Tailwind menjadi satu string bersih.
 *
 * Parameter: `...inputs: ClassValue[]` (rest parameter) = sebanyak apa pun argumen. Tiap argumen boleh string, array,
 * objek bersyarat, atau nilai kosong yang akan diabaikan.
 * Nilai kembali: satu string class, mis. cn("px-2 py-1", isActive && "bg-blue-500", className).
 *
 * Langkah kerja
 * 1. clsx(inputs) meratakan semua masukan menjadi satu string dan membuang yang falsy.
 * 2. twMerge(...) menyelesaikan bentrokan class Tailwind dengan mempertahankan yang paling akhir.
 *
 * Kasus tepi: tanpa argumen menghasilkan string kosong. Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: urutan pemanggilan penting. `twMerge(clsx(...))` benar; membalik urutannya membuat twMerge menerima
 * bentuk yang bukan string sederhana dan tidak lagi merapikan class dengan benar.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs)); // gabungkan nama kelas lalu selesaikan bentrok kelas Tailwind
}

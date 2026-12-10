/**
 * src/routes/__root.tsx : RUTE AKAR (root route) seluruh aplikasi Applify di browser.
 *
 * PERAN FILE
 * Semua halaman (/login, /jobs, /approvals, dst.) dirender DI DALAM komponen akar ini. Komponen akar hanya
 * melakukan dua hal: (1) menyediakan titik tempel halaman anak lewat <Outlet />, dan (2) memasang <Toaster />
 * satu kali supaya notifikasi kecil (toast) di pojok kanan atas bisa muncul dari halaman mana pun.
 *
 * ROUTING BERBASIS FILE (file-based routing) TanStack Router
 * Di Laravel, daftar URL ditulis manual di routes/web.php. Di sini tidak ada daftar manual: NAMA FILE di
 * folder src/routes menjadi URL-nya, dan plugin `TanStackRouterVite` (lihat vite.config.ts) membuat daftar
 * lengkapnya otomatis ke src/routeTree.gen.ts setiap kali `vite dev` atau `vite build` jalan (dan saat file
 * route ditambah atau diubah).
 *   - routes/index.tsx           -> /                (beranda)
 *   - routes/jobs.tsx            -> /jobs
 *   - routes/payment.success.tsx -> /payment/success (tanda titik di nama file = garis miring di URL)
 *   - routes/admin.waitinglist.tsx -> /admin/waitinglist
 *   - routes/__root.tsx          -> bukan URL; ini "layout induk" yang membungkus SEMUA rute (mirip
 *                                   resources/views/layouts/app.blade.php yang di-@extends semua view).
 * Jangan edit src/routeTree.gen.ts dengan tangan: file itu ditimpa otomatis.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: src/main.tsx (membuat router dari routeTree.gen.ts lalu merender <RouterProvider />).
 * Memanggil: src/components/ui/sonner.tsx (pembungkus pustaka toast "sonner") dan
 * src/components/RouterFallbacks.tsx (layar cadangan 404 berbahasa Indonesia).
 * Provider login (AuthProvider di src/contexts/AuthContext.tsx) dipasang di luar router, yaitu di src/main.tsx,
 * bukan di file ini.
 *
 * DAFTAR ISI
 *   - Route : objek rute akar (komponen = Outlet + Toaster, notFoundComponent = layar 404 bersama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa nama filenya `__root`?
 *   J: Itu nama khusus TanStack Router untuk rute akar. Plugin mencarinya otomatis; tanpa file ini router
 *      tidak punya induk dan aplikasi gagal dibangun.
 *   T: Kalau baris <Toaster /> dihapus, apa yang terjadi?
 *   J: Aplikasi tetap jalan, tetapi semua toast.success/toast.error (hasil setujui, tolak, simpan, galat)
 *      tidak terlihat, jadi pengguna tidak tahu aksinya berhasil atau gagal.
 *   T: Apa bedanya <Outlet /> dengan children biasa?
 *   J: <Outlet /> adalah lubang tempat router menaruh halaman yang cocok dengan URL saat ini (misalnya
 *      halaman /jobs). Mirip @yield('content') di Blade.
 */

// Outlet = tempat halaman anak dirender. createRootRoute = fungsi pembuat rute akar (tanpa path URL).
import { Outlet, createRootRoute } from "@tanstack/react-router";
// Toaster = komponen penampil toast (pustaka sonner) yang dibungkus gaya shadcn/ui proyek ini.
import { Toaster } from "@/components/ui/sonner";
// Layar 404 bersama ("halaman tidak ditemukan") berbahasa Indonesia, dipakai juga oleh src/router.tsx dan src/main.tsx.
import { DefaultNotFoundComponent } from "@/components/RouterFallbacks";

/**
 * Route : rute akar. Semua halaman lain adalah "anak" dari rute ini.
 *
 * Opsi yang dipakai:
 *   - component        : fungsi yang menggambar kerangka halaman. Tidak menerima parameter. Mengembalikan
 *                        fragment React berisi <Outlet /> (halaman aktif) dan <Toaster /> (penampung toast).
 *   - notFoundComponent: komponen yang ditampilkan bila URL tidak cocok dengan file mana pun di src/routes.
 *
 * Efek samping: tidak ada pada saat modul dimuat; hanya mendaftarkan konfigurasi rute.
 * Posisi <Toaster /> ada di luar <Outlet />, jadi ia tidak ikut terpasang ulang saat pengguna pindah halaman.
 *
 * Kalau diubah: mengganti notFoundComponent mengubah tampilan 404 untuk seluruh aplikasi; menambah provider
 * (misalnya tema) di sini akan membungkus semua halaman sekaligus.
 */
// Rute akar: wadah semua halaman. `createRootRoute` tidak punya path URL sendiri.
export const Route = createRootRoute({
  // The Toaster must be mounted once: without it every toast.success/toast.error in the app is invisible
  // (approve/reject results, save errors).
  // component: dirender di setiap halaman; berupa fungsi panah yang mengembalikan fragmen.
  component: () => (
    // Fragmen: pembungkus tanpa elemen HTML tambahan.
    <>
      {/* Outlet: tempat halaman anak (dashboard, jobs, dan seterusnya) digambar. */}
      <Outlet />
      {/* Toaster: penampil toast di pojok kanan atas, dipasang sekali untuk seluruh aplikasi. */}
      <Toaster richColors position="top-right" />
    </>
  ),
  // BS-09: gunakan fallback 404 bersama dari RouterFallbacks agar tidak ada komponen duplikat.
  // notFoundComponent: tampilan 404 bila alamat tidak cocok dengan rute mana pun.
  notFoundComponent: DefaultNotFoundComponent,
});

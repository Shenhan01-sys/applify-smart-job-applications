/*
 * =====================================================================================================
 * router.tsx : pembuat router alternatif (getRouter), SAAT INI TIDAK DIPAKAI aplikasi
 * =====================================================================================================
 *
 * PERAN FILE
 * Mengekspor fungsi getRouter() yang membuat objek TanStack Router dari daftar rute (routeTree.gen). Bentuk file
 * ini mengikuti templat TanStack Start (pola "fungsi pembuat router"), tetapi Applify berjalan sebagai aplikasi
 * Vite biasa yang memakai src/main.tsx.
 *
 * POSISI DI ALUR APPLIFY
 *   - Pemanggil: tidak ada. Pencarian `getRouter` di src/ dan tests/ hanya menemukan definisinya di file ini, jadi
 *     file ini tidak ikut berjalan di aplikasi. Router yang benar-benar dipakai dibuat langsung di src/main.tsx.
 *   - Memanggil: ./routeTree.gen (daftar rute otomatis) dan ./components/RouterFallbacks (layar error dan 404).
 *   - Tes yang menyentuhnya: tests/jobsPage.test.ts hanya memastikan teks file ini tidak berbahasa Inggris default.
 *
 * ANALOGI LARAVEL
 * Seperti file provider/route cadangan yang masih ada di folder app/ tetapi tidak didaftarkan di config, jadi tidak
 * pernah dieksekusi.
 *
 * DAFTAR ISI
 *   - getRouter : fungsi pabrik yang mengembalikan router baru setiap dipanggil.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apakah opsi scrollRestoration dan defaultPreloadStaleTime di sini aktif?
 *   J: Tidak, karena getRouter tidak dipanggil siapa pun. Router di src/main.tsx hanya memakai routeTree dan dua layar cadangan.
 *   T: Bolehkah file ini dihapus?
 *   J: Kemungkinan aman karena tidak ada importer, tetapi tes jobsPage membaca file ini; hapus bersama tesnya. Itu dugaan
 *      dari pencarian impor, bukan hasil uji penghapusan.
 */

// TanStack Router = pustaka routing React; createRouter membuat objek router dari daftar rute.
import { createRouter } from "@tanstack/react-router";
// Layar cadangan berbahasa Indonesia untuk galat tak terduga dan alamat tidak ada.
import { DefaultErrorComponent, DefaultNotFoundComponent } from "./components/RouterFallbacks";
// Daftar rute yang dibuat otomatis oleh plugin TanStackRouterVite dari folder src/routes.
import { routeTree } from "./routeTree.gen";

/**
 * Membuat router baru.
 * Parameter: tidak ada. Nilai kembali: objek router.
 * Opsi: context {} = konteks kosong yang diteruskan ke semua rute; scrollRestoration = ingat posisi gulir saat
 * kembali; defaultPreloadStaleTime: 0 = data pramuat dianggap basi seketika (selalu diambil ulang saat diperlukan).
 * Kalau diubah: tidak berdampak pada aplikasi selama tidak ada yang memanggil fungsi ini.
 */
export const getRouter = () => {
  const router = createRouter({ // createRouter membuat objek router TanStack dari pohon rute; dipanggil sekali per getRouter
    routeTree, // pohon rute hasil generate otomatis dari folder src/routes (mirip file routes/web.php versi otomatis)
    context: {}, // konteks kosong untuk semua rute (belum ada data bersama)
    scrollRestoration: true, // ingat posisi gulir saat pengguna kembali ke halaman sebelumnya
    defaultPreloadStaleTime: 0, // data pramuat dianggap basi seketika, jadi selalu diambil ulang saat dibutuhkan
    defaultErrorComponent: DefaultErrorComponent, // layar galat berbahasa Indonesia untuk error tak terduga di halaman
    defaultNotFoundComponent: DefaultNotFoundComponent, // layar 404 berbahasa Indonesia untuk alamat yang tidak cocok dengan rute
  });

  return router; // kembalikan router ke pemanggil
};

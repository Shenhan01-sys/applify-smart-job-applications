/*
 * =====================================================================================================
 * main.tsx : TITIK MASUK (entry point) aplikasi React Applify di browser
 * =====================================================================================================
 *
 * PERAN FILE
 * Ini file pertama yang dijalankan browser untuk aplikasi web Applify. index.html memuatnya lewat
 * `<script type="module" src="/src/main.tsx">`. Isinya hanya perakitan: membuat objek router (daftar halaman),
 * lalu "menempelkan" seluruh aplikasi React ke elemen `<div id="root">` di index.html. Tidak ada logika bisnis di sini.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dimuat oleh: index.html (satu-satunya pemanggil; Vite membundel file ini jadi JavaScript untuk browser).
 *   - Memanggil: ./routeTree.gen (daftar rute yang dibuat otomatis dari folder src/routes), ./contexts/AuthContext
 *     (penyedia data login), ./components/RouterFallbacks (layar error dan 404), dan ./styles.css (gaya Tailwind).
 *   - Hierarki yang terbentuk, dari luar ke dalam: StrictMode > AuthProvider > RouterProvider > halaman di src/routes
 *     (halaman akar src/routes/__root.tsx membungkus semua halaman lain).
 *   - Penyebaran: vercel.json mengarahkan semua alamat (kecuali /downloads/) ke index.html, jadi alamat seperti
 *     /approvals tetap memuat file ini dulu, lalu router React yang memilih halaman.
 *
 * ANALOGI LARAVEL
 * Mirip public/index.php + bootstrap/app.php: satu pintu masuk yang menyiapkan kerangka aplikasi. Bedanya, "kerangka"
 * ini jalan di browser pengguna, bukan di server. Komponen React ~ Blade component (`<x-nama />`), dan
 * `createRoot(...).render(...)` ~ perintah "tampilkan view utama ini di halaman". Daftar rute (routeTree) ~ routes/web.php,
 * tetapi dibuat otomatis dari nama file di src/routes, bukan ditulis manual.
 *
 * DAFTAR ISI
 *   - router            : objek TanStack Router yang memegang daftar rute dan layar cadangan.
 *   - declare module    : pendaftaran tipe router agar TypeScript tahu nama rute yang valid.
 *   - createRoot(...)   : memasang pohon komponen ke #root.
 *   - blok komentar SW  : kode Service Worker yang sengaja dimatikan (sisa lama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa AuthProvider ditaruh DI LUAR RouterProvider?
 *   J: Supaya data login (user, session) tersedia untuk semua halaman, termasuk saat router berpindah halaman.
 *      Komponen di dalam AuthProvider boleh memanggil useAuth(); komponen di luarnya tidak, dan akan melempar galat.
 *   T: Apa fungsi StrictMode? Apa yang terjadi bila dihapus?
 *   J: Pembungkus pemeriksaan khusus mode pengembangan: komponen dirender dan efeknya dijalankan dua kali untuk
 *      memunculkan bug efek samping. Di build produksi tidak ada bedanya. Bila dihapus, aplikasi tetap jalan.
 *   T: Kalau routeTree.gen.ts tidak ada, apa yang terjadi?
 *   J: Impor gagal dan aplikasi tidak bisa dibangun. File itu dibuat plugin TanStackRouterVite (lihat vite.config.ts)
 *      setiap `vite dev` atau `vite build` dijalankan; jangan diedit dengan tangan.
 *   T: Kenapa ada src/router.tsx juga?
 *   J: Isinya fungsi getRouter yang membuat router serupa, tetapi tidak ada file lain yang mengimpornya (sisa templat
 *      TanStack Start; dugaan). Router yang benar-benar dipakai aplikasi dibuat di file ini.
 */

// StrictMode = pembungkus React untuk pemeriksaan ekstra di mode pengembangan (render dua kali untuk menangkap efek samping liar).
// Tidak menambah tampilan apa pun dan tidak berpengaruh di build produksi.
import { StrictMode } from "react";
// react-dom/client = jembatan React ke DOM browser. createRoot(elemen) menyiapkan "akar" React di satu elemen HTML,
// lalu .render(...) menampilkan pohon komponen di dalamnya.
import { createRoot } from "react-dom/client";
// TanStack Router = pustaka routing (pemetaan alamat URL ke halaman) untuk React, padanan routes/web.php.
// createRouter  : membuat objek router dari daftar rute.
// RouterProvider: komponen yang memasang router itu ke pohon React dan merender halaman yang cocok dengan URL.
import { RouterProvider, createRouter } from "@tanstack/react-router";
// routeTree = daftar semua rute (/login, /jobs, /approvals, dst.). File ini DIBUAT OTOMATIS oleh plugin
// TanStackRouterVite dari isi folder src/routes (lihat vite.config.ts); jangan diedit tangan.
import { routeTree } from "./routeTree.gen";
// AuthProvider = komponen penyedia data login (user, session, signOut) lewat React Context. Lihat src/contexts/AuthContext.tsx.
import { AuthProvider } from "./contexts/AuthContext";
// Layar cadangan berbahasa Indonesia: dipakai router saat halaman error tak terduga atau alamat tidak ada (404).
import { DefaultErrorComponent, DefaultNotFoundComponent } from "./components/RouterFallbacks";
// Impor "efek samping" (tanpa nama): memuat berkas CSS global (Tailwind dan variabel tema) ke seluruh aplikasi.
import "./styles.css";

/*
 * router: objek router tunggal aplikasi.
 * Parameter createRouter({...}):
 *   - routeTree              : daftar rute hasil generate otomatis.
 *   - defaultErrorComponent  : komponen yang tampil bila sebuah halaman melempar galat saat dirender.
 *   - defaultNotFoundComponent: komponen yang tampil bila alamat tidak cocok dengan rute mana pun.
 * Efek samping: tidak ada sampai RouterProvider merendernya. Router ini hanya menyimpan konfigurasi.
 * Catatan: opsi lain seperti scrollRestoration yang ada di src/router.tsx TIDAK dipasang di sini, jadi tidak berlaku.
 * Kalau diubah: menghapus dua baris default*Component membuat galat/404 memakai layar bawaan TanStack berbahasa Inggris
 * (tes tests/jobsPage.test.ts menjaga dua baris ini tetap ada).
 */
const router = createRouter({
  routeTree, // pohon rute hasil generate otomatis dari folder src/routes
  // Layar cadangan berbahasa Indonesia untuk error tak terduga dan alamat yang tidak ada.
  defaultErrorComponent: DefaultErrorComponent,
  defaultNotFoundComponent: DefaultNotFoundComponent, // layar 404 berbahasa Indonesia untuk alamat yang tidak cocok dengan rute
});

/*
 * Augmentasi modul (module augmentation) TypeScript: "menitipkan" tipe router kita ke pustaka @tanstack/react-router.
 * Akibatnya komponen <Link to="..."> dan useNavigate() memeriksa nama rute saat kompilasi: salah ketik alamat
 * (misal "/aprovals") langsung ditandai galat oleh TypeScript. Baris ini hanya berlaku saat kompilasi dan hilang di hasil
 * JavaScript. `typeof router` berarti "tipe dari variabel router di atas".
 * Kalau dihapus: aplikasi tetap jalan, tetapi nama rute tidak lagi diperiksa TypeScript.
 */
declare module "@tanstack/react-router" {
  interface Register { // Register adalah antarmuka milik pustaka yang diperluas di sini (declaration merging)
    router: typeof router; // tipe router aplikasi ini, supaya Link dan useNavigate mengenal nama rute
  }
}

/*
 * Perakitan akhir: ambil elemen <div id="root"> dari index.html, jadikan akar React, lalu render pohon komponen.
 * Tanda `!` setelah getElementById(...) = klaim ke TypeScript bahwa hasilnya pasti bukan null (elemen itu ada di index.html).
 * Bila elemen #root tidak ada, createRoot melempar galat dan layar kosong.
 *
 * Struktur JSX di bawah (komentar tidak boleh diletakkan di dalam JSX, jadi dijelaskan di sini):
 *   <StrictMode>              pemeriksaan ekstra mode pengembangan
 *     <AuthProvider>          menyediakan useAuth() ke semua komponen di dalamnya
 *       <RouterProvider router={router} />   merender halaman sesuai alamat URL
 *     </AuthProvider>
 *   </StrictMode>
 * `router={router}` adalah props (argumen komponen), mirip atribut pada Blade component: `<x-router :router="$router" />`.
 */
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* AuthProvider menyediakan data login (useAuth) ke semua komponen di bawahnya, termasuk RouterProvider. */}
    <AuthProvider>
      {/* RouterProvider merender halaman yang cocok dengan URL saat ini memakai router di atas. */}
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>
);

// Bagian bawah ini sudah dimatikan (semua baris dikomentari): Service Worker (skrip latar browser untuk cache dan mode offline)
// pernah dicoba, tetapi dimatikan karena cache-nya menyebabkan masalah (lihat dua baris di bawah). Tidak ada kode yang jalan di sini.
// Service Worker disabled to prevent caching issues and 404 errors on OAuth redirect
// Re-enable only if sw.js exists and is properly configured
// if ("serviceWorker" in navigator) {
//   window.addEventListener("load", () => {
//     navigator.serviceWorker.register("/sw.js").catch(() => {});
//   });
// }

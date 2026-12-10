// PERAN FILE: konfigurasi Vite, alat yang menjalankan server pengembangan (`npm run dev`) dan membangun versi produksi (`npm run build`).
// ANALOGI LARAVEL: mirip vite.config.js bawaan Laravel (Laravel memakai Vite juga), atau webpack.mix.js di versi lama.
import { defineConfig } from "vite"; // fungsi pembantu agar editor memberi petunjuk tipe pada objek konfigurasi
import react from "@vitejs/plugin-react"; // plugin Vite untuk React (transformasi JSX dan hot reload)
import tailwindcss from "@tailwindcss/vite"; // plugin Tailwind CSS versi 4 untuk Vite
import tsconfigPaths from "vite-tsconfig-paths"; // plugin yang membaca alias jalur dari tsconfig.json (misal "@/")
import { TanStackRouterVite } from "@tanstack/router-plugin/vite"; // plugin TanStack Router: membaca folder routes dan membuat peta rute otomatis
import path from "path"; // modul bawaan Node untuk menyusun jalur file

// KONSEP: Vite = dev server + bundler. Saat `npm run dev` ia menyajikan file langsung ke browser (cepat, hot reload); saat `npm run build` ia menggabungkan dan mengecilkan kode ke folder `dist`. Aplikasi ini SPA (satu halaman HTML, perutean di browser), bukan aplikasi yang dirender di server.
// PADANAN LARAVEL: `vite.config.js` Laravel isinya `laravel({ input: ['resources/js/app.js'] })` + plugin framework. Di sini tidak ada Blade/Laravel yang membungkus: Vite sendiri yang menyajikan `index.html`, jadi tidak ada `input` Laravel dan tidak ada perintah `@vite(...)`. Rute halaman datang dari folder `src/routes` (pola file-based), bukan dari `routes/web.php`.
// VITE VS NEXT.JS (bila ditanya): Vite hanya alat build dan dev server; kamu memilih sendiri router, data, dan hosting. Next.js adalah framework penuh (router, render di server/SSR, API route) dan harus berjalan di server Node. Di sini perutean ditambahkan lewat plugin TanStack Router, dan hasil build berupa file statis ke Vercel (lihat `vercel.json`: semua alamat diarahkan ke `index.html`).
// Kalau diubah: menghapus file ini membuat `npm run dev`/`build` memakai bawaan Vite tanpa plugin React, Tailwind, dan peta rute, sehingga JSX, kelas Tailwind, dan alias "@/" tidak terbaca dan build gagal.
export default defineConfig({ // ekspor konfigurasi
  // Kalau diubah: `base: "/"` diganti `/app/` bila situs dipasang di subfolder; semua alamat aset (JS, CSS, gambar) ikut berawalan itu, dan salah isi membuat halaman kosong karena file tidak ditemukan.
  base: "/", // aplikasi dilayani dari akar domain
  // Urutan plugin penting: TanStack Router harus membuat peta rute lebih dulu sebelum React mengubah JSX. Kalau diubah: memindahkan plugin atau menghapusnya mengubah hasil transformasi (misalnya tanpa plugin rute, `routeTree.gen.ts` tidak diperbarui saat file halaman ditambah).
  plugins: [ // daftar plugin, dijalankan berurutan
    // Kalau diubah: bila `routesDirectory` salah, tidak ada halaman yang terdeteksi; `generatedRouteTree` adalah file HASIL generator (jangan diedit tangan, akan ditimpa).
    TanStackRouterVite({ routesDirectory: "./src/routes", generatedRouteTree: "./src/routeTree.gen.ts" }), // baca halaman dari src/routes dan tulis peta rutenya ke src/routeTree.gen.ts (file hasil otomatis)
    react(), // dukungan React
    tailwindcss(), // dukungan Tailwind CSS
    tsconfigPaths(), // dukungan alias jalur dari tsconfig
  ],
  // Aturan resolusi modul: alias "@" di bawah dan plugin `tsconfigPaths()` di atas sama-sama membuat "@/..." berarti `src/...` (dua cara untuk hasil yang sama; salah satunya cukup). Kalau diubah: bila alias dihapus, semua `import ... from "@/..."` gagal ditemukan.
  resolve: { // aturan resolusi modul
    alias: { "@": path.resolve(__dirname, "./src") }, // alias "@" menunjuk ke folder src, sehingga import "@/lib/x" sama dengan src/lib/x
  },
});

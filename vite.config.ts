// PERAN FILE: konfigurasi Vite, alat yang menjalankan server pengembangan (`npm run dev`) dan membangun versi produksi (`npm run build`).
// ANALOGI LARAVEL: mirip vite.config.js bawaan Laravel (Laravel memakai Vite juga), atau webpack.mix.js di versi lama.
import { defineConfig } from "vite"; // fungsi pembantu agar editor memberi petunjuk tipe pada objek konfigurasi
import react from "@vitejs/plugin-react"; // plugin Vite untuk React (transformasi JSX dan hot reload)
import tailwindcss from "@tailwindcss/vite"; // plugin Tailwind CSS versi 4 untuk Vite
import tsconfigPaths from "vite-tsconfig-paths"; // plugin yang membaca alias jalur dari tsconfig.json (misal "@/")
import { TanStackRouterVite } from "@tanstack/router-plugin/vite"; // plugin TanStack Router: membaca folder routes dan membuat peta rute otomatis
import path from "path"; // modul bawaan Node untuk menyusun jalur file

export default defineConfig({ // ekspor konfigurasi
  base: "/", // aplikasi dilayani dari akar domain
  plugins: [ // daftar plugin, dijalankan berurutan
    TanStackRouterVite({ routesDirectory: "./src/routes", generatedRouteTree: "./src/routeTree.gen.ts" }), // baca halaman dari src/routes dan tulis peta rutenya ke src/routeTree.gen.ts (file hasil otomatis)
    react(), // dukungan React
    tailwindcss(), // dukungan Tailwind CSS
    tsconfigPaths(), // dukungan alias jalur dari tsconfig
  ],
  resolve: { // aturan resolusi modul
    alias: { "@": path.resolve(__dirname, "./src") }, // alias "@" menunjuk ke folder src, sehingga import "@/lib/x" sama dengan src/lib/x
  },
});

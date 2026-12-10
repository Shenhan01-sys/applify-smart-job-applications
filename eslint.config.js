// PERAN FILE: konfigurasi ESLint (format flat config, ESLint 9). Dijalankan `npm run lint` (script "lint": "eslint ."). Hanya memeriksa gaya dan kesalahan umum; tidak memengaruhi hasil build.
// ANALOGI LARAVEL: mirip Laravel Pint atau PHP_CodeSniffer yang memeriksa gaya kode PHP, tetapi untuk TypeScript dan React.
import js from "@eslint/js"; // aturan dasar ESLint untuk JavaScript
import eslintPluginPrettier from "eslint-plugin-prettier/recommended"; // konfigurasi siap pakai yang menjalankan Prettier sebagai aturan ESLint dan mematikan aturan gaya yang bentrok
import globals from "globals"; // daftar variabel global (browser, node) agar tidak dianggap tidak terdefinisi
import reactHooks from "eslint-plugin-react-hooks"; // aturan Rules of Hooks React (hook hanya boleh dipanggil di tingkat atas komponen)
import reactRefresh from "eslint-plugin-react-refresh"; // aturan agar file komponen hanya mengekspor komponen (mendukung hot reload)
import tseslint from "typescript-eslint"; // ESLint untuk TypeScript (parser dan aturan)

export default tseslint.config( // tseslint.config menyusun daftar konfigurasi dan memeriksa tipenya
  { ignores: ["dist", ".output", ".vinxi"] }, // folder hasil build yang tidak diperiksa
  // Blok utama untuk file TypeScript dan TSX.
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended], // mewarisi aturan dasar JavaScript dan aturan rekomendasi TypeScript
    // Pola file yang diperiksa: semua berkas .ts dan .tsx di folder mana pun.
    files: ["**/*.{ts,tsx}"],
    languageOptions: { // pengaturan bahasa
      ecmaVersion: 2020, // sintaks JavaScript yang dipahami: ES2020
      globals: globals.browser, // global browser (window, document, dan sebagainya)
    },
    plugins: { // plugin yang dipasang di blok ini
      "react-hooks": reactHooks, // aturan hook React
      "react-refresh": reactRefresh, // aturan hot reload komponen
    },
    rules: { // aturan yang diatur
      ...reactHooks.configs.recommended.rules, // aturan rekomendasi plugin react-hooks
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }], // beri peringatan bila file komponen mengekspor selain komponen (konstanta diizinkan)
      "@typescript-eslint/no-unused-vars": "off", // pemeriksaan variabel tidak terpakai dimatikan
    },
  },
  eslintPluginPrettier, // aturan Prettier ditaruh terakhir agar menimpa aturan gaya sebelumnya
);

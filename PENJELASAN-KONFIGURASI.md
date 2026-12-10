# Penjelasan Konfigurasi Frontend Applify

Berkas ini menjelaskan berkas konfigurasi frontend yang tidak boleh diberi komentar (JSON) dan merangkum yang sudah diberi komentar baris demi baris di dalam berkasnya. Isinya dicek terhadap berkas aslinya pada 10 Desember 2026. Bagian "dipakai oleh" pada tabel dependency diperoleh dengan mencari pernyataan impor di folder `src`, `tests`, dan tiga berkas konfigurasi (`vite.config.ts`, `eslint.config.js`, `playwright.config.ts`).

Folder: `project/.worktrees/v2/applify-smart-job-applications`.

Peta singkat untuk pembaca yang terbiasa dengan Laravel:

| Berkas | Fungsi | Padanan di Laravel |
| --- | --- | --- |
| `package.json` | Daftar dependency dan perintah `npm run ...` | `composer.json` (dependency) ditambah bagian `scripts` di dalamnya |
| `package-lock.json` | Versi pasti tiap dependency yang terpasang | `composer.lock` |
| `tsconfig.json` | Aturan compiler TypeScript | tidak ada padanan langsung (PHP tidak punya tahap ini); paling dekat dengan `phpstan.neon` |
| `vite.config.ts` | Konfigurasi alat build dan server pengembangan | `vite.config.js` bawaan Laravel (Laravel juga memakai Vite) |
| `eslint.config.js` | Aturan pemeriksa gaya kode | Laravel Pint atau PHP_CodeSniffer |
| `.prettierrc` dan `.prettierignore` | Aturan pemformat otomatis | konfigurasi Pint |
| `playwright.config.ts` | Konfigurasi tes browser end-to-end | `tests/Browser` pada Laravel Dusk |
| `vercel.json` | Aturan hosting di Vercel | `.htaccess` atau konfigurasi Nginx (rewrite dan header) |
| `components.json` | Pengaturan generator komponen shadcn/ui | tidak ada padanan; paling dekat dengan `php artisan vendor:publish` |
| `.env.example` | Contoh variabel lingkungan | `.env.example` Laravel |
| `.gitignore` | Berkas yang tidak masuk Git | `.gitignore` Laravel |

Berkas `bun.lockb` dan `bunfig.toml` juga ada di folder ini. `bunfig.toml` hanya berisi `saveTextLockfile = false` untuk alat Bun. `vercel.json` memakai `npm install`, sehingga `package-lock.json` yang dipakai saat deploy; peran `bun.lockb` tidak dipastikan (dugaan: sisa dari templat awal).

## 1. package.json

### 1.1 Bidang utama

| Bidang | Nilai | Arti |
| --- | --- | --- |
| `name` | `tanstack_start_ts` | Nama paket. Ini nama bawaan templat awal, bukan nama produk. Tidak memengaruhi aplikasi karena paket bersifat privat. |
| `private` | `true` | Mencegah paket ini tidak sengaja diterbitkan ke registri npm. |
| `sideEffects` | `false` | Petunjuk untuk bundler: modul di paket ini tidak punya efek samping saat diimpor, sehingga ekspor yang tidak dipakai boleh dibuang (tree shaking). |
| `type` | `module` | Berkas `.js` dibaca sebagai modul ES (`import` dan `export`). Karena itu `eslint.config.js` memakai `import`, bukan `require`. |

### 1.2 Scripts (perintah `npm run <nama>`)

| Perintah | Menjalankan | Keterangan |
| --- | --- | --- |
| `npm run dev` | `vite dev` | Server pengembangan dengan hot reload. Port tidak diatur di `vite.config.ts`, jadi memakai bawaan Vite (5173). |
| `npm run build` | `vite build` | Membangun versi produksi ke folder `dist`. Ini yang dijalankan Vercel (`vercel.json`). |
| `npm run build:dev` | `vite build --mode development` | Build dengan mode `development` (variabel `import.meta.env.MODE` bernilai `development`, dan berkas `.env.development` dibaca bila ada). |
| `npm run preview` | `vite preview` | Menyajikan hasil `dist` secara lokal untuk memeriksa build. |
| `npm run lint` | `eslint .` | Memeriksa gaya dan kesalahan umum sesuai `eslint.config.js`. |
| `npm test` | `node --test "tests/*.test.ts"` | Menjalankan tes unit dan integrasi dengan test runner bawaan Node, langsung dari berkas `.ts` (butuh Node yang mendukung type stripping; mesin ini memakai Node v26.13.0). Saat ini ada 185 berkas tes di `tests/`. |
| `npm run typecheck` | `tsc --noEmit && tsc --noEmit -p tests/e2e/tsconfig.json` | Memeriksa tipe TypeScript untuk aplikasi, lalu untuk tes E2E. `--noEmit` berarti hanya memeriksa, tidak menghasilkan berkas. |
| `npm run test:e2e` | `playwright test` | Tes browser sungguhan sesuai `playwright.config.ts` (23 berkas `*.spec.ts` di `tests/e2e`). |
| `npm run verify` | typecheck, test, test:e2e, lalu build (dirangkai `&&`) | Pemeriksaan lengkap sebelum rilis. Berhenti di langkah pertama yang gagal. |
| `npm run format` | `prettier --write .` | Merapikan seluruh berkas sesuai `.prettierrc` (lebar baris 100, titik koma, tanda kutip ganda, koma di akhir daftar). Berkas yang dikecualikan ada di `.prettierignore`. |

### 1.3 dependencies (ikut terpasang dan dipakai aplikasi)

Kolom "Dipakai oleh" berisi jumlah berkas yang mengimpor paket, disusul contoh. Paket Radix UI dipakai lewat berkas pembungkus shadcn/ui di `src/components/ui`. Dari 46 berkas pembungkus itu, hanya 10 yang diimpor oleh berkas di luar folder `ui`: `alert-dialog`, `badge`, `button`, `card`, `checkbox`, `dialog`, `label`, `progress`, `sheet`, dan `sonner`. Sisanya adalah kode bawaan generator shadcn/ui yang belum dipakai halaman mana pun.

Inti aplikasi

| Paket | Fungsi | Dipakai oleh |
| --- | --- | --- |
| `react`, `react-dom` | Pustaka antarmuka. `react-dom` menjalankan aplikasi di browser. | `react`: 100 berkas. `react-dom`: `src/main.tsx` (`createRoot`) dan `src/routes/applications.tsx` (`createPortal`). |
| `@tanstack/react-router` | Router: mencocokkan alamat URL dengan halaman di `src/routes`. | 44 berkas, misalnya `src/components/AIApplyModal.tsx`. |
| `@tanstack/router-plugin` | Plugin Vite yang membaca `src/routes` dan menulis `src/routeTree.gen.ts` otomatis. | `vite.config.ts` |
| `@supabase/supabase-js` | Klien Supabase untuk login dan akses database PostgreSQL. | `src/lib/supabase.ts`, `src/contexts/AuthContext.tsx` |
| `vite-tsconfig-paths` | Membuat Vite memahami alias jalur dari `tsconfig.json` (`@/...`). | `vite.config.ts` |

Tampilan

| Paket | Fungsi | Dipakai oleh |
| --- | --- | --- |
| `tailwindcss` | Kerangka CSS berbasis kelas utilitas (versi 4). | `src/styles.css` (`@import "tailwindcss"`) |
| `@tailwindcss/vite` | Plugin Tailwind untuk Vite. | `vite.config.ts` |
| `tw-animate-css` | Kelas animasi tambahan untuk Tailwind. | `src/styles.css` |
| `tailwind-merge`, `clsx` | Menggabungkan nama kelas CSS tanpa bentrok, dipakai oleh fungsi `cn()`. | `src/lib/utils.ts` |
| `class-variance-authority` | Mendefinisikan varian komponen (misalnya ukuran dan warna tombol). | 9 berkas, misalnya `src/components/ui/button.tsx` dan `badge.tsx` |
| `lucide-react` | Kumpulan ikon. | 80 berkas |
| `sonner` | Notifikasi toast. | 17 berkas, misalnya `src/components/AIApplyModal.tsx` |
| `@dnd-kit/core` | Seret dan lepas untuk papan lamaran. | `src/routes/applications.tsx` |

Pembungkus shadcn/ui (Radix UI dan sejenisnya)

| Paket | Dipakai oleh |
| --- | --- |
| `@radix-ui/react-accordion` | `src/components/ui/accordion.tsx` |
| `@radix-ui/react-alert-dialog` | `src/components/ui/alert-dialog.tsx` |
| `@radix-ui/react-aspect-ratio` | `src/components/ui/aspect-ratio.tsx` |
| `@radix-ui/react-avatar` | `src/components/ui/avatar.tsx` |
| `@radix-ui/react-checkbox` | `src/components/ui/checkbox.tsx` |
| `@radix-ui/react-collapsible` | `src/components/ui/collapsible.tsx` |
| `@radix-ui/react-context-menu` | `src/components/ui/context-menu.tsx` |
| `@radix-ui/react-dialog` | `src/components/ui/dialog.tsx`, `sheet.tsx`, `command.tsx` |
| `@radix-ui/react-dropdown-menu` | `src/components/ui/dropdown-menu.tsx` |
| `@radix-ui/react-hover-card` | `src/components/ui/hover-card.tsx` |
| `@radix-ui/react-label` | `src/components/ui/label.tsx`, `form.tsx` |
| `@radix-ui/react-menubar` | `src/components/ui/menubar.tsx` |
| `@radix-ui/react-navigation-menu` | `src/components/ui/navigation-menu.tsx` |
| `@radix-ui/react-popover` | `src/components/ui/popover.tsx` |
| `@radix-ui/react-progress` | `src/components/ui/progress.tsx` |
| `@radix-ui/react-radio-group` | `src/components/ui/radio-group.tsx` |
| `@radix-ui/react-scroll-area` | `src/components/ui/scroll-area.tsx` |
| `@radix-ui/react-select` | `src/components/ui/select.tsx` |
| `@radix-ui/react-separator` | `src/components/ui/separator.tsx` |
| `@radix-ui/react-slider` | `src/components/ui/slider.tsx` |
| `@radix-ui/react-slot` | `src/components/ui/button.tsx`, `breadcrumb.tsx`, `form.tsx`, dan satu berkas lain |
| `@radix-ui/react-switch` | `src/components/ui/switch.tsx` |
| `@radix-ui/react-tabs` | `src/components/ui/tabs.tsx` |
| `@radix-ui/react-toggle` | `src/components/ui/toggle.tsx` |
| `@radix-ui/react-toggle-group` | `src/components/ui/toggle-group.tsx` |
| `@radix-ui/react-tooltip` | `src/components/ui/tooltip.tsx` |
| `cmdk` | `src/components/ui/command.tsx` |
| `embla-carousel-react` | `src/components/ui/carousel.tsx` |
| `input-otp` | `src/components/ui/input-otp.tsx` |
| `react-day-picker` | `src/components/ui/calendar.tsx` |
| `react-hook-form` | `src/components/ui/form.tsx` |
| `react-resizable-panels` | `src/components/ui/resizable.tsx` |
| `recharts` | `src/components/ui/chart.tsx` |
| `vaul` | `src/components/ui/drawer.tsx` |

Terpasang tetapi tidak diimpor di mana pun (pencarian impor pada 10 Desember 2026)

| Paket | Catatan |
| --- | --- |
| `@cloudflare/vite-plugin` | Tidak diimpor, termasuk di `vite.config.ts`. Dugaan: sisa templat awal yang menargetkan Cloudflare. Deploy sekarang lewat Vercel. |
| `@dnd-kit/sortable`, `@dnd-kit/utilities` | Tidak diimpor. Papan lamaran hanya memakai `@dnd-kit/core`. |
| `@hookform/resolvers`, `zod` | Tidak diimpor. Validasi formulir ditulis sendiri di `src/lib` (misalnya `profileForms.ts`), bukan lewat skema zod. |
| `@tanstack/react-query` | Tidak diimpor. Pengambilan data memakai fungsi di `src/services` dan hook di `src/hooks`, bukan React Query. |
| `date-fns` | Tidak diimpor. Tanggal dihitung dengan `Date` bawaan JavaScript. |

### 1.4 devDependencies (hanya untuk pengembangan, tidak masuk hasil build)

| Paket | Fungsi | Dipakai oleh |
| --- | --- | --- |
| `typescript` | Compiler dan pemeriksa tipe (`tsc`). | Perintah `npm run typecheck` |
| `vite` | Alat build dan server pengembangan. | `vite.config.ts`, semua perintah `vite ...` |
| `@vitejs/plugin-react` | Dukungan JSX dan hot reload React di Vite. | `vite.config.ts` |
| `eslint` | Pemeriksa gaya dan kesalahan kode. | Perintah `npm run lint` |
| `@eslint/js` | Aturan dasar ESLint untuk JavaScript. | `eslint.config.js` |
| `typescript-eslint` | Parser dan aturan ESLint untuk TypeScript. | `eslint.config.js` |
| `eslint-plugin-react-hooks` | Aturan penggunaan hook React. | `eslint.config.js` |
| `eslint-plugin-react-refresh` | Aturan agar berkas komponen aman untuk hot reload. | `eslint.config.js` |
| `eslint-plugin-prettier` | Menjalankan Prettier sebagai aturan ESLint. | `eslint.config.js` (`eslint-plugin-prettier/recommended`) |
| `eslint-config-prettier` | Mematikan aturan ESLint yang bentrok dengan Prettier. Tidak diimpor langsung; dibaca oleh `eslint-plugin-prettier/recommended` (terlihat di berkas `recommended.js` paket itu di `node_modules`). | Tidak langsung |
| `prettier` | Pemformat kode. | Perintah `npm run format` dan `eslint-plugin-prettier` |
| `globals` | Daftar variabel global browser untuk ESLint. | `eslint.config.js` |
| `@playwright/test` | Kerangka tes browser end-to-end. | 17 berkas, yaitu `playwright.config.ts` dan 16 berkas tes di `tests/e2e` |
| `@types/node` | Tipe untuk API Node (`node:fs`, `process`). | Tidak diimpor; dipakai oleh `tests/e2e/tsconfig.json` (`"types": ["node"]`) |
| `@types/react`, `@types/react-dom` | Tipe untuk React. | Tidak diimpor; dibaca otomatis oleh TypeScript |

## 2. tsconfig.json

TypeScript hanya memeriksa tipe (`noEmit`); hasil build dibuat oleh Vite. Berkas ini sudah memuat dua komentar judul (`/* Bundler mode */` dan `/* Linting */`) dan tidak ditambah lagi.

| Opsi | Nilai | Arti |
| --- | --- | --- |
| `include` | `src/**/*.ts`, `src/**/*.tsx`, `vite.config.ts`, `eslint.config.js` | Berkas yang diperiksa. `eslint.config.js` ikut terdaftar, tetapi karena `allowJs` tidak diaktifkan berkas `.js` tidak benar-benar diperiksa tipenya (dugaan dari perilaku bawaan TypeScript, tidak diuji). |
| `target` | `ES2022` | Versi bahasa JavaScript yang dipahami. Vite yang menurunkan kodenya untuk browser. |
| `jsx` | `react-jsx` | Memakai transformasi JSX baru, sehingga berkas komponen tidak perlu `import React`. |
| `module` | `ESNext` | Memakai sintaks modul ES terbaru. |
| `lib` | `ES2022`, `DOM`, `DOM.Iterable` | Tipe bawaan yang tersedia: fitur ES2022 dan API browser (`document`, `fetch`, dan sebagainya). |
| `types` | `vite/client` | Satu-satunya paket tipe global yang dimuat otomatis: tipe `import.meta.env` dan impor aset. Karena itu `@types/node` tidak aktif di folder `src`. |
| `moduleResolution` | `Bundler` | Cara mencari modul mengikuti perilaku bundler seperti Vite. |
| `allowImportingTsExtensions` | `true` | Membolehkan `import "./x.ts"` dengan akhiran `.ts` (dipakai di `src/lib`). Hanya sah bersama `noEmit`. |
| `verbatimModuleSyntax` | `false` | Impor yang hanya berisi tipe boleh ditulis tanpa kata `type`. |
| `noEmit` | `true` | Tidak menghasilkan berkas JavaScript. |
| `skipLibCheck` | `true` | Tidak memeriksa berkas `.d.ts` milik pustaka, supaya pemeriksaan lebih cepat. |
| `strict` | `true` | Mengaktifkan semua pemeriksaan ketat (null, tipe implisit `any`, dan lain-lain). |
| `noUnusedLocals` | `false` | Variabel lokal yang tidak dipakai tidak dianggap galat. |
| `noUnusedParameters` | `false` | Parameter yang tidak dipakai tidak dianggap galat. |
| `noFallthroughCasesInSwitch` | `true` | `case` pada `switch` yang berlanjut ke `case` berikutnya tanpa `break` dianggap galat. |
| `noUncheckedSideEffectImports` | `true` | `import "./x"` tanpa nama pun harus menunjuk berkas yang ada. |
| `paths` | `"@/*": ["./src/*"]` | Alias: `@/lib/x` berarti `src/lib/x`. Vite memakai alias yang sama lewat `vite-tsconfig-paths` dan lewat `resolve.alias` di `vite.config.ts`. |

Tes E2E punya `tests/e2e/tsconfig.json` sendiri yang mewarisi berkas ini, menambah `types: ["node"]`, dan memeriksa `tests/e2e/**/*.ts` serta `playwright.config.ts`.

## 3. vercel.json

| Bagian | Isi | Arti |
| --- | --- | --- |
| `framework` | `vite` | Vercel mengenali proyek sebagai Vite. |
| `buildCommand` | `vite build` | Perintah build produksi. |
| `outputDirectory` | `dist` | Folder hasil build yang disajikan. |
| `installCommand` | `npm install` | Cara memasang dependency saat deploy. |
| `rewrites` | `/((?!downloads/).*)` ke `/index.html` | Semua alamat, kecuali yang diawali `downloads/`, dijawab dengan `index.html`. Aplikasi ini satu halaman (SPA): alamat seperti `/approvals` tidak punya berkas sendiri, sehingga router di browser yang memilih halamannya. Alamat `downloads/` dikecualikan agar berkas unduhan ekstensi (`public/downloads/applify-extension-uat.zip`) tidak tertelan. |
| `headers` untuk semua alamat | `Cache-Control: public, max-age=0, must-revalidate` | Browser selalu memeriksa versi terbaru sebelum memakai salinan lama. |
| | `X-Content-Type-Options: nosniff` | Browser tidak menebak jenis berkas. |
| | `X-Frame-Options: DENY` | Halaman tidak boleh dibuka di dalam frame situs lain (mencegah clickjacking). |
| | `Referrer-Policy: strict-origin-when-cross-origin` | Ke situs lain hanya asal (domain) yang dikirim sebagai perujuk, bukan alamat lengkap. |
| | `Permissions-Policy: camera=(), microphone=(), geolocation=()` | Kamera, mikrofon, dan lokasi dimatikan untuk halaman ini. |
| | `Strict-Transport-Security: max-age=31536000; includeSubDomains` | Browser dipaksa memakai HTTPS selama satu tahun, termasuk subdomain. |
| `headers` untuk `/downloads/applify-extension-uat.zip` | `Content-Type: application/zip` dan `Content-Disposition: attachment; filename="applify-extension-uat.zip"` | Berkas diunduh, bukan dibuka di browser, dengan nama yang tetap. |

Tidak ada header `Content-Security-Policy` di berkas ini.

## 4. components.json

Dibaca oleh perintah generator shadcn/ui (`npx shadcn add <komponen>`), yang menyalin kode komponen ke `src/components/ui`. Tidak dibaca saat aplikasi berjalan.

| Bidang | Nilai | Arti |
| --- | --- | --- |
| `$schema` | alamat skema shadcn | Membantu editor memberi petunjuk isian. |
| `style` | `new-york` | Gaya visual komponen. |
| `rsc` | `false` | Tanpa React Server Components. |
| `tsx` | `true` | Komponen dibuat dalam TypeScript (`.tsx`). |
| `tailwind.css` | `src/styles.css` | Berkas CSS yang memuat Tailwind dan variabel warna. |
| `tailwind.baseColor` | `slate` | Palet warna dasar. |
| `tailwind.cssVariables` | `true` | Warna dipakai lewat variabel CSS (mendukung mode gelap). |
| `tailwind.prefix` | kosong | Kelas Tailwind tanpa awalan. |
| `iconLibrary` | `lucide` | Ikon dari `lucide-react`. |
| `rtl` | `false` | Tulisan kiri ke kanan. |
| `aliases` | `components`, `utils`, `ui`, `lib`, `hooks` | Lokasi tujuan berkas hasil generator, memakai alias `@/`. |
| `registries` | `{}` | Tanpa sumber komponen tambahan. |

## 5. Berkas yang sudah diberi komentar di dalamnya

| Berkas | Isi singkat |
| --- | --- |
| `vite.config.ts` | Daftar plugin Vite (router, React, Tailwind, alias) dan alias `@` ke `src`. |
| `eslint.config.js` | Aturan: TypeScript, hook React, hot reload, dan Prettier. Folder `dist`, `.output`, `.vinxi` diabaikan. Aturan variabel tidak terpakai dimatikan. |
| `playwright.config.ts` | Memilih browser (variabel `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, lalu Google Chrome macOS, lalu cache Playwright, lalu jalur Linux). Satu worker, tanpa pengulangan, server `vite dev` di 127.0.0.1 dengan Supabase dan backend palsu, mode demo dan penagihan dimatikan. |
| `.env.example` | Tiga variabel yang aktif (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`) dan daftar rahasia Edge Function yang dikomentari. |
| `.gitignore` | Log, `node_modules`, hasil build, berkas `.env`, berkas editor, serta hasil tes Playwright. |

Variabel `VITE_` yang dibaca kode: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`, `VITE_ENABLE_BYOK_UI`, `VITE_MOCK_MODE`, dan `VITE_ENABLE_BILLING` (lihat `src/lib/appConfig.ts`). Dua yang terakhir tidak tertulis di `.env.example`; keduanya hanya diberi nilai di `playwright.config.ts`. Variabel yang berawalan `VITE_` ikut tertanam di kode yang dikirim ke browser, sehingga tidak boleh berisi rahasia.

## 6. Pertanyaan yang mungkin muncul saat sidang

1. Mengapa memakai Vite dan bukan Next.js? Vite membangun aplikasi satu halaman (SPA): semua halaman dijawab `index.html` dan router di browser memilih halamannya (lihat `rewrites` di `vercel.json`). Tidak ada rendering di server frontend, karena logika server ada di backend Fastify dan Supabase.
2. Apa bedanya `dependencies` dan `devDependencies`? Yang pertama dipakai kode aplikasi. Yang kedua hanya alat bantu (tes, pemeriksa gaya, compiler) dan tidak masuk hasil build.
3. Mengapa ada paket yang terpasang tetapi tidak diimpor? Paket seperti `zod`, `date-fns`, dan `@tanstack/react-query` berasal dari templat awal dan belum dibuang. Menghapusnya hanya mengecilkan `node_modules`; ukuran hasil build tidak berubah karena bundler tidak memuat paket yang tidak diimpor.
4. Apa fungsi `@/` pada impor? Alias ke folder `src`, didefinisikan di `tsconfig.json` (`paths`) dan `vite.config.ts` (`resolve.alias`).
5. Apakah kunci di `.env.example` rahasia? Tidak. Isinya hanya alamat dan kunci anon Supabase yang memang publik. Akses data dibatasi oleh aturan Row Level Security di database. Rahasia server (kunci AI) disimpan sebagai secret di Supabase, bukan di berkas ini.

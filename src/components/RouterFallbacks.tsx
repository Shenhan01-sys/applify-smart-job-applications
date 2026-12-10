/*
 * =====================================================================================================
 * RouterFallbacks.tsx : layar cadangan router (halaman galat dan halaman 404)
 * =====================================================================================================
 *
 * PERAN FILE
 * Dua komponen layar penuh yang dipakai TanStack Router bila (1) sebuah halaman gagal dirender karena galat tak terduga,
 * atau (2) alamat URL tidak cocok dengan rute mana pun. Teksnya berbahasa Indonesia dan memberi jalan keluar
 * (coba lagi, ke Dashboard, ke beranda).
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipasang di src/main.tsx lewat opsi createRouter: defaultErrorComponent dan defaultNotFoundComponent. Diimpor juga oleh
 *     src/router.tsx (yang sendiri tidak dipakai) dan disebut di src/routes/__root.tsx (layar 404 bersama).
 *   - Memanggil: Link dan useRouter dari @tanstack/react-router, ikon AlertTriangle dari lucide-react.
 *   - Dijaga tes: tests/jobsPage.test.ts (teks Indonesia ada, teks Inggris bawaan tidak ada).
 *
 * ANALOGI LARAVEL
 * Mirip resources/views/errors/500.blade.php dan 404.blade.php: tampilan yang muncul otomatis saat terjadi galat atau rute
 * tidak ditemukan. Bedanya, ini dirender di browser oleh React, bukan oleh server.
 *
 * DAFTAR ISI
 *   - DefaultErrorComponent    : layar "Terjadi kesalahan" dengan tombol coba lagi.
 *   - DefaultNotFoundComponent : layar 404 "Halaman tidak ditemukan".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kapan DefaultErrorComponent muncul?
 *   J: Saat komponen halaman melempar galat ketika dirender atau memuat data. TanStack Router menangkapnya (seperti
 *      error boundary) dan menampilkan layar ini sebagai pengganti layar putih kosong.
 *   T: Kenapa detail galat hanya tampil di mode pengembangan?
 *   J: Kondisi import.meta.env.DEV hanya true saat `vite dev`. Di produksi pesan teknis disembunyikan agar tidak
 *      membingungkan pengguna atau membocorkan detail internal.
 *   T: Apa beda tombol "Coba lagi" dan link "Ke Dashboard"?
 *   J: "Coba lagi" meminta router mengambil ulang data (router.invalidate) dan mengatur ulang batas galat (reset).
 *      Link ke /dashboard adalah <a href> biasa yang memuat ulang seluruh aplikasi dari awal.
 */

// Link = komponen tautan antar halaman tanpa memuat ulang seluruh aplikasi (seperti <a href="{{ route(...) }}"> tetapi mulus);
// useRouter = hook (fungsi khusus React) untuk mengakses objek router, di sini untuk meminta data diambil ulang.
import { Link, useRouter } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG berbentuk komponen React. AlertTriangle = ikon segitiga peringatan.
import { AlertTriangle } from "lucide-react";

/**
 * Layar cadangan untuk router: dipakai saat sebuah halaman gagal dirender (error tak terduga) atau
 * alamat tidak ada. Semua teks berbahasa Indonesia; detail teknis hanya tampil di mode pengembangan.
 */
// Props (destructuring dari objek argumen): `error` = objek galat yang tertangkap; `reset` = fungsi dari router untuk mengatur
// ulang batas galat agar halaman dicoba dirender lagi. Tipe inline `{ error: Error; reset: () => void }` menjelaskan bentuk props.
// Nilai kembali: elemen JSX satu layar penuh. Struktur: wadah tengah layar > ikon peringatan > judul > teks penjelasan >
// (hanya mode dev) kotak <pre> berisi error.message > tiga tombol: Coba lagi, Ke Dashboard, Ke beranda.
// `{kondisi && (<elemen/>)}` = render bersyarat: elemen hanya muncul bila kondisi benar (mirip @if di Blade).
// Kalau diubah: menghapus pemanggilan reset() membuat galat tetap tampil walau data sudah diambil ulang.
// Handler tombol "Coba lagi" (onClick): router.invalidate() menandai data rute basi supaya diambil ulang, lalu reset()
// mencoba merender ulang halaman yang tadi gagal.
export function DefaultErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  // Objek router; dipakai oleh handler tombol "Coba lagi" di bawah.
  const router = useRouter();
  return ( // kembalikan halaman galat
    // Wadah terluar: layar penuh dengan isi di tengah (kelas Tailwind seperti class CSS utilitas).
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      {/* Kotak peringatan (role alert). */}
      <div role="alert" className="max-w-md text-center">
        {/* Lingkaran ikon peringatan. */}
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
          {/* Ikon peringatan. */}
          <AlertTriangle className="h-8 w-8 text-destructive" aria-hidden="true" />
        </div>
        {/* Judul halaman galat. */}
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Terjadi kesalahan</h1>
        {/* Penjelasan: data aman, coba muat ulang. */}
        <p className="mt-2 text-sm text-muted-foreground">
          {/* Teks penjelas: data aman, coba muat ulang atau kembali ke beranda. */}
          Halaman ini gagal dimuat. Data kamu aman. Coba muat ulang, dan kalau masih gagal, kembali ke beranda.
        </p>
        {/* Rincian galat teknis hanya saat mode pengembangan. */}
        {import.meta.env.DEV && error?.message && (
          // Kotak pre berisi pesan galat teknis; hanya tampil di mode pengembangan (DEV).
          <pre className="mt-4 max-h-40 overflow-auto rounded-md bg-muted p-3 text-left font-mono text-xs text-destructive">
            {/* Pesan galat teknis. */}
            {error.message}
          </pre>
        )}
        {/* Baris tombol. */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {/* Tombol Coba lagi: router.invalidate() memaksa data rute dimuat ulang, reset() memulihkan batas galat. */}
          <button
            // Jenis tombol button (bukan submit form).
            type="button"
            // Saat diklik: jalankan dua langkah berikut.
            onClick={() => {
              // Minta router mengambil ulang data rute yang basi.
              router.invalidate();
              // Atur ulang batas galat agar halaman dicoba dirender lagi.
              reset();
            }}
            // Kelas tampilan tombol utama.
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {/* Teks tombol. */}
            Coba lagi
          </button>
          {/* Tautan ke Dashboard. */}
          <a
            // Tautan biasa ke /dashboard; memuat ulang seluruh aplikasi.
            href="/dashboard"
            // Kelas tampilan tombol sekunder (garis tepi).
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {/* Teks tautan. */}
            Ke Dashboard
          </a>
          {/* Tautan ke beranda. */}
          <a
            // Tautan ke beranda (/).
            href="/"
            // Kelas tampilan tombol sekunder.
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            {/* Teks tautan. */}
            Ke beranda
          </a>
        </div>
      </div>
    </div>
  );
}

/**
 * Layar 404. Tidak menerima props. Mengembalikan JSX: angka 404 besar, judul "Halaman tidak ditemukan", penjelasan, dan
 * satu <Link to="/"> ke beranda. `aria-hidden="true"` pada angka 404 menyembunyikannya dari pembaca layar karena judul
 * di bawahnya sudah menyampaikan maknanya.
 * Kalau diubah: mengganti to="/" mengubah tujuan tombol; Link memakai router (tanpa muat ulang halaman penuh).
 */
export function DefaultNotFoundComponent() {
  return ( // kembalikan halaman 404
    // Wadah terluar layar 404: isi di tengah layar.
    <div className="flex min-h-screen items-center justify-center px-4">
      {/* Kotak tengah. */}
      <div className="max-w-md text-center">
        {/* Angka 404. */}
        <p className="text-7xl font-bold text-gradient-primary" aria-hidden="true">404</p>
        {/* Judul tidak ditemukan. */}
        <h1 className="mt-4 text-xl font-semibold">Halaman tidak ditemukan</h1>
        {/* Penjelasan. */}
        <p className="mt-2 text-sm text-muted-foreground">
          {/* Teks penjelas: halaman tidak ada atau dipindahkan. */}
          Halaman yang kamu cari tidak ada atau sudah dipindahkan. Kamu bisa kembali ke beranda dan melanjutkan dari sana.
        </p>
        {/* Pembungkus tautan. */}
        <div className="mt-6">
          {/* Tautan kembali ke beranda. */}
          <Link
            // Tujuan tautan: beranda (/) tanpa memuat ulang seluruh aplikasi.
            to="/"
            // Kelas tampilan tombol gradasi.
            className="inline-flex min-h-11 items-center justify-center rounded-md gradient-primary px-5 py-2 text-sm font-medium text-white"
          >
            {/* Teks tautan. */}
            Ke beranda
          </Link>
        </div>
      </div>
    </div>
  );
}

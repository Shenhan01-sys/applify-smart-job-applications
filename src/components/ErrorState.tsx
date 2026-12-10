/*
 * =====================================================================================================
 * ErrorState.tsx : tampilan galat standar ("Data belum bisa dimuat") dengan tombol Coba lagi
 * =====================================================================================================
 *
 * PERAN FILE
 * Satu komponen kotak merah untuk halaman yang gagal memuat data. Komponen ini selalu menyebut apa yang terjadi dan menawarkan
 * tombol "Coba lagi" bila pemanggil memberi fungsi `onRetry`, supaya pengguna tidak melihat layar kosong atau data palsu.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh halaman: src/routes/jobs.tsx, approvals.tsx, settings.tsx, automation-settings.tsx, skill-radar.tsx
 *     (cari `import { ErrorState }`). Tiap halaman mengisi `message` dan `onRetry` dari hasil useQuery atau fetch miliknya.
 *   - Beda dengan src/components/RouterFallbacks.tsx: itu untuk galat tak terduga seluruh halaman; ini untuk galat memuat
 *     data yang ditangani halaman sendiri.
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-error-state message="..." />` yang di-@include di banyak view, dengan slot tombol aksi.
 * Props = atribut komponen; nilai bawaan (`title = "..."`) = default argument seperti `$title = 'Data belum...'`.
 *
 * DAFTAR ISI
 *   - ErrorState : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kapan tombol Coba lagi tampil?
 *   J: Hanya bila `onRetry` diberikan (`{onRetry && (...)}`). Tanpa onRetry, komponen hanya menampilkan pesan.
 *   T: Untuk apa `retrying`?
 *   J: Menandai pengambilan ulang sedang berjalan: tombol dimatikan (disabled) dan ikon berputar, supaya tidak diklik berulang.
 *   T: Kenapa ada role="alert"?
 *   J: Atribut aksesibilitas: pembaca layar langsung membacakan isi kotak saat muncul.
 */

// lucide-react = pustaka ikon SVG berbentuk komponen React: AlertCircle (ikon galat), Loader2 (spinner), RefreshCw (muat ulang).
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";

// Props (destructuring dengan nilai bawaan): `title` (bawaan "Data belum bisa dimuat"), `message` (wajib, penjelasan),
// `onRetry` (fungsi opsional untuk tombol Coba lagi), `retrying` (bawaan false), `className` (kelas CSS tambahan dari pemanggil).
// Nilai kembali: JSX kotak merah. Tidak ada state sendiri: `retrying` dikelola induk lewat props.
// Struktur JSX di bawah: <div role="alert"> > lingkaran ikon > <h2>{title}</h2> > <p>{message}</p> > tombol (bila onRetry).
// Template string `...${className}` menambahkan kelas dari pemanggil di ujung daftar kelas bawaan.
// Kalau diubah: mengganti `disabled={retrying}` dengan false membuat tombol bisa diklik berkali-kali selagi memuat.
/**
 * Keadaan galat standar untuk halaman yang gagal memuat data. Selalu menyebut apa yang terjadi dan
 * menawarkan "Coba lagi", supaya pengguna tidak melihat layar kosong atau data palsu.
 */
export function ErrorState({
  title = "Data belum bisa dimuat", // judul bawaan kotak galat
  message, // pesan galat yang ditampilkan
  onRetry, // callback tombol "Coba lagi" (bila tidak ada, tombol tidak tampil)
  retrying = false, // true saat pemuatan ulang berjalan (tombol mati, spinner)
  className = "", // kelas tambahan dari pemanggil
// Awal tipe props (objek destructuring di atas).
}: {
  title?: string; // tipe judul opsional
  message: string; // tipe pesan wajib
  onRetry?: () => void; // tipe callback coba lagi
  retrying?: boolean; // tipe penanda memuat ulang
  className?: string; // tipe kelas tambahan
// Penutup tipe props lalu isi fungsi.
}) {
  return ( // kembalikan kotak galat
    // Kotak galat; role alert agar pembaca layar langsung membacakan.
    <div role="alert" className={`rounded-2xl border border-red-200 bg-red-50/70 px-5 py-6 text-center sm:px-6 ${className}`}>
      {/* Lingkaran ikon peringatan. */}
      <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full bg-red-100">
        {/* Ikon peringatan. */}
        <AlertCircle className="h-5 w-5 text-red-600" aria-hidden="true" />
      </div>
      {/* Judul galat. */}
      <h2 className="text-base font-semibold text-red-800">{title}</h2>
      {/* Pesan galat. */}
      <p className="mx-auto mt-1 max-w-md text-sm text-red-700">{message}</p>
      {/* Tombol Coba lagi, hanya bila pemanggil memberi onRetry. */}
      {onRetry && (
        // Tombol coba lagi (hanya bila onRetry diberikan).
        <button
          // Jenis button agar tidak mengirim form.
          type="button"
          // Klik memanggil callback dari pemanggil.
          onClick={onRetry}
          // Mati selama pemuatan ulang berjalan.
          disabled={retrying}
          // Kelas tampilan tombol.
          className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-300 bg-white px-5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
        >
          {/* Ikon: spinner saat memuat ulang, selain itu ikon segarkan. */}
          {retrying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
          {/* Teks tombol. */}
          Coba lagi
        </button>
      )}
    </div>
  );
}

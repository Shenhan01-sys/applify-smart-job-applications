/*
 * =====================================================================================================
 * ReturnLink.tsx : tautan "Kembali ke ..." ke halaman asal
 * =====================================================================================================
 *
 * PERAN FILE
 * Kadang pengguna dikirim dari satu halaman ke halaman lain untuk melengkapi sesuatu (misalnya dari /approvals ke Pengaturan
 * Agen untuk mengisi Data Pribadi). Halaman tujuan membaca query `?dari=persetujuan`, lalu komponen ini menampilkan tautan
 * "Kembali ke Persetujuan". Bila halaman dibuka langsung dari menu (tanpa query), komponen tidak menampilkan apa pun.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/settings.tsx dan src/routes/automation-settings.tsx.
 *   - Memakai returnTarget dan tipe ReturnSearch dari src/lib/returnTo.ts. Tujuan kembali hanya dari daftar tetap
 *     RETURN_TARGETS di sana, tidak pernah alamat bebas dari URL (mencegah open redirect).
 *   - Tes: tests/returnTo.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip tombol "kembali" yang memakai `redirect()->back()` atau `url()->previous()`, tetapi aman: tujuan hanya dari whitelist.
 * Komponen = Blade component `<x-return-link :search="$search" />`; props = atributnya.
 *
 * DAFTAR ISI
 *   - ReturnLink : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak langsung memakai nilai `dari` dari URL sebagai tujuan?
 *   J: Itu membuka celah open redirect (pengguna bisa dikirim ke situs lain lewat tautan buatan). Karena itu nilai dicocokkan
 *      dengan daftar tetap RETURN_TARGETS.
 *   T: Kapan komponen mengembalikan null?
 *   J: Saat returnTarget(search) tidak menemukan tujuan: halaman dibuka tanpa `dari` yang sah.
 */

// Link dari TanStack Router = tautan antar halaman tanpa memuat ulang seluruh aplikasi.
import { Link } from "@tanstack/react-router";
// lucide-react = pustaka ikon SVG berbentuk komponen React; ArrowLeft = panah kiri.
import { ArrowLeft } from "lucide-react";
// returnTarget(search) = ubah query `dari` menjadi { to, label } dari whitelist (atau null); `type ReturnSearch` = tipe query (hanya untuk TypeScript).
import { returnTarget, type ReturnSearch } from "@/lib/returnTo";

// Props (destructuring): `search` = query dari router (boleh null/undefined); `className` = kelas CSS tambahan (bawaan teks kosong).
// Nilai kembali: null (tidak menggambar apa pun) atau <Link>. Tidak ada state.
// Struktur JSX di bawah: <Link to={target.to}> berisi ikon panah dan teks `target.label`.
// Kalau diubah: menghapus baris `if (!target) return null` membuat komponen error saat target null (target.to dibaca dari null).
// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/returnTo.test.ts, e2e settings.spec) | E2E BELUM
/** Tautan kembali ke halaman asal (lib/returnTo.ts). Tidak tampil bila halaman dibuka langsung dari menu. */
export function ReturnLink({ search, className = "" }: { search: ReturnSearch | null | undefined; className?: string }) {
  const target = returnTarget(search); // hitung tujuan kembali dari parameter pencarian URL (returnTarget)
  if (!target) return null; // tanpa tujuan sah: tidak menggambar apa pun
  return ( // kembalikan tautan kembali
    // Tautan router (tanpa muat ulang) ke tujuan kembali.
    <Link
      // Tujuan hasil returnTarget.
      to={target.to}
      // Penanda untuk tes otomatis.
      data-testid="return-link"
      // Kelas tampilan; className dari pemanggil ditambahkan di akhir.
      className={`inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[#0A5BE0] hover:underline underline-offset-2 ${className}`}
    >
      {/* Ikon panah dan label tujuan. */}
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {target.label}
    </Link>
  );
}

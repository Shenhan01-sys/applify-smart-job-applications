/**
 * approvalsEmpty.ts : teks "keadaan kosong" untuk tab "Menunggu" di halaman Persetujuan (/approvals).
 *
 * PERAN
 * Bila tidak ada lamaran yang menunggu persetujuan, layar harus menjelaskan alasannya dengan benar. Ada dua keadaan yang
 * berbeda: pengguna belum pernah punya persetujuan sama sekali (perlu diarahkan mencari lowongan), atau semua persetujuan
 * sudah diperiksa (ada riwayatnya). Memakai kalimat "Semua sudah diperiksa" untuk pengguna baru adalah keliru, jadi
 * file ini memilih kalimat berdasarkan jumlah riwayat.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh `src/routes/approvals.tsx` (baris `pendingEmptyState(tabs.history.length)`), dan diuji
 *   oleh `tests/approvalsEmpty.test.ts`.
 * - File ini tidak memanggil modul lain (murni, bisa dites dengan `node --test`).
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti `@forelse ($approvals as $a) ... @empty <p>Belum ada ...</p> @endforelse` di Blade, tetapi dengan dua versi
 * pesan "@empty" yang dipilih berdasarkan `$history->count()`.
 *
 * DAFTAR ISI
 * - `PendingEmptyKind`, `PendingEmptyState`  : tipe hasil.
 * - `NEVER_HAD_ANY_TITLE/BODY`               : teks untuk pengguna yang belum pernah punya persetujuan.
 * - `ALL_CHECKED_TITLE/BODY`                 : teks untuk pengguna yang semua persetujuannya sudah diperiksa.
 * - `pendingEmptyState(historyCount)`        : memilih salah satu.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa teks dipisah ke file sendiri, bukan ditulis di komponen?"
 *    Jawab: supaya mudah diuji tanpa merender React, dan supaya teks tidak tercecer.
 * 2. "Apa yang menentukan `all_checked`?"
 *    Jawab: `historyCount > 0`, yaitu ada paling sedikit satu persetujuan di riwayat (disetujui, ditolak, atau kedaluwarsa).
 */

/**
 * Teks keadaan kosong tab Menunggu di halaman Persetujuan, murni supaya bisa dites dengan `node --test`.
 *
 * Pengguna yang belum pernah punya persetujuan apa pun tidak boleh membaca "Semua sudah diperiksa": belum ada
 * yang diperiksa. Kalimat itu hanya benar bila riwayatnya berisi persetujuan.
 */

// Dua jenis keadaan kosong. Union type = nilai hanya boleh salah satu dari dua teks ini.
export type PendingEmptyKind = "never_had_any" | "all_checked";

// Bentuk hasil: jenisnya (`kind`, bisa dipakai tes atau gaya tampilan), judul, dan isi kalimat.
export interface PendingEmptyState {
  kind: PendingEmptyKind; // jenis keadaan kosong: "never_had_any" (belum pernah punya persetujuan) atau "all_checked" (semua sudah diperiksa)
  title: string; // judul pendek di kartu kosong
  body: string; // kalimat penjelas di bawah judul
}

// Teks untuk pengguna yang belum pernah punya persetujuan. Mengarahkan ke pencarian lowongan.
export const NEVER_HAD_ANY_TITLE = "Belum ada lamaran yang menunggu persetujuan";
// Kalimat isi untuk pengguna baru. Nilai string ditulis di baris berikutnya karena panjang.
export const NEVER_HAD_ANY_BODY =
  "Jalankan pencarian lowongan dulu. Draf lamaran yang kamu ajukan dari halaman Lowongan akan muncul di sini untuk kamu setujui."; // arahan: jalankan pencarian lowongan dulu, nanti drafnya muncul di halaman ini

// Teks untuk pengguna yang punya riwayat dan tidak ada lagi yang menunggu.
export const ALL_CHECKED_TITLE = "Semua sudah diperiksa";
// Di dalam string ini tanda kutip dua ditulis dengan garis miring terbalik di depannya (di-escape) supaya tidak menutup string lebih awal.
export const ALL_CHECKED_BODY =
  "Tidak ada lamaran yang menunggu persetujuanmu. Draf baru dari halaman Lowongan (tombol \"Ajukan ke Persetujuan\") muncul di sini."; // arahan: draf baru dari halaman Lowongan akan muncul di sini

/**
 * Memilih teks keadaan kosong.
 * Parameter: `historyCount` = jumlah persetujuan di riwayat. Nilai kembali: `PendingEmptyState`.
 * Kalau diubah: membalik kondisi `> 0` membuat pengguna baru membaca "Semua sudah diperiksa" (kesalahan yang justru dicegah file ini).
 */
/** `historyCount`: jumlah persetujuan di riwayat (disetujui, ditolak, atau kedaluwarsa). */
export function pendingEmptyState(historyCount: number): PendingEmptyState {
  // Ada riwayat (historyCount lebih dari 0) berarti pengguna pernah punya persetujuan, jadi tampilkan versi "semua sudah diperiksa".
  if (historyCount > 0) return { kind: "all_checked", title: ALL_CHECKED_TITLE, body: ALL_CHECKED_BODY };
  // Tidak ada riwayat berarti pengguna baru, jadi tampilkan versi "belum pernah punya" yang mengarahkan ke pencarian lowongan.
  return { kind: "never_had_any", title: NEVER_HAD_ANY_TITLE, body: NEVER_HAD_ANY_BODY };
}

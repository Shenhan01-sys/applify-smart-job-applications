/**
 * supabase/functions/_shared/match-score-policy.ts : aturan tunggal untuk skor kecocokan (0-100) dari model AI.
 *
 * PERAN FILE
 * Satu fungsi kecil yang mengubah angka `matchScore` dari jawaban model menjadi bilangan bulat 0-100, atau `null`
 * bila model tidak memberi angka yang masuk akal. Intinya: skor yang hilang tetap "tidak diketahui" (null) dan
 * tidak diganti angka karangan. Skor milik baris `jobs` yang dipakai bersama semua pengguna juga tidak boleh
 * dianggap skor milik pengguna ini (BL-006, lihat penanda STATUS di bawah).
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno (mirip Node.js, tetapi impor
 * lewat path berekstensi `.ts`). Folder `_shared` berisi kode bersama antar fungsi. File ini TypeScript murni
 * tanpa impor, jadi bisa dites dengan `node --test` juga.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/generate-application/index.ts, saat menyusun objek hasil draf
 * (`matchScore: modelMatchScore(parsed.matchScore)`). Hasilnya ikut dikirim ke frontend dalam respons draf.
 * Tidak memanggil modul lain.
 * Analogi Laravel: seperti accessor/cast di model Eloquent yang membersihkan satu kolom sebelum disimpan.
 *
 * DAFTAR ISI
 *   - modelMatchScore : membersihkan satu nilai skor menjadi 0-100 atau null.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa mengembalikan null, bukan 0, bila model tidak memberi skor?
 *   J: 0 berarti "sama sekali tidak cocok", itu klaim. null berarti "tidak diketahui". Layar bisa membedakan
 *      keduanya dan tidak menampilkan angka palsu.
 *   T: Apa yang terjadi bila model mengirim 150 atau -20 atau 72.6?
 *   J: Dipaksa ke rentang 0-100 (100, 0) dan dibulatkan ke bilangan bulat terdekat (73).
 *   T: Apa yang terjadi bila model mengirim teks "85"?
 *   J: Ditolak jadi null, karena pengecekan `typeof value !== "number"` tidak mengubah string menjadi angka.
 */

/**
 * modelMatchScore : membersihkan skor kecocokan dari model.
 *
 * Parameter : `value` bertipe `unknown` (nilai apa pun dari JSON jawaban model, belum tentu angka).
 * Nilai kembali : bilangan bulat 0-100, atau null bila `value` bukan angka berhingga.
 *
 * Langkah kerja:
 *   1. Bukan tipe number, atau NaN / Infinity (`Number.isFinite` salah) -> null.
 *   2. Bulatkan ke bilangan bulat terdekat (`Math.round`).
 *   3. Jepit ke rentang 0-100: `Math.min(100, ...)` memotong batas atas, `Math.max(0, ...)` batas bawah.
 *
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: mengganti `return null` menjadi `return 0` akan membuat lowongan tanpa skor tampil "0% cocok".
 * Menghapus `Math.min(100, ...)` membuat skor 150 lolos ke layar.
 */
/** A missing model score stays unknown; a shared job-row score is never a user score. */
// STATUS BL-006: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/bl006GlobalJobScore.test.ts, tests/edgeClaimGuard.test.ts) | E2E BELUM
export function modelMatchScore(value: unknown): number | null {
    // `unknown` memaksa kita memeriksa tipe dulu. Number.isFinite menolak NaN dan Infinity (typeof NaN pun "number").
  /**
   * Skor dari model diterima hanya bila berupa angka berhingga; selain itu null (skor tidak diketahui, bukan 0).
   * Contoh: `modelMatchScore(87.4)` menghasilkan 87; `modelMatchScore("90")`, `NaN`, `undefined` menghasilkan null.
   */
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  /**
   * Skor dibulatkan lalu dibatasi 0 sampai 100.
   * Contoh: 120 menjadi 100, -5 menjadi 0, 72.6 menjadi 73.
   * Kalau diubah: bila null diganti 0, lowongan tanpa skor tampil seolah cocok 0 persen; bila diganti skor global baris lowongan, pengguna melihat skor milik orang lain (bug BL-006 yang diperbaiki).
   */
  return Math.max(0, Math.min(100, Math.round(value)));
}

/*
 * =====================================================================================================
 * HelpFaq.tsx : daftar pertanyaan yang sering diajukan (FAQ) di halaman Bantuan
 * =====================================================================================================
 *
 * PERAN FILE
 * Menggabungkan dua daftar pertanyaan dari helpContent.ts (HELP_FAQ dan HELP_EXTRA_FAQ), lalu menyerahkannya ke HelpDisclosure
 * agar tampil sebagai daftar lipat. Pertanyaan menjadi judul butir dan jawaban menjadi isinya.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/bantuan.tsx. Memanggil: HelpDisclosure (src/components/help/HelpDisclosure.tsx).
 *   - Isi teks ada di src/components/help/helpContent.ts. Tes: tests/helpDisclosure.test.ts dan tests/bantuan.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip Blade component tanpa props yang mengambil dua array dari file config lalu @include partial accordion.
 *
 * DAFTAR ISI
 *   - HelpFaq : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apa arti tanda tiga titik di `[...HELP_FAQ, ...HELP_EXTRA_FAQ]`?
 *   J: Spread operator: menyalin isi tiap array ke array baru, sehingga hasilnya gabungan kedua daftar (seperti array_merge di PHP).
 *   T: Apa fungsi `items.map(...)`?
 *   J: Mengubah tiap objek { question, answer } menjadi { title, body } agar cocok dengan bentuk data yang diminta HelpDisclosure.
 */

// Dua daftar data pertanyaan dan jawaban (teks Indonesia) dari helpContent.ts.
import { HELP_EXTRA_FAQ, HELP_FAQ } from "./helpContent";
// Komponen daftar lipat yang menggambar butir-butirnya.
import { HelpDisclosure } from "./HelpDisclosure";

// Tidak ada props. Nilai kembali: JSX hasil HelpDisclosure. Langkah: (1) gabungkan dua daftar jadi satu; (2) ubah nama kolom;
// (3) serahkan. Kalau diubah: memotong daftar (misal slice) menyembunyikan pertanyaan, dan tes menjaga agar tidak ada yang dipotong.
// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/helpDisclosure.test.ts) | E2E BELUM
// Pertanyaan tampil sebagai daftar ringkas; jawaban dibuka per butir (REQ-049). Teks jawaban tidak berubah.
export function HelpFaq() {
  const items = [...HELP_FAQ, ...HELP_EXTRA_FAQ]; // gabungkan dua daftar dengan spread: FAQ utama lalu FAQ tambahan; semua butir ditampilkan, tidak ada yang dipotong
  return <HelpDisclosure items={items.map((item) => ({ title: item.question, body: item.answer }))} />; // ubah bentuk tiap butir (question, answer) menjadi (title, body) yang dipahami HelpDisclosure; map membuat array baru tanpa mengubah aslinya
}

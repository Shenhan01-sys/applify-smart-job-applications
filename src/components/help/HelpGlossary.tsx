/*
 * =====================================================================================================
 * HelpGlossary.tsx : daftar istilah (glosarium) di halaman Bantuan
 * =====================================================================================================
 *
 * PERAN FILE
 * Menggabungkan dua daftar istilah dari helpContent.ts (HELP_GLOSSARY dan HELP_EXTRA_GLOSSARY), lalu menyerahkannya ke HelpDisclosure
 * agar tampil sebagai daftar lipat. Istilah menjadi judul butir dan artinya menjadi isinya.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/bantuan.tsx. Memanggil: HelpDisclosure (src/components/help/HelpDisclosure.tsx).
 *   - Isi teks ada di src/components/help/helpContent.ts. Tes: tests/helpDisclosure.test.ts dan tests/bantuan.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip Blade component tanpa props yang mengambil dua array dari file config lalu @include partial accordion.
 *
 * DAFTAR ISI
 *   - HelpGlossary : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apa beda file ini dengan HelpFaq?
 *   J: Strukturnya sama. Bedanya hanya sumber data (istilah dan arti, bukan pertanyaan dan jawaban) dan nama kolom yang dipetakan
 *      ke title dan body.
 *   T: Kenapa tidak ada state di sini?
 *   J: Tidak ada data yang berubah saat dipakai: daftar tetap, dan buka-tutup butir diurus HelpDisclosure lewat elemen details.
 */

// Dua daftar data istilah dan arti (teks Indonesia) dari helpContent.ts.
import { HELP_EXTRA_GLOSSARY, HELP_GLOSSARY } from "./helpContent";
// Komponen daftar lipat yang menggambar butir-butirnya.
import { HelpDisclosure } from "./HelpDisclosure";

// Tidak ada props. Nilai kembali: JSX hasil HelpDisclosure. Langkah: (1) gabungkan dua daftar dengan spread (tiga titik); (2) ubah nama kolom
// term menjadi title dan meaning menjadi body; (3) serahkan. Kalau diubah: memotong daftar menyembunyikan istilah, dan tes menjaga agar tidak ada yang dipotong.
// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/helpDisclosure.test.ts) | E2E BELUM
// Istilah tampil sebagai daftar ringkas; artinya dibuka per butir (REQ-049). Teks arti tidak berubah.
export function HelpGlossary() {
  const items = [...HELP_GLOSSARY, ...HELP_EXTRA_GLOSSARY]; // gabungkan dua daftar dengan spread: glosarium utama lalu tambahan; semua istilah ditampilkan
  return <HelpDisclosure items={items.map((item) => ({ title: item.term, body: item.meaning }))} />; // ubah bentuk tiap istilah (term, meaning) menjadi (title, body) untuk HelpDisclosure
}

/*
 * =====================================================================================================
 * HelpDisclosure.tsx : daftar lipat (accordion) untuk halaman Bantuan
 * =====================================================================================================
 *
 * PERAN FILE
 * Menggambar daftar butir yang dapat dibuka satu per satu: judul selalu terlihat, isi muncul saat dibuka. Dibuat dengan elemen HTML
 * bawaan details dan summary, sehingga buka-tutup diurus peramban sendiri (bisa lewat keyboard, dibaca pembaca layar, dan dicari dengan Ctrl+F).
 * Isi tetap ada di DOM, jadi tidak ada informasi yang hilang.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/help/HelpFaq.tsx dan src/components/help/HelpGlossary.tsx, yang menyerahkan daftar judul dan isi.
 *     Keduanya dipakai di halaman src/routes/bantuan.tsx.
 *   - Memanggil: ikon ChevronDown dari lucide-react.
 *   - Tes: tests/helpDisclosure.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip Blade component `<x-accordion :items="$items" />` dengan @foreach yang mencetak elemen details. Komponen ini tidak punya state
 * dan tidak ada logika; hanya mengubah daftar data menjadi HTML.
 *
 * DAFTAR ISI
 *   - HelpDisclosure : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak memakai state React untuk membuka dan menutup butir?
 *   J: Elemen details sudah menyimpan keadaan buka-tutupnya sendiri di peramban. Menambah state akan menggandakan pekerjaan dan
 *      kehilangan fitur gratis seperti pencarian Ctrl+F yang otomatis membuka butir yang cocok. Tes memastikan file ini tanpa state.
 *   T: Apa fungsi `key={item.title}`?
 *   J: Penanda unik untuk tiap butir saat React menggambar daftar hasil .map; judul dipakai karena unik dalam satu daftar.
 *   T: Dari mana ikon panah berputar saat dibuka?
 *   J: Kelas CSS Tailwind `group-open:rotate-180` pada ikon: aktif bila elemen induk bertanda `group` (yaitu details) sedang terbuka.
 */

// lucide-react = pustaka ikon SVG berbentuk komponen React; ChevronDown = panah ke bawah (penanda butir dapat dibuka).
import { ChevronDown } from "lucide-react";

// Props (destructuring dari objek argumen): `items` = daftar baca-saja (readonly) berisi objek { title, body }. Tipe `readonly {...}[]`
// mencegah komponen mengubah daftar kiriman induk. Nilai kembali: JSX kotak berisi satu details per butir.
// Struktur JSX di bawah: <div> > untuk tiap butir `items.map(...)`: <details key> > <summary> (judul + ikon panah) > <p> isi.
// Kalau diubah: menghapus `list-none` membuat penanda segitiga bawaan peramban ikut tampil di samping ikon panah buatan.
// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/helpDisclosure.test.ts) | E2E BELUM
/**
 * Daftar lipat untuk halaman Bantuan (REQ-049): judul selalu terlihat, isi dibuka per butir. Memakai <details>
 * bawaan peramban supaya bisa dibuka dengan keyboard, dibaca pembaca layar, dan dicari dengan Ctrl+F (peramban
 * modern membuka butir yang cocok). Isi tetap ada di DOM, jadi tidak ada informasi yang hilang.
 */
export function HelpDisclosure({ items }: { items: readonly { title: string; body: string }[] }) {
  return (
    <div className="mt-3 divide-y divide-black/[7%] rounded-xl border border-black/[8%] bg-white">
      {items.map((item) => (
        <details key={item.title} className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-3 py-2 text-sm font-medium hover:bg-black/[2.5%] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A5BE0]/50 [&::-webkit-details-marker]:hidden">
            <span className="flex-1">{item.title}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="px-3 pb-3 text-sm leading-relaxed text-foreground/85">{item.body}</p>
        </details>
      ))}
    </div>
  );
}

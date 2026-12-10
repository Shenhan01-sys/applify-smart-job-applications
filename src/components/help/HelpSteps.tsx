/*
 * =====================================================================================================
 * HelpSteps.tsx : langkah-langkah memulai Applify di halaman Bantuan
 * =====================================================================================================
 *
 * PERAN FILE
 * Menggambar daftar bernomor (ol) dari HELP_STEPS di helpContent.ts: tiap butir berisi judul langkah yang dicetak tebal dan uraian di sebelahnya.
 * Berbeda dengan FAQ dan glosarium, daftar ini dibiarkan terbuka penuh (tidak dilipat) supaya pengguna bisa mengikutinya urut dari atas.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/bantuan.tsx. Data dari src/components/help/helpContent.ts. Tes: tests/bantuan.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip Blade component dengan @foreach($steps as $step) di dalam elemen ol. Tanpa props dan tanpa state.
 *
 * DAFTAR ISI
 *   - HelpSteps : komponen (export bernama).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Dari mana nomor 1, 2, 3 pada daftar?
 *   J: Dari elemen ol dengan kelas Tailwind `list-decimal`; nomor dibuat browser, bukan ditulis dalam teks.
 *   T: Apa fungsi `key={step.title}`?
 *   J: Penanda unik tiap butir untuk React saat menggambar hasil .map; judul langkah dipakai karena unik.
 */

// Data langkah (teks Indonesia) dari helpContent.ts: tiap objek punya title dan detail.
import { HELP_STEPS } from "./helpContent";

// Tidak ada props. Nilai kembali: JSX daftar bernomor. Struktur JSX di bawah: <ol> > untuk tiap langkah `HELP_STEPS.map(...)`: <li key> berisi
// judul tebal (span) lalu uraian. Kalau diubah: mengganti ol menjadi ul menghilangkan penomoran.
export function HelpSteps() {
  return (
    <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-foreground/90">
      {HELP_STEPS.map((step) => (
        <li key={step.title}>
          <span className="font-semibold">{step.title}.</span> {step.detail}
        </li>
      ))}
    </ol>
  );
}

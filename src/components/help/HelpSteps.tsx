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
  // Komponen tanpa props dan tanpa keadaan: hanya menggambar daftar bernomor dari konstanta HELP_STEPS di helpContent.
  return (
    // Wadah daftar bernomor (ol). Nomor 1, 2, 3 dibuat browser, bukan ditulis di teks.
    <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-foreground/90">
      {/* map = perulangan (setara @foreach): satu langkah per butir; key memakai judul langkah, yang harus unik. */}
      {HELP_STEPS.map((step) => (
        // Satu item daftar per langkah. Key unik diambil dari judul langkah.
        <li key={step.title}>
          {/* Judul langkah ditebalkan, lalu uraian langkah di sampingnya. */}
          <span className="font-semibold">{step.title}.</span> {step.detail}
        </li>
      ))}
    </ol>
  );
}

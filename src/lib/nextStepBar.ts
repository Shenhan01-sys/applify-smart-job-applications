/**
 * nextStepBar.ts : aturan kapan bilah "Langkah berikutnya" tampil, dan kapan checklist harus dibaca ulang.
 *
 * PERAN
 * Di atas setiap halaman aplikasi ada satu baris yang menunjuk langkah onboarding berikutnya (lengkapi profil, unggah CV, dst.).
 * File ini hanya berisi keputusan "tampil atau tidak, dan isinya apa". Penggambarannya dilakukan komponen React. Semua fungsi murni
 * (masukan yang sama selalu menghasilkan keluaran yang sama, tanpa efek samping).
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/components/app/NextStepBar.tsx` (memanggil `nextStepBarState`, `shouldRefreshChecklist`, `NEXT_STEP_HIDDEN_PATHS`).
 * - Memakai tipe `Checklist` dan `ChecklistStep` dari `src/lib/onboardingChecklist.ts` (checklist yang sama dengan kartu di Beranda).
 * - Tes penjaga: `tests/nextStepBar.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti method `shouldDisplay()` pada sebuah View Composer di Laravel: menerima data dan menjawab apakah banner perlu dirender.
 *
 * DAFTAR ISI
 * - `NextStepBarState`        : bentuk data yang dipakai komponen untuk menggambar bilah.
 * - `NEXT_STEP_HIDDEN_PATHS`  : halaman yang tidak boleh menampilkan bilah.
 * - `onPath`                  : pembantu pencocok rute (tidak diekspor).
 * - `nextStepBarState`        : keputusan tampil atau tidak.
 * - `shouldRefreshChecklist`  : keputusan perlu membaca ulang fakta checklist.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa bilah disembunyikan di /dashboard?"
 *    Jawab: Beranda sudah memuat checklist lengkap, jadi bilah akan menggandakannya (`NEXT_STEP_HIDDEN_PATHS`).
 * 2. "Kenapa `showButton` bisa false?"
 *    Jawab: bila pengguna sudah berada di halaman tujuan langkah itu, tombol "pergi ke sana" tidak berguna, cukup teksnya.
 * 3. "Kenapa ada `shouldRefreshChecklist`?"
 *    Jawab: checklist di-cache. Langkah biasanya diselesaikan di halaman tujuannya (mis. unggah CV di Profil), jadi begitu
 *    pengguna keluar dari halaman itu, fakta dibaca ulang tanpa cache agar bilah tidak menampilkan langkah yang sudah selesai.
 */
// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts) | E2E BELUM
/**
 * Bilah "Langkah berikutnya" di atas setiap halaman aplikasi (REQ-051 Fase 1, 3 Des 2026): satu baris yang
 * menyebut langkah checklist Beranda yang belum selesai, supaya pengguna tidak perlu menebak harus ke menu mana.
 * Sumber langkahnya sama dengan checklist Beranda (lib/onboardingChecklist.ts), jadi keduanya tidak bisa berbeda.
 * Fungsi murni tanpa impor '@/', supaya bisa dites dengan `node --test`.
 */
// `import type` = impor khusus tipe TypeScript. Baris ini dihapus saat kompilasi (tidak ada kode yang dimuat saat jalan), jadi file ini
// tetap murni. Ekstensi `.ts` ditulis eksplisit karena tes dijalankan langsung oleh `node --test` yang menuntut ekstensi lengkap.
import type { Checklist, ChecklistStep } from "./onboardingChecklist.ts";

/**
 * Data yang dibutuhkan komponen untuk menggambar bilah.
 *
 * Bidang: `step` (langkah checklist yang ditunjuk), `number` (urutan langkah, 1 sampai `total`), `total` (jumlah langkah),
 * `showButton` (tombol tujuan ditampilkan atau tidak).
 */
export interface NextStepBarState {
  step: ChecklistStep; // langkah checklist berikutnya
  /** Nomor langkah, mulai 1. */
  number: number;
  total: number; // jumlah seluruh langkah
  /** false bila pengguna sudah berada di halaman tujuan langkah itu: cukup teksnya, tanpa tombol. */
  showButton: boolean;
}

/** Halaman yang tidak menampilkan bilah: Beranda sudah memuat checklist lengkap. */
// `readonly string[]` = array teks yang tidak boleh diubah isinya oleh kode lain. Daftar ini hanya berisi "/dashboard".
export const NEXT_STEP_HIDDEN_PATHS: readonly string[] = ["/dashboard"];

/**
 * Mencocokkan rute: sama persis, atau sub-rute (`/profile` cocok dengan `/profile/edit`, tetapi tidak dengan `/profiles`).
 *
 * Parameter: `path` (rute aktif), `to` (rute tujuan). Nilai kembali: boolean. Tanpa efek samping.
 * Tanda `${to}/` adalah template literal: menambah garis miring supaya `/profiles` tidak ikut cocok.
 * Kalau diubah: tanpa garis miring itu, rute yang hanya berawalan sama ikut dianggap cocok.
 */
function onPath(path: string, to: string): boolean {
  return path === to || path.startsWith(`${to}/`); // path sama atau di bawahnya
}

/**
 * null bila bilah tidak perlu tampil: checklist selesai, langkah berikutnya belum diketahui (data gagal dibaca),
 * halaman Beranda, atau pengguna menyembunyikan langkah yang sama di sesi ini (`hiddenStepId`).
 */
/**
 * Memutuskan apakah bilah tampil dan apa isinya.
 *
 * Parameter: `checklist` (hasil `buildChecklist`, atau null bila belum/gagal dimuat), `path` (rute aktif),
 * `hiddenStepId` (id langkah yang disembunyikan pengguna di sesi ini, atau null).
 * Nilai kembali: `NextStepBarState`, atau `null` bila bilah tidak perlu tampil.
 * Langkah:
 * 1. Null bila checklist belum ada, sudah selesai, atau langkah berikutnya belum diketahui (data gagal dibaca).
 * 2. Null bila rute aktif ada di `NEXT_STEP_HIDDEN_PATHS`.
 * 3. Null bila pengguna sudah menyembunyikan langkah yang sama.
 * 4. Selain itu: kembalikan langkah, nomornya (`findIndex(...) + 1`, karena indeks array mulai dari 0), total, dan `showButton`
 *    (true bila pengguna belum berada di halaman tujuan langkah).
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus langkah 3 membuat bilah yang sudah ditutup muncul lagi di tiap halaman; menghapus langkah 2 menggandakan
 * checklist di Beranda.
 */
export function nextStepBarState(checklist: Checklist | null, path: string, hiddenStepId: string | null): NextStepBarState | null {
  if (!checklist || checklist.complete || !checklist.next) return null; // tanpa checklist, sudah lengkap, atau tanpa langkah berikutnya: bar disembunyikan
  if (NEXT_STEP_HIDDEN_PATHS.some((p) => onPath(path, p))) return null; // halaman yang tidak menampilkan bar
  const step = checklist.next; // langkah berikutnya
  if (hiddenStepId === step.id) return null; // pengguna sudah menutup bar untuk langkah ini
  return { // keadaan bar
    step, // langkah yang ditampilkan
    number: checklist.steps.findIndex((s) => s.id === step.id) + 1, // nomor langkah (mulai 1)
    total: checklist.total, // jumlah langkah
    showButton: !onPath(path, step.to), // tombol hanya tampil bila pengguna belum di halaman tujuan langkah
  };
}

/**
 * Memutuskan apakah fakta checklist harus dibaca ulang tanpa cache.
 *
 * Parameter: `previousPath` (rute sebelumnya atau null), `path` (rute sekarang), `shownStepTo` (rute tujuan langkah yang sedang
 * tampil, atau null).
 * Nilai kembali: true hanya bila pengguna BARU SAJA meninggalkan halaman tujuan langkah yang tampil.
 * Langkah: false bila ada nilai yang kosong atau rute tidak berubah; selain itu `onPath(previous, tujuan) && !onPath(sekarang, tujuan)`.
 * Efek samping: tidak ada (pemanggilnya yang membaca ulang data).
 * Kalau diubah: selalu mengembalikan true membuat tiap navigasi memicu pembacaan database; selalu false membuat bilah memajang
 * langkah yang sudah selesai sampai halaman dimuat ulang.
 */
// STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts) | E2E BELUM
/**
 * true bila fakta checklist harus dibaca ulang tanpa cache: pengguna baru meninggalkan halaman tujuan langkah yang
 * tampil (di sanalah langkah itu biasanya diselesaikan, mis. unggah CV di Profil). Review sesi utama REQ-053.
 */
export function shouldRefreshChecklist(previousPath: string | null, path: string, shownStepTo: string | null): boolean {
  if (!previousPath || !shownStepTo || previousPath === path) return false; // tanpa halaman sebelumnya, tanpa langkah, atau halaman sama: bukan perpindahan
  return onPath(previousPath, shownStepTo) && !onPath(path, shownStepTo); // baru meninggalkan halaman tujuan langkah
}

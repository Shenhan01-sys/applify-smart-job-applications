/*
 * BERKAS: src/lib/searchReadiness.ts
 *
 * PERAN
 * Memutuskan apakah panel "Cari lowongan baru" perlu menampilkan petunjuk "Pencarian belum tahu apa yang dicari", yaitu
 * saat pengguna belum punya kata kunci tersimpan dan juga belum mengisi jabatan di profil. Murni, bisa dites dengan
 * `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * - src/services/searchReadinessService.ts (loadSearchReadiness) membaca pengaturan agen dan kolom `profiles.current_title`
 *   milik pengguna, lalu memanggil searchInputMissing() di berkas ini.
 * - src/components/AIJobScanner.tsx menampilkan banner kuning bila hasilnya true, memakai konstanta teks SEARCH_INPUT_HINT_*.
 * - Backend (backend/services/automation.service.ts, searchJobs) yang akhirnya memutuskan: bila kata kunci kosong semua,
 *   ia menjawab 400 `keywords_required`. Petunjuk di frontend hanya peringatan awal supaya pengguna tidak kaget.
 * - Tes: tests/searchReadiness.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti pengecekan awal di Blade sebelum form pencarian: `@if(empty($settings->search_keywords) && empty($profile->current_title))`
 * tampilkan peringatan. Kolom yang diperiksa adalah `user_automation_settings.search_keywords` dan `profiles.current_title`.
 *
 * DAFTAR ISI
 * - SEARCH_INPUT_HINT_*: empat teks tetap untuk banner.
 * - SearchReadinessInput: tipe masukan fungsi.
 * - hasText(): pembantu "apakah ini string tidak kosong".
 * - searchInputMissing(): fungsi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apakah petunjuk ini memblokir pencarian?"
 *    Tidak. Hanya banner. Pencarian tetap dicoba dan backend yang memutuskan (bisa menurunkan kata kunci dari profil).
 * 2. "Mengapa bisa muncul petunjuk padahal profil punya skill?"
 *    Fungsi ini hanya memeriksa kata kunci tersimpan dan jabatan profil. Backend juga memakai skill dan pengalaman kerja
 *    terbaru untuk menurunkan kata kunci, jadi petunjuk bisa lebih "cerewet" daripada backend. Ini perbedaan nyata antara
 *    cek di frontend dan aturan di backend.
 */
/**
 * Apakah pencarian lowongan punya bahan untuk dicari. Backend (POST /api/automation/search) memakai kata kunci
 * dari permintaan, lalu kata kunci tersimpan di Pengaturan Agen, lalu jabatan dan skill dari profil. Tanpa satu pun
 * ia menjawab 400 { code: "keywords_required" }. Murni, supaya bisa dites dengan `node --test`.
 */

/**
 * Empat teks banner: judul, kalimat penjelasan, dan dua potongan teks tautan (ke Pengaturan Agen dan ke Profil Saya).
 * Tautan sebenarnya dibuat di AIJobScanner.tsx (`<Link to="/automation-settings">` dan `<Link to="/profile">`).
 */
export const SEARCH_INPUT_HINT_TITLE = "Pencarian belum tahu apa yang dicari";
export const SEARCH_INPUT_HINT_TEXT = "Kata kunci pencarian dan jabatan di profilmu sama-sama belum diisi."; // kalimat petunjuk kata kunci dan jabatan kosong
export const SEARCH_INPUT_HINT_SETTINGS_LINK = "Isi kata kunci di Pengaturan Agen"; // teks tautan ke Pengaturan Agen
export const SEARCH_INPUT_HINT_PROFILE_LINK = "isi jabatan di Profil Saya"; // teks tautan ke Profil Saya

/**
 * Masukan fungsi. Dua properti opsional bertipe `unknown` (aman: harus diperiksa dulu), karena nilainya berasal dari kolom
 * database yang tidak dijamin bentuknya.
 * - searchKeywords: kolom `user_automation_settings.search_keywords` (array teks).
 * - currentTitle: kolom `profiles.current_title` (teks jabatan).
 */
export interface SearchReadinessInput {
  /** user_automation_settings.search_keywords */
  searchKeywords?: unknown;
  /** profiles.current_title */
  currentTitle?: unknown;
}

/**
 * Pembantu: true hanya bila nilainya string yang bukan kosong setelah dipangkas spasi (`.trim()`). Tipe pengembalian
 * `boolean`; parameter `unknown` memaksa pemeriksaan `typeof` dulu. Dipakai sebagai predikat `.filter(hasText)`.
 */
const hasText = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";

/**
 * [searchInputMissing]
 * Menentukan apakah bahan pencarian kosong.
 * Parameter: `input` (SearchReadinessInput). Nilai kembali: true bila TIDAK ada kata kunci tersimpan DAN TIDAK ada jabatan.
 * Langkah:
 * 1. `searchKeywords` dipakai bila array (`Array.isArray`); elemen non-string atau kosong disaring dengan `hasText`.
 *    Bila bukan array, dianggap daftar kosong.
 * 2. Hasilnya true bila daftar kata kunci kosong DAN `currentTitle` bukan teks berisi.
 * Kalau diubah: mengganti `&&` menjadi `||` membuat petunjuk muncul bila SALAH SATU kosong, sehingga pengguna yang sudah
 * punya jabatan tetap disuruh mengisi kata kunci.
 */
/** true bila tidak ada kata kunci tersimpan dan tidak ada jabatan: petunjuk tampil sebelum mencari. */
export function searchInputMissing(input: SearchReadinessInput): boolean {
  const keywords = Array.isArray(input.searchKeywords) ? input.searchKeywords.filter(hasText) : []; // kata kunci yang terisi
  return keywords.length === 0 && !hasText(input.currentTitle); // perlu petunjuk bila kata kunci kosong dan jabatan profil kosong
}

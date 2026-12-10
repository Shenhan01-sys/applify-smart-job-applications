/**
 * scanStages.ts : daftar baris kemajuan pada panel "Pencarian Lowongan" dan persen bilah kemajuannya.
 *
 * PERAN
 * Saat pengguna menekan "Cari lowongan baru", panel menampilkan baris kemajuan ("Menghubungi 9 situs lowongan...", dst.). Begitu
 * pencarian selesai, baris-baris itu sudah usang dan harus diganti satu kalimat hasil, tanpa menghilangkan galat per situs. File ini
 * berisi fungsi murni yang mengatur daftar itu (menambah baris, menutup pencarian) dan angka persen bilah.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/components/AIJobScanner.tsx` (state `stages` dan `progress` di komponen itu diubah lewat fungsi di sini).
 * - Tes penjaga: `tests/jobsPage.test.ts`, `tests/jobsSearchUiUat059.test.ts`, `tests/jobsPagePolish.test.ts`.
 * - Tidak mengimpor apa pun (murni, bisa dites dengan `node --test`).
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip logika "flash message" di session Laravel: kumpulan pesan yang ditambah selama proses, lalu dikosongkan dan diganti satu
 * pesan akhir. Tidak ada hubungan dengan MySQL.
 *
 * DAFTAR ISI
 * - `ScanStageType`, `ScanStage`, `ScanOutcome` : tipe jenis baris, bentuk satu baris, dan hasil akhir pencarian.
 * - `SCAN_PROGRESS_STARTED`, `SCAN_PROGRESS_SEARCHED` : persen bilah di tahap awal (20) dan setelah semua situs menjawab (60).
 * - `finalScanProgress(outcome)`  : persen bilah sesudah pencarian berakhir.
 * - `MAX_SCAN_PROGRESS_LINES`     : batas banyak baris kemajuan yang diingat (5).
 * - `appendScanStage(...)`        : menambah satu baris.
 * - `settleScanStages(...)`       : menutup pencarian dengan satu kalimat hasil.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa galat disimpan terpisah dari baris kemajuan?"
 *    Jawab: baris kemajuan boleh dibuang saat selesai, tetapi galat per situs harus tetap terlihat. Maka galat selalu ditaruh di
 *    belakang (bawah) dan tidak ikut terpotong batas 5 baris.
 * 2. "Kenapa fungsi menerima daftar lama lalu mengembalikan daftar baru?"
 *    Jawab: state React tidak boleh diubah langsung. Fungsi murni yang mengembalikan array baru cocok dipakai `setStages((prev) => ...)`.
 * 3. "Kenapa pencarian tanpa hasil juga 100 persen?"
 *    Jawab: pencarian itu selesai (hanya tidak ada yang cocok). Dulu bilah tertahan di 60 persen padahal teks sudah "selesai" (UAT-059).
 */
/**
 * Baris kemajuan pada panel Pencarian Lowongan (AIJobScanner), dibuat murni supaya bisa dites dengan `node --test`.
 *
 * Selama pencarian berjalan, baris kemajuan ("Menghubungi 9 situs lowongan...", "Mencari lowongan...") bertambah.
 * Begitu pencarian berakhir (selesai, dibatalkan, tanpa hasil, atau gagal), baris kemajuan itu sudah usang dan tidak
 * boleh tampil bersama kalimat hasil (uji E2E production 26 November 2026: "Menghubungi 9 situs lowongan..." masih
 * terlihat di bawah "Selesai. 28 lowongan ditemukan"). Yang tersisa hanya kalimat hasil dan galat per situs.
 */

/**
 * Jenis satu baris pada panel: `info` (kemajuan biasa), `success` (hasil sukses), `analysis` (tahap analisis), `error` (galat).
 * Union type `"a" | "b"` = nilai hanya boleh salah satu teks itu.
 */
export type ScanStageType = "info" | "success" | "analysis" | "error";

/**
 * Satu baris panel: `message` (teks) dan `type` (jenis, menentukan warna dan perlakuan).
 */
export interface ScanStage {
  message: string; // teks tahap
  type: ScanStageType; // jenis tahap (info, sukses, atau error)
}

// Dua angka persen bilah kemajuan (0 sampai 100) untuk tahap pencarian yang sedang berjalan. Nilai awal 20 diset saat pencarian dimulai.
/** Persen bilah kemajuan: sesudah menghubungi situs, sesudah semua situs menjawab. */
export const SCAN_PROGRESS_STARTED = 20;
export const SCAN_PROGRESS_SEARCHED = 60; // persen progres setelah pencarian selesai

/**
 * Hasil akhir pencarian: `found` (ada lowongan), `empty` (selesai tetapi tidak ada yang cocok), `failed` (gagal), `cancelled`
 * (dibatalkan pengguna), `error` (terhenti oleh galat).
 */
export type ScanOutcome = "found" | "empty" | "failed" | "cancelled" | "error";

/**
 * `finalScanProgress`: persen bilah sesudah pencarian berakhir.
 *
 * Parameter: `outcome` (`ScanOutcome`). Nilai kembali: 100 untuk `found` atau `empty`, 0 untuk lainnya.
 * Efek samping: tidak ada.
 * Kalau diubah: bila `empty` dikeluarkan dari kondisi, pencarian tanpa hasil kembali tertahan di bilah yang tidak penuh (UAT-059).
 */
/**
 * Persen bilah kemajuan sesudah pencarian berakhir. Pencarian yang selesai (ada hasil atau tidak ada yang cocok)
 * penuh 100%: dulu tanpa hasil bilahnya tertahan di 60% padahal teksnya sudah "Pencarian selesai" (UAT-059).
 * Pencarian yang gagal, dibatalkan, atau terhenti oleh galat tidak selesai, jadi bilahnya kosong.
 */
// STATUS UAT-059: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/jobsSearchUiUat059.test.ts) | E2E BELUM
export function finalScanProgress(outcome: ScanOutcome): number {
  return outcome === "found" || outcome === "empty" ? 100 : 0; // ditemukan atau kosong: 100 persen, selain itu 0
}

// Batas banyak baris kemajuan (bukan galat) yang disimpan. Baris lebih lama dibuang lewat `.slice(-5)` di `appendScanStage`.
/** Paling banyak baris kemajuan yang diingat selama pencarian berjalan. */
export const MAX_SCAN_PROGRESS_LINES = 5;

/**
 * Menambah satu baris ke daftar panel.
 *
 * Parameter: `prev` (daftar sekarang, hanya-baca), `message` (teks), `type` (jenis; bawaan "info").
 * Nilai kembali: array baru (daftar lama tidak diubah).
 * Langkah:
 * 1. Pisahkan galat (`errs`) dari baris lain (`others`) dengan `filter`.
 * 2. Bila baris baru bukan galat: tambahkan ke `others` dengan spread (`[...others, baru]`), lalu `slice(-5)` mengambil 5 elemen terakhir
 *    (indeks negatif = hitung dari belakang).
 * 3. Bila baris baru adalah galat: ditambahkan ke daftar galat, dan baris kemajuan tidak berubah.
 * 4. Gabungkan: baris kemajuan dulu, galat di belakang.
 * Efek samping: tidak ada.
 * Kalau diubah: menggabung galat ke `others` membuat galat lama ikut terpotong batas 5 baris dan hilang dari layar.
 */
/** Tambah satu baris kemajuan. Galat disimpan terpisah dan selalu tampil di bawah baris kemajuan. */
export function appendScanStage(prev: readonly ScanStage[], message: string, type: ScanStageType = "info"): ScanStage[] {
  const errs = prev.filter((s) => s.type === "error"); // tahap error yang sudah ada
  const others = prev.filter((s) => s.type !== "error"); // tahap bukan error
  const nextOthers = type === "error" ? others : [...others, { message, type }].slice(-MAX_SCAN_PROGRESS_LINES); // tahap baru bukan error ditambahkan lalu dibatasi jumlah barisnya
  const nextErrs = type === "error" ? [...errs, { message, type }] : errs; // tahap error ditambahkan ke daftar error
  return [...nextOthers, ...nextErrs]; // tahap biasa lebih dulu, error di akhir
}

/**
 * Menutup pencarian dengan satu kalimat hasil.
 *
 * Parameter: `prev` (daftar sekarang), `message` (kalimat hasil), `type` (jenis kalimat itu).
 * Nilai kembali: array baru berisi kalimat hasil dan galat per situs. Semua baris kemajuan dibuang.
 * Langkah: ambil galat yang sudah ada. Bila hasilnya sendiri galat (gagal atau tanpa hasil), taruh di belakang galat lain. Selain itu
 * (sukses), taruh di depan lalu galat per situs di bawahnya.
 * Efek samping: tidak ada.
 * Kalau diubah: bila baris kemajuan tidak dibuang, "Menghubungi 9 situs lowongan..." tampil bersama "Selesai. 28 lowongan ditemukan" (temuan uji
 * E2E 26 November 2026, dari komentar lama).
 */
/**
 * Akhiri pencarian dengan satu kalimat hasil. Baris kemajuan dibuang. Hasil sukses tampil di atas galat per situs yang
 * sudah ada, sedangkan hasil galat (gagal, tanpa hasil) ditambahkan ke daftar galat.
 */
export function settleScanStages(prev: readonly ScanStage[], message: string, type: ScanStageType): ScanStage[] {
  const errs = prev.filter((s) => s.type === "error"); // tahap error yang sudah ada
  if (type === "error") return [...errs, { message, type }]; // tahap akhir berupa error: tambahkan ke daftar error
  return [{ message, type }, ...errs]; // selain itu hasil akhir di atas, error tetap di bawah
}

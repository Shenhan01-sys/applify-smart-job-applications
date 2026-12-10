/**
 * workExperienceNotesWrite.ts : penulis tabel `work_experiences` yang tetap berjalan walau kolom `notes` belum ada di database.
 *
 * PERAN
 * Fitur catatan pengalaman kerja menambah kolom `notes` lewat migrasi. Selama migrasi itu belum dijalankan di database, perintah INSERT/UPDATE
 * yang menyebut `notes` gagal. Fungsi `writeWorkExperienceWithNotesFallback` mencoba menulis lengkap dulu; bila gagal karena kolom `notes`,
 * ia mengulang tanpa `notes` dan mengingat sementara (5 menit) bahwa kolom itu belum ada, supaya tulisan berikutnya tidak gagal dua kali.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/services/profileService.ts` (`createWorkExperience` dan `updateWorkExperience`), yang menyediakan dua fungsi penulis: satu
 *   dengan `notes`, satu tanpa.
 * - Migrasi yang dimaksud: `DRAFT_2026-11-26_work_experiences_notes.sql` (di folder migrasi database).
 * - Tes penjaga: `tests/profileForms.test.ts`.
 * - Tidak mengimpor apa pun (bisa dites langsung dengan `node:test`).
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti menulis `try { $model->save(); } catch (QueryException $e) { ... ulangi tanpa kolom baru }` bila kolom hasil migrasi belum ada di server.
 * Kode galatnya khas Postgres, bukan MySQL (MySQL memakai nomor 1054 untuk "Unknown column").
 *
 * DAFTAR ISI
 * - `WORK_EXP_NOTES_UNSUPPORTED_TTL_MS`             : umur ingatan "kolom belum ada" (5 menit).
 * - `notesUnsupportedAt` (variabel modul)            : kapan terakhir diketahui kolom belum ada.
 * - `resetWorkExperienceNotesWriteCache()`           : menghapus ingatan (untuk tes).
 * - `notesKnownUnsupported(now)`                     : apakah ingatan masih berlaku.
 * - `isMissingWorkExpNotesError(error)`              : apakah galat berarti kolom `notes` hilang.
 * - `writeWorkExperienceWithNotesFallback(...)`      : fungsi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa ingatannya memakai batas waktu (TTL)?"
 *    Jawab: setelah migrasi dijalankan, tab yang sudah terbuka akan mulai menulis `notes` lagi dalam 5 menit, tanpa perlu dimuat ulang.
 * 2. "Kenapa memeriksa kata `notes` pada pesan galat, bukan hanya kode 42703?"
 *    Jawab: kode 42703 berarti kolom apa pun tidak ada. Bila yang hilang bukan `notes`, membuang `notes` tidak menolong, jadi galat itu tidak boleh
 *    ditangani dengan cara ini.
 * 3. "Apa risiko cara ini?"
 *    Jawab: selama kolom belum ada, `notes` yang diketik pengguna tidak tersimpan (dibuang diam-diam pada percobaan ulang).
 */
/**
 * Penulisan `work_experiences` yang aman sebelum kolom `notes` dimigrasi (DRAFT_2026-11-26_work_experiences_notes.sql).
 *
 * Insert atau update dengan kolom yang belum ada gagal dengan 42703 (Postgres) atau PGRST204 (PostgREST). Di sini
 * penulisan pertama dicoba lengkap. Bila galatnya soal kolom `notes`, penulisan diulang tanpa `notes` dan status itu
 * diingat sementara supaya penulisan berikutnya tidak gagal dua kali. Ingatan itu kedaluwarsa (TTL), jadi sesudah
 * kolom dibuat, tab yang masih terbuka mulai menulis `notes` lagi tanpa perlu dimuat ulang.
 *
 * Modul ini tanpa impor supaya bisa diuji langsung dengan node:test.
 */

/**
 * Umur ingatan "kolom notes belum ada": 5 * 60 * 1000 = 300.000 milidetik = 5 menit.
 * Kalau diubah: angka lebih kecil membuat aplikasi lebih cepat menyadari kolom sudah dibuat, tetapi lebih sering mencoba tulisan yang pasti gagal.
 */
export const WORK_EXP_NOTES_UNSUPPORTED_TTL_MS = 5 * 60 * 1000;

/**
 * Variabel tingkat modul (dipakai bersama seluruh pemanggil selama tab terbuka): waktu (milidetik sejak epoch) saat terakhir diketahui kolom `notes`
 * belum ada, atau `null` bila tidak diketahui. Disimpan di memori tab, bukan di localStorage, jadi hilang saat halaman dimuat ulang.
 */
let notesUnsupportedAt: number | null = null;

/**
 * Menghapus ingatan. Hanya dipakai pengujian agar tiap tes mulai dari keadaan bersih.
 */
/** Hapus ingatan "kolom notes belum ada" (untuk pengujian). */
export function resetWorkExperienceNotesWriteCache(): void {
  notesUnsupportedAt = null; // lupakan catatan kolom tidak didukung
}

/**
 * Apakah ingatan "kolom belum ada" masih berlaku pada waktu `now`.
 *
 * Langkah: bila tidak ada ingatan, false. Bila sudah lewat 5 menit (`now - ingatan >= TTL`), ingatan dihapus dan false (jadi tulisan berikutnya mencoba
 * `notes` lagi). Selain itu true.
 * Efek samping: menghapus ingatan bila kedaluwarsa.
 */
function notesKnownUnsupported(now: number): boolean {
  if (notesUnsupportedAt === null) return false; // belum pernah ketahuan tidak didukung: false
  if (now - notesUnsupportedAt >= WORK_EXP_NOTES_UNSUPPORTED_TTL_MS) { // catatan sudah lebih dari lima menit
    notesUnsupportedAt = null; // hapus catatan agar dicoba lagi
    return false; // dianggap didukung lagi
  }
  return true; // masih dalam masa catatan: tidak didukung
}

/**
 * Memutuskan apakah sebuah galat berarti "kolom notes tidak ada".
 *
 * Parameter: `error` (objek galat Supabase, `{ code, message }`, boleh null).
 * Nilai kembali: true hanya bila galatnya soal kolom (kode 42703 dari Postgres, atau PGRST204 dari PostgREST, atau pesan memuat "does not exist" /
 * "schema cache") DAN pesannya menyebut kata `notes`.
 * Penjelasan regex: `/does not exist|schema cache/i` = salah satu dari dua frasa, tanpa membedakan huruf besar kecil (`i`); `/\bnotes\b/i` = kata
 * "notes" utuh (`\b` = batas kata, sehingga "footnotes" tidak cocok).
 * Kalau diubah: bila syarat `notes` dihapus, galat kolom lain ikut memicu pembuangan `notes` dan membuat error asli tersembunyi.
 */
/**
 * True hanya bila galat menyebut kolom `notes` yang hilang. Galat 42703 untuk kolom lain tidak boleh membuat `notes`
 * dibuang dan ditandai tidak didukung.
 */
export function isMissingWorkExpNotesError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false; // tanpa galat: bukan kasus ini
  const code = String(error.code ?? ""); // kode galat
  const msg = String(error.message ?? ""); // pesan galat
  const columnError = code === "42703" || code === "PGRST204" || /does not exist|schema cache/i.test(msg); // kolom tidak ada menurut kode Postgres atau PostgREST, atau pesan
  return columnError && /\bnotes\b/i.test(msg); // galat harus menyebut kolom notes
}

/**
 * Menulis pengalaman kerja dengan cadangan tanpa kolom `notes`.
 *
 * Tipe generik: `D` = bentuk data yang ditulis (harus objek); `T` = bentuk hasil panggilan Supabase (`{ data, error }`).
 * Parameter: `data` (isi baris), `runFull` (fungsi yang menulis lengkap), `runWithoutNotes` (fungsi yang menulis tanpa `notes`, menerima data
 * yang sudah dibuang `notes`-nya), `now` (waktu, bawaan `Date.now()`, bisa diatur saat tes).
 * Nilai kembali: `Promise<T>` (hasil panggilan, galat Supabase ada di `.error`, tidak dilempar).
 * Langkah:
 * 1. Bila `data` tidak punya kunci `notes`, langsung `runFull()`.
 * 2. Buat salinan tanpa `notes` (`withoutNotes`) lewat destructuring dengan rest: `const { notes: _omit, ...sisa } = data`.
 * 3. Bila ingatan masih berlaku: langsung `runWithoutNotes` (tidak mencoba yang pasti gagal).
 * 4. Coba `runFull()`. Bila hasilnya galat kolom `notes` hilang: catat waktu ke `notesUnsupportedAt` lalu ulangi dengan `runWithoutNotes`.
 * 5. Selain itu kembalikan hasil `runFull` apa adanya (termasuk galat lain).
 * Efek samping: menulis ke database lewat fungsi yang diberikan; mengubah `notesUnsupportedAt`.
 * Kalau diubah: bila langkah 3 dihapus, tiap penyimpanan selama kolom belum ada mengirim dua permintaan; bila langkah 4 menangkap semua galat, galat
 * yang tidak terkait `notes` akan diulang percuma.
 */
export async function writeWorkExperienceWithNotesFallback<
  D extends object, // tipe data baris
  T extends { data: unknown; error: { message?: string; code?: string } | null }, // tipe hasil penulisan
>( // parameter fungsi
  data: D, // data yang ditulis
  runFull: () => PromiseLike<T>, // fungsi penulisan lengkap
  runWithoutNotes: (stripped: Omit<D, "notes">) => PromiseLike<T>, // fungsi penulisan tanpa kolom notes
  now: number = Date.now(), // waktu sekarang
): Promise<T> { // hasil penulisan
  // Operator `in` memeriksa apakah objek punya kunci "notes". Bila payload memang tidak membawa catatan (mis. update kolom lain), tidak ada yang perlu dicadangkan.
  if (!("notes" in data)) return runFull();
  // Destructuring dengan rest: `notes: _omit` mengambil nilai `notes` ke variabel `_omit` (sengaja tidak dipakai; awalan garis bawah menandai itu),
  // dan `...withoutNotes` mengumpulkan SEMUA kunci lain ke objek baru. Hasilnya salinan data tanpa `notes`. `as D & { notes?: unknown }` memberi tahu
  // TypeScript bahwa objek ini boleh punya `notes`.
  const { notes: _omit, ...withoutNotes } = data as D & { notes?: unknown };
  // Jalur cepat: kolom sudah diketahui belum ada, jadi tidak perlu mencoba tulisan lengkap yang pasti gagal.
  if (notesKnownUnsupported(now)) return runWithoutNotes(withoutNotes as Omit<D, "notes">);
  // `await` menunggu panggilan database selesai. Supabase tidak melempar galat; hasilnya objek `{ data, error }`, jadi galat dicek lewat `res.error`.
  const res = await runFull();
  if (res?.error && isMissingWorkExpNotesError(res.error)) { // gagal karena kolom notes belum ada:
    // Catat waktu sekarang sebagai saat kolom diketahui belum ada (dipakai `notesKnownUnsupported` untuk menghitung kedaluwarsa 5 menit).
    notesUnsupportedAt = now;
    return runWithoutNotes(withoutNotes as Omit<D, "notes">); // tulis ulang tanpa kolom notes
  }
  return res; // selain itu pakai hasil apa adanya
}

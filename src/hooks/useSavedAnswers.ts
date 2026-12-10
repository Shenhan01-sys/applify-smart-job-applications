/**
 * useSavedAnswers.ts : hook React yang memuat "jawaban tersimpan" pengguna dari database, satu kali per percobaan.
 *
 * PERAN
 * Agen Applify kadang menemukan pertanyaan formulir lamaran yang tidak bisa dijawabnya dan bertanya ke pengguna
 * (kartu "Pertanyaan agen"). Jawaban pengguna disimpan di tabel `user_form_answers` supaya dipakai ulang. Hook ini
 * memuat daftar jawaban itu dan menjaganya supaya data milik percobaan lama tidak tampil di percobaan baru.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh `src/components/AgentQuestions.tsx` (kolom jawaban pada kartu pertanyaan agen di halaman
 *   /approvals) dan `src/components/OutcomeActions.tsx` (tindakan kartu ekstensi yang jawabannya sudah tersimpan).
 * - Hook ini memanggil `listAnswers()` di `src/services/formAnswerService.ts`, yang membaca tabel
 *   `user_form_answers` lewat klien Supabase dengan sesi pengguna sendiri (RLS hanya mengizinkan baris sendiri).
 * - Hasilnya dipakai oleh fungsi murni `answeredButStillAsked` di `src/lib/formQuestions.ts` untuk mengenali
 *   pertanyaan yang sudah dijawab tetapi masih dilaporkan belum terjawab (penjaga pengulangan).
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti memanggil `UserFormAnswer::where('user_id', auth()->id())->orderByDesc('updated_at')->limit(500)->get()`
 * di Controller, tetapi dibungkus hook supaya komponen cukup menulis satu baris dan otomatis dapat data, status
 * "belum dimuat", dan perlindungan dari balapan permintaan (race condition). Bagian `where('user_id', ...)`
 * tidak ditulis di kode ini: filter "hanya milik pengguna sendiri" dilakukan otomatis oleh RLS (Row Level
 * Security, aturan akses per baris di Postgres), mirip global scope yang selalu menempel pada model.
 *
 * DAFTAR ISI
 * - `SavedAnswersState` : bentuk nilai kembali hook (daftar jawaban + penanda tabel belum ada).
 * - `useSavedAnswers`   : hook utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Untuk apa variabel `alive` di dalam efek?"
 *    Jawab: permintaan ke database itu asinkron. Bila komponen sudah dilepas, atau `reloadKey` sudah berganti
 *    sebelum jawaban tiba, jawaban lama tidak boleh menimpa state. Fungsi pembersih mengubah `alive` menjadi
 *    `false` sehingga `then`/`catch` lama diabaikan.
 * 2. "Kenapa state menyimpan `key` juga, padahal sudah ada `reloadKey`?"
 *    Jawab: `key` mencatat "data ini milik percobaan yang mana". Di baris `return` terakhir, bila `key` tidak sama
 *    dengan `reloadKey` saat ini, hook mengembalikan `rows: null` (belum dimuat), jadi data percobaan sebelumnya
 *    tidak pernah tampil pada percobaan berikutnya, bahkan untuk sesaat sebelum permintaan baru selesai.
 * 3. "Kalau tabelnya belum dimigrasi, apa yang terjadi?"
 *    Jawab: `listAnswers` melempar `AnswersTableMissingError`. Hook menangkapnya dan mengembalikan
 *    `rows: []` dengan `tableMissing: true`, supaya antarmuka bisa menampilkan penjelasan, bukan layar kosong atau error.
 */

// React hooks. `useState` = kotak ingatan komponen (mengubahnya memicu render ulang). `useEffect` = blok kode
// yang dijalankan SESUDAH render, dan dijalankan ulang hanya bila salah satu nilai di array dependensinya berubah.
// Aturan hook: hanya dipanggil di tingkat paling atas komponen atau hook lain, tidak di dalam if atau loop.
import { useEffect, useState } from "react";
// `@/` = alias untuk folder `src/` (diatur di vite.config.ts dan tsconfig.json), mirip namespace `App\` di Laravel.
// - listAnswers: fungsi yang membaca tabel `user_form_answers` (SELECT ... ORDER BY updated_at DESC LIMIT 500).
// - AnswersTableMissingError: kelas galat khusus bila tabel itu belum ada di database.
// - `type SavedAnswer`: impor khusus tipe (hilang saat dikompilasi), bentuk satu baris jawaban tersimpan.
import { AnswersTableMissingError, listAnswers, type SavedAnswer } from "@/services/formAnswerService";

/**
 * Bentuk nilai yang dikembalikan hook. `interface` = kontrak tipe TypeScript (tidak ada di runtime), mirip
 * docblock `@property` pada model Laravel.
 * - `rows`: `SavedAnswer[] | null`. `null` berarti "belum dimuat atau bukan milik percobaan ini"; array kosong
 *   berarti "sudah dimuat dan memang kosong".
 * - `tableMissing`: `true` bila tabel `user_form_answers` belum ada di database (migrasi belum dijalankan).
 */
export interface SavedAnswersState {
  /** Jawaban tersimpan milik pengguna; null selama belum dimuat atau bila muatannya milik percobaan sebelumnya. */
  rows: SavedAnswer[] | null;
  tableMissing: boolean; // true bila tabel jawaban tersimpan belum ada di database (migrasinya belum dijalankan)
}

/**
 * Hook: memuat jawaban tersimpan pengguna sekali per percobaan.
 *
 * Parameter:
 * - `enabled`   : bila `false`, hook tidak mengambil data apa pun (hemat permintaan; dipakai saat kartu tidak
 *                 perlu menampilkan pertanyaan).
 * - `reloadKey` : string identitas percobaan, di pemanggil berbentuk `"<approvalId>|<logged_at>"`. Berubahnya
 *                 string ini memicu pemuatan ulang.
 * Nilai kembali: `SavedAnswersState`, yaitu `{ rows, tableMissing }`.
 *
 * Langkah kerja:
 * 1. `useState` menyimpan `{ rows, tableMissing, key }`. Nilai awal: `rows: null`, `key: ""`.
 * 2. `useEffect` berjalan saat `enabled` atau `reloadKey` berubah. Jika `enabled` false, langsung keluar.
 * 3. Panggil `listAnswers()`. Bila berhasil, simpan `rows` dan tandai `key: reloadKey`.
 * 4. Bila gagal karena tabel belum ada, simpan `rows: []` dan `tableMissing: true`.
 * 5. Bila gagal karena sebab lain, catat peringatan di konsol dan simpan `rows: []` (antarmuka tidak macet).
 * 6. Fungsi pembersih efek membalik `alive` menjadi `false`, sehingga jawaban permintaan lama diabaikan.
 * 7. Baris `return` terakhir hanya mengembalikan data bila `key` di state sama dengan `reloadKey` sekarang.
 *
 * Kasus tepi: `enabled` false sejak awal mengembalikan `{ rows: null, tableMissing: false }`. Galat jaringan tidak
 * dilempar ke komponen, hanya ditulis ke konsol dan diubah menjadi daftar kosong.
 * Efek samping: satu kueri SELECT ke Supabase per kombinasi (`enabled` true, `reloadKey`); `console.warn` saat gagal.
 *
 * Kalau diubah:
 * - Menghapus pengecekan `alive` membuat jawaban lama bisa menimpa data baru (balapan permintaan), mis. saat
 *   pengguna berpindah kartu persetujuan sebelum jawaban kartu sebelumnya tiba.
 * - Menghapus `reloadKey` dari array dependensi membuat data tidak dimuat ulang saat berpindah percobaan.
 */
/**
 * Jawaban tersimpan dimuat satu kali per percobaan (`reloadKey`), dipakai untuk mengisi isian lebih dulu dan untuk
 * mengenali pertanyaan yang sudah dijawab tetapi tetap dilaporkan belum terjawab (penjaga pengulangan).
 * Dipakai AgentQuestions (kolom jawaban) dan OutcomeActions (tindakan kartu ekstensi yang jawabannya sudah tersimpan).
 */
export function useSavedAnswers(enabled: boolean, reloadKey: string): SavedAnswersState {
  // `SavedAnswersState & { key: string }` = intersection type TypeScript: gabungan dua tipe. Artinya state berisi
  // `rows`, `tableMissing`, dan tambahan `key` (percobaan mana yang memiliki data ini). `setState` dipakai di bawah.
  const [state, setState] = useState<SavedAnswersState & { key: string }>({ rows: null, tableMissing: false, key: "" });
  // Efek dijalankan sesudah render bila `enabled` atau `reloadKey` berubah (array dependensi di akhir efek).
  useEffect(() => {
    // Tidak diaktifkan: jangan ambil data. `return;` di sini keluar dari efek tanpa memasang fungsi pembersih.
    if (!enabled) return;
    // Penanda "efek ini masih berlaku". Dibalik menjadi false oleh fungsi pembersih di bawah. Permintaan ke database
    // asinkron, jadi penanda ini mencegah jawaban yang terlambat menimpa state milik efek yang lebih baru.
    let alive = true;
    // `.then(...).catch(...)` = Promise (padanan "callback sukses" dan "callback gagal"). Sama maksudnya dengan
    // try/catch di sekitar `await`, hanya ditulis dengan rantai.
    listAnswers()
      .then((rows) => { // sukses: rows = daftar jawaban tersimpan dari server
        // Sukses: simpan daftar dan catat milik percobaan mana (`key`). Hanya bila efek ini belum diganti.
        if (alive) setState({ rows, tableMissing: false, key: reloadKey });
      })
      .catch((err) => { // gagal: err = galat dari pemanggilan
        // Efek sudah diganti atau komponen sudah dilepas: abaikan jawaban terlambat ini.
        if (!alive) return;
        // `instanceof` memeriksa apakah galat ini objek dari kelas `AnswersTableMissingError`. Bila ya, tabel belum dimigrasi:
        // kembalikan daftar kosong dan tandai `tableMissing: true` supaya antarmuka bisa menjelaskannya.
        if (err instanceof AnswersTableMissingError) setState({ rows: [], tableMissing: true, key: reloadKey });
        else { // galat jenis lain
          // Galat lain (jaringan, izin, dsb.): jangan ganggu pengguna. Catat di konsol, lalu anggap daftar kosong.
          console.warn("[agentQuestions] jawaban tersimpan belum bisa dimuat:", err);
          // Anggap daftar kosong, tabel dianggap ada.
          setState({ rows: [], tableMissing: false, key: reloadKey });
        }
      });
    // Fungsi pembersih: React memanggilnya sebelum efek berikutnya berjalan dan saat komponen dilepas.
    return () => {
      // Tandai efek ini tidak berlaku lagi, jadi jawaban yang datang sesudahnya diabaikan.
      alive = false;
    };
  }, [enabled, reloadKey]); // efek jalan ulang bila `enabled` atau `reloadKey` berubah
  // Penjaga terakhir: data hanya diberikan bila memang milik `reloadKey` saat ini. Bila tidak (mis. percobaan baru
  // belum selesai dimuat), kembalikan `rows: null` sehingga data percobaan sebelumnya tidak tampil keliru.
  // Operator `? :` = ternary (seperti `@if ... @else` satu baris).
  return state.key === reloadKey ? { rows: state.rows, tableMissing: state.tableMissing } : { rows: null, tableMissing: false };
}

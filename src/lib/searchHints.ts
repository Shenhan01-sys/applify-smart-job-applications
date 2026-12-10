/**
 * =====================================================================================================
 * searchHints.ts : merapikan "petunjuk pencarian" yang dikirim backend saat hasil lowongan sedikit
 * =====================================================================================================
 *
 * PERAN FILE
 * Bila pencarian lowongan menghasilkan kurang dari 5 lowongan, backend ikut mengirim `hints`: daftar penjelasan
 * mengapa hasilnya sedikit (mis. banyak lowongan cocok tetapi lokasinya di luar saringan). Pesannya sudah
 * berbahasa Indonesia. File ini membersihkan daftar itu supaya layar aman memakainya, apa pun bentuk jawaban server.
 *
 * POSISI DI ALUR APPLIFY
 *   backend POST /api/automation/search (job-aggregation.service.ts, tipe `SearchHint`)
 *     -> src/hooks/useAutomation.ts : normalizeSearchHints(data?.hints) setelah pencarian
 *     -> src/components/AIJobScanner.tsx : menampilkan petunjuk di panel "Cari lowongan baru"
 *     -> src/lib/jobFilters.ts : memakai tipe SearchHint (impor dari berkas ini)
 *   Tes: tests/searchHintsUiG6.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip array `warnings` pada respons JSON API yang disaring dulu di Resource/Transformer sebelum dikirim ke view:
 * entri tanpa pesan dibuang, bentuk aneh tidak membuat halaman error.
 *
 * DAFTAR ISI
 *   SearchHintCode, SearchHint : tipe data
 *   normalizeSearchHints()     : pembersih daftar petunjuk
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apa arti `SearchHintCode | (string & {})` pada field code?"
 *    Jawab: trik TypeScript. Dua kode yang dikenal tetap diberi saran otomatis oleh editor, tetapi teks lain juga
 *    boleh (`string & {}` adalah string yang tidak "menelan" daftar literal). Jadi kode baru dari backend tidak
 *    membuat kode frontend gagal dikompilasi atau hilang.
 * 2. "Apa yang terjadi bila backend mengirim petunjuk dengan kode yang belum dikenal frontend?"
 *    Jawab: tetap ditampilkan karena pesannya sudah siap tampil. Hanya entri tanpa pesan yang dibuang.
 * 3. "Bagaimana kalau server lama tidak mengirim `hints` sama sekali?"
 *    Jawab: hasilnya daftar kosong; pemanggil memakai teks cadangan.
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

/**
 * Petunjuk pencarian dari POST /api/automation/search (backend/services/job-aggregation.service.ts, `SearchHint`).
 * Murni, supaya bisa dites dengan `node --test`.
 *
 * Backend mengirim `hints` hanya bila hasil sedikit (kurang dari 5). `message` sudah berbahasa Indonesia dan siap tampil:
 *  - location_filtered: ada lowongan yang cocok dengan kata kunci tetapi lokasinya di luar saringan lokasi.
 *  - keywords_no_title_match: sumber mengirim lowongan, tetapi tidak satu pun memuat kata jabatan yang diketik di judulnya.
 * Kode yang belum dikenal tetap ditampilkan (pesannya siap tampil), supaya kode baru di backend tidak hilang diam-diam.
 */

/**
 * Dua kode petunjuk yang dikenal saat file ini ditulis:
 *  - "location_filtered"       : ada lowongan cocok kata kunci, tetapi lokasinya di luar saringan lokasi.
 *  - "keywords_no_title_match" : sumber mengirim lowongan, tetapi tidak satu pun judulnya memuat kata jabatan yang diketik.
 */
export type SearchHintCode = "location_filtered" | "keywords_no_title_match";

/**
 * SearchHint: satu petunjuk pencarian.
 *  - code    : jenis petunjuk. Tipe `SearchHintCode | (string & {})` mengizinkan kode lain juga, tetapi dua kode di
 *              atas tetap muncul sebagai saran otomatis di editor (trik TypeScript: `string & {}` mencegah union
 *              "runtuh" menjadi `string` biasa).
 *  - message : kalimat Indonesia siap tampil dari backend.
 *  - count   : jumlah lowongan yang terdampak.
 *  - samples : contoh judul lowongan yang terdampak (opsional, tanda `?`).
 */
export interface SearchHint {
  code: SearchHintCode | (string & {}); // kode petunjuk
  message: string; // kalimat untuk pengguna
  /** Jumlah lowongan yang terdampak (dibuang saringan lokasi atau kata kunci). */
  count: number;
  samples?: string[]; // contoh lowongan yang terdampak
}

/**
 * Membersihkan daftar petunjuk dari jawaban backend.
 *
 * Parameter: raw, nilai apa pun (biasanya `data?.hints` dari respons; `?.` di pemanggil menghasilkan undefined bila data kosong).
 * Nilai kembali: SearchHint[]; bukan array = daftar kosong.
 * Langkah per item:
 *  1. Lewati bila bukan objek (`!item` menangkap null/undefined/0/"").
 *  2. `item as Record<string, unknown>`: type assertion setelah pemeriksaan manual, agar properti bisa dibaca dengan aman.
 *  3. `message` harus teks tidak kosong setelah di-trim; kalau tidak, item dilewati.
 *  4. `samples`: hanya elemen teks tidak kosong (`(s): s is string` = type guard).
 *  5. Susun SearchHint: `code` teks atau "", `count` angka terbatas atau 0, dan `samples` hanya ditambahkan bila
 *     ada isinya lewat pola spread `...(kondisi ? { samples } : {})` (kunci tidak ada bila kondisi salah).
 * Efek samping: tidak ada. Kalau diubah: bila pemeriksaan `message` dihapus, petunjuk kosong tampil sebagai baris
 * kosong di layar.
 */
/**
 * Baca `hints` dari jawaban backend. Jawaban lama (tanpa `hints`), bentuk yang salah, dan entri tanpa pesan menghasilkan
 * daftar kosong atau dilewati, sehingga pemanggil tinggal memakai teks cadangan.
 */
export function normalizeSearchHints(raw: unknown): SearchHint[] {
  if (!Array.isArray(raw)) return []; // bukan array: kosong
  const out: SearchHint[] = []; // wadah hasil
  for (const item of raw) { // telusuri tiap butir
    if (!item || typeof item !== "object") continue; // lewati yang bukan objek
    const h = item as Record<string, unknown>; // baca sebagai peta kunci-nilai
    const message = typeof h.message === "string" ? h.message.trim() : ""; // pesan dirapikan
    if (!message) continue; // tanpa pesan: lewati
    const samples = Array.isArray(h.samples) ? h.samples.filter((s): s is string => typeof s === "string" && s.trim() !== "") : []; // contoh hanya berupa teks tidak kosong
    out.push({ // simpan petunjuk bersih
      code: typeof h.code === "string" ? h.code : "", // kode, kosong bila bukan teks
      message, // pesan
      count: typeof h.count === "number" && Number.isFinite(h.count) ? h.count : 0, // jumlah, 0 bila bukan angka terhingga
      ...(samples.length > 0 ? { samples } : {}), // sertakan contoh hanya bila ada
    });
  }
  return out; // kembalikan daftar
}

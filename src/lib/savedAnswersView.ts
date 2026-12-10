/**
 * savedAnswersView.ts: logika tampilan (cari, potong halaman, teks jumlah) untuk daftar "Jawaban formulir tersimpan".
 *
 * PERAN
 * Saat agen mengisi formulir lowongan, jawaban pertanyaan pribadi yang pernah diisi pengguna disimpan supaya tidak
 * ditanyakan ulang. Di Pengaturan, daftar jawaban itu bisa panjang. File ini berisi aturan murni penyajiannya:
 * kapan kolom cari muncul, bagaimana mencari (tanpa peduli huruf besar-kecil dan tanda aksen), berapa baris
 * ditampilkan sebelum tombol "Tampilkan semua", dan kalimat jumlah di atas daftar. Tidak ada akses database dan
 * tidak ada React di sini, sehingga bisa dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh `src/components/SavedAnswers.tsx` (kartu di halaman Pengaturan, `src/routes/settings.tsx`).
 * Komponen itu yang membaca/menulis tabel jawaban tersimpan; hasilnya (array baris) diberikan ke fungsi-fungsi
 * di sini untuk disaring dan dipotong. Tes: `tests/savedAnswersView.test.ts`.
 *
 * ANALOGI LARAVEL/MYSQL
 * `filterSavedAnswers` mirip `->where('question_label', 'like', '%kata%')->orWhere('answer', 'like', ...)`
 * untuk tiap kata, tetapi dijalankan di memori browser (bukan di database). `visibleSavedAnswers` mirip
 * `paginate()`/`take(8)` dengan pengecualian baris yang sedang dipakai.
 *
 * DAFTAR ISI
 * - `SAVED_ANSWERS_SEARCH_MIN`  : batas jumlah baris agar kolom cari tampil (6).
 * - `SAVED_ANSWERS_PAGE_SIZE`   : jumlah baris per "halaman pertama" (8).
 * - `SavedAnswerLike`           : bentuk minimal satu baris jawaban.
 * - `normalizeSearchText`       : menormalkan teks untuk pencarian.
 * - `filterSavedAnswers`        : menyaring baris menurut kata kunci.
 * - `visibleSavedAnswers`       : memilih baris yang tampil dan menghitung yang tersembunyi.
 * - `savedAnswersCountText`     : kalimat jumlah di atas daftar.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa pencarian dilakukan di browser, bukan di database?"
 *    Daftar jawaban satu pengguna kecil dan sudah dimuat seluruhnya; menyaring di memori cepat dan tidak memerlukan
 *    query ke server tiap pengetikan. Alasan pastinya tidak tercatat di kode; ini kesimpulan dari struktur kodenya.
 * 2. "Apa fungsi `normalize("NFD")` dan regex aneh itu?"
 *    NFD memecah huruf beraksen menjadi huruf dasar + tanda aksen terpisah ("é" menjadi "e" dan tanda aksen).
 *    Regex lalu membuang semua tanda aksen (rentang U+0300 sampai U+036F). Hasilnya "Café" cocok dengan "cafe".
 * 3. "Mengapa baris yang sedang disunting tetap tampil walau di luar delapan teratas?"
 *    Supaya pekerjaan pengguna (baris yang sedang dibuka, disunting, atau menunggu konfirmasi hapus) tidak hilang
 *    dari layar saat daftar dipotong.
 */

// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/savedAnswersView.test.ts) | E2E BELUM
/**
 * Penyajian daftar Jawaban formulir tersimpan di Pengaturan (REQ-049, permintaan Hans 3 Des 2026): daftar ringkas
 * yang dibuka per item, dengan pencarian bila jumlahnya banyak, supaya halaman tidak memanjang. Hanya penyajian:
 * isi, urutan (terbaru dulu, dari layanan), dan penyimpanan jawaban tidak berubah.
 */

/** Kolom pencarian baru tampil mulai jumlah ini; di bawahnya daftar sudah cukup pendek untuk dipindai. */
/*
 * Kalau diubah: angka 6 menentukan kapan kolom cari muncul (`rows.length >= SAVED_ANSWERS_SEARCH_MIN` di
 * SavedAnswers.tsx). Menaikkannya menyembunyikan kolom cari untuk daftar yang lebih panjang.
 */
export const SAVED_ANSWERS_SEARCH_MIN = 6;
/** Jumlah baris yang tampil sebelum tombol Tampilkan semua (tanpa pencarian aktif). */
/*
 * Kalau diubah: angka 8 dipakai dua kali di `visibleSavedAnswers` (ambang "tidak perlu dipotong" dan batas indeks
 * halaman pertama). Mengubahnya mengubah jumlah baris awal yang tampil.
 */
export const SAVED_ANSWERS_PAGE_SIZE = 8;

/*
 * Bentuk minimal satu jawaban tersimpan: id baris, label pertanyaan (mis. "Ekspektasi gaji"), dan jawabannya.
 * Fungsi generik di bawah (`<T extends SavedAnswerLike>`) menerima tipe baris APA PUN yang memuat ketiga field ini,
 * dan mengembalikan tipe yang sama (field lain tidak hilang).
 */
export interface SavedAnswerLike {
  id: string; // id jawaban
  question_label: string; // label pertanyaan
  answer: string; // isi jawaban
}

/** Huruf kecil, tanpa tanda diakritik, spasi dirapatkan: "Ekspektasi  GAJI" cocok dengan "ekspektasi gaji". */
/*
 * Rincian normalizeSearchText. Parameter: `text` = teks apa pun. Nilai kembali: teks yang siap dibandingkan.
 * Langkah kerja (rantai method, dibaca dari atas ke bawah):
 * 1. `normalize("NFD")`: pecah huruf beraksen menjadi huruf dasar + tanda aksen terpisah (Unicode "decomposition").
 * 2. `.replace(/[...]/g, "")`: hapus tanda aksen. Isi kurung siku di baris itu adalah rentang karakter U+0300
 *    sampai U+036F (blok "Combining Diacritical Marks"); `g` = hapus semua kemunculan. Karakter itu tak terlihat
 *    di editor karena menempel pada karakter sebelumnya.
 * 3. `.toLowerCase()`: huruf kecil semua.
 * 4. `.replace(/\s+/g, " ")`: spasi/tab/newline beruntun menjadi satu spasi.
 * 5. `.trim()`: buang spasi di ujung.
 * Efek samping: tidak ada. Kalau diubah: menghapus langkah 1-2 membuat "é" dan "e" tidak dianggap cocok;
 * menghapus langkah 3 membuat pencarian peka huruf besar-kecil.
 */
export function normalizeSearchText(text: string): string {
  return text // mulai dari teks
    .normalize("NFD") // pisahkan huruf dari tanda aksen
    .replace(/[̀-ͯ]/g, "") // buang tanda aksen
    .toLowerCase() // huruf kecil
    .replace(/\s+/g, " ") // spasi ganda menjadi satu
    .trim(); // buang spasi di tepi
}

/**
 * Baris yang pertanyaan atau jawabannya memuat semua kata dalam `query` (urutan kata bebas). Kueri kosong
 * mengembalikan semua baris. Urutan asli dipertahankan.
 */
/*
 * Rincian filterSavedAnswers. Parameter: `rows` = semua baris (readonly = tidak diubah); `query` = teks ketikan
 * pengguna. Nilai kembali: array baru berisi baris yang cocok; array asli tidak diubah.
 * Langkah kerja: (1) normalkan query lalu pecah per spasi menjadi daftar kata; (2) `.filter(Boolean)` membuang
 * string kosong (hasil split pada query kosong); (3) bila tidak ada kata, kembalikan salinan semua baris
 * (`[...rows]` = spread: salin elemen ke array baru); (4) selain itu, simpan baris yang gabungan "label jawaban"-nya
 * memuat SEMUA kata (`every`), urutan kata bebas.
 * Contoh: query "gaji  ekspektasi" cocok dengan label "Ekspektasi gaji". Query "gaji 10" hanya cocok bila
 * baris memuat "gaji" dan "10" di label atau jawaban.
 * Efek samping: tidak ada. Kalau diubah: mengganti `every` dengan `some` membuat baris yang memuat salah satu kata
 * saja ikut lolos (hasil jadi lebih banyak, mirip OR).
 */
export function filterSavedAnswers<T extends SavedAnswerLike>(rows: readonly T[], query: string): T[] {
  // `.filter(Boolean)`: Boolean("") false, Boolean("kata") true, jadi string kosong terbuang.
  const words = normalizeSearchText(query).split(" ").filter(Boolean);
  if (words.length === 0) return [...rows]; // tanpa kata pencarian: semua baris
  return rows.filter((row) => { // baris yang cocok semua kata
    // "Tumpukan jerami" tempat kata dicari: label dan jawaban digabung lalu dinormalkan seperti query.
    const haystack = normalizeSearchText(`${row.question_label} ${row.answer}`);
    return words.every((w) => haystack.includes(w)); // setiap kata harus ada di label atau jawaban
  });
}

/**
 * Baris yang ditampilkan: semua hasil saat pencarian aktif atau `showAll`, selain itu halaman pertama saja.
 * Baris yang sedang disunting atau dibuka selalu ikut tampil walau berada di luar halaman pertama, supaya
 * pekerjaan pengguna tidak hilang dari layar.
 */
/*
 * Rincian visibleSavedAnswers. Parameter: `filtered` = hasil `filterSavedAnswers`; `opts.query` = ketikan pencarian;
 * `opts.showAll` = true bila pengguna menekan "Tampilkan semua"; `opts.keepIds` = (opsional) kumpulan id baris yang
 * wajib tampil (baris terbuka, sedang disunting, atau menunggu konfirmasi hapus).
 * Nilai kembali: `{ rows, hidden }` = baris yang ditampilkan dan jumlah yang disembunyikan.
 * Langkah kerja: (1) bila showAll, ATAU ada pencarian aktif, ATAU jumlah baris tidak lebih dari 8, tampilkan semua;
 * (2) selain itu, ambil 8 baris pertama ditambah baris mana pun yang id-nya ada di `keepIds`;
 * (3) `hidden` = total - yang tampil.
 * Kasus tepi: `keepIds` tidak diberikan -> himpunan kosong (`?? new Set<string>()`). `ReadonlySet` = Set yang tidak
 * boleh diubah oleh fungsi ini. Baris keepIds yang berada di luar 8 teratas tetap muncul di posisi aslinya.
 * Efek samping: tidak ada. Kalau diubah: menghapus `|| keep.has(row.id)` membuat baris yang sedang disunting
 * lenyap dari layar saat daftar panjang (pekerjaan pengguna "hilang"); menghapus pengecekan query membuat hasil
 * pencarian ikut terpotong 8 baris sehingga jawaban yang dicari bisa tidak terlihat.
 */
export function visibleSavedAnswers<T extends SavedAnswerLike>(
  filtered: readonly T[], // daftar hasil saringan
  opts: { query: string; showAll: boolean; keepIds?: ReadonlySet<string> }, // pencarian, tampil semua, dan id yang tetap tampil
): { rows: T[]; hidden: number } { // hasil: baris yang tampil dan jumlah tersembunyi
  if (opts.showAll || normalizeSearchText(opts.query) !== "" || filtered.length <= SAVED_ANSWERS_PAGE_SIZE) { // tampil semua bila diminta, sedang mencari, atau jumlahnya tidak melebihi satu halaman
    return { rows: [...filtered], hidden: 0 }; // tidak ada yang disembunyikan
  }
  const keep = opts.keepIds ?? new Set<string>(); // id yang selalu tampil
  // Callback `.filter` menerima (elemen, indeks). `i < 8` = 8 baris pertama; `keep.has(...)` = pengecualian.
  const rows = filtered.filter((row, i) => i < SAVED_ANSWERS_PAGE_SIZE || keep.has(row.id));
  return { rows, hidden: filtered.length - rows.length }; // tampil: delapan baris pertama dan yang dikecualikan
}

/** Keterangan jumlah di atas daftar. */
/*
 * Rincian savedAnswersCountText. Parameter: `total` = jumlah seluruh jawaban; `shown` = jumlah yang cocok dengan
 * pencarian; `query` = ketikan pencarian. Nilai kembali: satu kalimat. Tanpa pencarian: "N jawaban tersimpan".
 * Dengan pencarian: "M dari N jawaban cocok", atau "Tidak ada jawaban yang cocok." bila M = 0.
 * Catatan: `shown` yang dikirim komponen adalah panjang hasil FILTER (bukan hasil pemotongan halaman).
 * Efek samping: tidak ada. Kalau diubah: kalimat ini dibacakan pembaca layar (elemen `aria-live`), jadi
 * mengubah teksnya mengubah apa yang diumumkan.
 */
export function savedAnswersCountText(total: number, shown: number, query: string): string {
  if (normalizeSearchText(query) === "") return `${total} jawaban tersimpan`; // tanpa pencarian: jumlah total
  return shown === 0 ? "Tidak ada jawaban yang cocok." : `${shown} dari ${total} jawaban cocok`; // tidak ada yang cocok, atau jumlah yang cocok dari total
}

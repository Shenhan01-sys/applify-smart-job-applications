// STATUS REQ-049: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/savedAnswersView.test.ts) | E2E BELUM
/**
 * Penyajian daftar Jawaban formulir tersimpan di Pengaturan (REQ-049, permintaan Hans 3 Des 2026): daftar ringkas
 * yang dibuka per item, dengan pencarian bila jumlahnya banyak, supaya halaman tidak memanjang. Hanya penyajian:
 * isi, urutan (terbaru dulu, dari layanan), dan penyimpanan jawaban tidak berubah.
 */

/** Kolom pencarian baru tampil mulai jumlah ini; di bawahnya daftar sudah cukup pendek untuk dipindai. */
export const SAVED_ANSWERS_SEARCH_MIN = 6;
/** Jumlah baris yang tampil sebelum tombol Tampilkan semua (tanpa pencarian aktif). */
export const SAVED_ANSWERS_PAGE_SIZE = 8;

export interface SavedAnswerLike {
  id: string;
  question_label: string;
  answer: string;
}

/** Huruf kecil, tanpa tanda diakritik, spasi dirapatkan: "Ekspektasi  GAJI" cocok dengan "ekspektasi gaji". */
export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Baris yang pertanyaan atau jawabannya memuat semua kata dalam `query` (urutan kata bebas). Kueri kosong
 * mengembalikan semua baris. Urutan asli dipertahankan.
 */
export function filterSavedAnswers<T extends SavedAnswerLike>(rows: readonly T[], query: string): T[] {
  const words = normalizeSearchText(query).split(" ").filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((row) => {
    const haystack = normalizeSearchText(`${row.question_label} ${row.answer}`);
    return words.every((w) => haystack.includes(w));
  });
}

/**
 * Baris yang ditampilkan: semua hasil saat pencarian aktif atau `showAll`, selain itu halaman pertama saja.
 * Baris yang sedang disunting atau dibuka selalu ikut tampil walau berada di luar halaman pertama, supaya
 * pekerjaan pengguna tidak hilang dari layar.
 */
export function visibleSavedAnswers<T extends SavedAnswerLike>(
  filtered: readonly T[],
  opts: { query: string; showAll: boolean; keepIds?: ReadonlySet<string> },
): { rows: T[]; hidden: number } {
  if (opts.showAll || normalizeSearchText(opts.query) !== "" || filtered.length <= SAVED_ANSWERS_PAGE_SIZE) {
    return { rows: [...filtered], hidden: 0 };
  }
  const keep = opts.keepIds ?? new Set<string>();
  const rows = filtered.filter((row, i) => i < SAVED_ANSWERS_PAGE_SIZE || keep.has(row.id));
  return { rows, hidden: filtered.length - rows.length };
}

/** Keterangan jumlah di atas daftar. */
export function savedAnswersCountText(total: number, shown: number, query: string): string {
  if (normalizeSearchText(query) === "") return `${total} jawaban tersimpan`;
  return shown === 0 ? "Tidak ada jawaban yang cocok." : `${shown} dari ${total} jawaban cocok`;
}

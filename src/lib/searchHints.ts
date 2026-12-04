/**
 * Petunjuk pencarian dari POST /api/automation/search (backend/services/job-aggregation.service.ts, `SearchHint`).
 * Murni, supaya bisa dites dengan `node --test`.
 *
 * Backend mengirim `hints` hanya bila hasil sedikit (kurang dari 5). `message` sudah berbahasa Indonesia dan siap tampil:
 *  - location_filtered: ada lowongan yang cocok dengan kata kunci tetapi lokasinya di luar saringan lokasi.
 *  - keywords_no_title_match: sumber mengirim lowongan, tetapi tidak satu pun memuat kata jabatan yang diketik di judulnya.
 * Kode yang belum dikenal tetap ditampilkan (pesannya siap tampil), supaya kode baru di backend tidak hilang diam-diam.
 */

export type SearchHintCode = "location_filtered" | "keywords_no_title_match";

export interface SearchHint {
  code: SearchHintCode | (string & {});
  message: string;
  /** Jumlah lowongan yang terdampak (dibuang saringan lokasi atau kata kunci). */
  count: number;
  samples?: string[];
}

/**
 * Baca `hints` dari jawaban backend. Jawaban lama (tanpa `hints`), bentuk yang salah, dan entri tanpa pesan menghasilkan
 * daftar kosong atau dilewati, sehingga pemanggil tinggal memakai teks cadangan.
 */
export function normalizeSearchHints(raw: unknown): SearchHint[] {
  if (!Array.isArray(raw)) return [];
  const out: SearchHint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const h = item as Record<string, unknown>;
    const message = typeof h.message === "string" ? h.message.trim() : "";
    if (!message) continue;
    const samples = Array.isArray(h.samples) ? h.samples.filter((s): s is string => typeof s === "string" && s.trim() !== "") : [];
    out.push({
      code: typeof h.code === "string" ? h.code : "",
      message,
      count: typeof h.count === "number" && Number.isFinite(h.count) ? h.count : 0,
      ...(samples.length > 0 ? { samples } : {}),
    });
  }
  return out;
}

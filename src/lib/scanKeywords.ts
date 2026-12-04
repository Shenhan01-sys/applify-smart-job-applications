/**
 * Kata kunci yang dipakai pencarian terakhir, untuk ditampilkan di panel "Cari lowongan baru" (UAT-063).
 * Murni, supaya bisa dites dengan `node --test`.
 *
 * POST /api/automation/search menjawab `query: { keywords, location, platforms }` (backend/services/job-aggregation.service.ts,
 * AggregateResult.query). `query` adalah objek, bukan string. `query.keywords` = kueri yang benar-benar dipakai, sudah
 * di-trim. Urutan backend (automation.service.ts): ketikan pengguna, lalu kata kunci tersimpan di Pengaturan Agen, lalu
 * jabatan dan skill dari profil. Jawaban tidak memuat asalnya, jadi asalnya ditebak dari isian kolom dan isi Pengaturan Agen.
 * Backend menjawab 400 `keywords_required` bila ketiganya kosong, jadi pada jawaban sukses `keywords` tidak kosong; jawaban
 * lama atau bentuk yang salah tetap dibaca sebagai "tidak ada" (tidak ada baris yang tampil).
 */

export interface SearchQueryUsed {
  keywords: string;
  /** Lokasi yang dipakai ("any" = tanpa filter lokasi). */
  location: string;
  platforms: string[];
}

// STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
export type ScanKeywordsSource = "typed" | "settings" | "profile";

/** Kalimat saran di bawah baris kata kunci; hanya tampil bila kata kunci bukan ketikan pengguna. */
export const SCAN_KEYWORDS_CHANGE_NOTE = "Isi kolom kata kunci di atas bila hasilnya kurang cocok.";

/**
 * Baca `query` dari jawaban backend. Mengembalikan null bila bukan objek atau `keywords` bukan teks berisi, supaya
 * pemanggil tidak menampilkan baris kosong (jawaban lama, bentuk salah, atau string polos tidak dianggap kata kunci).
 */
export function normalizeSearchQuery(raw: unknown): SearchQueryUsed | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const q = raw as Record<string, unknown>;
  const keywords = typeof q.keywords === "string" ? q.keywords.trim() : "";
  if (!keywords) return null;
  return {
    keywords,
    location: typeof q.location === "string" ? q.location : "",
    platforms: Array.isArray(q.platforms) ? q.platforms.filter((p): p is string => typeof p === "string") : [],
  };
}

/** Ada kata kunci berisi di user_automation_settings.search_keywords (daftar teks). Kosong, spasi, atau bentuk salah = tidak ada. */
export function hasSavedKeywords(raw: unknown): boolean {
  return Array.isArray(raw) && raw.some((k) => typeof k === "string" && k.trim() !== "");
}

/**
 * Asal kata kunci: `typed` bila kolom kata kunci diisi saat pencarian dimulai, `settings` bila kolom kosong dan Pengaturan
 * Agen punya kata kunci tersimpan (backend memakainya lebih dulu daripada profil), selain itu `profile`.
 */
export function scanKeywordsSource(typed: boolean, savedKeywords: boolean): ScanKeywordsSource {
  if (typed) return "typed";
  return savedKeywords ? "settings" : "profile";
}

/** Satu baris untuk pengguna. Kata kunci disisipkan apa adanya (teks polos; React yang meloloskan karakter khusus). */
export function scanKeywordsLine(source: ScanKeywordsSource, keywords: string): string {
  if (source === "typed") return `Kata kunci: ${keywords}`;
  if (source === "settings") return `Kata kunci dari Pengaturan Agen: ${keywords}`;
  return `Kata kunci dari profilmu: ${keywords}`;
}

/**
 * =====================================================================================================
 * scanKeywords.ts : menampilkan kata kunci yang BENAR-BENAR dipakai server saat "Cari lowongan baru"
 * =====================================================================================================
 *
 * PERAN FILE
 * Saat pengguna menekan "Cari lowongan baru", server memutuskan kata kunci pencarian dari tiga sumber berurutan:
 * (1) yang diketik pengguna, (2) kata kunci tersimpan di Pengaturan Agen, (3) jabatan dan skill dari profil.
 * Pengguna tidak otomatis tahu yang mana yang dipakai, jadi layar menampilkan satu baris, mis.
 * "Kata kunci dari profilmu: ...". File ini berisi fungsi kecil yang membersihkan jawaban server dan menyusun kalimat itu.
 *
 * POSISI DI ALUR APPLIFY
 *   backend POST /api/automation/search (job-aggregation.service.ts menjawab `query: { keywords, location, platforms }`)
 *     -> src/hooks/useAutomation.ts          : normalizeSearchQuery(data?.query) merapikan jawaban
 *     -> src/services/searchReadinessService.ts : hasSavedKeywords(settings.search_keywords) mengecek Pengaturan Agen
 *     -> src/components/AIJobScanner.tsx     : scanKeywordsSource(...) dan scanKeywordsLine(...) menyusun baris di layar
 *   Tes: tests/scanKeywordsUat063.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip memberi tahu pengguna "pencarian memakai: ..." setelah controller menurunkan nilai bawaan dari beberapa
 * sumber (input form, pengaturan akun, profil), seperti urutan fallback `$request->input('q') ?? $user->settings->q ?? $user->profile->title`.
 *
 * DAFTAR ISI
 *   SearchQueryUsed          : bentuk `query` yang dipakai
 *   ScanKeywordsSource       : "typed" | "settings" | "profile"
 *   SCAN_KEYWORDS_CHANGE_NOTE : kalimat saran
 *   normalizeSearchQuery()   : membersihkan jawaban server
 *   hasSavedKeywords()       : apakah Pengaturan Agen punya kata kunci
 *   scanKeywordsSource()     : menebak asal kata kunci
 *   scanKeywordsLine()       : menyusun kalimat untuk pengguna
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Dari mana layar tahu asal kata kunci, apakah server memberi tahu?"
 *    Jawab: tidak. Jawaban server hanya memuat kata kuncinya, bukan asalnya. Asal ditebak di browser dari
 *    dua fakta: apakah kolom kata kunci diisi pengguna, dan apakah Pengaturan Agen punya kata kunci tersimpan.
 * 2. "Kenapa kata kunci kosong tidak ditampilkan?"
 *    Jawab: server menjawab 400 `keywords_required` bila ketiganya kosong, jadi pada jawaban sukses kata kunci selalu
 *    ada. Bentuk yang salah atau kosong dibaca sebagai "tidak ada", dan baris tidak tampil.
 * 3. "Apakah aman menampilkan kata kunci apa adanya?"
 *    Jawab: ya. Teks disisipkan sebagai teks polos dan React yang meloloskan karakter khusus saat render.
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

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

/**
 * SearchQueryUsed: bentuk `query` yang dibersihkan: kata kunci yang dipakai server, lokasi, dan daftar platform
 * lowongan yang dicari. `keywords` selalu teks berisi (normalizeSearchQuery menjamin itu).
 */
export interface SearchQueryUsed {
  keywords: string; // kata kunci yang dipakai
  /** Lokasi yang dipakai ("any" = tanpa filter lokasi). */
  location: string;
  platforms: string[]; // platform yang dicari
}

/**
 * ScanKeywordsSource: tiga kemungkinan asal kata kunci, sesuai urutan prioritas backend:
 *  - "typed"    : diketik pengguna di kolom kata kunci.
 *  - "settings" : kata kunci tersimpan di Pengaturan Agen.
 *  - "profile"  : jabatan dan skill dari profil (dipakai bila dua sumber di atas kosong).
 */
// STATUS UAT-063: SELESAI | unit+integrasi LOLOS (tests/scanKeywordsUat063.test.ts) | E2E LOLOS 2026-12-04 oleh Claude (/jobs Cari lowongan baru: kosong tampil "Kata kunci dari profilmu: Web 3 Developer LLM pipelines Playwright JavaScript", ketik QA tampil "Kata kunci: QA", bukti vault 51) | BEKU: jangan ubah
export type ScanKeywordsSource = "typed" | "settings" | "profile";

/** Kalimat saran di bawah baris kata kunci; hanya tampil bila kata kunci bukan ketikan pengguna. */
export const SCAN_KEYWORDS_CHANGE_NOTE = "Isi kolom kata kunci di atas bila hasilnya kurang cocok.";

/**
 * Membersihkan objek `query` dari jawaban POST /api/automation/search.
 *
 * Parameter: raw, nilai apa pun (`unknown`). Nilai kembali: SearchQueryUsed, atau null bila tidak bisa dipakai.
 * Langkah:
 *  1. Bukan objek, null, atau array = null. (`typeof null` adalah "object" di JavaScript, makanya `!raw` diperiksa dulu.)
 *  2. `raw as Record<string, unknown>` (type assertion): memberi tahu compiler bahwa ini objek berkunci teks,
 *     setelah pemeriksaan manual di atas.
 *  3. `keywords` harus teks, di-trim; kosong = null.
 *  4. `location` teks atau ""; `platforms` array yang disaring hanya berisi teks (`(p): p is string` = type guard).
 * Efek samping: tidak ada. Kalau diubah: bila pemeriksaan `keywords` kosong dihapus, layar menampilkan baris
 * "Kata kunci: " tanpa isi.
 */
/**
 * Baca `query` dari jawaban backend. Mengembalikan null bila bukan objek atau `keywords` bukan teks berisi, supaya
 * pemanggil tidak menampilkan baris kosong (jawaban lama, bentuk salah, atau string polos tidak dianggap kata kunci).
 */
export function normalizeSearchQuery(raw: unknown): SearchQueryUsed | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null; // bukan objek: tidak ada
  const q = raw as Record<string, unknown>; // baca sebagai peta kunci-nilai
  const keywords = typeof q.keywords === "string" ? q.keywords.trim() : ""; // kata kunci tanpa spasi tepi
  if (!keywords) return null; // kosong: tidak ada
  return { // hasil
    keywords, // kata kunci
    location: typeof q.location === "string" ? q.location : "", // lokasi, kosong bila tidak ada
    platforms: Array.isArray(q.platforms) ? q.platforms.filter((p): p is string => typeof p === "string") : [], // platform berupa teks
  };
}

/**
 * Apakah Pengaturan Agen punya minimal satu kata kunci tersimpan.
 * Parameter: raw, nilai kolom `user_automation_settings.search_keywords` (seharusnya array teks).
 * Nilai kembali: true bila array dan ada elemen teks yang tidak kosong setelah di-trim (`some` berhenti begitu ketemu satu).
 * Efek samping: tidak ada. Kalau diubah: bila `.trim()` dibuang, kata kunci berisi spasi saja dianggap tersimpan,
 * sehingga layar bisa menulis "dari Pengaturan Agen" padahal server memakai kata kunci dari profil.
 */
/** Ada kata kunci berisi di user_automation_settings.search_keywords (daftar teks). Kosong, spasi, atau bentuk salah = tidak ada. */
export function hasSavedKeywords(raw: unknown): boolean {
  return Array.isArray(raw) && raw.some((k) => typeof k === "string" && k.trim() !== ""); // array yang punya minimal satu kata kunci tidak kosong
}

/**
 * Menebak asal kata kunci yang dipakai server (server tidak memberi tahu asalnya).
 * Parameter: typed (true bila kolom kata kunci diisi saat pencarian dimulai), savedKeywords (hasil hasSavedKeywords).
 * Nilai kembali: "typed" bila typed; "settings" bila tidak ketik tetapi ada kata kunci tersimpan; selain itu "profile".
 * Urutannya meniru prioritas backend. Kalau diubah: bila urutan ini berbeda dari backend, label di layar bisa
 * menyebut sumber yang salah.
 */
/**
 * Asal kata kunci: `typed` bila kolom kata kunci diisi saat pencarian dimulai, `settings` bila kolom kosong dan Pengaturan
 * Agen punya kata kunci tersimpan (backend memakainya lebih dulu daripada profil), selain itu `profile`.
 */
export function scanKeywordsSource(typed: boolean, savedKeywords: boolean): ScanKeywordsSource {
  if (typed) return "typed"; // diketik langsung
  return savedKeywords ? "settings" : "profile"; // dari pengaturan agen bila ada, selain itu dari profil
}

/**
 * Menyusun satu baris kalimat untuk pengguna sesuai asal kata kunci.
 * Parameter: source (asal), keywords (kata kunci yang dipakai). Nilai kembali: teks:
 * "Kata kunci: ..." (typed), "Kata kunci dari Pengaturan Agen: ..." (settings), atau "Kata kunci dari profilmu: ..." (profile).
 * Kalau diubah: hanya mengubah kalimat; tes UAT-063 memeriksa teks persis ini.
 */
/** Satu baris untuk pengguna. Kata kunci disisipkan apa adanya (teks polos; React yang meloloskan karakter khusus). */
export function scanKeywordsLine(source: ScanKeywordsSource, keywords: string): string {
  if (source === "typed") return `Kata kunci: ${keywords}`; // kalimat untuk kata kunci yang diketik
  if (source === "settings") return `Kata kunci dari Pengaturan Agen: ${keywords}`; // kalimat untuk kata kunci dari pengaturan agen
  return `Kata kunci dari profilmu: ${keywords}`; // kalimat untuk kata kunci dari profil
}

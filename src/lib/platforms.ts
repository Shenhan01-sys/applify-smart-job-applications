/*
 * =====================================================================================================
 * platforms.ts : kamus id sumber lowongan -> nama tampilan (misal "jobstreet" -> "JobStreet")
 * =====================================================================================================
 *
 * PERAN FILE
 * Di database, sumber sebuah lowongan disimpan sebagai id huruf kecil (kolom jobs.platform_source dan
 * approval_requests.platform). Untuk layar, id itu harus ditulis dengan huruf yang benar ("jobstreet" menjadi
 * "JobStreet", "off_portal_link" menjadi "Tautan Pribadi"). File ini berisi kamus (dictionary) pemetaan itu dan satu
 * fungsi pencarian yang aman terhadap nilai kosong atau id yang belum dikenal.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipakai oleh tampilan: src/components/JobCard.tsx, src/components/ApprovalReviewModal.tsx,
 *     src/routes/approvals.tsx, dan oleh logika src/lib/jobFilters.ts serta src/lib/savedJob.ts.
 *   - Id yang dipakai sama dengan id di backend (services/mcp-registry.ts, kata komentar lama), jadi bila backend
 *     menambah sumber baru, kamus ini perlu ikut ditambah supaya tampil rapi (kalau tidak, id mentah yang tampil).
 *   Tes yang menyentuhnya: tests/jobSourceFilterUat037.test.ts, tests/req059PortalTerbuka.test.ts, tests/offPortalImport.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti array konfigurasi di config/platforms.php (atau tabel lookup/enum ke label) yang dipakai helper
 * `platformLabel($id)`. Mirip juga accessor di model Eloquent yang mengubah nilai kolom menjadi teks tampilan.
 *
 * DAFTAR ISI
 *   - PLATFORM_LABELS : kamus id -> nama tampilan (private, tidak diekspor).
 *   - platformLabel   : fungsi pencari yang diekspor.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apa yang tampil bila sumbernya belum ada di kamus?
 *   J: Id aslinya ditampilkan apa adanya (`?? source`). Tidak error, hanya kurang rapi.
 *   T: Apa yang tampil bila sumbernya kosong atau null?
 *   J: Tanda "-".
 *   T: Kenapa ada `.toLowerCase()`?
 *   J: Supaya "LinkedIn" atau "LINKEDIN" dari sumber data yang tidak seragam tetap cocok dengan kunci "linkedin".
 */

// Job sources are stored as lowercase ids (jobs.platform_source, approval_requests.platform),
// the same ids as backend services/mcp-registry.ts. This maps them to display names.
/*
 * Kamus pemetaan. Tipe `Record<string, string>` = objek dengan kunci teks bebas dan nilai teks (seperti array
 * asosiatif PHP). Kunci memakai huruf kecil; nilai adalah teks yang tampil di layar. Ada tiga kelompok:
 *   - portal kerja besar: linkedin, jobstreet, glints, kalibrr, dealls, kitalulus, indeed;
 *   - sistem rekrutmen (ATS) perusahaan: greenhouse, lever, ashby, workable, smartrecruiters, breezy, teamtailor, manatal;
 *   - sumber pribadi/lainnya: off_portal_link, off_portal_poster, off_portal_caption (lowongan yang ditempel pengguna
 *     sendiri) dan google_forms.
 * Kalau diubah: mengganti nilai hanya mengubah tulisan di layar. Mengganti KUNCI membuat lowongan lama dengan id
 * itu jatuh ke id mentah (lihat platformLabel). Kunci harus tetap sama dengan id di backend.
 */
const PLATFORM_LABELS: Record<string, string> = {
  linkedin: "LinkedIn", // LinkedIn
  jobstreet: "JobStreet", // JobStreet
  glints: "Glints", // Glints
  kalibrr: "Kalibrr", // Kalibrr
  greenhouse: "Greenhouse", // Greenhouse (ATS)
  lever: "Lever", // Lever (ATS)
  ashby: "Ashby", // Ashby (ATS)
  workable: "Workable", // Workable (ATS)
  smartrecruiters: "SmartRecruiters", // SmartRecruiters (ATS)
  breezy: "Breezy HR", // Breezy HR (ATS)
  dealls: "Dealls", // Dealls
  kitalulus: "KitaLulus", // KitaLulus
  indeed: "Indeed", // Indeed
  off_portal_link: "Tautan Pribadi", // lowongan dari tautan pribadi
  off_portal_poster: "Poster Pribadi", // lowongan dari poster pribadi
  off_portal_caption: "Caption Pribadi", // lowongan dari caption pribadi
  google_forms: "Google Form", // formulir Google Form
  teamtailor: "Teamtailor", // REQ-059
  manatal: "Manatal", // REQ-059
};

/**
 * Mengubah id sumber lowongan menjadi nama tampilan.
 *
 * Parameter: source = id sumber (mis. "jobstreet"); boleh undefined atau null (tanda `?` dan `| null`).
 * Nilai kembali: nama dari kamus bila ada, id aslinya bila tidak ada di kamus, atau "-" bila source kosong.
 * Langkah: (1) bila source kosong (undefined, null, atau string kosong) kembalikan "-"; (2) ubah ke huruf kecil lalu
 * cari di PLATFORM_LABELS; (3) bila tidak ketemu, `??` (nullish coalescing) memakai source apa adanya.
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: menghapus `.toLowerCase()` membuat id berhuruf besar tidak ketemu di kamus; menghapus `?? source`
 * membuat id yang belum dikenal tampil sebagai "undefined".
 */
export function platformLabel(source?: string | null): string {
  if (!source) return "-"; // tanpa sumber: tanda strip
  return PLATFORM_LABELS[source.toLowerCase()] ?? source; // label dari kamus (huruf kecil), atau teks sumber apa adanya bila tidak dikenal
}

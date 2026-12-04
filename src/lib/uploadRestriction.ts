// STATUS UAT-027: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat027UploadHelperQuestion.test.ts) | E2E BELUM
/**
 * Petunjuk batas unggahan ("10MB size limit", "Max 5MB", "Accepted file types: pdf") yang bocor ke daftar pertanyaan kartu Persetujuan.
 *
 * Dropzone SmartRecruiters menaruh teks itu di `aria-describedby` kontrol berkas, dan ekstensi lama membacanya sebagai label kolom wajib.
 * Perencana backend sudah berhenti menanyakannya (`isUploadRestrictionText`, services/extension-file-targets.ts, UAT-034), tetapi log
 * percobaan LAMA di `application_logs.details.questions` dan `details.remaining_required` masih memuatnya, dan layar membaca log itu
 * langsung. Akibatnya kartu lama menanyakan "10MB size limit" sebagai pertanyaan wajib, dan "Simpan jawaban dan jalankan ekstensi lagi"
 * menolak jalan sampai pengguna mengarang jawaban (UAT-027, persetujuan Grab, 3 Des 2026). Fungsi ini membuang teks seperti itu saat
 * log dibaca (agentEvidence.ts), dengan aturan yang sama dengan backend.
 *
 * Aturannya disalin dari backend: ekspresi reguler dan fungsinya identik dengan `UPLOAD_RESTRICTION_RE` dan `isUploadRestrictionText`
 * di backend/services/extension-file-targets.ts (tes penjaga memeriksa kesamaan teksnya). Berkas ini murni dan tanpa impor, karena
 * dibaca agentEvidence.ts yang dijaga tetap murni.
 */
const UPLOAD_RESTRICTION_RE =
  /^\(?\s*(?:(?:max(?:imum)?|maks(?:imal)?)\.?\s*)?(?:file\s+)?(?:size\s+)?(?:limit\s*:?\s*)?\d+(?:[.,]\d+)?\s*(?:kb|mb|gb)\b(?:\s+(?:size\s+)?(?:limit|max(?:imum)?))?\s*\)?\.?$|^(?:accepted|supported|allowed)\s+(?:file\s+)?(?:types?|formats?)\b/i;

/** Teks yang hanya petunjuk batas unggahan: bukan pertanyaan dan bukan kolom wajib. Pertanyaan asli ("How many MB of RAM do you need") tidak cocok. */
export function isUploadRestrictionText(raw: string): boolean {
  return UPLOAD_RESTRICTION_RE.test(String(raw ?? "").replace(/\s+/g, " ").trim());
}

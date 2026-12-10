/*
 * =====================================================================================================
 * manualSubmitService.ts : mengambil cover letter yang disetujui untuk panel "Kirim sendiri"
 * =====================================================================================================
 *
 * PERAN FILE
 * Panel kirim manual (AgentManualSubmit) perlu menampilkan surat lamaran yang sudah disetujui pengguna agar bisa disalin ke situs
 * lowongan. Fungsi di sini mengambil surat itu dari backend dan membersihkannya.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/AgentManualSubmit.tsx (panel kirim sendiri).
 *   - Memanggil: automationApi.getApproval (src/services/automationApi.ts, GET /api/approvals/:id) dan cleanCoverLetter
 *     (src/lib/manualSubmit.ts, mengembalikan teks bersih atau null).
 *   - Tes: tests/manualSubmit.test.ts.
 *
 * ANALOGI LARAVEL
 * Seperti method service `Approval::findForUser($id)->cover_letter` yang dibersihkan sebelum dipakai di view.
 *
 * DAFTAR ISI
 *   - loadApprovedCoverLetter : satu-satunya fungsi.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Mengapa fungsi ini melempar galat, bukan mengembalikan null?
 *   J: Beda arti: null = surat memang kosong, galat = persetujuan tidak bisa dibaca. Pemanggil yang memutuskan tampilan untuk tiap kasus.
 */

// Klien HTTP ke backend Fastify.
import { automationApi } from "@/services/automationApi";
// Pembersih surat: mengembalikan teks rapi atau null bila kosong/tidak valid.
import { cleanCoverLetter } from "@/lib/manualSubmit";

// Cast `as { cover_letter?: unknown } | null` = pemaksaan tipe: jawaban dianggap objek dengan properti cover_letter opsional bertipe unknown
// (belum dipercaya), atau null. `approval?.cover_letter` = optional chaining: aman bila approval null. cleanCoverLetter menyaring nilai unknown itu.
// Kalau diubah: melewatkan cleanCoverLetter membuat spasi/nilai tak valid ikut tampil di panel.
/**
 * Cover letter yang disetujui untuk satu persetujuan (GET /api/approvals/:id, milik pengguna sendiri), atau null
 * bila kosong. Melempar bila persetujuan tidak bisa dibaca; pemanggil memutuskan apa yang tampil.
 */
export async function loadApprovedCoverLetter(approvalId: string): Promise<string | null> {
  const approval = (await automationApi.getApproval(approvalId)) as { cover_letter?: unknown } | null; // ambil persetujuan dari backend (GET /api/approvals/:id); as = bentuk dilonggarkan karena hanya surat yang dibaca
  return cleanCoverLetter(approval?.cover_letter); // bersihkan surat (null bila kosong atau bukan teks)
}

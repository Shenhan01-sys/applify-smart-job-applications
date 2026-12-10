/**
 * ============================================================================
 * outcomeLocal.ts : memperbarui data penempatan kartu di layar SEGERA sesudah tindakan diterima backend
 * ============================================================================
 *
 * PERAN FILE
 * Sesudah pengguna menekan "Sudah terkirim" atau "Tutup" di kartu Persetujuan dan backend menerimanya, toast berkata
 * "Kartu ada di Riwayat". Tetapi penempatan kartu dihitung dari data log dan antrean yang dimuat terpisah dan lambat
 * (`EmailApplyData`), sehingga kartu sempat tetap berada di tab Menunggu. File ini berisi satu fungsi murni,
 * `applyOutcomeLocally`, yang menghasilkan salinan `EmailApplyData` yang SUDAH mencerminkan keputusan pengguna
 * (optimistic update: tampilan diperbarui dulu, lalu data asli dimuat ulang dari server untuk memastikan).
 *
 * POSISI DI ALUR APPLIFY
 * Pengguna klik tombol di src/components/OutcomeActions.tsx -> backend menerima (POST mark-sent atau close) ->
 * komponen memanggil `onChanged(change)` -> src/routes/approvals.tsx (`handleOutcomeChanged`) memanggil
 * `setEmailData((d) => applyOutcomeLocally(d, approvalId, change))` lalu `loadData({ quiet: true })` untuk memuat ulang dari
 * server. Tipe `EmailApplyData` didefinisikan di src/services/emailApplyService.ts; tipe `OutcomeChange` di
 * src/components/OutcomeActions.tsx. Tes: tests/outcomeLocal.test.ts.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip pola "optimistic UI" pada aplikasi Livewire/Inertia: tampilan diubah dulu tanpa menunggu respons penuh, lalu
 * disinkronkan dengan hasil query sebenarnya. Fungsi ini tidak menyentuh database (tidak ada INSERT/UPDATE di sini);
 * perubahan sesungguhnya sudah ditulis backend sebelum fungsi ini dipanggil.
 *
 * IMPOR (dijelaskan di sini supaya penanda STATUS di bawah tetap menempel tepat di atas impor pertama)
 * - `EmailApplyData` (type-only): bentuk data penempatan kartu di halaman Persetujuan (himpunan `used`, `manual`,
 *   peta `agent`, dan lain-lain) dari emailApplyService.ts.
 * - `OutcomeChange` (type-only): jenis perubahan yang dilaporkan komponen tombol ("confirm_sent", "close", "retry_fresh", ...).
 * Keduanya `import type`: hanya anotasi TypeScript, hilang saat dikompilasi sehingga tidak ada ketergantungan runtime.
 *
 * DAFTAR ISI
 * - applyOutcomeLocally : satu-satunya fungsi; menangani "confirm_sent" dan "close", selain itu mengembalikan data apa adanya.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apakah fungsi ini mengubah database?"
 *    Jawab: tidak. Ia hanya membuat salinan data di memori browser. Backend sudah menulis keputusan pengguna sebelum
 *    fungsi ini dipanggil, dan halaman tetap memuat ulang dari server sesudahnya.
 * 2. "Kenapa membuat Set baru (`new Set(data.used)`), bukan langsung `data.used.add(...)`?"
 *    Jawab: React mengenali perubahan state dari objek BARU. Mengubah objek lama di tempat (mutasi) tidak memicu
 *    render ulang dan bisa merusak state sebelumnya.
 * 3. "Kenapa `close` tidak melakukan apa-apa bila baris agen tidak ada?"
 *    Jawab: status Ditutup dibaca dari `claim_state` pada baris agen. Tanpa baris itu kartu tidak bisa ditandai, jadi
 *    keputusan diserahkan ke muat ulang dari server.
 */

// STATUS UAT-012: SELESAI | unit+integrasi LOLOS (tests/outcomeLocal.test.ts) | E2E LOLOS 2026-12-03 oleh Claude (kartu Supabase pindah ke Riwayat begitu server menjawab, bukti vault 51) | BEKU: jangan ubah
// UAT-012 (laporan Hans, 3 Des 2026): sesudah "Sudah terkirim" berhasil, toast berkata "Kartu ada di Riwayat" tetapi kartu
// tetap di tab Menunggu. Penempatan kartu dibaca dari data log/antrean (`EmailApplyData`) yang dimuat terpisah dan lambat;
// sampai muatan itu selesai, data lama tetap dipakai. Backend sudah menulis keputusan pengguna, jadi halaman boleh langsung
// mencerminkannya: data penempatan diperbarui di tempat, lalu tetap dimuat ulang dari server.
import type { EmailApplyData } from "@/services/emailApplyService";
import type { OutcomeChange } from "@/components/OutcomeActions"; // tipe jenis perubahan hasil (confirm_sent atau close)

/** Data penempatan sesudah tindakan kartu yang sudah diterima backend. Tindakan lain tidak mengubah apa pun. */
export function applyOutcomeLocally(data: EmailApplyData, approvalId: string, change: OutcomeChange): EmailApplyData {
  if (change === "confirm_sent") { // pengguna mengonfirmasi lamaran sudah dikirim sendiri:
    // Sama dengan hasil muat ulang: log success manual masuk `used` dan `manual`.
    const used = new Set(data.used);
    used.add(approvalId); // tandai persetujuan ini sudah dipakai
    const manual = new Set(data.manual); // salin himpunan lamaran manual
    manual.add(approvalId); // tandai persetujuan ini sebagai kirim manual
    const row = data.agent[approvalId]; // baris agen untuk persetujuan ini
    return { // kembalikan data baru
      ...data, // salin semua kolom lama
      used, // himpunan sudah dipakai
      manual, // himpunan kirim manual
      ...(row ? { agent: { ...data.agent, [approvalId]: { ...row, confirmed_by: "user" } } } : {}), // bila ada baris agen: tandai dikonfirmasi pengguna
    };
  }
  if (change === "close") { // pengguna menutup lamaran:
    const row = data.agent[approvalId]; // baris agen untuk persetujuan ini
    // Tanpa baris agen penempatan tidak bisa ditandai "Ditutup"; muat ulang dari server yang menentukannya.
    if (!row) return data;
    return { ...data, agent: { ...data.agent, [approvalId]: { ...row, claim_state: "closed" } } }; // tandai klaim ditutup
  }
  return data; // perubahan lain: data tidak berubah
}

// STATUS UAT-012: SELESAI | unit+integrasi LOLOS (tests/outcomeLocal.test.ts) | E2E LOLOS 2026-12-03 oleh Claude (kartu Supabase pindah ke Riwayat begitu server menjawab, bukti vault 51) | BEKU: jangan ubah
// UAT-012 (laporan Hans, 3 Des 2026): sesudah "Sudah terkirim" berhasil, toast berkata "Kartu ada di Riwayat" tetapi kartu
// tetap di tab Menunggu. Penempatan kartu dibaca dari data log/antrean (`EmailApplyData`) yang dimuat terpisah dan lambat;
// sampai muatan itu selesai, data lama tetap dipakai. Backend sudah menulis keputusan pengguna, jadi halaman boleh langsung
// mencerminkannya: data penempatan diperbarui di tempat, lalu tetap dimuat ulang dari server.
import type { EmailApplyData } from "@/services/emailApplyService";
import type { OutcomeChange } from "@/components/OutcomeActions";

/** Data penempatan sesudah tindakan kartu yang sudah diterima backend. Tindakan lain tidak mengubah apa pun. */
export function applyOutcomeLocally(data: EmailApplyData, approvalId: string, change: OutcomeChange): EmailApplyData {
  if (change === "confirm_sent") {
    // Sama dengan hasil muat ulang: log success manual masuk `used` dan `manual`.
    const used = new Set(data.used);
    used.add(approvalId);
    const manual = new Set(data.manual);
    manual.add(approvalId);
    const row = data.agent[approvalId];
    return {
      ...data,
      used,
      manual,
      ...(row ? { agent: { ...data.agent, [approvalId]: { ...row, confirmed_by: "user" } } } : {}),
    };
  }
  if (change === "close") {
    const row = data.agent[approvalId];
    // Tanpa baris agen penempatan tidak bisa ditandai "Ditutup"; muat ulang dari server yang menentukannya.
    if (!row) return data;
    return { ...data, agent: { ...data.agent, [approvalId]: { ...row, claim_state: "closed" } } };
  }
  return data;
}

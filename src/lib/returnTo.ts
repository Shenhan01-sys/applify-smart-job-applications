// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/returnTo.test.ts) | E2E BELUM
/**
 * Jalan kembali sesudah pengguna dikirim ke halaman lain untuk melengkapi sesuatu (REQ-051 Fase 1, 3 Des 2026).
 * Contoh: dari layar persetujuan ke Pengaturan Agen untuk mengisi Data Pribadi, lalu kembali ke Persetujuan.
 * Tujuan kembali hanya dari daftar tetap ini, tidak pernah alamat bebas dari URL (mencegah open redirect).
 */
export const RETURN_TARGETS = {
  persetujuan: { to: "/approvals", label: "Kembali ke Persetujuan" },
} as const;

export type ReturnKey = keyof typeof RETURN_TARGETS;

export interface ReturnSearch {
  dari?: ReturnKey;
}

/** Ambil `dari` dari query bila nilainya salah satu kunci RETURN_TARGETS; selain itu diabaikan. */
export function validateReturnSearch(search: Record<string, unknown>): ReturnSearch {
  const value = search.dari;
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(RETURN_TARGETS, value)
    ? { dari: value as ReturnKey }
    : {};
}

export function returnTarget(search: ReturnSearch | null | undefined): (typeof RETURN_TARGETS)[ReturnKey] | null {
  return search?.dari ? RETURN_TARGETS[search.dari] : null;
}

// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/reviewDeepLink.test.ts, e2e approvals-deeplink.spec) | E2E BELUM
/**
 * Tautan langsung ke layar pemeriksaan satu persetujuan: /approvals?periksa=<id> (REQ-051 Fase 1, 3 Des 2026).
 * Dipakai tombol "Periksa sekarang" di modal Lamar sesudah draf diajukan, supaya pengguna tidak perlu mencari
 * kartunya lagi. Hanya membuka layar periksa; menyetujui tetap klik terpisah di layar itu.
 */
export interface ReviewSearch {
  periksa?: string;
}

const ID = /^[A-Za-z0-9-]{1,64}$/;

export function validateReviewSearch(search: Record<string, unknown>): ReviewSearch {
  return typeof search.periksa === "string" && ID.test(search.periksa) ? { periksa: search.periksa } : {};
}

/** Persetujuan yang dibuka: hanya yang masih menunggu keputusan (status pending). Selain itu null. */
export function findReviewTarget<T extends { id: string; status?: string | null }>(pending: readonly T[], id: string | undefined): T | null {
  if (!id) return null;
  return pending.find((p) => p.id === id && p.status === "pending") ?? null;
}

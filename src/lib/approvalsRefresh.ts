import { AGENT_POLL_MS, CODE_POLL_MS } from "./securityCode.ts";

// STATUS UAT-024: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E BELUM
/**
 * Penyegaran halaman Persetujuan: aturan murni (tanpa React dan tanpa Supabase) supaya bisa dites dengan `node --test`.
 *
 * Latar belakang (UAT-024, laporan Hans 3 Desember, uji Dealls QA Intern): halaman hanya memuat daftar saat dibuka, dan hanya
 * memuat ulang status agen (bukan daftar persetujuannya) selama ada tugas agen atau email yang aktif. Akibatnya (a) kartu baru
 * dari "Ajukan ke Persetujuan" tidak muncul sampai halaman dimuat ulang, dan (b) kartu yang baru disetujui, yang belum punya baris
 * tugas, tidak pernah disegarkan karena tidak ada yang "aktif". Supabase Realtime tidak dipakai: tidak satu pun tabel ada di
 * publikasi `supabase_realtime` production (dicek 4 Desember 2026), jadi langganan akan diam tanpa pesan galat.
 *
 * Aturannya: daftar persetujuan dan status agen dibaca ulang bersama, dengan jeda 15 detik, atau 5 detik bila ada agen yang
 * menunggu kode keamanan, atau 5 detik selama jendela cepat (45 detik sejak halaman dibuka atau sejak pengguna menyetujui,
 * menjalankan ulang, atau memilih tindakan di kartu), supaya perubahan sesudah tindakan itu terlihat tanpa memuat ulang. Tab yang
 * tidak terlihat tidak memuat ulang, dan sekembalinya ke tab itu dibaca ulang segera. Hasil bacaan yang kalah cepat dari bacaan
 * yang lebih baru dibuang (penutur urutan), supaya data lama tidak menimpa kartu yang baru saja dipindah pengguna (UAT-012).
 */

/** Jendela cepat sesudah halaman dibuka atau sesudah tindakan pengguna, tempat perubahan paling mungkin terjadi. */
export const BURST_WINDOW_MS = 45_000;
/** Kembali ke tab atau jendela yang sudah segar kurang dari ini tidak memicu bacaan ulang. */
export const RETURN_REFRESH_MIN_GAP_MS = 3_000;

/** Jeda ke bacaan berikutnya: 5 detik saat menunggu kode atau di jendela cepat, selain itu 15 detik. */
export function nextRefreshDelayMs(input: { awaitingCode: boolean; burst: boolean }): number {
  return input.awaitingCode || input.burst ? CODE_POLL_MS : AGENT_POLL_MS;
}

/** Kembali ke tab: baca ulang bila bacaan terakhir sudah lewat RETURN_REFRESH_MIN_GAP_MS (atau belum pernah ada). */
export function shouldRefreshOnReturn(lastRefreshAt: number | null | undefined, now: number): boolean {
  if (typeof lastRefreshAt !== "number" || !Number.isFinite(lastRefreshAt)) return true;
  return now - lastRefreshAt >= RETURN_REFRESH_MIN_GAP_MS;
}

/**
 * Penutur urutan bacaan. Setiap bacaan memanggil `begin()` saat mulai; hasilnya hanya dipakai bila `isCurrent(token)` masih benar,
 * yaitu belum ada bacaan lain yang dimulai sesudahnya. Bacaan yang dimulai belakangan selalu dibaca sesudah penulisan yang
 * mendahuluinya, jadi tidak ada data lama yang menimpa data baru.
 */
export function createLoadSequencer(): { begin: () => number; isCurrent: (token: number) => boolean } {
  let latest = 0;
  return {
    begin: () => ++latest,
    isCurrent: (token: number) => token === latest,
  };
}

interface ListedApproval {
  id?: unknown;
  status?: unknown;
  expires_at?: unknown;
  reviewed_at?: unknown;
  cover_letter?: unknown;
  answers?: unknown;
  rejection_reason?: unknown;
}

/** Tanda daftar: berubah bila ada persetujuan baru, hilang, atau berubah statusnya, masa berlakunya, suratnya, atau jawabannya. */
export function approvalListSignature(list: readonly ListedApproval[] | null | undefined): string {
  if (!Array.isArray(list)) return "";
  return JSON.stringify(
    list.map((a) => [a?.id, a?.status, a?.expires_at, a?.reviewed_at, a?.cover_letter, a?.answers, a?.rejection_reason]),
  );
}

/** Daftar yang sama isinya: pakai yang lama supaya React tidak menggambar ulang kartu tanpa alasan. */
export function keepListIfSame<T extends ListedApproval>(previous: readonly T[], next: readonly T[]): readonly T[] {
  return approvalListSignature(previous) === approvalListSignature(next) ? previous : next;
}

/**
 * Persetujuan yang sudah disetujui tetapi status agennya belum terbaca karena bacaan pertama masih berjalan (BL-023). Kartu itu belum
 * boleh ditempatkan di tab mana pun: tebakan apa pun (Menunggu atau Riwayat, "Status belum terbaca", "Kedaluwarsa") berganti begitu
 * data tiba, dan kartu yang sebenarnya sudah selesai tampak sebentar sebagai kartu yang perlu tindakan. Persetujuan yang belum
 * disetujui tidak butuh status agen dan tampil seketika.
 */
export function heldApprovalIds(
  approvals: readonly { id?: unknown; status?: unknown }[],
  data: { agentLoading?: boolean; agent: Record<string, unknown> },
): Set<string> {
  const held = new Set<string>();
  if (data.agentLoading !== true) return held;
  for (const a of approvals) {
    if (typeof a?.id === "string" && a.status === "approved" && !data.agent[a.id]) held.add(a.id);
  }
  return held;
}

/** Teks penanda bacaan pertama. Dua bagian terpisah: "Memuat status..." berdiri sendiri (dipakai tes), jumlahnya di sampingnya. */
export const STATUS_LOADING_NOTE = "Memuat status...";
export const statusLoadingCountText = (n: number): string => `${n} lamaran yang sudah disetujui sedang diperiksa.`;

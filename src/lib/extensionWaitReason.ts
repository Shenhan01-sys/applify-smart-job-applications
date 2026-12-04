/**
 * Alasan tugas Ekstensi Browser (`extension_apply`) masih menunggu, dibaca dari baris `automation_queue`.
 * Murni, supaya bisa dites dengan `node --test`.
 *
 * Tabel antrean tidak punya kolom alasan, jadi ekstensi mengirim kode sebagai awalan stabil di `error_message`
 * saat melepas tugas (backend: `services/extension-wait-reason.ts`, parser yang sama; jaga keduanya tetap sama):
 *
 *   permission_required:<host> — Izin situs ATS belum diberikan di ekstensi.
 *
 * Baris lama (sebelum awalan ada) memakai pesan lama persis dan tetap terbaca sebagai `permission_required` tanpa host.
 */

/**
 * `token_expired` hanya ada di frontend (OTO-12): backend tidak mencatat 401 ekstensi, jadi frontend memakai waktu habis
 * token yang ia simpan sendiri saat token dibuat di Pengaturan. Backend tetap mengenal dua alasan lainnya.
 */
export type ExtensionWaitReason = "permission_required" | "no_extension_seen" | "token_expired";

export interface ExtensionWait {
  extension_wait_reason: ExtensionWaitReason | null;
  /** Host yang butuh izin; hanya terisi untuk `permission_required` yang membawa host. */
  extension_wait_host: string | null;
}

export interface ExtensionWaitRow {
  job_type?: string | null;
  status?: string | null;
  error_message?: string | null;
  scheduled_at?: string | null;
  /** automation_queue.created_at (kartu persetujuan menyebutnya queue_created_at). Dipakai bila scheduled_at kosong. */
  created_at?: string | null;
  queue_created_at?: string | null;
}

const PERMISSION_REQUIRED_CODE = "permission_required";
const LEGACY_PERMISSION_TEXT = "Izin situs ATS belum diberikan di ekstensi.";
const PREFIX = `${PERMISSION_REQUIRED_CODE}:`;
const HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/** Kunci penyimpanan browser untuk waktu habis token ekstensi terakhir yang dibuat di browser ini (ISO). */
export const EXTENSION_TOKEN_EXPIRY_KEY = "applify_ext_token_expires_at";

/** Simpan waktu habis token terbaru. Gagal menyimpan (mode privat, penyimpanan diblokir) diabaikan. */
export function rememberExtensionTokenExpiry(expiresAt: string | null | undefined): void {
  try {
    if (typeof localStorage === "undefined") return;
    const at = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
    if (Number.isFinite(at)) localStorage.setItem(EXTENSION_TOKEN_EXPIRY_KEY, new Date(at).toISOString());
    else localStorage.removeItem(EXTENSION_TOKEN_EXPIRY_KEY);
  } catch {
    // Penyimpanan tidak tersedia: alasan token habis tidak muncul, petunjuk lima menit tetap jalan.
  }
}

/** Waktu habis token tersimpan (ms), atau null bila tidak ada, rusak, atau penyimpanan tidak tersedia. */
export function readStoredExtensionTokenExpiry(): number | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(EXTENSION_TOKEN_EXPIRY_KEY);
    const at = raw ? Date.parse(raw) : NaN;
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

/**
 * UAT-048 (3 Des 2026): metadata sambungan jembatan di browser ini: akun yang terakhir dijawab ack oleh ekstensi dan kapan.
 * Hanya metadata (id akun, waktu ISO), tidak pernah token. Dipakai untuk pembaruan senyap dan untuk memberi ekstensi
 * waktu mengambil tugas sesudah disambungkan ulang. Dihapus saat keluar akun (`signOutCleanup.ts`, awalan `applify_ext_`).
 */
export const EXTENSION_LINK_KEY = "applify_ext_link";

export interface ExtensionLinkMeta {
  userId: string;
  ackedAt: string;
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Catat bahwa ekstensi baru saja menjawab ack untuk akun ini. Gagal menyimpan diabaikan. */
export function rememberExtensionLink(userId: string, now: number = Date.now()): void {
  try {
    if (!userId) return;
    browserStorage()?.setItem(EXTENSION_LINK_KEY, JSON.stringify({ userId, ackedAt: new Date(now).toISOString() } satisfies ExtensionLinkMeta));
  } catch {
    // Penyimpanan tidak tersedia: pembaruan senyap tidak jalan, tombol Hubungkan tetap bekerja.
  }
}

/** Metadata sambungan tersimpan, atau null bila tidak ada, rusak, atau penyimpanan tidak tersedia. */
export function readExtensionLink(): ExtensionLinkMeta | null {
  try {
    const raw = browserStorage()?.getItem(EXTENSION_LINK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExtensionLinkMeta> | null;
    if (!parsed || typeof parsed.userId !== "string" || !parsed.userId || typeof parsed.ackedAt !== "string" || !Number.isFinite(Date.parse(parsed.ackedAt))) return null;
    return { userId: parsed.userId, ackedAt: parsed.ackedAt };
  } catch {
    return null;
  }
}

export function clearExtensionLink(): void {
  try {
    browserStorage()?.removeItem(EXTENSION_LINK_KEY);
  } catch {
    // diabaikan
  }
}

/** Waktu ack terakhir (ms) untuk akun tertentu, atau null. Akun lain di browser yang sama tidak dihitung. */
export function readExtensionAckAt(userId?: string | null): number | null {
  const link = readExtensionLink();
  if (!link || (userId && link.userId !== userId)) return null;
  return Date.parse(link.ackedAt);
}

// STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionWaitReason.test.ts) | E2E BELUM
/**
 * Tugas pending yang jatuh temponya terlewat sejauh ini belum disentuh ekstensi mana pun. Dulu 5 menit; insiden
 * 3 Des 2026 (Lever Insider One): tugas diam 10 menit sementara responden awam tidak tahu apa yang salah. Sekarang
 * satu menit, sama dengan periode poll ekstensi: ekstensi yang hidup dan tersambung mengambil tugas dalam satu putaran,
 * dan tombol Hubungkan ulang juga memicu poll langsung. Ambang backend `services/extension-wait-reason.ts` disamakan ke 60 detik (REQ-056, 5 Des 2026); jaga keduanya tetap sama.
 */
export const NO_EXTENSION_SEEN_AFTER_MS = 60 * 1000;

function cleanHost(raw: string): string | null {
  const host = raw.trim().toLowerCase();
  return host.length <= 253 && HOST_RE.test(host) ? host : null;
}

/** `{ host }` bila `error_message` membawa alasan izin (host null untuk baris lama atau host rusak), selain itu null. */
export function parsePermissionRequired(errorMessage: unknown): { host: string | null } | null {
  if (typeof errorMessage !== "string") return null;
  const text = errorMessage.replace(/[\r\n\t]+/g, " ").trim();
  if (!text) return null;
  if (text === LEGACY_PERMISSION_TEXT || text === PERMISSION_REQUIRED_CODE) return { host: null };
  if (!text.startsWith(PREFIX)) return null;
  return { host: cleanHost(text.slice(PREFIX.length).split(/\s/, 1)[0] ?? "") };
}

/**
 * Alasan satu baris antrean menunggu.
 *  - `token_expired`: pending dan token ekstensi terakhir yang dibuat di browser ini sudah habis. Ekstensi dengan token
 *    habis berhenti mengambil tugas tanpa memberi tahu server, jadi alasan ini menang atas yang lain.
 *  - `no_extension_seen`: pending dan jatuh temponya terlewat >= 1 menit (sejak ack terakhir bila lebih baru), jadi
 *    belum ada ekstensi aktif yang mengambilnya. Menang atas pesan izin yang sudah basi.
 *  - `permission_required`: pending dan pelepasan terakhir membawa kode izin.
 * Selain itu kosong: teks menunggu biasa tetap dipakai.
 */
export function describeExtensionWait(
  row: ExtensionWaitRow | null | undefined,
  now: number = Date.now(),
  tokenExpiresAtMs: number | null = readStoredExtensionTokenExpiry(),
  lastAckAtMs: number | null = readExtensionAckAt(),
): ExtensionWait {
  const none: ExtensionWait = { extension_wait_reason: null, extension_wait_host: null };
  if (!row || row.job_type !== "extension_apply" || row.status !== "pending") return none;
  if (tokenExpiresAtMs !== null && Number.isFinite(tokenExpiresAtMs) && tokenExpiresAtMs <= now) {
    return { extension_wait_reason: "token_expired", extension_wait_host: null };
  }
  // Patokan waktu: jatuh tempo tugas (scheduled_at; bila kosong awal tugas), dan paling awal saat ekstensi terakhir
  // dijawab ack: sesudah disambungkan ulang, ekstensi diberi satu menit penuh untuk mengambil tugas.
  const dueRaw = typeof row.scheduled_at === "string" ? row.scheduled_at : typeof row.created_at === "string" ? row.created_at : row.queue_created_at;
  const due = typeof dueRaw === "string" ? Date.parse(dueRaw) : NaN;
  const since = Number.isFinite(due) ? Math.max(due, lastAckAtMs !== null && Number.isFinite(lastAckAtMs) ? lastAckAtMs : -Infinity) : NaN;
  if (Number.isFinite(since) && now - since >= NO_EXTENSION_SEEN_AFTER_MS) {
    return { extension_wait_reason: "no_extension_seen", extension_wait_host: null };
  }
  const permission = parsePermissionRequired(row.error_message);
  if (permission) return { extension_wait_reason: "permission_required", extension_wait_host: permission.host };
  return none;
}

/** Petunjuk untuk pengguna awam saat ekstensi menunggu izin situs. Tanpa istilah teknis. */
export function permissionRequiredHint(host: string | null): string {
  return host
    ? `Ekstensi perlu izin untuk membuka ${host}. Buka panel ekstensi Applify lalu klik Izinkan ${host}.`
    : "Ekstensi perlu izin untuk membuka situs lowongan ini. Buka panel ekstensi Applify lalu klik tombol Izinkan.";
}

export const NO_EXTENSION_SEEN_HINT =
  "Ekstensi Applify belum mengambil tugas ini, kemungkinan belum tersambung atau Chrome/Edge belum berjalan. Tekan Hubungkan ulang ekstensi di halaman Persetujuan. Bila tetap menunggu, pastikan ekstensi terpasang dan saklar Isi otomatis di latar di panel ekstensi menyala.";

export const TOKEN_EXPIRED_HINT =
  "Sambungan ekstensi Applify sudah habis masa berlakunya, jadi ekstensi berhenti mengambil tugas. Tekan Hubungkan ulang ekstensi di halaman Persetujuan untuk menyambungkannya lagi, tanpa salin tempel. Tugas ini tetap di antrean dan dikerjakan sesudah tersambung.";

/** Alasan menunggu yang diselesaikan dengan menyambungkan ulang ekstensi (tombol Hubungkan ulang ekstensi di kartu). */
export const reconnectFixesWait = (reason: ExtensionWaitReason | null | undefined): boolean =>
  reason === "token_expired" || reason === "no_extension_seen";

/** Petunjuk untuk satu alasan, atau null bila tidak ada alasan khusus. */
export function extensionWaitHint(wait: ExtensionWait): string | null {
  if (wait.extension_wait_reason === "permission_required") return permissionRequiredHint(wait.extension_wait_host);
  if (wait.extension_wait_reason === "no_extension_seen") return NO_EXTENSION_SEEN_HINT;
  if (wait.extension_wait_reason === "token_expired") return TOKEN_EXPIRED_HINT;
  return null;
}

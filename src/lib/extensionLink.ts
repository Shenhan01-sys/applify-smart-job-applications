// STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionLink.test.ts) | E2E BELUM
/**
 * Sambungan otomatis halaman Applify -> Ekstensi Browser (UAT-048). Murni dan tanpa React, supaya bisa dites dengan
 * `node --test`.
 *
 * Latar: sambungan dulu butuh Pengaturan -> salin token -> buka panel ekstensi -> tempel, dan token habis tiap 8 jam.
 * Insiden 3 Des 2026: tugas `extension_apply` (Lever Insider One) diam `pending` sekitar 10 menit sesudah token habis.
 * Responden UAT adalah fresh graduate tanpa peneliti di samping, jadi sambungan harus jalan tanpa menyentuh token.
 *
 * Protokol (sisi ekstensi: `extension/src/lib/webBridge.ts` dan `extension/src/content/webBridge.ts`, jaga tetap sama):
 *   halaman -> `window.postMessage({ type: "applify:ext-token", token, nonce }, location.origin)`
 *   ekstensi -> `window.postMessage({ type: "applify:ext-ack", nonce, ok, error? }, location.origin)`; ack tanpa token.
 *   halaman -> `{ type: "applify:ext-ping", nonce }`, ekstensi -> `{ type: "applify:ext-hello", nonce, connected }`.
 *
 * Keamanan: token hanya dikirim ke origin halaman sendiri (bukan `*`), tidak dicatat ke konsol, tidak masuk URL, dan
 * tidak masuk localStorage. Yang disimpan hanya metadata (waktu habis token dan waktu ack), lihat `extensionWaitReason.ts`.
 * Jawaban hanya dipercaya bila `event.source` adalah jendela ini, `event.origin` sama dengan origin halaman, dan nonce cocok.
 */
import { rememberExtensionLink, rememberExtensionTokenExpiry, readExtensionLink, readStoredExtensionTokenExpiry } from "./extensionWaitReason.ts";

export const EXT_BRIDGE_TOKEN = "applify:ext-token";
export const EXT_BRIDGE_PING = "applify:ext-ping";
export const EXT_BRIDGE_ACK = "applify:ext-ack";
export const EXT_BRIDGE_HELLO = "applify:ext-hello";

/** Tunggu ack selama ini sebelum dianggap ekstensi tidak terpasang (kembali ke salin tempel). */
export const EXT_ACK_TIMEOUT_MS = 3000;
/** Ping (tanpa token) lebih singkat: ekstensi yang ada menjawab dalam beberapa milidetik. */
export const EXT_PING_TIMEOUT_MS = 1200;
/** Pembaruan senyap dimulai bila token tinggal selama ini atau kurang. */
export const EXT_RENEW_BEFORE_MS = 60 * 60 * 1000;
/** Jeda minimum antar percobaan pembaruan senyap yang gagal atau tidak dijawab. */
export const EXT_RENEW_RETRY_MS = 5 * 60 * 1000;

export type ExtensionLinkError = "invalid_token" | "untrusted_sender" | "extension_unavailable" | "save_failed";
const ERROR_CODES: readonly string[] = ["invalid_token", "untrusted_sender", "extension_unavailable", "save_failed"];

export type PushResult =
  | { status: "connected"; version: string | null }
  | { status: "rejected"; error: ExtensionLinkError }
  | { status: "no_extension" };

export interface BridgeMessageEventLike {
  source: unknown;
  origin: string;
  data: unknown;
}

/** Bagian `window` yang dipakai jembatan; tes memakai tiruan. */
export interface BridgeHost {
  location: { origin: string };
  addEventListener(type: "message", listener: (event: BridgeMessageEventLike) => void): void;
  removeEventListener(type: "message", listener: (event: BridgeMessageEventLike) => void): void;
  postMessage(message: unknown, targetOrigin: string): void;
}

export interface BridgeOptions {
  timeoutMs?: number;
  /** Hanya untuk tes. */
  nonce?: string;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

function makeNonce(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return `n-${c.randomUUID()}`;
  return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function currentHost(): BridgeHost | null {
  return typeof window === "undefined" ? null : (window as unknown as BridgeHost);
}

/** Satu pertukaran pesan: kirim `message`, tunggu balasan bertipe `replyType` dengan nonce yang sama, atau habis waktu. */
function exchange<T>(
  host: BridgeHost,
  message: Record<string, unknown>,
  replyType: string,
  nonce: string,
  timeoutMs: number,
  onReply: (data: Record<string, unknown>) => T,
  onTimeout: () => T,
  opts: BridgeOptions,
): Promise<T> {
  return new Promise<T>((resolve) => {
    const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    let done = false;
    let timer: unknown;
    const finish = (value: T) => {
      if (done) return;
      done = true;
      host.removeEventListener("message", listener);
      clearTimer(timer);
      resolve(value);
    };
    const listener = (event: BridgeMessageEventLike) => {
      if (event.source !== host || event.origin !== host.location.origin) return;
      const data = event.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) return;
      const d = data as Record<string, unknown>;
      if (d.type !== replyType || d.nonce !== nonce) return;
      finish(onReply(d));
    };
    host.addEventListener("message", listener);
    timer = setTimer(() => finish(onTimeout()), timeoutMs);
    try {
      host.postMessage(message, host.location.origin);
    } catch {
      finish(onTimeout());
    }
  });
}

/**
 * Titipkan token ke ekstensi lewat jembatan dan tunggu ack. `no_extension` bila tidak ada jawaban dalam ~3 detik
 * (ekstensi tidak terpasang, versi lama tanpa jembatan, atau halaman dibuka sebelum ekstensi dimuat ulang).
 */
export function pushTokenToExtension(token: string, host: BridgeHost | null = currentHost(), opts: BridgeOptions = {}): Promise<PushResult> {
  if (!host || typeof token !== "string" || token === "") return Promise.resolve({ status: "no_extension" });
  const nonce = opts.nonce ?? makeNonce();
  return exchange<PushResult>(
    host,
    { type: EXT_BRIDGE_TOKEN, token, nonce },
    EXT_BRIDGE_ACK,
    nonce,
    opts.timeoutMs ?? EXT_ACK_TIMEOUT_MS,
    (d) =>
      d.ok === true
        ? { status: "connected", version: typeof d.version === "string" ? d.version : null }
        : { status: "rejected", error: typeof d.error === "string" && ERROR_CODES.includes(d.error) ? (d.error as ExtensionLinkError) : "save_failed" },
    () => ({ status: "no_extension" }),
    opts,
  );
}

export interface PingResult {
  present: boolean;
  /** Ekstensi sudah punya token tersimpan (belum tentu masih berlaku). Hanya ada bila `present`. */
  connected: boolean;
  version: string | null;
}

/** Tanya apakah ekstensi ada, tanpa mengirim token. */
export function pingExtension(host: BridgeHost | null = currentHost(), opts: BridgeOptions = {}): Promise<PingResult> {
  const absent: PingResult = { present: false, connected: false, version: null };
  if (!host) return Promise.resolve(absent);
  const nonce = opts.nonce ?? makeNonce();
  return exchange<PingResult>(
    host,
    { type: EXT_BRIDGE_PING, nonce },
    EXT_BRIDGE_HELLO,
    nonce,
    opts.timeoutMs ?? EXT_PING_TIMEOUT_MS,
    (d) => ({ present: true, connected: d.connected === true, version: typeof d.version === "string" ? d.version : null }),
    () => absent,
    opts,
  );
}

export interface MintedToken {
  token: string;
  expiresAt: string;
  scope?: string;
}

export interface ConnectDeps {
  mint(): Promise<MintedToken>;
  push(token: string): Promise<PushResult>;
  /** Simpan waktu habis token (metadata, bukan token). */
  rememberExpiry(expiresAt: string): void;
  /** Catat ack ekstensi untuk akun ini (metadata). */
  rememberAck(userId: string): void;
  userId: string;
}

export type ConnectOutcome =
  | { status: "connected"; expiresAt: string }
  /** Ekstensi tidak menjawab atau menolak: pemanggil menampilkan token untuk salin tempel (hanya di memori komponen). */
  | { status: "manual"; reason: "no_extension" | "rejected"; error?: ExtensionLinkError; token: string; expiresAt: string }
  | { status: "mint_failed"; error: unknown };

let inFlight: Promise<ConnectOutcome> | null = null;

/**
 * Buat token baru lalu titipkan ke ekstensi. Satu proses sekaligus: panggilan kedua saat yang pertama berjalan
 * mendapat hasil yang sama (tombol ditekan dua kali, atau kartu dan pembaruan senyap bersamaan).
 */
export function connectExtension(deps: ConnectDeps): Promise<ConnectOutcome> {
  if (inFlight) return inFlight;
  const run = (async (): Promise<ConnectOutcome> => {
    let minted: MintedToken;
    try {
      minted = await deps.mint();
    } catch (error) {
      return { status: "mint_failed", error };
    }
    // Waktu habis dicatat segera: kartu persetujuan memakainya untuk alasan token habis, apa pun hasil pushnya.
    deps.rememberExpiry(minted.expiresAt);
    const pushed = await deps.push(minted.token);
    if (pushed.status === "connected") {
      deps.rememberAck(deps.userId);
      return { status: "connected", expiresAt: minted.expiresAt };
    }
    return {
      status: "manual",
      reason: pushed.status === "rejected" ? "rejected" : "no_extension",
      ...(pushed.status === "rejected" ? { error: pushed.error } : {}),
      token: minted.token,
      expiresAt: minted.expiresAt,
    };
  })();
  inFlight = run;
  const clear = () => {
    if (inFlight === run) inFlight = null;
  };
  run.then(clear, clear);
  return run;
}

/** Hanya untuk tes: lepaskan penjaga satu-proses. */
export function resetExtensionLinkState(): void {
  inFlight = null;
  lastRenewAttemptAt = null;
}

export interface RenewInput {
  userId: string;
  now: number;
  /** Akun yang terakhir dijawab ack di browser ini. null = belum pernah tersambung lewat jembatan. */
  linkUserId: string | null;
  /** Waktu habis token terakhir yang dibuat di browser ini (ms), atau null bila tidak diketahui. */
  tokenExpiresAtMs: number | null;
  lastAttemptAt: number | null;
}

/**
 * Perlu memperbarui token tanpa pengguna menekan apa pun? Hanya bila akun ini sudah pernah dijawab ack oleh ekstensi
 * (pengguna pernah menyambungkan dan ekstensinya ada), token sudah habis atau tinggal <= 60 menit (waktu habis tidak
 * diketahui dianggap perlu), dan percobaan sebelumnya tidak baru saja gagal.
 */
export function shouldRenewExtensionToken(input: RenewInput): boolean {
  if (!input.userId || input.linkUserId !== input.userId) return false;
  if (input.lastAttemptAt !== null && input.now - input.lastAttemptAt < EXT_RENEW_RETRY_MS) return false;
  if (input.tokenExpiresAtMs === null || !Number.isFinite(input.tokenExpiresAtMs)) return true;
  return input.tokenExpiresAtMs - input.now <= EXT_RENEW_BEFORE_MS;
}

export interface RenewDeps extends ConnectDeps {
  ping(): Promise<PingResult>;
  now(): number;
  readLinkUserId(): string | null;
  readTokenExpiresAtMs(): number | null;
}

export type RenewOutcome = "skipped" | "no_extension" | "renewed" | "manual_needed" | "mint_failed";

let lastRenewAttemptAt: number | null = null;

/**
 * Pembaruan senyap: bila perlu, tanya dulu apakah ekstensi ada (tanpa membuat token), baru buat token dan titipkan.
 * Ekstensi yang tidak ada tidak membuat token terbuang tiap lima menit.
 */
export async function renewExtensionIfNeeded(deps: RenewDeps): Promise<RenewOutcome> {
  const now = deps.now();
  const needed = shouldRenewExtensionToken({
    userId: deps.userId,
    now,
    linkUserId: deps.readLinkUserId(),
    tokenExpiresAtMs: deps.readTokenExpiresAtMs(),
    lastAttemptAt: lastRenewAttemptAt,
  });
  if (!needed) return "skipped";
  lastRenewAttemptAt = now;
  const ping = await deps.ping();
  if (!ping.present) return "no_extension";
  const outcome = await connectExtension(deps);
  if (outcome.status === "connected") {
    lastRenewAttemptAt = null;
    return "renewed";
  }
  return outcome.status === "mint_failed" ? "mint_failed" : "manual_needed";
}

/** Dependensi nyata untuk komponen: `window`, localStorage, dan pembuat token dari API. */
export function browserLinkDeps(
  userId: string,
  mint: () => Promise<MintedToken>,
): RenewDeps {
  return {
    userId,
    mint,
    push: (token) => pushTokenToExtension(token),
    ping: () => pingExtension(),
    rememberExpiry: (expiresAt) => rememberExtensionTokenExpiry(expiresAt),
    rememberAck: (id) => rememberExtensionLink(id),
    now: () => Date.now(),
    readLinkUserId: () => readExtensionLink()?.userId ?? null,
    readTokenExpiresAtMs: () => readStoredExtensionTokenExpiry(),
  };
}

/** Teks untuk pengguna awam. Tanpa istilah teknis. */
export const EXTENSION_CONNECTED_TEXT = "Ekstensi tersambung.";
export const EXTENSION_AUTO_RENEW_NOTE = "Sambungan diperbarui otomatis selama Applify terbuka di browser ini.";
export const EXTENSION_NOT_REACHED_TEXT =
  "Ekstensi Applify tidak menjawab. Pastikan ekstensinya sudah terpasang dan dinyalakan di Chrome atau Edge ini, lalu muat ulang halaman ini dan coba lagi. Atau sambungkan sendiri dengan token di bawah.";
export const EXTENSION_REJECTED_TEXT =
  "Ekstensi menolak token ini. Muat ulang halaman ini lalu coba lagi. Bila tetap gagal, pasang versi ekstensi terbaru atau sambungkan sendiri dengan token di bawah.";
export const EXTENSION_RECONNECT_LABEL = "Hubungkan ulang ekstensi";
export const EXTENSION_RECONNECTING_LABEL = "Menyambungkan...";
export const EXTENSION_RECONNECTED_TEXT =
  "Ekstensi tersambung kembali. Ekstensi mengambil tugas ini sebentar lagi; kamu tidak perlu menyalin token.";
export const EXTENSION_RECONNECT_FAILED_TEXT =
  "Ekstensi Applify tidak menjawab. Pastikan ekstensinya terpasang dan dinyalakan di Chrome atau Edge ini, lalu muat ulang halaman ini dan coba lagi. Bila tetap gagal, sambungkan sendiri dari Pengaturan.";
export const EXTENSION_RECONNECT_MINT_FAILED_TEXT =
  "Sambungan belum bisa dibuat. Periksa koneksi internetmu lalu tekan Hubungkan ulang ekstensi lagi.";
export const EXTENSION_OPEN_SETTINGS_LABEL = "Buka Pengaturan";

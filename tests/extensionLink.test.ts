import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXT_ACK_TIMEOUT_MS,
  EXT_BRIDGE_ACK,
  EXT_BRIDGE_HELLO,
  EXT_BRIDGE_PING,
  EXT_BRIDGE_TOKEN,
  EXT_RENEW_BEFORE_MS,
  EXT_RENEW_RETRY_MS,
  EXTENSION_NOT_REACHED_TEXT,
  EXTENSION_RECONNECT_FAILED_TEXT,
  connectExtension,
  pingExtension,
  pushTokenToExtension,
  renewExtensionIfNeeded,
  resetExtensionLinkState,
  shouldRenewExtensionToken,
  type BridgeHost,
  type BridgeMessageEventLike,
  type ConnectDeps,
  type PingResult,
  type PushResult,
  type RenewDeps,
} from "../src/lib/extensionLink.ts";
import { EXTENSION_INSTALL_STEPS, EXTENSION_TOKEN_TTL_SECONDS } from "../src/lib/extensionConnect.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const ORIGIN = "https://applify-smart-job-applications.vercel.app";
const NOW = Date.parse("2026-12-03T10:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const USER = "0b9d1c7e-33aa-4f29-8d55-2a6c9e4b7f10";
// Bentuk token asli dari POST /api/extension/token (ext_tok_v1.<payload>.<signature>).
const TOKEN = "ext_tok_v1.eyJ1IjoiMGI5ZDFjN2UiLCJ2IjoyfQ.k3jHq9Wl0Xc2VnB8mYtRzA5dUe";
const NONCE = "n-test-0001-abcd";

class FakeHost implements BridgeHost {
  location = { origin: ORIGIN };
  listeners: ((e: BridgeMessageEventLike) => void)[] = [];
  posted: { message: any; targetOrigin: string }[] = [];
  /** Dipanggil saat halaman memposting pesan: tiruan ekstensi menjawab di sini. */
  onPost: ((message: any) => void) | null = null;
  addEventListener(_t: "message", fn: (e: BridgeMessageEventLike) => void) {
    this.listeners.push(fn);
  }
  removeEventListener(_t: "message", fn: (e: BridgeMessageEventLike) => void) {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }
  postMessage(message: unknown, targetOrigin: string) {
    this.posted.push({ message, targetOrigin });
    this.onPost?.(message);
  }
  emit(over: Partial<BridgeMessageEventLike> & { data: unknown }) {
    const event: BridgeMessageEventLike = { source: this, origin: ORIGIN, ...over };
    for (const l of [...this.listeners]) l(event);
  }
}

function fakeTimer() {
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  return {
    timers,
    setTimer: (fn: () => void, ms: number) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (h: unknown) => {
      (h as { cleared: boolean }).cleared = true;
    },
    fire: () => timers.filter((t) => !t.cleared).forEach((t) => t.fn()),
  };
}

test("pushTokenToExtension: token hanya diposting ke origin halaman sendiri, ack ok berarti tersambung, pendengar dilepas", async () => {
  const host = new FakeHost();
  host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: m.nonce, ok: true, version: "0.1.36" } });
  const res = await pushTokenToExtension(TOKEN, host, { nonce: NONCE });
  assert.deepEqual(res, { status: "connected", version: "0.1.36" });
  assert.deepEqual(host.posted, [{ message: { type: EXT_BRIDGE_TOKEN, token: TOKEN, nonce: NONCE }, targetOrigin: ORIGIN }]);
  assert.notEqual(host.posted[0].targetOrigin, "*");
  assert.equal(host.listeners.length, 0, "pendengar dilepas");
});

test("pushTokenToExtension: ack gagal membawa kode pendek yang dikenal; kode asing menjadi save_failed", async () => {
  for (const [sent, expected] of [
    ["invalid_token", "invalid_token"],
    ["extension_unavailable", "extension_unavailable"],
    ["Format token tidak valid ext_tok_v1.abc", "save_failed"],
    [undefined, "save_failed"],
  ] as const) {
    const host = new FakeHost();
    host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: m.nonce, ok: false, error: sent } });
    assert.deepEqual(await pushTokenToExtension(TOKEN, host, { nonce: NONCE }), { status: "rejected", error: expected });
  }
});

test("pushTokenToExtension: tanpa jawaban dalam ~3 detik berarti ekstensi tidak ada (kembali ke salin tempel)", async () => {
  assert.equal(EXT_ACK_TIMEOUT_MS, 3000);
  const host = new FakeHost();
  const timer = fakeTimer();
  const pending = pushTokenToExtension(TOKEN, host, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer });
  assert.equal(timer.timers[0].ms, 3000);
  timer.fire();
  assert.deepEqual(await pending, { status: "no_extension" });
  assert.equal(host.listeners.length, 0);
});

test("pushTokenToExtension: ack dari sumber lain, origin lain, nonce lain, atau tipe lain diabaikan", async () => {
  const host = new FakeHost();
  const timer = fakeTimer();
  const pending = pushTokenToExtension(TOKEN, host, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer });
  host.emit({ source: {}, data: { type: EXT_BRIDGE_ACK, nonce: NONCE, ok: true } });
  host.emit({ origin: "https://evil.example", data: { type: EXT_BRIDGE_ACK, nonce: NONCE, ok: true } });
  host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: "n-lain-0000-0000", ok: true } });
  host.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: NONCE, ok: true } });
  host.emit({ data: { type: EXT_BRIDGE_TOKEN, token: TOKEN, nonce: NONCE } });
  host.emit({ data: null });
  host.emit({ data: [EXT_BRIDGE_ACK] });
  assert.equal(host.listeners.length, 1, "belum selesai");
  timer.fire();
  assert.deepEqual(await pending, { status: "no_extension" });
});

test("pushTokenToExtension: tanpa window atau token kosong langsung no_extension tanpa memposting apa pun", async () => {
  assert.deepEqual(await pushTokenToExtension(TOKEN, null), { status: "no_extension" });
  const host = new FakeHost();
  assert.deepEqual(await pushTokenToExtension("", host), { status: "no_extension" });
  assert.deepEqual(host.posted, []);
});

test("pingExtension: hello membawa status sambungan; tanpa jawaban berarti ekstensi tidak ada; ping tidak membawa token", async () => {
  const host = new FakeHost();
  host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: m.nonce, version: "0.1.36", connected: true } });
  assert.deepEqual(await pingExtension(host, { nonce: NONCE }), { present: true, connected: true, version: "0.1.36" });
  assert.deepEqual(host.posted[0], { message: { type: EXT_BRIDGE_PING, nonce: NONCE }, targetOrigin: ORIGIN });
  assert.doesNotMatch(JSON.stringify(host.posted), /ext_tok_v1/);

  const bare = new FakeHost();
  bare.onPost = (m) => bare.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: m.nonce } });
  assert.deepEqual(await pingExtension(bare, { nonce: NONCE }), { present: true, connected: false, version: null });

  const silent = new FakeHost();
  const timer = fakeTimer();
  const p = pingExtension(silent, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer });
  timer.fire();
  assert.deepEqual(await p, { present: false, connected: false, version: null });
  assert.deepEqual(await pingExtension(null), { present: false, connected: false, version: null });
});

// ---------- connectExtension ----------

function connectDeps(push: PushResult, over: Partial<ConnectDeps> = {}) {
  const log: string[] = [];
  const deps: ConnectDeps = {
    userId: USER,
    mint: async () => {
      log.push("mint");
      return { token: TOKEN, expiresAt: iso(NOW + EXTENSION_TOKEN_TTL_SECONDS * 1000), scope: "extension:apply" };
    },
    push: async (token) => {
      log.push(`push:${token === TOKEN ? "token" : "lain"}`);
      return push;
    },
    rememberExpiry: (e) => log.push(`expiry:${e}`),
    rememberAck: (u) => log.push(`ack:${u}`),
    ...over,
  };
  return { deps, log };
}

test("connectExtension: ack ok mencatat waktu habis dan ack akun, dan tidak mengembalikan token", async () => {
  resetExtensionLinkState();
  const { deps, log } = connectDeps({ status: "connected", version: "0.1.36" });
  const out = await connectExtension(deps);
  assert.deepEqual(out, { status: "connected", expiresAt: iso(NOW + 8 * 3600_000) });
  assert.deepEqual(log, ["mint", `expiry:${iso(NOW + 8 * 3600_000)}`, "push:token", `ack:${USER}`]);
  assert.doesNotMatch(JSON.stringify(out), /ext_tok_v1/);
});

test("connectExtension: ekstensi tidak menjawab atau menolak mengembalikan token hanya untuk jalur salin tempel, tanpa mencatat ack", async () => {
  resetExtensionLinkState();
  const none = connectDeps({ status: "no_extension" });
  assert.deepEqual(await connectExtension(none.deps), { status: "manual", reason: "no_extension", token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) });
  assert.ok(!none.log.some((l) => l.startsWith("ack:")), "tanpa ack tidak ada catatan sambungan");
  assert.ok(none.log.some((l) => l.startsWith("expiry:")), "waktu habis tetap dicatat");

  const rejected = connectDeps({ status: "rejected", error: "invalid_token" });
  assert.deepEqual(await connectExtension(rejected.deps), { status: "manual", reason: "rejected", error: "invalid_token", token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) });
});

test("connectExtension: token gagal dibuat mengembalikan mint_failed tanpa menyentuh ekstensi atau penyimpanan", async () => {
  resetExtensionLinkState();
  const { deps, log } = connectDeps({ status: "connected", version: null }, { mint: async () => { throw new Error("HTTP 401"); } });
  const out = await connectExtension(deps);
  assert.equal(out.status, "mint_failed");
  assert.deepEqual(log, []);
});

test("connectExtension: satu proses sekaligus; panggilan kedua saat berjalan mendapat hasil yang sama dan token hanya dibuat sekali", async () => {
  resetExtensionLinkState();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  let minted = 0;
  const { deps } = connectDeps({ status: "connected", version: null }, {
    mint: async () => {
      minted++;
      await gate;
      return { token: TOKEN, expiresAt: iso(NOW + 1000) };
    },
  });
  const a = connectExtension(deps);
  const b = connectExtension(deps);
  release();
  assert.deepEqual(await a, await b);
  assert.equal(minted, 1);
  // Sesudah selesai, panggilan baru membuat token baru.
  await connectExtension(deps);
  assert.equal(minted, 2);
});

// ---------- pembaruan senyap ----------

test("shouldRenewExtensionToken: hanya akun yang pernah dijawab ack, token <= 60 menit atau habis atau tak diketahui, dan tidak baru gagal", () => {
  const base = { userId: USER, now: NOW, linkUserId: USER, tokenExpiresAtMs: NOW + 8 * 3600_000, lastAttemptAt: null as number | null };
  assert.equal(shouldRenewExtensionToken(base), false, "token masih 8 jam");
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + EXT_RENEW_BEFORE_MS + 1 }), false);
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + EXT_RENEW_BEFORE_MS }), true, "tepat 60 menit");
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + 5 * 60_000 }), true);
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1 }), true, "sudah habis");
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: null }), true, "waktu habis tidak diketahui");
  assert.equal(shouldRenewExtensionToken({ ...base, linkUserId: null, tokenExpiresAtMs: NOW - 1 }), false, "belum pernah tersambung");
  assert.equal(shouldRenewExtensionToken({ ...base, linkUserId: "akun-lain", tokenExpiresAtMs: NOW - 1 }), false, "akun lain di browser yang sama");
  assert.equal(shouldRenewExtensionToken({ ...base, userId: "", linkUserId: "", tokenExpiresAtMs: NOW - 1 }), false);
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1, lastAttemptAt: NOW - EXT_RENEW_RETRY_MS + 1 }), false, "baru dicoba");
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1, lastAttemptAt: NOW - EXT_RENEW_RETRY_MS }), true);
});

function renewDeps(opts: { ping: PingResult; push?: PushResult; linkUser?: string | null; expiresAtMs?: number | null; now?: () => number }) {
  const log: string[] = [];
  const base = connectDeps(opts.push ?? { status: "connected", version: "0.1.36" });
  const deps: RenewDeps = {
    ...base.deps,
    mint: async () => {
      log.push("mint");
      return { token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) };
    },
    rememberExpiry: () => log.push("expiry"),
    rememberAck: () => log.push("ack"),
    ping: async () => {
      log.push("ping");
      return opts.ping;
    },
    now: opts.now ?? (() => NOW),
    readLinkUserId: () => (opts.linkUser === undefined ? USER : opts.linkUser),
    readTokenExpiresAtMs: () => (opts.expiresAtMs === undefined ? NOW - 60_000 : opts.expiresAtMs),
  };
  return { deps, log };
}

test("renewExtensionIfNeeded: token habis dan ekstensi ada: ping, buat token, titipkan, catat ack", async () => {
  resetExtensionLinkState();
  const { deps, log } = renewDeps({ ping: { present: true, connected: true, version: "0.1.36" } });
  assert.equal(await renewExtensionIfNeeded(deps), "renewed");
  assert.deepEqual(log, ["ping", "mint", "expiry", "ack"]);
});

test("renewExtensionIfNeeded: ekstensi tidak ada: tidak membuat token dan tidak mencoba lagi sebelum 5 menit", async () => {
  resetExtensionLinkState();
  let now = NOW;
  const { deps, log } = renewDeps({ ping: { present: false, connected: false, version: null }, now: () => now });
  assert.equal(await renewExtensionIfNeeded(deps), "no_extension");
  assert.deepEqual(log, ["ping"], "token tidak dibuat bila ekstensi tidak menjawab");
  assert.equal(await renewExtensionIfNeeded(deps), "skipped");
  assert.deepEqual(log, ["ping"]);
  now = NOW + EXT_RENEW_RETRY_MS;
  assert.equal(await renewExtensionIfNeeded(deps), "no_extension");
  assert.deepEqual(log, ["ping", "ping"]);
});

test("renewExtensionIfNeeded: dilewati bila belum pernah tersambung, token masih lama, atau akun berbeda; ack gagal dilaporkan", async () => {
  resetExtensionLinkState();
  for (const over of [{ linkUser: null }, { linkUser: "akun-lain" }, { expiresAtMs: NOW + 8 * 3600_000 }]) {
    const { deps, log } = renewDeps({ ping: { present: true, connected: true, version: null }, ...over });
    assert.equal(await renewExtensionIfNeeded(deps), "skipped", JSON.stringify(over));
    assert.deepEqual(log, []);
  }
  resetExtensionLinkState();
  const rejected = renewDeps({ ping: { present: true, connected: true, version: null }, push: { status: "rejected", error: "invalid_token" } });
  assert.equal(await renewExtensionIfNeeded(rejected.deps), "manual_needed");
  resetExtensionLinkState();
  const mintFail = renewDeps({ ping: { present: true, connected: true, version: null } });
  mintFail.deps.mint = async () => {
    throw new Error("HTTP 500");
  };
  assert.equal(await renewExtensionIfNeeded(mintFail.deps), "mint_failed");
});

// ---------- keamanan dan pemasangan komponen ----------

test("token tidak pernah dicatat, disimpan di browser, atau masuk URL oleh pustaka dan komponen sambungan", () => {
  for (const file of [
    "../src/lib/extensionLink.ts",
    "../src/components/ExtensionReconnectButton.tsx",
    "../src/components/app/ExtensionKeeper.tsx",
  ]) {
    // Komentar boleh menyebut kata-kata itu untuk menjelaskan aturannya; yang diperiksa hanya kode.
    const text = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(text, /console\.|localStorage|sessionStorage|document\.cookie|location\.(href|search|hash)\s*=|encodeURIComponent\(token/, file);
    assert.doesNotMatch(text, /postMessage\([^)]*["']\*["']/, `${file}: targetOrigin * dilarang`);
  }
  const lib = read("../src/lib/extensionLink.ts");
  assert.match(lib, /host\.postMessage\(message, host\.location\.origin\)/);
  assert.match(lib, /event\.source !== host \|\| event\.origin !== host\.location\.origin/);
  // Yang disimpan hanya metadata: waktu habis, akun, waktu ack.
  const wait = read("../src/lib/extensionWaitReason.ts");
  assert.match(wait, /JSON\.stringify\(\{ userId, ackedAt:/);
  assert.doesNotMatch(wait, /setItem\([^)]*token\b/i);
});

test("ExtensionKeeper dipasang di AppShell (semua halaman masuk akun) dan hanya berjalan untuk pengguna masuk di luar mode contoh", () => {
  const shell = read("../src/components/app/AppShell.tsx");
  assert.match(shell, /import \{ ExtensionKeeper \} from "@\/components\/app\/ExtensionKeeper"/);
  assert.match(shell, /<ExtensionKeeper \/>/);
  const keeper = read("../src/components/app/ExtensionKeeper.tsx");
  assert.match(keeper, /if \(!userId \|\| import\.meta\.env\.VITE_MOCK_MODE === "true"\) return;/);
  assert.match(keeper, /renewExtensionIfNeeded\(browserLinkDeps\(userId, mint\)\)/);
  assert.match(keeper, /visibilitychange/);
  assert.match(keeper, /createExtensionToken\(EXTENSION_TOKEN_TTL_SECONDS\)/);
});

test("kartu Pengaturan: tombol menitipkan token lewat jembatan, tersambung tanpa token di layar, salin tempel hanya sebagai cadangan", () => {
  const card = read("../src/components/ExtensionConnectCard.tsx");
  assert.match(card, /connectExtension\(browserLinkDeps\(user\?\.id \?\? "", mint\)\)/);
  assert.match(card, /data-testid="extension-connected"/);
  assert.match(card, /data-testid="extension-not-reached"/);
  assert.match(card, /outcome\.status === "manual"/);
  assert.match(card, /pingExtension\(\)/);
  assert.match(card, /p\.present && p\.connected && \(expiresAt === null \|\| expiresAt > Date\.now\(\)\)/);
  // Blok token (salin tempel) hanya tampil bila `issued` terisi, yaitu hasil `manual`.
  assert.match(card, /setIssued\(\{ token: outcome\.token/);
  assert.equal((card.match(/setIssued\(\{/g) ?? []).length, 1, "token masuk state hanya pada jalur cadangan");
  assert.match(card, /EXTENSION_NOT_REACHED_TEXT/);
  assert.match(EXTENSION_NOT_REACHED_TEXT, /Chrome atau Edge/);
});

test("langkah pasang di Pengaturan: Hubungkan dulu, salin tempel hanya bila ekstensi tidak menjawab", () => {
  assert.equal(EXTENSION_INSTALL_STEPS.length, 3);
  assert.match(EXTENSION_INSTALL_STEPS[1], /Hubungkan Ekstensi Chrome\/Edge.*tanpa menyalin token.*diperbarui otomatis/);
  assert.match(EXTENSION_INSTALL_STEPS[2], /^Hanya bila ekstensi tidak menjawab/);
});

test("kartu persetujuan: tombol sambung ulang di tempat memuat ulang status lewat onExtensionReconnected; tanpa pindah halaman", () => {
  const approvals = read("../src/routes/approvals.tsx");
  assert.match(approvals, /onExtensionReconnected=\{handleExtensionReconnected\}/);
  assert.match(approvals, /const handleExtensionReconnected = \(\) => \{\s*startBurst\(\);\s*if \(isMockMode\(\)\) return;\s*loadEmailApplyData\(history\)\.then\(applyLoadedData\)/);
  const card = read("../src/components/AgentApplyStatus.tsx");
  assert.match(card, /onReconnected=\{\(\) => \{\s*setReconnected\(true\);\s*onExtensionReconnected\?\.\(\);/);
  assert.match(card, /data-testid="extension-reconnect-done"/);
  const button = read("../src/components/ExtensionReconnectButton.tsx");
  // Gagal menjawab: arahkan ke Pengaturan sebagai cadangan, bukan sebagai jalan utama.
  assert.match(button, /state === "failed"/);
  assert.match(EXTENSION_RECONNECT_FAILED_TEXT, /sambungkan sendiri dari Pengaturan/);
});

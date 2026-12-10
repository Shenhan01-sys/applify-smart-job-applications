// Tes unit + pembaca-source untuk src/lib/extensionLink.ts (jembatan halaman web ke ekstensi browser lewat window.postMessage: titip token, ping, sambung, dan pembaruan senyap) beserta komponen yang memakainya.
// Ekstensi dan window diganti objek palsu (FakeHost dan fakeTimer), jadi tidak ada browser sungguhan. Bagian akhir membaca source sebagai teks dan mencocokkan regex untuk keamanan token dan pemasangan komponen.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test klien layanan pihak ketiga dengan Http::fake dan Carbon::setTestNow, ditambah arch test untuk larangan memakai fungsi tertentu.
import { readFileSync } from "node:fs"; // baca berkas dari disk
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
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

const ORIGIN = "https://applify-smart-job-applications.vercel.app"; // origin halaman Applify
const NOW = Date.parse("2026-12-03T10:00:00Z"); // waktu tetap agar hasil deterministik
const iso = (ms: number) => new Date(ms).toISOString(); // pembantu: milidetik menjadi teks ISO
const USER = "0b9d1c7e-33aa-4f29-8d55-2a6c9e4b7f10";
// Bentuk token asli dari POST /api/extension/token (ext_tok_v1.<payload>.<signature>).
const TOKEN = "ext_tok_v1.eyJ1IjoiMGI5ZDFjN2UiLCJ2IjoyfQ.k3jHq9Wl0Xc2VnB8mYtRzA5dUe"; // token palsu berbentuk token ekstensi
const NONCE = "n-test-0001-abcd"; // nonce contoh untuk mencocokkan jawaban

// FakeHost: pengganti window yang merekam pesan keluar dan bisa memancarkan pesan masuk.
class FakeHost implements BridgeHost {
  location = { origin: ORIGIN }; // origin halaman
  listeners: ((e: BridgeMessageEventLike) => void)[] = [];
  posted: { message: any; targetOrigin: string }[] = []; // pesan yang sudah diposting
  /** Dipanggil saat halaman memposting pesan: tiruan ekstensi menjawab di sini. */
  onPost: ((message: any) => void) | null = null; // dipanggil saat pesan diposting, tempat tiruan ekstensi menjawab
  addEventListener(_t: "message", fn: (e: BridgeMessageEventLike) => void) { // pendaftar pendengar
    this.listeners.push(fn);
  }
  removeEventListener(_t: "message", fn: (e: BridgeMessageEventLike) => void) { // pelepas pendengar
    this.listeners = this.listeners.filter((l) => l !== fn); // buang pendengar
  }
  postMessage(message: unknown, targetOrigin: string) { // pengirim pesan
    this.posted.push({ message, targetOrigin });
    this.onPost?.(message); // biarkan tiruan ekstensi menjawab
  }
  emit(over: Partial<BridgeMessageEventLike> & { data: unknown }) { // pemancar pesan masuk
    const event: BridgeMessageEventLike = { source: this, origin: ORIGIN, ...over }; // peristiwa dengan sumber dan origin halaman
    for (const l of [...this.listeners]) l(event);
  }
}

// fakeTimer: pengganti setTimeout yang hanya berjalan saat fire() dipanggil.
function fakeTimer() {
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = []; // daftar timer
  return {
    timers,
    setTimer: (fn: () => void, ms: number) => { // pengganti setTimeout
      const t = { fn, ms, cleared: false }; // catat timer
      timers.push(t);
      return t;
    },
    clearTimer: (h: unknown) => { // pengganti clearTimeout
      (h as { cleared: boolean }).cleared = true;
    },
    fire: () => timers.filter((t) => !t.cleared).forEach((t) => t.fn()), // jalankan semua timer yang belum dibatalkan
  };
}

// Token hanya diposting ke origin halaman sendiri, ack ok berarti tersambung, dan pendengar dilepas.
test("pushTokenToExtension: token hanya diposting ke origin halaman sendiri, ack ok berarti tersambung, pendengar dilepas", async () => {
  const host = new FakeHost(); // halaman palsu
  host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: m.nonce, ok: true, version: "0.1.36" } });
  const res = await pushTokenToExtension(TOKEN, host, { nonce: NONCE }); // titipkan token
  assert.deepEqual(res, { status: "connected", version: "0.1.36" }); // hasil tersambung
  assert.deepEqual(host.posted, [{ message: { type: EXT_BRIDGE_TOKEN, token: TOKEN, nonce: NONCE }, targetOrigin: ORIGIN }]); // pesan berisi token dan nonce, tujuan origin halaman
  assert.notEqual(host.posted[0].targetOrigin, "*");
  assert.equal(host.listeners.length, 0, "pendengar dilepas"); // pendengar dilepas
});

// Ack gagal membawa kode pendek yang dikenal, dan kode asing menjadi save_failed.
test("pushTokenToExtension: ack gagal membawa kode pendek yang dikenal; kode asing menjadi save_failed", async () => {
  for (const [sent, expected] of [ // pasangan kode dikirim dan kode yang diharapkan
    ["invalid_token", "invalid_token"],
    ["extension_unavailable", "extension_unavailable"],
    ["Format token tidak valid ext_tok_v1.abc", "save_failed"],
    [undefined, "save_failed"],
  ] as const) {
    const host = new FakeHost();
    host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: m.nonce, ok: false, error: sent } }); // ekstensi palsu menjawab ack gagal
    assert.deepEqual(await pushTokenToExtension(TOKEN, host, { nonce: NONCE }), { status: "rejected", error: expected });
  }
});

// Tanpa jawaban dalam sekitar 3 detik berarti ekstensi tidak ada, jadi pengguna kembali ke jalur salin tempel.
test("pushTokenToExtension: tanpa jawaban dalam ~3 detik berarti ekstensi tidak ada (kembali ke salin tempel)", async () => {
  assert.equal(EXT_ACK_TIMEOUT_MS, 3000); // batas waktu 3 detik
  const host = new FakeHost();
  const timer = fakeTimer(); // timer palsu
  const pending = pushTokenToExtension(TOKEN, host, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer }); // titipkan token tanpa ekstensi menjawab
  assert.equal(timer.timers[0].ms, 3000);
  timer.fire(); // waktu habis
  assert.deepEqual(await pending, { status: "no_extension" }); // hasil: ekstensi tidak ada
  assert.equal(host.listeners.length, 0); // pendengar dilepas
});

// Ack dari sumber lain, origin lain, nonce lain, atau tipe lain diabaikan.
test("pushTokenToExtension: ack dari sumber lain, origin lain, nonce lain, atau tipe lain diabaikan", async () => {
  const host = new FakeHost();
  const timer = fakeTimer();
  const pending = pushTokenToExtension(TOKEN, host, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer });
  host.emit({ source: {}, data: { type: EXT_BRIDGE_ACK, nonce: NONCE, ok: true } });
  host.emit({ origin: "https://evil.example", data: { type: EXT_BRIDGE_ACK, nonce: NONCE, ok: true } }); // origin penyerang
  host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: "n-lain-0000-0000", ok: true } }); // nonce lain
  host.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: NONCE, ok: true } }); // tipe pesan lain
  host.emit({ data: { type: EXT_BRIDGE_TOKEN, token: TOKEN, nonce: NONCE } });
  host.emit({ data: null }); // data null
  host.emit({ data: [EXT_BRIDGE_ACK] }); // data bukan objek
  assert.equal(host.listeners.length, 1, "belum selesai"); // masih menunggu
  timer.fire();
  assert.deepEqual(await pending, { status: "no_extension" }); // akhirnya tidak ada ekstensi
});

// Tanpa window atau dengan token kosong, hasilnya langsung no_extension tanpa memposting apa pun.
test("pushTokenToExtension: tanpa window atau token kosong langsung no_extension tanpa memposting apa pun", async () => {
  assert.deepEqual(await pushTokenToExtension(TOKEN, null), { status: "no_extension" }); // tanpa window
  const host = new FakeHost();
  assert.deepEqual(await pushTokenToExtension("", host), { status: "no_extension" }); // token kosong
  assert.deepEqual(host.posted, []);
});

// pingExtension: hello membawa status sambungan, tanpa jawaban berarti ekstensi tidak ada, dan ping tidak membawa token.
test("pingExtension: hello membawa status sambungan; tanpa jawaban berarti ekstensi tidak ada; ping tidak membawa token", async () => {
  const host = new FakeHost();
  host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: m.nonce, version: "0.1.36", connected: true } }); // ekstensi palsu menjawab hello tersambung
  assert.deepEqual(await pingExtension(host, { nonce: NONCE }), { present: true, connected: true, version: "0.1.36" }); // ada dan tersambung
  assert.deepEqual(host.posted[0], { message: { type: EXT_BRIDGE_PING, nonce: NONCE }, targetOrigin: ORIGIN }); // pesan ping tanpa token
  assert.doesNotMatch(JSON.stringify(host.posted), /ext_tok_v1/);

  const bare = new FakeHost(); // ekstensi yang hanya menjawab hello
  bare.onPost = (m) => bare.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: m.nonce } });
  assert.deepEqual(await pingExtension(bare, { nonce: NONCE }), { present: true, connected: false, version: null }); // ada tetapi belum tersambung

  const silent = new FakeHost(); // ekstensi yang diam
  const timer = fakeTimer();
  const p = pingExtension(silent, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer });
  timer.fire();
  assert.deepEqual(await p, { present: false, connected: false, version: null }); // tidak ada
  assert.deepEqual(await pingExtension(null), { present: false, connected: false, version: null }); // tanpa window: tidak ada
});

// ---------- connectExtension ----------

// connectDeps: ketergantungan palsu untuk connectExtension, merekam urutan langkah ke log.
function connectDeps(push: PushResult, over: Partial<ConnectDeps> = {}) {
  const log: string[] = []; // catatan urutan langkah
  const deps: ConnectDeps = {
    userId: USER,
    mint: async () => { // pembuat token palsu
      log.push("mint");
      return { token: TOKEN, expiresAt: iso(NOW + EXTENSION_TOKEN_TTL_SECONDS * 1000), scope: "extension:apply" }; // token dengan waktu habis 8 jam
    },
    push: async (token) => { // penitip token palsu
      log.push(`push:${token === TOKEN ? "token" : "lain"}`);
      return push;
    },
    rememberExpiry: (e) => log.push(`expiry:${e}`),
    rememberAck: (u) => log.push(`ack:${u}`), // pencatat ack akun
    ...over,
  };
  return { deps, log };
}

// connectExtension: ack ok mencatat waktu habis dan ack akun, dan tidak mengembalikan token.
test("connectExtension: ack ok mencatat waktu habis dan ack akun, dan tidak mengembalikan token", async () => {
  resetExtensionLinkState(); // kosongkan keadaan proses
  const { deps, log } = connectDeps({ status: "connected", version: "0.1.36" }); // ekstensi menjawab tersambung
  const out = await connectExtension(deps);
  assert.deepEqual(out, { status: "connected", expiresAt: iso(NOW + 8 * 3600_000) });
  assert.deepEqual(log, ["mint", `expiry:${iso(NOW + 8 * 3600_000)}`, "push:token", `ack:${USER}`]); // urutan: buat token, catat waktu habis, titip, catat ack
  assert.doesNotMatch(JSON.stringify(out), /ext_tok_v1/); // token tidak ada di hasil
});

// Bila ekstensi tidak menjawab atau menolak, token dikembalikan hanya untuk jalur salin tempel, tanpa catatan sambungan.
test("connectExtension: ekstensi tidak menjawab atau menolak mengembalikan token hanya untuk jalur salin tempel, tanpa mencatat ack", async () => {
  resetExtensionLinkState();
  const none = connectDeps({ status: "no_extension" }); // ekstensi tidak ada
  assert.deepEqual(await connectExtension(none.deps), { status: "manual", reason: "no_extension", token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) });
  assert.ok(!none.log.some((l) => l.startsWith("ack:")), "tanpa ack tidak ada catatan sambungan");
  assert.ok(none.log.some((l) => l.startsWith("expiry:")), "waktu habis tetap dicatat"); // waktu habis tetap dicatat

  const rejected = connectDeps({ status: "rejected", error: "invalid_token" }); // ekstensi menolak
  assert.deepEqual(await connectExtension(rejected.deps), { status: "manual", reason: "rejected", error: "invalid_token", token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) });
});

// Token gagal dibuat mengembalikan mint_failed tanpa menyentuh ekstensi atau penyimpanan.
test("connectExtension: token gagal dibuat mengembalikan mint_failed tanpa menyentuh ekstensi atau penyimpanan", async () => {
  resetExtensionLinkState();
  const { deps, log } = connectDeps({ status: "connected", version: null }, { mint: async () => { throw new Error("HTTP 401"); } }); // pembuat token melempar galat
  const out = await connectExtension(deps);
  assert.equal(out.status, "mint_failed");
  assert.deepEqual(log, []); // tidak ada langkah lain
});

// Satu proses sekaligus: panggilan kedua saat berjalan mendapat hasil yang sama, dan token hanya dibuat sekali.
test("connectExtension: satu proses sekaligus; panggilan kedua saat berjalan mendapat hasil yang sama dan token hanya dibuat sekali", async () => {
  resetExtensionLinkState();
  let release: () => void = () => undefined; // pelepas gerbang
  const gate = new Promise<void>((r) => (release = r)); // gerbang yang menahan pembuatan token
  let minted = 0;
  const { deps } = connectDeps({ status: "connected", version: null }, {
    mint: async () => {
      minted++;
      await gate;
      return { token: TOKEN, expiresAt: iso(NOW + 1000) };
    },
  });
  const a = connectExtension(deps); // dua panggilan bersamaan
  const b = connectExtension(deps);
  release(); // buka gerbang
  assert.deepEqual(await a, await b); // hasil sama
  assert.equal(minted, 1);
  // Sesudah selesai, panggilan baru membuat token baru.
  await connectExtension(deps);
  assert.equal(minted, 2); // token dibuat dua kali
});

// ---------- pembaruan senyap ----------

// shouldRenewExtensionToken: hanya akun yang pernah dijawab ack, token tinggal 60 menit atau habis atau tak diketahui, dan bukan percobaan baru saja.
test("shouldRenewExtensionToken: hanya akun yang pernah dijawab ack, token <= 60 menit atau habis atau tak diketahui, dan tidak baru gagal", () => {
  const base = { userId: USER, now: NOW, linkUserId: USER, tokenExpiresAtMs: NOW + 8 * 3600_000, lastAttemptAt: null as number | null }; // keadaan dasar: token masih 8 jam
  assert.equal(shouldRenewExtensionToken(base), false, "token masih 8 jam");
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + EXT_RENEW_BEFORE_MS + 1 }), false); // satu milidetik di atas batas: belum perlu
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + EXT_RENEW_BEFORE_MS }), true, "tepat 60 menit"); // tepat 60 menit: perlu
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + 5 * 60_000 }), true); // sisa 5 menit: perlu
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1 }), true, "sudah habis");
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: null }), true, "waktu habis tidak diketahui"); // waktu habis tidak diketahui: perlu
  assert.equal(shouldRenewExtensionToken({ ...base, linkUserId: null, tokenExpiresAtMs: NOW - 1 }), false, "belum pernah tersambung"); // belum pernah tersambung: tidak
  assert.equal(shouldRenewExtensionToken({ ...base, linkUserId: "akun-lain", tokenExpiresAtMs: NOW - 1 }), false, "akun lain di browser yang sama"); // akun lain: tidak
  assert.equal(shouldRenewExtensionToken({ ...base, userId: "", linkUserId: "", tokenExpiresAtMs: NOW - 1 }), false);
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1, lastAttemptAt: NOW - EXT_RENEW_RETRY_MS + 1 }), false, "baru dicoba"); // percobaan baru saja: tidak
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1, lastAttemptAt: NOW - EXT_RENEW_RETRY_MS }), true); // jeda coba ulang lewat: perlu
});

// renewDeps: ketergantungan palsu untuk pembaruan senyap, dengan ping, token, dan pembaca keadaan yang bisa diatur.
function renewDeps(opts: { ping: PingResult; push?: PushResult; linkUser?: string | null; expiresAtMs?: number | null; now?: () => number }) {
  const log: string[] = []; // catatan urutan langkah
  const base = connectDeps(opts.push ?? { status: "connected", version: "0.1.36" });
  const deps: RenewDeps = {
    ...base.deps,
    mint: async () => { // pembuat token palsu
      log.push("mint");
      return { token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) };
    },
    rememberExpiry: () => log.push("expiry"), // pencatat waktu habis
    rememberAck: () => log.push("ack"), // pencatat ack
    ping: async () => {
      log.push("ping");
      return opts.ping;
    },
    now: opts.now ?? (() => NOW), // jam palsu
    readLinkUserId: () => (opts.linkUser === undefined ? USER : opts.linkUser), // akun yang pernah tersambung
    readTokenExpiresAtMs: () => (opts.expiresAtMs === undefined ? NOW - 60_000 : opts.expiresAtMs), // waktu habis token tersimpan
  };
  return { deps, log };
}

// renewExtensionIfNeeded: token habis dan ekstensi ada, maka ping, buat token, titip, dan catat ack.
test("renewExtensionIfNeeded: token habis dan ekstensi ada: ping, buat token, titipkan, catat ack", async () => {
  resetExtensionLinkState();
  const { deps, log } = renewDeps({ ping: { present: true, connected: true, version: "0.1.36" } }); // ekstensi menjawab
  assert.equal(await renewExtensionIfNeeded(deps), "renewed"); // hasil diperbarui
  assert.deepEqual(log, ["ping", "mint", "expiry", "ack"]); // urutan langkah
});

// Ekstensi tidak ada: tidak membuat token dan tidak mencoba lagi sebelum 5 menit.
test("renewExtensionIfNeeded: ekstensi tidak ada: tidak membuat token dan tidak mencoba lagi sebelum 5 menit", async () => {
  resetExtensionLinkState();
  let now = NOW;
  const { deps, log } = renewDeps({ ping: { present: false, connected: false, version: null }, now: () => now }); // ekstensi tidak menjawab
  assert.equal(await renewExtensionIfNeeded(deps), "no_extension"); // hasil tidak ada ekstensi
  assert.deepEqual(log, ["ping"], "token tidak dibuat bila ekstensi tidak menjawab"); // hanya ping, tanpa token
  assert.equal(await renewExtensionIfNeeded(deps), "skipped");
  assert.deepEqual(log, ["ping"]);
  now = NOW + EXT_RENEW_RETRY_MS; // majukan jam melewati jeda
  assert.equal(await renewExtensionIfNeeded(deps), "no_extension"); // dicoba lagi
  assert.deepEqual(log, ["ping", "ping"]);
});

// Dilewati bila belum pernah tersambung, token masih lama, atau akun berbeda. Ack gagal dilaporkan, dan galat buat token tidak ditelan.
test("renewExtensionIfNeeded: dilewati bila belum pernah tersambung, token masih lama, atau akun berbeda; ack gagal dilaporkan", async () => {
  resetExtensionLinkState();
  for (const over of [{ linkUser: null }, { linkUser: "akun-lain" }, { expiresAtMs: NOW + 8 * 3600_000 }]) { // tiga keadaan yang membuat pembaruan dilewati
    const { deps, log } = renewDeps({ ping: { present: true, connected: true, version: null }, ...over });
    assert.equal(await renewExtensionIfNeeded(deps), "skipped", JSON.stringify(over));
    assert.deepEqual(log, []); // tidak ada langkah dijalankan
  }
  resetExtensionLinkState();
  const rejected = renewDeps({ ping: { present: true, connected: true, version: null }, push: { status: "rejected", error: "invalid_token" } }); // ekstensi menolak token
  assert.equal(await renewExtensionIfNeeded(rejected.deps), "manual_needed"); // perlu sambung manual
  resetExtensionLinkState();
  const mintFail = renewDeps({ ping: { present: true, connected: true, version: null } });
  mintFail.deps.mint = async () => {
    throw new Error("HTTP 500");
  };
  assert.equal(await renewExtensionIfNeeded(mintFail.deps), "mint_failed"); // hasil gagal membuat token
});

// ---------- keamanan dan pemasangan komponen ----------

// Token tidak pernah dicatat, disimpan di browser, atau masuk URL oleh pustaka dan komponen sambungan.
test("token tidak pernah dicatat, disimpan di browser, atau masuk URL oleh pustaka dan komponen sambungan", () => {
  for (const file of [ // tiga berkas yang diperiksa
    "../src/lib/extensionLink.ts",
    "../src/components/ExtensionReconnectButton.tsx",
    "../src/components/app/ExtensionKeeper.tsx",
  ]) {
    // Komentar boleh menyebut kata-kata itu untuk menjelaskan aturannya; yang diperiksa hanya kode.
    const text = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(text, /console\.|localStorage|sessionStorage|document\.cookie|location\.(href|search|hash)\s*=|encodeURIComponent\(token/, file); // regex: tidak ada console, penyimpanan browser, cookie, atau pengalihan berisi token
    assert.doesNotMatch(text, /postMessage\([^)]*["']\*["']/, `${file}: targetOrigin * dilarang`); // regex: targetOrigin bintang dilarang
  }
  const lib = read("../src/lib/extensionLink.ts"); // source pustaka sambungan
  assert.match(lib, /host\.postMessage\(message, host\.location\.origin\)/);
  assert.match(lib, /event\.source !== host \|\| event\.origin !== host\.location\.origin/); // regex: pesan masuk harus dari halaman dan origin yang sama
  // Yang disimpan hanya metadata: waktu habis, akun, waktu ack.
  const wait = read("../src/lib/extensionWaitReason.ts"); // source pencatat alasan tunggu
  assert.match(wait, /JSON\.stringify\(\{ userId, ackedAt:/); // regex: yang disimpan hanya akun dan waktu ack
  assert.doesNotMatch(wait, /setItem\([^)]*token\b/i);
});

// ExtensionKeeper dipasang di AppShell dan hanya berjalan untuk pengguna masuk di luar mode demo.
test("ExtensionKeeper dipasang di AppShell (semua halaman masuk akun) dan hanya berjalan untuk pengguna masuk di luar mode contoh", () => {
  const shell = read("../src/components/app/AppShell.tsx"); // teks AppShell
  assert.match(shell, /import \{ ExtensionKeeper \} from "@\/components\/app\/ExtensionKeeper"/); // regex: komponen diimpor
  assert.match(shell, /<ExtensionKeeper \/>/); // regex: komponen dipasang
  const keeper = read("../src/components/app/ExtensionKeeper.tsx");
  assert.match(keeper, /if \(!userId \|\| import\.meta\.env\.VITE_MOCK_MODE === "true"\) return;/); // regex: tanpa pengguna atau mode demo, tidak berjalan
  assert.match(keeper, /renewExtensionIfNeeded\(browserLinkDeps\(userId, mint\)\)/); // regex: pembaruan senyap dipanggil
  assert.match(keeper, /visibilitychange/); // regex: dipicu saat tab kembali terlihat
  assert.match(keeper, /createExtensionToken\(EXTENSION_TOKEN_TTL_SECONDS\)/);
});

// Kartu Pengaturan: tombol menitipkan token lewat jembatan, tersambung tanpa token di layar, dan salin tempel hanya cadangan.
test("kartu Pengaturan: tombol menitipkan token lewat jembatan, tersambung tanpa token di layar, salin tempel hanya sebagai cadangan", () => {
  const card = read("../src/components/ExtensionConnectCard.tsx"); // teks kartu ekstensi
  assert.match(card, /connectExtension\(browserLinkDeps\(user\?\.id \?\? "", mint\)\)/); // regex: tombol memanggil connectExtension
  assert.match(card, /data-testid="extension-connected"/); // regex: penanda status tersambung
  assert.match(card, /data-testid="extension-not-reached"/);
  assert.match(card, /outcome\.status === "manual"/); // regex: jalur manual hanya bila hasilnya manual
  assert.match(card, /pingExtension\(\)/); // regex: kartu memeriksa ping
  assert.match(card, /p\.present && p\.connected && \(expiresAt === null \|\| expiresAt > Date\.now\(\)\)/); // regex: tersambung bila ada, terhubung, dan token belum habis
  // Blok token (salin tempel) hanya tampil bila `issued` terisi, yaitu hasil `manual`.
  assert.match(card, /setIssued\(\{ token: outcome\.token/);
  assert.equal((card.match(/setIssued\(\{/g) ?? []).length, 1, "token masuk state hanya pada jalur cadangan"); // token masuk state hanya pada jalur cadangan
  assert.match(card, /EXTENSION_NOT_REACHED_TEXT/); // regex: teks tidak terjangkau
  assert.match(EXTENSION_NOT_REACHED_TEXT, /Chrome atau Edge/); // regex: teks menyebut Chrome atau Edge
});

// Langkah pasang di Pengaturan: Hubungkan dulu, dan salin tempel hanya bila ekstensi tidak menjawab.
test("langkah pasang di Pengaturan: Hubungkan dulu, salin tempel hanya bila ekstensi tidak menjawab", () => {
  assert.equal(EXTENSION_INSTALL_STEPS.length, 3);
  assert.match(EXTENSION_INSTALL_STEPS[1], /Hubungkan Ekstensi Chrome\/Edge.*tanpa menyalin token.*diperbarui otomatis/); // regex: langkah kedua menyuruh hubungkan tanpa menyalin token
  assert.match(EXTENSION_INSTALL_STEPS[2], /^Hanya bila ekstensi tidak menjawab/); // regex: langkah ketiga khusus bila ekstensi tidak menjawab
});

// Kartu persetujuan: tombol sambung ulang memuat ulang status lewat onExtensionReconnected, tanpa pindah halaman.
test("kartu persetujuan: tombol sambung ulang di tempat memuat ulang status lewat onExtensionReconnected; tanpa pindah halaman", () => {
  const approvals = read("../src/routes/approvals.tsx"); // teks route Persetujuan
  assert.match(approvals, /onExtensionReconnected=\{handleExtensionReconnected\}/);
  assert.match(approvals, /const handleExtensionReconnected = \(\) => \{\s*startBurst\(\);\s*if \(isMockMode\(\)\) return;\s*loadEmailApplyData\(history\)\.then\(applyLoadedData\)/); // regex: penangan memulai pemuatan ulang status
  const card = read("../src/components/AgentApplyStatus.tsx"); // teks kartu status agen
  assert.match(card, /onReconnected=\{\(\) => \{\s*setReconnected\(true\);\s*onExtensionReconnected\?\.\(\);/); // regex: kartu menandai sambung ulang selesai
  assert.match(card, /data-testid="extension-reconnect-done"/);
  const button = read("../src/components/ExtensionReconnectButton.tsx"); // teks tombol sambung ulang
  // Gagal menjawab: arahkan ke Pengaturan sebagai cadangan, bukan sebagai jalan utama.
  assert.match(button, /state === "failed"/); // regex: ada keadaan gagal
  assert.match(EXTENSION_RECONNECT_FAILED_TEXT, /sambungkan sendiri dari Pengaturan/); // regex: gagal mengarahkan ke Pengaturan sebagai cadangan
});

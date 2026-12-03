import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_EXTENSION_SEEN_AFTER_MS,
  NO_EXTENSION_SEEN_HINT,
  EXTENSION_LINK_KEY,
  EXTENSION_TOKEN_EXPIRY_KEY,
  TOKEN_EXPIRED_HINT,
  clearExtensionLink,
  describeExtensionWait,
  readExtensionAckAt,
  readExtensionLink,
  readStoredExtensionTokenExpiry,
  rememberExtensionLink,
  reconnectFixesWait,
  rememberExtensionTokenExpiry,
  extensionWaitHint,
  parsePermissionRequired,
  permissionRequiredHint,
} from "../src/lib/extensionWaitReason.ts";
import { describeAgentApply } from "../src/lib/agentApplyStatus.ts";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
import { queueStatusHint } from "../src/lib/statusLabels.ts";
import { clearUserBrowserState } from "../src/lib/signOutCleanup.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const NOW = Date.parse("2026-11-24T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const PERMISSION_ERROR = "permission_required:dealls.com — Izin situs ATS belum diberikan di ekstensi.";
const LEGACY_ERROR = "Izin situs ATS belum diberikan di ekstensi.";
const PENDING_EXT = { job_type: "extension_apply", status: "pending", scheduled_at: iso(NOW + 30_000) };

test("parsePermissionRequired: kode dengan host, baris lama tanpa kode, host rusak, dan pesan lain", () => {
  assert.deepEqual(parsePermissionRequired(PERMISSION_ERROR), { host: "dealls.com" });
  assert.deepEqual(parsePermissionRequired("permission_required:www.dealls.com"), { host: "www.dealls.com" });
  assert.deepEqual(parsePermissionRequired("permission_required:Dealls.COM — x"), { host: "dealls.com" });
  assert.deepEqual(parsePermissionRequired(LEGACY_ERROR), { host: null });
  for (const bad of ["permission_required:", "permission_required:<b>x</b>", "permission_required:dealls.com/path", "permission_required:localhost"]) {
    assert.deepEqual(parsePermissionRequired(bad), { host: null }, bad);
  }
  for (const other of ["Tab lowongan ditutup sebelum pengisian selesai.", "service_worker_restarted", "", null, undefined, 7]) {
    assert.equal(parsePermissionRequired(other), null, String(other));
  }
});

test("describeExtensionWait: izin, ekstensi tidak aktif (jatuh tempo terlewat 1 menit), dan keadaan lain kosong", () => {
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, error_message: PERMISSION_ERROR }, NOW), {
    extension_wait_reason: "permission_required",
    extension_wait_host: "dealls.com",
  });
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, error_message: LEGACY_ERROR }, NOW), {
    extension_wait_reason: "permission_required",
    extension_wait_host: null,
  });
  const none = { extension_wait_reason: null, extension_wait_host: null };
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, error_message: null }, NOW), none);
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, error_message: "Tab ditutup." }, NOW), none);

  const overdue = iso(NOW - NO_EXTENSION_SEEN_AFTER_MS);
  assert.equal(describeExtensionWait({ ...PENDING_EXT, scheduled_at: overdue, error_message: null }, NOW).extension_wait_reason, "no_extension_seen");
  // Pesan izin yang sudah basi tidak menang atas "tidak ada ekstensi aktif".
  assert.equal(describeExtensionWait({ ...PENDING_EXT, scheduled_at: overdue, error_message: PERMISSION_ERROR }, NOW).extension_wait_reason, "no_extension_seen");
  assert.equal(describeExtensionWait({ ...PENDING_EXT, scheduled_at: iso(NOW - NO_EXTENSION_SEEN_AFTER_MS + 1000), error_message: null }, NOW).extension_wait_reason, null);

  // Tanpa scheduled_at (baris lama yang dibaca tanpa kolom itu): tidak menebak.
  assert.equal(describeExtensionWait({ job_type: "extension_apply", status: "pending", error_message: null }, NOW).extension_wait_reason, null);
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, job_type: "apply", error_message: PERMISSION_ERROR }, NOW), none);
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, status: "processing", error_message: PERMISSION_ERROR }, NOW), none);
  assert.deepEqual(describeExtensionWait(null, NOW), none);
});

test("teks petunjuk: bahasa awam, menyebut host dan langkah, tanpa istilah teknis", () => {
  assert.equal(permissionRequiredHint("dealls.com"), "Ekstensi perlu izin untuk membuka dealls.com. Buka panel ekstensi Applify lalu klik Izinkan dealls.com.");
  assert.match(permissionRequiredHint(null), /^Ekstensi perlu izin untuk membuka situs lowongan ini\. Buka panel ekstensi Applify lalu klik tombol Izinkan\.$/);
  for (const text of [permissionRequiredHint("dealls.com"), permissionRequiredHint(null), NO_EXTENSION_SEEN_HINT]) {
    assert.doesNotMatch(text, /permission|chrome\.|host permission|origin|manifest|service worker|token|—/i);
  }
  assert.equal(extensionWaitHint({ extension_wait_reason: null, extension_wait_host: null }), null);
  assert.equal(extensionWaitHint({ extension_wait_reason: "no_extension_seen", extension_wait_host: null }), NO_EXTENSION_SEEN_HINT);
});

test("kartu agen: pending ekstensi tertahan izin menyebut host dan diberi sorotan; label tetap Menunggu Ekstensi Browser", () => {
  const view = describeAgentApply({ status: "pending", job_type: "extension_apply", error_message: PERMISSION_ERROR, scheduled_at: iso(NOW + 30_000) }, NOW);
  assert.equal(view.label, "Menunggu Ekstensi Browser");
  assert.equal(view.tone, "waiting");
  assert.equal(view.suggestEmail, false);
  assert.equal(view.waitReason, "permission_required");
  assert.equal(view.hint, "Ekstensi perlu izin untuk membuka dealls.com. Buka panel ekstensi Applify lalu klik Izinkan dealls.com.");

  const legacy = describeAgentApply({ status: "pending", job_type: "extension_apply", error_message: LEGACY_ERROR }, NOW);
  assert.equal(legacy.waitReason, "permission_required");
  assert.match(legacy.hint, /membuka situs lowongan ini/);

  const stale = describeAgentApply({ status: "pending", job_type: "extension_apply", error_message: null, scheduled_at: iso(NOW - 10 * 60_000) }, NOW);
  assert.equal(stale.waitReason, "no_extension_seen");
  assert.equal(stale.hint, NO_EXTENSION_SEEN_HINT);
  assert.equal(stale.label, "Menunggu Ekstensi Browser");
});

test("kartu agen: menunggu biasa dan tugas worker tidak berubah", () => {
  const plain = describeAgentApply({ status: "pending", job_type: "extension_apply", scheduled_at: iso(NOW - 30_000) }, NOW);
  assert.equal(plain.waitReason, undefined);
  assert.match(plain.hint, /Ekstensi akan membuka tab baru di browser kamu dan mengisi formulir di sana\. Kamu bisa melihat prosesnya/);

  // Tugas worker (bukan ekstensi) dengan pesan serupa tidak diperlakukan sebagai izin ekstensi.
  const worker = describeAgentApply({ status: "pending", job_type: "apply", error_message: PERMISSION_ERROR, scheduled_at: iso(NOW - 60 * 60_000) }, NOW);
  assert.equal(worker.waitReason, undefined);
  assert.equal(worker.label, "Menunggu agen");

  // Status lain tidak memakai alasan menunggu.
  assert.equal(describeAgentApply({ status: "processing", job_type: "extension_apply", error_message: PERMISSION_ERROR }, NOW).waitReason, undefined);
  assert.equal(describeAgentApply({ status: "failed", job_type: "extension_apply", error_message: PERMISSION_ERROR }, NOW).waitReason, undefined);
});

test("queueStatusHint (panel antrean): pesan izin ikut tampil lewat error_message, tanpa mengubah tanda tangan lama", () => {
  assert.equal(
    queueStatusHint("pending", "extension_apply", PERMISSION_ERROR),
    "Ekstensi perlu izin untuk membuka dealls.com. Buka panel ekstensi Applify lalu klik Izinkan dealls.com.",
  );
  assert.match(queueStatusHint("pending", "extension_apply", null), /Ekstensi akan membuka tab baru di browser kamu/);
  assert.match(queueStatusHint("pending", "extension_apply", null, null, null, { scheduledAt: iso(NOW - 20 * 60_000), now: NOW }), /Ekstensi Applify belum mengambil tugas ini/);
  assert.match(queueStatusHint("pending", "apply", PERMISSION_ERROR), /Agen akan mengerjakannya/);
});

test("buildAgentApplyRows meneruskan scheduled_at tugas antrean, dan layanan membacanya dari database", () => {
  const rows = buildAgentApplyRows(
    [
      {
        id: "q1",
        job_type: "extension_apply",
        status: "pending",
        error_message: PERMISSION_ERROR,
        scheduled_at: "2026-11-24T12:00:30Z",
        created_at: "2026-11-24T11:50:00Z",
        payload: { approval_request_id: "a1" },
      },
      { id: "q2", job_type: "apply", status: "pending", error_message: null, created_at: "2026-11-24T11:50:00Z", payload: { approval_request_id: "a2" } },
    ],
    [],
    []
  );
  assert.equal(rows.a1.scheduled_at, "2026-11-24T12:00:30Z");
  assert.equal("scheduled_at" in rows.a2, false);
  assert.match(read("../src/services/emailApplyService.ts"), /const QUEUE_COLUMNS = "id, job_type, status, error_message, scheduled_at, created_at, payload"/);
});

test("komponen kartu menyorot petunjuk alasan tanpa innerHTML", () => {
  const card = read("../src/components/AgentApplyStatus.tsx");
  assert.match(card, /data-testid="extension-wait-hint"/);
  assert.match(card, /view\.waitReason/);
  assert.doesNotMatch(card, /dangerouslySetInnerHTML/);
});

// OTO-12 (1 Desember 2026): token ekstensi habis (401) membuat tugas extension_apply diam di pending tanpa penjelasan.
test("OTO-12: token tersimpan yang sudah habis memberi alasan token_expired, menang atas izin dan lima menit", () => {
  const fresh = { job_type: "extension_apply", status: "pending", error_message: PERMISSION_ERROR, scheduled_at: iso(NOW - 10 * 60_000) };
  assert.deepEqual(describeExtensionWait(fresh, NOW, NOW - 1), { extension_wait_reason: "token_expired", extension_wait_host: null });
  assert.equal(describeExtensionWait(fresh, NOW, NOW + 60_000).extension_wait_reason, "no_extension_seen");
  assert.equal(describeExtensionWait(fresh, NOW, null).extension_wait_reason, "no_extension_seen");
  assert.equal(describeExtensionWait({ ...fresh, status: "processing" }, NOW, NOW - 1).extension_wait_reason, null);
  assert.equal(describeExtensionWait({ ...fresh, job_type: "auto_apply" }, NOW, NOW - 1).extension_wait_reason, null);
  assert.equal(extensionWaitHint({ extension_wait_reason: "token_expired", extension_wait_host: null }), TOKEN_EXPIRED_HINT);
  assert.equal(reconnectFixesWait("token_expired"), true);
  assert.equal(reconnectFixesWait("no_extension_seen"), true);
  assert.equal(reconnectFixesWait("permission_required"), false);
  for (const text of [TOKEN_EXPIRED_HINT, NO_EXTENSION_SEEN_HINT]) {
    assert.doesNotMatch(text, /permission|chrome\.|host permission|origin|manifest|service worker|token|401|—/i);
    // UAT-048: tombol sambung ulang ada di kartu persetujuan, bukan lagi perjalanan ke Pengaturan.
    assert.match(text, /Hubungkan ulang ekstensi/);
  }
});

test("OTO-12: simpan dan baca waktu habis token di penyimpanan browser, aman saat penyimpanan tidak ada atau rusak", () => {
  const g = globalThis as { localStorage?: unknown };
  const prev = g.localStorage;
  const data = new Map<string, string>();
  g.localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  try {
    rememberExtensionTokenExpiry("2026-12-01T08:00:00Z");
    assert.equal(data.get(EXTENSION_TOKEN_EXPIRY_KEY), "2026-12-01T08:00:00.000Z");
    assert.equal(readStoredExtensionTokenExpiry(), Date.parse("2026-12-01T08:00:00Z"));
    const row = { job_type: "extension_apply", status: "pending", scheduled_at: iso(NOW) };
    assert.equal(describeExtensionWait(row, Date.parse("2026-12-01T09:00:00Z")).extension_wait_reason, "token_expired");
    rememberExtensionTokenExpiry("bukan tanggal");
    assert.equal(data.has(EXTENSION_TOKEN_EXPIRY_KEY), false);
    data.set(EXTENSION_TOKEN_EXPIRY_KEY, "rusak");
    assert.equal(readStoredExtensionTokenExpiry(), null);
    g.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => undefined };
    assert.equal(readStoredExtensionTokenExpiry(), null);
    assert.doesNotThrow(() => rememberExtensionTokenExpiry("2026-12-01T08:00:00Z"));
  } finally {
    if (prev === undefined) delete g.localStorage;
    else g.localStorage = prev;
  }
});

test("UAT-048: kartu menawarkan tombol sambung ulang di tempat (bukan tautan ke Pengaturan), dan kartu Pengaturan menyimpan waktu habis token", () => {
  const card = read("../src/components/AgentApplyStatus.tsx");
  assert.match(card, /<ExtensionReconnectButton/);
  assert.match(card, /reconnectFixesWait\(view\.waitReason\)/);
  assert.doesNotMatch(card, /data-testid="extension-reconnect-link"/, "tautan ke Pengaturan hanya muncul sebagai cadangan di dalam tombol");
  const button = read("../src/components/ExtensionReconnectButton.tsx");
  assert.match(button, /data-testid="extension-reconnect-button"/);
  assert.match(button, /data-testid="extension-reconnect-link"/);
  assert.match(button, /to="\/settings"/);
  assert.match(button, /connectExtension\(browserLinkDeps\(/);
  const settings = read("../src/components/ExtensionConnectCard.tsx");
  // Waktu habis token dicatat lewat connectExtension (rememberExpiry) dan saat token dicabut.
  assert.match(read("../src/lib/extensionLink.ts"), /deps\.rememberExpiry\(minted\.expiresAt\)/);
  assert.match(settings, /rememberExtensionTokenExpiry\(new Date\(\)\.toISOString\(\)\)/);
});

// UAT-048 (3 Des 2026): insiden Lever Insider One, tugas extension_apply pending ~10 menit sesudah token habis.
const LEVER_ROW = {
  id: "5e0f8a4c-61d2-4d6e-9a3b-0c7d41b2f9aa",
  user_id: "0b9d1c7e-33aa-4f29-8d55-2a6c9e4b7f10",
  job_type: "extension_apply",
  status: "pending",
  created_at: iso(NOW - 10 * 60_000),
  processed_at: null as string | null,
};

test("UAT-048: baris antrean asli (tanpa scheduled_at) pending lebih dari 60 detik menjadi ekstensi belum mengambil tugas", () => {
  assert.equal(NO_EXTENSION_SEEN_AFTER_MS, 60_000);
  const at = (ms: number) => describeExtensionWait({ ...LEVER_ROW, created_at: iso(NOW - ms) }, NOW, null, null).extension_wait_reason;
  assert.equal(at(59_000), null);
  assert.equal(at(60_000), "no_extension_seen");
  assert.equal(at(10 * 60_000), "no_extension_seen");
  // Kartu persetujuan membaca created_at sebagai queue_created_at.
  assert.equal(describeExtensionWait({ job_type: "extension_apply", status: "pending", queue_created_at: LEVER_ROW.created_at }, NOW, null, null).extension_wait_reason, "no_extension_seen");
  // Bukan pending, atau bukan tugas ekstensi: tidak ada alasan.
  assert.equal(describeExtensionWait({ ...LEVER_ROW, status: "processing" }, NOW, null, null).extension_wait_reason, null);
  assert.equal(describeExtensionWait({ ...LEVER_ROW, job_type: "apply" }, NOW, null, null).extension_wait_reason, null);
  // scheduled_at menang atas created_at: tugas yang dijadwalkan nanti belum terlambat.
  assert.equal(describeExtensionWait({ ...LEVER_ROW, scheduled_at: iso(NOW + 30_000) }, NOW, null, null).extension_wait_reason, null);
});

test("UAT-048: sesudah ekstensi menjawab ack, ekstensi diberi satu menit penuh sebelum peringatan muncul lagi", () => {
  const ackNow = NOW - 5_000;
  assert.equal(describeExtensionWait(LEVER_ROW, NOW, null, ackNow).extension_wait_reason, null);
  assert.equal(describeExtensionWait(LEVER_ROW, ackNow + NO_EXTENSION_SEEN_AFTER_MS, null, ackNow).extension_wait_reason, "no_extension_seen");
  // Ack lama (sebelum tugas dibuat) tidak menggeser patokan.
  assert.equal(describeExtensionWait(LEVER_ROW, NOW, null, NOW - 3 * 60 * 60_000).extension_wait_reason, "no_extension_seen");
});

test("UAT-048: teks kartu asli sambungan habis tetap, dan kartu persetujuan memakai alasan baru untuk tugas yang diam lebih dari satu menit", () => {
  const view = describeAgentApply({ ...LEVER_ROW, queue_created_at: LEVER_ROW.created_at, error_message: null } as never, NOW);
  assert.equal(view.label, "Menunggu Ekstensi Browser");
  assert.equal(view.waitReason, "no_extension_seen");
  assert.equal(view.hint, NO_EXTENSION_SEEN_HINT);
  assert.match(view.hint, /belum tersambung atau Chrome\/Edge belum berjalan/);
  // Token habis menang, dan teksnya masih diawali kalimat yang dikenal responden pada insiden.
  const expired = describeExtensionWait(LEVER_ROW, NOW, NOW - 1, null);
  assert.equal(expired.extension_wait_reason, "token_expired");
  assert.match(extensionWaitHint(expired) ?? "", /^Sambungan ekstensi Applify sudah habis masa berlakunya/);
});

test("UAT-048: metadata sambungan hanya akun dan waktu (bukan token), aman saat penyimpanan rusak, dan hilang saat keluar akun", () => {
  const g = globalThis as { localStorage?: unknown };
  const prev = g.localStorage;
  const data = new Map<string, string>();
  g.localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  try {
    assert.equal(readExtensionLink(), null);
    rememberExtensionLink(LEVER_ROW.user_id, NOW);
    assert.deepEqual(readExtensionLink(), { userId: LEVER_ROW.user_id, ackedAt: iso(NOW) });
    assert.equal(readExtensionAckAt(LEVER_ROW.user_id), NOW);
    assert.equal(readExtensionAckAt("akun-lain"), null, "ack akun lain tidak dihitung");
    assert.doesNotMatch(String(data.get(EXTENSION_LINK_KEY)), /ext_tok_v1/);
    rememberExtensionLink("", NOW);
    assert.equal(readExtensionLink()?.userId, LEVER_ROW.user_id, "tanpa akun tidak menimpa");
    data.set(EXTENSION_LINK_KEY, "{bukan json");
    assert.equal(readExtensionLink(), null);
    data.set(EXTENSION_LINK_KEY, JSON.stringify({ userId: "x", ackedAt: "bukan-tanggal" }));
    assert.equal(readExtensionLink(), null);
    rememberExtensionLink(LEVER_ROW.user_id, NOW);
    clearUserBrowserState(null, { length: data.size, key: (i) => [...data.keys()][i] ?? null, removeItem: (k) => void data.delete(k) });
    assert.equal(readExtensionLink(), null, "keluar akun menghapus metadata sambungan");
    g.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
    assert.doesNotThrow(() => rememberExtensionLink(LEVER_ROW.user_id, NOW));
    assert.equal(readExtensionLink(), null);
    assert.doesNotThrow(() => clearExtensionLink());
  } finally {
    if (prev === undefined) delete g.localStorage;
    else g.localStorage = prev;
  }
});

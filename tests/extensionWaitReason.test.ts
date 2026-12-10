// Menguji src/lib/extensionWaitReason.ts (alasan tugas ekstensi menunggu: izin situs, ekstensi tak terlihat, token habis)
// beserta pemakainya agentApplyStatus.ts, agentApplyRows.ts, statusLabels.ts, dan signOutCleanup.ts. Jenis: unit murni, penyimpanan browser ditiru,
// ditambah pembaca teks untuk komponen kartu. Padanan Laravel: PHPUnit untuk kelas layanan status antrean (Queue job) dengan Carbon::setTestNow
// untuk waktu, dan fake session untuk penyimpanan browser.
import { readFileSync } from "node:fs";  // pembaca file sumber
import { test } from "node:test";  // tes dari node:test
import assert from "node:assert/strict";  // assert mode strict
import {  // daftar yang diimpor dari modul alasan menunggu
  NO_EXTENSION_SEEN_AFTER_MS,  // batas milidetik tanpa tanda ekstensi
  NO_EXTENSION_SEEN_HINT,  // teks petunjuk ekstensi belum terlihat
  EXTENSION_LINK_KEY,  // kunci penyimpanan metadata sambungan
  EXTENSION_TOKEN_EXPIRY_KEY,  // kunci penyimpanan waktu habis token
  TOKEN_EXPIRED_HINT,  // teks petunjuk token habis
  clearExtensionLink,  // hapus metadata sambungan
  describeExtensionWait,  // penentu alasan menunggu
  readExtensionAckAt,  // baca waktu ack ekstensi
  readExtensionLink,  // baca metadata sambungan
  readStoredExtensionTokenExpiry,  // baca waktu habis token tersimpan
  rememberExtensionLink,  // simpan metadata sambungan
  reconnectFixesWait,  // apakah sambung ulang memperbaiki alasan
  rememberExtensionTokenExpiry,  // simpan waktu habis token
  extensionWaitHint,  // teks petunjuk dari alasan
  parsePermissionRequired,  // urai pesan galat izin
  permissionRequiredHint,  // teks petunjuk izin situs
} from "../src/lib/extensionWaitReason.ts";  // sumber modul
import { describeAgentApply } from "../src/lib/agentApplyStatus.ts";  // tampilan kartu agen
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";  // pembentuk baris kartu agen
import { queueStatusHint } from "../src/lib/statusLabels.ts";  // petunjuk status antrean
import { clearUserBrowserState } from "../src/lib/signOutCleanup.ts";  // pembersih data browser saat keluar akun

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");  // baca file relatif terhadap tes ini

const NOW = Date.parse("2026-11-24T12:00:00Z");  // waktu patokan tes
const iso = (ms: number) => new Date(ms).toISOString();  // ubah milidetik menjadi string ISO
const PERMISSION_ERROR = "permission_required:dealls.com — Izin situs ATS belum diberikan di ekstensi.";  // pesan galat izin dengan kode dan host
const LEGACY_ERROR = "Izin situs ATS belum diberikan di ekstensi.";  // pesan galat lama tanpa kode
const PENDING_EXT = { job_type: "extension_apply", status: "pending", scheduled_at: iso(NOW + 30_000) };  // baris antrean ekstensi yang pending sebagai dasar tes

// Urai pesan izin: kode dengan host, baris lama tanpa kode, dan bukan pesan izin.
test("parsePermissionRequired: kode dengan host, baris lama tanpa kode, host rusak, dan pesan lain", () => {
  assert.deepEqual(parsePermissionRequired(PERMISSION_ERROR), { host: "dealls.com" });  // kode dengan host menghasilkan host
  assert.deepEqual(parsePermissionRequired("permission_required:www.dealls.com"), { host: "www.dealls.com" });  // awalan www dibuang
  assert.deepEqual(parsePermissionRequired("permission_required:Dealls.COM — x"), { host: "dealls.com" });  // huruf besar diubah ke kecil
  assert.deepEqual(parsePermissionRequired(LEGACY_ERROR), { host: null });  // pesan lama menghasilkan host kosong
  for (const bad of ["permission_required:", "permission_required:<b>x</b>", "permission_required:dealls.com/path", "permission_required:localhost"]) {  // kode tanpa host valid
    assert.deepEqual(parsePermissionRequired(bad), { host: null }, bad);  // hasilnya host kosong
  }
  for (const other of ["Tab lowongan ditutup sebelum pengisian selesai.", "service_worker_restarted", "", null, undefined, 7]) {  // pesan lain
    assert.equal(parsePermissionRequired(other), null, String(other));  // bukan pesan izin menghasilkan null
  }
});

// Alasan menunggu: izin, ekstensi tak terlihat, dan kasus tanpa alasan.
test("describeExtensionWait: izin, ekstensi tidak aktif (jatuh tempo terlewat 1 menit), dan keadaan lain kosong", () => {
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, error_message: PERMISSION_ERROR }, NOW), {  // baris dengan pesan izin
    extension_wait_reason: "permission_required",  // alasan izin situs diperlukan
    extension_wait_host: "dealls.com",  // host dari pesan
  });
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, error_message: LEGACY_ERROR }, NOW), {  // pesan lama tanpa kode
    extension_wait_reason: "permission_required",  // alasan izin tanpa host
    extension_wait_host: null,  // host kosong
  });
  const none = { extension_wait_reason: null, extension_wait_host: null };  // nilai kosong untuk kasus tanpa alasan
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, error_message: null }, NOW), none);  // tanpa galat tidak ada alasan
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, error_message: "Tab ditutup." }, NOW), none);  // galat lain tidak ada alasan

  const overdue = iso(NOW - NO_EXTENSION_SEEN_AFTER_MS);  // jatuh tempo sudah lewat
  assert.equal(describeExtensionWait({ ...PENDING_EXT, scheduled_at: overdue, error_message: null }, NOW).extension_wait_reason, "no_extension_seen");  // ekstensi tak terlihat
  // Pesan izin yang sudah basi tidak menang atas "tidak ada ekstensi aktif".
  assert.equal(describeExtensionWait({ ...PENDING_EXT, scheduled_at: overdue, error_message: PERMISSION_ERROR }, NOW).extension_wait_reason, "no_extension_seen");  // pesan izin lama tidak mengalahkan ekstensi tak terlihat
  assert.equal(describeExtensionWait({ ...PENDING_EXT, scheduled_at: iso(NOW - NO_EXTENSION_SEEN_AFTER_MS + 1000), error_message: null }, NOW).extension_wait_reason, null);  // jadwal belum lewat tidak ada alasan

  // Tanpa scheduled_at (baris lama yang dibaca tanpa kolom itu): tidak menebak.
  assert.equal(describeExtensionWait({ job_type: "extension_apply", status: "pending", error_message: null }, NOW).extension_wait_reason, null);  // tanpa jadwal tidak menebak
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, job_type: "apply", error_message: PERMISSION_ERROR }, NOW), none);  // bukan tugas ekstensi tidak ada alasan
  assert.deepEqual(describeExtensionWait({ ...PENDING_EXT, status: "processing", error_message: PERMISSION_ERROR }, NOW), none);  // tugas yang sedang diproses tidak ada alasan
  assert.deepEqual(describeExtensionWait(null, NOW), none);  // tanpa baris tidak ada alasan
});

// Teks petunjuk memakai bahasa awam, menyebut host dan langkah.
test("teks petunjuk: bahasa awam, menyebut host dan langkah, tanpa istilah teknis", () => {
  assert.equal(permissionRequiredHint("dealls.com"), "Ekstensi perlu izin untuk membuka dealls.com. Buka panel ekstensi Applify lalu klik Izinkan dealls.com.");  // teks lengkap dengan host
  assert.match(permissionRequiredHint(null), /^Ekstensi perlu izin untuk membuka situs lowongan ini\. Buka panel ekstensi Applify lalu klik tombol Izinkan\.$/);  // teks tanpa host tetap diawali kalimat dasar
  for (const text of [permissionRequiredHint("dealls.com"), permissionRequiredHint(null), NO_EXTENSION_SEEN_HINT]) {  // semua teks petunjuk
    assert.doesNotMatch(text, /permission|chrome\.|host permission|origin|manifest|service worker|token|—/i);  // tanpa istilah teknis
  }
  assert.equal(extensionWaitHint({ extension_wait_reason: null, extension_wait_host: null }), null);  // petunjuk dari alasan kosong tidak ada
  assert.equal(extensionWaitHint({ extension_wait_reason: "no_extension_seen", extension_wait_host: null }), NO_EXTENSION_SEEN_HINT);  // petunjuk dari alasan ekstensi tak terlihat
});

// Kartu agen: pending ekstensi yang tertahan izin menyebut host.
test("kartu agen: pending ekstensi tertahan izin menyebut host dan diberi sorotan; label tetap Menunggu Ekstensi Browser", () => {
  const view = describeAgentApply({ status: "pending", job_type: "extension_apply", error_message: PERMISSION_ERROR, scheduled_at: iso(NOW + 30_000) }, NOW);  // tampilan dari baris yang tertahan izin
  assert.equal(view.label, "Menunggu Ekstensi Browser");  // label menunggu ekstensi browser
  assert.equal(view.tone, "waiting");  // nada menunggu
  assert.equal(view.suggestEmail, false);  // tidak menyarankan surel
  assert.equal(view.waitReason, "permission_required");  // alasan izin situs diperlukan
  assert.equal(view.hint, "Ekstensi perlu izin untuk membuka dealls.com. Buka panel ekstensi Applify lalu klik Izinkan dealls.com.");  // petunjuk menyebut host

  const legacy = describeAgentApply({ status: "pending", job_type: "extension_apply", error_message: LEGACY_ERROR }, NOW);  // baris lama tanpa kode
  assert.equal(legacy.waitReason, "permission_required");  // alasan tetap izin situs
  assert.match(legacy.hint, /membuka situs lowongan ini/);  // petunjuk umum membuka situs

  const stale = describeAgentApply({ status: "pending", job_type: "extension_apply", error_message: null, scheduled_at: iso(NOW - 10 * 60_000) }, NOW);  // baris yang sudah basi
  assert.equal(stale.waitReason, "no_extension_seen");  // alasan ekstensi tak terlihat
  assert.equal(stale.hint, NO_EXTENSION_SEEN_HINT);  // petunjuk ekstensi tak terlihat
  assert.equal(stale.label, "Menunggu Ekstensi Browser");  // label tetap menunggu ekstensi
});

// Kartu agen: menunggu biasa dan tugas worker tidak berubah.
test("kartu agen: menunggu biasa dan tugas worker tidak berubah", () => {
  const plain = describeAgentApply({ status: "pending", job_type: "extension_apply", scheduled_at: iso(NOW - 30_000) }, NOW);  // menunggu biasa
  assert.equal(plain.waitReason, undefined);  // tanpa alasan menunggu
  assert.match(plain.hint, /Ekstensi akan membuka tab baru di browser kamu dan mengisi formulir di sana\. Kamu bisa melihat prosesnya/);  // petunjuk bahwa ekstensi akan membuka tab baru

  // Tugas worker (bukan ekstensi) dengan pesan serupa tidak diperlakukan sebagai izin ekstensi.
  const worker = describeAgentApply({ status: "pending", job_type: "apply", error_message: PERMISSION_ERROR, scheduled_at: iso(NOW - 60 * 60_000) }, NOW);  // tugas worker dengan pesan serupa
  assert.equal(worker.waitReason, undefined);  // tanpa alasan menunggu
  assert.equal(worker.label, "Menunggu agen");  // label menunggu agen

  // Status lain tidak memakai alasan menunggu.
  assert.equal(describeAgentApply({ status: "processing", job_type: "extension_apply", error_message: PERMISSION_ERROR }, NOW).waitReason, undefined);  // status diproses tidak punya alasan
  assert.equal(describeAgentApply({ status: "failed", job_type: "extension_apply", error_message: PERMISSION_ERROR }, NOW).waitReason, undefined);  // status gagal tidak punya alasan
});

// Panel antrean: pesan izin ikut tampil lewat pesan galat.
test("queueStatusHint (panel antrean): pesan izin ikut tampil lewat error_message, tanpa mengubah tanda tangan lama", () => {
  assert.equal(  // hasil petunjuk untuk pending ekstensi dengan galat izin
    queueStatusHint("pending", "extension_apply", PERMISSION_ERROR),  // argumen jenis tugas, status, dan galat
    "Ekstensi perlu izin untuk membuka dealls.com. Buka panel ekstensi Applify lalu klik Izinkan dealls.com.",  // teks yang diharapkan
  );
  assert.match(queueStatusHint("pending", "extension_apply", null), /Ekstensi akan membuka tab baru di browser kamu/);  // tanpa galat petunjuk umum
  assert.match(queueStatusHint("pending", "extension_apply", null, null, null, { scheduledAt: iso(NOW - 20 * 60_000), now: NOW }), /Ekstensi Applify belum mengambil tugas ini/);  // tanpa galat dan tanpa jadwal petunjuk umum
  assert.match(queueStatusHint("pending", "apply", PERMISSION_ERROR), /Agen akan mengerjakannya/);  // tugas worker tidak memakai petunjuk izin
});

// Pembentuk baris meneruskan scheduled_at dan layanan memilih kolom itu.
test("buildAgentApplyRows meneruskan scheduled_at tugas antrean, dan layanan membacanya dari database", () => {
  const rows = buildAgentApplyRows(  // bentuk baris dari dua tugas antrean
    [
      {
        id: "q1",  // id tugas
        job_type: "extension_apply",  // jenis ekstensi
        status: "pending",  // status pending
        error_message: PERMISSION_ERROR,  // galat izin
        scheduled_at: "2026-11-24T12:00:30Z",  // jadwal tugas
        created_at: "2026-11-24T11:50:00Z",  // waktu dibuat
        payload: { approval_request_id: "a1" },  // payload menunjuk persetujuan
      },
      { id: "q2", job_type: "apply", status: "pending", error_message: null, created_at: "2026-11-24T11:50:00Z", payload: { approval_request_id: "a2" } },  // tugas kedua tanpa jadwal
    ],
    [],  // tanpa log
    []  // tanpa riwayat
  );
  assert.equal(rows.a1.scheduled_at, "2026-11-24T12:00:30Z");  // jadwal diteruskan
  assert.equal("scheduled_at" in rows.a2, false);  // tugas tanpa jadwal tidak membawa kunci itu
  assert.match(read("../src/services/emailApplyService.ts"), /const QUEUE_COLUMNS = "id, job_type, status, error_message, scheduled_at, created_at, payload"/);  // layanan membaca kolom scheduled_at
});

// Komponen kartu menampilkan petunjuk alasan tanpa innerHTML.
test("komponen kartu menyorot petunjuk alasan tanpa innerHTML", () => {
  const card = read("../src/components/AgentApplyStatus.tsx");  // baca sumber kartu
  assert.match(card, /data-testid="extension-wait-hint"/);  // penanda uji untuk petunjuk
  assert.match(card, /view\.waitReason/);  // memakai alasan menunggu dari tampilan
  assert.doesNotMatch(card, /dangerouslySetInnerHTML/);  // tidak memakai dangerouslySetInnerHTML
});

// OTO-12 (1 Desember 2026): token ekstensi habis (401) membuat tugas extension_apply diam di pending tanpa penjelasan.
// Token tersimpan yang sudah habis memberi alasan token habis.
test("OTO-12: token tersimpan yang sudah habis memberi alasan token_expired, menang atas izin dan lima menit", () => {
  const fresh = { job_type: "extension_apply", status: "pending", error_message: PERMISSION_ERROR, scheduled_at: iso(NOW - 10 * 60_000) };  // baris ekstensi pending sebagai dasar
  assert.deepEqual(describeExtensionWait(fresh, NOW, NOW - 1), { extension_wait_reason: "token_expired", extension_wait_host: null });  // token habis sebelum sekarang
  assert.equal(describeExtensionWait(fresh, NOW, NOW + 60_000).extension_wait_reason, "no_extension_seen");  // token belum habis tidak ada alasan itu
  assert.equal(describeExtensionWait(fresh, NOW, null).extension_wait_reason, "no_extension_seen");  // tanpa data token tidak ada alasan itu
  assert.equal(describeExtensionWait({ ...fresh, status: "processing" }, NOW, NOW - 1).extension_wait_reason, null);  // status diproses tidak ada alasan
  assert.equal(describeExtensionWait({ ...fresh, job_type: "auto_apply" }, NOW, NOW - 1).extension_wait_reason, null);  // jenis tugas lain tidak ada alasan
  assert.equal(extensionWaitHint({ extension_wait_reason: "token_expired", extension_wait_host: null }), TOKEN_EXPIRED_HINT);  // petunjuk token habis dari alasan
  assert.equal(reconnectFixesWait("token_expired"), true);  // token habis diperbaiki sambung ulang
  assert.equal(reconnectFixesWait("no_extension_seen"), true);  // ekstensi tak terlihat diperbaiki sambung ulang
  assert.equal(reconnectFixesWait("permission_required"), false);  // izin situs tidak diperbaiki sambung ulang
  for (const text of [TOKEN_EXPIRED_HINT, NO_EXTENSION_SEEN_HINT]) {  // dua teks petunjuk sambung ulang
    assert.doesNotMatch(text, /permission|chrome\.|host permission|origin|manifest|service worker|token|401|—/i);  // tanpa istilah teknis
    // UAT-048: tombol sambung ulang ada di kartu persetujuan, bukan lagi perjalanan ke Pengaturan.
    assert.match(text, /Hubungkan ulang ekstensi/);  // teks mengarahkan hubungkan ulang ekstensi
  }
});

// Simpan dan baca waktu habis token di penyimpanan browser dengan aman.
test("OTO-12: simpan dan baca waktu habis token di penyimpanan browser, aman saat penyimpanan tidak ada atau rusak", () => {
  const g = globalThis as { localStorage?: unknown };  // akses ke globalThis
  const prev = g.localStorage;  // simpan localStorage asli
  const data = new Map<string, string>();  // penyimpanan tiruan berbasis Map
  g.localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };  // pasang localStorage tiruan
  try {  // pemulihan dijamin di blok finally
    rememberExtensionTokenExpiry("2026-12-01T08:00:00Z");  // simpan waktu habis token valid
    assert.equal(data.get(EXTENSION_TOKEN_EXPIRY_KEY), "2026-12-01T08:00:00.000Z");  // nilai tersimpan sama dengan masukan
    assert.equal(readStoredExtensionTokenExpiry(), Date.parse("2026-12-01T08:00:00Z"));  // pembacaan menghasilkan epoch milidetik
    const row = { job_type: "extension_apply", status: "pending", scheduled_at: iso(NOW) };  // baris pending ekstensi
    assert.equal(describeExtensionWait(row, Date.parse("2026-12-01T09:00:00Z")).extension_wait_reason, "token_expired");  // tugas dinilai habis token memakai nilai tersimpan
    rememberExtensionTokenExpiry("bukan tanggal");  // tanggal tidak valid tidak disimpan
    assert.equal(data.has(EXTENSION_TOKEN_EXPIRY_KEY), false);  // kunci tetap tidak ada
    data.set(EXTENSION_TOKEN_EXPIRY_KEY, "rusak");  // nilai rusak di penyimpanan
    assert.equal(readStoredExtensionTokenExpiry(), null);  // pembacaan menghasilkan null
    g.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => undefined };  // penyimpanan memblokir akses
    assert.equal(readStoredExtensionTokenExpiry(), null);  // pembacaan tetap null
    assert.doesNotThrow(() => rememberExtensionTokenExpiry("2026-12-01T08:00:00Z"));  // penyimpanan tidak melempar galat
  } finally {
    if (prev === undefined) delete g.localStorage;  // pulihkan localStorage semula
    else g.localStorage = prev;  // atau hapus bila semula tidak ada
  }
});

// Kartu menawarkan tombol sambung ulang di tempat.
test("UAT-048: kartu menawarkan tombol sambung ulang di tempat (bukan tautan ke Pengaturan), dan kartu Pengaturan menyimpan waktu habis token", () => {
  const card = read("../src/components/AgentApplyStatus.tsx");  // baca sumber kartu
  assert.match(card, /<ExtensionReconnectButton/);  // kartu memakai tombol sambung ulang
  assert.match(card, /reconnectFixesWait\(view\.waitReason\)/);  // tombol hanya untuk alasan yang diperbaiki sambung ulang
  assert.doesNotMatch(card, /data-testid="extension-reconnect-link"/, "tautan ke Pengaturan hanya muncul sebagai cadangan di dalam tombol");  // tautan lama tidak lagi ada di kartu
  const button = read("../src/components/ExtensionReconnectButton.tsx");  // baca sumber tombol
  assert.match(button, /data-testid="extension-reconnect-button"/);  // penanda uji tombol
  assert.match(button, /data-testid="extension-reconnect-link"/);  // penanda uji tautan cadangan
  assert.match(button, /to="\/settings"/);  // tautan cadangan ke halaman Pengaturan
  assert.match(button, /connectExtension\(browserLinkDeps\(/);  // tombol memakai fungsi sambung dengan dependensi browser
  const settings = read("../src/components/ExtensionConnectCard.tsx");  // baca sumber kartu Pengaturan
  // Waktu habis token dicatat lewat connectExtension (rememberExpiry) dan saat token dicabut.
  assert.match(read("../src/lib/extensionLink.ts"), /deps\.rememberExpiry\(minted\.expiresAt\)/);  // waktu habis token dicatat lewat fungsi sambung
  assert.match(settings, /rememberExtensionTokenExpiry\(new Date\(\)\.toISOString\(\)\)/);  // kartu Pengaturan ikut mencatat waktu habis token
});

// UAT-048 (3 Des 2026): insiden Lever Insider One, tugas extension_apply pending ~10 menit sesudah token habis.
const LEVER_ROW = {  // baris antrean asli sebagai dasar
  id: "5e0f8a4c-61d2-4d6e-9a3b-0c7d41b2f9aa",  // id tugas
  user_id: "0b9d1c7e-33aa-4f29-8d55-2a6c9e4b7f10",  // id pengguna
  job_type: "extension_apply",  // jenis ekstensi
  status: "pending",  // status pending
  created_at: iso(NOW - 10 * 60_000),  // dibuat sepuluh menit lalu
  processed_at: null as string | null,  // belum diproses
};

// Baris antrean asli tanpa jadwal yang pending lebih dari 60 detik menjadi ekstensi tak terlihat.
test("UAT-048: baris antrean asli (tanpa scheduled_at) pending lebih dari 60 detik menjadi ekstensi belum mengambil tugas", () => {
  assert.equal(NO_EXTENSION_SEEN_AFTER_MS, 60_000);  // batas 60 detik
  const at = (ms: number) => describeExtensionWait({ ...LEVER_ROW, created_at: iso(NOW - ms) }, NOW, null, null).extension_wait_reason;  // helper umur tugas menjadi alasan
  assert.equal(at(59_000), null);  // 59 detik belum ada alasan
  assert.equal(at(60_000), "no_extension_seen");  // 60 detik menjadi ekstensi tak terlihat
  assert.equal(at(10 * 60_000), "no_extension_seen");  // sepuluh menit tetap ekstensi tak terlihat
  // Kartu persetujuan membaca created_at sebagai queue_created_at.
  assert.equal(describeExtensionWait({ job_type: "extension_apply", status: "pending", queue_created_at: LEVER_ROW.created_at }, NOW, null, null).extension_wait_reason, "no_extension_seen");  // kartu persetujuan membaca created_at sebagai waktu antrean
  // Bukan pending, atau bukan tugas ekstensi: tidak ada alasan.
  assert.equal(describeExtensionWait({ ...LEVER_ROW, status: "processing" }, NOW, null, null).extension_wait_reason, null);  // bukan pending tidak ada alasan
  assert.equal(describeExtensionWait({ ...LEVER_ROW, job_type: "apply" }, NOW, null, null).extension_wait_reason, null);  // bukan tugas ekstensi tidak ada alasan
  // scheduled_at menang atas created_at: tugas yang dijadwalkan nanti belum terlambat.
  assert.equal(describeExtensionWait({ ...LEVER_ROW, scheduled_at: iso(NOW + 30_000) }, NOW, null, null).extension_wait_reason, null);  // jadwal menang atas waktu dibuat
});

// Sesudah ekstensi menjawab ack, ekstensi diberi satu menit sejak ack.
test("UAT-048: sesudah ekstensi menjawab ack, ekstensi diberi satu menit penuh sebelum peringatan muncul lagi", () => {
  const ackNow = NOW - 5_000;  // ack lima detik lalu
  assert.equal(describeExtensionWait(LEVER_ROW, NOW, null, ackNow).extension_wait_reason, null);  // sesudah ack tidak ada alasan
  assert.equal(describeExtensionWait(LEVER_ROW, ackNow + NO_EXTENSION_SEEN_AFTER_MS, null, ackNow).extension_wait_reason, "no_extension_seen");  // satu menit sesudah ack baru ada alasan
  // Ack lama (sebelum tugas dibuat) tidak menggeser patokan.
  assert.equal(describeExtensionWait(LEVER_ROW, NOW, null, NOW - 3 * 60 * 60_000).extension_wait_reason, "no_extension_seen");  // ack lama sebelum tugas tidak menggeser patokan
});

// Teks kartu asli tetap dan kartu persetujuan memakai alasan yang sama.
test("UAT-048: teks kartu asli sambungan habis tetap, dan kartu persetujuan memakai alasan baru untuk tugas yang diam lebih dari satu menit", () => {
  const view = describeAgentApply({ ...LEVER_ROW, queue_created_at: LEVER_ROW.created_at, error_message: null } as never, NOW);  // tampilan dari baris asli
  assert.equal(view.label, "Menunggu Ekstensi Browser");  // label menunggu ekstensi browser
  assert.equal(view.waitReason, "no_extension_seen");  // alasan ekstensi tak terlihat
  assert.equal(view.hint, NO_EXTENSION_SEEN_HINT);  // petunjuk baku
  assert.match(view.hint, /belum tersambung atau Chrome\/Edge belum berjalan/);  // petunjuk menyebut sambungan atau browser belum berjalan
  // Token habis menang, dan teksnya masih diawali kalimat yang dikenal responden pada insiden.
  const expired = describeExtensionWait(LEVER_ROW, NOW, NOW - 1, null);  // token habis menang atas ekstensi tak terlihat
  assert.equal(expired.extension_wait_reason, "token_expired");  // alasan token habis
  assert.match(extensionWaitHint(expired) ?? "", /^Sambungan ekstensi Applify sudah habis masa berlakunya/);  // petunjuk diawali kalimat sambungan ekstensi
});

// Metadata sambungan hanya akun dan waktu, bukan token, dan aman saat penyimpanan rusak.
test("UAT-048: metadata sambungan hanya akun dan waktu (bukan token), aman saat penyimpanan rusak, dan hilang saat keluar akun", () => {
  const g = globalThis as { localStorage?: unknown };  // akses ke globalThis
  const prev = g.localStorage;  // simpan localStorage asli
  const data = new Map<string, string>();  // penyimpanan tiruan berbasis Map
  g.localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };  // pasang localStorage tiruan
  try {
    assert.equal(readExtensionLink(), null);  // awalnya kosong
    rememberExtensionLink(LEVER_ROW.user_id, NOW);  // simpan metadata untuk akun
    assert.deepEqual(readExtensionLink(), { userId: LEVER_ROW.user_id, ackedAt: iso(NOW) });  // metadata berisi akun dan waktu ack
    assert.equal(readExtensionAckAt(LEVER_ROW.user_id), NOW);  // ack untuk akun itu terbaca
    assert.equal(readExtensionAckAt("akun-lain"), null, "ack akun lain tidak dihitung");  // ack akun lain tidak terbaca
    assert.doesNotMatch(String(data.get(EXTENSION_LINK_KEY)), /ext_tok_v1/);  // isi penyimpanan tidak memuat token
    rememberExtensionLink("", NOW);  // akun kosong tidak menimpa
    assert.equal(readExtensionLink()?.userId, LEVER_ROW.user_id, "tanpa akun tidak menimpa");  // metadata lama tetap
    data.set(EXTENSION_LINK_KEY, "{bukan json");  // data rusak bukan JSON
    assert.equal(readExtensionLink(), null);  // pembacaan null
    data.set(EXTENSION_LINK_KEY, JSON.stringify({ userId: "x", ackedAt: "bukan-tanggal" }));  // bentuk data salah
    assert.equal(readExtensionLink(), null);  // pembacaan null
    rememberExtensionLink(LEVER_ROW.user_id, NOW);  // simpan ulang metadata
    clearUserBrowserState(null, { length: data.size, key: (i) => [...data.keys()][i] ?? null, removeItem: (k) => void data.delete(k) });  // pembersih keluar akun
    assert.equal(readExtensionLink(), null, "keluar akun menghapus metadata sambungan");  // metadata terhapus saat keluar akun
    g.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };  // penyimpanan memblokir akses
    assert.doesNotThrow(() => rememberExtensionLink(LEVER_ROW.user_id, NOW));  // simpan tidak melempar galat
    assert.equal(readExtensionLink(), null);  // baca null
    assert.doesNotThrow(() => clearExtensionLink());  // hapus tidak melempar galat
  } finally {
    if (prev === undefined) delete g.localStorage;  // pulihkan localStorage semula
    else g.localStorage = prev;  // atau hapus bila semula tidak ada
  }
});

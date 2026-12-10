// Tes unit + pembaca-source untuk src/lib/extensionLink.ts (jembatan halaman web ke ekstensi browser lewat window.postMessage: titip token, ping, sambung, dan pembaruan senyap) beserta komponen yang memakainya.
// Jenis tes: unit test protokol async berbasis event & timer tiruan (`FakeHost` yang mengimplementasikan antarmuka OOP `BridgeHost`, dan `fakeTimer`), ditambah tes pembaca teks source untuk jaminan keamanan token dan pemasangan komponen.
// Jalankan: `node --test tests/extensionLink.test.ts`. Ekstensi dan `window` diganti objek palsu sehingga tidak membutuhkan browser Chrome/Edge sungguhan dan waktu timeout 3 detik bisa diuji seketika.
// Perbandingan Laravel (Applify tidak memakai PHP): setara unit test PHPUnit/Pest klien layanan pihak ketiga memakai `Http::fake` dan `Carbon::setTestNow`, ditambah arch test larangan kebocoran token ke log/penyimpanan.
import { readFileSync } from "node:fs"; // baca isi file source TypeScript/TSX dari disk untuk audit keamanan & wiring
import { test } from "node:test"; // runner tes bawaan Node.js (mirip Pest/PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // modul asersi ketat tanpa koersi tipe (setara assertSame di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import {
  EXT_ACK_TIMEOUT_MS, // batas waktu tunggu balasan ACK ekstensi (3000 ms)
  EXT_BRIDGE_ACK, // tipe pesan balasan penerimaan token dari ekstensi
  EXT_BRIDGE_HELLO, // tipe pesan balasan ping dari ekstensi berisi versi & status sambungan
  EXT_BRIDGE_PING, // tipe pesan sapaan dari halaman web untuk mengecek keberadaan ekstensi
  EXT_BRIDGE_TOKEN, // tipe pesan pengiriman token autentikasi ke ekstensi lewat origin sendiri
  EXT_RENEW_BEFORE_MS, // ambang sisa masa berlaku token (60 menit) sebelum pembaruan senyap dipicu
  EXT_RENEW_RETRY_MS, // jeda minimum (5 menit) sebelum pembaruan senyap dicoba ulang sesudah gagal
  EXTENSION_NOT_REACHED_TEXT, // teks petunjuk bila ekstensi tidak merespons jembatan postMessage
  EXTENSION_RECONNECT_FAILED_TEXT, // teks cadangan bila tombol sambung ulang di tempat gagal menjangkau ekstensi
  connectExtension, // orkestrator async: buat token di backend, titip ke ekstensi, dan tangani fallback manual
  pingExtension, // pemeriksa keberadaan & status sambungan ekstensi tanpa mengirim token
  pushTokenToExtension, // pengirim token lewat window.postMessage dengan validasi origin, source, dan nonce
  renewExtensionIfNeeded, // pembaruan token senyap di latar belakang ketika mendekati kedaluwarsa
  resetExtensionLinkState, // pembersih state in-flight/cooldown antartes agar tiap kasus terisolasi
  shouldRenewExtensionToken, // fungsi murni penentu apakah token akun saat ini sudah waktunya diperbarui
  type BridgeHost, // antarmuka abstraksi objek window untuk dependency injection
  type BridgeMessageEventLike, // antarmuka minimal objek MessageEvent dari postMessage
  type ConnectDeps, // kontrak dependensi suntikan untuk connectExtension
  type PingResult, // tipe hasil pingExtension
  type PushResult, // tipe hasil pushTokenToExtension
  type RenewDeps, // kontrak dependensi suntikan untuk renewExtensionIfNeeded
} from "../src/lib/extensionLink.ts"; // modul utama jembatan web-ke-ekstensi
import { EXTENSION_INSTALL_STEPS, EXTENSION_TOKEN_TTL_SECONDS } from "../src/lib/extensionConnect.ts"; // langkah pemasangan dan masa berlaku token (8 jam)

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8"); // helper baca file source relatif terhadap direktori tes

// Fixture konstanta tetap untuk seluruh tes (dipalsukan agar tidak memanggil backend autentikasi nyata).
const ORIGIN = "https://applify-smart-job-applications.vercel.app"; // origin produksi halaman web Applify
const NOW = Date.parse("2026-12-03T10:00:00Z"); // waktu acuan tetap (epoch ms) agar hitungan TTL deterministik
const iso = (ms: number) => new Date(ms).toISOString(); // konverter epoch ms menjadi string ISO-8601
const USER = "0b9d1c7e-33aa-4f29-8d55-2a6c9e4b7f10"; // UUID akun pengguna sintetis
// Bentuk token asli dari POST /api/extension/token (ext_tok_v1.<payload>.<signature>).
const TOKEN = "ext_tok_v1.eyJ1IjoiMGI5ZDFjN2UiLCJ2IjoyfQ.k3jHq9Wl0Xc2VnB8mYtRzA5dUe"; // token palsu meniru format token ekstensi resmi
const NONCE = "n-test-0001-abcd"; // nonce acak tiruan untuk mencocokkan permintaan dan balasan ACK/HELLO

// Mock OOP `FakeHost` mengimplementasikan antarmuka `BridgeHost`: menggantikan `window` browser agar `postMessage` dan listener dapat diuji deterministik tanpa DOM/ekstensi nyata.
class FakeHost implements BridgeHost {
  location = { origin: ORIGIN }; // origin tiruan milik halaman sendiri
  listeners: ((e: BridgeMessageEventLike) => void)[] = []; // daftar pendengar event "message" yang sedang aktif
  posted: { message: any; targetOrigin: string }[] = []; // rekaman seluruh panggilan postMessage beserta targetOrigin-nya
  /** Dipanggil saat halaman memposting pesan: tiruan ekstensi menjawab di sini. */
  onPost: ((message: any) => void) | null = null; // hook simulasi jawaban ekstensi sesaat sesudah halaman mengirim pesan
  addEventListener(_t: "message", fn: (e: BridgeMessageEventLike) => void) { // daftarkan pendengar pesan masuk
    this.listeners.push(fn); // simpan fungsi callback ke daftar pendengar
  }
  removeEventListener(_t: "message", fn: (e: BridgeMessageEventLike) => void) { // lepas pendengar agar tidak bocor memori sesudah selesai
    this.listeners = this.listeners.filter((l) => l !== fn); // saring keluar callback yang dilepas memakai Array.filter
  }
  postMessage(message: unknown, targetOrigin: string) { // rekam pesan keluar lalu pemicu simulasi balasan ekstensi
    this.posted.push({ message, targetOrigin }); // catat payload dan targetOrigin untuk diverifikasi tes
    this.onPost?.(message); // jalankan handler simulasi ekstensi bila disetel
  }
  emit(over: Partial<BridgeMessageEventLike> & { data: unknown }) { // pancarkan event pesan masuk ke semua pendengar aktif
    const event: BridgeMessageEventLike = { source: this, origin: ORIGIN, ...over }; // bangun event dengan default source & origin sah (bisa ditimpa untuk uji serangan)
    for (const l of [...this.listeners]) l(event); // salin array sebelum iterasi agar aman bila listener melepas dirinya sendiri
  }
}

// Mock `fakeTimer`: menggantikan `setTimeout`/`clearTimeout` asli supaya timeout 3000 ms dapat dipicu instan dengan `fire()` tanpa menunggu waktu nyata.
function fakeTimer() {
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = []; // daftar timer yang pernah didaftarkan
  return {
    timers, // ekspos daftar timer untuk mengecek durasi ms
    setTimer: (fn: () => void, ms: number) => { // tiruan setTimeout
      const t = { fn, ms, cleared: false }; // buat catatan timer baru
      timers.push(t); // simpan ke daftar
      return t; // kembalikan handle timer
    },
    clearTimer: (h: unknown) => { // tiruan clearTimeout
      (h as { cleared: boolean }).cleared = true; // tandai timer dibatalkan agar tidak ikut dieksekusi fire()
    },
    fire: () => timers.filter((t) => !t.cleared).forEach((t) => t.fn()), // picu seluruh timer yang masih aktif seketika
  };
}

// Menjamin: `pushTokenToExtension` mengirim token hanya ke `targetOrigin` halaman sendiri (bukan `"*"`), mengembalikan `{ status: "connected", version }` saat ACK `ok: true` diterima, dan melepas listener event.
// Kenapa penting: mencegah kebocoran token autentikasi ke origin asing lewat wildcard `"*"` dan mencegah kebocoran memori listener di `window`.
// Input: `FakeHost` yang membalas `EXT_BRIDGE_ACK` dengan `ok: true` dan `version: "0.1.36"`.
// Harapan: hasil `{ status: "connected", version: "0.1.36" }`, `targetOrigin === ORIGIN` (bukan `"*"`), dan `host.listeners.length === 0`.
test("pushTokenToExtension: token hanya diposting ke origin halaman sendiri, ack ok berarti tersambung, pendengar dilepas", async () => {
  const host = new FakeHost(); // inisialisasi host tiruan
  host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: m.nonce, ok: true, version: "0.1.36" } }); // ekstensi palsu langsung membalas ACK sukses dengan nonce cocok
  const res = await pushTokenToExtension(TOKEN, host, { nonce: NONCE }); // kirim token ke ekstensi via postMessage
  assert.deepEqual(res, { status: "connected", version: "0.1.36" }); // memastikan status tersambung beserta versi ekstensi dikembalikan
  assert.deepEqual(host.posted, [{ message: { type: EXT_BRIDGE_TOKEN, token: TOKEN, nonce: NONCE }, targetOrigin: ORIGIN }]); // memastikan pesan membawa token & nonce tepat ke origin halaman sendiri
  assert.notEqual(host.posted[0].targetOrigin, "*"); // memastikan targetOrigin tidak pernah memakai wildcard "*"
  assert.equal(host.listeners.length, 0, "pendengar dilepas"); // memastikan event listener dilepas rapi setelah ACK diterima
});

// Menjamin: ACK gagal (`ok: false`) meneruskan kode galat pendek yang dikenal (`invalid_token`, `extension_unavailable`), sedangkan pesan bebas/asing atau `undefined` dinormalisasi ke `"save_failed"`.
// Kenapa penting: mencegah teks mentah/token dari error ekstensi bocor ke UI atau log error, sambil tetap memberi kode galat terstruktur.
// Input: empat nilai `error` ACK (`"invalid_token"`, `"extension_unavailable"`, pesan panjang berisi format token, dan `undefined`).
// Harapan: dua kode baku diteruskan utuh; dua lainnya dipetakan aman menjadi `"save_failed"`.
test("pushTokenToExtension: ack gagal membawa kode pendek yang dikenal; kode asing menjadi save_failed", async () => {
  for (const [sent, expected] of [ // matriks pasangan kode error dari ekstensi dan kode aman yang diharapkan
    ["invalid_token", "invalid_token"], // kode baku token tidak valid
    ["extension_unavailable", "extension_unavailable"], // kode baku ekstensi tidak tersedia
    ["Format token tidak valid ext_tok_v1.abc", "save_failed"], // pesan bebas yang mengandung teks token harus diganti kode aman
    [undefined, "save_failed"], // error kosong jatuh ke save_failed
  ] as const) {
    const host = new FakeHost(); // host baru per iterasi
    host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: m.nonce, ok: false, error: sent } }); // ekstensi palsu membalas ACK gagal
    assert.deepEqual(await pushTokenToExtension(TOKEN, host, { nonce: NONCE }), { status: "rejected", error: expected }); // memastikan hasil rejected selalu memakai kode galat yang aman
  }
});

// Menjamin: bila tidak ada balasan ACK dalam batas waktu 3000 ms, `pushTokenToExtension` menyelesaikan promise sebagai `{ status: "no_extension" }` dan melepas listener.
// Kenapa penting: menghindari tombol "Hubungkan Ekstensi" menggantung selamanya saat ekstensi belum dipasang, sehingga pengguna langsung diarahkan ke jalur cadangan salin-tempel.
// Input: `FakeHost` tanpa balasan dan `fakeTimer()` yang dipicu lewat `fire()`.
// Harapan: konstanta `EXT_ACK_TIMEOUT_MS === 3000`, timer terdaftar 3000 ms, hasil `{ status: "no_extension" }`, dan listener dilepas.
test("pushTokenToExtension: tanpa jawaban dalam ~3 detik berarti ekstensi tidak ada (kembali ke salin tempel)", async () => {
  assert.equal(EXT_ACK_TIMEOUT_MS, 3000); // memastikan konstanta timeout tetap 3 detik
  const host = new FakeHost(); // host diam (ekstensi tidak terpasang)
  const timer = fakeTimer(); // timer terkendali untuk memicu timeout seketika
  const pending = pushTokenToExtension(TOKEN, host, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer }); // mulai pengiriman token tanpa balasan
  assert.equal(timer.timers[0].ms, 3000); // memastikan timer dipasang tepat 3000 ms
  timer.fire(); // picu waktu habis
  assert.deepEqual(await pending, { status: "no_extension" }); // memastikan hasilnya no_extension untuk fallback salin-tempel
  assert.equal(host.listeners.length, 0); // memastikan listener dilepas saat timeout terjadi
});

// Menjamin: pesan palsu/spoofing yang berasal dari `source` berbeda, `origin` asing (`https://evil.example`), `nonce` salah, tipe pesan lain, atau payload rusak (`null`/array) seluruhnya diabaikan.
// Kenapa penting: mencegah skrip iframe/tab asing memalsukan balasan ACK `ok: true` untuk mengelabui status koneksi ekstensi.
// Input: 7 pesan `emit()` tidak sah sebelum `timer.fire()`.
// Harapan: listener masih menunggu sesudah semua pesan palsu, lalu selesai sebagai `no_extension` saat timer habis.
test("pushTokenToExtension: ack dari sumber lain, origin lain, nonce lain, atau tipe lain diabaikan", async () => {
  const host = new FakeHost(); // host tiruan
  const timer = fakeTimer(); // timer palsu
  const pending = pushTokenToExtension(TOKEN, host, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer }); // mulai menunggu ACK
  host.emit({ source: {}, data: { type: EXT_BRIDGE_ACK, nonce: NONCE, ok: true } }); // ditolak: event.source bukan window sendiri
  host.emit({ origin: "https://evil.example", data: { type: EXT_BRIDGE_ACK, nonce: NONCE, ok: true } }); // ditolak: origin penyerang
  host.emit({ data: { type: EXT_BRIDGE_ACK, nonce: "n-lain-0000-0000", ok: true } }); // ditolak: nonce tidak cocok
  host.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: NONCE, ok: true } }); // ditolak: tipe pesan HELLO bukan ACK
  host.emit({ data: { type: EXT_BRIDGE_TOKEN, token: TOKEN, nonce: NONCE } }); // ditolak: gema pesan TOKEN sendiri
  host.emit({ data: null }); // ditolak: payload null
  host.emit({ data: [EXT_BRIDGE_ACK] }); // ditolak: payload array bukan objek
  assert.equal(host.listeners.length, 1, "belum selesai"); // memastikan ketujuh pesan palsu diabaikan dan promise masih menunggu
  timer.fire(); // picu timeout
  assert.deepEqual(await pending, { status: "no_extension" }); // memastikan akhirnya jatuh ke no_extension
});

// Menjamin: bila dipanggil tanpa objek `window` (`null`) atau dengan token kosong `""`, `pushTokenToExtension` langsung mengembalikan `no_extension` tanpa memanggil `postMessage`.
// Kenapa penting: aman dipanggil di lingkungan SSR/Node maupun saat token gagal diterbitkan.
// Input: `host = null` dan `token = ""`.
// Harapan: keduanya mengembalikan `{ status: "no_extension" }` dan `host.posted` tetap kosong `[]`.
test("pushTokenToExtension: tanpa window atau token kosong langsung no_extension tanpa memposting apa pun", async () => {
  assert.deepEqual(await pushTokenToExtension(TOKEN, null), { status: "no_extension" }); // memastikan tanpa host langsung kembali no_extension
  const host = new FakeHost(); // host tiruan untuk memantau postMessage
  assert.deepEqual(await pushTokenToExtension("", host), { status: "no_extension" }); // memastikan token kosong tidak pernah dikirim ke postMessage
  assert.deepEqual(host.posted, []); // memastikan nol pesan diposting
});

// Menjamin: `pingExtension` membaca keberadaan, status koneksi, dan versi dari balasan `HELLO` tanpa pernah menyertakan token pada pesan `PING`, serta mengembalikan `present: false` bila timeout atau tanpa window.
// Kenapa penting: pengecekan status ekstensi di halaman Pengaturan dan background keeper tidak boleh membocorkan token autentikasi ke `postMessage`.
// Input: 3 `FakeHost` (tersambung penuh, hanya hadir tanpa connected/version, diam/timeout) dan `null`.
// Harapan: hasil `{ present, connected, version }` akurat untuk tiap kasus, dan pesan `PING` tidak mengandung `ext_tok_v1`.
test("pingExtension: hello membawa status sambungan; tanpa jawaban berarti ekstensi tidak ada; ping tidak membawa token", async () => {
  const host = new FakeHost(); // ekstensi terpasang dan sudah tersambung
  host.onPost = (m) => host.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: m.nonce, version: "0.1.36", connected: true } }); // balas HELLO lengkap
  assert.deepEqual(await pingExtension(host, { nonce: NONCE }), { present: true, connected: true, version: "0.1.36" }); // memastikan status hadir, tersambung, dan versi terbaca
  assert.deepEqual(host.posted[0], { message: { type: EXT_BRIDGE_PING, nonce: NONCE }, targetOrigin: ORIGIN }); // memastikan pesan keluar adalah PING ke origin sendiri
  assert.doesNotMatch(JSON.stringify(host.posted), /ext_tok_v1/); // memastikan ping sama sekali tidak membawa token rahasia

  const bare = new FakeHost(); // ekstensi terpasang tetapi belum pernah dihubungkan
  bare.onPost = (m) => bare.emit({ data: { type: EXT_BRIDGE_HELLO, nonce: m.nonce } }); // balas HELLO minimal tanpa connected/version
  assert.deepEqual(await pingExtension(bare, { nonce: NONCE }), { present: true, connected: false, version: null }); // memastikan nilai bawaan connected:false dan version:null

  const silent = new FakeHost(); // ekstensi tidak terpasang / tidak menjawab
  const timer = fakeTimer(); // timer palsu
  const p = pingExtension(silent, { nonce: NONCE, setTimer: timer.setTimer, clearTimer: timer.clearTimer }); // kirim ping tanpa balasan
  timer.fire(); // picu timeout
  assert.deepEqual(await p, { present: false, connected: false, version: null }); // memastikan timeout menghasilkan present:false
  assert.deepEqual(await pingExtension(null), { present: false, connected: false, version: null }); // memastikan tanpa window aman mengembalikan present:false
});

// ---------- connectExtension ----------

// Mock factory `connectDeps`: menyuntikkan dependensi async (`mint`, `push`, `rememberExpiry`, `rememberAck`) dan merekam urutan eksekusi ke `log` tanpa menyentuh API/localStorage nyata.
function connectDeps(push: PushResult, over: Partial<ConnectDeps> = {}) {
  const log: string[] = []; // daftar jejak urutan langkah untuk verifikasi alur
  const deps: ConnectDeps = { // objek dependensi lengkap untuk connectExtension
    userId: USER, // ID pengguna yang sedang login
    mint: async () => { // tiruan panggilan POST /api/extension/token
      log.push("mint"); // catat tahap pembuatan token
      return { token: TOKEN, expiresAt: iso(NOW + EXTENSION_TOKEN_TTL_SECONDS * 1000), scope: "extension:apply" }; // kembalikan token sintetis berlaku 8 jam
    },
    push: async (token) => { // tiruan pengiriman token ke jembatan ekstensi
      log.push(`push:${token === TOKEN ? "token" : "lain"}`); // catat bahwa token yang dikirim cocok
      return push; // kembalikan hasil simulasi (connected/no_extension/rejected)
    },
    rememberExpiry: (e) => log.push(`expiry:${e}`), // tiruan penyimpanan metadata waktu habis token
    rememberAck: (u) => log.push(`ack:${u}`), // tiruan pencatatan akun yang berhasil menerima ACK ekstensi
    ...over, // izinkan tes menimpa dependensi tertentu (mis. gagal mint)
  };
  return { deps, log }; // kembalikan dependensi beserta catatan urutan panggilan
}

// Menjamin: saat ekstensi membalas `connected`, `connectExtension` menjalankan urutan `mint -> rememberExpiry -> push -> rememberAck` dan TIDAK mengembalikan string token mentah di objek hasilnya.
// Kenapa penting: pada jalur otomatis yang sukses, token tidak perlu tampil di layar atau masuk ke React state sehingga mengurangi risiko kebocoran token.
// Input: `connectDeps` dengan balasan `connected`.
// Harapan: hasil `{ status: "connected", expiresAt }`, urutan log 4 langkah tepat, dan JSON hasil tidak memuat `ext_tok_v1`.
test("connectExtension: ack ok mencatat waktu habis dan ack akun, dan tidak mengembalikan token", async () => {
  resetExtensionLinkState(); // bersihkan state global in-flight sebelum tes
  const { deps, log } = connectDeps({ status: "connected", version: "0.1.36" }); // simulasi ekstensi membalas tersambung
  const out = await connectExtension(deps); // jalankan alur penyambungan otomatis
  assert.deepEqual(out, { status: "connected", expiresAt: iso(NOW + 8 * 3600_000) }); // memastikan hasil hanya memuat status dan waktu kedaluwarsa
  assert.deepEqual(log, ["mint", `expiry:${iso(NOW + 8 * 3600_000)}`, "push:token", `ack:${USER}`]); // memastikan urutan langkah dari mint hingga pencatatan ack tepat
  assert.doesNotMatch(JSON.stringify(out), /ext_tok_v1/); // memastikan token mentah tidak ikut dikembalikan ketika sambungan otomatis berhasil
});

// Menjamin: bila ekstensi tidak menjawab (`no_extension`) atau menolak (`rejected`), `connectExtension` mengembalikan `status: "manual"` beserta token untuk jalur salin-tempel, tetap mencatat expiry, tetapi tidak mencatat `ack`.
// Kenapa penting: pengguna tetap bisa menyambung secara manual lewat salin-tempel tanpa menganggap ekstensi sudah tersambung otomatis.
// Input: `connectDeps` untuk `no_extension` dan `rejected ("invalid_token")`.
// Harapan: keduanya berstatus `"manual"` membawa token dan `reason`, `expiry` tercatat, dan tidak ada catatan `ack:`.
test("connectExtension: ekstensi tidak menjawab atau menolak mengembalikan token hanya untuk jalur salin tempel, tanpa mencatat ack", async () => {
  resetExtensionLinkState(); // reset state
  const none = connectDeps({ status: "no_extension" }); // simulasi ekstensi tidak menjawab
  assert.deepEqual(await connectExtension(none.deps), { status: "manual", reason: "no_extension", token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) }); // memastikan fallback manual mengembalikan token untuk salin-tempel
  assert.ok(!none.log.some((l) => l.startsWith("ack:")), "tanpa ack tidak ada catatan sambungan"); // memastikan ack tidak dicatat saat ekstensi tidak merespons
  assert.ok(none.log.some((l) => l.startsWith("expiry:")), "waktu habis tetap dicatat"); // memastikan waktu kedaluwarsa token tetap dicatat

  const rejected = connectDeps({ status: "rejected", error: "invalid_token" }); // simulasi ekstensi menolak token
  assert.deepEqual(await connectExtension(rejected.deps), { status: "manual", reason: "rejected", error: "invalid_token", token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) }); // memastikan penolakan ekstensi jatuh ke manual sambil membawa kode error
});

// Menjamin: kegagalan saat menerbitkan token di backend (`mint` melempar error) ditangkap `try/catch` dan mengembalikan `status: "mint_failed"` tanpa memanggil `push` atau menulis penyimpanan.
// Kenapa penting: mencegah error jaringan/401 di backend melempar unhandled rejection dan memastikan tidak ada state sambungan setengah jadi.
// Input: `connectDeps` dengan `mint` yang melempar `Error("HTTP 401")`.
// Harapan: `out.status === "mint_failed"` dan `log` tetap kosong `[]`.
test("connectExtension: token gagal dibuat mengembalikan mint_failed tanpa menyentuh ekstensi atau penyimpanan", async () => {
  resetExtensionLinkState(); // reset state
  const { deps, log } = connectDeps({ status: "connected", version: null }, { mint: async () => { throw new Error("HTTP 401"); } }); // simulasikan gagal mint token 401
  const out = await connectExtension(deps); // jalankan connectExtension
  assert.equal(out.status, "mint_failed"); // memastikan galat mint diterjemahkan ke status mint_failed
  assert.deepEqual(log, []); // memastikan tidak ada langkah push/expiry/ack yang sempat dipanggil
});

// Menjamin: deduplikasi proses in-flight (`single-flight`): dua panggilan `connectExtension` bersamaan berbagi satu promise dan hanya memanggil `mint` sekali; sesudah selesai, panggilan baru boleh membuat token baru.
// Kenapa penting: mencegah klik ganda tombol "Hubungkan Ekstensi" menerbitkan dua token bertabrakan dan memboroskan kuota endpoint token.
// Input: dua pemanggilan `connectExtension` paralel yang tertahan di `gate` promise, lalu satu pemanggilan tambahan sesudah selesai.
// Harapan: hasil `a` dan `b` identik, `minted === 1` saat paralel, dan naik menjadi `2` pada panggilan berikutnya.
test("connectExtension: satu proses sekaligus; panggilan kedua saat berjalan mendapat hasil yang sama dan token hanya dibuat sekali", async () => {
  resetExtensionLinkState(); // reset state
  let release: () => void = () => undefined; // fungsi pembuka gerbang promise
  const gate = new Promise<void>((r) => (release = r)); // gerbang async untuk menahan panggilan pertama agar tumpang tindih dengan panggilan kedua
  let minted = 0; // penghitung berapa kali backend mint benar-benar dipanggil
  const { deps } = connectDeps({ status: "connected", version: null }, { // suntikkan mint bertahan gerbang
    mint: async () => { // mint async yang menunggu gerbang dibuka
      minted++; // catat panggilan mint
      await gate; // tahan eksekusi sampai release() dipanggil
      return { token: TOKEN, expiresAt: iso(NOW + 1000) }; // kembalikan token tiruan
    },
  });
  const a = connectExtension(deps); // panggilan pertama mulai berjalan dan tertahan di gate
  const b = connectExtension(deps); // panggilan kedua bersamaan harus menumpang promise pertama
  release(); // buka gerbang agar mint selesai
  assert.deepEqual(await a, await b); // memastikan kedua pemanggil menerima objek hasil identik
  assert.equal(minted, 1); // memastikan backend mint hanya dipanggil sekali untuk dua permintaan paralel
  // Sesudah selesai, panggilan baru membuat token baru.
  await connectExtension(deps); // panggilan ketiga setelah promise pertama selesai
  assert.equal(minted, 2); // memastikan kunci in-flight sudah dibersihkan sehingga pemanggilan baru berjalan normal
});

// ---------- pembaruan senyap ----------

// Menjamin: `shouldRenewExtensionToken` hanya mengembalikan `true` jika akun pernah tersambung (`linkUserId === userId`), sisa token <= 60 menit / sudah habis / tidak diketahui, dan jeda coba ulang (5 menit) sudah lewat.
// Kenapa penting: mencegah pembaruan token senyap menimpa token akun lain di browser bersama atau membanjiri server setiap detik saat token masih lama.
// Input: 11 kombinasi batas waktu (`EXT_RENEW_BEFORE_MS`, `EXT_RENEW_RETRY_MS`), status belum tersambung, akun berbeda, dan userId kosong.
// Harapan: nilai boolean tepat di setiap titik batas (boundary condition).
test("shouldRenewExtensionToken: hanya akun yang pernah dijawab ack, token <= 60 menit atau habis atau tak diketahui, dan tidak baru gagal", () => {
  const base = { userId: USER, now: NOW, linkUserId: USER, tokenExpiresAtMs: NOW + 8 * 3600_000, lastAttemptAt: null as number | null }; // kondisi dasar: akun cocok, token masih 8 jam
  assert.equal(shouldRenewExtensionToken(base), false, "token masih 8 jam"); // memastikan token baru (8 jam) belum perlu diperbarui
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + EXT_RENEW_BEFORE_MS + 1 }), false); // memastikan 1 ms di atas ambang 60 menit belum memicu pembaruan
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + EXT_RENEW_BEFORE_MS }), true, "tepat 60 menit"); // memastikan tepat pada ambang 60 menit mulai memicu pembaruan
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW + 5 * 60_000 }), true); // memastikan sisa 5 menit memicu pembaruan
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1 }), true, "sudah habis"); // memastikan token kedaluwarsa memicu pembaruan
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: null }), true, "waktu habis tidak diketahui"); // memastikan expiry null (tidak diketahui) memicu pembaruan aman
  assert.equal(shouldRenewExtensionToken({ ...base, linkUserId: null, tokenExpiresAtMs: NOW - 1 }), false, "belum pernah tersambung"); // memastikan akun yang belum pernah connect tidak memicu pembaruan senyap
  assert.equal(shouldRenewExtensionToken({ ...base, linkUserId: "akun-lain", tokenExpiresAtMs: NOW - 1 }), false, "akun lain di browser yang sama"); // memastikan pembaruan tidak menimpa sambungan milik akun lain
  assert.equal(shouldRenewExtensionToken({ ...base, userId: "", linkUserId: "", tokenExpiresAtMs: NOW - 1 }), false); // memastikan userId kosong tidak pernah memicu pembaruan
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1, lastAttemptAt: NOW - EXT_RENEW_RETRY_MS + 1 }), false, "baru dicoba"); // memastikan cooldown 5 menit mencegah retry terlalu cepat
  assert.equal(shouldRenewExtensionToken({ ...base, tokenExpiresAtMs: NOW - 1, lastAttemptAt: NOW - EXT_RENEW_RETRY_MS }), true); // memastikan tepat setelah 5 menit cooldown percobaan ulang diizinkan lagi
});

// Mock factory `renewDeps`: melengkapi `connectDeps` dengan `ping`, jam tiruan `now`, dan pembaca metadata tersimpan untuk menguji `renewExtensionIfNeeded` secara terisolasi.
function renewDeps(opts: { ping: PingResult; push?: PushResult; linkUser?: string | null; expiresAtMs?: number | null; now?: () => number }) {
  const log: string[] = []; // rekam jejak urutan panggilan renew
  const base = connectDeps(opts.push ?? { status: "connected", version: "0.1.36" }); // gunakan push bawaan dari connectDeps
  const deps: RenewDeps = { // dependensi lengkap pembaruan senyap
    ...base.deps, // warisi userId dan push
    mint: async () => { // tiruan mint yang mencatat ke log lokal
      log.push("mint"); // catat pembuatan token
      return { token: TOKEN, expiresAt: iso(NOW + 8 * 3600_000) }; // kembalikan token baru 8 jam
    },
    rememberExpiry: () => log.push("expiry"), // catat penyimpanan waktu habis baru
    rememberAck: () => log.push("ack"), // catat penyimpanan ack baru
    ping: async () => { // tiruan pingExtension sebelum mint
      log.push("ping"); // catat panggilan ping
      return opts.ping; // kembalikan status keberadaan ekstensi sesuai skenario
    },
    now: opts.now ?? (() => NOW), // jam deterministik yang bisa dimajukan per tes
    readLinkUserId: () => (opts.linkUser === undefined ? USER : opts.linkUser), // pembaca akun terakhir yang tersambung
    readTokenExpiresAtMs: () => (opts.expiresAtMs === undefined ? NOW - 60_000 : opts.expiresAtMs), // pembaca waktu habis token tersimpan (default: sudah habis 1 menit lalu)
  };
  return { deps, log }; // kembalikan dependensi dan catatan jejak
}

// Menjamin: bila token sudah habis dan ekstensi merespons `ping`, `renewExtensionIfNeeded` menjalankan urutan `ping -> mint -> expiry -> ack` dan mengembalikan `"renewed"`.
// Kenapa penting: menjaga sesi ekstensi pengguna tetap tersambung otomatis di latar belakang tanpa perlu menyalin token ulang tiap 8 jam.
// Input: `renewDeps` dengan `ping.present: true` dan token default sudah kedaluwarsa.
// Harapan: hasil `"renewed"` dan log persis `["ping", "mint", "expiry", "ack"]`.
test("renewExtensionIfNeeded: token habis dan ekstensi ada: ping, buat token, titipkan, catat ack", async () => {
  resetExtensionLinkState(); // reset state
  const { deps, log } = renewDeps({ ping: { present: true, connected: true, version: "0.1.36" } }); // ekstensi terpasang dan menjawab ping
  assert.equal(await renewExtensionIfNeeded(deps), "renewed"); // memastikan pembaruan senyap berhasil
  assert.deepEqual(log, ["ping", "mint", "expiry", "ack"]); // memastikan ping dilakukan dulu sebelum mint dan pencatatan ack
});

// Menjamin: bila ekstensi tidak menjawab `ping`, `renewExtensionIfNeeded` tidak memanggil `mint`, mengembalikan `"no_extension"`, menahan percobaan ulang selama 5 menit (`"skipped"`), dan baru mencoba `ping` lagi setelah 5 menit.
// Kenapa penting: saat pengguna membuka Applify di HP atau browser tanpa ekstensi, aplikasi tidak memboroskan pembuatan token di backend setiap kali tab aktif.
// Input: `renewDeps` dengan `ping.present: false` dan jam `now` yang dimajukan melewati `EXT_RENEW_RETRY_MS`.
// Harapan: panggilan 1 -> `"no_extension"` (log `["ping"]`), panggilan 2 langsung -> `"skipped"`, sesudah jam +5 menit -> `"no_extension"` (log `["ping", "ping"]`).
test("renewExtensionIfNeeded: ekstensi tidak ada: tidak membuat token dan tidak mencoba lagi sebelum 5 menit", async () => {
  resetExtensionLinkState(); // reset state
  let now = NOW; // jam tiruan yang bisa digeser
  const { deps, log } = renewDeps({ ping: { present: false, connected: false, version: null }, now: () => now }); // ekstensi tidak hadir
  assert.equal(await renewExtensionIfNeeded(deps), "no_extension"); // memastikan status no_extension dikembalikan
  assert.deepEqual(log, ["ping"], "token tidak dibuat bila ekstensi tidak menjawab"); // memastikan mint tidak pernah dipanggil bila ping gagal
  assert.equal(await renewExtensionIfNeeded(deps), "skipped"); // memastikan pemanggilan berulang dalam jendela cooldown dilewati
  assert.deepEqual(log, ["ping"]); // memastikan tidak ada ping tambahan selama masa cooldown
  now = NOW + EXT_RENEW_RETRY_MS; // majukan jam melewati cooldown 5 menit
  assert.equal(await renewExtensionIfNeeded(deps), "no_extension"); // memastikan pembaruan dicoba lagi setelah cooldown berakhir
  assert.deepEqual(log, ["ping", "ping"]); // memastikan ping kedua benar-benar dikirim
});

// Menjamin: pembaruan senyap dilewati (`"skipped"`) jika belum tersambung, beda akun, atau token masih lama; mengembalikan `"manual_needed"` jika ekstensi menolak token; dan mengembalikan `"mint_failed"` jika backend gagal membuat token.
// Kenapa penting: menjaga seluruh cabang error dan prasyarat pembaruan latar belakang tetap tertangani rapi tanpa error tak tertangkap.
// Input: 3 skenario prasyarat tidak terpenuhi, 1 skenario `push` ditolak, dan 1 skenario `mint` melempar HTTP 500.
// Harapan: tiap skenario mengembalikan kode status yang tepat dan tanpa panggilan berlebih pada kasus skipped.
test("renewExtensionIfNeeded: dilewati bila belum pernah tersambung, token masih lama, atau akun berbeda; ack gagal dilaporkan", async () => {
  resetExtensionLinkState(); // reset state
  for (const over of [{ linkUser: null }, { linkUser: "akun-lain" }, { expiresAtMs: NOW + 8 * 3600_000 }]) { // tiga kondisi yang wajib dilewati
    const { deps, log } = renewDeps({ ping: { present: true, connected: true, version: null }, ...over }); // susun dependensi per skenario
    assert.equal(await renewExtensionIfNeeded(deps), "skipped", JSON.stringify(over)); // memastikan ketiganya mengembalikan skipped
    assert.deepEqual(log, []); // memastikan tidak ada ping atau mint yang dijalankan
  }
  resetExtensionLinkState(); // reset state untuk uji penolakan ACK
  const rejected = renewDeps({ ping: { present: true, connected: true, version: null }, push: { status: "rejected", error: "invalid_token" } }); // ekstensi menolak token baru
  assert.equal(await renewExtensionIfNeeded(rejected.deps), "manual_needed"); // memastikan penolakan dilaporkan sebagai manual_needed
  resetExtensionLinkState(); // reset state untuk uji gagal mint
  const mintFail = renewDeps({ ping: { present: true, connected: true, version: null } }); // siapkan dependensi normal
  mintFail.deps.mint = async () => { // paksa mint gagal HTTP 500
    throw new Error("HTTP 500"); // lempar galat server
  };
  assert.equal(await renewExtensionIfNeeded(mintFail.deps), "mint_failed"); // memastikan galat mint ditangkap dan dilaporkan sebagai mint_failed
});

// ---------- keamanan dan pemasangan komponen ----------

// Menjamin: berkas jembatan dan komponennya tidak pernah mencatat token ke `console`, menyimpannya ke `localStorage`/`sessionStorage`/`cookie`, memasukkannya ke URL, atau memanggil `postMessage` dengan `"*"`; penyimpanan hanya boleh menyimpan metadata akun/waktu.
// Kenapa penting: mencegah kebocoran kredensial ekstensi lewat XSS, riwayat browser, log konsol, atau origin asing.
// Input: isi teks 3 file jembatan (komentar dibersihkan) ditambah `extensionLink.ts` dan `extensionWaitReason.ts`.
// Harapan: tidak ada pola berbahaya di kode aktif, `postMessage` & validasi origin ketat terpasang, dan `extensionWaitReason.ts` hanya menyimpan `{ userId, ackedAt }`.
test("token tidak pernah dicatat, disimpan di browser, atau masuk URL oleh pustaka dan komponen sambungan", () => {
  for (const file of [ // tiga berkas sensitif yang menangani token ekstensi
    "../src/lib/extensionLink.ts", // pustaka protokol jembatan postMessage
    "../src/components/ExtensionReconnectButton.tsx", // tombol sambung ulang di kartu persetujuan
    "../src/components/app/ExtensionKeeper.tsx", // komponen latar belakang pembaruan senyap
  ]) {
    // Komentar boleh menyebut kata-kata itu untuk menjelaskan aturannya; yang diperiksa hanya kode.
    const text = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // bersihkan komentar agar audit fokus ke kode eksekusi
    assert.doesNotMatch(text, /console\.|localStorage|sessionStorage|document\.cookie|location\.(href|search|hash)\s*=|encodeURIComponent\(token/, file); // memastikan tidak ada log konsol, storage browser, cookie, atau URL berisi token
    assert.doesNotMatch(text, /postMessage\([^)]*["']\*["']/, `${file}: targetOrigin * dilarang`); // memastikan tidak ada postMessage ber-targetOrigin wildcard "*"
  }
  const lib = read("../src/lib/extensionLink.ts"); // baca source pustaka jembatan
  assert.match(lib, /host\.postMessage\(message, host\.location\.origin\)/); // memastikan postMessage selalu mengunci targetOrigin ke origin sendiri
  assert.match(lib, /event\.source !== host \|\| event\.origin !== host\.location\.origin/); // memastikan setiap pesan masuk memverifikasi source dan origin identik
  // Yang disimpan hanya metadata: waktu habis, akun, waktu ack.
  const wait = read("../src/lib/extensionWaitReason.ts"); // baca source penyimpan metadata sambungan
  assert.match(wait, /JSON\.stringify\(\{ userId, ackedAt:/); // memastikan hanya userId dan ackedAt yang diserialisasi
  assert.doesNotMatch(wait, /setItem\([^)]*token\b/i); // memastikan tidak ada panggilan setItem yang menyimpan token
});

// Menjamin: `ExtensionKeeper` terpasang di `AppShell` (seluruh halaman berautentikasi), nonaktif saat belum login atau mode demo (`VITE_MOCK_MODE`), dan memicu `renewExtensionIfNeeded` termasuk pada event `visibilitychange`.
// Kenapa penting: memastikan pembaruan token senyap aktif di semua halaman kerja pengguna tanpa berjalan pada mode demo atau tamu.
// Input: isi teks source `src/components/app/AppShell.tsx` dan `src/components/app/ExtensionKeeper.tsx`.
// Harapan: `ExtensionKeeper` diimpor & dirender di `AppShell`, dan memuat guard login/mock, pemanggilan `renewExtensionIfNeeded`, listener `visibilitychange`, serta `EXTENSION_TOKEN_TTL_SECONDS`.
test("ExtensionKeeper dipasang di AppShell (semua halaman masuk akun) dan hanya berjalan untuk pengguna masuk di luar mode contoh", () => {
  const shell = read("../src/components/app/AppShell.tsx"); // baca source pembungkus utama aplikasi
  assert.match(shell, /import \{ ExtensionKeeper \} from "@\/components\/app\/ExtensionKeeper"/); // memastikan ExtensionKeeper diimpor di AppShell
  assert.match(shell, /<ExtensionKeeper \/>/); // memastikan ExtensionKeeper dirender di seluruh halaman login
  const keeper = read("../src/components/app/ExtensionKeeper.tsx"); // baca source komponen ExtensionKeeper
  assert.match(keeper, /if \(!userId \|\| import\.meta\.env\.VITE_MOCK_MODE === "true"\) return;/); // memastikan keeper mati bila belum login atau sedang mode demo
  assert.match(keeper, /renewExtensionIfNeeded\(browserLinkDeps\(userId, mint\)\)/); // memastikan keeper memanggil helper pembaruan senyap
  assert.match(keeper, /visibilitychange/); // memastikan pembaruan dicek ulang ketika pengguna kembali ke tab Applify
  assert.match(keeper, /createExtensionToken\(EXTENSION_TOKEN_TTL_SECONDS\)/); // memastikan pembuatan token memakai TTL baku 8 jam
});

// Menjamin: `ExtensionConnectCard` di halaman Pengaturan memakai `connectExtension` dan `pingExtension`, menampilkan status tersambung tanpa menaruh token di layar, dan hanya mengisi state `issued` (salin-tempel) pada satu tempat ketika hasil `manual`.
// Kenapa penting: menjaga pengalaman satu klik bagi pengguna yang sudah memasang ekstensi sambil membatasi paparan teks token hanya ke jalur cadangan.
// Input: isi teks source `src/components/ExtensionConnectCard.tsx` dan konstanta `EXTENSION_NOT_REACHED_TEXT`.
// Harapan: seluruh testid, cek ping+expiry, tunggalnya `setIssued({`, dan penyebutan Chrome/Edge hadir.
test("kartu Pengaturan: tombol menitipkan token lewat jembatan, tersambung tanpa token di layar, salin tempel hanya sebagai cadangan", () => {
  const card = read("../src/components/ExtensionConnectCard.tsx"); // baca source kartu sambungan ekstensi
  assert.match(card, /connectExtension\(browserLinkDeps\(user\?\.id \?\? "", mint\)\)/); // memastikan tombol utama memanggil connectExtension
  assert.match(card, /data-testid="extension-connected"/); // memastikan status tersambung memiliki testid E2E
  assert.match(card, /data-testid="extension-not-reached"/); // memastikan kondisi ekstensi tak terjangkau memiliki testid E2E
  assert.match(card, /outcome\.status === "manual"/); // memastikan cabang manual hanya masuk bila statusnya manual
  assert.match(card, /pingExtension\(\)/); // memastikan kartu mengecek status ekstensi saat dimuat
  assert.match(card, /p\.present && p\.connected && \(expiresAt === null \|\| expiresAt > Date\.now\(\)\)/); // memastikan status tersambung memverifikasi hadir, terhubung, dan belum kedaluwarsa
  // Blok token (salin tempel) hanya tampil bila `issued` terisi, yaitu hasil `manual`.
  assert.match(card, /setIssued\(\{ token: outcome\.token/); // memastikan token hanya disimpan ke state issued dari hasil manual
  assert.equal((card.match(/setIssued\(\{/g) ?? []).length, 1, "token masuk state hanya pada jalur cadangan"); // memastikan tepat satu tempat yang memasukkan token ke state UI
  assert.match(card, /EXTENSION_NOT_REACHED_TEXT/); // memastikan teks tak terjangkau memakai konstanta resmi
  assert.match(EXTENSION_NOT_REACHED_TEXT, /Chrome atau Edge/); // memastikan pesan menyebut browser yang didukung (Chrome atau Edge)
});

// Menjamin: panduan pemasangan di Pengaturan terdiri atas 3 langkah berurutan yang mengutamakan klik Hubungkan otomatis tanpa menyalin token, dan menempatkan salin-tempel hanya sebagai langkah cadangan bila ekstensi tidak menjawab.
// Kenapa penting: mencegah pengguna bingung dengan instruksi lama yang menyuruh menyalin token secara manual padahal jembatan otomatis sudah tersedia.
// Input: array konstanta `EXTENSION_INSTALL_STEPS`.
// Harapan: panjang tepat 3, langkah ke-2 menjelaskan hubungkan tanpa menyalin token dan diperbarui otomatis, langkah ke-3 khusus saat ekstensi tidak menjawab.
test("langkah pasang di Pengaturan: Hubungkan dulu, salin tempel hanya bila ekstensi tidak menjawab", () => {
  assert.equal(EXTENSION_INSTALL_STEPS.length, 3); // memastikan daftar langkah pemasangan terdiri atas tepat 3 langkah
  assert.match(EXTENSION_INSTALL_STEPS[1], /Hubungkan Ekstensi Chrome\/Edge.*tanpa menyalin token.*diperbarui otomatis/); // memastikan langkah kedua menonjolkan sambungan otomatis satu klik
  assert.match(EXTENSION_INSTALL_STEPS[2], /^Hanya bila ekstensi tidak menjawab/); // memastikan langkah ketiga jelas berposisi sebagai cadangan
});

// Menjamin: tombol sambung ulang di kartu persetujuan (`ExtensionReconnectButton` + `AgentApplyStatus` + `approvals.tsx`) memicu pemuatan ulang status langsung di tempat lewat `onExtensionReconnected` tanpa pindah halaman, dan mengarahkan ke Pengaturan hanya bila gagal.
// Kenapa penting: menjaga alur kerja pengguna tetap mulus di halaman `/approvals` saat sesi ekstensi perlu disambungkan ulang.
// Input: isi teks source `src/routes/approvals.tsx`, `src/components/AgentApplyStatus.tsx`, `src/components/ExtensionReconnectButton.tsx`, dan konstanta `EXTENSION_RECONNECT_FAILED_TEXT`.
// Harapan: callback `handleExtensionReconnected` memicu `startBurst` + `loadEmailApplyData`, kartu menandai `extension-reconnect-done`, dan teks gagal mengarahkan ke Pengaturan.
test("kartu persetujuan: tombol sambung ulang di tempat memuat ulang status lewat onExtensionReconnected; tanpa pindah halaman", () => {
  const approvals = read("../src/routes/approvals.tsx"); // baca source halaman Persetujuan
  assert.match(approvals, /onExtensionReconnected=\{handleExtensionReconnected\}/); // memastikan halaman meneruskan callback sambung ulang ke kartu
  assert.match(approvals, /const handleExtensionReconnected = \(\) => \{\s*startBurst\(\);\s*if \(isMockMode\(\)\) return;\s*loadEmailApplyData\(history\)\.then\(applyLoadedData\)/); // memastikan callback langsung memulai burst polling dan memuat ulang data agen
  const card = read("../src/components/AgentApplyStatus.tsx"); // baca source kartu status agen
  assert.match(card, /onReconnected=\{\(\) => \{\s*setReconnected\(true\);\s*onExtensionReconnected\?\.\(\);/); // memastikan kartu memperbarui state selesai dan memanggil callback induk
  assert.match(card, /data-testid="extension-reconnect-done"/); // memastikan konfirmasi sambung ulang selesai punya testid E2E
  const button = read("../src/components/ExtensionReconnectButton.tsx"); // baca source tombol sambung ulang
  // Gagal menjawab: arahkan ke Pengaturan sebagai cadangan, bukan sebagai jalan utama.
  assert.match(button, /state === "failed"/); // memastikan tombol memiliki state gagal eksplisit
  assert.match(EXTENSION_RECONNECT_FAILED_TEXT, /sambungkan sendiri dari Pengaturan/); // memastikan teks gagal memberi jalan keluar ke halaman Pengaturan
});

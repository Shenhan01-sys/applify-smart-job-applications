/*
 * BERKAS: src/lib/extensionLink.ts
 *
 * PERAN
 * "Jembatan" antara halaman web Applify dan Ekstensi Browser (Chrome/Edge). Fungsinya menyambungkan ekstensi secara
 * otomatis: halaman membuat token API (berlaku 8 jam), menitipkannya ke ekstensi lewat `window.postMessage`, menunggu
 * balasan (ack), dan memperbaruinya diam-diam sebelum habis. Dengan begini pengguna tidak perlu menyalin dan menempel
 * token. Berkas ini murni TypeScript tanpa React (semua efek luar masuk lewat parameter), sehingga bisa dites dengan
 * `node --test` memakai `window` tiruan.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh src/components/ExtensionConnectCard.tsx (kartu "Hubungkan ekstensi": pingExtension, connectExtension,
 *   browserLinkDeps), src/components/ExtensionReconnectButton.tsx (tombol "Hubungkan ulang ekstensi" di kartu persetujuan),
 *   src/components/AgentApplyStatus.tsx (teks EXTENSION_RECONNECTED_TEXT), dan src/components/app/ExtensionKeeper.tsx
 *   (pembaruan senyap terjadwal: renewExtensionIfNeeded tiap 5 menit selama Applify terbuka).
 * - Sisi ekstensi: extension/src/content/webBridge.ts (content script yang mendengar pesan) dan extension/src/lib/webBridge.ts
 *   (aturan dan nama pesan). Nama pesan di kedua sisi HARUS sama.
 * - Menyimpan metadata (bukan token) lewat src/lib/extensionWaitReason.ts: waktu habis token dan "akun ini sudah dijawab ack".
 * - Token dibuat oleh backend: automationApi.createExtensionToken (POST /api/extension/token, TTL 8 jam).
 * - Tes: tests/extensionLink.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Tidak ada padanan langsung di Laravel karena ini komunikasi antar-jendela browser, bukan HTTP. Paling dekat: token di sini
 * seperti personal access token Laravel Sanctum (dibuat server, berlaku sementara). `nonce` seperti request-id untuk
 * mencocokkan balasan dengan permintaan, dan `exchange()` seperti HTTP client dengan timeout, tetapi medianya
 * `window.postMessage` bukan jaringan.
 *
 * DAFTAR ISI
 * - EXT_BRIDGE_*: empat nama pesan; EXT_*_MS: batas waktu dan jeda.
 * - Tipe: ExtensionLinkError, PushResult, BridgeHost, BridgeOptions, PingResult, MintedToken, ConnectDeps, ConnectOutcome,
 *   RenewInput, RenewDeps, RenewOutcome.
 * - makeNonce(), currentHost(): pembantu kecil.
 * - exchange(): satu pertukaran pesan dengan batas waktu (inti protokol).
 * - pushTokenToExtension(): kirim token, tunggu ack.
 * - pingExtension(): tanya apakah ekstensi ada, tanpa token.
 * - connectExtension(): buat token + titipkan, hanya satu proses sekaligus.
 * - shouldRenewExtensionToken(), renewExtensionIfNeeded(): pembaruan senyap.
 * - browserLinkDeps(): merakit dependensi nyata untuk komponen.
 * - EXTENSION_*_TEXT/LABEL: teks tetap untuk pengguna awam.
 *
 * PROTOKOL PESAN (semua lewat window.postMessage ke origin halaman sendiri)
 *   halaman -> ekstensi : { type: "applify:ext-token", token, nonce }   ekstensi -> halaman: { type: "applify:ext-ack", nonce, ok, error? }
 *   halaman -> ekstensi : { type: "applify:ext-ping", nonce }           ekstensi -> halaman: { type: "applify:ext-hello", nonce, connected }
 *
 * KEAMANAN (alasan desain)
 * - Token dikirim ke origin halaman sendiri (`host.location.origin`), BUKAN ke "*", sehingga halaman lain tidak bisa
 *   menyadapnya.
 * - Balasan hanya dipercaya bila event.source adalah jendela ini, event.origin sama dengan origin halaman, dan nonce cocok.
 * - Token tidak dicatat ke konsol, tidak masuk URL, tidak disimpan di localStorage; yang disimpan hanya metadata.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa memakai postMessage dan bukan HTTP ke ekstensi?"
 *    Ekstensi tidak membuka port server. Content script ekstensi disisipkan di halaman Applify dan mendengar pesan halaman,
 *    lalu meneruskannya ke service worker ekstensi. Tidak ada perantara jaringan.
 * 2. "Apa gunanya nonce?"
 *    Nonce unik per permintaan. Balasan hanya diterima bila nonce-nya sama, jadi balasan basi atau palsu dari skrip lain
 *    diabaikan, dan dua pertukaran yang berjalan bersamaan tidak tertukar.
 * 3. "Apa yang terjadi bila ekstensi tidak terpasang?"
 *    Tidak ada balasan dalam 3 detik (EXT_ACK_TIMEOUT_MS), hasilnya `no_extension`, dan kartu beralih ke mode manual
 *    (token ditampilkan untuk salin-tempel; token hanya ada di memori komponen).
 * 4. "Kenapa connectExtension memakai variabel inFlight?"
 *    Untuk "satu proses sekaligus": bila tombol ditekan dua kali, atau kartu dan pembaruan senyap jalan bersamaan,
 *    keduanya memakai satu proses sehingga tidak ada dua token dibuat sekaligus.
 */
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
// Empat fungsi dari ./extensionWaitReason.ts (penyimpanan metadata sambungan di localStorage; tanpa token):
// - rememberExtensionLink(userId): catat bahwa ekstensi baru saja menjawab ack untuk akun ini.
// - rememberExtensionTokenExpiry(expiresAt): catat waktu habis token.
// - readExtensionLink(): baca metadata sambungan (akun terakhir yang dijawab ack), atau null.
// - readStoredExtensionTokenExpiry(): baca waktu habis token (milidetik), atau null.
import { rememberExtensionLink, rememberExtensionTokenExpiry, readExtensionLink, readStoredExtensionTokenExpiry } from "./extensionWaitReason.ts";

/**
 * Empat nama (`type`) pesan jembatan. Nilainya harus sama persis dengan konstanta di sisi ekstensi
 * (extension/src/lib/webBridge.ts: WEB_BRIDGE_TOKEN, WEB_BRIDGE_PING, WEB_BRIDGE_ACK, WEB_BRIDGE_HELLO).
 * Kalau diubah: bila hanya satu sisi yang diubah, ekstensi dan halaman tidak saling mengenali pesan dan semua percobaan
 * sambung berakhir `no_extension`.
 */
export const EXT_BRIDGE_TOKEN = "applify:ext-token";
export const EXT_BRIDGE_PING = "applify:ext-ping"; // pesan ping dari halaman ke ekstensi
export const EXT_BRIDGE_ACK = "applify:ext-ack"; // pesan balasan (ack) dari ekstensi atas token
export const EXT_BRIDGE_HELLO = "applify:ext-hello"; // pesan sapaan dari ekstensi atas ping

/**
 * [EXT_ACK_TIMEOUT_MS]
 * Batas tunggu ack token: 3000 milidetik (3 detik). Lewat itu, ekstensi dianggap tidak terpasang.
 * Kalau diubah: terlalu kecil membuat ekstensi yang lambat dianggap tidak ada; terlalu besar membuat pengguna menunggu lama
 * sebelum mode salin-tempel muncul.
 */
/** Tunggu ack selama ini sebelum dianggap ekstensi tidak terpasang (kembali ke salin tempel). */
export const EXT_ACK_TIMEOUT_MS = 3000;
/**
 * [EXT_PING_TIMEOUT_MS]
 * Batas tunggu balasan ping: 1200 milidetik. Lebih singkat daripada ack karena ping tidak membawa token dan ekstensi yang
 * ada menjawab dalam hitungan milidetik.
 */
/** Ping (tanpa token) lebih singkat: ekstensi yang ada menjawab dalam beberapa milidetik. */
export const EXT_PING_TIMEOUT_MS = 1200;
/**
 * [EXT_RENEW_BEFORE_MS]
 * Pembaruan senyap dimulai bila sisa umur token <= 60 * 60 * 1000 milidetik = 1 jam. Dipakai shouldRenewExtensionToken().
 */
/** Pembaruan senyap dimulai bila token tinggal selama ini atau kurang. */
export const EXT_RENEW_BEFORE_MS = 60 * 60 * 1000;
/**
 * [EXT_RENEW_RETRY_MS]
 * Jeda minimum 5 menit (5 * 60 * 1000 ms) antar percobaan pembaruan senyap, supaya tidak membombardir backend dengan token
 * baru saat ekstensi tidak menjawab.
 */
/** Jeda minimum antar percobaan pembaruan senyap yang gagal atau tidak dijawab. */
export const EXT_RENEW_RETRY_MS = 5 * 60 * 1000;

/**
 * Kode galat yang boleh dikirim ekstensi dalam ack. Union string literal (hanya empat nilai itu yang sah):
 * - invalid_token: token ditolak ekstensi (bentuknya salah);
 * - untrusted_sender: pengirim tidak dipercaya;
 * - extension_unavailable: ekstensi tidak bisa melayani saat ini;
 * - save_failed: ekstensi gagal menyimpan token (juga dipakai sebagai nilai cadangan).
 */
export type ExtensionLinkError = "invalid_token" | "untrusted_sender" | "extension_unavailable" | "save_failed";
/**
 * Daftar nilai yang sama dalam bentuk array (runtime). Tipe TypeScript hilang saat dikompilasi, jadi untuk memeriksa kode
 * dari pesan masuk perlu array nyata. Dua daftar ini harus dijaga sama secara manual.
 * Dipakai di pushTokenToExtension: `ERROR_CODES.includes(d.error)`.
 */
const ERROR_CODES: readonly string[] = ["invalid_token", "untrusted_sender", "extension_unavailable", "save_failed"];

/**
 * Hasil pushTokenToExtension(), union dengan `status` pembeda:
 * - connected: ekstensi menjawab ok (dengan versi ekstensi atau null);
 * - rejected: ekstensi menjawab tidak ok (dengan kode galat);
 * - no_extension: tidak ada jawaban dalam batas waktu.
 */
export type PushResult =
  | { status: "connected"; version: string | null } // tersambung (dengan versi ekstensi bila ada)
  | { status: "rejected"; error: ExtensionLinkError } // ekstensi menolak token (dengan kode galat)
  | { status: "no_extension" }; // tidak ada jawaban dari ekstensi

/**
 * Bentuk minimal event "message" yang dibutuhkan jembatan: pengirim (`source`), asal (`origin`), isi (`data`). `unknown`
 * berarti isinya harus diperiksa dulu sebelum dipakai. Dibuat sendiri (bukan MessageEvent bawaan) agar tes cukup memakai
 * objek biasa.
 */
export interface BridgeMessageEventLike {
  source: unknown; // jendela pengirim pesan
  origin: string; // origin pengirim
  data: unknown; // isi pesan
}

/**
 * [BridgeHost]
 * Bagian dari objek `window` yang dipakai jembatan: origin halaman, tambah/hapus pendengar "message", dan postMessage.
 * Dengan antarmuka ini tes menyuntikkan `window` tiruan, dan kode produksi memakai `window` asli (lihat currentHost).
 */
/** Bagian `window` yang dipakai jembatan; tes memakai tiruan. */
export interface BridgeHost {
  location: { origin: string }; // origin halaman ini
  addEventListener(type: "message", listener: (event: BridgeMessageEventLike) => void): void; // pasang pendengar pesan
  removeEventListener(type: "message", listener: (event: BridgeMessageEventLike) => void): void; // lepas pendengar pesan
  postMessage(message: unknown, targetOrigin: string): void; // kirim pesan ke jendela ini sendiri, hanya ke origin yang sama
}

/**
 * Opsi pertukaran pesan, semuanya opsional (`?`):
 * - timeoutMs: ganti batas waktu bawaan;
 * - nonce: paksa nilai nonce (khusus tes);
 * - setTimer/clearTimer: ganti setTimeout/clearTimeout (tes memakai penghitung waktu palsu).
 */
export interface BridgeOptions {
  timeoutMs?: number; // batas waktu menunggu balasan
  /** Hanya untuk tes. */
  nonce?: string;
  setTimer?: (fn: () => void, ms: number) => unknown; // pemasang timer (diganti saat tes)
  clearTimer?: (handle: unknown) => void; // pembatal timer (diganti saat tes)
}

/**
 * Membuat nonce (angka/teks sekali pakai) berawalan "n-".
 * Langkah: ambil `globalThis.crypto` (cast ke bentuk kecil karena tipenya bisa tidak ada); bila `crypto.randomUUID` tersedia,
 * pakai UUID acak; kalau tidak, gabungkan waktu sekarang (basis 36) dengan angka acak (basis 36, 8 karakter).
 * `c?.randomUUID` = optional chaining (hasil undefined bila c atau randomUUID tidak ada).
 * Kalau diubah: nonce yang mudah ditebak melemahkan pencocokan balasan.
 */
function makeNonce(): string {
  // Ambil crypto global bila ada.
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  // Pakai randomUUID bila tersedia.
  if (c?.randomUUID) return `n-${c.randomUUID()}`;
  // Cadangan: waktu sekarang ditambah angka acak.
  return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Mengambil `window` sebagai BridgeHost, atau null di lingkungan tanpa window (misalnya `node --test`).
 * `window as unknown as BridgeHost` adalah cast ganda: dipaksa lewat `unknown` karena tipe `Window` tidak identik dengan
 * BridgeHost. Hanya pernyataan bagi compiler; tidak ada pengubahan di runtime.
 */
function currentHost(): BridgeHost | null {
  // Di server (tanpa window): null; selain itu window dipakai sebagai host.
  return typeof window === "undefined" ? null : (window as unknown as BridgeHost);
}

/**
 * [exchange]
 * Satu pertukaran pesan: kirim `message`, tunggu balasan dengan `type` = replyType dan nonce yang sama, atau habis waktu.
 * Generik <T>: tipe hasil yang diselesaikan Promise, ditentukan pemanggil (PushResult atau PingResult).
 * Parameter:
 * - host: objek mirip window (BridgeHost);
 * - message: pesan yang dikirim;
 * - replyType: jenis balasan yang ditunggu;
 * - nonce: nilai pencocok;
 * - timeoutMs: batas waktu;
 * - onReply: fungsi yang mengubah data balasan menjadi hasil T;
 * - onTimeout: fungsi yang menghasilkan T bila waktu habis atau pengiriman gagal;
 * - opts: pengganti timer (tes).
 * Nilai kembali: Promise<T> yang SELALU diselesaikan (resolve), tidak pernah ditolak (reject). Galat berujung ke onTimeout.
 * Langkah:
 * 1. Pasang pendengar "message" SEBELUM mengirim, supaya balasan yang sangat cepat tidak terlewat.
 * 2. Pendengar menyaring: sumber harus jendela ini, origin harus sama, data harus objek biasa (bukan null atau array),
 *    `type` dan `nonce` harus cocok.
 * 3. Pasang timer batas waktu yang memanggil onTimeout.
 * 4. Kirim pesan dengan targetOrigin = origin halaman. Bila postMessage melempar galat, langsung onTimeout.
 * 5. `finish` hanya jalan sekali (penjaga `done`): melepas pendengar, membatalkan timer, menyelesaikan Promise.
 * Efek samping: menambah lalu melepas pendengar event pada host; membuat satu timer; mengirim satu pesan.
 * Kalau diubah: bila penyaringan `event.source`/`event.origin` dilonggarkan, halaman lain atau iframe bisa memalsukan
 * balasan ekstensi.
 */
/** Satu pertukaran pesan: kirim `message`, tunggu balasan bertipe `replyType` dengan nonce yang sama, atau habis waktu. */
function exchange<T>(
  host: BridgeHost, // jendela yang dipakai
  message: Record<string, unknown>, // pesan yang dikirim
  replyType: string, // jenis balasan yang ditunggu
  nonce: string, // nonce pencocok balasan
  timeoutMs: number, // batas waktu (ms)
  onReply: (data: Record<string, unknown>) => T, // pengubah balasan menjadi hasil
  onTimeout: () => T, // hasil bila waktu habis
  opts: BridgeOptions, // opsi (pemasang timer untuk tes)
): Promise<T> { // hasil berupa Promise
  // `new Promise((resolve) => ...)` membungkus pekerjaan berbasis callback (event + timer) menjadi sesuatu yang bisa
  // di-`await`. `resolve(nilai)` menyelesaikan Promise; hanya panggilan pertama yang berlaku.
  return new Promise<T>((resolve) => {
    // `a ?? b` = pakai a kecuali a null/undefined. Bila tes tidak menyuntikkan timer, dipakai setTimeout/clearTimeout asli.
    const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)); // pembatal timer bawaan
    // Penjaga satu-kali: balasan dan timeout bisa hampir bersamaan; yang kedua tidak boleh melakukan apa-apa.
    let done = false;
    let timer: unknown; // pegangan timer
    // `finish` memakai `listener` yang dideklarasikan sesudahnya dengan `const`. Aman, karena finish baru dipanggil setelah
    // listener ada (closure membaca variabel saat dipanggil, bukan saat didefinisikan).
    const finish = (value: T) => {
      // Sudah selesai: abaikan panggilan berikutnya.
      if (done) return;
      // Tandai selesai.
      done = true;
      // Lepas pendengar pesan.
      host.removeEventListener("message", listener);
      // Batalkan timer.
      clearTimer(timer);
      // Selesaikan Promise dengan hasil.
      resolve(value);
    };
    // Pendengar event "message". Pesan yang tidak memenuhi syarat diabaikan diam-diam (return), bukan dianggap galat,
    // karena halaman web menerima banyak pesan lain yang tidak relevan.
    const listener = (event: BridgeMessageEventLike) => {
      // Syarat 1 dan 2: pengirim harus jendela ini sendiri (event.source === host) dan origin harus sama. Mencegah iframe
      // atau jendela lain memalsukan balasan.
      if (event.source !== host || event.origin !== host.location.origin) return;
      // Data pesan.
      const data = event.data;
      // Syarat 3: data harus objek biasa. `typeof null` juga "object", makanya `!data` diperiksa dulu; array dikecualikan.
      if (!data || typeof data !== "object" || Array.isArray(data)) return;
      // Anggap sebagai objek biasa.
      const d = data as Record<string, unknown>;
      // Syarat 4: jenis balasan dan nonce harus cocok dengan yang kita tunggu.
      if (d.type !== replyType || d.nonce !== nonce) return;
      // Balasan cocok: selesaikan dengan hasil dari onReply.
      finish(onReply(d));
    };
    // Pasang pendengar pesan.
    host.addEventListener("message", listener);
    // Pasang timer: bila waktu habis, selesaikan dengan hasil timeout.
    timer = setTimer(() => finish(onTimeout()), timeoutMs);
    try { // kirim bisa melempar galat
      // Argumen kedua = targetOrigin. Dengan origin halaman sendiri (bukan "*"), pesan berisi token tidak bisa dibaca
      // jendela dengan origin lain.
      host.postMessage(message, host.location.origin);
    } catch { // gagal mengirim
      // Anggap tidak ada jawaban.
      finish(onTimeout());
    }
  });
}

/**
 * [pushTokenToExtension]
 * Menitipkan token ke ekstensi lewat jembatan dan menunggu ack.
 * Parameter: `token` (teks token), `host` (bawaan window asli lewat currentHost(); null bila tanpa window), `opts`.
 * Nilai kembali: Promise<PushResult>.
 * Langkah:
 * 1. Tanpa host (bukan di browser) atau token kosong: langsung `no_extension` tanpa mengirim apa pun.
 * 2. Siapkan nonce (opts.nonce atau makeNonce()).
 * 3. Panggil exchange dengan pesan { type: token, token, nonce } dan tunggu balasan "ack".
 * 4. Balasan ok === true: `connected` beserta versi ekstensi (string) atau null.
 * 5. Balasan tidak ok: `rejected` dengan kode galat bila termasuk daftar sah, jika tidak "save_failed".
 * 6. Waktu habis (3 detik): `no_extension`.
 * Efek samping: mengirim token lewat postMessage (hanya ke origin sendiri).
 * Kalau diubah: bila token sampai tercatat ke konsol atau URL, itu pelanggaran desain keamanan berkas ini.
 */
/**
 * Titipkan token ke ekstensi lewat jembatan dan tunggu ack. `no_extension` bila tidak ada jawaban dalam ~3 detik
 * (ekstensi tidak terpasang, versi lama tanpa jembatan, atau halaman dibuka sebelum ekstensi dimuat ulang).
 */
export function pushTokenToExtension(token: string, host: BridgeHost | null = currentHost(), opts: BridgeOptions = {}): Promise<PushResult> {
  // Tanpa host atau token kosong: tidak ada ekstensi.
  if (!host || typeof token !== "string" || token === "") return Promise.resolve({ status: "no_extension" });
  // Nonce dari opsi (tes) atau dibuat baru.
  const nonce = opts.nonce ?? makeNonce();
  // Kirim token lewat pertukaran pesan dan tunggu balasan ack.
  return exchange<PushResult>(
    host, // jendela
    { type: EXT_BRIDGE_TOKEN, token, nonce }, // pesan token
    EXT_BRIDGE_ACK, // jenis balasan ack
    nonce, // nonce
    opts.timeoutMs ?? EXT_ACK_TIMEOUT_MS, // batas waktu ack
    // Callback onReply: mengubah data balasan menjadi PushResult. Ternary bersarang: ok === true -> connected; selain itu
    // rejected, dengan kode galat yang divalidasi lewat ERROR_CODES (kode di luar daftar dipaksa menjadi "save_failed").
    // `d.error as ExtensionLinkError` hanya pernyataan tipe untuk compiler setelah pemeriksaan includes di atasnya.
    (d) =>
      d.ok === true // ok true: tersambung (dengan versi)
        ? { status: "connected", version: typeof d.version === "string" ? d.version : null } // tersambung dengan versi bila berupa teks
        : { status: "rejected", error: typeof d.error === "string" && ERROR_CODES.includes(d.error) ? (d.error as ExtensionLinkError) : "save_failed" }, // selain itu: ditolak dengan kode galat yang dikenal
    // Callback onTimeout: tidak ada jawaban sama sekali.
    () => ({ status: "no_extension" }),
    opts, // opsi
  );
}

/**
 * Hasil pingExtension().
 * - present: ekstensi menjawab (terpasang dan aktif);
 * - connected: ekstensi sudah punya token tersimpan (belum tentu masih berlaku); hanya bermakna bila present true;
 * - version: versi ekstensi, atau null.
 */
export interface PingResult {
  present: boolean; // ekstensi terdeteksi
  /** Ekstensi sudah punya token tersimpan (belum tentu masih berlaku). Hanya ada bila `present`. */
  connected: boolean;
  version: string | null; // versi ekstensi
}

/**
 * [pingExtension]
 * Bertanya apakah ekstensi ada, TANPA mengirim token. Dipakai untuk memutuskan apakah layak membuat token baru.
 * Parameter: `host` (bawaan window asli), `opts`. Nilai kembali: Promise<PingResult>.
 * Bila host tidak ada atau tidak ada jawaban dalam 1,2 detik, hasilnya `absent` ({ present: false, connected: false, version: null }).
 */
/** Tanya apakah ekstensi ada, tanpa mengirim token. */
export function pingExtension(host: BridgeHost | null = currentHost(), opts: BridgeOptions = {}): Promise<PingResult> {
  // Hasil bila ekstensi tidak ada.
  const absent: PingResult = { present: false, connected: false, version: null };
  // Tanpa host: tidak ada.
  if (!host) return Promise.resolve(absent);
  // Nonce.
  const nonce = opts.nonce ?? makeNonce();
  // Kirim ping dan tunggu sapaan.
  return exchange<PingResult>(
    host, // jendela
    { type: EXT_BRIDGE_PING, nonce }, // pesan ping
    EXT_BRIDGE_HELLO, // jenis balasan sapaan
    nonce, // nonce
    opts.timeoutMs ?? EXT_PING_TIMEOUT_MS, // batas waktu ping
    // Callback onReply untuk ping: ekstensi menjawab "hello", jadi present true. `connected` true hanya bila balasan
    // menyatakannya persis `true`; versi dipakai bila berupa string.
    (d) => ({ present: true, connected: d.connected === true, version: typeof d.version === "string" ? d.version : null }),
    () => absent, // bila waktu habis: ekstensi tidak ada
    opts, // opsi
  );
}

/**
 * Token yang baru dibuat backend: teksnya, waktu habis (teks tanggal ISO), dan scope opsional. Berasal dari
 * automationApi.createExtensionToken.
 */
export interface MintedToken {
  token: string; // token mentah (jangan dicatat di log)
  expiresAt: string; // waktu habis token
  scope?: string; // cakupan token (opsional)
}

/**
 * Dependensi connectExtension, semuanya disuntik dari luar (dependency injection) agar fungsi ini bisa dites tanpa jaringan
 * dan tanpa browser (mirip menyuntik service lewat constructor di Laravel).
 * - mint(): minta token baru ke backend.
 * - push(token): titipkan token ke ekstensi.
 * - rememberExpiry(expiresAt): simpan waktu habis (metadata).
 * - rememberAck(userId): catat bahwa ekstensi menjawab untuk akun ini (metadata).
 * - userId: akun yang sedang login.
 */
export interface ConnectDeps {
  mint(): Promise<MintedToken>; // buat token baru lewat backend
  push(token: string): Promise<PushResult>; // dorong token ke ekstensi
  /** Simpan waktu habis token (metadata, bukan token). */
  rememberExpiry(expiresAt: string): void;
  /** Catat ack ekstensi untuk akun ini (metadata). */
  rememberAck(userId: string): void;
  userId: string; // id pengguna yang tersambung
}

/**
 * Hasil connectExtension(), union dengan `status`:
 * - connected: token sampai di ekstensi, dengan waktu habis token;
 * - manual: ekstensi tidak menjawab atau menolak; komponen menampilkan token untuk salin-tempel (token hanya di memori komponen);
 *   `reason` membedakan no_extension dan rejected, `error` hanya ada bila ditolak;
 * - mint_failed: backend gagal membuat token (galat disimpan di `error`).
 */
export type ConnectOutcome =
  | { status: "connected"; expiresAt: string } // tersambung
  /** Ekstensi tidak menjawab atau menolak: pemanggil menampilkan token untuk salin tempel (hanya di memori komponen). */
  | { status: "manual"; reason: "no_extension" | "rejected"; error?: ExtensionLinkError; token: string; expiresAt: string }
  | { status: "mint_failed"; error: unknown }; // pembuatan token gagal

/**
 * Variabel tingkat modul (satu salinan untuk seluruh aplikasi) yang menyimpan Promise connectExtension yang sedang berjalan.
 * Pola ini disebut "single flight": selama ada proses berjalan, panggilan baru memakai proses yang sama.
 * `let` karena nilainya berganti: Promise saat berjalan, null saat tidak ada.
 */
let inFlight: Promise<ConnectOutcome> | null = null;

/**
 * [connectExtension]
 * Membuat token baru, lalu menitipkannya ke ekstensi. Satu proses sekaligus.
 * Parameter: `deps` (ConnectDeps). Nilai kembali: Promise<ConnectOutcome>; tidak pernah ditolak.
 * Langkah:
 * 1. Bila `inFlight` ada, kembalikan itu (tombol ditekan dua kali, atau kartu dan pembaruan senyap bersamaan).
 * 2. Minta token via deps.mint(). Bila gagal: `mint_failed`.
 * 3. Catat waktu habis SEGERA (kartu persetujuan memakainya untuk menjelaskan "token habis", apa pun hasil push).
 * 4. Titipkan token via deps.push().
 * 5. Bila ekstensi menjawab ok: catat ack untuk akun ini, hasil `connected`.
 * 6. Selain itu: hasil `manual` yang membawa token untuk salin-tempel.
 * 7. Setelah selesai (sukses atau gagal), `inFlight` dikosongkan (hanya bila masih menunjuk proses ini).
 * Efek samping: memanggil backend (membuat token), menulis metadata ke localStorage lewat deps, mengubah `inFlight`.
 * Kalau diubah: bila penjaga `inFlight` dihapus, klik ganda membuat dua token dan dua pertukaran pesan sekaligus.
 */
/**
 * Buat token baru lalu titipkan ke ekstensi. Satu proses sekaligus: panggilan kedua saat yang pertama berjalan
 * mendapat hasil yang sama (tombol ditekan dua kali, atau kartu dan pembaruan senyap bersamaan).
 */
export function connectExtension(deps: ConnectDeps): Promise<ConnectOutcome> {
  // Sudah ada proses berjalan: pakai yang sama (cegah dobel).
  if (inFlight) return inFlight;
  // Fungsi async yang langsung dipanggil (IIFE: "immediately invoked function expression", tanda kurung pembuka dan
  // penutup `)()`). Hasilnya Promise yang disimpan di `run`.
  const run = (async (): Promise<ConnectOutcome> => {
    // Token yang dibuat.
    let minted: MintedToken;
    try { // pembuatan bisa gagal
      // Minta token baru.
      minted = await deps.mint();
    } catch (error) { // pembuatan gagal
      // Kembalikan status gagal.
      return { status: "mint_failed", error };
    }
    // Waktu habis dicatat segera: kartu persetujuan memakainya untuk alasan token habis, apa pun hasil pushnya.
    deps.rememberExpiry(minted.expiresAt);
    // Dorong token ke ekstensi.
    const pushed = await deps.push(minted.token);
    // Tersambung:
    if (pushed.status === "connected") {
      // Catat ack untuk akun ini.
      deps.rememberAck(deps.userId);
      // Kembalikan tersambung.
      return { status: "connected", expiresAt: minted.expiresAt };
    }
    // Selain itu: salin token manual.
    return {
      status: "manual", // status manual
      reason: pushed.status === "rejected" ? "rejected" : "no_extension", // alasan: ditolak atau tidak ada ekstensi
      // Spread bersyarat: bila ditolak, sisipkan properti `error`; kalau tidak, sisipkan objek kosong (tidak ada properti).
      // Dengan begini `error` benar-benar tidak ada (bukan undefined) pada hasil "no_extension".
      ...(pushed.status === "rejected" ? { error: pushed.error } : {}),
      token: minted.token, // token untuk disalin manual
      expiresAt: minted.expiresAt, // waktu habis token
    };
  })(); // akhir fungsi async yang langsung dipanggil
  // Simpan proses yang sedang berjalan agar panggilan berikutnya memakainya.
  inFlight = run;
  // Pembersih: kosongkan penanda bila masih proses ini.
  const clear = () => {
    // Hapus hanya bila belum diganti proses lain.
    if (inFlight === run) inFlight = null;
  };
  // `then(onOk, onErr)`: fungsi `clear` dipasang untuk dua kemungkinan (berhasil atau gagal), sehingga `inFlight` pasti dikosongkan.
  run.then(clear, clear);
  // Kembalikan proses.
  return run;
}

/**
 * [resetExtensionLinkState]
 * Khusus tes: mengosongkan penjaga satu-proses (`inFlight`) dan pencatat percobaan pembaruan terakhir
 * (`lastRenewAttemptAt`), supaya tes tidak saling mempengaruhi lewat variabel tingkat modul.
 */
/** Hanya untuk tes: lepaskan penjaga satu-proses. */
export function resetExtensionLinkState(): void {
  // Kosongkan proses berjalan (untuk tes).
  inFlight = null;
  // Kosongkan catatan percobaan perpanjangan.
  lastRenewAttemptAt = null;
}

/**
 * Masukan keputusan pembaruan senyap (shouldRenewExtensionToken), semuanya data murni sehingga mudah dites:
 * - userId: akun login;
 * - now: waktu sekarang (ms);
 * - linkUserId: akun yang terakhir dijawab ack di browser ini (null = belum pernah tersambung lewat jembatan);
 * - tokenExpiresAtMs: waktu habis token terakhir yang dibuat di browser ini (ms), atau null;
 * - lastAttemptAt: waktu percobaan pembaruan terakhir (ms), atau null.
 */
export interface RenewInput {
  userId: string; // id pengguna
  now: number; // waktu sekarang (ms)
  /** Akun yang terakhir dijawab ack di browser ini. null = belum pernah tersambung lewat jembatan. */
  linkUserId: string | null;
  /** Waktu habis token terakhir yang dibuat di browser ini (ms), atau null bila tidak diketahui. */
  tokenExpiresAtMs: number | null;
  lastAttemptAt: number | null; // waktu percobaan perpanjangan terakhir
}

/**
 * [shouldRenewExtensionToken]
 * Memutuskan apakah token perlu diperbarui diam-diam (tanpa pengguna menekan apa pun).
 * Nilai kembali: true bila SEMUA syarat terpenuhi:
 * 1. userId ada dan sama dengan linkUserId (akun ini sudah pernah menyambungkan ekstensi lewat jembatan);
 * 2. percobaan sebelumnya tidak baru saja terjadi (lebih lama dari EXT_RENEW_RETRY_MS, 5 menit);
 * 3. waktu habis token tidak diketahui (dianggap perlu), atau sisa umur <= EXT_RENEW_BEFORE_MS (1 jam; token yang sudah
 *    habis menghasilkan sisa negatif sehingga juga lolos).
 * Kalau diubah: melepas syarat 1 membuat pengguna yang tidak pernah memasang ekstensi tetap dibuatkan token tiap 5 menit.
 */
/**
 * Perlu memperbarui token tanpa pengguna menekan apa pun? Hanya bila akun ini sudah pernah dijawab ack oleh ekstensi
 * (pengguna pernah menyambungkan dan ekstensinya ada), token sudah habis atau tinggal <= 60 menit (waktu habis tidak
 * diketahui dianggap perlu), dan percobaan sebelumnya tidak baru saja gagal.
 */
export function shouldRenewExtensionToken(input: RenewInput): boolean {
  // Hanya akun yang pernah tersambung lewat jembatan yang diperpanjang.
  if (!input.userId || input.linkUserId !== input.userId) return false;
  // Percobaan terakhir kurang dari 5 menit lalu: tunggu.
  if (input.lastAttemptAt !== null && input.now - input.lastAttemptAt < EXT_RENEW_RETRY_MS) return false;
  // Waktu habis tidak diketahui: perpanjang.
  if (input.tokenExpiresAtMs === null || !Number.isFinite(input.tokenExpiresAtMs)) return true;
  // Perpanjang bila sisa waktu 1 jam atau kurang.
  return input.tokenExpiresAtMs - input.now <= EXT_RENEW_BEFORE_MS;
}

/**
 * Dependensi pembaruan senyap: semua dependensi ConnectDeps (`extends`) ditambah:
 * - ping(): tanya apakah ekstensi ada;
 * - now(): jam (bisa diganti di tes);
 * - readLinkUserId(): akun terakhir yang dijawab ack;
 * - readTokenExpiresAtMs(): waktu habis token tersimpan.
 */
export interface RenewDeps extends ConnectDeps {
  ping(): Promise<PingResult>; // ping ekstensi
  now(): number; // waktu sekarang
  readLinkUserId(): string | null; // id akun yang terakhir tersambung
  readTokenExpiresAtMs(): number | null; // waktu habis token tersimpan
}

/**
 * Hasil renewExtensionIfNeeded: skipped (tidak perlu), no_extension (ekstensi tidak ada, tidak ada token dibuat),
 * renewed (berhasil), manual_needed (ekstensi menolak atau tidak menjawab saat token dititipkan), mint_failed.
 */
export type RenewOutcome = "skipped" | "no_extension" | "renewed" | "manual_needed" | "mint_failed";

/**
 * Variabel tingkat modul: waktu percobaan pembaruan terakhir (ms). Dipakai sebagai peredam (throttle) 5 menit.
 * Direset ke null bila pembaruan berhasil, supaya pembaruan berikutnya (bila perlu) tidak menunggu 5 menit lagi.
 */
let lastRenewAttemptAt: number | null = null;

/**
 * [renewExtensionIfNeeded]
 * Pembaruan senyap: bila perlu, tanya dulu apakah ekstensi ada (tanpa membuat token), baru buat token dan titipkan. Dengan
 * cara ini ekstensi yang tidak ada tidak membuat token terbuang tiap lima menit.
 * Parameter: `deps` (RenewDeps). Nilai kembali: Promise<RenewOutcome>.
 * Langkah:
 * 1. Hitung `needed` lewat shouldRenewExtensionToken. Bila tidak: "skipped".
 * 2. Catat waktu percobaan SEKARANG (sebelum ping), supaya kegagalan pun diredam 5 menit.
 * 3. ping(): bila ekstensi tidak ada: "no_extension".
 * 4. connectExtension(deps): bila berhasil, kosongkan pencatat dan hasilkan "renewed".
 * 5. Selain itu: "mint_failed" bila token gagal dibuat, atau "manual_needed".
 * Efek samping: bisa memanggil backend dan mengubah metadata di localStorage; mengubah lastRenewAttemptAt.
 * Dipanggil dari ExtensionKeeper.tsx dengan `.catch(() => undefined)`: galat apa pun diabaikan karena percobaan berikutnya 5 menit lagi.
 */
/**
 * Pembaruan senyap: bila perlu, tanya dulu apakah ekstensi ada (tanpa membuat token), baru buat token dan titipkan.
 * Ekstensi yang tidak ada tidak membuat token terbuang tiap lima menit.
 */
export async function renewExtensionIfNeeded(deps: RenewDeps): Promise<RenewOutcome> {
  // Waktu sekarang.
  const now = deps.now();
  // Perlu perpanjangan?
  const needed = shouldRenewExtensionToken({
    userId: deps.userId, // id pengguna
    now, // waktu
    linkUserId: deps.readLinkUserId(), // akun tersambung terakhir
    tokenExpiresAtMs: deps.readTokenExpiresAtMs(), // waktu habis token
    lastAttemptAt: lastRenewAttemptAt, // percobaan terakhir
  });
  // Tidak perlu: lewati.
  if (!needed) return "skipped";
  // Catat percobaan.
  lastRenewAttemptAt = now;
  // Ping ekstensi.
  const ping = await deps.ping();
  // Tidak ada ekstensi: berhenti.
  if (!ping.present) return "no_extension";
  // Buat token baru dan dorong.
  const outcome = await connectExtension(deps);
  // Berhasil:
  if (outcome.status === "connected") {
    // Hapus catatan percobaan.
    lastRenewAttemptAt = null;
    // Perpanjangan berhasil.
    return "renewed";
  }
  // Gagal membuat token atau butuh manual.
  return outcome.status === "mint_failed" ? "mint_failed" : "manual_needed";
}

/**
 * [browserLinkDeps]
 * Merakit dependensi NYATA (window, localStorage, pembuat token dari API) untuk komponen.
 * Parameter: `userId`, `mint` (fungsi pembuat token, dari komponen). Nilai kembali: RenewDeps (yang juga memenuhi ConnectDeps).
 * Tiap properti hanya meneruskan ke fungsi yang sudah ada: push -> pushTokenToExtension, ping -> pingExtension,
 * rememberExpiry/rememberAck -> penyimpan metadata, now -> Date.now, readLinkUserId -> `readExtensionLink()?.userId ?? null`
 * (optional chaining + nilai cadangan null), readTokenExpiresAtMs -> readStoredExtensionTokenExpiry.
 */
/** Dependensi nyata untuk komponen: `window`, localStorage, dan pembuat token dari API. */
export function browserLinkDeps(
  userId: string, // id pengguna
  mint: () => Promise<MintedToken>, // pembuat token
): RenewDeps {
  // Susun dependensi dengan fungsi browser nyata.
  return {
    userId, // id pengguna
    mint, // pembuat token
    push: (token) => pushTokenToExtension(token), // dorong lewat jendela
    ping: () => pingExtension(), // ping lewat jendela
    rememberExpiry: (expiresAt) => rememberExtensionTokenExpiry(expiresAt), // simpan waktu habis token
    rememberAck: (id) => rememberExtensionLink(id), // simpan ack akun
    now: () => Date.now(), // jam sekarang
    readLinkUserId: () => readExtensionLink()?.userId ?? null, // id akun tersambung
    readTokenExpiresAtMs: () => readStoredExtensionTokenExpiry(), // waktu habis token tersimpan
  };
}

/**
 * [EXTENSION_CONNECTED_TEXT]
 * Teks tetap untuk pengguna awam (tanpa istilah teknis), dipakai komponen sambungan ekstensi:
 * - EXTENSION_CONNECTED_TEXT, EXTENSION_AUTO_RENEW_NOTE: kartu Hubungkan ekstensi saat berhasil.
 * - EXTENSION_NOT_REACHED_TEXT, EXTENSION_REJECTED_TEXT: mode manual (ekstensi tidak menjawab atau menolak).
 * - EXTENSION_RECONNECT_LABEL, EXTENSION_RECONNECTING_LABEL, EXTENSION_RECONNECT_FAILED_TEXT,
 *   EXTENSION_RECONNECT_MINT_FAILED_TEXT, EXTENSION_OPEN_SETTINGS_LABEL: tombol Hubungkan ulang di kartu persetujuan.
 * - EXTENSION_RECONNECTED_TEXT: ditampilkan di AgentApplyStatus.tsx setelah tersambung kembali.
 */
/** Teks untuk pengguna awam. Tanpa istilah teknis. */
export const EXTENSION_CONNECTED_TEXT = "Ekstensi tersambung.";
export const EXTENSION_AUTO_RENEW_NOTE = "Sambungan diperbarui otomatis selama Applify terbuka di browser ini."; // teks penjelasan perpanjangan otomatis
export const EXTENSION_NOT_REACHED_TEXT =
  "Ekstensi Applify tidak menjawab. Pastikan ekstensinya sudah terpasang dan dinyalakan di Chrome atau Edge ini, lalu muat ulang halaman ini dan coba lagi. Atau sambungkan sendiri dengan token di bawah."; // isi teks: ekstensi tidak menjawab
export const EXTENSION_REJECTED_TEXT =
  "Ekstensi menolak token ini. Muat ulang halaman ini lalu coba lagi. Bila tetap gagal, pasang versi ekstensi terbaru atau sambungkan sendiri dengan token di bawah."; // isi teks: ekstensi menolak token
export const EXTENSION_RECONNECT_LABEL = "Hubungkan ulang ekstensi"; // label tombol
export const EXTENSION_RECONNECTING_LABEL = "Menyambungkan..."; // label saat berjalan
// Teks setelah tersambung kembali.
export const EXTENSION_RECONNECTED_TEXT =
  "Ekstensi tersambung kembali. Ekstensi mengambil tugas ini sebentar lagi; kamu tidak perlu menyalin token."; // isi teks
// Teks bila hubungkan ulang gagal.
export const EXTENSION_RECONNECT_FAILED_TEXT =
  "Ekstensi Applify tidak menjawab. Pastikan ekstensinya terpasang dan dinyalakan di Chrome atau Edge ini, lalu muat ulang halaman ini dan coba lagi. Bila tetap gagal, sambungkan sendiri dari Pengaturan."; // isi teks
// Teks bila token gagal dibuat.
export const EXTENSION_RECONNECT_MINT_FAILED_TEXT =
  "Sambungan belum bisa dibuat. Periksa koneksi internetmu lalu tekan Hubungkan ulang ekstensi lagi."; // isi teks
export const EXTENSION_OPEN_SETTINGS_LABEL = "Buka Pengaturan"; // label tombol buka Pengaturan

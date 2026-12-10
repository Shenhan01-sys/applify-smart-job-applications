/**
 * =====================================================================================================
 * extensionWaitReason.ts : menjelaskan KENAPA tugas ekstensi browser masih menunggu, plus penyimpanan
 *                          metadata sambungan ekstensi di browser
 * =====================================================================================================
 *
 * PERAN FILE
 * Salah satu jalur kirim lamaran memakai ekstensi Chrome/Edge milik pengguna. Tugasnya masuk antrean
 * (`automation_queue`, job_type `extension_apply`) dan ekstensi mengambilnya. Tugas bisa diam lama, dan
 * pengguna awam tidak tahu sebabnya. File ini membaca satu baris antrean lalu menjawab: apakah izin situs
 * belum diberikan, ekstensi belum mengambil tugas, atau token sambungan ekstensi sudah habis. Jawabannya
 * dipakai untuk menampilkan petunjuk yang konkret. File ini juga menyimpan metadata kecil (waktu habis token
 * dan waktu ekstensi terakhir menjawab ack) di `localStorage`.
 *
 * `localStorage` adalah penyimpanan kunci-nilai di browser pengguna yang tetap ada walau tab ditutup. Mirip
 * cookie atau session di Laravel, tetapi tinggal di sisi browser dan TIDAK ikut dikirim ke server.
 *
 * POSISI DI ALUR APPLIFY
 *   Ekstensi (extension/, melepas tugas dengan error_message berawalan "permission_required:<host>")
 *     -> baris `automation_queue` di Supabase
 *     -> src/lib/agentApplyStatus.ts dan src/lib/statusLabels.ts : describeExtensionWait / extensionWaitHint
 *        untuk label status kartu persetujuan
 *     -> src/components/AgentApplyStatus.tsx : reconnectFixesWait (menampilkan tombol Hubungkan ulang)
 *     -> src/components/ExtensionConnectCard.tsx dan src/lib/extensionLink.ts : menyimpan dan membaca
 *        waktu habis token dan metadata sambungan
 *     -> src/lib/signOutCleanup.ts : menghapus semua kunci berawalan "applify_ext_" saat keluar akun
 *   Kembaran di backend: backend services/extension-wait-reason.ts (parser dan ambang yang sama, wajib dijaga sama).
 *   Tes: tests/extensionWaitReason.test.ts dan tests/extensionLink.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * `automation_queue` mirip tabel `jobs` pada Laravel Queue (ada status, jadwal, dan pesan galat). Menyelipkan
 * kode alasan di awal kolom teks `error_message` mirip menyimpan penanda di kolom `exception` karena tidak
 * ada kolom khusus. Fungsi `describeExtensionWait` mirip accessor di model yang mengubah baris mentah
 * menjadi status yang mudah dibaca view.
 *
 * DAFTAR ISI
 *   ExtensionWaitReason, ExtensionWait, ExtensionWaitRow : tipe data
 *   EXTENSION_TOKEN_EXPIRY_KEY, rememberExtensionTokenExpiry(), readStoredExtensionTokenExpiry() : waktu habis token
 *   EXTENSION_LINK_KEY, ExtensionLinkMeta, rememberExtensionLink(), readExtensionLink(),
 *     clearExtensionLink(), readExtensionAckAt()         : metadata sambungan ekstensi
 *   NO_EXTENSION_SEEN_AFTER_MS                           : ambang 60 detik
 *   parsePermissionRequired()                            : membaca kode izin dari error_message
 *   describeExtensionWait()                              : fungsi utama penentu alasan
 *   permissionRequiredHint, NO_EXTENSION_SEEN_HINT, TOKEN_EXPIRED_HINT, extensionWaitHint(), reconnectFixesWait()
 *                                                        : teks petunjuk dan penentu tombol
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa alasannya diselipkan di awal error_message, tidak dibuatkan kolom baru?"
 *    Jawab: sesuai komentar di bawah, tabel antrean tidak punya kolom alasan, jadi ekstensi mengirim kode
 *    sebagai awalan yang stabil. Alasan pastinya tidak dijelaskan lebih jauh di kode; kemungkinan untuk menghindari
 *    perubahan skema database (dugaan).
 * 2. "Kenapa token_expired diprioritaskan di atas alasan lain?"
 *    Jawab: ekstensi dengan token habis berhenti mengambil tugas tanpa memberi tahu server, jadi semua
 *    gejala lain (tugas diam, "belum terlihat") sebenarnya turunan dari token habis.
 * 3. "Kenapa ambang 'ekstensi belum terlihat' sekarang 60 detik, dulu 5 menit?"
 *    Jawab: menurut catatan lama, tugas pernah diam 10 menit pada insiden 3 Desember 2026. Ambang disamakan
 *    dengan periode poll ekstensi (satu menit) dan backend ikut disamakan ke 60 detik.
 * 4. "Bagaimana kalau localStorage dimatikan atau mode privat?"
 *    Jawab: semua akses dibungkus try/catch. Hasilnya null: alasan "token habis" tidak muncul, tetapi petunjuk
 *    berbasis waktu dan tombol Hubungkan tetap jalan.
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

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
 * ExtensionWaitReason: tiga kemungkinan alasan tugas ekstensi menunggu (union type literal TypeScript:
 * variabel bertipe ini hanya boleh salah satu dari tiga teks itu).
 *  - permission_required : pengguna belum memberi izin untuk situs ATS (sistem lowongan) di ekstensi.
 *  - no_extension_seen   : sudah lewat 60 detik dan belum ada ekstensi aktif yang mengambil tugas.
 *  - token_expired       : token sambungan ekstensi di browser ini sudah habis masa berlakunya.
 */
/**
 * `token_expired` hanya ada di frontend (OTO-12): backend tidak mencatat 401 ekstensi, jadi frontend memakai waktu habis
 * token yang ia simpan sendiri saat token dibuat di Pengaturan. Backend tetap mengenal dua alasan lainnya.
 */
export type ExtensionWaitReason = "permission_required" | "no_extension_seen" | "token_expired";

/**
 * ExtensionWait: hasil `describeExtensionWait`. Nama field sengaja berbentuk snake_case (extension_wait_reason)
 * agar bisa digabungkan langsung ke objek baris antrean di bagian lain (tanpa konversi nama).
 * `reason` null berarti tidak ada alasan khusus: teks menunggu biasa tetap dipakai.
 */
export interface ExtensionWait {
  extension_wait_reason: ExtensionWaitReason | null; // alasan tugas ekstensi menunggu, atau null
  /** Host yang butuh izin; hanya terisi untuk `permission_required` yang membawa host. */
  extension_wait_host: string | null;
}

/**
 * ExtensionWaitRow: bagian baris `automation_queue` yang dibutuhkan fungsi ini. Semua field opsional (`?`)
 * dan boleh null karena baris datang dari dua sumber (baris antrean langsung dan kartu persetujuan,
 * yang menamai kolom waktu berbeda: created_at vs queue_created_at). Masukan dari database tidak dipercaya,
 * jadi tiap field diperiksa tipenya sebelum dipakai.
 */
export interface ExtensionWaitRow {
  job_type?: string | null; // jenis tugas
  status?: string | null; // status tugas
  error_message?: string | null; // pesan galat tugas
  scheduled_at?: string | null; // jadwal tugas
  /** automation_queue.created_at (kartu persetujuan menyebutnya queue_created_at). Dipakai bila scheduled_at kosong. */
  created_at?: string | null;
  queue_created_at?: string | null; // waktu tugas dibuat
}

// Kode alasan izin, persis seperti yang dikirim ekstensi sebagai awalan error_message.
const PERMISSION_REQUIRED_CODE = "permission_required";
// Teks pesan lama (sebelum ada awalan kode). Baris lama dengan teks persis ini tetap dibaca sebagai alasan izin.
const LEGACY_PERMISSION_TEXT = "Izin situs ATS belum diberikan di ekstensi.";
// Awalan lengkap "permission_required:" (template literal `${...}` menyisipkan konstanta di atas).
const PREFIX = `${PERMISSION_REQUIRED_CODE}:`;
// Pola nama host (domain) yang sah, mis. "jobs.lever.co". Dibaca dari kiri ke kanan:
//   ^                                   awal teks
//   [a-z0-9]                            karakter pertama label: huruf kecil atau angka
//   (?:[a-z0-9-]*[a-z0-9])?             (opsional) bagian tengah huruf/angka/strip, tetapi label TIDAK boleh
//                                       berakhir dengan strip; `(?:...)` adalah grup tanpa penangkapan
//   (?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+   satu atau lebih label tambahan, masing-masing diawali titik;
//                                       tanda `+` mewajibkan MINIMAL satu titik, jadi "localhost" ditolak
//   $                                   akhir teks
// Tidak ada flag `i` (huruf besar tidak diterima); cleanHost() mengecilkan huruf lebih dulu.
// Kalau diubah: melonggarkan pola ini (mis. mengizinkan spasi atau karakter khusus) berisiko menampilkan teks
// sembarang dari error_message sebagai "host" di petunjuk untuk pengguna.
const HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Nama kunci di localStorage tempat waktu habis token ekstensi disimpan (teks ISO 8601, mis.
 * "2026-12-10T08:00:00.000Z"). Awalan "applify_ext_" penting: `signOutCleanup.ts` menghapus semua kunci
 * berawalan itu saat pengguna keluar akun, jadi data tidak tertinggal di browser bersama.
 * Kalau diubah: mengganti nama kunci membuat nilai lama tidak terbaca lagi (dianggap tidak ada), dan awalan
 * yang berbeda membuat kunci ini lolos dari pembersihan saat keluar akun.
 */
/** Kunci penyimpanan browser untuk waktu habis token ekstensi terakhir yang dibuat di browser ini (ISO). */
export const EXTENSION_TOKEN_EXPIRY_KEY = "applify_ext_token_expires_at";

/**
 * Menyimpan waktu habis token ekstensi ke localStorage.
 *
 * Parameter: expiresAt, teks tanggal ISO (atau null/undefined bila tidak diketahui).
 * Nilai kembali: tidak ada (`void`).
 * Langkah: (1) hentikan bila `localStorage` tidak ada (mis. dijalankan di Node saat tes); (2) ubah teks ke
 * milidetik dengan `Date.parse` (bukan teks atau tidak terbaca = NaN); (3) bila valid, simpan dalam bentuk ISO
 * baku (`new Date(at).toISOString()`); bila tidak valid, HAPUS nilai lama agar tidak ada nilai basi.
 * Efek samping: menulis atau menghapus satu kunci di localStorage. Kegagalan menulis (mode privat, kuota,
 * penyimpanan diblokir) ditelan oleh `catch` dan tidak melempar galat.
 * Kalau diubah: bila cabang hapus dibuang, token yang sudah diganti tanpa tanggal valid tetap membawa waktu
 * habis lama dan UI bisa salah menuduh "token habis".
 */
/** Simpan waktu habis token terbaru. Gagal menyimpan (mode privat, penyimpanan diblokir) diabaikan. */
export function rememberExtensionTokenExpiry(expiresAt: string | null | undefined): void {
  try { // penyimpanan bisa melempar galat
    // `typeof x === "undefined"` aman dipakai pada variabel global yang mungkin belum ada (tidak melempar
    // ReferenceError seperti membaca langsung `localStorage`).
    if (typeof localStorage === "undefined") return;
    // NaN = "Not a Number": hasil `Date.parse` untuk teks yang bukan tanggal.
    const at = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
    // Tanggal valid: simpan dalam format ISO.
    if (Number.isFinite(at)) localStorage.setItem(EXTENSION_TOKEN_EXPIRY_KEY, new Date(at).toISOString());
    // Selain itu: hapus catatan lama.
    else localStorage.removeItem(EXTENSION_TOKEN_EXPIRY_KEY);
  } catch { // penyimpanan tidak tersedia
    // Penyimpanan tidak tersedia: alasan token habis tidak muncul, petunjuk lima menit tetap jalan.
  }
}

/**
 * Membaca waktu habis token yang tersimpan.
 * Nilai kembali: waktu dalam milidetik sejak 1 Januari 1970 (bentuk angka yang dipahami JavaScript untuk
 * perbandingan waktu), atau null bila tidak ada, rusak, atau localStorage tidak tersedia.
 * Efek samping: hanya membaca. Kalau diubah: bila nilai rusak tidak lagi dikembalikan sebagai null,
 * perbandingan `tokenExpiresAtMs <= now` di describeExtensionWait bisa memakai NaN dan hasilnya selalu false.
 */
/** Waktu habis token tersimpan (ms), atau null bila tidak ada, rusak, atau penyimpanan tidak tersedia. */
export function readStoredExtensionTokenExpiry(): number | null {
  try { // penyimpanan bisa melempar galat
    // Tanpa penyimpanan: null.
    if (typeof localStorage === "undefined") return null;
    // Baca catatan.
    const raw = localStorage.getItem(EXTENSION_TOKEN_EXPIRY_KEY);
    // Ubah ke milidetik.
    const at = raw ? Date.parse(raw) : NaN;
    // Valid: kembalikan; selain itu null.
    return Number.isFinite(at) ? at : null;
  } catch { // galat akses
    // null.
    return null;
  }
}

/**
 * EXTENSION_LINK_KEY: nama kunci localStorage untuk metadata sambungan ekstensi (JSON berisi `userId` dan
 * `ackedAt`). Isinya hanya metadata, TIDAK PERNAH token rahasia. Awalan "applify_ext_" dibersihkan saat keluar akun.
 * Kalau diubah: sama seperti kunci waktu habis token, ganti nama = data lama tidak terbaca lagi.
 */
/**
 * UAT-048 (3 Des 2026): metadata sambungan jembatan di browser ini: akun yang terakhir dijawab ack oleh ekstensi dan kapan.
 * Hanya metadata (id akun, waktu ISO), tidak pernah token. Dipakai untuk pembaruan senyap dan untuk memberi ekstensi
 * waktu mengambil tugas sesudah disambungkan ulang. Dihapus saat keluar akun (`signOutCleanup.ts`, awalan `applify_ext_`).
 */
export const EXTENSION_LINK_KEY = "applify_ext_link";

/**
 * ExtensionLinkMeta: bentuk metadata yang disimpan di bawah EXTENSION_LINK_KEY.
 *  - userId  : id akun Applify yang terakhir dijawab ack oleh ekstensi di browser ini.
 *  - ackedAt : waktu ack terakhir (teks ISO 8601).
 * "Ack" (acknowledge) = ekstensi membalas "aku hidup dan tersambung" ketika halaman Applify menyapanya.
 */
export interface ExtensionLinkMeta {
  userId: string; // id pengguna
  ackedAt: string; // waktu ack ekstensi
}

/**
 * Mengambil objek penyimpanan browser (localStorage) dengan aman.
 * Nilai kembali: objek `Storage`, atau null bila tidak ada (mis. dijalankan di Node) atau pengaksesan melempar
 * galat (di beberapa browser, membaca `localStorage` saja bisa melempar SecurityError bila penyimpanan diblokir).
 * Dipakai oleh fungsi tautan di bawah agar semuanya cukup `browserStorage()?.metode()` tanpa mengulang pemeriksaan.
 */
function browserStorage(): Storage | null {
  try { // penyimpanan bisa melempar galat
    // Di server: null; selain itu localStorage.
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch { // galat akses
    // null.
    return null;
  }
}

/**
 * Mencatat bahwa ekstensi baru saja menjawab ack untuk akun ini.
 *
 * Parameter: userId (id akun; kosong = tidak melakukan apa-apa), now (waktu dalam ms; bawaan `Date.now()`,
 * parameter ini ada agar tes bisa memberi waktu palsu).
 * Efek samping: menulis JSON `{ userId, ackedAt }` ke localStorage. Gagal menulis ditelan.
 * `satisfies ExtensionLinkMeta` (fitur TypeScript 4.9) memeriksa bahwa objek yang ditulis cocok dengan bentuk
 * ExtensionLinkMeta TANPA mengubah tipenya. Ini hanya pemeriksaan saat kompilasi; tidak ada efek saat jalan.
 * Kalau diubah: menghilangkan `if (!userId) return` membuat id kosong ikut tersimpan dan sambungan untuk
 * "akun kosong" tampak sah.
 */
/** Catat bahwa ekstensi baru saja menjawab ack untuk akun ini. Gagal menyimpan diabaikan. */
export function rememberExtensionLink(userId: string, now: number = Date.now()): void {
  try { // penyimpanan bisa melempar galat
    // Tanpa id pengguna: tidak mencatat.
    if (!userId) return;
    // Simpan id pengguna dan waktu ack sebagai JSON.
    browserStorage()?.setItem(EXTENSION_LINK_KEY, JSON.stringify({ userId, ackedAt: new Date(now).toISOString() } satisfies ExtensionLinkMeta));
  } catch { // penyimpanan tidak tersedia
    // Penyimpanan tidak tersedia: pembaruan senyap tidak jalan, tombol Hubungkan tetap bekerja.
  }
}

/**
 * Membaca dan memvalidasi metadata sambungan.
 * Nilai kembali: ExtensionLinkMeta, atau null bila tidak ada, bukan JSON, bentuknya salah, atau penyimpanan tidak ada.
 * Langkah: (1) ambil teks mentah; (2) `JSON.parse`; (3) periksa `userId` teks tidak kosong dan `ackedAt` teks yang
 * terbaca sebagai tanggal; (4) kembalikan objek BARU berisi hanya dua field itu (field asing dibuang).
 * `as Partial<ExtensionLinkMeta> | null` memberi tahu compiler bahwa hasil parse mungkin tidak lengkap;
 * validasi manual di bawah menggantikan jaminan tipe yang tidak ada saat jalan.
 * Kalau diubah: melewatkan validasi membuat data rusak di localStorage (mis. diedit manual) bisa lolos dan
 * dipakai menghitung jendela satu menit dengan tanggal tidak sah.
 */
/** Metadata sambungan tersimpan, atau null bila tidak ada, rusak, atau penyimpanan tidak tersedia. */
export function readExtensionLink(): ExtensionLinkMeta | null {
  try { // penyimpanan bisa melempar galat
    // Baca catatan.
    const raw = browserStorage()?.getItem(EXTENSION_LINK_KEY);
    // Kosong: null.
    if (!raw) return null;
    // Parse JSON.
    const parsed = JSON.parse(raw) as Partial<ExtensionLinkMeta> | null;
    // Bentuk tidak sah atau waktu tidak valid: null.
    if (!parsed || typeof parsed.userId !== "string" || !parsed.userId || typeof parsed.ackedAt !== "string" || !Number.isFinite(Date.parse(parsed.ackedAt))) return null;
    // Kembalikan id pengguna dan waktu ack.
    return { userId: parsed.userId, ackedAt: parsed.ackedAt };
  } catch { // JSON rusak atau penyimpanan gagal
    // null.
    return null;
  }
}

/**
 * Menghapus metadata sambungan. Kegagalan diabaikan. Efek samping: menghapus satu kunci localStorage.
 * Catatan: saat file ini diberi komentar, pencarian di folder src tidak menemukan pemanggil fungsi ini
 * (kemungkinan hanya dipakai tes atau disiapkan untuk kebutuhan nanti). Pembersihan saat keluar akun ditangani
 * `signOutCleanup.ts` lewat awalan kunci, bukan lewat fungsi ini.
 */
export function clearExtensionLink(): void {
  try { // penyimpanan bisa melempar galat
    // Hapus catatan.
    browserStorage()?.removeItem(EXTENSION_LINK_KEY);
  } catch { // abaikan galat
    // diabaikan
  }
}

/**
 * Waktu ack terakhir untuk satu akun.
 * Parameter: userId, opsional. Bila diberikan dan berbeda dari akun yang tersimpan, hasilnya null
 * (akun lain di browser yang sama tidak dihitung). Bila tidak diberikan, akun apa pun diterima.
 * Nilai kembali: milidetik (`Date.parse`), atau null. Efek samping: hanya membaca.
 * Kalau diubah: tanpa pemeriksaan akun, pengguna A bisa mewarisi "ekstensi baru saja tersambung" dari pengguna B
 * di komputer yang sama, sehingga petunjuk "ekstensi belum terlihat" tertunda salah.
 */
/** Waktu ack terakhir (ms) untuk akun tertentu, atau null. Akun lain di browser yang sama tidak dihitung. */
export function readExtensionAckAt(userId?: string | null): number | null {
  // Baca catatan tautan.
  const link = readExtensionLink();
  // Tanpa catatan, atau akun berbeda: null.
  if (!link || (userId && link.userId !== userId)) return null;
  // Waktu ack dalam milidetik.
  return Date.parse(link.ackedAt);
}

/**
 * NO_EXTENSION_SEEN_AFTER_MS: ambang 60 detik (60 * 1000 milidetik). Tugas `pending` yang jatuh temponya sudah
 * lewat sejauh ini dianggap belum disentuh ekstensi mana pun, lalu alasan "no_extension_seen" dimunculkan.
 * Harus sama dengan ambang di backend (services/extension-wait-reason.ts).
 * Kalau diubah: angka lebih kecil membuat peringatan "ekstensi belum mengambil tugas" muncul lebih cepat
 * (risiko peringatan palsu bila ekstensi hanya terlambat sedikit); angka lebih besar membuat pengguna
 * menunggu lebih lama tanpa petunjuk, seperti insiden 5 menit yang diperbaiki.
 */
// STATUS UAT-048: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionWaitReason.test.ts) | E2E BELUM
/**
 * Tugas pending yang jatuh temponya terlewat sejauh ini belum disentuh ekstensi mana pun. Dulu 5 menit; insiden
 * 3 Des 2026 (Lever Insider One): tugas diam 10 menit sementara responden awam tidak tahu apa yang salah. Sekarang
 * satu menit, sama dengan periode poll ekstensi: ekstensi yang hidup dan tersambung mengambil tugas dalam satu putaran,
 * dan tombol Hubungkan ulang juga memicu poll langsung. Ambang backend `services/extension-wait-reason.ts` disamakan ke 60 detik (REQ-056, 5 Des 2026); jaga keduanya tetap sama.
 */
export const NO_EXTENSION_SEEN_AFTER_MS = 60 * 1000;

/**
 * Membersihkan dan memvalidasi nama host.
 * Parameter: raw, calon host. Nilai kembali: host huruf kecil bila valid, atau null.
 * Langkah: trim + huruf kecil; panjang maksimal 253 karakter (batas panjang nama domain); cocok dengan HOST_RE.
 * Kalau diubah: bila validasi dihapus, teks bebas dari error_message bisa tampil di petunjuk sebagai "host".
 */
function cleanHost(raw: string): string | null {
  // Host huruf kecil tanpa spasi.
  const host = raw.trim().toLowerCase();
  // Hanya host sah dengan panjang paling banyak 253 karakter.
  return host.length <= 253 && HOST_RE.test(host) ? host : null;
}

/**
 * Membaca kode "izin situs belum diberikan" dari `error_message` baris antrean.
 *
 * Parameter: errorMessage, nilai apa pun (kolom database bisa berisi apa saja).
 * Nilai kembali: `{ host }` bila pesan menunjukkan alasan izin (host null untuk pesan lama atau host rusak);
 * null bila bukan alasan izin.
 *
 * Langkah:
 *  1. Bukan teks = null.
 *  2. Regex `/[\r\n\t]+/g` mengganti satu atau lebih karakter kontrol (baris baru, tab) menjadi satu spasi;
 *     lalu `.trim()`. Teks kosong = null.
 *  3. Bila sama persis dengan pesan lama atau kode polos "permission_required": `{ host: null }`.
 *  4. Bila tidak berawalan "permission_required:": null.
 *  5. Ambil bagian setelah awalan, ambil kata pertama saja (`split(/\s/, 1)[0]`: pisah di spasi, batasi 1 hasil;
 *     `?? ""` menjaga agar hasil tidak undefined), lalu validasi lewat cleanHost.
 * Efek samping: tidak ada.
 * Kalau diubah: bila baris 4 dihapus, pesan galat lain yang kebetulan memuat teks apa pun dianggap alasan
 * izin dan pengguna diminta mengizinkan situs yang tidak relevan.
 */
/** `{ host }` bila `error_message` membawa alasan izin (host null untuk baris lama atau host rusak), selain itu null. */
export function parsePermissionRequired(errorMessage: unknown): { host: string | null } | null {
  // Bukan teks: null.
  if (typeof errorMessage !== "string") return null;
  // Ganti baris baru dan tab dengan spasi lalu trim.
  const text = errorMessage.replace(/[\r\n\t]+/g, " ").trim();
  // Kosong: null.
  if (!text) return null;
  // Teks lama atau kode tanpa host: izin diperlukan, host tidak diketahui.
  if (text === LEGACY_PERMISSION_TEXT || text === PERMISSION_REQUIRED_CODE) return { host: null };
  // Tanpa awalan permission_required:: bukan alasan izin.
  if (!text.startsWith(PREFIX)) return null;
  // Ambil host sesudah awalan (kata pertama) dan bersihkan.
  return { host: cleanHost(text.slice(PREFIX.length).split(/\s/, 1)[0] ?? "") };
}

/**
 * FUNGSI UTAMA: menentukan alasan satu tugas ekstensi menunggu.
 *
 * Parameter:
 *  - row: baris antrean (atau null/undefined bila tidak ada).
 *  - now: waktu sekarang dalam ms. Bawaan `Date.now()`; ada sebagai parameter agar tes bisa memakai waktu palsu.
 *  - tokenExpiresAtMs: waktu habis token (ms) atau null. Bawaannya DIBACA dari localStorage saat fungsi dipanggil.
 *  - lastAckAtMs: waktu ack terakhir ekstensi (ms) atau null. Bawaannya juga dibaca dari localStorage.
 *  (Nilai bawaan parameter dihitung setiap kali fungsi dipanggil tanpa argumen itu.)
 * Nilai kembali: ExtensionWait. `extension_wait_reason` null berarti tidak ada alasan khusus.
 *
 * Langkah (urutan prioritas):
 *  1. Bila baris kosong, bukan `extension_apply`, atau statusnya bukan `pending`: tidak ada alasan.
 *  2. Bila token sudah habis (waktu habis <= sekarang): "token_expired". Menang atas yang lain.
 *  3. Hitung patokan waktu `since`: jatuh tempo tugas (scheduled_at, bila kosong created_at, bila kosong
 *     queue_created_at), tetapi diundur ke waktu ack terakhir bila lebih baru (`Math.max`). Tujuannya: sesudah
 *     pengguna menyambungkan ulang, ekstensi diberi satu menit penuh untuk mengambil tugas.
 *  4. Bila `since` valid dan sudah >= 60 detik berlalu: "no_extension_seen".
 *  5. Bila error_message membawa kode izin: "permission_required" (membawa host bila ada).
 *  6. Selain itu: tidak ada alasan.
 *
 * Efek samping: tidak ada (selain membaca localStorage lewat nilai bawaan parameter).
 * Kalau diubah: menukar urutan langkah 4 dan 5 membuat pesan izin lama yang sudah basi menutupi kenyataan bahwa
 * ekstensi sebenarnya tidak aktif. Menghapus `Math.max` dengan ack membuat tugas langsung dituduh "belum
 * terlihat" tepat setelah pengguna menyambungkan ulang.
 */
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
  row: ExtensionWaitRow | null | undefined, // baris tugas antrean
  now: number = Date.now(), // waktu acuan
  tokenExpiresAtMs: number | null = readStoredExtensionTokenExpiry(), // waktu habis token tersimpan
  lastAckAtMs: number | null = readExtensionAckAt(), // waktu ack terakhir
): ExtensionWait { // hasil: alasan menunggu dan host
  // Hasil "tidak ada alasan", dipakai ulang di dua tempat return.
  const none: ExtensionWait = { extension_wait_reason: null, extension_wait_host: null };
  // Langkah 1: hanya tugas ekstensi yang masih pending yang punya "alasan menunggu".
  if (!row || row.job_type !== "extension_apply" || row.status !== "pending") return none;
  // Langkah 2: token habis. `Number.isFinite` menolak NaN/Infinity sebelum dibandingkan.
  if (tokenExpiresAtMs !== null && Number.isFinite(tokenExpiresAtMs) && tokenExpiresAtMs <= now) {
    return { extension_wait_reason: "token_expired", extension_wait_host: null }; // token ekstensi sudah habis
  }
  // Patokan waktu: jatuh tempo tugas (scheduled_at; bila kosong awal tugas), dan paling awal saat ekstensi terakhir
  // dijawab ack: sesudah disambungkan ulang, ekstensi diberi satu menit penuh untuk mengambil tugas.
  // Rantai ternary: pilih scheduled_at bila teks, kalau tidak created_at bila teks, kalau tidak queue_created_at.
  const dueRaw = typeof row.scheduled_at === "string" ? row.scheduled_at : typeof row.created_at === "string" ? row.created_at : row.queue_created_at;
  // Date.parse mengubah teks tanggal menjadi milidetik; NaN bila bukan teks atau tidak terbaca.
  const due = typeof dueRaw === "string" ? Date.parse(dueRaw) : NaN;
  // Math.max(due, ack): ambil yang lebih baru. Bila tidak ada ack valid, dipakai -Infinity sehingga `due` yang menang.
  // Bila `due` sendiri tidak valid, since = NaN dan pemeriksaan di bawah otomatis tidak terpenuhi.
  const since = Number.isFinite(due) ? Math.max(due, lastAckAtMs !== null && Number.isFinite(lastAckAtMs) ? lastAckAtMs : -Infinity) : NaN;
  // Langkah 4: sudah >= 60 detik sejak patokan, dan masih pending berarti belum ada ekstensi yang mengambilnya.
  if (Number.isFinite(since) && now - since >= NO_EXTENSION_SEEN_AFTER_MS) {
    return { extension_wait_reason: "no_extension_seen", extension_wait_host: null }; // ekstensi belum terlihat mengambil tugas
  }
  // Langkah 5: alasan izin, bila error_message dari pelepasan terakhir membawa kodenya.
  const permission = parsePermissionRequired(row.error_message);
  // Ada alasan izin: permission_required beserta host.
  if (permission) return { extension_wait_reason: "permission_required", extension_wait_host: permission.host };
  // Tidak ada alasan.
  return none;
}

/**
 * Menyusun kalimat petunjuk saat ekstensi menunggu izin situs.
 * Parameter: host, nama situs yang butuh izin, atau null bila tidak diketahui. Nilai kembali: teks Indonesia
 * tanpa istilah teknis. Efek samping: tidak ada.
 * Kalau diubah: hanya teks di layar yang berubah; pastikan nama tombol "Izinkan" tetap sama dengan tombol
 * sebenarnya di panel ekstensi supaya pengguna tidak bingung.
 */
/** Petunjuk untuk pengguna awam saat ekstensi menunggu izin situs. Tanpa istilah teknis. */
export function permissionRequiredHint(host: string | null): string {
  // Petunjuk bergantung ada tidaknya host.
  return host
    ? `Ekstensi perlu izin untuk membuka ${host}. Buka panel ekstensi Applify lalu klik Izinkan ${host}.` // petunjuk dengan nama host
    : "Ekstensi perlu izin untuk membuka situs lowongan ini. Buka panel ekstensi Applify lalu klik tombol Izinkan."; // petunjuk umum
}

/**
 * Teks petunjuk untuk alasan "no_extension_seen": ekstensi belum mengambil tugas (kemungkinan belum
 * tersambung atau Chrome/Edge tidak berjalan). Menyebut tombol Hubungkan ulang dan saklar Isi otomatis di latar.
 */
export const NO_EXTENSION_SEEN_HINT =
  "Ekstensi Applify belum mengambil tugas ini, kemungkinan belum tersambung atau Chrome/Edge belum berjalan. Tekan Hubungkan ulang ekstensi di halaman Persetujuan. Bila tetap menunggu, pastikan ekstensi terpasang dan saklar Isi otomatis di latar di panel ekstensi menyala."; // isi petunjuk: ekstensi belum mengambil tugas

/**
 * Teks petunjuk untuk alasan "token_expired": sambungan ekstensi sudah habis masa berlakunya. Menyarankan
 * tombol Hubungkan ulang dan menenangkan pengguna bahwa tugas tetap di antrean.
 */
export const TOKEN_EXPIRED_HINT =
  "Sambungan ekstensi Applify sudah habis masa berlakunya, jadi ekstensi berhenti mengambil tugas. Tekan Hubungkan ulang ekstensi di halaman Persetujuan untuk menyambungkannya lagi, tanpa salin tempel. Tugas ini tetap di antrean dan dikerjakan sesudah tersambung."; // isi petunjuk: sambungan habis

/**
 * Apakah alasan menunggu itu bisa diselesaikan dengan menyambungkan ulang ekstensi (menentukan tombol
 * Hubungkan ulang tampil di kartu). Fungsi panah (arrow function) satu baris: `(param) => ekspresi`.
 * Parameter: reason. Nilai kembali: true untuk "token_expired" dan "no_extension_seen"; false untuk
 * "permission_required" (izin diberikan di panel ekstensi, bukan lewat sambung ulang), null, dan undefined.
 * Kalau diubah: menambah "permission_required" ke sini menampilkan tombol sambung ulang yang tidak menyelesaikan masalah izin.
 */
/** Alasan menunggu yang diselesaikan dengan menyambungkan ulang ekstensi (tombol Hubungkan ulang ekstensi di kartu). */
export const reconnectFixesWait = (reason: ExtensionWaitReason | null | undefined): boolean =>
  reason === "token_expired" || reason === "no_extension_seen"; // hubungkan ulang menyelesaikan masalah untuk token habis atau ekstensi tak terlihat

/**
 * Memilih teks petunjuk sesuai alasan.
 * Parameter: wait (hasil describeExtensionWait). Nilai kembali: teks petunjuk, atau null bila tidak ada alasan
 * khusus (pemanggil lalu memakai teks menunggu biasa). Efek samping: tidak ada.
 * Kalau diubah: alasan baru yang ditambahkan ke ExtensionWaitReason harus ditambahkan di sini juga; kalau tidak,
 * petunjuknya jatuh ke null dan pengguna tidak melihat penjelasan.
 */
/** Petunjuk untuk satu alasan, atau null bila tidak ada alasan khusus. */
export function extensionWaitHint(wait: ExtensionWait): string | null {
  if (wait.extension_wait_reason === "permission_required") return permissionRequiredHint(wait.extension_wait_host); // petunjuk izin
  if (wait.extension_wait_reason === "no_extension_seen") return NO_EXTENSION_SEEN_HINT; // petunjuk ekstensi tak terlihat
  if (wait.extension_wait_reason === "token_expired") return TOKEN_EXPIRED_HINT; // petunjuk token habis
  // Tidak ada alasan: tanpa petunjuk.
  return null;
}

/**
 * apiErrors.ts : penerjemah galat dari server Applify (backend Fastify) menjadi kalimat Indonesia untuk pengguna.
 *
 * PERAN
 * Saat sebuah panggilan ke backend gagal, frontend punya dua hal mentah: status HTTP (401, 429, 503, ...) dan
 * isi jawaban (biasanya JSON seperti `{ "error": "...", "code": "quota_exhausted" }`). File ini melakukan dua
 * pekerjaan: (1) `ApiError` membungkus galat itu, (2) `parseApiError` membongkar isinya dan `describeApiError`
 * memilih kalimat yang tepat berdasarkan `code`. Pesan teknis dari server sengaja TIDAK ditampilkan apa adanya.
 *
 * POSISI DI ALUR APPLIFY
 * - Dilempar oleh: `apiFetch` di `src/services/automationApi.ts` (dan beberapa tempat lain yang membuat `ApiError`
 *   sendiri untuk jawaban yang rusak).
 * - Dipanggil oleh: hook `src/hooks/useAutomation.ts`, serta komponen dan lib seperti `EmailApplyPanel.tsx`,
 *   `OffPortalImportModal.tsx`, `NotificationSettingsCard.tsx`, `src/routes/approvals.tsx`,
 *   `src/lib/outcomeActions.ts`, `src/lib/claimResolution.ts` (hasil `grep` impor `apiErrors`).
 * - File ini tidak mengimpor apa pun, supaya bisa diuji dengan `node --test` tanpa bundler (tes: `tests/apiErrors.test.ts`).
 * - Sumber kode galat ada di backend (`backend/api/routes/*.ts`, `backend/services/*.ts`); komentar header lama
 *   di bawah merinci kontrak jawabannya.
 *
 * ANALOGI LARAVEL / MYSQL
 * Mirip `app/Exceptions/Handler.php` di Laravel yang mengubah `Exception` menjadi pesan ramah, atau file
 * `lang/id/errors.php` yang memetakan kode galat ke terjemahan. Bedanya, pemetaan ini berjalan di browser.
 *
 * DAFTAR ISI
 * - `ApiError`                      : kelas galat (status HTTP + teks jawaban + header Retry-After).
 * - `ParsedApiError`                : bentuk hasil bongkar galat.
 * - `parseApiError(err)`            : membongkar galat apa pun menjadi `ParsedApiError`.
 * - `waitText`, `retryHint`         : membuat kalimat "coba lagi dalam ...".
 * - `GMAIL_UNAVAILABLE_MESSAGE`, `KEYWORDS_REQUIRED_MESSAGE` : dua pesan tetap yang dipakai lebih dari satu tempat.
 * - `GENERIC_SERVER_CODES`          : daftar kode galat 500 yang isinya sengaja generik.
 * - `describeApiError(err, fallback)`: fungsi utama, mengembalikan kalimat untuk pengguna.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa pesan dari server tidak langsung ditampilkan?"
 *    Jawab: teks galat server sering berbahasa Inggris atau memuat nama pengaturan internal, dan server sengaja
 *    tidak mengirim isi galat database pada status 500. Jadi pengguna hanya melihat kalimat yang ditulis di sini;
 *    teks server hanya ke konsol (`console.debug`).
 * 2. "Kenapa `ApiError.message` dibiarkan berisi teks mentah jawaban?"
 *    Jawab: kode lama membaca `message` sebagai JSON. Dengan tetap mengisinya, kode lama tidak rusak,
 *    sementara kode baru memakai `parseApiError`.
 * 3. "Beda `quota_exhausted` dan `rate_limited`?"
 *    Jawab: `quota_exhausted` = jatah draf AI per bulan habis (tunggu bulan depan). `rate_limited` = terlalu
 *    banyak permintaan dalam waktu singkat (tunggu beberapa detik, lalu coba lagi).
 * 4. "Apa yang terjadi bila server mengirim kode yang belum dikenal?"
 *    Jawab: `switch` tidak cocok, lalu pemeriksaan status HTTP berjalan (401, 429, 5xx), dan terakhir kalimat
 *    `fallback` milik layar pemanggil dipakai. Jadi tidak pernah muncul pesan kosong.
 */

/**
 * Turn what the backend answers on a failed call into a message a user can act on.
 *
 * Backend contract (read only; backend/api/routes/ai.ts, services/ai-guard.service.ts, sessions.ts,
 * linkedin-session.ts, services/session-crypto.ts, queue-guard.ts):
 *   /api/ai/*  -> 401 { success:false, error }                                  not signed in
 *                 429 { success:false, error, code:'quota_exhausted', quota }    monthly draft quota used up
 *                 429 { success:false, error, code:'rate_limited', retryAfterSec } + Retry-After header
 *                 503 { success:false, error, code:'quota_check_failed' | 'rate_limit_check_failed' }
 *   /api/sessions/*, /api/linkedin/import|verify
 *              -> 503 { error, code:'session_encryption_not_configured' }       server has no encryption key
 *                 422 { error, code:'session_undecryptable' }                    stored session cannot be read
 *   /api/automation/queue, /api/queue/apply, /api/approvals/:id/approve (services/queue-guard.ts, queue.service.ts)
 *              -> 403 { error, code:'approval_required' }
 *                 409 { error, code:'channel_conflict' }                         persetujuan sudah punya antrean aktif, sudah diklaim, atau milik kanal lain
 *                 429 { error, code:'platform_limit_reached' }                   batas lamaran per jam per situs (tanpa Retry-After)
 *   /api/profile/import*  -> 400 { error, code:'ai_consent_required' }          header x-ai-consent tidak ada
 *   /api/notifications/whatsapp/*
 *              -> 429 { error, code:'otp_daily_limit' | 'otp_cooldown' | 'otp_too_many_attempts' }
 *                 400 { error, code:'otp_mismatch' | 'otp_expired' | 'otp_not_found' | 'invalid_otp' | 'invalid_whatsapp_phone' }
 *                 502 { error, code:'whatsapp_send_failed' }  (isi galat penyedia tidak dikirim server)
 *                 503 { error, code:'notifications_disabled' | 'otp_not_configured' | 'otp_attempts_unavailable' | ... }
 *   /api/approvals/:id/*
 *              -> 400 { error, code:'invalid_id' }; 409 { code:'claim_in_progress' | 'already_resolved' | 'already_logged' }
 *   500 jawaban server kini generik ({ error, code:'internal_error' | ... }); teks galat database tidak pernah dikirim.
 *
 * Plain TypeScript with no imports, so it runs under `node --test` without a bundler.
 */

/**
 * Kelas galat untuk jawaban HTTP gagal. `extends Error` = turunan kelas galat bawaan JavaScript, sehingga bisa
 * di-`throw` dan ditangkap `catch` seperti galat biasa (seperti `class ApiException extends Exception` di PHP).
 *
 * Properti: `status` (kode HTTP), `retryAfterHeader` (detik dari header Retry-After, bila ada), dan `message`
 * (diisi teks mentah jawaban lewat `super(bodyText)`).
 * Dibuat oleh `apiFetch` (`automationApi.ts`) setiap kali `res.ok` bernilai false.
 * Kalau diubah: mengganti `super(bodyText)` dengan teks lain membuat `parseApiError` tidak bisa lagi membaca JSON-nya.
 */
/** Error thrown by the API helper. `message` stays the raw response text, so older code that parses it keeps working. */
export class ApiError extends Error {
  status: number;
  /** value of the Retry-After header in seconds, when the response had one */
  retryAfterHeader?: number;

  // Parameter ketiga opsional (tanda `?`). `super(bodyText)` memanggil konstruktor `Error` induknya, yang mengisi `message`.
  constructor(status: number, bodyText: string, retryAfterHeader?: number) {
    super(bodyText);
    // Nama kelas tampil di log dan membedakannya dari galat lain saat dicek (`err.name`).
    this.name = "ApiError";
    this.status = status;
    this.retryAfterHeader = retryAfterHeader;
  }
}

/**
 * Hasil membongkar sebuah galat. Semua properti opsional (`?`): hanya terisi bila informasinya ada di galat.
 * - `status`: kode HTTP; `code`: kode galat mesin dari backend (mis. "quota_exhausted").
 * - `serverMessage`: teks `error` dari server; `retryAfterSec`: berapa detik harus menunggu.
 * - `quota`: rincian kuota untuk galat kuota; `rawText`: teks mentah bila jawabannya bukan JSON.
 */
export interface ParsedApiError {
  status?: number;
  code?: string;
  /** the server's own message, when it sent one */
  serverMessage?: string;
  retryAfterSec?: number;
  quota?: { quota?: number; used?: number; remaining?: number };
  /** raw text when the body was not JSON */
  rawText?: string;
}

// Penjaga tipe kecil: kembalikan `v` hanya bila benar-benar angka berhingga dan tidak negatif; selain itu `undefined`.
// `unknown` = tipe "belum diketahui" (lebih aman daripada `any`, harus diperiksa dulu sebelum dipakai).
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/**
 * Membongkar galat apa pun (ApiError, Error biasa, string, atau objek aneh) menjadi `ParsedApiError`.
 *
 * Parameter: `err` galat apa pun (`unknown`). Nilai kembali: objek `ParsedApiError` (bisa kosong `{}`).
 *
 * Langkah kerja:
 * 1. Ambil teks: dari `err.message` bila `Error`, atau `err` sendiri bila string.
 * 2. Ambil `status` dan `retryAfterHeader` bila ada pada objek galat.
 * 3. Coba `JSON.parse(text)`. Bila hasilnya objek: ambil `code`, `error` (jadi `serverMessage`), `retryAfterSec`
 *    (nilai di badan jawaban mengalahkan header) dan `quota`.
 * 4. Bila bukan JSON (parse gagal), simpan teks mentah sebagai `rawText` dan pakai nilai header untuk `retryAfterSec`.
 * Kasus tepi: galat `null`/`undefined` -> `{}`; teks kosong -> tidak ada `rawText`; JSON selain objek (mis. angka) jatuh ke jalur teks mentah.
 * Efek samping: tidak ada (fungsi murni). Tidak pernah melempar.
 * Kalau diubah: menghapus blok `try/catch` membuat teks non-JSON (mis. "Failed to fetch") melempar galat baru.
 */
export function parseApiError(err: unknown): ParsedApiError {
  // Objek hasil yang diisi bertahap.
  const out: ParsedApiError = {};
  // Teks yang akan di-parse sebagai JSON. Tetap kosong bila galatnya bukan Error atau string.
  let text = "";
  if (err instanceof Error) text = err.message;
  else if (typeof err === "string") text = err;
  // Type assertion `as`: memberi tahu TypeScript bentuk objeknya. `?.` = bila `err` null, hasilnya undefined, tidak crash.
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number") out.status = status;
  // Detik dari header Retry-After yang ditempel `ApiError` (undefined bila tidak ada atau tidak valid).
  const header = num((err as { retryAfterHeader?: unknown } | null)?.retryAfterHeader);

  // Coba baca teks sebagai JSON. Bila bukan JSON, `JSON.parse` melempar galat dan eksekusi pindah ke `catch`.
  try {
    const body = JSON.parse(text);
    if (body && typeof body === "object") {
      if (typeof body.code === "string") out.code = body.code;
      if (typeof body.error === "string") out.serverMessage = body.error;
      // `??` = pakai nilai kanan hanya bila kiri `undefined/null`. Nilai di badan jawaban diutamakan, header sebagai cadangan.
      out.retryAfterSec = num(body.retryAfterSec) ?? header;
      // Galat kuota membawa rincian `{ quota, used, remaining }`; tiap angka dibersihkan lewat `num`.
      if (body.quota && typeof body.quota === "object") {
        out.quota = { quota: num(body.quota.quota), used: num(body.quota.used), remaining: num(body.quota.remaining) };
      }
      return out;
    }
  } catch {
    /* not JSON */
  }
  // Sampai di sini berarti jawaban bukan JSON-objek. Simpan teks mentahnya (bila ada) supaya `describeApiError` bisa
  // mengenali galat jaringan seperti "Failed to fetch".
  if (text) out.rawText = text;
  out.retryAfterSec = header;
  return out;
}

/**
 * Mengubah detik menjadi teks lama menunggu. Tanpa angka atau angka <= 0 -> "beberapa saat lagi"; di bawah 90 detik ->
 * "N detik" (dibulatkan ke atas); selain itu menit dibulatkan ke atas (mis. 100 detik -> "2 menit").
 */
function waitText(sec: number | undefined): string {
  if (!sec || sec <= 0) return "beberapa saat lagi";
  if (sec < 90) return `${Math.ceil(sec)} detik`;
  return `${Math.ceil(sec / 60)} menit`;
}

// Contoh keluaran `retryHint`: dengan 30 detik -> "Coba lagi dalam 30 detik."; tanpa angka -> "Tunggu beberapa saat lagi, lalu coba lagi."
// Dipakai oleh kalimat `rate_limited`, `platform_limit_reached`, dan 429 umum. (Komentar lama tepat di bawah menjelaskan tujuannya.)
/** Kalimat saran tunggu: pakai detik dari Retry-After bila ada, kalau tidak minta pengguna menunggu sebentar. */
function retryHint(sec: number | undefined): string {
  return sec && sec > 0 ? `Coba lagi dalam ${waitText(sec)}.` : "Tunggu beberapa saat lagi, lalu coba lagi.";
}

/** Jalur email lewat Gmail belum bisa dipakai karena Google belum disiapkan di server. */
export const GMAIL_UNAVAILABLE_MESSAGE = "Kirim lewat Gmail belum tersedia.";

/** Pencarian lowongan tanpa kata kunci tersimpan dan tanpa jabatan di profil (400 keywords_required). */
export const KEYWORDS_REQUIRED_MESSAGE =
  "Pencarian belum tahu apa yang dicari. Isi kata kunci di Pengaturan Agen (tab Pencarian) atau jabatan di Profil Saya, lalu cari lagi.";

// `Set` = kumpulan nilai unik dengan pencarian cepat (`.has(x)`). Berisi kode galat 500 yang pesannya sengaja
// generik; semuanya dijawab dengan "Server sedang bermasalah" di akhir `describeApiError`.
/** Kode jawaban 500 generik dari server: teks galat sebenarnya hanya ada di log server. */
const GENERIC_SERVER_CODES = new Set([
  "internal_error",
  "otp_request_failed",
  "otp_verify_failed",
  "otp_lookup_failed",
  "otp_store_failed",
  "otp_consume_failed",
  "settings_lookup_failed",
  "settings_save_failed",
  "preferences_failed",
  "status_notify_failed",
  "rerun_failed",
  "mark_failed",
  "queue_failed",
  "claims_lookup_failed",
  "claim_resolve_failed",
  "regenerate_failed",
]);

/**
 * Fungsi utama: mengubah galat apa pun menjadi satu kalimat Indonesia yang bisa ditindaklanjuti pengguna.
 *
 * Parameter:
 * - `err`      : galat dari panggilan API (biasanya `ApiError`).
 * - `fallback` : kalimat cadangan milik layar pemanggil bila galat tidak dikenali. Parameter berbentuk
 *                `fallback = "..."` = nilai bawaan bila pemanggil tidak mengisinya.
 * Nilai kembali: `string` untuk ditampilkan (toast, banner, dsb.). Tidak pernah melempar.
 *
 * Urutan keputusan:
 * 1. Galat konfigurasi (`api_not_configured`): pesannya sudah ditulis untuk pengguna, tampilkan apa adanya.
 * 2. `parseApiError(err)` lalu `switch` pada `code` dari backend: kalimat khusus per kode.
 * 3. Bila kode generik 500 -> "Server sedang bermasalah".
 * 4. Bila tidak ada kode yang cocok: lihat status HTTP (401 = sesi habis, 429 = terlalu banyak permintaan).
 * 5. Gmail yang belum dikonfigurasi pada server lama dikenali dari status 503 + teks.
 * 6. Teks server dicatat ke konsol (bukan ke layar). Galat jaringan dikenali dari teks mentah.
 * 7. Status >= 500 -> "Server sedang bermasalah"; selain itu `fallback`.
 * Efek samping: satu `console.debug` bila server mengirim teks galat.
 * Kalau diubah: menambah kode galat baru di backend tanpa menambah `case` di sini membuat pengguna melihat `fallback`;
 * menghapus pemeriksaan status 401 membuat sesi habis tampil sebagai pesan umum.
 */
/**
 * Message for the user. `fallback` is used when the response says nothing we recognise, so each screen keeps its
 * own wording ("Gagal membuat surat") for plain failures.
 */
export function describeApiError(err: unknown, fallback = "Terjadi kesalahan. Coba lagi."): string {
  // `ApiConfigError` (lihat `appConfig.ts`) membawa `code = "api_not_configured"`. Pesannya sudah berbahasa Indonesia, jadi dipakai langsung.
  // Build produksi tanpa VITE_API_URL: pesannya sudah ditulis untuk pengguna (lihat ApiConfigError).
  if (err instanceof Error && (err as { code?: unknown }).code === "api_not_configured") return err.message;
  // `e` = galat yang sudah dibongkar (status, code, dst.). Dipakai oleh seluruh cabang di bawah.
  const e = parseApiError(err);

  // `switch` memilih kalimat menurut `e.code`. Kelompok kode: kuota dan batas laju AI, sesi tersimpan, OTP WhatsApp,
  // persetujuan dan klaim, lamaran ganda, impor lowongan dari luar portal. Beberapa `case` yang ditumpuk tanpa isi
  // (mis. `case "a": case "b": return ...`) berbagi satu kalimat. Tidak ada `default`: kode tak dikenal turun ke kode di bawah `switch`.
  switch (e.code) {
    // Kuota draf AI bulanan habis (HTTP 429). Kurung kurawal membuat blok sendiri agar `const q` dan `const used` tidak bocor ke case lain.
    case "quota_exhausted": {
      const q = e.quota;
      // Bagian "(N dari M terpakai)" hanya ditambahkan bila kedua angkanya ada; kalau tidak, string kosong.
      const used = q?.used !== undefined && q?.quota !== undefined ? ` (${q.used} dari ${q.quota} terpakai)` : "";
      return `Kuota draf AI bulan ini sudah habis${used}. Kuota dihitung per bulan dan akan direset bulan depan. Sementara itu kamu masih bisa melihat lowongan dan mengelola lamaran yang sudah ada.`;
    }
    // Terlalu banyak permintaan AI dalam waktu singkat (429). Kalimat memakai `retryHint` dengan detik dari server.
    case "rate_limited":
      return `Terlalu banyak permintaan AI dalam waktu singkat. ${retryHint(e.retryAfterSec)}`;
    // Server gagal memeriksa kuota/batas (503). Server menolak permintaan demi keamanan, bukan karena kuota habis.
    case "quota_check_failed":
      return "Kuota AI tidak dapat diperiksa saat ini, jadi permintaan ditolak agar kuota tidak terlewati. Coba lagi nanti.";
    case "rate_limit_check_failed":
      return "Batas permintaan AI tidak dapat diperiksa saat ini, jadi permintaan ditolak demi keamanan. Coba lagi nanti.";
    // Kelompok sesi tersimpan (impor cookie, mis. LinkedIn): masalah di sisi server, bukan salah pengguna.
    case "session_encryption_not_configured":
      return (
        "Penyimpanan sesi belum tersedia untuk sementara, jadi sesi yang kamu masukkan belum bisa disimpan. " +
        "Ini bukan kesalahan pada cookie yang kamu masukkan. Coba lagi nanti."
      );
    case "session_undecryptable":
      return "Sesi yang tersimpan tidak dapat dibaca. Kunci enkripsi server mungkin berubah atau datanya rusak. Impor ulang sesi untuk menggantinya.";
    // Kelompok verifikasi nomor WhatsApp lewat kode OTP: batas harian, jeda, kode salah, kedaluwarsa, dan kegagalan kirim.
    // Angka "5 permintaan per akun dan 5 per nomor dalam 24 jam" ditulis tetap di kalimat ini; bila batas di backend berubah, kalimat ini harus ikut diubah.
    case "otp_daily_limit":
      return "Batas permintaan kode OTP hari ini sudah tercapai. Kode OTP dibatasi 5 permintaan per akun dan 5 per nomor dalam 24 jam. Coba lagi besok.";
    case "otp_cooldown":
      return "Kode OTP baru saja dikirim. Tunggu sekitar satu menit sebelum meminta kode lagi.";
    case "otp_too_many_attempts":
      return "Batas percobaan kode OTP tercapai atau kode sudah dipakai. Minta kode baru (tetap terhitung dalam batas harian).";
    case "otp_mismatch":
      return "Kode OTP salah. Periksa kode di WhatsApp, lalu coba lagi.";
    case "otp_expired":
      return "Kode OTP sudah kedaluwarsa. Minta kode baru.";
    case "otp_not_found":
      return "Belum ada kode OTP aktif untuk nomor ini. Minta kode baru.";
    case "invalid_otp":
      return "Kode OTP harus 6 digit angka.";
    case "invalid_whatsapp_phone":
      return "Nomor WhatsApp tidak valid. Gunakan format +628... atau 08...";
    case "whatsapp_not_verified":
      return "Verifikasi nomor WhatsApp lewat kode OTP lebih dulu sebelum mengaktifkannya.";
    case "whatsapp_send_failed":
      return "Kode OTP gagal dikirim ke WhatsApp. Pastikan nomor aktif dan sudah pernah chat ke nomor bot Applify, lalu coba lagi nanti.";
    case "notifications_disabled":
      return "Notifikasi WhatsApp belum tersedia, jadi tidak ada pesan yang dikirim.";
    // Empat kode ditumpuk memakai satu kalimat yang sama (fitur notifikasi WhatsApp belum disiapkan server).
    case "otp_not_configured":
    case "otp_attempts_unavailable":
    case "kapso_not_configured":
    case "notification_tables_unavailable":
      return "Notifikasi WhatsApp belum tersedia. Coba lagi nanti.";
    // Notifikasi email tidak bisa diaktifkan karena email akun belum terkonfirmasi.
    case "account_email_unavailable":
      return "Email akunmu belum terkonfirmasi atau tidak tersedia, jadi notifikasi email belum bisa diaktifkan.";
    // Kelompok persetujuan dan klaim pengiriman (halaman /approvals): id tidak valid, pengiriman masih berjalan,
    // sudah diselesaikan, sudah tercatat terkirim, dsb. Kalimatnya hampir semua menyuruh muat ulang halaman karena statusnya
    // bisa sudah berubah di server.
    case "invalid_id":
      return "ID tidak valid. Muat ulang halaman, lalu coba lagi.";
    case "claim_in_progress":
      return "Pengiriman untuk persetujuan ini masih berjalan atau statusnya belum bisa dipastikan. Tunggu beberapa menit, lalu muat ulang halaman.";
    case "already_resolved":
      return "Klaim ini sudah diselesaikan sebelumnya, jadi tidak ada yang diubah lagi.";
    case "already_sent":
      return "Lamaran ini sudah tercatat terkirim oleh agen atau email, jadi tidak perlu ditandai lagi. Muat ulang halaman untuk melihat statusnya.";
    // Lamaran ganda dicegah server. Bila pesan server cocok pola "Kamu sudah mengirim lamaran ke ...", teks server dipakai
    // karena memuat nama perusahaan dan tanggal; kalau tidak, kalimat generik. Pola `^Kamu sudah mengirim lamaran ke `:
    // `^` = awal teks, jadi hanya cocok bila kalimat dimulai dengan frasa itu (mencegah teks lain dari server tampil).
    case "already_applied":
      // Pesan backend memuat nama perusahaan dan tanggal kirim sebelumnya; teks itu tidak berisi data rahasia.
      return e.serverMessage && /^Kamu sudah mengirim lamaran ke /.test(e.serverMessage)
        ? `${e.serverMessage} Tolak persetujuan ini bila memang tidak perlu.`
        : "Kamu sudah pernah mengirim lamaran ke perusahaan atau lowongan ini. Lamaran tidak dikirim lagi agar tidak dobel. Tolak persetujuan ini bila memang tidak perlu.";
    case "agent_working":
      return "Agen atau ekstensi masih mengerjakan lamaran ini. Tunggu sampai selesai, lalu muat ulang halaman dan pilih tindakannya lagi.";
    case "not_approved":
      return "Persetujuan ini belum disetujui atau sudah diproses. Muat ulang halaman dan periksa statusnya.";
    case "no_job":
      return "Persetujuan ini tidak punya lowongan, jadi persetujuan baru tidak bisa dibuat. Ajukan lagi dari halaman Lowongan.";
    case "pending_exists":
      return "Sudah ada persetujuan yang menunggu untuk lowongan ini. Buka tab Menunggu untuk memeriksanya.";
    case "already_logged":
      return "Lamaran ini sudah tercatat terkirim, jadi tidak perlu dipulihkan lagi.";
    // Persetujuan (human-in-the-loop) tidak sah atau sudah kedaluwarsa. Backend menolak mengantrekan pengiriman tanpa persetujuan pengguna yang masih berlaku.
    case "approval_required":
      return "Persetujuan tidak sah, belum disetujui, atau sudah kedaluwarsa. Muat ulang halaman dan periksa statusnya.";
    // Persetujuan yang sama sudah punya pengiriman aktif atau sudah terpakai (409). Pesan menyuruh tidak menekan Setujui dua kali.
    case "channel_conflict":
      return "Persetujuan ini sudah punya pengiriman yang sedang berjalan atau sudah terpakai. Jangan tekan Setujui dua kali. Muat ulang halaman dan periksa statusnya.";
    // Batas lamaran per jam ke satu situs tercapai (429, tanpa header Retry-After). Template literal (tanda kutip balik `)
    // dengan `${...}` menyisipkan ekspresi ke teks; di sini ternary memilih saran menunggu dari server atau saran bawaan "tunggu sampai satu jam".
    case "platform_limit_reached":
      return `Batas lamaran per jam ke situs ini sudah tercapai, jadi lamaran belum dimasukkan ke antrean. ${
        e.retryAfterSec && e.retryAfterSec > 0
          ? retryHint(e.retryAfterSec)
          : "Batas dihitung per jam: tunggu sampai satu jam, lalu kirim lagi, atau lamar ke situs lain dulu."
      }`;
    // Impor profil/CV butuh persetujuan pengguna agar CV diproses layanan AI (header `x-ai-consent` tidak dikirim).
    case "ai_consent_required":
      return "Centang persetujuan pemrosesan CV oleh layanan AI dulu, lalu coba lagi.";
    // Jalur email lewat Gmail belum bisa dipakai (Google belum disiapkan di server). Memakai konstanta bersama.
    case "gmail_not_configured":
      return GMAIL_UNAVAILABLE_MESSAGE;
    case "keywords_required":
      return KEYWORDS_REQUIRED_MESSAGE;
    // Kelompok impor lowongan "di luar portal" (dari teks caption, tautan, atau gambar poster): validasi isian dan ukuran.
    case "empty_off_portal_input":
      return "Isi teks caption, tautan lowongan, atau unggah gambar poster lebih dulu.";
    case "off_portal_text_too_long":
      return "Teks caption terlalu panjang. Ringkas menjadi maksimal 12.000 karakter lalu coba lagi.";
    case "empty_image":
    case "invalid_image":
      return "Berkas gambar poster tidak valid. Unggah gambar PNG, JPG, atau WebP yang utuh.";
    case "image_too_large":
      return "Ukuran gambar poster terlalu besar, maksimal 5 MB.";
    // Kelompok penyimpanan lowongan pribadi: migrasi database belum dijalankan, gagal simpan, atau sudah penuh (maksimal 200).
    case "private_jobs_migration_required":
      return "Penyimpanan lowongan pribadi belum aktif di database (migrasi belum dijalankan). Pratinjau tetap bisa dibaca.";
    case "off_portal_save_failed":
      return "Lowongan pribadi belum bisa disimpan saat ini. Coba lagi beberapa saat lagi.";
    case "private_jobs_limit_reached":
      return "Daftar lowongan pribadi sudah penuh (maksimal 200). Hapus lowongan pribadi yang tidak dipakai lalu simpan lagi.";
  }

  // Kode generik 500 yang dikenali: tambahkan kalimat `fallback` milik layar, lalu "Server sedang bermasalah".
  if (e.code && GENERIC_SERVER_CODES.has(e.code)) return `${fallback} Server sedang bermasalah. Coba lagi beberapa saat lagi.`;
  // Tidak ada `code` yang cocok: pakai status HTTP. 401 = belum login atau token habis.
  if (e.status === 401) return "Sesi login berakhir atau belum masuk. Masuk lagi, lalu ulangi.";
  // 429 tanpa kode khusus: terlalu banyak permintaan umum.
  if (e.status === 429) return `Terlalu banyak permintaan. ${retryHint(e.retryAfterSec)}`;
  // Regex `/gmail not configured/i`: mencari frasa itu di mana pun dalam teks; huruf `i` = tidak membedakan huruf besar/kecil.
  // `&&` memastikan `serverMessage` ada sebelum `.test()` dipanggil (komentar lama di bawah menjelaskan alasannya).
  // Server lama belum mengirim kode untuk Gmail yang belum dikonfigurasi: kenali dari statusnya, lalu tampilkan pesan buatan sendiri.
  if (e.status === 503 && e.serverMessage && /gmail not configured/i.test(e.serverMessage)) return GMAIL_UNAVAILABLE_MESSAGE;
  // `typeof console !== "undefined"` = penjaga untuk lingkungan tanpa objek `console`. `console.debug` hanya terlihat
  // di DevTools pengembang, tidak di layar pengguna (komentar lama di bawah menjelaskan alasannya).
  // Teks galat server (sering berbahasa Inggris atau memuat nama pengaturan) bukan untuk pengguna: hanya ke konsol.
  if (e.serverMessage && typeof console !== "undefined") console.debug("[api] pesan server tidak ditampilkan:", e.serverMessage);
  // Galat jaringan dari `fetch` (server mati atau tidak ada koneksi) berupa teks mentah, bukan JSON. Regex: empat frasa
  // (Chrome, Firefox, Safari, dan variasi lain) dipisah `|` (atau), tanpa membedakan huruf besar/kecil (`i`).
  if (e.rawText && /failed to fetch|networkerror|load failed|network request failed/i.test(e.rawText)) {
    return "Server Applify tidak dapat dihubungi. Periksa koneksi internetmu, lalu coba lagi. Bila koneksimu normal, server sedang bermasalah; coba lagi beberapa menit lagi.";
  }
  // Galat server (5xx) tanpa kode dikenal: pakai kalimat `fallback` ditambah "Server sedang bermasalah".
  if (e.status !== undefined && e.status >= 500) return `${fallback} Server sedang bermasalah. Coba lagi beberapa saat lagi.`;
  // Jalan terakhir: kalimat cadangan dari layar pemanggil (mis. "Gagal membuat surat.").
  return fallback;
}

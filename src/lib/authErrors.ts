/**
 * authErrors.ts : penerjemah galat teknis (Supabase, PostgREST, jaringan) menjadi pesan Indonesia yang bisa ditindaklanjuti pengguna.
 *
 * PERAN
 * Galat dari Supabase berbahasa Inggris dan teknis ("Invalid login credentials", "duplicate key value violates ..."). Pengguna tidak boleh melihatnya
 * mentah. Tiga fungsi publik memetakan galat itu ke kalimat Indonesia yang menyebut apa yang bisa dilakukan. Pesan mentah hanya diteruskan bila
 * sudah terlihat berbahasa Indonesia (pesan buatan tim sendiri), selain itu dipakai kalimat cadangan (`fallback`).
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh halaman masuk/daftar/reset (`src/routes/login.tsx`, `forgot-password.tsx`, `reset-password.tsx`, `auth.callback.tsx`) dan oleh banyak
 *   komponen/halaman yang menampilkan galat database atau fungsi server (`src/routes/jobs.tsx`, `profile.tsx`, `dashboard.tsx`, `src/components/AIApplyModal.tsx`,
 *   `QueuePanel.tsx`, `src/hooks/useSubscription.ts`, dan lainnya).
 * - Memakai `PASSWORD_POLICY_MESSAGE` dari `src/lib/passwordPolicy.ts` (aturan kata sandi, supaya pesan "kata sandi lemah" sama dengan aturan di formulir).
 * - Tes penjaga: `tests/authErrors.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti `app/Exceptions/Handler.php` Laravel yang mengubah `QueryException` atau `AuthenticationException` menjadi respons ramah pengguna, atau berkas
 * `resources/lang/id/auth.php` yang berisi "These credentials do not match our records" versi Indonesia. Kode `23505` dan `42501` adalah kode galat
 * Postgres (padanan MySQL: 1062 duplicate entry).
 *
 * DAFTAR ISI
 * - `norm`                             : menyeragamkan berbagai bentuk galat menjadi `{ msg, code, status }` huruf kecil.
 * - `NETWORK`, `MSG_*`                 : pola galat jaringan dan tiga pesan baku.
 * - `looksIndonesian`                  : tebakan murah apakah teks sudah berbahasa Indonesia.
 * - `AuthProvider`, `AUTH_PROVIDER_LABEL`, `detectAuthProvider`, `rememberAuthProvider`, `recallAuthProvider` : urusan penyedia masuk Google/LinkedIn.
 * - `matchKnownAuthError`              : tabel keputusan galat masuk/daftar/OAuth.
 * - `describeAuthError`                : galat dari `supabase.auth`.
 * - `describeOAuthCallbackError`       : galat dari parameter URL `/auth/callback` (tidak tepercaya).
 * - `describeError`                    : galat umum (database, Edge Function, jaringan).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa galat tidak langsung ditampilkan `error.message`?"
 *    Jawab: pesan mentah berbahasa Inggris dan teknis, kadang membocorkan detail internal (nama tabel, kebijakan RLS). Pengguna perlu tahu langkah berikutnya,
 *    bukan nama kebijakan basis data.
 * 2. "Kenapa galat dari parameter URL OAuth diperlakukan beda?"
 *    Jawab: `error_description` di alamat browser bisa diisi siapa pun (tidak tepercaya). `describeOAuthCallbackError` tidak pernah memantulkannya apa adanya,
 *    hanya mengenali kode yang dikenal, selain itu memakai kalimat cadangan (FE-20, komentar lama).
 * 3. "Kenapa memeriksa kode DAN teks pesan?"
 *    Jawab: Supabase versi baru mengirim kode (`invalid_credentials`), versi lama hanya pesan. Memeriksa keduanya membuat penerjemahan tahan terhadap perbedaan itu.
 * 4. "Apa yang terjadi bila galat tidak dikenal?"
 *    Jawab: bila pesan terlihat berbahasa Indonesia ditampilkan apa adanya, selain itu `fallback`.
 */
/**
 * Terjemahan galat Supabase (auth, PostgREST, Edge Function) dan galat jaringan ke pesan Indonesia yang
 * memberi tahu pengguna apa yang bisa dilakukan. Pesan mentah tidak pernah ditampilkan apa adanya kecuali
 * sudah berbahasa Indonesia. Hanya mengimpor modul murni lain di folder ini, supaya bisa dites dengan `node --test`.
 */

// `PASSWORD_POLICY_MESSAGE` = kalimat aturan kata sandi (panjang minimum, dst.), dipakai juga di formulir daftar, supaya pesannya konsisten.
// Ekstensi `.ts` eksplisit karena file ini dites langsung oleh `node --test` (lihat komentar lama di atas).
import { PASSWORD_POLICY_MESSAGE } from "./passwordPolicy.ts";

// Bentuk galat yang mungkin datang: `message`, `code`, `status`, `error_description` (OAuth), `details`. Semua `unknown` karena sumbernya beragam dan harus diperiksa
// tipenya sebelum dipakai.
interface ErrLike {
  message?: unknown; // pesan galat
  code?: unknown; // kode galat
  status?: unknown; // status HTTP
  error_description?: unknown; // deskripsi galat gaya OAuth
  details?: unknown; // rincian tambahan
}

// Hasil penyeragaman: `msg` (pesan huruf kecil), `code` (kode huruf kecil), `status` (kode HTTP bila ada).
interface Norm {
  msg: string; // pesan huruf kecil
  code: string; // kode huruf kecil
  status?: number; // status HTTP bila ada
}

/**
 * Menyeragamkan galat apa pun menjadi `{ msg, code, status }`.
 *
 * Parameter: `err` (`unknown`: string, objek galat Supabase, `null`, dan sebagainya). Nilai kembali: `Norm`.
 * Langkah: bila `err` string, jadi `msg` huruf kecil. Selain itu `(err ?? {}) as ErrLike` (`??` memberi objek kosong bila null, `as` = type assertion), lalu
 * `raw` = `message` bila string tak kosong; kalau tidak `error_description` bila string; kalau tidak "". Semua huruf diubah ke huruf kecil agar pencocokan regex tidak perlu
 * peduli huruf besar. `code` dan `status` hanya diambil bila tipenya benar.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus `toLowerCase()` membuat regex di bawah (yang ditulis huruf kecil) gagal mengenali pesan berhuruf besar.
 */
function norm(err: unknown): Norm {
  // Galat berupa teks: dipakai sebagai pesan.
  if (typeof err === "string") return { msg: err.toLowerCase(), code: "" };
  // Ubah ke objek (null menjadi objek kosong).
  const e = (err ?? {}) as ErrLike;
  // Pesan mentah dari message, atau error_description, atau string kosong.
  const raw = typeof e.message === "string" && e.message ? e.message : typeof e.error_description === "string" ? e.error_description : "";
  return {
    msg: raw.toLowerCase(), // pesan huruf kecil
    code: typeof e.code === "string" ? e.code.toLowerCase() : "", // kode huruf kecil (kosong bila tidak ada)
    status: typeof e.status === "number" ? e.status : undefined, // status HTTP bila berupa angka
  };
}

// Regex galat jaringan. Tanda `|` = "atau": pesan mengandung salah satu frasa (hasil `fetch` yang gagal di berbagai browser: Chrome "failed to fetch",
// Safari "load failed", Firefox "networkerror", dsb.). Tidak ada flag `i` karena `msg` sudah huruf kecil.
const NETWORK = /failed to fetch|networkerror|load failed|network request failed|fetch failed|err_internet|timeout|timed out/;
// Tiga pesan baku yang dipakai berulang: tanpa koneksi, sesi habis, terlalu banyak percobaan.
const MSG_NETWORK = "Tidak ada koneksi ke server. Periksa internetmu, lalu coba lagi.";
const MSG_RELOGIN = "Sesi masuk sudah berakhir. Masuk lagi untuk melanjutkan."; // pesan sesi berakhir
const MSG_RATE = "Terlalu banyak percobaan dalam waktu singkat. Tunggu beberapa menit, lalu coba lagi."; // pesan terlalu banyak percobaan

/**
 * Tebakan murah: pesan yang sudah ditulis tim ini (Indonesia) boleh ditampilkan apa adanya.
 *
 * Regex: `\b` = batas kata (supaya "tidak" cocok tetapi "ketidakadilan" tidak), tanda kurung berisi kata-kata umum Indonesia dipisah `|`, flag `i` = abaikan huruf besar kecil.
 * Ini heuristik: satu kata cocok sudah cukup. Kalau diubah: menambah kata mempermudah pesan lolos; menghapus semua membuat setiap pesan memakai `fallback`.
 */
/** Tebakan murah: pesan yang sudah ditulis tim ini (Indonesia) boleh ditampilkan apa adanya. */
const INDONESIAN = /\b(gagal|tidak|belum|silakan|kamu|coba|harus|sudah|lowongan|kuota|draf|surat|profil|simpan|masuk)\b/i;
// Fungsi panah satu baris: terima teks, kembalikan true bila regex `INDONESIAN` menemukan salah satu kata. `.test()` pada regex mengembalikan boolean.
export const looksIndonesian = (text: string) => INDONESIAN.test(text);

/**
 * Penyedia masuk pihak ketiga: "google" atau "linkedin" (union type).
 */
/** Penyedia masuk pihak ketiga yang ditawarkan halaman masuk. */
export type AuthProvider = "google" | "linkedin";

// `Record<AuthProvider, string>` = objek yang kuncinya harus tepat "google" dan "linkedin", nilainya teks. Dipakai untuk menyebut nama penyedia di pesan.
export const AUTH_PROVIDER_LABEL: Record<AuthProvider, string> = { google: "Google", linkedin: "LinkedIn" };

/**
 * Kalimat saran penyedia lain bila satu penyedia tidak tersedia.
 */
/** Penyedia lain yang masih bisa dipakai bila satu penyedia tidak tersedia. */
const AUTH_PROVIDER_ALTERNATIVE: Record<AuthProvider, string> = {
  google: "Pakai LinkedIn atau email dan kata sandi.", // saran alternatif bila Google gagal
  linkedin: "Pakai Google atau email dan kata sandi.", // saran alternatif bila LinkedIn gagal
};

// Kunci `sessionStorage` (penyimpanan per tab, hilang saat tab ditutup) tempat penyedia yang dipilih dititipkan sebelum browser pindah ke halaman penyedia.
const PROVIDER_STORAGE_KEY = "applify_oauth_provider";

/**
 * Menebak penyedia dari teks galat. Nilai kembali: "linkedin", "google", atau null. Pencarian tanpa membedakan huruf besar kecil (`/linkedin/i`).
 * LinkedIn dicek dulu; bila pesan memuat keduanya, LinkedIn menang.
 */
/** Penyedia dari pesan galat (Supabase menyebut nama penyedianya di sebagian pesan); null bila tidak jelas. */
export function detectAuthProvider(msg: string): AuthProvider | null {
  // Pesan menyebut LinkedIn.
  if (/linkedin/i.test(msg)) return "linkedin";
  // Pesan menyebut Google.
  if (/google/i.test(msg)) return "google";
  // Tidak diketahui: null.
  return null;
}

// Antarmuka penyimpanan minimal (`getItem`, `setItem`, `removeItem`): `sessionStorage` memenuhinya, dan tes bisa memberi penyimpanan palsu.
interface StorageLike {
  getItem(key: string): string | null; // baca nilai kunci
  setItem(key: string, value: string): void; // simpan nilai kunci
  removeItem(key: string): void; // hapus nilai kunci
}

/**
 * Menitipkan penyedia yang dipilih sebelum browser pindah ke halaman penyedia, sehingga `/auth/callback` tahu penyedia mana yang gagal.
 *
 * Parameter: `provider`, `storage` (opsional; bawaan `sessionStorage`). Efek samping: menulis ke `sessionStorage` tab ini; galat (mode privat) ditelan.
 * Ekspresi `(storage ?? (typeof sessionStorage === "undefined" ? null : sessionStorage))?.setItem(...)`: pakai `storage` bila ada, kalau tidak pakai
 * `sessionStorage` bila tersedia (di Node tes tidak ada, `typeof` aman dipakai pada variabel yang belum didefinisikan), dan `?.` melewati pemanggilan bila hasilnya null.
 */
/**
 * Ingat penyedia yang dipilih sebelum browser pindah ke halaman penyedia, supaya halaman /auth/callback tahu
 * penyedia mana yang gagal (alamat galat dari Supabase tidak menyebutnya). Disimpan di sessionStorage tab ini.
 */
export function rememberAuthProvider(provider: AuthProvider, storage?: StorageLike | null): void {
  try { // sessionStorage bisa melempar galat (mode privat)
    // Simpan penyedia login di sessionStorage bila tersedia.
    (storage ?? (typeof sessionStorage === "undefined" ? null : sessionStorage))?.setItem(PROVIDER_STORAGE_KEY, provider);
  } catch { // penyimpanan tertutup
    /* penyimpanan tertutup (mode privat): pesan galat cukup memakai kata umum */
  }
}

/**
 * Membaca kembali penyedia yang dititipkan `rememberAuthProvider`. Nilai kembali: "google", "linkedin", atau null (nilai lain, tidak ada, atau penyimpanan tertutup).
 * Efek samping: tidak ada (hanya membaca).
 */
export function recallAuthProvider(storage?: StorageLike | null): AuthProvider | null {
  try { // sessionStorage bisa melempar galat
    // Baca penyedia login yang tersimpan.
    const value = (storage ?? (typeof sessionStorage === "undefined" ? null : sessionStorage))?.getItem(PROVIDER_STORAGE_KEY);
    // Hanya dua nilai sah; selain itu null.
    return value === "google" || value === "linkedin" ? value : null;
  } catch { // galat akses penyimpanan
    // null.
    return null;
  }
}

/**
 * Tabel keputusan: mencocokkan galat masuk/daftar/OAuth dengan pesan Indonesia.
 *
 * Parameter: `msg` (pesan huruf kecil), `code`, `status`, `who` (penyedia yang tampaknya terlibat, boleh null).
 * Nilai kembali: kalimat Indonesia, atau `null` bila tidak ada yang cocok (pemanggil memilih `fallback`).
 * Cara kerja: rangkaian `if` yang dicek berurutan dari atas; yang pertama cocok menang. Tiap cabang mengenali galat lewat KODE (versi Supabase baru) atau POLA
 * pesan (versi lama), digabung dengan `||`. Urutan penting: galat jaringan dicek pertama karena paling umum.
 * Efek samping: tidak ada.
 * Kalau diubah: menukar urutan cabang dapat membuat galat yang mengandung beberapa kata kunci diterjemahkan ke pesan yang salah; menambah cabang baru untuk kode galat
 * Supabase yang baru cukup menambah satu `if` di sini.
 */
function matchKnownAuthError(msg: string, code: string, status: number | undefined, who: AuthProvider | null): string | null {
  // Galat jaringan: pesan tanpa koneksi.
  if (NETWORK.test(msg)) return MSG_NETWORK;
  // Salah email atau kata sandi (kode Supabase `invalid_credentials`). Regex `/invalid login credentials/` untuk versi lama.
  if (code === "invalid_credentials" || /invalid login credentials/.test(msg)) {
    return 'Email atau kata sandi salah. Periksa lagi ketikanmu. Bila lupa kata sandi, pilih "Lupa kata sandi".'; // pesan: email atau kata sandi salah
  }
  // Email belum diverifikasi: pengguna diarahkan membuka email verifikasi (cek spam).
  if (code === "email_not_confirmed" || /email not confirmed/.test(msg)) {
    return "Email belum diverifikasi. Buka email dari Applify (cek juga folder spam), klik tautan verifikasinya, lalu masuk lagi."; // pesan: email belum diverifikasi
  }
  // Email sudah terdaftar. `already (been )?registered` cocok dengan "already registered" dan "already been registered" (`(been )?` = kata "been " boleh ada).
  if (code === "user_already_exists" || code === "email_exists" || /already (been )?registered|already exists/.test(msg)) {
    return 'Email ini sudah terdaftar. Pilih "Masuk", atau "Lupa kata sandi" bila kamu lupa kata sandinya.'; // pesan: email sudah terdaftar
  }
  // Kata sandi lemah: memakai `PASSWORD_POLICY_MESSAGE` dari passwordPolicy.ts supaya pesan sama dengan aturan formulir.
  if (code === "weak_password" || /password should be at least|password is known to be weak|weak password/.test(msg)) {
    return PASSWORD_POLICY_MESSAGE; // pesan kebijakan kata sandi
  }
  // Kata sandi baru sama dengan yang lama.
  if (code === "same_password" || /different from the old password/.test(msg)) {
    return "Kata sandi baru harus berbeda dari kata sandi yang lama."; // pesan: harus berbeda
  }
  // Terlalu banyak percobaan (batas laju Supabase) atau status HTTP 429. Pesan baku `MSG_RATE`.
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || status === 429 || /rate limit|too many requests|for security purposes/.test(msg)) {
    return MSG_RATE; // pesan batas laju
  }
  // Format email tidak valid.
  if (code === "email_address_invalid" || /unable to validate email|invalid email|invalid format/.test(msg)) {
    return "Format email tidak valid. Periksa penulisannya, misalnya nama@email.com."; // pesan: periksa penulisan email
  }
  // Pendaftaran akun baru ditutup.
  if (code === "signup_disabled" || /signups? not allowed|signups? (are )?disabled/.test(msg)) {
    return "Pendaftaran akun baru sedang ditutup. Hubungi pengelola aplikasi."; // pesan: hubungi pengelola
  }
  // Gagal menyimpan pengguna baru (gangguan server).
  if (/database error saving new user/.test(msg)) {
    return "Akun belum bisa dibuat karena gangguan di server. Coba lagi beberapa menit lagi. Bila tetap gagal, hubungi pengelola aplikasi."; // pesan: coba lagi nanti
  }
  // Penyedia login (Google/LinkedIn) belum diaktifkan di Supabase. Bila penyedianya terdeteksi, pesan menyebut namanya dan menyarankan penyedia lain. `who ? a : b` = ternary.
  if (code === "provider_disabled" || /provider is not enabled|unsupported provider/.test(msg)) {
    // Penyedia login dimatikan: pesan menyebut penyedia bila diketahui.
    return who
      ? `Masuk dengan ${AUTH_PROVIDER_LABEL[who]} belum diaktifkan di aplikasi ini. ${AUTH_PROVIDER_ALTERNATIVE[who]}` // pesan dengan nama penyedia dan saran alternatif
      : "Masuk dengan akun pihak ketiga belum diaktifkan di aplikasi ini. Pakai email dan kata sandi."; // pesan umum bila penyedia tidak diketahui
  }
  // Pengguna menolak atau membatalkan di halaman penyedia (arti umum kode access_denied pada OAuth). Pesannya netral, bukan galat.
  if (code === "access_denied" || /access_denied|access denied|user cancel/.test(msg)) {
    // Pengguna membatalkan proses masuk.
    return who
      ? `Proses masuk dengan ${AUTH_PROVIDER_LABEL[who]} dibatalkan. Coba lagi bila kamu ingin melanjutkan.` // pesan dengan nama penyedia
      : "Proses masuk dibatalkan. Coba lagi bila kamu ingin melanjutkan."; // pesan umum
  }
  // Tautan verifikasi atau reset kedaluwarsa atau sudah dipakai. Regex `link.*expired|expired.*link` = kata "link" dan "expired" dalam urutan apa pun (`.*` = karakter apa saja, berapa pun).
  if (code === "otp_expired" || /otp_expired|token has expired|link.*expired|expired.*link/.test(msg)) {
    return "Tautan sudah kedaluwarsa atau sudah dipakai. Minta tautan baru, lalu buka tautan itu segera."; // pesan: tautan kedaluwarsa atau sudah dipakai
  }
  // Sesi hilang atau token tidak berlaku: pengguna diminta masuk lagi (`MSG_RELOGIN`).
  if (code === "session_not_found" || code === "bad_jwt" || /jwt expired|invalid jwt|refresh token|session (missing|not found)|auth session missing/.test(msg)) {
    return MSG_RELOGIN; // pesan: sesi berakhir
  }
  // Akun tidak ditemukan: pesan.
  if (code === "user_not_found") return "Akun dengan email itu tidak ditemukan. Periksa penulisannya atau daftar akun baru.";
  // Galat server (status 500 ke atas) yang tidak dikenali secara khusus.
  if (status !== undefined && status >= 500) return "Server sedang bermasalah. Coba lagi beberapa menit lagi.";
  // Tidak dikenali: null (pemanggil memakai kalimat cadangan).
  return null;
}

/**
 * Pesan Indonesia untuk galat `supabase.auth` (masuk, daftar, OAuth, reset kata sandi).
 *
 * Parameter: `err` (galat apa pun), `fallback` (kalimat bila tidak dikenali; ada bawaan), `provider` (opsional, penyedia yang sedang dipakai).
 * Nilai kembali: string pesan.
 * Langkah: seragamkan galat dengan `norm`; tentukan penyedia (parameter, atau ditebak dari pesan); cocokkan dengan `matchKnownAuthError`; bila tidak cocok tetapi pesan terlihat
 * berbahasa Indonesia, tampilkan apa adanya; kalau tidak `fallback`.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus pemeriksaan `looksIndonesian` membuat pesan buatan tim sendiri (mis. dari trigger database) selalu diganti `fallback`.
 */
/** Galat dari supabase.auth: masuk, daftar, OAuth (Google atau LinkedIn), reset kata sandi. */
export function describeAuthError(err: unknown, fallback = "Proses akun belum berhasil. Coba lagi.", provider?: AuthProvider | null): string {
  // Normalkan galat menjadi msg, code, dan status.
  const { msg, code, status } = norm(err);
  // Penyedia dari argumen, atau dideteksi dari pesan.
  const who = provider ?? detectAuthProvider(msg);
  // Cocokkan dengan galat auth yang dikenal.
  const matched = matchKnownAuthError(msg, code, status, who);
  // Ada kecocokan: pakai pesannya.
  if (matched) return matched;
  // Bila pesan asli sudah berbahasa Indonesia: tampilkan apa adanya.
  if (msg && looksIndonesian(msg)) return String((err as ErrLike).message);
  // Selain itu pakai kalimat cadangan.
  return fallback;
}

/**
 * Pesan Indonesia untuk galat yang datang lewat parameter URL `/auth/callback` (FE-20).
 *
 * Parameter: `params` (`error`, `errorCode`, `errorDescription` dari URL), `fallback`, `provider`.
 * Beda dengan `describeAuthError`: pesan mentah TIDAK pernah dipantulkan, hanya hasil `matchKnownAuthError` atau `fallback`, karena parameter URL bisa diisi siapa pun
 * (risiko menampilkan teks buatan penyerang di layar).
 * Efek samping: tidak ada.
 * Kalau diubah: menambah `looksIndonesian` di sini membuka celah pemantulan teks dari URL.
 */
/**
 * Terjemahan galat parameter query OAuth di `/auth/callback` (FE-20): parameter `error_description` datang dari
 * URL browser dan tidak tepercaya, sehingga tidak boleh dipantulkan apa adanya walau memuat kata Indonesia.
 */
export function describeOAuthCallbackError(
  params: { error?: string | null; errorCode?: string | null; errorDescription?: string | null }, // parameter hasil callback OAuth di URL
  fallback = "Proses masuk tidak berhasil. Kembali ke halaman masuk lalu coba lagi.", // kalimat cadangan
  provider?: AuthProvider | null, // penyedia login (opsional)
): string { // hasilnya teks pesan
  // Normalkan: kode dan pesan diambil dari parameter callback.
  const { msg, code, status } = norm({
    code: params.errorCode ?? params.error ?? "", // kode galat (errorCode, atau error)
    message: params.errorDescription ?? params.error ?? "", // pesan galat (errorDescription, atau error)
  });
  // Penyedia dari argumen atau dari pesan.
  const who = provider ?? detectAuthProvider(msg);
  // Pakai pesan yang cocok; bila tidak ada, kalimat cadangan.
  return matchKnownAuthError(msg, code, status, who) ?? fallback;
}

/**
 * Pesan Indonesia untuk galat umum: PostgREST/database, Edge Function, dan jaringan.
 *
 * Parameter: `err`, `fallback` (bawaan "Terjadi kesalahan. Coba lagi."). Nilai kembali: string pesan.
 * Cabang yang dikenali berurutan: jaringan; sesi habis (status 401, kode `PGRST301`, atau pesan token tidak sah); kuota draf AI bulanan habis; terlalu banyak permintaan
 * (429); izin ditolak (Postgres 42501 atau pesan "row-level security", RLS = kebijakan keamanan per baris Postgres); data duplikat (Postgres 23505 "unique violation");
 * data tidak ditemukan (404); layanan AI belum dikonfigurasi atau sibuk (502/503); server bermasalah (500 ke atas). Bila tak dikenali: pesan asli bila berbahasa Indonesia,
 * selain itu `fallback`.
 * Efek samping: tidak ada.
 * Kalau diubah: pesan "kuota bulanan habis" mengandalkan frasa tepat dari server (`/kuota bulanan habis/`); mengubah teks galat di backend tanpa mengubah regex ini membuat
 * pesannya jatuh ke `fallback`.
 */
/** Galat umum dari Supabase (basis data, Edge Function) dan jaringan. */
export function describeError(err: unknown, fallback = "Terjadi kesalahan. Coba lagi."): string {
  // Normalkan galat.
  const { msg, code, status } = norm(err);

  // Galat jaringan dicek lebih dulu karena paling umum dan tidak punya kode/status.
  if (NETWORK.test(msg)) return MSG_NETWORK;
  // Status 401, kode PostgREST pgrst301, atau pesan token tidak valid: sesi berakhir.
  if (status === 401 || code === "pgrst301" || /invalid token|missing auth token|jwt expired|invalid jwt|not authenticated|auth session missing/.test(msg)) {
    return MSG_RELOGIN; // pesan sesi berakhir
  }
  // Kuota bulanan habis.
  if (/kuota bulanan habis/.test(msg)) {
    return "Kuota draf AI bulan ini sudah habis. Kuota dihitung per bulan dan akan direset bulan depan. Sementara itu kamu masih bisa melihat lowongan dan mengelola lamaran yang sudah ada."; // pesan kuota habis
  }
  // Status 429 atau pesan batas laju: pesan batas laju.
  if (status === 429 || /rate limit|too many requests/.test(msg)) return MSG_RATE;
  // Kode Postgres 42501 (izin ditolak) atau pesan row-level security: tidak ada izin.
  if (code === "42501" || /row-level security|permission denied/.test(msg)) {
    return "Kamu tidak punya izin untuk tindakan ini. Masuk lagi, lalu coba sekali lagi."; // pesan tidak punya izin
  }
  // Kode Postgres 23505 (duplikat kunci): data sudah ada.
  if (code === "23505" || /duplicate key/.test(msg)) return "Data ini sudah ada, jadi tidak disimpan dua kali.";
  // Data tidak ditemukan (status 404 atau pesan tertentu).
  if (/job not found|assessment not found/.test(msg) || status === 404) {
    return "Data yang dicari tidak ditemukan. Mungkin sudah dihapus; muat ulang halaman lalu coba lagi."; // pesan tidak ditemukan
  }
  // AI belum dikonfigurasi di server.
  if (/ai not configured/.test(msg)) {
    return "Layanan AI belum siap di server. Ini masalah konfigurasi, bukan kesalahanmu. Hubungi pengelola aplikasi."; // pesan masalah konfigurasi
  }
  // Layanan AI gagal (status 502 atau 503, atau pesan tertentu).
  if (/ai generation failed|non-2xx|failed to save draft|quota (check|update) failed/.test(msg) || status === 502 || status === 503) {
    return "Layanan AI sedang sibuk atau tidak menjawab. Coba lagi beberapa menit lagi."; // pesan layanan AI sibuk
  }
  // Galat server (500 ke atas): pesan umum.
  if (status !== undefined && status >= 500) return "Server sedang bermasalah. Coba lagi beberapa menit lagi.";
  // Bila tidak ada pola yang cocok: ambil `message` mentah (`?.` aman bila err null) dan tampilkan hanya bila terlihat berbahasa Indonesia.
  const raw = (err as ErrLike | null)?.message;
  // Bila pesan asli berbahasa Indonesia: tampilkan.
  if (typeof raw === "string" && raw && looksIndonesian(raw)) return raw;
  // Selain itu pakai kalimat cadangan.
  return fallback;
}

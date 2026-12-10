/*
 * BERKAS: src/lib/gmailCallback.ts
 *
 * PERAN
 * Membaca dan membersihkan hasil "Hubungkan Gmail" yang dikembalikan backend lewat ALAMAT HALAMAN (query string), lalu
 * menerjemahkannya menjadi kabar (banner) berwarna hijau atau merah di halaman Pengaturan. Semua murni (tanpa React dan
 * tanpa jaringan), jadi bisa dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * 1. Pengguna menekan Hubungkan Gmail dan diarahkan ke Google (OAuth). Google membalas ke backend:
 *    GET /api/oauth/google/callback (backend/api/routes/oauth.ts).
 * 2. Backend mengarahkan browser balik ke frontend: `/settings?gmail=connected`, atau
 *    `/settings?gmail=error&reason=<kode>` bila gagal.
 * 3. Rute src/routes/settings.tsx memanggil validateGmailSearch() sebagai `validateSearch` (pembersih parameter URL milik
 *    TanStack Router), lalu di dalam useEffect memanggil parseGmailCallback() dan gmailBanner() untuk mengisi state banner.
 *    Setelah itu alamat dibersihkan supaya muat ulang halaman tidak menampilkan kabar yang sama lagi.
 * - Tes: tests/gmailCallback.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti controller Laravel yang menerima redirect `?status=...` dari penyedia OAuth (Socialite) lalu memetakan kode galat
 * ke pesan flash. Fungsi validateGmailSearch() setara `$request->validate([...])` untuk query string: nilai di luar daftar
 * diizinkan dibuang.
 *
 * DAFTAR ISI
 * - GmailCallback, GmailBanner, GmailSearch: tipe data.
 * - validateGmailSearch(): menyaring parameter URL.
 * - parseGmailCallback(): parameter yang sudah disaring menjadi objek hasil (atau null).
 * - GMAIL_*_TEXT: teks pesan per jenis galat.
 * - gmailBanner(): kode alasan galat menjadi banner.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa kode alasan tidak langsung ditampilkan apa adanya?"
 *    Parameter `reason` datang dari alamat URL yang bisa diubah siapa pun. Hanya kode yang dikenal yang dipetakan ke
 *    kalimat tetap; sisanya jatuh ke pesan umum. Teks mentah tidak pernah ditampilkan (aman dari penyisipan teks asing).
 * 2. "Apa fungsi regex di validateGmailSearch?"
 *    Membatasi `reason` ke huruf, angka, garis bawah, titik, dan minus, maksimal 64 karakter, sehingga nilai aneh atau
 *    sangat panjang dibuang.
 * 3. "Mengapa URL dibersihkan sesudah banner tampil?"
 *    Agar refresh tidak menampilkan banner yang sama dan parameter tidak tersimpan di riwayat browser.
 */
/**
 * Hasil sambungan Gmail yang dikembalikan backend lewat alamat halaman (GET /api/oauth/google/callback mengarahkan
 * ke `/settings?gmail=connected` atau `/settings?gmail=error&reason=<kode>`). Murni, supaya bisa dites dengan
 * `node --test`. Kode alasan berasal dari Google (misalnya access_denied) atau backend (token_exchange, storage);
 * teks mentahnya tidak pernah ditampilkan.
 */

/**
 * Hasil sambungan Gmail yang sudah dipahami. Union dua bentuk (disebut discriminated union karena ada properti `kind`
 * yang membedakan):
 * - { kind: "connected" }: berhasil.
 * - { kind: "error", reason }: gagal, `reason` kode alasan atau null bila backend tidak mengirim alasan.
 * TypeScript memakai `kind` untuk mempersempit tipe di dalam `if`/`switch`.
 */
export type GmailCallback = { kind: "connected" } | { kind: "error"; reason: string | null };

/**
 * Bentuk kabar yang digambar halaman Pengaturan: `tone` menentukan warna (hijau untuk success, merah untuk error) dan
 * `text` kalimatnya.
 */
export interface GmailBanner {
  tone: "success" | "error"; // success bila terhubung, error bila gagal
  text: string; // teks banner
}

/**
 * Bentuk parameter URL yang sudah AMAN setelah divalidasi: `gmail` hanya "connected" atau "error", `reason` hanya ada bila
 * valid. Semua properti opsional (`?`) karena URL halaman Pengaturan biasanya tidak membawa parameter ini.
 */
export interface GmailSearch {
  gmail?: "connected" | "error"; // hasil callback dari server
  reason?: string; // kode alasan gagal
}

/**
 * [validateGmailSearch]
 * Menyaring parameter pencarian halaman (`/settings?...`) menjadi bentuk GmailSearch yang aman. Nilai lain dibuang diam-diam.
 * Parameter: `search`, objek apa pun hasil penguraian query string (`Record<string, unknown>` = kunci string, nilai tipe
 * apa saja).
 * Nilai kembali: GmailSearch (bisa objek kosong).
 * Langkah:
 * 1. `gmail` diterima hanya bila persis "connected" atau "error".
 * 2. `reason` diterima hanya bila `gmail` adalah "error", bertipe string, dan lolos regex.
 * Regex `/^[A-Za-z0-9_.-]{1,64}$/`:
 * - `^` dan `$` = awal dan akhir teks (seluruh teks harus cocok, bukan sebagian);
 * - `[A-Za-z0-9_.-]` = satu karakter huruf besar/kecil, angka, garis bawah, titik, atau minus;
 * - `{1,64}` = berulang 1 sampai 64 kali.
 * Kalau diubah: melonggarkan regex (misalnya menerima spasi atau `<`) membuka peluang teks asing masuk ke state; tetapi
 * karena banner hanya memakai kalimat tetap, dampaknya terbatas pada pemetaan kode.
 */
/** Parameter pencarian halaman -> bentuk yang aman. Nilai lain dibuang. */
export function validateGmailSearch(search: Record<string, unknown>): GmailSearch {
  const out: GmailSearch = {}; // wadah hasil
  if (search.gmail === "connected" || search.gmail === "error") out.gmail = search.gmail; // terima hanya connected atau error
  if (out.gmail === "error" && typeof search.reason === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(search.reason)) { // alasan hanya dibaca bila gagal, berupa huruf, angka, titik, garis bawah, atau tanda hubung (maksimal 64)
    out.reason = search.reason; // simpan alasan
  }
  return out; // kembalikan hasil bersih
}

/**
 * Mengubah GmailSearch menjadi GmailCallback, atau null bila halaman dibuka biasa (tanpa hasil sambungan Gmail).
 * Parameter: `search` (boleh null/undefined; `search?.gmail` = optional chaining, hasilnya undefined bila search kosong).
 * Nilai kembali: GmailCallback atau null.
 * Langkah:
 * 1. gmail "connected": { kind: "connected" }.
 * 2. gmail "error": { kind: "error", reason } dengan `reason ?? null` (`??` = pakai null bila reason undefined).
 * 3. Selain itu: null (jangan tampilkan banner).
 */
export function parseGmailCallback(search: GmailSearch | null | undefined): GmailCallback | null {
  if (search?.gmail === "connected") return { kind: "connected" }; // terhubung
  if (search?.gmail === "error") return { kind: "error", reason: search.reason ?? null }; // gagal beserta alasan (null bila tidak ada)
  return null; // tidak ada hasil callback
}

/**
 * Teks banner per jenis hasil, dipilih gmailBanner(). Semua berbahasa pengguna awam dan menunjuk langkah berikutnya.
 * Kode alasan -> teks:
 * - connected -> GMAIL_CONNECTED_TEXT.
 * - access_denied (pengguna menolak di layar Google) -> GMAIL_DENIED_TEXT.
 * - scope_denied (izin kirim email tidak dicentang) -> GMAIL_SCOPE_DENIED_TEXT.
 * - token_exchange, storage (galat di server) -> GMAIL_FAILED_TEXT.
 * - invalid_state, session_mismatch, missing_params (sesi OAuth putus atau kedaluwarsa) -> GMAIL_SESSION_TEXT.
 * - no_refresh_token -> GMAIL_NO_REFRESH_TEXT.
 * - not_configured -> GMAIL_UNAVAILABLE_TEXT.
 * - kode lain atau null -> GMAIL_UNKNOWN_ERROR_TEXT.
 */
export const GMAIL_CONNECTED_TEXT = "Gmail terhubung. Kamu bisa mengirim lamaran lewat email dari persetujuan yang sudah disetujui.";
export const GMAIL_DENIED_TEXT = "Izin Gmail tidak diberikan, jadi Gmail belum terhubung. Coba lagi dan pilih Izinkan."; // teks: izin ditolak
export const GMAIL_SCOPE_DENIED_TEXT = "Izin kirim email Gmail tidak dicentang, jadi Gmail belum terhubung. Coba lagi dan centang izin kirim email."; // teks: izin kirim email tidak dicentang
export const GMAIL_FAILED_TEXT = "Gmail belum bisa disambungkan saat ini. Coba lagi nanti."; // teks: gagal menyambung
export const GMAIL_SESSION_TEXT = "Sambungan Gmail terputus di tengah jalan atau sudah lewat waktunya. Mulai lagi dari tombol Hubungkan Gmail."; // teks: sambungan terputus atau kedaluwarsa
export const GMAIL_UNAVAILABLE_TEXT = "Kirim lewat Gmail belum tersedia."; // teks: fitur belum tersedia
export const GMAIL_NO_REFRESH_TEXT = "Izin sambung ulang Gmail belum lengkap. Hubungkan lagi Gmail lalu pilih Izinkan agar sambungan tetap aktif."; // teks: izin sambung ulang belum lengkap
export const GMAIL_UNKNOWN_ERROR_TEXT = "Gmail belum terhubung. Coba hubungkan lagi dari kartu Persetujuan."; // teks: kesalahan tidak dikenal

/**
 * Memilih banner (warna + kalimat) dari hasil sambungan Gmail.
 * Parameter: `callback` GmailCallback. Nilai kembali: GmailBanner.
 * Langkah: bila `connected`, kembalikan banner hijau. Bila `error`, `switch` pada `callback.reason` dan petakan ke teks yang
 * sesuai; `case` yang ditumpuk (token_exchange dan storage) berbagi satu hasil. `default` menangkap kode tak dikenal
 * maupun reason null.
 * Efek samping: tidak ada.
 * Kalau diubah: menambah kode alasan baru di backend/api/routes/oauth.ts tanpa menambah `case` di sini membuat pengguna
 * hanya melihat pesan umum GMAIL_UNKNOWN_ERROR_TEXT.
 */
export function gmailBanner(callback: GmailCallback): GmailBanner {
  if (callback.kind === "connected") return { tone: "success", text: GMAIL_CONNECTED_TEXT }; // berhasil: banner sukses
  switch (callback.reason) { // gagal: pilih teks menurut alasan
    case "access_denied": // pengguna menekan batal di layar izin
      return { tone: "error", text: GMAIL_DENIED_TEXT }; // pengguna menolak izin
    case "scope_denied": // kotak izin kirim email tidak dicentang
      return { tone: "error", text: GMAIL_SCOPE_DENIED_TEXT }; // izin kirim email tidak dicentang
    case "token_exchange": // penukaran kode dengan token gagal
    case "storage": // penyimpanan token gagal
      return { tone: "error", text: GMAIL_FAILED_TEXT }; // teks gagal menyambung
    case "invalid_state": // parameter state tidak sah
    case "session_mismatch": // sesi tidak cocok
    case "missing_params": // parameter callback hilang
      return { tone: "error", text: GMAIL_SESSION_TEXT }; // teks sambungan terputus atau kedaluwarsa
    case "no_refresh_token": // Google tidak memberi refresh token
      return { tone: "error", text: GMAIL_NO_REFRESH_TEXT }; // tidak ada refresh token
    case "not_configured": // server belum diatur untuk Gmail
      return { tone: "error", text: GMAIL_UNAVAILABLE_TEXT }; // layanan belum dikonfigurasi di server
    default: // alasan lain
      return { tone: "error", text: GMAIL_UNKNOWN_ERROR_TEXT }; // teks kesalahan tidak dikenal
  }
}

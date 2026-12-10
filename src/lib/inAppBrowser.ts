/*
 * =====================================================================================================
 * inAppBrowser.ts : mendeteksi "peramban bawaan aplikasi" (WebView) dari teks userAgent
 * =====================================================================================================
 *
 * PERAN FILE
 * Bila pengguna membuka tautan Applify dari dalam WhatsApp, Instagram, dan sejenisnya, halaman tampil di peramban
 * mini bawaan aplikasi itu (disebut in-app browser atau WebView). Google menolak login OAuth dari WebView (galat
 * "disallowed_useragent"). File ini mengenali kasus tersebut dari `userAgent` (teks identitas browser yang dikirim ke
 * setiap situs) dan menyediakan kalimat peringatan agar pengguna membuka halaman di Chrome/Safari dulu.
 * Dasarnya temuan audit 25 November 2026 (kata komentar lama): tautan UAT sering dibagikan lewat WhatsApp.
 *
 * POSISI DI ALUR APPLIFY
 *   - src/routes/login.tsx : saat komponen dimuat, `detectInAppBrowser(navigator.userAgent)` disimpan di state `inApp`;
 *     bila tidak null, tampil kotak peringatan `inAppBrowserWarning(inApp)` di atas tombol Google.
 *   - Tidak memanggil file lain. Tes: tests/inAppBrowser.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip memeriksa `$request->userAgent()` di middleware Laravel (atau paket jenssegers/agent) untuk mengenali jenis
 * klien, lalu menampilkan pesan khusus. Bedanya, ini berjalan di browser dan hanya untuk tampilan.
 *
 * DAFTAR ISI
 *   - InAppBrowser         : tipe nama aplikasi yang dikenali.
 *   - RULES                : daftar aturan [pola regex, nama] (urutan penting).
 *   - detectInAppBrowser   : mencari aturan pertama yang cocok.
 *   - inAppBrowserWarning  : kalimat peringatan untuk halaman masuk.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa urutan RULES penting?
 *   J: Aplikasi tertentu (mis. Instagram) juga membawa penanda WebView umum; aturan spesifik ditaruh di atas aturan
 *      generik ("; wv)" dan WKWebView iOS di paling bawah) supaya nama aplikasinya yang dilaporkan. Loop berhenti di
 *      kecocokan pertama.
 *   T: Bagaimana membedakan Safari iPhone biasa dari WebView iOS?
 *   J: Safari asli menyertakan "Safari/" di userAgent; WKWebView dalam aplikasi tidak. Aturan WebView iOS hanya cocok
 *      bila AppleWebKit TIDAK diikuti "Safari/" dan juga tidak diikuti penanda browser lain (CriOS, FxiOS, EdgiOS,
 *      OPiOS, DuckDuckGo).
 *   T: Apakah deteksi ini pasti benar?
 *   J: Tidak. userAgent bisa berubah antar versi aplikasi dan hanya heuristik. Salah deteksi hanya memunculkan
 *      peringatan (login tetap bisa dicoba), jadi risikonya rendah. Ini kesimpulan dari pemakaian di login.tsx, bukan catatan resmi.
 */

/**
 * Deteksi peramban bawaan aplikasi (WhatsApp, Instagram, Facebook, LINE, TikTok, Telegram, X, LinkedIn).
 *
 * Google menolak masuk lewat OAuth dari WebView seperti ini (galat "disallowed_useragent"), padahal tautan UAT biasanya
 * dibagikan lewat WhatsApp. Halaman masuk memakai hasil ini untuk menyarankan "Buka di Chrome/Safari" sebelum tombol
 * Google ditekan (temuan audit 25 November 2026). TypeScript murni supaya bisa diuji langsung.
 */

// Union type: nama yang boleh dihasilkan detectInAppBrowser. "X" = nama baru Twitter; "WebView" = peramban bawaan
// aplikasi yang tidak dikenal namanya (dipakai aturan generik di akhir RULES).
export type InAppBrowser = "WhatsApp" | "Instagram" | "Facebook" | "LINE" | "TikTok" | "Telegram" | "X" | "LinkedIn" | "WebView";

/*
 * RULES : daftar aturan deteksi, diperiksa BERURUTAN dari atas. Tiap elemen = pasangan (tuple) [pola, nama].
 * Tipe `ReadonlyArray<[RegExp, InAppBrowser]>` = array baca-saja berisi pasangan regex dan nama aplikasi.
 * Cara membaca pola (semua memakai flag `i` = tidak peduli huruf besar kecil; `\b` = batas kata; `|` = atau):
 *   - WhatsApp, Instagram, Telegram, Twitter, LinkedInApp : cukup cocok dengan kata itu di userAgent.
 *   - Facebook   : FBAN, FBAV, FB_IAB, atau FBIOS (penanda yang dipasang aplikasi Facebook di userAgent).
 *   - LINE       : `\bLine\/\d` = kata "Line/" diikuti satu angka (mis. "Line/13.0"), supaya kata "line" biasa tidak cocok.
 *   - TikTok     : musical_ly (nama lama TikTok), BytedanceWebview, atau TikTok.
 *   - Twitter    : dipetakan ke nama "X".
 *   - WebView Android: `; wv\)` = teks persis "; wv)" yang dipasang Chrome WebView di userAgent Android.
 *   - WebView iOS (pola terpanjang di bawah): lihat komentar lama tepat di atasnya dan penjelasan lookahead di sini:
 *       (?:iPhone|iPad|iPod)  : perangkat iOS;  `.*` : karakter apa pun (nol atau lebih);  AppleWebKit : mesin render Apple;
 *       (?!.*Safari\/)        : negative lookahead = "setelah titik ini TIDAK ada kata Safari/ di sisa teks";
 *       (?!.*(?:CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo)) : juga tidak ada penanda Chrome/Firefox/Edge/Opera/DuckDuckGo iOS.
 *     Artinya: perangkat iOS yang memakai mesin Apple tetapi bukan browser penuh = WebView dalam aplikasi.
 * Kalau diubah: menaruh aturan generik di atas aturan spesifik membuat semua aplikasi dilaporkan sebagai "WebView";
 * menghapus `(?!.*Safari\/)` membuat Safari iPhone biasa ikut dianggap WebView sehingga peringatan muncul salah.
 */
const RULES: ReadonlyArray<[RegExp, InAppBrowser]> = [
  [/\bWhatsApp\b/i, "WhatsApp"], // WhatsApp
  [/\bInstagram\b/i, "Instagram"], // Instagram
  [/\bFBAN\b|\bFBAV\b|\bFB_IAB\b|\bFBIOS\b/i, "Facebook"], // Facebook (beberapa penanda)
  [/\bLine\/\d/i, "LINE"], // LINE
  [/\bmusical_ly\b|\bBytedanceWebview\b|\bTikTok\b/i, "TikTok"], // TikTok (beberapa penanda)
  [/\bTelegram\b/i, "Telegram"], // Telegram
  [/\bTwitter\b/i, "X"], // X (Twitter)
  [/\bLinkedInApp\b/i, "LinkedIn"], // LinkedIn
  // WebView Android generik: penanda "; wv)" dari Chrome WebView.
  [/; wv\)/i, "WebView"],
  // WebView iOS (WKWebView) generik: iPhone/iPad + AppleWebKit tanpa penanda peramban penuh (Safari/CriOS/FxiOS/EdgiOS/OPiOS/DuckDuckGo).
  [/(?:iPhone|iPad|iPod).*AppleWebKit(?!.*Safari\/)(?!.*(?:CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo))/i, "WebView"],
];

/*
 * detectInAppBrowser
 * Parameter: userAgent = teks userAgent (unknown karena bisa kosong, undefined di server, atau bukan string).
 * Nilai kembali: nama aplikasi (InAppBrowser) bila cocok, atau null untuk browser biasa dan input tidak valid.
 * Langkah: (1) bila bukan string atau kosong -> null; (2) telusuri RULES berurutan; (3) kecocokan pertama langsung
 *   di-return (loop berhenti); (4) tidak ada yang cocok -> null.
 * `for (const [re, name] of RULES)` = destructuring: tiap pasangan dibongkar menjadi variabel `re` (regex) dan `name`.
 * Efek samping: tidak ada. Regex tanpa flag `g`, jadi `.test` aman dipanggil berulang (tidak menyimpan posisi).
 * Contoh (sudah dicoba): userAgent Chrome desktop -> null; userAgent Android dengan "; wv)" -> "WebView";
 *   userAgent yang memuat "Instagram" -> "Instagram"; Safari iPhone biasa (ada "Safari/") -> null.
 * Kalau diubah: melonggarkan pola atau mengubah urutan RULES dapat memunculkan peringatan palsu pada browser biasa
 *   atau menamai aplikasi dengan salah; tests/inAppBrowser.test.ts menjaga contoh-contoh userAgent-nya.
 */
/** Nama aplikasi bila `userAgent` milik peramban bawaan aplikasi, atau null untuk peramban biasa. */
export function detectInAppBrowser(userAgent: unknown): InAppBrowser | null {
  if (typeof userAgent !== "string" || !userAgent) return null; // bukan teks atau kosong: bukan browser dalam aplikasi
  for (const [re, name] of RULES) if (re.test(userAgent)) return name; // nama pertama yang polanya cocok
  return null; // tidak cocok: browser biasa
}

/*
 * inAppBrowserWarning
 * Parameter: app = hasil detectInAppBrowser yang tidak null.
 * Nilai kembali: satu kalimat peringatan dalam bahasa Indonesia. Untuk "WebView" kata "peramban bawaan aplikasi"
 *   dipakai (nama aplikasi tidak diketahui); selain itu "peramban bawaan <nama>".
 * Efek samping: tidak ada. Kalau diubah: teks ini juga dicek tes (tests/inAppBrowser.test.ts), ubah bersamaan.
 */
/** Teks peringatan untuk halaman masuk. */
export function inAppBrowserWarning(app: InAppBrowser): string {
  const where = app === "WebView" ? "peramban bawaan aplikasi" : `peramban bawaan ${app}`; // tempat halaman terbuka
  return `Halaman ini terbuka di ${where}. Google biasanya menolak masuk dari sini. Ketuk menu titik tiga lalu pilih Buka di Chrome (Android) atau Buka di Safari (iPhone), atau masuk dengan email dan kata sandi.`; // kalimat peringatan lengkap
}

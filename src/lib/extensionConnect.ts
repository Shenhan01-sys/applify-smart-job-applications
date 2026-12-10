/*
 * =====================================================================================================
 * extensionConnect.ts : teks, angka, dan pembantu untuk kartu "Ekstensi Browser" (menyambungkan ekstensi Chrome/Edge)
 * =====================================================================================================
 *
 * PERAN FILE
 * Ekstensi Chrome/Edge Applify adalah jalur kirim manual-berbantuan: ia mengisi formulir lowongan di browser
 * pengguna sendiri. Supaya ekstensi boleh bicara ke backend Applify, pengguna menyambungkannya lewat sebuah TOKEN
 * berumur pendek. File ini menyimpan semua yang bersifat teks dan konstanta untuk kartu penyambungan itu (judul
 * langkah, tautan unduh, masa berlaku token, peringatan keamanan) ditambah dua fungsi kecil: menyalin ke papan klip
 * (copyToClipboard) dan menjelaskan kapan token habis (describeTokenExpiry). Sengaja berisi konstanta murni tanpa
 * React supaya bisa dites dengan `node --test` (kata komentar lama).
 *
 * POSISI DI ALUR APPLIFY
 *   - src/components/ExtensionConnectCard.tsx : kartu di halaman Pengaturan; memakai hampir semua isi file ini.
 *   - src/components/ExtensionReconnectButton.tsx dan src/components/app/ExtensionKeeper.tsx : memakai
 *     EXTENSION_TOKEN_TTL_SECONDS saat meminta token baru lewat automationApi.createExtensionToken(...).
 *   - src/routes/bantuan.tsx dan src/routes/jobs.tsx : memakai tautan panduan (EXTENSION_GUIDE_HREF) dan teks pemasangan.
 *   - Berkas zip yang diunduh ada di public/downloads/applify-extension-uat.zip (hasil `npm run package:uat` di folder extension).
 *   - Backend memiliki batas masa berlaku token sendiri (MAX_EXTENSION_TTL_SEC dan DEFAULT_EXTENSION_TTL_SEC).
 *   Tes: tests/extensionConnect.test.ts (termasuk mencocokkan SHA256 zip dengan konstanta di sini).
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti file lang/id/extension.php (kumpulan teks) digabung config/extension.php (angka tetap), ditambah dua helper
 * di app/Helpers. Token ekstensi mirip Laravel Sanctum personal access token dengan masa kedaluwarsa (expires_at).
 *
 * DAFTAR ISI
 *   - EXTENSION_GUIDE_*                       : tautan dan label panduan pemasangan.
 *   - EXTENSION_DOWNLOAD_* , EXTENSION_UAT_ID : informasi paket zip ekstensi (tautan, versi, checksum, ID).
 *   - EXTENSION_TOKEN_TTL_*                   : masa berlaku token (detik dan label).
 *   - EXTENSION_LAPTOP_ONLY_NOTE              : catatan "hanya laptop".
 *   - EXTENSION_INSTALL_STEPS, EXTENSION_ZIP_STEPS, EXTENSION_ZIP_TROUBLE : langkah dan bantuan galat pemasangan.
 *   - EXTENSION_COPY_FAILED_TEXT, EXTENSION_TOKEN_PASTE_WARNING : pesan seputar token.
 *   - ClipboardLike, copyToClipboard          : menyalin teks dengan aman.
 *   - humanDuration, describeTokenExpiry      : teks "berlaku sampai pukul ...".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa token berlaku 8 jam, bukan lebih lama?
 *   J: Menurut komentar lama itu keputusan Hans (26 November 2026) dan sama dengan nilai bawaan di backend. Token yang
 *      pendek mengurangi risiko bila bocor; ExtensionKeeper memperbaruinya otomatis selama Applify terbuka.
 *   T: Untuk apa SHA256 di sini?
 *   J: Sebagai sidik jari berkas zip: tes membandingkannya dengan zip di public/downloads. Bila zip diganti tanpa
 *      memperbarui versi dan SHA256, tes gagal, jadi pengguna tidak mengunduh paket yang tidak sesuai catatan.
 *   T: Kenapa ekstensi diunduh sebagai zip, bukan dari Chrome Web Store?
 *   J: Menurut komentar lama, itu dipakai "selama Chrome Web Store belum menyetujui" ekstensinya.
 *   T: Apa yang terjadi bila browser tidak punya Clipboard API (mis. halaman non-HTTPS)?
 *   J: copyToClipboard mengembalikan false; kartu lalu menampilkan EXTENSION_COPY_FAILED_TEXT agar pengguna menyalin sendiri.
 */

/**
 * Teks dan pembantu kartu "Ekstensi Browser" di Pengaturan, murni supaya bisa dites dengan `node --test`.
 */

/** Tautan menuju panduan pemasangan ekstensi di halaman Bantuan. */
// "/bantuan#ekstensi" = halaman /bantuan, bagian ber-id "ekstensi" (tanda # = anchor/lompat ke bagian itu).
export const EXTENSION_GUIDE_HREF = "/bantuan#ekstensi";
// Teks tautan panduan (tampil di kartu).
export const EXTENSION_GUIDE_LINK_LABEL = "Baca panduan pasang ekstensi";

/**
 * Paket UAT ekstensi untuk dipasang dari zip (Muat yang belum dikemas), selama Chrome Web Store belum menyetujui.
 * Berkasnya ada di `public/downloads/` dan disalin dari `extension/store/applify-extension-uat-<versi>.zip`
 * (hasil `npm run package:uat`). Ganti versi, nama berkas, dan SHA256 bersamaan saat zip diganti.
 */
// Rincian lima konstanta di bawah: HREF = alamat unduh di situs (Vite menyajikan isi folder public/ langsung dari akar
// situs, jadi public/downloads/x.zip tersedia di /downloads/x.zip); FILENAME = nama berkas; VERSION = nomor versi ekstensi
// untuk ditampilkan; SHA256 = checksum zip (sidik jari isi berkas; checksum bukan rahasia); LABEL = teks tombol unduh.
// Kalau diubah: mengganti zip tanpa mengganti VERSION dan SHA256 membuat tests/extensionConnect.test.ts gagal.
export const EXTENSION_DOWNLOAD_HREF = "/downloads/applify-extension-uat.zip";
export const EXTENSION_DOWNLOAD_FILENAME = "applify-extension-uat.zip"; // nama berkas unduhan
export const EXTENSION_DOWNLOAD_VERSION = "0.1.39"; // versi paket ekstensi untuk UAT
// STATUS UAT-068: DIPERBAIKI 2026-12-10 | unit+integrasi LOLOS (tests/extensionConnect.test.ts) | E2E BELUM
// Sebelumnya konstanta masih SHA zip lama (eb3b46ab...), padahal zip 0.1.39 sudah dibangun ulang 5 Des; tes zip gagal.
export const EXTENSION_DOWNLOAD_SHA256 = "a018fbc9efb46f08515126feee6504aa88db8a66d260d76d0ee3bfbbed6899e0"; // checksum SHA-256 paket (untuk verifikasi unduhan)
export const EXTENSION_DOWNLOAD_LABEL = "Unduh ekstensi (zip)"; // label tombol unduh
/** ID tetap dari `key` di manifest paket UAT, sama di semua laptop. */
export const EXTENSION_UAT_ID = "ikojbhmbbaignmlkcdailnbnekneplkj";

/**
 * Masa berlaku token ekstensi yang diminta dari server: 8 jam (keputusan Hans 26 Nov 2026), batas maksimum
 * `MAX_EXTENSION_TTL_SEC` di backend. Angka ini harus sama dengan `DEFAULT_EXTENSION_TTL_SEC` di backend.
 */
// TTL = time to live (umur token). Ditulis `8 * 60 * 60` agar jelas satuannya: 8 jam x 60 menit x 60 detik = 28.800 detik.
// Dipakai sebagai argumen automationApi.createExtensionToken(...) oleh tiga komponen (lihat posisi di header).
// Kalau diubah: angka yang melebihi batas maksimum backend ditolak atau dipotong oleh backend; EXTENSION_TOKEN_TTL_LABEL
// harus diubah bersamaan supaya teks "8 jam" yang dilihat pengguna tetap benar.
export const EXTENSION_TOKEN_TTL_SECONDS = 8 * 60 * 60;
export const EXTENSION_TOKEN_TTL_LABEL = "8 jam"; // label tampilan masa berlaku token

// Catatan yang menjelaskan batas platform: ekstensi desktop Chrome/Edge tidak ada di browser HP.
export const EXTENSION_LAPTOP_ONLY_NOTE =
  "Ekstensi ini khusus laptop (Chrome atau Edge) dan tidak bisa dipasang di HP."; // kalimat: ekstensi khusus laptop

/** Langkah singkat menghubungkan ekstensi. Panduan lengkap ada di halaman Bantuan. */
// `readonly string[]` = array teks yang tidak boleh diubah (push/splice dilarang oleh compiler). Dipakai sebagai
// daftar bernomor di kartu; urutan elemen = urutan langkah.
export const EXTENSION_INSTALL_STEPS: readonly string[] = [
  "Pasang ekstensi Applify khusus laptop (Chrome atau Edge). Ekstensi tidak bisa dipasang di HP.", // langkah 1: pasang ekstensi
  "Klik Hubungkan Ekstensi Chrome/Edge di bawah. Sambungan langsung jadi tanpa menyalin token, dan diperbarui otomatis selama Applify terbuka.", // langkah 2: klik Hubungkan; tanpa salin token
  "Hanya bila ekstensi tidak menjawab, salin token yang muncul lalu tempel di panel samping ekstensi Applify.", // langkah 3: salin token hanya bila ekstensi tidak menjawab
];

/**
 * Cara pasang dari zip, tampil langsung di kartu Pengaturan di bawah tombol unduh. Dulu kartu hanya berkata
 * "Pasang ekstensi" tanpa langkah, jadi responden memuat berkas zip atau folder induknya ke Chrome dan gagal.
 */
// Empat langkah pasang dari zip, berurutan: ekstrak -> cek isi folder -> buka halaman ekstensi browser dan nyalakan
// Mode pengembang -> Load unpacked. Ditulis sebagai teks biasa (bukan JSX) supaya bisa dites tanpa React.
export const EXTENSION_ZIP_STEPS: readonly string[] = [
  "Unduh zip, lalu ekstrak dulu. Windows: klik kanan zip, pilih Extract All, lalu Extract. Mac: klik dua kali zip. Jangan memuat berkas zip-nya langsung.", // langkah zip 1: unduh dan ekstrak
  "Buka folder hasil ekstrak. Folder yang benar langsung menampilkan berkas manifest.json, background.js, dan folder icons. Bila yang tampil hanya satu folder lagi, masuk ke folder itu.", // langkah zip 2: buka folder hasil ekstrak
  "Di Chrome ketik chrome://extensions (di Edge: edge://extensions), lalu nyalakan Mode pengembang di kanan atas.",
  "Klik Muat yang belum dikemas (Load unpacked), lalu pilih folder dari langkah 2 dan klik Pilih Folder (Select Folder).", // langkah zip 4: Muat yang belum dikemas
];

/** Galat paling umum saat memuat, dan penyebabnya. */
// Teks ini memuat tanda kutip ganda di dalam string; itu sebabnya ditulis dengan backslash (\"...\"), yang berarti
// "tanda kutip sebagai huruf biasa, bukan penutup string".
export const EXTENSION_ZIP_TROUBLE =
  "Bila muncul \"Manifest file is missing or unreadable\", folder yang kamu pilih salah: bisa berkas zip, folder Downloads, atau folder yang masih membungkus folder lain. Pilih folder yang di dalamnya langsung ada manifest.json. Bila tombol Muat yang belum dikemas tidak muncul, nyalakan Mode pengembang dulu. Bila tetap gagal, kirim tangkapan layar pesan galatnya ke peneliti."; // bantuan bila muncul galat manifest

// Pesan cadangan bila penyalinan otomatis gagal (lihat copyToClipboard): pengguna diminta menyalin manual.
export const EXTENSION_COPY_FAILED_TEXT =
  "Token belum bisa disalin otomatis. Pilih tokennya di kotak di bawah, lalu salin sendiri (Ctrl+C, atau Cmd+C di Mac)."; // kalimat: salin token sendiri

// Peringatan keamanan: token = kunci akses ke akun, jadi hanya boleh ditempel ke panel ekstensi Applify (pencegahan phishing).
export const EXTENSION_TOKEN_PASTE_WARNING =
  "Tempel token ini hanya ke panel samping Ekstensi Browser Applify khusus laptop (Chrome atau Edge), jangan pernah ke situs lain."; // peringatan: jangan tempel token ke situs lain

/**
 * Bentuk minimal "objek yang punya papan klip", mengikuti `navigator` browser: navigator.clipboard.writeText(teks).
 * Semua bagian opsional dan boleh null, sehingga lingkungan tanpa Clipboard API (mis. halaman non-HTTPS, atau Node saat tes)
 * tetap sesuai tipe. Dengan tipe ini, tes bisa menyuntikkan objek palsu tanpa browser (pola dependency injection).
 * `Promise<void>` = fungsi asinkron: menjanjikan selesai di kemudian waktu, tanpa nilai kembali.
 */
export interface ClipboardLike {
  clipboard?: { writeText?: (text: string) => Promise<void> } | null; // papan klip browser (writeText) atau null
}

/**
 * Menyalin teks ke papan klip tanpa pernah melempar error.
 * Parameter: text = teks yang disalin (di sini token); host = objek berpapan klip (dalam kartu: `navigator`).
 * Nilai kembali: Promise yang menghasilkan true bila berhasil, false bila Clipboard API tidak ada atau penyalinan
 * ditolak (izin ditolak, halaman tidak aman).
 * Langkah: (1) ambil `host?.clipboard` (optional chaining: aman bila host null); (2) bila tidak ada atau writeText
 * bukan fungsi -> false; (3) `await writeText(text)` di dalam try; bila sukses -> true; (4) bila melempar -> false.
 * Efek samping: menulis ke papan klip sistem pengguna.
 * Kalau diubah: bila try/catch dibuang, penolakan izin menjadi error tak tertangani dan kartu tidak bisa menampilkan
 * EXTENSION_COPY_FAILED_TEXT.
 */
/** Salin teks. false bila peramban tidak punya Clipboard API (mis. halaman non-HTTPS) atau menolak izin. */
export async function copyToClipboard(text: string, host: ClipboardLike | null | undefined): Promise<boolean> {
  // Papan klip dari host.
  const clipboard = host?.clipboard;
  // Tidak tersedia: gagal (false).
  if (!clipboard || typeof clipboard.writeText !== "function") return false;
  try { // penyalinan bisa ditolak browser
    // `await` menunggu Promise selesai; bila Promise ditolak (rejected), eksekusi lompat ke blok catch di bawah.
    await clipboard.writeText(text);
    // Berhasil.
    return true;
  } catch { // ditolak
    // Gagal.
    return false;
  }
}

/*
 * humanDuration : mengubah selisih milidetik menjadi frasa singkat "N menit lagi" atau "sekitar N jam lagi".
 * Parameter: ms = selisih dalam milidetik. Nilai kembali: teks Indonesia. Fungsi ini privat (tidak diekspor), dipakai
 * describeTokenExpiry.
 * Langkah: menit = pembulatan(ms / 60.000), minimal 1 (Math.max) agar tidak pernah "0 menit lagi"; di bawah 60 menit
 * tampil dalam menit; selain itu jam = pembulatan(menit / 60). `60_000` = pemisah angka (numeric separator) agar
 * mudah dibaca, nilainya sama dengan 60000.
 * Catatan: 59,6 menit dibulatkan menjadi 60 sehingga masuk cabang jam dan tampil "sekitar 1 jam lagi".
 */
function humanDuration(ms: number): string {
  // Menit dibulatkan (minimal 1).
  const minutes = Math.max(1, Math.round(ms / 60_000));
  // Kurang dari 60 menit: "N menit lagi".
  if (minutes < 60) return `${minutes} menit lagi`;
  // Selebihnya hitung jam (dibulatkan).
  const hours = Math.round(minutes / 60);
  // Kalimat "sekitar N jam lagi".
  return `sekitar ${hours} jam lagi`;
}

/**
 * Kapan token berhenti berlaku, dalam kata biasa: "Berlaku sampai pukul 14.30 (sekitar 8 jam lagi). Sesudah itu,
 * buat token baru." Waktu tidak terbaca = teks kosong. `timeZone` hanya untuk tes.
 */
/*
 * describeTokenExpiry (komentar lama di bawah memberi contoh teks hasilnya).
 * Parameter: expiresAt = waktu kedaluwarsa token (teks ISO dari backend); now = waktu acuan dalam milidetik (bawaan
 * Date.now(); parameter ini ada agar tes memakai waktu tetap); timeZone = zona waktu untuk tampilan jam (hanya untuk tes;
 * di browser dipakai zona waktu pengguna).
 * Nilai kembali: "" bila waktu tidak terbaca; "Token ini sudah tidak berlaku. Buat token baru." bila sudah lewat; selain itu
 * "Berlaku sampai pukul HH.MM (N menit lagi / sekitar N jam lagi). Sesudah itu, buat token baru."
 * Langkah: (1) Date.parse (NaN bila bukan teks atau tanggal rusak); (2) NaN -> ""; (3) at <= now -> pesan kedaluwarsa;
 * (4) format jam lokal Indonesia (id-ID, dua digit jam dan menit); (5) gabungkan dengan humanDuration(at - now).
 * Spread bersyarat `...(timeZone ? { timeZone } : {})` hanya menambahkan opsi timeZone bila argumennya diberikan.
 * Efek samping: tidak ada. Kalau diubah: mengganti `<=` menjadi `<` membuat token yang persis habis dilaporkan
 * "berlaku sampai ... (1 menit lagi)".
 */
export function describeTokenExpiry(expiresAt: string | null | undefined, now: number = Date.now(), timeZone?: string): string {
  // Waktu kedaluwarsa dalam milidetik.
  const at = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
  // Tidak valid: kosong.
  if (Number.isNaN(at)) return "";
  // Sudah lewat: pesan token tidak berlaku.
  if (at <= now) return "Token ini sudah tidak berlaku. Buat token baru.";
  // Jam kedaluwarsa dalam format id-ID.
  const clock = new Date(at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", ...(timeZone ? { timeZone } : {}) });
  // Pesan: berlaku sampai pukul sekian dan sisa waktu.
  return `Berlaku sampai pukul ${clock} (${humanDuration(at - now)}). Sesudah itu, buat token baru.`;
}

/*
 * ===========================================================================
 * offPortal.ts : tipe dan fungsi bantu untuk impor lowongan "off-portal"
 * ===========================================================================
 *
 * PERAN FILE
 * "Off-portal" = lowongan yang tidak berasal dari portal kerja yang didukung, misalnya poster lowongan di Instagram,
 * caption di grup WhatsApp, atau tautan Google Form. Pengguna menempel caption atau tautan, atau mengunggah gambar
 * poster, di modal impor. Server membaca teks itu (termasuk OCR gambar dan pembacaan QR) dan mengembalikan 1 sampai N
 * kandidat lowongan. File ini berisi:
 *   (a) bentuk data (tipe) jawaban server untuk pratinjau dan penyimpanan,
 *   (b) pemeriksaan unggahan poster di browser (ukuran dan isi byte berkas),
 *   (c) pendeteksi tautan media sosial dan LinkedIn,
 *   (d) pembuat teks tampilan: bidang yang tidak terbaca dan label "kanal lamaran",
 *   (e) pengubah baris tersimpan menjadi bentuk data yang dipahami kartu lowongan.
 * Semuanya fungsi murni tanpa React dan tanpa Supabase, sehingga diuji lewat `node --test`
 * (tests/offPortalImport.test.ts, tests/extensionFirstAts.test.ts, tests/googleFormsHandoff.test.ts).
 *
 * POSISI DI ALUR APPLIFY
 *   1. src/components/OffPortalImportModal.tsx (modal impor di halaman /jobs) memeriksa poster dengan
 *      validatePosterUpload, menampilkan hasil dengan describeOffPortalChannel dan describeUnreadFields, dan mengubah
 *      lowongan yang tersimpan dengan savedRowToJobData supaya bisa dibuka di AIApplyModal.
 *   2. src/services/automationApi.ts memakai tipe di file ini: parseOffPortal() -> POST /api/jobs/off-portal/parse
 *      (pratinjau, tidak menulis ke database) dan saveOffPortalJobs() -> POST /api/jobs/off-portal/save (menyimpan
 *      sebagai lowongan pribadi).
 *   3. Daftar situs media sosial di sini sengaja sama dengan SOCIAL_POST_PLATFORM_LABELS di backend
 *      (services/apply-channel.ts), menurut komentar asli di file ini.
 *
 * ANALOGI LARAVEL/MYSQL
 * Tipe respons = "API Resource" atau DTO. validatePosterUpload mirip aturan validasi
 * `'poster' => 'image|mimes:png,jpeg,webp|max:5120'` di Laravel, tetapi dijalankan di browser SEBELUM unggah dan
 * memeriksa isi byte sebenarnya, bukan hanya ekstensi. Baris tersimpan (visibility "private") mirip query scope
 * `where('created_by', auth()->id())`: lowongan impor hanya milik pembuatnya.
 *
 * DAFTAR ISI
 *   OffPortalSourceType, OffPortalFormProvider, OffPortalUnreadField, OffPortalSocialPost : tipe kecil
 *   ParsedOffPortalJob, OffPortalParseResponse : jawaban pratinjau server
 *   SavedOffPortalJobRow, SaveOffPortalResponse : jawaban penyimpanan server
 *   POSTER_MAX_BYTES, ACCEPTED_POSTER_MIME_TYPES : batas unggahan poster
 *   detectPosterMagicBytes, validatePosterUpload : pemeriksaan poster
 *   OffPortalChannelBadge, describeOffPortalChannel : label kanal lamaran untuk kartu pratinjau
 *   SOCIAL_HOSTS, hostOf, hostMatches, detectSocialPostUrl, isLinkedInLink : pendeteksi tautan
 *   OFF_PORTAL_SOCIAL_CAPTION_HINT, UNREAD_FIELD_LABELS, describeUnreadFields : teks bantuan
 *   savedRowToJobData : baris tersimpan -> bentuk JobData
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa poster diperiksa lewat "magic bytes", bukan cukup melihat ekstensi atau file.type?
 * J: Ekstensi dan tipe MIME dari browser mudah salah atau dipalsukan (berkas .exe diganti nama jadi .png). Beberapa
 *    byte awal berkas menandai formatnya sendiri (PNG, JPEG, WebP), jadi isi berkas ikut diperiksa. Ini pemeriksaan sisi
 *    klien untuk umpan balik cepat; pemeriksaan di server tidak terlihat dari file ini.
 * T: Kenapa tautan Instagram atau Facebook tidak diperlakukan sebagai tautan lamaran?
 * J: Postingan media sosial butuh login, jadi server tidak bisa membacanya. Tautannya hanya sumber; pengguna diminta
 *    menyalin caption lengkap lalu menempelnya (OFF_PORTAL_SOCIAL_CAPTION_HINT).
 * T: Bagaimana Applify memutuskan label kanal (Agen, Ekstensi, Email, Manual)?
 * J: describeOffPortalChannel memeriksa kondisi berurutan dari yang paling spesifik (LinkedIn, Google Form, ATS, email,
 *    WhatsApp, ekstensi) dan berhenti di yang pertama cocok; urutannya menentukan hasil.
 * T: Kenapa LinkedIn selalu "Lamar Manual"?
 * J: Teks di kode menyatakan lowongan LinkedIn wajib dilamar manual di LinkedIn dan Applify tidak mengisi atau mengirim
 *    lamaran di sana.
 */

/**
 * Helper murni alur impor lowongan off-portal (tempel caption/link, unggah poster/screenshot,
 * pratinjau 1..N kandidat + kanal + anti-scam, simpan privat aman-migrasi, dan buka AIApplyModal).
 *
 * Tanpa impor React/Supabase agar dapat diuji langsung lewat `node --test`.
 */

// EXTENSION_FIRST_BADGE_LABEL (lib/applyChannel.ts): teks lencana "Formulir ATS · Ekstensi" untuk situs ATS yang
// sering menampilkan CAPTCHA, supaya teks yang sama dipakai di semua tempat. Impor ".ts" eksplisit agar `node --test`
// bisa menjalankan file ini langsung.
import { EXTENSION_FIRST_BADGE_LABEL } from "./applyChannel.ts";
// JobSafetyReport (lib/jobSafety.ts): tipe laporan anti-scam untuk satu lowongan. `import type` = hanya untuk tipe,
// dihapus saat kompilasi (tidak ada kode yang ikut dimuat).
import type { JobSafetyReport } from "./jobSafety.ts";

/**
 * Cara lowongan masuk: dari tautan, dari poster (gambar), atau dari caption (teks tempelan). Union type: hanya tiga
 * nilai ini yang sah. Nilai yang sama menjadi `source_type` pada baris lowongan tersimpan.
 */
export type OffPortalSourceType = "off_portal_link" | "off_portal_poster" | "off_portal_caption";

/**
 * Penyedia formulir pendaftaran eksternal yang dikenali dari tautan lamaran. null = bukan formulir yang dikenali.
 * Dipakai describeOffPortalChannel untuk memilih label (Google Form punya penanganan khusus).
 */
export type OffPortalFormProvider = "google_forms" | "typeform" | "tally" | "airtable" | null;

/*
 * ParsedOffPortalJob : satu kandidat lowongan hasil parsing server (1 sampai N kandidat per tempelan/unggahan).
 * Field penting:
 *   title, company, location, description : isi lowongan; bila tidak terbaca, server memakai nilai bawaan dan
 *     mencatatnya di `unreadFields`.
 *   sourceGroupId : pengenal untuk mengelompokkan kandidat dari satu tempelan/unggahan (dugaan dari nama field;
 *     arti pastinya ditentukan backend).
 *   publicationFingerprint : sidik jari publikasi; dugaan: dipakai backend untuk mengenali lowongan yang sama
 *     (lihat `duplicateCount` pada SaveOffPortalResponse).
 *   applyUrl / applyEmail / whatsappUrl : tujuan lamaran yang ditemukan, bisa null.
 *   channel : hasil klasifikasi kanal lamaran (di bawah).
 *   safety : laporan anti-scam (JobSafetyReport).
 * Isi `channel`:
 *   channel.channel : "public_ats" (situs karier/ATS publik), "email_direct" (kirim ke email HR),
 *     "auth_portal" (portal yang butuh login), atau "external_web" (situs web lain).
 *   autoWorkerSupported / emailApplySupported / extensionSupported / manualOnly : kanal mana yang didukung. Agen server
 *     (worker), Gmail, Ekstensi Browser, atau hanya manual.
 *   extensionFirst : ATS rawan CAPTCHA yang langsung dikerjakan Ekstensi Browser (keterangan asli di bawah).
 */
export interface ParsedOffPortalJob {
  title: string; // judul posisi
  company: string; // nama perusahaan
  location: string; // lokasi kerja
  description: string; // deskripsi lowongan
  sourceType: OffPortalSourceType; // jenis sumber masukan
  sourceGroupId: string; // id kelompok sumber (satu unggahan atau tempelan)
  publicationFingerprint: string; // sidik jari untuk mendeteksi lowongan yang sama
  applyUrl: string | null; // tautan melamar, null bila tidak ada
  applyEmail: string | null; // email HR, null bila tidak ada
  whatsappUrl: string | null; // tautan WhatsApp, null bila tidak ada
  formProvider: OffPortalFormProvider; // penyedia formulir online
  channel: { // hasil klasifikasi kanal lamaran
    channel: "public_ats" | "email_direct" | "auth_portal" | "external_web"; // jenis kanal
    platform: string; // nama platform
    applyUrl: string | null; // tautan melamar menurut kanal
    applyEmail: string | null; // email melamar menurut kanal
    autoWorkerSupported: boolean; // didukung agen server
    emailApplySupported: boolean; // didukung kirim email lewat Gmail
    extensionSupported: boolean; // didukung Ekstensi Browser
    manualOnly: boolean; // hanya bisa manual
    /** REQ-061: ATS rawan CAPTCHA (Ashby, Lever, SmartRecruiters) yang langsung dikerjakan Ekstensi Browser. */
    extensionFirst?: boolean;
    reason: string; // alasan klasifikasi
  };
  safety: JobSafetyReport; // laporan keamanan lowongan
  /** Bidang yang tidak terbaca dari teks dan memakai nilai bawaan (server 26 Nov 2026). */
  unreadFields?: OffPortalUnreadField[];
  /** Peringatan khusus lowongan ini, mis. LinkedIn wajib dilamar manual. */
  warnings?: string[];
}

/** Bidang yang gagal dibaca dari teks dan akhirnya memakai nilai bawaan. Dipetakan ke kata Indonesia di UNREAD_FIELD_LABELS. */
export type OffPortalUnreadField = "title" | "company" | "location";

/**
 * Tautan postingan media sosial yang ditemukan di masukan pengguna. Hanya sumber informasi, BUKAN tautan lamaran:
 * isinya tidak bisa dibaca server karena butuh login. `label` = nama platform untuk ditampilkan.
 */
export interface OffPortalSocialPost {
  url: string; // tautan postingan
  platform: "instagram" | "x" | "facebook" | "threads" | "tiktok" | "linkedin_post"; // platform media sosial
  label: string; // nama platform untuk tampilan
}

/*
 * OffPortalParseResponse : jawaban POST /api/jobs/off-portal/parse (pratinjau, belum menulis ke database).
 *   acceptedUrls / rejectedUrls : tautan yang diterima dan ditolak server (alasan penolakan ditentukan backend).
 *   jobs : daftar kandidat (ParsedOffPortalJob).
 *   ocr : hasil pembacaan teks dari gambar (arti nilai di bawah disimpulkan dari namanya; definisi pasti ada di backend).
 *     status: ok (berhasil), empty (tidak ada teks), unavailable (layanan OCR tidak tersedia), failed (gagal),
 *     skipped (dilewati). `ran` = apakah OCR dijalankan; `textLength` = panjang teks; `truncated` = apakah teks dipotong.
 *   qr : tautan hasil baca kode QR di poster. method: png_native (dibaca langsung dari PNG), chromium_canvas (dibaca lewat
 *     kanvas browser Chromium di server), none (tidak terbaca). Penjelasan metode ini dari nama nilainya.
 *   Tanda `?` = field boleh tidak ada.
 */
export interface OffPortalParseResponse {
  sourceGroupId: string; // id kelompok sumber
  sourceType: OffPortalSourceType; // jenis sumber masukan
  acceptedUrls: string[]; // tautan yang diterima
  rejectedUrls: string[]; // tautan yang ditolak
  jobs: ParsedOffPortalJob[]; // lowongan yang berhasil diurai
  /** Tautan postingan media sosial yang ditemukan. Hanya sumber, bukan tautan lamaran. */
  socialPosts?: OffPortalSocialPost[];
  /** true bila hanya ada tautan postingan sosial tanpa caption: pengguna harus menempel caption. */
  needsCaption?: boolean;
  ocr?: { // hasil pembacaan gambar (OCR), bila ada
    ran: boolean; // apakah OCR dijalankan
    status: "ok" | "empty" | "unavailable" | "failed" | "skipped"; // status OCR
    textLength: number; // panjang teks hasil OCR
    truncated: boolean; // apakah teks dipotong
  };
  qr?: { // hasil pembacaan kode QR, bila ada
    decodedUrls: string[]; // tautan hasil dekode QR
    method: "png_native" | "chromium_canvas" | "none"; // cara dekode yang dipakai
  };
  warnings?: string[]; // peringatan tambahan, bila ada
}

/*
 * SavedOffPortalJobRow : satu baris lowongan yang sudah disimpan server (tabel jobs). `visibility: "private"` =
 * hanya terlihat oleh pemiliknya (`created_by`). `alreadySaved` = true bila lowongan itu ternyata sudah pernah disimpan
 * (duplikat). Diubah menjadi bentuk kartu oleh savedRowToJobData di bawah.
 */
export interface SavedOffPortalJobRow {
  id: string; // id baris
  title: string; // judul posisi
  company: string; // nama perusahaan
  location: string; // lokasi kerja
  type: string; // jenis pekerjaan
  workplace_type: string | null; // tempat kerja (remote, hybrid, onsite)
  description: string; // deskripsi lowongan
  platform_source: string; // sumber platform
  external_url: string | null; // tautan lowongan
  status: string; // status baris
  posted_at: string | null; // tanggal tayang
  created_by: string; // id pemilik baris
  visibility: "private"; // selalu private: hanya terlihat pemilik
  source_type: OffPortalSourceType; // jenis sumber masukan
  source_group_id: string; // id kelompok sumber
  publication_fingerprint: string; // sidik jari lowongan
  alreadySaved?: boolean; // sudah tersimpan sebelumnya
}

/*
 * SaveOffPortalResponse : jawaban POST /api/jobs/off-portal/save. `saved` = berhasil atau tidak; `migrationRequired` =
 * dugaan dari nama field: true bila skema database belum siap (komentar di automationApi.ts menyebut penyimpanan ini
 * "aman terhadap status migrasi DB"), dan `message` menjelaskannya; `insertedCount` / `duplicateCount` = dugaan dari
 * nama: jumlah baris baru dan jumlah yang sudah ada; `jobs` = baris yang dikembalikan.
 */
export interface SaveOffPortalResponse {
  saved: boolean; // berhasil disimpan atau tidak
  migrationRequired: boolean; // skema database belum siap
  code?: string; // kode galat dari server
  message: string; // pesan untuk pengguna
  insertedCount: number; // jumlah baris baru
  duplicateCount: number; // jumlah baris duplikat
  jobs: SavedOffPortalJobRow[]; // baris yang dikembalikan
}

// POSTER_MAX_BYTES: batas ukuran poster = 5 x 1024 x 1024 = 5.242.880 byte (5 MiB). Dipakai validatePosterUpload.
// Kalau diubah: pesan galat di validatePosterUpload masih menyebut "5 MB", jadi teksnya ikut disesuaikan.
export const POSTER_MAX_BYTES = 5 * 1024 * 1024;
// ACCEPTED_POSTER_MIME_TYPES: himpunan (Set) tiga tipe gambar yang diterima. Dalam pencarian di kode frontend dan tes
// tidak ditemukan yang membacanya; pemeriksaan sebenarnya dilakukan lewat detectPosterMagicBytes.
export const ACCEPTED_POSTER_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/*
 * detectPosterMagicBytes
 * Tujuan: mengenali format gambar dari beberapa byte pertama berkas ("magic bytes" atau tanda tangan berkas).
 * Parameter: bytes = byte awal berkas (Uint8Array = array byte 0..255). Pemanggil cukup membaca 12 byte pertama.
 * Nilai kembali: "image/png", "image/jpeg", "image/webp", atau null bila tidak dikenali atau terlalu pendek.
 * Langkah:
 *   1. Kurang dari 12 byte (atau bytes kosong) -> null.
 *   2. PNG: 8 byte tetap 89 50 4E 47 0D 0A 1A 0A (50 4E 47 = huruf "PNG").
 *   3. JPEG: 3 byte FF D8 FF (penanda awal citra JPEG).
 *   4. WebP: berkas berformat RIFF. Byte 0-3 = huruf "RIFF" (52 49 46 46), byte 4-7 = ukuran berkas (sengaja diabaikan),
 *      byte 8-11 = huruf "WEBP" (57 45 42 50).
 * Catatan: angka berawalan 0x adalah bilangan heksadesimal (0x89 = 137). `===` membandingkan nilai byte.
 * Kasus tepi: karena syarat panjang 12 byte berlaku untuk semua format, berkas JPEG yang lebih pendek dari 12 byte
 *   ditolak (gambar JPEG yang sah praktis jauh lebih panjang).
 * Efek samping: tidak ada.
 * Kalau diubah: salah satu angka heksadesimal keliru membuat format itu ditolak walau berkasnya sah.
 */
/** Deteksi jenis gambar poster dari magic bytes awal berkas (PNG, JPEG, WebP). */
export function detectPosterMagicBytes(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (!bytes || bytes.length < 12) return null; // terlalu sedikit byte: tidak dikenali
  if ( // cek tanda tangan PNG: delapan byte pertama
    bytes[0] === 0x89 && // byte 0x89
    bytes[1] === 0x50 && // huruf P
    bytes[2] === 0x4e && // huruf N
    bytes[3] === 0x47 && // huruf G
    bytes[4] === 0x0d && // karakter CR
    bytes[5] === 0x0a && // karakter LF
    bytes[6] === 0x1a && // karakter Ctrl-Z
    bytes[7] === 0x0a // karakter LF
  ) {
    return "image/png"; // PNG
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) { // JPEG: tiga byte pertama FF D8 FF
    return "image/jpeg"; // JPEG
  }
  if ( // cek WebP: kata RIFF di awal dan kata WEBP di byte 8 sampai 11
    bytes[0] === 0x52 && // huruf R
    bytes[1] === 0x49 && // huruf I
    bytes[2] === 0x46 && // huruf F
    bytes[3] === 0x46 && // huruf F
    bytes[8] === 0x57 && // huruf W
    bytes[9] === 0x45 && // huruf E
    bytes[10] === 0x42 && // huruf B
    bytes[11] === 0x50 // huruf P
  ) {
    return "image/webp"; // WebP
  }
  return null; // tidak dikenali
}

/*
 * validatePosterUpload
 * Tujuan: memeriksa berkas poster SEBELUM diunggah, supaya pengguna langsung mendapat pesan yang jelas.
 * Parameter: input.size = ukuran berkas dalam byte; input.headBytes = byte awal berkas (modal membaca 12 byte pertama
 *   dengan file.slice(0, 12).arrayBuffer(), bukan seluruh berkas).
 * Nilai kembali: objek berbentuk salah satu dari dua kemungkinan (discriminated union, dibedakan oleh `ok`):
 *   { ok: true, mimeType } bila lolos; { ok: false, error } dengan pesan Indonesia bila ditolak. Pemanggil cukup
 *   memeriksa `check.ok`; TypeScript lalu tahu field mana yang ada.
 * Langkah: (1) ukuran bukan angka hingga atau <= 0 -> "Berkas gambar kosong"; (2) lebih dari POSTER_MAX_BYTES ->
 *   "melebihi 5 MB"; (3) format dicek lewat detectPosterMagicBytes, tidak dikenali -> "Format berkas tidak dikenali";
 *   (4) lolos.
 * Efek samping: tidak ada. Dipakai OffPortalImportModal.handleFileChange.
 * Kalau diubah: urutan pemeriksaan menentukan pesan yang muncul bila berkas melanggar lebih dari satu aturan.
 */
export function validatePosterUpload(input: {
  size: number; // ukuran berkas dalam byte
  headBytes: Uint8Array; // byte awal berkas
}): { ok: true; mimeType: "image/png" | "image/jpeg" | "image/webp" } | { ok: false; error: string } { // hasil: lolos dengan jenis MIME, atau ditolak dengan pesan
  if (!Number.isFinite(input.size) || input.size <= 0) { // ukuran bukan angka atau tidak positif
    return { ok: false, error: "Berkas gambar kosong. Pilih gambar poster PNG, JPG, atau WebP." }; // tolak: berkas kosong
  }
  if (input.size > POSTER_MAX_BYTES) { // lebih besar dari batas ukuran
    return { ok: false, error: "Ukuran gambar poster melebihi 5 MB. Kompres gambar lalu unggah lagi." }; // tolak: terlalu besar
  }
  const mime = detectPosterMagicBytes(input.headBytes); // cek format dari byte awal
  if (!mime) { // format tidak dikenali
    return { ok: false, error: "Format berkas tidak dikenali sebagai gambar PNG, JPG, atau WebP yang sah." }; // tolak: format tidak sah
  }
  return { ok: true, mimeType: mime }; // lolos
}

/**
 * Lencana kanal lamaran untuk kartu pratinjau: `label` = teks pendek, `tone` = kelompok warna (ats, email, extension,
 * manual), `detail` = kalimat penjelasan. Dihasilkan describeOffPortalChannel.
 */
export interface OffPortalChannelBadge {
  label: string; // teks pendek lencana
  tone: "ats" | "email" | "extension" | "manual"; // kelompok warna
  detail: string; // kalimat penjelasan
}

// SOCIAL_HOSTS: daftar platform media sosial. Tiap entri punya `domains` (semua domain yang dianggap platform itu,
// termasuk domain pendek seperti fb.me, instagr.am) dan `label` untuk ditampilkan. LinkedIn tidak ada di daftar ini:
// ditangani terpisah di detectSocialPostUrl karena hanya path tertentu yang dianggap postingan.
// `Array<{ domains: string[]; label: string }>` = array berisi objek dengan dua field itu.
/** Sama dengan `SOCIAL_POST_PLATFORM_LABELS` di backend (services/apply-channel.ts). */
const SOCIAL_HOSTS: Array<{ domains: string[]; label: string }> = [
  { domains: ["instagram.com", "instagr.am"], label: "Instagram" }, // Instagram dan domain pendeknya
  { domains: ["x.com", "twitter.com"], label: "X (Twitter)" }, // X (Twitter)
  { domains: ["facebook.com", "fb.com", "fb.me", "fb.watch"], label: "Facebook" }, // Facebook dan domain pendeknya
  { domains: ["threads.net", "threads.com"], label: "Threads" }, // Threads
  { domains: ["tiktok.com"], label: "TikTok" }, // TikTok
];

/*
 * hostOf : mengambil nama host (domain) dari teks tautan, dalam huruf kecil dan tanpa awalan "www.".
 * Parameter: raw = teks tautan (boleh tanpa skema, mis. "instagram.com/p/abc"), null, atau undefined.
 * Nilai kembali: host seperti "instagram.com", atau "" bila tidak ada, tidak valid, atau bukan http/https.
 * Langkah:
 *   1. Bukan string atau kosong sesudah trim -> "".
 *   2. Tentukan teks yang diparse: bila teks sudah diawali skema, pakai apa adanya; bila tidak, tambahkan "https://".
 *      Regex /^[a-z][a-z0-9+.-]*:/i dibaca: ^ awal teks; [a-z] satu huruf; [a-z0-9+.-]* nol atau lebih huruf, angka, "+",
 *      "." atau "-"; ":" tanda titik dua. Contoh yang cocok: "https:", "mailto:", "javascript:". Flag i = abaikan
 *      huruf besar/kecil.
 *   3. `new URL(...)` (kelas bawaan browser dan Node) mem-parse tautan; bila tidak valid ia melempar galat, yang
 *      ditangkap try/catch -> "".
 *   4. Protokol selain http: dan https: (mis. javascript:, ftp:, mailto:) -> "".
 *   5. hostname dijadikan huruf kecil dan awalan "www." dibuang (regex /^www\./ = "www." di awal teks; titik di-escape
 *      dengan backslash karena titik biasa berarti "karakter apa saja").
 * Kasus tepi: teks berbentuk host:port tanpa skema (mis. "contoh.com:8080/x") cocok dengan regex skema, jadi diparse
 *   sebagai skema aneh dan menghasilkan "" (dari pembacaan kode; belum diuji).
 * Efek samping: tidak ada.
 */
function hostOf(raw: string | null | undefined): string {
  const text = typeof raw === "string" ? raw.trim() : ""; // teks tautan tanpa spasi tepi
  if (!text) return ""; // kosong: tanpa host
  try { // coba baca tautan
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return ""; // hanya http dan https
    return u.hostname.toLowerCase().replace(/^www\./, ""); // host huruf kecil tanpa www
  } catch { // tautan tidak sah
    return ""; // tanpa host
  }
}

/*
 * hostMatches : apakah host sama dengan salah satu domain, atau subdomain-nya.
 * `domains.some(fn)` = true bila fn benar untuk minimal satu elemen. `host === d` = persis sama; `host.endsWith(".d")` =
 * subdomain (mis. "m.facebook.com" untuk "facebook.com"). Syarat titik di depan penting: "notfacebook.com" TIDAK cocok.
 * Kalau diubah: bila ".${d}" diganti `${d}`, host seperti "notfacebook.com" ikut dianggap Facebook.
 */
function hostMatches(host: string, domains: string[]): boolean {
  return domains.some((d) => host === d || host.endsWith(`.${d}`)); // cocok persis atau subdomain dari domain
}

/*
 * detectSocialPostUrl
 * Tujuan: mengenali tautan media sosial (bukan tautan lamaran) supaya pengguna diminta menempel caption.
 * Parameter: raw = teks tautan. Nilai kembali: { label } nama platform (mis. "Instagram"), atau null.
 * Langkah:
 *   1. Ambil host lewat hostOf; kosong -> null.
 *   2. Loop SOCIAL_HOSTS (if satu baris tanpa kurung kurawal): bila host cocok dengan salah satu platform, kembalikan labelnya.
 *   3. LinkedIn diperlakukan lebih hati-hati: hanya path postingan yang dianggap media sosial. URL di-parse lagi, lalu path
 *      dicek regex /^\/(?:posts|feed\/update|pulse|embed\/feed)(?:\/|$)/i. Dibaca: ^ awal path; "\/" garis miring literal;
 *      (?:...) grup tanpa penangkapan berisi pilihan "posts", "feed/update", "pulse", atau "embed/feed"; lalu (?:\/|$) =
 *      setelahnya harus "/" atau akhir teks, jadi "/posts/abc" cocok tetapi "/postsfoo" tidak.
 *   4. Selain itu null (termasuk tautan LinkedIn lain seperti halaman lowongan; itu ditangani isLinkedInLink).
 * Efek samping: tidak ada.
 * Kalau diubah: menambah platform = tambah entri di SOCIAL_HOSTS. Menghapus `(?:\/|$)` membuat "/postsfoo" ikut cocok.
 */
/**
 * Nama platform bila tautan adalah postingan atau profil media sosial (Instagram, X/Twitter, Facebook, Threads,
 * TikTok, postingan LinkedIn). Server tidak bisa membaca isinya karena butuh login, dan tautan ini bukan tautan lamaran.
 */
export function detectSocialPostUrl(raw: string | null | undefined): { label: string } | null {
  const host = hostOf(raw); // host dari tautan
  if (!host) return null; // tanpa host: bukan media sosial
  for (const entry of SOCIAL_HOSTS) if (hostMatches(host, entry.domains)) return { label: entry.label }; // cek platform di daftar media sosial
  if (hostMatches(host, ["linkedin.com"])) { // LinkedIn: hanya path postingan yang dihitung
    try { // coba baca path
      // String(raw) memastikan teks (raw tidak null di titik ini karena hostOf sudah menghasilkan host).
      const text = String(raw).trim();
      const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
      if (/^\/(?:posts|feed\/update|pulse|embed\/feed)(?:\/|$)/i.test(u.pathname)) return { label: "LinkedIn" }; // path postingan, artikel, atau embed: LinkedIn
    } catch { // tautan tidak sah
      return null; // bukan media sosial
    }
  }
  return null; // bukan media sosial
}

/*
 * isLinkedInLink : true bila tautan berada di domain linkedin.com (termasuk subdomain). Dipakai describeOffPortalChannel
 * untuk memaksa label "LinkedIn · Lamar Manual". Hanya dipakai di dalam file ini.
 */
export function isLinkedInLink(raw: string | null | undefined): boolean {
  return hostMatches(hostOf(raw), ["linkedin.com"]); // tautan milik LinkedIn
}

// OFF_PORTAL_SOCIAL_CAPTION_HINT : bukan teks tetap, tetapi fungsi panah `(label) => teks` yang menyisipkan nama platform
// ke kalimat petunjuk. Contoh: OFF_PORTAL_SOCIAL_CAPTION_HINT("Instagram") -> "Tautan Instagram tidak bisa dibaca otomatis ...".
// Dipanggil OffPortalImportModal saat tautan yang ditempel adalah media sosial. Template literal memakai tanda kutip balik.
export const OFF_PORTAL_SOCIAL_CAPTION_HINT = (label: string) =>
  `Tautan ${label} tidak bisa dibaca otomatis karena ${label} meminta login. Buka postingannya, salin caption lengkapnya, lalu tempel di kolom caption di bawah. Tautan postingan hanya jadi sumber, bukan tautan lamaran.`; // isi kalimat petunjuk: salin caption lalu tempel

// UNREAD_FIELD_LABELS : kamus nama bidang (bahasa kode) -> kata Indonesia untuk kalimat. `Record<OffPortalUnreadField,
// string>` memaksa ketiga kunci ada (title, company, location).
const UNREAD_FIELD_LABELS: Record<OffPortalUnreadField, string> = {
  title: "posisi", // bidang judul
  company: "perusahaan", // bidang perusahaan
  location: "lokasi", // bidang lokasi
};

/*
 * describeUnreadFields
 * Tujuan: menyusun kalimat peringatan "bidang X belum terbaca dan memakai nilai bawaan" untuk satu kandidat.
 * Parameter: fields = daftar bidang yang tidak terbaca (`readonly` = tidak diubah oleh fungsi), boleh undefined.
 * Nilai kembali: kalimat, atau "" bila semua terbaca (pemanggil tidak menampilkan apa pun).
 * Langkah: (1) `(fields ?? [])` = bila undefined pakai array kosong; map ke kata Indonesia; filter(Boolean) membuang
 *   nilai kosong; (2) kosong -> ""; (3) gabungkan: bila lebih dari satu, `a, b dan c` (semua kecuali terakhir dipisah koma,
 *   yang terakhir didahului "dan", tanpa koma sebelum "dan"); bila satu, kata itu sendiri; (4) sisipkan ke kalimat petunjuk
 *   agar pengguna menambah baris "Posisi: ...", "Perusahaan: ..." atau "Lokasi: ...".
 * Contoh: ["title","company"] -> "Belum terbaca dari teks: posisi dan perusahaan. ...".
 * Efek samping: tidak ada. Dipakai OffPortalImportModal.
 */
/** Kalimat untuk bidang yang memakai nilai bawaan karena tidak terbaca dari teks. Kosong bila semuanya terbaca. */
export function describeUnreadFields(fields: readonly OffPortalUnreadField[] | undefined): string {
  const list = (fields ?? []).map((f) => UNREAD_FIELD_LABELS[f]).filter(Boolean); // ubah kode bidang menjadi kata Indonesia, buang yang kosong
  if (list.length === 0) return ""; // tidak ada bidang yang gagal: kalimat kosong
  const joined = list.length > 1 ? `${list.slice(0, -1).join(", ")} dan ${list[list.length - 1]}` : list[0]; // gabung dengan koma dan kata "dan"
  return `Belum terbaca dari teks: ${joined}. Isinya memakai nilai bawaan. Periksa captionnya, atau tambahkan baris seperti "Posisi: ...", "Perusahaan: ...", dan "Lokasi: ..." lalu analisis lagi.`; // kalimat peringatan lengkap
}

/*
 * describeOffPortalChannel
 * Tujuan: memilih label kanal lamaran (siapa yang akan mengirim lamaran dan bagaimana) untuk kartu pratinjau.
 * Parameter: job = kandidat lowongan, tetapi cukup lima field saja (`Pick<ParsedOffPortalJob, ...>` = ambil sebagian
 *   field dari tipe; tes bisa mengoper objek kecil).
 * Nilai kembali: OffPortalChannelBadge { label, tone, detail }.
 * Langkah (urutan = prioritas; yang PERTAMA cocok langsung dikembalikan):
 *   1. applyUrl di linkedin.com -> "LinkedIn · Lamar Manual" (Applify tidak mengisi atau mengirim lamaran di LinkedIn).
 *   2. formProvider google_forms -> bila agen server mendukung: "Google Form · Agen"; bila tidak, "Google Form · Ekstensi"
 *      (jika ekstensi mendukung) atau "Google Form" manual.
 *   3. formProvider typeform / tally / airtable -> "Formulir Online" (manual: draf disiapkan di Applify, formulir diisi sendiri).
 *   4. public_ats dengan extensionFirst -> label ekstensi (ATS rawan CAPTCHA langsung ke Ekstensi Browser).
 *   5. public_ats biasa -> "Formulir ATS · Agen".
 *   6. Ada email HR atau kanal email_direct -> "Email HR (Gmail)".
 *   7. Ada tautan WhatsApp atau platform whatsapp -> "WhatsApp Manual".
 *   8. Ekstensi mendukung -> "Situs Web · Ekstensi".
 *   9. Selain itu "Situs Web · Manual" (ada applyUrl) atau "Manual" (tidak ada tujuan sama sekali).
 * `tone` memberi petunjuk warna lencana di UI (ats, email, extension, manual).
 * Efek samping: tidak ada (fungsi murni). Dipakai OffPortalImportModal untuk tiap kandidat.
 * Kalau diubah: urutan cabang mengubah hasil. Mis. memindahkan cabang public_ats (langkah 5) ke atas cabang
 *   extensionFirst (langkah 4) membuat label ekstensi tidak pernah tampil.
 */
/** Label kanal yang mudah dipahami pelamar pada kartu pratinjau off-portal. */
export function describeOffPortalChannel(job: Pick<ParsedOffPortalJob, "formProvider" | "applyEmail" | "whatsappUrl" | "applyUrl" | "channel">): OffPortalChannelBadge {
  // Cabang 1: LinkedIn selalu manual, apa pun klasifikasi kanal dari server.
  if (isLinkedInLink(job.applyUrl)) {
    return { // lencana LinkedIn
      label: "LinkedIn · Lamar Manual", // label lencana
      tone: "manual", // kelompok warna manual
      detail: "Lowongan LinkedIn wajib dilamar manual di LinkedIn. Applify tidak mengisi atau mengirim lamaran di sana.", // penjelasan: wajib dilamar manual
    };
  }
  // Cabang 2: Google Form punya tiga kemungkinan, tergantung dukungan agen dan ekstensi.
  if (job.formProvider === "google_forms") {
    if (job.channel.autoWorkerSupported) { // agen server mendukung:
      return { // lencana Google Form untuk agen
        label: "Google Form · Agen", // label lencana
        tone: "ats", // kelompok warna ATS
        detail: "Formulir Google Form publik; diisi agen server setelah disetujui dan beralih ke Ekstensi Browser bila perlu login, unggah berkas, atau jawaban tambahan.", // penjelasan: diisi agen server
      };
    }
    return { // lencana Google Form lain
      label: job.channel.extensionSupported ? "Google Form · Ekstensi" : "Google Form", // label menurut dukungan Ekstensi
      tone: job.channel.extensionSupported ? "extension" : "manual", // warna menurut dukungan Ekstensi
      detail: job.channel.extensionSupported // penjelasan menurut dukungan Ekstensi
        ? "Formulir Google Form terdeteksi; dapat dibantu pengisian lewat Ekstensi Browser setelah disetujui." // ada dukungan Ekstensi
        : "Formulir Google Form terdeteksi; kamu bisa menyiapkan draf jawaban & surat lalu membukanya langsung.", // tanpa dukungan Ekstensi
    };
  }
  // Cabang 3: formulir eksternal lain tidak diisi otomatis; hanya disiapkan drafnya.
  if (job.formProvider === "typeform" || job.formProvider === "tally" || job.formProvider === "airtable") {
    return { // lencana formulir online
      label: "Formulir Online", // label lencana
      tone: "manual", // kelompok warna manual
      detail: "Tautan formulir pendaftaran eksternal terdeteksi; siapkan draf di Applify lalu isi di situs formulir.", // penjelasan: isi sendiri di situs formulir
    };
  }
  // Cabang 4: ATS rawan CAPTCHA (Ashby, Lever, SmartRecruiters menurut komentar tipe) langsung ke Ekstensi Browser.
  // Harus berada SEBELUM cabang public_ats biasa di bawahnya, kalau tidak, cabang ini tidak pernah tercapai.
  // (Penanda STATUS di dalam blok ini dibiarkan tepat di atas `return` yang ditandainya.)
  if (job.channel.channel === "public_ats" && job.channel.extensionFirst) {
    // STATUS REQ-061: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/extensionFirstAts.test.ts) | E2E BELUM
    return {
      label: EXTENSION_FIRST_BADGE_LABEL, // label lencana Ekstensi lebih dulu
      tone: "extension", // kelompok warna Ekstensi
      detail: "Situs lowongan ini sering menampilkan CAPTCHA ke agen server, jadi lamarannya langsung dikerjakan Ekstensi Browser Applify di laptopmu setelah kamu menyetujui draf.", // penjelasan: situs rawan CAPTCHA, dikerjakan Ekstensi
    };
  }
  // Cabang 5: ATS publik biasa: agen server yang mengisi setelah draf disetujui.
  if (job.channel.channel === "public_ats") {
    return { // lencana ATS untuk agen
      label: "Formulir ATS · Agen", // label lencana
      tone: "ats", // kelompok warna ATS
      detail: "Situs karier perusahaan yang didukung pengisian agen setelah kamu menyetujui draf.", // penjelasan: diisi agen setelah draf disetujui
    };
  }
  // Cabang 6: email HR. Detailnya berbeda bila alamatnya sudah terbaca (ternary `a ? x : y` di bawah).
  if (job.applyEmail || job.channel.channel === "email_direct") {
    return { // lencana email HR
      label: "Email HR (Gmail)", // label lencana
      tone: "email", // kelompok warna email
      detail: job.applyEmail // penjelasan menurut ada tidaknya alamat email
        ? `Alamat email HR (${job.applyEmail}) terdeteksi; dapat dikirim lewat Gmail setelah disetujui.` // ada alamat email
        : "Lamaran dikirim lewat Gmail setelah persetujuan.", // tanpa alamat email
    };
  }
  // Cabang 7: WhatsApp tidak dikirim otomatis; pengguna mengirim sendiri.
  if (job.whatsappUrl || job.channel.platform === "whatsapp") {
    return { // lencana WhatsApp
      label: "WhatsApp Manual", // label lencana
      tone: "manual", // kelompok warna manual
      detail: "Tautan WhatsApp terdeteksi; siapkan draf pesan di Applify lalu kirim manual langsung lewat WhatsApp.", // penjelasan: kirim manual lewat WhatsApp
    };
  }
  // Cabang 8: situs karier lain yang didukung Ekstensi Browser (Chrome atau Edge di laptop).
  if (job.channel.extensionSupported) {
    return { // lencana situs web dengan Ekstensi
      label: "Situs Web · Ekstensi", // label lencana
      tone: "extension", // kelompok warna Ekstensi
      detail: "Situs karier ini didukung Ekstensi Browser khusus laptop (Chrome atau Edge).", // penjelasan: Ekstensi khusus laptop
    };
  }
  // Cabang 9 (cadangan): tidak ada kanal otomatis yang cocok.
  return {
    label: job.applyUrl ? "Situs Web · Manual" : "Manual", // label menurut ada tidaknya tautan
    tone: "manual", // kelompok warna manual
    detail: job.applyUrl // penjelasan menurut ada tidaknya tautan
      ? "Situs karier eksternal; siapkan draf lamaran lalu kirim manual di situs perusahaannya." // ada tautan: kirim manual di situs perusahaan
      : "Belum ada tautan atau email lamaran terdeteksi; lengkapi teks atau tautan sebelum melamar.", // tanpa tautan: lengkapi dulu
  };
}

/*
 * savedRowToJobData
 * Tujuan: baris lowongan yang baru disimpan server hanya punya sebagian kolom; kartu lowongan (JobCard) dan AIApplyModal
 *   mengharapkan objek JobData yang lengkap. Fungsi ini membuat objek itu dengan nilai bawaan netral untuk kolom yang
 *   tidak ada (skor 0, daftar kosong, gaji IDR per bulan).
 * Parameter: row = SavedOffPortalJobRow. Nilai kembali: objek bentuk JobData (tipe dikembalikan oleh inferensi TypeScript,
 *   tidak ditulis eksplisit; kecocokannya diperiksa di tempat pemakaian, yaitu parameter onApplySavedJob).
 * Catatan sintaks:
 *   - `a || b` memakai b bila a "falsy" (kosong, 0, null); `a ?? b` memakai b hanya bila a null atau undefined.
 *     Di sini `||` dipakai untuk teks yang mungkin kosong (type, platform_source, status), `??` untuk nilai yang boleh
 *     berupa string kosong tetapi tidak boleh null (workplace_type, external_url, posted_at).
 *   - `[] as string[]` = array kosong dengan tipe elemen ditegaskan (tanpa itu TypeScript menebak never[]).
 *   - external_url null diubah menjadi undefined (`?? undefined`) karena tipe JobData memakai field opsional, bukan null.
 * Efek samping: tidak ada. posted_at tanpa nilai memakai waktu sekarang (new Date().toISOString()), jadi hasilnya
 *   bisa berbeda tiap panggilan untuk baris tanpa posted_at.
 * Kalau diubah: bila field yang diharapkan JobCard dihapus dari objek ini, kartu bisa error atau kosong saat dirender.
 */
/** Ubah baris lowongan privat hasil simpan server menjadi bentuk yang diterima JobCard & AIApplyModal. */
export function savedRowToJobData(row: SavedOffPortalJobRow) {
  return { // objek JobData lengkap
    id: row.id, // id baris
    title: row.title, // judul posisi
    company: row.company, // nama perusahaan
    location: row.location, // lokasi kerja
    type: row.type || "full-time", // jenis pekerjaan, bawaan full-time
    workplace_type: row.workplace_type ?? "", // tempat kerja, bawaan teks kosong
    salary_currency: "IDR", // mata uang gaji bawaan
    salary_period: "month", // periode gaji bawaan
    description: row.description, // deskripsi lowongan
    requirements: [] as string[], // syarat kosong
    responsibilities: [] as string[], // tanggung jawab kosong
    benefits: [] as string[], // tunjangan kosong
    platform_source: row.platform_source || row.source_type, // sumber platform, bawaan jenis sumber
    external_url: row.external_url ?? undefined, // tautan lowongan, null menjadi undefined
    match_score: 0, // skor kecocokan bawaan 0
    acceptance_potential: 0, // potensi diterima bawaan 0
    company_culture_score: 0, // skor budaya perusahaan bawaan 0
    growth_potential: 0, // potensi berkembang bawaan 0
    ai_strategy: "", // strategi AI kosong
    ai_actions: [] as Array<{ // daftar langkah AI kosong dengan bentuk tetap
      step: number; // nomor langkah
      title: string; // judul langkah
      description: string; // deskripsi langkah
      status: "pending" | "in-progress" | "done"; // status langkah
      estimated_time: string; // perkiraan waktu
    }>,
    skill_gaps: [] as Array<{ skill: string; required_level: number; user_level: number; gap: number }>, // kesenjangan skill kosong
    skill_matches: [] as Array<{ skill: string; level: number; matched: boolean }>, // kecocokan skill kosong
    salary_benchmark: { market_average: 0, market_high: 0, market_low: 0, percentile: 0 }, // tolok ukur gaji nol
    status: row.status || "active", // status baris, bawaan active
    posted_at: row.posted_at ?? new Date().toISOString(), // tanggal tayang, bawaan waktu sekarang
    visibility: row.visibility, // visibilitas baris
  };
}

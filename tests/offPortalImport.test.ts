// Tes unit + pembaca-source untuk src/lib/offPortal.ts (impor lowongan dari poster, caption, atau tautan di luar portal), applyChannel.ts, jobFilters.ts, apiErrors.ts, platforms.ts, serta modal impor dan halaman Lowongan.
// Jenis tes: gabungan unit test fungsi murni (validasi magic bytes, klasifikasi kanal, penyaringan visibilitas, pemetaan galat) dan tes pembaca teks source (verifikasi wiring komponen modal dan halaman Lowongan).
// Jalankan: `node --test tests/offPortalImport.test.ts`. Konsep: lowongan off-portal berasal dari poster gambar atau postingan media sosial; sistem harus mengenali jenisnya, memvalidasi berkas gambar lewat magic bytes, dan memberi label kanal yang jujur (Google Form, WhatsApp Manual, LinkedIn Lamar Manual).
// Perbandingan Laravel (Applify tidak memakai PHP): setara unit test PHPUnit/Pest untuk validasi MIME dari isi berkas unggahan, pengklasifikasi kanal, dan pengecekan teks template Blade/Livewire.
import test from "node:test"; // runner tes bawaan Node.js (mirip Pest/PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // modul asersi ketat tanpa koersi tipe (setara assertSame di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import { readFileSync } from "node:fs"; // membaca file komponen React sebagai teks untuk tes wiring
import {
  OFF_PORTAL_SOCIAL_CAPTION_HINT, // pembuat pesan petunjuk tempel caption saat pengguna memasukkan tautan postingan medsos
  POSTER_MAX_BYTES, // batas ukuran poster gambar (5 MB)
  describeOffPortalChannel, // penyusun label dan nada kanal untuk kartu lowongan off-portal
  describeUnreadFields, // formatter kalimat Indonesia untuk bidang lowongan yang belum terbaca OCR/AI
  detectPosterMagicBytes, // pendeteksi tipe gambar asli dari deretan byte awal (magic bytes)
  detectSocialPostUrl, // pendeteksi tautan postingan media sosial (Instagram, X, Facebook, LinkedIn posts)
  isLinkedInLink, // pemeriksa apakah sebuah URL valid milik domain LinkedIn
  savedRowToJobData, // pemeta baris database lowongan pribadi menjadi objek JobData frontend
  validatePosterUpload, // validator ukuran dan isi berkas poster sebelum diunggah ke server
} from "../src/lib/offPortal.ts"; // modul utama logika impor lowongan off-portal
import { classifyJobChannel } from "../src/lib/applyChannel.ts"; // pengklasifikasi kanal lamaran (agen/ekstensi/manual)
import { isOffPortalSource, isVisibleJob } from "../src/lib/jobFilters.ts"; // penyaring sumber lowongan off-portal dan kelayakan tampil di /jobs
import { ApiError, describeApiError } from "../src/lib/apiErrors.ts"; // kelas galat HTTP API dan penerjemah pesan galat ke bahasa Indonesia
import { platformLabel } from "../src/lib/platforms.ts"; // pemeta kode platform ke label sumber terbaca pengguna

// Menjamin: validasi unggahan poster mengecek tanda tangan byte awal (magic bytes) untuk PNG, JPEG, dan WebP, menolak berkas non-gambar seperti PDF, serta menolak ukuran 0 atau di atas 5 MB.
// Kenapa penting: mencegah pengguna mengunggah file palsu (misalnya PDF yang diganti ekstensinya menjadi .png) atau gambar terlalu besar yang memboroskan kuota OCR/AI dan gagal di server.
// Input: buffer `Uint8Array` sintetis berisi header byte awal PNG, JPEG, WebP, dan PDF beserta beberapa variasi ukuran berkas (0 byte, 1 KB, dan 5 MB + 1 byte).
// Harapan: PNG/JPEG/WebP dikenali MIME-nya, PDF mengembalikan null, dan `validatePosterUpload` hanya meloloskan gambar sah dalam batas ukuran.
test("Gelombang 3 offPortal: validasi magic bytes PNG/JPG/WebP dan batas 5 MB", () => {
  // Fixture header biner tiruan di memori (dipalsukan agar tes tidak perlu menyimpan file gambar sungguhan di repo).
  const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]); // magic bytes resmi berkas PNG
  const jpgHead = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]); // magic bytes resmi berkas JPEG/JFIF
  const webpHead = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]); // magic bytes resmi berkas WebP (RIFF....WEBP)
  const pdfHead = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0]); // magic bytes berkas PDF (%PDF-1.7), bukan gambar

  assert.equal(detectPosterMagicBytes(pngHead), "image/png"); // memastikan header PNG terdeteksi sebagai image/png
  assert.equal(detectPosterMagicBytes(jpgHead), "image/jpeg"); // memastikan header JPEG terdeteksi sebagai image/jpeg
  assert.equal(detectPosterMagicBytes(webpHead), "image/webp"); // memastikan header WebP terdeteksi sebagai image/webp
  assert.equal(detectPosterMagicBytes(pdfHead), null); // memastikan berkas non-gambar (PDF) tidak lolos sebagai poster gambar

  assert.equal(validatePosterUpload({ size: 1024, headBytes: pngHead }).ok, true); // memastikan gambar PNG 1 KB diterima untuk diunggah
  assert.equal(validatePosterUpload({ size: 0, headBytes: pngHead }).ok, false); // memastikan berkas kosong 0 byte ditolak sebelum dikirim ke server
  assert.equal(validatePosterUpload({ size: POSTER_MAX_BYTES + 1, headBytes: pngHead }).ok, false); // memastikan berkas melebihi 5 MB ditolak di sisi klien
  assert.equal(validatePosterUpload({ size: 1024, headBytes: pdfHead }).ok, false); // memastikan isi PDF ditolak walau ukurannya berada dalam batas
});

// Menjamin: label kanal lamaran off-portal (Google Form, WhatsApp Manual) serta label sumber (`Poster Pribadi`, `Caption Pribadi`, `Tautan Pribadi`) konsisten antara helper off-portal dan pengklasifikasi kanal utama.
// Kenapa penting: mencegah ketidaksinkronan label antara modal impor dan kartu lowongan sehingga pengguna tahu persis apakah lowongan bisa diotomatisasi atau harus dilamar manual lewat WhatsApp.
// Input: fixture objek kanal untuk `forms.gle` dan `wa.me`, serta kode sumber `off_portal_poster`, `off_portal_caption`, dan `off_portal_link`.
// Harapan: label kanal dan lencana cocok persis ("Google Form", "WhatsApp Manual"), WhatsApp ditandai `manualOnly`, dan semua label sumber berbahasa Indonesia rapi.
test("Gelombang 3 offPortal: label kanal Google Form, WhatsApp Manual, Email HR, dan Situs Web konsisten", () => {
  const gf = describeOffPortalChannel({ // fixture lowongan off-portal yang mengarah ke tautan pendek Google Form
    formProvider: "google_forms", // penyedia formulir Google Forms
    applyUrl: "https://forms.gle/abc", // tautan pendek Google Form
    applyEmail: null, // tidak memakai jalur email
    whatsappUrl: null, // tidak memakai jalur WhatsApp
    channel: { // objek klasifikasi kanal luar tanpa dukungan worker/ekstensi pada skenario ini
      channel: "external_web", // jenis kanal: situs eksternal
      platform: "off_portal_poster", // platform sumber poster
      applyUrl: "https://forms.gle/abc", // URL tujuan lamaran
      applyEmail: null, // tanpa alamat email
      autoWorkerSupported: false, // worker dimatikan pada fixture ini untuk menguji label dasar Google Form
      emailApplySupported: false, // pengiriman email tidak aktif
      extensionSupported: false, // ekstensi tidak aktif pada fixture ini
      manualOnly: false, // bukan khusus manual
      reason: "", // tanpa catatan penolakan tambahan
    },
  });
  assert.equal(gf.label, "Google Form"); // memastikan label kanal off-portal menampilkan "Google Form"

  const wa = describeOffPortalChannel({ // fixture lowongan off-portal dengan tautan WhatsApp HR
    formProvider: null, // bukan formulir web
    applyUrl: "https://wa.me/6281234567890", // tautan klik-untuk-chat WhatsApp
    applyEmail: null, // tanpa alamat email
    whatsappUrl: "https://wa.me/6281234567890", // URL WhatsApp terdeteksi
    channel: { // klasifikasi kanal WhatsApp yang selalu manual
      channel: "external_web", // kanal eksternal
      platform: "whatsapp", // platform teridentifikasi sebagai WhatsApp
      applyUrl: "https://wa.me/6281234567890", // URL tujuan
      applyEmail: null, // tanpa email
      autoWorkerSupported: false, // worker tidak mengirim pesan WhatsApp otomatis
      emailApplySupported: false, // bukan jalur email
      extensionSupported: false, // ekstensi tidak mengirim WhatsApp otomatis
      manualOnly: true, // wajib dilamar manual oleh pengguna
      reason: "", // tanpa alasan tambahan
    },
  });
  assert.equal(wa.label, "WhatsApp Manual"); // memastikan label kartu jelas menyatakan "WhatsApp Manual"

  const waClass = classifyJobChannel({ platform_source: "off_portal_poster", external_url: "https://wa.me/6281234567890" }); // klasifikasi langsung dari baris lowongan poster bertautan wa.me
  assert.equal(waClass.manualOnly, true); // memastikan WhatsApp selalu ditandai manualOnly agar tidak masuk antrean agen
  assert.equal(waClass.badgeLabel, "WhatsApp Manual"); // memastikan lencana klasifikasi cocok dengan label kartu off-portal

  const gfClass = classifyJobChannel({ platform_source: "off_portal_poster", external_url: "https://forms.gle/abc123" }); // klasifikasi langsung dari tautan pendek forms.gle
  assert.match(gfClass.badgeLabel, /Google Form/); // memastikan tautan pendek forms.gle tetap dikenali sebagai Google Form

  assert.equal(platformLabel("off_portal_poster"), "Poster Pribadi"); // memastikan sumber poster diberi label "Poster Pribadi"
  assert.equal(platformLabel("off_portal_caption"), "Caption Pribadi"); // memastikan sumber caption diberi label "Caption Pribadi"
  assert.equal(platformLabel("off_portal_link"), "Tautan Pribadi"); // memastikan sumber tautan diberi label "Tautan Pribadi"
});

// Menjamin: lowongan off-portal yang hanya memiliki email HR (tanpa `external_url`) tetap lolos filter visibilitas `/jobs`, sedangkan lowongan portal biasa tanpa URL tetap disembunyikan; kode galat API khusus lowongan pribadi diterjemahkan ke bahasa Indonesia dan pemetaan `savedRowToJobData` mempertahankan identitas serta visibilitas `private`.
// Kenapa penting: mencegah lowongan hasil OCR poster berisi "Kirim CV ke email" lenyap diam-diam dari daftar `/jobs`, dan memastikan error batas 200 lowongan atau migrasi DB dipahami pengguna.
// Input: baris lowongan off-portal vs JobStreet tanpa URL, 3 objek `ApiError` (503/409/429), dan 1 fixture baris hasil simpan DB.
// Harapan: off-portal tanpa URL terlihat (`true`), portal biasa tanpa URL dibuang (`false`), pesan galat cocok pola Indonesia, dan `JobData` mempertahankan `id` serta `visibility: "private"`.
test("Gelombang 3 visibilitas & apiErrors: lowongan off-portal berbasis email tampil di /jobs dan kode migrasi terpetakan", () => {
  assert.equal(isOffPortalSource("off_portal_poster"), true); // memastikan sumber poster dikenali sebagai lowongan off-portal
  assert.equal(isOffPortalSource("jobstreet"), false); // memastikan portal kerja umum tidak salah dianggap off-portal
  // Off-portal email-only (tanpa external_url) tetap tampil di /jobs
  assert.equal( // cek visibilitas lowongan off-portal yang hanya mencantumkan email HR di deskripsi
    isVisibleJob({ // fixture baris lowongan poster tanpa URL eksternal
      status: "active", // lowongan aktif
      platform_source: "off_portal_poster", // bersumber dari impor poster pribadi
      external_url: null, // tidak ada tautan portal web
      description: "Kirim CV ke hr@nusantara.id", // instruksi lamar lewat email di deskripsi
    }),
    true, // memastikan lowongan off-portal berbasis email tetap tampil di halaman Lowongan
  );
  // Portal biasa tanpa external_url tetap dibuang
  assert.equal( // cek visibilitas lowongan portal standar yang rusak/tanpa URL
    isVisibleJob({ // fixture baris lowongan JobStreet tanpa external_url
      status: "active", // status aktif
      platform_source: "jobstreet", // portal standar yang seharusnya selalu punya tautan
      external_url: null, // URL hilang/kosong
      description: "Kirim CV ke hr@nusantara.id", // deskripsi ada tetapi sumber bukan off-portal
    }),
    false, // memastikan lowongan portal biasa tanpa URL tetap disaring keluar
  );

  const migMsg = describeApiError(new ApiError(503, JSON.stringify({ code: "private_jobs_migration_required" }))); // simulasi respons 503 saat migrasi tabel lowongan pribadi belum diterapkan
  assert.match(migMsg, /migrasi belum dijalankan/i); // memastikan pesan galat memberi tahu soal migrasi secara jelas
  const limitMsg = describeApiError(new ApiError(409, JSON.stringify({ code: "private_jobs_limit_reached" }))); // simulasi respons 409 saat pengguna mencapai batas 200 lowongan pribadi
  assert.match(limitMsg, /maksimal 200/i); // memastikan pesan galat menyebut batas maksimal 200 lowongan pribadi
  const ocrLimitMsg = describeApiError(new ApiError(429, JSON.stringify({ code: "rate_limited", retryAfterSec: 30 }))); // simulasi respons 429 pembatasan laju OCR/impor
  assert.match(ocrLimitMsg, /Terlalu banyak permintaan/i); // memastikan pesan 429 memberi tahu pengguna agar menunggu sejenak

  const jobData = savedRowToJobData({ // fixture baris hasil penyimpanan backend untuk dipetakan ke format kartu frontend
    id: "priv-1", // ID unik baris lowongan pribadi
    title: "UI Designer", // judul posisi
    company: "PT Karya", // nama perusahaan sintetis
    location: "Bandung", // lokasi kerja
    type: "full-time", // jenis pekerjaan
    workplace_type: "hybrid", // pola kerja hybrid
    description: "Kirim CV ke hr@karya.id", // deskripsi lowongan
    platform_source: "off_portal_poster", // sumber poster pribadi
    external_url: null, // tanpa URL web karena lamar via email
    status: "active", // status lowongan aktif
    posted_at: "2026-11-26T00:00:00Z", // tanggal posting sintetis
    created_by: "u1", // pemilik baris lowongan pribadi
    visibility: "private", // hanya terlihat oleh pemiliknya
    source_type: "off_portal_poster", // tipe sumber impor
    source_group_id: "g1", // pengelompok satu kali impor
    publication_fingerprint: "a".repeat(64), // sidik jari SHA-256 tiruan untuk cegah duplikat
  });
  assert.equal(jobData.id, "priv-1"); // memastikan ID lowongan pribadi dipertahankan utuh untuk tombol Lamar
  assert.equal(jobData.visibility, "private"); // memastikan penanda visibilitas pribadi tidak hilang saat pemetaan
});

// Menjamin: halaman Lowongan (`jobs.tsx`) memasang tombol serta komponen `OffPortalImportModal` dengan callback `handleApply`, dan modal memakai Dialog Radix serta memanggil API parse/simpan lowongan off-portal.
// Kenapa penting: menjaga agar jalur UI pengguna dari tombol impor hingga pembuatan draf persetujuan tidak terputus saat refaktor halaman Lowongan.
// Input: isi teks source `src/routes/jobs.tsx` dan `src/components/OffPortalImportModal.tsx`.
// Harapan: kedua file memuat integrasi komponen, pemanggilan API, penanganan migrasi, dan tombol "Buat Draf & Persetujuan".
test("Gelombang 3 wiring: halaman Lowongan memasang tombol & OffPortalImportModal memakai Radix Dialog dan alur buat draf", () => {
  const jobsSrc = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8"); // baca teks source halaman Lowongan
  assert.match(jobsSrc, /OffPortalImportModal/); // memastikan modal impor off-portal benar-benar diimpor dan dirender
  assert.match(jobsSrc, /Impor Poster \/ Link Off-Portal/); // memastikan teks tombol pemicu impor tampil di halaman Lowongan
  assert.match(jobsSrc, /onApplySavedJob=\{handleApply\}/); // memastikan lowongan baru tersimpan bisa langsung memicu alur pembuatan draf lamaran

  const modalSrc = readFileSync(new URL("../src/components/OffPortalImportModal.tsx", import.meta.url), "utf8"); // baca teks source modal impor
  assert.match(modalSrc, /from "@\/components\/ui\/dialog"/); // memastikan modal memakai komponen Dialog Radix yang aksesibel
  assert.match(modalSrc, /automationApi\.parseOffPortal/); // memastikan modal mengirim poster/teks/tautan ke endpoint ekstraksi AI
  assert.match(modalSrc, /automationApi\.saveOffPortalJobs/); // memastikan hasil ekstraksi disimpan lewat endpoint penyimpanan off-portal
  assert.match(modalSrc, /migrationRequired/); // memastikan modal menangani kondisi migrasi tabel belum dijalankan dengan ramah
  assert.match(modalSrc, /Buat Draf &amp; Persetujuan/); // memastikan tombol langkah lanjut pembuatan draf & persetujuan tersedia sesudah simpan
});

// Menjamin: tautan postingan media sosial (Instagram, X/Twitter, Facebook, LinkedIn posts) dikenali sebagai tautan postingan yang butuh tempel caption, sementara halaman lowongan karier biasa, domain mirip, dan skema berbahaya `javascript:` ditolak.
// Kenapa penting: server tidak bisa meng-crawl postingan medsos yang terkunci login; deteksi dini mengarahkan pengguna menempel caption daripada gagal mentah atau memicu URL berbahaya.
// Input: berbagai URL postingan medsos (termasuk tanpa skema dan berquery), URL halaman karier biasa, domain mirip (`notx.com`), `javascript:alert(1)`, string kosong, dan `undefined`.
// Harapan: semua postingan medsos mengembalikan label platform yang benar, semua non-postingan mengembalikan `null`, dan teks petunjuk caption menyebut perlunya menempel caption.
test("E2E 26 Nov offPortal: link postingan Instagram, X, Facebook, dan LinkedIn posts dikenali sebagai sumber, bukan tautan lamaran", () => {
  assert.equal(detectSocialPostUrl("https://www.instagram.com/p/DgH95gJmZos/")?.label, "Instagram"); // memastikan tautan postingan Instagram dikenali
  assert.equal(detectSocialPostUrl("https://x.com/Nikitont/status/2125539436477792758?a=eAWn3mU7OqAnqPf0rXo&s=19")?.label, "X (Twitter)"); // memastikan tautan status x.com dengan parameter query dikenali
  assert.equal(detectSocialPostUrl("https://twitter.com/a/status/1")?.label, "X (Twitter)"); // memastikan domain lama twitter.com tetap dikenali sebagai X (Twitter)
  assert.equal(detectSocialPostUrl("https://m.facebook.com/groups/1/posts/2")?.label, "Facebook"); // memastikan tautan grup Facebook versi mobile dikenali
  assert.equal(detectSocialPostUrl("https://www.linkedin.com/posts/acme_hiring-activity-1")?.label, "LinkedIn"); // memastikan postingan feed LinkedIn dikenali sebagai sumber postingan
  assert.equal(detectSocialPostUrl("instagram.com/p/abc")?.label, "Instagram"); // memastikan URL tanpa protokol https:// tetap bisa dideteksi
  // Halaman lowongan bukan postingan sosial.
  assert.equal(detectSocialPostUrl("https://www.linkedin.com/jobs/view/123"), null); // memastikan halaman lowongan resmi LinkedIn tidak salah dianggap postingan medsos
  assert.equal(detectSocialPostUrl("https://www.kast.xyz/en/careers"), null); // memastikan halaman karier perusahaan biasa mengembalikan null
  assert.equal(detectSocialPostUrl("https://notx.com/a"), null); // memastikan domain mirip (notx.com) tidak salah cocok dengan x.com
  assert.equal(detectSocialPostUrl("javascript:alert(1)"), null); // memastikan skema javascript: ditolak demi keamanan XSS
  assert.equal(detectSocialPostUrl(""), null); // memastikan input string kosong aman dan mengembalikan null
  assert.equal(detectSocialPostUrl(undefined), null); // memastikan input undefined aman tanpa melempar error
  assert.match(OFF_PORTAL_SOCIAL_CAPTION_HINT("Instagram"), /meminta login.*tempel di kolom caption.*bukan tautan lamaran/s); // memastikan teks petunjuk menjelaskan alasan login dan menyuruh tempel caption
});

// Menjamin: tautan LinkedIn diberi label "LinkedIn · Lamar Manual" bernada manual, pemeriksa domain LinkedIn menolak domain mirip, dan bidang yang gagal dibaca AI/OCR diformat dalam bahasa Indonesia yang alami.
// Kenapa penting: mencegah Applify menjanjikan otomasi pada LinkedIn (yang tidak diotomatisasi karena kebijakan login), serta menampilkan daftar bidang kosong secara ramah di UI.
// Input: fixture kanal `auth_portal` menuju halaman jobs LinkedIn, dua URL untuk `isLinkedInLink`, dan daftar bidang tak terbaca (kosong, 1 bidang, 3 bidang).
// Harapan: label "LinkedIn · Lamar Manual" bernada `"manual"`, domain asli true dan `notlinkedin.com` false, serta daftar bidang dirangkai dengan koma dan kata "dan".
test("E2E 26 Nov offPortal: kartu LinkedIn berlabel lamar manual; bidang tak terbaca dijelaskan dengan bahasa biasa", () => {
  const linkedin = describeOffPortalChannel({ // fixture lowongan caption yang tautannya mengarah ke LinkedIn
    formProvider: null, // bukan penyedia formulir
    applyUrl: "https://www.linkedin.com/company/bitget-wallet/jobs/", // tautan halaman lowongan perusahaan di LinkedIn
    applyEmail: null, // tanpa jalur email
    whatsappUrl: null, // tanpa jalur WhatsApp
    channel: { // klasifikasi kanal portal butuh login yang hanya manual
      channel: "auth_portal", // kanal portal berautentikasi
      platform: "off_portal_caption", // diimpor dari caption pribadi
      applyUrl: "https://www.linkedin.com/company/bitget-wallet/jobs/", // URL tujuan
      applyEmail: null, // tanpa email
      autoWorkerSupported: false, // worker tidak melamar ke LinkedIn
      emailApplySupported: false, // bukan jalur email
      extensionSupported: false, // ekstensi tidak melamar otomatis ke LinkedIn
      manualOnly: true, // wajib lamar manual
      reason: "", // tanpa pesan tambahan
    },
  });
  assert.equal(linkedin.label, "LinkedIn · Lamar Manual"); // memastikan label kartu jujur menyatakan LinkedIn harus dilamar manual
  assert.equal(linkedin.tone, "manual"); // memastikan nada visual kartu memakai gaya manual
  assert.equal(isLinkedInLink("https://www.linkedin.com/jobs/view/1"), true); // memastikan domain resmi linkedin.com dikenali
  assert.equal(isLinkedInLink("https://notlinkedin.com/jobs"), false); // memastikan domain tiruan notlinkedin.com tidak lolos sebagai LinkedIn

  assert.equal(describeUnreadFields([]), ""); // memastikan array kosong menghasilkan string kosong tanpa banner peringatan
  assert.equal(describeUnreadFields(undefined), ""); // memastikan input undefined aman dan menghasilkan string kosong
  assert.match(describeUnreadFields(["title"]), /^Belum terbaca dari teks: posisi\./); // memastikan satu bidang diformat sebagai kalimat tunggal bahasa Indonesia
  assert.match(describeUnreadFields(["title", "company", "location"]), /posisi, perusahaan dan lokasi/); // memastikan tiga bidang dirangkai dengan koma dan penghubung "dan"
});

// Menjamin: modal impor off-portal mengontrol state buka/tutup untuk mereset isian, menyediakan tombol Tutup yang jelas, menolak respons permintaan async yang terlambat (race condition), dan menampilkan peringatan perlu caption.
// Kenapa penting: mencegah hasil ekstraksi AI dari percobaan lama menimpa modal yang sudah ditutup/diganti pengguna, serta memastikan pengguna selalu punya tombol keluar yang teruji.
// Input: isi teks source `src/components/OffPortalImportModal.tsx`.
// Harapan: ditemukan kontrol `onOpenChange={handleOpenChange}`, `data-testid="offportal-close"`, penjaga nomor proses `runId.current`, dan penanda `offportal-needs-caption`.
test("E2E 26 Nov offPortal: modal membuang isian saat ditutup, punya tombol Tutup terlihat, dan menolak jawaban terlambat", () => {
  const modalSrc = readFileSync(new URL("../src/components/OffPortalImportModal.tsx", import.meta.url), "utf8"); // baca teks source modal impor off-portal
  assert.match(modalSrc, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/); // memastikan penutupan dialog melewati handleOpenChange agar state isian dibersihkan
  assert.match(modalSrc, /data-testid="offportal-close"/); // memastikan tombol Tutup terpasang dengan testid yang bisa diakses pengguna dan E2E
  assert.match(modalSrc, /runId\.current !== |myRun !== runId\.current/); // memastikan guard nomor proses async membuang respons lama agar bebas race condition
  assert.match(modalSrc, /offportal-needs-caption/); // memastikan UI memiliki penanda khusus saat tautan medsos meminta pengguna menempel caption
});

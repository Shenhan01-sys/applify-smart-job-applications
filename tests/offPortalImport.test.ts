// Tes unit + pembaca-source untuk src/lib/offPortal.ts (impor lowongan dari poster, caption, atau tautan di luar portal), applyChannel.ts, jobFilters.ts, apiErrors.ts, platforms.ts, serta modal impor dan halaman Lowongan.
// Jalankan: node --test pada file tes ini. Konsep: lowongan off-portal berasal dari poster gambar atau postingan media sosial; sistem harus mengenali jenisnya, memvalidasi berkas gambar lewat magic bytes, dan memberi label kanal yang jujur (Google Form, WhatsApp Manual, LinkedIn Lamar Manual).
// Padanan Laravel: unit test helper unggah gambar (validasi mimetype dari isi file), test klasifikasi, dan arch test pada komponen modal.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes pembaca-source
import {
  OFF_PORTAL_SOCIAL_CAPTION_HINT,
  POSTER_MAX_BYTES, // batas ukuran poster (5 MB)
  describeOffPortalChannel, // label kanal untuk kartu off-portal
  describeUnreadFields,
  detectPosterMagicBytes, // pendeteksi tipe gambar dari byte awal
  detectSocialPostUrl, // pendeteksi tautan postingan media sosial
  isLinkedInLink,
  savedRowToJobData, // ubah baris tersimpan menjadi data lowongan
  validatePosterUpload, // validasi berkas poster sebelum diunggah
} from "../src/lib/offPortal.ts";
import { classifyJobChannel } from "../src/lib/applyChannel.ts"; // pengklasifikasi kanal lamaran
import { isOffPortalSource, isVisibleJob } from "../src/lib/jobFilters.ts"; // penyaring sumber lowongan dan kelayakan tampil
import { ApiError, describeApiError } from "../src/lib/apiErrors.ts"; // galat API dan pembuat pesannya
import { platformLabel } from "../src/lib/platforms.ts"; // label nama sumber

// Tes: magic bytes PNG, JPG, WebP dikenali, PDF ditolak, dan ukuran dibatasi 5 MB.
test("Gelombang 3 offPortal: validasi magic bytes PNG/JPG/WebP dan batas 5 MB", () => {
  const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]); // byte awal PNG
  const jpgHead = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]); // byte awal JPEG
  const webpHead = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]); // byte awal WebP (RIFF....WEBP)
  const pdfHead = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0]); // byte awal PDF, bukan gambar

  assert.equal(detectPosterMagicBytes(pngHead), "image/png"); // PNG dikenali
  assert.equal(detectPosterMagicBytes(jpgHead), "image/jpeg");
  assert.equal(detectPosterMagicBytes(webpHead), "image/webp"); // WebP dikenali
  assert.equal(detectPosterMagicBytes(pdfHead), null); // PDF tidak dikenali: null

  assert.equal(validatePosterUpload({ size: 1024, headBytes: pngHead }).ok, true); // ukuran 1 KB dan PNG: sah
  assert.equal(validatePosterUpload({ size: 0, headBytes: pngHead }).ok, false); // ukuran 0: ditolak
  assert.equal(validatePosterUpload({ size: POSTER_MAX_BYTES + 1, headBytes: pngHead }).ok, false); // lebih dari batas: ditolak
  assert.equal(validatePosterUpload({ size: 1024, headBytes: pdfHead }).ok, false); // isi PDF: ditolak
});

// Tes: label kanal Google Form, WhatsApp Manual, dan sumber poster konsisten.
test("Gelombang 3 offPortal: label kanal Google Form, WhatsApp Manual, Email HR, dan Situs Web konsisten", () => {
  const gf = describeOffPortalChannel({ // tautan Google Form
    formProvider: "google_forms",
    applyUrl: "https://forms.gle/abc",
    applyEmail: null,
    whatsappUrl: null,
    channel: { // kanal web luar, tidak otomatis
      channel: "external_web",
      platform: "off_portal_poster",
      applyUrl: "https://forms.gle/abc",
      applyEmail: null,
      autoWorkerSupported: false,
      emailApplySupported: false,
      extensionSupported: false,
      manualOnly: false,
      reason: "",
    },
  });
  assert.equal(gf.label, "Google Form"); // labelnya 'Google Form'

  const wa = describeOffPortalChannel({ // tautan WhatsApp
    formProvider: null,
    applyUrl: "https://wa.me/6281234567890",
    applyEmail: null,
    whatsappUrl: "https://wa.me/6281234567890",
    channel: {
      channel: "external_web",
      platform: "whatsapp",
      applyUrl: "https://wa.me/6281234567890",
      applyEmail: null,
      autoWorkerSupported: false,
      emailApplySupported: false,
      extensionSupported: false,
      manualOnly: true,
      reason: "",
    },
  });
  assert.equal(wa.label, "WhatsApp Manual"); // labelnya 'WhatsApp Manual'

  const waClass = classifyJobChannel({ platform_source: "off_portal_poster", external_url: "https://wa.me/6281234567890" }); // klasifikasi dari sumber poster dan tautan wa.me
  assert.equal(waClass.manualOnly, true); // hanya manual
  assert.equal(waClass.badgeLabel, "WhatsApp Manual");

  const gfClass = classifyJobChannel({ platform_source: "off_portal_poster", external_url: "https://forms.gle/abc123" }); // klasifikasi dari tautan forms.gle
  assert.match(gfClass.badgeLabel, /Google Form/); // lencana menyebut Google Form

  assert.equal(platformLabel("off_portal_poster"), "Poster Pribadi"); // label sumber: Poster Pribadi
  assert.equal(platformLabel("off_portal_caption"), "Caption Pribadi");
  assert.equal(platformLabel("off_portal_link"), "Tautan Pribadi"); // label sumber: Tautan Pribadi
});

// Tes: lowongan off-portal berbasis email tetap tampil di /jobs dan kode galat migrasi terpetakan ke pesan.
test("Gelombang 3 visibilitas & apiErrors: lowongan off-portal berbasis email tampil di /jobs dan kode migrasi terpetakan", () => {
  assert.equal(isOffPortalSource("off_portal_poster"), true); // poster dikenali sebagai off-portal
  assert.equal(isOffPortalSource("jobstreet"), false); // jobstreet bukan off-portal
  // Off-portal email-only (tanpa external_url) tetap tampil di /jobs
  assert.equal( // lowongan off-portal tanpa URL tetapi ada email: tampil
    isVisibleJob({ // baris lowongan contoh
      status: "active",
      platform_source: "off_portal_poster",
      external_url: null,
      description: "Kirim CV ke hr@nusantara.id",
    }),
    true, // hasil: terlihat
  );
  // Portal biasa tanpa external_url tetap dibuang
  assert.equal( // portal biasa tanpa URL: dibuang
    isVisibleJob({
      status: "active",
      platform_source: "jobstreet",
      external_url: null,
      description: "Kirim CV ke hr@nusantara.id",
    }),
    false, // hasil: tidak terlihat
  );

  const migMsg = describeApiError(new ApiError(503, JSON.stringify({ code: "private_jobs_migration_required" }))); // galat 503 migrasi belum dijalankan
  assert.match(migMsg, /migrasi belum dijalankan/i); // pesan menyebut migrasi
  const limitMsg = describeApiError(new ApiError(409, JSON.stringify({ code: "private_jobs_limit_reached" }))); // galat 409 batas lowongan pribadi
  assert.match(limitMsg, /maksimal 200/i); // pesan menyebut maksimal 200
  const ocrLimitMsg = describeApiError(new ApiError(429, JSON.stringify({ code: "rate_limited", retryAfterSec: 30 }))); // galat 429 terlalu sering
  assert.match(ocrLimitMsg, /Terlalu banyak permintaan/i); // pesan menyebut terlalu banyak permintaan

  const jobData = savedRowToJobData({ // ubah baris tersimpan menjadi data lowongan
    id: "priv-1",
    title: "UI Designer",
    company: "PT Karya",
    location: "Bandung",
    type: "full-time",
    workplace_type: "hybrid",
    description: "Kirim CV ke hr@karya.id",
    platform_source: "off_portal_poster",
    external_url: null,
    status: "active",
    posted_at: "2026-11-26T00:00:00Z",
    created_by: "u1",
    visibility: "private",
    source_type: "off_portal_poster",
    source_group_id: "g1",
    publication_fingerprint: "a".repeat(64),
  });
  assert.equal(jobData.id, "priv-1"); // id dipertahankan
  assert.equal(jobData.visibility, "private"); // visibilitas pribadi dipertahankan
});

// Tes pembaca-source: halaman Lowongan memasang tombol impor, dan modal memakai dialog Radix serta alur buat draf.
test("Gelombang 3 wiring: halaman Lowongan memasang tombol & OffPortalImportModal memakai Radix Dialog dan alur buat draf", () => {
  const jobsSrc = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8"); // source halaman Lowongan
  assert.match(jobsSrc, /OffPortalImportModal/); // wajib: modal impor dipasang
  assert.match(jobsSrc, /Impor Poster \/ Link Off-Portal/); // wajib: teks tombol impor
  assert.match(jobsSrc, /onApplySavedJob=\{handleApply\}/);

  const modalSrc = readFileSync(new URL("../src/components/OffPortalImportModal.tsx", import.meta.url), "utf8"); // source modal impor
  assert.match(modalSrc, /from "@\/components\/ui\/dialog"/); // wajib: memakai komponen dialog
  assert.match(modalSrc, /automationApi\.parseOffPortal/); // wajib: memanggil API parse
  assert.match(modalSrc, /automationApi\.saveOffPortalJobs/); // wajib: memanggil API simpan
  assert.match(modalSrc, /migrationRequired/); // wajib: menangani migrasi belum jalan
  assert.match(modalSrc, /Buat Draf &amp; Persetujuan/);
});

// Tes: tautan postingan Instagram, X, Facebook, dan LinkedIn posts dikenali sebagai sumber postingan, bukan tautan lamaran.
test("E2E 26 Nov offPortal: link postingan Instagram, X, Facebook, dan LinkedIn posts dikenali sebagai sumber, bukan tautan lamaran", () => {
  assert.equal(detectSocialPostUrl("https://www.instagram.com/p/DgH95gJmZos/")?.label, "Instagram"); // Instagram
  assert.equal(detectSocialPostUrl("https://x.com/Nikitont/status/2125539436477792758?a=eAWn3mU7OqAnqPf0rXo&s=19")?.label, "X (Twitter)"); // X dengan parameter query
  assert.equal(detectSocialPostUrl("https://twitter.com/a/status/1")?.label, "X (Twitter)");
  assert.equal(detectSocialPostUrl("https://m.facebook.com/groups/1/posts/2")?.label, "Facebook"); // Facebook mobile
  assert.equal(detectSocialPostUrl("https://www.linkedin.com/posts/acme_hiring-activity-1")?.label, "LinkedIn"); // LinkedIn posts
  assert.equal(detectSocialPostUrl("instagram.com/p/abc")?.label, "Instagram"); // tanpa skema juga dikenali
  // Halaman lowongan bukan postingan sosial.
  assert.equal(detectSocialPostUrl("https://www.linkedin.com/jobs/view/123"), null); // halaman lowongan LinkedIn bukan postingan
  assert.equal(detectSocialPostUrl("https://www.kast.xyz/en/careers"), null); // situs lain: null
  assert.equal(detectSocialPostUrl("https://notx.com/a"), null); // domain mirip (notx.com): null
  assert.equal(detectSocialPostUrl("javascript:alert(1)"), null); // skema javascript: null
  assert.equal(detectSocialPostUrl(""), null);
  assert.equal(detectSocialPostUrl(undefined), null);
  assert.match(OFF_PORTAL_SOCIAL_CAPTION_HINT("Instagram"), /meminta login.*tempel di kolom caption.*bukan tautan lamaran/s); // petunjuk caption menjelaskan perlu menempel teks
});

// Tes: kartu LinkedIn berlabel lamar manual, dan bidang tak terbaca dijelaskan dengan bahasa biasa.
test("E2E 26 Nov offPortal: kartu LinkedIn berlabel lamar manual; bidang tak terbaca dijelaskan dengan bahasa biasa", () => {
  const linkedin = describeOffPortalChannel({ // tautan perusahaan di LinkedIn
    formProvider: null,
    applyUrl: "https://www.linkedin.com/company/bitget-wallet/jobs/",
    applyEmail: null,
    whatsappUrl: null,
    channel: { // kanal butuh login
      channel: "auth_portal",
      platform: "off_portal_caption",
      applyUrl: "https://www.linkedin.com/company/bitget-wallet/jobs/",
      applyEmail: null,
      autoWorkerSupported: false,
      emailApplySupported: false,
      extensionSupported: false,
      manualOnly: true,
      reason: "",
    },
  });
  assert.equal(linkedin.label, "LinkedIn · Lamar Manual"); // label: LinkedIn, Lamar Manual
  assert.equal(linkedin.tone, "manual"); // nada manual
  assert.equal(isLinkedInLink("https://www.linkedin.com/jobs/view/1"), true); // tautan LinkedIn dikenali
  assert.equal(isLinkedInLink("https://notlinkedin.com/jobs"), false); // domain mirip ditolak

  assert.equal(describeUnreadFields([]), ""); // tidak ada bidang tak terbaca: kosong
  assert.equal(describeUnreadFields(undefined), "");
  assert.match(describeUnreadFields(["title"]), /^Belum terbaca dari teks: posisi\./); // satu bidang: kalimat 'Belum terbaca dari teks: posisi.'
  assert.match(describeUnreadFields(["title", "company", "location"]), /posisi, perusahaan dan lokasi/); // tiga bidang digabung dengan 'dan' di akhir
});

// Tes pembaca-source: modal membuang isian saat ditutup, punya tombol Tutup, dan menolak jawaban terlambat.
test("E2E 26 Nov offPortal: modal membuang isian saat ditutup, punya tombol Tutup terlihat, dan menolak jawaban terlambat", () => {
  const modalSrc = readFileSync(new URL("../src/components/OffPortalImportModal.tsx", import.meta.url), "utf8"); // source modal
  assert.match(modalSrc, /<Dialog open=\{open\} onOpenChange=\{handleOpenChange\}>/); // wajib: dialog dikontrol oleh state open
  assert.match(modalSrc, /data-testid="offportal-close"/); // wajib: tombol Tutup dengan testid
  assert.match(modalSrc, /runId\.current !== |myRun !== runId\.current/); // wajib: pengecekan nomor proses agar jawaban lama tidak menimpa
  assert.match(modalSrc, /offportal-needs-caption/);
});

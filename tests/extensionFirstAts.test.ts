// Tes unit + pembaca-source untuk aturan ATS ekstensi-dulu: src/lib/applyChannel.ts, approveOutcome.ts, offPortal.ts, agentApplyStatus.ts, extensionWaitReason.ts, serta komponen dan route yang memakainya.
// Ashby, Lever, dan SmartRecruiters dikerjakan Ekstensi Browser lebih dulu karena worker server biasanya terhenti CAPTCHA. Tes mengunci klasifikasi kanal, label, teks sesudah Setujui, dan pemasangan di UI.
// URL contoh mengikuti bentuk URL production, ditambah tiga bentuk sintetis untuk host cadangan. Jalankan: node --test pada file tes ini.
// Padanan Laravel: unit test service klasifikasi kanal dengan data provider PHPUnit untuk daftar URL, ditambah arch test pada view Blade.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXTENSION_FIRST_ATS,
  EXTENSION_FIRST_BADGE_LABEL,
  EXTENSION_FIRST_HOSTS,
  approvalDispatchTarget,
  classifyJobChannel,
  extensionFirstPlatform,
  isExtensionFirstUrl,
  needsBrowserExtension,
  runsExtensionFirst,
} from "../src/lib/applyChannel.ts";
import { AFTER_APPROVE_TEXT, afterApproveText, approveRouteFor, notQueuedRouteForJob } from "../src/lib/approveOutcome.ts";
import { describeOffPortalChannel } from "../src/lib/offPortal.ts";
import { describeAgentApply } from "../src/lib/agentApplyStatus.ts";
import { NO_EXTENSION_SEEN_HINT } from "../src/lib/extensionWaitReason.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8"); // helper: baca file relatif sebagai teks

/**
 * REQ-061 (keputusan Hans, 3 Desember 2026): lamaran ke Ashby, Lever, dan SmartRecruiters langsung ke Ekstensi Browser.
 * Worker hampir selalu berakhir `captcha_blocked` di portal ini, lalu lamarannya dialihkan ke ekstensi juga.
 *
 * Bentuk URL dibaca dari tabel `jobs` production (3 Des 2026, kueri baca saja): ashby 245 baris di jobs.ashbyhq.com
 * (.../ElevenLabs/<uuid>/application), lever 114 baris di jobs.lever.co (.../amarbank/<uuid>/apply), smartrecruiters 251 baris
 * di jobs.smartrecruiters.com, dan baris off_portal_caption di ketiga host itu. Host jobs.board.ashbyhq.com, jobs.eu.lever.co,
 * dan careers.smartrecruiters.com belum ada di baris production dan diuji sebagai bentuk sintetis dari keputusan Hans.
 * Backend mengunci aturan yang sama di backend/tests/extension-first-ats.test.ts.
 */
const ASHBY_ELEVEN = "https://jobs.ashbyhq.com/ElevenLabs/9aca205e-b2bc-405b-85d6-3d2aadbe49b1/application"; // lowongan Ashby bentuk asli
const ASHBY_OFF_PORTAL = "https://jobs.ashbyhq.com/actcareers/96aed9bd-03a5-40b5-8432-0ab38e320fff"; // Ashby bentuk off-portal
const LEVER_AMAR = "https://jobs.lever.co/amarbank/098f68b8-1e11-492f-847e-7f7326fbaa10/apply"; // lowongan Lever
const LEVER_OFF_PORTAL = "https://jobs.lever.co/amarbank/513e0476-899b-4fc1-86db-90a27a824cd8"; // Lever bentuk off-portal
const SR_CERMATI = "https://jobs.smartrecruiters.com/Cermaticom/743999871360770-head-of-marketing-employee-benefit"; // lowongan SmartRecruiters
const SR_OFF_PORTAL = "https://jobs.smartrecruiters.com/Cermati.com/744000164124639"; // SmartRecruiters bentuk off-portal

const SHAPES: Array<{ name: string; platform_source: string; url: string; platform: string }> = [ // daftar bentuk URL yang diuji berulang: nama, label platform, URL, platform hasil
  { name: "Ashby ElevenLabs /application", platform_source: "ashby", url: ASHBY_ELEVEN, platform: "ashby" },
  { name: "Ashby off_portal_caption", platform_source: "off_portal_caption", url: ASHBY_OFF_PORTAL, platform: "ashby" },
  { name: "Lever amarbank /apply", platform_source: "lever", url: LEVER_AMAR, platform: "lever" },
  { name: "Lever off_portal_caption", platform_source: "off_portal_caption", url: LEVER_OFF_PORTAL, platform: "lever" },
  { name: "SmartRecruiters Cermaticom", platform_source: "smartrecruiters", url: SR_CERMATI, platform: "smartrecruiters" },
  { name: "SmartRecruiters off_portal_caption", platform_source: "off_portal_caption", url: SR_OFF_PORTAL, platform: "smartrecruiters" },
  { name: "Ashby jobs.board.ashbyhq.com (sintetis)", platform_source: "ashby", url: "https://jobs.board.ashbyhq.com/acme/0c1d2e3f-0000-4000-8000-000000000001", platform: "ashby" },
  { name: "Lever jobs.eu.lever.co (sintetis)", platform_source: "lever", url: "https://jobs.eu.lever.co/acme/0c1d2e3f-0000-4000-8000-000000000002/apply", platform: "lever" },
  { name: "SmartRecruiters careers.smartrecruiters.com (sintetis)", platform_source: "smartrecruiters", url: "https://careers.smartrecruiters.com/Acme/743999871360770-backend-engineer", platform: "smartrecruiters" },
];

// Daftar ATS ekstensi-dulu: tiga platform dengan enam host, sama persis dengan salinan di backend.
test("daftar ATS ekstensi-dulu: tiga platform, enam host persis (salinan backend)", () => {
  assert.deepEqual( // bandingkan platform dan hostnya
    EXTENSION_FIRST_ATS.map((a) => [a.platform, ...a.hosts]),
    [
      ["ashby", "jobs.ashbyhq.com", "jobs.board.ashbyhq.com"],
      ["lever", "jobs.lever.co", "jobs.eu.lever.co"],
      ["smartrecruiters", "jobs.smartrecruiters.com", "careers.smartrecruiters.com"],
    ],
  );
  assert.equal(EXTENSION_FIRST_HOSTS.length, 6); // enam host semuanya
});

// Untuk tiap bentuk URL: kanal ATS publik, ekstensi-dulu, label Ekstensi, dan target eksekusi extension.
test("bentuk URL production: public_ats ekstensi-dulu, label 'Formulir ATS · Ekstensi', target eksekusi 'extension' lewat fungsi BL-018 yang tidak diubah", () => {
  for (const s of SHAPES) { // ulangi untuk semua bentuk di daftar
    const c = classifyJobChannel({ platform_source: s.platform_source, external_url: s.url, description: "Deskripsi." }); // klasifikasikan lowongan
    assert.equal(c.channel, "public_ats", s.name); // kanal ATS publik
    assert.equal(c.extensionFirst, true, s.name); // ditandai ekstensi-dulu
    assert.equal(c.autoWorkerSupported, false, s.name); // worker otomatis tidak dipakai
    assert.equal(c.extensionSupported, true, s.name); // ekstensi didukung
    assert.equal(c.manualOnly, false, s.name); // bukan kanal manual
    assert.equal(c.badgeLabel, EXTENSION_FIRST_BADGE_LABEL, s.name); // label lencana memakai konstanta
    assert.equal(c.badgeLabel, "Formulir ATS · Ekstensi", s.name); // label lencana sama dengan teks yang diharapkan
    assert.equal(c.badgeTone, "extension", s.name);
    assert.equal(approvalDispatchTarget(c), "extension", `${s.name}: label dan kanal harus sama`); // target eksekusi persetujuan: extension
    assert.equal(runsExtensionFirst(c), true, s.name); // jalan ekstensi-dulu menyala
    assert.equal(needsBrowserExtension(c), false, `${s.name}: bukan portal login`); // bukan portal login
    assert.equal(notQueuedRouteForJob({ platform_source: s.platform_source, external_url: s.url }), null, `${s.name}: diantrekan ke ekstensi`); // rute tidak-diantrekan bernilai null bila diantrekan
    assert.equal(extensionFirstPlatform(s.url), s.platform, s.name); // platform dibaca dari URL
  }
});

// Teks alasan jalur ini memberi langkah bila tanpa ekstensi dan tidak khusus satu portal.
test("teks jalur Ashby, Lever, SmartRecruiters tidak khusus Dealls dan memberi langkah bila tanpa ekstensi", () => {
  const c = classifyJobChannel({ platform_source: "ashby", external_url: ASHBY_ELEVEN }); // klasifikasi lowongan Ashby
  assert.match(c.reason, /CAPTCHA/); // regex: menyebut CAPTCHA
  assert.match(c.reason, /Ekstensi Browser Applify/); // regex: menyebut Ekstensi Browser Applify
  assert.match(c.reason, /khusus|laptopmu/);
  assert.match(c.reason, /Kirim Sekarang/); // regex: tombol Kirim Sekarang
  assert.match(c.reason, /Tanpa ekstensi, buka lowongannya dan lamar sendiri/); // regex: langkah bila tanpa ekstensi
  assert.doesNotMatch(c.reason, /Dealls|JobStreet|Glints|Kalibrr|masuk akun|login|—|!/i); // regex: tanpa nama portal lain, tanda seru, atau em dash
});

// Kontrol negatif: ATS lain tetap ke worker, dan Teamtailor tidak ikut aturan ekstensi-dulu.
test("Greenhouse, Workable, Breezy, Recruitee, Google Form, dan Portal Uji tetap worker; Teamtailor (ATS publik sejak REQ-059) tidak ikut aturan ini", () => {
  const controls: Array<[string, string, string]> = [ // tiga kolom: label, URL, target yang diharapkan
    ["greenhouse", "https://boards.greenhouse.io/acme/jobs/1", "worker"],
    ["greenhouse", "https://job-boards.greenhouse.io/acme/jobs/4412", "worker"],
    ["workable", "https://apply.workable.com/acme/j/ABC123DEF4/", "worker"],
    ["breezy", "https://acme.breezy.hr/p/0a1b2c3d4e5f-backend-engineer", "worker"],
    ["recruitee", "https://acme.recruitee.com/o/backend-engineer", "worker"],
    ["web", "https://docs.google.com/forms/d/e/1FAIpQLSd-abc/viewform", "worker"],
    ["portal-uji", "https://applify-smart-job-applications.vercel.app/uji-portal/lamar", "worker"],
  ];
  for (const [platform_source, url, want] of controls) { // ulangi untuk tiap kontrol
    const c = classifyJobChannel({ platform_source, external_url: url }); // klasifikasi
    assert.equal(c.extensionFirst, undefined, url); // tidak ditandai ekstensi-dulu
    assert.equal(approvalDispatchTarget(c), want, url); // target sesuai harapan
    assert.equal(runsExtensionFirst(c), false, url); // jalan ekstensi-dulu mati
  }
  assert.equal(classifyJobChannel({ platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }).badgeLabel, "Formulir ATS · Agen");
  const tt = classifyJobChannel({ platform_source: "teamtailor", external_url: "https://acme.teamtailor.com/jobs/5551234-backend-engineer" }); // Teamtailor sebagai kasus tersendiri
  assert.equal(tt.extensionFirst, undefined); // bukan ekstensi-dulu
  // REQ-059: Teamtailor kini ATS publik (formulir tanpa login dan tanpa CAPTCHA terlihat): agen server lebih dulu.
  assert.equal(tt.channel, "public_ats"); // ATS publik
  assert.equal(approvalDispatchTarget(tt), "worker"); // target tetap worker
});

// Host mirip, subdomain lain, skema bukan https, dan nilai bukan teks tidak boleh lolos sebagai ATS ekstensi-dulu.
test("host mirip dan subdomain lain tidak lolos; label platform tanpa host Ashby, Lever, SmartRecruiters tidak cukup", () => {
  for (const url of [ // daftar URL negatif
    "https://jobs.lever.co.evil.test/acme/1", // host mirip dengan akhiran palsu
    "https://lever.co/careers",
    "https://www.lever.co/careers",
    "https://app.ashbyhq.com/admin",
    "https://api.smartrecruiters.com/v1/companies/acme/postings",
    "https://notjobs.ashbyhq.com/acme/1",
    "ftp://jobs.lever.co/acme/1", // skema bukan http atau https
    "jobs.lever.co/acme/1",
    "",
    null,
    undefined,
    42,
  ]) {
    assert.equal(isExtensionFirstUrl(url), false, String(url)); // tidak satu pun lolos
  }
  const embedded = classifyJobChannel({ platform_source: "lever", external_url: "https://careers.example-corp.id/jobs/123" }); // label Lever tetapi URL di situs perusahaan sendiri
  assert.equal(embedded.extensionFirst, undefined); // tidak ditandai ekstensi-dulu
  assert.notEqual(approvalDispatchTarget(embedded), "extension"); // target bukan extension
});

// approveRouteFor memilih jalur teks sesudah Setujui berdasarkan label platform, host tautan, atau kanal tercatat.
test("approveRouteFor: Ashby, Lever, SmartRecruiters menurut label atau host tautan masuk jalur extension_first; kanal tercatat extension memilih extension", () => {
  for (const p of ["ashby", "Lever", "smartrecruiters"]) assert.equal(approveRouteFor(p), "extension_first", p); // label platform saja cukup untuk tiga ATS
  // label off_portal_caption tidak memberi tahu jalurnya: host tautan lowongan yang menentukan
  assert.equal(approveRouteFor("off_portal_caption", { jobUrl: ASHBY_OFF_PORTAL }), "extension_first"); // label off_portal_caption: host tautan yang menentukan
  assert.equal(approveRouteFor("off_portal_caption", { jobUrl: LEVER_OFF_PORTAL }), "extension_first");
  assert.equal(approveRouteFor("off_portal_caption", { jobUrl: SR_OFF_PORTAL }), "extension_first");
  assert.equal(approveRouteFor("off_portal_caption", { jobUrl: "https://boards.greenhouse.io/acme/jobs/1" }), "other"); // Greenhouse masuk jalur lain
  // label Lever dengan tautan di situs perusahaan sendiri: tidak ke ekstensi-dulu, tetap teks agen server seperti ATS publik lain
  assert.equal(approveRouteFor("lever", { jobUrl: "https://careers.example-corp.id/jobs/123" }), "server_agent"); // label Lever di situs perusahaan: agen server
  // baris persetujuan yang sudah tercatat extension (BL-018): teks ekstensi, nilai worker tidak dipercaya
  assert.equal(approveRouteFor("web", { applyChannel: "extension" }), "extension"); // kanal tercatat extension: jalur extension
  assert.equal(approveRouteFor("workable", { applyChannel: "extension" }), "extension");
  assert.equal(approveRouteFor("workable", { applyChannel: "worker" }), "server_agent"); // kanal tercatat worker: agen server
  // jalur lama tidak berubah
  for (const p of ["greenhouse", "workable", "recruitee", "breezy", "applify-uji"]) assert.equal(approveRouteFor(p), "server_agent", p); // jalur lama tidak berubah
  for (const p of ["jobstreet", "dealls", "Glints", "kalibrr"]) assert.equal(approveRouteFor(p), "extension", p); // portal login: jalur extension
  for (const p of ["web", "linkedin", "", null, undefined, 3]) assert.equal(approveRouteFor(p), "other", String(p)); // nilai tak dikenal: jalur other
});

// Teks sesudah Setujui untuk tiga ATS: ekstensi lebih dulu, CAPTCHA, langkah bila ekstensi belum siap, tanpa nama portal lain.
test("teks sesudah Setujui untuk Ashby, Lever, SmartRecruiters: ekstensi lebih dulu, CAPTCHA, langkah bila ekstensi belum siap, tanpa Dealls", () => {
  const t = AFTER_APPROVE_TEXT.extension_first; // teks yang diharapkan
  assert.equal(afterApproveText("ashby"), t); // Ashby memakai teks itu
  assert.equal(afterApproveText("off_portal_caption", { jobUrl: LEVER_OFF_PORTAL }), t); // off_portal_caption memakai teks itu lewat host tautan
  assert.match(t, /Ekstensi Browser Applify di laptopmu \(Chrome atau Edge\)/); // regex: menyebut Ekstensi Browser di laptop
  assert.match(t, /mengisi formulir, lalu mengirimnya/);
  assert.match(t, /tidak dicoba lewat server lebih dulu/); // regex: tidak dicoba lewat server lebih dulu
  assert.match(t, /CAPTCHA/); // regex: menyebut CAPTCHA
  assert.match(t, /menekan Kirim Sekarang di panel ekstensi/); // regex: pengguna menekan Kirim Sekarang
  assert.match(t, /Ekstensi harus terpasang dan tersambung; bila belum, kartunya di halaman Persetujuan menunjukkan langkah berikutnya/);
  assert.match(t, /tidak bisa ditarik/); // regex: pengiriman tidak bisa ditarik
  assert.doesNotMatch(t, /Dealls|menunggu kamu masuk|—|!/); // regex: tanpa nama portal lain, em dash, atau tanda seru
  // teks agen server tidak lagi dipakai untuk ketiganya
  assert.notEqual(afterApproveText("lever"), AFTER_APPROVE_TEXT.server_agent); // Lever tidak lagi memakai teks agen server
  assert.equal(afterApproveText("greenhouse"), AFTER_APPROVE_TEXT.server_agent); // Greenhouse tetap memakai teks agen server
  for (const text of Object.values(AFTER_APPROVE_TEXT)) assert.doesNotMatch(text, /—|!/); // semua teks bebas em dash dan tanda seru
});

// Kartu Persetujuan: tugas ekstensi yang tertahan tanpa ekstensi tetap memberi langkah Hubungkan ulang, tidak khusus satu portal.
test("kartu Persetujuan: tugas extension_apply Ashby tertahan tanpa ekstensi tetap memberi langkah Hubungkan ulang (tidak khusus Dealls)", () => {
  const view = describeAgentApply( // tampilan kartu dari baris antrean yang tertahan
    { status: "pending", job_type: "extension_apply", error_message: null, fields_filled: null, scheduled_at: "2026-12-03T10:00:00Z" } as any,
    Date.parse("2026-12-03T10:05:00Z"),
  );
  assert.equal(view.label, "Menunggu Ekstensi Browser"); // label menunggu ekstensi
  assert.equal(view.waitReason, "no_extension_seen"); // alasan tunggu: ekstensi belum terlihat
  assert.ok(NO_EXTENSION_SEEN_HINT.includes("Hubungkan ulang ekstensi")); // petunjuk Hubungkan ulang ada
  assert.doesNotMatch(`${view.label} ${view.hint} ${NO_EXTENSION_SEEN_HINT}`, /Dealls/); // tidak menyebut nama portal tertentu
});

// Kartu lowongan off-portal: ATS ekstensi-dulu berlabel Ekstensi, ATS lain tetap berlabel Agen.
test("kartu lowongan off-portal: ATS ekstensi-dulu berlabel Ekstensi, ATS lain tetap Agen", () => {
  const base = { formProvider: null, applyEmail: null, whatsappUrl: null } as const; // dasar objek tanpa formulir, email, atau WhatsApp
  const ashby = describeOffPortalChannel({
    ...base,
    applyUrl: ASHBY_OFF_PORTAL,
    channel: { channel: "public_ats", platform: "off_portal_caption", applyUrl: ASHBY_OFF_PORTAL, applyEmail: null, autoWorkerSupported: false, emailApplySupported: false, extensionSupported: true, manualOnly: false, extensionFirst: true, reason: "x" },
  });
  assert.equal(ashby.label, "Formulir ATS · Ekstensi"); // label Ekstensi
  assert.equal(ashby.tone, "extension"); // nada ekstensi
  assert.doesNotMatch(ashby.detail, /—|!|Dealls/); // detail tanpa em dash, tanda seru, atau nama portal
  const gh = describeOffPortalChannel({
    ...base,
    applyUrl: "https://boards.greenhouse.io/acme/jobs/1",
    channel: { channel: "public_ats", platform: "greenhouse", applyUrl: "https://boards.greenhouse.io/acme/jobs/1", applyEmail: null, autoWorkerSupported: true, emailApplySupported: false, extensionSupported: true, manualOnly: false, reason: "x" },
  });
  assert.equal(gh.label, "Formulir ATS · Agen"); // label Agen
});

// Pembaca-source antarmuka: modal Persetujuan, modal Lamar, halaman Lowongan, landing, dan bantuan memakai jalur ekstensi-dulu.
test("antarmuka: modal Persetujuan, modal Lamar, banner Lowongan, dan teks publik memakai jalur ekstensi-dulu", () => {
  const review = read("../src/components/ApprovalReviewModal.tsx"); // source modal Persetujuan
  assert.match(review, /afterApproveText\(request\.platform, \{ applyChannel: request\.apply_channel, jobUrl \}\)/); // regex: teks sesudah Setujui dihitung dari platform dan kanal
  assert.match(read("../src/routes/approvals.tsx"), /jobUrl=\{emailData\.jobUrls\[selectedRequest\.id\]\}/); // regex: route meneruskan tautan lowongan ke modal

  const apply = read("../src/components/AIApplyModal.tsx"); // source modal Lamar
  assert.match(apply, /const needsExtension = needsLoginExtension \|\| runsExtensionFirst\(channelInfo\);/); // regex: butuh ekstensi bila portal login atau ekstensi-dulu
  assert.match(apply, /data-testid="apply-connect-extension"/); // regex: tombol hubungkan ekstensi
  assert.match(apply, /data-testid="apply-open-job-site"/); // regex: tombol buka situs lowongan
  // teks khusus portal login (dan [UJI]) hanya untuk portal login
  assert.match(apply, /needsLoginExtension\s*\?\s*"Portal ini butuh Ekstensi Browser/); // regex: teks khusus portal login hanya untuk portal login

  const jobs = read("../src/routes/jobs.tsx"); // source halaman Lowongan
  assert.match(jobs, /needsBrowserExtension\(channel\) \|\| runsExtensionFirst\(channel\)/); // regex: banner memakai kedua pemeriksa
  assert.match(jobs, /Formulir ATS · Ekstensi/); // regex: label Ekstensi tampil

  const landing = read("../src/routes/index.tsx"); // source landing
  assert.doesNotMatch(landing, /Greenhouse, Lever, Ashby/); // regex: daftar ATS lama tidak boleh ada
  const help = read("../src/components/help/helpContent.ts"); // source konten bantuan
  assert.doesNotMatch(help, /Lowongan Greenhouse, Lever, Ashby/); // regex: kalimat lama tidak boleh ada
  assert.match(help, /Lowongan Ashby, Lever, dan SmartRecruiters juga langsung dikerjakan ekstensi/); // regex: kalimat baru harus ada
});

// Penjaga: tiap bagian kode yang diubah harus punya penanda status satu baris.
test("kode mengakui REQ-061 dengan penanda status satu baris di setiap bagian yang diubah", () => {
  for (const file of ["../src/lib/applyChannel.ts", "../src/lib/approveOutcome.ts", "../src/lib/offPortal.ts", "../src/components/AIApplyModal.tsx"]) { // daftar file yang wajib bertanda
    assert.match(read(file), /\/\/ STATUS REQ-061: DIPERBAIKI 2026-12-03 \| unit\+integrasi LOLOS \(tests\/extensionFirstAts\.test\.ts\) \| E2E BELUM/, file); // regex: penanda status berisi tanggal dan nama tes ini
  }
});

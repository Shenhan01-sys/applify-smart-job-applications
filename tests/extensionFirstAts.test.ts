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

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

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
const ASHBY_ELEVEN = "https://jobs.ashbyhq.com/ElevenLabs/9aca205e-b2bc-405b-85d6-3d2aadbe49b1/application";
const ASHBY_OFF_PORTAL = "https://jobs.ashbyhq.com/actcareers/96aed9bd-03a5-40b5-8432-0ab38e320fff";
const LEVER_AMAR = "https://jobs.lever.co/amarbank/098f68b8-1e11-492f-847e-7f7326fbaa10/apply";
const LEVER_OFF_PORTAL = "https://jobs.lever.co/amarbank/513e0476-899b-4fc1-86db-90a27a824cd8";
const SR_CERMATI = "https://jobs.smartrecruiters.com/Cermaticom/743999871360770-head-of-marketing-employee-benefit";
const SR_OFF_PORTAL = "https://jobs.smartrecruiters.com/Cermati.com/744000164124639";

const SHAPES: Array<{ name: string; platform_source: string; url: string; platform: string }> = [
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

test("daftar ATS ekstensi-dulu: tiga platform, enam host persis (salinan backend)", () => {
  assert.deepEqual(
    EXTENSION_FIRST_ATS.map((a) => [a.platform, ...a.hosts]),
    [
      ["ashby", "jobs.ashbyhq.com", "jobs.board.ashbyhq.com"],
      ["lever", "jobs.lever.co", "jobs.eu.lever.co"],
      ["smartrecruiters", "jobs.smartrecruiters.com", "careers.smartrecruiters.com"],
    ],
  );
  assert.equal(EXTENSION_FIRST_HOSTS.length, 6);
});

test("bentuk URL production: public_ats ekstensi-dulu, label 'Formulir ATS · Ekstensi', target eksekusi 'extension' lewat fungsi BL-018 yang tidak diubah", () => {
  for (const s of SHAPES) {
    const c = classifyJobChannel({ platform_source: s.platform_source, external_url: s.url, description: "Deskripsi." });
    assert.equal(c.channel, "public_ats", s.name);
    assert.equal(c.extensionFirst, true, s.name);
    assert.equal(c.autoWorkerSupported, false, s.name);
    assert.equal(c.extensionSupported, true, s.name);
    assert.equal(c.manualOnly, false, s.name);
    assert.equal(c.badgeLabel, EXTENSION_FIRST_BADGE_LABEL, s.name);
    assert.equal(c.badgeLabel, "Formulir ATS · Ekstensi", s.name);
    assert.equal(c.badgeTone, "extension", s.name);
    assert.equal(approvalDispatchTarget(c), "extension", `${s.name}: label dan kanal harus sama`);
    assert.equal(runsExtensionFirst(c), true, s.name);
    assert.equal(needsBrowserExtension(c), false, `${s.name}: bukan portal login`);
    assert.equal(notQueuedRouteForJob({ platform_source: s.platform_source, external_url: s.url }), null, `${s.name}: diantrekan ke ekstensi`);
    assert.equal(extensionFirstPlatform(s.url), s.platform, s.name);
  }
});

test("teks jalur Ashby, Lever, SmartRecruiters tidak khusus Dealls dan memberi langkah bila tanpa ekstensi", () => {
  const c = classifyJobChannel({ platform_source: "ashby", external_url: ASHBY_ELEVEN });
  assert.match(c.reason, /CAPTCHA/);
  assert.match(c.reason, /Ekstensi Browser Applify/);
  assert.match(c.reason, /khusus|laptopmu/);
  assert.match(c.reason, /Kirim Sekarang/);
  assert.match(c.reason, /Tanpa ekstensi, buka lowongannya dan lamar sendiri/);
  assert.doesNotMatch(c.reason, /Dealls|JobStreet|Glints|Kalibrr|masuk akun|login|—|!/i);
});

test("Greenhouse, Workable, Breezy, Recruitee, Google Form, dan Portal Uji tetap worker; Teamtailor (ATS publik sejak REQ-059) tidak ikut aturan ini", () => {
  const controls: Array<[string, string, string]> = [
    ["greenhouse", "https://boards.greenhouse.io/acme/jobs/1", "worker"],
    ["greenhouse", "https://job-boards.greenhouse.io/acme/jobs/4412", "worker"],
    ["workable", "https://apply.workable.com/acme/j/ABC123DEF4/", "worker"],
    ["breezy", "https://acme.breezy.hr/p/0a1b2c3d4e5f-backend-engineer", "worker"],
    ["recruitee", "https://acme.recruitee.com/o/backend-engineer", "worker"],
    ["web", "https://docs.google.com/forms/d/e/1FAIpQLSd-abc/viewform", "worker"],
    ["portal-uji", "https://applify-smart-job-applications.vercel.app/uji-portal/lamar", "worker"],
  ];
  for (const [platform_source, url, want] of controls) {
    const c = classifyJobChannel({ platform_source, external_url: url });
    assert.equal(c.extensionFirst, undefined, url);
    assert.equal(approvalDispatchTarget(c), want, url);
    assert.equal(runsExtensionFirst(c), false, url);
  }
  assert.equal(classifyJobChannel({ platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }).badgeLabel, "Formulir ATS · Agen");
  const tt = classifyJobChannel({ platform_source: "teamtailor", external_url: "https://acme.teamtailor.com/jobs/5551234-backend-engineer" });
  assert.equal(tt.extensionFirst, undefined);
  // REQ-059: Teamtailor kini ATS publik (formulir tanpa login dan tanpa CAPTCHA terlihat): agen server lebih dulu.
  assert.equal(tt.channel, "public_ats");
  assert.equal(approvalDispatchTarget(tt), "worker");
});

test("host mirip dan subdomain lain tidak lolos; label platform tanpa host Ashby, Lever, SmartRecruiters tidak cukup", () => {
  for (const url of [
    "https://jobs.lever.co.evil.test/acme/1",
    "https://lever.co/careers",
    "https://www.lever.co/careers",
    "https://app.ashbyhq.com/admin",
    "https://api.smartrecruiters.com/v1/companies/acme/postings",
    "https://notjobs.ashbyhq.com/acme/1",
    "ftp://jobs.lever.co/acme/1",
    "jobs.lever.co/acme/1",
    "",
    null,
    undefined,
    42,
  ]) {
    assert.equal(isExtensionFirstUrl(url), false, String(url));
  }
  const embedded = classifyJobChannel({ platform_source: "lever", external_url: "https://careers.example-corp.id/jobs/123" });
  assert.equal(embedded.extensionFirst, undefined);
  assert.notEqual(approvalDispatchTarget(embedded), "extension");
});

test("approveRouteFor: Ashby, Lever, SmartRecruiters menurut label atau host tautan masuk jalur extension_first; kanal tercatat extension memilih extension", () => {
  for (const p of ["ashby", "Lever", "smartrecruiters"]) assert.equal(approveRouteFor(p), "extension_first", p);
  // label off_portal_caption tidak memberi tahu jalurnya: host tautan lowongan yang menentukan
  assert.equal(approveRouteFor("off_portal_caption", { jobUrl: ASHBY_OFF_PORTAL }), "extension_first");
  assert.equal(approveRouteFor("off_portal_caption", { jobUrl: LEVER_OFF_PORTAL }), "extension_first");
  assert.equal(approveRouteFor("off_portal_caption", { jobUrl: SR_OFF_PORTAL }), "extension_first");
  assert.equal(approveRouteFor("off_portal_caption", { jobUrl: "https://boards.greenhouse.io/acme/jobs/1" }), "other");
  // label Lever dengan tautan di situs perusahaan sendiri: tidak ke ekstensi-dulu, tetap teks agen server seperti ATS publik lain
  assert.equal(approveRouteFor("lever", { jobUrl: "https://careers.example-corp.id/jobs/123" }), "server_agent");
  // baris persetujuan yang sudah tercatat extension (BL-018): teks ekstensi, nilai worker tidak dipercaya
  assert.equal(approveRouteFor("web", { applyChannel: "extension" }), "extension");
  assert.equal(approveRouteFor("workable", { applyChannel: "extension" }), "extension");
  assert.equal(approveRouteFor("workable", { applyChannel: "worker" }), "server_agent");
  // jalur lama tidak berubah
  for (const p of ["greenhouse", "workable", "recruitee", "breezy", "applify-uji"]) assert.equal(approveRouteFor(p), "server_agent", p);
  for (const p of ["jobstreet", "dealls", "Glints", "kalibrr"]) assert.equal(approveRouteFor(p), "extension", p);
  for (const p of ["web", "linkedin", "", null, undefined, 3]) assert.equal(approveRouteFor(p), "other", String(p));
});

test("teks sesudah Setujui untuk Ashby, Lever, SmartRecruiters: ekstensi lebih dulu, CAPTCHA, langkah bila ekstensi belum siap, tanpa Dealls", () => {
  const t = AFTER_APPROVE_TEXT.extension_first;
  assert.equal(afterApproveText("ashby"), t);
  assert.equal(afterApproveText("off_portal_caption", { jobUrl: LEVER_OFF_PORTAL }), t);
  assert.match(t, /Ekstensi Browser Applify di laptopmu \(Chrome atau Edge\)/);
  assert.match(t, /mengisi formulir, lalu mengirimnya/);
  assert.match(t, /tidak dicoba lewat server lebih dulu/);
  assert.match(t, /CAPTCHA/);
  assert.match(t, /menekan Kirim Sekarang di panel ekstensi/);
  assert.match(t, /Ekstensi harus terpasang dan tersambung; bila belum, kartunya di halaman Persetujuan menunjukkan langkah berikutnya/);
  assert.match(t, /tidak bisa ditarik/);
  assert.doesNotMatch(t, /Dealls|menunggu kamu masuk|—|!/);
  // teks agen server tidak lagi dipakai untuk ketiganya
  assert.notEqual(afterApproveText("lever"), AFTER_APPROVE_TEXT.server_agent);
  assert.equal(afterApproveText("greenhouse"), AFTER_APPROVE_TEXT.server_agent);
  for (const text of Object.values(AFTER_APPROVE_TEXT)) assert.doesNotMatch(text, /—|!/);
});

test("kartu Persetujuan: tugas extension_apply Ashby tertahan tanpa ekstensi tetap memberi langkah Hubungkan ulang (tidak khusus Dealls)", () => {
  const view = describeAgentApply(
    { status: "pending", job_type: "extension_apply", error_message: null, fields_filled: null, scheduled_at: "2026-12-03T10:00:00Z" } as any,
    Date.parse("2026-12-03T10:05:00Z"),
  );
  assert.equal(view.label, "Menunggu Ekstensi Browser");
  assert.equal(view.waitReason, "no_extension_seen");
  assert.ok(NO_EXTENSION_SEEN_HINT.includes("Hubungkan ulang ekstensi"));
  assert.doesNotMatch(`${view.label} ${view.hint} ${NO_EXTENSION_SEEN_HINT}`, /Dealls/);
});

test("kartu lowongan off-portal: ATS ekstensi-dulu berlabel Ekstensi, ATS lain tetap Agen", () => {
  const base = { formProvider: null, applyEmail: null, whatsappUrl: null } as const;
  const ashby = describeOffPortalChannel({
    ...base,
    applyUrl: ASHBY_OFF_PORTAL,
    channel: { channel: "public_ats", platform: "off_portal_caption", applyUrl: ASHBY_OFF_PORTAL, applyEmail: null, autoWorkerSupported: false, emailApplySupported: false, extensionSupported: true, manualOnly: false, extensionFirst: true, reason: "x" },
  });
  assert.equal(ashby.label, "Formulir ATS · Ekstensi");
  assert.equal(ashby.tone, "extension");
  assert.doesNotMatch(ashby.detail, /—|!|Dealls/);
  const gh = describeOffPortalChannel({
    ...base,
    applyUrl: "https://boards.greenhouse.io/acme/jobs/1",
    channel: { channel: "public_ats", platform: "greenhouse", applyUrl: "https://boards.greenhouse.io/acme/jobs/1", applyEmail: null, autoWorkerSupported: true, emailApplySupported: false, extensionSupported: true, manualOnly: false, reason: "x" },
  });
  assert.equal(gh.label, "Formulir ATS · Agen");
});

test("antarmuka: modal Persetujuan, modal Lamar, banner Lowongan, dan teks publik memakai jalur ekstensi-dulu", () => {
  const review = read("../src/components/ApprovalReviewModal.tsx");
  assert.match(review, /afterApproveText\(request\.platform, \{ applyChannel: request\.apply_channel, jobUrl \}\)/);
  assert.match(read("../src/routes/approvals.tsx"), /jobUrl=\{emailData\.jobUrls\[selectedRequest\.id\]\}/);

  const apply = read("../src/components/AIApplyModal.tsx");
  assert.match(apply, /const needsExtension = needsLoginExtension \|\| runsExtensionFirst\(channelInfo\);/);
  assert.match(apply, /data-testid="apply-connect-extension"/);
  assert.match(apply, /data-testid="apply-open-job-site"/);
  // teks khusus portal login (dan [UJI]) hanya untuk portal login
  assert.match(apply, /needsLoginExtension\s*\?\s*"Portal ini butuh Ekstensi Browser/);

  const jobs = read("../src/routes/jobs.tsx");
  assert.match(jobs, /needsBrowserExtension\(channel\) \|\| runsExtensionFirst\(channel\)/);
  assert.match(jobs, /Formulir ATS · Ekstensi/);

  const landing = read("../src/routes/index.tsx");
  assert.doesNotMatch(landing, /Greenhouse, Lever, Ashby/);
  const help = read("../src/components/help/helpContent.ts");
  assert.doesNotMatch(help, /Lowongan Greenhouse, Lever, Ashby/);
  assert.match(help, /Lowongan Ashby, Lever, dan SmartRecruiters juga langsung dikerjakan ekstensi/);
});

test("kode mengakui REQ-061 dengan penanda status satu baris di setiap bagian yang diubah", () => {
  for (const file of ["../src/lib/applyChannel.ts", "../src/lib/approveOutcome.ts", "../src/lib/offPortal.ts", "../src/components/AIApplyModal.tsx"]) {
    assert.match(read(file), /\/\/ STATUS REQ-061: DIPERBAIKI 2026-12-03 \| unit\+integrasi LOLOS \(tests\/extensionFirstAts\.test\.ts\) \| E2E BELUM/, file);
  }
});

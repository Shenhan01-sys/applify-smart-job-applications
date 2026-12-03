import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalDispatchTarget, classifyJobChannel, needsBrowserExtension } from "../src/lib/applyChannel.ts";
import { notQueuedRouteForJob } from "../src/lib/approveOutcome.ts";

/**
 * BL-018 (kambuh 3 Desember 2026): modal menulis "Portal · Butuh Ekstensi" untuk Dealls, tetapi baris persetujuan pending
 * tercatat apply_channel = 'worker'. Itu nilai bawaan kolom di database; backend kini menulis kanal sejak persetujuan dibuat
 * (backend/tests/approval-channel-create.test.ts). Di sisi antarmuka, label dan kanal harus berasal dari satu klasifikasi:
 * label "Portal · Butuh Ekstensi" berarti target "extension", selalu.
 *
 * Bentuk baris asli: lowongan 32f715e9 (Dealls, QA Engineer [Internship for maternity leave], PT Artra Intra Teknologi).
 */
const ARTRA_JOB = {
  id: "32f715e9-4878-4dcf-89f0-f56b809313b0",
  platform_source: "dealls",
  external_url: "https://dealls.com/loker/qa-engineer-internship-for-maternity~pt-artra-intra-teknologi",
  description: "QA Engineer [Internship for maternity leave] — PT Artra Intra Teknologi",
};

test("baris Dealls Artra: label 'Portal · Butuh Ekstensi' dan target eksekusi 'extension' dari satu klasifikasi", () => {
  const c = classifyJobChannel(ARTRA_JOB);
  assert.equal(c.badgeLabel, "Portal · Butuh Ekstensi");
  assert.equal(c.channel, "auth_portal");
  assert.equal(needsBrowserExtension(c), true);
  assert.equal(approvalDispatchTarget(c), "extension");
  assert.equal(notQueuedRouteForJob(ARTRA_JOB), null, "diantrekan ke ekstensi, bukan jalur tanpa antrean");
});

test("label 'Portal · Butuh Ekstensi' selalu 'extension'; ATS publik 'worker'; LinkedIn 'manual'; email 'email_direct'", () => {
  const table: Array<[string, Record<string, unknown>, string]> = [
    ["dealls", ARTRA_JOB, "extension"],
    ["jobstreet", { platform_source: "jobstreet", external_url: "https://id.jobstreet.com/id/job/95902222" }, "extension"],
    ["glints", { platform_source: "glints", external_url: "https://glints.com/id/opportunities/jobs/x/123" }, "extension"],
    ["greenhouse", { platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }, "worker"],
    ["linkedin", { platform_source: "linkedin", external_url: "https://www.linkedin.com/jobs/view/1" }, "manual"],
    ["email", { platform_source: "web", external_url: null, description: "Kirim CV ke hrd@artra.example.id" }, "email_direct"],
  ];
  for (const [name, job, want] of table) {
    const c = classifyJobChannel(job);
    assert.equal(approvalDispatchTarget(c), want, name);
    if (c.badgeLabel === "Portal · Butuh Ekstensi") assert.equal(approvalDispatchTarget(c), "extension", `${name}: label dan kanal harus sama`);
  }
});

test("notQueuedRouteForJob tetap sama: hanya manual dan email_direct yang tidak diantre", () => {
  assert.equal(notQueuedRouteForJob({ platform_source: "linkedin", external_url: "https://www.linkedin.com/jobs/view/1" }), "manual");
  assert.equal(notQueuedRouteForJob({ platform_source: "web", description: "Kirim CV ke hrd@artra.example.id" }), "email_direct");
  assert.equal(notQueuedRouteForJob({ platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }), null);
});

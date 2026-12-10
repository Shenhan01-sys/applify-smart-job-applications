// TES konsistensi label kanal dengan target eksekusi persetujuan: label "Portal · Butuh Ekstensi" harus selalu berarti target extension.
// Menguji: src/lib/applyChannel.ts (classifyJobChannel, approvalDispatchTarget, needsBrowserExtension) dan src/lib/approveOutcome.ts (notQueuedRouteForJob).
// Jenis: unit. Cara jalan: `node --test tests/applyChannelDispatch.test.ts`. Bug yang dicegah: modal menulis butuh ekstensi, tetapi baris persetujuan tercatat kanal worker.
// Padanan Laravel: tes bahwa dua tempat yang memakai aturan sama (label dan routing) selalu sejalan, seperti satu enum untuk dua keluaran.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { approvalDispatchTarget, classifyJobChannel, needsBrowserExtension } from "../src/lib/applyChannel.ts"; // klasifikasi dan penentu target
import { notQueuedRouteForJob } from "../src/lib/approveOutcome.ts"; // penentu rute yang tidak diantre

/**
 * BL-018 (kambuh 3 Desember 2026): modal menulis "Portal · Butuh Ekstensi" untuk Dealls, tetapi baris persetujuan pending
 * tercatat apply_channel = 'worker'. Itu nilai bawaan kolom di database; backend kini menulis kanal sejak persetujuan dibuat
 * (backend/tests/approval-channel-create.test.ts). Di sisi antarmuka, label dan kanal harus berasal dari satu klasifikasi:
 * label "Portal · Butuh Ekstensi" berarti target "extension", selalu.
 *
 * Bentuk baris asli: lowongan 32f715e9 (Dealls, QA Engineer [Internship for maternity leave], PT Artra Intra Teknologi).
 */
// Data lowongan asli yang disamarkan: Dealls, QA Engineer magang.
const ARTRA_JOB = {
  id: "32f715e9-4878-4dcf-89f0-f56b809313b0",
  platform_source: "dealls",
  external_url: "https://dealls.com/loker/qa-engineer-internship-for-maternity~pt-artra-intra-teknologi",
  description: "QA Engineer [Internship for maternity leave] — PT Artra Intra Teknologi",
};

// Yang dijamin: label dan target eksekusi berasal dari satu klasifikasi.
test("baris Dealls Artra: label 'Portal · Butuh Ekstensi' dan target eksekusi 'extension' dari satu klasifikasi", () => {
  const c = classifyJobChannel(ARTRA_JOB); // klasifikasi baris Dealls
  assert.equal(c.badgeLabel, "Portal · Butuh Ekstensi"); // label butuh ekstensi
  assert.equal(c.channel, "auth_portal"); // kanal portal login
  assert.equal(needsBrowserExtension(c), true); // butuh ekstensi
  assert.equal(approvalDispatchTarget(c), "extension"); // target eksekusi extension
  assert.equal(notQueuedRouteForJob(ARTRA_JOB), null, "diantrekan ke ekstensi, bukan jalur tanpa antrean"); // diantre ke ekstensi, tidak lewat jalur tanpa antrean
});

// Yang dijamin: label butuh ekstensi selalu extension; ATS publik worker; LinkedIn manual; email email_direct.
test("label 'Portal · Butuh Ekstensi' selalu 'extension'; ATS publik 'worker'; LinkedIn 'manual'; email 'email_direct'", () => {
  const table: Array<[string, Record<string, unknown>, string]> = [ // tabel kasus: nama, data lowongan, target yang diharapkan
    ["dealls", ARTRA_JOB, "extension"],
    ["jobstreet", { platform_source: "jobstreet", external_url: "https://id.jobstreet.com/id/job/95902222" }, "extension"],
    ["glints", { platform_source: "glints", external_url: "https://glints.com/id/opportunities/jobs/x/123" }, "extension"],
    ["greenhouse", { platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }, "worker"],
    ["linkedin", { platform_source: "linkedin", external_url: "https://www.linkedin.com/jobs/view/1" }, "manual"],
    ["email", { platform_source: "web", external_url: null, description: "Kirim CV ke hrd@artra.example.id" }, "email_direct"],
  ];
  for (const [name, job, want] of table) { // ulangi untuk tiap kasus
    const c = classifyJobChannel(job); // klasifikasi
    assert.equal(approvalDispatchTarget(c), want, name); // target sama dengan harapan
    if (c.badgeLabel === "Portal · Butuh Ekstensi") assert.equal(approvalDispatchTarget(c), "extension", `${name}: label dan kanal harus sama`); // bila label butuh ekstensi, target wajib extension
  }
});

// Yang dijamin: hanya manual dan email_direct yang tidak diantre.
test("notQueuedRouteForJob tetap sama: hanya manual dan email_direct yang tidak diantre", () => {
  assert.equal(notQueuedRouteForJob({ platform_source: "linkedin", external_url: "https://www.linkedin.com/jobs/view/1" }), "manual"); // LinkedIn: manual
  assert.equal(notQueuedRouteForJob({ platform_source: "web", description: "Kirim CV ke hrd@artra.example.id" }), "email_direct"); // email di deskripsi: email_direct
  assert.equal(notQueuedRouteForJob({ platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }), null); // Greenhouse: null (tetap diantre)
});

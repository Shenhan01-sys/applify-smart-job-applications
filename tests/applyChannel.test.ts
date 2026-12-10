// TES klasifikasi kanal lamaran lowongan: situs karier (ATS), portal login (butuh ekstensi), LinkedIn manual, email, dan Portal Uji.
// Menguji: src/lib/applyChannel.ts (classifyJobChannel, isTestPortalUrl, needsBrowserExtension) dan src/lib/agentApplyStatus.ts. Jenis: unit.
// Cara jalan: `node --test tests/applyChannel.test.ts`. Konsep: URL lowongan menentukan siapa yang mengisi formulir (agen worker, ekstensi browser, manual, atau email).
// Aturan harus sama dengan backend; tes ini menjaga sisi frontend. Padanan Laravel: tes strategi/factory yang memilih kanal dari data.
import test from "node:test"; // `test` (default export) = satu kasus uji node:test
import assert from "node:assert/strict"; // assert strict
import { classifyJobChannel, isTestPortalUrl, needsBrowserExtension } from "../src/lib/applyChannel.ts"; // pengklasifikasi kanal dan penentu kebutuhan ekstensi
import { describeAgentApply, describeLogOutcome } from "../src/lib/agentApplyStatus.ts"; // penjelas hasil agen untuk alasan berhenti

// Yang dijamin: situs karier perusahaan, LinkedIn manual, portal ekstensi, dan email Gmail diklasifikasi benar.
test("classifyJobChannel frontend: situs karier perusahaan, LinkedIn manual-only, Portal ekstensi, dan Email Gmail", () => {
  const gh = classifyJobChannel({ platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }); // lowongan Greenhouse (ATS publik)
  assert.equal(gh.channel, "public_ats"); // kanal public_ats
  assert.equal(gh.badgeLabel, "Formulir ATS · Agen"); // label lencana
  assert.equal(gh.autoWorkerSupported, true); // worker otomatis didukung
  assert.match(gh.reason, /Situs karier perusahaan/); // alasan menyebut situs karier perusahaan
  assert.doesNotMatch(gh.reason, /ATS publik/); // tidak memakai istilah lama "ATS publik"

  const li = classifyJobChannel({ platform_source: "linkedin", external_url: "https://www.linkedin.com/jobs/view/999" }); // lowongan LinkedIn
  assert.equal(li.manualOnly, true); // hanya manual
  assert.equal(li.extensionSupported, false); // ekstensi tidak didukung
  assert.equal(li.autoWorkerSupported, false); // worker tidak didukung
  assert.equal(li.badgeLabel, "LinkedIn Manual"); // label LinkedIn Manual

  const ks = classifyJobChannel({ platform_source: "kalibrr", external_url: "https://www.kalibrr.com/c/acme/jobs/1" }); // lowongan Kalibrr (portal login)
  assert.equal(ks.channel, "auth_portal"); // kanal auth_portal
  assert.equal(ks.extensionSupported, true); // ekstensi didukung
  assert.equal(ks.badgeLabel, "Portal · Butuh Ekstensi"); // label butuh ekstensi
  assert.equal(needsBrowserExtension(ks), true); // butuh ekstensi browser
  assert.match(ks.reason, /khusus laptop \(Chrome atau Edge\)/); // alasan: khusus laptop Chrome atau Edge
  assert.match(ks.reason, /tidak bisa dipasang di HP/i); // tidak bisa dipasang di HP
  assert.match(ks.reason, /mengirimnya sesudah kamu menyetujui/); // ekstensi mengirim setelah pengguna menyetujui
  assert.match(ks.reason, /CAPTCHA/); // menyebut CAPTCHA
  assert.match(ks.reason, /situs karier perusahaan/); // menyarankan situs karier perusahaan
  assert.doesNotMatch(ks.reason, /\[UJI\]|ATS publik/); // tanpa teks internal [UJI] dan istilah lama
  assert.equal(needsBrowserExtension(gh), false); // ATS publik tidak butuh ekstensi

  // Domain lama Kalibrr (.id) sama dengan backend EXTENSION_LOGIN_PORTAL_DOMAINS: portal ekstensi, bukan web luar.
  const kid = classifyJobChannel({ platform_source: "other", external_url: "https://www.kalibrr.id/c/acme/jobs/1" }); // domain lama Kalibrr (.id) tetap portal ekstensi
  assert.equal(kid.channel, "auth_portal"); // auth_portal
  assert.equal(kid.extensionSupported, true); // ekstensi didukung
  // Samakan dengan backend: label platform_source ATS tidak boleh menimpa URL portal login ke worker.
  const mismatched = classifyJobChannel({ platform_source: "greenhouse", external_url: "https://id.jobstreet.com/id/job/96011760" }); // label ATS tidak boleh menimpa URL portal login
  assert.equal(mismatched.channel, "auth_portal"); // tetap auth_portal
  assert.equal(mismatched.autoWorkerSupported, false); // worker tidak dipakai
  const fake = classifyJobChannel({ platform_source: "other", external_url: "https://kalibrr.id.evil.test/jobs/1" }); // domain tiruan (kalibrr.id.evil.test) bukan portal
  assert.notEqual(fake.channel, "auth_portal"); // bukan auth_portal

  const em = classifyJobChannel({ // lowongan dengan email di deskripsi
    platform_source: "dealls",
    external_url: "https://dealls.com/loker/be",
    description: "Kirim lamaran ke recruit@acme.id",
  });
  assert.equal(em.channel, "email_direct"); // kanal email_direct
  assert.equal(em.applyEmail, "recruit@acme.id"); // alamat email diambil dari deskripsi
  assert.equal(em.badgeLabel, "Email Gmail"); // label Email Gmail
});

// Yang dijamin: alasan berhenti baru (login, captcha, AI dilarang, ditutup, domain luar) tampil jujur tanpa merusak kasus lama.
test("describeLogOutcome & describeAgentApply: alasan baru Stage 1 tampil jujur tanpa mematahkan kasus lama", () => {
  for (const [reason, expected] of [ // lima pasangan alasan dan pola teks yang diharapkan
    ["auth_required", /login|masuk/i],
    ["captcha_blocked", /CAPTCHA/i],
    ["ai_prohibited", /melarang penggunaan AI/i],
    ["closed_posting", /ditutup/i],
    ["external_redirect", /domain eksternal/i],
  ] as const) {
    const view = describeLogOutcome({ log_status: "incomplete", reason }); // hasil log tiap alasan
    assert.ok(view); // hasil ada
    assert.equal(view.tone, "manual"); // nada manual
    assert.match(view.label, expected); // label sesuai alasan

    const agentView = describeAgentApply({ status: "completed", fields_filled: 0, log_status: "incomplete", reason }); // tampilan kartu agen untuk alasan sama
    assert.match(agentView.label, expected); // label sama
  }
});

// Yang dijamin: Portal Uji Applify diisi worker (bukan ekstensi); host mirip dan host luar diperlakukan benar.
test("Portal Uji Applify: diisi worker, bukan ekstensi, dan tidak memakai teks 'lebih andal menggunakan Ekstensi'", () => {
  const uji = classifyJobChannel({ platform_source: "uji", external_url: "https://applify-smart-job-applications.vercel.app/uji-portal" }); // lowongan portal uji
  assert.equal(uji.autoWorkerSupported, true); // worker mendukung
  assert.equal(uji.extensionSupported, false); // ekstensi tidak
  assert.equal(uji.manualOnly, false); // bukan manual
  assert.equal(needsBrowserExtension(uji), false); // tanpa ekstensi
  assert.equal(uji.badgeLabel, "Portal Uji Applify"); // label Portal Uji Applify
  assert.doesNotMatch(uji.reason, /Ekstensi Browser Chrome\/Edge untuk pengisian/); // tidak memakai teks "lebih andal menggunakan Ekstensi"
  assert.match(uji.reason, /tidak diteruskan ke perusahaan/); // alasan: tidak diteruskan ke perusahaan
  assert.equal(isTestPortalUrl("https://applify-smart-job-applications.vercel.app/uji-portal?x=1"), true); // URL portal uji dengan query tetap dikenali
  // Halaman lain di host yang sama dan host mirip bukan portal uji.
  assert.equal(isTestPortalUrl("https://applify-smart-job-applications.vercel.app/jobs"), false); // halaman lain di host yang sama bukan portal uji
  assert.equal(isTestPortalUrl("https://applify-smart-job-applications.vercel.app.evil.test/uji-portal"), false); // host mirip (evil) bukan portal uji
  // Host luar EXTENSION_HOST_DOMAINS (J5-02): jujur tidak didukung ekstensi, arahkan manual.
  const other = classifyJobChannel({ platform_source: "other", external_url: "https://careers.acme.example/apply" }); // situs luar yang tidak terdaftar
  assert.equal(other.extensionSupported, false); // ekstensi tidak didukung
  assert.equal(other.badgeLabel, "Situs Web · Manual"); // label situs web manual
  assert.equal(other.badgeTone, "manual"); // nada manual
  assert.match(other.reason, /lamar manual/i); // alasan menyebut lamar manual

  // Host ATS terdaftar di EXTENSION_HOST_DOMAINS (mis. Pinpoint; Teamtailor sudah ATS publik sejak REQ-059) tetap didukung ekstensi.
  const tt = classifyJobChannel({ platform_source: "other", external_url: "https://acme.pinpointhq.com/en/postings/6fc547ee-7139-41eb-92c8-add28d89e8c5" }); // ATS terdaftar (Pinpoint) tetap didukung ekstensi
  assert.equal(tt.channel, "external_web");
  assert.equal(tt.extensionSupported, true); // ekstensi didukung
  assert.equal(tt.badgeLabel, "Situs Web · Ekstensi"); // label situs web ekstensi
  assert.match(tt.reason, /Ekstensi Browser/); // alasan menyebut ekstensi

  // Portal login yang belum ada di manifest ekstensi (mis. Indeed) tidak menjanjikan ekstensi.
  const indeed = classifyJobChannel({ platform_source: "indeed", external_url: "https://id.indeed.com/viewjob?jk=abc" }); // portal login tanpa dukungan ekstensi (Indeed)
  assert.equal(indeed.channel, "auth_portal"); // auth_portal
  assert.equal(indeed.extensionSupported, false); // ekstensi tidak didukung
  assert.equal(indeed.badgeLabel, "Portal · Manual"); // label portal manual
  assert.equal(needsBrowserExtension(indeed), false); // tidak menjanjikan ekstensi
});

// Yang dijamin: portal login menjelaskan butuh ekstensi khusus laptop dan mengarahkan ke situs karier; LinkedIn tidak butuh ekstensi.
test("portal login menjelaskan butuh ekstensi khusus laptop dan mengarahkan ke situs karier perusahaan; LinkedIn manual-only tidak butuh ekstensi", () => {
  for (const url of ["https://www.jobstreet.com/id/job/1", "https://glints.com/id/opportunities/jobs/1", "https://www.kalibrr.com/c/a/jobs/1", "https://dealls.com/loker/1"]) { // empat portal login
    const c = classifyJobChannel({ external_url: url }); // klasifikasi
    assert.equal(c.channel, "auth_portal", url); // auth_portal
    assert.equal(needsBrowserExtension(c), true, url); // butuh ekstensi
    assert.doesNotMatch(c.reason, /\[UJI\]|ATS publik|—|!/); // alasan tanpa teks internal, em dash, atau tanda seru
  }
  const li = classifyJobChannel({ platform_source: "linkedin", external_url: "https://www.linkedin.com/jobs/view/999" }); // LinkedIn
  assert.equal(needsBrowserExtension(li), false); // tidak butuh ekstensi
});

// Yang dijamin: ATS korporasi kompleks (Workday, iCIMS, Taleo, SuccessFactors) ditandai eksperimental dengan saran manual.
test("E2E-07: ATS korporasi kompleks (Workday/iCIMS/Taleo/SuccessFactors) ditandai eksperimental dengan saran manual", () => {
  for (const url of [ // lima URL contoh
    "https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/SWE_1",
    "https://careers-acme.icims.com/jobs/1234/job",
    "https://acme.taleo.net/careersection/ex/jobdetail.ftl?job=123",
    "https://jobs.successfactors.com/career?company=acme",
    "https://career5.successfactors.eu/career?company=acme",
  ]) {
    const res = classifyJobChannel({ external_url: url }); // klasifikasi
    assert.equal(res.extensionSupported, true, url); // ekstensi didukung
    assert.equal(res.experimentalExtension, true, url); // ditandai eksperimental
    assert.match(res.badgeLabel, /Eksperimental/); // label menyebut eksperimental
    assert.match(res.reason, /eksperimental/i); // alasan menyebut eksperimental
    assert.match(res.reason, /manual/i); // alasan menyarankan manual
  }
});

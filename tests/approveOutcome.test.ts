// TES teks dan rute sesudah tombol Setujui: jalur kirim (agen server, ekstensi, manual, email) dan toast yang jujur.
// Menguji: src/lib/approveOutcome.ts (approveRouteFor, afterApproveText, approvedToast, notQueuedRouteFrom/ForJob, teks konstanta),
// src/lib/extensionConsent.ts, serta teks ApprovalReviewModal.tsx, HitlTrack.tsx, AIApplyModal.tsx, approvals.tsx, agentApplyStatus.ts, emailApplyService.ts.
// Jenis: unit + pembacaan teks. Cara jalan: `node --test tests/approveOutcome.test.ts`.
// Konsep: setelah pengguna menyetujui, backend memilih rute (worker, ekstensi, manual, email); layar tidak boleh menjanjikan hal yang tidak terjadi.
// Padanan Laravel: tes pesan flash session sesudah aksi controller; balasan JSON backend dimodelkan sebagai objek konstanta.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source
// Teks dan fungsi penentu pesan serta rute sesudah Setujui.
import {
  AFTER_APPROVE_TEXT,
  EMAIL_APPROVED_TOAST,
  MANUAL_APPROVED_TOAST,
  NOT_QUEUED_HEADING,
  NOT_QUEUED_TEXT,
  QUEUED_APPROVED_TOAST,
  UNQUEUED_APPROVED_TOAST,
  afterApproveText,
  approveRouteFor,
  approvedToast,
  notQueuedRouteForJob,
  notQueuedRouteFrom,
} from "../src/lib/approveOutcome.ts";
// Teks toast saat izin ekstensi diperlukan.
import { EXTENSION_CONSENT_REQUIRED_TOAST } from "../src/lib/extensionConsent.ts";

// Yang dijamin: rute kirim dipilih dari platform persetujuan (nilai nyata di kolom platform approval_requests).
test("jalur kirim dari platform persetujuan (nilai nyata di approval_requests.platform)", () => {
  for (const p of ["greenhouse", "Workable", "breezy", "applify-uji"]) assert.equal(approveRouteFor(p), "server_agent", p); // ATS publik: agen server
  // REQ-061 (3 Des 2026): Ashby, Lever, SmartRecruiters langsung ke ekstensi (tests/extensionFirstAts.test.ts).
  for (const p of ["ashby", "Lever", "smartrecruiters"]) assert.equal(approveRouteFor(p), "extension_first", p); // Ashby, Lever, SmartRecruiters: langsung ke ekstensi
  for (const p of ["jobstreet", "dealls", "Glints", "kalibrr"]) assert.equal(approveRouteFor(p), "extension", p); // portal login: ekstensi
  for (const p of ["web", "linkedin", "LinkedIn", "e2e-mock", "", null, undefined, 3]) assert.equal(approveRouteFor(p), "other", String(p)); // platform lain, kosong, null, undefined, angka: other
});

// Yang dijamin: teks sesudah Setujui jujur per jalur: agen server mengirim sendiri; ekstensi mengirim sendiri dan berhenti hanya bila perlu.
test("teks sesudah Setujui: agen server mengirim sendiri, ekstensi mengirim sendiri dan berhenti hanya bila perlu, lainnya tetap jujur", () => {
  assert.match(afterApproveText("greenhouse"), /menekan kirim/); // agen server menekan kirim
  assert.match(afterApproveText("greenhouse"), /tidak bisa ditarik/); // lamaran tidak bisa ditarik
  assert.match(afterApproveText("jobstreet"), /mengisi formulir dan mengirimnya/); // ekstensi mengisi formulir dan mengirimnya
  assert.match(afterApproveText("jobstreet"), /CAPTCHA/); // menyebut CAPTCHA
  assert.match(afterApproveText("jobstreet"), /menekan Kirim Sekarang di panel ekstensi/); // menyebut tombol Kirim Sekarang di panel ekstensi
  assert.doesNotMatch(afterApproveText("jobstreet"), /berhenti sebelum kirim/); // tidak memakai kalimat "berhenti sebelum kirim"
  assert.match(afterApproveText("jobstreet"), /laptop/); // menyebut laptop
  assert.match(afterApproveText("web"), /tidak bisa ditarik/); // jalur lain tetap menyebut tidak bisa ditarik
  for (const t of Object.values(AFTER_APPROVE_TEXT)) assert.doesNotMatch(t, /—|!/); // semua teks tanpa em dash dan tanda seru
});

// OTO-11 (1 Desember 2026): teks lama "menunggu kamu masuk ke akun pelamar" salah untuk Dealls dan sesi yang sudah masuk,
// dan teks agen server tidak menyebut pengalihan ke ekstensi sesudah CAPTCHA (backend cfab778).
// Yang dijamin: login disebut bersyarat untuk jalur ekstensi; jalur agen server menyebut pengalihan ke ekstensi sesudah CAPTCHA.
test("OTO-11: login disebut bersyarat untuk jalur ekstensi, dan jalur agen server menyebut pengalihan sesudah CAPTCHA", () => {
  for (const p of ["dealls", "jobstreet", "glints", "kalibrr"]) { // empat portal login
    const t = afterApproveText(p); // teks sesudah Setujui untuk portal itu
    assert.doesNotMatch(t, /menunggu kamu masuk ke akun pelamar, lalu/, p); // kalimat lama yang salah tidak ada
    assert.match(t, /Bila situs meminta kamu masuk ke akun pelamar dan kamu belum masuk/, p); // kalimat bersyarat: bila situs meminta masuk dan belum masuk
  }
  assert.match(afterApproveText("workable"), /pernah menahan agen dengan CAPTCHA, persetujuan berikutnya dikerjakan Ekstensi Browser/); // Workable: bila pernah ditahan CAPTCHA, persetujuan berikutnya lewat ekstensi
  const awaitingLogin = readFileSync(new URL("../src/lib/agentApplyStatus.ts", import.meta.url), "utf8"); // baca source penjelas status agen
  assert.doesNotMatch(awaitingLogin, /tanpa mengirim otomatis/); // kalimat lama tidak ada
  assert.match(awaitingLogin, /lanjut mengisi formulir lalu mengirimnya sesuai persetujuanmu/); // kalimat baru: lanjut mengisi lalu mengirim sesuai persetujuan
  for (const t of Object.values(AFTER_APPROVE_TEXT)) assert.doesNotMatch(t, /—|!/); // semua teks tanpa em dash dan tanda seru
});

// Yang dijamin: modal Persetujuan memakai teks per jalur dan tanpa em dash.
test("modal Persetujuan memakai teks per jalur dan tanpa em dash", () => {
  const src = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8"); // baca source modal
  assert.match(src, /data-testid="real-submit-warning">\s*\{afterApproveText\(request\.platform, \{ applyChannel: request\.apply_channel, jobUrl \}\)\}/); // peringatan kirim nyata memakai afterApproveText dengan platform, kanal, dan URL
  assert.doesNotMatch(src, /Edit dulu bila perlu —/); // kalimat lama dengan em dash sudah tidak ada
});

// Yang dijamin: di layar sempit penanda langkah menulis "Langkah N dari 5"; modal AI hanya punya satu aksi utama di footer.
test("HitlTrack di layar sempit memberi Langkah N dari 5; modal AI hanya punya satu aksi utama di footer", () => {
  const track = readFileSync(new URL("../src/components/HitlTrack.tsx", import.meta.url), "utf8"); // baca source HitlTrack
  assert.match(track, /Langkah \{current \+ 1\} dari \{STEPS\.length\}/); // teks langkah berjalan
  assert.match(track, /STATUS_TERM\.waitingTurn/); // memakai istilah status antre
  assert.doesNotMatch(track, /label: "Antrean"/); // label lama "Antrean" sudah tidak ada
  const modal = readFileSync(new URL("../src/components/AIApplyModal.tsx", import.meta.url), "utf8"); // baca source modal AI
  const footer = modal.slice(modal.indexOf('<div className="flex flex-wrap items-center gap-3">'), modal.indexOf('<p id="apply-fill-hint"')); // ambil bagian footer sebelum petunjuk isi formulir
  assert.doesNotMatch(footer, /Isi Formulir Saja/); // tombol Isi Formulir Saja tidak ada di footer itu
  assert.match(modal.slice(modal.indexOf('<p id="apply-fill-hint"')), /onClick=\{handleAutoApply\}/); // aksi utama menjalankan handleAutoApply
});

// ---- E2E-01: jawaban approve queued false (LinkedIn, email langsung) ---------------------------------

// Bentuk jawaban nyata backend/api/routes/approval.ts.
const MANUAL_RESPONSE = { success: true, queue_job_id: null, apply_channel: "manual", queued: false, manual_only: true };
const EMAIL_RESPONSE = { success: true, queue_job_id: null, apply_channel: "email_direct", queued: false };
const QUEUED_RESPONSE = { success: true, queue_job_id: "q-1", apply_channel: "worker" };
const CONSENT_RESPONSE = { success: true, queue_job_id: null, apply_channel: "extension", extension_consent_required: true };

// Yang dijamin: manual_only dan email_direct dikenali; antrean dan izin ekstensi bukan jalur tanpa antrean.
test("jawaban approve: manual_only dan email_direct dikenali, antrean dan izin ekstensi bukan jalur tanpa antrean", () => {
  assert.equal(notQueuedRouteFrom(MANUAL_RESPONSE), "manual"); // jawaban manual
  assert.equal(notQueuedRouteFrom({ apply_channel: "manual" }), "manual"); // hanya kanal manual
  assert.equal(notQueuedRouteFrom({ manual_only: true }), "manual"); // hanya penanda manual_only
  assert.equal(notQueuedRouteFrom(EMAIL_RESPONSE), "email_direct"); // jawaban email
  for (const r of [QUEUED_RESPONSE, CONSENT_RESPONSE, { apply_channel: "extension", queued: true }, {}, null, undefined, "manual", 3]) { // jawaban lain, kosong, atau bukan objek menghasilkan null
    assert.equal(notQueuedRouteFrom(r), null, JSON.stringify(r)); // argumen terakhir = pesan bila gagal
  }
});

// Yang dijamin: toast hanya menyebut antrean agen bila lamaran memang diantre.
test("toast sesudah Setujui hanya menyebut antrean agen bila lamaran memang diantre", () => {
  assert.equal(approvedToast(MANUAL_RESPONSE), "Disetujui. Lamar sendiri di situs lowongan."); // manual: lamar sendiri
  assert.equal(approvedToast(EMAIL_RESPONSE), "Disetujui. Kirim lewat panel Email."); // email: kirim lewat panel Email
  assert.equal(approvedToast(QUEUED_RESPONSE), QUEUED_APPROVED_TOAST); // diantre: toast antrean
  assert.equal(approvedToast(undefined), QUEUED_APPROVED_TOAST); // undefined: toast antrean
  assert.equal(approvedToast(CONSENT_RESPONSE), EXTENSION_CONSENT_REQUIRED_TOAST); // izin ekstensi: toast izin
  // queued false tanpa jalur yang dikenal: tetap tidak berjanji antrean
  assert.equal(approvedToast({ success: true, queued: false }), UNQUEUED_APPROVED_TOAST); // queued false tanpa rute dikenal: toast tanpa janji antrean
  for (const t of [MANUAL_APPROVED_TOAST, EMAIL_APPROVED_TOAST, QUEUED_APPROVED_TOAST, UNQUEUED_APPROVED_TOAST]) assert.doesNotMatch(t, /—|!/); // semua toast tanpa em dash dan tanda seru
  for (const t of [MANUAL_APPROVED_TOAST, EMAIL_APPROVED_TOAST]) assert.doesNotMatch(t, /antrean/, t); // toast manual dan email tidak menyebut antrean
  assert.match(UNQUEUED_APPROVED_TOAST, /belum masuk antrean/); // toast tanpa antrean menyebut belum masuk antrean
});

// Yang dijamin: jalur tanpa antrean dibaca dari data lowongan seperti approvalDispatchTarget di backend.
test("jalur tanpa antrean dibaca dari data lowongan seperti approvalDispatchTarget di backend", () => {
  assert.equal(notQueuedRouteForJob({ platform: "linkedin", external_url: "https://www.linkedin.com/jobs/view/1" }), "manual"); // LinkedIn dengan URL: manual
  assert.equal(notQueuedRouteForJob({ platform: "linkedin" }), "manual"); // LinkedIn tanpa URL: manual
  assert.equal(notQueuedRouteForJob({ platform: "jooble", external_url: "https://jooble.example.test/x", description: "Kirim CV ke hr@perusahaan-contoh.co.id" }), "email_direct"); // email di deskripsi: email_direct
  // LinkedIn menang atas email di deskripsi, sama seperti backend (manualOnly dulu)
  assert.equal(notQueuedRouteForJob({ platform: "linkedin", external_url: "https://www.linkedin.com/jobs/view/1", description: "hr@perusahaan-contoh.co.id" }), "manual"); // LinkedIn menang atas email
  // ATS publik, portal ekstensi, dan situs lain diantre (worker atau ekstensi)
  assert.equal(notQueuedRouteForJob({ platform: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }), null); // ATS publik diantre
  assert.equal(notQueuedRouteForJob({ platform: "jobstreet", external_url: "https://id.jobstreet.com/job/1" }), null); // portal ekstensi diantre
  assert.equal(notQueuedRouteForJob({ platform: "web", external_url: "https://karier.example.test/1" }), null); // situs lain diantre
  assert.equal(notQueuedRouteForJob({}), null); // objek kosong diantre
});

// Yang dijamin: penjelasan kartu tanpa antrean tanpa em dash dan tanda seru, tidak menjanjikan agen atau tombol sudah terkirim.
test("penjelasan kartu tanpa antrean: tanpa em dash dan tanda seru, tidak menjanjikan agen atau tombol sudah terkirim", () => {
  for (const route of ["manual", "email_direct"] as const) { // dua rute tanpa antrean
    for (const t of [NOT_QUEUED_HEADING[route], NOT_QUEUED_TEXT[route]]) { // judul dan isi penjelasan
      assert.doesNotMatch(t, /—|!/, route); // tanpa em dash atau tanda seru
      assert.doesNotMatch(t, /sudah kukirim|tandai terkirim/i, route); // tanpa tombol "tandai terkirim"
    }
  }
  assert.match(NOT_QUEUED_TEXT.manual, /Applify tidak mengirim apa pun/); // rute manual menegaskan Applify tidak mengirim apa pun
  assert.match(NOT_QUEUED_TEXT.email_direct, /panel Email/); // rute email menyebut panel Email
});

// Yang dijamin: modal memakai approvedToast dan meneruskan jalur tanpa antrean; toast antrean lama tidak tertulis mati.
test("kabel: modal memakai approvedToast dan meneruskan jalur tanpa antrean; toast antrean tidak lagi tertulis mati", () => {
  const modal = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8"); // baca source modal
  assert.match(modal, /toast\.success\(approvedToast\(result\)\)/); // toast sukses dari approvedToast
  assert.match(modal, /onApproved\(\{ consentRequired, notQueued: notQueuedRouteFrom\(result\) \}\)/); // callback menerima status izin ekstensi dan rute tanpa antrean
  assert.doesNotMatch(modal, /Disetujui — lamaran masuk antrean agen/); // teks lama tidak ada
  const page = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8"); // baca source halaman
  assert.match(page, /placementContextFromData\(emailData, a\.id, \{[^}]*notQueued: notQueuedIds\.get\(a\.id\)/); // halaman menghitung konteks penempatan dengan rute tanpa antrean
  assert.match(page, /notQueued=\{notQueuedFor\(request\.id\)\}/); // kartu menerima rute tanpa antrean
  const svc = readFileSync(new URL("../src/services/emailApplyService.ts", import.meta.url), "utf8"); // baca source service
  assert.match(svc, /notQueuedRouteForJob\(/); // service memakai penentu rute dari data lowongan
});

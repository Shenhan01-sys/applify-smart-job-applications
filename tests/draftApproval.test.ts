// Menguji src/lib/draftApproval.ts (mengajukan draf lamaran ke Persetujuan: isi pengajuan, penentu draf layak, pencari persetujuan pending) plus teks approvalService.ts,
// applications.tsx, AIApplyModal.tsx, aiApplicationService.ts. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk FormRequest/DTO + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { buildApprovalPayload, canRequestApproval, draftToGenerated, findPendingApproval } from "../src/lib/draftApproval.ts";  // pembantu pengajuan persetujuan dari draf

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

const NOW = Date.parse("2026-11-19T10:00:00.000Z");  // waktu patokan 19 November 2026
const future = "2026-11-19T10:30:00.000Z";  // tenggat di depan
const past = "2026-11-19T09:30:00.000Z";  // tenggat di belakang

// Hanya draf yang belum dikirim yang bisa diajukan: draft dan ready.
test("hanya draf yang belum dikirim yang bisa diajukan: draft dan ready", () => {
  assert.equal(canRequestApproval("draft"), true);  // draft boleh
  assert.equal(canRequestApproval("ready"), true);  // ready boleh
  for (const s of ["submitted", "follow_up", "responded", "closed", "", undefined, null, 5]) assert.equal(canRequestApproval(s), false, String(s));  // status lain tidak boleh
});

// Approval pending yang masih berlaku untuk draf itu ditemukan; yang lain tidak.
test("approval pending yang masih berlaku untuk draf itu ditemukan; yang lain tidak", () => {
  const rows = [  // lima baris contoh
    { id: "a1", application_id: "app-2", status: "pending", expires_at: future },
    { id: "a2", application_id: "app-1", status: "approved", expires_at: future },
    { id: "a3", application_id: "app-1", status: "pending", expires_at: past },
    { id: "a4", application_id: "app-1", status: "pending", expires_at: future },
    { id: "a5", application_id: null, status: "pending", expires_at: future },
  ];
  assert.equal(findPendingApproval(rows, "app-1", NOW)?.id, "a4");  // app-1: hanya a4 (pending dan belum lewat)
  assert.equal(findPendingApproval(rows, "app-2", NOW)?.id, "a1");  // app-2: a1
  assert.equal(findPendingApproval(rows, "app-3", NOW), null);  // app-3: tidak ada
});

// Daftar kosong, bukan array, baris rusak, dan tanggal rusak ditangani tanpa galat.
test("findPendingApproval: daftar kosong, bukan array, baris rusak, dan tanggal rusak tidak melempar dan tidak dianggap pending", () => {
  assert.equal(findPendingApproval([], "app-1", NOW), null);  // kosong
  for (const v of [null, undefined, {}, "x", 5]) assert.equal(findPendingApproval(v, "app-1", NOW), null);  // bukan array
  assert.equal(findPendingApproval([null, 3, "x", { application_id: "app-1" }, { id: "", application_id: "app-1" }], "app-1", NOW), null);  // baris rusak
  assert.equal(findPendingApproval([{ id: "a", application_id: "app-1", status: "pending", expires_at: "bukan tanggal" }], "app-1", NOW), null);
  assert.equal(findPendingApproval([{ id: "a", application_id: "app-1", status: "pending", expires_at: future }], "", NOW), null);
  // daftar dari /pending sudah disaring server: baris tanpa status dan tanpa expires_at tetap dihitung pending
  assert.equal(findPendingApproval([{ id: "a", application_id: "app-1" }], "app-1", NOW)?.id, "a");  // tanpa status dan tenggat dari server dianggap pending
});

// Isi pengajuan sama dengan modal AI Apply: job_id, application_id, judul, perusahaan, platform, surat.
test("isi pengajuan sama dengan modal AI Apply: job_id, application_id, job_title, company, platform, cover_letter", () => {
  const r = buildApprovalPayload({  // susun isi pengajuan
    applicationId: "app-1",
    jobId: "job-9",
    jobTitle: " Frontend Developer ",
    company: "Acme",
    platform: "jobstreet",
    coverLetter: "Yth. Tim Acme,\nSaya melamar.",
  });
  assert.deepEqual(r, {  // hasil: ok dan payload
    ok: true,
    payload: {
      job_id: "job-9",
      application_id: "app-1",
      job_title: "Frontend Developer",  // judul dirapikan
      company: "Acme",
      platform: "jobstreet",
      cover_letter: "Yth. Tim Acme,\nSaya melamar.",
    },
  });
  // platform kosong menjadi null, bukan teks kosong
  const noPlatform = buildApprovalPayload({ applicationId: "app-1", jobId: "j", jobTitle: "A", company: "B", platform: "", coverLetter: "x" });  // tanpa platform
  assert.equal(noPlatform.ok && noPlatform.payload.platform, null);  // platform null
});

// Draf tanpa job_id ditolak sebelum dikirim karena backend mewajibkan job_id.
test("draf tanpa job_id ditolak sebelum dikirim, karena backend mewajibkan job_id (E2E-05)", () => {
  for (const jobId of [undefined, null, "", "   "]) {  // nilai job_id kosong
    const r = buildApprovalPayload({ applicationId: "app-1", jobId, jobTitle: "A", company: "B", coverLetter: "x" });  // susun
    assert.equal(r.ok, false);  // tidak ok
    assert.match((r as { reason: string }).reason, /Lowongan untuk draf ini sudah tidak ada/);  // alasan menyebut lowongan
  }
  const trimmed = buildApprovalPayload({ applicationId: "app-1", jobId: " job-1 ", jobTitle: "A", company: "B", coverLetter: "x" });  // job_id berspasi dirapikan
  assert.equal(trimmed.ok && trimmed.payload.job_id, "job-1");  // job_id bersih
});

// Draf tanpa lowongan, tanpa id, atau tanpa surat ditolak dengan alasan yang jelas.
test("draf tanpa lowongan, tanpa id, atau tanpa surat ditolak dengan alasan yang bisa dibaca", () => {
  const noJob = buildApprovalPayload({ applicationId: "app-1", jobId: "j", jobTitle: undefined, company: undefined, coverLetter: "x" });  // tanpa lowongan
  assert.equal(noJob.ok, false);  // tidak ok
  assert.match((noJob as { reason: string }).reason, /Lowongan untuk draf ini sudah tidak ada/);  // alasan
  const noId = buildApprovalPayload({ applicationId: "", jobTitle: "A", company: "B", coverLetter: "x" });  // tanpa id lamaran
  assert.equal(noId.ok, false);  // tidak ok
  const noLetter = buildApprovalPayload({ applicationId: "app-1", jobTitle: "A", company: "B", coverLetter: "   " });  // tanpa surat
  assert.equal(noLetter.ok, false);  // tidak ok
  assert.match((noLetter as { reason: string }).reason, /kosong/);  // alasan: kosong
});

// Draf yang tersimpan ditampilkan apa adanya; kolom kosong atau salah bentuk menjadi kosong.
test("draf yang tersimpan ditampilkan apa adanya; kolom kosong atau salah bentuk menjadi kosong, bukan galat", () => {
  const v = draftToGenerated({  // draf lengkap
    cover_letter: "Halo",
    optimized_cv: { summary: "Ringkasan", highlighted_skills: ["React"] },
    tailored_skills: ["React", "", 5, "TypeScript"],
    ai_notes: "Catatan",
  });  // bentuk tampilan
  assert.deepEqual(v, { coverLetter: "Halo", optimizedCV: { summary: "Ringkasan", highlighted_skills: ["React"] }, tailoredSkills: ["React", "TypeScript"], aiNotes: "Catatan" });  // hasil
  assert.deepEqual(draftToGenerated({}), { coverLetter: "", optimizedCV: {}, tailoredSkills: [], aiNotes: "" });  // objek kosong
  assert.deepEqual(draftToGenerated({ optimized_cv: [1], tailored_skills: "React", ai_notes: null, cover_letter: 7 }), { coverLetter: "", optimizedCV: {}, tailoredSkills: [], aiNotes: "" });  // bentuk salah
});

// ---- kabel antarmuka ----
// ---- kabel antarmuka -------------------------------------------------------------------------------

// Layanan pengajuan: memeriksa antrean pending lebih dulu, memakai createApproval, dan melempar bila tak layak.
test("service pengajuan: memeriksa antrean pending lebih dulu, memakai createApproval yang sama, dan tidak menggandakan", () => {
  const svc = read("../src/services/approvalService.ts");  // baca source layanan
  const fn = svc.slice(svc.indexOf("export async function requestApprovalForDraft"));  // potong fungsi pengajuan
  assert.ok(fn.indexOf("getPendingApprovalFor(") < fn.indexOf("automationApi.createApproval("), "memeriksa pending sebelum membuat");  // cek pending sebelum membuat
  assert.match(fn, /return \{ approval: existing, created: false \}/);  // pending ada: kembalikan yang ada
  assert.match(fn, /throw new DraftNotSendableError\(built\.reason\)/);  // tidak layak: lempar galat
  assert.match(svc, /automationApi\.getPendingApprovals\(\)/);  // layanan memanggil API pending
});

// Lamaran Saya: status ready tidak lagi ditulis belum diajukan.
test("Lamaran Saya: status ready tidak lagi ditulis 'belum diajukan' (uji E2E klik 20 November 2026)", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  const box = src.slice(src.indexOf("Draf ini sudah menunggu persetujuanmu"), src.indexOf("approvalUi.state === \"unknown\""));  // potong kotak
  // teks 'belum diajukan' hanya untuk status selain ready
  assert.match(box, /selectedApp\.status === "ready"\s*\?[\s\S]*berhenti sebelum tombol kirim[\s\S]*: "Draf ini belum diajukan\./);  // teks khusus status ready
  assert.match(src, /selectedApp\.status === "ready" \? "Ajukan lagi ke Persetujuan" : "Ajukan ke Persetujuan"/);  // label tombol Ajukan lagi
});

// Lamaran Saya: detail draf punya tombol Ajukan ke Persetujuan, tautan Buka Persetujuan, dan galat yang terhubung.
test("Lamaran Saya: detail draf punya tombol Ajukan ke Persetujuan, tautan Buka Persetujuan, galat dekat tombol, dan toast", () => {
  const src = read("../src/routes/applications.tsx");  // baca source
  assert.match(src, /canRequestApproval\(selectedApp\.status\) && \(/);  // tombol hanya untuk draf layak
  assert.match(src, /Ajukan ke Persetujuan/);  // teks tombol
  assert.match(src, /to="\/approvals"[\s\S]{0,400}Buka Persetujuan/);  // tautan ke Persetujuan
  // pending ditampilkan sebagai tautan, bukan tombol ajukan lagi
  assert.match(src, /approvalUi\.state === "pending" \? \(/);  // pending tampil sebagai tautan
  // data pengajuan: id lowongan dan draf, judul, perusahaan, platform, surat
  const fn = src.slice(src.indexOf("const handleRequestApproval"), src.indexOf("const viewOrder"));  // potong handler pengajuan
  for (const field of ["applicationId: app.id", "jobId: app.job_id", "jobTitle: job?.title", "company: job?.company", "platform: job?.platform_source", "coverLetter: app.cover_letter"]) {  // data pengajuan lengkap
    assert.ok(fn.includes(field), field);  // tiap bidang ada
  }
  assert.match(fn, /setApprovalError\(message\)/);  // galat disimpan
  assert.match(fn, /toast\.error\(message\)/);  // galat ditoast
  // kotak galat berada di atas tombol dan terhubung lewat aria-describedby
  const ui = src.slice(src.indexOf("Draf yang belum dikirim bisa diajukan dari sini"));  // potong tampilan
  assert.ok(ui.indexOf('id="detail-approval-error"') < ui.indexOf("Ajukan ke Persetujuan"), "galat di atas tombol");  // kotak galat di atas tombol
  assert.match(ui, /role="alert" id="detail-approval-error"/);  // peran alert
  assert.match(ui, /aria-describedby=\{approvalError \? "detail-approval-error" : undefined\}/);  // tombol terhubung ke galat
  // tombol terkunci saat memeriksa atau mengajukan, supaya tidak terkirim dua kali
  assert.match(ui, /disabled=\{approvalBusy \|\| approvalUi\.state === "checking"\}/);  // tombol terkunci saat sibuk
});

// Modal AI Apply memakai layanan pengajuan yang sama dan melaporkan galatnya.
test("modal AI Apply memakai service pengajuan yang sama dan melaporkan galatnya apa adanya", () => {
  const src = read("../src/components/AIApplyModal.tsx");  // baca source modal
  assert.match(src, /requestApprovalForDraft\(\{/);  // memanggil layanan
  assert.doesNotMatch(src, /automationApi\.createApproval|describeApiError/);  // tidak memanggil API langsung
  assert.match(src, /describeApprovalError\(err, "Draf belum bisa diajukan\."\)/);  // galat dijelaskan
});

// Modal dibuka lagi untuk lowongan yang punya draf: draf yang ada ditampilkan, bukan dibuat baru.
test("modal AI Apply dibuka lagi untuk lowongan yang sudah punya draf: draf yang ada ditampilkan, tanpa draf baru dan tanpa kuota", () => {
  const src = read("../src/components/AIApplyModal.tsx");  // baca source modal
  // mencari draf yang ada saat modal dibuka
  assert.match(src, /aiApplicationService\.getDraftForJob\(jobId\)/);  // cari draf saat dibuka
  assert.match(src, /loadExistingDraft\(\);/);  // dijalankan saat dibuka
  const load = src.slice(src.indexOf("const loadExistingDraft"), src.indexOf("useEffect(() => {\n    loadQuota()"));  // potong fungsi muat draf
  assert.match(load, /setApplication\(app\)/);  // draf disimpan di state
  assert.match(load, /setAiGenerated\(view\)/);  // tampilan draf diisi
  // modal tidak memanggil generate sendiri saat dibuka; generate hanya dari tombol
  assert.doesNotMatch(load, /generate\(|createDraft/);  // tidak membuat draf sendiri
  // layar "Buat draf" tidak muncul selama pemeriksaan, dan galat pemeriksaan tidak dianggap "tidak ada draf"
  assert.match(src, /existing\.state === "checking" \? \(/);  // keadaan memeriksa
  assert.match(src, /existing\.state === "error" \? \(/);  // keadaan galat
  assert.match(src, /Draf baru belum dibuat, supaya kuota tidak terpakai untuk draf kedua/);  // pesan tidak memakai kuota
  // draf baru meminta konfirmasi yang menyebut kuota
  assert.match(src, /Kamu sudah punya draf untuk lowongan ini/);  // konfirmasi draf baru
  assert.match(src, /Buat draf baru \(pakai 1 kuota\)/);  // tombol memakai satu kuota
  assert.match(src, /Draf baru memakai 1 kuota/);  // peringatan kuota
  const confirmAt = src.indexOf("Ya, buat draf baru");  // posisi konfirmasi
  assert.ok(confirmAt > 0 && src.slice(confirmAt - 200, confirmAt).includes("onClick={generate}"));  // konfirmasi menutup dialog
  // draf yang sudah terkirim ditampilkan tanpa tombol ajukan atau tandai terkirim
  assert.match(src, /const editable = application !== null && canRequestApproval\(application\.status\)/);  // draf terkirim tanpa tombol ajukan
  assert.match(src, /\) : editable && \(/);  // tampil hanya bila bisa diedit
  // service membaca draf terbaru milik pengguna untuk lowongan itu dan melempar galat database
  const svc = read("../src/services/aiApplicationService.ts");  // layanan membaca draf terbaru
  const fn = svc.slice(svc.indexOf("async getDraftForJob"), svc.indexOf("// Get single application"));  // potong fungsi
  assert.match(fn, /\.eq\("user_id", user\.id\)/);  // hanya milik pengguna
  assert.match(fn, /\.eq\("job_id", jobId\)/);  // untuk lowongan itu
  assert.match(fn, /\.order\("created_at", \{ ascending: false \}\)/);  // terbaru dulu
  assert.match(fn, /if \(error\) throw error/);  // galat dilempar
});

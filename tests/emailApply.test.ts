// Tes unit + pembaca-source untuk src/lib/emailApply.ts (lamaran lewat email: validasi alamat rekruter, penentu tombol Kirim aktif atau tidak, penyusun permintaan antrean, pesan galat) dan komponen, service, serta route yang memakainya.
// Bagian kontrak membaca teks source backend (rute antrean dan penjaga persetujuan) dan worker (handler email) tanpa mengubahnya, untuk memastikan bentuk permintaan UI cocok dengan yang diterima server.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test aturan validasi email dan Policy untuk tombol aksi, serta feature test untuk endpoint antrean pekerjaan (queue job).
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import { readFileSync } from "node:fs"; // baca berkas dari disk
import {
  EMAIL_APPLY_EXPLANATION,
  EMAIL_CV_RETRY_HINT,
  EMAIL_CV_RETRY_LABEL,
  buildEmailApplyRequest,
  canRetryWithCv,
  describeQueueError,
  extractRecruiterEmails,
  getEmailApplyState,
  isCvAttachmentFailure,
  validateRecruiterEmail,
  type ApprovalLike,
  type EmailApplyContext,
} from "../src/lib/emailApply.ts";
import { ApiError } from "../src/lib/apiErrors.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper: baca file relatif sebagai teks

const NOW = new Date("2026-11-18T10:00:00.000Z"); // waktu tetap agar kedaluwarsa deterministik
const approval = (over: Partial<ApprovalLike> = {}): ApprovalLike => ({
  id: "apr-1",
  status: "approved",
  expires_at: "2026-11-18T10:30:00.000Z",
  job_id: "job-1",
  application_id: "app-1",
  cover_letter: "Yth. Bapak/Ibu HRD, saya melamar posisi Staf Administrasi.",
  ...over,
});
const ctx = (over: Partial<EmailApplyContext> = {}): EmailApplyContext => ({ // pembantu: konteks tombol contoh yang boleh ditimpa
  now: NOW,
  used: false,
  job: null,
  gmailConnected: true,
  applyEmail: "hrd@perusahaan.co.id",
  ...over,
});

// ---- alamat tujuan ----

// Email rekruter: alamat tunggal yang wajar diterima dan dipangkas.
test("email rekruter: alamat tunggal yang wajar diterima dan dipangkas", () => {
  assert.deepEqual(validateRecruiterEmail("  hrd@perusahaan.co.id "), { ok: true, email: "hrd@perusahaan.co.id" }); // spasi di tepi dibuang
  assert.deepEqual(validateRecruiterEmail("karir+admin@sub.example.com"), { ok: true, email: "karir+admin@sub.example.com" });
});

// Alamat kosong, tanpa @, dua alamat, spasi, tanda kurung sudut, dan baris baru ditolak, supaya header email palsu tidak bisa disisipkan.
test("email rekruter: kosong, tanpa @, dua alamat, spasi, tanda kurung sudut, dan baris baru ditolak (cegah header palsu di To:)", () => {
  for (const bad of [ // daftar alamat yang tidak boleh lolos
    "", "   ", "tanpa-at.com", "a@b", "a@b.c", "@x.com", "a@@x.com", "a b@x.com", "a@x.com, b@x.com", "a@x.com;b@x.com",
    "Nama <a@x.com>", "\"a\"@x.com", "a@x.com\r\nBcc: korban@x.com", "a@x.com\nBcc: korban@x.com", "a..b@x.com", ".a@x.com", "a.@x.com",
    "a@-x.com", "a@x..com", "a@x.com.", "x".repeat(65) + "@x.com", `a@${"x".repeat(250)}.com`,
  ]) {
    assert.equal(validateRecruiterEmail(bad).ok, false, JSON.stringify(bad)); // harus ditolak
  }
  assert.equal(validateRecruiterEmail(null).ok, false);
  assert.equal(validateRecruiterEmail(42).ok, false); // angka ditolak
});

// Saran email dari teks lowongan: unik, valid, bukan nama gambar, maksimal 5.
test("saran email dari teks lowongan: unik, valid, bukan nama gambar, maksimal 5", () => {
  const text = "Kirim CV ke HRD@Maju.co.id atau hrd@maju.co.id; cc: karir@maju.co.id. logo@2x.png bukan email. Hubungi a@b"; // teks lowongan contoh dengan email kembar dan nama gambar
  assert.deepEqual(extractRecruiterEmails(text), ["HRD@Maju.co.id", "karir@maju.co.id"]);
  assert.deepEqual(extractRecruiterEmails(""), []); // teks kosong: tanpa saran
  assert.deepEqual(extractRecruiterEmails(undefined), []); // undefined: tanpa saran
  const many = Array.from({ length: 9 }, (_, i) => `u${i}@x.com`).join(" ");
  assert.equal(extractRecruiterEmails(many).length, 5); // dibatasi lima saran
});

// ---- kapan aksi tampil ----

// Aksi email hanya tampil bila persetujuan ada dan berstatus approved.
test("aksi hanya tampil bila persetujuan ada dan berstatus approved", () => {
  assert.equal(getEmailApplyState(null, ctx()).visible, false); // tanpa persetujuan: tersembunyi
  assert.equal(getEmailApplyState(undefined, ctx()).visible, false);
  for (const status of ["pending", "rejected", "expired", "", null, undefined]) { // status selain approved
    const s = getEmailApplyState(approval({ status }), ctx()); // keadaan tombol
    assert.equal(s.visible, false, String(status));
    assert.equal(s.enabled, false, String(status)); // tidak aktif
  }
  assert.equal(getEmailApplyState(approval(), ctx()).visible, true); // approved: tampil
});

// ---- kapan tombol aktif ----

// Tombol aktif bila disetujui, belum kedaluwarsa, ada lowongan dan surat, belum dipakai, Gmail terhubung, dan email valid.
test("tombol aktif bila disetujui, belum kedaluwarsa, ada lowongan dan surat, belum dipakai, Gmail terhubung, email valid", () => {
  const s = getEmailApplyState(approval(), ctx());
  assert.deepEqual(s, { visible: true, enabled: true }); // tampil dan aktif
});

// Kedaluwarsa (termasuk tanggal rusak dan tepat pada batas) menonaktifkan tombol.
test("kedaluwarsa (atau tanggal rusak, atau tepat pada batas) menonaktifkan tombol", () => {
  for (const expires_at of ["2026-11-18T09:59:59.000Z", "2026-11-18T10:00:00.000Z", "bukan tanggal", null, undefined]) { // tanggal sebelum, tepat pada, dan sesudah batas
    const s = getEmailApplyState(approval({ expires_at }), ctx());
    assert.equal(s.visible, true); // tombol tetap tampil
    assert.equal(s.enabled, false, String(expires_at)); // tombol tidak aktif
    assert.equal(s.block, "expired");
    // temuan 22: lencana Riwayat tetap "Disetujui", jadi panel menjelaskan bahwa yang habis adalah masa berlaku 24 jam
    assert.match(s.message ?? "", /tetap tercatat/); // regex: pesan menyebut tetap tercatat
    assert.match(s.message ?? "", /24 jam/); // regex: pesan menyebut 24 jam
  }
});

// Tanpa lowongan atau tanpa surat tombol nonaktif, dan surat tidak pernah dibuat AI sebagai pengganti.
test("tanpa lowongan atau tanpa surat: nonaktif, dan surat tidak pernah dibuat AI sebagai pengganti", () => {
  assert.equal(getEmailApplyState(approval({ job_id: null }), ctx()).block, "no_job");
  for (const cover_letter of ["", "   \n", null, undefined]) { // surat kosong atau spasi saja
    const s = getEmailApplyState(approval({ cover_letter }), ctx()); // keadaan tombol
    assert.equal(s.enabled, false);
    assert.equal(s.block, "no_letter"); // alasan: tanpa surat
    assert.match(s.message!, /tidak dibuat dari AI/); // regex: surat tidak dibuat dari AI
  }
});

// Persetujuan yang sudah dipakai satu pengiriman: nonaktif.
test("persetujuan yang sudah dipakai satu pengiriman: nonaktif", () => {
  const s = getEmailApplyState(approval(), ctx({ used: true }));
  assert.equal(s.enabled, false); // tidak aktif
  assert.equal(s.block, "used"); // alasan: sudah dipakai
});

// Bila agen terkunci atau belum terverifikasi, email ikut ditahan untuk mencegah kirim ganda.
test("agen terkunci atau belum terverifikasi: email ikut ditahan untuk cegah kirim ganda", () => {
  for (const reason of ["locked_stuck", "submit_unverified"] as const) {
    const s = getEmailApplyState(approval(), ctx({ agentBlockedReason: reason })); // konteks dengan alasan agen
    assert.equal(s.visible, true); // tombol tetap tampil
    assert.equal(s.enabled, false);
    assert.equal(s.block, "agent_review"); // alasan: agen perlu ditinjau
    assert.match(s.message ?? "", /terkirim ganda/); // regex: pesan menyebut terkirim ganda
  }
  assert.equal(getEmailApplyState(approval(), ctx({ agentBlockedReason: null })).enabled, true);
});

// Pekerjaan email yang menunggu atau berjalan: nonaktif, untuk mencegah klik ganda dan antrean ganda.
test("pekerjaan email yang menunggu atau berjalan: nonaktif (cegah klik ganda dan antrean ganda)", () => {
  for (const status of ["pending", "processing"]) { // dua status pekerjaan aktif
    const s = getEmailApplyState(approval(), ctx({ job: { status } })); // konteks dengan pekerjaan di antrean
    assert.equal(s.enabled, false);
    assert.equal(s.block, "queued"); // alasan: sudah di antrean
  }
});

// Pekerjaan gagal boleh dicoba lagi dengan catatan galat, kecuali catatannya melarang kirim ulang.
test("pekerjaan gagal: boleh coba lagi dengan catatan galat, kecuali catatannya melarang kirim ulang", () => {
  const retry = getEmailApplyState(approval(), ctx({ job: { status: "failed", error_message: "Gmail not connected" } })); // gagal karena Gmail belum terhubung
  assert.equal(retry.enabled, true);
  assert.match(retry.message!, /Gmail not connected/); // regex: catatan galat ditampilkan
  const stop = getEmailApplyState(approval(), ctx({ job: { status: "failed", error_message: "email terkirim, tetapi catatan application_logs gagal disimpan; jangan kirim ulang" } })); // gagal setelah email terlanjur terkirim
  assert.equal(stop.enabled, false);
  assert.equal(stop.block, "do_not_resend"); // alasan: jangan kirim ulang
  // selesai tanpa pengiriman tercatat (mode uji): masih boleh, karena persetujuan belum terpakai
  assert.equal(getEmailApplyState(approval(), ctx({ job: { status: "completed" } })).enabled, true); // selesai tanpa pengiriman tercatat: masih boleh
});

// Gmail belum terhubung atau tidak diketahui: nonaktif dengan alasan berbeda.
test("Gmail belum terhubung atau tidak diketahui: nonaktif dengan alasan berbeda", () => {
  assert.equal(getEmailApplyState(approval(), ctx({ gmailConnected: false })).block, "gmail_off");
  assert.equal(getEmailApplyState(approval(), ctx({ gmailConnected: null })).block, "gmail_unknown"); // status tidak diketahui
});

// Email tujuan: kosong menonaktifkan tanpa galat merah, sedangkan salah format menonaktifkan dengan galat pada kolom.
test("email tujuan: kosong menonaktifkan tanpa galat merah; salah format menonaktifkan dengan galat pada kolom", () => {
  const empty = getEmailApplyState(approval(), ctx({ applyEmail: "" })); // email tujuan kosong
  assert.equal(empty.enabled, false);
  assert.equal(empty.block, "bad_email"); // alasan: email tidak valid
  assert.equal(empty.emailError, undefined); // tanpa pesan galat merah
  const bad = getEmailApplyState(approval(), ctx({ applyEmail: "bukan email" }));
  assert.equal(bad.enabled, false); // tidak aktif
  assert.ok(bad.emailError); // ada pesan galat pada kolom
});

// Urutan alasan: kedaluwarsa mengalahkan semua, lalu dipakai, lalu Gmail, lalu email.
test("urutan alasan: kedaluwarsa mengalahkan semua, lalu dipakai, lalu Gmail, lalu email", () => {
  const worst = ctx({ used: true, gmailConnected: false, applyEmail: "x" });
  assert.equal(getEmailApplyState(approval({ expires_at: "2020-01-01T00:00:00Z" }), worst).block, "expired"); // kedaluwarsa menang
  assert.equal(getEmailApplyState(approval(), worst).block, "used"); // berikutnya: sudah dipakai
  assert.equal(getEmailApplyState(approval(), { ...worst, used: false }).block, "gmail_off");
  assert.equal(getEmailApplyState(approval(), { ...worst, used: false, gmailConnected: true }).block, "bad_email"); // terakhir: email tidak valid
});

// ---- permintaan ke antrean ----

// Permintaan antrean mengikuti kontrak backend: hanya approval_request_id dan apply_email, tanpa approved.
test("permintaan antrean mengikuti kontrak akhir backend: hanya approval_request_id dan apply_email, tanpa approved", () => {
  const req = buildEmailApplyRequest(approval(), " hrd@perusahaan.co.id "); // spasi di alamat dibuang
  assert.deepEqual(req, {
    job_type: "email_apply",
    payload: { approval_request_id: "apr-1", apply_email: "hrd@perusahaan.co.id" },
  });
  assert.deepEqual(Object.keys(req!.payload).sort(), ["apply_email", "approval_request_id"]); // muatan hanya dua kunci
  assert.equal("approved" in req!.payload, false); // penanda approved tidak ikut
  // job_id dan application_id diisi server dari baris persetujuan, jadi tidak dikirim UI
  assert.equal("job_id" in req!.payload, false);
  assert.equal("application_id" in req!.payload, false); // id lamaran diisi server
});

// Permintaan antrean membawa allow_without_cv hanya bila ada konfirmasi eksplisit.
test("permintaan antrean menyertakan allow_without_cv hanya bila ada konfirmasi eksplisit", () => {
  const normal = buildEmailApplyRequest(approval(), "hrd@perusahaan.co.id"); // permintaan biasa
  const falseOptIn = buildEmailApplyRequest(approval(), "hrd@perusahaan.co.id", { allowWithoutCv: false });
  const confirmed = buildEmailApplyRequest(approval(), "hrd@perusahaan.co.id", { allowWithoutCv: true }); // opsi diisi true
  assert.deepEqual(normal?.payload, { approval_request_id: "apr-1", apply_email: "hrd@perusahaan.co.id" }); // biasa: tanpa allow_without_cv
  assert.deepEqual(falseOptIn?.payload, { approval_request_id: "apr-1", apply_email: "hrd@perusahaan.co.id" });
  assert.deepEqual(confirmed?.payload, { approval_request_id: "apr-1", apply_email: "hrd@perusahaan.co.id", allow_without_cv: true }); // true: allow_without_cv ikut
  const service = read("../src/services/emailApplyService.ts"); // teks service email
  assert.match(service, /enqueueEmailApply\(approval: ApprovalLike, applyEmail: string, options: \{ allowWithoutCv\?: boolean \} = \{\}\)/);
  assert.match(service, /buildEmailApplyRequest\(approval, applyEmail, options\)/); // regex: penyusun permintaan menerima opsi
});

// Permintaan antrean tidak dibuat dari masukan yang belum cukup.
test("permintaan antrean tidak dibuat dari masukan yang belum cukup", () => {
  assert.equal(buildEmailApplyRequest(approval(), "salah"), null); // email salah: null
  assert.equal(buildEmailApplyRequest(approval({ job_id: null }), "hrd@perusahaan.co.id"), null);
  assert.equal(buildEmailApplyRequest(approval({ id: "" }), "hrd@perusahaan.co.id"), null); // tanpa id persetujuan: null
});

// Pembaca-source: panel email tidak menampilkan JSON mentah dari server dan tidak memuat catatan mode uji untuk pengembang.
test("panel email tidak lagi menampilkan JSON mentah dari server atau catatan 'mode uji' untuk pengembang", () => {
  const panel = read("../src/components/EmailApplyPanel.tsx"); // teks komponen panel email
  assert.match(panel, /describeApiError\(e,\s*"Koneksi Gmail belum bisa dimulai\. Periksa koneksi internetmu/);
  assert.doesNotMatch(panel, /e\?\.message/); // regex: tidak memakai e.message mentah
  assert.doesNotMatch(panel, /Bila server berjalan dalam mode uji|EMAIL_APPLY_TEST_MODE_NOTE/); // regex: catatan mode uji tidak ada
  assert.doesNotMatch(read("../src/lib/emailApply.ts"), /Bila server berjalan dalam mode uji/);
});

// describeQueueError: kode approval_required, galat server berbentuk JSON, jaringan, dan teks biasa.
test("galat antrean: kode approval_required, galat server berbentuk JSON, jaringan, dan teks biasa", () => {
  const forbidden = describeQueueError(new Error(JSON.stringify({ error: "approval request has expired", code: "approval_required" }))); // galat persetujuan kedaluwarsa dari backend
  assert.match(forbidden, /kedaluwarsa/); // regex: pesan menyebut kedaluwarsa
  assert.doesNotMatch(forbidden, /approval request has expired/);
  // teks server atau teks mentah tidak pernah ditempelkan ke pesan untuk pengguna
  const generic = describeQueueError(new Error(JSON.stringify({ error: "addGenericJob failed: boom" }))); // galat server umum
  assert.match(generic, /Lamaran belum bisa masuk ke antrean/); // regex: pesan antrean umum
  assert.match(generic, /Periksa koneksi internetmu/);
  assert.match(generic, /tidak hilang/); // regex: lamaran tidak hilang
  assert.doesNotMatch(generic, /addGenericJob|boom/); // regex: teks mentah server tidak tampil
  assert.match(describeQueueError(new TypeError("Failed to fetch")), /tidak dapat dihubungi/);
  assert.doesNotMatch(describeQueueError("kacau"), /kacau/); // teks acak tidak tampil
  assert.equal(describeQueueError(new ApiError(503, JSON.stringify({ error: "Gmail not configured on server" }))), "Kirim lewat Gmail belum tersedia.");
  assert.match(describeQueueError(undefined), /Lamaran belum bisa masuk ke antrean/); // tanpa galat: pesan antrean umum
  assert.match(describeQueueError(new ApiError(409, JSON.stringify({ code: "missing_cv_unconfirmed" }))), /Unggah CV di Profil atau centang konfirmasi kirim tanpa CV/);
});

// Penjelasan di layar: surat dikirim apa adanya, tanpa AI, satu persetujuan untuk satu pengiriman.
test("penjelasan di layar: surat dikirim apa adanya, tanpa AI, satu persetujuan satu pengiriman", () => {
  assert.match(EMAIL_APPLY_EXPLANATION, /apa adanya/);
  assert.match(EMAIL_APPLY_EXPLANATION, /tanpa diubah atau ditulis ulang AI/); // regex: tanpa ditulis ulang AI
  assert.match(EMAIL_APPLY_EXPLANATION, /satu pengiriman/); // regex: satu pengiriman
});

// ---- cocok dengan kontrak backend dan worker (dibaca, tidak diubah) ----

// Kontrak: rute antrean umum dan penjaga persetujuan backend memakai bentuk yang dikirim UI.
test("kontrak: rute antrean umum dan penjaga persetujuan backend memang memakai bentuk yang dikirim UI", () => {
  const route = read("../../backend/api/routes/automation.ts");
  assert.match(route, /app\.post\('\/queue'/); // regex: rute POST antrean
  // `priority` dari klien tidak lagi dibaca (25 Nov 2026): prioritas ditentukan server per job type.
  assert.match(route, /const \{ job_type, payload \} = \(request\.body \?\? \{\}\) as any/); // regex: hanya job_type dan payload dibaca dari body
  assert.doesNotMatch(route, /priority = 0/);
  assert.match(route, /clientErrorReply\(error\)/); // regex: galat klien dibalas lewat penyaring
  const guard = read("../../backend/services/queue-guard.ts"); // teks penjaga antrean backend
  assert.match(guard, /class ApprovalRequiredError/);
  assert.match(guard, /error instanceof ApprovalRequiredError/); // regex: galat itu ditangani
  assert.match(guard, /const needsApproval = jobType === 'email_apply'/); // regex: email_apply butuh persetujuan
  assert.match(guard, /delete payload\.approved/);
  const handler = read("../../worker/src/handlers/emailApply.ts"); // teks handler email di worker
  assert.match(handler, /job\.payload\?\.apply_email/); // regex: alamat email dibaca dari muatan
  assert.match(handler, /job\.payload\?\.approval_request_id/);
  assert.match(handler, /job\.payload\?\.job_id/); // regex: id lowongan dibaca dari muatan
  assert.match(handler, /emailBodyFromApproval\(verdict\.row\)/); // regex: badan email dari persetujuan
});

// Kontrak: layar memakai addToQueue lewat endpoint antrean dan tidak pernah menulis tabel automation_queue langsung.
test("kontrak: layar memakai addToQueue lewat /api/automation/queue dan tidak pernah menulis automation_queue langsung", () => {
  const api = read("../src/services/automationApi.ts");
  assert.match(api, /\/api\/automation\/queue`/); // regex: alamat endpoint antrean
  assert.match(api, /body: JSON\.stringify\(\{ job_type: jobType, payload, priority \}\)/); // regex: bentuk badan permintaan
  const svc = read("../src/services/emailApplyService.ts");
  assert.match(svc, /automationApi\.addToQueue\(req\.job_type, req\.payload\)/); // regex: lewat addToQueue
  assert.doesNotMatch(svc, /from\("automation_queue"\)\s*\.insert/); // regex: tidak ada insert langsung ke tabel antrean
  assert.doesNotMatch(svc, /approved\s*:\s*true/);
});

// Halaman Persetujuan: panel email hanya untuk baris berstatus approved.
test("halaman Approvals: panel email hanya untuk baris berstatus approved", () => {
  const page = read("../src/routes/approvals.tsx"); // teks route Persetujuan
  assert.match(page, /\{approved &&[\s\S]*?<EmailApplyPanel/); // regex: panel di dalam cabang approved
  assert.match(page, /agentBlockedReason=\{blockedByAgent\}/);
  const panel = read("../src/components/EmailApplyPanel.tsx"); // teks komponen panel email
  assert.match(panel, /getEmailApplyState\(approval, \{ used, job, gmailConnected, applyEmail: email, agentBlockedReason \}\)/); // regex: keadaan tombol dihitung oleh getEmailApplyState
  assert.match(panel, /if \(!state\.visible\) return null/);
  assert.match(panel, /EMAIL_APPLY_EXPLANATION/); // regex: penjelasan ditampilkan
});

// Konfirmasi email menampilkan akun Gmail dari status, punya cadangan yang jujur, dan mengunci kirim tanpa CV sampai dikonfirmasi.
test("konfirmasi email menampilkan akun Gmail yang dikembalikan status, dengan fallback jujur, dan mengunci kirim tanpa CV", () => {
  const panel = read("../src/components/EmailApplyPanel.tsx"); // teks komponen panel
  const service = read("../src/services/emailApplyService.ts");
  const api = read("../src/services/automationApi.ts"); // teks API otomasi
  const page = read("../src/routes/approvals.tsx"); // teks route Persetujuan
  assert.match(api, /getGmailStatus\(\): Promise<\{ gmail: boolean; email\?: string \| null \} \| null>/);
  assert.match(service, /gmailEmail: string \| null/); // regex: service menyimpan email Gmail
  assert.match(service, /gmailEmail: null/); // regex: cadangan null
  assert.match(service, /data\.gmailEmail = typeof gmail\?\.email === "string"[^;]*\? gmail\.email\.trim\(\) : null/);
  assert.match(page, /gmailEmail=\{emailData\.gmailEmail\}/); // regex: route meneruskan email Gmail
  assert.match(panel, /data-testid="email-confirm-sender"/); // regex: penanda elemen pengirim
  assert.match(panel, /<b className="break-all">\{gmailEmail\}<\/b>/);
  assert.match(panel, /Pengirim:/); // regex: label Pengirim
  assert.match(panel, /sambungkan ulang Gmail di Pengaturan agar alamat pengirim tampil di sini/); // regex: cadangan jujur bila alamat tidak ada
  assert.match(panel, /const \[confirmNoCv, setConfirmNoCv\] = useState\(false\)/);
  assert.match(panel, /const planNoCv = plan \? plan\.noCv : !hasApprovalCv/); // regex: rencana tanpa CV
  assert.match(panel, /const lastFailedCvDownload = isCvAttachmentFailure\(job\)/); // regex: percobaan terakhir gagal mengunduh CV
  assert.match(panel, /const missingCv = planNoCv \|\| lastFailedCvDownload/);
  assert.match(panel, /data-testid="email-confirm-no-cv"/); // regex: penanda kotak konfirmasi tanpa CV
  assert.match(panel, /disabled=\{sending \|\| !state\.enabled \|\| \(missingCv && !confirmNoCv\)\}/); // regex: tombol terkunci sampai konfirmasi
  assert.match(panel, /if \(missingCv && !confirmNoCv\) return/);
  assert.match(panel, /allowWithoutCv: true/); // regex: opsi tanpa CV hanya bila dikonfirmasi
  assert.match(panel, /const changeConfirmation = \(next: boolean\) => \{\s*setConfirmNoCv\(false\);\s*setConfirming\(next\);/);
});

// canRetryWithCv: hanya bila persetujuan punya CV dan percobaan terakhir gagal mengunduhnya.
test("BS-U4-03: canRetryWithCv hanya bila persetujuan punya CV dan percobaan terakhir gagal mengunduhnya", () => {
  assert.equal(canRetryWithCv({ planNoCv: false, lastFailedCvDownload: true }), true); // ada CV dan gagal unduh: boleh
  assert.equal(canRetryWithCv({ planNoCv: false, lastFailedCvDownload: false }), false);
  assert.equal(canRetryWithCv({ planNoCv: true, lastFailedCvDownload: true }), false, "tanpa CV sama sekali tidak ada yang bisa diulang"); // tanpa CV sama sekali: tidak
  assert.equal(canRetryWithCv({ planNoCv: true, lastFailedCvDownload: false }), false); // tanpa CV dan tidak gagal: tidak
  assert.equal(EMAIL_CV_RETRY_LABEL, "Coba kirim ulang (tetap wajib CV)");
  for (const copy of [EMAIL_CV_RETRY_LABEL, EMAIL_CV_RETRY_HINT]) assert.doesNotMatch(copy, /[—!]/); // teks tombol dan petunjuk bebas em dash dan tanda seru
});

// Permintaan coba ulang yang tetap wajib CV tidak membawa allow_without_cv, dan hanya pilihan eksplisit yang membawanya.
test("BS-U4-03: permintaan coba ulang tetap wajib CV tidak membawa allow_without_cv; hanya pilihan eksplisit yang membawanya", () => {
  const withCv = approval({ resume_url: "https://x.supabase.co/storage/v1/object/sign/resumes/u/cv-1.pdf?token=t" }); // persetujuan yang punya CV
  const retry = buildEmailApplyRequest(withCv, "hrd@perusahaan.test");
  assert.ok(retry); // permintaan terbentuk
  assert.equal("allow_without_cv" in retry!.payload, false); // tanpa allow_without_cv
  assert.equal("allow_without_cv" in buildEmailApplyRequest(withCv, "hrd@perusahaan.test", { allowWithoutCv: false })!.payload, false);
  assert.equal(buildEmailApplyRequest(withCv, "hrd@perusahaan.test", { allowWithoutCv: true })!.payload.allow_without_cv, true);
});

// Panel menyediakan tombol Coba kirim ulang yang tetap wajib CV, tidak mengirim allow_without_cv, dan tidak mengubah kotak konfirmasi.
test("BS-U4-03: panel menyediakan tombol Coba kirim ulang (tetap wajib CV) yang tidak mengirim allow_without_cv dan tidak butuh centang", () => {
  const panel = read("../src/components/EmailApplyPanel.tsx");
  assert.match(panel, /const retryWithCv = canRetryWithCv\(\{ planNoCv, lastFailedCvDownload \}\)/); // regex: tombol tampil bila boleh coba ulang
  assert.match(panel, /\{retryWithCv && \(\s*<button[\s\S]*?data-testid="email-confirm-retry-with-cv"[\s\S]*?onClick=\{retryKeepingCv\}[\s\S]*?disabled=\{sending \|\| !state\.enabled\}/); // regex: penanda tombol coba ulang
  assert.match(panel, /\{EMAIL_CV_RETRY_LABEL\}/);
  const retryFn = panel.slice(panel.indexOf("const retryKeepingCv"), panel.indexOf("return (", panel.indexOf("const retryKeepingCv"))); // potong fungsi coba ulang
  assert.match(retryFn, /await enqueue\(undefined, true\)/); // regex: enqueue tanpa opsi tanpa CV
  assert.doesNotMatch(retryFn, /allowWithoutCv|confirmNoCv/);
  // kotak centang kirim tanpa CV tetap ada sebagai pilihan eksplisit terpisah
  assert.match(panel, /retryWithCv \? "Kirim tanpa CV" : "Ya, masukkan ke antrean"/); // regex: label tombol kirim berubah bila coba ulang
  assert.match(panel, /disabled=\{sending \|\| !state\.enabled \|\| \(missingCv && !confirmNoCv\)\}/); // regex: tombol terkunci sampai konfirmasi
});

// isCvAttachmentFailure mengenali galat gagal unduh atau lampirkan CV, hanya untuk percobaan terakhir.
test("isCvAttachmentFailure mengenali galat gagal unduh/lampirkan CV pada percobaan terakhir saja", () => {
  assert.equal(isCvAttachmentFailure(null), false);
  assert.equal(isCvAttachmentFailure({ status: "completed", error_message: "cv_attachment_unavailable" }), false); // selesai: bukan
  assert.equal(isCvAttachmentFailure({ status: "failed", error_message: "Gmail not connected" }), false); // galat lain: bukan
  assert.equal(isCvAttachmentFailure({ status: "failed", error_message: "Berkas CV pada persetujuan ini gagal diunduh untuk dilampirkan" }), true);
  assert.equal(isCvAttachmentFailure({ status: "failed", error_message: "CV pada persetujuan gagal dilampirkan" }), true); // gagal lampirkan CV: ya
  assert.equal(isCvAttachmentFailure({ status: "failed", error_message: "cv_attachment_unavailable" }), true); // kode galat dari worker: ya
});

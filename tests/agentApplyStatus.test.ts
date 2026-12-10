// TES teks dan nada kartu status agen pada halaman Persetujuan (describeAgentApply, describeLogOutcome, isAgentApplyActive/Busy).
// Menguji: src/lib/agentApplyStatus.ts (utama), src/lib/agentEvidence.ts (agentLogFacts), src/lib/statusLabels.ts, src/lib/outcomeActions.ts,
// serta teks src/routes/approvals.tsx, src/components/AgentApplyStatus.tsx, EmailApplyPanel.tsx dan src/services/emailApplyService.ts.
// Jenis: unit (fungsi murni dengan data baris contoh) + pembaca teks (regex atas source). Cara jalan: `node --test tests/agentApplyStatus.test.ts`.
// Konsep: kartu ini menerjemahkan status mentah antrean dan log menjadi label, nada warna (tone), dan petunjuk bagi pengguna.
// Padanan Laravel: tes accessor/presenter yang mengubah status database menjadi teks tampilan, tanpa memanggil HTTP.
// Baris contoh meniru kolom antrean (status, job_type, fields_filled) dan fakta log (log_status, reason, submit_blocked).
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_CODE_REJECTED_LABEL,
  AGENT_CODE_TIMEOUT_LABEL,
  AGENT_NOT_STARTED_HINT,
  AGENT_PARTIAL_LABEL,
  AGENT_PRIOR_UNVERIFIED_LABEL,
  AGENT_SENT_EMAIL_NOTE,
  AGENT_UNVERIFIED_LABEL,
  AGENT_VALIDATION_LABEL,
  LOGIN_TAB_INSTRUCTION,
  OPEN_JOB_PAGE_LABEL,
  describeAgentApply,
  describeLogOutcome,
  isAgentApplyActive,
} from "../src/lib/agentApplyStatus.ts";
import { AGENT_STOPPED_BEFORE_SUBMIT_TEXT, NO_FIELDS_FILLED_TEXT, QUEUE_NEEDS_MANUAL_LABEL } from "../src/lib/statusLabels.ts";
import {
  AGENT_AWAITING_LOGIN_LABEL,
  AGENT_EXTENSION_STALE_HINT,
  AGENT_EXTENSION_STALE_LABEL,
  CAPTCHA_EXTENSION_HINT,
  CAPTCHA_NOT_QUEUED_HINT,
  EXTENSION_STALE_AFTER_MS,
  isAgentApplyBusy,
  isExtensionJobStale,
} from "../src/lib/agentApplyStatus.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { ACTION_LABEL } from "../src/lib/outcomeActions.ts";

// Pembaca file source relatif ke file tes.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// Yang dijamin: tanpa tugas agen, kartu bilang agen belum dijalankan dan menawarkan email.
test("tanpa tugas agen: label belum dijalankan dan email ditawarkan", () => {
  const v = describeAgentApply(undefined); // undefined = belum ada baris antrean sama sekali
  assert.equal(v.label, "Agen belum dijalankan"); // label belum dijalankan
  assert.equal(v.hint, AGENT_NOT_STARTED_HINT); // petunjuk standar belum dijalankan
  assert.equal(v.tone, "none"); // nada none (tidak berwarna)
  assert.equal(v.suggestEmail, true); // email disarankan karena agen belum jalan
});

// Yang dijamin: tugas pending/processing tidak menonjolkan email dan dihitung aktif (untuk polling).
test("menunggu dan sedang berjalan: email tidak ditonjolkan, status aktif", () => {
  const p = describeAgentApply({ status: "pending" }); // antrean pending
  assert.equal(p.label, "Menunggu agen"); // label menunggu agen
  assert.equal(p.suggestEmail, false); // email tidak disarankan saat masih menunggu
  const w = describeAgentApply({ status: "processing" }); // antrean processing
  assert.equal(w.label, "Agen sedang mengisi formulir"); // label sedang mengisi
  assert.equal(w.tone, "working"); // nada working (biru)
  assert.equal(isAgentApplyActive({ status: "pending" }), true); // pending dihitung aktif
  assert.equal(isAgentApplyActive({ status: "processing" }), true); // processing dihitung aktif
  assert.equal(isAgentApplyActive({ status: "completed" }), false); // completed tidak aktif lagi
  assert.equal(isAgentApplyActive(undefined), false); // undefined tidak aktif
});

// Yang dijamin: agen selesai tetapi 0 isian terisi berarti "Perlu diisi sendiri" (kasus nyata saat uji klik di portal Cermati).
test("selesai tanpa isian (uji klik Cermati 23 Nov): Perlu diisi sendiri", () => {
  const v = describeAgentApply({ status: "completed", fields_filled: 0 }); // selesai dengan 0 isian
  assert.equal(v.label, QUEUE_NEEDS_MANUAL_LABEL); // label perlu diisi sendiri
  assert.equal(v.hint, NO_FIELDS_FILLED_TEXT); // petunjuk tidak ada isian terisi
  assert.equal(v.tone, "manual"); // nada manual (kuning)
  assert.equal(v.suggestEmail, true); // email disarankan sebagai cadangan
});

// Yang dijamin: selesai dengan isian menampilkan jumlah isian dan menegaskan agen berhenti sebelum kirim.
test("selesai dengan isian: jumlah isian dan berhenti sebelum kirim", () => {
  const v = describeAgentApply({ status: "completed", fields_filled: 14 }); // 14 isian
  assert.equal(v.label, "Formulir terisi (14 isian), berhenti sebelum kirim"); // label memuat jumlah isian
  assert.equal(v.tone, "ready"); // nada ready
  assert.equal(v.suggestEmail, false); // email tidak perlu
  assert.match(v.hint, /berhenti sebelum tombol kirim/); // petunjuk berhenti sebelum tombol kirim
  // Log belum terbaca: tidak mengarang jumlah isian.
  assert.equal(describeAgentApply({ status: "completed", fields_filled: null }).label, "Formulir diisi, berhenti sebelum kirim"); // jumlah null: label tanpa angka (tidak dikarang)
});

// Yang dijamin: gagal atau dilewati menawarkan email sebagai cadangan.
test("gagal dan dilewati: email ditawarkan sebagai cadangan", () => {
  const f = describeAgentApply({ status: "failed", error_message: "timeout" }); // gagal karena timeout
  assert.equal(f.label, "Agen gagal"); // label agen gagal
  assert.equal(f.tone, "failed"); // nada failed
  assert.equal(f.suggestEmail, true); // email disarankan
  const s = describeAgentApply({ status: "failed", error_message: "Lowongan ini tidak punya tautan untuk dilamar" }); // pesan "tidak punya tautan" dianggap dilewati, bukan gagal
  assert.equal(s.label, "Dilewati"); // label dilewati
  assert.equal(s.suggestEmail, true); // email tetap disarankan
});

// Yang dijamin: di halaman Persetujuan, status agen tampil SEBELUM opsi email pada persetujuan yang disetujui.
test("halaman Approvals: status agen tampil sebelum opsi email pada persetujuan yang disetujui", () => {
  const page = read("../src/routes/approvals.tsx"); // baca source halaman
  const agentAt = page.indexOf("<AgentApplyStatus row={emailData.agent[request.id]} jobUrl={emailData.jobUrls[request.id]}"); // posisi pemakaian komponen status agen
  const emailAt = page.indexOf("<EmailApplyPanel"); // posisi panel email
  assert.ok(agentAt > 0 && emailAt > agentAt, "AgentApplyStatus harus dirender sebelum EmailApplyPanel"); // status agen harus ada di atas panel email
  assert.match(page, /\{approved && \(\s*<AgentApplyStatus/); // status agen hanya dirender bila persetujuan sudah disetujui
  const panel = read("../src/components/EmailApplyPanel.tsx"); // baca source panel email
  assert.match(panel, /Opsi lain: Kirim lewat Email/); // panel email diberi nama "opsi lain"
});

// Yang dijamin: layanan membaca status agen dari antrean (apply dan extension_apply) dan log, dan hanya membaca.
test("layanan: status agen dibaca dari tugas apply & extension_apply per approval_request_id dan log fields_filled", () => {
  const svc = read("../src/services/emailApplyService.ts"); // baca source service
  assert.match(svc, /\.in\("job_type", \["apply", "extension_apply"\]\)\s*\.in\("payload->>approval_request_id", ids\)/); // query antrean: job_type apply atau extension_apply untuk id persetujuan (SQL: WHERE job_type IN (...) AND payload->>'approval_request_id' IN (...))
  assert.match(svc, /\.eq\("action", "apply"\)\s*\.in\("details->>queue_job_id", queueIds\)/); // query log: action apply untuk id antrean tersebut
  assert.doesNotMatch(svc, /from\("automation_queue"\)\s*\.(insert|update|delete)/); // tidak ada insert, update, atau delete ke automation_queue
});

// ---- Hasil dari log percobaan agen (worker menulis status success, submit_unverified, dan seterusnya) ----

// Yang dijamin: log success menampilkan Terkirim (hijau) dengan kalimat konfirmasi dan saran cek email; email tidak ditawarkan.
test("log success: Terkirim, hijau, dengan kalimat konfirmasi dan saran cek email; email tidak ditawarkan", () => {
  const v = describeAgentApply({ status: "completed", fields_filled: 6, log_status: "success", submit_check_verdict: "confirmed", confirmation_phrase: "terima kasih telah melamar" }); // baris selesai dengan log sukses, verdict confirmed, dan kalimat konfirmasi portal
  assert.equal(v.label, "Terkirim"); // label Terkirim
  assert.equal(v.tone, "sent"); // nada sent
  assert.equal(v.suggestEmail, false); // email tidak ditawarkan
  assert.match(v.hint, /Agen menekan kirim dan halaman konfirmasi terdeteksi/); // petunjuk menyebut halaman konfirmasi terdeteksi
  assert.match(v.hint, /"terima kasih telah melamar"/); // kalimat konfirmasi portal dikutip
  assert.ok(v.hint.endsWith(AGENT_SENT_EMAIL_NOTE)); // petunjuk diakhiri catatan cek email
  assert.equal(AGENT_SENT_EMAIL_NOTE, "Cek juga kotak masuk emailmu: portal lowongan biasanya mengirim email konfirmasi."); // teks catatan cek email tepat seperti ini
  // Tanpa kalimat konfirmasi: tidak ada tanda kutip kosong
  const bare = describeAgentApply({ status: "completed", log_status: "success", confirmation_phrase: null }); // tanpa kalimat konfirmasi
  assert.doesNotMatch(bare.hint, /"/); // tidak ada tanda kutip kosong
  assert.match(bare.hint, /halaman konfirmasi terdeteksi/); // tetap menyebut halaman konfirmasi
  // Tombol kirim sudah ditekan: tugas yang kemudian berstatus failed tetap dilaporkan terkirim, bukan "Agen gagal"
  assert.equal(describeAgentApply({ status: "failed", error_message: "timeout", log_status: "success" }).label, "Terkirim"); // tombol kirim sudah ditekan: tugas yang kemudian berstatus failed tetap dilaporkan Terkirim
  // Hasil ini tidak menggantikan tugas yang masih berjalan
  assert.equal(describeAgentApply({ status: "processing", log_status: "success" }).label, "Agen sedang mengisi formulir"); // tugas yang masih berjalan tidak ditimpa hasil log
});

// Yang dijamin: log submit_unverified menampilkan Perlu dicek (kuning), tidak menyuruh melamar ulang, dan tidak menawarkan email.
// Bug yang dicegah: pengguna melamar dua kali karena mengira lamaran gagal padahal tombol kirim sudah ditekan.
test("log submit_unverified: Perlu dicek, kuning, tidak menyuruh melamar ulang dan tidak menawarkan email", () => {
  const v = describeAgentApply({ status: "completed", fields_filled: 6, log_status: "submit_unverified", submit_check_verdict: "uncertain" }); // log kirim belum terkonfirmasi
  assert.equal(v.label, AGENT_UNVERIFIED_LABEL); // label memakai konstanta
  assert.equal(v.label, "Perlu dicek: kirim belum terkonfirmasi"); // teks label tepat
  assert.equal(v.tone, "unverified"); // nada unverified
  assert.equal(v.suggestEmail, false); // email tidak ditawarkan
  assert.match(v.hint, /menekan tombol kirim/); // petunjuk: tombol kirim sudah ditekan
  assert.match(v.hint, /halaman konfirmasi tidak terlihat/); // halaman konfirmasi tidak terlihat
  assert.match(v.hint, /kotak masuk emailmu atau akunmu di situs lowongan sebelum melamar lagi/); // cek email atau akun portal sebelum melamar lagi
  assert.match(v.hint, /Jangan ajukan ulang tanpa mengecek/); // larangan ajukan ulang tanpa cek
  // Bukan teks "berhenti sebelum tombol kirim": tombol kirim memang sudah ditekan
  assert.doesNotMatch(v.hint, /berhenti sebelum/); // bukan teks berhenti sebelum kirim, karena tombol memang sudah ditekan
  assert.doesNotMatch(v.label, /berhenti sebelum/); // label juga tidak memakai teks itu
  assert.equal(describeAgentApply({ status: "failed", log_status: "submit_unverified" }).label, AGENT_UNVERIFIED_LABEL); // tugas failed dengan log submit_unverified tetap Perlu dicek
});

// Yang dijamin: validasi portal yang menolak isian ditampilkan sebagai belum terkirim dan pengguna diminta melengkapi profil.
test("log incomplete validation_failed: Ditolak formulir, tidak terkirim, lengkapi profil lalu ajukan lagi", () => {
  for (const row of [ // dua bentuk sinyal: reason validation_failed atau verdict validation_error
    { status: "completed", fields_filled: 5, log_status: "incomplete", reason: "validation_failed" },
    { status: "completed", fields_filled: 5, log_status: "incomplete", submit_check_verdict: "validation_error" },
  ]) {
    const v = describeAgentApply(row); // hitung tampilan setiap baris
    assert.equal(v.label, AGENT_VALIDATION_LABEL); // label memakai konstanta
    assert.equal(v.label, "Belum terkirim, isian ditolak situs"); // teks label
    assert.equal(v.tone, "manual"); // nada manual
    assert.match(v.hint, /menolak pengiriman/); // petunjuk: situs menolak pengiriman
    assert.match(v.hint, /pesan validasi/); // menyebut pesan validasi
    assert.match(v.hint, /Tidak ada lamaran yang terkirim/); // tegas: tidak ada lamaran yang terkirim
    assert.match(v.hint, /Lengkapi data profilmu, lalu ajukan lagi/); // minta lengkapi profil lalu ajukan lagi
    assert.equal(v.suggestEmail, true); // email ditawarkan
  }
  // reason yang sama pada log bukan "incomplete" tidak dianggap ditolak
  assert.notEqual(describeAgentApply({ status: "completed", fields_filled: 5, log_status: "ready", reason: "validation_failed" }).label, AGENT_VALIDATION_LABEL); // log ready dengan reason yang sama bukan penolakan
});

// Yang dijamin: isian wajib tersisa menampilkan Terisi sebagian dan menyebut paling banyak tiga label isian.
test("log ready dengan submit_blocked required_remaining: Terisi sebagian, paling banyak tiga label disebut", () => {
  const v = describeAgentApply({ // lima isian wajib masih kosong
    status: "completed",
    fields_filled: 9,
    log_status: "ready",
    submit_blocked: "required_remaining",
    remaining_required: ["Phone", "City", "Expected salary", "LinkedIn URL", "Portfolio"],
  });
  assert.equal(v.label, AGENT_PARTIAL_LABEL); // label terisi sebagian
  assert.equal(v.label, "Terisi sebagian, belum terkirim"); // teks label
  assert.equal(v.tone, "manual"); // nada manual
  assert.match(v.hint, /Phone; City; Expected salary; dan 2 isian lain/); // tiga label pertama lalu "dan 2 isian lain"
  assert.doesNotMatch(v.hint, /LinkedIn URL|Portfolio/); // label keempat dan kelima tidak disebut
  assert.match(v.hint, /belum terkirim/); // tegaskan belum terkirim
  // tepat tiga: tanpa "dan N isian lain"
  const three = describeAgentApply({ status: "completed", log_status: "ready", submit_blocked: "required_remaining", remaining_required: ["A", "B", "C"] }); // tepat tiga isian
  assert.match(three.hint, /A; B; C\./); // semua tiga disebut
  assert.doesNotMatch(three.hint, /isian lain/); // tanpa ringkasan sisa
  // label panjang (pernyataan persetujuan) dipotong, daftar kosong tidak mengarang label
  const long = describeAgentApply({ status: "completed", log_status: "ready", submit_blocked: "required_remaining", remaining_required: ["x".repeat(300)] }); // satu label 300 karakter
  assert.ok(long.hint.length < 400); // petunjuk tetap pendek (di bawah 400 karakter)
  const none = describeAgentApply({ status: "completed", log_status: "ready", submit_blocked: "required_remaining", remaining_required: [] }); // daftar isian kosong
  assert.equal(none.label, AGENT_PARTIAL_LABEL); // label tetap terisi sebagian
  assert.match(none.hint, /masih ada isian wajib yang kosong/); // petunjuk umum bahwa masih ada isian wajib kosong
});

// Yang dijamin: bila kirim sebelumnya belum terverifikasi, agen tidak menekan kirim lagi dan pengguna diminta mengecek.
test("log ready dengan submit_blocked prior_unverified: agen tidak menekan kirim lagi, pengguna diminta mengecek", () => {
  const v = describeAgentApply({ status: "completed", fields_filled: 6, log_status: "ready", submit_blocked: "prior_unverified" }); // log ready dengan submit_blocked prior_unverified
  assert.equal(v.label, AGENT_PRIOR_UNVERIFIED_LABEL); // label khusus kirim sebelumnya belum terverifikasi
  assert.equal(v.tone, "unverified"); // nada unverified
  assert.equal(v.suggestEmail, false); // email tidak ditawarkan
  assert.match(v.hint, /tidak menekan kirim lagi/); // petunjuk: agen tidak menekan kirim lagi
});

// Yang dijamin: kasus lain tidak berubah: berhenti sebelum kirim, perlu diisi sendiri, gagal, dan tanpa log.
test("kasus lain tetap seperti semula: berhenti sebelum kirim, perlu diisi sendiri, gagal, dan tanpa log", () => {
  // pengiriman otomatis belum diizinkan: teks berhenti sebelum kirim yang lama
  const stopped = describeAgentApply({ status: "completed", fields_filled: 14, log_status: "ready", submit_blocked: "not_allowed" }); // submit_blocked not_allowed
  assert.equal(stopped.label, "Formulir terisi (14 isian), berhenti sebelum kirim"); // label berhenti sebelum kirim
  assert.equal(stopped.hint, AGENT_STOPPED_BEFORE_SUBMIT_TEXT); // petunjuk memakai konstanta lama
  assert.equal(stopped.tone, "ready"); // nada ready
  // tidak ada isian: dari jumlah isian atau dari reason no_fields_filled
  assert.equal(describeAgentApply({ status: "completed", fields_filled: 0, log_status: "incomplete", reason: "no_fields_filled", submit_blocked: "nothing_filled" }).label, QUEUE_NEEDS_MANUAL_LABEL); // 0 isian dan reason no_fields_filled
  assert.equal(describeAgentApply({ status: "completed", fields_filled: null, log_status: "incomplete", reason: "no_fields_filled" }).label, QUEUE_NEEDS_MANUAL_LABEL); // jumlah null tapi reason no_fields_filled
  // gagal tanpa tombol kirim ditekan
  assert.equal(describeAgentApply({ status: "failed", error_message: "timeout", log_status: "incomplete" }).label, "Agen gagal"); // failed dengan log incomplete
  assert.equal(describeAgentApply({ status: "pending" }).label, "Menunggu agen"); // pending tetap menunggu agen
  assert.equal(describeAgentApply(undefined).label, "Agen belum dijalankan"); // tanpa baris tetap belum dijalankan
  // log tanpa hasil khusus
  assert.equal(describeLogOutcome(undefined), null); // undefined tidak menghasilkan outcome
  assert.equal(describeLogOutcome({ log_status: "ready", submit_blocked: "not_allowed" }), null); // log ready biasa tidak menghasilkan outcome
  assert.equal(describeLogOutcome({}), null); // objek kosong tidak menghasilkan outcome
});

// Yang dijamin: kartu menampilkan bukti agen hanya bila ada, dan service hanya membaca status log.
test("kartu Persetujuan menampilkan bukti dari agen hanya bila ada, dan layanan membaca status log", () => {
  const card = read("../src/components/AgentApplyStatus.tsx"); // baca source kartu
  assert.match(card, /hasAgentEvidence\(row\)/); // bukti hanya dirender bila hasAgentEvidence benar
  assert.match(card, /<AgentEvidence screenshots=\{row\.screenshots\} filledFields=\{row\.filled_fields\} loggedAt=\{row\.logged_at\} \/>/); // komponen bukti menerima tangkapan layar, isian, dan waktu log
  assert.match(card, /sent: "bg-green-100/); // gaya hijau untuk status sent
  assert.match(card, /unverified: "bg-amber-100/); // gaya kuning untuk status unverified
  const svc = read("../src/services/emailApplyService.ts"); // baca source service
  assert.match(svc, /\.select\("status, details, created_at"\)\s*\.eq\("action", "apply"\)/); // query log: select status, details, created_at untuk action apply
  // fakta log dibaca di lib/agentApplyRows.ts (log worker dan log ekstensi lewat agentLogFacts yang sama)
  assert.match(read("../src/lib/agentApplyRows.ts"), /agentLogFacts\(worker\)/); // log worker lewat agentLogFacts
  assert.match(read("../src/lib/agentApplyRows.ts"), /agentLogFacts\(ext\)/); // log ekstensi lewat agentLogFacts yang sama
  // hanya membaca: tidak ada tulis ke antrean atau log
  assert.doesNotMatch(svc, /from\("application_logs"\)\s*\.(insert|update|upsert|delete)/); // tidak ada insert/update/upsert/delete ke application_logs
  assert.doesNotMatch(svc, /from\("automation_queue"\)\s*\.(insert|update|upsert|delete)/); // tidak ada tulis ke automation_queue
});

// Yang dijamin: kode keamanan tidak dimasukkan atau ditolak sama-sama berstatus Perlu dicek, bukan sekadar belum terkirim.
test("kode keamanan: tidak dimasukkan (code_timeout) dan ditolak (code_rejected) sama-sama Perlu dicek, bukan sekadar belum terkirim", () => {
  const timeout = describeAgentApply({ status: "completed", log_status: "ready", reason: "code_timeout" } as any); // log ready dengan reason code_timeout (as any: tipe baris sengaja dilonggarkan)
  assert.equal(timeout.label, AGENT_CODE_TIMEOUT_LABEL); // label timeout kode
  assert.match(timeout.label, /^Perlu dicek/); // diawali "Perlu dicek"
  const rejected = describeAgentApply({ status: "completed", log_status: "ready", reason: "code_rejected" } as any); // log dengan reason code_rejected
  assert.equal(rejected.label, AGENT_CODE_REJECTED_LABEL); // label kode ditolak
  assert.match(rejected.label, /^Perlu dicek/); // diawali "Perlu dicek"
  assert.match(rejected.hint ?? "", /kirim sendiri/); // petunjuk menyuruh kirim sendiri
  assert.doesNotMatch(rejected.hint ?? "", /belum terkirim/); // tidak menyebut "belum terkirim" karena status kirim tidak pasti
});

// Yang dijamin: antrean ekstensi dan jeda login: status aktif, URL login aman, dan batas waktu login.
test("antrean ekstensi Fase 2 & jeda login (awaiting_login): status aktif, resolusi URL login aman, dan batas waktu", () => {
  const future = new Date(Date.now() + 10 * 60_000).toISOString(); // waktu 10 menit di depan sebagai batas menunggu login
  const pendingExt = describeAgentApply({ status: "pending", job_type: "extension_apply" }); // tugas ekstensi pending
  assert.equal(pendingExt.label, "Menunggu Ekstensi Browser"); // label menunggu Ekstensi Browser
  assert.equal(pendingExt.tone, "waiting"); // nada waiting

  const runningExt = describeAgentApply({ status: "processing", job_type: "extension_apply" }); // tugas ekstensi processing
  assert.equal(runningExt.label, "Ekstensi Browser sedang mengisi formulir"); // label ekstensi sedang mengisi
  assert.equal(runningExt.tone, "working"); // nada working

  const waitLoginRow = { // baris yang menunggu login di tab browser
    status: "processing",
    job_type: "extension_apply",
    channel: "extension" as const,
    log_status: "awaiting_login",
    awaiting_until: future,
    login_url: "https://login.seek.com/login",
  };
  const waiting = describeAgentApply(waitLoginRow); // tampilan baris menunggu login
  assert.equal(waiting.label, "Menunggu login di tab browser"); // label menunggu login
  assert.equal(waiting.tone, "waiting"); // nada waiting
  assert.equal(isAgentApplyActive(waitLoginRow), true); // masih dihitung aktif

  // Untuk host OAuth eksternal (login.seek.com), resolveLoginTabUrl mengutamakan halaman lowongan asal (`jobUrl`).
  const card = read("../src/components/AgentApplyStatus.tsx"); // baca source kartu
  assert.match(card, /data-testid="open-login-tab"/); // ada tombol buka tab login (penanda data-testid untuk tes e2e)
  assert.match(card, /OPEN_JOB_PAGE_LABEL/); // label tombol diambil dari konstanta
  assert.doesNotMatch(card, /Buka tab login/); // teks lama "Buka tab login" sudah tidak ada
  assert.equal(OPEN_JOB_PAGE_LABEL, "Buka halaman lowongan"); // teks konstanta tombol
  // Petunjuk utama: pindah ke tab yang dibuka ekstensi (tab baru dalam grup tab Applify), login di sana.
  assert.match(LOGIN_TAB_INSTRUCTION, /tab baru/); // menyebut tab baru
  assert.match(LOGIN_TAB_INSTRUCTION, /grup tab Applify/); // menyebut grup tab Applify
  assert.match(LOGIN_TAB_INSTRUCTION, /Pindah ke tab itu/); // menyuruh pindah ke tab itu
  assert.match(card, /data-testid="login-tab-guide"/); // ada panduan login di kartu

  // Timeout login: dari log incomplete login_timeout maupun processing yang deadline-nya terlewati.
  const timedOutLog = describeAgentApply({ status: "completed", job_type: "extension_apply", log_status: "incomplete", reason: "login_timeout" }); // log incomplete dengan alasan login_timeout
  assert.equal(timedOutLog.label, "Batas waktu login habis (belum terkirim)"); // label batas waktu habis
  assert.equal(timedOutLog.tone, "manual"); // nada manual
  const expiredProcessing = describeAgentApply({ ...waitLoginRow, awaiting_until: "2020-01-01T00:00:00Z" }, Date.parse("2026-11-24T12:00:00Z")); // tugas processing yang batas menunggunya (tahun 2020) sudah lewat dibanding waktu uji
  assert.equal(expiredProcessing.label, "Batas waktu login habis (belum terkirim)"); // label sama: batas waktu habis
});

// Yang dijamin: page_mismatch dijelaskan sebagai halaman berpindah, bukan "pengiriman belum diizinkan".
test("page_mismatch: kartu menjelaskan halaman berpindah, bukan pengiriman belum diizinkan", () => {
  const view = describeLogOutcome({ log_status: "incomplete", reason: "page_mismatch" } as any); // outcome dari log incomplete page_mismatch
  assert.ok(view); // outcome ada
  assert.match(view!.label, /Halaman berpindah/); // label halaman berpindah
  assert.doesNotMatch(view!.hint, /belum diizinkan|uji coba/); // petunjuk tidak memakai teks lama
});

// Yang dijamin: teks berhenti sebelum kirim tidak lagi menyebut "uji coba".
test("teks berhenti sebelum kirim tidak lagi menyebut uji coba", () => {
  assert.doesNotMatch(AGENT_STOPPED_BEFORE_SUBMIT_TEXT, /uji coba|dimatikan/); // konstanta tidak memuat kata uji coba atau dimatikan
});

// ---- UAT 2 Desember 2026: Workable lewat Ekstensi Browser ------------------------------------------------------

// Waktu "sekarang" tetap untuk tes yang bergantung waktu.
const UAT_NOW = Date.parse("2026-12-02T10:00:00Z");
// Pembantu: ubah milidetik menjadi string waktu ISO.
const uatIso = (ms: number) => new Date(ms).toISOString();

// Yang dijamin: CAPTCHA pada log ekstensi menyuruh selesaikan verifikasi di tab terbuka lalu klik Kirim Sekarang, bukan melamar lewat ekstensi lagi.
test("CAPTCHA pada log Ekstensi Browser: selesaikan verifikasi di tab terbuka lalu Kirim Sekarang, bukan melamar lewat ekstensi lagi", () => {
  const facts = agentLogFacts({ // fakta dari log ekstensi incomplete dengan alasan captcha_blocked
    status: "incomplete",
    created_at: uatIso(UAT_NOW - 60_000),
    details: { channel: "extension", approval_request_id: "a1", reason: "captcha_blocked" },
  });
  const view = describeAgentApply({ status: "completed", job_type: "extension_apply", ...facts }, UAT_NOW); // gabungkan fakta dengan baris antrean ekstensi
  assert.equal(view.hint, CAPTCHA_EXTENSION_HINT); // petunjuk khusus ekstensi
  assert.notEqual(view.hint, CAPTCHA_NOT_QUEUED_HINT); // berbeda dari petunjuk untuk worker
  assert.match(view.hint, /Cloudflare/); // menyebut Cloudflare
  assert.match(view.hint, /Kirim Sekarang di panel ekstensi/); // menyebut tombol Kirim Sekarang di panel ekstensi
  assert.match(view.hint, new RegExp(ACTION_LABEL.confirm_sent)); // menyebut label aksi konfirmasi terkirim
  assert.doesNotMatch(view.hint, /lamar lewat Ekstensi/i, "sudah lewat ekstensi: tidak disuruh melamar lewat ekstensi lagi"); // tidak menyuruh melamar lewat ekstensi lagi
  assert.equal(view.tone, "manual"); // nada manual
  assert.equal(view.suggestEmail, false); // email tidak ditawarkan
  assert.doesNotMatch(CAPTCHA_EXTENSION_HINT, /\u2014/); // petunjuk tanpa em dash

  // Log worker (tanpa channel extension) tetap memakai petunjuk lama.
  const worker = describeLogOutcome(agentLogFacts({ status: "incomplete", created_at: uatIso(UAT_NOW), details: { reason: "captcha_blocked" } })); // outcome dari log worker captcha
  assert.equal(worker?.hint, CAPTCHA_NOT_QUEUED_HINT); // memakai petunjuk worker
});

// Yang dijamin: denyut (heartbeat) segar tetap biru, denyut lebih dari 5 menit menjadi "Ekstensi tidak merespons" (kuning).
test("tugas ekstensi processing: denyut segar tetap biru, denyut lebih dari 5 menit menjadi Ekstensi tidak merespons (amber)", () => {
  const base = { status: "processing", job_type: "extension_apply", queue_job_id: "q1" }; // dasar baris processing ekstensi
  const fresh = describeAgentApply({ ...base, heartbeat_at: uatIso(UAT_NOW - 60_000) }, UAT_NOW); // denyut 1 menit lalu
  assert.equal(fresh.label, "Ekstensi Browser sedang mengisi formulir"); // label sedang mengisi
  assert.equal(fresh.tone, "working"); // nada working

  const stale = describeAgentApply({ ...base, heartbeat_at: uatIso(UAT_NOW - EXTENSION_STALE_AFTER_MS - 1_000) }, UAT_NOW); // denyut satu detik lebih lama dari batas basi
  assert.equal(stale.label, AGENT_EXTENSION_STALE_LABEL); // label tidak merespons dari konstanta
  assert.equal(stale.label, "Ekstensi tidak merespons"); // teks label
  assert.equal(stale.hint, AGENT_EXTENSION_STALE_HINT); // petunjuk dari konstanta
  assert.equal(stale.tone, "manual", "tone manual = amber, bukan working (biru)"); // nada manual = kuning, bukan working
  assert.match(stale.hint, /buka ulang tab/i); // petunjuk menyuruh buka ulang tab
  assert.match(stale.hint, new RegExp(ACTION_LABEL.rerun)); // menyebut aksi jalankan ulang
  assert.match(stale.hint, new RegExp(ACTION_LABEL.confirm_sent)); // menyebut aksi konfirmasi terkirim
  assert.match(stale.hint, new RegExp(ACTION_LABEL.close)); // menyebut aksi tutup

  // Tepat 5 menit belum basi; lewat sedikit basi.
  assert.equal(isExtensionJobStale({ ...base, heartbeat_at: uatIso(UAT_NOW - EXTENSION_STALE_AFTER_MS) }, UAT_NOW), false); // tepat batas: belum basi
  assert.equal(isExtensionJobStale({ ...base, heartbeat_at: uatIso(UAT_NOW - EXTENSION_STALE_AFTER_MS - 1) }, UAT_NOW), true); // lewat 1 ms: basi
});

// Yang dijamin: bila heartbeat kosong dipakai updated_at, yang terbaru menang, dan tanpa penanda tidak dituduh basi.
test("tugas ekstensi basi: cadangan updated_at bila heartbeat kosong, yang terbaru dipakai, tanpa penanda tidak dituduh", () => {
  const base = { status: "processing", job_type: "extension_apply" }; // dasar baris ekstensi
  const old = uatIso(UAT_NOW - 20 * 60_000); // 20 menit lalu
  const recent = uatIso(UAT_NOW - 30_000); // 30 detik lalu
  assert.equal(isExtensionJobStale({ ...base, heartbeat_at: null, queue_updated_at: old }, UAT_NOW), true); // heartbeat kosong, updated_at lama: basi
  assert.equal(isExtensionJobStale({ ...base, heartbeat_at: old, queue_updated_at: recent }, UAT_NOW), false, "aktivitas terbaru menang"); // heartbeat lama tetapi updated_at baru: tidak basi
  assert.equal(isExtensionJobStale({ ...base, heartbeat_at: recent, queue_updated_at: old }, UAT_NOW), false); // kebalikannya: tidak basi
  assert.equal(isExtensionJobStale({ ...base }, UAT_NOW), false, "tanpa penanda: tidak ada bukti"); // tanpa penanda: tidak ada bukti, jadi tidak basi
  assert.equal(isExtensionJobStale({ ...base, heartbeat_at: "bukan tanggal" }, UAT_NOW), false); // heartbeat bukan tanggal: tidak dituduh
});

// Yang dijamin: status basi hanya untuk tugas ekstensi processing yang tidak sedang menunggu login atau kode.
test("tugas basi hanya untuk ekstensi yang processing dan tidak sedang menunggu login atau kode", () => {
  const old = uatIso(UAT_NOW - 20 * 60_000); // 20 menit lalu
  assert.equal(isExtensionJobStale({ status: "pending", job_type: "extension_apply", heartbeat_at: old }, UAT_NOW), false); // pending tidak basi
  assert.equal(isExtensionJobStale({ status: "completed", job_type: "extension_apply", heartbeat_at: old }, UAT_NOW), false); // completed tidak basi
  assert.equal(isExtensionJobStale({ status: "processing", job_type: "apply", heartbeat_at: old }, UAT_NOW), false, "tugas worker tidak mengirim heartbeat"); // tugas worker tidak mengirim heartbeat, jadi tidak basi
  const waitingLogin = { status: "processing", job_type: "extension_apply", heartbeat_at: old, log_status: "awaiting_login", awaiting_until: uatIso(UAT_NOW + 600_000) }; // sedang menunggu login (batas masih 10 menit ke depan)
  assert.equal(isExtensionJobStale(waitingLogin, UAT_NOW), false); // menunggu login tidak dianggap basi
  assert.equal(describeAgentApply(waitingLogin, UAT_NOW).label, AGENT_AWAITING_LOGIN_LABEL); // label tetap menunggu login
});

// Yang dijamin: tugas basi tetap aktif untuk polling halaman Persetujuan, tetapi tidak lagi dianggap sibuk.
test("tugas basi tetap aktif untuk polling halaman Persetujuan, tetapi tidak lagi sibuk", () => {
  const stale = { status: "processing", job_type: "extension_apply", heartbeat_at: uatIso(UAT_NOW - 10 * 60_000) }; // tugas ekstensi dengan heartbeat 10 menit lalu
  assert.equal(isAgentApplyActive(stale), true, "polling approvals.tsx terus jalan: ekstensi yang hidup lagi langsung terbaca"); // tetap aktif supaya polling jalan dan ekstensi yang hidup lagi langsung terbaca
  assert.equal(isAgentApplyBusy(stale, UAT_NOW), false); // tidak sibuk
  assert.equal(isAgentApplyBusy({ ...stale, heartbeat_at: uatIso(UAT_NOW - 1_000) }, UAT_NOW), true); // denyut 1 detik lalu: sibuk
  // UAT-024: halaman tidak lagi menggantungkan polling pada tugas aktif; ia menyegarkan terus (lib/approvalsRefresh.ts), jadi ekstensi
  // yang hidup lagi terbaca paling lama 15 detik kemudian, juga untuk tugas basi.
  const page = read("../src/routes/approvals.tsx"); // baca source halaman Persetujuan
  assert.match(page, /nextRefreshDelayMs\(\{ awaitingCode: awaitingCodeRef\.current/); // penyegaran memakai nextRefreshDelayMs
  assert.doesNotMatch(page, /pollingActive/); // variabel polling lama sudah tidak ada
});

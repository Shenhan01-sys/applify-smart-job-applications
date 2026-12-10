// TES penempatan kartu persetujuan ke tab Menunggu atau Riwayat beserta tahap dan labelnya (placeApproval, splitApprovalTabs, pendingBreakdown).
// Menguji: src/lib/approvalTabs.ts (utama), dashboardUrgent.ts, agentEvidence.ts, agentApplyStatus.ts; membaca teks approvals.tsx, AgentApplyStatus.tsx, NotQueuedNotice.tsx, extensionConsent.ts.
// Jenis: unit (tabel keadaan -> tahap) + pembacaan teks. Cara jalan: `node --test tests/approvalTabs.test.ts`.
// Konsep: satu persetujuan punya banyak sumber keadaan (status database, masa berlaku, tugas agen, tugas email, log). Satu fungsi murni memutuskan
// tab dan label; tes ini adalah tabel keputusan. Waktu sekarang (NOW) dibekukan agar tes deterministik.
// Padanan Laravel: tes state machine atau enum Status dengan method label(); data masukan dibuat dengan helper seperti factory.
import { readFileSync } from "node:fs"; // readFileSync membaca file source untuk tes teks
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
// Label tahap, tipe tahap, dan fungsi penempatan serta pembagian tab.
import {
  FAILED_CLOSED_LABEL,
  EXPIRED_NOT_SENT_LABEL,
  EXPIRED_UNKNOWN_LABEL,
  STAGE_LABEL,
  pendingBreakdown,
  placeApproval,
  splitApprovalTabs,
  type ApprovalPlacementContext,
  type ApprovalStage,
} from "../src/lib/approvalTabs.ts";
// Penghitung tindakan mendesak di Beranda (dibandingkan hitungannya dengan tab Menunggu).
import { summarizeUrgentActions } from "../src/lib/dashboardUrgent.ts";
// agentLogFacts: log mentah -> fakta untuk baris agen.
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
// Tipe baris status agen.
import type { AgentApplyRow } from "../src/lib/agentApplyStatus.ts";

// Pembaca file source relatif ke file tes.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// Waktu sekarang dibekukan: 25 November 2026 10:00 UTC.
const NOW = Date.parse("2026-11-25T10:00:00Z");
// Pembantu: milidetik menjadi string ISO.
const iso = (ms: number) => new Date(ms).toISOString();
// Masa berlaku di masa depan (1 jam lagi).
const FUTURE = iso(NOW + 3_600_000);
// Masa berlaku sudah lewat (1 jam lalu).
const PAST = iso(NOW - 3_600_000);

// Pembuat persetujuan berstatus approved dengan masa berlaku di masa depan; `over` menimpa field.
const approved = (over: Record<string, unknown> = {}) => ({ status: "approved", expires_at: FUTURE, ...over });
// Pembantu place: memanggil placeApproval dengan waktu NOW dan status agen dianggap terbaca.
const place = (approval: Parameters<typeof placeApproval>[0], ctx: ApprovalPlacementContext = {}) => placeApproval(approval, { agentKnown: true, ...ctx, now: NOW });

/** Baris agen dari log apply worker: status tugas + fakta log. */
function agentRow(status: string, log?: { status: string; details?: Record<string, unknown> }, extra: Partial<AgentApplyRow> = {}): AgentApplyRow { // pembuat baris agen: status tugas, log opsional, dan field tambahan
  return { status, queue_job_id: "q1", job_type: "apply", ...(log ? agentLogFacts({ status: log.status, created_at: iso(NOW - 60_000), details: log.details ?? {} }) : {}), ...extra }; // gabungkan id antrean, jenis tugas, fakta dari log (waktu 1 menit lalu), dan field tambahan
}

// Pembantu pernyataan: tahap, tab, dan label hasil penempatan harus sama dengan harapan (label bawaan = label tahap).
const expectPlace = (got: ReturnType<typeof placeApproval>, tab: "pending" | "history", stage: ApprovalStage, label?: string) => {
  assert.equal(got.stage, stage); // tahap sesuai
  assert.equal(got.tab, tab); // tab sesuai (pending atau history)
  assert.equal(got.label, label ?? STAGE_LABEL[stage]); // label sesuai
};

// ---- keputusan pengguna dan masa berlaku -------------------------------------------------------------

// Yang dijamin: pending tampil Menunggu persetujuan, kecuali masa berlaku lewat (Riwayat, Kedaluwarsa).
test("pending: Menunggu persetujuan, kecuali sudah lewat masa berlaku (Riwayat, Kedaluwarsa)", () => {
  expectPlace(place({ status: "pending", expires_at: FUTURE }), "pending", "review", "Menunggu persetujuan"); // pending dengan masa berlaku di masa depan
  expectPlace(place({ status: "pending", expires_at: PAST }), "history", "expired", "Kedaluwarsa"); // pending dengan masa berlaku lewat
  expectPlace(place({ status: "pending" }), "pending", "review"); // tanpa masa berlaku: tetap menunggu
});

// Yang dijamin: ditolak dan kedaluwarsa di database masuk Riwayat.
test("ditolak dan kedaluwarsa di database: Riwayat", () => {
  expectPlace(place({ status: "rejected", expires_at: FUTURE }), "history", "rejected", "Ditolak"); // ditolak
  expectPlace(place({ status: "expired", expires_at: PAST }), "history", "expired", "Kedaluwarsa"); // kedaluwarsa
  // keputusan yang sudah diambil tidak hilang karena waktu: ditolak lewat masa berlaku tetap Ditolak
  expectPlace(place({ status: "rejected", expires_at: PAST }), "history", "rejected"); // ditolak yang masa berlakunya lewat tetap Ditolak
});

// Yang dijamin: status tak dikenal atau kosong masuk Riwayat dengan label statusnya dan tidak pernah melempar galat.
test("status yang tidak dikenal atau kosong: Riwayat dengan label statusnya, tidak pernah melempar galat", () => {
  const odd = place({ status: "dibatalkan" }); // status aneh "dibatalkan"
  assert.equal(odd.tab, "history"); // masuk Riwayat
  assert.match(odd.label, /dibatalkan/); // label memuat nama status
  assert.equal(place({}).tab, "history"); // objek kosong: Riwayat
  assert.equal(place(null).tab, "history"); // null: Riwayat
  assert.equal(place(undefined).tab, "history"); // undefined: Riwayat
});

// ---- disetujui: terkirim -> Riwayat ------------------------------------------------------------------

// Yang dijamin: disetujui dengan log success (agen atau email) masuk Riwayat, Terkirim.
test("disetujui dan ada log success (agen atau email): Riwayat, Terkirim", () => {
  expectPlace(place(approved(), { sent: true }), "history", "sent", "Terkirim"); // bukti terkirim dari luar
  // log success lebih menentukan daripada percobaan agen lain sesudahnya
  expectPlace(place(approved(), { sent: true, agent: agentRow("failed") }), "history", "sent"); // log success lebih menentukan daripada percobaan agen lain sesudahnya
  expectPlace(place(approved(), { sent: true, emailJob: { status: "pending" } }), "history", "sent"); // tugas email yang masih antre tidak mengubahnya
  // baris agen sendiri yang melaporkan success
  expectPlace(place(approved(), { agent: agentRow("completed", { status: "success" }) }), "history", "sent"); // baris agen yang melaporkan success
  expectPlace(place(approved(), { agent: agentRow("failed", { status: "success" }) }), "history", "sent"); // tugas failed dengan log success tetap Terkirim
  // log lama yang ditandai pengguna (details.manual) tetap dibaca sebagai terkirim
  expectPlace(place(approved(), { agent: agentRow("completed", { status: "success", details: { manual: true } }) }), "history", "sent"); // log lama yang ditandai pengguna tetap dibaca terkirim
});

// ---- disetujui tetapi belum terkirim -> Menunggu -----------------------------------------------------

// Yang dijamin: tugas agen antre atau berjalan masuk Menunggu, Sedang diproses.
test("disetujui, tugas agen antre atau berjalan: Menunggu, Sedang diproses", () => {
  expectPlace(place(approved(), { agent: agentRow("pending") }), "pending", "processing", "Sedang diproses"); // tugas pending
  expectPlace(place(approved(), { agent: agentRow("processing") }), "pending", "processing", "Sedang diproses"); // tugas processing
  // tugas ekstensi yang baru masuk antrean tanpa hambatan
  expectPlace(place(approved(), { agent: agentRow("pending", undefined, { job_type: "extension_apply", scheduled_at: iso(NOW - 30_000) }) }), "pending", "processing"); // tugas ekstensi yang baru masuk antrean
  // tugas email di antrean
  expectPlace(place(approved(), { emailJob: { status: "pending" } }), "pending", "processing"); // tugas email di antrean
  expectPlace(place(approved(), { emailJob: { status: "processing" } }), "pending", "processing"); // tugas email berjalan
});

// Yang dijamin: formulir terisi tetapi berhenti sebelum kirim masuk Menunggu, Terisi belum terkirim.
test("disetujui, formulir terisi tetapi berhenti sebelum kirim: Menunggu, Terisi belum terkirim", () => {
  const ready = agentRow("completed", { status: "ready", details: { submit_blocked: "not_allowed", fields_filled: 7 } }); // log ready dengan kirim tidak diizinkan dan 7 isian
  expectPlace(place(approved(), { agent: ready }), "pending", "filled_not_sent", "Terisi, belum terkirim"); // tahap filled_not_sent
  // tugas selesai tanpa log percobaan juga bukan terkirim
  expectPlace(place(approved(), { agent: agentRow("completed", undefined, { fields_filled: 3 }) }), "pending", "filled_not_sent"); // tugas selesai tanpa log juga bukan terkirim
});

// Yang dijamin: agen menunggu pengguna (kode, login, jawaban, izin ekstensi) masuk Menunggu, Perlu tindakanmu.
test("disetujui, agen menunggu pengguna (kode, login, jawaban, izin ekstensi): Menunggu, Perlu tindakanmu", () => {
  const until = iso(NOW + 600_000); // batas menunggu 10 menit ke depan
  expectPlace(place(approved(), { agent: agentRow("processing", { status: "awaiting_code", details: { awaiting_until: until, code_length: 6 } }) }), "pending", "needs_action", "Perlu tindakanmu"); // menunggu kode keamanan
  expectPlace(place(approved(), { agent: agentRow("processing", { status: "awaiting_login", details: { awaiting_until: until } }) }), "pending", "needs_action"); // menunggu login
  const questions = [{ key: "gaji", label: "Gaji yang diharapkan", kind: "text", required: true }]; // satu pertanyaan wajib
  expectPlace(place(approved(), { agent: agentRow("completed", { status: "ready", details: { submit_blocked: "required_remaining", questions } }) }), "pending", "needs_action"); // ada isian wajib tersisa dan pertanyaan
  // ekstensi tertahan izin situs
  const permission = agentRow("pending", undefined, { job_type: "extension_apply", error_message: "permission_required:dealls.com - Izin situs ATS belum diberikan di ekstensi.", scheduled_at: iso(NOW + 30_000) }); // ekstensi tertahan izin situs
  expectPlace(place(approved(), { agent: permission }), "pending", "needs_action"); // tahap needs_action
  // pengguna belum mengizinkan Ekstensi Browser, belum ada tugas
  expectPlace(place(approved(), { consentRequired: true }), "pending", "needs_action"); // pengguna belum mengizinkan Ekstensi Browser
});

// Yang dijamin: agen berhenti dan butuh tindakan (login, CAPTCHA, isian wajib kosong, dilewati) tetap di Menunggu.
test("disetujui, agen berhenti dan butuh tindakan (login, CAPTCHA, isian wajib kosong, dilewati): Menunggu", () => {
  for (const reason of ["auth_required", "captcha_blocked", "ai_prohibited", "login_timeout", "closed_posting", "external_redirect"]) { // enam alasan berhenti
    expectPlace(place(approved(), { agent: agentRow("completed", { status: "incomplete", details: { reason } }) }), "pending", "needs_action"); // tiap alasan menghasilkan needs_action
  }
  expectPlace(place(approved(), { agent: agentRow("completed", { status: "ready", details: { reason: "code_timeout" } }) }), "pending", "needs_action"); // kode salah atau waktu habis
  expectPlace(place(approved(), { agent: agentRow("completed", { status: "ready", details: { submit_blocked: "required_remaining", remaining_required: ["Nomor telepon"] } }) }), "pending", "needs_action"); // isian wajib masih kosong
  expectPlace(place(approved(), { agent: agentRow("failed", undefined, { error_message: "Job ini tidak punya tautan lowongan" }) }), "pending", "needs_action"); // tidak punya tautan lowongan: dilewati
  // tidak ada satu isian pun yang terisi
  expectPlace(place(approved(), { agent: agentRow("completed", undefined, { fields_filled: 0 }) }), "pending", "needs_action"); // tidak ada satu isian pun yang terisi
});

// Yang dijamin: kirim belum terkonfirmasi atau klaim terkunci masuk Menunggu, Perlu dicek.
test("disetujui, kirim belum terkonfirmasi atau klaim terkunci: Menunggu, Perlu dicek", () => {
  expectPlace(place(approved(), { agent: agentRow("completed", { status: "submit_unverified" }) }), "pending", "unverified", "Perlu dicek, kirim belum terkonfirmasi"); // log submit_unverified
  expectPlace(place(approved(), { agent: agentRow("completed", { status: "ready", details: { submit_blocked: "prior_unverified" } }) }), "pending", "unverified"); // kirim sebelumnya belum terverifikasi
  expectPlace(place(approved(), { agent: agentRow("completed", undefined, { claim_state: "locked_stuck" }) }), "pending", "unverified"); // klaim terkunci macet
});

// Yang dijamin: email tidak terkirim karena mode uji masuk Menunggu, Belum dikirim (mode uji).
test("disetujui, email tidak terkirim karena mode uji: Menunggu, Belum dikirim (mode uji)", () => {
  expectPlace(place(approved(), { emailJob: { status: "completed" }, testMode: true }), "pending", "test_mode", "Belum dikirim (mode uji)"); // tugas email selesai dalam mode uji
});

// Yang dijamin: agen gagal masih bisa dicoba lagi; bila masa berlaku habis ditutup sebagai kedaluwarsa.
test("disetujui, agen gagal: bisa dicoba lagi tetap di Menunggu, masa berlaku habis ditutup sebagai kedaluwarsa", () => {
  expectPlace(place(approved(), { agent: agentRow("failed", undefined, { error_message: "timeout" }) }), "pending", "failed_retry", "Belum terkirim, bisa dicoba lagi"); // agen gagal timeout
  expectPlace(place(approved(), { emailJob: { status: "failed", error_message: "smtp" } }), "pending", "failed_retry"); // email gagal
  expectPlace(place(approved({ expires_at: PAST }), { agent: agentRow("failed", undefined, { error_message: "timeout" }) }), "history", "expired", FAILED_CLOSED_LABEL); // gagal dan masa berlaku lewat: Riwayat dengan label khusus
  expectPlace(place(approved({ expires_at: PAST }), { emailJob: { status: "failed" } }), "history", "expired", FAILED_CLOSED_LABEL); // email gagal dan masa berlaku lewat
  // yang sudah terkirim tidak pernah ikut tertutup karena kedaluwarsa
  expectPlace(place(approved({ expires_at: PAST }), { sent: true }), "history", "sent"); // yang sudah terkirim tidak ikut tertutup
  // masa berlaku habis tetapi agen masih bekerja: tetap Menunggu
  expectPlace(place(approved({ expires_at: PAST }), { agent: agentRow("processing") }), "pending", "processing"); // agen masih bekerja: tetap Menunggu
  // formulir terisi tetapi masa berlaku habis: tidak bisa dicoba lagi, pindah ke Riwayat (25 November 2026)
  expectPlace(place(approved({ expires_at: PAST }), { agent: agentRow("completed", { status: "ready", details: { submit_blocked: "not_allowed" } }) }), "history", "expired", EXPIRED_NOT_SENT_LABEL); // formulir terisi tetapi masa berlaku habis: Riwayat
});

// Yang dijamin: disetujui tidak pernah berlabel Kedaluwarsa polos hanya karena waktu lewat.
test("temuan 22: disetujui tidak pernah berlabel Kedaluwarsa hanya karena waktu lewat", () => {
  // Pembaruan 26 November 2026 (keputusan Hans): tanpa tugas agen sama sekali, persetujuan yang habis masa berlakunya
  // tidak punya giliran yang ditunggu. Kartunya pindah ke Riwayat dan diberi tiga tindakan, bukan menggantung di
  // Menunggu giliran tanpa jalan keluar. Labelnya tetap "Kedaluwarsa, belum terkirim", bukan "Kedaluwarsa" polos.
  expectPlace(place(approved({ expires_at: PAST }), {}), "history", "expired", EXPIRED_NOT_SENT_LABEL); // tanpa tugas dan masa berlaku lewat: Riwayat, kedaluwarsa belum terkirim
  expectPlace(place(approved({ expires_at: PAST }), { sent: true }), "history", "sent", "Terkirim"); // terkirim tetap Terkirim
  for (const ctx of [{}, { agent: agentRow("processing") }, { agent: agentRow("completed", { status: "ready" }) }, { sent: true }]) { // empat konteks berbeda
    assert.notEqual(place(approved({ expires_at: PAST }), ctx).label, "Kedaluwarsa"); // label bukan "Kedaluwarsa" polos
  }
});

// Yang dijamin: disetujui tanpa tugas agen masuk Menunggu giliran; status belum terbaca masuk Menunggu juga.
test("disetujui, belum ada tugas agen: Menunggu, Disetujui belum terkirim; status belum terbaca: Menunggu", () => {
  expectPlace(place(approved(), {}), "pending", "not_started", "Menunggu giliran"); // tanpa tugas: menunggu giliran
  expectPlace(place(approved(), { agent: undefined, agentKnown: true }), "pending", "not_started"); // agen undefined tetap menunggu giliran
  expectPlace(place(approved(), { agentKnown: false }), "pending", "checking", "Status belum terbaca"); // status agen belum terbaca: label Status belum terbaca
  // status belum terbaca tidak menyembunyikan bukti terkirim yang sudah ada
  expectPlace(place(approved(), { agentKnown: false, sent: true }), "history", "sent"); // bukti terkirim menang atas status belum terbaca
});

// Yang dijamin: status agen tidak terbaca dan masa berlaku habis masuk Riwayat, tidak menggelembungkan tab Menunggu.
test("E2E 26 Nov: disetujui, masa berlaku habis, status agen tidak terbaca -> Riwayat, tidak menggelembungkan tab Menunggu", () => {
  expectPlace(place(approved({ expires_at: PAST }), { agentKnown: false }), "history", "expired", EXPIRED_UNKNOWN_LABEL); // label khusus kedaluwarsa tak diketahui
  assert.doesNotMatch(EXPIRED_UNKNOWN_LABEL, /belum terkirim/i); // label tidak menyebut belum terkirim
  // belum lewat masa berlaku: tetap Menunggu (belum pasti apa-apa)
  expectPlace(place(approved({ expires_at: FUTURE }), { agentKnown: false }), "pending", "checking", "Status belum terbaca"); // masa berlaku belum lewat: tetap Menunggu
  // bukti terkirim tetap menang, dan tugas yang masih jalan tidak ikut ditutup
  expectPlace(place(approved({ expires_at: PAST }), { agentKnown: false, sent: true }), "history", "sent"); // bukti terkirim tetap menang
  expectPlace(place(approved({ expires_at: PAST }), { agentKnown: false, agent: agentRow("processing") }), "pending", "processing"); // tugas yang masih jalan tidak ikut ditutup
  // pending murni yang lewat masa berlaku (kedaluwarsa lazy: status tetap pending di database) juga ke Riwayat
  expectPlace(place({ status: "pending", expires_at: PAST }, { agentKnown: false }), "history", "expired", "Kedaluwarsa"); // pending murni yang lewat masa berlaku juga ke Riwayat
});

// Yang dijamin: hitungan Menunggu dipecah (menunggu keputusan dan belum selesai); angka "menunggu keputusan" sama dengan hitungan Beranda.
test("E2E 26 Nov: hitungan Menunggu dipecah menjadi menunggu keputusan dan belum selesai, dan 'menunggu keputusan' sama dengan hitungan Beranda", () => {
  const rows = [ // data: 2 pending baru, 16 kartu lama, 1 tugas berjalan
    { id: "p1", status: "pending", expires_at: FUTURE }, // pending baru pertama
    { id: "p2", status: "pending", expires_at: FUTURE }, // pending baru kedua
    // 16 kartu lama: pending lazy-kedaluwarsa dan disetujui dengan status agen tidak terbaca
    ...Array.from({ length: 8 }, (_, i) => ({ id: `lazy-${i}`, status: "pending", expires_at: PAST })),
    ...Array.from({ length: 8 }, (_, i) => ({ id: `old-${i}`, status: "approved", expires_at: PAST })),
    { id: "jalan", status: "approved", expires_at: FUTURE },
  ];
  const tabs = splitApprovalTabs(rows, (r) => ({ agentKnown: false, ...(r.id === "jalan" ? { agent: agentRow("processing") } : {}) }), NOW); // bagi ke dua tab; status agen belum terbaca kecuali kartu "jalan"
  const parts = pendingBreakdown(tabs); // hitung pecahan Menunggu
  assert.deepEqual(parts, { review: 2, inProgress: 1, total: 3 }); // 2 review, 1 diproses, total 3
  assert.equal(tabs.history.length, 16); // 16 kartu lama masuk Riwayat
  assert.deepEqual( // delapan teratas
    tabs.history.slice(0, 8).map((p) => p.placement.label),
    Array.from({ length: 8 }, () => "Kedaluwarsa"), // semuanya berlabel Kedaluwarsa
  );
  // Beranda menghitung persetujuan pending yang belum kedaluwarsa dengan aturan yang sama.
  const urgent = summarizeUrgentActions({ pendingApprovals: rows.filter((r) => r.status === "pending"), history: rows.filter((r) => r.status !== "pending"), now: NOW }); // Beranda menghitung dengan aturan yang sama
  assert.equal(urgent.pendingApprovalsCount, parts.review); // hitungan menunggu keputusan sama
});

// ---- E2E-01: disetujui tetapi sengaja tidak diantre (LinkedIn, email langsung) ----------------------

// Yang dijamin: disetujui tanpa antrean: LinkedIn "Perlu diisi sendiri"; email langsung "Kirim lewat panel Email"; bukan Menunggu giliran.
test("disetujui tanpa antrean: LinkedIn berlabel Perlu diisi sendiri, email langsung Kirim lewat panel Email, bukan Menunggu giliran", () => {
  expectPlace(place(approved(), { notQueued: "manual" }), "pending", "fill_yourself", "Perlu diisi sendiri"); // jalur manual
  expectPlace(place(approved(), { notQueued: "email_direct" }), "pending", "send_by_email", "Kirim lewat panel Email"); // jalur email langsung
  // tanpa petunjuk jalur, perilaku lama tetap: belum ada tugas = Menunggu giliran
  expectPlace(place(approved(), { notQueued: null }), "pending", "not_started", "Menunggu giliran"); // tanpa petunjuk jalur: perilaku lama menunggu giliran
  expectPlace(place(approved(), {}), "pending", "not_started", "Menunggu giliran"); // konteks kosong: sama
  assert.doesNotMatch(`${STAGE_LABEL.fill_yourself} ${STAGE_LABEL.send_by_email}`, /giliran|antre/i); // label dua tahap baru tidak menyebut giliran atau antre
});

// Yang dijamin: bukti nyata mengalahkan label jalur (terkirim, email berjalan, email gagal, mode uji).
test("disetujui tanpa antrean: bukti nyata mengalahkan label jalur (terkirim, email berjalan, email gagal, mode uji)", () => {
  expectPlace(place(approved(), { notQueued: "email_direct", sent: true }), "history", "sent"); // terkirim
  expectPlace(place(approved(), { notQueued: "email_direct", emailJob: { status: "pending" } }), "pending", "processing"); // email berjalan
  expectPlace(place(approved(), { notQueued: "email_direct", emailJob: { status: "failed", error_message: "smtp" } }), "pending", "failed_retry"); // email gagal
  expectPlace(place(approved(), { notQueued: "email_direct", testMode: true, emailJob: { status: "completed" } }), "pending", "test_mode"); // mode uji
  expectPlace(place(approved(), { notQueued: "manual", agentKnown: false }), "pending", "checking"); // status belum terbaca
  expectPlace(place(approved(), { notQueued: "manual", agent: agentRow("completed", undefined, { claim_state: "abandoned" }) }), "history", "replaced"); // klaim dilepas: diganti
});

// Yang dijamin: disetujui tanpa antrean dan tanpa tugas ditutup saat masa berlaku habis.
test("disetujui tanpa antrean dan tanpa tugas: ditutup saat masa berlaku habis (tidak menumpuk di Menunggu tanpa tombol apa pun)", () => {
  expectPlace(place(approved({ expires_at: PAST }), { notQueued: "manual" }), "history", "expired", EXPIRED_NOT_SENT_LABEL); // manual
  expectPlace(place(approved({ expires_at: PAST }), { notQueued: "email_direct" }), "history", "expired", EXPIRED_NOT_SENT_LABEL); // email langsung
  // email yang sedang berjalan, atau selesai dalam mode uji, tidak ikut ditutup
  expectPlace(place(approved({ expires_at: PAST }), { notQueued: "email_direct", emailJob: { status: "processing" } }), "pending", "processing"); // email berjalan tidak ikut ditutup
  expectPlace(place(approved({ expires_at: PAST }), { notQueued: "email_direct", testMode: true, emailJob: { status: "completed" } }), "pending", "test_mode"); // mode uji tidak ikut ditutup
  // jalur antrean biasa tanpa tugas juga ditutup (keputusan Hans 26 November 2026), tetapi hanya bila status agen terbaca
  expectPlace(place(approved({ expires_at: PAST }), {}), "history", "expired", EXPIRED_NOT_SENT_LABEL); // jalur antrean biasa tanpa tugas juga ditutup
  expectPlace(place(approved({ expires_at: PAST }), { agentKnown: false }), "history", "expired", EXPIRED_UNKNOWN_LABEL); // status belum terbaca: label tak diketahui
  // masa berlaku masih ada: tetap Menunggu giliran
  expectPlace(place(approved({ expires_at: FUTURE }), {}), "pending", "not_started", "Menunggu giliran"); // masa berlaku masih ada: Menunggu giliran
  // yang sudah terkirim tidak pernah ikut tertutup
  expectPlace(place(approved({ expires_at: PAST }), { notQueued: "manual", sent: true }), "history", "sent"); // terkirim tidak ikut tertutup
});

// Yang dijamin: kartu tanpa antrean diganti penjelasan jalurnya, tanpa tombol sudah terkirim.
test("kabel: kartu tanpa antrean diganti penjelasan jalurnya, tanpa tombol sudah terkirim", () => {
  const status = read("../src/components/AgentApplyStatus.tsx"); // baca source status agen
  assert.match(status, /if \(notQueued && !row\) return <NotQueuedNotice/); // tanpa antrean dan tanpa baris: tampilkan penjelasan
  const notice = read("../src/components/NotQueuedNotice.tsx"); // baca source penjelasan
  assert.doesNotMatch(notice, /markApprovalSent|mark-sent|<button/); // tidak ada tombol atau penanda tandai terkirim
  const page = read("../src/routes/approvals.tsx"); // baca source halaman
  assert.match(page, /fill_yourself:\s+\{ icon: AlertCircle/); // ikon untuk tahap isi sendiri
  assert.match(page, /send_by_email:\s+\{ icon: AlertCircle/); // ikon untuk tahap kirim lewat email
});

// Yang dijamin: klaim kirim dilepas karena persetujuan baru: Riwayat, Diganti persetujuan baru.
test("klaim kirim dilepas karena pengguna membuat persetujuan baru: Riwayat, Diganti persetujuan baru", () => {
  expectPlace(place(approved(), { agent: agentRow("completed", undefined, { claim_state: "abandoned" }) }), "history", "replaced", "Diganti persetujuan baru"); // klaim ditinggalkan
  // tetapi bila ternyata sudah terkirim, Terkirim yang menang
  expectPlace(place(approved(), { sent: true, agent: agentRow("completed", undefined, { claim_state: "abandoned" }) }), "history", "sent"); // bila ternyata sudah terkirim, Terkirim menang
});

// ---- invarian: Riwayat hanya terkirim atau ditutup ---------------------------------------------------

// Yang dijamin: Riwayat hanya memuat tahap terkirim, ditolak, kedaluwarsa, diganti, dan ditutup; tahap lain di Menunggu.
test("Riwayat hanya memuat tahap terkirim, ditolak, kedaluwarsa, diganti, dan ditutup; semua tahap lain di Menunggu", () => {
  const history: ApprovalStage[] = ["sent", "rejected", "expired", "replaced", "closed"]; // lima tahap Riwayat
  const examples: Array<[ApprovalStage, ReturnType<typeof placeApproval>]> = [ // satu contoh untuk setiap tahap
    ["review", place({ status: "pending", expires_at: FUTURE })],
    ["checking", place(approved(), { agentKnown: false })],
    ["not_started", place(approved())],
    ["fill_yourself", place(approved(), { notQueued: "manual" })],
    ["send_by_email", place(approved(), { notQueued: "email_direct" })],
    ["processing", place(approved(), { agent: agentRow("processing") })],
    ["needs_action", place(approved(), { consentRequired: true })],
    ["filled_not_sent", place(approved(), { agent: agentRow("completed", { status: "ready" }) })],
    ["unverified", place(approved(), { agent: agentRow("completed", { status: "submit_unverified" }) })],
    ["test_mode", place(approved(), { testMode: true })],
    ["failed_retry", place(approved(), { agent: agentRow("failed") })],
    ["sent", place(approved(), { sent: true })],
    ["rejected", place({ status: "rejected" })],
    ["expired", place({ status: "expired" })],
    ["replaced", place(approved(), { agent: agentRow("completed", undefined, { claim_state: "abandoned" }) })],
    ["closed", place(approved(), { agent: agentRow("completed", undefined, { claim_state: "closed" }) })],
  ];
  assert.equal(new Set(examples.map(([stage]) => stage)).size, Object.keys(STAGE_LABEL).length, "setiap tahap punya contoh"); // setiap tahap punya contoh; jumlah contoh sama dengan jumlah label tahap
  for (const [stage, got] of examples) { // untuk setiap tahap
    assert.equal(got.stage, stage); // tahap hasil sama dengan yang diharapkan
    assert.equal(got.tab, history.includes(stage) ? "history" : "pending", stage); // tab Riwayat hanya untuk lima tahap tadi
  }
});

// Yang dijamin: label tahap berbahasa Indonesia, tanpa tanda seru dan em dash.
test("label tahap: bahasa Indonesia, tanpa tanda seru dan tanpa em dash", () => {
  for (const [stage, label] of [...Object.entries(STAGE_LABEL), ["failed_closed", FAILED_CLOSED_LABEL]]) { // semua label tahap ditambah label ditutup gagal
    assert.ok(label.length > 0, stage); // label tidak kosong
    assert.doesNotMatch(label, /!|—|–/, stage); // tidak memuat tanda seru, em dash, atau en dash
  }
  assert.equal(STAGE_LABEL.processing, "Sedang diproses"); // label Sedang diproses
  assert.equal(STAGE_LABEL.filled_not_sent, "Terisi, belum terkirim"); // label Terisi belum terkirim
  assert.equal(STAGE_LABEL.sent, "Terkirim"); // label Terkirim
});

// ---- membagi daftar ke dua tab -----------------------------------------------------------------------

// Yang dijamin: pembagian dua tab: belum terkirim tetap di Menunggu, review di atas, Riwayat hanya terkirim atau ditutup.
test("splitApprovalTabs: yang belum terkirim tetap di Menunggu, review di atas, Riwayat hanya terkirim atau ditutup", () => {
  type Row = { id: string; status: string; expires_at: string }; // tipe baris
  const rows: Row[] = [ // tujuh baris: berbagai keadaan
    { id: "disetujui-diproses", status: "approved", expires_at: FUTURE },
    { id: "ditolak", status: "rejected", expires_at: FUTURE },
    { id: "disetujui-terkirim", status: "approved", expires_at: FUTURE },
    { id: "menunggu-review", status: "pending", expires_at: FUTURE },
    { id: "disetujui-terisi", status: "approved", expires_at: FUTURE },
    { id: "kedaluwarsa", status: "expired", expires_at: PAST },
    { id: "disetujui-gagal", status: "approved", expires_at: FUTURE },
  ];
  const ctx: Record<string, ApprovalPlacementContext> = { // konteks per baris
    "disetujui-diproses": { agent: agentRow("processing") },
    "disetujui-terkirim": { sent: true },
    "disetujui-terisi": { agent: agentRow("completed", { status: "ready", details: { submit_blocked: "not_allowed" } }) },
    "disetujui-gagal": { agent: agentRow("failed") },
  };
  const tabs = splitApprovalTabs(rows, (r) => ({ agentKnown: true, ...(ctx[r.id] ?? {}) }), NOW); // pecah ke dua tab
  assert.deepEqual(tabs.pending.map((p) => p.item.id), ["menunggu-review", "disetujui-diproses", "disetujui-terisi", "disetujui-gagal"]); // urutan Menunggu: review dulu, lalu yang lain
  assert.deepEqual(tabs.pending.map((p) => p.placement.label), ["Menunggu persetujuan", "Sedang diproses", "Terisi, belum terkirim", "Belum terkirim, bisa dicoba lagi"]); // label Menunggu
  assert.deepEqual(tabs.history.map((p) => p.item.id), ["ditolak", "disetujui-terkirim", "kedaluwarsa"]); // isi Riwayat
  assert.deepEqual(tabs.history.map((p) => p.placement.label), ["Ditolak", "Terkirim", "Kedaluwarsa"]); // label Riwayat
  assert.equal(tabs.pending.length + tabs.history.length, rows.length); // semua baris terbagi tanpa hilang
  // tidak ada baris di Riwayat yang belum terkirim atau belum ditutup
  for (const p of tabs.history) assert.ok(["sent", "rejected", "expired", "replaced"].includes(p.placement.stage), p.item.id); // Riwayat hanya berisi tahap terkirim atau ditutup
  assert.deepEqual(splitApprovalTabs([], () => ({}), NOW), { pending: [], history: [] }); // daftar kosong menghasilkan dua tab kosong
});

// ---- kabel layar (suite ini tidak punya DOM: membaca teks sumber) -----------------------------------

// Yang dijamin: halaman Persetujuan membagi tab lewat splitApprovalTabs dan memasang kartu agen di tab mana pun.
test("kabel: halaman Persetujuan membagi tab lewat splitApprovalTabs dan memasang kartu agen di tab mana pun", () => {
  const page = read("../src/routes/approvals.tsx"); // baca source halaman
  assert.match(page, /import \{[^}]*\bpendingBreakdown\b[^}]*\bsplitApprovalTabs\b[^}]*\} from "@\/lib\/approvalTabs"/); // impor fungsi pembagi dan pemecah hitungan
  assert.match(page, /data-testid="pending-breakdown"/); // penanda uji untuk rincian hitungan
  // BL-023: persetujuan yang statusnya belum terbaca (bacaan pertama) ditahan dulu, jadi daftar yang dibagi disaring heldIds.
  assert.match(page, /const allApprovals = \[\.\.\.pendingApprovals, \.\.\.history\];/); // daftar semua persetujuan = menunggu + riwayat
  assert.match(page, /splitApprovalTabs\(allApprovals\.filter\(\(a\) => !heldIds\.has\(a\.id\)\)/); // pembagian memakai daftar yang sudah menyaring yang ditahan
  assert.match(page, /activeTab === 'pending' \? tabs\.pending : tabs\.history/); // tab aktif memilih daftar yang dirender
  assert.match(page, /count: heldIds\.size > 0 \? '…' : tabs\.pending\.length/); // hitungan tab Menunggu (tanda … saat masih menahan)
  assert.match(page, /count: heldIds\.size > 0 \? '…' : tabs\.history\.length/); // hitungan tab Riwayat
  assert.match(page, /\{placement\.label\}/); // label penempatan ditampilkan
  assert.match(page, /placement\.stage === 'review'/); // tahap review punya perlakuan khusus
  // kartu agen tidak lagi terkunci pada tab Riwayat
  assert.doesNotMatch(page, /activeTab === 'history' && request\.status === 'approved'/); // kartu agen tidak lagi terkunci pada tab Riwayat
  assert.doesNotMatch(page, /handleTabChange\('history'\)/); // tidak ada pemindahan tab otomatis ke Riwayat
  assert.match(page, /\{approved && \(\s*<AgentApplyStatus/); // kartu agen tampil untuk yang disetujui
  assert.match(page, /\{approved &&[\s\S]*?<EmailApplyPanel/); // panel email tampil untuk yang disetujui
});

// Yang dijamin: toast izin ekstensi menyebut tab Menunggu, tempat kartunya berada.
test("kabel: toast izin ekstensi menyebut tab Menunggu, tempat kartunya berada", () => {
  const src = read("../src/lib/extensionConsent.ts"); // baca source
  assert.match(src, /EXTENSION_CONSENT_REQUIRED_TOAST = "Disetujui\. Izinkan ekstensi browser untuk mengisi formulirnya di tab Menunggu\."/); // teks toast tepat seperti ini
});

// ---- kedaluwarsa dengan pertanyaan tertunda (Dealls, 26 November 2026) ----------------------------------------

// Yang dijamin: disetujui, masa berlaku habis, masih ada pertanyaan tertunda: Riwayat Kedaluwarsa, bukan Perlu tindakanmu.
test("disetujui, masa berlaku habis, masih ada pertanyaan tertunda: Riwayat Kedaluwarsa, bukan Perlu tindakanmu", () => {
  const questions = [{ key: "lokasi", label: "Lokasi (wajib)", kind: "text", required: true }]; // satu pertanyaan wajib
  const stale = agentRow("completed", { status: "incomplete", details: { channel: "extension", reason: "partly_filled", questions } }, { job_type: "extension_apply", channel: "extension" }); // log ekstensi yang mengandung pertanyaan
  expectPlace(place(approved({ expires_at: PAST }), { agent: stale }), "history", "expired", EXPIRED_NOT_SENT_LABEL); // masa berlaku habis: Riwayat
  // masih berlaku: tetap menunggu jawaban
  expectPlace(place(approved({ expires_at: FUTURE }), { agent: stale }), "pending", "needs_action", "Perlu tindakanmu"); // masih berlaku: tetap menunggu jawaban
  // izin ekstensi belum diberikan tetapi masa berlaku habis: tidak ada lagi yang bisa diizinkan
  expectPlace(place(approved({ expires_at: PAST }), { agent: stale, consentRequired: true }), "history", "expired", EXPIRED_NOT_SENT_LABEL); // izin ekstensi belum diberikan tetapi masa berlaku habis: tidak ada lagi yang bisa diizinkan
});

// Yang dijamin: masa berlaku habis tidak menutup tugas yang masih berjalan, menunggu kode, atau kirim yang belum terkonfirmasi.
test("masa berlaku habis tidak menutup tugas yang masih berjalan, menunggu kode, atau kirim yang belum terkonfirmasi", () => {
  expectPlace(place(approved({ expires_at: PAST }), { agent: agentRow("processing") }), "pending", "processing"); // tugas berjalan
  const until = iso(NOW + 600_000); // batas menunggu 10 menit ke depan
  expectPlace(
    place(approved({ expires_at: PAST }), { agent: agentRow("processing", { status: "awaiting_code", details: { awaiting_until: until, code_length: 6 } }) }), // menunggu kode keamanan
    "pending",
    "needs_action",
  );
  expectPlace(place(approved({ expires_at: PAST }), { agent: agentRow("completed", { status: "submit_unverified" }) }), "pending", "unverified"); // kirim belum terkonfirmasi
});

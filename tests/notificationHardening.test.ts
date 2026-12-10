// Tes unit + pembaca-source untuk src/lib/apiErrors.ts (describeApiError), claimResolution.ts, agentApplyStatus.ts, serta kartu notifikasi, automationApi, dan LockedClaimBanner.
// Jalankan: node --test pada file tes ini. Konsep: kode galat dari backend (otp_daily_limit, kapso_not_configured, claim_in_progress, dan lain-lain) dipetakan ke pesan Indonesia sendiri; teks mentah server atau nama penyedia tidak boleh bocor ke layar.
// Padanan Laravel: unit test handler Exception yang memetakan kode ke pesan lang/, plus test klaim terkunci.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ApiError, describeApiError } from "../src/lib/apiErrors.ts"; // kelas galat HTTP dan pembuat pesannya
import { classifyClaimResolveError, shouldShowLockedClaimBanner } from "../src/lib/claimResolution.ts"; // pemilah galat penyelesaian klaim dan penentu banner
import { AGENT_ABANDONED_LABEL, describeAgentApply } from "../src/lib/agentApplyStatus.ts"; // label klaim ditinggalkan dan tampilan status agen

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const body = (o: unknown) => JSON.stringify(o); // helper: ubah objek menjadi JSON string seperti isi respons

// Tes: OTP; batas harian, cooldown, dan batas percobaan punya pesan sendiri dan tidak mengulang teks server.
test("OTP: batas harian, cooldown, dan batas percobaan punya pesan sendiri dan tidak mengulang teks server", () => {
  const daily = describeApiError(new ApiError(429, body({ error: "teks server apa pun", code: "otp_daily_limit" })), "Gagal mengirim OTP."); // 429 batas harian
  assert.match(daily, /5 permintaan per akun dan 5 per nomor dalam 24 jam/); // pesan menyebut batas 5 per akun dan nomor per 24 jam
  assert.doesNotMatch(daily, /teks server apa pun/); // teks server tidak diulang

  const cooldown = describeApiError(new ApiError(429, body({ error: "x", code: "otp_cooldown" }))); // 429 cooldown
  assert.match(cooldown, /sekitar satu menit/); // pesan menyebut sekitar satu menit
  const attempts = describeApiError(new ApiError(429, body({ error: "x", code: "otp_too_many_attempts" })));
  assert.match(attempts, /Batas percobaan kode OTP tercapai/); // pesan batas percobaan
  assert.notEqual(daily, cooldown); // tiga pesan harus berbeda
  assert.notEqual(cooldown, attempts);
  // Tanpa kode khusus, 429 tetap memakai pesan umum
  assert.match(describeApiError(new ApiError(429, body({ error: "x" }))), /Terlalu banyak permintaan\./); // 429 tanpa kode khusus: pesan umum
});

// Tes: OTP salah, kedaluwarsa, tidak ada, dan nomor tidak valid terbaca jelas.
test("OTP: kode salah, kedaluwarsa, tidak ada, dan nomor tidak valid terbaca jelas", () => {
  assert.match(describeApiError(new ApiError(400, body({ error: "x", code: "otp_mismatch" }))), /Kode OTP salah/); // kode salah
  assert.match(describeApiError(new ApiError(400, body({ error: "x", code: "otp_expired" }))), /kedaluwarsa/);
  assert.match(describeApiError(new ApiError(400, body({ error: "x", code: "otp_not_found" }))), /Minta kode baru/); // minta kode baru
  assert.match(describeApiError(new ApiError(400, body({ error: "x", code: "invalid_whatsapp_phone" }))), /\+628/); // format nomor +628
});

// Tes: galat generik tidak menampilkan teks penyedia (kirim gagal, sakelar mati, server belum siap).
test("galat generik: kirim gagal, sakelar mati, dan server belum siap tidak menampilkan teks penyedia", () => {
  const send = describeApiError(new ApiError(502, body({ error: "Kapso 131030 token abc", code: "whatsapp_send_failed" }))); // 502 pengiriman WhatsApp gagal
  assert.match(send, /gagal dikirim ke WhatsApp/); // pesan gagal dikirim
  assert.doesNotMatch(send, /Kapso|131030|abc/); // nama penyedia dan nomor galat tidak bocor
  assert.match(describeApiError(new ApiError(503, body({ error: "x", code: "notifications_disabled" }))), /Notifikasi WhatsApp belum tersedia/); // sakelar notifikasi mati
  for (const code of ["otp_not_configured", "otp_attempts_unavailable", "kapso_not_configured", "notification_tables_unavailable"]) { // empat kode 503 konfigurasi
    assert.match(describeApiError(new ApiError(503, body({ error: "x", code }))), /Notifikasi WhatsApp belum tersedia/, code); // semuanya: notifikasi belum tersedia
  }
});

// Tes: 500 generik dari server; pengguna melihat pesan layar sendiri, bukan teks server.
test("jawaban 500 generik server: pengguna melihat pesan layar sendiri, bukan teks server", () => {
  for (const code of ["internal_error", "otp_request_failed", "preferences_failed", "rerun_failed", "mark_failed", "claim_resolve_failed"]) { // enam kode 500
    const msg = describeApiError(new ApiError(500, body({ error: "Terjadi kesalahan pada server", code })), "Gagal menyimpan preferensi notifikasi."); // pesan cadangan layar dipakai
    assert.match(msg, /^Gagal menyimpan preferensi notifikasi\. Server sedang bermasalah/, code); // diawali pesan cadangan dan 'Server sedang bermasalah'
    assert.doesNotMatch(msg, /Terjadi kesalahan pada server/, code); // teks server tidak tampil
  }
  assert.match(describeApiError(new ApiError(400, body({ error: "x", code: "invalid_id" }))), /ID tidak valid/); // kode id tidak valid
  assert.match(describeApiError(new ApiError(400, body({ error: "x", code: "account_email_unavailable" }))), /Email akunmu belum terkonfirmasi/);
});

// Tes: klaim terkunci; 409 claim_in_progress, already_resolved, dan already_logged dipilah dari galat biasa.
test("klaim terkunci: 409 claim_in_progress, already_resolved, dan already_logged dipilah dari galat biasa", () => {
  const inProgress = classifyClaimResolveError(new ApiError(409, body({ error: "x", code: "claim_in_progress" })), "gagal"); // claim_in_progress
  assert.equal(inProgress.kind, "in_progress"); // jenis in_progress
  assert.match(inProgress.message, /masih berjalan/);

  for (const code of ["already_resolved", "already_logged", "claim_not_found"]) { // tiga kode yang berarti sudah selesai
    const done = classifyClaimResolveError(new ApiError(409, body({ error: "x", code })), "gagal");
    assert.equal(done.kind, "already_done", code); // jenis already_done
  }
  assert.match(classifyClaimResolveError(new ApiError(409, body({ error: "x", code: "already_resolved" })), "gagal").message, /sudah diselesaikan/); // pesan menyebut sudah diselesaikan

  // Kode yang sama dengan status lain, 409 tanpa kode dikenal, dan 500 tetap galat biasa (pesan tampil di banner).
  assert.equal(classifyClaimResolveError(new ApiError(500, body({ error: "x", code: "claim_in_progress" })), "gagal").kind, "other"); // kode sama tetapi status 500: galat biasa
  assert.equal(classifyClaimResolveError(new ApiError(409, body({ error: "x", code: "lainnya" })), "gagal").kind, "other"); // 409 dengan kode tak dikenal: galat biasa
  assert.equal(classifyClaimResolveError(new ApiError(500, body({ error: "Terjadi kesalahan pada server", code: "claim_resolve_failed" })), "Gagal menyelesaikan.").kind, "other");
  assert.equal(classifyClaimResolveError(new Error("Failed to fetch"), "gagal").kind, "other"); // galat jaringan: galat biasa
});

// Tes: banner klaim terkunci hanya untuk locked_stuck tanpa log kirim; selesai atau terkirim menyembunyikannya.
test("banner klaim terkunci hanya untuk locked_stuck tanpa log kirim; selesai (abandoned) atau terkirim menyembunyikannya", () => {
  assert.equal(shouldShowLockedClaimBanner("locked_stuck", undefined), true); // locked_stuck tanpa log: tampil
  assert.equal(shouldShowLockedClaimBanner("locked_stuck", "incomplete"), true);
  assert.equal(shouldShowLockedClaimBanner("locked_stuck", "success"), false); // log sukses: sembunyi
  assert.equal(shouldShowLockedClaimBanner("locked_stuck", "submit_unverified"), false); // submit_unverified: sembunyi
  for (const state of ["abandoned", "in_progress", "submitted", "none", undefined, null]) { // status klaim lain
    assert.equal(shouldShowLockedClaimBanner(state, undefined), false, String(state)); // tidak tampil
  }
});

// Tes: kartu riwayat dengan klaim abandoned tidak lagi 'terkunci' dan tidak menawarkan email atau pemulihan.
test("kartu riwayat: klaim abandoned tidak lagi 'terkunci' dan tidak menawarkan email atau pemulihan", () => {
  const view = describeAgentApply({ status: "processing", claim_state: "abandoned", claim_channel: "worker" }); // klaim ditinggalkan oleh worker
  assert.equal(view.label, AGENT_ABANDONED_LABEL); // label khusus ditinggalkan
  assert.equal(view.suggestEmail, false); // tidak menyarankan kirim email
  assert.notEqual(view.label, "Pengiriman terkunci — perlu pemeriksaan manual");
  // Bila lamaran ternyata tercatat terkirim, log kirim tetap menang.
  assert.equal(describeAgentApply({ status: "completed", log_status: "success", claim_state: "abandoned" }).tone, "sent"); // log kirim sukses tetap menang
});

// Tes pembaca-source: kartu notifikasi tidak mengirim email atau Telegram dan menampilkan email akun read-only.
test("wiring: kartu notifikasi tidak mengirim emailAddress/Telegram dan menampilkan email akun read-only", () => {
  const card = read("../src/components/NotificationSettingsCard.tsx"); // source kartu notifikasi
  assert.doesNotMatch(card, /emailAddress:/); // dilarang: mengirim alamat email
  assert.doesNotMatch(card, /telegramChatId|telegramEnabled/);
  assert.match(card, /readOnly/); // wajib: kolom read-only
  assert.match(card, /tidak bisa diubah/i); // wajib: tulisan tidak bisa diubah
  assert.match(card, /notificationsUnavailable\(/);

  const api = read("../src/services/automationApi.ts"); // source klien API
  assert.doesNotMatch(api, /telegramChatId|telegramEnabled/);
  assert.match(api, /'abandoned'/); // wajib: status abandoned dikenal

  const banner = read("../src/components/LockedClaimBanner.tsx"); // source banner klaim terkunci
  assert.match(banner, /classifyClaimResolveError/); // wajib: memakai pemilah galat
  assert.match(banner, /shouldShowLockedClaimBanner/);
  assert.match(banner, /setDone\(true\)/); // wajib: menandai selesai setelah berhasil
});

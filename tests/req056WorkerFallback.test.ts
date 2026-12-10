// Tes unit untuk src/lib/agentApplyStatus.ts, agentEvidence.ts, outcomeActions.ts, selfFillActions.ts, dan extensionWaitReason.ts: kartu Persetujuan saat agen server (worker) gagal dan lamaran dialihkan ke ekstensi.
// Jalankan: node --test pada file tes ini. Bentuk details log sama dengan yang ditulis worker. Dua kasus: ekstensi belum tersambung (pengguna diberi jalan manual) dan dialihkan otomatis (tugas ekstensi diantre).
// Padanan Laravel: unit test view model status job queue (failed, retry, manual) dengan fixture log.
import { test } from "node:test";
import assert from "node:assert/strict"; // node:test (named export)
import {
  AGENT_WORKER_FAILED_HANDOFF_LABEL, // label dan petunjuk untuk worker gagal
  AGENT_WORKER_FAILED_NOT_CONNECTED_HINT,
  AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL,
  describeHandoffReason, // alasan peralihan dalam kalimat
  describeLogOutcome, // tampilan hasil log agen
  type AgentApplyRow,
} from "../src/lib/agentApplyStatus.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembaca fakta log
import { panelActions } from "../src/lib/outcomeActions.ts"; // daftar tombol panel kartu
import { canFinishByHand, cardActions } from "../src/lib/selfFillActions.ts"; // tombol tambahan dan aturan 'boleh selesaikan manual'
import { NO_EXTENSION_SEEN_AFTER_MS } from "../src/lib/extensionWaitReason.ts"; // ambang waktu 'ekstensi belum terlihat'

// STATUS REQ-056: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/req056WorkerFallback.test.ts) | E2E BELUM
// Kartu /approvals untuk peralihan worker -> ekstensi (REQ-056). Bentuk details sama dengan yang ditulis worker
// (worker/src/handlers/apply.ts dan lib/extensionFallback.ts).

const NOW = Date.parse("2026-12-05T10:00:00Z"); // waktu tetap agar tes deterministik
const URL_TT = "https://sdg.teamtailor.com/jobs/8819526-hse-officer"; // URL lowongan contoh dari portal Teamtailor

function row(details: Record<string, unknown>, status = "incomplete", extra: Partial<AgentApplyRow> = {}): AgentApplyRow { // helper: baris agen dari detail log; detail dasar sudah memuat reason partly_filled
  return {
    status: "completed",
    queue_job_id: "q1",
    job_type: "apply",
    ...agentLogFacts({ status, created_at: new Date(NOW - 60_000).toISOString(), details: { submit_clicked: false, reason: "partly_filled", ...details } }), // fakta log dibuat dari detail dan status
    ...extra,
  };
}
const input = (r: AgentApplyRow, over: Record<string, unknown> = {}) => ({ stage: "needs_action", approvalStatus: "approved", row: r, jobUrl: URL_TT, platform: "off_portal", now: NOW, ...over }) as const; // helper: masukan standar untuk penentu tombol kartu

const NOT_CONNECTED = { extension_handoff: false, extension_queued: false, handoff_reason: "worker_failed", handoff_skipped: "extension_not_connected" }; // detail log: worker gagal dan ekstensi tidak tersambung
const HANDED_OFF = { extension_handoff: true, extension_queued: true, handoff_reason: "worker_failed" }; // detail log: worker gagal lalu dialihkan ke ekstensi

// Tes: alasan peralihan dan sebab dilewatinya peralihan terbaca dari log worker.
test("handoff_skipped dan handoff_reason terbaca dari log worker", () => {
  const facts = agentLogFacts({ status: "incomplete", created_at: new Date(NOW).toISOString(), details: NOT_CONNECTED }); // fakta dari log
  assert.equal(facts.handoff_skipped, "extension_not_connected"); // sebab handoff dilewati
  assert.equal(facts.handoff_reason, "worker_failed"); // alasan handoff
  assert.equal(facts.extension_handoff, undefined); // extension_handoff tidak ikut terbaca karena false
});

// Tes: ekstensi tidak tersambung; label dan petunjuk menjelaskan dengan nada manual, bukan status buntu atau 'gagal' tanpa jalan keluar.
test("extension_not_connected: label dan hint menjelaskan, nada manual (bukan status buntu atau 'gagal' tanpa jalan keluar)", () => {
  for (const status of ["incomplete", "ready"]) {
    const view = describeLogOutcome(row(NOT_CONNECTED, status)); // tampilan hasil
    assert.equal(view?.label, AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL); // label sesuai konstanta
    assert.equal(view?.hint, AGENT_WORKER_FAILED_NOT_CONNECTED_HINT);
    assert.equal(view?.tone, "manual"); // nada manual
  }
  assert.match(AGENT_WORKER_FAILED_NOT_CONNECTED_HINT, /Lanjutkan di ekstensi/); // petunjuk menyebut Lanjutkan di ekstensi
  assert.match(AGENT_WORKER_FAILED_NOT_CONNECTED_HINT, /Sudah terkirim/); // petunjuk menyebut Sudah terkirim
});

// Tes: kartu menawarkan Lanjutkan di ekstensi, Sudah terkirim, Buka formulir, dan Tutup.
test("extension_not_connected: kartu menawarkan Lanjutkan di ekstensi, Sudah terkirim, Buka formulir, dan Tutup", () => {
  const r = row(NOT_CONNECTED);
  const got = cardActions(input(r)); // tombol yang ditawarkan
  for (const id of ["continue_extension", "confirm_sent", "open_form", "close"] as const) assert.ok(got.includes(id), `${id} hilang: ${JSON.stringify(got)}`); // keempat tombol harus ada
  assert.ok(got.indexOf("confirm_sent") < got.indexOf("close")); // Sudah terkirim muncul sebelum Tutup
  assert.equal(canFinishByHand(input(r)), true); // boleh diselesaikan manual
  // panelActions sendiri (blok beku UAT-009) tidak diubah: Sudah terkirim datang dari cardActions
  assert.ok(panelActions(input(r)).includes("continue_extension")); // aturan panel lama tidak berubah
});

// Tes: tugas masih berjalan atau persetujuan belum disetujui; tidak ada tindakan kirim.
test("extension_not_connected: tugas masih berjalan atau persetujuan belum disetujui -> tidak ada tindakan kirim", () => {
  const busy = row(NOT_CONNECTED, "incomplete", { status: "processing" }); // tugas masih diproses
  assert.equal(canFinishByHand(input(busy)), false); // tidak boleh diselesaikan manual
  assert.equal(canFinishByHand(input(row(NOT_CONNECTED), { approvalStatus: "pending" })), false); // persetujuan masih pending: tidak boleh
});

// Tes: dialihkan otomatis; label menenangkan dengan nada menunggu, dan alasan 'agen server tidak berhasil'.
test("dialihkan otomatis (tugas ekstensi diantrekan): label menenangkan, kalimat alasan 'agen server tidak berhasil'", () => {
  const view = describeLogOutcome(row(HANDED_OFF)); // tampilan hasil
  assert.equal(view?.label, AGENT_WORKER_FAILED_HANDOFF_LABEL); // label sesuai konstanta
  assert.equal(view?.tone, "waiting");
  assert.match(describeHandoffReason("worker_failed"), /agen server tidak berhasil/); // kalimat alasan peralihan
  assert.equal(describeHandoffReason("captcha"), "halaman menampilkan CAPTCHA"); // alasan CAPTCHA tetap kalimat lama
});

// Tes: log lama tanpa worker_failed tidak berubah (CAPTCHA, tidak diantre, dan partly_filled).
test("log lama tanpa worker_failed tidak berubah: CAPTCHA, Google Form, dan partly_filled tetap pada teksnya", () => {
  const captcha = describeLogOutcome(row({ reason: "captcha_blocked", extension_handoff: true, handoff_reason: "captcha" })); // log CAPTCHA yang dialihkan
  assert.match(captcha?.label ?? "", /CAPTCHA/);
  const notQueued = describeLogOutcome(row({ reason: "captcha_blocked", handoff_skipped: "not_queued" })); // log CAPTCHA yang tidak diantre
  assert.match(notQueued?.label ?? "", /CAPTCHA/);
  assert.notEqual(describeLogOutcome(row({}))?.label, AGENT_WORKER_FAILED_NOT_CONNECTED_LABEL); // log biasa tidak memakai label worker gagal
  assert.equal(canFinishByHand(input(row({ handoff_skipped: "not_queued" }))), false); // tidak diantre: tidak ada tombol selesai manual
});

// Tes: ambang 'ekstensi belum terlihat' di frontend 60 detik, sama dengan backend.
test("ambang 'ekstensi belum terlihat' frontend = 60 detik, sama dengan backend (services/extension-wait-reason.ts)", () => {
  assert.equal(NO_EXTENSION_SEEN_AFTER_MS, 60_000); // 60.000 ms
});

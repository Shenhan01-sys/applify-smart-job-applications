import { test } from "node:test";
import assert from "node:assert/strict";
import { CAPTCHA_NOT_QUEUED_HINT, describeAgentApply, describeLogOutcome, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import { placeApproval } from "../src/lib/approvalTabs.ts";
import { isExtensionHandoffRow } from "../src/lib/extensionConsent.ts";
import { ACTION_LABEL, panelActions } from "../src/lib/outcomeActions.ts";

/**
 * Petunjuk kartu tidak boleh menunjuk tombol yang tidak terlihat, dan setiap petunjuk harus punya tombol untuk dikerjakan.
 * - "Klik Lanjutkan di ekstensi" disembunyikan selama kartu menampilkan formulir pertanyaan (outcomeActions.ts, hasOwnForm).
 * - CAPTCHA tanpa tugas ekstensi (extension_handoff bukan true) menyuruh melamar lewat ekstensi atau kirim sendiri lalu
 *   tekan Sudah terkirim: kedua jalan itu harus ada tombolnya.
 */

const NOW = Date.parse("2026-11-29T04:30:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const URL_OK = "https://boards.greenhouse.io/binance/jobs/1";
const QUESTION = { key: "gaji", label: "Ekspektasi gaji", kind: "text" };
const FILE_Q = { key: "cv", label: "Unggah CV secara manual", kind: "file" };
const SECRET_Q = { key: "nik", label: "NIK", kind: "secret_skip" };

function row(details: Record<string, unknown>, extra: Partial<AgentApplyRow> = {}): AgentApplyRow {
  return { status: "completed", queue_job_id: "q1", job_type: "apply", ...agentLogFacts({ status: "incomplete", created_at: iso(NOW - 60_000), details }), ...extra };
}

const actionsFor = (r: AgentApplyRow, platform = "greenhouse", jobUrl: string | null = URL_OK) =>
  panelActions({ stage: "needs_action", approvalStatus: "approved", row: r, jobUrl, platform });

const CLICK_HINT = /Klik Lanjutkan di ekstensi/;
const ANSWER_FIRST = /Jawab pertanyaan di bawah, lalu lanjutkan di Ekstensi Browser/;

// ---- Item 6: petunjuk tidak menunjuk tombol yang tersembunyi -------------------------------------------

test("pengalihan umum tanpa pertanyaan: petunjuk menyuruh klik Lanjutkan di ekstensi, dan tombolnya ada", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true });
  const view = describeAgentApply(r, NOW);
  assert.match(view.hint, CLICK_HINT);
  assert.ok(actionsFor(r).includes("continue_extension"));
});

test("pengalihan umum dengan pertanyaan menunggu: petunjuk menyuruh menjawab dulu, dan tombol Lanjutkan memang tersembunyi", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true, questions: [QUESTION], questions_pending: 1 });
  const view = describeAgentApply(r, NOW);
  assert.match(view.hint, ANSWER_FIRST);
  assert.doesNotMatch(view.hint, CLICK_HINT);
  assert.ok(!actionsFor(r).includes("continue_extension"), "tombolnya tersembunyi oleh formulir pertanyaan");
});

test("unggah berkas (Google Form) dengan dan tanpa pertanyaan: dua keadaan, dua petunjuk yang cocok dengan tombolnya", () => {
  const plain = row({ reason: "file_upload_required" });
  assert.match(describeLogOutcome(plain)!.hint, CLICK_HINT);
  assert.ok(actionsFor(plain, "google_forms", "https://docs.google.com/forms/d/e/abc/viewform").includes("continue_extension"));

  const asking = row({ reason: "file_upload_required", questions: [QUESTION], questions_pending: 1 });
  const hint = describeLogOutcome(asking)!.hint;
  assert.match(hint, ANSWER_FIRST);
  assert.doesNotMatch(hint, CLICK_HINT);
  assert.match(hint, /unggah berkas/);
  assert.ok(!actionsFor(asking, "google_forms", "https://docs.google.com/forms/d/e/abc/viewform").includes("continue_extension"));
});

test("pertanyaan berkas dan kolom rahasia tidak dijawab di kartu: tidak mengubah petunjuk dan tombol Lanjutkan tetap ada", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true, questions: [FILE_Q, SECRET_Q], questions_pending: 2 });
  assert.match(describeAgentApply(r, NOW).hint, CLICK_HINT);
  assert.ok(actionsFor(r).includes("continue_extension"));
});

test("petunjuk 'Klik Lanjutkan' hanya muncul bila tombolnya muncul, di semua kombinasi pertanyaan dan alasan pengalihan", () => {
  for (const reason of ["file_upload_required", "no_fields_filled", "partly_filled", "external_redirect"]) {
    for (const questions of [[], [QUESTION], [FILE_Q], [QUESTION, FILE_Q]]) {
      const r = row({ reason, extension_handoff: true, questions, questions_pending: questions.length });
      const view = describeLogOutcome(r);
      if (!view || !CLICK_HINT.test(view.hint)) continue;
      assert.ok(actionsFor(r).includes("continue_extension"), `${reason} dengan ${questions.length} pertanyaan: petunjuk menunjuk tombol yang tidak ada`);
    }
  }
});

test("log yang sudah terkirim tidak lagi menghitung pertanyaan: petunjuk sukses dipakai apa adanya", () => {
  const sent = agentLogFacts({ status: "success", created_at: iso(NOW), details: { extension_handoff: true, questions: [QUESTION] } });
  const view = describeLogOutcome(sent)!;
  assert.equal(view.tone, "sent");
  assert.doesNotMatch(view.hint, ANSWER_FIRST);
});

// ---- Item 7: CAPTCHA tanpa tugas ekstensi -----------------------------------------------------------------

test("CAPTCHA dengan tugas ekstensi benar-benar diantre: label pengalihan dan petunjuk tab ekstensi", () => {
  const view = describeLogOutcome(row({ reason: "captcha_blocked", extension_handoff: true }))!;
  assert.equal(view.label, "Tertahan CAPTCHA, dialihkan ke Ekstensi");
  assert.match(view.hint, /tab lowongan yang dibuka ekstensi/);
});

test("CAPTCHA tanpa tugas ekstensi (extension_handoff bukan true): label netral, petunjuk punya dua jalan yang jelas", () => {
  for (const details of [{ reason: "captcha_blocked" }, { reason: "captcha_blocked", extension_handoff: false }]) {
    const view = describeLogOutcome(row(details))!;
    assert.equal(view.label, "Tertahan CAPTCHA / verifikasi manusia");
    assert.notEqual(view.label, "Tertahan CAPTCHA, dialihkan ke Ekstensi");
    assert.equal(view.hint, CAPTCHA_NOT_QUEUED_HINT);
    assert.match(view.hint, /Buka lowongan di browser kamu/);
    assert.match(view.hint, /Ekstensi Browser Applify/);
    assert.match(view.hint, /kirim sendiri/);
    assert.match(view.hint, /Sudah terkirim/);
    assert.doesNotMatch(view.hint, /tab lowongan yang dibuka ekstensi/);
  }
});

test("kartu CAPTCHA tanpa tugas ekstensi tidak buntu: Buka formulir, Lanjutkan di ekstensi, Sudah terkirim, dan Tutup", () => {
  const r = row({ reason: "captcha_blocked" });
  assert.equal(isExtensionHandoffRow(r), false);
  const actions = actionsFor(r);
  for (const id of ["open_form", "continue_extension", "confirm_sent", "close"] as const) assert.ok(actions.includes(id), `${id} ada: ${actions.join(",")}`);
  // Petunjuk menyebut "Sudah terkirim": labelnya harus sama persis dengan tombolnya.
  assert.match(CAPTCHA_NOT_QUEUED_HINT, new RegExp(ACTION_LABEL.confirm_sent));
});

test("CAPTCHA di situs yang tidak didukung ekstensi dan tanpa tautan: tetap ada Sudah terkirim dan Tutup", () => {
  const r = row({ reason: "captcha_blocked" });
  const noExt = actionsFor(r, "other", "https://karier.perusahaan.test/lowongan/1");
  assert.ok(!noExt.includes("continue_extension"));
  for (const id of ["open_form", "confirm_sent", "close"] as const) assert.ok(noExt.includes(id), `${id}: ${noExt.join(",")}`);
  const noUrl = actionsFor(r, "other", null);
  for (const id of ["confirm_sent", "close"] as const) assert.ok(noUrl.includes(id), `${id}: ${noUrl.join(",")}`);
});

test("CAPTCHA tidak menawarkan Sudah terkirim saat agen masih bekerja atau persetujuan belum disetujui", () => {
  const r = row({ reason: "captcha_blocked" });
  assert.ok(!panelActions({ stage: "needs_action", approvalStatus: "pending", row: r, jobUrl: URL_OK, platform: "greenhouse" }).includes("confirm_sent"));
  const active = row({ reason: "captcha_blocked" }, { status: "processing" });
  assert.ok(!actionsFor(active).includes("confirm_sent"));
});

test("alasan lain yang bukan pengalihan tetap tanpa Sudah terkirim di tahap Perlu tindakanmu (login)", () => {
  const r = row({ reason: "auth_required" });
  assert.ok(!actionsFor(r).includes("confirm_sent"));
});

test("kartu CAPTCHA tanpa tugas ekstensi ditempatkan di Perlu tindakanmu (tab Menunggu)", () => {
  const placed = placeApproval({ status: "approved", expires_at: iso(NOW + 3_600_000) }, { agentKnown: true, agent: row({ reason: "captcha_blocked" }), now: NOW });
  assert.equal(placed.tab, "pending");
  assert.equal(placed.stage, "needs_action");
});

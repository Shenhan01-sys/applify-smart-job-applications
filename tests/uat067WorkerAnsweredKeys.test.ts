import { test } from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import type { AgentApplyRow } from "../src/lib/agentApplyStatus.ts";
import { panelActions, questionsWithOwnForm } from "../src/lib/outcomeActions.ts";
import { canFinishByHand, cardActions } from "../src/lib/selfFillActions.ts";
import { partitionAnswered, questionsToAnswer } from "../src/lib/formQuestions.ts";

// STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts, tests/statusActions.test.ts, tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
// UAT-067: log worker dengan `answeredKeys` yang menutup semua pertanyaan terbuka. AgentQuestions (partitionAnswered) tidak lagi merender
// kolom jawaban dan kartu menampilkan "Isi sendiri di halaman lowongan", tetapi questionsWithOwnForm hanya memakai answeredKeys untuk log
// ekstensi, sehingga hasOwnForm tetap true dan "Lanjutkan di ekstensi" serta "Coba lagi" hilang.

const NOW = Date.parse("2026-12-05T10:00:00Z");
const URL_TT = "https://sdg.teamtailor.com/jobs/8819526-hse-officer";
const Q = (key: string, label: string) => ({ key, label, kind: "text", required: true });

function workerRow(questions: ReturnType<typeof Q>[], extra: Record<string, unknown> = {}): AgentApplyRow {
  return {
    status: "completed",
    queue_job_id: "q1",
    job_type: "apply",
    ...agentLogFacts({
      status: "ready",
      created_at: new Date(NOW - 60_000).toISOString(),
      details: { submit_clicked: false, reason: "partly_filled", questions, questions_pending: questions.length, ...extra },
    }),
  };
}
const base = (row: AgentApplyRow, answeredKeys?: ReadonlySet<string>) =>
  ({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_TT, platform: "off_portal", now: NOW, answeredKeys }) as const;

test("UAT-067: log worker, semua pertanyaan terbuka sudah terjawab (answeredKeys) -> questionsWithOwnForm kosong, sama dengan formulir pertanyaannya", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan"), Q("posisi", "Posisi")]);
  const all = new Set(["nama perusahaan", "posisi"]);
  assert.equal(row.channel, undefined, "ini log worker, bukan ekstensi");
  assert.equal(questionsWithOwnForm(row, all).length, 0);
  // AgentQuestions.tsx: tidak ada pertanyaan terbuka tersisa -> kartu "Isi sendiri di halaman lowongan"
  assert.equal(partitionAnswered(questionsToAnswer(row), all, new Set()).open.length, 0);
});

test("UAT-067: log worker semua terjawab -> 'Lanjutkan di ekstensi' dan 'Coba lagi' muncul (juga Tutup, Buka formulir)", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan")]);
  const got = panelActions(base(row, new Set(["nama perusahaan"])));
  assert.ok(got.includes("continue_extension"), `Lanjutkan di ekstensi hilang: ${JSON.stringify(got)}`);
  assert.ok(got.includes("rerun"), `Coba lagi hilang: ${JSON.stringify(got)}`);
  assert.ok(got.includes("close") && got.includes("open_form"), JSON.stringify(got));
});

test("UAT-067: 'Sudah terkirim' lewat selfFillActions (cardActions) tersedia untuk log worker yang tinggal 'isi sendiri'", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan")]);
  const input = base(row, new Set(["nama perusahaan"]));
  assert.equal(canFinishByHand(input), true);
  const got = cardActions(input);
  assert.ok(got.includes("confirm_sent"), JSON.stringify(got));
  assert.ok(got.indexOf("confirm_sent") < got.indexOf("close"), "Sudah terkirim sebelum Tutup");
});

test("UAT-067 negatif: sebagian pertanyaan masih terbuka -> kolom jawaban tampil, tidak ada Lanjutkan/Coba lagi (aturan lama)", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan"), Q("posisi", "Posisi")]);
  const input = base(row, new Set(["nama perusahaan"]));
  assert.equal(questionsWithOwnForm(row, input.answeredKeys).length, 1);
  const got = panelActions(input);
  assert.ok(!got.includes("continue_extension") && !got.includes("rerun"), JSON.stringify(got));
  assert.ok(got.includes("confirm_sent") && got.includes("close"), JSON.stringify(got));
  assert.equal(canFinishByHand(input), false);
});

test("UAT-067 negatif: answeredKeys kosong atau tidak ada -> semua pertanyaan tetap dihitung (jawaban belum tersimpan)", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan")]);
  assert.equal(questionsWithOwnForm(row, new Set()).length, 1);
  assert.equal(questionsWithOwnForm(row, null).length, 1);
  assert.equal(questionsWithOwnForm(row, undefined).length, 1);
  const got = panelActions(base(row));
  assert.ok(!got.includes("continue_extension") && !got.includes("rerun"), JSON.stringify(got));
  assert.equal(canFinishByHand(base(row)), false);
});

test("UAT-067: tidak ada pertanyaan sama sekali pada log worker -> aturan lama (Lanjutkan di ekstensi tersedia, tanpa answeredKeys)", () => {
  const row = workerRow([]);
  const got = panelActions(base(row));
  assert.ok(got.includes("continue_extension"), JSON.stringify(got));
});

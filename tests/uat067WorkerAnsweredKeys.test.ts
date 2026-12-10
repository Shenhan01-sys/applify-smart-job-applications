// Tes unit untuk src/lib/outcomeActions.ts (panelActions, questionsWithOwnForm), selfFillActions.ts (cardActions, canFinishByHand), dan formQuestions.ts (partitionAnswered).
// Jalankan: node --test pada file tes ini. Masalah yang dijaga: pada log worker, bila semua pertanyaan terbuka sudah terjawab (answeredKeys), tombol Lanjutkan di ekstensi dan Coba lagi harus muncul lagi.
// Konsep: answeredKeys = himpunan kunci pertanyaan yang jawabannya sudah tersimpan di bank jawaban pengguna.
// Padanan Laravel: unit test policy/gate yang menentukan tombol apa yang tampil di sebuah kartu berdasarkan status dan data terkait.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";
import type { AgentApplyRow } from "../src/lib/agentApplyStatus.ts"; // tipe baris agen
import { panelActions, questionsWithOwnForm } from "../src/lib/outcomeActions.ts"; // penentu tombol panel dan pertanyaan yang punya formulir sendiri
import { canFinishByHand, cardActions } from "../src/lib/selfFillActions.ts"; // penentu tombol tambahan dan 'boleh selesai manual'
import { partitionAnswered, questionsToAnswer } from "../src/lib/formQuestions.ts"; // pemisah pertanyaan terjawab dan terbuka

// STATUS UAT-067: DIPERBAIKI 2026-12-05 | unit+integrasi LOLOS (tests/uat067WorkerAnsweredKeys.test.ts, tests/statusActions.test.ts, tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
// UAT-067: log worker dengan `answeredKeys` yang menutup semua pertanyaan terbuka. AgentQuestions (partitionAnswered) tidak lagi merender
// kolom jawaban dan kartu menampilkan "Isi sendiri di halaman lowongan", tetapi questionsWithOwnForm hanya memakai answeredKeys untuk log
// ekstensi, sehingga hasOwnForm tetap true dan "Lanjutkan di ekstensi" serta "Coba lagi" hilang.

const NOW = Date.parse("2026-12-05T10:00:00Z"); // waktu tetap agar tes deterministik
const URL_TT = "https://sdg.teamtailor.com/jobs/8819526-hse-officer"; // URL lowongan contoh
const Q = (key: string, label: string) => ({ key, label, kind: "text", required: true }); // helper: pembuat pertanyaan teks wajib

function workerRow(questions: ReturnType<typeof Q>[], extra: Record<string, unknown> = {}): AgentApplyRow { // helper: baris agen dari log worker (tanpa kanal ekstensi) dengan sejumlah pertanyaan
  return {
    status: "completed",
    queue_job_id: "q1",
    job_type: "apply",
    ...agentLogFacts({ // fakta log status ready dengan pertanyaan
      status: "ready",
      created_at: new Date(NOW - 60_000).toISOString(),
      details: { submit_clicked: false, reason: "partly_filled", questions, questions_pending: questions.length, ...extra }, // details log: belum kirim, sebagian terisi, pertanyaan tertunda
    }),
  };
}
const base = (row: AgentApplyRow, answeredKeys?: ReadonlySet<string>) => // helper: masukan standar penentu tombol, dengan answeredKeys opsional
  ({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: URL_TT, platform: "off_portal", now: NOW, answeredKeys }) as const;

// Tes: semua pertanyaan terbuka sudah terjawab; questionsWithOwnForm kosong, sama dengan formulir pertanyaannya.
test("UAT-067: log worker, semua pertanyaan terbuka sudah terjawab (answeredKeys) -> questionsWithOwnForm kosong, sama dengan formulir pertanyaannya", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan"), Q("posisi", "Posisi")]); // baris worker dengan dua pertanyaan
  const all = new Set(["nama perusahaan", "posisi"]); // kedua kunci sudah dijawab
  assert.equal(row.channel, undefined, "ini log worker, bukan ekstensi"); // ini log worker, bukan ekstensi
  assert.equal(questionsWithOwnForm(row, all).length, 0); // tidak ada pertanyaan yang punya formulir sendiri
  // AgentQuestions.tsx: tidak ada pertanyaan terbuka tersisa -> kartu "Isi sendiri di halaman lowongan"
  assert.equal(partitionAnswered(questionsToAnswer(row), all, new Set()).open.length, 0); // komponen pertanyaan: tidak ada yang terbuka tersisa
});

// Tes: semua terjawab; Lanjutkan di ekstensi dan Coba lagi muncul (juga Tutup dan Buka formulir).
test("UAT-067: log worker semua terjawab -> 'Lanjutkan di ekstensi' dan 'Coba lagi' muncul (juga Tutup, Buka formulir)", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan")]); // satu pertanyaan
  const got = panelActions(base(row, new Set(["nama perusahaan"]))); // tombol panel dengan kunci terjawab
  assert.ok(got.includes("continue_extension"), `Lanjutkan di ekstensi hilang: ${JSON.stringify(got)}`); // Lanjutkan di ekstensi ada
  assert.ok(got.includes("rerun"), `Coba lagi hilang: ${JSON.stringify(got)}`); // Coba lagi ada
  assert.ok(got.includes("close") && got.includes("open_form"), JSON.stringify(got)); // Tutup dan Buka formulir ada
});

// Tes: Sudah terkirim lewat cardActions tersedia untuk log worker yang tinggal 'isi sendiri'.
test("UAT-067: 'Sudah terkirim' lewat selfFillActions (cardActions) tersedia untuk log worker yang tinggal 'isi sendiri'", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan")]);
  const input = base(row, new Set(["nama perusahaan"])); // masukan dengan kunci terjawab
  assert.equal(canFinishByHand(input), true); // boleh diselesaikan manual
  const got = cardActions(input);
  assert.ok(got.includes("confirm_sent"), JSON.stringify(got)); // Sudah terkirim ada
  assert.ok(got.indexOf("confirm_sent") < got.indexOf("close"), "Sudah terkirim sebelum Tutup"); // urutannya sebelum Tutup
});

// Tes negatif: bila sebagian pertanyaan masih terbuka, kolom jawaban tampil dan tidak ada Lanjutkan atau Coba lagi.
test("UAT-067 negatif: sebagian pertanyaan masih terbuka -> kolom jawaban tampil, tidak ada Lanjutkan/Coba lagi (aturan lama)", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan"), Q("posisi", "Posisi")]); // dua pertanyaan, satu terjawab
  const input = base(row, new Set(["nama perusahaan"]));
  assert.equal(questionsWithOwnForm(row, input.answeredKeys).length, 1); // masih satu pertanyaan dengan formulir
  const got = panelActions(input); // tombol panel
  assert.ok(!got.includes("continue_extension") && !got.includes("rerun"), JSON.stringify(got)); // Lanjutkan dan Coba lagi tidak ada
  assert.ok(got.includes("confirm_sent") && got.includes("close"), JSON.stringify(got)); // Sudah terkirim dan Tutup tetap ada
  assert.equal(canFinishByHand(input), false); // belum boleh diselesaikan manual
});

// Tes negatif: answeredKeys kosong atau tidak ada; semua pertanyaan tetap dihitung karena jawaban belum tersimpan.
test("UAT-067 negatif: answeredKeys kosong atau tidak ada -> semua pertanyaan tetap dihitung (jawaban belum tersimpan)", () => {
  const row = workerRow([Q("nama perusahaan", "Nama perusahaan")]);
  assert.equal(questionsWithOwnForm(row, new Set()).length, 1); // himpunan kosong: satu pertanyaan dihitung
  assert.equal(questionsWithOwnForm(row, null).length, 1); // null: tetap dihitung
  assert.equal(questionsWithOwnForm(row, undefined).length, 1); // undefined: tetap dihitung
  const got = panelActions(base(row)); // tombol tanpa answeredKeys
  assert.ok(!got.includes("continue_extension") && !got.includes("rerun"), JSON.stringify(got)); // Lanjutkan dan Coba lagi tidak ada
  assert.equal(canFinishByHand(base(row)), false); // belum boleh diselesaikan manual
});

// Tes: tidak ada pertanyaan sama sekali pada log worker; aturan lama berlaku (Lanjutkan di ekstensi tersedia).
test("UAT-067: tidak ada pertanyaan sama sekali pada log worker -> aturan lama (Lanjutkan di ekstensi tersedia, tanpa answeredKeys)", () => {
  const row = workerRow([]); // baris tanpa pertanyaan
  const got = panelActions(base(row)); // tombol panel
  assert.ok(got.includes("continue_extension"), JSON.stringify(got)); // Lanjutkan di ekstensi ada
});

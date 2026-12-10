// TES kartu "jalan agen" di halaman Persetujuan: judul, isi, nada, dan tombol Lanjutkan untuk satu run agen ekstensi.
// Menguji: src/lib/agentRunCard.ts (agentRunCardView, shouldPollAgentRun, tokenText, TAKEOVER_INSTRUCTION). Jenis: unit murni.
// Cara jalan: `node --test tests/agentRunCardReq048.test.ts`. Tanpa mock: fungsi hanya mengubah satu baris data menjadi teks tampilan.
// Padanan Laravel: tes presenter/ViewModel: input satu model, output teks dan boolean untuk Blade.
// Konsep: run agen punya status (running, awaiting_user, finished), jenis permintaan (takeover = pengguna mengetik sendiri, input = jawaban teks).
import test from "node:test"; // `test` (bentuk default export) mendaftarkan satu kasus uji node:test
import assert from "node:assert/strict"; // assert strict
import { TAKEOVER_INSTRUCTION, agentRunCardView, shouldPollAgentRun, tokenText, type AgentRunRow } from "../src/lib/agentRunCard.ts"; // fungsi tampilan, konstanta instruksi, dan tipe baris run

// REQ-048 kartu jalan agen di /approvals: bentuk baris sama dengan kolom migrasi DRAFT extension_agent_runs.
// Baris dasar: run yang sedang berjalan, belum meminta apa pun; tes menimpa field yang perlu.
const base: AgentRunRow = {
  id: "run-1",
  status: "running",
  outcome: null,
  reason: null,
  summary: null,
  ask_kind: null,
  ask_message: null,
  user_replied_at: null,
  input_tokens: 4000, // token masukan terpakai
  output_tokens: 160, // token keluaran terpakai
  token_budget: 200_000, // anggaran token per run: 200 ribu
};

// Yang dijamin: saat portal minta password, agen menyuruh pengguna mengetik sendiri di tab lalu menekan Lanjutkan.
// Bug yang dicegah: agen mengetik atau menyimpan password pengguna.
test("REQ-048 kartu: takeover password menyuruh mengetik sendiri di tab lalu Lanjutkan", () => {
  const v = agentRunCardView({ ...base, status: "awaiting_user", ask_kind: "takeover", ask_message: "Isi Password dan Confirm Password di tab Dealls." })!; // run menunggu pengguna, jenis takeover; tanda ! di akhir = meyakinkan TypeScript bahwa hasil bukan null
  assert.equal(v.title, "Agen menunggu kamu di tab lowongan"); // judul kartu
  assert.equal(v.body, TAKEOVER_INSTRUCTION); // isi kartu = instruksi takeover baku
  assert.match(v.body, /tidak pernah mengetik atau menyimpan password/); // instruksi menegaskan agen tidak pernah mengetik atau menyimpan password
  assert.equal(v.canContinue, true); // tombol Lanjutkan aktif
  assert.equal(v.needsInput, false); // tidak butuh kotak jawaban
  const after = agentRunCardView({ ...base, status: "awaiting_user", ask_kind: "takeover", user_replied_at: "2026-12-03T12:05:00Z" })!; // pengguna sudah membalas (user_replied_at terisi)
  assert.equal(after.canContinue, false, "tidak bisa menekan dua kali"); // tombol Lanjutkan tidak aktif lagi, supaya tidak ditekan dua kali
});

// Yang dijamin: fakta pribadi meminta jawaban pengguna; jawaban kosong tidak bisa dikirim (dicek di komponen, bukan di sini).
test("REQ-048 kartu: fakta pribadi meminta jawaban; kosong tidak bisa dikirim (dicek di komponen)", () => {
  const v = agentRunCardView({ ...base, status: "awaiting_user", ask_kind: "input", ask_message: "Berapa ekspektasi gaji?" })!; // run meminta input: pertanyaan gaji
  assert.equal(v.needsInput, true); // kartu menampilkan kotak jawaban
  assert.equal(v.agentMessage, "Berapa ekspektasi gaji?"); // pesan agen diteruskan apa adanya
});

// Yang dijamin: run yang berhenti karena anggaran token atau penjaga dijelaskan, bukan dibiarkan buntu.
test("REQ-048 kartu: berhenti karena token 200k atau penjaga dijelaskan, bukan buntu", () => {
  const t = agentRunCardView({ ...base, status: "finished", outcome: "handoff", reason: "token_budget", summary: "Anggaran token habis (199500 dari 200000)." })!; // run selesai dengan handoff karena anggaran token habis
  assert.equal(t.tone, "warning"); // nada warning (kuning)
  assert.match(t.body, /200\.000 token/); // isi menyebut batas 200.000 token
  assert.match(t.body, /Lengkapi sisanya sendiri/); // isi meminta pengguna melengkapi sisanya sendiri
  for (const reason of ["stalled", "no_effect", "errors", "off_site", "user_timeout", "budget", "queue_time_limit", "cancelled", "driver_limit"]) { // sembilan alasan berhenti lain
    assert.ok(agentRunCardView({ ...base, status: "finished", outcome: "handoff", reason })!.body.length > 60, reason); // setiap alasan menghasilkan penjelasan cukup panjang (lebih dari 60 karakter)
  }
  const ok = agentRunCardView({ ...base, status: "finished", outcome: "success", summary: "Formulir lengkap." })!; // run sukses
  assert.match(ok.body, /menunggu persetujuanmu/); // isi menyebut menunggu persetujuan pengguna
});

// Yang dijamin: pemakaian token per run tampil dan polling hanya berjalan selama run aktif.
test("REQ-048 kartu: token per jalan tampil; polling hanya selama jalan aktif", () => {
  assert.equal(tokenText(base), "Token terpakai 4.160 dari 200.000"); // 4000 + 160 = 4.160 dari 200.000 (format Indonesia)
  assert.equal(shouldPollAgentRun(base), true); // run berjalan: polling aktif
  assert.equal(shouldPollAgentRun({ ...base, status: "finished" }), false); // run selesai: polling berhenti
  assert.equal(agentRunCardView(null), null); // tanpa baris: tidak ada kartu
});

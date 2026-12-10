// Tes unit + integrasi ringan dengan fixture log nyata untuk src/lib/uploadRestriction.ts, agentEvidence.ts, agentApplyRows.ts, formQuestions.ts, dan approvalTabs.ts.
// Jalankan: node --test pada file tes ini. Masalah yang dijaga: petunjuk unggahan seperti '10MB size limit' dibaca ekstensi lama sebagai label kolom lalu muncul sebagai pertanyaan wajib palsu di kartu.
// Perbaikannya: petunjuk itu dibuang saat log dibaca, tanpa mengubah pertanyaan asli yang kebetulan menyebut MB. Tes paritas memastikan salinan frontend sama dengan backend.
// Padanan Laravel: feature test dengan fixture dari dump data nyata, plus test paritas dua file di repo berbeda.
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembaca fakta log agen (tempat petunjuk unggahan disaring)
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts"; // menyusun baris agen yang dipakai layar
import { mayRerunWithoutAnswers, parseQuestions, questionsToAnswer, validateAnswers } from "../src/lib/formQuestions.ts"; // pembaca, penyaring, dan validator pertanyaan formulir
import { isUploadRestrictionText } from "../src/lib/uploadRestriction.ts"; // pendeteksi teks petunjuk unggahan
import { placeApproval } from "../src/lib/approvalTabs.ts"; // penentu tab dan tahap kartu

// STATUS UAT-027: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat027UploadHelperQuestion.test.ts) | E2E BELUM
//
// UAT-027 (persetujuan Grab, SmartRecruiters, 3 Des 2026): kartu lama memuat pertanyaan wajib palsu "10MB size limit" (petunjuk unggahan
// yang dibaca ekstensi lama sebagai label kolom). "Simpan jawaban dan jalankan ekstensi lagi" menolak ("Isi jawaban ini", "Lengkapi semua
// jawaban wajib"), jadi satu-satunya jalan adalah mengarang jawaban atau menutup kartu. Perencana backend sudah berhenti menanyakannya
// (UAT-034), tetapi layar membaca log lama langsung, jadi petunjuk itu dibuang saat dibaca, seperti UAT-058 membuang persetujuan data.
// Fixture: dua baris log asli (SELECT baca saja) tests/fixtures/uat027-grab-10mb-log.json.

const fx = JSON.parse(readFileSync(new URL("./fixtures/uat027-grab-10mb-log.json", import.meta.url), "utf8")); // baca fixture dua log nyata
const realLog = (i = 0) => ({ status: fx.logs[i].status, created_at: fx.logs[i].created_at, details: fx.logs[i].details }); // helper: bentuk log dari baris fixture ke-i
const facts = (details: unknown, status = "incomplete") => agentLogFacts({ status, created_at: "2026-12-03T04:44:22Z", details }); // helper: fakta log dari detail dengan status bawaan incomplete

// Tes paritas: ekspresi reguler dan fungsi di frontend harus persis sama dengan backend (satu aturan, dua salinan).
test("uploadRestriction.ts: aturan identik dengan backend (ekspresi reguler dan fungsi, teks sama persis)", (t) => {
  const original = new URL("../../backend/services/extension-file-targets.ts", import.meta.url); // lokasi berkas di backend
  if (!existsSync(original)) return t.skip("repositori backend tidak ada di samping frontend"); // bila repo backend tidak ada, tes dilewati (skip)
  const back = readFileSync(original, "utf8");
  const front = readFileSync(new URL("../src/lib/uploadRestriction.ts", import.meta.url), "utf8"); // salinan frontend sebagai teks
  const regexOf = (src: string) => src.match(/const UPLOAD_RESTRICTION_RE =\s*\n?\s*(\/.*\/i)/)?.[1]; // helper: ambil teks regex UPLOAD_RESTRICTION_RE dari source
  assert.ok(regexOf(back), "ekspresi di backend terbaca");
  assert.equal(regexOf(front)?.replace(/;$/, ""), regexOf(back)); // regex frontend sama persis dengan backend
  assert.match(back, /UPLOAD_RESTRICTION_RE\.test\(String\(raw \?\? ''\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)\)/); // backend memanggil regex pada teks yang dirapikan spasinya
  assert.match(front, /UPLOAD_RESTRICTION_RE\.test\(String\(raw \?\? ""\)\.replace\(\/\\s\+\/g, " "\)\.trim\(\)\)/); // frontend juga, hanya beda gaya kutip
});

// Tes: lib ini harus murni tanpa import (dibaca modul lain yang dijaga tetap murni).
test("uploadRestriction.ts: lib murni tanpa impor (dibaca agentEvidence.ts, yang dijaga tetap murni)", () => {
  const src = readFileSync(new URL("../src/lib/uploadRestriction.ts", import.meta.url), "utf8"); // baca source sebagai teks
  assert.deepEqual([...src.matchAll(/^\s*import\s.*$/gm)], []); // tidak boleh ada baris import
});

// Tes unit: petunjuk unggahan dikenali; pertanyaan asli (termasuk yang menyebut MB) tidak.
test("isUploadRestrictionText: petunjuk unggahan dikenali, pertanyaan asli tidak", () => {
  for (const hint of ["10MB size limit", "Max 5MB", "Maks. 2 MB", "(max. 5MB)", "File size limit: 10MB", "Accepted file types: pdf, doc", "  10MB   size limit "]) { // daftar petunjuk yang harus dikenali
    assert.equal(isUploadRestrictionText(hint), true, hint); // tiap petunjuk: true
  }
  for (const real of ["Resume", "City", "Phone number", "How many MB of RAM do you need", "Kolom wajib tanpa label 1", "Location", "", "Expected salary (IDR)"]) { // daftar pertanyaan asli yang tidak boleh dikenali
    assert.equal(isUploadRestrictionText(real), false, real);
  }
  assert.equal(isUploadRestrictionText(undefined as unknown as string), false); // masukan bukan teks: false
});

// Tes data nyata: '10MB size limit' tidak lagi menjadi pertanyaan; kolom tanpa label tetap sebagai catatan.
test("UAT-027 data nyata: '10MB size limit' tidak lagi jadi pertanyaan, kolom tanpa label tinggal sebagai catatan", () => {
  for (const i of [0, 1]) {
    const f = facts(fx.logs[i].details); // fakta log dari fixture
    assert.deepEqual( // tersisa satu pertanyaan: kolom tanpa label
      f.questions?.map((q) => q.label),
      ["Kolom wajib tanpa label 1"],
      `log ${fx.logs[i].source.log_id_prefix}`,
    );
    assert.equal(f.questions?.[0].reason, "no_label", "label cadangan perencana dibaca sebagai kolom tanpa label walau reason lama free_text"); // alasan cadangan dibaca sebagai no_label
    assert.equal(f.questions_pending, 1, "jumlah tertunda dikurangi petunjuk yang dibuang"); // jumlah tertunda dikurangi petunjuk yang dibuang
    assert.deepEqual(f.remaining_required, ["Kolom wajib tanpa label 1"], "petunjuk unggahan bukan kolom wajib yang belum terisi"); // petunjuk bukan kolom wajib yang belum terisi
  }
});

// Tes: kartu lama bisa disimpan dan dijalankan ulang tanpa mengarang jawaban (dulu tertahan 'Isi jawaban ini').
test("UAT-027: kartu lama bisa disimpan dan dijalankan ulang tanpa mengarang jawaban (sebelumnya 'Isi jawaban ini')", () => {
  const f = facts(fx.logs[0].details); // fakta log fixture pertama
  const open = questionsToAnswer(f); // pertanyaan yang harus dijawab
  assert.equal(open.length, 1);
  assert.equal(mayRerunWithoutAnswers(open), true); // boleh jalankan ulang tanpa jawaban
  assert.deepEqual(validateAnswers(open, {}), { ok: true, errors: {} }); // validasi lolos

  // Sebelum perbaikan: parseQuestions apa adanya mewajibkan jawaban untuk kedua butir (fixture asli, tanpa penyaring).
  const raw = fx.logs[0].details.questions.map((q: any) => ({ key: q.key, label: q.label, kind: "text" as const, required: true })); // simulasi perilaku lama: semua butir wajib tanpa penyaring
  const before = validateAnswers(raw, {}); // validasi perilaku lama
  assert.equal(before.ok, false);
  assert.equal(before.errors["10mb size limit"], "Isi jawaban ini."); // perilaku lama gagal dengan pesan 'Isi jawaban ini.'
});

// Tes: lewat baris agen yang dipakai layar petunjuk itu juga tidak ada.
test("UAT-027: lewat baris agen yang dipakai layar (buildAgentApplyRows) petunjuk itu tidak ada", () => {
  const approvalId = fx.logs[0].details.approval_request_id;
  const queue = [{ id: "q1", job_type: "extension_apply", status: "completed", created_at: "2026-12-03T04:40:00Z", payload: { approval_request_id: approvalId } }]; // antrean contoh dengan id persetujuan
  const row = buildAgentApplyRows(queue, [], [realLog(0)])[approvalId]; // bangun baris agen untuk persetujuan itu
  assert.ok(row);
  assert.deepEqual(row.questions?.map((q) => q.label), ["Kolom wajib tanpa label 1"]); // pertanyaan di baris: hanya kolom tanpa label
  assert.equal(row.questions_pending, 1);
  assert.deepEqual(row.remaining_required, ["Kolom wajib tanpa label 1"]);
});

// Tes: kartu lama yang masih berlaku tetap di tab Menunggu dengan jalan keluar, tidak buntu.
test("UAT-027: kartu lama yang masih berlaku tetap di Menunggu dengan jalan keluar (butuh tindakan), tidak buntu", () => {
  const approvalId = fx.logs[0].details.approval_request_id;
  const queue = [{ id: "q1", job_type: "extension_apply", status: "completed", created_at: "2026-12-03T04:40:00Z", payload: { approval_request_id: approvalId } }];
  const row = buildAgentApplyRows(queue, [], [realLog(0)])[approvalId];
  const now = Date.parse("2026-12-03T05:00:00Z"); // waktu tetap untuk tes
  const placed = placeApproval({ status: "approved", expires_at: "2026-12-04T04:00:00Z" }, { agent: row, agentKnown: true, now }); // tempatkan persetujuan yang sudah disetujui
  assert.equal(placed.tab, "pending"); // tab Menunggu
  assert.equal(placed.stage, "needs_action"); // tahap perlu tindakan
});

// Tes: pertanyaan asli yang kebetulan menyebut MB tetap ditanyakan dan wajib; hanya petunjuk unggahan yang dibuang.
test("UAT-027: pertanyaan asli yang kebetulan menyebut MB tetap ditanyakan dan wajib", () => {
  const f = facts({ // log ekstensi dengan dua pertanyaan: satu asli, satu petunjuk
    channel: "extension",
    reason: "partly_filled",
    questions: [
      { key: "how many mb of ram do you need", kind: "text", label: "How many MB of RAM do you need", required: true },
      { key: "10mb size limit", kind: "text", label: "10MB size limit", required: true },
    ],
    questions_pending: 2,
    remaining_required: ["How many MB of RAM do you need", "10MB size limit", "Location"],
  });
  assert.deepEqual(f.questions?.map((q) => q.label), ["How many MB of RAM do you need"]); // hanya pertanyaan asli yang tersisa
  assert.equal(f.questions?.[0].reason, undefined);
  assert.equal(f.questions_pending, 1); // jumlah tertunda tinggal 1
  assert.deepEqual(f.remaining_required, ["How many MB of RAM do you need", "Location"]); // daftar wajib: petunjuk dibuang, 'Location' tetap
  assert.equal(validateAnswers(questionsToAnswer(f), {}).ok, false, "pertanyaan asli tetap wajib dijawab"); // pertanyaan asli tetap wajib dijawab
});

// Tes: log worker (bukan ekstensi) dan jumlah tertunda kosong diperlakukan sama; hitungan tidak pernah negatif.
test("UAT-027: log worker (bukan ekstensi) dan jumlah tertunda yang kosong diperlakukan sama; hitungan tidak pernah negatif", () => {
  const worker = facts({ reason: "required_questions", questions: [{ key: "10mb size limit", kind: "text", label: "10MB size limit", required: true }], questions_pending: 1 }); // log worker dengan petunjuk
  assert.deepEqual(worker.questions, []); // petunjuk dibuang
  assert.equal(worker.questions_pending, 0);

  const noPending = facts({ channel: "extension", questions: [{ key: "10mb size limit", kind: "text", label: "10MB size limit" }] }); // tanpa jumlah tertunda di log
  assert.deepEqual(noPending.questions, []);
  assert.equal("questions_pending" in noPending, false, "tanpa jumlah tertunda di log, tidak dikarang"); // jumlah tertunda tidak dikarang

  const lowCount = facts({ channel: "extension", questions: [{ key: "10mb size limit", kind: "text", label: "10MB size limit" }], questions_pending: 0 });
  assert.equal(lowCount.questions_pending, 0); // tertunda 0 tetap 0
});

// Tes: label cadangan 'Kolom wajib tanpa label N' dengan reason free_text dikenali; label lain atau tanpa reason tidak.
test("UAT-027: label cadangan 'Kolom wajib tanpa label N' dengan reason free_text dikenali; tanpa reason atau label lain tidak (keputusan UAT-058)", () => {
  const parsed = parseQuestions([ // empat pertanyaan contoh
    { key: "kolom wajib tanpa label 1", kind: "text", label: "Kolom wajib tanpa label 1", reason: "free_text", required: true },
    { key: "kolom wajib tanpa label 2", kind: "text", label: "Kolom wajib tanpa label 2", required: true },
    { key: "kolom wajib tanpa label", kind: "text", label: "Kolom wajib tanpa label", required: true },
    { key: "why", kind: "text", label: "Why do you want this job?", reason: "free_text", required: true },
  ]);
  assert.deepEqual(parsed.map((q) => q.reason), ["no_label", undefined, undefined, undefined]); // hanya yang pertama menjadi no_label
});

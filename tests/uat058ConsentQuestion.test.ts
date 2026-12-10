// Tes unit + integrasi ringan dengan fixture log nyata (JSON) untuk src/lib/consentAutoCheck.ts, agentEvidence.ts, agentApplyRows.ts, dan formQuestions.ts.
// Jalankan: node --test pada file tes ini. Konsep: kotak persetujuan pemrosesan data pribadi dicentang otomatis oleh agen, jadi tidak boleh lagi ditanyakan ke pengguna; persetujuan lain (pemasaran dll) tetap wajib.
// Fixture: log asli dari satu portal SmartRecruiters (hanya dibaca), disimpan di folder tests/fixtures supaya tes memakai bentuk data produksi.
// Padanan Laravel: feature test dengan seeder dari dump data nyata, plus test paritas file antar repo.
import { existsSync, readFileSync } from "node:fs";
import test from "node:test"; // existsSync: cek apakah repo backend ada di samping frontend
import assert from "node:assert/strict"; // node:test default export
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // mengubah log mentah menjadi fakta yang dipakai layar
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts"; // menyusun baris status agen dari antrean dan log
import { questionsToAnswer, validateAnswers } from "../src/lib/formQuestions.ts"; // pertanyaan yang harus dijawab dan validasi jawabannya
import {
  dataProcessingConsentVerdict, // putusan apakah satu persetujuan boleh dicentang otomatis
  isAutoCheckedConsentQuestion, // apakah satu pertanyaan termasuk persetujuan otomatis
} from "../src/lib/consentAutoCheck.ts";

// STATUS UAT-058: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat058ConsentQuestion.test.ts) | E2E BELUM
//
// UAT-058 (uji E2E 4 Des 2026, SmartRecruiters Cermati): kartu /approvals dari percobaan lama (sebelum REQ-065) menanyakan persetujuan
// pemrosesan data dan menolak "Simpan jawaban dan jalankan ekstensi lagi" ("Lengkapi semua jawaban dulu"). Pertanyaannya dibaca langsung
// dari application_logs.details.questions oleh layar (RLS pengguna), tanpa melewati backend, jadi kartu menyembunyikannya di sisi layar
// dengan aturan REQ-065 yang sama (consentAutoCheck.ts, salinan byte demi byte dari backend/services/consent-auto-check.ts).
// Fixture: baris log asli (SELECT baca saja) tests/fixtures/uat058-smartrecruiters-cermati-log.json.

const fx = JSON.parse( // baca fixture log lalu ubah menjadi objek
  readFileSync(
    new URL("./fixtures/uat058-smartrecruiters-cermati-log.json", import.meta.url), // lokasi file fixture
    "utf8",
  ),
);
const details = fx.log.details; // detail log dari fixture
const CONSENT_KEY: string = details.questions[2].key; // kunci pertanyaan persetujuan (urutan ketiga)
const APPROVAL_ID = "fe7a8dd2-a88a-4f48-aa7d-f4fb1af2ef34"; // id persetujuan contoh
const logRow = (d: unknown, status = "incomplete") => ({ // pembuat baris log dengan status bawaan incomplete
  status,
  created_at: fx.source.created_at,
  details: d,
});
const facts = (d: unknown) => agentLogFacts(logRow(d)); // fakta log dari detail

// Tes paritas: salinan frontend harus identik byte demi byte dengan sumber di backend (satu aturan, dua tempat).
test("consentAutoCheck.ts identik dengan backend/services/consent-auto-check.ts (satu aturan, salinan byte demi byte)", (t) => {
  const original = new URL("../../backend/services/consent-auto-check.ts", import.meta.url); // lokasi berkas backend
  if (!existsSync(original)) return t.skip("repositori backend tidak ada di samping frontend"); // bila repo backend tidak ada, tes dilewati (skip), bukan gagal
  assert.equal(
    readFileSync(new URL("../src/lib/consentAutoCheck.ts", import.meta.url), "utf8"), // isi salinan frontend
    readFileSync(original, "utf8"),
  );
});

// Tes: lib persetujuan harus murni tanpa import (dibaca oleh modul lain yang dijaga tetap murni).
test("consentAutoCheck.ts lib murni tanpa impor (dibaca agentEvidence.ts, yang dijaga tetap murni)", () => {
  const src = readFileSync(new URL("../src/lib/consentAutoCheck.ts", import.meta.url), "utf8"); // baca source sebagai teks
  assert.deepEqual([...src.matchAll(/^\s*import\s.*$/gm)], []); // tidak boleh ada baris import
});

// Tes data nyata: persetujuan pemrosesan data hilang dari pertanyaan, kolom tanpa label tetap ditanyakan.
test("UAT-058 data nyata: persetujuan pemrosesan data hilang dari pertanyaan, kolom tanpa label tetap", () => {
  const f = facts(details); // fakta log dari fixture
  assert.deepEqual( // label pertanyaan yang tersisa: dua kolom tanpa label
    f.questions?.map((q) => q.label),
    ["Kolom wajib tanpa label 1", "Kolom wajib tanpa label 2"],
  );
  assert.deepEqual( // kunci pertanyaan yang harus dijawab pengguna
    questionsToAnswer(f).map((q) => q.key),
    ["kolom wajib tanpa label 1", "kolom wajib tanpa label 2"],
  );
  assert.equal( // jumlah tertunda dikurangi persetujuan yang dicentang otomatis
    f.questions_pending,
    2,
    "jumlah tertunda dikurangi persetujuan yang dicentang otomatis",
  );
});

// Tes: kartu yang hanya menanyakan persetujuan data tidak lagi menahan tombol simpan dan jalankan ulang.
test("UAT-058: kartu yang hanya menanyakan persetujuan data tidak lagi menahan simpan dan jalankan ulang", () => {
  const onlyConsent = { ...details, questions: [details.questions[2]], questions_pending: 1 }; // log hanya berisi pertanyaan persetujuan
  const f = facts(onlyConsent); // fakta log
  assert.deepEqual(questionsToAnswer(f), [], "tidak ada pertanyaan yang harus dijawab"); // tidak ada pertanyaan yang perlu dijawab
  assert.equal(f.questions_pending, 0); // jumlah tertunda 0
  assert.deepEqual(validateAnswers(questionsToAnswer(f), {}), { ok: true, errors: {} }); // validasi tanpa jawaban lolos

  // Sebelum perbaikan pertanyaan itu wajib: tanpa jawaban kartu menolak ("Lengkapi semua jawaban dulu").
  const before = [ // simulasi perilaku lama: pertanyaan persetujuan wajib
    { key: CONSENT_KEY, label: details.questions[2].label, kind: "check" as const, required: true },
  ];
  assert.equal(validateAnswers(before, {}).ok, false); // perilaku lama: validasi gagal tanpa jawaban
});

// Tes: lewat baris agen yang dipakai layar, pertanyaan persetujuan tidak muncul.
test("UAT-058: lewat baris agen yang dipakai layar (buildAgentApplyRows), pertanyaan persetujuan tidak ada di baris itu", () => {
  const queue = [ // antrean contoh: satu pekerjaan ekstensi selesai
    {
      id: "ce9814ea",
      job_type: "extension_apply",
      status: "completed",
      created_at: "2026-12-03T17:26:00Z",
      payload: { approval_request_id: APPROVAL_ID },
    },
  ];
  const extensionLogs = [ // log ekstensi untuk persetujuan yang sama
    { ...logRow({ ...details, approval_request_id: APPROVAL_ID }), id: "b7b9a46d" },
  ];
  const row = buildAgentApplyRows(queue, [], extensionLogs)[APPROVAL_ID]; // bangun baris agen untuk kartu persetujuan itu
  assert.ok(row, "baris agen ada"); // barisnya harus ada
  assert.equal(row.channel, "extension"); // kanal ekstensi
  assert.equal(row.questions?.length, 2); // tersisa dua pertanyaan
  assert.equal(
    row.questions?.some((q) => q.key === CONSENT_KEY),
    false,
  );
  assert.equal(row.questions_pending, 2); // jumlah tertunda 2
});

// Tes: persetujuan lain (pemasaran, data sensitif, pihak ketiga, kebenaran, syarat, masa depan) tetap ditanyakan dan wajib.
test("UAT-058: persetujuan yang dikecualikan (pemasaran, data sensitif, pihak ketiga, kebenaran, syarat, masa depan) tetap ditanyakan dan wajib", () => {
  assert.equal(fx.negatives.length, 6); // fixture memuat 6 kasus negatif
  for (const n of fx.negatives) { // tiap kasus negatif
    const q = n.question;
    assert.equal(isAutoCheckedConsentQuestion(q), false, n.name); // tidak boleh dicentang otomatis
    assert.deepEqual( // putusan menyebut alasannya
      dataProcessingConsentVerdict(q.label),
      { autoCheck: false, reason: n.expect },
      n.name,
    );
    const f = facts({ // fakta log untuk satu pertanyaan negatif
      channel: "extension",
      reason: "partly_filled",
      questions: [q],
      questions_pending: 1,
    });
    const open = questionsToAnswer(f); // pertanyaan yang masih terbuka
    assert.deepEqual( // harus tetap berisi pertanyaan itu
      open.map((x) => x.key),
      [q.key],
      n.name,
    );
    assert.equal(f.questions_pending, 1, n.name); // jumlah tertunda tetap 1
    assert.equal( // tanpa jawaban, validasi menolak
      validateAnswers(open, {}).ok,
      false,
      `${n.name}: tanpa jawaban kartu tetap menolak`,
    );
  }
});

// Tes: hanya log yang mencatat alasan persetujuan dan wajib yang disembunyikan; log worker dan kolom opsional tetap tampil.
test("UAT-058: hanya log yang mencatat alasan consent dan wajib yang disembunyikan (log worker dan kolom opsional tetap)", () => {
  const q = details.questions[2]; // pertanyaan persetujuan dari fixture
  const keep = (over: Record<string, unknown>) => // helper: apakah pertanyaan tetap tampil setelah diubah
    facts({ channel: "extension", questions: [{ ...q, ...over }] }).questions?.length === 1;
  assert.equal(keep({}), false, "kontrol: bentuk aslinya disembunyikan"); // kontrol: bentuk asli disembunyikan
  assert.equal(keep({ reason: undefined }), true, "log worker tanpa alasan"); // log worker tanpa alasan: tetap tampil
  assert.equal(keep({ reason: "marketing_optin" }), true); // alasan pemasaran: tetap tampil
  assert.equal( // opsional (tidak wajib): tetap tampil
    keep({ required: false }),
    true,
    "opsional tidak menahan kartu, tetap tampil bila dicatat",
  );
  assert.equal(keep({ kind: "text" }), true, "kolom teks bukan kotak persetujuan"); // kolom teks bukan kotak persetujuan: tetap tampil
  assert.equal(keep({ label: "Saya setuju" }), true, "label umum tanpa teks privasi"); // label umum tanpa teks privasi: tetap tampil
  assert.equal( // teks bantu pemasaran menggugurkan penyembunyian
    keep({ context: "Saya juga ingin menerima newsletter dan promo" }),
    true,
    "teks bantu pemasaran menggugurkan",
  );
});

// Tes: radio satu pilihan dan pilihan ya/tidak dinilai seperti perencana; pilihan lain tetap ditanyakan.
test("UAT-058: radio satu pilihan dan pilihan ya/tidak dinilai seperti perencana", () => {
  const text = "I consent to the processing of my personal data for recruitment purposes"; // kalimat persetujuan pemrosesan data
  const parse = (over: Record<string, unknown>) => // helper: pertanyaan yang tersisa setelah penyaringan
    facts({
      channel: "extension",
      questions: [{ key: "k", label: text, reason: "consent", required: true, ...over }],
    }).questions ?? [];
  assert.equal(parse({ kind: "radio", options: ["I agree"] }).length, 0); // radio satu opsi 'I agree': dianggap persetujuan, hilang
  assert.equal(parse({ kind: "radio", options: ["Yes", "No"] }).length, 0); // radio Yes/No: hilang
  assert.equal(parse({ kind: "select", options: ["Ya", "Tidak"] }).length, 0); // dropdown Ya/Tidak: hilang
  assert.equal( // dropdown satu pilihan: tidak dicentang perencana, tetap tampil
    parse({ kind: "select", options: ["Yes"] }).length,
    1,
    "satu pilihan pada dropdown tidak dicentang perencana",
  );
  assert.equal(parse({ kind: "radio", options: ["Option A", "Option B"] }).length, 1); // dua opsi sembarang: tetap tampil
  assert.equal(parse({ kind: "radio", options: ["Yes", "Maybe", "No"] }).length, 1); // tiga opsi (ada Maybe): tetap tampil
});

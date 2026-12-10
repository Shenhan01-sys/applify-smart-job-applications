// Tes unit + pembaca-source dengan fixture log nyata untuk src/lib/formQuestions.ts dan src/components/AgentQuestions.tsx.
// Jalankan: node --test pada file tes ini. Masalah yang dijaga: kolom wajib tanpa label (nama kolom belum terbaca ekstensi) tidak boleh diwajibkan dijawab karena pengguna tidak tahu kolom mana yang dimaksud.
// Perilaku benar: pertanyaan itu tampil sebagai keterangan saja, tidak divalidasi, tidak disimpan, dan tidak menahan tombol simpan dan jalankan ulang. Jenis pertanyaan lain tidak berubah.
// Padanan Laravel: feature test form request: field tertentu dikecualikan dari rules() tetapi tetap ditampilkan di view.
import { readFileSync } from "node:fs";
import test from "node:test"; // node:test (default export)
import assert from "node:assert/strict"; // assert/strict: deepEqual membandingkan isi objek, equal membandingkan nilai dengan ===
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembaca fakta log agen
import {
  ERROR_EMPTY, // pesan galat untuk jawaban kosong
  UNLABELED_QUESTION_NOTE, // teks keterangan untuk kolom tanpa label
  answeredButStillAsked,
  answersToRows, // ubah jawaban menjadi baris untuk bank jawaban
  initialAnswers, // jawaban awal untuk form
  isUnlabeledQuestion, // apakah satu pertanyaan termasuk kolom tanpa label
  mayRerunWithoutAnswers, // apakah boleh jalankan ulang tanpa jawaban
  parseQuestions,
  partitionAnswered, // pisahkan pertanyaan yang sudah dijawab
  questionsToAnswer,
  validateAnswers, // validator jawaban form
  type PendingQuestion,
} from "../src/lib/formQuestions.ts";

// STATUS UAT-058: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat058UnlabeledQuestion.test.ts) | E2E BELUM
//
// UAT-058 lanjutan (4 Des 2026): kartu persetujuan fe7a8dd2 (SmartRecruiters Cermati, log percobaan lama) menanyakan "Kolom wajib tanpa
// label 1" dan "2" (`reason: no_label`, kolom nama yang labelnya belum terbaca ekstensi, UAT-057). Pengguna tidak tahu kolom mana yang
// dimaksud, jadi mewajibkan jawaban adalah jalan buntu. Pertanyaan ini tetap tampil sebagai keterangan, tanpa kolom isian, tidak
// divalidasi, tidak disimpan, dan tidak menahan "Simpan jawaban dan jalankan ekstensi lagi". Jenis pertanyaan lain tidak berubah.
// Fixture: baris log asli (SELECT baca saja) tests/fixtures/uat058-smartrecruiters-cermati-log.json.

const fx = JSON.parse( // baca fixture log nyata lalu ubah jadi objek
  readFileSync(
    new URL("./fixtures/uat058-smartrecruiters-cermati-log.json", import.meta.url), // lokasi fixture
    "utf8",
  ),
);
const details = fx.log.details; // detail log dari fixture
const APPROVAL_ID = "fe7a8dd2-a88a-4f48-aa7d-f4fb1af2ef34"; // id persetujuan contoh
const facts = (d: unknown) => // helper: fakta log dari detail
  agentLogFacts({ status: fx.log.status, created_at: fx.source.created_at, details: d });
const KEY_1 = "kolom wajib tanpa label 1"; // kunci pertanyaan tanpa label pertama
const KEY_2 = "kolom wajib tanpa label 2";
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes data nyata: dua kolom tanpa label tetap tampil dan ditandai no_label; persetujuan data sudah tersembunyi.
test("UAT-058 data nyata: dua kolom tanpa label tetap tampil dan ditandai no_label; persetujuan data sudah tersembunyi", () => {
  const open = questionsToAnswer(facts(details)); // pertanyaan yang harus dijawab dari log
  assert.deepEqual( // kunci yang tersisa: dua kolom tanpa label
    open.map((q) => q.key),
    [KEY_1, KEY_2],
  );
  assert.deepEqual( // alasan dua-duanya no_label
    open.map((q) => q.reason),
    ["no_label", "no_label"],
  );
  assert.ok(open.every((q) => q.kind === "text" && q.required === true && isUnlabeledQuestion(q))); // semua berjenis teks, wajib, dan dikenali sebagai tanpa label
});

// Tes data nyata: kartu boleh simpan dan jalankan ulang tanpa satu pun jawaban.
test("UAT-058 data nyata: kartu boleh simpan dan jalankan ulang tanpa satu pun jawaban", () => {
  const open = questionsToAnswer(facts(details)); // pertanyaan terbuka
  assert.deepEqual(validateAnswers(open, initialAnswers(open, null)), { ok: true, errors: {} }); // validasi lolos dengan jawaban awal
  assert.deepEqual(validateAnswers(open, {}), { ok: true, errors: {} }); // validasi lolos dengan jawaban kosong
  assert.deepEqual( // tidak ada baris jawaban untuk disimpan
    answersToRows(open, initialAnswers(open, null), APPROVAL_ID),
    [],
    "tidak ada jawaban untuk disimpan",
  );
  assert.equal( // tombol langsung menjalankan ulang
    mayRerunWithoutAnswers(open),
    true,
    "tombol langsung menjalankan ulang, bukan 'Isi minimal satu jawaban dulu'",
  );
});

// Tes: tanpa pengenalan alasan no_label (perilaku lama), kartu yang sama buntu dengan 'Lengkapi semua jawaban dulu'.
test("UAT-058: sebelum perbaikan (alasan no_label tidak dikenal) kartu yang sama buntu dengan 'Lengkapi semua jawaban dulu'", () => {
  const before: PendingQuestion[] = questionsToAnswer(facts(details)).map( // buang kolom reason untuk meniru perilaku lama
    ({ reason: _reason, ...q }) => q,
  );
  const check = validateAnswers(before, {}); // validasi perilaku lama
  assert.equal(check.ok, false); // gagal
  assert.deepEqual(check.errors, { [KEY_1]: ERROR_EMPTY, [KEY_2]: ERROR_EMPTY }); // kedua kolom dianggap kosong
  assert.equal(mayRerunWithoutAnswers(before), false); // tidak boleh jalankan ulang tanpa jawaban
});

// Tes: teks keterangan menjelaskan agen membaca ulang kolomnya, tanpa em dash atau tanda seru.
test("UAT-058: catatan keterangan menjelaskan agen membaca ulang kolomnya", () => {
  assert.match( // cocok dengan kalimat persis
    UNLABELED_QUESTION_NOTE,
    /^Kolom ini tidak berlabel di halaman lowongan; agen akan membacanya ulang saat dijalankan lagi\.?$/,
  );
  assert.doesNotMatch(UNLABELED_QUESTION_NOTE, /!|—/); // tidak ada tanda seru atau em dash
});

// Tes: jenis pertanyaan lain tidak berubah; kolom biasa, tanpa alasan, atau beralasan lain tetap wajib dijawab.
test("UAT-058: jenis pertanyaan lain tidak berubah: kolom wajib biasa, tanpa alasan, atau beralasan lain tetap wajib dijawab", () => {
  const mk = (over: Record<string, unknown>) => ({ // pembuat pertanyaan contoh: gaji wajib, bisa ditimpa
    key: "gaji",
    kind: "text",
    label: "Ekspektasi gaji",
    required: true,
    ...over,
  });
  const open = (qs: Array<Record<string, unknown>>) => // helper: pertanyaan terbuka dari log ekstensi
    questionsToAnswer(facts({ channel: "extension", questions: qs }));

  assert.equal(validateAnswers(open([mk({})]), {}).ok, false, "pertanyaan biasa"); // pertanyaan biasa tetap wajib
  assert.equal(validateAnswers(open([mk({ reason: "disabled" })]), {}).ok, false, "alasan lain"); // alasan lain (disabled) tetap wajib
  assert.equal( // persetujuan syarat dan ketentuan tetap wajib
    validateAnswers(
      open([
        mk({ reason: "consent", kind: "check", label: "I agree to the Terms and Conditions" }),
      ]),
      {},
    ).ok,
    false,
    "persetujuan syarat",
  );
  // Log lama tanpa alasan, walau labelnya berbunyi "tanpa label", tidak dianggap kolom tanpa label: tidak ada bukti dari ekstensi.
  assert.equal( // log lama tanpa alasan: tetap wajib walau labelnya 'tanpa label'
    validateAnswers(open([mk({ key: KEY_1, label: "Kolom wajib tanpa label 1" })]), {}).ok,
    false,
    "tanpa alasan",
  );
  assert.equal(mayRerunWithoutAnswers(open([mk({})])), false); // pertanyaan biasa tidak boleh jalankan ulang tanpa jawaban
  assert.equal( // campuran biasa dan tanpa label: tetap tidak boleh
    mayRerunWithoutAnswers(
      open([mk({}), mk({ key: KEY_1, label: "Kolom wajib tanpa label 1", reason: "no_label" })]),
    ),
    false,
    "campuran",
  );
  assert.equal(mayRerunWithoutAnswers([]), false); // daftar kosong: tidak boleh
  assert.equal(mayRerunWithoutAnswers(null), false); // null: tidak boleh
});

// Tes: kartu campuran; hanya pertanyaan biasa yang wajib, kolom tanpa label tidak diperiksa dan tidak disimpan.
test("UAT-058: kartu campuran: hanya pertanyaan biasa yang wajib, kolom tanpa label tidak ikut diperiksa dan tidak disimpan", () => {
  const questions = questionsToAnswer( // satu kolom tanpa label dan satu pertanyaan gaji
    facts({
      channel: "extension",
      questions: [
        { // kolom tanpa label
          key: KEY_1,
          kind: "text",
          label: "Kolom wajib tanpa label 1",
          reason: "no_label",
          required: true,
        },
        { key: "ekspektasi gaji", kind: "text", label: "Ekspektasi gaji", required: true }, // pertanyaan biasa
      ],
    }),
  );
  assert.equal(questions.length, 2); // dua pertanyaan terbaca
  assert.deepEqual(validateAnswers(questions, {}).errors, { "ekspektasi gaji": ERROR_EMPTY }); // hanya gaji yang dilaporkan kosong
  const answers = { [KEY_1]: "tebakan", "ekspektasi gaji": "8000000" }; // pengguna sempat mengisi keduanya
  assert.deepEqual( // baris tersimpan dari jawaban
    answersToRows(questions, answers, APPROVAL_ID).map((r) => r.question_key),
    ["ekspektasi gaji"],
    "jawaban kolom tanpa label tidak pernah masuk bank jawaban",
  );
  assert.equal(mayRerunWithoutAnswers(questions), false); // masih tidak boleh jalankan ulang tanpa jawaban
});

// Tes: jawaban lama untuk kolom tanpa label tidak mengisi awal dan tidak memindahkan kolom ke 'sudah dijawab tetapi tidak terisi'.
test("UAT-058: jawaban lama untuk kolom tanpa label tidak mengisi awal dan tidak memindahkan kolom ke 'sudah dijawab tetapi tidak terisi'", () => {
  const open = questionsToAnswer(facts(details)); // pertanyaan terbuka dari fixture
  const savedRows = open.map((q) => ({ // jawaban lama yang tersimpan di bank jawaban
    question_key: q.key,
    answer: "Hans",
    updated_at: "2026-12-03T10:00:00Z",
  }));
  assert.deepEqual(initialAnswers(open, { [KEY_1]: "Hans", [KEY_2]: "Gunawan" }), { // jawaban awal tetap kosong
    [KEY_1]: "",
    [KEY_2]: "",
  });
  const answeredKeys = answeredButStillAsked(open, savedRows, { // cari pertanyaan yang sudah dijawab tetapi masih ditanyakan
    approvalId: APPROVAL_ID,
    ranAt: fx.source.created_at,
  });
  assert.equal(answeredKeys.size, 0); // tidak ada
  const { open: stillOpen, answered } = partitionAnswered(open, answeredKeys, new Set()); // pisahkan pertanyaan terbuka dan terjawab
  assert.equal(stillOpen.length, 2);
  assert.equal(answered.length, 0);
  assert.equal(mayRerunWithoutAnswers(stillOpen), true); // boleh jalankan ulang tanpa jawaban
});

// Tes: parseQuestions hanya membawa alasan no_label; alasan lain tidak bocor ke bentuk pertanyaan.
test("UAT-058: parseQuestions hanya membawa alasan no_label, alasan lain tidak bocor ke bentuk pertanyaan", () => {
  const parsed = parseQuestions(details); // baca log fixture
  assert.deepEqual( // alasan hanya untuk dua kolom tanpa label
    parsed.map((q) => ("reason" in q ? q.reason : undefined)),
    ["no_label", "no_label", undefined],
    "persetujuan (alasan consent) tidak membawa alasan",
  );
  assert.deepEqual( // alasan pemasaran dibuang saat dibaca
    parseQuestions({
      questions: [{ key: "k", kind: "text", label: "L", reason: "marketing_optin" }],
    }),
    [{ key: "k", kind: "text", label: "L" }],
  );
});

// Tes pembaca-source: komponen AgentQuestions menampilkan kolom tanpa label sebagai keterangan tanpa isian; simpan tanpa jawaban langsung menjalankan ulang.
test("kartu AgentQuestions: kolom tanpa label tampil sebagai keterangan tanpa kolom isian, dan simpan tanpa jawaban langsung menjalankan ulang", () => {
  const src = read("../src/components/AgentQuestions.tsx"); // source komponen
  assert.match(src, /if \(isUnlabeledQuestion\(q\)\) \{/); // wajib: cabang khusus kolom tanpa label
  assert.match(src, /data-testid="agent-unlabeled-question"/); // wajib: penanda testid untuk keterangan
  assert.match(src, /\{UNLABELED_QUESTION_NOTE\}/); // wajib: teks keterangan dirender
  assert.match( // wajib: galat 'isi minimal satu jawaban' hanya bila belum boleh jalankan ulang
    src,
    /if \(rows\.length === 0 && !mayRerunWithoutAnswers\(questions\)\) \{\s*setFormError\(ERROR_NO_ANSWERS\);/,
  );
  assert.match(src, /if \(rows\.length > 0\) await saveAnswers\(rows\);/); // wajib: simpan hanya bila ada baris jawaban
  // Tidak ada kolom isian untuk pertanyaan tanpa label: cabang keterangan kembali sebelum label, fieldset, select, atau input dibuat.
  assert.ok( // cabang keterangan kembali sebelum kolom isian dibuat
    src.indexOf("if (isUnlabeledQuestion(q)) {") < src.indexOf("let control: React.ReactNode;"),
  );
});

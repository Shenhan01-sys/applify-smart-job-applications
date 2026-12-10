// Tes unit + pembaca-source untuk src/lib/formQuestions.ts (pertanyaan formulir yang tidak bisa dijawab agen: kunci pertanyaan, pembaca, validasi, pembuat baris tabel) beserta layanan, komponen, dan route yang memakainya.
// questionKey dan vektor ujinya dipakai bersama worker, jadi hasilnya harus sama persis di kedua sisi. Fungsi murni diuji langsung, sedangkan komponen React diuji lewat teks source dan regex.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test aturan validasi FormRequest dan feature test untuk upsert baris jawaban per pengguna.
import { readFileSync } from "node:fs"; // baca berkas dari disk
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import {
  ANSWERS_TABLE_MISSING_TEXT,
  ERROR_CHOOSE_OPTION,
  ERROR_CHOOSE_YES_NO,
  ERROR_EMPTY,
  ERROR_TOO_LONG,
  MAX_ANSWER_LENGTH,
  RERUN_STARTED_TEXT,
  answersToRows,
  initialAnswers,
  isMissingAnswersTable,
  parseQuestions,
  questionKey,
  questionsToAnswer,
  rerunStatusMessage,
  validateAnswers,
  type PendingQuestion,
} from "../src/lib/formQuestions.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper: baca file relatif sebagai teks

const Q_TEXT: PendingQuestion = { key: "kota domisili", label: "Kota Domisili", kind: "text" }; // pertanyaan isian teks
const Q_AREA: PendingQuestion = { key: "why us", label: "Why do you want to work here?", kind: "textarea" }; // pertanyaan isian panjang
const Q_SELECT: PendingQuestion = { key: "work authorization", label: "Work authorization", kind: "select", options: ["Citizen", "Visa holder"] }; // pertanyaan pilihan dari daftar
const Q_RADIO: PendingQuestion = { key: "relocate", label: "Willing to relocate?", kind: "radio", options: ["Yes", "No", "Maybe"] }; // pertanyaan pilihan radio
const Q_CHECK: PendingQuestion = { key: "agree terms", label: "I agree to the terms *", kind: "check" }; // pertanyaan kotak centang
const ALL = [Q_TEXT, Q_AREA, Q_SELECT, Q_RADIO, Q_CHECK]; // semua jenis pertanyaan

// ---- questionKey ----

// questionKey: vektor uji yang sama dengan worker, supaya kunci pertanyaan identik di dua sisi.
test("questionKey: vektor uji bersama worker", () => {
  assert.equal( // label panjang dengan bintang wajib
    questionKey("Are you legally authorized to work in the country where you are located? *"),
    "are you legally authorized to work in the country where you are located",
  );
  assert.equal(questionKey("  Kota Domisili (wajib) "), "kota domisili"); // spasi dan penanda wajib dibuang
  assert.equal(questionKey("Préférence: Télétravail?"), "preference teletravail"); // huruf beraksen diratakan
  assert.equal(questionKey("***"), ""); // hanya bintang: kunci kosong
});

// questionKey: penanda wajib, huruf besar, bintang, dan masukan bukan teks.
test("questionKey: penanda wajib, huruf besar, bintang, dan masukan bukan teks", () => {
  assert.equal(questionKey("Nama Lengkap (Required)"), "nama lengkap"); // penanda Required dibuang
  assert.equal(questionKey("Alamat (wajib diisi)"), "alamat"); // penanda wajib diisi dibuang
  assert.equal(questionKey("Alamat (WAJIB DIISI) *"), "alamat"); // huruf besar dan bintang
  assert.equal(questionKey("Kota   Domisili"), questionKey("kota domisili")); // spasi ganda diratakan
  assert.equal(questionKey("Expected salary (IDR/month)"), "expected salary idr month"); // tanda baca menjadi spasi
  assert.equal(questionKey(null), ""); // null: kunci kosong
  assert.equal(questionKey(undefined), "");
  assert.equal(questionKey(42), "42"); // angka diubah menjadi teks
  assert.equal(questionKey(""), "");
});

// questionKey: paling panjang 200 karakter dan tanpa spasi di ujung.
test("questionKey: paling panjang 200 karakter dan tanpa spasi di ujung", () => {
  const key = questionKey(`${"a".repeat(199)} bbbbbb`); // potongan jatuh tepat di spasi
  assert.equal(key.length, 199); // spasi ujung dibuang
  assert.equal(key, "a".repeat(199));
  assert.equal(questionKey("x".repeat(500)).length, 200); // teks panjang dipotong 200
});

// ---- parseQuestions ----

// parseQuestions: butir valid dibaca, dipangkas, dan jenis dipertahankan.
test("parseQuestions: butir valid dibaca, dipangkas, dan jenis dipertahankan", () => {
  const out = parseQuestions({ // respons contoh dari log agen
    questions: [
      { key: " kota domisili ", label: "  Kota Domisili  ", kind: "text" },
      { key: "work authorization", label: "Work authorization", kind: "select", options: [" Citizen ", "Visa holder", "Citizen", "", 5, null] },
      { key: "agree terms", label: "I agree", kind: "check" },
    ],
    questions_pending: 3,
  });
  assert.deepEqual(out, [ // hasil sudah rapi, pilihan hanya yang berisi
    { key: "kota domisili", label: "Kota Domisili", kind: "text" },
    { key: "work authorization", label: "Work authorization", kind: "select", options: ["Citizen", "Visa holder"] },
    { key: "agree terms", label: "I agree", kind: "check" },
  ]);
});

// parseQuestions: masukan rusak tidak melempar dan menghasilkan daftar kosong.
test("parseQuestions: masukan rusak tidak melempar dan menghasilkan daftar kosong", () => {
  for (const bad of [null, undefined, "x", 5, true, [], {}, { questions: "x" }, { questions: {} }, { questions: null }, { questions_pending: 2 }]) { // berbagai bentuk rusak
    assert.deepEqual(parseQuestions(bad), []); // selalu daftar kosong
  }
});

// parseQuestions: butir tanpa kunci atau label, bukan objek, atau kunci kembar dibuang.
test("parseQuestions: butir tanpa kunci atau label, bukan objek, atau kunci kembar dibuang", () => {
  const out = parseQuestions({ // campuran butir yang tidak sah
    questions: [
      null,
      "teks",
      7,
      [],
      { label: "Tanpa kunci", kind: "text" },
      { key: "   ", label: "Kunci kosong", kind: "text" },
      { key: "k1", kind: "text" },
      { key: "k2", label: "   ", kind: "text" },
      { key: 3, label: "Kunci angka", kind: "text" },
      { key: "__proto__", label: "Kunci berbahaya", kind: "text" }, // kunci berbahaya ditolak
      { key: "ok", label: "Pertama", kind: "text" }, // butir pertama dengan kunci ok lolos
      { key: "ok", label: "Kembar", kind: "textarea" }, // kunci kembar dibuang
    ],
  });
  assert.deepEqual(out, [{ key: "ok", label: "Pertama", kind: "text" }]); // hanya satu butir yang lolos
});

// parseQuestions: jenis tak dikenal menjadi teks, dan pilihan hanya untuk select dan radio.
test("parseQuestions: jenis tak dikenal jadi teks, pilihan hanya untuk select dan radio", () => {
  const out = parseQuestions({ // tujuh butir dengan jenis berbeda
    questions: [
      { key: "a", label: "A", kind: "date" },
      { key: "b", label: "B" },
      { key: "c", label: "C", kind: "text", options: ["x", "y"] },
      { key: "d", label: "D", kind: "check", options: ["x"] },
      { key: "e", label: "E", kind: "radio", options: ["Ya", "Tidak"] },
      { key: "f", label: "F", kind: "select", options: [] },
      { key: "g", label: "G", kind: "select", options: "bukan daftar" },
    ],
  });
  assert.deepEqual(out.map((q) => [q.key, q.kind, q.options]), [ // ringkas menjadi kunci, jenis, pilihan
    ["a", "text", undefined],
    ["b", "text", undefined],
    ["c", "text", undefined],
    ["d", "check", undefined],
    ["e", "radio", ["Ya", "Tidak"]],
    ["f", "select", undefined],
    ["g", "select", undefined],
  ]);
  // tanpa kunci "options" sama sekali bila tidak ada pilihan (bukan options: undefined)
  assert.equal("options" in out[0], false); // tanpa properti options bila tak ada pilihan
  assert.equal("options" in out[5], false); // select dengan daftar kosong juga tanpa options
});

// parseQuestions: label paling 400 karakter, pilihan paling 100, dan tiap pilihan paling 120.
test("parseQuestions: label paling 400 karakter, pilihan paling 100 dan masing-masing paling 120", () => {
  const options = [...Array.from({ length: 110 }, (_, i) => `Pilihan ${i}`), "x".repeat(121)]; // 110 pilihan ditambah satu pilihan terlalu panjang
  const [q] = parseQuestions({ questions: [{ key: "k", label: "L".repeat(900), kind: "select", options: ["z".repeat(121), ...options] }] });
  assert.equal(q.label.length, 400); // label dipotong 400
  assert.equal(q.options?.length, 100); // pilihan dibatasi 100
  assert.equal(q.options?.[0], "Pilihan 0"); // pilihan pertama tetap
  assert.ok(q.options?.every((o) => o.length <= 120)); // tiap pilihan paling 120
  const long = "p".repeat(120); // pilihan tepat 120 karakter
  assert.deepEqual(parseQuestions({ questions: [{ key: "k", label: "L", kind: "radio", options: [long] }] })[0].options, [long]);
  // semua pilihan terlalu panjang: tidak ada pilihan
  assert.equal(parseQuestions({ questions: [{ key: "k", label: "L", kind: "radio", options: ["q".repeat(121)] }] })[0].options, undefined);
});

// parseQuestions: hingga 200 pertanyaan, dan daftar langsung juga diterima.
test("parseQuestions: hingga 200 pertanyaan dan daftar langsung juga diterima", () => {
  const list = Array.from({ length: 215 }, (_, i) => ({ key: `k${i}`, label: `Label ${i}`, kind: "text" })); // 215 pertanyaan
  const out = parseQuestions({ questions: list }); // dibungkus objek
  assert.equal(out.length, 200); // dibatasi 200
  assert.equal(out[199].key, "k199");
  assert.equal(parseQuestions(list).length, 200); // daftar langsung juga dibatasi 200
});

// parseQuestions: kunci dipangkas ke 200 karakter.
test("parseQuestions: kunci dipangkas ke 200 karakter", () => {
  const [q] = parseQuestions({ questions: [{ key: "k".repeat(300), label: "L", kind: "text" }] }); // kunci 300 karakter
  assert.equal(q.key.length, 200); // dipotong 200
});

// ---- questionsToAnswer ----

// questionsToAnswer: kosong bila percobaan terbaru sudah terkirim atau kirimnya belum terkonfirmasi.
test("questionsToAnswer: kosong bila percobaan terbaru sudah terkirim atau kirimnya belum terkonfirmasi", () => {
  const questions = [Q_TEXT]; // satu pertanyaan contoh
  assert.deepEqual(questionsToAnswer({ log_status: "ready", questions }), questions); // status ready: pertanyaan tampil
  assert.deepEqual(questionsToAnswer({ log_status: "incomplete", questions }), questions); // status incomplete: pertanyaan tampil
  assert.deepEqual(questionsToAnswer({ log_status: null, questions }), questions);
  assert.deepEqual(questionsToAnswer({ log_status: "success", questions }), []); // status success: kosong
  assert.deepEqual(questionsToAnswer({ log_status: "submit_unverified", questions }), []); // kirim belum terkonfirmasi: kosong
  assert.deepEqual(questionsToAnswer({ log_status: "ready" }), []); // tanpa pertanyaan: kosong
  assert.deepEqual(questionsToAnswer(null), []); // null: kosong
  assert.deepEqual(questionsToAnswer(undefined), []);
});

// agentLogFacts membawa pertanyaan dari details.questions, dan log lama tanpa pertanyaan menjadi kosong.
test("agentLogFacts membawa pertanyaan dari details.questions; log lama tanpa pertanyaan kosong", () => {
  const withQ = agentLogFacts({ // log dengan satu butir sah dan satu butir rusak
    status: "ready",
    created_at: "2026-11-23T10:00:00Z",
    details: {
      queue_job_id: "q1",
      approval_request_id: "a1",
      questions: [{ key: "kota domisili", label: "Kota Domisili", kind: "text" }, { oops: true }],
      questions_pending: 1,
    },
  });
  assert.deepEqual(withQ.questions, [{ key: "kota domisili", label: "Kota Domisili", kind: "text" }]); // hanya butir sah yang terbawa
  assert.equal(questionsToAnswer(withQ).length, 1); // satu pertanyaan perlu dijawab

  const old = agentLogFacts({ status: "ready", created_at: "2026-11-20T10:00:00Z", details: { remaining_required: ["Phone"] } }); // log lama tanpa pertanyaan
  assert.deepEqual(old.questions, []); // daftar kosong
  assert.deepEqual(agentLogFacts(null).questions ?? [], []); // null aman

  const sent = agentLogFacts({ status: "success", created_at: "2026-11-23T11:00:00Z", details: { questions: [{ key: "k", label: "L", kind: "text" }] } }); // log yang sudah terkirim
  assert.equal(sent.questions?.length, 1);
  assert.deepEqual(questionsToAnswer(sent), []); // sudah terkirim: tidak ditanyakan lagi
});

// ---- initialAnswers ----

// initialAnswers: semua pertanyaan punya isian awal, dan jawaban tersimpan dipakai bila cocok.
test("initialAnswers: semua pertanyaan punya isian awal; jawaban tersimpan dipakai bila cocok", () => {
  const out = initialAnswers(ALL, { // jawaban tersimpan dengan satu kunci yang tidak ada
    "kota domisili": "  Yogyakarta ",
    "work authorization": "Citizen",
    relocate: "Mungkin",
    "agree terms": "Yes",
    "tidak ada": "x",
  });
  assert.deepEqual(out, { // hasil per pertanyaan
    "kota domisili": "Yogyakarta",
    "why us": "", // tanpa jawaban tersimpan: kosong
    "work authorization": "Citizen",
    relocate: "", // pilihan Mungkin tidak ada di daftar: kosong
    "agree terms": "Yes",
  });
});

// initialAnswers: jawaban tersimpan yang jenisnya tidak cocok diabaikan, dan masukan rusak tidak melempar.
test("initialAnswers: jawaban tersimpan yang tidak cocok jenisnya diabaikan, masukan rusak tidak melempar", () => {
  assert.deepEqual(initialAnswers([Q_CHECK], { "agree terms": "Ya" }), { "agree terms": "" }); // kotak centang hanya menerima Yes atau No
  assert.deepEqual(initialAnswers([Q_SELECT], { "work authorization": "Other" }), { "work authorization": "" }); // pilihan di luar daftar diabaikan
  assert.deepEqual(initialAnswers([Q_TEXT], { "kota domisili": "x".repeat(MAX_ANSWER_LENGTH + 1) }), { "kota domisili": "" }); // jawaban terlalu panjang diabaikan
  assert.deepEqual(initialAnswers([Q_TEXT], null), { "kota domisili": "" }); // null: kosong
  assert.deepEqual(initialAnswers([Q_TEXT], undefined), { "kota domisili": "" }); // undefined: kosong
  assert.deepEqual(initialAnswers([Q_TEXT], { "kota domisili": 5 as unknown as string }), { "kota domisili": "" }); // jawaban bukan teks diabaikan
  assert.deepEqual(initialAnswers([], { a: "b" }), {}); // tanpa pertanyaan: objek kosong
  // kunci yang sama dengan properti bawaan objek tidak mengambil nilai dari prototipe
  const q: PendingQuestion = { key: "constructor", label: "Constructor", kind: "text" }; // kunci sama dengan properti bawaan objek
  assert.deepEqual(initialAnswers([q], {}), { constructor: "" }); // nilai tidak diambil dari prototipe
});

// ---- validateAnswers ----

// validateAnswers: semua terjawab dan benar.
test("validateAnswers: semua terjawab dan benar", () => {
  const res = validateAnswers(ALL, { // lima jawaban sah
    "kota domisili": "Yogyakarta",
    "why us": "Saya ingin belajar.",
    "work authorization": "Visa holder",
    relocate: "No",
    "agree terms": "No",
  });
  assert.deepEqual(res, { ok: true, errors: {} }); // lolos tanpa galat
});

// validateAnswers: kosong, spasi saja, atau tidak ada dianggap belum dijawab.
test("validateAnswers: kosong, spasi saja, atau tidak ada dianggap belum dijawab", () => {
  const res = validateAnswers(ALL, { "kota domisili": "   ", "why us": "" }); // dua jawaban kosong, tiga tidak ada
  assert.equal(res.ok, false); // tidak lolos
  assert.equal(res.errors["kota domisili"], ERROR_EMPTY); // isian teks kosong
  assert.equal(res.errors["why us"], ERROR_EMPTY); // isian panjang kosong
  assert.equal(res.errors["work authorization"], ERROR_CHOOSE_OPTION); // pilihan belum dipilih
  assert.equal(res.errors["relocate"], ERROR_CHOOSE_OPTION);
  assert.equal(res.errors["agree terms"], ERROR_CHOOSE_YES_NO); // kotak centang belum dipilih
  assert.deepEqual(validateAnswers([Q_TEXT], null).errors, { "kota domisili": ERROR_EMPTY }); // jawaban null: galat kosong
});

// validateAnswers: jawaban select atau radio harus salah satu pilihan, dan kotak centang harus Yes atau No.
test("validateAnswers: jawaban select atau radio harus salah satu pilihan, check harus Yes atau No", () => {
  const res = validateAnswers([Q_SELECT, Q_RADIO, Q_CHECK], { "work authorization": "Other", relocate: "yes", "agree terms": "Ya" }); // tiga jawaban di luar pilihan
  assert.deepEqual(res.errors, { // galat per pertanyaan
    "work authorization": ERROR_CHOOSE_OPTION,
    relocate: ERROR_CHOOSE_OPTION,
    "agree terms": ERROR_CHOOSE_YES_NO,
  });
  // select tanpa pilihan di formulir menerima teks bebas
  const free: PendingQuestion = { key: "negara", label: "Country", kind: "select" }; // select tanpa daftar pilihan menerima teks bebas
  assert.equal(validateAnswers([free], { negara: "Indonesia" }).ok, true); // teks bebas lolos
  assert.equal(validateAnswers([free], { negara: "" }).errors.negara, ERROR_EMPTY); // kosong tetap galat
});

// validateAnswers: paling panjang 2000 karakter.
test("validateAnswers: paling panjang 2000 karakter", () => {
  assert.equal(validateAnswers([Q_AREA], { "why us": "a".repeat(MAX_ANSWER_LENGTH) }).ok, true); // tepat batas: lolos
  assert.equal(validateAnswers([Q_AREA], { "why us": "a".repeat(MAX_ANSWER_LENGTH + 1) }).errors["why us"], ERROR_TOO_LONG); // lebih satu: galat terlalu panjang
  assert.equal(validateAnswers([], {}).ok, true); // tanpa pertanyaan: lolos
});

// ---- answersToRows ----

// answersToRows: baris untuk tabel user_form_answers, jawaban dipangkas, dan yang tanpa jawaban dilewati.
test("answersToRows: baris untuk tabel user_form_answers, jawaban dipangkas, tanpa jawaban dilewati", () => {
  const rows = answersToRows(ALL, { // lima jawaban, dua kosong
    "kota domisili": "  Yogyakarta  ",
    "why us": "",
    "work authorization": "Citizen",
    relocate: "   ",
    "agree terms": "Yes",
  });
  assert.deepEqual(rows, [ // hanya tiga baris yang terisi
    { question_key: "kota domisili", question_label: "Kota Domisili", answer: "Yogyakarta" },
    { question_key: "work authorization", question_label: "Work authorization", answer: "Citizen" },
    { question_key: "agree terms", question_label: "I agree to the terms *", answer: "Yes" },
  ]);
  assert.deepEqual(answersToRows([Q_TEXT], null), []); // jawaban null: tanpa baris
  assert.equal(answersToRows([Q_AREA], { "why us": "z".repeat(3000) })[0].answer.length, MAX_ANSWER_LENGTH); // jawaban dipotong ke batas
});

// answersToRows: kunci dan label dalam batas kolom tabel (200 dan 400).
test("answersToRows: kunci dan label dalam batas kolom (200 dan 400)", () => {
  const q: PendingQuestion = { key: "k".repeat(200), label: "L".repeat(400), kind: "text" }; // kunci dan label terpanjang
  const [row] = answersToRows([q], { [q.key]: "x" }); // satu baris
  assert.equal(row.question_key.length, 200); // kunci 200 karakter
  assert.equal(row.question_label.length, 400); // label 400 karakter
});

// ---- galat untuk pengguna ----

// isMissingAnswersTable: kode 42P01 dan PGRST205, atau pesan yang menyebut tabelnya.
test("isMissingAnswersTable: kode 42P01 dan PGRST205 atau pesan yang menyebut tabelnya", () => {
  assert.equal(isMissingAnswersTable({ code: "42P01", message: "relation does not exist" }), true); // kode Postgres: relasi tidak ada
  assert.equal(isMissingAnswersTable({ code: "PGRST205", message: "Could not find the table" }), true); // kode PostgREST: tabel tidak ada
  assert.equal(isMissingAnswersTable({ message: 'relation "public.user_form_answers" does not exist' }), true); // pesan menyebut tabel
  assert.equal(isMissingAnswersTable(new Error("Could not find the table 'public.user_form_answers' in the schema cache")), true);
  assert.equal(isMissingAnswersTable("user_form_answers hilang"), true); // teks menyebut tabel
  assert.equal(isMissingAnswersTable({ code: "23505", message: "duplicate key" }), false); // kode lain bukan tabel hilang
  assert.equal(isMissingAnswersTable({ code: "42501", message: "permission denied" }), false); // izin ditolak bukan tabel hilang
  assert.equal(isMissingAnswersTable(null), false); // null: bukan
  assert.equal(isMissingAnswersTable(undefined), false);
  assert.equal(isMissingAnswersTable(500), false);
  assert.equal(ANSWERS_TABLE_MISSING_TEXT, "Jawaban tersimpan belum tersedia."); // teks penjelasan untuk pengguna
});

// rerunStatusMessage: status 404, 409, 410, 422, dan 429 punya pesan sendiri, status lain undefined.
test("rerunStatusMessage: 404, 409, 410, 422, 429 punya pesan sendiri; status lain undefined", () => {
  for (const status of [404, 409, 410, 422, 429]) { // lima status
    const msg = rerunStatusMessage(status); // pesan untuk status ini
    assert.ok(msg && msg.length > 10, `status ${status}`); // pesan cukup panjang
    assert.doesNotMatch(msg, /!|—/); // tanpa tanda seru atau em dash
  }
  assert.equal(new Set([404, 409, 410, 422, 429].map(rerunStatusMessage)).size, 5); // lima pesan berbeda
  for (const status of [200, 401, 500, 503, undefined]) assert.equal(rerunStatusMessage(status), undefined); // status lain: undefined
});

// ---- bentuk kode (tanpa DOM, jadi dijaga lewat sumbernya) ----

// Penjaga bentuk: formQuestions.ts adalah modul murni tanpa impor, jadi tes mencari baris import dengan regex.
test("lib murni: formQuestions.ts tanpa impor", () => {
  assert.deepEqual([...read("../src/lib/formQuestions.ts").matchAll(/^\s*import\s.*$/gm)], []); // regex: baris import di awal baris
});

// Pembaca-source layanan: upsert dengan onConflict user_id dan question_key, user dari auth, dan galat tabel hilang dijelaskan.
test("layanan: upsert dengan onConflict user_id,question_key, user dari auth, galat tabel hilang dijelaskan", () => {
  const svc = read("../src/services/formAnswerService.ts"); // teks service jawaban formulir
  assert.match(svc, /\.upsert\(rows\.map\(\(r\) => \(\{ user_id: user\.id, \.\.\.r, updated_at: now \}\)\), \{ onConflict: "user_id,question_key" \}\)/); // regex: upsert dengan user_id dan konflik pada kunci
  assert.match(svc, /supabase\.auth\.getUser\(\)/); // regex: user dari sesi login
  assert.match(svc, /from\(TABLE\)\.delete\(\)\.eq\("id", id\)/); // regex: hapus per id
  assert.match(svc, /isMockMode\(\)/); // regex: ada cabang mode demo
  assert.match(svc, /automationApi\.rerunApproval\(approvalId\)/); // regex: jalankan ulang lewat API otomasi
  assert.match(svc, /isMissingAnswersTable\(error\)\) throw new AnswersTableMissingError/); // regex: galat tabel hilang dijelaskan
  const api = read("../src/services/automationApi.ts"); // teks API otomasi
  assert.match(api, /\/api\/approvals\/\$\{encodeURIComponent\(id\)\}\/rerun/); // regex: alamat endpoint jalankan ulang
  assert.match(api, /async rerunApproval\(id: string\)/); // regex: fungsi jalankan ulang
});

// Pembaca-source AgentQuestions: judul, penjelasan, tombol, catatan kata sandi, dan tanpa isian password.
test("AgentQuestions: judul, penjelasan, tombol, catatan kata sandi, tanpa isian password", () => {
  const src = read("../src/components/AgentQuestions.tsx"); // teks komponen kartu pertanyaan
  assert.match(src, /Agen butuh jawabanmu/); // regex: judul kartu
  assert.match(src, /Agen berhenti sebelum kirim karena pertanyaan ini tidak bisa dijawab dari profilmu\. Jawabanmu disimpan dan dipakai lagi untuk lowongan lain\./); // regex: penjelasan kartu
  assert.match(src, /Simpan jawaban dan jalankan agen lagi/); // regex: tombol simpan dan jalankan ulang
  assert.match(src, /Jangan menulis kata sandi di sini\./); // regex: peringatan jangan menulis kata sandi
  assert.match(src, /Tulis persis seperti pilihan di formulir/); // regex: petunjuk pilihan
  assert.doesNotMatch(src, /type="password"/); // regex: tidak ada isian password
  assert.doesNotMatch(src, /—/); // regex: tanpa em dash
  // label terhubung ke isian, galat terhubung lewat aria-describedby
  assert.match(src, /htmlFor=\{id\}/); // regex: label terhubung ke isian
  assert.match(src, /aria-describedby/); // regex: galat terhubung lewat aria-describedby
  // urutan: validasi, simpan, jalankan ulang
  const order = ["validateAnswers(", "saveAnswers(", "rerunApproval("].map((s) => src.indexOf(s, src.indexOf("async function submit"))); // posisi tiga langkah di source
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], "validasi, simpan, lalu jalankan ulang"); // urutan: validasi, simpan, jalankan ulang
  // hanya tampil bila tugas agen tidak sedang berjalan
  assert.match(src, /if \(active\) return started \? <StartedNote \/> : null;/); // regex: kartu tersembunyi saat tugas agen berjalan
  assert.match(src, /RERUN_STARTED_TEXT/); // regex: teks agen sudah berjalan
  assert.equal(RERUN_STARTED_TEXT, "Agen berjalan lagi dengan jawabanmu."); // teks agen berjalan lagi
});

// Pembaca-source route Persetujuan: pertanyaan tampil di bawah status agen dan di atas opsi email.
test("Persetujuan: pertanyaan tampil di bawah status agen dan di atas opsi email", () => {
  const page = read("../src/routes/approvals.tsx"); // teks route Persetujuan
  const status = page.indexOf("<AgentApplyStatus row={emailData.agent[request.id]}"); // posisi status agen
  const questions = page.indexOf("<AgentQuestions approvalId={request.id} row={emailData.agent[request.id]} onRerun={handleAgentRerun} />"); // posisi kartu pertanyaan
  const email = page.indexOf("<EmailApplyPanel"); // posisi panel email
  assert.ok(status > 0 && questions > status && email > questions); // urutan status, pertanyaan, email
  assert.match(page, /\{approved && !expired && !isSent && \(\s*<AgentQuestions/); // regex: tampil hanya untuk persetujuan aktif
  // sesudah tugas ulang diterima: status langsung "pending" supaya polling 15 detik jalan
  assert.match(page, /status: 'pending', error_message: null/); // regex: status langsung pending agar polling jalan
});

// Pembaca-source: bagian jawaban tersimpan di Pengaturan dan tautan di Lamaran Saya.
test("Pengaturan dan Lamaran Saya: bagian jawaban tersimpan dan tautan ke Persetujuan", () => {
  const settings = read("../src/routes/settings.tsx"); // teks route Pengaturan
  assert.match(settings, /title="Jawaban formulir tersimpan"/); // regex: judul bagian
  assert.match(settings, /<SavedAnswers \/>/); // regex: komponen jawaban tersimpan
  const saved = read("../src/components/SavedAnswers.tsx"); // teks komponen jawaban tersimpan
  assert.match(saved, /Belum ada jawaban tersimpan\. Jawaban muncul di sini setelah kamu menjawab pertanyaan agen di halaman Persetujuan\./); // regex: teks bila belum ada jawaban
  assert.match(saved, /AnswersTableMissingError/); // regex: galat tabel hilang ditangani
  assert.match(saved, /ANSWERS_TABLE_MISSING_TEXT/); // regex: teks tabel hilang
  const apps = read("../src/routes/applications.tsx"); // teks route Lamaran Saya
  assert.match(apps, /const selectedQuestionCount = questionsToAnswer\(selectedFacts\)\.length;/); // regex: jumlah pertanyaan dihitung dari log
  assert.match(apps, /Agen butuh jawabanmu untuk \{selectedQuestionCount\} pertanyaan\. Jawab di halaman\{" "\}\s*<Link to="\/approvals"/); // regex: teks dan tautan ke Persetujuan
});

// Tes unit + pembaca-source untuk src/lib/formQuestions.ts (consentAnswerKey, answersToRows, answeredButStillAsked, parseQuestions) dan src/components/AgentQuestions.tsx.
// Jalankan: node --test pada file tes ini. Masalah yang dijaga: kartu 'Agen butuh jawabanmu' menulis jawaban persetujuan ke bank jawaban umum, sedangkan perencana ekstensi hanya membaca kunci yang terikat ke persetujuan itu, sehingga pertanyaan yang sama ditanyakan terus.
// Perbaikannya: jawaban persetujuan ditulis dengan kunci terikat (consent:<id persetujuan>:<kunci pertanyaan>), sama persis dengan hitungan di backend, plus penjaga bila pertanyaan sudah dijawab tetapi masih ditanyakan.
// Padanan Laravel: unit test pembuat kunci cache per pengguna dan per entitas, plus arch test pada komponen Blade.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ANSWER_SAVED_NOT_FILLED_TEXT, // teks catatan 'jawaban sudah tersimpan tetapi belum bisa diisi'
  CONSENT_ANSWER_PREFIX, // awalan kunci jawaban persetujuan
  answeredButStillAsked, // deteksi pertanyaan yang sudah dijawab tetapi masih ditanyakan
  answersToRows,
  consentAnswerKey, // pembuat kunci terikat persetujuan
  fnv1a32Hex, // hash FNV-1a 32 bit untuk label yang terpotong
  isConsentAnswerLabel, // pendeteksi label persetujuan data
  legacyConsentAnswerKey,
  parseQuestions,
  questionKey, // pembuat kunci pertanyaan dari label
  type PendingQuestion,
} from "../src/lib/formQuestions.ts";

/**
 * Uji UAT P01 (30 November 2026, Workable Amartha, persetujuan 652a1e41-...): kartu "Agen butuh jawabanmu" menulis
 * jawaban persetujuan ke bank umum (kunci biasa), sedangkan perencana ekstensi hanya membaca kunci terikat
 * `consent:<approvalId>:<kunci>`, jadi pertanyaan yang sama ditanyakan lagi tanpa akhir.
 */

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

const APPROVAL = "652a1e41-f0c3-46af-816b-34237a89c3af"; // id persetujuan contoh
const Q1_LABEL = // label persetujuan panjang (dipotong di fixture)
  "By submitting this application, I acknowledge and consent to Amartha’s HR Team processing and using my personal data for recruitment purposes, includi";
const Q1_OPTION = "By submitting this application, I acknowledge and consent to Amartha’s HR Team processing and using my personal data for";
const Q2_LABEL = // label kedua dengan tanda bintang di depan
  "*By submitting this application, I acknowledge and consent to Amartha’s HR Team processing and using my personal data for recruitment purposes, including conducting background checks as part of the Know Your Customer (KYC) process. These checks may include financial checks and digital footprint scre";

/** Nilai dari `consentAnswerKey` backend (extension-planner.ts) untuk label dan persetujuan di atas. */
const BACKEND_Q1_KEY = // kunci yang dihitung backend untuk label pertama
  "consent:652a1e41-f0c3-46af-816b-34237a89c3af:by submitting this application i acknowledge and consent to amartha s hr team processing and using my personal data for recruitment purposes includi";
const BACKEND_Q2_KEY =
  "consent:652a1e41-f0c3-46af-816b-34237a89c3af:by submitting this application i acknowledge and consent to amartha s hr team processing and using my personal data for recruitment purposes inclu~e301b469";
const BACKEND_Q2_LEGACY_KEY = // kunci bentuk lama (dipotong buta) untuk label kedua
  "consent:652a1e41-f0c3-46af-816b-34237a89c3af:by submitting this application i acknowledge and consent to amartha s hr team processing and using my personal data for recruitment purposes including cond";

const Q1: PendingQuestion = { key: questionKey(Q1_LABEL), label: Q1_LABEL, kind: "radio", options: [Q1_OPTION], required: true }; // pertanyaan persetujuan pertama (radio satu pilihan)
const Q2: PendingQuestion = { key: questionKey(Q2_LABEL), label: Q2_LABEL, kind: "radio", options: ["YES", "NO"], required: true }; // pertanyaan persetujuan kedua (YES atau NO)
const CITY: PendingQuestion = { key: "kota domisili", label: "Kota Domisili", kind: "text", required: true }; // pertanyaan biasa: kota domisili
const RELOCATE: PendingQuestion = { key: "bersedia relokasi", label: "Bersedia relokasi?", kind: "select", options: ["Yes", "No"], required: true }; // pertanyaan biasa: bersedia relokasi

// Tes: consentAnswerKey sama persis dengan backend; label terpotong memakai sidik, bentuk lama dipotong buta.
test("consentAnswerKey: sama persis dengan backend untuk label P01; yang terpotong memakai sidik, bentuk lama dipotong buta", () => {
  assert.equal(consentAnswerKey(APPROVAL, questionKey(Q1_LABEL)), BACKEND_Q1_KEY); // kunci frontend untuk label pertama sama dengan backend
  assert.equal(consentAnswerKey(APPROVAL, questionKey(Q2_LABEL)), BACKEND_Q2_KEY);
  assert.equal(legacyConsentAnswerKey(APPROVAL, questionKey(Q2_LABEL)), BACKEND_Q2_LEGACY_KEY); // kunci bentuk lama sama dengan backend
  assert.equal(BACKEND_Q2_KEY.length, 200); // panjang kunci dibatasi 200
  assert.equal(fnv1a32Hex("abc"), "1a47e90b", "vektor uji FNV-1a 32 bit baku"); // vektor uji hash FNV-1a baku
  assert.ok(BACKEND_Q1_KEY.startsWith(CONSENT_ANSWER_PREFIX)); // kunci memakai awalan consent
});

// Tes: jawaban persetujuan ditulis dengan kunci terikat persetujuan ini, bukan ke bank umum.
test("kartu: jawaban pertanyaan persetujuan ditulis dengan kunci terikat persetujuan ini, bukan ke bank umum (H1)", () => {
  const rows = answersToRows([Q1, Q2], { [Q1.key]: Q1_OPTION, [Q2.key]: "YES" }, APPROVAL); // tulis dua jawaban persetujuan
  assert.deepEqual(rows, [ // baris yang ditulis memakai kunci backend
    { question_key: BACKEND_Q1_KEY, question_label: Q1_LABEL, answer: Q1_OPTION },
    { question_key: BACKEND_Q2_KEY, question_label: Q2_LABEL, answer: "YES" },
  ]);
  for (const r of rows) assert.ok(r.question_key.length <= 200); // semua kunci dalam batas 200 karakter
});

// Tes: pertanyaan biasa dan opt-in pemasaran tetap di bank umum; tanpa id persetujuan semuanya bank umum.
test("kartu: pertanyaan biasa dan opt-in pemasaran tetap di bank umum; tanpa approvalId semuanya bank umum", () => {
  const promo: PendingQuestion = { key: "saya setuju menerima newsletter", label: "Saya setuju menerima newsletter", kind: "check" }; // pertanyaan opt-in newsletter
  const rows = answersToRows([CITY, RELOCATE, promo], { "kota domisili": "Yogyakarta", "bersedia relokasi": "No", [promo.key]: "No" }, APPROVAL); // tulis tiga jawaban
  assert.deepEqual(
    rows.map((r) => r.question_key),
    ["kota domisili", "bersedia relokasi", "saya setuju menerima newsletter"]
  );
  assert.deepEqual(answersToRows([Q1], { [Q1.key]: Q1_OPTION }).map((r) => r.question_key), [Q1.key]); // tanpa id persetujuan: kunci biasa
  assert.equal(isConsentAnswerLabel(Q1_LABEL), true); // label persetujuan data dikenali
  assert.equal(isConsentAnswerLabel("Kota Domisili"), false);
  assert.equal(isConsentAnswerLabel("Saya setuju menerima newsletter"), false); // opt-in pemasaran bukan persetujuan data
});

// Tes: persetujuan lain mendapat kunci lain, jadi jawaban satu lamaran tidak terbaca untuk lamaran lain.
test("persetujuan lain mendapat kunci lain: jawaban persetujuan satu lamaran tidak ditemukan untuk lamaran lain", () => {
  const other = "0a0a0a0a-0b0b-4c0c-8d0d-0e0e0e0e0e0e";
  const [mine] = answersToRows([Q1], { [Q1.key]: Q1_OPTION }, APPROVAL); // kunci untuk persetujuan ini
  const [theirs] = answersToRows([Q1], { [Q1.key]: Q1_OPTION }, other);
  assert.notEqual(mine.question_key, theirs.question_key); // kunci untuk persetujuan lain berbeda
  assert.ok(mine.question_key.includes(APPROVAL) && theirs.question_key.includes(other)); // masing-masing memuat id persetujuannya
});

// ---- penjaga pengulangan ----

const RAN_AT = "2026-11-30T10:32:46Z"; // waktu percobaan agen terakhir
const row = (question_key: string, answer: string, updated_at: string | null) => ({ question_key, answer, updated_at }); // helper: baris jawaban tersimpan dengan waktu ubah

// Tes: jawaban terikat tersimpan sebelum percobaan tetapi pertanyaan tetap ditanyakan, jadi ditandai macet.
test("answeredButStillAsked: persetujuan yang jawabannya terikat tersimpan sebelum percobaan, tetap ditanyakan, ditandai", () => {
  const out = answeredButStillAsked([Q1, Q2], [row(BACKEND_Q1_KEY, Q1_OPTION, "2026-11-30T10:26:02Z"), row(BACKEND_Q2_LEGACY_KEY, "YES", "2026-11-30T10:26:02Z")], { // dua jawaban: bentuk kunci baru dan bentuk lama yang dipotong
    approvalId: APPROVAL,
    ranAt: RAN_AT,
  });
  assert.deepEqual([...out].sort(), [Q1.key, Q2.key].sort(), "bentuk kunci baru (Q1) dan lama yang dipotong 200 (Q2) sama-sama dikenali"); // kedua bentuk kunci dikenali
  const both = answeredButStillAsked([Q2], [row(BACKEND_Q2_KEY, "YES", "2026-11-30T10:26:02Z")], { approvalId: APPROVAL, ranAt: RAN_AT }); // kunci baru untuk label kedua juga dikenali
  assert.deepEqual([...both], [Q2.key]);
});

// Tes: jawaban yang ditulis sesudah percobaan, tanpa waktu, atau tanpa waktu percobaan belum dianggap macet.
test("answeredButStillAsked: jawaban yang ditulis sesudah percobaan, tanpa waktu, atau tanpa waktu percobaan belum dianggap macet", () => {
  const ctx = { approvalId: APPROVAL, ranAt: RAN_AT };
  assert.equal(answeredButStillAsked([Q1], [row(BACKEND_Q1_KEY, Q1_OPTION, "2026-11-30T10:40:00Z")], ctx).size, 0, "baru dijawab, belum dijalankan ulang"); // baru dijawab, belum dijalankan ulang
  assert.equal(answeredButStillAsked([Q1], [row(BACKEND_Q1_KEY, Q1_OPTION, null)], ctx).size, 0); // tanpa waktu ubah: belum dianggap macet
  assert.equal(answeredButStillAsked([Q1], [row(BACKEND_Q1_KEY, "   ", "2026-11-30T10:26:02Z")], ctx).size, 0);
  assert.equal(answeredButStillAsked([Q1], [row(BACKEND_Q1_KEY, Q1_OPTION, "2026-11-30T10:26:02Z")], { approvalId: APPROVAL, ranAt: null }).size, 0); // tanpa waktu percobaan: belum dianggap macet
  assert.equal(answeredButStillAsked([Q1], null, ctx).size, 0); // tanpa baris jawaban: kosong
  assert.equal(answeredButStillAsked([Q1], [], ctx).size, 0);
});

// Tes: persetujuan hanya dihitung dari baris terikat persetujuan ini, bukan bank umum atau persetujuan lain.
test("answeredButStillAsked: persetujuan hanya dihitung dari baris terikat persetujuan ini, bukan bank umum atau persetujuan lain", () => {
  const ctx = { approvalId: APPROVAL, ranAt: RAN_AT };
  const general = [row(Q1.key, Q1_OPTION, "2026-11-30T10:28:54Z"), row(Q2.key, "YES", "2026-11-30T10:26:17Z")]; // baris bank umum
  assert.equal(answeredButStillAsked([Q1, Q2], general, ctx).size, 0, "baris bank umum tidak membuktikan jawaban untuk persetujuan ini"); // tidak membuktikan jawaban untuk persetujuan ini
  const otherApproval = "0a0a0a0a-0b0b-4c0c-8d0d-0e0e0e0e0e0e";
  const scopedElsewhere = [row(consentAnswerKey(otherApproval, Q1.key), Q1_OPTION, "2026-11-30T10:26:02Z")]; // baris terikat ke persetujuan lain
  assert.equal(answeredButStillAsked([Q1], scopedElsewhere, ctx).size, 0); // tidak dihitung
});

// Tes: pertanyaan biasa dihitung dari bank umum; pilihan harus salah satu pilihan formulir.
test("answeredButStillAsked: pertanyaan biasa dihitung dari bank umum, pilihan harus salah satu pilihan formulir", () => {
  const ctx = { approvalId: APPROVAL, ranAt: RAN_AT };
  const saved = [row("kota domisili", "Yogyakarta", "2026-11-30T10:00:00Z"), row("bersedia relokasi", "Ya, bersedia", "2026-11-30T10:00:00Z")]; // dua jawaban tersimpan di bank umum
  const out = answeredButStillAsked([CITY, RELOCATE], saved, ctx); // hitung yang sudah dijawab tetapi masih ditanyakan
  assert.deepEqual([...out], ["kota domisili"], "jawaban yang tidak cocok dengan pilihan perlu dikoreksi pengguna, bukan macet"); // hanya kota; jawaban relokasi tidak cocok dengan pilihan formulir sehingga perlu dikoreksi
  const kinds: PendingQuestion[] = [
    { key: "kata sandi", label: "Kata sandi", kind: "secret_skip" },
    { key: "unggah cv", label: "Unggah CV secara manual", kind: "file" },
  ];
  assert.equal(answeredButStillAsked(kinds, [row("kata sandi", "x", "2026-11-30T10:00:00Z"), row("unggah cv", "x", "2026-11-30T10:00:00Z")], ctx).size, 0); // pertanyaan rahasia atau berkas tidak dihitung
});

// Tes alur lengkap dari log: pertanyaan yang dijawab sebelum percobaan terakhir muncul sebagai sudah tersimpan.
test("alur P01 dari log: pertanyaan dari application_logs yang dijawab sebelum percobaan terakhir muncul sebagai sudah tersimpan", () => {
  // details.questions seperti yang ditulis backend (key = questionKey(label), label dipotong 300 dan 150).
  const questions = parseQuestions({ // pertanyaan dari log seperti yang ditulis backend
    questions: [
      { key: Q1.key, label: Q1_LABEL, kind: "radio", options: [Q1_OPTION], required: true },
      { key: Q2.key, label: Q2_LABEL, kind: "radio", options: ["YES", "NO"], required: true },
    ],
  });
  assert.equal(questions.length, 2); // dua pertanyaan terbaca
  // Pengguna menjawab di kartu, simpanan memakai answersToRows(..., approvalId) lalu agen berjalan lagi dan melaporkan hal yang sama.
  const written = answersToRows(questions, { [Q1.key]: Q1_OPTION, [Q2.key]: "YES" }, APPROVAL).map((r) => row(r.question_key, r.answer, "2026-11-30T10:28:54Z")); // jawaban tertulis lewat answersToRows dengan waktu tetap
  assert.equal(answeredButStillAsked(questions, written, { approvalId: APPROVAL, ranAt: "2026-11-30T10:29:49Z" }).size, 2); // percobaan lebih baru dari jawaban: keduanya macet
  assert.equal(answeredButStillAsked(questions, written, { approvalId: APPROVAL, ranAt: "2026-11-30T10:27:00Z" }).size, 0, "percobaan lebih dulu dari jawaban: masih boleh dijawab"); // percobaan lebih dulu dari jawaban: belum macet
});

// ---- bentuk kode ----

// Tes pembaca-source: AgentQuestions memakai kalimat penjelasan dan tanpa isian atau tombol jalankan ulang untuk pertanyaan yang sudah dijawab.
test("AgentQuestions: penjaga pengulangan memakai kalimat penjelasan, tanpa isian atau tombol jalankan ulang untuk pertanyaan yang sudah dijawab (UAT-055: hanya Ubah jawaban yang membuka isian lagi)", () => {
  assert.equal(
    ANSWER_SAVED_NOT_FILLED_TEXT,
    "Jawabanmu sudah tersimpan, tetapi kolom ini belum bisa diisi otomatis. Isi langsung di halaman lalu kirim."
  );
  const src = read("../src/components/AgentQuestions.tsx"); // source komponen pertanyaan
  assert.match(src, /answeredButStillAsked\(questions, saved\.rows, \{ approvalId, ranAt: row\?\.logged_at \}\)/); // wajib: penjaga dipanggil dengan id persetujuan dan waktu percobaan
  assert.match(src, /answersToRows\(questions, answers, approvalId\)/); // wajib: jawaban ditulis dengan id persetujuan
  assert.match(src, /data-testid="agent-answered-not-filled"/); // wajib: penanda testid kartu penjelasan
  assert.match(src, /\{ANSWER_SAVED_NOT_FILLED_TEXT\}/);
  // Semua pertanyaan sudah dijawab: hanya kartu penjelasan, tanpa QuestionForm dan tombol "Simpan jawaban ...".
  // UAT-055: tombol Ubah jawaban (onEdit) membuka isian lagi atas pilihan pengguna; tanpa pilihan itu tetap hanya kartu penjelasan.
  assert.match(src, /if \(open\.length === 0\) return <SelfFillCard questions=\{selfFill\} uploads=\{uploads\} answered=\{answered\} onEdit=\{startEditing\} \/>;/); // wajib: bila semua terjawab hanya kartu isi sendiri
  assert.match(src, /partitionAnswered\(questions, answeredKeys, editing\)/); // wajib: pertanyaan dipisah terjawab dan terbuka
  assert.doesNotMatch(src, /—/);
});

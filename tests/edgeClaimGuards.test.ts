import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  correctionNote,
  findClaimViolations,
  removalWarnings,
  removeViolatingSentences,
  rewriteLetterClaims,
  sanitizeStrategyNotes,
  type ClaimKnowledge,
} from "../supabase/functions/_shared/letter-claims.ts";
import { buildClaimFacts, claimGuardRules, educationPromptLines, languagePromptLines, withCanonicalAchievementYears } from "../supabase/functions/_shared/claim-guards.ts";
import { buildAchievementLines } from "../supabase/functions/_shared/profile-context.ts";

// STATUS UAT-060: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
// STATUS UAT-025: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
// STATUS BL-025: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
/**
 * REQ-071 G1 di Edge Function generate-application (draf "Lamar dengan AI": surat dan strategi). Fungsinya berjalan di Deno dan tidak
 * bisa dijalankan di sini, jadi modul murninya dites langsung dan index.ts diperiksa lewat teks sumber. Fixture: baris production
 * pengguna uji (tests/fixtures/g1-honesty-rows.json, salinan backend/tests/fixtures), teks strategi Grab apa adanya.
 * Salinan claim-guards.ts yang identik dengan backend diperiksa di backend/tests/claim-guards.test.ts.
 */
const fx = JSON.parse(readFileSync(new URL("./fixtures/g1-honesty-rows.json", import.meta.url), "utf8"));
const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");

const claimFacts = buildClaimFacts({ skills: fx.skills, education: fx.education, achievements: fx.achievements });
const knowledge: ClaimKnowledge = {
  claimMonths: 36,
  titles: ["Web 3 Developer", "Freelance Full-Stack Developer", "Intern [GIP] - Tech Engineering"],
  knownText: "Budi Uji\nYogyakarta\nGrab\nPOS KebayaOma\nBaliola\nUniversitas Kristen Duta Wacana",
  claimFacts,
};
const LETTER = (extra: string) =>
  `Dear Hiring Team,\n\nI am writing to apply for the Intern [GIP] - Tech Engineering position at Grab. I have built full-stack products and I enjoy writing tested code.\n\nAs a Freelance Full-Stack Developer at POS KebayaOma, I built a tablet POS PWA. ${extra}\n\nI would welcome the chance to discuss how I can contribute to your team.\n\nSincerely,\nBudi Uji`;

test("UAT-060: surat dengan 'fluent in English and Indonesian' (English 3 dari 5) ditulis ulang sesuai tingkat, tanpa pelanggaran tersisa", () => {
  const letter = LETTER("I am fluent in English and Indonesian.");
  assert.deepEqual(findClaimViolations(letter, knowledge).map((v) => v.code), ["language:english:fluent"]);
  const fixed = rewriteLetterClaims(letter, knowledge);
  assert.match(fixed, /I am fluent in Indonesian and comfortable working in English\./);
  assert.deepEqual(findClaimViolations(fixed, knowledge), []);
  // Paragraf dan kalimat lain tidak berubah.
  assert.equal(fixed.replace("I am fluent in Indonesian and comfortable working in English.", "I am fluent in English and Indonesian."), letter);
});

test("UAT-060: klaim bahasa yang tidak bisa ditulis ulang ditandai dan kalimatnya dibuang dari surat", () => {
  const letter = LETTER("My English is fluent and I speak French natively.");
  const v = findClaimViolations(rewriteLetterClaims(letter, knowledge), knowledge);
  assert.ok(v.some((x) => x.kind === "language_level"));
  const cleaned = removeViolatingSentences(letter, v);
  assert.doesNotMatch(cleaned, /French|fluent/);
  assert.match(cleaned, /^Dear Hiring Team,\n\nI am writing/);
});

test("BL-025: 'ICIC-APTIKOM, 2025' di surat ditandai (tahun profil 2026); baris prompt memakai 2026", () => {
  for (const s of fx.bl025.wrongYearLetterSentences) {
    const v = findClaimViolations(LETTER(s), knowledge);
    assert.deepEqual(v.map((x) => x.code), ["achievement_year:icic aptikom:2025"], s);
    assert.deepEqual(removalWarnings(v)[0].kind, "achievement_year");
  }
  for (const s of fx.bl025.correctLetterSentences) assert.deepEqual(findClaimViolations(LETTER(s), knowledge), [], s);
  const line = (rows: unknown) => buildAchievementLines(rows).find((l) => l.includes("Applicant-Centered"));
  assert.match(line(fx.achievements) as string, /ICIC-APTIKOM, 2025\)$/, "akar masalah: tanggal isian");
  assert.match(line(withCanonicalAchievementYears(fx.achievements)) as string, /ICIC-APTIKOM, 2026\)$/);
});

test("UAT-025: IPK syarat lowongan ditulis sebagai milik kandidat ditandai; IPK profil 3.79 lolos", () => {
  assert.deepEqual(findClaimViolations(LETTER("My GPA is 3.25."), knowledge).map((v) => v.code), ["gpa:3.25"]);
  assert.deepEqual(findClaimViolations(LETTER("My GPA is 3.79/4.00 and I am a final-year student."), knowledge), []);
});

test("UAT-025: strategi asli Grab ('IPK minimal 3.25 ... karena tidak ada di profil') dibersihkan, kalimat lain utuh", () => {
  const notes = fx.uat025.aiNotes as string;
  const r = sanitizeStrategyNotes(notes, claimFacts);
  assert.deepEqual(r.removed.map((v) => v.code), ["missing_fact:gpa"]);
  assert.doesNotMatch(r.text, /3\.25|tidak ada di profil/);
  assert.match(r.text, /^Kekuatan utama Budi adalah pengalaman full-stack nyata/);
  assert.match(r.text, /Siapkan juga jawaban tentang DSA, concurrency, dan CI\/CD untuk tahap wawancara teknis\.$/);
  // Tanpa fakta (data tidak tersedia) atau tanpa pendidikan di profil, strategi tidak diubah.
  assert.equal(sanitizeStrategyNotes(notes, null).text, notes);
  assert.equal(sanitizeStrategyNotes(notes, { gpa: [], hasEducation: false, languages: [], achievements: [] }).text, notes);
  assert.equal(sanitizeStrategyNotes("", claimFacts).text, "");
});

test("strategi: klaim bahasa berlebih ditulis ulang bila bentuknya sederhana, selain itu kalimatnya dibuang; kalimat bersih tidak disentuh", () => {
  assert.equal(
    sanitizeStrategyNotes("Saya fasih berbahasa Inggris dan Indonesia. Siapkan portofolio.", claimFacts).text,
    "Saya fasih berbahasa Indonesia dan nyaman bekerja dalam bahasa Inggris. Siapkan portofolio.",
  );
  assert.equal(sanitizeStrategyNotes("Budi fasih berbahasa Inggris dan Indonesia. Siapkan portofolio.", claimFacts).text, "Siapkan portofolio.");
  assert.equal(sanitizeStrategyNotes("Siapkan portofolio. Pelajari produk Grab.", claimFacts).text, "Siapkan portofolio. Pelajari produk Grab.");
});

test("pesan koreksi untuk percobaan ulang dan peringatan penghapusan memuat jenis klaim baru", () => {
  const v = findClaimViolations(LETTER("I am fluent in English. My GPA is 3.25. I published at ICIC-APTIKOM in 2025."), knowledge);
  assert.deepEqual(v.map((x) => x.kind).sort(), ["achievement_year", "gpa", "language_level"]);
  const note = correctionNote(v, knowledge);
  assert.match(note, /claims a language proficiency/);
  assert.match(note, /states the GPA "3\.25"/);
  assert.match(note, /differs from the year in the candidate data/);
  assert.match(note, /describe language skills only at the listed levels/);
  assert.deepEqual(removalWarnings(v).map((w) => w.kind).sort(), ["achievement_year", "gpa", "language_level"]);
});

test("prompt: bahasa dengan tingkat, pendidikan dengan IPK, dan aturan klaim", () => {
  assert.match(languagePromptLines(claimFacts.languages).join("\n"), /- English: 3 \(working proficiency \(intermediate\)\)/);
  assert.deepEqual(educationPromptLines(fx.education), [
    "- B.Sc. in Information Systems, Universitas Kristen Duta Wacana (UKDW), 2023 to present, currently studying, GPA 3.79/4.00",
  ]);
  const rules = claimGuardRules(claimFacts).join("\n");
  assert.match(rules, /only for level 4-5/);
  assert.match(rules, /never say it is missing from the profile/);
});

test("index.ts: data bahasa, pendidikan (IPK), dan deskripsi tahun dibaca; penjaga dipasang pada surat dan strategi", () => {
  assert.match(src, /admin\.from\("user_skills"\)\.select\("name, category, proficiency_level"\)/);
  assert.match(src, /\.select\("degree, field_of_study, institution, start_year, end_year, is_current, gpa, max_gpa"\)/);
  assert.match(src, /const claimFacts = buildClaimFacts\(\{ skills, education, achievements: achievementRows \}\)/);
  // pendidikan dan bahasa masuk blok CANDIDATE, aturan klaim masuk GROUNDING RULES
  assert.match(src, /\$\{workList \|\| "-"\}\$\{achievementSection\}\$\{claimSection\}/);
  assert.match(src, /\.\.\.claimRules\]/);
  // surat: ditulis ulang sebelum diperiksa, juga untuk hasil percobaan ulang
  const rewriteAt = src.indexOf("rewriteLetterClaims(parsed.coverLetter");
  const checkAt = src.indexOf("let claimViolations = findClaimViolations");
  assert.ok(rewriteAt > 0 && rewriteAt < checkAt, "tulis ulang bahasa sebelum findClaimViolations");
  assert.match(src, /const retryLetter = rewriteLetterClaims\(retryVerdict\.text, claimKnowledge\)/);
  // strategi: dibersihkan sebelum disimpan sebagai ai_notes dan optimizedCV.summary
  const strategyAt = src.indexOf("sanitizeStrategyNotes(");
  assert.ok(strategyAt > checkAt && strategyAt < src.indexOf("const aiNotes = ["), "strategi dibersihkan sebelum ai_notes disusun");
  assert.match(src, /optimizedCV: \{ summary: parsed\.aiNotes \?\? ""/);
  // aiNotes di skema JSON dilarang menyebut data profil "tidak ada" dan menjadikan syarat lowongan fakta kandidat
  assert.match(src, /never say that something listed above is missing from the profile/);
});

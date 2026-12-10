// Menguji penjaga klaim surat lamaran di Edge Function generate-application: supabase/functions/_shared/letter-claims.ts (bahasa, IPK, tahun pencapaian)
// dan claim-guards/profile-context, memakai fixture baris pengguna uji dan teks index.ts. Jenis: unit + pembaca teks (Edge Function berjalan di Deno).
// Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk validator pasca-LLM + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca fixture dan source sebagai teks
import {  // pencari pelanggaran, penulis ulang, dan pembersih strategi
  correctionNote,
  findClaimViolations,
  removalWarnings,
  removeViolatingSentences,
  rewriteLetterClaims,
  sanitizeStrategyNotes,
  type ClaimKnowledge,
} from "../supabase/functions/_shared/letter-claims.ts";
import { buildClaimFacts, claimGuardRules, educationPromptLines, languagePromptLines, withCanonicalAchievementYears } from "../supabase/functions/_shared/claim-guards.ts";  // pembuat fakta klaim dan baris prompt
import { buildAchievementLines } from "../supabase/functions/_shared/profile-context.ts";  // pembuat baris pencapaian

// STATUS UAT-060: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
// STATUS UAT-025: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
// STATUS BL-025: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
/**
 * REQ-071 G1 di Edge Function generate-application (draf "Lamar dengan AI": surat dan strategi). Fungsinya berjalan di Deno dan tidak
 * bisa dijalankan di sini, jadi modul murninya dites langsung dan index.ts diperiksa lewat teks sumber. Fixture: baris production
 * pengguna uji (tests/fixtures/g1-honesty-rows.json, salinan backend/tests/fixtures), teks strategi Grab apa adanya.
 * Salinan claim-guards.ts yang identik dengan backend diperiksa di backend/tests/claim-guards.test.ts.
 */
const fx = JSON.parse(readFileSync(new URL("./fixtures/g1-honesty-rows.json", import.meta.url), "utf8"));  // baca fixture baris pengguna uji
const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");  // baca source index.ts Edge Function

const claimFacts = buildClaimFacts({ skills: fx.skills, education: fx.education, achievements: fx.achievements });  // fakta klaim dari profil fixture
const knowledge: ClaimKnowledge = {  // pengetahuan penjaga: bulan, judul, teks dikenal
  claimMonths: 36,
  titles: ["Web 3 Developer", "Freelance Full-Stack Developer", "Intern [GIP] - Tech Engineering"],
  knownText: "Budi Uji\nYogyakarta\nGrab\nPOS KebayaOma\nBaliola\nUniversitas Kristen Duta Wacana",
  claimFacts,
};
const LETTER = (extra: string) =>  // helper: susun surat contoh dengan satu kalimat tambahan
  `Dear Hiring Team,\n\nI am writing to apply for the Intern [GIP] - Tech Engineering position at Grab. I have built full-stack products and I enjoy writing tested code.\n\nAs a Freelance Full-Stack Developer at POS KebayaOma, I built a tablet POS PWA. ${extra}\n\nI would welcome the chance to discuss how I can contribute to your team.\n\nSincerely,\nBudi Uji`;

// Surat dengan "fluent" pada bahasa tingkat 3 ditulis ulang menjadi klaim yang sesuai.
test("UAT-060: surat dengan 'fluent in English and Indonesian' (English 3 dari 5) ditulis ulang sesuai tingkat, tanpa pelanggaran tersisa", () => {
  const letter = LETTER("I am fluent in English and Indonesian.");  // surat dengan klaim fasih
  assert.deepEqual(findClaimViolations(letter, knowledge).map((v) => v.code), ["language:english:fluent"]);  // pelanggaran bahasa terdeteksi
  const fixed = rewriteLetterClaims(letter, knowledge);  // tulis ulang
  assert.match(fixed, /I am fluent in Indonesian and comfortable working in English\./);  // kalimat diganti
  assert.deepEqual(findClaimViolations(fixed, knowledge), []);  // tidak ada pelanggaran lagi
  // Paragraf dan kalimat lain tidak berubah.
  assert.equal(fixed.replace("I am fluent in Indonesian and comfortable working in English.", "I am fluent in English and Indonesian."), letter);  // paragraf lain tidak berubah
});

// Klaim bahasa yang tidak bisa ditulis ulang ditandai dan kalimatnya dibuang.
test("UAT-060: klaim bahasa yang tidak bisa ditulis ulang ditandai dan kalimatnya dibuang dari surat", () => {
  const letter = LETTER("My English is fluent and I speak French natively.");  // surat dengan klaim tak bisa ditulis ulang
  const v = findClaimViolations(rewriteLetterClaims(letter, knowledge), knowledge);  // cari pelanggaran
  assert.ok(v.some((x) => x.kind === "language_level"));  // jenis tingkat bahasa
  const cleaned = removeViolatingSentences(letter, v);  // buang kalimat pelanggar
  assert.doesNotMatch(cleaned, /French|fluent/);  // kalimat bermasalah hilang
  assert.match(cleaned, /^Dear Hiring Team,\n\nI am writing/);  // awal surat utuh
});

// Tahun pencapaian di surat yang beda dari profil ditandai; baris prompt memakai tahun yang benar.
test("BL-025: 'ICIC-APTIKOM, 2025' di surat ditandai (tahun profil 2026); baris prompt memakai 2026", () => {
  for (const s of fx.bl025.wrongYearLetterSentences) {  // tiap kalimat tahun salah
    const v = findClaimViolations(LETTER(s), knowledge);  // cari pelanggaran
    assert.deepEqual(v.map((x) => x.code), ["achievement_year:icic aptikom:2025"], s);  // kode pelanggaran tahun
    assert.deepEqual(removalWarnings(v)[0].kind, "achievement_year");  // jenis peringatan
  }
  for (const s of fx.bl025.correctLetterSentences) assert.deepEqual(findClaimViolations(LETTER(s), knowledge), [], s);  // kalimat benar tidak ditandai
  const line = (rows: unknown) => buildAchievementLines(rows).find((l) => l.includes("Applicant-Centered"));  // helper baris pencapaian
  assert.match(line(fx.achievements) as string, /ICIC-APTIKOM, 2025\)$/, "akar masalah: tanggal isian");  // akar masalah: tanggal mentah
  assert.match(line(withCanonicalAchievementYears(fx.achievements)) as string, /ICIC-APTIKOM, 2026\)$/);  // tahun dikoreksi
});

// IPK syarat lowongan yang ditulis sebagai milik kandidat ditandai; IPK profil lolos.
test("UAT-025: IPK syarat lowongan ditulis sebagai milik kandidat ditandai; IPK profil 3.79 lolos", () => {
  assert.deepEqual(findClaimViolations(LETTER("My GPA is 3.25."), knowledge).map((v) => v.code), ["gpa:3.25"]);  // IPK salah
  assert.deepEqual(findClaimViolations(LETTER("My GPA is 3.79/4.00 and I am a final-year student."), knowledge), []);  // IPK profil benar
});

// Strategi asli yang menyebut IPK tidak ada di profil dibersihkan.
test("UAT-025: strategi asli Grab ('IPK minimal 3.25 ... karena tidak ada di profil') dibersihkan, kalimat lain utuh", () => {
  const notes = fx.uat025.aiNotes as string;  // catatan strategi dari fixture
  const r = sanitizeStrategyNotes(notes, claimFacts);  // bersihkan
  assert.deepEqual(r.removed.map((v) => v.code), ["missing_fact:gpa"]);  // fakta yang hilang dibuang
  assert.doesNotMatch(r.text, /3\.25|tidak ada di profil/);  // teks syarat IPK hilang
  assert.match(r.text, /^Kekuatan utama Budi adalah pengalaman full-stack nyata/);  // awal strategi utuh
  assert.match(r.text, /Siapkan juga jawaban tentang DSA, concurrency, dan CI\/CD untuk tahap wawancara teknis\.$/);  // saran lain tetap
  // Tanpa fakta (data tidak tersedia) atau tanpa pendidikan di profil, strategi tidak diubah.
  assert.equal(sanitizeStrategyNotes(notes, null).text, notes);  // tanpa fakta: tidak berubah
  assert.equal(sanitizeStrategyNotes(notes, { gpa: [], hasEducation: false, languages: [], achievements: [] }).text, notes);  // tanpa pendidikan: tidak berubah
  assert.equal(sanitizeStrategyNotes("", claimFacts).text, "");  // kosong tetap kosong
});

// Strategi: klaim bahasa berlebih ditulis ulang bila sederhana; selain itu kalimat dibuang.
test("strategi: klaim bahasa berlebih ditulis ulang bila bentuknya sederhana, selain itu kalimatnya dibuang; kalimat bersih tidak disentuh", () => {
  assert.equal(  // bentuk sederhana ditulis ulang
    sanitizeStrategyNotes("Saya fasih berbahasa Inggris dan Indonesia. Siapkan portofolio.", claimFacts).text,
    "Saya fasih berbahasa Indonesia dan nyaman bekerja dalam bahasa Inggris. Siapkan portofolio.",
  );
  assert.equal(sanitizeStrategyNotes("Budi fasih berbahasa Inggris dan Indonesia. Siapkan portofolio.", claimFacts).text, "Siapkan portofolio.");  // bentuk lain dibuang
  assert.equal(sanitizeStrategyNotes("Siapkan portofolio. Pelajari produk Grab.", claimFacts).text, "Siapkan portofolio. Pelajari produk Grab.");  // tanpa klaim: tidak berubah
});

// Pesan koreksi percobaan ulang dan peringatan penghapusan memuat jenis klaim baru.
test("pesan koreksi untuk percobaan ulang dan peringatan penghapusan memuat jenis klaim baru", () => {
  const v = findClaimViolations(LETTER("I am fluent in English. My GPA is 3.25. I published at ICIC-APTIKOM in 2025."), knowledge);  // surat dengan tiga klaim bermasalah
  assert.deepEqual(v.map((x) => x.kind).sort(), ["achievement_year", "gpa", "language_level"]);  // jenis pelanggaran
  const note = correctionNote(v, knowledge);  // pesan koreksi
  assert.match(note, /claims a language proficiency/);  // menyebut tingkat bahasa
  assert.match(note, /states the GPA "3\.25"/);  // menyebut IPK
  assert.match(note, /differs from the year in the candidate data/);  // menyebut tahun
  assert.match(note, /describe language skills only at the listed levels/);  // menyebut aturan tingkat bahasa
  assert.deepEqual(removalWarnings(v).map((w) => w.kind).sort(), ["achievement_year", "gpa", "language_level"]);  // peringatan penghapusan
});

// Prompt: bahasa dengan tingkat, pendidikan dengan IPK, dan aturan klaim.
test("prompt: bahasa dengan tingkat, pendidikan dengan IPK, dan aturan klaim", () => {
  assert.match(languagePromptLines(claimFacts.languages).join("\n"), /- English: 3 \(working proficiency \(intermediate\)\)/);  // baris bahasa
  assert.deepEqual(educationPromptLines(fx.education), [  // baris pendidikan
    "- B.Sc. in Information Systems, Universitas Kristen Duta Wacana (UKDW), 2023 to present, currently studying, GPA 3.79/4.00",
  ]);
  const rules = claimGuardRules(claimFacts).join("\n");  // aturan klaim
  assert.match(rules, /only for level 4-5/);  // aturan tingkat 4-5
  assert.match(rules, /never say it is missing from the profile/);  // aturan jangan bilang tidak ada di profil
});

// index.ts: data bahasa, pendidikan, dan deskripsi tahun dibaca; penjaga dipasang pada urutan yang benar.
test("index.ts: data bahasa, pendidikan (IPK), dan deskripsi tahun dibaca; penjaga dipasang pada surat dan strategi", () => {
  assert.match(src, /admin\.from\("user_skills"\)\.select\("name, category, proficiency_level"\)/);  // membaca skill bahasa
  assert.match(src, /\.select\("degree, field_of_study, institution, start_year, end_year, is_current, gpa, max_gpa"\)/);  // membaca pendidikan
  assert.match(src, /const claimFacts = buildClaimFacts\(\{ skills, education, achievements: achievementRows \}\)/);  // fakta klaim dibangun
  // pendidikan dan bahasa masuk blok CANDIDATE, aturan klaim masuk GROUNDING RULES
  assert.match(src, /\$\{workList \|\| "-"\}\$\{achievementSection\}\$\{claimSection\}/);  // prompt memuat bagian klaim
  assert.match(src, /\.\.\.claimRules\]/);  // aturan klaim masuk
  // surat: ditulis ulang sebelum diperiksa, juga untuk hasil percobaan ulang
  const rewriteAt = src.indexOf("rewriteLetterClaims(parsed.coverLetter");  // posisi tulis ulang surat
  const checkAt = src.indexOf("let claimViolations = findClaimViolations");  // posisi pemeriksaan
  assert.ok(rewriteAt > 0 && rewriteAt < checkAt, "tulis ulang bahasa sebelum findClaimViolations");  // tulis ulang mendahului pemeriksaan
  assert.match(src, /const retryLetter = rewriteLetterClaims\(retryVerdict\.text, claimKnowledge\)/);  // hasil percobaan ulang juga ditulis ulang
  // strategi: dibersihkan sebelum disimpan sebagai ai_notes dan optimizedCV.summary
  const strategyAt = src.indexOf("sanitizeStrategyNotes(");  // posisi pembersihan strategi
  assert.ok(strategyAt > checkAt && strategyAt < src.indexOf("const aiNotes = ["), "strategi dibersihkan sebelum ai_notes disusun");  // sesudah pemeriksaan surat
  assert.match(src, /optimizedCV: \{ summary: parsed\.aiNotes \?\? ""/);  // ringkasan CV memakai catatan bersih
  // aiNotes di skema JSON dilarang menyebut data profil "tidak ada" dan menjadikan syarat lowongan fakta kandidat
  assert.match(src, /never say that something listed above is missing from the profile/);  // skema JSON melarang klaim data tidak ada
});

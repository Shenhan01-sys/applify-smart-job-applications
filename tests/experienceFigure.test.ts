// Tes unit + pembaca-source untuk supabase/functions/_shared/experience-facts.ts, letter-claims.ts, experience-figure.ts, dan index.ts generate-application.
// Jalankan: node --test pada file tes ini. Konsep: surat lamaran dari AI harus memakai SATU angka lama pengalaman yang sama dengan profil pengguna (misalnya 3 tahun), tidak boleh menghitung sendiri '16 bulan'; penguji surat menandai dan menghapus kalimat yang melanggar.
// Bila penjaga dihapus: surat bisa menulis angka pengalaman berbeda dari jawaban formulir dan profil, sehingga pelamar tampak tidak konsisten.
// Padanan Laravel: unit test service penghitung dan validator isi surat, plus arch test pada controller.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source edge function untuk tes terakhir
import {
  computeExperienceFacts, // penghitung fakta pengalaman dan pembuat blok prompt
  experiencePromptBlock, // blok fakta pengalaman untuk prompt model
} from "../supabase/functions/_shared/experience-facts.ts";
import {
  correctionNote, // pembuat catatan koreksi untuk model
  findClaimViolations, // pencari klaim yang melanggar fakta
  removeViolatingSentences, // penghapus kalimat yang melanggar
  type ClaimKnowledge,
} from "../supabase/functions/_shared/letter-claims.ts";
import {
  experienceFigureRule, // aturan angka tunggal untuk prompt
  findExperienceMismatches, // pencari ketidaksesuaian angka pengalaman
  resolveDeclaredYears, // penentu tahun yang dideklarasikan pengguna
} from "../supabase/functions/_shared/experience-figure.ts";

/**
 * BL-017 (kambuh 3 Desember 2026), persetujuan Dealls cac42502 "QA Engineer [Internship for maternity leave]", PT Artra Intra
 * Teknologi. Surat menulis "I currently work as a Web 3 Developer, with 16 months (1 year 4 months) of technical experience."
 * sementara jawaban AI menulis "about 3 years" dan kolom aturan "3" (profiles.experience_years = 3; user_automation_settings
 * .years_of_experience = "0", yaitu belum diisi). Hans memastikan angka yang benar 3 tahun. Edge Function berjalan di Deno,
 * jadi modul murninya dites langsung dan index.ts diperiksa lewat teks sumber.
 */

const NOW = new Date("2026-12-03T12:00:00Z"); // waktu tetap agar tes deterministik

// work_experiences asli milik pengguna persetujuan itu (deskripsi dipotong).
// Baris riwayat kerja contoh milik satu pengguna (deskripsi dipotong); dipakai semua tes.
const ARTRA_ROWS = [
  { role_title: "Freelance Full-Stack Developer", company_name: "POS KebayaOma", start_date: "2026-07-01", end_date: null, is_current: true, description: "Tablet POS PWA (Next.js 16, TypeScript, Supabase) with QRIS" },
  { role_title: "Freelance Full-Stack Developer", company_name: "POS KebayaOma (paid MSME client)", start_date: "2026-07-01", end_date: null, is_current: true, description: "Tablet POS PWA (Next.js 16, TypeScript, Supabase) with QRIS" },
  { role_title: "Founder and CEO", company_name: "AMPERA (AetherSolar)", start_date: "2026-06-01", end_date: "2026-08-01", is_current: false, description: "PLN ICE Startup Competition 2026 Renewable-energy crowdfundi" },
  { role_title: "Web 3 Developer", company_name: "Baliola", start_date: "2026-02-01", end_date: null, is_current: true, description: "" },
  { role_title: "Lead Engineer", company_name: "MBG National Nutrition Program ERP", start_date: "2026-02-01", end_date: "2026-05-01", is_current: false, description: "Synapse Labs (national internship program) Led 6 engineers t" },
  { role_title: "Web3 Developer Intern", company_name: "Baliola (Web3 E-Signature)", start_date: "2026-02-01", end_date: "2026-08-01", is_current: false, description: "Owned the document-signing module: on-chain stamping, approv" },
  { role_title: "CEO & Founder", company_name: "AMPERA", start_date: "2026-01-01", end_date: null, is_current: true, description: "AMPERA is a DeEnFi renewable-energy crowdfunding layer (PLN" },
  { role_title: "Project Manager and Lead Developer", company_name: "AEGIS-ERP", start_date: "2026-01-01", end_date: "2026-05-01", is_current: false, description: "PKM-KI National Competition Led 4 members on an autonomous c" },
  { role_title: "Technical Team", company_name: "UKDW Blockchain Club", start_date: "2025-10-01", end_date: null, is_current: true, description: "" },
  { role_title: "Project Manager and Lead Developer", company_name: "SmartDev Academic LMS", start_date: "2025-08-01", end_date: "2025-12-01", is_current: false, description: "Software Engineering Course Led a 5-student team through the" },
  { role_title: "Teaching Assistant", company_name: "Department of Information Systems, UKDW", start_date: "2025-08-01", end_date: null, is_current: true, description: "Database Design and Systems (SQL, PL/SQL), second year; Web" },
  { role_title: "Student Staff - Marketing Office", company_name: "Universitas Kristen Duta Wacana", start_date: "2025-03-01", end_date: "2025-12-01", is_current: false, description: "" },
  { role_title: "Student Staff - Biro III", company_name: "Universitas Kristen Duta Wacana", start_date: "2024-08-01", end_date: "2024-12-01", is_current: false, description: "Manajemen Fasilitas dan Logistik Kampus" },
  { role_title: "Fitness Coach", company_name: "PF Gym & Fitness", start_date: "2023-12-01", end_date: "2025-12-01", is_current: false, description: "" },
];

const JOB = { jobTitle: "QA Engineer [Internship for maternity leave]", jobDescription: "QA Engineer [Internship for maternity leave] — PT Artra Intra Teknologi" }; // lowongan contoh

const ARTRA_LETTER_SENTENCE = "I currently work as a Web 3 Developer, with 16 months (1 year 4 months) of technical experience."; // kalimat surat yang bermasalah
const ARTRA_LETTER = [ // surat lengkap contoh yang memuat kalimat itu
  "Dear Hiring Team,",
  `I am applying for the QA Engineer internship at PT Artra Intra Teknologi. ${ARTRA_LETTER_SENTENCE}`,
  "At Baliola I test document-signing flows and write clear bug reports. I want to bring the same care to your QA team.",
  "Thank you for your time. I would welcome a conversation about the role.",
].join("\n\n");

const knowledge = (over: Partial<ClaimKnowledge> = {}): ClaimKnowledge => ({ // pembuat pengetahuan klaim (batas yang diketahui sistem)
  claimMonths: 36, // klaim pengalaman 36 bulan
  exactMonths: 36, // jumlah bulan tepat 36
  titles: ["Web 3 Developer", ...ARTRA_ROWS.map((r) => r.role_title), JOB.jobTitle], // daftar jabatan yang diketahui
  knownText: ["Hans Gunawan", "PT Artra Intra Teknologi", "Baliola", JOB.jobTitle, ...ARTRA_ROWS.map((r) => r.company_name)].join("\n"), // teks yang diketahui (nama, perusahaan)
  ...over,
});

// Tes penyebab: tanpa angka isian, hitungan peran teknis menghasilkan 16 bulan (1 tahun 4 bulan).
test("penyebab: tanpa angka isian, hitungan peran teknis pada baris Artra menghasilkan 16 bulan (1 tahun 4 bulan)", () => {
  const f = computeExperienceFacts(ARTRA_ROWS, { now: NOW, ...JOB }); // hitung fakta pengalaman
  assert.equal(f.technicalMonths, 16); // 16 bulan peran teknis
  assert.equal(f.basis, "technical"); // dasar hitungan: peran teknis
  assert.equal(f.claimMonths, 16); // klaim pengalaman 16 bulan
});

// Tes perbaikan: angka profil 3 tahun menjadi satu-satunya angka (36 bulan); angka pengaturan '0' dilewati.
test("perbaikan: profiles.experience_years = 3 menjadi satu-satunya angka (36 bulan), walau ada peran bertanggal; pengaturan '0' dilewati", () => {
  const f = computeExperienceFacts(ARTRA_ROWS, { now: NOW, ...JOB, settingsYears: "0", declaredYears: 3 }); // pengaturan '0' dan profil 3
  assert.equal(f.basis, "declared"); // dasar hitungan: deklarasi pengguna
  assert.equal(f.declaredYears, 3);
  assert.equal(f.claimMonths, 36); // klaim 36 bulan
  assert.deepEqual(resolveDeclaredYears("0", 3), { years: 3, source: "profile" }); // pemilih angka: pengaturan 0 dilewati, profil dipakai
});

// Tes: angka pengaturan yang positif menang atas profil; tanpa keduanya kembali ke hitungan peran.
test("angka pengaturan yang positif menang atas profil; tanpa keduanya kembali ke hitungan peran", () => {
  assert.equal(computeExperienceFacts(ARTRA_ROWS, { now: NOW, ...JOB, settingsYears: "4", declaredYears: 3 }).claimMonths, 48); // pengaturan 4 tahun mengalahkan profil 3 tahun
  const none = computeExperienceFacts(ARTRA_ROWS, { now: NOW, ...JOB, settingsYears: "0", declaredYears: 0 }); // keduanya nol
  assert.equal(none.basis, "technical"); // kembali ke hitungan peran teknis
  assert.equal(none.claimMonths, 16); // 16 bulan
});

// Tes prompt surat: hanya '3 years' yang muncul, tanpa hitungan bulan per jabatan, dengan aturan angka tunggal.
test("prompt surat: hanya '3 years' yang muncul, tanpa hitungan bulan per jabatan, dengan aturan angka tunggal", () => {
  const f = computeExperienceFacts(ARTRA_ROWS, { now: NOW, ...JOB, settingsYears: "0", declaredYears: 3 }); // fakta dengan angka profil 3
  const block = experiencePromptBlock(f); // blok prompt untuk model
  assert.match(block, /Total work experience: 3 years/); // memuat total 3 years
  assert.match(block, /write exactly "3 years": never in months/); // aturan: tulis persis '3 years', jangan dalam bulan
  assert.doesNotMatch(block, /16 months|13 months|1 year 4 months|\d+ months/, "tidak ada angka bulan yang bisa dikutip model"); // tidak ada angka bulan yang bisa dikutip model
  assert.match(block, /Web 3 Developer @ Baliola/, "jabatan dan perusahaan tetap tersedia sebagai fakta"); // jabatan dan perusahaan tetap tersedia sebagai fakta
  assert.match(block, /Do not write any other number of years or months of experience/);
  assert.match(experienceFigureRule(3), /exactly 3 years/); // aturan angka tunggal
});

// Tes penguji surat: kalimat '16 months (1 year 4 months)' melanggar angka profil 3 tahun; sebelumnya lolos karena di bawah batas.
test("penguji surat: kalimat Artra '16 months (1 year 4 months)' melanggar angka profil 3 tahun, sebelumnya lolos karena di bawah batas", () => {
  // perilaku lama (tanpa exactMonths): 16 bulan < batas 36, jadi lolos dan surat berbeda dari jawaban formulir
  assert.deepEqual(findClaimViolations(ARTRA_LETTER, knowledge({ exactMonths: undefined })).filter((v) => v.kind === "experience_duration"), []); // perilaku lama: tanpa batas tepat, tidak ada pelanggaran
  const found = findClaimViolations(ARTRA_LETTER, knowledge()).filter((v) => v.kind === "experience_duration"); // perilaku baru: dengan batas tepat 36 bulan
  assert.deepEqual(found.map((v) => v.claim), ["16 months", "1 year 4 months"]); // dua klaim dilaporkan
  assert.ok(found.every((v) => v.sentence === ARTRA_LETTER_SENTENCE)); // keduanya berasal dari kalimat bermasalah
  assert.match(found[0].message, /berbeda dari angka di profilmu \(3 years\)/); // pesan menyebut angka profil
});

// Tes: '3 years', 'tiga tahun', dan kalimat tanpa kata pengalaman tidak ikut ditandai.
test("penguji surat: '3 years', 'tiga tahun', dan kalimat tanpa kata pengalaman tidak ikut ditandai", () => {
  const ok = [ // kalimat yang harus lolos
    "I currently work as a Web 3 Developer, with 3 years of technical experience.",
    "Saya memiliki pengalaman sekitar tiga tahun di bidang pengembangan web.",
    "I have about 3 years of experience building software in Python, TypeScript, JavaScript, PHP, and C#.",
    "My 6-month internship at Baliola taught me to write reproducible bug reports.",
  ];
  for (const sentence of ok) assert.deepEqual(findClaimViolations(sentence, knowledge()).filter((v) => v.kind === "experience_duration"), [], sentence); // tidak ada pelanggaran durasi pengalaman
  assert.equal(findExperienceMismatches("I have 2 years of experience in QA.", 3).length, 1); // klaim 2 tahun terdeteksi menyimpang dari 3 tahun
});

// Tes alur Edge Function: peringatan ke model menyebut angka profil; kalimat yang salah dihapus dan sisanya tetap surat.
test("alur Edge: peringatan ke model menyebut angka profil; kalimat yang masih salah dihapus dan sisanya tetap surat", () => {
  const violations = findClaimViolations(ARTRA_LETTER, knowledge()); // cari pelanggaran
  const note = correctionNote(violations, knowledge()); // catatan koreksi untuk model
  assert.match(note, /states "16 months" of experience, but the candidate's profile states exactly 3 years/); // catatan menyebut klaim 16 bulan dan angka profil
  assert.match(note, /other than the verified figure/);
  const cleaned = removeViolatingSentences(ARTRA_LETTER, violations); // hapus kalimat yang melanggar
  assert.doesNotMatch(cleaned, /16 months/); // kalimat 16 bulan hilang
  assert.match(cleaned, /At Baliola I test document-signing flows/); // kalimat lain tetap
  assert.equal(findClaimViolations(cleaned, knowledge()).length, 0); // surat bersih tidak melanggar lagi
});

// Tes pembaca-source: index.ts memasang satu angka (pengaturan dan profil masuk fungsi hitung, aturan masuk prompt, batas tepat masuk penguji).
test("index.ts memasang satu angka: pengaturan dan profil masuk computeExperienceFacts, aturan angka tunggal masuk prompt, batas tepat masuk penguji", () => {
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // source edge function
  assert.match(src, /from\("user_automation_settings"\)\.select\("years_of_experience"\)/); // wajib: membaca years_of_experience dari pengaturan
  assert.match(src, /settingsYears: automation\?\.years_of_experience,\s*declaredYears: profile\?\.experience_years/); // wajib: pengaturan dan profil diteruskan ke penghitung
  assert.match(src, /import \{ experienceFigureRule \} from "\.\.\/_shared\/experience-figure\.ts"/); // wajib: import aturan angka tunggal
  assert.match(src, /claimFacts\.experience \?/);
  assert.match(src, /technical experience is separate/);
  assert.match(src, /\$\{achievementRule\}\$\{figureRule\}/);
  assert.match(src, /\.\.\.\(experience\.basis === "declared" \? \{ exactMonths: experience\.claimMonths \} : \{\}\)/); // wajib: batas tepat hanya dipakai bila dasar adalah deklarasi
});

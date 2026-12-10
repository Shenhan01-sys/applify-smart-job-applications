// Tes unit + pembaca-source untuk penjaga klaim surat lamaran di Edge Function: supabase/functions/_shared/experience-facts.ts, letter-claims.ts, personal-fact-questions.ts, dan generate-application/index.ts.
// Gagasannya: lama pengalaman dihitung oleh kode dari tanggal peran (bukan oleh model), lalu surat buatan model diperiksa agar tidak memuat durasi, jabatan, atau perusahaan yang tidak ada di profil.
// Jenisnya: unit test fungsi murni dan pembaca-source (regex pada teks index.ts, karena fungsi Deno tidak bisa dijalankan di sini). Jalankan: node --test pada file tes ini.
// Padanan Laravel: unit test service verifikator klaim (PHPUnit/Pest) dengan data provider untuk daftar kalimat yang benar dan salah.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EXPERIENCE_CLAIM_RULES,
  computeExperienceFacts,
  experiencePromptBlock,
  isTechnicalJob,
  isTechnicalRole,
  monthsLabelEn,
  monthsLabelId,
  parseDay,
} from "../supabase/functions/_shared/experience-facts.ts";
import {
  correctionNote,
  findClaimViolations,
  removalWarnings,
  removeViolatingSentences,
  type ClaimKnowledge,
} from "../supabase/functions/_shared/letter-claims.ts";
import {
  NEEDS_CHECK_LABEL,
  personalFactCategory,
  splitPersonalFactQuestions,
} from "../supabase/functions/_shared/personal-fact-questions.ts";

/**
 * Temuan E2E production 27 November 2026 (draf Coinbase Software Engineer Intern): surat menyebut kandidat "Web
 * Developer" dengan pengalaman "3 tahun". Profilnya di bawah ini persis daftar work_experiences di temuan itu.
 * Edge Function berjalan di Deno dan tidak bisa dijalankan di sini, jadi modul murninya dites langsung dan index.ts
 * diperiksa lewat teks sumber.
 */

const NOW = new Date("2026-11-27T05:00:00Z"); // waktu tetap agar hitungan bulan deterministik

const HANS_ROLES = [ // riwayat kerja contoh (fixture)
  { role_title: "Technical Team", company_name: "UKDW Blockchain Club", start_date: "2025-10-01", end_date: null, is_current: true, description: "Mengembangkan aplikasi blockchain kampus." },
  { role_title: "Web 3 Developer", company_name: "Baliola", start_date: "2026-02-01", end_date: null, is_current: true, description: "Membangun antarmuka dApp." },
  { role_title: "Freelance Full-Stack Developer", company_name: "POS KebayaOma", start_date: "2026-07-01", end_date: null, is_current: true, description: "Aplikasi kasir untuk butik." },
  { role_title: "Teaching Assistant", company_name: "UKDW", start_date: "2025-01-01", end_date: null, is_current: true, description: "Mendampingi praktikum mahasiswa." },
  { role_title: "Student Staff", company_name: "UKDW", start_date: "2025-02-01", end_date: "2025-08-31", is_current: false, description: "Membantu administrasi." },
  { role_title: "Fitness Coach", company_name: "Gym Sehat", start_date: "2023-12-01", end_date: "2025-12-01", is_current: false, description: "Melatih anggota gym." },
];

const COINBASE = { jobTitle: "Software Engineer Intern", jobDescription: "Build and test software for the exchange. TypeScript and React." }; // data lowongan teknis contoh
// Tanpa angka isian pengguna: hitungan dari tanggal peran. Dengan angka isian (BL-017): lihat bagian "satu angka" di bawah.
const facts = (over: Record<string, unknown> = {}) => // pembantu: hitung fakta pengalaman dengan opsi bawaan, boleh ditimpa
  computeExperienceFacts(HANS_ROLES, { now: NOW, ...COINBASE, ...over } as Parameters<typeof computeExperienceFacts>[1]);

// Prompt memisahkan total pengalaman yang dinyatakan pengguna dari pengalaman teknis.
test("UAT-064: prompt separates declared total and technical experience", () => {
  const block = experiencePromptBlock({ ...facts({ declaredYears: 3 }), verifiedDurations: { totalYears: 3, relevantYears: 1.3 } }); // blok prompt dari fakta dan durasi terverifikasi
  assert.match(block, /total work experience 3\.0 years/); // regex: total pengalaman
  assert.match(block, /technical experience 1\.3 years/); // regex: pengalaman teknis
  assert.doesNotMatch(block, /only duration you may state/); // regex: frasa pembatas lama tidak muncul
});

const knowledge = (claimMonths: number): ClaimKnowledge => ({ // pembuat pengetahuan klaim: batas bulan, jabatan sah, teks yang dikenal
  claimMonths, // batas bulan yang boleh diklaim
  titles: ["Web 3 Developer", ...HANS_ROLES.map((r) => r.role_title), "Software Engineer Intern"], // jabatan sah: dari profil ditambah jabatan lowongan
  knownText: [ // teks yang dikenal untuk nama perusahaan dan tempat
    "Hans Gunawan", "Yogyakarta", "Coinbase", "Software Engineer Intern", "Universitas Kristen Duta Wacana",
    ...HANS_ROLES.flatMap((r) => [r.company_name, r.role_title, r.description]),
  ].join("\n"),
});

// ---- 1. lama pengalaman dihitung di kode -------------------------------------------------------------

// Pengalaman teknis dihitung dari tanggal peran: 13 bulan, dan peran non-teknis dipisah.
test("tanpa angka isian: pengalaman teknis dihitung 13 bulan dari tanggal peran; peran non-teknis dipisah", () => {
  const f = facts(); // fakta dari data contoh
  assert.equal(f.technicalMonths, 13); // 13 bulan teknis
  assert.equal(f.technicalRoles.length, 3); // tiga peran teknis
  assert.deepEqual(f.technicalRoles, ["Technical Team @ UKDW Blockchain Club", "Web 3 Developer @ Baliola", "Freelance Full-Stack Developer @ POS KebayaOma"]);
  // Fitness Coach, Student Staff, dan Teaching Assistant tanpa isi pemrograman bukan pengalaman teknis.
  assert.deepEqual(f.nonTechnicalRoles, ["Teaching Assistant @ UKDW", "Student Staff @ UKDW", "Fitness Coach @ Gym Sehat"]);
  assert.equal(f.nonTechnicalMonths, 35); // 35 bulan non-teknis
  assert.equal(f.totalMonths, 35, "peran yang bertumpuk dihitung sekali"); // peran yang bertumpuk dihitung sekali
  // Lowongan teknis tanpa angka isian: batasnya hanya pengalaman teknis.
  assert.equal(f.jobIsTechnical, true); // lowongan teknis
  assert.equal(f.claimMonths, 13); // batas klaim 13 bulan
  assert.equal(f.basis, "technical"); // dasar hitungan: teknis
  assert.equal(f.declaredYears, null); // tidak ada angka isian pengguna
});

// Lowongan non-teknis memakai semua peran bertanggal. Lowongan teknis tanpa peran teknis tidak boleh mengklaim durasi.
test("lowongan non-teknis memakai semua peran bertanggal; lowongan teknis tanpa peran teknis tidak boleh mengklaim durasi", () => {
  const marketing = facts({ jobTitle: "Marketing Manager", jobDescription: "Plan campaigns." }); // lowongan non-teknis
  assert.equal(marketing.jobIsTechnical, false);
  assert.equal(marketing.claimMonths, 35); // batas klaim 35 bulan
  assert.equal(marketing.basis, "total"); // dasar hitungan: total

  const onlyFitness = computeExperienceFacts([HANS_ROLES[5]], { now: NOW, ...COINBASE }); // hanya satu peran non-teknis
  assert.equal(onlyFitness.technicalMonths, 0); // nol bulan teknis
  assert.equal(onlyFitness.claimMonths, 0); // batas klaim nol
  assert.match(experiencePromptBlock(onlyFitness), /most you may claim for this job is 0 months\. Do not state any duration/); // regex: prompt melarang menyebut durasi
});

// Tanpa peran bertanggal, angka isian pengguna dipakai apa adanya. Tanpa keduanya, batasnya nol.
test("tanpa peran bertanggal: angka isian pengguna dipakai apa adanya; tanpa keduanya nol", () => {
  const declared = computeExperienceFacts([{ role_title: "Developer", company_name: "X", start_date: null }], { now: NOW, ...COINBASE, declaredYears: 2 }); // satu peran tanpa tanggal, pengguna mengisi 2 tahun
  assert.equal(declared.skippedRoles, 1); // peran tanpa tanggal dilewati
  assert.equal(declared.basis, "declared"); // dasar hitungan: angka isian
  assert.equal(declared.claimMonths, 24); // 24 bulan
  assert.match(experiencePromptBlock(declared), /Total work experience: 2 years/); // regex: prompt memuat total 2 tahun
  const none = computeExperienceFacts([], { now: NOW, ...COINBASE }); // tanpa peran dan tanpa angka
  assert.equal(none.claimMonths, 0); // batas nol
  assert.equal(none.basis, "none"); // dasar: tidak ada
  assert.equal(computeExperienceFacts(null, { now: NOW }).claimMonths, 0); // data null aman
});

// Format tanggal sebagian terbaca, tanggal rusak atau di masa depan dilewati, dan tanggal selesai di masa depan dipotong ke hari ini.
test("tanggal: format sebagian terbaca, tanggal rusak atau di masa depan tidak dihitung, selesai di masa depan dipotong", () => {
  assert.equal(parseDay("2025-10-01"), parseDay("2025-10"), "bulan saja = tanggal 1"); // bulan saja dianggap tanggal 1
  assert.equal(parseDay("2025"), parseDay("2025-01-01")); // tahun saja dianggap 1 Januari
  assert.equal(parseDay("bukan tanggal"), null); // teks bukan tanggal: null
  assert.equal(parseDay(null), null); // null: null
  assert.equal(parseDay("2025-13-01"), null); // bulan 13 tidak valid: null
  const future = computeExperienceFacts( // tiga peran uji: mulai di masa depan, selesai di masa depan, selesai sebelum mulai
    [
      { role_title: "Developer", company_name: "A", start_date: "2027-01-01", end_date: null },
      { role_title: "Developer", company_name: "B", start_date: "2026-05-27", end_date: "2030-01-01" },
      { role_title: "Developer", company_name: "C", start_date: "2026-09-01", end_date: "2026-01-01" },
    ],
    { now: NOW, ...COINBASE },
  );
  assert.equal(future.skippedRoles, 2); // dua peran dilewati
  assert.equal(future.technicalMonths, 6, "selesai di masa depan dipotong ke hari ini"); // selesai di masa depan dipotong ke hari ini
});

// Klasifikasi condong ke bukan teknis: deskripsi hanya menaikkan jabatan yang fleksibel.
test("klasifikasi condong ke bukan teknis: deskripsi hanya menaikkan jabatan fleksibel", () => {
  assert.equal(isTechnicalRole({ role_title: "Fitness Coach", company_name: "Gym", description: "Belajar programming dan React di waktu luang" }), false);
  assert.equal(isTechnicalRole({ role_title: "Teaching Assistant", company_name: "UKDW", description: "Asisten praktikum pemrograman web dengan JavaScript" }), true);
  assert.equal(isTechnicalRole({ role_title: "Teaching Assistant", company_name: "UKDW", description: "Mendampingi mahasiswa" }), false);
  assert.equal(isTechnicalRole({ role_title: "Technical Team", company_name: "UKDW Blockchain Club" }), true); // jabatan teknis jelas
  assert.equal(isTechnicalRole({ role_title: "Web 3 Developer", company_name: "Baliola" }), true); // jabatan teknis jelas
  assert.equal(isTechnicalRole({ role_title: "Pengembang Web", company_name: "CV Maju" }), true); // istilah bahasa Indonesia
  assert.equal(isTechnicalJob("Software Engineer Intern", ""), true); // lowongan teknis dari judul
  assert.equal(isTechnicalJob("Marketing Manager", "Plan campaigns"), false); // lowongan non-teknis
  assert.equal(isTechnicalJob("Staff", "Kami butuh orang yang menguasai javascript dan python untuk proyek kami"), true); // lowongan teknis dari deskripsi
});

// Prompt memuat angka hasil hitungan, dan melarang angka lain, jabatan, perusahaan, serta fakta pribadi karangan.
test("prompt memuat angka hasil hitungan dan melarang angka lain, jabatan, perusahaan, dan fakta pribadi karangan", () => {
  const block = experiencePromptBlock(facts()); // blok prompt dari fakta
  assert.match(block, /VERIFIED EXPERIENCE/); // regex: judul blok
  assert.match(block, /Technical roles: 13 months \(1 year 1 month\) - Technical Team @ UKDW Blockchain Club; Web 3 Developer @ Baliola; Freelance Full-Stack Developer @ POS KebayaOma/); // regex: daftar peran teknis
  assert.match(block, /Non-technical roles: 35 months \(2 years 11 months\) - Teaching Assistant @ UKDW; Student Staff @ UKDW; Fitness Coach @ Gym Sehat/); // regex: daftar peran non-teknis
  assert.match(block, /most you may claim is 13 months \(1 year 1 month\), and only as technical experience/); // regex: batas klaim
  assert.match(block, /Do not write any other number of years or months of experience/); // regex: larangan angka lain
  const rules = EXPERIENCE_CLAIM_RULES.join("\n"); // gabungan aturan klaim
  assert.match(rules, /Never write a number of years or months of experience/); // regex: larangan menulis durasi
  assert.match(rules, /job title or a company name only if it appears/); // regex: jabatan dan perusahaan harus ada di profil
  assert.match(rules, /"Web 3 Developer" is not "Web Developer"/); // regex: contoh pembeda jabatan yang mirip
  assert.match(rules, /certificate, a licence/); // regex: larangan sertifikat tanpa data
  assert.match(rules, /citizenship, visa or work authorisation, relatives of officials, previous employment at the target company, how you found the job/);
  assert.equal(monthsLabelEn(13), "13 months (1 year 1 month)"); // 13 bulan dalam bahasa Inggris
  assert.equal(monthsLabelEn(1), "1 month"); // satu bulan
  assert.equal(monthsLabelEn(24), "24 months (2 years)"); // 24 bulan menjadi dua tahun
  assert.equal(monthsLabelId(13), "1 tahun 1 bulan"); // bahasa Indonesia
  assert.equal(monthsLabelId(0), "0 bulan"); // nol bulan
});

// ---- 3. penguji klaim ---------------------------------------------------------------------------------

const BAD_ID = // surat contoh berbahasa Indonesia yang berisi klaim palsu
  "Yth. Tim Rekrutmen Coinbase,\n\nSaya Hans Gunawan melamar posisi Software Engineer Intern di Coinbase. Saya adalah seorang Web Developer dengan pengalaman 3 tahun di bidang pengembangan web.\n\nDi UKDW Blockchain Club saya membangun aplikasi blockchain kampus bersama tim teknis. Saya terbiasa bekerja dengan TypeScript dan React.\n\nTerima kasih atas waktu Anda.";

// Surat contoh dari temuan nyata: jabatan Web Developer dan durasi 3 tahun harus ditolak.
test("surat contoh dari temuan: 'Web Developer' dan '3 tahun' ditolak", () => {
  const found = findClaimViolations(BAD_ID, knowledge(13)); // cari pelanggaran dengan batas 13 bulan
  const kinds = found.map((v) => `${v.kind}:${v.claim}`); // ringkas jenis dan klaim
  assert.ok(kinds.includes("experience_duration:3 tahun"), kinds.join(" | ")); // durasi 3 tahun ditemukan
  assert.ok(kinds.includes("job_title:Web Developer"), kinds.join(" | ")); // jabatan Web Developer ditemukan
  // Kalimat perkenalan, pendidikan, dan isi lain tidak ikut.
  assert.equal(new Set(found.map((v) => v.sentence)).size, 1); // semua pelanggaran ada di satu kalimat
});

// Klaim yang sesuai data harus lolos: 13 bulan, lebih dari setahun, jabatan dan perusahaan persis seperti profil.
test("klaim yang sesuai data lolos: 13 bulan, lebih dari setahun, jabatan dan perusahaan persis seperti profil, lowongan target", () => {
  const ok = [ // kalimat yang benar
    "Selama 13 bulan terakhir saya bekerja sebagai Web 3 Developer di Baliola.",
    "Saya memiliki pengalaman lebih dari setahun di bidang pengembangan perangkat lunak.",
    "Saya memiliki pengalaman 8 bulan membangun aplikasi kasir sebagai Freelance Full-Stack Developer di POS KebayaOma.",
    "Saya tertarik melamar sebagai Software Engineer Intern di Coinbase.",
    "Saya bekerja sebagai Technical Team di UKDW Blockchain Club sejak Oktober 2025.",
    "Saya menempuh studi selama 4 tahun di Universitas Kristen Duta Wacana.",
    "Saya mengikuti bootcamp pemrograman selama 3 bulan.",
    "I worked as a Web 3 Developer at Baliola for 1 year.",
    "Saya bertugas sebagai Teaching Assistant di UKDW.",
  ];
  for (const sentence of ok) { // ulangi untuk tiap kalimat
    assert.deepEqual(findClaimViolations(sentence, knowledge(13)), [], sentence); // tidak boleh ada pelanggaran
  }
});

// Klaim lama pengalaman yang melebihi batas ditolak, dalam angka maupun kata, bahasa Indonesia maupun Inggris.
test("klaim lama pengalaman yang melebihi batas ditolak, dalam kata dan angka, Indonesia dan Inggris", () => {
  const bad = [ // kalimat yang salah
    "Saya memiliki pengalaman 3 tahun di bidang web.",
    "Dengan 3+ tahun pengalaman, saya siap berkontribusi.",
    "Saya berpengalaman selama tiga tahun dalam pengembangan web.",
    "Saya memiliki pengalaman dua tahun sebagai developer.",
    "I bring 3+ years of experience in software development.",
    "I have two years of professional experience.",
    "Saya bekerja selama 14 bulan di bidang ini.",
    "Saya memiliki pengalaman 1,5 tahun.",
  ];
  for (const sentence of bad) { // ulangi untuk tiap kalimat
    const found = findClaimViolations(sentence, knowledge(13)); // cari pelanggaran
    assert.ok(found.some((v) => v.kind === "experience_duration"), sentence); // harus ada pelanggaran durasi
  }
  // Tanpa data teknis sama sekali, durasi apa pun ditolak, termasuk satu bulan.
  assert.equal(findClaimViolations("Saya memiliki pengalaman 1 bulan.", knowledge(0)).length, 1); // batas nol: satu bulan pun ditolak
});

// Jabatan yang tidak ada di profil ditolak, termasuk kenaikan jabatan dan perubahan nama.
test("jabatan yang tidak ada di profil ditolak, termasuk kenaikan jabatan dan perubahan nama", () => {
  const bad = [ // kalimat dengan jabatan palsu
    "Saya adalah seorang Web Developer yang antusias.",
    "Saya bekerja sebagai Senior Web 3 Developer di Baliola.",
    "I am a Senior Software Engineer with strong skills.",
    "Saya menjabat sebagai Project Manager di UKDW Blockchain Club.",
  ];
  for (const sentence of bad) { // ulangi untuk tiap kalimat
    assert.ok(findClaimViolations(sentence, knowledge(13)).some((v) => v.kind === "job_title"), sentence); // harus ada pelanggaran jabatan
  }
  // Bukan jabatan: tidak ada kata jabatan, atau kalimat tentang maksud melamar.
  for (const sentence of ["Saya adalah mahasiswa Sistem Informasi.", "Saya melamar sebagai Software Engineer Intern di Coinbase."]) {
    assert.deepEqual(findClaimViolations(sentence, knowledge(13)), [], sentence); // tidak boleh ada pelanggaran
  }
});

// Perusahaan tempat bekerja yang tidak ada di profil ditolak. Tempat lain dan lokasi tidak.
test("perusahaan tempat bekerja yang tidak ada di profil ditolak; tempat lain dan lokasi tidak", () => {
  const bad = [ // kalimat dengan perusahaan palsu
    "Saya pernah bekerja sebagai Web 3 Developer di PT Palsu Teknologi.",
    "I worked as a Web 3 Developer at Google.",
    "Saya magang di Tokopedia selama 6 bulan.",
  ];
  for (const sentence of bad) { // ulangi untuk tiap kalimat
    assert.ok(findClaimViolations(sentence, knowledge(13)).some((v) => v.kind === "employer"), sentence); // harus ada pelanggaran perusahaan
  }
  const ok = ["Saya bekerja di Yogyakarta sambil kuliah.", "Saya bekerja di Baliola sebagai Web 3 Developer.", "Saya berminat bekerja di Coinbase."]; // kalimat yang sah: lokasi atau perusahaan di profil
  for (const sentence of ok) assert.deepEqual(findClaimViolations(sentence, knowledge(13)), [], sentence); // tidak boleh ada pelanggaran
});

// Kalimat yang melanggar dihapus, paragraf lain tetap utuh, dan paragraf yang menjadi kosong hilang.
test("kalimat yang melanggar dihapus, paragraf lain utuh, dan paragraf yang kosong hilang", () => {
  const found = findClaimViolations(BAD_ID, knowledge(13)); // temukan pelanggaran
  const cleaned = removeViolatingSentences(BAD_ID, found); // hapus kalimat bermasalah
  assert.doesNotMatch(cleaned, /3 tahun|Web Developer/); // klaim palsu hilang
  assert.match(cleaned, /Saya Hans Gunawan melamar posisi Software Engineer Intern di Coinbase\./); // kalimat perkenalan tetap ada
  assert.match(cleaned, /Di UKDW Blockchain Club saya membangun aplikasi blockchain kampus/); // paragraf isi tetap ada
  assert.equal(cleaned.split("\n\n").length, 4, "salam, perkenalan (tanpa kalimat palsu), isi, penutup");
  assert.deepEqual(findClaimViolations(cleaned, knowledge(13)), []); // hasil bersih tanpa pelanggaran
  assert.equal(removeViolatingSentences(BAD_ID, []), BAD_ID); // tanpa pelanggaran, teks tidak berubah
  // Paragraf yang isinya satu kalimat bermasalah ikut hilang.
  const one = "Paragraf satu yang aman dan cukup panjang.\n\nSaya memiliki pengalaman 5 tahun.\n\nPenutup yang sopan."; // paragraf yang isinya satu kalimat bermasalah
  assert.equal(removeViolatingSentences(one, findClaimViolations(one, knowledge(13))), "Paragraf satu yang aman dan cukup panjang.\n\nPenutup yang sopan."); // paragraf itu hilang
});

// Catatan percobaan ulang untuk model menyebut klaim dan batas. Catatan untuk pengguna menyebut apa yang dihapus.
test("catatan percobaan ulang menyebut klaim dan batas, dan catatan untuk pengguna menyebut apa yang dihapus", () => {
  const found = findClaimViolations(BAD_ID, knowledge(13));
  const note = correctionNote(found, knowledge(13)); // catatan koreksi untuk model
  assert.match(note, /^CORRECTION:/); // regex: diawali CORRECTION
  assert.match(note, /states "3 tahun" of experience, but the verified maximum is 13 month\(s\)/); // regex: menyebut klaim dan batas
  assert.match(note, /names the job title "Web Developer"/); // regex: menyebut jabatan
  assert.match(note, /Write the whole JSON again/); // regex: meminta JSON ditulis ulang
  const warnings = removalWarnings(found); // peringatan untuk pengguna
  assert.deepEqual(warnings.map((w) => w.kind).sort(), ["experience_duration", "job_title"]); // dua jenis peringatan
  assert.match(warnings.find((w) => w.kind === "experience_duration")?.message ?? "", /Kalimat tentang lama pengalaman dihapus.*3 tahun/); // regex: pesan durasi dihapus
});

// ---- Edge Function memasang semuanya --------------------------------------------------------------------

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper: baca file relatif sebagai teks

// Pembaca-source index.ts: angka isian pengguna adalah satu angka (pengaturan lalu profil), dan hitungan peran hanya cadangan.
test("index.ts: angka isian pengguna adalah satu angka (pengaturan lalu profil), dan hitungan peran hanya cadangan; prompt memakai blok fakta", () => {
  const src = read("../supabase/functions/generate-application/index.ts"); // teks Edge Function generate-application
  assert.match(src, /\.select\("role_title, company_name, description, start_date, end_date, is_current"\)[\s\S]*?\.limit\(50\)/); // regex: kueri peran kerja dibatasi 50 baris
  assert.doesNotMatch(src, /work_experiences"\)\s*\.select\([^)]*\)\s*\.eq\("user_id", userId\)\.order\("start_date", \{ ascending: false \}\)\.limit\(3\)/); // regex: kueri lama tanpa batas tidak boleh ada
  assert.match(src, /const experience = computeExperienceFacts\(work, \{/); // regex: fakta pengalaman dihitung dari riwayat kerja
  assert.match(src, /declaredYears: profile\?\.experience_years/); // regex: angka isian profil diteruskan
  assert.match(src, /\$\{experiencePromptBlock\(experience\)\}/); // regex: blok prompt dipasang
  assert.doesNotMatch(src, /Total work experience across all roles \(years\): \$\{profile\?\.experience_years/); // regex: kalimat prompt lama tidak boleh ada
  assert.match(src, /yearsOfExperience: experience\.basis === "declared" && experience\.declaredYears !== null \? experience\.declaredYears : Math\.floor\(experience\.claimMonths \/ 12\)/);
  assert.doesNotMatch(src, /yearsOfExperience: profile\?\.experience_years/);
  assert.match(src, /settingsYears: automation\?\.years_of_experience/); // regex: angka dari pengaturan otomasi
  assert.match(src, /exactMonths: experience\.claimMonths/); // regex: batas bulan tepat diteruskan
  assert.match(src, /experienceFigureRule\(experience\.declaredYears\)/); // regex: aturan angka isian dipasang
  assert.match(src, /\[\.\.\.GROUNDING_RULES, \.\.\.EXPERIENCE_CLAIM_RULES, \.\.\.claimRules\]/); // regex: aturan klaim digabung dengan aturan dasar
  // Prompt lama yang diuji tes lain tetap ada.
  assert.match(src, /LETTER STRUCTURE \(strict\):/); // regex: struktur surat lama tetap ada
});

// Pembaca-source: klaim palsu memicu satu percobaan ulang dengan peringatan, lalu kalimatnya dihapus. Surat yang habis gagal secara terkendali.
test("index.ts: klaim palsu memicu satu percobaan ulang dengan peringatan, lalu kalimatnya dihapus; surat yang habis gagal terang-terangan", () => {
  const src = read("../supabase/functions/generate-application/index.ts"); // teks Edge Function
  assert.match(src, /let claimViolations = findClaimViolations\(parsed\.coverLetter \?\? "", claimKnowledge\)/); // regex: surat hasil model diperiksa klaimnya
  assert.equal((src.match(/correctionNote\(claimViolations, claimKnowledge\)/g) ?? []).length, 1, "tepat satu percobaan ulang"); // tepat satu kemunculan catatan koreksi
  assert.match(src, /temperature: 0\.3/); // regex: percobaan ulang bersuhu 0,3
  assert.match(src, /if \(remaining\.length < claimViolations\.length\)/); // regex: hapus hanya bila masih ada sisa pelanggaran
  assert.match(src, /removeViolatingSentences\(parsed\.coverLetter \?\? "", removedClaims\)/); // regex: kalimat pelanggar dihapus
  assert.match(src, /wordCount\(parsed\.coverLetter\) < MIN_WORDS_AFTER_CLAIM_REMOVAL/); // regex: surat terlalu pendek setelah penghapusan ditolak
  assert.match(src, /reason: "unsupported_claims"/); // regex: alasan gagal unsupported_claims
  // Waktu percobaan ulang dibatasi anggaran yang sama; tidak ada panggilan bila anggaran habis.
  assert.match(src, /if \(retryTimeoutMs > 0\)/); // regex: percobaan ulang hanya bila anggaran waktu masih ada
  // Peringatan untuk pengguna ikut ke analysis.warnings dan ai_notes.
  assert.match(src, /\.\.\.removalWarnings\(removedClaims\)\.map/); // regex: peringatan ikut ke hasil analisis
  // Jabatan dan perusahaan sah berasal dari seluruh riwayat kerja, bukan tiga peran terbaru.
  assert.match(src, /titles: \[[\s\S]*?\.\.\.\(work \?\? \[\]\)\.map\(\(w: any\) => String\(w\.role_title \?\? ""\)\)/); // regex: jabatan sah dari seluruh riwayat kerja
});

// ---- 4. pertanyaan formulir yang butuh fakta pribadi ----------------------------------------------------

// Pertanyaan fakta pribadi dikenali (Inggris dan Indonesia) dan tidak dijawab AI.
test("pertanyaan fakta pribadi dikenali (Inggris dan Indonesia) dan tidak dijawab AI", () => {
  const personal: Array<[string, string]> = [ // pasangan label pertanyaan dan kategori yang diharapkan
    ["Are you a citizen of the United States?", "citizenship"],
    ["Apakah Anda warga negara Indonesia?", "citizenship"],
    ["Nationality", "citizenship"],
    ["Are you legally authorized to work in the country where this job is located?", "work_authorization"],
    ["Apakah Anda memiliki izin kerja?", "work_authorization"],
    ["Do you hold a valid work visa?", "work_authorization"],
    ["Will you now or in the future require sponsorship for employment visa status?", "sponsorship"],
    ["Do you have any relatives who are government officials or employees?", "government_relative"],
    ["Apakah Anda memiliki kerabat yang menjabat sebagai pejabat pemerintah?", "government_relative"],
    ["Have you previously worked at Coinbase?", "prior_employment"],
    ["Apakah Anda pernah bekerja di perusahaan ini?", "prior_employment"],
    ["How did you hear about this job?", "job_source"],
    ["Dari mana Anda mengetahui lowongan ini?", "job_source"],
    ["Are you available for a 12-week internship from June to August?", "internship_availability"],
    ["Apakah Anda bersedia mengikuti durasi magang selama 6 bulan?", "internship_availability"],
    ["What is your earliest start date?", "internship_availability"],
    ["Have you ever been convicted of a felony?", "criminal_record"],
    ["Gender", "demographics"],
    ["Veteran status", "demographics"],
  ];
  for (const [label, category] of personal) assert.equal(personalFactCategory(label), category, label); // tiap label harus jatuh ke kategori yang benar
});

// Pertanyaan yang boleh dijawab dari profil tidak ikut ditandai.
test("pertanyaan yang boleh dijawab dari profil tidak ikut ditandai", () => {
  const fine = [ // contoh pertanyaan biasa
    "Why do you want to work at Coinbase?",
    "Link to your GitHub profile",
    "Years of experience with TypeScript",
    "Describe a project you are proud of",
    "Apa alasan Anda tertarik pada posisi ini?",
    "LinkedIn URL",
    "Nama lengkap",
    "Which programming languages do you know?",
    "",
  ];
  for (const label of fine) assert.equal(personalFactCategory(label), null, label); // semuanya bernilai null
  assert.equal(personalFactCategory(undefined), null); // undefined: null
  assert.equal(personalFactCategory(null, ["Yes", "No"]), null); // pilihan Yes dan No saja: null
});

// splitPersonalFactQuestions memisahkan pertanyaan yang harus dijawab pengguna, lengkap dengan alasan, dan ikut membaca pilihan jawaban.
test("splitPersonalFactQuestions memisahkan yang harus dijawab pengguna dan memberi alasan, pilihan ikut dibaca", () => {
  const questions = [ // empat pertanyaan contoh
    { key: "why", label: "Why do you want to join?" },
    { key: "citizen", label: "Citizenship status", options: ["Citizen", "Permanent resident"] },
    { key: "src", label: "Source", options: ["LinkedIn", "How did you hear about us - referral"] },
    { key: "visa", label: "Apakah Anda membutuhkan sponsor visa?" },
  ];
  const { answerable, needsUser } = splitPersonalFactQuestions(questions); // pisahkan jadi dua kelompok
  assert.deepEqual(answerable.map((q) => q.key), ["why"]); // hanya pertanyaan biasa yang boleh dijawab AI
  assert.deepEqual(needsUser.map((n) => [n.question.key, n.category]), [ // sisanya dikembalikan ke pengguna dengan kategori
    ["citizen", "citizenship"],
    ["src", "job_source"],
    ["visa", "sponsorship"],
  ]);
  assert.ok(needsUser.every((n) => n.reason.length > 10)); // tiap pertanyaan punya alasan
  assert.equal(NEEDS_CHECK_LABEL, "Perlu dicek"); // label status
});

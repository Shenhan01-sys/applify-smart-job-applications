// Menguji src/lib/matchScore.ts: skill profil berbahasa Indonesia dipetakan ke istilah Inggris di teks lowongan, sehingga CV Indonesia mendapat skor sama dengan CV Inggris.
// Data uji memakai baris lowongan nyata dan nama skill nyata dari basis data. Jenis: unit + satu tes pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit dengan data provider (satu kasus per baris alias).
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { computeMatch, highlightedSkills } from "../src/lib/matchScore.ts";  // penghitung kecocokan dan penyorot skill

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// BL-004 (4 Desember 2026): skill profil berbahasa Indonesia tidak dipetakan ke istilah lowongan. "Kemampuan Analitis" tidak
// cocok dengan "Data Analysis", jadi CV Indonesia mendapat skor lebih rendah daripada CV Inggris yang isinya sama.

// Baris production (SELECT jobs, 4 Desember 2026): Lever, Ninja Van, "B2B Sales Insights Intern". Teks dan requirements apa adanya.
const NINJA_VAN = {  // lowongan nyata: B2B Sales Insights Intern
  title: "B2B Sales Insights Intern",
  description:
    "Job Description\n - Support lead generation activities by preparing prospect lists and maintaining lead databases\n- Identify trends, early warning signals for churn, and potential upsell indicators based on data analysis\n- Support ad-hoc data requests and performance reviews\n- Liaise with internal stakeholders to gather required information for reporting and analysis\n\nJob Requirements\nStrong proficiency in Google Sheets (formulas, basic data analysis)\n Business Administration\n Basic understanding of sales or customer lifecycle concepts\n Detail-oriented, organised, and comfortable working with data\n English, Mandarin, Malay",  // deskripsi lowongan
  requirements: [  // syarat lowongan
    "Strong proficiency in Google Sheets (formulas, basic data analysis)",
    "Business Administration",
    "Basic understanding of sales or customer lifecycle concepts",
    "Detail-oriented, organised, and comfortable working with data",
    "English, Mandarin, Malay",
  ],
  skill_matches: [],  // tanpa kecocokan tersimpan
};

// Nama skill nyata dari `user_skills` production (SELECT 4 Desember 2026), satu pengguna.
const REAL_INDONESIAN_PROFILE = ["Kemampuan Analitis & Pemecahan Masalah", "Manajemen Basis Data (MySQL)"];  // skill profil Indonesia nyata

test("BL-004: CV Indonesia mendapat skor yang sama dengan CV Inggris yang isinya sama (lowongan Lever nyata)", () => {  // CV Indonesia mendapat skor yang sama dengan CV Inggris.
  const indonesian = computeMatch(NINJA_VAN, REAL_INDONESIAN_PROFILE);  // hitung untuk profil Indonesia
  const english = computeMatch(NINJA_VAN, ["Data Analysis", "Problem Solving", "MySQL"]);  // hitung untuk profil Inggris setara
  // Sebelum perbaikan: 0 persen (tidak satu pun skill cocok). Sesudahnya sama dengan padanan Inggrisnya.
  assert.equal(english.score, 25);  // skor Inggris: 25
  assert.equal(indonesian.status, "ok");  // status ok
  assert.equal(indonesian.score, 25);  // skor Indonesia sama
  assert.deepEqual(indonesian.matched, ["Data Analysis"]);  // skill cocok: Data Analysis
  assert.deepEqual(indonesian.missing, english.missing);  // yang belum cocok sama
  assert.equal(indonesian.total, english.total);  // total skill sama
});

test("BL-004: 'Kemampuan Analitis' saja sudah cocok dengan Data Analysis di lowongan", () => {  // Kemampuan Analitis saja sudah cocok dengan Data Analysis.
  const m = computeMatch(NINJA_VAN, ["Kemampuan Analitis"]);  // profil satu skill
  assert.equal(m.score, 25);  // skor 25
  assert.deepEqual(m.matched, ["Data Analysis"]);  // skill cocok
});

// Tiap baris: skill profil Indonesia dan kalimat lowongan Inggris yang menyebut padanannya.
// Tiap baris: skill profil Indonesia, kalimat lowongan berbahasa Inggris yang menyebut padanannya. Skill ini belum ada di kamus,
// jadi sebelum perbaikan lowongannya "no-job-skills" (tanpa skor), bukan cocok.
const ALIAS_CASES: Array<[string, string]> = [  // tabel alias: [skill Indonesia, kalimat Inggris]
  ["Manajemen Proyek", "You will own project management for the rollout."],
  ["Pengelolaan Proyek", "Hands-on project management experience."],
  ["Pemrograman", "Strong programming skills are required."],
  ["Pemrograman Komputer", "Strong programming skills are required."],
  ["Basis Data", "Experience with database design."],
  ["Manajemen Basis Data", "Experience with database design."],
  ["Pengujian Perangkat Lunak", "Responsible for software testing across releases."],
  ["Pengujian Software", "Responsible for software testing across releases."],
  ["Pengembangan Perangkat Lunak", "Software development in a small team."],
  ["Pengembangan Web", "Web development for customer portals."],
  ["Analisis Bisnis", "Business analysis of new product lines."],
  ["Manajemen Risiko", "Risk management for credit products."],
  ["Kemampuan Analisis", "Requirements: Data Analysis"],
  ["Analisa Data", "Requirements: Data Analysis"],
];

for (const [skill, sentence] of ALIAS_CASES) {  // satu tes dibuat per baris alias
  test(`BL-004: skill profil "${skill}" cocok dengan padanan Inggrisnya di teks lowongan`, () => {  // nama tes memuat skill dan kalimat
    const m = computeMatch({ title: "Engineer", description: sentence }, [skill]);  // lowongan hanya satu kalimat
    assert.equal(m.status, "ok", `${skill}: ${JSON.stringify(m)}`);  // status ok (bukan no-job-skills)
    assert.equal(m.score, 100, `${skill}: ${JSON.stringify(m)}`);  // skor 100
    assert.equal(m.matched.length, 1);  // satu skill cocok
    assert.equal(m.missing.length, 0);  // tidak ada yang belum cocok
  });
}

test("BL-004: skill berhias tetap terbaca (Manajemen Basis Data (MySQL) = Database dan MySQL)", () => {  // Skill berhias tetap terbaca (nama skill dengan tanda kurung).
  const m = computeMatch(  // hitung kecocokan
    { title: "Backend Engineer", description: "Requirements: database design, MySQL, query tuning." },
    ["Manajemen Basis Data (MySQL)"],  // profil memakai nama berhias
  );
  assert.equal(m.status, "ok");  // status ok
  assert.ok(m.matched.includes("MySQL"), `matched ${m.matched}`);  // MySQL cocok
  // Skill daftar singkat lowongan ("database design") dihitung cocok lewat padanan "basis data" ke "database".
  assert.ok(m.matched.includes("database design"), `matched ${m.matched}`);  // daftar singkat database design cocok lewat padanan
  // "query tuning" tidak ada di profil: 2 dari 3 skill lowongan cocok.
  assert.deepEqual(m.missing, ["query tuning"]);  // query tuning belum ada di profil
  assert.equal(m.score, 67);  // dua dari tiga cocok: 67
});

test("BL-004: lowongan yang menulis syaratnya dalam daftar singkat ('Project Management') dicocokkan dengan 'Manajemen Proyek'", () => {  // Lowongan yang menulis syarat dalam daftar singkat tetap cocok dengan skill Indonesia.
  const m = computeMatch(  // hitung kecocokan
    { title: "Operations Coordinator", description: "Support the team.", requirements: ["Project Management", "Data Analysis"] },
    ["Manajemen Proyek", "Kemampuan Analitis"],  // dua skill Indonesia
  );
  assert.equal(m.score, 100);  // skor 100
  assert.equal(m.total, 2);  // total dua
  assert.deepEqual(m.missing, []);  // tidak ada yang belum cocok
});

test("BL-004: padanan Indonesia yang sudah ada di kamus tetap bekerja (komunikasi, kerja sama tim, desain grafis, penulisan konten, analisis data)", () => {  // Padanan Indonesia yang sudah ada di kamus tetap bekerja.
  const cases: Array<[string, string, string]> = [  // tabel: skill, kalimat, label yang diharapkan
    ["Komunikasi", "Excellent communication skills.", "Komunikasi"],
    ["Kerja Sama Tim", "Strong teamwork.", "Kerja Tim"],
    ["Desain Grafis", "Experience in graphic design.", "Desain Grafis"],
    ["Penulisan Konten", "Experience in content writing.", "Content Writing"],
    ["Analisis Data", "Strong data analysis.", "Data Analysis"],
  ];
  for (const [skill, sentence, label] of cases) {  // tiap kasus
    const m = computeMatch({ title: "Associate", description: sentence }, [skill]);  // hitung
    assert.equal(m.score, 100, `${skill}: ${JSON.stringify(m)}`);  // skor 100
    assert.deepEqual(m.matched, [label], skill);  // label cocok sesuai
  }
});

test("BL-004: istilah Inggris tidak berubah: lowongan tidak membaca skill baru, profil Inggris tetap sama", () => {  // Istilah Inggris tidak berubah: lowongan tidak membaca skill baru, profil Inggris dinilai seperti biasa.
  // Lowongan menyebut padanan Inggris, tetapi profil Inggris tidak memilikinya: sama seperti sebelum perbaikan (tanpa skor, bukan 0%).
  const job = { title: "Engineer", description: "We need project management, programming, database and software testing experience." };  // lowongan menyebut padanan Inggris
  const none = computeMatch(job, ["Python"]);  // profil tanpa skill itu
  assert.equal(none.status, "no-job-skills");  // tanpa skill lowongan terbaca
  assert.equal(none.score, null);  // tanpa skor
  // Profil Inggris yang memang memiliki skill itu: dihitung seperti biasa.
  const own = computeMatch(job, ["Project Management", "Programming"]);  // profil Inggris yang memiliki skill
  assert.equal(own.status, "ok");  // status ok
  assert.equal(own.score, 100);  // skor 100
  // Profil Indonesia tanpa skill yang cocok tidak ikut mendapat skor dari padanan: hanya yang ada di profil dihitung.
  const other = computeMatch({ title: "Engineer", description: "Experience in Python and project management." }, ["Manajemen Proyek"]);  // profil Indonesia tanpa skill cocok tidak ikut mendapat skor
  assert.deepEqual(other.matched, ["Manajemen Proyek"]);  // hanya Manajemen Proyek cocok
  assert.deepEqual(other.missing, ["Python"]);  // Python belum cocok
  assert.equal(other.score, 50);  // skor 50
});

test("BL-004: skill Indonesia yang tidak ada di daftar padanan tidak diubah artinya", () => {  // Skill Indonesia yang tidak ada di daftar padanan tidak diubah artinya.
  const m = computeMatch({ title: "Engineer", description: "Requirements: project management, data analysis." }, ["Pemecahan Masalah"]);  // hitung
  assert.equal(m.matched.length, 0);  // tidak ada yang cocok
  // 'Kemampuan' tanpa kata analitis atau analisis bukan padanan apa pun.
  assert.equal(computeMatch({ title: "Engineer", description: "Requirements: data analysis." }, ["Kemampuan Beradaptasi"]).matched.length, 0);  // Kemampuan tanpa kata analitis bukan padanan apa pun
});

test("BL-004: Skill yang Disorot menampilkan ejaan profil untuk skill yang cocok lewat padanan", () => {  // Skill yang Disorot menampilkan ejaan profil untuk skill yang cocok lewat padanan.
  assert.deepEqual(highlightedSkills(["Data Analysis", "Kubernetes"], ["Kemampuan Analitis"]), ["Kemampuan Analitis"]);  // hasil sorotan memakai ejaan profil
});

test("BL-004: blok beku UAT-002 di profileEntries tidak diubah, dan tiap blok yang diubah bertanda STATUS", () => {  // Blok beku di profileEntries tidak diubah, dan tiap blok yang diubah punya penanda status.
  const src = read("../src/lib/matchScore.ts");  // baca source matchScore
  assert.match(src, /\/\/ BEKU sejak 2026-12-02 \(UAT-002\): terbukti dengan data production responden/);  // penanda beku ada
  assert.equal((src.match(/    if \(!canon\) for \(const name of dictionarySkills\(n\)\) out\.push\(\{ raw: name, n: normalize\(name\), canon: name \}\);/g) ?? []).length, 1);  // pola kamus tidak berubah
  assert.equal((src.match(/STATUS BL-004: DIPERBAIKI 2026-12-04 \| unit\+integrasi LOLOS \(tests\/matchScoreIndonesianBl004\.test\.ts\) \| E2E BELUM/g) ?? []).length, 2);  // penanda status tiap blok
});

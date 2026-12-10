// Berkas tes: tests/matchScore.test.ts. Menguji skor kecocokan lowongan per pengguna (src/lib/matchScore.ts) dan pemakaiannya di layar. Jenis: tes unit dan pembaca teks sumber.
// Jalankan: node --test tests/matchScore.test.ts. Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit/Pest untuk satu service perhitungan.
// node:test menjalankan tiap test() sebagai satu skenario.
import { test } from "node:test";
// assert/strict membandingkan dengan === sehingga tipe ikut diperiksa.
import assert from "node:assert/strict";
// Membaca file sumber sebagai teks.
import { readFileSync } from "node:fs";
// Fungsi dan konstanta penghitung kecocokan.
import {
  HIGH_MATCH_THRESHOLD,
  NO_PROFILE_SKILLS_TEXT,
  cleanSkillTerm,
  computeMatch,
  displaySkillGaps,
  highlightedSkills,
  matchCaption,
  profileSkillList,
  sortByMatch,
} from "../src/lib/matchScore.ts";

// Pembantu: baca file relatif terhadap tes ini.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Fixture: skill profil seorang frontend.
const FRONTEND_PROFILE = ["React", "TypeScript", "Tailwind CSS", "Git"];

// Baris nyata dari data UAT (uat/generate-10-nonit-cover-letters.mjs), termasuk skor global 90 di database.
// Lowongan non-IT yang di database bernilai 90.
const APOTEKER = {
  title: "Pharmacist (Apoteker)",
  description:
    "Melayani resep, mengelola inventaris obat, dan memberikan konsultasi farmasi. Requirements: Farmakologi, Pelayanan Resep, Obat-obatan, Komunikasi, BPOM",
  match_score: 90,
};

// Lowongan frontend yang cocok dengan profil di atas.
const FRONTEND_JOB = {
  title: "Frontend Developer",
  description: "Membangun antarmuka web dengan React dan TypeScript. Requirements: React, TypeScript, Tailwind CSS, Git",
  requirements: ["React", "TypeScript", "Tailwind CSS", "Git"],
  match_score: 50,
};

// Menjamin: kalimat syarat dan judul bagian tidak dianggap skill.
// Kenapa penting: skill palsu menurunkan skor dan menampilkan kekurangan yang tidak ada.
// Input: lowongan magang IT dengan daftar syarat berisi kalimat.
// Harapan: hanya skill sungguhan.
test("lowongan JobStreet Metro Tara (20 November 2026): kalimat kualifikasi dan judul bagian tidak menjadi skill", () => {
  // Data lowongan contoh.
  const job = {
    title: "Internship IT",
    description:
      "Kualifikasi:\n• Pendidikan minimal SMK/D3 atau fresh graduate jurusan Teknik Informatika, Sistem Informasi, TKJ, atau bidang terkait.\n• Memahami dasar hardware komputer, laptop, printer, dan jaringan.\nSkills: SQL, Troubleshooting dan bidang terkait",
    requirements: ["IT SYSTEM DEVELOPMENT", "Memiliki pemahaman mengenai database dan SQL.", "SQL", "Responsible, proactive, and reliable", "CV Terbaru"],
  };
  // Hitung kecocokan.
  const m = computeMatch(job, ["React"]);
  // Gabungkan yang cocok dan kurang, lalu kecilkan huruf.
  const labels = [...m.matched, ...m.missing].map((s) => String(s).toLowerCase());
  // Daftar kata yang tidak boleh muncul.
  for (const junk of ["atau bidang terkait", "bidang terkait", "it system development", "tkj", "responsible, proactive, and reliable", "cv terbaru"]) {
    // Tiap kata bukan skill.
    assert.ok(!labels.includes(junk), `${junk} bukan skill`);
  }
  // SQL tetap terbaca.
  assert.ok(labels.includes("sql"), labels.join(", "));
  // Troubleshooting tetap terbaca.
  assert.ok(labels.some((l) => l.includes("troubleshooting")), labels.join(", "));
});

// Menjamin: skor dihitung dari profil, bukan angka global di database.
// Kenapa penting: apoteker tampak 90% untuk programmer akan menyesatkan.
// Input: lowongan apoteker, profil frontend.
// Harapan: skor 0.
test("Apoteker untuk profil React/TypeScript: rendah, walau jobs.match_score global bernilai 90", () => {
  // Hitung.
  const m = computeMatch(APOTEKER, FRONTEND_PROFILE);
  // Bisa dihitung.
  assert.equal(m.status, "ok");
  // Skor nol.
  assert.equal(m.score, 0);
  // Tidak ada yang cocok.
  assert.deepEqual(m.matched, []);
  // Lima skill diminta.
  assert.equal(m.total, 5);
  // Contoh yang kurang tercantum.
  assert.ok(m.missing.includes("Farmakologi") && m.missing.includes("BPOM"));
  // Di bawah ambang kecocokan tinggi.
  assert.ok((m.score as number) < HIGH_MATCH_THRESHOLD);
  // Keterangan N dari M.
  assert.equal(matchCaption(m), "0 dari 5 skill cocok");
});

// Menjamin: daftar requirements dibaca sama dengan deskripsi.
// Kenapa penting: sumber data lowongan berbeda-beda.
// Input: syarat sebagai array.
// Harapan: skor 0 dari 5.
test("Apoteker lewat daftar requirements (bukan teks deskripsi) juga rendah", () => {
  // Hitung dengan daftar syarat.
  const m = computeMatch(
    { title: "Apoteker", description: "Melayani resep.", requirements: ["Farmakologi", "Pelayanan Resep", "Obat-obatan", "Komunikasi", "BPOM"] },
    ["React", "TypeScript"],
  );
  // Tidak cocok.
  assert.equal(m.score, 0);
  // Lima skill.
  assert.equal(m.total, 5);
});

// Menjamin: lowongan yang sesuai bernilai penuh.
// Kenapa penting: lowongan paling relevan harus naik ke atas.
// Input: lowongan dan profil frontend.
// Harapan: 100.
test("Frontend Developer untuk profil React/TypeScript: tinggi", () => {
  // Hitung.
  const m = computeMatch(FRONTEND_JOB, FRONTEND_PROFILE);
  // Skor penuh.
  assert.equal(m.score, 100);
  // Semua skill cocok dengan urutan lowongan.
  assert.deepEqual(m.matched, ["React", "TypeScript", "Tailwind CSS", "Git"]);
  // Tidak ada kekurangan.
  assert.deepEqual(m.missing, []);
  // Masuk golongan tinggi.
  assert.ok((m.score as number) >= HIGH_MATCH_THRESHOLD);
});

// Menjamin: skor = persentase skill lowongan yang dimiliki, dengan N dari M.
// Kenapa penting: angka harus bisa dijelaskan kepada pengguna.
// Input: empat skill, dua dimiliki.
// Harapan: 50 persen dan pembulatan benar.
test("skor transparan: persentase skill yang disebut lowongan dan ada di profil, beserta N dari M", () => {
  // Lowongan backend.
  const job = { title: "Backend Engineer", description: "Stack kami: React, TypeScript, Docker, Kubernetes." };
  // Hitung.
  const m = computeMatch(job, ["React", "TypeScript"]);
  // Total empat.
  assert.equal(m.total, 4);
  // sort supaya urutan tidak berpengaruh.
  assert.deepEqual(m.matched.sort(), ["React", "TypeScript"]);
  // Yang belum dimiliki.
  assert.deepEqual(m.missing.sort(), ["Docker", "Kubernetes"]);
  // Skor 50.
  assert.equal(m.score, 50);
  // Keterangan.
  assert.equal(matchCaption(m), "2 dari 4 skill cocok");
  // tiga dari empat = 75 (dibulatkan dari 75), satu dari tiga = 33
  // Tiga dari empat = 75.
  assert.equal(computeMatch({ description: "SQL, Docker, Redis, Python" }, ["SQL", "Docker", "Redis"]).score, 75);
  // Satu dari tiga = 33.
  assert.equal(computeMatch({ description: "SQL, Docker, Redis" }, ["SQL"]).score, 33);
});

// Menjamin: profil tanpa skill tidak diberi persen, tetapi diajak melengkapi profil.
// Kenapa penting: angka 0 akan terbaca sebagai tidak cocok, padahal datanya kosong.
// Input: tiga bentuk profil kosong.
// Harapan: status no-profile-skills.
test("profil tanpa skill: tidak ada persen, ada ajakan melengkapi skill di Profil", () => {
  // Skill kosong, spasi, atau satu huruf dianggap tidak ada.
  for (const empty of [[], ["", "  "], ["x"]]) {
    // Hitung.
    const m = computeMatch(FRONTEND_JOB, empty);
    // Status khusus.
    assert.equal(m.status, "no-profile-skills");
    // Tanpa angka.
    assert.equal(m.score, null);
    // Teks ajakan.
    assert.equal(matchCaption(m), NO_PROFILE_SKILLS_TEXT);
  }
  // Teksnya persis.
  assert.equal(NO_PROFILE_SKILLS_TEXT, "Lengkapi skill di Profil untuk melihat kecocokan");
});

// Menjamin: lowongan tanpa skill tidak diberi angka karangan.
// Kenapa penting: skor tanpa dasar menipu pengguna.
// Input: lowongan umum.
// Harapan: status no-job-skills.
test("lowongan yang tidak menyebut skill apa pun tidak diberi skor (bukan 0% dan bukan angka karangan)", () => {
  // Hitung.
  const m = computeMatch({ title: "Staf Umum", description: "Mengurus surat menyurat kantor." }, FRONTEND_PROFILE);
  // Status khusus.
  assert.equal(m.status, "no-job-skills");
  // Tanpa angka.
  assert.equal(m.score, null);
  // Nol skill terbaca.
  assert.equal(m.total, 0);
  // Keterangan jujur.
  assert.match(matchCaption(m), /belum terbaca/);
});

// Menjamin: skor global di database diabaikan.
// Kenapa penting: angka itu sama untuk semua orang, bukan milik pengguna ini.
// Input: lowongan sama, skor global berbeda.
// Harapan: hasil identik.
test("jobs.match_score global tidak ikut menentukan skor", () => {
  // Dasar lowongan.
  const base = { title: "Frontend Developer", description: "React dan TypeScript" };
  // Skor global 5.
  const a = computeMatch({ ...base, match_score: 5 } as any, ["React"]);
  // Skor global 99.
  const b = computeMatch({ ...base, match_score: 99 } as any, ["React"]);
  // Hasil sama.
  assert.deepEqual(a, b);
  // Satu dari dua skill = 50.
  assert.equal(a.score, 50);
});

// Menjamin: skill profil diambil dari daftar skill dan pengalaman tanpa duplikat.
// Kenapa penting: skill yang hanya tertulis di pengalaman juga dimiliki pengguna.
// Input: data campur, termasuk bentuk rusak.
// Harapan: daftar bersih.
test("skill profil dibaca dari user_skills dan dari skills_used di pengalaman, tanpa duplikat", () => {
  // Gabungkan dari dua sumber.
  const list = profileSkillList({
    // Daftar skill dengan spasi, kosong, dan null.
    skills: [{ name: "React" }, { name: " TypeScript " }, { name: "" }, { name: null }, null],
    // Pengalaman: array, teks berkoma, dan null.
    experiences: [{ skills_used: ["react", "Docker", " "] }, { skills_used: "Go, SQL" }, { skills_used: null }, null],
  });
  // Urutan dan ejaan pertama dipertahankan.
  assert.deepEqual(list, ["React", "TypeScript", "Docker", "Go", "SQL"]);
  // Profil kosong aman.
  assert.deepEqual(profileSkillList({}), []);
  // Tipe salah tidak melempar.
  assert.deepEqual(profileSkillList({ skills: "bukan array", experiences: 5 }), []);
});

// Menjamin: skill dari pengalaman ikut dihitung.
// Kenapa penting: pengguna tidak perlu mengisi dua kali.
// Input: skill hanya di pengalaman.
// Harapan: 100.
test("skill yang hanya ada di pengalaman ikut dihitung", () => {
  // Ambil skill.
  const skills = profileSkillList({ skills: [], experiences: [{ skills_used: ["Docker", "Kubernetes"] }] });
  // Hitung.
  const m = computeMatch({ description: "Pengalaman Docker dan Kubernetes diutamakan" }, skills);
  // Skor penuh.
  assert.equal(m.score, 100);
});

// Menjamin: pencocokan per kata utuh.
// Kenapa penting: Java bukan JavaScript.
// Input: pasangan yang mirip.
// Harapan: tidak saling cocok.
test("pencocokan utuh per kata: Java tidak cocok dengan JavaScript, SQL tidak cocok dengan MySQL", () => {
  // Java tidak cocok JavaScript.
  assert.equal(computeMatch({ description: "Membutuhkan JavaScript" }, ["Java"]).score, 0);
  // SQL tidak cocok MySQL.
  assert.deepEqual(computeMatch({ description: "Membutuhkan MySQL" }, ["SQL"]).matched, []);
  // Nama persis cocok.
  assert.deepEqual(computeMatch({ description: "Membutuhkan MySQL" }, ["MySQL"]).matched, ["MySQL"]);
});

// Menjamin: nama lain yang umum dikenali.
// Kenapa penting: orang menulis skill dengan ejaan berbeda.
// Input: ReactJS, Node, Postgres.
// Harapan: 100.
test("alias dikenali: ReactJS, Node, Postgres di profil cocok dengan React, Node.js, PostgreSQL di lowongan", () => {
  // Hitung.
  const m = computeMatch({ description: "Stack: React, Node.js, PostgreSQL" }, ["ReactJS", "Node", "Postgres"]);
  // Semua cocok.
  assert.equal(m.score, 100);
  // Tiga skill.
  assert.equal(m.total, 3);
});

// Menjamin: nama panjang tidak dihitung ganda.
// Kenapa penting: React Native berbeda dari React.
// Input: lowongan React Native, profil React.
// Harapan: tidak cocok.
test("nama yang lebih panjang menelan yang pendek: React Native tidak dihitung ganda sebagai React", () => {
  // Hitung.
  const m = computeMatch({ description: "Pengalaman React Native" }, ["React"]);
  // Satu skill saja.
  assert.equal(m.total, 1);
  // Yang kurang React Native.
  assert.deepEqual(m.missing, ["React Native"]);
  // Skor nol.
  assert.equal(m.score, 0);
});

// Menjamin: nama bertanda khusus terbaca dan kata Inggris go bukan bahasa Go.
// Kenapa penting: C++, C#, .NET mudah rusak oleh pencocokan sederhana.
// Input: beberapa lowongan.
// Harapan: sesuai.
test("C++, C#, dan .NET terbaca; Go hanya lewat golang di lowongan, tetapi Go di profil dikenali", () => {
  // C++ dan C#.
  assert.deepEqual(computeMatch({ description: "Menguasai C++ dan C#" }, ["C++", "C#"]).matched.sort(), ["C#", "C++"]);
  // .NET di dalam ASP.NET.
  assert.equal(computeMatch({ description: "ASP.NET Core" }, [".NET"]).score, 100);
  // kata Inggris "go" bukan bahasa Go
  // go-to-market tidak dihitung.
  assert.equal(computeMatch({ description: "Kuasai go-to-market dan React" }, ["Go"]).score, 0);
  // Golang dikenali sebagai Go.
  assert.equal(computeMatch({ description: "Backend dengan Golang dan React" }, ["Go", "React"]).score, 100);
});

// Menjamin: tag HTML dibuang sebelum dibaca.
// Kenapa penting: deskripsi dari situs lowongan sering berupa HTML.
// Input: daftar HTML.
// Harapan: 100.
test("HTML di deskripsi dibuang sebelum dibaca", () => {
  // Hitung.
  const m = computeMatch({ description: "<ul><li>React</li><li><b>Docker</b></li></ul>" }, ["React", "Docker"]);
  // Skill terbaca.
  assert.equal(m.score, 100);
});

// Menjamin: skill di luar kamus tetap dihitung bila disebut lowongan.
// Kenapa penting: aplikasi dipakai juga oleh pelamar non-IT.
// Input: Farmakologi dan React.
// Harapan: dua-duanya cocok.
test("skill profil di luar kamus yang disebut langsung di lowongan ikut dihitung", () => {
  // Hitung.
  const m = computeMatch({ description: "Dibutuhkan pengalaman Farmakologi dan React" }, ["Farmakologi", "React"]);
  // Keduanya cocok.
  assert.deepEqual(m.matched.sort(), ["Farmakologi", "React"]);
  // Skor penuh.
  assert.equal(m.score, 100);
});

// Menjamin: kalimat panjang dan tahun bukan skill.
// Kenapa penting: syarat seperti itu tidak bisa dimiliki sebagai skill.
// Input: syarat berupa kalimat.
// Harapan: hanya React.
test("item requirements yang berupa kalimat panjang atau angka tahun tidak dianggap skill", () => {
  // Hitung.
  const m = computeMatch(
    { description: "React", requirements: ["Minimal 3 tahun pengalaman", "Pengalaman bekerja di tim besar dan terdistribusi lintas zona waktu", "Fresh graduate"] },
    ["React"],
  );
  // Satu skill.
  assert.equal(m.total, 1);
  // Skor penuh.
  assert.equal(m.score, 100);
});

// Menjamin: urutan skor tinggi dulu, tanpa skor di akhir, stabil.
// Kenapa penting: daftar tidak boleh melompat-lompat.
// Input: lima lowongan.
// Harapan: urutan tertentu, masukan utuh.
test("urutan: skor tinggi lebih dulu, tanpa skor di akhir, urutan asal dipertahankan bila sama", () => {
  // Data contoh dengan skor.
  const jobs = [
    { id: "a", s: 40 },
    { id: "b", s: null },
    { id: "c", s: 90 },
    { id: "d", s: 40 },
    { id: "e", s: 0 },
  ];
  // Urutan hasil.
  assert.deepEqual(sortByMatch(jobs, (j) => j.s).map((j) => j.id), ["c", "a", "d", "e", "b"]);
  // masukan tidak diubah
  // Array asli tidak diubah.
  assert.deepEqual(jobs.map((j) => j.id), ["a", "b", "c", "d", "e"]);
});

// ---- kabel antarmuka ----------------------------------------------------------------------------------

// Menjamin: halaman Lowongan menyaring dan mengurutkan dengan skor per pengguna.
// Kenapa penting: fungsi benar tidak berguna bila halaman memakai angka lama.
// Input: teks halaman.
// Harapan: pola baru ada, pola lama tidak.
test("halaman Lowongan: saringan 80% dan urutan memakai skor per pengguna, bukan jobs.match_score", () => {
  // Baca halaman.
  const page = read("../src/routes/jobs.tsx");
  // Memakai pustaka kecocokan.
  assert.match(page, /from "@\/lib\/matchScore"/);
  // STATUS BL-005: SELESAI | unit+integrasi LOLOS (tests/jobDetailStateBl005.test.ts, tests/e2e/jobs-detail-state-bl005.spec.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Dealls Dexa QA 0%->80% (4/5), SEVIMA -> 57% (4/7), detail-enrich 11/11 dilengkapi, bukti vault 51) | BEKU: jangan ubah
  // Kartu memakai skor per pengguna.
  assert.match(page, /computeJobCardMatch\(job, profileSkills\)/);
  // Saringan memakai ambang konstanta.
  assert.match(page, /\(scoreOf\(job\) \?\? -1\) >= HIGH_MATCH_THRESHOLD/);
  // Fungsi pengambil skor.
  assert.match(page, /const scoreOf = \(job: JobData\): number \| null => matchOf\(job\)\?\.score \?\? null/);
  // Diurutkan.
  assert.match(page, /sortByMatch\(/);
  // skor global tidak lagi dipakai untuk saringan, hitungan, atau urutan di halaman
  // Skor global tidak dipakai lagi.
  assert.doesNotMatch(page, /job\.match_score >= 80|j\.match_score >= 85|\.order\("match_score"/);
  // skill profil dari database, galatnya ditampilkan
  // Skill diambil dari database.
  assert.match(page, /profileService\.getSkillSource\(/);
  // Galatnya diberitahukan.
  assert.match(page, /Kecocokan belum bisa dihitung/);
});

// Menjamin: kartu hanya menampilkan skor per pengguna tanpa angka karangan.
// Kenapa penting: persen budaya atau peluang tidak punya dasar data.
// Input: teks kartu tanpa komentar JSX.
// Harapan: pola lama hilang.
test("kartu lowongan: persen hanya dari skor per pengguna, tanpa skor global dan tanpa Peluang diterima, Budaya, Pertumbuhan", () => {
  // Komentar JSX dibuang dulu agar tidak ikut dibaca.
  const card = read("../src/components/JobCard.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  // Tidak memakai skor global.
  assert.doesNotMatch(card, /job\.match_score|scoreOrNull\(job\.(acceptance_potential|company_culture_score|growth_potential)\)/);
  // Label lama tidak ada.
  assert.doesNotMatch(card, /Peluang diterima|Budaya|Pertumbuhan/);
  // Memakai keterangan N dari M.
  assert.match(card, /matchCaption\(match\)/);
  // Ada teks untuk profil tanpa skill.
  assert.match(card, /NO_PROFILE_SKILLS_TEXT/);
  // Tautan ke Profil.
  assert.match(card, /to="\/profile"/);
});

// Menjamin: layanan membaca dua sumber skill milik pengguna dan melempar galat.
// Kenapa penting: filter pemilik wajib; galat tidak boleh disamarkan jadi skor nol.
// Input: teks layanan.
// Harapan: dua query berfilter pengguna.
test("profileService.getSkillSource membaca user_skills dan work_experiences.skills_used, dan melempar galat database", () => {
  // Baca layanan.
  const svc = read("../src/services/profileService.ts");
  // Potong hanya fungsi getSkillSource.
  const fn = svc.slice(svc.indexOf("async getSkillSource"), svc.indexOf("// Work Experiences CRUD"));
  // Padanan SQL: SELECT name FROM user_skills WHERE user_id = pengguna.
  assert.match(fn, /from\("user_skills"\)\.select\("name"\)\.eq\("user_id", userId\)/);
  // Padanan SQL: SELECT skills_used FROM work_experiences WHERE user_id = pengguna.
  assert.match(fn, /from\("work_experiences"\)\.select\("skills_used"\)\.eq\("user_id", userId\)/);
  // Dua galat dilempar.
  assert.equal([...fn.matchAll(/throw new Error\(/g)].length, 2);
});

// Menjamin: jumlah skill sorotan AI tidak disebut skill cocok.
// Kenapa penting: dua angka berbeda dengan nama sama membingungkan.
// Input: dua file layar.
// Harapan: label skill disorot AI.
test("jumlah tailoredSkills dari AI tidak dilabeli skill cocok, supaya tidak bertentangan dengan N dari M", () => {
  // Ulangi tiap file.
  for (const rel of ["../src/components/AIApplyModal.tsx", "../src/routes/applications.tsx"]) {
    // Baca sumber.
    const src = readFileSync(new URL(rel, import.meta.url), "utf8");
    // Label lama tidak ada.
    assert.doesNotMatch(src, />Skill Cocok</);
    // Hitungan lama tidak ada.
    assert.doesNotMatch(src, /tailored_skills\?\.length \|\| 0\} skill cocok/);
    // Label baru ada.
    assert.match(src, /skill disorot AI/i);
  }
});

// Uji klik 21 November 2026, temuan 23 dan 24.

// Menjamin: judul jabatan dan keterangan tidak dihitung sebagai skill.
// Kenapa penting: Staf Merchandiser adalah peran, bukan kemampuan.
// Input: syarat campuran.
// Harapan: hanya Excel dan Komunikasi.
test("temuan 23: judul jabatan dan frasa keterangan di requirements bukan skill", () => {
  // Data lowongan.
  const job = {
    title: "Staf Merchandiser - Fullstack Developer",
    description: "",
    requirements: ["Staf Merchandiser", "Berpengalaman diutamakan", "Excel", "Komunikasi"],
  };
  // Hitung.
  const m = computeMatch(job, ["Excel"]);
  // Bisa dihitung.
  assert.equal(m.status, "ok");
  // Excel cocok.
  assert.deepEqual(m.matched, ["Excel"]);
  // Komunikasi kurang.
  assert.deepEqual(m.missing, ["Komunikasi"]);
  // Total dua.
  assert.equal(m.total, 2);
  // Skor 50.
  assert.equal(m.score, 50);
  // Yang bukan skill tidak muncul.
  for (const bukan of ["Staf Merchandiser", "Berpengalaman diutamakan"]) assert.ok(![...m.matched, ...m.missing].includes(bukan), bukan);
});

// Menjamin: pembersih istilah menolak kalimat dan meloloskan skill pendek.
// Kenapa penting: ini penyaring utama semua daftar skill.
// Input: daftar buruk dan daftar baik.
// Harapan: null untuk yang buruk.
test("temuan 23: cleanSkillTerm menolak kalimat, frasa keterangan, dan peran; skill pendek lolos", () => {
  // Contoh yang harus ditolak.
  for (const bukan of [
    "Berpengalaman diutamakan",
    "Berpengalaman minimal 2 tahun",
    "Pengalaman di bidang sejenis",
    "Nilai plus",
    "Lebih disukai",
    "Mampu bekerja mandiri",
    "Memiliki kemampuan analisa",
    "Memiliki kemampuan menggunakan perangkat lunak komputer",
    "Mampu bekerja secara mandiri maupun tim",
    "IT SYSTEM DEVELOPMENT",
    "Responsible, proactive",
    "",
    "   ",
    42,
    null,
  // Tiap contoh menghasilkan null.
  ]) assert.equal(cleanSkillTerm(bukan), null, String(bukan));
  // Tanda daftar dan titik koma dibuang.
  assert.equal(cleanSkillTerm("- Excel;"), "Excel");
  // Skill satu kata lolos.
  assert.equal(cleanSkillTerm("Komunikasi"), "Komunikasi");
  // Singkatan lolos.
  assert.equal(cleanSkillTerm("SQL"), "SQL");
  // Frasa pendek lolos.
  assert.equal(cleanSkillTerm("Analisis data"), "Analisis data");
});

// Menjamin: skill sorotan tidak pernah berupa kalimat.
// Kenapa penting: kalimat syarat bukan hal yang bisa disorot.
// Input: kalimat, duplikat, bentuk rusak, daftar panjang.
// Harapan: bersih dan maksimal delapan.
test("temuan 24: Skill yang Disorot tidak pernah kalimat persyaratan, dengan atau tanpa skill profil", () => {
  // Contoh kalimat.
  const kalimat = [
    "Memiliki kemampuan menggunakan perangkat lunak komputer",
    "Memiliki kemampuan analisa yang baik",
    "Mampu bekerja secara mandiri maupun tim",
  ];
  // skill profil belum diketahui: kalimat persyaratan dibuang, duplikat dibuang
  // Semua dibuang.
  assert.deepEqual(highlightedSkills(kalimat), []);
  // Duplikat beda huruf besar digabung.
  assert.deepEqual(highlightedSkills([...kalimat, "Excel", "excel", "Komunikasi"]), ["Excel", "Komunikasi"]);
  // skill profil diketahui: kalimat tetap dibuang, dan hanya skill profil yang tampil
  // Dengan profil, hanya skill profil.
  assert.deepEqual(highlightedSkills([...kalimat, "Excel", "Komunikasi", "Docker"], ["Excel", "Komunikasi"]), ["Excel", "Komunikasi"]);
  // bentuk rusak tidak melempar
  // Bentuk rusak tidak melempar.
  for (const bad of [undefined, null, "Excel", 5, {}, [1, null, ""]]) assert.deepEqual(highlightedSkills(bad), []);
  // dibatasi 8 butir
  // Dibatasi delapan butir.
  assert.equal(highlightedSkills(["A1x", "B", "C", "D", "E", "F", "G", "H", "I", "J"].map((x) => `Skill ${x}`).map((x) => x.replace(/\d/g, ""))).length, 8);
});

// Menjamin: draf lama disaring saat ditampilkan.
// Kenapa penting: data lama masih berisi kalimat.
// Input: teks sumber.
// Harapan: semua tampilan memakai penyaring.
test("temuan 24: draf lama dengan kalimat di tailored_skills disaring saat ditampilkan, dan tampilan memakai highlightedSkills", () => {
  // Ulangi tiap file.
  for (const rel of ["../src/components/AIApplyModal.tsx", "../src/routes/applications.tsx"]) {
    // Memanggil penyaring.
    assert.match(read(rel), /highlightedSkills\(/, rel);
  }
  // Tidak menampilkan daftar mentah.
  assert.doesNotMatch(read("../src/routes/applications.tsx"), /selectedApp\.tailored_skills\.map/);
  // Draf persetujuan juga menyaring dengan skill profil.
  assert.match(read("../src/lib/draftApproval.ts"), /highlightedSkills\(app\.tailored_skills, profileSkills\)/);
});

// Menjamin: daftar skill yang belum dimiliki bersih dari judul dan syarat pendidikan.
// Kenapa penting: saran yang salah membuat pengguna belajar hal yang keliru.
// Input: keluaran model dan judul lowongan.
// Harapan: hanya skill.
test("temuan 29: daftar skill yang belum ada di profil membuang judul jabatan, kalimat persyaratan, dan syarat pendidikan", () => {
  // butir nyata dari uji klik 21 November 2026 (draf Staf Merchandiser)
  // Contoh keluaran model.
  const model = [
    "Staf Merchandiser",
    "Pendidikan S1 semua jurusan",
    "Pengalaman kerja merchandising",
    "Visual Merchandising",
    "Analisis penjualan",
    "Microsoft Excel",
  ];
  // Judul dan kalimat dibuang.
  assert.deepEqual(displaySkillGaps(model, "Staf Merchandiser"), ["Visual Merchandising", "Analisis penjualan", "Microsoft Excel"]);
  // judul yang lebih panjang memuat potongan "Staf Merchandiser"
  // Judul panjang yang memuat potongan itu.
  assert.deepEqual(displaySkillGaps(["Staf Merchandiser", "SQL"], "Staf Merchandiser - Fullstack Developer"), ["SQL"]);
  // huruf besar-kecil dan tanda baca pada judul tidak menghalangi
  // Beda huruf dan tanda baca tetap dikenali.
  assert.deepEqual(displaySkillGaps(["staf merchandiser"], "STAF MERCHANDISER (Jakarta)"), []);
  // skill kamus tetap skill walau kata itu ada di judul
  // Skill kamus tetap walau ada di judul.
  assert.deepEqual(displaySkillGaps(["React"], "React Developer"), ["React"]);
  // kata judul yang hanya potongan kata lain tidak ikut terbuang ("java" bukan bagian dari "javascript")
  // Potongan kata tidak ikut terbuang.
  assert.deepEqual(displaySkillGaps(["Java"], "JavaScript Developer"), ["Java"]);
  // tanpa judul, hanya penyaring frasa yang berlaku
  // Tanpa judul hanya penyaring frasa.
  assert.deepEqual(displaySkillGaps(model), ["Staf Merchandiser", "Visual Merchandising", "Analisis penjualan", "Microsoft Excel"]);
  // duplikat dibuang, batas 8 butir, bentuk rusak tidak melempar
  // Duplikat digabung.
  assert.deepEqual(displaySkillGaps(["Excel", "excel", "EXCEL"], ""), ["Excel"]);
  // Maksimal delapan.
  assert.equal(displaySkillGaps("ABCDEFGHIJ".split("").map((c) => `Skill ${c}`), "").length, 8);
  // Bentuk daftar rusak aman.
  for (const bad of [undefined, null, "Excel", 5, {}, [1, null, ""]]) assert.deepEqual(displaySkillGaps(bad, "x"), []);
  // Bentuk judul rusak aman.
  for (const badTitle of [undefined, null, 5, {}]) assert.deepEqual(displaySkillGaps(["Excel"], badTitle), ["Excel"]);
});

// Menjamin: tab Strategi AI menampilkan daftar yang sudah disaring.
// Kenapa penting: daftar mentah model tidak boleh lolos ke layar.
// Input: teks modal.
// Harapan: yang dipetakan adalah daftar bersih.
test("temuan 29: tab Strategi AI menampilkan daftar yang sudah disaring dengan judul lowongan", () => {
  // Baca modal.
  const src = read("../src/components/AIApplyModal.tsx");
  // Penyaring dipanggil dengan judul.
  assert.match(src, /displaySkillGaps\(skillGaps, jobTitle\)/);
  // Potong bagian tab strategi.
  const tab = src.slice(src.indexOf('activeTab === "strategy"'), src.indexOf("{/* Footer Actions */}"));
  // Menampilkan daftar bersih.
  assert.match(tab, /shownSkillGaps\.map\(/);
  // Daftar mentah tidak dipetakan.
  assert.doesNotMatch(tab, /[^n]skillGaps\.map\(/);
});

// Menjamin: draf lama disaring dengan skill profil.
// Kenapa penting: sorotan harus berupa skill yang benar-benar dimiliki.
// Input: butir lama dan profil.
// Harapan: irisan dengan ejaan profil.
test("temuan 30: draf lama disaring dengan skill profil saat ditampilkan (irisan, ejaan profil, kata utuh)", () => {
  // butir nyata dari draf lama Web3 Developer (uji klik 21 November 2026)
  // Isi draf lama.
  const lama = ["React", "Decentralized Applications", "Smart Contracts", "Blockchain Technology", "TypeScript"];
  // Skill profil.
  const profil = ["react", "TypeScript", "Tailwind CSS", "Git"];
  // hanya skill profil, ejaan profil
  // Hanya skill profil, ejaan profil.
  assert.deepEqual(highlightedSkills(lama, profil), ["react", "TypeScript"]);
  // skill profil belum diketahui (null): hanya penyaring frasa, perilaku lama
  // Profil belum diketahui: perilaku lama.
  assert.deepEqual(highlightedSkills(lama, null), lama);
  // Tanpa argumen sama.
  assert.deepEqual(highlightedSkills(lama), lama);
  // profil tanpa skill: tidak ada yang tampil
  // Profil kosong: tak ada yang tampil.
  assert.deepEqual(highlightedSkills(lama, []), []);
  // butir model yang memuat skill profil sebagai kata utuh dipetakan ke skill profil, dan duplikat dibuang
  // Butir lebih panjang dipetakan dan digabung.
  assert.deepEqual(highlightedSkills(["Smart Contracts", "Smart Contracts Development", "smart contracts"], ["Smart Contracts"]), ["Smart Contracts"]);
  // pencocokan kata utuh: "Java" bukan skill profil "JavaScript", dan skill dua huruf ("Go") hanya cocok bila sama persis
  // Kata utuh; Go harus persis.
  assert.deepEqual(highlightedSkills(["Java", "Go", "Google Cloud"], ["JavaScript", "Go"]), ["Go"]);
  // kalimat persyaratan tetap dibuang walau memuat skill profil
  // Kalimat tetap dibuang.
  assert.deepEqual(highlightedSkills(["Memiliki kemampuan React", "React"], ["React"]), ["React"]);
  // bentuk rusak tidak melempar
  // Bentuk rusak aman.
  for (const bad of [undefined, null, "React", 5, {}, [1, null, ""]]) assert.deepEqual(highlightedSkills(bad, profil), []);
});

// Menjamin: halaman Lamaran Saya memakai skill profil di detail dan daftar.
// Kenapa penting: dua tempat harus menampilkan hal sama.
// Input: teks halaman.
// Harapan: tiga panggilan berprofil dan galat tertangani.
test("temuan 30: Lamaran Saya memuat skill profil dan memakainya di jendela detail dan di daftar", () => {
  // Baca halaman.
  const src = read("../src/routes/applications.tsx");
  // Memuat skill profil.
  assert.match(src, /profileSkillList\(await profileService\.getSkillSource\(user\.id\)\)/);
  // Detail memakainya.
  assert.match(src, /highlightedSkills\(selectedApp\.tailored_skills, profileSkills\)/);
  // Daftar memakainya.
  assert.match(src, /highlightedSkills\(app\.tailored_skills, profileSkills\)/);
  // tidak ada pemanggilan tanpa skill profil yang tersisa
  // Tidak ada panggilan tanpa profil.
  assert.doesNotMatch(src, /highlightedSkills\((?:selectedApp|app)\.tailored_skills\)/);
  // galat memuat profil tidak menjatuhkan halaman: hanya dicatat, daftar memakai penyaring frasa
  // Galat hanya dicatat, halaman tetap jalan.
  assert.match(src, /catch \(err\) \{\s*console\.warn\("Skill profil belum bisa dimuat/);
});

// ---- temuan 34: satu jalur untuk jendela draf di Lowongan dan Lamaran Saya ----

// isi tailored_skills draf lama Web3 Developer yang tersimpan, dan skill profil akun uji (uji klik 21 November 2026)
const WEB3_TERSIMPAN = ["Privy Wallet", "Google Gemini", "Decentralized Applications", "Smart Contracts", "Blockchain Technology"];
const WEB3_PROFIL = ["Google Gemini", "Web3", "Privy Wallet"];

// Menjamin: draf menampilkan skill yang sama di semua tempat, bukan hasil hitungan lowongan.
// Kenapa penting: angka dan daftar yang berubah antar layar merusak kepercayaan.
// Input: draf Web3 dan profil.
// Harapan: hasil tetap dan konsisten.
test("temuan 34: draf Web3 Developer menampilkan skill yang sama di mana pun, bukan hasil computeMatch", () => {
  // tailored_skills tersimpan disaring dengan skill profil: ejaan profil, urutan draf
  // Disaring dengan profil, urutan draf.
  assert.deepEqual(highlightedSkills(WEB3_TERSIMPAN, WEB3_PROFIL), ["Privy Wallet", "Google Gemini"]);
  // computeMatch untuk lowongan yang menyebut Web3 menghasilkan ["Web3"]; itu bukan isi draf dan tidak lagi dipakai
  // Hitungan lowongan menghasilkan daftar lain.
  const m = computeMatch({ title: "Web3 Developer", description: "Membangun aplikasi Web3 dan smart contracts." }, WEB3_PROFIL);
  // Yaitu Web3, yang bukan isi draf.
  assert.deepEqual(m.matched, ["Web3"]);
  // masukan yang sama selalu keluaran yang sama, termasuk huruf besar-kecil dan duplikat
  // Masukan sama, keluaran sama.
  assert.deepEqual(highlightedSkills([...WEB3_TERSIMPAN, "privy wallet", "GOOGLE GEMINI"], WEB3_PROFIL), ["Privy Wallet", "Google Gemini"]);
  // skill profil yang bernama berangka ("Web3") lolos bila tersimpan di draf, walau penyaring frasa menolak angka
  // Skill berangka dari profil lolos.
  assert.deepEqual(highlightedSkills(["web3", "Smart Contracts"], WEB3_PROFIL), ["Web3"]);
  // Frasa dipetakan ke skill profil.
  assert.deepEqual(highlightedSkills(["Web3 Development"], WEB3_PROFIL), ["Web3"]);
  // angka tidak meloloskan butir yang bukan skill profil, dan tanpa skill profil aturan angka lama tetap berlaku
  // Angka tidak meloloskan yang bukan skill.
  assert.deepEqual(highlightedSkills(["Pendidikan S1 semua jurusan", "Web3 Development"], ["Excel"]), []);
  // Aturan angka lama tetap berlaku.
  assert.deepEqual(highlightedSkills(["Web3", "Pendidikan S1 semua jurusan"], null), []);
});

// Menjamin: Go tidak cocok dengan Google Gemini.
// Kenapa penting: pencocokan potongan huruf memberi hasil konyol.
// Input: kata mirip.
// Harapan: hanya kata utuh.
test("temuan 34: skill dua huruf 'Go' tidak cocok dengan 'Google Gemini'", () => {
  // butir "Go" pada draf, profil tanpa skill Go: dibuang
  // Go dibuang bila bukan skill profil.
  assert.deepEqual(highlightedSkills(["Go", "Google Gemini"], WEB3_PROFIL), ["Google Gemini"]);
  // Sendirian pun dibuang.
  assert.deepEqual(highlightedSkills(["Go"], WEB3_PROFIL), []);
  // skill profil "Go" hanya cocok dengan "Go" yang persis, tidak dengan Google Gemini atau Google Cloud
  // Go hanya cocok dengan Go.
  assert.deepEqual(highlightedSkills(["Go", "Google Gemini", "Google Cloud"], ["Go"]), ["Go"]);
  // Gemini tidak cocok Go.
  assert.deepEqual(highlightedSkills(["Google Gemini"], ["Go"]), []);
  // arah sebaliknya: butir "Gemini" menunjuk skill profil "Google Gemini" (kata utuh), ejaan profil dipakai
  // Gemini menunjuk Google Gemini.
  assert.deepEqual(highlightedSkills(["gemini"], WEB3_PROFIL), ["Google Gemini"]);
  // "Java" bukan "JavaScript"
  // Java bukan JavaScript.
  assert.deepEqual(highlightedSkills(["Java"], ["JavaScript"]), []);
});

// Menjamin: semua tempat memanggil penyaring dengan masukan sama.
// Kenapa penting: sumber beda berarti daftar beda.
// Input: teks sumber.
// Harapan: argumen sama dan satu definisi.
test("temuan 34: jendela draf, detail Lamaran Saya, dan hitungan kartu memanggil highlightedSkills dengan masukan yang sama", () => {
  // Baca modal.
  const modal = read("../src/components/AIApplyModal.tsx");
  // Baca halaman lamaran.
  const apps = read("../src/routes/applications.tsx");
  // masukan: isi mentah tailored_skills draf dan skill profil; tidak ada argumen kecocokan lowongan (computeMatch) lagi
  // Modal memakai isi draf dan profil.
  assert.match(modal, /highlightedSkills\(rawSkills, profileSkills\)/);
  // Detail sama.
  assert.match(apps, /highlightedSkills\(selectedApp\.tailored_skills, profileSkills\)/);
  // Daftar sama.
  assert.match(apps, /highlightedSkills\(app\.tailored_skills, profileSkills\)/);
  // Tidak memakai hasil kecocokan lowongan.
  assert.doesNotMatch(modal, /highlightedSkills\([^)]*match\??\.matched/);
  // Draf persetujuan juga tidak.
  assert.doesNotMatch(read("../src/lib/draftApproval.ts"), /matchedSkills/);
  // satu definisi saja
  // Cari definisi fungsi.
  const defs = [...read("../src/lib/matchScore.ts").matchAll(/export function highlightedSkills\(/g)];
  // Hanya satu.
  assert.equal(defs.length, 1);
});

// ---- temuan 29 (uji ulang): penyaring tidak membuang skill sungguhan, kotak hilang karena draf lama tidak menyimpan daftarnya ----

const BUTIR_STAF_MERCHANDISER = [
  "Staf Merchandiser",
  "Pendidikan S1 semua jurusan",
  "Pengalaman kerja merchandising",
  "Microsoft Office",
  "Microsoft Excel",
  "Java",
  "MySQL",
  "PostgreSQL",
  "Sistem pembelian",
];

// Menjamin: skill sungguhan tidak ikut terbuang oleh penyaring.
// Kenapa penting: penyaring terlalu galak menghilangkan informasi.
// Input: sembilan butir nyata dengan tiga judul.
// Harapan: enam skill utuh berurutan.
test("temuan 29: sembilan butir nyata Staf Merchandiser, hanya skill sungguhan yang tersisa dan urutannya dijaga", () => {
  // Yang harus tersisa.
  const skill = ["Microsoft Office", "Microsoft Excel", "Java", "MySQL", "PostgreSQL", "Sistem pembelian"];
  // Ulangi tiap judul.
  for (const judul of ["Staf Merchandiser - Fullstack Developer", "Staf Merchandiser", ""]) {
    // Saring.
    const hasil = displaySkillGaps(BUTIR_STAF_MERCHANDISER, judul);
    // Skill utuh dan berurutan.
    assert.deepEqual(hasil.filter((x) => skill.includes(x)), skill, `skill sungguhan utuh (judul: ${judul})`);
    // judul jabatan dibuang bila judul lowongan diketahui; syarat pendidikan dan kalimat pengalaman selalu dibuang
    // Syarat pendidikan dibuang.
    assert.equal(hasil.includes("Pendidikan S1 semua jurusan"), false);
    // Kalimat pengalaman dibuang.
    assert.equal(hasil.includes("Pengalaman kerja merchandising"), false);
    // Judul jabatan dibuang hanya bila judul diketahui.
    assert.equal(hasil.includes("Staf Merchandiser"), judul === "", `judul jabatan (judul: ${judul})`);
  }
  // masing-masing skill sungguhan lolos sendirian, tidak bergantung pada butir lain
  // Tiap skill lolos sendirian.
  for (const x of skill) assert.deepEqual(displaySkillGaps([x], "Staf Merchandiser - Fullstack Developer"), [x]);
});

// Menjamin: daftar kekurangan hanya ada untuk draf baru atau ditulis ulang.
// Kenapa penting: draf tersimpan tidak menyimpan daftar itu, jadi jangan dikarang.
// Input: teks modal.
// Harapan: dua titik pengisian saja.
test("temuan 29: daftar kesenjangan hanya ada untuk draf yang baru dibuat atau ditulis ulang, tidak untuk draf tersimpan", () => {
  // Baca modal.
  const src = read("../src/components/AIApplyModal.tsx");
  // kolom ai_applications tidak menyimpan skill yang belum ada di profil; daftar hanya datang dari analisis Edge Function
  // Dua pemanggilan: buat dan tulis ulang.
  assert.equal([...src.matchAll(/setSkillGaps\(/g)].length, 2, "buat draf dan tulis ulang");
  // Potong fungsi pemuat draf lama.
  const muat = src.slice(src.indexOf("const loadExistingDraft"), src.indexOf("}, [jobId]);", src.indexOf("const loadExistingDraft")));
  // Pemuat draf tidak mengisi daftar.
  assert.doesNotMatch(muat, /setSkillGaps/);
  // null (belum ada analisis) menyembunyikan kotak; daftar kosong tetap menampilkannya dengan keterangan
  // null menyembunyikan kotak.
  assert.match(src, /skillGaps === null \? null : displaySkillGaps\(skillGaps, jobTitle\)/);
  // Daftar kosong tetap tampil.
  assert.match(src, /shownSkillGaps !== null && \(/);
  // Keterangan saat kosong.
  assert.match(src, /Model tidak melaporkan kesenjangan skill/);
});

// Menjamin: kata peran di judul tidak menurunkan skor pelamar non-IT.
// Kenapa penting: dulu semua lowongan non-IT terpaksa 50 persen.
// Input: empat lowongan non-IT.
// Harapan: 100.
test("temuan 43: kata peran di judul lowongan tidak memaksa skor 50 persen pada pelamar non-IT", async () => {
  // import dinamis memuat modul saat tes berjalan.
  const { computeMatch } = await import("../src/lib/matchScore.ts");
  // Daftar kasus.
  const cases = [
    { title: "Staf Administrasi", description: "Menguasai Microsoft Excel.", profile: ["Microsoft Excel"] },
    { title: "Marketing Specialist", description: "Menguasai Canva dan copywriting.", profile: ["Canva", "Copywriting"] },
    { title: "Customer Service", description: "Menguasai komunikasi dan Excel.", profile: ["Komunikasi", "Excel"] },
    { title: "Operasional Lapangan", description: "Menguasai Microsoft Excel.", profile: ["Microsoft Excel"] },
  ];
  // Ulangi tiap kasus.
  for (const c of cases) {
    // Hitung.
    const m = computeMatch({ title: c.title, description: c.description }, c.profile);
    // Bisa dihitung.
    assert.equal(m.status, "ok", c.title);
    // Tidak ada kekurangan.
    assert.deepEqual(m.missing, [], c.title);
    // Skor penuh.
    assert.equal(m.score, 100, c.title);
  }
  // Peran tetap dihitung bila lowongan menyebutnya sebagai skill di deskripsi atau requirements.
  // Peran tetap dihitung bila diminta sebagai syarat.
  const withSkill = computeMatch({ title: "Staf Administrasi", description: "Menguasai Microsoft Excel.", requirements: ["Administrasi"] }, ["Microsoft Excel"]);
  // Bisa dihitung.
  assert.equal(withSkill.status, "ok");
  // Administrasi dianggap kurang.
  assert.ok(withSkill.missing.includes("Administrasi"));
  // Skor turun.
  assert.ok(withSkill.score < 100);
});

// Menjamin: standar dan sertifikasi berangka tetap skill.
// Kenapa penting: ISO 27001 sah, tetapi 3 tahun bukan skill.
// Input: dua daftar.
// Harapan: lolos dan ditolak.
test("skill berangka yang sah (standar dan sertifikasi) tidak dibuang; angka syarat lain tetap ditolak", async () => {
  // import dinamis.
  const { cleanSkillTerm } = await import("../src/lib/matchScore.ts");
  // Standar tetap utuh.
  for (const t of ["ISO 27001", "ISO 9001:2015", "SOC 2", "PCI DSS", "NIST 800-53", "ITIL 4"]) assert.equal(cleanSkillTerm(t), t, t);
  // Angka syarat ditolak.
  for (const t of ["3 tahun", "S1", "IPK 3.0", "Min. 2 tahun", "2 years", "IT SYSTEM DEVELOPMENT"]) assert.equal(cleanSkillTerm(t), null, t);
});

// Menjamin: skill hasil impor CV yang berhias tetap dicocokkan.
// Kenapa penting: akhiran seperti Dasar atau tanda HTML dulu membuat skor 0.
// Input: profil dengan kurung dan entitas HTML.
// Harapan: skor di atas 0.
test("UAT 2 Desember 2026: skill profil berhias hasil impor CV tetap dicocokkan (bukan 0%)", () => {
  // Lowongan analis data.
  const job = { title: "Data Analyst", description: "Kualifikasi: menguasai SQL, Microsoft Excel, Python, Tableau, dan Power BI." };
  // Skill berhias dari impor CV.
  const profile = ["SQL Dasar", "Python (Dasar)", "Microsoft Excel (Chart", "Pivot Table)", "Komunikasi &amp; Negosiasi"];
  // Hitung.
  const m = computeMatch(job as never, profile);
  // Bisa dihitung.
  assert.equal(m.status, "ok");
  // Skor lebih dari nol.
  assert.ok((m.score ?? 0) > 0, `skor ${m.score}`);
  // Tiap skill utama cocok.
  for (const s of ["SQL", "Python", "Excel"]) assert.ok(m.matched.some((x) => x.includes(s)), `${s} tidak cocok: ${m.matched}`);
});

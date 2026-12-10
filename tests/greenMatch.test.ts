// Menguji src/lib/greenMatch.ts (skor kecocokan per pengguna untuk kartu Karier Hijau) terhadap computeMatch/sortByMatch di matchScore.ts,
// plus teks green-career.tsx dan greenCareerService.ts. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk service skor + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // teks dan fungsi tampilan kecocokan hijau
  GREEN_MATCH_LOADING_TEXT,
  GREEN_MATCH_UNAVAILABLE_TEXT,
  greenMatchScore,
  greenMatchView,
} from "../src/lib/greenMatch.ts";
import { NO_JOB_SKILLS_TEXT, NO_PROFILE_SKILLS_TEXT, computeMatch, sortByMatch } from "../src/lib/matchScore.ts";  // teks netral dan penghitung skor bersama halaman Lowongan

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Tiga lowongan hijau dengan peran berbeda, semuanya dengan match_score global 90 seperti pada uji klik UAT.
const ANALYST = {  // lowongan analis: skill Excel, SQL, Python di requirements
  id: "g1", title: "Sustainability Analyst", company: "A", match_score: 90,
  description: "Analisis emisi karbon memakai Excel dan SQL, laporan ke tim.",
  requirements: ["Excel", "SQL", "Python"],
};
const ENGINEER = {  // lowongan engineer: skill AutoCAD dan lainnya
  id: "g2", title: "Renewable Energy Engineer", company: "B", match_score: 90,
  description: "Merancang instalasi surya. Requirements: AutoCAD, Hardware, Troubleshooting",
  requirements: ["AutoCAD", "Troubleshooting"],
};
const NO_SKILLS = { id: "g3", title: "Staf Lapangan", company: "C", match_score: 90, description: "Bekerja di lapangan.", requirements: [] };  // lowongan tanpa skill terbaca

// Skor per pengguna sama dengan computeMatch halaman Lowongan, bukan kolom global match_score.
test("greenMatchView: skor per pengguna sama dengan computeMatch halaman Lowongan, bukan jobs.match_score", () => {
  const skills = ["Excel", "SQL"];  // skill profil
  const v = greenMatchView(ANALYST, skills);  // tampilan kartu hijau
  const m = computeMatch(ANALYST, skills);  // skor dari halaman Lowongan
  assert.equal(v.kind, "score");  // jenis tampilan: skor
  assert.ok(v.kind === "score" && m.score !== null);
  if (v.kind === "score") {
    assert.equal(v.score, m.score);  // skor sama
    assert.notEqual(v.score, ANALYST.match_score);  // bukan angka global 90
    assert.equal(v.caption, `${m.matched.length} dari ${m.total} skill cocok`);  // keterangan jumlah skill cocok
    assert.deepEqual(v.matched, m.matched);  // daftar skill cocok sama
  }
});

// Peran berbeda untuk profil yang sama tidak lagi sama-sama 90 persen.
test("greenMatchView: peran berbeda untuk profil yang sama tidak lagi sama-sama 90%", () => {
  const skills = ["Excel", "SQL", "Python"];
  const a = greenMatchView(ANALYST, skills);
  const e = greenMatchView(ENGINEER, skills);
  assert.equal(a.kind, "score");  // analis: skor 100
  assert.equal(a.kind === "score" && a.score, 100);
  assert.equal(e.kind, "score");  // skor 100
  assert.equal(e.kind === "score" && e.score, 0);  // engineer: skor 0
  assert.deepEqual([ANALYST, ENGINEER].map((j) => greenMatchScore(j, skills)), [100, 0]);  // fungsi skor: [100, 0]
});

// Profil tanpa skill memberi keadaan netral yang sama dengan Lowongan, tanpa angka.
test("greenMatchView: profil tanpa skill memberi keadaan netral yang sama dengan Lowongan, tanpa angka", () => {
  for (const skills of [[], [" ", "a"]]) {  // dua bentuk profil kosong
    const v = greenMatchView(ANALYST, skills);
    assert.deepEqual(v, { kind: "no-profile-skills", text: NO_PROFILE_SKILLS_TEXT });  // teks netral
    assert.equal(greenMatchScore(ANALYST, skills), null);  // skor null
  }
});

// Lowongan tanpa skill terbaca tidak diberi angka.
test("greenMatchView: lowongan tanpa skill terbaca tidak diberi angka", () => {
  const v = greenMatchView(NO_SKILLS, ["Excel"]);
  assert.deepEqual(v, { kind: "no-job-skills", text: NO_JOB_SKILLS_TEXT });  // teks netral lowongan
  assert.equal(greenMatchScore(NO_SKILLS, ["Excel"]), null);  // skor null
});

// Skill belum dimuat atau gagal dimuat tidak pernah menjadi angka.
test("greenMatchView: skill belum dimuat atau gagal dimuat tidak pernah menjadi angka", () => {
  assert.deepEqual(greenMatchView(ANALYST, null), { kind: "loading", text: GREEN_MATCH_LOADING_TEXT });  // belum dimuat
  assert.deepEqual(greenMatchView(ANALYST, null, true), { kind: "unavailable", text: GREEN_MATCH_UNAVAILABLE_TEXT });  // gagal dimuat
  assert.equal(greenMatchScore(ANALYST, null), null);  // skor null
  assert.doesNotMatch(GREEN_MATCH_UNAVAILABLE_TEXT + GREEN_MATCH_LOADING_TEXT, /—/);  // teks tanpa tanda pisah panjang
});

// Urutan kartu hijau: skor tertinggi dulu, tanpa skor di akhir, urutan asal bila semua tanpa skor.
test("urutan kartu hijau: skor per pengguna tertinggi dulu, tanpa skor di akhir, urutan asal bila sama", () => {
  const skills = ["Excel", "SQL", "Python"];
  const jobs = [NO_SKILLS, ENGINEER, ANALYST];
  const sorted = sortByMatch(jobs, (j) => greenMatchScore(j, skills));  // urutkan memakai skor per pengguna
  assert.deepEqual(sorted.map((j) => j.id), ["g1", "g2", "g3"]);  // urutan: analis, engineer, tanpa skor
  // tanpa skill profil semua tanpa skor, urutan asal dipertahankan
  assert.deepEqual(sortByMatch(jobs, (j) => greenMatchScore(j, [])).map((j) => j.id), ["g3", "g2", "g1"]);  // tanpa skill profil: urutan asal
});

// Karier Hijau: kartu tidak membaca job.match_score, memuat skill lewat profileService.
test("Karier Hijau: kartu tidak membaca job.match_score, memuat skill lewat profileService, memakai greenMatchView", () => {
  const src = read("../src/routes/green-career.tsx");  // baca source halaman
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ""), /match_score/);  // tanpa match_score di kode
  assert.match(src, /import \{ greenMatchView, type GreenMatchView \} from "@\/lib\/greenMatch"/);  // impor tampilan hijau
  assert.match(src, /import \{ profileSkillList, sortByMatch \} from "@\/lib\/matchScore"/);  // impor daftar skill dan pengurut
  assert.match(src, /profileSkillList\(await profileService\.getSkillSource\(userId\)\)/);  // skill dimuat lewat profileService
  assert.match(src, /greenMatchView\(j, profileSkills, skillsFailed\)/);  // tampilan dihitung per lowongan
  assert.match(src, /<MatchBlock view=\{view\} \/>/);  // blok kecocokan dirender
  // label tetap, tetapi angka hanya dari skor per pengguna; tanpa skor tampil strip dan alasan
  assert.match(src, /Kecocokan dengan profilmu/);  // label tetap
  assert.match(src, /score === null \?/);  // tanpa skor: strip dan alasan
  // skill dimuat bersama daftar, dan gagal memuat tidak dianggap "tanpa skill"
  assert.match(src, /Promise\.all\(\[greenCareerService\.listGreenJobs\(\), loadProfileSkills\(\)\]\)/);  // skill dimuat bersama daftar
  assert.match(src, /setProfileSkills\(null\);\s*setSkillsFailed\(true\)/);  // gagal memuat bukan tanpa skill
  // tautan ke Profil punya target sentuh 44px
  assert.match(src, /to="\/profile" className="inline-flex min-h-11/);  // tautan ke Profil cukup besar disentuh
});

// greenCareerService tetap membaca match_score global, tetapi diberi keterangan tidak ditampilkan.
test("greenCareerService: match_score global tetap dibaca tetapi diberi keterangan tidak ditampilkan", () => {
  const src = read("../src/services/greenCareerService.ts");  // baca source layanan
  assert.match(src, /Kolom global untuk semua pengguna; tidak ditampilkan sebagai kecocokan/);  // keterangan ada
});

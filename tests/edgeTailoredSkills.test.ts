// Menguji supabase/functions/_shared/tailored-skills.ts (memilih skill yang disorot di draf lamaran) dan teks Edge Function generate-application.
// Jenis: unit (pemilih skill) + pembaca teks, karena Edge Function berjalan di Deno. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk helper + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { selectTailoredSkills } from "../supabase/functions/_shared/tailored-skills.ts";  // pemilih skill yang dites

// Edge Function generate-application berjalan di Deno dan tidak bisa dijalankan di sini, jadi pengaitannya diperiksa
// lewat teks sumber dan pemilih skillnya dites langsung. Uji klik produksi 21 November 2026, temuan 24.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif
const FN = "../supabase/functions/generate-application/index.ts";  // lokasi source Edge Function

const PROFILE = ["Excel", "Komunikasi", "React Native", "Go"];  // skill di profil pengguna
const JOB_TEXT = "Staf Merchandiser\nMengelola stok dengan Excel. Memiliki kemampuan analisa yang baik\n[\"Mampu bekerja secara mandiri maupun tim\"]";  // teks lowongan contoh

// Kalimat persyaratan dari keluaran model tidak boleh menjadi skill yang disorot.
test("temuan 24: kalimat persyaratan dari keluaran model tidak pernah menjadi skill yang disorot", () => {
  const model = [  // butir keluaran model (kalimat, bukan skill)
    "Memiliki kemampuan menggunakan perangkat lunak komputer",
    "Memiliki kemampuan analisa yang baik",
    "Mampu bekerja secara mandiri maupun tim",
  ];
  assert.deepEqual(selectTailoredSkills(model, PROFILE, JOB_TEXT), ["Excel"]);  // hanya Excel yang ada di profil dan teks lowongan
  assert.deepEqual(selectTailoredSkills(model, PROFILE, "Staf gudang"), []);  // lowongan tanpa skill -> kosong
});

// Hasil memakai ejaan profil dan hanya butir yang ada di profil.
test("temuan 24: hasil memakai ejaan profil dan hanya butir yang ada di profil", () => {
  assert.deepEqual(selectTailoredSkills(["excel", "KOMUNIKASI", "Python"], PROFILE, ""), ["Excel", "Komunikasi"]);  // huruf besar kecil dinormalkan ke ejaan profil
  // butir model "React" menunjuk skill profil "React Native"
  assert.deepEqual(selectTailoredSkills(["React"], PROFILE, ""), ["React Native"]);  // butir React menunjuk React Native
  // skill di luar profil (Python) tidak masuk walau disebut lowongan
  assert.deepEqual(selectTailoredSkills(["Python"], PROFILE, "Menguasai Python"), []);  // skill di luar profil tidak masuk
});

// Skill profil yang disebut lowongan ikut; skill dua huruf tidak dicocokkan ke teks bebas.
test("temuan 24: skill profil yang disebut lowongan ikut, skill dua huruf tidak dicocokkan ke teks bebas", () => {
  assert.deepEqual(selectTailoredSkills([], PROFILE, "Wajib menguasai Excel dan komunikasi tim"), ["Excel", "Komunikasi"]);  // Excel dan Komunikasi dari teks lowongan
  // "Go" adalah kata biasa di teks lowongan
  assert.deepEqual(selectTailoredSkills([], ["Go"], "Ready to go the extra mile"), []);  // Go adalah kata biasa di teks
  // potongan kata tidak dihitung: "java" bukan "javascript"
  assert.deepEqual(selectTailoredSkills([], ["Java"], "Menguasai JavaScript"), []);  // java bukan javascript
});

// Bentuk rusak tidak melempar, duplikat dibuang, dibatasi delapan.
test("temuan 24: bentuk rusak tidak melempar, duplikat dibuang, dibatasi delapan", () => {
  for (const bad of [undefined, null, "Excel", 7, {}, [1, null, {}]]) assert.deepEqual(selectTailoredSkills(bad, PROFILE, ""), []);  // input rusak -> daftar kosong
  assert.deepEqual(selectTailoredSkills(["Excel", "excel", "Excel"], PROFILE, "Excel"), ["Excel"]);  // duplikat dibuang
  assert.deepEqual(selectTailoredSkills(["Excel"], [], "Excel"), []);  // profil kosong -> kosong
  const many = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet"];
  assert.equal(selectTailoredSkills(many, many, "").length, 8);  // maksimal delapan
});

// Tes pembaca teks: Edge Function memakai pemilih ini dan prompt melarang kalimat dari lowongan.
test("temuan 24: Edge Function memakai pemilih ini dan prompt melarang kalimat dari lowongan", () => {
  const src = read(FN);  // baca source Edge Function
  assert.match(src, /import \{ selectTailoredSkills \} from "\.\.\/_shared\/tailored-skills\.ts";/);  // impor pemilih
  assert.match(src, /const tailoredSkills = selectTailoredSkills\(\s*parsed\.tailoredSkills,\s*profileFacts\.skills,/);  // dipanggil dengan hasil model dan skill profil
  assert.match(src, /tailoredSkills,\n/);
  assert.match(src, /highlighted_skills: tailoredSkills/);  // disimpan ke highlighted_skills
  assert.doesNotMatch(src, /tailoredSkills: parsed\.tailoredSkills \?\? \[\]/);  // tidak memakai keluaran model mentah
  assert.match(src, /copied exactly from the candidate's Skills list[^"]*never sentences or requirements taken from the job posting/);  // prompt melarang kalimat dari lowongan
});

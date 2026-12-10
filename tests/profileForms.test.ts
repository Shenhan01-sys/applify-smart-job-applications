// Tes unit + pembaca-source untuk src/lib/profileForms.ts (validasi dan pemetaan formulir profil: pengalaman, pendidikan, skill, profil dasar) dan src/lib/workExperienceNotesWrite.ts.
// Selain fungsi murni, tes membaca database/schema.sql untuk memastikan kolom yang ditulis editor benar-benar ada, dan membaca source route serta komponen profil sebagai teks lalu mencocokkan regex.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test FormRequest (aturan validasi) dan feature test yang membandingkan kolom fillable dengan skema migrasi.
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import { readFileSync } from "node:fs";
import {
  FINISHED_COMPLETE_HEADING,
  FINISHED_INCOMPLETE_HEADING,
  PROFILE_COLUMNS,
  buildProfileRow,
  educationToForm,
  emptyEducationForm,
  emptyExperienceForm,
  emptySkillForm,
  experienceToForm,
  finishedKind,
  formatMonthYear,
  normalizeAchievements,
  parseDecimal,
  parseYear,
  profileGaps,
  skillToForm,
  sortEducation,
  sortExperiences,
  sortSkills,
  splitLines,
  splitList,
  toDbDate,
  toMonthInput,
  validateEducation,
  validateExperience,
  validateSkill,
  type EducationForm,
  type ExperienceForm,
  type SkillForm,
} from "../src/lib/profileForms.ts";

const NOW = new Date("2026-11-18T08:00:00.000Z"); // tanggal tetap agar validasi tanggal deterministik
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper: baca file relatif sebagai teks

/** Column names of one table in database/schema.sql (read only; the file is the source of truth). */
function schemaColumns(table: string): Set<string> { // ambil nama kolom satu tabel dari schema.sql
  const sql = read("../../database/schema.sql"); // baca skema SQL
  const m = new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`).exec(sql); // regex: blok create table untuk tabel itu
  assert.ok(m, `tabel ${table} tidak ditemukan di schema.sql`); // tabel harus ditemukan
  const cols = new Set<string>(); // himpunan nama kolom
  for (const line of m![1].split("\n")) { // periksa tiap baris definisi
    const c = /^\s{2}([a-z_]+)\s+(?:uuid|text|integer|numeric|boolean|jsonb|date|timestamptz)\b/.exec(line); // regex: nama kolom diikuti tipe data yang dikenal
    if (c) cols.add(c[1]); // simpan nama kolom
  }
  return cols; // kembalikan himpunan
}

const okExperience = (over: Partial<ExperienceForm> = {}): ExperienceForm => ({ // pembantu: isian pengalaman yang sah, boleh ditimpa
  ...emptyExperienceForm(),
  company_name: "PT Maju Jaya",
  role_title: "Staf Administrasi",
  start_date: "2023-06",
  end_date: "2024-08",
  ...over,
});

const okEducation = (over: Partial<EducationForm> = {}): EducationForm => ({ // pembantu: isian pendidikan yang sah, boleh ditimpa
  ...emptyEducationForm(),
  institution: "Universitas Kristen Duta Wacana",
  degree: "S1",
  field_of_study: "Sistem Informasi",
  start_year: "2022",
  end_year: "2026",
  gpa: "3,75",
  ...over,
});

const okSkill = (over: Partial<SkillForm> = {}): SkillForm => ({ ...emptySkillForm(), name: "Microsoft Excel", ...over }); // pembantu: isian skill yang sah, boleh ditimpa

// ---- helpers ----

// parseDecimal: koma dan titik sama, sedangkan teks, kosong, dan Infinity ditolak.
test("parseDecimal: koma dan titik sama; teks, kosong, dan Infinity ditolak", () => {
  assert.equal(parseDecimal("3,75"), 3.75); // koma desimal
  assert.equal(parseDecimal("3.75"), 3.75); // titik desimal
  assert.equal(parseDecimal(" 4 "), 4); // spasi dipangkas
  assert.equal(parseDecimal(""), undefined); // kosong: tidak terbaca
  assert.equal(parseDecimal("abc"), undefined);
  assert.equal(parseDecimal("-1"), undefined); // negatif ditolak
  assert.equal(parseDecimal(Infinity), undefined); // Infinity ditolak
});

// parseYear: hanya empat digit yang diterima.
test("parseYear: hanya empat digit", () => {
  assert.equal(parseYear("2024"), 2024); // empat digit
  assert.equal(parseYear("24"), undefined); // dua digit ditolak
  assert.equal(parseYear("20245"), undefined); // lima digit ditolak
  assert.equal(parseYear(""), undefined);
});

// Tanggal: bulan menjadi tanggal 1, tanggal mustahil ditolak, dan nilai DB dikembalikan ke input bulan.
test("tanggal: bulan menjadi tanggal 1, tanggal mustahil ditolak, kembali ke input bulan", () => {
  assert.equal(toDbDate("2023-06"), "2023-06-01"); // bulan menjadi tanggal 1
  assert.equal(toDbDate("2023-06-15"), "2023-06-01"); // hari dibuang
  assert.equal(toDbDate("2023-13"), undefined); // bulan 13 tidak ada
  assert.equal(toDbDate("2023-02-31"), undefined); // 31 Februari tidak ada
  assert.equal(toDbDate("bulan lalu"), undefined);
  assert.equal(toMonthInput("2023-06-01"), "2023-06"); // tanggal DB kembali ke input bulan
  assert.equal(toMonthInput(null), ""); // null menjadi teks kosong
  assert.equal(formatMonthYear("2023-05-01"), "Mei 2023"); // format bulan Indonesia
  assert.equal(formatMonthYear(undefined), "");
});

// splitLines dan splitList memangkas teks, membuang nilai kosong dan duplikat tanpa peduli huruf besar.
test("splitLines dan splitList: pangkas, buang kosong dan duplikat tanpa peduli huruf besar", () => {
  assert.deepEqual(splitLines(" a \n\nA\nb\r\nc "), ["a", "b", "c"]); // baris kembar dibuang
  assert.deepEqual(splitList("Excel, excel ; SQL\nPython,, "), ["Excel", "SQL", "Python"]); // pemisah koma, titik koma, dan baris baru
});

// normalizeAchievements menerima teks, objek berjudul dan rincian dari data awal, JSON berbentuk teks, dan membuang sampah.
test("normalizeAchievements: string, objek {title, detail} dari seed, JSON teks, dan sampah", () => {
  assert.deepEqual(normalizeAchievements(["Naik jabatan", " "]), ["Naik jabatan"]); // teks biasa, spasi dibuang
  assert.deepEqual(normalizeAchievements([{ title: "Target tercapai", detail: "Kontribusi positif tim" }]), ["Target tercapai: Kontribusi positif tim"]);
  assert.deepEqual(normalizeAchievements('["a","b"]'), ["a", "b"]); // JSON dalam bentuk teks
  assert.deepEqual(normalizeAchievements(null), []); // null: kosong
  assert.deepEqual(normalizeAchievements("bukan json"), []); // bukan JSON: kosong
  assert.deepEqual(normalizeAchievements([{ foo: 1 }, 5]), []); // objek tanpa judul dan angka: kosong
});

// ---- pengalaman kerja ----

// Pengalaman: isian sah menjadi baris yang sesuai kolom tabel work_experiences.
test("pengalaman: isian sah menjadi baris yang sesuai kolom work_experiences", () => {
  const r = validateExperience(okExperience({ description: " Mengelola arsip ", achievements: "A\nA\nB", skills_used: "Excel, excel, SQL" }), NOW); // isian sah dengan spasi dan duplikat
  assert.equal(r.ok, true); // lolos validasi
  if (!r.ok) return; // penjaga tipe: hentikan bila gagal
  assert.deepEqual(r.row, {
    company_name: "PT Maju Jaya",
    role_title: "Staf Administrasi",
    employment_type: "full-time",
    location_type: "on-site",
    start_date: "2023-06-01",
    end_date: "2024-08-01",
    is_current: false,
    description: "Mengelola arsip",
    achievements: ["A", "B"],
    skills_used: ["Excel", "SQL"],
  });
});

// Pengalaman: perusahaan, posisi, dan tanggal mulai wajib, dengan pesan galat per kolom.
test("pengalaman: perusahaan, posisi, dan tanggal mulai wajib; pesan galat per kolom", () => {
  const r = validateExperience({ ...emptyExperienceForm() }, NOW); // formulir kosong
  assert.equal(r.ok, false); // gagal
  if (r.ok) return;
  assert.ok(r.errors.company_name); // galat nama perusahaan
  assert.ok(r.errors.role_title); // galat posisi
  assert.ok(r.errors.start_date); // galat tanggal mulai
  assert.ok(r.errors.end_date); // galat tanggal selesai
});

// Pengalaman: masih bekerja berarti tanpa tanggal selesai. Selesai sebelum mulai dan tanggal masa depan ditolak.
test("pengalaman: masih bekerja = tanpa tanggal selesai; selesai sebelum mulai ditolak; tanggal masa depan ditolak", () => {
  const cur = validateExperience(okExperience({ is_current: true, end_date: "2020-01" }), NOW); // masih bekerja walau tanggal selesai terisi
  assert.equal(cur.ok, true); // lolos
  if (cur.ok) {
    assert.equal(cur.row.end_date, null); // tanggal selesai dikosongkan
    assert.equal(cur.row.is_current, true); // ditandai sedang berjalan
  }
  const before = validateExperience(okExperience({ start_date: "2024-08", end_date: "2023-06" }), NOW); // selesai sebelum mulai
  assert.equal(before.ok, false);
  if (!before.ok) assert.match(before.errors.end_date!, /sebelum tanggal mulai/); // regex: pesan sebelum tanggal mulai
  const future = validateExperience(okExperience({ start_date: "2027-01", is_current: true }), NOW); // mulai di masa depan
  assert.equal(future.ok, false);
  if (!future.ok) assert.match(future.errors.start_date!, /masa depan/); // regex: pesan masa depan
  const futureEnd = validateExperience(okExperience({ end_date: "2027-03" }), NOW); // selesai di masa depan
  assert.equal(futureEnd.ok, false);
  // bulan berjalan masih boleh
  assert.equal(validateExperience(okExperience({ start_date: "2026-11", end_date: "2026-11" }), NOW).ok, true); // bulan berjalan lolos
});

// Pengalaman: batas panjang dan jumlah untuk nama, deskripsi, pencapaian, dan skill.
test("pengalaman: batas panjang dan jumlah (nama, deskripsi, pencapaian, skill)", () => {
  const long = "x".repeat(121); // teks 121 karakter melebihi batas
  const r = validateExperience(okExperience({ company_name: long, role_title: long, description: "y".repeat(2001), achievements: Array.from({ length: 11 }, (_, i) => `p${i}`).join("\n"), skills_used: Array.from({ length: 21 }, (_, i) => `s${i}`).join(",") }), NOW); // semua kolom melewati batas
  assert.equal(r.ok, false);
  if (r.ok) return;
  assert.ok(r.errors.company_name && r.errors.role_title && r.errors.description && r.errors.achievements && r.errors.skills_used); // semua kolom bergalat
});

// Pengalaman: jenis pekerjaan dan model kerja di luar daftar ditolak.
test("pengalaman: jenis pekerjaan dan model kerja di luar daftar ditolak", () => {
  const r = validateExperience(okExperience({ employment_type: "hacker", location_type: "bulan" }), NOW); // nilai tidak dikenal
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.errors.employment_type && r.errors.location_type); // galat per kolom
});

// Pengalaman: baris dari basis data, termasuk pencapaian berbentuk objek, bisa dibuka ke formulir lalu disimpan ulang.
test("pengalaman: baris dari basis data (termasuk pencapaian objek seed) bisa dibuka ke formulir lalu disimpan ulang", () => {
  const row = { // baris seperti dari basis data
    company_name: "Kredivo", role_title: "Analis", employment_type: "full-time", location_type: "on-site",
    start_date: "2022-03-01", end_date: null, is_current: true, description: "Bekerja sebagai Analis.",
    achievements: [{ title: "Target tercapai", detail: "Kontribusi positif tim" }], skills_used: ["SQL", "Excel"],
  };
  const form = experienceToForm(row); // ubah ke formulir
  assert.equal(form.start_date, "2022-03"); // tanggal menjadi input bulan
  assert.equal(form.end_date, ""); // masih berjalan: tanggal selesai kosong
  assert.equal(form.achievements, "Target tercapai: Kontribusi positif tim"); // pencapaian objek diratakan menjadi teks
  const back = validateExperience(form, NOW); // simpan ulang lewat validasi
  assert.equal(back.ok, true); // lolos
  if (back.ok) {
    assert.equal(back.row.start_date, "2022-03-01"); // tanggal kembali ke tanggal 1
    assert.equal(back.row.is_current, true);
    assert.deepEqual(back.row.skills_used, ["SQL", "Excel"]);
  }
});

// Pengalaman: urut terbaru dulu, dan yang masih berjalan lebih dulu pada tanggal mulai yang sama.
test("pengalaman: urut terbaru dulu; yang masih berjalan lebih dulu pada tanggal mulai sama", () => {
  const sorted = sortExperiences([ // tiga peran uji
    { id: "a", start_date: "2020-01-01", is_current: false },
    { id: "b", start_date: "2022-05-01", is_current: false },
    { id: "c", start_date: "2022-05-01", is_current: true },
  ]);
  assert.deepEqual(sorted.map((x) => x.id), ["c", "b", "a"]); // yang berjalan lebih dulu pada tanggal sama
});

// ---- pendidikan ----

// Pendidikan: isian sah, IPK memakai koma, dan skala bawaan 4.
test("pendidikan: isian sah, IPK memakai koma, skala bawaan 4", () => {
  const r = validateEducation(okEducation(), NOW); // validasi isian sah
  assert.equal(r.ok, true); // lolos
  if (!r.ok) return;
  assert.deepEqual(r.row, {
    institution: "Universitas Kristen Duta Wacana",
    degree: "S1",
    field_of_study: "Sistem Informasi",
    start_year: 2022,
    end_year: 2026,
    is_current: false,
    gpa: 3.75,
    max_gpa: 4,
    description: null,
  });
});

// Pendidikan: institusi, jenjang, dan tahun masuk wajib, dan tahun harus empat digit.
test("pendidikan: institusi, jenjang, tahun masuk wajib; tahun harus empat digit", () => {
  const r = validateEducation({ ...emptyEducationForm() }, NOW); // formulir kosong
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.errors.institution && r.errors.degree && r.errors.start_year && r.errors.end_year); // galat di empat kolom
  const bad = validateEducation(okEducation({ start_year: "22", end_year: "abcd" }), NOW); // tahun bukan empat digit
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.ok(bad.errors.start_year && bad.errors.end_year); // galat di tahun masuk dan keluar
});

// Pendidikan: lulus sebelum masuk, lulus terlalu jauh, dan masuk di masa depan ditolak. Masih menempuh berarti tanpa tahun lulus.
test("pendidikan: lulus sebelum masuk, lulus terlalu jauh, masuk di masa depan ditolak; masih menempuh tanpa tahun lulus", () => {
  const a = validateEducation(okEducation({ start_year: "2024", end_year: "2022" }), NOW); // lulus sebelum masuk
  assert.equal(a.ok, false);
  if (!a.ok) assert.match(a.errors.end_year!, /sebelum tahun masuk/); // regex: pesan sebelum tahun masuk
  const b = validateEducation(okEducation({ end_year: "2040" }), NOW); // lulus terlalu jauh
  assert.equal(b.ok, false);
  const c = validateEducation(okEducation({ start_year: "2030", end_year: "2031" }), NOW); // masuk di masa depan
  assert.equal(c.ok, false);
  if (!c.ok) assert.ok(c.errors.start_year);
  const cur = validateEducation(okEducation({ is_current: true, end_year: "1999" }), NOW); // masih menempuh walau tahun lulus terisi
  assert.equal(cur.ok, true);
  if (cur.ok) {
    assert.equal(cur.row.end_year, null); // tahun lulus dikosongkan
    assert.equal(cur.row.is_current, true);
  }
  // masih menempuh dan lulus 2029 (perkiraan) boleh tanpa centang juga
  assert.equal(validateEducation(okEducation({ end_year: "2029" }), NOW).ok, true);
});

// Pendidikan: IPK di atas skala, bukan angka, atau skala tidak masuk akal ditolak. Tanpa IPK berarti tanpa skala.
test("pendidikan: IPK di atas skala, bukan angka, atau skala tidak masuk akal ditolak; tanpa IPK = tanpa skala", () => {
  const over = validateEducation(okEducation({ gpa: "4,5" }), NOW); // IPK di atas skala
  assert.equal(over.ok, false);
  if (!over.ok) assert.match(over.errors.gpa!, /skala/); // regex: pesan menyebut skala
  assert.equal(validateEducation(okEducation({ gpa: "tiga" }), NOW).ok, false); // IPK bukan angka
  assert.equal(validateEducation(okEducation({ gpa: "3", max_gpa: "0" }), NOW).ok, false); // skala nol
  assert.equal(validateEducation(okEducation({ gpa: "3", max_gpa: "1000" }), NOW).ok, false); // skala terlalu besar
  const none = validateEducation(okEducation({ gpa: "", max_gpa: "4" }), NOW); // tanpa IPK
  assert.equal(none.ok, true);
  if (none.ok) assert.deepEqual([none.row.gpa, none.row.max_gpa], [null, null]); // IPK dan skala dikosongkan
  const ten = validateEducation(okEducation({ gpa: "85", max_gpa: "100" }), NOW); // skala 100 sah
  assert.equal(ten.ok, true);
});

// Pendidikan: dari baris basis data ke formulir lalu kembali, dengan urutan tahun masuk terbaru.
test("pendidikan: dari baris basis data ke formulir dan kembali; urut tahun masuk terbaru", () => {
  const form = educationToForm({ institution: "UGM", degree: "S1", field_of_study: null, start_year: 2018, end_year: 2022, is_current: false, gpa: 3.4, max_gpa: 4, description: null }); // baris DB ke formulir
  assert.equal(form.gpa, "3.4"); // IPK menjadi teks
  assert.equal(form.field_of_study, ""); // bidang kosong menjadi teks kosong
  assert.equal(validateEducation(form, NOW).ok, true); // simpan ulang lolos
  assert.deepEqual(sortEducation([{ start_year: 2010 }, { start_year: 2020 }]).map((x) => x.start_year), [2020, 2010]); // urut tahun masuk terbaru
});

// ---- skill ----

// Skill: isian sah dengan sumber manual, belum terverifikasi, dan lama pemakaian opsional.
test("skill: isian sah; sumber manual, belum terverifikasi, lama pemakaian opsional", () => {
  const r = validateSkill(okSkill({ name: "  Microsoft   Excel ", proficiency_level: "4", years_experience: "2,5" })); // skill dengan spasi berlebih
  assert.equal(r.ok, true); // lolos
  if (!r.ok) return;
  assert.deepEqual(r.row, { name: "Microsoft Excel", category: "technical", proficiency_level: 4, years_experience: 2.5, is_verified: false, source: "manual" }); // baris skill: nama dirapikan dan tingkat 4
  const noYears = validateSkill(okSkill()); // tanpa lama pemakaian
  assert.equal(noYears.ok && noYears.row.years_experience, null); // lama pemakaian null
});

// Skill: nama wajib dan tidak kembar (tanpa peduli huruf besar), tingkat 1 sampai 5, lama pemakaian 0 sampai 60.
test("skill: nama wajib dan tidak kembar (tanpa peduli huruf besar), tingkat 1 sampai 5, lama 0 sampai 60", () => {
  assert.equal(validateSkill(okSkill({ name: " " })).ok, false); // nama kosong ditolak
  const dup = validateSkill(okSkill({ name: "excel" }), { existing: [{ id: "1", name: "Excel" }] }); // nama kembar tanpa peduli huruf besar
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.match(dup.errors.name!, /sudah ada/); // regex: pesan sudah ada
  // mengubah skill yang sama tidak bentrok dengan dirinya
  assert.equal(validateSkill(okSkill({ name: "excel" }), { existing: [{ id: "1", name: "Excel" }], editingId: "1" }).ok, true); // mengubah skill sendiri tidak bentrok
  assert.equal(validateSkill(okSkill({ proficiency_level: "0" })).ok, false); // tingkat 0 ditolak
  assert.equal(validateSkill(okSkill({ proficiency_level: "6" })).ok, false); // tingkat 6 ditolak
  assert.equal(validateSkill(okSkill({ proficiency_level: "2,5" })).ok, false); // tingkat desimal ditolak
  assert.equal(validateSkill(okSkill({ years_experience: "61" })).ok, false); // lama 61 tahun ditolak
  assert.equal(validateSkill(okSkill({ years_experience: "abc" })).ok, false);
  assert.equal(validateSkill(okSkill({ category: "sihir" })).ok, false); // kategori tidak dikenal
  assert.equal(validateSkill(okSkill({ name: "x".repeat(61) })).ok, false); // nama terlalu panjang
});

// Skill: batas 50 hanya untuk skill baru, dan urutan tingkat tertinggi lalu nama.
test("skill: batas 50 skill hanya berlaku untuk skill baru; urut tingkat tertinggi lalu nama", () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ id: String(i), name: `S${i}` })); // 50 skill yang sudah ada
  assert.equal(validateSkill(okSkill({ name: "Baru" }), { existing: many }).ok, false); // skill baru melewati batas
  assert.equal(validateSkill(okSkill({ name: "S1x" }), { existing: many, editingId: "1" }).ok, true); // mengubah skill lama tetap boleh
  const sorted = sortSkills([{ name: "B", proficiency_level: 3 }, { name: "A", proficiency_level: 3 }, { name: "C", proficiency_level: 5 }]); // tiga skill uji
  assert.deepEqual(sorted.map((x) => x.name), ["C", "A", "B"]); // tingkat tertinggi dulu, lalu nama
  assert.equal(skillToForm({ name: "Go", category: null, proficiency_level: 9, years_experience: null }).proficiency_level, "3"); // tingkat di luar rentang dikembalikan ke 3
});

// ---- profil dasar ----

// Profil dasar: kolom email tidak pernah masuk baris profiles (kolomnya tidak ada), dan URL dicek.
test("profil dasar: `email` tidak pernah masuk baris profiles (kolomnya tidak ada) dan URL dicek", () => {
  const base = { full_name: " Budi Uji ", current_title: "", location: "Yogyakarta", experience_years: 0, phone: "+62 812-3456-7890", email: "budi@example.test", linkedin_url: "https://linkedin.com/in/budi", portfolio_url: "" }; // data dasar contoh, termasuk email
  const r = buildProfileRow(base); // bentuk baris profil
  assert.equal(r.ok, true); // lolos
  if (!r.ok) return;
  assert.equal("email" in r.row, false); // kolom email tidak ikut
  assert.deepEqual(Object.keys(r.row).sort(), [...PROFILE_COLUMNS].sort()); // kolom persis sama dengan daftar kolom
  assert.equal(r.row.full_name, "Budi Uji"); // nama dipangkas
  assert.equal(r.row.current_title, null); // jabatan kosong menjadi null

  assert.equal(buildProfileRow({ ...base, full_name: "" }).ok, false); // nama kosong ditolak
  assert.equal(buildProfileRow({ ...base, linkedin_url: "javascript:alert(1)" }).ok, false); // URL berbahaya ditolak
  assert.equal(buildProfileRow({ ...base, portfolio_url: "www.situs.com" }).ok, false); // URL tanpa skema ditolak
  assert.equal(buildProfileRow({ ...base, phone: "abc" }).ok, false); // telepon tidak valid ditolak
  assert.equal(buildProfileRow({ ...base, experience_years: -1 }).ok, false); // pengalaman negatif ditolak
  assert.equal(buildProfileRow({ ...base, experience_years: 61 }).ok, false); // pengalaman lebih dari 60 tahun ditolak
});

// Ulasan profil: nama, jabatan, dan skill menghalangi. Pengalaman dan pendidikan hanya saran.
test("ulasan profil: nama, jabatan, skill menghalangi; pengalaman dan pendidikan hanya saran", () => {
  const empty = profileGaps({ full_name: "", current_title: "", skills: 0, experiences: 0, education: 0 }); // profil kosong
  assert.equal(empty.missing.length, 3); // tiga hal yang menghalangi
  assert.equal(empty.tips.length, 2); // dua saran
  const freshGrad = profileGaps({ full_name: "Budi", current_title: "Staf", skills: 3, experiences: 0, education: 1 }); // lulusan baru tanpa pengalaman
  assert.deepEqual(freshGrad.missing, []); // tidak ada yang menghalangi
  assert.equal(freshGrad.tips.length, 1); // satu saran
});

// Kotak sesudah Simpan dan Selesai: hijau hanya bila ulasan tidak menemukan yang kurang, dan jabatan kosong berarti kuning.
test("kotak sesudah Simpan & Selesai: hijau hanya bila ulasan tidak menemukan yang kurang (jabatan kosong = kuning)", () => {
  const complete = profileGaps({ full_name: "Budi", current_title: "Staf", skills: 3, experiences: 0, education: 1 }); // profil lengkap
  assert.equal(finishedKind(complete), "complete"); // jenis hijau
  const noTitle = profileGaps({ full_name: "Budi", current_title: "  ", skills: 3, experiences: 2, education: 1 }); // jabatan kosong
  assert.deepEqual(noTitle.missing, ["Jabatan terakhir atau bidang yang kamu tuju belum diisi."]); // yang kurang: jabatan
  assert.equal(finishedKind(noTitle), "incomplete"); // jenis kuning
  assert.equal(finishedKind(profileGaps({ full_name: "Budi", current_title: "Staf", skills: 0, experiences: 1, education: 1 })), "incomplete");
  assert.notEqual(FINISHED_COMPLETE_HEADING, FINISHED_INCOMPLETE_HEADING); // judul dua kotak berbeda
  assert.match(FINISHED_INCOMPLETE_HEADING, /belum lengkap/); // regex: judul kuning menyebut belum lengkap

  const page = read("../src/routes/profile.tsx"); // source halaman profil
  // Kotak hijau memakai ulasan yang sama dengan langkah Tinjau, dan cabang kuning ada sebelum cabang hijau.
  assert.match(page, /<FinishedNextSteps\s+missing=\{profileGaps\(\{/); // regex: kotak memakai ulasan yang sama
  assert.match(page, /finishedKind\(\{ missing \}\) === "incomplete"/); // regex: cabang kuning memakai finishedKind
  const incomplete = page.indexOf('data-testid="profile-finished-incomplete"'); // posisi penanda kotak kuning
  const complete2 = page.indexOf('data-testid="profile-finished-complete"'); // posisi penanda kotak hijau
  assert.ok(incomplete > 0 && complete2 > incomplete); // kuning muncul sebelum hijau
  assert.match(page.slice(incomplete, complete2), /border-amber-300/); // regex: kotak kuning berwarna amber
  assert.doesNotMatch(page.slice(incomplete, complete2), /Cari lowongan|border-green/); // regex: kotak kuning tidak memuat tautan lowongan
});

// ---- cocok dengan schema.sql dan dengan yang dibaca Edge Function ----

// Semua kolom yang ditulis editor ada di schema.sql, dan tabel profiles memang tidak punya kolom email.
test("kolom yang ditulis editor semuanya ada di schema.sql; `profiles` memang tidak punya kolom email", () => {
  const exp = validateExperience(okExperience(), NOW); // isian sah untuk tiga jenis
  const edu = validateEducation(okEducation(), NOW);
  const sk = validateSkill(okSkill());
  assert.ok(exp.ok && edu.ok && sk.ok); // ketiganya lolos
  if (!exp.ok || !edu.ok || !sk.ok) return;
  const workCols = schemaColumns("work_experiences"); // kolom tabel pengalaman dari schema.sql
  const eduCols = schemaColumns("education"); // kolom tabel pendidikan
  const skillCols = schemaColumns("user_skills"); // kolom tabel skill
  const profileCols = schemaColumns("profiles"); // kolom tabel profil
  for (const k of Object.keys(exp.row)) assert.ok(workCols.has(k), `work_experiences.${k}`); // tiap kolom pengalaman ada di tabel
  for (const k of Object.keys(edu.row)) assert.ok(eduCols.has(k), `education.${k}`); // tiap kolom pendidikan ada di tabel
  for (const k of Object.keys(sk.row)) assert.ok(skillCols.has(k), `user_skills.${k}`); // tiap kolom skill ada di tabel
  for (const k of PROFILE_COLUMNS) assert.ok(profileCols.has(k), `profiles.${k}`); // tiap kolom profil ada di tabel
  assert.equal(profileCols.has("email"), false); // tabel profil tanpa kolom email
});

// Pembaca-source: Edge Function generate-application membaca kolom yang kini bisa diisi dari layar profil.
test("Edge Function generate-application membaca kolom yang kini bisa diisi dari layar profil", () => {
  const fn = read("../supabase/functions/generate-application/index.ts"); // source Edge Function
  // REQ-071 G1 (UAT-060): kategori ikut dibaca supaya bahasa dikenali dan kemahirannya dipakai penjaga klaim surat.
  assert.match(fn, /from\("user_skills"\)\.select\("name, category, proficiency_level"\)/); // regex: kueri skill memuat kategori dan tingkat
  assert.match(fn, /from\("work_experiences"\)/); // regex: kueri riwayat kerja
  // Semua peran dibaca (batas 50), karena lama pengalaman dihitung dari seluruh riwayat; prompt mendaftar tiga terbaru.
  assert.match(fn, /select\("role_title, company_name, description, start_date, end_date, is_current"\)/); // regex: kolom riwayat kerja yang dibaca
  assert.match(fn, /order\("start_date", \{ ascending: false, nullsFirst: false \}\)\.limit\(50\)/); // regex: urut terbaru dan batas 50
  assert.match(fn, /\(work \?\? \[\]\)\.slice\(0, 3\)/); // regex: prompt hanya mendaftar tiga peran terbaru
});

// Pembaca-source halaman profil: contoh data hanya di mode demo, simpan lewat kolom bersaring, dan editor terpasang.
test("halaman profil: contoh data hanya di mode demo, simpan lewat kolom bersaring, editor terpasang", () => {
  const page = read("../src/routes/profile.tsx"); // source halaman profil
  // 5 daftar (pengalaman, pendidikan, sertifikasi, penghargaan, skill) hanya terisi contoh bila isMockMode()
  assert.equal((page.match(/useState<any\[\]>\(\(\) => \(isMockMode\(\) \? \[\.\.\.mock/g) ?? []).length, 5); // regex: lima daftar terisi contoh hanya di mode demo
  assert.doesNotMatch(page, /const d = data \|\| mockProfileData/); // regex: tidak ada data contoh sebagai cadangan
  assert.match(page, /buildProfileRow\(formData\)/); // regex: simpan lewat penyaring kolom
  assert.match(page, /if \(error\) throw error/); // regex: galat dilempar, tidak ditelan
  assert.match(page, /<ExperienceEditor /); // regex: editor pengalaman terpasang
  assert.match(page, /<EducationEditor /); // regex: editor pendidikan terpasang
  assert.match(page, /<SkillsEditor /); // regex: editor skill terpasang
  assert.doesNotMatch(page, /alert\(/); // regex: tidak memakai alert
  // tulis ke tabel lewat profileService, yang menyetel user_id dan dilindungi RLS pemilik
  const svc = read("../src/services/profileService.ts"); // source service profil
  for (const t of ["work_experiences", "education", "user_skills"]) assert.match(svc, new RegExp(`from\\("${t}"\\)\\.insert\\(\\{ \\.\\.\\.data, user_id: user\\.id \\}\\)`)); // regex: insert ke tiga tabel profil
});

// Uji E2E klik 20 November 2026 (temuan 10): hapus skill langsung berlaku, hapus pendidikan memakai konfirmasi di tempat.
// Hapus skill memakai konfirmasi Hapus dan Batal yang sama dengan pendidikan, bukan langsung berlaku.
test("temuan 10: hapus skill memakai konfirmasi Hapus/Batal yang sama dengan pendidikan, bukan langsung berlaku", () => {
  const src = read("../src/components/profile/ProfileEditors.tsx"); // source editor profil
  const skills = src.slice(src.indexOf("export function SkillsEditor"), src.indexOf("export function AchievementEditor")); // potong bagian editor skill
  // satu komponen konfirmasi untuk semua editor
  assert.equal([...src.matchAll(/function DeleteButton\(/g)].length, 1); // satu komponen konfirmasi untuk semua editor
  assert.match(skills, /<DeleteButton variant="chip" onConfirm=\{\(\) => remove\(skill\.id\)\} busy=\{busyId === skill\.id\} label=\{`Hapus skill \$\{skill\.name\}`\} \/>/); // regex: skill memakai komponen konfirmasi
  // tidak ada lagi tombol yang memanggil remove() langsung
  assert.doesNotMatch(skills, /onClick=\{\(\) => remove\(/); // regex: tidak ada tombol hapus langsung
  const education = src.slice(src.indexOf("export function EducationEditor"), src.indexOf("export function SkillsEditor")); // potong bagian editor pendidikan
  assert.match(education, /<DeleteButton onConfirm=\{\(\) => remove\(edu\.id\)\}/); // regex: pendidikan memakai komponen konfirmasi
  // konfirmasi: ikon membuka pertanyaan, "Hapus" menjalankan, "Batal" membatalkan tanpa menghapus
  const del = src.slice(src.indexOf("export function DeleteButton"), src.indexOf("const labelOf")); // potong bagian komponen konfirmasi
  assert.match(del, /onClick=\{\(\) => setAsking\(true\)\}/); // regex: ikon membuka pertanyaan
  assert.match(del, /onClick=\{\(\) => \{ setAsking\(false\); onConfirm\(\); \}\}[^>]*>Hapus<\/button>/); // regex: tombol Hapus menjalankan
  assert.match(del, /onClick=\{\(\) => setAsking\(false\)\}[^>]*>Batal<\/button>/); // regex: tombol Batal membatalkan
  // varian kapsul biru: tombol terbaca di atas biru dan spinner saat menghapus
  assert.match(del, /variant\?: "row" \| "chip"/); // regex: dua varian tampilan
  assert.match(del, /busy \? <Loader2/); // regex: spinner saat menghapus
});

// Form pengalaman menulis penanda hanya tahun ke kolom notes, dan service punya cadangan untuk basis data sebelum migrasi.
test("Gelombang 11 (1b): form pengalaman menulis penanda year_only ke work_experiences.notes & profileService punya fallback pra-migrasi", () => {
  const checked = validateExperience(okExperience({ year_only: true }), NOW); // pengalaman bertanda hanya tahun
  assert.equal(checked.ok, true); // lolos
  if (!checked.ok) return;
  assert.match(String(checked.row.notes ?? ""), /hanya tahun/i); // regex: catatan menyebut hanya tahun

  const reopened = experienceToForm({ ...checked.row }); // buka lagi ke formulir
  assert.equal(reopened.year_only, true); // penanda terbaca kembali

  const cleared = validateExperience({ ...reopened, year_only: false }, NOW); // matikan penanda
  assert.equal(cleared.ok, true);
  if (cleared.ok) assert.equal(cleared.row.notes, null); // catatan dikosongkan

  const svc = read("../src/services/profileService.ts"); // source service profil
  assert.match(svc, /writeWorkExperienceWithNotesFallback/); // regex: fungsi tulis dengan cadangan dipakai
  assert.match(svc, /@\/lib\/workExperienceNotesWrite/); // regex: modul cadangan diimpor

  const editors = read("../src/components/profile/ProfileEditors.tsx"); // source komponen editor
  assert.match(editors, /Hanya ingat tahunnya/); // regex: label centang
  assert.match(editors, /hasYearOnlyExperienceNote\(exp\.notes\)/); // regex: penanda terbaca saat edit
  assert.match(editors, /Hanya tahun \(bulan perkiraan\)/); // regex: teks bantuan
});

// Penulisan notes sebelum migrasi: notes dibuang, ingatannya disimpan sementara, lalu dicoba lagi sesudah TTL.
test("Gelombang 11 (1b): penulisan notes pra-migrasi membuang notes, mengingatnya sementara, dan mencoba lagi sesudah TTL", async () => {
  const { // impor dinamis modul yang diuji
    WORK_EXP_NOTES_UNSUPPORTED_TTL_MS,
    isMissingWorkExpNotesError,
    resetWorkExperienceNotesWriteCache,
    writeWorkExperienceWithNotesFallback,
  } = await import("../src/lib/workExperienceNotesWrite.ts");
  resetWorkExperienceNotesWriteCache(); // kosongkan ingatan sementara

  const notesMissing = { data: null, error: { code: "PGRST204", message: "Could not find the 'notes' column of 'work_experiences' in the schema cache" } }; // galat PostgREST: kolom notes tidak ada
  const pgNotesMissing = { data: null, error: { code: "42703", message: 'column "notes" of relation "work_experiences" does not exist' } }; // galat Postgres: kolom notes tidak ada
  const otherColumnMissing = { data: null, error: { code: "42703", message: 'column "employment_type" of relation "work_experiences" does not exist' } }; // galat kolom lain
  assert.equal(isMissingWorkExpNotesError(notesMissing.error), true); // kode PGRST204 dikenali
  assert.equal(isMissingWorkExpNotesError(pgNotesMissing.error), true); // kode 42703 untuk notes dikenali
  assert.equal(isMissingWorkExpNotesError(otherColumnMissing.error), false, "42703 untuk kolom lain bukan alasan membuang notes");
  assert.equal(isMissingWorkExpNotesError({ code: "23505", message: "duplicate key notes" }), false); // galat lain bukan soal notes
  assert.equal(isMissingWorkExpNotesError(null), false); // null aman

  const calls: string[] = []; // urutan panggilan yang terjadi
  let columnExists = false; // simulasi: kolom belum ada
  const run = (label: string) => async (payload?: Record<string, unknown>) => { // pembuat fungsi tulis palsu
    calls.push(`${label}:${payload && "notes" in payload ? "notes" : "tanpa-notes"}`); // catat panggilan beserta ada tidaknya notes
    return label === "full" && !columnExists ? notesMissing : { data: { id: "w1" }, error: null }; // percobaan penuh gagal selama kolom belum ada
  };
  const write = (data: { company_name: string; notes?: string | null }, now: number) => // fungsi tulis dengan cadangan dan waktu palsu
    writeWorkExperienceWithNotesFallback(data, () => run("full")(data), (stripped) => run("fallback")(stripped), now);

  const t0 = 1_000_000; // waktu awal tetap
  // Pra-migrasi: percobaan penuh gagal, diulang tanpa notes, dan hasilnya sukses.
  const first = await write({ company_name: "PT A", notes: "Hanya tahun" }, t0); // percobaan pertama
  assert.equal(first.error, null); // akhirnya sukses
  assert.deepEqual(calls, ["full:notes", "fallback:tanpa-notes"]); // percobaan penuh, lalu cadangan tanpa notes

  // Dalam TTL: langsung tanpa notes, tidak menembak query gagal lagi.
  calls.length = 0; // kosongkan catatan
  await write({ company_name: "PT B", notes: null }, t0 + WORK_EXP_NOTES_UNSUPPORTED_TTL_MS - 1); // masih dalam masa TTL
  assert.deepEqual(calls, ["fallback:tanpa-notes"]); // langsung tanpa notes

  // Tanpa field notes: jalur penuh biasa, tanpa fallback.
  calls.length = 0; // kosongkan catatan
  await write({ company_name: "PT C" }, t0 + 1); // tanpa field notes
  assert.deepEqual(calls, ["full:tanpa-notes"]); // jalur penuh biasa

  // Sesudah TTL dan kolom sudah dimigrasi: notes ditulis lagi, ingatan "tidak ada" tidak menempel selamanya.
  columnExists = true; // kolom sudah dimigrasi
  calls.length = 0;
  await write({ company_name: "PT D", notes: "Hanya tahun" }, t0 + WORK_EXP_NOTES_UNSUPPORTED_TTL_MS + 1); // sesudah TTL
  assert.deepEqual(calls, ["full:notes"]); // notes ditulis lagi
  calls.length = 0;
  await write({ company_name: "PT E", notes: "Hanya tahun" }, t0 + WORK_EXP_NOTES_UNSUPPORTED_TTL_MS + 2); // percobaan berikutnya
  assert.deepEqual(calls, ["full:notes"]); // tetap menulis notes

  // Galat lain (bukan soal notes) dikembalikan apa adanya, tanpa mengulang dan tanpa menandai notes tidak didukung.
  resetWorkExperienceNotesWriteCache(); // kosongkan ingatan sementara
  calls.length = 0;
  const failing = await writeWorkExperienceWithNotesFallback( // tulis dengan galat lain
    { company_name: "PT F", notes: "x" },
    async () => { calls.push("full"); return otherColumnMissing; },
    async () => { calls.push("fallback"); return { data: { id: "w2" }, error: null }; },
    t0,
  );
  assert.equal(failing.error?.code, "42703"); // galat dikembalikan apa adanya
  assert.deepEqual(calls, ["full"]); // tanpa percobaan ulang
  resetWorkExperienceNotesWriteCache(); // kosongkan ingatan sementara
});

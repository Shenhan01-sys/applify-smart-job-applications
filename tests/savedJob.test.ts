// Tes unit + pembaca-source untuk src/lib/savedJob.ts (buildSavedJobRow, savedJobType, savedJobPlatform) dan src/routes/jobs.tsx.
// Jalankan: node --test pada file tes ini. Tujuan: baris tabel saved_jobs selalu memenuhi kolom NOT NULL dan CHECK; kolom yang punya nilai bawaan database tidak dikirim.
// Padanan Laravel: unit test pembuat array untuk Model::create(), dengan fillable dan aturan validasi yang sama dengan migrasi.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SAVED_JOB_UNKNOWN, buildSavedJobRow, savedJobPlatform, savedJobType } from "../src/lib/savedJob.ts"; // empat helper yang diuji: konstanta pengganti, pembuat baris, label platform, normalisasi tipe pekerjaan

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Fixture: satu lowongan lengkap dengan spasi berlebih dan nilai kotor di requirements, untuk menguji pembersihan.
const JOB = {
  id: "job-1",
  title: "  Staf IT Support ", // judul berspasi ujung
  company: "PT Maju Jaya", // nama perusahaan
  platform_source: "jobstreet", // sumber lowongan
  external_url: "https://id.jobstreet.com/id/job/1",
  location: "Yogyakarta",
  type: "full-time",
  requirements: ["Excel", "  Komunikasi ", "", 7, null], // tipe pekerjaan huruf kecil
  salary_min: 5000000, // requirements campuran: teks, spasi, kosong, angka, null
  salary_max: 7000000,
  salary_currency: "IDR", // mata uang gaji
  salary_period: "monthly",
};

// Tes: kolom NOT NULL (company_name, role_title, platform) terisi dari lowongan.
test("buildSavedJobRow: kolom NOT NULL (company_name, role_title, platform) terisi dari lowongan", () => {
  const row = buildSavedJobRow("user-1", JOB); // buat baris untuk user-1
  assert.equal(row.user_id, "user-1"); // user_id terisi
  assert.equal(row.job_id, "job-1");
  assert.equal(row.company_name, "PT Maju Jaya");
  assert.equal(row.role_title, "Staf IT Support"); // judul dipangkas spasi
  assert.equal(row.platform, "JobStreet"); // platform memakai label tampilan JobStreet
});

// Tes: kolom opsional dipetakan; requirements hanya berisi string tidak kosong.
test("buildSavedJobRow: kolom opsional dipetakan dari lowongan, requirements hanya string tidak kosong", () => {
  const row = buildSavedJobRow("user-1", JOB); // buat baris dari fixture
  assert.equal(row.job_url, "https://id.jobstreet.com/id/job/1"); // job_url dari external_url
  assert.equal(row.location, "Yogyakarta");
  assert.equal(row.job_type, "Full-time"); // tipe menjadi 'Full-time' (nilai CHECK)
  assert.deepEqual(row.requirements, ["Excel", "Komunikasi"]); // requirements dibersihkan: angka, null, kosong dibuang, spasi dipangkas
  assert.match(row.salary_range ?? "", /Rp 5.7 jt \/ bulan/); // rentang gaji diformat ringkas dalam rupiah per bulan
});

// Tes: nilai yang hilang memakai pengganti pada kolom wajib dan null pada kolom opsional.
test("buildSavedJobRow: nilai yang hilang jadi pengganti pada kolom wajib dan null pada kolom opsional", () => {
  const row = buildSavedJobRow("user-1", { id: "job-2", title: "   ", company: null, platform_source: undefined }); // lowongan minim: judul spasi, perusahaan null, sumber undefined
  assert.equal(row.company_name, SAVED_JOB_UNKNOWN); // perusahaan memakai pengganti 'tidak diketahui'
  assert.equal(row.role_title, SAVED_JOB_UNKNOWN);
  assert.equal(row.platform, SAVED_JOB_UNKNOWN);
  assert.equal(row.job_url, null); // kolom opsional menjadi null
  assert.equal(row.salary_range, null); // rentang gaji null
  assert.equal(row.location, null);
  assert.equal(row.job_type, null);
  assert.equal(row.requirements, null); // requirements null
  for (const col of [row.company_name, row.role_title, row.platform]) assert.ok(col.trim().length > 0); // semua kolom wajib tidak boleh kosong
});

// Tes: kunci yang dikirim persis sepuluh kolom; kolom bernilai bawaan database (id, created_at) tidak dikirim.
test("buildSavedJobRow: tidak mengirim kolom yang bernilai bawaan di database", () => {
  const keys = Object.keys(buildSavedJobRow("user-1", JOB)).sort(); // urutkan kunci supaya perbandingan stabil
  assert.deepEqual(keys, [ // daftar kunci yang diharapkan
    "company_name", "job_id", "job_type", "job_url", "location", "platform", "requirements", "role_title", "salary_range", "user_id",
  ]);
});

// Tes: tipe pekerjaan hanya empat nilai yang diizinkan CHECK database; tipe lain menjadi null agar insert tidak ditolak.
test("savedJobType: hanya empat nilai CHECK saved_jobs_job_type_check; tipe lain jadi null", () => {
  assert.equal(savedJobType("full-time"), "Full-time"); // 'full-time' menjadi 'Full-time'
  assert.equal(savedJobType("Part_Time"), "Part-time"); // underscore dan huruf besar dinormalkan menjadi 'Part-time'
  assert.equal(savedJobType("contract"), "Contract");
  assert.equal(savedJobType("internship"), "Internship");
  assert.equal(savedJobType("freelance"), null); // freelance bukan nilai CHECK: null
  assert.equal(savedJobType("temporary"), null);
  assert.equal(savedJobType(""), null); // string kosong: null
  assert.equal(savedJobType(undefined), null);
});

// Tes: label platform untuk sumber dikenal, apa adanya untuk sumber lain, pengganti bila kosong.
test("savedJobPlatform: label tampilan untuk sumber dikenal, apa adanya untuk sumber lain, pengganti bila kosong", () => {
  assert.equal(savedJobPlatform("glints"), "Glints"); // sumber dikenal diberi label rapi
  assert.equal(savedJobPlatform("e2e-mock"), "e2e-mock"); // sumber tak dikenal dikembalikan apa adanya
  assert.equal(savedJobPlatform(""), SAVED_JOB_UNKNOWN); // kosong: pengganti
  assert.equal(savedJobPlatform(null), SAVED_JOB_UNKNOWN);
});

// Tes pembaca-source: halaman Lowongan menyimpan lewat buildSavedJobRow, bukan hanya user_id dan job_id (yang melanggar NOT NULL).
test("jobs: insert saved_jobs memakai buildSavedJobRow dengan baris lowongan, bukan hanya user_id dan job_id", () => {
  const src = read("../src/routes/jobs.tsx"); // source halaman Lowongan
  assert.match(src, /import \{ buildSavedJobRow \} from "@\/lib\/savedJob"/); // wajib: import helper
  assert.match(src, /const toggleSaveJob = async \(job: JobData\)/); // wajib: fungsi toggleSaveJob menerima seluruh baris lowongan
  assert.match(src, /\.from\("saved_jobs"\)\.insert\(buildSavedJobRow\(user\.id, job\)\)/); // wajib: insert saved_jobs memakai baris hasil helper
  assert.doesNotMatch(src, /insert\(\{ user_id: user\.id, job_id: jobId \}\)/); // dilarang: insert dua kolom saja
  assert.match(src, /onToggleSave=\{\(\) => toggleSaveJob\(job\)\}/);
});

// Tes pembaca-source: insert ke saved_jobs hanya ada satu tempat (halaman Lowongan).
test("saved_jobs hanya ditulis dari halaman Lowongan (satu tempat insert)", () => {
  const src = read("../src/routes/jobs.tsx");
  assert.equal([...src.matchAll(/from\("saved_jobs"\)\.insert/g)].length, 1); // jumlah kemunculan insert harus tepat 1
});

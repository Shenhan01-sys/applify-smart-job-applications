// Tes unit + pembaca-source untuk src/lib/jobLabels.ts (jobTypeLabel, workplaceLabel, salaryPeriodLabel, marketPositionLabel, JOB_LABELS), src/components/JobCard.tsx, dan src/lib/jobDetail.ts.
// Jalankan: node --test pada file tes ini. Tujuan: kode bahasa Inggris dari database (full-time, on-site, monthly) tampil sebagai bahasa Indonesia di kartu lowongan, apa pun huruf besar kecil dan pemisahnya.
// Padanan Laravel: unit test helper label enum (mis. accessor atau lang file) plus test tampilan Blade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JOB_LABELS, jobTypeLabel, marketPositionLabel, salaryPeriodLabel, workplaceLabel } from "../src/lib/jobLabels.ts"; // pemetaan label jenis kerja, tempat kerja, periode gaji, dan posisi pasar

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: kode jenis pekerjaan dari database menjadi bahasa Indonesia, apa pun huruf dan pemisahnya.
test("jenis pekerjaan: kode bahasa Inggris dari database jadi bahasa Indonesia, apa pun huruf dan pemisahnya", () => {
  assert.equal(jobTypeLabel("full-time"), "Penuh waktu"); // bentuk baku dengan tanda hubung
  assert.equal(jobTypeLabel("Full-Time"), "Penuh waktu"); // huruf besar kecil tidak berpengaruh
  assert.equal(jobTypeLabel("full time"), "Penuh waktu"); // pemisah spasi
  assert.equal(jobTypeLabel("full_time"), "Penuh waktu");
  assert.equal(jobTypeLabel("part-time"), "Paruh waktu"); // part-time menjadi Paruh waktu
  assert.equal(jobTypeLabel("contract"), "Kontrak");
  assert.equal(jobTypeLabel("internship"), "Magang"); // internship menjadi Magang
});

// Tes: tempat kerja On-Site menjadi 'Di kantor'; Hybrid dan Remote tetap.
test("tempat kerja: On-Site jadi Di kantor, Hybrid dan Remote tetap", () => {
  assert.equal(workplaceLabel("on-site"), "Di kantor"); // on-site
  assert.equal(workplaceLabel("On-Site"), "Di kantor");
  assert.equal(workplaceLabel("onsite"), "Di kantor"); // ditulis tanpa tanda hubung
  assert.equal(workplaceLabel("hybrid"), "Hybrid"); // Hybrid tetap
  assert.equal(workplaceLabel("remote"), "Remote");
});

// Tes: periode gaji monthly menjadi 'bulan' (untuk '/bulan'), bukan '/monthly'.
test("periode gaji: monthly jadi bulan (untuk '/bulan'), bukan '/monthly'", () => {
  assert.equal(salaryPeriodLabel("monthly"), "bulan"); // monthly menjadi bulan
  assert.equal(salaryPeriodLabel("Monthly"), "bulan"); // huruf besar kecil tidak berpengaruh
  assert.equal(salaryPeriodLabel("yearly"), "tahun");
  assert.equal(salaryPeriodLabel("hourly"), "jam"); // hourly menjadi jam
});

// Tes: nilai tak dikenal ditampilkan apa adanya (tidak dibuang); kosong menjadi teks kosong.
test("nilai tak dikenal ditampilkan apa adanya (tidak dibuang), kosong menjadi teks kosong", () => {
  assert.equal(jobTypeLabel("Magang Kampus"), "Magang Kampus"); // nilai tak dikenal dikembalikan apa adanya
  assert.equal(workplaceLabel("Campuran"), "Campuran");
  for (const v of [undefined, null, "", "   ", 5]) { // masukan kosong, spasi, atau bukan teks
    assert.equal(jobTypeLabel(v), ""); // hasilnya teks kosong
    assert.equal(workplaceLabel(v), "");
    assert.equal(salaryPeriodLabel(v), "");
  }
});

// Tes: teks tetap kartu memakai istilah Indonesia yang diminta dan tidak ada yang masih Inggris.
test("teks tetap kartu: istilah yang diminta Hans ada dan tidak ada yang masih bahasa Inggris", () => {
  const c = JOB_LABELS.card; // kamus teks kartu
  assert.equal(c.matchLabel, "Cocok"); // label skor: Cocok
  assert.equal(c.sourcePrefix, "Sumber:");
  assert.equal(c.seeDetail, "Lihat detail");
  for (const text of Object.values(c)) { // tiap teks tidak boleh memuat kata Inggris lama
    assert.doesNotMatch(text, /\b(AI Matched|Match|Source|Acceptance|Culture|Growth|monthly|Market|Benchmark|Strategy|Requirements|Detail & )\b/, text); // regex kata terlarang
  }
  assert.equal(marketPositionLabel(80), "Di atas pasar"); // skor 80 berada di atas pasar
  assert.equal(marketPositionLabel(60), "Setara pasar"); // skor 60 setara pasar
  assert.equal(marketPositionLabel(20), "Di bawah pasar");
});

// Tes pembaca-source: JobCard memakai peta label, tanpa label bahasa Inggris tertinggal di tampilan.
test("JobCard memakai peta label, tidak ada label bahasa Inggris tertinggal di tampilan", () => {
  // komentar kode boleh berbahasa Inggris; yang diperiksa hanya teks yang tampil
  const src = read("../src/components/JobCard.tsx").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, ""); // source kartu tanpa komentar (komentar boleh berbahasa Inggris)
  assert.match(src, /from "@\/lib\/jobLabels"/); // wajib: import peta label
  assert.match(src, /jobTypeLabel\(job\.type\)/); // wajib: jenis kerja lewat fungsi label
  assert.match(src, /workplaceLabel\(job\.workplace_type\)/);
  // satuan gaji ("/ bulan") ditulis oleh salaryText di lib/jobDetail.ts, bukan lagi di kartu
  assert.match(src, /salaryText\(job\)/); // wajib: gaji ditulis oleh salaryText
  assert.match(read("../src/lib/jobDetail.ts"), /monthly: "bulan"/); // satuan gaji bahasa Indonesia ada di jobDetail
  assert.doesNotMatch(src, /AI Matched|"Match"|Source:|Acceptance|"Culture"|"Growth"|>\s*Culture|\/monthly|full-time|On-Site|Lihat Detail|AI Apply Sekarang|Skill Gaps Detected|Salary Benchmark|Market Avg|percentile<|Above Market|Key Requirements|AI Application Plan|AI Strategy|Gaji kompetitif/); // dilarang: label Inggris lama di tampilan
  assert.doesNotMatch(src, /\bcapitalize\b/); // dilarang: kelas capitalize yang mengubah huruf
});

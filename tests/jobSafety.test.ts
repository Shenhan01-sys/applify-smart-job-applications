// Menguji src/lib/jobSafety.ts (penilaian risiko lowongan: pungutan biaya, freemail, shortlink, umur tayang) plus teks JobCard.tsx dan jobs.tsx.
// Jenis: unit dengan tanggal patokan tetap + pembaca teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk service penilai + Carbon::setTestNow().
import test from "node:test";  // test (impor bawaan)
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { assessJobSafety, isHighRiskJob } from "../src/lib/jobSafety.ts";  // penilai risiko dan penentu risiko tinggi

const NOW = new Date("2026-11-26T00:00:00Z");  // waktu patokan tetap 26 November 2026

// Deteksi pungutan biaya (tinggi) versus sanggahan resmi "tidak dipungut biaya" (rendah).
test("P1-05: deteksi pungutan biaya vs sanggahan resmi tidak dipungut biaya", () => {
  const scam = assessJobSafety(  // lowongan yang meminta transfer biaya
    {
      title: "Staff Gudang",
      description: "Wajib transfer biaya administrasi Rp 200.000 saat panggilan interview.",
      posted_at: "2026-11-24T00:00:00Z",
    },
    NOW,
  );
  assert.equal(scam.riskLevel, "high");  // tingkat risiko tinggi
  assert.equal(isHighRiskJob({ title: "Staff Gudang", description: "Wajib bayar biaya seragam Rp 150.000", posted_at: "2026-11-24T00:00:00Z" }, NOW), true);  // penentu cepat: risiko tinggi

  const safe = assessJobSafety(  // lowongan dengan sanggahan resmi
    {
      title: "Software Engineer",
      description: "Proses rekrutmen tidak dipungut biaya apapun. Hati-hati penipuan mengatasnamakan perusahaan.",
      external_url: "https://jobs.lever.co/acme/1",
      posted_at: "2026-11-22T00:00:00Z",
    },
    NOW,
  );
  assert.equal(safe.riskLevel, "low");  // risiko rendah
  assert.equal(safe.flags.length, 0);  // tanpa penanda risiko
});

// Freemail, shortlink, lowongan lama (lebih dari 30 hari), dan tanggal tayang tidak tercantum.
test("P1-05 & P2-05: freemail, shortlink, stale (>30 hari), dan tanggal tayang tidak tercantum", () => {
  const caution = assessJobSafety(  // email gratisan dan tautan pendek, tayang 10 Oktober
    {
      title: "Admin Toko",
      description: "Kirim lamaran ke hr.toko@gmail.com atau klik https://s.id/loker-toko",
      posted_at: "2026-10-10T00:00:00Z",
    },
    NOW,
  );
  assert.equal(caution.riskLevel, "caution");  // risiko perlu hati-hati
  assert.ok(caution.flags.some((f) => f.code === "freemail_recruiter"));  // penanda freemail
  assert.ok(caution.flags.some((f) => f.code === "shortlink_or_messaging"));  // penanda shortlink
  assert.ok(caution.flags.some((f) => f.code === "stale_posting"));  // penanda lowongan lama

  const unknownDate = assessJobSafety({ title: "Staff Operasional", description: "Operasional gudang.", posted_at: null }, NOW);  // tanpa tanggal tayang
  assert.equal(unknownDate.freshness.status, "unknown");  // status tidak diketahui
  assert.equal(unknownDate.freshness.label, "Tanggal tayang tidak tercantum");  // label tanggal tidak tercantum
  assert.equal(unknownDate.riskLevel, "low");  // risiko rendah
});

// Lencana lowongan lama memakai tanggal yang sama dengan kartu: posted_at, lalu created_at, lalu tidak diketahui.
test("lencana lowongan lama memakai tanggal yang sama dengan kartu: posted_at, lalu created_at, lalu tidak ada", () => {
  const base = { title: "Staff Operasional", description: "Operasional gudang." };  // data dasar

  // posted_at kosong, created_at 57 hari lalu: kartu mencetak tanggal itu, lencana ikut menandai lama.
  const savedOnly = assessJobSafety({ ...base, posted_at: null, created_at: "2026-09-30T00:00:00Z" }, NOW);  // tanpa posted_at, created_at 57 hari lalu
  assert.equal(savedOnly.freshness.status, "stale");  // status basi
  assert.equal(savedOnly.freshness.ageDays, 57);  // umur 57 hari
  assert.equal(savedOnly.freshness.source, "saved");  // sumber tanggal: tersimpan
  // Dari tanggal simpan, label tidak mengaku "tayang" karena tanggal tayang sebenarnya tidak diketahui.
  assert.equal(savedOnly.freshness.label, "Tersimpan 57 hari lalu (mungkin sudah tutup)");  // label tidak mengaku tayang
  const savedFlag = savedOnly.flags.find((f) => f.code === "stale_posting");  // penanda lowongan lama
  assert.ok(savedFlag);
  assert.equal(savedFlag.label, "Lowongan lama (57 hari)");  // label penanda
  assert.match(savedFlag.detail, /tanggal lowongan tersimpan/);  // rincian menyebut tanggal tersimpan
  assert.equal(savedOnly.riskLevel, "caution");  // risiko hati-hati
  assert.ok(!savedOnly.flags.some((f) => f.code === "missing_posted_date"));  // bukan tanggal tayang hilang

  // posted_at tidak valid jatuh ke created_at, persis seperti postedDate di kartu.
  const badPosted = assessJobSafety({ ...base, posted_at: "bukan tanggal", created_at: "2026-09-30T00:00:00Z" }, NOW);  // posted_at tidak valid jatuh ke created_at
  assert.equal(badPosted.freshness.source, "saved");  // sumber tersimpan
  assert.equal(badPosted.freshness.status, "stale");  // basi

  // created_at baru: tidak ditandai lama.
  const savedRecent = assessJobSafety({ ...base, posted_at: null, created_at: "2026-11-20T00:00:00Z" }, NOW);  // created_at baru
  assert.equal(savedRecent.freshness.status, "fresh");  // segar
  assert.ok(!savedRecent.flags.some((f) => f.code === "stale_posting"));  // bukan lowongan lama
  assert.equal(savedRecent.riskLevel, "low");  // risiko rendah

  // posted_at valid menang atas created_at, dua arah: created_at lama tidak menandai lowongan yang baru tayang.
  const postedWins = assessJobSafety({ ...base, posted_at: "2026-11-20T00:00:00Z", created_at: "2026-08-01T00:00:00Z" }, NOW);  // posted_at valid menang atas created_at
  assert.equal(postedWins.freshness.source, "posted");  // sumber tayang
  assert.equal(postedWins.freshness.status, "fresh");  // segar
  assert.ok(!postedWins.flags.some((f) => f.code === "stale_posting"));
  const postedOld = assessJobSafety({ ...base, posted_at: "2026-10-10T00:00:00Z", created_at: "2026-11-25T00:00:00Z" }, NOW);  // posted_at lama, created_at baru
  assert.equal(postedOld.freshness.status, "stale");  // basi
  assert.equal(postedOld.freshness.label, "Tayang 47 hari lalu (mungkin sudah tutup)");  // label tayang 47 hari lalu
  assert.match(postedOld.flags.find((f) => f.code === "stale_posting")!.detail, /sudah tayang lebih dari 30 hari/);

  // Tanpa kedua tanggal, kartu mencetak "Tanggal tayang tidak tercantum" dan lencana tidak menandai lama.
  const none = assessJobSafety({ ...base, posted_at: null, created_at: "tidak valid" }, NOW);  // tanpa kedua tanggal
  assert.equal(none.freshness.status, "unknown");  // status tidak diketahui
  assert.equal(none.freshness.source, null);  // tanpa sumber
  assert.ok(none.flags.some((f) => f.code === "missing_posted_date"));  // penanda tanggal hilang
  assert.ok(!none.flags.some((f) => f.code === "stale_posting"));  // bukan lowongan lama

  // Kartu meneruskan seluruh baris (termasuk created_at) ke lencana dan ke postedDate.
  const card = readFileSync(new URL("../src/components/JobCard.tsx", import.meta.url), "utf8");  // kartu memakai assessJobSafety dan postedDate
  assert.match(card, /assessJobSafety\(job\)/);  // memanggil penilai dengan seluruh baris
  assert.match(card, /postedDate\(job /);  // memakai tanggal tayang yang sama
});

// Kabel: JobCard menampilkan lencana risiko dan tanggal tayang; halaman Lowongan punya sakelar sembunyikan.
test("P1-05 wiring: JobCard menampilkan lencana risiko/tanggal tayang dan halaman Lowongan punya saringan sembunyikan berisiko", () => {
  const card = readFileSync(new URL("../src/components/JobCard.tsx", import.meta.url), "utf8");  // baca source kartu
  assert.match(card, /assessJobSafety/);  // penilai dipakai
  assert.match(card, /safety\.riskLevel/);  // tingkat risiko dipakai
  const jobs = readFileSync(new URL("../src/routes/jobs.tsx", import.meta.url), "utf8");  // baca source halaman
  assert.match(jobs, /isHighRiskJob/);  // penentu risiko tinggi dipakai
  assert.match(jobs, /Sembunyikan indikasi berisiko/);  // teks sakelar
});

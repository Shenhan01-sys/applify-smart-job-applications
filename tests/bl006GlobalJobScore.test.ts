// Tes unit + pembaca-source untuk supabase/functions/_shared/match-score-policy.ts dan fungsi generate-application.
// Jalankan: node --test pada file tes ini. Tujuan: skor kecocokan hanya datang dari model AI, tidak dari kolom skor global lowongan.
// Padanan Laravel: unit test pada helper skor plus test arsitektur (arch test) yang melarang pemakaian kolom tertentu.
import { test } from "node:test";
import assert from "node:assert/strict"; // assert/strict: assert.equal setara assertSame; match/doesNotMatch memeriksa teks terhadap regex
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes ke-2 untuk membaca source sebagai teks
import { modelMatchScore } from "../supabase/functions/_shared/match-score-policy.ts"; // fungsi yang diuji: membersihkan skor dari model

// Tes unit: skor tidak valid menjadi null (tidak diketahui), skor valid dibulatkan dan dibatasi 0..100.
test("BL-006: skor model kosong tetap tidak diketahui, angka valid dibatasi", () => {
  for (const value of [null, undefined, "", "90", NaN, Infinity]) assert.equal(modelMatchScore(value), null); // null, string, NaN, Infinity semua ditolak: hasilnya null
  assert.equal(modelMatchScore(83.6), 84); // 83.6 dibulatkan menjadi 84
  assert.equal(modelMatchScore(-1), 0); // nilai negatif dijepit ke 0
  assert.equal(modelMatchScore(101), 100); // nilai di atas 100 dijepit ke 100
});

// Tes pembaca-source: edge function tidak boleh memakai job.match_score sebagai cadangan, dan urutan Karier Hijau tidak boleh memakai kolom itu.
test("BL-006: skor lowongan global tidak dipakai sebagai fallback analisis atau urutan Karier Hijau", () => {
  const edge = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // source edge function generate-application sebagai teks
  const green = readFileSync(new URL("../src/services/greenCareerService.ts", import.meta.url), "utf8"); // source layanan Karier Hijau sebagai teks
  assert.doesNotMatch(edge, /job\.match_score/); // dilarang: job.match_score (skor global bisa menipu karena bukan skor untuk pengguna ini)
  assert.match(edge, /matchScore:\s*null/); // wajib: matchScore awal null
  assert.match(edge, /matchScore:\s*modelMatchScore\(parsed\.matchScore\)/); // wajib: matchScore hanya dari keluaran model yang sudah dibersihkan
  assert.doesNotMatch(green, /\.order\(["']match_score["']/); // dilarang: order by match_score pada daftar Karier Hijau
});

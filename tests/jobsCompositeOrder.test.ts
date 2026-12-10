// ============================================================================
// PENGUJIAN: Skor urutan gabungan daftar lowongan /jobs (kombinasi skor keahlian + bonus judul, lokasi, dan kebaruan)
// Menguji source:
//   - src/lib/matchScore.ts (computeJobOrderScore, sortByMatch)
// Jenis tes: unit test fungsi murni tanpa jaringan maupun DOM.
// Cara menjalankan: node --test tests/jobsCompositeOrder.test.ts
// Konsep pengujian:
//   - node:test (test): runner tes bawaan Node.js untuk menjalankan skenario uji secara terisolasi.
//   - node:assert/strict (assert.equal, assert.deepEqual): memeriksa kesamaan nilai primitif (===) dan urutan array secara ketat.
//   - Waktu dibekukan (`nowMs` tetap): menggantikan `Date.now()` agar hasil bonus kebaruan lowongan selalu deterministik kapan pun tes dijalankan.
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit unit test pada kelas sorter/collection `sortByDesc()` memakai data fixture tetap dan `Carbon::setTestNow()`.
// ============================================================================

// Tes unit untuk src/lib/matchScore.ts (computeJobOrderScore, sortByMatch): urutan daftar /jobs memakai skor gabungan.
// Jalankan: node --test pada file tes ini. Skor gabungan = skor skill + bonus judul, lokasi, dan kebaruan; bila skor skill null, urutan juga null.
// Padanan Laravel (Applify tidak memakai PHP): unit test pada sorter (orderBy dengan skor hitung) memakai data tetap.
// Impor runner tes bawaan Node.js.
import test from "node:test";
// Impor modul asersi ketat bawaan Node.js.
import assert from "node:assert/strict";
// Impor dua fungsi inti pengurutan daftar lowongan: penghitung skor gabungan dan pengurut daftar.
import { computeJobOrderScore, sortByMatch } from "../src/lib/matchScore.ts"; // dua fungsi yang diuji: skor urutan dan pengurut

// Menjamin: bila skor kecocokan keahlian (`matchScore`) bernilai null (mis. profil pengguna belum memiliki skill), `computeJobOrderScore` tetap mengembalikan `null` dan tidak mengarang angka bonus dari judul/lokasi/kebaruan.
// Kenapa penting: mencegah lowongan tanpa dasar kecocokan skill tiba-tiba mendapat skor numerik palsu yang mengecoh pengguna di halaman `/jobs`.
// Input: lowongan Frontend Developer remote baru di Jakarta dengan `matchScore: null` dan konteks profil yang cocok.
// Harapan: hasil `computeJobOrderScore` tetap persis `null`.
test("47.3 P1-04: computeJobOrderScore tetap mengembalikan null bila matchScore null", () => {
  const score = computeJobOrderScore( // hitung skor urutan dengan matchScore null
    { title: "Frontend Developer", location: "Jakarta", workplace_type: "remote", posted_at: "2026-11-25T00:00:00.000Z" }, // Lowongan sangat cocok secara judul/lokasi/kebaruan.
    null, // Skor skill sengaja null untuk membuktikan bonus tidak membuat angka palsu.
    { currentTitle: "Frontend Developer", location: "Jakarta", nowMs: Date.parse("2026-11-26T00:00:00.000Z") }, // Konteks profil dan waktu beku.
  );
  assert.equal(score, null); // Arti: tanpa skor skill, lowongan tetap tidak diberi skor angka agar UI tidak menampilkan kecocokan semu.
});

// Menjamin: ketika dua lowongan memiliki skor skill sama persis (80), lowongan yang lebih baru serta cocok judul & lokasinya selalu tampil lebih dulu daripada lowongan lama yang tidak relevan judul/kotanya.
// Kenapa penting: menjaga urutan halaman `/jobs` tetap berguna bagi pencari kerja sehingga peluang segar dan relevan tidak tenggelam di bawah lowongan basi.
// Input: dua fixture lowongan berskor skill 80 — `staleFar` (Operations di Medan, 1 bulan lalu) dan `freshFit` (Backend Engineer di Jakarta, kemarin) — dengan waktu acuan beku `nowMs`.
// Harapan: `sortByMatch` menempatkan `["fresh", "stale"]` (lowongan segar dan cocok berada di urutan pertama).
test("47.3 P1-04: saat skor skill sama, lowongan baru dengan judul & lokasi cocok unggul di urutan /jobs", () => {
  const nowMs = Date.parse("2026-11-26T00:00:00.000Z"); // 'sekarang' dibekukan agar hasil tes selalu sama (tanpa Date.now)
  const ctx = { currentTitle: "Backend Engineer", location: "Jakarta Selatan", nowMs }; // konteks pencari: judul saat ini, lokasi, waktu
  // Fixture 1: lowongan lama dan tidak cocok judul/lokasi untuk menjadi pembanding bawah.
  const staleFar = { // lowongan basi: judul beda, kota jauh, onsite, sebulan lalu
    id: "stale", // ID pembanding lowongan lama.
    title: "Operations Specialist", // Judul pekerjaan berbeda dari peran kandidat.
    location: "Medan", // Kota berbeda dari domisili kandidat.
    workplace_type: "onsite", // Kerja di kantor di kota lain.
    posted_at: "2026-10-01T00:00:00.000Z", // Terbit hampir 2 bulan sebelum nowMs.
  };
  // Fixture 2: lowongan baru dan cocok judul/lokasi untuk menjadi pemenang urutan.
  const freshFit = { // lowongan segar: judul sama, kota cocok, hybrid, kemarin
    id: "fresh", // ID pembanding lowongan segar.
    title: "Backend Engineer", // Judul cocok persis dengan profil kandidat.
    location: "Jakarta", // Wilayah kota cocok dengan Jakarta Selatan.
    workplace_type: "hybrid", // Tipe kerja fleksibel.
    posted_at: "2026-11-25T00:00:00.000Z", // Terbit 1 hari sebelum nowMs.
  };
  const ordered = sortByMatch([staleFar, freshFit], (j) => computeJobOrderScore(j, 80, ctx)); // urutkan dua lowongan dengan skill sama (80)
  assert.deepEqual(ordered.map((j) => j.id), ["fresh", "stale"]); // Arti: pada skor skill seri, lowongan segar dengan judul & lokasi cocok memenangkan peringkat atas di /jobs.
});

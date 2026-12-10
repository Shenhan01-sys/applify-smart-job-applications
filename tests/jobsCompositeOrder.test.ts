// Tes unit untuk src/lib/matchScore.ts (computeJobOrderScore, sortByMatch): urutan daftar /jobs memakai skor gabungan.
// Jalankan: node --test pada file tes ini. Skor gabungan = skor skill + bonus judul, lokasi, dan kebaruan; bila skor skill null, urutan juga null.
// Padanan Laravel: unit test pada sorter (orderBy dengan skor hitung) memakai data tetap.
import test from "node:test";
import assert from "node:assert/strict";
import { computeJobOrderScore, sortByMatch } from "../src/lib/matchScore.ts"; // dua fungsi yang diuji: skor urutan dan pengurut

// Tes: skor skill null tetap menghasilkan null (tidak diubah menjadi angka palsu).
test("47.3 P1-04: computeJobOrderScore tetap mengembalikan null bila matchScore null", () => {
  const score = computeJobOrderScore( // hitung skor urutan dengan matchScore null
    { title: "Frontend Developer", location: "Jakarta", workplace_type: "remote", posted_at: "2026-11-25T00:00:00.000Z" },
    null,
    { currentTitle: "Frontend Developer", location: "Jakarta", nowMs: Date.parse("2026-11-26T00:00:00.000Z") },
  );
  assert.equal(score, null); // cek: hasilnya null
});

// Tes: pada skor skill sama, lowongan baru dengan judul dan lokasi cocok diurutkan lebih atas.
test("47.3 P1-04: saat skor skill sama, lowongan baru dengan judul & lokasi cocok unggul di urutan /jobs", () => {
  const nowMs = Date.parse("2026-11-26T00:00:00.000Z"); // 'sekarang' dibekukan agar hasil tes selalu sama (tanpa Date.now)
  const ctx = { currentTitle: "Backend Engineer", location: "Jakarta Selatan", nowMs }; // konteks pencari: judul saat ini, lokasi, waktu
  const staleFar = { // lowongan basi: judul beda, kota jauh, onsite, sebulan lalu
    id: "stale",
    title: "Operations Specialist",
    location: "Medan",
    workplace_type: "onsite",
    posted_at: "2026-10-01T00:00:00.000Z",
  };
  const freshFit = { // lowongan segar: judul sama, kota cocok, hybrid, kemarin
    id: "fresh",
    title: "Backend Engineer",
    location: "Jakarta",
    workplace_type: "hybrid",
    posted_at: "2026-11-25T00:00:00.000Z",
  };
  const ordered = sortByMatch([staleFar, freshFit], (j) => computeJobOrderScore(j, 80, ctx)); // urutkan dua lowongan dengan skill sama (80)
  assert.deepEqual(ordered.map((j) => j.id), ["fresh", "stale"]); // cek: yang segar lebih dulu
});

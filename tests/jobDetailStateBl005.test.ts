// Tes unit dengan fixture JSON untuk src/lib/matchScore.ts (computeJobCardMatch, computeMatch, matchCaption).
// Jalankan: node --test pada file tes ini. Fixture = data tetap yang diambil dari dua lowongan nyata (Dexa dan BitHealth) agar tes memakai bentuk data asli.
// Konsep: kartu lowongan belum boleh diberi skor bila detail (syarat) belum diambil; skor 0 yang menyesatkan harus diganti 'menunggu detail'.
// Padanan Laravel: unit test dengan factory/seed JSON dan assertEquals pada hasil service skor.
import { test } from "node:test";
import assert from "node:assert/strict";
import fixture from "./fixtures/dealls-detail-state-bl005.json" with { type: "json" }; // fixture JSON dua lowongan: ringkasan (summary) dan detail lengkap
import { computeJobCardMatch, computeMatch, matchCaption, NO_JOB_SKILLS_TEXT } from "../src/lib/matchScore.ts"; // fungsi yang diuji: skor kartu, skor penuh, teks keterangan skor, teks bila lowongan tak punya syarat

const [dexa, bitHealth] = fixture.jobs; // dua lowongan dari fixture
const skills = ["PHP", "JavaScript", "MySQL", "Java", "SQL", "PostgreSQL"]; // skill profil contoh pengguna

// Tes: selama detail_state pending, kartu tidak diberi angka apa pun, apa pun isi profil.
test("BL-005: Dexa dengan tag ringkasan dan BitHealth tanpa syarat menunggu detail", () => {
  for (const { summary } of [dexa, bitHealth]) { // loop dua lowongan
    for (const profile of [skills, [], null]) {
      const result = computeJobCardMatch({ ...summary, detail_state: "pending" }, profile)!; // hitung skor kartu dengan state pending
      assert.deepEqual(result, { status: "pending-detail", score: null, matched: [], missing: [], total: 0 }); // cek: status pending-detail, skor null, daftar kosong
      assert.equal(matchCaption(result), "Skor menunggu detail"); // cek: keterangan 'Skor menunggu detail'
    }
  }
});

// Tes: deskripsi panjang tanpa syarat (atau hanya tag) tetap menunggu detail.
test("BL-005: deskripsi panjang dengan syarat kosong atau tag saja tetap menunggu detail", () => {
  for (const entry of [dexa, bitHealth]) { // loop dua lowongan
    const result = computeJobCardMatch({ // gabungkan ringkasan dan deskripsi detail, state pending
      ...entry.summary,
      description: entry.detail.description,
      detail_state: "pending",
    }, skills);
    assert.equal(result?.status, "pending-detail"); // cek: status tetap pending-detail
  }
});

// Tes: setelah detail lengkap, skor Dexa 80 dan BitHealth 29, sama dengan perhitungan lama.
test("BL-005: setelah enrich, Dexa 80% dan BitHealth 29% dengan perhitungan lama", () => {
  for (const [entry, expected] of [[dexa, 80], [bitHealth, 29]] as const) { // pasangan [lowongan, skor yang diharapkan]
    const job = { ...entry.summary, ...entry.detail, detail_state: "complete" as const };
    const score = computeJobCardMatch(job, skills); // hitung skor kartu
    assert.deepEqual(score, computeMatch(job, skills));
    assert.equal(score?.score, expected); // cek: angka sesuai harapan
    assert.deepEqual(computeJobCardMatch({ ...job, detail_state: "pending" }, skills), score, "baris lengkap sudah layak diberi skor meski penanda tertinggal"); // cek: baris yang sudah lengkap tetap diberi skor walau penanda pending tertinggal
  }
});

// Tes: bila kolom state kosong/null/unavailable/complete, perilaku sama seperti sebelum fitur ini ada.
test("BL-005: tanpa kolom, null, unavailable, dan complete pada ringkasan tetap berperilaku seperti sebelumnya", () => {
  for (const detail_state of [undefined, null, "unavailable", "complete"] as const) { // empat nilai state yang diuji
    for (const { summary } of [dexa, bitHealth]) {
      const job = detail_state === undefined ? summary : { ...summary, detail_state };
      assert.deepEqual(computeJobCardMatch(job, skills), computeMatch(summary, skills)); // cek: hasil kartu sama dengan hitungan penuh
      assert.deepEqual(computeJobCardMatch(job, []), computeMatch(summary, []));
      assert.equal(computeJobCardMatch(job, null), null); // cek: profil null tetap menghasilkan null
    }
  }
  assert.equal(computeJobCardMatch(dexa.summary, skills)?.score, 0); // cek: Dexa dengan ringkasan saja berskor 0
  assert.equal(matchCaption(computeJobCardMatch(bitHealth.summary, skills)!), NO_JOB_SKILLS_TEXT); // cek: BitHealth memakai teks 'tanpa syarat'
});

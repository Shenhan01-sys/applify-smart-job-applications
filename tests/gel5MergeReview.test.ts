// Tes pembaca-source untuk edge function generate-application, green-career-assessment, serta layanan greenCareerService dan automationQueue.
// Jalankan: node --test pada file tes ini. Konsep: edge function memakai klien admin yang melewati RLS, jadi lowongan privat milik pengguna lain harus dijawab 404 di kode itu sendiri.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url)); // __dirname manual (ES module tidak punya bawaan)
const root = path.resolve(__dirname, ".."); // root = folder repo frontend
const read = (...p: string[]) => readFileSync(path.join(root, ...p), "utf8"); // helper read: gabungkan segmen path dari root lalu baca

// Prasyarat DRAFT_2026-11-26_private_offportal_jobs.sql: Edge Function memakai klien admin (melewati RLS),
// jadi lowongan privat milik pengguna lain harus dijawab 404 di kode, dan kode tetap jalan sebelum kolomnya ada.
// Tes untuk dua edge function sekaligus (loop): lowongan privat milik pengguna lain dijawab 404; sebelum migrasi kolomnya undefined dan dianggap publik.
for (const fn of ["generate-application", "green-career-assessment"]) {
  test(`Edge Function ${fn}: lowongan privat milik pengguna lain dijawab 404 (undefined sebelum migrasi = publik)`, () => { // satu tes per nama fungsi
    const src = read("supabase", "functions", fn, "index.ts");
    assert.match(src, /job\.visibility === "private" && job\.created_by !== userId\) return json\(\{ error: "Job not found" \}, 404\)/); // wajib: kondisi private dan pembuat bukan pemanggil menghasilkan 404
  });
}

// Tes: layanan membaca umpan balik dari kolom feedback yang ditulis edge function.
test("greenCareerService.listCompletedAssessments membaca umpan balik dari kolom feedback yang ditulis Edge Function", () => {
  const svc = read("src", "services", "greenCareerService.ts");
  const edge = read("supabase", "functions", "green-career-assessment", "index.ts");
  assert.match(edge, /\.update\(\{ status, readiness_score: score, transcript: answers, feedback,/); // edge function menulis kolom feedback
  assert.match(svc, /\.select\("job_id, status, readiness_score, feedback, updated_at"\)/); // layanan memilih kolom feedback
  assert.doesNotMatch(svc, /row\?\.assessment\?\.feedback/); // dilarang: jalur baca lama yang salah
});

// Tes: enqueueAutoApply menampilkan pesan galat backend (bukan JSON mentah) dan membawa status HTTP.
test("enqueueAutoApply menampilkan pesan error backend (bukan JSON mentah) dan membawa status HTTP", () => {
  const src = read("src", "services", "automationQueue.ts");
  assert.match(src, /JSON\.parse\(text\)/); // wajib: respons galat di-parse sebagai JSON
  assert.match(src, /status: resp\.status/); // wajib: status HTTP ikut dibawa
});

// Tes pembaca-source: memastikan AuthContext, useSubscription, dashboard, skill-radar, dan green-career menangani siklus login/logout dengan benar.
// Jalankan: node --test pada file tes ini. Source dibaca sebagai teks lalu dicek dengan regex (tidak ada React yang dirender).
// Alasan: komponen React sulit dijalankan di Node tanpa browser, jadi pola kode penting dijaga dengan regex (mirip arch test di Laravel).
// Bila regex gagal cocok, artinya seseorang mengubah atau menghapus penjaga itu dari source.
import { test } from "node:test";
import assert from "node:assert/strict"; // assert/strict: assert.match(teks, regex) lolos bila teks cocok dengan regex
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks
import path from "node:path"; // path: menyusun lokasi file, juga fileURLToPath di baris berikutnya
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url)); // __dirname manual karena ES module tidak punya bawaan
const root = path.resolve(__dirname, ".."); // root = folder repo frontend (satu tingkat di atas tests)
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8"); // helper read: baca file relatif dari root repo, dipakai semua tes

// Tes: initSession dibungkus try/finally supaya layar tidak macet di status loading bila pengambilan sesi gagal.
test("BS-07: AuthContext membungkus initSession dengan try/finally agar loading tidak macet", () => {
  const src = read("src/contexts/AuthContext.tsx"); // source konteks autentikasi
  assert.match(src, /const initSession = async \(\) => \{\s*try \{/); // wajib: initSession async dengan try di awal
  assert.match(src, /finally \{\s*if \(active\) setLoading\(false\);/); // wajib: finally mematikan loading selama komponen masih aktif
});

// Tes: useSubscription berpindah data saat pengguna berganti dan mengosongkan state saat sesi kosong (tidak menampilkan plan pengguna lama).
test("BS-07: useSubscription mengamati user?.id dan mereset state saat sesi kosong", () => {
  const src = read("src/hooks/useSubscription.ts");
  assert.match(src, /useAuth\(\)/); // wajib: hook memakai useAuth
  assert.match(src, /\[nonce,\s*user\?\.id\]/); // wajib: dependency efek memuat user?.id, jadi data diambil ulang saat pengguna berganti
  assert.match(src, /if \(!user\?\.id\)/); // wajib: ada cabang untuk user tanpa id
});

// Tes: dashboard dan skill-radar mengosongkan state saat user null; dashboard menandai bila hasil terpotong di 500 baris.
test("BS-07: dashboard dan skill-radar membersihkan state saat user null, dashboard menandai batas 500 baris", () => {
  const dash = read("src/routes/dashboard.tsx");
  assert.match(dash, /if \(!user\?\.id\) \{\s*\/\/ BS-07/); // wajib: cabang user kosong di dashboard (diikuti komentar penanda)
  assert.match(dash, /setApplications\(\[\]\)/); // wajib: daftar lamaran dikosongkan
  assert.match(dash, /applications\.length >= 500/); // wajib: penanda batas 500 baris

  const radar = read("src/routes/skill-radar.tsx");
  assert.match(radar, /if \(!user\?\.id\) \{\s*\/\/ BS-07/); // wajib: cabang user kosong di skill-radar
  assert.match(radar, /setSkills\(\[\]\)/); // wajib: daftar skill dikosongkan
});

// Tes: green-career memuat asesmen tersimpan, mewajibkan jawaban teks minimal 20 karakter, dan menyimpan draf di sessionStorage.
test("BS-07 & UX-P7-15: green-career memuat hasil asesmen tersimpan, mewajibkan min 20 karakter teks, dan menyimpan draf ke sessionStorage", () => {
  const gc = read("src/routes/green-career.tsx");
  const svc = read("src/services/greenCareerService.ts");
  assert.match(svc, /listCompletedAssessments/); // wajib: layanan punya fungsi daftar asesmen selesai
  assert.match(gc, /listCompletedAssessments\(\)/);
  assert.match(gc, /MIN_TEXT_ANSWER_CHARS = 20/); // wajib: batas minimal 20 karakter jawaban teks
  assert.match(gc, /sessionStorage\.setItem/); // wajib: draf disimpan ke sessionStorage
  assert.match(gc, /sessionStorage\.getItem/); // wajib: draf dibaca kembali dari sessionStorage
});

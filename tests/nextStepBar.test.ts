// Menguji src/lib/nextStepBar.ts (bilah "Langkah berikutnya" di atas halaman) yang memakai checklist Beranda (onboardingChecklist.ts),
// plus teks AppShell.tsx dan checklistService.ts. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk view composer + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { buildChecklist, type ChecklistFacts } from "../src/lib/onboardingChecklist.ts";  // pembuat checklist dan tipe fakta
import { nextStepBarState, shouldRefreshChecklist } from "../src/lib/nextStepBar.ts";  // penentu keadaan bilah dan kapan baca ulang

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Helper: fakta checklist bawaan (profil lengkap, ada CV, belum ada draf), bisa ditimpa per tes.
const facts = (over: Partial<ChecklistFacts> = {}): ChecklistFacts => ({
  profileComplete: true,
  hasResume: true,
  drafts: 0,
  approved: 0,
  sent: 0,
  ...over,
});

// REQ-051 Fase 1 (3 Des 2026): bilah Langkah berikutnya memakai checklist Beranda.
// Bilah menyebut langkah pertama yang belum selesai, dengan nomor dan tombol ke halamannya.
test("REQ-051: menyebut langkah pertama yang belum selesai, dengan nomor dan tombol ke halamannya", () => {
  const s = nextStepBarState(buildChecklist(facts({ hasResume: false })), "/jobs", null);  // tanpa CV, sedang di halaman Lowongan
  assert.equal(s?.step.id, "cv");  // langkah yang disebut: CV
  assert.equal(s?.number, 2);  // nomor langkah 2
  assert.equal(s?.total, 5);  // dari 5 langkah
  assert.equal(s?.step.to, "/profile");  // tombol menuju Profil
  assert.equal(s?.showButton, true);  // tombol ditampilkan
});

// Di halaman tujuan langkah itu cukup teksnya, tanpa tombol.
test("REQ-051: di halaman tujuan langkah itu cukup teksnya, tanpa tombol", () => {
  const s = nextStepBarState(buildChecklist(facts()), "/jobs", null);
  assert.equal(s?.step.id, "draft");  // langkah berikut: draf
  assert.equal(s?.showButton, false);  // tanpa tombol
});

// Bilah tidak tampil di Beranda, saat checklist selesai, saat data belum diketahui, atau saat disembunyikan.
test("REQ-051: tidak tampil di Beranda, saat checklist selesai, saat data belum diketahui, atau saat disembunyikan", () => {
  assert.equal(nextStepBarState(buildChecklist(facts()), "/dashboard", null), null);  // di Beranda: tidak tampil
  assert.equal(nextStepBarState(buildChecklist(facts({ drafts: 3, approved: 1, sent: 1 })), "/jobs", null), null);  // semua selesai: tidak tampil
  assert.equal(nextStepBarState(null, "/jobs", null), null);  // data belum ada: tidak tampil
  // Profil belum diketahui (null) tidak dipilih sebagai langkah berikutnya; langkah berikut yang pasti belum dipilih.
  assert.equal(nextStepBarState(buildChecklist(facts({ profileComplete: null })), "/settings", null)?.step.id, "draft");  // profil belum diketahui tidak dipilih sebagai langkah
  assert.equal(nextStepBarState(buildChecklist(facts()), "/settings", "draft"), null);  // langkah draf disembunyikan: tidak tampil
  // Menyembunyikan satu langkah tidak menyembunyikan langkah sesudahnya.
  assert.equal(nextStepBarState(buildChecklist(facts({ drafts: 1 })), "/settings", "draft")?.step.id, "approve");  // menyembunyikan satu langkah tidak menyembunyikan yang sesudahnya
});

// Tes pembaca teks: AppShell memasang bilah sebelum isi, dan pemuat checklist hanya membaca.
test("REQ-051: AppShell memasang bilah sebelum isi halaman, dan pemuatnya hanya membaca", () => {
  const shell = read("../src/components/app/AppShell.tsx");  // baca source AppShell
  assert.match(shell, /<NextStepBar path=\{path\} \/>\s*\{children \?\? <Outlet \/>\}/);  // bilah ada sebelum konten
  const svc = read("../src/services/checklistService.ts");  // baca source layanan
  assert.doesNotMatch(svc, /\.(insert|update|upsert|delete)\(/);  // tidak ada tulis ke database
  assert.match(svc, /\.eq\("user_id", userId\)/);  // hanya data milik pengguna ini (setara WHERE user_id)
});

// Review sesi utama REQ-053: cache lebih lama, jadi dibaca ulang saat pengguna meninggalkan halaman tujuan langkah.
// Baca ulang checklist hanya sesudah meninggalkan halaman tujuan langkah yang tampil.
test("REQ-053: baca ulang hanya sesudah meninggalkan halaman tujuan langkah yang tampil", () => {
  assert.equal(shouldRefreshChecklist("/profile", "/jobs", "/profile"), true);  // tinggalkan Profil: baca ulang
  assert.equal(shouldRefreshChecklist("/jobs", "/approvals", "/jobs"), true);  // tinggalkan Lowongan: baca ulang
  assert.equal(shouldRefreshChecklist("/settings", "/jobs", "/profile"), false);  // bukan halaman tujuan: tidak
  assert.equal(shouldRefreshChecklist("/profile", "/profile", "/profile"), false);  // tetap di halaman: tidak
  assert.equal(shouldRefreshChecklist(null, "/jobs", "/profile"), false);  // tanpa halaman sebelumnya: tidak
  assert.equal(shouldRefreshChecklist("/profile", "/jobs", null), false);  // tanpa langkah: tidak
});

// Pemuat checklist berbagi permintaan yang sedang jalan, cache 2 menit, tanpa join lowongan.
test("REQ-053: pemuat checklist memakai bersama permintaan yang sedang berjalan, cache 2 menit, tanpa join lowongan", () => {
  const svc = read("../src/services/checklistService.ts");  // baca source layanan
  assert.match(svc, /export const CHECKLIST_CACHE_MS = 120_000;/);  // cache 120 detik
  assert.match(svc, /if \(inflight && inflight\.userId === userId\) return inflight\.promise;/);  // permintaan serupa dipakai bersama
  assert.match(svc, /from\("ai_applications"\)\.select\("status, submitted_at"\)/);  // hanya kolom status dan waktu kirim
  assert.doesNotMatch(svc, /jobs\(title/);  // tanpa join tabel jobs
  assert.match(read("../src/components/app/NextStepBar.tsx"), /loadChecklistFacts\(user\.id, \{ force \}\)/);  // bilah memanggil dengan opsi paksa
});

// Tes unit + pembaca-source untuk src/lib/onboardingChecklist.ts (buildChecklist) dan src/routes/dashboard.tsx.
// Jalankan: node --test pada file tes ini. buildChecklist mengubah hitungan data pengguna menjadi 5 langkah (profil, CV, draf, persetujuan, terkirim) dan menentukan langkah berikutnya.
// Nilai null berarti 'gagal dibaca' dan sengaja dibedakan dari false (belum selesai).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes terakhir
import { buildChecklist } from "../src/lib/onboardingChecklist.ts"; // fungsi yang diuji

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes ini
const fresh = { profileComplete: false, hasResume: false, drafts: 0, approved: 0, sent: 0 }; // fixture: akun baru, semua belum

// Tes: akun baru 0 dari 5 selesai dan langkah berikutnya adalah melengkapi profil.
test("akun baru: 0 dari 5 selesai, langkah berikutnya Lengkapi profil", () => {
  const c = buildChecklist(fresh); // hitung checklist akun baru
  assert.equal(c.total, 5);
  assert.equal(c.doneCount, 0);
  assert.equal(c.next?.id, "profile"); // langkah berikutnya: profile
  assert.equal(c.next?.to, "/profile"); // tautannya ke /profile
  assert.equal(c.complete, false);
  assert.deepEqual(c.steps.map((s) => s.id), ["profile", "cv", "draft", "approve", "sent"]); // urutan lima langkah tetap
});

// Tes: langkah berikutnya selalu yang pertama belum selesai, berurutan sampai terkirim.
test("langkah berikutnya selalu yang pertama belum selesai, berurutan sampai terkirim", () => {
  assert.equal(buildChecklist({ ...fresh, profileComplete: true }).next?.id, "cv"); // profil lengkap, berikutnya CV
  assert.equal(buildChecklist({ ...fresh, profileComplete: true, hasResume: true }).next?.id, "draft");
  assert.equal(buildChecklist({ ...fresh, profileComplete: true, hasResume: true, drafts: 2 }).next?.id, "approve"); // ada 2 draf, berikutnya persetujuan
  assert.equal(buildChecklist({ ...fresh, profileComplete: true, hasResume: true, drafts: 2, approved: 1 }).next?.id, "sent");
  const all = buildChecklist({ profileComplete: true, hasResume: true, drafts: 2, approved: 1, sent: 1 }); // semua selesai
  assert.equal(all.complete, true); // checklist lengkap
  assert.equal(all.next, null); // tidak ada langkah berikutnya
  assert.equal(all.doneCount, 5);
});

// Tes: data yang gagal dibaca (null) tidak dianggap selesai maupun belum, dan tidak dipilih sebagai langkah berikutnya.
test("data yang gagal dibaca tidak dianggap selesai atau belum, dan tidak dipilih sebagai langkah berikutnya", () => {
  const c = buildChecklist({ profileComplete: null, hasResume: null, drafts: 0, approved: null, sent: 0 }); // profil, CV, persetujuan semuanya null
  assert.equal(c.steps[0].done, null); // langkah profil: done null
  assert.equal(c.steps[1].done, null);
  assert.equal(c.next?.id, "draft"); // berikutnya melompat ke draf
  assert.equal(c.doneCount, 0);
});

// Tes: lamaran terkirim menyiratkan draf dan persetujuan sudah ada walau hitungan persetujuan gagal dibaca.
test("lamaran terkirim berarti draf dan persetujuan sudah ada, walau hitungan persetujuan gagal dibaca", () => {
  const c = buildChecklist({ profileComplete: true, hasResume: true, drafts: 0, approved: null, sent: 1 }); // drafts 0 dan approved null tetapi sent 1
  assert.equal(c.steps.find((s) => s.id === "draft")?.done, true); // langkah draf dianggap selesai
  assert.equal(c.steps.find((s) => s.id === "approve")?.done, true);
  assert.equal(c.complete, true); // checklist lengkap
});

// Tes: teks langkah memakai gaya Indonesia (tanpa em dash dan tanda seru) dan menegaskan tidak ada lamaran terkirim sebelum Setujui.
test("teks langkah: bahasa Indonesia, tanpa em dash dan tanda seru, menyebut jaminan Setujui", () => {
  const c = buildChecklist(fresh);
  const all = c.steps.map((s) => `${s.title} ${s.detail} ${s.cta}`).join(" "); // gabungkan semua teks langkah
  assert.doesNotMatch(all, /—|!/); // tidak boleh ada em dash atau tanda seru
  assert.match(c.steps.find((s) => s.id === "approve")!.detail, /Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui/); // jaminan: tidak ada lamaran dikirim sebelum pengguna menekan Setujui
});

// Tes pembaca-source: Beranda memasang checklist dari data nyata, dan bulatan statistik 0 tidak tampil untuk akun kosong.
test("Beranda: checklist dipasang dari data nyata; tiga bulatan 0 tidak tampil untuk akun kosong", () => {
  const page = read("../src/routes/dashboard.tsx"); // source halaman dashboard
  assert.match(page, /buildChecklist\(\{/); // wajib: checklist dibangun dari data
  assert.match(page, /!checklist\.complete && <OnboardingChecklist/); // wajib: checklist hanya tampil bila belum lengkap
  assert.match(page, /from\("approval_requests"\)\.select\("id", \{ count: "exact", head: true \}\)/); // wajib: hitungan persetujuan dari tabel approval_requests (count only)
  assert.match(page, /select\("full_name, resume_url"\)/);
  assert.match(page, /\{\(stats\.total > 0 \|\| loadError\) && \(\s*<MissionControlStage/); // wajib: panel statistik hanya bila ada lamaran atau galat
  assert.match(page, /role="progressbar"/);
  assert.match(page, /<Link to=\{step\.to\}/); // wajib: tautan langkah memakai Link
});

// Tes unit + pembaca-source untuk src/lib/onboarding.ts (needsOnboarding, postLoginTarget, applyBlockers) dan src/lib/profilePreferences.ts, serta rute login, auth.callback, profile, dan modal Lamar.
// Jalankan: node --test pada file tes ini. Konsep: setelah login, pengguna dengan profil belum lengkap diarahkan ke Profil dengan banner sambutan; AI Apply hanya ditahan oleh kolom wajib; preferensi pencarian disimpan dengan aturan nilai tegas.
// Padanan Laravel: unit test redirect pasca login berdasarkan kelengkapan profil (middleware) dan test mapper form ke kolom.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks
import { applyBlockers, needsOnboarding, postLoginTarget, EMPTY_PROFILE_SUMMARY } from "../src/lib/onboarding.ts"; // penentu onboarding, tujuan setelah login, penghalang lamar, dan profil kosong
import {
  EMPTY_PREFERENCES, // profil kosong bawaan untuk pembanding
  preferencesFromSettings,
  preferencesToSettings, // baca dan tulis preferensi dari pengaturan
  toggleInList, // toggle item daftar
  validatePreferences, // validasi batas nilai preferensi
} from "../src/lib/profilePreferences.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const complete = { full_name: "Rina Putri", current_title: "Analis Data", skills: 4, experiences: 1, education: 1 }; // profil lengkap contoh

// Tes: profil kosong atau kurang nama, jabatan, skill diarahkan ke Profil dengan banner sambutan.
test("profil kosong atau kurang nama, jabatan, skill diarahkan ke Profil dengan banner sambutan", () => {
  assert.equal(needsOnboarding(EMPTY_PROFILE_SUMMARY), true); // profil kosong perlu onboarding
  assert.equal(needsOnboarding({ ...complete, full_name: "  " }), true); // nama berisi spasi saja dianggap kosong
  assert.equal(needsOnboarding({ ...complete, skills: 0 }), true);
  assert.deepEqual(postLoginTarget(EMPTY_PROFILE_SUMMARY), { to: "/profile", search: { welcome: 1 } }); // tujuan: Profil dengan parameter welcome
});

// Tes: belum ada pengalaman dan pendidikan sama sekali memicu onboarding; lulusan baru dengan pendidikan tidak.
test("belum ada pengalaman dan pendidikan sama sekali juga memicu onboarding; lulusan baru dengan pendidikan tidak", () => {
  assert.equal(needsOnboarding({ ...complete, experiences: 0, education: 0 }), true); // tanpa pengalaman dan pendidikan: perlu
  assert.equal(needsOnboarding({ ...complete, experiences: 0, education: 1 }), false); // ada pendidikan: tidak perlu
  assert.equal(needsOnboarding(complete), false);
  assert.deepEqual(postLoginTarget(complete), { to: "/dashboard" }); // tujuan: dashboard
});

// Tes: ringkasan profil gagal dibaca (null) tidak mengunci pengguna; tetap ke dashboard.
test("ringkasan profil gagal dibaca (null) tidak mengunci pengguna: tetap ke dashboard", () => {
  assert.deepEqual(postLoginTarget(null), { to: "/dashboard" }); // null: dashboard
});

// Tes: AI Apply ditahan hanya untuk kolom wajib; pengalaman bukan penghalang.
test("AI Apply ditahan hanya untuk kolom wajib; pengalaman bukan penghalang", () => {
  assert.deepEqual(applyBlockers(complete), []); // profil lengkap: tidak ada penghalang
  assert.deepEqual(applyBlockers({ ...complete, experiences: 0, education: 0 }), []);
  const blockers = applyBlockers(EMPTY_PROFILE_SUMMARY); // profil kosong: tiga penghalang
  assert.equal(blockers.length, 3); // tepat tiga
  assert.match(blockers.join(" "), /Nama lengkap/); // menyebut Nama lengkap
  assert.match(blockers.join(" "), /skill/i);
});

// Tes pembaca-source: login dan callback memakai tujuan onboarding, bukan langsung /dashboard.
test("login dan callback memakai tujuan onboarding, bukan langsung /dashboard", () => {
  const login = read("../src/routes/login.tsx"); // source halaman login
  const cb = read("../src/routes/auth.callback.tsx");
  for (const src of [login, cb]) { // untuk login dan callback sekaligus
    assert.match(src, /resolvePostLoginTarget/); // wajib: memakai penentu tujuan
    assert.match(src, /navigate\(\{ to: "\/profile", search: \{ welcome: 1 \} \}\)/); // wajib: tujuan Profil dengan welcome
  }
  // masuk berhasil tidak lagi langsung ke /dashboard: pilihan ada di tujuan hasil resolvePostLoginTarget
  assert.doesNotMatch(login, /signInWithPassword[\s\S]{0,200}navigate\(\{ to: "\/dashboard" \}\)/); // dilarang: langsung ke dashboard sesudah login password
});

// Tes pembaca-source: halaman Profil punya banner sambutan, langkah lanjut sesudah Simpan dan Selesai, dan preferensi disimpan.
test("halaman Profil: banner sambutan, langkah lanjut setelah Simpan & Selesai, preferensi disimpan", () => {
  const src = read("../src/routes/profile.tsx"); // source halaman profil
  assert.match(src, /validateSearch/); // wajib: validasi parameter query
  assert.match(src, /WELCOME_STEPS/);
  assert.match(src, /Cari lowongan/); // wajib: tombol Cari lowongan
  assert.match(src, /to="\/jobs"/); // wajib: tautan ke Lowongan
  assert.match(src, /updateSettings\(/); // wajib: pengaturan disimpan lewat updateSettings
  assert.doesNotMatch(src, /belum disimpan ke server/);
});

// Tes pembaca-source: modal Lamar menahan profil kosong sebelum memakai kuota dan menautkan ke Profil.
test("AIApplyModal menahan profil kosong sebelum memakai kuota dan menautkan ke /profile", () => {
  const src = read("../src/components/AIApplyModal.tsx"); // source modal Lamar
  assert.match(src, /applyBlockers/); // wajib: memakai penghalang lamar
  assert.match(src, /to="\/profile"/);
  assert.match(src, /Lengkapi profil/);
  // tombol generate dikunci oleh blokir profil
  assert.match(src, /canApply = !quotaExhausted && profileOk/); // tombol generate dikunci oleh penghalang profil
});

// Tes: preferensi tanpa pilihan bawaan; kosong berarti tidak menyaring.
test("preferensi: tanpa pilihan bawaan; kosong berarti tidak menyaring", () => {
  assert.deepEqual(EMPTY_PREFERENCES.work_types, []); // jenis kerja awal kosong
  assert.deepEqual(preferencesToSettings(EMPTY_PREFERENCES), { // pengaturan dari preferensi kosong: semua null atau daftar kosong
    desired_salary: null, current_ctc: null, notice_period: null, search_location: null, job_type_filter: [], work_type_filter: [],
  });
});

// Tes: nilai kolom dibaca dan ditulis, nilai asing dibuang, angka tidak valid menjadi 0.
test("preferensi: nilai kolom dibaca dan ditulis, nilai asing dibuang, angka tidak valid jadi 0", () => {
  const form = preferencesFromSettings({ // baca dari kolom pengaturan
    desired_salary: "8000000", current_ctc: -5, notice_period: 14, search_location: "Yogyakarta",
    job_type_filter: ["full-time", "freelance"], work_type_filter: ["remote", "on-site", "x"],
  });
  assert.deepEqual(form, { // hasil: tipe asing (freelance, x) dibuang, angka negatif menjadi 0
    desired_salary: 8000000, current_ctc: 0, notice_period: 14, job_types: ["full-time"], work_types: ["remote", "on-site"], search_location: "Yogyakarta",
  });
  const out = preferencesToSettings({ ...form, search_location: "  Sleman  " }); // tulis kembali dengan lokasi berspasi
  assert.equal(out.search_location, "Sleman"); // lokasi dipangkas
  assert.equal(out.desired_salary, 8000000);
  assert.equal(out.current_ctc, null);
  assert.deepEqual(preferencesFromSettings(null), EMPTY_PREFERENCES); // null kembali ke preferensi kosong
});

// STATUS UAT-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/onboarding.test.ts) | E2E BELUM
// Tes: masa pemberitahuan 0 (bisa langsung) tersimpan 0, kolom kosong tersimpan null, gaji 0 tetap null.
test("preferensi: masa pemberitahuan 0 (bisa langsung) tersimpan 0, kolom kosong tersimpan null, gaji 0 tetap null", () => {
  assert.equal(preferencesFromSettings({ notice_period: 0 }).notice_period, 0); // angka 0 tetap 0
  assert.equal(preferencesFromSettings({ notice_period: "0" }).notice_period, 0);
  for (const v of [null, undefined, "", "  ", -1, "abc"]) assert.equal(preferencesFromSettings({ notice_period: v }).notice_period, null, String(v)); // nilai kosong atau salah menjadi null
  assert.equal(EMPTY_PREFERENCES.notice_period, null);

  assert.equal(preferencesToSettings({ ...EMPTY_PREFERENCES, notice_period: 0 }).notice_period, 0); // nol ditulis sebagai 0
  assert.equal(preferencesToSettings({ ...EMPTY_PREFERENCES, notice_period: null }).notice_period, null);
  assert.equal(preferencesToSettings({ ...EMPTY_PREFERENCES, notice_period: 30 }).notice_period, 30);
  const zeros = preferencesToSettings({ ...EMPTY_PREFERENCES, desired_salary: 0, current_ctc: 0, notice_period: 0 }); // gaji dan CTC 0 menjadi null, masa pemberitahuan 0 tetap
  assert.equal(zeros.desired_salary, null);
  assert.equal(zeros.current_ctc, null);
  assert.equal(zeros.notice_period, 0); // masa pemberitahuan 0 tersimpan

  // 0 bukan galat validasi; di atas batas tetap galat.
  assert.deepEqual(validatePreferences({ ...EMPTY_PREFERENCES, notice_period: 0 }), {}); // nol bukan galat validasi
  assert.ok(validatePreferences({ ...EMPTY_PREFERENCES, notice_period: 400 }).notice_period); // di atas batas tetap galat
});

// Tes: validasi batas dan toggle daftar.
test("preferensi: validasi batas dan toggle daftar", () => {
  assert.deepEqual(validatePreferences(EMPTY_PREFERENCES), {}); // preferensi kosong valid
  const errs = validatePreferences({ ...EMPTY_PREFERENCES, notice_period: 400, desired_salary: 2e10 }); // nilai di atas batas menghasilkan galat
  assert.ok(errs.notice_period && errs.desired_salary); // galat untuk dua kolom
  assert.deepEqual(toggleInList(["a"], "b"), ["a", "b"]); // toggle menambah item
  assert.deepEqual(toggleInList(["a", "b"], "a"), ["b"]); // toggle menghapus item yang ada
});

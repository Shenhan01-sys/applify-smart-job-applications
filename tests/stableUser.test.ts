// Tes unit + pembaca-source untuk src/lib/stableUser.ts (keepUserIfUnchanged), src/contexts/AuthContext.tsx, dan src/routes/profile.tsx.
// Jalankan: node --test pada file tes ini. Konsep: React membandingkan objek dengan referensi; objek user baru yang isinya sama memicu render ulang dan menghapus isian form.
// Padanan Laravel: tidak ada langsung; mirip memoization agar view tidak dirender ulang bila data tidak berubah.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keepUserIfUnchanged } from "../src/lib/stableUser.ts"; // fungsi yang diuji: mengembalikan objek lama bila akun sama dan tidak berubah

// ---- objek user stabil: event auth berulang tidak boleh memuat ulang halaman dan menghapus isian form ----

// Tes: event auth untuk akun yang sama (isi identik) mempertahankan objek lama.
test("user stabil: event auth untuk akun yang sama mempertahankan objek lama", () => {
  const prev = { id: "u1", updated_at: "2026-11-19T10:00:00Z", email: "a@contoh.id" };
  const next = { id: "u1", updated_at: "2026-11-19T10:00:00Z", email: "a@contoh.id" };
  assert.equal(keepUserIfUnchanged(prev, next), prev); // harus objek yang sama persis (referensi), bukan salinan
});

// Tes: bila updated_at berubah, objek baru dipakai.
test("user stabil: akun diperbarui (updated_at berubah) memakai objek baru", () => {
  const prev = { id: "u1", updated_at: "2026-11-19T10:00:00Z" }; // versi lama jam 10
  const next = { id: "u1", updated_at: "2026-11-19T11:00:00Z" };
  assert.equal(keepUserIfUnchanged(prev, next), next); // hasil: objek baru
});

// Tes: ganti akun, login pertama, dan logout.
test("user stabil: ganti akun, login pertama, dan logout", () => {
  assert.deepEqual(keepUserIfUnchanged({ id: "u1" }, { id: "u2" }), { id: "u2" }); // ganti akun: objek baru
  assert.deepEqual(keepUserIfUnchanged(null, { id: "u1" }), { id: "u1" }); // dari kosong ke login: objek baru
  assert.equal(keepUserIfUnchanged({ id: "u1" }, null), null); // logout: null
});

// Tes pembaca-source: AuthContext memakai helper di dua tempat (getSession dan onAuthStateChange) dan tidak lagi set user mentah.
test("AuthContext memakai keepUserIfUnchanged di getSession dan onAuthStateChange", () => {
  const src = readFileSync(new URL("../src/contexts/AuthContext.tsx", import.meta.url), "utf8"); // source konteks autentikasi
  assert.equal((src.match(/keepUserIfUnchanged\(/g) ?? []).length >= 2, true); // minimal dua pemanggilan helper
  assert.equal(/setUser\(session\?\.user \?\? null\)/.test(src), false); // dilarang: setUser langsung dari sesi
});

// Tes pembaca-source: form profil memakai updater fungsional agar ketikan cepat tidak saling menimpa.
test("form profil dasar memakai updater fungsional agar isian tidak saling menimpa", () => {
  const src = readFileSync(new URL("../src/routes/profile.tsx", import.meta.url), "utf8"); // source halaman profil
  assert.equal(src.includes("setFormData({...formData, [field.key]"), false); // dilarang: setFormData dengan objek yang menangkap nilai lama
});

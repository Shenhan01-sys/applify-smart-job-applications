// Menguji src/lib/passwordPolicy.ts (sandi baru minimal 8 karakter, berisi huruf dan angka) dan pemetaan galat di authErrors.ts,
// serta teks login.tsx dan reset-password.tsx. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: aturan Password::min(8)->letters()->numbers() pada FormRequest, diuji dengan PHPUnit.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";  // baca file dan isi folder
import {  // batas, pesan, petunjuk, dan fungsi pemeriksa
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_HINT,
  PASSWORD_POLICY_MESSAGE,
  isPasswordPolicyMet,
  passwordPolicyError,
} from "../src/lib/passwordPolicy.ts";
import { describeAuthError } from "../src/lib/authErrors.ts";  // penerjemah galat Supabase Auth

const srcDir = new URL("../src/", import.meta.url);  // folder src sebagai URL dasar
const readSrc = (rel: string) => readFileSync(new URL(rel, srcDir), "utf8");  // helper baca file src

// Aturan sandi: minimal 8 karakter, memuat huruf dan angka.
test("aturan sandi: minimal 8 karakter, memuat huruf dan angka (selaras Supabase 'Letters and digits')", () => {
  assert.equal(PASSWORD_MIN_LENGTH, 8);  // panjang minimal 8
  for (const ok of ["abcdefg1", "Sandi1234", "1234abcd", "P4ssw0rd!", "kata sandi 1 yang panjang sekali", "a1".repeat(40)]) {
    assert.equal(isPasswordPolicyMet(ok), true, ok);  // sandi sah lolos
    assert.equal(passwordPolicyError(ok), null, ok);  // tidak ada pesan galat
  }
});

// Sandi pendek, tanpa angka, tanpa huruf, atau bukan string ditolak dengan pesan yang sama.
test("aturan sandi: pendek, tanpa angka, tanpa huruf, atau bukan string ditolak dengan pesan yang sama", () => {
  const bad: unknown[] = [  // daftar sandi buruk
    "", "abc12", "abcdef1", "1234567", // kurang dari 8 karakter (7 karakter berisi huruf dan angka pun ditolak)
    "abcdefgh", "ABCDEFGHIJ", // tanpa angka
    "12345678", "0000000000", // tanpa huruf
    "!!!!!!!!", "        ", // simbol atau spasi saja
    "éééééé12", // huruf non-ASCII tidak dihitung: Supabase memakai a-z dan A-Z
    undefined, null, 12345678, {}, ["abcdefg1"],  // bukan string
  ];
  for (const pw of bad) {  // tiap sandi buruk
    assert.equal(isPasswordPolicyMet(pw), false, String(pw));  // aturan tidak terpenuhi
    assert.equal(passwordPolicyError(pw), PASSWORD_POLICY_MESSAGE, String(pw));  // pesan galat seragam
  }
  // Tepat 8 karakter lolos, 7 karakter tidak.
  assert.equal(isPasswordPolicyMet("abcdefg1"), true);  // 8 karakter lolos
  assert.equal(isPasswordPolicyMet("abcdef1"), false);  // 7 karakter ditolak
});

// Pesan aturan berbahasa Indonesia dan menyebut batas 8, huruf, serta angka.
test("pesan aturan sandi berbahasa Indonesia dan menyebut batas 8, huruf, serta angka", () => {
  assert.match(PASSWORD_POLICY_MESSAGE, /minimal 8 karakter/);  // menyebut minimal 8
  assert.match(PASSWORD_POLICY_MESSAGE, /huruf serta angka/);  // menyebut huruf serta angka
  assert.match(PASSWORD_POLICY_HINT, /8 karakter.*huruf dan angka/);  // petunjuk ringkas
});

// Galat weak_password dari Supabase dipetakan ke pesan aturan yang sama dengan validasi klien.
test("galat weak_password dari Supabase dipetakan ke pesan aturan yang sama dengan validasi klien", () => {
  const cases: unknown[] = [  // empat bentuk galat server
    { code: "weak_password", message: "Password should contain at least one character of each", status: 422 },
    { code: "weak_password", message: "Password is known to be weak and easy to guess" },
    { message: "Password should be at least 8 characters." },
    { message: "Weak password" },
  ];
  for (const err of cases) {  // tiap galat
    assert.equal(describeAuthError(err), PASSWORD_POLICY_MESSAGE, JSON.stringify(err));  // dipetakan ke pesan aturan
  }
  // Galat masuk (sandi lama salah) tidak ikut berubah.
  assert.match(describeAuthError({ code: "invalid_credentials", message: "Invalid login credentials" }), /Email atau kata sandi salah/);
});

// login.tsx: aturan sandi baru hanya menjaga pendaftaran; masuk dengan sandi lama tidak divalidasi.
test("login.tsx: aturan sandi baru hanya menjaga pendaftaran, masuk dengan sandi lama tidak divalidasi", () => {
  const login = readSrc("routes/login.tsx");  // baca source login
  const gate = login.indexOf("passwordPolicyError(password)");  // posisi pemeriksaan
  assert.ok(gate > 0, "pendaftaran harus memeriksa aturan sandi");  // pendaftaran memeriksa aturan
  assert.equal(login.split("passwordPolicyError(").length - 1, 1, "aturan hanya diperiksa satu kali, di cabang daftar");  // hanya satu pemeriksaan, di cabang daftar
  // Pemeriksaan ada di dalam cabang daftar dan sebelum permintaan ke Supabase.
  assert.match(login.slice(Math.max(0, gate - 200), gate), /if \(isSignUp\)/);  // pemeriksaan di dalam cabang daftar
  assert.ok(gate < login.indexOf("supabase.auth.signUp("), "pemeriksaan harus mendahului signUp");  // sebelum permintaan signUp
  assert.ok(gate < login.indexOf("setLoading(true)"), "pemeriksaan harus mendahului keadaan memuat");  // sebelum keadaan memuat
  assert.ok(gate < login.indexOf("supabase.auth.signInWithPassword("));  // sebelum masuk dengan sandi
  // Kolom sandi tidak boleh punya batas panjang HTML: masuk dengan sandi 6 karakter tetap boleh dikirim.
  assert.doesNotMatch(login, /minLength=/);  // kolom sandi tanpa batas panjang HTML
});

// reset-password.tsx memakai aturan yang sama dan tidak lagi memeriksa 6 karakter.
test("reset-password.tsx memakai aturan yang sama dan tidak lagi memeriksa 6 karakter", () => {
  const reset = readSrc("routes/reset-password.tsx");  // baca source reset
  assert.match(reset, /passwordPolicyError\(password\)/);  // memakai aturan baru
  assert.doesNotMatch(reset, /length < 6/);  // tanpa batas 6
  assert.doesNotMatch(reset, /minLength=/);  // tanpa minLength
  assert.doesNotMatch(reset, /Minimal 6 karakter/);  // tanpa pesan lama
});

// Setiap berkas yang membuat atau mengganti sandi memakai passwordPolicy.
test("setiap berkas yang membuat atau mengganti sandi di src memakai passwordPolicy", () => {
  const files = readdirSync(srcDir, { recursive: true, encoding: "utf8" }).filter((f) => /\.(ts|tsx)$/.test(f));  // semua file ts dan tsx di src
  const creators = files.filter((f) => {  // berkas yang membuat atau mengganti sandi
    const text = readSrc(f);  // baca teks berkas
    return /auth\.signUp\(/.test(text) || /auth\.updateUser\(\s*\{[^}]*password/.test(text);  // memanggil signUp atau updateUser dengan password
  });
  assert.deepEqual(creators.sort(), ["routes/login.tsx", "routes/reset-password.tsx"], "tempat baru yang membuat sandi harus ditambahkan ke tes ini");  // hanya dua berkas yang diharapkan
  for (const f of creators) assert.match(readSrc(f), /passwordPolicyError/, f);  // keduanya memakai aturan
});

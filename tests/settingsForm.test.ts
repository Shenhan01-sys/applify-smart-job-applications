// Menguji pembantu form Pengaturan Agen dan Profil: src/lib/settingsForm.ts (daftar dipisah koma, gaji Indonesia, angka opsional, masa pemberitahuan)
// serta teks automation-settings.tsx dan profile.tsx, dan pemindaian kode backend/worker/ekstensi untuk kolom yang tidak dibaca. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk helper parser + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";  // cek file, baca, daftar folder, info file
import { join } from "node:path";  // gabung path
import { fileURLToPath } from "node:url";  // ubah URL ke path
import { listToText, noticePeriodToText, numberToText, parseCommaList, parseIndonesianSalary, parseNoticePeriod, parseOptionalNumber, sameList } from "../src/lib/settingsForm.ts";  // pembantu: daftar teks, angka, gaji, masa pemberitahuan

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif
/** Komentar JSX dibuang: yang dicek adalah yang tampil atau dikirim, bukan catatan pengembang. */
const stripComments = (src: string) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const settingsPage = stripComments(read("../src/routes/automation-settings.tsx"));  // source halaman Pengaturan Agen tanpa komentar
const profilePage = stripComments(read("../src/routes/profile.tsx"));  // source halaman Profil tanpa komentar

// Daftar dipisah koma: spasi dan potongan kosong dirapikan; teks mentah tetap bisa diketik.
test("daftar dipisah koma: spasi dan potongan kosong dirapikan, dan teks mentah tidak dirakit ulang dari array", () => {
  assert.deepEqual(parseCommaList("React, Node ,, Go"), ["React", "Node", "Go"]);  // spasi dan kosong dirapikan
  assert.deepEqual(parseCommaList(""), []);  // kosong jadi daftar kosong
  assert.deepEqual(parseCommaList(" , ,"), []);  // hanya pemisah jadi kosong
  assert.deepEqual(parseCommaList("Software Engineer"), ["Software Engineer"]);  // satu nama dengan spasi tetap utuh
  assert.equal(listToText(["a", "b"]), "a, b");  // daftar menjadi teks
  assert.equal(listToText(undefined), "");  // undefined jadi teks kosong
  assert.equal(listToText(null), "");  // null jadi teks kosong
  // Dulu: setiap ketikan "a, " dirakit ulang menjadi "a" dan koma yang baru diketik hilang. Sekarang kolom
  // menyimpan teksnya sendiri, dan sameList menahan penimpaan selama isi luarnya sama dengan yang diketik.
  const typed = "a, ";  // teks yang diketik
  assert.notEqual(listToText(parseCommaList(typed)), typed);  // merakit ulang mengubah teks (alasan kolom menyimpan teks sendiri)
  assert.equal(sameList(parseCommaList(typed), ["a"]), true);  // sameList menahan penimpaan
  assert.equal(sameList(parseCommaList("a, b"), ["a"]), false);  // beda isi: tidak sama
  assert.equal(sameList(undefined, []), true);  // undefined dan kosong sama
  assert.equal(sameList(["a"], undefined), false);  // beda: tidak sama
});

// Kolom angka kosong dikirim sebagai null, bukan 0.
test("kolom angka kosong dikirim sebagai null, bukan 0", () => {
  assert.equal(parseOptionalNumber(""), null);  // kosong
  assert.equal(parseOptionalNumber("   "), null);  // spasi
  assert.equal(parseOptionalNumber("abc"), null);  // bukan angka
  assert.equal(parseOptionalNumber("0"), null);  // nol dianggap kosong
  assert.equal(parseOptionalNumber("-5"), null);  // negatif ditolak
  assert.equal(parseOptionalNumber("Infinity"), null);  // tak hingga ditolak
  assert.equal(parseOptionalNumber("5000000"), 5000000);  // angka valid
  assert.equal(parseOptionalNumber(" 30 "), 30);  // spasi dirapikan
});

// Parser gaji Indonesia membaca pemisah ribuan, Rp, desimal, dan satuan.
test("parser gaji Indonesia membaca pemisah ribuan, Rp, desimal, dan satuan", () => {
  for (const [input, expected] of [  // pasangan masukan dan hasil
    ["5.000.000", 5_000_000],
    ["6,5 jt", 6_500_000],
    ["6.5 juta", 6_500_000],
    ["Rp 8.500.000", 8_500_000],
    ["7500000", 7_500_000],
    ["6.500", 6_500],
    ["Rp 1,25 juta", 1_250_000],
    ["2 rb", 2_000],
    ["Rp. 7.500.000", 7_500_000],
    ["5.000.000,-", 5_000_000],
    ["IDR 5.000.000", 5_000_000],
    ["5.000.000 per bulan", 5_000_000],
    ["6 jt/bulan", 6_000_000],
  ] as const) assert.equal(parseIndonesianSalary(input), expected, input);  // tiap pasangan harus cocok
  for (const input of ["", "   ", "Rp", "enam juta", "5,5jt++", "-5000", "Infinity", "6,5", "6.5"]) {  // masukan tak valid
    assert.equal(parseIndonesianSalary(input), null, input);  // hasil null
  }
});

// Masa pemberitahuan tanpa nilai tersimpan tampil kosong, tidak 30.
test("masa pemberitahuan tanpa nilai tersimpan tampil kosong, tidak 30", () => {
  assert.equal(numberToText(null), "");  // null
  assert.equal(numberToText(undefined), "");  // undefined
  assert.equal(numberToText(0), "");  // nol
  assert.equal(numberToText(30), "30");  // 30 tampil 30
  assert.doesNotMatch(settingsPage, /notice_period\?\.toString\(\) \|\| '30'/);  // tidak ada bawaan 30 di halaman
  // UAT-051: masa pemberitahuan memakai pembaca sendiri karena 0 sah (bisa langsung), tidak seperti gaji.
  assert.match(settingsPage, /value=\{noticePeriodToText\(settings\.notice_period\)\}/);  // masa pemberitahuan memakai pembaca sendiri
});

// STATUS UAT-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/settingsForm.test.ts) | E2E BELUM
test("masa pemberitahuan: 0 tersimpan dan tampil sebagai 0 (bisa langsung), kosong tetap null", () => {  // Masa pemberitahuan: 0 tersimpan dan tampil sebagai 0; kosong tetap null.
  assert.equal(parseNoticePeriod("0"), 0);  // 0 -> 0
  assert.equal(parseNoticePeriod(" 0 "), 0);  // dengan spasi
  assert.equal(parseNoticePeriod("30"), 30);  // 30
  assert.equal(parseNoticePeriod("14.4"), 14);  // dibulatkan
  for (const raw of ["", "   ", "abc", "-1", "Infinity"]) assert.equal(parseNoticePeriod(raw), null, JSON.stringify(raw));  // masukan tak valid -> null
  assert.equal(noticePeriodToText(0), "0");  // 0 tampil 0
  assert.equal(noticePeriodToText(30), "30");  // 30 tampil 30
  assert.equal(noticePeriodToText(null), "");  // null tampil kosong
  assert.equal(noticePeriodToText(undefined), "");  // undefined tampil kosong
  assert.equal(noticePeriodToText(-3), "");  // negatif tampil kosong
  // Gaji tidak berubah: 0 tetap kosong.
  assert.equal(numberToText(0), "");  // gaji: nol tetap kosong
  assert.equal(parseOptionalNumber("0"), null);  // gaji opsional nol null
  // Kolom di langkah Preferensi Profil: kosong = null, "0" = 0, dan 0 tampil "0" (bukan kolom kosong).
  assert.match(profilePage, /value=\{preferences\.notice_period \?\? ''\}/);  // langkah Preferensi Profil
  assert.match(profilePage, /notice_period: raw === '' \? null : Math\.max\(0, parseInt\(raw, 10\) \|\| 0\)/);  // kosong null, bukan nol
  assert.doesNotMatch(profilePage, /value=\{preferences\[field\.key\] \|\| ''\}/);  // tanpa fallback lama
});

// Halaman Pengaturan Agen memakai kolom daftar dengan teks mentah dan angka yang dirapikan.
test("halaman Pengaturan Agen memakai kolom daftar dengan teks mentah dan angka null", () => {
  assert.match(settingsPage, /<CommaListField\s+label="Kata kunci pencarian/);  // kolom kata kunci
  assert.match(settingsPage, /<CommaListField\s+label="Perusahaan yang dihindari/);  // kolom perusahaan dihindari
  assert.match(settingsPage, /<CommaListField\s+label="Kata yang dihindari di lowongan/);  // kolom kata dihindari
  assert.doesNotMatch(settingsPage, /\.join\(', '\)/);  // tanpa join manual
  assert.doesNotMatch(settingsPage, /v\.split\(','\)/);  // tanpa split manual
  assert.doesNotMatch(settingsPage, /updateField\('(desired_salary|current_ctc|notice_period)', Number\(v\)\)/);  // tanpa updateField angka mentah
  assert.match(settingsPage, /parseIndonesianSalary\(salaryText\.desired_salary\)/);  // gaji diharapkan lewat parser
  assert.match(settingsPage, /parseIndonesianSalary\(salaryText\.current_ctc\)/);  // gaji sekarang lewat parser
  assert.match(settingsPage, /label="Gaji yang diharapkan \(Rp, sesuai isian formulir\)" type="text" inputMode="decimal"/);  // label gaji
  assert.match(settingsPage, /Contoh: 5\.000\.000 atau 6,5 jt/);  // contoh format gaji
  assert.match(settingsPage, /updateField\('notice_period', parseNoticePeriod\(v\)\)/);  // masa pemberitahuan lewat parser
  // teks mentah dirapikan saat kolom ditinggalkan
  assert.match(settingsPage, /onBlur=\{\(\) => setText\(listToText\(parseCommaList\(text\)\)\)\}/);  // teks dirapikan saat kolom ditinggalkan
});

// Langkah Preferensi Profil menerima format gaji Rupiah dan mencegah simpan bila format salah.
test("langkah Preferensi Profil menerima format gaji Rupiah dan mencegah simpan dengan format salah", () => {
  assert.match(profilePage, /type="text"[\s\S]*?inputMode="decimal"/);  // input teks dengan keyboard desimal
  assert.match(profilePage, /parseIndonesianSalary\(raw\)/);  // parser gaji
  assert.match(profilePage, /onSalaryError\(key, "Format gaji belum dikenali/);  // galat format gaji
  // Hanya galat format gaji yang dibawa dari prefErrors; galat lain dihitung ulang (simpan tidak terkunci).
  assert.match(profilePage, /\.\.\.validatePreferences\(preferences\), \.\.\.salaryParseErrors/);  // hanya galat format gaji dibawa
  assert.doesNotMatch(profilePage, /\.\.\.validatePreferences\(preferences\), \.\.\.prefErrors/);
  assert.match(profilePage, /Contoh: 5\.000\.000 atau 6,5 jt/);  // contoh format
});

// Saklar ekstensi otomatis dihapus: tidak ada kontrol, tipe, atau teks; yang tersisa penjelasan.
test("saklar ekstensi otomatis dihapus: tidak ada kontrol, tipe, atau teks; yang tersisa penjelasan bahwa ekstensi mengisi otomatis sesudah Setujui", () => {
  assert.doesNotMatch(settingsPage, /settings\.extension_auto_use|updateField\('extension_auto_use'/);  // tanpa pengaturan lama
  assert.doesNotMatch(settingsPage, /<ToggleField[^>]*ekstensi/);  // tanpa saklar
  assert.doesNotMatch(settingsPage, /Pakai ekstensi browser otomatis/);  // tanpa teks lama
  assert.doesNotMatch(settingsPage, /tanpa bertanya lagi/);  // tanpa teks lama kedua
  assert.match(settingsPage, /data-testid="extension-auto-note"/);  // penjelasan tampil
  assert.match(settingsPage, /Setelah kamu menekan Setujui, ekstensi mengisi formulirnya otomatis/);  // penjelasan tahap setujui
  assert.match(settingsPage, /lalu mengirimnya\. Bila situs menampilkan CAPTCHA/);  // penjelasan CAPTCHA
  assert.match(settingsPage, /kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi/);  // penjelasan kirim sekarang
  const api = read("../src/services/automationApi.ts");  // baca source API
  assert.doesNotMatch(api, /extension_auto_use\?:/);  // tipe lama hilang
});

// ---- kontrol yang nilainya tidak dibaca siapa pun ----

// Kolom yang tidak dibaca siapa pun
const UNUSED_FIELDS = ["easy_apply_only", "overwrite_previous_answers", "job_type_filter", "whitelist_words"];

/** Semua berkas kode (bukan tes, dependensi, atau skrip isi data contoh) di bawah satu folder saudara. */
function sourceFiles(dir: string): string[] {  // helper: kumpulkan berkas kode di bawah folder
  if (!existsSync(dir)) return [];  // folder tidak ada: kosong
  const out: string[] = [];  // hasil
  for (const name of readdirSync(dir)) {  // tiap entri
    if (["node_modules", "tests", "test", "dist", ".git"].includes(name)) continue;  // lewati folder dependensi, tes, dan build
    const full = join(dir, name);  // path penuh
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));  // masuk subfolder
    else if (/\.(ts|tsx|js|mjs)$/.test(name) && !/^(seed|reseed|verify)_/.test(name)) out.push(full);  // hanya berkas kode, bukan skrip seed
  }
  return out;
}

test("pengaturan yang tidak dibaca server, worker, maupun ekstensi tidak ditampilkan lagi", () => {  // Pengaturan yang tidak dibaca backend, worker, maupun ekstensi tidak ditampilkan.
  const root = fileURLToPath(new URL("../../", import.meta.url));  // folder induk
  const readers: string[] = [];  // daftar pembaca
  for (const dir of ["backend", "worker/src", "extension"]) {  // tiga repo
    for (const file of sourceFiles(join(root, dir))) {  // tiap berkas
      // Daftar kolom yang boleh ditulis (automation-settings.ts) hanya menyaring badan PUT; itu bukan pembacaan nilainya.
      if (file.endsWith(join("services", "automation-settings.ts"))) continue;  // lewati daftar kolom penyaring
      const text = readFileSync(file, "utf8");  // baca berkas
      for (const field of UNUSED_FIELDS) if (text.includes(field)) readers.push(`${file}: ${field}`);  // catat bila kolom disebut
    }
  }
  assert.deepEqual(readers, [], "bila ada yang membaca kolom ini, tampilkan kembali kontrolnya");  // tidak ada pembaca
  assert.ok(existsSync(join(root, "backend")) && existsSync(join(root, "worker", "src")), "folder backend dan worker harus ada agar pemeriksaan ini berarti");  // repo ada

  assert.doesNotMatch(settingsPage, /easy_apply_only|overwrite_previous_answers|whitelist_words/);  // halaman tidak menampilkan kolom itu
  assert.doesNotMatch(settingsPage, /Easy Apply|Selalu pakai jawaban terbaru/);  // tanpa teks Easy Apply
  assert.doesNotMatch(profilePage, />\s*Tipe pekerjaan\s*</);  // profil tanpa tipe pekerjaan
  assert.doesNotMatch(profilePage, /JOB_TYPE_OPTIONS/);  // tanpa opsi tipe
  // Persetujuan selalu wajib (worker maySubmitApply): tidak ada saklar yang bisa mematikan jeda sebelum kirim.
  assert.doesNotMatch(settingsPage, /updateField\('pause_before_submit'/);  // tidak ada saklar persetujuan
  assert.match(settingsPage, /Selalu minta persetujuan sebelum mengirim/);  // keterangan tetap
});

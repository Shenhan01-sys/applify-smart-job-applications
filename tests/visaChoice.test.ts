// Menguji src/lib/visaChoice.ts (pilihan "Butuh sponsor visa kerja?": Belum dipilih, Tidak, Ya) dan pembaca teks automation-settings.tsx.
// Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk helper + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca file source sebagai teks
import { VISA_OPTIONS, VISA_UNSET, visaSelectValue, visaValueToStore } from "../src/lib/visaChoice.ts";  // opsi pilihan, nilai belum dipilih, dan dua fungsi konversi

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Uji E2E klik 20 November 2026 (temuan 15): "No" bawaan database tampil seperti pilihan "Tidak" dari pengguna.

// Nilai tersimpan kosong, null, atau No huruf besar dibaca sebagai Belum dipilih (No bawaan database bukan pilihan pengguna).
test("nilai tersimpan kosong, null, atau \"No\" huruf besar dibaca sebagai Belum dipilih", () => {
  for (const stored of [null, undefined, "", "   ", "No"]) {  // tiap nilai awal
    assert.equal(visaSelectValue(stored), VISA_UNSET, JSON.stringify(stored));  // hasilnya nilai belum dipilih
  }
});

// Hanya no dan yes huruf kecil yang dianggap pilihan pengguna.
test("hanya no dan yes huruf kecil yang dianggap pilihan pengguna", () => {
  assert.equal(visaSelectValue("no"), "no");  // no tetap no
  assert.equal(visaSelectValue("yes"), "yes");  // yes tetap yes
  // bentuk lain tidak bisa ditampilkan sebagai pilihan, jadi tampil Belum dipilih
  for (const stored of ["Yes", "NO", "YES", " no", "tidak", "ya", 0, false, {}]) {  // bentuk lain tidak dikenali
    assert.equal(visaSelectValue(stored), VISA_UNSET, JSON.stringify(stored));  // tampil Belum dipilih
  }
});

// Daftar pilihan berurutan: Belum dipilih, Tidak, Ya.
test("pilihan di layar: Belum dipilih lebih dulu, lalu Tidak dan Ya, dengan nilai huruf kecil", () => {
  assert.deepEqual(VISA_OPTIONS, [  // isi dan urutan persis
    { value: "", label: "Belum dipilih" },
    { value: "no", label: "Tidak" },
    { value: "yes", label: "Ya" },
  ]);
  // setiap nilai tersimpan yang sah punya pilihan yang cocok, jadi <select> tidak menampilkan nilai di luar daftar
  const values = VISA_OPTIONS.map((o) => o.value);  // ambil semua nilai opsi
  for (const stored of [null, "", "No", "no", "yes", "Yes"]) assert.ok(values.includes(visaSelectValue(stored)));  // tiap nilai tersimpan sah punya opsi yang cocok
});

// Nilai yang ditulis ke database hanya no, yes, atau kosong, tidak pernah No.
test("yang ditulis ke database: no, yes, atau kosong, tidak pernah \"No\"", () => {
  assert.equal(visaValueToStore("no"), "no");  // no -> no
  assert.equal(visaValueToStore("yes"), "yes");  // yes -> yes
  assert.equal(visaValueToStore(""), "");  // kosong -> kosong
  assert.equal(visaValueToStore("No"), "");  // No huruf besar -> kosong
  assert.equal(visaValueToStore("Yes"), "");  // Yes huruf besar -> kosong
  assert.equal(visaValueToStore(undefined), "");  // undefined -> kosong
  for (const option of VISA_OPTIONS) assert.notEqual(visaValueToStore(option.value), "No");  // tidak ada opsi yang menghasilkan No
});

// Tes pembaca teks: Pengaturan Agen memakai fungsi ini dan tidak memaksa no.
test("Pengaturan Agen memakai pilihan ini dan tidak lagi memaksa 'no' saat nilainya kosong", () => {
  const src = read("../src/routes/automation-settings.tsx");  // baca source
  assert.match(src, /import \{ VISA_OPTIONS, visaSelectValue, visaValueToStore \} from "@\/lib\/visaChoice"/);  // impor fungsi benar
  const field = src.slice(src.indexOf('label="Butuh sponsor visa kerja?"'), src.indexOf("Gaji yang diharapkan"));  // ambil potongan kolom visa
  assert.match(field, /value=\{visaSelectValue\(settings\.require_visa\)\}/);  // nilai dari visaSelectValue
  assert.match(field, /options=\{VISA_OPTIONS\}/);  // opsi dari VISA_OPTIONS
  assert.match(field, /updateField\('require_visa', visaValueToStore\(v\)\)/);  // update lewat visaValueToStore
  assert.doesNotMatch(src, /require_visa \|\| 'no'/);  // tidak ada pemaksaan no
  assert.doesNotMatch(src, /require_visa[^\n]*'No'/);  // tidak ada No huruf besar
});

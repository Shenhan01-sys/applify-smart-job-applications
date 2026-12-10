// Menguji src/lib/personalData.ts (mengenali isian formulir yang cukup diisi sekali di Data Pribadi, dan menyusun petunjuknya)
// serta teks applications.tsx, ApprovalReviewModal.tsx, automation-settings.tsx. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // konstanta dan fungsi pembantu yang diuji
  PERSONAL_DATA_LINK_LABEL,
  isPersonalDataLabel,
  listPersonalLabels,
  personalDataHint,
  personalDataLabels,
} from "../src/lib/personalData.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Uji E2E klik 20 November 2026 (temuan 14): Country dan Phone kosong karena Data Pribadi di Pengaturan Agen kosong,
// tanpa petunjuk bahwa keduanya cukup diisi sekali di sana.
// Contoh label isian kosong dari formulir nyata: dua pertama data pribadi, sisanya pertanyaan panjang.
const GAPS = [
  "Country",
  "Phone",
  "I consent to the processing of my personal data for recruitment purposes",
  "Are you legally authorized to work in the country",
  "Which cities are you available to work in",
  "Languages",
];

// Label pendek data pribadi dikenali dalam bahasa Inggris dan Indonesia.
test("isPersonalDataLabel: label pendek dari Data Pribadi dikenali, Inggris dan Indonesia", () => {
  for (const label of ["Country", "Phone", "Phone number", "Mobile", "First Name", "Last name", "City", "Address", "Zip code", "Postal Code", "Negara", "Nomor telepon", "Kota", "Alamat", "Kode pos", "Nama depan"]) {
    assert.equal(isPersonalDataLabel(label), true, label);  // tiap label dikenali
  }
});

// Pertanyaan panjang, email, dan nilai bukan teks bukan data pribadi.
test("isPersonalDataLabel: pertanyaan panjang, email, dan nilai bukan teks bukan data pribadi", () => {
  for (const label of GAPS.slice(2)) assert.equal(isPersonalDataLabel(label), false, label);  // pertanyaan panjang bukan
  assert.equal(isPersonalDataLabel("Email address"), false);  // email bukan
  assert.equal(isPersonalDataLabel("E-mail"), false);  // e-mail bukan
  assert.equal(isPersonalDataLabel("Cover letter"), false);  // cover letter bukan
  assert.equal(isPersonalDataLabel(""), false);  // kosong bukan
  assert.equal(isPersonalDataLabel("   "), false);  // spasi saja bukan
  assert.equal(isPersonalDataLabel(null), false);  // null bukan
  assert.equal(isPersonalDataLabel(42), false);  // angka bukan
});

// Urutan asli dijaga; kembar dan yang bukan teks dibuang.
test("personalDataLabels: urutan asli dijaga, kembar dan yang bukan teks dibuang", () => {
  assert.deepEqual(personalDataLabels(GAPS), ["Country", "Phone"]);  // hanya dua label pertama
  assert.deepEqual(personalDataLabels(["  Phone ", "Phone", 3, null, "City"]), ["Phone", "City"]);  // spasi dirapikan, duplikat dan non-teks dibuang
  assert.deepEqual(personalDataLabels([]), []);  // daftar kosong
  assert.deepEqual(personalDataLabels(null), []);  // null
  assert.deepEqual(personalDataLabels(undefined), []);  // undefined
});

// Pembuat kalimat daftar: satu, dua, tiga, dan lebih dari tiga label.
test("listPersonalLabels: satu, dua, tiga, dan lebih dari tiga label", () => {
  assert.equal(listPersonalLabels(["Phone"]), "Phone");  // satu
  assert.equal(listPersonalLabels(["Country", "Phone"]), "Country dan Phone");  // dua dipisah dan
  assert.equal(listPersonalLabels(["Country", "Phone", "City"]), "Country, Phone dan City");  // tiga dengan koma
  assert.equal(listPersonalLabels(["Country", "Phone", "City", "Address", "Zip"]), "Country, Phone, City, dan 2 lainnya");  // lebih dari tiga diringkas
});

// Petunjuk menyebut isian kosong dan tempat mengisinya; kosong bila tidak ada isian pribadi.
test("personalDataHint: menyebut isian yang kosong dan tempat mengisinya, kosong bila tidak ada isian pribadi", () => {
  const hint = personalDataHint(GAPS);  // buat petunjuk
  assert.match(hint, /^Country dan Phone diisi dari Data Pribadi di Pengaturan Agen\./);  // awal kalimat menyebut dua label
  assert.match(hint, /Isi sekali di sana/);  // menyuruh mengisi sekali
  assert.doesNotMatch(hint, /—/);  // tanpa tanda pisah panjang
  assert.equal(personalDataHint(GAPS.slice(2)), "");  // tanpa isian pribadi -> kosong
  assert.equal(personalDataHint([]), "");  // daftar kosong -> kosong
  assert.equal(personalDataHint(null), "");  // null -> kosong
});

// Tes pembaca teks: detail Lamaran Saya menampilkan petunjuk dan tautan ke Pengaturan Agen.
test("detail Lamaran Saya menampilkan petunjuk dan tautan ke Pengaturan Agen di bawah daftar isian kosong", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  assert.match(src, /import \{ PERSONAL_DATA_LINK_LABEL, personalDataHint \} from "@\/lib\/personalData"/);  // impor yang benar
  const block = src.slice(src.indexOf("detail-form-gaps-heading"), src.indexOf("approvalUi.state === \"unknown\""));  // ambil blok daftar isian kosong
  assert.match(block, /personalDataHint\(selectedGaps\.remaining\)/);  // memakai personalDataHint
  assert.match(block, /to="\/automation-settings"[^>]*>\{PERSONAL_DATA_LINK_LABEL\}/);  // tautan ke pengaturan agen
  // daftar isian tetap membungkus label panjang, tanpa truncate atau line-clamp
  const list = block.slice(block.indexOf("<ol"), block.indexOf("</ol>"));  // potong bagian daftar
  assert.match(list, /break-words/);  // teks panjang dibungkus
  assert.doesNotMatch(list, /truncate|line-clamp|text-ellipsis|overflow-hidden/);  // tidak dipotong
  assert.equal(PERSONAL_DATA_LINK_LABEL, "Isi Data Pribadi");  // label tautan
});

// Tes pembaca teks: gerbang persetujuan menampilkan petunjuk dan label panjang membungkus.
test("Gerbang Persetujuan menampilkan petunjuk untuk jawaban kosong dari Data Pribadi, dan label pertanyaan membungkus", () => {
  const src = read("../src/components/ApprovalReviewModal.tsx");  // baca source modal
  assert.match(src, /personalDataHint\(answers\.filter\(\(a\) => a\.answer\.trim\(\) === ''\)\.map\(\(a\) => a\.question\)\)/);  // petunjuk dari jawaban kosong
  assert.match(src, /data-testid="approval-personal-data-hint"/);  // ada penanda tes
  assert.match(src, /to="\/automation-settings"/);  // tautan ke pengaturan agen
  assert.match(src, /onClick=\{onClose\}/);  // tombol menutup modal
  // hanya tampil bila ada petunjuk
  assert.match(src, /\{personalHint && \(/);  // hanya tampil bila ada petunjuk
  // label pertanyaan panjang membungkus, tidak dipotong
  assert.match(src, /min-w-0 break-words text-sm font-medium">\{answer\.question\}/);  // label panjang membungkus
});

// Pengaturan Agen membuka tab Data Pribadi lebih dulu, jadi tautan tak perlu parameter tab.
test("Pengaturan Agen membuka tab Data Pribadi lebih dulu, jadi tautan petunjuk tidak perlu parameter tab", () => {
  const src = read("../src/routes/automation-settings.tsx");  // baca source
  assert.match(src, /useState\('personal'\)/);  // tab awal personal
  assert.match(src, /\{ id: 'personal', label: 'Data Pribadi'/);  // tab Data Pribadi terdaftar
});

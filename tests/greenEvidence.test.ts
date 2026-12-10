// Menguji src/lib/greenEvidence.ts (bukti pekerjaan hijau di judul atau deskripsi; nama perusahaan tidak dihitung) dan kesamaan daftar istilah
// dengan versi worker. Jenis: unit + pembaca teks lintas repo. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit + assertSame antar dua file konfigurasi.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { STRONG_GREEN_TERMS, WEAK_GREEN_TERMS, hasGreenEvidence } from "../src/lib/greenEvidence.ts";  // daftar istilah kuat, lemah, dan fungsi penentu

// Uji klik produksi 21 November 2026, temuan 26: Karier Hijau memuat Tokopedia, McKinsey, dan PwC.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Baris contoh yang dulu terlanjur ditandai hijau di produksi (judul, perusahaan, deskripsi).
// Baris yang ditandai is_green di produksi sebelum aturan bukti ada (judul dan perusahaan dari temuan 26).
const ROWS = [  // daftar baris contoh
  { title: "Frontend Engineer", company: "Tokopedia", description: "React, Redux, Webpack, Jest." },  // perusahaan e-commerce, tanpa bukti
  { title: "AI/ML Engineer", company: "Bukalapak", description: "Melatih model pencarian." },
  { title: "Management Consultant", company: "McKinsey & Company", description: "Strategi untuk klien korporat." },  // konsultan, tanpa bukti
  { title: "Investment Analyst", company: "X", description: "Analisis portofolio." },
  { title: "Project Manager", company: "Y", description: "Mengelola proyek lintas tim." },
  { title: "Tax Consultant", company: "PwC Indonesia", description: "Pajak dan kepatuhan." },
  { title: "Sustainability Analyst", company: "Xurya Daya Indonesia", description: "Analisis emisi karbon." },  // ada bukti emisi karbon
  { title: "Renewable Energy Engineer", company: "PLN Icon Plus", description: "Instalasi energi terbarukan." },  // ada bukti energi terbarukan
];

// Hanya peran dengan bukti lingkungan di judul atau deskripsi yang lolos penyaring.
test("temuan 26: hanya peran dengan bukti lingkungan di judul atau deskripsi yang lolos penyaring tampilan", () => {
  const shown = ROWS.filter((r) => hasGreenEvidence(r.title, r.description)).map((r) => r.company);  // saring dan ambil nama perusahaan
  assert.deepEqual(shown, ["Xurya Daya Indonesia", "PLN Icon Plus"]);  // hanya dua yang lolos
});

// Nama perusahaan tidak dihitung sebagai bukti.
test("temuan 26: nama perusahaan tidak dihitung sebagai bukti", () => {
  assert.equal(hasGreenEvidence("Software Engineer", "Mengembangkan layanan."), false);  // judul dan deskripsi biasa -> false
  assert.equal(hasGreenEvidence(undefined, undefined), false);  // tanpa data -> false
  assert.equal(hasGreenEvidence(null, 5), false);  // tipe salah -> false
});

// Daftar istilah frontend harus sama persis dengan versi worker (dua salinan paritas).
test("temuan 26: daftar istilah di frontend sama persis dengan daftar di worker", () => {
  const worker = read("../../worker/src/lib/greenEvidence.ts");  // baca source worker
  const termsOf = (src: string, name: string): string[] => {  // helper ambil daftar string dari source
    const m = src.match(new RegExp(`export const ${name}: readonly string\\[\\] = \\[([\\s\\S]*?)\\];`));  // regex menangkap isi array istilah
    assert.ok(m, `${name} tidak ditemukan`);  // array harus ditemukan
    return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);  // ambil tiap string
  };
  assert.deepEqual(termsOf(worker, "STRONG_GREEN_TERMS"), [...STRONG_GREEN_TERMS]);  // istilah kuat sama
  assert.deepEqual(termsOf(worker, "WEAK_GREEN_TERMS"), [...WEAK_GREEN_TERMS]);  // istilah lemah sama
  assert.ok(STRONG_GREEN_TERMS.length > 40);  // daftar kuat lebih dari 40
});

// Daftar Karier Hijau disaring dengan hasGreenEvidence, bukan hanya kolom is_green.
test("temuan 26: daftar Karier Hijau disaring dengan hasGreenEvidence, bukan hanya kolom is_green", () => {
  const svc = read("../src/services/greenCareerService.ts");  // baca source layanan
  assert.match(svc, /import \{ hasGreenEvidence \} from "@\/lib\/greenEvidence";/);  // impor fungsi
  assert.match(svc, /\.filter\(\(j\) => hasGreenEvidence\(j\.title, j\.description\)\)/);  // filter memakai fungsi
  assert.match(svc, /\.eq\("is_green", true\)/);  // kueri tetap menyaring is_green true
});

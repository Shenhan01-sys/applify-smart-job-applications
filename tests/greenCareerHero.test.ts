// Tes pembaca-source untuk src/routes/green-career.tsx (komponen NeuralEcoHeader, hero halaman Karier Hijau).
// Jalankan: node --test pada file tes ini. Hero dipadatkan tetapi keterangan kejujuran (batas penandaan AI, dasar penilaian) tidak boleh hilang. Padanan Laravel: assertSee pada Blade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// REQ-049 (3 Des 2026): hero Karier Hijau dipadatkan tanpa membuang keterangan kejujuran.
// Tes: hero ringkas tetapi tetap menyebut batas penandaan AI dan dasar penilaian asesmen.
test("REQ-049: hero Karier Hijau ringkas tetapi tetap menyebut batas penandaan AI dan dasar penilaian asesmen", () => {
  const src = read("../src/routes/green-career.tsx"); // source halaman Karier Hijau
  const hero = src.slice(src.indexOf("function NeuralEcoHeader"), src.indexOf("function NeuralEcoHeader") + 2500); // ambil 2500 karakter pertama dari komponen hero saja
  assert.match(hero, /perkiraan AI dari nama perusahaan dan peran, bukan sertifikasi/); // wajib: keterangan bahwa label hijau hanya perkiraan AI
  assert.match(hero, /AI menilai isi jawabanmu, bukan latar belakang pribadi/); // wajib: AI menilai isi jawaban, bukan latar belakang
  assert.match(hero, /opsional dan gratis/); // wajib: asesmen opsional dan gratis
  // Tidak ada label huruf kapital berjarak di atas judul, dan judul satu warna.
  assert.doesNotMatch(hero, /uppercase tracking-widest/); // dilarang: label huruf kapital berjarak di atas judul
  assert.match(hero, /<h1 className="[^"]*">Lowongan karier hijau<\/h1>/); // wajib: judul h1 satu warna
});

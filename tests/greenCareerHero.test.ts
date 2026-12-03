import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// REQ-049 (3 Des 2026): hero Karier Hijau dipadatkan tanpa membuang keterangan kejujuran.
test("REQ-049: hero Karier Hijau ringkas tetapi tetap menyebut batas penandaan AI dan dasar penilaian asesmen", () => {
  const src = read("../src/routes/green-career.tsx");
  const hero = src.slice(src.indexOf("function NeuralEcoHeader"), src.indexOf("function NeuralEcoHeader") + 2500);
  assert.match(hero, /perkiraan AI dari nama perusahaan dan peran, bukan sertifikasi/);
  assert.match(hero, /AI menilai isi jawabanmu, bukan latar belakang pribadi/);
  assert.match(hero, /opsional dan gratis/);
  // Tidak ada label huruf kapital berjarak di atas judul, dan judul satu warna.
  assert.doesNotMatch(hero, /uppercase tracking-widest/);
  assert.match(hero, /<h1 className="[^"]*">Lowongan karier hijau<\/h1>/);
});

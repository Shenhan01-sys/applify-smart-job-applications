// Tes unit + pembaca-source untuk src/lib/boardLayout.ts (kelas CSS papan Kanban) dan src/routes/applications.tsx.
// Jalankan: node --test pada file tes ini. Aturan: kolom papan dibatasi tinggi layar dan hanya daftar kartunya yang digulir, supaya kepala kolom selalu terlihat.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes ke-3
import { BOARD_COLUMN_CLASS, BOARD_COLUMN_MAX_HEIGHT, BOARD_LIST_CLASS } from "../src/lib/boardLayout.ts"; // tiga konstanta kelas CSS kolom dan daftar

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// REQ-049 (3 Des 2026): kolom papan dibatasi tinggi layar dan daftar kartunya digulir sendiri.
// Tes: kolom papan punya tinggi maksimum mengikuti layar, bukan tinggi isinya.
test("REQ-049: kolom papan punya tinggi maksimum mengikuti layar, bukan tinggi isinya", () => {
  assert.match(BOARD_COLUMN_MAX_HEIGHT, /^max-h-\[max\(\d+rem,calc\(100dvh-\d+rem\)\)\]$/); // bentuk kelas tinggi maksimum Tailwind
  assert.ok(BOARD_COLUMN_CLASS.includes(BOARD_COLUMN_MAX_HEIGHT)); // kelas kolom memuat tinggi itu
  assert.match(BOARD_COLUMN_CLASS, /\bflex-col\b/); // kolom memakai flex-col
  // Tidak ada tinggi minimum besar yang membuat kolom kosong tetap memanjang (dulu min-h-[400px]).
  assert.doesNotMatch(BOARD_COLUMN_CLASS, /min-h-\[400px\]/); // dilarang: tinggi minimum lama 400px
});

// Tes: hanya daftar kartu yang bisa digulir; ia boleh menyusut (min-h-0) dan mengisi sisa kolom.
test("REQ-049: hanya daftar kartu yang bisa digulir; ia boleh menyusut (min-h-0) dan mengisi sisa kolom", () => {
  for (const cls of ["overflow-y-auto", "min-h-0", "flex-1"]) assert.ok(BOARD_LIST_CLASS.split(" ").includes(cls), cls); // tiga kelas wajib ada pada daftar
  assert.doesNotMatch(BOARD_COLUMN_CLASS, /overflow-y-auto/, "kolomnya sendiri tidak digulir, jadi kepala kolom tetap terlihat"); // kolom sendiri tidak digulir
});

// Tes: halaman Lamaran memakai kelas ini, dan kepala kolom tidak ikut menyusut.
test("REQ-049: halaman Lamaran memakai kelas ini, dan kepala kolom tidak ikut menyusut", () => {
  const src = read("../src/routes/applications.tsx"); // source halaman lamaran
  const column = src.slice(src.indexOf("function DroppableColumn"), src.indexOf("function AppListRow")); // potongan komponen kolom saja
  assert.match(column, /className=\{`\$\{BOARD_COLUMN_CLASS\}/); // wajib: kolom memakai kelas kolom
  assert.match(column, /className=\{BOARD_LIST_CLASS\}>\s*\{children\}/); // wajib: daftar memakai kelas daftar
  assert.match(column, /flex shrink-0 items-center justify-between/); // wajib: kepala kolom tidak menyusut
  // Kolom dalam satu baris grid sama tinggi (tidak ada items-start), supaya area lepas kartu tidak mengecil.
  assert.match(src, /<div className="hidden md:grid grid-cols-3 xl:grid-cols-6 gap-3">/); // wajib: grid kolom sama tinggi
});

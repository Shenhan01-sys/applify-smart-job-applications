import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOARD_COLUMN_CLASS, BOARD_COLUMN_MAX_HEIGHT, BOARD_LIST_CLASS } from "../src/lib/boardLayout.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// REQ-049 (3 Des 2026): kolom papan dibatasi tinggi layar dan daftar kartunya digulir sendiri.
test("REQ-049: kolom papan punya tinggi maksimum mengikuti layar, bukan tinggi isinya", () => {
  assert.match(BOARD_COLUMN_MAX_HEIGHT, /^max-h-\[max\(\d+rem,calc\(100dvh-\d+rem\)\)\]$/);
  assert.ok(BOARD_COLUMN_CLASS.includes(BOARD_COLUMN_MAX_HEIGHT));
  assert.match(BOARD_COLUMN_CLASS, /\bflex-col\b/);
  // Tidak ada tinggi minimum besar yang membuat kolom kosong tetap memanjang (dulu min-h-[400px]).
  assert.doesNotMatch(BOARD_COLUMN_CLASS, /min-h-\[400px\]/);
});

test("REQ-049: hanya daftar kartu yang bisa digulir; ia boleh menyusut (min-h-0) dan mengisi sisa kolom", () => {
  for (const cls of ["overflow-y-auto", "min-h-0", "flex-1"]) assert.ok(BOARD_LIST_CLASS.split(" ").includes(cls), cls);
  assert.doesNotMatch(BOARD_COLUMN_CLASS, /overflow-y-auto/, "kolomnya sendiri tidak digulir, jadi kepala kolom tetap terlihat");
});

test("REQ-049: halaman Lamaran memakai kelas ini, dan kepala kolom tidak ikut menyusut", () => {
  const src = read("../src/routes/applications.tsx");
  const column = src.slice(src.indexOf("function DroppableColumn"), src.indexOf("function AppListRow"));
  assert.match(column, /className=\{`\$\{BOARD_COLUMN_CLASS\}/);
  assert.match(column, /className=\{BOARD_LIST_CLASS\}>\s*\{children\}/);
  assert.match(column, /flex shrink-0 items-center justify-between/);
  // Kolom dalam satu baris grid sama tinggi (tidak ada items-start), supaya area lepas kartu tidak mengecil.
  assert.match(src, /<div className="hidden md:grid grid-cols-3 xl:grid-cols-6 gap-3">/);
});

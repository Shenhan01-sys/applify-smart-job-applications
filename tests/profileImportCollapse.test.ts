import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// REQ-049 (3 Des 2026): di Profil, kartu impor PDF LinkedIn (opsi kedua di bawah kartu CV) dilipat.
test("REQ-049: kartu impor sekunder dilipat, tetapi terbuka sendiri saat membaca, galat, atau dialog tampil", () => {
  const card = read("../src/components/profile/LinkedInImportCard.tsx");
  assert.match(card, /const showBody = !secondary \|\| expanded \|\| reading \|\| !!error \|\| phase !== "idle";/);
  assert.match(card, /aria-expanded=\{showBody\}/);
  // REQ-053: aria-controls hanya menunjuk badan kartu saat badan itu ada di halaman.
  assert.match(card, /aria-controls=\{showBody \? "li-import-body" : undefined\}/);
  // Persetujuan AI dan input berkas hanya ada di dalam badan kartu; pesan galat dan alasan terkunci di luar lipatan.
  const body = card.slice(card.indexOf('<div id="li-import-body">'), card.indexOf("{reading && ("));
  assert.match(body, /id="li-import-ai-consent"/);
  assert.match(body, /id="li-import-file"/);
  const after = card.slice(card.indexOf("{reading && ("));
  assert.match(after, /id="li-import-error"/);
  assert.match(after, /\{disabledReason\}/);
});

test("REQ-049: kartu impor utama (bukan opsi kedua) tetap terbuka penuh", () => {
  const card = read("../src/components/profile/LinkedInImportCard.tsx");
  assert.match(card, /const showBody = !secondary/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { modelMatchScore } from "../supabase/functions/_shared/match-score-policy.ts";

test("BL-006: skor model kosong tetap tidak diketahui, angka valid dibatasi", () => {
  for (const value of [null, undefined, "", "90", NaN, Infinity]) assert.equal(modelMatchScore(value), null);
  assert.equal(modelMatchScore(83.6), 84);
  assert.equal(modelMatchScore(-1), 0);
  assert.equal(modelMatchScore(101), 100);
});

test("BL-006: skor lowongan global tidak dipakai sebagai fallback analisis atau urutan Karier Hijau", () => {
  const edge = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");
  const green = readFileSync(new URL("../src/services/greenCareerService.ts", import.meta.url), "utf8");
  assert.doesNotMatch(edge, /job\.match_score/);
  assert.match(edge, /matchScore:\s*null/);
  assert.match(edge, /matchScore:\s*modelMatchScore\(parsed\.matchScore\)/);
  assert.doesNotMatch(green, /\.order\(["']match_score["']/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fixture from "./fixtures/dealls-detail-state-bl005.json" with { type: "json" };
import { computeJobCardMatch, computeMatch, matchCaption, NO_JOB_SKILLS_TEXT } from "../src/lib/matchScore.ts";

const [dexa, bitHealth] = fixture.jobs;
const skills = ["PHP", "JavaScript", "MySQL", "Java", "SQL", "PostgreSQL"];

test("BL-005: Dexa dengan tag ringkasan dan BitHealth tanpa syarat menunggu detail", () => {
  for (const { summary } of [dexa, bitHealth]) {
    for (const profile of [skills, [], null]) {
      const result = computeJobCardMatch({ ...summary, detail_state: "pending" }, profile)!;
      assert.deepEqual(result, { status: "pending-detail", score: null, matched: [], missing: [], total: 0 });
      assert.equal(matchCaption(result), "Skor menunggu detail");
    }
  }
});

test("BL-005: deskripsi panjang dengan syarat kosong atau tag saja tetap menunggu detail", () => {
  for (const entry of [dexa, bitHealth]) {
    const result = computeJobCardMatch({
      ...entry.summary,
      description: entry.detail.description,
      detail_state: "pending",
    }, skills);
    assert.equal(result?.status, "pending-detail");
  }
});

test("BL-005: setelah enrich, Dexa 80% dan BitHealth 29% dengan perhitungan lama", () => {
  for (const [entry, expected] of [[dexa, 80], [bitHealth, 29]] as const) {
    const job = { ...entry.summary, ...entry.detail, detail_state: "complete" as const };
    const score = computeJobCardMatch(job, skills);
    assert.deepEqual(score, computeMatch(job, skills));
    assert.equal(score?.score, expected);
    assert.deepEqual(computeJobCardMatch({ ...job, detail_state: "pending" }, skills), score, "baris lengkap sudah layak diberi skor meski penanda tertinggal");
  }
});

test("BL-005: tanpa kolom, null, unavailable, dan complete pada ringkasan tetap berperilaku seperti sebelumnya", () => {
  for (const detail_state of [undefined, null, "unavailable", "complete"] as const) {
    for (const { summary } of [dexa, bitHealth]) {
      const job = detail_state === undefined ? summary : { ...summary, detail_state };
      assert.deepEqual(computeJobCardMatch(job, skills), computeMatch(summary, skills));
      assert.deepEqual(computeJobCardMatch(job, []), computeMatch(summary, []));
      assert.equal(computeJobCardMatch(job, null), null);
    }
  }
  assert.equal(computeJobCardMatch(dexa.summary, skills)?.score, 0);
  assert.equal(matchCaption(computeJobCardMatch(bitHealth.summary, skills)!), NO_JOB_SKILLS_TEXT);
});

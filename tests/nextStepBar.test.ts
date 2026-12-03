import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildChecklist, type ChecklistFacts } from "../src/lib/onboardingChecklist.ts";
import { nextStepBarState } from "../src/lib/nextStepBar.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

const facts = (over: Partial<ChecklistFacts> = {}): ChecklistFacts => ({
  profileComplete: true,
  hasResume: true,
  drafts: 0,
  approved: 0,
  sent: 0,
  ...over,
});

// REQ-051 Fase 1 (3 Des 2026): bilah Langkah berikutnya memakai checklist Beranda.
test("REQ-051: menyebut langkah pertama yang belum selesai, dengan nomor dan tombol ke halamannya", () => {
  const s = nextStepBarState(buildChecklist(facts({ hasResume: false })), "/jobs", null);
  assert.equal(s?.step.id, "cv");
  assert.equal(s?.number, 2);
  assert.equal(s?.total, 5);
  assert.equal(s?.step.to, "/profile");
  assert.equal(s?.showButton, true);
});

test("REQ-051: di halaman tujuan langkah itu cukup teksnya, tanpa tombol", () => {
  const s = nextStepBarState(buildChecklist(facts()), "/jobs", null);
  assert.equal(s?.step.id, "draft");
  assert.equal(s?.showButton, false);
});

test("REQ-051: tidak tampil di Beranda, saat checklist selesai, saat data belum diketahui, atau saat disembunyikan", () => {
  assert.equal(nextStepBarState(buildChecklist(facts()), "/dashboard", null), null);
  assert.equal(nextStepBarState(buildChecklist(facts({ drafts: 3, approved: 1, sent: 1 })), "/jobs", null), null);
  assert.equal(nextStepBarState(null, "/jobs", null), null);
  // Profil belum diketahui (null) tidak dipilih sebagai langkah berikutnya; langkah berikut yang pasti belum dipilih.
  assert.equal(nextStepBarState(buildChecklist(facts({ profileComplete: null })), "/settings", null)?.step.id, "draft");
  assert.equal(nextStepBarState(buildChecklist(facts()), "/settings", "draft"), null);
  // Menyembunyikan satu langkah tidak menyembunyikan langkah sesudahnya.
  assert.equal(nextStepBarState(buildChecklist(facts({ drafts: 1 })), "/settings", "draft")?.step.id, "approve");
});

test("REQ-051: AppShell memasang bilah sebelum isi halaman, dan pemuatnya hanya membaca", () => {
  const shell = read("../src/components/app/AppShell.tsx");
  assert.match(shell, /<NextStepBar path=\{path\} \/>\s*\{children \?\? <Outlet \/>\}/);
  const svc = read("../src/services/checklistService.ts");
  assert.doesNotMatch(svc, /\.(insert|update|upsert|delete)\(/);
  assert.match(svc, /\.eq\("user_id", userId\)/);
});

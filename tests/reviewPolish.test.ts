import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Butir "sebaiknya" dari review sesi utama REQ-053 (3 Des 2026).
test("REQ-053: target sentuh bilah Langkah berikutnya dan Lihat detail minimal 44 px", () => {
  const bar = read("../src/components/app/NextStepBar.tsx");
  assert.doesNotMatch(bar, /min-h-9|h-9 w-9/);
  assert.match(bar, /inline-flex min-h-11 items-center gap-1\.5 rounded-lg bg-\[#0A5BE0\]/);
  assert.match(bar, /grid h-11 w-11 place-items-center/);
  const apps = read("../src/routes/applications.tsx");
  const card = apps.slice(apps.indexOf("function DraggableKanbanCard"), apps.indexOf("function DroppableColumn"));
  assert.match(card, /mt-2 inline-flex min-h-11 w-full/);
});

test("REQ-053: fokus tidak jatuh ke body sesudah sunting, hapus, atau simpan data pribadi", () => {
  const saved = read("../src/components/SavedAnswers.tsx");
  assert.match(saved, /setEditingId\(null\);\s*focusAfter\(row\.id\);/);
  assert.match(saved, /focusAfter\(neighbour\?\.id \?\? null\);/);
  assert.match(saved, /id=\{`\$\{uid\}-toggle-\$\{row\.id\}`\}/);
  assert.match(saved, /id=\{`\$\{uid\}-count`\} tabIndex=\{-1\}/);
  const modal = read("../src/components/ApprovalReviewModal.tsx");
  assert.match(modal, /if \(saved\) savedRef\.current\?\.focus\(\)/);
  assert.match(modal, /<p ref=\{savedRef\} tabIndex=\{-1\} data-testid="approval-personal-data-saved"/);
});

test("REQ-053: kerapian kecil", () => {
  assert.doesNotMatch(read("../src/routes/automation-settings.tsx"), /setShowSaved\(true\); setSavedOnce\(true\);/);
  assert.doesNotMatch(read("../src/components/SavedAnswers.tsx"), /eslint-disable/);
  assert.doesNotMatch(read("../src/components/ApprovalReviewModal.tsx"), /\n\n\n/);
});

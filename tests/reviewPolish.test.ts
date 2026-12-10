// Tes pembaca-source untuk NextStepBar, applications, SavedAnswers, ApprovalReviewModal, dan automation-settings: target sentuh 44 piksel, fokus tidak jatuh ke body, dan kerapian kecil.
// Jalankan: node --test pada file tes ini. Padanan Laravel: arch test pada komponen Blade dan pemeriksaan aksesibilitas sederhana.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Butir "sebaiknya" dari review sesi utama REQ-053 (3 Des 2026).
// Tes: target sentuh bilah Langkah berikutnya dan tombol Lihat detail minimal 44 piksel.
test("REQ-053: target sentuh bilah Langkah berikutnya dan Lihat detail minimal 44 px", () => {
  const bar = read("../src/components/app/NextStepBar.tsx"); // source bilah langkah berikutnya
  assert.doesNotMatch(bar, /min-h-9|h-9 w-9/); // dilarang: tinggi h-9 (36 piksel)
  assert.match(bar, /inline-flex min-h-11 items-center gap-1\.5 rounded-lg bg-\[#0A5BE0\]/); // wajib: tautan setinggi min-h-11
  assert.match(bar, /grid h-11 w-11 place-items-center/);
  const apps = read("../src/routes/applications.tsx"); // source halaman lamaran
  const card = apps.slice(apps.indexOf("function DraggableKanbanCard"), apps.indexOf("function DroppableColumn")); // potongan kartu Kanban
  assert.match(card, /mt-2 inline-flex min-h-11 w-full/); // wajib: tombol Lihat detail setinggi min-h-11
});

// Tes: fokus tidak jatuh ke body sesudah sunting, hapus, atau simpan data pribadi.
test("REQ-053: fokus tidak jatuh ke body sesudah sunting, hapus, atau simpan data pribadi", () => {
  const saved = read("../src/components/SavedAnswers.tsx"); // source komponen jawaban tersimpan
  assert.match(saved, /setEditingId\(null\);\s*focusAfter\(row\.id\);/); // wajib: fokus dipindahkan sesudah sunting
  assert.match(saved, /focusAfter\(neighbour\?\.id \?\? null\);/); // wajib: fokus ke tetangga sesudah hapus
  assert.match(saved, /id=\{`\$\{uid\}-toggle-\$\{row\.id\}`\}/);
  assert.match(saved, /id=\{`\$\{uid\}-count`\} tabIndex=\{-1\}/); // wajib: kontainer hitungan bisa difokuskan
  const modal = read("../src/components/ApprovalReviewModal.tsx"); // source modal tinjau persetujuan
  assert.match(modal, /if \(saved\) savedRef\.current\?\.focus\(\)/); // wajib: fokus ke pesan tersimpan
  assert.match(modal, /<p ref=\{savedRef\} tabIndex=\{-1\} data-testid="approval-personal-data-saved"/); // wajib: pesan tersimpan bisa difokuskan
});

// Tes: kerapian kecil.
test("REQ-053: kerapian kecil", () => {
  assert.doesNotMatch(read("../src/routes/automation-settings.tsx"), /setShowSaved\(true\); setSavedOnce\(true\);/); // dilarang: dua pernyataan state sebaris
  assert.doesNotMatch(read("../src/components/SavedAnswers.tsx"), /eslint-disable/); // dilarang: direktif lint di komponen
  assert.doesNotMatch(read("../src/components/ApprovalReviewModal.tsx"), /\n\n\n/); // dilarang: tiga baris kosong berturut
});

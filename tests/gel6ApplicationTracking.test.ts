// Tes unit + pembaca-source untuk src/lib/applicationFilters.ts dan kartu Kanban di src/routes/applications.tsx.
// Jalankan: node --test pada file tes ini. Tujuan: preset hasil akhir (Wawancara, Tawaran, Ditolak), filter pencarian dan status lamaran, serta kartu Kanban ramah sentuh.
// Padanan Laravel: unit test scope filter koleksi dan arch test pada komponen Blade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyOutcomePreset, extractOutcomeTag, filterApplications, OUTCOME_PRESETS } from "../src/lib/applicationFilters.ts"; // preset hasil, pembaca tag hasil, dan penyaring lamaran

// Tes unit: preset hasil dan filter pencarian atau status lamaran.
test("UX-P7-04 & UX-P7-06: preset hasil akhir (Wawancara/Tawaran/Ditolak) dan filter pencarian/status lamaran", () => {
  assert.deepEqual([...OUTCOME_PRESETS], ["Wawancara", "Tawaran", "Ditolak"]); // tiga preset hasil akhir
  assert.equal(applyOutcomePreset("", "Wawancara"), "Wawancara");
  assert.equal(applyOutcomePreset("Jadwal Senin 10.00", "Wawancara"), "Wawancara: Jadwal Senin 10.00"); // preset ditambahkan ke catatan kosong
  assert.equal(applyOutcomePreset("Wawancara: Jadwal Senin 10.00", "Tawaran"), "Tawaran: Jadwal Senin 10.00");
  assert.equal(extractOutcomeTag("Tawaran: Gaji cocok"), "Tawaran"); // tag hasil dibaca dari awal catatan
  assert.equal(extractOutcomeTag("Menunggu kabar"), null);

  const sample = [ // tiga lamaran contoh
    { id: "1", status: "draft", company_response: null, jobs: { title: "Backend Engineer", company: "PT Satu" } },
    { id: "2", status: "responded", company_response: "Wawancara: HRD Selasa", jobs: { title: "Frontend Dev", company: "PT Dua" } },
    { id: "3", status: "closed", company_response: "Ditolak", jobs: { title: "QA Engineer", company: "PT Tiga" } },
  ];
  assert.equal(filterApplications(sample, { status: "all" }).length, 3); // filter semua: 3 lamaran
  assert.equal(filterApplications(sample, { status: "active" }).length, 2);
  assert.equal(filterApplications(sample, { status: "responded" }).length, 1); // filter 'responded': 1
  assert.equal(filterApplications(sample, { query: "wawancara" }).length, 1); // pencarian 'wawancara' cocok dengan 1 catatan
  assert.equal(filterApplications(sample, { query: "PT Tiga" }).length, 1);
});

// REQ-053 (3 Des 2026): touch-none diganti touch-manipulation supaya kolom yang digulir sendiri tetap bisa digulir
// dengan jari di atas kartu; seretan sentuh tetap butuh tahan 250 ms (BOARD_TOUCH_CONSTRAINT).
// Tes pembaca-source: kartu Kanban memakai touch-manipulation dan tidak membungkus tombol Lihat detail di dalam role=button.
test("FE-15 & FE-16: kartu Kanban memasang touch-manipulation dan tidak membungkus tombol Lihat detail di dalam role=button", () => {
  const src = readFileSync(new URL("../src/routes/applications.tsx", import.meta.url), "utf8"); // source halaman lamaran
  const card = src.slice(src.indexOf("function DraggableKanbanCard"), src.indexOf("function DroppableColumn")); // ambil potongan fungsi kartu saja
  assert.match(card, /touch-manipulation/); // wajib: touch-manipulation
  assert.doesNotMatch(card, /className="[^"]*touch-none/);
  const btnIdx = card.indexOf("<button"); // posisi tombol di dalam kartu
  const listenersIdx = card.indexOf("{...listeners}");
  assert.ok(listenersIdx > 0 && btnIdx > listenersIdx); // tombol harus muncul sesudah pendengar seret
  const dragOpenTagEnd = card.indexOf(">", listenersIdx);
  const beforeBtn = card.slice(dragOpenTagEnd, btnIdx);
  assert.match(beforeBtn, /<\/div>\s*$/); // tag penutup elemen seret harus sebelum tombol
});

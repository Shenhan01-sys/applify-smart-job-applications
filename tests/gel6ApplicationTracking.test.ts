// Tes unit + pembaca-source untuk src/lib/applicationFilters.ts dan kartu Kanban di src/routes/applications.tsx.
// Jenis tes: unit test fungsi penyaring/preset lamaran (tanpa jaringan/DB) + tes pembaca teks source pada komponen Kanban.
// Jalankan: `node --test tests/gel6ApplicationTracking.test.ts`. Tujuan: preset hasil akhir (Wawancara, Tawaran, Ditolak), filter pencarian dan status lamaran, serta kartu Kanban ramah sentuh.
// Perbandingan Laravel (Applify tidak memakai PHP): setara unit test PHPUnit/Pest untuk scope filter koleksi Eloquent dan tes pengecekan struktur komponen Blade.
import { test } from "node:test"; // runner tes bawaan Node.js (mirip Pest/PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // modul asersi ketat tanpa koersi tipe (setara assertSame/assertEquals di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import { readFileSync } from "node:fs"; // membaca file komponen TSX sebagai string untuk verifikasi aturan aksesibilitas dan gestur sentuh
import { applyOutcomePreset, extractOutcomeTag, filterApplications, OUTCOME_PRESETS } from "../src/lib/applicationFilters.ts"; // preset hasil, pembaca tag hasil, dan penyaring lamaran

// Menjamin: preset hasil akhir (Wawancara, Tawaran, Ditolak) dapat ditambahkan atau diganti rapi pada catatan lamaran, tag hasil terbaca akurat, dan filter status serta pencarian teks menyaring daftar lamaran dengan benar.
// Kenapa penting: mencegah tag hasil akhir bertumpuk (misalnya "Tawaran: Wawancara: ...") saat pelamar memperbarui status lamaran dan memastikan pencarian perusahaan/catatan akurat di papan pelacakan.
// Input: beberapa string catatan (kosong, tanpa tag, sudah bertag) serta fixture array 3 lamaran dengan status `draft`, `responded`, dan `closed`.
// Harapan: tag berganti bersih, `extractOutcomeTag` mengembalikan tag atau null, dan `filterApplications` mengembalikan jumlah baris tepat untuk tiap kombinasi filter.
test("UX-P7-04 & UX-P7-06: preset hasil akhir (Wawancara/Tawaran/Ditolak) dan filter pencarian/status lamaran", () => {
  assert.deepEqual([...OUTCOME_PRESETS], ["Wawancara", "Tawaran", "Ditolak"]); // memastikan daftar tombol preset hasil akhir tepat tiga pilihan baku
  assert.equal(applyOutcomePreset("", "Wawancara"), "Wawancara"); // memastikan catatan kosong diisi langsung dengan nama preset tanpa titik dua gantung
  assert.equal(applyOutcomePreset("Jadwal Senin 10.00", "Wawancara"), "Wawancara: Jadwal Senin 10.00"); // memastikan preset ditambahkan sebagai awalan pada catatan yang belum bertag
  assert.equal(applyOutcomePreset("Wawancara: Jadwal Senin 10.00", "Tawaran"), "Tawaran: Jadwal Senin 10.00"); // memastikan mengganti preset menimpa awalan lama, bukan menumpuk dua tag
  assert.equal(extractOutcomeTag("Tawaran: Gaji cocok"), "Tawaran"); // memastikan tag hasil akhir terdeteksi dari awalan catatan berformat "Tag: ..."
  assert.equal(extractOutcomeTag("Menunggu kabar"), null); // memastikan catatan biasa tanpa preset mengembalikan null

  // Fixture daftar lamaran sintetis di memori (dipalsukan agar pengujian filter tidak bergantung pada database Supabase).
  const sample = [ // tiga lamaran contoh mencakup status aktif, direspons, dan ditutup
    { id: "1", status: "draft", company_response: null, jobs: { title: "Backend Engineer", company: "PT Satu" } }, // lamaran draf tanpa catatan perusahaan
    { id: "2", status: "responded", company_response: "Wawancara: HRD Selasa", jobs: { title: "Frontend Dev", company: "PT Dua" } }, // lamaran aktif dengan tag Wawancara
    { id: "3", status: "closed", company_response: "Ditolak", jobs: { title: "QA Engineer", company: "PT Tiga" } }, // lamaran sudah ditutup dengan tag Ditolak
  ];
  assert.equal(filterApplications(sample, { status: "all" }).length, 3); // memastikan filter "all" menampilkan seluruh 3 lamaran tanpa membuang baris
  assert.equal(filterApplications(sample, { status: "active" }).length, 2); // memastikan filter "active" mengecualikan lamaran berstatus closed (tersisa 2)
  assert.equal(filterApplications(sample, { status: "responded" }).length, 1); // memastikan filter status spesifik "responded" hanya mengembalikan 1 lamaran cocok
  assert.equal(filterApplications(sample, { query: "wawancara" }).length, 1); // memastikan pencarian teks tanpa peka huruf besar mencocokkan isi company_response
  assert.equal(filterApplications(sample, { query: "PT Tiga" }).length, 1); // memastikan pencarian teks juga mencocokkan nama perusahaan di relasi jobs
});

// REQ-053 (3 Des 2026): touch-none diganti touch-manipulation supaya kolom yang digulir sendiri tetap bisa digulir
// dengan jari di atas kartu; seretan sentuh tetap butuh tahan 250 ms (BOARD_TOUCH_CONSTRAINT).
// Menjamin: kartu Kanban di halaman Lamaran memakai kelas `touch-manipulation` (bukan `touch-none`) dan tidak membungkus tombol `<button>` di dalam elemen drag handle.
// Kenapa penting: `touch-none` memblokir gulir layar di ponsel saat jari menyentuh kartu, sedangkan tombol di dalam elemen `role=button`/drag listener merusak aksesibilitas HTML dan menghalangi klik "Lihat detail".
// Input: potongan teks fungsi `DraggableKanbanCard` dari `src/routes/applications.tsx`.
// Harapan: terdapat `touch-manipulation`, tidak ada `touch-none`, dan elemen pegangan seret ditutup (`</div>`) sebelum tombol `<button>` dimulai.
test("FE-15 & FE-16: kartu Kanban memasang touch-manipulation dan tidak membungkus tombol Lihat detail di dalam role=button", () => {
  const src = readFileSync(new URL("../src/routes/applications.tsx", import.meta.url), "utf8"); // baca source halaman papan lamaran sebagai teks
  const card = src.slice(src.indexOf("function DraggableKanbanCard"), src.indexOf("function DroppableColumn")); // isolasi potongan fungsi komponen kartu agar pengecekan tepat sasaran
  assert.match(card, /touch-manipulation/); // memastikan kartu memakai touch-manipulation supaya gulir sentuh di ponsel tetap lancar
  assert.doesNotMatch(card, /className="[^"]*touch-none/); // memastikan tidak ada regresi kelas touch-none yang mengunci gulir kolom
  const btnIdx = card.indexOf("<button"); // cari posisi awal tag tombol aksi di dalam kartu
  const listenersIdx = card.indexOf("{...listeners}"); // cari posisi pemasangan event listener seret (drag-and-drop)
  assert.ok(listenersIdx > 0 && btnIdx > listenersIdx); // memastikan elemen pegangan seret muncul terlebih dahulu sebelum tombol aksi
  const dragOpenTagEnd = card.indexOf(">", listenersIdx); // temukan akhir tag pembuka elemen pegangan seret
  const beforeBtn = card.slice(dragOpenTagEnd, btnIdx); // ambil fragmen JSX di antara akhir tag pembuka seret dan tombol
  assert.match(beforeBtn, /<\/div>\s*$/); // memastikan pegangan seret sudah ditutup dengan </div> sehingga tombol bukan anak elemen interaktif bersarang
});

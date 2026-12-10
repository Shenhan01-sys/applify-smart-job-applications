// Menguji papan Kanban Lamaran Saya yang bisa diseret: src/lib/boardDnd.ts (kolom, hasil seret, pengumuman pembaca layar, deteksi tabrakan, larangan ke Terkirim),
// serta teks applications.tsx, aiApplicationService.ts, QueuePanel.tsx. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk state machine status + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // konstanta kolom, sensor, teks pembaca layar
  BOARD_MOUSE_CONSTRAINT,
  BOARD_ROLE_DESCRIPTION,
  BOARD_SCREEN_READER_INSTRUCTIONS,
  BOARD_STATUSES,
  BOARD_TOUCH_CONSTRAINT,
  SUBMITTED_BLOCKED_TEXT,
  boardAnnouncements,
  boardCollisionDetection,
  boardStatusOf,
  dragEndMove,
  dropIntoSubmittedBlocked,
} from "../src/lib/boardDnd.ts";  // fungsi pengumuman, tabrakan, hasil seret, larangan
import { APPLICATION_STATUS_LABEL } from "../src/lib/statusLabels.ts";  // label status lamaran

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Uji E2E klik 20 November 2026 (temuan 8): seret kartu antar kolom tidak terverifikasi.

// Kolom papan sama dengan APPLICATION_STATUSES dan punya label Indonesia.
test("temuan 8: kolom papan sama dengan APPLICATION_STATUSES dan punya label Indonesia", () => {
  const service = read("../src/services/aiApplicationService.ts");  // baca source layanan
  const m = service.match(/export const APPLICATION_STATUSES = \[([^\]]+)\] as const;/);  // ambil daftar status dari source
  assert.ok(m, "APPLICATION_STATUSES tidak ditemukan");  // daftar ditemukan
  const fromService = [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);  // ubah ke array nama
  assert.deepEqual([...BOARD_STATUSES], fromService);  // kolom papan sama dengan layanan
  assert.deepEqual(Object.keys(APPLICATION_STATUS_LABEL), fromService);  // label ada untuk tiap status
});

// boardStatusOf hanya menerima kolom papan yang dikenal.
test("temuan 8: boardStatusOf hanya menerima kolom papan yang dikenal", () => {
  for (const status of BOARD_STATUSES) assert.equal(boardStatusOf({ status }), status);  // tiap kolom dikenali
  for (const bad of [undefined, null, {}, { status: "" }, { status: "archived" }, { status: 3 }, "ready", [], { Status: "ready" }]) {  // nilai asing
    assert.equal(boardStatusOf(bad), null, JSON.stringify(bad));  // hasilnya null
  }
});

// dragEndMove memetakan kolom tujuan ke status dan mengabaikan lepas di luar kolom.
test("temuan 8: dragEndMove memetakan kolom tujuan ke status, dan mengabaikan lepas di luar kolom", () => {
  assert.deepEqual(dragEndMove({ active: { id: "app-1" }, over: { data: { current: { status: "submitted" } } } }), { appId: "app-1", status: "submitted" });  // lepas di kolom: pindah ke status itu
  assert.deepEqual(dragEndMove({ active: { id: 42 }, over: { data: { current: { status: "closed" } } } }), { appId: "42", status: "closed" });  // id angka diubah ke teks
  // dilepas di luar kolom mana pun
  assert.equal(dragEndMove({ active: { id: "app-1" }, over: null }), null);  // lepas di luar kolom: null
  // dilepas di atas sesuatu tanpa status kolom, atau dengan status asing
  assert.equal(dragEndMove({ active: { id: "app-1" }, over: { data: { current: undefined } } }), null);  // tanpa status kolom: null
  assert.equal(dragEndMove({ active: { id: "app-1" }, over: { data: { current: { status: "archived" } } } }), null);  // status asing: null
});

// Pengumuman pembaca layar berbahasa Indonesia dan menyebut kolom.
test("temuan 8: pengumuman pembaca layar berbahasa Indonesia dan menyebut kolom dengan labelnya", () => {
  const a = boardAnnouncements((id) => (id === "app-1" ? "Frontend Engineer" : "Lowongan"));  // pembuat pengumuman
  assert.equal(a.onDragStart({ active: { id: "app-1" } }), "Kartu Frontend Engineer diangkat.");  // saat mulai seret
  assert.equal(a.onDragOver({ active: { id: "app-1" }, over: { id: "ready" } }), "Kartu Frontend Engineer ada di atas kolom Siap dikirim.");  // saat di atas kolom
  assert.equal(a.onDragOver({ active: { id: "app-1" }, over: null }), "Kartu Frontend Engineer tidak berada di atas kolom mana pun.");  // saat di luar kolom
  assert.equal(a.onDragEnd({ active: { id: "app-1" }, over: { id: "follow_up" } }), "Kartu Frontend Engineer dijatuhkan di kolom Perlu tindak lanjut.");  // saat lepas
  assert.equal(a.onDragEnd({ active: { id: "app-1" }, over: null }), "Kartu Frontend Engineer dikembalikan ke tempat semula.");  // saat lepas di luar
  assert.equal(a.onDragCancel({ active: { id: "app-1" } }), "Pemindahan dibatalkan. Kartu Frontend Engineer kembali ke tempat semula.");  // saat dibatalkan
  for (const text of [BOARD_SCREEN_READER_INSTRUCTIONS, BOARD_ROLE_DESCRIPTION]) assert.doesNotMatch(text, /\b(drag|press|space bar|draggable)\b/i);  // teks bantuan tanpa tanda pisah panjang
});

// Sensor mouse, sentuhan, dan keyboard terpasang; PointerSensor tidak dipakai.
test("temuan 8: sensor mouse, sentuhan, dan keyboard terpasang; PointerSensor tidak dipakai", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  assert.match(src, /useSensor\(MouseSensor, \{ activationConstraint: BOARD_MOUSE_CONSTRAINT \}\)/);  // sensor mouse
  assert.match(src, /useSensor\(TouchSensor, \{ activationConstraint: BOARD_TOUCH_CONSTRAINT \}\)/);  // sensor sentuh
  assert.match(src, /useSensor\(KeyboardSensor\)/);  // sensor keyboard
  assert.doesNotMatch(src, /useSensor\(PointerSensor/);  // tanpa PointerSensor
  assert.doesNotMatch(src, /import \{[^}]*\bPointerSensor\b[^}]*\} from "@dnd-kit\/core"/);  // tanpa impor PointerSensor
  // sensor dipasang ke DndContext, dan seretan yang dibatalkan (Esc) membersihkan kartu yang sedang diangkat
  assert.match(src, /<DndContext\s+sensors=\{sensors\}/);  // sensor dipasang ke DndContext
  assert.match(src, /onDragCancel=\{\(\) => setActiveDragApp\(null\)\}/);  // seretan dibatalkan membersihkan state
  assert.match(src, /dragEndMove\(event\)/);  // hasil seret dihitung
});

// Batas aktivasi: mouse bergeser 8 px, sentuhan menahan 250 ms; tombol di kartu tidak memulai seretan.
test("temuan 8: batas aktivasi: mouse bergeser 8 px, sentuhan menahan 250 ms dan bergeser kurang dari 8 px", () => {
  assert.deepEqual(BOARD_MOUSE_CONSTRAINT, { distance: 8 });  // batas mouse
  assert.deepEqual(BOARD_TOUCH_CONSTRAINT, { delay: 250, tolerance: 8 });  // batas sentuh
  // tombol "Lihat detail" dan keyboard di dalam kartu tidak memulai seretan lewat sensor mana pun
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  const button = src.slice(src.indexOf("<button", src.indexOf("function DraggableKanbanCard")), src.indexOf("Lihat detail"));  // potong tombol di kartu
  assert.match(button, /onMouseDown=\{\(e\) => e\.stopPropagation\(\)\}/);  // mouse tidak merambat
  assert.match(button, /onTouchStart=\{\(e\) => e\.stopPropagation\(\)\}/);  // sentuh tidak merambat
  assert.match(button, /onKeyDown=\{\(e\) => e\.stopPropagation\(\)\}/);  // keyboard tidak merambat
});

// Kolom papan adalah droppable dengan data status; kartu draggable.
test("temuan 8: kolom papan adalah droppable dengan data { status }, sehingga dragEndMove menemukannya", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  assert.match(src, /useDroppable\(\{ id: status, data: \{ status \} \}\)/);  // kolom droppable
  assert.match(src, /useDraggable\(\{ id: app\.id, data: app, attributes: \{ roleDescription: BOARD_ROLE_DESCRIPTION \} \}\)/);  // kartu draggable
});

// Uji klik 21 November 2026 (temuan 21): kartu dari "Draf" yang dilepas di "Siap dikirim" mendarat di kolom lain.

// Enam kolom selebar 100 piksel dengan sela 10 piksel, setinggi 400 piksel (urutan sama dengan BOARD_STATUSES).
const columnRects = new Map(BOARD_STATUSES.map((status, i) => [status, { left: i * 110, right: i * 110 + 100, top: 0, bottom: 400 }]));  // persegi tiap kolom (enam kolom 100 px)
const containers = BOARD_STATUSES.map((id) => ({ id }));  // daftar penampung
const detect = (pointerCoordinates: { x: number; y: number } | null, collisionRect: { left: number; right: number; top: number; bottom: number } | null) =>  // helper: jalankan deteksi tabrakan
  boardCollisionDetection({ droppableContainers: containers, droppableRects: columnRects, pointerCoordinates, collisionRect });

// Kolom ditentukan dari titik penunjuk, bukan dari persegi kartu yang terseret.
test("temuan 21: kolom ditentukan dari titik penunjuk, bukan dari persegi kartu yang bisa bergeser", () => {
  // Penunjuk di tengah "Siap dikirim" (kolom ke-2), tetapi persegi overlay terukur dua kolom lebih ke kanan.
  const shifted = { left: 1 * 110 + 220, right: 1 * 110 + 220 + 80, top: 150, bottom: 230 };  // persegi overlay bergeser jauh
  assert.deepEqual(detect({ x: 160, y: 200 }, shifted), [{ id: "ready" }]);  // penunjuk di kolom kedua: kolom ready
  // setiap kolom dikenali dari titik tengahnya
  for (const [i, status] of BOARD_STATUSES.entries()) assert.deepEqual(detect({ x: i * 110 + 50, y: 200 }, null), [{ id: status }]);  // tiap kolom dikenali dari titik tengahnya
});

// Penunjuk di sela kolom atau di luar papan tidak menghasilkan tabrakan.
test("temuan 21: penunjuk di sela kolom atau di luar papan tidak menghasilkan tujuan (kartu kembali)", () => {
  assert.deepEqual(detect({ x: 105, y: 200 }, { left: 100, right: 180, top: 150, bottom: 230 }), []);  // di sela kolom
  assert.deepEqual(detect({ x: 160, y: 900 }, { left: 110, right: 190, top: 800, bottom: 880 }), []);  // di luar papan
  assert.deepEqual(detect({ x: -5, y: 200 }, null), []);  // tanpa persegi
});

// Keyboard (tanpa penunjuk) memakai kolom yang paling tertimpa kartu.
test("temuan 21: keyboard (tanpa penunjuk) memakai kolom yang paling tertimpa kartu, terurut dari yang terbesar", () => {
  // 70 piksel di "Draf" dan 20 piksel di "Siap dikirim": Draf menang
  assert.deepEqual(detect(null, { left: 30, right: 130, top: 100, bottom: 160 }).map((c) => c.id), ["draft", "ready"]);  // kebalikannya
  assert.deepEqual(detect(null, { left: 90, right: 190, top: 100, bottom: 160 }).map((c) => c.id), ["ready", "draft"]);
  // tidak menimpa kolom mana pun, atau tanpa persegi sama sekali
  assert.deepEqual(detect(null, { left: 700, right: 800, top: 100, bottom: 160 }), []);
  assert.deepEqual(detect(null, null), []);  // tanpa persegi: kosong
});

// Kolom nonaktif atau tanpa ukuran diabaikan.
test("temuan 21: kolom nonaktif atau tanpa ukuran diabaikan", () => {
  const args = {  // argumen tabrakan
    droppableContainers: [{ id: "draft" }, { id: "ready", disabled: true }, { id: "ghost" }],  // kolom nonaktif dan tanpa ukuran
    droppableRects: columnRects,  // persegi kolom
    pointerCoordinates: { x: 160, y: 200 },
    collisionRect: null,
  };
  assert.deepEqual(boardCollisionDetection(args), []);  // hasil kosong
  assert.deepEqual(boardCollisionDetection({ ...args, pointerCoordinates: { x: 50, y: 200 } }), [{ id: "draft" }]);
});

// Overlay seret dirender lewat portal ke body; kartu asal tidak ikut bergeser.
test("temuan 21: overlay seret dirender lewat portal ke body dan tabrakan memakai boardCollisionDetection", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  assert.match(src, /collisionDetection=\{boardCollisionDetection\}/);  // tabrakan memakai deteksi papan
  assert.match(src, /createPortal\(\s*<DragOverlay>/);  // overlay lewat portal
  assert.match(src, /document\.body/);  // ke body
  // kartu asal tidak ikut bergeser (hanya overlay yang mengikuti penunjuk)
  const card = src.slice(src.indexOf("function DraggableKanbanCard"), src.indexOf("function DroppableColumn"));  // potong kartu draggable
  const cardCode = card.replace(/^\s*\/\/.*$/gm, "");  // buang komentar
  assert.doesNotMatch(cardCode, /translate3d|transform\b/);  // tanpa transform
  // akar masalah: animasi geser menahan transform lewat fill-mode both, sehingga fixed di dalamnya ikut bergeser
  assert.match(read("../src/styles.css"), /\.animate-slide-right \{\s*animation: slideInRight [^;]*both;/);  // akar masalah: animasi menahan transform
});

// Terkirim tidak bisa dipilih pengguna lewat seret atau Ubah status; pindah dari Terkirim tetap boleh.
test("Terkirim tidak bisa dipilih pengguna lewat seret atau Ubah status; pindah dari Terkirim tetap boleh", () => {
  for (const from of ["draft", "ready", "follow_up", "responded", "closed", undefined]) assert.equal(dropIntoSubmittedBlocked(from, "submitted"), true, String(from));  // dari status lain ke Terkirim: diblokir
  assert.equal(dropIntoSubmittedBlocked("submitted", "submitted"), false);  // Terkirim ke Terkirim: tidak diblokir
  for (const to of BOARD_STATUSES.filter((s) => s !== "submitted")) assert.equal(dropIntoSubmittedBlocked("draft", to), false, to);  // dari Terkirim ke lainnya: tidak diblokir
  assert.equal(dropIntoSubmittedBlocked("submitted", "draft"), false);  // dari Terkirim ke Draf: tidak diblokir
  assert.match(SUBMITTED_BLOCKED_TEXT.description, /Persetujuan/);  // teks menyebut Persetujuan
  assert.doesNotMatch(JSON.stringify(SUBMITTED_BLOCKED_TEXT), /sudah kukirim/i);  // tanpa teks lama
});

// Tingkat layanan melarang pemanggilan updateStatus ke submitted secara langsung.
test("47.6 FE-05: tingkat layanan melarang updateStatus('submitted') secara langsung", async () => {
  const { assertClientStatusChangeAllowed } = await import("../src/lib/boardDnd.ts");  // impor penjaga
  assert.throws(() => assertClientStatusChangeAllowed("submitted"), /Persetujuan/);  // melempar untuk submitted
  for (const ok of BOARD_STATUSES.filter((s) => s !== "submitted")) {  // status lain lolos
    assert.doesNotThrow(() => assertClientStatusChangeAllowed(ok));  // tidak melempar
  }
  const service = read("../src/services/aiApplicationService.ts");  // baca source layanan
  assert.match(service, /assertClientStatusChangeAllowed\(status\)/);  // layanan memanggil penjaga
  assert.doesNotMatch(service, /if\s*\(status === "submitted"\)\s*\{/);  // tanpa pemeriksaan lama
});

// Halaman Lamaran: tidak ada jalan memindahkan kartu ke Terkirim secara manual.
test("halaman Lamaran: tidak ada jalan memindahkan kartu ke Terkirim secara manual", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  const end = src.slice(src.indexOf("const handleDragEnd"), src.indexOf("const stats ="));  // potong handler lepas seret
  assert.match(end, /dropIntoSubmittedBlocked\(from, move\.status\)/);  // memeriksa larangan
  assert.match(end, /setPendingSubmitted\(move\.appId\);\s*return;/);  // menahan lalu keluar
  assert.doesNotMatch(src, /moveApplication\(pendingSubmitted, "submitted"\)/);  // tanpa pindah manual ke Terkirim
  assert.doesNotMatch(src, /sudah kukirim/i);  // tanpa teks lama
  // Pilihan Terkirim dikunci; kartu "Perlu dicek" juga tidak bisa dipilihkan follow_up (lib/needsCheck.ts).
  assert.match(src, /disabled=\{dropIntoSubmittedBlocked\(selectedApp\.status, s\)( \|\| \(selectedNeedsCheck && s === NEEDS_CHECK_BOARD_COLUMN\))?\}/);  // pilihan Terkirim dikunci
});

// Antrean Agen: tugas yang sudah terkirim tidak berlabel belum terkirim.
test("Antrean Agen: tugas yang sudah terkirim tidak berlabel belum terkirim; tautan situs asal Karier Hijau disaring", async () => {
  const { sentQueueJobIds } = await import("../src/lib/formGaps.ts");  // impor penghitung tugas terkirim
  const ids = sentQueueJobIds({  // hitung dari fakta log
    a: { status: "success", at: "", reason: null, fieldsFilled: 3, applicationStatus: "submitted", queueJobId: "q1" },
    b: { status: "ready", at: "", reason: null, fieldsFilled: 3, applicationStatus: "ready", queueJobId: "q2" },
    c: { status: "success", at: "", reason: null, fieldsFilled: 3, applicationStatus: null, queueJobId: null },
  } as any);
  assert.deepEqual(ids, { q1: true });  // hanya q1 terkirim
  const panel = read("../src/components/QueuePanel.tsx");  // baca panel antrean
  assert.match(panel, /!isSent && \(q\.job_type === "apply"/);  // label belum terkirim hanya bila belum terkirim
  const green = read("../src/routes/green-career.tsx");  // baca halaman hijau
  assert.doesNotMatch(green, /href=\{job\??\.external_url\}/);  // tanpa href mentah
});

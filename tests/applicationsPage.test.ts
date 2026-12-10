// TES kabel statis halaman Lamaran Saya dan Persetujuan (applications.tsx, approvals.tsx, QueuePanel.tsx). Jenis: pembaca teks (regex).
// Membaca juga src/services/automationQueue.ts, AIApplyModal.tsx dan automation-settings.tsx. Cara jalan: `node --test tests/applicationsPage.test.ts`.
// Konsep: suite frontend ini tanpa DOM; perilaku komponen dijaga dengan memastikan kode kuncinya masih tertulis di source.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file

// Pemeriksaan kabel statis pada komponen React (suite ini tidak punya DOM): membaca teks sumbernya.
// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Yang dijamin: tidak ada lamaran palsu di luar mode demo; galat menjadi state galat dengan tombol Coba lagi.
test("Lamaran: tidak ada lamaran palsu di luar mode demo; galat jadi state galat dengan Coba lagi", () => {
  const src = read("../src/routes/applications.tsx"); // baca source halaman
  // data contoh hanya di cabang isMockMode()
  const uses = src.split("mockAIApplications").length - 1; // hitung kemunculan nama data contoh
  assert.equal(uses, 2, "mockAIApplications: satu impor dan satu pemakaian di cabang mode demo"); // tepat dua: satu import dan satu pemakaian di cabang demo
  const mockBranch = src.slice(src.indexOf("if (isMockMode()) {"), src.indexOf("// Tanpa data contoh")); // ambil cabang mode demo (sampai komentar "Tanpa data contoh")
  assert.match(mockBranch, /mockAIApplications/); // data contoh ada di cabang itu
  assert.match(src, /<ErrorState[^>]*onRetry=\{loadApplications\}/); // komponen galat punya onRetry
  assert.match(src, /Belum ada lamaran/); // teks keadaan kosong
  assert.match(src, /to="\/jobs"/); // tautan ke halaman Lowongan
});

// Yang dijamin: status berbahasa Indonesia, seret yang gagal dikembalikan dengan toast, dan daftar menjadi tampilan awal di ponsel.
test("Lamaran: status berbahasa Indonesia, rollback seret memunculkan toast, daftar jadi awal di ponsel", () => {
  const src = read("../src/routes/applications.tsx"); // baca source halaman
  assert.doesNotMatch(src, /label: "(Draft|Ready|Submitted|Follow-up|Responded|Closed)"/); // label status Inggris lama sudah dihapus
  assert.match(src, /applicationStatusLabel/); // memakai fungsi label status Indonesia
  // rollback: status dikembalikan DAN pengguna diberi tahu
  const rollback = src.slice(src.indexOf(".catch((err) => {\n      console.error(\"Gagal menyimpan status")); // ambil blok catch penyimpanan status
  assert.match(rollback, /setApplications\(prev => prev\.map\(a => a\.id === appId \? \{ \.\.\.a, status: previousStatus \}/); // status dikembalikan ke nilai sebelumnya
  assert.match(rollback.slice(0, 600), /toast\.error/); // pengguna diberi tahu lewat toast galat
  assert.match(src, /window\.innerWidth < 768 \? "list" : "kanban"/); // lebar layar kurang dari 768: daftar; selain itu papan
  // pilihan status lewat klik (alternatif seret)
  assert.match(src, /Ubah status/); // ada pilihan Ubah status lewat klik
});

// Yang dijamin: antrean agen terlihat dan jendela detail memakai Radix Dialog.
test("Lamaran: antrean agen terlihat dan jendela detail memakai Radix Dialog", () => {
  const src = read("../src/routes/applications.tsx"); // baca source halaman
  assert.match(src, /<QueuePanel onApplyFinished=\{reloadAfterApply\} fieldsFilledByQueue=\{fieldsFilledByQueue\} sentByQueue=\{sentByQueue\} \/>/); // panel antrean dipasang dengan callback dan data isian
  assert.match(src, /import \{ Dialog,/); // Dialog dari komponen UI diimpor
  assert.doesNotMatch(src, /fixed inset-0 z-50/); // tidak ada overlay buatan sendiri
  const panel = read("../src/components/QueuePanel.tsx"); // baca source panel antrean
  assert.match(panel, /automationQueue\.getQueue/); // panel memuat antrean dari service
  assert.match(panel, /queue(StatusLabel|DisplayLabel)/);
  assert.match(panel, /Coba lagi/); // tombol Coba lagi
  const queue = read("../src/services/automationQueue.ts"); // baca source service antrean
  assert.match(queue, /async getQueue\(/); // fungsi getQueue
  assert.match(queue, /async getStatusForJob\(/); // fungsi getStatusForJob
  assert.match(queue, /\.eq\("user_id", user\.id\)/); // query dibatasi ke user yang login (SQL: WHERE user_id = ?)
  // janji di jendela AI Apply sama dengan tempatnya
  assert.match(read("../src/components/AIApplyModal.tsx"), /Antrean Agen/); // jendela Lamar dengan AI menyebut Antrean Agen
});

// Yang dijamin: label Persetujuan berbahasa Indonesia dan galat tidak diganti data contoh.
test("Persetujuan: label Indonesia dan galat tidak diganti data contoh", () => {
  const src = read("../src/routes/approvals.tsx"); // baca source halaman Persetujuan
  // label lencana datang dari placement (lib/approvalTabs.ts), bukan kode status mentah
  assert.match(src, /\{placement\.label\}/); // lencana memakai label dari placement
  assert.doesNotMatch(src, />\s*\{request\.status\}\s*</); // tidak menampilkan kode status mentah
  assert.match(src, /<ErrorState/); // ada komponen galat
  assert.doesNotMatch(src, /toast\.error\('Gagal memuat approvals'\)/); // toast galat Inggris lama sudah dihapus
  const settings = read("../src/routes/automation-settings.tsx"); // baca source pengaturan otomasi
  assert.doesNotMatch(settings, /catch \(error\) \{[^}]*setSettings\(mockAutomationSettings\)/s); // galat tidak lagi diganti data contoh pengaturan
});

// Yang dijamin: panel Antrean Agen di bawah papan dan daftar, jadi tidak menggeser papan saat muncul belakangan.
test("temuan 31: panel Antrean Agen ada di bawah papan dan daftar, jadi muncul belakangan tidak menggeser papan", () => {
  const src = read("../src/routes/applications.tsx"); // baca source halaman
  const page = src.slice(src.indexOf("return (\n    <AppShell>\n      <header")); // ambil bagian return halaman
  const header = page.indexOf("<header"); // posisi header
  const board = page.indexOf("key={viewKey}"); // posisi papan
  const queue = page.indexOf("<QueuePanel"); // posisi panel antrean
  assert.ok(header >= 0 && board > header, "papan setelah header"); // papan setelah header
  assert.ok(queue > board, "panel antrean setelah papan dan daftar"); // panel setelah papan
  assert.equal(src.split("<QueuePanel").length - 1, 1, "satu panel saja"); // hanya satu panel antrean
  // panel ada sesudah blok papan/galat, jadi tetap tampil walau daftar lamaran gagal dimuat
  assert.ok(queue > page.indexOf("{loadError ? (")); // panel setelah blok galat atau papan, jadi tetap tampil bila daftar gagal dimuat
  // jaraknya margin atas (di bawah papan), bukan margin bawah (yang dulu memisahkannya dari papan di bawahnya)
  const panel = read("../src/components/QueuePanel.tsx"); // baca source panel antrean
  assert.match(panel, /<section aria-labelledby="queue-heading" className="mt-6 /); // jarak memakai margin atas
  assert.doesNotMatch(panel, /<section aria-labelledby="queue-heading" className="mb-6/); // margin bawah lama sudah tidak dipakai
});

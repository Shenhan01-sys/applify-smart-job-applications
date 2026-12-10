// Menguji src/lib/formGaps.ts (isian wajib yang masih kosong saat agen berhenti sebelum kirim) dan pembaca teks formGapService.ts, applications.tsx, AIApplyModal.tsx.
// Jenis: unit murni + pembaca teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk accessor log + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { gapsByJob, latestFormGaps, MAX_GAP_ITEMS, MAX_GAP_LABEL_LENGTH, shortenGapLabel } from "../src/lib/formGaps.ts";  // pencari kekurangan, batas, pemangkas label

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

const T1 = "2026-11-19T08:00:00.000Z";  // tiga waktu contoh
const T2 = "2026-11-19T09:00:00.000Z";
const T3 = "2026-11-19T10:00:00.000Z";

const row = (over: Record<string, unknown> = {}) => ({  // helper: baris application_logs contoh
  job_id: "job-1",  // lowongan job-1
  status: "ready",  // status ready
  created_at: T2,  // dibuat T2
  details: { remaining_required: ["Phone"], fields_by_kind: { text: 5, upload: 1 } },  // isi: wajib tersisa dan jenis isian
  ...over,  // timpa
});

// Baris terbaru untuk lowongan itu yang dipakai, tidak peduli urutan di daftar.
test("baris terbaru untuk lowongan itu yang dipakai, tidak peduli urutan di daftar", () => {
  const older = row({ created_at: T1, details: { remaining_required: ["Lama"] } });  // baris lama
  const newer = row({ created_at: T3, details: { remaining_required: ["Baru"] } });  // baris baru
  assert.deepEqual(latestFormGaps([older, newer], "job-1")?.remaining, ["Baru"]);  // yang baru dipakai
  assert.deepEqual(latestFormGaps([newer, older], "job-1")?.remaining, ["Baru"]);  // urutan terbalik: sama
  assert.equal(latestFormGaps([older, newer], "job-1")?.at, T3);  // waktu terbaru
});

// Percobaan terbaru yang sudah terkirim atau gagal membuat kekurangan lama tidak ditampilkan.
test("percobaan terbaru yang sudah terkirim atau gagal membuat kekurangan lama tidak ditampilkan lagi", () => {
  const oldReady = row({ created_at: T1, details: { remaining_required: ["Phone"] } });  // baris ready lama
  for (const status of ["submitted", "success", "failed", "error", "", null, undefined]) {  // status akhir lain
    assert.equal(latestFormGaps([oldReady, row({ created_at: T3, status, details: { remaining_required: ["Phone"] } })], "job-1"), null, String(status));  // tidak ada kekurangan
  }
  // percobaan ready yang lebih baru dari yang gagal tetap tampil
  const failedBefore = row({ created_at: T1, status: "failed" });  // yang gagal lebih lama
  assert.deepEqual(latestFormGaps([failedBefore, row({ created_at: T3 })], "job-1")?.remaining, ["Phone"]);  // yang baru dipakai
});

// Baris lowongan lain diabaikan, juga bila lebih baru.
test("baris lowongan lain diabaikan, juga bila lebih baru", () => {
  const other = row({ job_id: "job-2", created_at: T3, status: "submitted" });  // baris lowongan lain
  assert.deepEqual(latestFormGaps([other, row({ created_at: T1 })], "job-1")?.remaining, ["Phone"]);  // yang dipakai baris job-1
  assert.equal(latestFormGaps([other], "job-1"), null);  // hanya lowongan lain: null
  assert.equal(latestFormGaps([row()], "job-3"), null);  // lowongan tanpa baris: null
});

// Masukan rusak tidak melempar: bukan array, baris bukan objek, tanggal rusak, details rusak.
test("masukan rusak tidak melempar: bukan array, baris bukan objek, tanggal rusak, details rusak", () => {
  for (const v of [null, undefined, {}, "x", 5, true]) assert.equal(latestFormGaps(v, "job-1"), null);  // bukan array: null
  for (const id of ["", null, undefined, 5] as unknown[]) assert.equal(latestFormGaps([row()], id as string), null);  // id lowongan rusak: null
  assert.equal(latestFormGaps([null, 3, "x", [], {}, { job_id: "job-1" }], "job-1"), null);  // baris rusak: null
  // tanggal rusak atau bukan teks: baris diabaikan, jadi baris ready yang sah di bawahnya yang dipakai
  const good = row({ created_at: T1 });  // baris ready yang sah
  for (const bad of ["bukan tanggal", "", null, undefined, 12345, {}]) {  // tiap tanggal rusak
    assert.equal(latestFormGaps([row({ created_at: bad, status: "submitted" }), good], "job-1")?.at, T1, String(bad));  // baris ready yang sah dipakai
  }
  // details rusak
  for (const details of [null, undefined, "teks", 5, [], [1, 2], {}, { remaining_required: "Phone" }, { remaining_required: {} }, { remaining_required: [] }, { remaining_required: [1, null, {}, ""] }]) {  // tiap bentuk
    assert.equal(latestFormGaps([row({ details })], "job-1"), null, JSON.stringify(details));  // null
  }
});

// Label dirapikan: dipangkas, yang kosong atau bukan teks dibuang, kembar digabung.
test("label dirapikan: dipangkas, yang kosong atau bukan teks dibuang, kembar dibuang, urutan asli dijaga", () => {
  const r = latestFormGaps([row({ details: { remaining_required: ["  Phone  ", "", "   ", 7, null, "City", "Phone", "City ", "Email"] } })], "job-1");  // baris dengan label berantakan
  assert.deepEqual(r?.remaining, ["Phone", "City", "Email"]);  // hasil rapi
});

// Label dibatasi MAX_GAP_LABEL_LENGTH karakter dan daftar dibatasi 20 butir.
test("label dibatasi MAX_GAP_LABEL_LENGTH karakter dan daftar dibatasi 20 butir", () => {
  const long = "A".repeat(MAX_GAP_LABEL_LENGTH + 50);  // label sangat panjang
  const r = latestFormGaps([row({ details: { remaining_required: [long] } })], "job-1");  // hitung
  assert.equal(r?.remaining[0].length, MAX_GAP_LABEL_LENGTH);  // panjang dibatasi
  const many = Array.from({ length: 35 }, (_, i) => `Isian ${i + 1}`);  // 35 butir
  const capped = latestFormGaps([row({ details: { remaining_required: many } })], "job-1");  // hitung
  assert.equal(capped?.remaining.length, MAX_GAP_ITEMS);  // maksimal 20
  assert.equal(MAX_GAP_ITEMS, 20);  // konstanta 20
  assert.deepEqual(capped?.remaining.slice(0, 3), ["Isian 1", "Isian 2", "Isian 3"]);  // urutan awal terjaga
  // butir kembar tidak memakan jatah 20
  const dup = [...many.slice(0, 5), ...many.slice(0, 5), ...many.slice(5)];  // data dengan duplikat
  assert.equal(latestFormGaps([row({ details: { remaining_required: dup } })], "job-1")?.remaining.length, 20);  // tetap 20
});

// cvAttached: upload lebih dari 0 true, 0 false, tidak tercatat atau rusak null.
test("cvAttached: upload > 0 true, 0 false, tidak tercatat atau rusak null", () => {
  const withKinds = (fields_by_kind: unknown) => latestFormGaps([row({ details: { remaining_required: ["Phone"], fields_by_kind } })], "job-1");  // helper hitung dari jenis isian
  assert.equal(withKinds({ upload: 1 })?.cvAttached, true);  // satu unggahan
  assert.equal(withKinds({ upload: 3 })?.cvAttached, true);  // tiga unggahan
  assert.equal(withKinds({ upload: 0 })?.cvAttached, false);  // nol unggahan
  assert.equal(withKinds({ text: 5 })?.cvAttached, null, "log lama tanpa kunci upload");  // log lama tanpa kunci upload
  assert.equal(withKinds(undefined)?.cvAttached, null, "log lama tanpa fields_by_kind");  // log lama tanpa jenis isian
  for (const bad of [null, "x", 5, [], { upload: "1" }, { upload: null }, { upload: NaN }, { upload: -1 }]) {  // bentuk rusak
    assert.equal(withKinds(bad)?.cvAttached, null, JSON.stringify(bad));  // hasil null
  }
});

// Contoh log nyata: 4 isian kosong, 1 berkas diunggah.
test("contoh log nyata: 4 isian kosong, 1 berkas diunggah", () => {
  const real = row({  // baris dari log nyata
    details: {  // details
      note: "form terisi; tombol kirim tidak ditekan (ALLOW_REAL_SUBMIT=false)",  // catatan lama
      fields_filled: 15,  // 15 isian terisi
      fields_by_kind: { text: 5, check: 1, select: 8, upload: 1 },  // jenis isian
      remaining_required: [  // empat wajib tersisa
        "Phone",
        "Are you currently authorized to work in the U.S.?",
        "Are you a person of transgender experience?",
        "What sexual orientation do you most closely identify with?",
      ],
      resume: "CV diunduh (pdf, 630 byte)",  // resume terunduh
    },
  });
  const r = latestFormGaps([real], "job-1");  // hitung
  assert.equal(r?.remaining.length, 4);  // empat kekurangan
  assert.equal(r?.cvAttached, true);  // CV terlampir
  assert.equal(r?.at, T2);  // waktu T2
});

// gapsByJob: hanya lowongan dengan kekurangan yang masuk; id rusak dan kembar diabaikan.
test("gapsByJob: hanya lowongan dengan kekurangan yang masuk; id rusak dan kembar tidak melempar", () => {
  const rows = [  // empat baris
    row({ job_id: "a", created_at: T1 }),  // lowongan a: lama
    row({ job_id: "a", created_at: T3, status: "submitted" }),  // lowongan a: baru terkirim
    row({ job_id: "b", created_at: T2, details: { remaining_required: ["City"], fields_by_kind: { upload: 0 } } }),  // lowongan b: ada kekurangan
    row({ job_id: "c", created_at: T2, details: { remaining_required: [] } }),  // lowongan c: tanpa kekurangan
  ];
  const out = gapsByJob(rows, ["a", "b", "c", "d", "b", "", null, 7]);  // hitung dengan id campur
  assert.deepEqual(Object.keys(out), ["b"]);  // hanya b
  assert.deepEqual(out.b, { remaining: ["City"], at: T2, cvAttached: false, reason: null, fieldsFilled: null });  // isi b
  assert.deepEqual(gapsByJob(rows, null), {});  // daftar id null: kosong
  assert.deepEqual(gapsByJob(null, ["a"]), {});  // baris null: kosong
  assert.deepEqual(gapsByJob([], []), {});  // keduanya kosong
});

// ---- kabel antarmuka ----
// ---- kabel antarmuka -------------------------------------------------------------------------------

// formGaps.ts murni: tanpa impor, supaya jalan di node --test.
test("formGaps.ts murni: tanpa impor, supaya jalan di node --test", () => {
  assert.doesNotMatch(read("../src/lib/formGaps.ts"), /^\s*import\s/m);  // tanpa impor
});

// Layanan getApplyState dan getFormGaps membaca application_logs milik pengguna lewat satu kueri.
test("service getApplyState/getFormGaps: membaca application_logs milik pengguna, action apply, per job_id, terbaru dulu, galat dilempar, mode demo kosong", () => {
  const svc = read("../src/services/formGapService.ts");  // baca source layanan
  assert.match(svc, /export async function getFormGaps\(jobIds: string\[\]\)/);  // fungsi kekurangan
  assert.match(svc, /export async function getApplyState\(jobIds: string\[\]\)/);  // fungsi percobaan
  assert.match(svc, /\.from\("application_logs"\)/);  // tabel log
  assert.match(svc, /\.select\("job_id,status,created_at,details"\)/);  // kolom yang dipilih
  assert.match(svc, /\.eq\("user_id", user\.id\)/);  // hanya milik pengguna (WHERE user_id)
  assert.match(svc, /\.eq\("action", "apply"\)/);  // hanya aksi apply
  assert.match(svc, /\.in\("job_id", ids\)/);  // hanya lowongan yang diminta (IN)
  assert.match(svc, /\.order\("created_at", \{ ascending: false \}\)/);  // terbaru dulu
  assert.match(svc, /\.limit\(500\)/);  // maksimal 500 baris
  assert.match(svc, /if \(error\) throw error/);  // galat dilempar
  assert.match(svc, /import \{ isMockMode \} from "@\/lib\/appConfig"/);  // mode demo
  // Diperluas (bukti agen): hasilnya kini juga memuat agentFacts, kosong di mode demo.
  assert.match(svc, /if \(isMockMode\(\) \|\| ids\.length === 0\) return \{ gaps: \{\}, attempts: \{\}, agentFacts: \{\}, rowsByJob: \{\} \}/);  // mode demo atau tanpa id: kosong
  // satu kueri untuk kekurangan dan percobaan terbaru
  assert.equal([...svc.matchAll(/\.from\("application_logs"\)/g)].length, 1);  // hanya satu kueri
  // pencocokan lewat job_id (application_id di baris log kosong), bukan application_id
  assert.doesNotMatch(svc, /\.eq\("application_id"/);  // cocok lewat job_id
});

// Lamaran Saya: hasil percobaan dimuat tanpa memblokir, untuk semua lamaran.
test("Lamaran Saya: hasil percobaan dimuat tanpa memblokir, untuk semua lamaran yang punya lowongan, gagal hanya console.warn", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  assert.match(src, /import \{ getApplyState \} from "@\/services\/formGapService"/);  // impor layanan
  // Diperluas (bukti pengiriman): log dibaca untuk semua lamaran, bukan hanya draf dan ready. Lencana dan daftar
  // kekurangan tetap dijaga per status di kartu dan jendela detail.
  assert.match(src, /applications\.filter\(\(a\) => a\.job_id\)\.map\(\(a\) => a\.job_id\)/);  // dimuat untuk semua lamaran dengan lowongan
  const effect = src.slice(src.indexOf("getApplyState(agentJobKey"), src.indexOf("}, [agentJobKey, applyReloads]);"));  // potong efek pemuatan
  assert.match(effect, /\.catch\(\(err\) => \{\s*console\.warn\(/);  // gagal hanya mencatat peringatan
  assert.doesNotMatch(effect, /toast|setLoadError/);  // tanpa toast atau galat halaman
  // pemuatan lamaran sendiri tidak menunggu kekurangan
  const load = src.slice(src.indexOf("const loadApplications"), src.indexOf("}, [loadApplications]);"));  // potong pemuatan lamaran
  assert.doesNotMatch(load, /getApplyState|getFormGaps/);  // pemuatan lamaran tidak menunggu kekurangan
});

// Lamaran Saya: lencana Perlu dilengkapi ada di kartu Kanban dan baris daftar.
test("Lamaran Saya: lencana 'Perlu dilengkapi' ada di kartu Kanban dan baris daftar, hanya untuk ready dengan kekurangan", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  const badge = src.slice(src.indexOf("function FormGapBadge"), src.indexOf("function DraggableKanbanCard"));  // potong komponen lencana
  assert.match(badge, /Perlu dilengkapi/);  // teks lencana
  assert.match(badge, /isian wajib masih kosong/);  // teks isian wajib kosong
  assert.match(badge, /title=\{detail\}/);  // rincian di title
  const card = src.slice(src.indexOf("function DraggableKanbanCard"), src.indexOf("function DroppableColumn"));  // potong kartu Kanban
  assert.match(card, /gaps\?: FormGaps/);  // kartu menerima gaps
  assert.match(card, /app\.status === "ready" && gaps && \(\s*<div className="mt-2">\s*<FormGapBadge gaps=\{gaps\} \/>/);  // lencana hanya untuk ready
  const row = src.slice(src.indexOf("function AppListRow"), src.indexOf("export function AppsPage"));  // potong baris daftar
  assert.match(row, /gaps\?: FormGaps/);  // baris menerima gaps
  assert.match(row, /app\.status === "ready" && gaps && \(\s*<span[^>]*>\s*<FormGapBadge gaps=\{gaps\} \/>/);  // lencana hanya untuk ready
  // semua tempat yang menampilkan kartu atau baris meneruskan kekurangan per job_id
  assert.equal(src.split("gaps={formGaps[app.job_id]}").length - 1, 3, "kartu Kanban, daftar layar sempit, daftar");  // tiga tempat meneruskan kekurangan
});

// Lamaran Saya: jendela detail ready memuat daftar bernomor isian kosong dan tautan ke Profil.
test("Lamaran Saya: jendela detail ready memuat daftar bernomor <ol> isian kosong, tautan ke Profil Saya dan Pengaturan Agen, dan CV belum terlampir", () => {
  const src = read("../src/routes/applications.tsx");  // baca source halaman
  const box = src.slice(src.indexOf("Draf ini sudah menunggu persetujuanmu"), src.indexOf('approvalUi.state === "unknown"'));  // potong kotak
  // teks lama dan tombol lama tetap
  assert.match(box, /Agen sudah mengisi formulir lowongan ini lalu berhenti sebelum tombol kirim, jadi lamaran belum terkirim dan tetap di kolom Siap dikirim\. Penyebabnya bisa situs ini belum ada di daftar kirim otomatis, atau ada isian wajib yang kosong\. Bila ada data yang kurang, lengkapi dulu lalu ajukan lagi supaya agen mengisi ulang\./);  // teks dan tombol lama tetap
  // Teks lama "selama uji coba, pengiriman dimatikan" salah sejak ALLOW_REAL_SUBMIT menyala (audit Gemini 26 November 2026).
  assert.doesNotMatch(box, /selama uji coba, pengiriman dimatikan/);  // teks lama salah hilang
  // Formulir yang diisi agen ada di peramban server: teks ini tidak boleh menyuruh pengguna mengirim sendiri.
  assert.doesNotMatch(box.slice(0, box.indexOf("Draf ini ditandai siap dikirim")), /Kirim sendiri di situs lowongan, atau lengkapi/);  // teks formulir peramban server
  assert.match(src, /"Ajukan lagi ke Persetujuan"/);  // label tombol ajukan lagi
  // kekurangan: judul, <ol> (bukan <ul>), label sebagai teks biasa, tautan
  assert.match(src, /const selectedGaps = selectedApp && selectedApp\.status === "ready" \? formGaps\[selectedApp\.job_id\] : undefined/);  // kekurangan dihitung dari status ready
  assert.match(box, /\{selectedGaps && \(/);  // dirender bila ada
  assert.match(box, /Isian wajib yang masih kosong saat agen berhenti:/);  // judul daftar
  assert.match(box, /<ol [^>]*list-decimal[^>]*>\s*\{selectedGaps\.remaining\.map\(\(label, i\) => <li key=\{i\}>\{label\}<\/li>\)\}\s*<\/ol>/);  // daftar bernomor, label teks biasa
  assert.doesNotMatch(box, /<ul/);  // bukan daftar titik
  assert.doesNotMatch(box, /dangerouslySetInnerHTML/);  // tanpa HTML mentah
  assert.match(box, /<Link to="\/profile"[^>]*>Profil Saya<\/Link>/);  // tautan Profil Saya
  assert.match(box, /<Link to="\/automation-settings"[^>]*>Pengaturan Agen<\/Link>, lalu ajukan lagi\./);  // tautan Pengaturan Agen
  assert.match(box, /Lengkapi datanya di /);  // kalimat Lengkapi datanya
  assert.match(box, /selectedGaps\.cvAttached === false && \(\s*<p>\s*CV belum terlampir\. Unggah CV di <Link to="\/profile"/);  // catatan CV belum terlampir
  // kekurangan hanya terlihat di dalam jendela Persetujuan (cabang selain pending)
  assert.ok(src.indexOf("{selectedGaps && (") > src.indexOf("canRequestApproval(selectedApp.status) && ("));  // hanya di dalam jendela persetujuan
});

// Modal AI Apply: draf ready memakai label Ajukan lagi ke Persetujuan dan baris penjelasan.
test("modal AI Apply: draf yang sudah ready memakai label 'Ajukan lagi ke Persetujuan' dan satu baris penjelasan di atas tombol", () => {
  const src = read("../src/components/AIApplyModal.tsx");  // baca source modal
  assert.match(src, /application\?\.status === "ready" \? "Ajukan lagi ke Persetujuan" : "Ajukan ke Persetujuan"/);  // label tombol
  const footer = src.slice(src.indexOf("{/* Footer Actions */}"));  // potong footer
  const hintAt = footer.indexOf("Agen sudah pernah mengisi formulir ini tanpa mengirim. Mengajukan lagi membuat agen mengisi ulang.");  // posisi baris penjelasan
  assert.ok(hintAt > 0, "baris penjelasan ada di footer");  // baris ada
  assert.match(footer.slice(Math.max(0, hintAt - 300), hintAt), /editable && !approvalId && application\?\.status === "ready"/);  // hanya bila bisa diedit
  assert.ok(hintAt < footer.indexOf("onClick={handleRequestApproval}"), "baris penjelasan di atas tombol ajukan");  // penjelasan sebelum tombol ajukan
});

// Uji E2E klik 20 November 2026 (temuan 14): label pernyataan persetujuan terpotong di tengah kata ("...to the bes").
const CONSENT =  // label pernyataan persetujuan panjang
  "I certify that the information I have provided in this application is true and correct to the best of my knowledge and I understand that any false statement may result in the withdrawal of an offer or in dismissal from employment";

// Label lebih dari 200 karakter tidak lagi dipotong di tengah kata.
test("temuan 14: label 200 karakter lebih tidak lagi dipotong di tengah kata pada batas lama", () => {
  assert.ok(CONSENT.length > 200 && CONSENT.length <= MAX_GAP_LABEL_LENGTH);  // lebih dari 200 dan di bawah batas
  const r = latestFormGaps([row({ details: { remaining_required: [CONSENT] } })], "job-1");  // hitung
  assert.equal(r?.remaining[0], CONSENT);  // label utuh
  assert.match(r?.remaining[0] ?? "", /correct to the best of my knowledge/);  // frasa terakhir terbaca
});

// shortenGapLabel: yang lebih panjang dipotong di batas kata dengan elipsis.
test("shortenGapLabel: yang lebih panjang dipotong di batas kata dengan elipsis, tidak melebihi batas", () => {
  assert.equal(shortenGapLabel("  Phone  "), "Phone");  // spasi dirapikan
  assert.equal(shortenGapLabel(CONSENT, 400), CONSENT);  // di bawah batas tidak diubah
  const cut = shortenGapLabel(CONSENT, 120);  // dipotong ke 120
  assert.ok(cut.length <= 120);  // panjang tidak melebihi
  assert.ok(cut.endsWith("…"));  // diakhiri elipsis
  // sesudah membuang elipsis, yang tersisa adalah awal label asli yang berakhir pada kata utuh
  const head = cut.slice(0, -1);  // tanpa elipsis
  assert.ok(CONSENT.startsWith(head));  // awal label asli
  assert.equal(CONSENT[head.length], " ");  // berakhir di batas kata
  // tanpa spasi (atau spasi terlalu awal) dipotong keras, tetap tidak melebihi batas
  assert.equal(shortenGapLabel("A".repeat(50), 20), `${"A".repeat(19)}…`);  // tanpa spasi: potong keras
});

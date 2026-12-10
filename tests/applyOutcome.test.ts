// Menguji src/lib/formGaps.ts (percobaan agen terbaru, penanda Perlu diisi sendiri) dan src/lib/statusLabels.ts (label dan petunjuk antrean),
// ditambah teks sumber routes/applications.tsx dan components/QueuePanel.tsx. Jenis: unit murni, ditambah pembaca teks (readFileSync + regex).
// Padanan Laravel: PHPUnit untuk kelas layanan status lamaran (data log masuk, label keluar) dan assertStringContainsString untuk Blade.
import { test } from "node:test";  // tes dari node:test
import assert from "node:assert/strict";  // assert mode strict
import { readFileSync } from "node:fs";  // pembaca file sumber
import {  // daftar dari modul celah formulir
  REASON_NO_FIELDS_FILLED,  // alasan baku tidak ada isian terisi
  attemptForApplication,  // pencari percobaan milik lamaran
  attemptsByJob,  // percobaan per lowongan
  fieldsFilledByQueueJob,  // jumlah isian dari tugas antrean
  fieldsFilledForQueue,  // jumlah isian untuk tugas tertentu
  gapsByJob,  // celah per lowongan
  latestApplyAttempt,  // percobaan apply terbaru
  latestFormGaps,  // celah formulir terbaru
  needsFillYourself,  // penentu perlu diisi sendiri
  type ApplyAttempt,  // tipe percobaan
} from "../src/lib/formGaps.ts";  // sumber modul
import {  // daftar dari modul label status
  FILL_YOURSELF_LABEL,  // label Perlu diisi sendiri
  NO_FIELDS_FILLED_TEXT,  // teks penjelasan tidak ada isian terisi
  QUEUE_NEEDS_MANUAL_LABEL,  // label antrean perlu manual
  applyJobFinished,  // penentu tugas apply selesai
  isQueueNeedsManual,  // penentu antrean perlu manual
  queueDisplayLabel,  // label tampilan antrean
  queueStatusHint,  // petunjuk status antrean
} from "../src/lib/statusLabels.ts";  // sumber modul

// Worker (apply.ts + lib/applyOutcome.ts): apply yang mengisi 0 isian tidak memindahkan lamaran ke ready. Log
// bersatus "incomplete" dengan details.reason, details.fields_filled, details.application_status, dan
// details.queue_job_id. Layar membaca log itu.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // baca file relatif terhadap tes ini

const T1 = "2026-11-20T08:00:00.000Z";  // waktu pertama
const T2 = "2026-11-20T09:00:00.000Z";  // waktu kedua
const T3 = "2026-11-20T10:00:00.000Z";  // waktu ketiga

const log = (over: Record<string, unknown> = {}, details: Record<string, unknown> = {}) => ({  // pembuat baris log tiruan dengan nilai bawaan
  job_id: "job-1",  // lowongan contoh
  status: "incomplete",  // status incomplete
  created_at: T2,  // dibuat pada waktu kedua
  details: { reason: "partly_filled", fields_filled: 6, application_status: "ready", queue_job_id: "q-1", remaining_required: ["Phone", "City"], fields_by_kind: { text: 5, upload: 1 }, ...details },  // rincian: alasan, jumlah isian, sisa isian
  ...over,  // nilai pengganti dari pemanggil
});

// ---- latestFormGaps membaca baris incomplete ----

// Incomplete dengan isian sebagian: daftar kekurangan tetap muncul.
test("incomplete partly_filled: 'Perlu dilengkapi' juga muncul, dengan reason dan fields_filled", () => {
  const g = latestFormGaps([log()], "job-1");  // celah dari satu log
  assert.deepEqual(g, { remaining: ["Phone", "City"], at: T2, cvAttached: true, reason: "partly_filled", fieldsFilled: 6 });  // sisa isian, waktu, dan keterangan CV
});

// Incomplete karena halaman berpindah atau waktu habis dengan sebagian isian terisi tetap menampilkan celah.
test("incomplete page_mismatch dan timeout dengan sebagian isian terisi tetap menampilkan kekurangan, reason diteruskan", () => {
  assert.equal(latestFormGaps([log({}, { reason: "page_mismatch", fields_filled: 2 })], "job-1")?.reason, "page_mismatch");  // alasan halaman berpindah
  assert.equal(latestFormGaps([log({}, { reason: "timeout", fields_filled: 3 })], "job-1")?.reason, "timeout");  // alasan waktu habis
});

// Incomplete tanpa isian terisi: tidak ada daftar kekurangan walau ada sisa.
test("incomplete no_fields_filled: tidak ada daftar kekurangan, walau remaining_required memuat semua isian wajib", () => {
  const row = log({}, { reason: REASON_NO_FIELDS_FILLED, fields_filled: 0, application_status: "unchanged", remaining_required: ["Nama", "Email", "Phone"] });  // log dengan alasan tidak ada isian
  assert.equal(latestFormGaps([row], "job-1"), null);  // tidak ada celah
  assert.deepEqual(gapsByJob([row], ["job-1"]), {});  // peta celah per lowongan kosong
});

// Log lama tanpa alasan dengan nol isian terisi tidak dianggap celah.
test("log incomplete lama (tanpa reason) dengan fields_filled 0 tidak memunculkan daftar kekurangan palsu", () => {
  const old = log({}, { reason: undefined, fields_filled: 0, remaining_required: ["Nama", "Email"] });  // log lama dengan nol isian
  assert.equal(latestFormGaps([old], "job-1"), null);  // tidak ada celah
  // tanpa fields_filled sama sekali: tidak diketahui, daftar tetap ditampilkan seperti log ready
  const unknown = log({}, { reason: undefined, fields_filled: undefined });  // log tanpa jumlah isian sama sekali
  assert.deepEqual(latestFormGaps([unknown], "job-1")?.remaining, ["Phone", "City"]);  // sisa isian tetap dibaca
  assert.equal(latestFormGaps([unknown], "job-1")?.fieldsFilled, null);  // jumlah isian tidak diketahui
});

// Baris ready dibaca seperti dulu.
test("baris ready tetap dibaca seperti dulu: reason null, fields_filled dari log", () => {
  const ready = { job_id: "job-1", status: "ready", created_at: T2, details: { remaining_required: ["Phone"], fields_filled: 15 } };  // baris ready dengan sisa isian
  assert.deepEqual(latestFormGaps([ready], "job-1"), { remaining: ["Phone"], at: T2, cvAttached: null, reason: null, fieldsFilled: 15 });  // celah terbaca dengan alasan kosong
});

// Hanya baris terbaru yang dihitung.
test("hanya baris terbaru yang dihitung: percobaan no_fields_filled yang lebih baru menutup kekurangan lama, dan sebaliknya", () => {
  const readyOld = { job_id: "job-1", status: "ready", created_at: T1, details: { remaining_required: ["Phone"], fields_filled: 9 } };  // log ready lama
  const none = log({ created_at: T3 }, { reason: "no_fields_filled", fields_filled: 0 });  // log baru tanpa isian
  assert.equal(latestFormGaps([readyOld, none], "job-1"), null);  // baris terbaru menggugurkan celah
  const partlyNew = log({ created_at: T3 });  // log sebagian terbaru
  const noneOld = log({ created_at: T1 }, { reason: "no_fields_filled", fields_filled: 0 });  // log lama tanpa isian
  assert.deepEqual(latestFormGaps([noneOld, partlyNew], "job-1")?.remaining, ["Phone", "City"]);  // baris terbaru menang
});

// Alasan dan jumlah isian rusak diabaikan tanpa melempar galat.
test("reason dan fields_filled rusak diabaikan, tidak melempar", () => {
  for (const reason of [5, null, "", "   ", {}, []]) assert.equal(latestFormGaps([log({}, { reason })], "job-1")?.reason, null, JSON.stringify(reason));  // alasan bertipe salah
  for (const f of ["6", -1, NaN, null, {}, []]) assert.equal(latestFormGaps([log({}, { fields_filled: f })], "job-1")?.fieldsFilled, null, JSON.stringify(f));  // jumlah isian bertipe salah
  assert.equal(latestFormGaps([log({}, { fields_filled: 6.9 })], "job-1")?.fieldsFilled, 6);  // pecahan dibulatkan
  assert.equal(latestFormGaps([log({}, { reason: "x".repeat(100) })], "job-1")?.reason?.length, 40);  // alasan terlalu panjang dipotong
});

// ---- latestApplyAttempt dan needsFillYourself ----

// Percobaan terbaru memuat status, alasan, jumlah isian, dan id tugas.
test("latestApplyAttempt: percobaan terbaru dengan status, reason, fields_filled, application_status, queue_job_id", () => {
  const rows = [  // dua log untuk satu lowongan
    log({ created_at: T1 }, { reason: "partly_filled", queue_job_id: "q-old" }),  // log lama dengan isian sebagian
    log({ created_at: T3 }, { reason: "no_fields_filled", fields_filled: 0, application_status: "unchanged", queue_job_id: "q-9" }),  // log terbaru dengan alasan tidak ada isian
  ];
  assert.deepEqual(latestApplyAttempt(rows, "job-1"), {  // percobaan terbaru terbaca utuh
    status: "incomplete", at: T3, reason: "no_fields_filled", fieldsFilled: 0, applicationStatus: "unchanged", queueJobId: "q-9",
  });
  assert.equal(latestApplyAttempt(rows, "job-2"), null);  // lowongan lain tidak punya percobaan
  assert.equal(latestApplyAttempt(null, "job-1"), null);  // daftar null menghasilkan null
  assert.equal(latestApplyAttempt(rows, ""), null);  // id kosong menghasilkan null
});

// Log lama tanpa rincian tidak melempar galat dan dibaca aman.
test("latestApplyAttempt: log lama tanpa details tidak melempar dan semua kolom tambahan null", () => {
  const a = latestApplyAttempt([{ job_id: "job-1", status: "ready", created_at: T1, details: null }], "job-1");  // log tanpa rincian
  assert.deepEqual(a, { status: "ready", at: T1, reason: null, fieldsFilled: null, applicationStatus: null, queueJobId: null });  // hasil memakai nilai aman
  assert.equal(latestApplyAttempt([{ job_id: "job-1", status: 5, created_at: T1 }], "job-1")?.status, "");  // status bukan string diabaikan
});

// Perlu diisi sendiri: incomplete dengan nol isian terisi atau alasan tidak ada isian.
test("needsFillYourself: status incomplete dengan nol isian terisi atau reason no_fields_filled", () => {
  const rows = (status: string, reason: string | null, f: number | null) => [{ job_id: "job-1", status, created_at: T1, details: { reason, fields_filled: f } }];  // pembuat baris log dari status, alasan, dan jumlah isian
  const cek = (status: string, reason: string | null, f: number | null) => needsFillYourself(latestApplyAttempt(rows(status, reason, f), "job-1"));  // penentu dari baris itu
  // log baru: reason no_fields_filled
  assert.equal(cek("incomplete", "no_fields_filled", 0), true);  // log baru dengan alasan tidak ada isian benar
  // log lama (worker sebelum 3a3812b) tanpa reason tetapi dengan fields_filled 0: dulu tanpa lencana (temuan 35)
  assert.equal(cek("incomplete", null, 0), true);  // log lama tanpa alasan dengan nol isian benar
  // berhenti karena halaman berpindah atau waktu habis, tanpa satu isian pun: agen tetap tidak mengisi apa pun
  assert.equal(cek("incomplete", "timeout", 0), true);  // timeout dengan nol isian benar
  assert.equal(cek("incomplete", "page_mismatch", 0), true);  // halaman berpindah dengan nol isian benar
  // reason tanpa jumlah isian tetap dipercaya
  assert.equal(cek("incomplete", "no_fields_filled", null), true);  // alasan dipercaya walau jumlah isian kosong
  // sebagian terisi, atau tidak diketahui sama sekali: tanpa lencana
  for (const [s, r, f] of [["incomplete", "partly_filled", 6], ["incomplete", "page_mismatch", 2], ["incomplete", "timeout", 3], ["incomplete", null, 4], ["incomplete", null, null]] as const) {  // kasus yang tidak perlu penanda
    assert.equal(cek(s, r, f), false, `${s}/${r}/${f}`);  // hasilnya salah untuk semua
  }
  // status lain (formulir terisi sampai tombol kirim, terkirim): bukan kegagalan mengisi
  for (const [s, r, f] of [["ready", null, 0], ["success", null, 0], ["ready", "no_fields_filled", 0]] as const) {  // status lain
    assert.equal(cek(s, r, f), false, `${s}/${r}/${f}`);  // hasilnya salah untuk semua
  }
  assert.equal(needsFillYourself(null), false);  // null salah
  assert.equal(needsFillYourself(undefined), false);  // undefined salah
});

// Percobaan yang sama menghasilkan lencana kartu dan label antrean yang konsisten.
test("temuan 35: percobaan yang sama menghasilkan lencana kartu dan label antrean yang sama, log baru maupun lama", () => {
  const T = "2026-11-20T15:30:00.000Z";  // waktu patokan
  // pasangan (status, reason, fields_filled) yang mungkin ada di application_logs, termasuk log lama tanpa reason
  const kasus: [string, string | null, number | null][] = [
    ["incomplete", "no_fields_filled", 0], ["incomplete", null, 0], ["incomplete", "timeout", 0], ["incomplete", "page_mismatch", 0],  // pasangan status, alasan, jumlah isian
    ["incomplete", "no_fields_filled", null], ["incomplete", "partly_filled", 6], ["incomplete", null, 3], ["incomplete", null, null],  // pasangan lanjutan
    ["ready", null, 5], ["ready", null, 0], ["success", null, 7],  // pasangan yang bukan perlu isi sendiri
  ];
  for (const [status, reason, f] of kasus) {  // tiap pasangan
    const attempt = latestApplyAttempt([{ job_id: "job-w3", status, created_at: T, details: { reason, fields_filled: f, queue_job_id: "q-w3" } }], "job-w3")!;  // percobaan dari log tiruan
    const kartu = needsFillYourself(attemptForApplication(attempt, { created_at: "2026-11-20T15:10:00.000Z" }));  // penanda untuk kartu
    const fieldsFilled = fieldsFilledByQueueJob({ "job-w3": attempt })["q-w3"];  // jumlah isian untuk antrean
    const antrean = isQueueNeedsManual("completed", "apply", fieldsFilled);  // penanda untuk antrean
    assert.equal(antrean, kartu, `${status}/${reason}/${f}`);  // kartu dan antrean sepakat
    assert.equal(queueDisplayLabel("completed", null, "apply", fieldsFilled) === "Perlu diisi sendiri", kartu, `label ${status}/${reason}/${f}`);  // label antrean sesuai
  }
});

// Kasus Web3 Developer: log lama tanpa alasan, kartu dan antrean sepakat.
test("temuan 35: kasus Web3 Developer, log lama tanpa reason, kartu berlencana dan antrean 'Perlu diisi sendiri'", () => {
  // draf dibuat 20 Nov 22.13 WIB, tugas 'Isi formulir lowongan' sekitar 22.30 WIB, log tanpa reason (sebelum perbaikan worker)
  const draf = { created_at: "2026-11-20T15:13:00+00:00" };  // draf dibuat sebelum percobaan
  const attempt = latestApplyAttempt([  // percobaan terbaru
    { job_id: "job-w3", status: "incomplete", created_at: "2026-11-20T15:30:12.345678+00:00", details: { note: "tidak ada field yang terisi; tombol kirim tidak ditekan", fields_filled: 0, queue_job_id: "q-w3" } },
  ], "job-w3")!;  // penutup daftar
  assert.equal(attempt.reason, null);  // alasan kosong
  assert.equal(needsFillYourself(attemptForApplication(attempt, draf)), true, "kartu Web3 Developer berlencana");  // kartu perlu diisi sendiri
  assert.equal(fieldsFilledByQueueJob({ "job-w3": attempt })["q-w3"], 0);  // jumlah isian untuk antrean
  assert.equal(queueDisplayLabel("completed", null, "apply", fieldsFilledByQueueJob({ "job-w3": attempt })["q-w3"]), "Perlu diisi sendiri");  // label antrean perlu diisi sendiri
  // draf baru yang dibuat sesudah percobaan itu tetap tanpa lencana (temuan 33)
  assert.equal(needsFillYourself(attemptForApplication(attempt, { created_at: "2026-11-21T06:53:00+00:00" })), false);  // draf baru sesudah percobaan tanpa lencana
});

// Halaman Lamaran Saya menurunkan lencana kartu dan label antrean dari fungsi yang sama.
test("temuan 35: Lamaran Saya menurunkan lencana kartu dan label antrean dari satu aturan (needsFillYourself)", () => {
  const src = read("../src/routes/applications.tsx");  // baca sumber halaman
  assert.match(src, /const fieldsFilledByQueue = useMemo\(\(\) => fieldsFilledByQueueJob\(attempts\), \[attempts\]\);/);  // antrean memakai jumlah isian dari fungsi bersama
  assert.match(src, /needsFillYourself\(attemptOf\(app\)\)/);  // kartu memakai penentu perlu diisi sendiri
  // tidak ada lagi pembacaan fieldsFilled mentah untuk antrean di halaman
  assert.doesNotMatch(src, /out\[a\.queueJobId\] = a\.fieldsFilled/);  // tidak ada pembacaan jumlah isian mentah
  const formGaps = read("../src/lib/formGaps.ts");  // baca sumber modul celah formulir
  assert.equal([...formGaps.matchAll(/export function needsFillYourself\(/g)].length, 1);  // penentu hanya didefinisikan sekali
  assert.match(formGaps, /if \(needsFillYourself\(attempt\)\) return 0;/);  // penentu dipakai saat menentukan jumlah isian
});

// Jumlah isian per tugas antrean hanya dari percobaan yang punya id tugas.
test("fieldsFilledByQueueJob: hanya percobaan yang punya id tugas antrean, 0 tepat bila agen tidak mengisi apa pun", () => {
  const a = (over: Partial<ApplyAttempt>): ApplyAttempt => ({ status: "incomplete", at: T2, reason: null, fieldsFilled: 5, applicationStatus: "ready", queueJobId: "q-1", ...over });  // pembuat percobaan contoh
  assert.deepEqual(fieldsFilledByQueueJob({ x: a({}), y: a({ queueJobId: null }), z: a({ queueJobId: "q-3", fieldsFilled: 0 }) }), { "q-1": 5, "q-3": 0 });  // hanya yang punya id tugas
  assert.equal(fieldsFilledForQueue(a({ reason: "no_fields_filled", fieldsFilled: null })), 0);  // alasan tidak ada isian menjadi nol
  assert.equal(fieldsFilledForQueue(a({ status: "ready", fieldsFilled: 0 })), null, "0 pada log bukan incomplete belum dianggap gagal");  // status ready memakai jumlah apa adanya
  assert.equal(fieldsFilledForQueue(a({ fieldsFilled: null })), null);  // jumlah null menghasilkan null
  assert.deepEqual(fieldsFilledByQueueJob({}), {});  // tanpa data hasil kosong
});

// Percobaan per lowongan: satu entri per lowongan, id rusak dilewati.
test("attemptsByJob: satu entri per lowongan yang punya log; id rusak dan kembar tidak melempar", () => {
  const rows = [log({ job_id: "a" }), log({ job_id: "b", created_at: T3 }, { reason: "no_fields_filled", fields_filled: 0 })];  // dua log untuk dua lowongan
  const out = attemptsByJob(rows, ["a", "b", "c", "a", "", null, 3]);  // id ganda, kosong, null, dan angka
  assert.deepEqual(Object.keys(out), ["a", "b"]);  // hanya dua entri
  assert.equal(out.b.reason, "no_fields_filled");  // alasan tersimpan pada entri b
  assert.deepEqual(attemptsByJob(rows, null), {});  // daftar null menghasilkan kosong
});

// ---- statusLabels: petunjuk antrean dan deteksi tugas selesai ----

// Petunjuk antrean untuk apply selesai: nol isian berbeda dari yang lain.
test("queueStatusHint apply selesai: 0 isian terisi berbeda dari yang berhasil mengisi", () => {
  const none = queueStatusHint("completed", "apply", null, 0);  // petunjuk tanpa isian
  assert.equal(none, NO_FIELDS_FILLED_TEXT);  // sama dengan teks baku
  assert.match(none, /belum berhasil mengisi/);  // menyebut belum berhasil mengisi
  assert.match(none, /meminta masuk/);  // menyebut meminta masuk
  assert.match(none, /belum terkirim/);  // menyebut belum terkirim
  assert.match(none, /Isi formulirnya sendiri di situs lowongan, atau ajukan lagi/);  // menyarankan isi sendiri
  assert.doesNotMatch(none, /sebelum tombol kirim/);  // tidak menyebut sebelum tombol kirim
  for (const filled of [3, undefined, null]) {  // jumlah isian lain
    const hint = queueStatusHint("completed", "apply", null, filled as number | null | undefined);  // petunjuk untuk jumlah itu
    assert.match(hint, /sebelum tombol kirim/, String(filled));  // menyebut sebelum tombol kirim
    assert.doesNotMatch(hint, /belum berhasil mengisi/);  // tidak menyebut belum berhasil mengisi
  }
  // hanya untuk tugas apply yang selesai
  assert.equal(queueStatusHint("completed", "search", null, 0), "Tugas selesai.");  // hanya untuk tugas apply yang selesai
  assert.match(queueStatusHint("failed", "apply", null, 0), /mencoba lagi/);  // tugas gagal punya petunjuk tersendiri
});

// Teks baru berbahasa Indonesia tanpa tanda pisah panjang.
test("teks baru berbahasa Indonesia, tanpa tanda pisah panjang", () => {
  assert.equal(FILL_YOURSELF_LABEL, "Perlu diisi sendiri");  // label baku
  assert.doesNotMatch(FILL_YOURSELF_LABEL + NO_FIELDS_FILLED_TEXT, /[—–]/);  // teks tidak memuat tanda pisah panjang
});

// Penentu apply selesai: hanya tugas apply yang tadi berjalan dan kini selesai.
test("applyJobFinished: hanya tugas apply yang tadi berjalan dan kini selesai atau gagal", () => {
  const before = new Map([["a", "processing"], ["b", "pending"], ["c", "completed"], ["d", "processing"]]);  // keadaan sebelumnya per tugas
  const item = (id: string, status: string, job_type = "apply") => ({ id, status, job_type });  // pembuat item tugas
  assert.equal(applyJobFinished(before, [item("a", "completed")]), true);  // berjalan lalu selesai
  assert.equal(applyJobFinished(before, [item("b", "failed")]), true);  // menunggu lalu gagal
  assert.equal(applyJobFinished(before, [item("a", "processing")]), false, "masih berjalan");  // masih berjalan
  assert.equal(applyJobFinished(before, [item("b", "processing")]), false, "pending ke processing belum selesai");  // masih menunggu
  assert.equal(applyJobFinished(before, [item("c", "completed")]), false, "sudah selesai sejak tadi");  // sudah selesai sebelumnya
  assert.equal(applyJobFinished(before, [item("z", "completed")]), false, "belum pernah terlihat");  // id yang tidak ada sebelumnya
  assert.equal(applyJobFinished(before, [item("d", "completed", "search")]), false, "bukan tugas apply");  // jenis tugas bukan apply
  assert.equal(applyJobFinished(new Map(), [item("a", "completed")]), false, "pemuatan pertama");  // tanpa keadaan sebelumnya
  assert.equal(applyJobFinished(before, []), false);  // tanpa item
});

// ---- kabel antarmuka ----

// QueuePanel memanggil onApplyFinished saat tugas apply selesai tanpa pengatur waktu tambahan.
test("QueuePanel: memanggil onApplyFinished saat tugas apply selesai, memakai pemuatan berkala yang ada, tanpa polling baru", () => {
  const src = read("../src/components/QueuePanel.tsx");  // baca sumber panel antrean
  assert.match(src, /onApplyFinished\?: \(\) => void/);  // properti onApplyFinished
  assert.match(src, /const finished = applyJobFinished\(seen\.current, next\)/);  // memakai penentu apply selesai
  assert.match(src, /seen\.current = new Map\(next\.map\(\(i\) => \[i\.id, i\.status\]\)\)/);  // keadaan terakhir diperbarui
  assert.match(src, /if \(finished\) finishedRef\.current\?\.\(\)/);  // panggilan hanya bila selesai
  assert.equal([...src.matchAll(/setInterval\(/g)].length, 1, "satu polling saja, yang lama");  // hanya satu setInterval
  assert.match(src, /const fieldsFilled = fieldsFilledByQueue\?\.\[q\.id\];/);  // jumlah isian dari antrean
  assert.match(src, /queueStatusHint\(q\.status, q\.job_type, q\.error_message, fieldsFilled(, q\.email_test_mode)?\)/);  // petunjuk status memakai jumlah itu
});

// Lamaran Saya memuat ulang diam-diam setelah tugas apply selesai.
test("Lamaran Saya: muat ulang diam-diam setelah tugas apply selesai, daftar lama dipertahankan bila gagal, log dibaca lagi sekali", () => {
  const src = read("../src/routes/applications.tsx");  // baca sumber halaman
  assert.match(src, /<QueuePanel onApplyFinished=\{reloadAfterApply\}/);  // panel memanggil fungsi muat ulang
  const fn = src.slice(src.indexOf("const reloadAfterApply"), src.indexOf("}, []);", src.indexOf("const reloadAfterApply")));  // potongan fungsi muat ulang
  assert.match(fn, /aiApplicationService\.getApplications\(\)/);  // memanggil layanan daftar lamaran
  assert.doesNotMatch(fn, /setLoading|setLoadError|setApplications\(\[\]\)/);  // tidak menampilkan pemuatan atau galat
  assert.match(fn, /setSelectedApp\(\(prev\) => \(prev \? fresh\.find\(\(a\) => a\.id === prev\.id\) \?\? prev : prev\)\)/);  // memperbarui lamaran terpilih
  assert.match(fn, /setApplyReloads\(\(n\) => n \+ 1\)/);  // menaikkan penghitung muat ulang
  assert.match(fn, /console\.warn\(/);  // galat hanya diperingatkan
  // naiknya penghitung ada sesudah setApplications, dalam blok yang sama: satu render, satu kueri log
  assert.ok(fn.indexOf("setApplications(fresh)") < fn.indexOf("setApplyReloads"));  // urutan setApplications sebelum penghitung
  assert.match(src, /\}, \[agentJobKey, applyReloads\]\);/);  // efek bergantung pada penghitung
});

// Lencana Isi sendiri di situs tampil di kartu Kanban, baris daftar, dan detail.
test("Lamaran Saya: lencana 'Isi sendiri di situs' di kartu Kanban, baris daftar, dan jendela detail", () => {
  const src = read("../src/routes/applications.tsx");  // baca sumber halaman
  const badge = src.slice(src.indexOf("function FillYourselfBadge"), src.indexOf("function DraggableKanbanCard"));  // potongan komponen lencana
  assert.match(badge, /FILL_YOURSELF_LABEL/);  // memakai label baku
  assert.match(badge, /title=\{NO_FIELDS_FILLED_TEXT\}/);  // judul memakai teks penjelasan
  assert.match(badge, /sr-only/);  // teks khusus pembaca layar
  const card = src.slice(src.indexOf("function DraggableKanbanCard"), src.indexOf("function DroppableColumn"));  // potongan kartu Kanban
  assert.match(card, /\{fillYourself && \(\s*<div className="mt-2">\s*<FillYourselfBadge \/>/);  // lencana tampil di kartu
  const row = src.slice(src.indexOf("function AppListRow"), src.indexOf("export function AppsPage"));  // potongan baris daftar
  assert.match(row, /\{fillYourself && \(\s*<span[^>]*>\s*<FillYourselfBadge \/>/);  // lencana tampil di baris
  assert.equal(src.split("fillYourself={fillYourselfFor(app)}").length - 1, 3, "kartu Kanban, daftar layar sempit, daftar");  // dipasang tepat dua kali
  // hanya untuk lamaran yang belum dikirim
  assert.match(src, /const fillYourselfFor = \(app: AIApplicationData\) => canRequestApproval\(app\.status\) && needsFillYourself\(attemptOf\(app\)\)/);  // hanya untuk lamaran yang belum dikirim
  // detail: lencana di baris status dan penjelasan di kotak Persetujuan
  assert.match(src, /\{selectedFillYourself && <FillYourselfBadge \/>\}/);  // lencana di baris status detail
  assert.match(src, /\{selectedFillYourself\s*\?[^]*?NO_FIELDS_FILLED_TEXT/);  // penjelasan di kotak persetujuan
});

// Teks Agen sudah membuka formulir hanya bila jumlah isian lebih dari nol.
test("Lamaran Saya: teks 'Agen sudah membuka formulir' hanya bila fields_filled > 0", () => {
  const src = read("../src/routes/applications.tsx");  // baca sumber halaman
  const text = "Agen sudah mengisi formulir lowongan ini lalu berhenti sebelum tombol kirim, jadi lamaran belum terkirim";  // teks yang dicari
  assert.equal(src.split(text).length - 1, 1, "satu tempat");  // hanya satu tempat
  const at = src.indexOf(text);  // posisi teks
  const before = src.slice(Math.max(0, at - 700), at);  // potongan sebelum teks
  assert.match(before, /\(selectedAttempt\?\.fieldsFilled \?\? 0\) > 0/);  // syarat jumlah isian lebih dari nol
  // cabang tanpa catatan tidak menyebut agen sudah membuka formulir
  assert.match(src, /belum ada catatan bahwa agen berhasil mengisi formulirnya/);  // cabang tanpa catatan tidak menyebut agen membuka formulir
  // dan percobaan no_fields_filled didahulukan sebelum cabang ready
  assert.ok(src.indexOf("{selectedFillYourself\n") < at || src.indexOf("selectedFillYourself\n") < at);  // percobaan tanpa isian didahulukan
});

// Teks tampilan baru tanpa tanda pisah panjang.
test("Lamaran Saya: teks tampilan baru tanpa tanda pisah panjang", () => {
  const src = read("../src/routes/applications.tsx");  // baca sumber halaman
  const lines = src.split("\n").filter((l) => /FillYourself|belum ada catatan|selectedFillYourself/.test(l));  // baris yang memuat teks baru
  for (const l of lines) assert.doesNotMatch(l, /—/);  // tidak ada tanda pisah panjang
});

// ---- temuan 33: percobaan agen hanya milik lamaran yang dibuat sebelum percobaan itu ----

const failedAttempt = () => latestApplyAttempt([log({ created_at: T2 }, { reason: "no_fields_filled", fields_filled: 0, application_status: "unchanged" })], "job-1");  // percobaan gagal sebagai contoh

// Percobaan sebelum lamaran dibuat bukan milik lamaran itu.
test("attemptForApplication: percobaan sebelum lamaran dibuat bukan milik lamaran itu (draf baru tidak mewarisi kegagalan draf lama)", () => {
  const attempt = failedAttempt();  // ambil percobaan contoh
  assert.ok(attempt);  // percobaan ada
  assert.equal(needsFillYourself(attempt), true);  // perlu diisi sendiri benar
  // draf lama dibuat sebelum percobaan: percobaan miliknya
  assert.equal(attemptForApplication(attempt, { created_at: T1 }), attempt);  // draf lama dibuat sebelum percobaan
  // draf baru dibuat sesudah percobaan: bukan miliknya, jadi lencana tidak muncul
  assert.equal(attemptForApplication(attempt, { created_at: T3 }), undefined);  // draf baru dibuat sesudah percobaan
  assert.equal(needsFillYourself(attemptForApplication(attempt, { created_at: T3 })), false);  // lencana tidak muncul
  // tepat pada waktu yang sama dihitung milik lamaran itu
  assert.equal(attemptForApplication(attempt, { created_at: T2 }), attempt);  // waktu sama dihitung milik lamaran
});

// Format waktu Supabase dengan mikrodetik dan zona waktu dibandingkan benar.
test("attemptForApplication: format waktu Supabase dengan mikrodetik dan zona +00:00 terbaca", () => {
  const attempt = { ...failedAttempt()!, at: "2026-11-21T06:10:30.123456+00:00" };  // percobaan dengan waktu mikrodetik
  assert.equal(attemptForApplication(attempt, { created_at: "2026-11-21T06:10:29.999999+00:00" }), attempt);  // lamaran sebelum percobaan
  assert.equal(attemptForApplication(attempt, { created_at: "2026-11-21T06:10:30.500000+00:00" }), undefined);  // lamaran sesudah percobaan
  // zona waktu berbeda, instan yang sama
  assert.equal(attemptForApplication(attempt, { created_at: "2026-11-21T13:10:30.123456+07:00" }), attempt);  // zona waktu berbeda, instan sama
});

// Masukan kosong atau rusak tidak menghasilkan pasangan.
test("attemptForApplication: masukan kosong atau rusak tidak menghasilkan percobaan dan tidak melempar", () => {
  const attempt = failedAttempt()!;  // percobaan contoh
  assert.equal(attemptForApplication(undefined, { created_at: T1 }), undefined);  // tanpa percobaan
  assert.equal(attemptForApplication(null, { created_at: T1 }), undefined);  // percobaan null
  assert.equal(attemptForApplication(attempt, undefined), undefined);  // tanpa lamaran
  assert.equal(attemptForApplication(attempt, null), undefined);  // lamaran null
  assert.equal(attemptForApplication(attempt, {}), undefined);  // lamaran kosong
  assert.equal(attemptForApplication(attempt, { created_at: 5 }), undefined);  // waktu bertipe angka
  assert.equal(attemptForApplication(attempt, { created_at: "bukan tanggal" }), undefined);  // waktu bukan tanggal
  assert.equal(attemptForApplication({ ...attempt, at: "rusak" }, { created_at: T1 }), undefined);  // waktu percobaan rusak
});

// Lencana dan detail memakai percobaan yang dikaitkan dengan lamaran.
test("Lamaran Saya: lencana dan detail memakai percobaan yang dikaitkan dengan lamaran, bukan hasil per lowongan mentah", () => {
  const src = read("../src/routes/applications.tsx");  // baca sumber halaman
  assert.match(src, /const attemptOf = \(app: AIApplicationData\) => perApplication\[app\.id\]\?\.attempt;/);  // fungsi percobaan per lamaran
  // percobaan dipisah per lamaran (lib/applicationAttempts.ts), bukan per lowongan mentah
  assert.match(src, /const perApplication = useMemo\(\(\) => attemptsForApplications\(applications, logRowsByJob\)/);  // percobaan dipisah per lamaran
  assert.match(src, /const selectedAttempt = selectedApp \? attemptOf\(selectedApp\) : undefined;/);  // percobaan terpilih dari lamaran terpilih
  // tidak ada pembacaan percobaan per lowongan yang melewati penjaga itu
  assert.equal(src.split("attempts[").length - 1, 0, "tidak ada pembacaan per lowongan mentah");  // tidak ada pembacaan per lowongan
  assert.equal(src.split("agentFacts[").length - 1, 0, "fakta percobaan juga lewat perApplication, bukan per lowongan");  // tidak ada pembacaan fakta per lowongan
  // tidak ada petunjuk "belum mendukung situs" tanpa dasar data
  assert.doesNotMatch(src.replace(/^\s*\/\/.*$/gm, ""), /belum mendukung/i);  // tidak ada petunjuk belum mendukung situs tanpa dasar data
});

// ---- temuan 25: label tugas apply yang selesai tanpa mengisi apa pun ----

// Penentu antrean perlu manual: hanya tugas apply selesai dengan nol isian.
test("isQueueNeedsManual: hanya tugas apply completed dengan fields_filled 0", () => {
  assert.equal(isQueueNeedsManual("completed", "apply", 0), true);  // apply selesai nol isian benar
  assert.equal(isQueueNeedsManual("completed", "apply", 3), false);  // apply selesai tiga isian salah
  assert.equal(isQueueNeedsManual("completed", "apply", null), false, "belum diketahui tetap Selesai");  // jumlah null salah
  assert.equal(isQueueNeedsManual("completed", "apply", undefined), false);  // jumlah undefined salah
  assert.equal(isQueueNeedsManual("completed", "search", 0), false, "bukan tugas apply");  // tugas search salah
  assert.equal(isQueueNeedsManual("completed", "email_apply", 0), false);  // tugas email salah
  assert.equal(isQueueNeedsManual("failed", "apply", 0), false);  // tugas gagal salah
  assert.equal(isQueueNeedsManual("processing", "apply", 0), false);  // tugas berjalan salah
  assert.equal(isQueueNeedsManual(undefined, undefined, undefined), false);  // semua undefined salah
});

// Label antrean: Selesai hanya bila agen tidak mengaku gagal.
test("queueDisplayLabel: 'Selesai' hanya bila agen tidak mengaku gagal mengisi; label sama dengan petunjuknya", () => {
  assert.equal(QUEUE_NEEDS_MANUAL_LABEL, "Perlu diisi sendiri");  // label baku perlu diisi sendiri
  assert.equal(queueDisplayLabel("completed", null, "apply", 0), "Perlu diisi sendiri");  // nol isian menjadi perlu diisi sendiri
  assert.equal(queueDisplayLabel("completed", null, "apply", 4), "Selesai");  // empat isian menjadi Selesai
  assert.equal(queueDisplayLabel("completed", null, "apply", null), "Selesai");  // jumlah null menjadi Selesai
  assert.equal(queueDisplayLabel("completed", null, "apply"), "Selesai");  // tanpa jumlah menjadi Selesai
  assert.equal(queueDisplayLabel("completed"), "Selesai", "pemanggilan lama dua argumen tidak berubah");  // pemanggilan lama tetap Selesai
  assert.equal(queueDisplayLabel("completed", null, "search", 0), "Selesai");  // tugas search nol isian tetap Selesai
  assert.equal(queueDisplayLabel("failed", "Job tidak punya tautan lowongan", "apply", 0), "Dilewati");  // galat tertentu menjadi Gagal
  assert.equal(queueDisplayLabel("failed", "x", "apply", 0), "Gagal");  // apply gagal tetap Gagal
  assert.equal(queueDisplayLabel("pending", null, "apply", 0), "Menunggu giliran");  // status pending tetap Menunggu
  // label dan petunjuk memakai syarat yang sama: bila label bukan "Selesai", petunjuknya juga bukan petunjuk sukses
  for (const filled of [0, 2, null, undefined] as const) {  // tiap jumlah isian
    const label = queueDisplayLabel("completed", null, "apply", filled);  // label tampilan
    const hint = queueStatusHint("completed", "apply", null, filled);  // petunjuk status
    assert.equal(label === QUEUE_NEEDS_MANUAL_LABEL, hint === NO_FIELDS_FILLED_TEXT, String(filled));  // label perlu manual sama dengan petunjuk tanpa isian
  }
});

// QueuePanel menampilkan tugas apply tanpa isian dengan warna kuning dan ikon peringatan.
test("QueuePanel: tugas apply tanpa isian tampil kuning dengan ikon peringatan, bukan hijau", () => {
  const src = read("../src/components/QueuePanel.tsx");  // baca sumber panel antrean
  assert.match(src, /needs_manual: "bg-amber-100 text-amber-900 border-amber-300"/);  // warna kuning untuk perlu manual
  assert.match(src, /filled_only: "bg-amber-100 text-amber-900 border-amber-300"/);  // warna kuning untuk hanya terisi
  assert.match(src, /status === "needs_manual" \|\| status === "filled_only"\) return <AlertCircle/);  // ikon mengikuti status
  assert.match(src, /const needsManual = isQueueNeedsManual\(q\.status, q\.job_type, fieldsFilled\);/);  // penentu perlu manual dari data
  assert.match(src, /const shown = testMode \|\| needsManual \? "needs_manual" : isFilledBeforeSubmit \? "filled_only" : q\.status;/);  // tampilan memilih status
  assert.match(src, /TONE\[shown\]/);  // warna dari tabel nada
  assert.match(src, /<StatusIcon status=\{shown\} \/>/);  // ikon dari status tampilan
  assert.match(src, /queueDisplayLabel\(q\.status, q\.error_message, q\.job_type, fieldsFilled(, q\.email_test_mode)?\)/);  // label dari fungsi tampilan
  assert.match(src, /\(belum terkirim\)/);  // teks belum terkirim
  // warna hijau tetap hanya milik "completed" yang sungguh selesai (non-apply / non-test-mode)
  assert.match(src, /completed: "bg-green-100 text-green-900 border-green-300"/);  // warna hijau hanya untuk selesai sungguhan
});

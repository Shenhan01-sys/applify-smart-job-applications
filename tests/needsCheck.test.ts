// Menguji src/lib/needsCheck.ts (status "Perlu dicek": agen menunggu kode keamanan lalu waktu habis atau ditolak),
// beserta pemakainya di dashboardStats, agentApplyStatus, boardDnd, dan teks routes/applications.tsx serta worker applyOutcome.ts.
// Jenis: unit + pembaca teks/regex. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk accessor model + assertStringContainsString.
import { test } from "node:test";  // test: satu kasus uji bawaan node:test
import assert from "node:assert/strict";  // assert/strict: pengecekan ketat
import { existsSync, readFileSync } from "node:fs";  // existsSync cek file ada; readFileSync baca teks
import { join } from "node:path";  // join: gabung path
import { fileURLToPath } from "node:url";  // fileURLToPath: ubah URL modul jadi path folder
import {  // konstanta dan fungsi yang diuji dari needsCheck.ts
  NEEDS_CHECK_BOARD_COLUMN,
  NEEDS_CHECK_HEADING,
  NEEDS_CHECK_INTRO,
  NEEDS_CHECK_LABEL,
  NEEDS_CHECK_STEPS,
  boardColumnOf,
  groupForBoard,
  isNeedsCheckApplication,
  isNeedsCheckLog,
} from "../src/lib/needsCheck.ts";
import { groupByStatus, isApplicationSent, summarizeApplications } from "../src/lib/dashboardStats.ts";  // statistik papan: pengelompokan, status terkirim, ringkasan
import { AGENT_CODE_REJECTED_HINT, AGENT_CODE_TIMEOUT_HINT, describeLogOutcome } from "../src/lib/agentApplyStatus.ts";  // teks petunjuk dan penjelas hasil log agen
import { dropIntoSubmittedBlocked } from "../src/lib/boardDnd.ts";  // aturan drag-and-drop papan

// Keputusan Hans 26 November 2026: verdict needs_code (situs meminta kode keamanan lewat email) berarti "Perlu dicek",
// bukan "belum terkirim". Kartunya tampil di kolom "Perlu tindak lanjut", tanpa mengubah status di database.

const here = fileURLToPath(new URL(".", import.meta.url));  // folder file tes ini
const read = (rel: string) => readFileSync(join(here, rel), "utf8");  // helper baca file relatif

const timeoutLog = { log_status: "ready", reason: "code_timeout" };  // log menunggu kode yang kedaluwarsa
const rejectedLog = { log_status: "ready", reason: "code_rejected" };  // log kode ditolak

// Log tunggu kode yang berakhir (waktu habis atau ditolak) dianggap Perlu dicek; log lain bukan.
test("log tunggu kode yang berakhir (code_timeout, code_rejected) = Perlu dicek; log lain bukan", () => {
  assert.equal(isNeedsCheckLog(timeoutLog), true);  // timeout -> ya
  assert.equal(isNeedsCheckLog(rejectedLog), true);  // ditolak -> ya
  assert.equal(isNeedsCheckLog({ log_status: "awaiting_code" }), false, "agen masih menunggu: bukan perlu dicek");  // agen masih menunggu -> bukan
  assert.equal(isNeedsCheckLog({ log_status: "success", reason: "code_timeout" }), false);  // sudah sukses -> bukan
  assert.equal(isNeedsCheckLog({ log_status: "ready", reason: "timeout" }), false);  // alasan lain -> bukan
  assert.equal(isNeedsCheckLog({ ...timeoutLog, manual: true }), false);  // kiriman manual -> bukan
  assert.equal(isNeedsCheckLog(null), false);  // null -> bukan
  assert.equal(isNeedsCheckLog(undefined), false);  // undefined -> bukan
});

// Perlu dicek hanya berlaku untuk lamaran berstatus ready yang percobaan agennya milik draf ini.
test("Perlu dicek hanya untuk lamaran ready dengan percobaan agen miliknya", () => {
  assert.equal(isNeedsCheckApplication({ status: "ready" }, timeoutLog, true), true);  // ready + log milik draf -> ya
  assert.equal(isNeedsCheckApplication({ status: "ready" }, timeoutLog, false), false, "log milik draf lama");  // log milik draf lama -> tidak
  for (const status of ["draft", "submitted", "follow_up", "responded", "closed"]) {  // status lain tidak pernah Perlu dicek
    assert.equal(isNeedsCheckApplication({ status }, timeoutLog, true), false, status);  // tiap status lain -> tidak
  }
  assert.equal(isNeedsCheckApplication(null, timeoutLog, true), false);  // tanpa lamaran -> tidak
});

// Papan: kartu Perlu dicek pindah ke kolom follow_up tanpa mengubah status di database.
test("papan: kartu Perlu dicek ikut kolom follow_up, kartu lain tetap di kolom statusnya", () => {
  const rows = [  // data contoh lima kartu
    { id: "a", status: "ready", check: true },  // a: ready dan perlu dicek
    { id: "b", status: "ready", check: false },  // b: ready biasa
    { id: "c", status: "follow_up", check: false },
    { id: "d", status: "submitted", check: false },
    { id: "e", status: "draft", check: false },
  ];
  const board = groupForBoard(rows, (r) => r.check);  // kelompokkan untuk papan
  assert.deepEqual(board.ready.map((r) => r.id), ["b"]);  // ready hanya b
  assert.deepEqual(board.follow_up.map((r) => r.id), ["c", "a"]);  // follow_up berisi c lalu a
  assert.deepEqual(board.submitted.map((r) => r.id), ["d"]);  // submitted hanya d
  assert.deepEqual(board.draft.map((r) => r.id), ["e"]);  // draft hanya e
  assert.equal(NEEDS_CHECK_BOARD_COLUMN, "follow_up");  // kolom tujuan kartu Perlu dicek
  // Tanpa kartu Perlu dicek, papan sama persis dengan groupByStatus yang dipakai Beranda.
  assert.deepEqual(groupForBoard(rows, () => false), groupByStatus(rows));  // tanpa kartu Perlu dicek, sama dengan pengelompokan biasa
  assert.deepEqual(groupForBoard(null, () => true), groupByStatus(null));  // data kosong sama
  assert.equal(boardColumnOf("ready", true), "follow_up");  // ready+perlu dicek -> kolom follow_up
  assert.equal(boardColumnOf("ready", false), "ready");  // ready biasa -> ready
  assert.equal(boardColumnOf("submitted", true), "submitted");  // submitted tetap
});

// Perlu dicek tidak dihitung terkirim; hitungan Beranda tidak berubah.
test("Perlu dicek tidak dihitung terkirim: status di database tetap ready, hitungan Beranda tidak berubah", () => {
  const apps = [{ status: "ready", submitted_at: null }];  // lamaran ready belum terkirim
  assert.equal(isApplicationSent(apps[0]), false);  // tidak dianggap terkirim
  const stats = summarizeApplications(apps as any);  // ringkas statistik
  assert.equal(stats.sent, 0);  // terkirim 0
  assert.equal(stats.followUp, 0);  // follow_up 0
  // Pengguna juga tidak bisa memindahkannya ke Terkirim (keputusan 25 November 2026 tidak diubah).
  assert.equal(dropIntoSubmittedBlocked("ready", "submitted"), true);  // tidak boleh dijatuhkan ke kolom Terkirim
});

// Teks langkah berikutnya jelas dan tidak menulis "belum terkirim".
test("teks: langkah berikutnya jelas (email, kode di halaman situs, kirim sendiri) dan tidak menulis belum terkirim", () => {
  assert.equal(NEEDS_CHECK_LABEL, "Perlu dicek");  // label tetap
  assert.equal(NEEDS_CHECK_STEPS.length, 3);  // ada tiga langkah
  assert.match(NEEDS_CHECK_STEPS[0], /email/i);  // langkah 1 menyebut email
  assert.match(NEEDS_CHECK_STEPS[0], /kode keamanan/);  // dan kode keamanan
  assert.match(NEEDS_CHECK_STEPS[1], /formulir lowongan/);  // langkah 2 menyebut formulir
  assert.match(NEEDS_CHECK_STEPS[1], /halaman situs/);  // dan halaman situs
  assert.match(NEEDS_CHECK_STEPS[1], /kirim lamarannya sendiri/);  // dan kirim sendiri
  assert.match(NEEDS_CHECK_STEPS[1], /Jalankan agen lagi/);  // dan jalankan agen lagi
  // Tidak menjanjikan tombol "Sudah terkirim": tombol itu dihapus (25 November 2026) dan Terkirim hanya diisi agen atau email.
  assert.match(NEEDS_CHECK_STEPS[2], /Terkirim di Applify hanya diisi oleh agen atau email/);  // langkah 3 menjelaskan sumber status Terkirim
  for (const text of [NEEDS_CHECK_HEADING, NEEDS_CHECK_INTRO, ...NEEDS_CHECK_STEPS, AGENT_CODE_TIMEOUT_HINT, AGENT_CODE_REJECTED_HINT]) {  // semua teks relevan
    assert.doesNotMatch(text, /belum terkirim/i, text);  // tidak boleh memuat belum terkirim
  }
  const timeout = describeLogOutcome({ ...timeoutLog, approval_request_id: "a" } as any);  // hasil log timeout
  const rejected = describeLogOutcome({ ...rejectedLog, approval_request_id: "a" } as any);  // hasil log ditolak
  assert.match(timeout?.label ?? "", /^Perlu dicek/);  // label dimulai Perlu dicek
  assert.match(rejected?.label ?? "", /^Perlu dicek/);  // label sama untuk ditolak
});

// Tes pembaca teks: halaman Lamaran Saya memakai groupForBoard dan menjaga status asli.
test("papan Lamaran Saya memakai groupForBoard dan tidak menulis status follow_up untuk kartu Perlu dicek", () => {
  const page = read("../src/routes/applications.tsx");  // baca source halaman
  assert.match(page, /groupForBoard\(/);  // memakai groupForBoard
  assert.match(page, /data-testid="needs-check-badge"/);  // lencana Perlu dicek ada
  assert.match(page, /data-testid="needs-check-panel"/);  // panel Perlu dicek ada
  // Dijatuhkan di kolom Perlu tindak lanjut dan dipilih di Ubah status: dua jalan yang mengubah status asli dijaga.
  assert.match(page, /move\.status === NEEDS_CHECK_BOARD_COLUMN && needsCheckFor\(dragged\)\) return/);  // jatuhkan ke kolom follow_up diblokir
  assert.match(page, /selectedNeedsCheck && s === NEEDS_CHECK_BOARD_COLUMN/);  // pilihan Ubah status juga diblokir
  // Hitungan terkirim memakai status asli (groupedApps), bukan kolom papan.
  assert.match(page, /const groupedApps: Record<ApplicationStatus, AIApplicationData\[\]> = groupByStatus\(applications\)/);  // hitungan terkirim memakai status asli
});

// Tes lintas repo: worker tidak boleh memindahkan lamaran ke follow_up saat tunggu kode berakhir; dilewati bila repo worker tidak ada.
test("worker: tunggu kode yang berakhir tidak memindahkan lamaran ke follow_up (rank maju saja dan dihitung terkirim)", (t) => {
  const worker = join(here, "..", "..", "worker", "src", "lib", "applyOutcome.ts");  // path file worker di samping frontend
  if (!existsSync(worker)) return t.skip("repo worker tidak ada di samping frontend");  // lewati tes bila tidak ada
  const src = readFileSync(worker, "utf8");  // baca source worker
  assert.match(src, /if \(outcome === "ready" \|\| outcome === "submit_unverified"\) return "ready"/);  // hasil ready tetap ready
  assert.match(src, /perlu dicek\. \$\{CODE_NEEDS_CHECK_STEP\}/);  // pesan memuat langkah Perlu dicek
  assert.doesNotMatch(src, /belum terkirim\. Jalankan agen lagi untuk meminta kode baru/);  // tidak ada pesan lama
});

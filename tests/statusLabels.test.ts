// Menguji src/lib/statusLabels.ts (label Indonesia untuk status persetujuan, lamaran, dan antrean agen; petunjuk antrean; Kedaluwarsa efektif).
// Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk accessor/enum label model.
import { readFileSync } from "node:fs";  // baca file source sebagai teks
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import {  // kamus label dan fungsi pencari label
  APPLICATION_STATUS_LABEL,
  APPROVAL_STATUS_LABEL,
  QUEUE_STATUS_LABEL,
  applicationStatusLabel,
  approvalStatusLabel,
  isQueueActive,
  queueStatusHint,
  queueDisplayLabel,
  isQueueSkipped,
  queueStatusLabel,
  queueTypeLabel, effectiveApprovalStatus } from "../src/lib/statusLabels.ts";

// Setiap status approval, lamaran, dan antrean punya label Indonesia.
test("setiap status approval, lamaran, dan antrean punya label Indonesia", () => {
  for (const k of ["pending", "approved", "rejected", "expired"]) assert.ok(APPROVAL_STATUS_LABEL[k]);  // empat status persetujuan
  for (const k of ["draft", "ready", "submitted", "follow_up", "responded", "closed"]) assert.ok(APPLICATION_STATUS_LABEL[k]);  // enam status lamaran
  for (const k of ["pending", "processing", "completed", "failed"]) assert.ok(QUEUE_STATUS_LABEL[k]);  // empat status antrean
  // tidak ada label yang masih bahasa Inggris mentah
  const all = [APPROVAL_STATUS_LABEL, APPLICATION_STATUS_LABEL, QUEUE_STATUS_LABEL].flatMap((m) => Object.values(m)).join(" | ");  // gabungkan semua label
  assert.doesNotMatch(all, /\b(Pending|Approved|Rejected|Expired|Draft|Ready|Submitted|Follow-up|Responded|Closed|Processing|Completed|Failed)\b/);  // tidak mengandung kata Inggris mentah
});

// Status tidak dikenal tidak membuang kodenya dan tidak melempar.
test("status tidak dikenal tidak membuang kodenya dan tidak melempar", () => {
  assert.equal(approvalStatusLabel("approved"), "Disetujui");  // dikenal: Disetujui
  assert.match(approvalStatusLabel("aneh"), /Status tidak diketahui \(aneh\)/);  // tidak dikenal: kode ikut ditulis
  assert.equal(applicationStatusLabel(null), "Status tidak diketahui");  // null: teks umum
  assert.equal(queueStatusLabel("processing"), "Sedang diproses");  // antrean diproses
  assert.equal(queueTypeLabel("apply"), "Isi formulir lowongan");  // tipe apply
  assert.equal(queueTypeLabel(undefined), "Tugas agen");  // tipe kosong: Tugas agen
});

// Petunjuk antrean: apply selesai berarti berhenti sebelum kirim, bukan terkirim.
test("petunjuk antrean: apply selesai berarti berhenti sebelum kirim, bukan terkirim", () => {
  assert.match(queueStatusHint("completed", "apply"), /sebelum tombol kirim/);  // menyebut sebelum tombol kirim
  assert.doesNotMatch(queueStatusHint("completed", "apply"), /sudah terkirim/i);  // tidak menyebut sudah terkirim
  assert.match(queueStatusHint("failed"), /mencoba lagi/);  // gagal: boleh coba lagi
  assert.equal(queueStatusHint("xyz"), "");  // status asing: kosong
});

// isQueueActive: hanya pending dan processing.
test("isQueueActive: hanya pending dan processing", () => {
  assert.equal(isQueueActive("pending"), true);  // pending aktif
  assert.equal(isQueueActive("processing"), true);  // processing aktif
  for (const s of ["completed", "failed", undefined, null]) assert.equal(isQueueActive(s as any), false);  // selesai, gagal, kosong: tidak aktif
});

// Kedaluwarsa hanya untuk baris yang belum diputuskan; Disetujui dan Ditolak tetap walau waktunya lewat.
test("temuan 22: Kedaluwarsa hanya untuk baris yang belum diputuskan; Disetujui dan Ditolak tetap walau waktunya lewat", () => {
  const now = Date.parse("2026-11-19T16:00:00Z");  // waktu patokan
  const lewat = "2026-11-19T15:05:00Z";  // tenggat sudah lewat
  const belum = "2026-11-19T17:00:00Z";  // tenggat belum lewat
  assert.equal(effectiveApprovalStatus("pending", lewat, now), "expired");  // pending lewat tenggat: expired
  assert.equal(effectiveApprovalStatus("pending", belum, now), "pending");  // pending belum: pending
  assert.equal(effectiveApprovalStatus("approved", lewat, now), "approved");  // approved tetap
  assert.equal(effectiveApprovalStatus("approved", belum, now), "approved");
  assert.equal(effectiveApprovalStatus("rejected", lewat, now), "rejected");  // rejected tetap
  assert.equal(effectiveApprovalStatus("approved", null, now), "approved");  // tanpa tenggat: tetap
  assert.equal(effectiveApprovalStatus("pending", null, now), "pending");
  assert.equal(effectiveApprovalStatus("expired", lewat, now), "expired");
  // label yang tampil di Riwayat: tujuh baris, lima disetujui dan lewat waktu, satu ditolak, satu pending lewat waktu
  const rows = [...Array(5).fill("approved"), "rejected", "pending"].map((status) => approvalStatusLabel(effectiveApprovalStatus(status, lewat, now)));  // hitung label tiap baris
  assert.deepEqual(rows, ["Disetujui", "Disetujui", "Disetujui", "Disetujui", "Disetujui", "Ditolak", "Kedaluwarsa"]);  // lima Disetujui, satu Ditolak, satu Kedaluwarsa
  const src = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8");  // baca source halaman Persetujuan
  // lencana kartu memakai label dari placement; baris yang disetujui tidak pernah Kedaluwarsa hanya karena waktu (tests/approvalTabs.test.ts)
  assert.match(src, /\{placement\.label\}/);  // lencana memakai label dari placement
});

// Teks antarmuka tidak lagi menyebut Job Feed.
test("teks antarmuka tidak lagi menyebut Job Feed", () => {
  for (const rel of ["../src/lib/emailApply.ts", "../src/routes/payment.success.tsx"]) {  // dua file teks
    const src = readFileSync(new URL(rel, import.meta.url), "utf8");  // baca file
    assert.doesNotMatch(src.replace(/^\s*(\*|\/\/).*$/gm, ""), /Job Feed/);  // tanpa komentar tidak ada Job Feed
  }
});

// Antrean: job apply tanpa tautan tampil Dilewati, bukan Gagal.
test("antrean: job apply tanpa tautan tampil Dilewati, bukan Gagal", () => {
  const msg = "Lowongan tidak punya tautan untuk dilamar";  // pesan galat contoh
  assert.equal(isQueueSkipped("failed", msg), true);  // dikenali sebagai dilewati
  assert.equal(queueDisplayLabel("failed", msg), "Dilewati");  // label Dilewati
  assert.match(queueStatusHint("failed", "apply", msg), /tidak punya tautan/);  // petunjuk menyebut tidak punya tautan
  assert.equal(queueDisplayLabel("failed", "timeout"), "Gagal");  // galat lain tetap Gagal
  assert.match(queueStatusHint("completed", "apply"), /peramban server/);  // apply selesai: peramban server
  // Tidak menyuruh pengguna menekan kirim di formulir yang hanya ada di peramban server.
  assert.doesNotMatch(queueStatusHint("completed", "apply"), /kirim sendiri lewat situs|kirim sendiri di situs/i);  // tidak menyuruh kirim sendiri
  assert.match(queueStatusHint("completed", "apply"), /Siap dikirim/);  // menyebut Siap dikirim
});

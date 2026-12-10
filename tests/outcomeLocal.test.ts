// Tes unit + pembaca-source untuk src/lib/outcomeLocal.ts (applyOutcomeLocally), dipakai bersama approvalTabs dan agentEvidence.
// Jalankan: node --test pada file tes ini. Konsep: setelah pengguna menekan 'Sudah terkirim' atau 'Tutup', kartu langsung pindah ke Riwayat tanpa menunggu muat ulang data.
// Fungsi bersifat murni: data lama tidak boleh dimutasi, hasilnya objek baru (pola immutable seperti state React).
// Padanan Laravel: feature test yang memastikan status record berubah dan halaman daftar mengelompokkannya ke tab yang benar.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOutcomeLocally } from "../src/lib/outcomeLocal.ts"; // fungsi yang diuji: menerapkan hasil secara lokal
import { placementContextFromData, splitApprovalTabs } from "../src/lib/approvalTabs.ts"; // dua fungsi pengelompokan kartu ke tab Menunggu atau Riwayat
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembuat fakta log agen, dipakai membuat baris fixture
import type { AgentApplyRow } from "../src/lib/agentApplyStatus.ts";

// UAT-012 (laporan Hans, 3 Des 2026): "Sudah terkirim" berhasil tetapi kartu tetap di Menunggu sampai data log yang lambat
// selesai dimuat. Bentuk baris diambil dari kartu BitHealth production (2 Des): ekstensi melapor submit_unverified, lalu
// pengguna mengonfirmasi.

const NOW = Date.parse("2026-12-03T00:10:00Z"); // waktu tetap untuk tes (tanpa Date.now)
const FUTURE = "2026-12-03T16:46:00Z"; // batas kedaluwarsa persetujuan di masa depan

const unverifiedRow = (): AgentApplyRow => ({ // fixture: baris agen berstatus submit_unverified (klik kirim sudah terjadi tetapi belum terbukti)
  status: "completed", // proses antrean sudah selesai
  queue_job_id: "q1",
  job_type: "extension_apply",
  ...agentLogFacts({ // fakta dihitung dari log mentah
    status: "submit_unverified", // status log: kirim belum terverifikasi
    created_at: "2026-12-02T16:38:36Z",
    details: { channel: "extension", submit_clicked: true, submit_check: { verdict: "uncertain", confirmation_phrase: null } }, // detail log: kanal ekstensi, tombol kirim sudah diklik, putusan tidak pasti
  }),
});

const baseData = (row: AgentApplyRow) => ({ // fixture data halaman Persetujuan
  gmail: null, gmailEmail: null, used: new Set<string>(), jobs: {}, suggestions: {}, agent: { a1: row }, // semua koleksi kosong kecuali baris agen a1
  manual: new Set<string>(), sentAction: {}, jobUrls: {}, testMode: new Set<string>(), attachmentPlans: {},
  sentAttachments: {}, notQueued: {}, agentKnown: true,
}) as any;

const tabOf = (data: any) => // helper: kelompokkan satu persetujuan ke tab
  splitApprovalTabs([{ id: "a1", status: "approved", expires_at: FUTURE }], (a) => placementContextFromData(data, a.id), NOW); // menempatkan kartu a1 lewat konteks dari data

// Tes: sebelum dikonfirmasi, kartu ada di tab Menunggu.
test("UAT-012: kartu submit_unverified ada di Menunggu sebelum konfirmasi", () => {
  const tabs = tabOf(baseData(unverifiedRow())); // data awal
  assert.equal(tabs.pending.length, 1); // satu kartu di Menunggu
  assert.equal(tabs.history.length, 0); // tidak ada di Riwayat
});

// Tes: setelah 'Sudah terkirim', kartu pindah ke Riwayat dengan label konfirmasi pengguna.
test("UAT-012: sesudah Sudah terkirim, kartu langsung pindah ke Riwayat berlabel konfirmasi pengguna", () => {
  const data = applyOutcomeLocally(baseData(unverifiedRow()), "a1", "confirm_sent"); // terapkan hasil confirm_sent untuk a1
  const tabs = tabOf(data);
  assert.equal(tabs.pending.length, 0); // Menunggu menjadi kosong
  assert.equal(tabs.history.length, 1);
  assert.equal(tabs.history[0].placement.stage, "sent"); // tahap kartu: sent
  assert.ok(data.manual.has("a1")); // ditandai manual (konfirmasi pengguna)
});

// Tes: setelah 'Tutup', kartu pindah ke Riwayat berstatus Ditutup.
test("UAT-012: sesudah Tutup, kartu langsung pindah ke Riwayat berstatus Ditutup", () => {
  const tabs = tabOf(applyOutcomeLocally(baseData(unverifiedRow()), "a1", "close"));
  assert.equal(tabs.history.length, 1);
  assert.equal(tabs.history[0].placement.stage, "closed"); // tahap kartu: closed
});

// Tes: aksi lain dan persetujuan lain tidak diubah, dan data asal tidak dimutasi.
test("UAT-012: tindakan lain dan persetujuan lain tidak diubah; data asal tidak dimutasi", () => {
  const data = baseData(unverifiedRow());
  assert.equal(applyOutcomeLocally(data, "a1", "rerun"), data); // aksi rerun tidak ditangani: objek yang sama dikembalikan
  const other = applyOutcomeLocally(data, "zzz", "close");
  assert.equal(other, data); // id lain tidak ditemukan: objek sama
  applyOutcomeLocally(data, "a1", "confirm_sent");
  assert.equal(data.used.has("a1"), false); // data asal tidak boleh berubah
});

// Tes pembaca-source: halaman Persetujuan memanggil applyOutcomeLocally sebelum memuat ulang data dari server.
test("UAT-012: halaman Persetujuan memakai applyOutcomeLocally sebelum memuat ulang", () => {
  const src = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8");
  const handler = src.slice(src.indexOf("const handleOutcomeChanged"), src.indexOf("const handleRejected")); // ambil potongan handler hasil saja
  assert.match(handler, /setEmailData\(\(d\) => applyOutcomeLocally\(d, approvalId, change\)\)/); // wajib: state diperbarui lewat applyOutcomeLocally
  assert.ok(handler.indexOf("applyOutcomeLocally") < handler.indexOf("loadData")); // wajib: pembaruan lokal terjadi sebelum loadData (urutan penting agar kartu tidak 'berkedip')
});

// Tes unit + pembaca-source untuk src/lib/followUp.ts, dashboardStats.ts, services/aiApplicationService.ts, dan halaman applications.
// Jalankan: node --test pada file tes ini. Aturan: tindak lanjut disarankan 4 hari sesudah kirim (sama dengan worker); lencana 'Saatnya tindak lanjut' hanya muncul bila tanggalnya sudah tiba; menandai 'sudah ditindaklanjuti' tidak memindahkan kartu keluar dari Terkirim.
// Padanan Laravel: unit test helper tanggal dan status model, plus arch test pada service.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes terakhir
import {
  FOLLOW_UP_DAYS,
  FOLLOW_UP_DONE_LABEL, // konstanta jumlah hari tindak lanjut
  followUpBadge, // label 'Sudah ditindaklanjuti'
  followUpDueAt, // pembuat lencana tindak lanjut
  nextStatusAfterFollowUpSent,
  showFollowUpDoneBadge, // penentu status sesudah ditandai
} from "../src/lib/followUp.ts";
import { summarizeApplications } from "../src/lib/dashboardStats.ts"; // ringkasan statistik lamaran

// Tes: tindak lanjut 4 hari, sama dengan worker.
test("follow-up: satu nilai, 4 hari (sama dengan worker)", () => {
  assert.equal(FOLLOW_UP_DAYS, 4); // nilai konstanta harus 4
  const from = new Date("2026-11-18T10:00:00.000Z");
  assert.equal(followUpDueAt(from), "2026-11-22T10:00:00.000Z"); // tanggal jatuh tempo empat hari sesudahnya
});

// Tes: tanggal saran yang belum tiba bukan 'Perlu tindak lanjut'.
test("lencana tindak lanjut: tanggal saran belum tiba bukan 'Perlu tindak lanjut' (uji 25 Nov)", () => {
  const now = new Date("2026-11-25T05:30:00.000Z"); // waktu sekarang tetap
  const future = "2026-11-29T05:26:00.000Z";
  const past = "2026-11-24T05:26:00.000Z";
  const b = followUpBadge({ status: "submitted", follow_up_scheduled: future }, now); // lencana untuk tanggal di masa depan
  assert.equal(b?.kind, "scheduled"); // jenis: terjadwal
  assert.match(b!.label, /^Tindak lanjut 29/);
  assert.deepEqual(followUpBadge({ status: "submitted", follow_up_scheduled: past }, now), { kind: "due", label: "Saatnya tindak lanjut" }); // tanggal lewat: saatnya tindak lanjut
  assert.deepEqual(followUpBadge({ status: "follow_up", follow_up_scheduled: future }, now), { kind: "due", label: "Saatnya tindak lanjut" }); // status follow_up: tetap jatuh tempo
  assert.equal(followUpBadge({ status: "submitted", follow_up_scheduled: past, follow_up_sent: true }, now), null); // sudah ditandai terkirim: tidak ada lencana
  assert.equal(followUpBadge({ status: "closed", follow_up_scheduled: past }, now), null); // lamaran ditutup: tidak ada lencana
  assert.equal(followUpBadge({ status: "submitted", follow_up_scheduled: null }, now), null); // tanpa jadwal: tidak ada lencana
  for (const s of ["submitted", "follow_up"]) {
    const x = followUpBadge({ status: s, follow_up_scheduled: past }, now); // kedua status tidak memakai kata kolom 'Perlu tindak lanjut'
    assert.doesNotMatch(x?.label ?? "", /Perlu tindak lanjut/, "kata kolom tidak dipakai lencana");
  }
});

// Tes: Sudah Kutindaklanjuti menjaga kartu di Terkirim dan mengeluarkannya dari Perlu tindak lanjut.
test("UX-P7-02: Sudah Kutindaklanjuti menjaga kartu tetap di Terkirim dan mengeluarkannya dari Perlu tindak lanjut", () => {
  assert.equal(nextStatusAfterFollowUpSent("submitted"), "submitted"); // submitted tetap submitted
  assert.equal(nextStatusAfterFollowUpSent("follow_up"), "submitted"); // follow_up kembali ke submitted
  assert.equal(nextStatusAfterFollowUpSent("responded"), "responded");
  assert.equal(nextStatusAfterFollowUpSent("closed"), "closed");

  // Kartu yang ditandai sudah ditindaklanjuti tidak lagi masuk hitungan followUp di ringkasan.
  const afterMark = [ // dua kartu yang sudah ditindaklanjuti
    { status: nextStatusAfterFollowUpSent("submitted"), follow_up_sent: true },
    { status: nextStatusAfterFollowUpSent("follow_up"), follow_up_sent: true },
  ];
  const stats = summarizeApplications(afterMark); // hitung ringkasan
  assert.equal(stats.followUp, 0); // tidak lagi dihitung perlu tindak lanjut
  assert.equal(stats.sent, 2); // keduanya dihitung terkirim

  assert.equal(FOLLOW_UP_DONE_LABEL, "Sudah ditindaklanjuti");
  assert.equal(showFollowUpDoneBadge({ status: "submitted", follow_up_sent: true }), true); // lencana 'sudah ditindaklanjuti' tampil untuk submitted
  assert.equal(showFollowUpDoneBadge({ status: "submitted", follow_up_sent: false }), false);
  assert.equal(showFollowUpDoneBadge({ status: "closed", follow_up_sent: true }), false);

  // Pastikan kabel layanan dan halaman tidak lagi memindahkan submitted -> follow_up.
  const svc = readFileSync(new URL("../src/services/aiApplicationService.ts", import.meta.url), "utf8"); // source layanan lamaran
  const markBlock = svc.slice(svc.indexOf("async markFollowUpSent"), svc.indexOf("async deleteApplication")); // ambil potongan fungsi markFollowUpSent saja
  assert.doesNotMatch(markBlock, /update\(\{\s*status:\s*"follow_up"/); // dilarang: mengubah status menjadi follow_up
  assert.match(markBlock, /update\(\{\s*status:\s*"submitted"/); // wajib: update status ke submitted
  assert.match(markBlock, /\.eq\("status",\s*"follow_up"\)/);

  const page = readFileSync(new URL("../src/routes/applications.tsx", import.meta.url), "utf8"); // source halaman lamaran
  assert.match(page, /nextStatusAfterFollowUpSent\(a\.status\)/); // wajib: memakai helper status berikutnya
  assert.doesNotMatch(page, /a\.status === "submitted" \? "follow_up"/); // dilarang: logika lama
});

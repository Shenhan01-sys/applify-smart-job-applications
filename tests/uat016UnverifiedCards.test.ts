// Menguji kartu Persetujuan berstatus "Perlu dicek, kirim belum terkonfirmasi" yang menumpuk: batas umur (3 hari sesudah kedaluwarsa), keterangan tanggal,
// teks CAPTCHA yang jujur, dan hitungan Beranda. Sumber: src/lib/agentApplyRows.ts, agentApplyStatus.ts, approvalTabs.ts, approvalExpiry.ts,
// outcomeActions.ts, selfFillActions.ts, dashboardUrgent.ts, serta teks routes/approvals.tsx. Jenis: unit dengan fixture JSON + pembaca teks.
// Padanan Laravel: PHPUnit dengan data provider dari file JSON (seeder tetap), plus assertStringContainsString untuk view.
import { readFileSync } from "node:fs";  // baca file fixture
import test from "node:test";  // test bawaan node:test
import assert from "node:assert/strict";  // assert/strict
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";  // penyusun baris agen dari antrean dan log
import { AGENT_UNVERIFIED_CAPTCHA_HINT, AGENT_UNVERIFIED_HINT, describeAgentApply, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts";  // teks petunjuk, tipe baris agen, dan penjelas
import {
  EXPIRED_UNVERIFIED_LABEL,
  UNVERIFIED_AGE_OUT_MS,
  isAgedUnverified,
  placeApproval,
  splitApprovalTabs,
} from "../src/lib/approvalTabs.ts";  // penempatan kartu: tab Menunggu atau Riwayat
import { approvalExpiryNote } from "../src/lib/approvalExpiry.ts";  // keterangan masa berlaku persetujuan
import { OUTCOME_INTRO, offersOutcomeChoice, outcomeIntroKind } from "../src/lib/outcomeActions.ts";  // teks pengantar pilihan hasil
import { cardActions } from "../src/lib/selfFillActions.ts";  // tindakan yang tersedia per kartu
import { urgentFieldForStage } from "../src/lib/dashboardUrgent.ts";  // penentu hitungan yang perlu perhatian di Beranda

// STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
//
// UAT-016 bagian (c): empat kartu /approvals production (Ajaib Backend Engineer - Money, Ajaia Junior AI Engineer, Techconnect.id AI Platform
// Engineer, Amar Bank Senior Product Designer) menumpuk sejak 29 November di "Perlu dicek, kirim belum terkonfirmasi", dengan masa berlaku yang
// sudah lewat tetapi tertulis "Berlaku sampai", dan baris Beranda "4 lamaran perlu dicek" yang tidak pernah turun. Kartu seperti ini sengaja
// tidak ditutup saat kedaluwarsa (Hans, 26 November 2026), jadi yang diperbaiki: batas umur (3 hari sesudah kedaluwarsa, pindah ke Riwayat dengan
// tiga tindakan yang sama), keterangan tanggal, teks yang jujur untuk CAPTCHA, dan pengantar yang tidak menyebut "agen tidak mengirim apa pun".
// Fixture: baris production asli (SELECT baca saja) tests/fixtures/uat016-unverified-cards.json.

const fx = JSON.parse(readFileSync(new URL("./fixtures/uat016-unverified-cards.json", import.meta.url), "utf8"));  // fixture: empat kartu nyata hasil pembacaan produksi (baca saja)
const QUERIED = Date.parse(fx.queried_at);  // waktu pembacaan data sebagai patokan "sekarang"
const DAY = 24 * 60 * 60 * 1000;  // satu hari dalam milidetik

interface Card {  // bentuk satu kartu di fixture
  name: string;
  approval: { id: string; status: string; expires_at: string };
  job: { external_url: string };
  queue: Array<Record<string, any>>;
  claim: { channel: string; state: string };
  logs: Array<{ status: string; created_at: string; details: Record<string, any> }>;
}
const cards: Card[] = fx.cards;  // daftar kartu dari fixture

// Membentuk baris agen seperti halaman Persetujuan: antrean + log worker + log ekstensi + status klaim.
/** Baris agen yang dipakai layar, dibentuk seperti loadEmailApplyData: antrean + log worker + log ekstensi + status klaim. */
function rowOf(card: Card): AgentApplyRow {
  const id = card.approval.id;  // id persetujuan
  const queueRows = card.queue.map((q) => ({ ...q, scheduled_at: q.created_at, payload: { approval_request_id: id } }));  // baris antrean dengan payload id persetujuan
  const logs = card.logs.map((l) => ({ ...l, action: "apply" }));  // log ditandai aksi apply
  const row = buildAgentApplyRows(queueRows, logs.filter((l) => l.details.queue_job_id), logs.filter((l) => l.details.channel === "extension"))[id];  // susun baris agen
  assert.ok(row, card.name);  // baris harus ada
  return { ...row, claim_state: card.claim.state as AgentApplyRow["claim_state"], claim_channel: card.claim.channel as "worker" | "extension" };  // tambahkan status klaim dan kanal
}

// Helper: tempatkan kartu pada waktu tertentu memakai placeApproval.
const place = (card: Card, now: number, row = rowOf(card)) =>
  placeApproval(card.approval, { agent: row, agentKnown: true, now });  // panggil penentu tab dan tahap

// Data nyata: keempat kartu adalah log submit_unverified yang sudah selesai dikerjakan agen.
test("data nyata: keempat kartu terbaca sebagai log submit_unverified yang sudah selesai dikerjakan agen (bukan sedang bekerja)", () => {
  assert.equal(cards.length, 4);  // ada empat kartu
  for (const card of cards) {  // ulangi tiap kartu
    const row = rowOf(card);  // bentuk baris agen
    assert.equal(row.log_status, "submit_unverified", card.name);  // log_status submit_unverified
    assert.equal(row.status, "completed", card.name);  // status antrean selesai
    assert.equal(describeAgentApply(row, QUERIED).tone, "unverified", card.name);  // nada tampilan unverified
  }
});

// Empat hari sesudah kedaluwarsa: keempatnya pindah ke Riwayat dan tidak ada lagi di Menunggu.
test("4 Des 2026 (4 hari sesudah kedaluwarsa): keempatnya pindah ke Riwayat 'Kedaluwarsa, kirim belum terkonfirmasi' dan tidak ada lagi di Menunggu", () => {
  for (const card of cards) {  // tiap kartu
    const placed = place(card, QUERIED);  // tempatkan pada waktu pembacaan
    assert.equal(placed.tab, "history", card.name);  // tab Riwayat
    assert.equal(placed.stage, "expired", card.name);  // tahap expired
    assert.equal(placed.label, EXPIRED_UNVERIFIED_LABEL, card.name);  // label Kedaluwarsa belum terkonfirmasi
    assert.equal(isAgedUnverified(placed, rowOf(card)), true, card.name);  // tergolong tua
  }
  const tabs = splitApprovalTabs(cards.map((c) => c.approval), (a) => ({ agent: rowOf(cards.find((c) => c.approval.id === a.id)!), agentKnown: true }), QUERIED);  // pisahkan semua kartu menjadi tab
  assert.equal(tabs.pending.length, 0);  // Menunggu kosong
  assert.equal(tabs.history.length, 4);  // Riwayat berisi empat
});

// Sebelum batas (sehari sesudah kedaluwarsa): kartu tetap di Menunggu sebagai Perlu dicek.
test("sebelum batas (1 Des 2026, sehari sesudah kedaluwarsa): tetap di Menunggu 'Perlu dicek' seperti keputusan 26 November", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");  // 1 Desember 2026
  for (const card of cards) {  // tiap kartu
    const placed = place(card, now);  // tempatkan
    assert.equal(placed.tab, "pending", card.name);  // tab Menunggu
    assert.equal(placed.stage, "unverified", card.name);  // tahap unverified
    assert.equal(isAgedUnverified(placed, rowOf(card)), false, card.name);  // belum dianggap tua
  }
});

// Batas: tepat 3 hari masih Menunggu, lebih dari itu Riwayat.
test("batas: tepat 3 hari sesudah expires_at masih Menunggu (kasus Binance 26 November), lebih dari itu Riwayat", () => {
  const card = cards[0];  // ambil kartu pertama
  const exp = Date.parse(card.approval.expires_at);  // waktu kedaluwarsa
  assert.equal(UNVERIFIED_AGE_OUT_MS, 3 * DAY);  // konstanta batas 3 hari
  assert.equal(place(card, exp + UNVERIFIED_AGE_OUT_MS - 1).tab, "pending");  // sedikit sebelum batas: Menunggu
  assert.equal(place(card, exp + UNVERIFIED_AGE_OUT_MS).tab, "pending");  // tepat di batas: Menunggu
  assert.equal(place(card, exp + UNVERIFIED_AGE_OUT_MS + 1).tab, "history");  // satu milidetik lewat batas: Riwayat
});

// Tiga tindakan (sudah terkirim, ulangi, buka formulir) plus Tutup tetap ada sebelum dan sesudah pindah.
test("tiga tindakan tetap ada sebelum dan sesudah pindah: Sudah terkirim, Belum terkirim ulangi, Buka formulir lowongan (portal), Tutup", () => {
  for (const card of cards) {  // tiap kartu
    for (const now of [Date.parse("2026-12-01T00:00:00Z"), QUERIED]) {  // dua waktu: sebelum dan sesudah pindah
      const row = rowOf(card);  // baris agen kartu
      const placed = place(card, now, row);  // penempatan
      const actions = cardActions({ stage: placed.stage, approvalStatus: "approved", row, jobUrl: card.job.external_url, platform: card.approval.platform, now });  // hitung tombol yang tersedia
      for (const needed of ["confirm_sent", "retry_fresh", "open_form", "close"]) {  // tindakan wajib
        assert.ok(actions.includes(needed as never), `${card.name} @${new Date(now).toISOString()}: ${needed} ada di ${actions.join(",")}`);  // tiap tindakan wajib ada
      }
      assert.equal(actions.includes("reapply"), false, "tidak mengajak ajukan lagi dari Lowongan sebelum pengguna mengecek (risiko kirim ganda)");  // tidak ada ajakan lamar ulang (risiko kirim ganda)
      assert.equal(offersOutcomeChoice({ stage: placed.stage, approvalStatus: "approved", row, now }), true, "pengantar tiga pilihan tampil");  // pengantar tiga pilihan tampil
    }
  }
});

// Pengantar jujur: kartu lama bilang hasil tidak pasti; CAPTCHA tidak menebak.
test("pengantar jujur: kartu lama menyebut hasil tidak pasti, CAPTCHA tidak menebak, tidak menulis 'agen tidak mengirim apa pun'", () => {
  const [ajaib, ajaia] = cards;  // dua kartu pertama
  assert.equal(outcomeIntroKind("unverified", rowOf(ajaib)), "unverified_captcha");  // kartu CAPTCHA
  assert.equal(outcomeIntroKind("unverified", rowOf(ajaia)), "unverified");  // kartu biasa
  for (const card of cards) assert.equal(outcomeIntroKind("expired", rowOf(card)), "unverified_old", card.name);  // Riwayat: pengantar kartu lama
  for (const text of Object.values(OUTCOME_INTRO)) assert.ok(text.length > 40);  // semua teks pengantar cukup panjang
  assert.match(OUTCOME_INTRO.unverified_old, /mungkin sudah terkirim, mungkin juga belum/);  // menyebut mungkin sudah terkirim
  assert.doesNotMatch(OUTCOME_INTRO.unverified_old, /tidak punya bukti lamaran terkirim|tidak mengirim/);  // tidak menyatakan tidak terkirim
  assert.doesNotMatch(OUTCOME_INTRO.unverified_captcha, /kemungkinan besar belum/);  // CAPTCHA tidak menebak belum terkirim
  assert.match(OUTCOME_INTRO.unverified_captcha, /CAPTCHA/);  // CAPTCHA disebut
  // Kartu Riwayat lain (kedaluwarsa tanpa kirim) tetap memakai pengantar lama.
  assert.equal(outcomeIntroKind("expired", { status: "completed", log_status: "incomplete" } as AgentApplyRow), "expired");  // kedaluwarsa tanpa kirim memakai pengantar lama
});

// Teks status: CAPTCHA memakai petunjuk CAPTCHA; tiga kartu lain petunjuk umum.
test("teks status: CAPTCHA (Ajaib) memakai petunjuk CAPTCHA, tiga kartu lain petunjuk umum", () => {
  const hints = cards.map((c) => describeAgentApply(rowOf(c), QUERIED).hint);  // petunjuk tiap kartu
  assert.equal(hints[0], AGENT_UNVERIFIED_CAPTCHA_HINT);  // kartu pertama CAPTCHA
  assert.deepEqual(hints.slice(1), [AGENT_UNVERIFIED_HINT, AGENT_UNVERIFIED_HINT, AGENT_UNVERIFIED_HINT]);  // tiga lainnya petunjuk umum
  assert.doesNotMatch(AGENT_UNVERIFIED_CAPTCHA_HINT, /kemungkinan besar belum/);  // tidak menebak belum terkirim
  assert.match(AGENT_UNVERIFIED_CAPTCHA_HINT, /bisa saja sudah terkirim/);  // menyebut bisa saja sudah terkirim
});

// Yang tidak boleh ikut pindah: tugas berjalan, klaim terkunci, log lain, persetujuan yang ditutup pengguna.
test("yang tidak boleh ikut pindah: tugas masih berjalan, klaim terkunci, log lain, persetujuan yang ditutup atau diganti pengguna", () => {
  const card = cards[1];  // kartu kedua
  const now = QUERIED;  // waktu pembacaan
  // tugas ekstensi baru (processing, heartbeat segar): masih bekerja
  const busy = { ...rowOf(card), status: "processing", heartbeat_at: new Date(now - 60_000).toISOString(), queue_created_at: new Date(now - 120_000).toISOString() } as AgentApplyRow;  // tugas ekstensi sedang diproses dengan detak jantung baru
  assert.notEqual(place(card, now, busy).label, EXPIRED_UNVERIFIED_LABEL);  // tidak diberi label kedaluwarsa
  // klaim terkunci punya jalan pulih sendiri
  const locked = { ...rowOf(card), claim_state: "locked_stuck" } as AgentApplyRow;  // klaim terkunci macet
  assert.equal(place(card, now, locked).stage, "unverified");  // tetap unverified
  // log sukses mengalahkan
  assert.equal(placeApproval(card.approval, { agent: rowOf(card), sent: true, agentKnown: true, now }).stage, "sent");  // log sukses mengalahkan
  // pernyataan pengguna mengalahkan
  assert.equal(place(card, now, { ...rowOf(card), claim_state: "closed" } as AgentApplyRow).stage, "closed");  // pengguna menutup -> closed
  assert.equal(place(card, now, { ...rowOf(card), claim_state: "abandoned" } as AgentApplyRow).stage, "replaced");  // pengguna menggantikan -> replaced
  // log lain (bukan submit_unverified) di persetujuan yang sama kedaluwarsanya tidak memakai label ini
  const incomplete = { ...rowOf(card), log_status: "incomplete", reason: "partly_filled" } as AgentApplyRow;  // log lain (belum lengkap)
  assert.notEqual(place(card, now, incomplete).label, EXPIRED_UNVERIFIED_LABEL);  // tidak diberi label ini
});

// Hitungan Beranda: kartu yang sudah pindah tidak lagi dihitung perlu dicek.
test("Beranda: kartu yang sudah pindah tidak lagi dihitung 'perlu dicek', sebelum pindah dihitung", () => {
  const card = cards[2];  // kartu ketiga
  const row = rowOf(card);  // baris agen
  const before = place(card, Date.parse("2026-12-01T00:00:00Z"), row);  // penempatan sebelum pindah
  const after = place(card, QUERIED, row);  // penempatan sesudah pindah
  assert.equal(urgentFieldForStage(before.stage, row, Date.parse("2026-12-01T00:00:00Z")), "unverifiedCount");  // sebelum: dihitung
  assert.equal(urgentFieldForStage(after.stage, row, QUERIED), null);  // sesudah: tidak dihitung
});

// Keterangan masa berlaku: lewat = Masa berlaku habis; akan datang = Berlaku sampai; rusak = tidak tampil.
test("keterangan masa berlaku: tanggal lewat ditulis 'Masa berlaku habis', yang akan datang 'Berlaku sampai', rusak tidak tampil", () => {
  const exp = cards[0].approval.expires_at;  // tanggal kedaluwarsa kartu
  assert.match(approvalExpiryNote(exp, QUERIED) ?? "", /^Masa berlaku habis /);  // sudah lewat
  assert.match(approvalExpiryNote(exp, Date.parse(exp) - 1000) ?? "", /^Berlaku sampai /);  // belum lewat
  assert.equal(approvalExpiryNote("bukan tanggal", QUERIED), null);  // teks bukan tanggal -> null
  assert.equal(approvalExpiryNote(null, QUERIED), null);  // null -> null
  assert.equal(approvalExpiryNote(undefined, QUERIED), null);  // undefined -> null
});

// Tes pembaca teks: halaman Persetujuan memakai penjaga ini.
test("halaman Persetujuan memakai penjaganya: kartu lama bukan 'expired' penuh, dan keterangan tanggal dari approvalExpiryNote", () => {
  const src = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8");  // baca source halaman
  assert.match(src, /const agedUnverified = approved && isAgedUnverified\(placement, emailData\.agent\[request\.id\]\);/);  // tandai kartu tua lewat isAgedUnverified
  assert.match(src, /const expired = approved && placement\.stage === 'expired' && !agedUnverified;/);  // expired penuh tidak berlaku untuk kartu tua
  assert.match(src, /approvalExpiryNote\(request\.expires_at\)/);  // keterangan tanggal dari approvalExpiryNote
  assert.doesNotMatch(src, /Berlaku sampai \{new Date\(request\.expires_at\)/);  // tidak ada format tanggal lama
});

import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
import { AGENT_UNVERIFIED_CAPTCHA_HINT, AGENT_UNVERIFIED_HINT, describeAgentApply, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts";
import {
  EXPIRED_UNVERIFIED_LABEL,
  UNVERIFIED_AGE_OUT_MS,
  isAgedUnverified,
  placeApproval,
  splitApprovalTabs,
} from "../src/lib/approvalTabs.ts";
import { approvalExpiryNote } from "../src/lib/approvalExpiry.ts";
import { OUTCOME_INTRO, offersOutcomeChoice, outcomeIntroKind } from "../src/lib/outcomeActions.ts";
import { cardActions } from "../src/lib/selfFillActions.ts";
import { urgentFieldForStage } from "../src/lib/dashboardUrgent.ts";

// STATUS UAT-016: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat016UnverifiedCards.test.ts) | E2E BELUM
//
// UAT-016 bagian (c): empat kartu /approvals production (Ajaib Backend Engineer - Money, Ajaia Junior AI Engineer, Techconnect.id AI Platform
// Engineer, Amar Bank Senior Product Designer) menumpuk sejak 29 November di "Perlu dicek, kirim belum terkonfirmasi", dengan masa berlaku yang
// sudah lewat tetapi tertulis "Berlaku sampai", dan baris Beranda "4 lamaran perlu dicek" yang tidak pernah turun. Kartu seperti ini sengaja
// tidak ditutup saat kedaluwarsa (Hans, 26 November 2026), jadi yang diperbaiki: batas umur (3 hari sesudah kedaluwarsa, pindah ke Riwayat dengan
// tiga tindakan yang sama), keterangan tanggal, teks yang jujur untuk CAPTCHA, dan pengantar yang tidak menyebut "agen tidak mengirim apa pun".
// Fixture: baris production asli (SELECT baca saja) tests/fixtures/uat016-unverified-cards.json.

const fx = JSON.parse(readFileSync(new URL("./fixtures/uat016-unverified-cards.json", import.meta.url), "utf8"));
const QUERIED = Date.parse(fx.queried_at);
const DAY = 24 * 60 * 60 * 1000;

interface Card {
  name: string;
  approval: { id: string; status: string; expires_at: string };
  job: { external_url: string };
  queue: Array<Record<string, any>>;
  claim: { channel: string; state: string };
  logs: Array<{ status: string; created_at: string; details: Record<string, any> }>;
}
const cards: Card[] = fx.cards;

/** Baris agen yang dipakai layar, dibentuk seperti loadEmailApplyData: antrean + log worker + log ekstensi + status klaim. */
function rowOf(card: Card): AgentApplyRow {
  const id = card.approval.id;
  const queueRows = card.queue.map((q) => ({ ...q, scheduled_at: q.created_at, payload: { approval_request_id: id } }));
  const logs = card.logs.map((l) => ({ ...l, action: "apply" }));
  const row = buildAgentApplyRows(queueRows, logs.filter((l) => l.details.queue_job_id), logs.filter((l) => l.details.channel === "extension"))[id];
  assert.ok(row, card.name);
  return { ...row, claim_state: card.claim.state as AgentApplyRow["claim_state"], claim_channel: card.claim.channel as "worker" | "extension" };
}

const place = (card: Card, now: number, row = rowOf(card)) =>
  placeApproval(card.approval, { agent: row, agentKnown: true, now });

test("data nyata: keempat kartu terbaca sebagai log submit_unverified yang sudah selesai dikerjakan agen (bukan sedang bekerja)", () => {
  assert.equal(cards.length, 4);
  for (const card of cards) {
    const row = rowOf(card);
    assert.equal(row.log_status, "submit_unverified", card.name);
    assert.equal(row.status, "completed", card.name);
    assert.equal(describeAgentApply(row, QUERIED).tone, "unverified", card.name);
  }
});

test("4 Des 2026 (4 hari sesudah kedaluwarsa): keempatnya pindah ke Riwayat 'Kedaluwarsa, kirim belum terkonfirmasi' dan tidak ada lagi di Menunggu", () => {
  for (const card of cards) {
    const placed = place(card, QUERIED);
    assert.equal(placed.tab, "history", card.name);
    assert.equal(placed.stage, "expired", card.name);
    assert.equal(placed.label, EXPIRED_UNVERIFIED_LABEL, card.name);
    assert.equal(isAgedUnverified(placed, rowOf(card)), true, card.name);
  }
  const tabs = splitApprovalTabs(cards.map((c) => c.approval), (a) => ({ agent: rowOf(cards.find((c) => c.approval.id === a.id)!), agentKnown: true }), QUERIED);
  assert.equal(tabs.pending.length, 0);
  assert.equal(tabs.history.length, 4);
});

test("sebelum batas (1 Des 2026, sehari sesudah kedaluwarsa): tetap di Menunggu 'Perlu dicek' seperti keputusan 26 November", () => {
  const now = Date.parse("2026-12-01T00:00:00Z");
  for (const card of cards) {
    const placed = place(card, now);
    assert.equal(placed.tab, "pending", card.name);
    assert.equal(placed.stage, "unverified", card.name);
    assert.equal(isAgedUnverified(placed, rowOf(card)), false, card.name);
  }
});

test("batas: tepat 3 hari sesudah expires_at masih Menunggu (kasus Binance 26 November), lebih dari itu Riwayat", () => {
  const card = cards[0];
  const exp = Date.parse(card.approval.expires_at);
  assert.equal(UNVERIFIED_AGE_OUT_MS, 3 * DAY);
  assert.equal(place(card, exp + UNVERIFIED_AGE_OUT_MS - 1).tab, "pending");
  assert.equal(place(card, exp + UNVERIFIED_AGE_OUT_MS).tab, "pending");
  assert.equal(place(card, exp + UNVERIFIED_AGE_OUT_MS + 1).tab, "history");
});

test("tiga tindakan tetap ada sebelum dan sesudah pindah: Sudah terkirim, Belum terkirim ulangi, Buka formulir lowongan (portal), Tutup", () => {
  for (const card of cards) {
    for (const now of [Date.parse("2026-12-01T00:00:00Z"), QUERIED]) {
      const row = rowOf(card);
      const placed = place(card, now, row);
      const actions = cardActions({ stage: placed.stage, approvalStatus: "approved", row, jobUrl: card.job.external_url, platform: card.approval.platform, now });
      for (const needed of ["confirm_sent", "retry_fresh", "open_form", "close"]) {
        assert.ok(actions.includes(needed as never), `${card.name} @${new Date(now).toISOString()}: ${needed} ada di ${actions.join(",")}`);
      }
      assert.equal(actions.includes("reapply"), false, "tidak mengajak ajukan lagi dari Lowongan sebelum pengguna mengecek (risiko kirim ganda)");
      assert.equal(offersOutcomeChoice({ stage: placed.stage, approvalStatus: "approved", row, now }), true, "pengantar tiga pilihan tampil");
    }
  }
});

test("pengantar jujur: kartu lama menyebut hasil tidak pasti, CAPTCHA tidak menebak, tidak menulis 'agen tidak mengirim apa pun'", () => {
  const [ajaib, ajaia] = cards;
  assert.equal(outcomeIntroKind("unverified", rowOf(ajaib)), "unverified_captcha");
  assert.equal(outcomeIntroKind("unverified", rowOf(ajaia)), "unverified");
  for (const card of cards) assert.equal(outcomeIntroKind("expired", rowOf(card)), "unverified_old", card.name);
  for (const text of Object.values(OUTCOME_INTRO)) assert.ok(text.length > 40);
  assert.match(OUTCOME_INTRO.unverified_old, /mungkin sudah terkirim, mungkin juga belum/);
  assert.doesNotMatch(OUTCOME_INTRO.unverified_old, /tidak punya bukti lamaran terkirim|tidak mengirim/);
  assert.doesNotMatch(OUTCOME_INTRO.unverified_captcha, /kemungkinan besar belum/);
  assert.match(OUTCOME_INTRO.unverified_captcha, /CAPTCHA/);
  // Kartu Riwayat lain (kedaluwarsa tanpa kirim) tetap memakai pengantar lama.
  assert.equal(outcomeIntroKind("expired", { status: "completed", log_status: "incomplete" } as AgentApplyRow), "expired");
});

test("teks status: CAPTCHA (Ajaib) memakai petunjuk CAPTCHA, tiga kartu lain petunjuk umum", () => {
  const hints = cards.map((c) => describeAgentApply(rowOf(c), QUERIED).hint);
  assert.equal(hints[0], AGENT_UNVERIFIED_CAPTCHA_HINT);
  assert.deepEqual(hints.slice(1), [AGENT_UNVERIFIED_HINT, AGENT_UNVERIFIED_HINT, AGENT_UNVERIFIED_HINT]);
  assert.doesNotMatch(AGENT_UNVERIFIED_CAPTCHA_HINT, /kemungkinan besar belum/);
  assert.match(AGENT_UNVERIFIED_CAPTCHA_HINT, /bisa saja sudah terkirim/);
});

test("yang tidak boleh ikut pindah: tugas masih berjalan, klaim terkunci, log lain, persetujuan yang ditutup atau diganti pengguna", () => {
  const card = cards[1];
  const now = QUERIED;
  // tugas ekstensi baru (processing, heartbeat segar): masih bekerja
  const busy = { ...rowOf(card), status: "processing", heartbeat_at: new Date(now - 60_000).toISOString(), queue_created_at: new Date(now - 120_000).toISOString() } as AgentApplyRow;
  assert.notEqual(place(card, now, busy).label, EXPIRED_UNVERIFIED_LABEL);
  // klaim terkunci punya jalan pulih sendiri
  const locked = { ...rowOf(card), claim_state: "locked_stuck" } as AgentApplyRow;
  assert.equal(place(card, now, locked).stage, "unverified");
  // log sukses mengalahkan
  assert.equal(placeApproval(card.approval, { agent: rowOf(card), sent: true, agentKnown: true, now }).stage, "sent");
  // pernyataan pengguna mengalahkan
  assert.equal(place(card, now, { ...rowOf(card), claim_state: "closed" } as AgentApplyRow).stage, "closed");
  assert.equal(place(card, now, { ...rowOf(card), claim_state: "abandoned" } as AgentApplyRow).stage, "replaced");
  // log lain (bukan submit_unverified) di persetujuan yang sama kedaluwarsanya tidak memakai label ini
  const incomplete = { ...rowOf(card), log_status: "incomplete", reason: "partly_filled" } as AgentApplyRow;
  assert.notEqual(place(card, now, incomplete).label, EXPIRED_UNVERIFIED_LABEL);
});

test("Beranda: kartu yang sudah pindah tidak lagi dihitung 'perlu dicek', sebelum pindah dihitung", () => {
  const card = cards[2];
  const row = rowOf(card);
  const before = place(card, Date.parse("2026-12-01T00:00:00Z"), row);
  const after = place(card, QUERIED, row);
  assert.equal(urgentFieldForStage(before.stage, row, Date.parse("2026-12-01T00:00:00Z")), "unverifiedCount");
  assert.equal(urgentFieldForStage(after.stage, row, QUERIED), null);
});

test("keterangan masa berlaku: tanggal lewat ditulis 'Masa berlaku habis', yang akan datang 'Berlaku sampai', rusak tidak tampil", () => {
  const exp = cards[0].approval.expires_at;
  assert.match(approvalExpiryNote(exp, QUERIED) ?? "", /^Masa berlaku habis /);
  assert.match(approvalExpiryNote(exp, Date.parse(exp) - 1000) ?? "", /^Berlaku sampai /);
  assert.equal(approvalExpiryNote("bukan tanggal", QUERIED), null);
  assert.equal(approvalExpiryNote(null, QUERIED), null);
  assert.equal(approvalExpiryNote(undefined, QUERIED), null);
});

test("halaman Persetujuan memakai penjaganya: kartu lama bukan 'expired' penuh, dan keterangan tanggal dari approvalExpiryNote", () => {
  const src = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8");
  assert.match(src, /const agedUnverified = approved && isAgedUnverified\(placement, emailData\.agent\[request\.id\]\);/);
  assert.match(src, /const expired = approved && placement\.stage === 'expired' && !agedUnverified;/);
  assert.match(src, /approvalExpiryNote\(request\.expires_at\)/);
  assert.doesNotMatch(src, /Berlaku sampai \{new Date\(request\.expires_at\)/);
});

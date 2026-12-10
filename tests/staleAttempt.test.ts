// Tes unit + pembaca-source untuk src/lib/staleAttempt.ts (staleAttemptNote), agentApplyStatus.ts, dashboardStats.ts, dan jendela detail Lamaran Saya.
// Jalankan: node --test pada file tes ini. Aturan: bila lamaran sudah terkirim lewat jalur lain, percobaan agen yang berhenti sebelum kirim tidak boleh tampil sebagai 'bukti dari agen', tetapi sebagai catatan percobaan lama.
// Padanan Laravel: unit test view model catatan status plus arch test pada Blade.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembaca fakta log agen
import { SENT_STALE_ATTEMPT_HINT, describeLogOutcome, describeSentApproval } from "../src/lib/agentApplyStatus.ts"; // catatan dan label tampilan status agen
import { STALE_ATTEMPT_EXPIRED_HINT, STALE_ATTEMPT_LABEL, staleAttemptNote } from "../src/lib/staleAttempt.ts"; // teks dan penentu catatan percobaan lama
import { isApplicationSent } from "../src/lib/dashboardStats.ts"; // penentu apakah lamaran sudah terkirim

/**
 * Kasus GoToGroup (Data Scientist Intern, 26 November 2026): lamaran terkirim lewat email, tetapi jendela detail Lamaran
 * Saya masih menampilkan blok "Bukti dari agen" berisi 10 isian dari percobaan agen yang berhenti sebelum kirim.
 * Aturannya sama dengan kartu Terkirim di Persetujuan (describeSentApproval): percobaan lama yang berhenti sebelum
 * kirim tidak berlaku lagi dan tidak boleh terbaca sebagai bukti kirim oleh agen.
 */

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const at = "2026-11-26T10:00:00Z"; // waktu tetap agar tes deterministik
const facts = (status: string, details: Record<string, unknown> = {}) => agentLogFacts({ status, created_at: at, details }); // helper: fakta log dari status dan detail

const TEN_FIELDS = Array.from({ length: 10 }, (_, i) => ({ label: `Isian ${i + 1}`, kind: "text", value: `Nilai ${i + 1}` })); // sepuluh isian contoh dari percobaan agen

// Tes: terkirim lewat email dan percobaan ekstensi berhenti sebelum kirim, jadi tampil sebagai percobaan sebelumnya, bukan bukti.
test("GoToGroup: lamaran terkirim lewat email dan percobaan ekstensi berhenti sebelum kirim -> label percobaan sebelumnya, bukan bukti", () => {
  const stale = facts("incomplete", { channel: "extension", reason: "partly_filled", fields_filled: 10, filled_fields: TEN_FIELDS }); // fakta log percobaan ekstensi yang tidak mengirim
  assert.equal(stale?.filled_fields?.length, 10);
  const note = staleAttemptNote({ applicationSent: true, approvalLive: true, facts: stale }); // catatan untuk lamaran terkirim
  assert.equal(note?.label, "Percobaan agen sebelumnya (tidak dikirim)"); // label percobaan sebelumnya
  assert.equal(note?.label, STALE_ATTEMPT_LABEL);
  assert.equal(note?.hint, SENT_STALE_ATTEMPT_HINT, "catatan yang sama dengan kartu Terkirim di Persetujuan"); // petunjuk sama dengan kartu Terkirim di Persetujuan
  assert.match(note?.hint ?? "", /tidak berlaku lagi/); // petunjuk menyebut tidak berlaku lagi
  assert.doesNotMatch(note?.label ?? "", /bukti/i);
});

// Tes: log sukses (agen atau manual) tetap bukti pengiriman, tidak ditimpa catatan.
test("tidak menimpa bukti yang benar: log success (agen atau manual) tetap bukti pengiriman", () => {
  assert.equal(staleAttemptNote({ applicationSent: true, facts: facts("success", { filled_fields: TEN_FIELDS }) }), null); // log success dengan isian: tidak ada catatan
  assert.equal(staleAttemptNote({ applicationSent: true, facts: facts("success", { manual: true, confirmed_by: "user" }) }), null);
  assert.equal(staleAttemptNote({ applicationSent: true, approvalLive: false, facts: facts("success") }), null); // persetujuan sudah tidak berlaku tetapi log sukses: tidak ada catatan
  // agen sempat menekan kirim dan hasilnya belum pasti: bukan "tidak dikirim"
  assert.equal(staleAttemptNote({ applicationSent: true, facts: facts("submit_unverified") }), null); // agen sempat menekan kirim dan hasil belum pasti: bukan 'tidak dikirim'
  assert.equal(staleAttemptNote({ applicationSent: true, facts: null }), null);
  assert.equal(staleAttemptNote({ applicationSent: true, facts: undefined }), null);
});

// Tes: lamaran belum terkirim dengan persetujuan berlaku; percobaan terbaru tetap 'Bukti dari agen'.
test("lamaran belum terkirim dengan persetujuan masih berlaku: percobaan agen terbaru tetap 'Bukti dari agen' (tidak berubah)", () => {
  const ready = facts("ready", { filled_fields: TEN_FIELDS }); // log siap
  assert.equal(staleAttemptNote({ applicationSent: false, approvalLive: true, facts: ready }), null); // persetujuan berlaku: tidak ada catatan
  assert.equal(staleAttemptNote({ applicationSent: false, approvalLive: null, facts: ready }), null, "belum diketahui dianggap berlaku"); // belum diketahui dianggap berlaku
  assert.equal(staleAttemptNote({ applicationSent: false, facts: ready }), null);
});

// Tes: persetujuan sudah kedaluwarsa atau ditutup; label percobaan sebelumnya dengan penjelasan sendiri.
test("percobaan agen yang persetujuannya sudah kedaluwarsa atau ditutup: label percobaan sebelumnya dengan penjelasan sendiri", () => {
  const note = staleAttemptNote({ applicationSent: false, approvalLive: false, facts: facts("ready", { filled_fields: TEN_FIELDS }) }); // catatan untuk percobaan lama
  assert.equal(note?.label, STALE_ATTEMPT_LABEL);
  assert.equal(note?.hint, STALE_ATTEMPT_EXPIRED_HINT); // penjelasan khusus kedaluwarsa
  assert.match(note?.hint ?? "", /kedaluwarsa atau ditutup/); // menyebut kedaluwarsa atau ditutup
  assert.match(note?.hint ?? "", /tidak dikirim/);
});

// Tes: aturan sama dengan Persetujuan; label berlaku tepat bila describeSentApproval mengganti tampilan percobaan lama.
test("aturan sama dengan Persetujuan: label berlaku tepat bila describeSentApproval mengganti tampilan percobaan lama", () => {
  const samples = [ // enam contoh log: siap, sebagian, perlu login, menunggu kode, sukses, sukses manual
    facts("ready", { filled_fields: TEN_FIELDS }),
    facts("incomplete", { channel: "extension", reason: "partly_filled" }),
    facts("incomplete", { reason: "auth_required" }),
    facts("awaiting_code", { awaiting_until: "2026-11-26T10:05:00Z" }),
    facts("success"),
    facts("success", { manual: true }),
  ];
  for (const f of samples) { // untuk tiap contoh
    const approvalsPageReplaces = describeSentApproval({ status: "completed", ...f }, "email") !== null; // halaman Persetujuan mengganti tampilan?
    const modalOutcomeSent = describeLogOutcome(f)?.tone === "sent"; // jendela detail menganggap sudah terkirim?
    assert.equal(approvalsPageReplaces, !modalOutcomeSent, `${f?.log_status}: Persetujuan dan jendela detail sepakat tentang percobaan yang mengirim`); // keduanya harus sepakat
    assert.equal(staleAttemptNote({ applicationSent: true, facts: f }) !== null, approvalsPageReplaces, `${f?.log_status}`); // catatan percobaan lama muncul tepat bila halaman Persetujuan menggantinya
  }
});

// Tes: status lamaran terkirim mengikuti isApplicationSent.
test("status lamaran terkirim mengikuti isApplicationSent (Terkirim, Tindak Lanjut, Dibalas, Ditutup setelah terkirim)", () => {
  assert.equal(isApplicationSent({ status: "submitted" }), true); // status submitted: terkirim
  assert.equal(isApplicationSent({ status: "ready" }), false); // status ready: belum
});

// Tes pembaca-source: jendela detail memakai catatan ini; judul bukan 'Bukti dari agen' dan isian di dalam toggle tertutup.
test("jendela detail memakai catatan ini: judul bukan 'Bukti dari agen', isian dalam toggle tertutup", () => {
  const src = read("../src/routes/applications.tsx"); // source halaman lamaran
  assert.match(src, /import \{ STALE_ATTEMPT_TOGGLE_LABEL, staleAttemptNote \} from "@\/lib\/staleAttempt"/); // wajib: import label toggle dan fungsi catatan
  assert.match(src, /const selectedStale = staleAttemptNote\(\{/); // wajib: catatan dihitung untuk lamaran terpilih
  assert.match(src, /applicationSent: !!selectedApp && isApplicationSent\(selectedApp\)/); // wajib: terkirim dihitung dari status lamaran
  assert.match(src, /selectedStale \? \(\s*<>[\s\S]*?data-testid="agent-proof-stale"[\s\S]*?<details data-testid="agent-proof-stale-toggle"[\s\S]*?<AgentEvidence stale /);
  // <details> tanpa atribut open: tertutup saat jendela dibuka
  assert.doesNotMatch(src, /<details data-testid="agent-proof-stale-toggle"[^>]*\bopen\b/); // details tanpa atribut open: tertutup saat jendela dibuka
  const evidence = read("../src/components/AgentEvidence.tsx"); // source komponen bukti agen
  assert.match(evidence, /stale \? "Catatan percobaan lama" : "Bukti dari agen"/); // wajib: judul berbeda untuk percobaan lama
  assert.match(evidence, /stale \? "Isian percobaan lama" : "Isian yang diisi agen"/); // wajib: teks isian berbeda untuk percobaan lama
});

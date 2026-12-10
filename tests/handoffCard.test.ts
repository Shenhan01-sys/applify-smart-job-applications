// Menguji kartu Persetujuan saat agen mengalihkan ke Ekstensi Browser (mis. Google Form dengan pertanyaan wajib): agentApplyStatus.ts, agentApplyRows.ts,
// approvalTabs.ts, extensionConsent.ts, outcomeActions.ts, serta teks AgentApplyStatus.tsx dan approvals.tsx. Jenis: unit dengan log buatan + pembaca teks.
// Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit dengan factory log + assertStringContainsString pada Blade.
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { buildAgentApplyRows, keepAgentRowsWhenUnreadable, latestQueueJobIds } from "../src/lib/agentApplyRows.ts";  // penyusun baris, penjaga muat ulang, id antrean terbaru
import {  // teks label, penjelas, dan pembuat petunjuk pengalihan
  AGENT_UNREAD_LABEL,
  GOOGLE_FORMS_MISSING_LABEL,
  describeAgentApply,
  describeHandoffReason,
  describeLogOutcome,
  describeUnreadAgent,
  handoffLabels,
  type AgentApplyRow,
} from "../src/lib/agentApplyStatus.ts";
import { agentLogFacts } from "../src/lib/agentEvidence.ts";  // pembaca fakta log
import { emptyPlacementData, placeApproval, placementContextFromData, type PlacementSourceData } from "../src/lib/approvalTabs.ts";  // data penempatan kartu
import { isExtensionHandoffRow } from "../src/lib/extensionConsent.ts";  // penanda baris pengalihan ekstensi
import { panelActions } from "../src/lib/outcomeActions.ts";  // tombol panel
import { AGENT_STOPPED_BEFORE_SUBMIT_TEXT } from "../src/lib/statusLabels.ts";  // teks umum berhenti sebelum kirim

/**
 * Temuan E2E production 27 November 2026: persetujuan Google Form disetujui, worker mengisi formulir lalu berhenti
 * karena ada pertanyaan wajib tanpa jawaban (reason google_forms_missing_required) dan mengalihkan ke Ekstensi Browser.
 * Kartu hanya berkata "Menunggu Ekstensi Browser" tanpa menyebut pertanyaan yang kosong, dan berganti menjadi "Agen belum
 * dijalankan" bila satu muat ulang gagal membaca antrean.
 */

const NOW = Date.parse("2026-11-27T04:30:00Z");  // waktu patokan 27 November 2026
const iso = (ms: number) => new Date(ms).toISOString();  // helper ISO
const FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform";  // alamat formulir contoh
const QUESTION = { key: "posisi yang dilamar", label: "Posisi yang dilamar", kind: "text" };  // satu pertanyaan contoh

const handoffLog = (queueJobId: string, over: Record<string, unknown> = {}) => ({  // helper: log pengalihan dengan alasan dan pertanyaan
  status: "incomplete",  // status incomplete
  created_at: iso(NOW - 600_000),  // dibuat 10 menit lalu
  details: {
    queue_job_id: queueJobId,  // id tugas antrean
    approval_request_id: "apr-gf",  // id persetujuan
    reason: "google_forms_missing_required",  // alasan google_forms_missing_required
    extension_handoff: true,  // penanda pengalihan ekstensi
    handoff_reason: "missing_required",  // alasan pengalihan
    remaining_required: ["Posisi yang dilamar"],  // wajib tersisa
    questions: [QUESTION],  // pertanyaan
    questions_pending: 1,
    fields_filled: 3,  // isian terisi
    ...over,  // timpa nilai
  },
});

const applyJob = { id: "q-apply", job_type: "apply", status: "completed", created_at: iso(NOW - 700_000), payload: { approval_request_id: "apr-gf" } };  // tugas apply worker selesai
// UAT-048: tugas pending lebih dari satu menit tanpa diambil dianggap ekstensi tidak aktif (needs_action). Tugas ekstensi di sini
// baru dijadwalkan (scheduled_at dekat NOW), seperti baris asli, jadi tetap "sedang diproses".
const extensionJob = (status: string) => ({ id: "q-ext", job_type: "extension_apply", status, created_at: iso(NOW - 500_000), scheduled_at: iso(NOW - 10_000), payload: { approval_request_id: "apr-gf" } });  // tugas ekstensi dengan status tertentu

// Alasan pengalihan google_forms_missing_required tampil apa adanya: pertanyaan wajib disebut.
test("alasan pengalihan google_forms_missing_required tampil apa adanya: pertanyaan yang kosong disebut, bukan situs yang belum diizinkan", () => {
  const facts = agentLogFacts(handoffLog("q-apply"));  // fakta dari log
  const view = describeLogOutcome(facts);  // tampilan hasil
  assert.ok(view);  // tampilan ada
  assert.equal(view.label, GOOGLE_FORMS_MISSING_LABEL);  // label khusus
  assert.match(view.hint, /pertanyaan wajib yang belum terjawab: Posisi yang dilamar\./);  // petunjuk menyebut pertanyaan wajib
  assert.match(view.hint, /Lamaran belum terkirim/);  // petunjuk: belum terkirim
  assert.doesNotMatch(`${view.label} ${view.hint}`, /daftar situs|diizinkan kirim|Profil Saya|Pengaturan Agen/i);  // tanpa teks yang menyesatkan
  assert.equal(view.tone, "manual");  // nada manual
  // Banyak pertanyaan: tiga pertama disebut, sisanya dihitung.
  const many = describeLogOutcome(agentLogFacts(handoffLog("q-apply", { remaining_required: ["A", "B", "C", "D", "E"], questions: [] })));  // banyak pertanyaan: tiga disebut
  assert.match(many?.hint ?? "", /A; B; C; dan 2 pertanyaan lain\./);  // sisanya dihitung
  // Tanpa daftar pertanyaan: kalimat tetap benar, tanpa titik dua kosong.
  const none = describeLogOutcome(agentLogFacts(handoffLog("q-apply", { remaining_required: [], questions: [] })));  // tanpa daftar: kalimat tetap benar
  assert.doesNotMatch(none?.hint ?? "", /: \./);  // tanpa titik dua kosong
  assert.match(none?.hint ?? "", /pertanyaan wajib yang belum terjawab\. Lamaran belum terkirim/);  // kalimat tetap lengkap
});

// Teks umum berhenti sebelum kirim tidak menuduh satu penyebab saja.
test("teks umum 'berhenti sebelum kirim' tidak menuduh satu penyebab saja", () => {
  assert.match(AGENT_STOPPED_BEFORE_SUBMIT_TEXT, /paling umum/);  // menyebut paling umum
  assert.match(AGENT_STOPPED_BEFORE_SUBMIT_TEXT, /isian wajib yang masih kosong/);  // menyebut isian wajib kosong
  // Hasil log yang spesifik mengalahkan teks umum itu.
  assert.notEqual(describeAgentApply({ ...agentLogFacts(handoffLog("q-apply")), status: "completed", job_type: "apply" }).hint, AGENT_STOPPED_BEFORE_SUBMIT_TEXT);  // hasil log spesifik mengalahkan teks umum
});

// handoffLabels: remaining_required dulu, lalu label pertanyaan, tanpa duplikat.
test("handoffLabels: remaining_required dulu, lalu label pertanyaan, tanpa duplikat dan tanpa isi kosong", () => {
  assert.deepEqual(handoffLabels({ remaining_required: ["Posisi yang dilamar", " "], questions: [QUESTION, { key: "k", label: "Gaji", kind: "text" }] }), ["Posisi yang dilamar", "Gaji"]);  // susun label
  assert.deepEqual(handoffLabels(null), []);  // null: kosong
  assert.equal(describeHandoffReason("missing_required"), "formulir punya pertanyaan wajib yang belum terjawab");  // alasan wajib
  assert.equal(describeHandoffReason("file_upload"), "formulir meminta unggah berkas");  // alasan unggah berkas
  assert.equal(describeHandoffReason(undefined), "formulir perlu dilanjutkan di Ekstensi Browser");  // alasan tak dikenal
});

// Tugas ekstensi hasil pengalihan masih antre: baris tetap Menunggu Ekstensi Browser.
test("tugas ekstensi hasil pengalihan masih antre: baris tetap 'Menunggu Ekstensi Browser' dan membawa pertanyaan yang kosong", () => {
  const queue = [applyJob, extensionJob("pending")];  // antrean: apply dan ekstensi pending
  const logs = [handoffLog("q-apply")];  // log pengalihan
  // Log tugas worker sebelumnya ikut dibaca, bukan hanya tugas terbaru.
  assert.deepEqual(latestQueueJobIds(queue).sort(), ["q-apply", "q-ext"]);  // id antrean terbaru

  const row = buildAgentApplyRows(queue, logs, [])["apr-gf"];  // susun baris
  assert.equal(row.status, "pending");  // status pending
  assert.equal(row.job_type, "extension_apply");  // tugas ekstensi
  assert.equal(row.queue_job_id, "q-ext");  // id tugas ekstensi
  assert.deepEqual(row.handoff_context, { reason: "google_forms_missing_required", handoff_reason: "missing_required", labels: ["Posisi yang dilamar"] });  // konteks pengalihan terbawa
  assert.equal(describeAgentApply(row, NOW).label, "Menunggu Ekstensi Browser");  // label menunggu ekstensi
  // Log lama tidak menjadi hasil percobaan terbaru: pertanyaannya tidak dijawab lewat formulir saat tugas ekstensi aktif.
  assert.equal(row.log_status, undefined);  // tanpa status log
  assert.equal(row.questions, undefined);  // tanpa pertanyaan
});

// Kartu pengalihan tetap di Sedang diproses (ekstensi bekerja).
test("kartu pengalihan tetap di Sedang diproses (ekstensi bekerja), bukan berganti ke Agen belum dijalankan", () => {
  const row = buildAgentApplyRows([applyJob, extensionJob("pending")], [handoffLog("q-apply")], [])["apr-gf"];  // susun baris
  const data: PlacementSourceData = { ...emptyPlacementData(), agentKnown: true, agent: { "apr-gf": row } };  // data penempatan
  const placed = placeApproval({ status: "approved", expires_at: iso(NOW + 3_600_000) }, { ...placementContextFromData(data, "apr-gf"), now: NOW });  // tempatkan kartu
  assert.equal(placed.tab, "pending");  // tab Menunggu
  assert.equal(placed.stage, "processing");  // tahap sedang diproses
  // Beda dengan kartu tanpa baris sama sekali.
  assert.equal(describeAgentApply(undefined).label, "Agen belum dijalankan");  // tanpa baris sama sekali: agen belum dijalankan
});

// Konteks pengalihan hanya dibawa untuk tugas ekstensi yang masih aktif.
test("konteks pengalihan hanya dibawa untuk tugas ekstensi yang masih aktif, dan hanya dari percobaan yang memang pengalihan", () => {
  for (const status of ["completed", "failed"]) {  // status selesai dan gagal
    const row = buildAgentApplyRows([applyJob, extensionJob(status)], [handoffLog("q-apply")], [])["apr-gf"];  // susun baris
    assert.equal(row.handoff_context, undefined, status);  // tanpa konteks
    assert.deepEqual(latestQueueJobIds([applyJob, extensionJob(status)]), ["q-ext"], status);  // id antrean terbaru
  }
  const plain = { ...handoffLog("q-apply"), details: { queue_job_id: "q-apply", approval_request_id: "apr-gf", reason: "no_fields_filled" } };  // log biasa
  assert.equal(buildAgentApplyRows([applyJob, extensionJob("pending")], [{ ...plain, status: "incomplete", created_at: iso(NOW - 600_000) }], [])["apr-gf"].handoff_context, undefined);  // log biasa tanpa konteks
  // Tanpa tugas ekstensi (pengalihan belum diantre): log worker dibaca seperti biasa, tanpa konteks tambahan.
  const only = buildAgentApplyRows([applyJob], [handoffLog("q-apply")], [])["apr-gf"];  // tanpa tugas ekstensi: log worker dibaca seperti biasa
  assert.equal(only.handoff_context, undefined);  // tanpa konteks
  assert.equal(only.reason, "google_forms_missing_required");  // alasan dari log
  assert.deepEqual(only.questions?.map((q) => q.label), ["Posisi yang dilamar"]);  // pertanyaan dari log
});

// Pengalihan belum diantre: tindakan Sudah terkirim, Buka formulir, Lanjutkan di ekstensi.
test("pengalihan belum diantre: tindakan Sudah terkirim, Buka formulir, Lanjutkan di ekstensi, dan Tutup tersedia", () => {
  const row = buildAgentApplyRows([applyJob], [handoffLog("q-apply")], [])["apr-gf"];  // susun baris
  assert.equal(isExtensionHandoffRow(row), true);  // dikenali sebagai pengalihan
  const actions = panelActions({ stage: "needs_action", approvalStatus: "approved", row, jobUrl: FORM_URL, platform: "google_forms" });  // tombol panel
  for (const id of ["confirm_sent", "open_form", "close"] as const) assert.ok(actions.includes(id), `${id} ada: ${actions.join(",")}`);  // tindakan wajib ada
  // Selama tugas ekstensi aktif, tidak ada tombol yang menimpa ekstensi: hanya Muat ulang dan Buka formulir.
  const active = buildAgentApplyRows([applyJob, extensionJob("pending")], [handoffLog("q-apply")], [])["apr-gf"];  // tugas ekstensi aktif: tombol minimal
  assert.deepEqual(panelActions({ stage: "processing", approvalStatus: "approved", row: active, jobUrl: FORM_URL, platform: "google_forms" }), ["refresh", "open_form"]);  // tombol hanya muat ulang
  // Bukan pengalihan: Sudah terkirim tidak ikut menawar pada tahap Perlu tindakanmu biasa.
  const login: AgentApplyRow = { status: "completed", job_type: "apply", ...agentLogFacts({ status: "incomplete", created_at: iso(NOW), details: { reason: "auth_required" } }) };  // bukan pengalihan: login
  assert.equal(isExtensionHandoffRow(login), false);  // tidak dikenali sebagai pengalihan
  assert.ok(!panelActions({ stage: "needs_action", approvalStatus: "approved", row: login, jobUrl: FORM_URL }).includes("confirm_sent"));  // tanpa Sudah terkirim
  // CAPTCHA tanpa tugas ekstensi bukan pengalihan, tetapi hint-nya menyuruh kirim sendiri: tombol Sudah terkirim ada (handoffHints.test.ts).
  const captcha: AgentApplyRow = { status: "completed", job_type: "apply", ...agentLogFacts({ status: "incomplete", created_at: iso(NOW), details: { reason: "captcha_blocked" } }) };  // CAPTCHA tanpa tugas ekstensi
  assert.equal(isExtensionHandoffRow(captcha), false);  // bukan pengalihan
  assert.ok(panelActions({ stage: "needs_action", approvalStatus: "approved", row: captcha, jobUrl: FORM_URL }).includes("confirm_sent"));  // tombol ada
});

// Muat ulang yang gagal membaca antrean mempertahankan baris agen lama.
test("muat ulang yang gagal membaca antrean mempertahankan baris agen lama, bukan mengosongkannya", () => {
  const known = buildAgentApplyRows([applyJob, extensionJob("pending")], [handoffLog("q-apply")], []);  // data lama dikenal
  const previous = { agent: known, agentKnown: true };  // data sebelumnya
  const failed = { agent: {} as Record<string, AgentApplyRow>, agentKnown: false };  // pemuatan gagal
  const kept = keepAgentRowsWhenUnreadable(previous, failed);  // gabungkan
  assert.equal(kept.agentKnown, true);  // tetap dikenal
  assert.equal(kept.agent["apr-gf"].status, "pending");  // status tetap pending
  assert.equal(describeAgentApply(kept.agent["apr-gf"], NOW).label, "Menunggu Ekstensi Browser");  // label tetap menunggu ekstensi

  // Status klaim baru (ditutup, diganti) tetap diambil dari pemuatan baru.
  const withClaim = keepAgentRowsWhenUnreadable(previous, { agent: { "apr-gf": { status: "completed", claim_state: "closed", claim_channel: null } as AgentApplyRow }, agentKnown: false });
  assert.equal(withClaim.agent["apr-gf"].claim_state, "closed");  // klaim ditutup
  assert.equal(withClaim.agent["apr-gf"].status, "pending");  // status tetap

  // Pemuatan yang berhasil menggantikan data lama sepenuhnya, dan pemuatan pertama yang gagal tetap gagal.
  const fresh = { agent: {}, agentKnown: true };
  assert.equal(keepAgentRowsWhenUnreadable(previous, fresh), fresh);  // hasil sama dengan data baru
  const firstFail = { agent: {}, agentKnown: false };  // pemuatan pertama gagal
  assert.equal(keepAgentRowsWhenUnreadable({ agent: {}, agentKnown: false }, firstFail), firstFail);  // tidak ada yang dipertahankan
});

// Status agen yang belum terbaca tidak dikatakan Agen belum dijalankan.
test("status agen yang belum terbaca tidak dikatakan 'Agen belum dijalankan'", () => {
  const view = describeUnreadAgent();  // tampilan belum terbaca
  assert.equal(view.label, AGENT_UNREAD_LABEL);  // label belum terbaca
  assert.notEqual(view.label, "Agen belum dijalankan");  // bukan label belum dijalankan
  assert.match(view.hint, /belum bisa dibaca/);  // petunjuk belum bisa dibaca
  const card = readFileSync(new URL("../src/components/AgentApplyStatus.tsx", import.meta.url), "utf8");  // baca source kartu
  assert.match(card, /!row && !agentKnown \? describeUnreadAgent\(\)/);  // kartu memakai tampilan belum terbaca
  const page = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8");  // baca source halaman
  assert.match(page, /agentKnown=\{emailData\.agentKnown\}/);  // halaman meneruskan status dikenal
  assert.match(page, /keepAgentRowsWhenUnreadable\(prev, next\)/);  // halaman menjaga baris saat muat ulang
  assert.doesNotMatch(page, /setEmailData\(emptyEmailApplyData\(\)\)/, "muat ulang yang gagal tidak mengosongkan data");  // tidak mengosongkan data
});

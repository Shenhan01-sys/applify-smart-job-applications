// Tes unit untuk src/lib/agentApplyStatus.ts (describeAgentApply, describeLogOutcome), outcomeActions.ts (panelActions), approvalTabs.ts (placeApproval), dan extensionConsent.ts.
// Jalankan: node --test pada file tes ini. Aturan yang dijaga: setiap petunjuk di kartu persetujuan harus punya tombol yang benar-benar terlihat, dan tidak ada petunjuk yang menunjuk tombol tersembunyi.
// Istilah: handoff = agen server menyerahkan lamaran ke ekstensi browser pengguna (misalnya karena CAPTCHA atau unggah berkas).
// Padanan Laravel: unit test policy/view-model yang mencocokkan teks bantuan dengan daftar aksi yang tersedia.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CAPTCHA_NOT_QUEUED_HINT, describeAgentApply, describeLogOutcome, type AgentApplyRow } from "../src/lib/agentApplyStatus.ts"; // teks bantuan CAPTCHA, deskripsi status, dan tipe baris agen
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembaca fakta log agen
import { placeApproval } from "../src/lib/approvalTabs.ts"; // penentu tab dan tahap kartu
import { isExtensionHandoffRow } from "../src/lib/extensionConsent.ts"; // penentu apakah baris termasuk pengalihan ke ekstensi
import { ACTION_LABEL, panelActions } from "../src/lib/outcomeActions.ts"; // label tombol dan daftar tombol per kartu

/**
 * Petunjuk kartu tidak boleh menunjuk tombol yang tidak terlihat, dan setiap petunjuk harus punya tombol untuk dikerjakan.
 * - "Klik Lanjutkan di ekstensi" disembunyikan selama kartu menampilkan formulir pertanyaan (outcomeActions.ts, hasOwnForm).
 * - CAPTCHA tanpa tugas ekstensi (extension_handoff bukan true) menyuruh melamar lewat ekstensi atau kirim sendiri lalu
 *   tekan Sudah terkirim: kedua jalan itu harus ada tombolnya.
 */

const NOW = Date.parse("2026-11-29T04:30:00Z"); // waktu tetap agar tes deterministik
const iso = (ms: number) => new Date(ms).toISOString(); // helper: ubah milidetik menjadi string ISO
const URL_OK = "https://boards.greenhouse.io/binance/jobs/1"; // URL lowongan contoh
const QUESTION = { key: "gaji", label: "Ekspektasi gaji", kind: "text" }; // pertanyaan teks yang harus dijawab di kartu
const FILE_Q = { key: "cv", label: "Unggah CV secara manual", kind: "file" }; // pertanyaan berkas (tidak dijawab di kartu)
const SECRET_Q = { key: "nik", label: "NIK", kind: "secret_skip" }; // pertanyaan rahasia yang dilewati

// Helper: bangun baris agen dari detail log; 'extra' menimpa kolom baris.
function row(details: Record<string, unknown>, extra: Partial<AgentApplyRow> = {}): AgentApplyRow {
  return { status: "completed", queue_job_id: "q1", job_type: "apply", ...agentLogFacts({ status: "incomplete", created_at: iso(NOW - 60_000), details }), ...extra }; // baris selesai dengan fakta log status incomplete semenit sebelum NOW
}

// Helper: daftar tombol kartu untuk tahap 'perlu tindakan' pada persetujuan yang sudah disetujui.
const actionsFor = (r: AgentApplyRow, platform = "greenhouse", jobUrl: string | null = URL_OK) =>
  panelActions({ stage: "needs_action", approvalStatus: "approved", row: r, jobUrl, platform }); // memanggil panelActions dengan baris, URL, dan platform

const CLICK_HINT = /Klik Lanjutkan di ekstensi/; // regex petunjuk 'Klik Lanjutkan di ekstensi'
const ANSWER_FIRST = /Jawab pertanyaan di bawah, lalu lanjutkan di Ekstensi Browser/; // regex petunjuk 'jawab dulu lalu lanjutkan di ekstensi'

// ---- Item 6: petunjuk tidak menunjuk tombol yang tersembunyi -------------------------------------------

// Tes: pengalihan umum tanpa pertanyaan; petunjuk menyuruh klik Lanjutkan dan tombolnya ada.
test("pengalihan umum tanpa pertanyaan: petunjuk menyuruh klik Lanjutkan di ekstensi, dan tombolnya ada", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true }); // log tanpa isian terisi, tanda handoff aktif
  const view = describeAgentApply(r, NOW);
  assert.match(view.hint, CLICK_HINT); // petunjuk menyebut Lanjutkan di ekstensi
  assert.ok(actionsFor(r).includes("continue_extension")); // tombol continue_extension tersedia
});

// Tes: pengalihan dengan pertanyaan menunggu; petunjuk menyuruh menjawab dulu dan tombol Lanjutkan tersembunyi.
test("pengalihan umum dengan pertanyaan menunggu: petunjuk menyuruh menjawab dulu, dan tombol Lanjutkan memang tersembunyi", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true, questions: [QUESTION], questions_pending: 1 }); // satu pertanyaan tertunda
  const view = describeAgentApply(r, NOW);
  assert.match(view.hint, ANSWER_FIRST); // petunjuk menyuruh menjawab dulu
  assert.doesNotMatch(view.hint, CLICK_HINT); // petunjuk lama tidak boleh muncul
  assert.ok(!actionsFor(r).includes("continue_extension"), "tombolnya tersembunyi oleh formulir pertanyaan"); // tombol Lanjutkan disembunyikan oleh formulir pertanyaan
});

// Tes: unggah berkas (Google Form) tanpa dan dengan pertanyaan memberi dua petunjuk yang cocok dengan tombolnya.
test("unggah berkas (Google Form) dengan dan tanpa pertanyaan: dua keadaan, dua petunjuk yang cocok dengan tombolnya", () => {
  const plain = row({ reason: "file_upload_required" }); // tanpa pertanyaan
  assert.match(describeLogOutcome(plain)!.hint, CLICK_HINT); // petunjuk: klik Lanjutkan
  assert.ok(actionsFor(plain, "google_forms", "https://docs.google.com/forms/d/e/abc/viewform").includes("continue_extension")); // tombol Lanjutkan ada untuk Google Forms

  const asking = row({ reason: "file_upload_required", questions: [QUESTION], questions_pending: 1 }); // dengan satu pertanyaan tertunda
  const hint = describeLogOutcome(asking)!.hint; // ambil petunjuk
  assert.match(hint, ANSWER_FIRST); // petunjuk: jawab dulu
  assert.doesNotMatch(hint, CLICK_HINT); // bukan petunjuk klik Lanjutkan
  assert.match(hint, /unggah berkas/);
  assert.ok(!actionsFor(asking, "google_forms", "https://docs.google.com/forms/d/e/abc/viewform").includes("continue_extension")); // tombol Lanjutkan tersembunyi
});

// Tes: pertanyaan berkas dan kolom rahasia tidak dijawab di kartu, jadi petunjuk dan tombol Lanjutkan tidak berubah.
test("pertanyaan berkas dan kolom rahasia tidak dijawab di kartu: tidak mengubah petunjuk dan tombol Lanjutkan tetap ada", () => {
  const r = row({ reason: "no_fields_filled", extension_handoff: true, questions: [FILE_Q, SECRET_Q], questions_pending: 2 }); // dua pertanyaan yang tidak bisa dijawab di kartu
  assert.match(describeAgentApply(r, NOW).hint, CLICK_HINT);
  assert.ok(actionsFor(r).includes("continue_extension")); // tombol Lanjutkan tetap ada
});

// Tes menyeluruh: petunjuk 'Klik Lanjutkan' hanya muncul bila tombolnya muncul, pada semua kombinasi alasan dan pertanyaan.
test("petunjuk 'Klik Lanjutkan' hanya muncul bila tombolnya muncul, di semua kombinasi pertanyaan dan alasan pengalihan", () => {
  for (const reason of ["file_upload_required", "no_fields_filled", "partly_filled", "external_redirect"]) { // empat alasan pengalihan
    for (const questions of [[], [QUESTION], [FILE_Q], [QUESTION, FILE_Q]]) { // empat kombinasi pertanyaan
      const r = row({ reason, extension_handoff: true, questions, questions_pending: questions.length });
      const view = describeLogOutcome(r); // petunjuk log untuk kombinasi ini
      if (!view || !CLICK_HINT.test(view.hint)) continue; // lewati bila petunjuk bukan 'Klik Lanjutkan'
      assert.ok(actionsFor(r).includes("continue_extension"), `${reason} dengan ${questions.length} pertanyaan: petunjuk menunjuk tombol yang tidak ada`); // bila petunjuk menyuruh klik, tombolnya wajib ada
    }
  }
});

// Tes: log yang sudah terkirim tidak lagi menghitung pertanyaan; petunjuk sukses dipakai apa adanya.
test("log yang sudah terkirim tidak lagi menghitung pertanyaan: petunjuk sukses dipakai apa adanya", () => {
  const sent = agentLogFacts({ status: "success", created_at: iso(NOW), details: { extension_handoff: true, questions: [QUESTION] } }); // log berstatus success walau masih memuat pertanyaan
  const view = describeLogOutcome(sent)!;
  assert.equal(view.tone, "sent"); // nada 'sent'
  assert.doesNotMatch(view.hint, ANSWER_FIRST); // petunjuk tidak menyuruh menjawab
});

// ---- Item 7: CAPTCHA tanpa tugas ekstensi -----------------------------------------------------------------

// Tes: CAPTCHA dengan tugas ekstensi yang benar-benar diantre menampilkan label pengalihan dan petunjuk tab ekstensi.
test("CAPTCHA dengan tugas ekstensi benar-benar diantre: label pengalihan dan petunjuk tab ekstensi", () => {
  const view = describeLogOutcome(row({ reason: "captcha_blocked", extension_handoff: true }))!; // log CAPTCHA dengan handoff aktif
  assert.equal(view.label, "Tertahan CAPTCHA, dialihkan ke Ekstensi"); // label menyebut dialihkan ke Ekstensi
  assert.match(view.hint, /tab lowongan yang dibuka ekstensi/); // petunjuk menyebut tab lowongan yang dibuka ekstensi
});

// Tes: CAPTCHA tanpa tugas ekstensi memakai label netral dan petunjuk dua jalan yang jelas.
test("CAPTCHA tanpa tugas ekstensi (extension_handoff bukan true): label netral, petunjuk punya dua jalan yang jelas", () => {
  for (const details of [{ reason: "captcha_blocked" }, { reason: "captcha_blocked", extension_handoff: false }]) { // dua varian: tanda handoff tidak ada atau false
    const view = describeLogOutcome(row(details))!;
    assert.equal(view.label, "Tertahan CAPTCHA / verifikasi manusia"); // label netral tanpa janji pengalihan
    assert.notEqual(view.label, "Tertahan CAPTCHA, dialihkan ke Ekstensi"); // bukan label pengalihan
    assert.equal(view.hint, CAPTCHA_NOT_QUEUED_HINT); // petunjuk sama dengan konstanta CAPTCHA_NOT_QUEUED_HINT
    assert.match(view.hint, /Buka lowongan di browser kamu/); // jalan 1: buka lowongan di browser sendiri
    assert.match(view.hint, /Ekstensi Browser Applify/); // jalan 1: pakai Ekstensi Browser Applify
    assert.match(view.hint, /kirim sendiri/); // jalan 2: kirim sendiri
    assert.match(view.hint, /Sudah terkirim/); // lalu tekan Sudah terkirim
    assert.doesNotMatch(view.hint, /tab lowongan yang dibuka ekstensi/); // tidak boleh menjanjikan tab yang dibuka ekstensi
  }
});

// Tes: kartu CAPTCHA tanpa tugas ekstensi tidak buntu; ada empat tombol (buka formulir, lanjutkan, sudah terkirim, tutup).
test("kartu CAPTCHA tanpa tugas ekstensi tidak buntu: Buka formulir, Lanjutkan di ekstensi, Sudah terkirim, dan Tutup", () => {
  const r = row({ reason: "captcha_blocked" }); // log CAPTCHA tanpa handoff
  assert.equal(isExtensionHandoffRow(r), false); // bukan baris pengalihan ekstensi
  const actions = actionsFor(r); // daftar tombol kartu
  for (const id of ["open_form", "continue_extension", "confirm_sent", "close"] as const) assert.ok(actions.includes(id), `${id} ada: ${actions.join(",")}`); // keempat tombol harus ada
  // Petunjuk menyebut "Sudah terkirim": labelnya harus sama persis dengan tombolnya.
  assert.match(CAPTCHA_NOT_QUEUED_HINT, new RegExp(ACTION_LABEL.confirm_sent)); // label 'Sudah terkirim' di petunjuk sama persis dengan label tombol
});

// Tes: CAPTCHA di situs yang tidak didukung ekstensi dan tanpa tautan tetap punya Sudah terkirim dan Tutup.
test("CAPTCHA di situs yang tidak didukung ekstensi dan tanpa tautan: tetap ada Sudah terkirim dan Tutup", () => {
  const r = row({ reason: "captcha_blocked" });
  const noExt = actionsFor(r, "other", "https://karier.perusahaan.test/lowongan/1"); // situs lain: tombol Lanjutkan di ekstensi tidak ada
  assert.ok(!noExt.includes("continue_extension")); // tombol buka formulir, sudah terkirim, dan tutup ada
  for (const id of ["open_form", "confirm_sent", "close"] as const) assert.ok(noExt.includes(id), `${id}: ${noExt.join(",")}`); // tanpa URL sama sekali
  const noUrl = actionsFor(r, "other", null);
  for (const id of ["confirm_sent", "close"] as const) assert.ok(noUrl.includes(id), `${id}: ${noUrl.join(",")}`); // minimal sudah terkirim dan tutup
});

// Tes: CAPTCHA tidak menawarkan Sudah terkirim saat persetujuan belum disetujui atau agen masih bekerja.
test("CAPTCHA tidak menawarkan Sudah terkirim saat agen masih bekerja atau persetujuan belum disetujui", () => {
  const r = row({ reason: "captcha_blocked" });
  assert.ok(!panelActions({ stage: "needs_action", approvalStatus: "pending", row: r, jobUrl: URL_OK, platform: "greenhouse" }).includes("confirm_sent")); // persetujuan masih pending: tombol tidak boleh ada
  const active = row({ reason: "captcha_blocked" }, { status: "processing" });
  assert.ok(!actionsFor(active).includes("confirm_sent")); // agen masih memproses: tombol tidak boleh ada
});

// Tes: alasan bukan pengalihan (perlu login) tidak menawarkan Sudah terkirim.
test("alasan lain yang bukan pengalihan tetap tanpa Sudah terkirim di tahap Perlu tindakanmu (login)", () => {
  const r = row({ reason: "auth_required" });
  assert.ok(!actionsFor(r).includes("confirm_sent")); // tombol tidak boleh ada
});

// Tes: kartu CAPTCHA tanpa tugas ekstensi ditempatkan di tab Menunggu, tahap Perlu tindakanmu.
test("kartu CAPTCHA tanpa tugas ekstensi ditempatkan di Perlu tindakanmu (tab Menunggu)", () => {
  const placed = placeApproval({ status: "approved", expires_at: iso(NOW + 3_600_000) }, { agentKnown: true, agent: row({ reason: "captcha_blocked" }), now: NOW }); // tempatkan persetujuan yang sudah disetujui dengan status agen CAPTCHA
  assert.equal(placed.tab, "pending"); // tab Menunggu
  assert.equal(placed.stage, "needs_action"); // tahap perlu tindakan
});

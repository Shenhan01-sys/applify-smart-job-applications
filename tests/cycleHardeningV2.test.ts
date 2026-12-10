// Tes unit + pembaca-source: src/lib/answerReview.ts, src/lib/agentApplyStatus.ts, dan wiring komponen/rute (EmailApplyPanel, ExtensionConnectCard, approvals, settings).
// Jalankan: node --test tests/cycleHardeningV2.test.ts. Tujuan: menjaga perbaikan keamanan dan fitur putaran v2 agar tidak hilang diam-diam.
// Padanan Laravel: gabungan unit test helper dan feature/arch test yang memastikan route dan view memakai komponen yang benar.
import { test } from "node:test";
import assert from "node:assert/strict"; // assert/strict: equal, notEqual, deepEqual, ok, match, doesNotMatch
import { readFileSync } from "node:fs"; // readFileSync: membaca file source sebagai teks
import { normalizeAnswers } from "../src/lib/answerReview.ts"; // fungsi yang diuji: merapikan daftar jawaban formulir
import { describeAgentApply } from "../src/lib/agentApplyStatus.ts"; // fungsi yang diuji: mengubah status lamaran agen menjadi label dan nada tampilan

// Helper tes: baca file relatif terhadap file tes ini (new URL + import.meta.url), seperti base_path() di Laravel.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Tes unit: sumber jawaban 'profile' tidak boleh hilang saat jawaban dinormalisasi.
test("answerReview: normalizeAnswers mempertahankan source 'profile'", () => {
  const [entry] = normalizeAnswers([ // satu jawaban dari profil dengan keyakinan tinggi dan tidak perlu ditinjau
    { question: "Nomor telepon", answer: "+628123456789", confidence: 0.95, needs_review: false, source: "profile" },
  ]);
  assert.ok(entry); // entri pertama harus ada
  assert.equal(entry.source, "profile"); // sumber tetap 'profile'
  assert.equal(entry.answer, "+628123456789"); // isi jawaban tidak berubah
});

// Tes unit: klaim terkunci (locked_stuck) memunculkan peringatan manual, tetapi tidak boleh menimpa hasil akhir yang sudah tercatat.
test("agentApplyStatus: claim_state locked_stuck menampilkan peringatan pemeriksaan manual tanpa menimpa log terminal", () => {
  const locked = describeAgentApply({ // kasus 1: masih diproses dan klaim macet
    status: "processing",
    claim_state: "locked_stuck",
    claim_channel: "worker",
  });
  assert.equal(locked.label, "Pengiriman terkunci — perlu pemeriksaan manual"); // label peringatan pemeriksaan manual
  assert.equal(locked.tone, "unverified"); // nada tampilan 'unverified'

  const alreadySent = describeAgentApply({ // kasus 2: log sudah sukses terkirim
    status: "completed",
    log_status: "success",
    claim_state: "locked_stuck",
    claim_channel: "worker",
  });
  assert.notEqual(alreadySent.label, "Pengiriman terkunci — perlu pemeriksaan manual"); // label peringatan tidak boleh tampil bila sudah terkirim
  assert.equal(alreadySent.tone, "sent"); // nada tetap 'sent'

  const priorUnverified = describeAgentApply({ // kasus 3: sebelumnya submit_unverified
    status: "completed",
    log_status: "submit_unverified",
    claim_state: "locked_stuck",
    claim_channel: "extension",
  });
  assert.notEqual(priorUnverified.label, "Pengiriman terkunci — perlu pemeriksaan manual"); // label peringatan tidak boleh menimpa status belum terverifikasi
  assert.equal(priorUnverified.tone, "unverified"); // nada tetap 'unverified'
});

// Tes pembaca-source: lima wiring keamanan/fitur harus tetap terpasang di komponen dan rute.
test("wiring keamanan & fitur v2: Gmail OAuth aman, revokasi ekstensi, LockedClaimBanner, dan Notifikasi WhatsApp", () => {
  const emailPanel = read("../src/components/EmailApplyPanel.tsx"); // source panel lamaran lewat email
  assert.match(emailPanel, /startGmailOAuth/); // wajib: alur OAuth Gmail lewat startGmailOAuth
  assert.doesNotMatch(emailPanel, /\/api\/oauth\/google\?uid=/); // dilarang: uid di query string (bocor di URL)
  assert.doesNotMatch(emailPanel, /getGmailConnectUrl/); // dilarang: fungsi lama getGmailConnectUrl

  const apiClient = read("../src/services/automationApi.ts"); // source klien API otomasi
  const oauthInitSlice = apiClient.slice(apiClient.indexOf("async startGmailOAuth"), apiClient.indexOf("async addToQueue")); // ambil potongan source startGmailOAuth saja supaya regex tidak salah cocok di tempat lain
  assert.match(oauthInitSlice, /credentials:\s*['"]include['"]/); // wajib: panggilan membawa cookie (credentials include)

  const extCard = read("../src/components/ExtensionConnectCard.tsx"); // source kartu koneksi ekstensi
  assert.match(extCard, /Putuskan semua perangkat/); // wajib: tombol memutus semua perangkat
  assert.match(extCard, /revokeAllExtensionTokens/); // wajib: memanggil revokasi semua token ekstensi

  const approvals = read("../src/routes/approvals.tsx"); // source halaman persetujuan
  assert.match(approvals, /import LockedClaimBanner from "@\/components\/LockedClaimBanner"/); // wajib: import banner klaim terkunci
  assert.match(approvals, /<LockedClaimBanner\b/); // wajib: banner dipakai di JSX

  const settings = read("../src/routes/settings.tsx"); // source halaman pengaturan
  assert.match(settings, /import \{ NotificationSettingsCard \} from "@\/components\/NotificationSettingsCard"/); // wajib: import kartu pengaturan notifikasi
  assert.match(settings, /<NotificationSettingsCard\b/); // wajib: kartu notifikasi dipakai di JSX
});

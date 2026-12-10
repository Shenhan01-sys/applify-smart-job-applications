// TES kartu status "menunggu pengguna" saat agen ekstensi berhenti di login, daftar akun, atau profil portal. Jenis: unit.
// Menguji: src/lib/agentApplyStatus.ts (describeAgentApply, loginTabInstruction) dan src/lib/agentEvidence.ts (agentLogFacts),
// ditambah satu pembacaan teks src/components/AgentApplyStatus.tsx. Cara jalan: `node --test tests/accountHandoffUat045.test.ts`.
// Konsep: fungsi murni dipanggil dengan data contoh lalu hasilnya dibandingkan (assert.equal / assert.match).
// Padanan Laravel: tes unit PHPUnit untuk sebuah helper tanpa database; `assertEquals($harapan, $hasil)`.
// Data uji (fixture) meniru baris application_logs asli dari uji pengguna pada 3 Des 2026, jadi bentuknya nyata, bukan karangan.
import { readFileSync } from "node:fs"; // pembaca file untuk satu tes yang membaca source komponen
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
// Label, instruksi, dan fungsi penjelas yang diuji; semuanya konstanta teks atau fungsi murni.
import {
  AGENT_AWAITING_LOGIN_LABEL,
  AGENT_AWAITING_PROFILE_LABEL,
  AGENT_AWAITING_SIGNUP_LABEL,
  AGENT_OFF_JOB_PAGE_LABEL,
  LOGIN_TAB_INSTRUCTION,
  PROFILE_TAB_INSTRUCTION,
  SIGNUP_TAB_INSTRUCTION,
  describeAgentApply,
  loginTabInstruction,
} from "../src/lib/agentApplyStatus.ts";
// agentLogFacts: mengubah baris log mentah menjadi fakta terstruktur (reason, handoff_kind, dst.).
import { agentLogFacts } from "../src/lib/agentEvidence.ts";

// Bentuk `details` mengikuti baris log produksi, ditambah handoff_kind baru dari ekstensi.
// UAT-045 / REQ-040 Fase 1 (Dealls, responden tanpa akun, 3 Des 2026). Bentuk `details` mengikuti baris produksi
// application_logs 09:17:09 UTC (awaiting_login), 09:19:20 (incomplete auth_required), dan 09:23 (beranda), ditambah
// `handoff_kind` baru dari ekstensi.
// Waktu "sekarang" dibekukan supaya hasil tidak bergantung jam mesin (tes deterministik).
const NOW = Date.parse("2026-12-03T09:18:00Z");
// URL lowongan nyata yang dipakai respons di fixture.
const JOB_URL = "https://dealls.com/loker/partner-manager-business-development-bali~the-ten-list";

// Pembuat satu baris riwayat lamaran berstatus menunggu login; handoffKind opsional menentukan jenis langkahnya.
const waitingRow = (handoffKind?: string) => ({
  status: "processing", // status induk lamaran: masih berjalan
  job_type: "extension_apply" as const, // jenis tugas: lamaran lewat ekstensi
  ...agentLogFacts({ // sebar hasil agentLogFacts ke dalam baris
    status: "awaiting_login", // status log: agen berhenti menunggu pengguna login
    created_at: "2026-12-03T09:17:09.709Z", // waktu log sesuai produksi
    details: { // details: isi JSON dari log
      channel: "extension", // kanal pengiriman
      reason: "awaiting_login", // alasan menunggu
      run_id: "88bd8991-089c-43a9-8395-a00490bee84a", // id satu kali jalan agen
      final_url: JOB_URL, // URL halaman akhir
      login_url: JOB_URL, // URL tempat pengguna harus login
      awaiting_until: "2026-12-03T09:31:34.178Z", // batas waktu menunggu sampai sekitar 14 menit
      approval_request_id: "3db02ca9-c7ba-471f-afb9-e2b6605397f2", // id permintaan persetujuan terkait
      fields_filled: 0, // belum ada kolom yang terisi
      ...(handoffKind ? { handoff_kind: handoffKind } : {}), // handoff_kind hanya dimasukkan bila diberikan (spread bersyarat)
    },
  }),
});

// Yang dijamin: saat portal minta daftar akun, kartu menyuruh pengguna mengetik password sendiri; Applify tidak pernah memegang password.
// Input: baris menunggu dengan handoff "signup". Hasil: label dan petunjuk khusus pendaftaran.
test("UAT-045 kartu menunggu: daftar akun menyuruh mengetik password sendiri di tab, bukan masuk ke akun", () => {
  const view = describeAgentApply(waitingRow("signup") as any, NOW); // hasilkan tampilan kartu dari baris di atas pada waktu NOW
  assert.equal(view.label, AGENT_AWAITING_SIGNUP_LABEL); // label kartu = label khusus "menunggu daftar akun"
  assert.equal(view.tone, "waiting"); // nada kartu: menunggu (bukan error)
  assert.match(view.hint, /Ketik password sendiri/); // petunjuk menyuruh pengguna mengetik password sendiri
  assert.match(view.hint, /tidak pernah mengetik atau menyimpan password/); // petunjuk menegaskan password tidak pernah diketik atau disimpan Applify
  assert.match(view.hint, /tab yang sama/); // petunjuk menyebut tab yang sama (pengguna tidak perlu membuka tab baru)
  assert.equal(loginTabInstruction("signup"), SIGNUP_TAB_INSTRUCTION); // instruksi tab untuk "signup" harus persis konstanta pendaftaran
  assert.match(SIGNUP_TAB_INSTRUCTION, /kolom yang disorot/); // instruksi menyebut kolom yang disorot
});

// Yang dijamin: langkah "lengkapi profil" punya status jelas dan login lama (tanpa handoff_kind) tetap berfungsi.
test("UAT-045 kartu menunggu: lengkapi profil punya status jelas; login lama tetap", () => {
  const profile = describeAgentApply(waitingRow("profile") as any, NOW); // baris dengan handoff profile
  assert.equal(profile.label, AGENT_AWAITING_PROFILE_LABEL); // label profil
  assert.match(profile.hint, /belum tersedia/); // petunjuk bilang kolom belum tersedia
  assert.equal(loginTabInstruction("profile"), PROFILE_TAB_INSTRUCTION); // instruksi tab sesuai konstanta profil

  const legacy = describeAgentApply(waitingRow() as any, NOW); // baris lama tanpa handoff_kind (data sebelum fitur ini ada)
  assert.equal(legacy.label, AGENT_AWAITING_LOGIN_LABEL); // jatuh ke label login lama
  assert.equal(loginTabInstruction(null), LOGIN_TAB_INSTRUCTION); // null memakai instruksi login bawaan
  // Nilai asing di details tidak dibaca (penjaga terhadap data tak terduga).
  // Nilai asing di details tidak dibaca.
  assert.equal(agentLogFacts({ status: "awaiting_login", details: { channel: "extension", handoff_kind: "x" } }).handoff_kind, undefined); // handoff_kind "x" tidak dikenal, hasilnya undefined
});

// Yang dijamin: portal yang meminta akun baru tidak lagi memunculkan petunjuk lama "buka Chrome/Edge dan jalankan ekstensi".
test("UAT-045 incomplete auth_required dari ekstensi: tidak lagi menyuruh membuka Chrome dan menjalankan ekstensi", () => {
  const facts = agentLogFacts({ // bangun fakta dari log incomplete / auth_required
    status: "incomplete", // waktu log
    created_at: "2026-12-03T09:19:20.027Z", // details: kanal ekstensi, alasan auth_required, handoff signup
    details: { channel: "extension", reason: "auth_required", final_url: JOB_URL, fields_filled: 0, handoff_kind: "signup" },
  // Bungkus fakta menjadi baris lamaran yang sudah selesai (completed) dari ekstensi.
  });
  const view = describeAgentApply({ status: "completed", job_type: "extension_apply", ...facts } as any, NOW); // hasilkan tampilan
  assert.equal(view.label, "Portal meminta akun baru"); // label khusus untuk portal yang minta akun baru
  assert.doesNotMatch(view.hint, /Chrome\/Edge/); // petunjuk lama tentang Chrome/Edge tidak boleh muncul
  assert.match(view.hint, /kolom yang disorot/); // petunjuk menyebut kolom yang disorot
});

// Yang dijamin: halaman beranda portal dan halaman profil punya label masing-masing, bukan label generik.
test("UAT-045 beranda portal dan halaman profil punya label sendiri", () => {
  const home = describeAgentApply( // lamaran incomplete dengan alasan off_job_page (agen salah mendarat di beranda)
    { status: "completed", job_type: "extension_apply", ...agentLogFacts({ status: "incomplete", details: { channel: "extension", reason: "off_job_page", final_url: "https://dealls.com/" } }) } as any, // details: alasan off_job_page, URL beranda
    NOW // NOW tetap sama
  );
  assert.equal(home.label, AGENT_OFF_JOB_PAGE_LABEL); // label halaman bukan lowongan
  assert.match(home.hint, /tanpa mengisi atau mengirim/); // petunjuk bilang agen tidak mengisi atau mengirim apa pun
  const profile = describeAgentApply( // kasus kedua: profil portal belum lengkap
    { status: "completed", job_type: "extension_apply", ...agentLogFacts({ status: "incomplete", details: { channel: "extension", reason: "profile_incomplete" } }) } as any, // alasan profile_incomplete
    NOW
  );
  assert.equal(profile.label, AGENT_AWAITING_PROFILE_LABEL); // label menunggu profil
});

// Yang dijamin: komponen kartu memakai fungsi petunjuk tab sesuai jenis langkah (pengaitan UI, dites lewat teks source).
test("UAT-045 komponen kartu memakai petunjuk tab sesuai jenis langkah", () => {
  const card = readFileSync(new URL("../src/components/AgentApplyStatus.tsx", import.meta.url), "utf8"); // baca source komponen kartu sebagai string
  assert.match(card, /loginTabInstruction\(row\?\.handoff_kind\)/); // regex mencari pemanggilan loginTabInstruction(row?.handoff_kind); bila dihapus, kartu kembali ke petunjuk generik
});

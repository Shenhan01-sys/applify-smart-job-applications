// Tes unit + pembaca-source untuk src/lib/dashboardUrgent.ts (summarizeUrgentActions), settingsProfileFallback.ts (mergeIdentityFromProfile), agentApplyRows.ts, approvalTabs.ts, serta halaman dashboard dan automation-settings.
// Jalankan: node --test pada file tes ini. Tujuan: Beranda menghitung tindakan mendesak (persetujuan menunggu, OTP, pertanyaan agen) dengan benar, dan pengaturan agen melengkapi identitas kosong dari Profil tanpa menimpa isian pengguna.
// Padanan Laravel: unit test service ringkasan dashboard dan helper sinkron data profil.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes pembaca-source
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts"; // menyusun baris status agen dari antrean dan log
import { emptyPlacementData } from "../src/lib/approvalTabs.ts"; // data penempatan kartu kosong sebagai dasar
import { summarizeUrgentActions } from "../src/lib/dashboardUrgent.ts"; // peringkas tindakan mendesak untuk Beranda
import { mergeIdentityFromProfile } from "../src/lib/settingsProfileFallback.ts"; // penggabung identitas dari Profil ke pengaturan agen

// Tes unit: hitungan persetujuan menunggu yang masih aktif, OTP menunggu kode, dan pertanyaan agen.
test("E2E-06: summarizeUrgentActions menghitung persetujuan pending aktif, OTP menunggu kode, dan pertanyaan agen", () => {
  const now = Date.parse("2026-11-26T10:00:00Z"); // waktu tetap agar tes deterministik
  const queueRows = [ // dua tugas antrean: satu menunggu OTP, satu menunggu jawaban
    { id: "q-otp", job_type: "apply", status: "processing", created_at: "2026-11-26T09:58:00Z", payload: { approval_request_id: "apr-otp" } },
    { id: "q-ask", job_type: "apply", status: "completed", created_at: "2026-11-26T09:50:00Z", payload: { approval_request_id: "apr-ask" } },
  ];
  const applyLogs = [ // dua log agen: awaiting_code dan ready dengan pertanyaan
    {
      status: "awaiting_code", // log menunggu kode OTP enam digit
      created_at: "2026-11-26T09:59:00Z",
      details: { queue_job_id: "q-otp", awaiting_until: "2026-11-26T10:05:00Z", code_length: 6 },
    },
    {
      status: "ready", // log siap dengan satu pertanyaan wajib
      created_at: "2026-11-26T09:51:00Z",
      details: {
        queue_job_id: "q-ask",
        questions: [{ key: "q1", label: "Ekspektasi gaji?", kind: "text", required: true }],
      },
    },
  ];
  const summary = summarizeUrgentActions({ // hitung ringkasan
    now,
    pendingApprovals: [ // tiga persetujuan menunggu: satu aktif, satu kedaluwarsa, satu sudah disetujui
      { id: "p-active", status: "pending", expires_at: "2026-11-26T12:00:00Z" },
      { id: "p-expired", status: "pending", expires_at: "2026-11-26T09:00:00Z" },
      { id: "p-approved", status: "approved", expires_at: "2026-11-26T12:00:00Z" },
    ],
    history: [ // riwayat: dua persetujuan disetujui
      { id: "apr-otp", status: "approved", expires_at: "2026-11-26T12:00:00Z" },
      { id: "apr-ask", status: "approved", expires_at: "2026-11-26T12:00:00Z" },
    ],
    data: { ...emptyPlacementData(), agentKnown: true, agent: buildAgentApplyRows(queueRows, applyLogs, []) }, // data penempatan dengan baris agen dari antrean dan log
  });

  assert.equal(summary.pendingApprovalsCount, 1); // hanya satu persetujuan menunggu yang aktif
  assert.equal(summary.awaitingCodeCount, 1); // satu menunggu kode OTP
  assert.equal(summary.pendingQuestionsCount, 1); // satu pertanyaan agen
  assert.equal(summary.unverifiedCount, 0);
  assert.equal(summary.total, 3); // total tiga tindakan
});

// Tes unit: identitas kosong dilengkapi dari Profil, tanpa menimpa isian pengaturan agen atau kolom gaji.
test("E2E-06: mergeIdentityFromProfile melengkapi kolom identitas kosong dari Profil tanpa menimpa pengaturan agen atau kolom gaji", () => {
  const { settings, syncedFields } = mergeIdentityFromProfile(
    { // pengaturan agen: nama sudah diisi, gaji dan masa pemberitahuan kosong
      first_name: "SudahDiisi",
      desired_salary: null,
      notice_period: null,
    },
    { // data profil
      full_name: "Budi Santoso",
      phone: "08123456789",
      location: "Jakarta Selatan, Indonesia",
      linkedin_url: "https://linkedin.com/in/budi",
      portfolio_url: "https://budi.dev",
    },
  );

  // first_name sudah diisi tidak tertimpa oleh full_name
  assert.equal(settings.first_name, "SudahDiisi"); // telepon diisi dari profil
  assert.equal(settings.phone_number, "08123456789"); // kota diambil dari bagian pertama lokasi
  assert.equal(settings.current_city, "Jakarta Selatan"); // tautan LinkedIn diisi
  assert.equal(settings.linkedin_url, "https://linkedin.com/in/budi");
  assert.equal(settings.website, "https://budi.dev");
  assert.equal(settings.desired_salary, null); // kolom gaji tidak disentuh
  assert.equal(settings.notice_period, null);
  assert.deepEqual(syncedFields, ["phone_number", "current_city", "linkedin_url", "website"]); // daftar kolom yang disinkronkan

  // Jika first_name dan last_name kosong semua, full_name dipecah bersih
  const fresh = mergeIdentityFromProfile({}, { full_name: "Siti Aminah Putri" }); // nama depan dan belakang kosong: nama lengkap dipecah
  assert.equal(fresh.settings.first_name, "Siti"); // nama depan Siti
  assert.equal(fresh.settings.last_name, "Aminah Putri");
});

// Tes pembaca-source: dashboard merender banner tindakan mendesak dan pengaturan agen memuat fallback profil.
test("E2E-06: dashboard.tsx merender banner tindakan mendesak dan automation-settings memuat fallback profil", () => {
  const dash = readFileSync(new URL("../src/routes/dashboard.tsx", import.meta.url), "utf8"); // source dashboard
  const auto = readFileSync(new URL("../src/routes/automation-settings.tsx", import.meta.url), "utf8"); // source pengaturan agen
  assert.match(dash, /data-testid="dashboard-urgent-actions"/); // wajib: banner dengan testid
  assert.match(dash, /summarizeUrgentActions/); // wajib: memakai peringkas
  assert.match(dash, /urgentLines\(urgent\)/);
  assert.match(auto, /mergeIdentityFromProfile/); // wajib: pengaturan memakai penggabung identitas
  assert.match(auto, /profile-identity-sync-note/); // wajib: catatan sinkron identitas
});

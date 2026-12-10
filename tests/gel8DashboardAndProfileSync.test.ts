// Tes unit + pembaca-source untuk src/lib/dashboardUrgent.ts (summarizeUrgentActions), settingsProfileFallback.ts (mergeIdentityFromProfile), agentApplyRows.ts, approvalTabs.ts, serta halaman dashboard dan automation-settings.
// Jenis tes: gabungan unit test logika murni (tanpa jaringan/DB) dan tes pembaca teks source memakai `readFileSync` + regex untuk memastikan wiring antarhalaman tetap terpasang.
// Jalankan: `node --test tests/gel8DashboardAndProfileSync.test.ts`. Tujuan: Beranda menghitung tindakan mendesak (persetujuan menunggu, OTP, pertanyaan agen) dengan benar, dan pengaturan agen melengkapi identitas kosong dari Profil tanpa menimpa isian pengguna.
// Perbandingan Laravel (Applify tidak memakai PHP): setara unit test PHPUnit/Pest untuk service ringkasan dashboard dan helper sinkronisasi profil, plus tes inspeksi file Blade/controller.
import { test } from "node:test"; // runner tes bawaan Node.js (mirip fungsi test() di Pest; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // pembanding ketat nilai dan objek (setara assertSame/assertEquals di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import { readFileSync } from "node:fs"; // baca isi file source sebagai string untuk verifikasi pemasangan fungsi di halaman React
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts"; // menyusun baris status agen dari antrean dan log
import { emptyPlacementData } from "../src/lib/approvalTabs.ts"; // data penempatan kartu kosong sebagai dasar
import { summarizeUrgentActions } from "../src/lib/dashboardUrgent.ts"; // peringkas tindakan mendesak untuk Beranda
import { mergeIdentityFromProfile } from "../src/lib/settingsProfileFallback.ts"; // penggabung identitas dari Profil ke pengaturan agen

// Menjamin: ringkasan tindakan mendesak di Beranda hanya menghitung persetujuan pending yang belum kedaluwarsa, tugas yang sedang menunggu kode OTP, dan tugas yang menunggu jawaban pertanyaan agen.
// Kenapa penting: mencegah angka notifikasi di Beranda menggelembung oleh persetujuan yang sudah kedaluwarsa atau sudah disetujui, serta memastikan permintaan OTP/pertanyaan tidak terlewat.
// Input: waktu acuan tetap, 2 baris antrean (OTP & pertanyaan), 2 log agen terkait, 3 persetujuan (1 aktif, 1 kedaluwarsa, 1 sudah disetujui), dan 2 riwayat persetujuan.
// Harapan: pending aktif = 1, awaitingCode = 1, pendingQuestions = 1, unverified = 0, total = 3.
test("E2E-06: summarizeUrgentActions menghitung persetujuan pending aktif, OTP menunggu kode, dan pertanyaan agen", () => {
  const now = Date.parse("2026-11-26T10:00:00Z"); // waktu acuan tetap (epoch ms) agar cek kedaluwarsa deterministik
  // Fixture antrean tiruan di memori (dipalsukan supaya tidak butuh Supabase atau worker aktif).
  const queueRows = [ // dua baris antrean lamaran: satu sedang diproses menunggu OTP, satu selesai sementara menunggu jawaban
    { id: "q-otp", job_type: "apply", status: "processing", created_at: "2026-11-26T09:58:00Z", payload: { approval_request_id: "apr-otp" } }, // tugas antrean untuk kartu OTP
    { id: "q-ask", job_type: "apply", status: "completed", created_at: "2026-11-26T09:50:00Z", payload: { approval_request_id: "apr-ask" } }, // tugas antrean untuk kartu pertanyaan agen
  ];
  // Fixture log agen yang berpasangan dengan queueRows lewat `queue_job_id`.
  const applyLogs = [ // dua log agen: awaiting_code dan ready dengan pertanyaan wajib
    {
      status: "awaiting_code", // log menandakan portal meminta kode OTP enam digit dari pengguna
      created_at: "2026-11-26T09:59:00Z", // waktu log lebih baru daripada pembuatan tugas
      details: { queue_job_id: "q-otp", awaiting_until: "2026-11-26T10:05:00Z", code_length: 6 }, // batas waktu tunggu OTP masih di masa depan (10:05 > 10:00)
    },
    {
      status: "ready", // log menandakan worker siap lanjut tetapi butuh jawaban pertanyaan wajib
      created_at: "2026-11-26T09:51:00Z", // cap waktu log pertanyaan
      details: { // detail pertanyaan yang harus dijawab pengguna
        queue_job_id: "q-ask", // mengaitkan log ini ke tugas antrean q-ask
        questions: [{ key: "q1", label: "Ekspektasi gaji?", kind: "text", required: true }], // satu pertanyaan wajib bertipe teks
      },
    },
  ];
  const summary = summarizeUrgentActions({ // jalankan agregator tindakan mendesak Beranda
    now, // teruskan waktu acuan tetap
    pendingApprovals: [ // tiga persetujuan contoh: hanya p-active yang masih aktif dan berstatus pending
      { id: "p-active", status: "pending", expires_at: "2026-11-26T12:00:00Z" }, // aktif: status pending dan kedaluwarsa masih 2 jam lagi
      { id: "p-expired", status: "pending", expires_at: "2026-11-26T09:00:00Z" }, // kedaluwarsa: jam 09:00 sudah lewat dari now (10:00), harus diabaikan
      { id: "p-approved", status: "approved", expires_at: "2026-11-26T12:00:00Z" }, // sudah disetujui: bukan pending lagi, harus diabaikan
    ],
    history: [ // riwayat persetujuan yang sudah disetujui sehingga status agennya dipantau di Beranda
      { id: "apr-otp", status: "approved", expires_at: "2026-11-26T12:00:00Z" }, // pasangan persetujuan untuk tugas OTP
      { id: "apr-ask", status: "approved", expires_at: "2026-11-26T12:00:00Z" }, // pasangan persetujuan untuk tugas pertanyaan agen
    ],
    data: { ...emptyPlacementData(), agentKnown: true, agent: buildAgentApplyRows(queueRows, applyLogs, []) }, // gabungkan data penempatan dengan baris status agen yang sudah dibangun
  });

  assert.equal(summary.pendingApprovalsCount, 1); // memastikan hanya 1 persetujuan pending yang belum kedaluwarsa ikut dihitung
  assert.equal(summary.awaitingCodeCount, 1); // memastikan 1 tugas yang menunggu kode OTP terdeteksi di Beranda
  assert.equal(summary.pendingQuestionsCount, 1); // memastikan 1 tugas dengan pertanyaan wajib terdeteksi di Beranda
  assert.equal(summary.unverifiedCount, 0); // memastikan tidak ada kartu berstatus belum terverifikasi pada skenario ini
  assert.equal(summary.total, 3); // memastikan total tindakan mendesak adalah jumlah tepat ketiga kategori (1 + 1 + 1)
});

// Menjamin: sinkronisasi fallback profil ke pengaturan agen hanya mengisi kolom identitas yang masih kosong, tidak menimpa isian pengguna maupun kolom sensitif gaji/notice period, dan memecah nama lengkap bila nama depan/belakang kosong.
// Kenapa penting: mencegah data yang sudah sengaja diatur pengguna di pengaturan agen tertimpa ulang, sekaligus menghindari pengisian ganda bagi pengguna baru.
// Input: pengaturan sebagian terisi (`first_name: "SudahDiisi"`, `desired_salary: null`) digabung dengan profil lengkap; lalu pengaturan kosong dengan nama lengkap 3 kata.
// Harapan: `first_name` tetap "SudahDiisi", telepon/kota/LinkedIn/website terisi dari profil, gaji & masa pemberitahuan tetap null, `syncedFields` akurat, dan nama 3 kata terpecah jadi depan + sisanya.
test("E2E-06: mergeIdentityFromProfile melengkapi kolom identitas kosong dari Profil tanpa menimpa pengaturan agen atau kolom gaji", () => {
  const { settings, syncedFields } = mergeIdentityFromProfile( // jalankan penggabungan murni tanpa mutasi DB
    { // fixture pengaturan agen yang sudah sebagian diisi pengguna
      first_name: "SudahDiisi", // sudah ada nilai: wajib dipertahankan
      desired_salary: null, // fakta pribadi gaji: tidak boleh diisi otomatis dari profil
      notice_period: null, // masa pemberitahuan: tidak boleh diisi otomatis dari profil
    },
    { // fixture profil lengkap pengguna sebagai sumber fallback
      full_name: "Budi Santoso", // nama lengkap di profil tidak boleh menimpa first_name yang sudah diisi
      phone: "08123456789", // nomor telepon profil untuk mengisi phone_number kosong
      location: "Jakarta Selatan, Indonesia", // lokasi lengkap yang kota depannya dipotong untuk current_city
      linkedin_url: "https://linkedin.com/in/budi", // tautan LinkedIn profil
      portfolio_url: "https://budi.dev", // tautan portofolio dipetakan ke kolom website
    },
  );

  // first_name sudah diisi tidak tertimpa oleh full_name
  assert.equal(settings.first_name, "SudahDiisi"); // memastikan nilai nama depan yang sudah ditulis pengguna tidak tertimpa
  assert.equal(settings.phone_number, "08123456789"); // memastikan nomor telepon kosong dilengkapi dari profil
  assert.equal(settings.current_city, "Jakarta Selatan"); // memastikan nama kota diambil dari segmen pertama lokasi sebelum koma
  assert.equal(settings.linkedin_url, "https://linkedin.com/in/budi"); // memastikan URL LinkedIn kosong terisi dari profil
  assert.equal(settings.website, "https://budi.dev"); // memastikan URL portofolio profil mengisi kolom website
  assert.equal(settings.desired_salary, null); // memastikan kolom gaji tetap kosong agar hanya diisi manual oleh pengguna
  assert.equal(settings.notice_period, null); // memastikan masa pemberitahuan tetap kosong dan tidak dikarang
  assert.deepEqual(syncedFields, ["phone_number", "current_city", "linkedin_url", "website"]); // memastikan daftar kolom yang baru disinkronkan tercatat tepat untuk banner info UI

  // Jika first_name dan last_name kosong semua, full_name dipecah bersih
  const fresh = mergeIdentityFromProfile({}, { full_name: "Siti Aminah Putri" }); // skenario pengguna baru dengan pengaturan kosong
  assert.equal(fresh.settings.first_name, "Siti"); // memastikan kata pertama menjadi nama depan
  assert.equal(fresh.settings.last_name, "Aminah Putri"); // memastikan sisa kata sesudah spasi pertama menjadi nama belakang utuh
});

// Menjamin: halaman Beranda (`dashboard.tsx`) benar-benar memasang banner tindakan mendesak dan halaman pengaturan agen (`automation-settings.tsx`) memanggil `mergeIdentityFromProfile`.
// Kenapa penting: memastikan fungsi murni yang lulus unit test tidak sekadar ada di pustaka, melainkan benar-benar terpasang di komponen halaman produksi.
// Input: isi teks mentah file `src/routes/dashboard.tsx` dan `src/routes/automation-settings.tsx`.
// Harapan: kedua file memuat penanda testid, pemanggilan helper, dan catatan sinkronisasi identitas yang sesuai.
test("E2E-06: dashboard.tsx merender banner tindakan mendesak dan automation-settings memuat fallback profil", () => {
  const dash = readFileSync(new URL("../src/routes/dashboard.tsx", import.meta.url), "utf8"); // baca source halaman Beranda secara sinkron
  const auto = readFileSync(new URL("../src/routes/automation-settings.tsx", import.meta.url), "utf8"); // baca source halaman pengaturan agen
  assert.match(dash, /data-testid="dashboard-urgent-actions"/); // memastikan banner tindakan mendesak dirender dengan testid stabil untuk E2E
  assert.match(dash, /summarizeUrgentActions/); // memastikan Beranda menghitung ringkasan memakai helper yang sudah diuji
  assert.match(dash, /urgentLines\(urgent\)/); // memastikan baris teks mendesak ditampilkan lewat formatter urgentLines
  assert.match(auto, /mergeIdentityFromProfile/); // memastikan pengaturan agen memanggil fallback identitas dari Profil
  assert.match(auto, /profile-identity-sync-note/); // memastikan pengguna melihat catatan visual ketika data diisi otomatis dari Profil
});

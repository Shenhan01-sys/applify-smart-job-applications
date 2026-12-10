// Tes unit untuk src/lib/applyChannel.ts, agentEvidence.ts, agentApplyStatus.ts, dan offPortal.ts: lowongan berupa Google Form diklasifikasi untuk agen server (worker) dengan cadangan ekstensi.
// Jenis tes: unit test murni tanpa jaringan atau database; seluruh objek lowongan dan baris log agen dibuat sebagai fixture sintetis di memori.
// Jalankan: `node --test tests/googleFormsHandoff.test.ts`. Konsep: handoff = agen server menyerahkan formulir ke ekstensi pengguna bila berhenti (unggah berkas, pertanyaan wajib kosong, atau login Google).
// Konsep pengujian: `node:test` menjalankan tiap skenario secara terisolasi dan `node:assert/strict` mengecek kesamaan nilai secara ketat tanpa konversi tipe otomatis.
// Perbandingan Laravel (Applify tidak memakai PHP): setara unit test PHPUnit/Pest dengan `assertSame` pada service pengklasifikasi kanal dan view model status job memakai data array log contoh.
import test from "node:test"; // runner tes bawaan Node.js (mirip fungsi test() di Pest; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // modul pembanding ketat (setara assertSame di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import { classifyJobChannel } from "../src/lib/applyChannel.ts"; // pengklasifikasi kanal lamaran
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembaca fakta log agen
import { describeLogOutcome } from "../src/lib/agentApplyStatus.ts"; // tampilan hasil log agen
import { describeOffPortalChannel } from "../src/lib/offPortal.ts"; // label kanal untuk lowongan off-portal

// Menjamin: lowongan dari poster yang memuat tautan Google Form diklasifikasi sebagai kanal Google Form milik agen server (worker) dengan cadangan ekstensi, bukan hanya manual.
// Kenapa penting: mencegah lowongan Google Form salah dilabeli manual sehingga pengguna kehilangan otomasi pengisian formulir lewat agen maupun ekstensi.
// Input: objek lowongan sintetis bersumber poster dengan URL `docs.google.com/forms/.../viewform`, lalu diteruskan ke `describeOffPortalChannel`.
// Harapan: platform `google_forms`, worker dan ekstensi aktif, tidak `manualOnly`, dan label lencana seragam "Google Form · Agen".
test("Gelombang 4 Google Forms: klasifikasi mengarahkan ke Agen (worker) dengan cadangan ekstensi", () => {
  const c = classifyJobChannel({ // fixture lowongan dari poster dengan tautan Google Form (dipalsukan agar tidak perlu baca DB)
    platform_source: "off_portal_poster", // sumber lowongan: hasil impor poster di luar portal kerja
    external_url: "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform", // URL formulir Google Form sintetis
  });
  assert.equal(c.platform, "google_forms"); // memastikan pengklasifikasi mengenali URL sebagai platform google_forms
  assert.equal(c.autoWorkerSupported, true); // memastikan agen server diizinkan mencoba pengisian otomatis terlebih dahulu
  assert.equal(c.extensionSupported, true); // memastikan ekstensi browser tetap menjadi cadangan bila worker terhenti
  assert.equal(c.manualOnly, false); // memastikan lowongan tidak diturunkan menjadi mode lamar manual saja
  assert.equal(c.badgeLabel, "Google Form · Agen"); // memastikan lencana UI menampilkan jenis formulir dan jalur agen secara jujur

  const off = describeOffPortalChannel({ // fixture input label off-portal memakai hasil klasifikasi kanal di atas
    formProvider: "google_forms", // penyedia formulir terdeteksi sebagai Google Forms
    applyUrl: "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform", // tautan lamaran mengarah ke formulir yang sama
    applyEmail: null, // tidak ada jalur email HR pada lowongan ini
    whatsappUrl: null, // tidak ada jalur WhatsApp pada lowongan ini
    channel: c, // objek hasil klasifikasi kanal diteruskan utuh
  });
  assert.equal(off.label, "Google Form · Agen"); // memastikan label kartu off-portal konsisten dengan lencana kanal
});

// Menjamin: saat agen berhenti pada Google Form dan melakukan handoff ke ekstensi, detail pertanyaan wajib serta alasan pengalihan terbaca utuh sampai ke teks kartu UI.
// Kenapa penting: tanpa meneruskan alasan dan daftar pertanyaan wajib yang belum terjawab, pengguna bingung kenapa lamaran berhenti dan tidak tahu pertanyaan mana yang harus dijawab.
// Input: fixture baris log agen berstatus `incomplete` dengan flag `extension_handoff: true`, alasan `missing_required`, dan satu pertanyaan textarea wajib.
// Harapan: `agentLogFacts` mempertahankan flag handoff, alasan, dan daftar pertanyaan; `describeLogOutcome` menampilkan label dan petunjuk yang menyebut pertanyaan tersebut.
test("Gelombang 4 Google Forms handoff: setelah handoff log membawa pertanyaan wajib dan alasan pengalihan", () => {
  // Worker berhenti karena unggah berkas / pertanyaan wajib kosong / login Google -> tampil "Lanjutkan di ekstensi"
  // Fixture baris log tiruan dari tabel log agen (dipalsukan di memori agar tes tidak tergantung antrean worker nyata).
  const logRow = agentLogFacts({ // parse baris log mentah menjadi struktur fakta siap pakai UI
    status: "incomplete", // status worker berhenti sebelum kirim karena masih butuh masukan pengguna
    created_at: "2026-11-26T00:25:00Z", // cap waktu tetap supaya hasil tes deterministik
    details: { // muatan JSON detail kejadian dari worker
      reason: "google_forms_missing_required", // kode alasan teknis dari alur Google Forms
      extension_handoff: true, // penanda bahwa tugas dialihkan agar bisa dilanjutkan di ekstensi
      handoff_reason: "missing_required", // kategori alasan handoff: ada pertanyaan wajib kosong
      remaining_required: ["Ceritakan proyek sistem terdistribusi tersulitmu"], // daftar label pertanyaan yang masih kosong
      questions: [ // struktur pertanyaan terformat untuk dirender di kartu persetujuan/ekstensi
        { key: "ceritakan proyek sistem terdistribusi tersulitmu", label: "Ceritakan proyek sistem terdistribusi tersulitmu", kind: "textarea" }, // satu pertanyaan esai wajib
      ],
    },
  });

  assert.equal(logRow.extension_handoff, true); // memastikan penanda pengalihan ke ekstensi tidak hilang saat parsing log
  assert.equal(logRow.handoff_reason, "missing_required"); // memastikan alasan handoff tetap terbaca sebagai pertanyaan wajib kosong
  assert.equal(logRow.questions?.length, 1); // memastikan tepat satu pertanyaan wajib ikut terbawa ke antarmuka kartu

  const view = describeLogOutcome(logRow); // ubah fakta log menjadi label dan petunjuk berbahasa Indonesia untuk pengguna
  assert.ok(view); // memastikan hasil ringkasan tampilan tidak null agar kartu bisa menampilkan status handoff
  assert.match(view.label, /pertanyaan wajib yang belum terjawab/i); // memastikan judul status menjelaskan bahwa ada pertanyaan wajib belum terjawab
  assert.match(view.hint, /Ceritakan proyek sistem terdistribusi tersulitmu/); // memastikan petunjuk menyebut teks pertanyaan asli agar pengguna langsung tahu yang perlu diisi
});

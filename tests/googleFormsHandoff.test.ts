// Tes unit untuk src/lib/applyChannel.ts, agentEvidence.ts, agentApplyStatus.ts, dan offPortal.ts: lowongan berupa Google Form diklasifikasi untuk agen server (worker) dengan cadangan ekstensi.
// Jalankan: node --test pada file tes ini. Konsep: handoff = agen server menyerahkan formulir ke ekstensi pengguna bila berhenti (unggah berkas, pertanyaan wajib kosong, atau login Google).
// Padanan Laravel: unit test pengklasifikasi kanal dan view model status job dengan data log contoh.
import test from "node:test";
import assert from "node:assert/strict";
import { classifyJobChannel } from "../src/lib/applyChannel.ts"; // pengklasifikasi kanal lamaran
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembaca fakta log agen
import { describeLogOutcome } from "../src/lib/agentApplyStatus.ts"; // tampilan hasil log agen
import { describeOffPortalChannel } from "../src/lib/offPortal.ts"; // label kanal untuk lowongan off-portal

// Tes: Google Form diklasifikasi ke agen worker dengan cadangan ekstensi.
test("Gelombang 4 Google Forms: klasifikasi mengarahkan ke Agen (worker) dengan cadangan ekstensi", () => {
  const c = classifyJobChannel({ // lowongan dari poster dengan tautan Google Form
    platform_source: "off_portal_poster",
    external_url: "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform",
  });
  assert.equal(c.platform, "google_forms"); // platform dikenali: google_forms
  assert.equal(c.autoWorkerSupported, true); // agen server didukung
  assert.equal(c.extensionSupported, true);
  assert.equal(c.manualOnly, false);
  assert.equal(c.badgeLabel, "Google Form · Agen"); // lencana: Google Form, Agen

  const off = describeOffPortalChannel({ // label kanal off-portal dari klasifikasi yang sama
    formProvider: "google_forms",
    applyUrl: "https://docs.google.com/forms/d/e/1FAIpQLSeDemo/viewform",
    applyEmail: null,
    whatsappUrl: null,
    channel: c,
  });
  assert.equal(off.label, "Google Form · Agen"); // label sama dengan lencana
});

// Tes: setelah handoff, log membawa pertanyaan wajib dan alasan pengalihan, sehingga kartu menampilkan 'Lanjutkan di ekstensi'.
test("Gelombang 4 Google Forms handoff: setelah handoff log membawa pertanyaan wajib dan alasan pengalihan", () => {
  // Worker berhenti karena unggah berkas / pertanyaan wajib kosong / login Google -> tampil "Lanjutkan di ekstensi"
  const logRow = agentLogFacts({ // log agen berstatus belum selesai dengan pertanyaan wajib kosong
    status: "incomplete",
    created_at: "2026-11-26T00:25:00Z",
    details: {
      reason: "google_forms_missing_required",
      extension_handoff: true,
      handoff_reason: "missing_required",
      remaining_required: ["Ceritakan proyek sistem terdistribusi tersulitmu"],
      questions: [
        { key: "ceritakan proyek sistem terdistribusi tersulitmu", label: "Ceritakan proyek sistem terdistribusi tersulitmu", kind: "textarea" },
      ],
    },
  });

  assert.equal(logRow.extension_handoff, true); // pengalihan ke ekstensi tercatat
  assert.equal(logRow.handoff_reason, "missing_required"); // alasan: pertanyaan wajib kosong
  assert.equal(logRow.questions?.length, 1); // satu pertanyaan dibawa ke kartu

  const view = describeLogOutcome(logRow); // tampilan hasil log
  assert.ok(view);
  assert.match(view.label, /pertanyaan wajib yang belum terjawab/i); // label menyebut pertanyaan wajib belum terjawab
  assert.match(view.hint, /Ceritakan proyek sistem terdistribusi tersulitmu/); // petunjuk menyebut pertanyaan itu
});

// Tes unit + pembaca-source: src/lib/applyChannel.ts, approveOutcome.ts, jobFilters.ts, platforms.ts, dan src/components/AIJobScanner.tsx.
// Jalankan: node --test pada file tes ini. Tujuan: Teamtailor dan Manatal dikenali sebagai ATS publik yang bisa dicari dan dilamar oleh agen server.
// Aturan harus sama dengan backend (apply-channel). URL di bawah adalah URL nyata dari feed publik, bukan buatan.
// Padanan Laravel: unit test klasifikasi (enum kanal) plus test tampilan label sumber.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyJobChannel, approvalDispatchTarget } from "../src/lib/applyChannel.ts"; // pengklasifikasi kanal lamaran dan penentu tujuan pengiriman
import { approveRouteFor, afterApproveText } from "../src/lib/approveOutcome.ts"; // penentu rute setelah Setujui dan teksnya
import { isSupportedJobSource, isVisibleJob, SUPPORTED_PORTAL_SOURCES } from "../src/lib/jobFilters.ts"; // penyaring sumber lowongan yang didukung
import { platformLabel } from "../src/lib/platforms.ts"; // label tampilan nama sumber

/**
 * REQ-059: Teamtailor dan Manatal (careers-page.com) sebagai sumber lowongan yang bisa dicari dan dilamar. URL di bawah URL nyata
 * dari feed publik dan halaman formulir (GET 3 Des 2026). Aturannya harus sama dengan backend/services/apply-channel.ts
 * (tests/apply-channel-req059.test.ts di repo backend).
 */

const TT_FORM = "https://sdg.teamtailor.com/jobs/8819526-head-of-ai-hub/applications/new"; // URL formulir Teamtailor nyata
const MN_FORM = "https://www.careers-page.com/mamikos/job/5WW994R/apply"; // URL formulir Manatal nyata

// Tes: Teamtailor dan Manatal terklasifikasi ATS publik; agen server lebih dulu, ekstensi sebagai cadangan.
test("klasifikasi kanal: Teamtailor dan Manatal ATS publik, agen server lebih dulu, ekstensi cadangan", () => {
  for (const [platform, url] of [ // empat kombinasi: sumber asli dan sumber 'other' (dikenali dari URL)
    ["teamtailor", TT_FORM],
    ["manatal", MN_FORM],
    ["other", TT_FORM],
    ["other", MN_FORM],
  ] as const) {
    const c = classifyJobChannel({ platform_source: platform, external_url: url }); // klasifikasikan satu lowongan
    assert.equal(c.channel, "public_ats", `${platform} ${url}`); // kanal harus public_ats
    assert.equal(c.autoWorkerSupported, true); // agen worker didukung
    assert.equal(c.extensionSupported, true); // ekstensi didukung sebagai cadangan
    assert.equal(c.manualOnly, false); // bukan manual saja
    assert.equal(approvalDispatchTarget(c), "worker"); // tujuan persetujuan: worker
    assert.equal(c.badgeTone, "ats"); // nada lencana: ats
  }
  const lookalike = classifyJobChannel({ platform_source: "other", external_url: "https://careers-page.com.evil.example/mamikos/job/5WW994R" }); // URL tiruan (careers-page.com.evil...) bukan Manatal asli
  assert.equal(lookalike.channel, "external_web"); // jatuh ke external_web
  assert.equal(lookalike.autoWorkerSupported, false); // tidak boleh dikerjakan otomatis (anti spoofing domain)
});

// Tes: setelah Setujui, teks menyatakan agen server yang mengerjakan.
test("teks sesudah Setujui: Teamtailor dan Manatal dikerjakan agen server", () => {
  for (const p of ["teamtailor", "manatal", "TeamTailor"]) {
    assert.equal(approveRouteFor(p), "server_agent", p); // rute harus server_agent
    assert.match(afterApproveText(p), /agen Applify membuka formulir lowongan ini di server/); // teks menyebut agen membuka formulir di server
  }
});

// Tes: halaman Lowongan menampilkan lowongan kedua sumber yang punya tautan formulir.
test("halaman Lowongan menampilkan lowongan Teamtailor dan Manatal yang punya tautan formulir", () => {
  for (const src of ["teamtailor", "manatal"]) {
    assert.equal(isSupportedJobSource(src), true, src); // sumber didukung
    assert.equal(isVisibleJob({ status: "active", platform_source: src, external_url: src === "manatal" ? MN_FORM : TT_FORM }), true, src); // lowongan aktif dengan URL formulir terlihat
    assert.ok((SUPPORTED_PORTAL_SOURCES as readonly string[]).includes(src), src); // sumber terdaftar di daftar portal yang didukung
  }
});

// Tes: label di kartu tampil rapi (Teamtailor, Manatal).
test("nama sumber di kartu: Teamtailor dan Manatal", () => {
  assert.equal(platformLabel("teamtailor"), "Teamtailor"); // huruf kecil menjadi label berkapital
  assert.equal(platformLabel("Manatal"), "Manatal");
});

// Tes pembaca-source: pemindai menawarkan kedua sumber dan memilihnya secara bawaan; id sama dengan nama sumber di backend.
test("pemindai menawarkan dan memilih Teamtailor dan Manatal secara bawaan, id sama dengan nama sumber di backend", () => {
  const scanner = readFileSync(new URL("../src/components/AIJobScanner.tsx", import.meta.url), "utf8"); // source komponen pemindai lowongan
  assert.match(scanner, /id: 'teamtailor'/); // wajib: opsi teamtailor
  assert.match(scanner, /id: 'manatal'/); // wajib: opsi manatal
  assert.match(scanner, /DEFAULT_PLATFORMS = \[[^\]]*'teamtailor', 'manatal'\]/); // wajib: keduanya ada di daftar platform bawaan
});

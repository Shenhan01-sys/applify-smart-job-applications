// Menguji src/lib/modelLabel.ts (nama model AI yang ramah pengguna) dan src/lib/quotaStatus.ts (kuota dari respons Edge Function),
// serta teks AIApplyModal.tsx dan aiApplicationService.ts. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk helper pemformat + assertStringContainsString.
import { test } from "node:test";  // test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca file sebagai teks
import { aiPlanLabel, formatModelUsed, modelDisplay } from "../src/lib/modelLabel.ts";  // pemformat nama model dan label paket AI
import { quotaFromEdgeResponse } from "../src/lib/quotaStatus.ts";  // pembaca kuota dari respons server

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Kode model dari server (penyedia:model) diubah jadi nama yang mudah dibaca.
test("modelUsed dari Edge Function menjadi nama ramah pengguna", () => {
  assert.equal(formatModelUsed("gemini:gemini-3.5-flash-lite"), "Gemini 3.5 Flash-Lite");  // gemini ke nama ramah
  assert.equal(formatModelUsed("gemini:models/gemini-3.5-flash-lite-preview"), "Gemini 3.5 Flash-Lite");  // awalan models/ dan -preview dibuang
  assert.equal(formatModelUsed("anthropic:claude-haiku-5-5"), "Claude Haiku 5.5");  // Claude Haiku
  assert.equal(formatModelUsed("anthropic:claude-haiku-5-5-20261101"), "Claude Haiku 5.5");  // tanggal versi dibuang
  assert.equal(formatModelUsed("anthropic:claude-sonnet-5-5"), "Claude Sonnet 5.5");  // Claude Sonnet
  assert.equal(formatModelUsed("openrouter:deepseek/deepseek-v4-pro"), "DeepSeek V4 Pro");  // DeepSeek lewat OpenRouter
  assert.equal(formatModelUsed("deepseek/deepseek-v4-flash"), "DeepSeek V4 Flash");  // DeepSeek tanpa penyedia
  assert.equal(formatModelUsed("gemini:gemini-4-hydrogen"), "Gemini 4 Hydrogen");  // model baru yang belum dikenal
  assert.equal(formatModelUsed("gemini:gemini-4-argon"), "Gemini 4 Argon");  // model baru lainnya
});

// Model gratis Numes diberi tanda Numes, bukan slug mentah.
test("model gratis Numes diberi nama ramah dengan tanda Numes, bukan slug mentah dan bukan OpenRouter", () => {
  assert.equal(formatModelUsed("numes:z-ai/glm-5.3-flash:free"), "GLM 5.3 Flash (Numes)");  // GLM Numes
  assert.equal(formatModelUsed("numes:deepseek/deepseek-v4.1-flash:free"), "DeepSeek V4.1 Flash (Numes)");  // DeepSeek Numes
  // respons Numes bisa memakai nama model tanpa :free atau dengan titik diganti garis
  assert.equal(formatModelUsed("numes:z-ai/glm-5.3-flash"), "GLM 5.3 Flash (Numes)");  // tanpa :free
  assert.equal(formatModelUsed("numes:deepseek/deepseek-v4-1-flash:free"), "DeepSeek V4.1 Flash (Numes)");  // titik diganti garis
  // model Numes yang belum dikenal tetap ramah dan ditandai Numes
  assert.equal(formatModelUsed("numes:acme/foo-bar-5-5:free"), "Foo Bar 5.5 (Numes)");  // model Numes tak dikenal
  for (const v of ["numes:z-ai/glm-5.3-flash:free", "numes:deepseek/deepseek-v4.1-flash:free", "numes:acme/foo-bar-5-5:free"]) {  // tiga contoh
    assert.doesNotMatch(formatModelUsed(v)!, /[:/]|OpenRouter|gratis/, v);  // tidak ada karakter slug atau nama OpenRouter
  }
  // DeepSeek V4 Flash lama lewat OpenRouter tidak berubah
  assert.equal(formatModelUsed("deepseek/deepseek-v4-flash"), "DeepSeek V4 Flash");  // DeepSeek lama tidak berubah
  assert.equal(modelDisplay("numes:z-ai/glm-5.3-flash:free", "free"), "GLM 5.3 Flash (Numes)");  // tampilan model gabungan dengan paket
});

// Model gratis OpenRouter diberi tanda gratis; router tanpa nama model tidak diklaim model tertentu.
test("model gratis OpenRouter diberi tanda gratis; router tanpa nama model tidak diklaim sebagai model tertentu", () => {
  assert.equal(formatModelUsed("openrouter:google/gemma-4-31b-it:free"), "Gemma 4 31B (gratis, OpenRouter)");  // Gemma gratis
  assert.equal(formatModelUsed("openrouter:nvidia/nemotron-3-super:free"), "NVIDIA Nemotron 3 Super (gratis, OpenRouter)");  // Nemotron gratis
  assert.equal(formatModelUsed("openrouter/free"), "Model gratis OpenRouter");  // router tanpa nama
  assert.equal(formatModelUsed("openrouter:openrouter/free"), "Model gratis OpenRouter");  // dengan awalan
});

// Model tak dikenal tetap ramah dan tidak menampilkan slug mentah.
test("model tak dikenal tetap ramah dan tidak menampilkan slug mentah", () => {
  assert.equal(formatModelUsed("openrouter:acme/foo-bar-5-5"), "Foo Bar 5.5");  // model OpenRouter tak dikenal
  assert.equal(formatModelUsed("anthropic:claude-opus-6-0-20270101"), "Claude Opus 6.0");  // Claude versi baru
  for (const v of ["gemini:gemini-3.5-flash-lite", "anthropic:claude-haiku-5-5", "openrouter:google/gemma-4-31b-it:free"]) {  // tiga contoh
    assert.doesNotMatch(formatModelUsed(v)!, /[:/]|-it\b/, v);  // tidak ada karakter slug
  }
});

// Nilai kosong atau bukan teks menghasilkan null; layar lalu memakai label paket.
test("nilai kosong atau bukan teks menghasilkan null, jadi layar memakai label paket", () => {
  for (const v of [undefined, null, "", "   ", 42, {}, []]) assert.equal(formatModelUsed(v), null, String(v));  // semua input tak valid -> null
  assert.equal(modelDisplay(undefined, "free"), "AI paket Free");  // tanpa model, paket Free
  assert.equal(modelDisplay(null, "pro"), "AI paket Pro");  // tanpa model, paket Pro
  assert.equal(modelDisplay("gemini:gemini-3.5-flash-lite", "free"), "Gemini 3.5 Flash-Lite");  // model ada -> nama model
});

// Label paket tidak menyebut model dan tidak memakai kata gratis.
test("label paket tidak menyebut model tertentu dan tidak memakai kata 'gratis'", () => {
  assert.equal(aiPlanLabel("free"), "AI paket Free");  // paket Free
  assert.equal(aiPlanLabel("pro"), "AI paket Pro");  // paket Pro
  assert.doesNotMatch(aiPlanLabel("free"), /gratis|gemini|claude|openrouter/i);  // tidak memuat gratis atau nama model
});

// Kuota dari respons Edge Function dibaca apa adanya, termasuk batas paket Pro.
test("kuota dari respons Edge Function (sudah diparse) dibaca apa adanya, termasuk batas paket Pro", () => {
  assert.deepEqual(quotaFromEdgeResponse({ quota: 10, used: 1, remaining: 9, allowed: true }), { quota: 10, used: 1, remaining: 9, allowed: true });  // paket Free 10 draf
  assert.deepEqual(quotaFromEdgeResponse({ quota: 20, used: 3, remaining: 17, allowed: true }), { quota: 20, used: 3, remaining: 17, allowed: true });  // paket Pro 20 draf
  assert.deepEqual(quotaFromEdgeResponse({ quota: 10, used: 10, remaining: 0, allowed: false }), { quota: 10, used: 10, remaining: 0, allowed: false });  // kuota habis: allowed false
  // used tidak ada: dihitung dari sisa
  assert.deepEqual(quotaFromEdgeResponse({ quota: 10, remaining: 7 }), { quota: 10, used: 3, remaining: 7, allowed: true });  // used dihitung dari sisa
});

// Baris mentah RPC masih dibaca; nilai tak berguna menghasilkan null (bukan 10/10 bawaan).
test("kuota: baris mentah RPC masih dibaca, dan nilai tak berguna menghasilkan null (bukan 10/10 bawaan)", () => {
  assert.deepEqual(quotaFromEdgeResponse([{ allowed: true, used: 2, limit_qty: 10, remaining: 8 }]), { quota: 10, used: 2, remaining: 8, allowed: true });  // baris RPC dengan limit_qty
  for (const v of [undefined, null, "x", 5, [], {}, { quota: "abc" }, { quota: 10 }]) assert.equal(quotaFromEdgeResponse(v), null, JSON.stringify(v));  // semua input tak valid -> null
});

// ---- kabel antarmuka -------------------------------------------------------------------------------

// Tes pembaca teks: AIApplyModal tidak lagi mengklaim model gratis, dan memakai model asli.
test("AIApplyModal: tidak ada lagi klaim 'model gratis' atau 'Flash · Gratis'; model asli dipakai setelah draf ada", () => {
  const src = read("../src/components/AIApplyModal.tsx");  // baca source modal
  assert.doesNotMatch(src, /model gratis OpenRouter|Model gratis|Flash|Gratis/);  // tidak ada klaim lama
  assert.match(src, /modelDisplay\(modelUsed, tier\)/);  // memakai modelDisplay
  assert.match(src, /setModelUsed\(analysis\.modelUsed\)/);  // menyimpan model dari analisis
  const svc = read("../src/services/aiApplicationService.ts");  // baca source layanan
  assert.match(svc, /modelUsed: rawModelUsed\(res\.analysis\?\.modelUsed\)/);  // layanan meneruskan model mentah
});

// Kuota setelah draf memakai quota dari respons; galat RPC tidak berubah jadi 10/10.
test("AIApplyModal: kuota setelah draf dibuat memakai quota dari respons, dan galat RPC tidak berubah menjadi 10/10", () => {
  const src = read("../src/components/AIApplyModal.tsx");  // baca source modal
  assert.match(src, /analysis\.quota/);  // memakai analysis.quota
  assert.doesNotMatch(src, /useState<QuotaState>\(\{ remaining: 10/);  // tidak ada 10 bawaan
  assert.match(src, /statusRes\.error/);  // galat status ditangani
  assert.match(src, /Sisa kuota belum bisa dimuat/);  // pesan sisa kuota belum bisa dimuat
  const svc = read("../src/services/aiApplicationService.ts");  // baca source layanan
  assert.match(svc, /quota: quotaFromEdgeResponse\(res\.quota\)/);  // layanan memakai quotaFromEdgeResponse
});

// Tab Strategi AI menampilkan model yang dipakai bila diketahui.
test("Strategi AI menampilkan model yang dipakai bila diketahui", () => {
  const src = read("../src/components/AIApplyModal.tsx");  // baca source modal
  const strategy = src.slice(src.indexOf('activeTab === "strategy"'));  // ambil bagian tab strategi
  assert.match(strategy, /Model yang menulis draf/);  // label model penulis draf
  assert.match(strategy, /formatModelUsed\(modelUsed\)/);  // memakai pemformat nama model
});

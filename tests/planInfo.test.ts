// Menguji bahwa teks paket Free/Pro, model AI, kuota, dan harga di antarmuka sesuai dengan kode yang benar-benar berjalan (planInfo.ts, subscriptionStore.ts,
// providers Edge Function, ai.ts worker, ai-pipeline backend, quota.ts worker). Jenis: pembaca teks lintas repo + unit. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: tes konsistensi config/plans.php dengan service yang dipakai + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";  // baca file dan isi folder
import { join } from "node:path";  // gabung path
import { fileURLToPath } from "node:url";  // ubah URL ke path
import { FREE_FEATURES, PRO_FEATURES, PLAN_MODELS, GOLDEN_WINDOW_LABEL, PLANNED_FEATURES } from "../src/lib/planInfo.ts";  // daftar fitur paket, model per paket, dan label fitur rencana
import { PLAN_PRICE } from "../src/lib/subscriptionStore.ts";  // harga paket

// ---- halaman harga dan pengaturan AI hanya boleh memuat klaim yang sesuai kode ----------------------------

const here = fileURLToPath(new URL(".", import.meta.url));  // folder file tes
const project = join(here, "..", "..");  // folder project (induk frontend)
const read = (rel: string) => readFileSync(join(project, rel), "utf8");  // helper baca file relatif terhadap project

const edgeFn = read("applify-smart-job-applications/supabase/functions/generate-application/index.ts");  // source Edge Function generate-application
const providers = read("applify-smart-job-applications/supabase/functions/_shared/providers.ts");  // source daftar penyedia model Edge Function
const workerAi = read("worker/src/lib/ai.ts");  // source AI worker
const backendAi = read("backend/services/ai-pipeline.service.ts");  // source AI backend

function sourceFiles(dir: string, out: string[] = []): string[] {  // helper: kumpulkan file ts dan tsx di bawah folder
  for (const name of readdirSync(dir)) {  // tiap entri folder
    if (name === "node_modules" || name === "dist" || name === "tests" || name === "__tests__") continue;  // lewati folder dependensi, build, tes
    const p = join(dir, name);  // path penuh
    if (statSync(p).isDirectory()) sourceFiles(p, out);  // masuk subfolder
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);  // hanya ts dan tsx
  }
  return out;
}

const allCopy = JSON.stringify([FREE_FEATURES, PRO_FEATURES, PLAN_MODELS]);  // gabungan semua teks paket untuk dicari

// Tidak ada model atau klaim yang tidak dipakai kode (GPT-4, Ultimate, 90 persen, tak terbatas).
test("tidak ada model atau klaim yang tidak dipakai kode (GPT-4, Ultimate, 90% akurasi, tak terbatas); Claude dan Gemini harus ada di rantai", () => {
  for (const banned of [/gpt-4/i, /ultimate/i, /90%/, /tak terbatas/i]) {  // tiap kata terlarang
    assert.doesNotMatch(allCopy, banned);  // tidak ada di teks paket
  }
  // Claude dan Gemini sekarang benar-benar dipakai Edge Function (2026-11-19), jadi boleh disebut di planInfo.
  if (/claude/i.test(allCopy)) assert.match(providers, /anthropic:claude-/);  // Claude di teks harus ada di penyedia
  if (/gemini/i.test(allCopy)) assert.match(providers, /gemini:gemini-/);  // Gemini di teks harus ada di penyedia
  if (/numes/i.test(allCopy)) assert.match(providers, /numes:z-ai\/glm-5\.3-flash:free/);  // Numes di teks harus ada di penyedia
  const ui = ["subscription.tsx", "index.tsx", "automation-settings.tsx"].map((f) => read(`applify-smart-job-applications/src/routes/${f}`));  // teks halaman harga, beranda, pengaturan
  for (const src of ui) {  // tiap halaman
    assert.doesNotMatch(src, /Claude Sonnet|Sonnet 4\.6|Ultimate|90% akurasi|4× lebih tinggi|Lamaran tak terbatas/);
  }
});

// Model paket Free ada di kode: Numes, Gemini, Gemma, Nemotron, Qwen, Groq, dan Claude paling akhir.
test("model paket Free ada di kode: Numes (GLM, DeepSeek), Gemini, Gemma, Nemotron, Qwen, Groq, dan Claude Haiku terakhir", () => {
  assert.match(workerAi, /gemma-4-26b-a4b-it:free/);  // worker memuat Gemma
  assert.match(workerAi, /nemotron-3-super-120b-a12b:free/);  // Nemotron
  assert.match(workerAi, /qwen\/qwen3\.8-27b:free/);  // Qwen
  assert.match(workerAi, /api\.groq\.com/);  // Groq
  assert.match(backendAi, /gemma-4-26b-a4b-it:free/);  // backend memuat Gemma
  assert.match(backendAi, /nemotron-3-super-120b-a12b:free/);  // Nemotron
  assert.match(backendAi, /qwen\/qwen3\.8-27b:free/);  // Qwen
  assert.match(backendAi, /GROQ_MODEL_FALLBACKS/);  // cadangan Groq
  // Edge Function: rantai draf ada di _shared/providers.ts. Numes dulu, lalu Gemini, model gratis OpenRouter, dan Claude
  // Haiku paling akhir (24 November 2026: pemilik ingin menghemat kredit Anthropic).
  assert.match(providers, /const NUMES_MODELS = "numes:z-ai\/glm-5\.3-flash:free,numes:deepseek\/deepseek-v4\.1-flash:free"/);  // rantai bawaan Numes dulu
  assert.match(providers, /DEFAULT_FREE_MODELS =\s*`\$\{NUMES_MODELS\},gemini:gemini-3\.5-flash-lite,google\/gemma-4-31b-it:free,openrouter\/free,anthropic:claude-haiku-5-5`/);  // daftar model Free
  const names = PLAN_MODELS.free.models.map((m) => m.name);  // nama model tiap paket
  assert.match(names[0], /GLM 5\.3 Flash/);  // model pertama GLM
  assert.match(names[1], /DeepSeek V4\.1 Flash/);  // kedua DeepSeek
  assert.match(names[0] + names[1], /Numes[\s\S]*Numes/);  // keduanya bertanda Numes
  assert.match(names[2], /Gemini/);  // ketiga Gemini
  assert.match(names.at(-1)!, /Claude Haiku/);  // terakhir Claude Haiku
  assert.equal(PLAN_MODELS.free.models.at(-1)!.role, "Cadangan");  // peran terakhir Cadangan
  const all = names.join(" | ");  // gabungan nama
  for (const word of ["Gemma", "Nemotron", "Qwen", "Groq"]) assert.match(all, new RegExp(word));  // model lain disebut
  assert.equal(PLAN_MODELS.free.models[0].role, "Utama");  // peran pertama Utama
  // Claude hanya di ujung daftar
  assert.equal(names.findIndex((n) => /Claude/.test(n)), names.length - 1);  // Claude hanya di ujung daftar
});

// Teks fitur AI paket Free menyebut model gratis Numes, Gemini, dan OpenRouter.
test("teks fitur AI paket Free menyebut model gratis Numes, Gemini, dan OpenRouter; Claude hanya cadangan terakhir", () => {
  const ai = FREE_FEATURES.find((f) => /^AI Basic/.test(f));  // cari butir AI Basic
  assert.ok(ai, "ada butir fitur AI Basic");  // butir ada
  assert.match(ai!, /Numes/);  // menyebut Numes
  assert.match(ai!, /Gemini/);  // menyebut Gemini
  assert.match(ai!, /Claude hanya cadangan terakhir/);  // Claude hanya cadangan
  assert.doesNotMatch(ai!, /Claude Sonnet/);  // tidak menyebut Sonnet
  // Claude yang disebut memang ada di rantai bawaan, dan paling belakang
  assert.match(providers, /anthropic:claude-haiku-5-5`;?\s*(\/\/|\n)/);  // Claude yang disebut ada di rantai bawaan
});

// Model draf paket Pro ada di kode: Claude Sonnet lalu Haiku lebih dulu.
test("model draf paket Pro ada di kode: Claude Sonnet lalu Haiku lebih dulu, lalu Numes dan Gemini 4 (2 Des 2026)", () => {
  assert.match(providers, /PRO_CLAUDE_MODELS = \["anthropic:claude-sonnet-5-5", "anthropic:claude-haiku-5-5"\]/);  // daftar Claude Pro
  assert.match(providers, /DEFAULT_PRO_MODELS =\s*`\$\{PRO_CLAUDE_MODELS\.join\(","\)\},\$\{NUMES_MODELS\},gemini:gemini-4-hydrogen,gemini:gemini-4-argon,google\/gemma-4-31b-it:free,openrouter\/free`/);  // rantai Pro dimulai dari Claude
  assert.doesNotMatch(providers, /DEFAULT_PRO_MODELS =\s*`[^`]*deepseek-v4-pro/);  // tanpa DeepSeek di rantai Pro

  const names = PLAN_MODELS.pro.models.map((m) => m.name);  // nama model Pro
  assert.match(names[0], /Claude Sonnet/);  // pertama Sonnet
  assert.equal(PLAN_MODELS.pro.models[0].role, "Utama");  // peran Utama
  assert.match(names[1], /Claude Haiku/);  // kedua Haiku
  assert.match(names[2], /GLM 5\.3 Flash/);  // ketiga GLM
  assert.match(names[3], /DeepSeek V4\.1 Flash/);  // keempat DeepSeek
  assert.match(names[4], /Gemini 4 Hydrogen/);  // kelima Gemini Hydrogen
  assert.match(names[5], /Gemini 4 Argon/);  // keenam Gemini Argon
  assert.match(PRO_FEATURES.join(" "), /Gemini 4/);  // teks fitur Gemini 4
  assert.match(PRO_FEATURES.join(" "), /Claude Sonnet 5\.5 lebih dulu/);  // teks Sonnet lebih dulu
  assert.doesNotMatch(PRO_FEATURES.join(" "), /Claude hanya cadangan terakhir/);  // bukan cadangan terakhir
  assert.doesNotMatch(PRO_FEATURES.join(" "), /DeepSeek/);  // tanpa DeepSeek
});

// Pemilihan paket di kode hanya free atau pro.
test("pemilihan paket di kode hanya free/pro, jadi tidak ada panel model untuk paket lain", () => {
  assert.deepEqual(Object.keys(PLAN_MODELS).sort(), ["free", "pro"]);  // hanya dua paket
  assert.match(edgeFn, /ai_model_tier === "pro" \? "pro" : "free"/);  // Edge Function memilih pro atau free
  assert.match(workerAi, /tier === "pro" \? PRO_MODEL : FREE_MODEL/);  // worker memilih model Pro atau Free
});

// Batas lamaran di UI (Free 10, Pro 20 per hari) sama dengan worker dan backend.
test("batas lamaran di UI (Free 10, Pro 20 per hari) sama dengan worker dan backend", () => {
  const quota = read("worker/src/lib/quota.ts");  // baca source kuota worker
  assert.match(quota, /free:\s*10,\s*pro:\s*20/);  // free 10, pro 20
  assert.match(read("backend/services/rate-limit.service.ts"), /DAILY_APPLY_LIMIT = \{ free: 10, pro: 20 \}/);  // backend memakai batas harian
  assert.ok(PRO_FEATURES.some((f) => /^Hingga 20 lamaran terkirim per hari/.test(f)));  // teks Pro 20
  assert.ok(FREE_FEATURES.some((f) => /^Hingga 10 lamaran terkirim per hari/.test(f)));  // teks Free 10
});

// Satuan kuota di kartu paket sama dengan yang dijalankan kode (draf per bulan, kirim per hari).
test("UX-P7-07: satuan kuota di kartu paket sama dengan yang dijalankan kode (draf per bulan, kirim per hari)", () => {
  // Draf AI dibatasi per BULAN (get_quota_status memakai period 'monthly'; bawaan 10 per akun).
  assert.match(read("backend/services/quota-status.ts"), /DEFAULT_MONTHLY_QUOTA = 10/);  // backend memakai kuota bulanan bawaan
  assert.ok(FREE_FEATURES.includes("10 draf AI per bulan (kuota bulanan)"));  // Free 10 draf per bulan
  // Keputusan Hans 26 November 2026: kuota draf bulanan Pro 100, Free tetap 10.
  assert.ok(PRO_FEATURES.includes("100 draf AI per bulan (kuota bulanan)"));  // Pro 100 draf per bulan
  assert.equal(PRO_FEATURES.filter((f) => /ditetapkan per akun|bawaan 10/i.test(f)).length, 0);  // tanpa teks lama
  assert.equal(PRO_FEATURES.filter((f) => /draf.*per hari|per hari.*draf/i.test(f)).length, 0);  // tanpa kuota harian untuk draf
  // Pengiriman dibatasi per HARI UTC (reset 00:00 UTC = 07:00 WIB), untuk kedua paket.
  assert.match(read("worker/src/lib/quota.ts"), /resets 00:00 UTC = 07:00 WIB/);  // reset pengiriman 07.00 WIB
  for (const list of [FREE_FEATURES, PRO_FEATURES]) {  // tiap daftar paket
    assert.ok(list.some((f) => /lamaran terkirim per hari.*07\.00 WIB/.test(f)));  // menyebut reset 07.00 WIB
    assert.equal(list.filter((f) => /lamaran.*per bulan|AI Apply per bulan/i.test(f)).length, 0);  // tidak ada klaim per bulan untuk lamaran
  }
});

// Green Career Track tidak dijual sebagai isi Pro selama halaman tidak membatasinya.
test("UX-P7-07: Green Career Track tidak dijual sebagai isi Pro selama halaman dan fungsinya tidak memeriksa paket", () => {
  const gated = [  // berkas yang harus tanpa gerbang paket
    read("applify-smart-job-applications/src/routes/green-career.tsx"),
    read("applify-smart-job-applications/supabase/functions/green-career-assessment/index.ts"),
  ];
  for (const src of gated) assert.doesNotMatch(src, /ai_model_tier|isPro|subscriptions?\b/);  // tidak ada pemeriksaan paket
  assert.equal(PRO_FEATURES.filter((f) => /Green Career/i.test(f)).length, 0);  // Pro tidak menyebut Green Career
  assert.ok(FREE_FEATURES.some((f) => /Green Career Track.*semua paket/.test(f)));  // Free menyebut semua paket
  // Kartu sorotan di beranda ikut jujur: tidak ada lencana "Premium" untuk fitur yang tidak memeriksa paket.
  const landing = read("applify-smart-job-applications/src/routes/index.tsx");  // beranda
  assert.doesNotMatch(landing, /Fitur Premium/);  // tanpa lencana Fitur Premium
  assert.match(landing, /Terbuka untuk semua paket/);  // teks terbuka untuk semua
});

// Golden Window Sniper belum ada di kode, jadi di UI berlabel segera hadir.
test("Golden Window Sniper belum ada di kode, jadi di UI berlabel segera hadir", () => {
  // Bila fitur ini dibuat (kata "golden" muncul di backend atau worker), tes ini gagal supaya labelnya ditinjau.
  const files = [...sourceFiles(join(project, "backend")), ...sourceFiles(join(project, "worker", "src"))];  // semua berkas backend dan worker
  const hits = files.filter((f) => /golden/i.test(readFileSync(f, "utf8")));  // berkas yang menyebut golden
  assert.deepEqual(hits, []);  // tidak ada

  assert.match(GOLDEN_WINDOW_LABEL, /segera hadir/);  // label segera hadir
  // Golden Window tidak lagi bagian paket berbayar; hanya tercantum sebagai rencana.
  assert.ok(!PRO_FEATURES.includes(GOLDEN_WINDOW_LABEL));  // tidak lagi bagian Pro
  assert.ok(PLANNED_FEATURES.includes(GOLDEN_WINDOW_LABEL));  // tercantum sebagai rencana
  assert.equal(PRO_FEATURES.filter((f) => /Golden Window/.test(f)).length, 0);  // tidak ada di butir Pro

  const landing = read("applify-smart-job-applications/src/routes/index.tsx");  // baca beranda
  assert.match(landing, /badge="Segera hadir"[^>]*title="Golden Window Sniper"/);  // lencana Segera hadir
  // Daftar rencana tampil terpisah dari fitur paket di beranda dan halaman langganan.
  assert.match(landing, /Rencana, belum tersedia:/);  // daftar rencana terpisah
  const subscriptionPage = read("applify-smart-job-applications/src/routes/subscription.tsx");  // baca halaman langganan
  assert.match(subscriptionPage, /Rencana, belum tersedia:/);  // daftar rencana di sana juga
  const settings = read("applify-smart-job-applications/src/routes/settings.tsx");  // baca halaman pengaturan
  assert.doesNotMatch(settings, /"Golden Window"/);  // tidak menyebut Golden Window
});

// Harga: Free gratis, Pro Rp 69.000 per bulan; Kampus hubungi kami.
test("harga: Free gratis, Pro Rp 69.000/bulan (sesuai Laporan Keuangan); Kampus tanpa angka karena tarifnya tidak tercatat di mana pun", () => {
  assert.deepEqual(PLAN_PRICE.free, { amount: 0, label: "Gratis", period: "selamanya" });  // harga Free
  assert.deepEqual(PLAN_PRICE.pro, { amount: 69000, label: "Rp 69.000", period: "/bulan" });  // harga Pro
  const landing = read("applify-smart-job-applications/src/routes/index.tsx");  // baca beranda
  assert.match(landing, /price: "Rp 69\.000", per: "\/bulan"/);  // beranda menampilkan harga Pro

  // UX-P7-07: "Rp 50jt/semester" tidak ada di kode maupun Laporan Keuangan (yang memuat Silver/Gold/Platinum per
  // jumlah mahasiswa), jadi tidak boleh ditampilkan. Kampus memakai kalimat netral dan tidak bisa dibayar mandiri.
  assert.deepEqual(PLAN_PRICE.kampus, { amount: 0, label: "Hubungi kami", period: "" });  // harga Kampus
  assert.match(landing, /name: "Kampus", price: "Hubungi kami", per: ""/);  // beranda menampilkan Kampus
  const payment = read("applify-smart-job-applications/src/routes/payment.tsx");  // baca halaman pembayaran
  assert.match(payment, /plan === "kampus"[\s\S]{0,80}navigate\(\{ to: "\/subscription" \}\)/);  // Kampus diarahkan ke langganan
  for (const f of ["routes/index.tsx", "routes/subscription.tsx", "routes/payment.tsx", "routes/settings.tsx", "lib/subscriptionStore.ts", "lib/planInfo.ts"]) {  // berkas yang tidak boleh memuat harga lama
    const src = read(`applify-smart-job-applications/src/${f}`);  // baca berkas
    assert.doesNotMatch(src, /50\s?jt|50_000_000|50\.000\.000/i, `${f} masih memuat tarif Kampus yang tidak berdasar`);  // tanpa angka 50 juta
  }
});

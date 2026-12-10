// BYOK di Edge Function generate-application: dekripsi key pengguna (WebCrypto) harus cocok dengan enkripsi
// backend (node:crypto, AES-256-GCM, base64(iv|tag|ct), AAD user+provider), rantai BYOK hanya memakai key
// pengguna dan preset terverifikasi, dua format adapter (OpenAI Chat Completions dan Anthropic Messages)
// dibaca benar, dan kuota bulanan hanya dipotong bila key Applify yang menulis draf.
// Tes unit + pembaca-source untuk fitur BYOK (bawa key sendiri) di Edge Function: supabase/functions/_shared/byok.ts, byok-providers.ts, providers.ts, dan generate-application/index.ts.
// Jenisnya: tes round-trip kripto (enkripsi sisi backend Node, dekripsi sisi edge WebCrypto), tes fungsi murni, dan tes pembaca-source yang mencocokkan regex pada teks source.
// Jalankan: node --test pada file tes ini. Padanan Laravel: PHPUnit/Pest untuk Crypt::encryptString dan Http::fake pada klien LLM.
import { test } from "node:test";
import assert from "node:assert/strict"; // pembanding ketat bawaan Node
import crypto from "node:crypto"; // modul kripto bawaan Node (sisi backend)
import { readFileSync } from "node:fs"; // dipakai untuk membaca source sebagai teks
import {
  byokAad,
  byokChain,
  byokEnabled,
  byokRateDecision,
  combinedChain,
  decryptByokKey,
  isAuthFailure,
  loadByokKeys,
  readCompletion,
  redactSecrets,
  requestBody,
} from "../supabase/functions/_shared/byok.ts";
import { BYOK_PRESETS, byokPreset } from "../supabase/functions/_shared/byok-providers.ts";
import { chatBody, resolveChain, resolveModel } from "../supabase/functions/_shared/providers.ts";

const SECRET = "test-secret-0123456789-abcdefghijklmnop"; // 38 karakter, bukan secret sungguhan
const USER = "11111111-1111-1111-1111-111111111111"; // id pengguna contoh
const OTHER = "22222222-2222-2222-2222-222222222222"; // id pengguna lain untuk uji isolasi
const ANTHROPIC_KEY = "sk-ant-test-" + "a".repeat(40); // key Anthropic palsu berbentuk sk-ant
const OPENAI_KEY = "sk-proj-test-" + "b".repeat(40); // key OpenAI palsu berbentuk sk-proj

/** Salinan cara backend mengenkripsi (backend/services/byok-crypto.ts). */
function backendEncrypt(plain: string, secret: string, userId: string, provider: string): string { // meniru enkripsi backend yang sebenarnya
  const key = crypto.createHash("sha256").update(secret).digest(); // kunci AES-256 diturunkan dari SHA-256 secret
  const iv = crypto.randomBytes(12); // IV acak 12 byte (nonce GCM)
  const c = crypto.createCipheriv("aes-256-gcm", key, iv); // cipher AES-256-GCM
  c.setAAD(Buffer.from(byokAad(userId, provider))); // AAD mengikat ciphertext ke pengguna dan penyedia
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64"); // susunan keluaran: iv, tag, ciphertext, lalu base64
}

// Round-trip: ciphertext dari backend Node harus bisa dibuka WebCrypto di edge dengan hasil yang sama.
test("byok: ciphertext backend didekripsi WebCrypto edge dengan hasil sama", async () => {
  const b64 = backendEncrypt(ANTHROPIC_KEY, SECRET, USER, "anthropic"); // enkripsi sisi backend
  assert.equal(await decryptByokKey(b64, SECRET, { userId: USER, provider: "anthropic" }), ANTHROPIC_KEY); // dekripsi sisi edge kembali ke teks asli
});

// AAD (data tambahan terautentikasi) mengikat ciphertext ke baris: pengguna lain, penyedia lain, atau secret lain harus ditolak.
test("byok: AAD mengikat baris, ciphertext pengguna lain atau penyedia lain ditolak", async () => {
  const b64 = backendEncrypt(ANTHROPIC_KEY, SECRET, USER, "anthropic");
  await assert.rejects(decryptByokKey(b64, SECRET, { userId: OTHER, provider: "anthropic" })); // pengguna berbeda: ditolak
  await assert.rejects(decryptByokKey(b64, SECRET, { userId: USER, provider: "openai" })); // penyedia berbeda: ditolak
  await assert.rejects(decryptByokKey(b64, SECRET + "x", { userId: USER, provider: "anthropic" })); // secret berbeda: ditolak
});

// Bila secret kosong atau terlalu pendek, dekripsi gagal tertutup (fail closed), bukan memakai nilai bawaan.
test("byok: secret kosong atau pendek gagal tertutup", async () => {
  const b64 = backendEncrypt(ANTHROPIC_KEY, SECRET, USER, "anthropic");
  await assert.rejects(decryptByokKey(b64, "", { userId: USER, provider: "anthropic" }), /byok_secret_missing/); // secret kosong ditolak
  await assert.rejects(decryptByokKey(b64, "short", { userId: USER, provider: "anthropic" }), /byok_secret_missing/); // secret pendek ditolak
});

// Daftar preset penyedia: hanya https, id unik, dan preset belum terverifikasi tidak boleh dipakai.
test("preset: hanya https, id unik, preset belum terverifikasi tidak bisa dipakai", () => {
  const ids = BYOK_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length); // id tidak boleh kembar
  assert.deepEqual(ids.slice(0, 2), ["openai", "anthropic"]); // dua preset pertama tetap berurutan
  for (const p of BYOK_PRESETS) {
    if (p.verified) assert.match(p.url, /^https:\/\/[a-z0-9.-]+\//, p.id); // preset terverifikasi wajib berformat https
    else assert.equal(byokPreset(p.id), null, p.id); // preset belum terverifikasi dianggap tidak ada
  }
  assert.equal(byokPreset("http-evil"), null); // id asing ditolak
});

// loadByokKeys melewati baris berstatus invalid, penyedia asing, dan baris rusak, lalu mengurutkan sesuai preset.
test("byok: loadByokKeys melewati status invalid, penyedia asing, dan baris rusak; urutan preset", async () => {
  const rows = [ // baris contoh: dua valid, satu milik pengguna lain, satu invalid, satu penyedia asing
    { provider: "anthropic", key_encrypted: backendEncrypt(ANTHROPIC_KEY, SECRET, USER, "anthropic"), status: "valid", model: null },
    { provider: "openai", key_encrypted: backendEncrypt(OPENAI_KEY, SECRET, USER, "openai"), status: "valid", model: "model-pilihan" },
    { provider: "gemini", key_encrypted: backendEncrypt("AIza" + "c".repeat(35), SECRET, OTHER, "gemini"), status: "valid" },
    { provider: "openrouter", key_encrypted: backendEncrypt("sk-or-" + "d".repeat(40), SECRET, USER, "openrouter"), status: "invalid" },
    { provider: "evil", key_encrypted: "AAAA", status: "valid" },
  ];
  const { creds, failed } = await loadByokKeys(rows, SECRET, USER); // hasil: key yang berhasil dibuka dan nama penyedia yang gagal
  assert.deepEqual(creds.map((c) => c.provider), ["openai", "anthropic"]); // urutan mengikuti preset
  assert.equal(creds[0].model, "model-pilihan"); // model pilihan pengguna ikut terbawa
  assert.equal(creds[1].key, ANTHROPIC_KEY);
  assert.equal(creds[1].keyEncrypted, rows[0].key_encrypted);
  assert.deepEqual(failed, ["gemini"]); // gemini gagal karena ciphertext milik pengguna lain
  assert.deepEqual(await loadByokKeys(null, SECRET, USER), { creds: [], failed: [] }); // baris null aman, hasil kosong
  // Model dengan karakter aneh diabaikan, tidak dikirim ke penyedia.
  const bad = await loadByokKeys([{ ...rows[1], model: "x\ny" }], SECRET, USER); // model dengan karakter aneh
  assert.equal(bad.creds[0].model, undefined); // model aneh dibuang, tidak dikirim ke penyedia
});

// Rantai panggilan hanya memakai key pengguna: model pilihan didahulukan, dan header berbeda per format.
test("byok: rantai memakai key pengguna, model pilihan dulu, header per format", () => {
  const chain = byokChain([ // dua penyedia: OpenAI dengan model pilihan, Anthropic dengan model bawaan
    { provider: "openai", key: OPENAI_KEY, model: "model-pilihan" },
    { provider: "anthropic", key: ANTHROPIC_KEY },
  ]);
  assert.deepEqual(chain.map((c) => c.entry), [ // urutan target: model pilihan lebih dulu
    "byok:openai:model-pilihan",
    "byok:anthropic:claude-sonnet-5-5",
    "byok:anthropic:claude-haiku-5-5",
  ]);
  assert.ok(chain.every((c) => c.source === "byok")); // semua target bersumber dari key pengguna
  assert.equal(chain[0].headers.Authorization, `Bearer ${OPENAI_KEY}`); // OpenAI memakai header Bearer
  assert.equal(chain[0].url, "https://api.openai.com/v1/chat/completions"); // alamat Chat Completions OpenAI
  assert.equal(chain[1].format, "anthropic"); // format Anthropic Messages
  assert.equal(chain[1].url, "https://api.anthropic.com/v1/messages");
  assert.equal(chain[1].headers["x-api-key"], ANTHROPIC_KEY); // Anthropic memakai header x-api-key
  assert.equal(chain[1].headers["anthropic-version"], "2023-06-01");
  assert.equal("Authorization" in chain[1].headers, false); // Anthropic tidak memakai header Authorization
  // OpenAI tanpa model pilihan: tidak ada model bawaan, jadi tidak ada target.
  assert.deepEqual(byokChain([{ provider: "openai", key: OPENAI_KEY }]), []); // OpenAI tanpa model: tidak ada target
  // Preset belum terverifikasi dilewati.
  assert.deepEqual(byokChain([{ provider: "qwen", key: "x".repeat(30), model: "m" }]), []); // preset belum terverifikasi dilewati
  // CrowLLM tanpa model bawaan: hanya model pilihan pengguna.
  assert.deepEqual(byokChain([{ provider: "crowllm", key: "x".repeat(30) }]), []);
  assert.deepEqual(byokChain([{ provider: "crowllm", key: "x".repeat(30), model: "deepseek-v4-flash" }]).map((c) => c.url), ["https://crowllm.com/v1/chat/completions"]);
});

// Daftar preset di edge harus sama dengan registry backend (id, format, status verifikasi, host). Teks backend dicari dengan regex.
test("preset: sama dengan registry backend (id, format, verified, host)", () => {
  const be = readFileSync(new URL("../../backend/services/byok-providers.ts", import.meta.url), "utf8"); // baca source registry backend
  const beIds = [...be.matchAll(/id: '([a-z]+)'/g)].map((m) => m[1]); // regex: ambil semua id preset di backend
  assert.deepEqual([...beIds].sort(), BYOK_PRESETS.map((p) => p.id).sort()); // kumpulan id edge dan backend harus sama
  for (const p of BYOK_PRESETS) {
    const block = be.slice(be.indexOf(`id: '${p.id}'`)).split(/\n  \{|\n  \/\/ |\n\]/)[0]; // potong blok milik satu preset
    assert.match(block, new RegExp(`format: '${p.format}'`), p.id); // regex: format sama
    assert.match(block, new RegExp(`verified: ${p.verified}`), p.id); // regex: status verifikasi sama
    if (p.verified) assert.ok(block.includes(`baseUrl: '${new URL(p.url).origin}`), p.id); // host asal sama untuk preset terverifikasi
  }
});

// Adapter: badan permintaan Anthropic Messages memisahkan pesan system, sedangkan OpenAI memakai chatBody bawaan.
test("adapter: badan Anthropic Messages memisahkan system, OpenAI tetap lewat chatBody", () => {
  const msgs = [{ role: "system", content: "S" }, { role: "user", content: "U" }]; // dua pesan: system dan user
  const a = requestBody({ provider: "anthropic", model: "claude-haiku-5-5", format: "anthropic" }, msgs, { temperature: 0.6, maxTokens: 1600 }); // badan untuk Anthropic
  assert.deepEqual(a, { model: "claude-haiku-5-5", max_tokens: 8000, system: "S", messages: [{ role: "user", content: "U" }] }); // system dipisah dari daftar messages
  const o = requestBody({ provider: "openai", model: "m", format: "openai" }, msgs, { temperature: 0.6, maxTokens: 1600 });
  assert.equal(o.max_completion_tokens, 8000); // badan untuk OpenAI
  assert.equal("temperature" in o, false); // OpenAI baru memakai max_completion_tokens
  const d = requestBody({ provider: "deepseek", model: "m", format: "openai" }, msgs, { temperature: 0.6, maxTokens: 1600 }); // OpenAI baru tanpa temperature
  assert.deepEqual(d, { model: "m", messages: msgs, temperature: 0.6, max_tokens: 1600 });
}); // penyedia format OpenAI lain memakai max_tokens biasa

// Adapter: readCompletion membaca teks jawaban dari kedua format respons.
test("adapter: readCompletion membaca kedua format", () => {
  assert.deepEqual(
    readCompletion("anthropic", { model: "claude-x", stop_reason: "end_turn", content: [{ type: "thinking", thinking: "..." }, { type: "text", text: "Halo" }, { type: "text", text: " dunia" }] }), // Anthropic: ambil blok bertipe text saja
    { text: "Halo dunia", model: "claude-x", finish: "end_turn" },
  );
  assert.deepEqual(
    readCompletion("openai", { model: "m", choices: [{ message: { content: "Hai" }, finish_reason: "stop" }] }),
    { text: "Hai", model: "m", finish: "stop" },
  );
  assert.equal(readCompletion("anthropic", {}).text, ""); // respons kosong menghasilkan teks kosong
  assert.equal(readCompletion("openai", null).text, ""); // null tidak membuat galat
});

// Penyedia openai dikenali dan memakai max_completion_tokens tanpa temperature.
test("providers: openai: dikenali dan memakai max_completion_tokens tanpa temperature", () => {
  const o = resolveModel("openai:x", { openai: "k" })!; // resolve model dengan key Applify
  assert.equal(o.provider, "openai"); // penyedia terbaca benar
  const body = chatBody(o, [{ role: "user", content: "hai" }], { temperature: 0.6, maxTokens: 1600 });
  assert.equal("temperature" in body, false); // tanpa temperature
  assert.equal("max_tokens" in body, false); // tanpa max_tokens lama
  assert.equal(body.max_completion_tokens, 8000); // batas token tetap 8000
  assert.deepEqual(resolveChain(["openai:x"], { openrouter: "or" }), []); // tanpa key openai di daftar key, rantai kosong
});

// Rantai key Applify hanya ikut bila kuota masih ada atau mode analisis.
test("byok: rantai Applify hanya ikut bila kuota masih ada atau mode analyze", () => {
  const byok = byokChain([{ provider: "anthropic", key: ANTHROPIC_KEY }]); // rantai dari key pengguna
  const applify = resolveChain(["gemini:gemini-3.5-flash-lite"], { gemini: "applify-g" }); // rantai dari key platform Applify
  const withQuota = combinedChain({ byok, applify, quotaRemaining: 3, mode: "generate" }); // kuota masih 3
  assert.deepEqual(withQuota.map((c) => c.source), ["byok", "byok", "applify"]); // BYOK dulu, Applify di akhir
  assert.equal(withQuota[2].format, "openai");
  const noQuota = combinedChain({ byok, applify, quotaRemaining: 0, mode: "generate" }); // kuota 0
  assert.deepEqual(noQuota.map((c) => c.source), ["byok", "byok"]); // hanya BYOK
  const analyze = combinedChain({ byok: [], applify, quotaRemaining: 0, mode: "analyze" }); // mode analyze tidak memotong kuota
  assert.deepEqual(analyze.map((c) => c.source), ["applify"]); // Applify ikut walau kuota 0
});

// Batas laju per jam untuk pemakaian BYOK: lolos di bawah batas, ditolak di batas, dan lolos bila hitungan tidak terbaca.
test("byok: batas laju per jam", () => {
  assert.deepEqual(byokRateDecision({ recentCount: 29, limitPerHour: 30 }), { allowed: true }); // 29 dari 30: lolos
  assert.deepEqual(byokRateDecision({ recentCount: null, limitPerHour: 30 }), { allowed: true }); // hitungan tidak terbaca: lolos
  assert.equal(byokRateDecision({ recentCount: 30, limitPerHour: 30 }).allowed, false); // 30 dari 30: ditolak
});

// Flag BYOK, status galat auth, dan penyamaran key (redact) di teks galat.
test("byok: flag, status auth, dan penyamaran key di teks galat", () => {
  assert.equal(byokEnabled("true"), true); // hanya nilai true yang mengaktifkan
  assert.equal(byokEnabled("1"), false); // nilai 1 tidak mengaktifkan
  assert.equal(byokEnabled(undefined), false); // tanpa nilai: nonaktif
  assert.equal(isAuthFailure(401), true); // 401 berarti key salah
  assert.equal(isAuthFailure(403), false); // 403 bukan galat key
  assert.equal(isAuthFailure(429), false);
  const msg = `Incorrect API key provided: ${ANTHROPIC_KEY}. Also ${ANTHROPIC_KEY.slice(-8)} at the end.`;
  const red = redactSecrets(msg, [ANTHROPIC_KEY]); // galat penyedia yang memuat key utuh dan ekornya
  assert.equal(red.includes(ANTHROPIC_KEY), false); // key utuh hilang dari teks
  assert.equal(red.includes(ANTHROPIC_KEY.slice(-8)), false); // potongan 8 karakter terakhir juga hilang
  assert.equal(redactSecrets("no secret here", [undefined, "short"]), "no secret here"); // rahasia kosong atau pendek tidak mengubah teks
});

// Pembaca-source untuk generate-application/index.ts: BYOK di balik flag dan kuota hanya dipotong bila key Applify yang menulis. Tiap assert mencari regex pada teks source.
test("generate-application: BYOK di balik flag, kuota hanya dipotong bila key Applify yang menulis", () => {
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // baca source Edge Function
  assert.match(src, /byokEnabled\(Deno\.env\.get\("BYOK_ENABLED"\)\)/); // regex: flag BYOK_ENABLED dibaca dari env
  assert.match(src, /Deno\.env\.get\("BYOK_ENCRYPTION_KEY"\)/); // regex: kunci enkripsi dari env
  assert.match(src, /if \(BYOK_ON\) \{/); // regex: blok BYOK hanya jalan bila flag aktif
  assert.match(src, /\.from\("user_llm_keys"\)\.select\("provider, key_encrypted, status, model"\)\.eq\("user_id", userId\)/); // regex: hanya key milik pengguna yang diambil
  assert.match(src, /if \(mode !== "analyze" && keySource === "applify"\) \{\s*const \{ data: q, error: qErr \} = await admin\.rpc\("consume_monthly_apply"/); // regex: kuota bulanan dipotong hanya untuk key Applify
  assert.match(src, /quota\.remaining <= 0 && byokTargets\.length === 0/); // regex: kuota habis tanpa target BYOK ditolak
  assert.match(src, /redactSecrets\(await aiResp\.text\(\),\s*\[\.\.\.byokSecrets,\s*\.\.\.platformSecrets\]\)\.slice\(0,\s*200\)/); // regex: teks galat penyedia disamarkan lalu dipotong 200 karakter
  assert.match(src, /redirect: candidate\.source === "byok" \? "manual" : "follow"/); // regex: BYOK tidak mengikuti redirect agar key tidak bocor ke host lain
  assert.match(src, /if \(keyErr\) return json\([^;]*byok_lookup_failed[^;]*503\)/); // regex: gagal membaca key menjawab 503
  assert.match(src, /const decision = countErr\s*\? \{ allowed: false \}/); // regex: hitungan laju gagal dibaca berarti ditolak
  assert.match(src, /\.eq\("provider", candidate\.provider\)\.eq\("key_encrypted", candidate\.keyEncrypted \?\? ""\)/); // regex: status invalid hanya untuk baris yang sama
  assert.match(src, /for \(const \[index, candidate\] of chain\.entries\(\)\)/); // regex: loop melewati tiap kandidat
  assert.match(src, /requestBody\(candidate, \[/);
  assert.match(src, /readCompletion\(candidate\.format, aiJson\)/);
  // Key tidak pernah masuk console.
  assert.equal(/console\.\w+\([^)]*byokSecrets/.test(src), false);
  assert.equal(/console\.\w+\([^)]*creds/.test(src), false);
});

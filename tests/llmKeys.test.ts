// Tes unit + pembaca-source untuk src/lib/llmKeys.ts (kunci API LLM milik pengguna: registri penyedia, pra-pemeriksaan kunci dan model, pesan galat, pembaca respons backend, pembantu daftar) dan src/mocks/llmKeysMock.ts.
// Registri penyedia di UI dibandingkan dengan teks registri backend (services/byok-providers.ts) yang dibaca sebagai teks, sehingga dua daftar itu tidak bisa berbeda tanpa ketahuan.
// Semua kunci pada tes ini palsu dan dirakit di tempat. Jalankan: node --test pada file tes ini. Padanan Laravel: unit test FormRequest dan API Resource untuk kunci API terenkripsi milik pengguna.
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import { readFileSync } from "node:fs"; // baca berkas dari disk
import { ApiError } from "../src/lib/apiErrors.ts";
import {
  KEY_MAX_LENGTH,
  KEY_MIN_LENGTH,
  LLM_KEY_STATUS_LABEL,
  LLM_KEYS_DISABLED_TEXT,
  LLM_KEYS_QUOTA_NOTE,
  LLM_KEYS_STORAGE_NOTE,
  LLM_MODEL_HINT,
  LLM_MODEL_REQUIRED_HINT,
  LLM_PROVIDERS,
  LLM_PROVIDER_IDS,
  MODEL_MAX_LENGTH,
  canSaveLlmKey,
  describeLlmKeyApiError,
  describeLlmKeyError,
  describeTestResult,
  formatKeyDate,
  isLlmProvider,
  isVerifiedProvider,
  llmConsentText,
  llmKeyView,
  llmModelLabel,
  maskLast4,
  parseDeleteResponse,
  parseLlmKeyRow,
  parseLlmKeysResponse,
  parseSaveResponse,
  parseTestResponse,
  precheckLlmKey,
  precheckLlmModel,
  providerInfo,
  removeKey,
  upsertKey,
  visibleProviders,
  type LlmKeyRow,
} from "../src/lib/llmKeys.ts";
import { mockDeleteKey, mockLlmKeysResponse, mockSaveKey, mockTestKey } from "../src/mocks/llmKeysMock.ts";

// Kunci palsu yang dirakit di tempat, bukan kunci sungguhan.
const fake = (prefix: string, total = 40) => prefix + "a1B2".repeat(Math.ceil(total / 4)).slice(0, total - prefix.length); // pembuat kunci palsu: awalan lalu huruf berulang
const body = (o: unknown) => JSON.stringify(o); // pembantu: objek menjadi teks JSON

const row = (provider: LlmKeyRow["provider"], over: Partial<LlmKeyRow> = {}): LlmKeyRow => ({ // pembantu: baris kunci contoh yang boleh ditimpa
  provider,
  last4: "wxyz",
  status: "valid",
  lastValidatedAt: "2026-11-23T10:00:00.000Z",
  updatedAt: "2026-11-23T10:00:00.000Z",
  model: null,
  ...over,
});

const verifiedIds = LLM_PROVIDERS.filter((p) => p.verified).map((p) => p.id); // id penyedia yang sudah verified
const unverified = LLM_PROVIDERS.find((p) => !p.verified); // satu penyedia yang belum verified

// Registri: sebelas id tetap, OpenAI dan Anthropic paling depan, dan empat penyedia awal sudah verified.
test("registri: 11 id tetap, OpenAI dan Anthropic paling depan, keempat penyedia awal sudah verified", () => {
  assert.equal(LLM_PROVIDERS.length, 11); // sebelas penyedia
  assert.equal(new Set(LLM_PROVIDER_IDS).size, 11, "id unik"); // semua id unik
  assert.deepEqual(LLM_PROVIDER_IDS.slice(0, 2), ["openai", "anthropic"]); // OpenAI dan Anthropic paling depan
  for (const id of ["openai", "anthropic", "gemini", "openrouter"] as const) { // empat penyedia awal
    assert.equal(providerInfo(id).verified, true, id); // sudah verified
  }
  for (const id of ["deepseek", "moonshot", "zhipu", "qwen", "mimo", "numes", "crowllm"]) { // tujuh penyedia tambahan
    assert.equal(isLlmProvider(id), true, `${id} ada di registri`); // ada di registri
  }
  assert.deepEqual([...LLM_PROVIDER_IDS], LLM_PROVIDERS.map((p) => p.id)); // urutan id sama dengan urutan registri
});

// Registri: lima penyedia baru sudah terbuka, sedangkan zhipu dan qwen tetap Segera hadir.
test("registri: sesudah pemeriksaan dokumen, tujuh penyedia baru terbuka kecuali zhipu dan qwen yang tetap Segera hadir", () => {
  for (const id of ["deepseek", "moonshot", "mimo", "numes", "crowllm"] as const) { // lima penyedia yang dibuka
    const p = providerInfo(id);
    assert.equal(p.verified, true, id); // sudah verified
    assert.ok(p.baseUrl.startsWith("https://") && p.validate.url.startsWith("https://"), id); // alamat dasar dan alamat validasi memakai https
    // belum ada halaman konsol yang terverifikasi: tautan "Dapatkan kunci" disembunyikan
    assert.equal(p.keyUrl, "", `${id}: keyUrl kosong`); // tanpa tautan konsol kunci
  }
  for (const id of ["zhipu", "qwen"] as const) { // dua penyedia yang masih Segera hadir
    assert.equal(providerInfo(id).verified, false, id); // belum verified
    assert.equal(providerInfo(id).baseUrl, "", id); // alamat dasar kosong
  }
  assert.equal(providerInfo("moonshot").label, "Moonshot AI (Kimi, platform internasional)"); // label Moonshot
  assert.equal(providerInfo("mimo").label, "Xiaomi MiMo"); // label MiMo
});

// Registri: kewajiban mengisi model hanya untuk openai dan crowllm.
test("registri: requiresModel hanya untuk openai dan crowllm", () => {
  const required = LLM_PROVIDERS.filter((p) => p.requiresModel === true).map((p) => p.id); // penyedia yang mewajibkan model
  assert.deepEqual(required.sort(), ["crowllm", "openai"]); // hanya dua penyedia
});

// Registri: penyedia verified punya alamat https penuh, tautan pembuat kunci https bila ada, serta label dan format terisi.
test("registri: penyedia verified punya alamat https penuh; tautan pembuat kunci https bila ada; label dan format terisi", () => {
  assert.equal(providerInfo("anthropic").keyUrl, "https://console.anthropic.com/settings/keys"); // tautan konsol kunci Anthropic
  assert.equal(providerInfo("openai").keyUrl, "https://platform.openai.com/api-keys");
  assert.equal(providerInfo("gemini").keyUrl, "https://aistudio.google.com/apikey");
  assert.equal(providerInfo("openrouter").keyUrl, "https://openrouter.ai/keys");
  for (const p of LLM_PROVIDERS) { // periksa tiap penyedia
    assert.ok(p.label.length > 0, p.id); // label terisi
    assert.ok(p.format === "openai" || p.format === "anthropic", p.id); // format salah satu dari dua
    assert.ok(["bearer", "x-api-key", "x-goog-api-key"].includes(p.validate.headerStyle), p.id); // gaya header autentikasi dikenal
    if (p.keyUrl) { // bila ada tautan kunci
      assert.ok(p.keyUrl.startsWith("https://"), `${p.id}: ${p.keyUrl}`); // tautan harus https
      assert.ok(p.keyUrlLabel.length > 0 && p.keyUrl.includes(p.keyUrlLabel), `${p.id}: nama situs sama dengan alamat`);
    } else {
      assert.equal(p.keyUrlLabel, "", `${p.id}: tanpa tautan, tanpa nama situs`); // tanpa tautan, tanpa nama situs
    }
    if (!p.verified) continue; // lewati penyedia yang belum verified
    for (const url of [p.baseUrl, p.validate.url]) assert.ok(url.startsWith("https://"), `${p.id}: ${url}`); // alamat dasar dan alamat validasi harus https
  }
  assert.equal(isLlmProvider("azure"), false); // penyedia asing bukan penyedia
  assert.equal(isLlmProvider(undefined), false); // undefined bukan penyedia
});

/** Bidang satu penyedia dibaca dari teks registri backend (services/byok-providers.ts), tanpa mengimpornya. */
function backendRegistry(): Map<string, Record<string, unknown>> { // baca teks registri backend tanpa mengimpornya
  const src = readFileSync(new URL("../../backend/services/byok-providers.ts", import.meta.url), "utf8"); // baca source registri backend
  const start = src.indexOf("const REGISTRY = ["); // awal daftar REGISTRY
  const end = src.indexOf("] as const satisfies", start); // akhir daftar
  assert.ok(start > 0 && end > start, "daftar REGISTRY ditemukan di berkas backend"); // daftar harus ditemukan
  const body = src.slice(start, end).replace(/^\s*\/\/.*$/gm, ""); // komentar satu baris dibuang
  const marks = [...body.matchAll(/\bid: '([a-z0-9-]+)'/g)]; // regex: titik awal tiap blok penyedia
  const out = new Map<string, Record<string, unknown>>(); // peta id penyedia ke bidangnya
  for (const [i, m] of marks.entries()) { // untuk tiap blok
    const block = body.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : body.length); // potongan teks satu penyedia
    const validate = block.match(/validate: \{ url: '([^']*)', headerStyle: '([^']*)' \}/); // regex: alamat dan gaya header validasi
    out.set(m[1], { // simpan bidang penyedia
      label: block.match(/label: '([^']*)'/)?.[1],
      format: block.match(/format: '([^']*)'/)?.[1],
      baseUrl: block.match(/baseUrl: '([^']*)'/)?.[1],
      validateUrl: validate?.[1],
      headerStyle: validate?.[2],
      keyPrefix: block.match(/keyPrefix: '([^']*)'/)?.[1],
      requiresModel: /requiresModel: true/.test(block), // kewajiban model
      verified: block.match(/verified: (true|false)/)?.[1] === "true", // status verified
    });
  }
  return out; // kembalikan peta
}

// Registri UI harus sama dengan registri backend untuk id, label, format, alamat, validasi, awalan kunci, verified, dan kewajiban model.
test("registri UI sama dengan registri backend: id, label, format, baseUrl, validate, keyPrefix, verified, requiresModel", () => {
  const be = backendRegistry(); // registri backend dari teks
  assert.deepEqual([...be.keys()].sort(), [...LLM_PROVIDER_IDS].sort(), "daftar id sama"); // daftar id sama
  for (const p of LLM_PROVIDERS) { // bandingkan tiap penyedia
    const b = be.get(p.id); // blok backend penyedia ini
    assert.ok(b, `${p.id} ada di backend`); // harus ada di backend
    assert.equal(p.label, b.label, `${p.id}: label`); // label sama
    assert.equal(p.format, b.format, `${p.id}: format`); // format sama
    assert.equal(p.baseUrl, b.baseUrl, `${p.id}: baseUrl`); // alamat dasar sama
    assert.equal(p.validate.url, b.validateUrl, `${p.id}: validate.url`); // alamat validasi sama
    assert.equal(p.validate.headerStyle, b.headerStyle, `${p.id}: headerStyle`); // gaya header sama
    assert.equal(p.keyPrefix, b.keyPrefix, `${p.id}: keyPrefix`); // awalan kunci sama
    assert.equal(p.verified, b.verified, `${p.id}: verified`); // status verified sama
    assert.equal(p.requiresModel === true, b.requiresModel, `${p.id}: requiresModel`); // kewajiban model sama
  }
  // pembacaan teks benar-benar menangkap data (bukan semua kosong)
  assert.equal(be.get("openai")?.requiresModel, true); // OpenAI mewajibkan model
  assert.equal(be.get("qwen")?.verified, false); // Qwen belum verified
  assert.equal(be.get("crowllm")?.baseUrl, "https://crowllm.com/v1"); // alamat CrowLLM
  assert.equal(be.get("anthropic")?.keyPrefix, "sk-ant-"); // awalan kunci Anthropic
});

// isVerifiedProvider: id asing dan penyedia yang belum diperiksa tidak boleh menerima kunci.
test("isVerifiedProvider: id asing dan penyedia yang belum diperiksa tidak boleh menerima kunci", () => {
  assert.equal(isVerifiedProvider("openai"), true); // OpenAI diterima
  assert.equal(isVerifiedProvider("azure"), false); // Azure ditolak
  assert.equal(isVerifiedProvider(undefined), false); // undefined ditolak
  for (const p of LLM_PROVIDERS) assert.equal(isVerifiedProvider(p.id), p.verified === true, p.id); // tiap penyedia sesuai status verified
});

// precheckLlmKey: kunci wajar lolos dan dirapikan.
test("precheckLlmKey: kunci wajar lolos dan dirapikan", () => {
  for (const id of verifiedIds) { // untuk tiap penyedia verified
    const prefix = providerInfo(id).keyPrefix ?? "sk-"; // awalan khusus bila ada
    const key = fake(prefix); // kunci palsu berawalan itu
    const r = precheckLlmKey(id, `  ${key}\n`); // spasi dan baris baru di tepi
    assert.equal(r.ok, true, id); // lolos
    if (r.ok) assert.equal(r.key, key, `${id}: spasi di tepi dibuang`); // spasi di tepi dibuang
  }
  // Tanda yang diizinkan: huruf, angka, garis bawah, strip, titik.
  assert.equal(precheckLlmKey("gemini", "AIza_Sy-9.x".padEnd(39, "q")).ok, true); // karakter yang diizinkan
});

// precheckLlmKey: batas panjang 20 sampai 300 dihitung sesudah trim.
test("precheckLlmKey: batas panjang 20 sampai 300 dihitung sesudah trim", () => {
  const at = (n: number) => "k".repeat(n); // kunci sepanjang n karakter
  assert.equal(precheckLlmKey("openai", at(KEY_MIN_LENGTH - 1)).ok, false); // satu di bawah minimum: ditolak
  assert.equal(precheckLlmKey("openai", at(KEY_MIN_LENGTH)).ok, true); // tepat minimum: lolos
  assert.equal(precheckLlmKey("openai", at(KEY_MAX_LENGTH)).ok, true); // tepat maksimum: lolos
  assert.equal(precheckLlmKey("openai", at(KEY_MAX_LENGTH + 1)).ok, false); // di atas maksimum: ditolak
  assert.equal(precheckLlmKey("openai", `   ${at(KEY_MIN_LENGTH - 1)}   `).ok, false, "spasi tidak menambah panjang");
  for (const empty of ["", "   ", undefined, null, 12345]) { // nilai kosong atau bukan teks
    const r = precheckLlmKey("openai", empty);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "key_format"); // kode galat key_format
  }
});

// precheckLlmKey: karakter di luar huruf, angka, garis bawah, strip, dan titik ditolak sebagai key_format.
test("precheckLlmKey: karakter di luar huruf, angka, _ - . ditolak sebagai key_format", () => {
  for (const bad of ["sk-" + "a".repeat(10) + " " + "b".repeat(10), "sk-" + "a".repeat(30) + "!", "sk-" + "a".repeat(30) + "/", "sk-" + "a".repeat(30) + "é"]) { // kunci dengan spasi, tanda seru, atau garis miring di dalamnya
    const r = precheckLlmKey("openai", bad); // pra-pemeriksaan
    assert.equal(r.ok, false, bad); // ditolak
    if (!r.ok) assert.equal(r.code, "key_format"); // kode key_format
  }
});

// precheckLlmKey: awalan khusus penyedia (keyPrefix di registri) hanya diterima oleh pemiliknya.
test("precheckLlmKey: awalan khusus penyedia (keyPrefix di registri) hanya untuk pemiliknya", () => {
  const owners = LLM_PROVIDERS.filter((p) => p.keyPrefix); // penyedia yang punya awalan khusus
  assert.ok(owners.length >= 2, "anthropic dan openrouter punya awalan khusus"); // minimal dua pemilik
  for (const owner of owners) { // untuk tiap pemilik
    const key = fake(owner.keyPrefix!); // kunci palsu dengan awalan pemilik
    assert.equal(precheckLlmKey(owner.id, key).ok, true, `${owner.id} menerima kuncinya sendiri`); // pemilik menerima kuncinya sendiri
    for (const other of verifiedIds.filter((id) => id !== owner.id)) { // penyedia lain menolak
      const r = precheckLlmKey(other, key);
      assert.equal(r.ok, false, `${other} menolak kunci ${owner.id}`);
      if (!r.ok) assert.equal(r.code, "wrong_provider"); // kode wrong_provider
    }
  }
});

// precheckLlmKey: penyedia tak dikenal atau belum verified ditolak, dan pesan galat tidak memuat kunci.
test("precheckLlmKey: penyedia tak dikenal atau belum verified ditolak, dan pesan galat tidak memuat kunci", () => {
  const r = precheckLlmKey("azure", fake("sk-")); // penyedia tak dikenal
  assert.equal(r.ok, false); // ditolak
  if (!r.ok) assert.equal(r.code, "unknown_provider"); // kode unknown_provider
  if (unverified) { // bila ada penyedia belum verified
    const u = precheckLlmKey(unverified.id, fake("sk-"));
    assert.equal(u.ok, false, `${unverified.id} belum verified`);
    if (!u.ok) assert.equal(u.code, "provider_unverified"); // kode provider_unverified
  }
  const key = fake("sk-ant-"); // kunci Anthropic dipakai di OpenAI
  const wrong = precheckLlmKey("openai", key);
  assert.equal(wrong.ok, false); // ditolak
  if (!wrong.ok) {
    assert.ok(!wrong.message.includes(key)); // pesan galat tidak memuat kunci
    assert.ok(!wrong.message.includes(key.slice(-8))); // juga tidak memuat 8 karakter terakhir
  }
});

// precheckLlmModel: kosong berarti tidak memilih model. Nama model 1 sampai 100 karakter dari huruf, angka, titik, titik dua, garis miring, dan strip.
test("precheckLlmModel: kosong berarti tidak memilih; 1 sampai 100 karakter dari [A-Za-z0-9._:/-]", () => {
  for (const blank of [undefined, null, "", "   "]) { // nilai kosong
    const r = precheckLlmModel(blank);
    assert.deepEqual(r, { ok: true, model: null }, String(blank)); // berarti tidak memilih model
  }
  for (const good of ["gpt-4o", "claude-sonnet-4-5", "qwen/qwen3-32b:free", "gemini-2.0-flash.001", "a", "m".repeat(MODEL_MAX_LENGTH)]) { // nama model yang sah
    const r = precheckLlmModel(`  ${good} `); // spasi di tepi dibuang
    assert.deepEqual(r, { ok: true, model: good }, good); // model dikembalikan rapi
  }
  for (const bad of ["m".repeat(MODEL_MAX_LENGTH + 1), "gpt 4o", "gpt-4o;rm", "model\nbaru", "gpt-4o?x=1", "modèl", "a@b", 42, {}]) { // nama model yang tidak sah
    const r = precheckLlmModel(bad);
    assert.equal(r.ok, false, String(bad)); // ditolak
    if (!r.ok) {
      assert.equal(r.code, "model_format"); // kode model_format
      assert.equal(r.message, describeLlmKeyError("model_format")); // pesan sesuai kode
    }
  }
});

// precheckLlmModel: penyedia yang mewajibkan model menolak nilai kosong dengan kode model_required.
test("precheckLlmModel: penyedia yang mewajibkan model menolak kosong dengan model_required", () => {
  for (const blank of [undefined, null, "", "   "]) { // nilai kosong
    const r = precheckLlmModel(blank, { required: true }); // penyedia mewajibkan model
    assert.equal(r.ok, false, String(blank)); // ditolak
    if (!r.ok) {
      assert.equal(r.code, "model_required"); // kode model_required
      assert.equal(r.message, describeLlmKeyError("model_required")); // pesan sesuai kode
    }
  }
  assert.deepEqual(precheckLlmModel("  gpt-4o ", { required: true }), { ok: true, model: "gpt-4o" }); // model sah lolos dan dirapikan
  const bad = precheckLlmModel("gpt 4o", { required: true }); // model dengan spasi ditolak
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.code, "model_format"); // kode model_format
  assert.deepEqual(precheckLlmModel("", { required: false }), { ok: true, model: null }); // tidak wajib: kosong berarti null
});

// canSaveLlmKey: penyedia yang mewajibkan model butuh nama model sah, yang lain boleh tanpa model.
test("canSaveLlmKey: penyedia requiresModel butuh nama model yang sah, yang lain boleh tanpa model", () => {
  const ok = { usable: true, consent: true, key: "abc", requiresModel: true }; // dasar: fitur aktif, persetujuan ada, kunci terisi, model wajib
  assert.equal(canSaveLlmKey({ ...ok, model: "gpt-4o" }), true); // model sah: boleh simpan
  assert.equal(canSaveLlmKey({ ...ok, model: "  gpt-4o  " }), true); // spasi di tepi masih sah
  for (const missing of [undefined, null, "", "   "]) assert.equal(canSaveLlmKey({ ...ok, model: missing }), false, `kosong: ${String(missing)}`); // model kosong ditolak
  for (const bad of ["gpt 4o", "m".repeat(MODEL_MAX_LENGTH + 1), "gpt;4o", 5]) assert.equal(canSaveLlmKey({ ...ok, model: bad }), false, String(bad)); // model tidak sah ditolak
  // model sah tidak menggantikan persetujuan atau kunci
  assert.equal(canSaveLlmKey({ ...ok, model: "gpt-4o", consent: false }), false); // tanpa persetujuan: ditolak
  assert.equal(canSaveLlmKey({ ...ok, model: "gpt-4o", key: "" }), false); // tanpa kunci: ditolak
  // penyedia lain: model opsional
  assert.equal(canSaveLlmKey({ usable: true, consent: true, key: "abc", requiresModel: false, model: "" }), true); // model opsional: boleh kosong
  assert.equal(canSaveLlmKey({ usable: true, consent: true, key: "abc", model: undefined }), true); // tanpa model: boleh
});

// canSaveLlmKey: tombol simpan butuh penyedia aktif, persetujuan bernilai true, dan kunci terisi.
test("canSaveLlmKey: tombol simpan butuh penyedia aktif, persetujuan true, dan kunci terisi", () => {
  const ok = { usable: true, consent: true, key: "abc" }; // dasar
  assert.equal(canSaveLlmKey(ok), true); // semua syarat terpenuhi
  assert.equal(canSaveLlmKey({ ...ok, consent: false }), false, "tanpa centang persetujuan");
  assert.equal(canSaveLlmKey({ ...ok, usable: false }), false, "fitur mati atau penyedia belum verified");
  assert.equal(canSaveLlmKey({ ...ok, key: "" }), false); // kunci kosong ditolak
  assert.equal(canSaveLlmKey({ ...ok, key: "   " }), false); // kunci berupa spasi ditolak
  assert.equal(canSaveLlmKey({ ...ok, key: undefined }), false); // kunci undefined ditolak
  // persetujuan harus persis true, bukan nilai yang "kebetulan benar"
  for (const loose of ["true", 1, "on", {}, [], null, undefined]) { // nilai yang hanya kebetulan benar
    assert.equal(canSaveLlmKey({ ...ok, consent: loose }), false, String(loose)); // tetap ditolak
  }
});

// llmConsentText: teks persetujuan menyebut penyedia, data CV dan profil, pemrosesan di luar negeri, dan tagihan ditanggung pengguna.
test("llmConsentText: menyebut penyedia, data CV dan profil, luar negeri, dan tagihan ditanggung pengguna", () => {
  for (const p of LLM_PROVIDERS) { // untuk tiap penyedia
    const t = llmConsentText(p.label); // teks memakai label penyedia
    assert.ok(t.includes(p.label), p.id); // label ikut tampil
    assert.match(t, /CV dan profil/); // regex: menyebut CV dan profil
    assert.match(t, /di luar negeri/); // regex: menyebut luar negeri
    assert.match(t, /tagihan/i); // regex: menyebut tagihan
    assert.match(t, /setuju/); // regex: meminta persetujuan
  }
  assert.notEqual(llmConsentText("OpenAI"), llmConsentText("Anthropic (Claude)")); // label berbeda, teks berbeda
});

// Kolom model: label wajib atau opsional mengikuti registri, dan petunjuk wajib berbeda dari opsional.
test("kolom model: label wajib atau opsional mengikuti registri, petunjuk wajib berbeda dari opsional", () => {
  assert.equal(llmModelLabel(true), "Model (wajib)"); // wajib
  assert.equal(llmModelLabel(false), "Model (opsional)"); // opsional
  assert.equal(llmModelLabel(undefined), "Model (opsional)"); // tanpa nilai: opsional
  for (const p of LLM_PROVIDERS) { // ikuti registri tiap penyedia
    assert.equal(llmModelLabel(p.requiresModel), p.requiresModel === true ? "Model (wajib)" : "Model (opsional)", p.id);
  }
  assert.notEqual(LLM_MODEL_HINT, LLM_MODEL_REQUIRED_HINT); // petunjuk wajib berbeda dari opsional
  assert.match(LLM_MODEL_HINT, /Opsional/); // regex: petunjuk opsional
  assert.match(LLM_MODEL_REQUIRED_HINT, /^Wajib\./); // regex: petunjuk wajib diawali kata Wajib
  assert.match(LLM_MODEL_REQUIRED_HINT, /nama modelnya/); // regex: menyebut nama model
});

// describeLlmKeyError: tiap kode kontrak punya pesan Indonesia sendiri, dan kode asing memakai pesan umum.
test("describeLlmKeyError: setiap kode kontrak punya pesan Indonesia sendiri, kode asing memakai pesan umum", () => {
  const codes = [ // daftar kode kontrak dengan backend
    "byok_disabled",
    "unknown_provider",
    "provider_unverified",
    "consent_required",
    "key_format",
    "model_format",
    "model_required",
    "wrong_provider",
    "too_many_attempts",
    "key_invalid",
    "validation_unavailable",
    "encryption_unavailable",
    "not_found",
  ];
  const messages = codes.map((c) => describeLlmKeyError(c)); // pesan untuk tiap kode
  for (const [i, m] of messages.entries()) { // periksa tiap pesan
    assert.ok(m.length > 10, codes[i]); // cukup panjang
    assert.doesNotMatch(m, /undefined|NaN|\[object/, codes[i]); // tanpa nilai rusak
  }
  assert.equal(new Set(messages).size, codes.length, "tidak ada dua kode dengan pesan yang sama"); // tidak ada dua kode dengan pesan sama
  const generic = describeLlmKeyError("kode_baru_yang_belum_dikenal"); // kode asing: pesan umum
  assert.ok(!messages.includes(generic)); // pesan umum bukan milik kode lain
  assert.equal(describeLlmKeyError(undefined), generic); // undefined: pesan umum
  assert.equal(describeLlmKeyError(null), generic); // null: pesan umum
  assert.equal(describeLlmKeyError(42), generic); // angka: pesan umum
});

// provider_unverified dan consent_required punya arahan yang jelas, baik dari kode langsung maupun dari galat API.
test("describeLlmKeyError: provider_unverified dan consent_required punya arahan yang jelas", () => {
  assert.match(describeLlmKeyError("provider_unverified"), /belum tersedia/); // regex: belum tersedia
  assert.match(describeLlmKeyError("provider_unverified"), /belum bisa disimpan/); // regex: belum bisa disimpan
  assert.match(describeLlmKeyError("consent_required"), /Centang persetujuan/); // regex: arahan centang persetujuan
  assert.match(describeLlmKeyApiError(new ApiError(400, body({ code: "provider_unverified" }))), /belum tersedia/); // galat API 400 dengan kode di badan
  assert.match(describeLlmKeyApiError(new ApiError(400, body({ code: "consent_required" }))), /Centang persetujuan/);
  assert.match(describeLlmKeyApiError(new ApiError(400, body({ code: "model_format" }))), /Nama model/);
  assert.match(describeLlmKeyError("model_required"), /butuh nama model/); // regex: butuh nama model
  assert.match(describeLlmKeyApiError(new ApiError(400, body({ code: "model_required" }))), /butuh nama model/);
});

// key_invalid dan validation_unavailable menyebut kunci belum disimpan.
test("describeLlmKeyError: key_invalid dan validation_unavailable menyebut kunci belum disimpan", () => {
  assert.match(describeLlmKeyError("key_invalid"), /tidak disimpan/); // regex: tidak disimpan
  assert.match(describeLlmKeyError("validation_unavailable"), /belum disimpan/); // regex: belum disimpan
  assert.doesNotMatch(describeLlmKeyError("encryption_unavailable"), /administrator/); // regex: tanpa kata administrator
  assert.match(describeLlmKeyError("encryption_unavailable"), /belum bisa disimpan dengan aman/); // regex: belum bisa disimpan dengan aman
});

// too_many_attempts menyebut waktu tunggu bila ada.
test("describeLlmKeyError: too_many_attempts menyebut waktu tunggu bila ada", () => {
  assert.match(describeLlmKeyError("too_many_attempts", 45), /45 detik/); // regex: detik
  assert.match(describeLlmKeyError("too_many_attempts", 1800), /30 menit/); // regex: menit
  assert.match(describeLlmKeyError("too_many_attempts"), /beberapa saat lagi/); // regex: tanpa waktu, kalimat umum
});

// describeLlmKeyApiError: kode dari badan jawaban, Retry-After, 401, 5xx, dan galat jaringan.
test("describeLlmKeyApiError: kode dari badan jawaban, Retry-After, 401, 5xx, dan jaringan", () => {
  assert.match(describeLlmKeyApiError(new ApiError(400, body({ code: "key_invalid" }))), /ditolak oleh penyedia/); // kunci ditolak penyedia
  assert.match(describeLlmKeyApiError(new ApiError(403, body({ code: "byok_disabled" }))), /belum aktif/); // fitur belum aktif
  assert.match(describeLlmKeyApiError(new ApiError(404, body({ code: "not_found" }))), /Belum ada kunci/); // belum ada kunci tersimpan
  assert.match(describeLlmKeyApiError(new ApiError(429, body({ code: "too_many_attempts" }), 120)), /2 menit/); // 429 dengan Retry-After 120 detik menjadi 2 menit
  assert.match(describeLlmKeyApiError(new ApiError(429, "")), /Terlalu sering mencoba/); // 429 tanpa badan
  assert.match(describeLlmKeyApiError(new ApiError(401, "")), /Masuk lagi/); // 401: minta masuk lagi
  assert.match(describeLlmKeyApiError(new ApiError(503, "gateway")), /Server sedang bermasalah/); // 503: server bermasalah
  assert.match(describeLlmKeyApiError(new TypeError("Failed to fetch")), /tidak dapat dihubungi/); // galat jaringan
});

// Teks mentah dari server tidak pernah ikut tampil, supaya kunci atau rincian internal tidak bocor.
test("describeLlmKeyApiError: teks mentah dari server tidak pernah ikut tampil", () => {
  const leak = "kunci-rahasia-" + "z".repeat(20); // teks rahasia yang sengaja dimasukkan ke galat
  for (const err of [new ApiError(400, leak), new ApiError(500, body({ error: leak })), new ApiError(422, body({ error: leak, message: leak }))]) { // berbagai bentuk galat berisi teks itu
    assert.ok(!describeLlmKeyApiError(err).includes(leak)); // pesan tampilan tidak memuatnya
  }
});

// maskLast4: titik di depan dan hanya empat karakter terakhir.
test("maskLast4: titik di depan, hanya 4 karakter terakhir", () => {
  assert.equal(maskLast4("abcd"), "••••abcd"); // empat karakter
  assert.equal(maskLast4("  wxyz "), "••••wxyz"); // spasi dipangkas
  // Bila server keliru mengirim lebih panjang, tetap hanya 4 karakter terakhir yang tampil.
  assert.equal(maskLast4("sk-ant-rahasia-1234"), "••••1234"); // server keliru mengirim lebih panjang: tetap empat karakter
  assert.equal(maskLast4(""), "••••"); // kosong: hanya titik
  assert.equal(maskLast4(undefined), "••••"); // undefined: hanya titik
  assert.equal(maskLast4(1234), "••••"); // bukan teks: hanya titik
});

// formatKeyDate: tanggal Indonesia zona WIB, kosong bila tidak terbaca.
test("formatKeyDate: tanggal Indonesia zona WIB, kosong bila tidak terbaca", () => {
  assert.equal(formatKeyDate("2026-11-23T10:00:00.000Z"), "23 November 2026"); // format tanggal Indonesia
  // 20:00 UTC sudah hari berikutnya di WIB
  assert.equal(formatKeyDate("2026-12-31T20:00:00Z"), "1 Januari 2027"); // lewat tengah malam WIB: hari berikutnya
  assert.equal(formatKeyDate(null), ""); // null: kosong
  assert.equal(formatKeyDate("bukan tanggal"), ""); // bukan tanggal: kosong
  assert.equal(formatKeyDate(undefined), ""); // undefined: kosong
});

// Status tampilan kunci: valid, tidak valid, atau belum ada.
test("status tampilan: valid, tidak valid, belum ada", () => {
  assert.equal(llmKeyView(null), "none"); // null: belum ada
  assert.equal(llmKeyView(undefined), "none");
  assert.equal(llmKeyView(row("openai")), "valid"); // baris valid
  assert.equal(llmKeyView(row("openai", { status: "invalid" })), "invalid"); // baris tidak valid
  assert.deepEqual(LLM_KEY_STATUS_LABEL, { valid: "Tersimpan dan valid", invalid: "Tidak valid", none: "Belum ada" }); // label tiap status
});

// describeTestResult: valid, invalid, dan unavailable punya nada berbeda. Hasil asing menjadi galat.
test("describeTestResult: valid, invalid, unavailable punya nada berbeda; hasil asing jadi galat", () => {
  assert.equal(describeTestResult("valid").tone, "ok"); // valid: nada ok
  assert.equal(describeTestResult("invalid").tone, "error"); // invalid: nada galat
  const unavailable = describeTestResult("unavailable"); // unavailable: nada peringatan
  assert.equal(unavailable.tone, "warn");
  assert.match(unavailable.text, /status kunci tidak berubah/); // regex: status kunci tidak berubah
  assert.equal(describeTestResult("???").tone, "error"); // hasil asing: nada galat
  assert.equal(describeTestResult(undefined).tone, "error"); // undefined: nada galat
});

// parseLlmKeysResponse: membaca bentuk kontrak backend (termasuk model) dan hanya membawa empat karakter terakhir kunci.
test("parseLlmKeysResponse: membaca bentuk kontrak (termasuk model) dan hanya membawa 4 karakter terakhir", () => {
  const parsed = parseLlmKeysResponse({ // respons contoh dari backend
    enabled: true,
    providers: ["anthropic", "openai", "gemini", "openrouter"],
    keys: [
      { provider: "openai", last4: "1234", status: "valid", lastValidatedAt: "2026-11-23T10:00:00Z", updatedAt: "2026-11-23T10:00:00Z", model: "gpt-4o", key_encrypted: "RAHASIA" },
      { provider: "gemini", last4: "sk-ant-penuh-9876", status: "invalid", lastValidatedAt: null, updatedAt: null, model: null },
    ],
  });
  assert.ok(parsed); // hasil terbaca
  assert.equal(parsed.enabled, true); // fitur aktif
  assert.deepEqual(parsed.keys.map((k) => [k.provider, k.last4, k.status, k.model]), [ // ringkas jadi penyedia, last4, status, model
    ["openai", "1234", "valid", "gpt-4o"],
    ["gemini", "9876", "invalid", null],
  ]);
  assert.ok(!JSON.stringify(parsed).includes("RAHASIA")); // tidak ada teks rahasia di hasil
});

// parseLlmKeysResponse: model hilang atau bukan teks menjadi null, dan model terlalu panjang dipotong.
test("parseLlmKeysResponse: model hilang atau bukan teks menjadi null, model terlalu panjang dipotong", () => {
  const parsed = parseLlmKeysResponse({ // tiga baris kunci dengan model berbeda
    enabled: true,
    keys: [
      { provider: "openai", last4: "1111", status: "valid" },
      { provider: "gemini", last4: "2222", status: "valid", model: 42 },
      { provider: "anthropic", last4: "3333", status: "valid", model: "m".repeat(500) },
    ],
  });
  assert.ok(parsed); // hasil terbaca
  assert.equal(parsed.keys[0].model, null); // model hilang: null
  assert.equal(parsed.keys[1].model, null); // model angka: null
  assert.equal(parsed.keys[2].model?.length, MODEL_MAX_LENGTH); // model dipotong ke batas
});

// parseLlmKeysResponse: enabled hanya true bila persis true, baris asing dibuang, dan status asing dianggap tidak valid.
test("parseLlmKeysResponse: enabled hanya true bila persis true; baris asing dibuang; status asing dianggap tidak valid", () => {
  const parsed = parseLlmKeysResponse({ // respons dengan nilai tidak lazim
    enabled: "true",
    providers: ["openai", "azure"],
    keys: [
      { provider: "azure", last4: "aaaa", status: "valid" },
      { provider: "openai", last4: "bbbb", status: "mungkin" },
      { provider: "gemini" },
      "bukan objek",
    ],
  });
  assert.ok(parsed); // hasil terbaca
  assert.equal(parsed.enabled, false); // enabled berupa teks: false
  assert.deepEqual(parsed.providers, ["openai"]); // penyedia asing dibuang
  assert.equal(parsed.keys.length, 1); // baris asing dibuang
  assert.equal(parsed.keys[0].status, "invalid"); // status asing dianggap tidak valid
});

// parseLlmKeysResponse: daftar penyedia kosong atau hilang memakai seluruh registri, dan bentuk rusak menghasilkan null.
test("parseLlmKeysResponse: daftar penyedia kosong atau hilang memakai seluruh registri; bentuk rusak menghasilkan null", () => {
  assert.deepEqual(parseLlmKeysResponse({ enabled: false, keys: [] })?.providers, [...LLM_PROVIDER_IDS]); // tanpa daftar penyedia: seluruh registri
  assert.deepEqual(parseLlmKeysResponse({ enabled: false, providers: [], keys: [] })?.providers, [...LLM_PROVIDER_IDS]); // daftar kosong: seluruh registri
  for (const bad of [null, undefined, "x", 5, [], {}, { enabled: true }, { keys: "bukan array" }]) { // bentuk rusak
    assert.equal(parseLlmKeysResponse(bad), null); // hasil null
  }
});

// Pembaca respons simpan, uji, dan hapus.
test("parseSaveResponse, parseTestResponse, parseDeleteResponse", () => {
  const saved = parseSaveResponse({ key: { provider: "anthropic", last4: "abcd", status: "valid", lastValidatedAt: "2026-11-23T10:00:00Z", model: "claude-haiku-4-5" } }); // respons simpan yang sah
  assert.equal(saved?.provider, "anthropic"); // penyedia terbaca
  assert.equal(saved?.last4, "abcd"); // empat karakter terakhir
  assert.equal(saved?.model, "claude-haiku-4-5"); // model terbaca
  assert.equal(saved?.updatedAt, null); // tanggal hilang menjadi null
  assert.equal(parseSaveResponse({}), null); // kosong: null
  assert.equal(parseSaveResponse(null), null); // null: null

  const tested = parseTestResponse({ result: "unavailable", key: { provider: "openai", last4: "1111", status: "valid", lastValidatedAt: null } }); // respons uji yang sah
  assert.equal(tested?.result, "unavailable"); // hasil uji
  assert.equal(tested?.key?.provider, "openai");
  assert.equal(parseTestResponse({ result: "valid" })?.key, null); // tanpa kunci: key null
  assert.equal(parseTestResponse({ result: "aneh", key: {} }), null); // hasil asing: null

  assert.equal(parseDeleteResponse({ deleted: true }), true); // hapus berhasil
  assert.equal(parseDeleteResponse({ deleted: false }), false); // hapus tidak terjadi
  assert.equal(parseDeleteResponse({}), false); // tanpa penanda: false
  assert.equal(parseLlmKeyRow({ provider: "openai", last4: 1234 }), null); // baris dengan last4 bukan teks: null
});

// upsertKey dan removeKey: satu baris per penyedia, dan daftar asli tidak diubah.
test("upsertKey dan removeKey: satu baris per penyedia, daftar asli tidak diubah", () => {
  const start = [row("openai"), row("gemini")]; // daftar awal dua kunci
  const next = upsertKey(start, row("openai", { last4: "9999", status: "invalid" })); // ganti baris OpenAI
  assert.equal(next.length, 2); // tetap dua baris
  assert.equal(next.find((k) => k.provider === "openai")?.last4, "9999"); // baris OpenAI berubah
  assert.equal(start.find((k) => k.provider === "openai")?.last4, "wxyz"); // daftar asli tidak berubah
  assert.equal(upsertKey([], row("anthropic")).length, 1); // penyedia baru ditambahkan
  assert.deepEqual(removeKey(start, "openai").map((k) => k.provider), ["gemini"]); // hapus satu penyedia
  assert.equal(removeKey(start, "anthropic").length, 2); // hapus yang tidak ada: tidak berubah
  assert.equal(start.length, 2); // daftar asli tetap dua
});

// visibleProviders: urutan tetap dari registri, dan hanya penyedia yang disebut server.
test("visibleProviders: urutan tetap dari registri, hanya yang disebut server", () => {
  assert.deepEqual(visibleProviders(["openrouter", "anthropic"]).map((p) => p.id), ["anthropic", "openrouter"]); // urutan registri, bukan urutan server
  assert.deepEqual(visibleProviders([...LLM_PROVIDER_IDS]).map((p) => p.id), [...LLM_PROVIDER_IDS]); // semua penyedia
  assert.deepEqual(visibleProviders(["anthropic", "openai"]).map((p) => p.id), ["openai", "anthropic"], "OpenAI di depan Anthropic");
});

// Catatan di kartu: kuota tidak terpotong tetapi tetap dibatasi laju, dan kunci terenkripsi dengan hanya empat karakter terakhir tersimpan terbaca.
test("catatan di kartu: kuota tidak terpotong tetapi tetap dibatasi laju; kunci terenkripsi dan hanya 4 karakter", () => {
  assert.match(LLM_KEYS_QUOTA_NOTE, /tidak dihitung ke kuota draf bulanan/); // regex: tidak dihitung ke kuota draf
  assert.match(LLM_KEYS_QUOTA_NOTE, /dibatasi laju/); // regex: dibatasi laju
  assert.match(LLM_KEYS_STORAGE_NOTE, /terenkripsi/); // regex: terenkripsi
  assert.match(LLM_KEYS_STORAGE_NOTE, /4 karakter terakhir/); // regex: empat karakter terakhir
  assert.match(LLM_KEYS_DISABLED_TEXT, /belum tersedia/); // regex: fitur belum tersedia
});

// Mode demo (mock): simpan hanya membawa empat karakter terakhir dan model, lalu uji ulang dan hapus bekerja per penyedia.
test("mode demo: simpan hanya membawa 4 karakter terakhir dan model, uji ulang dan hapus bekerja per penyedia", () => {
  const key = fake("sk-ant-", 48); // kunci palsu Anthropic
  const now = new Date("2026-11-23T10:00:00Z"); // waktu tetap
  const saved = mockSaveKey([], "anthropic", ` ${key} `, "claude-haiku-4-5", now); // simpan lewat mock
  assert.equal(saved.key.last4, key.slice(-4)); // empat karakter terakhir
  assert.equal(saved.key.status, "valid"); // status valid
  assert.equal(saved.key.model, "claude-haiku-4-5"); // model tersimpan
  assert.equal(saved.key.lastValidatedAt, now.toISOString()); // waktu validasi
  assert.ok(!JSON.stringify(saved).includes(key), "kunci utuh tidak muncul di hasil mock");
  assert.ok(!JSON.stringify(saved).includes(key.slice(0, -4)), "bagian depan kunci tidak ikut");
  assert.equal(mockSaveKey([], "openai", key).key.model, null, "tanpa model: null"); // tanpa model: null

  const later = new Date("2026-11-24T10:00:00Z"); // waktu uji ulang
  const tested = mockTestKey(saved.rows, "anthropic", later); // uji ulang kunci Anthropic
  assert.equal(tested?.response.result, "valid"); // hasil valid
  assert.equal(tested?.response.key?.lastValidatedAt, later.toISOString());
  assert.equal(tested?.response.key?.model, "claude-haiku-4-5", "uji ulang tidak mengubah model"); // uji ulang tidak mengubah model
  assert.equal(mockTestKey(saved.rows, "openai", later), null, "tanpa kunci tersimpan: tidak ada yang diuji");

  assert.equal(mockLlmKeysResponse(saved.rows).enabled, true); // fitur aktif di mode demo
  assert.deepEqual(mockLlmKeysResponse([]).providers, [...LLM_PROVIDER_IDS]); // daftar penyedia lengkap

  const removed = mockDeleteKey(saved.rows, "anthropic"); // hapus kunci Anthropic
  assert.equal(removed.deleted, true); // terhapus
  assert.equal(removed.rows.length, 0); // daftar kosong
  assert.equal(mockDeleteKey(removed.rows, "anthropic").deleted, false); // hapus lagi: tidak ada yang terhapus
});

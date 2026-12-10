// Tes untuk Edge Function green-career-assessment (asesmen kesiapan karier hijau): supabase/functions/green-career-assessment/index.ts, _shared/chat-chain.ts, providers.ts, numes-keys.ts, dan green-assessment.ts.
// Jenisnya campuran: pembaca-source (regex pada teks index.ts, karena fungsi Deno tidak bisa dijalankan di sini) dan unit test runChain dengan fetch palsu. Mock adalah pengganti objek asli yang merekam panggilan.
// Jalankan: node --test pada file tes ini. Padanan Laravel: feature test dengan Http::fake untuk rantai penyedia LLM, dan unit test untuk perapian jawaban model.
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import { readFileSync } from "node:fs"; // baca berkas dari disk
import { resolveChain } from "../supabase/functions/_shared/providers.ts"; // pembuat rantai penyedia dari daftar model dan kunci
import { resetNumesPools } from "../supabase/functions/_shared/numes-keys.ts"; // reset kolam kunci Numes antartes
import { runChain } from "../supabase/functions/_shared/chat-chain.ts"; // eksekutor rantai penyedia dengan cadangan
import {
  MAX_QUESTIONS, // batas jumlah soal
  READY_THRESHOLD, // ambang skor siap
  normalizeFeedback, // perapi umpan balik
  normalizeQuestions, // perapi daftar soal
  parseQuestionsReply, // pembaca balasan soal dari model
  parseScoreReply, // pembaca balasan skor dari model
  statusForScore, // status dari skor
} from "../supabase/functions/_shared/green-assessment.ts";
import { describeError } from "../src/lib/authErrors.ts"; // pengubah galat menjadi pesan layar
import {
  MSG_GENERATE_FAILED,
  MSG_SAVE_FAILED,
  MSG_SCORE_FAILED,
  MSG_SERVER_ERROR,
} from "../supabase/functions/_shared/green-assessment.ts";

// Edge Function green-career-assessment berjalan di Deno dan tidak bisa dijalankan di sini. Pengaitannya diperiksa
// lewat teks sumber; rantai penyedia dan perapian jawaban model dites langsung dengan fetch palsu.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper: baca file relatif sebagai teks
const FN = "../supabase/functions/green-career-assessment/index.ts"; // jalur source Edge Function

// ---- pengaitan di index.ts ----

// Pembaca-source: fungsi memakai rantai penyedia bersama, bukan satu model OpenRouter gratis.
test("green-career-assessment: memakai rantai penyedia bersama, bukan satu model OpenRouter gratis", () => {
  const src = read(FN); // teks index.ts
  assert.match(src, /import \{ DEFAULT_FREE_MODELS, numesKeysFromEnv, parseModelList, platformChain \} from "\.\.\/_shared\/providers\.ts"/); // regex: impor helper rantai dari folder bersama
  assert.match(src, /import \{ runChain \} from "\.\.\/_shared\/chat-chain\.ts"/); // regex: impor runChain
  assert.match(src, /platformChain\(\s*parseModelList\(Deno\.env\.get\("FREE_MODELS"\) \?\? Deno\.env\.get\("FREE_MODEL"\), DEFAULT_FREE_MODELS\)/); // regex: rantai platform dibangun dari daftar model di env
  assert.match(src, /GEMINI_API_KEY/); // regex: kunci Gemini dibaca
  assert.match(src, /ANTHROPIC_API_KEY/); // regex: kunci Anthropic dibaca
  assert.match(src, /numes: numesKeysFromEnv\(\(name\) => Deno\.env\.get\(name\)\)/); // regex: kunci Numes dibaca dari env
  // batas waktu Numes (NUMES_TIMEOUT_MS, bawaan 12 detik) dikirim ke kedua panggilan runChain
  assert.match(src, /DEFAULT_NUMES_CALL_TIMEOUT_MS/); // regex: batas waktu Numes bawaan
  assert.equal([...src.matchAll(/numesTimeoutMs: NUMES_TIMEOUT_MS,/g)].length, 2); // regex: batas dikirim ke kedua panggilan (tepat dua kemunculan)
  // dua mode sama-sama lewat runChain
  assert.equal([...src.matchAll(/await runChain\(MODELS/g)].length, 2); // regex: dua mode sama-sama lewat runChain
  // tidak ada lagi panggilan langsung ke OpenRouter atau model gratis yang sudah dicabut
  assert.doesNotMatch(src, /openrouter\.ai/); // regex: tidak ada panggilan langsung ke OpenRouter
  assert.doesNotMatch(src, /deepseek-v4-flash/); // regex: model gratis lama sudah dicabut
  assert.doesNotMatch(src, /await fetch\(/); // regex: tidak ada fetch langsung
});

// Kegagalan dicatat lewat console.error dengan kode alasan, tanpa data pengguna.
test("green-career-assessment: kegagalan dicatat lewat console.error dengan kode alasan, tanpa data pengguna", () => {
  const src = read(FN); // teks index.ts
  assert.match(src, /console\.error\(`\$\{TAG\} generate_failed all_providers_failed/); // regex: log semua penyedia gagal saat membuat soal
  assert.match(src, /console\.error\(`\$\{TAG\} score_failed all_providers_failed/); // regex: log semua penyedia gagal saat menilai
  assert.match(src, /console\.error\(`\$\{TAG\} insert_failed table=green_career_assessments code=/); // regex: log gagal insert
  assert.match(src, /console\.error\(`\$\{TAG\} update_failed table=green_career_assessments code=/); // regex: log gagal update
  assert.match(src, /console\.error\(`\$\{TAG\} unhandled /); // regex: log galat tak tertangani
  assert.match(src, /console\.error\(`\$\{TAG\} not_configured/); // regex: log fungsi belum dikonfigurasi
  // baris log tidak menyebut isi prompt, jawaban, token, atau kunci
  const logs = [...src.matchAll(/console\.error\(([^\n]*)\)/g)].map((m) => m[1]).join("\n"); // ambil semua argumen console.error
  assert.doesNotMatch(logs, /token|user\b|answers|Authorization|KEY|SERVICE_ROLE/); // regex: log tidak memuat data sensitif
  const chain = read("../supabase/functions/_shared/chat-chain.ts"); // source rantai bersama
  const chainLogs = [...chain.matchAll(/logger\.(?:error|log)\(([^\n]*)\)/g)].map((m) => m[1]).join("\n"); // ambil semua argumen logger
  assert.match(chainLogs, /provider_failed reason=\$\{reason\} model=\$\{candidate\.entry\}/); // regex: log kegagalan memuat kode alasan dan nama model
  assert.match(chainLogs, /model accepted \$\{candidate\.entry\}/); // regex: log sukses memuat nama model
  assert.doesNotMatch(chainLogs, /messages|content|headers|Authorization|text\(\)/); // regex: log rantai tidak memuat prompt, isi, atau header
});

// Bila semua penyedia gagal, fungsi membalas 502 berbahasa Indonesia, bukan 500 mentah.
test("green-career-assessment: semua penyedia gagal membalas 502 berbahasa Indonesia, bukan 500 mentah", () => {
  const src = read(FN);
  assert.match(src, /return json\(\{ error: MSG_GENERATE_FAILED \}, 502\)/); // regex: gagal membuat soal menjadi 502
  assert.match(src, /return json\(\{ error: MSG_SCORE_FAILED \}, 502\)/); // regex: gagal menilai menjadi 502
  assert.match(src, /AI not configured \(no provider key set\)" \}, 503\)/); // regex: tanpa kunci penyedia sama sekali menjadi 503
  // galat database dan galat tak terduga tidak membocorkan teks mentah ke pengguna
  assert.match(src, /return json\(\{ error: MSG_SAVE_FAILED \}, 500\)/); // regex: gagal simpan menjadi 500 dengan pesan aman
  assert.match(src, /return json\(\{ error: MSG_SERVER_ERROR \}, 500\)/); // regex: galat tak terduga menjadi 500 dengan pesan aman
  assert.doesNotMatch(src, /error: insErr\.message/); // regex: pesan database tidak bocor
  assert.doesNotMatch(src, /error: String\(e\?\.message/); // regex: pesan galat mentah tidak bocor
});

// Autentikasi, mode, dan bentuk balasan sukses tidak berubah.
test("green-career-assessment: autentikasi, mode, dan bentuk balasan sukses tidak berubah", () => {
  const src = read(FN);
  assert.match(src, /return json\(\{ error: "Missing auth token" \}, 401\)/); // regex: tanpa token menjadi 401
  assert.match(src, /return json\(\{ error: "Invalid token" \}, 401\)/); // regex: token tidak valid menjadi 401
  assert.match(src, /const mode = body\?\.mode \?\? "generate"/); // regex: mode bawaan generate
  assert.match(src, /return json\(\{ assessmentId: row\.id, job: \{ id: job\.id, title: job\.title, company: job\.company \}, questions \}\)/); // regex: bentuk balasan mode generate
  assert.match(src, /return json\(\{ readinessScore: score, status, feedback \}\)/); // regex: bentuk balasan mode score
  // kolom yang ditulis ada di tabel production: status ('interviewing', 'ready', 'needs_development'), assessment, transcript
  assert.match(src, /insert\(\{ user_id: userId, job_id: jobId, status: "interviewing", assessment: \{ questions \} \}\)/); // regex: insert baris dengan status interviewing
  assert.match(src, /update\(\{ status, readiness_score: score, transcript: answers, feedback, updated_at:/); // regex: update skor dan transkrip
  // tidak membaca kuota bulanan lamaran: asesmen opsional dan tanpa biaya
  assert.doesNotMatch(src, /get_quota_status|consume_monthly_apply/); // regex: tidak menyentuh kuota bulanan lamaran
});

// Pesan galat Indonesia harus lolos describeError apa adanya agar tampil utuh di layar.
test("pesan galat Indonesia lolos describeError apa adanya di layar", () => {
  for (const msg of [MSG_GENERATE_FAILED, MSG_SCORE_FAILED, MSG_SAVE_FAILED, MSG_SERVER_ERROR]) { // empat pesan galat bersama
    assert.equal(describeError(new Error(msg), "fallback"), msg); // pesan tidak diubah
    assert.doesNotMatch(msg, /—/); // tanpa em dash
  }
});

// ---- rantai penyedia (runChain) ----

const KEYS = { openrouter: "or-secret", gemini: "g-secret", anthropic: "a-secret" }; // kunci palsu per penyedia
const CHAIN = resolveChain(["gemini:model-a", "anthropic:model-b", "vendor/model-c:free"], KEYS); // rantai: Gemini, Anthropic, lalu model gratis
const okBody = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 }); // pembuat balasan sukses berbentuk OpenAI
const messages = [{ role: "system", content: "RAHASIA-PROMPT" }, { role: "user", content: "DATA-PENGGUNA" }]; // pesan contoh yang berisi kata rahasia untuk uji kebocoran log

// Harness: fetch palsu yang menjawab berurutan sambil merekam panggilan, galat, dan log.
function harness(replies: Array<() => Response | Promise<Response>>) {
  const calls: Array<{ url: string; body: any }> = []; // panggilan yang masuk
  const errors: string[] = []; // baris log galat
  const logs: string[] = []; // baris log biasa
  let i = 0;
  const fetchFn = (async (url: string, init: RequestInit) => { // fetch palsu
    calls.push({ url, body: JSON.parse(String(init.body)) }); // rekam URL dan badan
    return replies[i++](); // balasan berikutnya dari daftar
  }) as unknown as typeof fetch;
  const logger = { error: (l: string) => errors.push(l), log: (l: string) => logs.push(l) }; // logger palsu
  return { calls, errors, logs, fetchFn, logger };
}

// Pembantu: jalankan runChain dengan opsi baku, dan opsi tambahan boleh menimpa.
const run = (h: ReturnType<typeof harness>, extra: Record<string, unknown> = {}) =>
  runChain(CHAIN, {
    tag: "[t]", messages, temperature: 0.4, maxTokens: 900, timeoutMs: 1000, // opsi baku
    accept: (t: string) => (t.includes("OK") ? t : null), // penerima jawaban: harus memuat OK
    fetchFn: h.fetchFn, logger: h.logger, ...extra,
  });

// Model pertama HTTP 429, model kedua menjawab. Kegagalan tercatat dengan kode dan nama model.
test("runChain: model pertama gagal HTTP, model kedua menjawab, dan kegagalan tercatat dengan kode dan nama model", async () => {
  const h = harness([() => new Response("quota", { status: 429 }), () => okBody("OK jawaban")]); // balasan: 429 lalu sukses
  const r = await run(h); // jalankan rantai
  assert.equal(r.ok, true); // rantai berhasil
  if (r.ok) {
    assert.equal(r.value, "OK jawaban"); // nilai jawaban
    assert.equal(r.model, "anthropic:model-b"); // model yang menjawab
    assert.deepEqual(r.attempts.map((a) => a.outcome), ["http_429", "accepted"]); // urutan hasil percobaan
  }
  assert.equal(h.calls.length, 2); // dua panggilan saja
  assert.match(h.calls[0].url, /generativelanguage\.googleapis\.com/); // panggilan pertama ke Gemini
  assert.match(h.calls[1].url, /api\.anthropic\.com/); // panggilan kedua ke Anthropic
  assert.equal(h.errors.length, 1); // satu baris galat
  assert.match(h.errors[0], /^\[t\] provider_failed reason=http_429 model=gemini:model-a \d+ms$/); // regex: format baris galat
  assert.match(h.logs[0], /^\[t\] model accepted anthropic:model-b \d+ms$/); // regex: format baris sukses
});

// Claude tidak menerima temperature dan mendapat max_tokens minimal 8000, lewat chatBody bersama.
test("runChain: Claude tidak menerima temperature dan mendapat max_tokens minimal 8000 (chatBody bersama)", async () => {
  const h = harness([() => new Response("x", { status: 500 }), () => okBody("OK")]); // model pertama gagal, model kedua sukses
  await run(h);
  assert.equal(h.calls[0].body.temperature, 0.4); // model pertama: temperature diteruskan
  assert.equal(h.calls[0].body.max_tokens, 900); // model pertama: max_tokens diteruskan
  assert.equal("temperature" in h.calls[1].body, false); // Claude: tanpa temperature
  assert.equal(h.calls[1].body.max_tokens, 8000); // Claude: max_tokens dinaikkan ke 8000
});

// Jaringan, timeout, JSON rusak, jawaban kosong, dan jawaban ditolak masing-masing punya kode alasan sendiri.
test("runChain: jaringan, timeout, JSON rusak, jawaban kosong, dan jawaban ditolak masing-masing punya kode alasan", async () => {
  const h = harness([ // lima balasan berbeda
    () => { throw new DOMException("t", "TimeoutError"); }, // batas waktu
    () => new Response("<html>", { status: 200 }), // bukan JSON
    () => okBody("<think>mikir</think>"), // kosong setelah rantai pikir dibuang
    () => { throw new TypeError("fetch failed"); }, // jaringan putus
    () => okBody("tidak layak"), // jawaban ditolak oleh penerima
  ]);
  const five = resolveChain(["gemini:a", "gemini:b", "gemini:c", "gemini:d", "gemini:e"], KEYS); // rantai lima model Gemini
  const r = await runChain(five, {
    tag: "[t]", messages, temperature: 0.4, maxTokens: 900, timeoutMs: 1000,
    accept: (t: string) => (t.includes("OK") ? t : null), fetchFn: h.fetchFn, logger: h.logger,
  });
  assert.equal(r.ok, false); // rantai gagal
  assert.deepEqual(r.attempts.map((a) => a.outcome), ["timeout", "bad_json", "empty", "network", "rejected"]); // urutan kode alasan
  assert.equal(h.errors.length, 5); // lima baris galat
  assert.match(h.errors[0], /reason=timeout model=gemini:a/); // regex: model pertama timeout
  assert.match(h.errors[4], /reason=rejected model=gemini:e/); // regex: model terakhir ditolak
});

// Rantai pikir (tag think) dibersihkan sebelum jawaban diperiksa.
test("runChain: balasan berisi rantai pikir dibersihkan sebelum diperiksa", async () => {
  const h = harness([() => okBody("<think>{bukan json}</think>OK {\"a\":1}")]); // balasan berisi tag think
  const r = await run(h);
  assert.equal(r.ok, true); // berhasil
  if (r.ok) assert.equal(r.value, "OK {\"a\":1}"); // nilai bersih tanpa tag think
});

// Log tidak boleh memuat isi prompt, isi jawaban, atau kunci.
test("runChain: log tidak memuat isi prompt, isi jawaban, atau kunci", async () => {
  const h = harness([() => new Response("DATA-PENGGUNA or-secret g-secret", { status: 401 }), () => okBody("OK JAWABAN-RAHASIA"), () => okBody("OK")]); // balasan sengaja memuat data pengguna dan kunci
  await run(h); // jalankan rantai
  const all = [...h.errors, ...h.logs].join("\n"); // gabungkan semua baris log
  assert.doesNotMatch(all, /RAHASIA|DATA-PENGGUNA|secret/); // regex: tidak ada rahasia di log
});

// Bila semua penyedia gagal, hasilnya ok=false dengan satu baris galat per model.
test("runChain: semua penyedia gagal mengembalikan ok=false dengan satu baris galat per model", async () => {
  const h = harness([() => new Response("", { status: 503 }), () => new Response("", { status: 402 }), () => new Response("", { status: 404 })]); // tiga balasan gagal berbeda
  const r = await run(h);
  assert.equal(r.ok, false); // gagal
  assert.deepEqual(r.attempts.map((a) => a.outcome), ["http_503", "http_402", "http_404"]); // urutan kode HTTP
  assert.deepEqual(h.errors.map((l) => /reason=(\S+) model=(\S+)/.exec(l)!.slice(1)), [ // satu baris galat per model, berisi kode dan nama model
    ["http_503", "gemini:model-a"], ["http_402", "anthropic:model-b"], ["http_404", "vendor/model-c:free"],
  ]);
  assert.equal(h.logs.length, 0); // tidak ada log sukses
});

// Numes memakai kolam kunci: kunci 1 kena 429, kunci 2 menjawab model yang sama, dan model berikutnya tidak disentuh.
test("runChain: Numes memakai kolam kunci: kunci 1 kena 429, kunci 2 menjawab model yang sama; model berikutnya tidak disentuh", async () => {
  const K1 = "nk-one-not-real"; // kunci palsu 1
  const K2 = "nk-two-not-real"; // kunci palsu 2
  const chain = resolveChain(["numes:z-ai/glm-5.3-flash:free", "gemini:model-a"], { gemini: "g-secret", numes: [K1, K2] }); // rantai: model Numes lalu Gemini
  const auths: string[] = []; // header Authorization yang terlihat per panggilan
  const errors: string[] = []; // baris galat
  const logs: string[] = []; // baris log
  const fetchFn = (async (url: string, init: RequestInit) => { // fetch palsu
    auths.push(`${new URL(url).hostname} ${(init.headers as Record<string, string>).Authorization}`); // rekam host dan header
    return auths.length === 1 ? new Response("{}", { status: 429 }) : okBody("OK jawaban"); // panggilan pertama 429, berikutnya sukses
  }) as unknown as typeof fetch;
  const r = await runChain(chain, {
    tag: "[t]", messages, temperature: 0.4, maxTokens: 900, timeoutMs: 1000,
    accept: (t: string) => (t.includes("OK") ? t : null), fetchFn, logger: { error: (l) => errors.push(l), log: (l) => logs.push(l) },
  });
  assert.equal(r.ok, true); // rantai berhasil
  if (r.ok) assert.equal(r.model, "numes:z-ai/glm-5.3-flash:free"); // model Numes yang menjawab
  assert.deepEqual(auths, [`api.numes.ai Bearer ${K1}`, `api.numes.ai Bearer ${K2}`]); // kunci 1 dicoba, lalu kunci 2 pada model yang sama
  // log pindah kunci hanya memuat nomor kunci
  const all = [...errors, ...logs].join("\n"); // gabungkan semua log
  assert.match(all, /key 1\/2 -> HTTP 429/); // regex: log pindah kunci hanya memuat nomor kunci
  assert.ok(!all.includes(K1) && !all.includes(K2)); // nilai kunci tidak bocor ke log
});

// Numes lambat di kunci 1: kunci 2 dan model Numes berikutnya dilewati, lalu Gemini dipanggil dengan batas waktu penuh.
test("runChain: Numes lambat (batas waktu) di kunci 1 = kunci 2 tidak dicoba, model Numes berikutnya dilewati, Gemini tetap dipanggil dan menang", async () => {
  resetNumesPools(); // kosongkan pendinginan dari tes lain
  const realNow = Date.now; // simpan Date.now asli
  let skew = 0; // pergeseran waktu palsu
  Date.now = () => realNow() + skew; // jam palsu: waktu asli ditambah pergeseran
  const spy = AbortSignal.timeout; // simpan AbortSignal.timeout asli
  const timeouts: number[] = []; // catatan batas waktu yang diminta
  AbortSignal.timeout = ((ms: number) => (timeouts.push(ms), spy.call(AbortSignal, ms))) as typeof AbortSignal.timeout; // bungkus timeout agar nilainya terekam
  try {
    const K1 = "nk-one-not-real"; // kunci palsu 1
    const K2 = "nk-two-not-real"; // kunci palsu 2
    const chain = resolveChain(
      ["numes:z-ai/glm-5.3-flash:free", "numes:deepseek/deepseek-v4.1-flash:free", "gemini:model-a"],
      { gemini: "g-secret", numes: [K1, K2] },
    );
    const seen: string[] = []; // host dan header yang terlihat
    const errors: string[] = []; // baris galat
    const fetchFn = (async (url: string, init: RequestInit) => { // fetch palsu
      const host = new URL(url).hostname;
      seen.push(`${host} ${(init.headers as Record<string, string>).Authorization}`); // rekam host dan header
      if (host === "api.numes.ai") { // khusus panggilan ke Numes
        skew += timeouts.at(-1)!; // menggantung sampai batas waktunya
        throw new DOMException("The operation timed out.", "TimeoutError"); // lempar galat batas waktu
      }
      return okBody("OK dari gemini"); // Gemini menjawab
    }) as unknown as typeof fetch;
    const r = await runChain(chain, {
      tag: "[t]", messages, temperature: 0.4, maxTokens: 900, timeoutMs: 30_000, budgetMs: 34_000,
      accept: (t: string) => (t.includes("OK") ? t : null), fetchFn, logger: { error: (l) => errors.push(l), log: () => {} },
    });
    assert.equal(r.ok, true); // rantai berhasil lewat Gemini
    if (r.ok) assert.equal(r.model, "gemini:model-a"); // model yang menjawab
    // Numes dicoba sekali (kunci 1, 12 detik), kunci 2 dan model Numes kedua tidak disentuh, Gemini mendapat batas penuh
    assert.deepEqual(seen, [`api.numes.ai Bearer ${K1}`, "generativelanguage.googleapis.com Bearer g-secret"]); // hanya kunci 1 Numes, lalu Gemini
    assert.equal(timeouts[0], 12_000); // batas Numes 12 detik
    assert.equal(timeouts.at(-1), 30_000); // batas Gemini penuh 30 detik
    assert.ok(skew <= 13_600); // waktu terbuang tidak melebihi 13,6 detik
    assert.deepEqual(r.attempts.map((a) => a.outcome), ["timeout", "http_503", "accepted"]); // urutan hasil percobaan
    const all = errors.join("\n"); // gabungkan baris galat
    assert.match(all, /key 1\/2 -> timeout, giving up on this model/); // regex: berhenti pindah kunci setelah timeout
    assert.match(all, /Numes time budget used up, skipping/); // regex: model Numes berikutnya dilewati
    assert.ok(!all.includes(K1) && !all.includes(K2) && !all.includes("g-secret")); // regex: tidak ada kunci di log
  } finally {
    AbortSignal.timeout = spy; // pulihkan timeout asli
    Date.now = realNow; // pulihkan jam asli
  }
});

// Model Numes yang baru timeout dilewati di permintaan berikutnya, dan dicoba lagi setelah pendinginan 5 menit.
test("runChain: model Numes yang baru kena batas waktu dilewati di permintaan berikutnya, Gemini langsung dipanggil", async () => {
  const realNow = Date.now; // simpan jam asli
  let skew = 0; // pergeseran waktu palsu
  Date.now = () => realNow() + skew; // jam palsu
  try {
    resetNumesPools(); // kosongkan pendinginan
    const chain = resolveChain(["numes:z-ai/glm-5.3-flash:free", "gemini:model-a"], { gemini: "g-secret", numes: ["nk-one-not-real"] }); // rantai: Numes lalu Gemini
    const hosts: string[] = []; // host yang dipanggil
    const fetchFn = (async (url: string) => { // fetch palsu
      const host = new URL(url).hostname;
      hosts.push(host); // catat host
      if (host === "api.numes.ai") throw new DOMException("The operation timed out.", "TimeoutError"); // Numes selalu timeout
      return okBody("OK"); // Gemini sukses
    }) as unknown as typeof fetch;
    const go = () => // pembantu: satu permintaan
      runChain(chain, { tag: "[t]", messages, temperature: 0.4, maxTokens: 900, timeoutMs: 30_000, accept: (t: string) => t, fetchFn, logger: { error: () => {}, log: () => {} } });
    assert.equal((await go()).ok, true); // permintaan pertama sukses
    assert.deepEqual(hosts, ["api.numes.ai", "generativelanguage.googleapis.com"]); // Numes dicoba, lalu Gemini
    hosts.length = 0; // kosongkan catatan
    assert.equal((await go()).ok, true); // permintaan kedua sukses
    assert.deepEqual(hosts, ["generativelanguage.googleapis.com"], "Numes dilewati tanpa panggilan selama pendinginan 5 menit");
    skew += 5 * 60_000 + 1; // majukan jam lebih dari 5 menit
    hosts.length = 0;
    await go();
    assert.deepEqual(hosts, ["api.numes.ai", "generativelanguage.googleapis.com"], "dicoba lagi sesudah pendinginan"); // pendinginan habis: Numes dicoba lagi
  } finally {
    Date.now = realNow; // pulihkan jam asli
  }
});

// Rantai kosong atau anggaran waktu total habis berhenti tanpa memanggil model berikutnya.
test("runChain: rantai kosong atau batas total waktu habis berhenti tanpa memanggil model berikutnya", async () => {
  const empty = harness([]); // harness tanpa balasan
  const r0 = await runChain([], { tag: "[t]", messages, temperature: 0, maxTokens: 10, timeoutMs: 10, accept: () => "x", fetchFn: empty.fetchFn, logger: empty.logger }); // rantai kosong
  assert.equal(r0.ok, false); // gagal
  assert.equal(empty.calls.length, 0); // tidak ada panggilan

  let t = 0; // jam palsu bertambah 40 per pembacaan
  const h = harness([() => new Response("", { status: 500 }), () => okBody("OK")]); // model pertama 500, kedua sukses
  const r = await run(h, { budgetMs: 50, now: () => (t += 40) }); // anggaran 50 ms
  assert.equal(r.ok, false); // gagal
  assert.equal(h.calls.length, 1); // hanya satu panggilan
  assert.match(h.errors.at(-1)!, /chain_budget_exhausted/); // regex: alasan anggaran rantai habis
});

// Tanpa kunci penyedia apa pun, rantai kosong dan fungsi membalas 503.
test("rantai bawaan: tanpa satu pun kunci penyedia, rantai kosong (fungsi membalas 503)", () => {
  assert.equal(resolveChain(["gemini:a", "anthropic:b", "x/y:free"], {}).length, 0); // tanpa kunci: kosong
  assert.equal(resolveChain(["gemini:a", "anthropic:b", "x/y:free"], { gemini: "k" }).length, 1); // satu kunci Gemini: satu model
});

// ---- perapian jawaban model ----

// normalizeQuestions: id unik, pilihan ganda tanpa opsi cukup menjadi isian, soal kosong dibuang, paling banyak 6.
test("normalizeQuestions: id unik, mcq tanpa opsi cukup jadi isian, soal kosong dibuang, paling banyak 6", () => {
  const raw = [ // data mentah campuran
    { id: "q1", type: "mcq", question: " Apa itu ESG? ", options: ["A", "B", " ", "C"] }, // pilihan ganda dengan spasi dan opsi kosong
    { id: "q1", type: "text", question: "Ceritakan pengalamanmu." }, // id kembar
    { type: "mcq", question: "Satu opsi saja", options: ["A"] }, // pilihan ganda hanya satu opsi
    { id: "q4", type: "text", question: "   " }, // soal kosong
    "bukan objek", // bukan objek
    null, // null
    ...Array.from({ length: 10 }, (_, i) => ({ type: "text", question: `Soal tambahan ${i}` })), // sepuluh soal tambahan
  ];
  const qs = normalizeQuestions(raw); // hasil perapian
  assert.equal(qs.length, MAX_QUESTIONS); // batas enam soal
  assert.deepEqual(qs[0], { id: "q1", type: "mcq", question: "Apa itu ESG?", options: ["A", "B", "C"] }); // id dipertahankan, spasi dibuang, opsi kosong dibuang
  assert.deepEqual(qs[1], { id: "q2", type: "text", question: "Ceritakan pengalamanmu." }); // id kembar diganti
  assert.deepEqual(qs[2], { id: "q3", type: "text", question: "Satu opsi saja" }); // satu opsi menjadi isian
  assert.equal(new Set(qs.map((q) => q.id)).size, qs.length); // semua id unik
  assert.deepEqual(normalizeQuestions("x"), []); // bukan array: kosong
  assert.deepEqual(normalizeQuestions(undefined), []); // undefined: kosong
});

// parseQuestionsReply: JSON dalam pagar kode terbaca, dan jawaban tanpa soal ditolak dengan null.
test("parseQuestionsReply: JSON dalam pagar kode terbaca, jawaban tanpa soal ditolak (null)", () => {
  const ok = parseQuestionsReply('```json\n{"questions":[{"id":"q1","type":"text","question":"Halo?"}]}\n```'); // JSON dalam pagar kode
  assert.equal(ok?.length, 1); // satu soal terbaca
  assert.equal(parseQuestionsReply("maaf, tidak bisa"), null); // bukan JSON: null
  assert.equal(parseQuestionsReply('{"questions":[]}'), null); // daftar soal kosong: null
  assert.equal(parseQuestionsReply('{"questions":[{"question":""}]}'), null); // soal kosong: null
});

// parseScoreReply: skor dijepit 0 sampai 100, status dari ambang 70, dan balasan tanpa skor ditolak (bukan skor 0).
test("parseScoreReply: skor dijepit 0..100, status dari ambang 70, tanpa skor ditolak (bukan skor 0)", () => {
  const hi = parseScoreReply('{"readinessScore": 84.4, "feedback": {"strengths": ["Kuat"], "gaps": [], "developmentPath": ["Belajar"]}}'); // skor 84,4 dengan umpan balik
  assert.equal(hi?.score, 84); // dibulatkan menjadi 84
  assert.equal(hi?.status, "ready"); // di atas ambang: ready
  assert.deepEqual(hi?.feedback.strengths, ["Kuat"]); // kekuatan terbaca
  assert.equal(parseScoreReply('{"readinessScore": 150}')?.score, 100); // 150 dijepit ke 100
  assert.equal(parseScoreReply('{"readinessScore": "69"}')?.status, "needs_development"); // skor teks 69: di bawah ambang
  assert.equal(parseScoreReply('{"readinessScore": 0}')?.score, 0); // skor 0 sah
  assert.equal(parseScoreReply('{"verdict":"ready"}'), null); // tanpa skor: null
  assert.equal(parseScoreReply('{"readinessScore": "bagus"}'), null); // skor bukan angka: null
  assert.equal(parseScoreReply("bukan json"), null); // bukan JSON: null
  assert.equal(statusForScore(READY_THRESHOLD), "ready"); // tepat di ambang: ready
  assert.equal(statusForScore(READY_THRESHOLD - 1), "needs_development"); // satu di bawah ambang: needs_development
});

// normalizeFeedback: selalu tiga daftar teks, objek dibaca teksnya, sisanya dibuang.
test("normalizeFeedback: selalu tiga daftar teks, objek dibaca teksnya, sisanya dibuang", () => {
  assert.deepEqual(normalizeFeedback(undefined), { strengths: [], gaps: [], developmentPath: [] }); // undefined: tiga daftar kosong
  assert.deepEqual(
    normalizeFeedback({ strengths: ["A", " ", { text: "B" }, { skill: "C" }, 7, null], gaps: "bukan daftar", developmentPath: [{ message: "D" }] }),
    { strengths: ["A", "B", "C"], gaps: [], developmentPath: ["D"] },
  );
});

// Tes unit dan pembacaan source untuk penyedia AI dan anggaran Edge Function pada supabase/functions/_shared/providers.ts.
// Jalankan dengan npm test. node:test menjalankan kasus; assert membandingkan hasil dan menghentikan kasus bila berbeda.
// Perbandingan Laravel, Applify tidak memakai PHP: mirip PHPUnit/Pest dengan layanan jaringan tiruan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  chatBody,
  DEFAULT_FREE_MODELS,
  DEFAULT_PRO_MODELS,
  DEFAULT_AI_CALL_TIMEOUT_MS,
  DEFAULT_AI_TOTAL_BUDGET_MS,
  MIN_AI_CALL_MS,
  nextCallTimeoutMs,
  budgetForCandidate,
  numesKeysFromEnv,
  positiveMs,
  parseModelList,
  anthropicLast,
  platformChain,
  proPlatformChain,
  anthropicFirst,
  PRO_CLAUDE_MODELS,
  postChat,
  resolveChain,
  resolveModel,
} from "../supabase/functions/_shared/providers.ts";
import { DEFAULT_NUMES_CALL_TIMEOUT_MS, NUMES_COOLDOWN_RATE_MS, NUMES_MODEL_COOLDOWN_MS, NumesBudget, resetNumesPools } from "../supabase/functions/_shared/numes-keys.ts";

// ---- penyedia model Edge Function: Gemini, Anthropic, dan OpenRouter dalam satu rantai ----------------

const ALL = { openrouter: "or-key", gemini: "g-key", anthropic: "a-key", numes: "n-key" };

// Menjamin: awalan model memilih penyedia dan alamat permintaan yang sesuai.
// Kenapa penting: permintaan atau kredensial tidak boleh dikirim ke penyedia yang keliru.
// Input: model Gemini, Anthropic, dan model tanpa awalan khusus dengan kunci contoh.
// Harapan: masing-masing menghasilkan nama, penyedia, alamat, dan header yang sesuai.
test("penyedia: awalan gemini: dan anthropic: diarahkan ke endpoint masing-masing, sisanya ke OpenRouter", () => {
  const g = resolveModel("gemini:gemini-3.5-flash-lite", ALL)!;
  assert.equal(g.provider, "gemini"); // Awalan memilih Gemini.
  assert.equal(g.model, "gemini-3.5-flash-lite"); // Awalan dihapus dari nama model.
  assert.match(g.url, /generativelanguage\.googleapis\.com\/v1beta\/openai\/chat\/completions$/); // Endpoint sesuai penyedia.
  assert.equal(g.headers.Authorization, "Bearer g-key"); // Kunci contoh Gemini ditempatkan pada header.

  const a = resolveModel("anthropic:claude-haiku-5-5", ALL)!;
  assert.equal(a.provider, "anthropic"); // Awalan memilih Anthropic.
  assert.equal(a.model, "claude-haiku-5-5"); // Nama model dikirim tanpa awalan.
  assert.match(a.url, /api\.anthropic\.com\/v1\/chat\/completions$/); // Alamat mengarah ke Anthropic.

  const o = resolveModel("deepseek/deepseek-v4-pro", ALL)!;
  assert.equal(o.provider, "openrouter"); // Model tanpa awalan khusus memakai OpenRouter.
  assert.equal(o.model, "deepseek/deepseek-v4-pro"); // Nama model tetap utuh.
  assert.equal(o.headers["X-Title"], "Applify"); // Identitas aplikasi disertakan.
});

// Menjamin: awalan Numes memilih penyedia dan mempertahankan nama model serta opsi permintaan.
// Kenapa penting: pemotongan nama atau penggunaan header yang salah dapat menggagalkan panggilan AI.
// Input: model Numes dengan garis miring dan titik dua, serta pesan dan opsi contoh.
// Harapan: alamat, header, kolam kunci, nama, dan badan permintaan sesuai.
test("penyedia: awalan numes: diarahkan ke Numes, nama model utuh (memuat / dan :) dan badan permintaan seperti OpenAI", () => {
  const n = resolveModel("numes:z-ai/glm-5.3-flash:free", ALL)!;
  assert.equal(n.provider, "numes"); // Awalan memilih Numes.
  assert.equal(n.entry, "numes:z-ai/glm-5.3-flash:free"); // Entri lengkap tetap tersedia untuk pelacakan.
  assert.equal(n.model, "z-ai/glm-5.3-flash:free"); // Hanya awalan penyedia yang dibuang.
  assert.equal(n.url, "https://api.numes.ai/api/v1/chat/completions"); // Permintaan diarahkan ke Numes.
  assert.equal(n.headers.Authorization, undefined, "kunci Numes dipasang per percobaan oleh kolam kunci (postChat)"); // Kunci belum dipasang pada konfigurasi bersama.
  assert.equal(n.pool?.size, 1); // Kunci contoh masuk ke kolam.
  assert.equal(n.headers["Content-Type"], "application/json"); // Badan permintaan ditandai JSON.
  assert.equal(n.headers["X-Title"], undefined, "header khusus OpenRouter tidak ikut"); // Header penyedia lain tidak terbawa.

  const d = resolveModel("numes:deepseek/deepseek-v4.1-flash:free", ALL)!;
  assert.equal(d.provider, "numes"); // Model kedua juga memakai Numes.
  assert.equal(d.model, "deepseek/deepseek-v4.1-flash:free"); // Nama dengan pemisah tetap utuh.

  // hanya awalan pertama yang menjadi penyedia; nama tanpa awalan tetap ke OpenRouter
  assert.equal(resolveModel("numes:numes:x/y:free", ALL)!.model, "numes:x/y:free"); // Awalan kedua dianggap bagian nama model.
  assert.equal(resolveModel("z-ai/glm-5.3-flash:free", ALL)!.provider, "openrouter"); // Tanpa awalan khusus memakai jalur bawaan.

  // badan: temperature dipertahankan (tidak seperti Claude)
  const body = chatBody(n, [{ role: "user", content: "hai" }], { temperature: 0.6, maxTokens: 1600 });
  assert.deepEqual(body, { model: "z-ai/glm-5.3-flash:free", messages: [{ role: "user", content: "hai" }], temperature: 0.6, max_tokens: 1600 }); // Pesan dan pilihan generasi diteruskan lengkap.
});

// Menjamin: kandidat Numes hanya masuk rantai jika kunci tersedia.
// Kenapa penting: kandidat tanpa kredensial tidak boleh menghambat penyedia berikutnya.
// Input: rantai Numes dan Gemini dengan kunci Numes tidak ada, kosong, lalu tersedia.
// Harapan: Numes dilewati tanpa kunci dan dipertahankan bila ada.
test("penyedia: entri Numes dilewati tanpa NUMES_API_KEY dan dipakai bila kuncinya ada", () => {
  const chain = ["numes:z-ai/glm-5.3-flash:free", "gemini:gemini-3.5-flash-lite"];
  assert.deepEqual(resolveChain(chain, { gemini: "g-key" }).map((c) => c.entry), ["gemini:gemini-3.5-flash-lite"]); // Gemini tetap tersedia saat kunci Numes tidak ada.
  assert.deepEqual(resolveChain(chain, { gemini: "g-key", numes: "" }).map((c) => c.provider), ["gemini"]); // Kunci kosong dianggap tidak tersedia.
  assert.deepEqual(resolveChain(chain, { gemini: "g-key", numes: "n-key" }).map((c) => c.provider), ["numes", "gemini"]); // Kedua penyedia dipertahankan sesuai urutan.
  assert.equal(resolveModel("numes:z-ai/glm-5.3-flash:free", { openrouter: "or-key" }), null); // Kunci penyedia lain tidak dipakai untuk Numes.
});

// Menjamin: kandidat tanpa kunci dilewati tanpa mengubah urutan kandidat lain.
// Kenapa penting: fallback tetap dapat mencoba penyedia yang siap digunakan.
// Input: daftar model bawaan dengan hanya kunci Gemini dan OpenRouter.
// Harapan: kandidat berkunci tersedia sesuai urutan, dan rantai tanpa kunci kosong.
test("penyedia: entri tanpa kunci dilewati dan urutan rantai dipertahankan", () => {
  // Tanpa ANTHROPIC_API_KEY dan NUMES_API_KEY, entri Claude dan Numes di awal rantai Free dilewati.
  const chain = resolveChain(parseModelList(undefined, DEFAULT_FREE_MODELS), { openrouter: "or-key", gemini: "g-key" });
  assert.deepEqual(chain.map((c) => c.provider), ["gemini", "openrouter", "openrouter"]); // Penyedia yang siap tetap sesuai urutan bawaan.
  assert.equal(resolveChain(["anthropic:claude-haiku-5-5"], {}).length, 0); // Kandidat tunggal tanpa kunci tidak dipakai.
});

// Menjamin: rantai gratis memakai urutan model bawaan dan tetap dapat berjalan tanpa sebagian kunci.
// Kenapa penting: perubahan urutan memengaruhi model yang dicoba lebih dulu dan fallback.
// Input: daftar bawaan, semua kunci contoh, sebagian kunci, dan teks daftar model.
// Harapan: daftar dan urutan penyedia sesuai, serta daftar teks dibersihkan dari bagian kosong.
test("penyedia: rantai bawaan Free diawali Numes (GLM, DeepSeek), lalu Gemini, OpenRouter gratis, dan Claude Haiku paling akhir", () => {
  const free = parseModelList("", DEFAULT_FREE_MODELS);
  assert.deepEqual(free, [ // Setiap model bawaan tersedia pada urutan yang ditetapkan.
    "numes:z-ai/glm-5.3-flash:free",
    "numes:deepseek/deepseek-v4.1-flash:free",
    "gemini:gemini-3.5-flash-lite",
    "google/gemma-4-31b-it:free",
    "openrouter/free",
    "anthropic:claude-haiku-5-5",
  ]);
  const withAll = resolveChain(free, ALL);
  assert.deepEqual(withAll.map((c) => c.provider), ["numes", "numes", "gemini", "openrouter", "openrouter", "anthropic"]); // Semua kunci mempertahankan seluruh rantai.
  // tanpa kunci Numes dan Claude, rantai mulai dari Gemini
  const noNumes = resolveChain(free, { openrouter: "or-key", gemini: "g-key" });
  assert.deepEqual(noNumes.map((c) => c.provider), ["gemini", "openrouter", "openrouter"]); // Kandidat tanpa kunci dilewati.
  assert.deepEqual(parseModelList(" a , b ,, ", "x"), ["a", "b"]); // Spasi dan entri kosong dibuang.
});

// Menjamin: rantai Pro mencoba Claude Sonnet, lalu Haiku, baru model cadangan.
// Kenapa penting: pelanggan Pro dijanjikan model yang lebih kuat lebih dulu.
// Input: daftar model Pro bawaan tanpa isian secret, lalu semua kunci contoh.
// Harapan: urutan entri dan urutan penyedia sama persis dengan daftar yang ditetapkan.
test("penyedia: rantai bawaan Pro diawali Claude Sonnet lalu Haiku, lalu Numes, Gemini 4, dan OpenRouter gratis (2 Des 2026)", () => {
  // undefined berarti secret kosong, jadi daftar bawaan yang dipakai.
  const pro = parseModelList(undefined, DEFAULT_PRO_MODELS);
  // deepEqual membandingkan isi dan urutan larik sekaligus.
  assert.deepEqual(pro, [
    // Dua entri Claude berada paling depan.
    "anthropic:claude-sonnet-5-5",
    "anthropic:claude-haiku-5-5",
    // Lalu dua model Numes.
    "numes:z-ai/glm-5.3-flash:free",
    "numes:deepseek/deepseek-v4.1-flash:free",
    // Lalu dua model Gemini.
    "gemini:gemini-4-hydrogen",
    "gemini:gemini-4-argon",
    // Terakhir dua model gratis OpenRouter.
    "google/gemma-4-31b-it:free",
    "openrouter/free",
  ]);
  // Model Pro lama tidak boleh muncul lagi; some mengecek apakah ada entri yang cocok.
  assert.ok(!pro.some((e) => /deepseek-v4-pro/.test(e)));
  // map mengambil nama penyedia tiap kandidat supaya urutannya bisa dibandingkan.
  assert.deepEqual(resolveChain(pro, ALL).map((c) => c.provider), ["anthropic", "anthropic", "numes", "numes", "gemini", "gemini", "openrouter", "openrouter"]);
});

// Menjamin: pada rantai Free, Claude (berbayar) selalu dicoba paling akhir.
// Kenapa penting: kalau Claude di depan, pengguna gratis membebani biaya padahal model gratis masih bisa.
// Input: daftar Free bawaan dan daftar campuran yang sengaja menaruh Claude di depan.
// Harapan: platformChain memindahkan Claude ke ujung, resolveChain tidak mengubah urutan.
test("penyedia: Anthropic hanya di ujung rantai bawaan Free, dan platformChain memindahkannya ke ujung walau env menaruhnya di depan", () => {
  // Loop atas satu daftar: teks kosong diubah menjadi daftar model bawaan.
  for (const list of [DEFAULT_FREE_MODELS].map((l) => parseModelList(undefined, l))) {
    // findIndex mencari posisi entri Claude pertama.
    const first = list.findIndex((e) => e.startsWith("anthropic:"));
    // Posisi di atas 0 berarti ada model lain sebelum Claude.
    assert.ok(first > 0);
    // every memastikan setelah Claude pertama hanya ada Claude.
    assert.ok(list.slice(first).every((e) => e.startsWith("anthropic:")));
  }
  // anthropicLast memindahkan semua entri Claude ke belakang tanpa mengacak urutan lain.
  assert.deepEqual(anthropicLast(["anthropic:a", "numes:x/y", "gemini:g", "anthropic:b", "z/w:free"]), ["numes:x/y", "gemini:g", "z/w:free", "anthropic:a", "anthropic:b"]);
  // Kunci contoh untuk keempat penyedia; Numes berupa larik karena bisa punya banyak kunci.
  const keys = { openrouter: "or", gemini: "g", anthropic: "a", numes: ["n"] };
  // platformChain = urutkan Claude ke belakang lalu buang entri tanpa kunci.
  const chain = platformChain(["anthropic:claude-haiku-5-5", "gemini:g1", "numes:x/y:free", "vendor/m:free"], keys);
  // Claude yang ditulis pertama sekarang berada di ujung.
  assert.deepEqual(chain.map((c) => c.entry), ["gemini:g1", "numes:x/y:free", "vendor/m:free", "anthropic:claude-haiku-5-5"]);
  // resolveChain sendiri tetap mempertahankan urutan
  // resolveChain hanya mencocokkan kunci; urutan tulis tetap dipakai.
  assert.deepEqual(resolveChain(["anthropic:claude-haiku-5-5", "gemini:g1"], keys).map((c) => c.provider), ["anthropic", "gemini"]);
  // tanpa kunci Numes entri Numes dilewati
  // Tanpa kunci Numes, hanya Gemini yang tersisa.
  assert.deepEqual(platformChain(["numes:x/y:free", "gemini:g1"], { gemini: "g" }).map((c) => c.provider), ["gemini"]);
});

// Menjamin: semua variasi nama secret kunci Numes terbaca tanpa duplikat.
// Kenapa penting: kunci cadangan dipakai saat kunci utama kena batas pemakaian.
// Input: objek secret tiruan sebagai pengganti variabel lingkungan Deno.
// Harapan: daftar kunci bersih (spasi dipangkas, ganda dibuang), atau kosong bila tidak ada.
test("numesKeysFromEnv membaca NUMES_API_KEY, _2 sampai _5, dan NUMES_API_KEYS dari secret", () => {
  // Record = objek kunci-nilai teks; isinya palsu, ada spasi dan kunci ganda dengan sengaja.
  const secrets: Record<string, string> = { NUMES_API_KEY: "k1", NUMES_API_KEY_2: " k2 ", NUMES_API_KEY_4: "k4", NUMES_API_KEYS: "k2,k3,k5,k6" };
  // Fungsi pembaca disuntikkan (dependency injection), jadi tes tidak menyentuh lingkungan asli.
  assert.deepEqual(numesKeysFromEnv((name) => secrets[name]), ["k1", "k2", "k4", "k3", "k5"]);
  // Secret yang tidak ada (undefined) menghasilkan larik kosong.
  assert.deepEqual(numesKeysFromEnv(() => undefined), []);
  // null diperlakukan sama.
  assert.deepEqual(numesKeysFromEnv(() => null), []);
  // Teks kosong juga tidak dianggap kunci.
  assert.deepEqual(numesKeysFromEnv(() => ""), []);
  // satu string tetap diterima sebagai kunci tunggal
  // Satu kunci teks menghasilkan kolam berukuran 1.
  assert.equal(resolveModel("numes:x/y:free", { numes: "solo" })!.pool!.size, 1);
  // Larik kunci: isian kosong dibuang sehingga ukurannya 2.
  assert.equal(resolveModel("numes:x/y:free", { numes: ["a", "b", ""] })!.pool!.size, 2);
});

// ---- postChat: satu panggilan chat dengan kolam kunci Numes ---------------------------------------------------

// Kunci palsu untuk tes; bukan rahasia asli.
const NK1 = "nk-one-not-real";
// Kunci palsu kedua.
const NK2 = "nk-two-not-real";
// Kunci palsu ketiga.
const NK3 = "nk-three-not-real";
// Satu model Numes yang dipakai semua tes di bagian ini.
const NUMES_MODEL = "numes:z-ai/glm-5.3-flash:free";
// Tipe union: satu langkah skenario bisa berupa kode status, galat, atau jawaban lengkap.
type Step = number | Error | { status: number; headers?: Record<string, string>; body?: unknown };

// Pabrik tiruan: menerima daftar kunci dan skenario, mengembalikan alat untuk memanggil serta memeriksa postChat.
function numesHarness(keys: string[], script: (auth: string, call: number) => Step) {
  // Kosongkan status kolam kunci supaya tes sebelumnya tidak memengaruhi tes ini.
  resetNumesPools();
  // Susun target panggilan Numes dari nama model dan kunci.
  const target = resolveModel(NUMES_MODEL, { numes: keys })!;
  // Catatan tiap panggilan jaringan: kunci, sinyal batas waktu, dan mode redirect.
  const calls: Array<{ auth: string; signal: AbortSignal | null | undefined; redirect?: string }> = [];
  // Catatan pesan log.
  const logs: string[] = [];
  // Nomor panggilan ke berapa.
  let n = 0;
  // fetch tiruan: tidak ada permintaan jaringan sungguhan; async mengembalikan Promise seperti fetch asli.
  const fetchFn = (async (_url: string, init: RequestInit) => {
    // Ambil header Authorization untuk tahu kunci mana yang dipakai.
    const auth = String((init.headers as Record<string, string>).Authorization);
    // push menyimpan panggilan ini ke daftar.
    calls.push({ auth, signal: init.signal, redirect: init.redirect });
    // Skenario menentukan hasil berdasarkan kunci dan nomor panggilan.
    const step = script(auth, ++n);
    // Langkah berupa Error dilempar, meniru jaringan gagal atau kehabisan waktu.
    if (step instanceof Error) throw step;
    // Angka disamakan menjadi bentuk objek, lalu dipecah (destructuring).
    const { status, headers, body } = typeof step === "number" ? { status: step, headers: undefined, body: undefined } : step;
    // Badan bawaan: sukses untuk status 2xx, selain itu badan galat.
    const payload = body ?? (status >= 200 && status < 300 ? { choices: [{ message: { content: "OK" } }] } : { error: { code: status, message: "x", metadata: { error_type: "rate_limited" } } });
    // Response adalah objek jawaban HTTP standar.
    return new Response(JSON.stringify(payload), { status, headers });
  // Cast tipe agar tiruan diterima sebagai fetch.
  }) as unknown as typeof fetch;
  // post: jalan pintas memanggil postChat dengan opsi tambahan (spread ...extra).
  const post = (extra: Record<string, unknown> = {}) =>
    // timeoutMs berupa fungsi supaya sisa waktu dihitung saat percobaan dilakukan.
    postChat(target, { body: "{}", timeoutMs: () => 20_000, fetchFn, log: (l) => logs.push(l), ...extra });
  // Kembalikan target, catatan, dan fungsi post ke tes.
  return { target, calls, logs, post };
}

// Menjamin: beberapa kunci dipakai bergiliran antarpanggilan.
// Kenapa penting: beban terbagi sehingga satu kunci tidak cepat kena batas.
// Input: tiga kunci, semua panggilan sukses, empat kali kirim.
// Harapan: urutan kunci 1, 2, 3, lalu kembali 1; objek target tidak diubah.
test("postChat: kunci pertama berhasil, header Authorization dipasang per percobaan dan kunci berputar antarpanggilan", async () => {
  // Skenario selalu menjawab 200.
  const h = numesHarness([NK1, NK2, NK3], () => 200);
  // await dalam loop membuat panggilan berurutan, bukan serentak.
  for (let i = 0; i < 4; i++) assert.equal((await h.post()).status, 200);
  // Bandingkan header yang tercatat dengan urutan yang diharapkan.
  assert.deepEqual(h.calls.map((c) => c.auth), [NK1, NK2, NK3, NK1].map((k) => `Bearer ${k}`));
  // Kunci hanya dipasang pada salinan header per percobaan.
  assert.equal(h.target.headers.Authorization, undefined);
});

// Satu loop membuat empat tes serupa untuk empat kode status (tes berparameter).
for (const [name, step] of [
  // 429 = terlalu banyak permintaan, dengan saran tunggu 20 detik.
  ["429", { status: 429, headers: { "retry-after": "20" } }],
  // 402 = kredit habis.
  ["402", 402],
  // 401 = kunci tidak sah.
  ["401", 401],
  // 403 = ditolak.
  ["403", 403],
] as Array<[string, Step]>) {
  // Menjamin: galat milik satu kunci dialihkan ke kunci berikutnya.
  // Kenapa penting: satu kunci bermasalah tidak menggagalkan surat pengguna.
  // Input: kunci 1 menjawab galat, kunci lain 200.
  // Harapan: hasil 200 dan hanya kunci 1 lalu 2 yang dipanggil.
  test(`postChat: ${name} pada kunci 1 = model yang sama dengan kunci 2`, async () => {
    // Operator ternary: kunci 1 gagal, lainnya sukses.
    const h = numesHarness([NK1, NK2, NK3], (auth) => (auth === `Bearer ${NK1}` ? step : 200));
    // Satu panggilan post, pergantian kunci terjadi di dalam postChat.
    const resp = await h.post();
    // Hasil akhir sukses.
    assert.equal(resp.status, 200);
    // Kunci 3 tidak perlu disentuh.
    assert.deepEqual(h.calls.map((c) => c.auth), [NK1, NK2].map((k) => `Bearer ${k}`));
  });
}

// Menjamin: galat server tidak diulang dengan kunci lain.
// Kenapa penting: kerusakan ada di model, jadi kunci lain hanya membuang waktu.
// Input: semua jawaban 503.
// Harapan: satu panggilan saja dengan kunci 1.
test("postChat: 503 (galat server) pada kunci 1 melepas model itu, kunci 2 tidak dicoba", async () => {
  // Tiruan selalu menjawab 503.
  const h = numesHarness([NK1, NK2, NK3], () => 503);
  // Kirim sekali.
  const resp = await h.post();
  // Status gagal diteruskan ke pemanggil.
  assert.equal(resp.status, 503);
  // Bukti tidak ada percobaan kedua.
  assert.deepEqual(h.calls.map((c) => c.auth), [`Bearer ${NK1}`]);
});

// Menjamin: model Numes yang kehabisan waktu diistirahatkan sementara (cooldown).
// Kenapa penting: model lambat tidak boleh menghabiskan waktu permintaan berikutnya.
// Input: fetch melempar TimeoutError; jam dimajukan secara tiruan.
// Harapan: galat diteruskan, panggilan berikutnya dilewati, setelah 5 menit dicoba lagi.
test("postChat: batas waktu pada kunci 1 melempar galat langsung, kunci 2 tidak dicoba, dan modelnya didinginkan 5 menit", async () => {
  // Simpan Date.now asli.
  const realNow = Date.now;
  // skew = jumlah milidetik yang "dimajukan".
  let skew = 0;
  // Ganti jam sistem agar tes tidak perlu menunggu 5 menit.
  Date.now = () => realNow() + skew;
  // try/finally menjamin jam dipulihkan walau assert gagal.
  try {
    // DOMException TimeoutError meniru galat dari AbortSignal.
    const h = numesHarness([NK1, NK2, NK3], () => new DOMException("t", "TimeoutError"));
    // assert.rejects memastikan Promise ditolak dengan galat yang tepat.
    await assert.rejects(h.post(), (e: any) => e.name === "TimeoutError");
    // Hanya kunci 1 yang dicoba.
    assert.deepEqual(h.calls.map((c) => c.auth), [`Bearer ${NK1}`], "tidak ada percobaan dengan kunci 2");
    // Log menyebut alasan berhenti.
    assert.match(h.logs.join("\n"), /key 1\/3 -> timeout, giving up on this model/);
    // Tidak ada log yang bilang pindah kunci.
    assert.doesNotMatch(h.logs.join("\n"), /trying next key/);
    // permintaan berikutnya: model yang sama dilewati tanpa panggilan jaringan, 503 buatan supaya rantai lanjut
    // Kosongkan catatan panggilan.
    h.calls.length = 0;
    // Panggil lagi saat model masih dingin.
    const skipped = await h.post();
    // Dijawab 503 buatan.
    assert.equal(skipped.status, 503);
    // Badan jawaban menjelaskan alasannya.
    assert.match(await skipped.text(), /numes_model_cooling/);
    // Tidak ada panggilan jaringan.
    assert.equal(h.calls.length, 0, "model yang baru kena batas waktu dilewati langsung");
    // at(-1) mengambil log terakhir.
    assert.match(h.logs.at(-1)!, /too slow, cooling down/);
    // sesudah 5 menit dicoba lagi
    // Majukan jam melewati masa dingin.
    skew += NUMES_MODEL_COOLDOWN_MS + 1;
    // Model dicoba lagi dan kembali kehabisan waktu.
    await assert.rejects(h.post(), (e: any) => e.name === "TimeoutError");
    // Terbukti ada satu panggilan baru.
    assert.equal(h.calls.length, 1);
  // finally selalu dijalankan.
  } finally {
    // Pulihkan jam asli.
    Date.now = realNow;
  }
});

// Menjamin: Numes punya batas waktu sendiri yang lebih pendek per percobaan.
// Kenapa penting: model gratis yang lambat tidak boleh memakan jatah penyedia cadangan.
// Input: tiga variasi opsi batas waktu.
// Harapan: 12 detik bawaan, bisa ditimpa, dan sisa anggaran yang lebih kecil menang.
test("postChat: batas waktu satu percobaan Numes 12 detik (numesTimeoutMs menimpanya), tidak terikat batas 20 detik pemanggil", async () => {
  // Fungsi bantu: catat batas waktu yang diminta ke AbortSignal.timeout.
  const sendMs = async (extra: Record<string, unknown>) => {
    // Satu kunci, selalu sukses.
    const h = numesHarness([NK1], () => 200);
    // Simpan fungsi asli.
    const spy = AbortSignal.timeout;
    // Tempat mencatat angka batas waktu.
    const asked: number[] = [];
    // Mata-mata (spy): mencatat angka lalu tetap memanggil fungsi asli.
    AbortSignal.timeout = ((ms: number) => (asked.push(ms), spy.call(AbortSignal, ms))) as typeof AbortSignal.timeout;
    try {
      // Jalankan panggilan.
      await h.post(extra);
    } finally {
      // Pulihkan fungsi asli.
      AbortSignal.timeout = spy;
    }
    // Kembalikan daftar batas waktu.
    return asked;
  };
  // Konstanta bawaan 12 detik.
  assert.equal(DEFAULT_NUMES_CALL_TIMEOUT_MS, 12_000);
  // Tanpa opsi, yang dipakai 12 detik.
  assert.deepEqual(await sendMs({}), [12_000]);
  // Opsi numesTimeoutMs menimpa nilai bawaan.
  assert.deepEqual(await sendMs({ numesTimeoutMs: 5_000 }), [5_000]);
  // Sisa anggaran 8 detik lebih kecil dari 12, jadi 8 yang dipakai.
  assert.deepEqual(await sendMs({ timeoutMs: () => 8_000 }), [8_000], "sisa anggaran total yang lebih kecil tetap menang");
});

// Menjamin: bila jatah waktu Numes habis, Numes dilewati.
// Kenapa penting: sisa waktu disimpan untuk penyedia berikutnya.
// Input: anggaran Numes yang hampir seluruhnya sudah dipakai.
// Harapan: 503 buatan tanpa panggilan jaringan.
test("postChat: jatah Numes habis = 503 buatan tanpa panggilan jaringan, penyedia berikutnya yang dipakai", async () => {
  // Objek kelas NumesBudget (OOP) dibuat dengan new; total 34 detik.
  const budget = new NumesBudget({ totalBudgetMs: 34_000 });
  // Method spend mengurangi jatah sampai sisa 1 detik.
  budget.spend(budget.limitMs - 1_000);
  // Tiruan yang sebenarnya akan sukses bila dipanggil.
  const h = numesHarness([NK1, NK2], () => 200);
  // Kirim dengan anggaran tersebut.
  const resp = await h.post({ numesBudget: budget });
  // Dijawab 503 supaya rantai lanjut.
  assert.equal(resp.status, 503);
  // Alasan: jatah Numes habis.
  assert.match(await resp.text(), /numes_budget_spent/);
  // Tidak ada fetch.
  assert.equal(h.calls.length, 0);
});

// Menjamin: seluruh rantai tetap menghasilkan surat walau semua Numes menggantung.
// Kenapa penting: ini mencerminkan alur utama fitur AI, yaitu fallback antarpenyedia dalam anggaran waktu.
// Input: rantai empat model, empat kunci Numes, jam dan fetch tiruan.
// Harapan: Gemini menang, Numes hanya memakai jatahnya, dan Gemini mendapat waktu cukup.
test("rantai gaya generate-application: Numes lambat di semua entri, Gemini tetap dipanggil dalam anggaran 34 detik dan tidak kena time_budget", async () => {
  // Simpan jam asli.
  const realNow = Date.now;
  // Waktu tiruan yang ditambahkan.
  let skew = 0;
  // Jam tiruan.
  Date.now = () => realNow() + skew;
  // try/finally memulihkan jam.
  try {
    // Mulai dari kolam kunci bersih.
    resetNumesPools();
    // Susun rantai kandidat seperti di Edge Function.
    const chain = resolveChain(
      // Urutan: dua Numes, Gemini, lalu Claude.
      ["numes:z-ai/glm-5.3-flash:free", "numes:deepseek/deepseek-v4.1-flash:free", "gemini:gemini-3.5-flash-lite", "anthropic:claude-haiku-5-5"],
      // Kunci palsu, termasuk empat kunci Numes.
      { gemini: "g-key", anthropic: "a-key", numes: [NK1, NK2, NK3, "nk-four-not-real"] },
    );
    // Catat waktu mulai permintaan.
    const started = Date.now();
    // Catatan host dan kunci yang dipanggil.
    const hosts: string[] = [];
    // Catatan batas waktu.
    const timeouts: number[] = [];
    // Simpan AbortSignal.timeout asli.
    const spy = AbortSignal.timeout;
    // Spy mencatat tiap batas waktu.
    AbortSignal.timeout = ((ms: number) => (timeouts.push(ms), spy.call(AbortSignal, ms))) as typeof AbortSignal.timeout;
    // fetch tiruan yang perilakunya bergantung pada host.
    const fetchFn = (async (url: string, init: RequestInit) => {
      // Ambil nama host dari alamat.
      const host = new URL(url).hostname;
      // Simpan host beserta header kunci.
      hosts.push(`${host} ${(init.headers as Record<string, string>).Authorization}`);
      // Cabang untuk Numes.
      if (host === "api.numes.ai") {
        skew += timeouts.at(-1)!; // Numes menggantung sampai batas waktunya
        // Lempar galat kehabisan waktu.
        throw new DOMException("t", "TimeoutError");
      }
      // Selain Numes menjawab sukses.
      return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    // Satu anggaran Numes untuk seluruh permintaan.
    const numesBudget = new NumesBudget({ totalBudgetMs: DEFAULT_AI_TOTAL_BUDGET_MS });
    // Catatan hasil tiap kandidat.
    const outcomes: string[] = [];
    // Nama model yang berhasil.
    let winner = "";
    // for...of dengan entries(): coba kandidat satu per satu, ini pola fallback.
    for (const [index, candidate] of chain.entries()) {
      // Hitung batas waktu dari sisa anggaran total.
      const callTimeout = nextCallTimeoutMs({ perCallMs: DEFAULT_AI_CALL_TIMEOUT_MS, totalBudgetMs: DEFAULT_AI_TOTAL_BUDGET_MS, elapsedMs: Date.now() - started });
      // Nol berarti waktu sudah habis.
      if (callTimeout === 0) {
        // Catat alasan lalu keluar dari loop.
        outcomes.push(`${candidate.entry} time_budget`);
        break;
      }
      // Deklarasi jawaban di luar try agar bisa dipakai sesudahnya.
      let resp: Response;
      // try/catch: galat satu model tidak menghentikan rantai.
      try {
        // Panggil kandidat lewat postChat.
        resp = await postChat(candidate, {
          // Batas waktu dihitung ulang saat percobaan dimulai.
          timeoutMs: () => nextCallTimeoutMs({ perCallMs: DEFAULT_AI_CALL_TIMEOUT_MS, totalBudgetMs: DEFAULT_AI_TOTAL_BUDGET_MS, elapsedMs: Date.now() - started }),
          // Batas khusus Numes.
          numesTimeoutMs: DEFAULT_NUMES_CALL_TIMEOUT_MS,
          // Anggaran bersama Numes.
          numesBudget,
          // fetch tiruan disuntikkan.
          fetchFn,
          body: "{}",
          // Log dibisukan.
          log: () => {},
        });
      // Tangkap galat.
      } catch (e) {
        // Catat nama galatnya.
        outcomes.push(`${candidate.entry} ${(e as Error).name}`);
        // continue = lanjut ke kandidat berikutnya.
        continue;
      }
      // resp.ok bernilai salah untuk status di luar 2xx.
      if (!resp.ok) {
        // Catat status HTTP.
        outcomes.push(`${candidate.entry} http_${resp.status}`);
        continue;
      }
      // Kandidat sukses dicatat.
      winner = candidate.entry;
      // break menghentikan percobaan.
      break;
    }
    // Pulihkan fungsi batas waktu.
    AbortSignal.timeout = spy;
    // Pemenangnya harus Gemini.
    assert.equal(winner, "gemini:gemini-3.5-flash-lite", `urutan: ${outcomes.join(", ")}`);
    // Numes pertama kehabisan waktu, Numes kedua ditolak karena jatah habis.
    assert.deepEqual(outcomes, ["numes:z-ai/glm-5.3-flash:free TimeoutError", "numes:deepseek/deepseek-v4.1-flash:free http_503"]);
    // satu panggilan Numes saja (kunci 1), model Numes kedua dilewati karena jatah habis, lalu Gemini
    // Hanya dua panggilan jaringan nyata.
    assert.deepEqual(hosts, [`api.numes.ai Bearer ${NK1}`, "generativelanguage.googleapis.com Bearer g-key"]);
    // Waktu terpakai Numes tidak melewati jatah 13,6 detik.
    assert.ok(skew <= 13_600, `Numes memakai ${skew} ms dari jatah 13,6 detik`);
    // Gemini masih mendapat minimal 10 detik.
    assert.ok(timeouts.at(-1)! >= 10_000, `Gemini mendapat batas waktu ${timeouts.at(-1)} ms`);
  } finally {
    // Pulihkan jam walau tes gagal.
    Date.now = realNow;
  }
});

// Menjamin: bila semua kunci gagal, pemanggil menerima jawaban gagal terakhir.
// Kenapa penting: pemanggil perlu status untuk memutuskan pindah model.
// Input: kunci 1, 2, 3 menjawab 429, 402, 401.
// Harapan: status 401, tiga panggilan, badan masih bisa dibaca.
test("postChat: semua kunci gagal mengembalikan jawaban gagal terakhir (bisa dibaca), pemanggil lanjut ke model berikutnya", async () => {
  // Ternary bertingkat memilih status berdasarkan kunci.
  const h = numesHarness([NK1, NK2, NK3], (auth) => (auth === `Bearer ${NK1}` ? 429 : auth === `Bearer ${NK2}` ? 402 : 401));
  // Satu kali kirim.
  const resp = await h.post();
  // Status dari kunci terakhir.
  assert.equal(resp.status, 401);
  // Semua kunci dicoba.
  assert.equal(h.calls.length, 3);
  // Badan belum terpakai sehingga text() berhasil.
  assert.match(await resp.text(), /error/);
});

// Menjamin: kunci kena 429 diistirahatkan 60 detik.
// Kenapa penting: memanggil kunci yang sedang dibatasi pasti gagal lagi.
// Input: dua kunci selalu 429, jam tiruan.
// Harapan: selama dingin tidak ada panggilan, sesudahnya dipakai lagi.
test("postChat: kunci yang kena 429 didinginkan 60 detik, kunci dingin dilewati, semua dingin = 503 buatan tanpa panggilan", async () => {
  // Simpan jam asli.
  const realNow = Date.now;
  // Selisih waktu tiruan.
  let skew = 0;
  // Jam tiruan.
  Date.now = () => realNow() + skew;
  // Blok dengan pemulihan jam.
  try {
    // Semua kunci menjawab 429.
    const h = numesHarness([NK1, NK2], () => 429);
    // Panggilan pertama mencoba kedua kunci.
    assert.equal((await h.post()).status, 429); // K1 429, K2 429
    // Dua fetch tercatat.
    assert.equal(h.calls.length, 2);
    // Reset catatan.
    h.calls.length = 0;
    // Panggil lagi segera.
    const blocked = await h.post();
    // 503 buatan.
    assert.equal(blocked.status, 503);
    // Alasan: tidak ada kunci tersedia.
    assert.match(await blocked.text(), /no_numes_key_available/);
    // Nol panggilan jaringan.
    assert.equal(h.calls.length, 0, "tidak ada panggilan selama semua kunci dingin");
    // Lewati masa dingin.
    skew += NUMES_COOLDOWN_RATE_MS + 1;
    // Kirim lagi.
    await h.post();
    // Kedua kunci dipakai kembali.
    assert.equal(h.calls.length, 2, "kunci kembali dipakai sesudah masa dingin");
  } finally {
    // Pulihkan jam.
    Date.now = realNow;
  }
});

// Menjamin: tidak ada percobaan tambahan saat waktu habis.
// Kenapa penting: fungsi server punya batas waktu eksekusi.
// Input: anggaran menjadi 0 setelah percobaan pertama.
// Harapan: satu panggilan saja.
test("postChat: anggaran waktu habis (timeoutMs 0) menghentikan percobaan tambahan", async () => {
  // Bersihkan kolam.
  resetNumesPools();
  // Target dengan tiga kunci.
  const target = resolveModel(NUMES_MODEL, { numes: [NK1, NK2, NK3] })!;
  // Sisa waktu yang bisa berubah.
  let budget = 20_000;
  // Penghitung panggilan.
  let n = 0;
  // fetch tiruan.
  const fetchFn = (async () => {
    // Hitung panggilan.
    n++;
    // Habiskan anggaran.
    budget = 0; // waktu habis sesudah percobaan pertama
    // Jawab 429, yang normalnya memicu kunci berikutnya.
    return new Response("{}", { status: 429 });
  }) as unknown as typeof fetch;
  // Kirim dengan batas waktu dari variabel budget.
  const resp = await postChat(target, { body: "{}", timeoutMs: () => budget, fetchFn, log: () => {} });
  // Jawaban gagal dikembalikan.
  assert.equal(resp.status, 429);
  // Tidak ada percobaan kedua.
  assert.equal(n, 1);
});

// Menjamin: nilai kunci API tidak pernah tertulis di log.
// Kenapa penting: log bisa dibaca orang lain, kebocoran kunci adalah masalah keamanan.
// Input: dua kunci gagal dan satu sukses sehingga log terisi.
// Harapan: log hanya menyebut nomor kunci.
test("postChat: log hanya memuat nomor kunci, tidak pernah nilainya", async () => {
  // Kunci 1 = 429, kunci 2 = 402, kunci 3 sukses.
  const h = numesHarness([NK1, NK2, NK3], (auth) => (auth === `Bearer ${NK3}` ? 200 : auth === `Bearer ${NK1}` ? 429 : 402));
  // Jalankan agar log tercipta.
  await h.post();
  // join menggabungkan semua baris log menjadi satu teks.
  const all = h.logs.join("\n");
  // Periksa tiap kunci: includes tidak boleh menemukannya.
  for (const key of [NK1, NK2, NK3]) assert.ok(!all.includes(key), `log memuat nilai kunci: ${all}`);
  // Nomor kunci pertama ada.
  assert.match(all, /key 1\/3/);
  // Nomor kunci kedua ada.
  assert.match(all, /key 2\/3/);
});

// Menjamin: penyedia selain Numes dipanggil sekali dan redirect diatur manual bila diminta.
// Kenapa penting: redirect otomatis bisa meneruskan kunci milik pengguna ke alamat lain.
// Input: target Gemini yang menjawab 429.
// Harapan: satu fetch dengan kunci dan mode redirect yang benar.
test("postChat: target biasa (bukan Numes) satu fetch dengan headers-nya, redirect manual untuk key pengguna", async () => {
  // Target tanpa kolam kunci.
  const target = resolveModel("gemini:gemini-3.5-flash-lite", { gemini: "g-key" })!;
  // Catatan panggilan.
  const seen: Array<{ auth: string; redirect?: string }> = [];
  // fetch tiruan.
  const fetchFn = (async (_u: string, init: RequestInit) => {
    // Simpan header dan mode redirect.
    seen.push({ auth: String((init.headers as Record<string, string>).Authorization), redirect: init.redirect });
    // Selalu 429.
    return new Response("{}", { status: 429 });
  }) as unknown as typeof fetch;
  // Opsi redirect diteruskan ke fetch.
  const r = await postChat(target, { body: "{}", timeoutMs: () => 1000, fetchFn, redirect: "manual" });
  // Status diteruskan apa adanya.
  assert.equal(r.status, 429);
  // Tepat satu entri berarti tidak ada ulangan.
  assert.deepEqual(seen, [{ auth: "Bearer g-key", redirect: "manual" }], "tanpa kolam: tidak ada percobaan ulang");
});

// Menjamin: Edge Function memakai rantai penyedia bersama dengan batas waktu.
// Kenapa penting: tes ini menjaga kode produksi tetap tersambung ke logika yang diuji.
// Input: teks sumber generate-application dan providers.ts (pembacaan source, bukan dijalankan).
// Harapan: pola penting ada dan pola lama tidak ada.
test("Edge Function memakai rantai penyedia dan batas waktu per panggilan yang dibatasi sisa anggaran total", () => {
  // readFileSync membaca file sebagai teks.
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");
  // Fungsi mengimpor modul penyedia bersama; match mencocokkan regex.
  assert.match(src, /from "\.\.\/_shared\/providers\.ts"/);
  // Batas waktu per percobaan dihitung ulang dari sisa anggaran total dan dipasang di postChat (providers.ts).
  // postChat menerima batas waktu yang dihitung dari sisa anggaran.
  assert.match(src, /postChat\(candidate, \{\s*timeoutMs: \(\) => nextCallTimeoutMs\(\{ perCallMs: AI_CALL_TIMEOUT_MS, totalBudgetMs: budgetMs, elapsedMs: Date\.now\(\) - requestStarted \}\)/);
  // Numes: batas 12 detik per percobaan (NUMES_TIMEOUT_MS) dan satu NumesBudget per permintaan, supaya Gemini tidak kena time_budget
  // Batas Numes bisa diatur lewat secret.
  assert.match(src, /const NUMES_TIMEOUT_MS = positiveMs\(Deno\.env\.get\("NUMES_TIMEOUT_MS"\), DEFAULT_NUMES_CALL_TIMEOUT_MS\)/);
  // Anggaran Numes dibuat per permintaan.
  assert.match(src, /const numesBudget = new NumesBudget\(\{ totalBudgetMs: AI_TOTAL_BUDGET_MS \}\)/);
  // Keduanya diteruskan ke postChat.
  assert.match(src, /numesTimeoutMs: NUMES_TIMEOUT_MS,\s*numesBudget,/);
  // Batas waktu tetap yang lama tidak boleh ada.
  assert.doesNotMatch(src, /AbortSignal\.timeout\(AI_CALL_TIMEOUT_MS\)/);
  // Baca juga kode penyedia.
  const providersSrc = readFileSync(new URL("../supabase/functions/_shared/providers.ts", import.meta.url), "utf8");
  // Sinyal batas waktu dipasang pada fetch.
  assert.match(providersSrc, /signal: AbortSignal\.timeout\(Math\.max\(1, timeoutMs \?\? opts\.timeoutMs\(\)\)\)/);
  // Edge Function tidak memanggil OpenRouter secara langsung.
  assert.doesNotMatch(src, /fetch\("https:\/\/openrouter\.ai/);
  // kunci Numes (NUMES_API_KEY, _2, _3, NUMES_API_KEYS) dibaca dari secret; rantai Free menaruh Anthropic paling akhir,
  // rantai Pro menaruh Claude Sonnet lalu Haiku paling depan (2 Des 2026)
  // Kunci Numes dibaca dari secret.
  assert.match(src, /numes: numesKeysFromEnv\(\(name\) => Deno\.env\.get\(name\)\)/);
  // Rantai Free dibentuk dengan platformChain.
  assert.match(src, /const FREE_MODELS = platformChain\(/);
  // Rantai Pro dibentuk dengan proPlatformChain.
  assert.match(src, /const PRO_MODELS = proPlatformChain\(/);
});

// Menjamin: setiap hasil percobaan model dicatat.
// Kenapa penting: tanpa catatan, penyebab kegagalan AI sulit dilacak; isi surat tidak ikut karena data pribadi.
// Input: teks sumber generate-application.
// Harapan: lima jenis hasil punya pemanggilan note dan ada log ringkas.
test("generate-application mencatat hasil tiap kandidat model tanpa isi surat", () => {
  // Baca sumber fungsi.
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");
  // Loop atas daftar jenis hasil.
  for (const outcome of ["http_${aiResp.status}", '"empty"', '"accepted"', '"bad_json"', "rejected ${why"]) {
    // Sesuaikan tanda kutip atau backtick lalu cari teksnya di sumber.
    assert.ok(src.includes(`note(${outcome.startsWith('"') ? outcome : "`" + outcome}`), `tidak ada catatan untuk ${outcome}`);
  }
  // Format log hanya model, hasil, dan durasi.
  assert.match(src, /console\.warn\(`\[generate-application\] \$\{entry\.model\} \$\{entry\.outcome\} \$\{entry\.ms\}ms`\)/);
  // Jawaban juga menyertakan daftar percobaan.
  assert.match(src, /attempts, models:/);
});

// Menjamin: badan permintaan disesuaikan per penyedia.
// Kenapa penting: parameter yang tidak cocok membuat permintaan ditolak atau jawaban terpotong.
// Input: pesan dan opsi yang sama untuk Claude dan Gemini.
// Harapan: Claude tanpa temperature dengan token minimal 8000, Gemini apa adanya.
test("chatBody: Claude tanpa temperature dan max_tokens minimal 8000, penyedia lain tetap", () => {
  // Pesan contoh.
  const msgs = [{ role: "user", content: "hai" }];
  // Bentuk badan untuk Claude.
  const claude = chatBody({ provider: "anthropic", model: "claude-haiku-5-5" }, msgs, { temperature: 0.6, maxTokens: 1600 });
  // Operator in mengecek ada tidaknya properti.
  assert.equal("temperature" in claude, false);
  // Batas token dinaikkan.
  assert.equal(claude.max_tokens, 8000);
  // Bentuk badan untuk Gemini.
  const gemini = chatBody({ provider: "gemini", model: "gemini-3.5-flash-lite" }, msgs, { temperature: 0.6, maxTokens: 1600 });
  // temperature dipertahankan.
  assert.equal(gemini.temperature, 0.6);
  // max_tokens sesuai opsi.
  assert.equal(gemini.max_tokens, 1600);
  // Baca sumber Edge Function.
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");
  // Sejak BYOK (23 Nov 2026) badan dibuat requestBody (_shared/byok.ts), yang memanggil chatBody untuk format OpenAI.
  // Badan dibuat lewat requestBody.
  assert.match(src, /requestBody\(candidate,/);
  // Opsi tidak lagi ditulis langsung di fungsi.
  assert.doesNotMatch(src, /temperature: 0\.6,\s*max_tokens/);
});

// Menjamin: nama model pembuat draf tersimpan dan tampil lagi.
// Kenapa penting: jejak model dibutuhkan saat modal dibuka ulang dan saat menelusuri kualitas surat.
// Input: teks sumber fungsi, komponen modal, dan migrasi SQL.
// Harapan: kolom model_used ditulis, dibaca, dan dibuat di database.
test("model draf disimpan di ai_applications.model_used dan dibaca lagi saat modal dibuka", () => {
  // Sumber Edge Function.
  const fn = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");
  // Penyimpanan draf (Create/Update pada CRUD) menyertakan model_used.
  assert.match(fn, /status: "draft",[\s\S]{0,200}model_used: modelUsed/);
  // Sumber komponen React.
  const modal = readFileSync(new URL("../src/components/AIApplyModal.tsx", import.meta.url), "utf8");
  // UI membaca kolom itu ke state.
  assert.match(modal, /if \(app\.model_used\) setModelUsed\(app\.model_used\)/);
  // File migrasi SQL.
  const mig = readFileSync(new URL("../../database/migrations/2026-11-19_ai_applications_model_used.sql", import.meta.url), "utf8");
  // ALTER TABLE menambah kolom teks bila belum ada.
  assert.match(mig, /add column if not exists model_used text/);
});

// ---- batas waktu rantai (uji E2E klik 20 November 2026, temuan 13) -------------------------------------------

// Menjamin: batas waktu satu panggilan selalu muat dalam sisa anggaran.
// Kenapa penting: ini penjaga agar fungsi selesai sebelum dipotong server.
// Input: batas 20 detik, total 34 detik, berbagai waktu yang sudah berlalu.
// Harapan: angka dipotong ke sisa waktu, atau 0 bila tidak layak.
test("nextCallTimeoutMs: satu panggilan paling lama perCallMs, dan tidak pernah melewati sisa anggaran", () => {
  // Nilai dasar yang dipakai ulang dengan spread.
  const base = { perCallMs: 20_000, totalBudgetMs: 34_000 };
  // Sisa masih banyak: dapat penuh 20 detik.
  assert.equal(nextCallTimeoutMs({ ...base, elapsedMs: 1_000 }), 20_000);
  // sisa 12 detik < batas per panggilan: dipotong ke sisa
  // Sisa 12 detik.
  assert.equal(nextCallTimeoutMs({ ...base, elapsedMs: 22_000 }), 12_000);
  // tepat di ambang minimum masih jalan; di bawahnya berhenti
  // Sisa tepat sama dengan minimum.
  assert.equal(nextCallTimeoutMs({ ...base, elapsedMs: 34_000 - MIN_AI_CALL_MS }), MIN_AI_CALL_MS);
  // Kurang 1 ms dari minimum: 0.
  assert.equal(nextCallTimeoutMs({ ...base, elapsedMs: 34_000 - MIN_AI_CALL_MS + 1 }), 0);
  // Anggaran pas habis: 0.
  assert.equal(nextCallTimeoutMs({ ...base, elapsedMs: 34_000 }), 0);
  // Lewat jauh: tetap 0, tidak negatif.
  assert.equal(nextCallTimeoutMs({ ...base, elapsedMs: 90_000 }), 0);
  // Minimum khusus yang lebih besar dari sisa.
  assert.equal(nextCallTimeoutMs({ ...base, elapsedMs: 10_000, minCallMs: 30_000 }), 0);
  // Masukan tidak valid (NaN) dianggap waktu habis.
  assert.equal(nextCallTimeoutMs({ ...base, elapsedMs: Number.NaN }), 0);
});

// Menjamin: total waktu rantai tidak sebanding dengan jumlah model.
// Kenapa penting: empat model kali 20 detik akan jauh melewati batas server.
// Input: simulasi empat model yang semuanya memakai waktu penuh.
// Harapan: minimal dua model dicoba dan total tidak lewat anggaran.
test("rantai yang semuanya lambat berhenti dalam anggaran, bukan jumlah model dikali batas per panggilan", () => {
  // Tiruan rantai: setiap model memakai seluruh batas waktunya lalu gagal.
  // Waktu yang sudah terpakai sebelum panggilan AI.
  let elapsed = 1_500; // auth, kuota, dan konteks sebelum panggilan pertama
  // Jumlah model yang sempat dicoba.
  let calls = 0;
  // Loop meniru urutan fallback.
  for (let i = 0; i < 4; i++) {
    // Hitung batas waktu percobaan ini.
    const timeout = nextCallTimeoutMs({ perCallMs: DEFAULT_AI_CALL_TIMEOUT_MS, totalBudgetMs: DEFAULT_AI_TOTAL_BUDGET_MS, elapsedMs: elapsed });
    // Berhenti saat anggaran habis.
    if (timeout === 0) break;
    // Tambah hitungan.
    calls += 1;
    // Waktu maju sebesar batas waktu yang dipakai.
    elapsed += timeout;
  }
  // Fallback tetap terjadi.
  assert.ok(calls >= 2, "sedikitnya satu cadangan sempat dicoba");
  // Tidak melewati anggaran total.
  assert.ok(elapsed <= DEFAULT_AI_TOTAL_BUDGET_MS, `rantai selesai pada ${elapsed} ms`);
});

// Menjamin: nilai secret yang salah tidak merusak pengaturan waktu.
// Kenapa penting: salah ketik konfigurasi tidak boleh membuat batas waktu 0 atau negatif.
// Input: teks angka, kosong, huruf, nol, negatif.
// Harapan: hanya angka positif yang dipakai.
test("positiveMs: angka dari secret dipakai, kosong atau tidak valid kembali ke bawaan", () => {
  // Teks angka diubah menjadi bilangan.
  assert.equal(positiveMs("15000", 20_000), 15_000);
  // Tidak diisi: pakai bawaan.
  assert.equal(positiveMs(undefined, 20_000), 20_000);
  // Kosong: pakai bawaan.
  assert.equal(positiveMs("", 20_000), 20_000);
  // Bukan angka: pakai bawaan.
  assert.equal(positiveMs("abc", 20_000), 20_000);
  // Nol ditolak.
  assert.equal(positiveMs("0", 20_000), 20_000);
  // Negatif ditolak.
  assert.equal(positiveMs("-5", 20_000), 20_000);
});

// Menjamin: anggaran dihitung sejak permintaan masuk dan pemeriksaan login tetap ada.
// Kenapa penting: waktu auth dan database ikut terpakai; tanpa auth siapa pun bisa memakai kuota AI.
// Input: teks sumber generate-application.
// Harapan: pola waktu, penghentian loop, pesan galat 502, dan verifikasi token ada.
test("Edge Function: anggaran total dihitung sejak permintaan masuk, rantai berhenti saat habis, auth tidak berubah", () => {
  // Baca sumber.
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");
  // Pencatatan waktu mulai berada sebelum pemeriksaan metode OPTIONS (preflight CORS).
  assert.match(src, /const requestStarted = Date\.now\(\);\s*if \(req\.method === "OPTIONS"\)/);
  // Anggaran total dari secret.
  assert.match(src, /AI_TOTAL_BUDGET_MS = positiveMs\(Deno\.env\.get\("AI_TOTAL_BUDGET_MS"\), DEFAULT_AI_TOTAL_BUDGET_MS\)/);
  // Batas per panggilan dari secret.
  assert.match(src, /AI_CALL_TIMEOUT_MS = positiveMs\(Deno\.env\.get\("AI_CALL_TIMEOUT_MS"\), DEFAULT_AI_CALL_TIMEOUT_MS\)/);
  // Waktu berlalu diukur dari awal permintaan.
  assert.match(src, /elapsedMs: started - requestStarted/);
  // Sejak BYOK (23 Nov 2026) loop berjalan atas `chain` (rantai BYOK lalu rantai paket), bukan `models`.
  // slice memotong teks hanya pada badan loop kandidat.
  const loop = src.slice(src.indexOf("for (const [index, candidate] of chain.entries())"), src.indexOf("if (!parsed && soft)"));
  // Pastikan loop itu memang ditemukan.
  assert.ok(src.indexOf("for (const [index, candidate] of chain.entries())") > 0);
  // Waktu habis menghentikan loop.
  assert.match(loop, /if \(callTimeoutMs === 0\) \{[\s\S]{0,260}break;/);
  // Jatah kandidat gratis habis sebelum Anthropic: lompat (continue), bukan berhenti.
  // Bila masih ada cadangan di depan, hanya dilewati.
  assert.match(loop, /if \(callTimeoutMs === 0 && reserveAhead\) \{[\s\S]{0,120}continue;/);
  // Kandidat yang dilewati tetap dicatat.
  assert.match(loop, /note\("skipped time_budget", started\)/);
  // galat tetap 502 "AI generation failed" (describeError di klien menerjemahkannya), dengan penanda anggaran
  // Galat akhir berstatus 502 (layanan hulu gagal).
  assert.match(src, /error: "AI generation failed"[^;]*budgetExhausted[^;]*\}, 502\)/);
  // verifikasi pemanggil di dalam fungsi tidak disentuh
  // Route ini memeriksa token pengguna lewat Supabase Auth.
  assert.match(src, /admin\.auth\.getUser\(token\)/);
  // Permintaan tanpa token ditolak.
  assert.match(src, /Missing auth token/);
  // Urutan masuk akal: minimum < per panggilan < total.
  assert.equal(MIN_AI_CALL_MS < DEFAULT_AI_CALL_TIMEOUT_MS && DEFAULT_AI_CALL_TIMEOUT_MS < DEFAULT_AI_TOTAL_BUDGET_MS, true);
});

// Menjamin: model gratis tidak boleh memakai waktu cadangan milik Claude.
// Kenapa penting: pernah terjadi model gratis menghabiskan waktu sehingga cadangan berbayar tidak sempat jalan.
// Input: total 34 detik, cadangan 20 detik, berbagai posisi kandidat.
// Harapan: kandidat sebelum cadangan mendapat 14 detik, selebihnya penuh.
test("budgetForCandidate: kandidat sebelum Anthropic menyisakan cadangan; Anthropic memakai anggaran penuh (insiden 25 Nov 2026)", () => {
  // Dua konstanta dideklarasikan sekaligus.
  const total = 34_000, reserve = 20_000;
  // Kandidat pertama: 34 dikurangi 20.
  assert.deepEqual(budgetForCandidate({ index: 0, firstReservedIndex: 4, totalBudgetMs: total, reserveMs: reserve }), { budgetMs: 14_000, reserveAhead: true });
  // Kandidat cadangan sendiri memakai seluruh anggaran.
  assert.deepEqual(budgetForCandidate({ index: 4, firstReservedIndex: 4, totalBudgetMs: total, reserveMs: reserve }), { budgetMs: total, reserveAhead: false });
  // -1 berarti tidak ada Claude dalam rantai.
  assert.deepEqual(budgetForCandidate({ index: 2, firstReservedIndex: -1, totalBudgetMs: total, reserveMs: reserve }), { budgetMs: total, reserveAhead: false });
  // Sesudah 14 detik model gratis, OpenRouter tidak boleh mulai lagi, tetapi Anthropic masih punya 19,5 detik.
  // Jatah gratis sudah lewat: 0.
  assert.equal(nextCallTimeoutMs({ perCallMs: 20_000, totalBudgetMs: 14_000, elapsedMs: 14_500 }), 0);
  // Claude masih mendapat 19,5 detik.
  assert.equal(nextCallTimeoutMs({ perCallMs: 20_000, totalBudgetMs: total, elapsedMs: 14_500 }), 19_500);
});

// Menjamin: prompt memberi AI angka pengalaman yang sudah diperiksa.
// Kenapa penting: AI tidak boleh mengarang atau salah menafsirkan lama kerja pelamar.
// Input: teks sumber fungsi dan modul fakta pengalaman.
// Harapan: blok fakta dipakai dan baris mentah tidak ada.
test("prompt surat: lama pengalaman lewat blok VERIFIED EXPERIENCE, bukan baris mentah experience_years (uji draf 25 dan 27 Nov, BL-017 3 Des 2026)", () => {
  // 25 November: experience_years dibaca model sebagai lama satu jabatan, jadi prompt menyebutnya total. 27 November: angka
  // isian dianggap salah dan diganti hitungan peran teknis. 3 Desember: Hans memastikan angka isian (3) benar dan hitungan
  // peran membuat surat berbeda dari jawaban formulir (16 bulan), jadi angka isian kini satu-satunya angka, tetap lewat blok
  // fakta (tests/experienceFigure.test.ts), bukan lewat baris mentah di prompt.
  // Baca sumber Edge Function.
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");
  // Baris prompt lama sudah dihapus.
  assert.doesNotMatch(src, /Total work experience across all roles/);
  // Kolom profil tidak disisipkan langsung ke prompt.
  assert.doesNotMatch(src, /\$\{profile\?\.experience_years/);
  // Prompt memakai fungsi pembuat blok fakta.
  assert.match(src, /\$\{experiencePromptBlock\(experience\)\}/);
  // Baca modul fakta.
  const facts = readFileSync(new URL("../supabase/functions/_shared/experience-facts.ts", import.meta.url), "utf8");
  // Instruksi tegas kepada model ada di blok itu.
  assert.match(facts, /these figures are the only durations you may state/);
});

// Menjamin: Claude selalu di depan rantai Pro apa pun isi secret.
// Kenapa penting: konfigurasi lama tidak boleh menurunkan kualitas yang diterima pelanggan Pro.
// Input: berbagai daftar tanpa Claude atau dengan Claude di belakang.
// Harapan: Sonnet lalu Haiku di depan tanpa duplikat.
test("penyedia: proPlatformChain selalu mendahulukan Sonnet lalu Haiku, walau secret PRO_MODELS tidak menyebut Claude", () => {
  // Kunci palsu.
  const keys = { openrouter: "or", gemini: "g", anthropic: "a", numes: ["n"] };
  // Spread menyalin larik konstan untuk dibandingkan.
  assert.deepEqual([...PRO_CLAUDE_MODELS], ["anthropic:claude-sonnet-5-5", "anthropic:claude-haiku-5-5"]);
  // Secret lama tanpa Claude: Sonnet dan Haiku tetap di depan, sisanya cadangan.
  // map mengambil nama entri dari hasil rantai.
  assert.deepEqual(proPlatformChain(["gemini:g1", "vendor/m:free"], keys).map((c) => c.entry), [
    "anthropic:claude-sonnet-5-5",
    "anthropic:claude-haiku-5-5",
    "gemini:g1",
    "vendor/m:free",
  ]);
  // Secret lama dengan Claude di belakang: dipindah ke depan, tanpa entri ganda.
  // Entri Claude yang sudah ada dipindah, tidak digandakan.
  assert.deepEqual(proPlatformChain(["numes:x/y:free", "anthropic:claude-sonnet-5-5", "anthropic:claude-haiku-5-5"], keys).map((c) => c.entry), [
    "anthropic:claude-sonnet-5-5",
    "anthropic:claude-haiku-5-5",
    "numes:x/y:free",
  ]);
  // Tanpa ANTHROPIC_API_KEY entri Claude dilewati dan model gratis tetap jalan.
  // Tanpa kunci Claude, tinggal Gemini.
  assert.deepEqual(proPlatformChain(["gemini:g1"], { gemini: "g" }).map((c) => c.provider), ["gemini"]);
  // anthropicFirst hanya memindah Claude ke depan.
  assert.deepEqual(anthropicFirst(["a/b", "anthropic:x", "c/d"]), ["anthropic:x", "a/b", "c/d"]);
  // Edge Function memakai rantai Pro ini; Free tetap platformChain (Claude paling akhir).
  // Baca sumber Edge Function.
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8");
  // Pro memakai proPlatformChain.
  assert.match(src, /const PRO_MODELS = proPlatformChain\(/);
  // Free memakai platformChain.
  assert.match(src, /const FREE_MODELS = platformChain\(/);
});

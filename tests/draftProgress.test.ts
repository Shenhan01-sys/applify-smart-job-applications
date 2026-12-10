// Menguji src/lib/draftProgress.ts (kemajuan dan batas waktu pembuatan draf AI di klien) dengan supabase-js asli dan fetch buatan, plus teks AIApplyModal.tsx dan aiApplicationService.ts.
// Jenis: unit + integrasi ringan (tanpa jaringan) + pembaca teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: Http::fake() dengan sleep/timeout palsu + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { createClient } from "@supabase/supabase-js";  // klien supabase-js asli
import {  // batas waktu, teks, dan pembungkus pemanggilan
  DRAFT_CLIENT_TIMEOUT_MS,
  DRAFT_TIMEOUT_MESSAGE,
  SLOW_HINT_AFTER_SECONDS,
  draftErrorMessage,
  draftProgressText,
  draftStage,
  draftWaitHint,
  invokeWithDraftTimeout,
  isClientTimeout,
} from "../src/lib/draftProgress.ts";
import { DEFAULT_AI_TOTAL_BUDGET_MS } from "../supabase/functions/_shared/providers.ts";  // anggaran waktu total di server
import { describeError } from "../src/lib/authErrors.ts";  // penerjemah galat

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Uji E2E klik 20 November 2026 (temuan 13): draf yang gagal baru melapor sesudah sekitar 55 detik tanpa kemajuan.

// Batas waktu klien lebih besar dari anggaran server, dan pesan gagal muncul dalam waktu wajar.
test("batas waktu klien lebih besar dari anggaran server, dan pesan gagal muncul sekitar 35 sampai 40 detik", () => {
  // jawaban galat server (sampai anggarannya habis, lalu menulis jawaban) harus tiba sebelum klien menyerah
  assert.ok(DRAFT_CLIENT_TIMEOUT_MS >= DEFAULT_AI_TOTAL_BUDGET_MS + 4_000, "selisih untuk auth, kueri, dan penyimpanan");  // lebih besar dari anggaran server ditambah 4 detik
  assert.ok(DRAFT_CLIENT_TIMEOUT_MS <= 40_000, "pesan gagal paling lambat sekitar 40 detik");  // pesan gagal paling lambat sekitar 40 detik
  assert.ok(DEFAULT_AI_TOTAL_BUDGET_MS >= 30_000 && DEFAULT_AI_TOTAL_BUDGET_MS <= 36_000);  // anggaran server wajar
});

// Teks kemajuan: tahap singkat dan detik berjalan.
test("teks kemajuan: tahap singkat dan detik berjalan", () => {
  assert.equal(draftProgressText(0), "Menyusun draf... 0 detik");  // awal
  assert.equal(draftProgressText(5), "Menyusun draf... 5 detik");  // 5 detik
  assert.equal(draftProgressText(12), "Masih menyusun draf... 12 detik");  // 12 detik: Masih menyusun
  assert.equal(draftProgressText(20), "Masih menyusun draf... 20 detik");  // 20 detik
  assert.equal(draftProgressText(30), "Menunggu layanan AI menjawab... 30 detik");  // 30 detik: menunggu layanan AI
  assert.equal(draftProgressText(40), "Menunggu jawaban terakhir... 40 detik");  // 40 detik: jawaban terakhir
  // pecahan dibulatkan ke bawah, masukan aneh tidak merusak teks
  assert.equal(draftProgressText(7.9), "Menyusun draf... 7 detik");  // pecahan dibulatkan ke bawah
  assert.equal(draftProgressText(-3), "Menyusun draf... 0 detik");  // negatif jadi 0
  assert.equal(draftProgressText(Number.NaN), "Menyusun draf... 0 detik");  // NaN jadi 0
  assert.equal(draftStage(0), "Menyusun draf");  // nama tahap
});

// Petunjuk menunggu: kosong di awal, lalu sisa waktu dan kabar kuota, tanpa tanda pisah panjang.
test("petunjuk menunggu: kosong di awal, lalu sisa waktu dan kabar kuota, tanpa em dash", () => {
  assert.equal(draftWaitHint(0), "");  // awal kosong
  assert.equal(draftWaitHint(SLOW_HINT_AFTER_SECONDS - 1), "");  // sebelum ambang kosong
  const hint = draftWaitHint(SLOW_HINT_AFTER_SECONDS);  // tepat di ambang
  assert.match(hint, /lebih lambat dari biasanya/);  // menyebut lebih lambat
  assert.match(hint, /sekitar 25 detik/);  // sisa waktu
  assert.match(hint, /Kuota baru terpakai bila draf jadi/);  // kabar kuota
  assert.match(draftWaitHint(30), /sekitar 10 detik/);  // 30 detik: sisa 10 detik
  assert.match(draftWaitHint(40), /pilihan coba lagi/);  // 40 detik: pilihan coba lagi
  for (const s of [0, 15, 30, 45]) assert.doesNotMatch(draftWaitHint(s) + draftProgressText(s), /—|–/);  // tanpa tanda pisah panjang dan seru
});

// isClientTimeout: hanya galat fetch dengan konteks AbortError yang dianggap batas waktu klien.
test("isClientTimeout: hanya FunctionsFetchError yang konteksnya AbortError atau TimeoutError", () => {
  assert.equal(isClientTimeout({ name: "FunctionsFetchError", context: { name: "AbortError" } }), true);  // abort: ya
  assert.equal(isClientTimeout({ name: "FunctionsFetchError", context: { name: "TimeoutError" } }), true);  // abort lain bentuk: ya
  // jaringan putus: FunctionsFetchError dengan TypeError, bukan batas waktu
  assert.equal(isClientTimeout({ name: "FunctionsFetchError", context: { name: "TypeError" } }), false);  // jaringan putus: bukan
  assert.equal(isClientTimeout({ name: "FunctionsHttpError", context: { name: "AbortError" } }), false);  // galat HTTP: bukan
  assert.equal(isClientTimeout({ name: "FunctionsFetchError" }), false);  // tanpa konteks: bukan
  assert.equal(isClientTimeout(null), false);  // null: bukan
  assert.equal(isClientTimeout("timeout"), false);  // teks: bukan
});

// Pesan batas waktu klien lolos describeError apa adanya dan sama dengan galat 502 server.
test("pesan batas waktu klien lolos describeError apa adanya dan sama dengan pesan galat 502 server", () => {
  assert.equal(describeError(new Error(DRAFT_TIMEOUT_MESSAGE), "Draf belum bisa dibuat. Coba lagi."), DRAFT_TIMEOUT_MESSAGE);  // pesan batas waktu apa adanya
  assert.equal(describeError(new Error("AI generation failed"), "x"), DRAFT_TIMEOUT_MESSAGE);  // galat 502 server dipetakan ke pesan yang sama
});

// Layanan draf memasang batas waktu klien dan memetakan batas waktu ke pesan coba lagi.
test("layanan draf memasang batas waktu klien dan memetakan batas waktu ke pesan coba lagi", () => {
  const src = read("../src/services/aiApplicationService.ts");  // baca source layanan
  assert.match(src, /import \{ invokeWithDraftTimeout \} from "@\/lib\/draftProgress"/);  // impor pembungkus
  assert.match(src, /invokeWithDraftTimeout\(\(timeout\) =>\s*supabase\.functions\.invoke\("generate-application", \{ body: \{ jobId, mode, tone \}, timeout \}\),?\s*\)/);  // panggilan fungsi dibungkus
  // pemetaan galat ada di satu tempat yang diuji, bukan disalin di layanan
  assert.doesNotMatch(src, /isClientTimeout|DRAFT_TIMEOUT_MESSAGE/);  // pemetaan hanya di satu tempat
});

// ---- batas waktu klien diuji dengan supabase.functions asli dan fetch yang tidak pernah menjawab ----------------
// (uji klik 20 November 2026, temuan 13: jalur galat 40 detik tidak sempat terpicu di produksi)

/** `supabase.functions` dari supabase-js asli, dengan fetch buatan; tanpa sesi, tanpa jaringan. */
const functionsWith = (fetchImpl: typeof fetch) =>
  createClient("http://localhost:54321", "anon-test-key", { global: { fetch: fetchImpl }, auth: { persistSession: false, autoRefreshToken: false } }).functions;  // buat klien
const abortError = () => new DOMException("This operation was aborted", "AbortError");  // galat abort buatan
/** fetch yang menggantung sampai dibatalkan, seperti Edge Function yang tidak menjawab. */
const hangingFetch = ((_url: unknown, init?: { signal?: AbortSignal }) =>  // tiruan Edge Function yang tidak menjawab
  new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(abortError())))) as unknown as typeof fetch;
const jsonResponse = (status: number, body: unknown) =>  // helper jawaban JSON
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// supabase.functions asli yang menyerah karena timeout menghasilkan galat yang dikenali.
test("temuan 13: supabase.functions asli yang menyerah karena timeout menghasilkan galat yang dikenali isClientTimeout", async () => {
  const client = functionsWith(hangingFetch);  // klien dengan fetch menggantung
  const started = Date.now();  // waktu mulai
  const { data, error } = await client.invoke("generate-application", { body: { jobId: "j1" }, timeout: 40 });  // panggil dengan batas waktu singkat
  assert.equal(data, null);  // data null
  assert.ok(Date.now() - started < 1_000, "menyerah sesudah timeout, tidak menggantung");  // menyerah cepat
  assert.equal((error as { name?: string }).name, "FunctionsFetchError");  // nama galat
  assert.equal(isClientTimeout(error), true);  // dikenali sebagai batas waktu klien
});

// invokeWithDraftTimeout melempar pesan coba lagi saat batas waktu tercapai.
test("temuan 13: invokeWithDraftTimeout melempar pesan coba lagi saat batas waktu habis, dan memberi batas waktunya ke invoke", async () => {
  const client = functionsWith(hangingFetch);  // klien menggantung
  let received = -1;  // nilai batas waktu yang diterima
  await assert.rejects(  // harus ditolak
    invokeWithDraftTimeout((timeout) => {  // pembungkus memberi batas waktu
      received = timeout;  // catat batas
      return client.invoke("generate-application", { body: { jobId: "j1" }, timeout: 40 });  // panggil fungsi
    }),
    (err: Error) => {
      assert.equal(err.message, DRAFT_TIMEOUT_MESSAGE);  // pesan sama dengan konstanta
      // yang sampai ke layar (describeError) sama dengan pesan galat 502 server
      assert.equal(describeError(err, "Draf belum bisa dibuat. Coba lagi."), DRAFT_TIMEOUT_MESSAGE);  // yang tampil di layar sama dengan galat server
      return true;  // lolos
    },
  );
  assert.equal(received, DRAFT_CLIENT_TIMEOUT_MS);  // batas bawaan dipakai
  // batas waktu bawaan bisa diganti (dipakai uji ini), dan tanpa argumen sama dengan DRAFT_CLIENT_TIMEOUT_MS
  let custom = -1;
  await invokeWithDraftTimeout((t) => { custom = t; return Promise.resolve({ data: 1, error: null }); }, 123);  // panggil dengan batas 123
  assert.equal(custom, 123);  // nilai terpakai
});

// Coba lagi: panggilan kedua berhasil sesudah panggilan pertama kehabisan waktu.
test("temuan 13: Coba lagi: panggilan kedua berhasil sesudah panggilan pertama kehabisan waktu, tanpa sisa keadaan", async () => {
  let calls = 0;  // hitung panggilan
  const flaky = ((url: unknown, init?: { signal?: AbortSignal }) => {  // fetch pertama menggantung, kedua sukses
    calls += 1;  // tambah hitungan
    if (calls === 1) return hangingFetch(url, init);  // panggilan pertama menggantung
    return Promise.resolve(jsonResponse(200, { application: { id: "app-1" }, analysis: { skillGaps: [] } }));  // panggilan kedua sukses
  }) as unknown as typeof fetch;
  const client = functionsWith(flaky);  // klien memakai fetch ini
  const attempt = () => invokeWithDraftTimeout<{ application: { id: string } }>((timeout) => client.invoke("generate-application", { body: { jobId: "j1" }, timeout }), 40);  // satu percobaan
  await assert.rejects(attempt(), { message: DRAFT_TIMEOUT_MESSAGE });  // pertama: ditolak batas waktu
  const second = await attempt();  // kedua: sukses
  assert.equal(second?.application.id, "app-1");  // data benar
  assert.equal(calls, 2);  // dua panggilan
});

// Galat selain batas waktu tidak memakai pesan batas waktu.
test("temuan 13: galat selain batas waktu tidak memakai pesan batas waktu", async () => {
  // jaringan putus: FunctionsFetchError dengan TypeError, pesan asli dipertahankan
  const offline = functionsWith((() => Promise.reject(new TypeError("Failed to fetch"))) as unknown as typeof fetch);  // klien offline
  await assert.rejects(  // galat asli dipertahankan
    invokeWithDraftTimeout((timeout) => offline.invoke("generate-application", { body: {}, timeout })),
    (err: Error) => err.message !== DRAFT_TIMEOUT_MESSAGE && /Failed to send a request to the Edge Function/.test(err.message),
  );
  // server menjawab 4xx dengan { error }: pesan server yang ditampilkan
  const quota = functionsWith((() => Promise.resolve(jsonResponse(402, { error: "Kuota draf bulan ini habis." }))) as unknown as typeof fetch);  // klien kuota habis
  await assert.rejects(  // pesan server ditampilkan
    invokeWithDraftTimeout((timeout) => quota.invoke("generate-application", { body: {}, timeout })),
    { message: "Kuota draf bulan ini habis." },
  );
  // badan jawaban bukan JSON: pesan galat bawaan supabase-js
  const html = functionsWith((() => Promise.resolve(new Response("<html>Bad gateway</html>", { status: 502 }))) as unknown as typeof fetch);  // klien dengan jawaban HTML
  await assert.rejects(  // pesan galat bawaan
    invokeWithDraftTimeout((timeout) => html.invoke("generate-application", { body: {}, timeout })),
    (err: Error) => err.message !== DRAFT_TIMEOUT_MESSAGE && err.message.length > 0,
  );
  // jawaban sukses mengembalikan datanya apa adanya
  const ok = functionsWith((() => Promise.resolve(jsonResponse(200, { application: { id: "a" } }))) as unknown as typeof fetch);  // klien sukses
  assert.deepEqual(await invokeWithDraftTimeout((timeout) => ok.invoke("generate-application", { body: {}, timeout })), { application: { id: "a" } });  // data dikembalikan apa adanya
});

// draftErrorMessage membaca badan JSON server, dan jatuh ke pesan bawaan bila tidak bisa dibaca.
test("temuan 13: draftErrorMessage membaca badan JSON server, dan jatuh ke pesan galat bila badannya rusak", async () => {
  assert.equal(await draftErrorMessage({ name: "FunctionsHttpError", message: "Edge Function returned a non-2xx status code", context: { json: async () => ({ error: "Profil belum lengkap." }) } }), "Profil belum lengkap.");  // galat HTTP dengan badan JSON
  assert.equal(await draftErrorMessage({ name: "FunctionsHttpError", message: "non-2xx", context: { json: async () => { throw new SyntaxError("Unexpected token"); } } }), "non-2xx");  // galat HTTP tanpa badan
  assert.equal(await draftErrorMessage({ name: "FunctionsHttpError", message: "non-2xx", context: { json: async () => ({}) } }), "non-2xx");  // galat HTTP badan rusak
  assert.equal(await draftErrorMessage({ name: "FunctionsFetchError", message: "x", context: { name: "TimeoutError" } }), DRAFT_TIMEOUT_MESSAGE);  // galat fetch
  assert.equal(await draftErrorMessage({ name: "FunctionsFetchError", message: "x", context: new TypeError("Failed to fetch") }), "x");  // galat lain
});

// Jendela Lamar dengan AI menampilkan detik berjalan selama draf dibuat.
test("jendela Lamar dengan AI menampilkan detik berjalan selama draf dibuat, dan membersihkan penghitungnya", () => {
  const src = read("../src/components/AIApplyModal.tsx");  // baca source modal
  assert.match(src, /import \{ draftProgressText, draftWaitHint \} from "@\/lib\/draftProgress"/);  // impor teks kemajuan
  // penghitung berjalan hanya saat generating, dan interval dibersihkan
  const effect = src.slice(src.indexOf("const [generatingElapsed"), src.indexOf("const [generatingElapsed") + 200);  // potong state penghitung
  assert.match(effect, /useState\(0\)/);  // mulai dari 0
  const timer = src.slice(src.indexOf("if (!generating) {"), src.indexOf("// Generate the application draft"));  // potong efek penghitung
  assert.match(timer, /setGeneratingElapsed\(0\)/);  // direset ke 0
  assert.match(timer, /setInterval\(\(\) => setGeneratingElapsed\(Math\.floor\(\(Date\.now\(\) - startedAt\) \/ 1000\)\), 1000\)/);  // interval tiap detik
  assert.match(timer, /return \(\) => clearInterval\(timer\)/);  // interval dibersihkan
  assert.match(timer, /\[generating\]/);  // bergantung generating
  // tampilan: teks kemajuan dan petunjuk ada di cabang generating, penghitung di luar region aria-live
  const view = src.slice(src.indexOf("{generating ? ("), src.indexOf(") : error && !application ? ("));  // tampilan: teks dan petunjuk
  assert.match(view, /data-testid="draft-progress"/);  // cabang generating
  assert.match(view, /\{draftProgressText\(generatingElapsed\)\}/);  // teks kemajuan
  assert.match(view, /draftWaitHint\(generatingElapsed\)/);  // petunjuk menunggu
  const live = view.slice(view.indexOf('role="status"'), view.indexOf("</div>", view.indexOf('role="status"')));  // bagian live pembaca layar
  assert.doesNotMatch(live, /draftProgressText/);  // tanpa teks kemajuan
  assert.match(live, /sedang menulis lamaranmu/);  // teks sedang menulis
});

// Coba lagi dan penutupan jendela tetap bekerja seperti sebelumnya.
test("Coba lagi dan penutupan jendela tetap bekerja seperti sebelumnya", () => {
  const src = read("../src/components/AIApplyModal.tsx");  // baca source modal
  // galat draf tampil dengan tombol Coba lagi yang memanggil generate lagi
  const retry = src.slice(src.indexOf(") : error && !application ? ("), src.indexOf(") : existing.state === \"checking\""));  // potong tampilan galat
  assert.match(retry, /role="alert"/);  // peran alert
  assert.match(retry, /onClick=\{generate\}/);  // tombol memanggil generate
  assert.match(retry, /Coba lagi/);  // teks Coba lagi
  // generating selalu dikembalikan ke false, juga saat gagal
  const fn = src.slice(src.indexOf("const generate = async"), src.indexOf("// Free preview-style regeneration"));  // potong fungsi generate
  assert.match(fn, /finally \{\s*inFlight\.current\.generate = false;\s*setGenerating\(false\)/);  // generating kembali false saat selesai
  assert.match(fn, /setError\(describeError\(err, "Draf belum bisa dibuat\. Coba lagi\."\)\)/);  // pesan galat
  // menutup jendela tidak dikaitkan dengan state generating
  assert.match(src, /<Dialog open onOpenChange=\{\(open\) => \{ if \(!open\) onClose\(\); \}\}>/);  // menutup jendela tidak terkait generating
});

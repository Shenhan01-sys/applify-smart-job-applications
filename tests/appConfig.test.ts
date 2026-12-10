// TES konfigurasi alamat API frontend (resolveApiBaseUrl, flagOn, ApiConfigError) dan larangan data palsu di automationApi.
// Menguji: src/lib/appConfig.ts, src/lib/apiErrors.ts, dan teks src/services/automationApi.ts. Jenis: unit + pembacaan teks.
// Cara jalan: `node --test tests/appConfig.test.ts`. Konsep: variabel env Vite (VITE_API_URL) ditentukan saat build.
// Padanan Laravel: tes config('app.url') dan helper env(); produksi tanpa URL harus gagal terang-terangan, bukan diam-diam ke host lokal.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source
// Fungsi penentu alamat API, nilai bawaan dev, flag, dan kelas galat konfigurasi.
import { ApiConfigError, DEV_API_URL, flagOn, resolveApiBaseUrl } from "../src/lib/appConfig.ts";
// Penerjemah galat menjadi teks pengguna.
import { describeApiError } from "../src/lib/apiErrors.ts";

// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Yang dijamin: VITE_API_URL yang diisi selalu dipakai, garis miring di ujung dibuang.
test("VITE_API_URL yang diisi selalu dipakai, garis miring di ujung dibuang", () => {
  assert.equal(resolveApiBaseUrl({ VITE_API_URL: "https://api.applify.test/", DEV: false }), "https://api.applify.test"); // garis miring akhir dibuang
  assert.equal(resolveApiBaseUrl({ VITE_API_URL: " https://api.applify.test ", DEV: true }), "https://api.applify.test"); // spasi di tepi dipangkas
});

// Yang dijamin: tanpa VITE_API_URL, host lokal hanya dipakai di mode dev; build produksi menghasilkan null (galat konfigurasi).
test("tanpa VITE_API_URL: localhost hanya di mode dev, build produksi menghasilkan null (galat konfigurasi)", () => {
  assert.equal(resolveApiBaseUrl({ DEV: true }), DEV_API_URL); // mode dev tanpa env: alamat dev bawaan
  assert.equal(resolveApiBaseUrl({ VITE_API_URL: "", DEV: true }), DEV_API_URL); // env kosong di dev: sama
  assert.equal(resolveApiBaseUrl({ DEV: false }), null); // produksi tanpa env: null
  assert.equal(resolveApiBaseUrl({ VITE_API_URL: "   ", DEV: false }), null); // env hanya spasi di produksi: null
  assert.equal(resolveApiBaseUrl({}), null); // objek kosong: null
});

// Yang dijamin: galat konfigurasi dijelaskan ke pengguna dalam bahasa Indonesia tanpa menyebut alamat teknis.
test("ApiConfigError dijelaskan ke pengguna dalam bahasa Indonesia, tanpa menyebut localhost", () => {
  const msg = describeApiError(new ApiConfigError(), "Gagal"); // buat pesan dari galat konfigurasi
  assert.match(msg, /Alamat server Applify belum diatur/); // menyebut alamat server belum diatur
  assert.match(msg, /Hubungi pengelola/); // menyarankan menghubungi pengelola
  assert.doesNotMatch(msg, /localhost/); // tidak membocorkan alamat host lokal
});

// Yang dijamin: flagOn hanya menganggap string persis "true" sebagai hidup.
test("flagOn hanya menganggap string persis 'true'", () => {
  assert.equal(flagOn("true"), true); // "true" hidup
  for (const v of [undefined, "", "TRUE", "1", "false"]) assert.equal(flagOn(v), false); // selain itu mati (kosong, huruf besar, "1", "false")
});

// Yang dijamin: data contoh hanya lewat mode demo; galat GET tidak lagi diganti data palsu.
test("automationApi: data contoh hanya lewat mode demo, galat GET tidak lagi diganti data palsu", () => {
  const src = read("../src/services/automationApi.ts"); // baca source automationApi
  assert.doesNotMatch(src, /localhost:4000/); // alamat host lokal bawaan sudah dihapus dari service
  assert.doesNotMatch(src, /canFallback|using fallback data/); // cadangan data palsu sudah dihapus
  // mockFn hanya dijalankan di dalam cabang isMockMode()
  const body = src.slice(src.indexOf("async function apiFetch"), src.indexOf("export interface AutomationSettings")); // ambil badan fungsi apiFetch
  assert.match(body, /if \(isMockMode\(\) && mockFn\)/); // mockFn hanya dijalankan di dalam cabang mode demo
  assert.equal((body.match(/mockFn\(\)/g) ?? []).length, 1); // mockFn() dipanggil tepat satu kali
  assert.doesNotMatch(body, /catch/); // tidak ada catch yang menelan galat jadi data palsu
});

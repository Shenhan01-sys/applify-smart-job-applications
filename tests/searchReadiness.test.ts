// Menguji bahan pencarian lowongan: src/lib/searchReadiness.ts (petunjuk bila kata kunci dan jabatan kosong), apiErrors.ts (pesan galat 400),
// serta teks pemindai, layanan, route backend, dan hook. Jenis: unit + pembaca teks lintas repo. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk FormRequest validation message + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { ApiError, KEYWORDS_REQUIRED_MESSAGE, describeApiError } from "../src/lib/apiErrors.ts";  // kelas galat API, pesan kata kunci wajib, penerjemah galat
import {  // teks petunjuk dan penentu bahan kosong
  SEARCH_INPUT_HINT_PROFILE_LINK,
  SEARCH_INPUT_HINT_SETTINGS_LINK,
  SEARCH_INPUT_HINT_TEXT,
  searchInputMissing,
} from "../src/lib/searchReadiness.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Petunjuk pencarian hanya bila tidak ada kata kunci tersimpan dan tidak ada jabatan.
test("petunjuk pencarian hanya bila tidak ada kata kunci tersimpan dan tidak ada jabatan", () => {
  assert.equal(searchInputMissing({}), true);  // semua kosong: petunjuk muncul
  assert.equal(searchInputMissing({ searchKeywords: [], currentTitle: "" }), true);
  assert.equal(searchInputMissing({ searchKeywords: ["", "  "], currentTitle: "   " }), true);  // kata kunci hanya spasi
  assert.equal(searchInputMissing({ searchKeywords: null, currentTitle: null }), true);
  assert.equal(searchInputMissing({ searchKeywords: ["Data Analyst"], currentTitle: "" }), false);  // ada kata kunci: tanpa petunjuk
  assert.equal(searchInputMissing({ searchKeywords: [], currentTitle: "Staf Marketing" }), false);  // ada jabatan: tanpa petunjuk
  assert.equal(searchInputMissing({ searchKeywords: "bukan daftar", currentTitle: "" }), true);  // bukan daftar: dianggap kosong
});

// Galat 400 keywords_required dari backend menjadi arahan Indonesia, bukan teks server.
test("400 keywords_required dari backend menjadi arahan Indonesia, bukan teks server", () => {
  const err = new ApiError(400, JSON.stringify({ error: "Kata kunci pencarian belum ada. Isi jabatan di profil atau kata kunci di Pengaturan Otomasi, lalu coba lagi.", code: "keywords_required" }));  // galat dari backend
  const msg = describeApiError(err, "Gagal mencari lowongan.");  // terjemahkan
  assert.equal(msg, KEYWORDS_REQUIRED_MESSAGE);  // pesan baku
  assert.match(msg, /Pengaturan Agen/);  // menyebut Pengaturan Agen
  assert.match(msg, /Profil Saya/);  // dan Profil Saya
  assert.doesNotMatch(msg, /Otomasi/);  // tanpa istilah teknis
});

// Kontrak backend: pencarian tanpa bahan menjawab 400 dengan kode keywords_required.
test("kontrak backend: pencarian tanpa bahan menjawab 400 dengan kode keywords_required", () => {
  const route = read("../../backend/api/routes/automation.ts");  // baca route backend
  assert.match(route, /SearchInputError/);  // ada kelas galat input
  assert.match(route, /code: err\.code/);  // kode dikirim ke klien
  assert.match(read("../../backend/services/automation.service.ts"), /'keywords_required'/);  // service melempar kode itu
});

// Pemindai: petunjuk sebelum mencari, tautan ke Pengaturan Agen dan Profil, penyebab galat ditampilkan.
test("pemindai: petunjuk sebelum mencari, tautan ke Pengaturan Agen dan Profil, dan penyebab galat dari backend ditampilkan", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(scanner, /loadSearchReadiness\(\)/);  // memuat kesiapan pencarian
  assert.match(scanner, /data-testid="search-input-hint"/);  // petunjuk punya penanda tes
  assert.match(scanner, /to="\/automation-settings"/);  // tautan Pengaturan Agen
  assert.match(scanner, /to="\/profile"/);  // tautan Profil
  assert.match(scanner, /searched\.code === 'keywords_required'\) setInputMissing\(true\)/);  // kode keywords_required menandai bahan kosong
  assert.match(scanner, /settleStage\(searched\.message \?\? /);
  // petunjuk tampil di atas daftar situs, sebelum tombol mencari dipakai
  assert.ok(scanner.indexOf('data-testid="search-input-hint"') < scanner.indexOf("Pilih situs lowongan:"));  // petunjuk di atas daftar situs
  // pencarian tidak diblokir: backend masih bisa memakai skill profil
  assert.doesNotMatch(scanner, /disabled=\{[^}]*inputMissing/);  // pencarian tidak diblokir

  const hook = read("../src/hooks/useAutomation.ts");  // baca hook
  assert.match(hook, /failed: true, message, code: parseApiError\(error\)\.code/);  // hook meneruskan kode galat

  for (const text of [SEARCH_INPUT_HINT_TEXT, SEARCH_INPUT_HINT_SETTINGS_LINK, SEARCH_INPUT_HINT_PROFILE_LINK]) {  // teks petunjuk tidak teknis
    assert.doesNotMatch(text, /administrator|env|keywords|API/i);
  }
});

// Layanan pembaca bahan: memakai sesi pengguna sendiri; gagal baca berarti petunjuk tidak muncul.
test("layanan pembaca bahan pencarian: sesi pengguna sendiri, gagal baca berarti petunjuk tidak muncul", () => {
  const service = read("../src/services/searchReadinessService.ts");  // baca source layanan
  assert.match(service, /from\("profiles"\)\.select\("current_title"\)\.eq\("id", user\.id\)/);  // baca jabatan dari tabel profiles milik sendiri
  assert.match(service, /automationApi\.getSettings\(\)/);  // baca pengaturan lewat API
  assert.match(service, /catch \{\s*return unknown;/);  // gagal: kembalikan unknown
  // hanya membaca: tidak ada tulis ke database
  assert.doesNotMatch(service, /\.(insert|update|upsert|delete)\(/);  // hanya membaca
});

// Menguji src/lib/scanKeywords.ts (menampilkan kata kunci yang dipakai pencarian lowongan dan asalnya: ketikan, Pengaturan Agen, atau profil),
// plus teks useAutomation.ts, AIJobScanner.tsx, searchReadinessService.ts, dan kontrak backend. Jenis: unit + pembaca teks lintas repo.
// Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk DTO hasil pencarian + assertStringContainsString.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // teks catatan, penentu, normalisasi, baris, asal
  SCAN_KEYWORDS_CHANGE_NOTE,
  hasSavedKeywords,
  normalizeSearchQuery,
  scanKeywordsLine,
  scanKeywordsSource,
} from "../src/lib/scanKeywords.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// UAT-063 (4 Desember 2026): "Cari lowongan baru" dengan kolom kata kunci kosong memakai kata kunci turunan profil, tetapi
// layar tidak menyebutnya, jadi hasil Golang, Footwear, dan PHP tidak bisa dijelaskan pengguna. Backend sudah menjawab
// `query` (objek { keywords, location, platforms }); fixture di bawah memakai bentuk itu.
//
// Kueri turunan profil di fixture adalah keluaran deriveKeywordsFromProfile backend yang dijalankan sungguhan (tsx, 4 Des 2026):
//  - jabatan "Quality Assurance Intern" + skill Selenium 4, "SQL Dasar" 4, Golang 3, PHP 3, Communication 5
//    -> "Quality Assurance Intern Selenium SQL Golang"
//  - jabatan kosong, pengalaman terbaru "Footwear Designer", skill Golang 4 -> "Footwear Designer Golang"
const PROFILE_QUERY = { keywords: "Quality Assurance Intern Selenium SQL Golang", location: "Indonesia, Remote", platforms: ["dealls", "greenhouse"] };  // kueri turunan profil (contoh dari backend)
const FOOTWEAR_QUERY = { keywords: "Footwear Designer Golang", location: "any", platforms: ["greenhouse"] };  // kueri dari jabatan lama + skill

// Bentuk query backend (objek) dibaca, kata kunci di-trim.
test("normalizeSearchQuery: bentuk query backend (objek) dibaca, kata kunci di-trim", () => {
  assert.deepEqual(normalizeSearchQuery(PROFILE_QUERY), PROFILE_QUERY);  // kueri profil dibaca apa adanya
  assert.deepEqual(normalizeSearchQuery(FOOTWEAR_QUERY), FOOTWEAR_QUERY);  // kueri lain juga
  assert.equal(normalizeSearchQuery({ ...PROFILE_QUERY, keywords: "  QA intern \n" })?.keywords, "QA intern");  // spasi dan baris baru dibuang
  // Dari jawaban POST /api/automation/search utuh: query ada di tingkat atas, di samping jobs, hints, dan stats.
  const response = { jobs: [], total: 0, results: [], stats: [], hints: [], ingest: null, query: PROFILE_QUERY, durationMs: 1200 };  // jawaban POST utuh
  assert.equal(normalizeSearchQuery(response.query)?.keywords, "Quality Assurance Intern Selenium SQL Golang");  // query diambil dari tingkat atas
});

// Jawaban lama, string polos, kata kunci kosong, dan bentuk salah menghasilkan null.
test("normalizeSearchQuery: jawaban lama, string polos, kata kunci kosong, dan bentuk salah menghasilkan null (baris tidak tampil)", () => {
  for (const raw of [undefined, null, "", "QA intern", 5, true, [], ["QA intern"], {}]) assert.equal(normalizeSearchQuery(raw), null);  // berbagai nilai salah
  assert.equal(normalizeSearchQuery({ keywords: "" }), null);  // kata kunci kosong
  assert.equal(normalizeSearchQuery({ keywords: "   " }), null);  // hanya spasi
  assert.equal(normalizeSearchQuery({ keywords: 7 }), null);  // bukan teks
  assert.equal(normalizeSearchQuery({ keywords: ["QA", "intern"] }), null);  // array
  // location dan platforms yang rusak tidak membuang kata kunci yang sah.
  assert.deepEqual(normalizeSearchQuery({ keywords: "QA", location: 3, platforms: ["dealls", 4, null] }), { keywords: "QA", location: "", platforms: ["dealls"] });  // lokasi dan platform rusak tidak membuang kata kunci sah
  assert.deepEqual(normalizeSearchQuery({ keywords: "QA", platforms: "dealls" }), { keywords: "QA", location: "", platforms: [] });  // platform bukan daftar
});

// Hanya daftar teks yang berisi dianggap kata kunci tersimpan.
test("hasSavedKeywords: hanya daftar teks yang berisi dianggap kata kunci tersimpan", () => {
  assert.equal(hasSavedKeywords(["Golang"]), true);  // satu kata kunci
  assert.equal(hasSavedKeywords(["", "  ", "PHP"]), true);  // campuran kosong dan isi
  for (const raw of [undefined, null, [], [""], ["  "], [1, null], "Golang", { 0: "Golang" }]) assert.equal(hasSavedKeywords(raw), false);  // bentuk lain: tidak
});

// Asal kata kunci: ketikan menang, lalu Pengaturan Agen, lalu profil.
test("scanKeywordsSource: ketikan pengguna menang, lalu Pengaturan Agen, lalu profil (urutan sama dengan backend)", () => {
  assert.equal(scanKeywordsSource(true, false), "typed");  // ketikan
  assert.equal(scanKeywordsSource(true, true), "typed");  // ketikan walau ada pengaturan
  assert.equal(scanKeywordsSource(false, true), "settings");  // pengaturan
  assert.equal(scanKeywordsSource(false, false), "profile");  // profil
});

// Teks persis yang tampil untuk tiap asal kata kunci.
test("scanKeywordsLine: teks persis yang tampil untuk tiap asal kata kunci", () => {
  assert.equal(scanKeywordsLine("profile", PROFILE_QUERY.keywords), "Kata kunci dari profilmu: Quality Assurance Intern Selenium SQL Golang");  // dari profil
  assert.equal(scanKeywordsLine("profile", FOOTWEAR_QUERY.keywords), "Kata kunci dari profilmu: Footwear Designer Golang");  // dari profil lain
  assert.equal(scanKeywordsLine("typed", "QA intern"), "Kata kunci: QA intern");  // dari ketikan
  assert.equal(scanKeywordsLine("settings", "React Node"), "Kata kunci dari Pengaturan Agen: React Node");  // dari pengaturan
  assert.equal(SCAN_KEYWORDS_CHANGE_NOTE, "Isi kolom kata kunci di atas bila hasilnya kurang cocok.");  // catatan tambahan
  // Karakter khusus lewat apa adanya sebagai teks; React yang meloloskannya saat dirender (tanpa dangerouslySetInnerHTML).
  assert.equal(scanKeywordsLine("typed", "<img src=x onerror=alert(1)> & \"QA\""), "Kata kunci: <img src=x onerror=alert(1)> & \"QA\"");  // karakter khusus lewat apa adanya sebagai teks
});

// Kontrak backend: query adalah objek keywords, location, platforms dan dijawab route search apa adanya.
test("kontrak backend: query adalah objek { keywords, location, platforms } dan dijawab route /search apa adanya", () => {
  const agg = read("../../backend/services/job-aggregation.service.ts");  // baca service agregasi
  assert.match(agg, /query: \{ keywords: string; location: string; platforms: string\[\] \}/);  // tipe query
  assert.match(agg, /query: \{ keywords, location: locFilter \|\| 'any', platforms \}/);  // bentuk jawaban
  // keywords sudah di-trim di backend; kosong tidak mungkin lolos ke jawaban sukses (400 keywords_required).
  assert.match(agg, /const keywords = \(params\.keywords \?\? ''\)\.trim\(\)/);  // kata kunci di-trim di backend
  assert.match(read("../../backend/services/automation.service.ts"), /if \(!keywords\) throw new SearchInputError\(KEYWORDS_REQUIRED_MESSAGE, 'keywords_required'\)/);  // kosong ditolak
  assert.match(read("../../backend/api/routes/automation.ts"), /query: result\.query,/);  // route meneruskan query
});

// Hook pencarian meneruskan query backend; null bila gagal atau dibatalkan.
test("useJobSearch.searchJobs meneruskan query backend, dan null pada jawaban gagal dan dibatalkan", () => {
  const hook = read("../src/hooks/useAutomation.ts");  // baca hook
  assert.match(hook, /import \{ normalizeSearchQuery, type SearchQueryUsed \} from '@\/lib\/scanKeywords'/);  // impor normalisasi
  assert.match(hook, /const query = normalizeSearchQuery\(data\?\.query\)/);  // normalisasi dari data
  assert.match(hook, /query: SearchQueryUsed \| null; failed\?: boolean;/);  // tipe hasil memuat query
  assert.match(hook, /stats: sourceStats, query \}/);  // hasil memuat query
  assert.equal((hook.match(/stats: \[\], query: null, (?:cancelled|failed): true/g) ?? []).length, 2, "dibatalkan dan gagal");  // dua jalur gagal dan batal membawa null
  // STATUS ditandai di atas blok yang diubah.
  // Penanda boleh berstatus DIPERBAIKI atau SELESAI (dinaikkan sesudah E2E 4 Des 2026).
  assert.match(hook, /\/\/ STATUS UAT-063: (?:DIPERBAIKI 2026-12-04|SELESAI)[^\n]*\n[^\n]*\n[^\n]*\n\s*const query = /);  // penanda status tetap ada
});

// Pemindai: kata kunci dikosongkan saat mulai, diisi dari query backend, tampil sebagai teks polos.
test("AIJobScanner: kata kunci dikosongkan saat mulai, diisi dari query backend, dan tampil sebagai teks polos dengan data-testid scan-keywords", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(scanner, /setHints\(\[\]\)\s*\n\s*setUsedKeywords\(null\)/);  // dikosongkan saat mulai
  // Asal dihitung dari isian saat pencarian dimulai (kw), bukan dari kolom saat jawaban datang.
  assert.match(scanner, /setUsedKeywords\(searched\.query \? \{ keywords: searched\.query\.keywords, source: scanKeywordsSource\(kw !== '', savedKeywords\) \} : null\)/);  // asal dihitung dari isian saat mulai
  assert.match(scanner, /setSavedKeywords\(readiness\.savedKeywords\)/);  // kata kunci tersimpan dari kesiapan pencarian
  assert.match(scanner, /\{!isScanning && usedKeywords && \(/);  // tampil hanya bila tidak sedang memindai
  assert.match(scanner, /<p data-testid="scan-keywords"[^>]*>\s*\{scanKeywordsLine\(usedKeywords\.source, usedKeywords\.keywords\)\}\s*<\/p>/);  // baris kata kunci memakai scanKeywordsLine
  assert.match(scanner, /usedKeywords\.source !== 'typed' && \(\s*<p data-testid="scan-keywords-note"[^>]*>\s*\{SCAN_KEYWORDS_CHANGE_NOTE\}/);  // catatan hanya bila bukan ketikan
  // Teks polos: tidak ada HTML mentah di komponen.
  assert.doesNotMatch(scanner, /dangerouslySetInnerHTML/);  // tanpa HTML mentah
  // Barisnya di bawah log tahap dan di atas kotak petunjuk backend (blok UAT-022 yang beku tidak disentuh).
  assert.ok(scanner.indexOf('data-testid="scan-keywords"') > scanner.indexOf("Scan stages log"));  // di bawah log tahap
  assert.ok(scanner.indexOf('data-testid="scan-keywords"') < scanner.indexOf('data-testid="search-hints"'));  // di atas kotak petunjuk backend
  // STATUS ditandai di atas tiap blok yang diubah (state, pengisian, tampilan).
  assert.equal((scanner.match(/STATUS UAT-063: (?:DIPERBAIKI 2026-12-04|SELESAI) \| unit\+integrasi LOLOS \(tests\/scanKeywordsUat063\.test\.ts\) \| E2E (?:BELUM|LOLOS)/g) ?? []).length, 3);
});

// Kesiapan pencarian: savedKeywords dibaca dari search_keywords Pengaturan Agen.
test("pembacaan kesiapan pencarian: savedKeywords dibaca dari search_keywords Pengaturan Agen lewat hasSavedKeywords", () => {
  const svc = read("../src/services/searchReadinessService.ts");  // baca source layanan
  assert.match(svc, /const savedKeywords = hasSavedKeywords\(settings\?\.search_keywords\)/);  // kata kunci tersimpan dari pengaturan
  assert.match(svc, /return \{ inputMissing: false, savedLocation, savedKeywords \}/);  // hasil siap
  assert.match(svc, /const unknown: SearchReadiness = \{ inputMissing: false, savedLocation: "", savedKeywords: false \}/);  // hasil tidak diketahui
});

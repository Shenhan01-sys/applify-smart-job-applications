import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SCAN_KEYWORDS_CHANGE_NOTE,
  hasSavedKeywords,
  normalizeSearchQuery,
  scanKeywordsLine,
  scanKeywordsSource,
} from "../src/lib/scanKeywords.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// UAT-063 (4 Desember 2026): "Cari lowongan baru" dengan kolom kata kunci kosong memakai kata kunci turunan profil, tetapi
// layar tidak menyebutnya, jadi hasil Golang, Footwear, dan PHP tidak bisa dijelaskan pengguna. Backend sudah menjawab
// `query` (objek { keywords, location, platforms }); fixture di bawah memakai bentuk itu.
//
// Kueri turunan profil di fixture adalah keluaran deriveKeywordsFromProfile backend yang dijalankan sungguhan (tsx, 4 Des 2026):
//  - jabatan "Quality Assurance Intern" + skill Selenium 4, "SQL Dasar" 4, Golang 3, PHP 3, Communication 5
//    -> "Quality Assurance Intern Selenium SQL Golang"
//  - jabatan kosong, pengalaman terbaru "Footwear Designer", skill Golang 4 -> "Footwear Designer Golang"
const PROFILE_QUERY = { keywords: "Quality Assurance Intern Selenium SQL Golang", location: "Indonesia, Remote", platforms: ["dealls", "greenhouse"] };
const FOOTWEAR_QUERY = { keywords: "Footwear Designer Golang", location: "any", platforms: ["greenhouse"] };

test("normalizeSearchQuery: bentuk query backend (objek) dibaca, kata kunci di-trim", () => {
  assert.deepEqual(normalizeSearchQuery(PROFILE_QUERY), PROFILE_QUERY);
  assert.deepEqual(normalizeSearchQuery(FOOTWEAR_QUERY), FOOTWEAR_QUERY);
  assert.equal(normalizeSearchQuery({ ...PROFILE_QUERY, keywords: "  QA intern \n" })?.keywords, "QA intern");
  // Dari jawaban POST /api/automation/search utuh: query ada di tingkat atas, di samping jobs, hints, dan stats.
  const response = { jobs: [], total: 0, results: [], stats: [], hints: [], ingest: null, query: PROFILE_QUERY, durationMs: 1200 };
  assert.equal(normalizeSearchQuery(response.query)?.keywords, "Quality Assurance Intern Selenium SQL Golang");
});

test("normalizeSearchQuery: jawaban lama, string polos, kata kunci kosong, dan bentuk salah menghasilkan null (baris tidak tampil)", () => {
  for (const raw of [undefined, null, "", "QA intern", 5, true, [], ["QA intern"], {}]) assert.equal(normalizeSearchQuery(raw), null);
  assert.equal(normalizeSearchQuery({ keywords: "" }), null);
  assert.equal(normalizeSearchQuery({ keywords: "   " }), null);
  assert.equal(normalizeSearchQuery({ keywords: 7 }), null);
  assert.equal(normalizeSearchQuery({ keywords: ["QA", "intern"] }), null);
  // location dan platforms yang rusak tidak membuang kata kunci yang sah.
  assert.deepEqual(normalizeSearchQuery({ keywords: "QA", location: 3, platforms: ["dealls", 4, null] }), { keywords: "QA", location: "", platforms: ["dealls"] });
  assert.deepEqual(normalizeSearchQuery({ keywords: "QA", platforms: "dealls" }), { keywords: "QA", location: "", platforms: [] });
});

test("hasSavedKeywords: hanya daftar teks yang berisi dianggap kata kunci tersimpan", () => {
  assert.equal(hasSavedKeywords(["Golang"]), true);
  assert.equal(hasSavedKeywords(["", "  ", "PHP"]), true);
  for (const raw of [undefined, null, [], [""], ["  "], [1, null], "Golang", { 0: "Golang" }]) assert.equal(hasSavedKeywords(raw), false);
});

test("scanKeywordsSource: ketikan pengguna menang, lalu Pengaturan Agen, lalu profil (urutan sama dengan backend)", () => {
  assert.equal(scanKeywordsSource(true, false), "typed");
  assert.equal(scanKeywordsSource(true, true), "typed");
  assert.equal(scanKeywordsSource(false, true), "settings");
  assert.equal(scanKeywordsSource(false, false), "profile");
});

test("scanKeywordsLine: teks persis yang tampil untuk tiap asal kata kunci", () => {
  assert.equal(scanKeywordsLine("profile", PROFILE_QUERY.keywords), "Kata kunci dari profilmu: Quality Assurance Intern Selenium SQL Golang");
  assert.equal(scanKeywordsLine("profile", FOOTWEAR_QUERY.keywords), "Kata kunci dari profilmu: Footwear Designer Golang");
  assert.equal(scanKeywordsLine("typed", "QA intern"), "Kata kunci: QA intern");
  assert.equal(scanKeywordsLine("settings", "React Node"), "Kata kunci dari Pengaturan Agen: React Node");
  assert.equal(SCAN_KEYWORDS_CHANGE_NOTE, "Isi kolom kata kunci di atas bila hasilnya kurang cocok.");
  // Karakter khusus lewat apa adanya sebagai teks; React yang meloloskannya saat dirender (tanpa dangerouslySetInnerHTML).
  assert.equal(scanKeywordsLine("typed", "<img src=x onerror=alert(1)> & \"QA\""), "Kata kunci: <img src=x onerror=alert(1)> & \"QA\"");
});

test("kontrak backend: query adalah objek { keywords, location, platforms } dan dijawab route /search apa adanya", () => {
  const agg = read("../../backend/services/job-aggregation.service.ts");
  assert.match(agg, /query: \{ keywords: string; location: string; platforms: string\[\] \}/);
  assert.match(agg, /query: \{ keywords, location: locFilter \|\| 'any', platforms \}/);
  // keywords sudah di-trim di backend; kosong tidak mungkin lolos ke jawaban sukses (400 keywords_required).
  assert.match(agg, /const keywords = \(params\.keywords \?\? ''\)\.trim\(\)/);
  assert.match(read("../../backend/services/automation.service.ts"), /if \(!keywords\) throw new SearchInputError\(KEYWORDS_REQUIRED_MESSAGE, 'keywords_required'\)/);
  assert.match(read("../../backend/api/routes/automation.ts"), /query: result\.query,/);
});

test("useJobSearch.searchJobs meneruskan query backend, dan null pada jawaban gagal dan dibatalkan", () => {
  const hook = read("../src/hooks/useAutomation.ts");
  assert.match(hook, /import \{ normalizeSearchQuery, type SearchQueryUsed \} from '@\/lib\/scanKeywords'/);
  assert.match(hook, /const query = normalizeSearchQuery\(data\?\.query\)/);
  assert.match(hook, /query: SearchQueryUsed \| null; failed\?: boolean;/);
  assert.match(hook, /stats: sourceStats, query \}/);
  assert.equal((hook.match(/stats: \[\], query: null, (?:cancelled|failed): true/g) ?? []).length, 2, "dibatalkan dan gagal");
  // STATUS ditandai di atas blok yang diubah.
  // Penanda boleh berstatus DIPERBAIKI atau SELESAI (dinaikkan sesudah E2E 4 Des 2026).
  assert.match(hook, /\/\/ STATUS UAT-063: (?:DIPERBAIKI 2026-12-04|SELESAI)[^\n]*\n[^\n]*\n[^\n]*\n\s*const query = /);
});

test("AIJobScanner: kata kunci dikosongkan saat mulai, diisi dari query backend, dan tampil sebagai teks polos dengan data-testid scan-keywords", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");
  assert.match(scanner, /setHints\(\[\]\)\s*\n\s*setUsedKeywords\(null\)/);
  // Asal dihitung dari isian saat pencarian dimulai (kw), bukan dari kolom saat jawaban datang.
  assert.match(scanner, /setUsedKeywords\(searched\.query \? \{ keywords: searched\.query\.keywords, source: scanKeywordsSource\(kw !== '', savedKeywords\) \} : null\)/);
  assert.match(scanner, /setSavedKeywords\(readiness\.savedKeywords\)/);
  assert.match(scanner, /\{!isScanning && usedKeywords && \(/);
  assert.match(scanner, /<p data-testid="scan-keywords"[^>]*>\s*\{scanKeywordsLine\(usedKeywords\.source, usedKeywords\.keywords\)\}\s*<\/p>/);
  assert.match(scanner, /usedKeywords\.source !== 'typed' && \(\s*<p data-testid="scan-keywords-note"[^>]*>\s*\{SCAN_KEYWORDS_CHANGE_NOTE\}/);
  // Teks polos: tidak ada HTML mentah di komponen.
  assert.doesNotMatch(scanner, /dangerouslySetInnerHTML/);
  // Barisnya di bawah log tahap dan di atas kotak petunjuk backend (blok UAT-022 yang beku tidak disentuh).
  assert.ok(scanner.indexOf('data-testid="scan-keywords"') > scanner.indexOf("Scan stages log"));
  assert.ok(scanner.indexOf('data-testid="scan-keywords"') < scanner.indexOf('data-testid="search-hints"'));
  // STATUS ditandai di atas tiap blok yang diubah (state, pengisian, tampilan).
  assert.equal((scanner.match(/STATUS UAT-063: (?:DIPERBAIKI 2026-12-04|SELESAI) \| unit\+integrasi LOLOS \(tests\/scanKeywordsUat063\.test\.ts\) \| E2E (?:BELUM|LOLOS)/g) ?? []).length, 3);
});

test("pembacaan kesiapan pencarian: savedKeywords dibaca dari search_keywords Pengaturan Agen lewat hasSavedKeywords", () => {
  const svc = read("../src/services/searchReadinessService.ts");
  assert.match(svc, /const savedKeywords = hasSavedKeywords\(settings\?\.search_keywords\)/);
  assert.match(svc, /return \{ inputMissing: false, savedLocation, savedKeywords \}/);
  assert.match(svc, /const unknown: SearchReadiness = \{ inputMissing: false, savedLocation: "", savedKeywords: false \}/);
});

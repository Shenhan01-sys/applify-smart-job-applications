// Menguji src/lib/jobCardData.ts (pembantu kartu lowongan: skor, daftar jsonb, radar, tanggal tayang, tautan aman) plus teks JobCard.tsx, jobs.tsx, AIApplyModal.tsx,
// dan Edge Function generate-application. Jenis: unit + pembaca teks lintas repo. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk helper/accessor + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { cleanStringList, listOrEmpty, postedDate, radarFromMatches, safeExternalHref, scoreOrNull } from "../src/lib/jobCardData.ts";  // pembantu yang dites

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Skor: hanya angka 0 sampai 100 yang dihitung; null, teks, NaN berarti belum diukur.
test("skor: hanya angka 0..100 yang dihitung; null, teks, NaN berarti belum diukur (bukan 0 dan bukan bawaan)", () => {
  assert.equal(scoreOrNull(85), 85);  // 85 tetap
  assert.equal(scoreOrNull("72"), 72);  // teks angka dibaca
  assert.equal(scoreOrNull(84.6), 85);  // dibulatkan
  assert.equal(scoreOrNull(150), 100);  // di atas 100 dipotong
  assert.equal(scoreOrNull(-3), 0);  // negatif jadi 0
  for (const v of [null, undefined, "", "abc", NaN, Infinity, {}, []]) assert.equal(scoreOrNull(v), null, String(v));  // nilai tak valid: null
});

// Daftar jsonb yang null atau salah bentuk menjadi daftar kosong, bukan galat.
test("daftar jsonb yang null atau salah bentuk menjadi daftar kosong, bukan galat .length atau .find", () => {
  assert.deepEqual(listOrEmpty(null), []);  // null
  assert.deepEqual(listOrEmpty(undefined), []);  // undefined
  assert.deepEqual(listOrEmpty("[1]"), []);  // string
  assert.deepEqual(listOrEmpty({ a: 1 }), []);  // objek
  assert.deepEqual(listOrEmpty(["a"]), ["a"]);  // daftar valid dipertahankan
});

// Radar: tanpa hasil pencocokan tidak ada grafik; sumbu tanpa data bernilai 0.
test("radar: tanpa hasil pencocokan tidak ada grafik; dengan hasil, sumbu tanpa data bernilai 0 (tidak ada angka karangan)", () => {
  assert.equal(radarFromMatches(undefined), null);  // undefined
  assert.equal(radarFromMatches(null), null);  // null
  assert.equal(radarFromMatches([]), null);  // daftar kosong
  assert.equal(radarFromMatches([{ level: 80 }]), null);  // tanpa nama skill
  const r = radarFromMatches([{ skill: "Backend Tech", level: 50, matched: false }, { skill: "Experience", level: 85 }]);  // dua sumbu terisi
  assert.deepEqual(r, [  // hasil: enam sumbu
    { name: "Tech", value: 50 },
    { name: "Exp", value: 85 },
    { name: "Edu", value: 0 },
    { name: "Soft", value: 0 },
    { name: "Lang", value: 0 },
    { name: "Tools", value: 0 },
  ]);
});

// Tanggal tayang: posted_at, lalu created_at, lalu tidak ada (bukan 1 Jan 1970).
test("tanggal tayang: posted_at, lalu created_at, lalu tidak ada (bukan 1 Jan 1970)", () => {
  assert.equal(postedDate({ posted_at: "2026-11-01T00:00:00.000Z" })?.toISOString(), "2026-11-01T00:00:00.000Z");  // posted_at dipakai
  assert.equal(postedDate({ posted_at: null, created_at: "2026-10-20T00:00:00.000Z" })?.toISOString(), "2026-10-20T00:00:00.000Z");  // jatuh ke created_at
  assert.equal(postedDate({ posted_at: "bukan tanggal", created_at: "2026-10-20T00:00:00.000Z" })?.toISOString(), "2026-10-20T00:00:00.000Z");  // posted_at rusak jatuh ke created_at
  assert.equal(postedDate({ posted_at: null, created_at: undefined }), null);  // tanpa keduanya: null
});

// skillGaps dari model: string, objek, duplikat, kosong, dan bentuk salah dirapikan.
test("skillGaps dari model: string, objek {skill}, duplikat, kosong, dan bentuk salah dibersihkan", () => {
  assert.deepEqual(cleanStringList(["SQL", " SQL ", "", "Docker", { skill: "Kubernetes" }, { message: "Bahasa Inggris" }, 5, null]), ["SQL", "Docker", "Kubernetes", "Bahasa Inggris"]);  // campuran dirapikan
  assert.deepEqual(cleanStringList(undefined), []);  // undefined: kosong
  assert.deepEqual(cleanStringList("SQL"), []);  // string tunggal: kosong
});

// ---- kabel antarmuka ----
// ---- kabel antarmuka ----

// Kolom jsonb opsional jobs tidak diasumsikan selalu terisi oleh kartu lowongan.
test("kolom jsonb opsional jobs tidak diasumsikan selalu terisi oleh kartu lowongan", () => {
  // BL-010 menyamakan schema.sql dengan production (skill_matches, skill_gaps, salary_benchmark ada sebagai jsonb default),
  // namun kartu lowongan tetap wajib memperlakukannya sebagai opsional/aman-null tanpa angka karangan.
  const sql = read("../../database/schema.sql");  // baca schema
  const jobs = /create table if not exists public\.jobs \(([\s\S]*?)\n\);/.exec(sql)![1];  // DDL tabel jobs
  for (const col of ["skill_matches", "skill_gaps", "salary_benchmark"]) assert.match(jobs, new RegExp(`\\n\\s{2}${col}\\s`), col);  // kolom jsonb ada di schema
  const card = read("../src/components/JobCard.tsx");  // baca source kartu
  assert.doesNotMatch(card, /job\.skill_matches\.find/);  // tidak memanggil find pada kolom yang bisa null
  assert.doesNotMatch(card, /job\.skill_gaps\.(length|map)/);  // dan length atau map gaps
  assert.doesNotMatch(card, /job\.ai_actions\.(map|length)/);  // dan aksi AI
  assert.doesNotMatch(card, /job\.requirements\.(length|slice)/);  // dan requirements
  assert.match(card, /radarFromMatches\(job\.skill_matches\)/);  // radar dibangun dari pembantu
  // tidak ada angka bawaan karangan lagi pada radar
  assert.doesNotMatch(card, /\|\| 70\b|\|\| 80\b|\|\| 90\b|\|\| 75\b|\|\| 85\b|\|\| 65\b/);  // tanpa angka bawaan karangan
});

// Contoh lowongan hanya di mode demo; tombol demo dan fungsi pembangkit sudah hilang.
test("Job Feed: contoh lowongan hanya di mode demo; tombol Generate Demo Jobs dan fungsi pembuatnya dihapus", () => {
  const page = read("../src/routes/jobs.tsx");  // baca source halaman
  assert.doesNotMatch(page, /generateMockJobs/);  // tanpa pembangkit mock
  assert.doesNotMatch(page, /Generate Demo Jobs/);  // tanpa tombol demo
  assert.doesNotMatch(page, /data\?\.length \? data : mockJobsData/);  // tanpa fallback ke data mock
  assert.equal((page.match(/mockSavedJobIds/g) ?? []).length, 2); // impor + cabang mode demo
  assert.doesNotMatch(page, /setUserTier\(mockSubscription[^;]*\);\s*\n\s*setRemainingQuota/);
  assert.doesNotMatch(page, /catch \(err\) \{[^}]*mockSubscription/);
  // mockJobsData dipakai tepat satu kali di luar impor: cabang mode demo
  assert.equal((page.match(/mockJobsData/g) ?? []).length, 2);  // dua kemunculan
  assert.match(page, /if \(isMockMode\(\)\) \{\s*\n\s*setJobs\(mockJobsData as JobData\[\]\)/);  // cabang demo
});

// Label kuota memakai get_quota_status (draf per bulan), bukan kolom lama.
test("Job Feed: label kuota memakai get_quota_status (draf per bulan), bukan daily_apply_quota sebagai 'apply tersisa'", () => {
  const page = read("../src/routes/jobs.tsx");  // baca source halaman
  // Kuota dibaca lewat hook useSubscription, yang memanggil RPC get_quota_status.
  assert.match(page, /useSubscription\(\)/);  // memakai hook langganan
  assert.match(read("../src/hooks/useSubscription.ts"), /supabase\.rpc\("get_quota_status", \{ p_user_id: user\.id \}\)/);  // hook memanggil RPC kuota
  assert.match(page, /draf AI tersisa bulan ini/);  // teks draf tersisa
  assert.doesNotMatch(page, /apply tersisa/);  // tanpa teks lama
  assert.doesNotMatch(page, /select\("ai_model_tier, daily_apply_quota"\)/);  // tanpa kolom harian lama
});

// Modal draf menampilkan skillGaps dari respons Edge Function.
test("modal draf menampilkan skillGaps dari respons Edge Function (analysis.skillGaps), bukan kolom jobs.skill_gaps", () => {
  const svc = read("../src/services/aiApplicationService.ts");  // baca layanan
  assert.match(svc, /createDraftWithAnalysis/);  // ada fungsi draf
  assert.match(svc, /skillGaps: cleanStringList\(res\.analysis\?\.skillGaps\)/);  // skillGaps dibersihkan
  const modal = read("../src/components/AIApplyModal.tsx");  // baca modal
  assert.match(modal, /createDraftWithAnalysis\(\{ jobId, tone: "professional" \}\)/);  // modal memanggil layanan
  assert.match(modal, /setSkillGaps\(analysis\.skillGaps\)/);  // state skillGaps
  assert.match(modal, /Model tidak melaporkan kesenjangan skill/);  // teks tanpa kesenjangan
  const fn = read("../supabase/functions/generate-application/index.ts");  // baca Edge Function
  assert.match(fn, /skillGaps: parsed\.skillGaps \?\? \[\]/);  // fungsi mengembalikan skillGaps
  assert.match(fn, /return json\(\{ application: app, analysis: result, quota \}\)/);  // jawaban memuat analisis dan kuota
});

// Skor kecocokan per pengguna: null tampil tanda strip, 0 tampil 0 persen.
test("skor kecocokan per pengguna (lib/matchScore.ts): null tampil —, 0 tampil 0%, bukan jobs.match_score yang global", () => {
  // 0 (skor sah) tidak sama dengan null (belum ada dasar penilaian)
  assert.equal(scoreOrNull(0), 0);  // nol sah berbeda dari null
  assert.equal(scoreOrNull(null), null);  // null tetap null
  const card = read("../src/components/JobCard.tsx");  // baca source kartu
  assert.match(card, /value === null \? "—" : `\$\{value\}%`/);  // format tampil
  assert.match(card, /<CircularProgress\s+value=\{matchScore\}\s+label=\{JOB_LABELS\.card\.matchLabel\}/);  // lingkaran progres memakai skor
  assert.match(card, /const matchScore = match\?\.score \?\? null/);  // skor dari hasil kecocokan
  const modal = read("../src/components/AIApplyModal.tsx");  // baca source modal
  assert.match(modal, /const matchScore: number \| null = match\?\.score \?\? null/);  // skor modal
  assert.match(modal, /matchScore !== null \? `\$\{matchScore\}%` : "—"/);  // tampil persen atau strip
  assert.doesNotMatch(modal, /match_score \?\? 0|jobData\?\.match_score/);  // tanpa fallback nol
  // urutan akhir dari skor per pengguna di klien; kolom match_score global tidak dipakai mengurutkan
  const page = read("../src/routes/jobs.tsx");  // urutan di klien dari skor per pengguna
  assert.doesNotMatch(page, /\.order\("match_score"/);  // tanpa urut kolom global
  assert.match(page, /sortByMatch\(filteredJobs, orderScoreOf\)/);  // urut memakai skor per pengguna
  assert.match(page, /heldScores\.has\(job\.id\) \? \(heldScores\.get\(job\.id\) as number \| null\) : scoreOf\(job\)/);  // skor tertahan dipakai
  assert.match(page, /match=\{matchOf\(selectedJob\)\}/);  // kartu terpilih memakai kecocokan
  // backend: kolom jobs.match_score diisi skor deterministik atau null (dibaca, tidak diubah)
  assert.match(read("../../backend/services/job-ingest.service.ts"), /match_score/);  // backend mengisi match_score
});

// safeExternalHref hanya meloloskan http dan https; selain itu null.
test("BS-P1-02: safeExternalHref hanya meloloskan http dan https, selain itu null", () => {
  assert.equal(safeExternalHref("https://id.jobstreet.com/job/123"), "https://id.jobstreet.com/job/123");  // https lolos
  assert.equal(safeExternalHref("http://example.com/x?a=1"), "http://example.com/x?a=1");  // http lolos
  assert.equal(safeExternalHref("  https://example.com/lowongan  "), "https://example.com/lowongan");  // spasi dirapikan
  for (const bad of [  // alamat berbahaya dan salah bentuk
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "  javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com/x",
    "//example.com/x",
    "example.com/lowongan",
    "",
    "   ",
    null,
    undefined,
    42,
    {},
    `https://example.com/${"a".repeat(2100)}`,
  ]) {
    assert.equal(safeExternalHref(bad), null, String(bad));  // semuanya null
  }
});

// JobCard tidak lagi memasang external_url mentah ke href.
test("BS-P1-02: JobCard tidak lagi memasang external_url mentah ke href, dan tidak merender tautan bila tidak aman", () => {
  const card = read("../src/components/JobCard.tsx");  // baca source kartu
  assert.match(card, /const externalHref = safeExternalHref\(job\.external_url\)/);  // memakai alamat yang disaring
  assert.doesNotMatch(card, /href=\{job\.external_url\}/);  // tanpa href mentah
  assert.doesNotMatch(card, /\{job\.external_url && \(/);  // tanpa kondisi lama
  assert.equal((card.match(/href=\{externalHref\}/g) ?? []).length, 3);  // tiga tautan memakai alamat aman
  assert.equal((card.match(/\{externalHref && \(/g) ?? []).length, 3);  // tiga kondisi memakai alamat aman
});

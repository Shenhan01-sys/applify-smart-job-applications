// Menguji "kabel" impor profil dari PDF LinkedIn pada komponen React dan layanan (profile.tsx, LinkedInImportCard.tsx, automationApi.ts,
// linkedinImportService.ts) serta kontrak dengan backend dan skema basis data. Jenis: pembaca teks + kontrak lintas repo. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: assertStringContainsString pada Blade/controller + tes kontrak API.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";  // cek file ada dan baca isi
import { validateAchievement } from "../src/lib/linkedinImport.ts";  // validator baris penghargaan

// Pemeriksaan pengaitan impor PDF LinkedIn yang hidup di komponen React dan layanan (suite ini tanpa DOM, jadi
// membaca teks sumber seperti tes lain di folder ini). Logika murninya dites di linkedinImport.test.ts.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

const CARD = "../src/components/profile/LinkedInImportCard.tsx";  // lokasi kartu impor
const NEW_UI_FILES = [CARD, "../src/lib/linkedinImport.ts", "../src/services/linkedinImportService.ts"];  // berkas UI baru yang dicek tanda pisah panjang

// Halaman Profil: kartu impor dipasang, mengisi ulang data lewat getFullProfile sesudah impor.
test("Profil: kartu impor dipasang di halaman, mengisi ulang data lewat getFullProfile, dan dimatikan saat profil gagal dimuat", () => {
  const src = read("../src/routes/profile.tsx");  // baca source halaman
  assert.match(src, /import LinkedInImportCard(?:, \{ type LinkedInImportHandle \})? from "@\/components\/profile\/LinkedInImportCard"/);  // impor kartu
  assert.match(src, /<LinkedInImportCard\b[\s\S]*?userId=\{user\.id\}[\s\S]*?onImported=\{handleImported\}/);  // kartu menerima userId dan callback
  assert.match(src, /existing=\{\{ basic: formData, experiences: workExps, education: educations, certifications: certs, achievements, skills: userSkills \}\}/);  // data profil yang sudah ada dikirim untuk deteksi duplikat
  // profil yang gagal dimuat tidak boleh dipakai untuk mendeteksi duplikat
  assert.match(src, /disabledReason=\{loadError \?/);  // profil gagal dimuat menonaktifkan kartu
  // sesudah impor: data diambil ulang dari database, ketikan yang belum disimpan tidak tertimpa
  const handler = src.slice(src.indexOf("const handleImported"), src.indexOf("if (loading)"));  // potong handler sesudah impor
  assert.match(handler, /applyProfilePatch\(prev, result\.profilePatch\)/);  // patch profil diterapkan
  assert.match(handler, /profileService\.getFullProfile\(user!\.id\)/);  // data diambil ulang dari basis data
  assert.match(handler, /setWorkExps\(full\.workExperiences\)/);  // pengalaman kerja diisi ulang
  assert.match(handler, /setAchievements\(full\.achievements\)/, "daftar penghargaan ikut disegarkan agar duplikat impor berikutnya terdeteksi");  // penghargaan diisi ulang
  assert.match(handler, /setAchievements\(\(prev\) => \[\s*\.\.\.\(result\.created\.achievements as any\[\]\),\s*\.\.\.prev\.map\(/, "mode demo menambah baris di memori dan mengisi kolom kosong baris yang ada");
  assert.match(handler, /result\.filled\.achievements\.find\(\(f\) => f\.id === a\.id\)/);
  assert.match(handler, /setUserSkills\(full\.skills\)/);  // skill diisi ulang
  // daftar awal dan sesudah dimuat berasal dari profileService.getFullProfile (tabel achievements), bukan dikarang di halaman
  assert.match(src, /setAchievements\(full\.achievements\)/);
  assert.match(src, /useState<any\[\]>\(\(\) => \(isMockMode\(\) \? \[\.\.\.mockAchievements\] : \[\]\)\)/);  // state awal penghargaan
  assert.match(handler, /isMockMode\(\)/, "mode demo tidak menyentuh database");  // mode demo tidak menyentuh basis data
});

// Kartu impor: judul, petunjuk simpan ke PDF, pemilih hanya PDF, dialog pratinjau.
test("Kartu impor: judul, petunjuk Lainnya > Simpan ke PDF, pemilih hanya PDF, dialog Radix dengan centang per item", () => {
  const src = read(CARD);  // baca source kartu
  assert.match(src, /Impor dari PDF LinkedIn/);  // judul kartu
  assert.match(src, /LINKEDIN_PDF_HINT/);  // petunjuk
  assert.match(src, /type="file"/);  // input berkas
  assert.match(src, /accept="application\/pdf,\.pdf"/);  // hanya PDF
  assert.match(src, /from "@\/components\/ui\/dialog"/);  // dialog UI
  assert.match(src, /from "@\/components\/ui\/checkbox"/);  // kotak centang UI
  assert.match(src, /Tambahkan ke profil/);  // tombol Tambahkan ke profil
  assert.match(src, /Membaca PDF\.\.\./, "keadaan memuat");  // keadaan memuat
  assert.match(src, /role="alert"/, "galat diumumkan");  // galat diumumkan
  assert.match(src, /Sudah ada/);  // penanda sudah ada
  assert.match(src, /Pilih semua/);  // tombol Pilih semua
  for (const group of ["Profil dasar", "Pengalaman kerja", "Pendidikan", "Sertifikasi", "Penghargaan dan publikasi", "Skill dan bahasa"]) assert.match(src, new RegExp(group));
  // urutan grup di dialog: Sertifikasi, lalu Penghargaan dan publikasi, lalu Skill dan bahasa; kuncinya `achievements`
  assert.match(src, /\{ key: "certifications", title: "Sertifikasi" \},\s*\{ key: "achievements", title: "Penghargaan dan publikasi" \},\s*\{ key: "skills", title: "Skill dan bahasa" \}/);  // urutan grup di dialog
});

// Impor CV meminta consent (tidak tercentang) sebelum OCR dan meneruskan consent ke dua pintu.
test("impor CV meminta consent unchecked sebelum OCR dan meneruskan consent pada dua jalur unggah", () => {
  const card = read(CARD);  // source kartu
  const profile = read("../src/routes/profile.tsx");  // source halaman
  const api = read("../src/services/automationApi.ts");  // source API
  assert.match(card, /const \[aiConsent, setAiConsent\] = useState\(false\)/);  // consent awal false
  assert.match(card, /id="li-import-ai-consent"[\s\S]*?checked=\{aiConsent\}/);  // kotak centang consent
  assert.match(card, /disabled=\{reading \|\| blocked \|\| phase !== "idle" \|\| !aiConsent\}/);  // tombol mati tanpa consent
  assert.match(card, /if \(!consented\)[\s\S]*?Centang persetujuan/);  // pesan centang persetujuan
  assert.match(card, /importLinkedInPdf\(file, consented\)/);  // consent diteruskan ke API
  assert.match(profile, /id="resume-ai-consent"[\s\S]*?checked=\{aiConsent\}/);  // halaman: consent kartu CV
  assert.match(profile, /if \(eligible\.eligible && aiConsent\) onUploaded\?\.\(file, true\)/);  // hanya memicu bila layak dan setuju
  assert.match(profile, /startFromCv\(file, consented\)/);  // mulai dari CV dengan consent
  assert.match(api, /if \(!consented\) throw new ApiError\(400, JSON\.stringify\(\{ code: 'ai_consent_required' \}\)\)/);  // API menolak tanpa consent
  assert.match(api, /\.\.\.aiCvConsentHeaders\(consented\)/);  // API menambah header consent
});

// Kartu impor: tidak ada yang ditulis sebelum konfirmasi; penulisan hanya dari onConfirm.
test("Kartu impor: tidak ada yang ditulis sebelum konfirmasi; penulisan hanya dari onConfirm dengan item yang dicentang", () => {
  const src = read(CARD);  // baca source kartu
  assert.equal(src.match(/commitLinkedInImport\(/g)?.length, 1, "satu-satunya pemanggil penulisan");  // hanya satu pemanggil penulisan
  const pick = src.slice(src.indexOf("const runImport"), src.indexOf("const onConfirm"));  // potong bagian impor
  assert.doesNotMatch(pick, /commitLinkedInImport|profileService|upsert|onImported/);  // impor tidak menulis
  assert.match(pick, /automationApi\.importLinkedInPdf\(file, consented\)/);  // memanggil API impor
  assert.equal(src.match(/automationApi\.importLinkedInPdf\(/g)?.length, 1, "satu-satunya pemanggil AI: pemilih berkas dan unggahan CV memakai runImport yang sama");  // hanya satu pemanggil API
  assert.match(pick, /validateLinkedInPdfFile\(file\)/);  // validasi berkas PDF
  assert.match(pick, /hasPdfMagic\(/);  // cek tanda PDF
  const confirm = src.slice(src.indexOf("const onConfirm"), src.indexOf("const saving"));  // potong bagian konfirmasi
  assert.match(confirm, /selectionFromPlan\(plan, selected\)/);  // pilihan dari rencana
  assert.match(confirm, /commitLinkedInImport\(userId, selection\)/);  // tulis hanya di konfirmasi
  assert.match(confirm, /if \(selectionSize\(selection\) === 0\) return/);  // pilihan kosong: berhenti
  // dialog tidak bisa ditutup saat menyimpan, dan tombol konfirmasi mati saat tidak ada pilihan
  assert.match(src, /disabled=\{saving \|\| total === 0\}/);  // tombol mati saat menyimpan atau kosong
  assert.match(src, /if \(saving\) e\.preventDefault\(\)/);  // dialog tidak bisa ditutup saat menyimpan
});

// API: PDF dikirim mentah ke /api/profile/import/linkedin-pdf dengan token dan header consent.
test("API: PDF dikirim mentah ke /api/profile/import/linkedin-pdf dengan token dan Content-Type application/pdf", () => {
  const src = read("../src/services/automationApi.ts");  // baca source API
  const fn = src.slice(src.indexOf("async importLinkedInPdf"), src.indexOf("// Sessions"));  // potong fungsi impor
  assert.match(fn, /\/api\/profile\/import\/linkedin-pdf/);  // alamat endpoint
  assert.match(fn, /method: 'POST'/);  // metode POST
  assert.match(fn, /\.\.\.auth, \.\.\.aiCvConsentHeaders\(consented\), 'Content-Type': 'application\/pdf'/);  // header otorisasi dan consent
  assert.match(fn, /if \(!consented\) throw new ApiError\(400, JSON\.stringify\(\{ code: 'ai_consent_required' \}\)\)/);  // tanpa consent: tolak
  assert.match(fn, /body: file/);  // isi permintaan berkas mentah
  assert.match(fn, /AbortSignal\.timeout\(LINKEDIN_IMPORT_TIMEOUT_MS\)/);  // batas waktu
  assert.match(fn, /mockLinkedInImportPreview/, "mode demo tidak memanggil server");  // mode demo tidak memanggil server
  assert.match(fn, /parseImportPreview\(body\)/);  // respons dirapikan
});

// Layanan tulis: memakai CRUD profileService yang ada dan upsert profiles yang sama.
test("Layanan tulis: memakai CRUD profileService yang ada dan upsert profiles yang sama dengan tombol Simpan", () => {
  const src = read("../src/services/linkedinImportService.ts");  // baca source layanan
  for (const fn of ["createWorkExperience", "createEducation", "createCertification", "createAchievement", "createSkill"]) assert.match(src, new RegExp(`profileService\\.${fn}\\(row\\)`));  // tiap fungsi buat memakai profileService
  assert.match(src, /createAchievement: async \(row\) => made\("ach", row\)/, "mode demo tidak menyentuh database");  // penghargaan dibuat lewat satu fungsi
  assert.match(src, /supabase\.from\("profiles"\)\.upsert\(\{ id: userId, \.\.\.patch, updated_at: new Date\(\)\.toISOString\(\) \}\)/);  // upsert tabel profiles
  assert.match(src, /isMockMode\(\) \? demoWriter\(userId\) : supabaseWriter\(userId\)/);  // mode demo memakai penulis tiruan
  // tidak ada penulisan lain ke tabel profil di luar jalur itu
  assert.doesNotMatch(src, /\.insert\(|\.delete\(|\.update\(/);  // tidak ada penulisan lain
});

// Kontrak dengan backend: alamat, metode, dan Content-Type sama dengan route di backend.
test("Kontrak dengan backend: alamat, metode, dan Content-Type sama dengan rute di backend", (t) => {
  const route = new URL("../../backend/api/routes/profile-import.ts", import.meta.url);  // berkas route backend
  const index = new URL("../../backend/api/index.ts", import.meta.url);  // berkas index backend
  if (!existsSync(route) || !existsSync(index)) return t.skip("folder backend tidak ada di checkout ini");  // lewati bila folder backend tidak ada
  const routeSrc = readFileSync(route, "utf8");  // baca route
  const indexSrc = readFileSync(index, "utf8");  // baca index
  const prefix = /register\(profileImportRoutes, \{ prefix: '([^']+)' \}\)/.exec(indexSrc)?.[1];  // prefix route
  const path = /app\.post\('([^']+)'/.exec(routeSrc)?.[1];  // path POST
  assert.ok(prefix && path);  // keduanya ada
  assert.match(read("../src/services/automationApi.ts"), new RegExp(`\\$\\{apiBase\\(\\)\\}${(prefix + path).replace(/[/]/g, "\\/")}`));  // frontend memanggil alamat sama
  assert.match(routeSrc, /application\/pdf/);  // route menerima application/pdf
  // kode galat yang dipetakan frontend ada di backend
  for (const code of ["not_pdf", "empty_file", "file_too_large", "pdf_unreadable", "pdf_no_text", "nothing_found"]) {  // tiap kode galat dipetakan
    assert.match(read("../../backend/services/linkedin-pdf.ts") + read("../../backend/services/linkedin-import.service.ts") + routeSrc, new RegExp(`'${code}'`), code);  // backend memuat kode
    assert.match(read("../src/lib/linkedinImport.ts"), new RegExp(`case "${code}"`), code);  // frontend memetakan kode
  }
});

// Kontrak dengan basis data dan backend: kolom baris achievements ada di schema.sql.
test("Kontrak dengan basis data dan backend: kolom baris achievements ada di schema.sql, nilai category dan judul seksi sama dengan backend", (t) => {
  const schema = new URL("../../database/schema.sql", import.meta.url);  // berkas schema
  const backend = new URL("../../backend/services/linkedin-import.ts", import.meta.url);  // berkas layanan backend
  if (!existsSync(schema) || !existsSync(backend)) return t.skip("folder database atau backend tidak ada di checkout ini");  // lewati bila tidak ada
  const ddl = /create table if not exists public\.achievements \(([\s\S]*?)\n\);/.exec(readFileSync(schema, "utf8"))?.[1] ?? "";  // ambil DDL tabel achievements
  const columns = [...ddl.matchAll(/^\s{2}(\w+)\s/gm)].map((m) => m[1]);  // daftar nama kolom
  assert.ok(columns.includes("achievement_date") && columns.includes("category"), "tabel achievements terbaca dari schema.sql");  // kolom tanggal dan kategori ada
  const v = validateAchievement({ title: "T", category: "award", issuer: "I", achievement_date: "2024-01-01", description: "D" }, new Date("2026-11-20T10:00:00Z"));  // validasi baris contoh
  assert.ok(v.ok);  // baris sah
  if (v.ok) for (const key of Object.keys(v.row)) assert.ok(columns.includes(key), `kolom ${key} tidak ada di tabel achievements`);  // tiap kolom baris ada di tabel
  // kolom wajib tabel (not null tanpa default) terisi oleh baris: hanya title dan user_id (user_id ditambahkan profileService.createAchievement)
  assert.match(read("../src/services/profileService.ts"), /async createAchievement\([^)]*\) \{[\s\S]*?\.insert\(\{ \.\.\.data, user_id: user\.id \}\)/);  // layanan frontend membuat penghargaan
  const be = readFileSync(backend, "utf8");  // baca backend
  assert.match(be, /export type AchievementCategory = 'award' \| 'publication'/);  // tipe kategori backend
  assert.match(be, /'Honors-Awards'/);  // kategori award
  assert.match(be, /'Publications'/);  // kategori publication
  assert.match(read("../src/lib/linkedinImport.ts"), /export type AchievementCategory = "award" \| "publication"/);  // tipe kategori frontend sama
});

// Teks antarmuka impor tanpa tanda pisah panjang; landing page dan popup tidak menyebut kartu.
test("Teks antarmuka impor: tanpa em dash, dan landing page serta popup waitinglist tidak tersentuh", () => {
  for (const f of NEW_UI_FILES) assert.doesNotMatch(read(f), /—/, `${f} memuat em dash`);  // tiap berkas UI baru
  for (const f of ["../src/routes/index.tsx", "../src/components/WaitinglistPopup.tsx"]) assert.doesNotMatch(read(f), /LinkedInImport|Impor dari PDF/, f);  // berkas lain
});

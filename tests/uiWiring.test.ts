// Pemeriksaan "kabel" komponen React lewat pembaca teks (suite ini tidak punya DOM): Toaster, modal persetujuan, jobs.tsx, AIJobScanner.tsx, login.tsx.
// Jenis: pembaca source (regex). Jalankan: node --test "tests/*.test.ts". Padanan Laravel: assertStringContainsString pada Blade/route.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks
import { JOBS_PAGE_LIMIT, jobsPageSubtitle } from "../src/lib/jobFilters.ts";  // batas halaman lowongan dan pembuat subjudul

// Static wiring checks for fixes that live in React components (the suite has no DOM). They read the
// source text, as the other tests in this folder do.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Toaster harus dipasang di rute akar; tanpa itu toast tidak terlihat.
test("Toaster dipasang di rute akar: tanpa itu semua toast.success/toast.error tidak terlihat", () => {
  const root = read("../src/routes/__root.tsx");  // baca root
  assert.match(root, /import \{ Toaster \} from "@\/components\/ui\/sonner"/);  // impor Toaster
  assert.match(root, /<Toaster\b/);  // Toaster dirender
  // sanity: komponen memang memanggil toast (kalau ini berubah, tes ini perlu ditinjau)
  assert.match(read("../src/components/ApprovalReviewModal.tsx"), /toast\.(success|error)/);  // komponen memang memakai toast
});

// Gerbang Persetujuan dapat digulir sampai jawaban formulir.
test("Gerbang Persetujuan dapat digulir sampai jawaban formulir (bukan ScrollArea tanpa tinggi pasti)", () => {
  const src = readFileSync(new URL("../src/components/ApprovalReviewModal.tsx", import.meta.url), "utf8");  // baca source modal
  assert.doesNotMatch(src, /<ScrollArea/);  // tidak memakai ScrollArea
  assert.match(src, /flex-1 min-h-0 overflow-y-auto/);  // memakai kontainer scroll biasa
});

// Pemuatan ulang lowongan memakai kata kunci pencarian yang aktif.
test("Lowongan: pemuatan ulang sesudah modal atau pemindai memakai kata kunci pencarian yang aktif", () => {
  const src = read("../src/routes/jobs.tsx");  // baca source halaman
  assert.doesNotMatch(src, /fetchJobs\(\)/, "fetchJobs() tanpa kata kunci mengosongkan hasil pencarian");  // tidak ada fetchJobs tanpa kata kunci
  assert.match(src, /onSuccess=\{\(\) => \{ fetchJobs\(searchQuery\)/);  // onSuccess memuat dengan kata kunci
});

// Pemindai: Dealls bisa dipilih, aktif bawaan, id sama dengan registri backend.
test("Pemindai lowongan: Dealls bisa dipilih dan aktif bawaan, id sama dengan registri backend", () => {
  const src = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(src, /\{ name: 'Dealls', icon: '[^']+', id: 'dealls' \}/);  // Dealls terdaftar
  assert.match(src, /DEFAULT_PLATFORMS = \[[^\]]*'dealls'/);  // aktif bawaan
  const registry = read("../../backend/services/mcp-registry.ts");  // baca registri MCP backend
  assert.match(registry, /this\.register\('dealls'/);  // id dealls terdaftar
});

// Panel pencarian tidak menutup sendiri dan pesannya tetap terbaca.
test("Lowongan: panel pencarian tidak menutup sendiri dan pesannya tetap terbaca sesudah selesai", () => {
  const jobs = read("../src/routes/jobs.tsx");  // baca source halaman
  // Sejak 2 Desember 2026 hasil pencarian menyaring daftar lewat setScanResult; tanpa URL, daftar dimuat ulang.
  assert.match(jobs, /<AIJobScanner\s+onScanningChange=\{setScanning\}\s+onComplete=\{\(found\) => \{/);  // pemindai terpasang dengan callback selesai
  assert.match(jobs, /setScanResult\(found\)/);  // hasil menyaring daftar
  assert.match(jobs, /fetchJobs\(searchQuery\);/);  // tanpa URL, daftar dimuat ulang
  assert.doesNotMatch(jobs, /onComplete=\{[^}]*setShowScanner\(false\)/);  // panel tidak ditutup otomatis
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(scanner, /\(isScanning \|\| loading \|\| stages\.length > 0\)/);  // panel tampil selama ada tahap
  assert.doesNotMatch(scanner, /await sleep\(1000\)\s*\n\s*onComplete\(\)/);  // tidak ada jeda lalu selesai paksa
});

// Subjudul halaman tidak menulis Mulai dengan menekan saat memuat, dan jujur soal batas halaman.
test("Lowongan: judul halaman tidak menulis Mulai dengan menekan saat masih memuat, dan jujur soal batas 200", () => {
  const jobs = read("../src/routes/jobs.tsx");  // baca source halaman
  // Sejak BL-016 teksnya dirakit jobsPageSubtitle (lib/jobFilters.ts) dan angkanya jumlah kartu yang tampil.
  assert.match(jobs, /jobsPageSubtitle\(\{\s*loading,/);  // memakai jobsPageSubtitle
  const base = { scanning: false, scanTotal: null, loadedCount: 0, shownCount: 0, pageFull: false, searchQuery: "" };  // data dasar subjudul
  assert.equal(jobsPageSubtitle({ ...base, loading: true }), "Memuat lowongan...");  // saat memuat: teks Memuat
  assert.match(  // halaman penuh: menyebut jumlah terbaru
    jobsPageSubtitle({ ...base, loading: false, loadedCount: JOBS_PAGE_LIMIT, shownCount: JOBS_PAGE_LIMIT, pageFull: true }),
    new RegExp(`Menampilkan ${JOBS_PAGE_LIMIT} lowongan terbaru`),
  );
});

// Tombol LinkedIn memakai provider linkedin_oidc dan kembali ke /auth/callback.
test("Halaman masuk: tombol LinkedIn memakai provider linkedin_oidc dan kembali ke /auth/callback", () => {
  const src = read("../src/routes/login.tsx");  // baca source login
  assert.match(src, /provider: "linkedin_oidc"/);  // provider benar
  assert.match(src, /onClick=\{handleLinkedInAuth\}/);  // tombol terhubung ke handler
  assert.match(src, /Masuk dengan LinkedIn/);  // teks tombol
  const linkedIn = src.slice(src.indexOf("const handleLinkedInAuth"));  // ambil handler
  assert.match(linkedIn, /redirectTo: window\.location\.origin \+ '\/auth\/callback'/);  // alamat kembali ke callback
});

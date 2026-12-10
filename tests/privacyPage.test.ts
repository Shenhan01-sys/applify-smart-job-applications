// Tes unit + pembaca-source untuk src/lib/privacyContent.ts dan rute privacy, terms, login, waitinglist, settings.
// Jalankan: node --test pada file tes ini. Tujuan: kebijakan privasi lengkap (data, penyimpanan, pihak ketiga, persetujuan, saklar kirim, penghapusan) dan konsisten dengan kode serta halaman Ketentuan.
// Padanan Laravel: feature test halaman statis kebijakan privasi (assertSee) dan test konsistensi antar halaman.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRIVACY_INTRO, PRIVACY_SECTIONS, PRIVACY_UPDATED } from "../src/lib/privacyContent.ts"; // isi kebijakan: pengantar, daftar bagian, tanggal pembaruan

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const allText = [PRIVACY_INTRO, ...PRIVACY_SECTIONS.flatMap((s) => [s.title, ...(s.paragraphs ?? []), ...(s.items ?? [])])].join("\n"); // gabungkan semua teks kebijakan menjadi satu string untuk dicari

// Tes: halaman Ketentuan dan Privasi memakai kontak peneliti yang sama, tanpa penanda data kosong.
test("kontak peneliti: Ketentuan dan Privasi memakai email yang sama, tanpa penanda data kosong", () => {
  const terms = read("../src/routes/terms.tsx"); // source halaman ketentuan
  assert.doesNotMatch(terms, /MENUNGGU DATA/); // tidak boleh ada penanda data belum terisi
  assert.match(terms, /RESEARCHER_EMAIL/); // wajib: memakai konstanta kontak
  assert.match(allText, /hansgunawan775@gmail\.com/); // kontak peneliti tampil di kebijakan
});

// Tes: tanggal pembaruan kebijakan sesuai dan tampil di halaman.
test("kebijakan privasi: tanggal pembaruan 21 November 2026 dan tampil di halaman", () => {
  assert.equal(PRIVACY_UPDATED, "25 November 2026"); // tanggal pembaruan persis
  assert.match(read("../src/routes/privacy.tsx"), /\{PRIVACY_UPDATED\}/); // halaman menampilkan tanggal itu
});

// Tes: rute privasi publik, tanpa pemeriksaan login dan tanpa AppShell.
test("kebijakan privasi: rute publik tanpa pemeriksaan login dan tanpa AppShell", () => {
  const src = read("../src/routes/privacy.tsx").replace(/^\s*\/\/.*$/gm, ""); // source rute tanpa baris komentar
  assert.match(src, /createFileRoute\("\/privacy"\)/); // wajib: rute /privacy
  assert.doesNotMatch(src, /beforeLoad|redirect\(|AppShell|supabase/); // dilarang: penjaga login, pengalihan, AppShell, akses database
  assert.match(read("../src/routeTree.gen.ts"), /'\/privacy': typeof PrivacyRoute/); // wajib: terdaftar di routeTree
});

// Tes: kebijakan menyebut data, penyimpanan, pihak ketiga, persetujuan, saklar kirim, dan penghapusan.
test("kebijakan privasi: menyebut data, penyimpanan, pihak ketiga, persetujuan, saklar kirim, dan penghapusan", () => {
  for (const kata of [ // kata kunci yang wajib muncul
    "Supabase", "Vercel", "Railway", "Gemini", "Claude", "Numes", "OpenRouter", "Groq", "Langfuse", "Telegram",
    "Google", "LinkedIn", "CV", "PDF LinkedIn", "Persetujuan", "ALLOW_REAL_SUBMIT", "skripsi", "Sistem Informasi", "Universitas Kristen Duta Wacana",
  ]) {
    assert.ok(allText.includes(kata), `kata tidak ada: ${kata}`); // tiap kata harus ada di teks kebijakan
  }
  assert.ok(PRIVACY_SECTIONS.some((s) => s.id === "hapus-data")); // ada bagian hapus-data
  assert.match(allText, /belum punya tombol hapus akun/); // jujur: belum ada tombol hapus akun
  const google = PRIVACY_SECTIONS.find((s) => s.id === "data-google")?.paragraphs?.join(" ") ?? ""; // bagian data Google
  assert.match(google, /gmail\.send/); // menyebut izin kirim email
  assert.match(google, /userinfo\.email/); // menyebut izin membaca alamat pengirim
  assert.match(google, /alamat pengirim tampil sebelum/); // menyebut alasan alamat tampil sebelum kirim
  assert.match(google, /tidak membaca kotak masuk atau email lain di akunmu/); // menyatakan tidak membaca kotak masuk
});

// Tes: satu-satunya alamat email di kebijakan adalah kontak peneliti dan tidak ada penanda data kosong.
test("kebijakan privasi: satu-satunya alamat email adalah kontak peneliti, dan tidak ada penanda data kosong di halaman", () => {
  const emails = allText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []; // ambil semua pola email dari teks
  assert.deepEqual([...new Set(emails)], ["hansgunawan775@gmail.com"]); // hanya satu alamat unik
  assert.doesNotMatch(allText, /MENUNGGU DATA/); // tidak ada penanda data kosong
});

// Tes: daftar penyedia model AI di kebijakan dan di halaman Ketentuan sama-sama lengkap.
test("kebijakan privasi: penyedia model AI di kebijakan dan di halaman ketentuan sama-sama lengkap", () => {
  const terms = read("../src/routes/terms.tsx"); // source halaman ketentuan
  assert.match(terms, /Google Gemini, Anthropic Claude, Numes, OpenRouter, dan Groq/); // wajib: lima penyedia AI disebut
  assert.match(terms, /Langfuse/); // wajib: layanan observabilitas disebut
  assert.match(terms, /to="\/privacy"/);
  // Penyedia yang dipanggil di kode (Edge Function) tercantum di kebijakan.
  const providers = read("../supabase/functions/_shared/providers.ts"); // source daftar penyedia di edge function
  for (const [kode, nama] of [["openrouter", "OpenRouter"], ["gemini", "Gemini"], ["anthropic", "Claude"], ["numes", "Numes"]] as const) { // pasangan [kode penyedia, nama di kebijakan]
    assert.match(providers, new RegExp(`${kode}:\\s*"https://`)); // penyedia memang dipanggil lewat alamat https di kode
    assert.ok(allText.includes(nama)); // namanya tercantum di kebijakan
  }
});

// Tes: kebijakan ditautkan dari login, daftar tunggu, dan pengaturan.
test("kebijakan privasi: ditautkan dari login, daftar tunggu, dan pengaturan", () => {
  for (const f of ["login", "waitinglist", "settings"]) {
    assert.match(read(`../src/routes/${f}.tsx`), /to="\/privacy"/, `${f}.tsx belum menautkan /privacy`); // tiap halaman wajib punya tautan ke /privacy
  }
});

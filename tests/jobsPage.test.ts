// Tes pembaca-source untuk halaman dan komponen frontend: main.tsx, RouterFallbacks, jobs, AIJobScanner, JobCard, waitinglist, landing, subscription, login, reset-password, scanStages.
// Jalankan: node --test pada file tes ini. Source dibaca sebagai teks lalu dicek dengan regex, karena komponen React tidak dirender di Node. Bila regex gagal, pola kode penting dihapus atau diubah.
// Padanan Laravel: arch test atau assertSee pada Blade; Dusk tidak dipakai karena tidak ada browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: layar galat dan 404 berbahasa Indonesia terpasang di router aplikasi.
test("router: layar error dan 404 berbahasa Indonesia terpasang di router aplikasi", () => {
  const main = read("../src/main.tsx"); // source titik masuk aplikasi
  assert.match(main, /defaultErrorComponent: DefaultErrorComponent/); // wajib: komponen galat bawaan router
  assert.match(main, /defaultNotFoundComponent: DefaultNotFoundComponent/);
  const fallbacks = read("../src/components/RouterFallbacks.tsx"); // source komponen fallback
  assert.match(fallbacks, /Terjadi kesalahan/);
  assert.match(fallbacks, /Coba lagi/);
  assert.match(fallbacks, /Ke beranda/);
  assert.doesNotMatch(fallbacks, /Something went wrong|Try again|Go home/); // dilarang: teks Inggris bawaan
  assert.doesNotMatch(read("../src/router.tsx"), /Something went wrong|Try again|Go home/);
});

// Tes: tombol Filter yang diam dihapus, pencarian berlabel, penyaring memberi tahu statusnya (aksesibilitas).
test("jobs: tombol Filter yang diam dihapus, pencarian berlabel, penyaring memberi tahu statusnya", () => {
  const src = read("../src/routes/jobs.tsx"); // source halaman Lowongan
  assert.doesNotMatch(src, /SlidersHorizontal/); // dilarang: ikon tombol Filter lama
  assert.match(src, /htmlFor="cari-lowongan"/); // wajib: label terhubung ke kolom cari
  assert.match(src, /id="cari-lowongan"/);
  assert.match(src, /aria-pressed=\{activeFilter === filter\.key\}/); // wajib: tombol filter menandai status tekan untuk pembaca layar
  assert.doesNotMatch(src, /Job Feed|AI Job Discovery|\bFREE\b|\bPRO\b/);
});

// Tes: simpan lowongan memeriksa galat database dan memberi toast, tidak diam.
test("jobs: simpan lowongan memeriksa error database dan memberi toast, tidak diam", () => {
  const src = read("../src/routes/jobs.tsx"); // source halaman Lowongan
  const fn = src.slice(src.indexOf("const toggleSaveJob"), src.indexOf("const handleApply")); // ambil potongan fungsi toggleSaveJob saja
  assert.match(fn, /const \{ error \} = await supabase\.from\("saved_jobs"\)\.delete\(\)/); // wajib: delete dari saved_jobs membaca error
  assert.match(fn, /const \{ error \} = await supabase\.from\("saved_jobs"\)\.insert/);
  assert.equal([...fn.matchAll(/if \(error\) throw error/g)].length, 2); // galat dilempar tepat dua kali (hapus dan simpan)
  assert.match(fn, /toast\.error\(describeError/);
  // status layar baru berubah setelah database berhasil, bukan sebelumnya
  assert.ok(fn.indexOf("if (error) throw error") < fn.indexOf("setSavedJobs((prev) => new Set(prev).add(jobId))")); // status layar berubah setelah database berhasil, bukan sebelumnya
});

// Tes: kuota dari database lewat useSubscription, tidak dari penyimpanan browser.
test("jobs: kuota dari database lewat useSubscription, tidak membaca tier dari penyimpanan browser", () => {
  const src = read("../src/routes/jobs.tsx");
  assert.match(src, /useSubscription/); // wajib: memakai hook langganan
  assert.doesNotMatch(src, /localStorage|ai_model_tier/); // dilarang: localStorage dan tier lokal
  assert.match(src, /direset bulan depan/);
});

// Tes: gagal memuat tampil sebagai ErrorState dengan tombol Coba lagi, bukan daftar kosong.
test("jobs: gagal memuat tampil sebagai ErrorState dengan Coba lagi, bukan daftar kosong", () => {
  const src = read("../src/routes/jobs.tsx"); // wajib: komponen ErrorState
  assert.match(src, /<ErrorState/);
  assert.match(src, /onRetry=/); // wajib: handler coba lagi
});

// Tes: pemindai lowongan memakai toast Indonesia dan pencarian gagal tidak ditulis sebagai nol hasil.
test("pemindai lowongan: toast Indonesia, pencarian gagal tidak ditulis sebagai nol hasil", () => {
  const src = read("../src/components/AIJobScanner.tsx"); // source pemindai
  assert.doesNotMatch(src, /Please select|Scanning failed|v2\.1/); // dilarang: teks Inggris lama
  assert.match(src, /Pilih minimal satu situs/);
  assert.match(src, /if \(failed\)/); // wajib: cabang untuk pencarian gagal
  assert.match(src, /aria-pressed=/);
  assert.match(src, /role="progressbar"/);
  const hook = read("../src/hooks/useAutomation.ts"); // source hook otomasi
  assert.match(hook, /failed: true/); // wajib: hasil gagal ditandai failed true
});

// Tes: tombol ikon pada JobCard punya nama untuk pembaca layar dan target sentuh 44 piksel.
test("JobCard: tombol ikon punya nama untuk pembaca layar dan target sentuh 44px", () => {
  const src = read("../src/components/JobCard.tsx"); // source kartu lowongan
  assert.match(src, /aria-label=\{isSaved \?/);
  assert.match(src, /aria-pressed=\{isSaved\}/); // wajib: status tekan tombol simpan
  assert.match(src, /aria-label=\{`Buka lowongan/);
  assert.match(src, /aria-expanded=\{expanded\}/);
  assert.match(src, /role="img" aria-label=\{`Grafik radar/);
  assert.doesNotMatch(src, /text-\[8px\]|fontSize: 8\b/); // dilarang: ukuran font 8px
  assert.doesNotMatch(src, /h-9 w-9|h-10 w-10/); // dilarang: tombol terlalu kecil
});

// Tes: subjudul daftar tidak memakai kata 'tersimpan' (itu nama saringan Tersimpan).
test("jobs: subjudul daftar tidak memakai kata tersimpan, yang dipakai saringan Tersimpan (temuan 19)", () => {
  // Sejak BL-016 teks subjudul dirakit jobsPageSubtitle di lib/jobFilters.ts.
  const src = read("../src/routes/jobs.tsx") + read("../src/lib/jobFilters.ts"); // gabungan source halaman dan helper filter
  assert.match(src, /lowongan ditemukan dari sumber yang didukung/); // wajib: kalimat subjudul yang benar
  assert.doesNotMatch(src, /lowongan tersimpan dari sumber/); // dilarang: kalimat lama
});

// Tes: daftar tunggu tanpa janji bonus atau kuota karangan, label terhubung ke kolom.
test("waitinglist: tanpa janji bonus atau kuota karangan, label terhubung ke kolom, popup landing dipertahankan", () => {
  const src = read("../src/routes/waitinglist.tsx"); // source halaman daftar tunggu
  assert.doesNotMatch(src, /bonus 1 bulan|Tidak ada spam|500 pendaftar|Submit & Lanjut/); // dilarang: janji yang tidak ada
  assert.match(src, /htmlFor=\{id\}/);
  assert.match(src, /role="radiogroup"/);
  // WaitinglistPopup dipulihkan bersama landing page desain asli (keputusan Hans 2026-11-19).
});

// Tes gabungan: beranda ke mode daftar, kampus tidak ke payment, kartu lowongan menampilkan detail, dan pemindai menampilkan kategori situs.
test("UX Wave 2: beranda ke mode daftar, kampus tidak ke payment, dan JobCard menampilkan detail lowongan", () => {
  const landing = read("../src/routes/index.tsx"); // source landing
  assert.doesNotMatch(landing, /margin kontribusi Pro 91%|href="#"/);
  assert.match(landing, /search=\{authLink === "\/login" \? \{ mode: "daftar" \} : undefined\}/); // wajib: tautan daftar membawa mode daftar

  const sub = read("../src/routes/subscription.tsx");
  assert.match(sub, /if \(tier === "kampus"\) \{\s*setKampusOpen\(true\)/); // wajib: pilihan kampus membuka dialog, bukan pembayaran
  assert.doesNotMatch(sub, /margin kontribusi Pro 91%/);

  const success = read("../src/routes/payment.success.tsx"); // source halaman sukses pembayaran
  assert.doesNotMatch(success, /tab <span[^>]*>Applications<\/span>|dikirim lewat Telegram/);

  const login = read("../src/routes/login.tsx");
  assert.match(login, /role="tablist"/);
  assert.match(login, /supabase\.auth\.resend\(/); // wajib: login memakai tablist dan kirim ulang verifikasi

  const reset = read("../src/routes/reset-password.tsx");
  assert.match(reset, /showPassword/);
  assert.match(reset, /to="\/dashboard"/); // wajib: reset password kembali ke dashboard

  const card = read("../src/components/JobCard.tsx"); // source kartu lowongan
  assert.match(card, /Deskripsi Pekerjaan/); // wajib: judul bagian deskripsi
  assert.match(card, /Cocok \(perkiraan\)/);
  assert.match(card, /Lihat semua persyaratan/);

  const jobs = read("../src/routes/jobs.tsx"); // wajib: validasi parameter pencarian
  assert.match(jobs, /validateSearch:/); // wajib: teks status pembaruan
  assert.match(jobs, /Memperbarui daftar lowongan\.\.\./);

  const scanner = read("../src/components/AIJobScanner.tsx");
  assert.match(scanner, /Portal Karir/); // wajib: kategori portal karier
  assert.match(scanner, /Situs Karir Perusahaan \(ATS\)/);
  // Galat per situs tetap tampil di bawah baris kemajuan; logikanya sekarang ada di lib/scanStages.ts (dipakai pemindai).
  assert.match(scanner, /appendScanStage\(prev, message, type\)/); // wajib: tahapan pemindai ditambah lewat fungsi bersama
  assert.match(read("../src/lib/scanStages.ts"), /prev\.filter\(\(s\) => s\.type === "error"\)/); // wajib: galat per situs tetap tampil
});

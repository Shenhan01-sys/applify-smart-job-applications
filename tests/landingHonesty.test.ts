// Tes pembaca-source untuk src/routes/index.tsx (landing), subscription.tsx, src/components/WaitinglistPopup.tsx, dan src/lib/planInfo.ts.
// Jalankan: node --test pada file tes ini. Aturan kejujuran: halaman publik tidak boleh memuat angka statistik atau fitur yang belum ada, dan harus menjelaskan persetujuan serta tiga jalur pengiriman apa adanya.
// Padanan Laravel: assertDontSee untuk klaim terlarang dan assertSee untuk kalimat wajib pada halaman publik.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const landing = read("../src/routes/index.tsx"); // source landing
const popup = read("../src/components/WaitinglistPopup.tsx"); // source popup daftar tunggu
const subscription = read("../src/routes/subscription.tsx"); // source halaman langganan
const plans = read("../src/lib/planInfo.ts"); // source daftar fitur paket

// Tes: beranda tidak memuat angka statistik atau fitur kampus yang tidak didukung.
test("beranda tidak memuat angka statistik atau fitur kampus yang tidak didukung", () => {
  for (const claim of [ // daftar klaim terlarang (angka karangan dan fitur yang belum ada)
    /12[.,]?400\+?/i,
    /100\+\s*(pengguna|mahasiswa|lamaran)/i,
    /75%\s*(ditolak|rejection|ats)/i,
    /91%\s*(margin|kontribusi)/i,
    /4x\s*(lebih|faster|cepat)/i,
    /Auto-Sync Interview/i,
    /Blind Merit/i,
    /dashboard karier kampus/i,
    /pelaporan penempatan kerja/i,
    /co-branding kampus/i,
    /Collective Intelligence/i,
  ]) {
    assert.doesNotMatch(landing, claim); // landing tidak memuat klaim itu
    assert.doesNotMatch(subscription, claim); // halaman langganan juga tidak
  }
});

// Tes: hero dan cara kerja menjelaskan persetujuan dan ketiga jalur pengiriman.
test("hero dan cara kerja menjelaskan persetujuan dan ketiga jalur pengiriman", () => {
  assert.match(landing, /Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui di halaman Persetujuan/); // wajib: tidak ada lamaran terkirim sebelum Setujui
  assert.ok(landing.includes("Untuk situs yang didukung seperti Greenhouse dan Workable, agen server mengisi dan mengirim lamaran setelah kamu menekan Setujui.")); // wajib: jalur agen server untuk Greenhouse dan Workable
  assert.match(landing, /JobStreet, Glints, Kalibrr, dan Dealls, Ekstensi Browser di laptop dengan Chrome atau Edge mengisi formulir lalu mengirimnya sesudah kamu menyetujui/); // wajib: jalur ekstensi untuk portal tanpa agen server
  assert.match(landing, /kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi/); // wajib: ekstensi tidak mengirim otomatis bila ada langkah manual
  // REQ-061 (3 Des 2026): Ashby, Lever, dan SmartRecruiters langsung ke ekstensi, bukan agen server.
  assert.ok(landing.includes("Ashby, Lever, dan SmartRecruiters juga langsung dikerjakan ekstensi karena sering menampilkan CAPTCHA ke agen server.")); // wajib: Ashby, Lever, SmartRecruiters langsung ke ekstensi
  assert.doesNotMatch(landing, /Greenhouse, Lever, Ashby/); // dilarang: kalimat lama yang menyebut Ashby dan Lever di agen server
  // Jalur email butuh langkah lanjutan setelah Setujui (alamat rekruter + konfirmasi), jadi Setujui saja tidak mengirim email.
  assert.match(landing, /Setelah Setujui, pilih Kirim lewat Email di halaman Persetujuan, isi alamat rekruter, lalu konfirmasi/); // wajib: jalur email butuh langkah lanjutan setelah Setujui
  assert.match(landing, /Email baru terkirim dari akun Gmail yang sudah kamu hubungkan sesudah konfirmasi itu/);
  assert.doesNotMatch(landing, /Setelah kamu menekan Setujui, lamaran dikirim lewat akun Gmail/); // dilarang: janji email terkirim otomatis setelah Setujui
  assert.doesNotMatch(landing, /melamar otomatis 24\/7|kirim otomatis tanpa persetujuan/i); // dilarang: janji melamar otomatis tanpa persetujuan
});

// Tes: popup menawarkan pendaftaran aktif tanpa janji prapeluncuran atau kuota.
test("popup menawarkan pendaftaran aktif tanpa janji prapeluncuran atau kuota", () => {
  assert.match(popup, /Pendaftaran Applify sudah dibuka/); // wajib: pendaftaran sudah dibuka
  assert.match(popup, /mode: "daftar"/); // wajib: tautan ke mode daftar
  assert.doesNotMatch(popup, /pre-launch|early access|500 pendaftar|bonus 1 bulan/i); // dilarang: janji lama
});

// Tes: paket hanya menyebut fitur yang ada atau jelas berstatus rencana.
test("paket hanya menyebut fitur yang ada atau jelas berstatus rencana", () => {
  assert.doesNotMatch(plans, /3 platform utama|Semua 7 platform|CV Optimization AI|Blind Merit Mode|Prioritas dukungan/i); // dilarang: fitur yang belum ada
  assert.match(plans, /segera hadir/); // wajib: fitur rencana ditandai segera hadir
  assert.match(subscription, /Paket Kampus belum bisa diaktifkan melalui pembayaran mandiri/); // wajib: paket Kampus tidak bisa dibeli mandiri
  assert.match(subscription, /bukan pesanan/);
  assert.doesNotMatch(subscription, /GoPay|OVO|DANA|QRIS|Midtrans/i); // dilarang: nama metode pembayaran
  assert.doesNotMatch(subscription, /dashboard karier kampus|laporan penempatan|co-branding/i);
});

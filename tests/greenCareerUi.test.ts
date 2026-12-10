// Tes unit untuk src/lib/greenCareerUi.ts (greenCareerListNotice): teks pemberitahuan di atas daftar lowongan Karier Hijau.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test helper teks (Pest expect()->toMatch).
import { test } from "node:test";
import assert from "node:assert/strict";
import { greenCareerListNotice } from "../src/lib/greenCareerUi.ts"; // fungsi yang diuji: membuat judul dan isi pemberitahuan menurut jumlah lowongan

// Tes: bila ada 2 lowongan, pemberitahuan menjelaskan penyaringan ketat dan bahwa asesmen tidak mengirim lamaran.
test("greenCareerListNotice: daftar berisi 2 lowongan menjelaskan penyaringan ketat dan asesmen tidak mengirim lamaran", () => {
  const n = greenCareerListNotice(2); // panggil dengan jumlah 2
  assert.match(n.title, /2 lowongan karier hijau terverifikasi/i); // judul menyebut jumlah lowongan terverifikasi
  assert.match(n.body, /Ikuti Asesmen/); // isi mengarahkan ke 'Ikuti Asesmen'
  assert.match(n.body, /tidak mengirim lamaran/i); // isi menegaskan asesmen tidak mengirim lamaran
});

// Tes: daftar kosong tetap diberi penjelasan yang jelas supaya pengguna tidak mengira halaman rusak.
test("greenCareerListNotice: daftar kosong memberi penjelasan jelas tanpa kesan rusak", () => {
  const n = greenCareerListNotice(0); // panggil dengan jumlah 0
  assert.match(n.title, /Belum ada lowongan karier hijau terverifikasi/i); // judul menyatakan belum ada lowongan terverifikasi
  assert.match(n.body, /lingkungan/i); // isi menjelaskan alasan penyaringan (lingkungan)
});

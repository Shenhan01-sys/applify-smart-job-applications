// Tes pembaca-source untuk src/routes/uji-portal.tsx, halaman formulir lamaran palsu untuk menguji agen pengisi formulir.
// Jalankan: node --test pada file tes ini. Halaman ini tidak menyimpan atau mengirim data; ia hanya menampilkan konfirmasi yang dikenali detektor kirim worker.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: isian wajib, pesan validasi, dan halaman konfirmasi untuk detektor kirim worker.
test("Portal Uji: isian wajib, pesan validasi, dan halaman konfirmasi untuk detektor kirim worker", () => {
  const src = read("../src/routes/uji-portal.tsx"); // source halaman portal uji
  assert.match(src, /createFileRoute\("\/uji-portal"\)/); // wajib: rute /uji-portal
  assert.match(src, /noindex, nofollow/); // wajib: tidak diindeks mesin pencari
  assert.match(src, /const REQUIRED: Array<keyof Fields> = \["nama", "email", "telepon", "surat", "setuju"\]/); // wajib: lima isian wajib
  assert.match(src, /"Wajib diisi\."/); // wajib: pesan validasi 'Wajib diisi.'
  // Kalimat yang dikenali classifySubmitResult di worker sebagai konfirmasi.
  assert.match(src, /Terima kasih telah melamar/); // wajib: kalimat konfirmasi yang dikenali worker
  assert.match(src, /Lamaran Anda sudah kami terima/); // wajib: kalimat konfirmasi kedua
  // Tidak menyimpan atau mengirim data ke mana pun.
  assert.doesNotMatch(src, /supabase|fetch\(|apiFetch/); // dilarang: koneksi ke database atau jaringan
  assert.match(src, /bukan lowongan sungguhan/); // wajib: pernyataan bahwa ini bukan lowongan sungguhan
});

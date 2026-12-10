// TES pesan galat 409 "sudah pernah melamar" dari backend. Jenis: unit.
// Menguji: src/lib/apiErrors.ts (ApiError, describeApiError). Cara jalan: `node --test tests/alreadyApplied.test.ts`.
// Konsep: backend mengirim JSON {code, error}; frontend memilih teks yang ramah. Kode 409 = konflik (lamaran sudah ada).
// Padanan Laravel: tes handler exception yang mengubah HttpException 409 menjadi pesan JSON untuk pengguna.
import { test } from "node:test"; // `test` = satu kasus uji node:test
import assert from "node:assert/strict"; // assert strict
import { ApiError, describeApiError } from "../src/lib/apiErrors.ts"; // kelas galat HTTP dan fungsi penerjemah galat menjadi teks pengguna

// Yang dijamin: pesan backend yang dikenal (nama perusahaan dan tanggal) ditampilkan, ditambah petunjuk langkah Tolak.
// Bug yang dicegah: pengguna menekan setujui dua kali sehingga lamaran terkirim dobel.
test("409 already_applied menampilkan pesan backend (perusahaan, tanggal) plus langkah Tolak", () => {
  const body = JSON.stringify({ // badan respons JSON dari backend
    code: "already_applied", // kode galat yang dikenali
    error: "Kamu sudah mengirim lamaran ke Ajaia pada 28 Nov 2026. Lamaran tidak dikirim lagi agar tidak dobel.", // pesan backend yang menyebut perusahaan dan tanggal
  });
  const text = describeApiError(new ApiError(409, body)); // ubah galat 409 menjadi teks
  assert.match(text, /Ajaia pada 28 Nov 2026/); // nama perusahaan dan tanggal dari backend muncul
  assert.match(text, /Tolak persetujuan ini/); // petunjuk langkah yang harus dilakukan
});

// Yang dijamin: pesan backend yang tidak dikenal tidak ditampilkan mentah; dipakai teks bawaan.
test("409 already_applied tanpa pesan backend yang dikenal memakai teks bawaan", () => {
  const body = JSON.stringify({ code: "already_applied", error: "something else" }); // kode sama tetapi isi pesan tidak dikenal
  const text = describeApiError(new ApiError(409, body)); // ubah galat menjadi teks
  assert.match(text, /sudah pernah mengirim lamaran/); // teks bawaan menyebut sudah pernah mengirim lamaran
  assert.doesNotMatch(text, /something else/); // pesan asing tidak bocor ke pengguna
});

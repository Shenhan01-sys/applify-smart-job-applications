// Tes unit + pembaca-source untuk src/lib/formQuestions.ts (parseQuestions) dan src/components/AgentQuestions.tsx.
// Jalankan: node --test pada file tes ini. Tujuan: konteks grup pertanyaan (misal 'Riwayat Pekerjaan') dari formulir portal ikut tampil sebagai badge di kartu pertanyaan.
// Padanan Laravel: unit test transformer/resource untuk payload JSON, plus test tampilan komponen.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseQuestions } from "../src/lib/formQuestions.ts"; // fungsi yang diuji: membaca dan membersihkan daftar pertanyaan dari agen

// Tes unit: field context disanitasi (spasi ganda dirapikan, nilai kosong dibuang) dan dipertahankan.
test("U2-02: parseQuestions mempertahankan field context yang disanitasi untuk UI", () => {
  const qs = parseQuestions({ // masukan: dua pertanyaan dari agen
    questions: [ // array pertanyaan
      {
        key: "nama perusahaan", // kunci pertanyaan
        label: "Nama perusahaan",
        kind: "text",
        required: true,
        context: "  Riwayat Pekerjaan   ·  Pengalaman #1  ", // context kotor: spasi ganda dan titik tengah
      },
      {
        key: "posisi", // pertanyaan kedua
        label: "Posisi",
        kind: "text",
        context: "   ", // context hanya spasi: dianggap kosong
      },
    ],
  });
  assert.equal(qs.length, 2); // kedua pertanyaan tetap ada
  assert.equal(qs[0].context, "Riwayat Pekerjaan · Pengalaman #1"); // context dirapikan menjadi satu spasi
  assert.equal(qs[1].context, undefined); // context kosong menjadi undefined
});

// Tes pembaca-source: komponen pertanyaan merender badge konteks bila ada, dengan ukuran teks tidak di bawah 12px (keterbacaan).
test("U2-02: AgentQuestions merender badge konteks grup bila tersedia dengan ukuran teks >= 12px", () => {
  const src = readFileSync(new URL("../src/components/AgentQuestions.tsx", import.meta.url), "utf8"); // source komponen pertanyaan
  assert.match(src, /q\.context\s*&&/); // wajib: badge hanya muncul bila q.context ada
  assert.doesNotMatch(src, /text-\[1[01]px\]/); // dilarang: kelas ukuran font 10px atau 11px
});

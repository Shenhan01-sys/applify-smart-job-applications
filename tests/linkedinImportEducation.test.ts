// Tes unit untuk src/lib/linkedinImport.ts bagian pendidikan: IPK, skala IPK, dan tahun lulus tunggal.
// Jalankan: node --test pada file tes ini. Aturan: IPK dari server dibawa sampai baris education; IPK tak sah dibuang tetapi pendidikannya tetap masuk dengan catatan. Data sintetis.
// Padanan Laravel: unit test mapper data impor ke Eloquent dengan cast numerik.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_EXISTING, buildImportPlan, parseImportPreview, selectionFromPlan, defaultSelection, type ImportPreview } from "../src/lib/linkedinImport.ts"; // profil kosong, pembuat rencana, pembaca respons, pemilihan, dan tipe pratinjau

// Data di bawah ini SINTETIS: tokoh dan institusi fiktif.
//
// Laporan produksi: pengguna mengunggah CV biasa dan seksi Pendidikan profil kosong. Sisi server kini mengirim
// IPK (`gpa`, `max_gpa`) dan tahun lulus tunggal sebagai start_year = end_year. Sisi frontend harus membawa IPK
// sampai ke baris `education` dan tidak boleh membuang pendidikan hanya karena IPK-nya aneh.
const NOW = new Date("2026-11-20T10:00:00.000Z"); // waktu tetap agar tes deterministik

// Pembuat data pendidikan contoh; 'over' menimpa kolom tertentu.
const edu = (over: Record<string, unknown> = {}) => ({
  institution: "Universitas Fiktif Nusantara", // institusi fiktif
  degree: "S1",
  field_of_study: "Sistem Informasi",
  start_year: 2019, // tahun mulai
  end_year: 2023, // tahun selesai
  is_current: false,
  notes: [],
  ...over,
});

// Pembuat pratinjau dari daftar pendidikan.
const preview = (education: unknown[]) =>
  parseImportPreview({ // bungkus data seperti respons server
    success: true,
    preview: {
      profile: { full_name: "Dewi Lestari Sintetis" }, // profil sintetis
      experiences: [],
      education,
      certifications: [],
      achievements: [],
      skills: [],
      meta: { method: "ai", model: "m", pages: 1, truncated: false, dropped: {} },
      warnings: [],
    },
  }) as ImportPreview;

// Tes: IPK dan skala dari server dibawa; server lama tanpa IPK menghasilkan null.
test("parseImportPreview: IPK dan skala dari server dibawa; server lama tanpa IPK menghasilkan null", () => {
  const p = preview([edu({ gpa: 3.75, max_gpa: 4 }), edu({ institution: "Politeknik Fiktif", degree: "D3" }), edu({ institution: "Akademi Fiktif", degree: "D4", gpa: "3.5", max_gpa: null })]); // tiga pendidikan: IPK sah, tanpa IPK, IPK berupa teks
  assert.deepEqual(p.education.map((e) => [e.institution, e.gpa, e.max_gpa]), [ // kolom [institusi, IPK, skala]
    ["Universitas Fiktif Nusantara", 3.75, 4],
    ["Politeknik Fiktif", null, null],
    ["Akademi Fiktif", null, null], // bukan angka dari server: diabaikan, bukan ditebak
  ]);
});

// Tes: IPK masuk ke baris education dan tampil di detail dengan koma desimal.
test("buildImportPlan: IPK masuk ke baris education dan tampil di detail (koma desimal)", () => {
  const plan = buildImportPlan(preview([edu({ gpa: 3.75, max_gpa: 4 })]), EMPTY_EXISTING, NOW); // rencana dari satu pendidikan ber-IPK
  assert.equal(plan.education[0].status, "new"); // status new
  assert.match(plan.education[0].detail, /IPK 3,75\/4/); // detail menyebut IPK 3,75 dari 4
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  assert.deepEqual([sel.education[0].gpa, sel.education[0].max_gpa], [3.75, 4]); // baris yang akan ditulis memuat IPK dan skala
});

// Tes: skala IPK 100 (bukan 4) ikut tersimpan.
test("buildImportPlan: skala IPK 100 (bukan 4) ikut tersimpan", () => {
  const plan = buildImportPlan(preview([edu({ gpa: 85.5, max_gpa: 100 })]), EMPTY_EXISTING, NOW); // IPK 85,5 dari 100
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  assert.deepEqual([sel.education[0].gpa, sel.education[0].max_gpa], [85.5, 100]); // nilai tersimpan apa adanya
});

// Tes: IPK tidak sah (melebihi skala) dibuang, tetapi pendidikannya tetap masuk dengan catatan.
test("buildImportPlan: IPK yang tidak sah (melebihi skala) dibuang, pendidikannya tetap masuk dengan catatan", () => {
  const plan = buildImportPlan(preview([edu({ gpa: 4.5, max_gpa: 4 })]), EMPTY_EXISTING, NOW); // IPK 4,5 dari skala 4
  assert.equal(plan.education[0].status, "new", "pendidikan tidak boleh ikut hilang karena IPK-nya"); // pendidikan tidak boleh ikut hilang
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  assert.deepEqual([sel.education[0].gpa, sel.education[0].max_gpa], [null, null]); // IPK dan skala menjadi null
  assert.match(plan.education[0].notes.join(" "), /IPK/); // catatan menyebut IPK
});

// Tes: tahun lulus tunggal (start_year sama dengan end_year) dari CV valid dan bisa dipilih.
test("buildImportPlan: tahun lulus tunggal (start_year = end_year) dari CV valid dan bisa dipilih", () => {
  const plan = buildImportPlan(preview([edu({ start_year: 2023, end_year: 2023, notes: ["Hanya satu tahun (2023) tercantum di PDF."] })]), EMPTY_EXISTING, NOW); // satu tahun 2023 dengan catatan
  assert.equal(plan.education[0].status, "new"); // status new
  const sel = selectionFromPlan(plan, defaultSelection(plan));
  assert.deepEqual([sel.education[0].start_year, sel.education[0].end_year], [2023, 2023]); // kedua tahun 2023
  assert.deepEqual(plan.education[0].notes, ["Hanya satu tahun (2023) tercantum di PDF."]); // catatan dari server diteruskan
});

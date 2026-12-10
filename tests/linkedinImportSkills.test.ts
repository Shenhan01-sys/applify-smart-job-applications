// Tes unit untuk src/lib/linkedinImport.ts bagian skill dan petunjuk unggah: impor kini menerima PDF CV biasa selain PDF LinkedIn, dan skill dari CV digabung dengan skill yang ada tanpa duplikat.
// Jalankan: node --test pada file tes ini. Data sintetis (nama dan skill contoh), bukan data pengguna.
// Padanan Laravel: unit test service import dengan data contoh, memeriksa pesan validasi dan deteksi duplikat.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../src/lib/apiErrors.ts"; // kelas galat HTTP dari backend, dipakai untuk meniru respons 422
import {
  EMPTY_EXISTING, // profil kosong sebagai dasar
  LINKEDIN_PDF_HINT, // teks petunjuk unggah di kartu impor
  buildImportPlan, // membuat rencana impor
  defaultSelection,
  describeLinkedInImportError, // mengubah galat server menjadi pesan untuk pengguna
  parseImportPreview,
  selectionFromPlan,
  validateLinkedInPdfFile, // validasi berkas PDF sebelum diunggah
  type ExistingProfile,
  type ImportPreview,
} from "../src/lib/linkedinImport.ts";

// Data di bawah ini SINTETIS.
//
// Impor kini menerima PDF CV biasa (skill dibaca dari seksi Skills/Keahlian/Tools), bukan hanya PDF LinkedIn.
// Teks kartu harus mengatakannya, dan skill dari CV digabung dengan skill yang sudah ada tanpa duplikat.
const NOW = new Date("2026-11-20T10:00:00.000Z"); // waktu tetap agar tes deterministik

// Pembuat pratinjau dari daftar nama skill, lewat pembaca respons seperti aslinya.
const preview = (skills: string[]) =>
  parseImportPreview({ // bungkus data seperti respons server
    success: true,
    preview: {
      profile: { full_name: "Dewi Lestari Sintetis" }, // profil sintetis
      experiences: [],
      education: [],
      certifications: [],
      achievements: [],
      skills: skills.map((name) => ({ name, category: "technical", proficiency_level: 3 })), // tiap nama menjadi skill teknis tingkat 3
      meta: { method: "ai", model: "m", pages: 1, truncated: false, dropped: {} },
      warnings: [],
    },
  }) as ImportPreview;

// Pembuat profil 'sudah ada' berisi skill tertentu.
const existing = (names: string[]): ExistingProfile => ({ ...EMPTY_EXISTING, skills: names.map((name) => ({ name })) as ExistingProfile["skills"] });

// Tes: petunjuk kartu menyebut PDF LinkedIn (Lainnya, Simpan ke PDF) dan juga PDF CV biasa.
test("petunjuk kartu: menyebut PDF LinkedIn (Lainnya > Simpan ke PDF) dan PDF CV biasa", () => {
  assert.match(LINKEDIN_PDF_HINT, /PDF profil LinkedIn/); // menyebut PDF profil LinkedIn
  assert.match(LINKEDIN_PDF_HINT, /Lainnya \(More\)/); // menyebut menu Lainnya (More)
  assert.match(LINKEDIN_PDF_HINT, /Simpan ke PDF \(Save to PDF\)/);
  assert.match(LINKEDIN_PDF_HINT, /CV biasa/); // menyebut CV biasa
});

// Tes: pesan galat unggahan tidak lagi menyuruh PDF LinkedIn saja; CV biasa juga diterima.
test("pesan galat unggahan tidak lagi menyuruh memakai PDF LinkedIn saja: CV biasa juga diterima", () => {
  const notPdf = validateLinkedInPdfFile({ name: "cv.docx", size: 1000, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }); // berkas docx ditolak sebagai bukan PDF
  assert.equal(notPdf.ok, false); // tidak lolos
  assert.match((notPdf as { reason: string }).reason, /CV/); // alasannya menyebut CV
  for (const code of ["not_pdf", "pdf_no_text", "nothing_found", "pdf_too_long"]) { // empat kode galat dari server
    const msg = describeLinkedInImportError(new ApiError(422, JSON.stringify({ success: false, code, error: "x" }))); // ubah galat 422 menjadi pesan
    assert.match(msg, /CV/, code); // tiap pesan menyebut CV
  }
});

// Tes: skill dari CV digabung dengan yang sudah ada; duplikat (tanpa peduli huruf besar dan spasi) tidak ditambah.
test("skill dari CV digabung dengan skill yang sudah ada: duplikat (tanpa memandang huruf besar dan spasi) tidak ditambah", () => {
  const plan = buildImportPlan(preview(["python", "SQL", "POWER BI", "Excel", "excel"]), existing(["Python", "power bi"]), NOW); // lima skill di PDF, dua sudah ada di profil
  assert.deepEqual(plan.skills.map((s) => [s.title, s.status]), [ // status tiap skill
    ["python", "duplicate"],
    ["SQL", "new"],
    ["POWER BI", "duplicate"],
    ["Excel", "new"],
    ["excel", "duplicate"],
  ]);
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // pilihan bawaan menjadi muatan tulis
  assert.deepEqual(sel.skills.map((s) => s.name), ["SQL", "Excel"]); // hanya SQL dan Excel yang ditulis
});

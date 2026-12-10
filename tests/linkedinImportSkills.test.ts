// ============================================================================
// PENGUJIAN: Impor PDF profil/CV bagian keahlian (skills), petunjuk unggah, pesan galat CV biasa, & deduplikasi skill lintas kapitalisasi
// Menguji source:
//   - src/lib/linkedinImport.ts (LINKEDIN_PDF_HINT, EMPTY_EXISTING, buildImportPlan, defaultSelection, describeLinkedInImportError, parseImportPreview, selectionFromPlan, validateLinkedInPdfFile)
//   - src/lib/apiErrors.ts (ApiError untuk menyimulasikan respons galat 422 dari server)
// Jenis tes: unit test fungsi murni berbasis data sintetis (tanpa jaringan, tanpa unggah berkas sungguhan).
// Cara menjalankan: node --test tests/linkedinImportSkills.test.ts
// Konsep pengujian:
//   - node:test (test): menguji salinan petunjuk UI, pesan validasi/galat 422, dan rencana penggabungan skill tanpa duplikat.
//   - node:assert/strict (assert.equal, deepEqual, match): memverifikasi teks pesan bahasa Indonesia dan status `new` vs `duplicate`.
//   - Fixture sintetis (`preview()`, `existing()`, `NOW` beku): meniru payload JSON pratinjau server dan profil pengguna tanpa data pribadi nyata.
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit unit test pada kelas service impor dengan data provider sintetis dan simulasi respons validasi 422.
// ============================================================================

// Tes unit untuk src/lib/linkedinImport.ts bagian skill dan petunjuk unggah: impor kini menerima PDF CV biasa selain PDF LinkedIn, dan skill dari CV digabung dengan skill yang ada tanpa duplikat.
// Jalankan: node --test pada file tes ini. Data sintetis (nama dan skill contoh), bukan data pengguna.
// Padanan Laravel (Applify tidak memakai PHP): unit test service import dengan data contoh, memeriksa pesan validasi dan deteksi duplikat.
// Impor runner tes bawaan Node.js.
import { test } from "node:test";
// Impor modul asersi ketat bawaan Node.js.
import assert from "node:assert/strict";
import { ApiError } from "../src/lib/apiErrors.ts"; // kelas galat HTTP dari backend, dipakai untuk meniru respons 422
// Impor konstanta, fungsi impor, dan tipe data pratinjau dari modul impor profil PDF.
import {
  EMPTY_EXISTING, // profil kosong sebagai dasar pembuatan data uji
  LINKEDIN_PDF_HINT, // teks petunjuk unggah di kartu impor profil
  buildImportPlan, // membuat rencana impor dan menandai item baru vs duplikat
  defaultSelection, // memilih secara bawaan hanya item yang berstatus baru
  describeLinkedInImportError, // mengubah galat server menjadi pesan bahasa Indonesia untuk pengguna
  parseImportPreview, // mengurai payload JSON pratinjau dari backend
  selectionFromPlan, // menyusun payload simpan akhir dari item yang dicentang pengguna
  validateLinkedInPdfFile, // validasi jenis dan ukuran berkas PDF di klien sebelum diunggah
  type ExistingProfile, // tipe data profil pengguna yang sudah tersimpan
  type ImportPreview, // tipe hasil parse pratinjau impor
} from "../src/lib/linkedinImport.ts";

// Data di bawah ini SINTETIS.
//
// Impor kini menerima PDF CV biasa (skill dibaca dari seksi Skills/Keahlian/Tools), bukan hanya PDF LinkedIn.
// Teks kartu harus mengatakannya, dan skill dari CV digabung dengan skill yang sudah ada tanpa duplikat.
const NOW = new Date("2026-11-20T10:00:00.000Z"); // waktu tetap agar tes deterministik

// Fixture helper: membangun objek pratinjau impor dari daftar nama skill melalui parser resmi `parseImportPreview`.
const preview = (skills: string[]) =>
  parseImportPreview({ // bungkus data seperti respons server
    success: true, // penanda respons backend berhasil
    preview: {
      profile: { full_name: "Dewi Lestari Sintetis" }, // profil fiktif sintetis
      experiences: [], // tanpa riwayat kerja agar fokus pada skill
      education: [], // tanpa riwayat pendidikan
      certifications: [], // tanpa sertifikasi
      achievements: [], // tanpa penghargaan
      skills: skills.map((name) => ({ name, category: "technical", proficiency_level: 3 })), // tiap nama menjadi skill teknis tingkat 3
      meta: { method: "ai", model: "m", pages: 1, truncated: false, dropped: {} }, // metadata ekstraksi tiruan
      warnings: [], // tanpa peringatan
    },
  }) as ImportPreview;

// Fixture helper: membangun profil yang sudah memiliki daftar skill tertentu di database.
const existing = (names: string[]): ExistingProfile => ({ ...EMPTY_EXISTING, skills: names.map((name) => ({ name })) as ExistingProfile["skills"] });

// Menjamin: teks petunjuk unggah di kartu impor (`LINKEDIN_PDF_HINT`) menjelaskan dua opsi sekaligus — ekspor PDF profil LinkedIn (`Lainnya (More)` -> `Simpan ke PDF (Save to PDF)`) maupun PDF CV biasa.
// Kenapa penting: banyak pengguna tidak tahu bahwa mereka boleh langsung mengunggah CV PDF biasa tanpa harus mengekspor dari LinkedIn terlebih dahulu.
// Input: konstanta `LINKEDIN_PDF_HINT`.
// Harapan: memuat frasa "PDF profil LinkedIn", "Lainnya (More)", "Simpan ke PDF (Save to PDF)", dan "CV biasa".
test("petunjuk kartu: menyebut PDF LinkedIn (Lainnya > Simpan ke PDF) dan PDF CV biasa", () => {
  assert.match(LINKEDIN_PDF_HINT, /PDF profil LinkedIn/); // Arti: pengguna LinkedIn tetap mendapat panduan ekspor PDF profil.
  assert.match(LINKEDIN_PDF_HINT, /Lainnya \(More\)/); // Arti: petunjuk langkah menu dwibahasa (Indonesia & Inggris) tersedia.
  assert.match(LINKEDIN_PDF_HINT, /Simpan ke PDF \(Save to PDF\)/); // Arti: tombol tujuan ekspor PDF di LinkedIn disebut jelas.
  assert.match(LINKEDIN_PDF_HINT, /CV biasa/); // Arti: pengguna tahu berkas PDF CV biasa juga diterima oleh fitur impor ini.
});

// Menjamin: baik validator berkas di sisi klien (`validateLinkedInPdfFile`) maupun penerjemah galat 422 dari server (`describeLinkedInImportError`) menyebut "CV" sehingga tidak lagi menyesatkan pengguna bahwa hanya PDF LinkedIn yang diterima.
// Kenapa penting: pesan error yang masih berbunyi "unggah PDF LinkedIn" akan membuat pengguna CV biasa mengira berkasnya ditolak karena bukan dari LinkedIn.
// Input: berkas `.docx` ke validator klien dan 4 kode galat 422 (`not_pdf`, `pdf_no_text`, `nothing_found`, `pdf_too_long`) via `ApiError`.
// Harapan: berkas `.docx` ditolak dengan alasan menyebut "CV", dan keempat pesan galat server juga menyebut "CV".
test("pesan galat unggahan tidak lagi menyuruh memakai PDF LinkedIn saja: CV biasa juga diterima", () => {
  const notPdf = validateLinkedInPdfFile({ name: "cv.docx", size: 1000, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }); // berkas docx ditolak sebagai bukan PDF
  assert.equal(notPdf.ok, false); // Arti: berkas non-PDF tetap ditolak sebelum diunggah ke server.
  assert.match((notPdf as { reason: string }).reason, /CV/); // Arti: pesan penolakan tetap menyebut bahwa PDF CV juga didukung.
  for (const code of ["not_pdf", "pdf_no_text", "nothing_found", "pdf_too_long"]) { // empat kode galat validasi 422 dari backend
    const msg = describeLinkedInImportError(new ApiError(422, JSON.stringify({ success: false, code, error: "x" }))); // ubah galat 422 menjadi pesan ramah pengguna
    assert.match(msg, /CV/, code); // Arti: setiap varian pesan galat tetap menyebutkan CV agar konsisten dengan kemampuan fitur.
  }
});

// Menjamin: saat menggabungkan skill hasil impor CV ke profil yang sudah memiliki skill, duplikat lintas huruf besar-kecil (baik yang sudah ada di profil maupun yang berulang di dalam PDF itu sendiri) ditandai `"duplicate"` dan tidak ikut disimpan oleh pilihan bawaan.
// Kenapa penting: mencegah daftar keahlian profil pengguna penuh entri kembar seperti "Python" & "python" atau "Excel" & "excel" sesudah mengimpor CV.
// Input: pratinjau berisi `["python", "SQL", "POWER BI", "Excel", "excel"]` digabungkan ke profil yang sudah punya `["Python", "power bi"]`.
// Harapan: hanya `"SQL"` dan `"Excel"` pertama berstatus `"new"`, tiga lainnya `"duplicate"`, dan `selectionFromPlan` hanya menulis `["SQL", "Excel"]`.
test("skill dari CV digabung dengan skill yang sudah ada: duplikat (tanpa memandang huruf besar dan spasi) tidak ditambah", () => {
  const plan = buildImportPlan(preview(["python", "SQL", "POWER BI", "Excel", "excel"]), existing(["Python", "power bi"]), NOW); // lima skill di PDF, dua sudah ada di profil dan satu berulang di PDF
  assert.deepEqual(plan.skills.map((s) => [s.title, s.status]), [ // Arti: duplikat lintas huruf besar/kecil terhadap profil maupun intra-PDF ditandai `duplicate`.
    ["python", "duplicate"], // Sudah ada sebagai "Python" di profil.
    ["SQL", "new"], // Keahlian baru yang belum ada di profil.
    ["POWER BI", "duplicate"], // Sudah ada sebagai "power bi" di profil.
    ["Excel", "new"], // Kemunculan pertama "Excel" berstatus baru.
    ["excel", "duplicate"], // Kemunculan kedua "excel" di PDF yang sama otomatis ditandai duplikat.
  ]);
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // pilihan bawaan menjadi muatan tulis
  assert.deepEqual(sel.skills.map((s) => s.name), ["SQL", "Excel"]); // Arti: hanya dua skill yang benar-benar baru yang dikirim untuk disimpan ke database.
});

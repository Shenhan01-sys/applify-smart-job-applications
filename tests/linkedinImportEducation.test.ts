// ============================================================================
// PENGUJIAN: Impor PDF profil/CV bagian pendidikan — pelestarian IPK & skala (4 atau 100), pembuangan IPK tak valid tanpa menghapus pendidikan, dan tahun lulus tunggal
// Menguji source:
//   - src/lib/linkedinImport.ts (EMPTY_EXISTING, parseImportPreview, buildImportPlan, defaultSelection, selectionFromPlan)
// Jenis tes: unit test fungsi murni berbasis data pendidikan sintetis (tanpa jaringan maupun database).
// Cara menjalankan: node --test tests/linkedinImportEducation.test.ts
// Konsep pengujian:
//   - node:test (test): memverifikasi parsing IPK, tampilan desimal koma Indonesia, skala 100, penanganan IPK di luar skala, dan rentang tahun tunggal (`start_year === end_year`).
//   - node:assert/strict (assert.equal, deepEqual, match): memeriksa payload tulis `selectionFromPlan` dan catatan peringatan yang tetap diteruskan ke pengguna.
//   - Fixture sintetis (`edu()`, `preview()`, `NOW` beku): meniru respons ekstraksi PDF server dengan institusi dan tokoh fiktif tanpa memakai data pribadi nyata.
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit unit test pada mapper/DTO impor ke model Eloquent dengan validasi tipe numerik.
// ============================================================================

// Tes unit untuk src/lib/linkedinImport.ts bagian pendidikan: IPK, skala IPK, dan tahun lulus tunggal.
// Jalankan: node --test pada file tes ini. Aturan: IPK dari server dibawa sampai baris education; IPK tak sah dibuang tetapi pendidikannya tetap masuk dengan catatan. Data sintetis.
// Padanan Laravel (Applify tidak memakai PHP): unit test mapper data impor ke Eloquent dengan cast numerik.
// Impor runner tes bawaan Node.js.
import { test } from "node:test";
// Impor modul asersi ketat bawaan Node.js.
import assert from "node:assert/strict";
// Impor fungsi pratinjau, pembuat rencana impor, dan pembuat payload simpan dari modul impor profil.
import { EMPTY_EXISTING, buildImportPlan, parseImportPreview, selectionFromPlan, defaultSelection, type ImportPreview } from "../src/lib/linkedinImport.ts"; // profil kosong, pembuat rencana, pembaca respons, pemilihan, dan tipe pratinjau

// Data di bawah ini SINTETIS: tokoh dan institusi fiktif.
//
// Laporan produksi: pengguna mengunggah CV biasa dan seksi Pendidikan profil kosong. Sisi server kini mengirim
// IPK (`gpa`, `max_gpa`) dan tahun lulus tunggal sebagai start_year = end_year. Sisi frontend harus membawa IPK
// sampai ke baris `education` dan tidak boleh membuang pendidikan hanya karena IPK-nya aneh.
const NOW = new Date("2026-11-20T10:00:00.000Z"); // waktu tetap agar tes deterministik

// Fixture helper: membangun satu objek pendidikan sintetis yang bidang-bidangnya dapat ditimpa lewat `over`.
const edu = (over: Record<string, unknown> = {}) => ({
  institution: "Universitas Fiktif Nusantara", // nama institusi fiktif
  degree: "S1", // jenjang sarjana default
  field_of_study: "Sistem Informasi", // jurusan default
  start_year: 2019, // tahun mulai studi
  end_year: 2023, // tahun selesai studi
  is_current: false, // status sudah lulus
  notes: [], // tanpa catatan awal
  ...over, // timpa kolom spesifik sesuai skenario uji
});

// Fixture helper: membungkus daftar pendidikan ke format respons JSON server lalu mengurainya lewat `parseImportPreview`.
const preview = (education: unknown[]) =>
  parseImportPreview({ // bungkus data seperti respons server
    success: true, // respons sukses dari backend
    preview: {
      profile: { full_name: "Dewi Lestari Sintetis" }, // profil sintetis
      experiences: [], // tanpa pengalaman agar fokus pada pendidikan
      education, // daftar pendidikan yang diuji
      certifications: [], // tanpa sertifikasi
      achievements: [], // tanpa penghargaan
      skills: [], // tanpa keahlian
      meta: { method: "ai", model: "m", pages: 1, truncated: false, dropped: {} }, // metadata ekstraksi tiruan
      warnings: [], // tanpa peringatan global
    },
  }) as ImportPreview;

// Menjamin: `parseImportPreview` mempertahankan nilai numerik `gpa` dan `max_gpa` dari server, mengisi `null` untuk respons server lama tanpa field IPK, dan mengabaikan nilai IPK bertipe string alih-alih menebaknya.
// Kenapa penting: menjaga kompatibilitas mundur lintas versi backend dan memastikan hanya angka IPK sah yang diteruskan ke lapisan rencana impor.
// Input: 3 baris pendidikan — IPK numerik 3.75/4, tanpa IPK (server lama), dan IPK bertipe string `"3.5"`.
// Harapan: berturut-turut menghasilkan `[3.75, 4]`, `[null, null]`, dan `[null, null]`.
test("parseImportPreview: IPK dan skala dari server dibawa; server lama tanpa IPK menghasilkan null", () => {
  const p = preview([edu({ gpa: 3.75, max_gpa: 4 }), edu({ institution: "Politeknik Fiktif", degree: "D3" }), edu({ institution: "Akademi Fiktif", degree: "D4", gpa: "3.5", max_gpa: null })]); // tiga pendidikan: IPK sah, tanpa IPK, IPK berupa teks
  assert.deepEqual(p.education.map((e) => [e.institution, e.gpa, e.max_gpa]), [ // Arti: hanya IPK bertipe angka sah yang dibawa; absen atau bukan angka menjadi null.
    ["Universitas Fiktif Nusantara", 3.75, 4], // IPK dan skala numerik terbaca utuh.
    ["Politeknik Fiktif", null, null], // Baris tanpa kolom IPK aman menjadi null.
    ["Akademi Fiktif", null, null], // Nilai string `"3.5"` tidak ditebak/dipaksa jadi angka.
  ]);
});

// Menjamin: `buildImportPlan` memformat IPK dengan koma desimal gaya Indonesia (`IPK 3,75/4`) di teks detail pratinjau, dan `selectionFromPlan` meneruskan nilai numerik `[3.75, 4]` sampai payload simpan database.
// Kenapa penting: memastikan angka IPK yang sudah diekstrak dari CV benar-benar sampai ke tabel `education` (tidak hilang di tengah jalan antara pratinjau dan simpan).
// Input: satu pendidikan S1 dengan `gpa: 3.75` dan `max_gpa: 4`.
// Harapan: status `"new"`, teks detail memuat `IPK 3,75/4`, dan payload tulis memuat `[3.75, 4]`.
test("buildImportPlan: IPK masuk ke baris education dan tampil di detail (koma desimal)", () => {
  const plan = buildImportPlan(preview([edu({ gpa: 3.75, max_gpa: 4 })]), EMPTY_EXISTING, NOW); // rencana dari satu pendidikan ber-IPK
  assert.equal(plan.education[0].status, "new"); // Arti: entri pendidikan ditandai baru dan dicentang otomatis untuk disimpan.
  assert.match(plan.education[0].detail, /IPK 3,75\/4/); // Arti: pratinjau UI menampilkan desimal dengan koma sesuai konvensi Indonesia.
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // bangun payload tulis dari pilihan default
  assert.deepEqual([sel.education[0].gpa, sel.education[0].max_gpa], [3.75, 4]); // Arti: angka IPK dan skala aslinya diteruskan utuh ke payload simpan DB.
});

// Menjamin: skala IPK non-4 seperti skala 100 (`85.5 / 100`) tetap dipertahankan apa adanya tanpa dipotong atau dianggap tidak valid.
// Kenapa penting: lulusan SMA/SMK atau universitas luar negeri sering mencantumkan nilai berskala 100 di CV; mengasumsikan skala selalu 4 akan membuang nilai sah mereka.
// Input: satu pendidikan dengan `gpa: 85.5` dan `max_gpa: 100`.
// Harapan: payload simpan memuat `[85.5, 100]`.
test("buildImportPlan: skala IPK 100 (bukan 4) ikut tersimpan", () => {
  const plan = buildImportPlan(preview([edu({ gpa: 85.5, max_gpa: 100 })]), EMPTY_EXISTING, NOW); // IPK 85,5 dari skala 100
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // konversi ke payload simpan
  assert.deepEqual([sel.education[0].gpa, sel.education[0].max_gpa], [85.5, 100]); // Arti: skala 100 disimpan apa adanya tanpa pembatasan skala 4.
});

// Menjamin: apabila IPK tidak masuk akal (mis. 4.5 pada skala 4), hanya nilai IPK/skalanya yang dibersihkan menjadi `null` disertai catatan peringatan, sedangkan baris pendidikannya TETAP masuk berstatus `"new"`.
// Kenapa penting: mencegah kegagalan satu angka IPK yang salah baca OCR menyebabkan seluruh riwayat pendidikan kandidat hilang dari impor profil.
// Input: satu pendidikan dengan `gpa: 4.5` dan `max_gpa: 4`.
// Harapan: status pendidikan tetap `"new"`, payload simpan memiliki `[null, null]`, dan `notes` menyebut alasan terkait `IPK`.
test("buildImportPlan: IPK yang tidak sah (melebihi skala) dibuang, pendidikannya tetap masuk dengan catatan", () => {
  const plan = buildImportPlan(preview([edu({ gpa: 4.5, max_gpa: 4 })]), EMPTY_EXISTING, NOW); // IPK 4,5 melebihi skala maksimum 4
  assert.equal(plan.education[0].status, "new", "pendidikan tidak boleh ikut hilang karena IPK-nya"); // Arti: baris pendidikan tetap disimpan agar profil tidak kosong.
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // bangun payload simpan
  assert.deepEqual([sel.education[0].gpa, sel.education[0].max_gpa], [null, null]); // Arti: angka IPK tak valid dibersihkan menjadi null sebelum masuk DB.
  assert.match(plan.education[0].notes.join(" "), /IPK/); // Arti: pengguna diberi catatan bahwa IPK tidak valid dilewati agar bisa diperiksa manual.
});

// Menjamin: CV yang hanya mencantumkan satu tahun kelulusan (dikirim server sebagai `start_year === end_year`, mis. 2023) diterima sebagai pendidikan sah berstatus `"new"` dan catatan penjelas dari server diteruskan utuh.
// Kenapa penting: banyak CV biasa hanya menulis "S1 Sistem Informasi — 2023" tanpa tahun masuk; menolak `start_year === end_year` sebelumnya membuat seksi Pendidikan kosong total saat mengimpor CV biasa.
// Input: satu pendidikan dengan `start_year: 2023`, `end_year: 2023`, dan catatan `"Hanya satu tahun (2023) tercantum di PDF."`.
// Harapan: status `"new"`, payload simpan memuat `[2023, 2023]`, dan `notes` diteruskan apa adanya.
test("buildImportPlan: tahun lulus tunggal (start_year = end_year) dari CV valid dan bisa dipilih", () => {
  const plan = buildImportPlan(preview([edu({ start_year: 2023, end_year: 2023, notes: ["Hanya satu tahun (2023) tercantum di PDF."] })]), EMPTY_EXISTING, NOW); // satu tahun 2023 dengan catatan
  assert.equal(plan.education[0].status, "new"); // Arti: tahun tunggal dari CV tetap lolos sebagai entri baru yang bisa dicentang.
  const sel = selectionFromPlan(plan, defaultSelection(plan)); // bangun payload simpan
  assert.deepEqual([sel.education[0].start_year, sel.education[0].end_year], [2023, 2023]); // Arti: kedua tahun 2023 tersimpan konsisten ke database.
  assert.deepEqual(plan.education[0].notes, ["Hanya satu tahun (2023) tercantum di PDF."]); // Arti: catatan konteks dari server tetap tampil di kartu pratinjau untuk pengguna.
});

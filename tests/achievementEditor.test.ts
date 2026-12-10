// TES editor penghargaan dan publikasi di halaman Profil. Jenis: unit (validator murni) + pembaca teks (pengaitan React).
// Menguji: src/lib/profileForms.ts (validateAchievementForm, achievementToForm, sortAchievements, achievementDetails, dst.),
// src/lib/linkedinImport.ts (ekspor ulang aturan yang sama), src/components/profile/ProfileEditors.tsx dan src/routes/profile.tsx.
// Cara jalan: `node --test tests/achievementEditor.test.ts`.
// Konsep: sebagian tes memanggil fungsi murni dengan data contoh; sebagian membaca source sebagai teks karena suite ini tanpa DOM.
// Padanan Laravel: FormRequest rules() diuji lewat validator tanpa HTTP; tes Blade diganti pencocokan teks.
// Data uji (fixture): okForm() membuat formulir sah, tiap tes menimpa satu field untuk memicu satu galat.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // membaca source sebagai teks untuk tes pengaitan
// Fungsi dan konstanta yang diuji dari profileForms.ts: batas panjang, validator, pengubah baris <-> formulir, pengurutan.
import {
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENT_DESCRIPTION_MAX,
  ACHIEVEMENT_ISSUER_MAX,
  ACHIEVEMENT_TITLE_MAX,
  achievementCategoryLabel,
  achievementDetails,
  achievementToForm,
  checkAchievement,
  emptyAchievementForm,
  sortAchievements,
  validateAchievement,
  validateAchievementForm,
  type AchievementForm,
} from "../src/lib/profileForms.ts";
// Modul impor LinkedIn diimpor utuh untuk memastikan ia memakai validator yang sama.
import * as importLib from "../src/lib/linkedinImport.ts";

// Editor penghargaan dan publikasi (tabel achievements). Logika murni dites langsung; bagian React dites dengan
// membaca teks sumber, seperti tes lain di folder ini (suite ini tanpa DOM).
// Pembaca file source relatif terhadap file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
// Tanggal "sekarang" dibekukan agar tes tidak berubah saat tanggal sebenarnya berganti.
const NOW = new Date("2026-11-20T10:00:00Z");

// Pabrik formulir sah (factory); `over` menimpa field tertentu. Padanan: factory()->make([...override]) di Laravel.
const okForm = (over: Partial<AchievementForm> = {}): AchievementForm => ({
  ...emptyAchievementForm(), // mulai dari formulir kosong bawaan
  title: "Juara 1 Lomba Karya Tulis", // judul sah
  issuer: "Kemendikbudristek", // penyelenggara sah
  achievement_date: "2025-08", // bulan prestasi sah
  description: "Kategori mahasiswa.", // deskripsi sah
  ...over, // timpa dengan field yang diminta tes
});

// ---------------------------------------------------------------------------------------------
// validator
// ---------------------------------------------------------------------------------------------

// Yang dijamin: formulir sah berubah menjadi baris database (tanggal jadi YYYY-MM-01, field kosong jadi null).
// Bug yang dicegah: string kosong atau spasi tersimpan sebagai data di database.
test("validateAchievementForm: formulir sah menjadi baris database (tanggal YYYY-MM-01, kosong menjadi null)", () => {
  const r = validateAchievementForm(okForm(), NOW); // validasi formulir sah pada waktu NOW
  assert.ok(r.ok); // hasil harus ok
  assert.deepEqual(r.row, { // deepEqual: baris database hasilnya sama persis, field demi field
    title: "Juara 1 Lomba Karya Tulis", // judul tanpa spasi tepi
    category: "award", // kategori default "award"
    issuer: "Kemendikbudristek", // penyelenggara
    achievement_date: "2025-08-01", // "2025-08" jadi tanggal penuh tanggal 1
    description: "Kategori mahasiswa.", // deskripsi
    is_featured: false, // belum diunggulkan
  });
  const bare = validateAchievementForm(okForm({ title: "  Publikasi X  ", category: "publication", issuer: "", achievement_date: "", description: "  " }), NOW); // kasus kedua: judul berspasi, penyelenggara dan deskripsi kosong
  assert.ok(bare.ok); // ok
  assert.deepEqual(bare.row, { title: "Publikasi X", category: "publication", issuer: null, achievement_date: null, description: null, is_featured: false }); // spasi dipangkas, yang kosong menjadi null
});

// Yang dijamin: hanya tiga jenis (award, publication, other) yang diterima.
test("validateAchievementForm: tiga pilihan jenis diterima, selain itu ditolak", () => {
  assert.deepEqual(ACHIEVEMENT_CATEGORIES.map((c) => [c.value, c.label]), [["award", "Penghargaan"], ["publication", "Publikasi"], ["other", "Lainnya"]]); // daftar jenis dan labelnya persis ketiga pilihan ini
  for (const c of ACHIEVEMENT_CATEGORIES) assert.ok(validateAchievementForm(okForm({ category: c.value }), NOW).ok, c.value); // setiap jenis sah lolos validasi; argumen terakhir = pesan bila gagal
  const bad = validateAchievementForm(okForm({ category: "patent" }), NOW); // jenis "patent" tidak dikenal
  assert.ok(!bad.ok); // harus ditolak
  assert.match(bad.errors.category ?? "", /penghargaan, publikasi, atau lainnya/); // pesan galat menyebut tiga pilihan yang sah
});

// Yang dijamin: setiap field yang melanggar batas mendapat galat sendiri (judul, penyelenggara, deskripsi, tanggal).
test("validateAchievementForm: galat per kolom untuk judul, penyelenggara, deskripsi, dan tanggal", () => {
  // Input: judul kosong, penyelenggara dan deskripsi 1 karakter di atas batas, tanggal masa depan.
  const r = validateAchievementForm(
    okForm({
      title: "",
      issuer: "i".repeat(ACHIEVEMENT_ISSUER_MAX + 1),
      description: "d".repeat(ACHIEVEMENT_DESCRIPTION_MAX + 1),
      achievement_date: "2027-01",
    }),
    NOW,
  );
  assert.ok(!r.ok); // hasil harus tidak ok
  assert.match(r.errors.title ?? "", /Judul kosong/); // galat judul kosong
  assert.match(r.errors.issuer ?? "", /maksimal 120/); // galat batas 120 karakter penyelenggara
  assert.match(r.errors.description ?? "", /maksimal 2000/); // galat batas 2000 karakter deskripsi
  assert.match(r.errors.achievement_date ?? "", /masa depan/); // galat tanggal masa depan
  assert.equal(r.errors.category, undefined); // kategori tidak salah, jadi tidak ada galatnya

  assert.match((validateAchievementForm(okForm({ title: "x".repeat(ACHIEVEMENT_TITLE_MAX + 1) }), NOW) as any).errors.title, /maksimal 200/); // judul 201 karakter ditolak (batas 200)
  assert.ok(validateAchievementForm(okForm({ title: "x".repeat(ACHIEVEMENT_TITLE_MAX) }), NOW).ok); // judul tepat 200 karakter sah (nilai batas masih boleh)
  assert.match((validateAchievementForm(okForm({ achievement_date: "1949-12" }), NOW) as any).errors.achievement_date, /sebelum 1950/); // tahun sebelum 1950 ditolak
  assert.match((validateAchievementForm(okForm({ achievement_date: "bulan lalu" }), NOW) as any).errors.achievement_date, /tidak valid/); // teks bukan tanggal ditolak
  assert.ok(validateAchievementForm(okForm({ achievement_date: "2026-11" }), NOW).ok, "bulan ini sah"); // bulan berjalan masih sah
});

// Yang dijamin: impor PDF LinkedIn dan editor memakai SATU aturan validasi, bukan dua salinan yang bisa berbeda.
test("Satu sumber aturan: impor PDF LinkedIn dan editor memakai fungsi yang sama", () => {
  // linkedinImport mengekspor ulang validator dan batas dari profileForms, bukan salinan.
  // linkedinImport mengekspor ulang validator dan batas dari profileForms, bukan salinan.
  assert.equal(importLib.validateAchievement, validateAchievement); // fungsi yang diekspor ulang adalah objek fungsi yang sama (identitas, bukan sekadar mirip)
  assert.equal(importLib.ACHIEVEMENT_TITLE_MAX, ACHIEVEMENT_TITLE_MAX); // batas judul sama
  assert.equal(importLib.ACHIEVEMENT_ISSUER_MAX, ACHIEVEMENT_ISSUER_MAX); // batas penyelenggara sama
  assert.equal(importLib.ACHIEVEMENT_DESCRIPTION_MAX, ACHIEVEMENT_DESCRIPTION_MAX); // batas deskripsi sama
  // Impor tetap hanya menerima award dan publication; "other" khusus editor.
  // Impor tetap hanya menerima award dan publication; "other" khusus editor.
  assert.equal(validateAchievement({ title: "x", category: "other", issuer: null, achievement_date: null, description: null }, NOW).ok, false); // validator impor menolak kategori "other"
  assert.equal(checkAchievement({ title: "x", category: "other", issuer: null, achievement_date: null, description: null }, NOW, ["award", "publication", "other"]).ok, true); // checkAchievement dengan daftar kategori yang diperluas menerimanya
  const src = read("../src/lib/linkedinImport.ts"); // baca source linkedinImport sebagai teks
  assert.doesNotMatch(src, /export function validateAchievement/, "validator tidak boleh ditulis dua kali"); // tidak boleh ada deklarasi validateAchievement kedua di file ini
});

// ---------------------------------------------------------------------------------------------
// baris lama dan pengurutan
// ---------------------------------------------------------------------------------------------

// Yang dijamin: baris lama dengan category di luar tiga jenis ditampilkan sebagai Lainnya tetapi nilai lamanya tidak hilang saat disimpan.
test("achievementToForm: nilai category lama menjadi Lainnya dan tetap dipertahankan saat disimpan", () => {
  const legacy = achievementToForm({ title: "Open Source Contributor", category: "community", issuer: null, achievement_date: null, description: "x", is_featured: true }); // data lama: kategori "community" dari versi sebelumnya
  assert.equal(legacy.category, "other"); // ditampilkan sebagai "other"
  assert.equal(legacy.legacy_category, "community"); // nilai asli dititipkan di legacy_category
  assert.equal(legacy.is_featured, true); // tanda unggulan terbawa
  const saved = validateAchievementForm(legacy, NOW); // simpan lagi tanpa ganti jenis
  assert.ok(saved.ok); // ok
  assert.equal(saved.row.category, "community", "menyimpan tanpa mengganti jenis tidak mengubah nilai lama"); // nilai lama tetap tertulis ke database
  assert.equal(saved.row.is_featured, true, "tanda unggulan tidak hilang saat diubah"); // tanda unggulan tidak hilang
  // Bila pengguna memilih jenis lain, nilai lama tidak dipakai lagi.
  // Bila pengguna memilih jenis lain, nilai lama tidak dipakai lagi.
  const moved = validateAchievementForm({ ...legacy, category: "publication" }, NOW); // ganti jenis ke publication
  assert.ok(moved.ok); // ok
  assert.equal(moved.row.category, "publication"); // jenis baru yang tersimpan

  const award = achievementToForm({ title: "A", category: "award", issuer: "I", achievement_date: "2024-03-01", description: null }); // baris baru lengkap
  assert.deepEqual(award, { title: "A", category: "award", issuer: "I", achievement_date: "2024-03", description: "", is_featured: false, legacy_category: "" }); // bentuk formulir hasil konversi: tanggal dipotong ke YYYY-MM, null jadi string kosong
  assert.equal(achievementToForm({ title: "B", category: null }).category, "other"); // kategori null menjadi other
  assert.equal(achievementToForm({ title: "B", category: null }).legacy_category, ""); // legacy kosong karena tidak ada nilai lama
});

// Yang dijamin: label jenis dalam bahasa Indonesia dan urutan daftar (unggulan dulu, lalu terbaru, tanpa tanggal terakhir).
test("achievementCategoryLabel dan sortAchievements: unggulan dulu, lalu terbaru, tanpa tanggal terakhir", () => {
  assert.equal(achievementCategoryLabel("award"), "Penghargaan"); // award -> Penghargaan
  assert.equal(achievementCategoryLabel("publication"), "Publikasi"); // publication -> Publikasi
  for (const v of ["other", "community", "competition", null, undefined, ""]) assert.equal(achievementCategoryLabel(v), "Lainnya"); // nilai lain atau kosong -> Lainnya

  const items = [ // data urutan acak
    { title: "Tanpa tanggal", achievement_date: null },
    { title: "Lama", achievement_date: "2019-05-01" },
    { title: "Baru", achievement_date: "2025-05-01" },
    { title: "Unggulan lama", achievement_date: "2018-01-01", is_featured: true },
  ];
  assert.deepEqual(sortAchievements(items).map((x) => x.title), ["Unggulan lama", "Baru", "Lama", "Tanpa tanggal"]); // unggulan dulu, lalu tanggal terbaru, tanpa tanggal paling akhir
  assert.deepEqual(items.map((x) => x.title), ["Tanpa tanggal", "Lama", "Baru", "Unggulan lama"], "tidak mengubah urutan masukan"); // array asli tidak berubah (fungsi tidak mengubah masukan)
});

// ---------------------------------------------------------------------------------------------
// pengaitan React
// ---------------------------------------------------------------------------------------------

// Yang dijamin: komponen editor punya daftar, tambah, ubah, hapus dengan konfirmasi, label Indonesia, dan input bulan.
// Tes pembaca teks: regex dicocokkan ke potongan source mulai dari `export function AchievementEditor` sampai akhir file.
test("Editor: daftar, tambah, ubah, hapus dengan konfirmasi, label Indonesia, pilihan jenis, bulan dan tahun", () => {
  const src = read("../src/components/profile/ProfileEditors.tsx"); // baca source ProfileEditors
  const editor = src.slice(src.indexOf("export function AchievementEditor")); // ambil hanya bagian komponen AchievementEditor
  assert.match(editor, /validateAchievementForm\(form, now\)/); // editor memanggil validateAchievementForm(form, now) sebelum simpan
  assert.match(editor, /onSave\(res\.row, editing === "new" \? null : editing\)/); // onSave menerima baris hasil validasi dan id yang sedang diubah (null untuk baru)
  assert.match(editor, /sortAchievements\(items\)/); // daftar diurutkan lewat sortAchievements
  assert.match(editor, /<DeleteButton onConfirm=\{\(\) => remove\(a\.id\)\}/, "hapus lewat tombol konfirmasi yang sama dengan editor lain"); // hapus memakai DeleteButton konfirmasi yang sama dengan editor lain
  assert.match(editor, /achievementToForm\(a\)/); // mengisi formulir dari item lewat achievementToForm
  assert.match(editor, /ACHIEVEMENT_CATEGORIES\.map\(\(c\) => <option key=\{c\.value\} value=\{c\.value\}>\{c\.label\}<\/option>\)/); // pilihan jenis dibuat dari ACHIEVEMENT_CATEGORIES
  assert.match(editor, /type="month"/); // input bertipe month (bulan dan tahun)
  for (const label of ["Judul", "Jenis", "Penyelenggara atau penerbit (opsional)", "Bulan dan tahun (opsional)", "Deskripsi (opsional)", "Tambah Penghargaan atau Publikasi", "Belum ada penghargaan atau publikasi"]) { // label teks antarmuka yang harus ada
    assert.ok(editor.includes(label), label); // includes: potongan teks harus ada persis; argumen kedua = pesan bila gagal
  }
  assert.doesNotMatch(editor, /—|–/, "tanpa em dash atau en dash di teks antarmuka"); // teks UI tidak boleh memuat em dash atau en dash (aturan gaya)
  // Aturan hanya berasal dari profileForms.ts, tidak ditulis ulang di komponen.
  // aturan hanya dari profileForms.ts, tidak ditulis ulang di komponen
  assert.doesNotMatch(editor, /maksimal \d+ karakter/i); // komponen tidak boleh punya pesan batas karakter sendiri
});

// Yang dijamin: editor dipasang di langkah 3 halaman Profil dan menyimpan lewat profileService (mode demo tidak menyentuh database).
test("Profil: editor dipasang di langkah 3 dan menyimpan lewat profileService (mode demo tidak menyentuh database)", () => {
  const src = read("../src/routes/profile.tsx"); // baca source halaman Profil
  assert.match(src, /import \{[^}]*AchievementEditor[^}]*\} from "@\/components\/profile\/ProfileEditors"/); // AchievementEditor diimpor dari ProfileEditors
  const step3 = src.slice(src.indexOf("{step === 3 && ("), src.indexOf("{step === 4 && (")); // ambil bagian JSX langkah 3 (antara penanda langkah 3 dan 4)
  assert.match(step3, /Penghargaan dan Publikasi/); // judul bagian
  assert.match(step3, /<AchievementEditor items=\{achievements\} onSave=\{saveAchievement\} onDelete=\{deleteAchievement\}/); // editor menerima daftar, onSave, onDelete
  const save = src.slice(src.indexOf("const saveAchievement"), src.indexOf("const deleteAchievement")); // ambil fungsi saveAchievement
  assert.match(save, /isMockMode\(\)/); // mode demo dicek dulu supaya tidak menulis ke database
  assert.match(save, /profileService\.updateAchievement\(id, row\)/); // mengubah baris lewat updateAchievement
  assert.match(save, /profileService\.createAchievement\(row\)/); // menambah baris lewat createAchievement
  assert.match(save, /if \(res\.error\) throw new Error\(res\.error\.message\)/); // galat dari server dilempar agar UI menampilkannya
  assert.match(save, /setAchievements\(/); // state daftar diperbarui setelah simpan
  const del = src.slice(src.indexOf("const deleteAchievement"), src.indexOf("const saveSkill")); // ambil fungsi deleteAchievement
  assert.match(del, /profileService\.deleteAchievement\(id\)/); // hapus lewat deleteAchievement(id)
  assert.match(del, /setAchievements\(\(prev\) => prev\.filter/); // state diperbarui dengan membuang item yang dihapus
  assert.match(src, /serta penghargaan dan publikasi\. Setiap entri langsung tersimpan saat kamu menekan Simpan di kartunya/); // teks bantuan di halaman tepat seperti yang dijanjikan
});

// Yang dijamin: keterangan penghargaan ikut tampil; NULL, spasi, atau bukan string menjadi kosong.
test("achievementDetails: keterangan ikut ditampilkan, NULL atau spasi saja menjadi kosong", () => {
  const full = achievementDetails({ category: "award", issuer: " Kemendikbudristek ", achievement_date: "2025-08-01", description: "  Kategori mahasiswa.  " }); // item dengan spasi di sekitar penyelenggara dan keterangan
  assert.equal(full.description, "Kategori mahasiswa."); // keterangan dipangkas
  assert.match(full.meta, /^Penghargaan · Kemendikbudristek · /); // meta: Jenis · Penyelenggara · tanggal
  for (const d of [null, undefined, "", "   \n", 5]) assert.equal(achievementDetails({ category: "award", description: d }).description, ""); // nilai kosong atau bukan string menjadi string kosong
  assert.equal(achievementDetails({ category: null, issuer: null, achievement_date: null, description: "x" }).meta, "Lainnya", "baris lama tanpa jenis tetap punya teks"); // baris lama tanpa jenis tetap punya teks meta "Lainnya"
});

// Yang dijamin: pratinjau CV dan daftar langkah 3 memakai achievementDetails supaya keterangan tidak hilang di pratinjau.
test("Pratinjau CV dan daftar langkah 3 memakai achievementDetails: keterangan tidak lagi hilang di pratinjau", () => {
  const editor = read("../src/components/profile/ProfileEditors.tsx"); // baca source editor
  assert.match(editor.slice(editor.indexOf("export function AchievementEditor")), /const \{ meta, description \} = achievementDetails\(a\)/); // komponen editor memakai achievementDetails
  const src = read("../src/routes/profile.tsx"); // baca source halaman Profil
  const preview = src.slice(src.indexOf("{/* Achievements */}"), src.indexOf("{/* Blind Mode Notice */}")); // ambil bagian pratinjau penghargaan
  assert.match(preview, /const \{ meta, description \} = achievementDetails\(a\)/); // pratinjau memakai fungsi yang sama
  assert.match(preview, /\{description && <p [^>]*>\{description\}<\/p>\}/); // keterangan dirender hanya bila ada
});

// Yang dijamin: pratinjau CV menampilkan penghargaan terurut dengan jenis, penyelenggara, bulan, dan keterangan.
test("Pratinjau CV: penghargaan dan publikasi tampil, terurut, dengan jenis, penyelenggara, bulan, dan keterangan", () => {
  const src = read("../src/routes/profile.tsx"); // baca source halaman Profil
  const preview = src.slice(src.indexOf("{/* Achievements */}"), src.indexOf("{/* Blind Mode Notice */}")); // ambil bagian pratinjau penghargaan
  assert.match(preview, /Penghargaan dan Publikasi/); // judul bagian
  assert.match(preview, /Belum ada penghargaan atau publikasi/); // teks kosong saat belum ada data
  assert.match(preview, /sortAchievements\(achievements\)\.map/); // daftar diurutkan sebelum dipetakan
  assert.match(preview, /<p className="text-muted-foreground">\{meta\}<\/p>/); // baris meta ditampilkan
  // letaknya di dalam panel Pratinjau CV, sesudah Sertifikasi
  // letaknya di dalam panel Pratinjau CV, sesudah Sertifikasi
  assert.ok(src.indexOf("{/* Certifications */}") < src.indexOf("{/* Achievements */}")); // bagian penghargaan muncul setelah bagian sertifikasi
  assert.ok(src.indexOf("Pratinjau CV") < src.indexOf("{/* Achievements */}")); // dan setelah judul Pratinjau CV
});

// Yang dijamin: kalimat lama "halaman Profil belum punya daftar" sudah dihapus dari kartu impor karena editornya kini ada.
test("Kartu impor: kalimat 'halaman Profil belum punya daftar' sudah dihapus", () => {
  const card = read("../src/components/profile/LinkedInImportCard.tsx"); // baca source kartu impor
  assert.doesNotMatch(card, /belum punya daftar/); // kalimat lama tidak boleh ada
  assert.doesNotMatch(card, /halaman Profil belum/); // variasi kalimat lama juga tidak boleh ada
  assert.match(card, /key === "skills"/, "catatan skill tetap ada"); // catatan skill tetap ada
  const page = read("../src/routes/profile.tsx"); // baca source halaman Profil
  assert.doesNotMatch(page, /belum punya editor/); // kalimat "belum punya editor" tidak boleh ada
});

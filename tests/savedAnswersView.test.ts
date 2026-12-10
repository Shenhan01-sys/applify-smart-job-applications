// Menguji src/lib/savedAnswersView.ts (daftar jawaban formulir tersimpan: cari, halaman pertama, keterangan jumlah)
// dan teks SavedAnswers.tsx. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk scope/filter koleksi.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict: pengecekan ketat
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // konstanta dan fungsi yang diuji
  SAVED_ANSWERS_PAGE_SIZE,
  SAVED_ANSWERS_SEARCH_MIN,
  filterSavedAnswers,
  normalizeSearchText,
  savedAnswersCountText,
  visibleSavedAnswers,
} from "../src/lib/savedAnswersView.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Label mengikuti bentuk pertanyaan formulir nyata yang tersimpan di user_form_answers (uji Lever/Greenhouse, Nov 2026).
// Data contoh: lima baris jawaban tersimpan (pertanyaan, jawaban) seperti bentuk tabel user_form_answers.
const rows = [
  { id: "a1", question_label: "What are your salary expectations?", answer: "IDR 8.000.000 per bulan" },
  { id: "a2", question_label: "Berapa ekspektasi gaji bulanan Anda?", answer: "Rp8 juta, bisa dinegosiasikan" },
  { id: "a3", question_label: "Apakah Anda bersedia bekerja di kantor (WFO)?", answer: "Bersedia" },
  { id: "a4", question_label: "Kapan Anda bisa mulai bekerja?", answer: "Mulai Januari 2027" },
  { id: "a5", question_label: "Résumé link", answer: "https://contoh.example.test/cv.pdf" },
];

// Normalisasi pencarian: huruf kecil, tanpa diakritik, spasi ganda dirapatkan.
test("REQ-049: normalisasi pencarian mengabaikan huruf besar, diakritik, dan spasi ganda", () => {
  assert.equal(normalizeSearchText("  Ekspektasi   GAJI "), "ekspektasi gaji");  // huruf besar dan spasi ganda hilang
  assert.equal(normalizeSearchText("Résumé"), "resume");  // aksen e diganti e polos
});

// Pencarian mencocokkan pertanyaan atau jawaban; semua kata harus ada, urutan bebas.
test("REQ-049: pencarian mencocokkan pertanyaan atau jawaban, semua kata harus ada, urutan bebas", () => {
  assert.deepEqual(filterSavedAnswers(rows, "gaji").map((r) => r.id), ["a2"]);  // kata gaji hanya a2
  assert.deepEqual(filterSavedAnswers(rows, "8").map((r) => r.id), ["a1", "a2"], "angka di jawaban ikut dicari");  // angka di jawaban ikut dicari
  assert.deepEqual(filterSavedAnswers(rows, "bulan ekspektasi").map((r) => r.id), ["a2"]);  // urutan kata bebas
  assert.deepEqual(filterSavedAnswers(rows, "resume").map((r) => r.id), ["a5"]);  // diakritik diabaikan
  assert.deepEqual(filterSavedAnswers(rows, "gaji wfo"), []);  // kata yang tidak muncul bersama -> kosong
  assert.equal(filterSavedAnswers(rows, "   ").length, rows.length, "kueri kosong: semua baris, urutan asli");  // kueri kosong mengembalikan semua baris
});

// 20 baris contoh untuk menguji halaman pertama.
const many = Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, question_label: `Pertanyaan ${i}`, answer: `Jawaban ${i}` }));

// Tanpa pencarian hanya halaman pertama tampil; sisanya dihitung untuk tombol Tampilkan semua.
test("REQ-049: tanpa pencarian hanya halaman pertama yang tampil, sisanya dihitung untuk tombol Tampilkan semua", () => {
  const v = visibleSavedAnswers(many, { query: "", showAll: false });  // tanpa kueri, belum tampilkan semua
  assert.equal(v.rows.length, SAVED_ANSWERS_PAGE_SIZE);  // jumlah baris = ukuran halaman
  assert.equal(v.hidden, many.length - SAVED_ANSWERS_PAGE_SIZE);  // sisa tersembunyi dihitung
  assert.deepEqual(visibleSavedAnswers(many, { query: "", showAll: true }), { rows: many, hidden: 0 });  // Tampilkan semua: semua baris, tersembunyi 0
  assert.equal(visibleSavedAnswers(many.slice(0, SAVED_ANSWERS_PAGE_SIZE), { query: "", showAll: false }).hidden, 0);  // data kurang dari satu halaman: tidak ada tersembunyi
});

// Saat mencari semua hasil tampil; baris yang sedang disunting tidak boleh hilang dari layar.
test("REQ-049: saat mencari semua hasil tampil, dan baris yang sedang disunting tidak hilang dari layar", () => {
  assert.equal(visibleSavedAnswers(many, { query: "jawaban", showAll: false }).rows.length, many.length);  // kueri mencocokkan semua baris
  const v = visibleSavedAnswers(many, { query: "", showAll: false, keepIds: new Set(["r15"]) });  // baris r15 sedang disunting
  assert.ok(v.rows.some((r) => r.id === "r15"));  // baris itu tetap tampil
  assert.equal(v.hidden, many.length - SAVED_ANSWERS_PAGE_SIZE - 1);  // sisa tersembunyi dikurangi satu
});

// Keterangan jumlah memakai bentuk berbeda untuk semua, sebagian, dan nol hasil.
test("REQ-049: keterangan jumlah", () => {
  assert.equal(savedAnswersCountText(24, 24, ""), "24 jawaban tersimpan");  // tanpa kueri
  assert.equal(savedAnswersCountText(24, 3, "gaji"), "3 dari 24 jawaban cocok");  // sebagian cocok
  assert.equal(savedAnswersCountText(24, 0, "xyz"), "Tidak ada jawaban yang cocok.");  // tidak ada yang cocok
});

// Tes pembaca teks: komponen memakai daftar lipat dan kolom cari bersyarat.
test("REQ-049: komponen Jawaban tersimpan memakai daftar lipat dan pencarian bersyarat", () => {
  const src = read("../src/components/SavedAnswers.tsx");  // baca source komponen
  assert.ok(SAVED_ANSWERS_SEARCH_MIN > 1);  // ambang kolom cari lebih dari 1
  assert.match(src, /rows\.length >= SAVED_ANSWERS_SEARCH_MIN &&/);  // kolom cari hanya bila baris cukup banyak
  assert.match(src, /aria-expanded=\{open\}/);  // item memakai aria-expanded
  // REQ-053: aria-controls hanya saat panelnya dirender.
  assert.match(src, /aria-controls=\{open \? panelId : undefined\}/);  // aria-controls hanya saat panel dirender
  assert.match(src, /filterSavedAnswers\(rows, query\)/);  // memakai filterSavedAnswers
  assert.match(src, /visibleSavedAnswers\(/);  // memakai visibleSavedAnswers
  // Tombol Ubah dan Hapus tetap punya nama yang menyebut pertanyaannya.
  assert.match(src, /aria-label=\{`Ubah jawaban: \$\{row\.question_label\}`\}/);  // tombol Ubah menyebut pertanyaan
  assert.match(src, /aria-label=\{`Hapus jawaban: \$\{row\.question_label\}`\}/);  // tombol Hapus menyebut pertanyaan
});

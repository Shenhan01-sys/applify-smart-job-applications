import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SAVED_ANSWERS_PAGE_SIZE,
  SAVED_ANSWERS_SEARCH_MIN,
  filterSavedAnswers,
  normalizeSearchText,
  savedAnswersCountText,
  visibleSavedAnswers,
} from "../src/lib/savedAnswersView.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Label mengikuti bentuk pertanyaan formulir nyata yang tersimpan di user_form_answers (uji Lever/Greenhouse, Nov 2026).
const rows = [
  { id: "a1", question_label: "What are your salary expectations?", answer: "IDR 8.000.000 per bulan" },
  { id: "a2", question_label: "Berapa ekspektasi gaji bulanan Anda?", answer: "Rp8 juta, bisa dinegosiasikan" },
  { id: "a3", question_label: "Apakah Anda bersedia bekerja di kantor (WFO)?", answer: "Bersedia" },
  { id: "a4", question_label: "Kapan Anda bisa mulai bekerja?", answer: "Mulai Januari 2027" },
  { id: "a5", question_label: "Résumé link", answer: "https://contoh.example.test/cv.pdf" },
];

test("REQ-049: normalisasi pencarian mengabaikan huruf besar, diakritik, dan spasi ganda", () => {
  assert.equal(normalizeSearchText("  Ekspektasi   GAJI "), "ekspektasi gaji");
  assert.equal(normalizeSearchText("Résumé"), "resume");
});

test("REQ-049: pencarian mencocokkan pertanyaan atau jawaban, semua kata harus ada, urutan bebas", () => {
  assert.deepEqual(filterSavedAnswers(rows, "gaji").map((r) => r.id), ["a2"]);
  assert.deepEqual(filterSavedAnswers(rows, "8").map((r) => r.id), ["a1", "a2"], "angka di jawaban ikut dicari");
  assert.deepEqual(filterSavedAnswers(rows, "bulan ekspektasi").map((r) => r.id), ["a2"]);
  assert.deepEqual(filterSavedAnswers(rows, "resume").map((r) => r.id), ["a5"]);
  assert.deepEqual(filterSavedAnswers(rows, "gaji wfo"), []);
  assert.equal(filterSavedAnswers(rows, "   ").length, rows.length, "kueri kosong: semua baris, urutan asli");
});

const many = Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, question_label: `Pertanyaan ${i}`, answer: `Jawaban ${i}` }));

test("REQ-049: tanpa pencarian hanya halaman pertama yang tampil, sisanya dihitung untuk tombol Tampilkan semua", () => {
  const v = visibleSavedAnswers(many, { query: "", showAll: false });
  assert.equal(v.rows.length, SAVED_ANSWERS_PAGE_SIZE);
  assert.equal(v.hidden, many.length - SAVED_ANSWERS_PAGE_SIZE);
  assert.deepEqual(visibleSavedAnswers(many, { query: "", showAll: true }), { rows: many, hidden: 0 });
  assert.equal(visibleSavedAnswers(many.slice(0, SAVED_ANSWERS_PAGE_SIZE), { query: "", showAll: false }).hidden, 0);
});

test("REQ-049: saat mencari semua hasil tampil, dan baris yang sedang disunting tidak hilang dari layar", () => {
  assert.equal(visibleSavedAnswers(many, { query: "jawaban", showAll: false }).rows.length, many.length);
  const v = visibleSavedAnswers(many, { query: "", showAll: false, keepIds: new Set(["r15"]) });
  assert.ok(v.rows.some((r) => r.id === "r15"));
  assert.equal(v.hidden, many.length - SAVED_ANSWERS_PAGE_SIZE - 1);
});

test("REQ-049: keterangan jumlah", () => {
  assert.equal(savedAnswersCountText(24, 24, ""), "24 jawaban tersimpan");
  assert.equal(savedAnswersCountText(24, 3, "gaji"), "3 dari 24 jawaban cocok");
  assert.equal(savedAnswersCountText(24, 0, "xyz"), "Tidak ada jawaban yang cocok.");
});

test("REQ-049: komponen Jawaban tersimpan memakai daftar lipat dan pencarian bersyarat", () => {
  const src = read("../src/components/SavedAnswers.tsx");
  assert.ok(SAVED_ANSWERS_SEARCH_MIN > 1);
  assert.match(src, /rows\.length >= SAVED_ANSWERS_SEARCH_MIN &&/);
  assert.match(src, /aria-expanded=\{open\}/);
  // REQ-053: aria-controls hanya saat panelnya dirender.
  assert.match(src, /aria-controls=\{open \? panelId : undefined\}/);
  assert.match(src, /filterSavedAnswers\(rows, query\)/);
  assert.match(src, /visibleSavedAnswers\(/);
  // Tombol Ubah dan Hapus tetap punya nama yang menyebut pertanyaannya.
  assert.match(src, /aria-label=\{`Ubah jawaban: \$\{row\.question_label\}`\}/);
  assert.match(src, /aria-label=\{`Hapus jawaban: \$\{row\.question_label\}`\}/);
});

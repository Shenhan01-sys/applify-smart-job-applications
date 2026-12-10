// Tes pembaca-source + unit untuk src/routes/payment.success.tsx, payment.tsx, dan src/lib/subscriptionStore.ts (parsePlanSearch).
// Jalankan: node --test pada file tes ini. Tujuan: halaman pembayaran jujur bahwa ini simulasi, dan parameter ?plan hanya menerima free, pro, atau kampus.
// Padanan Laravel: feature test yang memastikan view tidak berisi teks menyesatkan, plus validasi query string (Rule::in).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePlanSearch } from "../src/lib/subscriptionStore.ts"; // fungsi yang diuji: memvalidasi nilai ?plan dari URL

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const success = read("../src/routes/payment.success.tsx"); // source halaman sukses dibaca sekali, dipakai dua tes

// Tes: halaman sukses tidak boleh lagi mengklaim bukti pembayaran dikirim ke email (karena memang tidak dikirim).
test("halaman sukses pembayaran tidak lagi mengklaim bukti dikirim ke email", () => {
  assert.doesNotMatch(success, /Bukti pembayaran ini dikirim ke/); // dilarang: kalimat klaim bukti dikirim
  assert.doesNotMatch(success, /demo@applify\.id/);
});

// Tes: halaman sukses harus menyatakan jujur bahwa ini mode simulasi.
test("halaman sukses pembayaran jujur bahwa ini mode simulasi", () => {
  assert.match(success, /Mode simulasi: tidak ada transaksi atau email bukti pembayaran yang dikirim\./); // wajib: kalimat mode simulasi tanpa transaksi dan email
});

// Tes unit: ?plan divalidasi ke tiga nilai yang sah; nilai lain menjadi undefined (aman dari input liar).
test("47.6 FE-25: ?plan di /payment divalidasi hanya ke free, pro, atau kampus", () => {
  assert.equal(parsePlanSearch("pro"), "pro"); // nilai sah dikembalikan apa adanya
  assert.equal(parsePlanSearch("kampus"), "kampus");
  assert.equal(parsePlanSearch("free"), "free");
  for (const bad of [undefined, null, "", "enterprise", "PRO", 123, "<script>"]) { // nilai tak sah (kosong, huruf besar, angka, skrip) semuanya undefined
    assert.equal(parsePlanSearch(bad), undefined, String(bad));
  }
  assert.match(read("../src/routes/payment.tsx"), /plan:\s*parsePlanSearch\(input\.plan\)/); // wajib: rute payment memakai parsePlanSearch pada input plan
});

// Tes unit + pembaca-source untuk src/lib/planSummary.ts (describePlanSummary, PLAN_READONLY_NOTE) dan halaman Pengaturan.
// Jalankan: node --test pada file tes ini. Aturan: ringkasan paket hanya baca menyebut paket dan jatah draf per bulan, tanpa ajakan bayar karena pembayaran belum dibuka.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes ke-3
import { PLAN_READONLY_NOTE, describePlanSummary } from "../src/lib/planSummary.ts"; // catatan hanya-baca dan pembuat ringkasan paket

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: ringkasan paket hanya baca menyebut paket dan jatah draf, tanpa ajakan bayar.
test("E2E 26 Nov: ringkasan paket hanya baca menyebut paket dan draf per bulan, tanpa ajakan bayar", () => {
  const free = describePlanSummary("free", 10); // paket Gratis dengan 10 draf
  assert.equal(free.sentence, "Paket Gratis, 10 draf AI per bulan."); // kalimat ringkasan
  assert.equal(free.heading, "Paket Gratis"); // judul
  assert.equal(free.allowance, "10 draf AI per bulan");
  assert.equal(free.note, PLAN_READONLY_NOTE); // catatan hanya baca
  assert.doesNotMatch(`${free.sentence} ${free.note}`, /bayar sekarang|upgrade sekarang|berlangganan sekarang|Rp\s?\d/i); // tidak ada ajakan bayar atau harga
  assert.match(free.note, /Pembayaran belum dibuka/); // catatan menyebut pembayaran belum dibuka

  // Angka dari database dipakai apa adanya (akun peneliti memang diatur 30), bukan angka bawaan paket.
  assert.equal(describePlanSummary("free", 30).sentence, "Paket Gratis, 30 draf AI per bulan."); // angka dari database dipakai apa adanya
  assert.equal(describePlanSummary("pro", 100).sentence, "Paket Pro, 100 draf AI per bulan."); // paket Pro 100 draf
});

// Tes: angka belum terbaca memakai bawaan Free dan Pro; paket Kampus tidak menebak angka.
test("ringkasan paket: angka belum terbaca memakai angka bawaan Free dan Pro; paket Kampus tidak menebak angka", () => {
  assert.equal(describePlanSummary("free", null).sentence, "Paket Gratis, 10 draf AI per bulan."); // angka null: bawaan Free
  assert.equal(describePlanSummary("free", undefined).sentence, "Paket Gratis, 10 draf AI per bulan.");
  assert.equal(describePlanSummary("pro", null).sentence, "Paket Pro, 100 draf AI per bulan."); // paket Pro tanpa angka: bawaan 100
  const campus = describePlanSummary("kampus", null); // paket Kampus tanpa angka
  assert.equal(campus.sentence, "Paket Kampus."); // kalimat tanpa angka
  assert.equal(campus.allowance, ""); // jatah kosong
  // angka rusak tidak dipakai
  assert.equal(describePlanSummary("free", Number.NaN).sentence, "Paket Gratis, 10 draf AI per bulan."); // NaN tidak dipakai
  assert.equal(describePlanSummary("free", -5).sentence, "Paket Gratis, 10 draf AI per bulan."); // negatif tidak dipakai
});

// Tes pembaca-source: kartu paket hanya baca tampil saat billing mati, kartu Paket dan Tagihan hanya saat billing nyala.
test("kabel Pengaturan: kartu paket hanya baca tampil saat billing mati, kartu Paket & Tagihan tetap hanya saat billing nyala", () => {
  const src = read("../src/routes/settings.tsx"); // source halaman pengaturan
  assert.match(src, /import \{ describePlanSummary \} from "@\/lib\/planSummary"/);
  assert.match(src, /\{!billing && \(\s*<Card icon=\{CreditCard\} title="Paket Saya"/); // wajib: kartu Paket Saya hanya saat billing mati
  assert.match(src, /\{billing && \(\s*<Card icon=\{CreditCard\} title="Paket & Tagihan"/); // wajib: kartu Paket dan Tagihan hanya saat billing nyala
  const readonlyBlock = src.slice(src.indexOf('title="Paket Saya"'), src.indexOf("{/* Tagihan hanya tampil")); // potongan blok kartu hanya baca
  assert.doesNotMatch(readonlyBlock, /<Link|to="\/subscription"|href="\/subscription"|<button/); // dilarang: tautan atau tombol bayar di blok itu
});

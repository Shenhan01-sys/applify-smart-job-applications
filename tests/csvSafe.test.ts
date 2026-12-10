// Tes unit + pembaca-source untuk src/lib/csvSafe.ts (csvCell) dan src/routes/admin.waitinglist.tsx.
// Jalankan: node --test tests/csvSafe.test.ts. Tujuan: mencegah CSV injection (sel diawali = + - @ dieksekusi sebagai rumus oleh Excel).
// Padanan Laravel: unit test helper ekspor CSV (mis. di Laravel Excel) yang memastikan sel berbahaya dinetralkan.
import { test } from "node:test";
import assert from "node:assert/strict"; // assert/strict: assert.equal(aktual, harapan)
import { readFileSync } from "node:fs"; // readFileSync: dipakai tes terakhir untuk membaca source
import { csvCell } from "../src/lib/csvSafe.ts"; // fungsi yang diuji: menyiapkan satu sel CSV yang aman

// Sel yang diawali karakter rumus diberi apostrof di depan supaya Excel membacanya sebagai teks.
test("csvCell: sel yang diawali karakter rumus diberi apostrof (BS-06)", () => {
  assert.equal(csvCell("=HYPERLINK(\"http://x\")"), '"\'=HYPERLINK(""http://x"")"'); // rumus HYPERLINK diberi apostrof, lalu dikutip karena memuat tanda kutip
  assert.equal(csvCell("+62812"), "'+62812"); // awalan + diberi apostrof
  assert.equal(csvCell("-1+1"), "'-1+1"); // awalan - diberi apostrof
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)"); // awalan @ diberi apostrof
  assert.equal(csvCell("\tcmd"), "'\tcmd"); // awalan tab diberi apostrof
  assert.equal(csvCell("\rcmd"), '"\'\rcmd"'); // awalan carriage return diberi apostrof dan dikutip
});

// Nilai biasa tidak diubah: null dan undefined menjadi string kosong, angka menjadi teks.
test("csvCell: nilai biasa tidak berubah, null jadi kosong, angka jadi teks", () => {
  assert.equal(csvCell("Universitas Kristen Duta Wacana"), "Universitas Kristen Duta Wacana"); // teks biasa tidak berubah
  assert.equal(csvCell(null), ""); // null menjadi kosong
  assert.equal(csvCell(undefined), ""); // undefined menjadi kosong
  assert.equal(csvCell(21), "21"); // angka menjadi teks
  assert.equal(csvCell("a=b"), "a=b"); // tanda = di tengah teks aman, tidak diberi apostrof
  assert.equal(csvCell("nama@contoh.id"), "nama@contoh.id"); // tanda @ di tengah email aman
});

// Karakter pemisah CSV (koma, kutip, baris baru) tetap membuat sel diapit tanda kutip; kutip di dalam digandakan.
test("csvCell: koma, tanda kutip, dan baris baru tetap diapit", () => {
  assert.equal(csvCell("Yogyakarta, DIY"), '"Yogyakarta, DIY"'); // koma membuat sel dikutip
  assert.equal(csvCell('Ia berkata "halo"'), '"Ia berkata ""halo"""'); // kutip di dalam teks digandakan
  assert.equal(csvCell("baris1\nbaris2"), '"baris1\nbaris2"'); // baris baru membuat sel dikutip
});

// Tes pembaca-source: halaman admin harus memakai csvCell bersama, bukan fungsi escape buatan sendiri yang tidak menetralkan rumus.
test("ekspor CSV daftar tunggu memakai csvCell, bukan fungsi escape lokal", () => {
  const admin = readFileSync(new URL("../src/routes/admin.waitinglist.tsx", import.meta.url), "utf8"); // source halaman admin daftar tunggu sebagai teks
  assert.match(admin, /import \{ csvCell \} from "@\/lib\/csvSafe"/); // wajib: import csvCell dari lib/csvSafe
  assert.match(admin, /csvCell\(\(r as any\)\[h\]\)/); // wajib: setiap sel diproses lewat csvCell
  assert.doesNotMatch(admin, /const escape = /); // dilarang: fungsi escape lokal
});

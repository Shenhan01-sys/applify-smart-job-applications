// Tes unit + pembaca-source untuk src/lib/linkedinCookies.ts (parseCookieInput) dan src/routes/linkedin-session.tsx.
// Jalankan: node --test pada file tes ini. Konsep: pengguna boleh menempel cookie sesi LinkedIn (opsional dan berisiko); parser menerima tiga bentuk dan tidak boleh membocorkan nilai cookie ke pesan galat.
// Padanan Laravel: unit test parser input form yang menormalkan beberapa format menjadi satu array, plus test tampilan halaman.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCookieInput } from "../src/lib/linkedinCookies.ts"; // pengurai input cookie menjadi peta nama ke nilai

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: array JSON dari ekstensi cookie diubah menjadi peta yang diminta backend.
test("cookie LinkedIn: array JSON dari ekstensi cookie diubah menjadi peta yang diminta backend", () => {
  const r = parseCookieInput(JSON.stringify([ // dua cookie dalam bentuk array
    { name: "li_at", value: "AQEDAx", domain: ".linkedin.com" },
    { name: "JSESSIONID", value: "ajax:123" },
  ]));
  assert.equal(r.ok, true); // berhasil dibaca
  if (r.ok) assert.deepEqual(r.cookies, { li_at: "AQEDAx", JSESSIONID: "ajax:123" }); // hasil: peta nama ke nilai
});

// Tes: peta JSON dan teks header Cookie juga diterima.
test("cookie LinkedIn: peta JSON dan teks header Cookie diterima", () => {
  const a = parseCookieInput('{"li_at":"x1","bcookie":"b1"}'); // format peta JSON
  assert.ok(a.ok && a.cookies.li_at === "x1" && a.cookies.bcookie === "b1"); // cookie li_at dan bcookie terbaca
  const b = parseCookieInput("li_at=abc123; JSESSIONID=\"ajax:9\"; bcookie=zz"); // format header 'a=b; c=d'
  assert.ok(b.ok && b.cookies.li_at === "abc123" && b.cookies.JSESSIONID === '"ajax:9"'); // nilai berkutip tetap utuh
});

// Tes: tanpa cookie li_at ditolak, dan nilai cookie tidak pernah masuk pesan galat.
test("cookie LinkedIn: tanpa li_at ditolak, nilai cookie tidak pernah masuk pesan galat", () => {
  const secret = "SUPERSECRETVALUE"; // nilai rahasia contoh
  const r = parseCookieInput(JSON.stringify([{ name: "bcookie", value: secret }])); // hanya cookie bcookie, tanpa li_at
  assert.equal(r.ok, false); // ditolak
  if (!r.ok) {
    assert.match(r.message, /li_at/); // pesan menyebut li_at
    assert.ok(!r.message.includes(secret)); // nilai rahasia tidak bocor ke pesan
  }
});

// Tes: isian kosong, bukan daftar cookie, dan teks tanpa format ditolak dengan pesan Indonesia.
test("cookie LinkedIn: isian kosong, bukan daftar cookie, dan teks tanpa format ditolak dengan pesan Indonesia", () => {
  for (const bad of ["", "   ", "123", "null", "hanya teks biasa tanpa tanda sama dengan"]) { // lima masukan buruk
    const r = parseCookieInput(bad); // tiap masukan diproses
    assert.equal(r.ok, false, bad); // semuanya ditolak
    if (!r.ok) assert.ok(r.message.length > 10);
  }
  const noLi = parseCookieInput("JSESSIONID=abc");
  assert.equal(noLi.ok, false); // cookie tanpa li_at ditolak
});

// Tes pembaca-source: halaman sesi LinkedIn menampilkan peringatan risiko dan label Lanjutan, tanpa klaim hapus sesi satu klik.
test("halaman sesi LinkedIn: peringatan risiko, label Lanjutan, tanpa klaim hapus sesi satu klik", () => {
  const src = read("../src/routes/linkedin-session.tsx"); // source halaman
  assert.match(src, /Lanjutan, opsional/); // wajib: label 'Lanjutan, opsional'
  assert.match(src, /Baca dulu risikonya/);
  assert.doesNotMatch(src, /One-Click Revoke|Encrypted Storage|Session Status|Import Session/); // dilarang: klaim fitur yang tidak ada
  assert.match(src, /htmlFor="cookies-linkedin"/);
  assert.match(src, /parseCookieInput\(cookiesText\)/); // wajib: input memakai parser
  assert.match(src, /role="tablist"/);
  assert.doesNotMatch(src, /text-\[(8|9|10|11)px\]/); // dilarang: ukuran teks terlalu kecil
  // status sesi dibaca saat halaman dibuka (sebelumnya selalu tampil "tidak ada sesi")
  assert.match(src, /void checkSession\(\)/); // wajib: status sesi dibaca saat halaman dibuka
});

// Tes unit + pembaca-source untuk src/lib/returnTo.ts (validateReturnSearch, returnTarget, RETURN_TARGETS) dan rute pengaturan.
// Jalankan: node --test pada file tes ini. Konsep: parameter ?dari hanya boleh bernilai dari daftar tetap, bukan alamat bebas, agar tidak menjadi open redirect.
// Padanan Laravel: unit test whitelist redirect dan arch test pada rute.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks
import { RETURN_TARGETS, returnTarget, validateReturnSearch } from "../src/lib/returnTo.ts"; // daftar tujuan, pencari tujuan, dan validator query

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// REQ-051 Fase 1 (3 Des 2026): halaman yang dibuka dari Persetujuan punya jalan kembali.
// Tes: ?dari hanya menerima tujuan dari daftar tetap.
test("REQ-051: ?dari hanya menerima tujuan dari daftar tetap, bukan alamat bebas", () => {
  assert.deepEqual(validateReturnSearch({ dari: "persetujuan" }), { dari: "persetujuan" }); // nilai sah diterima
  for (const bad of ["https://contoh.example.test", "/approvals", "toString", "__proto__", "", 1, null]) { // nilai berbahaya atau salah jenis menghasilkan objek kosong
    assert.deepEqual(validateReturnSearch({ dari: bad }), {}, String(bad));
  }
  assert.deepEqual(validateReturnSearch({}), {}); // tanpa parameter: objek kosong
});

// Tes: tujuan kembali ke Persetujuan.
test("REQ-051: tujuan kembali ke Persetujuan", () => {
  assert.deepEqual(returnTarget({ dari: "persetujuan" }), { to: "/approvals", label: "Kembali ke Persetujuan" }); // tujuan dan label
  assert.equal(returnTarget({}), null); // tanpa asal: null
  assert.equal(returnTarget(null), null);
  for (const target of Object.values(RETURN_TARGETS)) assert.match(target.to, /^\/[a-z-]+$/); // semua tujuan berupa jalur internal
});

// Tes pembaca-source: Pengaturan Agen dan Pengaturan memasang validateSearch dan tautan kembali.
test("REQ-051: Pengaturan Agen dan Pengaturan memasang validateSearch dan tautan kembali", () => {
  const auto = read("../src/routes/automation-settings.tsx"); // source pengaturan agen
  assert.match(auto, /validateSearch: validateReturnSearch,/); // wajib: validator query terpasang
  assert.match(auto, /<ReturnLink search=\{returnSearch\} className="mb-2 -ml-0\.5" \/>/); // wajib: tautan kembali di atas halaman
  // Sesudah tersimpan tautan kembali juga ada di samping tombol Simpan.
  assert.match(auto, /\{savedOnce && activeTab !== 'ai' && <ReturnLink search=\{returnSearch\} \/>\}/); // wajib: tautan kembali di samping tombol Simpan sesudah tersimpan
  const settings = read("../src/routes/settings.tsx");
  assert.match(settings, /\.\.\.validateGmailSearch\(search\), \.\.\.validateReturnSearch\(search\)/); // wajib: pengaturan menggabungkan validator Gmail dan validator kembali
  assert.match(settings, /<ReturnLink search=\{search\}/); // wajib: tautan kembali dipasang
});

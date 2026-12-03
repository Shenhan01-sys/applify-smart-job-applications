import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RETURN_TARGETS, returnTarget, validateReturnSearch } from "../src/lib/returnTo.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// REQ-051 Fase 1 (3 Des 2026): halaman yang dibuka dari Persetujuan punya jalan kembali.
test("REQ-051: ?dari hanya menerima tujuan dari daftar tetap, bukan alamat bebas", () => {
  assert.deepEqual(validateReturnSearch({ dari: "persetujuan" }), { dari: "persetujuan" });
  for (const bad of ["https://contoh.example.test", "/approvals", "toString", "__proto__", "", 1, null]) {
    assert.deepEqual(validateReturnSearch({ dari: bad }), {}, String(bad));
  }
  assert.deepEqual(validateReturnSearch({}), {});
});

test("REQ-051: tujuan kembali ke Persetujuan", () => {
  assert.deepEqual(returnTarget({ dari: "persetujuan" }), { to: "/approvals", label: "Kembali ke Persetujuan" });
  assert.equal(returnTarget({}), null);
  assert.equal(returnTarget(null), null);
  for (const target of Object.values(RETURN_TARGETS)) assert.match(target.to, /^\/[a-z-]+$/);
});

test("REQ-051: Pengaturan Agen dan Pengaturan memasang validateSearch dan tautan kembali", () => {
  const auto = read("../src/routes/automation-settings.tsx");
  assert.match(auto, /validateSearch: validateReturnSearch,/);
  assert.match(auto, /<ReturnLink search=\{returnSearch\} className="mb-2 -ml-0\.5" \/>/);
  // Sesudah tersimpan tautan kembali juga ada di samping tombol Simpan.
  assert.match(auto, /\{savedOnce && activeTab !== 'ai' && <ReturnLink search=\{returnSearch\} \/>\}/);
  const settings = read("../src/routes/settings.tsx");
  assert.match(settings, /\.\.\.validateGmailSearch\(search\), \.\.\.validateReturnSearch\(search\)/);
  assert.match(settings, /<ReturnLink search=\{search\}/);
});

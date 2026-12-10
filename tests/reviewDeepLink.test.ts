// Tes unit + pembaca-source untuk src/lib/reviewDeepLink.ts (validateReviewSearch, findReviewTarget), modal Lamar, dan halaman Persetujuan.
// Jalankan: node --test pada file tes ini. Konsep: tautan /approvals?periksa=id membuka layar periksa draf yang baru diajukan; id divalidasi dan hanya persetujuan yang masih menunggu yang dibuka.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks
import { findReviewTarget, validateReviewSearch } from "../src/lib/reviewDeepLink.ts"; // validator parameter dan pencari persetujuan target

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// REQ-051 Fase 1 (3 Des 2026): "Periksa sekarang" membuka layar periksa draf yang baru diajukan.
// Tes: ?periksa hanya menerima id persetujuan yang wajar.
test("REQ-051: ?periksa hanya menerima id persetujuan yang wajar", () => {
  assert.deepEqual(validateReviewSearch({ periksa: "4f3c2a10-1b2c-4d5e-8f90-123456789abc" }), { periksa: "4f3c2a10-1b2c-4d5e-8f90-123456789abc" }); // id UUID sah diterima
  for (const bad of ["", "a b", "<script>", "x".repeat(65), 5, null]) assert.deepEqual(validateReviewSearch({ periksa: bad }), {}, String(bad)); // kosong, spasi, skrip, terlalu panjang, angka, null: ditolak
});

// Tes: yang dibuka hanya persetujuan yang masih menunggu keputusan.
test("REQ-051: yang dibuka hanya persetujuan yang masih menunggu keputusan", () => {
  const pending = [ // satu menunggu dan satu sudah disetujui
    { id: "apr-1", status: "pending" },
    { id: "apr-2", status: "approved" },
  ];
  assert.equal(findReviewTarget(pending, "apr-1")?.id, "apr-1"); // yang menunggu ditemukan
  assert.equal(findReviewTarget(pending, "apr-2"), null, "yang sudah disetujui tidak dibuka lagi sebagai layar periksa"); // yang sudah disetujui tidak dibuka lagi
  assert.equal(findReviewTarget(pending, "apr-x"), null);
  assert.equal(findReviewTarget(pending, undefined), null); // tanpa id: null
});

// Tes pembaca-source: modal Lamar menaut ke layar periksa, dan Persetujuan membersihkan alamat sesudahnya.
test("REQ-051: modal Lamar menautkan ke layar periksa draf itu, dan Persetujuan membersihkan alamat sesudahnya", () => {
  const modal = read("../src/components/AIApplyModal.tsx");
  assert.match(modal, /to="\/approvals"\s+search=\{\{ periksa: approvalId \}\}[\s\S]{0,400}Periksa sekarang/); // wajib: tautan dengan parameter periksa dan teks Periksa sekarang
  const page = read("../src/routes/approvals.tsx");
  assert.match(page, /validateSearch: validateReviewSearch,/); // wajib: validator terpasang di rute
  assert.match(page, /findReviewTarget\(pendingApprovals, reviewSearch\.periksa\)/); // wajib: target dicari dari daftar menunggu
  assert.match(page, /navigate\(\{ to: "\/approvals", search: \{\}, replace: true \}\)/); // wajib: alamat dibersihkan lewat navigate replace
});

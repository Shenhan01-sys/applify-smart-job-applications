import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findReviewTarget, validateReviewSearch } from "../src/lib/reviewDeepLink.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// REQ-051 Fase 1 (3 Des 2026): "Periksa sekarang" membuka layar periksa draf yang baru diajukan.
test("REQ-051: ?periksa hanya menerima id persetujuan yang wajar", () => {
  assert.deepEqual(validateReviewSearch({ periksa: "4f3c2a10-1b2c-4d5e-8f90-123456789abc" }), { periksa: "4f3c2a10-1b2c-4d5e-8f90-123456789abc" });
  for (const bad of ["", "a b", "<script>", "x".repeat(65), 5, null]) assert.deepEqual(validateReviewSearch({ periksa: bad }), {}, String(bad));
});

test("REQ-051: yang dibuka hanya persetujuan yang masih menunggu keputusan", () => {
  const pending = [
    { id: "apr-1", status: "pending" },
    { id: "apr-2", status: "approved" },
  ];
  assert.equal(findReviewTarget(pending, "apr-1")?.id, "apr-1");
  assert.equal(findReviewTarget(pending, "apr-2"), null, "yang sudah disetujui tidak dibuka lagi sebagai layar periksa");
  assert.equal(findReviewTarget(pending, "apr-x"), null);
  assert.equal(findReviewTarget(pending, undefined), null);
});

test("REQ-051: modal Lamar menautkan ke layar periksa draf itu, dan Persetujuan membersihkan alamat sesudahnya", () => {
  const modal = read("../src/components/AIApplyModal.tsx");
  assert.match(modal, /to="\/approvals"\s+search=\{\{ periksa: approvalId \}\}[\s\S]{0,400}Periksa sekarang/);
  const page = read("../src/routes/approvals.tsx");
  assert.match(page, /validateSearch: validateReviewSearch,/);
  assert.match(page, /findReviewTarget\(pendingApprovals, reviewSearch\.periksa\)/);
  assert.match(page, /navigate\(\{ to: "\/approvals", search: \{\}, replace: true \}\)/);
});

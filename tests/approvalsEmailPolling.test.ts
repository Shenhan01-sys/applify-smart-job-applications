import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isEmailApplyActive } from "../src/lib/emailApply.ts";

/**
 * E2E-03 (audit 26 Nov 2026): halaman /approvals wajib melakukan polling berkala saat ada tugas
 * `email_apply` berstatus `pending` atau `processing` (bukan hanya tugas agen form-filling), supaya
 * kartu otomatis berpindah dari "Sedang diproses" ke "Terkirim"/"Gagal" tanpa muat ulang manual.
 */

test("isEmailApplyActive: true hanya untuk status pending dan processing", () => {
  assert.equal(isEmailApplyActive({ status: "pending" }), true);
  assert.equal(isEmailApplyActive({ status: "processing" }), true);
  assert.equal(isEmailApplyActive({ status: "completed" }), false);
  assert.equal(isEmailApplyActive({ status: "failed" }), false);
  assert.equal(isEmailApplyActive({ status: null }), false);
  assert.equal(isEmailApplyActive(null), false);
  assert.equal(isEmailApplyActive(undefined), false);
});

test("approvals.tsx menyegarkan terus (UAT-024), dan data yang disegarkan memuat tugas email_apply, jadi kartu email tetap pindah tanpa muat ulang", () => {
  // Dulu polling hanya jalan bila ada tugas email atau agen aktif (pollingActive). Kini halaman menyegarkan daftar dan status bersama
  // secara berkala (lib/approvalsRefresh.ts), jadi tugas email yang aktif ikut terbaca tanpa pemicu khusus.
  const src = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /pollingActive/);
  assert.match(src, /if \(isMockMode\(\)\) return;\s*let stopped = false;/);
  assert.match(src, /const data = await loadEmailApplyData\(hist as unknown as ApprovalRequest\[\]\);/);
  assert.match(src, /applyLoadedData\(data\);/);
  const service = readFileSync(new URL("../src/services/emailApplyService.ts", import.meta.url), "utf8");
  assert.match(service, /\.eq\("job_type", "email_apply"\)/);
  assert.match(service, /data\.jobs\[id\]/);
});

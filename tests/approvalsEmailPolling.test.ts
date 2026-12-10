// TES polling halaman Persetujuan untuk tugas email: tugas email aktif terbaca, dan kartu berpindah tanpa muat ulang.
// Menguji: src/lib/emailApply.ts (isEmailApplyActive) dan teks src/routes/approvals.tsx serta src/services/emailApplyService.ts.
// Jenis: unit + pembacaan teks. Cara jalan: `node --test tests/approvalsEmailPolling.test.ts`.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source
import { isEmailApplyActive } from "../src/lib/emailApply.ts"; // penentu tugas email yang masih aktif

/**
 * E2E-03 (audit 26 Nov 2026): halaman /approvals wajib melakukan polling berkala saat ada tugas
 * `email_apply` berstatus `pending` atau `processing` (bukan hanya tugas agen form-filling), supaya
 * kartu otomatis berpindah dari "Sedang diproses" ke "Terkirim"/"Gagal" tanpa muat ulang manual.
 */

// Yang dijamin: hanya pending dan processing yang dianggap aktif.
test("isEmailApplyActive: true hanya untuk status pending dan processing", () => {
  assert.equal(isEmailApplyActive({ status: "pending" }), true); // pending aktif
  assert.equal(isEmailApplyActive({ status: "processing" }), true); // processing aktif
  assert.equal(isEmailApplyActive({ status: "completed" }), false); // completed tidak aktif
  assert.equal(isEmailApplyActive({ status: "failed" }), false); // failed tidak aktif
  assert.equal(isEmailApplyActive({ status: null }), false); // status null tidak aktif
  assert.equal(isEmailApplyActive(null), false); // baris null tidak aktif
  assert.equal(isEmailApplyActive(undefined), false); // undefined tidak aktif
});

// Yang dijamin: halaman menyegarkan terus dan data yang disegarkan memuat tugas email, jadi kartu email berpindah tanpa muat ulang.
test("approvals.tsx menyegarkan terus (UAT-024), dan data yang disegarkan memuat tugas email_apply, jadi kartu email tetap pindah tanpa muat ulang", () => {
  // Dulu polling hanya jalan bila ada tugas email atau agen aktif (pollingActive). Kini halaman menyegarkan daftar dan status bersama
  // secara berkala (lib/approvalsRefresh.ts), jadi tugas email yang aktif ikut terbaca tanpa pemicu khusus.
  const src = readFileSync(new URL("../src/routes/approvals.tsx", import.meta.url), "utf8"); // baca source halaman Persetujuan
  assert.doesNotMatch(src, /pollingActive/); // variabel polling lama sudah tidak ada
  assert.match(src, /if \(isMockMode\(\)\) return;\s*let stopped = false;/); // penyegaran tidak jalan di mode demo
  assert.match(src, /const data = await loadEmailApplyData\(hist as unknown as ApprovalRequest\[\]\);/); // penyegaran memuat data email dan agen sekaligus
  assert.match(src, /applyLoadedData\(data\);/); // hasil diterapkan ke state halaman
  const service = readFileSync(new URL("../src/services/emailApplyService.ts", import.meta.url), "utf8"); // baca source service
  assert.match(service, /\.eq\("job_type", "email_apply"\)/); // service membaca tugas email_apply
  assert.match(service, /data\.jobs\[id\]/); // hasil dipetakan per id persetujuan
});

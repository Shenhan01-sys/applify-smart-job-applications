// Menguji mode uji email: src/lib/emailTestMode.ts dan statusLabels.ts (label "Belum dikirim (mode uji)" saat pengiriman asli dimatikan),
// plus teks automationQueue.ts, QueuePanel.tsx, emailApplyService.ts, approvals.tsx, dan handler worker. Jenis: unit + pembaca teks lintas repo.
// Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit + Mail::fake() (email tidak benar-benar dikirim).
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // label, petunjuk, dan pengenal log mode uji
  EMAIL_TEST_MODE_HINT,
  EMAIL_TEST_MODE_LABEL,
  isRealSubmitOffLog,
} from "../src/lib/emailTestMode.ts";
import { isEmailTestMode, queueDisplayLabel, queueStatusHint } from "../src/lib/statusLabels.ts";  // penentu mode uji, label antrean, petunjuk antrean

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Label dan penjelasan mode uji: bukan Selesai, tanpa istilah teknis.
test("label dan penjelasan mode uji: bukan Selesai, tanpa istilah teknis", () => {
  assert.equal(EMAIL_TEST_MODE_LABEL, "Belum dikirim (mode uji)");  // label persis
  assert.match(EMAIL_TEST_MODE_HINT, /tidak dikirim ke rekruter/);  // petunjuk: tidak dikirim ke rekruter
  assert.match(EMAIL_TEST_MODE_HINT, /belum terkirim/);  // petunjuk: belum terkirim
  assert.doesNotMatch(EMAIL_TEST_MODE_LABEL + EMAIL_TEST_MODE_HINT, /ALLOW_REAL_SUBMIT|real_submit|worker|env/i);  // tanpa nama variabel teknis
});

// Log skipped dengan alasan real_submit_off, atau catatan lama, dikenali sebagai mode uji.
test("isRealSubmitOffLog: skipped dengan reason real_submit_off, atau catatan lama ALLOW_REAL_SUBMIT=false", () => {
  assert.equal(isRealSubmitOffLog({ status: "skipped", details: { reason: "real_submit_off", to: "hrd@x.co" } }), true);  // alasan real_submit_off
  assert.equal(isRealSubmitOffLog({ status: "skipped", details: { note: "email tidak dikirim (ALLOW_REAL_SUBMIT=false)" } }), true);  // catatan lama
  // alasan skipped lain (kuota habis) bukan mode uji
  assert.equal(isRealSubmitOffLog({ status: "skipped", details: { note: "kuota harian habis (10/10, paket free); email tidak dikirim" } }), false);  // alasan skipped lain (kuota) bukan mode uji
  assert.equal(isRealSubmitOffLog({ status: "skipped", details: { reason: "daily_quota" } }), false);  // alasan kuota harian
  // status lain tidak dihitung walau alasannya sama
  assert.equal(isRealSubmitOffLog({ status: "success", details: { reason: "real_submit_off" } }), false);  // status lain tidak dihitung
  assert.equal(isRealSubmitOffLog({ status: "failed", details: { reason: "real_submit_off" } }), false);
  assert.equal(isRealSubmitOffLog({ status: "skipped", details: null }), false);  // skipped tanpa detail
  assert.equal(isRealSubmitOffLog({ status: "skipped" }), false);
  assert.equal(isRealSubmitOffLog(null), false);  // null
  assert.equal(isRealSubmitOffLog(undefined), false);  // undefined
});

// Antrean: email selesai tetapi mode uji tampil Belum dikirim, bukan Selesai.
test("antrean: email selesai tetapi mode uji tampil Belum dikirim, bukan Selesai; jenis lain tidak berubah", () => {
  assert.equal(isEmailTestMode("completed", "email_apply", true), true);  // email selesai + tanda uji
  assert.equal(queueDisplayLabel("completed", null, "email_apply", null, true), "Belum dikirim (mode uji)");  // label antrean
  assert.equal(queueStatusHint("completed", "email_apply", null, null, true), EMAIL_TEST_MODE_HINT);  // petunjuk antrean
  // tanpa tanda mode uji (log belum terbaca atau email benar-benar terkirim): perilaku lama
  assert.equal(queueDisplayLabel("completed", null, "email_apply", null, false), "Selesai");  // tanpa tanda uji: Selesai
  assert.equal(queueDisplayLabel("completed", null, "email_apply"), "Selesai");  // tanda tidak diberikan: Selesai
  // tanda hanya berlaku untuk tugas email yang selesai
  assert.equal(isEmailTestMode("completed", "apply", true), false);  // tanda hanya untuk tugas email
  assert.equal(isEmailTestMode("failed", "email_apply", true), false);  // gagal: bukan mode uji
  assert.equal(isEmailTestMode("pending", "email_apply", true), false);
  assert.equal(queueDisplayLabel("completed", null, "apply", 4, true), "Selesai");  // tugas apply: Selesai
  assert.equal(queueDisplayLabel("failed", "x", "email_apply", null, true), "Gagal");  // gagal: Gagal
});

// Kabel: antrean membaca log skipped untuk tugas email selesai; panel email memakai tandanya.
test("wiring: antrean membaca log skipped untuk tugas email selesai, panel email memakai tandanya", () => {
  const queue = read("../src/services/automationQueue.ts");  // baca source antrean
  assert.match(queue, /\.eq\("action", "email_apply"\)\s*\.eq\("status", "skipped"\)\s*\.in\("details->>approval_request_id", emailApprovalIds\)/);  // kueri log email_apply berstatus skipped
  assert.match(queue, /r\.job_type === "email_apply" && r\.status === "completed"/);  // hanya tugas email selesai
  assert.match(queue, /email_test_mode: true/);  // menandai email_test_mode
  const panelQueue = read("../src/components/QueuePanel.tsx");  // baca source panel antrean
  assert.match(panelQueue, /isEmailTestMode\(q\.status, q\.job_type, q\.email_test_mode\)/);  // panel memakai penentu

  const service = read("../src/services/emailApplyService.ts");  // baca source layanan email
  assert.match(service, /\.eq\("action", "email_apply"\)\s*\.eq\("status", "skipped"\)/);  // kueri sama
  assert.match(service, /!data\.used\.has\(id\) && data\.jobs\[id\]\?\.status === "completed"/);  // hanya persetujuan yang belum dipakai
  const email = read("../src/components/EmailApplyPanel.tsx");  // baca panel email
  assert.match(email, /data-testid="email-test-mode"/);  // penanda tes
  assert.match(email, /EMAIL_TEST_MODE_LABEL/);  // label dipakai
  assert.match(read("../src/routes/approvals.tsx"), /testMode=\{emailData\.testMode\.has\(request\.id\)\}/);  // halaman Persetujuan meneruskan tanda
});

// Kontrak worker: log email_apply skipped ditulis saat pengiriman asli dimatikan.
test("kontrak worker: log email_apply skipped ditulis saat ALLOW_REAL_SUBMIT mati", () => {
  const handler = read("../../worker/src/handlers/emailApply.ts");  // baca handler worker
  assert.match(handler, /"skipped"/);  // ada status skipped
  assert.match(handler, /!deps\.allowRealSubmit/);  // dicek flag allowRealSubmit
  assert.match(handler, /action: "email_apply"/);  // aksi email_apply
  assert.match(handler, /approval_request_id: approvalId/);  // mencatat id persetujuan
});

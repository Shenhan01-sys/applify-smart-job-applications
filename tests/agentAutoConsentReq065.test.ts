import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
import {
  AUTO_CONSENT_HEADLINE,
  AUTO_CONSENT_LABELS_SHOWN,
  AUTO_CONSENT_LABEL_SHOWN,
  MAX_AUTO_CONSENTS,
  agentLogFacts,
  cleanAutoConsents,
  describeAutoConsents,
} from "../src/lib/agentEvidence.ts";

// STATUS REQ-065: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/agentAutoConsentReq065.test.ts) | E2E BELUM
//
// REQ-065: backend mencentang otomatis persetujuan pemrosesan data pribadi yang wajib dan menyimpan labelnya di
// `application_logs.details.auto_consents` (bentuk `reportExtensionRun` di backend/services/extension-runner.ts: `{ label, kind }`,
// label maksimal 300 karakter). Kartu Persetujuan menampilkannya sebagai catatan hanya-baca. Label di bawah dari log produksi
// SmartRecruiters Cermati (dipotong 300 karakter oleh backend) dan teks persetujuan Grab.

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

const SR_LABEL =
  "Please be informed that your application to this job offer will trigger some processing of your personal data by the recruiting company, the data controller. SmartRecruiters, the data processor, has no control over such personal data processing. For more information on these personal data processing";
const GRAB_LABEL = "You declare that you have read and agree to the job applications privacy notice of Grab.";

const T = (min: number) => new Date(Date.UTC(2026, 11, 4, 5, min, 0)).toISOString();
const extLog = (approvalId: string, status: string, min: number, details: Record<string, unknown> = {}) => ({
  status,
  created_at: T(min),
  details: { channel: "extension", run_id: `run-${min}`, approval_request_id: approvalId, fields_filled: 5, ...details },
});
const queue = (id: string, approvalId: string, status: string, min = 0) => ({
  id,
  status,
  error_message: null,
  created_at: T(min),
  job_type: "extension_apply",
  payload: { approval_request_id: approvalId },
});

test("cleanAutoConsents: label dan jenis data_processing; jenis lain, kunci tambahan, label kosong atau kembar, dan bukan daftar dibuang", () => {
  const out = cleanAutoConsents([
    { label: SR_LABEL, kind: "data_processing", controlId: "applify_c_16", value: true },
    { label: `  ${GRAB_LABEL.replace(" and ", "   and ")}  `, kind: "data_processing" },
    { label: GRAB_LABEL, kind: "data_processing" },
    { label: "Terms and Conditions", kind: "terms" },
    { label: "", kind: "data_processing" },
    { label: 5, kind: "data_processing" },
    { kind: "data_processing" },
    "bukan objek",
    null,
  ]);
  assert.deepEqual(out, [
    { label: SR_LABEL, kind: "data_processing" },
    { label: GRAB_LABEL, kind: "data_processing" },
  ]);
  for (const bad of [undefined, null, "x", 5, {}, { label: GRAB_LABEL, kind: "data_processing" }]) assert.deepEqual(cleanAutoConsents(bad), []);
  const many = Array.from({ length: 40 }, (_, i) => ({ label: `Privacy ${i}`, kind: "data_processing" }));
  assert.equal(cleanAutoConsents(many).length, MAX_AUTO_CONSENTS);
  assert.equal(cleanAutoConsents([{ label: "L".repeat(900), kind: "data_processing" }])[0].label.length, 300);
});

test("agentLogFacts: log ekstensi membawa auto_consents; log worker, log tanpa field itu, dan bentuk rusak tidak membuat kuncinya", () => {
  const facts = agentLogFacts(extLog("a1", "ready", 1, { auto_consents: [{ label: SR_LABEL, kind: "data_processing" }] }));
  assert.equal(facts.channel, "extension");
  assert.deepEqual(facts.auto_consents, [{ label: SR_LABEL, kind: "data_processing" }]);

  const worker = agentLogFacts({ status: "ready", created_at: T(1), details: { queue_job_id: "q", auto_consents: [{ label: GRAB_LABEL, kind: "data_processing" }] } });
  assert.equal("auto_consents" in worker, false, "hanya log ekstensi yang dibaca");
  assert.equal("auto_consents" in agentLogFacts(extLog("a1", "ready", 1)), false);
  for (const bad of [null, "ya", 5, [], {}, [{ label: "x", kind: "terms" }], [{ kind: "data_processing" }]]) {
    assert.equal("auto_consents" in agentLogFacts(extLog("a1", "ready", 1, { auto_consents: bad })), false);
  }
});

test("describeAutoConsents: satu baris pembuka berbahasa Indonesia, label dipotong 120 karakter, paling banyak tiga label", () => {
  assert.equal(describeAutoConsents(undefined), null);
  assert.equal(describeAutoConsents(null), null);
  assert.equal(describeAutoConsents([]), null);

  const one = describeAutoConsents([{ label: GRAB_LABEL, kind: "data_processing" }]);
  assert.equal(one?.headline, "Dicentang otomatis: persetujuan pemrosesan data pribadi.");
  assert.equal(one?.headline, `${AUTO_CONSENT_HEADLINE}.`);
  assert.deepEqual(one?.labels, [GRAB_LABEL], "label di bawah 120 karakter utuh");

  const long = describeAutoConsents([{ label: SR_LABEL, kind: "data_processing" }]);
  assert.equal(long?.labels.length, 1);
  assert.ok(SR_LABEL.length > AUTO_CONSENT_LABEL_SHOWN);
  assert.equal(long?.labels[0], `${SR_LABEL.slice(0, AUTO_CONSENT_LABEL_SHOWN).trimEnd()}...`);
  assert.ok(long!.labels[0].length <= AUTO_CONSENT_LABEL_SHOWN + 3);

  const five = describeAutoConsents(Array.from({ length: 5 }, (_, i) => ({ label: `Privacy notice ${i + 1}`, kind: "data_processing" as const })));
  assert.equal(five?.labels.length, AUTO_CONSENT_LABELS_SHOWN + 1);
  assert.deepEqual(five?.labels, ["Privacy notice 1", "Privacy notice 2", "Privacy notice 3", "dan 2 lainnya"]);
});

test("baris status agen: log ekstensi ready terbaru membawa auto_consents ke kartu Persetujuan; log yang lebih baru tanpa field itu menggantikannya", () => {
  const withConsent = extLog("a1", "ready", 9, { auto_consents: [{ label: SR_LABEL, kind: "data_processing" }] });
  const rows = buildAgentApplyRows([queue("q1", "a1", "completed")], [], [withConsent]);
  assert.deepEqual(rows.a1.auto_consents, [{ label: SR_LABEL, kind: "data_processing" }]);
  assert.equal(rows.a1.log_status, "ready");

  // Percobaan baru yang tidak mencentang apa pun tidak boleh mewarisi keterangan dari percobaan lama.
  const later = extLog("a1", "incomplete", 12);
  const rowsLater = buildAgentApplyRows([queue("q1", "a1", "completed")], [], [withConsent, later]);
  assert.equal(rowsLater.a1.log_status, "incomplete");
  assert.equal("auto_consents" in rowsLater.a1, false);

  // Laporan kirim akhir ekstensi (submitted) membawa persetujuan dari sesi pengisian.
  const submitted = extLog("a1", "success", 15, { auto_consents: [{ label: GRAB_LABEL, kind: "data_processing" }] });
  const rowsSent = buildAgentApplyRows([queue("q1", "a1", "completed")], [], [withConsent, submitted]);
  assert.deepEqual(rowsSent.a1.auto_consents, [{ label: GRAB_LABEL, kind: "data_processing" }]);
});

test("kartu AgentApplyStatus: catatan dicentang otomatis dirender dari row.auto_consents, hanya-baca, setelah ringkasan berkas", () => {
  const card = read("../src/components/AgentApplyStatus.tsx");
  assert.match(card, /import \{[^}]*describeAutoConsents[^}]*\} from "@\/lib\/agentEvidence"/);
  assert.match(card, /const autoConsent = !sentOverride && row\?\.channel === "extension" \? describeAutoConsents\(row\.auto_consents\) : null;/);

  const start = card.indexOf('data-testid="agent-auto-consent"');
  assert.ok(start > 0, "blok catatan ada");
  assert.ok(start > card.indexOf('data-testid="agent-documents"'), "di bawah ringkasan berkas terpasang");
  const block = card.slice(card.lastIndexOf("{autoConsent && (", start), card.indexOf("{row && !sentOverride && hasAgentEvidence(row)", start));
  assert.match(block, /autoConsent\.headline/);
  assert.match(block, /autoConsent\.labels\.map/);
  assert.doesNotMatch(block, /<button|<input|onClick|onChange|<Link|href=/, "catatan hanya dibaca: tanpa kontrol atau tautan");
});

test("catatan dicentang otomatis berbahasa Indonesia dan tidak menyebut hal internal", () => {
  const lib = read("../src/lib/agentEvidence.ts");
  assert.match(lib, /Dicentang otomatis: persetujuan pemrosesan data pribadi/);
  const shown = JSON.stringify(describeAutoConsents([{ label: GRAB_LABEL, kind: "data_processing" }]));
  assert.doesNotMatch(shown, /REQ-|UAT-|controlId|data_processing/);
});

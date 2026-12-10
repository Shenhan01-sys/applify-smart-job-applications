// TES catatan "dicentang otomatis" pada kartu Persetujuan: kotak persetujuan data pribadi yang dicentang agen ditampilkan hanya-baca.
// Menguji: src/lib/agentEvidence.ts (cleanAutoConsents, agentLogFacts, describeAutoConsents), src/lib/agentApplyRows.ts
// (buildAgentApplyRows) dan teks src/components/AgentApplyStatus.tsx. Jenis: unit + satu pembacaan teks. Cara jalan:
// `node --test tests/agentAutoConsentReq065.test.ts`. Data uji memakai teks persetujuan asli dari log produksi, jadi bentuknya nyata.
// Konsep: keluaran sistem luar (log dari backend) tidak dipercaya mentah; cleanAutoConsents menyaring bentuk dan panjangnya.
// Padanan Laravel: tes accessor/resource yang membersihkan JSON dari kolom details sebelum dikirim ke tampilan.
import { readFileSync } from "node:fs"; // pembaca file source
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
// buildAgentApplyRows: menggabungkan antrean, log worker, dan log ekstensi menjadi satu baris status per persetujuan.
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts";
// Konstanta batas dan fungsi pembersih/penjelas catatan centang otomatis.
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

// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Label persetujuan SmartRecruiters asli yang sudah dipotong 300 karakter oleh backend.
const SR_LABEL =
  "Please be informed that your application to this job offer will trigger some processing of your personal data by the recruiting company, the data controller. SmartRecruiters, the data processor, has no control over such personal data processing. For more information on these personal data processing";
// Label persetujuan privasi Grab, lebih pendek dari batas tampilan.
const GRAB_LABEL = "You declare that you have read and agree to the job applications privacy notice of Grab.";

// Pembuat waktu ISO pada 4 Des 2026 jam 05:mm UTC (menit sebagai argumen).
const T = (min: number) => new Date(Date.UTC(2026, 11, 4, 5, min, 0)).toISOString();
// Pembuat satu log ekstensi: status, menit, dan details tambahan (menimpa bawaan).
const extLog = (approvalId: string, status: string, min: number, details: Record<string, unknown> = {}) => ({
  status,
  created_at: T(min),
  details: { channel: "extension", run_id: `run-${min}`, approval_request_id: approvalId, fields_filled: 5, ...details },
});
// Pembuat satu baris antrean worker untuk persetujuan tertentu.
const queue = (id: string, approvalId: string, status: string, min = 0) => ({
  id,
  status,
  error_message: null,
  created_at: T(min),
  job_type: "extension_apply",
  payload: { approval_request_id: approvalId },
});

// Yang dijamin: hanya label bertipe data_processing yang lolos; jenis lain, kunci tambahan, label kosong, kembar, atau bukan daftar dibuang.
// Bug yang dicegah: data log rusak atau berlebihan masuk ke layar atau membuat layar error.
test("cleanAutoConsents: label dan jenis data_processing; jenis lain, kunci tambahan, label kosong atau kembar, dan bukan daftar dibuang", () => {
  const out = cleanAutoConsents([ // campuran masukan baik dan buruk
    { label: SR_LABEL, kind: "data_processing", controlId: "applify_c_16", value: true }, // baris sah; kunci tambahan (controlId, value) harus dibuang
    { label: `  ${GRAB_LABEL.replace(" and ", "   and ")}  `, kind: "data_processing" }, // label sama tetapi spasi berantakan: dianggap kembar dengan baris berikutnya setelah dirapikan
    { label: GRAB_LABEL, kind: "data_processing" }, // label yang sama persis: tidak boleh muncul dua kali
    { label: "Terms and Conditions", kind: "terms" }, // jenis terms bukan data_processing: dibuang
    { label: "", kind: "data_processing" }, // label kosong: dibuang
    { label: 5, kind: "data_processing" }, // label bukan string: dibuang
    { kind: "data_processing" }, // tanpa label: dibuang
    "bukan objek", // bukan objek: dibuang
    null, // null: dibuang
  ]);
  assert.deepEqual(out, [ // hasil akhir hanya dua entri bersih
    { label: SR_LABEL, kind: "data_processing" },
    { label: GRAB_LABEL, kind: "data_processing" },
  ]);
  for (const bad of [undefined, null, "x", 5, {}, { label: GRAB_LABEL, kind: "data_processing" }]) assert.deepEqual(cleanAutoConsents(bad), []); // masukan bukan daftar menghasilkan daftar kosong
  const many = Array.from({ length: 40 }, (_, i) => ({ label: `Privacy ${i}`, kind: "data_processing" })); // 40 entri sah
  assert.equal(cleanAutoConsents(many).length, MAX_AUTO_CONSENTS); // jumlah dibatasi MAX_AUTO_CONSENTS
  assert.equal(cleanAutoConsents([{ label: "L".repeat(900), kind: "data_processing" }])[0].label.length, 300); // label 900 karakter dipotong menjadi 300
});

// Yang dijamin: hanya log ekstensi yang membawa auto_consents; log worker, log tanpa field itu, dan bentuk rusak tidak membuat kuncinya.
test("agentLogFacts: log ekstensi membawa auto_consents; log worker, log tanpa field itu, dan bentuk rusak tidak membuat kuncinya", () => {
  const facts = agentLogFacts(extLog("a1", "ready", 1, { auto_consents: [{ label: SR_LABEL, kind: "data_processing" }] })); // log ekstensi dengan satu persetujuan
  assert.equal(facts.channel, "extension"); // kanal terbaca extension
  assert.deepEqual(facts.auto_consents, [{ label: SR_LABEL, kind: "data_processing" }]); // auto_consents terbawa utuh

  const worker = agentLogFacts({ status: "ready", created_at: T(1), details: { queue_job_id: "q", auto_consents: [{ label: GRAB_LABEL, kind: "data_processing" }] } }); // log worker (ada queue_job_id) dengan field yang sama
  assert.equal("auto_consents" in worker, false, "hanya log ekstensi yang dibaca"); // field tidak dibaca dari log worker
  assert.equal("auto_consents" in agentLogFacts(extLog("a1", "ready", 1)), false); // log ekstensi tanpa field: kuncinya tidak ada
  for (const bad of [null, "ya", 5, [], {}, [{ label: "x", kind: "terms" }], [{ kind: "data_processing" }]]) { // bentuk rusak satu per satu
    assert.equal("auto_consents" in agentLogFacts(extLog("a1", "ready", 1, { auto_consents: bad })), false); // kuncinya tetap tidak dibuat
  }
});

// Yang dijamin: satu kalimat pembuka Indonesia, label dipotong 120 karakter, dan paling banyak tiga label ditampilkan.
test("describeAutoConsents: satu baris pembuka berbahasa Indonesia, label dipotong 120 karakter, paling banyak tiga label", () => {
  assert.equal(describeAutoConsents(undefined), null); // undefined tidak ada catatan
  assert.equal(describeAutoConsents(null), null); // null tidak ada catatan
  assert.equal(describeAutoConsents([]), null); // daftar kosong tidak ada catatan

  const one = describeAutoConsents([{ label: GRAB_LABEL, kind: "data_processing" }]); // satu label pendek
  assert.equal(one?.headline, "Dicentang otomatis: persetujuan pemrosesan data pribadi."); // kalimat pembuka persis
  assert.equal(one?.headline, `${AUTO_CONSENT_HEADLINE}.`); // kalimat sama dengan konstanta ditambah titik
  assert.deepEqual(one?.labels, [GRAB_LABEL], "label di bawah 120 karakter utuh"); // label di bawah 120 karakter tampil utuh

  const long = describeAutoConsents([{ label: SR_LABEL, kind: "data_processing" }]); // satu label panjang
  assert.equal(long?.labels.length, 1); // tetap satu label
  assert.ok(SR_LABEL.length > AUTO_CONSENT_LABEL_SHOWN); // label asli memang lebih panjang dari batas tampil
  assert.equal(long?.labels[0], `${SR_LABEL.slice(0, AUTO_CONSENT_LABEL_SHOWN).trimEnd()}...`); // label dipotong lalu diberi tiga titik
  assert.ok(long!.labels[0].length <= AUTO_CONSENT_LABEL_SHOWN + 3); // panjang akhir tidak lebih dari batas ditambah tiga titik

  const five = describeAutoConsents(Array.from({ length: 5 }, (_, i) => ({ label: `Privacy notice ${i + 1}`, kind: "data_processing" as const }))); // lima label
  assert.equal(five?.labels.length, AUTO_CONSENT_LABELS_SHOWN + 1); // yang tampil tiga label ditambah satu baris ringkasan
  assert.deepEqual(five?.labels, ["Privacy notice 1", "Privacy notice 2", "Privacy notice 3", "dan 2 lainnya"]); // tiga label pertama lalu "dan 2 lainnya"
});

// Yang dijamin: catatan dari log ekstensi ready terbaru dibawa ke kartu; log yang lebih baru tanpa field itu menggantikannya.
test("baris status agen: log ekstensi ready terbaru membawa auto_consents ke kartu Persetujuan; log yang lebih baru tanpa field itu menggantikannya", () => {
  const withConsent = extLog("a1", "ready", 9, { auto_consents: [{ label: SR_LABEL, kind: "data_processing" }] }); // log ekstensi ready membawa auto_consents
  const rows = buildAgentApplyRows([queue("q1", "a1", "completed")], [], [withConsent]); // gabungkan antrean dan log menjadi baris status
  assert.deepEqual(rows.a1.auto_consents, [{ label: SR_LABEL, kind: "data_processing" }]); // baris persetujuan a1 membawa catatan
  assert.equal(rows.a1.log_status, "ready"); // status log ready

  // Percobaan baru yang tidak mencentang apa pun tidak boleh mewarisi keterangan dari percobaan lama.
  // Percobaan baru yang tidak mencentang apa pun tidak boleh mewarisi keterangan dari percobaan lama.
  const later = extLog("a1", "incomplete", 12); // log lebih baru, incomplete, tanpa catatan
  const rowsLater = buildAgentApplyRows([queue("q1", "a1", "completed")], [], [withConsent, later]); // gabungkan dua log: yang terbaru yang dipakai
  assert.equal(rowsLater.a1.log_status, "incomplete"); // status log mengikuti yang terbaru
  assert.equal("auto_consents" in rowsLater.a1, false); // catatan lama tidak diwarisi

  // Laporan kirim akhir ekstensi (submitted) membawa persetujuan dari sesi pengisian.
  // Laporan kirim akhir ekstensi (submitted) membawa persetujuan dari sesi pengisian.
  const submitted = extLog("a1", "success", 15, { auto_consents: [{ label: GRAB_LABEL, kind: "data_processing" }] }); // log sukses dengan catatan lain
  const rowsSent = buildAgentApplyRows([queue("q1", "a1", "completed")], [], [withConsent, submitted]); // gabungkan log lama dan log sukses
  assert.deepEqual(rowsSent.a1.auto_consents, [{ label: GRAB_LABEL, kind: "data_processing" }]); // catatan yang dipakai dari log sukses
});

// Yang dijamin: catatan dirender dari row.auto_consents, hanya-baca, di bawah ringkasan berkas (pengaitan UI lewat teks source).
test("kartu AgentApplyStatus: catatan dicentang otomatis dirender dari row.auto_consents, hanya-baca, setelah ringkasan berkas", () => {
  const card = read("../src/components/AgentApplyStatus.tsx"); // baca source kartu status
  assert.match(card, /import \{[^}]*describeAutoConsents[^}]*\} from "@\/lib\/agentEvidence"/); // kartu mengimpor describeAutoConsents
  assert.match(card, /const autoConsent = !sentOverride && row\?\.channel === "extension" \? describeAutoConsents\(row\.auto_consents\) : null;/); // catatan hanya untuk kanal ekstensi dan bukan lamaran yang sudah ditandai terkirim

  const start = card.indexOf('data-testid="agent-auto-consent"'); // posisi penanda uji blok catatan
  assert.ok(start > 0, "blok catatan ada"); // blok catatan ada
  assert.ok(start > card.indexOf('data-testid="agent-documents"'), "di bawah ringkasan berkas terpasang"); // posisinya di bawah ringkasan berkas
  const block = card.slice(card.lastIndexOf("{autoConsent && (", start), card.indexOf("{row && !sentOverride && hasAgentEvidence(row)", start)); // ambil potongan blok catatan
  assert.match(block, /autoConsent\.headline/); // blok menampilkan kalimat pembuka
  assert.match(block, /autoConsent\.labels\.map/); // blok menampilkan daftar label lewat map
  assert.doesNotMatch(block, /<button|<input|onClick|onChange|<Link|href=/, "catatan hanya dibaca: tanpa kontrol atau tautan"); // blok tanpa tombol, input, atau tautan (hanya-baca)
});

// Yang dijamin: teks catatan berbahasa Indonesia dan tidak menyebut hal internal ke pengguna.
test("catatan dicentang otomatis berbahasa Indonesia dan tidak menyebut hal internal", () => {
  const lib = read("../src/lib/agentEvidence.ts"); // baca source library
  assert.match(lib, /Dicentang otomatis: persetujuan pemrosesan data pribadi/); // kalimat pembuka ada di source
  const shown = JSON.stringify(describeAutoConsents([{ label: GRAB_LABEL, kind: "data_processing" }])); // ubah hasil tampilan menjadi string JSON agar mudah diperiksa
  assert.doesNotMatch(shown, /REQ-|UAT-|controlId|data_processing/); // tidak boleh ada kode internal atau nama field teknis di teks tampilan
});

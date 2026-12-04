import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
import {
  APPLIED_STATUS_CHUNK,
  CONTINUE_APPLICATION_LABEL,
  EMPTY_APPLIED_VIEW,
  SAME_COMPANY_REASON,
  SAME_COMPANY_WARNING,
  SAME_JOB_REASON,
  appliedView,
  parseAppliedStatuses,
  sentCompanyText,
  sentJobText,
} from "../src/lib/appliedStatus.ts";

/**
 * UAT-023 / REQ-038: teks penanda dan keadaan tombol "Lamar dengan AI". Masukan = jawaban backend yang sebenarnya
 * (tests/fixtures/applied-status-response.json, dihasilkan services/applied-status.ts dari baris production yang disamarkan).
 */
const fx = JSON.parse(readFileSync(new URL("./fixtures/applied-status-response.json", import.meta.url), "utf8")) as {
  statuses: Record<string, unknown>;
};
const J = (n: string) => `10000000-0000-4000-8000-${n.padStart(12, "0")}`;
const all = parseAppliedStatuses(fx);

test("parseAppliedStatuses: seluruh jawaban server terbaca, 12 lowongan bertanda", () => {
  assert.equal(Object.keys(all).length, 12);
  assert.equal(all[J("6")].sent?.kind, "same_job");
  assert.equal(all[J("2")].in_progress?.stage, "pending_approval");
});

test("parseAppliedStatuses: bentuk rusak tidak melempar galat dan tidak menghasilkan penanda", () => {
  for (const bad of [null, undefined, 42, "x", [], {}, { statuses: null }, { statuses: [] }, { statuses: { a: 1, b: null, c: {}, d: { sent: { kind: "lain" } }, e: { in_progress: { stage: "x" } } } }]) {
    assert.deepEqual(parseAppliedStatuses(bad), {});
  }
  const partial = parseAppliedStatuses({ statuses: { a: { sent: { kind: "same_job" } } } });
  assert.equal(partial.a.sent?.date_label, "");
  assert.equal(partial.a.blocks_apply, false, "tanpa blocks_apply = tidak memblokir");
  assert.equal(partial.a.guard_applies, true);
});

test("lowongan yang sama sudah terkirim (Insider One): 'Sudah dilamar pada <tanggal>', tombol nonaktif dengan alasan", () => {
  const v = appliedView(all[J("6")]);
  assert.deepEqual(v.badges.map((b) => [b.tone, b.text]), [["sent", "Sudah dilamar pada 3 Desember 2026"]]);
  assert.equal(v.applyDisabled, true);
  assert.equal(v.applyLabel, "Sudah dilamar");
  assert.equal(v.applyReason, SAME_JOB_REASON);
  assert.equal(v.warning, null);
});

test("perusahaan sama posisi berbeda (UAT-065, Cermati vs Cermati.com): lencana info tampil, tombol tetap aktif dengan catatan", () => {
  const v = appliedView(all[J("5")]);
  assert.equal(v.badges.length, 1);
  assert.equal(v.badges[0].tone, "company");
  assert.equal(v.badges[0].text, "Sudah melamar ke Cermati pada 4 Desember 2026");
  assert.equal(v.badges[0].detail, "Lowongan yang dilamar: Software Engineer In Test Automation Testing (junior- senior level) di Cermati.com.");
  assert.equal(v.applyDisabled, false);
  assert.equal(v.applyLabel, null);
  assert.equal(v.applyReason, null);
  assert.equal(v.warning, SAME_COMPANY_WARNING);
});

test("amarbank vs Amar Bank: nama pada kartu dipakai di teks, tanggal 29 November 2026 sama dengan pesan penjaga", () => {
  const v = appliedView(all[J("3")]);
  assert.equal(v.badges[0].text, "Sudah melamar ke amarbank pada 29 November 2026");
  assert.equal(v.badges[0].detail, "Lowongan yang dilamar: Amar Bank Digital - Business Head di Amar Bank.");
});

test("nama sama persis tanpa judul: tidak ada kalimat tambahan yang mengulang nama", () => {
  const v = appliedView({
    sent: { kind: "same_company", submitted_at: null, date_label: "1 Januari 2026", company: "Acme", prior_company: "ACME", prior_title: "Dev", application_id: "a" },
    in_progress: null,
    blocks_apply: true,
    guard_applies: true,
  });
  assert.equal(v.badges[0].detail, "Lowongan yang dilamar: Dev.");
  const none = appliedView({
    sent: { kind: "same_company", submitted_at: null, date_label: "", company: "Acme", prior_company: "Acme", prior_title: null, application_id: "a" },
    in_progress: null,
    blocks_apply: true,
    guard_applies: true,
  });
  assert.equal(none.badges[0].detail, null);
  assert.equal(none.badges[0].text, "Sudah melamar ke Acme sebelumnya");
});

test("persetujuan menunggu di perusahaan sama posisi berbeda (UAT-065, amarbank): dua lencana, tautan ke /approvals, tombol aktif 'Lanjutkan lamaran'", () => {
  const v = appliedView(all[J("2")]);
  assert.deepEqual(v.badges.map((b) => b.tone), ["company", "progress"]);
  assert.equal(v.badges[1].text, "Menunggu persetujuanmu");
  assert.deepEqual(v.badges[1].link, { to: "/approvals", label: "Buka Persetujuan" });
  assert.equal(v.applyDisabled, false);
  assert.equal(v.applyLabel, CONTINUE_APPLICATION_LABEL);
  assert.equal(v.warning, SAME_COMPANY_WARNING);
});

test("draf siap dan draf baru: tautan status, tombol tetap aktif dan jadi 'Lanjutkan lamaran' (jendela membuka draf yang ada)", () => {
  const ready = appliedView({ sent: null, in_progress: { stage: "ready", application_id: "a", approval_id: null, expires_at: null }, blocks_apply: false, guard_applies: true });
  assert.equal(ready.badges[0].text, "Lamaran siap dikirim, belum terkirim");
  assert.equal(ready.badges[0].link?.to, "/approvals");
  assert.equal(ready.applyDisabled, false);
  assert.equal(ready.applyLabel, CONTINUE_APPLICATION_LABEL);

  const draft = appliedView(all[J("9")]);
  assert.equal(draft.badges[0].text, "Draf sudah dibuat, belum diajukan");
  assert.equal(draft.badges[0].link?.to, "/applications");
  assert.equal(draft.applyDisabled, false);
  assert.equal(draft.applyLabel, CONTINUE_APPLICATION_LABEL);
});

test("Amartha (UAT-065): draf siap sekaligus perusahaan pernah dilamar posisi lain = tombol aktif 'Lanjutkan lamaran'", () => {
  const v = appliedView(all[J("8")]);
  assert.deepEqual(v.badges.map((b) => b.tone), ["company", "progress"]);
  assert.equal(v.applyDisabled, false);
  assert.equal(v.applyLabel, CONTINUE_APPLICATION_LABEL);
  assert.equal(v.warning, SAME_COMPANY_WARNING);
});

test("UAT-065 fallback server lama: bila server masih mengirim blocks_apply=true untuk same_company, alasan tetap tersedia", () => {
  const v = appliedView({
    sent: { kind: "same_company", submitted_at: null, date_label: "4 Desember 2026", company: "Team Online", prior_company: "Team Online", prior_title: "IT Tester", application_id: "a" },
    in_progress: null,
    blocks_apply: true,
    guard_applies: true,
  });
  assert.equal(v.applyDisabled, true);
  assert.equal(v.applyReason, SAME_COMPANY_REASON);
});

test("kanal manual (LinkedIn): peringatan saja, tombol tidak dinonaktifkan dan teksnya bawaan", () => {
  const v = appliedView(all[J("c")]);
  assert.equal(v.badges[0].text, "Sudah melamar ke GoTo pada 29 November 2026");
  assert.equal(v.applyDisabled, false);
  assert.equal(v.applyLabel, null);
  assert.equal(v.applyReason, null);
  assert.equal(v.warning, SAME_COMPANY_WARNING);
});

test("tanpa penanda: tampilan kosong, tombol bawaan", () => {
  assert.equal(appliedView(undefined), EMPTY_APPLIED_VIEW);
  assert.equal(appliedView(null), EMPTY_APPLIED_VIEW);
  assert.equal(appliedView({ sent: null, in_progress: null, blocks_apply: false, guard_applies: true }), EMPTY_APPLIED_VIEW);
  assert.equal(all[J("f")], undefined, "lamaran closed tanpa submitted_at tidak ditandai");
});

test("kalimat tanpa tanggal tidak menampilkan 'pada' kosong", () => {
  assert.equal(sentJobText({ date_label: "" }), "Sudah dilamar");
  assert.equal(sentCompanyText({ company: "Acme", date_label: "" }), "Sudah melamar ke Acme sebelumnya");
  assert.equal(sentCompanyText({ company: " ", date_label: "5 Mei 2026" }), "Sudah melamar ke perusahaan ini pada 5 Mei 2026");
});

test("potongan permintaan sama dengan batas server (300 id)", () => {
  assert.equal(APPLIED_STATUS_CHUNK, 300);
});

test("kabel: satu panggilan untuk daftar, penanda sampai ke kartu dan ke jendela, dan jendela tidak membuat draf bila diblokir", () => {
  const api = read("../src/services/automationApi.ts");
  assert.match(api, /async getAppliedStatus\(jobIds: readonly string\[\]\)/);
  assert.match(api, /\/api\/jobs\/applied-status/);
  assert.match(api, /ids\.slice\(i, i \+ APPLIED_STATUS_CHUNK\)/);

  const jobs = read("../src/routes/jobs.tsx");
  assert.match(jobs, /automationApi\.getAppliedStatus\(ids\)/);
  assert.match(jobs, /const jobIdsKey = useMemo\(\(\) => jobs\.map\(\(j\) => j\.id\)\.join\(","\), \[jobs\]\);/);
  assert.match(jobs, /\}, \[jobIdsKey\]\);/);
  assert.match(jobs, /applied=\{applied\[job\.id\]\}/);
  assert.match(jobs, /applied=\{applied\[selectedJob\.id\]\}/);
  assert.match(jobs, /setAppliedError\(APPLIED_LOAD_ERROR\)/);

  const modal = read("../src/components/AIApplyModal.tsx");
  assert.match(modal, /const canApply = !quotaExhausted && profileOk && !appliedInfo\.applyDisabled;/);
  assert.match(modal, /<AppliedMarkers view=\{appliedInfo\}/);

  const card = read("../src/components/JobCard.tsx");
  assert.match(card, /<AppliedMarkers view=\{appliedInfo\} \/>/);
  assert.match(card, /aria-describedby=\{!closed && appliedInfo\.applyReason/);
});

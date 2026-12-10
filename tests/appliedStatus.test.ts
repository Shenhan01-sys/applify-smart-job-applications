// TES penanda "sudah dilamar" pada kartu lowongan dan tombol "Lamar dengan AI" (parseAppliedStatuses, appliedView).
// Menguji: src/lib/appliedStatus.ts; membaca teks automationApi.ts, jobs.tsx, AIApplyModal.tsx, JobCard.tsx. Jenis: unit + pembacaan teks.
// Cara jalan: `node --test tests/appliedStatus.test.ts`. Fixture: tests/fixtures/applied-status-response.json = jawaban backend asli (data disamarkan), tidak diubah.
// Konsep: backend membalas status per lowongan; frontend mengubahnya menjadi lencana, teks tombol, dan peringatan. Tujuan: mencegah lamaran dobel.
// Padanan Laravel: tes ViewModel/Resource yang memetakan respons API ke teks tampilan; fixture mirip response JSON yang disimpan.
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file untuk tes teks source

// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
// Konstanta dan fungsi tampilan status lamaran yang diuji.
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
// Muat fixture jawaban backend asli (memuat peta statuses per id lowongan).
const fx = JSON.parse(readFileSync(new URL("./fixtures/applied-status-response.json", import.meta.url), "utf8")) as {
  statuses: Record<string, unknown>;
};
// Pembuat id lowongan palsu berformat UUID dari satu digit atau huruf.
const J = (n: string) => `10000000-0000-4000-8000-${n.padStart(12, "0")}`;
// Urai seluruh fixture sekali; dipakai semua tes di bawah.
const all = parseAppliedStatuses(fx);

// Yang dijamin: seluruh jawaban server terbaca; 12 lowongan bertanda.
test("parseAppliedStatuses: seluruh jawaban server terbaca, 12 lowongan bertanda", () => {
  assert.equal(Object.keys(all).length, 12); // jumlah lowongan bertanda
  assert.equal(all[J("6")].sent?.kind, "same_job"); // lowongan 6: sudah dilamar (lowongan sama)
  assert.equal(all[J("2")].in_progress?.stage, "pending_approval"); // lowongan 2: persetujuan menunggu
});

// Yang dijamin: bentuk rusak tidak melempar galat dan tidak menghasilkan penanda.
test("parseAppliedStatuses: bentuk rusak tidak melempar galat dan tidak menghasilkan penanda", () => {
  for (const bad of [null, undefined, 42, "x", [], {}, { statuses: null }, { statuses: [] }, { statuses: { a: 1, b: null, c: {}, d: { sent: { kind: "lain" } }, e: { in_progress: { stage: "x" } } } }]) { // sembilan bentuk masukan buruk
    assert.deepEqual(parseAppliedStatuses(bad), {}); // hasilnya peta kosong
  }
  const partial = parseAppliedStatuses({ statuses: { a: { sent: { kind: "same_job" } } } }); // data minimal tanpa field lain
  assert.equal(partial.a.sent?.date_label, ""); // tanggal kosong
  assert.equal(partial.a.blocks_apply, false, "tanpa blocks_apply = tidak memblokir"); // tanpa blocks_apply = tidak memblokir
  assert.equal(partial.a.guard_applies, true); // penjaga tetap berlaku
});

// Yang dijamin: lowongan yang sama sudah terkirim menampilkan "Sudah dilamar pada tanggal" dan tombol nonaktif dengan alasan.
test("lowongan yang sama sudah terkirim (Insider One): 'Sudah dilamar pada <tanggal>', tombol nonaktif dengan alasan", () => {
  const v = appliedView(all[J("6")]); // ubah data server menjadi tampilan
  assert.deepEqual(v.badges.map((b) => [b.tone, b.text]), [["sent", "Sudah dilamar pada 3 Desember 2026"]]); // satu lencana nada sent dengan teks bertanggal
  assert.equal(v.applyDisabled, true); // tombol nonaktif
  assert.equal(v.applyLabel, "Sudah dilamar"); // teks tombol "Sudah dilamar"
  assert.equal(v.applyReason, SAME_JOB_REASON); // alasan nonaktif
  assert.equal(v.warning, null); // tidak ada peringatan tambahan
});

// Yang dijamin: perusahaan sama tetapi posisi berbeda menampilkan lencana info; tombol tetap aktif dengan catatan.
test("perusahaan sama posisi berbeda (UAT-065, Cermati vs Cermati.com): lencana info tampil, tombol tetap aktif dengan catatan", () => {
  const v = appliedView(all[J("5")]); // data kasus Cermati
  assert.equal(v.badges.length, 1); // satu lencana
  assert.equal(v.badges[0].tone, "company"); // nada company
  assert.equal(v.badges[0].text, "Sudah melamar ke Cermati pada 4 Desember 2026"); // teks lencana
  assert.equal(v.badges[0].detail, "Lowongan yang dilamar: Software Engineer In Test Automation Testing (junior- senior level) di Cermati.com."); // keterangan lowongan yang pernah dilamar
  assert.equal(v.applyDisabled, false); // tombol aktif
  assert.equal(v.applyLabel, null); // label tombol bawaan
  assert.equal(v.applyReason, null); // tanpa alasan nonaktif
  assert.equal(v.warning, SAME_COMPANY_WARNING); // peringatan perusahaan sama
});

// Yang dijamin: nama pada kartu dipakai di teks; tanggal sama dengan pesan penjaga.
test("amarbank vs Amar Bank: nama pada kartu dipakai di teks, tanggal 29 November 2026 sama dengan pesan penjaga", () => {
  const v = appliedView(all[J("3")]); // data kasus Amar Bank
  assert.equal(v.badges[0].text, "Sudah melamar ke amarbank pada 29 November 2026"); // teks memakai nama pada kartu
  assert.equal(v.badges[0].detail, "Lowongan yang dilamar: Amar Bank Digital - Business Head di Amar Bank."); // keterangan memakai nama lowongan lama
});

// Yang dijamin: nama sama persis tanpa judul tidak menambah kalimat yang mengulang nama.
test("nama sama persis tanpa judul: tidak ada kalimat tambahan yang mengulang nama", () => {
  const v = appliedView({ // data buatan: nama sama (huruf besar berbeda), ada judul
    sent: { kind: "same_company", submitted_at: null, date_label: "1 Januari 2026", company: "Acme", prior_company: "ACME", prior_title: "Dev", application_id: "a" },
    in_progress: null,
    blocks_apply: true,
    guard_applies: true,
  });
  assert.equal(v.badges[0].detail, "Lowongan yang dilamar: Dev."); // keterangan hanya judul
  const none = appliedView({ // data buatan: nama sama, tanpa judul dan tanpa tanggal
    sent: { kind: "same_company", submitted_at: null, date_label: "", company: "Acme", prior_company: "Acme", prior_title: null, application_id: "a" },
    in_progress: null,
    blocks_apply: true,
    guard_applies: true,
  });
  assert.equal(none.badges[0].detail, null); // tanpa keterangan
  assert.equal(none.badges[0].text, "Sudah melamar ke Acme sebelumnya"); // teks tanpa tanggal
});

// Yang dijamin: persetujuan menunggu di perusahaan sama posisi berbeda menampilkan dua lencana, tautan ke /approvals, dan tombol "Lanjutkan lamaran".
test("persetujuan menunggu di perusahaan sama posisi berbeda (UAT-065, amarbank): dua lencana, tautan ke /approvals, tombol aktif 'Lanjutkan lamaran'", () => {
  const v = appliedView(all[J("2")]); // data kasus amarbank
  assert.deepEqual(v.badges.map((b) => b.tone), ["company", "progress"]); // dua lencana: perusahaan dan kemajuan
  assert.equal(v.badges[1].text, "Menunggu persetujuanmu"); // teks lencana kedua
  assert.deepEqual(v.badges[1].link, { to: "/approvals", label: "Buka Persetujuan" }); // tautan ke halaman Persetujuan
  assert.equal(v.applyDisabled, false); // tombol aktif
  assert.equal(v.applyLabel, CONTINUE_APPLICATION_LABEL); // label tombol lanjutkan
  assert.equal(v.warning, SAME_COMPANY_WARNING); // peringatan perusahaan sama
});

// Yang dijamin: draf siap dan draf baru menampilkan tautan status; tombol tetap aktif sebagai "Lanjutkan lamaran".
test("draf siap dan draf baru: tautan status, tombol tetap aktif dan jadi 'Lanjutkan lamaran' (jendela membuka draf yang ada)", () => {
  const ready = appliedView({ sent: null, in_progress: { stage: "ready", application_id: "a", approval_id: null, expires_at: null }, blocks_apply: false, guard_applies: true }); // lamaran siap dikirim
  assert.equal(ready.badges[0].text, "Lamaran siap dikirim, belum terkirim"); // teks lencana
  assert.equal(ready.badges[0].link?.to, "/approvals"); // tautan ke Persetujuan
  assert.equal(ready.applyDisabled, false); // tombol aktif
  assert.equal(ready.applyLabel, CONTINUE_APPLICATION_LABEL); // label tombol

  const draft = appliedView(all[J("9")]); // draf baru dari fixture
  assert.equal(draft.badges[0].text, "Draf sudah dibuat, belum diajukan"); // teks lencana
  assert.equal(draft.badges[0].link?.to, "/applications"); // tautan ke Lamaran Saya
  assert.equal(draft.applyDisabled, false); // tombol aktif
  assert.equal(draft.applyLabel, CONTINUE_APPLICATION_LABEL); // label tombol
});

// Yang dijamin: draf siap sekaligus perusahaan pernah dilamar posisi lain = tombol aktif "Lanjutkan lamaran".
test("Amartha (UAT-065): draf siap sekaligus perusahaan pernah dilamar posisi lain = tombol aktif 'Lanjutkan lamaran'", () => {
  const v = appliedView(all[J("8")]); // data kasus Amartha
  assert.deepEqual(v.badges.map((b) => b.tone), ["company", "progress"]); // lencana company dan progress
  assert.equal(v.applyDisabled, false); // tombol aktif
  assert.equal(v.applyLabel, CONTINUE_APPLICATION_LABEL); // label tombol
  assert.equal(v.warning, SAME_COMPANY_WARNING); // peringatan perusahaan sama
});

// Yang dijamin: server lama yang masih mengirim blocks_apply true untuk perusahaan sama tetap menghasilkan alasan.
test("UAT-065 fallback server lama: bila server masih mengirim blocks_apply=true untuk same_company, alasan tetap tersedia", () => {
  const v = appliedView({ // data buatan format server lama
    sent: { kind: "same_company", submitted_at: null, date_label: "4 Desember 2026", company: "Team Online", prior_company: "Team Online", prior_title: "IT Tester", application_id: "a" },
    in_progress: null,
    blocks_apply: true,
    guard_applies: true,
  });
  assert.equal(v.applyDisabled, true); // tombol nonaktif
  assert.equal(v.applyReason, SAME_COMPANY_REASON); // alasan perusahaan sama tersedia
});

// Yang dijamin: kanal manual (LinkedIn) hanya memberi peringatan; tombol tidak dinonaktifkan.
test("kanal manual (LinkedIn): peringatan saja, tombol tidak dinonaktifkan dan teksnya bawaan", () => {
  const v = appliedView(all[J("c")]); // data kasus kanal manual
  assert.equal(v.badges[0].text, "Sudah melamar ke GoTo pada 29 November 2026"); // teks lencana
  assert.equal(v.applyDisabled, false); // tombol aktif
  assert.equal(v.applyLabel, null); // label bawaan
  assert.equal(v.applyReason, null); // tanpa alasan
  assert.equal(v.warning, SAME_COMPANY_WARNING); // peringatan saja
});

// Yang dijamin: tanpa penanda, tampilan kosong dan tombol bawaan.
test("tanpa penanda: tampilan kosong, tombol bawaan", () => {
  assert.equal(appliedView(undefined), EMPTY_APPLIED_VIEW); // undefined: objek tampilan kosong yang sama
  assert.equal(appliedView(null), EMPTY_APPLIED_VIEW); // null: sama
  assert.equal(appliedView({ sent: null, in_progress: null, blocks_apply: false, guard_applies: true }), EMPTY_APPLIED_VIEW); // semua kosong: sama
  assert.equal(all[J("f")], undefined, "lamaran closed tanpa submitted_at tidak ditandai"); // lamaran closed tanpa tanggal kirim tidak ditandai
});

// Yang dijamin: kalimat tanpa tanggal tidak menampilkan "pada" kosong.
test("kalimat tanpa tanggal tidak menampilkan 'pada' kosong", () => {
  assert.equal(sentJobText({ date_label: "" }), "Sudah dilamar"); // tanpa tanggal
  assert.equal(sentCompanyText({ company: "Acme", date_label: "" }), "Sudah melamar ke Acme sebelumnya"); // perusahaan tanpa tanggal
  assert.equal(sentCompanyText({ company: " ", date_label: "5 Mei 2026" }), "Sudah melamar ke perusahaan ini pada 5 Mei 2026"); // nama kosong diganti "perusahaan ini"
});

// Yang dijamin: potongan permintaan sama dengan batas server (300 id).
test("potongan permintaan sama dengan batas server (300 id)", () => {
  assert.equal(APPLIED_STATUS_CHUNK, 300); // konstanta 300
});

// Yang dijamin: satu panggilan untuk daftar; penanda sampai ke kartu dan jendela; jendela tidak membuat draf bila diblokir.
test("kabel: satu panggilan untuk daftar, penanda sampai ke kartu dan ke jendela, dan jendela tidak membuat draf bila diblokir", () => {
  const api = read("../src/services/automationApi.ts"); // source service
  assert.match(api, /async getAppliedStatus\(jobIds: readonly string\[\]\)/); // fungsi getAppliedStatus
  assert.match(api, /\/api\/jobs\/applied-status/); // alamat endpoint
  assert.match(api, /ids\.slice\(i, i \+ APPLIED_STATUS_CHUNK\)/); // id dipotong per 300

  const jobs = read("../src/routes/jobs.tsx"); // source halaman Lowongan
  assert.match(jobs, /automationApi\.getAppliedStatus\(ids\)/); // halaman memanggil service
  assert.match(jobs, /const jobIdsKey = useMemo\(\(\) => jobs\.map\(\(j\) => j\.id\)\.join\(","\), \[jobs\]\);/); // kunci id lowongan dihitung dengan useMemo
  assert.match(jobs, /\}, \[jobIdsKey\]\);/); // efek bergantung pada kunci itu
  assert.match(jobs, /applied=\{applied\[job\.id\]\}/); // penanda dikirim ke kartu
  assert.match(jobs, /applied=\{applied\[selectedJob\.id\]\}/); // penanda dikirim ke jendela detail
  assert.match(jobs, /setAppliedError\(APPLIED_LOAD_ERROR\)/); // galat pemuatan ditampilkan

  const modal = read("../src/components/AIApplyModal.tsx"); // source jendela Lamar dengan AI
  assert.match(modal, /const canApply = !quotaExhausted && profileOk && !appliedInfo\.applyDisabled;/); // bisa lamar hanya bila kuota ada, profil lengkap, dan tidak diblokir
  assert.match(modal, /<AppliedMarkers view=\{appliedInfo\}/); // jendela menampilkan penanda

  const card = read("../src/components/JobCard.tsx"); // source kartu lowongan
  assert.match(card, /<AppliedMarkers view=\{appliedInfo\} \/>/); // kartu menampilkan penanda
  assert.match(card, /aria-describedby=\{!closed && appliedInfo\.applyReason/); // tombol menunjuk alasan nonaktif lewat aria-describedby
});

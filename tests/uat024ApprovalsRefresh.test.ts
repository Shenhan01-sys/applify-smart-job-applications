import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  BURST_WINDOW_MS,
  RETURN_REFRESH_MIN_GAP_MS,
  STATUS_LOADING_NOTE,
  approvalListSignature,
  createLoadSequencer,
  heldApprovalIds,
  keepListIfSame,
  nextRefreshDelayMs,
  shouldRefreshOnReturn,
  statusLoadingCountText,
} from "../src/lib/approvalsRefresh.ts";
import { AGENT_POLL_MS, CODE_POLL_MS } from "../src/lib/securityCode.ts";
import { EXPIRED_UNKNOWN_LABEL, emptyPlacementData, placementContextFromData, splitApprovalTabs } from "../src/lib/approvalTabs.ts";

// STATUS UAT-024: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E BELUM
// STATUS BL-023: SELESAI | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (/approvals tampil "Memuat daftar persetujuan..." lalu kartu aktif tanpa kedip "Status belum terbaca", bukti vault 51) | BEKU: jangan ubah
//
// UAT-024 (laporan Hans 3 Des 2026, uji Dealls QA Intern): /approvals hanya memuat daftar saat dibuka dan hanya menyegarkan status agen
// (bukan daftarnya) bila ada tugas aktif. Kartu baru dari "Ajukan ke Persetujuan" dan kartu yang baru disetujui menunggu muat ulang.
// BL-023: selama bacaan status pertama (sekitar 3,7 detik di production), kartu yang sudah selesai tampak di tab yang salah dengan label
// tebakan, tab menunjukkan angka yang berubah, dan tab Menunggu yang kosong sebentar menulis "Semua sudah diperiksa".
// Data awal halaman: `emptyEmailApplyData()` (services/emailApplyService.ts) = data penempatan kosong dengan agentLoading true.
const initialData = () => ({ ...emptyPlacementData(), agentLoading: true });
// Supabase Realtime tidak dipakai: tidak ada tabel di publikasi supabase_realtime production (SELECT pg_publication_tables, 4 Des 2026).

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-04T03:00:00Z");
const FUTURE = new Date(NOW + 3_600_000).toISOString();
const PAST = new Date(NOW - 3_600_000).toISOString();

// ---- jeda bacaan ---------------------------------------------------------------------------------------

test("jeda: 5 detik saat menunggu kode atau di jendela cepat, selain itu 15 detik (nilai lama AGENT_POLL_MS tidak berubah)", () => {
  assert.equal(CODE_POLL_MS, 5000);
  assert.equal(AGENT_POLL_MS, 15000);
  assert.equal(nextRefreshDelayMs({ awaitingCode: false, burst: false }), 15000);
  assert.equal(nextRefreshDelayMs({ awaitingCode: true, burst: false }), 5000);
  assert.equal(nextRefreshDelayMs({ awaitingCode: false, burst: true }), 5000);
  assert.equal(nextRefreshDelayMs({ awaitingCode: true, burst: true }), 5000);
  assert.equal(BURST_WINDOW_MS, 45_000);
});

test("kembali ke tab: baca ulang bila sudah lewat 3 detik atau belum pernah, tidak berulang-ulang saat fokus berganti cepat", () => {
  assert.equal(RETURN_REFRESH_MIN_GAP_MS, 3000);
  assert.equal(shouldRefreshOnReturn(null, NOW), true);
  assert.equal(shouldRefreshOnReturn(undefined, NOW), true);
  assert.equal(shouldRefreshOnReturn(Number.NaN, NOW), true);
  assert.equal(shouldRefreshOnReturn(NOW - 2999, NOW), false);
  assert.equal(shouldRefreshOnReturn(NOW - 3000, NOW), true);
});

// ---- urutan bacaan -------------------------------------------------------------------------------------

test("penutur urutan: hanya bacaan yang dimulai paling akhir yang hasilnya dipakai (bacaan latar tidak menimpa tindakan pengguna)", () => {
  const seq = createLoadSequencer();
  const background = seq.begin(); // bacaan latar mulai
  assert.equal(seq.isCurrent(background), true);
  const afterAction = seq.begin(); // pengguna menekan Sudah terkirim: bacaan baru mulai
  assert.equal(seq.isCurrent(background), false, "hasil bacaan latar yang lebih lama dibuang");
  assert.equal(seq.isCurrent(afterAction), true);
  const next = seq.begin();
  assert.equal(seq.isCurrent(afterAction), false);
  assert.equal(seq.isCurrent(next), true);
  assert.notEqual(createLoadSequencer().begin(), 0, "token pertama bukan 0 (tidak sama dengan nilai awal)");
});

// ---- daftar: kartu baru muncul tanpa muat ulang ---------------------------------------------------------

const approval = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  status: "pending",
  expires_at: FUTURE,
  reviewed_at: null,
  cover_letter: "Halo",
  answers: [],
  job_title: "QA Intern",
  ...over,
});

test("UAT-024 (a): kartu baru dari Ajukan ke Persetujuan ikut terbaca pada bacaan berikutnya, dan daftar yang sama tidak diganti", () => {
  const first: ReturnType<typeof approval>[] = [];
  const later = [approval("a-baru")];
  const merged = keepListIfSame(first, later);
  assert.equal(merged, later, "daftar berubah: yang baru dipakai");
  assert.equal(keepListIfSame(later, [approval("a-baru")]), later, "isi sama: objek lama dipertahankan, tanpa gambar ulang");
  assert.notEqual(approvalListSignature(first), approvalListSignature(later));
});

test("tanda daftar: berubah bila status, masa berlaku, tinjauan, surat, jawaban, atau alasan tolak berubah; urutan baris ikut", () => {
  const base = [approval("a1"), approval("a2")];
  const sig = approvalListSignature(base);
  for (const over of [
    { status: "approved" },
    { expires_at: PAST },
    { reviewed_at: "2026-12-04T02:00:00Z" },
    { cover_letter: "Surat baru" },
    { answers: [{ question: "q", answer: "a" }] },
    { rejection_reason: "tidak cocok" },
  ]) {
    assert.notEqual(approvalListSignature([approval("a1", over), approval("a2")]), sig, JSON.stringify(over));
  }
  assert.notEqual(approvalListSignature([base[1], base[0]]), sig);
  assert.equal(approvalListSignature(null), "");
  assert.equal(approvalListSignature(undefined), "");
});

// ---- BL-023: bacaan pertama ------------------------------------------------------------------------------

test("heldApprovalIds: hanya persetujuan disetujui tanpa baris agen, hanya selama bacaan pertama berjalan", () => {
  const list = [
    approval("review", { status: "pending" }),
    approval("ditolak", { status: "rejected" }),
    approval("esb-selesai", { status: "approved" }),
    approval("kedaluwarsa", { status: "approved", expires_at: PAST }),
    approval("sudah-ada-baris", { status: "approved" }),
  ];
  const loading = { ...initialData(), agent: { "sudah-ada-baris": { status: "completed" } as never } };
  assert.equal(loading.agentLoading, true, "data awal halaman ditandai memuat");
  assert.deepEqual([...heldApprovalIds(list, loading)].sort(), ["esb-selesai", "kedaluwarsa"]);
  // bacaan pertama selesai atau gagal: tidak ada yang ditahan
  assert.equal(heldApprovalIds(list, { ...loading, agentLoading: false }).size, 0);
  assert.equal(heldApprovalIds(list, { agent: {} }).size, 0, "tanpa tanda memuat dibaca tidak memuat");
  assert.equal(heldApprovalIds([{ id: 7, status: "approved" }, null as never], loading).size, 0, "data rusak tidak melempar");
});

test("BL-023: sebelum perbaikan kartu selesai ditebak berpindah-pindah; sesudahnya tidak ditempatkan sampai datanya ada", () => {
  const list = [
    approval("review", { status: "pending" }),
    approval("esb-selesai", { status: "approved" }),
    approval("kedaluwarsa", { status: "approved", expires_at: PAST }),
  ];
  const data = initialData();
  const ctx = (a: { id: string }) => placementContextFromData(data, a.id);

  // Tebakan lama, ditempatkan apa adanya: kartu selesai muncul di Menunggu, kartu kedaluwarsa di Riwayat berlabel "status belum terbaca".
  const before = splitApprovalTabs(list, ctx, NOW);
  assert.deepEqual(before.pending.map((p) => p.item.id), ["review", "esb-selesai"]);
  assert.equal(before.history[0].item.id, "kedaluwarsa");
  assert.equal(before.history[0].placement.label, EXPIRED_UNKNOWN_LABEL);

  // Sesudah: yang ditahan tidak ikut ditempatkan, jadi tidak ada tebakan dan tidak ada angka yang berubah.
  const held = heldApprovalIds(list, data);
  const after = splitApprovalTabs(list.filter((a) => !held.has(a.id)), ctx, NOW);
  assert.deepEqual(after.pending.map((p) => p.item.id), ["review"], "draf yang menunggu keputusan tetap tampil seketika");
  assert.deepEqual(after.history, []);

  // Sesudah bacaan pertama tiba: semuanya ditempatkan dengan data nyata.
  const loaded = {
    ...data,
    agentLoading: false,
    agentKnown: true,
    used: new Set(["esb-selesai"]),
    agent: { "esb-selesai": { status: "completed", log_status: "success" } as never },
  };
  assert.equal(heldApprovalIds(list, loaded).size, 0);
  const final = splitApprovalTabs(list, (a) => placementContextFromData(loaded, a.id), NOW);
  const stage = (id: string) => [...final.pending, ...final.history].find((p) => p.item.id === id)?.placement.stage;
  assert.equal(stage("esb-selesai"), "sent");
  assert.equal(stage("kedaluwarsa"), "expired");
});

test("teks penanda: 'Memuat status...' berdiri sendiri dan jumlahnya dipisah (dipakai tes e2e UAT-055)", () => {
  assert.equal(STATUS_LOADING_NOTE, "Memuat status...");
  assert.match(statusLoadingCountText(3), /^3 lamaran yang sudah disetujui sedang diperiksa\.$/);
  assert.doesNotMatch(statusLoadingCountText(3), /belum terbaca/);
});

// ---- penjaga sumber halaman -------------------------------------------------------------------------------

test("halaman Persetujuan: segar sendiri berkala, pada fokus, dan sesudah tindakan; hasil lama dibuang; tab tersembunyi berhenti", () => {
  const page = read("../src/routes/approvals.tsx");
  // satu putaran membaca daftar dan status bersama, dengan penutur urutan
  assert.match(page, /const \[loadSeq\] = useState\(createLoadSequencer\)/);
  assert.match(page, /const token = loadSeq\.begin\(\);/);
  assert.match(page, /if \(stopped \|\| !loadSeq\.isCurrent\(token\)\) return;/);
  assert.match(page, /if \(!loadSeq\.isCurrent\(token\)\) return;/);
  assert.match(page, /automationApi\.getPendingApprovals\(\),\s*automationApi\.getApprovalHistory\(\{ limit: APPROVAL_HISTORY_LIMIT \}\)/);
  // tab tersembunyi berhenti, kembali ke tab membaca ulang
  assert.match(page, /document\.visibilityState === "visible"/);
  assert.match(page, /document\.addEventListener\("visibilitychange", onReturn\)/);
  assert.match(page, /window\.addEventListener\("focus", onReturn\)/);
  assert.match(page, /document\.removeEventListener\("visibilitychange", onReturn\)/);
  assert.match(page, /window\.clearTimeout\(timer\)/);
  // jendela cepat sesudah setiap tindakan pengguna
  for (const handler of ["handleApproved", "handleOutcomeChanged", "handleAgentRerun", "handleConsentGranted", "handleCodeSent", "handleExtensionReconnected"]) {
    assert.match(page, new RegExp(`const ${handler} = (?:async )?\\([^)]*\\)(?:: [^=]+)? => \\{\\s*startBurst\\(\\);`), handler);
  }
  // bacaan latar yang gagal tidak menahan kartu di "Memuat status..." selamanya
  assert.match(page, /Bacaan pertama yang hasilnya sudah dibuang lalu gagal/);
  // polling lama yang hanya hidup bila ada tugas aktif sudah diganti
  assert.doesNotMatch(page, /pollingActive/);
  assert.doesNotMatch(page, /15_000/);
  // tidak ada langganan realtime yang diam-diam tidak jalan
  assert.doesNotMatch(page, /\.channel\(|postgres_changes/);
});

test("halaman Persetujuan: kartu disetujui yang statusnya belum terbaca ditahan, dihitung '…', dan tidak memicu layar kosong", () => {
  const page = read("../src/routes/approvals.tsx");
  assert.match(page, /const heldIds = heldApprovalIds\(allApprovals, emailData\);/);
  assert.match(page, /splitApprovalTabs\(allApprovals\.filter\(\(a\) => !heldIds\.has\(a\.id\)\)/);
  assert.match(page, /count: heldIds\.size > 0 \? '…' : tabs\.pending\.length/);
  assert.match(page, /count: heldIds\.size > 0 \? '…' : tabs\.history\.length/);
  assert.match(page, /data-testid="approvals-status-loading"/);
  assert.match(page, /<span className="font-medium text-foreground">\{STATUS_LOADING_NOTE\}<\/span>/);
  assert.match(page, /displayApprovals\.length === 0 && heldIds\.size > 0 \? null/);
  assert.match(page, /pendingParts\.total > 0 && heldIds\.size === 0/);
});

test("pemuatan yang dikalahkan bacaan lebih baru tidak mengakhiri layar Memuat dan tidak mengosongkan daftar (tautan ?periksa= tetap membaca daftar penuh)", () => {
  const page = read("../src/routes/approvals.tsx");
  // Pemuatan ganda (React StrictMode saat pengembangan) membuat bacaan pertama dikalahkan: ia tidak boleh membuka layar sebelum daftar terisi.
  assert.match(page, /if \(loadSeq\.isCurrent\(token\)\) setLoading\(false\);/);
  assert.doesNotMatch(page, /\} finally \{\s*setLoading\(false\);\s*\}/);
  // Galat dari bacaan yang sudah dikalahkan tidak mengosongkan daftar.
  assert.match(page, /catch \(error\) \{\s*\/\/[^\n]*\n\s*if \(!loadSeq\.isCurrent\(token\)\) return;/);
});

test("approvalsRefresh.ts lib murni: hanya mengimpor securityCode.ts", () => {
  const src = read("../src/lib/approvalsRefresh.ts");
  assert.deepEqual([...src.matchAll(/^\s*import\s.*$/gm)].map((m) => m[0]), ['import { AGENT_POLL_MS, CODE_POLL_MS } from "./securityCode.ts";']);
});

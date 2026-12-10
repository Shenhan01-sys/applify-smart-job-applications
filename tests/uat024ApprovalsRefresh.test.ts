// Menguji penyegaran otomatis halaman Persetujuan: src/lib/approvalsRefresh.ts (jeda baca, kembali ke tab, penutur urutan, tanda daftar, kartu yang ditahan saat status dimuat)
// bersama approvalTabs.ts dan securityCode.ts, plus teks routes/approvals.tsx. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: Livewire polling/wire:poll diuji dengan PHPUnit + Carbon::setTestNow; assertStringContainsString untuk Blade.
import { readFileSync } from "node:fs";  // baca source sebagai teks
import test from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import {  // konstanta jeda dan fungsi penyegaran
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
import { AGENT_POLL_MS, CODE_POLL_MS } from "../src/lib/securityCode.ts";  // jeda bacaan ketika menunggu kode
import { EXPIRED_UNKNOWN_LABEL, emptyPlacementData, placementContextFromData, splitApprovalTabs } from "../src/lib/approvalTabs.ts";  // penempatan kartu dan data awal

// STATUS UAT-024: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E BELUM
// STATUS BL-023: SELESAI | unit+integrasi LOLOS (tests/uat024ApprovalsRefresh.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (/approvals tampil "Memuat daftar persetujuan..." lalu kartu aktif tanpa kedip "Status belum terbaca", bukti vault 51) | BEKU: jangan ubah
//
// UAT-024 (laporan Hans 3 Des 2026, uji Dealls QA Intern): /approvals hanya memuat daftar saat dibuka dan hanya menyegarkan status agen
// (bukan daftarnya) bila ada tugas aktif. Kartu baru dari "Ajukan ke Persetujuan" dan kartu yang baru disetujui menunggu muat ulang.
// BL-023: selama bacaan status pertama (sekitar 3,7 detik di production), kartu yang sudah selesai tampak di tab yang salah dengan label
// tebakan, tab menunjukkan angka yang berubah, dan tab Menunggu yang kosong sebentar menulis "Semua sudah diperiksa".
// Data awal halaman: `emptyEmailApplyData()` (services/emailApplyService.ts) = data penempatan kosong dengan agentLoading true.
const initialData = () => ({ ...emptyPlacementData(), agentLoading: true });  // data awal halaman: status agen masih dimuat
// Supabase Realtime tidak dipakai: tidak ada tabel di publikasi supabase_realtime production (SELECT pg_publication_tables, 4 Des 2026).

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");  // helper baca file relatif
const NOW = Date.parse("2026-12-04T03:00:00Z");  // waktu patokan 4 Desember 2026
const FUTURE = new Date(NOW + 3_600_000).toISOString();  // tenggat di depan
const PAST = new Date(NOW - 3_600_000).toISOString();  // tenggat di belakang

// ---- jeda bacaan ---------------------------------------------------------------------------------------

// Jeda: 5 detik saat menunggu kode atau di jendela cepat, selain itu 15 detik.
test("jeda: 5 detik saat menunggu kode atau di jendela cepat, selain itu 15 detik (nilai lama AGENT_POLL_MS tidak berubah)", () => {
  assert.equal(CODE_POLL_MS, 5000);  // jeda kode 5 detik
  assert.equal(AGENT_POLL_MS, 15000);  // jeda agen 15 detik
  assert.equal(nextRefreshDelayMs({ awaitingCode: false, burst: false }), 15000);  // biasa: 15 detik
  assert.equal(nextRefreshDelayMs({ awaitingCode: true, burst: false }), 5000);  // menunggu kode: 5 detik
  assert.equal(nextRefreshDelayMs({ awaitingCode: false, burst: true }), 5000);  // jendela cepat: 5 detik
  assert.equal(nextRefreshDelayMs({ awaitingCode: true, burst: true }), 5000);  // keduanya: 5 detik
  assert.equal(BURST_WINDOW_MS, 45_000);  // jendela cepat 45 detik
});

// Kembali ke tab: baca ulang bila sudah lewat 3 detik atau belum pernah.
test("kembali ke tab: baca ulang bila sudah lewat 3 detik atau belum pernah, tidak berulang-ulang saat fokus berganti cepat", () => {
  assert.equal(RETURN_REFRESH_MIN_GAP_MS, 3000);  // jarak minimal 3 detik
  assert.equal(shouldRefreshOnReturn(null, NOW), true);  // belum pernah: baca
  assert.equal(shouldRefreshOnReturn(undefined, NOW), true);  // undefined: baca
  assert.equal(shouldRefreshOnReturn(Number.NaN, NOW), true);  // NaN: baca
  assert.equal(shouldRefreshOnReturn(NOW - 2999, NOW), false);  // 2999 ms: tidak
  assert.equal(shouldRefreshOnReturn(NOW - 3000, NOW), true);  // 3000 ms: baca
});

// ---- urutan bacaan -------------------------------------------------------------------------------------

// Penutur urutan: hanya bacaan yang dimulai paling akhir yang hasilnya dipakai.
test("penutur urutan: hanya bacaan yang dimulai paling akhir yang hasilnya dipakai (bacaan latar tidak menimpa tindakan pengguna)", () => {
  const seq = createLoadSequencer();  // buat penutur
  const background = seq.begin(); // bacaan latar mulai
  assert.equal(seq.isCurrent(background), true);  // masih yang terbaru
  const afterAction = seq.begin(); // pengguna menekan Sudah terkirim: bacaan baru mulai
  assert.equal(seq.isCurrent(background), false, "hasil bacaan latar yang lebih lama dibuang");  // bacaan latar kini usang
  assert.equal(seq.isCurrent(afterAction), true);  // bacaan baru terbaru
  const next = seq.begin();  // bacaan ketiga
  assert.equal(seq.isCurrent(afterAction), false);  // bacaan kedua usang
  assert.equal(seq.isCurrent(next), true);  // ketiga terbaru
  assert.notEqual(createLoadSequencer().begin(), 0, "token pertama bukan 0 (tidak sama dengan nilai awal)");  // token pertama bukan 0
});

// ---- daftar: kartu baru muncul tanpa muat ulang ---------------------------------------------------------

const approval = (id: string, over: Record<string, unknown> = {}) => ({  // helper: persetujuan contoh
  id,
  status: "pending",
  expires_at: FUTURE,
  reviewed_at: null,
  cover_letter: "Halo",
  answers: [],
  job_title: "QA Intern",
  ...over,
});

// Kartu baru dari Ajukan ke Persetujuan ikut terbaca pada bacaan berikutnya.
test("UAT-024 (a): kartu baru dari Ajukan ke Persetujuan ikut terbaca pada bacaan berikutnya, dan daftar yang sama tidak diganti", () => {
  const first: ReturnType<typeof approval>[] = [];  // daftar awal kosong
  const later = [approval("a-baru")];  // daftar kemudian satu kartu
  const merged = keepListIfSame(first, later);  // gabung: pakai yang baru bila berubah
  assert.equal(merged, later, "daftar berubah: yang baru dipakai");  // daftar berubah: yang baru dipakai
  assert.equal(keepListIfSame(later, [approval("a-baru")]), later, "isi sama: objek lama dipertahankan, tanpa gambar ulang");  // isi sama: daftar lama dipertahankan
  assert.notEqual(approvalListSignature(first), approvalListSignature(later));  // tanda daftar berbeda
});

// Tanda daftar berubah bila status, masa berlaku, tinjauan, surat, jawaban, atau alasan tolak berubah.
test("tanda daftar: berubah bila status, masa berlaku, tinjauan, surat, jawaban, atau alasan tolak berubah; urutan baris ikut", () => {
  const base = [approval("a1"), approval("a2")];  // dua kartu dasar
  const sig = approvalListSignature(base);  // tanda dasar
  for (const over of [  // enam jenis perubahan
    { status: "approved" },
    { expires_at: PAST },
    { reviewed_at: "2026-12-04T02:00:00Z" },
    { cover_letter: "Surat baru" },
    { answers: [{ question: "q", answer: "a" }] },
    { rejection_reason: "tidak cocok" },
  ]) {
    assert.notEqual(approvalListSignature([approval("a1", over), approval("a2")]), sig, JSON.stringify(over));  // tiap perubahan mengubah tanda
  }
  assert.notEqual(approvalListSignature([base[1], base[0]]), sig);  // urutan juga mengubah tanda
  assert.equal(approvalListSignature(null), "");  // null: kosong
  assert.equal(approvalListSignature(undefined), "");  // undefined: kosong
});

// ---- BL-023: bacaan pertama ------------------------------------------------------------------------------

// heldApprovalIds: hanya persetujuan disetujui tanpa baris agen, hanya selama bacaan pertama.
test("heldApprovalIds: hanya persetujuan disetujui tanpa baris agen, hanya selama bacaan pertama berjalan", () => {
  const list = [  // lima kartu
    approval("review", { status: "pending" }),
    approval("ditolak", { status: "rejected" }),
    approval("esb-selesai", { status: "approved" }),
    approval("kedaluwarsa", { status: "approved", expires_at: PAST }),
    approval("sudah-ada-baris", { status: "approved" }),
  ];
  const loading = { ...initialData(), agent: { "sudah-ada-baris": { status: "completed" } as never } };  // data memuat dengan satu baris agen
  assert.equal(loading.agentLoading, true, "data awal halaman ditandai memuat");  // ditandai memuat
  assert.deepEqual([...heldApprovalIds(list, loading)].sort(), ["esb-selesai", "kedaluwarsa"]);  // hanya yang disetujui, hidup, tanpa baris agen
  // bacaan pertama selesai atau gagal: tidak ada yang ditahan
  assert.equal(heldApprovalIds(list, { ...loading, agentLoading: false }).size, 0);  // bacaan selesai: tidak ada yang ditahan
  assert.equal(heldApprovalIds(list, { agent: {} }).size, 0, "tanpa tanda memuat dibaca tidak memuat");  // tanpa tanda memuat: tidak ada
  assert.equal(heldApprovalIds([{ id: 7, status: "approved" }, null as never], loading).size, 0, "data rusak tidak melempar");  // data rusak diabaikan
});

// Sebelum perbaikan kartu selesai ditebak berpindah-pindah; sesudahnya yang ditahan tidak ikut ditempatkan.
test("BL-023: sebelum perbaikan kartu selesai ditebak berpindah-pindah; sesudahnya tidak ditempatkan sampai datanya ada", () => {
  const list = [  // tiga kartu
    approval("review", { status: "pending" }),
    approval("esb-selesai", { status: "approved" }),
    approval("kedaluwarsa", { status: "approved", expires_at: PAST }),
  ];
  const data = initialData();  // data memuat
  const ctx = (a: { id: string }) => placementContextFromData(data, a.id);  // konteks penempatan dari data

  // Tebakan lama, ditempatkan apa adanya: kartu selesai muncul di Menunggu, kartu kedaluwarsa di Riwayat berlabel "status belum terbaca".
  const before = splitApprovalTabs(list, ctx, NOW);  // tebakan lama
  assert.deepEqual(before.pending.map((p) => p.item.id), ["review", "esb-selesai"]);  // kartu selesai salah di Menunggu
  assert.equal(before.history[0].item.id, "kedaluwarsa");  // kedaluwarsa di Riwayat
  assert.equal(before.history[0].placement.label, EXPIRED_UNKNOWN_LABEL);  // dengan label tidak diketahui

  // Sesudah: yang ditahan tidak ikut ditempatkan, jadi tidak ada tebakan dan tidak ada angka yang berubah.
  const held = heldApprovalIds(list, data);  // yang ditahan dikeluarkan
  const after = splitApprovalTabs(list.filter((a) => !held.has(a.id)), ctx, NOW);  // tempatkan sisanya
  assert.deepEqual(after.pending.map((p) => p.item.id), ["review"], "draf yang menunggu keputusan tetap tampil seketika");  // hanya draf di Menunggu
  assert.deepEqual(after.history, []);  // Riwayat kosong

  // Sesudah bacaan pertama tiba: semuanya ditempatkan dengan data nyata.
  const loaded = {  // sesudah bacaan pertama tiba
    ...data,
    agentLoading: false,
    agentKnown: true,
    used: new Set(["esb-selesai"]),
    agent: { "esb-selesai": { status: "completed", log_status: "success" } as never },
  };  // baris agen sukses
  assert.equal(heldApprovalIds(list, loaded).size, 0);  // tidak ada yang ditahan
  const final = splitApprovalTabs(list, (a) => placementContextFromData(loaded, a.id), NOW);  // tempatkan semua
  const stage = (id: string) => [...final.pending, ...final.history].find((p) => p.item.id === id)?.placement.stage;  // helper tahap per id
  assert.equal(stage("esb-selesai"), "sent");  // kartu selesai: sent
  assert.equal(stage("kedaluwarsa"), "expired");  // kedaluwarsa: expired
});

// Teks penanda Memuat status berdiri sendiri dan jumlahnya dipisah.
test("teks penanda: 'Memuat status...' berdiri sendiri dan jumlahnya dipisah (dipakai tes e2e UAT-055)", () => {
  assert.equal(STATUS_LOADING_NOTE, "Memuat status...");  // teks persis
  assert.match(statusLoadingCountText(3), /^3 lamaran yang sudah disetujui sedang diperiksa\.$/);  // teks jumlah kartu
  assert.doesNotMatch(statusLoadingCountText(3), /belum terbaca/);  // tanpa kata belum terbaca
});

// ---- penjaga sumber halaman -------------------------------------------------------------------------------

// Halaman Persetujuan segar sendiri berkala, pada fokus, dan sesudah tindakan pengguna.
test("halaman Persetujuan: segar sendiri berkala, pada fokus, dan sesudah tindakan; hasil lama dibuang; tab tersembunyi berhenti", () => {
  const page = read("../src/routes/approvals.tsx");  // baca source halaman
  // satu putaran membaca daftar dan status bersama, dengan penutur urutan
  assert.match(page, /const \[loadSeq\] = useState\(createLoadSequencer\)/);  // penutur urutan dipakai
  assert.match(page, /const token = loadSeq\.begin\(\);/);  // token dari penutur
  assert.match(page, /if \(stopped \|\| !loadSeq\.isCurrent\(token\)\) return;/);  // hasil usang dibuang
  assert.match(page, /if \(!loadSeq\.isCurrent\(token\)\) return;/);  // juga setelah menunggu
  assert.match(page, /automationApi\.getPendingApprovals\(\),\s*automationApi\.getApprovalHistory\(\{ limit: APPROVAL_HISTORY_LIMIT \}\)/);  // daftar dan status dibaca bersama
  // tab tersembunyi berhenti, kembali ke tab membaca ulang
  assert.match(page, /document\.visibilityState === "visible"/);  // hanya saat tab terlihat
  assert.match(page, /document\.addEventListener\("visibilitychange", onReturn\)/);  // pantau perubahan visibilitas
  assert.match(page, /window\.addEventListener\("focus", onReturn\)/);  // pantau fokus jendela
  assert.match(page, /document\.removeEventListener\("visibilitychange", onReturn\)/);  // pantau dilepas
  assert.match(page, /window\.clearTimeout\(timer\)/);  // timer dibersihkan
  // jendela cepat sesudah setiap tindakan pengguna
  for (const handler of ["handleApproved", "handleOutcomeChanged", "handleAgentRerun", "handleConsentGranted", "handleCodeSent", "handleExtensionReconnected"]) {  // jendela cepat sesudah tiap tindakan
    assert.match(page, new RegExp(`const ${handler} = (?:async )?\\([^)]*\\)(?:: [^=]+)? => \\{\\s*startBurst\\(\\);`), handler);  // handler memicu jendela cepat
  }
  // bacaan latar yang gagal tidak menahan kartu di "Memuat status..." selamanya
  assert.match(page, /Bacaan pertama yang hasilnya sudah dibuang lalu gagal/);  // bacaan gagal tidak menahan kartu
  // polling lama yang hanya hidup bila ada tugas aktif sudah diganti
  assert.doesNotMatch(page, /pollingActive/);  // polling lama sudah hilang
  assert.doesNotMatch(page, /15_000/);  // tanpa 15 detik tetap
  // tidak ada langganan realtime yang diam-diam tidak jalan
  assert.doesNotMatch(page, /\.channel\(|postgres_changes/);  // tanpa langganan realtime
});

// Kartu disetujui yang statusnya belum terbaca ditahan; tab menunjukkan elipsis dan baris Memuat status.
test("halaman Persetujuan: kartu disetujui yang statusnya belum terbaca ditahan, dihitung '…', dan tidak memicu layar kosong", () => {
  const page = read("../src/routes/approvals.tsx");  // baca source halaman
  assert.match(page, /const heldIds = heldApprovalIds\(allApprovals, emailData\);/);  // ID yang ditahan dihitung
  assert.match(page, /splitApprovalTabs\(allApprovals\.filter\(\(a\) => !heldIds\.has\(a\.id\)\)/);  // penempatan tanpa yang ditahan
  assert.match(page, /count: heldIds\.size > 0 \? '…' : tabs\.pending\.length/);  // jumlah Menunggu elipsis
  assert.match(page, /count: heldIds\.size > 0 \? '…' : tabs\.history\.length/);  // jumlah Riwayat elipsis
  assert.match(page, /data-testid="approvals-status-loading"/);  // penanda tes baris memuat
  assert.match(page, /<span className="font-medium text-foreground">\{STATUS_LOADING_NOTE\}<\/span>/);  // teks Memuat status
  assert.match(page, /displayApprovals\.length === 0 && heldIds\.size > 0 \? null/);  // keadaan kosong menunggu
  assert.match(page, /pendingParts\.total > 0 && heldIds\.size === 0/);  // jumlah baru muncul tanpa tahanan
});

// Pemuatan yang dikalahkan bacaan lebih baru tidak mengakhiri layar Memuat.
test("pemuatan yang dikalahkan bacaan lebih baru tidak mengakhiri layar Memuat dan tidak mengosongkan daftar (tautan ?periksa= tetap membaca daftar penuh)", () => {
  const page = read("../src/routes/approvals.tsx");  // baca source halaman
  // Pemuatan ganda (React StrictMode saat pengembangan) membuat bacaan pertama dikalahkan: ia tidak boleh membuka layar sebelum daftar terisi.
  assert.match(page, /if \(loadSeq\.isCurrent\(token\)\) setLoading\(false\);/);  // loading false hanya untuk bacaan terbaru
  assert.doesNotMatch(page, /\} finally \{\s*setLoading\(false\);\s*\}/);  // tanpa finally lama
  // Galat dari bacaan yang sudah dikalahkan tidak mengosongkan daftar.
  assert.match(page, /catch \(error\) \{\s*\/\/[^\n]*\n\s*if \(!loadSeq\.isCurrent\(token\)\) return;/);  // galat bacaan usang tidak mengosongkan daftar
});

// approvalsRefresh.ts murni: hanya mengimpor securityCode.ts.
test("approvalsRefresh.ts lib murni: hanya mengimpor securityCode.ts", () => {
  const src = read("../src/lib/approvalsRefresh.ts");  // baca source lib
  assert.deepEqual([...src.matchAll(/^\s*import\s.*$/gm)].map((m) => m[0]), ['import { AGENT_POLL_MS, CODE_POLL_MS } from "./securityCode.ts";']);  // hanya satu impor
});

// Menguji bahwa surat lamaran yang disunting di AIApplyModal tersinkron ke persetujuan pending lewat backend (approvalService.ts, automationApi.ts, draftApproval.ts).
// Jenis: pembaca teks + unit dengan fungsi PATCH palsu. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: assertStringContainsString + Http::fake untuk panggilan PATCH.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";  // assert/strict
import { readFileSync } from "node:fs";  // baca source sebagai teks

// Tes pembaca teks: modal, layanan, dan API saling terhubung untuk sinkron surat.
test("E2E-04: AIApplyModal menyinkronkan sunting dan tulis ulang surat ke pending approval lewat backend", () => {
  const modal = readFileSync(new URL("../src/components/AIApplyModal.tsx", import.meta.url), "utf8");  // source modal
  const service = readFileSync(new URL("../src/services/approvalService.ts", import.meta.url), "utf8");  // source layanan
  const api = readFileSync(new URL("../src/services/automationApi.ts", import.meta.url), "utf8");  // source API

  assert.match(api, /async updateApprovalCoverLetter[\s\S]{0,300}\/api\/approvals\/\$\{encodeURIComponent\(id\)\}\/cover-letter/);  // API punya endpoint PATCH cover-letter
  assert.match(api, /method:\s*'PATCH'/);  // memakai metode PATCH
  assert.match(service, /export async function syncPendingApprovalCoverLetter/);  // layanan punya fungsi sinkron
  assert.match(modal, /performRegenerate[\s\S]{0,900}syncPendingApprovalCoverLetter\(approvalId,\s*insights\.coverLetter\)/);  // tulis ulang surat memanggil sinkron
  assert.match(modal, /handleSaveEdit[\s\S]{0,600}syncPendingApprovalCoverLetter\(approvalId,\s*editedCoverLetter\)/);  // simpan sunting memanggil sinkron
  assert.match(modal, /persistPendingEdit[\s\S]{0,400}syncPendingApprovalCoverLetter\(approvalId,\s*editedCoverLetter\)/);  // sunting tertunda memanggil sinkron
});

// Bila POST mengembalikan baris pending lama dengan surat berbeda, wajib PATCH dan created = false.
test("Gelombang 10 (2): sinkronisasi PATCH /api/approvals/:id/cover-letter jika POST mengembalikan baris pending lama bersurat berbeda", async () => {
  const { syncReturnedPendingCover } = await import("../src/lib/draftApproval.ts");  // impor fungsi yang diuji

  const patchCalls: Array<{ id: string; coverLetter: string }> = [];  // catatan panggilan PATCH palsu
  const patchFn = async (id: string, coverLetter: string) => {  // PATCH palsu: catat lalu sukses
    patchCalls.push({ id, coverLetter });
    return true;
  };

  // Kasus 1: POST mengembalikan baris pending lama bersurat beda -> wajib PATCH & created = false
  const postReturnedOld = {
    id: "apr-existing-1",
    application_id: "app-other",
    status: "pending",
    cover_letter: "Surat versi tab lama.",
    answers: [],
  };
  const resDiff = await syncReturnedPendingCover(postReturnedOld, "  Surat versi terbaru di modal.  ", patchFn, false);  // jalankan sinkron
  assert.deepEqual(patchCalls, [{ id: "apr-existing-1", coverLetter: "Surat versi terbaru di modal." }]);  // PATCH dipanggil sekali dengan surat yang dirapikan
  assert.equal(resDiff.created, false);  // bukan baris baru
  assert.equal(resDiff.approval.cover_letter, "Surat versi terbaru di modal.");  // surat di hasil sudah yang terbaru

  // Kasus 2: POST mengembalikan baris baru dengan surat yang sudah identik -> tidak memanggil PATCH
  patchCalls.length = 0;  // kosongkan catatan
  const postReturnedFresh = {
    id: "apr-fresh-2",
    application_id: "app-new-2",
    status: "pending",
    cover_letter: "Surat sudah identik.",
    answers: [],
  };
  const resSame = await syncReturnedPendingCover(postReturnedFresh, "  Surat sudah identik. ", patchFn, false);  // jalankan sinkron
  assert.deepEqual(patchCalls, []);  // tidak ada PATCH
  assert.equal(resSame.created, true);  // dihitung baru

  // Kasus 3: service memanggil syncReturnedPendingCover sesudah createApproval
  const service = readFileSync(new URL("../src/services/approvalService.ts", import.meta.url), "utf8");  // baca source layanan
  const afterCreate = service.slice(service.indexOf("automationApi.createApproval"));  // potong bagian sesudah pembuatan
  assert.match(afterCreate, /syncReturnedPendingCover\(approval,\s*built\.payload\.cover_letter,\s*syncPendingApprovalCoverLetter,\s*false\)/);  // memanggil syncReturnedPendingCover
});

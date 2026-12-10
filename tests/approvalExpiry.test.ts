// TES masa berlaku persetujuan (24 jam): satu konstanta dipakai di frontend, sama dengan server, dan semua teks layar mengikuti konstanta itu.
// Menguji: src/lib/approvalExpiry.ts, privacyContent.ts, emailApply.ts; membaca teks applications.tsx, AIApplyModal.tsx, ApprovalReviewModal.tsx, approvals.tsx
// dan backend/services/approval-shared.ts (bila backend ada di sebelah frontend). Jenis: unit + pembacaan teks. Cara jalan: `node --test tests/approvalExpiry.test.ts`.
// Bug yang dicegah: teks layar menyebut "berlaku 1 jam" padahal server memberi 24 jam. Padanan Laravel: satu config key dipakai di semua view.
import { existsSync, readFileSync } from "node:fs"; // existsSync cek file ada; readFileSync membaca file
import { test } from "node:test"; // `test` = satu kasus uji
import assert from "node:assert/strict"; // assert strict
// Konstanta masa berlaku dalam jam dan dalam teks.
import { APPROVAL_VALID_HOURS, APPROVAL_VALID_TEXT } from "../src/lib/approvalExpiry.ts";
// Isi kebijakan privasi (dibaca sebagai data).
import { PRIVACY_SECTIONS } from "../src/lib/privacyContent.ts";
// getEmailApplyState: status panel email, termasuk pesan kedaluwarsa.
import { getEmailApplyState } from "../src/lib/emailApply.ts";

// Pembaca file source relatif ke file tes.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// Yang dijamin: hanya ada satu konstanta masa berlaku: 24 jam.
test("satu konstanta masa berlaku: 24 jam", () => {
  assert.equal(APPROVAL_VALID_HOURS, 24); // jumlah jam
  assert.equal(APPROVAL_VALID_TEXT, "24 jam"); // teks tampilan
});

// Yang dijamin: sama dengan masa berlaku di server; tes dilewati bila backend tidak ada di sebelah frontend (opsi skip).
test("sama dengan masa berlaku di server (APPROVAL_TTL_MS), bila backend ada di sebelah frontend", { skip: !existsSync(new URL("../../backend/services/approval-shared.ts", import.meta.url)) }, () => {
  const src = read("../../backend/services/approval-shared.ts"); // baca source backend
  const m = src.match(/export const APPROVAL_TTL_MS = (\d+) \* 60 \* 60 \* 1000/); // ambil angka jam dari ekspresi APPROVAL_TTL_MS dengan regex
  assert.ok(m, "APPROVAL_TTL_MS tidak ditemukan di backend/services/approval-shared.ts"); // ekspresi harus ditemukan; argumen kedua = pesan bila gagal
  assert.equal(Number(m[1]), APPROVAL_VALID_HOURS, "frontend dan server harus memakai masa berlaku yang sama"); // jam di server sama dengan konstanta frontend
});

// Yang dijamin: jendela detail lamaran memakai konstanta, bukan angka yang diketik sendiri.
test("jendela detail lamaran memakai konstanta, bukan angka yang diketik sendiri (temuan Gemini: 'berlaku 1 jam')", () => {
  const page = read("../src/routes/applications.tsx"); // baca source halaman Lamaran
  assert.doesNotMatch(page, /berlaku 1 jam/); // teks "berlaku 1 jam" tidak ada
  assert.match(page, /berlaku \{APPROVAL_VALID_TEXT\}/); // teks memakai konstanta
  const modal = read("../src/components/AIApplyModal.tsx"); // baca source jendela Lamar dengan AI
  assert.match(modal, /berlaku \$\{APPROVAL_VALID_TEXT\}/); // teks di jendela juga memakai konstanta
});

// Yang dijamin: tidak ada teks layar yang menyebut persetujuan berlaku selain 24 jam.
test("tidak ada teks layar yang menyebut persetujuan berlaku jam selain 24", () => {
  for (const file of ["../src/routes/applications.tsx", "../src/components/AIApplyModal.tsx", "../src/lib/emailApply.ts", "../src/lib/privacyContent.ts", "../src/components/ApprovalReviewModal.tsx", "../src/routes/approvals.tsx"]) { // enam file yang memuat teks layar
    const text = read(file); // baca file
    for (const m of text.matchAll(/(?:berlaku|masa berlakunya|batas waktu)[^.\n]{0,24}?\b(\d+)\s*jam/gi)) { // cari semua frasa "berlaku ... N jam"
      assert.equal(Number(m[1]), APPROVAL_VALID_HOURS, `${file}: "${m[0]}"`); // angka N harus sama dengan konstanta; argumen terakhir = pesan bila gagal
    }
  }
});

// Yang dijamin: kebijakan privasi dan panel email menyebut masa berlaku dari konstanta.
test("kebijakan privasi dan panel email menyebut masa berlaku dari konstanta", () => {
  const all = JSON.stringify(PRIVACY_SECTIONS); // ubah seluruh isi kebijakan menjadi satu string
  assert.ok(all.includes(`batas waktu ${APPROVAL_VALID_TEXT}`)); // ada frasa batas waktu 24 jam
  const state = getEmailApplyState( // status panel email untuk persetujuan yang sudah kedaluwarsa (data buatan)
    { id: "a", status: "approved", job_id: "j", expires_at: "2020-01-01T00:00:00Z", cover_letter: "x" } as never, // persetujuan disetujui dengan expires_at tahun 2020
    { used: false, job: null, gmailConnected: true, applyEmail: "hrd@contoh.co.id", agentBlockedReason: null } as never, // konteks: Gmail terhubung, ada email tujuan
  );
  assert.ok((state.message ?? "").includes(`(${APPROVAL_VALID_TEXT})`), state.message); // pesan memuat masa berlaku dari konstanta
});

// Tes unit + pembaca-source untuk supabase/functions/_shared/quota-reservation.ts, green-assessment.ts, dan generate-application/index.ts, plus draf migrasi SQL kuota bulanan.
// Jalankan: node --test pada file tes ini. Konsep: reservasi kuota mencegah dua permintaan paralel sama-sama lolos saat sisa kuota 1 (race condition); skor asesmen hijau dibatasi bila jawaban kosong.
// Mock: fakeAdmin meniru query builder Supabase (from, select, eq, insert, update) di memori tanpa database. Padanan Laravel: DB::shouldReceive() atau SQLite in-memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { acquireMonthlyInflightSlot, effectiveMonthlyRemaining, isValidUuid } from "../supabase/functions/_shared/quota-reservation.ts"; // reservasi slot dalam proses, sisa kuota efektif, dan validasi UUID
import { calibrateScoreWithEvidence } from "../supabase/functions/_shared/green-assessment.ts";

// Tes: reservasi kuota bulanan mencegah balapan paralel saat sisa 1, dan melepas di release().
test("47.5 U6-P2-09: reservasi kuota bulanan mencegah balapan paralel saat sisa kuota 1 dan melepas di release()", async () => {
  assert.equal(effectiveMonthlyRemaining(1, 0), 1); // sisa 1 tanpa reservasi: 1
  assert.equal(effectiveMonthlyRemaining(1, 1), 0); // sisa 1 dengan 1 reservasi berjalan: 0
  assert.equal(effectiveMonthlyRemaining(0, 2), 0); // sisa 0 tetap 0

  const logs: Array<Record<string, any>> = []; // penampung baris log palsu
  const fakeAdmin = { // klien admin palsu
    from(table: string) { // from(): mengembalikan builder palsu
      assert.equal(table, "application_logs");
      let op: "select" | "insert" | "update" = "select"; // operasi awal select
      let payload: any = null;
      let filterStatus: string | null = null;
      let filterId: string | null = null;
      const q: any = { // builder berantai: tiap metode mengembalikan dirinya
        select() { return q; }, // select tidak mengubah apa pun
        eq(col: string, val: any) { // eq mencatat filter status dan id
          if (col === "status") filterStatus = val;
          if (col === "id") filterId = val;
          return q; // filter tidak dipakai
        },
        gte() { return q; },
        insert(row: any) { // insert mencatat operasi dan isi baris
          op = "insert";
          payload = row;
          return q;
        },
        update(patch: any) { // update mencatat operasi dan perubahan
          op = "update";
          payload = patch;
          return q;
        },
        maybeSingle: async () => { // maybeSingle: menyimpan baris baru bila insert
          if (op === "insert") {
            const row = { id: `inflight-${logs.length + 1}`, ...payload };
            logs.push(row);
            return { data: row, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve: any) { // then: membuat builder bisa di-await seperti query asli
          if (op === "update") { // update menerapkan perubahan ke baris yang cocok
            for (const row of logs) {
              if (!filterId || row.id === filterId) Object.assign(row, payload);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve);
          }
          const count = logs.filter((r) => !filterStatus || r.status === filterStatus).length; // select menghitung baris sesuai filter status
          return Promise.resolve({ count, error: null }).then(resolve);
        },
      };
      return q;
    },
  };

  const first = await acquireMonthlyInflightSlot(fakeAdmin, { userId: "u1", jobId: "j1", quotaRemaining: 1 }); // permintaan pertama saat sisa 1
  assert.equal(first.allowed, true); // diizinkan

  // Permintaan paralel untuk lowongan kedua saat sisa 1 ditolak
  const second = await acquireMonthlyInflightSlot(fakeAdmin, { userId: "u1", jobId: "j2", quotaRemaining: 1 }); // permintaan paralel kedua saat sisa 1
  assert.equal(second.allowed, false); // ditolak karena slot terpakai

  // Setelah slot pertama dilepas, permintaan berikutnya diizinkan lagi
  await first.release(); // lepaskan slot pertama
  const third = await acquireMonthlyInflightSlot(fakeAdmin, { userId: "u1", jobId: "j3", quotaRemaining: 1 }); // permintaan ketiga sesudah dilepas
  assert.equal(third.allowed, true); // diizinkan lagi
});

// Tes: skor asesmen jawaban kosong atau sangat pendek dibatasi, jawaban bermakna dijaga.
test("47.5 U6-P3-12: calibrateScoreWithEvidence membatasi skor jawaban kosong/sangat pendek dan menjaga jawaban bermakna", () => {
  const highModelScore = { // skor tinggi dari model
    score: 92,
    status: "ready" as const,
    feedback: { strengths: ["Klaim"], gaps: [], developmentPath: ["Lanjut"] },
  };
  const emptyResult = calibrateScoreWithEvidence(highModelScore, [ // dua jawaban sangat pendek
    { id: "q1", question: "Apa pengalaman energi terbarukan?", answer: "ok" },
    { id: "q2", question: "Bagaimana kelola limbah?", answer: "-" },
  ]);
  assert.ok(emptyResult.score <= 45); // skor dibatasi 45 atau kurang
  assert.equal(emptyResult.status, "needs_development"); // status menjadi perlu pengembangan
  assert.ok(emptyResult.feedback.gaps.length >= 1); // ada catatan celah

  const substantive = calibrateScoreWithEvidence(highModelScore, [ // jawaban bermakna
    {
      id: "q1",
      question: "Apa pengalaman energi terbarukan?",
      answer: "Saya pernah melakukan audit efisiensi energi dan menghitung emisi karbon Scope 2 di pabrik.",
    },
  ]);
  assert.equal(substantive.score, 92); // skor tetap 92
  assert.equal(substantive.status, "ready"); // status tetap siap
});

// Tes pembaca-source: generate-application menandai draf yang dipulihkan (salvaged) agar pengguna meninjau, dan memakai reservasi kuota.
test("47.5 U6-P3-14: generate-application menandai draf salvaged agar pengguna meninjau", () => {
  const src = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // source edge function
  assert.match(src, /parsed\.salvaged/); // wajib: membaca tanda salvaged
  assert.match(src, /Perlu ditinjau: draf dipulihkan/); // wajib: catatan 'Perlu ditinjau'
  assert.match(src, /acquireMonthlyInflightSlot/); // wajib: memakai reservasi slot
});

// Tes: release() idempoten; pelepasan segera setelah consume_monthly_apply dan aman dari penghitungan ganda.
test("task-2d: slot.release() idempoten dan pelepasan dilakukan segera setelah consume_monthly_apply serta aman dari double-count SQL", async () => {
  let updates = 0; // penghitung berapa kali update dipanggil
  const fakeAdmin = { // klien admin palsu versi lebih ringkas
    from(table: string) {
      assert.equal(table, "application_logs");
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        gte: async () => ({ count: 0, error: null }), // gte mengembalikan hitungan nol
        insert() { // insert mengembalikan baris log palsu
          return {
            select() {
              return { maybeSingle: async () => ({ data: { id: "log-123" }, error: null }) };
            },
          };
        },
        update() { // update menambah penghitung
          updates += 1;
          return { eq: () => ({ eq: async () => ({ error: null }) }) };
        },
      };
    },
  };

  const slot = await acquireMonthlyInflightSlot(fakeAdmin, { userId: "u-1", jobId: "j-1", quotaRemaining: 1 }); // ambil slot saat sisa 1
  assert.equal(slot.allowed, true); // diizinkan
  await slot.release(); // release pertama
  await slot.release(); // release kedua harus no-op
  assert.equal(updates, 1, "release() kedua (dari finally) harus menjadi no-op tanpa query ulang"); // update hanya sekali

  const edgeSrc = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // source edge function
  const consumeIdx = edgeSrc.indexOf('rpc("consume_monthly_apply"'); // posisi pemanggilan RPC kuota
  const releaseAfterConsumeIdx = edgeSrc.indexOf("await slot?.release();", consumeIdx); // posisi release sesudah consume
  const returnIdx = edgeSrc.indexOf("return json({ application: app", consumeIdx); // posisi return respons sukses
  assert.ok(consumeIdx > 0 && releaseAfterConsumeIdx > consumeIdx && releaseAfterConsumeIdx < returnIdx); // urutan: consume, release, lalu return
});

// Tes: draf migrasi SQL kuota bulanan memuat NOT EXISTS dan cast UUID yang aman.
test("task-2d: draf SQL monthly_quota_reserve memuat NOT EXISTS & cast UUID aman", () => {
  const sqlUrl = new URL("../../database/migrations/DRAFT_2026-11-26_monthly_quota_reserve.sql", import.meta.url); // lokasi draf di folder database
  const sqlDraft = readFileSync(sqlUrl, "utf8"); // baca isi draf
  // Jangan skip bila kosong: draf kosong berarti regresi (kontrak kuota bulanan hilang), bukan alasan melewati tes.
  assert.ok(
    sqlDraft.trim().length > 0,
    "DRAFT_2026-11-26_monthly_quota_reserve.sql kosong (0 byte): draf SQL harus berisi kontrak NOT EXISTS & cast UUID aman",
  );
  assert.match(sqlDraft, /NOT EXISTS\s*\(\s*SELECT 1\s+FROM public\.ai_applications/i); // wajib: NOT EXISTS terhadap ai_applications
  assert.match(sqlDraft, /~[*]\s*'\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}\$'/i); // wajib: cek pola UUID dengan regex
  assert.match(sqlDraft, /THEN\s*\(l\.details ->> 'job_id'\)::uuid\s+ELSE NULL/i); // wajib: cast hanya bila cocok pola, selain itu NULL
});

// Tes: jobId non-UUID ditolak sebelum reservasi kuota.
test("Gelombang 11 (2): isValidUuid & generate-application menolak jobId non-UUID sebelum reservasi kuota", () => {
  assert.equal(isValidUuid("11111111-1111-4111-8111-111111111111"), true); // UUID sah
  assert.equal(isValidUuid("  11111111-1111-4111-8111-111111111111  "), true);
  assert.equal(isValidUuid(""), false); // kosong ditolak
  assert.equal(isValidUuid("not-a-uuid"), false);
  assert.equal(isValidUuid(null), false); // null ditolak

  const edgeSrc = readFileSync(new URL("../supabase/functions/generate-application/index.ts", import.meta.url), "utf8"); // source edge function
  const uuidIdx = edgeSrc.indexOf("isValidUuid(jobId)"); // posisi validasi UUID
  const reserveIdx = edgeSrc.indexOf("acquireMonthlyInflightSlot("); // posisi reservasi kuota
  assert.ok(uuidIdx > 0 && reserveIdx > uuidIdx, "validasi UUID harus sebelum reservasi kuota bulanan"); // validasi harus lebih awal dari reservasi
});

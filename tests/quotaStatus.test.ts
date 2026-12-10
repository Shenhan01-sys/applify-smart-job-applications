// Tes unit + pembaca-source untuk src/lib/quotaStatus.ts (parseQuotaStatus, DEFAULT_MONTHLY_QUOTA) dan kecocokan kode dengan database.
// Jalankan: node --test pada file tes ini. Konsep: RPC Supabase mengembalikan array satu baris, bukan objek; parser menormalkan bentuknya dan tidak pernah melempar galat.
// Padanan Laravel: unit test DTO/resource yang memetakan hasil query ke bentuk tetap, plus tes kontrak antara kode dan skema tabel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseQuotaStatus, DEFAULT_MONTHLY_QUOTA } from "../src/lib/quotaStatus.ts"; // fungsi parser dan konstanta kuota bawaan (10 draf per bulan)

// ---- kuota draf AI bulanan: cara membaca hasil get_quota_status / consume_monthly_apply -----------------

// Tes: hasil RPC berupa array satu baris dibaca ke bentuk {quota, used, remaining, allowed}.
test("kuota: hasil RPC berupa array satu baris dibaca dengan benar (limit_qty, used, remaining)", () => {
  const q = parseQuotaStatus([{ allowed: true, used: 3, limit_qty: 10, remaining: 7, period: "monthly" }]); // satu baris hasil RPC dengan sisa 7
  assert.deepEqual(q, { quota: 10, used: 3, remaining: 7, allowed: true }); // bentuk hasil yang dinormalkan
});

// Tes: kuota habis menghasilkan remaining 0 dan allowed false.
test("kuota: sudah habis -> remaining 0 dan allowed false", () => {
  const q = parseQuotaStatus([{ allowed: false, used: 10, limit_qty: 10, remaining: 0 }]); // baris hasil RPC kuota habis
  assert.equal(q.remaining, 0);
  assert.equal(q.allowed, false); // allowed harus false
});

// Tes: objek tunggal juga diterima; remaining dihitung sendiri bila tidak ada.
test("kuota: objek tunggal (bukan array) juga diterima; remaining dihitung bila tidak ada", () => {
  assert.deepEqual(parseQuotaStatus({ used: 4, limit_qty: 20 }), { quota: 20, used: 4, remaining: 16, allowed: true }); // 20 - 4 = 16 sisa, masih boleh
  assert.deepEqual(parseQuotaStatus({ used: 25, limit_qty: 20 }), { quota: 20, used: 25, remaining: 0, allowed: false }); // terpakai melebihi batas: sisa 0 dan tidak boleh
});

// Tes: data kosong atau salah bentuk memakai kuota bawaan 10 dan tidak melempar galat.
test("kuota: data kosong/null/salah bentuk memakai bawaan 10 dan tidak melempar", () => {
  const fresh = { quota: DEFAULT_MONTHLY_QUOTA, used: 0, remaining: DEFAULT_MONTHLY_QUOTA, allowed: true }; // hasil bawaan yang diharapkan
  for (const raw of [null, undefined, [], "x", 42]) assert.deepEqual(parseQuotaStatus(raw), fresh); // semua masukan buruk (null, undefined, array kosong, teks, angka) menghasilkan hasil bawaan
  assert.equal(DEFAULT_MONTHLY_QUOTA, 10); // konstanta bawaan memang 10
});

// Tes: angka tidak valid (negatif, bukan angka) diabaikan; angka berupa teks diterima.
test("kuota: angka tidak valid (negatif, NaN, teks) diabaikan; angka berupa teks diterima", () => {
  const q = parseQuotaStatus([{ used: -5, limit_qty: "20", remaining: "abc" }]); // used negatif dan remaining 'abc' diabaikan, limit '20' dibaca
  assert.deepEqual(q, { quota: 20, used: 0, remaining: 20, allowed: true }); // hasil: kuota 20, terpakai 0, sisa 20
});

// Tes: membaca .remaining langsung dari array (cara lama yang salah) memang undefined; parser tidak bergantung padanya.
test("kuota: membaca remaining langsung dari array (cara lama) memang undefined, parser tidak bergantung padanya", () => {
  const rows: any = [{ used: 10, limit_qty: 10, remaining: 0, allowed: false }]; // array satu baris
  assert.equal(rows.remaining, undefined); // properti remaining pada array tidak ada
  assert.equal(parseQuotaStatus(rows).remaining, 0); // parser tetap membaca remaining dari baris pertama
});

// ---- AIApplyModal hanya boleh membaca kolom/fungsi yang ada di schema.sql dan rpc.sql ---------------------

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes pembaca-source: kolom yang dipilih AIApplyModal ada di schema.sql dan modal memakai RPC get_quota_status (mencegah query ke kolom yang sudah tidak ada).
test("AIApplyModal: kolom subscriptions yang dipilih ada di schema.sql dan memakai RPC get_quota_status", () => {
  const modal = read("../src/components/AIApplyModal.tsx"); // source modal AI Apply
  const schema = read("../../database/schema.sql"); // file skema database
  const rpc = read("../../database/rpc.sql"); // file definisi fungsi RPC

  const table = schema.match(/create table if not exists public\.subscriptions \(([\s\S]*?)\n\);/); // ambil isi CREATE TABLE subscriptions dengan regex
  assert.ok(table, "tabel subscriptions ada di schema.sql"); // tabelnya harus ada di skema
  const columns = new Set([...table![1].matchAll(/^\s{2}(\w+)\s/gm)].map((m) => m[1])); // kumpulkan nama kolom (baris yang diawali dua spasi dan nama kolom)
  assert.ok(columns.has("ai_model_tier")); // kolom ai_model_tier harus ada

  const selected = [...modal.matchAll(/\.from\("subscriptions"\)\s*\.select\("([^"]+)"\)/g)].flatMap((m) => // cari semua .from('subscriptions').select('...') di modal
    m[1].split(",").map((c) => c.trim()),
  );
  assert.ok(selected.length > 0, "modal membaca subscriptions"); // modal memang membaca subscriptions
  for (const col of selected) assert.ok(columns.has(col), `kolom ${col} tidak ada di schema.sql`); // setiap kolom yang dipilih harus ada di skema

  assert.doesNotMatch(modal, /monthly_quota|used_quota/); // dilarang: nama kolom kuota lama
  assert.match(modal, /rpc\("get_quota_status", \{ p_user_id: user\.id \}\)/); // wajib: modal memanggil RPC get_quota_status dengan id pengguna
  assert.match(rpc, /function public\.get_quota_status\(p_user_id uuid\)/i); // wajib: fungsi RPC itu ada di rpc.sql
});

// Tes pembaca-source: edge function generate-application membaca hasil RPC lewat parseQuotaStatus, bukan properti array.
test("Edge Function generate-application membaca hasil RPC lewat parseQuotaStatus, bukan properti array", () => {
  const fn = read("../supabase/functions/generate-application/index.ts"); // source edge function
  assert.match(fn, /parseQuotaStatus\(quotaStatus\)/); // wajib: memakai parseQuotaStatus
  assert.doesNotMatch(fn, /quotaStatus\.remaining/); // dilarang: quotaStatus.remaining (selalu undefined pada array)
});

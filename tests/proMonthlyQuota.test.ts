// Menguji kuota draf AI bulanan: src/lib/quotaStatus.ts (Free 10, Pro 100), teks paket di planInfo.ts, konstanta backend, dan draf migrasi SQL.
// Jenis: unit + pembaca teks lintas repo. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk config plan + tes migrasi memakai file SQL sebagai teks.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";  // cek file, baca, daftar folder, info file
import { join } from "node:path";  // gabung path
import { fileURLToPath } from "node:url";  // ubah URL modul jadi path
import {  // konstanta kuota bulanan dan pencari kuota per paket
  DEFAULT_MONTHLY_QUOTA,
  FREE_MONTHLY_QUOTA,
  PRO_MONTHLY_QUOTA,
  monthlyQuotaForTier,
} from "../src/lib/quotaStatus.ts";
import { FREE_FEATURES, PRO_FEATURES } from "../src/lib/planInfo.ts";  // daftar fitur paket Free dan Pro

// Keputusan Hans 26 November 2026: kuota draf AI bulanan Pro 100, Free tetap 10.
// Angka yang menegakkan batas ada di database (subscriptions.monthly_quota, diisi trigger dari draf SQL).
// Tes ini mengunci angka di kode, teks harga, dan draf SQL supaya tidak saling berbeda.

const here = fileURLToPath(new URL(".", import.meta.url));  // folder file tes
const frontend = join(here, "..");  // folder frontend
const project = join(frontend, "..");  // folder project
const read = (rel: string) => readFileSync(join(project, rel), "utf8");  // helper baca file relatif terhadap project

const DRAFT_SQL = "database/migrations/DRAFT_2026-11-26_pro_monthly_quota_100.sql";  // lokasi draf migrasi SQL
const sqlAvailable = existsSync(join(project, DRAFT_SQL));  // apakah file SQL ada
const sqlCode = () =>  // helper: isi SQL tanpa baris komentar
  read(DRAFT_SQL)
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

function sourceFiles(dir: string, out: string[] = []): string[] {  // helper: kumpulkan semua file ts dan tsx di folder
  for (const name of readdirSync(dir)) {  // tiap entri folder
    if (name === "node_modules" || name === "dist") continue;  // lewati node_modules dan dist
    const p = join(dir, name);  // path penuh
    if (statSync(p).isDirectory()) sourceFiles(p, out);  // masuk subfolder
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);  // hanya ts dan tsx
  }
  return out;
}

// Kuota bulanan: Free 10, Pro 100; paket lain atau kosong dianggap Free.
test("kuota draf bulanan: Free 10, Pro 100, paket lain atau kosong dianggap Free", () => {
  assert.equal(FREE_MONTHLY_QUOTA, 10);  // Free 10
  assert.equal(PRO_MONTHLY_QUOTA, 100);  // Pro 100
  assert.equal(DEFAULT_MONTHLY_QUOTA, FREE_MONTHLY_QUOTA);  // bawaan sama dengan Free
  assert.equal(monthlyQuotaForTier("pro"), 100);  // pro huruf kecil
  assert.equal(monthlyQuotaForTier("Pro"), 100);  // Pro huruf campur
  assert.equal(monthlyQuotaForTier(" PRO "), 100);  // dengan spasi
  assert.equal(monthlyQuotaForTier("free"), 10);  // free
  assert.equal(monthlyQuotaForTier("kampus"), 10);  // paket tak dikenal: 10
  assert.equal(monthlyQuotaForTier(""), 10);  // kosong: 10
  assert.equal(monthlyQuotaForTier(null), 10);  // null: 10
  assert.equal(monthlyQuotaForTier(undefined), 10);  // undefined: 10
  assert.equal(monthlyQuotaForTier(100), 10);  // bukan teks: 10
});

// Kartu paket menyebut 100 draf per bulan untuk Pro dan 10 untuk Free.
test("kartu paket menyebut 100 draf per bulan untuk Pro dan 10 untuk Free", () => {
  assert.ok(PRO_FEATURES.includes("100 draf AI per bulan (kuota bulanan)"));  // Pro 100
  assert.ok(FREE_FEATURES.includes("10 draf AI per bulan (kuota bulanan)"));  // Free 10
  assert.equal(PRO_FEATURES.filter((f) => /ditetapkan per akun|bawaan 10/i.test(f)).length, 0);  // tanpa teks lama
  // Batas kirim per hari tidak berubah (Free 10, Pro 20) dan tidak tertukar dengan kuota draf.
  assert.ok(PRO_FEATURES.some((f) => /^Hingga 20 lamaran terkirim per hari/.test(f)));  // batas kirim harian tidak tertukar
});

// Konstanta kuota di backend sama dengan frontend.
test("konstanta kuota di backend sama dengan frontend", () => {
  const be = read("backend/services/quota-status.ts");  // baca source backend
  assert.match(be, /DEFAULT_MONTHLY_QUOTA = 10/);  // bawaan 10
  assert.match(be, /FREE_MONTHLY_QUOTA = 10/);  // Free 10
  assert.match(be, /PRO_MONTHLY_QUOTA = 100/);  // Pro 100
});

// Draf SQL kuota Pro 100: trigger mengikuti paket, update hanya Pro aktif, idempoten, tanpa perintah merusak.
test("draf SQL kuota Pro 100: trigger mengikuti paket, update Pro aktif, idempoten, tidak ada perintah merusak", { skip: !sqlAvailable }, () => {
  const raw = read(DRAFT_SQL);  // SQL mentah
  const sql = sqlCode();  // SQL tanpa komentar
  assert.match(raw, /BELUM DITERAPKAN KE PRODUCTION/);  // masih ditandai belum diterapkan
  assert.match(sql, /^\s*BEGIN;/m);  // dibungkus transaksi
  assert.match(sql, /^\s*COMMIT;/m);  // di-commit

  // Angka di SQL sama dengan angka di kode.
  const caseAll = [...sql.matchAll(/CASE WHEN v_is_pro THEN (\d+) ELSE (\d+) END/g)];  // angka di SQL = angka di kode
  assert.ok(caseAll.length >= 2, "INSERT dan UPDATE sama-sama memakai angka paket");  // INSERT dan UPDATE memakai angka paket
  for (const m of caseAll) {  // tiap CASE
    assert.equal(Number(m[1]), PRO_MONTHLY_QUOTA);  // angka Pro sama
    assert.equal(Number(m[2]), FREE_MONTHLY_QUOTA);  // angka Free sama
  }
  assert.match(sql, /ALTER COLUMN monthly_quota SET DEFAULT 10/);  // bawaan kolom 10
  assert.match(sql, /SET monthly_quota = 100/);  // update ke 100

  // Trigger: dibuat ulang tanpa gagal, hanya BEFORE INSERT atau perubahan ai_model_tier.
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.subscriptions_apply_plan_monthly_quota\(\)/);  // fungsi trigger dibuat ulang
  assert.match(sql, /DROP TRIGGER IF EXISTS trg_subscriptions_monthly_quota ON public\.subscriptions/);  // trigger lama dibuang
  assert.match(sql, /BEFORE INSERT OR UPDATE OF ai_model_tier ON public\.subscriptions/);  // hanya BEFORE INSERT atau ubah paket
  // Pembaruan kuota khusus: perubahan paket tidak menimpa angka yang diisi operator di pernyataan yang sama.
  assert.match(sql, /NEW\.monthly_quota IS NOT DISTINCT FROM OLD\.monthly_quota/);  // kuota khusus operator tidak ditimpa

  // UPDATE satu kali hanya untuk Pro aktif dan hanya menaikkan.
  const update = sql.match(/UPDATE public\.subscriptions[\s\S]*?;/)?.[0] ?? "";  // ambil pernyataan UPDATE
  assert.match(update, /lower\(coalesce\(ai_model_tier, ''\)\) = 'pro'/);  // hanya Pro
  assert.match(update, /coalesce\(status, 'active'\) = 'active'/);  // hanya langganan aktif
  assert.match(update, /expires_at IS NULL OR expires_at > now\(\)/);  // belum kedaluwarsa
  assert.match(update, /coalesce\(monthly_quota, 0\) < 100/);  // hanya menaikkan
  assert.doesNotMatch(update, /used_quota|quota_period/);  // tidak menyentuh pemakaian

  // Non-destruktif dan tidak menyentuh pemakaian.
  assert.doesNotMatch(sql, /DROP TABLE|DROP COLUMN|TRUNCATE|DELETE\s+FROM/i);  // tanpa perintah merusak
  // Ada query cek sebelum dan sesudah migrasi.
  assert.match(raw, /PRE-CHECK/);  // ada query cek sebelum
  assert.match(raw, /POST-CHECK/);  // dan sesudah
  assert.match(raw, /Rollback/i);  // ada rencana kembali
});

// Tidak ada kode browser yang menulis tabel subscriptions (hanya service_role di backend).
test("tidak ada kode browser yang menulis tabel subscriptions atau mengubah ai_model_tier / monthly_quota", () => {
  for (const file of sourceFiles(join(frontend, "src"))) {  // tiap file src
    const code = readFileSync(file, "utf8");  // baca isi
    assert.doesNotMatch(  // tidak boleh menulis subscriptions
      code,
      /from\(\s*["'`]subscriptions["'`]\s*\)\s*\.\s*(insert|update|upsert|delete)\b/,
      `${file}: browser tidak boleh menulis subscriptions (hanya service_role)`,
    );
  }
  // Checkout simulasi tidak mengubah paket di database; kuota 100 baru berlaku lewat penulisan service_role.
  const store = readFileSync(join(frontend, "src/lib/subscriptionStore.ts"), "utf8");
  assert.match(store, /TIDAK mengubah paket pengguna di database/);  // checkout simulasi tidak mengubah paket di database
});

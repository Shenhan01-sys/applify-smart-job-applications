// Tes pembaca-source untuk src/hooks/useSubscription.ts. Hook ini hanya boleh meminta kolom tabel subscriptions yang benar-benar ada di database produksi.
// Jalankan: node --test pada file tes ini. Latar belakang: permintaan kolom yang tidak ada membuat PostgREST membalas HTTP 400 dan halaman Pengaturan gagal memuat kuota.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Uji E2E klik 20 November 2026: halaman Pengaturan menampilkan "Kuota belum bisa dimuat" karena
// useSubscription meminta subscriptions.current_period_end, kolom yang tidak ada di produksi (HTTP 400).
// Tes: useSubscription hanya meminta kolom subscriptions yang ada di produksi.
test("useSubscription hanya meminta kolom subscriptions yang ada di produksi", () => {
  const src = read("../src/hooks/useSubscription.ts"); // source hook langganan
  const select = /from\("subscriptions"\)\.select\("([^"]+)"\)/.exec(src)?.[1]; // ambil daftar kolom dari .select('...') pada tabel subscriptions
  assert.ok(select, "query subscriptions ditemukan"); // query harus ditemukan
  const cols = select.split(",").map((c) => c.trim()); // pecah daftar kolom menjadi array
  // Kolom produksi dari information_schema.columns, 20 November 2026.
  const live = new Set([ // himpunan kolom produksi yang diketahui (dari information_schema)
    "id", "user_id", "plan_name", "status", "monthly_quota", "used_quota", "started_at", "expires_at", "created_at",
    "updated_at", "daily_apply_quota", "ai_model_tier", "acceptance_prediction_accuracy", "quota_period",
  ]);
  for (const c of cols) assert.ok(live.has(c), `kolom ${c} ada di produksi`); // tiap kolom yang diminta harus ada di himpunan
  assert.doesNotMatch(src, /\?\.current_period_end/, "hasil query tidak dibaca dari kolom yang tidak ada"); // dilarang: membaca kolom yang tidak ada di produksi
});

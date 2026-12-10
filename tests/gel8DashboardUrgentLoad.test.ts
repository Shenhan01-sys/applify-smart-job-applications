// Tes pembaca-source untuk src/routes/dashboard.tsx: banner Tindakan mendesak dimuat di efek sendiri, tanpa polling, hanya membaca.
// Jalankan: node --test pada file tes ini. Perilaku di browser dijaga spec Playwright dashboard-urgent; tes ini menjaga susunan kodenya.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source sebagai teks

/**
 * Perbaikan hasil review Gelombang 8 untuk banner Tindakan mendesak. Membaca kode sumber karena halaman bergantung pada
 * supabase-js dan alias "@/"; perilakunya sendiri dijaga tes Playwright (tests/e2e/dashboard-urgent.spec.ts).
 */
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: banner mendesak tidak ikut Promise.all utama, tidak berulang, dan hanya membaca data.
test("E2E-06: banner Tindakan mendesak dimuat di efek sendiri, tanpa polling, hanya membaca", () => {
  const dash = read("../src/routes/dashboard.tsx"); // source dashboard

  // Tidak lagi ikut Promise.all utama: Beranda tidak menunggu backend persetujuan.
  const mainStart = dash.indexOf("const [p, apps, q, summary, approvedRes] = await Promise.all(["); // posisi awal Promise.all utama
  assert.ok(mainStart > 0, "Promise.all utama harus berisi lima kueri data Beranda"); // Promise.all utama harus ada
  const mainEnd = dash.indexOf("]);", mainStart); // posisi akhir Promise.all
  assert.doesNotMatch(dash.slice(mainStart, mainEnd), /getPendingApprovals|loadEmailApplyData|automation_queue|application_logs/); // dilarang: kueri persetujuan atau antrean di dalam Promise.all utama

  assert.equal((dash.match(/getPendingApprovals\(\)/g) ?? []).length, 1); // getPendingApprovals hanya dipanggil sekali
  const urgentEffect = dash.slice(dash.indexOf("const userId = user?.id;")); // potongan efek banner
  // Data kartu dibaca oleh pemuat yang sama dengan halaman Persetujuan (RLS ke baris milik sendiri), bukan kueri sendiri.
  assert.match(urgentEffect, /loadEmailApplyData\(history as unknown as ApprovalLike\[\], \{ placementOnly: true \}\)/); // wajib: data dibaca lewat pemuat yang sama dengan halaman Persetujuan
  assert.doesNotMatch(urgentEffect, /from\("automation_queue"\)|from\("application_logs"\)/); // dilarang: kueri langsung ke tabel antrean atau log
  assert.match(urgentEffect, /summarizeUrgentActions\(\{ pendingApprovals, history, data \}\)/); // wajib: ringkasan dihitung dari data itu
  assert.match(urgentEffect, /let cancelled = false/); // wajib: penanda pembatalan efek
  assert.match(urgentEffect, /\[userId, reloadKey\]/); // wajib: efek bergantung pada pengguna dan kunci muat ulang
  // Hanya membaca dan tidak berulang.
  assert.doesNotMatch(dash, /setInterval|visibilitychange/); // dilarang: polling dan pendengar visibilitas
  assert.doesNotMatch(urgentEffect, /\.(insert|update|upsert|delete)\(/); // dilarang: menulis ke database
});

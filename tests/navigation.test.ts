// Tes unit + pembaca-source untuk src/lib/navItems.ts, subscriptionStore.ts, AppShell, hook useSubscription, serta rute settings, subscription, payment, profile, automation-settings.
// Jalankan: node --test pada file tes ini. Tujuan: menu navigasi konsisten (label Indonesia, rute tagihan tertutup), dan paket serta kuota dibaca dari database, bukan localStorage.
// Padanan Laravel: arch test menu (config/menu), middleware feature flag, dan unit test helper paket.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MOBILE_TAB_ITEMS, NAV_GROUPS, NAV_ITEMS, isActivePath } from "../src/lib/navItems.ts"; // daftar menu, bilah tab ponsel, kelompok menu, dan penentu halaman aktif
import { planFromRow } from "../src/lib/subscriptionStore.ts"; // pengubah baris langganan menjadi nama paket

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: Profil ada di menu penuh dan bilah ponsel; Persetujuan terjangkau satu ketukan di ponsel.
test("menu: Profil ada di menu penuh dan bilah ponsel; Persetujuan terjangkau satu ketukan di ponsel", () => {
  assert.ok(NAV_ITEMS.some((i) => i.to === "/profile")); // Profil ada di menu
  assert.ok(MOBILE_TAB_ITEMS.some((i) => i.to === "/profile"));
  assert.ok(MOBILE_TAB_ITEMS.some((i) => i.to === "/approvals")); // Persetujuan ada di bilah tab ponsel
  assert.equal(MOBILE_TAB_ITEMS.length, 5); // bilah tab ponsel berisi lima item
});

// Tes: label menu berbahasa Indonesia, dan LinkedIn, langganan, serta pembayaran tidak ada di menu utama.
test("menu: label Indonesia, tanpa LinkedIn, langganan, atau pembayaran di menu utama", () => {
  const labels = NAV_ITEMS.map((i) => i.label).join(" | "); // gabungkan label menu
  for (const english of ["Dashboard", "Job Feed", "Applications", "Approvals", "Automation", "Skill Radar", "Blind Merit Mode", "Green Career", "Settings", "Logout"]) { // label Inggris lama tidak boleh ada
    assert.ok(!labels.includes(english), `label Inggris masih ada: ${english}`);
  }
  const targets = [...NAV_ITEMS, ...MOBILE_TAB_ITEMS].map((i) => i.to as string);
  for (const hidden of ["/linkedin-session", "/subscription", "/payment", "/payment/success"]) assert.ok(!targets.includes(hidden)); // rute tersembunyi tidak ada di menu
});

// Tes: halaman aktif mengenali anak rute tetapi bukan awalan yang kebetulan sama.
test("halaman aktif mengenali anak rute tetapi bukan awalan yang kebetulan sama", () => {
  assert.equal(isActivePath("/profile", "/profile"), true); // rute yang sama aktif
  assert.equal(isActivePath("/payment/success", "/payment"), true); // anak rute aktif
  assert.equal(isActivePath("/profile-lama", "/profile"), false); // awalan kebetulan sama tidak aktif
});

// Tes: AppShell tanpa teks tetap palsu atau sakelar agen palsu; lonceng memakai pusat notifikasi nyata.
test("AppShell: tanpa teks tertulis tetap (Free Member, 7 platform) atau sakelar agen palsu; lonceng memakai pusat notifikasi nyata", () => {
  const src = read("../src/components/app/AppShell.tsx"); // source AppShell
  assert.doesNotMatch(src, /Free Member|7 platform|v1\.0\.0|feedback/); // dilarang: teks tertulis tetap
  assert.match(src, /InAppNotificationsBell/);
  assert.doesNotMatch(src, /AgentToggle|agentOn/); // dilarang: sakelar agen palsu
  assert.match(src, /@\/components\/ui\/sheet/);
  assert.match(src, /aria-label="Buka menu"/); // wajib: tombol menu dengan nama aksesibel
});

// Tes: rute langganan dan pembayaran tertutup kecuali VITE_ENABLE_BILLING, dan tidak ada tautan UI ke sana.
test("langganan dan pembayaran: rute tertutup kecuali VITE_ENABLE_BILLING, tidak ada tautan UI ke sana", () => {
  for (const f of ["subscription.tsx", "payment.tsx", "payment.success.tsx"]) { // tiga halaman tagihan
    assert.match(read(`../src/routes/${f}`), /if \(!isBillingEnabled\(\)\) throw redirect\(\{ to: "\/dashboard" \}\)/, f); // wajib: dialihkan ke dashboard bila tagihan mati
  }
  const sources: Record<string, string> = { // kumpulan source yang dicek tautan
    settings: read("../src/routes/settings.tsx"),
    automation: read("../src/routes/automation-settings.tsx"),
    modal: read("../src/components/AIApplyModal.tsx"),
    shell: read("../src/components/app/AppShell.tsx"),
  };
  for (const [name, src] of Object.entries(sources)) { // tiap source
    const linksToBilling = [...src.matchAll(/to="\/(subscription|payment)[^"]*"/g)]; // cari tautan ke halaman tagihan
    // Landing (index.tsx) dikecualikan: desain asli dipertahankan atas keputusan Hans (2026-11-19). Tautan
    // ke /subscription di sana tetap aman karena rutenya mengarah ke /dashboard selama billing mati.
    if (name === "settings") { // pengaturan boleh punya tautan hanya di cabang yang dijaga
      // boleh hanya di dalam cabang yang dijaga isBillingEnabled()
      assert.match(src, /isBillingEnabled/, `${name} harus menjaga tautan tagihan dengan isBillingEnabled`); // wajib: dijaga isBillingEnabled
    } else {
      assert.equal(linksToBilling.length, 0, `${name} masih menautkan ke langganan/pembayaran`); // source lain tidak boleh punya tautan
    }
  }
  assert.doesNotMatch(sources.automation, /Upgrade ke Pro/); // dilarang: ajakan upgrade di pengaturan agen
});

// Tes: paket dan kuota dibaca dari database, bukan localStorage.
test("paket dan kuota dibaca dari database, bukan localStorage", () => {
  const hook = read("../src/hooks/useSubscription.ts"); // source hook langganan
  assert.match(hook, /from\("subscriptions"\)/); // wajib: baca tabel subscriptions
  assert.match(hook, /rpc\("get_quota_status"/); // wajib: panggil RPC get_quota_status
  assert.doesNotMatch(hook, /localStorage/); // dilarang: localStorage
  const settings = read("../src/routes/settings.tsx");
  assert.match(settings, /@\/hooks\/useSubscription/);
  assert.doesNotMatch(settings, /localStorage|useSimulatedCheckout/);
  assert.equal(planFromRow(null), "free"); // tanpa baris: paket free
  assert.equal(planFromRow({ ai_model_tier: "pro" }), "pro"); // tier pro: paket pro
  assert.equal(planFromRow({ ai_model_tier: "free", plan_name: "kampus" }), "kampus"); // plan_name kampus menang
  assert.equal(planFromRow({ ai_model_tier: "weird" }), "free"); // tier asing: free
});

// Tes: fitur tanpa handler berlabel Segera hadir di Pengaturan, bukan tombol yang diam.
test("fitur tanpa handler berlabel Segera hadir di Pengaturan, bukan tombol yang diam", () => {
  const src = read("../src/routes/settings.tsx"); // source halaman pengaturan
  assert.match(src, /Segera hadir/); // wajib: label Segera hadir
  assert.doesNotMatch(src, /Install untuk Chrome|Riwayat Tagihan|Golden Window/); // dilarang: tombol palsu lama
  // Sesi LinkedIn disembunyikan (23 Nov 2026): tidak ada tautan dari Pengaturan, dan rutenya dialihkan.
  assert.doesNotMatch(src, /to="\/linkedin-session"/); // dilarang: tautan ke sesi LinkedIn
  assert.match(read("../src/routes/linkedin-session.tsx"), /throw redirect\(\{ to: "\/settings" \}\)/); // rute sesi LinkedIn dialihkan ke pengaturan
});

// Tes: navigasi terkelompok, profil mencegah menutup editor terbuka, kunci LLM terlipat, tab AI tanpa tombol simpan.
test("UX Wave 3: navigasi terkelompok ke /dashboard, profil cegah tutup editor terbuka, LLM keys terlipat, AI tab tanpa tombol simpan", () => {
  assert.deepEqual( // semua item kelompok sama dengan daftar menu
    NAV_GROUPS.flatMap((g) => g.items).sort(),
    NAV_ITEMS.map((i) => i.to).sort(),
  );
  const shell = read("../src/components/app/AppShell.tsx"); // source AppShell
  assert.doesNotMatch(shell, /<Link to="\/"\s+className=/); // dilarang: tautan logo ke beranda lama
  assert.match(shell, /<Link to="\/dashboard" className="flex items-center/); // wajib: logo menaut ke dashboard
  assert.match(shell, /<AgentNote onNavigate=\{\(\) => setMenuOpen\(false\)\} \/>/);
  assert.match(shell, /Pratinjau/);

  const profile = read("../src/routes/profile.tsx"); // source halaman profil
  assert.match(profile, /hasOpenEditor/); // wajib: penanda editor terbuka
  assert.match(profile, /step < steps\.length && \(/);
  assert.match(profile, /formData\[field\.key\] \?\? ''/);

  const llm = read("../src/components/LlmKeysCard.tsx"); // source kartu kunci LLM
  assert.match(llm, /<details open=\{keys\.length > 0\}/); // wajib: details terbuka bila sudah ada kunci

  const auto = read("../src/routes/automation-settings.tsx");
  assert.match(auto, /activeTab === 'ai' \?/); // wajib: tab AI di pengaturan agen
  assert.match(auto, /to="\/profile"/); // wajib: tautan ke profil
});

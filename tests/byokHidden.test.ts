// Tes unit + pembaca-source untuk src/lib/appConfig.ts (byokUiEnabled), helpContent, serta halaman Pengaturan; juga memindai seluruh folder src.
// Jalankan: node --test pada file tes ini. Konsep: BYOK (bring your own key, pengguna memakai kunci API sendiri) disembunyikan dari antarmuka lewat flag VITE_ENABLE_BYOK_UI dan mudah dibalik; backend dan data tidak diubah.
// Padanan Laravel: unit test feature flag (config) dan arch test yang memindai view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path"; // pembaca flag BYOK
import { byokUiEnabled } from "../src/lib/appConfig.ts";
import { HELP_EXTRA_FAQ } from "../src/components/help/helpContent.ts"; // daftar FAQ tambahan

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Fungsi walk: menelusuri folder secara rekursif dan mengembalikan semua path file.
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full]; // folder ditelusuri lagi
  });
}

// REQ-049 (keputusan Hans 3 Des 2026): kunci API sendiri (BYOK) disembunyikan dari antarmuka, mudah dibalik lewat
// VITE_ENABLE_BYOK_UI. Backend dan data tidak diubah.
// Tes: BYOK mati kecuali VITE_ENABLE_BYOK_UI bernilai true.
test("REQ-049: BYOK mati kecuali VITE_ENABLE_BYOK_UI bernilai true", () => {
  assert.equal(byokUiEnabled({}), false); // tanpa env: mati
  assert.equal(byokUiEnabled({ VITE_ENABLE_BYOK_UI: "false" }), false); // nilai 'false': mati
  assert.equal(byokUiEnabled({ VITE_ENABLE_BYOK_UI: "true" }), true); // nilai 'true': hidup
});

// Tes: Pengaturan hanya memasang kartu kunci API bila flag hidup.
test("REQ-049: Pengaturan hanya memasang kartu kunci API bila flag hidup", () => {
  const settings = read("../src/routes/settings.tsx"); // source halaman pengaturan
  assert.match(settings, /const byok = isByokUiEnabled\(\);/); // wajib: flag dibaca
  assert.match(settings, /\{byok && \(\s*<Card icon=\{KeyRound\} title="Kunci API Sendiri"[\s\S]*?<LlmKeysCard \/>\s*<\/Card>\s*\)\}/); // wajib: kartu dibungkus kondisi flag
  assert.equal(settings.split("<LlmKeysCard").length - 1, 1, "kartu kunci API hanya dipasang di satu tempat"); // kartu hanya dipasang di satu tempat
});

// Tes: Bantuan tidak menyuruh memakai API key sendiri saat fiturnya disembunyikan.
test("REQ-049: Bantuan tidak menyuruh memakai API key sendiri saat fiturnya disembunyikan", () => {
  // Di Node tidak ada import.meta.env, jadi flag mati: sama dengan build produksi tanpa VITE_ENABLE_BYOK_UI.
  for (const faq of HELP_EXTRA_FAQ) assert.doesNotMatch(faq.answer, /api key|kunci api/i, faq.question); // tiap FAQ tambahan bebas dari kata kunci API
});

// Tes: tidak ada halaman lain yang menyebut kunci API sendiri di teks antarmuka.
test("REQ-049: tidak ada halaman lain yang menyebut kunci API sendiri di teks antarmuka", () => {
  const root = new URL("../src", import.meta.url).pathname; // folder src sebagai path
  const allowed = ["/components/LlmKeysCard.tsx", "/routes/settings.tsx", "/lib/llmKeys.ts", "/mocks/llmKeysMock.ts", "/services/automationApi.ts", "/components/help/helpContent.ts"]; // berkas yang boleh menyebutnya
  const offenders: string[] = [];
  for (const file of walk(root)) { // pelanggar
    if (!/\.(tsx?|ts)$/.test(file) || allowed.some((a) => file.endsWith(a))) continue; // lewati berkas bukan kode dan berkas yang boleh
    // Komentar kode boleh menyebutnya; yang diperiksa hanya teks di luar komentar.
    const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, ""); // buang komentar agar hanya teks yang tampil diperiksa
    if (/kunci api|api key|bawa kunci|kunci sendiri/i.test(code)) offenders.push(file.replace(root, "src")); // cari frasa terlarang
  }
  assert.deepEqual(offenders, []); // tidak boleh ada pelanggar
});

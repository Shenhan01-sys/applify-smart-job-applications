import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { byokUiEnabled } from "../src/lib/appConfig.ts";
import { HELP_EXTRA_FAQ } from "../src/components/help/helpContent.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// REQ-049 (keputusan Hans 3 Des 2026): kunci API sendiri (BYOK) disembunyikan dari antarmuka, mudah dibalik lewat
// VITE_ENABLE_BYOK_UI. Backend dan data tidak diubah.
test("REQ-049: BYOK mati kecuali VITE_ENABLE_BYOK_UI bernilai true", () => {
  assert.equal(byokUiEnabled({}), false);
  assert.equal(byokUiEnabled({ VITE_ENABLE_BYOK_UI: "false" }), false);
  assert.equal(byokUiEnabled({ VITE_ENABLE_BYOK_UI: "true" }), true);
});

test("REQ-049: Pengaturan hanya memasang kartu kunci API bila flag hidup", () => {
  const settings = read("../src/routes/settings.tsx");
  assert.match(settings, /const byok = isByokUiEnabled\(\);/);
  assert.match(settings, /\{byok && \(\s*<Card icon=\{KeyRound\} title="Kunci API Sendiri"[\s\S]*?<LlmKeysCard \/>\s*<\/Card>\s*\)\}/);
  assert.equal(settings.split("<LlmKeysCard").length - 1, 1, "kartu kunci API hanya dipasang di satu tempat");
});

test("REQ-049: Bantuan tidak menyuruh memakai API key sendiri saat fiturnya disembunyikan", () => {
  // Di Node tidak ada import.meta.env, jadi flag mati: sama dengan build produksi tanpa VITE_ENABLE_BYOK_UI.
  for (const faq of HELP_EXTRA_FAQ) assert.doesNotMatch(faq.answer, /api key|kunci api/i, faq.question);
});

test("REQ-049: tidak ada halaman lain yang menyebut kunci API sendiri di teks antarmuka", () => {
  const root = new URL("../src", import.meta.url).pathname;
  const allowed = ["/components/LlmKeysCard.tsx", "/routes/settings.tsx", "/lib/llmKeys.ts", "/mocks/llmKeysMock.ts", "/services/automationApi.ts", "/components/help/helpContent.ts"];
  const offenders: string[] = [];
  for (const file of walk(root)) {
    if (!/\.(tsx?|ts)$/.test(file) || allowed.some((a) => file.endsWith(a))) continue;
    // Komentar kode boleh menyebutnya; yang diperiksa hanya teks di luar komentar.
    const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    if (/kunci api|api key|bawa kunci|kunci sendiri/i.test(code)) offenders.push(file.replace(root, "src"));
  }
  assert.deepEqual(offenders, []);
});

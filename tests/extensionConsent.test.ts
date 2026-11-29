import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as consentLib from "../src/lib/extensionConsent.ts";
import { consentRequiredFrom, describeConsentError } from "../src/lib/extensionConsent.ts";
import { ApiError } from "../src/lib/apiErrors.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("kartu dan blok izin ekstensi sudah dihapus: tidak ada komponen, status izin, atau teks tombol Izinkan yang tersisa", () => {
  assert.equal(existsSync(new URL("../src/components/ExtensionConsent.tsx", import.meta.url)), false);
  for (const name of ["extensionConsentState", "consentRequestBody", "EXTENSION_CONSENT_BUTTON", "EXTENSION_CONSENT_ALWAYS_LABEL", "EXTENSION_HANDOFF_BUTTON"]) {
    assert.equal(name in consentLib, false, name);
  }
  const notExt = describeConsentError(new ApiError(409, JSON.stringify({ code: "not_extension_channel" })));
  assert.equal(notExt.alreadyActive, false);
  assert.match(notExt.message, /belum didukung Ekstensi Browser/i);
});

test("jawaban approve: hanya extension_consent_required true yang dihitung", () => {
  assert.equal(consentRequiredFrom({ success: true, apply_channel: "extension", extension_consent_required: true }), true);
  assert.equal(consentRequiredFrom({ success: true, extension_consent_required: false }), false);
  assert.equal(consentRequiredFrom({ success: true, extension_consent_required: "true" }), false);
  assert.equal(consentRequiredFrom({ success: true }), false);
  assert.equal(consentRequiredFrom(null), false);
  assert.equal(consentRequiredFrom(undefined), false);
});

test("galat izin: 409 berarti sudah aktif (bukan galat), 410 kedaluwarsa, 404 dan 5xx pesan biasa tanpa teks server", () => {
  const conflict = describeConsentError(new ApiError(409, JSON.stringify({ error: "already active" })));
  assert.equal(conflict.alreadyActive, true);
  assert.match(conflict.message, /sudah berjalan/);
  const gone = describeConsentError(new ApiError(410, "{}"));
  assert.equal(gone.alreadyActive, false);
  assert.match(gone.message, /kedaluwarsa/);
  const missing = describeConsentError(new ApiError(404, JSON.stringify({ error: "not_found" })));
  assert.match(missing.message, /Izin belum bisa diberikan/);
  const server = describeConsentError(new ApiError(500, JSON.stringify({ error: "boom SECRET", code: "internal_error" })));
  assert.doesNotMatch(server.message, /boom|SECRET/);
  assert.match(server.message, /Izin belum bisa diberikan/);
  assert.match(describeConsentError(new TypeError("Failed to fetch")).message, /tidak dapat dihubungi/);
});

test("wiring: modal membaca jawaban approve, halaman Persetujuan tidak lagi memuat blok izin, API memanggil endpoint izin tanpa always", () => {
  const modal = read("../src/components/ApprovalReviewModal.tsx");
  assert.match(modal, /consentRequiredFrom\(result\)/);
  assert.match(modal, /onApproved\(\{ consentRequired, notQueued: notQueuedRouteFrom\(result\) \}\)/);

  const page = read("../src/routes/approvals.tsx");
  assert.doesNotMatch(page, /ExtensionConsent/);
  assert.doesNotMatch(page, /extensionConsentState/);
  assert.doesNotMatch(page, /consentShown/);
  assert.match(page, /if \(result\?\.consentRequired && approvedId\)/);
  // persetujuan yang belum terkirim tetap di tab Menunggu, jadi tidak ada pindah tab sesudah approve
  assert.doesNotMatch(page, /handleTabChange\('history'\)/);

  const api = read("../src/services/automationApi.ts");
  assert.match(api, /\/api\/approvals\/\$\{encodeURIComponent\(id\)\}\/extension-consent/);
  assert.match(api, /async grantExtensionConsent\(id: string\)/);
  assert.doesNotMatch(api, /consentRequestBody|extension_auto_use\?:/);

  const settings = read("../src/routes/settings.tsx");
  assert.match(settings, /id="ekstensi"/);

  const service = read("../src/services/emailApplyService.ts");
  assert.match(service, /agentKnown = res\.complete/);
});

test("teks untuk pengguna tidak memuat istilah pengembang", () => {
  const lib = read("../src/lib/extensionConsent.ts");
  const visible = [...lib.matchAll(/export const EXTENSION_CONSENT_[A-Z_]+ =\s*"([^"]+)"/g)].map((m) => m[1]).join("\n");
  assert.ok(visible.length > 100);
  assert.doesNotMatch(visible, /administrator|env|migration|kapso|token|queue|extension_apply|API/i);
});

// Tes unit + pembaca-source untuk src/lib/extensionConsent.ts, apiErrors.ts, dan wiring ApprovalReviewModal, rute approvals dan settings, automationApi, emailApplyService.
// Jalankan: node --test pada file tes ini. Tujuan: blok izin ekstensi lama sudah dihapus dan sisa logikanya (membaca jawaban approve, memetakan galat izin) berperilaku benar.
// Padanan Laravel: unit test helper respons API dan pesan galat, plus arch test bahwa kelas lama sudah hilang.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import * as consentLib from "../src/lib/extensionConsent.ts"; // seluruh modul sebagai objek, untuk mengecek ekspor yang dihapus
import { consentRequiredFrom, describeConsentError } from "../src/lib/extensionConsent.ts"; // pembaca jawaban approve dan pembuat pesan galat izin
import { ApiError } from "../src/lib/apiErrors.ts"; // kelas galat API dengan status HTTP dan isi

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Tes: komponen, status izin, dan teks tombol Izinkan lama sudah dihapus.
test("kartu dan blok izin ekstensi sudah dihapus: tidak ada komponen, status izin, atau teks tombol Izinkan yang tersisa", () => {
  assert.equal(existsSync(new URL("../src/components/ExtensionConsent.tsx", import.meta.url)), false); // berkas komponen lama tidak ada
  for (const name of ["extensionConsentState", "consentRequestBody", "EXTENSION_CONSENT_BUTTON", "EXTENSION_CONSENT_ALWAYS_LABEL", "EXTENSION_HANDOFF_BUTTON"]) { // daftar nama ekspor yang tidak boleh ada lagi
    assert.equal(name in consentLib, false, name); // tiap nama tidak ada di modul
  }
  const notExt = describeConsentError(new ApiError(409, JSON.stringify({ code: "not_extension_channel" }))); // galat 'bukan kanal ekstensi' (409)
  assert.equal(notExt.alreadyActive, false); // belum dianggap sudah aktif
  assert.match(notExt.message, /belum didukung Ekstensi Browser/i); // pesan menyebut belum didukung Ekstensi Browser
});

// Tes: dari jawaban approve hanya extension_consent_required bernilai true (boolean) yang dihitung.
test("jawaban approve: hanya extension_consent_required true yang dihitung", () => {
  assert.equal(consentRequiredFrom({ success: true, apply_channel: "extension", extension_consent_required: true }), true); // true: dihitung
  assert.equal(consentRequiredFrom({ success: true, extension_consent_required: false }), false); // false: tidak
  assert.equal(consentRequiredFrom({ success: true, extension_consent_required: "true" }), false); // teks 'true' bukan boolean: tidak
  assert.equal(consentRequiredFrom({ success: true }), false);
  assert.equal(consentRequiredFrom(null), false); // null dan undefined: tidak
  assert.equal(consentRequiredFrom(undefined), false);
});

// Tes: galat izin; 409 berarti sudah aktif (bukan galat), 410 kedaluwarsa, 404 dan 5xx memakai pesan biasa tanpa teks server.
test("galat izin: 409 berarti sudah aktif (bukan galat), 410 kedaluwarsa, 404 dan 5xx pesan biasa tanpa teks server", () => {
  const conflict = describeConsentError(new ApiError(409, JSON.stringify({ error: "already active" }))); // 409: sudah aktif
  assert.equal(conflict.alreadyActive, true); // ditandai alreadyActive
  assert.match(conflict.message, /sudah berjalan/);
  const gone = describeConsentError(new ApiError(410, "{}")); // 410: kedaluwarsa
  assert.equal(gone.alreadyActive, false);
  assert.match(gone.message, /kedaluwarsa/);
  const missing = describeConsentError(new ApiError(404, JSON.stringify({ error: "not_found" }))); // 404: pesan izin belum bisa diberikan
  assert.match(missing.message, /Izin belum bisa diberikan/);
  const server = describeConsentError(new ApiError(500, JSON.stringify({ error: "boom SECRET", code: "internal_error" }))); // 500 dengan teks internal rahasia
  assert.doesNotMatch(server.message, /boom|SECRET/); // teks server tidak boleh bocor ke pesan
  assert.match(server.message, /Izin belum bisa diberikan/);
  assert.match(describeConsentError(new TypeError("Failed to fetch")).message, /tidak dapat dihubungi/); // galat jaringan: pesan tidak dapat dihubungi
});

// Tes pembaca-source: modal membaca jawaban approve, halaman Persetujuan tidak memuat blok izin lagi, API memanggil endpoint izin tanpa opsi always.
test("wiring: modal membaca jawaban approve, halaman Persetujuan tidak lagi memuat blok izin, API memanggil endpoint izin tanpa always", () => {
  const modal = read("../src/components/ApprovalReviewModal.tsx"); // source modal tinjau persetujuan
  assert.match(modal, /consentRequiredFrom\(result\)/); // wajib: modal membaca perlunya izin dari jawaban
  assert.match(modal, /onApproved\(\{ consentRequired, notQueued: notQueuedRouteFrom\(result\) \}\)/);

  const page = read("../src/routes/approvals.tsx"); // source halaman persetujuan
  assert.doesNotMatch(page, /ExtensionConsent/); // dilarang: komponen izin lama
  assert.doesNotMatch(page, /extensionConsentState/);
  assert.doesNotMatch(page, /consentShown/);
  assert.match(page, /if \(result\?\.consentRequired && approvedId\)/); // wajib: cabang bila izin diperlukan dan ada id persetujuan
  // persetujuan yang belum terkirim tetap di tab Menunggu, jadi tidak ada pindah tab sesudah approve
  assert.doesNotMatch(page, /handleTabChange\('history'\)/); // dilarang: pindah tab riwayat sesudah approve

  const api = read("../src/services/automationApi.ts"); // source klien API
  assert.match(api, /\/api\/approvals\/\$\{encodeURIComponent\(id\)\}\/extension-consent/); // wajib: endpoint extension-consent
  assert.match(api, /async grantExtensionConsent\(id: string\)/);
  assert.doesNotMatch(api, /consentRequestBody|extension_auto_use\?:/); // dilarang: opsi lama

  const settings = read("../src/routes/settings.tsx"); // source halaman pengaturan
  assert.match(settings, /id="ekstensi"/); // wajib: anchor ekstensi tetap ada

  const service = read("../src/services/emailApplyService.ts"); // source layanan email apply
  assert.match(service, /agentKnown = res\.complete/);
});

// Tes: teks untuk pengguna tidak memuat istilah pengembang.
test("teks untuk pengguna tidak memuat istilah pengembang", () => {
  const lib = read("../src/lib/extensionConsent.ts"); // source modul izin
  const visible = [...lib.matchAll(/export const EXTENSION_CONSENT_[A-Z_]+ =\s*"([^"]+)"/g)].map((m) => m[1]).join("\n"); // kumpulkan semua teks konstanta EXTENSION_CONSENT_ yang tampil
  assert.ok(visible.length > 100);
  assert.doesNotMatch(visible, /administrator|env|migration|kapso|token|queue|extension_apply|API/i); // dilarang: istilah teknis seperti env, migration, token, queue
});

// Menguji src/lib/gmailCallback.ts (membaca parameter ?gmail=... setelah OAuth Gmail dan menyusun spanduk kabar) serta teks route backend oauth.ts dan settings.tsx.
// Jenis: unit + pembaca teks lintas repo. Jalankan: node --test "tests/*.test.ts". Padanan Laravel: PHPUnit untuk callback OAuth Socialite + assertRedirect.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // teks kabar tiap kasus
  GMAIL_CONNECTED_TEXT,
  GMAIL_DENIED_TEXT,
  GMAIL_SCOPE_DENIED_TEXT,
  GMAIL_FAILED_TEXT,
  GMAIL_SESSION_TEXT,
  GMAIL_NO_REFRESH_TEXT,
  GMAIL_UNAVAILABLE_TEXT,
  GMAIL_UNKNOWN_ERROR_TEXT,
  gmailBanner,  // penyaring parameter, pembuat spanduk, pembaca callback
  parseGmailCallback,
  validateGmailSearch,
} from "../src/lib/gmailCallback.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Hanya connected atau error yang dikenal; alasan hanya untuk error dan berbentuk kode.
test("validateGmailSearch: hanya connected atau error yang dikenal; alasan hanya untuk error dan berbentuk kode", () => {
  assert.deepEqual(validateGmailSearch({ gmail: "connected" }), { gmail: "connected" });  // connected diterima
  assert.deepEqual(validateGmailSearch({ gmail: "connected", reason: "access_denied" }), { gmail: "connected" });  // alasan diabaikan saat connected
  assert.deepEqual(validateGmailSearch({ gmail: "error", reason: "access_denied" }), { gmail: "error", reason: "access_denied" });  // error dengan alasan
  assert.deepEqual(validateGmailSearch({ gmail: "error" }), { gmail: "error" });  // error tanpa alasan
  assert.deepEqual(validateGmailSearch({ gmail: "lain", reason: "x" }), {});  // nilai lain dibuang
  assert.deepEqual(validateGmailSearch({}), {});  // kosong -> kosong
  // alasan bukan kode (spasi, tanda tag, terlalu panjang): dibuang, tidak pernah sampai ke layar
  assert.deepEqual(validateGmailSearch({ gmail: "error", reason: "<script>alert(1)</script>" }), { gmail: "error" });  // alasan berbentuk tag dibuang
  assert.deepEqual(validateGmailSearch({ gmail: "error", reason: "x".repeat(65) }), { gmail: "error" });  // alasan terlalu panjang dibuang
  assert.deepEqual(validateGmailSearch({ gmail: "error", reason: 42 }), { gmail: "error" });  // alasan bukan teks dibuang
});

// Pembaca callback dan spanduk: berhasil, ditolak, gagal teknis, dan alasan tak dikenal.
test("parseGmailCallback dan gmailBanner: berhasil, ditolak, gagal teknis, dan alasan tak dikenal", () => {
  assert.equal(parseGmailCallback({}), null);  // kosong -> null
  assert.equal(parseGmailCallback(undefined), null);
  assert.deepEqual(parseGmailCallback({ gmail: "connected" }), { kind: "connected" });  // connected
  assert.deepEqual(parseGmailCallback({ gmail: "error", reason: "storage" }), { kind: "error", reason: "storage" });  // error dengan alasan storage
  assert.deepEqual(parseGmailCallback({ gmail: "error" }), { kind: "error", reason: null });  // error tanpa alasan

  assert.deepEqual(gmailBanner({ kind: "connected" }), { tone: "success", text: GMAIL_CONNECTED_TEXT });  // spanduk sukses
  assert.deepEqual(gmailBanner({ kind: "error", reason: "access_denied" }), { tone: "error", text: GMAIL_DENIED_TEXT });  // ditolak
  assert.deepEqual(gmailBanner({ kind: "error", reason: "scope_denied" }), { tone: "error", text: GMAIL_SCOPE_DENIED_TEXT });  // izin kurang
  for (const reason of ["token_exchange", "storage"]) {  // galat teknis
    assert.deepEqual(gmailBanner({ kind: "error", reason }), { tone: "error", text: GMAIL_FAILED_TEXT }, reason);  // teks gagal umum
  }
  for (const reason of ["invalid_state", "session_mismatch", "missing_params"]) {  // galat sesi
    assert.deepEqual(gmailBanner({ kind: "error", reason }), { tone: "error", text: GMAIL_SESSION_TEXT }, reason);  // teks sesi
  }
  assert.deepEqual(gmailBanner({ kind: "error", reason: "no_refresh_token" }), { tone: "error", text: GMAIL_NO_REFRESH_TEXT });  // tanpa refresh token
  assert.deepEqual(gmailBanner({ kind: "error", reason: "not_configured" }), { tone: "error", text: GMAIL_UNAVAILABLE_TEXT });  // belum dikonfigurasi
  assert.deepEqual(gmailBanner({ kind: "error", reason: "kode_baru_dari_google" }), { tone: "error", text: GMAIL_UNKNOWN_ERROR_TEXT });  // kode baru dari Google: teks umum
  assert.deepEqual(gmailBanner({ kind: "error", reason: null }), { tone: "error", text: GMAIL_UNKNOWN_ERROR_TEXT });  // tanpa alasan: teks umum
  for (const text of [GMAIL_CONNECTED_TEXT, GMAIL_DENIED_TEXT, GMAIL_SCOPE_DENIED_TEXT, GMAIL_FAILED_TEXT, GMAIL_SESSION_TEXT, GMAIL_NO_REFRESH_TEXT, GMAIL_UNAVAILABLE_TEXT, GMAIL_UNKNOWN_ERROR_TEXT]) {
    assert.doesNotMatch(text, /oauth|token|GOOGLE|server|administrator|reason/i);  // tidak ada istilah teknis di teks
  }
});

// Kontrak backend: callback mengarah ke /settings dan tiap kode alasan punya pesan sendiri.
test("kontrak backend: callback mengarahkan ke /settings dengan gmail=connected atau gmail=error&reason, dan semua kode alasannya dikenal", () => {
  const oauth = read("../../backend/api/routes/oauth.ts");  // baca route backend
  assert.match(oauth, /\/settings\?gmail=connected/);  // jalur sukses
  assert.match(oauth, /\/settings\?gmail=error&reason=/);  // jalur galat
  // Setiap kode alasan tetap yang ditulis backend punya pesan sendiri di sini (bukan pesan umum).
  const own = new Set(["token_exchange", "storage", "invalid_state", "session_mismatch", "missing_params", "no_refresh_token", "not_configured", "scope_denied"]);  // daftar kode yang punya pesan
  // Bentuk sekarang: fail('kode'); bentuk lama: ...&reason=kode di alamat tujuan.
  const fromBackend = [...oauth.matchAll(/(?:fail\('|reason=)([a-z_]+)/g)].map((m) => m[1]);  // ambil semua kode alasan dari backend
  assert.ok(fromBackend.length > 0, "backend tidak menulis kode alasan");  // backend memang menulis kode
  for (const reason of new Set(fromBackend)) {  // tiap kode
    assert.ok(own.has(reason), `kode alasan baru dari backend belum punya pesan: ${reason}`);  // kode harus punya pesan sendiri
    assert.notDeepEqual(gmailBanner({ kind: "error", reason }), gmailBanner({ kind: "error", reason: "tidak_dikenal" }), reason);  // pesannya berbeda dari pesan umum
  }
});

// Halaman Pengaturan membaca parameter, menampilkan kabar, lalu membersihkan alamat.
test("wiring: halaman Pengaturan membaca parameter, menampilkan kabar, lalu membersihkan alamat", () => {
  const page = read("../src/routes/settings.tsx");  // baca source halaman
  // REQ-051: validateSearch menggabungkan Gmail dan ?dari (lib/returnTo.ts); bagian Gmail tetap validateGmailSearch.
  assert.match(page, /validateSearch: \(search: Record<string, unknown>\) => \(\{ \.\.\.validateGmailSearch\(search\)/);  // validasi parameter alamat
  assert.match(page, /parseGmailCallback\(search\)/);  // parse callback
  assert.match(page, /navigate\(\{ to: "\/settings", search: \{\}/);  // alamat dibersihkan
  assert.match(page, /data-testid="gmail-banner"/);  // penanda spanduk
  // Mode demo mengarahkan ke bentuk alamat yang sama.
  assert.match(read("../src/services/automationApi.ts"), /\/settings\?gmail=connected/);  // mode demo memakai alamat yang sama
});

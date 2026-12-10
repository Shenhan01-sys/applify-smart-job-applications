// Tes unit untuk src/lib/emailApply.ts (extractRecruiterEmails, validateRecruiterEmail).
// Jalankan: node --test tests/emailApplyParity.test.ts. Tujuan: aturan frontend sama dengan backend (apply-channel) dan worker (pola APPLY_EMAIL_RE).
// Padanan Laravel: unit test validator email kustom (Rule) yang dipakai bersama oleh beberapa layanan.
import test from "node:test";
import assert from "node:assert/strict"; // node:test (default export); assert/strict untuk pembanding
import { extractRecruiterEmails, validateRecruiterEmail } from "../src/lib/emailApply.ts"; // dua fungsi yang diuji: mengambil email rekruter dari teks, dan memvalidasi satu alamat email

/**
 * 47.3 P1-07 & 48.5 J5-09 (audit 26 Nov 2026):
 *   - extractRecruiterEmails menyaring alamat sistem/contoh (noreply, support, privacy, example.com, sentry.io)
 *     sama persis dengan backend/services/apply-channel.ts.
 *   - validateRecruiterEmail sejalan dengan vektor backend/worker APPLY_EMAIL_RE.
 */

// Tes unit: alamat sistem/contoh (noreply, support, privacy, security, example.com, sentry.io) dibuang, email rekruter asli diambil.
test("P1-07 & J5-09: extractRecruiterEmails menolak alamat noreply/support/privacy/example.com/sentry.io", () => {
  const desc = [ // deskripsi lowongan palsu berisi campuran email sistem dan email rekruter
    "Jangan balas ke noreply@perusahaan.id atau no-reply@perusahaan.id.",
    "Kendala teknis hubungi support@perusahaan.id, privacy@perusahaan.id, security@perusahaan.id.",
    "Contoh email: pelamar@example.com, log@sentry.io, icon@2x.png.",
    "Kirim CV ke hr.rekrutmen@perusahaan.id atau talent@startup.co.id.",
  ].join("\n"); // disatukan dengan baris baru seperti deskripsi asli

  assert.deepEqual(extractRecruiterEmails(desc), ["hr.rekrutmen@perusahaan.id", "talent@startup.co.id"]); // hasil harus hanya dua email rekruter asli, berurutan
});

// Tes unit: validasi menolak injeksi header (CRLF), penerima ganda, IP literal, host tanpa titik, titik di awal/ganda, dan TLD satu huruf.
test("J5-09: validateRecruiterEmail menolak injeksi header, penerima ganda, IP literal, dan non-ASCII", () => {
  for (const bad of [ // daftar alamat buruk, semuanya harus ditolak
    "", // kosong
    "hr@acme.co.id, other@acme.co.id", // dua penerima dalam satu kolom
    "hr@acme.co.id\r\nBcc: evil@attacker.test", // CRLF + Bcc (injeksi header email)
    "hr@acme.co.id\u2028Bcc: evil@attacker.test", // pemisah baris Unicode + Bcc
    "hr@127.0.0.1", // IP literal
    "hr@localhost", // host tanpa titik
    ".lead@acme.id", // titik di awal nama lokal
    "double..dot@acme.id", // titik ganda
    "nama@domain.c", // TLD satu huruf
  ]) {
    assert.equal(validateRecruiterEmail(bad).ok, false, `Harusnya ditolak: ${JSON.stringify(bad)}`); // tiap alamat buruk: ok harus false (pesan kedua muncul bila gagal)
  }
  assert.deepEqual(validateRecruiterEmail("  hr@acme.co.id  "), { ok: true, email: "hr@acme.co.id" }); // alamat sah dengan spasi di tepi dipangkas lalu diterima
});

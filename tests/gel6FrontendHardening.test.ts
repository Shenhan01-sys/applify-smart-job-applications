// Tes unit + pembaca-source: src/lib/resetPasswordGuard.ts, src/lib/waitinglistGuard.ts, helpContent.ts, serta rute reset-password, waitinglist, profile, skill-radar dan dua komponen.
// Jalankan: node --test pada file tes ini. Tujuan: pengerasan sisi frontend (anti reset password palsu, honeypot anti-bot, penjaga perubahan belum disimpan, aksesibilitas, fokus dialog).
// Padanan Laravel: gabungan unit test helper dan feature test tampilan (assertSee) yang diganti regex pada source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasRecoveryUrlParams } from "../src/lib/resetPasswordGuard.ts"; // fungsi yang diuji: mendeteksi parameter pemulihan password di URL
import { HELP_EXTRA_FAQ, HELP_EXTRA_GLOSSARY } from "../src/components/help/helpContent.ts"; // konten bantuan tambahan (glosarium dan FAQ) yang diperiksa isinya

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes ini

// Tes: halaman reset password hanya boleh dipakai bila URL membawa tanda pemulihan yang sah.
test("47.6 FE-13: /reset-password mewajibkan event PASSWORD_RECOVERY atau parameter recovery di URL", () => {
  assert.equal(hasRecoveryUrlParams({ hash: "#access_token=abc&type=recovery", search: "" }), true); // hash berisi access_token dan type=recovery: sah
  assert.equal(hasRecoveryUrlParams({ hash: "", search: "?code=xyz" }), true); // query berisi code: sah (alur PKCE)
  assert.equal(hasRecoveryUrlParams({ hash: "", search: "?token_hash=abc&type=recovery" }), true);
  assert.equal(hasRecoveryUrlParams({ hash: "", search: "" }), false); // tanpa parameter apa pun: ditolak
  assert.equal(hasRecoveryUrlParams({ hash: "#access_token=abc&type=signup", search: "" }), false); // hash bertipe signup bukan pemulihan: ditolak

  const src = read("../src/routes/reset-password.tsx"); // baca source halaman reset-password
  assert.match(src, /hasRecoveryUrlParams/); // wajib: halaman memakai penjaga itu
  assert.match(src, /if \(!recoveryConfirmed\)/); // wajib: form tertutup bila pemulihan belum terkonfirmasi
});

// Tes pembaca-source: formulir daftar tunggu memakai honeypot (kolom jebakan bot) yang tidak diisi otomatis oleh autofill, jeda kirim lokal, dan batas 120 karakter.
test("47.6 FE-10: /waitinglist memiliki honeypot anti-bot aman autofill memakai shouldBlockHoneypot, jeda kirim lokal, dan batas panjang", () => {
  const src = read("../src/routes/waitinglist.tsx");
  assert.doesNotMatch(src, /name="website"/); // dilarang: nama kolom 'website' (autofill akan mengisinya dan memblokir manusia)
  assert.doesNotMatch(src, />Situs web</); // dilarang: label 'Situs web' yang terlihat
  assert.match(src, /WAITLIST_HONEYPOT_NAME/); // wajib: konstanta nama honeypot
  assert.match(src, /shouldBlockHoneypot\(honeypot\)/); // wajib: pemblokiran lewat shouldBlockHoneypot
  assert.match(src, /autoComplete="new-password"/); // wajib: autoComplete new-password agar tidak diisi otomatis
  assert.match(src, /data-lpignore="true"/); // wajib: atribut data-lpignore untuk pengelola password
  assert.match(src, /applify:waitinglist-last-submit/); // wajib: kunci localStorage penanda jeda kirim terakhir
  assert.match(src, /\.slice\(0, 120\)/); // wajib: input dipotong 120 karakter
});

// Tes unit: nama honeypot tetap, dan hanya isi non-kosong yang memblokir.
test("waitinglistGuard: WAITLIST_HONEYPOT_NAME aman dari autofill dan shouldBlockHoneypot hanya memblokir isi non-kosong", async () => {
  const { WAITLIST_HONEYPOT_NAME, shouldBlockHoneypot } = await import("../src/lib/waitinglistGuard.ts"); // import dinamis modul yang diuji
  assert.equal(WAITLIST_HONEYPOT_NAME, "applify_hp_confirm"); // nama honeypot harus persis seperti ini
  assert.equal(shouldBlockHoneypot(""), false); // string kosong: tidak diblokir
  assert.equal(shouldBlockHoneypot("   "), false); // spasi saja: tidak diblokir
  assert.equal(shouldBlockHoneypot("https://spam.example"), true); // ada isi (bot mengisi URL): diblokir
});

// Tes pembaca-source: halaman profil memasang peringatan sebelum tab ditutup bila ada perubahan belum tersimpan.
test("48.6 UX-P7-09: /profile memasang penjaga perubahan belum tersimpan (beforeunload + indikator)", () => {
  const src = read("../src/routes/profile.tsx");
  assert.match(src, /hasUnsavedChanges/); // wajib: penanda hasUnsavedChanges
  assert.match(src, /beforeunload/); // wajib: listener beforeunload
  assert.match(src, /Ada perubahan belum disimpan/); // wajib: teks indikator untuk pengguna
});

// Tes campuran: target sentuh minimal (min-h-11), info jumlah skill, glosarium Agen/Draf, FAQ tambahan, dan larangan em dash dan tanda seru di teks bantuan.
test("48.6 UX-P7-12, 13, 14: target sentuh min-h-11, info jumlah skill radar, serta glosarium Agen/Draf & FAQ lanjutan", () => {
  assert.match(read("../src/components/EmailApplyPanel.tsx"), /min-h-11/); // panel email: tombol cukup besar untuk jari
  assert.match(read("../src/components/profile/ProfileEditors.tsx"), /min-h-11/); // editor profil: tombol cukup besar
  assert.match(read("../src/routes/skill-radar.tsx"), /dari \{d\.matchedSkills\.length\} skill/); // skill-radar menampilkan 'dari N skill'
  assert.ok(HELP_EXTRA_GLOSSARY.some((g) => g.term === "Agen")); // glosarium memuat istilah Agen
  assert.ok(HELP_EXTRA_GLOSSARY.some((g) => g.term.includes("Draf"))); // glosarium memuat istilah Draf
  assert.ok(HELP_EXTRA_FAQ.length >= 4); // minimal 4 FAQ tambahan
  for (const item of [...HELP_EXTRA_GLOSSARY.map((g) => g.meaning), ...HELP_EXTRA_FAQ.flatMap((f) => [f.question, f.answer])]) { // kumpulkan semua teks glosarium dan FAQ, lalu periksa satu per satu
    assert.ok(!item.includes("\u2014") && !item.includes("!"), item); // aturan gaya: tidak ada em dash (kode —) dan tanda seru; pesan kedua menampilkan teks yang melanggar
  }
});

// Tes pembaca-source: popup daftar tunggu memindahkan fokus ke dialog saat buka dan mengembalikannya saat tutup (aksesibilitas keyboard).
test("47.6 FE-19: WaitinglistPopup memindahkan fokus ke dialog saat terbuka dan mengembalikannya saat tutup", () => {
  const popup = read("../src/components/WaitinglistPopup.tsx");
  assert.match(popup, /previousFocusRef\.current/); // wajib: fokus sebelumnya disimpan
  assert.match(popup, /dialogRef\.current\?\.focus\(\)/); // wajib: dialog menerima fokus
  assert.match(popup, /tabIndex=\{-1\}/); // wajib: dialog bisa difokuskan (tabIndex -1)
});

// Tes unit + pembaca-source untuk src/lib/authRedirect.ts (safeRedirectPath, loginSearchWithRedirect) dan rute dashboard, profile, jobs, applications, approvals, login, auth.callback, settings.
// Jalankan: node --test pada file tes ini. Konsep: setelah login pengguna dikembalikan ke halaman semula; tujuan itu harus rute internal yang aman agar tidak jadi open redirect (pengalihan ke situs penipu).
// Padanan Laravel: unit test helper redirect()->intended() yang memvalidasi URL tujuan, plus arch test rute.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source rute sebagai teks
import { loginSearchWithRedirect, safeRedirectPath } from "../src/lib/authRedirect.ts"; // dua fungsi yang diuji

const readRoute = (name: string) => readFileSync(new URL(`../src/routes/${name}`, import.meta.url), "utf8"); // helper: baca file di folder routes

// Tes: hanya rute internal yang aman diterima; alamat luar, protocol-relative, skrip, dan halaman auth ditolak.
test("47.6 FE-18: safeRedirectPath hanya menerima rute internal yang aman", () => {
  assert.equal(safeRedirectPath("/approvals"), "/approvals"); // rute internal diterima apa adanya
  assert.equal(safeRedirectPath("  /jobs?cari=backend#top "), "/jobs?cari=backend#top"); // spasi di tepi dipangkas; query dan hash dipertahankan
  assert.equal(safeRedirectPath("https://evil.com/phish"), undefined); // domain luar ditolak
  assert.equal(safeRedirectPath("//evil.com/phish"), undefined); // '//host' dianggap domain luar oleh peramban: ditolak
  assert.equal(safeRedirectPath("/\\evil.com"), undefined);
  assert.equal(safeRedirectPath("javascript:alert(1)"), undefined); // skema javascript ditolak
  assert.equal(safeRedirectPath("/login?mode=daftar"), undefined); // halaman login sendiri ditolak (hindari putaran)
  assert.equal(safeRedirectPath("/auth/callback"), undefined);
  assert.equal(safeRedirectPath("/dashboard\nLocation: https://evil.com"), undefined); // baris baru disisipi header palsu: ditolak
  assert.equal(safeRedirectPath(null), undefined); // null ditolak
});

// Tes: path yang menjadi //host setelah peramban membuang dot-segment (/./ dan /../) juga ditolak.
test("47.6 FE-18: safeRedirectPath menolak path yang menjadi //host setelah dot-segment dibuang peramban", () => {
  for (const evil of [ // kumpulan pola jahat
    "/./\\evil.com",
    "/a/..//evil.com",
    "/.//evil.com",
    "/%2e/\\evil.com",
    "/%2F/evil.com",
    "/./login",
    "/a/../auth/callback",
    "/%6Cogin",
    "/bagus\\evil.com",
  ]) {
    assert.equal(safeRedirectPath(evil), undefined, `harus ditolak: ${evil}`); // semua harus ditolak
  }
  // Setiap hasil yang diterima tetap satu origin dan tidak diawali //.
  for (const ok of ["/jobs/abc?x=1#y", "/applications?status=submitted", "/profile?welcome=1", "/jobs?q=a//b", "/a/../jobs"]) { // pola sah yang tetap diterima
    const accepted = safeRedirectPath(ok); // hasil diterima apa adanya
    assert.equal(accepted, ok, `harus diterima: ${ok}`);
    const u = new URL(accepted as string, "https://applify.local"); // buat URL penuh untuk mengecek origin
    assert.equal(u.origin, "https://applify.local"); // origin tetap sama dengan aplikasi
    assert.ok(!u.pathname.startsWith("//"));
  }
});

// Tes: loginSearchWithRedirect mempertahankan path dan query rute terlindungi.
test("47.6 FE-18: loginSearchWithRedirect mempertahankan path dan query rute terlindungi", () => {
  assert.deepEqual(loginSearchWithRedirect({ href: "/jobs?cari=react" }), { redirect: "/jobs?cari=react" }); // dari href penuh
  assert.deepEqual(loginSearchWithRedirect({ pathname: "/approvals", searchStr: "" }), { redirect: "/approvals" });
  assert.deepEqual(loginSearchWithRedirect({ href: "//evil.com" }), {}); // href berbahaya menghasilkan objek kosong
});

// Tes pembaca-source: sembilan rute terlindungi meneruskan tujuan redirect ke /login, dan login serta callback memprosesnya.
test("47.6 FE-18: rute utama UAT mempertahankan tujuan redirect saat diarahkan ke /login dan diproses login.tsx", () => {
  const routes = [ // daftar rute terlindungi
    "dashboard.tsx",
    "profile.tsx",
    "jobs.tsx",
    "applications.tsx",
    "approvals.tsx",
    "automation-settings.tsx",
    "settings.tsx",
    "green-career.tsx",
    "skill-radar.tsx",
  ];
  for (const r of routes) { // tiap rute dicek
    const src = readRoute(r);
    assert.match(src, /loginSearchWithRedirect\(location\)/, `${r} harus meneruskan redirect ke /login`); // wajib: rute memanggil loginSearchWithRedirect
  }
  const loginSrc = readRoute("login.tsx");
  assert.match(loginSrc, /safeRedirectPath\(search\.redirect\)/); // wajib: login memvalidasi parameter redirect
  assert.match(loginSrc, /navigateArgsForRedirect\(redirectTo\)/); // wajib: login membuat argumen navigasi dari tujuan
  assert.match(loginSrc, /rememberPostLoginRedirect\(redirectTo\)/); // wajib: login mengingat tujuan untuk alur OAuth
  const callbackSrc = readRoute("auth.callback.tsx");
  assert.match(callbackSrc, /consumePostLoginRedirect\(\)/); // wajib: callback mengambil tujuan tersimpan
  assert.match(callbackSrc, /navigateArgsForRedirect\(savedRedirect\)/); // wajib: callback menavigasi ke tujuan tersimpan
});

// Tes pembaca-source: halaman pengaturan menampilkan pesan galat saat paket gagal dimuat, bukan berpura-pura paket Gratis.
test("47.6 FE-32: /settings menampilkan status galat saat plan.error alih-alih menyamar sebagai paket Gratis", () => {
  const settingsSrc = readRoute("settings.tsx"); // source halaman pengaturan
  assert.match(settingsSrc, /plan\.error \? "Status paket belum bisa dimuat saat ini/); // wajib: pesan status paket gagal dimuat
});

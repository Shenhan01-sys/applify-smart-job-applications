// ============================================================================
// PENGUJIAN: Keamanan pengalihan pasca-login (anti open-redirect), pelestarian rute tujuan di 9 halaman terlindungi, & status galat paket di /settings
// Menguji source:
//   - src/lib/authRedirect.ts (safeRedirectPath, loginSearchWithRedirect)
//   - src/routes/{dashboard,profile,jobs,applications,approvals,automation-settings,settings,green-career,skill-radar,login,auth.callback}.tsx (diuji lewat pembacaan teks sumber)
// Jenis tes: unit test keamanan URL (offline) + tes pembaca-source rute React (regex).
// Cara menjalankan: node --test tests/authRedirect.test.ts
// Konsep pengujian:
//   - node:test (test): memverifikasi validasi path redirect, pencegahan trik dot-segment/encoding, dan keterhubungan 11 file rute aplikasi.
//   - node:assert/strict (assert.equal, deepEqual, ok, match): memastikan semua URL jahat ditolak dan seluruh rute terlindungi meneruskan redirect aman.
//   - Tes pembaca-source (readFileSync + regex): memastikan tidak ada satu pun rute terlindungi yang lupa membawa parameter `?redirect=` saat mengarahkan ke `/login`.
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit unit test untuk helper `redirect()->intended()` bervalidasi same-origin ditambah architecture test pada middleware auth rute.
// ============================================================================

// Tes unit + pembaca-source untuk src/lib/authRedirect.ts (safeRedirectPath, loginSearchWithRedirect) dan rute dashboard, profile, jobs, applications, approvals, login, auth.callback, settings.
// Jalankan: node --test pada file tes ini. Konsep: setelah login pengguna dikembalikan ke halaman semula; tujuan itu harus rute internal yang aman agar tidak jadi open redirect (pengalihan ke situs penipu).
// Padanan Laravel (Applify tidak memakai PHP): unit test helper redirect()->intended() yang memvalidasi URL tujuan, plus arch test rute.
// Impor runner tes bawaan Node.js.
import { test } from "node:test";
// Impor modul asersi ketat bawaan Node.js.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source rute sebagai teks
import { loginSearchWithRedirect, safeRedirectPath } from "../src/lib/authRedirect.ts"; // dua fungsi pengaman redirect yang diuji

const readRoute = (name: string) => readFileSync(new URL(`../src/routes/${name}`, import.meta.url), "utf8"); // helper: baca file di folder routes

// Menjamin: `safeRedirectPath` hanya meloloskan rute internal yang aman (termasuk query dan hash setelah dipangkas spasinya), serta menolak domain eksternal, protocol-relative (`//`), backslash (`/\`), skema `javascript:`, halaman `/login` & `/auth/callback` (mencegah loop), injeksi newline, dan `null`.
// Kenapa penting: celah Open Redirect memungkinkan penyerang membuat tautan phishing berkedok domain resmi Applify (`applify.../login?redirect=//evil.com`) yang mengirim korban ke situs penipu sesudah login.
// Input: 2 rute internal valid dan 8 variasi payload berbahaya/loop/null.
// Harapan: 2 rute internal dikembalikan rapi; seluruh 8 payload berbahaya mengembalikan `undefined`.
test("47.6 FE-18: safeRedirectPath hanya menerima rute internal yang aman", () => {
  assert.equal(safeRedirectPath("/approvals"), "/approvals"); // Arti: rute internal bersih langsung diizinkan.
  assert.equal(safeRedirectPath("  /jobs?cari=backend#top "), "/jobs?cari=backend#top"); // Arti: spasi tepi dirapikan tanpa menghilangkan parameter pencarian maupun fragment.
  assert.equal(safeRedirectPath("https://evil.com/phish"), undefined); // Arti: pengalihan ke domain eksternal ditolak keras.
  assert.equal(safeRedirectPath("//evil.com/phish"), undefined); // Arti: URL protocol-relative (`//host`) yang ditafsirkan browser sebagai domain luar ditolak.
  assert.equal(safeRedirectPath("/\\evil.com"), undefined); // Arti: pola `/\host` yang dinormalisasi sebagian browser menjadi `//host` ikut ditolak.
  assert.equal(safeRedirectPath("javascript:alert(1)"), undefined); // Arti: skema eksekusi skrip `javascript:` ditolak untuk cegah XSS.
  assert.equal(safeRedirectPath("/login?mode=daftar"), undefined); // Arti: halaman `/login` ditolak agar tidak terjadi lingkaran redirect tak berujung.
  assert.equal(safeRedirectPath("/auth/callback"), undefined); // Arti: halaman callback OAuth ditolak untuk mencegah loop autentikasi.
  assert.equal(safeRedirectPath("/dashboard\nLocation: https://evil.com"), undefined); // Arti: karakter baris baru (upaya CRLF/header injection) ditolak.
  assert.equal(safeRedirectPath(null), undefined); // Arti: masukan `null` aman mengembalikan `undefined`.
});

// Menjamin: `safeRedirectPath` juga menggagalkan trik bypass lanjutan memakai dot-segment (`/./`, `/../`), percent-encoding (`%2e`, `%2F`, `%6C`), dan backslash di tengah path, sambil tetap meloloskan rute internal sah termasuk `//` di dalam query string.
// Kenapa penting: penyerang sering memakai encoding atau traversal `/a/..//evil.com` agar lolos cek string sederhana namun berubah menjadi redirect eksternal atau `/login` sesudah diurai oleh parser URL browser.
// Input: 9 vektor bypass berbahaya dan 5 rute internal sah (termasuk query berisi `a//b` dan `/a/../jobs`).
// Harapan: seluruh 9 vektor berbahaya mengembalikan `undefined`; kelima rute sah diterima, tetap ber-origin sama (`https://applify.local`), dan `pathname`-nya tidak diawali `//`.
test("47.6 FE-18: safeRedirectPath menolak path yang menjadi //host setelah dot-segment dibuang peramban", () => {
  for (const evil of [ // kumpulan vektor bypass normalisasi URL dan percent-encoding
    "/./\\evil.com", // Kombinasi dot-segment dan backslash.
    "/a/..//evil.com", // Setelah `..` diringkas, berubah menjadi `//evil.com`.
    "/.//evil.com", // Setelah `.` dibuang, berubah menjadi `//evil.com`.
    "/%2e/\\evil.com", // Dot ter-encode `%2e` + backslash.
    "/%2F/evil.com", // Slash ter-encode `%2F` membentuk `//evil.com`.
    "/./login", // Bypass larangan `/login` memakai `/./`.
    "/a/../auth/callback", // Bypass larangan `/auth/callback` memakai `..`.
    "/%6Cogin", // Huruf `l` di-encode hex `%6C` untuk menyamarkan `/login`.
    "/bagus\\evil.com", // Backslash di tengah path yang berisiko salah ditafsirkan.
  ]) {
    assert.equal(safeRedirectPath(evil), undefined, `harus ditolak: ${evil}`); // Arti: setiap pola bypass normalisasi wajib ditolak.
  }
  // Setiap hasil yang diterima harus tetap berada pada satu origin aplikasi dan pathname-nya tidak diawali //.
  for (const ok of ["/jobs/abc?x=1#y", "/applications?status=submitted", "/profile?welcome=1", "/jobs?q=a//b", "/a/../jobs"]) { // pola sah yang tetap diterima
    const accepted = safeRedirectPath(ok); // jalankan validator pada rute sah
    assert.equal(accepted, ok, `harus diterima: ${ok}`); // Arti: rute internal sah tidak terkena positif palsu.
    const u = new URL(accepted as string, "https://applify.local"); // buat URL penuh untuk mengecek origin aktual menurut parser standar
    assert.equal(u.origin, "https://applify.local"); // Arti: browser dijamin tetap di origin aplikasi Applify sendiri.
    assert.ok(!u.pathname.startsWith("//")); // Arti: pathname tidak pernah berubah menjadi protocol-relative.
  }
});

// Menjamin: `loginSearchWithRedirect` mengemas parameter `{ redirect }` dari objek `location` (`href` maupun `pathname` + `searchStr`) dan mengembalikan objek kosong `{}` bila tujuannya berbahaya.
// Kenapa penting: menyatukan cara semua rute terlindungi membentuk query `?redirect=...` saat memindahkan pengguna yang belum login ke `/login`.
// Input: location dengan `href` sah, `pathname` sah, dan `href` berbahaya `//evil.com`.
// Harapan: dua kasus sah menghasilkan `{ redirect: ... }`; kasus berbahaya menghasilkan `{}`.
test("47.6 FE-18: loginSearchWithRedirect mempertahankan path dan query rute terlindungi", () => {
  assert.deepEqual(loginSearchWithRedirect({ href: "/jobs?cari=react" }), { redirect: "/jobs?cari=react" }); // Arti: filter pencarian pada `href` dipertahankan agar pengguna kembali ke hasil yang sama sesudah login.
  assert.deepEqual(loginSearchWithRedirect({ pathname: "/approvals", searchStr: "" }), { redirect: "/approvals" }); // Arti: rute tanpa `href` tetap terbaca dari `pathname` + `searchStr`.
  assert.deepEqual(loginSearchWithRedirect({ href: "//evil.com" }), {}); // Arti: tujuan berbahaya tidak pernah ditulis ke parameter query login.
});

// Menjamin: secara statis pada kode sumber, seluruh 9 rute terlindungi meneruskan tujuan redirect melalui `loginSearchWithRedirect(location)`, `login.tsx` memvalidasi dan menyimpannya untuk alur OAuth, dan `auth.callback.tsx` mengonsumsi serta menavigasi kembali ke tujuan tersimpan.
// Kenapa penting: satu rute yang lupa meneruskan `loginSearchWithRedirect` membuat pengguna kehilangan halaman tujuannya sesudah sesi habis dan login ulang.
// Input: isi teks mentah 9 rute terlindungi ditambah `login.tsx` dan `auth.callback.tsx`.
// Harapan: seluruh 9 rute memanggil `loginSearchWithRedirect(location)`, `login.tsx` memanggil 3 helper redirect, dan `auth.callback.tsx` memanggil 2 helper konsumsi redirect.
test("47.6 FE-18: rute utama UAT mempertahankan tujuan redirect saat diarahkan ke /login dan diproses login.tsx", () => {
  const routes = [ // daftar lengkap 9 rute halaman utama yang membutuhkan autentikasi
    "dashboard.tsx", // Halaman dasbor ringkasan.
    "profile.tsx", // Halaman profil dan CV pelamar.
    "jobs.tsx", // Halaman daftar lowongan kerja.
    "applications.tsx", // Halaman riwayat lamaran.
    "approvals.tsx", // Halaman antrean persetujuan lamaran.
    "automation-settings.tsx", // Halaman pengaturan agen otomasi.
    "settings.tsx", // Halaman pengaturan akun & paket.
    "green-career.tsx", // Halaman asesmen Karier Hijau.
    "skill-radar.tsx", // Halaman peta kecocokan keahlian.
  ];
  for (const r of routes) { // periksa keterhubungan helper di tiap rute terlindungi
    const src = readRoute(r); // baca isi berkas rute
    assert.match(src, /loginSearchWithRedirect\(location\)/, `${r} harus meneruskan redirect ke /login`); // Arti: setiap rute terlindungi wajib membawa tujuan asalnya saat mengarahkan ke halaman login.
  }
  const loginSrc = readRoute("login.tsx"); // baca halaman login
  assert.match(loginSrc, /safeRedirectPath\(search\.redirect\)/); // Arti: halaman login wajib memvalidasi parameter `redirect` sebelum dipakai.
  assert.match(loginSrc, /navigateArgsForRedirect\(redirectTo\)/); // Arti: login memakai pembentuk argumen navigasi yang aman.
  assert.match(loginSrc, /rememberPostLoginRedirect\(redirectTo\)/); // Arti: tujuan redirect disimpan sementara agar bertahan melewati alur OAuth Google.
  const callbackSrc = readRoute("auth.callback.tsx"); // baca halaman callback OAuth
  assert.match(callbackSrc, /consumePostLoginRedirect\(\)/); // Arti: callback OAuth mengambil kembali tujuan yang disimpan sebelum login.
  assert.match(callbackSrc, /navigateArgsForRedirect\(savedRedirect\)/); // Arti: pengguna langsung dibawa ke halaman semula sesudah OAuth selesai.
});

// Menjamin: halaman `/settings` menampilkan pesan galat jujur ketika status paket gagal dimuat (`plan.error`), alih-alih diam-diam menyamar seolah-olah pengguna berada di paket Gratis.
// Kenapa penting: menampilkan "Paket Gratis" pada pengguna Pro saat API mengalami gangguan jaringan akan membingungkan dan membuat pengguna panik mengira langganannya hilang.
// Input: teks sumber `src/routes/settings.tsx`.
// Harapan: terdapat cabang ternari `plan.error ? "Status paket belum bisa dimuat saat ini..."`.
test("47.6 FE-32: /settings menampilkan status galat saat plan.error alih-alih menyamar sebagai paket Gratis", () => {
  const settingsSrc = readRoute("settings.tsx"); // source halaman pengaturan
  assert.match(settingsSrc, /plan\.error \? "Status paket belum bisa dimuat saat ini/); // Arti: kegagalan memuat status paket ditampilkan secara jujur sebagai error, bukan disamarkan menjadi paket Gratis.
});

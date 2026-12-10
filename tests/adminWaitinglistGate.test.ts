// TES gerbang halaman admin waitinglist. Jenis: pembaca teks (regex atas src/routes/admin.waitinglist.tsx), tanpa DOM.
// Cara jalan: `node --test tests/adminWaitinglistGate.test.ts`. Tujuan: halaman admin tidak membocorkan data ke bukan admin.
// Padanan Laravel: tes middleware `can:admin` yang memastikan route tertutup untuk pengguna biasa dan hanya membaca kolom is_admin.
import { test } from "node:test"; // `test` = satu kasus uji node:test
import assert from "node:assert/strict"; // assert strict
import { readFileSync } from "node:fs"; // pembaca file source

// Pembaca file source relatif ke file tes.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
// Source halaman admin dibaca sekali dan dipakai semua tes di bawah.
const admin = read("../src/routes/admin.waitinglist.tsx");

// Pola alamat email umum. Tes ini tidak memuat alamat asli: cukup memastikan tidak ada yang tertulis di berkas admin.
// Pola alamat email umum. Tes ini tidak memuat alamat asli: cukup memastikan tidak ada yang tertulis di berkas admin.
const EMAIL_LIKE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

// Yang dijamin: daftar email admin tidak ditulis di kode klien (bundle JS bisa dibaca siapa saja).
test("admin: tidak ada daftar email hardcoded di bundle klien", () => {
  assert.doesNotMatch(admin, /ADMIN_EMAILS/); // nama konstanta ADMIN_EMAILS tidak boleh ada
  assert.doesNotMatch(admin, EMAIL_LIKE); // tidak boleh ada string berbentuk alamat email sama sekali
});

// Yang dijamin: peran admin dicek dari kolom profiles.is_admin milik user yang login, bukan dari daftar di klien.
test("admin: peran dicek dari profiles.is_admin milik pengguna yang login", () => {
  assert.match(admin, /from\("profiles"\)\s*\.select\("is_admin"\)\s*\.eq\("id", user\.id\)/); // query profiles: select is_admin where id = user.id (SQL: SELECT is_admin FROM profiles WHERE id = ?)
  assert.match(admin, /data\?\.is_admin !== true/); // hanya is_admin persis true yang lolos; null atau error ditolak
});

// Yang dijamin: query data waitinglist hanya jalan setelah status admin ditetapkan, bukan saat halaman dibuka.
test("admin: kueri waitinglist hanya dijalankan setelah status admin, bukan saat halaman dibuka", () => {
  // Status admin ditetapkan di efek cek peran, dan load() hanya dipanggil dari efek yang menunggu status itu.
  // Status admin ditetapkan di efek cek peran, dan load() hanya dipanggil dari efek yang menunggu status itu.
  const setAdmin = admin.indexOf('setAdminState("admin")'); // posisi kode yang menetapkan status admin
  const loadGate = admin.indexOf('if (adminState !== "admin") return;'); // posisi kode gerbang di efek load
  assert.ok(setAdmin > 0 && loadGate > setAdmin, "status admin ditetapkan sebelum efek load memeriksanya"); // status ditetapkan lebih dulu daripada gerbang yang memeriksanya
  assert.match(admin, /if \(adminState !== "admin"\) return;\s*load\(\);/); // efek load menolak lanjut bila bukan admin, baru memanggil load()
  assert.doesNotMatch(admin, /useEffect\(\(\) => \{\s*load\(\);\s*\}, \[\]\);/); // tidak boleh ada efek yang langsung memanggil load() saat halaman dibuka
});

// Yang dijamin: saat status masih checking tidak ada data tampil, dan cek yang gagal berakhir di halaman 403.
test("admin: status checking tidak menampilkan data, dan kegagalan cek berakhir di 403", () => {
  assert.match(admin, /adminState === "checking"/); // ada cabang untuk status checking
  assert.match(admin, /if \(error \|\| data\?\.is_admin !== true\) \{\s*setAdminState\("forbidden"\);/); // error atau bukan admin menjadikan status forbidden
  assert.match(admin, /adminState === "forbidden"/); // ada cabang untuk status forbidden
  // mode demo tidak punya database: tanpa cek peran, halaman tidak membuka data sama sekali
  // mode demo tidak punya database: tanpa cek peran, halaman tidak membuka data sama sekali
  assert.match(admin, /if \(isMockMode\(\) \|\| !user\) \{\s*setAdminState\("forbidden"\);/); // mode demo atau tanpa user langsung forbidden
});

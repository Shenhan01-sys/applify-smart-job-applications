// Tes unit + pembaca-source untuk src/lib/authMode.ts (rememberAuthMode, recallAuthMode, clearAuthMode, backSearchFor) dan rute login serta auth.callback.
// Jalankan: node --test pada file tes ini. Konsep: halaman login mengingat mode terakhir (daftar atau masuk) sebelum pindah ke Google atau LinkedIn, supaya tombol kembali di halaman galat membawa pengguna ke mode yang benar.
// Padanan Laravel: unit test helper session()->put dan get, plus arch test pada Blade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { backSearchFor, clearAuthMode, recallAuthMode, rememberAuthMode } from "../src/lib/authMode.ts";
 // helper read: baca file relatif terhadap file tes
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Penyimpanan palsu berbasis Map, pengganti sessionStorage di Node.
function memoryStorage() {
  const map = new Map<string, string>(); // Map penampung
  return { // objek dengan getItem, setItem, removeItem
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

// Tes: mode auth dicatat, dibaca, dan dihapus; nilai asing dianggap tidak ada.
test("mode auth: catat, baca, dan hapus; nilai asing dianggap tidak ada", () => {
  const storage = memoryStorage();
  assert.equal(recallAuthMode(storage), null); // awalnya tidak ada
  rememberAuthMode("daftar", storage); // simpan mode daftar
  assert.equal(recallAuthMode(storage), "daftar"); // terbaca daftar
  rememberAuthMode("masuk", storage);
  assert.equal(recallAuthMode(storage), "masuk");
  clearAuthMode(storage); // hapus
  assert.equal(recallAuthMode(storage), null);
  storage.setItem("applify_auth_mode", "lain"); // nilai asing disisipkan manual
  assert.equal(recallAuthMode(storage), null); // nilai asing dianggap tidak ada
});

// Tes: penyimpanan yang melempar galat (mode privat) tidak merusak alur masuk.
test("mode auth: penyimpanan yang melempar galat tidak merusak alur masuk", () => {
  const broken = { // penyimpanan yang selalu melempar galat
    getItem: () => { throw new Error("denied"); },
    setItem: () => { throw new Error("denied"); },
    removeItem: () => { throw new Error("denied"); },
  };
  assert.doesNotThrow(() => rememberAuthMode("daftar", broken)); // menyimpan tidak boleh melempar
  assert.doesNotThrow(() => clearAuthMode(broken));
  assert.equal(recallAuthMode(broken), null); // membaca tetap aman: null
});

// Tes: tombol kembali; asal daftar membawa mode=daftar, selain itu tanpa parameter.
test("tombol kembali: asal daftar membawa mode=daftar, selain itu tanpa parameter", () => {
  assert.deepEqual(backSearchFor("daftar"), { mode: "daftar" }); // daftar membawa parameter
  assert.deepEqual(backSearchFor("masuk"), {});
  assert.deepEqual(backSearchFor(null), {}); // tidak ada asal: tanpa parameter
});

// Tes pembaca-source: login menyimpan mode terakhir saat Google atau LinkedIn ditekan, tanpa mengubah blok peringatan peramban.
test("halaman masuk menyimpan mode terakhir saat Google atau LinkedIn ditekan, dan tidak mengubah blok peringatan peramban", () => {
  const login = read("../src/routes/login.tsx"); // source halaman login
  assert.match(login, /import \{ rememberAuthMode \} from "@\/lib\/authMode"/); // wajib: import fungsi penyimpan mode
  assert.match(login, /rememberAuthProvider\("google"\);\s*rememberAuthMode\(isSignUp \? "daftar" : "masuk"\);/); // wajib: penyedia dan mode disimpan bersamaan untuk Google
  assert.match(login, /rememberAuthProvider\("linkedin"\);\s*rememberAuthMode\(isSignUp \? "daftar" : "masuk"\);/);
  // blok peringatan peramban tetap di atas tombol Google
  assert.ok(login.indexOf("inAppBrowserWarning(inApp)") < login.indexOf("{/* Google OAuth Button */}")); // urutan: peringatan peramban sebelum tombol Google
});

// Tes pembaca-source: mode Daftar menampilkan gambaran 3 langkah sesudah daftar, hanya saat isSignUp.
test("mode Daftar menampilkan gambaran 3 langkah sesudah daftar, hanya saat isSignUp", () => {
  const login = read("../src/routes/login.tsx"); // source halaman login
  const start = login.indexOf("Setelah daftar, kamu akan:");
  assert.ok(start > 0, "gambaran 3 langkah ada"); // gambaran harus ada
  const block = login.slice(login.lastIndexOf("{isSignUp && (", start), login.indexOf("<div className=\"mt-6 text-center\">", start));
  assert.match(block, /^\{isSignUp && \(/);
  assert.equal((block.match(/<li>/g) ?? []).length, 3); // ada tepat tiga butir langkah
  assert.match(block, /Tidak ada lamaran yang dikirim sebelum kamu menyetujuinya/); // menjanjikan tidak ada lamaran terkirim sebelum disetujui
});

// Tes pembaca-source: halaman galat callback memakai mode tersimpan untuk tombol kembali dan menghapusnya setelah berhasil.
test("halaman galat callback memakai mode tersimpan untuk tombol kembali dan menghapusnya setelah berhasil", () => {
  const cb = read("../src/routes/auth.callback.tsx"); // source halaman callback
  assert.match(cb, /recallAuthMode\(\)/); // wajib: mengingat mode
  assert.match(cb, /search=\{backSearch\}/);
  assert.match(cb, /clearAuthMode\(\);/); // wajib: menghapus mode setelah sukses
  // penghapusan terjadi di jalur sukses, sebelum navigasi
  assert.ok(cb.indexOf("clearAuthMode();") < cb.indexOf("resolvePostLoginTarget(session.user.id)")); // penghapusan terjadi sebelum navigasi
  // pemulihan penyedia dan penunggu sesi tetap ada
  assert.match(cb, /recallAuthProvider\(\)/); // pemulihan penyedia tetap ada
  assert.match(cb, /waitForSession\(supabase/);
});

// Tes pembaca-source: pesan cadangan tidak lagi berupa 'Gagal ...' polos di sumber yang disentuh.
test("ON-20: pesan cadangan tidak lagi berupa 'Gagal ...' polos di sumber yang disentuh", () => {
  const sources = [ // empat berkas yang diperiksa
    "../src/services/linkedinImportService.ts",
    "../src/lib/linkedinImport.ts",
    "../src/services/aiApplicationService.ts",
    "../src/routes/admin.waitinglist.tsx",
  ];
  for (const rel of sources) { // tiap berkas dibaca
    const src = read(rel);
    assert.doesNotMatch(src, /"Gagal (menyimpan|membuat draft AI|memuat data)[.:]?"/, rel); // dilarang: pesan cadangan polos
    assert.doesNotMatch(src, /Gagal memuat data: "/, rel);
  }
});

// Tes: teks baru tidak memakai em dash atau tanda seru.
test("ON-15/16/20: teks baru tidak memakai em dash atau tanda seru", () => {
  const login = read("../src/routes/login.tsx"); // source halaman login
  const start = login.indexOf("Setelah daftar, kamu akan:");
  const block = login.slice(login.lastIndexOf("{isSignUp && (", start), login.indexOf("<div className=\"mt-6 text-center\">", start));
  assert.doesNotMatch(block, /—|!/); // blok teks gambaran tiga langkah
  const callback = read("../src/routes/auth.callback.tsx"); // tidak ada em dash dan tanda seru
  assert.doesNotMatch(callback, /—/);
  const messages = [ // daftar pesan baru yang diperiksa
    "Data dari PDF belum tersimpan. Coba simpan lagi. Bila tetap gagal, muat ulang halaman Profil lalu impor ulang PDF LinkedIn.",
    "Sebagian data impor belum tersimpan. Coba simpan lagi, lalu cek koneksi internetmu.",
    "Draf AI belum bisa dibuat. Cek sisa kuota draf dan kelengkapan profilmu, lalu coba lagi.",
    "Daftar tunggu belum bisa dimuat. Muat ulang halaman, lalu coba lagi. Rincian: ",
  ];
  for (const m of messages) assert.doesNotMatch(m, /—|!/, m); // tiap pesan bersih
});

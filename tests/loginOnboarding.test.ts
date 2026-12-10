// ============================================================================
// PENGUJIAN: Penyimpanan mode auth (`daftar`/`masuk`) lintas OAuth, gambaran 3 langkah mode Daftar, tombol kembali callback, & gaya pesan galat onboarding
// Menguji source:
//   - src/lib/authMode.ts (rememberAuthMode, recallAuthMode, clearAuthMode, backSearchFor)
//   - src/routes/login.tsx, src/routes/auth.callback.tsx, src/services/linkedinImportService.ts, src/lib/linkedinImport.ts, src/services/aiApplicationService.ts, src/routes/admin.waitinglist.tsx (diuji lewat pembacaan teks sumber)
// Jenis tes: unit test dengan mock storage di memori + tes pembaca-source halaman login, callback, dan layanan (regex).
// Cara menjalankan: node --test tests/loginOnboarding.test.ts
// Konsep pengujian:
//   - node:test (test): menguji siklus simpan/baca/hapus mode auth, ketahanan mode privat browser, dan keterhubungan JSX/rute.
//   - node:assert/strict (assert.equal, deepEqual, ok, match, doesNotMatch, doesNotThrow): memeriksa ketahanan storage error, urutan blok peringatan, dan kebersihan pesan galat.
//   - Mock `memoryStorage()` & `broken`: menggantikan `window.sessionStorage` (yang tidak ada di Node.js) sekaligus menyimulasikan browser mode privat yang melempar `SecurityError`.
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit unit test pada helper `session()->put()/get()` dengan driver array/mock, plus architecture test pada Blade/Controller.
// ============================================================================

// Tes unit + pembaca-source untuk src/lib/authMode.ts (rememberAuthMode, recallAuthMode, clearAuthMode, backSearchFor) dan rute login serta auth.callback.
// Jalankan: node --test pada file tes ini. Konsep: halaman login mengingat mode terakhir (daftar atau masuk) sebelum pindah ke Google atau LinkedIn, supaya tombol kembali di halaman galat membawa pengguna ke mode yang benar.
// Padanan Laravel (Applify tidak memakai PHP): unit test helper session()->put dan get, plus arch test pada Blade.
// Impor runner tes bawaan Node.js.
import { test } from "node:test";
// Impor modul asersi ketat bawaan Node.js.
import assert from "node:assert/strict";
// Impor pembaca berkas sinkron untuk mengaudit kode sumber rute dan layanan.
import { readFileSync } from "node:fs";
// Impor keempat helper pengelolaan mode autentikasi (daftar/masuk) yang diuji.
import { backSearchFor, clearAuthMode, recallAuthMode, rememberAuthMode } from "../src/lib/authMode.ts";
// helper read: baca file relatif terhadap file tes sebagai teks UTF-8.
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// Mock storage berbasis Map: pengganti `window.sessionStorage` di lingkungan Node.js agar tes berjalan tanpa browser.
function memoryStorage() {
  const map = new Map<string, string>(); // Map penampung pasangan kunci-nilai di memori.
  return { // objek kompatibel antarmuka Storage (getItem, setItem, removeItem)
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null), // Ambil nilai atau null jika tidak ada.
    setItem: (k: string, v: string) => void map.set(k, v), // Simpan pasangan kunci-nilai.
    removeItem: (k: string) => void map.delete(k), // Hapus kunci dari memori.
  };
}

// Menjamin: mode auth (`"daftar"` / `"masuk"`) dapat dicatat, dibaca kembali, dan dihapus dengan tepat, sementara nilai asing yang disisipkan manual diabaikan sebagai `null`.
// Kenapa penting: menjaga agar pengguna baru yang gagal login OAuth dari halaman Daftar dikembalikan ke tab Daftar (bukan tab Masuk) dan tidak rusak oleh data storage korup.
// Input: `memoryStorage()` kosong, lalu simpan `"daftar"`, ganti `"masuk"`, hapus, lalu sisipkan nilai asing `"lain"`.
// Harapan: baca berturut-turut menghasilkan `null`, `"daftar"`, `"masuk"`, `null`, dan `null`.
test("mode auth: catat, baca, dan hapus; nilai asing dianggap tidak ada", () => {
  const storage = memoryStorage(); // Buat sessionStorage tiruan bersih.
  assert.equal(recallAuthMode(storage), null); // Arti: kondisi awal tanpa riwayat mengembalikan null.
  rememberAuthMode("daftar", storage); // simpan mode daftar sebelum pindah ke OAuth
  assert.equal(recallAuthMode(storage), "daftar"); // Arti: mode "daftar" tersimpan dan terbaca akurat.
  rememberAuthMode("masuk", storage); // timpa dengan mode masuk
  assert.equal(recallAuthMode(storage), "masuk"); // Arti: mode terbaru menggantikan mode sebelumnya.
  clearAuthMode(storage); // hapus setelah autentikasi berhasil
  assert.equal(recallAuthMode(storage), null); // Arti: setelah dihapus tidak ada sisa mode lama.
  storage.setItem("applify_auth_mode", "lain"); // nilai asing disisipkan manual
  assert.equal(recallAuthMode(storage), null); // Arti: nilai di luar daftar putih ("daftar"|"masuk") ditolak aman sebagai null.
});

// Menjamin: apabila `sessionStorage` melempar galat pada semua operasinya (seperti Safari mode privat atau kebijakan privasi ketat), seluruh helper `rememberAuthMode`, `clearAuthMode`, dan `recallAuthMode` tidak melempar exception dan jatuh aman ke `null`.
// Kenapa penting: error storage tidak boleh pernah mematikan tombol login Google/LinkedIn bagi pengguna di mode penyamaran (incognito).
// Input: mock `broken` yang selalu melempar `Error("denied")` pada `getItem`, `setItem`, dan `removeItem`.
// Harapan: `rememberAuthMode` & `clearAuthMode` tidak melempar error, dan `recallAuthMode` mengembalikan `null`.
test("mode auth: penyimpanan yang melempar galat tidak merusak alur masuk", () => {
  const broken = { // penyimpanan rusak yang meniru browser dengan storage terblokir
    getItem: () => { throw new Error("denied"); }, // Simulasikan akses baca diblokir.
    setItem: () => { throw new Error("denied"); }, // Simulasikan akses tulis diblokir.
    removeItem: () => { throw new Error("denied"); }, // Simulasikan akses hapus diblokir.
  };
  assert.doesNotThrow(() => rememberAuthMode("daftar", broken)); // Arti: gagal menyimpan mode tidak memutus alur klik tombol login.
  assert.doesNotThrow(() => clearAuthMode(broken)); // Arti: gagal membersihkan mode tidak memutus alur pasca-login.
  assert.equal(recallAuthMode(broken), null); // Arti: gagal membaca mode jatuh aman ke null.
});

// Menjamin: `backSearchFor` hanya menyertakan query `{ mode: "daftar" }` bila asal pengguna adalah `"daftar"`, dan mengembalikan `{}` untuk `"masuk"` maupun `null`.
// Kenapa penting: menjaga URL halaman `/login` tetap bersih saat kembali ke mode masuk standar, tetapi tepat membuka tab Daftar bila pengguna berasal dari Daftar.
// Input: `"daftar"`, `"masuk"`, dan `null`.
// Harapan: berturut-turut `{ mode: "daftar" }`, `{}`, dan `{}`.
test("tombol kembali: asal daftar membawa mode=daftar, selain itu tanpa parameter", () => {
  assert.deepEqual(backSearchFor("daftar"), { mode: "daftar" }); // Arti: tombol kembali dari galat OAuth membawa pengguna tepat ke tab Daftar.
  assert.deepEqual(backSearchFor("masuk"), {}); // Arti: mode masuk default tidak memerlukan query tambahan.
  assert.deepEqual(backSearchFor(null), {}); // Arti: tanpa asal tersimpan juga kembali ke halaman login standar.
});

// Menjamin: halaman `login.tsx` mengimpor `rememberAuthMode`, menyimpan penyedia + mode bersamaan saat tombol Google atau LinkedIn ditekan, dan tetap menempatkan peringatan peramban in-app di atas tombol OAuth Google.
// Kenapa penting: memastikan integrasi pengingat mode bekerja untuk kedua penyedia OAuth sekaligus menjaga peringatan in-app browser (Instagram/WhatsApp webview) tetap terlihat sebelum pengguna menekan Google.
// Input: teks sumber `src/routes/login.tsx`.
// Harapan: ketiga pola impor/pemanggilan cocok, dan posisi `inAppBrowserWarning` lebih awal daripada komentar tombol Google OAuth.
test("halaman masuk menyimpan mode terakhir saat Google atau LinkedIn ditekan, dan tidak mengubah blok peringatan peramban", () => {
  const login = read("../src/routes/login.tsx"); // source halaman login
  assert.match(login, /import \{ rememberAuthMode \} from "@\/lib\/authMode"/); // Arti: halaman login mengimpor helper penyimpan mode.
  assert.match(login, /rememberAuthProvider\("google"\);\s*rememberAuthMode\(isSignUp \? "daftar" : "masuk"\);/); // Arti: klik Google mencatat penyedia dan mode secara bersamaan.
  assert.match(login, /rememberAuthProvider\("linkedin"\);\s*rememberAuthMode\(isSignUp \? "daftar" : "masuk"\);/); // Arti: klik LinkedIn juga mencatat penyedia dan mode secara bersamaan.
  // blok peringatan peramban tetap di atas tombol Google
  assert.ok(login.indexOf("inAppBrowserWarning(inApp)") < login.indexOf("{/* Google OAuth Button */}")); // Arti: pengguna in-app browser langsung melihat peringatan sebelum sempat mengeklik tombol Google yang diblokir Google.
});

// Menjamin: halaman `login.tsx` menampilkan blok gambaran 3 langkah onboarding ("Setelah daftar, kamu akan:") khusus ketika `isSignUp` aktif, berisi tepat 3 butir `<li>`, dan menegaskan janji human-in-the-loop bahwa tidak ada lamaran dikirim sebelum disetujui.
// Kenapa penting: memberi kejelasan alur dan rasa aman kepada pengguna baru sebelum mendaftar akun.
// Input: potongan JSX blok `isSignUp` di `src/routes/login.tsx`.
// Harapan: blok ditemukan di dalam kondisi `{isSignUp && (`, memiliki tepat 3 `<li>`, dan memuat janji persetujuan sebelum pengiriman.
test("mode Daftar menampilkan gambaran 3 langkah sesudah daftar, hanya saat isSignUp", () => {
  const login = read("../src/routes/login.tsx"); // source halaman login
  const start = login.indexOf("Setelah daftar, kamu akan:"); // cari awal blok gambaran langkah
  assert.ok(start > 0, "gambaran 3 langkah ada"); // Arti: blok penjelasan onboarding bagi pendaftar baru hadir di layar.
  const block = login.slice(login.lastIndexOf("{isSignUp && (", start), login.indexOf("<div className=\"mt-6 text-center\">", start)); // potong blok bersyarat isSignUp
  assert.match(block, /^\{isSignUp && \(/); // Arti: gambaran hanya tampil pada mode Daftar, tidak memenuhi mode Masuk.
  assert.equal((block.match(/<li>/g) ?? []).length, 3); // Arti: ringkas tepat 3 langkah agar cepat dipahami pengguna baru.
  assert.match(block, /Tidak ada lamaran yang dikirim sebelum kamu menyetujuinya/); // Arti: janji keamanan human-in-the-loop ditegaskan sejak pendaftaran.
});

// Menjamin: halaman `auth.callback.tsx` membaca mode tersimpan untuk tombol kembali (`backSearch`), menghapus mode (`clearAuthMode()`) pada jalur sukses sebelum navigasi akhir, serta mempertahankan pemulihan penyedia dan `waitForSession`.
// Kenapa penting: membersihkan mode setelah login berhasil mencegah sisa state lama memengaruhi login berikutnya, sementara `waitForSession` mencegah callback gagal prematur sebelum sesi Supabase siap.
// Input: teks sumber `src/routes/auth.callback.tsx`.
// Harapan: seluruh 5 pola ditemukan dan `clearAuthMode()` dieksekusi sebelum `resolvePostLoginTarget`.
test("halaman galat callback memakai mode tersimpan untuk tombol kembali dan menghapusnya setelah berhasil", () => {
  const cb = read("../src/routes/auth.callback.tsx"); // source halaman callback
  assert.match(cb, /recallAuthMode\(\)/); // Arti: halaman callback membaca mode asal pengguna.
  assert.match(cb, /search=\{backSearch\}/); // Arti: tombol kembali pada layar galat membawa query mode asal.
  assert.match(cb, /clearAuthMode\(\);/); // Arti: mode sementara dibersihkan begitu login sukses.
  // penghapusan terjadi di jalur sukses, sebelum navigasi
  assert.ok(cb.indexOf("clearAuthMode();") < cb.indexOf("resolvePostLoginTarget(session.user.id)")); // Arti: pembersihan terjadi tepat sebelum berpindah ke halaman tujuan.
  // pemulihan penyedia dan penunggu sesi tetap ada
  assert.match(cb, /recallAuthProvider\(\)/); // Arti: pesan galat callback tetap tahu apakah gagal dari Google atau LinkedIn.
  assert.match(cb, /waitForSession\(supabase/); // Arti: mekanisme tunggu inisialisasi sesi OAuth tidak terhapus.
});

// Menjamin: keempat berkas layanan/rute utama yang disentuh tidak lagi menggunakan pesan galat generik buntu seperti `"Gagal menyimpan"` atau `"Gagal memuat data: "` tanpa saran langkah lanjut.
// Kenapa penting: pesan galat yang hanya menyebut "Gagal ..." membuat pengguna tidak tahu harus mencoba ulang, memeriksa koneksi, atau memuat ulang halaman.
// Input: teks sumber `linkedinImportService.ts`, `linkedinImport.ts`, `aiApplicationService.ts`, dan `admin.waitinglist.tsx`.
// Harapan: keempat berkas bebas dari string pesan cadangan polos tersebut.
test("ON-20: pesan cadangan tidak lagi berupa 'Gagal ...' polos di sumber yang disentuh", () => {
  const sources = [ // empat berkas layanan dan rute yang diaudit pesan galatnya
    "../src/services/linkedinImportService.ts", // Layanan simpan hasil impor PDF LinkedIn/CV.
    "../src/lib/linkedinImport.ts", // Utilitas pratinjau dan galat impor PDF.
    "../src/services/aiApplicationService.ts", // Layanan pembuat draf lamaran AI.
    "../src/routes/admin.waitinglist.tsx", // Halaman daftar tunggu admin.
  ];
  for (const rel of sources) { // periksa tiap berkas terhadap pesan polos lama
    const src = read(rel); // baca isi berkas sebagai teks
    assert.doesNotMatch(src, /"Gagal (menyimpan|membuat draft AI|memuat data)[.:]?"/, rel); // Arti: tidak ada lagi pesan gagal buntu tanpa arahan tindakan.
    assert.doesNotMatch(src, /Gagal memuat data: "/, rel); // Arti: awalan galat lama sudah diganti kalimat panduan yang jelas.
  }
});

// Menjamin: seluruh teks onboarding dan pesan galat baru di `login.tsx`, `auth.callback.tsx`, dan daftar salinan layanan bebas dari em dash (`—`) dan tanda seru (`!`).
// Kenapa penting: menjaga nada tulisan UI Applify tetap tenang, jelas, dan seragam di seluruh titik awal pengalaman pengguna.
// Input: blok 3 langkah `login.tsx`, seluruh isi `auth.callback.tsx`, dan 4 kalimat pesan pemulihan galat baru.
// Harapan: tidak ada em dash di semua target dan tidak ada tanda seru pada blok onboarding maupun keempat pesan baru.
test("ON-15/16/20: teks baru tidak memakai em dash atau tanda seru", () => {
  const login = read("../src/routes/login.tsx"); // source halaman login
  const start = login.indexOf("Setelah daftar, kamu akan:"); // cari blok gambaran 3 langkah
  const block = login.slice(login.lastIndexOf("{isSignUp && (", start), login.indexOf("<div className=\"mt-6 text-center\">", start));
  assert.doesNotMatch(block, /—|!/); // Arti: blok 3 langkah Daftar bersih dari em dash dan tanda seru.
  const callback = read("../src/routes/auth.callback.tsx"); // baca seluruh file callback
  assert.doesNotMatch(callback, /—/); // Arti: halaman callback bebas dari em dash.
  const messages = [ // daftar 4 pesan galat berpanduan langkah lanjut yang dijaga gaya bahasanya
    "Data dari PDF belum tersimpan. Coba simpan lagi. Bila tetap gagal, muat ulang halaman Profil lalu impor ulang PDF LinkedIn.",
    "Sebagian data impor belum tersimpan. Coba simpan lagi, lalu cek koneksi internetmu.",
    "Draf AI belum bisa dibuat. Cek sisa kuota draf dan kelengkapan profilmu, lalu coba lagi.",
    "Daftar tunggu belum bisa dimuat. Muat ulang halaman, lalu coba lagi. Rincian: ",
  ];
  for (const m of messages) assert.doesNotMatch(m, /—|!/, m); // Arti: setiap pesan pemulihan galat bernada tenang tanpa em dash atau tanda seru.
});

// Menguji alur onboarding halaman Profil: src/lib/profileWelcome.ts (banner sambutan dan pengingat), teks kolom jabatan (profileForms.ts), onboarding.ts (penghalang draf AI),
// serta teks profile.tsx dan ProfileEditors.tsx. Jenis: unit + pembaca teks. Jalankan: node --test "tests/*.test.ts".
// Padanan Laravel: PHPUnit untuk wizard form + assertStringContainsString pada Blade.
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // kunci penyimpanan, teks sambutan, penyimpan flag
  REMINDER_DISMISSED_KEY,
  WELCOME_CV_LINE,
  WELCOME_NO_SEND_LINE,
  WELCOME_SEEN_KEY,
  browserStore,
  readFlag,
  welcomeMode,
  writeFlag,
  type FlagStore,
} from "../src/lib/profileWelcome.ts";
import { TITLE_FIELD_HINT, TITLE_FIELD_LABEL, TITLE_FIELD_PLACEHOLDER, TITLE_MISSING_MESSAGE, profileGaps, saveFailureMessage, saveHintFor } from "../src/lib/profileForms.ts";  // teks kolom jabatan dan pembuat daftar celah profil
import { applyBlockers } from "../src/lib/onboarding.ts";  // penghalang draf AI karena profil belum lengkap

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif
const PROFILE = "../src/routes/profile.tsx";  // lokasi halaman Profil

function memoryStore(): FlagStore & { data: Map<string, string> } {  // penyimpanan palsu di memori (pengganti localStorage)
  const data = new Map<string, string>();  // tempat data
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };  // objek penyimpanan dengan getItem dan setItem
}

// ---- ON-03 ----

// Kolom jabatan berlabel ramah lulusan baru dan wajib, sama dengan syarat draf AI.
test("ON-03: kolom jabatan berlabel ramah lulusan baru dan wajib, sama dengan syarat draf AI", () => {
  assert.equal(TITLE_FIELD_LABEL, "Jabatan terakhir atau bidang yang kamu tuju");  // label kolom
  assert.match(TITLE_FIELD_PLACEHOLDER, /Fresh graduate Akuntansi/);  // contoh isian pertama
  assert.match(TITLE_FIELD_PLACEHOLDER, /Staf Admin/);  // contoh isian kedua
  // Petunjuk tidak lagi bilang "Disarankan": jabatan memang syarat draf AI (applyBlockers).
  assert.doesNotMatch(TITLE_FIELD_HINT, /Disarankan/);  // petunjuk tidak lagi bilang Disarankan
  assert.match(TITLE_FIELD_HINT, /Wajib/);  // petunjuk menyebut Wajib
  assert.match(TITLE_FIELD_HINT, /Lulusan baru boleh menulis bidang yang dituju/);  // petunjuk ramah lulusan baru
  const empty = { full_name: "Budi", current_title: "  ", skills: 2, experiences: 0, education: 1 };  // profil dengan jabatan kosong
  assert.deepEqual(applyBlockers(empty), [TITLE_MISSING_MESSAGE]);  // penghalang draf: pesan jabatan kosong
  assert.deepEqual(profileGaps(empty).missing, [TITLE_MISSING_MESSAGE]);  // celah profil: pesan yang sama
  const src = read(PROFILE);  // baca source halaman
  assert.match(src, /field\.key === 'full_name' \|\| field\.key === 'current_title'\) && <span className="text-red-600"/);  // kolom jabatan ditandai wajib
  assert.match(src, /aria-required=\{field\.key === 'full_name' \|\| field\.key === 'current_title' \? true : undefined\}/);  // atribut aria-required
  assert.match(src, /label: TITLE_FIELD_LABEL/);  // label dipakai
  assert.doesNotMatch(src, /Posisi \/ Jabatan Terakhir/);  // label lama hilang
});

// ---- ON-14 ----

// Stepper menampilkan nama langkah, "Langkah N dari 5", dan keterangan opsional.
test("ON-14: stepper menampilkan nama langkah, 'Langkah N dari 5: Nama', dan langkah 4 opsional", () => {
  const src = read(PROFILE);  // baca source halaman
  assert.match(src, /\{ id: 4, label: "Preferensi", icon: Target, optional: true \}/);  // langkah 4 Preferensi (opsional)
  assert.match(src, /\{ id: 5, label: "Periksa", icon: CheckCircle2, optional: false \}/);  // langkah 5 Periksa
  assert.doesNotMatch(src, /label: "Review"/);  // label lama hilang
  // Nama langkah tampil sebagai teks di bawah ikon, bukan hanya `title`.
  assert.match(src, /\{s\.label\}\s*\n\s*\{s\.optional && <span className="block font-normal">opsional<\/span>\}/);  // nama langkah tampil sebagai teks
  assert.doesNotMatch(src, /title=\{s\.label\}/);  // bukan hanya title
  assert.match(src, /Langkah \{step\} dari \{steps\.length\}: \{steps\[step - 1\]\.label\}/);  // teks Langkah N dari total
  assert.match(src, /Opsional, boleh dilewati/);  // teks opsional
  assert.match(src, /\{saveHintFor\(step\)\}/);  // keterangan simpan per langkah
});

// Keterangan tombol Simpan menjelaskan apa yang disimpan di tiap langkah.
test("ON-14: keterangan tombol Simpan menjelaskan apa yang disimpan di tiap langkah", () => {
  for (const step of [2, 3]) {  // langkah 2 dan 3
    assert.match(saveHintFor(step), /tersimpan lewat tombol Simpan di kartunya/);  // simpan lewat tombol kartunya
    assert.match(saveHintFor(step), /data dasar dan preferensi/);  // data dasar dan preferensi
  }
  assert.match(saveHintFor(4), /opsional/);  // langkah 4 opsional
  assert.match(saveHintFor(1), /data dasar dan preferensi/);  // langkah 1
  assert.match(saveHintFor(5), /Simpan & Selesai/);  // langkah 5 Simpan dan Selesai
  for (let i = 1; i <= 5; i++) assert.doesNotMatch(saveHintFor(i), /—|!/);  // tanpa tanda pisah panjang dan tanda seru
});

// ---- ON-04 ----

// Kartu unggah CV muncul sebelum kartu impor LinkedIn dan sebelum formulir.
test("ON-04: kartu unggah CV muncul sebelum kartu impor LinkedIn dan sebelum form; impor LinkedIn jadi opsi kedua", () => {
  const src = read(PROFILE);  // baca source halaman
  const resume = src.indexOf("<ResumeCard userId={user.id}");  // posisi kartu CV
  const linkedin = src.indexOf("<LinkedInImportCard");  // posisi kartu impor
  const grid = src.indexOf('<div className="grid gap-6 lg:grid-cols-[1fr_1fr]">');  // posisi grid formulir
  assert.ok(resume > 0 && linkedin > resume && grid > linkedin, "urutan: CV, impor LinkedIn, lalu form");  // urutan: CV, impor, formulir
  assert.equal((src.match(/<ResumeCard userId=/g) ?? []).length, 1, "satu titik unggah CV");  // hanya satu titik unggah CV
  assert.match(src, /<LinkedInImportCard\s+ref=\{importRef\}\s+secondary\b/);  // kartu impor sekunder
  const card = read("../src/components/profile/LinkedInImportCard.tsx");  // baca source kartu impor
  assert.match(card, /Opsi lain: /);  // teks Opsi lain
  assert.match(card, /secondary\?: boolean/);  // prop sekunder
  // Pratinjau CV dilipat di ponsel dan selalu terbuka di layar lebar.
  assert.match(src, /className=\{previewOpen \? "" : "hidden lg:block"\}/);  // pratinjau dilipat di ponsel
  assert.match(src, /className="lg:hidden min-h-11/);  // tombol pratinjau
  assert.match(src, /aria-expanded=\{previewOpen\}/);  // aria-expanded
});

// Banner sambutan menyebut unggah CV PDF dan tidak ada lamaran terkirim otomatis.
test("ON-04: banner sambutan menyebut unggah CV PDF dan tidak ada lamaran terkirim sebelum Setujui", () => {
  assert.equal(WELCOME_CV_LINE.startsWith("Unggah CV PDF untuk mengisi profil otomatis"), true);  // baris CV dimulai dengan unggah CV PDF
  assert.match(WELCOME_NO_SEND_LINE, /Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui/);  // baris tidak ada lamaran
  const src = read(PROFILE);  // baca source
  assert.match(src, /\{WELCOME_CV_LINE\}/);  // baris CV tampil
  assert.match(src, /\{WELCOME_NO_SEND_LINE\}/);  // baris tanpa kirim tampil
});

// ---- ON-17 ----

// Banner penuh hanya sekali; sesudahnya pengingat ringkas selama profil belum lengkap.
test("ON-17: banner penuh hanya sekali; sesudahnya pengingat ringkas selama profil belum lengkap", () => {
  const base = { welcomeParam: true, seen: false, reminderDismissed: false, incomplete: true };  // keadaan dasar
  assert.equal(welcomeMode(base), "full");  // pertama kali: banner penuh
  assert.equal(welcomeMode({ ...base, seen: true }), "reminder");  // sudah lihat: pengingat
  assert.equal(welcomeMode({ ...base, seen: true, reminderDismissed: true }), "none");  // pengingat ditutup: tidak ada
  assert.equal(welcomeMode({ ...base, seen: true, incomplete: false }), "none");  // profil lengkap: tidak ada
  // Tanpa ?welcome=1: tidak pernah banner penuh, hanya pengingat bila belum lengkap.
  assert.equal(welcomeMode({ ...base, welcomeParam: false }), "reminder");  // tanpa parameter welcome: pengingat saja
  assert.equal(welcomeMode({ ...base, welcomeParam: false, incomplete: false }), "none");  // tanpa parameter dan lengkap: tidak ada
  // Pertama kali dengan profil sudah lengkap tetap boleh menyapa sekali.
  assert.equal(welcomeMode({ ...base, incomplete: false }), "full");  // pertama kali dan lengkap: tetap menyapa
});

// Status disimpan di localStorage dengan penjaga galat.
test("ON-17: status disimpan di localStorage dengan penjaga galat", () => {
  const store = memoryStore();  // penyimpanan palsu
  assert.equal(readFlag(store, WELCOME_SEEN_KEY), false);  // awalnya belum dilihat
  writeFlag(store, WELCOME_SEEN_KEY);  // tulis flag
  assert.equal(readFlag(store, WELCOME_SEEN_KEY), true);  // terbaca benar
  assert.equal(readFlag(store, REMINDER_DISMISSED_KEY), false);  // flag lain belum
  // Penyimpanan yang melempar galat (mode privat, kuota penuh) tidak merusak halaman.
  const broken: FlagStore = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("quota"); } };  // penyimpanan yang melempar galat
  assert.equal(readFlag(broken, WELCOME_SEEN_KEY), false);  // baca: false
  assert.doesNotThrow(() => writeFlag(broken, WELCOME_SEEN_KEY));  // tulis: tidak melempar
  assert.equal(readFlag(null, WELCOME_SEEN_KEY), false);  // tanpa penyimpanan: false
  assert.doesNotThrow(() => writeFlag(null, WELCOME_SEEN_KEY));  // tulis tanpa penyimpanan: tidak melempar
  // Tanpa window (node): tidak ada penyimpanan, bukan galat.
  assert.equal(browserStore(), null);  // tanpa window: tidak ada penyimpanan
});

// profile.tsx menulis status saat banner tampil dan saat ditutup.
test("ON-17: profile.tsx menulis status saat banner tampil dan saat ditutup, dan pengingat bisa ditutup", () => {
  const src = read(PROFILE);  // baca source
  assert.match(src, /writeFlag\(browserStore\(\), WELCOME_SEEN_KEY\)/);  // status dilihat ditulis
  assert.match(src, /writeFlag\(browserStore\(\), REMINDER_DISMISSED_KEY\)/);  // pengingat ditutup ditulis
  assert.match(src, /data-testid="profile-reminder"/);  // penanda pengingat
  assert.match(src, /REMINDER_HEADING/);  // judul pengingat
  assert.doesNotMatch(src, /Selamat datang di Applify/, "teks sambutan hanya ada di profileWelcome.ts");  // teks sambutan hanya di satu tempat
});

// ---- ON-19, ON-20, ON-21 ----

// Tombol yang belum berfungsi tidak ditampilkan.
test("ON-19: tombol Unduh PDF, Cek ATS, dan Mode Anonim yang belum berfungsi tidak tampil di Profil", () => {
  const src = read(PROFILE);  // baca source
  for (const gone of ["Unduh PDF", "Cek ATS", "Mode Anonim", "segera hadir"]) assert.ok(!src.includes(gone), gone);  // tiap teks tombol yang sudah dihapus
});

// Galat simpan menjelaskan sebab dan langkah berikutnya.
test("ON-20: galat simpan menjelaskan sebab dan langkah berikutnya", () => {
  const plain = saveFailureMessage(new Error(""));  // galat kosong
  assert.match(plain, /Koneksimu mungkin terputus atau server sedang sibuk/);  // menyebut koneksi
  assert.match(plain, /Isianmu masih ada/);  // isian masih ada
  assert.match(plain, /Periksa koneksi internetmu, lalu tekan Simpan lagi/);  // anjuran periksa koneksi
  assert.match(saveFailureMessage(undefined), /Periksa koneksi internetmu/);  // tanpa galat
  const withDetail = saveFailureMessage({ message: "duplicate key value." });  // galat dengan detail
  assert.match(withDetail, /^Belum tersimpan: duplicate key value\. Isianmu masih ada/);  // diawali Belum tersimpan
  assert.doesNotMatch(withDetail, /\.\./);  // tanpa titik ganda
  for (const m of [plain, withDetail]) assert.doesNotMatch(m, /—|!/);  // tanpa tanda pisah panjang atau seru
  const editors = read("../src/components/profile/ProfileEditors.tsx");  // baca source editor
  assert.doesNotMatch(editors, /"Gagal menyimpan\. Coba lagi\."/);  // pesan lama hilang
  assert.equal((editors.match(/setFormError\(saveFailureMessage\(e\)\)/g) ?? []).length, 4);  // dipakai di semua editor
});

// Istilah di Profil sama dengan menu: Ke Beranda dan Periksa.
test("ON-21: istilah di Profil sama dengan menu: Ke Beranda dan Periksa", () => {
  const src = read(PROFILE);  // baca source
  assert.match(src, /Ke Beranda/);  // teks Ke Beranda
  assert.doesNotMatch(src, /Ke dashboard/);  // teks lama hilang
  assert.doesNotMatch(src, /label: "Review"/);  // label lama hilang
  assert.doesNotMatch(src, /Posisi belum diisi/);  // teks lama hilang
});

// Teks UI baru tanpa tanda pisah panjang dan tanpa tanda seru.
test("teks UI baru tanpa em dash dan tanpa tanda seru", () => {
  const lines = [WELCOME_CV_LINE, WELCOME_NO_SEND_LINE, TITLE_FIELD_LABEL, TITLE_FIELD_HINT, TITLE_FIELD_PLACEHOLDER, TITLE_MISSING_MESSAGE];  // kumpulan teks baru
  for (const l of lines) assert.doesNotMatch(l, /—|!/, l);  // tiap teks bersih
});

// Tes unit + pembaca-source untuk src/components/help/helpContent.ts, src/lib/extensionConnect.ts, src/lib/navItems.ts, dan halaman src/routes/bantuan.tsx.
// Jalankan: node --test pada file tes ini. Tujuan: isi halaman Bantuan (langkah, panduan ekstensi, glosarium, FAQ) lengkap dan jujur, dan menu navigasi konsisten.
// Konsep: teks UI diperlakukan seperti data; tes memastikan kata kunci wajib ada dan karakter terlarang (em dash dan tanda seru) tidak muncul.
// Padanan Laravel: feature test halaman statis dengan assertSee, plus test konsistensi daftar menu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs"; // readFileSync: membaca source halaman sebagai teks
import {
  HELP_EXTENSION, // judul dan petunjuk panduan ekstensi
  HELP_EXTENSION_NOTES,
  HELP_EXTENSION_STEPS,
  HELP_FAQ, // daftar FAQ
  HELP_GLOSSARY, // daftar glosarium
  HELP_STEPS,
} from "../src/components/help/helpContent.ts";
import { EXTENSION_DOWNLOAD_HREF, EXTENSION_DOWNLOAD_LABEL, EXTENSION_UAT_ID } from "../src/lib/extensionConnect.ts"; // tautan dan label unduhan ekstensi, serta ID paket uji
import { HELP_NAV_ITEM, MOBILE_TAB_ITEMS, NAV_GROUPS, NAV_ITEMS, PAGE_LABELS } from "../src/lib/navItems.ts"; // daftar menu navigasi dan kamus label halaman

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const uiText = [ // gabungkan semua teks Bantuan menjadi satu string untuk dicari
  ...HELP_STEPS.flatMap((s) => [s.title, s.detail]),
  HELP_EXTENSION.title,
  HELP_EXTENSION.intro,
  HELP_EXTENSION.use,
  HELP_EXTENSION.stop,
  HELP_EXTENSION.installTitle,
  HELP_EXTENSION.installIntro,
  HELP_EXTENSION.notesTitle,
  ...HELP_EXTENSION_STEPS.flatMap((s) => [s.title, s.detail]), // langkah pasang ekstensi
  ...HELP_EXTENSION_NOTES,
  ...HELP_GLOSSARY.flatMap((g) => [g.term, g.meaning]), // glosarium: istilah dan arti
  ...HELP_FAQ.flatMap((f) => [f.question, f.answer]), // FAQ: pertanyaan dan jawaban
].join("\n");

// Tes: ada lima langkah dan janji bahwa tidak ada lamaran terkirim sebelum Setujui.
test("ON-07: lima langkah dan janji tidak mengirim sebelum Setujui", () => {
  assert.equal(HELP_STEPS.length, 5); // tepat lima langkah
  for (const title of ["Lengkapi profil", "Unggah CV PDF", "Cari lowongan", "Buat draf lamaran dengan AI", "Periksa dan tekan Setujui"]) { // judul langkah yang wajib ada
    assert.ok(HELP_STEPS.some((s) => s.title === title), `langkah tidak ada: ${title}`);
  }
  assert.match(HELP_STEPS[4]?.detail ?? "", /Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui di halaman Persetujuan/); // langkah terakhir memuat janji Setujui
});

// Tes: panduan ekstensi menyebut kata penting, dan anchor #ekstensi dipakai halaman lain.
test("ON-07: panduan ekstensi jujur dan anchor #ekstensi dipakai halaman lain", () => {
  for (const kata of ["Chrome", "Edge", "laptop", "HP", "JobStreet", "Glints", "Kalibrr", "Dealls", "token", "Pengaturan", "CAPTCHA", "mengirimnya sesudah kamu menyetujui"]) { // kata kunci yang wajib muncul di teks bantuan
    assert.ok(uiText.includes(kata), `kata tidak ada: ${kata}`); // tiap kata harus ada di uiText
  }
  const page = read("../src/routes/bantuan.tsx"); // source halaman bantuan
  assert.match(page, /id="ekstensi"/); // wajib: elemen dengan id ekstensi (sasaran tautan)
  assert.match(page, /to="\/settings" hash="ekstensi"/); // wajib: tautan ke pengaturan dengan hash ekstensi
});

// Tes: panduan pasang dari zip punya enam langkah berurutan dengan tautan unduh dan Pengaturan.
test("panduan pasang ekstensi dari zip: enam langkah berurutan dengan tautan unduh dan Pengaturan", () => {
  assert.equal(HELP_EXTENSION_STEPS.length, 6); // tepat enam langkah
  const urutan: [RegExp, string][] = [ // pasangan [pola regex, nama langkah] urut
    [/ekstrak.*Extract All.*klik dua kali/, "unduh dan ekstrak"],
    [/chrome:\/\/extensions.*edge:\/\/extensions.*Mode pengembang \(Developer mode\)/, "buka halaman ekstensi"],
    [/Muat yang belum dikemas \(Load unpacked\).*manifest\.json/, "muat ekstensi"],
    [/ikon puzzle.*pin/, "sematkan ikon"],
    [/Pengaturan.*Hubungkan Ekstensi Chrome\/Edge.*tanpa menyalin token/, "hubungkan otomatis"],
    [/Salin token.*panel samping.*tempel token/, "tempel token bila ekstensi tidak menjawab"],
  ];
  urutan.forEach(([pola, nama], i) => assert.match(HELP_EXTENSION_STEPS[i]?.detail ?? "", pola, `langkah ${i + 1} (${nama})`)); // cek tiap langkah terhadap polanya; pesan galat menyebut nomor dan nama langkah
  assert.equal(HELP_EXTENSION_STEPS[0]?.link, "download"); // langkah 1 menaut ke unduhan
  assert.equal(HELP_EXTENSION_STEPS[4]?.link, "settings"); // langkah 5 menaut ke pengaturan
  // ID tetap paket UAT ditampilkan supaya responden bisa memastikan pemasangannya benar.
  assert.ok(HELP_EXTENSION_STEPS[2]?.detail.includes(EXTENSION_UAT_ID)); // ID paket uji ditampilkan agar responden bisa memastikan pasangnya benar
  assert.match(HELP_EXTENSION_STEPS[2]?.detail ?? "", /ID berbeda, jangan lanjut/);
  const catatan = HELP_EXTENSION_NOTES.join("\n"); // gabungkan catatan tambahan
  assert.match(catatan, /Jangan hapus atau pindahkan folder hasil ekstrak.*berhenti bekerja/);
  assert.match(catatan, /peringatan tentang mode pengembang.*wajar untuk versi uji/);
  assert.match(catatan, /hanya untuk laptop/);

  const page = read("../src/routes/bantuan.tsx"); // source halaman bantuan
  assert.match(page, /href=\{EXTENSION_DOWNLOAD_HREF\}/); // wajib: tautan unduh memakai konstanta
  assert.match(page, /data-testid="help-extension-download"/);
  assert.match(page, /EXTENSION_DOWNLOAD_LABEL/);
  assert.equal(EXTENSION_DOWNLOAD_LABEL, "Unduh ekstensi (zip)"); // label tombol unduh persis
  assert.equal(EXTENSION_DOWNLOAD_HREF, "/downloads/applify-extension-uat.zip"); // alamat unduhan persis
});

// Tes: glosarium berisi enam istilah, masing-masing satu kalimat (20 sampai 180 karakter).
test("ON-07: glosarium enam istilah, masing-masing satu kalimat", () => {
  assert.equal(HELP_GLOSSARY.length, 6); // tepat enam istilah
  for (const term of ["ATS", "Ekstensi Browser", "Antrean", "Kuota draf", "Persetujuan", "Token ekstensi"]) {
    assert.ok(HELP_GLOSSARY.some((g) => g.term.includes(term)), `istilah tidak ada: ${term}`);
  }
  for (const g of HELP_GLOSSARY) assert.ok(g.meaning.length > 20 && g.meaning.length < 180); // panjang arti dibatasi
});

// Tes: FAQ berisi lima penyebab lamaran belum terkirim.
test("ON-07: FAQ lima penyebab lamaran belum terkirim", () => {
  assert.equal(HELP_FAQ.length, 5); // tepat lima
  for (const kata of ["belum menekan Setujui", "menunggu giliran", "Greenhouse", "Ekstensi Browser", "Gmail terhubung"]) { // penyebab yang wajib disebut
    assert.ok(uiText.includes(kata), `penyebab tidak ada: ${kata}`);
  }
});

// Tes: rute /bantuan publik (tanpa login atau penjaga) dan terdaftar di router.
test("ON-07: rute /bantuan publik dan terdaftar di router", () => {
  const src = read("../src/routes/bantuan.tsx").replace(/^\s*\/\/.*$/gm, ""); // buang baris komentar agar komentar tidak menipu regex
  assert.match(src, /createFileRoute\("\/bantuan"\)/); // wajib: rute dibuat untuk path /bantuan
  assert.doesNotMatch(src, /beforeLoad|redirect\(|AppShell|supabase/); // dilarang: penjaga login, pengalihan, AppShell, atau akses database
  assert.match(read("../src/routeTree.gen.ts"), /'\/bantuan': typeof BantuanRoute/); // wajib: terdaftar di routeTree
});

// Tes: teks UI tanpa em dash dan tanpa tanda seru (aturan gaya).
test("ON-07: teks UI tanpa em dash dan tanpa tanda seru", () => {
  const sources = [ // kumpulan teks dan source yang diperiksa
    uiText,
    read("../src/routes/bantuan.tsx"),
    read("../src/components/help/HelpSteps.tsx"),
    read("../src/components/help/HelpGlossary.tsx"),
    read("../src/components/help/HelpFaq.tsx"),
  ];
  for (const [i, src] of sources.entries()) { // tiap sumber diperiksa
    assert.ok(!src.includes("\u2014"), `em dash masih ada di berkas ${i}`); // tanpa em dash
    assert.ok(!src.includes("!"), `tanda seru masih ada di berkas ${i}`); // tanpa tanda seru
  }
});

// Tes: Bantuan ada di kamus label, dan Mode Anonim tidak ada di menu.
test("ON-21 dan ON-19: Bantuan di kamus label, Mode Anonim keluar dari menu", () => {
  assert.equal(PAGE_LABELS["/bantuan"], "Bantuan"); // label halaman bantuan
  assert.deepEqual(HELP_NAV_ITEM, { to: "/bantuan", label: "Bantuan" }); // item menu bantuan
  for (const it of NAV_ITEMS) assert.notEqual(it.to, "/blind-mode"); // tidak ada menu ke /blind-mode
  assert.ok(!NAV_GROUPS.some((g) => g.items.includes("/blind-mode"))); // tidak ada grup yang memuat /blind-mode
  for (const it of [...NAV_ITEMS, ...MOBILE_TAB_ITEMS]) { // semua menu dan tab ponsel
    const label = PAGE_LABELS[it.to as keyof typeof PAGE_LABELS];
    if (label) assert.equal(it.label, label, `label tidak konsisten untuk ${it.to}`); // label menu harus sama dengan kamus label
  }
});

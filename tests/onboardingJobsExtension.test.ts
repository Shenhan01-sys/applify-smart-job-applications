// Tes unit + pembaca-source untuk src/lib/extensionConnect.ts, applyChannel.ts, jobFilters.ts, emailApply.ts, serta halaman jobs, settings, dan komponen kartu ekstensi.
// Jalankan: node --test pada file tes ini. Tujuan: panduan ekstensi tampil konsisten (khusus laptop, tautan ke Bantuan), banner ekstensi bisa ditutup, dan pesan galat tidak memakai kalimat cadangan polos.
// Padanan Laravel: gabungan unit test helper teks, test persistensi preferensi (localStorage dipalsukan), dan arch test pada Blade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyJobChannel } from "../src/lib/applyChannel.ts"; // pengklasifikasi kanal lamaran (alasan kanal ditulis ke kartu lowongan)
import {
  EXTENSION_GUIDE_HREF, // tautan panduan ekstensi
  EXTENSION_GUIDE_LINK_LABEL,
  EXTENSION_INSTALL_STEPS, // langkah pasang ekstensi
  EXTENSION_LAPTOP_ONLY_NOTE,
  EXTENSION_TOKEN_PASTE_WARNING, // peringatan menempel token
} from "../src/lib/extensionConnect.ts";
import {
  EXTENSION_BANNER_DISMISSED_KEY, // kunci penyimpanan penanda banner ditutup
  SCANNER_BUTTON_LABEL, // label tombol pemindai lowongan
  dismissExtensionBanner,
  isExtensionBannerDismissed,
  isTestListingQuery, // cek apakah banner sudah ditutup
  jobsEmptyState,
  matchesJobSearch, // pencarian manual untuk lowongan uji
} from "../src/lib/jobFilters.ts";
import { describeQueueError } from "../src/lib/emailApply.ts"; // pembuat pesan galat antrean lamaran

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const stripComments = (src: string) => // helper stripComments: buang komentar JSX, blok, dan baris agar regex hanya melihat kode yang tampil
  src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "") // buang komentar JSX
    .replace(/\/\*[\s\S]*?\*\//g, "") // buang komentar blok
    .replace(/^\s*\/\/.*$/gm, ""); // buang komentar satu baris

// Tes: panduan ekstensi punya tautan nyata ke /bantuan#ekstensi, anchor di Pengaturan, dan keterangan khusus laptop.
test("ON-05: panduan ekstensi punya tautan nyata /bantuan#ekstensi, anchor #ekstensi di Pengaturan, dan keterangan khusus laptop", () => {
  assert.equal(EXTENSION_GUIDE_HREF, "/bantuan#ekstensi"); // tautan panduan persis
  assert.ok(EXTENSION_GUIDE_LINK_LABEL.length > 0);
  assert.match(EXTENSION_LAPTOP_ONLY_NOTE, /khusus laptop \(Chrome atau Edge\)/);
  assert.match(EXTENSION_LAPTOP_ONLY_NOTE, /tidak bisa dipasang di HP/i); // keterangan: tidak bisa dipasang di HP
  assert.match(EXTENSION_TOKEN_PASTE_WARNING, /khusus laptop \(Chrome atau Edge\)/);
  assert.doesNotMatch(EXTENSION_INSTALL_STEPS.join("\n"), /lihat panduan/i); // langkah pasang tidak menyuruh 'lihat panduan' (harus lengkap)

  const settings = read("../src/routes/settings.tsx"); // source halaman pengaturan
  assert.match(settings, /<Card\s+id="ekstensi"/); // wajib: kartu dengan id ekstensi (sasaran tautan)
  assert.match(settings, /Khusus laptop \(Chrome atau Edge\), tidak bisa dipasang di HP/);

  const extCard = read("../src/components/ExtensionConnectCard.tsx"); // source kartu koneksi ekstensi
  assert.match(extCard, /href=\{EXTENSION_GUIDE_HREF\}/); // wajib: tautan ke panduan
  assert.match(extCard, /khusus laptop \(Chrome atau Edge\)/);
  assert.match(extCard, /tidak bisa dipasang di HP/);
  assert.match(extCard, /ekstensi mengisi formulir di tabmu lalu mengirimnya/); // wajib: kalimat cara kerja ekstensi
  assert.match(extCard, /kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi/);
});

// Tes: alasan kanal di applyChannel mengikuti perilaku nyata, tanpa jargon ATS publik atau penanda uji.
test("ON-05: alasan kanal di applyChannel mengikuti perilaku nyata tanpa jargon ATS publik atau [UJI]", () => {
  const ats = classifyJobChannel({ platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }); // situs Greenhouse
  assert.match(ats.reason, /Situs karier perusahaan/); // alasan menyebut situs karier perusahaan
  assert.match(ats.reason, /Agen server mengisi dan mengirimnya setelah kamu menekan Setujui/);

  const email = classifyJobChannel({ platform_source: "dealls", external_url: "https://dealls.com/loker/1", description: "Kirim ke hr@acme.id" }); // lowongan dengan email rekruter
  assert.match(email.reason, /Gmail kamu setelah kamu menekan Setujui/); // alasan menyebut Gmail setelah Setujui

  const portal = classifyJobChannel({ platform_source: "jobstreet", external_url: "https://id.jobstreet.com/id/job/1" }); // portal JobStreet
  assert.match(portal.reason, /khusus laptop \(Chrome atau Edge/);
  assert.match(portal.reason, /tidak bisa dipasang di HP/); // alasan menyebut tidak bisa dipasang di HP
  assert.match(portal.reason, /Ekstensi mengisi formulir lalu mengirimnya sesudah kamu menyetujui/); // alasan menjelaskan peran ekstensi
  assert.match(portal.reason, /kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi/);

  // REQ-059: Teamtailor kini ATS publik; Pinpoint contoh situs ATS yang hanya diisi ekstensi.
  const webExt = classifyJobChannel({ platform_source: "other", external_url: "https://acme.pinpointhq.com/en/postings/6fc547ee-7139-41eb-92c8-add28d89e8c5" }); // situs ATS yang hanya diisi ekstensi
  assert.match(webExt.reason, /khusus laptop \(Chrome atau Edge/); // alasan menyebut khusus laptop

  const webManual = classifyJobChannel({ platform_source: "other", external_url: "https://karier.contoh.id/loker/1" }); // situs karier biasa
  assert.equal(webManual.extensionSupported, false); // ekstensi tidak didukung
  assert.match(webManual.reason, /lamar manual/); // alasan menyebut lamar manual

  for (const r of [ats.reason, email.reason, portal.reason, webExt.reason, webManual.reason]) { // semua alasan harus bebas penanda uji, jargon, em dash, dan tanda seru
    assert.doesNotMatch(r, /\[UJI\]|ATS publik|—|!/);
  }
});

// Tes: status tutup banner ekstensi disimpan dan dibaca dengan try/catch yang aman.
test("ON-13: simpan dan baca status tutup banner ekstensi dengan try/catch yang aman", () => {
  const store = new Map<string, string>(); // penyimpanan palsu berbasis Map
  const memoryStorage = { // objek mirip localStorage
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
  assert.equal(isExtensionBannerDismissed(memoryStorage), false); // awalnya belum ditutup
  assert.equal(dismissExtensionBanner(memoryStorage), true); // menutup berhasil
  assert.equal(store.get(EXTENSION_BANNER_DISMISSED_KEY), "1"); // nilai '1' tersimpan di kunci yang benar
  assert.equal(isExtensionBannerDismissed(memoryStorage), true);

  const throwingStorage = { // penyimpanan yang melempar galat (mode privat)
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(isExtensionBannerDismissed(throwingStorage), false); // galat saat membaca: dianggap belum ditutup
  assert.equal(dismissExtensionBanner(throwingStorage), false); // galat saat menulis: dilaporkan gagal
  assert.equal(isExtensionBannerDismissed(null), false); // tanpa penyimpanan: belum ditutup
  assert.equal(dismissExtensionBanner(null), false);
});

// Tes: halaman Lowongan menyembunyikan penanda uji dan istilah ATS publik, sementara pencarian manual penanda uji tetap jalan.
test("ON-13: halaman Lowongan menyembunyikan [UJI] dan ATS publik dari pengguna biasa, sementara pencarian manual [UJI] tetap jalan", () => {
  const jobsSrc = stripComments(read("../src/routes/jobs.tsx")); // source jobs tanpa komentar
  assert.doesNotMatch(jobsSrc, /\[UJI\]|ATS publik/); // dilarang: penanda uji dan istilah ATS publik di teks tampil
  assert.match(jobsSrc, /!loading && !hideStaleList && hasPortalJobs && !extensionBannerDismissed/); // wajib: banner tampil hanya bila ada lowongan portal dan belum ditutup
  assert.match(jobsSrc, /data-testid="jobs-extension-banner"/); // wajib: penanda testid banner
  assert.match(jobsSrc, /aria-label="Tutup panduan ekstensi"/);
  assert.match(jobsSrc, /to="\/settings"[\s\S]*?hash="ekstensi"/);
  assert.match(jobsSrc, /href=\{EXTENSION_GUIDE_HREF\}/);

  // Pencarian manual [UJI] oleh peneliti/penguji tetap berfungsi di jobFilters.ts.
  assert.equal(isTestListingQuery("[UJI]"), true); // pencarian '[UJI]' dikenali
  assert.equal(matchesJobSearch({ title: "[UJI] Staf Uji Coba", company: "Applify", location: "Yogyakarta" }, "[UJI]"), true); // lowongan uji cocok dengan pencarian itu
});

// Tes: tidak ada pesan galat cadangan polos 'Gagal ...' pada berkas yang ditugaskan.
test("ON-20: tidak ada pesan galat cadangan polos 'Gagal ...' pada berkas yang ditugaskan", () => {
  const files = [ // lima berkas yang diperiksa
    "../src/components/ExtensionConnectCard.tsx",
    "../src/components/EmailApplyPanel.tsx",
    "../src/components/LockedClaimBanner.tsx",
    "../src/components/NotificationSettingsCard.tsx",
    "../src/lib/emailApply.ts",
  ];
  for (const rel of files) { // tiap berkas dibaca tanpa komentar
    const visible = stripComments(read(rel)); // dilarang: fallback 'Gagal' pada describeApiError
    assert.doesNotMatch(visible, /describeApiError\([^,]+,\s*["']Gagal\b/, `${rel} masih memakai fallback 'Gagal ...'`); // dilarang: fallback 'Gagal' pada pembersih galat klaim
    assert.doesNotMatch(visible, /classifyClaimResolveError\([^,]+,\s*["']Gagal\b/, `${rel} masih memakai fallback 'Gagal ...'`);
  }

  const queueErr = describeQueueError(new Error("boom")); // pesan galat antrean dari Error biasa
  assert.match(queueErr, /Periksa koneksi internetmu/); // menyuruh periksa koneksi
  assert.match(queueErr, /tidak hilang/);
  assert.doesNotMatch(queueErr, /^Gagal |—|!/); // tidak diawali 'Gagal', tanpa em dash atau tanda seru
});

// Tes: judul halaman Lowongan dan keadaan kosong konsisten dengan nama tombol pemindai.
test("ON-21: judul halaman Lowongan dan empty state konsisten dengan nama tombol pemindai", () => {
  const jobsSrc = stripComments(read("../src/routes/jobs.tsx")); // source jobs tanpa komentar
  assert.match(jobsSrc, /<h1[^>]*>Lowongan<\/h1>/); // wajib: judul h1 'Lowongan'
  assert.doesNotMatch(jobsSrc, /Cari lowongan sekarang/);
  assert.match(jobsSrc, /\{SCANNER_BUTTON_LABEL\}/); // wajib: memakai label tombol dari konstanta

  const empty = jobsEmptyState({ // keadaan kosong dengan filter 'semua' dan nol lowongan
    filter: "all",
    searchQuery: "",
    loadedCount: 0,
    savedCount: 0,
    savedLoadFailed: false,
    profileHasSkills: true,
    skillsError: "",
    scoredCount: 0,
    topScore: null,
  });
  assert.doesNotMatch(empty.text, /tombol biru/i); // tidak menyebut 'tombol biru'
  assert.ok(empty.text.includes(SCANNER_BUTTON_LABEL)); // menyebut label tombol pemindai
  assert.doesNotMatch(empty.text, /—|!/);
});

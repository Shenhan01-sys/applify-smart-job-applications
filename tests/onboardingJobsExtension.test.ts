// Tes unit + pembaca-source untuk src/lib/extensionConnect.ts, applyChannel.ts, jobFilters.ts, emailApply.ts, serta halaman jobs, settings, dan komponen kartu ekstensi.
// Jenis tes: gabungan unit test fungsi murni (teks panduan, klasifikasi kanal, persistensi localStorage dengan try/catch, filter pencarian, empty state) dan tes pembaca teks source (memastikan teks tampil bebas jargon internal).
// Jalankan: `node --test tests/onboardingJobsExtension.test.ts`. Tujuan: panduan ekstensi tampil konsisten (khusus laptop, tautan ke Bantuan), banner ekstensi bisa ditutup aman meski storage gagal, dan pesan galat tidak memakai kalimat cadangan polos.
// Perbandingan Laravel (Applify tidak memakai PHP): setara gabungan unit test PHPUnit/Pest untuk helper teks, uji preferensi dengan storage tiruan, dan pengecekan teks template Blade.
import { test } from "node:test"; // runner tes bawaan Node.js (mirip Pest/PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import assert from "node:assert/strict"; // modul asersi ketat tanpa koersi tipe (setara assertSame di PHPUnit; perbandingan Laravel, Applify tidak memakai PHP)
import { readFileSync } from "node:fs"; // membaca isi file source React sebagai teks untuk verifikasi wiring tampilan
import { classifyJobChannel } from "../src/lib/applyChannel.ts"; // pengklasifikasi kanal lamaran beserta alasan kanalnya di kartu lowongan
import {
  EXTENSION_GUIDE_HREF, // tautan resmi ke bagian ekstensi di halaman Bantuan
  EXTENSION_GUIDE_LINK_LABEL, // label tombol/tautan panduan ekstensi
  EXTENSION_INSTALL_STEPS, // daftar langkah pemasangan ekstensi
  EXTENSION_LAPTOP_ONLY_NOTE, // catatan bahwa ekstensi khusus laptop dan tidak bisa di HP
  EXTENSION_TOKEN_PASTE_WARNING, // peringatan saat menempel token ekstensi secara manual
} from "../src/lib/extensionConnect.ts"; // konstanta teks panduan pemasangan ekstensi
import {
  EXTENSION_BANNER_DISMISSED_KEY, // kunci localStorage untuk menyimpan status tutup banner ekstensi
  SCANNER_BUTTON_LABEL, // label tombol pemindai lowongan baru
  dismissExtensionBanner, // penyimpan status banner ditutup (dilindungi try/catch)
  isExtensionBannerDismissed, // pembaca status apakah banner ekstensi sudah ditutup
  isTestListingQuery, // pendeteksi pencarian manual khusus lowongan uji
  jobsEmptyState, // penyusun pesan keadaan kosong halaman Lowongan
  matchesJobSearch, // pencocok kata kunci pencarian terhadap data lowongan
} from "../src/lib/jobFilters.ts"; // utilitas penyaringan dan state UI halaman Lowongan
import { describeQueueError } from "../src/lib/emailApply.ts"; // penerjemah error antrean lamaran menjadi kalimat Indonesia ramah pengguna

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper baca file relatif terhadap direktori file tes ini
const stripComments = (src: string) => // helper pembersih komentar JSX, blok, dan baris agar regex hanya memeriksa kode/teks yang tampil ke pengguna
  src
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "") // buang komentar JSX `{/* ... */}`
    .replace(/\/\*[\s\S]*?\*\//g, "") // buang komentar blok `/* ... */`
    .replace(/^\s*\/\/.*$/gm, ""); // buang komentar satu baris `// ...`

// Menjamin: panduan ekstensi memiliki tautan nyata ke `/bantuan#ekstensi`, anchor `#ekstensi` terpasang di halaman Pengaturan, dan seluruh keterangan tegas menyatakan ekstensi khusus laptop (Chrome/Edge) serta tidak bisa dipasang di HP.
// Kenapa penting: mencegah pengguna ponsel membuang waktu mencari cara memasang ekstensi browser dan memastikan setiap tautan panduan menuju halaman yang benar-benar ada.
// Input: konstanta teks dari `extensionConnect.ts` serta isi source `src/routes/settings.tsx` dan `src/components/ExtensionConnectCard.tsx`.
// Harapan: tautan, anchor `#ekstensi`, catatan khusus laptop/bukan HP, dan langkah pasang yang utuh tanpa kalimat menggantung "lihat panduan" semuanya hadir.
test("ON-05: panduan ekstensi punya tautan nyata /bantuan#ekstensi, anchor #ekstensi di Pengaturan, dan keterangan khusus laptop", () => {
  assert.equal(EXTENSION_GUIDE_HREF, "/bantuan#ekstensi"); // memastikan tautan panduan mengarah persis ke bagian #ekstensi di /bantuan
  assert.ok(EXTENSION_GUIDE_LINK_LABEL.length > 0); // memastikan teks label tautan panduan tidak kosong
  assert.match(EXTENSION_LAPTOP_ONLY_NOTE, /khusus laptop \(Chrome atau Edge\)/); // memastikan catatan menyebut syarat laptop Chrome atau Edge
  assert.match(EXTENSION_LAPTOP_ONLY_NOTE, /tidak bisa dipasang di HP/i); // memastikan catatan eksplisit melarang ekspektasi pasang di HP
  assert.match(EXTENSION_TOKEN_PASTE_WARNING, /khusus laptop \(Chrome atau Edge\)/); // memastikan peringatan tempel token juga konsisten menyebut laptop
  assert.doesNotMatch(EXTENSION_INSTALL_STEPS.join("\n"), /lihat panduan/i); // memastikan langkah pasang sudah lengkap berdiri sendiri tanpa menyuruh "lihat panduan"

  const settings = read("../src/routes/settings.tsx"); // baca teks halaman Pengaturan
  assert.match(settings, /<Card\s+id="ekstensi"/); // memastikan kartu ekstensi memasang id="ekstensi" sebagai tujuan anchor link
  assert.match(settings, /Khusus laptop \(Chrome atau Edge\), tidak bisa dipasang di HP/); // memastikan penjelasan khusus laptop tampil di halaman Pengaturan

  const extCard = read("../src/components/ExtensionConnectCard.tsx"); // baca teks komponen kartu koneksi ekstensi
  assert.match(extCard, /href=\{EXTENSION_GUIDE_HREF\}/); // memastikan kartu memakai konstanta tautan panduan yang sama
  assert.match(extCard, /khusus laptop \(Chrome atau Edge\)/); // memastikan kartu menyebut khusus laptop Chrome/Edge
  assert.match(extCard, /tidak bisa dipasang di HP/); // memastikan kartu juga memperjelas tidak bisa dipasang di HP
  assert.match(extCard, /ekstensi mengisi formulir di tabmu lalu mengirimnya/); // memastikan cara kerja ekstensi dijelaskan sesuai perilaku nyata
  assert.match(extCard, /kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi/); // memastikan langkah jika ada kendala/captcha dijelaskan jujur
});

// Menjamin: alasan kanal lamaran dari `classifyJobChannel` menjelaskan alur nyata (agen server, Gmail, ekstensi laptop, atau lamar manual) dalam bahasa biasa tanpa jargon internal atau tanda baca berlebihan.
// Kenapa penting: menjaga bahasa antarmuka Applify tetap jujur, mudah dipahami pencari kerja awam, dan bebas istilah teknis internal seperti "ATS publik" atau penanda uji.
// Input: lima fixture lowongan mewakili Greenhouse (agen server), Dealls dengan email HR (Gmail), JobStreet (ekstensi portal), Pinpoint (ekstensi situs ATS), dan situs karier biasa (manual).
// Harapan: tiap kanal menghasilkan penjelasan akurat dan tidak ada satupun alasan yang mengandung penanda uji, "ATS publik", em dash, atau tanda seru.
test("ON-05: alasan kanal di applyChannel mengikuti perilaku nyata tanpa jargon ATS publik atau [UJI]", () => {
  const ats = classifyJobChannel({ platform_source: "greenhouse", external_url: "https://boards.greenhouse.io/acme/jobs/1" }); // fixture lowongan Greenhouse (jalur agen server)
  assert.match(ats.reason, /Situs karier perusahaan/); // memastikan istilah ramah "Situs karier perusahaan" dipakai menggantikan jargon teknis
  assert.match(ats.reason, /Agen server mengisi dan mengirimnya setelah kamu menekan Setujui/); // memastikan alur agen server sesudah persetujuan dijelaskan akurat

  const email = classifyJobChannel({ platform_source: "dealls", external_url: "https://dealls.com/loker/1", description: "Kirim ke hr@acme.id" }); // fixture lowongan beremail HR di deskripsi
  assert.match(email.reason, /Gmail kamu setelah kamu menekan Setujui/); // memastikan pengiriman lewat Gmail pengguna sesudah Setujui dijelaskan

  const portal = classifyJobChannel({ platform_source: "jobstreet", external_url: "https://id.jobstreet.com/id/job/1" }); // fixture portal kerja JobStreet (jalur ekstensi)
  assert.match(portal.reason, /khusus laptop \(Chrome atau Edge/); // memastikan syarat laptop Chrome/Edge dicantumkan pada kanal ekstensi
  assert.match(portal.reason, /tidak bisa dipasang di HP/); // memastikan batasan HP disebut pada alasan kanal portal
  assert.match(portal.reason, /Ekstensi mengisi formulir lalu mengirimnya sesudah kamu menyetujui/); // memastikan alur pengisian dan kirim oleh ekstensi dijelaskan tepat
  assert.match(portal.reason, /kamu menyelesaikannya lalu menekan Kirim Sekarang di panel ekstensi/); // memastikan tindakan pengguna saat ekstensi butuh bantuan dijelaskan

  // REQ-059: Teamtailor kini ATS publik; Pinpoint contoh situs ATS yang hanya diisi ekstensi.
  const webExt = classifyJobChannel({ platform_source: "other", external_url: "https://acme.pinpointhq.com/en/postings/6fc547ee-7139-41eb-92c8-add28d89e8c5" }); // fixture situs ATS khusus ekstensi
  assert.match(webExt.reason, /khusus laptop \(Chrome atau Edge/); // memastikan situs ATS berbasis ekstensi juga mencantumkan catatan laptop

  const webManual = classifyJobChannel({ platform_source: "other", external_url: "https://karier.contoh.id/loker/1" }); // fixture situs karier kustom yang belum diotomatisasi
  assert.equal(webManual.extensionSupported, false); // memastikan situs karier generik tidak diklaim didukung ekstensi
  assert.match(webManual.reason, /lamar manual/); // memastikan alasan secara jujur mengarahkan ke lamar manual

  for (const r of [ats.reason, email.reason, portal.reason, webExt.reason, webManual.reason]) { // periksa konsistensi gaya bahasa semua kanal
    assert.doesNotMatch(r, /\[UJI\]|ATS publik|—|!/); // memastikan tidak ada penanda uji, jargon internal, em dash, atau tanda seru
  }
});

// Menjamin: penyimpanan dan pembacaan status penutupan banner ekstensi memakai `localStorage` dengan pelindung `try/catch`, sehingga mode privat browser atau penyimpanan penuh tidak melempar error.
// Kenapa penting: pada mode incognito atau browser ketat, akses `localStorage` sering melempar `SecurityError` atau `QuotaExceededError`; tanpa `try/catch`, seluruh halaman Lowongan bisa crash.
// Input: mock `memoryStorage` berbasis `Map` (meniru `localStorage` normal), mock `throwingStorage` (meniru browser yang melempar error), dan `null` (lingkungan SSR/tanpa window).
// Harapan: penyimpanan normal menyimpan `"1"` dan terbaca `true`; penyimpanan bermasalah atau `null` ditangani halus mengembalikan `false` tanpa crash.
test("ON-13: simpan dan baca status tutup banner ekstensi dengan try/catch yang aman", () => {
  // Mock localStorage normal di memori memakai Map (dipalsukan agar tes berjalan di Node tanpa browser DOM).
  const store = new Map<string, string>(); // penyimpanan kunci-nilai tiruan
  const memoryStorage = { // objek antarmuka minimal localStorage (getItem/setItem)
    getItem: (k: string) => store.get(k) ?? null, // kembalikan nilai tersimpan atau null
    setItem: (k: string, v: string) => { // simpan pasangan kunci-nilai ke Map
      store.set(k, v); // catat nilai
    },
  };
  assert.equal(isExtensionBannerDismissed(memoryStorage), false); // memastikan status awal sebelum ditutup adalah false
  assert.equal(dismissExtensionBanner(memoryStorage), true); // memastikan aksi menutup banner berhasil menyimpan status
  assert.equal(store.get(EXTENSION_BANNER_DISMISSED_KEY), "1"); // memastikan penanda disimpan dengan kunci resmi bernilai "1"
  assert.equal(isExtensionBannerDismissed(memoryStorage), true); // memastikan pembacaan ulang sesudah ditutup mengembalikan true

  // Mock localStorage rusak untuk menguji cabang catch pada SecurityError / QuotaExceededError.
  const throwingStorage = { // simulasi browser mode privat atau kuota storage penuh
    getItem: () => { // lempar error saat membaca storage
      throw new Error("SecurityError"); // galat izin keamanan browser
    },
    setItem: () => { // lempar error saat menulis storage
      throw new Error("QuotaExceededError"); // galat kuota penuh
    },
  };
  assert.equal(isExtensionBannerDismissed(throwingStorage), false); // memastikan galat baca ditelan try/catch dan jatuh ke false
  assert.equal(dismissExtensionBanner(throwingStorage), false); // memastikan galat tulis ditelan try/catch dan melaporkan false
  assert.equal(isExtensionBannerDismissed(null), false); // memastikan storage null (tanpa browser) aman dan mengembalikan false
  assert.equal(dismissExtensionBanner(null), false); // memastikan dismiss pada storage null aman tanpa melempar error
});

// Menjamin: halaman Lowongan (`jobs.tsx`) menyembunyikan penanda uji dan jargon "ATS publik" dari teks tampil, merender banner ekstensi dengan syarat tepat beserta tombol tutup aksesibel, sementara pencarian manual lowongan uji di `jobFilters.ts` tetap berfungsi.
// Kenapa penting: menjaga tampilan pengguna akhir tetap bersih dari teks uji coba internal tanpa memutus kemampuan peneliti mencari lowongan uji saat pengujian.
// Input: source `src/routes/jobs.tsx` yang sudah dibersihkan komentarnya, serta uji fungsi `isTestListingQuery` dan `matchesJobSearch`.
// Harapan: teks tampil bebas penanda uji/ATS publik, banner & tautannya terpasang benar, dan query `[UJI]` tetap dikenali oleh fungsi filter.
test("ON-13: halaman Lowongan menyembunyikan [UJI] dan ATS publik dari pengguna biasa, sementara pencarian manual [UJI] tetap jalan", () => {
  const jobsSrc = stripComments(read("../src/routes/jobs.tsx")); // baca kode tampil halaman Lowongan tanpa komentar
  assert.doesNotMatch(jobsSrc, /\[UJI\]|ATS publik/); // memastikan penanda uji dan jargon ATS publik tidak muncul di kode tampil pengguna
  assert.match(jobsSrc, /!loading && !hideStaleList && hasPortalJobs && !extensionBannerDismissed/); // memastikan banner ekstensi hanya muncul bila ada lowongan portal dan belum ditutup
  assert.match(jobsSrc, /data-testid="jobs-extension-banner"/); // memastikan banner memiliki testid stabil untuk pengujian E2E
  assert.match(jobsSrc, /aria-label="Tutup panduan ekstensi"/); // memastikan tombol tutup banner memiliki label aksesibilitas screen reader
  assert.match(jobsSrc, /to="\/settings"[\s\S]*?hash="ekstensi"/); // memastikan tautan di banner mengarah langsung ke /settings#ekstensi
  assert.match(jobsSrc, /href=\{EXTENSION_GUIDE_HREF\}/); // memastikan banner juga menyediakan tautan ke halaman panduan lengkap

  // Pencarian manual [UJI] oleh peneliti/penguji tetap berfungsi di jobFilters.ts.
  assert.equal(isTestListingQuery("[UJI]"), true); // memastikan kata kunci pencarian lowongan uji tetap dikenali oleh helper filter
  assert.equal(matchesJobSearch({ title: "[UJI] Staf Uji Coba", company: "Applify", location: "Yogyakarta" }, "[UJI]"), true); // memastikan lowongan uji tetap cocok bila dicari secara eksplisit
});

// Menjamin: komponen utama tidak lagi memakai pesan galat cadangan polos yang diawali `"Gagal ..."`, dan `describeQueueError` memberi instruksi jelas (periksa koneksi, data tidak hilang) tanpa gaya bahasa kaku.
// Kenapa penting: pesan "Gagal memuat..." membuat pengguna cemas tanpa tahu langkah perbaikan; pesan yang baik menjelaskan penyebab dan menenangkan bahwa data tetap aman.
// Input: lima berkas komponen/library yang dibersihkan komentarnya, serta `new Error("boom")` ke `describeQueueError`.
// Harapan: tidak ada panggilan `describeApiError`/`classifyClaimResolveError` berfallback `"Gagal ..."`, dan `describeQueueError` menyuruh periksa koneksi serta menegaskan data tidak hilang.
test("ON-20: tidak ada pesan galat cadangan polos 'Gagal ...' pada berkas yang ditugaskan", () => {
  const files = [ // daftar berkas UI dan helper yang diaudit untuk kualitas pesan galat
    "../src/components/ExtensionConnectCard.tsx", // kartu sambungan ekstensi
    "../src/components/EmailApplyPanel.tsx", // panel kirim lamaran email
    "../src/components/LockedClaimBanner.tsx", // banner klaim pengalaman terkunci
    "../src/components/NotificationSettingsCard.tsx", // kartu pengaturan notifikasi
    "../src/lib/emailApply.ts", // helper pesan antrean dan email apply
  ];
  for (const rel of files) { // periksa tiap berkas setelah membuang komentar
    const visible = stripComments(read(rel)); // ambil kode tampil saja agar komentar penjelasan tidak memicu false positive
    assert.doesNotMatch(visible, /describeApiError\([^,]+,\s*["']Gagal\b/, `${rel} masih memakai fallback 'Gagal ...'`); // memastikan fallback describeApiError tidak memakai kalimat polos "Gagal ..."
    assert.doesNotMatch(visible, /classifyClaimResolveError\([^,]+,\s*["']Gagal\b/, `${rel} masih memakai fallback 'Gagal ...'`); // memastikan fallback galat klaim juga tidak memakai "Gagal ..."
  }

  const queueErr = describeQueueError(new Error("boom")); // uji error jaringan/antrean generik
  assert.match(queueErr, /Periksa koneksi internetmu/); // memastikan pesan memberi tindakan konkret memeriksa koneksi internet
  assert.match(queueErr, /tidak hilang/); // memastikan pesan menenangkan pengguna bahwa draf/persetujuan tidak hilang
  assert.doesNotMatch(queueErr, /^Gagal |—|!/); // memastikan pesan tidak diawali "Gagal ", bebas em dash, dan bebas tanda seru
});

// Menjamin: judul utama halaman Lowongan adalah `<h1>Lowongan</h1>` dan teks keadaan kosong menyebut label tombol pemindai dari konstanta `SCANNER_BUTTON_LABEL`, bukan instruksi warna seperti "tombol biru".
// Kenapa penting: menjaga konsistensi teks antar tombol dan petunjuk empty state (serta ramah aksesibilitas pengguna buta warna yang tidak mengandalkan petunjuk warna tombol).
// Input: source `src/routes/jobs.tsx` tanpa komentar dan hasil `jobsEmptyState` pada kondisi 0 lowongan.
// Harapan: heading `Lowongan`, memakai `{SCANNER_BUTTON_LABEL}`, tidak ada teks lama "Cari lowongan sekarang", dan empty state menyebut label tombol tanpa menyebut warna atau tanda seru.
test("ON-21: judul halaman Lowongan dan empty state konsisten dengan nama tombol pemindai", () => {
  const jobsSrc = stripComments(read("../src/routes/jobs.tsx")); // baca teks tampil halaman Lowongan
  assert.match(jobsSrc, /<h1[^>]*>Lowongan<\/h1>/); // memastikan heading utama halaman adalah "Lowongan"
  assert.doesNotMatch(jobsSrc, /Cari lowongan sekarang/); // memastikan salinan lama tombol pemindai sudah tidak tersisa
  assert.match(jobsSrc, /\{SCANNER_BUTTON_LABEL\}/); // memastikan tombol merender konstanta tunggal SCANNER_BUTTON_LABEL

  const empty = jobsEmptyState({ // fixture kondisi daftar lowongan kosong dengan filter default "all"
    filter: "all", // tab semua lowongan
    searchQuery: "", // tanpa kata kunci pencarian
    loadedCount: 0, // belum ada lowongan dimuat
    savedCount: 0, // belum ada lowongan tersimpan
    savedLoadFailed: false, // pemuatan simpanan tidak error
    profileHasSkills: true, // profil pengguna sudah punya skill
    skillsError: "", // tidak ada error skill
    scoredCount: 0, // belum ada lowongan terskor
    topScore: null, // belum ada skor tertinggi
  });
  assert.doesNotMatch(empty.text, /tombol biru/i); // memastikan petunjuk tidak bergantung pada warna tombol demi aksesibilitas
  assert.ok(empty.text.includes(SCANNER_BUTTON_LABEL)); // memastikan teks empty state menyebut nama tombol pemindai yang persis sama
  assert.doesNotMatch(empty.text, /—|!/); // memastikan gaya bahasa tenang tanpa em dash dan tanpa tanda seru
});

// Tes unit + pembaca-source untuk src/lib/extensionConnect.ts (konstanta unduhan, langkah pasang, salin ke papan klip, masa berlaku token) dan komponen ExtensionConnectCard.tsx, settings.tsx, JobCard.tsx, AIApplyModal.tsx.
// Jenisnya campuran: fungsi murni diuji langsung, komponen React diuji dengan membaca source sebagai teks lalu mencocokkan regex, dan berkas zip ekstensi dibaca dari public/downloads.
// Tes unduhan zip membandingkan SHA-256 isi zip dengan konstanta, jadi hasilnya bergantung pada berkas zip yang ada di public/downloads.
// Jalankan: node --test pada file tes ini. Padanan Laravel: feature test PHPUnit/Pest untuk unduhan berkas statis, dan arch test pada isi view Blade.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto"; // hash SHA-256 untuk memeriksa isi zip
import { readFileSync } from "node:fs"; // baca berkas dari disk
import { inflateRawSync } from "node:zlib"; // dekompresi data zip (metode deflate)
import {
  EXTENSION_COPY_FAILED_TEXT,
  EXTENSION_DOWNLOAD_FILENAME,
  EXTENSION_DOWNLOAD_HREF,
  EXTENSION_DOWNLOAD_LABEL,
  EXTENSION_DOWNLOAD_SHA256,
  EXTENSION_DOWNLOAD_VERSION,
  EXTENSION_GUIDE_HREF,
  EXTENSION_INSTALL_STEPS,
  EXTENSION_ZIP_STEPS,
  EXTENSION_ZIP_TROUBLE,
  EXTENSION_TOKEN_TTL_LABEL,
  EXTENSION_TOKEN_TTL_SECONDS,
  copyToClipboard,
  describeTokenExpiry,
} from "../src/lib/extensionConnect.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper: baca file relatif terhadap file tes sebagai teks

// Pembaca-source: token ekstensi diminta 8 jam lewat konstanta bersama, tanpa sisa angka 4 jam yang lama.
test("FE meminta token ekstensi 8 jam lewat konstanta bersama, tanpa sisa angka 4 jam (14400)", () => {
  const api = read("../src/services/automationApi.ts"); // source service API
  const card = read("../src/components/ExtensionConnectCard.tsx"); // source kartu ekstensi
  assert.match(api, /createExtensionToken\(ttlSeconds: number = EXTENSION_TOKEN_TTL_SECONDS\)/); // regex: parameter bawaan memakai konstanta bersama
  assert.match(card, /createExtensionToken\(EXTENSION_TOKEN_TTL_SECONDS\)/); // regex: kartu memakai konstanta yang sama
  for (const src of [api, card]) assert.doesNotMatch(src, /14400/); // regex: tidak ada sisa angka lama
});

// Halaman Pengaturan memasang kartu ekstensi, memanggil endpoint token, menjaga aturan Firefox, dan tanpa teks terlarang.
test("Pengaturan Ekstensi Chrome/Edge tersambung ke /api/extension/token dan menjaga aturan Firefox + tanpa teks terlarang", () => {
  const settings = read("../src/routes/settings.tsx"); // source halaman Pengaturan
  assert.match(settings, /ExtensionConnectCard/); // regex: kartu ekstensi dipasang di halaman
  assert.match(settings, /Pasang untuk Firefox/); // regex: tombol Firefox ada
  assert.doesNotMatch(settings, /Install untuk Chrome/); // regex: teks lama tidak boleh muncul

  const card = read("../src/components/ExtensionConnectCard.tsx");
  assert.match(card, /createExtensionToken/); // regex: kartu memanggil pembuat token
  assert.match(card, /LinkedIn tetap harus dilamar manual/); // regex: peringatan LinkedIn harus manual
  assert.doesNotMatch(card, /manual-only|\(scope:/); // regex: tidak ada istilah internal di teks kartu

  const api = read("../src/services/automationApi.ts");
  assert.match(api, /\/api\/extension\/token/); // regex: endpoint token backend
});

// JobCard dan AIApplyModal memakai klasifikasi kanal, dan isi otomatis dimatikan untuk kanal manual seperti LinkedIn.
test("JobCard dan AIApplyModal menampilkan klasifikasi kanal dan mematikan isi otomatis di LinkedIn", () => {
  const jobCard = read("../src/components/JobCard.tsx");
  assert.match(jobCard, /classifyJobChannel\(job\)/); // regex: kartu lowongan memanggil classifyJobChannel

  const modal = read("../src/components/AIApplyModal.tsx");
  assert.match(modal, /classifyJobChannel/); // regex: modal memakai klasifikasi yang sama
  assert.match(modal, /!channelInfo\.manualOnly/); // regex: isi otomatis aktif hanya bila bukan manualOnly
});

// Kartu ekstensi: daftar langkah pasang, salin token dengan cadangan, dan masa berlaku dalam kata biasa.
test("kartu ekstensi: langkah pasang, salin dengan cadangan, dan masa berlaku dalam kata biasa", () => {
  const card = read("../src/components/ExtensionConnectCard.tsx"); // source kartu ekstensi
  assert.match(card, /EXTENSION_INSTALL_STEPS\.map/); // regex: langkah dirender dari konstanta
  assert.match(card, /data-testid="extension-install-steps"/); // regex: penanda elemen untuk tes e2e
  assert.match(card, /copyToClipboard\(text, typeof navigator === "undefined" \? null : navigator\)/); // regex: salin lewat helper dengan penjaga navigator
  assert.doesNotMatch(card, /await navigator\.clipboard\.writeText/); // regex: tidak memanggil clipboard langsung tanpa penjaga
  // Cadangan: token utuh di kotak yang bisa dipilih bila menyalin gagal.
  assert.match(card, /data-testid="extension-token-fallback"/); // regex: kotak cadangan token
  assert.match(card, /readOnly\s+value=\{issued\.token\}/); // regex: kotak hanya baca berisi token utuh
  assert.match(card, /e\.currentTarget\.select\(\)/); // regex: klik memilih seluruh teks
  assert.match(card, /describeTokenExpiry\(issued\.expiresAt\)/); // regex: masa berlaku diformat lewat helper
});

// Langkah pasang menegaskan khusus laptop, menaut ke panduan nyata, dan tidak memuat istilah pengembang.
test("langkah pasang menegaskan khusus laptop, menaut ke panduan nyata, dan tidak memuat istilah pengembang", () => {
  assert.equal(EXTENSION_INSTALL_STEPS.length, 3); // tepat tiga langkah
  assert.match(EXTENSION_INSTALL_STEPS[0], /Pasang ekstensi Applify khusus laptop \(Chrome atau Edge\)/); // regex: langkah pertama menyebut laptop
  assert.match(EXTENSION_INSTALL_STEPS[0], /tidak bisa dipasang di HP/i); // regex: tidak bisa dipasang di HP
  assert.doesNotMatch(EXTENSION_INSTALL_STEPS[0], /\(lihat panduan\)/); // regex: tidak ada teks panduan yang menggantung
  assert.equal(EXTENSION_GUIDE_HREF, "/bantuan#ekstensi"); // tautan panduan nyata
  const card = read("../src/components/ExtensionConnectCard.tsx");
  assert.match(card, /href=\{EXTENSION_GUIDE_HREF\}/); // regex: kartu memakai konstanta tautan
  assert.doesNotMatch(EXTENSION_INSTALL_STEPS.join(" ") + EXTENSION_COPY_FAILED_TEXT, /administrator|env|localhost|scope|manifest/i); // regex: tidak ada istilah pengembang
});

// copyToClipboard diuji dengan objek navigator palsu: berhasil, ditolak izin, atau tanpa Clipboard API.
test("salin ke papan klip: berhasil, ditolak, atau tidak ada Clipboard API", async () => {
  const written: string[] = []; // penampung teks yang ditulis
  assert.equal(await copyToClipboard("abc", { clipboard: { writeText: async (t) => { written.push(t); } } }), true); // clipboard palsu berhasil: true
  assert.deepEqual(written, ["abc"]); // teks tercatat
  assert.equal(await copyToClipboard("abc", { clipboard: { writeText: async () => { throw new Error("NotAllowedError"); } } }), false); // clipboard menolak izin: false
  assert.equal(await copyToClipboard("abc", { clipboard: null }), false); // clipboard null: false
  assert.equal(await copyToClipboard("abc", {}), false); // objek kosong: false
  assert.equal(await copyToClipboard("abc", null), false); // navigator null: false
});

// describeTokenExpiry mengubah waktu kedaluwarsa menjadi kalimat biasa: jam, sisa waktu, sudah lewat, atau kosong bila tak terbaca.
test("masa berlaku token dalam kata biasa: jam, sisa waktu, sudah lewat, dan tidak terbaca", () => {
  const now = Date.parse("2026-11-24T06:00:00Z"); // waktu tetap agar hasil deterministik
  const fourHours = describeTokenExpiry("2026-11-24T14:00:00Z", now, "UTC"); // kedaluwarsa 8 jam lagi, zona UTC
  assert.match(fourHours, /^Berlaku sampai pukul 14[.:]00 \(sekitar 8 jam lagi\)\. Sesudah itu, buat token baru\.$/); // regex: format kalimat lengkap
  // Token baru diminta 8 jam, sama dengan DEFAULT_EXTENSION_TTL_SEC dan batas MAX di backend (keputusan Hans 26 Nov).
  assert.equal(EXTENSION_TOKEN_TTL_SECONDS, 28_800); // 8 jam sama dengan 28800 detik
  assert.equal(EXTENSION_TOKEN_TTL_LABEL, "8 jam"); // label singkat 8 jam
  assert.match(describeTokenExpiry("2026-11-24T06:20:00Z", now, "UTC"), /\(20 menit lagi\)/); // sisa 20 menit
  assert.match(describeTokenExpiry("2026-11-24T05:00:00Z", now, "UTC"), /sudah tidak berlaku/); // waktu sudah lewat
  assert.equal(describeTokenExpiry("bukan tanggal", now), ""); // tanggal tidak valid: teks kosong
  assert.equal(describeTokenExpiry(undefined, now), ""); // tanpa tanggal: teks kosong
  assert.doesNotMatch(fourHours, /scope|extension:apply|ISO|T\d\d:/); // regex: tidak ada istilah teknis di teks
});

// Unduhan zip: konstanta, tombol di kartu, isi zip nyata (tanda PK, manifest.json, hash SHA-256), dan rewrite SPA di vercel.json yang tidak boleh menelan /downloads.
test("unduhan zip ekstensi: tombol di kartu, berkas ada di public/downloads, dan rewrite SPA tidak menelan /downloads", () => {
  assert.equal(EXTENSION_DOWNLOAD_HREF, `/downloads/${EXTENSION_DOWNLOAD_FILENAME}`); // href dibangun dari nama berkas
  assert.equal(EXTENSION_DOWNLOAD_LABEL, "Unduh ekstensi (zip)"); // label tombol
  assert.match(EXTENSION_DOWNLOAD_VERSION, /^\d+\.\d+\.\d+$/); // versi berbentuk x.y.z

  const card = read("../src/components/ExtensionConnectCard.tsx"); // source kartu ekstensi
  assert.match(card, /href=\{EXTENSION_DOWNLOAD_HREF\}/); // regex: tombol memakai href unduhan
  assert.match(card, /data-testid="extension-download-link"/); // regex: penanda elemen tombol unduh
  assert.match(card, /\{EXTENSION_DOWNLOAD_LABEL\}/);
  assert.match(card, /href=\{EXTENSION_GUIDE_HREF\}/);

  // Berkas statis: zip sungguhan, berisi manifest.json, dan sama dengan SHA256 yang tercatat di konstanta.
  const zip = readFileSync(new URL(`../public/downloads/${EXTENSION_DOWNLOAD_FILENAME}`, import.meta.url)); // baca zip sebagai biner
  assert.equal(zip.subarray(0, 4).toString("hex"), "504b0304", "bukan berkas zip"); // tanda zip: 50 4b 03 04 dalam heksadesimal
  assert.ok(zip.length > 10_000, "zip terlalu kecil"); // ukuran minimum zip
  assert.ok(zip.includes(Buffer.from("manifest.json")), "manifest.json tidak ada di zip"); // manifest.json ada di dalam zip
  assert.equal(createHash("sha256").update(zip).digest("hex"), EXTENSION_DOWNLOAD_SHA256); // hash SHA-256 isi zip sama dengan konstanta

  // Rewrite SPA di vercel.json: semua rute aplikasi tetap ke index.html, /downloads/* tidak.
  const vercel = JSON.parse(read("../vercel.json")) as { // parse vercel.json
    rewrites: { source: string; destination: string }[];
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const spa = vercel.rewrites.find((r) => r.destination === "/index.html"); // aturan rewrite SPA
  assert.ok(spa, "rewrite SPA tidak ada"); // aturan harus ada
  const spaRegex = new RegExp(`^${spa.source}$`); // regex dari pola rewrite
  for (const path of ["/", "/bantuan", "/settings", "/approvals", "/downloadsaya"]) assert.ok(spaRegex.test(path), `rute aplikasi harus ke index.html: ${path}`); // semua rute aplikasi diteruskan ke index.html
  assert.ok(!spaRegex.test(EXTENSION_DOWNLOAD_HREF), "rewrite SPA menelan /downloads"); // /downloads tidak ditelan rewrite
  assert.ok(!spaRegex.test("/downloads/apa-saja.zip"), "rewrite SPA menelan /downloads/*"); // semua isi /downloads juga tidak

  const dlHeaders = vercel.headers.find((h) => h.source === EXTENSION_DOWNLOAD_HREF)?.headers ?? []; // header khusus untuk berkas unduhan
  assert.equal(dlHeaders.find((h) => h.key === "Content-Type")?.value, "application/zip"); // tipe isi: zip
  assert.match(dlHeaders.find((h) => h.key === "Content-Disposition")?.value ?? "", /^attachment; filename="applify-extension-uat\.zip"$/); // regex: Content-Disposition attachment dengan nama berkas
});

/** Baca daftar entri dan isi zip dari direktori pusat (tanpa dependensi). */
function readZipEntries(buf: Buffer): Record<string, Buffer> { // nama berkas ke isi
  let eocd = buf.length - 22; // cari penanda akhir direktori pusat (EOCD) dari belakang
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--; // pindai mundur sampai penanda 0x06054b50
  assert.ok(eocd >= 0, "EOCD zip tidak ditemukan");
  const count = buf.readUInt16LE(eocd + 10); // jumlah entri
  let p = buf.readUInt32LE(eocd + 16); // offset direktori pusat
  const out: Record<string, Buffer> = {}; // penampung hasil
  for (let i = 0; i < count; i++) { // ulangi untuk tiap entri direktori pusat
    const method = buf.readUInt16LE(p + 10); // metode kompresi, 8 berarti deflate
    const size = buf.readUInt32LE(p + 20); // ukuran data
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8"); // nama berkas dalam zip
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28); // awal data di header lokal
    const raw = buf.subarray(dataStart, dataStart + size);
    out[name] = method === 8 ? inflateRawSync(raw) : Buffer.from(raw); // deflate dibuka, selain itu disalin
    p += 46 + nameLen + extraLen + commentLen; // maju ke entri berikutnya
  }
  return out;
}

// Isi zip: manifest.json harus di akar, tanpa sampah macOS, dan semua path yang disebut manifest ada di zip (Chrome menolak bila ada yang hilang).
test("zip unduhan: manifest.json di akar (bukan folder bertingkat) dan semua path manifest ada di zip", () => {
  const files = readZipEntries(readFileSync(new URL(`../public/downloads/${EXTENSION_DOWNLOAD_FILENAME}`, import.meta.url))); // baca zip lalu uraikan entrinya
  const names = Object.keys(files); // daftar nama berkas
  assert.ok("manifest.json" in files, "manifest.json harus di akar zip, bukan di dalam folder"); // manifest di akar, bukan di folder
  for (const n of names) {
    assert.ok(!/(^|\/)(__MACOSX|\.DS_Store)/.test(n), `sampah macOS di zip: ${n}`); // tidak ada folder sampah macOS
    assert.ok(!/(^|\/)_(?!locales\/)/.test(n), `nama berawalan _ ditolak Chrome: ${n}`); // regex: nama berawalan garis bawah ditolak Chrome kecuali _locales
  }
  const m = JSON.parse(files["manifest.json"].toString("utf8")); // uraikan manifest dari dalam zip
  assert.equal(m.manifest_version, 3); // Manifest V3
  assert.equal(m.version, EXTENSION_DOWNLOAD_VERSION, "versi manifest di zip harus sama dengan EXTENSION_DOWNLOAD_VERSION"); // versi manifest sama dengan konstanta
  const paths = [ // kumpulkan semua path yang disebut manifest
    m.background?.service_worker,
    m.side_panel?.default_path,
    m.action?.default_popup,
    ...Object.values(m.icons ?? {}),
    ...Object.values(m.action?.default_icon ?? {}),
    ...(m.content_scripts ?? []).flatMap((c: { js?: string[]; css?: string[] }) => [...(c.js ?? []), ...(c.css ?? [])]),
  ].filter((x): x is string => typeof x === "string"); // buang nilai yang bukan string
  assert.ok(paths.length >= 6, "path manifest tidak terbaca"); // minimal enam path terbaca
  for (const p of paths) assert.ok(p in files, `manifest menyebut ${p} tetapi tidak ada di zip`); // tiap path harus ada di zip
});

// Kartu Pengaturan memuat langkah pasang dari zip lengkap dan penjelasan galat manifest.
test("kartu Pengaturan memuat langkah pasang dari zip lengkap dan penjelasan galat manifest", () => {
  const steps = EXTENSION_ZIP_STEPS.join("\n"); // gabungkan semua langkah jadi satu teks
  assert.match(steps, /ekstrak dulu/i); // regex: ekstrak dulu
  assert.match(steps, /Jangan memuat berkas zip/); // regex: jangan memuat zip langsung
  assert.match(steps, /manifest\.json/); // regex: menyebut manifest.json
  assert.match(steps, /chrome:\/\/extensions/);
  assert.match(steps, /edge:\/\/extensions/);
  assert.match(steps, /Mode pengembang/); // regex: Mode pengembang
  assert.match(steps, /Load unpacked/); // regex: Load unpacked
  assert.match(EXTENSION_ZIP_TROUBLE, /Manifest file is missing or unreadable/); // regex: pesan galat Chrome yang umum
  assert.match(EXTENSION_ZIP_TROUBLE, /Could not load manifest|folder yang kamu pilih salah/);
  const card = read("../src/components/ExtensionConnectCard.tsx"); // source kartu ekstensi
  assert.match(card, /data-testid="extension-zip-steps"/); // regex: penanda langkah zip
  assert.match(card, /EXTENSION_ZIP_STEPS\.map/); // regex: langkah dirender dari konstanta
  assert.match(card, /\{EXTENSION_ZIP_TROUBLE\}/); // regex: penjelasan galat ditampilkan
});

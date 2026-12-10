// Menguji src/lib/searchLocation.ts (teks kolom kota pencarian: petunjuk, tip saat hasil kosong) dan teks AIJobScanner.tsx, automation-settings.tsx,
// searchReadinessService.ts, serta konstanta backend. Jenis: unit + pembaca teks lintas repo. Jalankan: node --test "tests/*.test.ts".
import { test } from "node:test";  // test dari node:test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";  // baca source sebagai teks
import {  // teks bawaan label, placeholder, dan petunjuk
  LOCATION_HINT_DEFAULT,
  LOCATION_LABEL,
  LOCATION_PLACEHOLDER,
  SETTINGS_LOCATION_HINT,
  SETTINGS_LOCATION_PLACEHOLDER,
  locationHint,  // pembuat petunjuk dan tip
  noResultLocationTip,
} from "../src/lib/searchLocation.ts";

/**
 * UAT-040: kolom kota bertanda "(opsional)" tidak boleh diam-diam membatasi pencarian ke Indonesia. UI menyebut apa yang dicari
 * bila kolom kosong, menyebut lokasi Pengaturan Agen bila ada, dan menunjukkan cara melonggarkan saat hasilnya kosong.
 */

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");  // helper baca file relatif

// Petunjuk kolom kosong: Indonesia dan remote yang bisa diambil dari Indonesia, dengan jalan keluar ke any.
test("petunjuk kolom kosong: Indonesia dan remote yang bisa diambil dari Indonesia, dengan jalan keluar ke 'any'", () => {
  for (const empty of [undefined, null, "", "   "]) assert.equal(locationHint(empty), LOCATION_HINT_DEFAULT);  // tiap nilai kosong memberi petunjuk bawaan
  assert.match(LOCATION_HINT_DEFAULT, /^Kosong = /);  // awal teks
  assert.match(LOCATION_HINT_DEFAULT, /Indonesia/);  // menyebut Indonesia
  assert.match(LOCATION_HINT_DEFAULT, /remote/i);  // menyebut remote
  assert.match(LOCATION_HINT_DEFAULT, /any/);  // menyebut any
});

// Petunjuk menyebut lokasi Pengaturan Agen bila ada; any di sana berarti semua lokasi.
test("petunjuk menyebut lokasi Pengaturan Agen bila ada, dan 'any' di sana berarti semua lokasi", () => {
  assert.equal(locationHint("Bandung"), "Kosong = memakai lokasi dari Pengaturan Agen: Bandung. Ketik any untuk semua lokasi.");  // satu kota
  assert.equal(locationHint("  Jakarta, Remote "), "Kosong = memakai lokasi dari Pengaturan Agen: Jakarta, Remote. Ketik any untuk semua lokasi.");  // beberapa lokasi dirapikan
  assert.equal(locationHint("any"), "Kosong = semua lokasi, sesuai Pengaturan Agen.");  // any: semua lokasi
  assert.equal(locationHint("Semua"), "Kosong = semua lokasi, sesuai Pengaturan Agen.");  // Semua: semua lokasi
});

// Hasil kosong: tip pelonggaran muncul hanya bila lokasi ikut membatasi.
test("hasil kosong: tip pelonggaran muncul hanya bila lokasi ikut membatasi", () => {
  assert.match(noResultLocationTip("", ""), /hanya memuat lowongan di Indonesia dan remote/);  // kolom dan pengaturan kosong
  assert.match(noResultLocationTip("", ""), /Ketik any/);  // menyebut ketik any
  assert.match(noResultLocationTip("Bandung", ""), /dibatasi ke lokasi: Bandung/);  // dibatasi ke Bandung
  assert.match(noResultLocationTip("", "Surabaya"), /dibatasi ke lokasi: Surabaya/);  // dibatasi ke Surabaya (pengaturan)
  assert.match(noResultLocationTip("Bandung", "Surabaya"), /Bandung/, "isian kolom mengalahkan Pengaturan Agen");  // isian kolom mengalahkan pengaturan
  assert.equal(noResultLocationTip("any", ""), "");  // any: tanpa tip
  assert.equal(noResultLocationTip("", "ANY"), "");  // ANY huruf besar: tanpa tip
  assert.equal(noResultLocationTip("semua", "Bandung"), "");  // semua: tanpa tip
});

// Kolom tidak lagi bertanda opsional tanpa penjelasan: label, placeholder, petunjuk dipakai pemindai.
test("kolom tidak lagi bertanda opsional tanpa penjelasan: label, placeholder, dan petunjuk dipakai pemindai /jobs", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");  // baca source pemindai
  assert.match(scanner, /from '@\/lib\/searchLocation'/);  // impor dari searchLocation
  assert.match(scanner, /\{LOCATION_LABEL\}/);  // label dipakai
  assert.match(scanner, /placeholder=\{LOCATION_PLACEHOLDER\}/);  // placeholder dipakai
  assert.match(scanner, /data-testid="scanner-location-hint"/);  // petunjuk punya penanda tes
  assert.match(scanner, /\{locationHint\(savedLocation\)\}/);  // petunjuk dari lokasi tersimpan
  assert.match(scanner, /aria-describedby="scanner-location-hint"/);  // kolom terhubung ke petunjuk
  // UAT-022: saran lokasi bawaan hanya dipakai bila backend tidak mengirim petunjuk (hints); tanpa petunjuk perilakunya sama seperti dulu.
  assert.match(scanner, /const locationTip = ' Coba pilih lebih banyak situs lowongan\.' \+ \(searchHints\.length > 0 \? '' : noResultLocationTip\(loc, savedLocation\)\)/);
  assert.match(scanner, /yang cocok\.' \+ locationTip, 'error'\)/);
  // lokasi hanya dikirim bila diisi: kolom kosong diserahkan ke backend (Pengaturan Agen, lalu bawaan Indonesia dan remote)
  assert.match(scanner, /\.\.\.\(loc \? \{ location: loc \} : \{\}\)/);  // lokasi hanya dikirim bila diisi
  // petunjuk tampil tepat di bawah kolom, sebelum daftar situs
  assert.ok(scanner.indexOf('data-testid="scanner-location-hint"') < scanner.indexOf("Pilih situs lowongan:"));  // petunjuk di bawah kolom, sebelum daftar situs
  assert.equal(LOCATION_LABEL, "Kota atau lokasi (opsional)");  // label persis
  assert.match(LOCATION_PLACEHOLDER, /Remote/);  // placeholder menyebut Remote
  assert.match(LOCATION_PLACEHOLDER, /any/);  // dan any
});

// Pengaturan Agen: contoh isian tidak lagi yang dulu dibaca sebagai satu nama kota.
test("Pengaturan Agen: contoh isian tidak lagi 'Jakarta, Indonesia atau Remote' yang dulu dibaca sebagai satu nama tempat", () => {
  const settings = read("../src/routes/automation-settings.tsx");  // baca source pengaturan
  assert.match(settings, /placeholder=\{SETTINGS_LOCATION_PLACEHOLDER\}/);  // placeholder baru
  assert.match(settings, /hint=\{SETTINGS_LOCATION_HINT\}/);  // petunjuk baru
  assert.doesNotMatch(settings, /Jakarta, Indonesia atau Remote/);  // contoh lama hilang
  assert.match(SETTINGS_LOCATION_HINT, /Kosong = Indonesia dan remote/);  // petunjuk menyebut Indonesia dan remote
  assert.match(SETTINGS_LOCATION_HINT, /koma/);  // petunjuk menyebut koma
  assert.match(SETTINGS_LOCATION_PLACEHOLDER, /Jakarta, Remote/);  // placeholder contoh
});

// Pembaca bahan pencarian ikut membawa lokasi Pengaturan Agen tanpa menulis apa pun.
test("pembaca bahan pencarian ikut membawa lokasi Pengaturan Agen tanpa menulis apa pun", () => {
  const service = read("../src/services/searchReadinessService.ts");  // baca source layanan
  assert.match(service, /savedLocation/);  // membawa lokasi tersimpan
  assert.match(service, /settings\?\.search_location/);  // dari kolom search_location
  assert.doesNotMatch(service, /\.(insert|update|upsert|delete)\(/);  // tanpa tulis ke database
});

// Kontrak backend: lokasi bawaan Indonesia, Remote; urutan isian, Pengaturan Agen, bawaan.
test("kontrak backend: lokasi bawaan 'Indonesia, Remote' dan urutan isian, Pengaturan Agen, bawaan", () => {
  const util = read("../../backend/mcp/shared/utils.ts");  // baca util backend
  assert.match(util, /DEFAULT_SEARCH_LOCATION = 'Indonesia, Remote'/);  // konstanta bawaan
  const service = read("../../backend/services/automation.service.ts");  // baca service backend
  assert.match(service, /fromRequestLocation \|\| fromSettingsLocation \|\| DEFAULT_SEARCH_LOCATION/);  // urutan pemilihan lokasi
  // teks UI dan bawaan backend harus sepakat: petunjuk menyebut Indonesia dan remote
  assert.match(LOCATION_HINT_DEFAULT, /Indonesia dan lowongan remote/);  // teks UI sepakat dengan bawaan backend
});

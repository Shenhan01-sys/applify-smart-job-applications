import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LOCATION_HINT_DEFAULT,
  LOCATION_LABEL,
  LOCATION_PLACEHOLDER,
  SETTINGS_LOCATION_HINT,
  SETTINGS_LOCATION_PLACEHOLDER,
  locationHint,
  noResultLocationTip,
} from "../src/lib/searchLocation.ts";

/**
 * UAT-040: kolom kota bertanda "(opsional)" tidak boleh diam-diam membatasi pencarian ke Indonesia. UI menyebut apa yang dicari
 * bila kolom kosong, menyebut lokasi Pengaturan Agen bila ada, dan menunjukkan cara melonggarkan saat hasilnya kosong.
 */

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("petunjuk kolom kosong: Indonesia dan remote yang bisa diambil dari Indonesia, dengan jalan keluar ke 'any'", () => {
  for (const empty of [undefined, null, "", "   "]) assert.equal(locationHint(empty), LOCATION_HINT_DEFAULT);
  assert.match(LOCATION_HINT_DEFAULT, /^Kosong = /);
  assert.match(LOCATION_HINT_DEFAULT, /Indonesia/);
  assert.match(LOCATION_HINT_DEFAULT, /remote/i);
  assert.match(LOCATION_HINT_DEFAULT, /any/);
});

test("petunjuk menyebut lokasi Pengaturan Agen bila ada, dan 'any' di sana berarti semua lokasi", () => {
  assert.equal(locationHint("Bandung"), "Kosong = memakai lokasi dari Pengaturan Agen: Bandung. Ketik any untuk semua lokasi.");
  assert.equal(locationHint("  Jakarta, Remote "), "Kosong = memakai lokasi dari Pengaturan Agen: Jakarta, Remote. Ketik any untuk semua lokasi.");
  assert.equal(locationHint("any"), "Kosong = semua lokasi, sesuai Pengaturan Agen.");
  assert.equal(locationHint("Semua"), "Kosong = semua lokasi, sesuai Pengaturan Agen.");
});

test("hasil kosong: tip pelonggaran muncul hanya bila lokasi ikut membatasi", () => {
  assert.match(noResultLocationTip("", ""), /hanya memuat lowongan di Indonesia dan remote/);
  assert.match(noResultLocationTip("", ""), /Ketik any/);
  assert.match(noResultLocationTip("Bandung", ""), /dibatasi ke lokasi: Bandung/);
  assert.match(noResultLocationTip("", "Surabaya"), /dibatasi ke lokasi: Surabaya/);
  assert.match(noResultLocationTip("Bandung", "Surabaya"), /Bandung/, "isian kolom mengalahkan Pengaturan Agen");
  assert.equal(noResultLocationTip("any", ""), "");
  assert.equal(noResultLocationTip("", "ANY"), "");
  assert.equal(noResultLocationTip("semua", "Bandung"), "");
});

test("kolom tidak lagi bertanda opsional tanpa penjelasan: label, placeholder, dan petunjuk dipakai pemindai /jobs", () => {
  const scanner = read("../src/components/AIJobScanner.tsx");
  assert.match(scanner, /from '@\/lib\/searchLocation'/);
  assert.match(scanner, /\{LOCATION_LABEL\}/);
  assert.match(scanner, /placeholder=\{LOCATION_PLACEHOLDER\}/);
  assert.match(scanner, /data-testid="scanner-location-hint"/);
  assert.match(scanner, /\{locationHint\(savedLocation\)\}/);
  assert.match(scanner, /aria-describedby="scanner-location-hint"/);
  // UAT-022: saran lokasi bawaan hanya dipakai bila backend tidak mengirim petunjuk (hints); tanpa petunjuk perilakunya sama seperti dulu.
  assert.match(scanner, /const locationTip = ' Coba pilih lebih banyak situs lowongan\.' \+ \(searchHints\.length > 0 \? '' : noResultLocationTip\(loc, savedLocation\)\)/);
  assert.match(scanner, /yang cocok\.' \+ locationTip, 'error'\)/);
  // lokasi hanya dikirim bila diisi: kolom kosong diserahkan ke backend (Pengaturan Agen, lalu bawaan Indonesia dan remote)
  assert.match(scanner, /\.\.\.\(loc \? \{ location: loc \} : \{\}\)/);
  // petunjuk tampil tepat di bawah kolom, sebelum daftar situs
  assert.ok(scanner.indexOf('data-testid="scanner-location-hint"') < scanner.indexOf("Pilih situs lowongan:"));
  assert.equal(LOCATION_LABEL, "Kota atau lokasi (opsional)");
  assert.match(LOCATION_PLACEHOLDER, /Remote/);
  assert.match(LOCATION_PLACEHOLDER, /any/);
});

test("Pengaturan Agen: contoh isian tidak lagi 'Jakarta, Indonesia atau Remote' yang dulu dibaca sebagai satu nama tempat", () => {
  const settings = read("../src/routes/automation-settings.tsx");
  assert.match(settings, /placeholder=\{SETTINGS_LOCATION_PLACEHOLDER\}/);
  assert.match(settings, /hint=\{SETTINGS_LOCATION_HINT\}/);
  assert.doesNotMatch(settings, /Jakarta, Indonesia atau Remote/);
  assert.match(SETTINGS_LOCATION_HINT, /Kosong = Indonesia dan remote/);
  assert.match(SETTINGS_LOCATION_HINT, /koma/);
  assert.match(SETTINGS_LOCATION_PLACEHOLDER, /Jakarta, Remote/);
});

test("pembaca bahan pencarian ikut membawa lokasi Pengaturan Agen tanpa menulis apa pun", () => {
  const service = read("../src/services/searchReadinessService.ts");
  assert.match(service, /savedLocation/);
  assert.match(service, /settings\?\.search_location/);
  assert.doesNotMatch(service, /\.(insert|update|upsert|delete)\(/);
});

test("kontrak backend: lokasi bawaan 'Indonesia, Remote' dan urutan isian, Pengaturan Agen, bawaan", () => {
  const util = read("../../backend/mcp/shared/utils.ts");
  assert.match(util, /DEFAULT_SEARCH_LOCATION = 'Indonesia, Remote'/);
  const service = read("../../backend/services/automation.service.ts");
  assert.match(service, /fromRequestLocation \|\| fromSettingsLocation \|\| DEFAULT_SEARCH_LOCATION/);
  // teks UI dan bawaan backend harus sepakat: petunjuk menyebut Indonesia dan remote
  assert.match(LOCATION_HINT_DEFAULT, /Indonesia dan lowongan remote/);
});

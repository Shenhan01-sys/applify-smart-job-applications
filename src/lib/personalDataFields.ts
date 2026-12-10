/**
 * personalDataFields.ts : memetakan label isian formulir lowongan (mis. "Phone", "Zip code") ke kolom Data Pribadi, dan menyiapkan formulir mini di modal persetujuan.
 *
 * PERAN
 * Saat pengguna meninjau draf di modal Persetujuan, agen kadang melaporkan isian formulir yang kosong karena Data Pribadi belum lengkap. File ini mengenali label mana yang jelas
 * berarti satu kolom di `user_automation_settings` (nama depan/belakang, telepon, kota, jalan, kode pos, negara), mendeskripsikan kolom itu untuk membuat input (label, atribut HTML,
 * batas panjang), memvalidasi nilai yang diketik, dan menyusun isi PUT untuk menyimpannya. Pemetaannya sengaja SEMPIT: label ambigu tidak dipetakan supaya tidak ada isian terisi data yang salah.
 * Fungsi murni (tanpa impor `@/`).
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/components/ApprovalReviewModal.tsx` (formulir mini "Lengkapi data pribadi"). Penyimpanannya dikerjakan komponen lewat `PUT /api/automation/settings` di backend.
 * - Memakai `isPersonalDataLabel` dari `src/lib/personalData.ts` (penyaring awal: label pendek dan bukan email).
 * - Agen membaca kolom yang sama saat mengisi formulir, jadi menyimpan dari modal mengubah isian yang dikirim sesudah persetujuan.
 * - Tes penjaga: `tests/personalDataFields.test.ts` (dan `tests/e2e/approvals.spec.ts` bila dijalankan).
 *
 * ANALOGI LARAVEL / MYSQL
 * `PERSONAL_FIELDS` seperti definisi field form (Laravel Nova atau `$fillable` + aturan validasi); `validatePersonalValues` seperti `$request->validate()`; `buildPersonalPatch` seperti
 * `$request->only([...])` yang membuang nilai kosong sebelum `$settings->update($patch)` (padanan SQL: `UPDATE user_automation_settings SET ... WHERE user_id = :pengguna`).
 *
 * DAFTAR ISI
 * - `PersonalFieldKey`, `PersonalFieldDef`, `PERSONAL_FIELDS`, `MissingPersonalField` : definisi kolom.
 * - `DIAL_CODE`, `NOT_A_HOME_ADDRESS`, `OTHER_CONTEXT`, `QUESTION`, `RULES`           : pola pengenal label.
 * - `personalFieldForLabel(label)`    : label -> kolom (atau null).
 * - `isFilledSetting`, `personalFieldKeys`, `missingPersonalFields`, `personalFieldCovered` : status isian.
 * - `PHONE_*`, `ZIPCODE_*`, `isValidPhone`, `validatePersonalValue(s)`                : validasi.
 * - `buildPersonalPatch`              : isi PUT.
 * - `PERSONAL_FORM_TEXT`              : teks tampilan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa 'City / Country' tidak dipetakan?"
 *    Jawab: label itu cocok dengan dua kolom (kota dan negara). `personalFieldForLabel` hanya mengembalikan kolom bila TEPAT satu aturan cocok; ambigu -> null, supaya tidak mengisi data salah.
 * 2. "Kenapa 'Are you located in this country?' atau 'Nationality' tidak dipetakan?"
 *    Jawab: yang pertama kalimat tanya ya/tidak (`QUESTION`), yang kedua konteks lain (`OTHER_CONTEXT`: kewarganegaraan, tempat lahir, kontak darurat, dsb.) yang juga tidak diisi perencana backend dari Data Pribadi.
 * 3. "Apa batas nomor telepon?"
 *    Jawab: karakter wajar (angka, spasi, tanda hubung, tanda kurung, plus di depan) dan 6 sampai 15 digit (15 = batas standar nomor internasional E.164).
 */
// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts, tests/e2e/approvals.spec.ts) | E2E BELUM
/**
 * Isian Data Pribadi yang bisa dilengkapi langsung di modal persetujuan (REQ-051 butir 4, permintaan Hans, 3 Des 2026).
 *
 * Label isian formulir lowongan apa adanya (biasanya bahasa Inggris, misalnya "Phone", "Location (City)", "Zip code")
 * dipetakan ke kolom `user_automation_settings` yang dipakai tab Data Pribadi di Pengaturan Agen. Agen membaca kolom
 * yang sama saat mengisi formulir, jadi menyimpannya dari modal mengubah isian yang dikirim sesudah persetujuan.
 *
 * Pemetaan sengaja sempit: label harus lolos `isPersonalDataLabel` (pendek, bukan email), bukan pertanyaan, dan
 * hanya cocok dengan satu kolom. Label ambigu ("City / Country"), kode negara telepon, dan pertanyaan ya/tidak
 * ("Are you located in this country?") tidak dipetakan, supaya tidak ada isian yang diisi dengan data yang salah.
 *
 * Fungsi murni, tanpa impor '@/', supaya bisa dites dengan `node --test`.
 */
// `isPersonalDataLabel` (src/lib/personalData.ts) = penyaring awal: true bila label pendek, bukan email, dan memuat kata data pribadi.
import { isPersonalDataLabel } from "./personalData.ts";

/**
 * Nama tujuh kolom `user_automation_settings` yang bisa diisi dari modal. Union type: nilai hanya boleh salah satu teks itu.
 */
export type PersonalFieldKey =
  | "first_name" // nama depan
  | "last_name" // nama belakang
  | "phone_number" // nomor telepon
  | "current_city" // kota tempat tinggal
  | "street" // alamat jalan
  | "zipcode" // kode pos
  | "country"; // negara

/**
 * Deskripsi satu kolom untuk menggambar input: `key`, `label` (Indonesia), `autoComplete` (nilai atribut HTML `autocomplete` agar browser bisa mengisi otomatis),
 * `type` dan `inputMode` (jenis input dan jenis keyboard di ponsel), `placeholder`, `maxLength`.
 */
export interface PersonalFieldDef {
  key: PersonalFieldKey; // kunci isian
  /** Nama isian dalam bahasa Indonesia, sama dengan label di tab Data Pribadi (Pengaturan Agen). */
  label: string;
  /** Nilai atribut `autocomplete` HTML. */
  autoComplete: string;
  type: "text" | "tel"; // jenis input HTML
  inputMode: "text" | "tel"; // jenis papan ketik di ponsel
  placeholder: string; // teks contoh di kolom
  maxLength: number; // panjang maksimum isian
}

/**
 * Tabel definisi ketujuh kolom. `Readonly<Record<PersonalFieldKey, PersonalFieldDef>>` = objek yang wajib punya semua kunci dan tidak boleh diubah.
 * Kalau diubah: `maxLength` dipakai validasi (`validatePersonalValue`); mengubah kunci harus diikuti kolom di database dan backend.
 */
export const PERSONAL_FIELDS: Readonly<Record<PersonalFieldKey, PersonalFieldDef>> = {
  first_name: { key: "first_name", label: "Nama depan", autoComplete: "given-name", type: "text", inputMode: "text", placeholder: "", maxLength: 60 }, // nama depan
  last_name: { key: "last_name", label: "Nama belakang", autoComplete: "family-name", type: "text", inputMode: "text", placeholder: "", maxLength: 60 }, // nama belakang
  phone_number: { key: "phone_number", label: "Nomor telepon", autoComplete: "tel", type: "tel", inputMode: "tel", placeholder: "+62 812 3456 7890", maxLength: 25 }, // nomor telepon
  current_city: { key: "current_city", label: "Kota tempat tinggal", autoComplete: "address-level2", type: "text", inputMode: "text", placeholder: "", maxLength: 80 }, // kota tempat tinggal
  street: { key: "street", label: "Alamat jalan", autoComplete: "street-address", type: "text", inputMode: "text", placeholder: "", maxLength: 200 }, // alamat jalan
  zipcode: { key: "zipcode", label: "Kode pos", autoComplete: "postal-code", type: "text", inputMode: "text", placeholder: "", maxLength: 12 }, // kode pos
  country: { key: "country", label: "Negara", autoComplete: "country-name", type: "text", inputMode: "text", placeholder: "", maxLength: 80 }, // negara
};

/**
 * Satu isian yang masih kosong di pengaturan: definisi kolom ditambah `formLabels` (label formulir lowongan yang memintanya, bisa lebih dari satu). `extends` = mewarisi semua bidang `PersonalFieldDef`.
 */
/** Satu isian yang masih kosong di pengaturan, beserta label formulir asal yang memintanya. */
export interface MissingPersonalField extends PersonalFieldDef {
  formLabels: string[]; // label asli di formulir yang meminta isian ini
}

// Regex kode panggilan: /\b(?:country|dial(?:ing)?|calling|area|phone)\s+code\b|\bkode\s+(?:negara|telepon|telp|area|panggilan)\b/i.
// `\b` batas kata; `(?:...)` kelompok tanpa penangkapan; `dial(?:ing)?` = "dial" atau "dialing"; `\s+` satu atau lebih spasi; `|` = atau; flag `i` = abaikan huruf besar kecil.
// Cocok untuk "country code", "area code", "kode negara", "kode telepon", dan sejenisnya.
/** Kode negara atau kode panggilan telepon bukan nomor telepon dan bukan nama negara. */
const DIAL_CODE = /\b(?:country|dial(?:ing)?|calling|area|phone)\s+code\b|\bkode\s+(?:negara|telepon|telp|area|panggilan)\b/i;
// Regex alamat yang BUKAN alamat rumah: /\b(?:e-?mail|web(?:site)?|url|ip)\s+address\b/i. `e-?mail` = "email" atau "e-mail"; `web(?:site)?` = "web" atau "website".
/** "Email address", "Website address", "IP address" bukan alamat tempat tinggal. */
const NOT_A_HOME_ADDRESS = /\b(?:e-?mail|web(?:site)?|url|ip)\s+address\b/i;
// Regex konteks lain yang tidak boleh diisi dari Data Pribadi (daftar kata dipisah `|`, dibungkus `\b ... \b` agar cocok kata utuh): kewarganegaraan, tempat lahir, kontak darurat,
// perusahaan, pasangan, referensi, wali, penagihan/pengiriman. Perencana backend juga tidak mengisinya dari Data Pribadi, jadi modal tidak boleh memintanya.
// STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts) | E2E BELUM
/**
 * Label tentang hal lain atau orang lain: kewarganegaraan, tempat lahir, kontak darurat, perusahaan/pemberi kerja,
 * pasangan, referensi, wali. Perencana backend juga tidak mengisinya dari Data Pribadi (COUNTRY_LABEL_RE dan
 * OTHER_PERSON_CONTEXT_RE di backend/services/extension-planner.ts), jadi modal tidak boleh memintanya (review REQ-053).
 */
const OTHER_CONTEXT =
  // Isi regex: kata yang menandakan konteks lain (kewarganegaraan, kelahiran, kontak darurat, perusahaan, dan sejenisnya).
  /\b(?:citizen(?:ship)?|nationality|kewarganegaraan|warga negara|birth|born|lahir|emergency|darurat|employer|company|perusahaan|kantor|office|work|business|spouse|suami|istri|reference|references|referee|referensi|guardian|wali|parent|orang tua|next of kin|billing|shipping|mailing)\b/i;
// Regex kalimat tanya: /\?\s*$|^\s*(?:are|do|does|did|have|has|will|can|could|would|is|apakah|bersedia)\b/i. Dua alternatif: berakhir tanda tanya (`\?\s*$`), atau diawali kata tanya
// (`^\s*` awal teks + spasi opsional). Label seperti itu pertanyaan ya/tidak, bukan nama isian.
/** Kalimat tanya, bukan nama isian. */
const QUESTION = /\?\s*$|^\s*(?:are|do|does|did|have|has|will|can|could|would|is|apakah|bersedia)\b/i;

/**
 * Aturan pemetaan berurutan: pasangan `[kolom, regex]`. Tipe `ReadonlyArray<readonly [PersonalFieldKey, RegExp]>` = daftar tupel hanya-baca (tiap tupel tepat dua elemen).
 * Contoh pola: telepon = "phone", "mobile", "telepon", "no hp"; kode pos = "zip", "postal", "kode pos"; jalan = "address", "alamat"; kota = "city", "kota"; negara = "country", "negara".
 * Kalau diubah: menambah kata ke satu aturan memperluas label yang dikenali, tetapi bisa membuat label lama cocok dengan dua aturan (lalu dianggap ambigu).
 */
const RULES: ReadonlyArray<readonly [PersonalFieldKey, RegExp]> = [
  ["first_name", /\b(?:first name|given name|forename|nama depan)\b/i], // nama depan
  ["last_name", /\b(?:last name|family name|surname|nama belakang)\b/i], // nama belakang
  ["phone_number", /\b(?:phone|mobile|telephone|telepon|telpon|no\.? ?hp|nomor hp)\b/i], // nomor telepon
  ["zipcode", /\b(?:zip|postal|post code|kode pos)\b/i], // kode pos
  ["street", /\b(?:address|alamat)\b/i], // alamat jalan
  ["current_city", /\b(?:city|kota)\b/i], // kota
  ["country", /\b(?:country|negara)\b/i], // negara
];

/**
 * Menentukan kolom pengaturan untuk satu label isian formulir.
 *
 * Parameter: `label` (`unknown`, label dari formulir lowongan). Nilai kembali: `PersonalFieldKey`, atau `null` bila bukan satu isian Data Pribadi yang jelas.
 * Langkah:
 * 1. `isPersonalDataLabel(label)` harus true (pendek, bukan email).
 * 2. Tolak bila `QUESTION`, `DIAL_CODE`, atau `OTHER_CONTEXT` cocok.
 * 3. Jalankan setiap aturan di `RULES` dan kumpulkan kolom yang cocok (aturan `street` dilewati bila label berupa alamat email/situs/IP).
 * 4. Kembalikan kolom hanya bila TEPAT satu yang cocok (`hits.length === 1`); nol atau lebih dari satu -> null.
 * Destructuring `for (const [key, pattern] of RULES)` memecah tiap tupel.
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan langkah 4 menjadi "ambil yang pertama" membuat label ambigu seperti "City / Country" terisi dengan kolom yang salah.
 */
/** Kolom pengaturan untuk label isian formulir, atau null bila bukan satu isian Data Pribadi yang jelas. */
export function personalFieldForLabel(label: unknown): PersonalFieldKey | null {
  if (!isPersonalDataLabel(label)) return null; // bukan label data pribadi: tidak ada kunci
  const text = (label as string).trim(); // label tanpa spasi tepi
  if (QUESTION.test(text) || DIAL_CODE.test(text) || OTHER_CONTEXT.test(text)) return null; // pertanyaan, kode negara telepon, atau konteks lain: bukan isian ini
  const hits: PersonalFieldKey[] = []; // kumpulan kunci yang cocok
  for (const [key, pattern] of RULES) { // periksa tiap aturan
    if (key === "street" && NOT_A_HOME_ADDRESS.test(text)) continue; // alamat email atau situs bukan alamat rumah: lewati
    if (pattern.test(text)) hits.push(key); // label cocok aturan: catat kunci
  }
  return hits.length === 1 ? hits[0] : null; // tepat satu kecocokan: kunci itu; selain itu ambigu sehingga tidak ada
}

/**
 * Nilai pengaturan dianggap terisi bila teks tidak kosong (setelah `trim`) atau angka hingga (`Number.isFinite`).
 */
/** Nilai pengaturan yang dianggap terisi: teks tidak kosong atau angka. */
export function isFilledSetting(value: unknown): boolean {
  if (typeof value === "string") return value.trim() !== ""; // teks terisi bila tidak kosong
  return typeof value === "number" && Number.isFinite(value); // angka terisi bila terhingga
}

/**
 * Kolom unik yang diminta sekumpulan label, urutan kemunculan dijaga. `Set` = himpunan tanpa duplikat; `[...seen]` mengubahnya kembali menjadi array. `labels ?? []` aman bila null.
 */
/** Kolom unik yang diminta label-label ini, urutan kemunculan dijaga. */
export function personalFieldKeys(labels: ReadonlyArray<unknown> | null | undefined): PersonalFieldKey[] {
  const seen = new Set<PersonalFieldKey>(); // himpunan kunci tanpa duplikat
  for (const label of labels ?? []) { // telusuri tiap label
    const key = personalFieldForLabel(label); // kunci untuk label ini
    if (key) seen.add(key); // catat bila ada
  }
  return [...seen]; // kembalikan sebagai array
}

/**
 * Isian yang perlu dilengkapi pengguna.
 *
 * Parameter: `emptyLabels` (label formulir yang kosong, dari hasil agen), `settings` (baris `user_automation_settings`; null = belum ada baris, semua dianggap kosong).
 * Nilai kembali: daftar `MissingPersonalField` (kolom + label formulir asal), hanya untuk kolom yang masih kosong di pengaturan.
 * Langkah: kelompokkan label per kolom dalam `Map` (`byKey.get(key) ?? []` mengambil daftar atau membuat baru; label ganda tidak dimasukkan dua kali); lalu untuk tiap kolom, lewati bila
 * `isFilledSetting(settings?.[key])` (`?.` aman bila settings null).
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus pengecekan `isFilledSetting` membuat modal meminta data yang sebenarnya sudah ada.
 */
/**
 * Isian yang perlu dilengkapi: kolom unik dari label-label kosong, urutan kemunculan dijaga, hanya yang masih
 * kosong di pengaturan. `settings` null berarti belum ada baris pengaturan (semua kosong).
 */
export function missingPersonalFields(
  emptyLabels: ReadonlyArray<unknown> | null | undefined, // label isian formulir yang kosong
  settings: Readonly<Record<string, unknown>> | null | undefined, // pengaturan data pribadi pengguna
): MissingPersonalField[] { // hasil: isian yang belum diisi di pengaturan
  const byKey = new Map<PersonalFieldKey, string[]>(); // peta kunci ke daftar label formulir
  for (const raw of emptyLabels ?? []) { // telusuri tiap label kosong
    const key = personalFieldForLabel(raw); // kunci untuk label ini
    if (!key) continue; // bukan data pribadi: lewati
    const label = (raw as string).trim(); // label tanpa spasi tepi
    const list = byKey.get(key) ?? []; // daftar label untuk kunci ini
    if (!list.includes(label)) list.push(label); // hindari label ganda
    byKey.set(key, list); // simpan daftar
  }
  const out: MissingPersonalField[] = []; // wadah hasil
  for (const [key, formLabels] of byKey) { // tiap kunci beserta labelnya
    if (isFilledSetting(settings?.[key])) continue; // sudah terisi di pengaturan: lewati
    out.push({ ...PERSONAL_FIELDS[key], formLabels }); // tambahkan definisi isian beserta label formulirnya
  }
  return out; // kembalikan hasil
}

/**
 * True bila label dipetakan ke kolom yang SUDAH terisi di pengaturan (agen mengisinya dari sana), sehingga tidak perlu ditanyakan.
 */
/** true bila label ini dipetakan ke kolom yang sudah terisi di pengaturan (agen mengisinya dari sana). */
export function personalFieldCovered(label: unknown, settings: Readonly<Record<string, unknown>> | null | undefined): boolean {
  const key = personalFieldForLabel(label); // kunci untuk label ini
  return key !== null && isFilledSetting(settings?.[key]); // tertutup bila ada kunci dan pengaturannya terisi
}

// Regex telepon /^\+?[0-9\s\-()]{6,25}$/ : `^` awal; `\+?` plus opsional di depan; `[0-9\s\-()]{6,25}` 6 sampai 25 karakter berupa angka, spasi, tanda hubung, atau kurung; `$` akhir.
// Sama dengan validasi telepon di `src/lib/profileForms.ts`. Batas 6 sampai 15 digit diperiksa terpisah di `isValidPhone`.
/** Karakter yang sama dengan validasi telepon di halaman Profil (src/lib/profileForms.ts). */
export const PHONE_PATTERN = /^\+?[0-9\s\-()]{6,25}$/;
export const PHONE_MIN_DIGITS = 6; // panjang digit minimum nomor telepon
export const PHONE_MAX_DIGITS = 15; // panjang digit maksimum nomor telepon
// Regex kode pos /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}[A-Za-z0-9]$/ : diawali dan diakhiri huruf/angka, tengahnya 1 sampai 10 karakter huruf/angka/spasi/tanda hubung. Total 3 sampai 12 karakter.
const ZIPCODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}[A-Za-z0-9]$/;

// Pesan galat baku untuk telepon dan kode pos.
export const PHONE_ERROR = "Nomor telepon tidak valid. Contoh: +62 812 3456 7890.";
export const ZIPCODE_ERROR = "Kode pos tidak valid. Pakai huruf, angka, spasi, atau tanda hubung (3 sampai 12 karakter)."; // pesan galat kode pos

/**
 * True bila nomor telepon memakai karakter yang wajar (`PHONE_PATTERN`) dan punya 6 sampai 15 angka. `replace(/\D/g, "")` membuang semua karakter bukan digit (`\D` = non-digit, `g` = semua kemunculan) lalu dihitung panjangnya.
 * Kalau diubah: batas 15 digit mengikuti standar nomor internasional (E.164).
 */
/** true bila nomor telepon memakai karakter yang wajar dan punya 6 sampai 15 angka. */
export function isValidPhone(value: string): boolean {
  const text = value.trim(); // nomor tanpa spasi tepi
  if (!PHONE_PATTERN.test(text)) return false; // bentuk tidak cocok pola: tidak valid
  const digits = text.replace(/\D/g, "").length; // jumlah digit saja
  return digits >= PHONE_MIN_DIGITS && digits <= PHONE_MAX_DIGITS; // jumlah digit dalam rentang
}

/**
 * Memvalidasi satu nilai isian.
 *
 * Parameter: `key` (kolom), `raw` (teks yang diketik). Nilai kembali: pesan galat atau `null` bila kosong (dilewati) atau valid.
 * Aturan: telepon -> `isValidPhone`; kode pos -> `ZIPCODE_PATTERN`; kolom lain -> tidak lebih panjang dari `maxLength` kolom itu, dan memuat minimal satu huruf (`/\p{L}/u`: `\p{L}` = properti Unicode "huruf apa pun" termasuk huruf beraksen, butuh flag `u`).
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus syarat huruf membuat nama kota berisi angka saja lolos.
 */
/** Pesan galat untuk satu isian, atau null bila kosong (dilewati) atau valid. */
export function validatePersonalValue(key: PersonalFieldKey, raw: string): string | null {
  const value = raw.trim(); // nilai tanpa spasi tepi
  if (!value) return null; // kosong: tidak ada galat
  const def = PERSONAL_FIELDS[key]; // definisi isian
  if (key === "phone_number") return isValidPhone(value) ? null : PHONE_ERROR; // telepon: periksa nomor
  if (key === "zipcode") return ZIPCODE_PATTERN.test(value) ? null : ZIPCODE_ERROR; // kode pos: periksa pola
  if (value.length > def.maxLength) return `${def.label} terlalu panjang (maksimal ${def.maxLength} karakter).`; // terlalu panjang
  if (!/\p{L}/u.test(value)) return `${def.label} belum valid. Tulis dengan huruf.`; // harus memuat huruf
  return null; // lolos
}

/**
 * Galat per kolom untuk semua isian. Parameter: daftar kolom yang ditampilkan, dan nilai yang diketik (peta kunci -> teks). Nilai kembali: objek `{ kolom: pesan }`; objek kosong berarti semuanya valid.
 * `Pick<PersonalFieldDef, "key">` = tipe yang hanya memuat bidang `key` (cukup untuk fungsi ini).
 */
/** Galat per kolom untuk semua isian yang terisi. Objek kosong berarti semuanya valid. */
export function validatePersonalValues(
  fields: ReadonlyArray<Pick<PersonalFieldDef, "key">>, // daftar isian yang diperiksa
  values: Readonly<Record<string, string | undefined>>, // nilai yang diisi pengguna
): Partial<Record<PersonalFieldKey, string>> { // hasil: galat per kunci
  const errors: Partial<Record<PersonalFieldKey, string>> = {}; // wadah galat
  for (const { key } of fields) { // tiap isian
    const message = validatePersonalValue(key, values[key] ?? ""); // periksa nilai isian ini
    if (message) errors[key] = message; // ada pesan: catat
  }
  return errors; // kembalikan galat
}

/**
 * Menyusun isi permintaan PUT /api/automation/settings dari isian modal.
 *
 * Langkah: untuk tiap kolom, rapikan nilai (`replace(/\s+/g, " ")` mengubah deretan spasi menjadi satu, lalu `trim`), dan masukkan ke objek hanya bila tidak kosong. Kolom kosong tidak dikirim,
 * jadi tidak menimpa data yang sudah ada dengan string kosong.
 * Efek samping: tidak ada (komponen yang mengirimnya).
 * Kalau diubah: mengirim kolom kosong akan menghapus Data Pribadi yang sudah tersimpan.
 */
/** Isi PUT /api/automation/settings: hanya kolom yang diisi, dirapikan (spasi ganda jadi satu). Kolom kosong tidak dikirim. */
export function buildPersonalPatch(
  fields: ReadonlyArray<Pick<PersonalFieldDef, "key">>, // daftar isian
  values: Readonly<Record<string, string | undefined>>, // nilai yang diisi pengguna
): Partial<Record<PersonalFieldKey, string>> { // hasil: bagian pengaturan yang disimpan
  const patch: Partial<Record<PersonalFieldKey, string>> = {}; // wadah hasil
  for (const { key } of fields) { // tiap isian
    const value = (values[key] ?? "").replace(/\s+/g, " ").trim(); // rapikan spasi ganda dan spasi tepi
    if (value) patch[key] = value; // simpan hanya yang tidak kosong
  }
  return patch; // kembalikan hasil
}

/**
 * Teks tampilan formulir mini di modal persetujuan, dikumpulkan di satu tempat supaya mudah dites dan dirujuk panduan UAT. `as const` = objek hanya-baca dengan nilai teks literal.
 */
/** Teks tampilan di modal persetujuan. Disatukan di sini supaya mudah dites dan dirujuk panduan UAT. */
export const PERSONAL_FORM_TEXT = {
  title: "Lengkapi data pribadi", // judul formulir
  intro: "Isian di bawah kosong karena Data Pribadimu belum lengkap. Isi sekali di sini, lalu agen memakainya di semua lamaran. Menyimpan tidak menyetujui lamaran.", // kalimat pengantar
  loading: "Memuat data pribadi...", // teks saat memuat
  save: "Simpan data pribadi", // tombol simpan
  saving: "Menyimpan...", // teks saat menyimpan
  saved: "Tersimpan. Agen memakai data ini saat mengisi formulir sesudah kamu menyetujui.", // teks setelah berhasil menyimpan
  nothingToSave: "Isi minimal satu isian dulu, lalu simpan.", // teks bila belum ada isian
  saveFailed: "Data pribadi belum tersimpan. Coba lagi.", // teks bila gagal menyimpan
  openSettings: "Buka Pengaturan Agen", // tombol buka pengaturan agen
  covered: "(diisi dari Data Pribadi saat agen mengisi formulir)", // keterangan isian sudah ditutup dari data pribadi
  formLabelsPrefix: "Isian formulir:", // awalan daftar label formulir
} as const; // as const: nilai dibaca sebagai konstanta

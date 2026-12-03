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
import { isPersonalDataLabel } from "./personalData.ts";

export type PersonalFieldKey =
  | "first_name"
  | "last_name"
  | "phone_number"
  | "current_city"
  | "street"
  | "zipcode"
  | "country";

export interface PersonalFieldDef {
  key: PersonalFieldKey;
  /** Nama isian dalam bahasa Indonesia, sama dengan label di tab Data Pribadi (Pengaturan Agen). */
  label: string;
  /** Nilai atribut `autocomplete` HTML. */
  autoComplete: string;
  type: "text" | "tel";
  inputMode: "text" | "tel";
  placeholder: string;
  maxLength: number;
}

export const PERSONAL_FIELDS: Readonly<Record<PersonalFieldKey, PersonalFieldDef>> = {
  first_name: { key: "first_name", label: "Nama depan", autoComplete: "given-name", type: "text", inputMode: "text", placeholder: "", maxLength: 60 },
  last_name: { key: "last_name", label: "Nama belakang", autoComplete: "family-name", type: "text", inputMode: "text", placeholder: "", maxLength: 60 },
  phone_number: { key: "phone_number", label: "Nomor telepon", autoComplete: "tel", type: "tel", inputMode: "tel", placeholder: "+62 812 3456 7890", maxLength: 25 },
  current_city: { key: "current_city", label: "Kota tempat tinggal", autoComplete: "address-level2", type: "text", inputMode: "text", placeholder: "", maxLength: 80 },
  street: { key: "street", label: "Alamat jalan", autoComplete: "street-address", type: "text", inputMode: "text", placeholder: "", maxLength: 200 },
  zipcode: { key: "zipcode", label: "Kode pos", autoComplete: "postal-code", type: "text", inputMode: "text", placeholder: "", maxLength: 12 },
  country: { key: "country", label: "Negara", autoComplete: "country-name", type: "text", inputMode: "text", placeholder: "", maxLength: 80 },
};

/** Satu isian yang masih kosong di pengaturan, beserta label formulir asal yang memintanya. */
export interface MissingPersonalField extends PersonalFieldDef {
  formLabels: string[];
}

/** Kode negara atau kode panggilan telepon bukan nomor telepon dan bukan nama negara. */
const DIAL_CODE = /\b(?:country|dial(?:ing)?|calling|area|phone)\s+code\b|\bkode\s+(?:negara|telepon|telp|area|panggilan)\b/i;
/** "Email address", "Website address", "IP address" bukan alamat tempat tinggal. */
const NOT_A_HOME_ADDRESS = /\b(?:e-?mail|web(?:site)?|url|ip)\s+address\b/i;
// STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/personalDataFields.test.ts) | E2E BELUM
/**
 * Label tentang hal lain atau orang lain: kewarganegaraan, tempat lahir, kontak darurat, perusahaan/pemberi kerja,
 * pasangan, referensi, wali. Perencana backend juga tidak mengisinya dari Data Pribadi (COUNTRY_LABEL_RE dan
 * OTHER_PERSON_CONTEXT_RE di backend/services/extension-planner.ts), jadi modal tidak boleh memintanya (review REQ-053).
 */
const OTHER_CONTEXT =
  /\b(?:citizen(?:ship)?|nationality|kewarganegaraan|warga negara|birth|born|lahir|emergency|darurat|employer|company|perusahaan|kantor|office|work|business|spouse|suami|istri|reference|references|referee|referensi|guardian|wali|parent|orang tua|next of kin|billing|shipping|mailing)\b/i;
/** Kalimat tanya, bukan nama isian. */
const QUESTION = /\?\s*$|^\s*(?:are|do|does|did|have|has|will|can|could|would|is|apakah|bersedia)\b/i;

const RULES: ReadonlyArray<readonly [PersonalFieldKey, RegExp]> = [
  ["first_name", /\b(?:first name|given name|forename|nama depan)\b/i],
  ["last_name", /\b(?:last name|family name|surname|nama belakang)\b/i],
  ["phone_number", /\b(?:phone|mobile|telephone|telepon|telpon|no\.? ?hp|nomor hp)\b/i],
  ["zipcode", /\b(?:zip|postal|post code|kode pos)\b/i],
  ["street", /\b(?:address|alamat)\b/i],
  ["current_city", /\b(?:city|kota)\b/i],
  ["country", /\b(?:country|negara)\b/i],
];

/** Kolom pengaturan untuk label isian formulir, atau null bila bukan satu isian Data Pribadi yang jelas. */
export function personalFieldForLabel(label: unknown): PersonalFieldKey | null {
  if (!isPersonalDataLabel(label)) return null;
  const text = (label as string).trim();
  if (QUESTION.test(text) || DIAL_CODE.test(text) || OTHER_CONTEXT.test(text)) return null;
  const hits: PersonalFieldKey[] = [];
  for (const [key, pattern] of RULES) {
    if (key === "street" && NOT_A_HOME_ADDRESS.test(text)) continue;
    if (pattern.test(text)) hits.push(key);
  }
  return hits.length === 1 ? hits[0] : null;
}

/** Nilai pengaturan yang dianggap terisi: teks tidak kosong atau angka. */
export function isFilledSetting(value: unknown): boolean {
  if (typeof value === "string") return value.trim() !== "";
  return typeof value === "number" && Number.isFinite(value);
}

/** Kolom unik yang diminta label-label ini, urutan kemunculan dijaga. */
export function personalFieldKeys(labels: ReadonlyArray<unknown> | null | undefined): PersonalFieldKey[] {
  const seen = new Set<PersonalFieldKey>();
  for (const label of labels ?? []) {
    const key = personalFieldForLabel(label);
    if (key) seen.add(key);
  }
  return [...seen];
}

/**
 * Isian yang perlu dilengkapi: kolom unik dari label-label kosong, urutan kemunculan dijaga, hanya yang masih
 * kosong di pengaturan. `settings` null berarti belum ada baris pengaturan (semua kosong).
 */
export function missingPersonalFields(
  emptyLabels: ReadonlyArray<unknown> | null | undefined,
  settings: Readonly<Record<string, unknown>> | null | undefined,
): MissingPersonalField[] {
  const byKey = new Map<PersonalFieldKey, string[]>();
  for (const raw of emptyLabels ?? []) {
    const key = personalFieldForLabel(raw);
    if (!key) continue;
    const label = (raw as string).trim();
    const list = byKey.get(key) ?? [];
    if (!list.includes(label)) list.push(label);
    byKey.set(key, list);
  }
  const out: MissingPersonalField[] = [];
  for (const [key, formLabels] of byKey) {
    if (isFilledSetting(settings?.[key])) continue;
    out.push({ ...PERSONAL_FIELDS[key], formLabels });
  }
  return out;
}

/** true bila label ini dipetakan ke kolom yang sudah terisi di pengaturan (agen mengisinya dari sana). */
export function personalFieldCovered(label: unknown, settings: Readonly<Record<string, unknown>> | null | undefined): boolean {
  const key = personalFieldForLabel(label);
  return key !== null && isFilledSetting(settings?.[key]);
}

/** Karakter yang sama dengan validasi telepon di halaman Profil (src/lib/profileForms.ts). */
export const PHONE_PATTERN = /^\+?[0-9\s\-()]{6,25}$/;
export const PHONE_MIN_DIGITS = 6;
export const PHONE_MAX_DIGITS = 15;
const ZIPCODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}[A-Za-z0-9]$/;

export const PHONE_ERROR = "Nomor telepon tidak valid. Contoh: +62 812 3456 7890.";
export const ZIPCODE_ERROR = "Kode pos tidak valid. Pakai huruf, angka, spasi, atau tanda hubung (3 sampai 12 karakter).";

/** true bila nomor telepon memakai karakter yang wajar dan punya 6 sampai 15 angka. */
export function isValidPhone(value: string): boolean {
  const text = value.trim();
  if (!PHONE_PATTERN.test(text)) return false;
  const digits = text.replace(/\D/g, "").length;
  return digits >= PHONE_MIN_DIGITS && digits <= PHONE_MAX_DIGITS;
}

/** Pesan galat untuk satu isian, atau null bila kosong (dilewati) atau valid. */
export function validatePersonalValue(key: PersonalFieldKey, raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const def = PERSONAL_FIELDS[key];
  if (key === "phone_number") return isValidPhone(value) ? null : PHONE_ERROR;
  if (key === "zipcode") return ZIPCODE_PATTERN.test(value) ? null : ZIPCODE_ERROR;
  if (value.length > def.maxLength) return `${def.label} terlalu panjang (maksimal ${def.maxLength} karakter).`;
  if (!/\p{L}/u.test(value)) return `${def.label} belum valid. Tulis dengan huruf.`;
  return null;
}

/** Galat per kolom untuk semua isian yang terisi. Objek kosong berarti semuanya valid. */
export function validatePersonalValues(
  fields: ReadonlyArray<Pick<PersonalFieldDef, "key">>,
  values: Readonly<Record<string, string | undefined>>,
): Partial<Record<PersonalFieldKey, string>> {
  const errors: Partial<Record<PersonalFieldKey, string>> = {};
  for (const { key } of fields) {
    const message = validatePersonalValue(key, values[key] ?? "");
    if (message) errors[key] = message;
  }
  return errors;
}

/** Isi PUT /api/automation/settings: hanya kolom yang diisi, dirapikan (spasi ganda jadi satu). Kolom kosong tidak dikirim. */
export function buildPersonalPatch(
  fields: ReadonlyArray<Pick<PersonalFieldDef, "key">>,
  values: Readonly<Record<string, string | undefined>>,
): Partial<Record<PersonalFieldKey, string>> {
  const patch: Partial<Record<PersonalFieldKey, string>> = {};
  for (const { key } of fields) {
    const value = (values[key] ?? "").replace(/\s+/g, " ").trim();
    if (value) patch[key] = value;
  }
  return patch;
}

/** Teks tampilan di modal persetujuan. Disatukan di sini supaya mudah dites dan dirujuk panduan UAT. */
export const PERSONAL_FORM_TEXT = {
  title: "Lengkapi data pribadi",
  intro: "Isian di bawah kosong karena Data Pribadimu belum lengkap. Isi sekali di sini, lalu agen memakainya di semua lamaran. Menyimpan tidak menyetujui lamaran.",
  loading: "Memuat data pribadi...",
  save: "Simpan data pribadi",
  saving: "Menyimpan...",
  saved: "Tersimpan. Agen memakai data ini saat mengisi formulir sesudah kamu menyetujui.",
  nothingToSave: "Isi minimal satu isian dulu, lalu simpan.",
  saveFailed: "Data pribadi belum tersimpan. Coba lagi.",
  openSettings: "Buka Pengaturan Agen",
  covered: "(diisi dari Data Pribadi saat agen mengisi formulir)",
  formLabelsPrefix: "Isian formulir:",
} as const;

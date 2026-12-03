import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PERSONAL_FIELDS,
  PERSONAL_FORM_TEXT,
  buildPersonalPatch,
  isFilledSetting,
  isValidPhone,
  missingPersonalFields,
  personalFieldCovered,
  personalFieldForLabel,
  personalFieldKeys,
  validatePersonalValue,
  validatePersonalValues,
} from "../src/lib/personalDataFields.ts";
import { isPersonalDataLabel } from "../src/lib/personalData.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("personalFieldForLabel: label formulir Greenhouse, Lever, dan Indonesia dipetakan ke kolom pengaturan", () => {
  const cases: Array<[string, string]> = [
    ["Phone", "phone_number"],
    ["Phone number", "phone_number"],
    ["Mobile number", "phone_number"],
    ["Mobile Phone", "phone_number"],
    ["Telephone", "phone_number"],
    ["Nomor HP", "phone_number"],
    ["No. HP", "phone_number"],
    ["Nomor telepon", "phone_number"],
    ["City", "current_city"],
    ["Current city", "current_city"],
    ["Location (City)", "current_city"],
    ["Kota", "current_city"],
    ["Kota domisili", "current_city"],
    ["Country", "country"],
    ["Country of residence", "country"],
    ["Negara", "country"],
    ["Address", "street"],
    ["Street address", "street"],
    ["Alamat", "street"],
    ["Alamat jalan", "street"],
    ["Zip", "zipcode"],
    ["Zip code", "zipcode"],
    ["Postal code", "zipcode"],
    ["ZIP/Postal Code", "zipcode"],
    ["Post code", "zipcode"],
    ["Kode pos", "zipcode"],
    ["First name", "first_name"],
    ["Preferred first name", "first_name"],
    ["Given name", "first_name"],
    ["Nama depan", "first_name"],
    ["Last name", "last_name"],
    ["Surname", "last_name"],
    ["Family name", "last_name"],
    ["Nama belakang", "last_name"],
  ];
  for (const [label, key] of cases) assert.equal(personalFieldForLabel(label), key, label);
});

test("personalFieldForLabel: label yang bukan satu isian Data Pribadi tidak dipetakan", () => {
  const none = [
    "LinkedIn Profile",
    "Website",
    "Portfolio URL",
    "Email",
    "Email address",
    "E-mail",
    "Alamat email",
    "Cover letter",
    "Resume/CV",
    "Are you authorized to work in Indonesia?",
    "Are you located in this country?",
    "Are you legally authorized to work in the country",
    "Do you now or will you require visa sponsorship?",
    "Which cities are you available to work in",
    "Is your phone number on WhatsApp?",
    "Phone country code",
    "Country code",
    "Kode negara",
    "Dialing code",
    "City / Country",
    "Mailing address, city",
    "IP address",
    "Full name",
    "Languages",
    "",
    "   ",
  ];
  for (const label of none) assert.equal(personalFieldForLabel(label), null, JSON.stringify(label));
  for (const value of [null, undefined, 42, {}, []]) assert.equal(personalFieldForLabel(value), null);
});

// Review sesi utama REQ-053 (3 Des 2026): label tentang hal atau orang lain dipetakan terlalu luas.
test("REQ-053: kewarganegaraan, tempat lahir, kontak darurat, perusahaan, pasangan, referensi tidak dipetakan", () => {
  for (const label of [
    "Country of citizenship",
    "Country of birth",
    "Nationality",
    "City of birth",
    "Company city",
    "Emergency contact phone",
    "Employer address",
    "Spouse phone",
    "Reference phone number",
    "Kota lahir",
    "Nomor HP kontak darurat",
    "Alamat perusahaan",
    "Work phone",
    "Mailing address",
  ]) {
    assert.equal(personalFieldForLabel(label), null, label);
  }
  // Isian milik pelamar sendiri tetap dipetakan.
  assert.equal(personalFieldForLabel("Phone"), "phone_number");
  assert.equal(personalFieldForLabel("Country"), "country");
  assert.equal(personalFieldForLabel("Location (City)"), "current_city");
  // Label yang tidak dipetakan tidak diminta dan tidak ditandai "diisi dari Data Pribadi".
  assert.deepEqual(missingPersonalFields(["Country of citizenship", "Emergency contact phone"], {}), []);
  assert.equal(personalFieldCovered("Country of birth", { country: "Indonesia" }), false);
});

test("personalFieldForLabel: hanya label yang juga dianggap Data Pribadi oleh petunjuk lama", () => {
  const labels = ["Phone", "Location (City)", "Country", "Zip code", "Nama depan", "LinkedIn Profile", "Email", "Are you authorized to work in Indonesia?"];
  for (const label of labels) {
    if (personalFieldForLabel(label)) assert.equal(isPersonalDataLabel(label), true, label);
  }
});

test("personalFieldKeys: kolom unik, urutan kemunculan dijaga", () => {
  assert.deepEqual(
    personalFieldKeys(["Phone", "LinkedIn Profile", "Country", "Mobile", "City", "Are you authorized to work in Indonesia?"]),
    ["phone_number", "country", "current_city"],
  );
  assert.deepEqual(personalFieldKeys([]), []);
  assert.deepEqual(personalFieldKeys(null), []);
  assert.deepEqual(personalFieldKeys(undefined), []);
});

test("missingPersonalFields: hanya kolom yang masih kosong di pengaturan, unik, urutan asli", () => {
  const labels = ["Country", "LinkedIn Profile", "Phone", "Mobile number", "Location (City)", "Zip code"];
  const all = missingPersonalFields(labels, {});
  assert.deepEqual(all.map((f) => f.key), ["country", "phone_number", "current_city", "zipcode"]);
  assert.deepEqual(all[1].formLabels, ["Phone", "Mobile number"]);
  assert.equal(all[1].label, "Nomor telepon");
  assert.equal(all[1].autoComplete, "tel");
  assert.equal(all[1].inputMode, "tel");
  assert.equal(all[0].autoComplete, "country-name");
  assert.equal(all[2].autoComplete, "address-level2");
  assert.equal(all[3].autoComplete, "postal-code");

  const partial = missingPersonalFields(labels, { country: "Indonesia", phone_number: "   ", current_city: "Sleman", zipcode: "" });
  assert.deepEqual(partial.map((f) => f.key), ["phone_number", "zipcode"]);

  assert.deepEqual(missingPersonalFields(labels, { country: "Indonesia", phone_number: "+62 812 3456 7890", current_city: "Sleman", zipcode: "55281" }), []);
  assert.deepEqual(missingPersonalFields(labels, null).map((f) => f.key), ["country", "phone_number", "current_city", "zipcode"]);
  assert.deepEqual(missingPersonalFields(["LinkedIn Profile", "Email"], {}), []);
  assert.deepEqual(missingPersonalFields(null, {}), []);
});

test("missingPersonalFields: kunci lain di pengaturan tidak memengaruhi, label nama dipetakan ke nama", () => {
  const out = missingPersonalFields(["First name", "Last name", "Address"], { desired_salary: 5000000, require_visa: "no", first_name: "Budi" });
  assert.deepEqual(out.map((f) => f.key), ["last_name", "street"]);
});

test("isFilledSetting: teks kosong atau spasi dan nilai bukan teks dianggap kosong, angka terisi", () => {
  assert.equal(isFilledSetting("x"), true);
  assert.equal(isFilledSetting(" "), false);
  assert.equal(isFilledSetting(""), false);
  assert.equal(isFilledSetting(null), false);
  assert.equal(isFilledSetting(undefined), false);
  assert.equal(isFilledSetting(0), true);
  assert.equal(isFilledSetting(Number.NaN), false);
  assert.equal(isFilledSetting({}), false);
});

test("personalFieldCovered: label dipetakan dan kolomnya terisi di pengaturan", () => {
  assert.equal(personalFieldCovered("Phone", { phone_number: "+62 812 3456 7890" }), true);
  assert.equal(personalFieldCovered("Phone", { phone_number: "" }), false);
  assert.equal(personalFieldCovered("Phone", {}), false);
  assert.equal(personalFieldCovered("Phone", null), false);
  assert.equal(personalFieldCovered("LinkedIn Profile", { phone_number: "1" }), false);
});

test("isValidPhone: angka, spasi, plus, strip, kurung; 6 sampai 15 angka", () => {
  for (const ok of ["+62 812 3456 7890", "0812-3456-7890", "(0274) 123456", "081234567890", "+6281234567890", "123456"]) {
    assert.equal(isValidPhone(ok), true, ok);
  }
  for (const bad of ["", "12345", "abc", "0812 abc 7890", "+", "()-()-()", "08123456789012345678", "+62 812 3456 7890 ext 12", "62+812345678"]) {
    assert.equal(isValidPhone(bad), false, bad);
  }
});

test("validatePersonalValue: kosong dilewati, telepon dan kode pos dicek bentuknya, teks harus memuat huruf", () => {
  assert.equal(validatePersonalValue("phone_number", ""), null);
  assert.equal(validatePersonalValue("phone_number", "  "), null);
  assert.equal(validatePersonalValue("phone_number", "+62 812 3456 7890"), null);
  assert.match(validatePersonalValue("phone_number", "halo") ?? "", /^Nomor telepon tidak valid/);
  assert.equal(validatePersonalValue("zipcode", "55281"), null);
  assert.equal(validatePersonalValue("zipcode", "SW1A 1AA"), null);
  assert.match(validatePersonalValue("zipcode", "1") ?? "", /^Kode pos tidak valid/);
  assert.match(validatePersonalValue("zipcode", "55 281 !") ?? "", /^Kode pos tidak valid/);
  assert.equal(validatePersonalValue("country", "Indonesia"), null);
  assert.equal(validatePersonalValue("current_city", "Yogyakarta"), null);
  assert.equal(validatePersonalValue("first_name", "Siti Nur"), null);
  assert.equal(validatePersonalValue("street", "Jl. Kaliurang Km 5 No. 3"), null);
  assert.equal(validatePersonalValue("last_name", "Müller"), null);
  assert.equal(validatePersonalValue("country", "12345"), "Negara belum valid. Tulis dengan huruf.");
  assert.equal(validatePersonalValue("current_city", "x".repeat(81)), "Kota tempat tinggal terlalu panjang (maksimal 80 karakter).");
});

test("validatePersonalValues dan buildPersonalPatch: hanya isian yang diisi, spasi dirapikan, kolom kosong tidak dikirim", () => {
  const fields = [{ key: "phone_number" as const }, { key: "country" as const }, { key: "zipcode" as const }];
  assert.deepEqual(validatePersonalValues(fields, { phone_number: "+62 812 3456 7890", country: "Indonesia", zipcode: "" }), {});
  const errors = validatePersonalValues(fields, { phone_number: "halo", country: "Indonesia" });
  assert.deepEqual(Object.keys(errors), ["phone_number"]);
  assert.deepEqual(
    buildPersonalPatch(fields, { phone_number: "  +62  812 3456 7890 ", country: " Indonesia ", zipcode: "   " }),
    { phone_number: "+62 812 3456 7890", country: "Indonesia" },
  );
  assert.deepEqual(buildPersonalPatch(fields, {}), {});
  // kunci di luar daftar isian tidak ikut terkirim
  assert.deepEqual(buildPersonalPatch(fields, { phone_number: "123456", desired_salary: "999" }), { phone_number: "123456" });
});

test("PERSONAL_FIELDS: label Indonesia sama dengan tab Data Pribadi di Pengaturan Agen", () => {
  const src = read("../src/routes/automation-settings.tsx");
  const expected: Array<[keyof typeof PERSONAL_FIELDS, string]> = [
    ["first_name", "Nama depan"],
    ["last_name", "Nama belakang"],
    ["phone_number", "Nomor telepon"],
    ["current_city", "Kota tempat tinggal"],
    ["street", "Alamat jalan"],
    ["zipcode", "Kode pos"],
    ["country", "Negara"],
  ];
  for (const [key, label] of expected) {
    assert.equal(PERSONAL_FIELDS[key].label, label);
    assert.match(src, new RegExp(`label="${label}" value=\\{settings\\.${key} \\|\\| ''\\}`), key);
  }
});

test("teks modal: Indonesia, tanpa em dash dan tanpa tanda seru", () => {
  for (const text of Object.values(PERSONAL_FORM_TEXT)) {
    assert.doesNotMatch(text, /—|!/);
  }
  assert.equal(PERSONAL_FORM_TEXT.title, "Lengkapi data pribadi");
  assert.equal(PERSONAL_FORM_TEXT.save, "Simpan data pribadi");
  assert.equal(PERSONAL_FORM_TEXT.saved, "Tersimpan. Agen memakai data ini saat mengisi formulir sesudah kamu menyetujui.");
  assert.equal(PERSONAL_FORM_TEXT.openSettings, "Buka Pengaturan Agen");
  assert.equal(PERSONAL_FORM_TEXT.covered, "(diisi dari Data Pribadi saat agen mengisi formulir)");
});

test("ApprovalReviewModal: formulir inline memakai fungsi murni dan menyimpan lewat updateSettings, tanpa memanggil approve", () => {
  const src = read("../src/components/ApprovalReviewModal.tsx");
  assert.match(src, /from '@\/lib\/personalDataFields'/);
  assert.match(src, /automationApi\.updateSettings\(patch\)/);
  assert.match(src, /automationApi\s*\.getSettings\(\)/);
  assert.match(src, /search=\{\{ dari: 'persetujuan' \}\}/);
  // menyimpan data pribadi tidak menyetujui: handler simpan tidak menyentuh approveApplication
  const save = src.slice(src.indexOf("const submit = async"), src.indexOf("const submit = async") + 1200);
  assert.doesNotMatch(save, /approveApplication|onApproved/);
});

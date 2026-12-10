// Tes unit + pembaca-source untuk src/lib/personalDataFields.ts (pemetaan label formulir lowongan ke kolom Data Pribadi di pengaturan agen, deteksi kolom yang masih kosong, validasi, dan pembuat tambalan simpan) dan src/lib/personalData.ts.
// Label formulir dari Greenhouse, Lever, dan portal Indonesia dipakai sebagai data uji. Bagian akhir membaca source layar pengaturan dan modal persetujuan sebagai teks lalu mencocokkan regex.
// Jalankan: node --test pada file tes ini. Padanan Laravel: unit test pemetaan nama kolom ke atribut model dan aturan validasi FormRequest, dengan data provider untuk daftar label.
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import { readFileSync } from "node:fs"; // baca berkas dari disk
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

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper: baca file relatif sebagai teks

// personalFieldForLabel: label formulir Greenhouse, Lever, dan Indonesia dipetakan ke kolom pengaturan.
test("personalFieldForLabel: label formulir Greenhouse, Lever, dan Indonesia dipetakan ke kolom pengaturan", () => {
  const cases: Array<[string, string]> = [ // pasangan label formulir dan kolom yang diharapkan
    ["Phone", "phone_number"], // nomor telepon
    ["Phone number", "phone_number"],
    ["Mobile number", "phone_number"],
    ["Mobile Phone", "phone_number"],
    ["Telephone", "phone_number"],
    ["Nomor HP", "phone_number"],
    ["No. HP", "phone_number"],
    ["Nomor telepon", "phone_number"],
    ["City", "current_city"], // kota tempat tinggal
    ["Current city", "current_city"],
    ["Location (City)", "current_city"],
    ["Kota", "current_city"],
    ["Kota domisili", "current_city"],
    ["Country", "country"], // negara
    ["Country of residence", "country"],
    ["Negara", "country"],
    ["Address", "street"], // alamat jalan
    ["Street address", "street"],
    ["Alamat", "street"],
    ["Alamat jalan", "street"],
    ["Zip", "zipcode"], // kode pos
    ["Zip code", "zipcode"],
    ["Postal code", "zipcode"],
    ["ZIP/Postal Code", "zipcode"],
    ["Post code", "zipcode"],
    ["Kode pos", "zipcode"],
    ["First name", "first_name"], // nama depan
    ["Preferred first name", "first_name"],
    ["Given name", "first_name"],
    ["Nama depan", "first_name"],
    ["Last name", "last_name"], // nama belakang
    ["Surname", "last_name"],
    ["Family name", "last_name"],
    ["Nama belakang", "last_name"],
  ];
  for (const [label, key] of cases) assert.equal(personalFieldForLabel(label), key, label); // tiap label harus jatuh ke kolom yang benar
});

// personalFieldForLabel: label yang bukan satu isian Data Pribadi tidak dipetakan.
test("personalFieldForLabel: label yang bukan satu isian Data Pribadi tidak dipetakan", () => {
  const none = [ // label yang sengaja tidak dipetakan
    "LinkedIn Profile", // tautan dan berkas, bukan data pribadi
    "Website",
    "Portfolio URL",
    "Email",
    "Email address",
    "E-mail",
    "Alamat email",
    "Cover letter",
    "Resume/CV",
    "Are you authorized to work in Indonesia?", // pertanyaan ya atau tidak, bukan isian
    "Are you located in this country?",
    "Are you legally authorized to work in the country",
    "Do you now or will you require visa sponsorship?",
    "Which cities are you available to work in",
    "Is your phone number on WhatsApp?",
    "Phone country code", // kode negara dan pertanyaan campuran
    "Country code",
    "Kode negara",
    "Dialing code",
    "City / Country",
    "Mailing address, city",
    "IP address",
    "Full name", // nama lengkap tidak dipetakan
    "Languages",
    "", // teks kosong
    "   ",
  ];
  for (const label of none) assert.equal(personalFieldForLabel(label), null, JSON.stringify(label)); // semua harus null
  for (const value of [null, undefined, 42, {}, []]) assert.equal(personalFieldForLabel(value), null); // nilai bukan teks juga null
});

// Review sesi utama REQ-053 (3 Des 2026): label tentang hal atau orang lain dipetakan terlalu luas.
test("REQ-053: kewarganegaraan, tempat lahir, kontak darurat, perusahaan, pasangan, referensi tidak dipetakan", () => {
  for (const label of [ // daftar label yang harus tetap null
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
    assert.equal(personalFieldForLabel(label), null, label); // tidak dipetakan
  }
  // Isian milik pelamar sendiri tetap dipetakan.
  assert.equal(personalFieldForLabel("Phone"), "phone_number"); // isian milik pelamar sendiri tetap dipetakan
  assert.equal(personalFieldForLabel("Country"), "country");
  assert.equal(personalFieldForLabel("Location (City)"), "current_city");
  // Label yang tidak dipetakan tidak diminta dan tidak ditandai "diisi dari Data Pribadi".
  assert.deepEqual(missingPersonalFields(["Country of citizenship", "Emergency contact phone"], {}), []); // label yang tidak dipetakan tidak diminta
  assert.equal(personalFieldCovered("Country of birth", { country: "Indonesia" }), false); // dan tidak ditandai sudah tercakup
});

// Pemetaan baru hanya mengenali label yang juga dianggap Data Pribadi oleh petunjuk lama.
test("personalFieldForLabel: hanya label yang juga dianggap Data Pribadi oleh petunjuk lama", () => {
  const labels = ["Phone", "Location (City)", "Country", "Zip code", "Nama depan", "LinkedIn Profile", "Email", "Are you authorized to work in Indonesia?"]; // label contoh campuran
  for (const label of labels) {
    if (personalFieldForLabel(label)) assert.equal(isPersonalDataLabel(label), true, label); // yang terpetakan harus dikenali petunjuk lama
  }
});

// personalFieldKeys: kolom unik dengan urutan kemunculan dijaga.
test("personalFieldKeys: kolom unik, urutan kemunculan dijaga", () => {
  assert.deepEqual(
    personalFieldKeys(["Phone", "LinkedIn Profile", "Country", "Mobile", "City", "Are you authorized to work in Indonesia?"]), // label campuran dengan kembaran
    ["phone_number", "country", "current_city"], // hasil unik berurutan
  );
  assert.deepEqual(personalFieldKeys([]), []); // daftar kosong
  assert.deepEqual(personalFieldKeys(null), []); // null aman
  assert.deepEqual(personalFieldKeys(undefined), []);
});

// missingPersonalFields: hanya kolom yang masih kosong di pengaturan, unik, dan berurutan.
test("missingPersonalFields: hanya kolom yang masih kosong di pengaturan, unik, urutan asli", () => {
  const labels = ["Country", "LinkedIn Profile", "Phone", "Mobile number", "Location (City)", "Zip code"]; // label campuran
  const all = missingPersonalFields(labels, {}); // pengaturan kosong
  assert.deepEqual(all.map((f) => f.key), ["country", "phone_number", "current_city", "zipcode"]); // empat kolom kosong
  assert.deepEqual(all[1].formLabels, ["Phone", "Mobile number"]); // dua label menuju kolom telepon
  assert.equal(all[1].label, "Nomor telepon"); // label tampilan dalam bahasa Indonesia
  assert.equal(all[1].autoComplete, "tel"); // atribut autocomplete untuk telepon
  assert.equal(all[1].inputMode, "tel");
  assert.equal(all[0].autoComplete, "country-name"); // atribut untuk negara
  assert.equal(all[2].autoComplete, "address-level2");
  assert.equal(all[3].autoComplete, "postal-code");

  const partial = missingPersonalFields(labels, { country: "Indonesia", phone_number: "   ", current_city: "Sleman", zipcode: "" }); // sebagian sudah terisi, nilai spasi dianggap kosong
  assert.deepEqual(partial.map((f) => f.key), ["phone_number", "zipcode"]); // hanya telepon dan kode pos yang tersisa

  assert.deepEqual(missingPersonalFields(labels, { country: "Indonesia", phone_number: "+62 812 3456 7890", current_city: "Sleman", zipcode: "55281" }), []);
  assert.deepEqual(missingPersonalFields(labels, null).map((f) => f.key), ["country", "phone_number", "current_city", "zipcode"]);
  assert.deepEqual(missingPersonalFields(["LinkedIn Profile", "Email"], {}), []); // tanpa label data pribadi: kosong
  assert.deepEqual(missingPersonalFields(null, {}), []); // null: kosong
});

// missingPersonalFields: kunci lain di pengaturan tidak memengaruhi, dan label nama dipetakan ke nama.
test("missingPersonalFields: kunci lain di pengaturan tidak memengaruhi, label nama dipetakan ke nama", () => {
  const out = missingPersonalFields(["First name", "Last name", "Address"], { desired_salary: 5000000, require_visa: "no", first_name: "Budi" }); // pengaturan berisi kunci yang tidak terkait
  assert.deepEqual(out.map((f) => f.key), ["last_name", "street"]); // hanya kolom yang memang kosong
});

// isFilledSetting: teks kosong, spasi, dan nilai bukan teks dianggap kosong, sedangkan angka terisi.
test("isFilledSetting: teks kosong atau spasi dan nilai bukan teks dianggap kosong, angka terisi", () => {
  assert.equal(isFilledSetting("x"), true); // teks terisi
  assert.equal(isFilledSetting(" "), false); // spasi saja: kosong
  assert.equal(isFilledSetting(""), false);
  assert.equal(isFilledSetting(null), false);
  assert.equal(isFilledSetting(undefined), false);
  assert.equal(isFilledSetting(0), true); // angka nol: terisi
  assert.equal(isFilledSetting(Number.NaN), false); // NaN: kosong
  assert.equal(isFilledSetting({}), false); // objek: kosong
});

// personalFieldCovered: label dipetakan dan kolomnya terisi di pengaturan.
test("personalFieldCovered: label dipetakan dan kolomnya terisi di pengaturan", () => {
  assert.equal(personalFieldCovered("Phone", { phone_number: "+62 812 3456 7890" }), true); // kolom telepon terisi
  assert.equal(personalFieldCovered("Phone", { phone_number: "" }), false); // kolom telepon kosong
  assert.equal(personalFieldCovered("Phone", {}), false);
  assert.equal(personalFieldCovered("Phone", null), false); // pengaturan null
  assert.equal(personalFieldCovered("LinkedIn Profile", { phone_number: "1" }), false); // label yang tidak dipetakan
});

// isValidPhone: angka, spasi, plus, strip, dan kurung, dengan 6 sampai 15 angka.
test("isValidPhone: angka, spasi, plus, strip, kurung; 6 sampai 15 angka", () => {
  for (const ok of ["+62 812 3456 7890", "0812-3456-7890", "(0274) 123456", "081234567890", "+6281234567890", "123456"]) { // nomor yang sah
    assert.equal(isValidPhone(ok), true, ok);
  }
  for (const bad of ["", "12345", "abc", "0812 abc 7890", "+", "()-()-()", "08123456789012345678", "+62 812 3456 7890 ext 12", "62+812345678"]) { // nomor yang tidak sah
    assert.equal(isValidPhone(bad), false, bad);
  }
});

// validatePersonalValue: kosong dilewati, telepon dan kode pos dicek bentuknya, dan teks harus memuat huruf.
test("validatePersonalValue: kosong dilewati, telepon dan kode pos dicek bentuknya, teks harus memuat huruf", () => {
  assert.equal(validatePersonalValue("phone_number", ""), null); // kosong dilewati
  assert.equal(validatePersonalValue("phone_number", "  "), null);
  assert.equal(validatePersonalValue("phone_number", "+62 812 3456 7890"), null); // telepon sah
  assert.match(validatePersonalValue("phone_number", "halo") ?? "", /^Nomor telepon tidak valid/); // telepon tidak sah
  assert.equal(validatePersonalValue("zipcode", "55281"), null); // kode pos angka
  assert.equal(validatePersonalValue("zipcode", "SW1A 1AA"), null); // kode pos gaya Inggris
  assert.match(validatePersonalValue("zipcode", "1") ?? "", /^Kode pos tidak valid/); // kode pos terlalu pendek
  assert.match(validatePersonalValue("zipcode", "55 281 !") ?? "", /^Kode pos tidak valid/);
  assert.equal(validatePersonalValue("country", "Indonesia"), null);
  assert.equal(validatePersonalValue("current_city", "Yogyakarta"), null);
  assert.equal(validatePersonalValue("first_name", "Siti Nur"), null); // nama depan dengan spasi
  assert.equal(validatePersonalValue("street", "Jl. Kaliurang Km 5 No. 3"), null);
  assert.equal(validatePersonalValue("last_name", "Müller"), null); // huruf beraksen diterima
  assert.equal(validatePersonalValue("country", "12345"), "Negara belum valid. Tulis dengan huruf."); // negara berisi angka saja ditolak
  assert.equal(validatePersonalValue("current_city", "x".repeat(81)), "Kota tempat tinggal terlalu panjang (maksimal 80 karakter)."); // kota terlalu panjang ditolak
});

// validatePersonalValues dan buildPersonalPatch: hanya isian yang diisi, spasi dirapikan, dan kolom kosong tidak dikirim.
test("validatePersonalValues dan buildPersonalPatch: hanya isian yang diisi, spasi dirapikan, kolom kosong tidak dikirim", () => {
  const fields = [{ key: "phone_number" as const }, { key: "country" as const }, { key: "zipcode" as const }]; // tiga kolom yang diisi
  assert.deepEqual(validatePersonalValues(fields, { phone_number: "+62 812 3456 7890", country: "Indonesia", zipcode: "" }), {}); // semua sah: tanpa galat
  const errors = validatePersonalValues(fields, { phone_number: "halo", country: "Indonesia" }); // telepon salah
  assert.deepEqual(Object.keys(errors), ["phone_number"]); // hanya telepon yang bergalat
  assert.deepEqual( // tambalan simpan dari isian dengan spasi berlebih
    buildPersonalPatch(fields, { phone_number: "  +62  812 3456 7890 ", country: " Indonesia ", zipcode: "   " }),
    { phone_number: "+62 812 3456 7890", country: "Indonesia" }, // kolom kosong tidak ikut
  );
  assert.deepEqual(buildPersonalPatch(fields, {}), {}); // tanpa isian: tambalan kosong
  // kunci di luar daftar isian tidak ikut terkirim
  assert.deepEqual(buildPersonalPatch(fields, { phone_number: "123456", desired_salary: "999" }), { phone_number: "123456" });
});

// PERSONAL_FIELDS: label Indonesia sama dengan tab Data Pribadi di Pengaturan Agen.
test("PERSONAL_FIELDS: label Indonesia sama dengan tab Data Pribadi di Pengaturan Agen", () => {
  const src = read("../src/routes/automation-settings.tsx"); // teks layar pengaturan agen
  const expected: Array<[keyof typeof PERSONAL_FIELDS, string]> = [ // pasangan kolom dan label yang diharapkan
    ["first_name", "Nama depan"],
    ["last_name", "Nama belakang"],
    ["phone_number", "Nomor telepon"],
    ["current_city", "Kota tempat tinggal"],
    ["street", "Alamat jalan"],
    ["zipcode", "Kode pos"],
    ["country", "Negara"],
  ];
  for (const [key, label] of expected) { // tiap kolom
    assert.equal(PERSONAL_FIELDS[key].label, label); // label di kode sama dengan yang diharapkan
    assert.match(src, new RegExp(`label="${label}" value=\\{settings\\.${key} \\|\\| ''\\}`), key); // regex: layar pengaturan memakai label dan kolom yang sama
  }
});

// Teks modal: bahasa Indonesia, tanpa em dash dan tanpa tanda seru.
test("teks modal: Indonesia, tanpa em dash dan tanpa tanda seru", () => {
  for (const text of Object.values(PERSONAL_FORM_TEXT)) { // semua teks modal
    assert.doesNotMatch(text, /—|!/); // tanpa em dash atau tanda seru
  }
  assert.equal(PERSONAL_FORM_TEXT.title, "Lengkapi data pribadi"); // judul modal
  assert.equal(PERSONAL_FORM_TEXT.save, "Simpan data pribadi"); // tombol simpan
  assert.equal(PERSONAL_FORM_TEXT.saved, "Tersimpan. Agen memakai data ini saat mengisi formulir sesudah kamu menyetujui."); // pesan tersimpan
  assert.equal(PERSONAL_FORM_TEXT.openSettings, "Buka Pengaturan Agen"); // tombol buka pengaturan
  assert.equal(PERSONAL_FORM_TEXT.covered, "(diisi dari Data Pribadi saat agen mengisi formulir)"); // keterangan kolom yang sudah tercakup
});

// Pembaca-source modal persetujuan: formulir inline memakai fungsi murni dan menyimpan lewat updateSettings, tanpa menyetujui lamaran.
test("ApprovalReviewModal: formulir inline memakai fungsi murni dan menyimpan lewat updateSettings, tanpa memanggil approve", () => {
  const src = read("../src/components/ApprovalReviewModal.tsx"); // teks komponen modal persetujuan
  assert.match(src, /from '@\/lib\/personalDataFields'/); // regex: modal memakai pustaka data pribadi
  assert.match(src, /automationApi\.updateSettings\(patch\)/); // regex: simpan lewat updateSettings
  assert.match(src, /automationApi\s*\.getSettings\(\)/); // regex: baca pengaturan lewat getSettings
  assert.match(src, /search=\{\{ dari: 'persetujuan' \}\}/); // regex: tautan ke pengaturan membawa asal persetujuan
  // menyimpan data pribadi tidak menyetujui: handler simpan tidak menyentuh approveApplication
  const save = src.slice(src.indexOf("const submit = async"), src.indexOf("const submit = async") + 1200); // potong fungsi simpan
  assert.doesNotMatch(save, /approveApplication|onApproved/); // regex: menyimpan tidak menyetujui lamaran
});

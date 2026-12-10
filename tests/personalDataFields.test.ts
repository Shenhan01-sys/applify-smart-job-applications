// ============================================================================
// PENGUJIAN: Pemetaan label Data Pribadi, deteksi kolom kosong, validasi nilai, penyusun patch simpan, & konsistensi UI Pengaturan/Modal Persetujuan
// Menguji source:
//   - src/lib/personalDataFields.ts (PERSONAL_FIELDS, PERSONAL_FORM_TEXT, personalFieldForLabel, personalFieldKeys, missingPersonalFields, isFilledSetting, personalFieldCovered, isValidPhone, validatePersonalValue, validatePersonalValues, buildPersonalPatch)
//   - src/lib/personalData.ts (isPersonalDataLabel)
//   - src/routes/automation-settings.tsx & src/components/ApprovalReviewModal.tsx (diuji lewat pembacaan teks sumber)
// Jenis tes: unit test fungsi murni berbasis daftar label nyata portal ATS (Greenhouse, Lever, Indonesia) + tes pembaca-source (regex).
// Cara menjalankan: node --test tests/personalDataFields.test.ts
// Konsep pengujian:
//   - node:test (test): menjalankan setiap kontrak pemetaan, validasi, dan keterhubungan UI secara terpisah.
//   - node:assert/strict (assert.equal, deepEqual, match, doesNotMatch): memeriksa kecocokan pemetaan label, pesan galat Indonesia, dan pola kode UI.
//   - Tes pembaca-source (readFileSync + regex): memastikan tab Data Pribadi di halaman Pengaturan dan formulir inline di Modal Persetujuan sinkron dengan daftar kolom dan tidak tidak sengaja memanggil approve saat menyimpan.
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit unit test untuk FormRequest validation + data provider pemetaan kolom, ditambah architecture test pada view/controller.
// ============================================================================

// Tes unit + pembaca-source untuk src/lib/personalDataFields.ts (pemetaan label formulir lowongan ke kolom Data Pribadi di pengaturan agen, deteksi kolom yang masih kosong, validasi, dan pembuat tambalan simpan) dan src/lib/personalData.ts.
// Label formulir dari Greenhouse, Lever, dan portal Indonesia dipakai sebagai data uji. Bagian akhir membaca source layar pengaturan dan modal persetujuan sebagai teks lalu mencocokkan regex.
// Jalankan: node --test pada file tes ini. Padanan Laravel (Applify tidak memakai PHP): unit test pemetaan nama kolom ke atribut model dan aturan validasi FormRequest, dengan data provider untuk daftar label.
import { test } from "node:test"; // test runner bawaan Node
import assert from "node:assert/strict"; // assert mode ketat
import { readFileSync } from "node:fs"; // baca berkas dari disk
// Impor seluruh konstanta dan fungsi murni pengelola Data Pribadi yang diuji.
import {
  PERSONAL_FIELDS, // Metadata kolom Data Pribadi (label Indonesia, autocomplete, inputMode).
  PERSONAL_FORM_TEXT, // Kumpulan teks UI bahasa Indonesia untuk modal lengkapi data pribadi.
  buildPersonalPatch, // Pembentuk payload PATCH bersih untuk disimpan ke API pengaturan.
  isFilledSetting, // Pemeriksa apakah nilai pengaturan dianggap terisi.
  isValidPhone, // Validator format nomor telepon internasional/lokal.
  missingPersonalFields, // Pencari daftar kolom Data Pribadi yang masih kosong untuk formulir tertentu.
  personalFieldCovered, // Pemeriksa apakah satu label formulir sudah tercakup di pengaturan pengguna.
  personalFieldForLabel, // Pemeta teks label formulir ke nama kolom pengaturan.
  personalFieldKeys, // Ekstraktor daftar unik nama kolom sesuai urutan kemunculan label.
  validatePersonalValue, // Validator satu nilai kolom Data Pribadi.
  validatePersonalValues, // Validator seluruh nilai formulir Data Pribadi sekaligus.
} from "../src/lib/personalDataFields.ts";
import { isPersonalDataLabel } from "../src/lib/personalData.ts"; // Detektor lama untuk menjaga kompatibilitas mundur.

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper: baca file relatif sebagai teks

// Menjamin: 34 variasi label formulir dari Greenhouse, Lever, dan portal Indonesia dipetakan tepat ke 7 kolom Data Pribadi (`phone_number`, `current_city`, `country`, `street`, `zipcode`, `first_name`, `last_name`).
// Kenapa penting: agar modal Persetujuan bisa otomatis mendeteksi kolom Data Pribadi apa yang belum diisi pengguna dan menawarkannya langsung sebelum agen mengisi formulir portal.
// Input: daftar 34 pasangan [label formulir, kunci kolom pengaturan] dalam bahasa Inggris & Indonesia.
// Harapan: seluruh 34 label mengembalikan kunci kolom pengaturan yang persis sesuai.
test("personalFieldForLabel: label formulir Greenhouse, Lever, dan Indonesia dipetakan ke kolom pengaturan", () => {
  const cases: Array<[string, string]> = [ // pasangan label formulir dan kolom yang diharapkan
    ["Phone", "phone_number"], // Label singkat nomor telepon.
    ["Phone number", "phone_number"], // Label umum Inggris nomor telepon.
    ["Mobile number", "phone_number"], // Variasi mobile number.
    ["Mobile Phone", "phone_number"], // Variasi kapitalisasi mobile phone.
    ["Telephone", "phone_number"], // Variasi formal telephone.
    ["Nomor HP", "phone_number"], // Label umum portal Indonesia.
    ["No. HP", "phone_number"], // Singkatan Indonesia dengan titik.
    ["Nomor telepon", "phone_number"], // Label baku Indonesia.
    ["City", "current_city"], // Label singkat kota tempat tinggal.
    ["Current city", "current_city"], // Label eksplisit kota saat ini.
    ["Location (City)", "current_city"], // Format label Greenhouse untuk kota.
    ["Kota", "current_city"], // Label Indonesia singkat.
    ["Kota domisili", "current_city"], // Label Indonesia domisili.
    ["Country", "country"], // Label singkat negara.
    ["Country of residence", "country"], // Label negara tempat tinggal.
    ["Negara", "country"], // Label Indonesia negara.
    ["Address", "street"], // Label alamat jalan singkat.
    ["Street address", "street"], // Label alamat jalan eksplisit.
    ["Alamat", "street"], // Label Indonesia alamat.
    ["Alamat jalan", "street"], // Label Indonesia alamat jalan.
    ["Zip", "zipcode"], // Label singkat kode pos AS.
    ["Zip code", "zipcode"], // Variasi zip code.
    ["Postal code", "zipcode"], // Variasi internasional postal code.
    ["ZIP/Postal Code", "zipcode"], // Label gabungan garis miring.
    ["Post code", "zipcode"], // Variasi Inggris Raya.
    ["Kode pos", "zipcode"], // Label Indonesia kode pos.
    ["First name", "first_name"], // Label nama depan standar.
    ["Preferred first name", "first_name"], // Label nama panggilan depan di ATS global.
    ["Given name", "first_name"], // Label formal nama depan.
    ["Nama depan", "first_name"], // Label Indonesia nama depan.
    ["Last name", "last_name"], // Label nama belakang standar.
    ["Surname", "last_name"], // Variasi Inggris Raya surname.
    ["Family name", "last_name"], // Variasi formal nama keluarga.
    ["Nama belakang", "last_name"], // Label Indonesia nama belakang.
  ];
  for (const [label, key] of cases) assert.equal(personalFieldForLabel(label), key, label); // Arti: setiap variasi label portal wajib terpetakan akurat ke kolom pengaturan yang sesuai.
});

// Menjamin: label yang bukan satu isian Data Pribadi (tautan profil, email akun, unggah dokumen, pertanyaan ya/tidak, kode negara telepon, kolom gabungan, Full name, teks kosong, dan tipe non-string) tidak pernah dipetakan (mengembalikan null).
// Kenapa penting: mencegah pemetaan berlebihan yang justru meminta ulang data akun/dokumen atau salah menimpa pertanyaan izin kerja/visa dengan alamat tempat tinggal.
// Input: 26 label non-Data-Pribadi ditambah 5 nilai bukan string (`null`, `undefined`, `42`, `{}`, `[]`).
// Harapan: seluruhnya mengembalikan `null`.
test("personalFieldForLabel: label yang bukan satu isian Data Pribadi tidak dipetakan", () => {
  const none = [ // label yang sengaja tidak dipetakan agar tidak salah isi
    "LinkedIn Profile", // Tautan media sosial bukan kolom Data Pribadi dasar.
    "Website", // Tautan situs pribadi.
    "Portfolio URL", // Tautan portofolio.
    "Email", // Email diambil dari akun login, bukan tab Data Pribadi.
    "Email address", // Variasi label email.
    "E-mail", // Variasi tanda hubung email.
    "Alamat email", // Label email Indonesia jangan tertukar dengan alamat jalan.
    "Cover letter", // Surat lamaran punya alur tersendiri.
    "Resume/CV", // Berkas CV bukan input teks Data Pribadi.
    "Are you authorized to work in Indonesia?", // Pertanyaan izin kerja ya/tidak bukan kolom negara.
    "Are you located in this country?", // Pertanyaan lokasi ya/tidak bukan kolom negara.
    "Are you legally authorized to work in the country", // Pertanyaan legalitas kerja.
    "Do you now or will you require visa sponsorship?", // Pertanyaan visa bukan kolom alamat.
    "Which cities are you available to work in", // Pertanyaan preferensi kota bukan kota domisili saat ini.
    "Is your phone number on WhatsApp?", // Pertanyaan ya/tidak jangan tertukar dengan nomor HP.
    "Phone country code", // Kode negara telepon (+62) bukan nomor telepon lengkap.
    "Country code", // Kode negara bukan nama negara.
    "Kode negara", // Versi Indonesia kode negara.
    "Dialing code", // Kode panggil internasional.
    "City / Country", // Kolom gabungan dua nilai tidak boleh diisi satu kolom tunggal.
    "Mailing address, city", // Kolom gabungan alamat + kota.
    "IP address", // Alamat jaringan bukan alamat jalan.
    "Full name", // Nama lengkap diambil dari profil utama, bukan first/last name terpisah.
    "Languages", // Daftar bahasa bukan data pribadi alamat/kontak.
    "", // String kosong.
    "   ", // String hanya spasi.
  ];
  for (const label of none) assert.equal(personalFieldForLabel(label), null, JSON.stringify(label)); // Arti: tidak ada satu pun label non-Data-Pribadi yang salah terpetakan.
  for (const value of [null, undefined, 42, {}, []]) assert.equal(personalFieldForLabel(value), null); // Arti: masukan bertipe rusak/non-string aman mengembalikan null tanpa melempar error.
});

// Review sesi utama (3 Des 2026): label tentang hal atau orang lain dipetakan terlalu luas.
// Menjamin: label yang merujuk ke data legal khusus (kewarganegaraan, tempat lahir) atau data milik orang/entitas lain (kontak darurat, pasangan, referensi, perusahaan, telepon kantor, alamat surat) tidak dipetakan ke Data Pribadi pelamar, sementara label milik pelamar sendiri tetap bekerja.
// Kenapa penting: salah memasukkan nomor HP pelamar ke kolom "Emergency contact phone" atau "Spouse phone", atau negara domisili ke "Country of citizenship", adalah kesalahan faktual serius pada formulir kerja.
// Input: 14 label milik pihak lain/legal khusus, 3 label sah milik pelamar, plus uji `missingPersonalFields` dan `personalFieldCovered`.
// Harapan: seluruh 14 label luar mengembalikan `null`, tidak diminta oleh `missingPersonalFields`, dan `personalFieldCovered` mengembalikan `false`; 3 label sah tetap terpetakan.
test("REQ-053: kewarganegaraan, tempat lahir, kontak darurat, perusahaan, pasangan, referensi tidak dipetakan", () => {
  for (const label of [ // daftar label tentang pihak lain atau fakta legal berbeda yang harus tetap null
    "Country of citizenship", // Kewarganegaraan bisa berbeda dari negara tempat tinggal.
    "Country of birth", // Negara kelahiran bisa berbeda dari negara domisili.
    "Nationality", // Kebangsaan bukan negara tempat tinggal.
    "City of birth", // Kota lahir bisa berbeda dari kota domisili.
    "Company city", // Kota kantor lama bukan kota tempat tinggal pelamar.
    "Emergency contact phone", // Telepon kontak darurat milik orang lain, bukan pelamar.
    "Employer address", // Alamat perusahaan bukan alamat rumah pelamar.
    "Spouse phone", // Nomor telepon pasangan bukan nomor pelamar.
    "Reference phone number", // Nomor pemberi referensi bukan nomor pelamar.
    "Kota lahir", // Versi Indonesia kota lahir.
    "Nomor HP kontak darurat", // Versi Indonesia kontak darurat.
    "Alamat perusahaan", // Versi Indonesia alamat perusahaan.
    "Work phone", // Telepon kantor bukan nomor pribadi.
    "Mailing address", // Alamat surat-menyurat bisa berbeda dari jalan domisili.
  ]) {
    assert.equal(personalFieldForLabel(label), null, label); // Arti: label pihak lain/legal khusus tidak pernah dipetakan ke Data Pribadi pelamar.
  }
  // Isian milik pelamar sendiri tetap dipetakan normal tanpa regresi.
  assert.equal(personalFieldForLabel("Phone"), "phone_number"); // Arti: nomor telepon pribadi tetap dikenali.
  assert.equal(personalFieldForLabel("Country"), "country"); // Arti: negara domisili tetap dikenali.
  assert.equal(personalFieldForLabel("Location (City)"), "current_city"); // Arti: kota domisili tetap dikenali.
  // Label yang tidak dipetakan tidak diminta dan tidak ditandai "diisi dari Data Pribadi".
  assert.deepEqual(missingPersonalFields(["Country of citizenship", "Emergency contact phone"], {}), []); // Arti: modal tidak meminta Data Pribadi untuk kolom yang memang tidak dipetakan.
  assert.equal(personalFieldCovered("Country of birth", { country: "Indonesia" }), false); // Arti: UI tidak boleh mengklaim "Country of birth" sudah tercakup hanya karena `country` terisi.
});

// Menjamin: setiap label yang dipetakan oleh `personalFieldForLabel` juga selalu dikenali sebagai Data Pribadi oleh helper lama `isPersonalDataLabel` (subset yang konsisten).
// Kenapa penting: menjaga keselarasan antara pendeteksi label lama dan baru agar tidak ada inkonsistensi status antara daftar pertanyaan dan modal pengisian.
// Input: 8 label campuran Data Pribadi dan non-Data-Pribadi.
// Harapan: setiap label yang menghasilkan kunci non-null juga menghasilkan `isPersonalDataLabel(label) === true`.
test("personalFieldForLabel: hanya label yang juga dianggap Data Pribadi oleh petunjuk lama", () => {
  const labels = ["Phone", "Location (City)", "Country", "Zip code", "Nama depan", "LinkedIn Profile", "Email", "Are you authorized to work in Indonesia?"]; // label contoh campuran
  for (const label of labels) {
    if (personalFieldForLabel(label)) assert.equal(isPersonalDataLabel(label), true, label); // Arti: tidak ada pemetaan baru yang melampaui definisi Data Pribadi di helper lama.
  }
});

// Menjamin: `personalFieldKeys` menyaring label non-Data-Pribadi, menghilangkan duplikat kolom (mis. "Phone" dan "Mobile"), mempertahankan urutan kemunculan pertama, dan aman terhadap array kosong/null/undefined.
// Kenapa penting: menjaga urutan tampilan kolom di formulir inline sesuai urutan pertanyaan di halaman portal tanpa duplikasi input.
// Input: daftar campuran dengan 2 variasi telepon, ditambah `[]`, `null`, dan `undefined`.
// Harapan: menghasilkan `["phone_number", "country", "current_city"]` dan `[]` untuk masukan kosong/null/undefined.
test("personalFieldKeys: kolom unik, urutan kemunculan dijaga", () => {
  assert.deepEqual(
    personalFieldKeys(["Phone", "LinkedIn Profile", "Country", "Mobile", "City", "Are you authorized to work in Indonesia?"]), // label campuran dengan kembaran
    ["phone_number", "country", "current_city"], // Arti: hasil bebas duplikat dan mengikuti urutan kemunculan pertama.
  );
  assert.deepEqual(personalFieldKeys([]), []); // Arti: daftar kosong menghasilkan array kosong.
  assert.deepEqual(personalFieldKeys(null), []); // Arti: nilai null aman dikembalikan sebagai array kosong.
  assert.deepEqual(personalFieldKeys(undefined), []); // Arti: nilai undefined aman dikembalikan sebagai array kosong.
});

// Menjamin: `missingPersonalFields` mengembalikan hanya kolom Data Pribadi yang belum terisi (termasuk menganggap string spasi sebagai kosong), menyertakan metadata UI lengkap (`formLabels`, `label` Indonesia, `autoComplete`, `inputMode`), dan aman terhadap pengaturan null/lengkap.
// Kenapa penting: menyusun formulir "Lengkapi data pribadi" secara tepat sasaran agar pengguna hanya diminta mengisi kolom yang sungguh-sungguh masih kosong.
// Input: daftar label campuran dengan 4 variasi pengaturan (kosong `{}`, sebagian terisi dengan spasi, lengkap semua, `null`) serta label non-pribadi dan `null`.
// Harapan: mengembalikan tepat kolom yang kosong lengkap dengan atribut aksesibilitas HTML (`tel`, `country-name`, `address-level2`, `postal-code`) dan `[]` bila semua sudah terisi.
test("missingPersonalFields: hanya kolom yang masih kosong di pengaturan, unik, urutan asli", () => {
  const labels = ["Country", "LinkedIn Profile", "Phone", "Mobile number", "Location (City)", "Zip code"]; // label campuran
  const all = missingPersonalFields(labels, {}); // pengaturan kosong
  assert.deepEqual(all.map((f) => f.key), ["country", "phone_number", "current_city", "zipcode"]); // Arti: keempat kolom Data Pribadi kosong muncul berurutan.
  assert.deepEqual(all[1].formLabels, ["Phone", "Mobile number"]); // Arti: kedua label telepon digabung ke satu kolom `phone_number`.
  assert.equal(all[1].label, "Nomor telepon"); // Arti: label UI memakai bahasa Indonesia baku.
  assert.equal(all[1].autoComplete, "tel"); // Arti: browser dapat menawarkan autofill nomor telepon.
  assert.equal(all[1].inputMode, "tel"); // Arti: keyboard numerik telepon muncul di perangkat layar sentuh.
  assert.equal(all[0].autoComplete, "country-name"); // Arti: atribut autofill negara terpasang.
  assert.equal(all[2].autoComplete, "address-level2"); // Arti: atribut autofill kota terpasang.
  assert.equal(all[3].autoComplete, "postal-code"); // Arti: atribut autofill kode pos terpasang.

  const partial = missingPersonalFields(labels, { country: "Indonesia", phone_number: "   ", current_city: "Sleman", zipcode: "" }); // sebagian sudah terisi, nilai spasi dianggap kosong
  assert.deepEqual(partial.map((f) => f.key), ["phone_number", "zipcode"]); // Arti: hanya kolom kosong/spasi yang masih diminta ke pengguna.

  assert.deepEqual(missingPersonalFields(labels, { country: "Indonesia", phone_number: "+62 812 3456 7890", current_city: "Sleman", zipcode: "55281" }), []); // Arti: bila seluruh kolom terisi, formulir tambahan tidak perlu tampil.
  assert.deepEqual(missingPersonalFields(labels, null).map((f) => f.key), ["country", "phone_number", "current_city", "zipcode"]); // Arti: pengaturan null diperlakukan sama dengan pengaturan kosong.
  assert.deepEqual(missingPersonalFields(["LinkedIn Profile", "Email"], {}), []); // Arti: tanpa label Data Pribadi, hasil selalu kosong.
  assert.deepEqual(missingPersonalFields(null, {}), []); // Arti: daftar label null aman menghasilkan array kosong.
});

// Menjamin: properti pengaturan lain seperti `desired_salary` atau `require_visa` tidak mengganggu perhitungan `missingPersonalFields`, dan nama depan yang sudah terisi tidak diminta lagi.
// Kenapa penting: memastikan kolom yang tidak relevan di baris `user_automation_settings` tidak menimbulkan efek samping pada deteksi kolom kosong.
// Input: label `["First name", "Last name", "Address"]` dengan `first_name: "Budi"` plus pengaturan gaji dan visa.
// Harapan: hanya mengembalikan `["last_name", "street"]`.
test("missingPersonalFields: kunci lain di pengaturan tidak memengaruhi, label nama dipetakan ke nama", () => {
  const out = missingPersonalFields(["First name", "Last name", "Address"], { desired_salary: 5000000, require_visa: "no", first_name: "Budi" }); // pengaturan berisi kunci yang tidak terkait
  assert.deepEqual(out.map((f) => f.key), ["last_name", "street"]); // Arti: hanya kolom nama belakang dan alamat yang benar-benar belum terisi yang diminta.
});

// Menjamin: `isFilledSetting` menganggap string non-kosong dan angka valid (termasuk `0`) sebagai terisi, sementara string kosong, spasi saja, `null`, `undefined`, `NaN`, dan objek dianggap kosong.
// Kenapa penting: nilai spasi saja atau `NaN` tidak boleh menipu sistem seolah-olah data pengaturan sudah lengkap.
// Input: 8 tipe nilai batas (`"x"`, `" "`, `""`, `null`, `undefined`, `0`, `NaN`, `{}`).
// Harapan: hanya `"x"` dan `0` mengembalikan `true`; sisanya `false`.
test("isFilledSetting: teks kosong atau spasi dan nilai bukan teks dianggap kosong, angka terisi", () => {
  assert.equal(isFilledSetting("x"), true); // Arti: string berisi karakter nyata dianggap terisi.
  assert.equal(isFilledSetting(" "), false); // Arti: spasi saja dianggap kosong agar tidak meloloskan data hampa.
  assert.equal(isFilledSetting(""), false); // Arti: string kosong tidak terisi.
  assert.equal(isFilledSetting(null), false); // Arti: null tidak terisi.
  assert.equal(isFilledSetting(undefined), false); // Arti: undefined tidak terisi.
  assert.equal(isFilledSetting(0), true); // Arti: angka 0 yang valid tetap dianggap terisi.
  assert.equal(isFilledSetting(Number.NaN), false); // Arti: NaN bukan nilai sah sehingga dianggap kosong.
  assert.equal(isFilledSetting({}), false); // Arti: objek bukan nilai isian teks/angka sehingga dianggap kosong.
});

// Menjamin: `personalFieldCovered` bernilai `true` hanya apabila label terpetakan ke kolom Data Pribadi DAN kolom tersebut sudah terisi di pengaturan pengguna.
// Kenapa penting: menentukan apakah sebuah kolom pada kartu persetujuan boleh diberi label "(diisi dari Data Pribadi saat agen mengisi formulir)".
// Input: label "Phone" dengan pengaturan terisi, kosong, `{}`, `null`, serta label "LinkedIn Profile".
// Harapan: hanya kombinasi "Phone" + nomor telepon terisi yang mengembalikan `true`.
test("personalFieldCovered: label dipetakan dan kolomnya terisi di pengaturan", () => {
  assert.equal(personalFieldCovered("Phone", { phone_number: "+62 812 3456 7890" }), true); // Arti: label cocok dan data tersedia -> sudah tercakup.
  assert.equal(personalFieldCovered("Phone", { phone_number: "" }), false); // Arti: kolom ada tetapi kosong -> belum tercakup.
  assert.equal(personalFieldCovered("Phone", {}), false); // Arti: kolom tidak ada di objek -> belum tercakup.
  assert.equal(personalFieldCovered("Phone", null), false); // Arti: pengaturan null -> belum tercakup.
  assert.equal(personalFieldCovered("LinkedIn Profile", { phone_number: "1" }), false); // Arti: label di luar Data Pribadi tidak pernah dianggap tercakup oleh Data Pribadi.
});

// Menjamin: `isValidPhone` menerima format telepon nyata (6–15 digit dengan spasi, `+` di depan, tanda hubung, kurung kode area) dan menolak teks non-telepon, terlalu pendek (<6 digit), terlalu panjang (>15 digit), ekstensi teks, atau tanda `+` di tengah.
// Kenapa penting: mencegah nomor telepon salah format tersimpan ke profil dan memicu galat validasi di portal lowongan kerja.
// Input: 6 contoh nomor telepon valid dan 9 contoh nomor telepon tidak valid.
// Harapan: seluruh 6 contoh sah mengembalikan `true`; seluruh 9 contoh cacat mengembalikan `false`.
test("isValidPhone: angka, spasi, plus, strip, kurung; 6 sampai 15 angka", () => {
  for (const ok of ["+62 812 3456 7890", "0812-3456-7890", "(0274) 123456", "081234567890", "+6281234567890", "123456"]) { // nomor yang sah
    assert.equal(isValidPhone(ok), true, ok); // Arti: format nomor telepon wajar lokal maupun internasional diterima.
  }
  for (const bad of ["", "12345", "abc", "0812 abc 7890", "+", "()-()-()", "08123456789012345678", "+62 812 3456 7890 ext 12", "62+812345678"]) { // nomor yang tidak sah
    assert.equal(isValidPhone(bad), false, bad); // Arti: input terlalu pendek/panjang, berisi huruf, atau salah posisi "+" ditolak.
  }
});

// Menjamin: `validatePersonalValue` melewati input kosong (opsional per kolom), memeriksa format telepon & kode pos (termasuk alfanumerik Inggris), menerima huruf beraksen, mewajibkan huruf pada nama negara, dan membatasi panjang kota maksimal 80 karakter.
// Kenapa penting: memberi umpan balik validasi berbahasa Indonesia yang jelas sebelum pengguna menyimpan data pribadi di modal Persetujuan.
// Input: 15 kasus validasi meliputi telepon, kode pos angka/UK, negara, kota, nama depan/belakang beraksen, alamat jalan, angka di kolom negara, dan kota 81 karakter.
// Harapan: seluruh nilai sah/kosong mengembalikan `null`; nilai salah mengembalikan pesan galat bahasa Indonesia yang sesuai.
test("validatePersonalValue: kosong dilewati, telepon dan kode pos dicek bentuknya, teks harus memuat huruf", () => {
  assert.equal(validatePersonalValue("phone_number", ""), null); // Arti: input kosong dilewati agar pengguna boleh menyimpan sebagian kolom dulu.
  assert.equal(validatePersonalValue("phone_number", "  "), null); // Arti: spasi saja juga dianggap kosong opsional.
  assert.equal(validatePersonalValue("phone_number", "+62 812 3456 7890"), null); // Arti: nomor telepon valid lolos tanpa galat.
  assert.match(validatePersonalValue("phone_number", "halo") ?? "", /^Nomor telepon tidak valid/); // Arti: teks huruf di kolom telepon ditolak dengan pesan Indonesia.
  assert.equal(validatePersonalValue("zipcode", "55281"), null); // Arti: kode pos numerik Indonesia lolos.
  assert.equal(validatePersonalValue("zipcode", "SW1A 1AA"), null); // Arti: kode pos alfanumerik internasional (UK) tetap lolos.
  assert.match(validatePersonalValue("zipcode", "1") ?? "", /^Kode pos tidak valid/); // Arti: kode pos terlalu pendek ditolak.
  assert.match(validatePersonalValue("zipcode", "55 281 !") ?? "", /^Kode pos tidak valid/); // Arti: tanda baca tak sah di kode pos ditolak.
  assert.equal(validatePersonalValue("country", "Indonesia"), null); // Arti: nama negara normal lolos.
  assert.equal(validatePersonalValue("current_city", "Yogyakarta"), null); // Arti: nama kota normal lolos.
  assert.equal(validatePersonalValue("first_name", "Siti Nur"), null); // Arti: nama depan lebih dari satu kata lolos.
  assert.equal(validatePersonalValue("street", "Jl. Kaliurang Km 5 No. 3"), null); // Arti: alamat jalan lengkap lolos.
  assert.equal(validatePersonalValue("last_name", "Müller"), null); // Arti: huruf beraksen Unicode tetap diterima.
  assert.equal(validatePersonalValue("country", "12345"), "Negara belum valid. Tulis dengan huruf."); // Arti: angka murni di kolom negara ditolak.
  assert.equal(validatePersonalValue("current_city", "x".repeat(81)), "Kota tempat tinggal terlalu panjang (maksimal 80 karakter)."); // Arti: batas panjang 80 karakter ditegakkan dengan pesan jelas.
});

// Menjamin: `validatePersonalValues` mengumpulkan galat hanya untuk kolom yang bermasalah, dan `buildPersonalPatch` merapikan spasi ganda/tepi, tidak mengirim kolom kosong, serta menyaring keluar kunci asing di luar daftar kolom.
// Kenapa penting: mencegah penyimpanan menimpa kolom pengaturan lain dengan string kosong atau mengizinkan injeksi properti asing ke payload `updateSettings`.
// Input: 3 definisi kolom (`phone_number`, `country`, `zipcode`) dengan nilai sah, telepon rusak, spasi berlebih, objek kosong, dan properti asing `desired_salary`.
// Harapan: validasi hanya melaporkan kunci bermasalah; patch hanya memuat kolom valid yang diisi, sudah dirapikan spasinya, dan bebas properti asing.
test("validatePersonalValues dan buildPersonalPatch: hanya isian yang diisi, spasi dirapikan, kolom kosong tidak dikirim", () => {
  const fields = [{ key: "phone_number" as const }, { key: "country" as const }, { key: "zipcode" as const }]; // tiga kolom yang ditampilkan di formulir
  assert.deepEqual(validatePersonalValues(fields, { phone_number: "+62 812 3456 7890", country: "Indonesia", zipcode: "" }), {}); // Arti: seluruh isian sah menghasilkan objek galat kosong.
  const errors = validatePersonalValues(fields, { phone_number: "halo", country: "Indonesia" }); // telepon salah
  assert.deepEqual(Object.keys(errors), ["phone_number"]); // Arti: hanya kolom telepon yang dilaporkan bermasalah.
  assert.deepEqual( // tambalan simpan dari isian dengan spasi berlebih
    buildPersonalPatch(fields, { phone_number: "  +62  812 3456 7890 ", country: " Indonesia ", zipcode: "   " }),
    { phone_number: "+62 812 3456 7890", country: "Indonesia" }, // Arti: spasi tepi dan spasi ganda dirapikan; kolom kosong tidak ikut dikirim.
  );
  assert.deepEqual(buildPersonalPatch(fields, {}), {}); // Arti: tanpa isian menghasilkan patch kosong agar tidak memicu update sia-sia.
  // kunci di luar daftar isian tidak ikut terkirim
  assert.deepEqual(buildPersonalPatch(fields, { phone_number: "123456", desired_salary: "999" }), { phone_number: "123456" }); // Arti: kolom asing di luar `fields` dibuang demi keamanan payload.
});

// Menjamin: ketujuh label bahasa Indonesia di konstanta `PERSONAL_FIELDS` sinkron persis dengan input di halaman Pengaturan Agen (`src/routes/automation-settings.tsx`).
// Kenapa penting: menjaga keseragaman istilah antara modal Persetujuan dan tab Data Pribadi di Pengaturan Agen agar pengguna tidak bingung oleh nama kolom yang berbeda.
// Input: teks sumber `src/routes/automation-settings.tsx` dan 7 pasangan kunci-label yang diharapkan.
// Harapan: `PERSONAL_FIELDS[key].label` cocok dan regex `label="..." value={settings.<key> || ''}` ditemukan di halaman Pengaturan Agen.
test("PERSONAL_FIELDS: label Indonesia sama dengan tab Data Pribadi di Pengaturan Agen", () => {
  const src = read("../src/routes/automation-settings.tsx"); // teks layar pengaturan agen
  const expected: Array<[keyof typeof PERSONAL_FIELDS, string]> = [ // pasangan kolom dan label Indonesia resmi
    ["first_name", "Nama depan"], // Nama depan pelamar.
    ["last_name", "Nama belakang"], // Nama belakang pelamar.
    ["phone_number", "Nomor telepon"], // Nomor telepon pelamar.
    ["current_city", "Kota tempat tinggal"], // Kota domisili pelamar.
    ["street", "Alamat jalan"], // Alamat jalan pelamar.
    ["zipcode", "Kode pos"], // Kode pos pelamar.
    ["country", "Negara"], // Negara domisili pelamar.
  ];
  for (const [key, label] of expected) { // tiap kolom
    assert.equal(PERSONAL_FIELDS[key].label, label); // Arti: label di pustaka Data Pribadi tepat sama dengan standar UI.
    assert.match(src, new RegExp(`label="${label}" value=\\{settings\\.${key} \\|\\| ''\\}`), key); // Arti: halaman Pengaturan Agen terikat ke nama kolom dan label Indonesia yang identik.
  }
});

// Menjamin: seluruh teks modal Data Pribadi (`PERSONAL_FORM_TEXT`) berbahasa Indonesia yang tenang tanpa em dash (`—`) maupun tanda seru (`!`) dan sesuai salinan baku UI.
// Kenapa penting: menjaga konsistensi gaya bahasa UX Applify yang sopan dan langsung ke inti.
// Input: seluruh properti objek `PERSONAL_FORM_TEXT`.
// Harapan: tidak ada em dash atau tanda seru, dan kelima properti teks utama sesuai kalimat yang ditetapkan.
test("teks modal: Indonesia, tanpa em dash dan tanpa tanda seru", () => {
  for (const text of Object.values(PERSONAL_FORM_TEXT)) { // semua teks modal
    assert.doesNotMatch(text, /—|!/); // Arti: mematuhi gaya tulisan UX bebas em dash dan tanda seru.
  }
  assert.equal(PERSONAL_FORM_TEXT.title, "Lengkapi data pribadi"); // Arti: judul formulir inline tetap singkat dan jelas.
  assert.equal(PERSONAL_FORM_TEXT.save, "Simpan data pribadi"); // Arti: tombol aksi simpan dibedakan jelas dari tombol Setujui.
  assert.equal(PERSONAL_FORM_TEXT.saved, "Tersimpan. Agen memakai data ini saat mengisi formulir sesudah kamu menyetujui."); // Arti: pesan pasca-simpan menegaskan bahwa lamaran belum otomatis disetujui.
  assert.equal(PERSONAL_FORM_TEXT.openSettings, "Buka Pengaturan Agen"); // Arti: tautan cadangan ke halaman Pengaturan Agen tetap konsisten.
  assert.equal(PERSONAL_FORM_TEXT.covered, "(diisi dari Data Pribadi saat agen mengisi formulir)"); // Arti: keterangan kolom tercakup menjelaskan sumber datanya ke pengguna.
});

// Menjamin: secara statis pada kode sumber `ApprovalReviewModal.tsx`, formulir Data Pribadi inline memakai pustaka `personalDataFields`, memuat/menyimpan lewat `automationApi`, membawa asal navigasi `?dari=persetujuan`, dan handler `submit`-nya TIDAK pernah memanggil `approveApplication` / `onApproved`.
// Kenapa penting: menekan "Simpan data pribadi" tidak boleh secara tidak sengaja menyetujui dan mengirim lamaran sebelum pengguna benar-benar menekan tombol Setujui.
// Input: teks sumber `src/components/ApprovalReviewModal.tsx`.
// Harapan: kelima pola impor/API/navigasi cocok, dan potongan badan fungsi `submit` bebas dari panggilan persetujuan.
test("ApprovalReviewModal: formulir inline memakai fungsi murni dan menyimpan lewat updateSettings, tanpa memanggil approve", () => {
  const src = read("../src/components/ApprovalReviewModal.tsx"); // teks komponen modal persetujuan
  assert.match(src, /from '@\/lib\/personalDataFields'/); // Arti: modal memakai pustaka murni `personalDataFields` agar logika validasi tidak diduplikasi.
  assert.match(src, /automationApi\.updateSettings\(patch\)/); // Arti: penyimpanan hanya mengirim patch minimal lewat API pengaturan.
  assert.match(src, /automationApi\s*\.getSettings\(\)/); // Arti: modal memuat status pengaturan terbaru pengguna terlebih dahulu.
  assert.match(src, /search=\{\{ dari: 'persetujuan' \}\}/); // Arti: tautan ke Pengaturan Agen membawa konteks asal agar pengguna mudah kembali.
  // menyimpan data pribadi tidak menyetujui: handler simpan tidak menyentuh approveApplication
  const save = src.slice(src.indexOf("const submit = async"), src.indexOf("const submit = async") + 1200); // potong fungsi simpan
  assert.doesNotMatch(save, /approveApplication|onApproved/); // Arti: menyimpan data pribadi terpisah ketat dari aksi menyetujui/mengirim lamaran.
});

/**
 * ============================================================================================================
 * personalData.ts  (src/lib/personalData.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Mengenali pertanyaan formulir lowongan yang sebenarnya meminta DATA PRIBADI dasar (nama, telepon, kota, alamat, kode
 * pos, negara), lalu menyusun kalimat petunjuk: "isi sekali di Pengaturan Agen, agen memakainya di semua lamaran". Pengenalan
 * dilakukan lewat kecocokan kata pada label isian. Tidak ada panggilan jaringan, tidak ada React, tidak ada impor.
 *
 * POSISI DI ALUR APPLIFY
 * Agen (worker) membaca formulir portal lowongan dan mendapat daftar pertanyaan (label). Pertanyaan yang belum bisa dijawab
 * muncul sebagai isian kosong di layar persetujuan. Untuk isian kosong yang ternyata data pribadi, layar menampilkan petunjuk dari file ini:
 *  - src/components/ApprovalReviewModal.tsx : personalDataHint(isian kosong) + tautan PERSONAL_DATA_LINK_LABEL,
 *  - src/routes/applications.tsx            : petunjuk yang sama di panel detail lamaran (selectedGaps.remaining),
 *  - src/lib/personalDataFields.ts          : memakai isPersonalDataLabel() untuk memetakan label ke kolom
 *                                             user_automation_settings (isian yang bisa disimpan dari modal).
 * Halaman tujuan tautan: /automation-settings (Pengaturan Agen, tab Data Pribadi). Tes: tests/personalData.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip helper yang memeriksa apakah nama field form termasuk "profil dasar" (`in_array($name, [...])` dengan pola regex)
 * lalu menampilkan flash message di view. Sumber datanya setara tabel `user_automation_settings` (satu baris per pengguna).
 *
 * DAFTAR ISI
 * - MAX_PERSONAL_LABEL_LENGTH       : batas panjang label (40 karakter).
 * - PERSONAL_LABEL                  : regex kata-kata penanda data pribadi (pribadi, tidak diekspor).
 * - isPersonalDataLabel(label)      : apakah satu label termasuk data pribadi?
 * - personalDataLabels(labels)      : saring daftar label, buang kembar, jaga urutan.
 * - MAX_HINT_LABELS                 : berapa label yang disebut di petunjuk (3).
 * - listPersonalLabels(labels)      : rangkai label menjadi kalimat Indonesia ("A, B, dan C").
 * - personalDataHint(labels)        : kalimat petunjuk lengkap, atau "" bila tidak relevan.
 * - PERSONAL_DATA_LINK_LABEL        : teks tautan ke Pengaturan Agen.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa label lebih dari 40 karakter ditolak?
 * J: Label panjang biasanya kalimat pertanyaan ("Are you authorized to work in the country ...?"). Kata "country" di dalamnya
 *    akan membuat regex salah mengira itu data pribadi, padahal jawabannya fakta pribadi yang hanya boleh dijawab pengguna.
 * T: Kenapa "email" dikecualikan?
 * J: Email diambil dari akun pengguna, bukan dari tab Data Pribadi, jadi petunjuk "isi di Pengaturan Agen" akan salah arah.
 * T: Apa gunanya `\b` di regex PERSONAL_LABEL?
 * J: `\b` adalah batas kata. Tanpanya, "kota" ikut cocok di dalam kata "Kotak" (Kotak Masuk); dengan `\b`, hanya kata utuh yang cocok.
 * T: Mengapa label bahasa Inggris dan Indonesia dicampur?
 * J: Formulir lowongan di portal biasanya berbahasa Inggris, tetapi sebagian portal Indonesia memakai bahasa Indonesia, jadi keduanya dikenali.
 */

/**
 * Isian formulir lowongan yang berasal dari Pengaturan Agen, tab Data Pribadi (nama depan, nama belakang,
 * nomor telepon, kota, alamat, kode pos, negara). Bila tab itu kosong, isian ini ikut kosong di setiap
 * lamaran, jadi layar yang menampilkan isian kosong perlu memberi tahu bahwa mengisinya cukup sekali.
 *
 * Label formulir apa adanya dari lowongan (biasanya bahasa Inggris), jadi pencocokannya longgar tetapi
 * hanya untuk label pendek: kalimat panjang seperti "Are you authorized to work in the country" bukan data pribadi.
 *
 * Fungsi murni tanpa impor, supaya bisa dites dengan `node --test`.
 */

// Kalau diubah: angka 40 dibandingkan dengan `text.length` di isPersonalDataLabel. Menaikkannya (mis. 80) membuat kalimat
// pertanyaan pendek yang memuat kata seperti "country" ikut salah dikenali; menurunkannya (mis. 10) membuat label sah
// seperti "Postal / ZIP code" (17 karakter) tidak dikenali.
/** Label yang lebih panjang dari ini dianggap pertanyaan, bukan isian data pribadi. */
export const MAX_PERSONAL_LABEL_LENGTH = 40;

// PERSONAL_LABEL: satu regex besar, dibaca bagian demi bagian.
//   \b ... \b  = batas kata di kiri dan kanan, sehingga hanya kata utuh yang cocok (bukan potongan di tengah kata).
//   ( a | b | c ) = salah satu dari daftar kata di dalam kurung, dipisah tanda "|" (artinya "atau").
//   Kata bahasa Inggris : first name, last name, given name, family name, surname, phone, mobile, telephone, city,
//                         address, zip, postal, post code, country.
//   Kata bahasa Indonesia: nama depan, nama belakang, telepon, telpon, nomor hp, kota, alamat, kode pos, negara.
//   no\.? ?hp  = "no" + titik opsional (\.?) + spasi opsional ( ?) + "hp", jadi cocok "no hp", "no.hp", "no. hp", "nohp".
//   i (flag di akhir) = tidak membedakan huruf besar kecil ("Phone" dan "PHONE" sama).
// Catatan: karena pencocokannya per kata, label "City / Country" cocok (ada kata city dan country). Pemilahan label ambigu
// seperti itu dilakukan di personalDataFields.ts, bukan di sini.
const PERSONAL_LABEL =
  // Isi regex: kata kunci label data pribadi dalam bahasa Inggris dan Indonesia (nama, telepon, kota, alamat, kode pos, negara).
  /\b(first name|last name|given name|family name|surname|phone|mobile|telephone|city|address|zip|postal|post code|country|nama depan|nama belakang|telepon|telpon|no\.? ?hp|nomor hp|kota|alamat|kode pos|negara)\b/i;

/**
 * isPersonalDataLabel: apakah satu label isian formulir termasuk data pribadi yang diisi dari Pengaturan Agen?
 *
 * Parameter: label bertipe `unknown` (nilai mentah dari data formulir; bisa bukan teks).
 * Nilai kembali: boolean.
 *
 * Langkah kerja
 * 1. Bukan teks -> false.
 * 2. Rapikan spasi tepi. Kosong atau lebih panjang dari MAX_PERSONAL_LABEL_LENGTH -> false (dianggap pertanyaan).
 * 3. Mengandung "email" atau "e-mail" -> false (email datang dari akun, bukan dari tab Data Pribadi).
 * 4. Selain itu, true bila regex PERSONAL_LABEL cocok.
 *
 * Kasus tepi: null, angka, dan objek menghasilkan false tanpa galat. Efek samping: tidak ada.
 * Kalau diubah: bila baris pengecualian email dihapus, label seperti "Email address" cocok dengan kata "address" dan
 * pengguna diarahkan ke Pengaturan Agen untuk email, padahal tidak ada kolomnya di sana.
 */
/** true untuk label isian yang diisi dari Data Pribadi di Pengaturan Agen. Email tidak termasuk (dari akun). */
export function isPersonalDataLabel(label: unknown): boolean {
  if (typeof label !== "string") return false; // bukan teks: bukan label data pribadi
  const text = label.trim(); // label tanpa spasi tepi
  if (!text || text.length > MAX_PERSONAL_LABEL_LENGTH) return false; // kosong atau terlalu panjang: bukan label isian pendek
  // /e-?mail/i : "e", tanda hubung opsional (-?), lalu "mail"; cocok "email" dan "e-mail" tanpa membedakan huruf besar kecil.
  if (/e-?mail/i.test(text)) return false;
  return PERSONAL_LABEL.test(text); // cocok bila memuat salah satu kata kunci
}

/**
 * personalDataLabels: menyaring daftar label menjadi hanya label data pribadi, tanpa kembar, dengan urutan asli.
 *
 * Parameter: labels = daftar label (ReadonlyArray = array yang tidak akan diubah fungsi ini; boleh null/undefined).
 * Nilai kembali: string[] baru berisi label yang sudah di-trim.
 *
 * Langkah kerja
 * 1. Siapkan `seen` (Set, kumpulan nilai unik; seperti array_unique tetapi pencariannya cepat) dan `out` (hasil).
 * 2. Untuk tiap item: lewati bila bukan data pribadi; rapikan spasi; lewati bila sudah pernah dilihat; catat dan masukkan.
 *
 * Kasus tepi: `labels ?? []` mengganti null/undefined dengan array kosong, jadi loop tidak pernah melempar galat.
 * Dua label yang hanya beda spasi tepi dianggap sama; beda huruf besar kecil dianggap berbeda. Efek samping: tidak ada.
 * Kalau diubah: bila `seen` dibuang, label kembar tampil dua kali di kalimat petunjuk.
 */
/** Subset label yang berasal dari Data Pribadi, urutan asli dijaga, kembar dibuang. */
export function personalDataLabels(labels: ReadonlyArray<unknown> | null | undefined): string[] {
  const seen = new Set<string>(); // himpunan label yang sudah muncul
  const out: string[] = []; // wadah hasil
  for (const item of labels ?? []) { // tiap butir
    if (!isPersonalDataLabel(item)) continue; // bukan label data pribadi: lewati
    // `(item as string)` = type assertion: memberi tahu TypeScript bahwa item pasti string. Aman karena isPersonalDataLabel
    // sudah memastikan itu teks, tetapi tipe `unknown` tidak menyempit otomatis lewat pemanggilan fungsi biasa.
    const label = (item as string).trim();
    if (seen.has(label)) continue; // label sama sudah ada: lewati
    seen.add(label); // catat label
    out.push(label); // simpan label
  }
  return out; // kembalikan daftar
}

/** Berapa label yang disebut di petunjuk; sisanya cukup dihitung. */
export const MAX_HINT_LABELS = 3;

/**
 * listPersonalLabels: merangkai label menjadi frasa Indonesia yang enak dibaca.
 * Contoh keluaran (sesuai kode dan tes): "Phone", "Country dan Phone", "Country, Phone dan City", "Country, Phone, City, dan 2 lainnya".
 *
 * Parameter: labels = daftar label (sudah disaring). Nilai kembali: string.
 * Langkah kerja
 * 1. Ambil paling banyak MAX_HINT_LABELS label pertama (`slice(0, 3)`); sisanya dihitung (`rest`).
 * 2. Ada sisa -> "A, B, C, dan N lainnya".
 * 3. Satu label atau kosong -> gabungkan apa adanya (kosong menjadi "").
 * 4. Dua atau tiga label -> semua kecuali yang terakhir dipisah koma, lalu " dan " + yang terakhir.
 * Kasus tepi: `slice(0, -1)` = semua elemen kecuali yang terakhir. Efek samping: tidak ada.
 * Kalau diubah: menaikkan MAX_HINT_LABELS membuat kalimat petunjuk lebih panjang; urutan cabang penting karena cabang "sisa"
 * harus diperiksa lebih dulu daripada cabang "dua label".
 * Catatan: pada cabang "sisa" kalimat memakai ", dan N lainnya" (dengan koma), sedangkan cabang dua atau tiga label memakai
 * " dan" tanpa koma sebelum kata terakhir. Komentar lama di atas fungsi ini menulis contoh "Country, Phone, dan City"
 * (dengan koma), tetapi kode dan tes menghasilkan "Country, Phone dan City" (tanpa koma).
 */
/** "Country dan Phone", "Country, Phone, dan City", "Country, Phone, City, dan 2 lainnya". */
export function listPersonalLabels(labels: readonly string[]): string {
  const shown = labels.slice(0, MAX_HINT_LABELS); // tampilkan paling banyak tiga label
  const rest = labels.length - shown.length; // sisa label yang tidak ditampilkan
  if (rest > 0) return `${shown.join(", ")}, dan ${rest} lainnya`; // ada sisa: sebut jumlahnya
  if (shown.length <= 1) return shown.join(""); // satu label atau kurang: tulis apa adanya
  return `${shown.slice(0, -1).join(", ")} dan ${shown[shown.length - 1]}`; // beberapa label: pisah koma dan kata dan sebelum yang terakhir
}

/**
 * personalDataHint: kalimat petunjuk lengkap yang ditampilkan di bawah daftar isian kosong.
 *
 * Parameter: labels = daftar label isian kosong (boleh null/undefined/berisi campuran).
 * Nilai kembali: kalimat petunjuk, atau "" bila tidak satu pun label berupa data pribadi (pemanggil memakai `&&`
 * sehingga "" berarti petunjuk tidak ditampilkan sama sekali).
 * Langkah kerja: (1) saring dengan personalDataLabels; (2) kosong -> ""; (3) susun kalimat dari listPersonalLabels.
 * Efek samping: tidak ada. Kalau diubah: teks kalimat dicek tests/personalData.test.ts; mengubah isi kalimat tanpa
 * menyesuaikan tes akan menggagalkan tes tersebut.
 */
/** Petunjuk singkat di bawah daftar isian kosong. "" bila tidak ada isian data pribadi di daftar. */
export function personalDataHint(labels: ReadonlyArray<unknown> | null | undefined): string {
  const personal = personalDataLabels(labels); // label data pribadi dari daftar
  if (personal.length === 0) return ""; // tidak ada: tanpa petunjuk
  return `${listPersonalLabels(personal)} diisi dari Data Pribadi di Pengaturan Agen. Isi sekali di sana, lalu agen memakainya di semua lamaran.`; // kalimat petunjuk isi dari Data Pribadi
}

// Teks tautan yang dipasang pada <Link to="/automation-settings"> di ApprovalReviewModal.tsx dan applications.tsx.
/** Teks tautan ke /automation-settings, tempat Data Pribadi (tab pertama dan tab bawaan halaman itu). */
export const PERSONAL_DATA_LINK_LABEL = "Isi Data Pribadi";

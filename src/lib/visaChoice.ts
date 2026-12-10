/*
 * ===========================================================================
 * visaChoice.ts : pilihan "Butuh sponsor visa kerja?" di Pengaturan Agen
 * ===========================================================================
 *
 * PERAN FILE
 * Di halaman Pengaturan Agen ada dropdown "Butuh sponsor visa kerja?". Nilainya disimpan di kolom teks
 * `user_automation_settings.require_visa`. Kolom itu bisa berisi "No" (huruf N besar) sebagai nilai bawaan database
 * untuk akun yang belum pernah mengisinya. Backend dan worker membaca "No" persis itu (juga null dan kosong) sebagai
 * "belum dipilih", sedangkan `no` dan `yes` huruf kecil adalah pilihan pengguna. File ini membuat layar mengikuti aturan
 * yang sama: nilai bawaan tidak boleh tampil seolah-olah pengguna sudah memilih "Tidak".
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipakai src/routes/automation-settings.tsx: `value={visaSelectValue(settings.require_visa)}` untuk membaca,
 *     `options={VISA_OPTIONS}` untuk isi dropdown, `visaValueToStore(v)` untuk menulis kembali saat pengguna memilih.
 *   - Nilai yang tersimpan nanti dibaca backend dan worker saat agen menjawab pertanyaan visa di formulir lowongan:
 *     "No" bawaan = keyakinan rendah ("Perlu dicek"), sedangkan jawaban visa itu fakta pribadi yang hanya boleh dijawab pengguna.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti kolom `require_visa` varchar dengan default 'No' di migration, ditambah accessor/mutator Eloquent:
 * visaSelectValue = accessor (nilai database -> nilai form), visaValueToStore = mutator (nilai form -> nilai database).
 *
 * DAFTAR ISI
 *   VisaChoice        : tipe pilihan ("" | "no" | "yes")
 *   VISA_UNSET        : pilihan "Belum dipilih" (string kosong)
 *   VISA_OPTIONS      : daftar opsi untuk dropdown
 *   visaSelectValue   : nilai database -> nilai dropdown
 *   visaValueToStore  : nilai dropdown -> nilai yang ditulis ke database
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa "No" dan "no" diperlakukan berbeda?
 * J: "No" huruf besar adalah nilai bawaan database untuk akun yang belum pernah mengisi, jadi artinya "belum dipilih".
 *    "no" huruf kecil hanya ditulis aplikasi saat pengguna sengaja memilih "Tidak". Pembedaan ini dipakai backend,
 *    worker, dan layar secara konsisten.
 * T: Apa yang ditulis ke database bila pengguna memilih "Belum dipilih"?
 * J: String kosong. Aplikasi tidak pernah menulis "No" huruf besar.
 * T: Kenapa tidak dibuat boolean?
 * J: Alasan pastinya tidak tercatat di kode; kemungkinan karena ada tiga keadaan (belum dipilih, tidak, ya) dan
 *    kolom yang sudah ada berupa teks bebas, sehingga boolean tidak cukup mewakili "belum dipilih".
 */

/**
 * Pilihan "Butuh sponsor visa kerja?" di Pengaturan Agen (kolom `user_automation_settings.require_visa`, teks bebas).
 *
 * Kolom itu berisi "No" (huruf N besar) sebagai nilai bawaan database pada akun yang belum pernah mengisinya.
 * Backend dan worker membaca "No" persis itu, juga null dan kosong, sebagai belum dipilih (keyakinan rendah,
 * "Perlu dicek"), sedangkan `no` dan `yes` huruf kecil adalah pilihan pengguna. Pilihan di layar mengikuti aturan
 * yang sama, supaya nilai bawaan tidak tampil seolah-olah pengguna memilih "Tidak" (uji E2E klik 20 November 2026,
 * temuan 15). Layar hanya menulis `no`, `yes`, atau kosong, tidak pernah "No".
 *
 * Fungsi murni tanpa impor, supaya bisa dites dengan `node --test`.
 */

/**
 * Tiga nilai yang sah untuk pilihan visa. Union type dengan string literal: TypeScript menolak nilai lain di
 * waktu kompilasi. String kosong = belum dipilih.
 */
export type VisaChoice = "" | "no" | "yes";

/** Nilai pilihan "Belum dipilih": juga yang ditulis ke database bila pengguna memilihnya. */
export const VISA_UNSET: VisaChoice = "";

/**
 * Daftar opsi dropdown, urutannya sama dengan urutan tampil: Belum dipilih, Tidak, Ya.
 * `ReadonlyArray<...>` = array yang tidak boleh diubah isinya (hanya dibaca). `{ value; label }` = tiap opsi punya nilai
 * yang disimpan dan teks yang dilihat pengguna. Dipakai langsung sebagai prop `options` di automation-settings.tsx.
 * Kalau diubah: menambah opsi baru di sini tidak cukup; visaSelectValue juga harus mengenali nilainya, kalau tidak nilainya
 * akan dianggap "belum dipilih".
 */
export const VISA_OPTIONS: ReadonlyArray<{ value: VisaChoice; label: string }> = [
  { value: VISA_UNSET, label: "Belum dipilih" }, // pilihan belum dipilih
  { value: "no", label: "Tidak" }, // pilihan tidak
  { value: "yes", label: "Ya" }, // pilihan ya
];

/*
 * visaSelectValue
 * Tujuan: mengubah nilai mentah di database menjadi nilai dropdown.
 * Parameter: stored = isi kolom require_visa (unknown: bisa "No", "no", "yes", null, undefined, atau teks lain).
 * Nilai kembali: "no" atau "yes" bila persis huruf kecil itu; selain itu "" (Belum dipilih).
 * Contoh: "no" -> "no"; "yes" -> "yes"; "No" (bawaan database) -> ""; null -> ""; "YES" -> "".
 * Perbandingan `===` membedakan huruf besar dan kecil; itulah inti aturannya ("No" huruf besar tidak dianggap pilihan).
 * Setelah dua perbandingan === TypeScript menyempitkan `stored` ke "no" | "yes", jadi nilainya boleh dikembalikan
 * sebagai VisaChoice tanpa casting.
 * Efek samping: tidak ada.
 * Kalau diubah: bila diganti perbandingan tanpa membedakan huruf besar/kecil, nilai bawaan "No" muncul sebagai pilihan
 * "Tidak" dan bertentangan dengan cara backend serta worker membacanya.
 */
/** Nilai yang ditampilkan pilihan. Hanya `no` dan `yes` huruf kecil yang dianggap pilihan pengguna. */
export function visaSelectValue(stored: unknown): VisaChoice {
  return stored === "no" || stored === "yes" ? stored : VISA_UNSET; // hanya no atau yes yang sah, selain itu belum dipilih
}

/*
 * visaValueToStore
 * Tujuan: nilai yang ditulis ke `require_visa` saat pengguna memilih di dropdown. Karena aturannya sama dengan
 * pembacaan, fungsi ini memanggil visaSelectValue (satu aturan, dua pintu). Hasilnya hanya "no", "yes", atau "".
 * Dengan begitu tidak mungkin tertulis "No" huruf besar atau nilai aneh dari layar.
 * Efek samping: tidak ada (penulisan ke database dilakukan pemanggil di automation-settings.tsx lewat updateField).
 * Kalau diubah: bila fungsi ini meneruskan `selected` apa adanya, nilai di luar tiga pilihan bisa masuk database.
 */
/** Nilai yang ditulis ke `require_visa` untuk pilihan di layar. Apa pun selain `no` dan `yes` ditulis kosong. */
export function visaValueToStore(selected: unknown): VisaChoice {
  return visaSelectValue(selected); // ubah nilai terpilih menjadi nilai pilihan
}

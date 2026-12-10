/*
 * BERKAS: src/lib/settingsForm.ts
 *
 * PERAN
 * Kumpulan fungsi kecil yang mengubah teks isian formulir (kolom daftar dipisah koma, kolom angka, masa pemberitahuan, dan
 * nominal gaji) menjadi nilai yang tepat untuk disimpan, dan sebaliknya. Murni (tanpa React), bisa dites dengan `node --test`.
 * Berkas ini lahir dari dua bug lama: kolom daftar disusun ulang tiap ketikan sehingga spasi dan koma yang baru diketik
 * hilang, dan kolom angka yang dikosongkan terkirim sebagai 0 (karena `Number("") === 0`).
 *
 * POSISI DI ALUR APPLIFY
 * - src/routes/automation-settings.tsx (Pengaturan Agen): CommaListField memakai parseCommaList, listToText, dan sameList;
 *   kolom masa pemberitahuan memakai parseNoticePeriod dan noticePeriodToText; kolom gaji memakai parseIndonesianSalary
 *   dan numberToText.
 * - src/routes/profile.tsx (Profil): preferensi gaji memakai numberToText dan parseIndonesianSalary.
 * - Hasilnya dikirim ke backend sebagai kolom `user_automation_settings` (misalnya desired_salary, current_ctc,
 *   notice_period, search_keywords) lewat src/services/automationApi.ts.
 * - Tes: tests/settingsForm.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip `prepareForValidation()` pada Form Request Laravel, atau accessor/mutator (`setDesiredSalaryAttribute`) yang
 * membersihkan masukan sebelum disimpan: pecah teks koma menjadi array, ubah "6,5 jt" menjadi 6500000, dan ubah teks kosong
 * menjadi NULL (bukan 0) di kolom MySQL.
 *
 * DAFTAR ISI
 * - parseCommaList(), listToText(), sameList(): kolom daftar dipisah koma.
 * - parseOptionalNumber(): angka positif opsional (saat ini hanya dipakai tes).
 * - parseNoticePeriod(), noticePeriodToText(): masa pemberitahuan dalam hari (0 sah).
 * - parseIndonesianSalary(): pembaca nominal gaji gaya Indonesia (jt, juta, rb, titik ribuan, dan seterusnya).
 * - numberToText(): angka tersimpan menjadi isi kolom.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa kolom angka kosong harus null, bukan 0?"
 *    `Number("")` bernilai 0 di JavaScript, sehingga kolom kosong dulu tersimpan sebagai 0 dan terbaca sebagai "gaji nol".
 *    Fungsi di sini mengembalikan null untuk kosong, bukan angka, nol, negatif, atau tak terhingga.
 * 2. "Bagaimana '6.500', '6,5', dan '6,5 jt' dibaca?"
 *    "6.500" tanpa satuan = 6500 (titik diikuti tepat tiga digit dianggap pemisah ribuan). "6,5" tanpa satuan ambigu
 *    sehingga hasilnya null (tidak menebak). "6,5 jt" = 6.500.000.
 * 3. "Kenapa masa pemberitahuan menerima 0 sedangkan parseOptionalNumber menolaknya?"
 *    0 hari berarti "bisa langsung", jawaban yang sah. Untuk gaji, 0 tidak bermakna dan backend juga membuangnya jadi null.
 */
/**
 * Nilai formulir Pengaturan Agen, murni supaya bisa dites dengan `node --test`.
 *
 * Dua kesalahan lama: kolom daftar dipisah koma disusun ulang dari array setiap ketikan (spasi dan koma yang
 * baru diketik hilang), dan kolom angka yang dikosongkan terkirim sebagai 0 (Number("") === 0).
 */

/**
 * [parseCommaList]
 * Memecah teks "React, Node ,, Go" menjadi ["React", "Node", "Go"].
 * Parameter: `raw` teks mentah. Nilai kembali: array string.
 * Langkah (rantai method): `split(",")` memecah di koma; `map(item => item.trim())` memangkas spasi tepi;
 * `filter(Boolean)` membuang potongan kosong (string kosong dianggap falsy).
 */
/** "React, Node ,, Go" -> ["React", "Node", "Go"]. Potongan kosong dibuang, spasi pinggir dipangkas. */
export function parseCommaList(raw: string): string[] {
  // Mulai dari teks mentah seperti "a, b, c" lalu rantai tiga langkah di bawah.
  return raw
    .split(",") // pecah pada koma menjadi array
    .map((item) => item.trim()) // buang spasi di awal dan akhir tiap item
    .filter(Boolean); // buang item kosong (filter(Boolean) membuang string kosong)
}

/**
 * [listToText]
 * Kebalikan parseCommaList: array menjadi teks "a, b, c" untuk kolom isian. Bila bukan array (null/undefined) hasilnya "".
 * `readonly string[] | null | undefined` = array string yang tidak diubah, atau tidak ada.
 */
/** Daftar untuk ditampilkan di kolom isian. */
export function listToText(list: readonly string[] | null | undefined): string {
  // Bila array: gabung dengan ", "; bukan array (null atau undefined): string kosong.
  return Array.isArray(list) ? list.join(", ") : "";
}

/**
 * Membandingkan dua daftar isinya (urutan dan nilai). Nilai null/undefined dianggap daftar kosong (`?? []`).
 * Hasil true bila panjangnya sama dan setiap elemen pada indeks yang sama sama (`every`). Dipakai CommaListField di
 * automation-settings.tsx agar kolom yang sedang diketik tidak ditimpa data dari luar bila isinya sebenarnya sama.
 */
export function sameList(a: readonly string[] | null | undefined, b: readonly string[] | null | undefined): boolean {
  // Ambil a, atau array kosong bila null/undefined (`??`).
  const x = a ?? [];
  // Sama untuk b.
  const y = b ?? [];
  // Sama bila panjangnya sama dan setiap elemen sama pada posisi yang sama (every).
  return x.length === y.length && x.every((item, i) => item === y[i]);
}

/**
 * [parseOptionalNumber]
 * Membaca angka positif opsional dari teks isian.
 * Parameter: `raw`. Nilai kembali: angka, atau null bila kosong, bukan angka, nol, negatif, atau tak terhingga.
 * Langkah: pangkas spasi; kosong -> null; `Number(text)`; syaratnya `Number.isFinite(n) && n > 0`.
 * Catatan: pencarian di src/ menunjukkan fungsi ini hanya dipanggil oleh tests/settingsForm.test.ts (tidak ada pemanggil di
 * kode produksi saat ini).
 */
/**
 * Angka dari kolom isian. Kosong, bukan angka, nol, negatif, atau tak terhingga = null (kolom database boleh
 * null). Backend juga membuang 0 jadi null, jadi 0 tidak pernah jawaban yang dimaksud.
 */
export function parseOptionalNumber(raw: string): number | null {
  // Rapikan spasi di tepi.
  const text = raw.trim();
  // Kosong berarti belum diisi: null.
  if (!text) return null;
  // Ubah teks ke angka (bukan angka menghasilkan NaN).
  const n = Number(text);
  // Angka terhingga lebih dari 0 dipakai; selain itu null.
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * [parseNoticePeriod]
 * Membaca masa pemberitahuan (hari) dari teks isian; versi yang menerima 0.
 * Nilai kembali: bilangan bulat >= 0, atau null (kosong, bukan angka, atau negatif).
 * `Math.round(n)` membulatkan pecahan ke bilangan bulat terdekat ("2.6" menjadi 3).
 * Kalau diubah: mengganti `n >= 0` menjadi `n > 0` membuat "0" (bisa langsung) ditolak dan tersimpan sebagai kosong.
 */
// STATUS UAT-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/settingsForm.test.ts) | E2E BELUM
/**
 * Masa pemberitahuan (hari). Beda dengan parseOptionalNumber: 0 sah dan berarti bisa langsung ("Isi 0 bila bisa langsung"
 * di Profil), jadi 0 tetap 0. Kosong, bukan angka, dan negatif = null (belum diisi).
 */
export function parseNoticePeriod(raw: string): number | null {
  // Rapikan spasi di tepi.
  const text = raw.trim();
  // Kosong berarti belum diisi: null.
  if (!text) return null;
  // Ubah teks ke angka.
  const n = Number(text);
  // Angka terhingga 0 atau lebih dibulatkan (0 boleh: bisa langsung); selain itu null.
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/**
 * [noticePeriodToText]
 * Kebalikannya: angka tersimpan menjadi isi kolom. Hanya angka terhingga >= 0 yang ditampilkan (`String(value)`); null atau
 * tidak ada menjadi "". Angka 0 tampil "0".
 */
/** Masa pemberitahuan tersimpan -> isi kolom. null atau tidak ada = kosong; 0 = "0" (bisa langsung). */
export function noticePeriodToText(value: number | null | undefined): string {
  // Angka terhingga 0 atau lebih ditampilkan sebagai teks; selain itu string kosong.
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? String(value) : "";
}

/**
 * [parseIndonesianSalary]
 * Membaca nominal gaji gaya Indonesia dari teks bebas menjadi rupiah per bulan (bilangan bulat), atau null bila tidak jelas.
 * Parameter: `raw` teks isian. Contoh: "Rp 5.000.000" -> 5000000; "6,5 jt" -> 6500000; "8 juta/bulan" -> 8000000;
 * "6,5" -> null (ambigu); "abc" -> null.
 * Langkah:
 * 1. Normalisasi: pangkas, huruf kecil, spasi non-pecah diganti spasi, buang awalan "rp"/"idr", buang akhiran
 *    "/bulan", "per bulan", "sebulan", dan ",-".
 * 2. Teks kosong: null. Lipat beberapa spasi menjadi satu.
 * 3. Pola "angka + satuan" (jt, juta, jutaan, rb, ribu, m, miliar, milyar): hitung angka * pengali. Di jalur ini titik atau
 *    koma SELALU dianggap desimal. Pengali: jt/juta/jutaan/m = 1.000.000; miliar/milyar = 1.000.000.000; rb/ribu = 1.000.
 * 4. Tanpa satuan: ubah pemisah ribuan (1.234.567 atau 1,234,567) menjadi angka polos, atau baca desimal gaya Indonesia
 *    (1.234.567,50) dan gaya Inggris (1,234,567.50). Desimal tanpa satuan seperti "6,5" ambigu, jadi null.
 * 5. Teks akhir harus murni digit (boleh satu bagian desimal); selain itu null. Hasil harus terhingga dan > 0,
 *    lalu dibulatkan.
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan langkah "6,5 tanpa satuan -> null" berisiko menyimpan gaji yang salah dengan faktor 1.000.000.
 */
/**
 * Membaca nominal gaji Indonesia. Titik/koma berkelompok tiga digit dianggap pemisah ribuan; koma atau titik
 * desimal diperbolehkan sebelum satuan (mis. "6,5 jt"). Tanpa satuan, "6.500" berarti enam ribu lima ratus.
 */
export function parseIndonesianSalary(raw: string): number | null {
  // `let` karena nilainya diperbarui terus. Rantai `.replace(regex, ...)` di bawah dijalankan berurutan:
  //  (a) pola untuk spasi non-pecah (kode Unicode 00A0, sering ikut tersalin dari web) dengan flag g: diganti spasi biasa;
  //      flag `g` = semua kemunculan.
  //  (b) pola ^(?:rp\.?|idr)\s* dengan flag i: awalan "rp", "rp." atau "idr" plus spasi setelahnya; `(?:...)` = kelompok
  //      tanpa menangkap, `\.?` = titik opsional, flag `i` = tidak membedakan huruf besar kecil.
  //  (c) pola \s*(?:\/|per\s*)(?:bulan|bln|bulanan)$ ATAU \s*sebulan$ (flag i): akhiran "/bulan", "per bulan", "/bln",
  //      "/bulanan", atau akhiran "sebulan" (tanda `|` di tengah memisahkan dua pola utuh; `$` = akhir teks).
  //  (d) pola ,-$ : akhiran ",-" (gaya penulisan rupiah "5.000.000,-").
  let text = raw.trim().toLowerCase().replace(/\u00a0/g, " ")
    .replace(/^(?:rp\.?|idr)\s*/i, "") // buang awalan "Rp", "Rp." atau "IDR" beserta spasinya (tidak peka huruf besar-kecil)
    .replace(/\s*(?:\/|per\s*)(?:bulan|bln|bulanan)$|\s*sebulan$/i, "") // buang akhiran "/bulan", "per bulan", "bulanan", "/bln" atau "sebulan"
    .replace(/,-$/, "") // buang akhiran ",-"
    .trim(); // rapikan spasi di tepi lagi
  // Tidak ada yang tersisa: null.
  if (!text) return null;
  // Padatkan spasi ganda menjadi satu.
  text = text.replace(/\s+/g, " ");

  // Pola "angka + satuan": ^([0-9]+(?:[.,][0-9]+)?) = angka dengan bagian desimal opsional (titik atau koma) di grup 1;
  // \s* = spasi opsional; (jt|juta(?:an)?|juta|rb|ribu|m|miliar|milyar)$ = satuan di grup 2, harus menutup teks.
  // `text.match(regex)` mengembalikan array grup, atau null bila tidak cocok. Satuan "m" diperlakukan sebagai juta
  // (alasannya tidak tercatat di kode; kemungkinan singkatan "M" yang lazim dipakai untuk juta di lowongan kerja).
  const withUnit = text.match(/^([0-9]+(?:[.,][0-9]+)?)\s*(jt|juta(?:an)?|juta|rb|ribu|m|miliar|milyar)$/i);
  // Ada pola angka + satuan (misalnya "6,5 jt"):
  if (withUnit) {
    // Koma desimal diganti titik supaya `Number()` mengerti ("6,5" menjadi 6.5).
    const amount = Number(withUnit[1].replace(",", "."));
    const unit = withUnit[2].toLowerCase(); // satuan dalam huruf kecil
    // Pengali satuan (ternary bersarang): juta = 1_000_000, miliar = 1_000_000_000, selain itu (rb, ribu) = 1_000.
    // Garis bawah pada angka (1_000_000) hanya pemisah baca; nilainya 1000000.
    const multiplier = ["jt", "juta", "jutaan", "m"].includes(unit)
      ? 1_000_000 // jt, juta, jutaan, atau m dikalikan 1.000.000
      : ["miliar", "milyar"].includes(unit) ? 1_000_000_000 : 1_000; // miliar atau milyar dikali 1.000.000.000; selain itu (rb, ribu) dikali 1.000
    // Hasil = angka dikali pengali.
    const result = amount * multiplier;
    // Hasil terhingga dan lebih dari 0 dibulatkan; selain itu null.
    return Number.isFinite(result) && result > 0 ? Math.round(result) : null;
  }

  // Cabang tanpa satuan, diperiksa berurutan:
  //  1. /^\d{1,3}(?:\.\d{3})+$/ atau /^\d{1,3}(?:,\d{3})+$/ : 1-3 digit lalu satu atau lebih kelompok ".ddd" (atau ",ddd"),
  //     berarti pemisah ribuan; semua titik dan koma dibuang ("1.234.567" -> "1234567").
  //  2. /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/ : ribuan titik + desimal koma ("1.234.567,50"); titik dibuang, koma jadi titik.
  //  3. /^\d{1,3}(?:,\d{3})+\.\d{1,2}$/ : ribuan koma + desimal titik; koma dibuang.
  //  4. /^\d+[,.]\d+$/ : desimal polos tanpa satuan ("6,5"): ambigu, jadi null.
  // Hapus pemisah ribuan bergaya Indonesia (1.234.567) atau gaya Inggris (1,234,567).
  if (/^\d{1,3}(?:\.\d{3})+$/.test(text) || /^\d{1,3}(?:,\d{3})+$/.test(text)) {
    text = text.replace(/[.,]/g, ""); // pemisah ribuan titik atau koma ("6.500.000"): buang semua pemisah
  } else if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(text)) { // titik ribuan dengan koma desimal ("6.500.000,50")
    text = text.replace(/\./g, "").replace(",", "."); // buang titik ribuan, koma menjadi titik desimal
  } else if (/^\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(text)) { // koma ribuan dengan titik desimal ("6,500,000.50")
    text = text.replace(/,/g, ""); // buang koma ribuan
  } else if (/^\d+[,.]\d+$/.test(text)) { // desimal tanpa satuan ("6,5")
    // Desimal tanpa satuan ("6,5") ambigu: enam setengah juta atau Rp 6,5? Minta satuan, jangan menebak.
    return null;
  }

  // Penjaga akhir: sisa teks harus berupa digit dengan paling banyak satu bagian desimal. Huruf atau tanda lain -> null.
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  // Sekarang teks harus murni angka; ubah ke Number.
  const result = Number(text);
  // Terhingga dan lebih dari 0 dibulatkan; selain itu null.
  return Number.isFinite(result) && result > 0 ? Math.round(result) : null;
}

/**
 * [numberToText]
 * Angka tersimpan menjadi isi kolom. null, tidak ada, 0, negatif, atau bukan angka terhingga menjadi "" (kolom kosong).
 * Alasannya: backend memperlakukan 0 sebagai "tidak diisi" (sisa dari kolom yang dulu terkirim sebagai 0), dan tidak ada
 * angka bawaan yang tidak pernah disimpan.
 * Kalau diubah: bila `value > 0` diganti `value >= 0`, gaji lama bernilai 0 tampil "0" di kolom, bukan kosong.
 */
/**
 * Angka yang tersimpan -> isi kolom. null, tidak ada, atau 0 = kolom kosong: backend memperlakukan 0 sebagai
 * "tidak diisi" (sisa dari kolom yang dulu terkirim sebagai 0), dan tidak ada angka bawaan yang tak pernah disimpan.
 */
export function numberToText(value: number | null | undefined): string {
  // Angka terhingga lebih dari 0 ditampilkan sebagai teks; selain itu string kosong.
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? String(value) : "";
}

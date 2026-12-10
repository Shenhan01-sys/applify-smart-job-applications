/**
 * =====================================================================================================
 * greenEvidence.ts : memeriksa apakah JUDUL atau DESKRIPSI lowongan benar-benar memuat istilah lingkungan
 * =====================================================================================================
 *
 * PERAN FILE
 * Halaman "Karier Hijau" menampilkan lowongan yang ditandai `jobs.is_green = true`. Tanda itu dulu diberikan
 * dari tebakan model AI terhadap NAMA PERUSAHAAN, sehingga peran yang tidak ada hubungannya dengan lingkungan
 * ikut tampil. File ini menyediakan pemeriksaan berbasis KATA: lowongan dianggap punya bukti hijau hanya bila
 * judul atau deskripsinya sendiri memuat istilah lingkungan dari daftar. Nama perusahaan tidak dihitung.
 *
 * POSISI DI ALUR APPLIFY
 *   worker/src/lib/greenEvidence.ts   : berkas asal di paket worker; dipakai handlers/companyInsight.ts untuk memutuskan
 *                                       nilai `jobs.is_green` (skor model >= 70 DAN ada bukti). Daftar istilahnya wajib sama.
 *   src/services/greenCareerService.ts : (frontend) listGreenJobs() mengambil baris `jobs` dengan is_green = true
 *                                       lalu memanggil hasGreenEvidence() sebagai penyaring tampilan.
 *   Tes: tests/greenEvidence.test.ts membandingkan daftar istilah frontend dengan salinan worker.
 *
 * ANALOGI LARAVEL/MYSQL
 * Penyaring ini mirip `->filter()` pada Collection setelah `->get()`: kueri SQL sudah mengambil
 * `WHERE is_green = 1`, lalu hasilnya disaring lagi di aplikasi dengan aturan yang terlalu rumit untuk SQL.
 * Datanya sendiri di database tidak diubah, hanya yang ditampilkan.
 *
 * DAFTAR ISI
 *   STRONG_GREEN_TERMS    : istilah kuat (satu saja di judul/deskripsi sudah cukup)
 *   WEAK_GREEN_TERMS      : istilah lemah (butuh di judul, atau dua istilah berbeda di deskripsi)
 *   pad(), has()          : normalisasi teks dan pencocokan kata utuh
 *   hasGreenEvidence()    : fungsi penyaring utama
 *   GREEN_SCORE_THRESHOLD, decideGreen() : aturan nilai is_green (skor + bukti)
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa kata 'solar' atau 'lingkungan' tidak dimasukkan sendirian ke daftar?"
 *    Jawab: dalam bahasa Indonesia "solar" berarti bahan bakar diesel, dan "lingkungan kerja" ada di hampir
 *    semua lowongan, jadi keduanya menghasilkan banyak positif palsu. Hanya frasa spesifik yang dipakai.
 * 2. "Apa bedanya istilah kuat dan lemah?"
 *    Jawab: istilah lemah seperti "sustainable" sering hanya kalimat promosi. Ia baru dihitung bila ada di
 *    judul, atau bila sedikitnya dua istilah lemah yang berbeda muncul di deskripsi.
 * 3. "Kenapa pencocokan memakai kata utuh, bukan sekadar includes() pada teks asli?"
 *    Jawab: agar "ebt" tidak cocok di dalam kata lain (mis. "debt"). Teks diberi spasi di kedua ujung dan
 *    istilah juga, jadi `includes(" ebt ")` hanya cocok bila "ebt" berdiri sendiri sebagai kata.
 * 4. "Kenapa kodenya ada dua salinan (frontend dan worker)?"
 *    Jawab: keduanya paket terpisah yang tidak berbagi kode. Tes membandingkan daftar istilah keduanya supaya tidak melenceng.
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

/**
 * Bukti hijau di isi lowongan, untuk penandaan `jobs.is_green` (Karier Hijau).
 *
 * Uji klik produksi 21 November 2026 (temuan 26): Karier Hijau menampilkan Frontend Engineer (Tokopedia),
 * Management Consultant (McKinsey), Tax Consultant (PwC), dan peran lain yang tidak berkaitan dengan lingkungan.
 * Penandaannya dulu hanya dari tebakan model terhadap nama perusahaan (assessCompanyGreen di insight.ts).
 * Kini sebuah lowongan hanya ditandai hijau bila model memberi skor tinggi DAN judul atau deskripsi lowongan itu
 * sendiri memuat istilah lingkungan. Nama perusahaan tidak dihitung.
 *
 * Istilah dicocokkan sebagai kata atau frasa utuh. "solar" tidak dipakai sendirian karena dalam bahasa Indonesia
 * itu bahan bakar diesel; "lingkungan" tidak dipakai sendirian karena "lingkungan kerja" ada di hampir semua lowongan.
 * Salinan dari worker/src/lib/greenEvidence.ts (paket terpisah, daftar istilah sama; tests/greenEvidence.test.ts
 * membandingkan keduanya). Di frontend dipakai sebagai penyaring saat menampilkan: baris `jobs.is_green` yang ditandai
 * sebelum aturan ini ada, dan judul serta deskripsinya tidak memuat istilah lingkungan, tidak ditampilkan di Karier
 * Hijau. Datanya sendiri tidak diubah.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `node --test`.
 */

/**
 * Daftar istilah kuat (Indonesia dan Inggris): energi terbarukan, tenaga surya, jejak karbon, pengelolaan sampah,
 * kendaraan listrik, dan sebagainya.
 * `readonly string[]` berarti array teks yang tidak boleh diubah isinya oleh kode lain (hanya dibaca).
 * Satu kemunculan di judul ATAU deskripsi sudah cukup (lihat hasGreenEvidence).
 * Kalau diubah: menambah istilah umum (mis. "lingkungan" sendirian) membuat banyak lowongan salah ditandai hijau;
 * menghapus istilah membuat lowongan yang relevan tersaring dan hilang dari Karier Hijau. Daftar yang sama ada
 * di worker, jadi ubah keduanya bersamaan (tes membandingkannya).
 */
/** Istilah yang menunjuk kegiatan lingkungan; satu saja di judul atau deskripsi sudah cukup. */
export const STRONG_GREEN_TERMS: readonly string[] = [
  "energi terbarukan", "energi baru terbarukan", "renewable energy", "renewable", "ebt", "plts",
  "tenaga surya", "panel surya", "energi surya", "solar panel", "solar energy", "solar power",
  "tenaga angin", "wind power", "wind turbine", "wind farm", "hydropower", "pembangkit listrik tenaga air",
  "panas bumi", "geothermal", "biomassa", "biomass", "biogas", "bioenergi", "bioenergy", "biofuel",
  "efisiensi energi", "energy efficiency",
  "jejak karbon", "carbon footprint", "carbon credit", "kredit karbon", "carbon emission", "emisi karbon",
  "gas rumah kaca", "greenhouse gas", "net zero", "dekarbonisasi", "decarbonization", "decarbonisation",
  "perubahan iklim", "climate change", "climate action",
  "environmental", "lingkungan hidup", "pelestarian lingkungan", "kelestarian lingkungan", "dampak lingkungan", "amdal",
  "pengelolaan sampah", "pengelolaan limbah", "waste management", "daur ulang", "recycling", "circular economy", "ekonomi sirkular",
  "pengolahan air", "water treatment", "konservasi", "conservation", "kehutanan", "forestry", "reforestasi",
  "biodiversity", "keanekaragaman hayati", "pertanian berkelanjutan", "sustainable agriculture",
  "kendaraan listrik", "electric vehicle", "mobilitas listrik",
  "energi hijau", "green energy", "green building", "bangunan hijau", "ekonomi hijau", "green economy", "hidrogen hijau", "green hydrogen",
];

/**
 * Daftar istilah lemah. Kata ini sering muncul sebagai kalimat promosi perusahaan ("pertumbuhan berkelanjutan"),
 * bukan tanda pekerjaan lingkungan, jadi syaratnya lebih ketat daripada istilah kuat.
 * Kalau diubah: menaikkan istilah lemah menjadi kuat membuat lowongan promosi biasa ikut tampil di Karier Hijau.
 */
/**
 * Istilah yang sering muncul sebagai kalimat promosi ("pertumbuhan berkelanjutan"). Baru dihitung bila ada di
 * judul, atau bila sedikitnya dua istilah berbeda dari daftar ini ada di deskripsi.
 */
export const WEAK_GREEN_TERMS: readonly string[] = ["sustainability", "sustainable", "keberlanjutan", "berkelanjutan", "esg"];

/**
 * Menormalkan teks menjadi bentuk yang aman untuk pencocokan kata utuh.
 *
 * Parameter: text, nilai apa pun (judul/deskripsi dari database bisa null atau bukan teks).
 * Nilai kembali: teks huruf kecil, tag HTML dibuang, semua yang bukan huruf a-z atau angka 0-9 menjadi satu spasi,
 * dengan SATU spasi di awal dan akhir.
 * Langkah (rantai `.replace`):
 *  1. `.toLowerCase()`: huruf kecil semua.
 *  2. `/<[^>]*>/g`: cari `<`, lalu karakter apa pun yang BUKAN `>` (kelas `[^>]`, bintang = nol atau lebih),
 *     lalu `>`; flag `g` = semua kemunculan. Efek: membuang tag HTML seperti `<p>` dan `<li>` dari deskripsi.
 *  3. `/[^a-z0-9]+/g`: satu atau lebih karakter selain huruf kecil/angka (tanda baca, huruf beraksen, emoji, spasi)
 *     menjadi satu spasi. Catatan: huruf non-ASCII ikut dianggap pemisah.
 *  4. `/\s+/g`: rapikan spasi berurutan menjadi satu (praktis redundan setelah langkah 3, tetapi tidak berbahaya).
 *  5. `.trim()` lalu dibungkus spasi di kedua ujung lewat template literal.
 * Efek samping: tidak ada. Kalau diubah: tanpa spasi pembungkus, `includes("ebt")` akan cocok di tengah kata
 * seperti "debt".
 */
/** Huruf kecil; selain a-z dan 0-9 menjadi spasi; diberi spasi di kedua ujung untuk pencocokan kata utuh. */
function pad(text: unknown): string {
  const s = typeof text === "string" ? text : "";
  return ` ${s.toLowerCase().replace(/<[^>]*>/g, " ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim()} `;
}

/**
 * Apakah `term` muncul sebagai kata/frasa utuh di `hay` (teks yang sudah lewat pad).
 * Istilah dinormalkan dengan cara yang sama seperti pad (huruf kecil, non-alfanumerik menjadi satu spasi, trim),
 * dibungkus spasi, lalu dicari lewat `includes`. Dengan begitu "solar panel" cocok dengan "Solar-Panel" di teks,
 * dan "esg" tidak cocok di "message". Fungsi panah (arrow function) satu ekspresi, mengembalikan boolean.
 */
const has = (hay: string, term: string): boolean => hay.includes(` ${term.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `);

/**
 * Penyaring utama: apakah lowongan ini punya bukti kegiatan lingkungan DI ISINYA SENDIRI.
 *
 * Parameter: title, description (nilai apa pun; null diperlakukan sebagai teks kosong lewat pad).
 * Nilai kembali: true bila salah satu terpenuhi:
 *  1. Ada istilah KUAT di judul atau deskripsi.
 *  2. Ada istilah LEMAH di judul.
 *  3. Ada sedikitnya DUA istilah lemah yang berbeda di deskripsi.
 * `Array.some` berhenti pada elemen pertama yang cocok; `Array.filter(...).length >= 2` menghitung
 * jumlah istilah lemah berbeda yang cocok.
 * Efek samping: tidak ada. Kalau diubah: mengganti `>= 2` menjadi `>= 1` membuat satu kata "sustainable" di
 * deskripsi cukup untuk menandai hijau, sehingga lowongan promosi biasa kembali lolos.
 */
/** Apakah judul atau deskripsi lowongan itu sendiri memuat bukti kegiatan lingkungan. */
export function hasGreenEvidence(title: unknown, description: unknown): boolean {
  const t = pad(title);
  const d = pad(description);
  if (STRONG_GREEN_TERMS.some((k) => has(t, k) || has(d, k))) return true;
  if (WEAK_GREEN_TERMS.some((k) => has(t, k))) return true;
  return WEAK_GREEN_TERMS.filter((k) => has(d, k)).length >= 2;
}

/**
 * Ambang skor hijau dari model AI (0 sampai 100). Skor di bawah 70 tidak ditandai hijau walau ada bukti kata.
 * Sama dengan nilai yang dipakai insight.ts di sisi server. Kalau diubah: menaikkan ambang mengurangi jumlah
 * lowongan hijau; menurunkannya menambahnya. Ubah bersamaan dengan sisi server agar konsisten.
 */
/** Ambang skor hijau dari model (insight.ts memakai nilai yang sama). */
export const GREEN_SCORE_THRESHOLD = 70;

/**
 * Menentukan nilai `jobs.is_green`: skor model cukup tinggi DAN ada bukti kata di isi lowongan.
 *
 * Parameter: score (skor model), title, description, threshold (bawaan GREEN_SCORE_THRESHOLD).
 * Nilai kembali: true bila `score` angka terbatas, `score >= threshold`, dan hasGreenEvidence benar.
 * Catatan: di frontend, hanya hasGreenEvidence yang dipakai (greenCareerService). Fungsi ini dan konstanta di atas
 * tampaknya hanya untuk menjaga kesamaan aturan dengan salinan di worker, tempat penandaan dilakukan.
 * Efek samping: tidak ada. Kalau diubah: menghapus pemeriksaan bukti mengembalikan perilaku lama (hijau dari tebakan model).
 */
/** Nilai `jobs.is_green`: skor model cukup tinggi dan ada bukti di isi lowongan. */
export function decideGreen(score: number, title: unknown, description: unknown, threshold: number = GREEN_SCORE_THRESHOLD): boolean {
  return Number.isFinite(score) && score >= threshold && hasGreenEvidence(title, description);
}

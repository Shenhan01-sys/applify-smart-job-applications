/**
 * ============================================================================
 * lib/greenEvidence.ts — bukti "hijau" pada isi lowongan (fitur Karier Hijau)
 * ============================================================================
 *
 * PERAN FILE
 * Menentukan apakah sebuah lowongan layak ditandai `jobs.is_green`. Skor dari model AI saja tidak cukup: judul atau
 * deskripsi lowongan itu sendiri harus memuat istilah lingkungan (daftar kata kunci di sini). Nama perusahaan tidak
 * dihitung. File ini TypeScript murni tanpa impor, jadi mudah dites.
 *
 * POSISI DI ALUR APPLIFY
 * Dipakai handlers/companyInsight.ts (memutuskan nilai is_green) dan lib/insight.ts (ambang skor yang sama).
 * Daftar yang sama disalin di paket frontend (src/lib/greenEvidence.ts); tes membandingkan keduanya.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti helper `isGreenJob($job)` yang menyaring dengan `LIKE '%solar%' OR ...`, tetapi dengan pencocokan kata utuh.
 *
 * DAFTAR ISI
 *   STRONG_GREEN_TERMS, WEAK_GREEN_TERMS : daftar istilah
 *   pad()                                : normalisasi teks
 *   has()                                : cocok kata/frasa utuh
 *   hasGreenEvidence(title, description) : boolean
 *   GREEN_SCORE_THRESHOLD (70), decideGreen() : keputusan akhir
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak cukup skor model?" Uji klik produksi (21 Nov 2026) menampilkan peran tak berkaitan (mis. konsultan pajak) di Karier Hijau karena model menebak dari nama perusahaan besar.
 * 2. "Kenapa 'solar' atau 'lingkungan' tidak dipakai sendirian?" 'solar' dalam bahasa Indonesia = bahan bakar diesel; 'lingkungan' ada di frasa 'lingkungan kerja' pada hampir semua lowongan.
 * 3. "Apa bedanya strong dan weak?" Strong cukup satu kata (judul atau deskripsi). Weak ('sustainable', 'esg') hanya dihitung bila di judul, atau minimal dua istilah weak berbeda di deskripsi.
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
 * Daftar yang sama disalin di applify-smart-job-applications/src/lib/greenEvidence.ts (paket terpisah); tes di
 * sana membandingkan keduanya.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `tsx --test`.
 */

// `readonly string[]` = array yang tidak boleh diubah (tipe). Isinya campuran bahasa Indonesia dan Inggris karena lowongan memakai keduanya.
/** Istilah yang menunjuk kegiatan lingkungan; satu saja di judul atau deskripsi sudah cukup. */
export const STRONG_GREEN_TERMS: readonly string[] = [
  // Istilah energi terbarukan dan surya.
  "energi terbarukan", "energi baru terbarukan", "renewable energy", "renewable", "ebt", "plts",
  // Istilah tenaga surya.
  "tenaga surya", "panel surya", "energi surya", "solar panel", "solar energy", "solar power",
  // Istilah angin dan air.
  "tenaga angin", "wind power", "wind turbine", "wind farm", "hydropower", "pembangkit listrik tenaga air",
  // Panas bumi dan bioenergi.
  "panas bumi", "geothermal", "biomassa", "biomass", "biogas", "bioenergi", "bioenergy", "biofuel",
  // Efisiensi energi.
  "efisiensi energi", "energy efficiency",
  // Jejak karbon dan emisi.
  "jejak karbon", "carbon footprint", "carbon credit", "kredit karbon", "carbon emission", "emisi karbon",
  // Gas rumah kaca dan dekarbonisasi.
  "gas rumah kaca", "greenhouse gas", "net zero", "dekarbonisasi", "decarbonization", "decarbonisation",
  // Perubahan iklim.
  "perubahan iklim", "climate change", "climate action",
  // Lingkungan hidup dan AMDAL (analisis dampak lingkungan).
  "environmental", "lingkungan hidup", "pelestarian lingkungan", "kelestarian lingkungan", "dampak lingkungan", "amdal",
  // Sampah, limbah, daur ulang.
  "pengelolaan sampah", "pengelolaan limbah", "waste management", "daur ulang", "recycling", "circular economy", "ekonomi sirkular",
  // Air, konservasi, kehutanan.
  "pengolahan air", "water treatment", "konservasi", "conservation", "kehutanan", "forestry", "reforestasi",
  // Keanekaragaman hayati dan pertanian berkelanjutan.
  "biodiversity", "keanekaragaman hayati", "pertanian berkelanjutan", "sustainable agriculture",
  // Kendaraan listrik.
  "kendaraan listrik", "electric vehicle", "mobilitas listrik",
  // Istilah berawalan hijau/green.
  "energi hijau", "green energy", "green building", "bangunan hijau", "ekonomi hijau", "green economy", "hidrogen hijau", "green hydrogen",
];

// Daftar istilah lemah (sering hanya kalimat promosi). Hanya dihitung dengan syarat tambahan di hasGreenEvidence.
/**
 * Istilah yang sering muncul sebagai kalimat promosi ("pertumbuhan berkelanjutan"). Baru dihitung bila ada di
 * judul, atau bila sedikitnya dua istilah berbeda dari daftar ini ada di deskripsi.
 */
export const WEAK_GREEN_TERMS: readonly string[] = ["sustainability", "sustainable", "keberlanjutan", "berkelanjutan", "esg"];

/**
 * Normalisasi teks untuk pencocokan kata utuh. Rantai: huruf kecil -> buang tag HTML (`<[^>]*>` = "<" lalu apa pun
 * selain ">" sampai ">") -> semua karakter selain a-z0-9 jadi spasi -> ratakan spasi -> trim -> beri spasi di kedua ujung.
 * Contoh: "<b>Solar Panel!</b>" -> " solar panel ". Nilai non-string dianggap "" (jadi hasilnya "  ").
 */
/** Huruf kecil; selain a-z dan 0-9 menjadi spasi; diberi spasi di kedua ujung untuk pencocokan kata utuh. */
// Menyiapkan teks agar pencarian kata utuh mudah.
function pad(text: unknown): string {
  // Selain string dianggap kosong.
  const s = typeof text === "string" ? text : "";
  // Huruf kecil, buang tag HTML dan tanda baca, lalu beri spasi di kedua ujung. Contoh: "<b>Solar Panel</b>!" menjadi " solar panel ".
  return ` ${s.toLowerCase().replace(/<[^>]*>/g, " ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim()} `;
}

// Cocok kata/frasa utuh: istilah dinormalisasi dengan cara yang sama lalu dicari sebagai " istilah " di teks yang sudah
// diberi spasi ujung. Dengan begitu "ebt" tidak cocok di dalam kata "debt".
// Karena diapit spasi, "ebt" tidak cocok dengan potongan kata "debt".
const has = (hay: string, term: string): boolean => hay.includes(` ${term.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `);

/**
 * Parameter : title, description = teks lowongan (unknown; non-string dianggap kosong).
 * Kembali   : true bila ada bukti.
 * Langkah   : (1) satu istilah strong di judul ATAU deskripsi -> true. (2) satu istilah weak di judul -> true.
 *             (3) minimal 2 istilah weak berbeda di deskripsi -> true. Selain itu false.
 * Kalau diubah: mengubah `>= 2` menjadi `>= 1` membuat kalimat promosi seperti "pertumbuhan berkelanjutan" meloloskan lowongan tak terkait.
 */
/** Apakah judul atau deskripsi lowongan itu sendiri memuat bukti kegiatan lingkungan. */
// Menjawab: apakah ada bukti nyata lowongan ini berkaitan lingkungan.
export function hasGreenEvidence(title: unknown, description: unknown): boolean {
  // Siapkan judul.
  const t = pad(title);
  // Siapkan deskripsi.
  const d = pad(description);
  // Satu istilah kuat di judul atau deskripsi sudah cukup.
  if (STRONG_GREEN_TERMS.some((k) => has(t, k) || has(d, k))) return true;
  // Istilah lemah di judul juga cukup.
  if (WEAK_GREEN_TERMS.some((k) => has(t, k))) return true;
  // Istilah lemah di deskripsi harus minimal dua, karena kata seperti "sustainable" sering dipakai asal.
  return WEAK_GREEN_TERMS.filter((k) => has(d, k)).length >= 2;
}

// Ambang skor 70 (dari 100) yang dipakai juga oleh insight.ts. Ubah di sini untuk mengubah kedua tempat.
/** Ambang skor hijau dari model (insight.ts memakai nilai yang sama). */
// Ambang skor AI.
export const GREEN_SCORE_THRESHOLD = 70;

/**
 * Keputusan akhir `jobs.is_green`: skor harus bilangan terbatas (`Number.isFinite` menolak NaN/Infinity) dan >= ambang,
 * DAN hasGreenEvidence benar. Parameter ketiga punya nilai bawaan (`threshold = GREEN_SCORE_THRESHOLD`).
 * Kalau diubah: bila `&& hasGreenEvidence(...)` dihapus, kembali ke perilaku lama (tebakan model dari nama perusahaan).
 */
/** Nilai `jobs.is_green`: skor model cukup tinggi dan ada bukti di isi lowongan. */
// Keputusan akhir "green": gabungan skor AI dan bukti kata.
export function decideGreen(score: number, title: unknown, description: unknown, threshold: number = GREEN_SCORE_THRESHOLD): boolean {
  // Skor harus valid, mencapai ambang, DAN ada bukti teks. Kalau syarat bukti dihapus, skor karangan AI saja cukup memberi label green.
  return Number.isFinite(score) && score >= threshold && hasGreenEvidence(title, description);
}

/**
 * =====================================================================================================
 * jobLabels.ts : kamus teks Indonesia untuk kartu lowongan (JobCard)
 * =====================================================================================================
 *
 * PERAN FILE
 * Database menyimpan kode berbahasa Inggris untuk jenis pekerjaan (`jobs.type` = "full-time"), tempat kerja
 * (`jobs.workplace_type` = "on-site") dan periode gaji (`jobs.salary_period` = "monthly"). File ini menerjemahkan
 * kode itu ke teks Indonesia untuk layar, dan menyimpan teks tetap di kartu lowongan (judul tombol, label
 * bagian). Satu tempat untuk semua label supaya kalimatnya konsisten dan mudah diganti.
 *
 * POSISI DI ALUR APPLIFY
 *   Supabase tabel `jobs` (kode Inggris) -> src/components/JobCard.tsx -> file ini (jobTypeLabel, workplaceLabel,
 *   marketPositionLabel, JOB_LABELS.card.*) -> teks Indonesia di kartu halaman /jobs.
 *   Tes: tests/jobLabels.test.ts dan tests/jobDetail.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip file bahasa `resources/lang/id/*.php` dan helper `__('jobs.type.full-time')`: kamus kunci -> teks.
 * Bedanya, kode di sini mengembalikan teks asli bila kunci tidak ada, seperti `__()` yang mengembalikan
 * kuncinya saat terjemahan tidak ditemukan.
 *
 * DAFTAR ISI
 *   JOB_LABELS            : objek kamus (type, workplace, salaryPeriod, card)
 *   key(), lookup()       : normalisasi kunci dan pencarian dengan cadangan
 *   jobTypeLabel(), workplaceLabel(), salaryPeriodLabel() : pembungkus per kamus
 *   marketPositionLabel() : label posisi gaji terhadap pasar dari persentil
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Apa yang tampil bila database berisi jenis pekerjaan yang tidak ada di kamus?"
 *    Jawab: teks aslinya (sudah di-trim) ditampilkan apa adanya, tidak dibuang. Nilai kosong atau bukan teks menjadi "".
 * 2. "Kenapa 'Full_Time ', 'full time', dan 'full-time' dianggap sama?"
 *    Jawab: fungsi `key()` memangkas spasi tepi, mengecilkan huruf, dan mengganti spasi atau garis bawah menjadi strip,
 *    sehingga variasi tulisan dari sumber lowongan berbeda tetap menemukan label yang sama.
 * 3. "Apa arti `as const` dan `as Record<string, string>` di sini?"
 *    Jawab: `as const` membuat objek hanya-baca dengan tipe literal. `as Record<string, string>` pada tiga kamus
 *    memberi tahu compiler bahwa kamus itu boleh dicari dengan kunci teks apa saja (diperlukan fungsi `lookup`).
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

/**
 * Satu peta label berbahasa Indonesia untuk kartu lowongan.
 *
 * Kode di database tetap bahasa Inggris (jobs.type, jobs.workplace_type, jobs.salary_period); hanya yang
 * tampil di layar yang diterjemahkan. Nilai yang tidak dikenal ditampilkan apa adanya, tidak dibuang.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `node --test`.
 */

/**
 * JOB_LABELS: kamus label. Empat kelompok:
 *  - type          : kode `jobs.type` -> teks (full-time -> "Penuh waktu", dan seterusnya).
 *  - workplace     : kode `jobs.workplace_type` -> teks. "on-site" dan "onsite" sama-sama menjadi "Di kantor"
 *                    karena sumber lowongan menulisnya berbeda-beda.
 *  - salaryPeriod  : kode `jobs.salary_period` -> satuan setelah garis miring ("/bulan"). Banyak sinonim
 *                    (monthly, month; yearly, year, annual, annually) menuju teks yang sama.
 *  - card          : teks tetap di kartu (tombol, judul bagian, label pasar gaji).
 * `as const` di akhir objek membuat seluruh objek hanya-baca dengan tipe literal; tiga kamus pertama diberi
 * `as Record<string, string>` agar bisa dicari dengan kunci teks bebas oleh `lookup`.
 * Kalau diubah: mengganti isi teks hanya mengubah tampilan. Menghapus satu kunci membuat kode itu tampil apa
 * adanya (bahasa Inggris) di kartu, karena `lookup` kembali ke teks asli.
 */
export const JOB_LABELS = {
  /** jobs.type */
  type: {
    "full-time": "Penuh waktu",
    "part-time": "Paruh waktu",
    contract: "Kontrak",
    internship: "Magang",
    freelance: "Freelance",
    temporary: "Sementara",
  } as Record<string, string>,
  /** jobs.workplace_type */
  workplace: {
    remote: "Remote",
    hybrid: "Hybrid",
    "on-site": "Di kantor",
    onsite: "Di kantor",
  } as Record<string, string>,
  /** jobs.salary_period, dipakai setelah garis miring: "/bulan" */
  salaryPeriod: {
    hourly: "jam",
    daily: "hari",
    weekly: "minggu",
    monthly: "bulan",
    month: "bulan",
    yearly: "tahun",
    year: "tahun",
    annual: "tahun",
    annually: "tahun",
  } as Record<string, string>,
  /** Teks tetap di kartu lowongan. */
  card: {
    matchLabel: "Cocok",
    matchBadge: "Cocok denganmu",
    sourcePrefix: "Sumber:",
    seeDetail: "Lihat detail",
    collapse: "Ringkas",
    apply: "Lamar dengan AI",
    closed: "Lowongan sudah ditutup",
    salaryMissing: "Gaji tidak dicantumkan",
    strategy: "Strategi AI",
    skillAnalysis: "Analisis kecocokan skill",
    matchBasis: "Dihitung dari skill di profilmu dan skill yang disebut lowongan.",
    skillsMatched: "Skill yang cocok",
    skillsMissing: "Skill yang belum ada di profilmu",
    skillGaps: "Skill yang belum ada di profilmu:",
    salaryBenchmark: "Pembanding gaji",
    marketAverage: "Rata-rata pasar",
    percentile: "persentil",
    aboveMarket: "Di atas pasar",
    atMarket: "Setara pasar",
    belowMarket: "Di bawah pasar",
    plan: "Rencana lamaran AI",
    requirements: "Persyaratan utama",
  },
} as const;

/**
 * Menormalkan nilai menjadi kunci pencarian kamus.
 * Parameter: value, nilai apa pun. Nilai kembali: teks huruf kecil dengan spasi/garis bawah diganti strip,
 * atau "" bila bukan teks.
 * Langkah: trim, `.toLowerCase()`, lalu `.replace(/[\s_]+/g, "-")`: kelas karakter `[\s_]` = spasi (termasuk tab)
 * atau garis bawah, `+` = satu atau lebih berurutan, `g` = semua kemunculan; semuanya menjadi satu "-".
 * Contoh: "Full_Time " menjadi "full-time"; "on site" menjadi "on-site".
 * Kalau diubah: bila penggantian strip dihapus, "full time" (pakai spasi) tidak menemukan label.
 */
/** "Full_Time ", "full time" dan "full-time" menjadi kunci yang sama. */
function key(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/[\s_]+/g, "-") : "";
}

/**
 * Mencari label di kamus dengan cadangan ke teks asli.
 * Parameter: map (kamus kode -> label), value (nilai dari database).
 * Nilai kembali: label dari kamus; bila kunci tidak ada, teks asli yang di-trim; bila value kosong atau bukan teks, "".
 * `map[k] ?? ...`: pakai label bila ada (null/undefined jatuh ke cadangan).
 * Efek samping: tidak ada. Kalau diubah: bila cadangan dibuang, kode lowongan baru yang belum ada di kamus tampil kosong.
 */
function lookup(map: Record<string, string>, value: unknown): string {
  const k = key(value);
  if (!k) return "";
  return map[k] ?? (typeof value === "string" ? value.trim() : "");
}

/** Label jenis pekerjaan dari `jobs.type` (mis. "full-time" menjadi "Penuh waktu"). Dipakai di JobCard. */
export const jobTypeLabel = (value: unknown): string => lookup(JOB_LABELS.type, value);
/** Label tempat kerja dari `jobs.workplace_type` (mis. "on-site" menjadi "Di kantor"). Dipakai di JobCard. */
export const workplaceLabel = (value: unknown): string => lookup(JOB_LABELS.workplace, value);
/** Label satuan periode gaji dari `jobs.salary_period` (mis. "monthly" menjadi "bulan"). */
export const salaryPeriodLabel = (value: unknown): string => lookup(JOB_LABELS.salaryPeriod, value);

/**
 * Label posisi gaji lowongan terhadap pasar, dari persentil (0 sampai 100) pembanding gaji.
 * Parameter: percentile. Nilai kembali: "Di atas pasar" bila >= 75, "Setara pasar" bila >= 50, selain itu "Di bawah pasar".
 * Urutan `if` penting: pemeriksaan >= 75 harus lebih dulu agar 80 tidak jatuh ke "setara".
 * Kalau diubah: menggeser angka 75 atau 50 mengubah di titik mana label berganti di bawah batang gaji.
 */
/** Ranking pasar dari persentil gaji: label untuk teks di bawah batang gaji. */
export function marketPositionLabel(percentile: number): string {
  if (percentile >= 75) return JOB_LABELS.card.aboveMarket;
  if (percentile >= 50) return JOB_LABELS.card.atMarket;
  return JOB_LABELS.card.belowMarket;
}

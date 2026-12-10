/**
 * supabase/functions/_shared/experience-facts.ts : MENGHITUNG lama pengalaman kerja kandidat DI KODE (bukan oleh
 * model AI), lalu menyiapkan blok fakta dan aturan untuk prompt surat lamaran.
 *
 * PERAN FILE
 * Model AI mudah membesar-besarkan pengalaman ("3 tahun sebagai Web Developer" padahal peran teknisnya baru 1 tahun
 * lebih). Karena itu angka pengalaman dihitung di sini dari tanggal peran di tabel `work_experiences`, dipisah
 * menjadi peran teknis dan non-teknis (peran yang bertumpuk dihitung sekali), lalu diberikan ke prompt sebagai
 * FAKTA yang tidak boleh diubah. Sejak 3 Desember 2026, bila pengguna mengisi sendiri angka tahun pengalaman
 * (Pengaturan Otomasi atau `profiles.experience_years`), angka isian itulah satu-satunya angka klaim; hitungan
 * dari tanggal peran hanya dipakai bila pengguna tidak mengisi apa pun.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini fungsi murni (tanpa API Deno, Node, atau browser) sehingga bisa dites dengan
 * `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/generate-application/index.ts (`computeExperienceFacts` memproses baris
 * pengalaman, `experiencePromptBlock` dan `EXPERIENCE_CLAIM_RULES` masuk ke prompt, `monthsLabelId` untuk
 * pesan peringatan ke pengguna). Angka yang sama dipakai penguji surat supabase/functions/_shared/letter-claims.ts
 * sebagai batas klaim. Memanggil: supabase/functions/_shared/experience-figure.ts (`resolveDeclaredYears`,
 * `yearsLabelEn`). Dites oleh tests/edgeClaimGuard.test.ts dan tests/experienceFigure.test.ts.
 * File ini BEKU (lolos E2E 4 Des 2026): hanya komentar yang boleh ditambah.
 * Analogi Laravel: seperti service class `ExperienceCalculator` yang menghitung angka dari kolom tanggal di Eloquent,
 * supaya tampilan (di sini: prompt) memakai angka yang pasti, bukan tebakan.
 *
 * DAFTAR ISI
 *   - WorkRowLike, ExperienceFacts : tipe masukan baris pengalaman dan hasil fakta.
 *   - parseDay                : membaca tanggal menjadi "hari sejak epoch" (UTC).
 *   - TECH_TITLE, FLEXIBLE_TITLE, TECH_DESCRIPTION, JOB_TECH_TITLE : regex klasifikasi teknis.
 *   - isTechnicalRole, isTechnicalJob : klasifikasi peran dan lowongan.
 *   - toIntervals, unionDays, monthsOf : membuat interval tanggal, menggabungkan yang bertumpuk, mengubah hari ke bulan.
 *   - computeExperienceFacts  : fungsi utama (diekspor).
 *   - monthsLabelEn, monthsLabelId : label teks bulan/tahun.
 *   - EXPERIENCE_CLAIM_RULES, experiencePromptBlock : teks aturan dan blok fakta untuk prompt.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak membiarkan model menghitung pengalaman sendiri?
 *   J: Dalam uji produksi 27 November 2026 model menulis "3 tahun" padahal data teknisnya sekitar 1 tahun. Angka
 *      dihitung di kode agar deterministik dan bisa dites, lalu model hanya diizinkan mengutipnya.
 *   T: Apa yang terjadi bila dua peran kerja tanggalnya bertumpuk?
 *   J: `unionDays` menggabungkan interval yang bertumpuk sehingga hari yang sama tidak dihitung dua kali.
 *   T: Kenapa klasifikasi condong ke "bukan teknis"?
 *   J: Salah mengira peran non-teknis sebagai teknis membuat surat membesar-besarkan pengalaman. Salah ke arah
 *      sebaliknya hanya membuat surat lebih hemat. Kegagalan yang pertama lebih berbahaya.
 *   T: Apa yang terjadi bila pengguna mengisi angka tahun pengalaman sendiri?
 *   J: `basis` menjadi 'declared' dan `claimMonths` = angka itu x 12. Prompt hanya menyebut angka itu dan
 *      tidak memuat durasi per peran, supaya model tidak punya angka lain untuk dikutip.
 */
// Lama pengalaman kerja yang dihitung di kode, bukan oleh model, untuk prompt surat lamaran.
//
// Temuan E2E production 27 November 2026 (draf Coinbase Software Engineer Intern): surat menyebut kandidat "Web
// Developer" dengan "3 tahun" pengalaman. Data work_experiences-nya: tiga peran teknis yang baru berjalan 1 tahun
// lebih (sejak 2025-10, 2026-02, 2026-07), ditambah peran non-teknis (pelatih kebugaran 2023-12 sampai 2025-12).
// Angka 3 berasal dari kolom profiles.experience_years yang diisi sendiri dan dari penjumlahan semua peran, termasuk
// yang non-IT. Berkas ini menghitung lama pengalaman dari tanggal peran, memisahkan peran teknis dari non-teknis,
// menggabungkan peran yang bertumpuk supaya tidak dihitung dua kali, lalu menyerahkan angkanya ke prompt sebagai fakta.
// Angka yang sama dipakai penguji surat (letter-claims.ts) sebagai batas klaim.
//
// 3 Desember 2026 (BL-017, persetujuan Dealls PT Artra Intra Teknologi): hitungan teknis itu membuat surat menulis "16 months
// (1 year 4 months)" sementara jawaban formulir dan kolom aturan menulis 3 tahun dari profil, dan Hans memastikan angka yang
// benar adalah 3 tahun. Sekarang angka yang diisi pengguna (Pengaturan Otomasi, lalu profiles.experience_years) adalah satu-satunya
// angka untuk surat dan jawaban (experience-figure.ts, dipakai juga backend). Hitungan dari tanggal peran hanya dipakai bila
// pengguna tidak mengisi angka apa pun.
//
// Fungsi murni, tanpa API Deno, Node, atau browser, supaya jalan di Edge Function dan di `node --test`.
// Heuristik klasifikasi sengaja condong ke "bukan teknis": salah menghitung peran non-teknis sebagai teknis membuat
// surat membesar-besarkan, sedangkan salah dalam arah sebaliknya hanya membuat surat lebih hemat.

// Dari experience-figure.ts: `resolveDeclaredYears` (angka tahun yang diisi pengguna; Pengaturan Otomasi yang positif
// menang atas profiles.experience_years) dan `yearsLabelEn` (teks "3 years" untuk prompt).
import { resolveDeclaredYears, yearsLabelEn } from './experience-figure.ts'

// WorkRowLike : bentuk longgar satu baris work_experiences. Semua field bertipe `unknown` karena data dari database
// belum tentu bersih; setiap field divalidasi sebelum dipakai.
export interface WorkRowLike {
  // Jabatan (`unknown` karena baris datang dari database).
  role_title?: unknown
  // Nama perusahaan.
  company_name?: unknown
  // Deskripsi pekerjaan.
  description?: unknown
  // Tanggal mulai (teks `YYYY-MM-DD`, `YYYY-MM`, atau `YYYY`).
  start_date?: unknown
  // Tanggal selesai; kosong berarti masih berjalan.
  end_date?: unknown
  // Penanda masih bekerja (hanya `true` yang dihitung).
  is_current?: unknown
}

// ExperienceFacts : hasil hitungan. `claimMonths` = batas paling banyak bulan pengalaman yang boleh diklaim surat;
// `basis` menyatakan dari mana angkanya: 'declared' (isian pengguna), 'technical' (peran teknis untuk lowongan teknis),
// 'total' (semua peran bertanggal), atau 'none' (tidak ada data).
export interface ExperienceFacts {
  // Durasi terverifikasi dari data lain (opsional, tanda `?`): total tahun dan tahun relevan; bila ada, prompt memakainya lebih dulu.
  verifiedDurations?: { totalYears: number; relevantYears: number }
  /** Gabungan semua peran bertanggal, dalam bulan penuh (peran yang bertumpuk dihitung sekali). */
  totalMonths: number
  // Gabungan peran teknis, dalam bulan penuh.
  technicalMonths: number
  // Gabungan peran non-teknis, dalam bulan penuh.
  nonTechnicalMonths: number
  /** "Jabatan @ Perusahaan", urutan seperti masukan. */
  technicalRoles: string[]
  // Daftar "Jabatan @ Perusahaan" peran non-teknis.
  nonTechnicalRoles: string[]
  /** Peran tanpa tanggal mulai yang terbaca: tidak ikut dihitung. */
  skippedRoles: number
  /** Lowongan ini lowongan teknis (dari judul dan awal deskripsi). */
  jobIsTechnical: boolean
  /** Angka yang diisi pengguna (Pengaturan Otomasi positif, lalu profiles.experience_years). Bila ada, ia menjadi satu-satunya angka. */
  declaredYears: number | null
  /** Paling banyak berapa bulan pengalaman yang boleh diklaim surat ini. */
  claimMonths: number
  // Dasar angka `claimMonths`: `technical` (peran teknis), `total` (semua peran), `declared` (angka isian pengguna), atau `none` (tidak ada data). Union literal.
  basis: 'technical' | 'total' | 'declared' | 'none'
}

// DAY_MS : jumlah milidetik dalam sehari. Tanggal dihitung sebagai "hari sejak epoch" supaya selisihnya bilangan bulat.
const DAY_MS = 86_400_000
/** Rata-rata hari dalam sebulan; bulan penuh = lantai dari hari / nilai ini. */
const DAYS_PER_MONTH = 30.4375

/**
 * parseDay : membaca tanggal 'YYYY-MM-DD', 'YYYY-MM', atau 'YYYY' menjadi jumlah hari sejak 1 Jan 1970 (UTC).
 * Parameter : `value` (unknown). Nilai kembali : bilangan bulat, atau null bila tidak terbaca.
 * Regex /^\s*(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?/ : spasi awal opsional; tepat 4 digit tahun (grup 1);
 * lalu opsional "-" dan 1 sampai 2 digit bulan (grup 2); lalu opsional "-" dan 1 sampai 2 digit hari (grup 3).
 * `(?:...)` = grup yang tidak ditangkap. Bulan atau hari yang tidak ada dianggap 1.
 * Validasi: tahun 1950 sampai 2100, bulan 1 sampai 12, hari 1 sampai 31. `Date.UTC(...)` dipakai (bukan zona waktu
 * lokal) agar hasil sama di server mana pun; `mo - 1` karena bulan JavaScript mulai dari 0.
 */
/** Tanggal 'YYYY-MM-DD', 'YYYY-MM', atau 'YYYY' ke hari sejak epoch (UTC). null bila tidak terbaca. */
export function parseDay(value: unknown): number | null {
  // Bukan string: tidak bisa dibaca, null.
  if (typeof value !== 'string') return null
  // Ambil tahun (4 digit), bulan (1 atau 2 digit, opsional), dan hari (1 atau 2 digit, opsional) dari awal string.
  const m = /^\s*(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?/.exec(value)
  // Tidak cocok: null.
  if (!m) return null
  // Tahun sebagai angka.
  const y = Number(m[1])
  // Bulan sebagai angka; bila tidak ada, bulan 1.
  const mo = m[2] ? Number(m[2]) : 1
  // Hari sebagai angka; bila tidak ada, hari 1.
  const d = m[3] ? Number(m[3]) : 1
  // Tolak tahun di luar 1950 sampai 2100, bulan di luar 1..12, dan hari di luar 1..31.
  if (y < 1950 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null
  // Jumlah hari sejak epoch (1 Januari 1970, UTC) = milidetik dari `Date.UTC` dibagi `DAY_MS`, dibulatkan ke bawah. Angka hari tunggal memudahkan penghitungan selisih.
  return Math.floor(Date.UTC(y, mo - 1, d) / DAY_MS)
}

// Interval : satu peran sebagai rentang hari (start sampai end), penanda teknis, dan label "Jabatan @ Perusahaan".
interface Interval {
  // Hari mulai (sejak epoch).
  start: number
  // Hari selesai (sejak epoch).
  end: number
  // Benar bila peran ini teknis.
  technical: boolean
  // Label "Jabatan @ Perusahaan" untuk prompt.
  label: string
}

// text : merapikan teks: bukan string jadi "", spasi/baris baru berderet jadi satu spasi (`/\s+/g`), lalu `trim`.
const text = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')

// TECH_TITLE (di bawah): daftar kata jabatan teknis. `\b` = batas kata, `(?:a|b|c)` = salah satu dari beberapa kata,
// `[\s-]?` = spasi atau tanda hubung opsional (cocok "full-stack", "full stack", "fullstack"), `\w*` = sisa huruf pada
// kata ("pemrogram" cocok "pemrogram", "pemrograman"), flag `i` = abaikan huruf besar/kecil.
// Jabatan yang jelas teknis. `\bweb\s?3\b` dan "technical" menutup "Web 3 Developer" dan "Technical Team".
const TECH_TITLE =
  // Pola jabatan teknis: developer, programmer, engineer, software, devops, SRE, full-stack, front-end, back-end, web3, blockchain, smart contract, data analyst/scientist/engineer, machine learning, QA, tester, sysadmin, dan sejenisnya (huruf besar kecil tidak dibedakan).
  /\b(?:developer|programmer|engineer|software|devops|sre|full[\s-]?stack|front[\s-]?end|back[\s-]?end|web\s?3|web3|blockchain|smart contract|data (?:analyst|scientist|engineer)|machine learning|ml engineer|qa|quality assurance|tester|sysadmin|system administrator|cyber ?security|security (?:analyst|engineer)|network engineer|technical|teknis|technology|teknologi|\bit\b|informatika|pemrogram\w*|pengembang(?:\s+(?:web|perangkat lunak|aplikasi|software))?)\b/i

// FLEXIBLE_TITLE : jabatan yang sifatnya tergantung isi pekerjaan (asisten, magang, staf, relawan, freelance).
// TECH_DESCRIPTION (di bawah): kata kunci teknis di deskripsi pekerjaan. `node\.?js` = "nodejs" atau "node.js".
// Jabatan yang sifatnya ditentukan isi pekerjaannya (asisten, magang, staf, relawan): deskripsi boleh menaikkannya
// menjadi teknis. Jabatan lain tidak pernah dinaikkan dari deskripsi, supaya "Fitness Coach" tidak menjadi teknis.
const FLEXIBLE_TITLE = /\b(?:assistant|asisten|intern|magang|staff|staf|volunteer|relawan|member|anggota|freelance|freelancer)\b/i
// Pola kata deskripsi teknis (menyusul di baris berikutnya).
const TECH_DESCRIPTION =
  // Isi: programming, coding, software, web development, blockchain, smart contract, bahasa dan kerangka umum (javascript, typescript, python, react, node.js, laravel, sql, java, golang, rust, solidity) beserta padanan Indonesia.
  /\b(?:programming|pemrograman|coding|software|perangkat lunak|web development|pengembangan web|blockchain|smart contract|javascript|typescript|python|react|node\.?js|laravel|sql|java|golang|rust|solidity)\b/i

/**
 * isTechnicalRole : menentukan apakah satu peran termasuk peran teknis.
 * Parameter : `row` (WorkRowLike). Nilai kembali : boolean.
 * Aturan berurutan (yang pertama cocok menang):
 *   1. Jabatan memuat kata teknis (TECH_TITLE) -> teknis.
 *   2. Nama perusahaan bernuansa teknologi DAN jabatannya fleksibel (mis. magang di perusahaan "blockchain") -> teknis.
 *   3. Jabatan fleksibel DAN deskripsinya memuat kata teknis -> teknis.
 *   4. Selain itu bukan teknis. Jabatan non-fleksibel (mis. "Fitness Coach") tidak pernah dinaikkan oleh deskripsi.
 * Kalau diubah: melonggarkan aturan 3 ke semua jabatan membuat peran non-teknis ikut terhitung sebagai teknis.
 */
/** Peran teknis menurut jabatan dan nama organisasinya; deskripsi hanya untuk jabatan yang fleksibel. */
export function isTechnicalRole(row: WorkRowLike): boolean {
  // Jabatan peran, dirapikan.
  const title = text(row.role_title)
  // Nama perusahaan, dirapikan.
  const company = text(row.company_name)
  // Jabatan jelas teknis: pasti teknis.
  if (TECH_TITLE.test(title)) return true
  // Perusahaan bernuansa teknologi (blockchain, software, developer, coding, tech) DAN jabatan fleksibel (intern, assistant, staff, dan sejenisnya): teknis.
  if (/\b(?:blockchain|software|developer|coding|programming|tech)\b/i.test(company) && FLEXIBLE_TITLE.test(title)) return true
  // Jabatan fleksibel DAN deskripsi pekerjaan memuat kata teknis: teknis.
  if (FLEXIBLE_TITLE.test(title) && TECH_DESCRIPTION.test(text(row.description))) return true
  // Selain itu bukan peran teknis.
  return false
}

// JOB_TECH_TITLE (di bawah): kata jabatan teknis untuk menilai LOWONGAN (bukan peran kandidat). Daftarnya lebih pendek
// daripada TECH_TITLE.
const JOB_TECH_TITLE =
  // Pola jabatan lowongan teknis: developer, programmer, engineer, software, devops, SRE, full-stack, QA, tester, sysadmin, cyber security, technical, technology, IT, pemrograman, dan sejenisnya.
  /\b(?:developer|programmer|engineer|software|devops|sre|full[\s-]?stack|front[\s-]?end|back[\s-]?end|web\s?3|web3|blockchain|data (?:analyst|scientist|engineer)|machine learning|qa|quality assurance|tester|sysadmin|cyber ?security|technical|technology|\bit\b|pemrogram\w*|pengembang)\b/i

/**
 * isTechnicalJob : apakah lowongan teknis. Benar bila judul memuat kata teknis, atau 600 karakter pertama deskripsi
 * memuat sedikitnya DUA istilah teknis yang berbeda.
 * `new RegExp(TECH_DESCRIPTION.source, 'gi')` membuat salinan regex dengan flag `g` (cari semua) karena aslinya
 * tanpa `g`; `head.match(...)` mengembalikan semua kemunculan atau null (`?? []`). `new Set(...)` membuang duplikat,
 * jadi "python python" dihitung satu istilah.
 */
/** Lowongan teknis: judulnya jelas teknis, atau awal deskripsinya memuat sedikitnya dua istilah teknis berbeda. */
export function isTechnicalJob(title: unknown, description: unknown): boolean {
  // Judul lowongan jelas teknis: pasti teknis.
  if (JOB_TECH_TITLE.test(text(title))) return true
  // Ambil 600 karakter pertama deskripsi (huruf kecil) untuk diuji.
  const head = text(description).slice(0, 600).toLowerCase()
  // Kumpulkan kata teknis berbeda di cuplikan (`match` dengan pola `TECH_DESCRIPTION` bertanda `g`; `Set` membuang duplikat).
  const hits = new Set(head.match(new RegExp(TECH_DESCRIPTION.source, 'gi')) ?? [])
  // Lowongan teknis bila ada minimal dua kata teknis berbeda di deskripsi.
  return hits.size >= 2
}

/**
 * toIntervals : mengubah baris pengalaman menjadi daftar interval hari yang valid.
 * Parameter : `rows` (unknown), `today` (hari ini dalam hari sejak epoch). Nilai kembali : `{ items, skipped }`
 * (`skipped` = jumlah baris yang tidak bisa dipakai).
 * Aturan: baris bukan objek diabaikan diam-diam; tanggal mulai tidak terbaca atau di masa depan -> dilewati
 * (dihitung di `skipped`); tanpa tanggal selesai atau `is_current` -> masih berjalan, berakhir hari ini; tanggal
 * selesai di masa depan dipotong ke hari ini; selesai sebelum mulai -> data rusak, dilewati.
 */
function toIntervals(rows: unknown, today: number): { items: Interval[]; skipped: number } {
  // Daftar interval peran yang valid.
  const items: Interval[] = []
  // Hitungan peran yang dilewati.
  let skipped = 0
  // Bukan larik: kembalikan hasil kosong.
  if (!Array.isArray(rows)) return { items, skipped }
  // Telusuri tiap baris peran.
  for (const raw of rows) {
    // Elemen yang bukan objek dilewati.
    if (!raw || typeof raw !== 'object') continue
    // Perlakukan elemen sebagai baris peran (`as` meyakinkan TypeScript).
    const r = raw as WorkRowLike
    // Hari mulai (null bila tanggal tak terbaca).
    const start = parseDay(r.start_date)
    // Tanggal mulai tak terbaca atau di masa depan:
    if (start === null || start > today) {
      // hitung sebagai dilewati,
      skipped += 1
      // dan lanjut ke baris berikutnya.
      continue
    }
    // Tanpa tanggal selesai berarti masih berjalan (is_current, atau kolom selesai dibiarkan kosong). Selesai di masa
    // depan dipotong ke hari ini. Selesai sebelum mulai berarti data rusak: dilewati.
    const open = r.is_current === true || !text(r.end_date)
    // Hari selesai: hari ini bila masih berjalan; selain itu tanggal selesai (atau hari ini bila tak terbaca), tidak melebihi hari ini.
    const end = open ? today : Math.min(parseDay(r.end_date) ?? today, today)
    // Selesai lebih awal dari mulai (data tidak masuk akal):
    if (end < start) {
      // hitung sebagai dilewati,
      skipped += 1
      // dan lanjut.
      continue
    }
    // Jabatan peran.
    const title = text(r.role_title)
    // Nama perusahaan.
    const company = text(r.company_name)
    // Simpan interval: mulai, selesai, teknis atau tidak (`isTechnicalRole`), dan label "Jabatan @ Perusahaan" (bagian kosong dibuang).
    items.push({ start, end, technical: isTechnicalRole(r), label: [title, company].filter(Boolean).join(' @ ') })
  }
  // Kembalikan interval dan jumlah yang dilewati.
  return { items, skipped }
}

// unionDays : panjang GABUNGAN interval dalam hari. Algoritma klasik: urutkan menurut awal, lalu telusuri; bila interval
// berikutnya mulai setelah gabungan sekarang berakhir, tutup gabungan lama (jumlahkan panjangnya) dan mulai yang baru;
// bila bertumpuk, perpanjang akhir gabungan bila perlu. `[...intervals]` menyalin supaya array asli tidak diurutkan.
// Kalau diubah: mengganti perbandingan `>` menjadi `>=` mengubah apakah dua peran yang bersambung dianggap satu.
/** Panjang gabungan interval dalam hari; interval yang bertumpuk dihitung sekali. */
function unionDays(intervals: { start: number; end: number }[]): number {
  // Salin lalu urutkan menurut hari mulai (naik); salinan agar masukan tidak berubah.
  const sorted = [...intervals].sort((a, b) => a.start - b.start)
  // Total hari gabungan.
  let total = 0
  // Awal rentang gabungan yang sedang dibangun (-1 = belum ada).
  let curStart = -1
  // Akhir rentang gabungan yang sedang dibangun.
  let curEnd = -1
  // Telusuri interval berurutan.
  for (const it of sorted) {
    // Rentang baru: belum ada rentang, atau interval ini mulai setelah rentang yang sedang dibangun berakhir.
    if (curEnd < 0 || it.start > curEnd) {
      // Bila ada rentang sebelumnya, tutup dan tambahkan panjangnya (akhir - awal).
      if (curEnd >= 0) total += curEnd - curStart
      // Mulai rentang baru dari interval ini.
      curStart = it.start
      // Akhir rentang baru = akhir interval ini.
      curEnd = it.end
    } else if (it.end > curEnd) { // Interval tumpang tindih tetapi berakhir lebih lambat: akhir rentang diperpanjang (lihat baris berikut)
      // perpanjang akhir rentang (peran yang berjalan serentak tidak dihitung dua kali).
      curEnd = it.end
    }
  }
  // Tutup rentang terakhir.
  if (curEnd >= 0) total += curEnd - curStart
  // Kembalikan total hari gabungan.
  return total
}

// monthsOf : mengubah hari ke bulan penuh (lantai dari hari / 30,4375, rata-rata hari per bulan); tidak pernah negatif.
const monthsOf = (days: number): number => Math.max(0, Math.floor(days / DAYS_PER_MONTH))

/**
 * computeExperienceFacts : fungsi utama; mengubah baris `work_experiences` menjadi ExperienceFacts.
 * Parameter : `rows` (baris pengalaman), `opts` { now (untuk tes), jobTitle, jobDescription, declaredYears (profil),
 * settingsYears (Pengaturan Otomasi) }. Nilai kembali : ExperienceFacts.
 *
 * Langkah kerja:
 *   1. Hitung "hari ini" (UTC) dari `now`.
 *   2. Ubah baris menjadi interval, pisahkan teknis dan non-teknis.
 *   3. Nilai apakah lowongan teknis, dan cari angka isian pengguna lewat `resolveDeclaredYears`.
 *   4. Hitung bulan gabungan total, teknis, dan non-teknis (peran bertumpuk dihitung sekali).
 *   5. Tentukan `claimMonths` dan `basis`: angka isian menang (tahun x 12); kalau tidak ada, lowongan teknis memakai
 *      bulan teknis, lowongan lain memakai bulan total; tanpa data sama sekali 0 dan 'none'.
 * Efek samping : tidak ada (murni). Kalau diubah: urutan percabangan di langkah 5 menentukan angka mana yang
 * dikutip surat; membalik syarat `jobIsTechnical` membuat lowongan non-teknis hanya dihitung dari peran teknis.
 */
/**
 * Lama pengalaman dari baris work_experiences. `jobText` adalah judul dan awal deskripsi lowongan; `settingsYears` adalah
 * user_automation_settings.years_of_experience dan `declaredYears` adalah profiles.experience_years. Bila pengguna mengisi salah
 * satunya (pengaturan positif menang), angka itu adalah satu-satunya angka klaim (`basis: 'declared'`), sama dengan jawaban
 * formulir. Tanpa angka isian, batas klaim (`claimMonths`) dihitung dari tanggal peran: untuk lowongan teknis hanya pengalaman
 * teknis, untuk lowongan lain semua peran bertanggal.
 */
export function computeExperienceFacts(
  // Baris peran mentah.
  rows: unknown,
  // Opsi: tanggal acuan, judul dan deskripsi lowongan, tahun yang diisi pengguna di profil dan di pengaturan; bawaan objek kosong.
  opts: { now?: Date; jobTitle?: unknown; jobDescription?: unknown; declaredYears?: unknown; settingsYears?: unknown } = {},
// Hasil: `ExperienceFacts`.
): ExperienceFacts {
  // Tanggal acuan: dari opsi atau waktu sekarang.
  const now = opts.now ?? new Date()
    // Hari ini sebagai jumlah hari sejak epoch (UTC), supaya sama dengan format parseDay.
  const today = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / DAY_MS)
  // Ubah baris menjadi interval valid dan hitung yang dilewati.
  const { items, skipped } = toIntervals(rows, today)
  // Interval peran teknis.
  const technical = items.filter((i) => i.technical)
  // Interval peran non-teknis.
  const other = items.filter((i) => !i.technical)
  // Apakah lowongan ini teknis (judul dan deskripsi).
  const jobIsTechnical = isTechnicalJob(opts.jobTitle, opts.jobDescription)
  // Angka tahun resmi yang diisi pengguna (pengaturan lebih dulu, lalu profil).
  const declaredFigure = resolveDeclaredYears(opts.settingsYears, opts.declaredYears)
    // `?.` : aman bila resolveDeclaredYears mengembalikan null; `?? null` mengubah undefined menjadi null.
  const declaredYears = declaredFigure?.years ?? null
  // Total bulan gabungan semua peran (tanpa menghitung dua kali peran yang bertumpuk).
  const totalMonths = monthsOf(unionDays(items))
  // Bulan gabungan peran teknis.
  const technicalMonths = monthsOf(unionDays(technical))
  // Bulan gabungan peran non-teknis.
  const nonTechnicalMonths = monthsOf(unionDays(other))

    // Variabel penampung hasil keputusan, diisi di percabangan di bawah.
  let claimMonths = 0
  // Dasar angka, awalnya `none`.
  let basis: ExperienceFacts['basis'] = 'none'
  // STATUS BL-017: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/edgeClaimGuard.test.ts, tests/experienceFigure.test.ts) | E2E BELUM
  if (declaredYears !== null) {
    // Bila pengguna mengisi angka tahun: batas klaim = tahun x 12 (dibulatkan).
    claimMonths = Math.round(declaredYears * 12)
    // Dasar angka: `declared`.
    basis = 'declared'
  } else if (items.length > 0) { // Kalau tidak ada angka dari pengguna tetapi ada peran bertanggal
    // Lowongan teknis memakai bulan teknis; lainnya total semua peran.
    claimMonths = jobIsTechnical ? technicalMonths : totalMonths
    // Dasar angka: `technical` atau `total` sesuai lowongan.
    basis = jobIsTechnical ? 'technical' : 'total'
  }
  // Kembalikan semua fakta pengalaman:
  return {
    // total bulan,
    totalMonths,
    // bulan teknis,
    technicalMonths,
    // bulan non-teknis,
    nonTechnicalMonths,
    // daftar peran teknis,
    technicalRoles: technical.map((i) => i.label).filter(Boolean),
    // daftar peran non-teknis,
    nonTechnicalRoles: other.map((i) => i.label).filter(Boolean),
    // jumlah peran yang dilewati,
    skippedRoles: skipped,
    // apakah lowongan teknis,
    jobIsTechnical,
    // angka tahun dari pengguna,
    declaredYears,
    // batas bulan yang boleh diklaim,
    claimMonths,
    // dan dasar angkanya.
    basis,
  }
}

/**
 * monthsLabelEn : label bulan berbahasa Inggris untuk prompt. Contoh: 13 -> "13 months (1 year 1 month)", 5 -> "5 months",
 * 0 -> "0 months". Angka negatif atau pecahan dibersihkan (`Math.max(0, Math.floor(...))`). `y === 1 ? '' : 's'`
 * memilih bentuk jamak.
 */
/** "13 months (1 year 1 month)" untuk prompt berbahasa Inggris. */
export function monthsLabelEn(months: number): string {
  // Bulatkan ke bawah dan jangan negatif.
  const m = Math.max(0, Math.floor(months))
  // Nol: "0 months".
  if (m === 0) return '0 months'
  // Jumlah tahun penuh.
  const y = Math.floor(m / 12)
  // Sisa bulan.
  const r = m % 12
  // Bagian label: "N year(s)" dan "N month(s)" dengan akhiran "s" bila jamak; bagian kosong dibuang.
  const parts = [y > 0 ? `${y} year${y === 1 ? '' : 's'}` : '', r > 0 ? `${r} month${r === 1 ? '' : 's'}` : ''].filter(Boolean)
  // Bila minimal 12 bulan: "N months (N year(s) N month(s))"; kalau kurang: hanya "N month(s)".
  return m >= 12 ? `${m} months (${parts.join(' ')})` : `${m} month${m === 1 ? '' : 's'}`
}

// monthsLabelId : label Indonesia untuk catatan ke pengguna. Contoh: 13 -> "1 tahun 1 bulan", 0 -> "0 bulan".
/** "1 tahun 1 bulan" untuk catatan ke pengguna. */
export function monthsLabelId(months: number): string {
  // Bulatkan ke bawah dan jangan negatif.
  const m = Math.max(0, Math.floor(months))
  // Nol: "0 bulan".
  if (m === 0) return '0 bulan'
  // Jumlah tahun penuh.
  const y = Math.floor(m / 12)
  // Sisa bulan.
  const r = m % 12
  // Gabungkan "N tahun" dan "N bulan" (bagian kosong dibuang) dengan spasi.
  return [y > 0 ? `${y} tahun` : '', r > 0 ? `${r} bulan` : ''].filter(Boolean).join(' ')
}

// EXPERIENCE_CLAIM_RULES (di bawah): empat aturan berbahasa Inggris (karena prompt ke model berbahasa Inggris) yang
// dipasang di samping GROUNDING_RULES: jangan menulis angka durasi selain yang terverifikasi, jangan mengubah jabatan atau
// perusahaan, jangan mengarang sertifikat atau angka prestasi, dan jangan menyatakan fakta pribadi yang tidak ada di data.
/**
 * Aturan tambahan untuk prompt surat: lama pengalaman, jabatan, perusahaan, dan fakta pribadi. Bahasa Inggris karena
 * prompt model berbahasa Inggris. Dipasang di samping GROUNDING_RULES.
 */
// STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/edgeClaimGuard.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
export const EXPERIENCE_CLAIM_RULES = [
  // Aturan 1: jangan menulis lama pengalaman selain angka terverifikasi di blok VERIFIED EXPERIENCE; total hanya untuk pengalaman total, angka teknis untuk pekerjaan teknis; bila angka relevan nol atau kecil, uraikan peran dan keterampilan tanpa angka.
  'Never write a number of years or months of experience except the verified figures under VERIFIED EXPERIENCE. Use the total only for total work, and the technical figure for technical work. If the relevant figure is 0 or small, describe roles, projects and skills without a duration.',
  // Aturan 2: jabatan atau nama perusahaan hanya boleh ditulis bila ada di "Current title", "Recent experience", atau VERIFIED EXPERIENCE, persis seperti tertulis; jangan dipersingkat, diterjemahkan, dinaikkan, atau diganti nama.
  'Write a job title or a company name only if it appears under "Current title" or "Recent experience" or "VERIFIED EXPERIENCE", exactly as written there. Never shorten, translate, upgrade or rename a title (for example "Web 3 Developer" is not "Web Developer" or "Senior Web Developer"), and never move a title to another company.',
  // Aturan 3: jangan mengarang sertifikat, lisensi, pangkat, atau angka capaian (persentase, jumlah, pengguna, pendapatan); pakai hanya yang ada di data kandidat.
  'Never invent a certificate, a licence, a rank, or an achievement figure (percentages, counts, users, revenue). Use only what the candidate data lists.',
  // Aturan 4: jangan menyatakan fakta pribadi yang tidak ada di data kandidat (kewarganegaraan, visa, hubungan dengan pejabat, riwayat kerja di perusahaan tujuan, sumber lowongan, masa pemberitahuan, ekspektasi gaji, ketersediaan magang, dan sejenisnya). Keempat aturan ini ditambahkan ke prompt surat lamaran.
  'Never state personal facts that are not in the candidate data: citizenship, visa or work authorisation, relatives of officials, previous employment at the target company, how you found the job, notice period, salary expectation, or availability for an internship duration. The candidate answers those himself or herself.',
]

// experiencePromptBlock (di bawah): menyusun blok teks "VERIFIED EXPERIENCE" untuk prompt. Tiga cabang: (1) `verifiedDurations`
// bila ada (diisi generate-application/index.ts dari fakta klaim: total vs teknis), (2) `basis === 'declared'` (hanya angka isian pengguna, tanpa durasi per peran), (3) sisanya
// menampilkan bulan teknis dan non-teknis beserta batas klaim. Blok ini selalu ada, bahkan saat angkanya 0.
/** Blok fakta pengalaman untuk prompt. Selalu ada, termasuk saat angkanya 0, supaya model tidak mengisi sendiri. */
// STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/uat064-claim-guards.test.ts, tests/integration/uat064-claims.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
export function experiencePromptBlock(f: ExperienceFacts): string {
    // `roles` : menggabungkan daftar jabatan dengan "; " atau "none" bila kosong.
  // Pembantu `roles`: gabungkan daftar jabatan dengan "; ", atau "none" bila daftar kosong.
  const roles = (list: string[]) => (list.length ? list.join('; ') : 'none')
  // Bila ada durasi terverifikasi dari data lain, blok pendek memakai angkanya (total dari isian pengguna bila ada) dan langsung dikembalikan.
  if (f.verifiedDurations) return `VERIFIED EXPERIENCE: total work experience ${(f.declaredYears ?? f.verifiedDurations.totalYears).toFixed(1)} years; technical experience ${f.verifiedDurations.relevantYears.toFixed(1)} years. Attribute technical experience only to technical roles.`
  // STATUS BL-017: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/edgeClaimGuard.test.ts, tests/experienceFigure.test.ts) | E2E BELUM
  // Angka isian pengguna ada: hanya angka itu yang boleh muncul. Lama per jabatan sengaja tidak dicantumkan, supaya model tidak
  // punya angka lain untuk dikutip (surat Artra menulis "16 months (1 year 4 months)" dari hitungan peran teknis).
  if (f.basis === 'declared') {
    // Gabungan semua peran (teknis lalu non-teknis) untuk ditampilkan sebagai daftar jabatan.
    const all = [...f.technicalRoles, ...f.nonTechnicalRoles]
    // Bentuk blok untuk kasus `declared`: array baris yang digabung dengan baris baru.
    return [
      // Baris 1: pernyataan bahwa total berasal dari profil kandidat dan satu-satunya durasi yang boleh disebut.
      "VERIFIED EXPERIENCE (the candidate's own profile states the total; this figure is the only duration you may state):",
      // Baris 2: total pengalaman dalam tahun, dan perintah menulis persis angka itu (tidak dalam bulan, tidak dipecah teknis atau non-teknis).
      `- Total work experience: ${yearsLabelEn(f.declaredYears ?? f.claimMonths / 12)}. If you mention how long the candidate has worked, write exactly "${yearsLabelEn(f.declaredYears ?? f.claimMonths / 12)}": never in months, never as "technical" or "non-technical" experience only, never as any other subset.`,
      // Baris 3: daftar peran hanya untuk jabatan dan perusahaan; durasinya tidak boleh dihitung dari situ.
      `- Roles on file (for titles and employers only; do not work out or state any duration from them): ${roles(all)}`,
      // Baris 4: jangan menulis angka tahun atau bulan lain.
      '- Do not write any other number of years or months of experience.',
    // Gabungkan baris dengan `\n` dan kembalikan.
    ].join('\n')
  }
  // Kasus lain: susun baris blok satu per satu.
  const lines = [
    // Baris judul: angka dihitung sistem dari peran bertanggal; hanya itu durasi yang boleh disebut.
    'VERIFIED EXPERIENCE (computed by the system from the dated roles in the candidate data; these figures are the only durations you may state):',
    // Baris peran teknis: lama dalam label bahasa Inggris dan daftar perannya.
    `- Technical roles: ${monthsLabelEn(f.technicalMonths)} - ${roles(f.technicalRoles)}`,
    // Baris peran non-teknis: lama dan daftar perannya.
    `- Non-technical roles: ${monthsLabelEn(f.nonTechnicalMonths)} - ${roles(f.nonTechnicalRoles)}`,
  ]
  // Batas klaim nol (tidak ada data):
  if (f.claimMonths <= 0) {
    // Tambahkan: paling banyak 0 bulan dan jangan menulis durasi pengalaman.
    lines.push('- The most you may claim for this job is 0 months. Do not state any duration of experience.')
  } else if (f.basis === 'technical') { // Kalau dasarnya teknis (lowongan teknis)
    // Tambahkan batas klaim...
    lines.push(
      // ...lowongan teknis, jadi batas hanya sebagai pengalaman teknis; jangan menambahkan peran non-teknis.
      `- This job is technical, so the most you may claim is ${monthsLabelEn(f.claimMonths)}, and only as technical experience. Never add non-technical roles to it.`,
    )
  } else { // Kalau dasarnya total (semua peran)
    // Tambahkan batas klaim total semua peran.
    lines.push(`- The most you may claim for this job is ${monthsLabelEn(f.claimMonths)} across all roles.`)
  }
  // Tambahkan larangan menulis angka tahun atau bulan lain.
  lines.push('- Do not write any other number of years or months of experience.')
  // Gabungkan dan kembalikan blok teks.
  return lines.join('\n')
}

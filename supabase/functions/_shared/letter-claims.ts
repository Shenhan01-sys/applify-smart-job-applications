/**
 * supabase/functions/_shared/letter-claims.ts : PENGUJI KLAIM surat lamaran yang deterministik (tanpa memanggil model).
 * Membaca surat jadi kalimat demi kalimat dan menandai kalimat yang menyatakan klaim yang tidak didukung profil:
 * lama pengalaman, jabatan, perusahaan, dan (lewat claim-guards.ts) kemahiran bahasa, IPK, tahun penghargaan, serta
 * pernyataan keliru "tidak ada di profil".
 *
 * PERAN FILE
 * Prompt sudah melarang model mengarang, tetapi model tetap melakukannya (uji produksi 27 November 2026: "Web Developer
 * dengan pengalaman 3 tahun" untuk kandidat yang baru 13 bulan di peran teknis). Karena itu ada lapis kedua di kode.
 * Alurnya di Edge Function: surat jadi diperiksa; bila ada pelanggaran, model diminta menulis ulang SEKALI dengan
 * peringatan (`correctionNote`); bila masih melanggar, kalimat yang melanggar dihapus (`removeViolatingSentences`) dan
 * pengguna diberi catatan (`removalWarnings`). Penguji ini sengaja SEMPIT: hanya menandai kalimat yang jelas
 * menyatakan klaim kerja, supaya kalimat biasa ("selama 4 tahun kuliah", "melamar sebagai Software Engineer Intern di
 * Coinbase") tidak ikut terhapus.
 *
 * KONTEKS: EDGE FUNCTION DAN DENO
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno. Folder `_shared` berisi kode
 * bersama antar fungsi. File ini fungsi murni (tanpa API Deno, Node, atau browser), jadi dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh: supabase/functions/generate-application/index.ts (`findClaimViolations`, `correctionNote`,
 * `removeViolatingSentences`, `removalWarnings`, `rewriteLetterClaims`, `sanitizeStrategyNotes`). Memanggil:
 * experience-figure.ts (`findExperienceMismatches`, `yearsLabelEn`) dan claim-guards.ts (`findClaimGuardViolations`,
 * `applyClaimGuards`, `dropViolatingSentences`). Angka batas pengalaman (`claimMonths`) berasal dari experience-facts.ts.
 * Dites oleh tests/edgeClaimGuard.test.ts, tests/edgeClaimGuards.test.ts, dan tests/experienceFigure.test.ts.
 * File ini BEKU (lolos E2E): hanya komentar yang boleh ditambah.
 * Analogi Laravel: seperti serangkaian aturan validasi (`Rule`) kustom, tetapi untuk teks bebas hasil AI: setiap
 * kalimat "divalidasi" terhadap data profil.
 *
 * DAFTAR ISI
 *   - ClaimKind, ClaimViolation, ClaimKnowledge : tipe jenis klaim, satu pelanggaran, dan bahan pemeriksa.
 *   - stripMarks, compact : normalisasi teks untuk perbandingan.
 *   - Bagian 1 (lama pengalaman) : WORD_NUMBERS, DURATION_RE, EXPERIENCE_CONTEXT, EDUCATION_NEAR, durationMonths, durationClaims.
 *   - Bagian 2 (jabatan)         : ROLE_NOUN, TITLE_INTRO, TITLE_STOP, APPLICATION_INTENT, titlePhrases, titleKnown.
 *   - Bagian 3 (perusahaan)      : WORK_CONTEXT, EMPLOYER_RE, GENERIC_PLACES, employerPhrases, employerKnown.
 *   - splitLetter, findClaimViolations : memecah surat dan menemukan semua pelanggaran (fungsi utama).
 *   - rewriteLetterClaims, sanitizeStrategyNotes : perbaikan otomatis kemahiran bahasa dan teks strategi.
 *   - removeViolatingSentences, correctionNote, removalWarnings : tindak lanjut (hapus, peringatan ke model, catatan ke pengguna).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak cukup mengandalkan prompt "jangan mengarang"?
 *   J: Model tetap kadang melanggar. Pemeriksa di kode bersifat pasti dan bisa dites: sebuah kalimat melanggar
 *      atau tidak, tidak tergantung "suasana hati" model.
 *   T: Bagaimana kalimat "selama 4 tahun kuliah" tidak ikut ditandai?
 *   J: Durasi hanya diperiksa pada kalimat yang berkonteks kerja (EXPERIENCE_CONTEXT) dan durasi yang berdekatan
 *      dengan kata pendidikan (EDUCATION_NEAR) dilewati.
 *   T: Bagaimana kalimat "melamar sebagai Software Engineer Intern" diperlakukan?
 *   J: Kalimat bermaksud melamar (APPLICATION_INTENT) tidak diperiksa jabatannya; itu judul lowongan, bukan riwayat.
 *   T: Kenapa kalimat dihapus, bukan diperbaiki?
 *   J: Menulis ulang klaim dengan angka yang benar butuh pemahaman konteks. Menghapus kalimat yang melanggar adalah
 *      langkah paling aman setelah satu kali percobaan ulang gagal; pengguna diberi catatan apa yang dihapus.
 */
// Penguji klaim surat lamaran yang deterministik: lama pengalaman, jabatan, dan perusahaan.
//
// Prompt melarang model mengarang, tetapi model tetap melakukannya (E2E production 27 November 2026: "Web Developer
// dengan pengalaman 3 tahun" untuk kandidat yang baru 13 bulan di peran teknis). Penguji ini membaca surat jadi dan
// menandai kalimat yang menyatakan:
//   1. lama pengalaman ("3 tahun pengalaman", "pengalaman selama 8 bulan", "3+ years of experience") yang melebihi
//      batas hasil hitungan kode (experience-facts.ts);
//   2. jabatan yang tidak ada di profil ("sebagai Senior Web Developer", "seorang Web Developer");
//   3. perusahaan tempat bekerja yang tidak ada di profil ("bekerja sebagai ... di PT Palsu").
// Alurnya di Edge Function: surat ditolak, dibuat ulang sekali dengan peringatan, dan bila masih melanggar, kalimat itu
// dihapus. Penguji ini sengaja sempit: ia hanya menandai kalimat yang jelas menyatakan klaim kerja, supaya kalimat
// biasa ("selama 4 tahun kuliah", "melamar sebagai Software Engineer Intern di Coinbase") tidak ikut terhapus.
//
// Fungsi murni, tanpa API Deno, Node, atau browser, supaya jalan di Edge Function dan di `node --test`.

// Dari experience-figure.ts: `findExperienceMismatches(teks, tahun)` (durasi pengalaman di teks yang berbeda dari angka
// profil) dan `yearsLabelEn(tahun)` (teks "3 years").
import { findExperienceMismatches, yearsLabelEn } from './experience-figure.ts'
// Dari claim-guards.ts: penjaga klaim bahasa, IPK, tahun penghargaan, dan "tidak ada di profil" (`findClaimGuardViolations`,
// `applyClaimGuards`, `dropViolatingSentences`) beserta tipenya (`type` = hanya tipe, dibuang saat kompilasi).
import { applyClaimGuards, dropViolatingSentences, findClaimGuardViolations, type ClaimFacts, type ClaimGuardKind, type ClaimGuardViolation } from './claim-guards.ts'

// ClaimKind (di bawah): gabungan literal jenis klaim. Tiga jenis pertama berasal dari file ini; sisanya dari claim-guards.ts.
// REQ-071 G1: tiga jenis klaim baru (kemahiran bahasa, IPK, tahun penghargaan, "tidak ada di profil") berasal dari claim-guards.ts.
export type ClaimKind = 'experience_duration' | 'job_title' | 'employer' | ClaimGuardKind

// ClaimViolation : satu pelanggaran: jenisnya, kalimat lengkap, bagian yang diklaim (mis. "3 tahun"), dan pesan untuk pengguna.
export interface ClaimViolation {
  // Jenis klaim yang dilanggar.
  kind: ClaimKind
  /** Kalimat lengkap seperti di surat. */
  sentence: string
  /** Bagian yang diklaim: "3 tahun", "Web Developer", "PT Palsu". */
  claim: string
  /** Penjelasan singkat (Bahasa Indonesia) untuk catatan ke pengguna. */
  message: string
}

// ClaimKnowledge : bahan pemeriksa dari profil: batas bulan pengalaman, angka pasti isian pengguna (opsional), daftar
// jabatan sah, teks yang memuat nama organisasi sah, dan fakta bahasa/IPK/penghargaan (opsional).
export interface ClaimKnowledge {
  /** Paling banyak berapa bulan pengalaman yang boleh diklaim (ExperienceFacts.claimMonths). */
  claimMonths: number
  /**
   * Ada bila pengguna mengisi angka pengalaman sendiri (basis 'declared'): durasi yang menempel pada kata "pengalaman" atau
   * "experience" harus sama dengan angka ini, bukan sekadar di bawah batas. Surat Artra menulis "16 months (1 year 4 months)"
   * untuk profil 3 tahun (BL-017): angka di bawah batas tetapi berbeda dari angka profil.
   */
  exactMonths?: number
  /** Jabatan sah: jabatan saat ini, semua jabatan di riwayat kerja, dan judul lowongan yang dilamar. */
  // Jabatan yang sah (profil dan judul lowongan).
  titles: string[]
  /** Teks yang memuat nama organisasi sah: perusahaan, institusi, ringkasan, penghargaan, lokasi, dan perusahaan target. */
  knownText: string
  /** Bahasa dengan tingkat, IPK, dan tahun penghargaan dari profil. Tanpa ini pemeriksaan klaim tambahan dilewati. */
  claimFacts?: ClaimFacts | null
}

// stripMarks : normalisasi untuk membandingkan teks: `normalize('NFKC')` menyeragamkan bentuk karakter Unicode, huruf kecil,
// lalu semua karakter selain huruf (`\p{L}`) dan angka (`\p{N}`) diganti satu spasi (flag `u` diperlukan untuk `\p{...}`).
// compact : hasil stripMarks tanpa spasi sama sekali, untuk perbandingan "memuat" yang toleran terhadap spasi dan tanda baca.
const stripMarks = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
// `compact`: hasil `stripMarks` tanpa spasi sama sekali.
const compact = (s: string) => stripMarks(s).replace(/\s+/g, '')

// ───────────────────────────────────────────────────────────── 1. lama pengalaman

// WORD_NUMBERS : pemetaan angka yang ditulis dengan kata (Indonesia dan Inggris, 1 sampai 12) ke nilainya.
const WORD_NUMBERS: Record<string, number> = {
  // Angka kata bahasa Indonesia 1 sampai 11.
  satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10, sebelas: 11,
  // "dua belas" (12) dan angka kata bahasa Inggris 1 sampai 11.
  'dua belas': 12, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  // "twelve" (12).
  twelve: 12,
}

// DURATION_RE (di bawah): regex dibangun dengan `new RegExp(...)` dari template literal supaya daftar angka kata bisa
// disisipkan otomatis. Bagian-bagiannya:
//   (?<![\p{L}\p{N}.,])    = tidak didahului huruf, angka, titik, atau koma (lookbehind; angka tidak boleh menempel pada kata atau angka lain di depannya).
//   (\d+(?:[.,]\d+)?|dua belas|satu|dua|...) = GRUP 1, angka: digit dengan desimal opsional, atau angka kata.
//   \s*\+?\s*              = spasi opsional, tanda "+" opsional ("3+ years"), spasi opsional.
//   (tahun|thn|bulan|years?|yrs?|months?) = GRUP 2, satuan; `s?` = bentuk jamak opsional.
//   (?![\p{L}\p{N}])       = tidak diikuti huruf atau angka (lookahead; satuan harus berdiri sendiri).
//   |\b(setahun|sebulan)\b = GRUP 3, alternatif kata tunggal "setahun" atau "sebulan".
// Flag: g = semua kemunculan, i = abaikan huruf besar/kecil, u = Unicode. "dua belas" ditaruh di depan agar didahulukan
// daripada "dua" (alternatif yang lebih panjang harus lebih dulu).
/**
 * Pola durasi pengalaman: menangkap "3 tahun", "3+ years", "delapan bulan", "setahun", dan sejenisnya dari kalimat surat.
 * Contoh cocok: "pengalaman 3 tahun" menghasilkan angka "3" dan satuan "tahun"; "setahun" cocok sebagai kata tunggal; "versi 3.5 bulan" tidak cocok karena didahului angka atau titik.
 * Kalau diubah: bila daftar kata angka tidak diurutkan "dua belas" lebih dulu, "dua belas tahun" terbaca sebagai "dua" (2 tahun) dan klaim palsu lolos.
 */
const DURATION_RE = new RegExp(
  // Isi pola: lookbehind penolak awalan huruf/angka, angka (digit atau kata), tanda plus opsional, lalu satuan waktu.
  `(?<![\\p{L}\\p{N}.,])(\\d+(?:[.,]\\d+)?|dua belas|${Object.keys(WORD_NUMBERS).filter((k) => k !== 'dua belas').join('|')})\\s*\\+?\\s*(tahun|thn|bulan|years?|yrs?|months?)(?![\\p{L}\\p{N}])|\\b(setahun|sebulan)\\b`,
  // Flag g (semua kemunculan), i (abaikan huruf besar-kecil), u (Unicode).
  'giu',
)

// EXPERIENCE_CONTEXT (di bawah): kata yang menandai kalimat sedang membicarakan pekerjaan atau pengalaman.
// Kalimat yang menyatakan pekerjaan atau pengalaman. Tanpa salah satunya, durasi dianggap hal lain (kuliah, kursus).
const EXPERIENCE_CONTEXT =
  /pengalaman|berpengalaman|experience|experienced|bekerja|berkarya|berkarier|berkarir|karier|karir|career|worked|working|menekuni|berkecimpung|menjabat|magang|intern(?:ship)?\b|freelance|profesional|professional/i
// EDUCATION_NEAR (di bawah): kata pendidikan atau pelatihan; durasi yang berdekatan dengannya bukan klaim pengalaman kerja.
// Durasi di dekat kata pendidikan atau pelatihan bukan klaim pengalaman kerja.
const EDUCATION_NEAR = /kuliah|studi|study|studying|studied|pendidikan|sarjana|degree|bootcamp|kursus|course|pelatihan|training|semester|sekolah|school/i

/**
 * durationMonths : mengubah satu angka dan satuannya menjadi jumlah bulan.
 * Parameter : `raw` (teks angka, mis. "3", "3,5", "tiga"), `unit` (satuan). Nilai kembali : bulan, atau 0 bila angka tidak terbaca.
 * Langkah: angka kata dicari di WORD_NUMBERS, selain itu koma desimal diganti titik lalu `Number(...)`; satuan yang
 * diawali tahun/thn/year/yr dikali 12. Kalau diubah: kalau pengalian 12 dihapus, "3 tahun" dianggap 3 bulan.
 */
function durationMonths(raw: string, unit: string): number {
  // Kunci pencarian: huruf kecil.
  const key = raw.toLowerCase()
  // Angka dari kata (kamus WORD_NUMBERS) atau dari digit (koma desimal diganti titik).
  const n = key in WORD_NUMBERS ? WORD_NUMBERS[key] : Number(key.replace(',', '.'))
  // Bukan angka sah: 0 (diabaikan penelepon).
  if (!Number.isFinite(n)) return 0
  // Satuan tahun dikali 12 menjadi bulan; satuan bulan dipakai apa adanya.
  return /^(?:tahun|thn|year|yr)/i.test(unit) ? n * 12 : n
}

/**
 * durationClaims : menemukan semua klaim durasi di satu kalimat.
 * Parameter : `sentence`. Nilai kembali : daftar `{ text, months }`.
 * Langkah: `matchAll(DURATION_RE)` menelusuri setiap kemunculan; ambil potongan 35 karakter di kiri dan kanan
 * kemunculan sebagai konteks; bila konteks memuat kata pendidikan (EDUCATION_NEAR) lewati; "setahun" jadi 12 bulan dan
 * "sebulan" jadi 1 bulan; selain itu hitung dengan durationMonths.
 */
function durationClaims(sentence: string): { text: string; months: number }[] {
  // Penampung klaim durasi yang ditemukan.
  const out: { text: string; months: number }[] = []
  // Telusuri tiap kecocokan pola durasi dalam kalimat.
  for (const m of sentence.matchAll(DURATION_RE)) {
    // Posisi kecocokan dalam kalimat.
    const at = m.index ?? 0
    // Ambil konteks 35 karakter di kiri dan kanan kecocokan.
    const near = sentence.slice(Math.max(0, at - 35), at + m[0].length + 35)
    // Durasi di dekat kata pendidikan atau pelatihan (misalnya "kuliah 4 tahun") bukan klaim kerja: lewati.
    if (EDUCATION_NEAR.test(near)) continue
    // Hitung bulan: kata tunggal ("setahun" 12, "sebulan" 1) atau angka dan satuan.
    const months = m[3] ? (m[3].toLowerCase() === 'setahun' ? 12 : 1) : durationMonths(m[1], m[2])
    // Simpan klaim bila bulannya positif.
    if (months > 0) out.push({ text: m[0].trim(), months })
  }
  // Kembalikan daftar klaim durasi.
  return out
}

// ───── Bagian 2: jabatan. Mencari frasa jabatan yang diperkenalkan "sebagai", "seorang", "as a", "I am a" dst.
// ───────────────────────────────────────────────────────────── 2. jabatan

// ROLE_NOUN (di bawah): kata benda jabatan (developer, engineer, analyst, manager, intern, ...). Sebuah frasa dianggap
// jabatan hanya bila memuat salah satunya.
const ROLE_NOUN =
  // Kata benda jabatan (developer, engineer, analyst, manager, dst.); frasa dianggap jabatan hanya bila memuatnya.
  /\b(?:developer|engineer|programmer|analyst|analis|designer|desainer|manager|manajer|lead|coach|assistant|asisten|intern|magang|consultant|konsultan|specialist|spesialis|officer|administrator|admin|architect|arsitek|scientist|tester|staff|staf|instructor|instruktur|pengajar|trainer|freelancer|executive|supervisor|director|direktur|head|ketua|koordinator|coordinator|technician|teknisi|researcher|peneliti|writer|editor|marketer|accountant|akuntan|representative|operator|founder|co-founder|ceo|cto)\b/i

// TITLE_INTRO : kata pengantar jabatan (sebagai, seorang, as a/an, adalah, ...). `as an?` = "as a" atau "as an".
// TITLE_STOP : kata yang menghentikan pembacaan frasa jabatan (di, at, pada, dengan, yang, ...).
const TITLE_INTRO = /\b(?:sebagai|seorang|as an?|as the|i am an?|i'm an?|adalah)\s+/gi
// Kata penghenti pembacaan frasa jabatan.
const TITLE_STOP = new Set([
  'di', 'at', 'pada', 'for', 'with', 'dengan', 'yang', 'selama', 'sejak', 'since', 'in', 'dan', 'and', 'atau', 'or', 'to',
  'untuk', 'dalam', 'from', 'saya', 'i', 'my', 'that', 'where', 'which', 'serta', 'ini', 'itu', 'bagi', 'guna', 'sehingga',
])
// APPLICATION_INTENT (di bawah): kata yang menandai kalimat bermaksud melamar atau memperkenalkan posisi target;
// jabatan di kalimat seperti itu urusan lowongan, bukan klaim riwayat, jadi tidak diperiksa.
// Kalimat yang menyatakan maksud melamar atau perkenalan posisi target: judulnya urusan lowongan, bukan klaim riwayat.
const APPLICATION_INTENT = /melamar|lamar|apply|applying|application|tertarik|interested|bergabung|join\b|kandidat|candidate|mengajukan|menjadi bagian/i

/**
 * titlePhrases : menemukan frasa jabatan yang dinyatakan di satu kalimat.
 * Langkah: untuk tiap kata pengantar (TITLE_INTRO), ambil kata-kata sesudahnya satu per satu; berhenti bila bertemu kata
 * penghenti (TITLE_STOP), tanda baca akhir, atau sudah 6 kata; gabungkan; simpan hanya bila frasanya memuat kata benda jabatan.
 * Contoh: "bekerja sebagai Senior Web Developer di PT X" menghasilkan "Senior Web Developer".
 */
function titlePhrases(sentence: string): string[] {
  // Penampung frasa jabatan.
  const out: string[] = []
  // Telusuri tiap kata pengantar jabatan ("sebagai", "seorang", "as a", ...).
  for (const intro of sentence.matchAll(TITLE_INTRO)) {
    // Sisa kalimat sesudah kata pengantar.
    const rest = sentence.slice((intro.index ?? 0) + intro[0].length)
    // Penampung kata frasa jabatan.
    const tokens: string[] = []
    // Baca kata demi kata.
    for (const word of rest.split(/\s+/)) {
      // Buang tanda kurung atau kutip di awal kata.
      const clean = word.replace(/^[("']+/, '')
      // Berhenti di kata kosong atau kata penghenti ("di", "at", "dengan", ...).
      if (!clean || TITLE_STOP.has(clean.toLowerCase().replace(/[.,;:)]+$/, ''))) break
      // Simpan kata tanpa tanda baca di akhir.
      tokens.push(clean.replace(/[.,;:)]+$/, ''))
      // Berhenti bila kata berakhir tanda baca atau frasa sudah enam kata.
      if (/[.,;:)]$/.test(clean) || tokens.length >= 6) break
    }
    // Gabung kata menjadi satu frasa.
    const phrase = tokens.join(' ').trim()
    // Simpan frasa hanya bila memuat kata benda jabatan.
    if (phrase && ROLE_NOUN.test(phrase)) out.push(phrase)
  }
  // Kembalikan frasa jabatan.
  return out
}

// titleKnown : benar bila frasa (setelah dinormalkan lewat `compact`) termuat dalam salah satu jabatan sah. Frasa kosong dianggap sah.
function titleKnown(phrase: string, titles: string[]): boolean {
  // Bentuk ringkas frasa untuk dibandingkan.
  const p = compact(phrase)
  // Frasa kosong dianggap sah.
  if (!p) return true
  // Sah bila termuat dalam salah satu jabatan profil.
  return titles.some((t) => compact(t).includes(p))
}

// ───── Bagian 3: perusahaan. Mencari nama organisasi sesudah kata "di", "at", "pada", "bersama" pada kalimat berkonteks kerja.
// ───────────────────────────────────────────────────────────── 3. perusahaan

// WORK_CONTEXT (di bawah): kalimat yang menyatakan tempat bekerja. Kalimat biasa dengan "di Jakarta" tidak ikut diperiksa.
// Kalimat yang menyatakan tempat bekerja. "di Jakarta" dalam kalimat biasa tidak ikut diperiksa.
const WORK_CONTEXT =
  /bekerja|berkarya|magang|menjabat|worked|working|interned|internship|pengalaman[^.]{0,40}\bdi\b|experience\s+(?:at|with)|(?:sebagai|as an?)\s+[^.]{0,60}\s(?:di|at)\s/i
// EMPLOYER_RE (di bawah): menangkap nama organisasi. Bagian-bagiannya:
//   \b(?:di|at|pada|bersama)\s+    = kata depan penanda tempat, lalu spasi.
//   ((?:PT|CV|UD|PD)\.?\s+)?       = GRUP 1 opsional: awalan badan usaha (PT, CV, ...), titik opsional.
//   ([A-Z][\p{L}\p{N}&.'-]*        = GRUP 2: kata berhuruf besar di awal, lalu huruf, angka, &, titik, apostrof, tanda hubung,
//   (?:\s+(?:[A-Z]...|of|&|and|dan))*) = diikuti nol atau lebih kata berhuruf besar atau penghubung (of, &, and, dan).
// Flag g (semua kemunculan) dan u (Unicode), TANPA i: huruf besar di awal kata sengaja menjadi penanda nama diri.
const EMPLOYER_RE =
  /\b(?:di|at|pada|bersama)\s+((?:PT|CV|UD|PD)\.?\s+)?([A-Z][\p{L}\p{N}&.'-]*(?:\s+(?:[A-Z][\p{L}\p{N}&.'-]*|of|&|and|dan))*)/gu
// GENERIC_PLACES : nama tempat umum (kota, negara) yang bukan perusahaan, sehingga tidak ditandai.
const GENERIC_PLACES = new Set([
  'indonesia', 'jakarta', 'yogyakarta', 'jogja', 'bandung', 'surabaya', 'semarang', 'bali', 'singapore', 'singapura', 'remote',
  'amerika', 'asia', 'eropa', 'europe', 'usa', 'us',
])

// employerPhrases : mengumpulkan frasa nama organisasi dari satu kalimat (awalan PT/CV + nama), membuang tanda baca akhir
// dan nama tempat umum.
function employerPhrases(sentence: string): string[] {
  // Penampung frasa perusahaan.
  const out: string[] = []
  // Telusuri tiap kecocokan pola nama organisasi.
  for (const m of sentence.matchAll(EMPLOYER_RE)) {
    // Gabungkan awalan badan usaha (PT, CV, ...) dengan nama; buang tanda baca di ujung.
    const phrase = `${m[1] ?? ''}${m[2]}`.replace(/[.,;:]+$/, '').trim()
    // Bentuk bersih untuk perbandingan.
    const bare = stripMarks(phrase)
    // Lewati nama kosong atau nama tempat umum (kota atau negara).
    if (!bare || GENERIC_PLACES.has(bare)) continue
    // Simpan frasa perusahaan.
    out.push(phrase)
  }
  // Kembalikan frasa perusahaan.
  return out
}

// employerKnown : benar bila nama (tanpa awalan PT/CV/UD/PD, dinormalkan lewat `compact`) termuat dalam `knownText`
// (perusahaan, institusi, ringkasan, penghargaan, lokasi, perusahaan target). Nama kosong dianggap sah.
function employerKnown(phrase: string, knownText: string): boolean {
  // Bentuk ringkas nama tanpa awalan PT, CV, UD, atau PD.
  const p = compact(phrase.replace(/^(?:PT|CV|UD|PD)\.?\s+/i, ''))
  // Sah bila nama kosong atau termuat dalam teks organisasi sah dari profil.
  return !p || compact(knownText).includes(p)
}

// ───── Pemeriksaan surat
// ───────────────────────────────────────────────────────────── pemeriksaan surat

// splitLetter (di bawah): memecah surat menjadi paragraf (`/\n\s*\n/` = baris kosong sebagai pemisah) lalu tiap paragraf
// menjadi kalimat (`/(?<=[.!?])\s+/` = pisah pada spasi yang didahului titik, tanda tanya, atau tanda seru; lookbehind).
/** Kalimat per paragraf, urutan asli. Paragraf dipisah baris kosong; kalimat dipisah tanda akhir kalimat. */
export function splitLetter(letter: string): string[][] {
  // Mulai dari teks surat (null menjadi teks kosong).
  return String(letter ?? '')
    // Pecah menjadi paragraf pada baris kosong.
    .split(/\n\s*\n/)
    // Buang spasi ujung tiap paragraf.
    .map((p) => p.trim())
    // Buang paragraf kosong.
    .filter(Boolean)
    // Pecah tiap paragraf menjadi kalimat pada spasi sesudah tanda akhir kalimat.
    .map((p) => p.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean))
}

/**
 * findClaimViolations : menemukan semua klaim surat yang tidak didukung data profil. Kosong bila surat bersih.
 *
 * Parameter : `letter` (teks surat), `k` (ClaimKnowledge). Nilai kembali : daftar ClaimViolation.
 * Langkah kerja untuk setiap kalimat:
 *   1. Tandai apakah kalimat bermaksud melamar (APPLICATION_INTENT).
 *   2. Kalimat berkonteks pengalaman: tiap durasi yang lebih besar dari `claimMonths` ditandai `experience_duration`.
 *   3. Bila pengguna mengisi angka pasti (`exactMonths`): durasi yang berbeda dari angka itu ditandai, kecuali kalimatnya
 *      menyebut bidang teknis dan durasinya cocok dengan angka teknis (`relevantYears`); duplikat dilewati.
 *   4. Bila bukan kalimat melamar: frasa jabatan yang tidak ada di profil ditandai `job_title`.
 *   5. Kalimat berkonteks kerja: nama perusahaan yang tidak ada di teks sah ditandai `employer`.
 *   6. Tambahkan pelanggaran dari claim-guards.ts (bahasa, IPK, tahun penghargaan, "tidak ada di profil").
 * Efek samping : tidak ada (murni).
 * Kalau diubah: melonggarkan `d.months > k.claimMonths` mengizinkan klaim durasi lebih besar; menghapus pengecekan
 * `!intent` membuat judul lowongan yang dilamar ikut ditandai sebagai klaim palsu.
 */
/** Semua klaim surat yang tidak didukung data profil. Kosong bila surat bersih. */
/**
 * Konsep: penjaga deterministik (tanpa memanggil model) terhadap klaim yang dikarang model. Prompt sudah melarang mengarang, tetapi model tetap melakukannya, jadi kode memeriksa kalimat surat satu per satu terhadap data profil.
 * Contoh: profil baru 13 bulan di peran teknis (claimMonths 13); kalimat "Saya Web Developer dengan pengalaman 3 tahun di PT Palsu" menghasilkan tiga pelanggaran: `experience_duration` ("3 tahun"), `job_title` ("Web Developer" bila tidak ada di profil), dan `employer` ("PT Palsu").
 * Bila gagal atau tidak yakin: penguji sengaja sempit sehingga lebih memilih tidak menandai kalimat yang ambigu (misalnya "kuliah 4 tahun") daripada menghapus kalimat yang benar.
 * Kalau diubah: melonggarkan batas `claimMonths` meloloskan klaim pengalaman palsu; menghapus pemeriksaan ini membuat surat dengan klaim karangan sampai ke pelamar dan perusahaan.
 */
export function findClaimViolations(letter: string, k: ClaimKnowledge): ClaimViolation[] {
  // Penampung semua pelanggaran.
  const out: ClaimViolation[] = []
    // `splitLetter(letter).flat()` : daftar paragraf-berisi-kalimat diratakan menjadi daftar kalimat.
  for (const sentence of splitLetter(letter).flat()) {
    // Apakah kalimat bermaksud melamar atau memperkenalkan posisi target.
    const intent = APPLICATION_INTENT.test(sentence)

    // Kalimat berkonteks pengalaman atau pekerjaan: periksa durasi.
    if (EXPERIENCE_CONTEXT.test(sentence)) {
      // Telusuri tiap klaim durasi dalam kalimat.
      for (const d of durationClaims(sentence)) {
        // Klaim melebihi batas bulan hasil hitungan dari riwayat kerja.
        if (d.months > k.claimMonths) {
          // Catat pelanggaran durasi.
          out.push({
            // Jenis klaim.
            kind: 'experience_duration',
            // Kalimat lengkap.
            sentence,
            // Teks klaim (misalnya "3 tahun").
            claim: d.text,
            // Pesan untuk pengguna.
            message: `Lama pengalaman "${d.text}" melebihi hasil hitungan dari riwayat kerja di profil.`,
          })
        }
      }
    }
        // Pemeriksaan angka pasti (basis "declared"): durasi di dekat kata "pengalaman/experience" harus sama dengan
        // angka profil. `?.` aman bila claimFacts atau experience kosong.
    // STATUS BL-017: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/edgeClaimGuard.test.ts, tests/experienceFigure.test.ts) | E2E BELUM
    // STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/uat064-claim-guards.test.ts, tests/integration/uat064-claims.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
    if (k.exactMonths !== undefined && k.exactMonths > 0) {
      // Bandingkan setiap klaim durasi dalam kalimat dengan angka pasti dari profil.
      for (const c of findExperienceMismatches(sentence, k.exactMonths / 12)) {
        // Tahun pengalaman relevan dari fakta klaim (bila ada).
        const relevant = k.claimFacts?.experience?.relevantYears
        // Bila kalimat menyebut bidang teknis (software, developer, AI, dst.) dan durasinya cocok dengan tahun pengalaman RELEVAN (teknis) di profil, bukan pelanggaran: lewati.
        if (relevant !== undefined && /\b(?:software|development|developer|full[- ]?stack|blockchain|AI|QA|SDET|testing|engineering|Python|JavaScript|teknologi|perangkat lunak)\b/i.test(sentence) && findExperienceMismatches(sentence, Math.floor(relevant + 1 / 365)).length === 0) continue
        // Lewati bila pelanggaran yang sama sudah tercatat.
        if (out.some((v) => v.sentence === sentence && v.kind === 'experience_duration' && v.claim === c.text)) continue
        // Catat pelanggaran durasi menurut angka profil.
        out.push({
          kind: 'experience_duration',
          sentence,
          claim: c.text,
          message: `Lama pengalaman "${c.text}" berbeda dari angka di profilmu (${yearsLabelEn(k.exactMonths / 12)}).`,
        })
      }
    }

        // Jabatan hanya diperiksa pada kalimat yang BUKAN maksud melamar.
    if (!intent) {
      // Telusuri tiap frasa jabatan dalam kalimat.
      for (const phrase of titlePhrases(sentence)) {
        // Frasa tidak ada di jabatan profil.
        if (!titleKnown(phrase, k.titles)) {
          // Catat pelanggaran jabatan.
          out.push({ kind: 'job_title', sentence, claim: phrase, message: `Jabatan "${phrase}" tidak ada di profil.` })
        }
      }
    }

        // Perusahaan hanya diperiksa pada kalimat berkonteks kerja (WORK_CONTEXT).
    if (WORK_CONTEXT.test(sentence)) {
      // Telusuri tiap nama perusahaan dalam kalimat.
      for (const phrase of employerPhrases(sentence)) {
        // Nama tidak ada di teks organisasi sah.
        if (!employerKnown(phrase, k.knownText)) {
          // Catat pelanggaran perusahaan.
          out.push({ kind: 'employer', sentence, claim: phrase, message: `Perusahaan "${phrase}" tidak ada di profil.` })
        }
      }
    }

    // STATUS UAT-060: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
    // STATUS BL-025: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
    // Kemahiran bahasa melebihi tingkat profil, IPK yang bukan milik kandidat, tahun penghargaan yang berbeda dari profil.
    for (const v of findClaimGuardViolations(sentence, k.claimFacts)) out.push(v)
  }
  // Kembalikan semua pelanggaran.
  return out
}

// rewriteLetterClaims (di bawah): bila fakta bahasa/IPK ada, klaim kemahiran bahasa berlebih ditulis ulang (bentuk sederhana)
// lewat applyClaimGuards; selain itu surat dikembalikan apa adanya. `String(letter ?? '')` menjaga agar null menjadi "".
/** Tulis ulang klaim kemahiran bahasa berlebih di surat (hanya bentuk sederhana); sisanya ditangkap findClaimViolations. */
export function rewriteLetterClaims(letter: string, k: ClaimKnowledge): string {
  // Bila fakta bahasa dan IPK ada, tulis ulang klaim kemahiran bahasa berlebih; selain itu kembalikan surat apa adanya.
  return k.claimFacts ? applyClaimGuards(String(letter ?? ''), k.claimFacts).text : String(letter ?? '')
}

// sanitizeStrategyNotes (di bawah): membersihkan teks strategi (`aiNotes`): menulis ulang kemahiran bahasa dan MENGHAPUS kalimat
// yang melanggar. Nilai kembali: teks bersih dan daftar pelanggaran yang dihapus.
/**
 * Bersihkan teks strategi (`aiNotes`): kemahiran bahasa ditulis ulang, dan kalimat yang melanggar dibuang (IPK 3.25 syarat lowongan
 * ditulis sebagai fakta kandidat, "tidak ada di profil" untuk pendidikan atau IPK yang ada, tahun penghargaan salah). Murni.
 */
export function sanitizeStrategyNotes(notes: string, facts: ClaimFacts | null | undefined): { text: string; removed: ClaimGuardViolation[] } {
  // Pastikan teks (null menjadi teks kosong).
  const raw = String(notes ?? '')
  // Tanpa fakta profil tidak ada yang bisa diperiksa: kembalikan teks apa adanya.
  if (!facts) return { text: raw, removed: [] }
  // STATUS UAT-025: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/edgeClaimGuards.test.ts) | E2E BELUM
  const g = applyClaimGuards(raw, facts)
  // Hapus kalimat yang tetap melanggar setelah ditulis ulang; kembalikan teks bersih dan daftar yang dihapus.
  return { text: dropViolatingSentences(g.text, g.violations), removed: g.violations }
}

// removeViolatingSentences (di bawah): menghapus kalimat yang melanggar. Himpunan `bad` berisi kalimat bermasalah; tiap
// paragraf disusun ulang tanpa kalimat itu, paragraf yang jadi kosong hilang, sisanya digabung dengan baris kosong.
/** Hapus kalimat yang melanggar; paragraf yang jadi kosong ikut hilang. Bentuk paragraf lain tidak berubah. */
export function removeViolatingSentences(letter: string, violations: ClaimViolation[]): string {
  // Tanpa pelanggaran: kembalikan surat apa adanya.
  if (violations.length === 0) return String(letter ?? '')
  // Himpunan kalimat yang harus dihapus.
  const bad = new Set(violations.map((v) => v.sentence))
  // Pecah surat menjadi paragraf berisi kalimat.
  return splitLetter(letter)
    // Buang kalimat yang melanggar lalu gabung kalimat sisa dengan spasi.
    .map((sentences) => sentences.filter((s) => !bad.has(s)).join(' '))
    // Buang paragraf yang menjadi kosong.
    .filter(Boolean)
    // Gabung paragraf dengan baris kosong di antaranya.
    .join('\n\n')
}

// correctionNote (di bawah): teks peringatan berbahasa Inggris untuk percobaan ulang ke model (maksimal 6 pelanggaran,
// tiap kalimat dipotong 160 karakter), berisi alasan per jenis klaim dan perintah menulis ulang seluruh JSON.
/** Peringatan untuk model pada percobaan ulang (Bahasa Inggris, karena prompt berbahasa Inggris). */
export function correctionNote(violations: ClaimViolation[], k: ClaimKnowledge): string {
  // Ambil paling banyak enam pelanggaran pertama dan ubah masing-masing menjadi satu butir peringatan.
  const lines = violations.slice(0, 6).map((v) => {
    const what =
      v.kind === 'experience_duration'
        ? k.exactMonths !== undefined && k.exactMonths > 0
          ? `states "${v.claim}" of experience, but the candidate's profile states exactly ${yearsLabelEn(k.exactMonths / 12)}`
          : `states "${v.claim}" of experience, but the verified maximum is ${k.claimMonths} month(s)`
        : v.kind === 'job_title'
          ? `names the job title "${v.claim}", which is not in the candidate data`
          : v.kind === 'employer'
            ? `names the employer "${v.claim}", which is not in the candidate data`
            : v.kind === 'language_level'
              ? `claims a language proficiency ("${v.claim}") above the level listed in the candidate data`
              : v.kind === 'gpa'
                ? `states the GPA "${v.claim}", which is not the GPA in the candidate data`
                : v.kind === 'achievement_year'
                  ? `gives a year for "${v.claim}" that differs from the year in the candidate data`
                  : `says something is missing from the profile that the candidate data does list`
    // Butir peringatan: kalimat (maksimal 160 karakter) dan alasan.
    return `- "${v.sentence.slice(0, 160)}" ${what}.`
  })
  /**
   * Konsep: peringatan koreksi dikirim ke model pada percobaan ulang (dalam bahasa Inggris karena prompt-nya berbahasa Inggris).
   * Contoh hasil: `CORRECTION: your previous draft was rejected because ...: - "I have 3 years..." states "3 years" of experience, but the verified maximum is 13 month(s). Write the whole JSON again. ...`.
   * Kalau diubah: peringatan yang kabur membuat model mengulang klaim yang sama; bila `slice(0, 6)` dihapus, prompt koreksi bisa membengkak.
   */
  return `CORRECTION: your previous draft was rejected because it contained claims the candidate data does not support:\n${lines.join('\n')}\nWrite the whole JSON again. Remove those claims. Use no duration of experience other than the verified figure, use job titles and employers exactly as listed in the candidate data, describe language skills only at the listed levels, and use the listed GPA and the listed year for each award or publication.`
}

// removalWarnings (di bawah): mengelompokkan pelanggaran per jenis lalu membuat satu pesan Indonesia per jenis untuk
// pengguna (nilai unik, maksimal 6). `Record<ClaimKind, string>` memaksa semua jenis punya label.
/** Satu butir catatan untuk pengguna per jenis klaim yang dihapus. */
export function removalWarnings(violations: ClaimViolation[]): { kind: ClaimKind; values: string[]; message: string }[] {
  // Peta jenis klaim ke daftar nilai klaim.
  const byKind = new Map<ClaimKind, string[]>()
  // Isi peta: tambahkan klaim ke daftar jenisnya.
  for (const v of violations) byKind.set(v.kind, [...(byKind.get(v.kind) ?? []), v.claim])
  // Label pesan Indonesia untuk setiap jenis klaim.
  const label: Record<ClaimKind, string> = {
    experience_duration: 'Kalimat tentang lama pengalaman dihapus karena angkanya berbeda dari profil',
    job_title: 'Kalimat dihapus karena menyebut jabatan yang tidak ada di profil',
    employer: 'Kalimat dihapus karena menyebut perusahaan yang tidak ada di profil',
    language_level: 'Kalimat dihapus karena kemahiran bahasanya melebihi tingkat di profil',
    gpa: 'Kalimat dihapus karena IPK-nya berbeda dari data pendidikan di profil',
    achievement_year: 'Kalimat dihapus karena tahun penghargaan atau publikasinya berbeda dari profil',
    missing_fact: 'Kalimat dihapus karena menyebut data yang ada di profil sebagai tidak ada',
  }
  // Bentuk satu catatan per jenis klaim.
  return [...byKind].map(([kind, values]) => {
    // Nilai unik, maksimal enam.
    const unique = [...new Set(values)].slice(0, 6)
    // Catatan: label diikuti daftar nilai.
    return { kind, values: unique, message: `${label[kind]}: ${unique.join(', ')}.` }
  })
}

/**
 * claim-guards.ts : PENJAGA KLAIM DETERMINISTIK untuk teks buatan model AI (surat lamaran, catatan strategi, jawaban
 * formulir teks bebas).
 *
 * PERAN FILE
 * Prompt Applify sudah melarang model mengarang, tetapi model tetap kadang menulis klaim yang tidak didukung data
 * pengguna. File ini adalah "satpam" yang memeriksa teks SESUDAH model menjawab, memakai kode biasa (regex dan
 * aritmetika), tanpa memanggil model lagi. Hasilnya selalu sama untuk masukan yang sama dan bisa diuji. Ada dua sisi:
 * PENCEGAHAN (menyusun aturan dan baris data untuk dipasang ke prompt) dan PENANGKAPAN (mendeteksi lalu memperbaiki
 * atau membuang klaim yang melanggar). Empat kasus nyata dari UAT 3 sampai 4 Desember 2026 dijelaskan di komentar
 * lama tepat di bawah blok ini.
 *
 * APA ITU EDGE FUNCTION, DENO, DAN FOLDER _shared (untuk pembaca yang terbiasa dengan Laravel)
 * Edge Function = fungsi server kecil milik Supabase yang berjalan di runtime Deno (mesin TypeScript seperti Node.js,
 * tetapi tanpa node_modules dan tanpa package.json; impor memakai path berekstensi `.ts`). Frontend memanggilnya lewat
 * `supabase.functions.invoke(...)`. Analoginya satu aksi Controller Laravel, tetapi dihosting Supabase, bukan di server
 * Fastify. Folder `supabase/functions/_shared/` berisi kode bersama antar fungsi; awalan underscore menandakan folder
 * ini bukan fungsi yang bisa dipanggil sendiri, hanya diimpor fungsi lain. File ini TIDAK punya `import` sama sekali
 * (murni): tidak memakai API Deno, Node, maupun browser, supaya bisa dijalankan di mana saja.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh:
 *   - supabase/functions/generate-application/index.ts (membuat draf surat): `buildClaimFacts`, `claimGuardRules`,
 *     `educationPromptLines`, `languagePromptLines`, `withCanonicalAchievementYears` saat menyusun prompt;
 *   - supabase/functions/_shared/letter-claims.ts: `applyClaimGuards`, `dropViolatingSentences`,
 *     `findClaimGuardViolations` saat memeriksa surat dan catatan strategi yang sudah jadi;
 *   - di sisi backend Fastify: ai-pipeline.service.ts, approval-answers.service.ts, approval-regenerate.service.ts,
 *     extension-planner.ts, dan essay-grounding.ts (lewat salinan file ini, lihat bagian berikut).
 * Memanggil: tidak ada (file murni, tanpa import).
 *
 * SALINAN DI BACKEND (byte demi byte identik)
 * File ini punya satu salinan identik di backend/services/claim-guards.ts (folder `backend` sejajar dengan folder
 * frontend `applify-smart-job-applications` di dalam folder `project`). Alasannya: Deno tidak bisa mengimpor kode dari
 * folder backend (Node) dan sebaliknya, jadi kode murni disalin. Tes backend/tests/claim-guards.test.ts membandingkan
 * isi kedua file SECARA PERSIS (termasuk komentar). Karena itu, setiap perubahan, termasuk komentar, harus diterapkan
 * di kedua salinan. Gaya penulisan file ini (tanpa titik koma, kutip tunggal) mengikuti gaya backend karena ia
 * berasal dari sana: komentar lama di bawah menyebut bahwa perubahan dilakukan di backend lalu disalin. Komentar lama itu
 * ditulis dari sudut pandang backend; karena kedua file identik, teksnya sama di kedua tempat.
 *
 * ANALOGI LARAVEL
 * Seperti sekumpulan custom Validation Rule yang dijalankan terhadap teks hasil AI, bukan terhadap input form. Fungsi
 * `buildClaimFacts` mirip method repository yang menjalankan beberapa query lalu membungkus hasilnya menjadi satu
 * DTO (`ClaimFacts`). Fungsi `claimGuardRules` mirip pesan validasi yang disiapkan lebih dulu.
 *
 * ALUR SINGKAT
 *   baris DB (user_skills, education, achievements, work_experiences)
 *     -> buildClaimFacts            -> ClaimFacts (fakta yang boleh jadi dasar klaim)
 *     -> claimGuardRules / ...PromptLines   -> dipasang ke prompt model (pencegahan)
 *     -> model menjawab -> applyClaimGuards (perbaiki yang aman) + findClaimGuardViolations (lapor sisanya)
 *     -> pemanggil menolak, meminta ulang, atau membuang kalimat bermasalah (dropViolatingSentences)
 *
 * DAFTAR ISI
 *   Tipe: LanguageFact, GpaFact, AchievementYearFact, ClaimFacts, ClaimGuardKind, ClaimGuardViolation
 *   Pembantu teks: norm, esc, SENTENCE_SPLIT
 *   1. Kemahiran bahasa: languageKeyOf, languageFactsFromRows, languagePromptLines, langMatches, languageViolations,
 *      rewriteLanguageOverclaims
 *   2. Tahun penghargaan: canonicalAchievementYear, withCanonicalAchievementYears, achievementYearFacts,
 *      achievementViolations
 *   3. IPK dan "tidak ada di profil": gpaFactsFromRows, educationPromptLines, gpaViolations, missingFactViolations
 *   Gabungan: findClaimGuardViolations, applyClaimGuards, dropViolatingSentences, experienceFacts, buildClaimFacts,
 *      claimGuardRules, violationCodes
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak cukup menulis "jangan mengarang" di prompt?
 *   J: Model tetap melanggar. Empat kasus nyata UAT (kemahiran bahasa, tahun penghargaan, IPK, "tidak ada di profil")
 *      menunjukkannya. Penjaga ini memeriksa hasil model dengan kode yang pasti, jadi pelanggaran tertangkap walau
 *      model mengabaikan prompt.
 *   T: Kenapa memakai regex dan bukan meminta model lain memeriksa?
 *   J: Regex murah, cepat, hasilnya sama setiap kali, dan bisa diuji otomatis. Kekurangannya: hanya mengenali pola
 *      kalimat yang sudah dipetakan (bahasa Inggris dan Indonesia). Bentuk kalimat yang tidak dikenal bisa lolos.
 *   T: Apa beda findClaimGuardViolations dan applyClaimGuards?
 *   J: `findClaimGuardViolations` hanya MELAPORKAN pelanggaran. `applyClaimGuards` MENULIS ULANG dulu yang aman
 *      diperbaiki (kemahiran bahasa bentuk sederhana, tahun pengalaman teknis, "I hold" untuk gelar yang masih
 *      ditempuh), lalu melaporkan sisanya dengan fungsi pertama.
 *   T: Apa maksud `null` dan array kosong pada ClaimFacts?
 *   J: `null` atau tidak diisi = datanya tidak tersedia bagi pemanggil, jadi pemeriksaan itu dilewati. Array kosong =
 *      datanya ada tetapi kosong, jadi klaim apa pun tentangnya dianggap tidak berdasar (mis. daftar bahasa kosong
 *      membuat klaim "fluent in English" ditandai).
 */

// Tidak ada baris import di file ini (sengaja): murni TypeScript. Untuk model data di bawah dipakai `interface` dan
// `type`, yang hanya ada saat kompilasi dan hilang di JavaScript hasil jadi.
// STATUS UAT-060: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/claim-guards.test.ts) | E2E BELUM
// STATUS UAT-025: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/claim-guards.test.ts) | E2E BELUM
// STATUS BL-025: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/claim-guards.test.ts) | E2E BELUM
// Penjaga klaim deterministik untuk teks buatan model (surat lamaran, strategi, jawaban formulir teks bebas).
//
// REQ-071 G1, kejujuran isi AI. Prompt melarang karangan, tetapi model tetap menulis klaim yang tidak didukung data
// pengguna. Empat kasus nyata dari UAT 3 sampai 4 Desember 2026 ditangkap di kode, tanpa panggilan model:
//   1. Kemahiran bahasa (UAT-060): "I am fluent in English and Indonesian" untuk English tingkat 3 dari 5. Skala:
//      5 = penutur asli atau fasih, 4 = fasih atau profesional, 3 = kerja atau menengah, 1 sampai 2 = dasar.
//   2. Tahun penghargaan atau publikasi (BL-025): surat menulis "ICIC-APTIKOM, 2025" padahal makalahnya ICIC-APTIKOM 2026.
//      Penyebabnya `achievement_date` 2025-01-01 (tanggal isian), sementara tahun yang benar tertulis di deskripsi.
//   3. IPK (UAT-025): strategi menulis IPK 3.25 (syarat lowongan) seolah klaim kandidat, dan menyatakan IPK serta status
//      mahasiswa "tidak ada di profil" padahal tabel `education` memuatnya.
//   4. Pernyataan "tidak ada di profil" untuk fakta yang justru ada (pendidikan, IPK, bahasa).
//
// Berkas ini murni: tanpa impor, tanpa API Deno, Node, atau browser. Salinannya yang identik ada di
// applify-smart-job-applications/supabase/functions/_shared/claim-guards.ts (Edge Function generate-application, Deno);
// tests/claim-guards.test.ts memeriksa keduanya sama. Ubah di sini lalu salin.

/**
 * LanguageFact : satu bahasa yang dikuasai kandidat, diturunkan dari satu baris tabel `user_skills`.
 * `export interface` = deklarasi bentuk objek di TypeScript yang boleh diimpor file lain. Mirip daftar field pada
 * Model atau DTO di Laravel, tetapi tanpa kode di dalamnya. Tanda `?` pada nama field (di interface lain) berarti opsional.
 */
export interface LanguageFact {
  /** Nama seperti di profil ("English"). */
  name: string
  /** Kunci baku ("english"). */
  key: string
  /** 1 sampai 5. Baris tanpa tingkat dianggap 3 (menengah). */
  level: number
}

/** GpaFact : satu IPK dari satu baris tabel `education`. `value` = angka IPK (mis. 3.79), `scale` = skala maksimum (mis. 4). */
export interface GpaFact {
  value: number
  scale: number
}

/**
 * AchievementYearFact : fakta tahun satu penghargaan, publikasi, atau lomba (dari tabel `achievements`), siap dicocokkan
 * dengan teks surat. `title` = judul asli, `year` = tahun kanonik (hasil `canonicalAchievementYear`), `keys` = frasa
 * pengenal penghargaan itu yang akan dicari di teks.
 */
export interface AchievementYearFact {
  title: string
  /** Tahun yang dipakai surat: tahun di judul, tahun di deskripsi di samping nama penyelenggara, lalu tahun tanggal. */
  year: string
  /** Frasa (huruf kecil, tanpa tanda baca) yang menandai penghargaan ini di teks. */
  keys: string[]
}

/**
 * ClaimFacts : "paket fakta" tentang kandidat yang dijadikan patokan pemeriksa. Dibuat oleh `buildClaimFacts`.
 * Semua field opsional (tanda `?`). Arti nilainya penting dan dipakai di seluruh file:
 *   - tidak diisi atau `null`   : datanya tidak tersedia bagi pemanggil, jadi pemeriksaan terkait DILEWATI;
 *   - array kosong `[]`         : datanya ada tetapi kosong, jadi klaim tentang itu tidak berdasar dan DITANDAI.
 * `{ totalYears: number; relevantYears: number } | null` = tipe gabungan (union): objek dengan dua angka, atau null.
 */
/**
 * Data yang boleh dijadikan dasar klaim. `null` atau tidak diisi = data itu tidak tersedia bagi pemanggil, jadi
 * pemeriksaannya dilewati. Larik kosong = datanya ada tetapi kosong (klaim apa pun tentangnya tidak berdasar).
 */
// STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/uat064-claim-guards.test.ts, tests/integration/uat064-claims.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
export interface ClaimFacts {
  experience?: { totalYears: number; relevantYears: number } | null
  currentDegrees?: string[] | null
  languages?: LanguageFact[] | null
  gpa?: GpaFact[] | null
  achievements?: AchievementYearFact[] | null
  /** Ada baris pendidikan di profil (dasar pemeriksaan pernyataan "tidak ada di profil"). */
  hasEducation?: boolean
}

// `type X = 'a' | 'b'` = union literal: variabel bertipe ini hanya boleh berisi salah satu string yang disebut. Mirip
// enum di PHP. Artinya: language_level (kemahiran bahasa), gpa (IPK), achievement_year (tahun penghargaan),
// missing_fact (kalimat "tidak ada di profil" untuk fakta yang justru ada).
export type ClaimGuardKind = 'language_level' | 'gpa' | 'achievement_year' | 'missing_fact'

/**
 * ClaimGuardViolation : satu temuan pelanggaran. Dipakai pemanggil untuk menentukan apa yang ditolak, dibuang, atau
 * dijelaskan ke pengguna. Field `code` unik per jenis dan isi pelanggaran, sehingga dapat disimpan sebagai alasan penolakan.
 */
export interface ClaimGuardViolation {
  kind: ClaimGuardKind
  /** Kalimat lengkap seperti di teks. */
  sentence: string
  /** Bagian yang diklaim: "fluent in English", "3.25", "ICIC-APTIKOM 2025". */
  claim: string
  /** Kode alasan pendek, mis. `language:english:fluent`, `gpa:3.25`, `achievement_year:icic aptikom:2025`. */
  code: string
  /** Penjelasan singkat (Bahasa Indonesia) untuk catatan ke pengguna. */
  message: string
}

/**
 * norm : menormalkan teks supaya pencocokan tidak terganggu tanda baca atau huruf besar. Langkah: `normalize('NFKC')`
 * (menyamakan bentuk huruf Unicode, mis. huruf lebar penuh jadi biasa), `toLowerCase()`, ganti setiap deret karakter
 * yang BUKAN huruf dan BUKAN angka dengan satu spasi, lalu `trim()`. Pola `[^\p{L}\p{N}]+`: kelas karakter terbalik (^) =
 * semua karakter selain huruf (\p{L}, huruf bahasa apa pun) dan angka (\p{N}); tanda + = satu atau lebih berturut-turut;
 * flag g = semua kemunculan, u = mode Unicode (wajib untuk \p). Contoh: "ICIC-APTIKOM 2026!" menjadi "icic aptikom 2026".
 */
const norm = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/**
 * esc : meng-escape karakter khusus regex (titik, bintang, tanda tanya, kurung, dan sebagainya) dengan backslash, supaya
 * teks biasa bisa disisipkan ke `new RegExp(...)` dan dibaca apa adanya. Mirip `preg_quote` di PHP. Pola
 * `[.*+?^${}()|[\]\\]` = salah satu dari karakter khusus itu; pengganti `\\$&` = dua backslash di string (satu backslash
 * sungguhan) diikuti `$&` (isi yang cocok).
 */
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// SENTENCE_SPLIT : pola pemecah kalimat, dipakai oleh `String.split`. Dua alternatif: (1) `(?<=[.!?])\s+` = spasi
// (satu atau lebih) yang tepat didahului . ! atau ? (lookbehind positif `(?<=...)`; tanda di belakang tidak ikut
// terpotong); (2) `\n+` = satu atau lebih baris baru. Akibatnya "3.25" tidak terpecah karena titiknya tidak disusul spasi.
// Keterbatasan: singkatan seperti "e.g. foo" akan terpecah di titik-spasi.
const SENTENCE_SPLIT = /(?<=[.!?])\s+|\n+/

// ───────────────────────────────────────────────────────────── 1. kemahiran bahasa

// LANGUAGE_ALIASES : kamus nama bahasa. Tiap entri = [kunci baku, daftar nama lain (Inggris dan Indonesia)]. Kunci baku
// dipakai membandingkan teks surat dengan data profil: "Inggris" dan "English" dipetakan ke kunci yang sama, "english".
// Tipe `ReadonlyArray<readonly [string, readonly string[]]>` = array yang tidak boleh diubah isinya, berisi tuple
// (pasangan tetap) berupa string dan array string yang juga tidak boleh diubah. Bahasa di luar daftar ini tidak dikenali
// oleh pemeriksa kemahiran.
const LANGUAGE_ALIASES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['english', ['english', 'inggris', 'bahasa inggris']],
  ['indonesian', ['indonesian', 'bahasa indonesia', 'indonesia']],
  ['mandarin', ['mandarin', 'chinese', 'bahasa mandarin', 'tionghoa', 'cina', 'bahasa cina', 'putonghua']],
  ['japanese', ['japanese', 'jepang', 'bahasa jepang']],
  ['korean', ['korean', 'korea', 'bahasa korea']],
  ['german', ['german', 'jerman', 'bahasa jerman']],
  ['french', ['french', 'prancis', 'perancis', 'bahasa prancis']],
  ['spanish', ['spanish', 'spanyol', 'bahasa spanyol']],
  ['arabic', ['arabic', 'arab', 'bahasa arab']],
  ['dutch', ['dutch', 'belanda', 'bahasa belanda']],
  ['javanese', ['javanese', 'jawa', 'bahasa jawa']],
  ['malay', ['malay', 'melayu', 'bahasa melayu']],
  ['hindi', ['hindi']],
  ['thai', ['thai']],
  ['russian', ['russian', 'rusia']],
  ['portuguese', ['portuguese', 'portugis']],
  ['italian', ['italian', 'italia']],
  ['vietnamese', ['vietnamese']],
]

// Derivasi dari LANGUAGE_ALIASES, dibuat sekali saat modul dimuat:
//   ALIASES_LONGEST_FIRST : daftar pasangan [nama alias, kunci baku] diurutkan dari nama TERPANJANG. `flatMap` menjalankan
//     map lalu meratakan hasilnya satu tingkat (dari "per bahasa" menjadi satu daftar panjang semua alias); `as const` pada
//     `[n, key]` membuat TypeScript menganggapnya tuple, bukan array biasa; `sort((a, b) => b[0].length - a[0].length)`
//     mengurutkan menurun menurut panjang nama. Urutan ini penting: mesin regex memilih alternatif PERTAMA yang cocok,
//     jadi "bahasa inggris" harus dicoba sebelum "inggris", dan "indonesian" sebelum "indonesia".
//   ALIAS_TO_KEY : kamus (`Map`) alias ke kunci baku, mis. "inggris" ke "english".
//   LANG_ALT : potongan regex "salah satu nama bahasa": tiap nama di-escape lewat `esc`, spasi di dalam nama diganti
//     `\s+` (satu atau lebih spasi), lalu semuanya disambung tanda `|` (artinya "atau").
//   LANG_SEP : pemisah antar bahasa dalam satu daftar, dua bentuk. (1) tanda baca: `\s*[,&/]\s*` = spasi opsional, salah
//     satu dari koma, &, atau garis miring, spasi opsional, lalu opsional kata "and" atau "dan" plus spasi. (2) kata:
//     `\s+(?:and|dan|or|atau|serta|plus)\s+` = salah satu kata penghubung dengan spasi di kedua sisinya.
//   LANG_LIST : daftar satu atau lebih bahasa: nama bahasa (dengan `(?![\p{L}])` = tidak boleh langsung disusul huruf),
//     lalu nol atau lebih (`*`) pasangan pemisah + nama bahasa. Contoh yang cocok: "English", "English and Indonesian",
//     "Inggris, Indonesia & Mandarin". Hanya grup tanpa tangkapan `(?: )` yang dipakai, supaya nomor grup di regex
//     pemakainya tidak bergeser.
const ALIASES_LONGEST_FIRST = LANGUAGE_ALIASES.flatMap(([key, names]) => names.map((n) => [n, key] as const)).sort((a, b) => b[0].length - a[0].length)
const ALIAS_TO_KEY = new Map<string, string>(ALIASES_LONGEST_FIRST.map(([n, k]) => [n, k]))
const LANG_ALT = ALIASES_LONGEST_FIRST.map(([n]) => esc(n).replace(/ /g, '\\s+')).join('|')
const LANG_SEP = '(?:\\s*[,&/]\\s*(?:(?:and|dan)\\s+)?|\\s+(?:and|dan|or|atau|serta|plus)\\s+)'
const LANG_LIST = `(?:${LANG_ALT})(?![\\p{L}])(?:${LANG_SEP}(?:${LANG_ALT})(?![\\p{L}]))*`

// Tiga kelompok kata kemahiran, ditulis sebagai potongan string regex (tanda | = atau, `\s+` = satu atau lebih spasi,
// `(?: )` = grup tanpa tangkapan, `?` setelah elemen = opsional, `[- ]` = tanda hubung atau spasi):
//   NATIVE_SRC  : tingkat penutur asli: near-native, native (boleh "native-level"), natively, mother tongue, bilingual,
//                 penutur asli, bahasa ibu, dwibahasa.
//   WORKING_SRC : tingkat kerja atau menengah: professional working proficiency, working proficiency, working knowledge,
//                 limited working, intermediate, conversational, comfortable working, cukup lancar/mahir/fasih, menengah.
//   FLUENT_SRC  : tingkat fasih: fluent, fluently, fluency, proficient, advanced, excellent command, strong command,
//                 full professional, professional-level, business-level, mahir, fasih, lancar. Khusus kata "proficiency"
//                 dipakai lookbehind negatif `(?<!basic\s|limited\s|elementary\s|beginner\s|minimal\s|working\s)`:
//                 "proficiency" hanya dihitung klaim fasih BILA tidak didahului kata pelemah (basic, limited, elementary,
//                 beginner, minimal, working). Jadi "basic proficiency" dan "working proficiency" tidak ikut dianggap fasih.
//   CLAIM_SRC   : gabungan ketiganya dengan `|`. Mesin regex mencoba alternatif dari kiri ke kanan dan memakai yang pertama cocok.
const NATIVE_SRC = 'near-native|native(?:-level)?|natively|mother[- ]tongue|bilingual|penutur\\s+asli|bahasa\\s+ibu|dwibahasa'
const WORKING_SRC =
  'professional\\s+working\\s+proficiency|working\\s+proficiency|working\\s+knowledge|limited\\s+working|intermediate|conversational|comfortable\\s+working|cukup\\s+(?:lancar|mahir|fasih)|menengah'
const FLUENT_SRC =
  'fluent(?:ly)?|fluency|proficient(?:ly)?|(?<!basic\\s|limited\\s|elementary\\s|beginner\\s|minimal\\s|working\\s)proficiency|advanced|excellent\\s+command|strong\\s+command|full\\s+professional|professional[- ]level|business[- ]level|mahir|fasih|lancar'
const CLAIM_SRC = `${WORKING_SRC}|${NATIVE_SRC}|${FLUENT_SRC}`

// NATIVE_RE dan WORKING_RE : mengenali apakah SATU frasa klaim (hasil temuan regex di bawah) tergolong native atau
// working. `^(?:...)$` = seluruh string harus berupa salah satu frasa itu (^ awal, $ akhir). Flag i = tanpa membedakan
// huruf besar kecil, u = Unicode.
const NATIVE_RE = new RegExp(`^(?:${NATIVE_SRC})$`, 'iu')
const WORKING_RE = new RegExp(`^(?:${WORKING_SRC})$`, 'iu')
// ID_CLAIM_RE : menandai bahwa frasa klaim berbahasa Indonesia (diawali mahir, fasih, lancar, penutur, dwibahasa,
// bahasa, cukup, atau menengah). Dipakai `rewriteLanguageOverclaims` untuk memilih bahasa kalimat pengganti.
const ID_CLAIM_RE = /^(?:mahir|fasih|lancar|penutur|dwibahasa|bahasa|cukup|menengah)/i

// ClaimClass : tiga kelas klaim kemahiran. `type ... = 'a' | 'b'` = union literal (hanya boleh salah satu dari tiga string ini).
type ClaimClass = 'native' | 'fluent' | 'working'
/**
 * claimClass : menentukan kelas sebuah frasa klaim. Bila cocok NATIVE_RE, hasilnya 'native'; bila cocok WORKING_RE,
 * 'working'; selain itu 'fluent' (bawaan). Ekspresi `a ? x : b ? y : z` adalah operator ternary bersarang (if, else if, else).
 */
const claimClass = (claim: string): ClaimClass => (NATIVE_RE.test(claim.trim()) ? 'native' : WORKING_RE.test(claim.trim()) ? 'working' : 'fluent')
// REQUIRED_LEVEL : tingkat minimum profil (skala 1 sampai 5) yang membenarkan tiap kelas klaim. `Record<ClaimClass,
// number>` = kamus dengan kunci tepat tiga kelas itu dan nilai angka. native butuh 5, fluent butuh 4, working butuh 3.
// Kalau angka-angka ini diubah, ambang "klaim melebihi profil" ikut berubah.
/** Tingkat paling rendah (dari 5) yang membenarkan klaim kelas itu. */
const REQUIRED_LEVEL: Record<ClaimClass, number> = { native: 5, fluent: 4, working: 3 }

// LANG_AFTER_RE : mencari klaim berbentuk "KATA KEMAHIRAN + (kata penghubung) + DAFTAR BAHASA", mis. "fluent in English
// and Indonesian", "fasih berbahasa Inggris dan Indonesia". Bagian polanya, dari kiri ke kanan:
//   (?<![\p{L}-])                  lookbehind negatif: sebelum kata kemahiran tidak boleh ada huruf atau tanda hubung
//                                  (mencegah cocok di tengah kata, atau di bagian akhir kata majemuk seperti "semi-fluent")
//   (CLAIM_SRC)                    grup 1 = kata kemahiran
//   (?![\p{L}])                    sesudahnya bukan huruf (kata utuh)
//   ((?:\s+[\p{L}'’-]+){0,3}?)     grup 2 = 0 sampai 3 kata penghubung (mis. "in", "berbahasa"); `{0,3}?` = lazy, ambil sesedikit mungkin
//   \s+                            spasi
//   (LANG_LIST)                    grup 3 = daftar bahasa
// Flag g (semua kemunculan), i (abaikan besar kecil), u (Unicode, wajib untuk \p).
// Klaim sesudah kata sifat pada "fluent in ...": "fluent in English and Indonesian", "fasih berbahasa Inggris dan Indonesia".
const LANG_AFTER_RE = new RegExp(`(?<![\\p{L}-])(${CLAIM_SRC})(?![\\p{L}])((?:\\s+[\\p{L}'’-]+){0,3}?)\\s+(${LANG_LIST})`, 'giu')
// BEFORE_FILL : kata pengisi yang boleh ada antara nama bahasa dan kata kemahiran ("English IS my native", "Indonesian
// and English ARE both my native languages"); `(?:\s+(?:is|are|...))*` = nol atau lebih kata dari daftar itu, tiap kata didahului spasi.
// LANG_BEFORE_RE : kebalikan LANG_AFTER_RE, bahasa dulu lalu klaim: "English fluently", "English and Indonesian are my
// native languages". Pola: lookbehind negatif (bukan didahului huruf), grup 1 = daftar bahasa, BEFORE_FILL, spasi, grup 2 =
// kata kemahiran, dan sesudahnya bukan huruf.
// LANG_ITEM_RE : mencari setiap nama bahasa tunggal di dalam sebuah daftar bahasa (untuk memecah "English and Indonesian"
// menjadi dua nama).
// Klaim sesudah bahasa: "English fluently", "English and Indonesian are my native languages".
const BEFORE_FILL = '(?:\\s+(?:is|are|was|were|am|be|my|our|saya|adalah|sangat|very|really|also|both|quite|extremely|sudah|yang|which|that))*'
const LANG_BEFORE_RE = new RegExp(`(?<![\\p{L}])(${LANG_LIST})${BEFORE_FILL}\\s+(${CLAIM_SRC})(?![\\p{L}])`, 'giu')
const LANG_ITEM_RE = new RegExp(`(?<![\\p{L}])(${LANG_ALT})(?![\\p{L}])`, 'giu')
// NEGATION_RE : dipakai pada 40 karakter SEBELUM sebuah klaim. Bila di situ ada kata negasi atau kata "belum tercapai"
// yang diikuti teks tanpa tanda akhir kalimat sampai ujung cuplikan, klaim dianggap bukan klaim kemahiran. Bagian polanya:
//   \b(?:not|never|no|without|yet|belum|tidak|bukan|kurang|learning|improving|...|goal)\b   kata negasi atau aspirasi, kata utuh
//   |n['’]t\b                                    ATAU akhiran "n't" (isn't, don't) dengan apostrof lurus atau melengkung
//   [^.!?;]*                                     lalu karakter apa pun selain . ! ? ; (nol atau lebih)
//   $                                            sampai akhir cuplikan
// Maksudnya, negasi harus ada di klausa yang sama dengan klaim (tanpa tanda akhir kalimat di antaranya). Flag i. Contoh
// yang dilewati: "not fluent in French", "learning to be fluent in Japanese", "belum fasih berbahasa Jerman".
// Kata yang menandakan kalimat bukan klaim ("not fluent", "learning to be fluent", "belum fasih").
const NEGATION_RE = /(?:\b(?:not|never|no|without|yet|belum|tidak|bukan|kurang|learning|improving|improve|developing|aiming|aspire|toward|towards|become|becoming|reach|reaching|ingin|belajar|sedang|target|hope|hoping|goal)\b|n['’]t\b)[^.!?;]*$/i
// NOT_A_SKILL_FILLER : kata benda yang, bila muncul sebagai kata penghubung sesudah kata kemahiran, menandakan itu BUKAN
// klaim kemampuan orang ("fluent degree in English", "advanced English course"). `Set` = kumpulan tanpa duplikat dengan
// pencarian cepat lewat `.has()`.
// "fluent degree in English", "advanced English course": bukan klaim kemahiran.
const NOT_A_SKILL_FILLER = new Set(['degree', 'course', 'courses', 'study', 'studies', 'literature', 'class', 'classes', 'certificate', 'certification', 'major', 'minor', 'training', 'test', 'exam', 'score', 'program'])

/**
 * languageKeyOf : mengubah nama bahasa apa pun ("Bahasa Inggris", "English (TOEFL 600)") menjadi kunci baku ("english").
 * Parameter: `name` (unknown, nilai apa pun). Nilai kembali: kunci baku; bila nama tidak dikenal, nama yang sudah
 * dinormalkan dikembalikan apa adanya.
 * Langkah: 1) `String(name ?? '')` (`??` = bila null atau undefined, pakai string kosong); 2) buang teks mulai tanda
 * kurung buka sampai akhir; 3) `norm`; 4) cari di ALIAS_TO_KEY; 5) bila belum ketemu, buang awalan "bahasa " lalu cari lagi.
 * Efek samping: tidak ada. Kalau diubah: bila langkah 2 dihapus, "English (fluent)" tidak dikenali sebagai English.
 */
export function languageKeyOf(name: unknown): string {
  // `/\(.*$/` = tanda kurung buka (di-escape dengan backslash), lalu karakter apa pun (`.*`) sampai akhir string ($).
  const bare = norm(String(name ?? '').replace(/\(.*$/, ''))
  // Rantai `??` (nullish coalescing): coba nama utuh; bila tidak ketemu, coba tanpa awalan "bahasa "; bila masih tidak
  // ketemu, pakai teks yang sudah dinormalkan.
  return ALIAS_TO_KEY.get(bare) ?? ALIAS_TO_KEY.get(bare.replace(/^bahasa /, '')) ?? bare
}

/**
 * languageFactsFromRows : membuat daftar `LanguageFact` dari baris tabel `user_skills` (kolom `name`, `category`,
 * `proficiency_level`). Baris dipakai bila kategorinya mengandung "lang" atau "bahasa", ATAU nama skillnya dikenal sebagai bahasa.
 * Parameter: `rows` (unknown). Nilai kembali: array LanguageFact, satu per bahasa (kunci baku), berisi tingkat TERTINGGI
 * bila ada duplikat. Tingkat kosong atau tidak valid dianggap 3 (menengah); tingkat dibulatkan dan dibatasi 1 sampai 5.
 * Efek samping: tidak ada. Dipakai oleh: `buildClaimFacts`.
 * Kalau diubah: mengganti bawaan 3 mengubah perlakuan skill bahasa tanpa tingkat (3 = klaim "fluent" ditandai, klaim "comfortable" aman).
 */
/** Bahasa dari baris `user_skills` (kategori `language`, atau nama bahasa yang dikenal). Tingkat kosong dianggap 3. */
export function languageFactsFromRows(rows: unknown): LanguageFact[] {
  // Bukan array: tidak ada bahasa yang bisa dibaca.
  if (!Array.isArray(rows)) return []
  // Satu entri per bahasa (kunci baku), sehingga "English" dan "Inggris" yang tercatat dua kali digabung.
  const byKey = new Map<string, LanguageFact>()
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    // `as Record<string, unknown>` = beri tahu TypeScript bahwa objek ini kamus dengan isi bebas, supaya `r.name` boleh dibaca.
    const r = raw as Record<string, unknown>
    const name = typeof r.name === 'string' ? r.name.trim() : ''
    if (!name) continue
    const key = languageKeyOf(name)
    // `known` = nama ini dikenal sebagai bahasa walau kategorinya bukan "language" (mis. kategori "Soft Skill").
    const known = ALIAS_TO_KEY.has(key)
    const category = typeof r.category === 'string' ? r.category : ''
    // Pakai baris bila kategorinya mengandung "lang" atau "bahasa" (flag i = abaikan besar kecil) ATAU nama dikenali.
    if (!/lang|bahasa/i.test(category) && !known) continue
    // Tingkat: angka dari `proficiency_level`; bila angka valid dan minimal 1, dibulatkan dan dibatasi paling tinggi 5.
    // Selain itu 3 (menengah).
    const n = Number(r.proficiency_level)
    const level = Number.isFinite(n) && n >= 1 ? Math.min(5, Math.round(n)) : 3
    // Simpan hanya tingkat tertinggi bila bahasa yang sama muncul beberapa kali.
    const prev = byKey.get(key)
    if (!prev || level > prev.level) byKey.set(key, { name, key, level })
  }
  return [...byKey.values()]
}

// LEVEL_LABEL_EN : label bahasa Inggris untuk tiap tingkat 1 sampai 5, dipasang di baris prompt. `Record<number, string>`
// = kamus dengan kunci angka dan nilai string.
const LEVEL_LABEL_EN: Record<number, string> = {
  5: 'native or fluent',
  4: 'fluent, professional proficiency',
  3: 'working proficiency (intermediate)',
  2: 'basic',
  1: 'basic (beginner)',
}

/**
 * languagePromptLines : baris prompt (bahasa Inggris) berisi daftar bahasa kandidat beserta tingkatnya, supaya model
 * menulis kemahiran persis sesuai profil. Contoh keluaran: "- English: 3 (working proficiency (intermediate))".
 * Parameter: `langs` (bisa null atau undefined). Nilai kembali: array string; array kosong bila tidak ada bahasa.
 * Efek samping: tidak ada. Dipakai oleh: generate-application/index.ts, backend ai-pipeline.service.ts dan extension-planner.ts.
 * Kalau diubah: bila skala di baris pertama diubah, model memakai skala lain daripada yang dipakai pemeriksa (REQUIRED_LEVEL).
 */
/** Baris prompt: daftar bahasa dengan tingkatnya. Kosong bila profil tidak punya bahasa. */
export function languagePromptLines(langs: LanguageFact[] | null | undefined): string[] {
  if (!langs || langs.length === 0) return []
  return [
    'Languages and proficiency (scale 1-5: 5 = native or fluent, 4 = fluent or professional, 3 = working or intermediate, 1-2 = basic):',
    ...langs.map((l) => `- ${l.name}: ${l.level} (${LEVEL_LABEL_EN[l.level] ?? 'working proficiency (intermediate)'})`),
  ]
}

// LangMatch : satu klaim kemahiran yang ditemukan di teks. `start` dan `end` = posisi karakter, `claim` = frasa
// kemahirannya, `cls` = kelas (native, fluent, working), `surfaces` = nama bahasa seperti tertulis di teks, `form` =
// 'after' (kata kemahiran sebelum bahasa) atau 'before' (bahasa sebelum kata kemahiran), `filler` = kata penghubung
// di antaranya (hanya untuk bentuk 'after').
interface LangMatch {
  start: number
  end: number
  claim: string
  cls: ClaimClass
  /** Nama bahasa seperti tertulis di teks. */
  surfaces: string[]
  form: 'after' | 'before'
  filler: string
}

/**
 * langMatches : menemukan semua klaim kemahiran bahasa di sebuah teks.
 * Parameter: `text`. Nilai kembali: array `LangMatch` terurut menurut posisi.
 * Langkah kerja:
 *   1. Cari bentuk "kata kemahiran sebelum bahasa" (LANG_AFTER_RE). Lewati bila 40 karakter sebelumnya mengandung
 *      negasi (NEGATION_RE) atau kata penghubung berupa kata benda non-kemampuan (NOT_A_SKILL_FILLER).
 *   2. Cari bentuk "bahasa sebelum kata kemahiran" (LANG_BEFORE_RE). Lewati bila rentangnya tumpang tindih dengan
 *      temuan langkah 1, atau bila ada negasi.
 *   3. Urutkan menurut posisi awal.
 * Efek samping: tidak ada. Kalau diubah: menghapus pemeriksaan tumpang tindih membuat satu klaim terhitung dua kali.
 */
function langMatches(text: string): LangMatch[] {
  const out: LangMatch[] = []
  // `surfacesOf` : memecah sebuah daftar bahasa menjadi nama-nama tunggalnya. `[...list.matchAll(LANG_ITEM_RE)]` =
  // spread mengubah iterator hasil `matchAll` menjadi array; `.map((m) => m[1])` mengambil grup tangkapan 1 (nama bahasa).
  const surfacesOf = (list: string): string[] => [...list.matchAll(LANG_ITEM_RE)].map((m) => m[1])
  // Bentuk 1. `matchAll` memberi semua kecocokan; `m[1]`, `m[2]`, `m[3]` = grup tangkapan LANG_AFTER_RE (kata kemahiran,
  // kata penghubung, daftar bahasa).
  for (const m of text.matchAll(LANG_AFTER_RE)) {
    // `m.index ?? 0`: posisi awal kecocokan (menurut tipe bisa undefined, maka dicadangkan 0).
    const start = m.index ?? 0
    // Ambil 40 karakter sebelum klaim; bila ada negasi atau aspirasi di situ ("not fluent", "learning to be fluent"), ini bukan klaim.
    if (NEGATION_RE.test(text.slice(Math.max(0, start - 40), start))) continue
    const filler = (m[2] ?? '').trim()
    // Kata penghubung yang menandakan topik lain ("fluent degree in English"): bukan klaim kemampuan.
    if (filler.split(/\s+/).some((w) => NOT_A_SKILL_FILLER.has(w.toLowerCase()))) continue
    out.push({ start, end: start + m[0].length, claim: m[1], cls: claimClass(m[1]), surfaces: surfacesOf(m[3]), form: 'after', filler })
  }
  // Bentuk 2: bahasa dulu, kata kemahiran kemudian (m[1] daftar bahasa, m[2] kata kemahiran).
  for (const m of text.matchAll(LANG_BEFORE_RE)) {
    const start = m.index ?? 0
    const end = start + m[0].length
    // Rentang yang bersinggungan dengan temuan bentuk 1 dilewati (dua interval [a,b) dan [c,d) bertumpang tindih bila a < d dan b > c).
    if (out.some((o) => start < o.end && end > o.start)) continue
    if (NEGATION_RE.test(text.slice(Math.max(0, start - 40), start))) continue
    out.push({ start, end, claim: m[2], cls: claimClass(m[2]), surfaces: surfacesOf(m[1]), form: 'before', filler: '' })
  }
  return out.sort((a, b) => a.start - b.start)
}

/**
 * levelOf : mengambil tingkat (1 sampai 5) sebuah bahasa dari daftar profil, atau `null` bila bahasa itu tidak terdaftar.
 * Parameter: `langs` = daftar LanguageFact; `surface` = nama bahasa seperti tertulis di teks. Efek samping: tidak ada.
 */
function levelOf(langs: LanguageFact[], surface: string): number | null {
  const key = languageKeyOf(surface)
  const f = langs.find((l) => l.key === key)
  return f ? f.level : null
}

/**
 * languageViolations : memeriksa SATU kalimat; setiap klaim kemahiran yang melebihi tingkat profil jadi pelanggaran.
 * Parameter: `sentence`, `langs` (daftar bahasa profil; boleh kosong). Nilai kembali: array `ClaimGuardViolation` bertipe `language_level`.
 * Langkah kerja: untuk setiap klaim (`langMatches`) dan setiap bahasa di dalamnya: 1) cari tingkat di profil;
 * 2) bandingkan dengan tingkat minimum untuk kelas klaim itu (REQUIRED_LEVEL); 3) bila tingkat profil kurang (atau
 * bahasanya tidak terdaftar), buat pelanggaran dengan pesan berbeda untuk "tidak ada di daftar bahasa" dan "melebihi tingkat".
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus pengecualian kelas 'working' untuk bahasa tak terdaftar membuat kalimat netral seperti
 * "comfortable working in English" ditandai walau English tidak ada di daftar.
 */
function languageViolations(sentence: string, langs: LanguageFact[]): ClaimGuardViolation[] {
  const out: ClaimGuardViolation[] = []
  for (const m of langMatches(sentence)) {
    for (const surface of m.surfaces) {
      // Kunci baku bahasa ("english") dan tingkatnya di profil (null bila tidak terdaftar).
      const key = languageKeyOf(surface)
      const level = levelOf(langs, surface)
      // `need` = tingkat minimum yang membenarkan klaim kelas ini (native 5, fluent 4, working 3).
      const need = REQUIRED_LEVEL[m.cls]
      // Klaim "working" untuk bahasa yang tidak terdaftar tidak ditandai (kalimat netral seperti "comfortable working in English").
      if (level === null && m.cls === 'working') continue
      // Tingkat profil sudah memenuhi klaim: aman, lanjut ke bahasa berikutnya.
      if (level !== null && level >= need) continue
      // Tingkat kurang, atau bahasa tidak terdaftar: catat pelanggaran. `code` berbentuk language:<kunci>:<kelas>, dan pesannya
      // berbeda untuk dua kasus itu ("tidak ada di daftar bahasa" dan "melebihi profilmu").
      out.push({
        kind: 'language_level',
        sentence,
        claim: sentence.slice(m.start, m.end).trim(),
        code: `language:${key}:${m.cls}`,
        message:
          level === null
            ? `Kemahiran bahasa "${m.claim} ${surface}" tidak punya dasar: ${surface} tidak ada di daftar bahasa profilmu.`
            : `Kemahiran bahasa "${m.claim}" untuk ${surface} melebihi profilmu (tingkat ${level} dari 5).`,
      })
    }
  }
  return out
}

// Tiga konstanta pembantu penulisan ulang kemahiran bahasa:
//   COPULA_BEFORE : dicocokkan pada 30 karakter sebelum klaim. Berhasil bila teksnya berakhir (`$`) dengan kata kerja
//     "to be" (am, are, is, be, being, was, were, saya, adalah, atau bentuk singkat 'm dan 're) diikuti spasi dan adverbia
//     opsional (also, both, quite, very, highly, extremely, really, sangat, juga, cukup), ATAU dengan awal kalimat
//     (`^`, atau sesudah . ! ? plus spasi, atau sesudah baris baru). Artinya klaim itu berbentuk "I am fluent in ..."
//     atau "Fluent in ..." di awal kalimat: aman ditulis ulang. Klaim seperti "He speaks fluent English" tidak diubah.
//   REWRITE_FILLER : kata penghubung yang diizinkan antara kata kemahiran dan nama bahasa untuk ditulis ulang (kosong, in, of, at, with, dalam, berbahasa, bahasa, secara).
//   NOUN_AFTER : bila teks tepat sesudah klaim berupa kata benda seperti speaker, language, communicator, writing, skills,
//     penutur, kemampuan, klaim itu menerangkan kata benda tersebut, bukan orangnya, jadi dibiarkan.
const COPULA_BEFORE = /(?:(?:\b(?:am|are|is|be|being|was|were|saya|adalah)|['’](?:m|re))\s+(?:(?:also|both|quite|very|highly|extremely|really|sangat|juga|cukup)\s+)*|(?:^|[.!?]\s+|\n\s*))$/i
const REWRITE_FILLER = new Set(['', 'in', 'of', 'at', 'with', 'dalam', 'berbahasa', 'bahasa', 'secara'])
const NOUN_AFTER = /^\s*(?:speaker|speakers|speaking|language|languages|communicator|communication|writer|writing|skills?|penutur|kemampuan)\b/i

/**
 * rewritePhrase : frasa pengganti klaim sesuai tingkat sebenarnya. Level 4 atau lebih: "fluent in" (Indonesia:
 * "fasih berbahasa"); level 3: "comfortable working in" ("nyaman bekerja dalam bahasa"); di bawahnya: "familiar with basic"
 * ("memahami dasar bahasa"). Parameter: `level`, `idText` (true bila teks berbahasa Indonesia).
 */
function rewritePhrase(level: number, idText: boolean): string {
  if (idText) return level >= 4 ? 'fasih berbahasa' : level === 3 ? 'nyaman bekerja dalam bahasa' : 'memahami dasar bahasa'
  return level >= 4 ? 'fluent in' : level === 3 ? 'comfortable working in' : 'familiar with basic'
}

// joinList : menyambung daftar nama menjadi frasa: "A", "A and B", "A, B and C" (atau "dan" untuk teks Indonesia). `items.slice(0, -1)` = semua kecuali yang terakhir.
const joinList = (items: string[], idText: boolean): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${idText ? 'dan' : 'and'} ${items[items.length - 1]}`

/**
 * rewriteLanguageOverclaims : menulis ulang klaim kemahiran yang melebihi profil, HANYA untuk bentuk sederhana.
 * Contoh: "I am fluent in English and Indonesian" (English tingkat 3, Indonesian tingkat 5) menjadi "I am fluent in
 * Indonesian and comfortable working in English".
 *
 * Parameter: `text` = teks model; `langs` = bahasa profil (null berarti dilewati).
 * Nilai kembali: `{ text, changed }` = teks hasil dan apakah ada yang diubah.
 * Langkah kerja:
 *   1. Ambil klaim bentuk 'after' saja, dibalik urutannya (`reverse`) supaya mengganti dari belakang tidak menggeser posisi klaim di depannya.
 *   2. Lewati klaim bila: ada bahasa yang tidak terdaftar; semua bahasa sudah cukup tingkatnya; kata penghubung tidak
 *      termasuk REWRITE_FILLER; teks sebelumnya bukan bentuk "kopula" (COPULA_BEFORE); atau sesudahnya kata benda (NOUN_AFTER).
 *   3. Kelompokkan bahasa menurut frasa penggantinya, urutkan kelompok dari tingkat tertinggi, susun klausa baru.
 *   4. Bila di awal kalimat, huruf pertama dibuat kapital. Gantikan teks lama dengan klausa baru.
 * Bentuk lain atau bahasa yang tidak terdaftar sengaja dibiarkan; pemanggil menolaknya lewat `findClaimGuardViolations`.
 * Efek samping: tidak ada (teks baru dikembalikan). Dipakai oleh: `applyClaimGuards`.
 * Kalau diubah: menghapus `.reverse()` membuat posisi klaim berikutnya bergeser setelah penggantian pertama, jadi
 * teks bisa rusak bila satu teks memuat dua klaim.
 */
/**
 * Tulis ulang klaim kemahiran yang melebihi profil, hanya untuk bentuk sederhana "<kopula> fluent in X and Y" ("I am fluent
 * in English and Indonesian" menjadi "I am fluent in Indonesian and comfortable working in English"). Bentuk lain, atau bahasa
 * yang tidak terdaftar, dibiarkan: pemanggil menolaknya lewat `findClaimGuardViolations`.
 */
export function rewriteLanguageOverclaims(text: string, langs: LanguageFact[] | null | undefined): { text: string; changed: boolean } {
  // Tidak ada data bahasa atau teks kosong: kembalikan apa adanya.
  if (!langs || !text) return { text, changed: false }
  let out = text
  let changed = false
  // `filter` menyisakan bentuk 'after'; `reverse()` membalik urutan supaya penggantian dilakukan dari posisi paling akhir.
  const matches = langMatches(text).filter((m) => m.form === 'after').reverse()
  for (const m of matches) {
    // Tingkat profil tiap bahasa yang diklaim (null bila tidak terdaftar).
    const levels = m.surfaces.map((s) => levelOf(langs, s))
    // Ada bahasa yang tidak terdaftar: tidak ditulis ulang (pemanggil akan menolaknya).
    if (levels.some((l) => l === null)) continue
    // Tidak ada bahasa yang kurang dari tingkat yang dituntut klaim: tidak ada yang perlu diperbaiki. `(l as number)` =
    // type assertion (TypeScript diberi tahu bahwa nilainya pasti angka; null sudah disaring di baris sebelumnya).
    if (!levels.some((l) => (l as number) < REQUIRED_LEVEL[m.cls])) continue
    // Hanya bentuk sederhana yang aman ditulis ulang (kata penghubung kosong, in, of, dan sebagainya).
    if (!REWRITE_FILLER.has(m.filler.toLowerCase())) continue
    // Teks sebelum klaim harus berbentuk "I am ..." atau awal kalimat (lihat COPULA_BEFORE).
    if (!COPULA_BEFORE.test(text.slice(Math.max(0, m.start - 30), m.start))) continue
    // Bila klaim menerangkan kata benda sesudahnya ("fluent in English speakers"), jangan diubah.
    if (NOUN_AFTER.test(text.slice(m.end, m.end + 20))) continue
    const idText = ID_CLAIM_RE.test(m.claim)
    // Mengelompokkan bahasa menurut frasa pengganti. `Map<string, { names: string[]; top: number }>` = kamus dengan kunci
    // frasa dan nilai objek berisi daftar nama bahasa dan tingkat tertinggi di kelompok itu (`top`).
    // Kelompok per frasa, yang tingkatnya paling tinggi lebih dulu.
    const groups = new Map<string, { names: string[]; top: number }>()
    // `forEach((surface, i)`: `i` = nomor urut, dipakai untuk mengambil tingkat bahasa yang sama di `levels`.
    m.surfaces.forEach((surface, i) => {
      const level = levels[i] as number
      const phrase = rewritePhrase(level, idText)
      // Untuk teks Indonesia, awalan "bahasa " dibuang dari nama (frasa pengganti sudah memuat kata "bahasa").
      const name = idText ? surface.replace(/^bahasa\s+/i, '') : surface
      const g = groups.get(phrase) ?? { names: [], top: 0 }
      // Spread `[...g.names, name]` membuat array baru (tidak mengubah yang lama); `Math.max` menyimpan tingkat tertinggi.
      groups.set(phrase, { names: [...g.names, name], top: Math.max(g.top, level) })
    })
    // Menyusun klausa akhir: kelompok diurutkan dari tingkat tertinggi (`sort` dengan pembanding), tiap kelompok menjadi
    // "<frasa> <nama-nama bahasa>", lalu disambung dengan `joinList`.
    let clause = joinList(
      [...groups].sort((a, b) => b[1].top - a[1].top).map(([phrase, g]) => `${phrase} ${joinList(g.names, idText)}`),
      idText
    )
    // Awal kalimat: huruf pertama kapital.
    // Pola `(?:^|[.!?]\s+|\n\s*)$` pada 6 karakter sebelum klaim: bila klaim berada di awal kalimat (awal string, sesudah . ! ? dan spasi, atau sesudah baris baru), huruf pertama klausa dikapitalkan.
    if (/(?:^|[.!?]\s+|\n\s*)$/.test(text.slice(Math.max(0, m.start - 6), m.start)) || m.start === 0) clause = clause.charAt(0).toUpperCase() + clause.slice(1)
    // Ganti teks dari `m.start` sampai `m.end` dengan klausa baru; bagian sebelum dan sesudahnya dipertahankan.
    out = `${out.slice(0, m.start)}${clause}${out.slice(m.end)}`
    changed = true
  }
  return { text: out, changed }
}

// ───────────────────────────────────────────────────────────── 2. tahun penghargaan dan publikasi

// YEAR_RE = pola pencari tahun empat digit. Bagian polanya:
//   \b          batas kata, jadi "12026" atau "2026a" tidak dianggap tahun
//   (?:19|20)   dua digit awal harus 19 atau 20 (tahun 1900 sampai 2099); (?: ) = grup yang tidak ditangkap
//   \d{2}       dua digit sembarang sesudahnya
//   \b          batas kata lagi di ujung
// Flag g (global) = cari semua kemunculan, bukan hanya yang pertama. Objek regex berflag g punya state internal
// (lastIndex), jadi di file ini ia hanya dipakai lewat `String.match`, `String.replace`, dan `matchAll`, yang aman
// dipakai berulang. Kalau suatu hari dipakai lewat `.test()` atau `.exec()`, hasilnya bisa bergantian benar dan salah.
const YEAR_RE = /\b(?:19|20)\d{2}\b/g

/**
 * canonicalAchievementYear : menentukan SATU tahun yang paling dapat dipercaya untuk satu baris tabel `achievements`
 * (penghargaan, lomba, publikasi).
 *
 * Latar masalah (BL-025): kolom `achievement_date` sering berisi tanggal tebakan (mis. 2025-01-01 karena pengguna
 * hanya mengisi tahun), sedangkan tahun asli acara tertulis di judul atau deskripsi. Bila tanggal tebakan dipakai,
 * surat menulis "ICIC-APTIKOM, 2025" padahal makalahnya ICIC-APTIKOM 2026.
 *
 * Parameter: `row` = satu baris tabel `achievements`. Tipenya longgar: semua field boleh ada atau tidak, dan
 * `unknown` berarti tipe isinya belum pasti sehingga kode wajib memeriksa sendiri dengan `typeof`.
 * Nilai kembali: string tahun empat digit ("2026"), atau string kosong "" bila tidak ada tahun sama sekali.
 *
 * Langkah (urutan prioritas, yang pertama cocok menang):
 *   1. Hitung `dateYear` = empat digit pertama `achievement_date` (dipakai sebagai cadangan terakhir).
 *   2. Kumpulkan tahun unik di judul. Bila tepat satu ("Hackathon 2026"), pakai itu.
 *   3. Bila ada nama penyelenggara (`issuer`, minimal 3 karakter) dan deskripsi, cari pola "<penyelenggara> <tahun>"
 *      di deskripsi dan pakai tahun itu.
 *   4. Selain itu, pakai `dateYear`.
 *
 * Kasus tepi: judul yang memuat dua tahun berbeda ("2025/2026") dianggap ambigu dan turun ke langkah 3; nilai
 * `achievement_date` yang bukan string (null, angka) dianggap kosong.
 * Efek samping: tidak ada (fungsi murni, tidak menulis DB dan tidak memanggil API).
 * Dipakai oleh: `withCanonicalAchievementYears` dan `achievementYearFacts` di file ini.
 * Kalau diubah: memindahkan langkah 4 ke atas membuat tanggal tebakan menang lagi, sehingga bug BL-025 kambuh.
 * Menghapus langkah 3 membuat tahun di deskripsi diabaikan (kasus "ICIC-APTIKOM 2026" di deskripsi, tanggal 2025-01-01).
 */
/**
 * Tahun yang dipakai untuk satu penghargaan atau publikasi. Urutan: satu tahun di judul ("Hackathon 2026"), tahun di
 * deskripsi tepat di samping nama penyelenggara ("ICIC-APTIKOM 2026 (8 to 9 Oct 2026)"), lalu tahun `achievement_date`.
 * Tanggal isian 1 Januari sering hanya tahun tebakan, sedangkan deskripsi memuat tahun acara yang sebenarnya (BL-025).
 */
export function canonicalAchievementYear(row: { title?: unknown; issuer?: unknown; description?: unknown; achievement_date?: unknown }): string {
  // `/^(\d{4})/` = empat digit di AWAL string (^); tanda kurung membuat grup tangkapan nomor 1. `.exec(...)` mengembalikan
  // array hasil atau null. `?.[1]` = optional chaining: bila hasilnya null, seluruh ekspresi jadi undefined (tidak error);
  // bila ada, ambil grup 1. `?? ''` = nullish coalescing: bila hasilnya undefined atau null, pakai string kosong.
  const dateYear = /^(\d{4})/.exec(typeof row.achievement_date === 'string' ? row.achievement_date : '')?.[1] ?? ''
  // `.match(YEAR_RE)` (flag g) mengembalikan array semua tahun di judul, atau null bila tidak ada; `?? []` mengganti null
  // dengan array kosong. `new Set(...)` membuang duplikat ("2026 ... 2026" menjadi satu), lalu `[...set]` (spread)
  // mengubahnya kembali menjadi array biasa.
  const titleYears = [...new Set(String(row.title ?? '').match(YEAR_RE) ?? [])]
  // Tepat satu tahun berbeda di judul: itu tahun acaranya, tanggal isian diabaikan.
  if (titleYears.length === 1) return titleYears[0]
  const issuer = typeof row.issuer === 'string' ? row.issuer.trim() : ''
  const description = typeof row.description === 'string' ? row.description : ''
  // Penyelenggara minimal 3 karakter supaya singkatan yang sangat pendek tidak mencocokkan sembarang teks.
  if (issuer.length >= 3 && description) {
    // Pola dibangun dari teks penyelenggara. `esc` menambah backslash di depan karakter khusus regex (mirip preg_quote di
    // PHP) supaya "ICIC-APTIKOM" atau "A.B" dibaca apa adanya. Bagian polanya, dari kiri ke kanan:
    //   <penyelenggara>   teks penyelenggara persis seperti di profil
    //   \s*               nol atau lebih spasi
    //   [\s,(:-]          SATU karakter pemisah: spasi, koma, kurung buka, titik dua, atau tanda hubung (hubung di ujung
    //                     kelas karakter berarti hubung biasa, bukan rentang)
    //   \s*               spasi lagi (boleh kosong)
    //   ((?:19|20)\d{2})  grup tangkapan 1 = tahun 1900 sampai 2099
    //   \b                batas kata
    // Flag i = tidak membedakan huruf besar kecil. Contoh: "ICIC-APTIKOM 2026 (8 to 9 Oct 2026)" menghasilkan 2026.
    // Pemisah wajib tepat satu karakter, tetapi `\s*` di depannya bersifat serakah. Mesin regex lalu mundur satu langkah
    // (backtracking) supaya spasi tunggal tetap terbaca sebagai pemisah.
    const m = new RegExp(`${esc(issuer)}\\s*[\\s,(:-]\\s*((?:19|20)\\d{2})\\b`, 'i').exec(description)
    // Bila ketemu, tahun dari deskripsi dipakai. Bila tidak, lanjut ke cadangan terakhir di bawah.
    if (m) return m[1]
  }
  // Cadangan terakhir: tahun dari `achievement_date` (bisa "" bila tanggalnya juga kosong).
  return dateYear
}

/**
 * withCanonicalAchievementYears : membuat SALINAN daftar baris penghargaan yang tahun di `achievement_date`-nya sudah
 * diganti dengan tahun kanonik (hasil `canonicalAchievementYear`).
 *
 * Kenapa perlu: `buildAchievementLines` di profile-context.ts mengambil tahun dari AWAL `achievement_date` dan tidak
 * tahu aturan "tahun di judul atau deskripsi lebih tepercaya". Maka baris diperbaiki dulu sebelum diserahkan padanya.
 *
 * Generic `<T>`: fungsi menerima tipe apa saja lalu mengembalikan tipe yang sama persis. Di runtime isinya array
 * baris; TypeScript hanya diyakinkan lewat `as unknown as T` (cast ganda, "percayalah, tipenya sama").
 *
 * Parameter: `rows` = hasil query tabel achievements (biasanya array objek).
 * Nilai kembali: array baru, atau `rows` apa adanya bila bukan array.
 * Langkah kerja:
 *   1. Bukan array: kembalikan apa adanya.
 *   2. Untuk tiap baris objek, hitung tahun kanonik.
 *   3. Bila tahun kosong atau tanggal sudah diawali tahun itu, baris dikembalikan tanpa disalin.
 *   4. Selain itu buat objek baru `{ ...r, achievement_date: <tahun><sisa tanggal lama> }`. Sisa = karakter sesudah
 *      empat digit pertama ("-03-15"); bila tanggal lama hanya tahun atau kosong, dipakai "-01-01".
 * Efek samping: tidak ada. Baris asli tidak diubah karena spread (`...r`) membuat salinan dangkal.
 * Dipakai oleh: generate-application/index.ts (sebelum `buildAchievementLines`) dan di backend oleh
 * ai-pipeline.service.ts, approval-answers.service.ts, dan extension-planner.ts.
 * Kalau diubah: menghapus pemeriksaan `date.startsWith(year)` membuat semua baris disalin ulang (hasil tetap benar
 * tetapi boros); menghapus fungsi ini membuat tahun tebakan kembali masuk ke prompt (bug BL-025).
 */
/**
 * Salinan baris penghargaan dengan `achievement_date` yang tahunnya sudah dikoreksi, untuk `buildAchievementLines`
 * (profile-context.ts mengambil tahun dari awal tanggal). Baris berbentuk teks dan baris yang tahunnya sudah benar
 * dikembalikan apa adanya.
 */
export function withCanonicalAchievementYears<T>(rows: T): T {
  if (!Array.isArray(rows)) return rows
  // `map` membuat array baru berisi hasil fungsi untuk tiap elemen; elemen yang tidak perlu diubah dikembalikan sama.
  return rows.map((raw) => {
    if (!raw || typeof raw !== 'object') return raw
    // `as Record<string, unknown>` = beri tahu TypeScript bahwa objek ini kamus berkunci string dengan isi bebas.
    const r = raw as Record<string, unknown>
    const year = canonicalAchievementYear(r)
    const date = typeof r.achievement_date === 'string' ? r.achievement_date : ''
    // Tidak ada tahun, atau tanggal sudah benar: kembalikan baris asli.
    if (!year || date.startsWith(year)) return raw
    // Spread `...r` menyalin semua field lama, lalu `achievement_date` ditimpa dengan tahun kanonik + sisa tanggal lama.
    return { ...r, achievement_date: `${year}${date.length > 4 ? date.slice(4) : '-01-01'}` }
  }) as unknown as T
}

/**
 * achievementYearFacts : mengubah baris tabel `achievements` menjadi daftar `AchievementYearFact` (judul, tahun
 * kanonik, dan "kunci" frasa yang dipakai untuk mengenali penghargaan itu di teks surat).
 *
 * Kunci dibuat dari dua sumber, keduanya sudah dinormalkan oleh `norm` (huruf kecil, tanpa tanda baca):
 *   - nama penyelenggara (`issuer`), hanya bila minimal 4 karakter ("icic aptikom");
 *   - judul tanpa angka tahun (`bareTitle`), hanya bila minimal 2 kata dan minimal 10 karakter, supaya judul pendek
 *     seperti "Juara 1" tidak mencocokkan banyak kalimat.
 * Baris tanpa judul, tanpa tahun kanonik, atau tanpa satu pun kunci dilewati.
 *
 * Parameter: `rows` = hasil query achievements (unknown, diperiksa sendiri). Nilai kembali: array fakta (bisa kosong).
 * Efek samping: tidak ada. Dipakai oleh: `buildClaimFacts` di file ini.
 * Kalau diubah: menurunkan batas 4 karakter membuat penyelenggara pendek (mis. "ACM") ikut dicocokkan di teks dan
 * lebih sering memicu salah tangkap; menaikkannya membuat penghargaan dari penyelenggara pendek tidak terjaga.
 */
/** Fakta tahun per penghargaan, untuk `findClaimGuardViolations`. Penyelenggara yang pendek (kurang dari 4 huruf) tidak jadi kunci. */
export function achievementYearFacts(rows: unknown): AchievementYearFact[] {
  if (!Array.isArray(rows)) return []
  const out: AchievementYearFact[] = []
  for (const raw of rows) {
    // Baris yang bukan objek (null, string, angka) dilewati.
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const title = typeof r.title === 'string' ? r.title.trim() : ''
    if (!title) continue
    // Tanpa tahun kanonik tidak ada yang bisa dibandingkan, jadi baris ini tidak ikut dijaga.
    const year = canonicalAchievementYear(r)
    if (!year) continue
    // Set = kumpulan tanpa duplikat; `<string>` = generic, artinya isinya string.
    const keys = new Set<string>()
    // `norm` mengubah "ICIC-APTIKOM" menjadi "icic aptikom". `String(x ?? '')` aman untuk nilai null atau undefined.
    const issuer = norm(String(r.issuer ?? ''))
    if (issuer.length >= 4) keys.add(issuer)
    // Tahun dibuang dari judul (diganti spasi) sebelum dinormalkan, supaya "ICIC-APTIKOM Conference 2025" dan versi 2026
    // memakai kunci yang sama, yaitu "icic aptikom conference".
    const bareTitle = norm(title.replace(YEAR_RE, ' '))
    // Syarat judul layak jadi kunci: minimal dua kata DAN minimal 10 karakter.
    if (bareTitle.split(' ').length >= 2 && bareTitle.length >= 10) keys.add(bareTitle)
    if (keys.size > 0) out.push({ title, year, keys: [...keys] })
  }
  return out
}

// KeyHit = satu "kena": salah satu kunci milik `fact` ditemukan di teks pada posisi [start, end). Posisi adalah indeks
// karakter di string `flat` yang dibuat `achievementViolations` (bukan di kalimat asli).
interface KeyHit { fact: AchievementYearFact; start: number; end: number }

/**
 * achievementViolations : memeriksa SATU kalimat. Bila di dekat nama sebuah penghargaan tertulis tahun yang berbeda
 * dari tahun di profil, laporkan sebagai pelanggaran (kasus BL-025).
 *
 * Parameter: `sentence` = satu kalimat; `facts` = hasil `achievementYearFacts`.
 * Nilai kembali: array `ClaimGuardViolation` bertipe `achievement_year` (kosong bila aman).
 *
 * Langkah kerja:
 *   1. Ubah kalimat menjadi `flat`: huruf kecil, setiap karakter non-huruf non-angka menjadi satu spasi (satu
 *      karakter menjadi satu spasi, jadi posisi karakter tidak bergeser), diberi spasi pengaman di kedua ujung.
 *   2. Untuk tiap kunci tiap fakta, cari semua kemunculannya di `flat` (dengan batas kata) dan simpan posisinya (`hits`).
 *   3. Buang kunci yang "tertelan" kunci lain yang lebih panjang di posisi yang sama (`specific`).
 *   4. Untuk tiap tahun di kalimat, cari kunci terdekat. Kunci SEBELUM tahun (jarak paling jauh 30 karakter) diutamakan;
 *      kunci SESUDAH tahun (paling jauh 12 karakter) diberi penalti +1000 supaya kalah dari kunci sebelumnya.
 *   5. Kunci yang berada di antara kunci terdekat dan tahun mengambil alih tahun itu (kunci jauh dibuang).
 *   6. Bila salah satu fakta pada jarak terdekat punya tahun yang sama dengan yang tertulis, aman. Bila tidak, lapor.
 *
 * Kasus tepi: tahun yang tidak berdekatan dengan kunci mana pun diabaikan (bisa tahun lain seperti tahun kuliah);
 * pelanggaran yang kodenya sama dalam satu kalimat hanya dilaporkan sekali (`seen`).
 * Efek samping: tidak ada.
 * Kalau diubah: menaikkan batas 30 karakter membuat tahun yang jauh dari nama penghargaan ikut dihukum (lebih banyak
 * salah tangkap); menurunkannya membuat salah tahun yang agak jauh lolos.
 */
function achievementViolations(sentence: string, facts: AchievementYearFact[]): ClaimGuardViolation[] {
  // Teks dinormalkan dengan posisi: tanda baca menjadi spasi, jadi "ICIC-APTIKOM" dan "icic aptikom" sama.
  // `normalize('NFKC')` menyamakan bentuk huruf Unicode (huruf lebar penuh menjadi biasa). Regex `[^\p{L}\p{N}]`: kelas
  // karakter terbalik (^) = SEMUA karakter yang bukan huruf (\p{L}, huruf bahasa apa pun) dan bukan angka (\p{N}); flag u
  // wajib untuk \p. Tanpa tanda + di belakang, jadi satu karakter diganti satu spasi dan posisi tetap sejajar. Spasi di
  // kedua ujung template string membuat pemeriksaan batas kata di awal dan akhir kalimat konsisten.
  const flat = ` ${sentence.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ' ')} `
  // `hits` mengumpulkan semua posisi kunci yang ditemukan, lintas semua fakta.
  const hits: KeyHit[] = []
  for (const fact of facts) {
    for (const key of fact.keys) {
      // Pola dibangun dari kunci (bagian demi bagian):
      //   (?<![\p{L}\p{N}])   lookbehind negatif: karakter SEBELUM kunci tidak boleh huruf atau angka
      //   esc(key) dengan tiap spasi diganti \s+   kunci itu sendiri; spasi di kunci cocok dengan satu atau lebih spasi
      //   (?![\p{L}\p{N}])    lookahead negatif: karakter SESUDAH kunci juga bukan huruf atau angka
      // Akibatnya "aptikom" tidak cocok di "aptikomx". Flag g = semua kemunculan, u = mode Unicode (wajib untuk \p).
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc(key).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}])`, 'gu')
      // `matchAll` mengembalikan iterator semua hasil. `m.index` = posisi awal (bisa undefined menurut tipe, maka `?? 0`),
      // posisi akhir = awal + panjang teks yang cocok.
      for (const m of flat.matchAll(re)) hits.push({ fact, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length })
    }
  }
  if (hits.length === 0) return []
  // Tulisan "specific" = hit yang BUKAN bagian dari hit lain yang lebih panjang. Syarat sebuah hit `h` disingkirkan:
  // ada hit lain `o` (bukan dirinya sendiri) yang mencakup seluruh rentang `h` dan lebih panjang darinya.
  // Kunci yang ada di dalam kunci lain pada posisi yang sama kalah ("aptikom" di dalam "icic aptikom").
  const specific = hits.filter((h) => !hits.some((o) => o !== h && o.start <= h.start && o.end >= h.end && (o.end - o.start) > (h.end - h.start)))
  const out: ClaimGuardViolation[] = []
  const seen = new Set<string>()
  // `ym` (year match) = tiap tahun yang ditemukan di kalimat; `ys` dan `ye` = posisi awal dan akhirnya di `flat`.
  for (const ym of flat.matchAll(YEAR_RE)) {
    const ys = ym.index ?? 0
    const ye = ys + ym[0].length
    // near(h) : jarak antara kunci `h` dan tahun ini, atau null bila terlalu jauh. Tipe kembalian `number | null` = union.
    const near = (h: KeyHit): number | null => {
      if (h.end <= ys && ys - h.end <= 30) return ys - h.end
      if (h.start >= ye && h.start - ye <= 12) return h.start - ye + 1000
      return null
    }
    // Rantai pemrosesan: (1) setiap kunci diberi jaraknya; (2) filter dengan type predicate `c is { h: KeyHit; d: number }`
    // = sesudah filter, TypeScript tahu `d` pasti angka, bukan null; (3) buang kandidat yang terhalang kunci lain yang
    // berada di antara kunci itu dan tahun; (4) urutkan dari jarak terkecil.
    const candidates = specific
      .map((h) => ({ h, d: near(h) }))
      .filter((c): c is { h: KeyHit; d: number } => c.d !== null)
      // Tahun milik kunci terdekat; kunci lain di antara kunci itu dan tahun mengambil tahunnya.
      .filter((c) => !specific.some((o) => o !== c.h && o.start >= c.h.end && o.end <= ys))
      .sort((a, b) => a.d - b.d)
    // Tidak ada kunci penghargaan di dekat tahun ini: tahun ini tidak dikaitkan dengan penghargaan mana pun.
    if (candidates.length === 0) continue
    // `best` = jarak terkecil; `group` = semua kunci dengan jarak persis sama (mis. dua penghargaan memakai kunci yang sama).
    const best = candidates[0].d
    const group = candidates.filter((c) => c.d === best).map((c) => c.h)
    // Tahun yang tertulis sama dengan tahun salah satu fakta pada posisi itu: benar, lanjut ke tahun berikutnya.
    if (group.some((h) => h.fact.year === ym[0])) continue
    const fact = group[0].fact
    // Kode unik per pelanggaran, mis. `achievement_year:icic aptikom:2025` (kunci pertama fakta + tahun yang salah).
    const code = `achievement_year:${fact.keys[0]}:${ym[0]}`
    // Bila kombinasi yang sama sudah dilaporkan di kalimat ini, jangan lapor dua kali.
    if (seen.has(code)) continue
    seen.add(code)
    out.push({
      kind: 'achievement_year',
      sentence,
      claim: `${fact.title} ${ym[0]}`,
      code,
      message: `Tahun "${ym[0]}" untuk "${fact.title}" tidak sesuai profilmu (${fact.year}).`,
    })
  }
  return out
}

// ───────────────────────────────────────────────────────────── 3. IPK dan pernyataan "tidak ada di profil"

/**
 * gpaFactsFromRows : mengambil IPK dari baris tabel `education` menjadi daftar `GpaFact` { value, scale }.
 *
 * Kolom yang dibaca: `gpa` (angka atau teks; koma desimal "3,79" diterima) dan `max_gpa` (skala, bawaan 4).
 * Baris dilewati bila gpa null, undefined, kosong, bukan angka, atau kurang dari atau sama dengan 0.
 * Parameter: `rows` (unknown). Nilai kembali: array GpaFact (bisa kosong). Efek samping: tidak ada.
 * Dipakai oleh: `educationPromptLines` dan `buildClaimFacts`.
 * Kalau diubah: bila skala bawaan 4 diganti, IPK tanpa `max_gpa` ikut berpindah skala di baris prompt
 * ("GPA 3.79/4.00" pada `educationPromptLines`).
 */
export function gpaFactsFromRows(rows: unknown): GpaFact[] {
  if (!Array.isArray(rows)) return []
  const out: GpaFact[] = []
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    // Koma desimal Indonesia ("3,79") diubah ke titik supaya `Number()` bisa membacanya. `Number('abc')` menghasilkan NaN.
    const value = Number(String(r.gpa ?? '').replace(',', '.'))
    // Lewati: nilai kosong (null, undefined, string kosong), bukan angka (NaN), atau nol atau negatif.
    if (r.gpa === null || r.gpa === undefined || String(r.gpa).trim() === '' || !Number.isFinite(value) || value <= 0) continue
    // Skala (mis. 4.00 atau 5.00) dari `max_gpa`; bila tidak valid dipakai 4.
    const scale = Number(r.max_gpa)
    out.push({ value, scale: Number.isFinite(scale) && scale > 0 ? scale : 4 })
  }
  return out
}

/**
 * educationPromptLines : menyusun baris teks (bahasa Inggris, untuk prompt model) dari baris tabel `education`:
 * gelar, bidang, kampus, rentang tahun, status "currently studying", dan IPK. Tujuannya supaya model tidak
 * menyebut IPK atau status mahasiswa sebagai "tidak ada di profil" (kasus UAT-025).
 *
 * Parameter: `rows` (unknown). Nilai kembali: array string, satu baris per entri pendidikan, paling banyak tiga;
 * array kosong bila `rows` bukan array atau tidak ada entri valid.
 * Contoh keluaran: "- B.Sc. in Information Systems, UKDW, 2022 to present, currently studying, GPA 3.79/4.00".
 * Kasus tepi: entri tanpa gelar dan tanpa kampus dilewati; `end_year` kosong atau `is_current` true dianggap masih studi.
 * Efek samping: tidak ada. Dipakai oleh: generate-application/index.ts dan, di backend, approval-answers.service.ts.
 * Kalau diubah: menghapus `rows.slice(0, 3)` membuat prompt memuat semua riwayat pendidikan (lebih panjang);
 * menghapus bagian 'currently studying' membuat model bisa menulis seolah kandidat sudah lulus.
 */
/** Baris prompt pendidikan (paling banyak tiga), memuat IPK dan status studi supaya model tidak menyebutnya "tidak ada". */
// STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/uat064-claim-guards.test.ts, tests/integration/uat064-claims.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
export function educationPromptLines(rows: unknown): string[] {
  if (!Array.isArray(rows)) return []
  const lines: string[] = []
  // `rows.slice(0, 3)` = hanya tiga entri pertama supaya prompt tetap pendek.
  for (const raw of rows.slice(0, 3)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    // `clean` = fungsi kecil yang merapikan string (spasi berulang menjadi satu, ujung dipangkas). Nilai yang bukan string
    // menjadi string kosong.
    const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
    const degree = clean(r.degree)
    const field = clean(r.field_of_study)
    const school = clean(r.institution)
    if (!degree && !school) continue
    const start = r.start_year ? String(r.start_year) : ''
    // Tahun akhir: kata "present" bila masih studi (is_current === true), selain itu `end_year` atau kosong.
    const end = r.is_current === true ? 'present' : r.end_year ? String(r.end_year) : ''
    // Memakai ulang `gpaFactsFromRows` untuk satu baris: dibungkus array `[r]`, lalu diambil elemen pertama
    // (undefined bila baris ini tidak punya IPK).
    const gpa = gpaFactsFromRows([r])[0]
    // Setiap elemen adalah string atau string kosong. `field && ...` menghasilkan "" bila `field` kosong. Sesudah itu
    // `.filter(Boolean)` membuang semua string kosong, jadi hanya bagian yang ada yang disambung dengan koma. Elemen
    // 'currently studying' muncul bila `is_current === true` atau `r.end_year == null` (dua sama dengan bernilai true untuk
    // null DAN undefined, jadi tahun akhir yang belum diisi dianggap masih kuliah).
    const parts = [
      [degree, field && `in ${field}`].filter(Boolean).join(' '),
      school,
      start || end ? `${start || '?'} to ${end || '?'}` : '',
      r.is_current === true || r.end_year == null ? 'currently studying' : '',
      gpa ? `GPA ${gpa.value.toFixed(2)}/${gpa.scale.toFixed(2)}` : '',
    ].filter(Boolean)
    lines.push(`- ${parts.join(', ')}`)
  }
  return lines
}

// Pola IPK atau GPA, dirakit dari potongan string supaya terbaca:
//   GPA_KEY   = daftar kata yang berarti IPK, dipisah tanda | (artinya "atau"): ipk, gpa, cgpa, ip kumulatif,
//               indeks prestasi (kumulatif), grade point average, cumulative grade point average. `\s+` = satu
//               atau lebih spasi; `(?:\s+kumulatif)?` = bagian opsional.
//   GPA_NUM   = bentuk angka IPK: `\d{1,2}` (satu atau dua digit) lalu pecahan WAJIB `[.,]\d{1,2}` (titik atau
//               koma, satu atau dua digit). Jadi "3.25", "3,79", "4.0" cocok, tetapi "4" saja tidak.
//   GPA_AFTER_RE  = kata IPK dulu, angka kemudian. `\b(?:KEY)\b` = kata kunci utuh. `([^\d\n]{0,24}?)` = grup 1,
//               sampai 24 karakter selain angka dan baris baru (mis. " sebesar ", ": "); tanda tanya di ujungnya
//               membuatnya lazy (ambil sesedikit mungkin). `(NUM)` = grup 2, angkanya. `(?!\d)` = sesudah angka
//               tidak boleh ada digit lagi. Contoh cocok: "IPK saya 3.79", "GPA of 3.25".
//   GPA_BEFORE_RE = angka dulu, kata IPK kemudian. `(?<![\d.,])` = angka tidak boleh didahului digit, titik, atau
//               koma (agar "13.25" tidak terbaca "3.25"). `(NUM)` = grup 1. Lalu opsional penyebut skala
//               `(?:\s*(?:/|dari|out of)\s*\d(?:[.,]\d+)?)?` ("/4.00", " dari 4", " out of 4"), lalu `\s*(?:KEY)\b`.
//               Contoh cocok: "3.79/4.00 GPA", "3,5 IPK".
//   Flag: g (semua kemunculan), i (abaikan huruf besar kecil), u (mode Unicode).
// REQUIREMENT_BEFORE dan REQUIREMENT_AFTER = kata penanda bahwa angka itu SYARAT lowongan, bukan klaim kandidat
// ("minimal IPK 3.00", "GPA 3.25 or above"). Bila ketemu, angka tidak diperiksa (kasus UAT-025). REQUIREMENT_BEFORE
// dicari di teks sebelum angka (tanpa jangkar); REQUIREMENT_AFTER harus tepat di awal teks sesudah angka (`^\s*`).
const GPA_KEY = 'ipk|gpa|cgpa|ip\\s+kumulatif|indeks\\s+prestasi(?:\\s+kumulatif)?|grade\\s+point\\s+average|cumulative\\s+grade\\s+point\\s+average'
const GPA_NUM = '\\d{1,2}(?:[.,]\\d{1,2})'
const GPA_AFTER_RE = new RegExp(`\\b(?:${GPA_KEY})\\b([^\\d\\n]{0,24}?)(${GPA_NUM})(?!\\d)`, 'giu')
const GPA_BEFORE_RE = new RegExp(`(?<![\\d.,])(${GPA_NUM})(?:\\s*(?:/|dari|out of)\\s*\\d(?:[.,]\\d+)?)?\\s*(?:${GPA_KEY})\\b`, 'giu')
const REQUIREMENT_BEFORE = /minimal|minimum|\bmin\b|at least|syarat|requirement|required|di atas|above|setidaknya|paling rendah|threshold|batas|>=|≥|lebih dari|exceed/i
const REQUIREMENT_AFTER = /^\s*(?:or above|or higher|or better|or more|atau di atas(?:nya)?|atau lebih|ke atas|keatas|\+|and above|dan di atas)/i

/**
 * gpaViolations : memeriksa SATU kalimat. Setiap angka IPK yang disebut dibandingkan dengan IPK di profil; angka yang
 * tidak cocok dilaporkan, kecuali angka itu jelas syarat lowongan.
 *
 * Parameter: `sentence`, `facts` (hasil `gpaFactsFromRows`; array kosong berarti "profil tidak punya IPK").
 * Nilai kembali: array `ClaimGuardViolation` bertipe `gpa`.
 * Langkah kerja:
 *   1. Cari angka IPK dengan dua pola: kata IPK lalu angka (`GPA_AFTER_RE`), dan angka lalu kata IPK (`GPA_BEFORE_RE`).
 *   2. Untuk tiap angka, panggil `check`: lewati bila ada kata syarat di sekitarnya (REQUIREMENT_*).
 *   3. Angka dianggap benar bila sama dengan salah satu IPK profil (toleransi 0.005) atau sama dengan IPK itu yang
 *      dibulatkan satu desimal (3.79 boleh ditulis 3.8).
 *   4. Selain itu, buat pelanggaran dengan pesan yang berbeda untuk "profil tak punya IPK" dan "angka berbeda".
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus pemeriksaan REQUIREMENT membuat syarat lowongan ("minimal IPK 3.25") dihitung sebagai klaim
 * palsu (persis bug UAT-025); menaikkan toleransi 0.005 membuat IPK yang sedikit salah ikut lolos.
 */
function gpaViolations(sentence: string, facts: GpaFact[]): ClaimGuardViolation[] {
  const out: ClaimGuardViolation[] = []
  // `check` = fungsi dalam (closure) yang memakai `sentence`, `facts`, dan `out` dari luar. Parameter: `raw` = angka
  // seperti tertulis ("3,79"), `between` = teks sebelum dan di antara kata IPK dan angka (untuk mendeteksi kata syarat),
  // `afterIdx` = indeks karakter tepat sesudah angka (untuk mendeteksi "or above" dan sejenisnya).
  const check = (raw: string, between: string, afterIdx: number) => {
    // Bila ada kata syarat di depan atau di belakang angka, ini syarat lowongan, bukan klaim: abaikan.
    if (REQUIREMENT_BEFORE.test(between) || REQUIREMENT_AFTER.test(sentence.slice(afterIdx, afterIdx + 16))) return
    const n = Number(raw.replace(',', '.'))
    if (!Number.isFinite(n)) return
    // Benar bila angka sama dengan salah satu IPK profil: selisih kurang dari 0.005 (setengah digit desimal kedua)
    // terhadap nilai dua desimal, ATAU terhadap nilai yang dibulatkan satu desimal (Math.round(x * 10) / 10, mis. 3.79 menjadi 3.8).
    const ok = facts.some((f) => Math.abs(n - f.value) < 0.005 || Math.abs(n - Math.round(f.value * 10) / 10) < 0.005)
    if (ok) return
    out.push({
      kind: 'gpa',
      sentence,
      claim: raw,
      code: `gpa:${raw.replace(',', '.')}`,
      message:
        facts.length === 0
          ? `IPK ${raw} tidak ada di data pendidikanmu.`
          : `IPK ${raw} berbeda dari data pendidikanmu (${facts.map((f) => f.value.toFixed(2)).join(', ')}).`,
    })
  }
  // Pola pertama: kata IPK dulu, lalu angka. `between` = 14 karakter sebelum kata IPK + spasi + teks di antara kata
  // IPK dan angka, karena kata syarat bisa ada tepat sebelum kata IPK ("Minimum GPA of ...").
  // "Minimum GPA of 3.25/4.00" (syarat lowongan): kata syarat bisa tepat sebelum kata IPK atau GPA, atau di antaranya.
  for (const m of sentence.matchAll(GPA_AFTER_RE)) {
    const start = m.index ?? 0
    check(m[2], `${sentence.slice(Math.max(0, start - 14), start)} ${m[1]}`, start + m[0].length)
  }
  // Pola kedua: angka dulu, lalu kata IPK ("3.79/4.00 GPA"); `between` = 14 karakter sebelum angka.
  for (const m of sentence.matchAll(GPA_BEFORE_RE)) {
    const before = sentence.slice(Math.max(0, (m.index ?? 0) - 14), m.index ?? 0)
    check(m[1], before, (m.index ?? 0) + m[0].length)
  }
  return out
}

// MISSING_RE = deteksi kalimat yang menyatakan sebuah fakta "tidak ada di profil". Tiga alternatif (dipisah |):
//   1. Bahasa Indonesia: (tidak|belum) + (ada|tercantum|tertulis|ditemukan|disebutkan|dicantumkan|terdapat|tersedia)
//      + (di|dalam|pada) + (profil|data|cv). Contoh: "tidak ada di profil", "belum tercantum dalam data".
//   2. Bahasa Inggris: (not|isn't|aren't) + kata kerja (listed, mentioned, found, stated, included, present,
//      provided, available, shown, in) + `\s*(?:in|on|from)?\s*` + artikel opsional (the, your, his, her, their)
//      + "candidate's" opsional + (profile|data|cv|resume). Contoh: "not listed in the profile", "isn't mentioned
//      in your CV". Pola `['’]` = apostrof lurus atau melengkung.
//   3. "missing from (the|your) (profile|data)".
// Flag i saja (tanpa g), jadi `.test()` aman dipanggil berulang. EDUCATION_TOPIC = kata yang menandakan topik
// pendidikan; GPA_TOPIC = kata ipk, gpa, atau cgpa sebagai kata utuh (`\b`).
const MISSING_RE =
  /(?:tidak|belum)\s+(?:ada|tercantum|tertulis|ditemukan|disebutkan|dicantumkan|terdapat|tersedia)\s+(?:di|dalam|pada)\s+(?:profil|data|cv)|(?:not|isn['’]t|aren['’]t)\s+(?:listed|mentioned|found|stated|included|present|provided|available|shown|in)\s*(?:in|on|from)?\s*(?:the |your |his |her |their )?(?:candidate(?:'s)? )?(?:profile|data|cv|resume)|missing from (?:the |your )?(?:profile|data)/i
const EDUCATION_TOPIC = /status mahasiswa|tingkat akhir|fresh graduate|mahasiswa|pendidikan|education|degree|gelar|universitas|university|jurusan|lulus|graduat|student/i
const GPA_TOPIC = /\b(?:ipk|gpa|cgpa)\b/i

/**
 * missingFactViolations : mendeteksi kalimat yang MENGAKU sebuah fakta "tidak ada di profil", padahal fakta itu ada
 * (kasus UAT-025: strategi menulis IPK dan status mahasiswa "tidak ada di profil").
 *
 * Parameter: `sentence`; `facts` (`ClaimFacts` lengkap, karena perlu gpa, hasEducation, dan languages).
 * Nilai kembali: array berisi paling banyak SATU pelanggaran (tipe `missing_fact`).
 * Langkah kerja:
 *   1. Bila kalimat tidak cocok dengan `MISSING_RE`, selesai (kosong).
 *   2. Kumpulkan topik yang kalimat itu sebut DAN yang sebenarnya ada di profil: gpa, education, atau language:<kunci>.
 *   3. Tanpa topik, bukan pelanggaran. Dengan topik, lapor topik pertama.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus syarat `facts.gpa.length > 0` membuat kalimat "IPK tidak ada di profil" dilaporkan juga
 * saat profil memang tidak punya IPK (salah tangkap).
 */
function missingFactViolations(sentence: string, facts: ClaimFacts): ClaimGuardViolation[] {
  if (!MISSING_RE.test(sentence)) return []
  // Daftar topik yang disebut kalimat padahal datanya ada.
  const topics: string[] = []
  if (facts.gpa && facts.gpa.length > 0 && GPA_TOPIC.test(sentence)) topics.push('gpa')
  if (facts.hasEducation && EDUCATION_TOPIC.test(sentence)) topics.push('education')
  for (const l of facts.languages ?? []) {
    // Nama bahasa dibaca sebagai kata utuh: `(?<![\p{L}])` dan `(?![\p{L}])` memastikan tidak ada huruf tepat sebelum atau
    // sesudahnya ("Java" tidak cocok di "Javanese"). `esc` membuat nama aman dipakai di regex. Flag i (abaikan besar kecil), u (Unicode).
    if (new RegExp(`(?<![\\p{L}])${esc(l.name)}(?![\\p{L}])`, 'iu').test(sentence)) topics.push(`language:${l.key}`)
  }
  if (topics.length === 0) return []
  return [
    {
      kind: 'missing_fact',
      sentence,
      claim: topics[0],
      code: `missing_fact:${topics[0]}`,
      message: `Kalimat menyebut data "${topics[0]}" tidak ada di profil, padahal ada.`,
    },
  ]
}

// ───────────────────────────────────────────────────────────── gabungan

/**
 * findClaimGuardViolations : pintu masuk pemeriksa. Menjalankan semua pemeriksaan (bahasa, IPK, tahun penghargaan,
 * "tidak ada di profil") pada tiap kalimat teks, lalu mengumpulkan semua pelanggaran. Fungsi ini hanya MELAPORKAN
 * dan tidak mengubah teks (bandingkan `applyClaimGuards` yang menulis ulang lebih dulu).
 *
 * Parameter: `text` = teks buatan model; `facts` = fakta profil (bisa null).
 * Nilai kembali: array pelanggaran; kosong bila `facts` null atau `text` kosong.
 * Langkah kerja:
 *   1. `text.split(SENTENCE_SPLIT)` memecah kalimat (sesudah titik, tanda seru, tanda tanya, atau baris baru).
 *   2. `.map((s) => s.trim()).filter(Boolean)` merapikan dan membuang kalimat kosong.
 *   3. Tiap pemeriksaan dijalankan hanya bila datanya tersedia (lihat `ClaimFacts`).
 * Penting: array KOSONG itu "benar" (truthy) di JavaScript. `facts.languages = []` berarti "profil tak punya bahasa",
 * sehingga klaim kemahiran apa pun ditandai. Sedangkan `null` atau tidak diisi berarti "tidak tahu", dan
 * pemeriksaan itu dilewati.
 * Dipakai oleh: `applyClaimGuards` di sini, letter-claims.ts (`findClaimViolations`), dan di backend essay-grounding.ts.
 * Kalau diubah: menghapus satu baris `out.push(...)` mematikan satu jenis pemeriksaan; mengganti SENTENCE_SPLIT
 * mengubah apa yang dihitung "satu kalimat" (dan teks yang dibuang oleh `dropViolatingSentences`).
 */
/** Semua pelanggaran di `text`, kalimat demi kalimat. Pemeriksaan yang datanya `null` atau tidak diisi dilewati. */
export function findClaimGuardViolations(text: string, facts: ClaimFacts | null | undefined): ClaimGuardViolation[] {
  if (!facts || !text) return []
  const out: ClaimGuardViolation[] = []
  // Satu putaran per kalimat. `...` di depan array = spread: isinya dimasukkan satu per satu ke `out`.
  for (const sentence of text.split(SENTENCE_SPLIT).map((s) => s.trim()).filter(Boolean)) {
    if (facts.languages) out.push(...languageViolations(sentence, facts.languages))
    if (facts.gpa) out.push(...gpaViolations(sentence, facts.gpa))
    // Tahun penghargaan hanya diperiksa bila ada daftar penghargaan yang tidak kosong.
    if (facts.achievements && facts.achievements.length > 0) out.push(...achievementViolations(sentence, facts.achievements))
    // Pemeriksaan "tidak ada di profil" selalu jalan; ia sendiri yang memutuskan dari `facts` apakah relevan.
    out.push(...missingFactViolations(sentence, facts))
  }
  return out
}

/**
 * applyClaimGuards : langkah "perbaiki dulu, lapor sisanya". Menulis ulang klaim yang aman diperbaiki otomatis,
 * lalu menjalankan `findClaimGuardViolations` pada hasil akhir supaya sisanya dilaporkan.
 *
 * Parameter: `text` = teks buatan model; `facts` = fakta profil (null = tidak melakukan apa-apa).
 * Nilai kembali: `{ text, rewritten, violations }` = teks setelah diperbaiki, apakah ada yang diubah, dan
 * pelanggaran yang tersisa pada teks hasil.
 *
 * Langkah kerja (urut):
 *   1. Kemahiran bahasa: `rewriteLanguageOverclaims` (mis. "fluent in English" menjadi "comfortable working in English").
 *   2. Tahun pengalaman teknis: kalimat bertema teknologi yang menyebut "N tahun pengalaman" dengan N lebih besar dari
 *      pengalaman teknis di profil diganti memakai angka profil (dibulatkan ke bawah), atau kata "experience" saja
 *      bila di bawah satu tahun.
 *   3. Gelar yang masih ditempuh: "I hold a B.Sc." menjadi "I am currently pursuing a B.Sc." (juga versi Indonesia).
 *   4. Frasa ", and I am still studying" dibuang bila kalimat "currently pursuing" sudah ada (menghindari pengulangan).
 *   5. Jalankan pemeriksa pada teks akhir.
 * Efek samping: tidak ada (teks baru dikembalikan, input tidak diubah).
 * Dipakai oleh: letter-claims.ts (`rewriteLetterClaims` dan `sanitizeStrategyNotes`) dan, di backend, ai-pipeline.service.ts, extension-planner.ts,
 * dan approval-regenerate.service.ts.
 * Kalau diubah: urutan langkah penting. Bila pemeriksa dipindah ke sebelum penulisan ulang, pelanggaran yang sudah
 * diperbaiki tetap dilaporkan. Menghapus langkah 2 membuat klaim "5 tahun pengalaman teknis" lolos walau profil hanya 1.3 tahun.
 */
/** Tulis ulang yang bisa ditulis ulang (kemahiran bahasa), lalu laporkan sisanya. */
// STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/uat064-claim-guards.test.ts, tests/integration/uat064-claims.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
export function applyClaimGuards(text: string, facts: ClaimFacts | null | undefined): { text: string; rewritten: boolean; violations: ClaimGuardViolation[] } {
  if (!facts) return { text, rewritten: false, violations: [] }
  // Langkah 1: tulis ulang kemahiran bahasa hanya bila data bahasa tersedia. Hasil `r.changed` menandai ada perubahan.
  const r = facts.languages ? rewriteLanguageOverclaims(text, facts.languages) : { text, changed: false }
  // `guarded` = teks yang terus diperbarui di langkah-langkah berikut.
  let guarded = r.text
  // Langkah 2: koreksi angka tahun pengalaman. Hanya jalan bila fakta pengalaman tersedia.
  if (facts.experience) {
    // `tech` = kata penanda topik teknologi: software, developer, full-stack, front-end, back-end, web3, blockchain, AI,
    // machine learning, QA, SDET, testing, engineer(ing), Python, JavaScript, programming, ERP, teknologi, perangkat lunak,
    // pemrograman. `\b` di kedua ujung = kata utuh; `(?:...)` = grup tanpa tangkapan; `?` = opsional; `[- ]?` = tanda hubung
    // atau spasi (opsional); flag i = abaikan besar kecil.
    const tech = /\b(?:software|develop(?:er|ment)?|full[- ]?stack|front[- ]?end|back[- ]?end|web\s?3|blockchain|AI|machine learning|QA|SDET|testing|engineer(?:ing)?|Python|JavaScript|programming|ERP|teknologi|perangkat lunak|pemrograman)\b/i
    // `split(/(\n|(?<=[.!?])\s+)/)`: memecah teks di baris baru atau di spasi sesudah . ! ?. Karena pola punya grup tangkapan
    // (tanda kurung), pemisahnya IKUT disimpan di array hasil, sehingga `.join('')` di akhir menyusun teks kembali persis
    // seperti semula (selain bagian yang diubah). `map` memproses tiap potongan.
    guarded = guarded.split(/(\n|(?<=[.!?])\s+)/).map((part) => {
      // Potongan tanpa kata teknologi tidak disentuh.
      if (!tech.test(part)) return part
      // Pola yang dicari, bagian per bagian:
      //   \b(\d+(?:\.\d+)?)          grup 1 = angka, boleh desimal ("3", "3.5")
      //   \s+(years?|tahun)          grup 2 = satuan: "year", "years", atau "tahun"
      //   (\s+(?:of\s+)?(?:work\s+)?(?:experience|pengalaman)|\s+pengalaman)   grup 3 = akhiran: " experience", " of experience",
      //                              " of work experience", " pengalaman"
      // Flag g (semua kemunculan) dan i (abaikan besar kecil). Fungsi callback menerima: seluruh teks cocok (`match`),
      // grup 1 (`n`), grup 2 (`unit`), grup 3 (`suffix`), dan `offset` = posisi awal cocok di dalam `part`.
      return part.replace(/\b(\d+(?:\.\d+)?)\s+(years?|tahun)(\s+(?:of\s+)?(?:work\s+)?(?:experience|pengalaman)|\s+pengalaman)/gi, (match, n: string, unit: string, suffix: string, offset: number) => {
        // `following` = teks di `part` setelah frasa tahun itu.
        const following = part.slice(offset + match.length)
        // Hanya koreksi bila frasa tahun ITU menjelaskan bidang teknologi: sesudahnya harus ada kata penghubung (across, in,
        // with, mostly in, and I work in, di bidang, dalam, sebagai, boleh didahului koma) DAN kata teknologi. Bila tidak,
        // itu angka pengalaman umum, jadi dibiarkan.
        if (!/^\s*,?\s*(?:across|in|with|mostly\s+in|and\s+I\s+work\s+in|di\s+bidang|dalam|sebagai)\b/i.test(following) || !tech.test(following)) return match
        // Angka yang disebut tidak lebih besar dari pengalaman teknis di profil: klaim sah, biarkan. Tanda `!` sesudah
        // `facts.experience` (non-null assertion) memberi tahu TypeScript bahwa nilainya pasti ada di dalam callback ini.
        if (Number(n) <= facts.experience!.relevantYears) return match
        // Bulatkan ke bawah (Math.floor). `1 / 365` (kira-kira satu hari dalam tahun) ditambahkan sebagai toleransi supaya
        // 0.999 tahun terhitung 1 tahun, bukan 0.
        const years = Math.floor(facts.experience!.relevantYears + 1 / 365)
        // Bila tahun teknis di bawah 1: angkanya dibuang ("experience" atau "pengalaman"). Selain itu ditulis "about N year(s)"
        // (Inggris) atau "sekitar N tahun" (Indonesia, ditentukan dari satuan yang dipakai model), plus akhiran aslinya.
        return years < 1 ? (unit.toLowerCase().startsWith('tahun') ? 'pengalaman' : 'experience') : (unit.toLowerCase().startsWith('tahun') ? `sekitar ${years} tahun${suffix}` : `about ${years} ${years === 1 ? 'year' : 'years'}${suffix}`)
      })
    }).join('')
  }
  // Langkah 3: gelar yang masih ditempuh. `?? []` = bila tidak ada, array kosong (tidak ada putaran).
  for (const degree of facts.currentDegrees ?? []) {
    // Pola Inggris, bagian per bagian: `\bI` kata "I"; `\s+(?:hold|have\s+earned|earned|graduated\s+with)` salah satu kata
    // kerja "sudah punya gelar"; `\s+(a|an|my)` grup 1 = artikel; `\s+(DEGREE)` grup 2 = nama gelar (di-escape dengan
    // `esc`); `(?![\p{L}])` = sesudahnya bukan huruf. Flag g, i, u (Unicode, wajib untuk \p).
    const pattern = new RegExp(`\\bI\\s+(?:hold|have\\s+earned|earned|graduated\\s+with)\\s+(a|an|my)\\s+(${esc(degree)})(?![\\p{L}])`, 'giu')
    // `$1` dan `$2` di string pengganti = isi grup 1 dan grup 2, jadi "I hold a B.Sc." menjadi "I am currently pursuing a B.Sc.".
    guarded = guarded.replace(pattern, 'I am currently pursuing $1 $2')
    // Versi Indonesia: "Saya memiliki/meraih/telah meraih/lulus dengan gelar <gelar>" menjadi "Saya sedang menempuh gelar <gelar>".
    const indonesian = new RegExp(`\\bSaya\\s+(?:memiliki|meraih|telah\\s+meraih|lulus\\s+dengan)\\s+gelar\\s+(${esc(degree)})(?![\\p{L}])`, 'giu')
    guarded = guarded.replace(indonesian, 'Saya sedang menempuh gelar $1')
  }
  // Langkah 4: buang ", and I am still studying" (atau tanpa koma) bila "currently pursuing" sudah ada di teks. Fungsi
  // callback mengembalikan "" (hapus) atau `m` (teks yang cocok, dibiarkan apa adanya).
  guarded = guarded.replace(/,?\s+and I am still studying\b/gi, (m) => /currently pursuing/i.test(guarded) ? '' : m)
  // `rewritten` bernilai true bila langkah bahasa mengubah teks (`r.changed`) ATAU langkah-langkah lain mengubah `guarded`.
  return { text: guarded, rewritten: r.changed || guarded !== r.text, violations: findClaimGuardViolations(guarded, facts) }
}

/**
 * dropViolatingSentences : membuang kalimat yang melanggar dari teks pendek seperti catatan strategi (`aiNotes`),
 * supaya klaim palsu tidak sampai ke pengguna. Dipakai ketika kalimat tidak bisa ditulis ulang otomatis.
 *
 * Parameter: `text` = teks asli; `violations` = hasil `findClaimGuardViolations` untuk teks itu.
 * Nilai kembali: teks tanpa kalimat bermasalah. Jeda baris tetap dipertahankan, kecuali baris kosong berturut-turut
 * dilipat menjadi satu dan spasi di ujung dipangkas.
 * Langkah kerja: 1) kumpulkan kalimat bermasalah ke Set; 2) pecah teks per baris; 3) pecah tiap baris per kalimat dan
 * buang yang ada di Set; 4) gabung lagi; 5) hapus baris kosong yang berulang.
 * Efek samping: tidak ada. Dipakai oleh: letter-claims.ts (`sanitizeStrategyNotes`).
 * Kalau diubah: kalimat dicocokkan memakai `s.trim()` persis seperti yang disimpan pelanggaran. Bila pemecah kalimat di
 * sini berbeda dengan `SENTENCE_SPLIT`, kalimat bermasalah bisa tidak ketemu dan tidak terbuang.
 */
/** Buang kalimat yang melanggar dari teks pendek seperti strategi (`aiNotes`). Paragraf dan jeda baris lain tidak berubah. */
export function dropViolatingSentences(text: string, violations: ClaimGuardViolation[]): string {
  if (violations.length === 0) return text
  // Set berisi kalimat lengkap yang bermasalah, supaya pencarian cepat.
  const bad = new Set(violations.map((v) => v.sentence))
  // Rantai di bawah: pecah per baris -> tiap baris dipecah per kalimat (spasi sesudah . ! ?) dan kalimat bermasalah
  // dibuang -> disambung lagi dengan spasi. Filter terakhir membuang baris kosong yang muncul berurutan (baris dipertahankan
  // bila tidak kosong, atau bila baris sebelumnya tidak kosong); `all[i - 1]?.trim() ?? ''` aman untuk indeks pertama
  // (elemen sebelumnya tidak ada, dianggap kosong). Hasil akhirnya disambung dengan "\n" dan dipangkas.
  return text
    .split('\n')
    .map((line) =>
      line
        .split(/(?<=[.!?])\s+/)
        .filter((s) => !bad.has(s.trim()))
        .join(' ')
    )
    .filter((line, i, all) => line.trim() !== '' || (all[i - 1]?.trim() ?? '') !== '')
    .join('\n')
    .trim()
}

/**
 * experienceFacts : menghitung total dan pengalaman teknis (dalam tahun, desimal) dari baris `work_experiences`.
 *
 * Aturan inti: durasi adalah GABUNGAN (union) rentang tanggal, bukan penjumlahan biasa. Dua pekerjaan yang tumpang
 * tindih di bulan yang sama dihitung sekali. Tanggal tidak valid dikeluarkan dan tidak ditebak.
 *
 * Parameter: `rows` (unknown) = baris work_experiences.
 * Nilai kembali: `{ totalYears, relevantYears }` atau `null` bila bukan array, array kosong, atau bentuk barisnya tidak
 * mirip pengalaman kerja (tidak ada field `role_title` atau `description`), atau tidak ada satu rentang valid.
 *   - totalYears = semua pekerjaan valid.
 *   - relevantYears = hanya pekerjaan yang judul dan deskripsinya bertema teknologi (regex `tech`) dan judulnya bukan
 *     yang dikecualikan (regex `nonTech`: fitness coach, student staff, marketing office).
 * Langkah kerja: 1) validasi bentuk; 2) untuk tiap baris, buat rentang [mulai, akhir]; 3) kelompokkan ke `all` dan
 * `technical`; 4) hitung gabungan tiap kelompok dengan fungsi `years`.
 * Kasus tepi: `is_current === true` memakai waktu sekarang sebagai akhir; akhir di masa depan dipotong ke sekarang;
 * akhir yang tidak lebih besar dari awal dibuang. Hasil bergantung pada jam saat dihitung (`Date.now()`).
 * Efek samping: tidak ada (selain membaca jam sistem).
 * Kalau diubah: mengubah daftar kata di `tech` mengubah definisi "pengalaman teknis" yang dipakai untuk membatasi klaim
 * "N tahun pengalaman" di surat. Mengganti penggabungan menjadi penjumlahan menggandakan masa kerja tumpang tindih.
 */
/** Durations are unions of valid date ranges; unknown dates are excluded, never guessed. */
// STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/uat064-claim-guards.test.ts, tests/integration/uat064-claims.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
export function experienceFacts(rows: unknown): { totalYears: number; relevantYears: number } | null {
  // Bukan array: tidak ada data pengalaman yang bisa dihitung.
  if (!Array.isArray(rows)) return null
  // Array tidak kosong tetapi tidak ada satu pun baris yang punya field `role_title` atau `description` (operator `in`
  // memeriksa apakah kunci ada di objek): bentuknya bukan baris pengalaman kerja, jadi jangan menebak.
  if (rows.length > 0 && !rows.some((r) => r && typeof r === 'object' && ('role_title' in r || 'description' in r))) return null
  // `Array<[number, number]>` = array berisi tuple (pasangan tetap) [mulai, akhir] dalam milidetik sejak 1970.
  const all: Array<[number, number]> = []
  const technical: Array<[number, number]> = []
  // `tech` = kata penanda pekerjaan teknologi (software, developer, engineer, programmer, full-stack, front-end, back-end,
  // web3, blockchain, AI, ML, QA, SDET, tester, data, IT, informatics, information systems, teaching assistant IS, ERP,
  // tech, system, lead dev). Dicocokkan pada JUDUL + DESKRIPSI. Perhatikan flag `i` (abaikan besar kecil): kata pendek
  // seperti "it", "ai", "ml", "data", "system" cocok dalam huruf kecil juga, jadi kata "it" biasa di deskripsi bahasa
  // Inggris bisa terhitung sebagai "IT". Ini perilaku yang perlu diketahui saat menjelaskan angka pengalaman teknis.
  const tech = /\b(?:software|developer|development|engineer|programmer|programming|full[- ]?stack|front[- ]?end|back[- ]?end|web\s?3|blockchain|AI|ML|QA|SDET|tester|testing|data|IT|informatics|information systems|teaching assistant IS|ERP|tech|system|lead dev)\b/i
  // `nonTech` dicek hanya pada JUDUL: pekerjaan seperti fitness coach tidak dihitung teknis walau deskripsinya
  // kebetulan memuat kata teknologi.
  const nonTech = /\b(?:fitness coach|student staff|marketing office)\b/i
  // Waktu sekarang (ms). Dipakai untuk pekerjaan yang masih berjalan dan untuk memotong tanggal akhir di masa depan.
  const now = Date.now()
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as Record<string, unknown>
    // `Date.parse` mengubah teks tanggal menjadi milidetik sejak 1970, atau NaN bila tidak bisa dibaca.
    const start = Date.parse(String(row.start_date ?? ''))
    // Pekerjaan yang masih berjalan (`is_current === true`) berakhir "sekarang"; selain itu pakai `end_date`.
    const end = row.is_current === true ? now : Date.parse(String(row.end_date ?? ''))
    // `Number.isFinite` menolak NaN. Rentang yang akhirnya tidak lebih besar dari awalnya dibuang.
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    // Akhir dipotong ke sekarang (tanggal selesai di masa depan tidak dihitung). `[number, number]` = anotasi tipe tuple.
    const interval: [number, number] = [start, Math.min(end, now)]
    if (interval[1] <= start) continue
    all.push(interval)
    const title = String(row.role_title ?? '')
    // Masuk hitungan teknis bila judul tidak ada di daftar non-teknis DAN (judul + spasi + deskripsi) memuat kata teknologi.
    if (!nonTech.test(title) && tech.test(title + ' ' + String(row.description ?? ''))) technical.push(interval)
  }
  // Tidak ada rentang valid sama sekali: tidak ada data yang dapat diklaim.
  if (!all.length) return null
  // years(intervals) : panjang GABUNGAN rentang waktu dalam tahun. Algoritma (merge interval, klasik):
  //   1. Urutkan rentang menurut waktu mulai (sort mengubah array di tempat).
  //   2. Sapu dari awal ke akhir sambil menjaga satu blok gabungan [start, end]. `total` menampung panjang blok yang sudah selesai.
  //   3. Rentang baru [a, b]: bila a lebih besar dari end berarti ada celah, jadi blok lama ditutup (`total += end - start`)
  //      dan blok baru dimulai di [a, b]. Bila tidak, rentangnya tumpang tindih dan `end` diperpanjang ke yang terbesar.
  //   4. Setelah selesai, tambahkan blok terakhir. Hasil milidetik dibagi 365.2425 hari x 86.400.000 ms/hari
  //      (panjang rata-rata tahun kalender Gregorian) untuk jadi tahun.
  // Nilai awal start = end = 0 membuat rentang pertama selalu membuka blok baru dan menambah 0.
  const years = (intervals: Array<[number, number]>) => {
    intervals.sort((a, b) => a[0] - b[0])
    let total = 0, start = 0, end = 0
    for (const [a, b] of intervals) {
      if (a > end) { total += end - start; start = a; end = b } else end = Math.max(end, b)
    }
    return (total + end - start) / (365.2425 * 86400000)
  }
  // Dua angka: semua pekerjaan, dan pekerjaan teknis saja.
  return { totalYears: years(all), relevantYears: years(technical) }
}

/**
 * buildClaimFacts : merangkai SATU paket `ClaimFacts` dari baris tabel database. Inilah pintu masuk yang dipanggil
 * pemanggil di luar file ini, supaya mereka tidak perlu memanggil fungsi `...FromRows` satu per satu.
 *
 * Parameter: objek berisi baris mentah (semua opsional): `skills` (tabel `user_skills`), `education` (tabel
 * `education`), `achievements` (tabel `achievements`), `workExperiences` (tabel `work_experiences`).
 * Nilai kembali: `ClaimFacts` dengan field `languages`, `gpa`, `achievements`, `hasEducation` (selalu ada), serta
 * `experience` dan `currentDegrees` (hanya bila ada isinya).
 * Analogi Laravel: seperti method repository yang menjalankan beberapa query lalu membungkus hasilnya jadi satu DTO.
 *
 * Langkah kerja:
 *   1. `education` = array pendidikan (atau array kosong).
 *   2. `experience` = hasil `experienceFacts` bila ada pekerjaan, selain itu null.
 *   3. `currentDegrees` = gelar yang masih ditempuh (is_current true, atau tahun akhir kosong).
 *   4. Rakit objek hasil dengan spread bersyarat.
 * Catatan pemanggil: generate-application/index.ts memanggil fungsi ini dua kali. Panggilan pertama untuk skills,
 * education, dan achievements; panggilan kedua hanya dengan `workExperiences` untuk mengambil field `experience`.
 * Efek samping: tidak ada.
 * Kalau diubah: bila `hasEducation` diubah menjadi selalu true, pemeriksa "tidak ada di profil" dapat salah menandai
 * kalimat ketika profil memang tidak punya pendidikan. Bila `languages` dihapus, pemeriksaan bahasa dilewati.
 */
/** Satu paket fakta dari baris database: `user_skills`, `education`, dan `achievements`. */
// STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/uat064-claim-guards.test.ts, tests/integration/uat064-claims.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
export function buildClaimFacts(rows: { skills?: unknown; education?: unknown; achievements?: unknown; workExperiences?: unknown }): ClaimFacts {
  // Bukan array berarti dianggap tidak ada data pendidikan.
  const education = Array.isArray(rows.education) ? rows.education : []
  // Pengalaman hanya dihitung bila ada baris pekerjaan; selain itu null (pemeriksaan tahun pengalaman dilewati).
  const experience = Array.isArray(rows.workExperiences) && rows.workExperiences.length ? experienceFacts(rows.workExperiences) : null
  // Gelar yang masih ditempuh: baris dengan `is_current === true` atau tanpa `end_year` (`== null` benar untuk null dan
  // undefined). `(e: any)` = tipe `any` (mematikan pengecekan tipe untuk variabel itu). `.map` mengambil nama gelar,
  // `.filter(Boolean)` membuang yang kosong.
  const currentDegrees = education.filter((e: any) => e && (e.is_current === true || e.end_year == null)).map((e: any) => typeof e.degree === 'string' ? e.degree.trim() : '').filter(Boolean)
  // Spread bersyarat: `...(kondisi ? { field } : {})` menambahkan field hanya bila kondisinya benar; kalau tidak, yang
  // disebar adalah objek kosong sehingga field itu tidak ada sama sekali (bukan undefined).
  return {
    languages: languageFactsFromRows(rows.skills),
    gpa: gpaFactsFromRows(education),
    achievements: achievementYearFacts(rows.achievements),
    hasEducation: education.length > 0,
    ...(experience ? { experience } : {}),
    ...(currentDegrees.length ? { currentDegrees } : {}),
  }
}

/**
 * claimGuardRules : menyusun daftar aturan (kalimat bahasa Inggris, dipasang ke prompt model) sesuai data yang
 * benar-benar tersedia. Ini sisi PENCEGAHAN (mengarahkan model); sisi PENANGKAPAN ada di `findClaimGuardViolations`.
 *
 * Parameter: `facts` (null = tanpa aturan). Nilai kembali: array string aturan.
 * Aturan yang bisa muncul: total vs pengalaman teknis; gelar yang sedang ditempuh ("currently pursuing"); tingkat
 * kemahiran bahasa (atau larangan klaim bahasa bila daftar kosong); tahun penghargaan; IPK dan status pendidikan.
 * Efek samping: tidak ada. Dipakai oleh: generate-application/index.ts (dipasang ke prompt) dan, di backend,
 * ai-pipeline.service.ts dan extension-planner.ts.
 * Kalau diubah: menghapus satu `rules.push` menghilangkan satu larangan dari prompt, tetapi penjaga di kode
 * (`applyClaimGuards`) tetap menangkap pelanggarannya sesudah model menjawab.
 */
/** Aturan prompt (Bahasa Inggris, seperti prompt lain) sesuai data yang tersedia. */
// STATUS UAT-064: SELESAI | unit+integrasi LOLOS (tests/uat064-claim-guards.test.ts, tests/integration/uat064-claims.test.ts) | E2E LOLOS 2026-12-04 oleh Orchestrator-Neon (Tulis ulang Mamikos & Ajaib pisahkan 3 thn total vs 1.3 thn teknis & "currently pursuing a B.Sc. ... GPA of 3.79/4.00", bukti vault 51) | BEKU: jangan ubah
export function claimGuardRules(facts: ClaimFacts | null | undefined): string[] {
  if (!facts) return []
  const rules: string[] = []
  // Pengalaman: total tahun kerja vs tahun teknis (satu desimal lewat toFixed(1)); model dilarang menukar keduanya.
  if (facts.experience) rules.push(`Total work experience: ${facts.experience.totalYears.toFixed(1)} years; technical experience: ${facts.experience.relevantYears.toFixed(1)} years. Never attribute total work experience to a technical field; use only technical experience for technical claims.`)
  // Gelar yang masih ditempuh tidak boleh ditulis sebagai gelar yang sudah diraih.
  if (facts.currentDegrees?.length) rules.push('Currently studying (expected graduation unknown when no end year is provided). For degrees currently being studied, say currently pursuing; never claim to hold, have earned or have graduated with them.')
  // `facts.languages` bukan null: ada dua kemungkinan aturan, bergantung apakah daftar bahasa berisi atau kosong.
  if (facts.languages) {
    rules.push(
      facts.languages.length > 0
        ? 'Language ability: describe each language exactly at the level listed above. Say "fluent", "native" or "bilingual" only for level 4-5 ("native" only for level 5). Describe level 3 as working or intermediate proficiency, and level 1-2 as basic. Never mention a language that is not listed.'
        : 'Language ability: the candidate data lists no languages. Do not claim fluency or any proficiency level in any language.'
    )
  }
  // Aturan tahun hanya ada bila ada daftar penghargaan yang tidak kosong.
  if (facts.achievements && facts.achievements.length > 0) {
    rules.push('Dates: when you mention an award or publication, use the year shown for it in the achievements list. Never use a different year.')
  }
  // Aturan pendidikan: jangan menyebut IPK atau status mahasiswa "tidak ada", dan jangan memakai syarat lowongan sebagai fakta kandidat.
  if (facts.gpa || facts.hasEducation) {
    rules.push(
      'Education: if the candidate data lists education, a GPA or a student status, never say it is missing from the profile. State a GPA only exactly as listed. Never present a requirement from the job posting (for example a minimum GPA) as a fact about the candidate.'
    )
  }
  return rules
}

/**
 * violationCodes : mengambil kode alasan unik dari daftar pelanggaran (mis. untuk disimpan sebagai `reasons`
 * pada hasil pemeriksa esai). `new Set(...)` membuang duplikat dan `[...set]` (spread) mengembalikannya ke array.
 * Parameter: array pelanggaran. Nilai kembali: array string kode, mis. ["gpa:3.25", "language:english:fluent"].
 * Dipakai oleh: backend ai-pipeline.service.ts dan essay-grounding.ts.
 */
/** Kode alasan untuk daftar penolakan (mis. `reasons` pemeriksa esai). */
export const violationCodes = (violations: ClaimGuardViolation[]): string[] => [...new Set(violations.map((v) => v.code))]

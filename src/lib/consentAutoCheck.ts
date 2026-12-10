/*
 * =====================================================================================================
 * consentAutoCheck : penilai teks kotak persetujuan (consent) formulir lamaran, "boleh dicentang otomatis?"
 * =====================================================================================================
 *
 * PERINGATAN SALINAN: berkas ini ADA DI TIGA TEMPAT dan harus IDENTIK byte demi byte (komentar ikut dihitung):
 *   1. backend/services/consent-auto-check.ts   (asli; dipakai backend/services/extension-planner.ts)
 *   2. worker/src/lib/consentAutoCheck.ts       (dipakai worker/src/lib/consentGate.ts)
 *   3. src/lib/consentAutoCheck.ts di frontend  (dipakai src/lib/agentEvidence.ts)
 * Dua tes penjaga membandingkan isi berkas mentah-mentah dengan salinan backend: tests/uat058ConsentQuestion.test.ts
 * di frontend dan worker/tests/consent-gate.test.ts di worker. Bila komentar di salah satu salinan diubah, salin
 * perubahan yang sama ke dua salinan lain, kalau tidak kedua tes itu gagal.
 * Salinan dipakai (bukan satu paket bersama) karena tiap bagian Applify adalah proyek terpisah dengan package.json
 * sendiri dan berkas ini sengaja tanpa import supaya mudah disalin (alasan pastinya tidak tercatat di kode; dugaan).
 *
 * PERAN FILE
 * Formulir lamaran sering punya kotak centang wajib seperti "Saya menyetujui pemrosesan data pribadi saya". Kotak
 * wajib itu menahan otomasi, padahal isinya hanya izin teknis agar perekrut/ATS memproses lamaran (keputusan REQ-065,
 * dikutip dari komentar lama di bawah). Fungsi di sini menilai TEKS kotak itu dan menjawab: boleh dicentang
 * otomatis atau tidak, beserta alasan bila tidak. Aturannya sangat berhati-hati: hanya persetujuan pemrosesan data
 * pribadi atau pemberitahuan privasi perekrut yang boleh. Pemasaran, berbagi ke pihak ketiga, pernyataan kebenaran
 * data, syarat dan ketentuan, data sensitif, dan penyimpanan untuk lowongan masa depan TIDAK PERNAH dicentang otomatis.
 *
 * POSISI DI ALUR APPLIFY
 *   - Backend (extension-planner.ts) memakai dataProcessingConsentVerdict untuk memutuskan isian ekstensi mana yang
 *     dicentang sendiri, lalu menandainya dengan AUTO_CONSENT_KIND.
 *   - Worker (consentGate.ts) memakai aturan yang sama saat mengisi formulir dengan Playwright.
 *   - Frontend (agentEvidence.ts) memakai isAutoCheckedConsentQuestion untuk MENYEMBUNYIKAN pertanyaan persetujuan
 *     lama yang tercatat di application_logs.details.questions, supaya kartu /approvals tidak lagi macet di
 *     "Lengkapi semua jawaban dulu" untuk pertanyaan yang sekarang dicentang sendiri oleh mesin (kasus UAT-058).
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip kelas Custom Validation Rule di Laravel (app/Rules) yang menerima satu string dan mengembalikan lolos atau
 * gagal beserta pesan. Regex di sini setara preg_match() PHP. Daftar kata-kata terlarang adalah "blacklist" dan
 * pengecekan positif adalah "whitelist"; kotak baru dicentang bila lolos blacklist DAN cocok whitelist.
 *
 * DAFTAR ISI
 *   - DataConsentSkipReason / DataConsentVerdict : tipe alasan dan tipe hasil penilaian.
 *   - norm                       : merapikan teks sebelum diuji (huruf kecil, spasi tunggal, apostrof lurus).
 *   - PRIVACY_DOC_RE, PROCESSING_RE : pola "ini persetujuan data pribadi/privasi" (whitelist).
 *   - MARKETING_RE, FUTURE_USE_RE, THIRD_PARTY_RE, TRUTH_RE, TERMS_RE, SENSITIVE_RE : pola pengecualian (blacklist).
 *   - dataProcessingConsentVerdict : fungsi penilai utama.
 *   - AUTO_CONSENT_KIND / AutoConsentKind : penanda yang ditempel pada isian yang dicentang otomatis.
 *   - OPTION_YES_RE, OPTION_NEGATION_RE, isYesOption : pembantu menilai pilihan radio/dropdown ya-tidak.
 *   - isAutoCheckedConsentQuestion : menilai satu pertanyaan tercatat di log (dipakai frontend).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Bukankah mencentang persetujuan atas nama pengguna bermasalah?
 *   J: Batasnya ketat (lihat daftar di komentar lama): hanya persetujuan pemrosesan data untuk lamaran itu sendiri.
 *      Pemasaran, pihak ketiga, pernyataan kebenaran, syarat dan ketentuan, dan data sensitif tetap ditanyakan ke
 *      pengguna. Ini keputusan Hans (4 Desember 2026), dan pengguna uji diberitahu. Lamaran juga tidak terkirim
 *      tanpa persetujuan pengguna di /approvals.
 *   T: Kenapa pengecualian dicek sebelum pengecekan positif?
 *   J: Prinsip aman-saat-ragu (fail-safe): satu kata terlarang menggugurkan kotak walau sisanya tampak sah. Lebih baik
 *      bertanya ke pengguna daripada keliru mencentang. Contoh: "I agree to the Terms and Privacy Policy" -> ditolak
 *      dengan alasan 'terms' karena mengandung kata "terms".
 *   T: Bagaimana kalau kotaknya berbahasa lain atau kata-katanya tidak dikenal?
 *   J: Hasilnya autoCheck false dengan alasan 'not_data_consent', jadi dianggap pertanyaan biasa ke pengguna. Pola hanya
 *      mengenal bahasa Inggris dan Indonesia.
 *   T: Apa akibatnya bila PROCESSING_RE dan PRIVACY_DOC_RE dihapus?
 *   J: Baris `if (!(PRIVACY_DOC_RE.test(t) || PROCESSING_RE.test(t)))` membuat SEMUA teks yang lolos pengecualian
 *      dicentang, termasuk kotak tak terkait. Whitelist inilah yang membatasi ke topik privasi.
 */

// STATUS REQ-065: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
/**
 * REQ-065: persetujuan pemrosesan data pribadi yang WAJIB untuk mengirim lamaran dicentang otomatis, karena kotak ini menahan otomasi
 * dan tidak punya isi selain izin teknis agar perusahaan perekrut atau ATS-nya memproses lamaran. Keputusan Hans, 4 Desember 2026.
 * Pengguna uji diberi tahu bahwa Applify mencentang kotak ini.
 *
 * Batas keras. Hanya persetujuan terhadap pemrosesan data pribadi atau pemberitahuan atau kebijakan privasi perusahaan perekrut atau ATS
 * yang dicentang. Yang TIDAK pernah dicentang otomatis (tetap pertanyaan `consent` untuk pengguna, atau dibiarkan bila opsional):
 *   - opt-in pemasaran, buletin, promosi, komunitas talenta, pemberitahuan lowongan lain, atau penyimpanan data untuk lowongan masa depan;
 *   - berbagi data dengan pihak ketiga, mitra, atau afiliasi;
 *   - pernyataan kebenaran data ("I certify the information is true");
 *   - syarat dan ketentuan yang bukan soal privasi, termasuk kotak gabungan "Terms and Privacy Policy";
 *   - persetujuan data sensitif (kesehatan, etnis, agama, biometrik, latar belakang pidana);
 *   - kotak yang tidak wajib, dan kotak yang pengguna jawab sendiri (termasuk jawaban "tidak").
 * Mesin ini hanya menilai TEKS kotak. Syarat wajib dan jawaban pengguna diperiksa perencana (`extension-planner.ts`).
 */

// Alasan sebuah kotak TIDAK dicentang otomatis. Union type: nilainya harus salah satu teks ini (seperti enum).
//   not_data_consent  : teks kosong atau bukan soal data pribadi/privasi sama sekali;
//   marketing         : pemasaran, buletin, promosi, job alert;
//   future_use        : simpan data untuk lowongan lain/masa depan, talent community;
//   third_party       : berbagi data ke pihak ketiga, mitra, afiliasi;
//   truth_declaration : pernyataan "data saya benar/akurat";
//   terms             : syarat dan ketentuan (termasuk kotak gabungan Terms and Privacy);
//   sensitive         : data sensitif (kesehatan, etnis, agama, biometrik, pidana).
export type DataConsentSkipReason = 'not_data_consent' | 'marketing' | 'future_use' | 'third_party' | 'truth_declaration' | 'terms' | 'sensitive'

// Hasil penilaian = salah satu dari dua bentuk (discriminated union): { autoCheck: true } atau
// { autoCheck: false, reason }. Properti `autoCheck` jadi "penentu" bentuk: setelah `if (v.autoCheck === false)`,
// compiler tahu `v.reason` ada dan aman dibaca.
export type DataConsentVerdict = { autoCheck: true } | { autoCheck: false; reason: DataConsentSkipReason }

/**
 * Merapikan teks kotak sebelum diuji regex, supaya satu pola cukup untuk berbagai penulisan.
 * Parameter: text = teks apa saja (bertipe unknown karena datang dari halaman web/log). Nilai kembali: string rapi.
 * Langkah: (1) `String(text ?? '')` ubah null/undefined jadi teks kosong; (2) normalize('NFKC') samakan bentuk
 * karakter Unicode (mis. huruf lebar penuh jadi huruf biasa); (3) apostrof melengkung dan modifier (U+2018, U+2019,
 * U+02BC) diganti apostrof lurus agar "don't" cocok dengan pola; (4) `\s+` yaitu satu atau lebih spasi/tab/baris baru
 * diringkas jadi satu spasi; (5) trim buang spasi di ujung; (6) huruf kecil semua, sehingga semua pola tidak perlu flag `i`.
 * Kalau diubah: bila toLowerCase dihapus, pola huruf kecil tidak lagi cocok dengan teks berhuruf besar
 * dan kotak yang seharusnya dikecualikan (mis. "NEWSLETTER") bisa lolos dicentang.
 */
const norm = (text: unknown): string =>
  String(text ?? '')
    .normalize('NFKC')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/*
 * Catatan membaca regex di bawah (berlaku untuk semua pola di file ini):
 *   \b            batas kata: pola hanya cocok di awal/akhir kata (bukan di tengah kata lain);
 *   (?: ... )     grup tanpa menangkap (hanya untuk mengelompokkan);
 *   a|b|c         salah satu dari a, b, atau c;
 *   \s+           satu atau lebih spasi; \s* nol atau lebih;
 *   \w*           nol atau lebih huruf/angka/underscore (menutup imbuhan: "process\w*" cocok processing, processed);
 *   x?            x boleh ada atau tidak; x{0,2} x muncul 0 sampai 2 kali;
 *   [\s-]         satu karakter: spasi atau tanda hubung.
 * Teks yang diuji sudah lewat norm(), jadi sudah huruf kecil (tidak perlu flag i).
 */

/*
 * PRIVACY_DOC_RE (whitelist 1): cocok bila teks menyebut dokumen privasi, dalam bahasa Inggris atau Indonesia:
 *   - "privacy notice / policy / statement", "recruitment privacy";
 *   - "data protection notice / policy";
 *   - "kebijakan privasi", "pemberitahuan privasi", "pernyataan privasi";
 *   - "kebijakan/pemberitahuan pelindungan data" atau "perlindungan data" (dua ejaan).
 */
/** Dokumen privasi perusahaan perekrut atau ATS: pemberitahuan, kebijakan, atau pernyataan privasi. */
const PRIVACY_DOC_RE =
  /\b(?:privacy\s+(?:notice|policy|statement)|recruitment\s+privacy|data\s+protection\s+(?:notice|policy)|kebijakan\s+privasi|pemberitahuan\s+privasi|pernyataan\s+privasi|(?:kebijakan|pemberitahuan)\s+(?:pelindungan|perlindungan)\s+data)\b/

/*
 * PROCESSING_RE (whitelist 2): cocok bila teks bicara tentang PEMROSESAN data pribadi. Dua kelompok alternatif:
 *   A. `data (controller|processor|processing)` : istilah baku pengendali/pemroses data.
 *   B. kata kerja pemrosesan + (and/or kata lain, 0 sampai 2 kali) + (of)? + (my|your|the) + personal (data|information):
 *        (process\w*|collect\w*|us(e|ing)|stor\w*|handl\w*)  = process/processing/processed, collect..., use/using,
 *                                                              store/storing/stored, handle/handling...
 *        (\s+(and|or)\s+\w+){0,2}                            = boleh ada rangkaian "and using", "or storing" dst.
 *        \s+(of\s+)?(my|your|the)\s+personal\s+(data|information) = "of my personal data", "your personal information".
 *      Contoh yang cocok: "processing of my personal data", "collect and use your personal information".
 *   C. istilah Indonesia: pemrosesan/pengolahan/pengumpulan data, memproses/mengolah data pribadi.
 *   D. singkatan "gdpr".
 */
/**
 * Pemrosesan data pribadi oleh pengendali atau pemroses data (bahasa baku GDPR dan UU PDP): "processing of your personal data",
 * "processing and using my personal data" (Workable Amartha), "data controller" (SmartRecruiters), "pemrosesan data pribadi".
 */
const PROCESSING_RE =
  /\b(?:data\s+(?:controller|processor|processing)|(?:process\w*|collect\w*|us(?:e|ing)|stor\w*|handl\w*)(?:\s+(?:and|or)\s+\w+){0,2}\s+(?:of\s+)?(?:my|your|the)\s+personal\s+(?:data|information)|pemrosesan\s+data|pengolahan\s+data|pengumpulan\s+data|memproses\s+data\s+pribadi|mengolah\s+data\s+pribadi|gdpr)\b/

// Pengecualian 1, alasan 'marketing'. Cocok bila ada kata: newsletter(s), promo/promotion(s)/promotional, marketing,
// advertis* (advertising, advertisement), subscribe/subscribes/subscribed, subscription(s), langganan, penawaran,
// buletin, "job alert(s)", "info lowongan", atau "update(s)/communication(s)/email(s) + about/on/regarding".
// Maksudnya: persetujuan menerima kabar/iklan dari perekrut tidak boleh dicentang otomatis.
const MARKETING_RE =
  /\b(?:newsletters?|promo(?:tions?|tional)?|marketing|advertis\w*|subscribe[sd]?|subscriptions?|langganan|penawaran|buletin|job\s+alerts?|info\s+lowongan|(?:updates?|communications?|emails?)\s+(?:about|on|regarding))\b/

// Pengecualian 2, alasan 'future_use'. Persetujuan agar data DISIMPAN atau dipakai untuk kesempatan lain/masa depan.
// Cocok bila ada: talent community/pool/network; "future" + job/position/opportunity/vacancy/role/opening/employment/
// recruit*; "other" atau "similar" + job/position/role/...; "stay in touch"; "keep my/your/me"; retain*/retention;
// "contact/reach/notify/inform me/you"; "di masa depan/mendatang"; "lowongan lain"; "posisi lain"; "simpan data";
// "menyimpan data". Dugaan alasannya: menyimpan data untuk lowongan lain melampaui kebutuhan satu lamaran ini
// (daftar pengecualian ini tertulis di komentar lama paling atas file).
const FUTURE_USE_RE =
  /\b(?:talent\s+(?:community|pool|network)|future\s+(?:job|jobs|position|positions|opportunit\w*|vacanc\w*|role|roles|opening|openings|employment|recruit\w*)|other\s+(?:job|jobs|position|positions|opportunit\w*|vacanc\w*|role|roles|opening|openings)|similar\s+(?:job|jobs|position|positions|role|roles)|stay\s+in\s+touch|keep\s+(?:my|your|me)|retain\w*|retention|(?:contact|reach|notify|inform)\s+(?:me|you)|di\s+masa\s+(?:depan|mendatang)|lowongan\s+lain|posisi\s+lain|simpan\s+data|menyimpan\s+data)\b/

// Pengecualian 3, alasan 'third_party'. Berbagi data ke pihak lain. Cocok bila ada: "third party/parties" (dengan
// spasi, tanda hubung, atau tanpa pemisah), "pihak ketiga", share/shares/shared, sharing, partner(s), mitra,
// affiliate(s), subsidiary/subsidiaries, dibagikan, membagikan, berbagi.
const THIRD_PARTY_RE =
  /\b(?:third[\s-]?part(?:y|ies)|pihak\s+ketiga|share[sd]?|sharing|partners?|mitra|affiliates?|subsidiar(?:y|ies)|dibagikan|membagikan|berbagi)\b/

// Pengecualian 4, alasan 'truth_declaration'. Pernyataan bahwa data yang diisi benar. Cocok bila ada: certif*
// (certify, certification), true, accurate, correct, truthful, genuine, authentic, benar, akurat, jujur, keaslian,
// "sesuai fakta", "best of my knowledge", "under penalty". Alasan pastinya tidak tercatat di kode; dugaan: pernyataan
// ini berisi klaim pribadi pengguna, jadi sebaiknya pengguna sendiri yang menyetujuinya.
const TRUTH_RE =
  /\b(?:certif\w*|true|accurate|correct|truthful|genuine|authentic|benar|akurat|jujur|keaslian|sesuai\s+fakta|best\s+of\s+my\s+knowledge|under\s+penalty)\b/

// Pengecualian 5, alasan 'terms' (pola ditulis satu baris di bawah). Cocok bila ada: terms, conditions, syarat,
// ketentuan, "user agreement", "code of conduct", non-compete (dengan/tanpa tanda hubung), arbitration.
/** Syarat atau ketentuan umum. Kotak gabungan dengan kebijakan privasi juga tidak dicentang otomatis. */
const TERMS_RE = /\b(?:terms|conditions|syarat|ketentuan|user\s+agreement|code\s+of\s+conduct|non[\s-]?compete|arbitration)\b/

// Pengecualian 6, alasan 'sensitive'. Data sensitif (kategori khusus di GDPR/UU PDP). Cocok bila ada: sensitive,
// "special category/categories", biometric, health, medical, ethnic*, racial, religio* (religion/religious), political,
// criminal, "background check(s)", sensitif, kesehatan, agama, etnis, pidana.
const SENSITIVE_RE =
  /\b(?:sensitive|special\s+categor\w*|biometric|health|medical|ethnic\w*|racial|religio\w*|political|criminal|background\s+checks?|sensitif|kesehatan|agama|etnis|pidana)\b/

/*
 * dataProcessingConsentVerdict : fungsi penilai utama.
 * Parameter: text = teks kotak persetujuan (label + judul grup + teks bantu + pilihan radio, sudah digabung oleh pemanggil).
 * Nilai kembali: { autoCheck: true } bila BOLEH dicentang otomatis, atau { autoCheck: false, reason } bila tidak.
 * Langkah kerja:
 *   1. Rapikan teks dengan norm(). Bila kosong -> not_data_consent.
 *   2. Cek pengecualian berurutan: marketing, future_use, third_party, truth_declaration, sensitive, terms.
 *      Yang pertama cocok menang dan fungsi langsung selesai (urutan menentukan `reason` yang dilaporkan).
 *   3. Bila lolos semua pengecualian, kotak HARUS cocok whitelist: menyebut dokumen privasi (PRIVACY_DOC_RE) ATAU
 *      pemrosesan data pribadi (PROCESSING_RE). Kalau tidak cocok -> not_data_consent.
 *   4. Lolos semuanya -> { autoCheck: true }.
 * Efek samping: tidak ada (fungsi murni). Regex tanpa flag `g` sehingga `.test()` tidak menyimpan posisi antar panggilan
 * (regex ber-flag g punya properti lastIndex yang bisa membuat panggilan berikutnya salah).
 * Contoh hasil (sudah dicoba): "I consent to the processing of my personal data in accordance with the Privacy Notice"
 * -> autoCheck true; "I agree to receive newsletters and promotions" -> marketing; "I agree to the Terms and
 * Privacy Policy" -> terms; "I certify that the processing of my personal data is accurate" -> truth_declaration.
 * Kalau diubah: bila whitelist dijadikan jalan pintas (langsung lolos begitu cocok) SEBELUM pengecualian, kotak yang
 * menyebut privasi sekaligus pemasaran ikut dicentang; menukar urutan pengecualian hanya mengubah `reason` yang
 * dilaporkan bila teks cocok dengan lebih dari satu pola.
 */
/**
 * Menilai teks satu kotak persetujuan (label, judul grup, teks bantu, dan pilihan radio, digabung). `autoCheck: true` hanya bila teksnya
 * jelas persetujuan pemrosesan data pribadi atau pemberitahuan privasi perekrut, dan tidak menyentuh satu pun hal yang dikecualikan.
 */
export function dataProcessingConsentVerdict(text: unknown): DataConsentVerdict {
  // `t` = teks yang sudah dirapikan. `!t` benar untuk string kosong, jadi teks kosong langsung ditolak.
  const t = norm(text)
  if (!t) return { autoCheck: false, reason: 'not_data_consent' }
  // Pengecualian dulu: satu kata terlarang menggugurkan kotak, walau sisanya persetujuan data yang sah.
  // `.test(t)` mengembalikan true/false: apakah pola cocok di bagian mana pun dari teks.
  if (MARKETING_RE.test(t)) return { autoCheck: false, reason: 'marketing' }
  if (FUTURE_USE_RE.test(t)) return { autoCheck: false, reason: 'future_use' }
  if (THIRD_PARTY_RE.test(t)) return { autoCheck: false, reason: 'third_party' }
  if (TRUTH_RE.test(t)) return { autoCheck: false, reason: 'truth_declaration' }
  if (SENSITIVE_RE.test(t)) return { autoCheck: false, reason: 'sensitive' }
  if (TERMS_RE.test(t)) return { autoCheck: false, reason: 'terms' }
  // Whitelist: sesudah lolos semua pengecualian, kotak tetap harus benar-benar soal privasi atau pemrosesan data.
  // Tanpa baris ini, kotak tak terkait (misal "Saya menyukai kopi") ikut dicentang.
  if (!(PRIVACY_DOC_RE.test(t) || PROCESSING_RE.test(t))) return { autoCheck: false, reason: 'not_data_consent' }
  return { autoCheck: true }
}

// `as const` membuat nilainya bertipe literal 'data_processing' (bukan string umum). `typeof AUTO_CONSENT_KIND` di
// baris berikutnya mengambil tipe dari nilai itu, sehingga satu sumber kebenaran: ubah nilai di sini dan tipenya ikut.
// Kalau diubah: nilai ini dibaca backend (perencana), ekstensi, dan frontend; mengubahnya sepihak membuat penanda
// pada log lama tidak dikenali lagi di kartu Persetujuan.
/** Penanda pada aksi isian dan pada `autoConsents` hasil rencana: kartu Persetujuan menampilkan "dicentang otomatis: persetujuan pemrosesan data". */
export const AUTO_CONSENT_KIND = 'data_processing' as const
export type AutoConsentKind = typeof AUTO_CONSENT_KIND

/*
 * ---- Bagian di bawah ini (sampai akhir berkas) menilai pertanyaan yang sudah TERCATAT di log. Dalam praktik hanya
 * frontend (agentEvidence.ts) yang memanggil isAutoCheckedConsentQuestion; backend dan worker menyimpannya karena
 * berkasnya wajib identik. ----
 * OPTION_YES_RE (tiga baris const di bawah, tepat sesudah komentar lama UAT-058): cocok bila teks pilihan DIAWALI kata setuju.
 *   Cabang 1: ^(ya|iya|yes|y|ok|oke)\b       = pilihan diawali kata afirmatif utuh ("Yes", "Ya", "OK").
 *   Cabang 2: ^((saya|i|kami|we)\s+)?(setuju|menyetujui|agree|accept|menerima|bersedia|consent)\b
 *             = boleh diawali "saya/i/kami/we" lalu kata kerja setuju ("Saya setuju", "I agree", "Accept").
 *   Flag `i` = tidak membedakan huruf besar kecil (teks di sini belum lewat norm()).
 */
// STATUS UAT-058: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
/**
 * UAT-058: pertanyaan persetujuan yang SUDAH tercatat di `application_logs.details.questions` oleh percobaan lama (sebelum REQ-065) tetap
 * menahan kartu Persetujuan ("Lengkapi semua jawaban dulu"), padahal perencana kini mencentangnya sendiri pada isi ulang berikutnya.
 * Fungsi ini menilai satu pertanyaan tercatat dengan aturan yang sama dengan perencana (`dataProcessingConsentVerdict` atas teks kotak
 * dan semua pengecualiannya) dan hanya benar bila perencana pasti mencentangnya: kontrol bernalar `consent` (kotak centang, radio satu
 * pilihan, atau pilihan ya/tidak), wajib, dengan teks persetujuan pemrosesan data atau pemberitahuan privasi. Pertanyaan pemasaran,
 * pihak ketiga, pernyataan kebenaran, syarat dan ketentuan, dan data sensitif tidak pernah benar di sini, jadi tetap ditanyakan.
 * Berkas ini disalin byte demi byte ke frontend (`src/lib/consentAutoCheck.ts`); tes penjaganya memeriksa kesamaannya.
 */
const OPTION_YES_RE = /^(?:ya|iya|yes|y|ok|oke)\b|^(?:(?:saya|i|kami|we)\s+)?(?:setuju|menyetujui|agree|accept|menerima|bersedia|consent)\b/i
// OPTION_NEGATION_RE: cocok bila pilihan mengandung kata PENOLAKAN di mana pun: tidak, tak, bukan, belum, jangan,
// menolak, no, not, never, disagree, decline, don't (apostrof boleh tidak ada: `don'?t`), do not.
// Gunanya membedakan "Saya setuju" dari "Saya tidak setuju" pada pasangan pilihan ya/tidak.
const OPTION_NEGATION_RE = /\b(?:tidak|tak|bukan|belum|jangan|menolak|no|not|never|disagree|decline|don'?t|do not)\b/i
// Sebuah pilihan dianggap "ya" bila diawali kata setuju DAN tidak mengandung kata penolakan. `&&` kedua memakai `!`
// (negasi) pada hasil test. `trim()` hanya pada pengujian awal; pengujian penolakan memakai teks apa adanya.
const isYesOption = (o: string): boolean => OPTION_YES_RE.test(o.trim()) && !OPTION_NEGATION_RE.test(o)

/**
 * Menilai satu pertanyaan tercatat (objek dari application_logs.details.questions): apakah ia PASTI dicentang otomatis
 * oleh perencana, sehingga kartu Persetujuan boleh menyembunyikannya.
 *
 * Parameter: question = objek pertanyaan mentah dari log (tipe unknown, karena belum divalidasi). Bentuk yang dibaca:
 *   reason ('consent'), required (boolean), kind ('check' | 'radio' | 'select'), label, context, options (daftar teks).
 * Nilai kembali: true bila boleh disembunyikan; false untuk semua kasus lain (aman: tetap ditampilkan/ditanyakan).
 *
 * Langkah kerja:
 *   1. Bukan objek -> false.
 *   2. Hanya reason 'consent' yang wajib (required tidak false) yang dinilai; yang lain -> false.
 *   3. Susun daftar pilihan: ambil hanya yang berupa teks tidak kosong, lalu trim.
 *   4. Tentukan `yesNoPair`: tepat dua pilihan dan tepat satu di antaranya pilihan "ya".
 *   5. Cek bentuk kontrol: 'radio' boleh punya satu pilihan ATAU pasangan ya/tidak; 'select' wajib pasangan ya/tidak;
 *      'check' (kotak centang) selalu boleh; jenis lain -> false.
 *   6. Gabungkan label, context, dan semua pilihan jadi satu teks, lalu serahkan ke dataProcessingConsentVerdict.
 * Efek samping: tidak ada. Kasus tepi: radio tanpa pilihan atau tiga pilihan -> false.
 * Kalau diubah: melonggarkan langkah 5 membuat dropdown/radio aneh ikut disembunyikan padahal perencana tidak
 * mencentangnya (pengguna kehilangan pertanyaan yang sebenarnya harus dijawab).
 */
export function isAutoCheckedConsentQuestion(question: unknown): boolean {
  if (!question || typeof question !== 'object') return false
  // `as Record<string, unknown>` = casting: kita menjanjikan ke compiler bahwa ini objek berkunci teks (sudah dijaga
  // baris di atas). Nilai tiap kunci tetap `unknown`, jadi harus dicek tipenya sebelum dipakai.
  const q = question as Record<string, unknown>
  if (q.reason !== 'consent' || q.required === false) return false
  // `(o): o is string => ...` = type predicate pada filter: setelah disaring, compiler tahu isinya string[].
  // Kalau q.options bukan array, hasilnya [] (tidak ada pilihan).
  const options = Array.isArray(q.options) ? q.options.filter((o): o is string => typeof o === 'string' && o.trim() !== '').map((o) => o.trim()) : []
  // Bentuk yang sama dengan `autoConsentValue`: kotak centang, radio satu pilihan, atau radio/dropdown dua pilihan dengan tepat satu pilihan setuju.
  const yesNoPair = options.length === 2 && options.filter(isYesOption).length === 1
  if (q.kind === 'radio') {
    if (options.length !== 1 && !yesNoPair) return false
  } else if (q.kind === 'select') {
    if (!yesNoPair) return false
  } else if (q.kind !== 'check') {
    return false
  }
  // `...options` (spread) menyisipkan semua pilihan ke dalam array bersama label dan context; yang bukan teks atau
  // kosong dibuang; `.join(' ')` merangkainya jadi satu kalimat panjang untuk dinilai regex.
  const text = [q.label, q.context, ...options].filter((t) => typeof t === 'string' && t !== '').join(' ')
  return dataProcessingConsentVerdict(text).autoCheck
}

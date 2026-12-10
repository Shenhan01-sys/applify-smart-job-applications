/**
 * formQuestions.ts : memahami, memvalidasi, dan menyimpan jawaban atas pertanyaan wajib yang tidak bisa dijawab agen dari profil.
 *
 * PERAN
 * Sesudah persetujuan, agen (worker atau Ekstensi Browser) mengisi formulir lowongan. Bila ada isian wajib yang tidak bisa dijawab dari profil, agen berhenti sebelum kirim dan mencatat pertanyaannya di
 * `application_logs.details.questions`. File ini membaca catatan itu menjadi daftar `PendingQuestion` (`parseQuestions`), memutuskan pertanyaan mana yang masih perlu dijawab pengguna, memvalidasi jawaban,
 * dan mengubahnya menjadi baris untuk tabel `user_form_answers` (bank jawaban yang dipakai ulang untuk lowongan lain). Fungsi murni tanpa impor; data dari database tidak dipercaya, bentuk rusak diabaikan dan tidak pernah melempar galat.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh komponen `src/components/AgentQuestions.tsx` (kolom jawaban), `SavedAnswers.tsx`, `OutcomeActions.tsx`, `AgentSecurityCode.tsx`; oleh `src/services/formAnswerService.ts` (menyimpan baris jawaban);
 *   dan oleh pustaka `src/lib/agentApplyStatus.ts`, `outcomeActions.ts`, `agentEvidence.ts`, `dashboardUrgent.ts`, `approvalTabs.ts`, `agentRunCard.ts`, `manualSubmit.ts`, `selfFillActions.ts`.
 * - `questionKey` WAJIB identik dengan fungsi serupa di worker (`worker/src/...`), karena kunci inilah yang mencocokkan jawaban tersimpan dengan pertanyaan di formulir lain. Aturan persetujuan (`CONSENT_RE`, dst.)
 *   harus sama dengan `backend/services/extension-planner.ts`; uji `consentAnswerKey` membandingkannya dengan nilai dari backend.
 * - Tes penjaga: `tests/formQuestions.test.ts` (termasuk pemeriksaan bahwa file ini tidak punya impor), `tests/consentAnswerLoop.test.ts`, `tests/uat058UnlabeledQuestion.test.ts`, `tests/uat027UploadHelperQuestion.test.ts`.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti FormRequest yang memvalidasi jawaban lalu `UserFormAnswer::upsert($rows, ['user_id','question_key'])`. `questionKey` seperti `Str::slug($label)` yang menjadi kunci unik di kolom `question_key`.
 * Padanan SQL penyimpanan: `INSERT INTO user_form_answers (user_id, question_key, question_label, answer) VALUES (...) ON CONFLICT (user_id, question_key) DO UPDATE ...`.
 *
 * DAFTAR ISI
 * - `QuestionKind`, `PendingQuestion`, konstanta batas `MAX_*` : bentuk data dan batas.
 * - `questionKey`, `fnv1a32Hex`, `consentAnswerKey`, `legacyConsentAnswerKey`, `isConsentAnswerLabel` : kunci jawaban.
 * - `parseQuestions` (+ `cleanOptions`, `isCountryCodeQuestion`, `isFileUploadQuestion`) : membaca log.
 * - `questionsToAnswer`, `questionsToSelfFill`, `questionsToUpload`, `isRequiredQuestion`, `isUnlabeledQuestion`, `mayRerunWithoutAnswers` : memilah pertanyaan.
 * - `initialAnswers`, `validateAnswers`, `answersToRows` : isian awal, validasi, baris database.
 * - `answeredButStillAsked`, `partitionAnswered` : penjaga pengulangan (pertanyaan yang sudah dijawab tetapi tetap tidak terisi).
 * - Pesan: `ERROR_*`, `*_TEXT`, `isMissingAnswersTable`, `rerunStatusMessage`.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa jawaban disimpan sebagai bank jawaban, bukan per lamaran?"
 *    Jawab: pertanyaan yang sama sering muncul di banyak formulir (mis. "Kota domisili"). Dengan kunci yang dinormalisasi (`questionKey`), jawaban sekali ketik dipakai ulang. Pengecualiannya jawaban PERSETUJUAN (syarat, privasi),
 *    yang hanya berlaku untuk satu persetujuan lamaran, jadi memakai kunci `consent:<approvalId>:<kunci>`.
 * 2. "Kenapa `parseQuestions` tidak melempar galat pada data rusak?"
 *    Jawab: isi log datang dari worker atau ekstensi yang bisa berbeda versi. Satu butir rusak tidak boleh merusak seluruh halaman Persetujuan, jadi butir itu dibuang dan sisanya dipakai.
 * 3. "Apa itu penjaga pengulangan?"
 *    Jawab: bila jawaban sudah tersimpan tetapi percobaan terbaru tetap melaporkan pertanyaannya (ekstensi tidak bisa mengisinya), menjawab lagi hanya mengulang hasil sama. `answeredButStillAsked` mengenalinya sehingga kartu
 *    meminta pengguna mengisi langsung di halaman, bukan memutar tanpa akhir.
 */
/**
 * Pertanyaan wajib yang tidak bisa dijawab agen dari profil pengguna.
 *
 * Sesudah pengguna menyetujui lamaran, worker mengisi formulir lowongan. Bila ada isian wajib yang tidak bisa
 * dijawab dari profil, agen berhenti sebelum kirim dan mencatat pertanyaannya di `application_logs.details.questions`
 * (baris action "apply"). Pengguna menjawab di halaman Persetujuan, jawabannya disimpan di tabel
 * `user_form_answers` (bank jawaban yang dipakai lagi untuk lowongan lain), lalu tugas apply yang sama diantrekan
 * ulang dan agen berjalan lagi dengan jawaban itu.
 *
 * Fungsi murni tanpa impor, supaya bisa dites dengan `node --test`. Masukan dari database tidak dipercaya:
 * bentuk yang rusak diabaikan dan tidak pernah melempar galat. `questionKey` harus identik dengan fungsi yang sama
 * di worker, karena kunci inilah yang mencocokkan jawaban tersimpan dengan pertanyaan di formulir lain.
 */

/**
 * Jenis isian formulir: `text`, `textarea`, `select`, `check`, `radio`; ditambah `file` (berkas, hanya dilaporkan ekstensi) dan `secret_skip` (kolom rahasia, tidak diisi dan tidak dikirim ke AI).
 * Union type: nilai hanya boleh salah satu teks itu. Penjelasan lama `secret_skip` dan `file` ada tepat di atas.
 */
/**
 * `secret_skip` hanya dilaporkan Ekstensi Browser: kolom yang berisi data rahasia (kata sandi, PIN, kode, nomor
 * kartu). Kolom itu tidak diisi dan tidak dikirim ke AI, jadi tidak ada jawaban yang disimpan: pengguna mengisinya
 * sendiri di halaman lowongan.
 *
 * `file` juga hanya dilaporkan Ekstensi Browser: berkas (mis. CV) yang tidak terpasang atau tidak terbukti masuk di
 * antarmuka halaman, dengan label seperti "Unggah CV secara manual". Tidak ada yang diketik dan tidak ada jawaban
 * yang disimpan: pengguna mengunggahnya sendiri di tab lowongan yang dibuka ekstensi.
 */
export type QuestionKind = "text" | "textarea" | "select" | "check" | "radio" | "file" | "secret_skip";

/**
 * Satu pertanyaan yang menunggu jawaban.
 *
 * Bidang: `key` (hasil `questionKey(label)`, kunci jawaban tersimpan), `label` (apa adanya dari formulir), `kind`, `options` (pilihan select/radio, opsional), `required` (hanya dari log ekstensi; tanpa bidang ini dianggap wajib),
 * `context` (bagian/grup asal), `reason` (hanya "no_label": kolom wajib yang labelnya tidak terbaca). Tanda `?` pada nama bidang = boleh tidak ada.
 */
export type PendingQuestion = {
  /** Hasil questionKey(label) yang dihitung worker; kunci jawaban tersimpan. */
  key: string;
  /** Label isian apa adanya dari formulir (sering bahasa Inggris). */
  label: string;
  kind: QuestionKind; // jenis kolom (text, textarea, select, check, radio, file, atau secret_skip)
  /** Pilihan pada formulir untuk select dan radio; tidak ada bila formulir tidak mencantumkannya. */
  options?: string[];
  /**
   * Hanya pada log ekstensi: true bila isian wajib di formulir, false bila opsional. Tidak ada pada log worker
   * (worker hanya menanyakan isian wajib), dan tanpa kunci ini pertanyaan dianggap wajib dijawab.
   */
  required?: boolean;
  /** Konteks bagian/grup/petunjuk tempat pertanyaan berasal (mis. "Riwayat Pekerjaan #1"), bila tersedia. */
  context?: string;
  /**
   * Hanya `"no_label"` yang dibawa dari log ekstensi (`details.questions[].reason`): kolom wajib yang tidak terbaca labelnya
   * ("Kolom wajib tanpa label 2"). Alasan lain tidak dipakai layar.
   */
  reason?: "no_label";
};

// Batas pengaman terhadap data log yang terlalu besar: banyak pertanyaan, panjang kunci, label, konteks, jumlah dan panjang pilihan, panjang jawaban. Kelebihan dibuang atau dipotong.
export const MAX_QUESTIONS = 200;
export const MAX_KEY_LENGTH = 200; // batas panjang kunci
export const MAX_LABEL_LENGTH = 400; // batas panjang label
export const MAX_CONTEXT_LENGTH = 260; // batas panjang konteks
export const MAX_OPTIONS = 100; // batas jumlah pilihan
export const MAX_OPTION_LENGTH = 120; // batas panjang tiap pilihan
export const MAX_ANSWER_LENGTH = 2000; // batas panjang jawaban

/**
 * Dua nilai jawaban untuk isian jenis `check` (kotak centang): "Yes" dan "No" (bahasa Inggris karena itulah nilai yang dibaca agen).
 */
export const ANSWER_YES = "Yes";
export const ANSWER_NO = "No"; // jawaban kotak centang "tidak"

// `ReadonlySet<string>` = himpunan hanya-baca untuk memeriksa apakah jenis dari log termasuk yang dikenal.
const KINDS: ReadonlySet<string> = new Set(["text", "textarea", "select", "check", "radio", "file", "secret_skip"]);

/**
 * Type guard: `v is Record<string, unknown>` memberi tahu TypeScript bahwa bila fungsi ini true, `v` aman diperlakukan sebagai objek berkunci teks. True untuk objek biasa, false untuk null dan array.
 */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// `hasOwnProperty.call` = cek bahwa kunci benar-benar milik objek itu sendiri (bukan warisan prototipe seperti "constructor"), supaya kunci berbahaya dari data rusak tidak lolos.
const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);

/**
 * Menghitung kunci jawaban dari label isian.
 *
 * Parameter: `label` (`unknown`). Nilai kembali: string kunci (huruf kecil, tanpa aksen, hanya a-z 0-9 dan spasi, paling panjang 200).
 * Langkah berantai: `normalize("NFKD")` memecah huruf beraksen; hapus tanda aksen (rentang U+0300 sampai U+036F); huruf kecil; hapus "(required)", "(wajib)", "(wajib diisi)" lewat regex `/\((?:required|wajib diisi|wajib)\)/g`
 * (`\(` kurung harfiah, `(?:a|b|c)` salah satu dari tiga frasa); hapus tanda bintang; setiap deretan karakter selain a-z/0-9 jadi satu spasi (`/[^a-z0-9]+/g`; `^` di dalam kurung siku = "selain"); `trim`; potong 200; `trim` lagi.
 * Dua label yang sama selain penulisannya ("Kota Domisili (wajib)" dan "kota domisili") menghasilkan kunci sama.
 * Efek samping: tidak ada.
 * Kalau diubah: HARUS diubah serempak dengan versi di worker; bila berbeda, jawaban tersimpan tidak cocok dengan pertanyaan di formulir (jawaban "hilang").
 */
/**
 * Kunci jawaban dari label isian: huruf kecil tanpa aksen, tanpa "(required)", "(wajib)", "(wajib diisi)" dan
 * tanda bintang, setiap rangkaian karakter selain a-z dan 0-9 menjadi satu spasi. Dua label yang sama selain
 * penulisannya ("Kota Domisili (wajib)" dan "kota domisili") menghasilkan kunci yang sama.
 */
export function questionKey(label: unknown): string {
  // Ubah label menjadi teks.
  return String(label ?? "")
    .normalize("NFKD") // pisahkan huruf dari tanda aksen (NFKD)
    .replace(/[̀-ͯ]/g, "") // buang tanda aksen
    .toLowerCase() // huruf kecil
    .replace(/\((?:required|wajib diisi|wajib)\)/g, "") // buang penanda "(required)" atau "(wajib)"
    .replace(/\*/g, "") // buang tanda bintang
    .replace(/[^a-z0-9]+/g, " ") // selain huruf dan angka menjadi spasi
    .trim() // buang spasi di tepi
    .slice(0, MAX_KEY_LENGTH) // batasi panjang kunci
    .trim(); // buang spasi di tepi lagi
}

// Jawaban persetujuan (syarat, privasi) hanya berlaku untuk SATU persetujuan lamaran, jadi dikunci `consent:<approvalId>:<kunci pertanyaan>` (lihat komentar lama di atas). Konstanta di bawah adalah panjang maksimum kunci dan
// regex pengenal label persetujuan. `CONSENT_RE` memuat banyak kata kunci dipisah `|` (syarat, ketentuan, kebijakan privasi, terms, privacy, consent, setuju, agree, data pribadi, gdpr, dst.) tanpa membedakan huruf besar kecil.
// `MARKETING_OPT_IN_RE` mengenali opt-in pemasaran (newsletter, promo, dst.) yang BUKAN persetujuan terikat.
/**
 * Jawaban persetujuan (syarat, privasi, "I acknowledge and consent ...") hanya berlaku untuk SATU persetujuan lamaran,
 * jadi disimpan dengan kunci terikat `consent:<approvalId>:<questionKey>`, bukan di bank jawaban umum yang dipakai ulang
 * di lowongan lain dan oleh worker. Panel ekstensi menulis kunci yang sama lewat backend (POST /api/extension/answers),
 * dan perencana ekstensi membacanya untuk persetujuan yang sama. Aturan di bawah HARUS sama persis dengan
 * `CONSENT_RE`, `MARKETING_OPT_IN_RE`, `isConsentAnswerLabel`, `consentAnswerKey`, dan `legacyConsentAnswerKey` di
 * `backend/services/extension-planner.ts`; uji `consentAnswerKey` membandingkannya dengan nilai dari backend.
 */
export const CONSENT_ANSWER_PREFIX = "consent:";
const CONSENT_KEY_MAX = 200; // batas panjang kunci jawaban persetujuan
// Regex kata penanda pertanyaan persetujuan (syarat, privasi, data pribadi, consent, dan sejenisnya, bahasa Indonesia dan Inggris).
const CONSENT_RE =
  /syarat|ketentuan|kebijakan privasi|terms|privacy|consent|setuju|agree|personal data|data pribadi|data processing|data controller|pemrosesan data|pengolahan data|gdpr/i;
// Regex opt-in pemasaran (newsletter, promo, marketing): bukan persetujuan wajib.
const MARKETING_OPT_IN_RE = /newsletter|promo|marketing|info lowongan/i;

/**
 * True bila label adalah pertanyaan persetujuan (cocok `CONSENT_RE`) DAN bukan opt-in pemasaran. Kalau diubah: harus sama dengan `isConsentAnswerLabel` di `backend/services/extension-planner.ts`.
 */
/** Label pertanyaan yang jawabannya disimpan sebagai persetujuan terikat: persetujuan, bukan opt-in pemasaran. */
export const isConsentAnswerLabel = (label: string): boolean => CONSENT_RE.test(label) && !MARKETING_OPT_IN_RE.test(label);

/**
 * Hash FNV-1a 32 bit (algoritma hash sederhana dan cepat) atas teks ASCII, hasilnya delapan angka heksadesimal.
 *
 * Langkah: mulai dari `h = 0x811c9dc5` (offset basis standar); untuk tiap karakter: `h ^= kode karakter` (XOR), lalu `h = Math.imul(h, 0x01000193) >>> 0` (kali 32 bit dengan bilangan prima FNV; `Math.imul` menjaga hasil
 * tetap 32 bit, `>>> 0` membuatnya tak bertanda); akhirnya `toString(16).padStart(8, "0")` mengubah ke heksa dan mengisi nol di depan sampai 8 digit.
 * Dipakai sebagai sidik pada kunci yang terpotong. Efek samping: tidak ada.
 * Kalau diubah: harus sama dengan implementasi backend, karena kunci terpotong dibandingkan lintas lapisan.
 */
/** FNV-1a 32 bit atas teks ASCII (kunci pertanyaan hanya a-z, 0-9, spasi), delapan angka heksadesimal. */
export function fnv1a32Hex(text: string): string {
  // Hash FNV-1a 32 bit: nilai awal 0x811c9dc5.
  let h = 0x811c9dc5;
  // Telusuri tiap karakter teks.
  for (let i = 0; i < text.length; i++) {
    // XOR kode karakter ke dalam hash.
    h ^= text.charCodeAt(i);
    // Kalikan dengan bilangan prima FNV 0x01000193; `>>> 0` menjaga hasil tetap 32 bit tanpa tanda.
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // Ubah ke heksadesimal 8 digit.
  return h.toString(16).padStart(8, "0");
}

/**
 * Kunci jawaban persetujuan terikat: `consent:<approvalId>:<kunci pertanyaan>`.
 *
 * Bila lebih dari 200 karakter, dipotong ke 191 (`200 - 9`) lalu diberi sidik `~` + hash FNV-1a delapan digit dari kunci pertanyaan utuh (1 + 8 = 9 karakter, total tetap 200). Jadi dua pertanyaan panjang yang awalnya sama tidak bertabrakan.
 * Efek samping: tidak ada.
 * Kalau diubah: bentuk ini dibaca juga oleh backend dan perencana ekstensi; mengubah sepihak membuat jawaban persetujuan tidak ditemukan.
 */
/** Kunci terikat paling lama 200 karakter. Yang terpotong diberi sidik `~<fnv1a>` dari kunci pertanyaan utuh. */
export function consentAnswerKey(approvalId: string, qKey: string): string {
  // Kunci lengkap: consent:<id persetujuan>:<kunci pertanyaan>.
  const full = `${CONSENT_ANSWER_PREFIX}${approvalId}:${qKey}`;
  // Bila muat dalam batas: apa adanya; bila terlalu panjang: potong, tambahkan "~" dan hash kunci pertanyaan agar tetap unik.
  return full.length <= CONSENT_KEY_MAX ? full : `${full.slice(0, CONSENT_KEY_MAX - 9)}~${fnv1a32Hex(qKey)}`;
}

/**
 * Bentuk lama kunci persetujuan (dipotong begitu saja ke 200 karakter, tanpa sidik) yang masih ada di database. Hanya dibaca (untuk kompatibilitas), tidak lagi ditulis.
 */
/** Bentuk lama (dipotong begitu saja ke 200 karakter) yang masih ada di database; hanya dibaca. */
export function legacyConsentAnswerKey(approvalId: string, qKey: string): string {
  // Versi lama: kunci dipotong tanpa hash (dipertahankan untuk membaca data lama).
  return `${CONSENT_ANSWER_PREFIX}${approvalId}:${qKey}`.slice(0, CONSENT_KEY_MAX);
}

/**
 * Membersihkan daftar pilihan dari log.
 *
 * Parameter: `value` (`unknown`). Nilai kembali: array pilihan bersih, atau `undefined` bila tidak ada yang tersisa. Pilihan yang bukan teks, kosong, terlalu panjang, atau kembar dibuang (bukan dipotong, karena jawaban terpotong tidak akan cocok dengan formulir);
 * berhenti di `MAX_OPTIONS`. Efek samping: tidak ada.
 */
function cleanOptions(value: unknown): string[] | undefined {
  // Bukan array: tidak ada pilihan.
  if (!Array.isArray(value)) return undefined;
  // Himpunan pilihan yang sudah muncul.
  const seen = new Set<string>();
  // Wadah hasil.
  const out: string[] = [];
  // Telusuri tiap pilihan.
  for (const item of value) {
    // Lewati yang bukan teks.
    if (typeof item !== "string") continue;
    // Buang spasi di tepi.
    const text = item.trim();
    // Pilihan yang terlalu panjang dibuang, bukan dipotong: jawaban terpotong tidak akan cocok dengan formulir.
    if (!text || text.length > MAX_OPTION_LENGTH || seen.has(text)) continue;
    // Catat pilihan ini.
    seen.add(text);
    // Simpan.
    out.push(text);
    // Berhenti di batas jumlah pilihan.
    if (out.length >= MAX_OPTIONS) break;
  }
  // Kembalikan daftar, atau undefined bila kosong.
  return out.length > 0 ? out : undefined;
}

// Lima regex pengenal (semuanya tanpa membedakan huruf besar kecil kecuali yang pertama tidak butuh):
// DIAL_OPTION_RE /\+\s?\d{1,4}\b/ = pilihan berbentuk kode panggilan ("+62", "+ 1"); COUNTRY_CODE_LABEL_RE = label tentang "kode negara/telepon/area" (atau "country/dialing/calling code", "phone prefix");
// BARE_INDONESIA_CODE_RE = label hanya "+62", "IDN", atau "INA" (boleh diikuti "(opsional)"); FILE_LABEL_RE dan FILE_OPTION_RE = kata yang menandakan unggah berkas (file, berkas, pdf, doc, unggah, upload, lampiran, attach...; untuk pilihan ditambah browse, choose, pilih).
const DIAL_OPTION_RE = /\+\s?\d{1,4}\b/;
const COUNTRY_CODE_LABEL_RE = // regex label "kode negara" atau "kode telepon"
  /\b(?:kode\s+(?:negara|telepon|telp|area|panggilan)|country\s+code|dial(?:ing)?\s+code|calling\s+code|phone\s+(?:code|prefix|country))\b/i;
const BARE_INDONESIA_CODE_RE = /^\s*(?:\+\s?62|IDN|INA)\s*(?:\(\s*opsional\s*\))?\s*$/i; // regex label yang hanya berisi +62, IDN, atau INA
const FILE_LABEL_RE = /\b(?:file|berkas|pdf|docx?|unggah|upload|lampiran|lampirkan|attach(?:ment)?)\b/i; // regex label yang menyebut berkas atau unggahan
const FILE_OPTION_RE = /\b(?:file|berkas|pdf|docx?|unggah|upload|lampiran|lampirkan|attach(?:ment)?|browse|choose|pilih)\b/i; // regex pilihan yang bernuansa berkas

/**
 * Mengenali pertanyaan "kode negara telepon".
 *
 * Log lama menyimpan pemilih kode negara ("IDN (opsional)") sebagai pertanyaan pilihan. Itu bukan pertanyaan untuk dijawab di Applify. True bila (a) ada minimal 3 pilihan dan sedikitnya 60% berbentuk kode panggilan (`dial / list.length >= 0.6`),
 * atau (b) labelnya cocok `COUNTRY_CODE_LABEL_RE` atau `BARE_INDONESIA_CODE_RE`. Aturan sama ada di ekstensi (`controlHints.ts`) dan backend (`extension-control-hints.ts`).
 * Efek samping: tidak ada.
 */
/**
 * Log lama (sebelum ekstensi memperbaikinya) menyimpan pemilih kode negara telepon ("IDN (opsional)") dan sakelar
 * unggah berkas ("File PDF (opsional)") sebagai pertanyaan pilihan. Keduanya bukan pertanyaan untuk dijawab di
 * Applify: kode negara tidak ditanyakan, unggahan menjadi petunjuk unggah sendiri (jenis `file`).
 * Aturan yang sama ada di ekstensi (`controlHints.ts`) dan backend (`extension-control-hints.ts`).
 */
function isCountryCodeQuestion(label: string, options: readonly string[] | undefined): boolean {
  // Daftar pilihan (kosong bila tidak ada).
  const list = options ?? [];
  // Hitung pilihan yang memuat kode telepon.
  const dial = list.filter((o) => DIAL_OPTION_RE.test(o)).length;
  // Minimal 3 pilihan dan 60 persen atau lebih berkode telepon: ini pertanyaan kode negara.
  if (list.length >= 3 && dial / list.length >= 0.6) return true;
  // Atau label menyebut kode negara.
  return COUNTRY_CODE_LABEL_RE.test(label) || BARE_INDONESIA_CODE_RE.test(label);
}

/**
 * Mengenali sakelar unggah berkas yang tercatat sebagai pertanyaan pilihan ("File PDF (opsional)"). Tanpa pilihan: cocok bila labelnya memuat kata unggah/berkas. Dengan pilihan: SEMUA pilihan harus bernuansa unggah DAN (labelnya atau semua pilihannya memuat kata berkas).
 * Bila true, pertanyaan diubah menjadi jenis `file` (petunjuk unggah sendiri).
 */
function isFileUploadQuestion(label: string, options: readonly string[] | undefined): boolean {
  // Daftar pilihan (kosong bila tidak ada).
  const list = options ?? [];
  // Tanpa pilihan: nilai dari label saja.
  if (list.length === 0) return FILE_LABEL_RE.test(label);
  // Semua pilihan bernuansa berkas dan label atau pilihan menyebut berkas: pertanyaan unggah berkas.
  return list.every((o) => FILE_OPTION_RE.test(o)) && (FILE_LABEL_RE.test(label) || list.every((o) => FILE_LABEL_RE.test(o)));
}

// Regex /^Kolom wajib tanpa label \d+$/i : label cadangan "Kolom wajib tanpa label 2" buatan perencana backend (`^...$` seluruh teks, `\d+` satu atau lebih angka).
/** Label cadangan perencana backend untuk kolom wajib yang labelnya tidak terbaca (services/extension-planner.ts). */
const UNLABELED_LABEL_RE = /^Kolom wajib tanpa label \d+$/i;

/**
 * Membaca daftar pertanyaan dari `details` satu baris `application_logs`.
 *
 * Parameter: `details` (`unknown`: bisa objek log dengan `questions`, atau langsung daftarnya). Nilai kembali: `PendingQuestion[]` (kosong untuk log lama tanpa `questions` atau data tidak sah).
 * Langkah per butir (`for (const item of list)`):
 * 1. Bukan objek -> lewati (`isRecord`).
 * 2. Ambil `key` dan `label` (dipangkas dan dipotong ke batas); tanpa keduanya, atau `key === "__proto__"` (kunci berbahaya dari data rusak, mencegah prototype pollution), atau kunci kembar -> lewati.
 * 3. `kind`: dipakai bila termasuk `KINDS`, selain itu "text". Untuk select/radio: bersihkan pilihan; buang bila pertanyaan kode negara; ubah ke `file` bila sakelar unggah.
 * 4. Rapikan `context` (spasi ganda jadi satu, potong 260 karakter).
 * 5. Susun objek hasil. Bidang opsional ditambahkan dengan spread bersyarat `...(kondisi ? { x } : {})`: kunci hanya ada bila kondisinya benar.
 * 6. Berhenti di `MAX_QUESTIONS`.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus penjagaan `__proto__` atau kunci kembar membuka kemungkinan data log merusak daftar; mengubah aturan `reason` memengaruhi apakah kartu menanyakan kolom tanpa label (UAT-027 dan UAT-058).
 */
/**
 * `details` satu baris application_logs (atau langsung daftar pertanyaannya) -> pertanyaan yang bisa dijawab.
 * Butir tanpa kunci atau label dibuang, jenis tak dikenal dianggap teks, kunci kembar hanya dipakai sekali,
 * paling banyak 20 pertanyaan. Log lama (tanpa `questions`) menghasilkan daftar kosong.
 */
export function parseQuestions(details: unknown): PendingQuestion[] {
  // Sumber daftar: array langsung, atau properti `questions` dari objek.
  const list = Array.isArray(details) ? details : isRecord(details) ? details.questions : null;
  // Bukan array: kosong.
  if (!Array.isArray(list)) return [];
  // Himpunan kunci yang sudah ada (cegah duplikat).
  const seen = new Set<string>();
  // Wadah hasil.
  const out: PendingQuestion[] = [];
  // Telusuri tiap butir mentah. Keluaran worker atau ekstensi tidak dipercaya mentah: tiap butir dibersihkan.
  for (const item of list) {
    // Lewati yang bukan objek.
    if (!isRecord(item)) continue;
    // Kunci dipotong sesuai batas.
    const key = typeof item.key === "string" ? item.key.trim().slice(0, MAX_KEY_LENGTH) : "";
    // Label dipotong sesuai batas.
    const label = typeof item.label === "string" ? item.label.trim().slice(0, MAX_LABEL_LENGTH).trim() : "";
    // "__proto__" tidak pernah dihasilkan questionKey; kunci seperti itu hanya mungkin dari data rusak.
    if (!key || !label || key === "__proto__" || seen.has(key)) continue;
    // Jenis tidak dikenal dianggap text.
    let kind = typeof item.kind === "string" && KINDS.has(item.kind) ? (item.kind as QuestionKind) : "text";
    // Pilihan hanya untuk select dan radio.
    let options = kind === "select" || kind === "radio" ? cleanOptions(item.options) : undefined;
    // Untuk select atau radio:
    if (kind === "select" || kind === "radio") {
      // Pertanyaan kode negara dibuang (bukan untuk dijawab pengguna).
      if (isCountryCodeQuestion(label, options)) continue;
      // Pertanyaan unggah berkas: jenis diubah menjadi file.
      if (isFileUploadQuestion(label, options)) {
        kind = "file"; // jenis file
        options = undefined; // file tidak punya pilihan
      }
    }
    // Konteks: rapikan spasi, buang tepi, potong sesuai batas.
    const context =
      typeof item.context === "string" ? item.context.replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_LENGTH).trim() : "";
    // Catat kunci.
    seen.add(key);
    // Simpan pertanyaan yang sudah bersih.
    out.push({
      key, // kunci jawaban
      label, // label dari formulir
      kind, // jenis kolom
      ...(options ? { options } : {}), // pilihan bila ada
      ...(typeof item.required === "boolean" ? { required: item.required } : {}), // wajib bila diketahui
      ...(context ? { context } : {}), // konteks bila ada
      // STATUS UAT-027: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat027UploadHelperQuestion.test.ts) | E2E BELUM
      // Label "Kolom wajib tanpa label N" hanya dibuat perencana untuk kolom yang labelnya tidak terbaca. Log lama mencatat sebagian
      // kolom itu dengan reason "free_text" (kontrol pencarian teks, bukti dari ekstensi), dan kartu lalu meminta jawaban untuk kolom yang
      // tidak bisa ditunjuk pengguna. Reason itu bersama labelnya diperlakukan sama dengan reason "no_label" (UAT-058). Label saja tanpa
      // reason tetap dianggap kolom biasa, seperti keputusan UAT-058 (tidak ada bukti dari ekstensi).
      ...(item.reason === "no_label" || (item.reason === "free_text" && UNLABELED_LABEL_RE.test(label)) ? { reason: "no_label" as const } : {}),
    });
    // Berhenti di batas jumlah pertanyaan.
    if (out.length >= MAX_QUESTIONS) break;
  }
  // Kembalikan daftar.
  return out;
}

/**
 * Fakta percobaan agen yang cukup untuk memutuskan apakah pertanyaan masih perlu dijawab: `log_status` dan `questions`.
 */
/** Fakta percobaan agen yang dibutuhkan untuk memutuskan apakah pertanyaan masih perlu dijawab. */
export interface QuestionFacts {
  log_status?: string | null; // status log percobaan
  questions?: PendingQuestion[]; // daftar pertanyaan dari log
}

/**
 * Daftar pertanyaan yang masih terbuka menurut percobaan: kosong bila fakta tidak ada, bukan array, atau percobaan sudah `success` atau `submit_unverified` (kirim belum terkonfirmasi).
 * Dasar bagi tiga fungsi `questionsTo*` di bawah. Kalau diubah: menghapus pengecualian membuat kartu menanyakan jawaban untuk lamaran yang sudah terkirim, dan bisa memicu kirim ulang.
 */
function openQuestions(facts: QuestionFacts | null | undefined): PendingQuestion[] {
  // Tanpa daftar pertanyaan: kosong.
  if (!facts || !Array.isArray(facts.questions)) return [];
  // Log sudah success atau kirim belum terkonfirmasi: tidak ada pertanyaan terbuka.
  if (facts.log_status === "success" || facts.log_status === "submit_unverified") return [];
  // Selain itu: daftar pertanyaan dari log.
  return facts.questions;
}

/**
 * Pertanyaan yang masih perlu dijawab di Applify: pertanyaan terbuka kecuali `secret_skip` dan `file`. `.filter(...)` menyisakan elemen yang memenuhi kondisi.
 */
/**
 * Pertanyaan yang masih perlu dijawab menurut percobaan terbaru. Percobaan yang sudah terkirim (success) atau
 * yang kirimnya belum terkonfirmasi (submit_unverified) tidak lagi butuh jawaban: bertanya di situ menyesatkan
 * dan bisa memicu kirim ulang. Kolom rahasia (`secret_skip`) dan berkas yang diunggah sendiri (`file`) tidak ikut:
 * keduanya tidak dijawab di Applify.
 */
export function questionsToAnswer(facts: QuestionFacts | null | undefined): PendingQuestion[] {
  // Pertanyaan yang bisa dijawab di Applify: bukan secret_skip dan bukan file.
  return openQuestions(facts).filter((q) => q.kind !== "secret_skip" && q.kind !== "file");
}

/**
 * Kolom rahasia (`secret_skip`) yang harus diisi pengguna sendiri di halaman lowongan.
 */
/** Kolom rahasia yang dibiarkan kosong oleh ekstensi dan harus diisi pengguna sendiri di halaman lowongan. Aturan gerbang sama dengan questionsToAnswer. */
export function questionsToSelfFill(facts: QuestionFacts | null | undefined): PendingQuestion[] {
  // Pertanyaan kolom rahasia yang diisi pengguna sendiri.
  return openQuestions(facts).filter((q) => q.kind === "secret_skip");
}

/**
 * Berkas (`file`) yang harus diunggah pengguna sendiri di tab lowongan.
 */
/** Berkas yang tidak terpasang otomatis dan harus diunggah pengguna sendiri di tab lowongan. Aturan gerbang sama dengan questionsToAnswer. */
export function questionsToUpload(facts: QuestionFacts | null | undefined): PendingQuestion[] {
  // Pertanyaan berkas yang diunggah pengguna sendiri.
  return openQuestions(facts).filter((q) => q.kind === "file");
}

/**
 * Kalimat petunjuk unggah dari label ekstensi. Label seperti "Unggah CV secara manual" dipangkas awalan "Unggah " dan akhiran " secara manual" (regex `/^unggah\s+/i`, `/\s+secara manual$/i`) lalu disisipkan ke kalimat; bila kosong dipakai kata "berkas".
 * `String(label ?? "")` aman terhadap null. Nilai kembali: string.
 */
/**
 * Petunjuk untuk pertanyaan berkas. Label dari ekstensi berbentuk "Unggah CV secara manual": awalan "Unggah" dan akhiran
 * "secara manual" dibuang supaya kalimatnya tidak berulang. Label lain dipakai apa adanya.
 */
export function fileUploadInstruction(label: string): string {
  // Nama berkas yang diminta, diambil dari label.
  const target =
    String(label ?? "") // label sebagai teks
      .replace(/\s+/g, " ") // rapikan spasi
      .trim() // buang spasi di tepi
      .replace(/^unggah\s+/i, "") // buang awalan "unggah"
      .replace(/\s+secara manual$/i, "") // buang akhiran "secara manual"
      .trim() || "berkas"; // buang spasi di tepi; kosong menjadi "berkas"
  // Kalimat petunjuk unggah sendiri.
  return `Unggah ${target} sendiri di tab lowongan yang dibuka ekstensi, lalu tekan Kirim di sana.`;
}

/**
 * True bila pertanyaan wajib dijawab: `required !== false`, jadi log lama dan log worker (tanpa bidang `required`) dianggap wajib; hanya `required: false` yang boleh dikosongkan.
 */
/** Pertanyaan bertanda `required: false` boleh dikosongkan. Tanpa tanda itu (log lama dan log worker) pertanyaan wajib dijawab. */
export const isRequiredQuestion = (q: PendingQuestion): boolean => q.required !== false;

/**
 * True untuk kolom wajib tanpa label (`reason: "no_label"`).
 *
 * Pengguna tidak tahu kolom mana yang dimaksud dan jawabannya tidak pernah cocok dengan kolom di halaman, jadi meminta jawaban adalah jalan buntu: pertanyaan ditampilkan sebagai keterangan saja, tidak divalidasi, tidak disimpan, dan tidak menahan jalankan ulang.
 * Kalau diubah: kode berstatus BEKU (UAT-058, lolos E2E); jangan ubah tanpa tugas yang menyebutnya.
 */
// STATUS UAT-058: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
/**
 * Kolom wajib tanpa label ("Kolom wajib tanpa label 2", `reason: no_label`): ekstensi tidak bisa membaca label kolomnya, jadi
 * pengguna tidak tahu kolom mana yang dimaksud dan jawabannya tidak pernah cocok dengan kolom di halaman (perencana mencari
 * jawaban tersimpan lewat label kolom, yang kosong). Meminta jawaban adalah jalan buntu: pertanyaan ini tetap ditampilkan sebagai
 * keterangan, tanpa kolom isian, tidak divalidasi, tidak pernah disimpan ke bank jawaban, dan tidak menahan jalankan ulang.
 */
export const isUnlabeledQuestion = (q: PendingQuestion): boolean => q.reason === "no_label";
// Teks catatan kolom tanpa label.
export const UNLABELED_QUESTION_NOTE =
  "Kolom ini tidak berlabel di halaman lowongan; agen akan membacanya ulang saat dijalankan lagi."; // isi catatan

/**
 * True bila semua pertanyaan di formulir berupa kolom tanpa label (daftar tidak kosong dan `every(isUnlabeledQuestion)`): kartu boleh menyimpan dan menjalankan ulang tanpa satu pun jawaban.
 */
/** Kartu boleh menyimpan dan menjalankan ulang tanpa satu pun jawaban: semua pertanyaan di formulirnya kolom tanpa label. */
export const mayRerunWithoutAnswers = (questions: readonly PendingQuestion[] | null | undefined): boolean =>
  // Boleh dijalankan ulang tanpa jawaban bila ada pertanyaan dan semuanya tanpa label.
  Array.isArray(questions) && questions.length > 0 && questions.every(isUnlabeledQuestion);

/**
 * Jawaban awal untuk kolom isian.
 *
 * Parameter: `questions`, `saved` (peta kunci -> jawaban tersimpan, boleh null). Nilai kembali: peta kunci -> teks; kosong ("") untuk yang tidak punya jawaban cocok.
 * Jawaban tersimpan dipakai hanya bila: pertanyaan bukan rahasia/berkas/tanpa label; kunci benar-benar milik `saved` (`hasOwn`); nilai berupa teks tak kosong dan tidak lebih dari `MAX_ANSWER_LENGTH`; untuk `check` harus "Yes"/"No"; untuk select/radio
 * dengan pilihan harus salah satu pilihan. Selain itu dibiarkan kosong.
 * Efek samping: tidak ada.
 * Kalau diubah: bila validasi pilihan dihapus, jawaban lama yang tidak ada di formulir baru terisi dan membuat agen gagal memilih.
 */
/** Jawaban awal per kunci: jawaban tersimpan yang masih cocok dengan pertanyaannya, selain itu kosong. */
export function initialAnswers(questions: readonly PendingQuestion[], saved: Record<string, string> | null | undefined): Record<string, string> {
  // Wadah jawaban awal.
  const out: Record<string, string> = {};
  // Untuk tiap pertanyaan.
  for (const q of questions ?? []) {
    // Mulai dengan jawaban kosong.
    out[q.key] = "";
    // Kolom rahasia, berkas, dan kolom tanpa label (UAT-058) tidak pernah diisi dari jawaban tersimpan.
    if (q.kind === "secret_skip" || q.kind === "file" || isUnlabeledQuestion(q)) continue;
    // Tanpa jawaban tersimpan atau kunci tak ada: lewati.
    if (!isRecord(saved) || !hasOwn(saved, q.key)) continue;
    // Nilai tersimpan.
    const value = saved[q.key];
    // Bukan teks: lewati.
    if (typeof value !== "string") continue;
    // Buang spasi di tepi.
    const text = value.trim();
    // Kosong atau terlalu panjang: lewati.
    if (!text || text.length > MAX_ANSWER_LENGTH) continue;
    // Kotak centang harus Yes atau No.
    if (q.kind === "check" && text !== ANSWER_YES && text !== ANSWER_NO) continue;
    // Select atau radio harus salah satu pilihan.
    if ((q.kind === "select" || q.kind === "radio") && q.options && !q.options.includes(text)) continue;
    // Pakai jawaban tersimpan.
    out[q.key] = text;
  }
  // Kembalikan.
  return out;
}

/**
 * Hasil validasi: `ok` (semua valid) dan `errors` (pesan galat per kunci pertanyaan, hanya yang bermasalah).
 */
export interface AnswerValidation {
  ok: boolean; // ok bila tidak ada galat
  /** Pesan galat per kunci pertanyaan; hanya pertanyaan yang bermasalah. */
  errors: Record<string, string>;
}

// Pesan galat validasi jawaban: kosong, terlalu panjang (memakai batas 2000), pilih pilihan, pilih Ya atau Tidak.
export const ERROR_EMPTY = "Isi jawaban ini.";
export const ERROR_TOO_LONG = `Jawaban terlalu panjang. Maksimal ${MAX_ANSWER_LENGTH} karakter.`; // pesan: jawaban terlalu panjang
export const ERROR_CHOOSE_OPTION = "Pilih salah satu pilihan."; // pesan: pilih salah satu
export const ERROR_CHOOSE_YES_NO = "Pilih Ya atau Tidak."; // pesan: pilih Ya atau Tidak

/**
 * Jawaban bersih untuk satu kunci: string yang sudah di-`trim`, atau "" bila `answers` bukan objek, kunci tidak ada, atau nilai bukan teks.
 */
function answerOf(answers: Record<string, string> | null | undefined, key: string): string {
  // Bukan objek atau kunci tidak ada: kosong.
  if (!isRecord(answers) || !hasOwn(answers, key)) return "";
  // Nilai.
  const value = answers[key];
  // Teks di-trim; selain itu kosong.
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Memvalidasi jawaban pengguna sebelum disimpan.
 *
 * Parameter: `questions`, `answers` (peta kunci -> teks). Nilai kembali: `{ ok, errors }`.
 * Aturan per pertanyaan (kolom rahasia, berkas, dan tanpa label dilewati): kosong dan wajib -> galat ("Pilih Ya atau Tidak" untuk check, "Pilih salah satu pilihan" untuk select/radio dengan pilihan, selain itu "Isi jawaban ini"); kosong dan opsional -> boleh;
 * terlalu panjang -> galat; check bukan Yes/No -> galat; select/radio di luar pilihan -> galat. `ok` = tidak ada galat (`Object.keys(errors).length === 0`).
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus pemeriksaan pilihan membuat jawaban yang tak cocok dengan formulir tersimpan dan agen gagal mengisinya.
 */
/**
 * Setiap pertanyaan wajib butuh jawaban tidak kosong, paling panjang 2000 karakter. Select dan radio dengan
 * pilihan harus dijawab dengan salah satu pilihan, dan check dengan "Yes" atau "No". Pertanyaan opsional
 * (`required: false`) boleh kosong, tetapi bila diisi aturan yang sama berlaku. Kolom rahasia (`secret_skip`)
 * dan berkas (`file`) tidak divalidasi. Bentuk yang tidak dikenal tidak melempar galat: dianggap belum dijawab.
 */
export function validateAnswers(questions: readonly PendingQuestion[], answers: Record<string, string> | null | undefined): AnswerValidation {
  // Wadah galat per kunci.
  const errors: Record<string, string> = {};
  // Untuk tiap pertanyaan.
  for (const q of questions ?? []) {
    // Kolom tanpa label (UAT-058) tidak divalidasi: tidak ada kolom isian untuknya dan ia tidak menahan jalankan ulang.
    if (q.kind === "secret_skip" || q.kind === "file" || isUnlabeledQuestion(q)) continue;
    // Jawaban sekarang.
    const text = answerOf(answers, q.key);
    // Kosong:
    if (!text) {
      // Tidak wajib: lewati.
      if (!isRequiredQuestion(q)) continue;
      // Wajib: pesan sesuai jenis.
      errors[q.key] = q.kind === "check" ? ERROR_CHOOSE_YES_NO : (q.kind === "select" || q.kind === "radio") && q.options ? ERROR_CHOOSE_OPTION : ERROR_EMPTY;
    // Terlalu panjang:
    } else if (text.length > MAX_ANSWER_LENGTH) {
      // Galat jawaban terlalu panjang.
      errors[q.key] = ERROR_TOO_LONG;
    // Kotak centang bukan Yes atau No:
    } else if (q.kind === "check" && text !== ANSWER_YES && text !== ANSWER_NO) {
      // Galat pilih Ya atau Tidak.
      errors[q.key] = ERROR_CHOOSE_YES_NO;
    // Select atau radio di luar pilihan:
    } else if ((q.kind === "select" || q.kind === "radio") && q.options && !q.options.includes(text)) {
      // Galat pilih salah satu.
      errors[q.key] = ERROR_CHOOSE_OPTION;
    }
  }
  // Valid bila tidak ada galat.
  return { ok: Object.keys(errors).length === 0, errors };
}

/**
 * Satu baris untuk tabel `user_form_answers`: `question_key`, `question_label`, `answer`.
 */
export interface AnswerRow {
  question_key: string; // kunci pertanyaan
  question_label: string; // label pertanyaan
  answer: string; // jawaban
}

/**
 * Mengubah jawaban pengguna menjadi baris database.
 *
 * Parameter: `questions`, `answers`, `approvalId` (opsional). Nilai kembali: `AnswerRow[]`.
 * Langkah per pertanyaan (rahasia/berkas/tanpa label dilewati): ambil jawaban, potong ke batas; kosong dilewati; kunci = `consentAnswerKey(approvalId, questionKey(label))` bila `approvalId` ada DAN label pertanyaan persetujuan, selain itu kunci pertanyaan biasa (bank umum);
 * label dipotong ke `MAX_LABEL_LENGTH`.
 * Efek samping: tidak ada (penyimpanan dilakukan service).
 * Kalau diubah: tanpa `approvalId` semua jawaban masuk bank umum; jawaban persetujuan jadi dipakai ulang di lowongan lain, yang tidak boleh terjadi.
 */
/**
 * Baris untuk tabel user_form_answers. Pertanyaan tanpa jawaban tidak ikut; teks dipangkas ke batas kolom.
 * Dengan `approvalId`, jawaban pertanyaan persetujuan (`isConsentAnswerLabel`) ditulis dengan kunci terikat pada
 * persetujuan itu, sama dengan jalur panel ekstensi, sehingga perencana menemukannya pada isi ulang berikutnya dan
 * jawaban itu tidak pernah dipakai ulang di lowongan lain. Tanpa `approvalId`, semua baris masuk bank umum.
 */
export function answersToRows(
  questions: readonly PendingQuestion[], // pertanyaan
  answers: Record<string, string> | null | undefined, // jawaban per kunci
  approvalId?: string | null // id persetujuan (untuk kunci persetujuan khusus)
): AnswerRow[] { // hasil: baris siap disimpan
  // Wadah hasil.
  const rows: AnswerRow[] = [];
  // Untuk tiap pertanyaan.
  for (const q of questions ?? []) {
    // Lewati yang tidak dijawab di Applify.
    if (q.kind === "secret_skip" || q.kind === "file" || isUnlabeledQuestion(q)) continue;
    // Jawaban dipotong sesuai batas.
    const text = answerOf(answers, q.key).slice(0, MAX_ANSWER_LENGTH);
    // Lewati yang kosong.
    if (!text) continue;
    // Kunci: pertanyaan persetujuan memakai kunci khusus per persetujuan; selain itu kunci pertanyaan.
    const key = approvalId && isConsentAnswerLabel(q.label) ? consentAnswerKey(approvalId, questionKey(q.label)) : q.key.slice(0, MAX_KEY_LENGTH);
    // Tambahkan baris.
    rows.push({ question_key: key, question_label: q.label.slice(0, MAX_LABEL_LENGTH), answer: text });
  }
  // Kembalikan baris.
  return rows;
}

/**
 * Baris jawaban tersimpan yang dibutuhkan penjaga pengulangan: `question_key`, `answer`, `updated_at`.
 */
/** Baris jawaban tersimpan yang dibutuhkan penjaga pengulangan (bentuk `SavedAnswer` di formAnswerService). */
export interface SavedAnswerFacts {
  question_key: string; // kunci pertanyaan
  answer: string; // jawaban tersimpan
  updated_at?: string | null; // kapan terakhir diubah
}

/**
 * Penjaga pengulangan: pertanyaan yang jawabannya SUDAH tersimpan sebelum percobaan terbaru, tetapi percobaan itu tetap melaporkannya belum terjawab.
 *
 * Parameter: `questions`, `saved` (baris jawaban tersimpan), `ctx` (`approvalId`, `ranAt` = waktu percobaan). Nilai kembali: `Set<string>` berisi `question.key`.
 * Langkah: bila `ranAt` tidak terbaca atau tidak ada jawaban tersimpan -> himpunan kosong. Susun `Map` kunci -> baris. Fungsi dalam `before(row)` true bila baris punya jawaban tak kosong dan `updated_at` lebih awal dari `ranAt`.
 * Untuk tiap pertanyaan (rahasia/berkas/tanpa label dilewati): bila pertanyaan persetujuan, cek HANYA dua kunci terikat persetujuan ini (baru dan lama); selain itu cek bank umum menurut kunci, dan jawaban pilihan harus salah satu pilihan.
 * Efek samping: tidak ada.
 * Kalau diubah: bila pertanyaan persetujuan memakai bank umum, jawaban untuk persetujuan lain bisa dianggap menjawab persetujuan ini. Bila syarat `at < ran` dihapus, jawaban yang baru ditulis (belum pernah dicoba agen) juga dianggap sudah dicoba.
 */
/**
 * Pertanyaan yang jawabannya SUDAH tersimpan sebelum percobaan terbaru (`ranAt`), tetapi percobaan itu tetap
 * melaporkannya belum terjawab. Menjawab dan menjalankan lagi tidak akan mengubah apa pun untuk pertanyaan ini
 * (ekstensi tidak bisa mengisinya, atau pilihannya tidak ada di halaman), jadi kartu tidak boleh menanyakannya lagi.
 * Hasilnya himpunan `question.key`.
 *
 * Pertanyaan persetujuan hanya dihitung dari baris terikat persetujuan ini (kunci baru atau lama): baris bank umum
 * tidak membuktikan jawaban untuk persetujuan ini. Pertanyaan lain dihitung dari bank umum menurut kuncinya, dan
 * jawaban pilihan harus salah satu pilihan di formulir (jawaban yang tak cocok perlu dikoreksi pengguna, bukan macet).
 * Baris tanpa waktu, atau yang ditulis sesudah `ranAt`, tidak dihitung: jawaban itu belum dicoba oleh percobaan mana pun.
 */
export function answeredButStillAsked(
  questions: readonly PendingQuestion[], // pertanyaan yang diminta agen
  saved: readonly SavedAnswerFacts[] | null | undefined, // jawaban tersimpan
  ctx: { approvalId: string; ranAt: string | null | undefined } // id persetujuan dan waktu percobaan
): Set<string> { // hasil: himpunan kunci pertanyaan
  // Himpunan hasil.
  const out = new Set<string>();
  // Waktu percobaan dalam milidetik.
  const ran = typeof ctx.ranAt === "string" ? Date.parse(ctx.ranAt) : NaN;
  // Tanpa waktu valid atau tanpa jawaban tersimpan: kosong.
  if (!Number.isFinite(ran) || !Array.isArray(saved) || saved.length === 0) return out;
  // Indeks jawaban per kunci pertanyaan.
  const byKey = new Map<string, SavedAnswerFacts>();
  // Isi indeks.
  for (const row of saved) if (row && typeof row.question_key === "string") byKey.set(row.question_key, row);
  // Fungsi `before`: jawaban ada dan disimpan sebelum percobaan berjalan.
  const before = (row: SavedAnswerFacts | undefined): boolean => {
    // Baris tidak sah: false.
    if (!row || typeof row.answer !== "string" || !row.answer.trim() || typeof row.updated_at !== "string") return false;
    // Waktu simpan.
    const at = Date.parse(row.updated_at);
    // True bila waktu simpan lebih awal dari percobaan.
    return Number.isFinite(at) && at < ran;
  };
  // Untuk tiap pertanyaan.
  for (const q of questions ?? []) {
    // Lewati yang tidak dijawab di Applify.
    if (q.kind === "secret_skip" || q.kind === "file" || isUnlabeledQuestion(q)) continue;
    // Pertanyaan persetujuan:
    if (isConsentAnswerLabel(q.label)) {
      // Kunci pertanyaan.
      const qKey = questionKey(q.label);
      // Dua kemungkinan kunci: baru dan lama.
      const keys = [consentAnswerKey(ctx.approvalId, qKey), legacyConsentAnswerKey(ctx.approvalId, qKey)];
      // Bila salah satu tersimpan sebelum percobaan: tandai sudah dijawab.
      if (keys.some((k) => before(byKey.get(k)))) out.add(q.key);
      // Lanjut ke pertanyaan berikutnya.
      continue;
    }
    // Baris jawaban tersimpan.
    const row = byKey.get(q.key);
    // Bukan jawaban sebelum percobaan: lewati.
    if (!before(row)) continue;
    // Teks jawaban.
    const text = (row as SavedAnswerFacts).answer.trim();
    // Jawaban di luar pilihan: lewati.
    if ((q.kind === "select" || q.kind === "radio") && q.options && !q.options.includes(text)) continue;
    // Kotak centang bukan Yes atau No: lewati.
    if (q.kind === "check" && text !== ANSWER_YES && text !== ANSWER_NO) continue;
    // Tandai: agen menanyakan lagi padahal sudah dijawab.
    out.add(q.key);
  }
  // Kembalikan himpunan.
  return out;
}

/**
 * Teks tombol "Ubah jawaban" dan petunjuknya: membuka kolom jawaban lagi untuk pertanyaan yang jawabannya sudah tersimpan tetapi tidak cocok dengan pilihan di halaman lowongan.
 */
// STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
/** Tombol di pertanyaan "sudah dijawab tetapi tidak terisi": membuka kolom jawabannya lagi untuk dikoreksi. */
export const EDIT_ANSWER_LABEL = "Ubah jawaban";
export const EDIT_ANSWER_HINT =
  "Bila jawaban tersimpan itu tidak cocok dengan pilihan di halaman lowongan, ubah jawabannya lalu jalankan ekstensi lagi."; // isi petunjuk: ubah jawaban lalu jalankan ekstensi lagi

/**
 * Membagi pertanyaan menjadi `open` (punya kolom jawaban) dan `answered` (hanya dijelaskan).
 *
 * Parameter: `questions`, `answeredKeys` (kunci yang jawabannya sudah tersimpan tetapi tetap tidak terisi), `editing` (kunci yang sedang diubah pengguna lewat "Ubah jawaban"). Pertanyaan masuk `answered` bila kuncinya di `answeredKeys` dan tidak di `editing`.
 * Tujuannya mencegah putaran tanpa akhir, tetapi pengguna tetap bisa memperbaiki jawaban lama yang keliru (mis. kota padahal kolom meminta negara).
 * Efek samping: tidak ada.
 */
/**
 * Membagi pertanyaan menjadi yang punya kolom jawaban (`open`) dan yang hanya dijelaskan (`answered`). Pertanyaan yang
 * jawabannya sudah tersimpan tetapi tetap tidak terisi (`answeredKeys`) tidak ditanyakan lagi supaya tidak berputar tanpa
 * akhir, kecuali pengguna sendiri memilih Ubah jawaban (`editing`): jawaban lama bisa keliru, misalnya kota padahal
 * kolom meminta negara, dan pengguna tidak punya jalan lain untuk memperbaikinya dari kartu.
 */
export function partitionAnswered(
  questions: readonly PendingQuestion[], // pertanyaan
  answeredKeys: ReadonlySet<string>, // kunci yang sudah dijawab
  editing: ReadonlySet<string>, // kunci yang sedang diedit
): { open: PendingQuestion[]; answered: PendingQuestion[] } { // hasil: terbuka dan sudah dijawab
  // Daftar terbuka.
  const open: PendingQuestion[] = [];
  // Daftar sudah dijawab.
  const answered: PendingQuestion[] = [];
  // Untuk tiap pertanyaan.
  for (const q of questions ?? []) {
    // Sudah dijawab dan tidak sedang diedit: ke daftar sudah dijawab.
    if (answeredKeys.has(q.key) && !editing.has(q.key)) answered.push(q);
    // Selain itu: ke daftar terbuka.
    else open.push(q);
  }
  // Kembalikan kedua daftar.
  return { open, answered };
}

// ---- Pesan untuk pengguna ----

// Kumpulan teks pesan untuk pengguna (tabel jawaban belum ada, agen dijalankan ulang, jawaban ekstensi tersimpan, label "isi sendiri", jawaban tersimpan tetapi tidak terisi, tanpa jawaban sama sekali).
export const ANSWERS_TABLE_MISSING_TEXT = "Jawaban tersimpan belum tersedia.";
export const RERUN_STARTED_TEXT = "Agen berjalan lagi dengan jawabanmu."; // pesan: agen berjalan lagi
/** Jawaban untuk log Ekstensi Browser: tidak ada tugas worker yang dijalankan ulang, pengguna mengisi ulang dari panel ekstensi. */
export const EXTENSION_ANSWERS_SAVED_TEXT =
  "Jawaban tersimpan. Kembali ke tab lowongan lalu klik Simpan jawaban dan isi ulang di panel Applify."; // isi pesan: simpan jawaban dan isi ulang di panel
export const SELF_FILL_LABEL = "Isi sendiri di halaman lowongan"; // label tombol isi sendiri
/**
 * Jawaban sudah tersimpan dan dipakai oleh percobaan terbaru, tetapi kolomnya tetap tidak terisi. Menjawab lagi dan
 * menjalankan ulang hanya mengulang hasil yang sama, jadi pengguna diminta mengisinya langsung di halaman.
 */
export const ANSWER_SAVED_NOT_FILLED_TEXT =
  "Jawabanmu sudah tersimpan, tetapi kolom ini belum bisa diisi otomatis. Isi langsung di halaman lalu kirim."; // isi pesan: jawaban tersimpan tetapi kolom belum bisa diisi otomatis
export const ERROR_NO_ANSWERS = "Isi minimal satu jawaban dulu."; // pesan: isi minimal satu jawaban

/**
 * Mengenali galat Supabase "tabel user_form_answers belum ada" (migrasi belum dijalankan): kode Postgres `42P01` (undefined_table), kode PostgREST `PGRST205`, atau pesan yang menyebut nama tabel itu. Bila `err` bukan objek, cek apakah string memuat nama tabel.
 * Efek samping: tidak ada. Kalau diubah: kegagalan mengenali galat ini membuat pengguna melihat galat teknis, bukan "Jawaban tersimpan belum tersedia".
 */
/**
 * Galat Supabase karena tabel user_form_answers belum ada (migrasi belum dijalankan): kode Postgres 42P01,
 * kode PostgREST PGRST205, atau pesan yang menyebut nama tabelnya.
 */
export function isMissingAnswersTable(err: unknown): boolean {
  // Galat bukan objek: cek apakah teks menyebut tabel user_form_answers.
  if (!isRecord(err)) return typeof err === "string" && err.includes("user_form_answers");
  // Kode galat.
  const code = typeof err.code === "string" ? err.code : "";
  // Kode Postgres 42P01 (tabel tidak ada) atau PGRST205: tabel jawaban belum ada.
  if (code === "42P01" || code === "PGRST205") return true;
  // Pesan galat.
  const message = typeof err.message === "string" ? err.message : "";
  // Pesan menyebut tabel user_form_answers.
  return message.includes("user_form_answers");
}

/**
 * Pesan singkat untuk status HTTP dari `POST /api/approvals/:id/rerun` (menjalankan ulang agen): 404 tidak ditemukan, 409 belum bisa dijalankan lagi, 410 kedaluwarsa, 422 tidak ada tugas yang bisa dijalankan, 429 terlalu sering.
 * Nilai kembali: pesan, atau `undefined` untuk status lain (jaringan, 5xx) yang dijelaskan pemanggil. `switch/case` = rangkaian `if` pada satu nilai.
 */
/**
 * Status HTTP dari POST /api/approvals/:id/rerun -> pesan singkat. undefined berarti status lain
 * (jaringan, 5xx), yang dijelaskan pemanggil.
 */
export function rerunStatusMessage(status: number | undefined): string | undefined {
  // Pesan menurut status HTTP.
  switch (status) {
    // 404: tidak ditemukan.
    case 404:
      return "Persetujuan ini tidak ditemukan."; // pesan
    // 409: tidak bisa dijalankan lagi.
    case 409:
      return "Agen belum bisa dijalankan lagi. Lamaran mungkin sudah terkirim, belum disetujui, atau agen masih bekerja. Muat ulang halaman untuk melihat statusnya."; // pesan
    // 410: kedaluwarsa.
    case 410:
      return "Persetujuan ini sudah kedaluwarsa. Ajukan lamaran lagi dari halaman Lowongan."; // pesan
    // 422: tidak ada tugas.
    case 422:
      return "Tidak ada tugas agen yang bisa dijalankan lagi untuk persetujuan ini."; // pesan
    // 429: terlalu sering.
    case 429:
      return "Agen sudah dijalankan ulang terlalu sering. Coba lagi nanti."; // pesan
    // Status lain: tanpa pesan khusus.
    default:
      return undefined; // undefined
  }
}

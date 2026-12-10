/**
 * =====================================================================================================
 * answerReview.ts : logika murni untuk kartu "jawaban formulir" di layar persetujuan (approval)
 * =====================================================================================================
 *
 * PERAN FILE
 * Saat agen Applify menyiapkan lamaran, backend ikut menyusun jawaban untuk pertanyaan formulir lowongan
 * (nama, gaji harapan, "kenapa tertarik", dan seterusnya). Jawaban itu disimpan di kolom
 * `approval_requests.answers` (tipe jsonb di Postgres, mirip kolom JSON di MySQL). File ini TIDAK menampilkan
 * apa-apa. Ia hanya berisi fungsi kecil yang:
 *   - membersihkan data jawaban dari API supaya bentuknya pasti (normalizeAnswers),
 *   - menilai seberapa yakin agen (confidence) dan kartu mana yang wajib diperiksa manusia,
 *   - mengatur aturan menyunting jawaban di kartu,
 *   - menyiapkan petunjuk di dekat tombol "Konfirmasi Tolak".
 *
 * POSISI DI ALUR APPLIFY
 *   backend/services/approval-answers.service.ts   (menyusun jawaban + confidence + needs_review + source)
 *     -> kolom approval_requests.answers            (Supabase/Postgres)
 *     -> src/components/ApprovalReviewModal.tsx     (halaman /approvals: tampil, sunting, tolak)
 *     -> src/components/AIApplyModal.tsx            (modal "Lamar dengan AI", memakai sebagian fungsi yang sama)
 *     -> file ini                                    (dipanggil oleh kedua komponen di atas)
 * Ini bagian dari human-in-the-loop: lamaran tidak terkirim sebelum pengguna menyetujui, dan kartu yang
 * `needsAttention` adalah kartu yang paling perlu dilihat dulu. Tes: tests/answerReview.test.ts,
 * tests/answerEdit.test.ts, tests/answerNote.test.ts, tests/answerReason.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * File ini mirip class Helper atau accessor di model Eloquent: merapikan data sebelum sampai ke view Blade.
 * `normalizeAnswers` mirip `prepareForValidation()` di FormRequest: apa pun yang masuk dipaksa menjadi
 * bentuk yang pasti, dan data yang tidak masuk akal dibuang diam-diam.
 *
 * DAFTAR ISI
 *   REJECT_REASON_HINT, rejectReasonHint()  : petunjuk alasan penolakan wajib diisi
 *   ConfidenceLevel, AnswerSource, ApprovalAnswer : tipe data jawaban
 *   CONFIDENCE_HIGH_ABOVE, CONFIDENCE_LOW_BELOW, confidenceLevel() : ambang 0.8 dan 0.5
 *   LEVEL_LABEL, SOURCE_LABEL               : teks Indonesia untuk tingkat dan asal jawaban
 *   needsAttention(), countNeedingAttention() : kartu mana yang harus diperiksa pengguna
 *   normalizeAnswers()                      : pembersih data `answers` dari API
 *   MAX_ANSWER_EDIT_LENGTH, editableQuestionSet(), canEditAnswer(), answerDraftError(), answerDraftChanged() :
 *                                              aturan menyunting jawaban
 *   showsConfidence(), applyLocalAnswerEdit() : tampilan keyakinan dan hasil sunting di layar
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa confidence tepat 0.8 tidak dianggap tinggi?"
 *    Jawab: syaratnya `confidence > 0.8` (lebih besar, bukan sama dengan). Jadi 0.8 jatuh ke "sedang". Begitu
 *    juga 0.5: syarat rendah adalah `< 0.5`, sehingga 0.5 tetap "sedang". Angka ini sama dengan backend.
 * 2. "Apa yang terjadi bila `answers` dari API null, string JSON rusak, atau bentuknya aneh?"
 *    Jawab: normalizeAnswers mengembalikan daftar kosong (tidak melempar galat). Item yang bukan objek atau
 *    tidak punya `question` bertipe teks dilewati satu per satu.
 * 3. "Bagaimana kalau server tidak mengirim `needs_review`?"
 *    Jawab: dibaca `!== false`, jadi hanya `false` yang eksplisit yang dianggap aman. Nilai hilang berarti
 *    kartu tetap diperiksa. Pilihan ini sengaja berhati-hati.
 * 4. "Kenapa file ini tidak punya import sama sekali?"
 *    Jawab: sesuai catatan lama di bawah, supaya bisa dijalankan `node --test` tanpa bundler (Vite).
 *
 * Catatan asli penulis file ini ada di blok komentar berikutnya.
 */

/**
 * Helpers for the form answers shown on the approval screen (approval_requests.answers).
 * The backend prepares them from FormAutofillService (backend/services/approval-answers.service.ts)
 * with a confidence 0..1, a needs_review flag and the source of each answer.
 *
 * Plain TypeScript with no imports, so it runs under `node --test` without a bundler.
 */

/**
 * Teks petunjuk tetap yang muncul bila pengguna membuka form tolak tetapi belum menulis alasan.
 * Dipisah menjadi konstanta supaya teksnya bisa dipakai ulang oleh komponen dan oleh tes.
 * Kalau diubah: hanya teks di layar yang berubah; tidak ada logika yang bergantung pada isinya.
 */
export const REJECT_REASON_HINT ='Alasan wajib diisi dulu. Tulis di kolom "Kenapa ditolak?" di atas, lalu tombol Konfirmasi Tolak aktif.';

/**
 * Memutuskan apakah petunjuk "alasan wajib diisi" perlu ditampilkan.
 *
 * Parameter:
 *  - showRejectForm: true bila form tolak sedang terbuka.
 *  - reason: isi kolom "Kenapa ditolak?" saat ini.
 * Nilai kembali: REJECT_REASON_HINT bila form terbuka DAN alasan kosong (atau hanya spasi); selain itu null.
 *
 * Kasus tepi: `reason.trim()` membuang spasi, jadi alasan "   " tetap dianggap kosong.
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: bila `!reason.trim()` dihapus, petunjuk tidak pernah hilang saat alasan sudah diketik
 * (atau sebaliknya, hilang walau hanya spasi, tergantung perubahannya).
 */
export function rejectReasonHint(showRejectForm: boolean, reason: string): string | null {
  // Petunjuk tampil hanya bila form tolak terbuka dan alasan masih kosong (setelah trim); selain itu null.
  return showRejectForm && !reason.trim() ? REJECT_REASON_HINT : null;
}

/**
 * ConfidenceLevel: tiga tingkat keyakinan agen terhadap satu jawaban. `"high" | "medium" | "low"` adalah
 * union type literal TypeScript: variabel bertipe ini hanya boleh bernilai salah satu dari tiga teks itu
 * (mirip enum di PHP 8.1, tetapi tanpa kelas).
 */
export type ConfidenceLevel = "high" | "medium" | "low";

/**
 * AnswerSource: dari mana sebuah jawaban berasal, dipakai untuk label "Dari Profil", "Ditulis AI", dan seterusnya.
 *  - "rule"    : dari Pengaturan Agen milik pengguna (mis. gaji harapan yang sudah diset).
 *  - "profile" : dari data profil pengguna.
 *  - "ai"      : ditulis model AI.
 *  - "default" : tidak ada data sama sekali (jawaban kosong atau bawaan).
 *  - "user"    : ditulis atau disunting pengguna sendiri di kartu persetujuan.
 */
// STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
// "user": jawaban yang ditulis atau disunting pengguna sendiri di kartu persetujuan.
export type AnswerSource = "rule" | "profile" | "ai" | "default" | "user";

/**
 * ApprovalAnswer: bentuk SATU kartu jawaban setelah dibersihkan. Daftar kartu inilah yang ditampilkan di
 * layar persetujuan (satu pertanyaan formulir = satu kartu). `interface` di TypeScript hanya deskripsi bentuk
 * objek saat kompilasi; ia hilang saat dijalankan (mirip docblock `@property` di model Laravel, tetapi
 * diperiksa oleh compiler).
 *
 * Tanda `?` setelah nama field (mis. `source?`) berarti field itu boleh tidak ada.
 */
export interface ApprovalAnswer {
  question: string; // teks pertanyaan formulir
  answer: string; // jawaban yang diajukan
  /** 0..1 */
  confidence: number;
  needs_review: boolean; // true bila perlu ditinjau pengguna
  source?: AnswerSource; // asal jawaban (opsional)
  /** Catatan dari server untuk kartu ini (mis. angka pengalaman di surat berbeda dari profil, BL-017). Kosong bila tidak ada. */
  note?: string;
  /**
   * Mengapa agen menanyakan kartu pribadi yang terikat negara ini untuk lowongan ini (UAT-049), mis. "Ditanya karena lowongan
   * ini di Turkey, sedangkan negaramu Indonesia." Hanya diisi server. Bukan peringatan, jadi tidak memengaruhi needsAttention.
   */
  reason?: string;
}

/**
 * Dua ambang keyakinan. Nilainya disamakan dengan backend; kalau salah satu sisi diubah, sisi lain harus ikut
 * diubah supaya label di layar sama dengan penilaian server.
 * Kalau diubah: menaikkan CONFIDENCE_HIGH_ABOVE membuat lebih banyak kartu berlabel "sedang" dan perlu dilihat;
 * menaikkan CONFIDENCE_LOW_BELOW membuat lebih banyak kartu berlabel "rendah".
 */
export const CONFIDENCE_HIGH_ABOVE = 0.8;
export const CONFIDENCE_LOW_BELOW = 0.5; // batas bawah: kurang dari 0,5 dianggap rendah

/**
 * Mengubah angka keyakinan agen (0..1) menjadi tingkat "high", "medium", atau "low".
 *
 * Parameter: confidence, angka dari server (seharusnya 0..1).
 * Nilai kembali: ConfidenceLevel.
 *
 * Langkah:
 *  1. Bila bukan angka valid atau negatif, hasilnya "low". Ditulis `!(confidence >= 0)`, bukan `confidence < 0`,
 *     karena semua perbandingan dengan NaN bernilai false; dengan bentuk ini NaN juga tertangkap.
 *  2. Bila lebih besar dari 0.8, "high".
 *  3. Bila lebih kecil dari 0.5, "low".
 *  4. Selain itu (0.5 sampai 0.8, kedua ujung termasuk), "medium".
 *
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti `>` menjadi `>=` pada langkah 2 membuat confidence 0.8 persis menjadi "high" dan
 * kartunya tidak lagi ditandai perlu diperiksa.
 */
export function confidenceLevel(confidence: number): ConfidenceLevel {
  // Bukan angka 0 atau lebih (NaN atau negatif): rendah. `!(x >= 0)` juga menangkap NaN.
  if (!(confidence >= 0)) return "low";
  // Lebih dari 0,8: tinggi.
  if (confidence > CONFIDENCE_HIGH_ABOVE) return "high";
  // Kurang dari 0,5: rendah.
  if (confidence < CONFIDENCE_LOW_BELOW) return "low";
  // Selain itu: sedang.
  return "medium";
}

/**
 * Teks tampilan untuk tiap tingkat keyakinan. `Record<ConfidenceLevel, string>` artinya objek ini WAJIB
 * punya tepat satu entri untuk setiap nilai ConfidenceLevel; kalau ada yang kurang, compiler menolak
 * (mirip array pemetaan di PHP, tetapi lengkapnya dijaga compiler).
 */
export const LEVEL_LABEL: Record<ConfidenceLevel, string> = {
  high: "Tinggi", // label tinggi
  medium: "Sedang", // label sedang
  low: "Rendah", // label rendah
};

/** Teks tampilan untuk tiap asal jawaban (lihat AnswerSource). Lengkapnya dijaga compiler, sama seperti LEVEL_LABEL. */
export const SOURCE_LABEL: Record<AnswerSource, string> = {
  rule: "Dari Pengaturan Agen", // asal: aturan Pengaturan Agen
  profile: "Dari Profil", // asal: Profil
  ai: "Ditulis AI", // asal: ditulis AI
  default: "Belum ada data", // asal: belum ada data
  user: "Ditulis olehmu", // asal: ditulis pengguna
};

/**
 * Apakah satu kartu jawaban harus dilihat pengguna sebelum menyetujui lamaran.
 *
 * Parameter: a, satu ApprovalAnswer.
 * Nilai kembali: true bila SALAH SATU benar: (1) server menandai needs_review, (2) keyakinan bukan "high",
 * (3) jawaban kosong atau hanya spasi.
 * Operator `||` berhenti pada kondisi pertama yang true, jadi urutannya hanya soal efisiensi.
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus kondisi ketiga membuat jawaban kosong lolos tanpa ditandai; menghapus kondisi
 * kedua membuat jawaban ber-keyakinan rendah tidak ditandai (lamaran bisa terkirim dengan jawaban asal-asalan).
 */
export function needsAttention(a: ApprovalAnswer): boolean {
  // Perlu perhatian bila ditandai needs_review, keyakinan tidak tinggi, atau jawaban kosong.
  return a.needs_review || confidenceLevel(a.confidence) !== "high" || a.answer.trim() === "";
}

/**
 * Menghitung berapa kartu yang perlu diperiksa, untuk teks ringkasan seperti "3 jawaban perlu dicek".
 * `list.filter(needsAttention)` memanggil needsAttention untuk tiap kartu (fungsi dipakai sebagai callback,
 * seperti `array_filter($list, 'needsAttention')` di PHP), lalu `.length` menghitung yang lolos.
 */
export function countNeedingAttention(list: ApprovalAnswer[]): number {
  // Hitung jawaban yang perlu perhatian: filter lalu ambil panjangnya.
  return list.filter(needsAttention).length;
}

/**
 * Pembersih utama untuk data `answers`. Data dari database/API tidak boleh dipercaya begitu saja (bisa array,
 * string JSON, null, atau baris lama yang belum punya confidence), jadi semuanya dipaksa menjadi
 * ApprovalAnswer[] yang bentuknya pasti.
 *
 * Parameter: raw, nilai apa pun (tipe `unknown` = "belum diketahui", compiler memaksa kita memeriksa dulu
 * sebelum memakainya; lebih aman daripada `any`).
 * Nilai kembali: daftar ApprovalAnswer yang bersih. Bentuk yang tidak dikenal menghasilkan daftar kosong.
 *
 * Langkah:
 *  1. Bila raw berupa string, coba `JSON.parse`. Gagal parse = kembalikan daftar kosong.
 *  2. Bila hasilnya bukan array, kembalikan daftar kosong.
 *  3. Untuk tiap item: lewati bila bukan objek atau `question` bukan teks.
 *  4. Susun ApprovalAnswer: answer dipaksa jadi teks, confidence dijepit ke 0..1 (tidak ada angka = 0),
 *     needs_review dibaca `!== false` (hanya false eksplisit yang dianggap aman), source hanya diterima
 *     bila salah satu dari lima nilai yang sah, note dan reason dipotong 600 karakter dan dibuang bila kosong.
 *
 * Efek samping: tidak ada, data masukan tidak diubah.
 * Kalau diubah: bila `!== false` diganti `=== true`, baris lama tanpa field itu dianggap tidak perlu dicek,
 * sehingga kartu lama lolos tanpa ditinjau. Bila batas 600 dihapus, catatan server yang sangat panjang bisa
 * merusak tata letak kartu.
 */
/**
 * Accept whatever the API returned for `answers` (jsonb: array, JSON string, null, rows from before this
 * feature without confidence) and return a clean list. Unknown shapes become an empty list.
 */
export function normalizeAnswers(raw: unknown): ApprovalAnswer[] {
  // Mulai dari nilai mentah.
  let value: unknown = raw;
  // Langkah 1: jsonb kadang sampai sebagai string JSON (tergantung lapisan API). Urai dulu; rusak = daftar kosong.
  if (typeof value === "string") {
    try { // coba ubah teks JSON menjadi nilai (jawaban bisa dikirim sebagai teks)
      // Ubah teks JSON menjadi nilai.
      value = JSON.parse(value);
    } catch { // JSON rusak
      // Kembalikan daftar kosong.
      return [];
    }
  }
  // Langkah 2: Array.isArray juga menolak null, objek tunggal, angka, dan undefined.
  if (!Array.isArray(value)) return [];
  // Wadah hasil.
  const out: ApprovalAnswer[] = [];
  // Telusuri tiap butir mentah.
  for (const item of value) {
    // Langkah 3: `(item as any)` mematikan pemeriksaan tipe TypeScript untuk item ini, karena bentuknya belum
    // terbukti. Karena itu field diperiksa manual lewat typeof sebelum dipakai.
    if (!item || typeof item !== "object" || typeof (item as any).question !== "string") continue;
    // Number(undefined) = NaN dan Number("0.7") = 0.7. NaN disaring oleh Number.isFinite di bawah.
    const c = Number((item as any).confidence);
    // Asal jawaban mentah.
    const src = (item as any).source;
    // Simpan butir yang sudah dibersihkan ke daftar hasil.
    out.push({
      question: (item as any).question, // teks pertanyaan apa adanya
      // `??` (nullish coalescing): pakai "" hanya bila nilainya null atau undefined (0 atau "" asli tetap dipakai).
      answer: String((item as any).answer ?? ""),
      // Older rows have no number: unknown is treated as low, so they get checked.
      // Math.min(1, Math.max(0, c)) menjepit nilai ke rentang 0..1 (clamp): -3 menjadi 0, 7 menjadi 1.
      confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0,
      // Default true: hanya `false` yang eksplisit dianggap tidak perlu ditinjau.
      needs_review: (item as any).needs_review !== false,
      // Daftar putih: nilai di luar lima asal yang dikenal menjadi undefined (kartu tampil tanpa label asal).
      source: src === "rule" || src === "profile" || src === "ai" || src === "default" || src === "user" ? src : undefined,
      // Dua baris spread di bawah memakai pola `...(kondisi ? { kunci: nilai } : {})`: kunci hanya DITAMBAHKAN
      // ke objek bila kondisinya benar; kalau salah, yang di-spread adalah objek kosong sehingga kunci tidak ada.
      // STATUS BL-017: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/answerNote.test.ts) | E2E BELUM
      ...(typeof (item as any).note === "string" && (item as any).note.trim() ? { note: (item as any).note.trim().slice(0, 600) } : {}),
      // STATUS UAT-049: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/answerReason.test.ts) | E2E BELUM
      ...(typeof (item as any).reason === "string" && (item as any).reason.trim() ? { reason: (item as any).reason.trim().slice(0, 600) } : {}),
    });
  }
  // Kembalikan daftar yang sudah bersih.
  return out;
}

/**
 * Batas maksimum karakter satu jawaban yang disunting pengguna (4000). Harus sama dengan batas di backend
 * (endpoint PATCH /api/approvals/:id/answers); kalau backend menolak teks yang frontend izinkan, pengguna
 * mendapat galat setelah menekan simpan.
 * Kalau diubah: hanya mengubah pesan galat dan validasi di layar (answerDraftError); batas sebenarnya ada di
 * server, jadi mengubah angka ini saja tidak membuat server menerima teks lebih panjang.
 */
// STATUS UAT-062: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (kartu persetujuan Manatal Team Online IT Tester (Yogyakarta), jawaban disunting lalu terkirim, persetujuan cd5d59ff, bukti vault 51) | BEKU: jangan ubah
/** Batas panjang jawaban yang disunting; sama dengan batas di backend (PATCH /api/approvals/:id/answers). */
export const MAX_ANSWER_EDIT_LENGTH = 4000;

/**
 * Membuat himpunan (Set) teks pertanyaan yang boleh disunting pengguna.
 *
 * Parameter: raw, nilai `editable_questions` dari persetujuan pending (diisi server); bentuk apa pun diterima.
 * Nilai kembali: `Set<string>`. Set dipilih karena pencarian `has()` cepat dan tanpa duplikat.
 * Langkah: bila raw array, saring hanya elemen bertipe string (`(q): q is string` adalah type guard: memberi
 * tahu compiler bahwa hasil saringan adalah string[]); bila bukan array, Set kosong.
 * Efek samping: tidak ada.
 * Kalau diubah: bila fungsi ini selalu mengembalikan Set berisi semua pertanyaan, tombol Edit muncul di semua
 * kartu, termasuk yang berasal dari Pengaturan Agen atau Profil, padahal jawabannya dihitung ulang dari sana.
 */
/**
 * Teks pertanyaan kartu yang boleh disunting, dari `editable_questions` pada persetujuan pending (diisi server). Kartu hasil
 * Pengaturan Agen atau Profil tidak ada di daftar itu: dihitung ulang dari sana, jadi tidak disunting di kartu.
 */
export function editableQuestionSet(raw: unknown): Set<string> {
  // Himpunan pertanyaan yang boleh disunting: hanya elemen bertipe teks (type guard).
  return new Set(Array.isArray(raw) ? raw.filter((q): q is string => typeof q === "string") : []);
}

/**
 * Apakah kartu ini boleh disunting.
 * Parameter: a (kartu), editable (Set dari editableQuestionSet; `ReadonlySet` = tidak boleh diubah di sini).
 * Nilai kembali: true bila teks pertanyaan kartu ada di Set. Pencocokan memakai teks `question`.
 * Kalau diubah: mengubah cara cocok (mis. ke indeks) rawan salah kartu bila urutan daftar berbeda.
 */
/** Kartu yang boleh disunting: hanya yang ada di daftar server. Tanpa daftar, tidak ada tombol Edit. */
export function canEditAnswer(a: ApprovalAnswer, editable: ReadonlySet<string>): boolean {
  // Boleh disunting bila pertanyaannya ada di himpunan.
  return editable.has(a.question);
}

/**
 * Validasi teks sunting sebelum dikirim ke server.
 * Parameter: draft, teks yang sedang diketik pengguna.
 * Nilai kembali: pesan galat berbahasa Indonesia, atau null bila teks boleh disimpan.
 * Langkah: (1) buang spasi di tepi; (2) kosong = galat; (3) lebih dari MAX_ANSWER_EDIT_LENGTH = galat;
 * (4) selain itu null. `toLocaleString("id-ID")` memformat 4000 menjadi "4.000" (titik pemisah ribuan Indonesia).
 * Efek samping: tidak ada.
 * Kalau diubah: melonggarkan pemeriksaan ini tidak membuat server menerimanya; server tetap menolak
 * teks yang melewati batasnya sendiri.
 */
export function answerDraftError(draft: string): string | null {
  // Rapikan draf (trim).
  const text = draft.trim();
  // Kosong: galat.
  if (!text) return "Jawaban tidak boleh kosong.";
  // Lebih panjang dari 4000 karakter: galat.
  if (text.length > MAX_ANSWER_EDIT_LENGTH) return `Jawaban terlalu panjang (maksimal ${MAX_ANSWER_EDIT_LENGTH.toLocaleString("id-ID")} karakter).`;
  // Lolos: tidak ada galat (null).
  return null;
}

/**
 * Apakah teks sunting benar-benar berbeda dari jawaban yang tersimpan (untuk mengaktifkan tombol Simpan).
 * Parameter: saved (jawaban di server), draft (isi kotak sunting). Nilai kembali: true bila berbeda.
 * Kedua teks dinormalkan dulu lewat `norm`:
 *  - regex `/\r\n?/g`: `\r` (carriage return) diikuti `\n` yang opsional (`?`), flag `g` = ganti semua kemunculan.
 *    Artinya akhir baris gaya Windows (\r\n) dan Mac lama (\r) menjadi `\n` saja.
 *  - `.trim()` membuang spasi di awal dan akhir.
 * Efek samping: tidak ada.
 * Kalau diubah: tanpa normalisasi, teks yang hanya beda spasi akhir atau gaya baris dihitung "berubah" dan
 * tombol Simpan aktif tanpa ada perubahan yang berarti.
 */
export function answerDraftChanged(saved: string, draft: string): boolean {
  // Normalisasi: samakan akhir baris (\r\n atau \r menjadi \n) lalu trim.
  const norm = (v: string) => v.replace(/\r\n?/g, "\n").trim();
  // Berubah bila hasil normalisasi berbeda.
  return norm(saved) !== norm(draft);
}

/**
 * Apakah kartu perlu menampilkan angka keyakinan agen. Untuk tulisan pengguna sendiri (source "user") angka itu
 * tidak berarti, jadi disembunyikan. Nilai kembali: true bila source bukan "user".
 */
/** Kartu tampil dengan keyakinan agen hanya bila bukan tulisan pengguna: untuk teksmu sendiri angka keyakinan tidak berarti. */
export function showsConfidence(a: ApprovalAnswer): boolean {
  // Jawaban tulisan pengguna sendiri tidak menampilkan tingkat keyakinan.
  return a.source !== "user";
}

/**
 * Menghitung daftar jawaban baru di layar setelah satu kartu disunting (cadangan bila server tidak
 * mengirim daftar terbaru).
 *
 * Parameter: raw (answers lama, bentuk apa pun), question (teks pertanyaan kartu yang disunting),
 * answer (teks baru).
 * Nilai kembali: ApprovalAnswer[] baru; kartu yang cocok dengan `question` berubah menjadi tulisan pengguna.
 *
 * Langkah:
 *  1. normalizeAnswers(raw) membersihkan daftar lama.
 *  2. `.map` membuat array baru: kartu yang pertanyaannya sama diganti, kartu lain dibiarkan.
 *  3. Kartu pengganti: buang `note` dan `reason` lama (lewat destructuring + rest, lihat di bawah),
 *     isi answer = teks baru yang di-trim, source "user", needs_review false, confidence 1.
 * Efek samping: tidak ada (array baru, masukan tidak diubah). Bila tidak ada kartu cocok, daftar kembali
 * tanpa perubahan (selain sudah dinormalkan).
 * Kalau diubah: bila `needs_review: false` diganti true, kartu yang baru disunting tetap ditandai perlu
 * dicek dan hitungan "perlu diperiksa" tidak turun setelah pengguna menyunting.
 */
export function applyLocalAnswerEdit(raw: unknown, question: string, answer: string): ApprovalAnswer[] {
  // Normalkan data mentah lalu petakan tiap jawaban.
  return normalizeAnswers(raw).map((a) =>
    a.question === question // baris yang pertanyaannya sama dengan yang disunting
      // Fungsi anonim yang langsung dipanggil (IIFE, `(() => {...})()`) dipakai agar bisa menulis beberapa
      // pernyataan di tengah ekspresi ternary `kondisi ? ... : a`.
      ? (() => {
          // `{ note: _note, reason: _reason, ...rest } = a`: ambil note dan reason ke variabel yang sengaja tidak
          // dipakai (awalan _), dan sisanya ke `rest`. Hasilnya `rest` adalah salinan `a` tanpa note dan reason.
          const { note: _note, reason: _reason, ...rest } = a;
          // Hasil: salinan tanpa note dan reason, jawaban di-trim, sumber "user", tidak perlu ditinjau, keyakinan 1.
          return { ...rest, answer: answer.trim(), source: "user" as const, needs_review: false, confidence: 1 };
        })() // fungsi anonim langsung dipanggil (IIFE)
      : a, // baris lain dikembalikan tanpa perubahan
  );
}

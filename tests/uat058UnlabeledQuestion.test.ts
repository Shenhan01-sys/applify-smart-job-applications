// ============================================================================
// PENGUJIAN: Penanganan kolom wajib tanpa label (`reason: no_label`) di kartu pertanyaan agen agar pengguna tidak menemui jalan buntu
// Menguji source:
//   - src/lib/formQuestions.ts (isUnlabeledQuestion, mayRerunWithoutAnswers, validateAnswers, answersToRows, initialAnswers, answeredButStillAsked, partitionAnswered, parseQuestions, questionsToAnswer, ERROR_EMPTY, UNLABELED_QUESTION_NOTE)
//   - src/lib/agentEvidence.ts (agentLogFacts)
//   - src/components/AgentQuestions.tsx (diuji lewat pembacaan teks sumber)
// Jenis tes: unit test berbasis fixture log produksi nyata (JSON) + tes pembaca-source komponen React (regex).
// Cara menjalankan: node --test tests/uat058UnlabeledQuestion.test.ts
// Konsep pengujian:
//   - node:test (test): memverifikasi perilaku data nyata, regresi perilaku lama, kartu campuran, bank jawaban lama, pembersihan alasan di parser, dan rendering komponen.
//   - node:assert/strict (assert.equal, deepEqual, ok, match, doesNotMatch): memeriksa struktur pertanyaan, hasil validasi, baris simpan DB, dan cabang rendering JSX.
//   - Fixture JSON nyata (tests/fixtures/uat058-smartrecruiters-cermati-log.json): baris log asli dari percobaan portal SmartRecruiters agar pengujian mencerminkan struktur payload ekstensi sesungguhnya.
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit feature test pada FormRequest + Blade/component view di mana field tertentu dikecualikan dari `rules()` namun tetap ditampilkan sebagai info.
// ============================================================================

// Tes unit + pembaca-source dengan fixture log nyata untuk src/lib/formQuestions.ts dan src/components/AgentQuestions.tsx.
// Jalankan: node --test pada file tes ini. Masalah yang dijaga: kolom wajib tanpa label (nama kolom belum terbaca ekstensi) tidak boleh diwajibkan dijawab karena pengguna tidak tahu kolom mana yang dimaksud.
// Perilaku benar: pertanyaan itu tampil sebagai keterangan saja, tidak divalidasi, tidak disimpan, dan tidak menahan tombol simpan dan jalankan ulang. Jenis pertanyaan lain tidak berubah.
// Padanan Laravel (Applify tidak memakai PHP): feature test form request: field tertentu dikecualikan dari rules() tetapi tetap ditampilkan di view.
// Impor pembaca file sinkron untuk memuat fixture log JSON dan teks sumber komponen React.
import { readFileSync } from "node:fs";
import test from "node:test"; // node:test (default export)
import assert from "node:assert/strict"; // assert/strict: deepEqual membandingkan isi objek, equal membandingkan nilai dengan ===
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // pembaca fakta log agen
// Impor seluruh fungsi dan konstanta pengelola pertanyaan agen yang diuji.
import {
  ERROR_EMPTY, // pesan galat untuk jawaban kosong
  UNLABELED_QUESTION_NOTE, // teks keterangan untuk kolom tanpa label
  answeredButStillAsked, // pencari kunci pertanyaan yang pernah dijawab namun masih muncul
  answersToRows, // ubah jawaban menjadi baris untuk bank jawaban
  initialAnswers, // jawaban awal untuk form
  isUnlabeledQuestion, // apakah satu pertanyaan termasuk kolom tanpa label
  mayRerunWithoutAnswers, // apakah boleh jalankan ulang tanpa jawaban
  parseQuestions, // pengurai daftar pertanyaan mentah dari details log
  partitionAnswered, // pisahkan pertanyaan yang sudah dijawab
  questionsToAnswer, // penyaring daftar pertanyaan yang harus ditampilkan ke pengguna
  validateAnswers, // validator jawaban form
  type PendingQuestion, // tipe data satu pertanyaan tertunda
} from "../src/lib/formQuestions.ts";

// STATUS UAT-058: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat058UnlabeledQuestion.test.ts) | E2E BELUM
//
// UAT-058 lanjutan (4 Des 2026): kartu persetujuan fe7a8dd2 (SmartRecruiters Cermati, log percobaan lama) menanyakan "Kolom wajib tanpa
// label 1" dan "2" (`reason: no_label`, kolom nama yang labelnya belum terbaca ekstensi, UAT-057). Pengguna tidak tahu kolom mana yang
// dimaksud, jadi mewajibkan jawaban adalah jalan buntu. Pertanyaan ini tetap tampil sebagai keterangan, tanpa kolom isian, tidak
// divalidasi, tidak disimpan, dan tidak menahan "Simpan jawaban dan jalankan ekstensi lagi". Jenis pertanyaan lain tidak berubah.
// Fixture: baris log asli (SELECT baca saja) tests/fixtures/uat058-smartrecruiters-cermati-log.json.

// Blok pemuatan fixture log nyata SmartRecruiters dan helper uji:
// Menggunakan log produksi asli (bukan objek buatan) agar pembuktian kompatibel dengan format log ekstensi yang sebenarnya.
const fx = JSON.parse( // baca fixture log nyata lalu ubah jadi objek
  readFileSync(
    new URL("./fixtures/uat058-smartrecruiters-cermati-log.json", import.meta.url), // lokasi fixture
    "utf8", // pembacaan UTF-8
  ),
);
const details = fx.log.details; // detail log dari fixture
const APPROVAL_ID = "fe7a8dd2-a88a-4f48-aa7d-f4fb1af2ef34"; // id persetujuan contoh
const facts = (d: unknown) => // helper: fakta log dari detail
  agentLogFacts({ status: fx.log.status, created_at: fx.source.created_at, details: d });
const KEY_1 = "kolom wajib tanpa label 1"; // kunci pertanyaan tanpa label pertama
const KEY_2 = "kolom wajib tanpa label 2"; // kunci pertanyaan tanpa label kedua
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes

// Menjamin: dari log nyata SmartRecruiters, kedua kolom wajib tanpa label tetap muncul pada daftar pertanyaan terbuka dan dikenali sebagai `reason: "no_label"`, sementara kotak persetujuan yang sudah ditangani tidak ikut muncul.
// Kenapa penting: pengguna tetap diberi tahu secara transparan bahwa ada 2 kolom tak berlabel yang tertunda, sekaligus ditandai khusus agar UI tidak memunculkan kotak ketik buntu.
// Input: `details` dari fixture log nyata SmartRecruiters.
// Harapan: `open` hanya berisi `[KEY_1, KEY_2]`, keduanya ber-reason `"no_label"`, bertipe `"text"`, `required: true`, dan lolos `isUnlabeledQuestion`.
test("UAT-058 data nyata: dua kolom tanpa label tetap tampil dan ditandai no_label; persetujuan data sudah tersembunyi", () => {
  const open = questionsToAnswer(facts(details)); // pertanyaan yang harus dijawab dari log
  assert.deepEqual( // Arti: hanya dua kolom tanpa label yang tersisa; pertanyaan persetujuan data sudah disembunyikan.
    open.map((q) => q.key),
    [KEY_1, KEY_2],
  );
  assert.deepEqual( // Arti: kedua kolom tetap membawa penanda `no_label` sehingga UI tahu tidak boleh memaksa input.
    open.map((q) => q.reason),
    ["no_label", "no_label"],
  );
  assert.ok(open.every((q) => q.kind === "text" && q.required === true && isUnlabeledQuestion(q))); // Arti: keduanya tetap dikenali sebagai field teks wajib khusus tanpa label.
});

// Menjamin: ketika seluruh pertanyaan terbuka di kartu adalah kolom tanpa label, validasi selalu lolos tanpa jawaban, tidak ada baris sampah yang ditulis ke bank jawaban, dan `mayRerunWithoutAnswers` bernilai `true`.
// Kenapa penting: mencegah jalan buntu di mana tombol "Simpan jawaban dan jalankan lagi" terus menolak diklik karena pengguna tidak mungkin menebak isi kolom tanpa label.
// Input: pertanyaan terbuka dari fixture nyata diuji pada `validateAnswers`, `answersToRows`, dan `mayRerunWithoutAnswers`.
// Harapan: validasi `{ ok: true, errors: {} }`, `answersToRows` mengembalikan `[]`, dan `mayRerunWithoutAnswers` mengembalikan `true`.
test("UAT-058 data nyata: kartu boleh simpan dan jalankan ulang tanpa satu pun jawaban", () => {
  const open = questionsToAnswer(facts(details)); // pertanyaan terbuka
  assert.deepEqual(validateAnswers(open, initialAnswers(open, null)), { ok: true, errors: {} }); // Arti: jawaban awal kosong langsung lolos validasi.
  assert.deepEqual(validateAnswers(open, {}), { ok: true, errors: {} }); // Arti: objek jawaban kosong juga lolos validasi tanpa memblokir tombol.
  assert.deepEqual( // Arti: tidak ada baris jawaban kosong/palsu yang dikirim ke tabel bank jawaban.
    answersToRows(open, initialAnswers(open, null), APPROVAL_ID),
    [],
    "tidak ada jawaban untuk disimpan",
  );
  assert.equal( // Arti: tombol aksi langsung mengizinkan jalankan ulang ekstensi tanpa memaksa mengisi minimal satu jawaban.
    mayRerunWithoutAnswers(open),
    true,
    "tombol langsung menjalankan ulang, bukan 'Isi minimal satu jawaban dulu'",
  );
});

// Menjamin: kontrol negatif membuktikan bahwa tanpa properti `reason: "no_label"` (meniru perilaku sebelum perbaikan), kartu yang sama memang gagal validasi dan tidak bisa dijalankan ulang.
// Kenapa penting: memastikan pengujian benar-benar menangkap akar masalah sebelumnya, bukan lulus karena kebetulan.
// Input: pertanyaan dari fixture yang properti `reason`-nya sengaja dihapus.
// Harapan: `validateAnswers` gagal (`ok: false`) dengan `ERROR_EMPTY` pada kedua kunci, dan `mayRerunWithoutAnswers` mengembalikan `false`.
test("UAT-058: sebelum perbaikan (alasan no_label tidak dikenal) kartu yang sama buntu dengan 'Lengkapi semua jawaban dulu'", () => {
  const before: PendingQuestion[] = questionsToAnswer(facts(details)).map( // buang kolom reason untuk meniru perilaku lama
    ({ reason: _reason, ...q }) => q,
  );
  const check = validateAnswers(before, {}); // validasi perilaku lama
  assert.equal(check.ok, false); // Arti: tanpa penanda `no_label`, validasi menolak kartu kosong (jalan buntu).
  assert.deepEqual(check.errors, { [KEY_1]: ERROR_EMPTY, [KEY_2]: ERROR_EMPTY }); // Arti: kedua kolom dianggap jawaban wajib kosong.
  assert.equal(mayRerunWithoutAnswers(before), false); // Arti: tombol jalankan ulang tanpa jawaban ditolak.
});

// Menjamin: teks keterangan `UNLABELED_QUESTION_NOTE` menjelaskan secara jelas bahwa kolom tidak berlabel dan akan dibaca ulang agen, tanpa memakai tanda seru atau em dash.
// Kenapa penting: memberi penjelasan yang tenang dan akurat kepada pengguna di kartu Persetujuan tentang mengapa tidak ada kotak ketik.
// Input: konstanta `UNLABELED_QUESTION_NOTE`.
// Harapan: cocok dengan kalimat baku bahasa Indonesia dan bebas karakter `!` maupun `—`.
test("UAT-058: catatan keterangan menjelaskan agen membaca ulang kolomnya", () => {
  assert.match( // Arti: teks menjelaskan secara jujur bahwa kolom tidak berlabel dan akan dibaca ulang saat agen berjalan lagi.
    UNLABELED_QUESTION_NOTE,
    /^Kolom ini tidak berlabel di halaman lowongan; agen akan membacanya ulang saat dijalankan lagi\.?$/,
  );
  assert.doesNotMatch(UNLABELED_QUESTION_NOTE, /!|—/); // Arti: mematuhi standar gaya bahasa UI tanpa tanda seru maupun em dash.
});

// Menjamin: pengecualian hanya berlaku ketat bagi pertanyaan dengan `reason: "no_label"`; pertanyaan wajib biasa, beralasan `disabled`, persetujuan syarat (`consent`), log lama tanpa `reason`, kartu campuran, daftar kosong, dan `null` tetap mengikuti aturan wajib normal.
// Kenapa penting: menjaga agar pelonggaran bagi kolom tanpa label tidak secara tidak sengaja meloloskan pertanyaan wajib normal atau kotak persetujuan syarat & ketentuan tanpa jawaban pengguna.
// Input: 8 variasi pertanyaan dan daftar pertanyaan (biasa, disabled, consent, teks mirip "tanpa label" tanpa reason, campuran, `[]`, `null`).
// Harapan: seluruh kasus selain murni `no_label` gagal validasi saat kosong dan mengembalikan `mayRerunWithoutAnswers === false`.
test("UAT-058: jenis pertanyaan lain tidak berubah: kolom wajib biasa, tanpa alasan, atau beralasan lain tetap wajib dijawab", () => {
  const mk = (over: Record<string, unknown>) => ({ // pembuat pertanyaan contoh: gaji wajib, bisa ditimpa
    key: "gaji", // kunci contoh pertanyaan normal
    kind: "text", // jenis teks standar
    label: "Ekspektasi gaji", // label normal
    required: true, // bersifat wajib
    ...over, // timpa field sesuai variasi tes
  });
  const open = (qs: Array<Record<string, unknown>>) => // helper: pertanyaan terbuka dari log ekstensi
    questionsToAnswer(facts({ channel: "extension", questions: qs }));

  assert.equal(validateAnswers(open([mk({})]), {}).ok, false, "pertanyaan biasa"); // Arti: pertanyaan wajib biasa tetap ditolak jika kosong.
  assert.equal(validateAnswers(open([mk({ reason: "disabled" })]), {}).ok, false, "alasan lain"); // Arti: alasan selain `no_label` tetap mewajibkan jawaban.
  assert.equal( // Arti: pertanyaan persetujuan syarat & ketentuan tidak boleh lolos tanpa konfirmasi pengguna.
    validateAnswers(
      open([
        mk({ reason: "consent", kind: "check", label: "I agree to the Terms and Conditions" }),
      ]),
      {},
    ).ok,
    false,
    "persetujuan syarat",
  );
  // Log lama tanpa alasan, walau labelnya berbunyi "tanpa label", tidak dianggap kolom tanpa label: tidak ada bukti dari ekstensi.
  assert.equal( // Arti: pencocokan tidak mengandalkan teks label semata agar tidak memicu positif palsu.
    validateAnswers(open([mk({ key: KEY_1, label: "Kolom wajib tanpa label 1" })]), {}).ok,
    false,
    "tanpa alasan",
  );
  assert.equal(mayRerunWithoutAnswers(open([mk({})])), false); // Arti: pertanyaan biasa tetap mewajibkan minimal satu jawaban sebelum rerun.
  assert.equal( // Arti: jika kartu berisi campuran pertanyaan biasa dan tanpa label, pertanyaan biasa tetap wajib dijawab.
    mayRerunWithoutAnswers(
      open([mk({}), mk({ key: KEY_1, label: "Kolom wajib tanpa label 1", reason: "no_label" })]),
    ),
    false,
    "campuran",
  );
  assert.equal(mayRerunWithoutAnswers([]), false); // Arti: daftar pertanyaan kosong tidak memicu mode rerun tanpa jawaban.
  assert.equal(mayRerunWithoutAnswers(null), false); // Arti: input null aman mengembalikan false.
});

// Menjamin: pada kartu campuran (1 kolom tanpa label + 1 pertanyaan biasa), validasi hanya menandai pertanyaan biasa yang kosong, `answersToRows` hanya menyimpan jawaban pertanyaan biasa (tidak pernah menyimpan jawaban kolom tanpa label ke bank jawaban), dan `mayRerunWithoutAnswers` tetap `false`.
// Kenapa penting: mencegah jawaban tebakan untuk "Kolom wajib tanpa label 1" tersimpan ke bank jawaban permanen lalu keliru dipakai ulang pada lowongan lain yang berbeda.
// Input: log ekstensi berisi 1 kolom `no_label` dan 1 kolom wajib "Ekspektasi gaji", serta objek jawaban yang sempat mengisi keduanya.
// Harapan: validasi kosong hanya memunculkan error `"ekspektasi gaji"`, `answersToRows` hanya menyertakan `"ekspektasi gaji"`, dan `mayRerunWithoutAnswers` bernilai `false`.
test("UAT-058: kartu campuran: hanya pertanyaan biasa yang wajib, kolom tanpa label tidak ikut diperiksa dan tidak disimpan", () => {
  const questions = questionsToAnswer( // satu kolom tanpa label dan satu pertanyaan gaji
    facts({
      channel: "extension",
      questions: [
        { // kolom tanpa label yang hanya tampil sebagai info
          key: KEY_1,
          kind: "text",
          label: "Kolom wajib tanpa label 1",
          reason: "no_label",
          required: true,
        },
        { key: "ekspektasi gaji", kind: "text", label: "Ekspektasi gaji", required: true }, // pertanyaan biasa yang tetap wajib dijawab
      ],
    }),
  );
  assert.equal(questions.length, 2); // Arti: kedua item tetap tampil di daftar pertanyaan kartu.
  assert.deepEqual(validateAnswers(questions, {}).errors, { "ekspektasi gaji": ERROR_EMPTY }); // Arti: hanya kolom "ekspektasi gaji" yang ditandai wajib diisi.
  const answers = { [KEY_1]: "tebakan", "ekspektasi gaji": "8000000" }; // pengguna sempat mengisi keduanya
  assert.deepEqual( // Arti: jawaban untuk kunci tanpa label dibuang agar tidak mencemari bank jawaban pengguna.
    answersToRows(questions, answers, APPROVAL_ID).map((r) => r.question_key),
    ["ekspektasi gaji"],
    "jawaban kolom tanpa label tidak pernah masuk bank jawaban",
  );
  assert.equal(mayRerunWithoutAnswers(questions), false); // Arti: karena masih ada pertanyaan biasa, rerun tanpa jawaban tetap ditahan.
});

// Menjamin: apabila database bank jawaban terlanjur menyimpan jawaban lama untuk kunci "kolom wajib tanpa label 1/2", jawaban lama itu tidak mengisi `initialAnswers` dan tidak memindahkan kolom ke bagian "sudah dijawab tetapi tidak terisi".
// Kenapa penting: melindungi pengguna yang pernah menyimpan jawaban tebakan dari versi lama agar kartu tetap bersih dan langsung bisa dijalankan ulang.
// Input: fixture nyata ditambah `savedRows` lama untuk `KEY_1` & `KEY_2`.
// Harapan: `initialAnswers` tetap kosong `""`, `answeredButStillAsked` berukuran 0, `partitionAnswered` menjaga 2 item di `stillOpen` & 0 di `answered`, dan `mayRerunWithoutAnswers` bernilai `true`.
test("UAT-058: jawaban lama untuk kolom tanpa label tidak mengisi awal dan tidak memindahkan kolom ke 'sudah dijawab tetapi tidak terisi'", () => {
  const open = questionsToAnswer(facts(details)); // pertanyaan terbuka dari fixture
  const savedRows = open.map((q) => ({ // jawaban lama yang tersimpan di bank jawaban
    question_key: q.key,
    answer: "Hans", // nilai contoh lama yang tidak boleh diisi ulang otomatis
    updated_at: "2026-12-03T10:00:00Z", // waktu simpan sebelum percobaan terbaru
  }));
  assert.deepEqual(initialAnswers(open, { [KEY_1]: "Hans", [KEY_2]: "Gunawan" }), { // Arti: jawaban lama untuk kolom tanpa label diabaikan sehingga nilai awal tetap kosong.
    [KEY_1]: "",
    [KEY_2]: "",
  });
  const answeredKeys = answeredButStillAsked(open, savedRows, { // cari pertanyaan yang sudah dijawab tetapi masih ditanyakan
    approvalId: APPROVAL_ID,
    ranAt: fx.source.created_at,
  });
  assert.equal(answeredKeys.size, 0); // Arti: kolom tanpa label tidak pernah masuk kategori "sudah dijawab tapi masih ditanya".
  const { open: stillOpen, answered } = partitionAnswered(open, answeredKeys, new Set()); // pisahkan pertanyaan terbuka dan terjawab
  assert.equal(stillOpen.length, 2); // Arti: kedua keterangan tetap berada di kelompok terbuka.
  assert.equal(answered.length, 0); // Arti: kelompok "sudah dijawab" kosong.
  assert.equal(mayRerunWithoutAnswers(stillOpen), true); // Arti: kartu tetap boleh dijalankan ulang tanpa perlu mengetik jawaban baru.
});

// Menjamin: `parseQuestions` hanya mempertahankan properti `reason` ketika nilainya `"no_label"`, sedangkan nilai alasan lain seperti `"consent"` atau `"marketing_optin"` dibuang agar tidak bocor ke struktur pertanyaan UI.
// Kenapa penting: menjaga kontrak tipe data `PendingQuestion` tetap bersih dan memastikan hanya penanda yang diakui UI yang lolos dari payload log mentah.
// Input: `details` fixture nyata (2 `no_label` + 1 `consent`) dan objek buatan beralasan `marketing_optin`.
// Harapan: hanya 2 item `no_label` yang membawa `reason`; item `consent` dan `marketing_optin` tidak memiliki properti `reason`.
test("UAT-058: parseQuestions hanya membawa alasan no_label, alasan lain tidak bocor ke bentuk pertanyaan", () => {
  const parsed = parseQuestions(details); // baca log fixture
  assert.deepEqual( // Arti: properti `reason` hanya dibawa oleh 2 kolom tanpa label, bukan pertanyaan persetujuan.
    parsed.map((q) => ("reason" in q ? q.reason : undefined)),
    ["no_label", "no_label", undefined],
    "persetujuan (alasan consent) tidak membawa alasan",
  );
  assert.deepEqual( // Arti: alasan tak dikenal (`marketing_optin`) dibersihkan saat parsing.
    parseQuestions({
      questions: [{ key: "k", kind: "text", label: "L", reason: "marketing_optin" }],
    }),
    [{ key: "k", kind: "text", label: "L" }],
  );
});

// Menjamin: secara statis pada kode sumber `AgentQuestions.tsx`, komponen menampilkan cabang khusus `agent-unlabeled-question` beserta `UNLABELED_QUESTION_NOTE` sebelum membuat kontrol input/select, melewati `saveAnswers` saat `rows.length === 0`, dan hanya menolak simpan kosong jika `!mayRerunWithoutAnswers(questions)`.
// Kenapa penting: memastikan logika domain di `formQuestions.ts` benar-benar tersambung ke tampilan dan tombol aksi di komponen React `AgentQuestions`.
// Input: teks sumber `src/components/AgentQuestions.tsx`.
// Harapan: seluruh 5 pola regex cocok dan cabang `if (isUnlabeledQuestion(q))` berada sebelum deklarasi `let control: React.ReactNode;`.
test("kartu AgentQuestions: kolom tanpa label tampil sebagai keterangan tanpa kolom isian, dan simpan tanpa jawaban langsung menjalankan ulang", () => {
  const src = read("../src/components/AgentQuestions.tsx"); // source komponen
  assert.match(src, /if \(isUnlabeledQuestion\(q\)\) \{/); // Arti: komponen punya cabang rendering khusus untuk kolom tanpa label.
  assert.match(src, /data-testid="agent-unlabeled-question"/); // Arti: elemen keterangan memiliki penanda testid yang stabil untuk uji E2E.
  assert.match(src, /\{UNLABELED_QUESTION_NOTE\}/); // Arti: teks keterangan resmi ditampilkan kepada pengguna.
  assert.match( // Arti: galat "isi minimal satu jawaban" dilewati bila seluruh pertanyaan di kartu boleh rerun tanpa jawaban.
    src,
    /if \(rows\.length === 0 && !mayRerunWithoutAnswers\(questions\)\) \{\s*setFormError\(ERROR_NO_ANSWERS\);/,
  );
  assert.match(src, /if \(rows\.length > 0\) await saveAnswers\(rows\);/); // Arti: panggilan API simpan jawaban dilewati saat tidak ada baris jawaban baru.
  // Tidak ada kolom isian untuk pertanyaan tanpa label: cabang keterangan kembali sebelum label, fieldset, select, atau input dibuat.
  assert.ok( // Arti: cabang return keterangan pasti dieksekusi lebih dulu sebelum komponen membentuk elemen `<input>`/`<select>`.
    src.indexOf("if (isUnlabeledQuestion(q)) {") < src.indexOf("let control: React.ReactNode;"),
  );
});

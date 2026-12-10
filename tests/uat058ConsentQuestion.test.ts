// ============================================================================
// PENGUJIAN: Penyembunyian pertanyaan persetujuan pemrosesan data otomatis di layar Persetujuan, paritas modul dengan backend, & perlindungan kotak persetujuan yang dikecualikan
// Menguji source:
//   - src/lib/consentAutoCheck.ts (dataProcessingConsentVerdict, isAutoCheckedConsentQuestion — salinan paritas backend)
//   - src/lib/agentEvidence.ts (agentLogFacts)
//   - src/lib/agentApplyRows.ts (buildAgentApplyRows)
//   - src/lib/formQuestions.ts (questionsToAnswer, validateAnswers)
// Jenis tes: unit test + tes integrasi ringan berbasis fixture log produksi nyata (JSON) + tes paritas berkas lintas repo.
// Cara menjalankan: node --test tests/uat058ConsentQuestion.test.ts
// Konsep pengujian:
//   - node:test (test, t.skip): mendukung skip aman saat repo backend tidak berada berdampingan pada checkout terisolasi.
//   - node:assert/strict (assert.equal, deepEqual, ok): memeriksa penyaringan pertanyaan, jumlah `questions_pending`, validasi kartu, dan kemurnian modul tanpa import.
//   - Fixture JSON nyata (tests/fixtures/uat058-smartrecruiters-cermati-log.json): baris log asli SmartRecruiters plus 6 kasus negatif (pemasaran, data sensitif, pihak ketiga, kebenaran, syarat, masa depan).
//   - Perbandingan Laravel (Applify tidak memakai PHP): mirip PHPUnit feature test memakai dump data produksi sebagai fixture ditambah test konsistensi modul lintas layanan.
// ============================================================================

// Tes unit + integrasi ringan dengan fixture log nyata (JSON) untuk src/lib/consentAutoCheck.ts, agentEvidence.ts, agentApplyRows.ts, dan formQuestions.ts.
// Jalankan: node --test pada file tes ini. Konsep: kotak persetujuan pemrosesan data pribadi dicentang otomatis oleh agen, jadi tidak boleh lagi ditanyakan ke pengguna; persetujuan lain (pemasaran dll) tetap wajib.
// Fixture: log asli dari satu portal SmartRecruiters (hanya dibaca), disimpan di folder tests/fixtures supaya tes memakai bentuk data produksi.
// Padanan Laravel (Applify tidak memakai PHP): feature test dengan seeder dari dump data nyata, plus test paritas file antar repo.
// Impor pengecek keberadaan file dan pembaca teks sinkron untuk fixture dan uji paritas backend.
import { existsSync, readFileSync } from "node:fs";
import test from "node:test"; // runner tes bawaan Node.js (default export)
import assert from "node:assert/strict"; // modul asersi ketat bawaan Node.js
import { agentLogFacts } from "../src/lib/agentEvidence.ts"; // mengubah log mentah menjadi fakta yang dipakai layar
import { buildAgentApplyRows } from "../src/lib/agentApplyRows.ts"; // menyusun baris status agen dari antrean dan log
import { questionsToAnswer, validateAnswers } from "../src/lib/formQuestions.ts"; // pertanyaan yang harus dijawab dan validasi jawabannya
// Impor dua fungsi penilai persetujuan pemrosesan data otomatis dari salinan paritas frontend.
import {
  dataProcessingConsentVerdict, // putusan apakah satu persetujuan boleh dicentang otomatis
  isAutoCheckedConsentQuestion, // apakah satu pertanyaan termasuk persetujuan otomatis
} from "../src/lib/consentAutoCheck.ts";

// STATUS UAT-058: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat058ConsentQuestion.test.ts) | E2E BELUM
//
// UAT-058 (uji E2E 4 Des 2026, SmartRecruiters Cermati): kartu /approvals dari percobaan lama (sebelum REQ-065) menanyakan persetujuan
// pemrosesan data dan menolak "Simpan jawaban dan jalankan ekstensi lagi" ("Lengkapi semua jawaban dulu"). Pertanyaannya dibaca langsung
// dari application_logs.details.questions oleh layar (RLS pengguna), tanpa melewati backend, jadi kartu menyembunyikannya di sisi layar
// dengan aturan REQ-065 yang sama (consentAutoCheck.ts, salinan byte demi byte dari backend/services/consent-auto-check.ts).
// Fixture: baris log asli (SELECT baca saja) tests/fixtures/uat058-smartrecruiters-cermati-log.json.

// Blok pemuatan fixture log nyata SmartRecruiters dan factory baris log:
// Menggunakan rekaman asli produksi agar struktur `details.questions` dan 6 kasus negatif persetujuan teruji apa adanya.
const fx = JSON.parse( // baca fixture log lalu ubah menjadi objek
  readFileSync(
    new URL("./fixtures/uat058-smartrecruiters-cermati-log.json", import.meta.url), // lokasi file fixture
    "utf8", // pembacaan UTF-8
  ),
);
const details = fx.log.details; // detail log dari fixture
const CONSENT_KEY: string = details.questions[2].key; // kunci pertanyaan persetujuan (urutan ketiga)
const APPROVAL_ID = "fe7a8dd2-a88a-4f48-aa7d-f4fb1af2ef34"; // id persetujuan contoh
const logRow = (d: unknown, status = "incomplete") => ({ // pembuat baris log dengan status bawaan incomplete
  status, // status baris log
  created_at: fx.source.created_at, // timestamp asli fixture
  details: d, // muatan details log
});
const facts = (d: unknown) => agentLogFacts(logRow(d)); // helper pembentuk fakta log dari detail

// Menjamin: file `src/lib/consentAutoCheck.ts` di frontend tetap identik byte demi byte dengan sumber utamanya `backend/services/consent-auto-check.ts`.
// Kenapa penting: frontend dan backend wajib memakai aturan persetujuan otomatis yang 100% sama agar layar Persetujuan tidak pernah berbeda keputusan dengan ekstensi/backend.
// Input: isi teks mentah kedua file di disk (dilewati otomatis dengan `t.skip` bila repo backend tidak berada di sebelah frontend).
// Harapan: teks kedua berkas persis sama tanpa perbedaan satu byte pun.
test("consentAutoCheck.ts identik dengan backend/services/consent-auto-check.ts (satu aturan, salinan byte demi byte)", (t) => {
  const original = new URL("../../backend/services/consent-auto-check.ts", import.meta.url); // lokasi berkas backend
  if (!existsSync(original)) return t.skip("repositori backend tidak ada di samping frontend"); // bila repo backend tidak ada, tes dilewati (skip), bukan gagal
  assert.equal( // Arti: kedua salinan paritas wajib selalu sinkron 100%.
    readFileSync(new URL("../src/lib/consentAutoCheck.ts", import.meta.url), "utf8"), // isi salinan frontend
    readFileSync(original, "utf8"), // isi berkas sumber di backend
  );
});

// Menjamin: `src/lib/consentAutoCheck.ts` adalah modul murni tanpa satu pun baris `import`.
// Kenapa penting: file ini diimpor oleh `agentEvidence.ts` yang dijalankan langsung di Node.js test runner tanpa bundler dan disalin lintas repo; bebas import mencegah ketergantungan path rusak.
// Input: teks sumber `src/lib/consentAutoCheck.ts`.
// Harapan: 0 kecocokan baris `import`.
test("consentAutoCheck.ts lib murni tanpa impor (dibaca agentEvidence.ts, yang dijaga tetap murni)", () => {
  const src = readFileSync(new URL("../src/lib/consentAutoCheck.ts", import.meta.url), "utf8"); // baca source sebagai teks
  assert.deepEqual([...src.matchAll(/^\s*import\s.*$/gm)], []); // Arti: modul tetap mandiri tanpa ketergantungan impor eksternal.
});

// Menjamin: pada log nyata SmartRecruiters yang memuat 2 kolom tanpa label + 1 persetujuan pemrosesan data, pertanyaan persetujuan disaring hilang sehingga hanya tersisa 2 pertanyaan dan `questions_pending` turun menjadi 2.
// Kenapa penting: mencegah kartu Persetujuan dari percobaan lama tetap menanyakan kotak persetujuan pemrosesan data yang seharusnya sudah dicentang otomatis oleh agen.
// Input: `details` dari fixture log nyata.
// Harapan: `f.questions` dan `questionsToAnswer(f)` hanya memuat 2 kolom tanpa label, dan `f.questions_pending === 2`.
test("UAT-058 data nyata: persetujuan pemrosesan data hilang dari pertanyaan, kolom tanpa label tetap", () => {
  const f = facts(details); // fakta log dari fixture
  assert.deepEqual( // Arti: pertanyaan persetujuan pemrosesan data otomatis disaring keluar, menyisakan 2 kolom tanpa label.
    f.questions?.map((q) => q.label),
    ["Kolom wajib tanpa label 1", "Kolom wajib tanpa label 2"],
  );
  assert.deepEqual( // Arti: daftar kunci pertanyaan untuk pengguna bebas dari kunci persetujuan pemrosesan data.
    questionsToAnswer(f).map((q) => q.key),
    ["kolom wajib tanpa label 1", "kolom wajib tanpa label 2"],
  );
  assert.equal( // Arti: penghitung `questions_pending` ikut berkurang dari 3 menjadi 2 agar lencana kartu akurat.
    f.questions_pending,
    2,
    "jumlah tertunda dikurangi persetujuan yang dicentang otomatis",
  );
});

// Menjamin: bila sebuah kartu hanya memiliki satu pertanyaan berupa persetujuan pemrosesan data, penyaringan membuatnya kosong (0 tertunda, validasi lolos), berbeda dengan perilaku lama yang memblokir tombol aksi.
// Kenapa penting: membebaskan kartu persetujuan yang sebelumnya macet total gara-gara pertanyaan persetujuan pemrosesan data lama.
// Input: log berisi hanya `details.questions[2]` (`questions_pending: 1`) dibandingkan dengan simulasi perilaku lama `before`.
// Harapan: sesudah perbaikan -> `questionsToAnswer === []`, `questions_pending === 0`, `validateAnswers.ok === true`; sebelum perbaikan -> `validateAnswers.ok === false`.
test("UAT-058: kartu yang hanya menanyakan persetujuan data tidak lagi menahan simpan dan jalankan ulang", () => {
  const onlyConsent = { ...details, questions: [details.questions[2]], questions_pending: 1 }; // log hanya berisi pertanyaan persetujuan
  const f = facts(onlyConsent); // fakta log
  assert.deepEqual(questionsToAnswer(f), [], "tidak ada pertanyaan yang harus dijawab"); // Arti: tidak ada lagi pertanyaan yang mengganggu pengguna.
  assert.equal(f.questions_pending, 0); // Arti: jumlah tertunda turun ke 0.
  assert.deepEqual(validateAnswers(questionsToAnswer(f), {}), { ok: true, errors: {} }); // Arti: validasi langsung lolos tanpa perlu mengisi apa pun.

  // Sebelum perbaikan pertanyaan itu wajib: tanpa jawaban kartu menolak ("Lengkapi semua jawaban dulu").
  const before = [ // simulasi perilaku lama: pertanyaan persetujuan wajib
    { key: CONSENT_KEY, label: details.questions[2].label, kind: "check" as const, required: true },
  ];
  assert.equal(validateAnswers(before, {}).ok, false); // Arti: membuktikan tanpa penyaringan, kartu tersebut memang sebelumnya macet di validasi.
});

// Menjamin: lewat pipeline penuh `buildAgentApplyRows` yang dipakai halaman `/approvals`, baris agen milik persetujuan tersebut tidak lagi memuat pertanyaan persetujuan pemrosesan data dan melaporkan `questions_pending === 2`.
// Kenapa penting: memverifikasi penyaringan juga aktif pada struktur data akhir yang langsung dirender oleh daftar kartu `/approvals`.
// Input: satu baris antrean `extension_apply` selesai dan satu log ekstensi dari fixture untuk `APPROVAL_ID`.
// Harapan: baris agen ditemukan dengan `channel: "extension"`, 2 pertanyaan tersisa, `CONSENT_KEY` tidak ada, dan `questions_pending === 2`.
test("UAT-058: lewat baris agen yang dipakai layar (buildAgentApplyRows), pertanyaan persetujuan tidak ada di baris itu", () => {
  const queue = [ // antrean contoh: satu pekerjaan ekstensi selesai
    {
      id: "ce9814ea", // ID item antrean contoh
      job_type: "extension_apply", // jenis tugas ekstensi
      status: "completed", // status selesai
      created_at: "2026-12-03T17:26:00Z", // waktu dibuat
      payload: { approval_request_id: APPROVAL_ID }, // tertaut ke persetujuan uji
    },
  ];
  const extensionLogs = [ // log ekstensi untuk persetujuan yang sama
    { ...logRow({ ...details, approval_request_id: APPROVAL_ID }), id: "b7b9a46d" },
  ];
  const row = buildAgentApplyRows(queue, [], extensionLogs)[APPROVAL_ID]; // bangun baris agen untuk kartu persetujuan itu
  assert.ok(row, "baris agen ada"); // Arti: kartu persetujuan berhasil mencocokkan log ekstensinya.
  assert.equal(row.channel, "extension"); // Arti: kanal agen tercatat tepat sebagai ekstensi.
  assert.equal(row.questions?.length, 2); // Arti: hanya 2 pertanyaan non-persetujuan yang tersisa di baris layar.
  assert.equal( // Arti: kunci pertanyaan persetujuan pemrosesan data benar-benar tidak muncul lagi di kartu.
    row.questions?.some((q) => q.key === CONSENT_KEY),
    false,
  );
  assert.equal(row.questions_pending, 2); // Arti: angka lencana pertanyaan tertunda konsisten bernilai 2.
});

// Menjamin: seluruh 6 jenis persetujuan yang dikecualikan di fixture (pemasaran, data sensitif, pihak ketiga, pernyataan kebenaran, syarat & ketentuan, tawaran lowongan masa depan) TIDAK pernah disembunyikan atau dicentang otomatis, dan tetap memblokir validasi bila belum dijawab pengguna.
// Kenapa penting: menjaga batas hukum dan privasi yang tegas agar Applify tidak pernah menyetujui promosi pemasaran, berbagi data pihak ketiga, atau deklarasi legal atas nama pelamar tanpa izin eksplisit.
// Input: 6 kasus negatif `fx.negatives` dari fixture JSON.
// Harapan: setiap kasus menghasilkan `isAutoCheckedConsentQuestion === false`, alasan penolakan cocok `n.expect`, tetap muncul di `questionsToAnswer`, `questions_pending === 1`, dan `validateAnswers.ok === false`.
test("UAT-058: persetujuan yang dikecualikan (pemasaran, data sensitif, pihak ketiga, kebenaran, syarat, masa depan) tetap ditanyakan dan wajib", () => {
  assert.equal(fx.negatives.length, 6); // Arti: seluruh 6 kategori pengecualian wajib terwakili di fixture.
  for (const n of fx.negatives) { // uji satu per satu keenam kategori persetujuan sensitif
    const q = n.question; // ambil objek pertanyaan dari kasus negatif
    assert.equal(isAutoCheckedConsentQuestion(q), false, n.name); // Arti: tidak boleh dianggap persetujuan otomatis.
    assert.deepEqual( // Arti: verifikasi alasan penolakan spesifik (marketing/sensitive/third_party/dll) sesuai harapan.
      dataProcessingConsentVerdict(q.label),
      { autoCheck: false, reason: n.expect },
      n.name,
    );
    const f = facts({ // fakta log untuk satu pertanyaan negatif
      channel: "extension",
      reason: "partly_filled",
      questions: [q],
      questions_pending: 1,
    });
    const open = questionsToAnswer(f); // pertanyaan yang masih terbuka
    assert.deepEqual( // Arti: pertanyaan persetujuan sensitif tetap tampil untuk dijawab langsung oleh pengguna.
      open.map((x) => x.key),
      [q.key],
      n.name,
    );
    assert.equal(f.questions_pending, 1, n.name); // Arti: tetap terhitung 1 pertanyaan tertunda.
    assert.equal( // Arti: tanpa konfirmasi pengguna, kartu tetap menolak dilanjutkan.
      validateAnswers(open, {}).ok,
      false,
      `${n.name}: tanpa jawaban kartu tetap menolak`,
    );
  }
});

// Menjamin: penyembunyian otomatis hanya berlaku ketat pada log yang membawa `reason: "consent"` + `required: true` + jenis checkbox/radio/select sah + teks privasi bersih tanpa kata pemasaran; log worker tanpa alasan, kolom opsional, kotak teks, label umum "Saya setuju", maupun konteks newsletter tetap ditampilkan.
// Kenapa penting: mencegah penyembunyian berlebihan yang tidak sengaja menyembunyikan pertanyaan penting dari worker atau kotak persetujuan yang bercampur newsletter pemasaran.
// Input: pertanyaan persetujuan asli dari fixture lalu dimutasi satu per satu (reason undefined, marketing_optin, required false, kind text, label umum, context newsletter).
// Harapan: bentuk asli disembunyikan (`keep({}) === false`), sedangkan keenam mutasi tetap ditampilkan (`true`).
test("UAT-058: hanya log yang mencatat alasan consent dan wajib yang disembunyikan (log worker dan kolom opsional tetap)", () => {
  const q = details.questions[2]; // pertanyaan persetujuan dari fixture
  const keep = (over: Record<string, unknown>) => // helper: bernilai true bila pertanyaan tetap tampil sesudah dimutasi
    facts({ channel: "extension", questions: [{ ...q, ...over }] }).questions?.length === 1;
  assert.equal(keep({}), false, "kontrol: bentuk aslinya disembunyikan"); // Arti: kontrol positif membuktikan bentuk asli memang disembunyikan.
  assert.equal(keep({ reason: undefined }), true, "log worker tanpa alasan"); // Arti: log worker tanpa `reason: "consent"` tidak disembunyikan sepihak.
  assert.equal(keep({ reason: "marketing_optin" }), true); // Arti: alasan pemasaran tetap ditampilkan.
  assert.equal( // Arti: kotak opsional tetap tampil apa adanya bila sempat dicatat log.
    keep({ required: false }),
    true,
    "opsional tidak menahan kartu, tetap tampil bila dicatat",
  );
  assert.equal(keep({ kind: "text" }), true, "kolom teks bukan kotak persetujuan"); // Arti: input teks biasa tidak pernah diperlakukan sebagai centang persetujuan.
  assert.equal(keep({ label: "Saya setuju" }), true, "label umum tanpa teks privasi"); // Arti: label terlalu umum tanpa konteks pemrosesan data tidak disembunyikan.
  assert.equal( // Arti: teks konteks yang menyelipkan newsletter/promo menggugurkan izin centang otomatis.
    keep({ context: "Saya juga ingin menerima newsletter dan promo" }),
    true,
    "teks bantu pemasaran menggugurkan",
  );
});

// Menjamin: variasi jenis kontrol (radio 1 opsi "I agree", radio "Yes"/"No", select "Ya"/"Tidak") ikut disembunyikan konsisten dengan perencana ekstensi, sementara select 1 opsi, radio beropsi sembarang ("Option A"/"B"), dan radio 3 opsi ("Yes"/"Maybe"/"No") tetap ditanyakan ke pengguna.
// Kenapa penting: memastikan aturan penyembunyian di frontend selaras persis dengan jenis kontrol yang benar-benar bisa diisi otomatis oleh perencana ekstensi.
// Input: kalimat persetujuan pemrosesan data yang sama dengan 6 kombinasi `kind` dan `options`.
// Harapan: 3 kombinasi deterministik menghasilkan panjang 0 (disembunyikan); 3 kombinasi ambigu menghasilkan panjang 1 (tetap ditanyakan).
test("UAT-058: radio satu pilihan dan pilihan ya/tidak dinilai seperti perencana", () => {
  const text = "I consent to the processing of my personal data for recruitment purposes"; // kalimat persetujuan pemrosesan data sah
  const parse = (over: Record<string, unknown>) => // helper: pertanyaan yang tersisa setelah penyaringan
    facts({
      channel: "extension",
      questions: [{ key: "k", label: text, reason: "consent", required: true, ...over }],
    }).questions ?? [];
  assert.equal(parse({ kind: "radio", options: ["I agree"] }).length, 0); // Arti: radio 1 opsi persetujuan aman disembunyikan karena dicentang otomatis.
  assert.equal(parse({ kind: "radio", options: ["Yes", "No"] }).length, 0); // Arti: radio biner Yes/No aman disembunyikan.
  assert.equal(parse({ kind: "select", options: ["Ya", "Tidak"] }).length, 0); // Arti: dropdown biner Ya/Tidak aman disembunyikan.
  assert.equal( // Arti: dropdown satu pilihan tidak disentuh perencana sehingga tetap ditampilkan ke pengguna.
    parse({ kind: "select", options: ["Yes"] }).length,
    1,
    "satu pilihan pada dropdown tidak dicentang perencana",
  );
  assert.equal(parse({ kind: "radio", options: ["Option A", "Option B"] }).length, 1); // Arti: pilihan bukan Ya/Tidak yang jelas tetap diserahkan ke pengguna.
  assert.equal(parse({ kind: "radio", options: ["Yes", "Maybe", "No"] }).length, 1); // Arti: radio dengan opsi ketiga ("Maybe") dianggap ambigu sehingga tetap ditanyakan.
});

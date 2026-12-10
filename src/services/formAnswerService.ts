/**
 * src/services/formAnswerService.ts : "bank jawaban" formulir lamaran dan pemicu jalan ulang agen.
 *
 * PERAN FILE
 * Agen pengisi formulir (worker Playwright atau Ekstensi Browser) kadang menemukan isian wajib yang tidak bisa
 * dijawab dari profil pengguna, misalnya "Berapa gaji yang diharapkan?". Agen lalu berhenti sebelum kirim dan
 * mencatat pertanyaannya. Pengguna menjawab di halaman /approvals; file ini menyimpan jawaban itu ke tabel
 * `user_form_answers` (satu baris per pertanyaan), membacanya lagi, menghapusnya, dan meminta backend menjalankan
 * agen sekali lagi (rerun) dengan jawaban yang sudah tersimpan. Semua baca-tulis tabel memakai sesi login
 * pengguna sendiri (tanpa service role), jadi yang menjaga "hanya baris milik sendiri" adalah RLS di Postgres.
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh:
 *   - src/components/AgentQuestions.tsx   : kartu "Agen butuh jawabanmu" di /approvals (answersByKey, saveAnswers,
 *                                           rerunApproval, describeAnswerError, describeRerunError).
 *   - src/hooks/useSavedAnswers.ts        : memuat daftar jawaban lewat listAnswers.
 *   - src/components/SavedAnswers.tsx     : daftar jawaban tersimpan di halaman /settings (ubah dan hapus).
 *   - src/components/AgentSecurityCode.tsx, AgentManualSubmit.tsx, OutcomeActions.tsx : tombol "jalankan agen lagi"
 *                                           (rerunApproval dan describeRerunError).
 * Memanggil:
 *   - src/lib/supabase.ts         : klien Supabase di browser (tabel user_form_answers, auth.getUser).
 *   - src/lib/formQuestions.ts    : fungsi murni (batas panjang jawaban, deteksi tabel belum ada, teks status rerun).
 *   - src/lib/apiErrors.ts        : describeApiError, mengubah galat backend menjadi pesan Indonesia.
 *   - src/services/automationApi.ts : rerunApproval, yaitu POST /api/approvals/:id/rerun ke backend Fastify
 *                                     (backend/api/routes/approval.ts, aturannya di backend/services/rerun-guard.ts).
 * Pembaca di sisi lain: worker (service role) membaca tabel yang sama untuk mengisi lowongan berikutnya.
 *
 * ANALOGI LARAVEL / MYSQL
 * File ini setara kelas Repository/Service untuk model `UserFormAnswer`. `supabase.from("user_form_answers")
 * .select(...)` mirip `UserFormAnswer::select(...)`. `.upsert(..., { onConflict })` mirip `updateOrCreate()`.
 * RLS (Row Level Security) mirip global scope `where user_id = auth()->id()` yang menempel di model, hanya saja
 * ditegakkan oleh database sendiri, bukan oleh kode PHP. `rerunApproval` mirip memanggil route POST di
 * routes/api.php yang memasukkan job ke queue Laravel.
 *
 * DAFTAR ISI
 *   - SavedAnswer            : bentuk satu baris jawaban yang dipakai UI.
 *   - AnswersTableMissingError : galat "tabel user_form_answers belum ada" (migrasi belum dijalankan).
 *   - AnswerInputError       : galat masukan (jawaban kosong, terlalu panjang, sesi habis) dengan pesan siap tampil.
 *   - TABLE, mockRows        : nama tabel dan penyimpanan memori untuk mode demo.
 *   - fail, cleanRow         : pembantu internal (terjemah galat, bersihkan baris dari database).
 *   - listAnswers            : baca semua jawaban milik pengguna.
 *   - answersByKey           : ubah daftar jawaban menjadi peta kunci -> jawaban.
 *   - saveAnswers            : simpan atau perbarui jawaban (upsert).
 *   - deleteAnswer           : hapus satu jawaban.
 *   - rerunApproval          : minta backend menjalankan ulang agen untuk satu persetujuan.
 *   - describeRerunError, describeAnswerError : galat -> pesan untuk pengguna.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa memakai upsert, bukan insert biasa?
 *   J: Tabel punya batas unik (user_id, question_key). Pertanyaan yang sama dijawab dua kali harus menimpa jawaban
 *      lama, bukan membuat baris ganda atau gagal. `onConflict: "user_id,question_key"` menunjuk batas unik itu.
 *      Setara `INSERT ... ON CONFLICT (user_id, question_key) DO UPDATE` di Postgres, atau `updateOrCreate` di Laravel.
 *   T: Kenapa user_id diambil dari supabase.auth.getUser(), bukan dikirim dari komponen?
 *   J: Supaya komponen tidak bisa menulis atas nama orang lain. Lagipula kebijakan RLS "insert own" memeriksa
 *      auth.uid() = user_id, jadi database menolak user_id yang tidak sama dengan pengguna yang login.
 *   T: Kenapa deleteAnswer hanya memakai .eq("id", id) tanpa filter user_id?
 *   J: Kebijakan RLS "delete own" membuat baris milik orang lain tidak terlihat dan tidak bisa dihapus, jadi id
 *      milik orang lain tidak mengenai satu baris pun. Filter user_id di kode hanya akan jadi pengaman ganda.
 *   T: Apa yang terjadi kalau migrasi tabel belum dijalankan di database?
 *   J: Postgres/PostgREST menjawab kode 42P01 atau PGRST205. Fungsi fail() mengubahnya menjadi
 *      AnswersTableMissingError berpesan Indonesia, jadi layar menampilkan pesan yang jelas dan tidak crash.
 */
// supabase = klien Supabase JS yang sudah dikonfigurasi (URL dan anon key) di src/lib/supabase.ts. Dipakai untuk
// query tabel (supabase.from(...)) dan membaca pengguna login (supabase.auth). Mirip facade DB:: dan Auth:: di Laravel.
import { supabase } from "@/lib/supabase";
// isMockMode() = true bila build memakai VITE_MOCK_MODE=true (mode demo). Di mode demo tidak ada panggilan ke
// Supabase; data hidup di memori saja. Fungsi ini membaca variabel env Vite saat dipanggil, bukan saat modul dimuat.
import { isMockMode } from "@/lib/appConfig";
// describeApiError(err, fallback) = ubah galat dari backend (status HTTP dan kode seperti quota_exhausted) menjadi
// kalimat Indonesia yang bisa ditindaklanjuti. Mirip lang/id/validation.php di Laravel, tetapi untuk galat API.
import { describeApiError } from "@/lib/apiErrors";
// automationApi = kumpulan fungsi pemanggil backend Fastify (fetch + token login). Di sini hanya dipakai untuk
// rerunApproval. Mirip kelas HTTP client yang memanggil route api.php milik aplikasi sendiri.
import { automationApi } from "@/services/automationApi";
// Pembantu murni dari src/lib/formQuestions.ts (tanpa efek samping, mudah dites):
//   ANSWERS_TABLE_MISSING_TEXT = pesan Indonesia bila tabel belum ada; MAX_ANSWER_LENGTH = batas panjang jawaban (2000);
//   isMissingAnswersTable      = apakah galat ini berarti tabel user_form_answers belum ada;
//   rerunStatusMessage         = status HTTP rerun (404/409/410/422/429) -> pesan pengguna;
//   AnswerRow                  = tipe baris yang disimpan (question_key, question_label, answer).
// Kata `type` di depan AnswerRow berarti hanya tipe TypeScript: dihapus saat build, tidak ada di JavaScript hasil.
import {
  ANSWERS_TABLE_MISSING_TEXT, // teks bila tabel user_form_answers belum ada di database
  MAX_ANSWER_LENGTH, // batas panjang satu jawaban
  isMissingAnswersTable, // mengenali galat "tabel belum ada" dari Postgres
  rerunStatusMessage, // status HTTP rerun menjadi kalimat Indonesia
  type AnswerRow, // tipe satu jawaban yang akan disimpan
} from "@/lib/formQuestions";

/**
 * Bank jawaban formulir (tabel user_form_answers) dan pemicu jalan ulang agen.
 *
 * Pengguna menjawab pertanyaan yang tidak bisa dijawab agen dari profil; jawabannya disimpan per kunci
 * pertanyaan (lihat questionKey) dan dipakai lagi oleh worker untuk lowongan lain. Dibaca dan ditulis
 * dengan sesi pengguna sendiri (RLS hanya mengizinkan baris sendiri). Tabelnya mungkin belum ada di database
 * (migrasi belum dijalankan): galatnya dilempar sebagai AnswersTableMissingError dengan pesan untuk pengguna.
 */

/**
 * SavedAnswer : satu baris jawaban tersimpan seperti yang dipakai antarmuka.
 *
 * `interface` = tipe TypeScript yang hanya ada saat pengembangan (tidak menghasilkan kode di browser). Mirip
 * docblock `@property` pada model Eloquent, tetapi diperiksa kompilator.
 *   - id          : kunci utama baris (uuid) di tabel user_form_answers.
 *   - question_key: kunci pertanyaan (label dinormalisasi, lihat questionKey di src/lib/formQuestions.ts). Kunci
 *                   inilah yang mencocokkan jawaban tersimpan dengan pertanyaan di formulir lowongan lain.
 *   - question_label: teks pertanyaan apa adanya dari formulir, untuk ditampilkan.
 *   - answer      : isi jawaban.
 *   - updated_at  : waktu terakhir diubah (ISO string), null bila tidak terbaca.
 */
export interface SavedAnswer {
  id: string; // id baris jawaban
  question_key: string; // kunci pertanyaan yang sudah dinormalkan (dipakai mencocokkan pertanyaan formulir)
  question_label: string; // teks pertanyaan asli
  answer: string; // jawaban yang disimpan pengguna
  updated_at: string | null; // waktu terakhir diubah
}

/**
 * AnswersTableMissingError : galat khusus "tabel user_form_answers belum ada di database".
 *
 * `extends Error` = kelas turunan dari Error bawaan JavaScript. Pemanggil bisa membedakannya dari galat lain
 * dengan `err instanceof AnswersTableMissingError` (mirip `catch (QueryException $e)` yang spesifik di PHP).
 * Penyebab umum: file migrasi database/migrations/2026-11-23_user_form_answers.sql belum dijalankan.
 *
 * Efek samping: tidak ada. `message` diisi ANSWERS_TABLE_MISSING_TEXT yang sudah berbahasa Indonesia.
 *
 * Kalau diubah: menghapus kelas ini membuat useSavedAnswers dan layar Pengaturan tidak bisa membedakan "tabel belum
 * ada" dari galat jaringan biasa, sehingga pesan yang tampil jadi kurang tepat.
 */
/** Tabel user_form_answers belum ada di database. `message` sudah berbahasa Indonesia dan siap ditampilkan. */
export class AnswersTableMissingError extends Error {
  // Properti `code` memberi penanda yang stabil (bukan teks pesan) supaya kode lain bisa mengecek jenis galatnya.
  code = "answers_table_missing";
  constructor() { // constructor tanpa argumen
    super(ANSWERS_TABLE_MISSING_TEXT); // pesan tetap dari ANSWERS_TABLE_MISSING_TEXT
    // `name` diatur manual karena kelas turunan Error tidak otomatis memakai namanya sendiri di log dan di DevTools.
    this.name = "AnswersTableMissingError";
  }
}

/**
 * AnswerInputError : galat masukan dari pengguna atau sesi, pesannya sudah berbahasa Indonesia.
 *
 * Dilempar oleh saveAnswers (belum ada jawaban, jawaban kosong atau terlalu panjang, sesi login habis) dan
 * deleteAnswer (id kosong). Karena pesannya sudah siap tampil, describeAnswerError mengembalikannya apa adanya.
 *
 * Parameter: message = kalimat Indonesia untuk pengguna.
 * Kalau diubah: bila kelas ini dihapus dan diganti Error biasa, describeAnswerError tidak lagi tahu pesan mana yang
 * aman ditampilkan, lalu semuanya jatuh ke teks cadangan (fallback).
 */
/** Galat yang pesannya sudah berbahasa Indonesia dan boleh ditampilkan apa adanya. */
export class AnswerInputError extends Error {
  constructor(message: string) { // constructor menerima pesan
    super(message); // teruskan pesan ke Error bawaan
    this.name = "AnswerInputError"; // nama kelas supaya bisa dikenali lewat instanceof
  }
}

// Nama tabel di Postgres. Dijadikan konstanta supaya tidak salah ketik di tiga tempat (select, upsert, delete).
const TABLE = "user_form_answers";

// `let` (bukan const) karena daftarnya diganti utuh setiap kali menyimpan atau menghapus. Variabel level modul ini
// hanya dipakai di mode demo dan hilang saat halaman dimuat ulang. Mirip array di session() yang tidak pernah ke DB.
// Mode demo tidak memanggil Supabase: jawaban hanya hidup di memori selama halaman terbuka.
let mockRows: SavedAnswer[] = [];

/**
 * fail : lempar galat dengan jenis yang tepat. Tidak pernah mengembalikan nilai.
 *
 * Tipe kembali `never` berarti fungsi ini selalu melempar (tidak pernah selesai normal), sehingga kompilator tahu kode
 * sesudah `if (error) fail(error);` tidak dijalankan bila ada galat.
 *
 * Parameter: error = objek galat dari Supabase/PostgREST (bentuknya tidak dipercaya, makanya `unknown`).
 * Langkah: (1) bila galat berarti tabel belum ada, lempar AnswersTableMissingError; (2) selain itu lempar galat
 * aslinya tanpa diubah (nanti diterjemahkan describeAnswerError).
 * Kalau diubah: menghapus baris pertama membuat galat "tabel belum ada" jatuh ke pesan umum, bukan pesan yang jelas.
 */
function fail(error: unknown): never {
  if (isMissingAnswersTable(error)) throw new AnswersTableMissingError(); // galat "tabel belum ada" menjadi galat khusus yang ramah
  throw error; // galat lain dilempar apa adanya
}

/**
 * cleanRow : ubah satu baris mentah dari database menjadi SavedAnswer yang pasti bentuknya benar.
 *
 * Masukan dari luar tidak dipercaya, jadi tipenya `unknown` dan diperiksa satu per satu (pola type narrowing).
 * Nilai kembali: SavedAnswer, atau null bila baris rusak (bukan objek, atau id/question_key/answer bukan string).
 * Aturan cadangan: question_label kosong dipakai question_key sebagai gantinya; updated_at yang bukan string jadi null.
 * Tidak ada efek samping. Baris rusak dibuang diam-diam oleh pemanggil (lihat filter di listAnswers).
 */
function cleanRow(row: unknown): SavedAnswer | null {
  if (typeof row !== "object" || row === null) return null; // bukan objek: baris tidak sah
  // `as Record<string, unknown>` = pernyataan tipe (type assertion): "anggap ini kamus string -> nilai tak dikenal".
  // Aman karena baris sebelumnya sudah memastikan row adalah objek bukan null. Nilai di dalamnya tetap diperiksa satu-satu.
  const r = row as Record<string, unknown>;
  // Tiga kolom ini wajib string (kolom NOT NULL di tabel). Bila salah satunya bukan string, baris dianggap rusak.
  if (typeof r.id !== "string" || typeof r.question_key !== "string" || typeof r.answer !== "string") return null;
  return { // kembalikan baris yang sudah bersih
    id: r.id, // id baris
    question_key: r.question_key, // kunci pertanyaan
    // Label kosong atau bukan string: pakai kunci pertanyaan sebagai teks tampil supaya kartu tidak kosong.
    question_label: typeof r.question_label === "string" && r.question_label ? r.question_label : r.question_key,
    answer: r.answer, // jawaban
    updated_at: typeof r.updated_at === "string" ? r.updated_at : null, // waktu ubah bila berupa teks, selain itu null
  };
}

/**
 * listAnswers : baca semua jawaban tersimpan milik pengguna yang sedang login (terbaru diubah paling atas).
 *
 * Nilai kembali: Promise berisi array SavedAnswer (maksimal 500 baris). `async` + `Promise` = fungsi asinkron, hasilnya
 * didapat dengan `await` (mirip menunggu hasil query, tetapi tidak memblokir browser).
 * Langkah kerja:
 *   1. Mode demo: kembalikan salinan mockRows (`[...mockRows]` = spread, membuat array baru agar aslinya aman).
 *   2. Query Supabase. Padanan SQL: SELECT id, question_key, question_label, answer, updated_at FROM user_form_answers
 *      ORDER BY updated_at DESC LIMIT 500. Tidak ada WHERE user_id: RLS "select own" menambahkannya otomatis.
 *   3. Bila Supabase mengembalikan galat, panggil fail() (melempar). `data ?? []` = pakai array kosong bila data null.
 *   4. Bersihkan tiap baris dengan cleanRow lalu buang yang null.
 * Kasus tepi: tabel belum ada -> AnswersTableMissingError; baris rusak dibuang tanpa galat.
 * Efek samping: hanya membaca database. Dipanggil oleh useSavedAnswers dan SavedAnswers.
 *
 * Kalau diubah: mengganti `ascending: false` menjadi true membalik urutan daftar; menghapus `.limit(500)` membuat
 * semua baris ikut terbaca (aman secara hasil, tetapi bisa berat bila jawaban sangat banyak).
 */
/** Semua jawaban tersimpan milik pengguna, yang terbaru diubah lebih dulu. */
export async function listAnswers(): Promise<SavedAnswer[]> {
  // Mode demo: tidak menyentuh Supabase sama sekali.
  if (isMockMode()) return [...mockRows];
  // Padanan SQL: SELECT id, question_key, question_label, answer, updated_at FROM user_form_answers ORDER BY updated_at DESC LIMIT 500. RLS membatasi baris ke pengguna sendiri. Padanan Eloquent: UserFormAnswer::latest('updated_at')->limit(500)->get(). Kalau diubah: tanpa .limit() semua jawaban ikut diunduh; ascending true menaruh jawaban terlama di atas.
  const { data, error } = await supabase // kirim query (lihat padanan SQL di atas)
    .from(TABLE)
    .select("id, question_key, question_label, answer, updated_at")
    // ORDER BY updated_at DESC: jawaban yang paling baru diubah tampil di atas.
    .order("updated_at", { ascending: false })
    .limit(500);
  if (error) fail(error); // bila ada galat, fail() melempar galat yang sesuai
  // `(r): r is SavedAnswer => r !== null` = type guard (penjaga tipe): memberi tahu TypeScript bahwa setelah filter ini
  // tidak ada lagi null di array, jadi hasilnya bertipe SavedAnswer[] tanpa null.
  return (data ?? []).map(cleanRow).filter((r): r is SavedAnswer => r !== null);
}

/**
 * answersByKey : ubah daftar jawaban menjadi kamus { question_key: answer }.
 *
 * Parameter: rows = daftar SavedAnswer (`readonly` = fungsi ini tidak mengubah array masukan).
 * Nilai kembali: objek biasa; mirip `$rows->pluck('answer', 'question_key')` di Laravel Collection.
 * Dipakai AgentQuestions untuk mengisi kolom jawaban lebih dulu (initialAnswers) dari jawaban yang sudah tersimpan.
 * Kasus tepi: bila dua baris punya question_key sama, yang belakangan menimpa. Di database kunci itu unik, jadi tidak terjadi.
 * Efek samping: tidak ada.
 *
 * Kalau diubah: bila kuncinya diganti selain question_key, jawaban tersimpan tidak lagi cocok dengan pertanyaan di
 * formulir dan kolom tidak terisi otomatis.
 */
/** Jawaban per kunci pertanyaan, untuk mengisi formulir lebih dulu (initialAnswers). */
export function answersByKey(rows: readonly SavedAnswer[]): Record<string, string> {
  const out: Record<string, string> = {}; // peta kosong kunci -> jawaban
  for (const r of rows) out[r.question_key] = r.answer; // isi peta; jawaban dengan kunci sama menimpa yang sebelumnya
  return out; // kembalikan peta
}

/**
 * saveAnswers : simpan atau perbarui jawaban ke bank jawaban (tabel user_form_answers).
 *
 * Parameter: rows = baris { question_key, question_label, answer } yang disusun answersToRows di lib/formQuestions.ts.
 * Nilai kembali: Promise<void> (tidak ada nilai; sukses bila tidak melempar).
 * Langkah kerja:
 *   1. Validasi: daftar tidak boleh kosong, dan tiap baris wajib punya kunci, label, jawaban tidak kosong (setelah trim)
 *      dan tidak lebih panjang dari MAX_ANSWER_LENGTH. Satu baris buruk membatalkan SEMUA (tidak ada yang tersimpan).
 *   2. Mode demo: tulis ke mockRows (baris dengan kunci sama diganti dan ditaruh paling atas), lalu selesai.
 *   3. Ambil pengguna login dengan supabase.auth.getUser(); tanpa pengguna, lempar AnswerInputError "sesi berakhir".
 *   4. Upsert semua baris sekaligus dengan satu `now` yang sama sebagai updated_at. Padanan SQL: INSERT INTO
 *      user_form_answers (user_id, question_key, question_label, answer, updated_at) VALUES (...), (...)
 *      ON CONFLICT (user_id, question_key) DO UPDATE SET question_label = ..., answer = ..., updated_at = ...
 *      Kolom id dan created_at tidak dikirim, jadi pada baris lama nilai aslinya tetap.
 * Kasus tepi: tabel belum ada -> AnswersTableMissingError. RLS: upsert butuh kebijakan insert DAN update (keduanya ada).
 * Efek samping: menulis ke database (atau ke memori di mode demo).
 *
 * Kalau diubah: mengganti onConflict menjadi kolom lain membuat upsert gagal (tidak ada batas unik itu) atau
 * menggandakan baris; menghapus validasi membuat jawaban kosong ikut tersimpan lalu ditolak constraint database.
 */
/** Simpan atau perbarui jawaban (kunci unik per pengguna). Baris dengan jawaban kosong atau terlalu panjang ditolak. */
export async function saveAnswers(rows: readonly AnswerRow[]): Promise<void> {
  // Tidak ada baris sama sekali: pengguna menekan simpan tanpa mengisi apa pun.
  if (rows.length === 0) throw new AnswerInputError("Belum ada jawaban untuk disimpan.");
  for (const r of rows) { // periksa setiap baris sebelum menyimpan apa pun
    // Empat syarat gagal: kunci kosong, label kosong, jawaban kosong/spasi saja, atau jawaban lebih dari batas kolom.
    // Batas ini sama dengan constraint check di tabel (answer 1..2000 karakter), jadi galat tertangkap sebelum ke database.
    if (!r.question_key || !r.question_label || !r.answer.trim() || r.answer.length > MAX_ANSWER_LENGTH) {
      throw new AnswerInputError("Jawaban kosong atau terlalu panjang. Periksa lagi isiannya."); // satu baris tidak sah membatalkan seluruh penyimpanan
    }
  }
  if (isMockMode()) { // mode demo: simpan di memori
    for (const r of rows) { // telusuri baris yang disimpan
      // `...r` (spread) menyalin question_key, question_label, dan answer ke objek baru. id palsu dibuat dari kuncinya.
      const next: SavedAnswer = { id: `mock-${r.question_key}`, ...r, updated_at: new Date().toISOString() };
      // Taruh baris baru di depan dan buang baris lama berkunci sama: efek "timpa" seperti upsert di database.
      mockRows = [next, ...mockRows.filter((m) => m.question_key !== r.question_key)];
    }
    return; // selesai tanpa database
  }
  // Destructuring bersarang: ambil `data`, lalu dari `data` ambil `user`. user = null bila tidak ada sesi login.
  const { data: { user } } = await supabase.auth.getUser();
  // Tanpa pengguna, user_id tidak bisa diisi dan RLS pasti menolak. Beri pesan yang jelas, bukan galat database.
  if (!user) throw new AnswerInputError("Sesi login berakhir. Masuk lagi, lalu simpan jawabanmu.");
  // Satu cap waktu untuk semua baris dalam sekali simpan (format ISO 8601, mis. 2026-12-09T03:04:05.000Z).
  const now = new Date().toISOString();
  // Padanan SQL: INSERT INTO user_form_answers (user_id, question_key, question_label, answer, updated_at) VALUES (...) ON CONFLICT (user_id, question_key) DO UPDATE SET question_label = EXCLUDED.question_label, answer = EXCLUDED.answer, updated_at = EXCLUDED.updated_at. Padanan Eloquent: UserFormAnswer::updateOrCreate(['user_id' => $id, 'question_key' => $key], [...]). onConflict menyebut kolom kunci unik yang dipakai Postgres untuk memutuskan "baris sudah ada".
  // Cara lain yang hasilnya sama: select dulu lalu insert atau update per baris (dua langkah dan rawan balapan bila dua tab menyimpan bersamaan). Kalau diubah: bila onConflict dihapus, jawaban kedua untuk pertanyaan yang sama ditolak (pelanggaran kunci unik) atau menjadi baris ganda; bila user_id dihapus dari baris, RLS menolak penyimpanan.
  const { error } = await supabase // kirim UPSERT (lihat padanan SQL di atas)
    .from(TABLE)
    // map = ubah tiap baris jadi objek yang siap ditulis: tambah user_id dari sesi login dan updated_at. `...r` menyalin
    // tiga kolom dari baris asli. onConflict menunjuk batas unik (user_id, question_key) yang menentukan "menimpa".
    .upsert(rows.map((r) => ({ user_id: user.id, ...r, updated_at: now })), { onConflict: "user_id,question_key" });
  if (error) fail(error); // bila ada galat, fail() melempar galat yang sesuai
}

/**
 * deleteAnswer : hapus satu jawaban tersimpan berdasarkan id barisnya.
 *
 * Parameter: id = kolom id (uuid) dari SavedAnswer. Nilai kembali: Promise<void>.
 * Langkah: (1) id kosong -> AnswerInputError; (2) mode demo: buang dari mockRows; (3) nyata: DELETE FROM
 * user_form_answers WHERE id = :id. Baris milik orang lain tidak bisa terhapus karena RLS "delete own".
 * Kasus tepi: id yang tidak ada tidak menjadi galat (database menghapus nol baris). Galat lain lewat fail().
 * Efek samping: menghapus data (permanen, tidak ada tempat sampah). Dipakai tombol Hapus di SavedAnswers.
 *
 * Kalau diubah: bila `.eq("id", id)` dihapus, perintah DELETE tanpa syarat akan menghapus SEMUA baris milik pengguna
 * (RLS hanya membatasi ke barisnya sendiri). Itu sebabnya syarat id wajib ada.
 */
/** Hapus satu jawaban tersimpan milik pengguna. */
export async function deleteAnswer(id: string): Promise<void> {
  if (!id) throw new AnswerInputError("Jawaban tidak dikenali."); // id kosong: tidak ada yang bisa dihapus
  if (isMockMode()) { // mode demo
    mockRows = mockRows.filter((m) => m.id !== id); // buang dari memori
    return; // selesai
  }
  // Padanan SQL: DELETE FROM user_form_answers WHERE id = :id. Padanan Eloquent: UserFormAnswer::findOrFail($id)->delete(). Kalau diubah: tanpa .eq("id", id) semua jawaban pengguna ikut terhapus.
  const { error } = await supabase.from(TABLE).delete().eq("id", id);
  if (error) fail(error); // bila ada galat, fail() melempar
}

/**
 * rerunApproval : minta backend menjalankan lagi agen untuk persetujuan yang sama.
 *
 * Parameter: approvalId = id baris approval_requests. Nilai kembali: { queue_job_id } (id tugas antrean baru, atau null
 * bila server tidak menyebutnya).
 * Langkah: (1) panggil automationApi.rerunApproval, yaitu POST /api/approvals/:id/rerun dengan token login;
 * (2) backend memeriksa aturan (persetujuan masih berlaku, belum terkirim, tidak ada tugas aktif, batas 20 kali
 * jalan per persetujuan) lalu memasukkan tugas apply yang sama ke automation_queue; (3) di sini jawaban dicek
 * bentuknya: `success` harus tepat true.
 * Kasus tepi: backend menolak -> ApiError dengan status 404/409/410/422/429 (jadikan pesan lewat describeRerunError);
 * jawaban kosong atau success bukan true -> Error biasa "Agen belum bisa dijalankan lagi.".
 * Efek samping: menambah satu tugas di antrean (worker mulai bekerja). Tidak ada persetujuan baru: izin kirim yang lama dipakai.
 *
 * Kalau diubah: melonggarkan pemeriksaan `res.success !== true` membuat jawaban gagal yang berbentuk aneh dianggap sukses,
 * lalu layar menyatakan agen berjalan padahal tidak ada tugas yang diantrekan.
 */
/**
 * Antrekan ulang tugas apply yang sama untuk persetujuan ini (POST /api/approvals/:id/rerun) supaya agen
 * berjalan lagi dengan jawaban tersimpan. Melempar ApiError bila backend menolak; pakai describeRerunError.
 */
export async function rerunApproval(approvalId: string): Promise<{ queue_job_id: string | null }> {
  // POST /api/approvals/:id/rerun lewat automationApi.rerunApproval (src/services/automationApi.ts): antre ulang tugas agen untuk persetujuan yang sama. Contoh output: { success: true, queue_job_id: "9a..." }. Bila gagal: ApiError (404 tidak ada, 409 sudah berjalan, 410 kedaluwarsa, 422, 429) yang diterjemahkan describeRerunError.
  const res = await automationApi.rerunApproval(approvalId);
  if (!res || res.success !== true) throw new Error("Agen belum bisa dijalankan lagi."); // jawaban tidak sukses: lempar galat umum
  // queue_job_id opsional di jawaban server; yang bukan string dijadikan null agar tipe kembali tetap jelas.
  return { queue_job_id: typeof res.queue_job_id === "string" ? res.queue_job_id : null };
}

/**
 * describeRerunError : ubah galat rerunApproval menjadi pesan singkat untuk pengguna.
 *
 * Parameter: err = galat apa pun yang tertangkap di blok catch (tipe unknown). Nilai kembali: string Indonesia.
 * Langkah: ambil `status` HTTP dari galat; bila angka dan dikenal (404, 409, 410, 422, 429) pakai teks khususnya dari
 * rerunStatusMessage; bila tidak, serahkan ke describeApiError dengan teks cadangan "Agen belum bisa dijalankan lagi.".
 * Tidak ada efek samping.
 *
 * Kalau diubah: bila jalur status dihapus, semua galat rerun memakai pesan umum, dan pengguna tidak tahu apakah lamarannya
 * kedaluwarsa (410), sudah terkirim (409), atau terlalu sering dijalankan (429).
 */
/** Galat rerunApproval -> pesan singkat untuk pengguna (404, 409, 410, 422, 429 dijelaskan satu per satu). */
export function describeRerunError(err: unknown): string {
  // `as { status?: unknown } | null` = anggap err mungkin objek ber-status atau null. `?.status` (optional chaining) =
  // ambil status hanya bila objeknya ada; bila err null atau undefined hasilnya undefined, bukan galat.
  const status = (err as { status?: unknown } | null)?.status;
  // `a ?? b` (nullish coalescing) = pakai a bila bukan null/undefined, kalau tidak pakai b. Jadi pesan khusus status dicoba dulu.
  return rerunStatusMessage(typeof status === "number" ? status : undefined) ?? describeApiError(err, "Agen belum bisa dijalankan lagi.");
}

/**
 * describeAnswerError : ubah galat bank jawaban menjadi pesan untuk pengguna.
 *
 * Parameter: err = galat yang tertangkap; fallback = pesan cadangan sesuai konteks layar (mis. "Jawaban belum bisa
 * disimpan. Coba lagi."). Nilai kembali: string.
 * Aturan: galat kita sendiri (AnswersTableMissingError atau AnswerInputError) sudah berpesan Indonesia, jadi dipakai
 * apa adanya; galat mentah yang menandakan tabel belum ada diberi teks tabel-belum-ada; selain itu pakai fallback
 * supaya teks teknis (kode Postgres, nama kolom) tidak bocor ke layar.
 * Tidak ada efek samping.
 *
 * Kalau diubah: mengembalikan err.message untuk semua galat akan menampilkan pesan teknis berbahasa Inggris ke pengguna.
 */
/** Galat bank jawaban -> pesan untuk pengguna: tabel belum ada dan galat masukan dijelaskan, selainnya memakai `fallback`. */
export function describeAnswerError(err: unknown, fallback: string): string {
  if (err instanceof AnswersTableMissingError || err instanceof AnswerInputError) return err.message; // galat milik file ini: pakai pesannya langsung
  if (isMissingAnswersTable(err)) return ANSWERS_TABLE_MISSING_TEXT; // tabel jawaban belum ada: pakai teks khusus
  return fallback; // selain itu pakai pesan cadangan
}

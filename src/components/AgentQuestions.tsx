/*
 * ==========================================================================================================
 * AgentQuestions.tsx : kartu "Agen butuh jawabanmu" di halaman Persetujuan (/approvals)
 * ==========================================================================================================
 *
 * PERAN FILE
 * Saat worker (atau Ekstensi Browser) mengisi formulir lowongan, kadang ada isian wajib yang tidak bisa dijawab
 * dari profil pengguna. Agen lalu berhenti SEBELUM kirim dan mencatat daftar pertanyaannya di log percobaan
 * (tabel application_logs, kolom details.questions). File ini menampilkan pertanyaan itu sebagai formulir kecil
 * di bawah kartu persetujuan. Pengguna mengisi jawaban, jawabannya disimpan ke tabel user_form_answers (bank
 * jawaban yang dipakai ulang untuk lowongan lain), lalu tugas apply yang sama diantrekan ulang lewat backend
 * (POST /api/approvals/:id/rerun) supaya agen mencoba lagi dengan jawaban itu.
 * Tiga jenis pertanyaan TIDAK punya kolom isian: kolom rahasia (kind "secret_skip", mis. kata sandi atau PIN,
 * diisi sendiri di halaman lowongan), berkas yang harus diunggah sendiri (kind "file"), dan kolom wajib tanpa
 * label (reason "no_label", hanya keterangan).
 *
 * POSISI DI ALUR APPLIFY
 * Pengguna klik Setujui di /approvals -> tugas apply masuk antrean (tabel automation_queue) -> worker atau
 * ekstensi mengisi formulir lowongan -> ada isian wajib yang tidak terjawab -> agen berhenti dan menulis log
 * berisi `questions` -> kartu ini muncul -> pengguna menjawab -> rerun -> agen berjalan lagi.
 * Dipanggil oleh:
 *   - src/routes/approvals.tsx : <AgentQuestions approvalId row onRerun /> di dalam kartu persetujuan, hanya
 *     untuk persetujuan yang sudah disetujui, belum kedaluwarsa, dan belum terkirim. `row` berasal dari
 *     emailData.agent[request.id]; `onRerun` adalah handleAgentRerun (menandai status "pending" dan menyalakan
 *     polling supaya status agen diperbarui).
 * Memanggil:
 *   - src/lib/agentApplyStatus.ts       : canShowQuestions (apakah formulir boleh tampil sekarang).
 *   - src/lib/formQuestions.ts          : logika murni (ambil pertanyaan, validasi, ubah jawaban jadi baris DB,
 *                                         penjaga pengulangan, teks pesan).
 *   - src/hooks/useSavedAnswers.ts      : hook yang memuat jawaban tersimpan.
 *   - src/services/formAnswerService.ts : baca/tulis tabel user_form_answers (Supabase) dan rerunApproval, yang
 *                                         memanggil automationApi.rerunApproval -> backend Fastify
 *                                         POST /api/approvals/:id/rerun (backend/services/rerun-guard.ts).
 *
 * ANALOGI LARAVEL
 * Bayangkan satu Blade partial berisi @foreach pertanyaan di dalam <form>, ditambah FormRequest (validateAnswers),
 * ditambah Controller@store yang menjalankan UserFormAnswer::upsert([...]) lalu ApplyJob::dispatch(). Bedanya:
 * di Laravel semuanya jalan di server dan halaman dimuat ulang; di sini semuanya jalan di browser (React) dan
 * layar diperbarui otomatis tanpa reload. Tidak ada Controller khusus untuk menyimpan jawaban: browser menulis
 * langsung ke Supabase, dan keamanannya dijaga RLS (row level security, aturan Postgres yang hanya mengizinkan
 * pengguna membaca/menulis barisnya sendiri; mirip global scope where('user_id', auth()->id()) di Eloquent).
 *
 * KAMUS REACT SINGKAT (dijelaskan sekali di sini, detailnya di tempat pemakaian pertama)
 *   - Komponen   : fungsi yang mengembalikan JSX (HTML di dalam JavaScript). Mirip Blade component.
 *   - Props      : argumen komponen, dilempar oleh induk. Mirip atribut/slot `<x-card :title="$t">` di Blade.
 *   - State      : variabel milik komponen (useState). Kalau berubah, React memanggil fungsi komponen LAGI
 *                  ("render ulang"), membandingkan JSX baru dengan yang lama, lalu hanya mengubah bagian layar
 *                  yang berbeda.
 *   - Hook       : fungsi berawalan `use` (useState, useEffect, ...). Hanya boleh dipanggil di tingkat atas
 *                  komponen, tidak di dalam if/for, dan urutannya harus selalu sama di tiap render.
 *   - null       : komponen yang mengembalikan null tidak menggambar apa pun.
 *
 * DAFTAR ISI
 *   INTRO, EXTENSION_INTRO, SELF_FILL_INTRO, SUBMIT_LABEL, EXTENSION_SUBMIT_LABEL,
 *   EXTENSION_RERUN_FALLBACK_TEXT, SELECT_NO_OPTIONS_HINT : teks layar (konstanta)
 *   INPUT_CLASS                 : kelas Tailwind untuk kolom isian
 *   Props                       : tipe props AgentQuestions
 *   AgentQuestions (default)    : pintu masuk; memutuskan apa yang tampil
 *   SelfFillCard                : kartu tanpa kolom isian (hanya kolom rahasia, berkas, atau yang sudah dijawab)
 *   AnsweredList                : daftar pertanyaan "sudah dijawab tetapi tetap tidak terisi" + tombol Ubah jawaban
 *   SelfFillList                : daftar kolom rahasia ("Isi sendiri di halaman lowongan")
 *   UploadList                  : daftar berkas yang harus diunggah sendiri
 *   StartedNote                 : catatan hijau "Agen berjalan lagi dengan jawabanmu."
 *   QuestionForm                : formulir jawaban + validasi + simpan + minta jalankan ulang
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Tombol "Simpan jawaban dan jalankan agen lagi" itu mengirim lamaran?
 *   J: Tidak. Tombol hanya menyimpan jawaban ke user_form_answers lalu meminta backend mengantre ulang tugas
 *      apply yang sama. Backend (rerun-guard.ts) dan worker memeriksa lagi persetujuannya (harus masih berlaku
 *      dan belum dipakai) sebelum mengirim apa pun. Pengiriman tetap bergantung pada persetujuan pengguna.
 *   T: Kenapa pertanyaan yang jawabannya sudah tersimpan tidak ditanyakan lagi (AnsweredList)?
 *   J: Itu penjaga pengulangan. Bila jawaban sudah tersimpan sebelum percobaan terbaru, tetapi percobaan itu
 *      tetap melaporkan kolomnya belum terisi (mis. ekstensi tidak bisa mengisinya), menjawab lagi hanya
 *      mengulang hasil yang sama. Pengguna diminta mengisi langsung di halaman. Tombol "Ubah jawaban" membuka
 *      kolomnya lagi untuk dikoreksi. Logikanya: answeredButStillAsked dan partitionAnswered (formQuestions.ts).
 *   T: Kenapa kolom kata sandi tidak boleh dijawab di sini?
 *   J: Kolom rahasia (secret_skip) tidak diisi otomatis dan tidak disimpan di Applify; hanya ditampilkan sebagai
 *      "Isi sendiri di halaman lowongan". Di bawah tombol juga ada pengingat "Jangan menulis kata sandi di sini."
 *   T: Apa yang terjadi kalau `key={formKey}` pada QuestionForm dihapus?
 *   J: React tidak lagi membuat ulang QuestionForm saat daftar pertanyaan atau percobaan agen berubah, sehingga
 *      state lama (jawaban yang sedang diketik, pesan galat) bisa terbawa ke percobaan baru. Dengan `key`, nilai
 *      yang berubah membuat React membuang instance lama dan memulai yang baru dengan state bersih.
 */
// ---- IMPOR ----
// react = pustaka UI yang dipakai seluruh frontend. Dari sini kita ambil beberapa hook:
//   - useState : membuat variabel "state"; mengubahnya lewat setter membuat komponen dirender ulang.
//   - useEffect: menjalankan kode SESUDAH komponen tampil, dan menjalankannya lagi bila isi array dependensinya
//                berubah (mirip kode yang menunggu data berubah; fungsi yang di-return dipakai untuk membersihkan).
//   - useRef   : kotak penyimpan nilai yang bertahan antar render, tetapi mengubahnya TIDAK memicu render ulang.
//   - useId    : membuat id unik yang stabil; dipakai untuk menyambungkan label dengan kolom isian.
// `type FormEvent` = tipe TypeScript untuk event submit form. Kata `type` di depan berarti impor ini hanya
// dipakai untuk pengecekan tipe dan dibuang saat dikompilasi.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
// Hook buatan sendiri (bukan bawaan React) yang memuat jawaban tersimpan dari tabel user_form_answers.
// SavedAnswersState = tipe isinya, yaitu { rows: jawaban tersimpan atau null, tableMissing: boolean }.
// Lihat src/hooks/useSavedAnswers.ts.
import { useSavedAnswers, type SavedAnswersState } from "@/hooks/useSavedAnswers";
// lucide-react = pustaka ikon SVG. Setiap ikon adalah komponen React (mis. <HelpCircle className="h-4 w-4" />).
// Loader2 dipakai sebagai ikon berputar saat menyimpan (kelas animate-spin).
import { AlertCircle, CheckCircle2, HelpCircle, Loader2 } from "lucide-react";
// src/lib/agentApplyStatus.ts. canShowQuestions(row) menjawab "apakah formulir pertanyaan boleh tampil
// sekarang?". AgentApplyRow = tipe satu baris status agen untuk satu persetujuan (gabungan baris automation_queue
// dan log percobaan application_logs).
import { canShowQuestions, type AgentApplyRow } from "@/lib/agentApplyStatus";
// src/lib/formQuestions.ts: kumpulan fungsi MURNI (tanpa efek samping, tanpa akses jaringan) dan teks pesan
// tentang pertanyaan agen. Bagian `type PendingQuestion` di akhir adalah tipe objek satu pertanyaan:
// { key, label, kind, options?, required?, context?, reason? }.
import {
  // Konstanta teks/angka (mirip isi file lang/id/*.php atau config/*.php di Laravel):
  //   ANSWERS_TABLE_MISSING_TEXT = pesan bila tabel user_form_answers belum ada (migrasi belum dijalankan)
  //   ANSWER_YES / ANSWER_NO = nilai jawaban "Yes" dan "No" untuk pertanyaan ya/tidak (kind "check")
  //   ANSWER_SAVED_NOT_FILLED_TEXT = keterangan untuk pertanyaan yang sudah dijawab tetapi tetap tidak terisi
  //   EDIT_ANSWER_HINT / EDIT_ANSWER_LABEL = petunjuk dan label tombol "Ubah jawaban"
  //   ERROR_NO_ANSWERS = pesan "Isi minimal satu jawaban dulu."
  //   MAX_ANSWER_LENGTH = batas panjang jawaban (2000 karakter)
  //   RERUN_STARTED_TEXT = isi catatan hijau "Agen berjalan lagi dengan jawabanmu."
  //   SELF_FILL_LABEL = "Isi sendiri di halaman lowongan"
  //   UNLABELED_QUESTION_NOTE = keterangan untuk kolom wajib tanpa label
  ANSWERS_TABLE_MISSING_TEXT,
  ANSWER_NO, // teks pilihan "Tidak" untuk pertanyaan ya atau tidak
  ANSWER_SAVED_NOT_FILLED_TEXT, // keterangan: jawaban sudah tersimpan tetapi belum terisi di formulir
  ANSWER_YES, // teks pilihan "Ya"
  EDIT_ANSWER_HINT, // petunjuk cara mengubah jawaban tersimpan
  EDIT_ANSWER_LABEL, // label tombol ubah jawaban
  ERROR_NO_ANSWERS, // galat bila tidak ada jawaban yang bisa disimpan
  MAX_ANSWER_LENGTH, // batas panjang satu jawaban
  RERUN_STARTED_TEXT, // teks bahwa agen sudah dijalankan lagi
  SELF_FILL_LABEL, // label untuk kolom yang harus diisi pengguna sendiri
  UNLABELED_QUESTION_NOTE, // catatan untuk pertanyaan tanpa label yang jelas
  // Fungsi murni:
  //   answeredButStillAsked  : himpunan kunci pertanyaan yang jawabannya SUDAH tersimpan sebelum percobaan terbaru
  //                            tetapi tetap dilaporkan belum terisi (penjaga pengulangan)
  //   answersToRows          : jawaban di layar -> baris siap disimpan ke user_form_answers
  //   fileUploadInstruction  : kalimat petunjuk untuk berkas yang harus diunggah sendiri
  //   initialAnswers         : nilai awal tiap kolom (kosong, atau jawaban tersimpan yang masih cocok)
  //   isUnlabeledQuestion    : true bila kolom wajib tidak punya label (reason "no_label")
  //   mayRerunWithoutAnswers : true bila SEMUA pertanyaan di formulir adalah kolom tanpa label
  //   partitionAnswered      : membagi pertanyaan menjadi "open" (punya kolom isian) dan "answered" (hanya keterangan)
  //   questionsToAnswer / questionsToSelfFill / questionsToUpload : menyaring pertanyaan menurut jenisnya
  //   validateAnswers        : memeriksa jawaban sebelum disimpan
  answeredButStillAsked,
  answersToRows, // mengubah jawaban pengguna menjadi baris untuk disimpan
  fileUploadInstruction, // kalimat petunjuk unggah berkas
  initialAnswers, // nilai awal isian dari jawaban tersimpan
  isUnlabeledQuestion, // mengenali pertanyaan tanpa label
  mayRerunWithoutAnswers, // apakah agen boleh dijalankan lagi tanpa jawaban baru
  partitionAnswered, // memisahkan pertanyaan yang sudah punya jawaban dari yang masih terbuka
  questionsToAnswer, // pertanyaan yang harus dijawab pengguna
  questionsToSelfFill, // pertanyaan berisi data rahasia yang diisi pengguna sendiri
  questionsToUpload, // pertanyaan unggah berkas
  validateAnswers, // memeriksa semua jawaban sebelum disimpan
  type PendingQuestion, // tipe satu pertanyaan tertunda
// Akhir impor dari "@/lib/formQuestions".
} from "@/lib/formQuestions";
// src/services/formAnswerService.ts = lapisan "Service/Repository" untuk bank jawaban (mirip kelas Service yang
// memanggil Eloquent). Isinya:
//   AnswersTableMissingError : kelas galat khusus; dipakai dengan `instanceof` untuk mengenali tabel yang belum ada
//   answersByKey             : ubah daftar baris jadi kamus { question_key: jawaban }
//   describeAnswerError      : galat penyimpanan -> teks bahasa Indonesia
//   describeRerunError       : galat jalankan ulang -> teks bahasa Indonesia (404, 409, 410, 422, 429 dibedakan)
//   rerunApproval            : POST /api/approvals/:id/rerun ke backend Fastify
//   saveAnswers              : upsert ke tabel user_form_answers lewat Supabase
import {
  AnswersTableMissingError, // galat khusus: tabel jawaban belum ada
  answersByKey, // mengubah daftar jawaban menjadi peta kunci -> jawaban
  describeAnswerError, // galat penyimpanan menjadi pesan Indonesia
  describeRerunError, // galat rerun menjadi pesan Indonesia
  rerunApproval, // POST /api/approvals/:id/rerun: antre ulang agen
  saveAnswers, // menyimpan jawaban ke tabel user_form_answers
// Akhir impor dari "@/services/formAnswerService".
} from "@/services/formAnswerService";

// ---- Teks layar ----
// Disimpan sebagai konstanta di atas komponen supaya kalimatnya mudah dicari dan diubah di satu tempat.
/** Kalimat pembuka kartu untuk kanal worker (agen di server). Dipilih di QuestionForm bila `extension` false. */
const INTRO =
  "Agen berhenti sebelum kirim karena pertanyaan ini tidak bisa dijawab dari profilmu. Jawabanmu disimpan dan dipakai lagi untuk lowongan lain."; // kalimat pengantar saat yang berhenti adalah agen worker
/** Kalimat pembuka kartu bila log berasal dari Ekstensi Browser (row.channel === "extension"). */
const EXTENSION_INTRO =
  "Ekstensi Browser berhenti sebelum kirim karena pertanyaan ini tidak bisa dijawab dari profilmu. Jawabanmu disimpan dan dipakai lagi untuk lowongan lain."; // kalimat pengantar saat yang berhenti adalah ekstensi browser
/** Penjelasan di atas daftar kolom rahasia; dipakai SelfFillList. */
const SELF_FILL_INTRO =
  "Kolom ini berisi data rahasia, jadi tidak diisi otomatis dan tidak disimpan di Applify. Isi sendiri langsung di halaman lowongan."; // kalimat pengantar untuk kolom rahasia
/** Label tombol kirim untuk kanal worker. */
const SUBMIT_LABEL = "Simpan jawaban dan jalankan agen lagi";
/** Label tombol kirim untuk kanal ekstensi. */
const EXTENSION_SUBMIT_LABEL = "Simpan jawaban dan jalankan ekstensi lagi";
/** Ditambahkan ke pesan galat bila jalankan ulang GAGAL pada kanal ekstensi: jawaban sudah tersimpan, pengguna masih bisa mengisi ulang dari panel ekstensi. */
const EXTENSION_RERUN_FALLBACK_TEXT = "Atau kembali ke tab lowongan lalu klik Isi ulang formulir di panel Applify.";
/** Petunjuk di bawah kolom teks untuk pertanyaan jenis select yang daftar pilihannya tidak tercatat di log (q.options kosong). */
const SELECT_NO_OPTIONS_HINT = "Tulis persis seperti pilihan di formulir";

/**
 * Kelas Tailwind untuk kolom isian (input, select, textarea). Tailwind = pustaka CSS "utility class": setiap kelas
 * mewakili satu aturan CSS, ditulis langsung di atribut className (bukan di file .css terpisah).
 *   mt-1 = margin atas kecil; w-full = lebar 100%; rounded-lg = sudut membulat; bg-white = latar putih
 *   border-2 border-black/[10%] = garis tepi 2px hitam dengan opasitas 10% (tanda [ ] = nilai bebas)
 *   px-3 = padding kiri-kanan; text-base md:text-sm = huruf 16px di layar kecil, 14px mulai breakpoint md
 *   focus:... = gaya saat kolom difokus (border biru #0A5BE0 pada 50%, cincin tipis)
 *   aria-[invalid=true]:border-red-400 = border merah bila atribut aria-invalid="true" (kolom bermasalah)
 * Alasan pastinya `text-base` di layar kecil tidak tercatat di kode; kemungkinan agar browser iOS tidak memperbesar
 * halaman saat kolom difokus (iOS memperbesar bila huruf kurang dari 16px). Itu dugaan, bukan fakta dari kode.
 */
const INPUT_CLASS =
  "mt-1 w-full rounded-lg bg-white border-2 border-black/[10%] px-3 text-base md:text-sm focus:border-[#0A5BE0]/50 focus:outline-none focus:ring-2 focus:ring-[#0A5BE0]/10 aria-[invalid=true]:border-red-400"; // kelas Tailwind bersama untuk input dan select

/**
 * Tipe props AgentQuestions. `interface` = kontrak bentuk objek di TypeScript (hanya ada saat kompilasi, tidak ada
 * di JavaScript hasil build). Mirip deklarasi @props([...]) di Blade component, tetapi dengan tipe yang dicek.
 *   - approvalId : id persetujuan (baris approval_requests); dipakai sebagai kunci jawaban persetujuan, untuk
 *                  memuat ulang jawaban tersimpan, dan untuk memanggil POST /api/approvals/:id/rerun.
 *   - row        : status agen untuk persetujuan ini. `AgentApplyRow | null | undefined` = tipe gabungan (union):
 *                  bisa objek, null, atau belum ada sama sekali (data belum terbaca).
 *   - onRerun    : fungsi dari induk (callback). Komponen anak memanggilnya untuk memberi tahu induk; di Laravel
 *                  setara dengan event atau closure yang diteruskan ke komponen.
 */
interface Props {
  approvalId: string; // id persetujuan yang pertanyaannya ditampilkan
  row: AgentApplyRow | null | undefined; // status agen terbaru (log dan antrean), bisa null
  /** Dipanggil sesudah backend menerima tugas ulang, supaya halaman memperbarui status agen dan memulai polling. */
  onRerun: (approvalId: string) => void;
}

/*
 * CATATAN TAMBAHAN untuk AgentQuestions (JSDoc aslinya tetap di bawah, tidak diubah).
 *
 * Tujuan: pintu masuk kartu. Komponen ini TIDAK menggambar formulir sendiri; ia hanya memutuskan apa yang tampil.
 * Parameter (props): approvalId, row, onRerun (lihat interface Props di atas).
 * Nilai kembali: elemen JSX, atau null bila tidak ada yang perlu ditampilkan.
 *
 * Urutan keputusan (dari atas ke bawah; yang pertama cocok menang):
 *   1. Agen sedang bekerja (active)         -> StartedNote bila pengguna baru menekan jalankan ulang, selain itu null.
 *   2. Tidak ada pertanyaan sama sekali      -> null.
 *   3. Hanya kolom rahasia dan/atau berkas  -> SelfFillCard (tanpa formulir).
 *   4. Semua pertanyaan "sudah dijawab"     -> SelfFillCard yang memuat AnsweredList.
 *   5. Selain itu                             -> QuestionForm (formulir isian).
 *
 * Efek samping: useSavedAnswers memanggil Supabase (select dari user_form_answers). Tombol di QuestionForm menulis
 * user_form_answers dan memanggil POST /api/approvals/:id/rerun. Komponen ini sendiri hanya mengubah state lokal.
 *
 * Catatan kejujuran: paragraf "Log Ekstensi Browser" pada JSDoc di bawah ditulis lebih awal. Kode sekarang memanggil
 * rerunApproval JUGA untuk kanal ekstensi (lihat QuestionForm.submit), dan backend (rerun-guard.ts) lalu mengantre
 * tugas extension_apply. Teks tombol ekstensi pun "Simpan jawaban dan jalankan ekstensi lagi". Jalur manual
 * "kembali ke tab lowongan dan isi ulang dari panel ekstensi" hanya muncul sebagai cadangan bila rerun gagal.
 *
 * Kalau diubah:
 *   - Menghapus `if (active) return ...`: formulir pertanyaan lama tetap terlihat saat agen sudah bekerja lagi.
 *   - Mengganti questionsToAnswer(row) dengan row.questions mentah: kolom rahasia dan berkas ikut diberi kolom
 *     isian, dan percobaan yang sudah terkirim tetap menanyakan pertanyaan.
 *   - Menghapus answeredButStillAsked/partitionAnswered: kembali ke siklus "jawab, jalankan ulang, tanya lagi"
 *     tanpa akhir untuk kolom yang memang tidak bisa diisi ekstensi.
 */
/**
 * "Agen butuh jawabanmu": pertanyaan yang tidak bisa dijawab agen dari profil (log percobaan terbaru,
 * details.questions). Muncul hanya bila percobaan terbaru belum terkirim dan tidak ada tugas agen yang sedang
 * berjalan. Jawaban disimpan ke bank jawaban (user_form_answers).
 *
 * Log worker: lalu tugas apply yang sama diantrekan ulang (POST /api/approvals/:id/rerun).
 * Log Ekstensi Browser (`row.channel === "extension"`): tidak ada tugas worker yang dijalankan ulang. Pengguna
 * kembali ke tab lowongan dan mengisi ulang dari panel ekstensi.
 * Penjaga pengulangan: pertanyaan yang jawabannya sudah tersimpan sebelum percobaan terbaru tetapi tetap dilaporkan belum
 * terjawab (ekstensi tidak bisa mengisinya) tidak ditanyakan lagi. Kartu menjelaskan "Jawabanmu sudah tersimpan, tetapi
 * kolom ini belum bisa diisi otomatis. Isi langsung di halaman lalu kirim.", tanpa isian dan tanpa tombol jalankan ulang.
 * Jawaban persetujuan ditulis dengan kunci terikat persetujuan ini (sama dengan panel ekstensi), supaya perencana menemukannya.
 * Kolom rahasia (`kind: "secret_skip"`) tidak punya isian: hanya ditampilkan sebagai "Isi sendiri di halaman lowongan".
 * Berkas yang tidak terpasang (`kind: "file"`, mis. "Unggah CV secara manual") juga tanpa isian: ditampilkan sebagai
 * petunjuk untuk mengunggahnya sendiri di tab lowongan.
 */
// KONSEP: saat agen (worker atau ekstensi) berhenti karena sebuah pertanyaan formulir tidak bisa dijawab dari profil, komponen ini menampilkan pertanyaan itu. Pengguna mengisi jawaban, jawaban disimpan ke tabel user_form_answers (dipakai lagi untuk lowongan lain), lalu agen dijalankan lagi (POST /api/approvals/:id/rerun). Kolom berisi data rahasia tidak diisi agen dan tidak disimpan; pengguna mengisinya sendiri di halaman lowongan.
// Contoh: agen berhenti karena pertanyaan "Berapa gaji yang Anda harapkan?"; pengguna mengisi "Rp 8.000.000" lalu menekan tombol simpan. Hasil: satu baris user_form_answers (question_key, answer) tersimpan, agen diantre ulang, kartu menampilkan catatan "agen dijalankan lagi".
// Bila gagal: validasi gagal (ada jawaban kosong) = form menandai kolom dan tidak memanggil server; penyimpanan gagal = jawaban tidak tersimpan dan agen tidak dijalankan; rerun gagal = jawaban tetap tersimpan dan pengguna diberi tahu cara menjalankan ulang.
// Kalau diubah: bila pengecekan active dihapus, form tampil saat agen masih bekerja dan pengguna bisa menjalankan agen dua kali.
export default function AgentQuestions({ approvalId, row, onRerun }: Props) {
  // Tiga daftar pertanyaan dihitung ulang di setiap render dari `row` (murah: hanya menyaring array).
  //   questions = pertanyaan yang punya kolom isian (bukan secret_skip dan bukan file). Daftarnya KOSONG bila
  //               percobaan terbaru sudah success atau submit_unverified, supaya tidak menanyakan hal yang sudah selesai.
  //   selfFill  = kolom rahasia; uploads = berkas yang harus diunggah sendiri.
  const questions = questionsToAnswer(row);
  const selfFill = questionsToSelfFill(row); // pertanyaan yang diisi pengguna sendiri (data rahasia)
  const uploads = questionsToUpload(row); // pertanyaan unggah berkas
  // `row?.channel` = optional chaining: bila `row` null/undefined hasilnya undefined (tanpa galat), bukan melempar
  // "cannot read property of undefined". Nilainya "extension" bila log berasal dari Ekstensi Browser.
  const extension = row?.channel === "extension";
  // Awas nama: `active` = true berarti "agen sedang bekerja, jadi formulir DISEMBUNYIKAN". Ini kebalikan dari
  // canShowQuestions (yang menjawab "boleh tampil?"), makanya ada tanda `!`.
  // Tugas yang sedang bekerja menyembunyikan pertanyaan lama, kecuali tugasnya basi (ekstensi tidak merespons) atau log
  // pertanyaannya lebih baru daripada awal tugas itu (canShowQuestions).
  const active = !canShowQuestions(row);
  // useState: `const [nilai, setNilai] = useState(awal)` (destructuring array: dua elemen dari hasil useState diberi
  // nama). `started` = true sesudah pengguna menekan jalankan ulang dan backend menerima tugasnya; dipakai agar
  // catatan hijau StartedNote tampil selama agen bekerja. Memanggil setStarted(...) membuat komponen dirender ulang.
  const [started, setStarted] = useState(false);
  // `editing` = himpunan kunci pertanyaan yang dibuka lagi pengguna lewat tombol "Ubah jawaban".
  // `ReadonlySet<string>` = tipe generik: Set berisi string yang tidak boleh diubah lewat tipe. `() => new Set()` adalah
  // "lazy initializer": fungsi itu hanya dijalankan pada render pertama, bukan di setiap render.
  // STATUS UAT-055: DIPERBAIKI 2026-12-04 | unit+integrasi LOLOS (tests/uat055ElevenLabsCard.test.ts) | E2E BELUM
  // Pertanyaan "sudah dijawab tetapi tidak terisi" yang dibuka lagi pengguna lewat Ubah jawaban. Kosong lagi tiap percobaan baru.
  const [editing, setEditing] = useState<ReadonlySet<string>>(() => new Set());
  // Setter bentuk fungsi `setEditing((prev) => ...)`: React memberi nilai terbaru sebagai `prev`. Kita membuat Set BARU
  // (`new Set(prev).add(key)`; add mengembalikan Set-nya) karena React hanya melihat perubahan bila referensi objeknya
  // berbeda; mengubah Set lama di tempat tidak akan memicu render ulang.
  const startEditing = (key: string) => setEditing((prev) => new Set(prev).add(key));
  // useEffect dengan array dependensi `[row?.logged_at]`: kode di dalam jalan sesudah render pertama dan setiap kali
  // `logged_at` (waktu log percobaan terbaru) berubah. Artinya: tiap ada percobaan agen baru, daftar "Ubah jawaban"
  // dikosongkan lagi.
  useEffect(() => {
    setEditing(new Set()); // kosongkan penanda sunting saat ada percobaan agen baru (logged_at berubah)
  // Dependensi efek [row?.logged_at]: efek dijalankan ulang bila nilainya berubah.
  }, [row?.logged_at]);
  // Memuat jawaban tersimpan dari user_form_answers (padanan SQL: SELECT ... FROM user_form_answers).
  // Argumen 1 `enabled`: hanya memuat bila formulir mungkin tampil (!active) dan ada pertanyaan berkolom isian.
  // Argumen 2 `reloadKey`: berubah tiap percobaan baru supaya jawaban dimuat ulang. `??` = "bila kiri null/undefined,
  // pakai kanan" (di sini string kosong). Selama belum termuat, `saved.rows` bernilai null.
  const saved = useSavedAnswers(!active && questions.length > 0, `${approvalId}|${row?.logged_at ?? ""}`);

  // useRef: `wasActive.current` menyimpan "tadi agen sedang bekerja?" dan bertahan antar render. Dipilih useRef (bukan
  // useState) karena nilainya tidak perlu menggambar ulang layar.
  // Catatan "Agen berjalan lagi" hanya selama tugas ulang itu berjalan; sesudah selesai, formulir (bila masih
  // ada pertanyaan) atau tidak ada apa-apa yang tampil.
  const wasActive = useRef(false);
  // Efek ini mendeteksi peralihan active: true -> false (tugas ulang selesai). Saat itu `started` dikembalikan ke
  // false supaya catatan hijau hilang dan formulir (bila masih ada pertanyaan) tampil lagi. Jalan tiap `active` berubah.
  useEffect(() => {
    if (active) wasActive.current = true; // catat bahwa agen sempat aktif
    else if (wasActive.current) { // agen baru selesai (dari aktif ke tidak aktif)
      wasActive.current = false; // reset penanda
      setStarted(false); // sembunyikan catatan "sudah dijalankan" agar kartu bisa menampilkan pertanyaan baru
    }
  }, [active]); // dependency: jalankan ulang bila active berubah

  // Return dini (early return) ditaruh SETELAH semua hook di atas. Aturan hook: urutan pemanggilannya harus sama di tiap
  // render, jadi tidak boleh ada `return` di antara pemanggilan hook. `started ? <StartedNote /> : null` = ternary:
  // bila started tampilkan catatan, kalau tidak tampilkan apa-apa.
  if (active) return started ? <StartedNote /> : null;
  // Tidak ada pertanyaan jenis apa pun (jawab, rahasia, berkas): kartu tidak perlu muncul sama sekali.
  if (questions.length === 0 && selfFill.length === 0 && uploads.length === 0) return null;
  // `questions.length === 0` di sini berarti yang tersisa hanya selfFill dan/atau uploads. `answered={[]}` = tidak
  // ada pertanyaan "sudah dijawab" untuk ditampilkan. `onEdit={startEditing}` meneruskan fungsi ke anak (props).
  // Hanya kolom rahasia dan berkas: tidak ada yang bisa dijawab di sini, jadi tidak ada formulir dan tombol simpan.
  if (questions.length === 0) return <SelfFillCard questions={selfFill} uploads={uploads} answered={[]} onEdit={startEditing} />;
  // answeredButStillAsked(daftar pertanyaan, jawaban tersimpan, { approvalId, ranAt }) -> Set kunci pertanyaan.
  // Selama `saved.rows` masih null (belum termuat) hasilnya Set kosong, jadi untuk sesaat semua pertanyaan tampak
  // "belum dijawab"; sesudah jawaban termuat komponen dirender ulang dan sebagian bisa pindah ke daftar "answered".
  // `ranAt` = waktu log percobaan terbaru: hanya jawaban yang ditulis SEBELUM waktu itu yang dihitung.
  // Sudah dijawab sebelum percobaan ini, tetapi tetap belum terisi: tidak ditanyakan lagi (penjaga pengulangan).
  const answeredKeys = answeredButStillAsked(questions, saved.rows, { approvalId, ranAt: row?.logged_at });
  // Destructuring objek: mengambil properti `open` dan `answered` dari objek hasil partitionAnswered.
  // open = pertanyaan yang diberi kolom isian; answered = pertanyaan yang hanya diberi keterangan (kecuali pengguna
  // memilih Ubah jawaban, lihat `editing`).
  const { open, answered } = partitionAnswered(questions, answeredKeys, editing);
  // Semua pertanyaan sudah dijawab dan tak bisa diisi otomatis: tampilkan kartu keterangan saja, tanpa formulir.
  if (open.length === 0) return <SelfFillCard questions={selfFill} uploads={uploads} answered={answered} onEdit={startEditing} />;
  // formKey = sidik jari dari daftar pertanyaan + waktu percobaan. `[...questions, ...selfFill, ...uploads]` = spread:
  // menggabungkan tiga array jadi satu. Kunci-kunci disambung dengan karakter pemisah \u0001 (karakter kontrol yang
  // tidak mungkin ada di kunci pertanyaan karena kunci hanya berisi a-z, 0-9, dan spasi), lalu ditambah logged_at.
  // Dipakai sebagai atribut `key` pada QuestionForm di bawah.
  const formKey = `${[...questions, ...selfFill, ...uploads].map((q) => q.key).join("\u0001")}|${row?.logged_at ?? ""}`;
  // JSX = sintaks mirip HTML di dalam JavaScript; huruf kapital di awal tag (<QuestionForm>) berarti komponen buatan
  // sendiri, huruf kecil (<section>) berarti elemen HTML biasa. Atribut berbentuk `nama={ekspresi}` meneruskan nilai
  // JavaScript sebagai props.
  // `key={formKey}`: atribut khusus React untuk mengenali "identitas" elemen. Bila nilainya berubah, React membuang
  // QuestionForm lama beserta state-nya dan membuat yang baru. Itulah cara formulir dikosongkan saat daftar
  // pertanyaan atau percobaan agen berganti.
  // `onStarted`: dipanggil QuestionForm sesudah jawaban tersimpan DAN backend menerima tugas ulang: tandai
  // `started` (agar StartedNote tampil), lalu beri tahu induk (onRerun) supaya status agen diperbarui dan polling jalan.
  return (
    // Komponen QuestionForm.
    <QuestionForm
      // key unik penanda elemen daftar untuk React.
      key={formKey}
      // ID persetujuan.
      approvalId={approvalId}
      // Pertanyaan yang masih terbuka.
      questions={open}
      // Pertanyaan yang sudah dijawab.
      answered={answered}
      // Jawaban tersimpan.
      saved={saved}
      // Pertanyaan yang diisi sendiri oleh pengguna.
      selfFill={selfFill}
      // Status unggah berkas.
      uploads={uploads}
      // Info ekstensi.
      extension={extension}
      // Saat tombol edit diklik: mulai menyunting.
      onEdit={startEditing}
      // Saat agen dimulai ulang:
      onStarted={() => {
        // Tandai sudah dimulai.
        setStarted(true);
        // Beri tahu induk agar menjalankan ulang agen.
        onRerun(approvalId);
      }}
    />
  );
}

/**
 * Kartu tanpa formulir: tempat menampilkan keterangan saja. Dipakai AgentQuestions bila (a) hanya ada kolom rahasia
 * dan/atau berkas, atau (b) semua pertanyaan sudah dijawab tetapi tetap tidak terisi.
 * Parameter: questions = kolom rahasia (selfFill); uploads = berkas; answered = pertanyaan sudah dijawab;
 * onEdit = fungsi opsional (tanda `?`) untuk membuka kolom jawab lagi.
 * Nilai kembali: elemen <section>. Efek samping: tidak ada (hanya menampilkan).
 * Sintaks: parameternya satu objek yang di-destructure `({ a, b })` dengan tipe ditulis inline `: { a: Tipe; ... }`.
 * Kalau diubah: menghapus <AnsweredList> membuat pertanyaan "sudah dijawab" hilang tanpa penjelasan dan tanpa tombol
 * Ubah jawaban.
 */
function SelfFillCard({
  questions, // pertanyaan yang diisi pengguna sendiri
  uploads, // pertanyaan unggah berkas
  answered, // pertanyaan yang sudah punya jawaban tetapi belum terisi
  onEdit, // callback membuka sunting jawaban
// Penutup destruktur parameter; lanjut ke tipe props.
}: {
  questions: PendingQuestion[]; // tipe daftar pertanyaan sendiri
  uploads: PendingQuestion[]; // tipe daftar pertanyaan unggah
  answered: PendingQuestion[]; // tipe daftar pertanyaan sudah terjawab
  onEdit?: (key: string) => void; // tipe callback sunting
// Penutup tipe props dan awal isi fungsi.
}) {
  // useId() membuat id unik per instance komponen (mis. ":r3:"). Halaman /approvals menampilkan banyak kartu sekaligus,
  // jadi id yang ditulis tetap akan kembar. Id ini dipakai di aria-labelledby supaya pembaca layar tahu judul kartunya.
  const headingId = `${useId()}-heading`;
  // Struktur JSX: <section> pembungkus (aria-labelledby menunjuk judul) berisi <h4> judul beserta ikon HelpCircle dan
  // teks SELF_FILL_LABEL, lalu tiga komponen daftar: AnsweredList, SelfFillList, UploadList. Masing-masing
  // mengembalikan null bila daftarnya kosong, jadi hanya bagian yang relevan yang tampil.
  // `aria-hidden="true"` pada ikon = disembunyikan dari pembaca layar karena sifatnya dekoratif.
  return (
    // Bagian halaman (kelas Tailwind).
    <section aria-labelledby={headingId} className="mt-3 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5">
      {/* Judul kartu dengan ikon bantuan. */}
      <h4 id={headingId} className="inline-flex items-center gap-2 text-xs font-semibold">
        {/* Ikon bantuan dan label kolom isi sendiri. */}
        <HelpCircle className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> {SELF_FILL_LABEL}
      </h4>
      {/* Daftar pertanyaan yang jawabannya sudah tersimpan tetapi belum terisi. */}
      <AnsweredList questions={answered} onEdit={onEdit} />
      {/* Daftar kolom rahasia yang diisi pengguna sendiri. */}
      <SelfFillList questions={questions} />
      {/* Daftar pertanyaan unggah berkas. */}
      <UploadList questions={uploads} />
    </section>
  );
}

/*
 * CATATAN TAMBAHAN untuk AnsweredList (JSDoc aslinya di bawah).
 * Parameter: questions = pertanyaan yang sudah dijawab tetapi tetap tidak terisi; onEdit = fungsi opsional.
 * Nilai kembali: null bila daftar kosong, selain itu <div> berisi <ul>.
 * Tombol "Ubah jawaban" hanya digambar bila `onEdit` dikirim; menekannya memanggil onEdit(q.key), yaitu startEditing
 * di AgentQuestions, sehingga pertanyaan itu pindah ke formulir (lewat partitionAnswered) dan jawaban lamanya jadi
 * isian awal.
 * Kalau diubah: bila tombol Ubah jawaban dihapus, jawaban tersimpan yang keliru (mis. kota padahal kolom meminta negara)
 * tidak punya jalan untuk dikoreksi dari kartu.
 */
/**
 * Pertanyaan yang jawabannya sudah tersimpan tetapi tetap tidak terisi otomatis: hanya label dan penjelasan, tanpa
 * kolom isian, supaya pengguna tidak menjawab dan menjalankan ulang tanpa akhir.
 */
function AnsweredList({ questions, onEdit }: { questions: PendingQuestion[]; onEdit?: (key: string) => void }) {
  // Komponen yang mengembalikan null = tidak menggambar apa pun (padanan @if yang membuat partial kosong).
  if (questions.length === 0) return null;
  // Struktur JSX: <div data-testid=...> > <ul> > satu <li> per pertanyaan. `data-testid` adalah penanda untuk tes
  // otomatis (tidak tampil di layar).
  //   - `questions.map((q) => <li key={q.key}>...)` = perulangan (padanan @foreach). `key` wajib unik dan stabil supaya
  //     React bisa melacak item mana yang berubah.
  //   - `kondisi && <elemen/>` = bila kondisi true elemen digambar, bila false tidak ada apa-apa (padanan @if).
  //     Dipakai untuk penanda "(wajib)" dan untuk blok tombol Ubah jawaban.
  //   - `<>...</>` = Fragment: pembungkus tanpa elemen HTML tambahan, supaya dua anak bisa dikembalikan bersama.
  //   - `type="button"` pada <button> mencegah tombol ini ikut mengirim form di sekitarnya.
  return (
    // Wadah (penanda tes agent-answered-not-filled; kelas Tailwind).
    <div data-testid="agent-answered-not-filled" className="mt-3">
      {/* Daftar pertanyaan. */}
      <ul className="space-y-2">
        {/* Satu butir per pertanyaan yang sudah terjawab. */}
        {questions.map((q) => (
          // Butir daftar (key unik untuk React; kelas Tailwind).
          <li key={q.key} className="rounded-lg border-2 border-black/[8%] px-3 py-2">
            {/* Teks pertanyaan. */}
            <span className="block text-xs font-semibold leading-snug break-words">
              {/* Label pertanyaan. */}
              {q.label}
              {/* Penanda "(wajib)" bila pertanyaan wajib. */}
              {q.required === true && <span className="ml-1 font-normal text-muted-foreground">(wajib)</span>}
            </span>
            {/* Keterangan jawaban sudah tersimpan tetapi belum terisi. */}
            <span className="mt-1 block text-xs text-muted-foreground leading-relaxed">{ANSWER_SAVED_NOT_FILLED_TEXT}</span>
            {/* Tombol ubah hanya bila induk memberi callback onEdit. */}
            {onEdit && (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Petunjuk cara mengubah jawaban. */}
                <span className="mt-1 block text-xs text-muted-foreground leading-relaxed">{EDIT_ANSWER_HINT}</span>
                {/* Tombol ubah jawaban; onClick membuka sunting untuk kunci pertanyaan ini. */}
                <button
                  // Jenis button (bukan submit form).
                  type="button"
                  // Penanda untuk tes otomatis.
                  data-testid="agent-answer-edit"
                  // Saat diklik: () => onEdit(q.key).
                  onClick={() => onEdit(q.key)}
                  // Kelas tampilan (Tailwind CSS).
                  className="mt-1.5 inline-flex min-h-11 items-center rounded-lg border-2 border-[#999999] bg-white px-4 text-sm font-semibold transition hover:bg-black/[4%]"
                >
                  {/* Teks tombol. */}
                  {EDIT_ANSWER_LABEL}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/*
 * CATATAN TAMBAHAN untuk SelfFillList.
 * Parameter: questions = pertanyaan jenis secret_skip. Nilai kembali: null bila kosong, selain itu <div> berisi
 * SELF_FILL_INTRO dan daftar label, tiap label diberi lencana kuning "Isi sendiri di halaman lowongan".
 * Mengapa tanpa kolom isian: kolom rahasia (kata sandi, PIN, kode, nomor kartu) tidak diisi otomatis, tidak dikirim
 * ke AI, dan tidak disimpan di Applify; pengguna mengisinya sendiri di halaman lowongan.
 */
/** Kolom rahasia (`secret_skip`): hanya label dan keterangan, tanpa kolom isian. */
function SelfFillList({ questions }: { questions: PendingQuestion[] }) {
  if (questions.length === 0) return null; // tidak ada pertanyaan: tidak menggambar apa pun
  return ( // kembalikan daftar
    // Wadah (penanda tes agent-self-fill; kelas Tailwind).
    <div data-testid="agent-self-fill" className="mt-3">
      {/* Penjelasan: kolom rahasia diisi sendiri di halaman lowongan. */}
      <p className="text-xs text-muted-foreground leading-relaxed">{SELF_FILL_INTRO}</p>
      {/* Daftar kolom. */}
      <ul className="mt-2 space-y-2">
        {/* Satu butir per kolom. */}
        {questions.map((q) => (
          // Butir daftar (key unik untuk React; kelas Tailwind).
          <li key={q.key} className="rounded-lg border-2 border-black/[8%] px-3 py-2">
            {/* Teks pertanyaan. */}
            <span className="block text-xs font-semibold leading-snug break-words">
              {/* Label pertanyaan. */}
              {q.label}
              {/* Penanda "(wajib)" bila wajib. */}
              {q.required === true && <span className="ml-1 font-normal text-muted-foreground">(wajib)</span>}
            </span>
            {/* Lencana "isi sendiri". */}
            <span className="mt-1 inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
              {/* Teks lencana. */}
              {SELF_FILL_LABEL}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/*
 * CATATAN TAMBAHAN untuk UploadList.
 * Parameter: questions = pertanyaan jenis file (mis. label "Unggah CV secara manual"). Nilai kembali: null bila kosong.
 * fileUploadInstruction(q.label) menyusun kalimat petunjuk ("Unggah CV sendiri di tab lowongan yang dibuka ekstensi,
 * lalu tekan Kirim di sana."). Tidak ada kolom isian dan tidak ada jawaban yang disimpan.
 */
/** Berkas yang harus diunggah sendiri (`file`): hanya petunjuk, tanpa kolom isian. */
function UploadList({ questions }: { questions: PendingQuestion[] }) {
  if (questions.length === 0) return null; // tidak ada pertanyaan: tidak menggambar apa pun
  return ( // kembalikan daftar
    // Wadah (penanda tes agent-file-upload; kelas Tailwind).
    <div data-testid="agent-file-upload" className="mt-3">
      {/* Daftar pertanyaan unggah. */}
      <ul className="space-y-2">
        {/* Satu butir per pertanyaan unggah. */}
        {questions.map((q) => (
          // Butir daftar (key unik untuk React; kelas Tailwind).
          <li key={q.key} className="rounded-lg border-2 border-black/[8%] px-3 py-2 text-xs font-semibold leading-snug break-words">
            {/* Instruksi unggah berkas untuk pertanyaan ini. */}
            {fileUploadInstruction(q.label)}
            {/* Penanda "(wajib)" bila wajib. */}
            {q.required === true && <span className="ml-1 font-normal text-muted-foreground">(wajib)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Catatan hijau "Agen berjalan lagi dengan jawabanmu." Tampil selama tugas ulang aktif sesudah pengguna menekan
 * tombol jalankan ulang (lihat `if (active) return started ? <StartedNote /> : null` di AgentQuestions).
 * Tanpa props. `role="status"` = atribut aksesibilitas: pembaca layar mengumumkan teks ini saat muncul tanpa
 * memindahkan fokus. Ikon CheckCircle2 dekoratif (aria-hidden), `shrink-0` mencegah ikon mengecil di ruang sempit.
 */
function StartedNote() {
  return ( // kembalikan kotak status
    // Wadah (pesan status (role status); kelas Tailwind).
    <div role="status" className="mt-3 flex items-center gap-1.5 rounded-xl border-2 border-green-300 bg-green-50 px-3 py-2.5 text-xs font-semibold text-green-900">
      {/* Ikon centang dan teks bahwa agen dijalankan lagi. */}
      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> {RERUN_STARTED_TEXT}
    </div>
  );
}

/**
 * Formulir jawaban sungguhan. Menampilkan satu kolom per pertanyaan, memvalidasi, menyimpan jawaban, lalu meminta
 * agen berjalan lagi.
 * Props:
 *   approvalId - id persetujuan; kunci jawaban persetujuan dan target POST /api/approvals/:id/rerun
 *   questions  - pertanyaan yang diberi kolom isian ("open" dari partitionAnswered)
 *   answered   - pertanyaan sudah dijawab (hanya keterangan, di bawah formulir)
 *   saved      - hasil useSavedAnswers: { rows, tableMissing }
 *   selfFill / uploads - kolom rahasia dan berkas (hanya keterangan)
 *   extension  - true bila log berasal dari Ekstensi Browser (mengganti teks, bukan alur)
 *   onEdit     - dibuka lagi lewat Ubah jawaban; onStarted - dipanggil sesudah simpan + jalankan ulang berhasil
 * Nilai kembali: <section> berisi <form> dan tiga daftar keterangan.
 * Efek samping: menulis user_form_answers (saveAnswers) dan memanggil POST /api/approvals/:id/rerun (rerunApproval).
 * Kalau diubah:
 *   - Menghapus validateAnswers: jawaban kosong atau tak cocok dengan pilihan ikut tersimpan, dan agen ditanya ulang.
 *   - Menukar urutan saveAnswers dan rerunApproval: agen bisa berjalan sebelum jawaban tersimpan dan menanyakan hal sama.
 */
function QuestionForm({
  approvalId, // id persetujuan
  questions, // pertanyaan yang masih terbuka
  answered, // pertanyaan yang sudah punya jawaban tersimpan
  saved, // status pemuatan jawaban tersimpan
  selfFill, // kolom rahasia
  uploads, // pertanyaan unggah
  extension, // true bila yang berhenti adalah ekstensi browser
  onEdit, // callback membuka sunting jawaban
  onStarted, // callback sesudah agen dijalankan lagi
// Penutup destruktur parameter; lanjut ke tipe props.
}: {
  approvalId: string; // tipe id persetujuan
  questions: PendingQuestion[]; // tipe pertanyaan terbuka
  answered: PendingQuestion[]; // tipe pertanyaan terjawab
  saved: SavedAnswersState; // tipe jawaban tersimpan
  selfFill: PendingQuestion[]; // tipe kolom rahasia
  uploads: PendingQuestion[]; // tipe pertanyaan unggah
  extension: boolean; // tipe saluran
  onEdit: (key: string) => void; // tipe callback sunting
  onStarted: () => void; // tipe callback mulai
// Penutup tipe props dan awal isi fungsi.
}) {
  // Awalan id unik untuk semua kolom di formulir ini (lihat catatan useId di SelfFillCard).
  const uid = useId();
  // State formulir (semuanya useState; setiap setter memicu render ulang):
  //   answers = kamus { kunciPertanyaan: teksJawaban }. `Record<string, string>` = tipe objek dengan kunci string dan
  //             nilai string. initialAnswers(questions, null) dipanggil sekali (lazy initializer `() => ...`) dan
  //             membuat semua kolom kosong; jawaban tersimpan diisi belakangan oleh efek di bawah.
  const [answers, setAnswers] = useState<Record<string, string>>(() => initialAnswers(questions, null));
  // errors = pesan galat per kolom ({ kunciPertanyaan: pesan }), diisi validateAnswers.
  const [errors, setErrors] = useState<Record<string, string>>({});
  // formError = pesan galat tingkat formulir (mis. gagal menyimpan, gagal menjalankan ulang).
  const [formError, setFormError] = useState("");
  // busy = true selama simpan + jalankan ulang berlangsung; mematikan kolom dan tombol serta mencegah klik ganda.
  const [busy, setBusy] = useState(false);
  // tableMissingOnSave = true bila PENYIMPANAN gagal karena tabel user_form_answers belum ada (baris berikutnya
  // menggabungkannya dengan temuan saat memuat).
  const [tableMissingOnSave, setTableMissingOnSave] = useState(false);
  // Bukan state, hanya nilai turunan yang dihitung ulang di setiap render dari dua sumber di atas.
  const tableMissing = saved.tableMissing || tableMissingOnSave;

  // Efek pengisi awal. Langkah: (1) tunggu `saved.rows` termuat; (2) hitung `prefill` = jawaban tersimpan yang masih
  // cocok dengan pertanyaannya (initialAnswers memeriksa pilihan select dan Yes/No); (3) salin ke state HANYA untuk
  // kolom yang masih kosong. Jadi jawaban yang sudah diketik pengguna tidak tertimpa.
  // Isi lebih dulu dari jawaban tersimpan (kunci pertanyaan sama), tanpa menimpa yang sudah diketik pengguna.
  useEffect(() => {
    if (!saved.rows) return; // tanpa data jawaban tersimpan belum ada yang bisa diisikan
    // Nilai awal isian dari jawaban tersimpan.
    const prefill = initialAnswers(questions, answersByKey(saved.rows));
    // Bentuk fungsi pada setter: `prev` = isi `answers` terbaru. `{ ...prev }` = spread, menyalin objek ke objek baru
    // (React butuh objek baru agar perubahan terdeteksi).
    setAnswers((prev) => {
      const next = { ...prev }; // salin jawaban sekarang
      // Isi hanya bila kolom kosong (`!prev[q.key]`) DAN ada jawaban tersimpan yang sah (`prefill[q.key]`).
      for (const q of questions) if (!prev[q.key] && prefill[q.key]) next[q.key] = prefill[q.key];
      return next; // kembalikan jawaban yang sudah diisi awal
    });
    // Array dependensi di bawah berisi dua hal: `saved.rows` dan string hasil `questions.map((q) => q.key).join(...)`.
    // Daftar kunci diubah menjadi SATU string karena array `questions` dibuat baru di setiap render (React menganggapnya
    // berbeda terus dan efek akan jalan tanpa henti), sedangkan string dibandingkan menurut isinya.
    // Pertanyaan bisa bertambah (Ubah jawaban membuka lagi pertanyaan yang sudah dijawab): jawaban tersimpannya jadi isian awal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.rows, questions.map((q) => q.key).join("\u0001")]);

  // Mengubah jawaban satu pertanyaan. Dipanggil oleh onChange tiap kolom. Langkah: (1) simpan nilai baru di `answers`
  // (`[key]: value` = nama properti dihitung dari variabel); (2) hapus galat kolom itu bila ada (menyalin objek lalu
  // `delete next[key]`); (3) hapus galat formulir. Efeknya: pesan merah hilang begitu pengguna mulai memperbaiki.
  const setAnswer = (key: string, value: string) => {
    setAnswers((a) => ({ ...a, [key]: value })); // simpan ketikan; spread menyalin jawaban lain
    if (errors[key]) setErrors((e) => { // hapus galat kolom ini saat pengguna mulai mengetik
      const next = { ...e }; // salin peta galat
      delete next[key]; // buang galat kolom ini
      return next; // kembalikan peta baru
    });
    if (formError) setFormError(""); // hapus galat umum form
  };

  // Id kolom ke-i: `${uid}-q${i}` (template string). Dipakai untuk htmlFor pada label dan untuk memindahkan fokus ke
  // kolom pertama yang salah saat validasi gagal.
  const fieldId = (i: number) => `${uid}-q${i}`;

  /**
   * Penanganan kirim formulir: validasi -> simpan jawaban -> minta agen jalan lagi -> beri tahu induk.
   * Parameter: e = event submit dari <form> (tipe FormEvent). Nilai kembali: Promise<void> (fungsi async; `await`
   * menunggu hasil permintaan jaringan tanpa memblokir layar).
   * Langkah:
   *   1. e.preventDefault(): mencegah browser mengirim form secara bawaan (yang memuat ulang halaman).
   *   2. Keluar bila busy (klik ganda) atau tabel jawaban tidak ada.
   *   3. validateAnswers; bila gagal tampilkan galat per kolom dan pindahkan fokus ke kolom pertama yang salah.
   *   4. answersToRows: ubah jawaban menjadi baris user_form_answers (jawaban persetujuan diberi kunci terikat).
   *   5. Bila tidak ada baris dan bukan kartu yang semuanya kolom tanpa label: tolak dengan ERROR_NO_ANSWERS.
   *   6. setBusy(true), lalu saveAnswers(rows) bila ada baris (INSERT ... ON CONFLICT (user_id, question_key) DO UPDATE).
   *   7. rerunApproval(approvalId): minta backend mengantre ulang tugas apply (atau extension_apply untuk ekstensi).
   *   8. onStarted(): induk menandai agen berjalan.
   * Kasus tepi/galat: bila simpan gagal, kartu menampilkan pesan dan berhenti (agen TIDAK dijalankan). Bila simpan
   * berhasil tetapi jalankan ulang gagal, pesannya diawali "Jawabanmu sudah tersimpan." dan pengguna boleh mencoba lagi.
   * Jalur sukses tidak memanggil setBusy(false): formulir diharapkan hilang karena induk sesudah onStarted merender
   * StartedNote.
   * Kalau diubah:
   *   - Menghapus `if (busy || tableMissing) return`: klik ganda mengantre dua tugas (backend menolak bila tugas masih aktif
   *     dan membatasi jumlah jalan per persetujuan).
   *   - Menghapus try/catch rerun: galat jaringan tidak ditangkap dan tombol tetap busy.
   */
  // Alur kirim: (1) validasi lokal; (2) simpan jawaban ke user_form_answers lewat saveAnswers (UPSERT per user_id dan question_key); (3) antre ulang agen lewat rerunApproval; (4) onStarted memberi tahu induk agar kartu menampilkan "agen dijalankan lagi". Dua try terpisah supaya galat penyimpanan dan galat rerun mendapat pesan berbeda.
  // Cara lain yang hasilnya sama: satu try/catch besar (pesan galat tidak bisa dibedakan), atau memanggil satu endpoint backend yang menyimpan jawaban sekaligus memicu rerun. Kalau diubah: bila saveAnswers dipanggil setelah rerunApproval, agen berjalan dengan jawaban lama.
  async function submit(e: FormEvent) {
    e.preventDefault(); // cegah reload halaman dan klik ganda
    if (busy || tableMissing) return; // berhenti bila sedang proses atau tabel jawaban belum ada
    setFormError(""); // hapus galat umum lama
    // validateAnswers(questions, answers) -> { ok, errors }: wajib terisi (kecuali required === false), maksimal
    // MAX_ANSWER_LENGTH, pilihan select/radio harus salah satu opsi, dan check harus "Yes" atau "No".
    const check = validateAnswers(questions, answers);
    setErrors(check.errors); // tampilkan galat per kolom
    if (!check.ok) { // ada jawaban tidak sah
      setFormError("Lengkapi semua jawaban dulu. Pertanyaan yang belum dijawab ditandai di atas."); // tampilkan pesan umum
      // findIndex mengembalikan indeks pertanyaan pertama yang punya galat (atau -1). Indeks yang sama dipakai fieldId(i)
      // saat menggambar, jadi id kolomnya dapat dicari. `?.focus()` = panggil focus hanya bila elemennya ketemu. Untuk
      // pertanyaan Yes/No, hanya radio pertama ("Ya") yang diberi id, jadi fokus jatuh ke sana.
      const first = questions.findIndex((q) => check.errors[q.key]);
      if (first >= 0) document.getElementById(fieldId(first))?.focus(); // pindahkan fokus ke kolom pertama yang salah
      return; // berhenti tanpa memanggil server
    }
    // Baris yang akan ditulis ke user_form_answers: { question_key, question_label, answer }. Pertanyaan tanpa jawaban,
    // kolom rahasia, berkas, dan kolom tanpa label tidak ikut.
    const rows = answersToRows(questions, answers, approvalId);
    // STATUS UAT-058: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
    // Kartu yang hanya berisi kolom tanpa label tidak punya jawaban untuk disimpan: langsung jalankan ulang, bukan "Isi minimal satu jawaban".
    if (rows.length === 0 && !mayRerunWithoutAnswers(questions)) {
      setFormError(ERROR_NO_ANSWERS); // tidak ada yang bisa disimpan dan agen tidak boleh jalan tanpa jawaban
      return; // berhenti
    }
    // Dua blok try/catch terpisah dipakai agar pesan galatnya berbeda: blok pertama = gagal MENYIMPAN (agen tidak
    // dijalankan), blok kedua = gagal MENJALANKAN ULANG (jawaban sudah aman di database). `return` di dalam catch
    // menghentikan fungsi dan menjalankan setBusy(false) lebih dulu agar tombol bisa ditekan lagi.
    setBusy(true);
    try { // penyimpanan bisa gagal
      if (rows.length > 0) await saveAnswers(rows); // simpan hanya bila ada baris jawaban
    // Gagal.
    } catch (err) {
      // `instanceof` = cek apakah galat ini objek dari kelas tertentu. Bila ya, tabel belum ada: kartu menampilkan pesan
      // status dan menonaktifkan tombol (tableMissing).
      if (err instanceof AnswersTableMissingError) setTableMissingOnSave(true);
      setFormError(describeAnswerError(err, "Jawabanmu belum bisa disimpan. Coba lagi.")); // tampilkan pesan galat; jawaban belum tersimpan
      setBusy(false); // lepas penanda sibuk
      return; // berhenti, agen tidak dijalankan
    }
    // Mulai blok try.
    try {
      await rerunApproval(approvalId); // antre ulang agen untuk persetujuan ini
    // Gagal.
    } catch (err) {
      // Hanya pada kanal ekstensi, pesan ditambah petunjuk cadangan: isi ulang dari panel ekstensi di tab lowongan.
      // `.trim()` membuang spasi di ujung bila `extra` kosong.
      const extra = extension ? ` ${EXTENSION_RERUN_FALLBACK_TEXT}` : "";
      setFormError(`Jawabanmu sudah tersimpan. ${describeRerunError(err)}${extra}`.trim()); // jawaban sudah tersimpan; beri tahu bahwa agen belum jalan
      setBusy(false); // lepas penanda sibuk
      return; // berhenti
    }
    // Semua langkah berhasil. Induk akan menandai started=true dan memberi tahu halaman (onRerun) supaya status agen
    // diperbarui. `busy` sengaja tidak direset di sini.
    onStarted();
  }

  // Id judul untuk aria-labelledby pada <section> di bawah.
  const headingId = `${uid}-heading`;
  // Struktur JSX QuestionForm (dari atas ke bawah):
  //   <section aria-labelledby>     kartu pembungkus
  //     <div> judul "Agen butuh jawabanmu" + lencana jumlah pertanyaan (hanya muncul bila ada pertanyaan berlabel;
  //           kolom tanpa label tidak dihitung)
  //     <p>   kalimat pengantar: EXTENSION_INTRO bila `extension`, kalau tidak INTRO (ternary `kondisi ? a : b`)
  //     <form onSubmit={submit} noValidate>   `noValidate` mematikan validasi bawaan browser karena validasi
  //                                           dilakukan validateAnswers
  //        questions.map(...)  satu blok per pertanyaan: lencana konteks (q.context) + kontrol + pesan galat
  //        pesan status bila tabel jawaban belum ada (role="status")
  //        pesan galat formulir bila ada (role="alert", dibacakan segera oleh pembaca layar)
  //        tombol kirim: nonaktif saat busy atau tabel hilang; isinya spinner + teks yang bergantung busy dan
  //           extension (ternary bersarang)
  //        pengingat "Jangan menulis kata sandi di sini."
  //     AnsweredList, SelfFillList, UploadList   keterangan di bawah formulir
  // Atribut aria-* (aria-invalid, aria-describedby, aria-busy) hanya untuk aksesibilitas pembaca layar.
  // Ingat: `kondisi && <elemen/>` = tampil bila kondisi true; `.map` = perulangan.
  return (
    // Bagian halaman (kelas Tailwind).
    <section aria-labelledby={headingId} className="mt-3 rounded-xl border-2 border-black/[8%] bg-white px-3 py-2.5">
      {/* Baris judul kartu dan lencana jumlah pertanyaan. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Judul kartu. */}
        <h4 id={headingId} className="inline-flex items-center gap-2 text-xs font-semibold">
          {/* Ikon bantuan dan teks judul. */}
          <HelpCircle className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" /> Agen butuh jawabanmu
        </h4>
        {/* Lencana jumlah pertanyaan berlabel, hanya bila ada. */}
        {questions.some((q) => !isUnlabeledQuestion(q)) && (
          // Teks sebaris (kelas Tailwind).
          <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
            {/* Teks jumlah pertanyaan berlabel. */}
            {questions.filter((q) => !isUnlabeledQuestion(q)).length} pertanyaan
          </span>
        )}
      </div>
      {/* Pengantar: berbeda untuk worker dan ekstensi. */}
      <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">{extension ? EXTENSION_INTRO : INTRO}</p>

      {/* Form pertanyaan; onSubmit memanggil submit; noValidate = validasi dikerjakan kode sendiri. */}
      <form onSubmit={submit} noValidate className="mt-3 space-y-3">
        {/* Satu blok per pertanyaan terbuka. */}
        {questions.map((q, i) => {
          // Isi perulangan: untuk tiap pertanyaan `q` (indeks `i`) kita memilih satu dari lima keluaran: (1) kolom tanpa label =
          // keterangan saja; (2) check = dua radio Ya/Tidak; (3) select/radio dengan pilihan = <select>; (4) textarea;
          // (5) selain itu = <input type="text">. Blok ini bukan JSX, melainkan kode JavaScript biasa yang akhirnya `return`
          // satu elemen. Karena itu variabel perantara dan percabangan if bisa dipakai di sini.
          // STATUS UAT-058: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-04 oleh Claude (SmartRecruiters Cermati.com Software Engineer In Test Automation Testing, persetujuan fe7a8dd2 terkirim, bukti vault 51) | BEKU: jangan ubah
          // Kolom wajib tanpa label: keterangan saja, tanpa kolom isian (pengguna tidak tahu kolom mana yang dimaksud).
          if (isUnlabeledQuestion(q)) {
            return ( // pertanyaan tanpa label: tampil sebagai catatan, tanpa kolom isian
              // Wadah (penanda tes agent-unlabeled-question; key unik untuk React; kelas Tailwind).
              <div key={q.key} data-testid="agent-unlabeled-question" className="rounded-lg border-2 border-black/[8%] px-3 py-2">
                {/* Teks pertanyaan. */}
                <span className="block text-xs font-semibold leading-snug break-words">{q.label}</span>
                {/* Catatan bahwa pertanyaan tidak berlabel. */}
                <span className="mt-1 block text-xs text-muted-foreground leading-relaxed">{UNLABELED_QUESTION_NOTE}</span>
              </div>
            );
          }
          // Id-id yang saling terhubung: kolom (id), pesan galat (errId), dan petunjuk (hintId). `aria-describedby` pada kolom
          // menunjuk id ini supaya pembaca layar membacakan galat/petunjuk bersama kolomnya.
          const id = fieldId(i);
          const errId = `${id}-err`; // id catatan galat kolom
          const hintId = `${id}-hint`; // id petunjuk kolom
          // `err` = pesan galat kolom ini (undefined bila tidak ada). `value` = isi kolom saat ini. Bila kuncinya belum ada di
          // `answers` (mis. pertanyaan yang baru dibuka lewat Ubah jawaban) dipakai string kosong lewat `?? ""`, supaya kolom
          // tetap "controlled" (React memperingatkan bila nilai kolom berpindah dari undefined ke string).
          // `selectNoOptions` = pertanyaan jenis select tetapi formulir tidak mencatat pilihannya, jadi ditampilkan sebagai
          // kolom teks dengan petunjuk SELECT_NO_OPTIONS_HINT.
          const err = errors[q.key];
          const value = answers[q.key] ?? ""; // nilai isian sekarang
          const selectNoOptions = q.kind === "select" && !q.options; // true bila select tanpa daftar pilihan (isi bebas)
          // Gabungkan id yang berlaku jadi satu string dipisah spasi: `[a, b].filter(Boolean).join(" ")`. filter(Boolean)
          // membuang string kosong. `|| undefined` membuat atributnya tidak dirender sama sekali bila tidak ada yang berlaku.
          const describedBy = [err ? errId : "", selectNoOptions ? hintId : ""].filter(Boolean).join(" ") || undefined;
          const labelClass = "block text-xs font-semibold leading-snug break-words"; // kelas dasar label
          // `labelText` = potongan JSX (bukan string) yang dipakai ulang di label tiap jenis kolom. Penanda "(wajib)" tampil
          // bila q.required === true, "(opsional)" bila === false; bila undefined (log worker) tidak ada penanda.
          // Penanda dari log ekstensi (`required`); log worker tidak punya kunci ini dan semuanya wajib.
          const labelText = (
            // Fragment: pembungkus tanpa elemen HTML.
            <>
              {/* Teks label pertanyaan. */}
              {q.label}
              {/* Penanda wajib. */}
              {q.required === true && <span className="ml-1 font-normal text-muted-foreground">(wajib)</span>}
              {/* Penanda opsional. */}
              {q.required === false && <span className="ml-1 font-normal text-muted-foreground">(opsional)</span>}
            </>
          );

          // `control` menampung elemen kolom yang dipilih percabangan di bawah. `React.ReactNode` = tipe "apa pun yang bisa
          // digambar React" (elemen, string, angka, null). Namespace `React` tersedia tanpa impor karena deklarasi tipe
          // @types/react membuatnya global untuk tipe.
          let control: React.ReactNode;
          if (q.kind === "check") { // pertanyaan ya atau tidak: tampil sebagai dua radio
            // Jenis "check": dua radio Ya/Tidak. Teks layarnya "Ya"/"Tidak", tetapi nilai yang disimpan ANSWER_YES/ANSWER_NO
            // ("Yes"/"No"); alasan pastinya tidak tercatat di kode, kemungkinan agar cocok dengan opsi Yes/No di formulir
            // lowongan. Array kecil `[{...}, {...}].map` membuat dua radio; radio pertama (n === 0) memegang `id` agar bisa difokus saat validasi gagal.
            // <fieldset disabled={busy}> mematikan semua radio sekaligus saat menyimpan.
            control = (
              // Komponen fieldset.
              <fieldset aria-describedby={describedBy} disabled={busy}>
                {/* Legenda grup radio. */}
                <legend className={labelClass}>{labelText}</legend>
                {/* Baris radio. */}
                <div className="mt-1.5 flex gap-4">
                  {/* Dua pilihan Ya dan Tidak. */}
                  {[
                    { v: ANSWER_YES, text: "Ya" }, // pilihan Ya
                    { v: ANSWER_NO, text: "Tidak" }, // pilihan Tidak
                  // Telusuri tiap opsi.
                  ].map((opt, n) => (
                    // Label (key unik untuk React; kelas Tailwind).
                    <label key={opt.v} className="inline-flex min-h-11 items-center gap-2 text-sm">
                      {/* Radio tunggal. */}
                      <input
                        // ID elemen (dipakai label atau aria).
                        id={n === 0 ? id : undefined}
                        // Jenis input: radio.
                        type="radio"
                        // Nama grup radio.
                        name={id}
                        // Nilai terkendali dari state: opt.v.
                        value={opt.v}
                        // Status centang: value === opt.v.
                        checked={value === opt.v}
                        // Saat isian berubah: () => setAnswer(q.key, opt.v).
                        onChange={() => setAnswer(q.key, opt.v)}
                        // Atribut aksesibilitas untuk pembaca layar.
                        aria-invalid={!!err}
                        // Kelas tampilan (Tailwind CSS).
                        className="h-4 w-4 accent-[#0A5BE0]"
                      />
                      {/* Teks pilihan. */}
                      {opt.text}
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          } else if ((q.kind === "select" || q.kind === "radio") && q.options) { // pertanyaan pilihan dengan daftar opsi: tampil sebagai select
            // Jenis "select" atau "radio" yang punya daftar pilihan: dirender sebagai <select>. Opsi pertama "Pilih jawaban" bernilai
            // "" (belum memilih; validateAnswers menolak nilai kosong untuk pertanyaan wajib). Teks pilihan = nilai yang disimpan,
            // jadi jawabannya persis seperti di formulir lowongan.
            control = (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Label kolom. */}
                <label htmlFor={id} className={labelClass}>{labelText}</label>
                {/* Dropdown pilihan jawaban. */}
                <select
                  // ID elemen (dipakai label atau aria).
                  id={id}
                  // Nilai terkendali dari state: value.
                  value={value}
                  // Saat isian berubah: (e) => setAnswer(q.key, e.target.value).
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  // Mati bila: busy.
                  disabled={busy}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-invalid={!!err}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-describedby={describedBy}
                  // Kelas tampilan (Tailwind CSS).
                  className={`${INPUT_CLASS} min-h-11`}
                >
                  {/* Opsi kosong "Pilih jawaban". */}
                  <option value="">Pilih jawaban</option>
                  {/* Satu opsi per pilihan dari formulir. */}
                  {q.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </>
            );
          } else if (q.kind === "textarea") { // pertanyaan teks panjang: tampil sebagai textarea
            // Jenis "textarea": kolom teks banyak baris, 4 baris, dibatasi MAX_ANSWER_LENGTH karakter lewat atribut maxLength.
            control = (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Label kolom. */}
                <label htmlFor={id} className={labelClass}>{labelText}</label>
                {/* Kotak teks panjang. */}
                <textarea
                  // ID elemen (dipakai label atau aria).
                  id={id}
                  // Nilai terkendali dari state: value.
                  value={value}
                  // Saat isian berubah: (e) => setAnswer(q.key, e.target.value).
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  // Mati bila: busy.
                  disabled={busy}
                  // Batas atribut input.
                  rows={4}
                  // Batas atribut input.
                  maxLength={MAX_ANSWER_LENGTH}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-invalid={!!err}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-describedby={describedBy}
                  // Kelas tampilan (Tailwind CSS).
                  className={`${INPUT_CLASS} py-2 resize-y`}
                />
              </>
            );
          } else { // selain itu: input teks satu baris
            // Cabang terakhir (else): <input type="text"> untuk jenis text, dan juga untuk select tanpa daftar pilihan (dengan
            // petunjuk SELECT_NO_OPTIONS_HINT di bawahnya). `autoComplete="off"` mencegah browser menyodorkan isian otomatis.
            control = (
              // Fragment: pembungkus tanpa elemen HTML.
              <>
                {/* Label kolom. */}
                <label htmlFor={id} className={labelClass}>{labelText}</label>
                {/* Input teks. */}
                <input
                  // ID elemen (dipakai label atau aria).
                  id={id}
                  // Jenis input: text.
                  type="text"
                  // Nilai terkendali dari state: value.
                  value={value}
                  // Saat isian berubah: (e) => setAnswer(q.key, e.target.value).
                  onChange={(e) => setAnswer(q.key, e.target.value)}
                  // Mati bila: busy.
                  disabled={busy}
                  // Batas atribut input.
                  maxLength={MAX_ANSWER_LENGTH}
                  // Matikan pengisian otomatis browser.
                  autoComplete="off"
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-invalid={!!err}
                  // Atribut aksesibilitas untuk pembaca layar.
                  aria-describedby={describedBy}
                  // Kelas tampilan (Tailwind CSS).
                  className={`${INPUT_CLASS} min-h-11`}
                />
                {/* Petunjuk bila select tanpa daftar opsi. */}
                {selectNoOptions && <p id={hintId} className="mt-1 text-xs text-muted-foreground">{SELECT_NO_OPTIONS_HINT}</p>}
              </>
            );
          }

          // Hasil satu iterasi: <div key={q.key}> berisi lencana konteks (bila q.context ada, mis. "Riwayat Pekerjaan #1"),
          // kontrol yang dipilih di atas, dan pesan galat kolom (bila ada; id-nya errId, yang ditunjuk aria-describedby).
          // `key` wajib ada di elemen terluar yang dikembalikan `.map`.
          return (
            // Wadah (key unik untuk React).
            <div key={q.key}>
              {/* Konteks pertanyaan (mis. bagian formulir), hanya bila ada. */}
              {q.context && (
                // Paragraf (kelas Tailwind).
                <p className="mb-1 inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {/* Teks konteks. */}
                  {q.context}
                </p>
              )}
              {/* Kontrol yang sudah dipilih di atas. */}
              {control}
              {/* Pesan galat kolom, hanya bila ada. */}
              {err && (
                // Paragraf (kelas Tailwind).
                <p id={errId} className="mt-1 flex items-center gap-1 text-xs text-red-600">
                  {/* Ikon galat dan pesan. */}
                  <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" /> {err}
                </p>
              )}
            </div>
          );
        })}

        {/* Catatan tabel jawaban belum ada, hanya bila itu terjadi. */}
        {tableMissing && (
          // Paragraf (pesan status (role status); kelas Tailwind).
          <p role="status" className="rounded-lg border-2 border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
            {/* Teks catatan. */}
            {ANSWERS_TABLE_MISSING_TEXT}
          </p>
        )}
        {/* Pesan galat umum form, hanya bila ada. */}
        {formError && (
          // Paragraf (pesan galat atau peringatan (role alert); kelas Tailwind).
          <p role="alert" className="rounded-lg border-2 border-red-100 bg-red-50 p-2 text-xs text-red-700">
            {/* Isi galat. */}
            {formError}
          </p>
        )}

        {/* Baris tombol kirim. */}
        <div>
          {/* Tombol simpan dan jalankan: type submit memicu onSubmit; mati saat proses atau tabel belum ada. */}
          <button
            // Jenis input: submit.
            type="submit"
            // Mati bila: busy || tableMissing.
            disabled={busy || tableMissing}
            // Atribut aksesibilitas untuk pembaca layar.
            aria-busy={busy}
            // Kelas tampilan (Tailwind CSS).
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#0A5BE0] px-4 text-sm font-semibold text-white transition hover:bg-[#0256d3] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {/* Spinner saat proses. */}
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {/* Teks tombol sesuai saluran dan keadaan. */}
            {busy ? (extension ? "Menyimpan dan mengantrekan ekstensi..." : "Menyimpan dan menjalankan agen...") : extension ? EXTENSION_SUBMIT_LABEL : SUBMIT_LABEL}
          </button>
          {/* Pengingat: jangan menulis kata sandi di sini. */}
          <p className="mt-1.5 text-xs text-muted-foreground">Jangan menulis kata sandi di sini.</p>
        </div>
      </form>

      {/* Pertanyaan yang sudah terjawab tetapi belum terisi. */}
      <AnsweredList questions={answered} onEdit={onEdit} />
      {/* Kolom rahasia. */}
      <SelfFillList questions={selfFill} />
      {/* Pertanyaan unggah. */}
      <UploadList questions={uploads} />
    </section>
  );
}

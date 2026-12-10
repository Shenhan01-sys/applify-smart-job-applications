/**
 * =====================================================================================================
 * formGaps.ts : membaca log percobaan agen untuk tahu isian wajib yang masih kosong dan hasil percobaan
 * =====================================================================================================
 *
 * PERAN FILE
 * Setiap kali agen (worker Playwright atau ekstensi) mencoba mengisi formulir lowongan, ia menulis satu baris
 * ke tabel `application_logs` (kolom `action` = "apply", kolom `details` berisi JSON rinci). File ini membaca
 * baris-baris itu dan menjawab pertanyaan untuk layar: (1) isian wajib apa yang belum terisi, (2) apa hasil
 * percobaan terakhir untuk sebuah lowongan, (3) apakah pengguna harus mengisi sendiri di situs lowongan,
 * (4) tugas antrean mana yang sudah benar-benar terkirim. Semua fungsi murni: tidak memanggil database.
 *
 * POSISI DI ALUR APPLIFY
 *   worker/ekstensi menulis `application_logs`
 *     -> src/services/formGapService.ts : satu kueri ke Supabase, lalu memanggil gapsByJob() dan attemptsByJob()
 *     -> file ini (membersihkan dan memilih baris)
 *     -> src/routes/applications.tsx : lencana "Isi sendiri di situs", label Antrean Agen
 *        (memakai attemptForApplication, needsFillYourself, fieldsFilledByQueueJob, sentQueueJobIds)
 *     -> src/lib/agentEvidence.ts dan src/lib/applicationAttempts.ts : memakai tipe/fungsi dari sini
 *   Tes: tests/agentEvidence.test.ts, tests/boardDnd.test.ts, dan lainnya yang menyebut formGaps.
 *
 * ANALOGI LARAVEL/MYSQL
 * Bayangkan model Eloquent `ApplicationLog` dengan scope. `newestRow(rows, jobId)` mirip
 * `ApplicationLog::where('job_id', $id)->latest()->first()`, yaitu SQL
 * `SELECT * FROM application_logs WHERE job_id = ? ORDER BY created_at DESC LIMIT 1`, hanya saja dikerjakan di memori
 * dari hasil satu kueri besar. `gapsByJob` dan `attemptsByJob` mirip `->get()->groupBy('job_id')` lalu mengambil satu
 * baris terbaru per kelompok.
 *
 * DAFTAR ISI
 *   FormGaps, ApplyAttempt                   : tipe hasil
 *   REASON_NO_FIELDS_FILLED, MAX_GAP_ITEMS, MAX_GAP_LABEL_LENGTH : konstanta
 *   shortenGapLabel()                        : memotong label panjang di batas kata
 *   isRecord, cleanRemaining, cvAttachedFrom, cleanReason, cleanCount, cleanId : pembersih data log
 *   newestRow()                              : baris log terbaru untuk satu lowongan
 *   latestApplyAttempt()                     : percobaan terbaru (apa pun hasilnya)
 *   attemptForApplication()                  : percobaan yang boleh dikaitkan dengan satu lamaran
 *   needsFillYourself(), fieldsFilledForQueue(), fieldsFilledByQueueJob(), sentQueueJobIds() : aturan lencana dan label
 *   latestFormGaps(), gapsByJob(), attemptsByJob() : kekurangan isian dan percobaan, satu atau banyak lowongan
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa semua masukan diperiksa tipenya (isRecord, typeof) padahal datang dari database sendiri?"
 *    Jawab: kolom `details` bertipe jsonb tanpa skema ketat, dan worker versi lama menulis bentuk berbeda.
 *    Fungsi di sini membuang bentuk rusak dan tidak pernah melempar galat, sehingga satu baris aneh tidak
 *    merusak seluruh halaman.
 * 2. "Kenapa percobaan yang lebih tua dari pembuatan draf tidak dipakai (attemptForApplication)?"
 *    Jawab: log tidak menyimpan application_id, jadi dicocokkan lewat job_id. Tanpa batas waktu, draf BARU untuk
 *    lowongan yang sama langsung mewarisi lencana "Isi sendiri di situs" dari percobaan lama.
 * 3. "Kenapa needsFillYourself memeriksa fields_filled = 0 selain kode reason?"
 *    Jawab: log yang ditulis worker sebelum perbaikan 20 November 2026 belum punya `reason`, tetapi sudah punya
 *    `fields_filled`. Aturan yang hanya membaca `reason` membuat kartu dan Antrean Agen tidak sepakat.
 * 4. "Kenapa daftar kekurangan tidak ditampilkan untuk no_fields_filled?"
 *    Jawab: pada percobaan itu `remaining_required` hanya berisi SEMUA isian wajib, bukan sisa yang belum
 *    terisi, sehingga menampilkannya menyesatkan.
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

/**
 * Isian wajib yang masih kosong saat agen berhenti di formulir lowongan.
 *
 * Worker menulis satu baris `application_logs` (action "apply") setiap kali agen mencoba mengisi formulir.
 * Baris berstatus "ready" berarti formulir terisi tetapi tombol kirim tidak ditekan; `details.remaining_required`
 * memuat label isian wajib yang tidak bisa diisi. Status lamaran tetap "ready"; layar hanya menampilkan
 * kekurangannya.
 *
 * Baris berstatus "incomplete" berarti agen berhenti sebelum formulir tuntas. `details.reason` memberi sebabnya
 * (no_fields_filled, partly_filled, page_mismatch, timeout, atau kosong pada log lama), `details.fields_filled`
 * jumlah isian yang berhasil diisi, dan `details.application_status` apa yang terjadi pada lamaran: "ready"
 * bila ada isian yang terisi, "unchanged" bila tidak ada satu pun (status lamaran tidak berubah). Untuk
 * no_fields_filled tidak ada daftar kekurangan (agen tidak mengisi apa pun), tetapi layar perlu tahu bahwa
 * pengguna harus mengisi sendiri: itu dibaca lewat latestApplyAttempt.
 *
 * Fungsi murni tanpa impor, supaya bisa dites dengan `node --test`. Masukan dari database tidak dipercaya:
 * bentuk yang rusak diabaikan dan tidak pernah melempar galat.
 */

/**
 * FormGaps: kekurangan isian pada percobaan agen terbaru untuk satu lowongan (bentuk SESUDAH dibersihkan).
 * `type X = {...}` dan `interface X {...}` setara untuk keperluan di sini: keduanya hanya deskripsi bentuk
 * objek saat kompilasi dan hilang saat jalan.
 * `boolean | null` adalah union: nilainya true, false, atau null ("tidak diketahui").
 */
export type FormGaps = {
  /** Label isian wajib yang masih kosong (apa adanya dari formulir, biasanya bahasa Inggris). */
  remaining: string[];
  /** Waktu baris log yang dipakai (created_at, apa adanya). */
  at: string;
  /** true bila agen melampirkan berkas CV, false bila tidak, null bila log lama tidak mencatatnya. */
  cvAttached: boolean | null;
  /** details.reason percobaan itu (partly_filled, page_mismatch, timeout), null pada log "ready" dan log lama. */
  reason: string | null;
  /** details.fields_filled: jumlah isian yang terisi, null bila log tidak mencatatnya. */
  fieldsFilled: number | null;
};

/**
 * ApplyAttempt: ringkasan SATU baris `application_logs` (action "apply") yang sudah dibersihkan. Beda dengan
 * FormGaps, tipe ini ada untuk percobaan apa pun hasilnya, termasuk yang terkirim atau yang agen tidak mengisi
 * apa pun. Kolom yang tidak ada di log lama bernilai null supaya pemanggil bisa membedakan "0" dan "tidak dicatat".
 */
/** Percobaan agen terbaru untuk satu lowongan, apa pun hasilnya (bukan hanya yang punya kekurangan isian). */
export type ApplyAttempt = {
  /** application_logs.status: ready, incomplete, success, atau nilai lain yang ditulis worker. */
  status: string;
  at: string; // waktu log percobaan
  reason: string | null; // alasan berhenti
  fieldsFilled: number | null; // jumlah isian yang terisi
  /** details.application_status: "ready", "submitted", atau "unchanged"; null pada log lama. */
  applicationStatus: string | null;
  /** details.queue_job_id: id baris automation_queue yang menjalankan percobaan ini; null pada log lama. */
  queueJobId: string | null;
};

/**
 * Kode `details.reason` yang ditulis worker saat agen berhenti tanpa berhasil mengisi satu isian pun.
 * Teksnya harus sama persis dengan yang ditulis worker. Kalau diubah salah satu sisi, needsFillYourself
 * tidak lagi mengenali percobaan itu lewat kode (hanya lewat `fields_filled` = 0 bila ada).
 */
export const REASON_NO_FIELDS_FILLED = "no_fields_filled";

/**
 * Batas jumlah label kekurangan yang diteruskan ke layar (20). Mencegah satu log berisi ratusan label
 * memenuhi kartu. Kalau diubah: angka lebih besar menampilkan daftar lebih panjang tanpa merusak logika lain.
 */
export const MAX_GAP_ITEMS = 20;
/**
 * Panjang maksimal satu label kekurangan (400 karakter) sebelum dipotong oleh shortenGapLabel.
 * Kalau diubah: angka lebih kecil memotong pernyataan persetujuan yang panjang di tengah kalimat;
 * angka lebih besar membuat kartu lebih tinggi.
 */
// Pernyataan persetujuan di formulir lowongan bisa lebih dari 200 karakter; batas lama memotongnya di tengah kata
// ("...true and correct to the bes", uji E2E klik 20 November 2026, temuan 14).
export const MAX_GAP_LABEL_LENGTH = 400;

/**
 * Memotong label isian yang terlalu panjang, di batas kata, lalu menambah "…".
 *
 * Parameter: label (teks mentah dari formulir), max (panjang maksimal, bawaan MAX_GAP_LABEL_LENGTH = 400).
 * Nilai kembali: label utuh bila muat; kalau tidak, versi terpotong berakhiran "…".
 *
 * Langkah:
 *  1. Trim; bila panjang <= max, kembalikan apa adanya.
 *  2. `room` = max - 1 karakter pertama (sisakan 1 tempat untuk tanda "…").
 *  3. Cari spasi terakhir di `room`. Bila posisinya lewat 60% dari max, potong di spasi itu (batas kata);
 *     bila tidak (kata pertama terlalu panjang), potong mentah di `room`.
 *  4. Buang spasi di ujung dan tanda baca penutup (koma, titik koma, titik dua, titik, strip) dengan regex
 *     `/[,;:.\-]+$/`: kelas karakter `[,;:.\-]` (strip diberi garis miring terbalik agar tidak dianggap rentang),
 *     `+` satu atau lebih, `$` di akhir teks. Lalu tambah "…".
 *
 * Efek samping: tidak ada. Kalau diubah: bila angka 0.6 dibuat 0, potongan bisa jadi sangat pendek hanya
 * karena ada spasi di awal; bila `max - 1` diganti `max`, hasil bisa melebihi `max` karena tambahan "…".
 */
/** Label sepanjang-panjangnya `max` karakter. Yang lebih panjang dipotong di batas kata dan diakhiri "…", tidak di tengah kata. */
export function shortenGapLabel(label: string, max: number = MAX_GAP_LABEL_LENGTH): string {
  // Rapikan label.
  const text = label.trim();
  // Cukup pendek: apa adanya.
  if (text.length <= max) return text;
  // Ruang yang tersedia: max dikurangi 1 (untuk tanda "…").
  const room = text.slice(0, max - 1);
  // Posisi spasi terakhir di ruang itu.
  const lastSpace = room.lastIndexOf(" ");
  // Potong di spasi bila cukup jauh (lebih dari 60% batas), selain itu potong paksa.
  const cut = lastSpace > max * 0.6 ? room.slice(0, lastSpace) : room;
  // Buang tanda baca di ujung lalu tambahkan "…".
  return `${cut.trimEnd().replace(/[,;:.\-]+$/, "")}…`;
}

/**
 * Type guard: memastikan nilai `unknown` adalah objek biasa (bukan null, bukan array).
 * Sintaks `v is Record<string, unknown>` pada tipe kembali berarti: bila fungsi mengembalikan true,
 * compiler memperlakukan `v` sebagai objek berkunci teks di blok `if` berikutnya. Dipakai berulang untuk
 * memeriksa bentuk data database sebelum membaca isinya.
 */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Membersihkan daftar label isian wajib dari `details.remaining_required`.
 * Parameter: value, nilai mentah. Nilai kembali: string[] tanpa duplikat, tiap label dipotong, maksimal 20 item.
 * Langkah: bukan array = []; untuk tiap item bertipe teks: potong dengan shortenGapLabel, lewati yang kosong
 * atau sudah pernah muncul (Set `seen`), tambahkan, dan berhenti (`break`) setelah MAX_GAP_ITEMS.
 * Efek samping: tidak ada.
 */
function cleanRemaining(value: unknown): string[] {
  // Bukan array: kosong.
  if (!Array.isArray(value)) return [];
  // Himpunan label (cegah duplikat).
  const seen = new Set<string>();
  // Wadah hasil.
  const out: string[] = [];
  // Telusuri tiap butir.
  for (const item of value) {
    // Lewati yang bukan teks.
    if (typeof item !== "string") continue;
    // Rapikan dan pendekkan label.
    const label = shortenGapLabel(item);
    // Lewati label kosong atau duplikat.
    if (!label || seen.has(label)) continue;
    // Catat.
    seen.add(label);
    // Simpan.
    out.push(label);
    // Berhenti bila mencapai batas (20).
    if (out.length >= MAX_GAP_ITEMS) break;
  }
  // Kembalikan daftar.
  return out;
}

/**
 * Menentukan apakah agen melampirkan berkas CV, dari `details.fields_by_kind.upload` (jumlah isian bertipe unggah).
 * Nilai kembali: true bila upload > 0, false bila tepat 0, null bila tidak dicatat (log lama) atau tidak valid.
 * Kalau diubah: null dan false sengaja dibedakan; menjadikannya sama membuat log lama tampak "CV tidak terlampir".
 */
function cvAttachedFrom(details: Record<string, unknown>): boolean | null {
  // Rincian jumlah isian per jenis.
  const kinds = details.fields_by_kind;
  // Bukan objek: tidak tahu.
  if (!isRecord(kinds)) return null;
  // Jumlah isian berjenis unggah.
  const upload = kinds.upload;
  // Bukan angka terhingga: tidak tahu.
  if (typeof upload !== "number" || !Number.isFinite(upload)) return null;
  // Ada unggahan: CV terlampir.
  if (upload > 0) return true;
  // Nol unggahan: CV tidak terlampir.
  if (upload === 0) return false;
  // Selain itu: tidak tahu.
  return null;
}

/**
 * Membersihkan teks pendek (kode alasan atau status): trim, potong 40 karakter, kosong menjadi null.
 * Nama "Reason" historis, tetapi juga dipakai untuk `details.application_status`.
 * `r || null`: teks kosong ("") dianggap false sehingga hasilnya null.
 */
function cleanReason(value: unknown): string | null {
  // Bukan teks: null.
  if (typeof value !== "string") return null;
  // Potong 40 karakter.
  const r = value.trim().slice(0, 40);
  // Kosong: null.
  return r || null;
}

/**
 * Membersihkan angka hitungan: hanya angka terbatas (bukan NaN/Infinity) dan tidak negatif yang diterima,
 * dibulatkan ke bawah (`Math.floor`). Selain itu null (bedakan dari 0 yang valid).
 */
function cleanCount(value: unknown): number | null {
  // Angka terhingga dan tidak negatif dibulatkan ke bawah; selain itu null.
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

/** Membersihkan id teks (mis. queue_job_id): trim, maksimal 80 karakter, kosong atau bukan teks menjadi null. */
function cleanId(value: unknown): string | null {
  // Teks tidak kosong dipotong 80 karakter; selain itu null.
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : null;
}

/**
 * Mencari baris log TERBARU untuk satu lowongan.
 *
 * Parameter: rows (hasil kueri mentah, bentuk apa pun), jobId (id lowongan).
 * Nilai kembali: baris (objek) terbaru dengan `job_id` sama dan `created_at` valid, atau null.
 * Langkah: lewati bukan objek, job_id berbeda, created_at bukan teks atau bukan tanggal; simpan baris dengan
 * waktu terbesar. Perbandingan `time > newestTime` (lebih besar, bukan sama dengan) berarti bila dua baris
 * punya waktu sama, yang MUNCUL LEBIH DULU di array menang. Karena kueri di formGapService sudah mengurutkan
 * terbaru dulu, itu baris yang paling baru ditulis.
 * Padanan SQL: `ORDER BY created_at DESC LIMIT 1` per lowongan, dikerjakan di memori.
 * Efek samping: tidak ada. Kalau diubah: mengganti `>` menjadi `>=` membuat baris yang lebih lama menang pada
 * waktu yang sama, sehingga hasil percobaan terbaru bisa tertimpa baris basi.
 */
/** Baris log terbaru untuk satu lowongan (kueri sudah mengurutkan terbaru dulu, jadi waktu sama: yang lebih dulu menang). */
export function newestRow(rows: unknown, jobId: string): Record<string, unknown> | null {
  // Bukan array atau jobId kosong: null.
  if (!Array.isArray(rows) || typeof jobId !== "string" || !jobId) return null;
  // Baris terbaru sejauh ini.
  let newest: Record<string, unknown> | null = null;
  // -Infinity: nilai yang lebih kecil dari semua waktu, jadi baris pertama yang valid selalu menjadi calon.
  let newestTime = -Infinity;
  // Telusuri tiap baris.
  for (const row of rows) {
    // Lewati baris yang bukan objek atau bukan milik lowongan ini.
    if (!isRecord(row) || row.job_id !== jobId) continue;
    // Lewati baris tanpa created_at teks.
    if (typeof row.created_at !== "string") continue;
    // Date.parse: teks tanggal ISO menjadi milidetik; NaN bila tidak terbaca.
    const time = Date.parse(row.created_at);
    // Lewati waktu yang tidak valid.
    if (Number.isNaN(time)) continue;
    // Lebih baru dari yang tersimpan:
    if (time > newestTime) {
      // Simpan baris ini.
      newest = row;
      // Simpan waktunya.
      newestTime = time;
    }
  }
  // Kembalikan baris terbaru (atau null).
  return newest;
}

/**
 * Membuat ApplyAttempt dari baris log terbaru sebuah lowongan.
 *
 * Parameter: rows (hasil kueri), jobId. Nilai kembali: ApplyAttempt, atau null bila tidak ada log untuk lowongan itu.
 * Langkah: (1) newestRow; (2) `details` dipakai bila objek, kalau tidak objek kosong; (3) tiap field dibersihkan
 * dengan pembersih yang sesuai (status kosong "" bila bukan teks).
 * `newest.created_at as string` adalah type assertion: aman karena newestRow hanya mengembalikan baris yang
 * `created_at`-nya sudah terbukti teks.
 * Efek samping: tidak ada. Kalau diubah: menghapus pembersihan membuat nilai aneh di database langsung sampai
 * ke layar (mis. alasan sangat panjang).
 */
/**
 * Percobaan agen terbaru untuk satu lowongan, atau null bila belum ada log. Dipakai layar untuk tahu hasil
 * percobaan itu (reason, fields_filled) walau tidak ada kekurangan isian yang bisa didaftar.
 */
export function latestApplyAttempt(rows: unknown, jobId: string): ApplyAttempt | null {
  // Baris log terbaru.
  const newest = newestRow(rows, jobId);
  // Tidak ada: null.
  if (!newest) return null;
  // Rincian log bila objek.
  const details = isRecord(newest.details) ? newest.details : {};
  return {
    status: typeof newest.status === "string" ? newest.status : "", // status log
    at: newest.created_at as string, // waktu log
    reason: cleanReason(details.reason), // alasan berhenti
    fieldsFilled: cleanCount(details.fields_filled), // jumlah isian terisi
    applicationStatus: cleanReason(details.application_status), // status lamaran
    queueJobId: cleanId(details.queue_job_id), // id tugas antrean
  };
}

/**
 * Menyaring percobaan agen supaya hanya yang terjadi SETELAH lamaran (draf) dibuat yang dikembalikan.
 *
 * Parameter: attempt (percobaan terbaru untuk lowongan itu), application (lamaran dengan `created_at`).
 * Nilai kembali: attempt itu sendiri, atau `undefined` bila tidak boleh dikaitkan.
 * Langkah: (1) bila salah satu kosong atau created_at bukan teks: undefined; (2) ubah dua tanggal ke milidetik;
 * (3) bila ada yang tidak terbaca: undefined; (4) percobaan dikembalikan hanya bila `made >= created`
 * (waktu percobaan sama atau lebih baru dari pembuatan lamaran).
 * Efek samping: tidak ada. Kalau diubah: menghapus pemeriksaan waktu membuat draf baru untuk lowongan yang
 * sama langsung berlencana "Isi sendiri di situs" dari percobaan lama (temuan 33 di catatan lama di bawah).
 */
/**
 * Percobaan agen yang boleh dikaitkan dengan satu lamaran, atau undefined.
 *
 * Log percobaan tidak menyimpan application_id, jadi `getApplyState` mencocokkannya lewat job_id. Akibatnya
 * lowongan yang sama membawa percobaan lama ke draf barunya: pengguna menyerahkan draf pertama ke agen, agen
 * gagal, lalu pengguna membuat draf baru untuk lowongan itu, dan kartu draf baru yang belum pernah diajukan
 * langsung berlencana "Isi sendiri di situs" (temuan 33, uji klik 21 November 2026). Percobaan yang tercatat
 * sebelum lamaran ini dibuat pasti bukan percobaan atas lamaran ini, jadi tidak dikembalikan. Tanggal yang tidak
 * terbaca juga tidak dikembalikan: lebih baik tanpa lencana daripada lencana yang tidak bisa dibuktikan.
 *
 * Batas yang diketahui: bila satu lowongan punya dua draf dan percobaan terjadi sesudah keduanya dibuat, log
 * tidak menunjukkan draf mana yang dikerjakan agen, sehingga keduanya mewarisinya (kartunya sudah diberi baris
 * "Lamaran ke-N dari M", lib/applicationCards.ts).
 */
export function attemptForApplication(
  attempt: ApplyAttempt | null | undefined, // percobaan terbaru
  application: { created_at?: unknown } | null | undefined, // lamaran yang dibandingkan
): ApplyAttempt | undefined { // hasil: percobaan atau undefined
  // Data tidak lengkap: tidak ada.
  if (!attempt || !application || typeof application.created_at !== "string") return undefined;
  // Waktu percobaan.
  const made = Date.parse(attempt.at);
  // Waktu lamaran dibuat.
  const created = Date.parse(application.created_at);
  // Waktu tidak valid: tidak ada.
  if (Number.isNaN(made) || Number.isNaN(created)) return undefined;
  // Percobaan dihitung bila terjadi sesudah atau saat lamaran dibuat; log lama dari lamaran sebelumnya diabaikan.
  return made >= created ? attempt : undefined;
}

/**
 * Apakah pengguna harus mengisi sendiri di situs lowongan (agen tidak berhasil mengisi apa pun).
 *
 * Parameter: attempt (boleh null/undefined). Nilai kembali: true bila ada percobaan, statusnya "incomplete",
 * DAN (reason = "no_fields_filled" ATAU fieldsFilled tepat 0).
 * `!!attempt &&` mengubah attempt menjadi boolean sekaligus menjaga agar properti di sisi kanan tidak dibaca
 * dari null. Operator `&&` dan `||` berhenti begitu hasilnya pasti.
 * Efek samping: tidak ada. Kalau diubah: menghapus `fieldsFilled === 0` membuat log lama tanpa `reason`
 * tidak lagi dikenali; kartu dan Antrean Agen bisa berbeda pendapat untuk percobaan yang sama.
 */
/**
 * True bila percobaan ini berhenti karena agen tidak berhasil mengisi satu isian pun (halaman mungkin meminta
 * masuk). Lamaran belum terkirim dan pengguna perlu mengisi sendiri di situs lowongan.
 *
 * SATU aturan untuk lencana "Isi sendiri di situs" pada kartu dan label "Perlu diisi sendiri" di Antrean Agen
 * (fieldsFilledForQueue). Dasarnya fakta yang ada di setiap log: status "incomplete" dan nol isian terisi
 * (`fields_filled` 0), atau kode `reason` no_fields_filled. Log yang ditulis worker sebelum perbaikan 3a3812b
 * (20 November 2026, 22.47) belum punya `reason` tetapi sudah punya `fields_filled`; aturan lama yang hanya membaca `reason`
 * membuat kartu Web3 Developer tanpa lencana sementara Antrean Agen menulis "Perlu diisi sendiri" untuk percobaan
 * yang sama (temuan 35, uji klik 21 November 2026). Log yang tidak mencatat jumlah isian dan tidak punya reason
 * tidak dianggap gagal: lebih baik tanpa lencana daripada lencana yang tidak bisa dibuktikan.
 */
export function needsFillYourself(attempt: ApplyAttempt | null | undefined): boolean {
  // Perlu diisi sendiri bila log incomplete dan tidak ada isian terisi (alasan no_fields_filled atau jumlahnya 0).
  return !!attempt && attempt.status === "incomplete" && (attempt.reason === REASON_NO_FIELDS_FILLED || attempt.fieldsFilled === 0);
}

/**
 * Jumlah isian terisi yang dipakai label Antrean Agen untuk percobaan ini.
 *
 * Parameter: attempt. Nilai kembali: 0 bila needsFillYourself (agar label antrean SELALU sepakat dengan lencana
 * kartu); null bila fieldsFilled = 0 pada log yang bukan "incomplete" (artinya belum diketahui, label tetap
 * "Selesai"); selain itu `fieldsFilled` apa adanya (bisa null).
 * Efek samping: tidak ada. Kalau diubah: bila baris pertama dibuang, label antrean bisa menampilkan "Selesai"
 * untuk percobaan yang pada kartu berlabel "Perlu diisi sendiri".
 */
/**
 * Jumlah isian terisi yang dibaca label Antrean Agen untuk percobaan ini: 0 tepat bila needsFillYourself, jadi
 * label antrean dan lencana kartu tidak bisa berbeda untuk percobaan yang sama. Nilai lain meneruskan
 * `fields_filled` apa adanya; 0 pada log yang bukan "incomplete" menjadi null (belum diketahui, tetap "Selesai").
 */
export function fieldsFilledForQueue(attempt: ApplyAttempt): number | null {
  // Perlu diisi sendiri: nol isian.
  if (needsFillYourself(attempt)) return 0;
  // Jumlah 0 diganti null (tidak diketahui); selain itu apa adanya.
  return attempt.fieldsFilled === 0 ? null : attempt.fieldsFilled;
}

/**
 * Memetakan id tugas antrean ke jumlah isian terisi.
 * Parameter: attempts (hasil attemptsByJob: lowongan -> percobaan). Nilai kembali: `Record<string, number | null>`
 * (objek seperti array asosiatif PHP: kunci = id tugas antrean).
 * Langkah: untuk tiap percobaan (`Object.values` mengambil semua nilai objek) yang punya queueJobId, simpan
 * hasil fieldsFilledForQueue. Percobaan tanpa queueJobId (log lama) tidak ikut.
 * Efek samping: tidak ada.
 */
/** Id tugas antrean -> isian terisi (fieldsFilledForQueue), dari percobaan terbaru per lowongan; tugas tanpa log tidak ikut. */
export function fieldsFilledByQueueJob(attempts: Record<string, ApplyAttempt>): Record<string, number | null> {
  // Peta hasil: id tugas ke jumlah isian.
  const out: Record<string, number | null> = {};
  // Isi untuk tiap percobaan yang punya id tugas.
  for (const a of Object.values(attempts)) if (a.queueJobId) out[a.queueJobId] = fieldsFilledForQueue(a);
  // Kembalikan peta.
  return out;
}

/**
 * Mengumpulkan id tugas antrean yang sudah benar-benar terkirim, sebagai "himpunan" berbentuk objek.
 * `Record<string, true>` berarti kunci = id tugas, nilai selalu `true` (cara cepat mengecek "id ini ada?" lewat
 * `ids[id]`, mirip array_flip di PHP).
 * Syarat terkirim: log berstatus "success" ATAU application_status "submitted".
 * Efek samping: tidak ada. Kalau diubah: bila syarat terkirim dilonggarkan, tugas yang belum benar-benar
 * terkirim bisa tampil berlabel terkirim di Antrean Agen.
 */
/**
 * Id tugas antrean yang percobaannya benar-benar terkirim (log success atau application_status submitted).
 * Panel Antrean Agen memakainya supaya tugas yang sudah terkirim tidak berlabel "belum terkirim" (25 November 2026).
 */
export function sentQueueJobIds(attempts: Record<string, ApplyAttempt>): Record<string, true> {
  // Peta hasil: id tugas yang sudah terkirim.
  const out: Record<string, true> = {};
  for (const a of Object.values(attempts)) {
    // Tandai bila log success atau status lamaran submitted.
    if (a.queueJobId && (a.status === "success" || a.applicationStatus === "submitted")) out[a.queueJobId] = true;
  }
  // Kembalikan peta.
  return out;
}

/**
 * Menyusun FormGaps (daftar isian wajib yang belum terisi) dari log terbaru satu lowongan.
 *
 * Parameter: rows (hasil kueri), jobId. Nilai kembali: FormGaps, atau null bila tidak ada kekurangan yang layak tampil.
 * Langkah:
 *  1. Ambil baris terbaru. Bila tidak ada, atau statusnya bukan "ready" maupun "incomplete": null
 *     (percobaan terkirim atau gagal tidak lagi menampilkan kekurangan lama).
 *  2. `details` harus objek; bila tidak: null.
 *  3. Bila status "incomplete" dan agen tidak mengisi apa pun (reason no_fields_filled atau fields_filled 0): null,
 *     karena daftar itu hanya semua isian wajib.
 *  4. Bersihkan `remaining_required`; bila kosong: null.
 *  5. Kembalikan { remaining, at, cvAttached, reason, fieldsFilled }.
 * Efek samping: tidak ada. Kalau diubah: melewati langkah 3 membuat kartu "Perlu dilengkapi" menampilkan
 * seluruh isian wajib sebagai kekurangan padahal agen belum mengisi satu pun.
 */
/**
 * Kekurangan isian pada percobaan agen terbaru untuk satu lowongan, atau null.
 * Hanya baris terbaru yang dihitung: bila percobaan terbaru bukan "ready" atau "incomplete" (misalnya sudah
 * terkirim atau gagal), kekurangan dari percobaan yang lebih lama tidak ditampilkan lagi.
 *
 * Baris "incomplete" juga dibaca, supaya "Perlu dilengkapi" muncul untuk partly_filled. Tidak ada daftar bila
 * agen tidak mengisi apa pun (reason no_fields_filled, atau log lama dengan fields_filled 0): daftar
 * remaining_required pada percobaan seperti itu hanya semua isian wajib, bukan sisa yang belum terisi.
 */
export function latestFormGaps(rows: unknown, jobId: string): FormGaps | null {
  // Langkah 1: hanya percobaan terbaru dengan status "ready" atau "incomplete" yang punya kekurangan untuk ditampilkan.
  const newest = newestRow(rows, jobId);
  // Hanya log berstatus ready atau incomplete yang punya celah formulir.
  if (!newest || (newest.status !== "ready" && newest.status !== "incomplete")) return null;

  // Langkah 2: `details` (jsonb) harus objek; `isRecord` juga mempersempit tipenya untuk baris-baris berikutnya.
  const details = newest.details;
  // Rincian harus berupa objek.
  if (!isRecord(details)) return null;
  // Alasan berhenti.
  const reason = cleanReason(details.reason);
  // Jumlah isian terisi.
  const fieldsFilled = cleanCount(details.fields_filled);
  // Langkah 3: agen tidak mengisi apa pun, jadi tidak ada daftar "sisa"; layar memakai needsFillYourself.
  if (newest.status === "incomplete" && (reason === REASON_NO_FIELDS_FILLED || fieldsFilled === 0)) return null;
  // Langkah 4: label dibersihkan, tanpa duplikat, maksimal 20.
  const remaining = cleanRemaining(details.remaining_required);
  // Tidak ada label sisa: tidak ada celah.
  if (remaining.length === 0) return null;

  // Langkah 5: `newest.created_at as string` aman karena newestRow sudah memastikan created_at bertipe teks.
  return { remaining, at: newest.created_at as string, cvAttached: cvAttachedFrom(details), reason, fieldsFilled };
}

/**
 * Versi banyak-lowongan dari latestFormGaps. Dipanggil formGapService.getApplyState dengan satu hasil kueri
 * untuk semua lowongan di layar.
 *
 * Parameter: rows (hasil kueri), jobIds (daftar id lowongan, bentuk apa pun). Nilai kembali: objek id lowongan
 * -> FormGaps; lowongan tanpa kekurangan tidak ikut.
 * Langkah: bukan array = {}; lewati id bukan teks, kosong, atau duplikat (Set `done`); untuk tiap id panggil
 * latestFormGaps dan kumpulkan pasangan [id, hasil] di `entries` (tuple `[string, FormGaps]`); akhirnya
 * `Object.fromEntries` mengubah daftar pasangan menjadi objek (mirip `array_combine` di PHP).
 * Efek samping: tidak ada. Kompleksitas: tiap id memindai seluruh `rows` sekali (cukup untuk daftar kecil;
 * kueri dibatasi 500 baris di formGapService).
 */
/** Kekurangan isian untuk banyak lowongan sekaligus; lowongan tanpa kekurangan tidak ikut di hasil. */
export function gapsByJob(rows: unknown, jobIds: unknown): Record<string, FormGaps> {
  // Bukan array: kosong.
  if (!Array.isArray(jobIds)) return {};
  // Wadah pasangan [id, celah].
  const entries: [string, FormGaps][] = [];
  // Himpunan id yang sudah diproses.
  const done = new Set<string>();
  // Telusuri tiap id lowongan.
  for (const id of jobIds) {
    // Lewati id yang bukan teks, kosong, atau sudah diproses.
    if (typeof id !== "string" || !id || done.has(id)) continue;
    // Tandai sudah diproses.
    done.add(id);
    // Celah terbaru lowongan ini.
    const gaps = latestFormGaps(rows, id);
    // Ada celah: simpan.
    if (gaps) entries.push([id, gaps]);
  }
  // Ubah pasangan menjadi objek.
  return Object.fromEntries(entries);
}

/**
 * Versi banyak-lowongan dari latestApplyAttempt, pola sama dengan gapsByJob. Hasil: objek id lowongan ->
 * ApplyAttempt; lowongan tanpa log tidak ikut. Dipakai sebagai masukan needsFillYourself, fieldsFilledByQueueJob,
 * dan sentQueueJobIds di halaman Lamaran.
 */
/** Percobaan agen terbaru untuk banyak lowongan sekaligus; lowongan tanpa log tidak ikut di hasil. */
export function attemptsByJob(rows: unknown, jobIds: unknown): Record<string, ApplyAttempt> {
  // Bukan array: kosong.
  if (!Array.isArray(jobIds)) return {};
  // Wadah pasangan [id, percobaan].
  const entries: [string, ApplyAttempt][] = [];
  // Himpunan id yang sudah diproses.
  const done = new Set<string>();
  // Telusuri tiap id lowongan.
  for (const id of jobIds) {
    // Lewati id yang bukan teks, kosong, atau sudah diproses.
    if (typeof id !== "string" || !id || done.has(id)) continue;
    // Tandai sudah diproses.
    done.add(id);
    // Percobaan terbaru lowongan ini.
    const attempt = latestApplyAttempt(rows, id);
    // Ada percobaan: simpan.
    if (attempt) entries.push([id, attempt]);
  }
  // Ubah pasangan menjadi objek.
  return Object.fromEntries(entries);
}

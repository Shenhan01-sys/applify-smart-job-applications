/**
 * ============================================================================
 * agentApplyRows.ts : merakit "baris status agen" per persetujuan dari tiga sumber data
 * ============================================================================
 *
 * PERAN FILE
 * Halaman Persetujuan (/approvals) perlu tahu, untuk setiap persetujuan yang sudah disetujui pengguna,
 * "agen sedang apa dan hasilnya bagaimana". Jawabannya tersebar di tiga tempat di database:
 *   1. `automation_queue`  : antrean tugas (status pending/processing/completed/failed) milik worker dan ekstensi.
 *   2. `application_logs` dari worker : catatan hasil percobaan worker, dikaitkan lewat `details.queue_job_id`.
 *   3. `application_logs` dari Ekstensi Browser : catatan hasil percobaan ekstensi (`details.channel = "extension"`),
 *      dikaitkan lewat `details.approval_request_id` karena ekstensi tidak punya `queue_job_id`.
 * File ini memilih baris TERBARU dari tiap sumber, menggabungkannya, dan menghasilkan satu objek
 * `Record<approvalId, AgentApplyRow>`. Objek itu nanti dibaca `describeAgentApply` (agentApplyStatus.ts)
 * untuk menentukan label, petunjuk, dan warna kartu. Semua fungsi di sini murni (tanpa menulis database,
 * tanpa React), dan data dari database dianggap tidak bisa dipercaya: baris yang bentuknya rusak dilewati,
 * tidak pernah melempar error.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh src/services/emailApplyService.ts, fungsi `loadAgentApplyRows`: ia menjalankan kueri Supabase
 *   lalu memanggil `latestQueueJobIds` (untuk tahu log worker mana yang perlu diambil), `buildAgentApplyRows`
 *   (merakit hasil), dan `isMissingQueueTimingColumn` (memutuskan apakah kueri perlu diulang).
 * - `keepAgentRowsWhenUnreadable` dipanggil src/routes/approvals.tsx saat data baru dimuat.
 * - Memanggil: `agentLogFacts` (src/lib/agentEvidence.ts, mengubah satu baris log mentah jadi fakta terstruktur),
 *   `handoffLabels` (src/lib/agentApplyStatus.ts), dan `isExtensionHandoffRow` (src/lib/extensionConsent.ts).
 * - Hasilnya diteruskan ke src/lib/agentApplyStatus.ts (`describeAgentApply`), lalu ke komponen kartu di
 *   src/components/AgentApplyStatus.tsx dan OutcomeActions.tsx.
 *
 * ANALOGI LARAVEL / MYSQL
 * Bayangkan di Laravel kita punya `ApprovalRequest` dengan relasi `queueJobs` dan `logs`, lalu kita ingin
 * "job terbaru dan log terbaru untuk tiap approval". Di Eloquent itu biasanya `->groupBy('approval_id')`
 * lalu `->map(fn ($g) => $g->sortByDesc('created_at')->first())`, atau di SQL `GROUP BY` dengan `MAX(created_at)`
 * (di Postgres bisa `DISTINCT ON`). Di sini pekerjaan itu dilakukan di sisi klien memakai `Map` (mirip array
 * asosiatif PHP, kunci -> nilai) karena Supabase hanya dipakai untuk mengambil baris mentahnya.
 * Kolom `payload` dan `details` bertipe jsonb (setara kolom JSON di MySQL); sintaks `payload->>approval_request_id`
 * di kueri adalah operator Postgres untuk mengambil satu kunci JSON sebagai teks.
 *
 * DAFTAR ISI
 * - RawRow                     : tipe "baris mentah dari database" (objek berkunci string, nilai tak dikenal).
 * - isRecord / timeOf          : pembantu: cek objek dan ambil waktu `created_at` sebagai angka.
 * - ACTIVE_QUEUE_STATUSES      : himpunan status antrean yang dianggap masih aktif.
 * - latestQueueByApproval      : tugas antrean terbaru per persetujuan (semua jenis tugas).
 * - latestWorkerQueueByApproval: tugas worker terbaru per persetujuan (mengabaikan extension_apply).
 * - isActiveExtensionJob       : apakah satu baris adalah tugas ekstensi yang masih aktif.
 * - latestQueueJobIds          : id tugas yang lognya perlu dibaca (dipakai membangun kueri log worker).
 * - newestBy                   : log terbaru per kunci apa pun (generik lewat fungsi pemilih kunci).
 * - stringOrNull               : pembantu: teks tak kosong atau null.
 * - isMissingQueueTimingColumn : mengenali galat "kolom heartbeat_at/updated_at belum ada".
 * - handoffContextOf           : mengambil alasan pengalihan worker -> ekstensi dari satu log.
 * - keepAgentRowsWhenUnreadable: mempertahankan baris lama bila pemuatan baru gagal membaca antrean.
 * - buildAgentApplyRows        : fungsi utama perakit baris status agen.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa digabung di sisi klien, bukan satu query JOIN?"
 *    Jawab: sumbernya berbeda cara kaitnya (worker lewat `queue_job_id`, ekstensi lewat `approval_request_id`) dan
 *    kunci kaitnya ada di dalam kolom JSON. Aturan "log terbaru yang menang" dan "tugas yang lebih baru tidak boleh
 *    disembunyikan" juga lebih mudah dites sebagai fungsi murni. Alasan pastinya tidak tercatat di kode; ini dugaan
 *    dari struktur dan tes yang ada.
 * 2. "Apa yang terjadi bila log worker dan log ekstensi sama-sama ada?"
 *    Jawab: yang `created_at`-nya lebih baru dipakai (lihat dua loop di akhir `buildAgentApplyRows`). Bila waktunya
 *    sama persis, log worker menang karena perbandingan di sisi ekstensi memakai `>=`.
 * 3. "Kenapa `keepAgentRowsWhenUnreadable` ada?"
 *    Jawab: temuan production 27 November 2026: bila satu kueri antrean gagal, semua baris agen kosong dan kartu
 *    "Menunggu Ekstensi Browser" berganti-ganti dengan "Agen belum dijalankan". Fungsi ini menjaga baris lama.
 * 4. "Kalau database berisi baris rusak (misalnya payload bukan objek), apakah halaman crash?"
 *    Jawab: tidak. Setiap fungsi memeriksa bentuk datanya dulu (`Array.isArray`, `isRecord`) dan melewati yang rusak.
 */

// Fungsi dari agentEvidence.ts yang mengubah SATU baris log mentah (kolom status + details JSON) menjadi objek
// "fakta" terstruktur (log_status, reason, questions, filled_fields, dan seterusnya).
import { agentLogFacts } from "./agentEvidence.ts";
// Dari agentApplyStatus.ts: `handoffLabels` (menyusun daftar label pertanyaan yang belum terjawab) dan dua tipe.
// Kata `type` di dalam kurung kurawal berarti hanya tipe yang diimpor (hilang saat dikompilasi ke JavaScript),
// dipakai untuk anotasi TypeScript, bukan nilai yang berjalan.
// Perhatikan: agentApplyStatus.ts tidak mengimpor file ini kembali, jadi tidak ada impor melingkar.
import { handoffLabels, type AgentApplyRow, type AgentHandoffContext } from "./agentApplyStatus.ts";
// Pengecek apakah satu fakta log berarti "worker berhenti dan mengalihkan pengisian ke Ekstensi Browser".
import { isExtensionHandoffRow } from "./extensionConsent.ts";

/**
 * Status agen per persetujuan dari tiga sumber yang dibaca dengan sesi pengguna sendiri (RLS pemilik):
 * tugas apply di antrean worker (`automation_queue`), log percobaan worker (`application_logs`, dicocokkan lewat
 * `details.queue_job_id`), dan log Ekstensi Browser (`application_logs` dengan `details.channel = "extension"`,
 * dicocokkan lewat `details.approval_request_id`).
 *
 * Bentuk log ekstensi ditulis `reportExtensionRun` di `backend/services/extension-runner.ts`: `details.channel`,
 * `details.run_id`, `details.approval_request_id`, `details.questions`, `details.filled_fields`, dan (fase 1)
 * `details.documents_attached`. Log itu tidak punya `queue_job_id`, karena ekstensi tidak memakai antrean worker.
 *
 * Aturan: bila persetujuan punya log worker dan log ekstensi, log dengan `created_at` terbaru dipakai. Tidak
 * ada tulis ke database; fungsi di sini murni supaya bisa dites dengan `node --test`. Masukan dari database
 * tidak dipercaya: baris rusak diabaikan dan tidak pernah melempar galat.
 */

/**
 * Tipe "baris mentah" dari Supabase: objek yang kuncinya teks dan nilainya belum diketahui tipenya.
 * `Record<string, unknown>` kira-kira setara array asosiatif PHP `array<string, mixed>`. Dipakai karena
 * data dari database tidak dipercaya: setiap nilai harus diperiksa tipenya dulu sebelum dibaca.
 * Diekspor supaya file lain (dan tes) boleh memakai nama tipe yang sama.
 */
export type RawRow = Record<string, unknown>;

/**
 * Type guard: apakah `v` objek biasa (bukan null, bukan array)? `v is RawRow` memberi tahu kompiler bahwa
 * sesudah pemeriksaan ini `v` boleh diperlakukan sebagai RawRow (dipakai di setiap fungsi di bawah).
 */
const isRecord = (v: unknown): v is RawRow => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Waktu pembuatan baris (`created_at`) sebagai angka milidetik.
 *
 * Parameter: `row` baris apa pun (tipe unknown). Nilai kembali: angka; atau `-Infinity` bila `created_at` tidak
 * ada, bukan teks, atau tidak bisa di-parse jadi tanggal.
 * Langkah: 1) pastikan row objek dan `created_at` teks; 2) `Date.parse` (hasil NaN bila format salah);
 * 3) NaN diganti -Infinity.
 * Kenapa -Infinity: dalam perbandingan "mana yang lebih baru" (`>`), nilai ini kalah dari semua waktu yang
 * valid, jadi baris dengan waktu rusak tidak pernah mengalahkan baris yang waktunya terbaca.
 * Kalau diubah: bila diganti 0 atau NaN, baris dengan tanggal rusak bisa menang atau perbandingannya selalu
 * false sehingga hasil "terbaru" bergantung urutan baris.
 */
/** Waktu baris sebagai angka; tidak terbaca = -Infinity, jadi kalah dari baris yang terbaca. */
function timeOf(row: unknown): number {
  // Ambil created_at sebagai milidetik bila row berupa objek dan created_at berupa teks; selain itu NaN.
  const t = isRecord(row) && typeof row.created_at === "string" ? Date.parse(row.created_at) : NaN;
  // NaN dijadikan -Infinity supaya baris tanpa waktu dianggap paling lama.
  return Number.isNaN(t) ? -Infinity : t;
}

/**
 * Status antrean yang berarti "belum selesai": menunggu giliran (`pending`) atau sedang dikerjakan (`processing`).
 * `ReadonlySet<string>` = himpunan (tanpa duplikat) yang tidak boleh diubah isinya setelah dibuat; `.has(x)` dipakai
 * untuk mengecek keanggotaan, mirip `in_array` di PHP tetapi lebih cepat.
 */
const ACTIVE_QUEUE_STATUSES: ReadonlySet<string> = new Set(["pending", "processing"]);

/**
 * Memilih tugas antrean TERBARU untuk tiap persetujuan.
 *
 * Parameter: `queueRows` hasil kueri `automation_queue` (tipe unknown karena belum divalidasi).
 * Nilai kembali: `Map` dengan kunci `approval_request_id` dan nilai baris antrean terbarunya.
 * Padanan SQL: `SELECT DISTINCT ON (payload->>'approval_request_id') * FROM automation_queue
 * ORDER BY payload->>'approval_request_id', created_at DESC`.
 * Langkah: 1) kalau bukan array -> Map kosong; 2) tiap baris: lewati bila bukan objek, `payload` bukan objek,
 * `approval_request_id` bukan teks tak kosong, atau `id` kosong; 3) simpan bila belum ada baris untuk persetujuan
 * itu atau baris ini STRICTLY lebih baru (`>`).
 * Kasus tepi: waktu sama persis -> yang lebih dulu di daftar menang (kueri sumber mengurutkan terbaru dulu).
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti `>` jadi `>=` membuat baris yang lebih belakang di daftar (lebih lama) menang saat seri.
 */
/** Tugas apply terbaru per persetujuan (kunci: approval_request_id). Baris yang sama waktunya: yang lebih dulu di daftar menang. */
function latestQueueByApproval(queueRows: unknown): Map<string, RawRow> {
  // Peta hasil: id persetujuan ke tugas antrean terbaru.
  const out = new Map<string, RawRow>();
  // Bukan array: kembalikan peta kosong.
  if (!Array.isArray(queueRows)) return out;
  // Telusuri tiap baris antrean.
  for (const row of queueRows) {
    // Lewati baris yang bukan objek atau payload-nya bukan objek.
    if (!isRecord(row) || !isRecord(row.payload)) continue;
    // Id persetujuan disimpan di payload.approval_request_id.
    const approvalId = row.payload.approval_request_id;
    // `row.id == null` memakai kesamaan longgar: true bila id null ATAU undefined (satu pemeriksaan untuk keduanya).
    if (typeof approvalId !== "string" || !approvalId || row.id == null) continue;
    // Baris terbaik yang sudah tersimpan untuk persetujuan ini.
    const current = out.get(approvalId);
    // Simpan baris ini bila belum ada atau created_at-nya lebih baru.
    if (!current || timeOf(row) > timeOf(current)) out.set(approvalId, row);
  }
  // Kembalikan peta.
  return out;
}

/**
 * Sama dengan `latestQueueByApproval`, tetapi menyaring tugas jenis `extension_apply` lebih dulu, sehingga yang
 * dipilih hanya tugas worker (`apply`) terbaru. Dipakai ketika tugas terbaru sebuah persetujuan adalah
 * `extension_apply` hasil pengalihan dari worker: lognya masih punya alasan dan pertanyaan yang diperlukan kartu.
 * Padanan SQL: sama seperti di atas ditambah `WHERE job_type <> 'extension_apply'`.
 * Kalau diubah: bila filter `job_type` dibuang, fungsi ini identik dengan `latestQueueByApproval` dan konteks
 * pengalihan worker tidak pernah ditemukan.
 */
/** Tugas worker (bukan extension_apply) terbaru per persetujuan. Dipakai bila tugas terbarunya extension_apply hasil pengalihan. */
function latestWorkerQueueByApproval(queueRows: unknown): Map<string, RawRow> {
  // Peta hasil: id persetujuan ke tugas worker terbaru.
  const out = new Map<string, RawRow>();
  // Bukan array: kembalikan peta kosong.
  if (!Array.isArray(queueRows)) return out;
  // Telusuri tiap baris antrean.
  for (const row of queueRows) {
    // Lewati baris tanpa payload objek dan lewati tugas extension_apply (fungsi ini hanya untuk tugas worker).
    if (!isRecord(row) || !isRecord(row.payload) || row.job_type === "extension_apply") continue;
    // Id persetujuan di payload.
    const approvalId = row.payload.approval_request_id;
    // Lewati bila id persetujuan atau id tugas tidak ada.
    if (typeof approvalId !== "string" || !approvalId || row.id == null) continue;
    // Baris terbaik yang sudah tersimpan.
    const current = out.get(approvalId);
    // Simpan bila belum ada atau lebih baru.
    if (!current || timeOf(row) > timeOf(current)) out.set(approvalId, row);
  }
  // Kembalikan peta.
  return out;
}

/**
 * Apakah baris antrean ini tugas `extension_apply` yang belum selesai (pending/processing)?
 * Parameter: `row` baris antrean atau undefined (Map.get bisa mengembalikan undefined). Kembali: boolean.
 * `!!row` mengubah nilai apa pun menjadi true/false sekaligus menjaga `row.job_type` tidak diakses pada undefined.
 * `String(row.status)` memastikan nilai yang dicek pasti teks (status bisa saja null dari database).
 */
/** Tugas extension_apply yang masih berjalan atau menunggu ekstensi, tanpa memandang siapa yang mengantrekannya. */
const isActiveExtensionJob = (row: RawRow | undefined): boolean =>
  !!row && row.job_type === "extension_apply" && ACTIVE_QUEUE_STATUSES.has(String(row.status)); // true bila ada baris, jenisnya extension_apply, dan statusnya pending atau processing

/**
 * Menentukan id tugas antrean mana yang LOG-nya perlu diambil dari `application_logs`.
 * Dipakai `loadAgentApplyRows` (emailApplyService.ts) untuk membangun filter `.in("details->>queue_job_id", ids)`,
 * supaya kita tidak mengunduh log semua tugas lama.
 *
 * Parameter: `queueRows` hasil kueri antrean (belum divalidasi). Nilai kembali: array id (teks) tanpa duplikat.
 * Langkah kerja:
 * 1. Cari tugas worker terbaru per persetujuan (`worker`).
 * 2. Untuk tiap persetujuan, ambil tugas terbaru (semua jenis) dan masukkan id-nya.
 * 3. Bila tugas terbaru itu `extension_apply` yang masih aktif DAN ada tugas worker sebelumnya, masukkan juga id
 *    tugas worker itu: lognya menyimpan alasan pengalihan dan pertanyaan yang belum terjawab.
 * 4. `Set` menghilangkan duplikat; `[...ids]` mengubahnya kembali jadi array biasa.
 * Kasus tepi: input bukan array -> hasil array kosong. Efek samping: tidak ada.
 * Kalau diubah: bila langkah 3 dihapus, kartu persetujuan yang dialihkan dari worker ke ekstensi kehilangan daftar
 * pertanyaan yang kosong (log tugas worker lama tidak pernah diambil).
 */
/**
 * Id tugas yang lognya dibaca: tugas apply terbaru per persetujuan, dan bila tugas terbarunya extension_apply yang
 * masih aktif (pengalihan dari worker), tugas worker sebelumnya juga: lognya memuat alasan dan pertanyaan yang kosong.
 */
export function latestQueueJobIds(queueRows: unknown): string[] {
  // Himpunan id tugas (Set tidak menyimpan duplikat).
  const ids = new Set<string>();
  // Peta tugas worker terbaru per persetujuan.
  const worker = latestWorkerQueueByApproval(queueRows);
  // Destructuring `[approvalId, row]`: iterasi Map menghasilkan pasangan [kunci, nilai], langsung dipecah ke dua variabel.
  for (const [approvalId, row] of latestQueueByApproval(queueRows)) {
    // Masukkan id tugas terbaru (apa pun jenisnya).
    ids.add(String(row.id));
    // Cari tugas worker sebelumnya untuk persetujuan yang sama.
    const prior = worker.get(approvalId);
    // Bila tugas terbaru adalah tugas ekstensi yang masih aktif dan ada tugas worker sebelumnya, id tugas worker itu ikut dimasukkan (lognya dibutuhkan untuk konteks pengalihan).
    if (isActiveExtensionJob(row) && prior) ids.add(String(prior.id));
  }
  // Ubah Set menjadi array dengan spread.
  return [...ids];
}

/**
 * Memilih LOG terbaru untuk tiap kunci, dengan kunci ditentukan oleh fungsi `keyOf` yang diberikan pemanggil.
 *
 * Kenapa generik: dua jenis log dikelompokkan dengan kunci berbeda. Log worker dikelompokkan per `queue_job_id`,
 * log ekstensi per `approval_request_id` (hanya bila `channel === "extension"`). Dengan menerima fungsi pemilih
 * kunci, satu fungsi ini melayani keduanya (mirip `groupBy(fn)` di Laravel Collection).
 *
 * Parameter: `rows` baris `application_logs` (belum divalidasi); `keyOf` fungsi yang menerima isi `details`
 * dan mengembalikan kunci (teks) atau null bila baris itu harus diabaikan.
 * Nilai kembali: Map kunci -> baris log terbaru. Kasus tepi: waktu sama -> yang lebih dulu di daftar menang
 * (kueri sumber sudah `ORDER BY created_at DESC`). Efek samping: tidak ada.
 * Kalau diubah: mengubah `>` jadi `>=` membuat log yang lebih tua menang saat waktunya persis sama.
 */
/** Log terbaru per kunci. Waktu sama: yang lebih dulu di daftar menang (kueri mengurutkan terbaru dulu). */
function newestBy(rows: unknown, keyOf: (details: RawRow) => string | null): Map<string, RawRow> {
  // Peta hasil: kunci pengelompokan ke baris log terbaru.
  const out = new Map<string, RawRow>();
  // Bukan array: kembalikan peta kosong.
  if (!Array.isArray(rows)) return out;
  // Telusuri tiap baris log.
  for (const row of rows) {
    // Lewati baris yang tidak punya objek `details` (kolom jsonb berisi rincian log).
    if (!isRecord(row) || !isRecord(row.details)) continue;
    // Hitung kunci pengelompokan dari details dengan fungsi keyOf dari pemanggil.
    const key = keyOf(row.details);
    // Tanpa kunci: lewati.
    if (!key) continue;
    // Baris terbaik yang sudah tersimpan untuk kunci ini.
    const current = out.get(key);
    // Simpan bila belum ada atau lebih baru.
    if (!current || timeOf(row) > timeOf(current)) out.set(key, row);
  }
  // Kembalikan peta.
  return out;
}

/** Mengembalikan `v` bila berupa teks yang tidak kosong, selain itu null (string kosong, angka, null, objek). */
const stringOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/**
 * Mengenali galat "kolom `heartbeat_at` atau `updated_at` belum ada di tabel `automation_queue`".
 * Penyebabnya: migrasi database untuk lease antrean belum dijalankan di lingkungan itu. Pemanggil
 * (`loadAgentApplyRows`) lalu mengulang kueri tanpa kolom tersebut, sehingga halaman tetap bisa menampilkan status.
 *
 * Parameter: `error` objek galat dari Supabase (tipe unknown). Nilai kembali: true bila galatnya jenis itu.
 * Langkah: 1) bukan objek -> false; 2) ambil `error.code` sebagai teks; kode `42703` (Postgres: undefined_column) atau
 * `PGRST204` (PostgREST: kolom tidak ditemukan di schema cache) -> true; 3) cadangan: pesan galat memuat kata
 * `heartbeat_at` atau `updated_at` -> true.
 * Penjelasan regex `/\b(?:heartbeat_at|updated_at)\b/`: `\b` = batas kata supaya hanya cocok sebagai kata utuh;
 * `(?:...)` = grup tanpa menangkap; `|` = salah satu dari dua nama kolom.
 * Sintaks `(error as { code?: unknown }).code ?? ""`: `as` = pernyataan tipe (kita bilang ke kompiler bentuk
 * objeknya); `?? ""` = pakai teks kosong bila kode null atau undefined.
 * Efek samping: tidak ada. Kalau diubah: bila fungsi ini selalu false, pada database tanpa migrasi lease kueri antrean
 * gagal total dan semua kartu agen tampil "Status agen belum terbaca".
 */
/**
 * Galat PostgREST/Postgres karena kolom penanda aktivitas antrean (`heartbeat_at`, `updated_at`) belum ada di database
 * (migrasi lease belum dijalankan): kueri antrean diulang tanpa kolom itu, bukan dianggap gagal.
 */
export function isMissingQueueTimingColumn(error: unknown): boolean {
  // Galat bukan objek: bukan galat kolom hilang.
  if (error === null || typeof error !== "object") return false;
  // Ambil kode galat sebagai teks.
  const code = String((error as { code?: unknown }).code ?? "");
  // 42703 (undefined_column di Postgres) atau PGRST204 (kolom tidak ada di schema cache PostgREST): kolom memang belum ada.
  if (code === "42703" || code === "PGRST204") return true;
  // Atau pesan galat menyebut kolom heartbeat_at atau updated_at.
  return /\b(?:heartbeat_at|updated_at)\b/.test(String((error as { message?: unknown }).message ?? ""));
}

/**
 * Mengambil konteks pengalihan (reason, handoff_reason, daftar label pertanyaan) dari fakta satu log worker.
 *
 * Parameter: `facts` hasil `agentLogFacts(log)`. Tipe `ReturnType<typeof agentLogFacts>` = "tipe apa pun yang
 * dikembalikan fungsi agentLogFacts", jadi tidak perlu menyalin tipenya (otomatis ikut bila agentLogFacts berubah).
 * Nilai kembali: objek `AgentHandoffContext`, atau null bila percobaan itu bukan pengalihan ke ekstensi.
 * Efek samping: tidak ada. Kalau diubah: bila `isExtensionHandoffRow` dilewati, semua log worker dianggap pengalihan
 * dan kartu menampilkan konteks pengalihan palsu.
 */
/** Alasan pengalihan dari log percobaan worker; null bila percobaan itu bukan pengalihan ke ekstensi. */
function handoffContextOf(facts: ReturnType<typeof agentLogFacts>): AgentHandoffContext | null {
  // Bukan baris pengalihan ke ekstensi: tidak ada konteks.
  if (!isExtensionHandoffRow(facts)) return null;
  // Susun konteks pengalihan: alasan, alasan pengalihan, dan label untuk pengguna.
  return { reason: facts.reason ?? null, handoff_reason: facts.handoff_reason ?? null, labels: handoffLabels(facts) };
}

/**
 * Menggabungkan data lama dan data baru bila pemuatan baru gagal membaca antrean.
 *
 * Latar belakang: halaman Persetujuan memuat ulang status secara berkala. Kalau satu pemuatan gagal membaca
 * tabel antrean, `agentKnown` bernilai false dan `agent` kosong; tanpa fungsi ini state halaman ikut kosong dan
 * kartu bolak-balik antara "Menunggu Ekstensi Browser" dan "Agen belum dijalankan".
 * Dipanggil di src/routes/approvals.tsx lewat `setEmailData((prev) => keepAgentRowsWhenUnreadable(prev, next))`.
 *
 * Generics: `<T extends { agent: ...; agentKnown: boolean }>` berarti fungsi ini menerima tipe APA PUN `T` selama
 * punya dua properti itu, dan mengembalikan tipe `T` yang sama persis. Jadi ia tidak perlu tahu seluruh isi
 * `EmailApplyData` (tipe lengkapnya ada di emailApplyService.ts); properti lain ikut terbawa lewat spread `...next`.
 *
 * Parameter: `previous` state sebelumnya; `next` hasil pemuatan baru. Nilai kembali: objek bertipe `T`.
 * Langkah kerja:
 * 1. Bila `next.agentKnown` true (pemuatan berhasil) atau `previous.agentKnown` false (tidak ada yang layak
 *    dipertahankan) -> kembalikan `next` apa adanya.
 * 2. Salin baris agen lama (`{ ...previous.agent }` = spread, membuat objek baru agar tidak mengubah state lama).
 * 3. Untuk tiap baris di `next.agent`: bila belum ada di data lama, tambahkan; bila sudah ada dan baris baru
 *    membawa `claim_state`, perbarui HANYA `claim_state` dan `claim_channel` (status klaim dibaca dari backend,
 *    bukan dari antrean, jadi tetap valid walau antrean gagal dibaca).
 * 4. Kembalikan `next` dengan `agent` gabungan dan `agentKnown: true`.
 * Efek samping: tidak ada (membuat objek baru, tidak memodifikasi argumen).
 * Kalau diubah: bila kondisi di langkah 1 dihapus, pemuatan gagal akan menimpa baris lama dengan data kosong
 * (bug production 27 November 2026 kambuh).
 */
/**
 * Bila muat ulang status gagal membaca antrean (agentKnown false), baris agen dari pemuatan sebelumnya yang sudah
 * terbaca dipertahankan. Tanpa ini satu kueri yang gagal mengosongkan semua baris, dan kartu "Menunggu Ekstensi Browser"
 * berganti menjadi "Agen belum dijalankan" lalu kembali pada muat ulang berikutnya (temuan production 27 November 2026).
 * Status klaim (ditutup, diganti) tetap diambil dari pemuatan baru karena dibaca dari backend, bukan antrean.
 */
export function keepAgentRowsWhenUnreadable<T extends { agent: Record<string, AgentApplyRow>; agentKnown: boolean }>(previous: T, next: T): T {
  // Bila bacaan baru berhasil, atau sebelumnya memang belum pernah terbaca: pakai bacaan baru apa adanya.
  if (next.agentKnown || !previous.agentKnown) return next;
  // Mulai dari salinan data lama (spread).
  const agent: Record<string, AgentApplyRow> = { ...previous.agent };
  // Object.entries mengubah objek jadi array pasangan [kunci, nilai], mirip `foreach ($arr as $id => $row)` di PHP.
  for (const [id, row] of Object.entries(next.agent)) {
    // Baris lama untuk id ini.
    const prior = agent[id];
    // Tidak ada baris lama:
    if (!prior) {
      // pakai baris baru.
      agent[id] = row;
    // Ada baris lama dan baris baru membawa claim_state (status klaim):
    } else if (row.claim_state) {
      // Timpa hanya claim_state dan claim_channel di baris lama; sisanya tetap dari data lama.
      agent[id] = { ...prior, claim_state: row.claim_state, claim_channel: row.claim_channel ?? null };
    }
  }
  // Kembalikan gabungan dan tandai bahwa data agen sudah terbaca.
  return { ...next, agent, agentKnown: true };
}

/**
 * FUNGSI UTAMA: merakit baris status agen untuk setiap persetujuan dari tiga sumber data.
 *
 * Parameter (ketiganya bertipe `unknown` karena baru datang dari database dan belum divalidasi):
 * - `queueRows`     : baris `automation_queue` (tugas `apply` worker dan `extension_apply` ekstensi).
 * - `workerLogs`    : baris `application_logs` action `apply` yang dikaitkan lewat `details.queue_job_id`.
 * - `extensionLogs` : baris `application_logs` dari Ekstensi Browser (`details.channel = "extension"`).
 * Nilai kembali: `Record<string, AgentApplyRow>`, kunci = id persetujuan (approval_request_id). Persetujuan tanpa
 * tugas dan tanpa log tidak muncul sama sekali; pemanggil yang menafsirkan itu sebagai "agen belum dijalankan".
 *
 * Langkah kerja (nomor sesuai komentar di dalam fungsi):
 * 1. Dari antrean, ambil tugas terbaru per persetujuan dan buat baris dasar (status, error_message, queue_job_id,
 *    job_type, scheduled_at, dan penanda waktu untuk mendeteksi ekstensi macet).
 * 2. Untuk tiap `queue_job_id`, ambil log worker terbaru, lalu tentukan log worker terbaru per persetujuan.
 * 3. Bila tugas terbaru adalah `extension_apply` yang masih aktif (pengalihan dari worker), bawa konteks alasan dan
 *    pertanyaan dari log tugas worker sebelumnya ke baris itu.
 * 4. Ambil log ekstensi terbaru per persetujuan.
 * 5. Bandingkan waktu log worker dan log ekstensi per persetujuan; yang lebih baru memberi "fakta" hasil percobaan.
 * 6. Khusus log ekstensi yang lebih baru: tentukan status barisnya (processing/completed) dengan aturan di bawah.
 *
 * Efek samping: tidak ada (tidak menulis database; hanya membaca argumen dan membuat objek baru).
 * Kalau diubah: urutan dan operator perbandingan waktu (`>` vs `>=`) menentukan siapa yang menang saat log worker
 * dan log ekstensi punya waktu sama; salah mengubahnya membuat kartu menampilkan hasil percobaan yang lebih lama.
 *
 * (Penjelasan asli dari penulis kode ada di blok di bawah ini.)
 */
/**
 * Baris status agen per persetujuan.
 *
 * - Tugas worker memberi `status`, `error_message`, dan `queue_job_id`; log worker terbaru untuk tugas itu memberi
 *   fakta hasil percobaan (perilaku lama).
 * - Bila log ekstensi untuk persetujuan yang sama lebih baru daripada log worker (atau log worker tidak ada),
 *   fakta berasal dari log ekstensi dan baris itu bertanda `channel: "extension"` tanpa `queue_job_id`. Statusnya
 *   `completed` (ekstensi melapor sesudah selesai), kecuali ada tugas worker yang masih pending atau processing dan
 *   dibuat sesudah log ekstensi itu: tugas yang benar-benar lebih baru tidak disembunyikan.
 * - Persetujuan yang hanya punya log ekstensi (tanpa tugas worker) tetap mendapat baris.
 */
export function buildAgentApplyRows(queueRows: unknown, workerLogs: unknown, extensionLogs: unknown): Record<string, AgentApplyRow> {
  // `out` = hasil akhir. Dibangun bertahap: langkah 1 membuat baris dasar, langkah 3 sampai 6 melengkapinya.
  const out: Record<string, AgentApplyRow> = {};
  // Peta tugas antrean terbaru per persetujuan.
  const queue = latestQueueByApproval(queueRows);
  // Peta kebalikan: id tugas antrean -> id persetujuan. Dipakai di langkah 2 untuk mengaitkan log worker
  // (yang hanya membawa queue_job_id) kembali ke persetujuannya.
  const queueIdToApproval = new Map<string, string>();
  // LANGKAH 1: baris dasar dari tugas antrean terbaru tiap persetujuan.
  for (const [approvalId, row] of queue) {
    // Jenis tugas bila berupa teks.
    const jobType = stringOrNull(row.job_type);
    // Baris dasar untuk persetujuan ini.
    out[approvalId] = {
      // `as string | null | undefined` = pernyataan tipe: kita yakin kolom ini teks/null, tetapi tipe asal `unknown`.
      status: row.status as string | null | undefined,
      error_message: row.error_message as string | null | undefined, // pesan galat tugas
      // Belum ada hasil percobaan pada tahap ini; nilai sebenarnya (jumlah isian) diisi dari log di langkah 5.
      fields_filled: null,
      queue_job_id: String(row.id), // id tugas antrean dijadikan teks
      // Pola `...(kondisi ? { kunci: nilai } : {})`: menyebar (spread) objek kecil bila kondisi benar, dan
      // objek kosong bila salah. Hasilnya properti opsional hanya ADA bila nilainya ada (bukan berisi null).
      ...(jobType ? { job_type: jobType } : {}),
      ...(stringOrNull(row.scheduled_at) ? { scheduled_at: stringOrNull(row.scheduled_at) } : {}), // tambahkan scheduled_at bila ada
      // Awal tugas dan penanda aktivitas terakhirnya: bahan membedakan tugas ekstensi yang macet (agentApplyStatus.ts, isExtensionJobStale).
      ...(stringOrNull(row.created_at) ? { queue_created_at: stringOrNull(row.created_at) } : {}),
      ...(stringOrNull(row.heartbeat_at) ? { heartbeat_at: stringOrNull(row.heartbeat_at) } : {}), // tambahkan heartbeat_at (denyut terakhir) bila ada
      ...(stringOrNull(row.updated_at) ? { queue_updated_at: stringOrNull(row.updated_at) } : {}), // tambahkan updated_at tugas bila ada
    };
    // Catat pemetaan id tugas ke id persetujuan untuk langkah 2.
    queueIdToApproval.set(String(row.id), approvalId);
  }

  // LANGKAH 2: log worker terbaru per persetujuan.
  // Log dikelompokkan dulu per queue_job_id (kunci = `details.queue_job_id`), lalu dipetakan ke persetujuan
  // lewat `queueIdToApproval`. Log yang tugasnya bukan tugas terbaru (id tidak ada di peta) dibuang.
  // `(d) => stringOrNull(d.queue_job_id)` = arrow function: menerima `details` dan mengembalikan kuncinya.
  const workerNewest = new Map<string, RawRow>();
  // Untuk tiap log worker terbaru per queue_job_id:
  for (const [queueId, row] of newestBy(workerLogs, (d) => stringOrNull(d.queue_job_id))) {
    // Cari persetujuan pemilik tugas itu.
    const approvalId = queueIdToApproval.get(queueId);
    // Tidak ketemu: lewati.
    if (!approvalId) continue;
    // Log terbaru yang sudah tersimpan untuk persetujuan itu.
    const current = workerNewest.get(approvalId);
    // Simpan bila belum ada atau lebih baru.
    if (!current || timeOf(row) > timeOf(current)) workerNewest.set(approvalId, row);
  }

  // Tugas terbaru extension_apply yang masih aktif (pengalihan dari worker, mis. Google Form dengan pertanyaan wajib):
  // baris utamanya tetap tugas ekstensi, tetapi alasan dan pertanyaan yang kosong dibawa dari log tugas worker sebelumnya.
  // LANGKAH 3 (kode di bawah komentar di atas ini): bila tugas terbaru sebuah persetujuan adalah extension_apply
  // yang masih aktif, cari tugas worker sebelumnya + lognya, lalu tempelkan `handoff_context` ke baris itu.
  // Peta tugas worker (bukan ekstensi) terbaru per persetujuan.
  const workerQueue = latestWorkerQueueByApproval(queueRows);
  // Peta log worker per id tugas.
  const workerLogByQueueId = newestBy(workerLogs, (d) => stringOrNull(d.queue_job_id));
  // Telusuri tugas terbaru tiap persetujuan.
  for (const [approvalId, latest] of queue) {
    // Hanya tugas ekstensi yang masih aktif yang perlu konteks pengalihan.
    if (!isActiveExtensionJob(latest)) continue;
    // Tugas worker sebelumnya untuk persetujuan yang sama.
    const prior = workerQueue.get(approvalId);
    // Operator ternary: kalau ada tugas worker sebelumnya, ambil lognya dari Map; kalau tidak, undefined.
    const log = prior ? workerLogByQueueId.get(String(prior.id)) : undefined;
    // Tanpa log worker: lewati.
    if (!log) continue;
    // Susun konteks pengalihan dari fakta log itu (null bila bukan pengalihan).
    const context = handoffContextOf(agentLogFacts(log));
    // Spread `{ ...out[approvalId], handoff_context: context }` = salin baris dasar lalu tambah satu properti.
    if (context) out[approvalId] = { ...out[approvalId], handoff_context: context };
  }

  // LANGKAH 4: log ekstensi terbaru per persetujuan. Kuncinya `details.approval_request_id`, dan baris hanya
  // dihitung bila `details.channel === "extension"` (log worker tidak boleh ikut terhitung di sini).
  const extensionNewest = newestBy(extensionLogs, (d) => (d.channel === "extension" ? stringOrNull(d.approval_request_id) : null));

  // LANGKAH 5: persetujuan yang punya tugas + log worker. Fakta log worker dipakai KECUALI log ekstensi untuk
  // persetujuan yang sama strictly lebih baru (kalau lebih baru, langkah 6 yang mengurusnya).
  // Object.assign(target, sumber) menyalin properti `sumber` ke `target` (mengubah objek `out[approvalId]` di tempat).
  // `out[approvalId]` pasti ada: `workerNewest` hanya berisi persetujuan yang punya tugas antrean (lihat langkah 2).
  for (const [approvalId, worker] of workerNewest) {
    // Log ekstensi terbaru untuk persetujuan ini.
    const ext = extensionNewest.get(approvalId);
    // Log ekstensi lebih baru dari log worker: biarkan langkah 6 yang memakainya.
    if (ext && timeOf(ext) > timeOf(worker)) continue;
    // Salin fakta log worker ke baris dasar (Object.assign mengubah objek yang sudah ada).
    Object.assign(out[approvalId], agentLogFacts(worker));
  }

  // LANGKAH 6: log ekstensi yang lebih baru daripada log worker (atau log worker tidak ada).
  // Di sini `>=` pada log worker: bila waktunya sama persis, log worker tetap menang dan ekstensi dilewati.
  for (const [approvalId, ext] of extensionNewest) {
    // Log worker untuk persetujuan ini.
    const worker = workerNewest.get(approvalId);
    // Log worker sama baru atau lebih baru: lewati.
    if (worker && timeOf(worker) >= timeOf(ext)) continue;
    // Fakta dari log ekstensi.
    const facts = agentLogFacts(ext);
    // Baris dasar yang mungkin sudah ada dari antrean.
    const base = out[approvalId];
    // Tugas masih aktif (pending/processing) DAN log ekstensi menyatakan menunggu login: tugasnya memang belum selesai.
    const awaitingLoginActive = !!base && ACTIVE_QUEUE_STATUSES.has(String(base.status)) && facts.log_status === "awaiting_login";
    // "Tugas yang benar-benar lebih baru tidak disembunyikan": tugas antrean masih aktif dan dibuat SESUDAH log
    // ekstensi itu, atau sedang menunggu login. Dalam kasus itu status antrean dipertahankan.
    const newerActiveJob = !!base && ACTIVE_QUEUE_STATUSES.has(String(base.status)) && (awaitingLoginActive || timeOf(queue.get(approvalId)) > timeOf(ext));
    // `as const` mengunci nilai literal "extension_apply" (bukan tipe `string` umum) agar cocok dengan tipe job_type.
    const extType = base?.job_type === "extension_apply" ? { job_type: "extension_apply" as const } : {};
    // Ada tugas aktif yang lebih baru:
    if (newerActiveJob) {
      // Pertahankan status antrean (dari `base`), tetapi fakta log ekstensi ditumpuk di atasnya.
      out[approvalId] = { ...base, ...facts };
    // Tidak ada baris dasar dan log menunggu login:
    } else if (!base && facts.log_status === "awaiting_login") {
      // Hanya log ekstensi yang menunggu login, tanpa tugas antrean: dianggap masih berjalan (processing).
      out[approvalId] = { ...facts, status: "processing", error_message: null };
    // Kasus lain:
    } else {
      // Kasus umum: ekstensi melapor sesudah selesai, jadi status dibuat `completed`.
      out[approvalId] = { ...facts, ...extType, status: "completed", error_message: null };
    }
  }
  // Kembalikan peta lengkap.
  return out;
}

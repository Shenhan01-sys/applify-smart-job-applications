/*
 * =====================================================================================================
 * dashboardStats.ts : hitungan status lamaran, aturan "terkirim", dan daftar aktivitas untuk Beranda
 * =====================================================================================================
 *
 * PERAN FILE
 * Semua angka dan daftar yang tampil di Beranda (Dashboard) dan papan "Lamaran Saya" dihitung dari baris tabel
 * `ai_applications` lewat fungsi murni di file ini. Intinya ada tiga: (1) mengelompokkan lamaran per status
 * (groupByStatus), (2) satu aturan tunggal untuk "lamaran sudah terkirim" (isApplicationSent), dan (3) membentuk
 * ringkasan angka serta daftar aktivitas terbaru. Karena Beranda dan papan memakai fungsi yang SAMA, angka keduanya
 * tidak mungkin berbeda (alasan ini juga ditulis di komentar lama di bawah).
 * Komentar lama berbahasa Inggris dan tetap dipertahankan; komentar baru berbahasa Indonesia.
 *
 * POSISI DI ALUR APPLIFY
 *   Data mentah: src/routes/dashboard.tsx dan src/routes/applications.tsx memuat baris ai_applications (join jobs) dari
 *   Supabase. Lalu:
 *     - src/routes/dashboard.tsx      : summarizeApplications, recentActivity, relativeTime;
 *     - src/routes/applications.tsx   : groupByStatus (kolom papan), isApplicationSent, applicationSentNote, summarizeApplications;
 *     - src/components/QueuePanel.tsx : relativeTime;
 *     - src/lib/needsCheck.ts         : groupByStatus dan tipe DashStatus;
 *     - src/services/checklistService.ts : summarizeApplications (checklist onboarding).
 *   File ini memanggil satu hal saja: STATUS_TERM dari src/lib/statusVocabulary.ts (kamus kata status).
 *   Tes: tests/dashboardStats.test.ts, juga tests/statusVocabulary.test.ts, tests/followUp.test.ts, tests/needsCheck.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 *   - groupByStatus          ~ $applications->groupBy('status') pada Collection Laravel.
 *   - summarizeApplications  ~ SELECT status, COUNT(*) FROM ai_applications GROUP BY status, hanya saja dihitung di
 *                              browser dari baris yang sudah diambil.
 *   - recentActivity         ~ ORDER BY COALESCE(submitted_at, created_at) DESC LIMIT 6, dengan fallback judul.
 *   - isApplicationSent      ~ sebuah scope/accessor tunggal di model (misal scopeSent), dipakai di mana-mana.
 *
 * DAFTAR ISI
 *   - APPLICATION_STATUS_VALUES, DashStatus : enam status lamaran dan tipenya.
 *   - DashApplication, DashStats            : bentuk baris masukan dan hasil ringkasan.
 *   - STATUS_LABEL                          : status -> teks tampilan.
 *   - isStatus                              : penjaga tipe (status valid atau bukan).
 *   - groupByStatus                         : satu kolom per status.
 *   - SENT_STATUSES, isApplicationSent      : aturan "terkirim".
 *   - daysSince, NOT_SENT_NOTE, applicationSentNote : teks kaki kartu papan.
 *   - summarizeApplications                 : angka ringkasan Beranda.
 *   - ActivityRow, recentActivity           : aktivitas terbaru.
 *   - relativeTime                          : "5 mnt lalu", "3 jam lalu".
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa angka Beranda dan papan Lamaran Saya bisa dijamin sama?
 *   J: Keduanya memakai groupByStatus dan isApplicationSent yang sama; tidak ada hitungan terpisah.
 *   T: Kapan sebuah lamaran dihitung "terkirim"?
 *   J: Status submitted, follow_up, atau responded; status closed hanya bila submitted_at terisi (artinya ditutup
 *      sesudah terkirim). Status draft atau ready TIDAK dihitung walau submitted_at masih terisi sisa lama
 *      (kartu dikembalikan pengguna): status yang menang, bukan tanggal.
 *   T: Kenapa tidak ada angka "lolos ATS"?
 *   J: Menurut komentar lama, sistem tidak bisa tahu apakah ATS menerima CV, jadi angka itu tidak dibuat daripada
 *      menampilkan klaim tanpa bukti.
 *   T: Apa yang terjadi bila status sebuah baris tidak dikenal atau kosong?
 *   J: Baris itu dibuang dari semua kelompok dan hitungan (total tidak menghitungnya).
 */
// Satu-satunya impor: kamus kata status (mis. "Perlu tindak lanjut", "Sudah dibalas") dari src/lib/statusVocabulary.ts,
// dipakai agar kata di Beranda sama dengan kata di halaman lain. Akhiran ".ts" dipakai karena file ini dijalankan
// langsung oleh `node --test` (tanpa bundler dan tanpa alias "@/").
import { STATUS_TERM } from "./statusVocabulary.ts";
/**
 * Counters and activity rows for the Dashboard, computed from `ai_applications` (the table the draft Edge
 * Function, the Applications board and the worker actually write, with a `jobs` join). The older
 * `applications` table is never written by any flow, so the Dashboard does not read it.
 *
 * The system cannot know whether an ATS accepted a CV, so there is no "ATS passed" counter.
 *
 * Plain TypeScript with no imports, so it runs under `node --test` without a bundler.
 */

/**
 * Enam status lamaran di tabel `ai_applications.status`, berurutan seperti kolom papan Lamaran Saya:
 * draft (Draf), ready (Siap dikirim), submitted (Terkirim), follow_up (Perlu tindak lanjut), responded (Sudah dibalas),
 * closed (Ditutup).
 * `as const` membuat array ini "dibekukan" di tingkat tipe: bukan string[] biasa, melainkan tuple baca-saja
 * dengan nilai literal persis ("draft", "ready", ...).
 * Kalau diubah: menambah status baru di sini otomatis menambah kolom di groupByStatus dan tipe DashStatus, tetapi
 * STATUS_LABEL di bawah wajib ikut diisi (compiler akan menandai bila lupa karena tipenya Record<DashStatus, string>).
 */
export const APPLICATION_STATUS_VALUES = ["draft", "ready", "submitted", "follow_up", "responded", "closed"] as const;
// `typeof APPLICATION_STATUS_VALUES` = tipe dari array di atas; `[number]` = "tipe elemen pada indeks angka apa pun".
// Hasilnya union: "draft" | "ready" | "submitted" | "follow_up" | "responded" | "closed". Satu sumber kebenaran:
// tambah nilai di array dan tipenya ikut berubah.
export type DashStatus = (typeof APPLICATION_STATUS_VALUES)[number];

/**
 * Bentuk MINIMAL satu baris lamaran yang dibutuhkan file ini (bukan seluruh kolom ai_applications). Semua field
 * opsional (`?`) dan boleh null supaya data dari database yang tidak lengkap tidak membuat tipe menolak.
 * `jobs` = hasil join ke tabel jobs (padanan with('job') di Eloquent), dipakai untuk judul dan perusahaan.
 */
export interface DashApplication {
  id?: string; // id lamaran (applications.id)
  status?: string | null; // status lamaran, salah satu dari APPLICATION_STATUS_VALUES atau null
  submitted_at?: string | null; // waktu kirim (teks ISO), kosong bila belum dikirim
  created_at?: string | null; // waktu lamaran dibuat (teks ISO)
  jobs?: { title?: string | null; company?: string | null } | null; // data lowongan hasil join ke tabel jobs: judul dan perusahaan
}

/** Angka ringkasan untuk kartu hitungan di Beranda. Hasil summarizeApplications. */
export interface DashStats {
  total: number; // jumlah semua lamaran yang statusnya dikenali
  /** status draft only, the same rows as the "Draf" column of the Lamaran Saya board */
  drafts: number;
  /** status ready only, the same rows as the "Siap dikirim" column of the board */
  ready: number;
  /** isApplicationSent(): submitted, follow_up, responded, or closed after it was submitted */
  sent: number;
  /** submitted and past its follow-up date (status follow_up) */
  followUp: number;
  responded: number; // jumlah lamaran yang sudah dibalas perusahaan (status responded)
}

// Kamus status -> teks tampilan bahasa Indonesia. `Record<DashStatus, string>` memaksa SEMUA enam status punya
// teks (kalau ada yang kurang, TypeScript menolak). Dua entri memakai STATUS_TERM agar kata sama di semua halaman.
// Kalau diubah: mengganti teks di sini tanpa mengubah statusLabels.ts membuat tes kesetaraan gagal (lihat komentar di bawah).
// Same wording as the board columns (lib/statusLabels.ts APPLICATION_STATUS_LABEL); a test keeps them equal.
export const STATUS_LABEL: Record<DashStatus, string> = {
  draft: "Draf", // label kolom draf
  ready: "Siap dikirim", // label kolom siap dikirim
  submitted: "Terkirim", // label lamaran terkirim
  follow_up: STATUS_TERM.followUp, // istilah bersama dari statusVocabulary.ts supaya tulisan sama di seluruh aplikasi
  responded: STATUS_TERM.responded, // istilah bersama untuk status "sudah dibalas"
  closed: "Ditutup", // label lamaran ditutup
};

/**
 * Type guard: true bila `s` salah satu dari enam status resmi. Predikat `s is DashStatus` memberi tahu compiler
 * bahwa di dalam `if (isStatus(x))` nilai x boleh diperlakukan sebagai DashStatus (mis. dipakai sebagai kunci
 * groups[r.status]).
 * Cast `as readonly string[]` diperlukan karena `.includes()` pada tuple literal hanya menerima literal itu sendiri,
 * sedangkan kita ingin mencari string sembarang. `s as string` meyakinkan compiler bahwa argumen string.
 * Kalau diubah: bila selalu mengembalikan true, status asing dari database masuk ke groups[...] yang tidak ada
 * dan `.push` melempar error TypeError.
 */
const isStatus = (s: unknown): s is DashStatus => (APPLICATION_STATUS_VALUES as readonly string[]).includes(s as string);

/*
 * groupByStatus (komentar lama di bawah menjelaskan tujuannya).
 * Parameter: rows = daftar baris (boleh null/undefined); tipe generik T = tipe baris sebenarnya dari pemanggil
 *   (syarat: punya status?: string | null), sehingga hasilnya tetap bertipe baris asli, bukan DashApplication.
 * Nilai kembali: objek dengan enam kunci (draft, ready, ...), masing-masing berisi array baris. Selalu ada keenam
 *   kunci walau kosong, jadi pemanggil tidak perlu cek "kunci ada atau tidak".
 * Langkah: (1) buat objek { draft: [], ready: [], ... } lewat Object.fromEntries + map; (2) tiap baris yang statusnya
 *   valid dimasukkan ke array kelompoknya; (3) baris tanpa status atau status asing dilewati.
 * Efek samping: tidak ada (baris tidak diubah, hanya dimasukkan ke array baru).
 */
/**
 * One column per status, in APPLICATION_STATUS_VALUES order. The Lamaran Saya board builds its columns with this
 * function and the Dashboard counters are derived from the same grouping, so both screens always agree.
 * Rows with a missing or unknown status are left out.
 */
export function groupByStatus<T extends { status?: string | null }>(rows: ReadonlyArray<T> | null | undefined): Record<DashStatus, T[]> {
  // `.map` mengubah tiap status jadi pasangan [status, []]; Object.fromEntries merakit pasangan itu menjadi objek
  // { draft: [], ready: [], ... }. `[] as T[]` memberi tahu compiler isi array kelak bertipe T; `as Record<...>` di ujung
  // meyakinkan compiler bahwa objek hasilnya punya tepat kunci DashStatus (fromEntries sendiri hanya tahu "kunci string").
  const groups = Object.fromEntries(APPLICATION_STATUS_VALUES.map((s) => [s, [] as T[]])) as Record<DashStatus, T[]>;
  // `rows ?? []` = bila rows null/undefined, perulangan berjalan nol kali (tidak error).
  for (const r of rows ?? []) {
    // `r &&` menyaring baris null; isStatus(r.status) menyaring status kosong/asing; setelah itu r.status bertipe DashStatus.
    if (r && isStatus(r.status)) groups[r.status].push(r);
  }
  // Kembalikan peta lengkap: setiap status punya daftar (kosong bila tidak ada baris).
  return groups;
}

// Kumpulan status yang otomatis berarti "sudah terkirim". `closed` sengaja TIDAK di sini karena butuh cek tambahan
// (lihat isApplicationSent). `ReadonlySet<string>` = Set yang tidak boleh diubah isinya oleh kode lain; `new Set([...])`
// membuat himpunan untuk pencarian cepat `.has()`.
/** Statuses that only exist after the application was sent. */
const SENT_STATUSES: ReadonlySet<string> = new Set(["submitted", "follow_up", "responded"]);

/*
 * isApplicationSent (aturan tunggal "terkirim"; penjelasan lengkap ada di komentar lama di bawah).
 * Parameter: row = baris lamaran (butuh status dan submitted_at saja); boleh null/undefined.
 * Nilai kembali: true bila lamaran dihitung terkirim.
 * Langkah: (1) baris kosong -> false; (2) status submitted/follow_up/responded -> true; (3) status closed -> true hanya
 *   bila submitted_at berupa teks tidak kosong (ditutup sesudah terkirim); (4) status lain (draft, ready, tak dikenal) -> false.
 * Efek samping: tidak ada.
 * Kalau diubah: mengubah fungsi ini mengubah angka "Terkirim" di Beranda, papan, daftar, dan jendela detail sekaligus.
 *   Menambah "ready" ke SENT_STATUSES akan menghitung lamaran yang belum dikirim sebagai terkirim.
 */
/**
 * THE one rule for "terkirim" (sent). The counters, the board card, the list row and the detail window of
 * Lamaran Saya, and the Dashboard all call this, so they cannot disagree.
 *
 * The truth is `ai_applications.status`, which the worker, the extension and the backend only move to
 * `submitted` after a confirmed send (or after the user marked it sent). Things that are NOT a send:
 *  - an approval with status `approved` ("Disetujui"): the user allowed the agent, nothing left yet;
 *  - the agent filling the form and stopping before the submit button: the row stays `ready`;
 *  - a stale `submitted_at` on a `draft` or `ready` row (the user moved the card back): the status wins.
 * `closed` is sent only when the application was submitted before it was closed.
 */
export function isApplicationSent(row: { status?: string | null; submitted_at?: string | null } | null | undefined): boolean {
  // Tanpa baris sama sekali tentu belum terkirim.
  if (!row) return false;
  // `row.status as string`: status bisa null/undefined, tetapi Set<string>.has hanya menerima string. Cast ini aman
  // karena null/undefined tidak ada di himpunan, jadi hasilnya false.
  if (SENT_STATUSES.has(row.status as string)) return true;
  // Closed hanya dihitung terkirim bila ada tanggal kirim berupa teks tidak kosong (setelah trim).
  if (row.status === "closed") return typeof row.submitted_at === "string" && row.submitted_at.trim() !== "";
  // Status lain (draft, ready) berarti belum terkirim.
  return false;
}

/*
 * daysSince : selisih hari penuh antara tanggal `iso` dan `now`.
 * Parameter: iso = teks tanggal ISO (boleh null/kosong); now = waktu acuan (diberikan dari luar agar mudah dites).
 * Nilai kembali: bilangan bulat >= 0, atau null bila tanggal kosong/tidak valid.
 * Langkah: (1) `new Date(iso).getTime()` = milidetik, NaN bila tidak valid; (2) Number.isFinite menolak NaN;
 *   (3) selisih milidetik dibagi 86.400.000 (jumlah milidetik dalam sehari), dibulatkan ke bawah (Math.floor);
 *   (4) Math.max(0, ...) mencegah angka negatif bila tanggal ada di masa depan (jam perangkat tidak cocok).
 */
/** Whole days since `iso`, never negative; null for a missing or invalid date. */
function daysSince(iso: string | null | undefined, now: Date): number | null {
  // Tanpa tanggal, jumlah hari tidak bisa dihitung: kembalikan null.
  if (!iso) return null;
  // Ubah teks ISO menjadi milidetik sejak 1 Januari 1970 (getTime). Teks tidak valid menghasilkan NaN.
  const t = new Date(iso).getTime();
  // NaN bukan angka terhingga, artinya tanggal rusak: kembalikan null.
  if (!Number.isFinite(t)) return null;
  // Selisih milidetik dibagi 86.400.000 (24 x 60 x 60 x 1000 = milidetik dalam sehari), dibulatkan ke bawah. Math.max(0, ...) mencegah hasil negatif bila tanggal ada di masa depan.
  return Math.max(0, Math.floor((now.getTime() - t) / 86400000));
}

// Teks kaki kartu papan untuk lamaran yang belum dikirim. Diekspor agar komponen/tes memakai kata yang sama.
export const NOT_SENT_NOTE = "Belum dikirim";

/**
 * Footer text of a board card. Derived from `isApplicationSent`, not from `submitted_at` alone: a draft with a stale
 * `submitted_at` says "Belum dikirim", and a sent row without a timestamp says "Terkirim" (never "Belum dikirim").
 */
/*
 * applicationSentNote (komentar lama di atasnya menjelaskan tujuannya).
 * Parameter: row = baris lamaran; now = waktu acuan (default: sekarang, `new Date()` dievaluasi tiap panggilan).
 * Nilai kembali, urut: "Belum dikirim" bila bukan terkirim; "Terkirim (waktu tidak tercatat)" bila terkirim tetapi
 *   submitted_at kosong/rusak; "Terkirim hari ini" bila 0 hari; selain itu "Terkirim N hari lalu".
 * `row?.submitted_at` = optional chaining karena row boleh null (tetapi cabang itu sudah dicegat isApplicationSent).
 * Kalau diubah: bila tidak memakai isApplicationSent dan hanya melihat submitted_at, draf dengan tanggal basi
 *   tampil "Terkirim", padahal belum.
 */
export function applicationSentNote(row: { status?: string | null; submitted_at?: string | null } | null | undefined, now: Date = new Date()): string {
  // Belum terkirim: kembalikan teks "Belum dikirim".
  if (!isApplicationSent(row)) return NOT_SENT_NOTE;
  // Hitung berapa hari sejak submitted_at (`?.` aman bila row null, tetapi di titik ini row pasti ada).
  const days = daysSince(row?.submitted_at, now);
  // Terkirim tetapi tanggalnya kosong atau rusak.
  if (days === null) return "Terkirim (waktu tidak tercatat)";
  // 0 hari: "Terkirim hari ini"; selain itu "Terkirim N hari lalu" (template literal dengan ${days}).
  return days === 0 ? "Terkirim hari ini" : `Terkirim ${days} hari lalu`;
}

/**
 * Menghitung angka ringkasan Beranda dari daftar lamaran.
 *
 * Parameter: rows = baris ai_applications (boleh null/undefined).
 * Nilai kembali: DashStats { total, drafts, ready, sent, followUp, responded }.
 * Langkah: (1) kelompokkan per status (groupByStatus); (2) gabungkan semua kelompok jadi satu array `known`
 *   (baris berstatus tak dikenal otomatis tidak ikut); (3) hitung: total = panjang `known`; drafts/ready/followUp/
 *   responded = panjang kelompoknya; sent = jumlah baris yang lolos isApplicationSent.
 * Catatan: `sent` BUKAN sama dengan jumlah kelompok submitted, karena ikut menghitung follow_up, responded, dan
 *   closed-yang-pernah-terkirim, sehingga `sent` dapat lebih besar dari followUp + responded.
 * `flatMap` = map lalu meratakan satu tingkat (array-of-array jadi satu array).
 * Efek samping: tidak ada.
 * Kalau diubah: mengganti `known` dengan `rows` membuat baris berstatus asing ikut dihitung di total.
 */
export function summarizeApplications(rows: ReadonlyArray<DashApplication> | null | undefined): DashStats {
  // Kelompokkan semua baris per status lebih dulu.
  const g = groupByStatus(rows);
  // flatMap = map lalu ratakan: gabungkan semua kelompok status yang dikenali menjadi satu array. Baris dengan status tak dikenal tidak ikut.
  const known = APPLICATION_STATUS_VALUES.flatMap((s) => g[s]);
  // Susun objek hasil ringkasan.
  return {
    total: known.length, // jumlah semua baris yang statusnya dikenali
    drafts: g.draft.length, // banyaknya baris berstatus draft
    ready: g.ready.length, // banyaknya baris berstatus ready
    sent: known.filter((r) => isApplicationSent(r)).length, // banyaknya baris yang terhitung terkirim menurut isApplicationSent()
    followUp: g.follow_up.length, // banyaknya baris berstatus follow_up
    responded: g.responded.length, // banyaknya baris berstatus responded
  };
}

/** Satu baris daftar "Aktivitas terbaru" di Beranda: judul, perusahaan, status, teks status, dan waktu kejadian. */
export interface ActivityRow {
  id: string; // id lamaran (atau "row-<nomor>" bila kosong)
  title: string; // judul lowongan
  company: string; // nama perusahaan
  status: DashStatus; // status lamaran
  label: string; // label status dalam bahasa Indonesia
  /** when it happened: the submission time, else the creation time */
  at: string | undefined;
}

/*
 * recentActivity (komentar lama di bawah menjelaskan tujuannya singkat).
 * Parameter: rows = baris lamaran (boleh null); limit = jumlah maksimum baris (bawaan 6).
 * Nilai kembali: array ActivityRow, terbaru dulu.
 * Langkah: (1) `rows ?? []` agar null aman; (2) filter: buang baris null dan yang statusnya tak dikenal; (3) map ke
 *   ActivityRow: id (cadangan `row-<indeks>` bila id kosong), judul (cadangan "Lowongan tidak tersedia" bila join jobs
 *   hilang), perusahaan, status, teks status dari STATUS_LABEL, waktu `at`; (4) urutkan menurun menurut `at`;
 *   (5) potong sampai `limit`.
 * Waktu `at` = submitted_at, kalau kosong created_at. Operator `||` (bukan `??`) dipakai supaya string kosong pun
 *   dianggap tidak ada; ini mirip COALESCE tetapi juga menolak "". Baris tanpa waktu sama sekali jatuh ke bawah.
 * Pengurutan: `b.at.localeCompare(a.at)` = membandingkan teks tanggal ISO; teks ISO ("2026-12-01T...") terurut
 *   sama dengan urutan waktu karena formatnya tetap, jadi tidak perlu diubah ke Date. Urutan b lawan a (bukan a lawan b)
 *   membuat hasil menurun (terbaru di atas). Ini mengandaikan semua tanggal berformat ISO yang sama; format zona
 *   waktu berbeda bisa salah urut (dugaan dari cara kerja perbandingan teks).
 * Catatan TypeScript: `(r): r is DashApplication & { status: DashStatus }` = type predicate; setelah filter, compiler
 *   tahu `status` pasti DashStatus (bukan null/string biasa), sehingga STATUS_LABEL[r.status] aman.
 * Efek samping: tidak ada (.filter/.map membuat array baru, jadi .sort tidak mengubah `rows`).
 * Kalau diubah: mengganti `(b.at ?? "").localeCompare(a.at ?? "")` menjadi `a` lawan `b` membalik urutan (terlama dulu).
 */
/** Newest first, at most `limit`, with a readable title even when the job row is missing. */
export function recentActivity(rows: ReadonlyArray<DashApplication> | null | undefined, limit = 6): ActivityRow[] {
  // stamp = fungsi kecil: waktu yang dipakai untuk mengurutkan = submitted_at, kalau kosong created_at, kalau kosong string kosong.
  const stamp = (r: DashApplication) => r.submitted_at || r.created_at || "";
  // Mulai dari rows (atau array kosong bila null), lalu rantai tiga langkah: filter, map, sort, slice.
  return (rows ?? [])
    .filter((r): r is DashApplication & { status: DashStatus } => !!r && isStatus(r.status)) // buang baris null atau berstatus tak dikenal; `r is ...` (type guard) memberi tahu TypeScript bahwa status pasti DashStatus
    .map((r, i) => ({ // ubah tiap baris menjadi ActivityRow; i = nomor urut cadangan untuk id
      id: r.id ?? `row-${i}`, // id lamaran; bila tidak ada dipakai "row-<nomor>"
      title: r.jobs?.title?.trim() || "Lowongan tidak tersedia", // judul lowongan setelah trim; bila kosong "Lowongan tidak tersedia"
      company: r.jobs?.company?.trim() || "", // nama perusahaan setelah trim; bila kosong string kosong
      status: r.status, // status apa adanya
      label: STATUS_LABEL[r.status], // teks status bahasa Indonesia dari STATUS_LABEL
      at: stamp(r) || undefined, // waktu kejadian; string kosong dijadikan undefined
    }))
    .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")) // urutkan terbaru dulu: bandingkan waktu ISO sebagai teks (format ISO bisa diurut alfabet), b dibanding a berarti menurun
    .slice(0, limit); // ambil sebanyak `limit` teratas (bawaan 6)
}

/*
 * relativeTime : mengubah tanggal menjadi teks relatif singkat.
 * Parameter: iso = teks tanggal ISO (boleh null/kosong); now = waktu acuan (bawaan sekarang).
 * Nilai kembali: "" (tanggal kosong/tidak valid), "baru saja" (< 1 menit), "N mnt lalu" (< 60 menit),
 *   "N jam lalu" (< 24 jam), atau "N hari lalu".
 * Langkah: hitung selisih menit (dibagi 60.000 ms, dibulatkan ke bawah), lalu bandingkan berjenjang dari menit,
 *   jam (menit / 60), ke hari (jam / 24). Tanggal di masa depan menghasilkan menit negatif sehingga tampil "baru saja".
 * Kalau diubah: mengganti 60000 dengan 1000 membuat satuan menjadi detik sehingga semua teks salah skala.
 */
/** "baru saja", "5 mnt lalu", "3 jam lalu", "2 hari lalu"; empty for a missing or invalid date. */
export function relativeTime(iso: string | null | undefined, now: Date = new Date()): string {
  // Tanpa waktu: kembalikan string kosong.
  if (!iso) return "";
  // Ubah teks ISO menjadi milidetik.
  const t = new Date(iso).getTime();
  // Waktu rusak (NaN): kembalikan string kosong.
  if (!Number.isFinite(t)) return "";
  // Selisih menit = (sekarang dikurangi waktu) dibagi 60.000 milidetik, dibulatkan ke bawah.
  const minutes = Math.floor((now.getTime() - t) / 60000);
  // Kurang dari 1 menit: "baru saja".
  if (minutes < 1) return "baru saja";
  // Kurang dari 60 menit: "N mnt lalu".
  if (minutes < 60) return `${minutes} mnt lalu`;
  // Selebihnya hitung jam = menit dibagi 60, dibulatkan ke bawah.
  const hours = Math.floor(minutes / 60);
  // Kurang dari 24 jam: "N jam lalu".
  if (hours < 24) return `${hours} jam lalu`;
  // Selebihnya hitung hari = jam dibagi 24: "N hari lalu".
  return `${Math.floor(hours / 24)} hari lalu`;
}

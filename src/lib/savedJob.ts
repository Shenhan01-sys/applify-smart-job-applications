/*
 * ===========================================================================
 * savedJob.ts : menyusun baris tabel `saved_jobs` untuk tombol simpan (bookmark)
 * ===========================================================================
 *
 * PERAN FILE
 * Saat pengguna menekan ikon simpan di kartu lowongan, aplikasi harus INSERT satu baris ke tabel `saved_jobs`. Tabel itu
 * punya kolom wajib (NOT NULL) dan satu aturan CHECK, jadi baris tidak boleh asal dibuat dari data lowongan. File ini
 * mengubah data kartu lowongan menjadi baris yang pasti diterima database, dengan nilai pengganti bila datanya kosong.
 * Fungsinya murni (tanpa jaringan), diuji lewat tests/savedJob.test.ts.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil src/routes/jobs.tsx (fungsi toggle simpan): `supabase.from("saved_jobs").insert(buildSavedJobRow(user.id,
 *     job))`. Penghapusan (unsave) tidak lewat file ini.
 *   - Memakai platformLabel dari src/lib/platforms.ts (nama platform yang rapi, mis. JobStreet) dan salaryText dari
 *     src/lib/jobDetail.ts (teks gaji).
 *
 * ANALOGI LARAVEL/MYSQL
 * buildSavedJobRow = menyiapkan array untuk SavedJob::create([...]) di Laravel, yaitu "mass assignment" dengan data yang
 * sudah dibersihkan. Aturan NOT NULL dan CHECK di tabel mirip aturan di migration:
 * `$table->string('company_name')` tanpa ->nullable(), dan `$table->enum('job_type', [...])`. Kalau data tidak lolos,
 * MySQL/Postgres menolak INSERT dengan galat.
 *
 * DAFTAR ISI
 *   SAVED_JOB_UNKNOWN : teks pengganti "Tidak diketahui"
 *   SavedJobSource    : bentuk data lowongan yang dibaca (semua field `unknown`)
 *   SavedJobRow       : bentuk baris yang dikirim ke database
 *   JOB_TYPE_CHECK    : kamus tipe pekerjaan -> nilai yang diterima CHECK
 *   text, required, optional : pembersih teks
 *   savedJobType      : tipe pekerjaan yang lolos CHECK, atau null
 *   savedJobPlatform  : nama platform untuk kolom platform
 *   buildSavedJobRow  : fungsi utama
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa tidak insert saja user_id dan job_id?
 * J: Tabel saved_jobs di production punya tiga kolom NOT NULL tanpa nilai bawaan (company_name, role_title, platform),
 *    sehingga insert dua kolom itu ditolak database. File ini mengisi kolom-kolom tersebut dari data kartu.
 * T: Apa yang terjadi bila tipe lowongan "freelance"?
 * J: CHECK pada job_type hanya menerima Full-time, Part-time, Contract, Internship. Tipe lain diubah menjadi null (kolom
 *    boleh kosong), karena lebih baik kolomnya kosong daripada seluruh simpanan ditolak.
 * T: Kenapa semua field di SavedJobSource bertipe unknown?
 * J: Data lowongan berasal dari banyak sumber dan bisa berisi nilai tak terduga. Dengan unknown, setiap nilai wajib
 *    dicek tipenya dulu sebelum dipakai, sehingga bentuk yang rusak tidak membuat aplikasi galat.
 */

/**
 * Baris `saved_jobs` untuk tombol simpan (bookmark) di halaman Lowongan.
 *
 * Tabel `saved_jobs` di production tidak hanya menyimpan pasangan (user_id, job_id). Tiga kolomnya NOT NULL
 * tanpa nilai bawaan (company_name, role_title, platform), dan kolom job_type punya CHECK yang hanya menerima
 * 'Full-time', 'Part-time', 'Contract', atau 'Internship' (huruf besar di awal). Insert yang hanya berisi
 * user_id dan job_id ditolak database, dan nilai jobs.type seperti "full-time" atau "freelance" juga akan
 * ditolak. Berkas ini mengisi kolom-kolom itu dari baris lowongan yang sudah ada di kartu.
 *
 * Kolom is_blind, is_golden_window, notes, dan saved_at sengaja tidak dikirim: nilai bawaan database yang
 * berlaku. Kolom `requirements` bertipe text[], jadi hanya string yang diteruskan.
 *
 * TypeScript murni, supaya jalan di bawah `node --test`.
 */

// Import dengan ekstensi ".ts" ditulis eksplisit agar file ini bisa dijalankan langsung oleh `node --test` (Node tidak
// menebak ekstensi seperti bundler). Vite/TypeScript di aplikasi tetap mengerti.
// platformLabel (lib/platforms.ts): mengubah id sumber lowongan ("jobstreet") menjadi label tampilan ("JobStreet").
import { platformLabel } from "./platforms.ts";
// salaryText (lib/jobDetail.ts): mengubah kolom gaji (salary_min, salary_max, ...) menjadi teks seperti "Rp 5-7 jt / bulan",
// atau null bila lowongan tidak mencantumkan gaji.
import { salaryText } from "./jobDetail.ts";

// SAVED_JOB_UNKNOWN = "Tidak diketahui". Kalau diubah: tes memakai konstanta ini, dan teksnya ikut tersimpan sebagai nilai
// kolom NOT NULL (company_name, role_title, platform) saat data lowongan kosong.
/** Pengganti untuk kolom NOT NULL bila lowongan memang tidak membawa nilainya. */
export const SAVED_JOB_UNKNOWN = "Tidak diketahui";

// SavedJobSource: semua field bertipe `unknown` dan opsional (`?`): tidak ada jaminan isinya, jadi setiap nilai dicek
// tipenya sebelum dipakai. Nama field mengikuti kolom tabel `jobs`.
/** Bagian baris lowongan yang dibaca; cocok dengan JobData dan dengan baris mentah dari tabel `jobs`. */
export interface SavedJobSource {
  id?: unknown; // id lowongan
  title?: unknown; // judul
  company?: unknown; // nama perusahaan
  platform_source?: unknown; // sumber platform
  external_url?: unknown; // tautan lowongan
  location?: unknown; // lokasi
  type?: unknown; // jenis pekerjaan
  requirements?: unknown; // daftar syarat
  salary_min?: unknown; // gaji minimum
  salary_max?: unknown; // gaji maksimum
  salary_currency?: unknown; // mata uang gaji
  salary_period?: unknown; // periode gaji
}

/**
 * Baris yang dikirim ke tabel `saved_jobs`. Field bertipe `string | null` = kolom boleh kosong (nullable);
 * field `string` = kolom wajib terisi (NOT NULL), jadi pembuatnya (required) tidak boleh menghasilkan kosong.
 * Kolom lain (is_blind, is_golden_window, notes, saved_at) tidak ada di sini karena memakai nilai bawaan database.
 */
export interface SavedJobRow {
  user_id: string; // id pengguna
  job_id: string; // id lowongan
  company_name: string; // nama perusahaan
  role_title: string; // judul posisi
  platform: string; // nama platform
  job_url: string | null; // tautan lowongan
  salary_range: string | null; // rentang gaji sebagai teks
  location: string | null; // lokasi
  job_type: string | null; // jenis pekerjaan (sesuai batasan database)
  requirements: string[] | null; // daftar syarat
}

// JOB_TYPE_CHECK : kamus (objek) dari tipe pekerjaan huruf kecil di tabel `jobs` ke ejaan persis yang diminta CHECK di
// `saved_jobs` (huruf besar di awal). `Record<string, string>` = objek dengan kunci dan nilai string.
// Kalau diubah: nilai di kanan WAJIB sama dengan daftar di CHECK database; salah ketik berarti INSERT ditolak.
/** Nilai job_type yang diterima CHECK `saved_jobs_job_type_check`, dengan kunci jobs.type huruf kecil. */
const JOB_TYPE_CHECK: Record<string, string> = {
  "full-time": "Full-time", // nilai yang diterima database untuk full-time
  "part-time": "Part-time", // nilai yang diterima database untuk part-time
  contract: "Contract", // nilai yang diterima database untuk kontrak
  internship: "Internship", // nilai yang diterima database untuk magang
};

/*
 * text : pembersih dasar. Bila value string, kembalikan versi trim (spasi tepi dibuang); selain itu "". Dengan begitu
 * angka, null, objek, dan undefined semuanya menjadi "" dan tidak pernah membuat galat. Padanan PHP:
 * is_string($v) ? trim($v) : ''. Dipakai oleh required, optional, savedJobType, dan savedJobPlatform.
 */
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""; // teks tanpa spasi tepi, selain teks menjadi kosong
}

/*
 * required : untuk kolom NOT NULL. `text(value) || SAVED_JOB_UNKNOWN` = bila hasil text kosong (string kosong dianggap
 * salah di JavaScript) pakai "Tidak diketahui". Hasilnya tidak pernah kosong atau null, jadi database tidak menolak.
 */
/** Teks tidak kosong atau pengganti. Dipakai untuk kolom NOT NULL, supaya tidak pernah null atau kosong. */
function required(value: unknown): string {
  return text(value) || SAVED_JOB_UNKNOWN; // teks wajib: bila kosong pakai Tidak diketahui
}

/*
 * optional : untuk kolom yang boleh kosong. Teks kosong menjadi null (bukan string kosong), supaya database menyimpan
 * NULL yang sebenarnya.
 */
/** Teks tidak kosong atau null. Dipakai untuk kolom yang boleh kosong. */
function optional(value: unknown): string | null {
  return text(value) || null; // teks opsional: bila kosong menjadi null
}

/*
 * savedJobType
 * Parameter: type = nilai jobs.type (unknown). Nilai kembali: "Full-time", "Part-time", "Contract", "Internship", atau null.
 * Langkah: (1) text() membersihkan; (2) toLowerCase; (3) replace(/[\s_]+/g, "-") mengganti satu atau lebih spasi atau garis
 *   bawah berurutan menjadi satu tanda hubung ([\s_] = karakter spasi apa pun atau "_", `+` = satu atau lebih, `g` =
 *   ganti semua kemunculan), jadi "Full Time", "full_time" dan "full-time" sama-sama menjadi "full-time"; (4) cari di
 *   JOB_TYPE_CHECK. `?? null` = bila kunci tidak ditemukan (undefined), kembalikan null.
 * Efek samping: tidak ada.
 * Kalau diubah: bila null diganti nilai bawaan seperti "Full-time", lowongan freelance tersimpan salah label; bila nilai
 *   di luar daftar dikirim apa adanya, CHECK database menolak seluruh simpanan.
 */
/**
 * Nilai job_type yang lolos CHECK, atau null bila tipe lowongan di luar empat nilai itu (misalnya "freelance"),
 * karena kolomnya boleh kosong dan lebih baik kosong daripada membuat seluruh simpanan ditolak.
 */
export function savedJobType(type: unknown): string | null {
  const key = text(type).toLowerCase().replace(/[\s_]+/g, "-"); // kunci huruf kecil dengan tanda hubung
  return JOB_TYPE_CHECK[key] ?? null; // nilai yang cocok, null bila tidak dikenal
}

/*
 * savedJobPlatform
 * Parameter: source = jobs.platform_source (unknown), misalnya "jobstreet". Nilai kembali: label tampilan lewat
 * platformLabel ("JobStreet"), atau "Tidak diketahui" bila sumbernya kosong. Kolom platform NOT NULL, jadi tidak boleh null.
 * Efek samping: tidak ada.
 */
/** Nama sumber untuk kolom platform: label tampilan (JobStreet), atau pengganti bila sumbernya tidak ada. */
export function savedJobPlatform(source: unknown): string {
  const raw = text(source); // sumber tanpa spasi tepi
  return raw ? platformLabel(raw) : SAVED_JOB_UNKNOWN; // label platform, atau Tidak diketahui
}

/*
 * buildSavedJobRow : fungsi utama.
 * Tujuan: menyusun objek yang siap di-INSERT ke `saved_jobs` dari data satu kartu lowongan.
 * Parameter: userId = id pengguna login (auth.users.id); job = data lowongan (SavedJobSource); jobId = id lowongan,
 *   bawaan `String(job.id ?? "")` (parameter bawaan boleh memakai parameter sebelumnya; `?? ""` = bila job.id kosong
 *   pakai string kosong, lalu String() memastikan tipe string).
 * Nilai kembali: SavedJobRow.
 * Langkah:
 *   1. requirements: bila job.requirements array (Array.isArray), saring hanya elemen string yang tidak kosong
 *      (`(r): r is string =>` = type guard: bila true, TypeScript menganggap r bertipe string), lalu trim tiap elemen;
 *      bila bukan array, [] (kosong).
 *   2. Susun objek: kolom wajib lewat required(); kolom opsional lewat optional(); salary_range dari salaryText(job);
 *      job_type lewat savedJobType; requirements dikirim hanya bila ada isinya, kalau tidak null (kolomnya text[]).
 * Efek samping: tidak ada (fungsi murni); INSERT-nya dilakukan pemanggil di routes/jobs.tsx.
 * Kalau diubah: mengirim requirements berupa array kosong [] bukan null mengubah data yang tersimpan (array kosong vs NULL).
 *   Menghapus required() dari company_name atau role_title membuat lowongan tanpa nama perusahaan gagal disimpan (NOT NULL).
 */
/** Baris yang dimasukkan ke `saved_jobs` saat pengguna menyimpan lowongan. */
export function buildSavedJobRow(userId: string, job: SavedJobSource, jobId: string = String(job.id ?? "")): SavedJobRow {
  const requirements = Array.isArray(job.requirements) // ambil hanya syarat berupa teks tidak kosong
    ? job.requirements.filter((r): r is string => typeof r === "string" && r.trim() !== "").map((r) => r.trim()) // rapikan tiap syarat
    : []; // bukan array: kosong
  return { // baris siap disimpan
    user_id: userId, // pemilik baris
    job_id: jobId, // lowongan asal
    company_name: required(job.company), // perusahaan (wajib)
    role_title: required(job.title), // posisi (wajib)
    platform: savedJobPlatform(job.platform_source), // nama platform
    job_url: optional(job.external_url), // tautan lowongan (opsional)
    salary_range: salaryText(job), // rentang gaji sebagai teks
    location: optional(job.location), // lokasi (opsional)
    job_type: savedJobType(job.type), // jenis pekerjaan (null bila tidak cocok batasan)
    requirements: requirements.length > 0 ? requirements : null, // null bila daftar syarat kosong
  };
}

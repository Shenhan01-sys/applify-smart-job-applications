/*
 * =====================================================================================================
 * applicationAttempts.ts : membagi log percobaan agen ke LAMARAN yang tepat (bukan ke lowongan mentah)
 * =====================================================================================================
 *
 * PERAN FILE
 * Tabel `application_logs` di Postgres mencatat setiap percobaan worker mengisi formulir lowongan. Baris log itu
 * hanya membawa `job_id` (id lowongan), tidak membawa id lamaran (kolom application_id di baris itu kosong, lihat
 * komentar di src/services/formGapService.ts). Padahal satu lowongan bisa punya beberapa lamaran: diajukan ulang,
 * ditutup, lalu dibuat draf baru. Kalau log dipasang ke kartu hanya lewat job_id, kartu lamaran lama ikut
 * menampilkan bukti pengiriman milik lamaran yang lebih baru. File ini memisahkannya memakai jendela waktu:
 * sebuah percobaan dianggap milik sebuah lamaran bila waktunya jatuh di antara "lamaran ini dibuat" sampai
 * "lamaran berikutnya untuk lowongan yang sama dibuat".
 * Semua fungsi di sini MURNI: tidak memanggil Supabase, tidak memakai React, tidak mengubah argumen. Input yang sama
 * selalu memberi hasil yang sama, jadi gampang dites.
 *
 * POSISI DI ALUR APPLIFY
 *   1. src/services/formGapService.ts (getApplyState) menjalankan satu query ke `application_logs`, lalu memanggil
 *      groupLogRowsByJob() di file ini untuk mengelompokkan baris per job_id (hasilnya `rowsByJob`).
 *   2. src/routes/applications.tsx menyimpan hasil itu di state `logRowsByJob`, lalu memanggil
 *      attemptsForApplications() di dalam useMemo untuk mendapat `perApplication[app.id]` (percobaan + fakta per kartu).
 *   3. Di dalam, file ini meminjam dua fungsi dari file lain:
 *        - attemptsByJob()  di src/lib/formGaps.ts      : ambil percobaan terbaru dari sekumpulan baris log;
 *        - agentFactsByJob() di src/lib/agentEvidence.ts : ambil fakta (hasil kirim, isian terisi, screenshot).
 *   Tes: tests/statusActions.test.ts (bagian attemptsForApplications) dan tests/applyOutcome.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Bayangkan tabel `application_logs` tidak punya foreign key ke tabel `applications`, hanya ke `jobs`. Untuk
 * "menyambungkan" keduanya kita pakai rentang waktu, seperti ->whereBetween('created_at', [$mulai, $berikutnya])
 * pada relasi hasMany, tetapi dihitung di sisi aplikasi (PHP/JS), bukan di SQL. Fungsi murni seperti ini mirip
 * helper statis di app/Helpers yang tidak menyentuh database.
 *
 * DAFTAR ISI
 *   - ApplicationLike         : bentuk minimal data lamaran yang dibutuhkan (id, job_id, created_at).
 *   - ApplicationAttempt      : hasil per lamaran ({ attempt?, facts? }).
 *   - isRecord, ms            : dua pembantu kecil (cek objek biasa, ubah teks tanggal jadi milidetik).
 *   - attemptsForApplications : inti file ini, memetakan id lamaran ke percobaan miliknya.
 *   - groupLogRowsByJob       : mengelompokkan baris log per job_id.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa tidak simpan application_id di setiap baris log saja?
 *   J: Itu memang solusi paling bersih, tetapi saat ini kolom tersebut kosong di baris log yang dibaca frontend,
 *      jadi pencocokan lewat job_id plus waktu. Alasan pastinya tidak tercatat di kode; kemungkinan worker mencatat
 *      log berdasarkan lowongan, bukan lamaran. Batas yang diketahui: dua lamaran yang dibuat sebelum percobaan yang
 *      sama tidak bisa dibedakan, percobaan jatuh ke lamaran yang paling baru.
 *   T: Apa yang terjadi bila tanggal dibuat sebuah lamaran tidak terbaca?
 *   J: Lamaran itu dilewati (tidak ada isian di hasil), sehingga kartunya tidak menampilkan hasil agen sama sekali.
 *      Sengaja: lebih baik kosong daripada menampilkan bukti milik lamaran lain.
 *   T: Apa yang berubah kalau batas `t < end` diganti `t <= end`?
 *   J: Percobaan yang waktunya persis sama dengan pembuatan lamaran berikutnya ikut masuk ke lamaran lama juga,
 *      sehingga dua lamaran bisa berbagi satu percobaan.
 */

// Impor dari file tetangga di src/lib. Akhiran ".ts" ditulis lengkap (bukan alias "@/lib/..." seperti di komponen)
// kemungkinan karena file ini dijalankan langsung oleh test runner Node (`node --test`, lihat script "test" di
// package.json) yang tidak mengenal alias "@/" dan butuh nama file utuh. Itu dugaan dari pola impor di file ini.
// agentFactsByJob = fungsi yang membaca baris log mentah lalu menghasilkan "fakta" percobaan terbaru per lowongan.
// `type AgentLogFacts` = impor khusus tipe TypeScript (hilang saat dikompilasi), hanya untuk anotasi.
import { agentFactsByJob, type AgentLogFacts } from "./agentEvidence.ts";
// attemptsByJob = mengambil percobaan terbaru (status, waktu, alasan, jumlah isian) per lowongan dari baris log.
// `type ApplyAttempt` = bentuk data satu percobaan itu.
import { attemptsByJob, type ApplyAttempt } from "./formGaps.ts";

/**
 * Percobaan agen per LAMARAN, bukan per lowongan.
 *
 * Log percobaan (application_logs) hanya membawa job_id. Satu lowongan bisa punya beberapa lamaran (diajukan ulang,
 * ditutup, diganti), dan percobaan terbaru milik lowongan itu bisa berasal dari lamaran yang lain. Contoh nyata
 * (audit Gemini 26 November 2026): kartu Datadog yang Ditutup (dibuat 20 November) menampilkan "Bukti pengiriman" dari
 * percobaan 25 November milik lamaran Datadog yang lain. Satu percobaan milik sebuah lamaran bila waktunya jatuh dalam
 * jendela [dibuat, lamaran berikutnya untuk lowongan yang sama dibuat). Lamaran paling baru untuk lowongan itu
 * mendapat semua percobaan sesudah dibuat.
 *
 * Fungsi murni tanpa React dan tanpa Supabase.
 */

/**
 * Bentuk MINIMAL sebuah lamaran yang dibutuhkan fungsi di bawah. Sengaja bukan tipe lengkap lamaran (AIApplicationData),
 * supaya fungsi ini tidak bergantung pada banyak field lain dan mudah dites dengan objek kecil.
 * `interface` di TypeScript hanya "kontrak bentuk data" saat kompilasi, tidak ada di JavaScript hasil build
 * (mirip docblock @property di model Laravel, tetapi dicek compiler).
 * - id         : id lamaran (kunci hasil).
 * - job_id     : id lowongan, penghubung ke baris log.
 * - created_at : waktu lamaran dibuat. Bertipe `unknown` (bukan string) karena data dari database tidak dijamin
 *                bentuknya; fungsi `ms` di bawah yang memastikan.
 */
export interface ApplicationLike {
  id: string; // id lamaran
  job_id: string; // id lowongan (jobs.id)
  created_at?: unknown; // waktu lamaran dibuat (tipe belum diperiksa)
}

/**
 * Hasil untuk satu lamaran. Tanda `?` berarti field boleh tidak ada.
 * - attempt : percobaan terbaru (status, waktu, alasan, jumlah isian terisi, dll.) dari formGaps.ts.
 * - facts   : fakta percobaan terbaru (hasil cek kirim, frasa konfirmasi, isian wajib tersisa, dll.) dari agentEvidence.ts.
 * Keduanya bisa tidak ada bila log di jendela waktu lamaran itu tidak memuatnya.
 */
export interface ApplicationAttempt {
  attempt?: ApplyAttempt; // percobaan hasil perhitungan formGaps.ts
  facts?: AgentLogFacts; // fakta log agen dari agentEvidence.ts
}

/**
 * Type guard (penjaga tipe): mengembalikan true bila `v` adalah objek biasa (bukan null, bukan array).
 * Bagian `v is Record<string, unknown>` memberi tahu compiler bahwa di cabang `if (isRecord(x))` nilai x boleh
 * diperlakukan sebagai objek dengan kunci string. Ini perlu karena `typeof [] === "object"` dan
 * `typeof null === "object"` di JavaScript, jadi cek `typeof` saja tidak cukup.
 * Kalau diubah: bila cek `!Array.isArray(v)` dihapus, array ikut dianggap objek dan baris log yang rusak bisa lolos.
 */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Mengubah nilai tanggal (teks ISO seperti "2026-11-20T10:00:00Z") menjadi milidetik sejak 1 Januari 1970,
 * supaya bisa dibandingkan dengan < dan >=. Mengembalikan NaN (Not a Number) bila bukan teks atau teks bukan tanggal valid.
 * Perhatikan: NaN tidak sama dengan apa pun, termasuk dirinya sendiri, jadi pemanggil wajib memakai Number.isNaN().
 */
const ms = (v: unknown): number => (typeof v === "string" ? Date.parse(v) : NaN);

/**
 * Inti file ini: memetakan id lamaran ke percobaan agen miliknya.
 *
 * Parameter:
 *   - applications : daftar lamaran pengguna (id, job_id, created_at). Boleh null/undefined.
 *   - rowsByJob    : baris log mentah per job_id (hasil groupLogRowsByJob). Boleh null/undefined.
 * Nilai kembali: objek berkunci id lamaran, nilainya { attempt?, facts? }. Lamaran yang tidak punya percobaan
 *   di jendelanya TIDAK muncul sebagai kunci sama sekali.
 *
 * Langkah kerja:
 *   1. Jaga-jaga: bila input bukan array/null, kembalikan objek kosong.
 *   2. Lewat pertama: untuk tiap job_id, kumpulkan semua waktu pembuatan lamarannya (peta createdByJob).
 *   3. Lewat kedua, per lamaran: tentukan jendela [start, end), dengan start = waktu lamaran ini dibuat dan
 *      end = waktu pembuatan lamaran BERIKUTNYA untuk lowongan yang sama (atau tak hingga bila ini yang terbaru).
 *   4. Saring baris log lowongan itu: hanya yang created_at-nya jatuh di jendela.
 *   5. Dari baris yang lolos, ambil percobaan terbaru (attemptsByJob) dan fakta terbaru (agentFactsByJob).
 *   6. Simpan ke hasil bila ada salah satunya.
 *
 * Kasus tepi: lamaran tanpa id/job_id string atau tanpa tanggal terbaca dilewati; jendela kosong dilewati.
 * Efek samping: tidak ada (fungsi murni; `out` hanya objek lokal).
 * Kalau diubah: mengganti `Math.min(...laterStarts)` dengan nilai lain mengubah batas jendela; menghapus
 *   baris `if (rows.length === 0) continue` akan memanggil attemptsByJob dengan daftar kosong (hasilnya tetap
 *   kosong, jadi aman tetapi boros).
 */
/**
 * Percobaan terbaru dan faktanya untuk setiap lamaran. Lamaran tanpa tanggal dibuat yang terbaca, atau tanpa percobaan
 * di jendelanya, tidak punya isian (kartu tidak menampilkan hasil agen, lebih baik daripada hasil milik lamaran lain).
 */
export function attemptsForApplications(
  applications: readonly ApplicationLike[] | null | undefined, // daftar lamaran pengguna
  rowsByJob: Record<string, readonly unknown[]> | null | undefined, // baris log dikelompokkan per id lowongan
): Record<string, ApplicationAttempt> { // hasil: peta id lamaran ke percobaannya
  // Wadah hasil. Record<string, X> = objek yang kuncinya string bebas dan nilainya bertipe X (seperti array asosiatif PHP).
  const out: Record<string, ApplicationAttempt> = {};
  // Langkah 1: input tidak valid -> hasil kosong (bukan error), supaya layar tetap tampil tanpa bukti agen.
  // Array.isArray(...) sekaligus menolak null/undefined.
  if (!Array.isArray(applications) || !rowsByJob) return out;

  // Langkah 2: peta job_id -> daftar waktu pembuatan (milidetik) semua lamaran milik lowongan itu.
  // Map = struktur kunci-nilai bawaan JavaScript (mirip array asosiatif, tetapi kunci boleh tipe apa saja).
  const createdByJob = new Map<string, number[]>();
  // Telusuri tiap lamaran.
  for (const app of applications) {
    // `app?.created_at` = optional chaining: bila app null/undefined, hasilnya undefined (bukan error).
    const t = ms(app?.created_at);
    // Lewati data cacat (tanpa job_id berupa teks, atau waktu tidak valid).
    if (!app || typeof app.job_id !== "string" || Number.isNaN(t)) continue;
    // `?? []` = nullish coalescing: pakai array kosong baru bila Map belum punya daftar untuk job_id ini.
    const list = createdByJob.get(app.job_id) ?? [];
    // Tambahkan waktu pembuatan lamaran ini.
    list.push(t);
    // Simpan daftar kembali ke Map.
    createdByJob.set(app.job_id, list);
  }

  // Langkah 3 sampai 6: hitung jendela waktu tiap lamaran dan ambil percobaan di dalamnya.
  for (const app of applications) {
    // Lewati lamaran cacat (tanpa id atau job_id berupa teks).
    if (!app || typeof app.id !== "string" || typeof app.job_id !== "string") continue;
    // Awal jendela waktu lamaran ini (milidetik).
    const start = ms(app.created_at);
    // Waktu tidak valid: lewati.
    if (Number.isNaN(start)) continue;
    // Awal jendela lamaran berikutnya untuk lowongan yang sama; Infinity bila ini lamaran terbarunya.
    // Padanan SQL kasar: SELECT MIN(created_at) FROM applications WHERE job_id = ? AND created_at > ?.
    const laterStarts = (createdByJob.get(app.job_id) ?? []).filter((t) => t > start);
    // `Math.min(...laterStarts)` = spread: daftar angka dibongkar jadi argumen terpisah (min(a, b, c)).
    const end = laterStarts.length > 0 ? Math.min(...laterStarts) : Infinity;
    // Saring baris log lowongan ini: hanya yang waktunya start <= t < end. Tanda >= di awal dan < di akhir
    // membuat jendela "setengah terbuka", sehingga satu waktu tidak pernah masuk ke dua lamaran sekaligus.
    const rows = (rowsByJob[app.job_id] ?? []).filter((r) => {
      // Baris log berasal dari database (tipe unknown): pastikan objek dulu sebelum membaca r.created_at.
      if (!isRecord(r)) return false;
      // Waktu log dalam milidetik.
      const t = ms(r.created_at);
      // Log masuk jendela bila waktunya valid, sama atau sesudah awal, dan sebelum akhir.
      return !Number.isNaN(t) && t >= start && t < end;
    });
    // Tidak ada percobaan di jendela ini: lamaran tidak dimasukkan ke hasil.
    if (rows.length === 0) continue;
    // `[app.job_id]` dipakai karena kedua fungsi pembantu menerima DAFTAR job_id dan mengembalikan objek per job_id;
    // di sini daftarnya hanya satu, lalu hasilnya diambil dengan `[app.job_id]` di ujung.
    const attempt = attemptsByJob(rows, [app.job_id])[app.job_id];
    // Fakta log agen dari baris-baris itu.
    const facts = agentFactsByJob(rows, [app.job_id])[app.job_id];
    // Spread bersyarat: `...(cond ? { a } : {})` menambahkan properti hanya bila cond benar, sehingga objek hasil
    // tidak berisi properti undefined.
    if (attempt || facts) out[app.id] = { ...(attempt ? { attempt } : {}), ...(facts ? { facts } : {}) };
  }
  // Kembalikan peta hasil.
  return out;
}

/**
 * Mengelompokkan baris hasil query `application_logs` per job_id (padanan Laravel: ->get()->groupBy('job_id')).
 * Parameter: rows = hasil query mentah (bertipe unknown karena belum divalidasi); jobIds = daftar job_id yang
 * diminta (baris dengan job_id lain dibuang).
 * Nilai kembali: { [job_id]: baris[] }. Urutan baris di tiap kelompok sama dengan urutan masuk.
 * Efek samping: tidak ada. Kasus tepi: `rows` bukan array -> objek kosong; baris bukan objek atau tanpa job_id string dilewati.
 * Kalau diubah: bila penyaringan `wanted.has(...)` dihapus, baris lowongan lain ikut terbawa ke state layar.
 */
/** Baris log per lowongan (kunci: job_id) dari hasil kueri application_logs, untuk attemptsForApplications. */
export function groupLogRowsByJob(rows: unknown, jobIds: readonly string[]): Record<string, unknown[]> {
  // Set = kumpulan nilai unik; `has()` cepat untuk cek keanggotaan (lebih efisien daripada array.includes di dalam loop).
  const wanted = new Set(jobIds);
  // Peta hasil: id lowongan ke baris log.
  const out: Record<string, unknown[]> = {};
  // Bukan array: kosong.
  if (!Array.isArray(rows)) return out;
  // Telusuri baris log.
  for (const row of rows) {
    // Lewati baris yang bukan objek, job_id bukan teks, atau job_id tidak diminta.
    if (!isRecord(row) || typeof row.job_id !== "string" || !wanted.has(row.job_id)) continue;
    // `??=` = logical nullish assignment: bila out[job_id] belum ada, isi dengan [] dulu, lalu .push(row).
    // Kurung di sekitar `out[...] ??= []` diperlukan agar hasil penugasan (array-nya) bisa langsung dipanggil .push().
    (out[row.job_id] ??= []).push(row);
  }
  // Kembalikan peta hasil.
  return out;
}

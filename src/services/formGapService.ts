/*
 * =====================================================================================================
 * formGapService.ts : hasil percobaan agen per lowongan (kekurangan isian, percobaan terbaru, bukti)
 * =====================================================================================================
 *
 * PERAN FILE
 * Membaca log percobaan agen milik pengguna dan menyusunnya per lowongan: (1) gaps = isian formulir yang tidak bisa diisi agen, (2) attempts = percobaan
 * terbaru apa pun hasilnya, (3) agentFacts = fakta percobaan terbaru (hasil kirim, isian yang diisi, jalur tangkapan layar), (4) rowsByJob = baris mentah
 * untuk memisahkan percobaan per lamaran. Hanya membaca. Logika pengelompokan ada di lib (formGaps, agentEvidence, applicationAttempts) agar mudah dites.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: halaman Lamaran Saya (src/routes/applications.tsx, getApplyState) dan kartu terkait.
 *   - Memanggil: klien Supabase (src/lib/supabase.ts), isMockMode (src/lib/appConfig.ts), dan fungsi pengelompok di src/lib/formGaps.ts,
 *     src/lib/agentEvidence.ts, src/lib/applicationAttempts.ts.
 *   - Tes: tests/formGaps.test.ts dan tests/agentEvidence.test.ts (memastikan layanan ini tidak pernah menulis).
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti method Service/Repository `ApplicationLog::where('user_id', $uid)->where('action', 'apply')->whereIn('job_id', $ids)->latest()->limit(500)->get()`
 * yang hasilnya dikelompokkan per job_id (groupBy) oleh helper.
 * Padanan SQL: SELECT job_id, status, created_at, details FROM application_logs WHERE user_id = ? AND action = 'apply' AND job_id IN (...)
 * ORDER BY created_at DESC LIMIT 500.
 *
 * DAFTAR ISI
 *   - ApplyState    : tipe hasil gabungan.
 *   - getApplyState : fungsi utama (satu kueri, empat pengelompokan).
 *   - getFormGaps   : pintasan yang hanya mengambil kekurangan isian.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa pencocokan lewat job_id, bukan application_id?
 *   J: Komentar kode: kolom application_id pada baris log itu kosong, jadi lowongan (job_id) dipakai sebagai penghubung.
 *   T: Kenapa hanya satu kueri untuk empat hasil?
 *   J: Semua bahan berasal dari baris log yang sama; satu kueri lalu empat fungsi pengelompok murni lebih ringan daripada empat kueri.
 *   T: Apa yang terjadi di mode demo atau saat daftar lowongan kosong?
 *   J: Kembali langsung dengan objek kosong, tanpa memanggil Supabase.
 *   T: Mengapa kunci `ids` dibuat dari Set?
 *   J: Menghapus id ganda dan menyaring nilai kosong atau non-teks sebelum dipakai dalam filter IN.
 */

// Klien Supabase untuk browser: `supabase.from("tabel")` memulai kueri ke Postgres lewat REST.
import { supabase } from "@/lib/supabase";
// isMockMode() = true bila aplikasi berjalan di mode demo (tanpa database).
import { isMockMode } from "@/lib/appConfig";
// Fungsi murni pengelompok: gapsByJob (kekurangan isian per lowongan), attemptsByJob (percobaan terbaru per lowongan); tipe ApplyAttempt dan FormGaps (hanya tipe).
import { attemptsByJob, gapsByJob, type ApplyAttempt, type FormGaps } from "@/lib/formGaps";
// agentFactsByJob = fakta percobaan terbaru per lowongan; `type AgentLogFacts` = tipenya.
import { agentFactsByJob, type AgentLogFacts } from "@/lib/agentEvidence";
// groupLogRowsByJob = mengelompokkan baris log mentah per lowongan agar percobaan tiap lamaran bisa dipisah.
import { groupLogRowsByJob } from "@/lib/applicationAttempts";

// Tipe gabungan hasil. `Record<string, X>` = kamus: kunci teks (id lowongan) ke nilai bertipe X.
export type ApplyState = {
  gaps: Record<string, FormGaps>; // kekurangan isian formulir per lowongan
  attempts: Record<string, ApplyAttempt>; // percobaan melamar terakhir per lowongan
  agentFacts: Record<string, AgentLogFacts>; // fakta dari log agen per lowongan
  /** Baris log mentah per lowongan, untuk memisahkan percobaan per lamaran (lib/applicationAttempts.ts). */
  rowsByJob: Record<string, unknown[]>;
};

// getApplyState: langkah kerja: (1) `[...new Set(...)]` = buang id ganda; filter hanya teks tidak kosong; `jobIds ?? []` aman bila null;
// (2) mode demo atau tanpa id: kembalikan objek kosong; (3) `supabase.auth.getUser()` memastikan ada pengguna (destructuring `data: { user }`),
// bila tidak ada lempar galat; (4) kueri log; (5) bila error, lempar (`throw error`); (6) kelompokkan dengan empat fungsi pembantu.
// Kalau diubah: menghapus filter pada kolom action membuat log aksi lain ikut dihitung sebagai percobaan lamaran; menghapus batas 500 baris bisa menarik log tak terbatas.
/**
 * Hasil percobaan agen per lowongan (kunci: jobs.id): kekurangan isian (`gaps`) dan percobaan terbaru
 * apa pun hasilnya (`attempts`, termasuk "agen tidak mengisi apa pun"), dan fakta percobaan terbaru itu
 * (`agentFacts`: hasil kirim, isian yang diisi, jalur tangkapan layar). Dibaca dari log percobaan agen milik
 * pengguna (application_logs; RLS hanya mengizinkan baris sendiri) dengan satu kueri.
 * application_id di baris itu kosong, jadi pencocokan lewat job_id. Melempar bila kueri gagal;
 * pemanggil memutuskan apakah galat itu mengganggu layar.
 */
export async function getApplyState(jobIds: string[]): Promise<ApplyState> {
  const ids = [...new Set((jobIds ?? []).filter((id) => typeof id === "string" && id.length > 0))]; // daftar id unik dan sah: Set membuang duplikat, filter membuang nilai bukan teks atau kosong
  if (isMockMode() || ids.length === 0) return { gaps: {}, attempts: {}, agentFacts: {}, rowsByJob: {} }; // mode demo atau tanpa id: kembalikan keadaan kosong

  const { data: { user } } = await supabase.auth.getUser(); // pengguna yang login
  if (!user) throw new Error("Not authenticated"); // tanpa login tidak boleh membaca

  // Padanan SQL: SELECT job_id, status, created_at, details FROM application_logs WHERE user_id = :userId AND action = 'apply' AND job_id IN (:ids) ORDER BY created_at DESC LIMIT 500. Log percobaan melamar diolah di browser menjadi kekurangan isian, percobaan, dan fakta agen per lowongan.
  const { data, error } = await supabase
    // `.from(tabel)`: memilih tabel application_logs, setara ApplicationLog::query() di Laravel.
    .from("application_logs")
    // `.select(kolom)`: hanya kolom job_id, status, created_at, details. Padanan SQL: SELECT job_id, status, created_at, details FROM application_logs.
    .select("job_id,status,created_at,details")
    // `.eq("user_id", user.id)`: hanya log milik pengguna yang login, padanan WHERE user_id = ?. Kalau diubah: log pengguna lain ikut terbaca di browser (RLS di Postgres tetap menjadi pagar kedua).
    .eq("user_id", user.id)
    // `.eq("action", "apply")`: hanya log percobaan melamar, padanan WHERE action = 'apply'. Kalau diubah: log aksi lain ikut dihitung sebagai percobaan.
    .eq("action", "apply")
    // `.in("job_id", ids)`: filter banyak lowongan sekaligus, padanan WHERE job_id IN (...), setara whereIn('job_id', $ids) di Laravel. Cara lain: satu kueri per lowongan (lebih banyak panggilan jaringan).
    .in("job_id", ids)
    // `.order("created_at", { ascending: false })`: urutkan terbaru dulu, padanan ORDER BY created_at DESC.
    .order("created_at", { ascending: false })
    // `.limit(500)`: batasi 500 baris, padanan LIMIT 500. Kalau diubah: batas hilang bisa menarik log yang sangat besar ke browser.
    .limit(500);
  if (error) throw error; // bila ada galat, lempar

  return { gaps: gapsByJob(data, ids), attempts: attemptsByJob(data, ids), agentFacts: agentFactsByJob(data, ids), rowsByJob: groupLogRowsByJob(data, ids) }; // olah baris log menjadi empat peta per lowongan
}

/** Hanya kekurangan isian per lowongan (kunci: jobs.id); lihat getApplyState. */
// Pintasan: panggil getApplyState lalu ambil bagian `gaps` (kekurangan isian) saja.
export async function getFormGaps(jobIds: string[]): Promise<Record<string, FormGaps>> {
  return (await getApplyState(jobIds)).gaps; // ambil hanya bagian kekurangan isian
}

/*
 * =====================================================================================================
 * checklistService.ts : membaca "fakta" untuk checklist onboarding (bilah Langkah berikutnya)
 * =====================================================================================================
 *
 * PERAN FILE
 * Mengumpulkan lima fakta tentang akun pengguna dari Supabase: profil lengkap atau belum, sudah unggah CV atau belum, jumlah draf lamaran,
 * jumlah persetujuan yang sudah disetujui, dan jumlah lamaran terkirim. Fakta itu diserahkan ke buildChecklist (src/lib/onboardingChecklist.ts)
 * untuk menentukan langkah berikutnya. Layanan ini HANYA membaca, memakai sesi pengguna sendiri (RLS: Row Level Security Postgres membatasi tiap
 * kueri ke baris milik pengguna). Hasil disimpan sementara (cache) di memori selama 2 menit supaya pindah halaman tidak selalu membaca ulang.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/app/NextStepBar.tsx (loadChecklistFacts). Kuerinya sengaja sama dengan Beranda (src/routes/dashboard.tsx).
 *   - Memanggil: klien Supabase (src/lib/supabase.ts), profileService.getSummary (src/services/profileService.ts), needsOnboarding
 *     (src/lib/onboarding.ts), summarizeApplications (src/lib/dashboardStats.ts).
 *   - Tes: tests/nextStepBar.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti kelas Service yang menjalankan beberapa kueri ringan (Profile::find, Application::count, Approval::where(...)->count()) lalu menggabungkannya,
 * dibungkus Cache::remember($key, 120, fn) per pengguna. `Promise.all` ~ menjalankan kueri-kueri itu bersamaan.
 *
 * DAFTAR ISI
 *   - CHECKLIST_CACHE_MS    : umur cache (120.000 ms = 2 menit).
 *   - cache, inflight       : variabel tingkat modul untuk cache dan permintaan yang sedang berjalan.
 *   - loadChecklistFacts    : pintu masuk publik (cache, bagi pakai permintaan, atau baca baru).
 *   - readFacts             : pembaca sebenarnya (empat kueri paralel).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Apa gunanya `inflight`?
 *   J: Bila dua komponen meminta fakta pada saat hampir bersamaan, keduanya memakai satu Promise yang sama, sehingga database hanya dibaca sekali
 *      (pola "dedupe" permintaan).
 *   T: Kapan cache dilewati?
 *   J: Saat pemanggil memberi { force: true }. NextStepBar melakukannya ketika pengguna baru meninggalkan halaman tujuan langkah yang tampil.
 *   T: Kenapa fakta bernilai null?
 *   J: null = belum diketahui (kueri gagal). Satu kueri yang gagal tidak membuat seluruh checklist gagal, kecuali daftar lamaran (galatnya dilempar).
 */

// STATUS REQ-051: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts, e2e next-step-bar.spec) | E2E BELUM
import { supabase } from "@/lib/supabase";
// supabase (diimpor di baris pertama) = klien Supabase untuk browser: `supabase.from("tabel")` memulai kueri ke Postgres lewat REST.
// profileService = kumpulan fungsi data profil; di sini dipakai getSummary(userId) untuk ringkasan kelengkapan profil.
import { profileService } from "@/services/profileService";
// needsOnboarding(ringkasan) = true bila profil belum cukup untuk memakai AI Apply (ada hal wajib yang kosong, atau belum punya riwayat sama sekali).
import { needsOnboarding } from "@/lib/onboarding";
// summarizeApplications = menghitung total dan jumlah terkirim dari daftar lamaran; `type DashApplication` = bentuk satu baris lamaran (hanya tipe).
import { summarizeApplications, type DashApplication } from "@/lib/dashboardStats";
// Tipe bentuk fakta checklist (profileComplete, hasResume, drafts, approved, sent).
import type { ChecklistFacts } from "@/lib/onboardingChecklist";

// Catatan untuk bagian di bawah: CHECKLIST_CACHE_MS = umur cache 2 menit dalam milidetik (120_000; garis bawah hanya pemisah angka agar mudah dibaca).
// `cache` menyimpan hasil terakhir beserta id pengguna dan waktu (null bila belum ada); `inflight` menyimpan permintaan yang sedang berjalan.
// Kalau CHECKLIST_CACHE_MS diperbesar: pindah halaman lebih jarang membaca database, tetapi bilah bisa tertinggal lebih lama setelah pengguna
// menyelesaikan langkah (kecuali NextStepBar memaksa baca ulang lewat force).
/**
 * Fakta checklist untuk bilah "Langkah berikutnya" (REQ-051). Kuerinya sama dengan Beranda (routes/dashboard.tsx)
 * supaya langkah yang disebut sama dengan checklist di sana. Hanya membaca, dengan sesi pengguna sendiri (RLS).
 * Hasil disimpan sebentar per pengguna supaya pindah halaman tidak selalu membaca ulang database.
 */
// STATUS REQ-053: DIPERBAIKI 2026-12-03 | unit+integrasi LOLOS (tests/nextStepBar.test.ts, e2e next-step-bar.spec) | E2E BELUM
// Review sesi utama: cache 2 menit, satu permintaan berjalan dipakai bersama (dedupe), dan ai_applications dibaca
// tanpa join lowongan. Cache dibuang (force) oleh NextStepBar saat pengguna meninggalkan halaman tujuan langkahnya.
export const CHECKLIST_CACHE_MS = 120_000;
// Variabel tingkat modul (satu salinan untuk seluruh aplikasi, bukan per komponen). Tipe `{...} | null` = objek berisi userId, at (waktu dalam ms), facts, atau null.
let cache: { userId: string; at: number; facts: ChecklistFacts } | null = null;
let inflight: { userId: string; promise: Promise<ChecklistFacts> } | null = null; // permintaan yang sedang berjalan (agar panggilan bersamaan berbagi satu hasil)

/**
 * Pintu masuk publik: mengembalikan fakta checklist untuk satu pengguna.
 * Parameter: userId = id pengguna; opts.force = true untuk melewati cache (bawaan objek kosong, sehingga force undefined = false).
 * Nilai kembali: Promise<ChecklistFacts>.
 * Langkah kerja:
 *   1. Bila tidak dipaksa, cache ada, milik pengguna yang sama, dan umurnya kurang dari 2 menit: kembalikan cache lewat Promise.resolve.
 *   2. Bila ada permintaan berjalan untuk pengguna yang sama: kembalikan Promise itu (berbagi hasil).
 *   3. Selain itu mulai readFacts; `.finally` mengosongkan `inflight` sesudah selesai, hanya bila `inflight` masih menunjuk Promise ini.
 * Efek samping: mengubah `inflight`; `cache` diisi di readFacts. Kalau diubah: menghapus pemeriksaan userId membuat pengguna B bisa menerima
 * cache pengguna A di perangkat yang sama setelah ganti akun.
 */
export function loadChecklistFacts(userId: string, opts: { force?: boolean } = {}): Promise<ChecklistFacts> {
  if (!opts.force && cache && cache.userId === userId && Date.now() - cache.at < CHECKLIST_CACHE_MS) return Promise.resolve(cache.facts); // pakai cache bila tidak dipaksa, milik pengguna yang sama, dan belum lewat batas waktu
  if (inflight && inflight.userId === userId) return inflight.promise; // ada permintaan berjalan untuk pengguna ini: pakai ulang Promise-nya
  // `promise` dirujuk di dalam finally miliknya sendiri; aman karena finally baru dijalankan setelah variabel terisi.
  const promise = readFacts(userId).finally(() => {
    if (inflight?.promise === promise) inflight = null; // bersihkan penanda hanya bila ini masih permintaan yang sama
  });
  inflight = { userId, promise }; // catat permintaan berjalan
  return promise; // kembalikan Promise hasil
}

/**
 * Membaca fakta dari Supabase (tidak dipanggil dari luar file).
 * Langkah: (1) empat kueri paralel lewat Promise.all; (2) bila daftar lamaran gagal dibaca, lempar galat (pemanggil, NextStepBar, menyembunyikan bilah);
 * (3) hitung statistik lamaran; (4) rakit objek fakta; (5) simpan ke cache dan kembalikan.
 * Padanan SQL keempat kueri:
 *   a. SELECT resume_url FROM profiles WHERE id = :userId LIMIT 1   (maybeSingle: satu baris atau null, tanpa galat bila kosong)
 *   b. SELECT status, submitted_at FROM ai_applications WHERE user_id = :userId LIMIT 500
 *   c. ringkasan profil via profileService.getSummary lalu needsOnboarding; bila gagal hasilnya null (argumen kedua then menangani penolakan)
 *   d. SELECT COUNT(*) FROM approval_requests WHERE user_id = :userId AND status = 'approved'   (select dengan count exact dan head true = hanya hitung, tanpa mengirim baris)
 * Kasus tepi: profileComplete = null bila ringkasan gagal, kalau tidak `!summary` (needsOnboarding false berarti profil lengkap).
 * `approvedRes.count ?? 0` = pakai 0 bila count null. `(p.data as {...} | null)?.resume_url` = pemaksaan tipe lalu optional chaining; `!!` mengubah ke boolean.
 * Kalau diubah: menghapus `.limit(500)` membuat semua lamaran diunduh untuk dihitung (lambat pada akun besar).
 */
async function readFacts(userId: string): Promise<ChecklistFacts> {
  // Empat pemeriksaan paralel. Padanan SQL: (1) SELECT resume_url FROM profiles WHERE id = :userId; (2) SELECT status, submitted_at FROM ai_applications WHERE user_id = :userId LIMIT 500; (3) ringkasan profil lewat profileService.getSummary; (4) SELECT COUNT(*) FROM approval_requests WHERE user_id = :userId AND status = 'approved' (count exact + head = hanya hitung).
  const [p, apps, summary, approvedRes] = await Promise.all([
    supabase.from("profiles").select("resume_url").eq("id", userId).maybeSingle(),
    supabase.from("ai_applications").select("status, submitted_at").eq("user_id", userId).limit(500),
    profileService.getSummary(userId).then((x) => needsOnboarding(x), () => null),
    supabase.from("approval_requests").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "approved"),
  ]);
  if (apps.error) throw new Error(apps.error.message); // ada galat pada daftar lamaran: lempar
  const stats = summarizeApplications((apps.data ?? []) as unknown as DashApplication[]); // hitung statistik lamaran
  const facts: ChecklistFacts = { // susun fakta untuk daftar periksa
    profileComplete: summary === null ? null : !summary, // true bila profil tidak perlu onboarding; null bila ringkasan gagal dibaca
    hasResume: p.error ? null : !!(p.data as { resume_url?: string | null } | null)?.resume_url, // ada CV bila resume_url terisi; null bila query gagal
    drafts: stats.total, // jumlah draf
    approved: approvedRes.error ? null : approvedRes.count ?? 0, // jumlah persetujuan disetujui; null bila query gagal
    sent: stats.sent, // jumlah lamaran terkirim
  };
  cache = { userId, at: Date.now(), facts }; // simpan ke cache
  return facts; // kembalikan fakta
}

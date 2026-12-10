/*
 * BERKAS: src/lib/greenMatch.ts
 *
 * PERAN
 * Menghitung "kecocokan" tiap lowongan Karier Hijau dengan profil pengguna yang sedang login, lalu mengubahnya menjadi
 * salah satu dari lima keadaan tampilan (skor, profil tanpa skill, lowongan tanpa skill terbaca, sedang dimuat, tidak
 * tersedia). Lapisan tipis di atas computeMatch() milik src/lib/matchScore.ts supaya halaman Karier Hijau memakai logika
 * yang sama dengan halaman Lowongan. Murni, bisa dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * - src/routes/green-career.tsx memanggil greenMatchView() untuk setiap lowongan di dalam `useMemo`, lalu mengurutkan kartu
 *   dengan sortByMatch() dari matchScore.ts (skor tertinggi di depan, tanpa skor di belakang).
 * - Halaman itu memuat skill profil lewat profileService.getSkillSource() (dibantu profileSkillList()) dan menyimpannya
 *   di state `profileSkills` (null = belum/gagal dimuat), sedangkan lowongan dimuat lewat
 *   src/services/greenCareerService.ts.
 * - Tes: tests/greenMatch.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti accessor/computed attribute pada model: kolom `jobs.match_score` bersifat global (sama untuk semua pengguna),
 * sedangkan nilai yang ditampilkan dihitung per pengguna dari irisan skill (mirip menghitung `INTERSECT` dua tabel skill
 * lalu membaginya dengan jumlah skill lowongan).
 *
 * DAFTAR ISI
 * - GREEN_MATCH_LOADING_TEXT, GREEN_MATCH_UNAVAILABLE_TEXT: teks tetap.
 * - GreenMatchView: tipe lima keadaan tampilan.
 * - greenMatchView(): fungsi utama.
 * - greenMatchScore(): hanya skor angka untuk pengurutan (di kode produksi saat ini hanya dipakai oleh tes).
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak memakai kolom jobs.match_score di database?"
 *    Kolom itu satu angka untuk semua orang, sehingga peran yang sangat berbeda semuanya tampil 90% (temuan uji klik UAT).
 *    Skor sekarang dihitung per pengguna dari skill profilnya.
 * 2. "Apa yang ditampilkan bila profil belum punya skill?"
 *    Keadaan "no-profile-skills": bukan angka, melainkan ajakan melengkapi skill di Profil.
 * 3. "Bedanya null dan array kosong pada profileSkills?"
 *    null = belum dimuat atau gagal dimuat (dibedakan oleh `loadFailed`); `[]` = sudah dimuat tetapi profil memang tanpa skill.
 */
/**
 * Kecocokan lowongan Karier Hijau dengan profil pengguna.
 *
 * Kartu Karier Hijau dulu menampilkan `jobs.match_score`, satu angka global untuk semua orang, sehingga peran yang
 * sangat berbeda semuanya tampil 90% dan label "Kecocokan dengan profilmu" menyiratkan personalisasi yang tidak
 * ada (temuan 4 uji klik UAT 20 November 2026). Kini angkanya dihitung dengan logika yang sama dengan halaman
 * Lowongan (computeMatch di lib/matchScore.ts): irisan skill profil dengan skill yang disebut lowongan.
 * Bila angka tidak bisa dihitung (profil tanpa skill, lowongan tanpa skill terbaca, skill belum termuat),
 * kartu menampilkan keadaan netral yang sama dengan halaman Lowongan, bukan angka.
 *
 * TypeScript murni, supaya jalan di bawah `node --test`.
 */

// Dari ./matchScore.ts (mesin skor yang sama dengan halaman Lowongan):
// - NO_JOB_SKILLS_TEXT, NO_PROFILE_SKILLS_TEXT: kalimat netral saat skor tidak bisa dihitung.
// - computeMatch(job, profileSkills): menghitung irisan skill profil dengan skill yang disebut lowongan; hasilnya
//   { status, score, matched, missing, total }.
// - matchCaption(m): keterangan dasar skor, misalnya "3 dari 5 skill cocok".
// - `type MatchJobInput`: tipe data masukan lowongan (title, description, requirements, skill_matches); impor khusus tipe.
import {
  NO_JOB_SKILLS_TEXT, // teks lowongan tanpa skill terbaca
  NO_PROFILE_SKILLS_TEXT, // teks profil tanpa skill
  computeMatch, // hitung kecocokan skill
  matchCaption, // teks ringkasan skor
  type MatchJobInput, // tipe masukan lowongan
} from "./matchScore.ts";

/**
 * Dua teks tetap: tampil saat skill profil sedang dimuat, dan saat skill profil gagal dimuat (sehingga skor tidak bisa dihitung).
 */
export const GREEN_MATCH_LOADING_TEXT = "Menghitung kecocokan...";
export const GREEN_MATCH_UNAVAILABLE_TEXT = "Kecocokan belum bisa dihitung. Skill profilmu belum termuat."; // teks bila skill profil gagal dimuat

/**
 * Lima keadaan label kecocokan pada satu kartu. Setiap anggota punya properti `kind` pembeda (discriminated union), jadi
 * komponen cukup memeriksa `view.kind` dan TypeScript otomatis tahu properti lain yang tersedia.
 */
export type GreenMatchView =
  /** Skor per pengguna: persentase, dasarnya ("3 dari 5 skill cocok"), dan skill yang cocok. */
  | { kind: "score"; score: number; caption: string; matched: string[] }
  /** Profil belum punya skill yang bisa dipakai; kartu mengajak melengkapi Profil. */
  | { kind: "no-profile-skills"; text: string }
  /** Lowongan tidak menyebut skill yang terbaca, jadi tidak ada skor. */
  | { kind: "no-job-skills"; text: string }
  /** Skill profil sedang dimuat. */
  | { kind: "loading"; text: string }
  /** Skill profil gagal dimuat, jadi skor tidak dihitung. */
  | { kind: "unavailable"; text: string };

/**
 * [greenMatchView]
 * Menentukan keadaan label kecocokan untuk SATU lowongan.
 * Parameter:
 * - job: data lowongan (MatchJobInput).
 * - profileSkills: daftar skill profil, atau null bila belum/gagal dimuat. `readonly string[]` = array string yang tidak
 *   boleh diubah oleh fungsi ini.
 * - loadFailed: true bila null itu karena gagal dimuat (bawaan false).
 * Nilai kembali: salah satu GreenMatchView.
 * Langkah:
 * 1. profileSkills null: "unavailable" bila loadFailed, selain itu "loading".
 * 2. Hitung computeMatch(job, profileSkills).
 * 3. Status "ok" dan skor bukan null: "score" (skor, keterangan matchCaption, daftar skill cocok).
 * 4. Status "no-profile-skills": "no-profile-skills".
 * 5. Sisanya: "no-job-skills" (lowongan tidak menyebut skill yang terbaca).
 * Efek samping: tidak ada.
 * Kalau diubah: menghapus langkah 1 membuat computeMatch menerima null dan error saat berjalan; memindahkan langkah 3 ke bawah
 * tidak mengubah hasil karena statusnya saling lepas.
 */
/**
 * Keadaan label kecocokan untuk satu kartu. `profileSkills` null berarti belum dimuat atau gagal dimuat
 * (dibedakan oleh `loadFailed`); daftar kosong berarti profil memang tanpa skill.
 */
export function greenMatchView(job: MatchJobInput, profileSkills: readonly string[] | null, loadFailed = false): GreenMatchView {
  if (profileSkills === null) { // skill profil belum ada:
    return loadFailed // gagal memuat atau masih memuat
      ? { kind: "unavailable", text: GREEN_MATCH_UNAVAILABLE_TEXT } // gagal: tampilan tidak tersedia
      : { kind: "loading", text: GREEN_MATCH_LOADING_TEXT }; // masih memuat: tampilan memuat
  }
  const m = computeMatch(job, profileSkills); // hitung kecocokan
  if (m.status === "ok" && m.score !== null) { // ada skor:
    return { kind: "score", score: m.score, caption: matchCaption(m), matched: m.matched }; // tampilan skor
  }
  if (m.status === "no-profile-skills") return { kind: "no-profile-skills", text: NO_PROFILE_SKILLS_TEXT }; // profil tanpa skill
  return { kind: "no-job-skills", text: NO_JOB_SKILLS_TEXT }; // lowongan tanpa skill terbaca
}

/**
 * [greenMatchScore]
 * Mengambil skor angka 0..100 saja untuk pengurutan, atau null bila tidak ada skor (kartu tanpa skor diurutkan paling akhir).
 * Parameter sama seperti greenMatchView (tanpa loadFailed). Nilai kembali: number atau null.
 * Catatan: pencarian di src/ menunjukkan fungsi ini hanya dipakai oleh tests/greenMatch.test.ts. Halaman green-career.tsx
 * memanggil greenMatchView langsung dan membaca `score`-nya sendiri.
 */
/** Skor 0..100 untuk mengurutkan kartu, atau null bila tidak bisa dihitung (diurutkan paling akhir). */
export function greenMatchScore(job: MatchJobInput, profileSkills: readonly string[] | null): number | null {
  const view = greenMatchView(job, profileSkills); // tampilan kecocokan
  return view.kind === "score" ? view.score : null; // skor bila tampilan berjenis skor, selain itu null
}

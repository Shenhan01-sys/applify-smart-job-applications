/**
 * onboarding.ts: aturan murni "apakah profil pengguna sudah cukup lengkap" untuk dua keputusan: ke mana pengguna
 * diarahkan sesudah daftar/login, dan apakah tombol AI Apply (pembuatan draf lamaran) boleh dipakai.
 *
 * PERAN
 * File ini TIDAK membaca database dan TIDAK menyentuh React. Ia menerima ringkasan angka profil
 * (`ProfileSummary`) dan mengembalikan keputusan. Daftar "apa yang kurang" sengaja tidak ditulis ulang di sini,
 * melainkan dipinjam dari `profileGaps` di `src/lib/profileForms.ts` supaya langkah Review di halaman Profil dan
 * pemblokir AI Apply selalu sepakat (satu sumber kebenaran).
 *
 * POSISI DI ALUR APPLIFY
 * - `src/services/profileService.ts` (`resolvePostLoginTarget`) memanggil `postLoginTarget` sesudah login/daftar.
 *   Bila membaca ringkasan gagal, ia memanggil `postLoginTarget(null)` agar pengguna tidak terkunci.
 * - `src/routes/dashboard.tsx` dan `src/services/checklistService.ts` memanggil `needsOnboarding` untuk
 *   menampilkan ajakan melengkapi profil.
 * - `src/components/AIApplyModal.tsx` memanggil `applyBlockers`; bila ada yang kurang, tombol "Lamar dengan AI"
 *   terkunci supaya kuota draf tidak terbuang untuk profil kosong.
 * - `src/routes/profile.tsx` menampilkan `WELCOME_STEPS` di banner sambutan (`?welcome=1`).
 * - Tes: `tests/onboarding.test.ts`, `tests/profileOnboarding.test.ts`.
 *
 * ANALOGI LARAVEL
 * Mirip middleware `EnsureProfileIsComplete` + method `redirectTo()` pada LoginController: setelah login,
 * kalau profil belum lengkap lempar ke halaman profil, kalau sudah lengkap ke dashboard. Bedanya, di sini
 * keputusan dibuat di browser dan dikembalikan sebagai objek tujuan untuk router.
 *
 * DAFTAR ISI
 * - `ProfileSummary`       : tipe ringkasan profil (alias `ProfileGapsInput`).
 * - `EMPTY_PROFILE_SUMMARY`: contoh ringkasan kosong (semua 0 / string kosong).
 * - `needsOnboarding`      : true bila profil perlu dilengkapi.
 * - `PostLoginTarget`      : tipe tujuan sesudah login (/profile?welcome=1 atau /dashboard).
 * - `postLoginTarget`      : memilih tujuan sesudah daftar/login.
 * - `applyBlockers`        : daftar pesan hal wajib yang belum ada untuk AI Apply.
 * - `WELCOME_STEPS`        : tiga langkah teks di banner sambutan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa `postLoginTarget(null)` tetap ke dashboard, bukan ke profil?"
 *    `null` berarti ringkasan profil gagal dibaca (jaringan putus atau galat server). Menganggapnya "belum
 *    lengkap" akan mengunci pengguna yang sebenarnya profilnya sudah lengkap. Lebih aman masuk dashboard.
 * 2. "Kenapa pengalaman kerja tidak wajib?"
 *    Lulusan baru belum punya pengalaman. `needsOnboarding` hanya memaksa bila pengalaman DAN pendidikan sama-sama
 *    kosong; `applyBlockers` hanya meminta nama, jabatan/bidang yang dituju, dan skill.
 * 3. "Apa bedanya `needsOnboarding` dan `applyBlockers`?"
 *    `needsOnboarding` lebih ketat (juga mensyaratkan ada riwayat) dan dipakai untuk mengarahkan/mengajak;
 *    `applyBlockers` lebih longgar dan dipakai untuk menahan tombol AI Apply.
 */

/**
 * Aturan onboarding: kapan pengguna diarahkan ke halaman Profil, dan kapan AI Apply ditahan karena profil
 * belum lengkap. Satu sumber kebenaran dengan langkah Review di halaman Profil (`profileGaps`).
 */
// profileGaps = fungsi di profileForms.ts yang menghitung kolom wajib yang masih kosong (nama, jabatan, skill).
// ProfileGapsInput = tipe masukannya. Kata `type` di dalam kurung kurawal berarti "impor hanya untuk tipe": dihapus
// saat kompilasi dan tidak ada di JavaScript akhir. Ekstensi `.ts` ditulis eksplisit supaya tes (dijalankan Node
// langsung, tanpa Vite) juga bisa menemukan file ini.
import { profileGaps, type ProfileGapsInput } from "./profileForms.ts";

/** Ringkasan isi profil: sama dengan masukan `profileGaps` (nama, jabatan, jumlah skill, pengalaman, pendidikan). */
/*
 * Rincian ProfileSummary (komentar tambahan): bukan seluruh isi profil, hanya angka hitungan baris (jumlah skill,
 * jumlah pengalaman, jumlah pendidikan) plus dua teks. Dibangun oleh `profileService.getSummary` dari tabel
 * profiles, user_skills, work_experiences, dan education.
 * `type X = Y` adalah alias tipe: nama lain untuk tipe yang sudah ada, tanpa membuat tipe baru.
 */
export type ProfileSummary = ProfileGapsInput;

/**
 * Ringkasan profil kosong: semua teks "" dan semua hitungan 0. Berguna sebagai nilai awal/tes (profil benar-benar
 * baru). Kalau diubah: mengisi angka bukan 0 membuat contoh "profil kosong" tidak lagi kosong, dan tes yang
 * mengandalkannya ikut berubah hasilnya.
 */
export const EMPTY_PROFILE_SUMMARY: ProfileSummary = { full_name: "", current_title: "", skills: 0, experiences: 0, education: 0 };

/**
 * Pengguna perlu diarahkan ke Profil bila kolom wajib kosong (nama, jabatan, skill) atau belum ada riwayat
 * apa pun (pengalaman dan pendidikan sama-sama kosong). Lulusan baru yang sudah mengisi pendidikan tidak
 * dipaksa kembali ke Profil setiap masuk.
 */
/*
 * Rincian needsOnboarding (komentar tambahan; ringkasan aslinya di blok atas).
 * Parameter: `p` = ringkasan profil. Nilai kembali: true bila pengguna sebaiknya diarahkan ke Profil.
 * Langkah: (1) minta `profileGaps(p)` daftar hal wajib yang kurang; (2) bila ada satu saja, true; (3) bila tidak,
 * true hanya jika pengalaman DAN pendidikan sama-sama 0 (belum ada riwayat sama sekali).
 * Efek samping: tidak ada. Kasus tepi: pengalaman 0 tetapi pendidikan >= 1 (lulusan baru) menghasilkan false.
 * Kalau diubah: mengganti `&&` menjadi `||` memaksa semua orang yang belum punya salah satu riwayat kembali ke
 * Profil setiap masuk (lulusan baru terjebak); menghapus baris pertama membuat profil tanpa nama/skill lolos.
 */
export function needsOnboarding(p: ProfileSummary): boolean {
  // `.missing` = array pesan hal wajib yang belum ada; panjang > 0 berarti ada yang kurang.
  if (profileGaps(p).missing.length > 0) return true;
  // Wajib lengkap sudah beres; sisa pertanyaannya: apakah ada riwayat sama sekali?
  return p.experiences === 0 && p.education === 0;
}

/** Tujuan setelah daftar atau masuk. Ringkasan null (gagal dibaca) tidak boleh mengunci pengguna di luar dashboard. */
// Tipe gabungan (union) dengan `|`: nilainya SALAH SATU dari dua bentuk objek. Bentuk pertama menuju /profile
// membawa query `?welcome=1` (memicu banner sambutan di halaman Profil); bentuk kedua menuju /dashboard.
// Angka `1` di `welcome: 1` adalah tipe literal: hanya boleh persis angka 1.
export type PostLoginTarget = { to: "/profile"; search: { welcome: 1 } } | { to: "/dashboard" };

/*
 * Rincian postLoginTarget (komentar tambahan; ringkasan aslinya di blok atas).
 * Parameter: `summary` = ringkasan profil, atau `null` bila gagal dibaca. Nilai kembali: objek tujuan yang bisa
 * langsung diberikan ke `navigate(...)` TanStack Router.
 * Langkah: (1) bila ringkasan ada DAN `needsOnboarding` true, tujuan /profile?welcome=1; (2) selain itu /dashboard.
 * Kasus tepi: `null` selalu ke /dashboard. Efek samping: tidak ada.
 * Kalau diubah: membalik kondisi mengirim pengguna dengan profil lengkap ke halaman Profil; menghapus
 * `summary &&` membuat `needsOnboarding(null)` melempar galat saat ringkasan gagal dibaca.
 */
export function postLoginTarget(summary: ProfileSummary | null): PostLoginTarget {
  // `summary && ...`: bila summary null, bagian kanan tidak dijalankan (short-circuit), jadi aman.
  if (summary && needsOnboarding(summary)) return { to: "/profile", search: { welcome: 1 } };
  return { to: "/dashboard" }; // profil sudah memenuhi syarat: ke beranda
}

/** Hal wajib yang belum ada untuk AI Apply. Kosong berarti boleh memakai kuota. Pengalaman tidak wajib. */
/*
 * Rincian applyBlockers (komentar tambahan; ringkasan aslinya di blok atas).
 * Parameter: `p` = ringkasan profil. Nilai kembali: array pesan siap tampil (bahasa Indonesia), misalnya
 * "Nama lengkap belum diisi." Array kosong berarti AI Apply boleh dipakai.
 * Pesan yang mungkin muncul (dari profileGaps): nama lengkap kosong, jabatan/bidang kosong, belum ada skill.
 * Efek samping: tidak ada. Kasus tepi: profil tanpa pengalaman TIDAK menghasilkan pesan (hanya tips di profileGaps).
 * Kalau diubah: mengembalikan `.tips` juga akan menahan lulusan baru yang belum punya pengalaman.
 * Pemakai: AIApplyModal.tsx membaca panjang array ini untuk menentukan state "blocked" atau "ok".
 */
export function applyBlockers(p: ProfileSummary): string[] {
  return profileGaps(p).missing; // bagian profil yang wajib dilengkapi
}

/** Tiga langkah yang dijelaskan di banner sambutan halaman Profil. */
/*
 * Rincian WELCOME_STEPS: `as const` di akhir membuat array ini `readonly` dengan isi berupa teks literal yang
 * tidak boleh diubah, sehingga `WELCOME_STEPS.map(...)` di profile.tsx aman dan tipenya tepat. Teks ditampilkan
 * sebagai daftar bernomor `<ol>`; urutan elemen = urutan langkah.
 * Kalau diubah: mengedit teks langsung mengubah banner sambutan; menghapus `as const` hanya melonggarkan tipe,
 * tampilan tidak berubah.
 */
export const WELCOME_STEPS = [
  "Isi data dasar: nama lengkap dan jabatan atau bidang yang kamu tuju.", // langkah 1: data dasar
  "Tambahkan pengalaman, pendidikan, dan skill. Setiap perubahan langsung tersimpan.", // langkah 2: pengalaman, pendidikan, dan skill
  "Tekan Simpan & Selesai di langkah terakhir, lalu cari lowongan.", // langkah 3: simpan dan selesai
] as const; // as const: nilai dibaca sebagai konstanta

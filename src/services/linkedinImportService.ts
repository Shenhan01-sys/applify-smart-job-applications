/*
 * =====================================================================================================
 * linkedinImportService.ts : menulis hasil impor PDF LinkedIn ke profil pengguna
 * =====================================================================================================
 *
 * PERAN FILE
 * Sesudah pengguna meninjau pratinjau impor PDF LinkedIn di halaman Profil dan menyetujui butir yang dipilih, file ini yang menuliskannya ke
 * database. Penulisan memakai fungsi profileService yang sudah dipakai halaman Profil (pengalaman, pendidikan, sertifikasi, penghargaan, skill) dan
 * satu upsert ke tabel profiles. Aturan memilih dan melaporkan hasil ada di src/lib/linkedinImport.ts (applyImport) agar bisa dites tanpa Supabase.
 * Ada dua penulis: supabaseWriter (database sungguhan) dan demoWriter (mode demo, hanya di memori).
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/components/profile/LinkedInImportCard.tsx (commitLinkedInImport, saat pengguna menekan konfirmasi).
 *   - Memanggil: klien Supabase (src/lib/supabase.ts), isMockMode (src/lib/appConfig.ts), describeError (src/lib/authErrors.ts),
 *     applyImport dan tipe di src/lib/linkedinImport.ts, profileService (src/services/profileService.ts).
 *   - Tes: tests/linkedinImportWiring.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * ImportWriter = antarmuka (interface) seperti kontrak Repository di Laravel; supabaseWriter dan demoWriter = dua implementasinya (satu ke database,
 * satu palsu untuk demo/tes), mirip binding service container yang berbeda di environment testing. `upsert` = INSERT ... ON DUPLICATE KEY UPDATE di MySQL
 * (updateOrCreate di Eloquent).
 *
 * DAFTAR ISI
 *   - unwrap               : mengubah hasil { data, error } menjadi data atau melempar galat Indonesia.
 *   - supabaseWriter       : penulis ke database.
 *   - demoWriter           : penulis tiruan di memori.
 *   - commitLinkedInImport : fungsi publik yang memilih penulis dan menjalankan applyImport.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Mengapa tidak ada penulisan langsung ke tabel selain profiles di file ini?
 *   J: Supaya aturan validasi dan bentuk baris sama persis dengan tombol Simpan di halaman Profil; tes memastikan file ini tidak memakai penulisan lain.
 *   T: Mengapa pembaruan penghargaan hanya mengisi kolom kosong?
 *   J: Komentar kode: hanya kolom kosong yang masuk ke patch (lihat buildImportPlan di src/lib/linkedinImport.ts), jadi isi yang sudah ada tidak tertimpa.
 *   T: Bagaimana mode demo tidak menyentuh database?
 *   J: commitLinkedInImport memilih demoWriter bila isMockMode(); penulis itu hanya membuat objek dengan id sementara di memori.
 */

// Klien Supabase untuk browser (src/lib/supabase.ts).
import { supabase } from "@/lib/supabase";
// isMockMode() = true bila aplikasi berjalan di mode demo.
import { isMockMode } from "@/lib/appConfig";
// describeError(galat, pesanCadangan) = mengubah galat teknis menjadi pesan Indonesia yang ramah.
import { describeError } from "@/lib/authErrors";
// applyImport = menerapkan pilihan impor memakai sebuah ImportWriter; tipe CommitResult (laporan hasil), ImportSelection (butir yang dipilih), ImportWriter (kontrak penulis).
import { applyImport, type CommitResult, type ImportSelection, type ImportWriter } from "@/lib/linkedinImport";
// Kumpulan fungsi data profil (create/update pengalaman, pendidikan, dst.) yang sama dengan halaman Profil.
import { profileService } from "@/services/profileService";

/**
 * Menulis pilihan impor PDF LinkedIn ke profil. Semua penulisan lewat fungsi yang sudah dipakai halaman Profil:
 * `profileService.create*` untuk pengalaman, pendidikan, sertifikasi, penghargaan dan publikasi (tabel
 * `achievements`), dan skill, serta upsert `profiles` yang
 * sama dengan tombol Simpan (jadi pengguna tanpa baris `profiles` mendapat satu). Logika memilih dan melaporkan
 * ada di lib/linkedinImport.ts (applyImport) supaya bisa dites tanpa Supabase.
 */

/** Hasil `profileService.create*` berbentuk { data, error }. Galat dijadikan pesan Indonesia, data dikembalikan. */
// unwrap: parameter `request` = Promise hasil query Supabase berbentuk { data, error }. Langkah: await; bila ada error, lempar Error dengan pesan Indonesia
// dari describeError (pesan cadangan menyuruh coba simpan lagi atau muat ulang halaman Profil); bila tidak, kembalikan data. Tipe `PromiseLike<...>` =
// apa pun yang bisa di-await. Kalau diubah: menghapus pemeriksaan error membuat kegagalan tulis diam-diam dianggap berhasil.
async function unwrap(request: PromiseLike<{ data: unknown; error: { message?: string } | null }>): Promise<unknown> {
  const res = await request;
  if (res.error) throw new Error(describeError(res.error, "Data dari PDF belum tersimpan. Coba simpan lagi. Bila tetap gagal, muat ulang halaman Profil lalu impor ulang PDF LinkedIn."));
  return res.data;
}

// supabaseWriter(userId): mengembalikan objek ImportWriter yang menulis ke database. Penulis profil dasar memakai upsert pada baris profiles milik userId:
// `{ id: userId, ...patch, updated_at: ... }` (spread: menyalin kolom hasil impor). Kolom lain pada baris yang sama tidak diubah.
// Fungsi lain membungkus profileService.create* lewat unwrap sehingga galat menjadi pesan Indonesia.
function supabaseWriter(userId: string): ImportWriter {
  return {
    async upsertProfile(patch) {
      // Hanya kolom yang diimpor: kolom lain di baris yang sama tidak disentuh.
      const { error } = await supabase.from("profiles").upsert({ id: userId, ...patch, updated_at: new Date().toISOString() });
      if (error) throw new Error(describeError(error, "Profil dasar belum tersimpan."));
    },
    createExperience: (row) => unwrap(profileService.createWorkExperience(row)),
    createEducation: (row) => unwrap(profileService.createEducation(row)),
    createCertification: (row) => unwrap(profileService.createCertification(row)),
    createAchievement: (row) => unwrap(profileService.createAchievement(row)),
    // Hanya kolom kosong yang masuk ke `patch` (lihat buildImportPlan), jadi pembaruan ini tidak menimpa isi yang ada.
    updateAchievement: (id, patch) => unwrap(profileService.updateAchievement(id, patch)),
    createSkill: (row) => unwrap(profileService.createSkill(row)),
  };
}

/** Mode demo tidak punya database: baris dibuat di memori dengan id sementara. */
// demoWriter(userId): penulis tiruan untuk mode demo. `made` = pembuat baris palsu dengan id sementara (awalan + waktu + angka acak) dan user_id;
// tipe generik `<R extends object>` = menerima objek apa pun lalu mengembalikan objek yang sama ditambah id dan user_id. Tidak ada kueri ke database.
function demoWriter(userId: string): ImportWriter {
  const made = <R extends object>(prefix: string, row: R) => ({ ...row, id: `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100000)}`, user_id: userId });
  return {
    upsertProfile: async () => {},
    createExperience: async (row) => made("exp", row),
    createEducation: async (row) => made("edu", row),
    createCertification: async (row) => made("cert", row),
    createAchievement: async (row) => made("ach", row),
    updateAchievement: async (id, patch) => ({ id, ...patch }),
    createSkill: async (row) => made("sk", row),
  };
}

// commitLinkedInImport(userId, selection): memilih penulis (demo atau database) lalu menyerahkan ke applyImport. Mengembalikan Promise<CommitResult>.
// Efek samping: menulis ke database pada mode normal. Kalau diubah: menukar kondisi isMockMode membuat mode demo menulis ke database sungguhan.
export function commitLinkedInImport(userId: string, selection: ImportSelection): Promise<CommitResult> {
  return applyImport(selection, isMockMode() ? demoWriter(userId) : supabaseWriter(userId));
}

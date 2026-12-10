/**
 * profileWelcome.ts : teks dan aturan banner sambutan serta pengingat di halaman Profil.
 *
 * PERAN
 * Pengguna baru yang masuk dari pendaftaran (`?welcome=1`) melihat banner sambutan penuh satu kali. Sesudah itu, selama profil belum lengkap,
 * yang tampil hanya pengingat ringkas yang bisa ditutup. File ini menyimpan teksnya, kunci penyimpanan di `localStorage`, pembaca dan penulis
 * penanda yang aman galat, dan fungsi `welcomeMode` yang menentukan mode tampilan.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipakai oleh `src/routes/profile.tsx` (membaca penanda saat komponen dimuat, menulis penanda saat banner penuh pertama kali tampil).
 * - `src/lib/signOutCleanup.ts` merujuk file ini: penanda sambutan ikut dibersihkan saat keluar akun.
 * - Tes penjaga: `tests/profileOnboarding.test.ts`.
 * - Tidak mengimpor apa pun (bisa dites oleh `node --test` tanpa React).
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti menyimpan flag "sudah melihat tur" di session atau cookie, bukan di tabel. Bedanya, flag ini disimpan di browser pengguna (`localStorage`),
 * jadi tidak sampai ke MySQL/Postgres.
 *
 * DAFTAR ISI
 * - `WELCOME_SEEN_KEY`, `REMINDER_DISMISSED_KEY` : kunci `localStorage`.
 * - `WELCOME_*`, `REMINDER_*`                    : teks banner.
 * - `FlagStore`, `browserStore`                  : antarmuka penyimpanan dan pengambil `localStorage` yang aman.
 * - `readFlag`, `writeFlag`                      : baca dan tulis penanda.
 * - `WelcomeMode`, `welcomeMode`                 : mode tampil dan penentunya.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa akses `localStorage` dibungkus try/catch?"
 *    Jawab: di mode privat atau saat penyimpanan diblokir/penuh, mengaksesnya bisa melempar galat. Banner tidak boleh merusak halaman, jadi
 *    galat ditelan dan banner boleh muncul lagi.
 * 2. "Kenapa `readFlag` menerima `store` sebagai parameter, bukan memakai `localStorage` langsung?"
 *    Jawab: supaya bisa dites dengan penyimpanan palsu di Node (yang tidak punya `window`).
 * 3. "Apa bedanya mode `full`, `reminder`, dan `none`?"
 *    Jawab: `full` = banner sambutan lengkap; `reminder` = pengingat ringkas bila profil belum lengkap; `none` = tidak ada banner.
 */
/**
 * Banner sambutan di halaman Profil: tampil penuh sekali, sesudah itu hanya pengingat ringkas selama profil belum lengkap.
 *
 * Status "sudah dilihat" dan "pengingat ditutup" disimpan di localStorage dengan penjaga galat (mode privat, kuota,
 * atau penyimpanan yang diblokir tidak boleh merusak halaman). TypeScript murni tanpa React, supaya bisa diuji
 * langsung oleh `node --test`.
 */

// Dua kunci `localStorage`. Akhiran `_v1` = versi; mengganti ke `_v2` akan membuat semua pengguna melihat banner lagi.
export const WELCOME_SEEN_KEY = "applify_profile_welcome_seen_v1";
export const REMINDER_DISMISSED_KEY = "applify_profile_reminder_dismissed_v1"; // kunci localStorage untuk pengingat profil yang sudah ditutup

// Teks banner sambutan penuh (judul, kalimat pembuka, info CV, jaminan tidak ada lamaran terkirim tanpa persetujuan, label tombol tutup).
// Dipisahkan sebagai konstanta supaya teksnya bisa dites dan tidak tersebar di komponen.
export const WELCOME_HEADING = "Selamat datang di Applify";
export const WELCOME_LEAD = "Agar AI bisa menulis lamaran yang pas untukmu, lengkapi profil dulu. Ini cuma sekali."; // kalimat pembuka banner sambutan
export const WELCOME_CV_LINE = "Unggah CV PDF untuk mengisi profil otomatis. Kamu periksa hasilnya dulu sebelum masuk ke profil."; // info unggah CV PDF
export const WELCOME_NO_SEND_LINE = "Tidak ada lamaran yang dikirim sebelum kamu menekan Setujui di halaman Persetujuan."; // jaminan: tidak ada lamaran terkirim sebelum pengguna menekan Setujui
export const WELCOME_CLOSE_LABEL = "Mengerti"; // label tombol penutup banner sambutan

// Teks pengingat ringkas bila profil belum lengkap. Daftar bagian yang kurang ditambahkan oleh komponen setelah `REMINDER_LEAD`.
export const REMINDER_HEADING = "Lanjutkan mengisi profil";
export const REMINDER_LEAD = "Profilmu belum lengkap, jadi draf lamaran AI belum bisa dibuat. Masih kurang:"; // kalimat pengingat profil belum lengkap
export const REMINDER_CLOSE_LABEL = "Tutup"; // label tombol penutup pengingat

/**
 * Antarmuka penyimpanan minimal: dua method `getItem` dan `setItem`, sama seperti `window.localStorage`. Karena TypeScript memeriksa bentuk
 * (structural typing), `localStorage` memenuhi antarmuka ini tanpa perlu dinyatakan, dan penyimpanan palsu di tes pun bisa dipakai.
 */
export interface FlagStore {
  getItem(key: string): string | null; // baca nilai menurut kunci, null bila tidak ada
  setItem(key: string, value: string): void; // simpan nilai menurut kunci
}

/**
 * Mengambil `localStorage` bila bisa dipakai.
 *
 * Nilai kembali: `FlagStore` atau `null`. `null` bila tidak ada `window` (mis. di Node saat tes) atau bila mengakses `window.localStorage` melempar galat.
 * Efek samping: tidak ada.
 * Kalau diubah: tanpa try/catch, pengguna dengan penyimpanan diblokir akan mendapat halaman Profil yang rusak.
 */
/** localStorage bila bisa dipakai, selain itu null. Mengaksesnya saja bisa melempar galat (penyimpanan diblokir). */
export function browserStore(): FlagStore | null {
  try { // akses localStorage bisa melempar galat (mode privat atau diblokir)
    // Di server (tanpa window) atau tanpa localStorage: tidak ada penyimpanan.
    if (typeof window === "undefined" || !window.localStorage) return null;
    // Pakai localStorage browser sebagai FlagStore.
    return window.localStorage;
  } catch { // galat saat mengakses penyimpanan
    // Anggap tidak ada penyimpanan.
    return null;
  }
}

/**
 * Membaca penanda boolean. Nilai kembali: true hanya bila nilai tersimpan tepat "1". Galat apa pun, atau `store` null, dianggap false.
 */
export function readFlag(store: FlagStore | null, key: string): boolean {
  // Tanpa penyimpanan: bendera dianggap belum menyala.
  if (!store) return false;
  try { // pembacaan bisa gagal
    // Bendera menyala hanya bila nilainya persis "1".
    return store.getItem(key) === "1";
  } catch { // galat baca
    // Anggap bendera belum menyala.
    return false;
  }
}

/**
 * Menulis penanda "1". Efek samping: menulis ke `localStorage`. Galat (penyimpanan penuh atau diblokir) ditelan; akibatnya banner boleh muncul lagi,
 * tetapi halaman tetap berjalan.
 */
export function writeFlag(store: FlagStore | null, key: string): void {
  // Tanpa penyimpanan tidak ada yang dikerjakan.
  if (!store) return;
  try { // penulisan bisa gagal
    // Simpan "1" sebagai tanda banner sudah dilihat atau ditutup.
    store.setItem(key, "1");
  } catch { // galat tulis, diabaikan (lihat catatan di bawah)
    // Penyimpanan penuh atau diblokir: banner boleh muncul lagi, halaman tetap jalan.
  }
}

/**
 * Tiga mode tampil banner: `full`, `reminder`, `none`.
 */
export type WelcomeMode = "full" | "reminder" | "none";

/**
 * Menentukan mode tampil banner.
 *
 * Parameter (objek): `welcomeParam` (URL memuat `?welcome=1`), `seen` (banner penuh pernah dilihat), `reminderDismissed` (pengingat sudah ditutup),
 * `incomplete` (profil belum lengkap).
 * Nilai kembali: `WelcomeMode`.
 * Langkah (urutan penting, dicek dari atas): `full` bila `welcomeParam && !seen`; kalau tidak, `reminder` bila `incomplete && !reminderDismissed`; kalau tidak, `none`.
 * Efek samping: tidak ada.
 * Kalau diubah: menukar urutan dua `if` membuat pengguna baru melihat pengingat ringkas alih-alih sambutan penuh.
 */
/**
 * Banner penuh hanya bila datang dari daftar atau masuk pertama (`?welcome=1`) dan belum pernah dilihat. Selain itu
 * pengingat ringkas, hanya bila profil belum lengkap dan pengingat belum ditutup.
 */
export function welcomeMode(input: { welcomeParam: boolean; seen: boolean; reminderDismissed: boolean; incomplete: boolean }): WelcomeMode {
  // Datang dari pendaftaran (parameter welcome di URL) dan belum pernah dilihat: banner penuh.
  if (input.welcomeParam && !input.seen) return "full";
  // Profil belum lengkap dan pengingat belum ditutup: pengingat ringkas.
  if (input.incomplete && !input.reminderDismissed) return "reminder";
  // Selain itu tidak tampil apa-apa.
  return "none";
}

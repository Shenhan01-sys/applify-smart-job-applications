/*
 * BERKAS: src/lib/signOutCleanup.ts
 *
 * PERAN
 * Menghapus data per-pengguna yang tersimpan di browser (sessionStorage dan localStorage) saat pengguna keluar akun,
 * supaya akun berikutnya yang memakai perangkat yang sama tidak mewarisi draf, penanda, atau sambungan ekstensi akun lama.
 * Semua berdasarkan AWALAN nama kunci (prefix).
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil dari src/contexts/AuthContext.tsx, fungsi signOut(): `clearUserBrowserState()` dijalankan dulu, baru
 *   `supabase.auth.signOut()` (atau, di mode mock, hanya mengosongkan state).
 * - Kunci yang dihapus dibuat di berkas lain: draf persetujuan (src/lib/approvalDraft.ts, `applify:approval-draft:<id>`),
 *   draf asesmen Karier Hijau (src/routes/green-career.tsx, kuncinya `applify:green-draft:<id>`), status langganan
 *   (src/lib/subscriptionStore.ts), penanda sambutan profil (src/lib/profileWelcome.ts), dan metadata sambungan ekstensi
 *   (src/lib/extensionWaitReason.ts, awalan `applify_ext_`).
 * - Fungsi ini TIDAK menyentuh token login Supabase; itu urusan `supabase.auth.signOut()`.
 * - Tes: tests/authSignOutCleanup.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti `session()->flush()` saat logout di Laravel, tetapi untuk penyimpanan di sisi browser, bukan sesi server. Tidak ada
 * yang disentuh di database.
 *
 * DAFTAR ISI
 * - BrowserKeyStorage: antarmuka penyimpanan minimal (supaya mudah dites dengan tiruan).
 * - USER_SESSION_PREFIXES, USER_LOCAL_PREFIXES: daftar awalan kunci yang dihapus.
 * - clearMatchingKeys(): menghapus semua kunci berawalan tertentu dari satu penyimpanan.
 * - clearUserBrowserState(): fungsi yang dipanggil saat keluar akun.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa kunci dikumpulkan dulu, baru dihapus?"
 *    Menghapus kunci saat sedang mengulang indeks `storage.key(i)` menggeser indeks sisanya sehingga ada kunci terlewat.
 *    Maka kunci dicatat dulu di array, lalu dihapus dalam loop terpisah.
 * 2. "Mengapa ada try/catch kosong?"
 *    Mengakses storage bisa melempar galat di mode privat atau sandbox. Pembersihan bersifat best effort dan tidak boleh
 *    menggagalkan proses keluar akun.
 * 3. "Mengapa parameter bawaannya memeriksa `typeof window`?"
 *    Supaya berkas aman dijalankan tanpa browser (misalnya oleh `node --test`): di Node tidak ada `window`, dan nilainya null.
 */
/**
 * Pembersih state per-pengguna di browser saat sign-out (audit 47.6 FE-28):
 * menghapus draf persetujuan, draf asesmen Karier Hijau, status simulasi langganan, dan penanda sesi
 * milik pengguna sebelumnya agar akun berikutnya di perangkat yang sama tidak mewarisi state lama.
 */

/**
 * Subset kecil dari Web Storage API (sessionStorage dan localStorage): jumlah item (`length`), kunci pada indeks tertentu
 * (`key(index)`), dan penghapus (`removeItem`). Dibuat sebagai antarmuka sendiri agar tes cukup memakai objek tiruan,
 * tanpa browser. `window.sessionStorage` dan `window.localStorage` otomatis memenuhi bentuk ini.
 */
export interface BrowserKeyStorage {
  length: number; // jumlah kunci tersimpan
  key(index: number): string | null; // nama kunci pada urutan tertentu
  removeItem(key: string): void; // hapus satu kunci
}

/**
 * Awalan kunci sessionStorage yang dihapus: `applify:approval-draft:` (draf persetujuan), `green_career_draft:`, dan
 * `applify:` (semua kunci Applify lain di sessionStorage).
 * Catatan jujur: (1) awalan pertama sudah tercakup oleh `applify:` (pencocokan startsWith), jadi hanya penegas.
 * (2) Draf Karier Hijau yang ada sekarang memakai kunci `applify:green-draft:<id>` (src/routes/green-career.tsx), bukan
 * `green_career_draft:`; draf itu tetap terhapus karena awalan `applify:`. Awalan `green_career_draft:` tampaknya sisa
 * nama kunci lama (alasan pastinya tidak tercatat di kode).
 * Kalau diubah: kunci sessionStorage baru yang tidak berawalan salah satu di sini TIDAK ikut terhapus saat keluar akun
 * (akun berikutnya bisa melihat sisanya).
 */
const USER_SESSION_PREFIXES = [
  "applify:approval-draft:", // draf persetujuan per pengguna
  "green_career_draft:", // draf asesmen karier hijau
  "applify:", // kunci Applify lain di sesi
];

/**
 * Awalan kunci localStorage yang dihapus: penanda sambutan dan pengingat profil, status langganan simulasi, penanda billing,
 * dan metadata sambungan ekstensi `applify_ext_` (akun, waktu ack, waktu habis token; bukan token itu sendiri).
 * Pencarian di src/ tidak menemukan kode yang menulis kunci berawalan `applify_billing`; entri itu mungkin disiapkan untuk
 * fitur penagihan yang belum ada atau sisa kode lama (dugaan).
 * Pencocokan memakai startsWith, sehingga versi bersufiks seperti `applify_profile_welcome_seen_v1` ikut terhapus.
 * Kalau diubah: menghapus `applify_ext_` dari daftar membuat akun berikutnya mewarisi status sambungan ekstensi akun lama.
 */
const USER_LOCAL_PREFIXES = [
  "applify_profile_welcome_seen", // tanda sambutan profil sudah dilihat
  "applify_profile_reminder_dismissed", // tanda pengingat profil ditutup
  "applify_subscription", // data langganan simulasi
  "applify_billing", // data penagihan
  // UAT-048: metadata sambungan ekstensi (akun, waktu ack, waktu habis token). Bukan token. Akun berikutnya tidak mewarisinya.
  "applify_ext_",
];

/**
 * Menghapus semua kunci yang berawalan salah satu prefix dari satu penyimpanan.
 * Parameter: `storage` (boleh null/undefined), `prefixes` (daftar awalan, `readonly string[]` = tidak diubah).
 * Nilai kembali: void (tidak ada).
 * Langkah:
 * 1. storage kosong: keluar.
 * 2. Loop `for (i = 0; i < storage.length; i++)` mencatat kunci yang cocok (`prefixes.some(...)` = ada minimal satu awalan yang
 *    cocok; `k &&` mengabaikan kunci null) ke array `toRemove`.
 * 3. Loop kedua menghapus kunci-kunci itu.
 * Kasus tepi: galat apa pun ditelan oleh `catch` supaya keluar akun tidak gagal.
 * Efek samping: mengubah isi sessionStorage/localStorage.
 */
function clearMatchingKeys(storage: BrowserKeyStorage | null | undefined, prefixes: readonly string[]): void {
  if (!storage) return; // tanpa penyimpanan: tidak melakukan apa pun
  try { // coba baca dan hapus
    // Dikumpulkan dulu, baru dihapus pada loop berikutnya: menghapus saat mengulang menggeser indeks dan melewatkan kunci.
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) { // telusuri semua kunci
      const k = storage.key(i); // nama kunci ke-i
      if (k && prefixes.some((p) => k.startsWith(p))) { // kunci berawalan salah satu prefix:
        toRemove.push(k); // catat untuk dihapus nanti
      }
    }
    // Loop `for...of` melewati tiap nilai array (berbeda dari `for...in` yang melewati kunci).
    for (const k of toRemove) {
      storage.removeItem(k); // hapus (setelah pembacaan selesai agar indeks tidak bergeser)
    }
  } catch { // penyimpanan dibatasi
    // Abaikan jika penyimpanan browser dibatasi (mode privat/sandbox).
  }
}

/**
 * Pintu masuk pembersihan: menghapus state per-pengguna di sessionStorage dan localStorage.
 * Parameter (keduanya opsional, bawaannya penyimpanan browser sungguhan):
 * - session: sessionStorage atau null.
 * - local: localStorage atau null.
 * Nilai bawaan `typeof window !== "undefined" ? window.sessionStorage : null` dievaluasi saat fungsi dipanggil, bukan saat
 * berkas dimuat. Tes memasukkan penyimpanan tiruan lewat parameter ini.
 * Efek samping: menghapus data browser; tidak menyentuh server atau database.
 * Kalau diubah: bila dipanggil SESUDAH supabase.auth.signOut() dan proses itu melempar galat, pembersihan bisa terlewat;
 * karena itu AuthContext memanggilnya lebih dulu.
 */
export function clearUserBrowserState(
  session: BrowserKeyStorage | null = typeof window !== "undefined" ? window.sessionStorage : null, // sessionStorage bila di browser
  local: BrowserKeyStorage | null = typeof window !== "undefined" ? window.localStorage : null, // localStorage bila di browser
): void { // tidak mengembalikan nilai
  clearMatchingKeys(session, USER_SESSION_PREFIXES); // bersihkan kunci milik pengguna di sessionStorage
  clearMatchingKeys(local, USER_LOCAL_PREFIXES); // bersihkan kunci milik pengguna di localStorage
}

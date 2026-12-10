/**
 * settingsProfileFallback.ts : melengkapi kolom identitas yang kosong di halaman Pengaturan Agen dengan data dari Profil Saya.
 *
 * PERAN
 * Pengaturan Agen (`user_automation_settings`) menyimpan data pribadi untuk mengisi formulir lamaran (nama, telepon, kota, LinkedIn, situs).
 * Banyak pengguna sudah mengisi hal yang sama di Profil Saya (`profiles`). Fungsi `mergeIdentityFromProfile` menyalin nilai profil ke
 * kolom pengaturan yang MASIH KOSONG, tanpa menimpa yang sudah diisi. Fungsi ini murni: tidak membaca atau menulis database.
 *
 * POSISI DI ALUR APPLIFY
 * - Dipanggil oleh `src/routes/automation-settings.tsx` di fungsi `loadSettings` (sesudah GET /api/automation/settings dan sesudah baris profil dibaca).
 *   Hasilnya disimpan ke state halaman; jumlah kolom yang terisi dipakai untuk memberi tahu pengguna.
 * - Tipe `AutomationSettings` berasal dari `src/services/automationApi.ts`.
 * - Tes penjaga: `tests/gel8DashboardAndProfileSync.test.ts`.
 * - Tidak menyimpan apa pun ke server: nilai baru baru tersimpan bila pengguna menekan Simpan.
 *
 * ANALOGI LARAVEL / MYSQL
 * Seperti accessor/mutator Eloquent yang memakai nilai cadangan: `$settings->first_name ?: $profile->first_name`. Padanan SQL-nya kira-kira
 * `COALESCE(NULLIF(settings.phone_number,''), profile.phone)`, hanya saja dikerjakan di JavaScript pada data yang sudah dimuat.
 *
 * DAFTAR ISI
 * - `ProfileIdentityRow`        : bentuk baris profil yang dibutuhkan.
 * - `cleanText`, `isBlank`      : pembantu pembersih dan pengecek kosong.
 * - `cityFromLocation`          : mengambil nama kota dari teks lokasi.
 * - `mergeIdentityFromProfile`  : fungsi utama.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Bagaimana kalau pengguna sudah mengisi nomor telepon di Pengaturan Agen?"
 *    Jawab: tidak ditimpa. Syaratnya `isBlank(base[key])`; hanya kolom kosong yang diisi.
 * 2. "Bagaimana nama lengkap dibagi menjadi nama depan dan belakang?"
 *    Jawab: spasi ganda dirapikan, kata pertama menjadi `first_name`, sisanya digabung menjadi `last_name`. Nama satu kata hanya mengisi `first_name`.
 *    Pemecahan ini hanya dilakukan bila KEDUA kolom nama masih kosong.
 * 3. "Apakah kolom gaji ikut disalin?"
 *    Jawab: tidak. Hanya kolom identitas (nama depan dan belakang, telepon, kota, LinkedIn, situs). Kolom numerik gaji dan notice period tidak disentuh.
 */
// `import type` = impor khusus tipe (dihapus saat kompilasi). `AutomationSettings` adalah bentuk objek pengaturan agen (semua bidang opsional).
// `@/` adalah alias folder `src/` (diatur di konfigurasi Vite dan TypeScript), jadi `@/services/automationApi` berarti `src/services/automationApi`.
import type { AutomationSettings } from "@/services/automationApi";

/**
 * Bagian baris `profiles` yang dipakai di sini. Semua bidang bertipe `unknown` (apa saja) karena data datang dari database dan harus
 * diperiksa dulu sebelum dipakai; `?` berarti bidang boleh tidak ada.
 */
export interface ProfileIdentityRow {
  full_name?: unknown;
  phone?: unknown;
  location?: unknown;
  linkedin_url?: unknown;
  portfolio_url?: unknown;
}

/**
 * Mengubah nilai apa pun menjadi teks bersih. Bila bukan string, hasilnya string kosong; bila string, spasi di ujung dibuang (`trim`).
 * Operator ternary `kondisi ? a : b` = if-else satu baris.
 */
const cleanText = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * True bila nilai bukan string atau hanya berisi spasi. Dipakai untuk memutuskan apakah sebuah kolom pengaturan "masih kosong".
 */
const isBlank = (v: unknown): boolean => typeof v !== "string" || v.trim().length === 0;

/**
 * Mengambil nama kota dari teks lokasi bergaya "Yogyakarta, Indonesia".
 *
 * Parameter: `location` (apa saja). Nilai kembali: segmen pertama sebelum koma, atau string kosong.
 * Langkah: bersihkan teks; bila kosong kembalikan kosong; `split(",")[0]` mengambil bagian sebelum koma pertama; `?.trim() ?? ""` memakai
 * optional chaining (`?.` = lewati bila undefined) dan nullish coalescing (`??` = pakai "" bila hasilnya null/undefined).
 * Kalau diubah: bila teks lokasi "Jakarta Selatan" tanpa koma, seluruh teks itu menjadi kota (tidak ada tebakan negara).
 */
/** Ambil nama kota dari teks lokasi (segmen pertama sebelum koma), tanpa menebak negara. */
function cityFromLocation(location: unknown): string {
  const raw = cleanText(location);
  if (!raw) return "";
  const first = raw.split(",")[0]?.trim() ?? "";
  return first;
}

/**
 * Melengkapi kolom identitas kosong di pengaturan agen dari baris profil.
 *
 * Parameter: `settings` (pengaturan saat ini, boleh null), `profile` (baris profil, boleh null).
 * Nilai kembali: objek `{ settings, syncedFields }`. `settings` = salinan pengaturan setelah dilengkapi; `syncedFields` = nama kolom yang diisi
 * dari profil (dipakai pemanggil untuk menghitung dan memberi tahu pengguna).
 * Langkah:
 * 1. Salin pengaturan ke `base` dengan spread (`{ ...(settings ?? {}) }`), sehingga objek asli tidak diubah.
 * 2. Bila profil tidak ada: kembalikan `base` apa adanya.
 * 3. Nama: bila `full_name` ada (spasi berulang dirapikan dengan `replace(/\s+/g, " ")`) dan `first_name` serta `last_name` sama-sama kosong,
 *    kata pertama menjadi `first_name` dan sisanya `last_name`.
 * 4. Pasangan lain dalam satu tabel `pairs`: telepon -> `phone_number`, kota (dari `location`) -> `current_city`, `linkedin_url` -> `linkedin_url`,
 *    `portfolio_url` -> `website`. Tiap pasangan hanya diisi bila nilai profil tidak kosong DAN kolom pengaturannya masih kosong.
 * Efek samping: tidak ada (fungsi murni).
 * Kalau diubah: menghapus pemeriksaan `isBlank(base[key])` membuat data profil menimpa isian pengguna di Pengaturan Agen; menambah kolom ke `pairs`
 * otomatis ikut disinkronkan.
 */
/**
 * E2E-06: Lengkapi kolom identitas yang kosong di Pengaturan Agen dari baris Profil Saya (`/profile`).
 * Kolom yang sudah diisi di Pengaturan Agen selalu menang, dan kolom numerik gaji/notice period tidak disentuh.
 */
export function mergeIdentityFromProfile(
  settings: AutomationSettings | null | undefined,
  profile: ProfileIdentityRow | null | undefined,
): { settings: AutomationSettings; syncedFields: string[] } {
  const base: AutomationSettings = { ...(settings ?? {}) };
  if (!profile) return { settings: base, syncedFields: [] };

  const syncedFields: string[] = [];
  const fullName = cleanText(profile.full_name).replace(/\s+/g, " ");
  if (fullName && isBlank(base.first_name) && isBlank(base.last_name)) {
    // Destructuring dengan "rest": `first` = elemen pertama array, `rest` = array berisi sisanya. Dari "Hans Gunawan" -> first "Hans", rest ["Gunawan"].
    const [first, ...rest] = fullName.split(" ");
    if (first) {
      base.first_name = first;
      syncedFields.push("first_name");
    }
    if (rest.length > 0) {
      base.last_name = rest.join(" ");
      syncedFields.push("last_name");
    }
  }

  // Tupel `[kunci, nilai]`: tipe `[keyof AutomationSettings, unknown]` berarti elemen pertama harus nama bidang yang valid di `AutomationSettings`
  // (TypeScript menolak salah ketik), elemen kedua boleh apa saja.
  const pairs: Array<[keyof AutomationSettings, unknown]> = [
    ["phone_number", profile.phone],
    ["current_city", cityFromLocation(profile.location)],
    ["linkedin_url", profile.linkedin_url],
    ["website", profile.portfolio_url],
  ];
  for (const [key, raw] of pairs) {
    const val = cleanText(raw);
    if (val && isBlank(base[key])) {
      // Type assertion `as Record<string, unknown>`: memberi tahu TypeScript bahwa `base` boleh diberi nilai lewat kunci dinamis. Perlu karena tiap kolom
      // `AutomationSettings` punya tipe berbeda (teks atau angka), sehingga TypeScript tidak mengizinkan penugasan dinamis tanpa pelonggaran ini. `String(key)`
      // mengubah kunci menjadi teks untuk daftar `syncedFields`.
      (base as Record<string, unknown>)[key] = val;
      syncedFields.push(String(key));
    }
  }

  return { settings: base, syncedFields };
}

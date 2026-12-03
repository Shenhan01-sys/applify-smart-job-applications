/**
 * Teks lokasi pada pencarian lowongan (/jobs "Cari lowongan baru" dan Pengaturan Agen). Murni, supaya bisa dites dengan `node --test`.
 *
 * Aturan backend (POST /api/automation/search, services/automation.service.ts): isian kota di kolom, lalu "Lokasi pencarian" di
 * Pengaturan Agen, lalu bawaan "Indonesia, Remote" = lowongan di Indonesia ATAU remote yang tidak dibatasi ke negara lain.
 * "any" berarti semua lokasi. Kolom yang bertanda "(opsional)" tidak boleh diam-diam membatasi pencarian, jadi UI menyebut
 * persis apa yang akan dicari.
 */

export const LOCATION_LABEL = "Kota atau lokasi (opsional)";
export const LOCATION_PLACEHOLDER = "Mis. Jakarta, Remote, atau any";
/** Isi kolom yang berarti semua lokasi, tanpa penyaring. */
export const LOCATION_ANY = "any";

export const LOCATION_HINT_DEFAULT =
  "Kosong = lowongan di Indonesia dan lowongan remote yang bisa diambil dari Indonesia (remote khusus negara lain tidak ikut). Ketik any untuk semua lokasi.";

const cleaned = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Penjelasan di bawah kolom lokasi. `savedLocation` = search_location dari Pengaturan Agen. */
export function locationHint(savedLocation?: unknown): string {
  const saved = cleaned(savedLocation);
  if (!saved) return LOCATION_HINT_DEFAULT;
  if (/^(any|all|semua)$/i.test(saved)) return "Kosong = semua lokasi, sesuai Pengaturan Agen.";
  return `Kosong = memakai lokasi dari Pengaturan Agen: ${saved}. Ketik any untuk semua lokasi.`;
}

/**
 * Kalimat tambahan saat pencarian tidak menemukan apa pun. Hanya muncul bila lokasi ikut membatasi hasil
 * (bukan "any"), supaya pengguna tahu cara melonggarkannya, bukan mengira lowongannya memang tidak ada.
 */
export function noResultLocationTip(typedLocation?: unknown, savedLocation?: unknown): string {
  const typed = cleaned(typedLocation);
  const effective = typed || cleaned(savedLocation);
  if (/^(any|all|semua)$/i.test(effective)) return "";
  if (!effective) return " Pencarian tadi hanya memuat lowongan di Indonesia dan remote yang bisa diambil dari Indonesia. Ketik any di kolom lokasi untuk melihat semua lokasi.";
  return ` Pencarian tadi dibatasi ke lokasi: ${effective}. Ketik any di kolom lokasi untuk melihat semua lokasi.`;
}

export const SETTINGS_LOCATION_PLACEHOLDER = "Mis. Jakarta, Remote, atau any";
export const SETTINGS_LOCATION_HINT =
  "Pisahkan beberapa tempat dengan koma, mis. Jakarta, Remote. Kosong = Indonesia dan remote yang bisa diambil dari Indonesia. Ketik any untuk semua lokasi. Kolom kota di halaman Lowongan mengalahkan isian ini.";

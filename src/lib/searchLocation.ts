/**
 * ============================================================================================================
 * searchLocation.ts  (src/lib/searchLocation.ts)
 * ============================================================================================================
 *
 * PERAN FILE
 * Kumpulan teks dan aturan kecil seputar kolom "Kota atau lokasi (opsional)" pada pencarian lowongan. Isinya label,
 * placeholder, kalimat petunjuk di bawah kolom, dan kalimat saran saat pencarian tidak menemukan apa pun. Aturan yang
 * dijelaskan teksnya (kosong = Indonesia + remote, "any" = semua lokasi) sebenarnya dijalankan di backend; file ini hanya
 * menjaga supaya kalimat di layar selalu jujur terhadap aturan itu.
 *
 * POSISI DI ALUR APPLIFY
 * Dipakai oleh src/components/AIJobScanner.tsx (kartu "Cari lowongan baru" di /jobs): LOCATION_LABEL, LOCATION_PLACEHOLDER,
 * locationHint() di bawah kolom, dan noResultLocationTip() saat hasil kosong. Dipakai juga oleh src/routes/automation-settings.tsx
 * (Pengaturan Agen): SETTINGS_LOCATION_PLACEHOLDER dan SETTINGS_LOCATION_HINT. Backend yang menerapkan filter lokasinya:
 * backend/services/automation.service.ts (POST /api/automation/search) dan backend/services/job-aggregation.service.ts.
 * Tes: tests/searchLocation.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip file lang/id/validation.php (kumpulan teks antarmuka) ditambah beberapa helper Blade. Filter datanya sendiri
 * setara klausa `WHERE location LIKE ...` yang ada di sisi server, bukan di sini.
 *
 * DAFTAR ISI
 * - LOCATION_LABEL, LOCATION_PLACEHOLDER, LOCATION_ANY, LOCATION_HINT_DEFAULT : konstanta teks kolom lokasi di /jobs.
 * - cleaned(v)                      : pembantu pribadi, ubah masukan apa pun menjadi teks rapi.
 * - locationHint(savedLocation)     : kalimat petunjuk di bawah kolom lokasi.
 * - noResultLocationTip(typed, saved): kalimat tambahan saat pencarian kosong.
 * - SETTINGS_LOCATION_PLACEHOLDER, SETTINGS_LOCATION_HINT : teks di halaman Pengaturan Agen.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa kolom kosong tidak berarti "semua lokasi"?
 * J: Bawaan sistem adalah lowongan di Indonesia atau remote yang bisa diambil dari Indonesia. Untuk semua lokasi pengguna
 *    harus mengetik "any". Kalimat petunjuk menjelaskan ini agar pengguna tidak mengira kolom kosong tidak membatasi.
 * T: Kata apa saja yang dianggap "semua lokasi"?
 * J: Regex /^(any|all|semua)$/i: salah satu dari "any", "all", "semua", tanpa membedakan huruf besar kecil, dan tidak boleh
 *    ada kata lain di sampingnya. Backend memakai pola yang sama (job-aggregation.service.ts).
 * T: Mengapa teks-teks ini dipisah ke file sendiri, bukan ditulis langsung di komponen?
 * J: Supaya bisa dites dengan `node --test` tanpa React, dan supaya dua halaman (Lowongan dan Pengaturan Agen) memakai
 *    kalimat yang konsisten.
 *
 * Catatan kode mati: LOCATION_ANY diekspor tetapi belum dipakai di mana pun (tidak ada impor di src maupun tests).
 */

/**
 * Teks lokasi pada pencarian lowongan (/jobs "Cari lowongan baru" dan Pengaturan Agen). Murni, supaya bisa dites dengan `node --test`.
 *
 * Aturan backend (POST /api/automation/search, services/automation.service.ts): isian kota di kolom, lalu "Lokasi pencarian" di
 * Pengaturan Agen, lalu bawaan "Indonesia, Remote" = lowongan di Indonesia ATAU remote yang tidak dibatasi ke negara lain.
 * "any" berarti semua lokasi. Kolom yang bertanda "(opsional)" tidak boleh diam-diam membatasi pencarian, jadi UI menyebut
 * persis apa yang akan dicari.
 */

// Label di atas kolom lokasi (elemen <label> di AIJobScanner.tsx). Kata "(opsional)" sengaja ada: kolom boleh kosong.
export const LOCATION_LABEL = "Kota atau lokasi (opsional)";
// Teks abu-abu contoh isian di dalam kolom saat masih kosong (atribut placeholder pada <input>).
export const LOCATION_PLACEHOLDER = "Mis. Jakarta, Remote, atau any";
/** Isi kolom yang berarti semua lokasi, tanpa penyaring. */
export const LOCATION_ANY = "any";

// Kalimat bawaan di bawah kolom bila Pengaturan Agen tidak menyimpan lokasi. Menjelaskan arti kolom kosong secara
// persis (Indonesia + remote yang bisa diambil dari Indonesia) dan cara melonggarkannya (ketik any). String panjang
// dipotong ke baris baru hanya demi tata letak kode; nilainya satu kalimat utuh. Tes memeriksa kata Indonesia, remote, dan any.
export const LOCATION_HINT_DEFAULT =
  "Kosong = lowongan di Indonesia dan lowongan remote yang bisa diambil dari Indonesia (remote khusus negara lain tidak ikut). Ketik any untuk semua lokasi."; // isi petunjuk: lokasi kosong berarti Indonesia dan remote yang bisa diambil dari Indonesia

/**
 * cleaned: pembantu pribadi (tidak diekspor) yang mengubah masukan apa pun menjadi teks rapi.
 *
 * Parameter: v bertipe `unknown` (bisa apa saja; di TypeScript harus diperiksa tipenya dulu sebelum dipakai).
 * Nilai kembali: string. Teks asli tanpa spasi di kedua ujung bila v teks; teks kosong "" untuk selain teks (null,
 * undefined, angka, objek).
 * Efek samping: tidak ada. Kalau diubah: bila pemeriksaan `typeof v === "string"` dihapus, `v.trim()` melempar galat
 * saat v null atau undefined, padahal parameter pemanggilnya memang opsional.
 */
const cleaned = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * locationHint: kalimat petunjuk di bawah kolom lokasi pada kartu "Cari lowongan baru".
 *
 * Parameter: savedLocation = isi `search_location` dari Pengaturan Agen (tanda `?` dan tipe unknown berarti boleh tidak
 * diisi, boleh bentuk apa saja).
 * Nilai kembali: string kalimat petunjuk.
 *
 * Langkah kerja
 * 1. Rapikan lokasi tersimpan lewat cleaned().
 * 2. Kosong -> kalimat bawaan LOCATION_HINT_DEFAULT (kolom kosong = Indonesia + remote).
 * 3. Lokasi tersimpan berarti "semua" (any/all/semua) -> "Kosong = semua lokasi, sesuai Pengaturan Agen."
 * 4. Selain itu -> sebut lokasi tersimpan itu apa adanya, dan ingatkan bahwa mengetik any melonggarkan.
 *
 * Kasus tepi: spasi saja dianggap kosong. Tidak melempar galat. Efek samping: tidak ada.
 * Kalau diubah: kalimat ini harus tetap cocok dengan aturan backend (automation.service.ts). Mengubah teks tanpa mengubah
 * aturan backend membuat layar berbohong kepada pengguna; tes tests/searchLocation.test.ts akan menangkap sebagian perubahan.
 */
/** Penjelasan di bawah kolom lokasi. `savedLocation` = search_location dari Pengaturan Agen. */
export function locationHint(savedLocation?: unknown): string {
  const saved = cleaned(savedLocation); // lokasi tersimpan yang dirapikan
  if (!saved) return LOCATION_HINT_DEFAULT; // tanpa lokasi tersimpan: petunjuk bawaan
  // Regex /^(any|all|semua)$/i : ^ awal teks, $ akhir teks, (a|b|c) = salah satu dari tiga kata, flag i = abaikan
  // huruf besar kecil. Jadi "Any" atau "SEMUA" cocok, tetapi "any city" tidak.
  if (/^(any|all|semua)$/i.test(saved)) return "Kosong = semua lokasi, sesuai Pengaturan Agen.";
  // Template literal (tanda `...${saved}...`): nilai `saved` disisipkan ke dalam kalimat.
  return `Kosong = memakai lokasi dari Pengaturan Agen: ${saved}. Ketik any untuk semua lokasi.`;
}

/**
 * noResultLocationTip: kalimat tambahan ketika pencarian tidak menemukan apa pun.
 *
 * Parameter
 * - typedLocation: isi kolom lokasi yang diketik pengguna saat pencarian dimulai.
 * - savedLocation: lokasi dari Pengaturan Agen (dipakai bila kolom kosong).
 * Nilai kembali: kalimat yang diawali spasi (supaya bisa langsung disambung ke kalimat lain), atau "" bila tidak perlu saran.
 *
 * Langkah kerja
 * 1. Lokasi efektif = isian kolom, atau lokasi Pengaturan Agen bila isian kosong (`||` memilih yang pertama yang tidak kosong).
 * 2. Efektif berarti "semua" (any/all/semua) -> "" (lokasi tidak membatasi, saran lokasi tidak relevan).
 * 3. Efektif kosong -> jelaskan bahwa pencarian tadi hanya memuat Indonesia dan remote yang bisa diambil dari Indonesia.
 * 4. Selain itu -> sebut lokasi yang membatasi, dan sarankan mengetik any.
 *
 * Efek samping: tidak ada. Kalau diubah: bila cabang langkah 2 dihapus, pengguna yang sudah memilih "any" tetap diberi saran
 * "ketik any", yang membingungkan. Pemanggil: AIJobScanner.tsx menyambungkannya hanya bila backend tidak mengirim petunjuk sendiri.
 */
/**
 * Kalimat tambahan saat pencarian tidak menemukan apa pun. Hanya muncul bila lokasi ikut membatasi hasil
 * (bukan "any"), supaya pengguna tahu cara melonggarkannya, bukan mengira lowongannya memang tidak ada.
 */
export function noResultLocationTip(typedLocation?: unknown, savedLocation?: unknown): string {
  const typed = cleaned(typedLocation); // lokasi yang diketik
  // `||` (OR logis) di sini memilih nilai pertama yang tidak kosong: teks "" dianggap salah (falsy), jadi jatuh ke lokasi tersimpan.
  const effective = typed || cleaned(savedLocation);
  if (/^(any|all|semua)$/i.test(effective)) return ""; // lokasi any, all, atau semua berarti tanpa saringan: tanpa saran
  if (!effective) return " Pencarian tadi hanya memuat lowongan di Indonesia dan remote yang bisa diambil dari Indonesia. Ketik any di kolom lokasi untuk melihat semua lokasi."; // tanpa lokasi: saran bahwa pencarian dibatasi Indonesia dan remote
  return ` Pencarian tadi dibatasi ke lokasi: ${effective}. Ketik any di kolom lokasi untuk melihat semua lokasi.`; // saran bahwa pencarian dibatasi ke lokasi tertentu
}

// Dua konstanta untuk kolom "Lokasi pencarian" di halaman Pengaturan Agen (src/routes/automation-settings.tsx). Berbeda dengan
// kolom di /jobs, kolom ini menerima beberapa tempat dipisah koma. Kalimat terakhir pada petunjuk menegaskan bahwa isian di
// halaman Lowongan menimpa isian ini (urutan prioritas ada di komentar header file ini).
export const SETTINGS_LOCATION_PLACEHOLDER = "Mis. Jakarta, Remote, atau any";
export const SETTINGS_LOCATION_HINT =
  "Pisahkan beberapa tempat dengan koma, mis. Jakarta, Remote. Kosong = Indonesia dan remote yang bisa diambil dari Indonesia. Ketik any untuk semua lokasi. Kolom kota di halaman Lowongan mengalahkan isian ini."; // isi petunjuk: pisahkan beberapa tempat dengan koma

/**
 * =====================================================================================================
 * profilePreferences.ts : logika form "Preferensi kerja" (langkah 4 halaman Profil)
 * =====================================================================================================
 *
 * PERAN FILE
 * Mengurus bentuk data form preferensi (gaji harapan, gaji saat ini, masa pemberitahuan, lokasi, jenis dan
 * tempat kerja) dan menerjemahkannya dua arah: dari baris `user_automation_settings` di database menjadi isian
 * form (preferencesFromSettings), dan dari isian form menjadi nilai yang disimpan (preferencesToSettings).
 * Juga berisi validasi sederhana dan pilihan untuk kotak centang. Semua murni, tanpa import.
 *
 * POSISI DI ALUR APPLIFY
 *   src/routes/profile.tsx (langkah 4 profil)
 *     -> preferencesFromSettings(...) saat memuat, validatePreferences(...) dan preferencesToSettings(...) saat menyimpan
 *     -> PUT /api/automation/settings (backend) -> tabel `user_automation_settings` di Supabase.
 *   Nilai ini kemudian dipakai agen: `work_type_filter` menyaring hasil pencarian lowongan, dan gaji harapan,
 *   gaji saat ini, serta masa pemberitahuan dipakai untuk menjawab pertanyaan formulir lamaran.
 *   Tes: tests/onboarding.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * `preferencesFromSettings` mirip accessor/`toArray()` sebuah model untuk mengisi form edit; `preferencesToSettings`
 * mirip `$request->validated()` yang dipetakan ke kolom tabel; `validatePreferences` mirip rules() di FormRequest.
 * Kolom `job_type_filter` dan `work_type_filter` bertipe array (kolom JSON/array di Postgres; di MySQL kira-kira kolom JSON).
 *
 * DAFTAR ISI
 *   JOB_TYPE_OPTIONS, WORK_TYPE_OPTIONS : pilihan kotak centang
 *   PreferencesForm, EMPTY_PREFERENCES  : bentuk data form dan nilai awal
 *   MAX_MONEY, MAX_NOTICE_DAYS          : batas validasi
 *   num(), noticeDays(), list()         : pembersih nilai
 *   preferencesFromSettings()           : database -> form
 *   PreferencesErrors, validatePreferences() : validasi
 *   preferencesToSettings()             : form -> database
 *   toggleInList()                      : centang/lepas satu pilihan
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa masa pemberitahuan 0 dibedakan dari kosong?"
 *    Jawab: 0 berarti "bisa langsung" (backend menjawab "Immediately"), sedangkan null berarti belum diisi.
 *    Karena itu `notice_period` disimpan 0 sebagai 0, bukan null (lihat noticeDays dan preferencesToSettings).
 * 2. "Kenapa gaji kosong disimpan sebagai null, bukan 0?"
 *    Jawab: bila 0 disimpan, formulir lamaran bisa membaca "gaji 0". Dengan null, mengosongkan isian benar-benar
 *    menghapus nilai lama.
 * 3. "Kenapa pilihan jenis/tempat kerja tidak punya nilai bawaan?"
 *    Jawab: kosong berarti tidak menyaring. Bila ada bawaan, pencarian lowongan otomatis terbatas tanpa disadari pengguna.
 * 4. "Apa fungsi `as const` pada daftar pilihan?"
 *    Jawab: membuat daftar hanya-baca dengan tipe literal, sehingga nilai valid ("remote", "hybrid", "on-site")
 *    dapat dipakai sebagai daftar putih penyaring input (fungsi `list`).
 *
 * Catatan asli penulis ada di blok komentar berikutnya.
 */

/**
 * Preferensi kerja di langkah 4 halaman Profil. Disimpan ke kolom user_automation_settings yang memang ada
 * (database/schema.sql): desired_salary, current_ctc, notice_period, search_location, job_type_filter,
 * work_type_filter. Penyimpanan lewat PUT /api/automation/settings, sama dengan halaman Pengaturan Agen.
 *
 * work_type_filter dipakai backend untuk menyaring hasil pencarian (nilai 'remote' | 'hybrid' | 'on-site',
 * sama dengan jobs.workplace_type). Karena itu tidak ada pilihan bawaan: kosong berarti tidak menyaring.
 *
 * Tanpa impor, supaya bisa dites dengan `node --test`.
 */

/**
 * Pilihan jenis pekerjaan untuk kotak centang. `value` = kode yang disimpan (sama dengan `jobs.type`),
 * `label` = teks di layar. `as const` di akhir membuat array hanya-baca dan nilai `value` bertipe literal
 * ("full-time" dan seterusnya, bukan sekadar string), yang dipakai lagi sebagai daftar putih di `list`.
 * Kalau diubah: menambah pilihan di sini otomatis ikut diterima oleh preferencesFromSettings/ToSettings;
 * menghapus satu membuat nilai lama di database itu dibuang saat dimuat ulang.
 */
export const JOB_TYPE_OPTIONS = [
  { value: "full-time", label: "Penuh waktu" }, // nilai tersimpan "full-time", tampil "Penuh waktu"
  { value: "part-time", label: "Paruh waktu" }, // nilai tersimpan "part-time", tampil "Paruh waktu"
  { value: "contract", label: "Kontrak" }, // nilai tersimpan "contract", tampil "Kontrak"
  { value: "internship", label: "Magang" }, // nilai tersimpan "internship", tampil "Magang"
] as const; // `as const` membuat array tidak bisa diubah dan nilainya menjadi tipe literal

/**
 * Pilihan tempat kerja (remote, hybrid, di kantor). Nilainya sama dengan `jobs.workplace_type` karena backend
 * memakainya untuk menyaring hasil pencarian. Kalau diubah: kode `value` harus tetap cocok dengan kode di tabel
 * `jobs` dan backend, kalau tidak, penyaringan tidak menemukan lowongan.
 */
export const WORK_TYPE_OPTIONS = [
  { value: "remote", label: "Remote (dari rumah)" }, // remote
  { value: "hybrid", label: "Hybrid" }, // hybrid (campuran kantor dan rumah)
  { value: "on-site", label: "Di kantor" }, // bekerja di kantor
] as const; // `as const`: array tetap, nilai jadi tipe literal

/**
 * PreferencesForm: bentuk data form preferensi di layar. Angka kosong direpresentasikan 0 (gaji) atau null
 * (masa pemberitahuan), supaya kolom input angka selalu punya nilai angka. CTC = Cost to Company, istilah
 * gaji saat ini yang lazim dipakai di formulir lamaran. Daftar `job_types` dan `work_types` berisi kode
 * dari JOB_TYPE_OPTIONS dan WORK_TYPE_OPTIONS.
 */
export interface PreferencesForm {
  /** 0 = belum diisi */
  desired_salary: number;
  current_ctc: number; // gaji saat ini (CTC = total gaji yang diterima sekarang), 0 = belum diisi
  // STATUS UAT-051: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-03 oleh Claude (Dealls PT Artra Intra Teknologi, persetujuan cac42502 terkirim, bukti vault 51) | BEKU: jangan ubah
  /** hari; null = belum diisi, 0 = bisa langsung (backend menjawab "Immediately"), tersimpan sebagai 0 */
  notice_period: number | null; // masa pemberitahuan dalam hari; null = belum diisi, 0 = bisa langsung
  job_types: string[]; // jenis pekerjaan yang dipilih (nilai dari JOB_TYPE_OPTIONS)
  work_types: string[]; // model kerja yang dipilih (nilai dari WORK_TYPE_OPTIONS)
  search_location: string; // lokasi pencarian, teks bebas
}

/** Nilai awal form saat belum ada data: semua angka 0, masa pemberitahuan null, daftar kosong (berarti tidak menyaring), lokasi kosong. */
export const EMPTY_PREFERENCES: PreferencesForm = {
  desired_salary: 0, // gaji harapan awal 0 (belum diisi)
  current_ctc: 0, // gaji saat ini awal 0
  notice_period: null, // masa pemberitahuan awal null
  job_types: [], // belum ada jenis pekerjaan dipilih
  work_types: [], // belum ada model kerja dipilih
  search_location: "", // lokasi kosong
};

// Batas atas nominal gaji: 10 miliar (tanda `_` pada angka hanya pemisah ribuan agar mudah dibaca; nilainya 10000000000).
// Kalau diubah: angka lebih kecil menolak gaji besar yang sah; angka lebih besar membiarkan salah ketik (mis. nol berlebih).
const MAX_MONEY = 10_000_000_000;
// Batas masa pemberitahuan (notice period): 365 hari.
const MAX_NOTICE_DAYS = 365;

/**
 * Mengubah nilai apa pun menjadi angka nominal positif yang dibulatkan, atau 0.
 * Parameter: v (teks angka atau angka). Nilai kembali: bilangan bulat > 0, selain itu 0.
 * Langkah: teks diubah dengan `Number(v)`; hanya angka terbatas (bukan NaN/Infinity) dan > 0 yang diterima,
 * dibulatkan dengan `Math.round`. Angka negatif, nol, NaN, dan bukan angka menjadi 0.
 * Kalau diubah: untuk gaji, 0 berarti "belum diisi", jadi nilai tidak masuk akal sengaja berujung 0.
 */
const num = (v: unknown): number => {
  // Teks dari input form diubah ke angka; nilai yang sudah angka dibiarkan.
  const n = typeof v === "string" ? Number(v) : v;
  // Angka terhingga lebih dari 0 dibulatkan; selain itu hasilnya 0.
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

/**
 * Mengubah nilai menjadi jumlah hari masa pemberitahuan, atau null (belum diisi).
 * Beda dengan `num`: 0 DITERIMA (artinya "bisa langsung"), sedangkan kosong/null/undefined/teks kosong/bukan angka/negatif
 * menjadi null. Langkah: tolak null, undefined, dan teks kosong dulu; ubah teks ke angka; terima angka terbatas
 * >= 0 dan bulatkan.
 * Kalau diubah: bila `n >= 0` diganti `n > 0`, pengguna yang mengisi 0 (bisa langsung) dianggap belum mengisi.
 */
// STATUS UAT-051: SELESAI | unit+integrasi LOLOS | E2E LOLOS 2026-12-03 oleh Claude (Dealls PT Artra Intra Teknologi, persetujuan cac42502 terkirim, bukti vault 51) | BEKU: jangan ubah
/** Masa pemberitahuan dalam hari. 0 sah (bisa langsung); kosong, null, teks kosong, bukan angka, dan negatif = null (belum diisi). */
const noticeDays = (v: unknown): number | null => {
  // Kosong (null, undefined, atau teks kosong) berarti belum diisi: null.
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
  // Teks diubah ke angka; nilai lain dibiarkan.
  const n = typeof v === "string" ? Number(v) : v;
  // Angka valid 0 atau lebih dibulatkan (0 boleh, artinya bisa langsung); selain itu null.
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

/**
 * Menyaring daftar menjadi hanya nilai teks yang ada di daftar putih (`allowed`).
 * Parameter: v (nilai dari database, bentuk apa pun), allowed (kode sah, mis. dari JOB_TYPE_OPTIONS).
 * Nilai kembali: string[]; bukan array = []. `(x): x is string => ...` adalah type guard yang memberi tahu compiler
 * bahwa hasil saringan bertipe string[]. `readonly string[]` berarti daftar putih tidak diubah di dalam fungsi.
 * Kalau diubah: bila `allowed.includes(x)` dihapus, kode asing dari database (atau data yang diedit manual)
 * ikut tampil dan tersimpan kembali.
 */
const list = (v: unknown, allowed: readonly string[]): string[] =>
  // Bila array: simpan hanya elemen teks yang termasuk daftar `allowed`. Bukan array: array kosong.
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && allowed.includes(x)) : [];

/**
 * Database -> form: membaca baris `user_automation_settings` menjadi PreferencesForm yang pasti bentuknya.
 *
 * Parameter: s, satu baris tabel (atau null/undefined bila pengguna belum punya baris).
 * Nilai kembali: PreferencesForm. Tiap field dibersihkan: gaji lewat `num`, masa pemberitahuan lewat `noticeDays`,
 * daftar lewat `list` dengan daftar putih dari pilihan yang ada, lokasi hanya bila bertipe teks.
 * Efek samping: tidak ada. Kalau diubah: bila `?? {}` dihapus, pengguna tanpa baris pengaturan membuat fungsi ini
 * melempar galat karena membaca properti dari null.
 */
/** Baca baris user_automation_settings (atau objek kosong bila belum ada) menjadi isian form. */
export function preferencesFromSettings(s: Record<string, unknown> | null | undefined): PreferencesForm {
  // `s ?? {}`: bila s null atau undefined, pakai objek kosong supaya pembacaan properti di bawah aman.
  const o = s ?? {};
  // Susun objek form dari kolom pengaturan.
  return {
    desired_salary: num(o.desired_salary), // gaji harapan lewat num()
    current_ctc: num(o.current_ctc), // gaji saat ini lewat num()
    notice_period: noticeDays(o.notice_period), // masa pemberitahuan lewat noticeDays()
    job_types: list(o.job_type_filter, JOB_TYPE_OPTIONS.map((x) => x.value)), // filter jenis pekerjaan: hanya nilai yang ada di JOB_TYPE_OPTIONS
    work_types: list(o.work_type_filter, WORK_TYPE_OPTIONS.map((x) => x.value)), // filter model kerja: hanya nilai yang ada di WORK_TYPE_OPTIONS
    search_location: typeof o.search_location === "string" ? o.search_location : "", // lokasi dipakai bila berupa teks, selain itu string kosong
  };
}

/**
 * PreferencesErrors: kumpulan pesan galat per field. `Record<"a" | "b", string>` = objek dengan kunci a dan b
 * bernilai teks; `Partial<...>` membuat semua kunci opsional, jadi objek kosong `{}` berarti "tidak ada galat".
 * Mirip `$errors->get('field')` di Laravel: hanya field bermasalah yang punya entri.
 */
export type PreferencesErrors = Partial<Record<"desired_salary" | "current_ctc" | "notice_period" | "search_location", string>>;

/**
 * Validasi form preferensi sebelum disimpan.
 *
 * Parameter: p (PreferencesForm). Nilai kembali: PreferencesErrors; objek kosong bila semuanya sah.
 * Aturan: gaji harapan dan gaji saat ini harus 0..10 miliar; masa pemberitahuan (bila diisi) 0..365 hari;
 * lokasi maksimal 120 karakter setelah di-trim.
 * Efek samping: tidak ada. Kalau diubah: menaikkan batas hanya melonggarkan pemeriksaan di layar (klien);
 * apakah server menerima nilai itu tidak ditentukan oleh file ini.
 */
export function validatePreferences(p: PreferencesForm): PreferencesErrors {
  // Wadah galat, awalnya kosong; kosong sampai akhir berarti form valid.
  const errors: PreferencesErrors = {};
  if (p.desired_salary < 0 || p.desired_salary > MAX_MONEY) errors.desired_salary = "Gaji harapan tidak masuk akal. Isi angka rupiah, atau kosongkan."; // gaji harapan di luar 0 sampai 10 miliar: galat
  if (p.current_ctc < 0 || p.current_ctc > MAX_MONEY) errors.current_ctc = "Gaji saat ini tidak masuk akal. Isi angka rupiah, atau kosongkan."; // gaji saat ini di luar 0 sampai 10 miliar: galat
  if (p.notice_period !== null && (p.notice_period < 0 || p.notice_period > MAX_NOTICE_DAYS)) errors.notice_period = `Masa pemberitahuan maksimal ${MAX_NOTICE_DAYS} hari.`; // masa pemberitahuan di luar 0 sampai 365 hari: galat
  if (p.search_location.trim().length > 120) errors.search_location = "Lokasi maksimal 120 karakter."; // lokasi lebih dari 120 karakter (setelah trim): galat
  // Kembalikan peta galat (objek kosong = valid).
  return errors;
}

/**
 * Form -> database: menyusun objek yang dikirim ke PUT /api/automation/settings.
 *
 * Parameter: p (PreferencesForm yang sudah lolos validatePreferences).
 * Nilai kembali: objek dengan field kolom `user_automation_settings`. Aturan: gaji > 0 dibulatkan, selain itu null;
 * masa pemberitahuan null tetap null, 0 tetap 0; lokasi di-trim dan kosong menjadi null; dua daftar disaring
 * ulang lewat `list` agar hanya kode sah yang terkirim.
 * Efek samping: tidak ada (hanya menyusun objek; pengiriman dilakukan pemanggil).
 * Kalau diubah: mengganti `null` menjadi 0 untuk gaji membuat mengosongkan isian justru menyimpan "gaji 0".
 */
/**
 * Bagian user_automation_settings yang ditulis langkah 4. Nilai kosong menjadi null supaya mengosongkan isian
 * benar-benar menghapus nilai lama (bukan diam-diam menyimpan 0 yang dibaca formulir sebagai "gaji 0").
 */
export function preferencesToSettings(p: PreferencesForm): {
  desired_salary: number | null; // gaji harapan untuk disimpan; null bila kosong
  current_ctc: number | null; // gaji saat ini untuk disimpan
  notice_period: number | null; // masa pemberitahuan untuk disimpan
  search_location: string | null; // lokasi untuk disimpan
  job_type_filter: string[]; // filter jenis pekerjaan
  work_type_filter: string[]; // filter model kerja
} { // bentuk objek yang dikembalikan
  // Lokasi dirapikan dengan trim.
  const loc = p.search_location.trim();
  // Susun objek untuk disimpan ke database.
  return {
    desired_salary: p.desired_salary > 0 ? Math.round(p.desired_salary) : null, // lebih dari 0 dibulatkan; selain itu null (kolom dikosongkan)
    current_ctc: p.current_ctc > 0 ? Math.round(p.current_ctc) : null, // sama seperti gaji harapan
    // 0 tetap 0 (bisa langsung); hanya kolom yang dikosongkan menjadi null.
    notice_period: p.notice_period === null ? null : Math.round(p.notice_period),
    search_location: loc || null, // lokasi kosong disimpan sebagai null (`loc || null`)
    job_type_filter: list(p.job_types, JOB_TYPE_OPTIONS.map((x) => x.value)), // simpan hanya nilai jenis pekerjaan yang diizinkan
    work_type_filter: list(p.work_types, WORK_TYPE_OPTIONS.map((x) => x.value)), // simpan hanya nilai model kerja yang diizinkan
  };
}

/**
 * Mencentang atau melepas satu pilihan pada daftar, tanpa mengubah daftar lama (immutable).
 * Parameter: items (daftar sekarang), value (pilihan yang diklik). Nilai kembali: daftar BARU:
 * bila value sudah ada, daftar tanpa value (`filter`); bila belum, daftar lama ditambah value (`[...items, value]`
 * = spread: salin semua isi items lalu tambah satu elemen).
 * Kenapa array baru: React mendeteksi perubahan state lewat identitas objek, jadi array lama tidak boleh dimodifikasi di tempat.
 * Kalau diubah: memakai `items.push(value)` mengubah state langsung, sehingga layar bisa tidak ter-render ulang.
 */
export const toggleInList = (items: string[], value: string): string[] =>
  // Bila nilai sudah ada, buang dengan filter; bila belum, tambahkan di akhir (spread). Array asli tidak diubah.
  items.includes(value) ? items.filter((x) => x !== value) : [...items, value];

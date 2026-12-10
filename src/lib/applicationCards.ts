/**
 * applicationCards.ts: logika kecil untuk kartu di halaman "Lamaran Saya" (papan Kanban dan daftar).
 *
 * PERAN
 * Menjawab dua masalah tampilan: (1) kalau pengguna membuat dua draf untuk lowongan yang sama, dua kartu tampil
 * dengan judul dan perusahaan identik, sehingga perlu penanda "Lamaran ke-1 dari 2 · dibuat 20 Nov, 23.10";
 * (2) kalau data lowongan tidak ikut terbawa (lamaran untuk lowongan yang sudah ditutup), kartu harus memakai
 * teks cadangan yang jelas, bukan kosong. Semua fungsi murni (tanpa React, tanpa Supabase).
 *
 * POSISI DI ALUR APPLIFY
 * Dipanggil oleh `src/routes/applications.tsx`: `jobDisplay` dipakai di setiap kartu untuk judul dan perusahaan,
 * `duplicateApplications` dipanggil sekali (di dalam `useMemo`) untuk seluruh daftar lamaran, lalu
 * `duplicateLabel` menyusun teks kecil pada kartu yang punya kembaran. Datanya berasal dari baris tabel
 * `ai_applications` yang di-join ke `jobs`. Tes: `tests/applicationCards.test.ts`.
 *
 * ANALOGI LARAVEL/MYSQL
 * `duplicateApplications` mirip query `GROUP BY title, company HAVING COUNT(*) > 1` lalu `ROW_NUMBER() OVER
 * (PARTITION BY ... ORDER BY created_at)`, tetapi dikerjakan di JavaScript terhadap daftar yang sudah ada di
 * memori. `jobDisplay` mirip accessor/`??` di Blade: `{{ $job->title ?: 'Lowongan tanpa judul' }}`.
 *
 * DAFTAR ISI
 * - `ApplicationCardInput`   : bentuk minimal data satu lamaran yang dibutuhkan fungsi di sini.
 * - `DuplicateInfo`          : info pembeda untuk satu kartu (nomor urut, total, waktu dibuat).
 * - `norm`                   : normalisasi teks untuk membandingkan judul/perusahaan.
 * - `sameJobKey`             : membuat "kunci lowongan yang sama" dari satu lamaran.
 * - `timeOf`                 : mengubah teks tanggal ISO menjadi angka milidetik (atau Infinity).
 * - `formatCreated`          : memformat waktu menjadi "20 Nov, 23.10".
 * - `duplicateApplications`  : mengelompokkan lamaran dan memberi nomor urut pada yang punya kembaran.
 * - `NO_TITLE_LABEL`, `NO_COMPANY_LABEL`: teks cadangan.
 * - `clean`, `jobDisplay`    : judul/perusahaan siap tampil.
 * - `duplicateLabel`         : teks kecil pada kartu.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa dua lamaran dianggap lowongan yang sama lewat judul+perusahaan, bukan `job_id`?"
 *    Lowongan yang sama bisa tersimpan sebagai beberapa baris `jobs` (hasil pencarian berbeda), sehingga `job_id`
 *    berbeda walau judul dan perusahaannya sama. `job_id` dan `id` hanya dipakai sebagai cadangan saat judul dan
 *    perusahaan sama-sama kosong. Alasan pastinya tidak tercatat di kode; ini kesimpulan dari urutan cadangan di
 *    `sameJobKey`.
 * 2. "Apa yang terjadi kalau tanggal dibuat rusak atau kosong?"
 *    `timeOf` menghasilkan Infinity, jadi kartu itu diurutkan paling akhir dan labelnya tidak memuat waktu.
 * 3. "Apakah fungsi ini mengubah database?"
 *    Tidak. Hanya menghitung untuk tampilan; tidak ada penulisan data.
 */

/**
 * Pembeda kartu lamaran untuk lowongan yang sama (uji klik 20 November 2026, temuan 18).
 *
 * Membuat draf baru untuk lowongan yang sudah punya draf menghasilkan baris `ai_applications` kedua. Di papan
 * Lamaran Saya dua kartu berjudul sama ("Strategic Account Executive", Datadog) tidak bisa dibedakan dari judul
 * dan perusahaan. Kartu yang punya kembaran diberi satu baris kecil: urutan pembuatannya dan waktu dibuat.
 * Kartu tanpa kembaran tidak diberi apa pun.
 *
 * TypeScript murni tanpa impor, supaya jalan di bawah `node --test`.
 */

/**
 * Bentuk minimal satu lamaran yang dibutuhkan modul ini. Tanda `?` = properti boleh tidak ada; `| null` = boleh
 * bernilai null (kolom database yang kosong). Hanya `id` yang wajib. Objek lamaran lengkap dari halaman
 * Lamaran Saya otomatis memenuhi tipe ini (TypeScript memeriksa kecocokan bentuk, bukan nama tipenya).
 */
export interface ApplicationCardInput {
  id: string; // id lamaran
  created_at?: string | null; // waktu dibuat
  job_id?: string | null; // id lowongan
  title?: string | null; // judul lowongan
  company?: string | null; // nama perusahaan
}

/**
 * Info pembeda untuk SATU kartu yang punya kembaran. `position` dan `total` membentuk "ke-2 dari 3";
 * `created` adalah waktu pembuatan yang sudah diformat (string kosong bila tanggal tidak terbaca).
 */
export interface DuplicateInfo {
  /** Urutan pembuatan di antara lamaran untuk lowongan yang sama, mulai dari 1 (paling lama). */
  position: number;
  total: number; // jumlah lamaran dalam kelompok lowongan yang sama
  /** Waktu dibuat, mis. "20 Nov, 23.10". Kosong bila tanggalnya tidak terbaca. */
  created: string;
}

/**
 * Menormalkan teks supaya dua judul yang "sama bagi mata manusia" dianggap sama.
 * Parameter: `s` bertipe `unknown` (boleh apa saja; yang bukan string menghasilkan "").
 * Nilai kembali: huruf kecil semua, spasi beruntun (juga tab/baris baru) dipadatkan menjadi satu spasi, lalu ditrim.
 * Regex `/\s+/g`: `\s` = satu karakter spasi putih (spasi, tab, newline), `+` = satu atau lebih berurutan,
 * `g` = ganti semuanya, bukan hanya yang pertama.
 * Kalau diubah: menghapus `.toLowerCase()` membuat "Datadog" dan "datadog" dianggap lowongan berbeda,
 * jadi kartu kembaran tidak diberi penanda.
 */
const norm = (s: unknown): string => (typeof s === "string" ? s.toLowerCase().replace(/\s+/g, " ").trim() : "");

/** Lowongan yang sama: judul dan perusahaan sama (huruf besar-kecil dan spasi ganda diabaikan); tanpa keduanya, id lowongan. */
/*
 * Rincian sameJobKey. Tujuan: menghasilkan string "kunci" yang sama untuk lamaran-lamaran yang menunjuk lowongan yang
 * sama, dipakai sebagai kunci Map pengelompokan (seperti kolom GROUP BY).
 * Parameter: `a` = satu lamaran. Nilai kembali: string kunci, dengan awalan penanda jenis kunci:
 *   `t:` judul|perusahaan (kunci utama), `j:` id lowongan (cadangan), `i:` id lamaran sendiri (cadangan terakhir,
 *   selalu unik sehingga tidak pernah dianggap kembaran).
 * Langkah: (1) normalkan judul dan perusahaan; (2) bila salah satunya ada, pakai keduanya; (3) bila tidak, pakai
 * `job_id`; (4) bila tidak ada juga, pakai `id` lamaran.
 * Efek samping: tidak ada. Awalan `t:`/`j:`/`i:` mencegah tabrakan antar jenis kunci.
 * Kalau diubah: mengganti urutan cadangan mengubah siapa yang dianggap kembaran; mengabaikan perusahaan membuat
 * dua perusahaan berbeda dengan judul jabatan yang sama (mis. "Account Executive") salah dianggap kembar.
 */
function sameJobKey(a: ApplicationCardInput): string {
  // Judul dinormalisasi (huruf kecil, rapi).
  const title = norm(a.title);
  // Perusahaan dinormalisasi.
  const company = norm(a.company);
  // Template literal (tanda ` `) menyisipkan variabel dengan ${...}, seperti string "{$title}" di PHP.
  if (title || company) return `t:${title}|${company}`;
  // Operator ternary: kalau job_id ada pakai itu, kalau tidak pakai id lamaran (selalu unik).
  return a.job_id ? `j:${a.job_id}` : `i:${a.id}`;
}

/**
 * Mengubah teks tanggal ISO (mis. "2026-11-20T23:10:00Z") menjadi angka milidetik sejak 1 Januari 1970.
 * Tanggal kosong atau tidak terbaca menghasilkan `Infinity` supaya, saat diurutkan naik, kartu itu jatuh paling akhir.
 * `Number.isFinite` false untuk NaN dan Infinity; `getTime()` mengembalikan NaN untuk tanggal tidak valid.
 * Kalau diubah: mengembalikan 0 (bukan Infinity) membuat tanggal rusak dianggap paling tua dan menjadi "lamaran ke-1".
 */
const timeOf = (iso: string | null | undefined): number => {
  // Ubah teks ISO menjadi milidetik; kosong atau tidak valid menjadi NaN.
  const t = iso ? new Date(iso).getTime() : NaN;
  // NaN dijadikan Infinity supaya lamaran tanpa tanggal diurutkan paling akhir.
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
};

/** "20 Nov, 23.10"; `timeZone` hanya untuk uji (bawaan: zona waktu peramban). Kosong bila tanggal tidak valid. */
/*
 * Rincian formatCreated. Tujuan: menampilkan waktu pembuatan lamaran dalam gaya Indonesia yang ringkas.
 * Parameter: `iso` = teks tanggal ISO; `timeZone` = nama zona IANA (mis. "Asia/Jakarta"), hanya dipakai tes supaya
 * hasil tidak bergantung pada zona komputer; bila tidak diisi dipakai zona waktu browser.
 * Nilai kembali: "20 Nov, 23.10", atau "" bila tanggal tidak valid.
 * Langkah: (1) ubah ke milidetik, tolak bila tidak valid; (2) buat `Intl.DateTimeFormat` lokal id-ID (Intl = API
 * bawaan browser/Node untuk format tanggal sesuai bahasa); (3) `formatToParts` memecah hasil format menjadi
 * potongan bertipe (day, month, hour, minute, ...); (4) rakit sendiri "tanggal bulan, jam.menit".
 * Opsi `hourCycle: "h23"` memaksa jam 00-23 (bukan 12 jam AM/PM). `hour: "2-digit"` memberi "07" bukan "7".
 * Alasan merakit manual, bukan memakai hasil format langsung: tidak tercatat di kode; kemungkinan supaya pemisah
 * jam-menit selalu titik dan tidak bergantung pada versi data bahasa di browser.
 * Efek samping: tidak ada. Kalau diubah: mengganti "h23" dengan "h12" menampilkan jam 12-an tanpa AM/PM sehingga
 * ambigu; mengganti `"."` antar jam dan menit mengubah teks di kartu dan mungkin memecahkan tes.
 */
export function formatCreated(iso: string | null | undefined, timeZone?: string): string {
  // Waktu dalam milidetik.
  const t = timeOf(iso);
  // Tidak valid: teks kosong.
  if (!Number.isFinite(t)) return "";
  // Format tanggal id-ID; formatToParts memecah hasil menjadi potongan per jenis.
  const parts = new Intl.DateTimeFormat("id-ID", { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t));
  // Fungsi kecil pencari potongan menurut tipe. `?.value ?? ""` = bila tidak ketemu, pakai string kosong.
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  // Susun bentuk "20 Nov, 23.10".
  return `${get("day")} ${get("month")}, ${get("hour")}.${get("minute")}`;
}

/**
 * Id lamaran -> info pembeda, hanya untuk lamaran yang lowongannya muncul lebih dari sekali.
 * Urutan: yang dibuat lebih dulu dapat nomor lebih kecil; tanggal tak terbaca di akhir, urutan asal dipertahankan.
 */
/*
 * Rincian duplicateApplications.
 * Parameter: `apps` = semua lamaran (tipe `readonly` = fungsi tidak boleh mengubah array masukan);
 * `timeZone` = opsional, diteruskan ke `formatCreated`.
 * Nilai kembali: `Map` dari id lamaran ke `DuplicateInfo`. Lamaran yang lowongannya hanya muncul sekali TIDAK ada di
 * Map, jadi pemanggil cukup memeriksa `map.get(id)`; bila undefined, kartu tidak diberi label.
 * Langkah kerja:
 * 1. Kelompokkan lamaran per `sameJobKey` ke dalam `groups` (seperti GROUP BY; bentuknya kunci -> daftar lamaran).
 * 2. Untuk tiap kelompok dengan 2 anggota atau lebih: bungkus tiap anggota bersama indeks aslinya `{ a, i }`.
 * 3. Urutkan naik menurut waktu dibuat; bila waktu sama (atau sama-sama tidak terbaca), urutan asli (`x.i - y.i`)
 *    menjadi pemutus seri. Catatan: `Infinity - Infinity` bernilai NaN, dan NaN dianggap salah (falsy) oleh `||`,
 *    sehingga dua tanggal rusak jatuh ke pemutus seri berdasarkan indeks.
 * 4. Beri nomor urut mulai 1 sesuai hasil urutan, total = jumlah anggota kelompok.
 * Kasus tepi: daftar kosong menghasilkan Map kosong. Efek samping: tidak ada; array masukan tidak diubah.
 * Kalau diubah: membalik urutan sort memberi nomor 1 pada lamaran TERBARU; menghapus `|| x.i - y.i` membuat
 * urutan lamaran yang waktunya sama tidak stabil.
 */
export function duplicateApplications(apps: readonly ApplicationCardInput[], timeZone?: string): Map<string, DuplicateInfo> {
  // `Map<K, V>` = kamus kunci->nilai bawaan JavaScript (mirip array asosiatif PHP, tetapi kunci boleh tipe apa saja).
  const groups = new Map<string, ApplicationCardInput[]>();
  // Telusuri tiap lamaran.
  for (const a of apps) {
    // Kunci pengelompokan "lowongan yang sama".
    const key = sameJobKey(a);
    // Kelompok yang sudah ada untuk kunci itu.
    const list = groups.get(key);
    // Sudah ada kelompoknya? tambahkan. Belum? buat kelompok baru berisi satu anggota.
    if (list) list.push(a);
    else groups.set(key, [a]); // belum ada kelompok: buat baru berisi satu anggota
  }
  // Hasil: id lamaran ke info kembaran.
  const out = new Map<string, DuplicateInfo>();
  // Telusuri tiap kelompok.
  for (const list of groups.values()) {
    // Kelompok beranggota satu = tidak punya kembaran: lewati (tidak diberi label).
    if (list.length < 2) continue;
    // `.map((a, i) => ({ a, i }))` menyimpan indeks asli; tanda kurung di sekitar `{ ... }` agar dibaca sebagai
    // objek, bukan blok fungsi. `.sort(...)` mengubah array hasil map (bukan array masukan).
    const ordered = list.map((a, i) => ({ a, i })).sort((x, y) => timeOf(x.a.created_at) - timeOf(y.a.created_at) || x.i - y.i);
    // `({ a }, idx)` = destructuring parameter: ambil properti `a` dari tiap elemen dan indeks urutannya.
    ordered.forEach(({ a }, idx) => out.set(a.id, { position: idx + 1, total: list.length, created: formatCreated(a.created_at, timeZone) }));
  }
  // Kembalikan peta hasil.
  return out;
}

/**
 * Teks cadangan bila lowongan lamaran tidak terbawa join `jobs(*)`. Penyebab di produksi (24 November 2026): kebijakan
 * RLS tabel `jobs` hanya membuka baris berstatus `active`, jadi lamaran untuk lowongan yang sudah `closed` kembali
 * dengan `jobs: null` dan kartunya dulu bertuliskan "Lowongan" dan "Perusahaan", seolah itu judulnya.
 */
export const NO_TITLE_LABEL = "Lowongan tanpa judul";
export const NO_COMPANY_LABEL = "Perusahaan tidak diketahui"; // label cadangan nama perusahaan

/*
 * `clean`: ambil teks bersih dari nilai apa pun. Bila bukan string (null, undefined, angka) hasilnya "";
 * bila string, spasi di ujung dibuang. Hasil "" dianggap "tidak ada" oleh `jobDisplay` karena "" bernilai falsy.
 */
const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Judul dan perusahaan dari lowongan hasil join; kosong atau tidak ada -> teks cadangan yang jelas. */
/*
 * Rincian jobDisplay. Parameter: `job` = baris `jobs` hasil join Supabase, atau null/undefined bila join kosong
 * (lowongan sudah ditutup dan RLS menyembunyikannya, lihat komentar konstanta di atas).
 * Nilai kembali: `{ title, company, known }`. `title`/`company` selalu string siap tampil (teks cadangan bila kosong);
 * `known` true hanya bila judul asli ada (`!!title` mengubah string menjadi boolean). Catatan: di folder `src`
 * belum ada kode yang membaca `known` (pemakai saat ini hanya membaca `title` dan `company`).
 * Efek samping: tidak ada. `job?.title` = optional chaining: bila `job` null hasilnya undefined, bukan galat.
 * Kalau diubah: mengganti `||` dengan `??` membuat string kosong "" TIDAK lagi diganti teks cadangan, sehingga
 * kartu kembali tampil tanpa judul.
 */
export function jobDisplay(job: { title?: unknown; company?: unknown } | null | undefined): { title: string; company: string; known: boolean } {
  // Judul bersih.
  const title = clean(job?.title);
  // Perusahaan bersih.
  const company = clean(job?.company);
  // Pakai label cadangan bila kosong; known bernilai true bila judul asli ada.
  return { title: title || NO_TITLE_LABEL, company: company || NO_COMPANY_LABEL, known: !!title };
}

/** Teks kecil di kartu: "Lamaran ke-2 dari 2 · dibuat 20 Nov, 23.10". */
/*
 * Rincian duplicateLabel. Parameter: `info` = satu `DuplicateInfo`. Nilai kembali: teks satu baris untuk kartu.
 * Bila waktu dibuat tidak terbaca (`created` kosong), bagian " · dibuat ..." dibuang dan sisanya tetap tampil.
 * Efek samping: tidak ada. Kalau diubah: teks ini juga dicek oleh tes, jadi mengubah kata "Lamaran ke-" atau
 * tanda "·" perlu diikuti perubahan tes.
 */
export function duplicateLabel(info: DuplicateInfo): string {
  // Kepala label: "Lamaran ke-N dari M".
  const head = `Lamaran ke-${info.position} dari ${info.total}`;
  // Tambahkan "dibuat <waktu>" bila waktunya ada.
  return info.created ? `${head} · dibuat ${info.created}` : head;
}

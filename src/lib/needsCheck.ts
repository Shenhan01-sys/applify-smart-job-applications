/**
 * needsCheck.ts: aturan tampilan untuk kartu lamaran berstatus "Perlu dicek".
 *
 * PERAN
 * Kadang situs lowongan meminta kode keamanan lewat email dan agen (worker) tidak berhasil menerimanya. Lamaran itu
 * belum terkirim, tetapi juga bukan gagal biasa: pengguna masih bisa membuka email, memasukkan kodenya sendiri, dan
 * mengirim lamaran. File ini memutuskan (1) apakah sebuah lamaran masuk golongan itu, (2) di kolom Kanban mana
 * ia ditampilkan, dan (3) teks-teks petunjuknya. Ini BUKAN status baru di database: `ai_applications.status` tetap
 * `ready`; hanya tampilannya yang dipindah ke kolom "Perlu tindak lanjut" (`follow_up`).
 *
 * POSISI DI ALUR APPLIFY
 * Worker (`worker/src/lib/submitCheck.ts`) menulis log percobaan dengan alasan `code_timeout` atau `code_rejected`.
 * Frontend membaca log itu, lalu `src/routes/applications.tsx` memanggil `isNeedsCheckApplication`,
 * `boardColumnOf`, dan `groupForBoard` untuk menyusun papan, serta memakai teks `NEEDS_CHECK_*` untuk kartu.
 * `src/components/AgentSecurityCode.tsx` memakai `NEEDS_CHECK_HEADING` dan `NEEDS_CHECK_STEPS` untuk kotak
 * petunjuk kuning. Bergantung pada: `groupByStatus` (`src/lib/dashboardStats.ts`) dan `isCodeTimeout`
 * (`src/lib/securityCode.ts`). Tes: `tests/needsCheck.test.ts`.
 *
 * ANALOGI LARAVEL/MYSQL
 * Mirip "accessor" atau scope pada model Eloquent yang menurunkan status tampilan dari beberapa kolom tanpa mengubah
 * kolom `status` asli, seperti `getDisplayStatusAttribute()`. Pemindahan kolom Kanban setara `CASE WHEN` pada
 * SELECT, bukan `UPDATE`.
 *
 * DAFTAR ISI
 * - `NEEDS_CHECK_LABEL`, `_HEADING`, `_INTRO`, `_STEPS`, `_OPEN_FORM_LABEL`, `_APPROVALS_LABEL`: teks UI.
 * - `NEEDS_CHECK_BOARD_COLUMN`: kolom papan tujuan (`follow_up`).
 * - `NeedsCheckFacts`      : bentuk minimal fakta log percobaan agen.
 * - `isNeedsCheckLog`      : apakah log terbaru berakhir di tunggu kode.
 * - `isNeedsCheckApplication`: apakah sebuah lamaran masuk golongan "Perlu dicek".
 * - `boardColumnOf`        : kolom papan sebuah lamaran.
 * - `groupForBoard`        : mengelompokkan banyak lamaran ke kolom papan.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa tidak membuat status baru `needs_check` di database?"
 *    Komentar lama di bawah menjelaskan tiga alasan: `follow_up` dihitung sebagai "terkirim"; worker, ekstensi,
 *    dan backend hanya memindahkan status maju sehingga pengiriman yang berhasil nanti tidak bisa kembali dari
 *    `follow_up`; dan `follow_up` memicu notifikasi "Waktunya follow-up". Maka status asli dibiarkan `ready`.
 * 2. "Apa yang terjadi kalau lamaran sudah terkirim sesudah muncul 'Perlu dicek'?"
 *    Status berubah menjadi `submitted`, bukan lagi `ready`; `isNeedsCheckApplication` mensyaratkan `ready`,
 *    jadi kartu keluar dari golongan ini dengan sendirinya.
 * 3. "Apakah hitungan 'terkirim' di Beranda ikut berubah?"
 *    Tidak. Beranda memakai status asli dan `groupByStatus`; hanya papan Kanban memakai `groupForBoard`.
 */

// groupByStatus = mengelompokkan daftar lamaran menurut kolom `status` (dipakai Beranda untuk hitungan);
// DashStatus = tipe gabungan enam status yang sah (draft, ready, submitted, follow_up, responded, closed).
// `type` di depan DashStatus artinya hanya dipakai sebagai tipe dan hilang saat kompilasi.
import { groupByStatus, type DashStatus } from "./dashboardStats.ts";
// isCodeTimeout = true bila log percobaan agen berstatus `ready` dengan alasan code_timeout atau code_rejected.
import { isCodeTimeout } from "./securityCode.ts";

/**
 * "Perlu dicek": percobaan agen berhenti karena situs lowongan meminta kode keamanan lewat email dan kodenya
 * tidak sampai ke agen (log "ready" dengan reason code_timeout atau code_rejected; worker/src/lib/submitCheck.ts
 * verdict needs_code). Keputusan Hans, 26 November 2026: keadaan ini berarti "perlu dicek", bukan sekadar
 * "belum terkirim". Pelamar bisa membuka email, memasukkan kode di halaman situs lowongan, lalu mengirim sendiri.
 *
 * Bukan status baru. `ai_applications.status` tetap `ready` (constraint database tidak berubah). Papan Kanban
 * menaruh kartunya di kolom "Perlu tindak lanjut" lewat `groupForBoard`, tanpa mengubah status di database, karena:
 *   - `follow_up` dihitung "terkirim" oleh `isApplicationSent`, padahal lamaran ini belum tentu terkirim;
 *   - worker, ekstensi, dan backend hanya memindahkan status maju (rank), jadi pengiriman yang berhasil sesudah
 *     jalan ulang tidak akan bisa mengubah `follow_up` kembali menjadi `submitted`;
 *   - `follow_up` memicu pesan "Waktunya follow-up" di Telegram, email, dan lonceng.
 * Hitungan terkirim di Beranda dan Lamaran Saya memakai status asli dan tidak berubah.
 *
 * Fungsi murni tanpa React dan tanpa Supabase.
 */

// Teks tampilan. Dikumpulkan di sini (bukan di komponen) supaya kartu Kanban, kotak petunjuk, dan tes memakai kata
// yang sama persis. LABEL = nama singkat pada lencana; HEADING = judul kotak; INTRO = penjelasan; STEPS = langkah
// bernomor; dua LABEL terakhir = teks tombol.
export const NEEDS_CHECK_LABEL = "Perlu dicek";
export const NEEDS_CHECK_HEADING = "Perlu dicek: kode keamanan dari situs lowongan"; // judul kartu perlu dicek
export const NEEDS_CHECK_INTRO = // kalimat pengantar (bagian 1)
  "Situs lowongan mengirim kode keamanan ke emailmu dan kodenya tidak sampai ke agen, jadi hasilnya perlu kamu periksa sendiri. Lamaran ini belum dihitung terkirim sebelum ada bukti pengiriman."; // kalimat pengantar (bagian 2)
// `readonly string[]` = daftar teks yang tidak boleh diubah (push/splice dilarang oleh TypeScript). Komponen
// memetakannya (`.map`) menjadi daftar bernomor.
export const NEEDS_CHECK_STEPS: readonly string[] = [
  "Buka emailmu dan cari kode keamanan dari situs lowongan.", // langkah 1: cari kode keamanan di email
  "Buka formulir lowongan, masukkan kodenya di halaman situs, lalu kirim lamarannya sendiri. Bila kodenya sudah kedaluwarsa, minta kode baru lewat tombol Jalankan agen lagi di halaman Persetujuan.", // langkah 2: masukkan kode di situs lalu kirim sendiri
  "Simpan email konfirmasi dari perusahaan. Status Terkirim di Applify hanya diisi oleh agen atau email, jadi kartu ini tetap di Perlu tindak lanjut sampai ada bukti pengiriman.", // langkah 3: simpan email konfirmasi
];
export const NEEDS_CHECK_OPEN_FORM_LABEL = "Buka formulir lowongan"; // label tombol buka formulir
export const NEEDS_CHECK_APPROVALS_LABEL = "Buka Persetujuan"; // label tombol buka persetujuan

/** Kolom papan tempat kartu "Perlu dicek" ditampilkan (status asli di database tetap `ready`). */
/*
 * Kalau diubah: nilai ini harus salah satu `DashStatus`, karena `groupForBoard` memakainya sebagai kunci objek
 * `Record<DashStatus, T[]>`. Mengganti ke "responded" memindahkan kartu "Perlu dicek" ke kolom status `responded` (sudah dibalas).
 * Tipenya literal `"follow_up"` (bukan sekadar string) karena dideklarasikan dengan `const`.
 */
export const NEEDS_CHECK_BOARD_COLUMN = "follow_up";

/** Fakta log yang dipakai: bentuk minimal, supaya AgentLogFacts dan AgentApplyRow sama-sama memenuhinya. */
// Bentuk minimal dengan semua properti opsional dan boleh null (kolom log yang mungkin kosong), supaya dua tipe
// lain di proyek (AgentLogFacts dan AgentApplyRow) bisa langsung dipakai tanpa konversi (structural typing).
export interface NeedsCheckFacts {
  log_status?: string | null; // status log percobaan
  reason?: string | null; // alasan berhenti
  /** details.manual === true: log lama yang ditandai terkirim oleh pengguna. */
  manual?: boolean | null;
}

/** Log percobaan terbaru berakhir di tunggu kode (kode tidak masuk tepat waktu, atau ditolak situs) dan bukan tanda manual. */
/*
 * Rincian isNeedsCheckLog. Parameter: `facts` = fakta log percobaan agen terbaru untuk satu lamaran, atau
 * null/undefined bila belum ada percobaan. Nilai kembali: boolean.
 * Langkah: (1) tanpa fakta -> false; (2) log yang ditandai manual (pengguna sendiri menandai terkirim) -> false;
 * (3) selebihnya tanya `isCodeTimeout` (log `ready` dengan alasan `code_timeout` atau `code_rejected`).
 * `!!x` = ubah nilai apa pun menjadi true/false. Urutan `&&` membuat bagian kanan tidak dijalankan bila kiri false.
 * Efek samping: tidak ada. Kalau diubah: menghapus `facts.manual !== true` membuat lamaran yang sudah ditandai
 * terkirim manual tetap tampil sebagai "Perlu dicek".
 */
export function isNeedsCheckLog(facts: NeedsCheckFacts | null | undefined): boolean {
  return !!facts && facts.manual !== true && isCodeTimeout(facts); // bukan kirim manual dan penyebabnya kode keamanan kedaluwarsa
}

/**
 * Lamaran ini "Perlu dicek": masih `ready` (belum ada bukti terkirim), percobaan agen memang untuk lamaran ini
 * (`hasAttempt`, lihat attemptForApplication), dan percobaan terbaru berakhir di tunggu kode.
 */
/*
 * Rincian isNeedsCheckApplication. Parameter: `app` = lamaran (hanya `status` yang dibaca); `facts` = fakta log
 * terbaru; `hasAttempt` = true bila log itu memang milik lamaran INI (bukan lamaran lain untuk lowongan yang sama;
 * lihat `attemptForApplication` di `src/lib/formGaps.ts`). Nilai kembali: true bila ketiga syarat terpenuhi:
 * status `ready`, ada percobaan miliknya, dan percobaan terakhir berakhir di tunggu kode.
 * Efek samping: tidak ada. Dipanggil di `applications.tsx` untuk setiap kartu.
 * Kalau diubah: menghapus `hasAttempt` membuat log milik lamaran lain ikut menandai kartu ini; menghapus
 * `app.status === "ready"` membuat lamaran yang sudah `submitted` masih tampil "Perlu dicek".
 */
export function isNeedsCheckApplication(
  app: { status?: string | null } | null | undefined, // aplikasi dan statusnya
  facts: NeedsCheckFacts | null | undefined, // fakta log percobaan
  hasAttempt: boolean, // ada percobaan agen
): boolean { // hasil: true bila perlu dicek
  return !!app && app.status === "ready" && hasAttempt && isNeedsCheckLog(facts); // status ready, ada percobaan, dan log menunjukkan perlu dicek
}

/** Kolom papan sebuah lamaran: kolom `follow_up` untuk "Perlu dicek", selain itu status aslinya. */
/*
 * Rincian boardColumnOf. Parameter: `status` = status asli di database; `needsCheck` = hasil
 * `isNeedsCheckApplication`. Nilai kembali: nama kolom papan. Dipakai `applications.tsx` untuk filter status.
 * `(status ?? "")` = bila status null/undefined, pakai string kosong (tanda kurung hanya untuk keterbacaan).
 * Kalau diubah: tanpa syarat `status === "ready"`, lamaran berstatus lain yang kebetulan ditandai "perlu dicek"
 * ikut berpindah kolom.
 */
export function boardColumnOf(status: string | null | undefined, needsCheck: boolean): string {
  return needsCheck && status === "ready" ? NEEDS_CHECK_BOARD_COLUMN : (status ?? ""); // ready dan perlu dicek: kolom khusus, selain itu status apa adanya
}

/**
 * Pengelompokan untuk papan Kanban: sama dengan groupByStatus (Beranda memakainya untuk hitungan), kecuali kartu
 * "Perlu dicek" ikut ke kolom `follow_up`. Kartu tidak diubah: statusnya tetap `ready`. Urutan kartu dalam kolom
 * mengikuti urutan masukan; kartu "Perlu dicek" ditaruh di akhir kolom `follow_up`.
 */
/*
 * Rincian groupForBoard. Tujuan: menyusun isi papan Kanban (satu array per status).
 * Generik `<T extends { status?: string | null }>`: fungsi ini bekerja untuk tipe baris APA PUN selama punya
 * properti `status` opsional. `T` dipilih pemanggil (mis. data lamaran lengkap), dan hasilnya tetap bertipe T,
 * sehingga kartu tidak kehilangan field lain.
 * Parameter: `rows` = daftar lamaran (boleh null); `needsCheck` = fungsi yang menjawab apakah baris itu "Perlu dicek".
 * Nilai kembali: objek `{ draft: [...], ready: [...], submitted: [...], follow_up: [...], responded: [...], closed: [...] }`.
 * Langkah: (1) `all` = daftar atau array kosong; (2) saring baris "Perlu dicek" keluar, kelompokkan sisanya dengan
 * `groupByStatus`; (3) tambahkan baris "Perlu dicek" ke akhir kolom `follow_up`.
 * Efek samping: tidak mengubah baris masukan; hanya `push` ke array hasil milik `groups` yang baru dibuat.
 * Kalau diubah: bila tahap (3) dihapus, kartu "Perlu dicek" hilang dari papan (karena sudah disaring di tahap 2).
 * Bila tahap (2) tidak menyaring, kartu itu muncul dua kali: di kolom `ready` dan di `follow_up`.
 */
export function groupForBoard<T extends { status?: string | null }>(
  rows: ReadonlyArray<T> | null | undefined, // daftar lamaran
  needsCheck: (row: T) => boolean, // fungsi penentu perlu dicek
): Record<DashStatus, T[]> { // hasil: kelompok per kolom papan
  // `rows ?? []` = bila null/undefined, pakai array kosong supaya loop di bawah aman.
  const all = rows ?? []; // daftar kosong bila tidak ada baris
  // Tahap 2: buang baris yang akan dipindah, lalu kelompokkan sisanya menurut status aslinya.
  const groups = groupByStatus(all.filter((r) => !(r && needsCheck(r) && r.status === "ready"))); // kelompokkan yang bukan perlu dicek menurut status
  // Tahap 3: baris yang dibuang tadi dimasukkan ke kolom tujuan, di akhir kolom (urutan masukan terjaga).
  for (const r of all) { // tiap baris
    if (r && r.status === "ready" && needsCheck(r)) groups[NEEDS_CHECK_BOARD_COLUMN].push(r); // ready dan perlu dicek: masukkan ke kolom khusus
  }
  return groups; // kembalikan kelompok
}

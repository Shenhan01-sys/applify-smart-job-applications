/*
 * ===========================================================================
 * followUp.ts : aturan "tindak lanjut" (follow-up) lamaran yang sudah terkirim
 * ===========================================================================
 *
 * PERAN FILE
 * Setelah lamaran terkirim, Applify menjadwalkan pengingat supaya pengguna menanyakan kabar ke perusahaan. File ini
 * berisi aturan murni di sisi tampilan: berapa hari jadwalnya, lencana apa yang tampil di kartu lamaran
 * ("Saatnya tindak lanjut" atau "Tindak lanjut <tanggal>"), dan status apa yang berlaku setelah pengguna menandai
 * "sudah kutindaklanjuti". Applify TIDAK mengirim pesan follow-up sendiri; ia hanya mengingatkan dan mencatat.
 *
 * POSISI DI ALUR APPLIFY
 *   - src/services/aiApplicationService.ts: saat lamaran ditandai terkirim (submitApplication) memanggil
 *     followUpDueAt() untuk mengisi kolom follow_up_scheduled di tabel ai_applications.
 *   - src/routes/applications.tsx (halaman Lamaran Saya, papan kanban): memakai followUpBadge, showFollowUpDoneBadge,
 *     FOLLOW_UP_DONE_LABEL untuk lencana kartu, dan nextStatusAfterFollowUpSent saat tombol "Tandai: Sudah
 *     Kutindaklanjuti" ditekan.
 *   - Di sisi worker, worker/src/lib/applicationStatus.ts punya konstanta FOLLOW_UP_DAYS = 4 sendiri (salinan angka
 *     yang sama) dan mengirim pengingat Telegram; file ini tidak memanggilnya.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti kolom `follow_up_scheduled` (tanggal) dan `follow_up_sent` (boolean) di tabel `ai_applications`, ditambah
 * accessor Eloquent yang menghitung label tampilan dari kolom itu. Penjadwal pengingatnya mirip Laravel Scheduler
 * yang berjalan di worker, bukan di file ini.
 *
 * DAFTAR ISI
 *   FOLLOW_UP_DAYS                : jumlah hari jadwal (4)
 *   followUpDueAt                 : tanggal jadwal dari sebuah titik waktu (teks ISO)
 *   followUpBadge                 : lencana kartu ("due" atau "scheduled") atau null
 *   FOLLOW_UP_DONE_LABEL          : teks lencana "Sudah ditindaklanjuti"
 *   nextStatusAfterFollowUpSent   : status baru setelah ditandai sudah ditindaklanjuti
 *   showFollowUpDoneBadge         : apakah lencana "Sudah ditindaklanjuti" layak tampil
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * T: Kenapa angka 4 hari ditulis di dua tempat (frontend dan worker)?
 * J: Frontend dan worker adalah dua paket terpisah, jadi masing-masing punya konstanta sendiri. Komentar di bawah
 *    menyatakan angkanya sengaja disamakan. Risikonya: kalau satu diubah, yang lain harus ikut diubah.
 * T: Apakah Applify mengirim email follow-up otomatis ke perusahaan?
 * J: Tidak. Applify hanya mengingatkan (Telegram, dikirim worker) dan mencatat bahwa pengguna sudah menindaklanjuti.
 *    Pesan follow-up ditulis dan dikirim sendiri oleh pengguna.
 * T: Apa bedanya status `follow_up` dan `submitted` sesudah ditandai?
 * J: `follow_up` = kolom papan "Perlu tindak lanjut". Setelah pengguna menandai selesai, kartu `follow_up` kembali ke
 *    `submitted` supaya tidak lagi dihitung "perlu tindak lanjut"; kartu `submitted` tetap `submitted`.
 */

/**
 * Days between submitting an application and the follow-up reminder. One value for the whole system:
 * worker/src/lib/applicationStatus.ts uses the same number (4), and the thesis text says 4 days.
 *
 * Applify only REMINDS (Telegram, sent by the worker) and records the date. The follow-up message itself
 * is written and sent by the user; the "mark as sent" button only records that it was done.
 */
export const FOLLOW_UP_DAYS = 4;

/*
 * followUpDueAt
 * Tujuan: menghitung kapan pengingat tindak lanjut jatuh tempo.
 * Parameter: from = titik awal (bawaan: sekarang; `= new Date()` dievaluasi tiap pemanggilan), days = jumlah hari
 *   (bawaan: FOLLOW_UP_DAYS = 4).
 * Nilai kembali: teks tanggal-waktu ISO 8601 UTC, mis. "2026-12-13T03:00:00.000Z", siap disimpan ke kolom timestamptz.
 * Langkah: ambil milidetik dari `from` (getTime), tambah days x 24 jam x 60 menit x 60 detik x 1000 milidetik,
 *   bungkus lagi jadi Date, lalu toISOString().
 * Kasus tepi: menghitung dengan milidetik berarti "4 x 24 jam", bukan "4 hari kalender"; perubahan jam musim panas
 *   tidak berlaku di WIB sehingga hasilnya tetap sama untuk pengguna Indonesia.
 * Efek samping: tidak ada. Dipakai aiApplicationService.submitApplication dan jalur mock-nya.
 * Kalau diubah: mengganti `days` atau FOLLOW_UP_DAYS menggeser jadwal semua lamaran BARU (data lama di database tidak
 *   berubah), dan harus disamakan dengan konstanta di worker/src/lib/applicationStatus.ts.
 */
export function followUpDueAt(from: Date = new Date(), days: number = FOLLOW_UP_DAYS): string {
  // Tambahkan hari x 24 jam x 60 menit x 60 detik x 1000 milidetik ke tanggal awal, lalu ubah ke teks ISO.
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Lencana tindak lanjut pada kartu papan (uji 25 Nov 2026). `follow_up_scheduled` diisi saat lamaran terkirim
 * (tanggal saran, FOLLOW_UP_DAYS ke depan), jadi keberadaannya saja bukan berarti perlu tindak lanjut sekarang.
 * Kata "Perlu tindak lanjut" hanya dipakai kolom papan (status `follow_up`), supaya lencana tidak bertentangan
 * dengan kolom dan dengan status di detail.
 *   - null: tidak ada saran, sudah ditandai dikirim, atau status bukan submitted/follow_up.
 *   - due: tanggal saran sudah lewat (atau status sudah follow_up): "Saatnya tindak lanjut".
 *   - scheduled: tanggal saran belum tiba: "Tindak lanjut <tanggal>".
 */
// followUpBadge, penjelasan tambahan (komentar di atas sudah menjelaskan arti hasilnya):
// Parameter: app = objek lamaran yang cukup memuat tiga field opsional (status, follow_up_scheduled, follow_up_sent);
//   tanda `?` di tipe = boleh tidak ada, `| null` = boleh null. Jadi baris dari Supabase atau objek mock sama-sama
//   cocok. now = patokan waktu (bawaan sekarang); dijadikan parameter supaya tes bisa membekukan waktu.
// Nilai kembali: { kind, label } atau null (tidak ada lencana).
// Urutan penjagaan di bawah: tanpa jadwal atau sudah ditandai terkirim -> null; status bukan submitted/follow_up ->
//   null; tanggal tidak terbaca -> null; status follow_up atau tanggal sudah lewat -> "due"; selain itu "scheduled".
// Kalau diubah: menghapus penjagaan status membuat lamaran draft, ready, responded, closed ikut mendapat lencana.
export function followUpBadge(
  app: { status?: string | null; follow_up_scheduled?: string | null; follow_up_sent?: boolean | null }, // lamaran: status, jadwal tindak lanjut, dan penanda sudah dikirim
  now: Date = new Date() // waktu acuan
): { kind: "due" | "scheduled"; label: string } | null { // hasil: jenis lencana dan labelnya, atau null
  // Tanpa jadwal atau sudah ditindaklanjuti: tanpa lencana.
  if (!app.follow_up_scheduled || app.follow_up_sent) return null;
  // Hanya lamaran berstatus submitted atau follow_up.
  if (app.status !== "submitted" && app.status !== "follow_up") return null;
  // Tanggal jadwal.
  const due = new Date(app.follow_up_scheduled);
  // new Date("teks rusak") tidak melempar galat, tetapi menghasilkan "Invalid Date" yang getTime()-nya NaN.
  if (Number.isNaN(due.getTime())) return null;
  if (app.status === "follow_up" || due.getTime() <= now.getTime()) return { kind: "due", label: "Saatnya tindak lanjut" }; // status follow_up atau jadwal sudah lewat: saatnya tindak lanjut
  // toLocaleDateString("id-ID", ...): format tanggal gaya Indonesia, mis. "13 Des". Opsi day/month mengatur bagian
  // yang ditampilkan ("numeric" = angka tanpa nol di depan, "short" = nama bulan singkat).
  const tanggal = due.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  return { kind: "scheduled", label: `Tindak lanjut ${tanggal}` }; // belum jatuh tempo: tampilkan tanggalnya
}

/** Lencana konfirmasi bila pengguna sudah menandai tindak lanjut selesai. */
export const FOLLOW_UP_DONE_LABEL = "Sudah ditindaklanjuti";

/**
 * Status baru sesudah pengguna menekan "Tandai: Sudah Kutindaklanjuti" (UX-P7-02).
 * Kolom `follow_up` berarti "Perlu tindak lanjut", sehingga kartu `submitted` harus tetap di `submitted`
 * dan kartu yang sedang di `follow_up` dikembalikan ke `submitted` agar tidak lagi masuk hitungan perlu
 * tindak lanjut. Tahap lanjut (`responded`, `closed`) tidak diubah.
 */
// nextStatusAfterFollowUpSent, penjelasan tambahan:
// Parameter: status = status lamaran sekarang. Nilai kembali: status baru. Fungsi murni, hanya memetakan dua kasus:
//   "follow_up" -> "submitted"; status lain dikembalikan apa adanya (submitted tetap submitted, responded tetap
//   responded, closed tetap closed). Pemanggil (applications.tsx handleFollowUp) lalu menulis status baru ini ke state
//   dan, lewat aiApplicationService.markFollowUpSent, ke database.
// Kalau diubah: bila "follow_up" tidak dikembalikan ke "submitted", kartu tetap di kolom Perlu tindak lanjut walau
//   pengguna sudah menandai selesai.
export function nextStatusAfterFollowUpSent(status: string): string {
  // Dari follow_up kembali ke submitted; status lain tetap.
  return status === "follow_up" ? "submitted" : status;
}

/** True bila lencana "Sudah ditindaklanjuti" layak tampil pada kartu atau detail lamaran. */
// showFollowUpDoneBadge, penjelasan tambahan:
// Parameter: app boleh null/undefined (mis. belum ada kartu terpilih). `app?.follow_up_sent` = null-safe: bila app
//   kosong atau follow_up_sent falsy -> false. Lencana hanya muncul untuk tiga status (submitted, follow_up, responded);
//   draft/ready/closed tidak. Nilai kembali: boolean. Tanpa efek samping.
// Kalau diubah: menambah status "closed" di bawah memunculkan lencana juga di lamaran yang sudah ditutup.
export function showFollowUpDoneBadge(
  app: { status?: string | null; follow_up_sent?: boolean | null } | null | undefined // lamaran: status dan penanda tindak lanjut selesai
): boolean { // hasil true bila lencana tampil
  // Belum ditindaklanjuti: tidak tampil.
  if (!app?.follow_up_sent) return false;
  // Tampil hanya untuk status submitted, follow_up, atau responded.
  return app.status === "submitted" || app.status === "follow_up" || app.status === "responded";
}

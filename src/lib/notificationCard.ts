/*
 * BERKAS: src/lib/notificationCard.ts
 *
 * PERAN
 * Keputusan tampilan kartu "Notifikasi WhatsApp" di halaman Pengaturan: kapan seluruh kartu berkata "Belum tersedia", kapan
 * hanya bagian WhatsApp yang belum tersedia, dan label apa yang tampil. Murni (tanpa React), bisa dites dengan `node --test`.
 *
 * POSISI DI ALUR APPLIFY
 * - src/components/NotificationSettingsCard.tsx memuat status dari backend lewat src/services/automationApi.ts
 *   (GET /api/notifications/status dan GET /api/notifications/preferences), mengisi objek NotificationServerFacts, lalu
 *   memanggil fungsi-fungsi di berkas ini untuk memutuskan apa yang digambar.
 * - Tes: tests/notificationCard.test.ts.
 *
 * ANALOGI LARAVEL/MYSQL
 * Seperti pengecekan feature flag di Blade: `@if (config('features.notifications'))`, tetapi nilai flag-nya dikirim backend.
 *
 * DAFTAR ISI
 * - NOTIFICATIONS_UNAVAILABLE_TITLE/TEXT, WHATSAPP_UNAVAILABLE_LABEL, WHATSAPP_WAITING_LABEL: teks tetap.
 * - NotificationServerFacts: tipe fakta dari server.
 * - notificationsUnavailable(): seluruh kartu mati?
 * - whatsappUnavailable(): hanya WhatsApp mati?
 * - whatsappStatusLabel(): label kepala bagian WhatsApp.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 * 1. "Kenapa kartu tidak menjelaskan sebab fitur mati?"
 *    Pengguna tidak perlu tahu detail server (saklar mati atau tabel belum siap); cukup "Belum tersedia" tanpa formulir yang
 *    pasti gagal.
 * 2. "Apa bedanya `=== false` dengan `!x`?"
 *    `=== false` hanya benar bila nilainya persis false. Bila status gagal terbaca (undefined), fitur TIDAK dianggap mati,
 *    sehingga pengguna tidak kehilangan formulir hanya karena satu panggilan status gagal.
 */
/**
 * Teks dan keputusan tampilan kartu "Notifikasi WhatsApp" di Pengaturan, murni supaya bisa dites dengan `node --test`.
 *
 * Fitur notifikasi bisa mati di sisi server (saklar notifikasi mati, atau tabelnya belum siap). Pengguna tidak
 * perlu tahu sebabnya: kartu cukup berkata "Belum tersedia" dan tidak menawarkan formulir yang pasti gagal.
 */

/**
 * Teks tetap untuk keadaan "Belum tersedia": judul dan penjelasan seluruh kartu, serta dua label kecil untuk bagian WhatsApp
 * (tidak tersedia, atau menunggu verifikasi nomor).
 */
export const NOTIFICATIONS_UNAVAILABLE_TITLE = "Belum tersedia";
// Kalimat bila notifikasi tidak bisa dipakai (server menonaktifkan atau migrasi belum jalan).
export const NOTIFICATIONS_UNAVAILABLE_TEXT =
  "Notifikasi WhatsApp dan email belum bisa dipakai untuk saat ini. Status lamaranmu tetap bisa dilihat di Applify."; // isi kalimat

export const WHATSAPP_UNAVAILABLE_LABEL = "Belum tersedia"; // label tombol WhatsApp belum tersedia
export const WHATSAPP_WAITING_LABEL = "Menunggu verifikasi nomor"; // label WhatsApp menunggu verifikasi nomor

/**
 * Fakta dari server tentang fitur notifikasi. Semua properti opsional (`?`): `undefined` berarti "status tidak terbaca",
 * berbeda dari `false` yang berarti "server menyatakan mati".
 * - migrationPending: jawaban GET /api/notifications/preferences menyatakan tabel preferensi belum siap (migrasi database
 *   belum diterapkan).
 * - notificationsEnabled: saklar notifikasi di server (GET /api/notifications/status).
 * - whatsappKapso: penyedia WhatsApp (Kapso) sudah disiapkan di server.
 */
export interface NotificationServerFacts {
  /** Dari GET /api/notifications/preferences: tabel preferensi belum siap. */
  migrationPending?: boolean;
  /** Dari GET /api/notifications/status: saklar notifikasi di server. undefined = status tidak terbaca. */
  notificationsEnabled?: boolean;
  /** Dari GET /api/notifications/status: penyedia WhatsApp sudah disiapkan. undefined = status tidak terbaca. */
  whatsappKapso?: boolean;
}

/**
 * [notificationsUnavailable]
 * Seluruh kartu tidak tersedia: tidak ada formulir yang ditawarkan.
 * Parameter: facts. Nilai kembali: true bila `migrationPending === true` ATAU `notificationsEnabled === false`.
 * Kalau diubah: bila `=== false` diganti `!facts.notificationsEnabled`, status yang gagal terbaca (undefined) ikut
 * menyembunyikan kartu.
 */
/** Seluruh kartu tidak tersedia: tidak ada formulir yang ditawarkan. */
export function notificationsUnavailable(facts: NotificationServerFacts): boolean {
  return facts.migrationPending === true || facts.notificationsEnabled === false; // migrasi tertunda atau notifikasi dimatikan di server
}

/**
 * [whatsappUnavailable]
 * Hanya bagian WhatsApp yang belum tersedia (email notifikasi tetap bisa diatur). True bila `whatsappKapso === false`.
 */
/** Hanya bagian WhatsApp yang belum tersedia (email notifikasi tetap bisa diatur). */
export function whatsappUnavailable(facts: NotificationServerFacts): boolean {
  return facts.whatsappKapso === false; // layanan WhatsApp Kapso tidak aktif
}

/**
 * [whatsappStatusLabel]
 * Label kecil di kepala bagian WhatsApp bila nomor belum terverifikasi: "Belum tersedia" bila penyedia WhatsApp belum siap,
 * selain itu "Menunggu verifikasi nomor". Memakai operator ternary `kondisi ? A : B`.
 */
/** Label kecil di kepala bagian WhatsApp bila nomor belum terverifikasi. */
export function whatsappStatusLabel(facts: NotificationServerFacts): string {
  return whatsappUnavailable(facts) ? WHATSAPP_UNAVAILABLE_LABEL : WHATSAPP_WAITING_LABEL; // belum tersedia atau menunggu verifikasi
}

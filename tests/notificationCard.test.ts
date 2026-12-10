// Tes unit + pembaca-source untuk src/lib/notificationCard.ts, src/components/NotificationSettingsCard.tsx, dan src/routes/settings.tsx.
// Jalankan: node --test pada file tes ini. Tujuan: kartu notifikasi WhatsApp menampilkan 'Belum tersedia' dengan teks netral bila fitur mati, tanpa istilah pengembang, dan tidak menjanjikan fitur yang belum aktif.
// Padanan Laravel: unit test feature flag dan test tampilan (assertDontSee untuk istilah teknis).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { // konstanta teks dan penentu ketersediaan
  NOTIFICATIONS_UNAVAILABLE_TEXT,
  NOTIFICATIONS_UNAVAILABLE_TITLE,
  notificationsUnavailable, // penentu apakah notifikasi tidak tersedia
  whatsappStatusLabel, // penentu apakah WhatsApp tidak tersedia
  whatsappUnavailable,
} from "../src/lib/notificationCard.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8"); // helper read: baca file relatif terhadap file tes
const TECHNICAL = /administrator|kapso|migrasi|migration|production|database|skema|user_notification_settings|server/i; // regex istilah teknis yang tidak boleh terlihat pengguna

// Tes: kartu tidak tersedia bila saklar server mati atau tabel belum siap.
test("kartu notifikasi tidak tersedia bila saklar server mati atau tabel belum siap", () => {
  assert.equal(notificationsUnavailable({ notificationsEnabled: false }), true); // saklar mati: tidak tersedia
  assert.equal(notificationsUnavailable({ migrationPending: true }), true); // migrasi belum selesai: tidak tersedia
  assert.equal(notificationsUnavailable({ notificationsEnabled: true, migrationPending: false }), false); // semua siap: tersedia
  // status tidak terbaca: jangan menyembunyikan kartu, pengguna masih bisa mencoba
  assert.equal(notificationsUnavailable({}), false); // status tak terbaca: kartu tetap tampil
});

// Tes: WhatsApp belum tersedia hanya bila penyedia jelas belum disiapkan.
test("WhatsApp belum tersedia hanya bila penyedia jelas belum disiapkan; status tak terbaca tidak dihitung", () => {
  assert.equal(whatsappUnavailable({ whatsappKapso: false }), true); // penyedia belum siap: tidak tersedia
  assert.equal(whatsappUnavailable({ whatsappKapso: true }), false); // penyedia siap: tersedia
  assert.equal(whatsappUnavailable({}), false); // status tak terbaca: tidak dihitung tidak tersedia
  assert.equal(whatsappStatusLabel({ whatsappKapso: false }), "Belum tersedia"); // label status: Belum tersedia
  assert.equal(whatsappStatusLabel({ whatsappKapso: true }), "Menunggu verifikasi nomor"); // label status: Menunggu verifikasi nomor
});

// Tes: teks pengguna netral; tanpa istilah pengembang, nama penyedia, atau perintah menghubungi administrator.
test("teks untuk pengguna netral: tanpa istilah pengembang, nama penyedia, atau perintah menghubungi administrator", () => {
  assert.equal(NOTIFICATIONS_UNAVAILABLE_TITLE, "Belum tersedia"); // judul kartu tidak tersedia
  assert.doesNotMatch(NOTIFICATIONS_UNAVAILABLE_TEXT, TECHNICAL); // teks tidak memuat istilah teknis
  const card = read("../src/components/NotificationSettingsCard.tsx"); // source komponen kartu
  const settings = read("../src/routes/settings.tsx"); // source halaman pengaturan
  const visibleCard = card.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""); // buang komentar dari source agar yang diperiksa hanya teks tampil
  for (const word of ["administrator", "Kapso Cloud API", "belum dijalankan di database", "user_notification_settings", "melalui Kapso"]) { // daftar kata yang tidak boleh muncul
    assert.ok(!visibleCard.includes(word), `kartu masih memuat: ${word}`); // tiap kata tidak ada di kartu
  }
  assert.match(settings, /title="Notifikasi WhatsApp"/); // judul kartu di pengaturan
  assert.doesNotMatch(settings, /Kapso/); // nama penyedia tidak disebut di pengaturan
});

// Tes pembaca-source: keadaan 'Belum tersedia' dicek sebelum formulir, sehingga formulir tidak ditawarkan saat fitur mati.
test("kartu memakai keadaan Belum tersedia dan tidak menawarkan formulir saat fitur mati", () => {
  const card = read("../src/components/NotificationSettingsCard.tsx");
  assert.match(card, /data-testid="notifications-unavailable"/); // wajib: penanda testid keadaan tidak tersedia
  const unavailableAt = card.indexOf("notificationsUnavailable("); // posisi pemeriksaan ketersediaan di source
  const formAt = card.indexOf('aria-label="Nomor WhatsApp"'); // posisi formulir nomor WhatsApp
  assert.ok(unavailableAt > 0 && formAt > unavailableAt, "keadaan Belum tersedia harus dicek sebelum formulir"); // pemeriksaan harus lebih awal dari formulir
});

// Tes pembaca-source: pengingat tindak lanjut tidak dijanjikan ke pengguna selama worker hanya mengirimnya ke satu chat operator.
test("pengingat tindak lanjut tidak dijanjikan ke pengguna selama worker hanya mengirimnya ke satu chat operator (U5-P2-07, BS-03, UX-P7-08)", () => {
  const settings = read("../src/routes/settings.tsx");
  const card = read("../src/components/NotificationSettingsCard.tsx");
  assert.doesNotMatch(settings, /pengingat tindak lanjut lewat WhatsApp/i); // dilarang: janji pengingat lewat WhatsApp
  assert.match(settings, /Pengingat tindak lanjut ke akunmu belum aktif/); // wajib: teks jujur bahwa belum aktif
  assert.match(card, /label: "Pengingat follow-up 4 hari \(belum aktif\)"/); // wajib: label pengingat bertanda belum aktif
});

// Tes: frasa 'belum aktif di database' sudah hilang dari jawaban tersimpan dan dokumen tambahan.
test("kata 'belum aktif di database' hilang dari jawaban tersimpan dan dokumen tambahan", () => {
  for (const file of ["../src/lib/formQuestions.ts", "../src/lib/profileDocuments.ts"]) { // dua berkas yang diperiksa
    assert.doesNotMatch(read(file), /belum aktif di database/); // frasa itu tidak boleh ada
  }
});

/*
 * =====================================================================================================
 * NotificationSettingsCard.tsx : kartu pengaturan notifikasi (WhatsApp dengan OTP, email, dan jenis kabar)
 * =====================================================================================================
 *
 * PERAN FILE
 * Kartu di halaman Pengaturan untuk mengatur ke mana Applify mengabari pengguna: (1) WhatsApp, dengan alur verifikasi nomor lewat kode OTP 6 digit,
 * (2) email notifikasi sistem (selalu ke email akun login, tidak bisa diubah dari sini), dan (3) jenis kabar apa saja yang dikirim (formulir siap
 * ditinjau, lamaran terkirim, butuh kode keamanan, pengingat follow-up, klaim terkunci). Bila server mematikan fitur ini, kartu hanya menampilkan
 * "Belum tersedia" tanpa formulir.
 *
 * POSISI DI ALUR APPLIFY
 *   - Dipanggil oleh: src/routes/settings.tsx (halaman Pengaturan).
 *   - Memanggil: automationApi (src/services/automationApi.ts) untuk getNotificationStatus, getNotificationPreferences, requestWhatsappOtp,
 *     verifyWhatsappOtp, updateNotificationPreferences, testWhatsappNotification (semuanya ke backend Fastify di /api/notifications/...);
 *     describeApiError (src/lib/apiErrors.ts) untuk pesan galat Indonesia; fungsi teks dan aturan di src/lib/notificationCard.ts.
 *   - Tes: tests/notificationCard.test.ts, tests/notificationHardening.test.ts, tests/onboardingJobsExtension.test.ts.
 *
 * ANALOGI LARAVEL
 * Mirip halaman "Notification Settings" Livewire/Blade: form dengan preferensi per kanal (seperti NotificationChannel di Laravel) dan alur verifikasi
 * nomor lewat OTP (seperti Laravel Fortify 2FA atau verifikasi SMS). Backend-nyalah yang mengirim pesan; kartu ini hanya mengatur preferensi.
 *
 * KONSEP REACT DI FILE INI
 *   - Komponen = fungsi yang mengembalikan JSX (seperti Blade component); tidak ada props di sini.
 *   - useState = variabel yang kalau diubah lewat setter membuat komponen dirender ulang otomatis. Kartu ini punya banyak state: loading, saving,
 *     isian nomor, OTP, status verifikasi, pilihan email, pilihan event, pesan sukses (notice) dan pesan galat (error).
 *   - useEffect = kode yang jalan sesudah tampil; dengan `[]` hanya sekali saat pertama tampil (memuat preferensi dari server).
 *   - render ulang = fungsi komponen dipanggil lagi dengan state baru; tiga `return` berbeda (memuat, belum tersedia, formulir) dipilih tiap render.
 *
 * DAFTAR ISI
 *   - EVENT_LABELS              : daftar jenis kabar dan labelnya.
 *   - NotificationSettingsCard  : komponen; berisi efek memuat, handleRequestOtp, handleVerifyOtp, handleSavePrefs, handleTestWa.
 *
 * PERTANYAAN PENGUJI YANG MUNGKIN MUNCUL
 *   T: Kenapa alamat email tidak bisa diubah di kartu ini?
 *   J: Email notifikasi selalu ke email akun login; server menolak alamat yang dikirim klien. Kolom email dibuat readOnly dan hanya checkbox Aktif yang bisa diubah.
 *   T: Apa urutan alur verifikasi WhatsApp?
 *   J: (1) pengguna mengisi nomor lalu menekan Kirim OTP (requestWhatsappOtp); (2) server mengirim kode 6 digit; kolom OTP muncul (otpSent true);
 *      (3) pengguna mengisi kode lalu Verifikasi OTP (verifyWhatsappOtp); (4) bila cocok, waVerified true dan notifikasi diaktifkan; (5) checkbox
 *      Aktifkan dan tombol Simpan menyimpan preferensi.
 *   T: Kenapa mengubah nomor membuat status Terverifikasi hilang?
 *   J: Nomor baru belum diverifikasi; handler onChange pada kolom nomor memanggil setWaVerified(false) supaya pengguna memverifikasi ulang.
 *   T: Apa yang terjadi bila `active` dihapus dari efek?
 *   J: Bila komponen dilepas sebelum jawaban server tiba, setState dipanggil pada komponen yang sudah hilang; `active` mencegahnya.
 *   T: Mengapa getNotificationStatus diberi .catch(() => ({}))?
 *   J: Status kanal hanya pelengkap. Bila gagal, kartu tetap lanjut memakai preferensi (nilai kosong berarti kanal dianggap belum diketahui).
 */

// Hook React: useEffect = kode sesudah tampil / saat dependensi berubah; useState = state komponen.
import { useEffect, useState } from "react";
// lucide-react = pustaka ikon SVG berbentuk komponen React: centang, spinner, surat, pesan, kirim, perisai peringatan.
import { CheckCircle2, Loader2, Mail, MessageSquare, Send, ShieldAlert } from "lucide-react";
// Klien HTTP ke backend Fastify (src/services/automationApi.ts); semua fungsi notifikasi ada di sini.
import { automationApi } from "@/services/automationApi";
// describeApiError(galat, pesanCadangan) = mengubah galat API (kode dari server) menjadi pesan Indonesia; isi galat penyedia tidak pernah tampil.
import { describeApiError } from "@/lib/apiErrors";
// Dari src/lib/notificationCard.ts: teks keadaan "Belum tersedia", dua pemeriksa keadaan (pemeriksa seluruh kartu dan pemeriksa kanal WhatsApp)
// dan whatsappStatusLabel (label status bila belum terverifikasi).
import {
  NOTIFICATIONS_UNAVAILABLE_TEXT,
  NOTIFICATIONS_UNAVAILABLE_TITLE,
  notificationsUnavailable,
  whatsappStatusLabel,
  whatsappUnavailable,
} from "@/lib/notificationCard";

/*
 * EVENT_LABELS: daftar jenis kabar. Tipe `Array<{ key: "..." | "..."; label: string }>` = array objek yang `key`-nya wajib salah satu dari lima teks
 * literal (union type), jadi salah ketik kunci langsung ditandai TypeScript. `key` dikirim ke server (notifyEvents); `label` tampil di layar.
 * Catatan isi: butir "Pengingat follow-up" berlabel "(belum aktif)" karena pengingat itu belum dijanjikan ke pengguna.
 * Kalau diubah: menambah kunci baru di sini tanpa dukungan di server hanya menambah kotak centang yang tidak berpengaruh.
 */
const EVENT_LABELS: Array<{ key: "ready" | "submitted" | "awaiting_code" | "follow_up" | "locked_claim"; label: string }> = [
  { key: "ready", label: "Formulir terisi & siap ditinjau" },
  { key: "submitted", label: "Lamaran berhasil terkirim" },
  { key: "awaiting_code", label: "Agen meminta kode keamanan email" },
  { key: "follow_up", label: "Pengingat follow-up 4 hari (belum aktif)" },
  { key: "locked_claim", label: "Klaim persetujuan terkunci / butuh cek" },
];

// Props: tidak ada. Nilai kembali: salah satu dari tiga JSX (memuat, "Belum tersedia", atau formulir lengkap). Efek samping: memanggil backend
// (memuat, minta OTP, verifikasi OTP, simpan preferensi, kirim pesan uji WhatsApp).
// Kalau diubah: memindahkan pengecekan "Belum tersedia" ke bawah formulir membuat formulir tampil sebentar padahal fitur mati (tes menjaga urutannya).
/**
 * Pengaturan kanal notifikasi per-user (WhatsApp dengan verifikasi OTP 6 digit, dan email).
 *
 * Email notifikasi selalu dikirim ke email akun login dan tidak bisa diubah di sini (server menolak alamat dari
 * klien). Pesan galat berasal dari kode galat server lewat describeApiError; isi galat penyedia tidak pernah tampil.
 */
export function NotificationSettingsCard() {
  // loading = true sampai preferensi dari server selesai dibaca; saving = ada permintaan simpan/OTP yang sedang berjalan (mematikan tombol).
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // migrationPending dan serverChannels: status dari server. serverChannels bertipe objek dengan field opsional `?` (telegram, notificationsEnabled,
  // whatsappKapso, email); awalnya objek kosong.
  // Fitur mati di sisi server (tabel belum siap): kartu hanya berkata "Belum tersedia".
  const [migrationPending, setMigrationPending] = useState(false);
  const [serverChannels, setServerChannels] = useState<{ telegram?: boolean; notificationsEnabled?: boolean; whatsappKapso?: boolean; email?: boolean }>({});

  // Lima state alur WhatsApp: phoneInput = isi kolom nomor; otpInput = isi kolom kode; otpSent = true setelah OTP diminta (menampilkan kolom kode);
  // waVerified = nomor terverifikasi; waEnabled = notifikasi WhatsApp otomatis aktif.
  const [phoneInput, setPhoneInput] = useState("");
  const [otpInput, setOtpInput] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [waVerified, setWaVerified] = useState(false);
  const [waEnabled, setWaEnabled] = useState(false);

  // accountEmail = email akun dari server (null bila belum terkonfirmasi); emailEnabled = checkbox email; events = peta kunci event -> aktif atau tidak
  // (`Record<string, boolean>`), awalnya semua true; notice = pesan sukses; error = pesan galat (teks kosong = tidak ada).
  // Email akun (read-only) dari server; null bila belum terkonfirmasi atau tidak tersedia.
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [events, setEvents] = useState<Record<string, boolean>>({
    ready: true,
    submitted: true,
    awaiting_code: true,
    follow_up: true,
    locked_claim: true,
  });

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Efek sekali saat pertama tampil: memuat status kanal dan preferensi dari server.
  useEffect(() => {
    let active = true;
    // IIFE async (fungsi async yang langsung dipanggil): useEffect tidak boleh menerima fungsi async langsung, jadi dibungkus.
    (async () => {
      try {
        // Promise.all menjalankan dua permintaan bersamaan dan menunggu keduanya (destructuring array hasil: st dan prefs). Padanan Laravel: dua panggilan service
        // yang diparalelkan. `.catch(() => ({}))` pada status membuat kegagalan status tidak menggagalkan keseluruhan.
        const [st, prefs] = await Promise.all([
          automationApi.getNotificationStatus().catch(() => ({})),
          automationApi.getNotificationPreferences(),
        ]);
        // Komponen sudah dilepas selagi menunggu: jangan ubah state.
        if (!active) return;
        // Salin hasil ke state. `Boolean(x)` mengubah nilai apa pun menjadi true/false; `?? ""` dan `?? null` memberi nilai cadangan bila field kosong.
        setServerChannels(st);
        setMigrationPending(Boolean(prefs.migrationPending));
        setPhoneInput(prefs.whatsappPhone ?? "");
        setWaVerified(Boolean(prefs.whatsappVerified));
        setWaEnabled(Boolean(prefs.whatsappEnabled));
        setAccountEmail(prefs.emailAddress ?? null);
        setEmailEnabled(Boolean(prefs.emailEnabled));
        if (prefs.notifyEvents) setEvents(prefs.notifyEvents);
      // Galat memuat: tampilkan pesan Indonesia (describeApiError memakai teks cadangan bila kode galat tidak dikenal); `active` dicek agar tidak mengubah state sesudah dilepas.
      } catch (err) {
        if (active) {
          setError(
            describeApiError(
              err,
              "Pengaturan notifikasi belum bisa dimuat. Periksa koneksi internetmu lalu muat ulang halaman ini. Pengaturanmu tetap tersimpan.",
            ),
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    // Pembersih efek: tandai efek tidak aktif.
    return () => {
      active = false;
    };
  }, []);

  // Handler Kirim OTP WhatsApp. Langkah: (1) saving true, kosongkan error dan notice; (2) minta OTP ke server untuk nomor di kolom; (3) simpan nomor yang dinormalkan
  // server (res.phone), tampilkan kolom kode (otpSent), beri pesan sukses; (4) galat: pesan Indonesia; (5) finally: saving false.
  const handleRequestOtp = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await automationApi.requestWhatsappOtp(phoneInput);
      setPhoneInput(res.phone);
      setOtpSent(true);
      setNotice(`Kode OTP 6 digit telah dikirim ke WhatsApp ${res.phone}.`);
    } catch (err) {
      setError(
        describeApiError(
          err,
          "Kode OTP WhatsApp belum bisa dikirim. Pastikan nomormu aktif dan periksa koneksi internetmu lalu coba lagi. Pengaturanmu tidak hilang.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  // Handler Verifikasi OTP. Mengirim nomor dan kode; bila cocok, status verifikasi dan aktif diambil dari jawaban server, kolom OTP ditutup dan dikosongkan.
  const handleVerifyOtp = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await automationApi.verifyWhatsappOtp(phoneInput, otpInput);
      setWaVerified(Boolean(updated.whatsappVerified));
      setWaEnabled(Boolean(updated.whatsappEnabled));
      setOtpSent(false);
      setOtpInput("");
      setNotice("Nomor WhatsApp berhasil diverifikasi dan diaktifkan.");
    } catch (err) {
      setError(describeApiError(err, "Kode OTP tidak cocok atau kedaluwarsa."));
    } finally {
      setSaving(false);
    }
  };

  // Handler Simpan preferensi. Mengirim tiga hal: whatsappEnabled, emailEnabled (hanya true bila email akun ada: `emailEnabled && Boolean(accountEmail)`), dan notifyEvents.
  const handleSavePrefs = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await automationApi.updateNotificationPreferences({
        whatsappEnabled: waEnabled,
        // Email hanya bisa aktif bila email akun tersedia; server menolak 400 bila tidak.
        emailEnabled: emailEnabled && Boolean(accountEmail),
        notifyEvents: events,
      });
      setNotice("Preferensi notifikasi disimpan.");
    } catch (err) {
      setError(
        describeApiError(
          err,
          "Preferensi notifikasi belum tersimpan. Periksa koneksi internetmu lalu tekan Simpan lagi. Pilihanmu di layar belum hilang.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  // Handler Uji WhatsApp: meminta server mengirim satu pesan uji ke nomor terverifikasi. Pesan sukses menyuruh pengguna mengecek WhatsApp.
  const handleTestWa = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await automationApi.testWhatsappNotification();
      setNotice("Pesan uji WhatsApp terkirim. Cek WhatsApp-mu.");
    } catch (err) {
      setError(
        describeApiError(
          err,
          "Pesan uji WhatsApp belum bisa dikirim. Periksa koneksi internetmu dan pastikan nomormu aktif lalu coba lagi.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  // Keadaan 1: selagi memuat tampilkan teks "Memuat..." dengan spinner (early return).
  if (loading) {
    return (
      <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Memuat pengaturan notifikasi...
      </div>
    );
  }

  // Keadaan 2: bila server mematikan fitur (tabel belum siap atau saklar mati), tampilkan kotak "Belum tersedia" tanpa formulir. Pemeriksaan ini ada SEBELUM formulir.
  // Server mematikan fiturnya (saklar mati atau tabel belum siap): tidak ada formulir yang pasti gagal.
  if (notificationsUnavailable({ migrationPending, notificationsEnabled: serverChannels.notificationsEnabled })) {
    return (
      <div role="status" data-testid="notifications-unavailable" className="mt-4 rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3.5">
        <p className="text-xs font-semibold text-[#16150F]">{NOTIFICATIONS_UNAVAILABLE_TITLE}</p>
        <p className="mt-1 text-xs text-muted-foreground">{NOTIFICATIONS_UNAVAILABLE_TEXT}</p>
      </div>
    );
  }

  // waUnavailable = true bila kanal WhatsApp tidak tersedia di server; dipakai mematikan kolom nomor, tombol OTP, checkbox, dan tombol uji.
  const waUnavailable = whatsappUnavailable({ whatsappKapso: serverChannels.whatsappKapso });

  // Keadaan 3 (formulir). Struktur JSX di bawah: <div> > (a) kotak sukses `notice` bila ada > (b) kotak galat `error` bila ada > (c) kartu WhatsApp: judul dengan lencana
  // Terverifikasi atau label status, kolom nomor + tombol Kirim OTP, kolom OTP + Verifikasi (hanya bila otpSent), checkbox Aktifkan, tombol Uji (hanya bila waVerified) >
  // (d) kartu Email: kolom email readOnly, checkbox Aktif, teks penjelas > (e) daftar checkbox jenis kabar (`EVENT_LABELS.map`; `[ev.key]: e.target.checked` = computed
  // property name, memperbarui satu kunci tanpa mengubah state lama lewat spread `...prev`) > (f) tombol Simpan Preferensi Notifikasi.
  // Kondisi `{x && (...)}` = render bersyarat (seperti @if); `cond ? a : b` = dua pilihan. Kolom input memakai `value` + `onChange` (controlled input: state jadi sumber kebenaran).
  return (
    <div className="mt-4 space-y-4">

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-start gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* WhatsApp */}
      <div className="rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16150F]">
            <MessageSquare className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            WhatsApp
          </span>
          {waVerified ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Terverifikasi
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {whatsappStatusLabel({ whatsappKapso: serverChannels.whatsappKapso })}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="tel"
            value={phoneInput}
            onChange={(e) => {
              setPhoneInput(e.target.value);
              setWaVerified(false);
            }}
            disabled={waUnavailable}
            placeholder="+62812xxxxxxxx"
            aria-label="Nomor WhatsApp"
            className="flex-1 min-w-[180px] min-h-10 rounded-lg border border-[#999999] bg-white px-3 text-sm"
          />
          <button
            type="button"
            onClick={handleRequestOtp}
            disabled={saving || waUnavailable || !phoneInput.trim()}
            className="min-h-10 px-3 rounded-lg bg-[#0A5BE0] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60"
          >
            Kirim OTP WhatsApp
          </button>
        </div>

        {otpSent && (
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              placeholder="6 digit OTP"
              aria-label="Kode OTP WhatsApp"
              className="w-36 min-h-10 rounded-lg border border-[#999999] bg-white px-3 text-sm font-mono"
            />
            <button
              type="button"
              onClick={handleVerifyOtp}
              disabled={saving || !otpInput.trim()}
              className="min-h-10 px-3 rounded-lg bg-[#16150F] text-white text-xs font-semibold disabled:opacity-60"
            >
              Verifikasi OTP
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={waEnabled}
              disabled={!waVerified || waUnavailable}
              onChange={(e) => setWaEnabled(e.target.checked)}
              className="h-4 w-4"
            />
            Aktifkan notifikasi WhatsApp otomatis
          </label>
          {waVerified && (
            <button
              type="button"
              onClick={handleTestWa}
              disabled={saving || waUnavailable}
              className="min-h-9 px-3 rounded-lg border border-black/15 bg-white text-xs font-medium hover:border-[#0A5BE0] inline-flex items-center gap-1"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Uji WhatsApp
            </button>
          )}
        </div>
      </div>

      {/* Email Transaksional */}
      <div className="rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16150F]">
            <Mail className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
            Email Notifikasi Sistem
          </span>
          <span className="text-xs text-muted-foreground">Terpisah dari Gmail untuk kirim lamaran</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="email"
            value={accountEmail ?? ""}
            readOnly
            tabIndex={-1}
            placeholder="Email akun belum terkonfirmasi"
            aria-label="Email akun (tidak bisa diubah)"
            className="flex-1 min-w-[200px] min-h-10 rounded-lg border border-black/10 bg-[#EFEEE8] px-3 text-sm text-[#16150F] cursor-not-allowed"
          />
          <label className="inline-flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={emailEnabled && Boolean(accountEmail)}
              disabled={!accountEmail}
              onChange={(e) => setEmailEnabled(e.target.checked)}
              className="h-4 w-4"
            />
            Aktif
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          {accountEmail
            ? "Notifikasi dikirim ke email akun loginmu. Alamat ini tidak bisa diganti di sini."
            : "Email akunmu belum terkonfirmasi atau tidak tersedia, jadi notifikasi email belum bisa diaktifkan."}
        </p>
      </div>

      {/* Pilihan Event */}
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-[#16150F]">Jenis kabar yang dikirim:</p>
        <div className="grid sm:grid-cols-2 gap-1.5">
          {EVENT_LABELS.map((ev) => (
            <label key={ev.key} className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={Boolean(events[ev.key])}
                onChange={(e) => setEvents((prev) => ({ ...prev, [ev.key]: e.target.checked }))}
                className="h-4 w-4"
              />
              {ev.label}
            </label>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={handleSavePrefs}
        disabled={saving}
        className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-60 inline-flex items-center gap-2"
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        Simpan Preferensi Notifikasi
      </button>
    </div>
  );
}

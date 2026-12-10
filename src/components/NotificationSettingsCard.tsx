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
  NOTIFICATIONS_UNAVAILABLE_TEXT, // teks isi kotak "Belum tersedia" (netral, tanpa istilah teknis)
  NOTIFICATIONS_UNAVAILABLE_TITLE, // judul kotak "Belum tersedia"
  notificationsUnavailable, // fungsi: apakah seluruh fitur notifikasi mati (migrasi belum jalan atau server menonaktifkan)
  whatsappStatusLabel, // fungsi: teks status kanal WhatsApp di sebelah judul
  whatsappUnavailable, // fungsi: apakah kanal WhatsApp tidak tersedia di server
// Akhir impor dari "@/lib/notificationCard".
} from "@/lib/notificationCard";

/*
 * EVENT_LABELS: daftar jenis kabar. Tipe `Array<{ key: "..." | "..."; label: string }>` = array objek yang `key`-nya wajib salah satu dari lima teks
 * literal (union type), jadi salah ketik kunci langsung ditandai TypeScript. `key` dikirim ke server (notifyEvents); `label` tampil di layar.
 * Catatan isi: butir "Pengingat follow-up" berlabel "(belum aktif)" karena pengingat itu belum dijanjikan ke pengguna.
 * Kalau diubah: menambah kunci baru di sini tanpa dukungan di server hanya menambah kotak centang yang tidak berpengaruh.
 */
const EVENT_LABELS: Array<{ key: "ready" | "submitted" | "awaiting_code" | "follow_up" | "locked_claim"; label: string }> = [
  { key: "ready", label: "Formulir terisi & siap ditinjau" }, // key dikirim ke server; label tampil di layar
  { key: "submitted", label: "Lamaran berhasil terkirim" }, // peristiwa: lamaran terkirim
  { key: "awaiting_code", label: "Agen meminta kode keamanan email" }, // peristiwa: agen butuh kode keamanan email dari pengguna
  { key: "follow_up", label: "Pengingat follow-up 4 hari (belum aktif)" }, // label sengaja memuat "(belum aktif)": pengingat ini belum dijanjikan ke pengguna (tes menjaga teks ini)
  { key: "locked_claim", label: "Klaim persetujuan terkunci / butuh cek" }, // peristiwa: klaim persetujuan terkunci, perlu dicek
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
  const [saving, setSaving] = useState(false); // true selama simpan, kirim OTP, atau verifikasi berjalan; mengunci tombol agar tidak ada klik ganda
  // migrationPending dan serverChannels: status dari server. serverChannels bertipe objek dengan field opsional `?` (telegram, notificationsEnabled,
  // whatsappKapso, email); awalnya objek kosong.
  // Fitur mati di sisi server (tabel belum siap): kartu hanya berkata "Belum tersedia".
  const [migrationPending, setMigrationPending] = useState(false);
  const [serverChannels, setServerChannels] = useState<{ telegram?: boolean; notificationsEnabled?: boolean; whatsappKapso?: boolean; email?: boolean }>({}); // status kanal dari server: apakah WhatsApp aktif di server, apakah fitur notifikasi hidup, dan apakah email tersedia

  // Lima state alur WhatsApp: phoneInput = isi kolom nomor; otpInput = isi kolom kode; otpSent = true setelah OTP diminta (menampilkan kolom kode);
  // waVerified = nomor terverifikasi; waEnabled = notifikasi WhatsApp otomatis aktif.
  const [phoneInput, setPhoneInput] = useState("");
  const [otpInput, setOtpInput] = useState(""); // isi kolom kode OTP yang diketik pengguna
  const [otpSent, setOtpSent] = useState(false); // true setelah OTP berhasil dikirim; menampilkan kolom OTP
  const [waVerified, setWaVerified] = useState(false); // nomor sudah diverifikasi lewat OTP
  const [waEnabled, setWaEnabled] = useState(false); // pengguna mengaktifkan notifikasi WhatsApp otomatis (checkbox)

  // accountEmail = email akun dari server (null bila belum terkonfirmasi); emailEnabled = checkbox email; events = peta kunci event -> aktif atau tidak
  // (`Record<string, boolean>`), awalnya semua true; notice = pesan sukses; error = pesan galat (teks kosong = tidak ada).
  // Email akun (read-only) dari server; null bila belum terkonfirmasi atau tidak tersedia.
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [emailEnabled, setEmailEnabled] = useState(false); // pengguna mengaktifkan notifikasi email (checkbox)
  const [events, setEvents] = useState<Record<string, boolean>>({ // pilihan jenis kabar; nilai awal semua aktif, diganti data server bila ada
    ready: true, // kabar formulir terisi dan siap ditinjau
    submitted: true, // kabar lamaran terkirim
    awaiting_code: true, // kabar agen meminta kode keamanan
    follow_up: true, // kabar pengingat follow-up (belum aktif di server)
    locked_claim: true, // kabar klaim terkunci
  });

  const [notice, setNotice] = useState(""); // pesan sukses hijau; kosong = tidak tampil
  const [error, setError] = useState(""); // pesan galat merah; kosong = tidak tampil

  // Efek sekali saat pertama tampil: memuat status kanal dan preferensi dari server.
  useEffect(() => {
    let active = true; // penanda "komponen masih ada"; cleanup mengubahnya jadi false agar jawaban yang terlambat tidak mengubah state komponen yang sudah lepas
    // IIFE async (fungsi async yang langsung dipanggil): useEffect tidak boleh menerima fungsi async langsung, jadi dibungkus.
    (async () => {
      try { // try/catch/finally karena dua panggilan jaringan bisa gagal
        // Promise.all menjalankan dua permintaan bersamaan dan menunggu keduanya (destructuring array hasil: st dan prefs). Padanan Laravel: dua panggilan service
        // yang diparalelkan. `.catch(() => ({}))` pada status membuat kegagalan status tidak menggagalkan keseluruhan.
        const [st, prefs] = await Promise.all([
          automationApi.getNotificationStatus().catch(() => ({})), // status kanal (GET /api/notifications/status); .catch menelan galatnya dan memakai objek kosong, jadi kegagalan status tidak menggagalkan pemuatan preferensi
          automationApi.getNotificationPreferences(), // preferensi pengguna (GET /api/notifications/preferences), tanpa catch: bila ini gagal, masuk ke catch di bawah
        ]);
        // Komponen sudah dilepas selagi menunggu: jangan ubah state.
        if (!active) return;
        // Salin hasil ke state. `Boolean(x)` mengubah nilai apa pun menjadi true/false; `?? ""` dan `?? null` memberi nilai cadangan bila field kosong.
        setServerChannels(st); // simpan status kanal dari server
        setMigrationPending(Boolean(prefs.migrationPending)); // tanda migrasi belum dijalankan di database
        setPhoneInput(prefs.whatsappPhone ?? ""); // nomor WhatsApp tersimpan atau kosong
        setWaVerified(Boolean(prefs.whatsappVerified)); // Boolean() memastikan nilai true/false
        setWaEnabled(Boolean(prefs.whatsappEnabled)); // apakah notifikasi WhatsApp otomatis aktif
        setAccountEmail(prefs.emailAddress ?? null); // email akun login; null bila belum terkonfirmasi
        setEmailEnabled(Boolean(prefs.emailEnabled)); // apakah notifikasi email aktif
        if (prefs.notifyEvents) setEvents(prefs.notifyEvents); // pakai pilihan jenis kabar dari server bila ada; jika tidak, pertahankan nilai awal
      // Galat memuat: tampilkan pesan Indonesia (describeApiError memakai teks cadangan bila kode galat tidak dikenal); `active` dicek agar tidak mengubah state sesudah dilepas.
      } catch (err) {
        if (active) { // hanya tampilkan galat bila komponen masih ada
          setError( // setError menerima kalimat dari describeApiError
            describeApiError( // ubah galat jadi kalimat Indonesia yang aman
              err, // galat asli (jaringan, 401, 5xx)
              "Pengaturan notifikasi belum bisa dimuat. Periksa koneksi internetmu lalu muat ulang halaman ini. Pengaturanmu tetap tersimpan.", // kalimat cadangan: apa yang terjadi, apa yang bisa dilakukan, dan bahwa pengaturan tetap tersimpan
            ),
          );
        }
      } finally { // finally: pemuatan selesai pada sukses maupun galat
        if (active) setLoading(false); // matikan tampilan "Memuat..." hanya bila komponen masih ada
      }
    // Fungsi async langsung dipanggil, karena callback useEffect tidak boleh async.
    })();
    // Pembersih efek: tandai efek tidak aktif.
    return () => {
      active = false; // cleanup: tandai mati
    };
  // Dependensi efek []: efek dijalankan ulang bila nilainya berubah.
  }, []);

  // Handler Kirim OTP WhatsApp. Langkah: (1) saving true, kosongkan error dan notice; (2) minta OTP ke server untuk nomor di kolom; (3) simpan nomor yang dinormalkan
  // server (res.phone), tampilkan kolom kode (otpSent), beri pesan sukses; (4) galat: pesan Indonesia; (5) finally: saving false.
  const handleRequestOtp = async () => {
    setSaving(true); // kunci tombol selama proses
    setError(""); // hapus galat lama
    setNotice(""); // hapus pesan sukses lama
    try { // try/catch/finally karena memanggil jaringan
      const res = await automationApi.requestWhatsappOtp(phoneInput); // POST /api/notifications/whatsapp/request-otp: input nomor yang diketik, output objek dengan phone (nomor yang dipakai server); server mengirim kode 6 digit ke WhatsApp
      setPhoneInput(res.phone); // pakai nomor hasil normalisasi server supaya tampilan sama dengan yang disimpan
      setOtpSent(true); // tampilkan kolom OTP
      setNotice(`Kode OTP 6 digit telah dikirim ke WhatsApp ${res.phone}.`); // pesan sukses menyebut nomor tujuan OTP
    } catch (err) { // galat: nomor tidak aktif, terlalu sering meminta, atau jaringan
      setError( // setError dengan kalimat aman
        describeApiError( // ubah galat jadi kalimat Indonesia
          err, // galat asli
          "Kode OTP WhatsApp belum bisa dikirim. Pastikan nomormu aktif dan periksa koneksi internetmu lalu coba lagi. Pengaturanmu tidak hilang.", // kalimat cadangan: periksa nomor dan koneksi, pengaturan tidak hilang
        ),
      );
    // finally: selalu jalan sesudah try atau catch.
    } finally {
      setSaving(false); // buka kunci tombol, sukses atau gagal
    }
  };

  // Handler Verifikasi OTP. Mengirim nomor dan kode; bila cocok, status verifikasi dan aktif diambil dari jawaban server, kolom OTP ditutup dan dikosongkan.
  const handleVerifyOtp = async () => {
    setSaving(true); // kunci tombol selama verifikasi
    setError(""); // hapus galat lama
    setNotice(""); // hapus pesan sukses lama
    try { // try/catch/finally karena memanggil jaringan
      const updated = await automationApi.verifyWhatsappOtp(phoneInput, otpInput); // POST /api/notifications/whatsapp/verify-otp: input nomor dan kode, output pengaturan terbaru (verified, enabled); salah atau kedaluwarsa memberi galat
      setWaVerified(Boolean(updated.whatsappVerified)); // tandai terverifikasi sesuai jawaban server
      setWaEnabled(Boolean(updated.whatsappEnabled)); // aktif atau tidak mengikuti jawaban server
      setOtpSent(false); // sembunyikan kolom OTP
      setOtpInput(""); // kosongkan kolom OTP supaya kode lama tidak tersisa
      setNotice("Nomor WhatsApp berhasil diverifikasi dan diaktifkan."); // pesan sukses hijau
    } catch (err) { // kode salah atau kedaluwarsa
      setError(describeApiError(err, "Kode OTP tidak cocok atau kedaluwarsa.")); // pesan galat dengan kalimat cadangan netral
    } finally { // finally selalu jalan
      setSaving(false); // buka kunci tombol
    }
  };

  // Handler Simpan preferensi. Mengirim tiga hal: whatsappEnabled, emailEnabled (hanya true bila email akun ada: `emailEnabled && Boolean(accountEmail)`), dan notifyEvents.
  const handleSavePrefs = async () => {
    setSaving(true); // kunci tombol selama simpan
    setError(""); // hapus galat lama
    setNotice(""); // hapus pesan sukses lama
    try { // try/catch/finally karena memanggil jaringan
      await automationApi.updateNotificationPreferences({ // PUT /api/notifications/preferences; server memvalidasi lalu menyimpan; yang dikirim hanya field di objek ini
        whatsappEnabled: waEnabled, // status checkbox WhatsApp; dugaan: server menolak mengaktifkan bila nomor belum terverifikasi (belum diverifikasi di kode backend dalam tugas ini)
        // Email hanya bisa aktif bila email akun tersedia; server menolak 400 bila tidak.
        emailEnabled: emailEnabled && Boolean(accountEmail),
        notifyEvents: events, // pilihan jenis kabar apa adanya (objek key ke true/false)
      });
      setNotice("Preferensi notifikasi disimpan."); // pesan sukses hijau
    } catch (err) { // galat: server menolak atau jaringan
      setError( // pesan galat; pilihan di layar tidak dihapus, jadi pengguna bisa menekan Simpan lagi
        describeApiError( // describeApiError mengubah galat jadi kalimat Indonesia
          err, // galat asli
          "Preferensi notifikasi belum tersimpan. Periksa koneksi internetmu lalu tekan Simpan lagi. Pilihanmu di layar belum hilang.", // kalimat cadangan
        ),
      );
    } finally { // finally selalu jalan
      setSaving(false); // buka kunci tombol
    }
  };

  // Handler Uji WhatsApp: meminta server mengirim satu pesan uji ke nomor terverifikasi. Pesan sukses menyuruh pengguna mengecek WhatsApp.
  const handleTestWa = async () => {
    setSaving(true); // kunci tombol selama pengiriman
    setError(""); // hapus galat lama
    setNotice(""); // hapus pesan sukses lama
    try { // try/catch/finally karena memanggil jaringan
      await automationApi.testWhatsappNotification(); // POST /api/notifications/whatsapp/test: server mengirim pesan uji WhatsApp; tidak ada data dari klien selain sesi login
      setNotice("Pesan uji WhatsApp terkirim. Cek WhatsApp-mu."); // pesan sukses: minta pengguna cek WhatsApp
    } catch (err) { // galat: nomor tidak aktif atau jaringan
      setError( // pesan galat aman
        describeApiError( // describeApiError
          err, // galat asli
          "Pesan uji WhatsApp belum bisa dikirim. Periksa koneksi internetmu dan pastikan nomormu aktif lalu coba lagi.", // kalimat cadangan
        ),
      );
    } finally { // finally selalu jalan
      setSaving(false); // buka kunci tombol
    }
  };

  // Keadaan 1: selagi memuat tampilkan teks "Memuat..." dengan spinner (early return).
  if (loading) {
    // Mulai mengembalikan tampilan (JSX).
    return (
      // Wadah (kelas Tailwind).
      <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
        {/* Komponen Loader2 (kelas Tailwind). */}
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        {/* Teks saat pengaturan notifikasi masih diambil dari server. */}
        Memuat pengaturan notifikasi...
      </div>
    );
  }

  // Keadaan 2: bila server mematikan fitur (tabel belum siap atau saklar mati), tampilkan kotak "Belum tersedia" tanpa formulir. Pemeriksaan ini ada SEBELUM formulir.
  // Server mematikan fiturnya (saklar mati atau tabel belum siap): tidak ada formulir yang pasti gagal.
  if (notificationsUnavailable({ migrationPending, notificationsEnabled: serverChannels.notificationsEnabled })) {
    // Mulai mengembalikan tampilan (JSX).
    return (
      // Wadah (pesan status (role status); penanda tes notifications-unavailable; kelas Tailwind).
      <div role="status" data-testid="notifications-unavailable" className="mt-4 rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3.5">
        {/* Paragraf (kelas Tailwind). */}
        <p className="text-xs font-semibold text-[#16150F]">{NOTIFICATIONS_UNAVAILABLE_TITLE}</p>
        {/* Paragraf (kelas Tailwind). */}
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
    // Wadah (kelas Tailwind).
    <div className="mt-4 space-y-4">

      {/* Pesan sukses hijau, hanya tampil bila notice terisi. */}
      {notice && (
        // Wadah (pesan status (role status); kelas Tailwind).
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {/* Isi pesan sukses. */}
          {notice}
        </div>
      )}

      {/* Pesan galat merah, hanya tampil bila error terisi. */}
      {error && (
        // Wadah (pesan galat atau peringatan (role alert); kelas Tailwind).
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-start gap-2">
          {/* Ikon peringatan dekoratif. */}
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          {/* Teks galat. */}
          <span>{error}</span>
        </div>
      )}

      {/* WhatsApp */}
      <div className="rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3.5 space-y-3">
        {/* Baris judul kartu WhatsApp: nama kanal di kiri, status di kanan. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Judul kanal dengan ikon. */}
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16150F]">
            {/* Ikon pesan. */}
            <MessageSquare className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            {/* Nama kanal. */}
            WhatsApp
          </span>
          {/* Cabang if/else: lencana Terverifikasi bila nomor sudah diverifikasi, jika tidak teks status kanal. */}
          {waVerified ? (
            // Teks sebaris (kelas Tailwind).
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
              {/* Ikon centang dan teks Terverifikasi. */}
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Terverifikasi
            </span>
          // Cabang kalau kondisi di atas salah.
          ) : (
            // Teks sebaris (kelas Tailwind).
            <span className="text-xs text-muted-foreground">
              {/* Teks dibuat whatsappStatusLabel menurut status kanal dari server. */}
              {whatsappStatusLabel({ whatsappKapso: serverChannels.whatsappKapso })}
            </span>
          )}
        </div>

        {/* Baris nomor WhatsApp dan tombol Kirim OTP. */}
        <div className="flex flex-wrap gap-2">
          {/* Kolom nomor (input terkontrol): value dari state, onChange menulis balik dan mencabut status terverifikasi karena nomor berubah; nonaktif bila kanal tidak tersedia. */}
          {/* Jenis input: tel. Nilai terkendali dari state: phoneInput. Mati bila: waUnavailable. Teks petunjuk saat kosong. Label untuk pembaca layar. Kelas tampilan (Tailwind CSS). */}
          <input
            type="tel"
            value={phoneInput}
            onChange={(e) => {
              // Simpan ketikan nomor ke state setiap kali berubah (input terkontrol).
              setPhoneInput(e.target.value);
              // Nomor berubah, jadi status terverifikasi lama tidak berlaku lagi.
              setWaVerified(false);
            }}
            disabled={waUnavailable}
            placeholder="+62812xxxxxxxx"
            aria-label="Nomor WhatsApp"
            className="flex-1 min-w-[180px] min-h-10 rounded-lg border border-[#999999] bg-white px-3 text-sm"
          />
          {/* Tombol Kirim OTP WhatsApp: nonaktif saat proses, kanal tidak tersedia, atau nomor kosong. */}
          {/* Jenis button (bukan submit form). Saat diklik: handleRequestOtp. Mati bila: saving || waUnavailable || !phoneInput.trim(). Kelas tampilan (Tailwind CSS). */}
          <button
            type="button"
            onClick={handleRequestOtp}
            disabled={saving || waUnavailable || !phoneInput.trim()}
            className="min-h-10 px-3 rounded-lg bg-[#0A5BE0] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60"
          >
            {/* Label tombol: mengirim kode OTP ke nomor WhatsApp. */}
            Kirim OTP WhatsApp
          </button>
        </div>

        {/* Kolom OTP hanya tampil setelah OTP dikirim (otpSent). */}
        {otpSent && (
          // Wadah (kelas Tailwind).
          <div className="flex flex-wrap gap-2">
            {/* Kolom kode OTP: input teks bernilai angka (inputMode numeric memunculkan papan angka di HP). */}
            {/* Jenis input: text. Nilai terkendali dari state: otpInput. Saat isian berubah: (e) => setOtpInput(e.target.value). Teks petunjuk saat kosong. Label untuk pembaca layar. Kelas tampilan (Tailwind CSS). */}
            <input
              type="text"
              inputMode="numeric"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              placeholder="6 digit OTP"
              aria-label="Kode OTP WhatsApp"
              className="w-36 min-h-10 rounded-lg border border-[#999999] bg-white px-3 text-sm font-mono"
            />
            {/* Tombol Verifikasi OTP: nonaktif bila kode kosong atau sedang proses. */}
            {/* Jenis button (bukan submit form). Saat diklik: handleVerifyOtp. Mati bila: saving || !otpInput.trim(). Kelas tampilan (Tailwind CSS). */}
            <button
              type="button"
              onClick={handleVerifyOtp}
              disabled={saving || !otpInput.trim()}
              className="min-h-10 px-3 rounded-lg bg-[#16150F] text-white text-xs font-semibold disabled:opacity-60"
            >
              {/* Label tombol: memeriksa kode OTP yang dimasukkan pengguna. */}
              Verifikasi OTP
            </button>
          </div>
        )}

        {/* Baris checkbox aktifkan dan tombol uji. */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {/* Checkbox aktif: hanya bisa dicentang bila nomor terverifikasi dan kanal tersedia. */}
          <label className="inline-flex items-center gap-2 text-xs">
            {/* Kotak centang terkontrol: checked dari waEnabled, onChange menulis balik. */}
            {/* Jenis input: checkbox. Status centang: waEnabled. Mati bila: !waVerified || waUnavailable. Saat isian berubah: (e) => setWaEnabled(e.target.checked). Kelas tampilan (Tailwind CSS). */}
            <input
              type="checkbox"
              checked={waEnabled}
              disabled={!waVerified || waUnavailable}
              onChange={(e) => setWaEnabled(e.target.checked)}
              className="h-4 w-4"
            />
            {/* Label kotak centang: mengaktifkan notifikasi WhatsApp otomatis. */}
            Aktifkan notifikasi WhatsApp otomatis
          </label>
          {/* Tombol uji hanya muncul setelah nomor terverifikasi. */}
          {waVerified && (
            // Tombol.
            // Jenis button (bukan submit form). Saat diklik: handleTestWa. Mati bila: saving || waUnavailable. Kelas tampilan (Tailwind CSS).
            <button
              type="button"
              onClick={handleTestWa}
              disabled={saving || waUnavailable}
              className="min-h-9 px-3 rounded-lg border border-black/15 bg-white text-xs font-medium hover:border-[#0A5BE0] inline-flex items-center gap-1"
            >
              {/* Ikon kirim dan teks tombol. */}
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Uji WhatsApp
            </button>
          )}
        </div>
      </div>

      {/* Email Transaksional */}
      <div className="rounded-xl border border-black/[8%] bg-[#F7F6F2] p-3.5 space-y-2.5">
        {/* Baris judul kartu email. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {/* Judul kanal email dengan ikon. */}
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16150F]">
            {/* Ikon amplop. */}
            <Mail className="h-4 w-4 text-[#0A5BE0]" aria-hidden="true" />
            {/* Nama kanal. */}
            Email Notifikasi Sistem
          </span>
          {/* Keterangan: kanal ini terpisah dari Gmail yang dipakai mengirim lamaran. */}
          <span className="text-xs text-muted-foreground">Terpisah dari Gmail untuk kirim lamaran</span>
        </div>
        {/* Baris kolom email dan checkbox Aktif. */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Kolom email hanya-baca: alamat selalu dari akun login dan tidak bisa diubah di sini; tabIndex -1 mengeluarkannya dari urutan Tab. */}
          {/* Jenis input: email. Nilai terkendali dari state: accountEmail ?? "". Hanya baca. Teks petunjuk saat kosong. Label untuk pembaca layar. Kelas tampilan (Tailwind CSS). */}
          <input
            type="email"
            value={accountEmail ?? ""}
            readOnly
            tabIndex={-1}
            placeholder="Email akun belum terkonfirmasi"
            aria-label="Email akun (tidak bisa diubah)"
            className="flex-1 min-w-[200px] min-h-10 rounded-lg border border-black/10 bg-[#EFEEE8] px-3 text-sm text-[#16150F] cursor-not-allowed"
          />
          {/* Checkbox Aktif email. */}
          <label className="inline-flex items-center gap-2 text-xs">
            {/* Kotak centang: checked hanya bila email akun ada; nonaktif bila email akun tidak ada. */}
            {/* Jenis input: checkbox. Status centang: emailEnabled && Boolean(accountEmail). Mati bila: !accountEmail. Saat isian berubah: (e) => setEmailEnabled(e.target.checked). Kelas tampilan (Tailwind CSS). */}
            <input
              type="checkbox"
              checked={emailEnabled && Boolean(accountEmail)}
              disabled={!accountEmail}
              onChange={(e) => setEmailEnabled(e.target.checked)}
              className="h-4 w-4"
            />
            {/* Label checkbox. */}
            Aktif
          </label>
        </div>
        {/* Keterangan menurut ada atau tidaknya email akun. */}
        <p className="text-xs text-muted-foreground">
          {/* Ekspresi bersyarat: teks berbeda untuk email ada atau belum terkonfirmasi. */}
          {accountEmail
            // Email akun sudah ada: jelaskan tujuan notifikasi.
            ? "Notifikasi dikirim ke email akun loginmu. Alamat ini tidak bisa diganti di sini."
            // Belum ada atau belum terkonfirmasi: notifikasi email tidak bisa dinyalakan.
            : "Email akunmu belum terkonfirmasi atau tidak tersedia, jadi notifikasi email belum bisa diaktifkan."}
        </p>
      </div>

      {/* Pilihan Event */}
      <div className="space-y-1.5">
        {/* Judul daftar jenis kabar. */}
        <p className="text-xs font-semibold text-[#16150F]">Jenis kabar yang dikirim:</p>
        {/* Grid dua kolom di layar sedang ke atas. */}
        <div className="grid sm:grid-cols-2 gap-1.5">
          {/* map = perulangan (setara @foreach): satu checkbox per jenis kabar; key wajib unik. */}
          {EVENT_LABELS.map((ev) => (
            // Label (key unik untuk React; kelas Tailwind).
            <label key={ev.key} className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              {/* Kotak centang: checked dari events[kunci], onChange memperbarui satu kunci tanpa mengubah state lama (spread ...prev lalu timpa satu kunci). */}
              {/* Jenis input: checkbox. Status centang: Boolean(events[ev.key]). Saat isian berubah: (e) => setEvents((prev) => ({ ...prev, [ev.key]: e.targ.... Kelas tampilan (Tailwind CSS). */}
              <input
                type="checkbox"
                checked={Boolean(events[ev.key])}
                onChange={(e) => setEvents((prev) => ({ ...prev, [ev.key]: e.target.checked }))}
                className="h-4 w-4"
              />
              {/* Teks label jenis kabar. */}
              {ev.label}
            </label>
          ))}
        </div>
      </div>

      {/* Tombol Simpan Preferensi Notifikasi: memanggil handleSavePrefs; nonaktif saat saving. */}
      {/* Jenis button (bukan submit form). Saat diklik: handleSavePrefs. Mati bila: saving. Kelas tampilan (Tailwind CSS). */}
      <button
        type="button"
        onClick={handleSavePrefs}
        disabled={saving}
        className="min-h-11 px-4 rounded-lg bg-[#0A5BE0] text-white text-sm font-semibold hover:opacity-90 transition disabled:opacity-60 inline-flex items-center gap-2"
      >
        {/* Spinner saat menyimpan; null (tidak tampil apa pun) saat diam. */}
        {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        {/* Label tombol. */}
        Simpan Preferensi Notifikasi
      </button>
    </div>
  );
}
